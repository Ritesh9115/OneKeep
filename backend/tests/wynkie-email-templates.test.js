const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  TEMPLATE_REGISTRY,
  renderTemplate,
  listTemplates,
  getTemplateDefinition,
} = require('../src/infrastructure/email/email-template.system');

describe('WYNKIE 23 Transactional Email Templates & System', () => {
  it('registers exactly 23 transactional email templates', () => {
    const templates = listTemplates();
    assert.equal(templates.length, 23);

    const categories = {
      AUTH: 0,
      COMMERCE: 0,
      BOOKING_VENDOR: 0,
    };

    for (const t of templates) {
      assert.ok(t.id, 'Template must have an id');
      assert.ok(t.title, 'Template must have a title');
      assert.ok(t.sender, 'Template must have a defaultSender');
      assert.ok(t.senderLabel, 'Template must have a senderLabel');
      assert.ok(categories[t.category] !== undefined, `Category ${t.category} must be recognized`);
      categories[t.category]++;
    }

    assert.equal(categories.AUTH, 8, 'Must have 8 Auth templates');
    assert.equal(categories.COMMERCE, 9, 'Must have 9 Commerce templates');
    assert.equal(categories.BOOKING_VENDOR, 6, 'Must have 6 Booking & Vendor templates');
  });

  it('renders every template in light mode without errors', () => {
    for (const id of Object.keys(TEMPLATE_REGISTRY)) {
      const rendered = renderTemplate(id, {}, { theme: 'light' });
      assert.ok(rendered.subject, `Template ${id} must generate a subject`);
      assert.ok(rendered.html, `Template ${id} must generate HTML`);
      assert.ok(rendered.text, `Template ${id} must generate plain text`);

      // Verify brand elements
      assert.ok(rendered.html.includes('WYNKIE'), `Template ${id} HTML must include WYNKIE wordmark/brand`);
      assert.ok(rendered.html.includes('#FF5A1F') || rendered.html.includes('255, 90, 31'), `Template ${id} HTML must include primary brand color #FF5A1F`);
      assert.ok(rendered.html.includes('max-width: 600px'), `Template ${id} HTML must constrain container to 600px`);
      assert.ok(rendered.html.includes('Bricolage Grotesque'), `Template ${id} HTML must declare primary typography`);
      assert.ok(rendered.text.includes('WYNKIE'), `Template ${id} text must mention WYNKIE`);
    }
  });

  it('renders every template in dark mode with dark theme background tokens', () => {
    for (const id of Object.keys(TEMPLATE_REGISTRY)) {
      const rendered = renderTemplate(id, {}, { theme: 'dark' });
      assert.ok(rendered.html, `Template ${id} must generate dark theme HTML`);
      assert.ok(rendered.html.includes('#121214') || rendered.html.includes('#1D1D21'), `Template ${id} dark mode must use dark card surface token`);
    }
  });

  it('throws descriptive error on unknown template id', () => {
    assert.throws(
      () => renderTemplate('non_existent_template'),
      /Unknown email template: "non_existent_template"/
    );
  });

  it('retrieves template definition and sample payload', () => {
    const def = getTemplateDefinition('order_out_for_delivery');
    assert.ok(def);
    assert.equal(def.id, 'order_out_for_delivery');
    assert.equal(def.sampleData.deliveryOtp, '6194');
  });

  it('serves email preview endpoints and visual dashboard', async () => {
    const { PassThrough } = require('stream');
    const http = require('http');
    const { app } = require('../src/app');

    function dispatch(targetApp, options = {}) {
      return new Promise((resolve) => {
        const { method = 'GET', url = '/', headers = {} } = options;
        const reqSocket = new PassThrough();
        const req = new http.IncomingMessage(reqSocket);
        req.method = method;
        req.url = url;
        req.headers = { host: 'localhost', ...headers };

        const resSocket = new PassThrough();
        const res = new http.ServerResponse(req);
        res.assignSocket(resSocket);

        let rawOutput = '';
        resSocket.on('data', (chunk) => {
          rawOutput += chunk.toString();
        });

        res.on('finish', () => {
          const headerEndIndex = rawOutput.indexOf('\r\n\r\n');
          const resBody = headerEndIndex !== -1 ? rawOutput.substring(headerEndIndex + 4) : rawOutput;
          resolve({
            statusCode: res.statusCode,
            headers: res.getHeaders(),
            body: resBody,
            json: () => {
              try {
                return JSON.parse(resBody);
              } catch (e) {
                return null;
              }
            },
          });
        });

        reqSocket.end();
        targetApp.handle(req, res);
      });
    }

    const listRes = await dispatch(app, { method: 'GET', url: '/api/v1/system/email-previews' });
    assert.equal(listRes.statusCode, 200);
    const listJson = listRes.json();
    assert.equal(listJson.status, 'success');
    assert.equal(listJson.count, 23);

    const renderRes = await dispatch(app, { method: 'GET', url: '/api/v1/system/email-previews/welcome/render' });
    assert.equal(renderRes.statusCode, 200);
    assert.ok(renderRes.body.includes('Welcome to WYNKIE'));
    assert.match(renderRes.headers['content-type'], /text\/html/);

    const dashRes = await dispatch(app, { method: 'GET', url: '/dev/email-previews/dashboard' });
    assert.equal(dashRes.statusCode, 200);
    assert.ok(dashRes.body.includes('WYNKIE'));
    assert.ok(dashRes.body.includes('iframe'));
  });
});
