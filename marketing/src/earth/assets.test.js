import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { SphereGeometry } from 'three';
import { coordinates } from './math.js';

test('the sphere UV grid and marker coordinates share the same geodetic convention', () => {
  const geometry = new SphereGeometry(1, 48, 24);
  try {
    const uv = geometry.attributes.uv;
    const positions = geometry.attributes.position;
    for (const [u, latitude, longitude] of [[.25, 0, -90], [.5, 0, 0], [.75, 0, 90], [.5, 45, 0]]) {
      const v = (latitude + 90) / 180;
      const index = Array.from({ length: uv.count }, (_, i) => i).find(
        (i) => Math.abs(uv.getX(i) - u) < 1e-6 && Math.abs(uv.getY(i) - v) < 1e-6,
      );
      assert.ok(index !== undefined);
      const actual = [positions.getX(index), positions.getY(index), positions.getZ(index)];
      coordinates(latitude, longitude).forEach((value, i) => assert.ok(Math.abs(actual[i] - value) < 1e-6));
    }
  } finally {
    geometry.dispose();
  }
});

test('published imagery matches its manifest and initial transfer budget', () => {
  const project = new URL('../../', import.meta.url);
  const { assets } = JSON.parse(readFileSync(new URL('ASSET_MANIFEST.json', project)));
  assert.equal(assets.length, 10);
  let total = 0;
  for (const { path, bytes, sha256 } of assets) {
    const asset = readFileSync(new URL(path, project));
    assert.equal(asset.length, bytes, path);
    assert.equal(createHash('sha256').update(asset).digest('hex'), sha256, path);
    if (['day-high.jpg', 'clouds.jpg', 'night-high.jpg'].some((name) => path.endsWith(name))) total += bytes;
  }
  assert.ok(total < 3_500_000);
});

test('every platform CTA survives with JavaScript disabled', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  for (const platform of ['shop', 'vendor', 'delivery']) {
    assert.ok(html.includes(`href="https://${platform}.wynkie.in"`));
  }
});

test('homepage anchors resolve outside the pinned stage and supplied hero copy survives without WebGL', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, target] of html.matchAll(/\bhref="#([^"]+)"/g)) {
    assert.ok(ids.includes(target), `Missing homepage anchor #${target}`);
  }
  const sections = html.slice(html.indexOf('id="ecosystem"'));
  for (const section of ['customers', 'vendors', 'delivery', 'how-it-works', 'availability', 'trust', 'community', 'faq']) {
    assert.ok(sections.includes(`id="${section}"`));
  }
  const headline = html.match(/<h1>(.*?)<\/h1>/)?.[1].replace(/<[^>]*>/g, '');
  assert.equal(headline, 'Your whole neighbourhood. One search.');
  assert.ok(html.includes('Online availability checks are currently unavailable.'));
});

test('homepage product previews use verified platform links and no locality artwork', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const splitSections = [...html.matchAll(/<section id="([^"]+)" class="editorial split-section"([^>]*)>([\s\S]*?)<\/section>/g)];
  assert.deepEqual(splitSections.map(([, id, attributes]) => [id, attributes.includes('data-image-position="left"')]), [
    ['customers', false], ['vendors', true], ['delivery', false],
  ]);
  for (const [, , , section] of splitSections) {
    assert.match(section, /<div class="split-copy">[\s\S]+<h2[\s\S]+<div class="split-actions">[\s\S]+<button[^>]+data-dialog-open="[^"]+"[^>]*>[^<]+<\/button>\s*<\/div>\s*<\/div>\s*<figure class="split-media/);
  }
  assert.match(splitSections[0][3], /aria-controls="customer-more-dialog">View More<\/button>/);
  const dialogs = [...html.matchAll(/<dialog class="info-dialog" id="([^"]+)"[^>]*>([\s\S]*?)<\/dialog>/g)];
  assert.deepEqual(dialogs.map(([, id]) => id), ['customer-more-dialog', 'business-registration-dialog', 'delivery-application-dialog']);
  for (const [, , dialog] of dialogs) assert.match(dialog, /<form method="dialog">/);
  const customerDetails = dialogs[0][2];
  for (const id of ['five-in-one', 'ai-discovery', 'social-discovery', 'multi-vendor-cart']) {
    assert.ok(customerDetails.includes(`id="${id}"`));
  }
  assert.equal([...customerDetails.matchAll(/<option data-context=/g)].length, 4);
  assert.match(customerDetails, /Illustrative search preview/);
  assert.match(customerDetails, /Illustrative checkout preview/);
  for (const route of ['reels', 'search', 'cart']) {
    assert.ok(html.includes(`href="https://shop.wynkie.in/${route}"`));
  }
  assert.doesNotMatch(html, /id="(?:categories|why-wynkie)"|category-tile|Play Category Motion/);
  assert.doesNotMatch(html, /assets\/homepage\/[^"]+\.jpe?g/);
  assert.match(html, /href="https:\/\/shop\.wynkie\.in\/login"/);
  assert.match(html, /href="https:\/\/shop\.wynkie\.in\/settings\?section=partner">Apply Now/);
  assert.match(html, /href="https:\/\/shop\.wynkie\.in\/search\?category=all"/);
  assert.match(html, /href="https:\/\/shop\.wynkie\.in\/settings\?section=partner">Already a partner\? Partner Login/);
});

test('homepage uses distinct audience, community and product photography', () => {
  const project = new URL('../../', import.meta.url);
  const html = readFileSync(new URL('index.html', project), 'utf8');
  const { homepagePhotography } = JSON.parse(readFileSync(new URL('ASSET_MANIFEST.json', project)));
  const pictures = new Set([...html.matchAll(/\/homepage\/([\w-]+\.webp)/g)].map((match) => match[1])
    .filter((name) => name !== 'wynkie-symbol.webp'));
  assert.equal([...html.matchAll(/srcset="\/homepage\//g)].length, 3);
  assert.ok(!html.includes('/assets/story/review/'));
  for (const { path, bytes, sha256 } of homepagePhotography.variants) {
    const data = readFileSync(new URL(path, project));
    assert.equal(data.toString('ascii', 8, 12), 'WEBP', path);
    assert.equal(data.length, bytes, path);
    assert.equal(createHash('sha256').update(data).digest('hex'), sha256, path);
    assert.ok(pictures.delete(path.split('/').at(-1)), path);
  }
  assert.equal(pictures.size, 0);
});

test('the homepage keeps the three application journeys and fifteen FAQ answers', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const faq = html.split('id="faq"')[1].split('</main>')[0];
  assert.equal([...faq.matchAll(/<summary>/g)].length, 15);
  assert.match(html, /href="https:\/\/shop\.wynkie\.in\/settings\?section=partner">Apply Now/);
  assert.match(html, /href="https:\/\/shop\.wynkie\.in\/settings\?section=partner">Register Your Business/);
  assert.doesNotMatch(html, /href="#"|href="https:\/\/delivery\.wynkie\.in\/apply/);
});
