// Mocked databases accept any column name, so a query for a column that does not exist passes every
// other test and then fails for real customers. This reads the queries in src/ and checks each one
// against prisma/schema.prisma.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
let parse = null;
try {
  ({ parse } = require('@babel/parser'));
} catch {
  // Installed with the web apps; a backend-only install skips this check.
}

const lowerFirst = (s) => s[0].toLowerCase() + s.slice(1);
const SCALARS = new Set(['String', 'Int', 'BigInt', 'Decimal', 'DateTime', 'Boolean', 'Json', 'Float', 'Bytes']);

function readModels() {
  const schema = fs.readFileSync(path.join(ROOT, 'prisma/schema.prisma'), 'utf8');
  const models = {};
  for (const [, name, body] of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const fields = {};
    const compound = new Set();
    for (const line of body.split('\n')) {
      const field = line.match(/^\s+(\w+)\s+(\w+)/);
      if (field) fields[field[1]] = field[2];
      const unique = line.match(/@@(?:unique|id)\(\[([^\]]+)\](?:.*name:\s*"(\w+)")?/);
      if (unique) compound.add(unique[2] || unique[1].split(',').map((s) => s.trim()).join('_'));
    }
    models[name] = { fields, compound };
  }
  return models;
}

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? sourceFiles(full) : e.name.endsWith('.js') ? [full] : [];
  });
}

const childNodes = (node) =>
  Object.entries(node)
    .filter(([key]) => key !== 'loc' && key !== 'extra' && !key.endsWith('Comments'))
    .flatMap(([, value]) => (Array.isArray(value) ? value : [value]))
    .filter((value) => value && typeof value.type === 'string');

function checkFile(file, models) {
  const byAccessor = Object.fromEntries(Object.keys(models).map((name) => [lowerFirst(name), name]));
  const problems = [];
  let calls = 0;
  const report = (node, text) => problems.push(`${path.relative(ROOT, file)}:${node.loc.start.line} ${text}`);

  // Every object literal a value could be, e.g. both sides of `a ? {…} : {…}`.
  const literals = (v) => {
    if (!v) return [];
    if (v.type === 'ObjectExpression') return [v];
    if (v.type === 'ConditionalExpression') return [...literals(v.consequent), ...literals(v.alternate)];
    if (v.type === 'LogicalExpression') return [...literals(v.left), ...literals(v.right)];
    if (v.type === 'ArrayExpression') return v.elements.flatMap(literals);
    return [];
  };
  const entries = (o) =>
    o.properties.filter((p) => p.type === 'ObjectProperty' && !p.computed).map((p) => [p.key.name || p.key.value, p.value, p]);

  const checkArgs = (o, model) => {
    for (const [key, value] of entries(o)) {
      if (['select', 'include', 'omit'].includes(key)) literals(value).forEach((x) => checkShape(x, model));
      if (key === 'where') literals(value).forEach((x) => checkWhere(x, model));
      if (key === 'orderBy') literals(value).forEach((x) => checkOrder(x, model));
      if (['data', 'create', 'update'].includes(key)) literals(value).forEach((x) => checkData(x, model));
    }
  };
  const known = (key, node, model, kind) => {
    const type = models[model].fields[key];
    if (!type) report(node, `${kind}: ${model} has no "${key}"`);
    return type;
  };
  const checkShape = (o, model) => {
    for (const [key, value, node] of entries(o)) {
      if (key === '_count') continue;
      const type = known(key, node, model, 'select');
      if (models[type]) literals(value).forEach((x) => checkArgs(x, type));
    }
  };
  const checkWhere = (o, model) => {
    for (const [key, value, node] of entries(o)) {
      if (['AND', 'OR', 'NOT'].includes(key)) literals(value).forEach((x) => checkWhere(x, model));
      else if (!models[model].compound.has(key)) {
        const type = known(key, node, model, 'where');
        if (!models[type]) continue;
        for (const x of literals(value)) {
          const nested = entries(x).filter(([k]) => ['some', 'every', 'none', 'is', 'isNot'].includes(k));
          if (nested.length > 0) nested.forEach(([, v]) => literals(v).forEach((y) => checkWhere(y, type)));
          else checkWhere(x, type);
        }
      }
    }
  };
  const checkOrder = (o, model) => {
    for (const [key, value, node] of entries(o)) {
      if (key.startsWith('_')) continue;
      const type = known(key, node, model, 'orderBy');
      if (models[type]) literals(value).forEach((x) => checkOrder(x, type));
    }
  };
  const checkData = (o, model) => {
    for (const [key, value, node] of entries(o)) {
      const type = known(key, node, model, 'data');
      if (!type || SCALARS.has(type) || !models[type]) continue;
      for (const x of literals(value)) {
        for (const [k, v] of entries(x)) if (k === 'create' || k === 'update') literals(v).forEach((y) => checkData(y, type));
      }
    }
  };

  const visit = (node) => {
    const member = node.type.endsWith('CallExpression') && node.callee;
    if (member?.type?.endsWith('MemberExpression') && member.object.type?.endsWith('MemberExpression')) {
      const model = byAccessor[member.object.property.name];
      if (model && /^(find|create|update|upsert|delete|count|aggregate|groupBy)/.test(member.property.name || '')) {
        calls += 1;
        literals(node.arguments[0]).forEach((o) => checkArgs(o, model));
      }
    }
    childNodes(node).forEach(visit);
  };
  visit(parse(fs.readFileSync(file, 'utf8'), { sourceType: 'script' }).program);
  return { problems, calls };
}

test('every database query names columns and relations that exist', { skip: !parse && '@babel/parser is not installed' }, () => {
  const models = readModels();
  const results = sourceFiles(path.join(ROOT, 'src')).map((file) => checkFile(file, models));
  assert.ok(results.reduce((sum, r) => sum + r.calls, 0) > 1000, 'the check should find the queries');
  assert.deepEqual(results.flatMap((r) => r.problems), []);
});
