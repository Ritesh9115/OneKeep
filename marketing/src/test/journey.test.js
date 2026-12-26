import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cameraAt, JALANDHAR, toScreen } from '../journey/camera.js';
import { CATEGORIES, onMap, toShops } from '../journey/shops.js';

describe('journey camera', () => {
  it('always zooms in, without a jump between two frames', () => {
    let before = cameraAt(0).reach;
    for (let p = .001; p <= 1; p += .001) {
      const { reach } = cameraAt(p);
      expect(reach).toBeLessThanOrEqual(before * 1.0001);
      expect(before / reach).toBeLessThan(1.07);
      before = reach;
    }
  });

  it('ends over the middle of Jalandhar', () => {
    const spot = toScreen(JALANDHAR.lon, JALANDHAR.lat, cameraAt(1, 1.6), 1.6);
    expect(spot.x).toBeCloseTo(.5, 3);
    expect(spot.y).toBeCloseTo(.5, 3);
  });

  it('puts north up and east to the right', () => {
    const camera = cameraAt(1, 1.6);
    const middle = toScreen(JALANDHAR.lon, JALANDHAR.lat, camera, 1.6);
    expect(toScreen(JALANDHAR.lon, JALANDHAR.lat + .005, camera, 1.6).y).toBeLessThan(middle.y);
    expect(toScreen(JALANDHAR.lon + .005, JALANDHAR.lat, camera, 1.6).x).toBeGreaterThan(middle.x);
  });

  it('keeps every shop type on screen on phones and computers', () => {
    for (const aspect of [390 / 844, 768 / 1024, 1.6, 2.1]) {
      const camera = cameraAt(.93, aspect);
      const squeeze = Math.min(1, aspect * .95 + .1);
      for (const type of CATEGORIES) {
        const { x, y } = toScreen(camera.lon + (type.lon - camera.lon) * squeeze, type.lat, camera, aspect);
        expect(x, `${type.id} at ${aspect}`).toBeGreaterThan(.08);
        expect(x).toBeLessThan(.92);
        expect(y).toBeGreaterThan(.15);
        expect(y).toBeLessThan(.75);
      }
    }
  });

  it('starts the globe exactly where the headline leaves room, then centres it', () => {
    const room = { x: 0, y: -.8 };
    expect(cameraAt(0, .46, room)).toMatchObject({ shiftX: 0, shiftY: -.8 });
    expect(Math.abs(cameraAt(.3, .46, room).shiftY)).toBe(0);
  });

  it('has a street map for both themes and both screen shapes', () => {
    for (const theme of ['light', 'dark']) for (const size of ['', '-small']) {
      expect(existsSync(`public/journey/map-${theme}${size}.webp`)).toBe(true);
    }
  });
});

describe('shops on the map', () => {
  const shop = { slug: 'a b', tradeName: 'Asha Store', status: 'ACTIVE', city: 'Jalandhar', branches: [{ latitude: '31.32', longitude: '75.58' }] };

  it('links each shop to its own page and reads its position', () => {
    const [place] = toShops([shop]);
    expect(place).toMatchObject({ href: 'https://shop.wynkie.in/shops/a%20b', lon: 75.58, lat: 31.32, text: 'Jalandhar' });
    expect(onMap(place, { west: 75.5, east: 75.6, south: 31.3, north: 31.4 })).toBe(true);
  });

  it('never places a shop that has no location', () => {
    const [place] = toShops([{ ...shop, branches: [{ latitude: null, longitude: null }] }]);
    expect(place.lon).toBeNull();
    expect(onMap(place, { west: -1, east: 1, south: -1, north: 1 })).toBe(false);
  });

  it('leaves out demo and closed shops, unsafe pictures and bad replies', () => {
    expect(toShops([{ ...shop, isDemo: true }, { ...shop, status: 'SUSPENDED' }, { tradeName: 'No link' }])).toEqual([]);
    expect(toShops([{ ...shop, bannerUrl: 'javascript:alert(1)' }])[0].photo).toBeNull();
    expect(toShops(undefined)).toEqual([]);
  });
});

describe('front page', () => {
  const html = readFileSync('index.html', 'utf8');
  it('has a target for every link inside the page', () => {
    for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) expect(html, id).toContain(`id="${id}"`);
  });
  it('only uses pictures that exist', () => {
    for (const [, path] of html.matchAll(/(?:src|href)="(\/(?:homepage|journey|fonts|story)\/[^"]+)"/g)) {
      expect(existsSync(`public${path}`), path).toBe(true);
    }
    for (const { photo } of CATEGORIES) expect(existsSync(`public${photo}`), photo).toBe(true);
  });
});
