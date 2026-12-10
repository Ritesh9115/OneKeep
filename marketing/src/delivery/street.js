import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { beat, damping } from '../earth/math.js';
import { buildConnections } from './connections.js';
import { storefronts } from './storefronts.js';
import { DELIVERY_VENDOR, marketInteraction, PLACEMENT, VENDORS } from './vendors.js';
import { DELIVERY_END, DELIVERY_START, ecosystemProgress, makeRoad } from './timeline.js';

const path = import.meta.env.BASE_URL + 'story/wynkie-cinematic.glb';

export async function loadStreet(renderer, signal, shadows) {
  const gzip = typeof DecompressionStream === 'function';
  const response = await fetch(gzip ? path + '.gz' : path, { signal });
  if (!response.ok) throw new Error(`Market street asset HTTP ${response.status}`);
  const decodedByBrowser = response.headers.get('content-encoding')?.toLowerCase().includes('gzip');
  const assetBody = gzip && response.body && !decodedByBrowser ?
    new Response(response.body.pipeThrough(new DecompressionStream('gzip'))) : response;
  const data = await assetBody.arrayBuffer();
  signal.throwIfAborted();
  const { scene: assets } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data, '');
  const materials = new Set();
  const geometries = new Set();
  const textures = new Set();
  const images = new Set();
  assets.traverse((object) => {
    if (object.userData.wynkieRole) object.name = object.userData.wynkieRole;
    if (!object.isMesh) return;
    object.castShadow = object.receiveShadow = shadows;
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(material);
      for (const texture of Object.values(material)) {
        if (!texture?.isTexture) continue;
        textures.add(texture);
        if (texture.image?.close) images.add(texture.image);
      }
    }
  });
  const breeze = { value: 0 };
  let animatedCanopy = false;
  for (const material of materials) {
    if (!material.name.startsWith('Neem leaf ')) continue;
    animatedCanopy = true;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uBreeze = breeze;
      shader.vertexShader = 'uniform float uBreeze;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float gust = sin(uBreeze * 1.55 + position.x * 0.39 + position.z * 0.26);
        float flutter = sin(uBreeze * 3.7 + position.z * 0.94);
        transformed.x += gust * 0.028 + flutter * 0.008;
        transformed.z += gust * 0.017;
      `);
    };
  }
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(43, 1, .25, 280);
  scene.background = new THREE.Color('#d4bda5');
  scene.fog = new THREE.FogExp2('#d4bda5', .0105);
  scene.add(assets, new THREE.HemisphereLight(0xffe4cd, 0xae896a, 1.42));
  const sun = new THREE.DirectionalLight(0xffd69f, 2.03);
  sun.position.set(-22, 22, -14);
  if (shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left:-28, right:28, top:24, bottom:-24, near:4, far:102 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = .035;
    sun.shadow.bias = -.00018;
    sun.shadow.autoUpdate = false;
  }
  scene.add(sun);
  let environment;
  // A small synthetic sky supplies diffuse reflection without a network HDRI.
  const skySide = 64;
  const skyPixels = new Uint8Array(skySide * skySide / 2 * 4);
  for (let y = 0; y < skySide / 2; y++) {
    const h = Math.sin(y / (skySide / 2 - 1) * Math.PI);
    for (let x = 0; x < skySide; x++) {
      const offset = (y * skySide + x) * 4;
      const daylight = y < skySide / 4 ? .61 + h * .36 : .22 + h * .11;
      skyPixels[offset] = Math.round(226 * daylight);
      skyPixels[offset + 1] = Math.round(233 * daylight);
      skyPixels[offset + 2] = Math.round(245 * daylight);
      skyPixels[offset + 3] = 255;
    }
  }
  const sky = new THREE.DataTexture(skyPixels, skySide, skySide / 2, THREE.RGBAFormat);
  sky.colorSpace = THREE.SRGBColorSpace;
  sky.mapping = THREE.EquirectangularReflectionMapping;
  sky.needsUpdate = true;
  const pmrem = new THREE.PMREMGenerator(renderer);
  try {
    environment = pmrem.fromEquirectangular(sky);
    scene.environment = environment.texture;
    scene.environmentIntensity = .49;
  } catch (error) {
    dispose();
    throw error;
  } finally {
    sky.dispose();
    pmrem.dispose();
  }
  const courier = new THREE.Group();
  const body = new THREE.Group();
  const sprung = new THREE.Group();
  const required = ['bike', 'rider', 'wheel_front', 'wheel_rear', 'head'].map((name) => assets.getObjectByName(name));
  const [scooter, rider, front, rear, head] = required;
  function dispose() {
    sun.shadow.dispose();
    environment?.dispose();
    for (const texture of textures) texture.dispose();
    for (const image of images) image.close();
    for (const material of materials) material.dispose();
    for (const geometry of geometries) geometry.dispose();
  }
  if (signal.aborted || required.some((object) => !object)) {
    dispose();
    signal.throwIfAborted();
    throw new Error('Delivery model is missing a named animation part');
  }
  let shops;
  const connections = buildConnections(DELIVERY_VENDOR);
  geometries.add(connections.lines.geometry);
  materials.add(connections.lines.material);
  scene.add(connections.lines);
  try {
    const brandOrange = getComputedStyle(document.documentElement).getPropertyValue('--wynkie-orange').trim();
    connections.setColor(brandOrange);
    shops = storefronts(assets, materials, geometries, brandOrange);
  } catch (error) {
    dispose();
    throw error;
  }
  courier.add(body);
  body.add(sprung, front, rear);
  sprung.add(scooter, rider, head);
  body.traverse((object) => {
    if (object.isMesh) object.castShadow = false;
  });
  scene.add(courier);

  // Moving contact shadow is independent of the static environment shadow map.
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(2.35, .96), new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 surfaceUv; void main(){surfaceUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec2 surfaceUv; void main(){float r=length((surfaceUv-.5)*2.);gl_FragColor=vec4(.07,.075,.065,.29*(1.-smoothstep(.06,.97,r)));}',
    transparent: true, depthWrite: false,
  }));
  contact.rotation.x = -Math.PI / 2;
  contact.rotation.z = Math.PI / 2;
  geometries.add(contact.geometry);
  materials.add(contact.material);
  courier.add(contact);
  contact.position.y = .012;
  const windowLight = new THREE.PointLight('#ffe3a9', 0, 3, 2);
  scene.add(windowLight);
  let litShop = null;
  const road = makeRoad();
  const pose = { position: new THREE.Vector3() };
  const aim = new THREE.Vector3();
  const chase = new THREE.Vector3();
  const chaseAim = new THREE.Vector3();
  const sideShot = new THREE.Vector3();
  const aerialShot = new THREE.Vector3();
  const establishing = new THREE.Vector3(-18.7, 3.1, -2.3);
  const establishingAim = new THREE.Vector3(-6.8, 2.38, 6.0);
  const shop = new THREE.Vector3(-15.15, 2.85, -1.48);
  const shopAim = new THREE.Vector3(-11.4, 1.84, 5.85);
  const gate = new THREE.Vector3(17.35, 3.36, -1.51);
  const gateAim = new THREE.Vector3(11.96, 1.48, -5.58);
  const overview = new THREE.Vector3(26, 16, -1.6);
  const overviewAim = new THREE.Vector3(-.8, 1.9, 0);
  let drawn = false;
  let chosenFraming = null;
  let framingX = shopAim.x;
  let focusTarget = framingX;

  function update(progress, width, height, dt) {
    breeze.value += dt * .6;
    shops.update(progress, dt);
    const focus = shops.focus();

    const framed = progress < DELIVERY_START && chosenFraming ? chosenFraming : DELIVERY_VENDOR;
    const focusX = framed.x;
    focusTarget = focusX;
    framingX += (focusX - framingX) * damping(4.5, dt);
    const lightFocus = marketInteraction(progress) ? focus : null;
    if (lightFocus !== litShop && windowLight.intensity < .06) {
      litShop = lightFocus;
      if (litShop) windowLight.position.set(litShop.x, 2.1, 7.28);
    }
    const illumination = litShop && litShop === lightFocus ? 2.4 + PLACEMENT[litShop.placement].attention * 4 : 0;
    windowLight.intensity += (illumination - windowLight.intensity) * damping(15, dt);
    shop.x = framingX - 3.6 - PLACEMENT[framed.placement].attention;
    shopAim.x = framingX;
    road.sample(progress, pose);
    courier.position.copy(pose.position);
    courier.rotation.y = pose.yaw;
    body.rotation.z = pose.roll;
    sprung.position.y = pose.rock * .65;
    rider.rotation.x = pose.rock;
    head.rotation.x = -pose.rock * .65;
    head.rotation.y = -.20 * (1 - beat(progress, .41, .56)) +
      .30 * beat(progress, .83, .97) + pose.steer * .42;
    front.rotation.set(-pose.wheel, pose.steer, 0, 'YXZ');
    rear.rotation.x = -pose.wheel;
    const market = beat(progress, .15, .39);
    const follow = beat(progress, DELIVERY_START - .07, DELIVERY_START + .13);
    const arrival = beat(progress, DELIVERY_END - .05, .936);
    const reveal = ecosystemProgress(progress);
    connections.update(reveal);
    const side = beat(progress, .48, .57) * (1 - beat(progress, .63, .72));
    const aerial = beat(progress, .71, .80) * (1 - beat(progress, .81, .88));
    const sin = Math.sin(pose.yaw);
    const cos = Math.cos(pose.yaw);
    chase.set(pose.position.x + sin * 4.5 - cos * 2.15, 1.58,
      pose.position.z + cos * 4.5 + sin * 2.15);
    sideShot.set(pose.position.x - .8, 1.41, pose.position.z - 3.92);
    aerialShot.set(pose.position.x - 4.5, 6.2, pose.position.z - 3.2);
    chase.lerp(sideShot, side).lerp(aerialShot, aerial);
    chaseAim.set(pose.position.x - sin * (1.75 - side), 1.16, pose.position.z - cos * (1.75 - side));
    camera.position.copy(establishing).lerp(shop, market).lerp(chase, follow).lerp(gate, arrival).lerp(overview, reveal);
    aim.copy(establishingAim).lerp(shopAim, market).lerp(chaseAim, follow).lerp(gateAim, arrival).lerp(overviewAim, reveal);
    camera.lookAt(aim);
    const aspect = width / height;
    const fov = aspect < .8 ? 55 : 43;
    if (camera.aspect !== aspect || camera.fov !== fov) {
      camera.aspect = aspect;
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  update(.16, 1280, 800, 0);
  try {
    await renderer.compileAsync(scene, camera);
    signal.throwIfAborted();
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    pick(x, y) { return shops.pick(camera, x, y); },
    choose(id, focusId) {
      shops.activate(id);
      chosenFraming = VENDORS.find((vendor) => vendor.id === focusId) || null;
    },
    animating() {
      return animatedCanopy || shops.moving() || Math.abs(framingX - focusTarget) > .005;
    },
    render(progress, width, height, dt) {
      update(progress, width, height, dt);
      if (!drawn && shadows) sun.shadow.needsUpdate = true;
      renderer.render(scene, camera);
      drawn = true;
    },
    dispose,
  };
}
