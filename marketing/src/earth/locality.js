import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { beat, coordinates } from './math.js';
import { EARTH_RADIUS_METRES } from './route.js';

const locality = {
  anchor: { lat: 31.3071494, lon: 75.5796351 },
  camera: [60, 37, 4],
  lookAt: [24, 3, 25],
};

const units = 1 / EARTH_RADIUS_METRES;

export function localFrame(anchor) {
  const up = new THREE.Vector3(...coordinates(anchor.lat, anchor.lon));
  const east = new THREE.Vector3(up.z, 0, -up.x).normalize();
  const south = new THREE.Vector3().crossVectors(east, up);
  return { up, east, south, matrix: new THREE.Matrix4().makeBasis(east, up, south) };
}

export async function loadLocality(signal, shadows, url) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Locality asset HTTP ${response.status}`);
  const result = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await response.arrayBuffer(), '');
  const group = result.scene;
  const meshes = [];
  const shops = new Map();
  const materials = new Set();
  const clock = { value: 0 };
  const initial = new Map();
  const activeMaterials = new Set();
  let lastOpacity = 0;
  let movingVehicle;

  function visit(node, shopId) {
    const id = node.userData.shopId || shopId;
    if (node.name === 'traffic') movingVehicle = node;
    if (node.isMesh) {
      meshes.push(node);
      node.castShadow = node.receiveShadow = shadows;
      if (id) {
        node.userData.shopId = id;
        if (!shops.has(id)) shops.set(id, []);
        shops.get(id).push(node);
      }
      const foliage = node.name.toLowerCase().startsWith('canopy');
      function own(material) {
        const instance = (id || foliage) ? material.clone() : material;
        materials.add(material);
        materials.add(instance);
        activeMaterials.add(instance);
        instance.alphaHash = true;
        instance.opacity = 0;
        if (id && instance.emissive) initial.set(instance, instance.emissive.clone());
        if (foliage) {
          instance.onBeforeCompile = (shader) => {
            shader.uniforms.wynkieWind = clock;
            shader.vertexShader = 'uniform float wynkieWind;\n' + shader.vertexShader
              .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.x += .10 * sin(wynkieWind * .9 + position.z * .27 + position.x * .16);');
          };
          instance.customProgramCacheKey = () => 'wynkie-canopy';
        }
        return instance;
      }
      node.material = Array.isArray(node.material) ? node.material.map(own) : own(node.material);
    }
    for (const child of node.children) visit(child, id);
  }
  visit(group);
  const frame = localFrame(locality.anchor);
  group.quaternion.setFromRotationMatrix(frame.matrix);
  group.position.copy(frame.up).multiplyScalar(1 + 5 * units);
  group.scale.setScalar(units);
  group.visible = false;
  const sun = new THREE.DirectionalLight(0xffeed9, 2.3);
  sun.position.copy(frame.up).addScaledVector(frame.east, -.55).addScaledVector(frame.south, .32)
    .normalize().multiplyScalar(125 * units).add(group.position);
  sun.target.position.copy(group.position);
  if (shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -105 * units, right: 105 * units,
      top: 105 * units, bottom: -105 * units, near: units, far: 265 * units });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = .20 * units;
    sun.shadow.autoUpdate = false;
  }
  group.add(new THREE.HemisphereLight(0xe4efff, 0x9a8368, 2.0));
  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  const targets = [...shops.values()].flat();
  const emissive = new THREE.Color('#447e6a');
  const cameraPosition = new THREE.Vector3();
  const cameraTarget = new THREE.Vector3();
  const local = locality;

  function dispose() {
    group.removeFromParent();
    sun.removeFromParent();
    sun.target.removeFromParent();
    sun.shadow.dispose();
    const geometries = new Set(meshes.map((mesh) => mesh.geometry));
    for (const geometry of geometries) geometry.dispose();
    const textures = new Set();
    const images = new Set();
    for (const material of materials) {
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      material.dispose();
    }
    for (const texture of textures) {
      if (texture.image?.close) images.add(texture.image);
      texture.dispose();
    }
    for (const image of images) image.close();
  }

  if (signal.aborted) {
    dispose();
    signal.throwIfAborted();
  }

  return {
    group, sun,
    update(progress, elapsed) {
      const opacity = beat(progress, .785, .855);
      if (opacity !== lastOpacity) {
        for (const material of activeMaterials) material.opacity = opacity;
        if (opacity === 1 && lastOpacity < 1 && shadows) sun.shadow.needsUpdate = true;
        lastOpacity = opacity;
      }
      group.visible = opacity > .001;
      sun.visible = group.visible;
      clock.value = elapsed;
      if (movingVehicle) {
        movingVehicle.position.x = -117 + (elapsed * 5.5) % 234;
        movingVehicle.position.z = 27.3;
      }
    },
    pose(camera, progress, altitude) {
      const tilt = beat(progress, .86, 1);
      cameraPosition.set(0, altitude - 5, 0);
      cameraTarget.set(0, 0, 0);
      cameraPosition.x += local.camera[0] * tilt;
      cameraPosition.y += (local.camera[1] - cameraPosition.y) * tilt;
      cameraPosition.z += local.camera[2] * tilt;
      cameraTarget.set(local.lookAt[0] * tilt, local.lookAt[1] * tilt, local.lookAt[2] * tilt);
      camera.position.copy(cameraPosition.applyMatrix4(frame.matrix).multiplyScalar(units).add(group.position));
      // At nadir the projected global north agrees with the orbital camera.
      camera.up.set(0, 1, 0).lerp(frame.up, tilt * .80);
      camera.lookAt(cameraTarget.applyMatrix4(frame.matrix).multiplyScalar(units).add(group.position));
    },
    pick(camera, x, y) {
      if (!group.visible) return null;
      mouse.set(x, y);
      raycaster.setFromCamera(mouse, camera);
      return raycaster.intersectObjects(targets, false)[0]?.object.userData.shopId ?? null;
    },
    highlight(id) {
      for (const [key, objects] of shops) {
        for (const object of objects) {
          const list = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of list) {
            if (!initial.has(material)) continue;
            material.emissive.copy(initial.get(material));
            if (id === key) material.emissive.lerp(emissive, .65);
          }
        }
      }
    },
    dispose,
  };
}
