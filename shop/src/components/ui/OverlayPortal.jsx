import { createPortal } from 'react-dom';

/**
 * Renders an overlay/dialog directly inside document.body so parent CSS
 * transforms, animations, overflow clipping, and nested z-index stacking contexts
 * never trap or clip full-screen overlays.
 */
export function OverlayPortal({ children }) {
  if (typeof document === 'undefined' || !document.body) {
    return children;
  }
  return createPortal(children, document.body);
}

export default OverlayPortal;

