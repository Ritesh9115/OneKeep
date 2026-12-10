import { BufferGeometry, Color, Float32BufferAttribute, LineBasicMaterial, LineSegments } from 'three';

export function buildConnections(vendor) {
  const shop = [vendor.x, 2, 5.68];
  const gate = [11.96, 1.35, -5.58];
  const rider = [12.5, 1.05, -3.02];
  const positions = [];
  const steps = 24;

  function arc(from, to, height) {
    function point(t) {
      return [
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t + 4 * height * t * (1 - t),
        from[2] + (to[2] - from[2]) * t,
      ];
    }
    for (let i = 0; i < steps; i++) positions.push(...point(i / steps), ...point((i + 1) / steps));
  }

  arc(shop, gate, 5.2);
  arc(rider, gate, 1.1);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  const material = new LineBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const lines = new LineSegments(geometry, material);
  lines.visible = false;
  return {
    lines,
    update(progress) {
      lines.visible = progress > 0;
      material.opacity = .8 * progress;
      geometry.setDrawRange(0, 2 * Math.ceil(steps * 2 * progress));
    },
    setColor(cssColor) { material.color.copy(new Color(cssColor)); },
  };
}
