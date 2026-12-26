// The people in the story, their scooter and the parcel. Figures face +z.
import * as THREE from 'three';
import { build, glossy, isSimple, plate } from './kit.js';

const HIP = .86;
const limb = (radius, length, tint, extra) => build((kit) => {
  kit.add(new THREE.CapsuleGeometry(radius, length - radius, isSimple() ? 2 : 4, isSimple() ? 6 : 10), tint, 0, -length / 2, 0);
  extra?.(kit);
});
const joint = (parent, x, y, z) => { const group = new THREE.Group(); group.position.set(x, y, z); parent.add(group); return group; };

export function person({ skin = '#b97a56', top = '#2a9d8f', legs = '#2d3142', shoes = '#3a2e2a', hair = '#1d1614', sleeve = skin, look = 'short', cloth = '#f4a226', apron, kurta = false }) {
  const root = new THREE.Group();
  const hips = joint(root, 0, HIP, 0);
  const body = joint(hips, 0, 0, 0);
  body.add(build((kit) => {
    kit.add(new THREE.CapsuleGeometry(.155, .34, isSimple() ? 2 : 6, isSimple() ? 8 : 16), top, 0, .27, 0, 0, 0, 0, new THREE.Vector3(1.16, 1, .82));
    kit.ball(.17, 0, .02, 0, kurta ? top : legs, 1.06, .7, .86);
    if (kurta) kit.add(new THREE.CylinderGeometry(.17, .25, .46, 18, 1, true), top, 0, -.16, 0, 0, 0, 0, new THREE.Vector3(1.05, 1, .85));
    if (apron) { kit.soft(.3, .5, .03, 0, .12, .135, apron, .02); kit.soft(.2, .2, .03, 0, .44, .125, apron, .02); }
    kit.tube(.055, .065, .1, 0, .575, 0, skin);
  }));
  const head = joint(body, 0, .76, 0);
  head.add(build((kit) => {
    kit.ball(.15, 0, 0, 0, skin, .92, 1.08, .96, 20);
    kit.ball(.024, 0, -.012, .147, skin, .8, 1, 1, 8);
    for (const side of [-1, 1]) {
      kit.ball(.016, side * .052, .018, .136, '#1a1412', 1, 1.15, .6, 8);
      kit.box(.044, .009, .012, side * .053, .053, .137, hair);
      kit.ball(.03, side * .138, -.005, 0, skin, .5, 1, .8, 8);
    }
    kit.box(.05, .009, .012, 0, -.062, .134, '#8d4a3c');
    if (look === 'short') kit.ball(.158, 0, .035, -.022, hair, .97, 1, .98, 18);
    if (look === 'bun') { kit.ball(.16, 0, .03, -.026, hair, .99, 1.03, .98, 18); kit.ball(.07, 0, .06, -.17, hair); }
    if (look === 'pagri') {
      // A tied turban: stacked, slightly turned wraps.
      for (let i = 0; i < 5; i++) kit.add(new THREE.TorusGeometry(.128 - i * .015, .042, isSimple() ? 4 : 8, isSimple() ? 9 : 22), i % 2 ? cloth : '#e58f12', 0, .06 + i * .03, -.012, Math.PI / 2 + (i % 2 ? .16 : -.16), 0, 0);
      kit.ball(.11, 0, .17, -.012, cloth, 1, .62, 1);
      kit.ball(.125, 0, -.075, .03, hair, .9, .68, .95);
    }
    if (look === 'helmet') {
      kit.add(new THREE.SphereGeometry(.185, isSimple() ? 12 : 24, isSimple() ? 7 : 16, 0, Math.PI * 2, 0, Math.PI * .56), '#ff5722', 0, .03, -.012);
      kit.box(.235, .02, .09, 0, .058, .17, '#2a2d34');
      kit.box(.05, .012, .3, 0, .213, -.02, '#ffffff');
    }
  }, look === 'helmet' ? glossy : undefined));
  const parts = {};
  for (const [name, side] of [['l', 1], ['r', -1]]) {
    const arm = joint(body, side * .205, .47, 0);
    arm.rotation.z = side * .1;
    arm.add(limb(.05, .28, top));
    const elbow = joint(arm, 0, -.27, 0);
    elbow.add(limb(.04, .25, sleeve, (kit) => kit.ball(.045, 0, -.27, 0, skin)));
    const leg = joint(hips, side * .088, 0, 0);
    leg.add(limb(.075, .43, legs));
    const knee = joint(leg, 0, -.42, 0);
    knee.add(limb(.06, .4, legs, (kit) => kit.soft(.1, .075, .25, 0, -.405, .045, shoes, .035)));
    Object.assign(parts, { [`${name}Arm`]: arm, [`${name}Elbow`]: elbow, [`${name}Leg`]: leg, [`${name}Knee`]: knee });
  }
  return { root, hips, body, head, ...parts };
}

// Angles are "how far forward", in radians: [left arm, left elbow, right arm, right elbow, left leg, left knee, right leg, right knee, lean]
export const POSES = {
  stand: [.06, .2, .06, .2, 0, 0, 0, 0, 0],
  carry: [.62, .95, .62, .95, 0, 0, 0, 0, 0],
  phone: [.1, .3, .72, 1.5, 0, 0, 0, 0, .02],
  ride: [1.02, .3, 1.02, .3, 1.32, 1.42, 1.32, 1.42, .1],
  wave: [.06, .2, 2.75, .35, 0, 0, 0, 0, 0],
};
const mixed = new Array(9);
export function pose(figure, from, to = from, amount = 0) {
  for (let i = 0; i < 9; i++) mixed[i] = from[i] + (to[i] - from[i]) * amount;
  figure.lArm.rotation.x = -mixed[0]; figure.lElbow.rotation.x = -mixed[1];
  figure.rArm.rotation.x = -mixed[2]; figure.rElbow.rotation.x = -mixed[3];
  figure.lLeg.rotation.x = -mixed[4]; figure.lKnee.rotation.x = mixed[5];
  figure.rLeg.rotation.x = -mixed[6]; figure.rKnee.rotation.x = mixed[7];
  figure.body.rotation.x = mixed[8];
}
export function stride(figure, metres, amount = 1, swingArms = true) {
  const swing = Math.sin(metres * 4.4) * .5 * amount;
  figure.lLeg.rotation.x += -swing; figure.rLeg.rotation.x += swing;
  figure.lKnee.rotation.x += Math.max(0, -Math.sin(metres * 4.4 + .9)) * .75 * amount;
  figure.rKnee.rotation.x += Math.max(0, Math.sin(metres * 4.4 + .9)) * .75 * amount;
  if (swingArms) { figure.lArm.rotation.x += swing * .8; figure.rArm.rotation.x += -swing * .8; }
  figure.hips.position.y = HIP - Math.abs(Math.sin(metres * 4.4)) * .02 * amount;
}

export function scooter() {
  const root = new THREE.Group();
  root.add(build((kit) => {
    const shell = '#f7f4ee';
    kit.soft(.4, .36, .95, 0, .56, -.46, shell, .16);
    kit.soft(.36, .08, .62, 0, .31, .17, '#3a3d45', .03);
    kit.soft(.44, .74, .1, 0, .63, .5, shell, .05, 0, -.24);
    kit.soft(.2, .3, .04, 0, .66, .565, '#ff5722', .02, 0, -.24);
    kit.soft(.3, .12, .8, 0, .79, -.36, '#26282e', .05);
    kit.tube(.03, .03, .62, 0, .72, .55, '#8c919b', 10, -.24);
    kit.soft(.26, .2, .2, 0, 1.02, .47, shell, .08);
    kit.tube(.018, .018, .7, 0, 1.06, .42, '#2a2c32', 10, 0, Math.PI / 2);
    for (const side of [-1, 1]) {
      kit.tube(.026, .026, .13, side * .31, 1.06, .42, '#17181b', 10, 0, Math.PI / 2);
      kit.tube(.008, .008, .2, side * .24, 1.16, .43, '#2a2c32', 6);
      kit.ball(.06, side * .27, 1.27, .43, '#cfd8e3', 1.2, .8, .3);
    }
    kit.soft(.17, .1, .46, 0, .5, .74, shell, .05, 0, .12);
    kit.tube(.035, .035, .5, .2, .27, -.62, '#9298a3', 10, Math.PI / 2);
    kit.soft(.2, .05, .04, 0, .66, -.945, '#d7263d', .015);
    kit.box(.2, .11, .015, 0, .5, -.95, '#f7d046');
    kit.box(.44, .03, .44, 0, .9, -.76, '#2a2c32');
  }, glossy));
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(.075, 16, 10), new THREE.MeshBasicMaterial({ color: '#fff4d6' }));
  lamp.position.set(0, 1.02, .55);
  lamp.scale.z = .5;
  root.add(lamp);

  const box = new THREE.Group();
  box.position.set(0, .92, -.76);
  box.add(build((kit) => { kit.soft(.54, .5, .52, 0, .25, 0, '#ff5722', .05); kit.box(.545, .015, .525, 0, .43, 0, '#c63d12'); }));
  for (const [x, z, yaw] of [[0, -.264, Math.PI], [.274, 0, Math.PI / 2], [-.274, 0, -Math.PI / 2]]) {
    const sign = plate(.44, .17, 'WYNKIE');
    sign.position.set(x, .23, z);
    sign.rotation.y = yaw;
    box.add(sign);
  }
  root.add(box);

  const wheels = [-.56, .72].map((z) => {
    const wheel = new THREE.Group();
    wheel.add(build((kit) => {
      kit.add(new THREE.TorusGeometry(.2, .062, isSimple() ? 5 : 10, isSimple() ? 12 : 26), '#1b1c20', 0, 0, 0, 0, Math.PI / 2);
      kit.tube(.13, .13, .07, 0, 0, 0, '#aab0ba', 18, 0, Math.PI / 2);
      for (let i = 0; i < 5; i++) kit.box(.075, .03, .3, 0, 0, 0, '#6d727c', 0, i * Math.PI / 5);
    }));
    wheel.position.set(0, .262, z);
    root.add(wheel);
    return wheel;
  });
  return { root, wheels, lamp, box };
}

export function parcel() {
  const root = new THREE.Group();
  root.add(build((kit) => {
    const card = '#c99a63';
    kit.box(.4, .02, .32, 0, .01, 0, '#b4854f');
    for (const s of [-1, 1]) { kit.box(.4, .28, .015, 0, .14, s * .152, card); kit.box(.015, .28, .32, s * .192, .14, 0, '#bf9059'); }
  }));
  const lid = new THREE.Group();
  const flaps = [-1, 1].map((side) => {
    const hinge = joint(lid, 0, .28, side * .16);
    hinge.add(build((kit) => kit.box(.4, .012, .16, 0, 0, -side * .08, '#d3a670')));
    return { hinge, side };
  });
  const tape = build((kit) => { kit.box(.402, .006, .07, 0, .289, 0, '#ff5722'); for (const s of [-1, 1]) kit.box(.006, .12, .07, s * .202, .23, 0, '#ff5722'); });
  const sign = plate(.24, .09, 'WYNKIE');
  sign.position.set(0, .13, .161);
  root.add(lid, tape, sign);
  return { root, close(amount) { for (const { hinge, side } of flaps) hinge.rotation.x = side * (1 - amount) * 2.1; tape.visible = amount > .97; } };
}
