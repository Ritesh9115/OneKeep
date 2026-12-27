import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cameraAt, JALANDHAR, phoneCamera, toScreen } from '../journey/camera.js';
import { CATEGORIES, toShops } from '../journey/shops.js';
import { fit, fromCamera, tilesFor, toBox, toWorld, zoomAt } from '../map/view.js';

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

  it('starts the globe exactly where the headline leaves room, then centres it', () => {
    const room = { x: 0, y: -.8 };
    expect(cameraAt(0, .46, room)).toMatchObject({ shiftX: 0, shiftY: -.8 });
    expect(Math.abs(cameraAt(.3, .46, room).shiftY)).toBe(0);
  });

});

describe('shops in the market', () => {
  const shop = { slug: 'a b', tradeName: 'Asha Store', status: 'ACTIVE', city: 'Jalandhar', branches: [{ latitude: '31.32', longitude: '75.58' }] };

  it('links each shop to its own page and shows where it is', () => {
    const [place] = toShops([shop]);
    expect(place).toMatchObject({ href: 'https://shop.wynkie.in/shops/a%20b', text: 'Jalandhar' });
  });

  it('leaves out demo and closed shops, unsafe pictures and bad replies', () => {
    expect(toShops([{ ...shop, isDemo: true }, { ...shop, status: 'SUSPENDED' }, { tradeName: 'No link' }])).toEqual([]);
    expect(toShops([{ ...shop, bannerUrl: 'javascript:alert(1)' }])[0].photo).toBeNull();
    expect(toShops(undefined)).toEqual([]);
  });
});

describe('phone map', () => {
  const [width, height] = [360, 420];
  it('gives a pin only to branches with a position', () => {
    const branches = [{ latitude: '31.32', longitude: '75.58', city: 'Jalandhar' }, { latitude: null, longitude: null }, { latitude: 31, longitude: 75, isActive: false }];
    expect(toShops([{ slug: 'a', tradeName: 'A', branches }])[0].places).toEqual([{ lat: 31.32, lon: 75.58, text: 'Jalandhar' }]);
    expect(toShops([{ slug: 'a', tradeName: 'A' }])[0].places).toEqual([]);
  });
  it('fits every shop on the map', () => {
    const points = [{ lat: 31.32, lon: 75.58 }, { lat: 31.23, lon: 75.76 }, { lat: 31.4, lon: 75.5 }].map(toWorld);
    const view = fit(points, width, height);
    for (const point of points) {
      const { x, y } = toBox(point, view, width, height);
      expect(x > 60 && x < width - 60 && y > 60 && y < height - 60).toBe(true);
    }
    expect(fit(points.slice(0, 1), width, height).zoom).toBe(14);
  });
  it('keeps the place under the fingers still while zooming', () => {
    const view = { ...toWorld(JALANDHAR), zoom: 12 };
    const at = { x: 40, y: 300 };
    const place = { x: view.x + (at.x - width / 2) / (256 * 2 ** 12), y: view.y + (at.y - height / 2) / (256 * 2 ** 12) };
    const after = toBox(place, zoomAt(view, 14.3, at, width, height), width, height);
    expect(after.x).toBeCloseTo(at.x, 4);
    expect(after.y).toBeCloseTo(at.y, 4);
  });
  it('lies exactly over the satellite picture when it fades in', () => {
    for (const progress of [.9, .95, 1]) {
      const camera = phoneCamera(progress, 390 / 844);
      const place = { lat: camera.lat + .02, lon: camera.lon - .015 };
      const above = toScreen(place.lon, place.lat, camera, 390 / 844);
      const below = toBox(toWorld(place), fromCamera(camera, 844), 390, 844);
      expect(Math.abs(above.x * 390 - below.x)).toBeLessThan(1.5);
      expect(Math.abs(above.y * 844 - below.y)).toBeLessThan(1.5);
    }
    expect(phoneCamera(1).lat).toBeCloseTo(JALANDHAR.lat, 2);
  });
  it('asks only for the map pictures on screen', () => {
    expect(tilesFor({ ...toWorld(JALANDHAR), zoom: 12 }, width, height).length).toBeLessThanOrEqual(9);
  });
});

describe('front page', () => {
  const html = readFileSync('index.html', 'utf8');
  it('has a target for every link inside the page', () => {
    for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) expect(html, id).toContain(`id="${id}"`);
  });
  it('lets people skip the animation', () => {
    expect(html).toContain('class="skip-scene"');
    expect(html).toContain('id="explore"');
  });
  it('gives every shop type its own page', () => {
    for (const { href } of CATEGORIES) expect(new URL(href).hostname).toBe('shop.wynkie.in');
  });
  it('only uses pictures that exist', () => {
    for (const [, path] of html.matchAll(/(?:src|href)="(\/(?:homepage|journey|fonts|story)\/[^"]+)"/g)) {
      expect(existsSync(`public${path}`), path).toBe(true);
    }
  });
});
