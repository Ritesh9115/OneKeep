// One full-screen shader draws every stage of the journey, from the whole Earth
// to the street map. Each pixel is traced back to a longitude and latitude, and
// takes its colour from the sharpest picture that covers it.
import { lens } from './camera.js';

const RAD = Math.PI / 180;

const VERTEX = `#version 300 es
in vec2 at; out vec2 screen;
void main() { screen = at; gl_Position = vec4(at, 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 screen; out vec4 colour;
uniform float aspect, reach, cosLat, sinLat, tilt, haze, space, cloudDrift, cloudFade, mapFade, pixel, bright;
uniform vec2 shift, centre;
uniform sampler2D earth, night, clouds, india, punjab, region, city, map;
uniform vec4 has, box[5];
uniform vec2 span[5];
uniform float hasCity, hasNight;
const float PI = 3.14159265;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 stars(vec2 p) {
  vec3 sum = vec3(0.);
  for (int i = 0; i < 2; i++) {
    float size = i == 0 ? 34. : 70.;
    vec2 cell = floor(p * size), inside = fract(p * size) - .5;
    float seed = hash(cell + float(i) * 17.);
    vec2 offset = (vec2(hash(cell + 3.1), hash(cell + 7.7)) - .5) * .7;
    float glow = smoothstep(.09, 0., length(inside - offset)) * step(.86, seed);
    sum += glow * (.25 + .75 * hash(cell + 9.)) * mix(vec3(1., .86, .74), vec3(.76, .87, 1.), hash(cell + 1.3));
  }
  return sum;
}
// box: centre of the camera inside the picture (0-1); span: pictures per radian.
vec2 inside(int i, vec2 d) { return box[i].xy + d * span[i]; }
float edge(vec2 uv, float feather) {
  vec2 e = smoothstep(vec2(0.), vec2(feather), uv) * smoothstep(vec2(0.), vec2(feather), 1. - uv);
  return e.x * e.y;
}
// Light theme: a few soft orange dots around the Earth.
vec3 dots(vec3 under, vec2 p) {
  for (int i = 0; i < 2; i++) {
    float size = i == 0 ? 3.2 : 6.5;
    vec2 q = p * size + float(i) * 5.3 + vec2(cloudDrift * 60., -cloudDrift * 36.);
    vec2 cell = floor(q);
    float seed = hash(cell + float(i) * 11. + 2.);
    vec2 offset = (vec2(hash(cell + 3.1), hash(cell + 7.7)) - .5) * .6;
    float radius = mix(.035, .1, hash(cell + 5.5));
    float dot_ = smoothstep(radius, radius * .72, length(fract(q) - .5 - offset)) * step(.42, seed);
    under = mix(under, vec3(1., .45, .16), dot_ * mix(.16, .5, hash(cell + 9.)));
  }
  return under;
}
vec3 linear(vec3 c) { return c * c; }

void main() {
  vec2 view = vec2(screen.x * aspect, screen.y) - shift;
  // Lean the camera: rows higher on the screen are further away.
  float away = cos(tilt) - view.y * sin(tilt) / ${lens.toFixed(2)};
  vec2 ground = vec2(view.x * cos(tilt), view.y) / max(away, .05);
  vec2 p = ground * reach;
  float r2 = dot(p, p);

  vec3 sky = vec3(.0011, .0014, .0026) + (bright < .5 && space > 0. ? stars(screen * vec2(aspect, 1.)) * space : vec3(0.));
  float rim = sqrt(r2);
  float halo = exp(-max(rim - 1., 0.) * 13.) * .55 + exp(-max(rim - 1., 0.) * 48.) * .5;
  vec3 sun = normalize(vec3(-.58, .42, .62));
  float lit = clamp(dot(normalize(vec3(p, .35)), sun) * .8 + .38, 0., 1.);
  sky += vec3(.16, .42, 1.) * halo * lit * step(1., rim);

  // Light theme: the Earth floats in a pale morning sky instead of dark space.
  vec3 morning = mix(vec3(.995, .955, .915), vec3(.82, .905, .975), smoothstep(-1., 1., screen.y + screen.x * .25));
  morning -= vec3(.13, .1, .07) * exp(-max(rim - 1., 0.) * 5.5) * (1. - lit * .65);
  morning += vec3(.1) * exp(-max(rim - 1., 0.) * 30.) * lit;
  if (bright > .5 && space > 0.) morning = mix(morning, dots(morning, screen * vec2(aspect, 1.)), space);

  float z = sqrt(max(1. - r2, 0.));
  float h = z * cosLat - p.y * sinLat;
  float ring = sqrt(max(p.x * p.x + h * h, 1e-12));
  float up = p.y * cosLat + z * sinLat;
  // Offsets from the camera centre, arranged to stay exact at street level.
  float dLon = atan(p.x, h);
  float dLat = h > 0. ? atan(p.y - sinLat * p.x * p.x / (ring + h), up * sinLat + ring * cosLat)
    : atan(up, ring) - asin(sinLat);
  vec2 d = vec2(dLon, -dLat);

  vec2 world = centre + d / vec2(2. * PI, PI);
  vec3 ground0 = texture(earth, world).rgb;
  vec3 base = linear(ground0);
  float water = smoothstep(.02, .16, ground0.b - max(ground0.r, ground0.g * .92));
  // Pictures that cannot be seen at this height are not read at all.
  vec2 uv; vec3 found;
  if (has.x > 0. && reach > .0065) { uv = inside(0, d); found = texture(india, uv).rgb;
  base = mix(base, linear(found), edge(uv, .16) * has.x); }
  if (has.y > 0. && reach < .3 && reach > .0012) { uv = inside(1, d); found = texture(punjab, uv).rgb;
  base = mix(base, linear(found) * 1.04, edge(uv, .2) * has.y * smoothstep(.3, .12, reach)); }
  if (has.z > 0. && reach < .03) { uv = inside(2, d); found = texture(region, uv).rgb;
  base = mix(base, linear(found) * 1.5, edge(uv, .16) * has.z * smoothstep(.03, .011, reach)); }
  if (hasCity > 0. && reach < .0065) { uv = inside(3, d); found = texture(city, uv).rgb;
  base = mix(base, linear(found) * 1.45, edge(uv, .1) * hasCity * smoothstep(.0065, .0032, reach)); }

  vec3 normal = vec3(p, z);
  float day = smoothstep(-.12, .42, dot(normal, sun));
  float light = mix(1., mix(.06 + 1.12 * day, .62 + .82 * day, bright), space) * (1. + bright * .16);
  vec3 lamps = vec3(0.);
  float cloud = 0., shade = 0.;
  if (bright < .5 && space * hasNight > 0.) lamps = texture(night, world).rgb;
  if (cloudFade > 0.) {
    cloud = texture(clouds, world + vec2(cloudDrift, 0.)).r * cloudFade;
    shade = texture(clouds, world + vec2(cloudDrift + .0016, .0012)).r * cloudFade;
  }
  vec3 lands = base * light * (1. - shade * .35);
  lands += vec3(1., .72, .38) * lamps * lamps * (1. - day) * 1.5 * space * hasNight * (1. - bright);
  float shine = pow(max(dot(reflect(-sun, normal), vec3(0., 0., 1.)), 0.), 26.);
  lands += vec3(1., .9, .74) * shine * water * .42 * space;
  lands = mix(lands, vec3(.94, .96, 1.) * light, cloud * .88);
  float fresnel = pow(1. - z, 2.6);
  lands = mix(lands, mix(vec3(.2, .5, 1.) * (.12 + day), vec3(.72, .87, 1.), bright), fresnel * .72 * space);

  vec3 shown = sqrt(max(lands, 0.));
  float mapped = 0.;
  if (mapFade * has.w > 0.) {
    uv = inside(4, d);
    mapped = edge(uv, .1) * mapFade * has.w;
    shown = mix(shown, texture(map, uv).rgb, mapped);
  }
  // Distance haze softens the far edge once the camera leans.
  shown = mix(shown, vec3(.62, .72, .8), haze * smoothstep(.35, 1.25, screen.y) * (1. - mapped * .65));

  float surface = smoothstep(1. + pixel * reach, 1. - pixel * reach, rim);
  colour = vec4(mix(mix(sqrt(max(sky, 0.)), morning, bright), shown, surface), 1.);
}`;

export const PICTURES = Object.freeze({
  india: { slot: 0, west: 58, south: 5, east: 97, north: 43 },
  punjab: { slot: 1, west: 72, south: 28.5, east: 79, north: 34.5 },
  region: { slot: 2, west: 75.02, south: 30.72, east: 76.1, north: 31.6 },
  city: { slot: 3, west: 75.47, south: 31.22, east: 75.69, north: 31.42 },
  map: { slot: 4 },
});

export function createGlobe(canvas, { onLost } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: true, powerPreference: 'high-performance' });
  if (!gl) return null;
  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error(gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(gl.getAttribLocation(program, 'at'));
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'at'), 2, gl.FLOAT, false, 0, 0);

  const places = new Map();
  const at = (name) => {
    if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name));
    return places.get(name);
  };
  const units = ['earth', 'night', 'clouds', 'india', 'punjab', 'region', 'city', 'map'];
  const textures = {};
  const fades = {};
  const anisotropy = gl.getExtension('EXT_texture_filter_anisotropic');
  units.forEach((name, unit) => {
    gl.uniform1i(at(name), unit);
    textures[name] = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, textures[name]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    fades[name] = 0;
  });
  const boxes = Object.values(PICTURES).map((box) => ({ ...box }));
  let lost = false;
  canvas.addEventListener('webglcontextlost', (event) => { event.preventDefault(); lost = true; onLost?.(); });

  return {
    maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    has: (name) => fades[name] > 0,
    setPicture(name, image, bounds) {
      if (lost) return;
      const unit = units.indexOf(name);
      const wraps = unit < 3;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wraps ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (anisotropy) gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      if (bounds) Object.assign(boxes[PICTURES[name].slot], bounds);
      fades[name] = Math.max(fades[name], .001);
    },
    // Newly loaded pictures fade in instead of popping. Returns true while fading.
    settle(seconds) {
      let moving = false;
      for (const name of units) {
        if (fades[name] > 0 && fades[name] < 1) {
          fades[name] = Math.min(1, fades[name] + seconds * 2.5);
          moving = true;
        }
      }
      return moving;
    },
    resize(width, height) {
      if (canvas.width === width && canvas.height === height) return;
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    },
    draw(camera, look) {
      if (lost) return;
      const { lon, lat } = camera;
      gl.uniform1f(at('aspect'), canvas.width / canvas.height);
      gl.uniform1f(at('pixel'), 2 / canvas.height);
      gl.uniform1f(at('reach'), camera.reach);
      gl.uniform1f(at('tilt'), camera.tilt);
      gl.uniform1f(at('cosLat'), Math.cos(lat * RAD));
      gl.uniform1f(at('sinLat'), Math.sin(lat * RAD));
      gl.uniform2f(at('shift'), camera.shiftX, camera.shiftY);
      gl.uniform2f(at('centre'), (lon + 180) / 360, (90 - lat) / 180);
      gl.uniform1f(at('space'), look.space);
      gl.uniform1f(at('bright'), look.bright);
      gl.uniform1f(at('haze'), look.haze);
      gl.uniform1f(at('mapFade'), look.map);
      gl.uniform1f(at('cloudFade'), look.clouds * fades.clouds);
      gl.uniform1f(at('cloudDrift'), look.drift);
      gl.uniform4f(at('has'), fades.india, fades.punjab, fades.region, fades.map);
      gl.uniform1f(at('hasCity'), fades.city);
      gl.uniform1f(at('hasNight'), fades.night);
      const box = new Float32Array(20);
      const span = new Float32Array(10);
      boxes.forEach((b, i) => {
        if (b.west === undefined) return;
        box[i * 4] = (lon - b.west) / (b.east - b.west);
        box[i * 4 + 1] = (b.north - lat) / (b.north - b.south);
        span[i * 2] = 1 / RAD / (b.east - b.west);
        span[i * 2 + 1] = 1 / RAD / (b.north - b.south);
      });
      gl.uniform4fv(at('box'), box);
      gl.uniform2fv(at('span'), span);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      Object.values(textures).forEach((texture) => gl.deleteTexture(texture));
      gl.deleteProgram(program);
    },
  };
}
