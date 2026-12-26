import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createShakeDetector } from '../lib/shakeDetector';
import { clearFeedCache, readFeedCache, saveFeedCache } from '../lib/feedCache';
import { toBookingCards } from '../features/orders/components/MyBookings';

const push = (x, y = 0, z = 0) => ({ acceleration: { x, y, z } });

describe('shake to switch theme', () => {
  it('fires once for a real back-and-forth shake', () => {
    const onShake = vi.fn();
    const move = createShakeDetector(onShake);
    [18, -18, 18, -18, 18, -18].forEach((x, i) => move(push(x), 1000 + i * 100));
    expect(onShake).toHaveBeenCalledTimes(1);
  });

  it('ignores walking, one hard knock, and slow swings', () => {
    const onShake = vi.fn();
    const move = createShakeDetector(onShake);
    for (let i = 0; i < 40; i += 1) move(push(i % 2 ? 6 : -6), i * 250);
    for (let i = 0; i < 6; i += 1) move(push(25), 20000 + i * 20);
    for (let i = 0; i < 6; i += 1) move(push(i % 2 ? 18 : -18), 40000 + i * 900);
    expect(onShake).not.toHaveBeenCalled();
  });

  it('works on phones that only report movement with gravity', () => {
    const onShake = vi.fn();
    const move = createShakeDetector(onShake);
    const raw = (x) => ({ accelerationIncludingGravity: { x, y: 0, z: 9.8 } });
    for (let i = 0; i < 10; i += 1) move(raw(0), i * 16);
    [22, -22, 22, -22, 22, -22].forEach((x, i) => move(raw(x), 1000 + i * 100));
    expect(onShake).toHaveBeenCalledTimes(1);
  });
});

describe('last home feed', () => {
  beforeEach(() => localStorage.clear());

  it('is shown only to the same person, for a day, and is gone after sign-out', () => {
    saveFeedCache('me', { posts: [{ id: 'p1' }] });
    expect(readFeedCache('me').posts).toHaveLength(1);
    expect(readFeedCache('someone-else')).toBeNull();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 25 * 60 * 60 * 1000);
    expect(readFeedCache('me')).toBeNull();
    vi.restoreAllMocks();
    clearFeedCache();
    expect(readFeedCache('me')).toBeNull();
  });
});

describe('my bookings', () => {
  it('puts services and rentals in one list, newest first', () => {
    const cards = toBookingCards(
      { bookings: [{ id: 's', scheduledStartTime: '2030-01-01T04:00:00Z', agreedPrice: '499', serviceOffering: { listing: { title: 'AC repair' } } }] },
      { bookings: [{ id: 'r', rentalStartTime: '2030-02-01T04:00:00Z', rentalChargeAmount: '900', depositRequiredAmount: '0' }] }
    );
    expect(cards.map((c) => [c.id, c.title])).toEqual([['r', 'Rental'], ['s', 'AC repair']]);
    expect(cards[0].deposit).toBeNull();
    expect(toBookingCards(null, undefined)).toEqual([]);
  });
});
