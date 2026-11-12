import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React, { useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  useBodyScrollLock,
  isBodyScrollLocked,
  subscribeBodyScrollLock,
  _resetScrollLockForTests,
} from '../hooks/useBodyScrollLock';
import { OverlayPortal } from '../components/ui/OverlayPortal';
import { Modal } from '../components/ui/Modal';
import { Drawer } from '../components/ui/Drawer';

function StackedTestHarness({ onEscapeOuter, onEscapeInner, initialOuterOpen = false }) {
  const [outerOpen, setOuterOpen] = useState(initialOuterOpen);
  const [innerOpen, setInnerOpen] = useState(false);

  const handleCloseOuter = () => {
    setOuterOpen(false);
    onEscapeOuter?.();
  };

  const handleCloseInner = () => {
    setInnerOpen(false);
    onEscapeInner?.();
  };

  const { zIndex: outerZ } = useBodyScrollLock(outerOpen, handleCloseOuter);
  const { zIndex: innerZ } = useBodyScrollLock(innerOpen, handleCloseInner);

  return (
    <div>
      <button type="button" onClick={() => setOuterOpen(true)}>
        Open Outer
      </button>
      <button type="button">Behind Background Button</button>

      {outerOpen && (
        <OverlayPortal>
          <div
            data-testid="outer-backdrop"
            style={{ zIndex: outerZ }}
            data-lenis-prevent
            className="fixed inset-0 overflow-hidden"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Outer dialog"
              className="max-h-[85dvh] overflow-y-auto overscroll-contain"
            >
              <button type="button" onClick={() => setInnerOpen(true)}>
                Open Inner
              </button>
              <button type="button" onClick={handleCloseOuter}>
                Close Outer
              </button>
            </div>
          </div>
        </OverlayPortal>
      )}

      {innerOpen && (
        <OverlayPortal>
          <div
            data-testid="inner-backdrop"
            style={{ zIndex: innerZ }}
            data-lenis-prevent
            className="fixed inset-0 overflow-hidden"
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Inner dialog"
              className="max-h-[85dvh] overflow-y-auto overscroll-contain"
            >
              <button type="button">Inner Action One</button>
              <button type="button" onClick={handleCloseInner}>
                Close Inner
              </button>
            </div>
          </div>
        </OverlayPortal>
      )}
    </div>
  );
}

describe('WYNKIE — Phase 6 Modal & Overlay Scroll Isolation (Gate F)', () => {
  beforeEach(() => {
    _resetScrollLockForTests();
    document.documentElement.style.cssText = '';
    document.body.style.cssText = '';
    window.scrollTo.mockClear?.();
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      writable: true,
      value: 420,
    });
  });

  afterEach(() => {
    _resetScrollLockForTests();
    document.documentElement.style.cssText = '';
    document.body.style.cssText = '';
  });

  it('locks html + body scroll with preserved scrollY, pauses Lenis, and restores cleanly on close', () => {
    const lenisEvents = [];
    const unsub = subscribeBodyScrollLock((locked) => lenisEvents.push(locked));

    render(<StackedTestHarness />);
    expect(isBodyScrollLocked()).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: /open outer/i }));

    expect(isBodyScrollLocked()).toBe(true);
    expect(lenisEvents).toEqual([true]);
    expect(document.documentElement.style.overflow).toBe('hidden');
    expect(document.documentElement.style.overscrollBehavior).toBe('none');
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.body.style.overscrollBehavior).toBe('none');
    expect(document.body.style.position).toBe('fixed');
    expect(document.body.style.top).toBe('-420px');
    expect(document.body.style.width).toBe('100%');

    // Outer backdrop renders directly inside document.body via OverlayPortal with data-lenis-prevent
    const outerBackdrop = screen.getByTestId('outer-backdrop');
    expect(outerBackdrop.parentElement).toBe(document.body);
    expect(outerBackdrop).toHaveAttribute('data-lenis-prevent');

    fireEvent.click(screen.getByRole('button', { name: /close outer/i }));

    expect(isBodyScrollLocked()).toBe(false);
    expect(lenisEvents).toEqual([true, false]);
    expect(document.documentElement.style.overflow).toBe('');
    expect(document.body.style.overflow).toBe('');
    expect(document.body.style.position).toBe('');
    expect(document.body.style.top).toBe('');
    expect(window.scrollTo).toHaveBeenCalledWith(0, 420);

    unsub();
  });

  it('enforces monotonic zIndex stacking, ref-counted lock retention, and LIFO Escape order', () => {
    const onEscapeOuter = vi.fn();
    const onEscapeInner = vi.fn();

    render(
      <StackedTestHarness
        initialOuterOpen
        onEscapeOuter={onEscapeOuter}
        onEscapeInner={onEscapeInner}
      />
    );

    const outerBackdrop = screen.getByTestId('outer-backdrop');
    const outerZ = Number.parseInt(outerBackdrop.style.zIndex, 10);
    expect(outerZ).toBeGreaterThanOrEqual(60);

    // Open inner modal on top of outer modal
    fireEvent.click(screen.getByRole('button', { name: /open inner/i }));
    const innerBackdrop = screen.getByTestId('inner-backdrop');
    const innerZ = Number.parseInt(innerBackdrop.style.zIndex, 10);
    expect(innerZ).toBeGreaterThan(outerZ);

    // First Escape closes ONLY the topmost (Inner) dialog
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onEscapeInner).toHaveBeenCalledTimes(1);
    expect(onEscapeOuter).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: /inner dialog/i })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: /outer dialog/i })).toBeInTheDocument();

    // Background body must REMAIN scroll-locked because outer dialog is still open
    expect(isBodyScrollLocked()).toBe(true);
    expect(document.body.style.position).toBe('fixed');
    expect(document.body.style.top).toBe('-420px');

    // Second Escape closes the outer dialog and restores body scroll
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onEscapeOuter).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: /outer dialog/i })).not.toBeInTheDocument();
    expect(isBodyScrollLocked()).toBe(false);
    expect(document.body.style.position).toBe('');
  });

  it('traps Tab and Shift+Tab inside topmost dialog and restores trigger focus on close', async () => {
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb) => {
        cb();
        return 1;
      });

    render(<StackedTestHarness />);

    const triggerBtn = screen.getByRole('button', { name: /open outer/i });
    triggerBtn.focus();
    expect(document.activeElement).toBe(triggerBtn);

    fireEvent.click(triggerBtn);
    fireEvent.click(screen.getByRole('button', { name: /open inner/i }));

    const innerOne = screen.getByRole('button', { name: /inner action one/i });
    const closeInner = screen.getByRole('button', { name: /close inner/i });

    // Wrap forward from last focusable in inner dialog -> wraps to first focusable inside inner dialog
    closeInner.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(document.activeElement).toBe(innerOne);

    // Wrap backward from first focusable -> wraps to last focusable inside inner dialog
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(closeInner);

    // Close inner then close outer -> restores focus to initial trigger button
    fireEvent.click(closeInner);
    fireEvent.click(screen.getByRole('button', { name: /close outer/i }));

    await waitFor(() => {
      expect(document.activeElement).toBe(triggerBtn);
    });

    rafSpy.mockRestore();
  });

  it('portals Modal and Drawer to document.body outside transformed ancestors with overscroll containment', () => {
    const onCloseModal = vi.fn();
    const onCloseDrawer = vi.fn();

    render(
      <div style={{ transform: 'translateZ(0)', overflow: 'hidden' }} data-testid="transformed-ancestor">
        <Modal isOpen onClose={onCloseModal} title="Portal Modal">
          <p>Scrollable modal body</p>
        </Modal>
        <Drawer isOpen onClose={onCloseDrawer} title="Portal Drawer">
          <p>Scrollable drawer body</p>
        </Drawer>
      </div>
    );

    const modalDialog = screen.getByText('Portal Modal').closest('[role="dialog"]');
    const drawerDialog = screen.getByRole('dialog', { name: /portal drawer/i });
    const ancestor = screen.getByTestId('transformed-ancestor');

    expect(modalDialog).toBeInTheDocument();
    expect(drawerDialog).toBeInTheDocument();
    expect(ancestor.contains(modalDialog)).toBe(false);
    expect(ancestor.contains(drawerDialog)).toBe(false);
    expect(document.body.contains(modalDialog)).toBe(true);
    expect(document.body.contains(drawerDialog)).toBe(true);
    expect(modalDialog.className).toContain('overscroll-contain');

    const drawerWrapperZ = Number.parseInt(drawerDialog.style.zIndex, 10);
    const modalWrapperZ = Number.parseInt(modalDialog.parentElement.style.zIndex, 10);
    expect(drawerWrapperZ).toBeGreaterThan(modalWrapperZ);
  });
});

