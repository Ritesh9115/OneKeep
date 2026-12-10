import * as THREE from 'three';
import { damping } from '../earth/math.js';
import { marketInteraction, PLACEMENT, VENDORS } from './vendors.js';

function approach(value, target, blend) {
  const delta = target - value;
  return Math.abs(delta) < .002 ? target : value + delta * blend;
}

export function storefronts(assets, materials, geometries, highlightColor) {
  let active = null;
  let moving = false;
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const hits = [];
  const targets = [];
  const slots = [];
  const pickGeometry = new THREE.BoxGeometry(5.2, 3.12, .55);
  geometries.add(pickGeometry);
  const pickMaterial = new THREE.MeshBasicMaterial();
  materials.add(pickMaterial);
  const warm = new THREE.Color('#efc780');
  const highlight = highlightColor ? new THREE.Color(highlightColor) : warm;

  function collect(name) {
    const node = assets.getObjectByName(name);
    if (!node) throw new Error(`Marketplace GLB is missing ${name}`);
    const list = [];
    node.traverse((object) => {
      if (!object.isMesh) return;
      const own = (material) => {
        const copy = material.clone();
        materials.add(copy);
        if (copy.emissive) {
          const base = copy.emissive.clone();
          const strength = copy.emissiveIntensity;
          list.push({ copy, base, strength });
        }
        return copy;
      };
      object.material = Array.isArray(object.material) ? object.material.map(own) : own(object.material);
    });
    return list;
  }

  const corners = new THREE.BufferGeometry();
  const edgePoints = [];
  for (const x of [-2.65, 2.65]) {
    for (const y of [-1.58, 1.58]) {
      edgePoints.push(x - Math.sign(x) * .34, y, 0, x, y, 0,
        x, y, 0, x, y - Math.sign(y) * .34, 0);
    }
  }
  corners.setAttribute('position', new THREE.Float32BufferAttribute(edgePoints, 3));
  geometries.add(corners);

  for (const vendor of VENDORS) {
    const doors = ['left','right'].map((side) => assets.getObjectByName(`door_${vendor.id}_${side}`));
    if (doors.some((door) => !door)) throw new Error(`Marketplace GLB lacks a paired door for ${vendor.id}`);
    const target = new THREE.Mesh(pickGeometry, pickMaterial);
    target.position.set(vendor.x, 1.56, 6.05);
    target.updateMatrixWorld(true);
    target.userData.vendor = vendor.id;
    targets.push(target);
    const trimMaterial = new THREE.LineBasicMaterial({ color: highlight, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    const trim = new THREE.LineSegments(corners, trimMaterial);
    trim.position.set(vendor.x, 1.64, 5.13);
    trim.visible = false;
    assets.add(trim);
    materials.add(trimMaterial);
    slots.push({
      vendor, doors, positions: doors.map((door) => door.position.x),
      sign: collect(`sign_${vendor.id}`), glow: collect(`glow_${vendor.id}`), door: 0, light: 0, edge: 0, trim,
    });
  }

  function update(progress, dt) {
    const interactive = marketInteraction(progress);
    const selectedVendor = interactive ? active?.id : null;
    const doorBlend = damping(9, dt);
    const lightBlend = damping(15, dt);
    const edgeBlend = damping(28, dt);
    moving = false;
    for (const slot of slots) {
      const target = selectedVendor === slot.vendor.id ? 1 : 0;
      slot.door = approach(slot.door, target, doorBlend);
      slot.light = approach(slot.light, target, lightBlend);
      slot.edge = approach(slot.edge, target, edgeBlend);
      moving ||= slot.door !== target || slot.light !== target || slot.edge !== target;
      slot.doors[0].position.x = slot.positions[0] - .58 * slot.door;
      slot.doors[1].position.x = slot.positions[1] + .58 * slot.door;
      slot.trim.visible = slot.edge > 0;
      slot.trim.material.opacity = .67 * slot.edge;
      const emphasis = PLACEMENT[slot.vendor.placement].lighting;
      for (const { copy, base, strength } of slot.sign) {
        copy.emissive.copy(base).lerp(highlight, .28 * slot.edge + emphasis * .14);
        copy.emissiveIntensity = strength + .34 * slot.edge + emphasis;
      }
      for (const { copy, base, strength } of slot.glow) {
        copy.emissive.copy(base).lerp(warm, .10 * slot.light);
        copy.emissiveIntensity = strength + slot.light * (.84 + emphasis);
      }
    }
  }

  return {
    update,
    moving: () => moving,
    focus: () => active,
    activate(id) {
      active = VENDORS.find((vendor) => vendor.id === id) || null;
    },
    pick(camera, x, y) {
      pointer.set(x, y);
      raycaster.setFromCamera(pointer, camera);
      hits.length = 0;
      raycaster.intersectObjects(targets, false, hits);
      return hits[0]?.object.userData.vendor ?? null;
    },
  };
}
