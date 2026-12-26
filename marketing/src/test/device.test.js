import { beforeAll, describe, expect, it, vi } from 'vitest';

let device;
beforeAll(async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  device = await import('../device.js');
});

describe('light mode', () => {
  it('starts on slow and unknown phones, not on quick ones', () => {
    const phone = { onPhone: true };
    for (const gpu of ['Adreno (TM) 610', 'Adreno (TM) 506', 'Mali-G52 MC2', 'Mali-G57', 'PowerVR Rogue GE8320', 'WebKit WebGL']) expect(device.isLow(gpu, phone), gpu).toBe(true);
    for (const gpu of ['Apple GPU', 'Adreno (TM) 740', 'Adreno (TM) 660', 'Mali-G78', 'Mali-G715-Immortalis']) expect(device.isLow(gpu, phone), gpu).toBe(false);
    expect(device.isLow('Apple GPU', { onPhone: true, memory: 2 })).toBe(true);
  });
  it('eases the work after a few late frames, and never on good ones', () => {
    const ease = vi.fn();
    const watch = device.pace(ease);
    for (let i = 0; i < 200; i++) watch(17);
    expect(ease).not.toHaveBeenCalled();
    for (let i = 0; i < 3; i++) watch(90);
    expect(ease).toHaveBeenCalledOnce();
  });
  it('holds a steady 30 frames once light', () => {
    device.goLight();
    expect(device.due(116.7, 100)).toBe(false);
    expect(device.due(133.4, 100)).toBe(true);
  });
});
