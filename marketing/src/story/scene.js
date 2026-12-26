// Plays the story: for any moment (0-1) it puts every person, parcel and light in place.
import * as THREE from 'three';
import { build, daylight, drawing, glossy, setDetail, simplify } from './kit.js';
import { parcel, person, pose, POSES, scooter, stride } from './people.js';
import { ARRIVE, DELIVER, HOME_WALK, PLACES, ramp, rideAngle, rideDistance, rideWeight, SHOP_WALK, storyCamera, TIMES, walk } from './timeline.js';
import { quiet } from '../quiet.js';
import { buildWorld } from './world.js';

const LOOKS = {
  light: { top: '#3d92d6', low: '#dcecf5', fog: '#d9e6ec', sun: '#fff0d6', sunAt: [-46, 62, 44], power: 3.1, sky: '#bfdcf5', ground: '#c9a878', fill: 1.75, glow: '#e9dcc8', sign: 0, exposure: .93, lamp: '#fff4d6', beam: 0 },
  dark: { top: '#141b3a', low: '#d9764f', fog: '#6d4a58', sun: '#ff9d66', sunAt: [-62, 24, 34], power: 1.9, sky: '#8b8fc4', ground: '#8a6258', fill: 3.1, glow: '#ffffff', sign: .75, exposure: 1.06, lamp: '#ffffff', beam: 1 },
};
const smooth = (points) => new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
const span = (time, [from, to]) => Math.min(1, Math.max(0, (time - from) / (to - from)));

function bubble(words, sub) {
  const map = drawing(640, 200, (pen, w, h) => {
    pen.fillStyle = '#ffffff';
    pen.beginPath(); pen.roundRect(6, 6, w - 12, h - 44, 44); pen.fill();
    pen.beginPath(); pen.moveTo(w / 2 - 26, h - 42); pen.lineTo(w / 2, h - 6); pen.lineTo(w / 2 + 26, h - 42); pen.fill();
    pen.fillStyle = '#ff5722';
    pen.beginPath(); pen.arc(84, 82, 44, 0, 7); pen.fill();
    pen.strokeStyle = '#fff'; pen.lineWidth = 11; pen.lineCap = pen.lineJoin = 'round';
    pen.beginPath(); pen.moveTo(64, 83); pen.lineTo(79, 98); pen.lineTo(106, 67); pen.stroke();
    pen.fillStyle = '#17181c'; pen.textBaseline = 'middle';
    pen.font = '800 50px "Bricolage Grotesque", system-ui, sans-serif'; pen.fillText(words, 150, 62, 460);
    pen.fillStyle = '#5d626b'; pen.font = '600 34px "Instrument Sans", system-ui, sans-serif'; pen.fillText(sub, 150, 112, 460);
  });
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthTest: false, fog: false, toneMapped: false }));
  sprite.center.set(.5, 0);
  sprite.renderOrder = 5;
  return sprite;
}
const pop = (sprite, amount, wide) => {
  sprite.visible = amount > .01;
  sprite.scale.set(wide * (.6 + amount * .4), wide * .3125 * (.6 + amount * .4), 1);
  sprite.material.opacity = amount;
};

// What the customer sees on their phone: before and after placing the order.
function phoneScreen(done) {
  return drawing(360, 720, (pen, w) => {
    pen.fillStyle = '#fffaf6'; pen.fillRect(0, 0, w, 720);
    pen.fillStyle = '#ff5722'; pen.fillRect(0, 0, w, 118);
    pen.fillStyle = '#fff'; pen.textBaseline = 'middle';
    pen.font = '800 44px "Bricolage Grotesque", system-ui, sans-serif'; pen.fillText('WYNKIE', 30, 74);
    pen.fillStyle = '#17181c'; pen.font = '700 34px "Instrument Sans", system-ui, sans-serif';
    pen.fillText(done ? 'Order placed' : 'Your cart', 30, 168);
    if (done) {
      pen.fillStyle = '#12805c'; pen.beginPath(); pen.arc(w / 2, 330, 92, 0, 7); pen.fill();
      pen.strokeStyle = '#fff'; pen.lineWidth = 20; pen.lineCap = pen.lineJoin = 'round';
      pen.beginPath(); pen.moveTo(w / 2 - 42, 334); pen.lineTo(w / 2 - 10, 366); pen.lineTo(w / 2 + 46, 298); pen.stroke();
      pen.fillStyle = '#5d626b'; pen.textAlign = 'center'; pen.font = '600 28px "Instrument Sans", system-ui, sans-serif';
      pen.fillText('The shop has your', w / 2, 480); pen.fillText('order now', w / 2, 516);
      return;
    }
    [['Tomatoes', '1 kg', '#e4572e'], ['Milk', '2 packs', '#7fb7d8'], ['Atta', '5 kg', '#e2b36b']].forEach(([name, amount, tint], i) => {
      const y = 214 + i * 118;
      pen.fillStyle = '#ffffff'; pen.beginPath(); pen.roundRect(20, y, w - 40, 100, 20); pen.fill();
      pen.fillStyle = tint; pen.beginPath(); pen.roundRect(34, y + 16, 68, 68, 16); pen.fill();
      pen.fillStyle = '#17181c'; pen.font = '700 28px "Instrument Sans", system-ui, sans-serif'; pen.fillText(name, 122, y + 38);
      pen.fillStyle = '#5d626b'; pen.font = '500 24px "Instrument Sans", system-ui, sans-serif'; pen.fillText(amount, 122, y + 70);
    });
    pen.fillStyle = '#ff5722'; pen.beginPath(); pen.roundRect(20, 606, w - 40, 84, 42); pen.fill();
    pen.fillStyle = '#17110e'; pen.textAlign = 'center'; pen.font = '700 32px "Instrument Sans", system-ui, sans-serif'; pen.fillText('Place order', w / 2, 650);
  });
}

export async function createScene(canvas, { small, low }) {
  setDetail(low ? .42 : small ? .6 : .8, low);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, failIfMajorPerformanceCaveat: true, powerPreference: 'high-performance' });
  renderer.debug.checkShaderErrors = import.meta.env.DEV; // Asking for errors makes the page wait.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Buildings and trees stand still, so their shadows are only drawn again when the camera moves on.
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, .3, 700);
  scene.fog = new THREE.Fog('#ffffff', 60, 200);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(480, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color() }, low: { value: new THREE.Color() } },
    vertexShader: 'varying vec3 at; void main() { at = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: 'uniform vec3 top, low; varying vec3 at; void main() { float h = clamp(normalize(at).y, 0., 1.); gl_FragColor = vec4(mix(low, top, pow(smoothstep(0., .55, h), .7)), 1.);\n#include <colorspace_fragment>\n}',
  }));
  scene.add(sky);
  const sun = new THREE.DirectionalLight('#fff', 3);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(small ? 1024 : 2048);
  sun.shadow.bias = -.0004;
  sun.shadow.normalBias = .04;
  const fill = new THREE.HemisphereLight('#fff', '#fff', 1);
  scene.add(sun, sun.target, fill);

  // The same satellite picture the journey ends on.
  const aerial = await new THREE.TextureLoader().loadAsync(`/journey/city${small || low ? '-small' : ''}.webp`).catch(() => null);
  if (aerial) aerial.colorSpace = THREE.SRGBColorSpace;
  const world = await buildWorld(scene, aerial);

  // ---------- cast ----------
  const buyer = person({ skin: '#b67b58', top: '#138a86', legs: '#f0e4d2', shoes: '#7a4a2f', look: 'bun', kurta: true, sleeve: '#138a86' });
  buyer.root.position.set(...PLACES.buyer);
  const keeper = person({ skin: '#a9704b', top: '#f4efe4', legs: '#3b3f4a', look: 'pagri', cloth: '#ff8a1f', apron: '#ff5722', sleeve: '#f4efe4' });
  keeper.root.position.set(-16, .18, -8.95);
  const rider = person({ skin: '#96623f', top: '#ff5722', legs: '#27303f', shoes: '#15161a', look: 'helmet', sleeve: '#ff5722' });
  const bike = scooter();
  const box = parcel();
  scene.add(buyer.root, keeper.root, rider.root, bike.root, box.root);
  // Moving things carry a soft round shadow, which costs almost nothing.
  const soft = drawing(64, 64, (pen) => {
    const spread = pen.createRadialGradient(32, 32, 2, 32, 32, 31);
    spread.addColorStop(0, 'rgba(30,20,24,.55)'); spread.addColorStop(1, 'rgba(30,20,24,0)');
    pen.fillStyle = spread; pen.fillRect(0, 0, 64, 64);
  });
  const softFace = new THREE.MeshBasicMaterial({ map: soft, transparent: true, depthWrite: false });
  for (const [root, w, d, y] of [[buyer.root, .85, .85, .03], [rider.root, .8, .8, .05], [bike.root, 1.1, 2.5, .05]]) {
    root.traverse((part) => { part.castShadow = false; });
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(w, d), softFace);
    shade.rotation.x = -Math.PI / 2;
    shade.position.y = y;
    root.add(shade);
  }
  for (const root of [keeper.root, box.root]) root.traverse((part) => { part.castShadow = false; });

  const beam = new THREE.SpotLight('#ffe2ac', 0, 22, .5, .7, 1.4);
  beam.position.set(0, 1.02, .6);
  beam.target.position.set(0, 0, 8);
  if (!low) bike.root.add(beam, beam.target);

  const handset = new THREE.Group();
  handset.add(build((kit) => kit.soft(.082, .165, .012, 0, 0, 0, '#16181d', .012), glossy));
  const screens = [phoneScreen(false), phoneScreen(true)];
  const face = new THREE.Mesh(new THREE.PlaneGeometry(.074, .152), new THREE.MeshBasicMaterial({ map: screens[0], toneMapped: false }));
  face.position.z = .0068;
  handset.add(face);
  const bigPhone = handset.clone();
  const bigFace = bigPhone.children[1];
  bigFace.material = face.material;
  bigPhone.children[0].castShadow = false;
  scene.add(bigPhone);
  buyer.rElbow.add(handset);
  handset.position.set(0, -.31, .045);
  handset.rotation.set(-1.95, 0, 0);
  handset.rotateY(Math.PI);

  const goods = ['#e4572e', '#8fc3e0', '#e2b36b'].map((tint, i) => {
    const item = build((kit) => {
      if (i === 0) for (let k = 0; k < 5; k++) kit.ball(.045, (k % 3) * .07 - .07, Math.floor(k / 3) * .06, (k % 2) * .05, tint, 1, .9, 1, 10);
      if (i === 1) for (const s of [-1, 1]) { kit.soft(.08, .17, .06, s * .05, .06, 0, '#f6fbff', .02); kit.box(.082, .05, .062, s * .05, .06, 0, tint); }
      if (i === 2) { kit.soft(.16, .24, .1, 0, .08, 0, '#f3e1bd', .03); kit.box(.12, .09, .104, 0, .09, 0, '#c9372c'); }
    });
    scene.add(item);
    return item;
  });

  // The order travels from the phone to the shop as a streak of light.
  const from = new THREE.Vector3(...PLACES.phone);
  const to = new THREE.Vector3(-16, 2.2, -8);
  const flight = new THREE.CubicBezierCurve3(from, new THREE.Vector3(36, 17, 24), new THREE.Vector3(2, 17, 6), to);
  const trail = new THREE.Mesh(new THREE.TubeGeometry(flight, 160, .17, 8), new THREE.MeshBasicMaterial({ color: '#ff6a2b', transparent: true, opacity: .95, toneMapped: false, fog: false }));
  const spark = new THREE.Mesh(new THREE.SphereGeometry(.26, 16, 10), new THREE.MeshBasicMaterial({ color: '#ffd9a8', toneMapped: false, fog: false }));
  const halo = new THREE.Mesh(new THREE.RingGeometry(.4, .5, 48), new THREE.MeshBasicMaterial({ color: '#ff5722', transparent: true, side: THREE.DoubleSide, toneMapped: false }));
  halo.rotation.x = -Math.PI / 2;
  scene.add(trail, spark, halo);
  const newOrder = bubble('New order', 'Tomatoes, milk, atta');
  const thanks = bubble('Delivered', 'From the shop nearby');
  scene.add(newOrder, thanks);
  newOrder.position.set(-16, 2.32, -8.6);
  thanks.position.set(42.4, 2.12, 40);

  const arrive = smooth(ARRIVE);
  const deliver = smooth(DELIVER);
  const length = { arrive: arrive.getLength(), deliver: deliver.getLength() };
  const point = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const look = new THREE.Vector3();
  const held = new THREE.Vector3();
  const place = new THREE.Vector3();
  const headingAt = (path, u, reach) => {
    path.getPointAt(Math.min(1, u + reach), ahead);
    path.getPointAt(Math.max(0, u - reach), point);
    return Math.atan2(ahead.x - point.x, ahead.z - point.z);
  };
  const ease = (t) => t * t * (3 - 2 * t);
  let shadowKey = '';
  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  function setLook(name) {
    const s = LOOKS[name];
    sky.material.uniforms.top.value.set(s.top);
    sky.material.uniforms.low.value.set(s.low);
    scene.fog.color.set(s.fog);
    sun.color.set(s.sun);
    sun.intensity = s.power;
    sun.userData.at = new THREE.Vector3(...s.sunAt);
    daylight.sunAt.value.set(...s.sunAt).normalize();
    daylight.sunTint.value.set(s.sun).multiplyScalar(s.power);
    daylight.skyTint.value.set(s.sky).multiplyScalar(s.fill);
    daylight.earthTint.value.set(s.ground).multiplyScalar(s.fill);
    shadowKey = '';
    fill.color.set(s.sky);
    fill.groundColor.set(s.ground);
    fill.intensity = s.fill;
    world.glow.color.set(s.glow);
    world.signFace.emissiveIntensity = s.sign;
    world.soil.color.set(name === 'light' ? '#cdbd9b' : '#a48f7c');
    if (aerial) world.soil.color.multiplyScalar(name === 'light' ? 2 : 1.7);
    beam.intensity = s.beam * 60;
    bike.lamp.material.color.set(s.lamp);
    renderer.toneMappingExposure = s.exposure;
  }

  let portrait = 0;
  function resize(width, height, density) {
    renderer.setPixelRatio(density);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    portrait = Math.min(1, Math.max(0, (1.15 - camera.aspect) / .6));
    camera.fov = 38 + portrait * 15;
    // Keep the action clear of the words: to the right on computers, higher up on phones.
    camera.setViewOffset(width, height, -width * .085 * (1 - portrait), height * .1 * portrait, width, height);
  }

  function draw(time, clock) {
    const T = TIMES;
    // Rider and scooter.
    const riding = time >= T.drive[0];
    const path = riding ? deliver : arrive;
    const u = riding ? ease(span(time, T.drive)) : 1 - (1 - span(time, T.arrive)) ** 2;
    path.getPointAt(u, place);
    const yaw = headingAt(path, u, .012);
    const metres = u * (riding ? length.deliver : length.arrive);
    bike.root.position.set(place.x, 0, place.z);
    bike.root.rotation.set(0, yaw, 0);
    const bend = headingAt(path, u, .05) - yaw;
    bike.root.rotation.z = -Math.atan2(Math.sin(bend), Math.cos(bend)) * .35;
    bike.root.visible = time > T.arrive[0] - .004;
    for (const wheel of bike.wheels) wheel.rotation.x = metres / .262;

    const atHome = time > .75;
    const keys = atHome ? HOME_WALK : SHOP_WALK;
    const on = atHome ? 1 - ramp(time, .85, .857) : 1 - ramp(time, .565, .572) * (1 - ramp(time, .644, .651));
    const steps = walk(keys, time);
    rider.root.visible = bike.root.visible;
    const sx = place.x - Math.sin(yaw) * .22;
    const sz = place.z - Math.cos(yaw) * .22;
    rider.root.position.set(steps.x + (sx - steps.x) * on, .02 * (1 - on) + on * (1 - on) * .5 + (steps.z > 39.4 ? .14 * ramp(steps.z, 39.2, 39.8) : 0), steps.z + (sz - steps.z) * on);
    // Turn to face the counter, the box and the customer.
    let face_ = steps.yaw;
    if (!atHome && time > .584 && time < .61) face_ = Math.PI;
    if (atHome && time > .89) face_ = Math.PI / 2;
    rider.root.rotation.y = on > .5 ? yaw : face_;
    const holding = (time > T.toHands[0] && time < T.toBox[1]) || (time > T.outOfBox[0] && time < T.handOver[1]);
    const carry = Math.max(ramp(time, .588, .6) * (1 - ramp(time, .632, .64)), ramp(time, .86, .869) * (1 - ramp(time, .908, .92)));
    if (on > .01) pose(rider, POSES.stand, POSES.ride, on);
    else {
      pose(rider, POSES.stand, POSES.carry, carry);
      if (steps.moving) stride(rider, steps.step, 1, carry < .5);
      if (time > .918) pose(rider, POSES.stand, POSES.wave, ramp(time, .918, .93));
    }
    rider.hips.position.y = on > .01 ? .86 + on * .03 : rider.hips.position.y;

    // Customer.
    const phoneOut = ramp(time, ...T.phoneUp) * (1 - ramp(time, .86, .88));
    const receive = ramp(time, .895, .912);
    pose(buyer, POSES.stand, receive > 0 ? POSES.carry : POSES.phone, receive > 0 ? receive : phoneOut);
    buyer.head.rotation.x = phoneOut * .32 * (1 - receive);
    buyer.root.rotation.y = -Math.PI / 2 - .18 * phoneOut;
    handset.visible = time < .88;
    face.material.map = screens[time > T.placed ? 1 : 0];
    const big = ramp(time, .285, .312) * (1 - ramp(time, .356, .372));
    bigPhone.visible = big > .01;
    if (bigPhone.visible) {
      bigPhone.position.set(42.15 - portrait * .25, 1.52 + Math.sin(clock * 1.6) * .012, 41.45 - portrait * .5);
      bigPhone.scale.setScalar((6.6 - portrait * 1.9) * big);
      bigPhone.lookAt(camera.position);
      bigPhone.rotateY(-.22 + Math.sin(clock * .9) * .05);
    }

    // Order in the air.
    const fly = ease(span(time, T.flight));
    const flying = time > T.flight[0] && time < .47;
    trail.visible = spark.visible = flying && fly < 1;
    halo.visible = false;
    if (flying) {
      flight.getPointAt(fly, spark.position);
      const total = trail.geometry.index.count;
      const head = Math.floor(fly * 160) * 48;
      const tail = Math.max(0, Math.floor((fly - .34) * 160)) * 48;
      trail.geometry.setDrawRange(Math.min(tail, total), Math.max(0, head - tail));
      trail.visible = fly < 1 && head > tail;
      const wave = span(time, [.42, .465]);
      halo.visible = wave > 0 && wave < 1;
      halo.position.set(-16, 1.05, -8);
      halo.scale.setScalar(1 + wave * 5);
      halo.material.opacity = 1 - wave;
    }
    pop(newOrder, ramp(time, .424, .436) * (1 - ramp(time, .53, .545)), 1.35);
    pop(thanks, ramp(time, .925, .937) * (1 - ramp(time, .955, .965)), 1.3);

    // Packing.
    const packing = span(time, T.pack);
    const [cx, cy, cz] = PLACES.counter;
    goods.forEach((item, i) => {
      const t = ease(Math.min(1, Math.max(0, packing * 3.6 - i * .95)));
      item.visible = time > .4 && t < 1;
      item.position.set(cx - .75 + i * .22 + (cx + .1 - (cx - .75 + i * .22)) * t, cy + .02 + Math.sin(t * Math.PI) * .5, cz + .05 * i * (1 - t));
      item.rotation.y = t * 2;
    });
    const busy = Math.sin(packing * Math.PI) * Math.abs(Math.sin(packing * 11));
    pose(keeper, POSES.stand, POSES.carry, Math.max(.35 * ramp(time, .43, .45), busy) * (1 - ramp(time, .6, .62)));
    if (time > .618 && time < .7) pose(keeper, POSES.stand, POSES.wave, ramp(time, .618, .635));
    box.close(ramp(packing, .86, 1));

    // The parcel: counter -> hands -> scooter box -> hands -> customer.
    const hands = (who, up = 1.02) => held.set(who.root.position.x + Math.sin(who.root.rotation.y) * .43, who.root.position.y + up - .1, who.root.position.z + Math.cos(who.root.rotation.y) * .43);
    const inBox = () => bike.root.localToWorld(ahead.set(0, 1.1, -.76));
    bike.root.updateMatrixWorld();
    box.root.visible = time > .4 && !(time > T.toBox[1] && time < T.outOfBox[0]);
    box.root.scale.setScalar(1);
    if (time < T.toHands[1]) { box.root.position.set(cx + .1, cy, cz).lerp(hands(rider), ease(span(time, T.toHands))); box.root.rotation.y = 0; }
    else if (time < T.outOfBox[0]) { const t = ease(span(time, T.toBox)); box.root.position.copy(hands(rider)).lerp(inBox(), t); box.root.position.y += Math.sin(t * Math.PI) * .5; box.root.scale.setScalar(1 - t * .25); box.root.rotation.y = rider.root.rotation.y; }
    else if (time < T.handOver[0]) { const t = ease(span(time, T.outOfBox)); box.root.position.copy(inBox()).lerp(hands(rider), t); box.root.position.y += Math.sin(t * Math.PI) * .5; box.root.rotation.y = rider.root.rotation.y; }
    else { const t = ease(span(time, T.handOver)); place.copy(hands(rider)); box.root.position.copy(place).lerp(hands(buyer), t); box.root.rotation.y = buyer.root.rotation.y; }
    if (holding) box.root.updateMatrixWorld();

    buyer.body.position.y = keeper.body.position.y = Math.sin(clock * 2) * .004;

    // Camera.
    const c = storyCamera(time);
    look.set(c.lx, c.ly, c.lz);
    camera.position.set(c.x, c.y, c.z);
    const follow = rideWeight(time);
    if (follow > 0) {
      const eased = headingAt(deliver, u, .07);
      const angle = eased + rideAngle(time);
      const far = rideDistance(time);
      ahead.set(bike.root.position.x + Math.sin(angle) * far, 2.5, bike.root.position.z + Math.cos(angle) * far);
      camera.position.lerp(ahead, follow);
      look.lerp(ahead.set(bike.root.position.x + Math.sin(eased) * .8, 1.05, bike.root.position.z + Math.cos(eased) * .8), follow);
    }
    if (portrait) camera.position.sub(look).multiplyScalar(1 + portrait * (camera.position.length() > 30 && time < .12 ? .5 : .16)).add(look);
    camera.lookAt(look);
    const reach = camera.position.distanceTo(look);
    scene.fog.near = 55 + reach * 1.1;
    scene.fog.far = 190 + reach * 2.4;
    sky.position.copy(camera.position);

    // Shadows cover a block around what the camera looks at, and move on in steps.
    const cover = [20, 34, 58, 95].find((step) => step >= 11 + reach * .75) ?? 95;
    const step = cover * .4;
    const [bx, bz] = [Math.round(look.x / step) * step, Math.round(look.z / step) * step];
    const key = `${cover},${bx},${bz}`;
    if (sun.castShadow && key !== shadowKey) {
      shadowKey = key;
      sun.target.position.set(bx, 0, bz);
      sun.position.copy(sun.target.position).addScaledVector(sun.userData.at, 1.6);
      Object.assign(sun.shadow.camera, { left: -cover, right: cover, top: cover, bottom: -cover, near: 1, far: 330 });
      sun.shadow.camera.updateProjectionMatrix();
      renderer.shadowMap.needsUpdate = true;
    }
    renderer.render(scene, camera);
  }

  // Light mode: no shadow pass, no lights to work out for each pixel.
  function plain() {
    sun.castShadow = false;
    renderer.shadowMap.enabled = false;
    beam.removeFromParent();
    beam.target.removeFromParent();
    scene.traverse((part) => { if (part.isMesh) part.material = simplify(part.material); });
    scene.remove(sun, sun.target, fill);
  }
  if (low) plain();
  setLook('light');
  return {
    draw, resize, setLook,
    // Sends everything to the graphics chip a little at a time, so nothing stutters when it first appears.
    async ready() {
      // One kind of surface at a time; compiling them all together freezes a slow phone.
      const kinds = new Map();
      scene.traverse((part) => { if (part.material && !kinds.has(part.material)) kinds.set(part.material, part); });
      for (const part of kinds.values()) { await renderer.compileAsync(part, camera, scene); await quiet(400); }
      screens.forEach((screen) => renderer.initTexture(screen));
      const parts = [];
      scene.traverse((part) => { if (part.isMesh || part.isSprite) parts.push([part, part.visible, part.frustumCulled]); });
      for (const [part] of parts) { part.visible = false; part.frustumCulled = false; }
      for (let i = 0; i < parts.length; i += 6) {
        const some = parts.slice(i, i + 6);
        for (const [part] of some) part.visible = true;
        renderer.shadowMap.needsUpdate = sun.castShadow;
        renderer.render(scene, camera);
        for (const [part] of some) part.visible = false;
        await quiet(300);
      }
      for (const [part, shown, culled] of parts) { part.visible = shown; part.frustumCulled = culled; }
      shadowKey = '';
    },
    rename: world.rename,
    // Which shop front is under this point of the screen (0-1)?
    pick(x, y) {
      ray.setFromCamera(pointer.set(x * 2 - 1, 1 - y * 2), camera);
      const far = (box) => { const hit = ray.ray.intersectBox(box, ahead); return hit ? hit.distanceTo(camera.position) : Infinity; };
      const wall = Math.min(...world.walls.map(far));
      let best = null;
      let nearest = Math.min(wall, 95);
      for (const shop of world.fronts) { const d = far(shop.box); if (d < nearest) { nearest = d; best = shop; } }
      return best;
    },
    where(shop) {
      ahead.copy(shop.top).project(camera);
      return { x: (ahead.x + 1) / 2, y: (1 - ahead.y) / 2, seen: ahead.z < 1 && Math.abs(ahead.x) < 1.1 && Math.abs(ahead.y) < 1.1 };
    },
    plain,
  };
}
