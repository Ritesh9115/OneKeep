import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DELIVER, HOME_WALK, PLACES, SHOP_WALK, STEPS, storyCamera, TIMES, walk } from '../story/timeline.js';

const html = readFileSync('index.html', 'utf8');
const css = readFileSync('src/style.css', 'utf8');

describe('market story', () => {
  it('tells the order in the right sequence', () => {
    const { phoneUp, placed, flight, pack, arrive, toHands, toBox, drive, outOfBox, handOver } = TIMES;
    const order = [phoneUp[0], placed, flight[0], flight[1], pack[0], pack[1], toHands[0], toBox[0], toBox[1], drive[0], drive[1], outOfBox[0], handOver[0]];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(arrive[1]).toBeLessThan(toHands[0]);
  });

  it('has words on the page for every step, never two at once', () => {
    for (const { id } of STEPS) expect(html).toContain(`data-step="${id}"`);
    STEPS.slice(1).forEach((step, i) => expect(step.from - .018).toBeGreaterThanOrEqual(STEPS[i].to + .018 - 1e-9));
  });

  it('puts the rider beside the counter, back at the scooter, then beside the customer', () => {
    const counter = walk(SHOP_WALK, TIMES.toHands[0]);
    expect(Math.hypot(counter.x - PLACES.counter[0], counter.z - PLACES.counter[2])).toBeLessThan(1.2);
    const back = walk(SHOP_WALK, .65);
    expect(Math.hypot(back.x - DELIVER[0][0], back.z - DELIVER[0][1])).toBeLessThan(.5);
    const door = walk(HOME_WALK, TIMES.handOver[0]);
    expect(Math.hypot(door.x - PLACES.buyer[0], door.z - PLACES.buyer[2])).toBeLessThan(1.3);
    expect(door.moving).toBe(false);
  });

  it('keeps the rider on the left side of the road', () => {
    for (const [x, z] of DELIVER.slice(2, 5)) { expect(z, `x ${x}`).toBeLessThan(0); expect(z).toBeGreaterThan(-4.2); }
    for (const [x] of DELIVER.slice(7, 10)) { expect(x).toBeGreaterThan(36); expect(x).toBeLessThan(39.7); }
  });

  it('never puts the camera under the ground or makes it jump', () => {
    let before = storyCamera(0);
    for (let t = .001; t <= 1; t += .001) {
      const now = storyCamera(t);
      expect(now.y).toBeGreaterThan(1.5);
      expect(Math.hypot(now.x - before.x, now.z - before.z)).toBeLessThan(3);
      before = now;
    }
  });
});

describe('themes', () => {
  it('chooses the theme before the page is drawn', () => {
    expect(html.indexOf('dataset.theme')).toBeLessThan(html.indexOf('rel="stylesheet"'));
    expect(html).toContain('prefers-color-scheme: light');
  });
  it('makes the opening, the story and the last section light too', () => {
    for (const part of ['.journey', '.story-shade', '.stage-shade', '.closing']) expect(css).toContain(`[data-theme="light"] ${part}`);
  });
});
