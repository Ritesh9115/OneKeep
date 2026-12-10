import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, PerspectiveCamera } from 'three';
import { storefronts } from './storefronts.js';
import { DELIVERY_VENDOR, PLACEMENT, priorityVendor, VENDORS } from './vendors.js';

test('activation opens only the addressed storefront, increases its lighting, and reverses on exit', () => {
  const root = new Group();
  const geometry = new BoxGeometry(1,1,1);
  const material = new MeshStandardMaterial({ emissive: '#4e2d14', emissiveIntensity: .4 });
  const materials = new Set([material]);
  const geometries = new Set([geometry]);
  for (const { id } of VENDORS) {
    for (const name of [`door_${id}_left`, `door_${id}_right`, `sign_${id}`, `glow_${id}`]) {
      const mesh = new Mesh(geometry, material);
      mesh.name = name;
      root.add(mesh);
    }
  }
  const storefront = storefronts(root, materials, geometries);
  const node = (name) => root.getObjectByName(name);
  const camera = new PerspectiveCamera(45, 1, .1, 40);
  for (const { id, x } of VENDORS) {
    camera.position.set(x, 1.56, 0);
    camera.lookAt(x, 1.56, 6);
    camera.updateMatrixWorld();
    assert.equal(storefront.pick(camera, 0, 0), id);
  }
  storefront.activate('pharmacy');
  for (let i=0;i<60;i++) storefront.update(.33,1/60);
  assert.equal(node('door_pharmacy_left').position.x,-.58);
  assert.equal(node('door_pharmacy_right').position.x,.58);
  assert.equal(node('door_kirana_left').position.x,0);
  assert.ok(node('glow_pharmacy').material.emissiveIntensity > 1);
  assert.equal(node('glow_kirana').material.emissiveIntensity,.4);
  storefront.activate('bakery');
  for (let i=0;i<60;i++) storefront.update(.60,1/60);
  assert.equal(node('door_bakery_left').position.x,-.58);
  assert.equal(node('door_pharmacy_left').position.x,0);
  for (let i=0;i<60;i++) storefront.update(.80,1/60);
  assert.equal(node('door_pharmacy_left').position.x,0);
  assert.equal(node('glow_pharmacy').material.emissiveIntensity,.4);
  for (const entry of materials) entry.dispose();
  for (const entry of geometries) entry.dispose();
});

test('editorial and sponsored placement are explicit, and the default delivery starts at the featured demo', () => {
  assert.equal(DELIVERY_VENDOR.id,'kirana');
  assert.equal(PLACEMENT.featured.label,'Featured demo');
  assert.equal(PLACEMENT.sponsored.label,'Sponsored demo');
  const vendor = { id:'bakery', placement:'sponsored', priority:15 };
  assert.equal(priorityVendor([...VENDORS,vendor]),vendor);
});

test('demonstration storefronts go to the WYNKIE platform and merchant links require HTTPS', async () => {
  const { SHOP_PLATFORM, VENDORS, visitShop } = await import('./vendors.js');
  for (const vendor of VENDORS) {
    assert.equal(new URL(visitShop(vendor).href).origin, SHOP_PLATFORM);
    assert.equal(visitShop(vendor).label, 'Explore WYNKIE Shop');
  }
  const configured = 'https://shop.wynkie.in/merchant/review';
  assert.deepEqual(visitShop({ destination: configured }), { href: configured, label: 'Visit Shop' });
  assert.equal(visitShop({ destination: 'http://example.com' }).href, SHOP_PLATFORM);
});
