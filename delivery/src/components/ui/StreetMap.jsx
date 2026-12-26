import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';

const TILE = 256;
const MAX_ZOOM = 17;
const PADDING = 44;

// Web Mercator, in pixels at zoom 0
const project = ({ latitude, longitude }) => {
  const sin = Math.sin((latitude * Math.PI) / 180);
  return {
    x: ((longitude + 180) / 360) * TILE,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * TILE,
  };
};

/**
 * Street map that frames every point given to it. It does not pan: riders use Google Maps to navigate,
 * and a fixed map loads only the handful of tiles it shows.
 */
export function StreetMap({ markers, line = [], label }) {
  const boxRef = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return undefined;
    const measure = () => setSize({ width: box.clientWidth, height: box.clientHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const view = useMemo(() => {
    const points = [...markers.map((m) => m.point), ...line].map(project);
    if (points.length === 0 || !size.width) return null;
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const spanX = Math.max(Math.max(...xs) - Math.min(...xs), 1e-6);
    const spanY = Math.max(Math.max(...ys) - Math.min(...ys), 1e-6);
    const fit = Math.min((size.width - PADDING * 2) / spanX, (size.height - PADDING * 2) / spanY);
    const zoom = Math.max(2, Math.min(MAX_ZOOM, Math.floor(Math.log2(fit))));
    const scale = 2 ** zoom;
    const left = ((Math.max(...xs) + Math.min(...xs)) / 2) * scale - size.width / 2;
    const top = ((Math.max(...ys) + Math.min(...ys)) / 2) * scale - size.height / 2;
    const tiles = [];
    for (let x = Math.floor(left / TILE); x * TILE < left + size.width; x += 1) {
      for (let y = Math.max(0, Math.floor(top / TILE)); y * TILE < top + size.height && y < scale; y += 1) {
        tiles.push({ x: ((x % scale) + scale) % scale, y, left: x * TILE - left, top: y * TILE - top });
      }
    }
    const toScreen = (point) => {
      const p = project(point);
      return { left: p.x * scale - left, top: p.y * scale - top };
    };
    return { zoom, tiles, toScreen };
  }, [markers, line, size]);

  return (
    <div
      ref={boxRef}
      role="img"
      aria-label={label}
      className="relative h-72 w-full overflow-hidden bg-[#E8E4DC] sm:h-96"
    >
      {view?.tiles.map((tile) => (
        <img
          key={`${view.zoom}/${tile.x}/${tile.y}`}
          src={`https://tile.openstreetmap.org/${view.zoom}/${tile.x}/${tile.y}.png`}
          alt=""
          width={TILE}
          height={TILE}
          className="absolute max-w-none dark:brightness-90"
          style={{ transform: `translate(${tile.left}px, ${tile.top}px)` }}
        />
      ))}
      {view && line.length > 1 && (
        <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
          {[
            ['#FFFFFF', 9],
            ['#D9400F', 5],
          ].map(([stroke, strokeWidth]) => (
            <polyline
              key={stroke}
              fill="none"
              stroke={stroke}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              points={line.map((p) => Object.values(view.toScreen(p)).join(',')).join(' ')}
            />
          ))}
        </svg>
      )}
      {view &&
        markers.map((marker) => (
          <span
            key={marker.id}
            className={`absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border-2 border-white px-2.5 py-1 text-sm font-bold text-white shadow-md ${marker.className}`}
            style={view.toScreen(marker.point)}
          >
            {marker.label}
          </span>
        ))}
      <a
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noopener noreferrer"
        className="absolute bottom-0 right-0 bg-white/85 px-1.5 py-0.5 text-[11px] text-zinc-700"
      >
        © OpenStreetMap contributors
      </a>
    </div>
  );
}
