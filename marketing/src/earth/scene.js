import * as THREE from 'three';
import { beat, cameraDistance, clamp, coordinates, damping, journeyProgress, OPENING_ORBIT, openingExit, renderPixelRatio, sceneProgress } from './math.js';
import { advanceLocality, chapterLabel, geoProgress, localityProgress, STREET_SWITCH, streetVeil } from '../delivery/timeline.js';
import { marketInteraction } from '../delivery/vendors.js';
import { createDescent } from './descent.js';
import { EARTH_RADIUS_METRES, handoffProgress, JALANDHAR, routeAltitude, routeLabel, supportedProgress, wgs84Position } from './route.js';
import { atmosphereShader, cloudShader, surfaceShader, vertexShader } from './shaders.js';

const presets = [
  { name: 'low', ratio: 1.25, segments: 64, pixels: 950_000 },
  { name: 'medium', ratio: 1.6, segments: 96, pixels: 1_900_000 },
];
const asset = (name) => import.meta.env.BASE_URL + 'earth/' + name;

async function readTexture(name, signal, colorSpace = THREE.NoColorSpace) {
  const response = await fetch(asset(name), { signal });
  if (!response.ok) throw new Error(`Earth asset ${name} returned ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { imageOrientation: 'flipY', colorSpaceConversion: 'none' });
  if (signal.aborted) {
    bitmap.close();
    signal.throwIfAborted();
  }
  const texture = new THREE.Texture(bitmap);
  texture.colorSpace = colorSpace;
  if (!name.startsWith('india')) texture.wrapS = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

export async function mountEarth({ root, pin, journey, location, onProgress, onVendor, signal }) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, powerPreference: 'low-power' });
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    const message = [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)]
      .filter(Boolean).join(' ');
    throw new Error(message || 'Earth shader failed to link');
  };
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(37, 1, .1, 30);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const narrow = matchMedia('(max-width: 760px)');
  const pointerDevice = matchMedia('(pointer: fine)');
  const diagnostic = new URLSearchParams(window.location.search).has('earthDiagnostics');
  const sun = new THREE.Vector3(1, 0, 0);
  let descent;
  const anchor = new THREE.Vector3(...coordinates(JALANDHAR.anchor.lat, JALANDHAR.anchor.lon));
  const marker = new THREE.Vector3();
  const ellipsoid = new THREE.Vector3();
  const pointOnEarth = new THREE.Vector3();
  const aim = new THREE.Vector3();
  let tileLatitude = OPENING_ORBIT.latitude;
  let tileLongitude = OPENING_ORBIT.longitude;
  const direction = new THREE.Vector3();
  const goal = new THREE.Vector3();
  const opening = new THREE.Vector3(...coordinates(OPENING_ORBIT.latitude, OPENING_ORBIT.longitude));
  const viewDirection = new THREE.Vector3();
  const orbit = new THREE.Quaternion();
  const fullTurn = new THREE.Quaternion();
  const selectedTurn = new THREE.Quaternion();
  const identity = new THREE.Quaternion();
  const coverage = { india: false, punjab: false, jalandhar: false };
  const controls = new AbortController();
  const jobs = new AbortController();
  const materials = [];
  const textures = [];
  const shells = [];
  const initialQuality = narrow.matches || (navigator.hardwareConcurrency || 4) <= 4 ? 0 : 1;
  let quality = initialQuality;
  let width = 0;
  let height = 0;
  let travel = 0;
  let journeyTop = 0;
  let frame = 0;
  let prior = 0;
  let scrollProgress = 0;
  let idle = 0;
  let pointerX = 0;
  let pointerY = 0;
  let lookX = 0;
  let lookY = 0;
  let slow = 0;
  let visible = true;
  let loaded = false;
  let lost = false;
  let disposed = false;
  let selected = location;
  let geometry;
  let samples = [];
  let scrollTarget = 0;
  let bufferWidth = 0;
  let bufferHeight = 0;
  let bufferRatio = 0;
  let surface;
  let cloudShell;
  let pointerOverGlobe = false;
  let lastShift = NaN;
  let cloudsReady = false;
  let dampedRoute = 0;
  let routeBlend = 0;
  let baseFov = 37;
  let lastProjection = NaN;
  let street;
  let streetJob;
  let streetState = 'idle';
  let local = 0;
  let interactive = false;
  let heldVendor = null;
  let hoverVendor = null;
  let hoverExit;
  let touchId = null;
  let touchX = NaN;
  let touchY = NaN;

  function updateVendor() {
    const id = hoverVendor || heldVendor;
    street?.choose(id, heldVendor);
    onVendor(id);
    schedule();
  }

  function manageStreet(requested, route) {
    if ((!route || requested < .19) && local <= .001) {
      streetJob?.abort();
      streetJob = null;
      street?.dispose();
      street = null;
      streetState = 'idle';
    } else if (route && requested >= .43 && !streetJob && !street) {
      const job = new AbortController();
      streetJob = job;
      streetState = 'loading';
      void import('../delivery/street.js').then(({ loadStreet }) =>
        loadStreet(renderer, job.signal, quality > 0)).then((loadedStreet) => {
        if (job.signal.aborted || disposed) {
          loadedStreet.dispose();
          return;
        }
        street = loadedStreet;
        streetState = 'ready';
        schedule();
      }).catch((error) => {
        if (job.signal.aborted) return;
        streetState = 'unavailable';
        schedule();
        console.warn('WYNKIE stayed at the Jalandhar satellite view.', error);
      });
    }
  }

  function attachTexture(texture) {
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = Math.min(initialQuality ? 8 : 4, renderer.capabilities.getMaxAnisotropy());
    textures.push(texture);
    renderer.initTexture(texture);
    return texture;
  }

  async function addDetail(name, apply, colorSpace) {
    try {
      const texture = await readTexture(name, jobs.signal, colorSpace);
      if (disposed) {
        texture.dispose();
        texture.image.close();
        return;
      }
      apply(attachTexture(texture));
      schedule();
    } catch (error) {
      if (!jobs.signal.aborted) console.warn(`WYNKIE optional Earth layer ${name} is unavailable.`, error);
    }
  }

  function dispose() {
    clearTimeout(hoverExit);
    journey.classList.remove('storefront-hit');
    if (disposed) return;
    disposed = true;
    controls.abort();
    jobs.abort();
    descent?.dispose();
    streetJob?.abort();
    street?.dispose();
    cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    observer.disconnect();
    for (const material of materials) material.dispose();
    for (const texture of textures) {
      texture.dispose();
      texture.image.close();
    }
    geometry?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
    root.classList.remove('ready');
    pin.hidden = true;
  }

  function syncScroll() {
    scrollTarget = sceneProgress(journeyTop - window.scrollY, travel);
    schedule();
  }

  function resize() {
    width = root.clientWidth;
    height = root.clientHeight;
    if (!width || !height) return;
    journeyTop = journey.getBoundingClientRect().top + window.scrollY;
    travel = Math.max(0, journey.offsetHeight - journey.firstElementChild.offsetHeight);
    syncScroll();
    const preset = presets[quality];
    const ratio = renderPixelRatio(devicePixelRatio, width, height, preset.ratio, preset.pixels);
    if (width !== bufferWidth || height !== bufferHeight || ratio !== bufferRatio) {
      renderer.setDrawingBufferSize(width, height, ratio);
      bufferWidth = width;
      bufferHeight = height;
      bufferRatio = ratio;
    }
    camera.aspect = width / height;
    baseFov = narrow.matches ? Math.max(47, THREE.MathUtils.radToDeg(2 * Math.atan(.25 / camera.aspect))) : 37;
    camera.fov = baseFov;
    lastProjection = lastShift = NaN;
    camera.updateProjectionMatrix();
  }

  function setQuality(level) {
    quality = level;
    if (!geometry) {
      const segments = presets[initialQuality].segments;
      geometry = new THREE.SphereGeometry(1, segments, segments / 2);
    }
    resize();
  }

  function addShell(fragmentShader, uniforms, scale, settings = {}) {
    const material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader,
      uniforms: { sun: { value: sun }, ...uniforms },
      ...settings,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.setScalar(scale);
    mesh.renderOrder = shells.length;
    materials.push(material);
    shells.push(mesh);
    scene.add(mesh);
    return mesh;
  }

  function focusPoint() {
    direction.fromArray(coordinates(selected.lat, selected.lon));
    goal.copy(direction);
    fullTurn.setFromUnitVectors(opening, goal);
  }

  function schedule() {
    if (!frame && loaded && visible && !document.hidden && !lost && !disposed) frame = requestAnimationFrame(render);
  }

  function render(now) {
    frame = 0;
    const elapsed = prior ? (now - prior) / 1000 : 0;
    prior = now;
    const dt = Math.min(elapsed, .1);
    if (!visible || document.hidden || lost || disposed || !width || !height) return;
    const reduced = motion.matches;
    const blend = reduced ? 1 : damping(6, dt);
    const target = reduced ? 0 : scrollTarget;
    scrollProgress = Math.abs(target - scrollProgress) < .00005 ? target :
      scrollProgress + (target - scrollProgress) * blend;
    const progress = journeyProgress(scrollProgress);
    const journeyTarget = journeyProgress(target);
    lookX += ((reduced ? 0 : pointerX) - lookX) * blend;
    lookY += ((reduced ? 0 : pointerY) - lookY) * blend;
    idle += reduced ? 0 : dt;
    const route = selected.demo === true && !reduced;
    manageStreet(journeyTarget, route);
    const holdingCity = local > .001;
    const geographicTarget = geoProgress(holdingCity ? 1 : journeyTarget);
    const geographicScroll = geoProgress(holdingCity ? 1 : progress);
    const activeTiles = descent.update(geographicTarget, Math.min(dampedRoute, geographicScroll), route,
      tileLatitude, tileLongitude, JALANDHAR.anchor, dt);
    const { lat: targetLat, lon: targetLon } = JALANDHAR.anchor;
    coverage.india = descent.ready(6, targetLat, targetLon);
    coverage.punjab = descent.ready(9, targetLat, targetLon);
    coverage.jalandhar = descent.ready(13, targetLat, targetLon, 3);
    const desiredRoute = route ? supportedProgress(geographicTarget, coverage) : 0;
    dampedRoute = Math.abs(desiredRoute - dampedRoute) < .00005 ? desiredRoute :
      dampedRoute + (desiredRoute - dampedRoute) * blend;
    // Asset readiness can delay the descent, but it cannot bypass the opening.
    const routePosition = Math.min(geographicScroll, dampedRoute);
    const nextLocal = route && street && routePosition >= .90 ? localityProgress(progress) : 0;
    local = reduced ? 0 : advanceLocality(local, nextLocal, dt, blend);
    const showStreet = street && local >= STREET_SWITCH;
    const nextInteractive = Boolean(showStreet) && marketInteraction(local);
    if (interactive !== nextInteractive) {
      interactive = nextInteractive;
      if (!interactive) {
        clearTimeout(hoverExit);
        hoverExit = undefined;
        journey.classList.remove('storefront-hit');
        touchId = null;
        heldVendor = hoverVendor = null;
        street?.choose(null, null);
        onVendor(null);
      }
    }
    routeBlend += ((route ? 1 : 0) - routeBlend) * blend;
    const visualProgress = route ? routePosition : progress;
    const heroExit = openingExit(scrollProgress);
    const turn = beat(visualProgress, .35, .62);
    const settled = beat(visualProgress, .69, .94);
    selectedTurn.slerp(fullTurn, blend);
    orbit.copy(identity).slerp(selectedTurn, turn);
    viewDirection.copy(opening).applyQuaternion(orbit);
    if (route) viewDirection.lerp(anchor, beat(routePosition, .62, .74)).normalize();
    if (reduced) viewDirection.copy(direction);
    const environmental = (1 - turn) * Math.sin(idle * .22) * .023;
    const lock = 1 - beat(routePosition, .56, .74);
    const heading = (lookX * .056 + environmental) * (1 - .90 * settled) * lock;
    const latitude = clamp(Math.asin(viewDirection.y) + lookY * .044 * (1 - settled) * lock, -1.569, 1.569);
    const longitude = Math.atan2(-viewDirection.z, viewDirection.x) + heading;
    tileLatitude = THREE.MathUtils.radToDeg(latitude);
    tileLongitude = THREE.MathUtils.radToDeg(longitude);
    const altitude = routeAltitude(routePosition);
    const fallbackDistance = cameraDistance(progress);
    const distance = THREE.MathUtils.lerp(fallbackDistance, 1 + altitude / EARTH_RADIUS_METRES, routeBlend);
    const horizontal = Math.cos(latitude) * distance;
    camera.position.set(horizontal * Math.cos(longitude), distance * Math.sin(latitude), -horizontal * Math.sin(longitude));
    const ellipsoidMix = beat(routePosition, .35, .56);
    wgs84Position(latitude, longitude, altitude, ellipsoid);
    wgs84Position(latitude, longitude, 0, pointOnEarth);
    camera.position.lerp(ellipsoid, ellipsoidMix);
    aim.copy(pointOnEarth).multiplyScalar(ellipsoidMix);
    camera.up.set(0, 1, 0);
    camera.lookAt(aim);
    surface.scale.setScalar(1.003 + .001 * ellipsoidMix);
    const desiredNear = Math.max(.0002, Math.min(.10, (distance - 1) * .08));
    const zoomLens = beat(routePosition, .67, .89);
    const cityFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.min(.208, .208 / camera.aspect)));
    const fov = THREE.MathUtils.lerp(baseFov, cityFov, zoomLens);
    // A small camera-relative offset lights the full visible daylight hemisphere.
    sun.copy(camera.position).normalize();
    sun.y += .18;
    sun.normalize();
    const shift = 1 - heroExit;
    if (!(Math.abs(shift - lastShift) < .00005) ||
        !(Math.abs(fov - lastProjection) < .005) ||
        Math.abs(desiredNear - camera.near) > Math.max(.00001, desiredNear * .03)) {
      camera.near = desiredNear;
      camera.fov = fov;
      lastProjection = fov;
      camera.setViewOffset(width, height, narrow.matches ? 0 : -width * .253 * shift, narrow.matches ? height * .235 * shift : 0, width, height);
      lastShift = shift;
    }
    const uniforms = surface.material.uniforms;
    uniforms.cloudOffset.value = (idle * .00029) % 1;
    cloudShell.material.uniforms.cloudOffset.value = uniforms.cloudOffset.value;
    const layersBlend = reduced ? 1 : damping(3, dt);
    uniforms.cloudsOn.value += ((cloudsReady ? 1 : 0) - uniforms.cloudsOn.value) * layersBlend;
    cloudShell.material.uniforms.cloudFade.value = (1 - .60 * settled) * (1 - beat(routePosition, .47, .67)) * uniforms.cloudsOn.value;
    cloudShell.visible = cloudsReady && routePosition < .675;
    shells[2].visible = routePosition < .65;
    uniforms.analyticMix.value = ellipsoidMix;
    uniforms.cloudShadows.value = quality > 0 ? 1 : 0;
    const fallbackHandoff = routePosition >= .9 && streetState === 'unavailable' ?
      handoffProgress(localityProgress(progress)) : 0;
    onProgress(visualProgress, heroExit, route ? (showStreet ? chapterLabel(local) :
      routePosition >= .90 && localityProgress(progress) > 0 && streetState === 'loading' ?
        'Jalandhar · Preparing the neighbourhood' : routeLabel(routePosition)) : null,
      showStreet ? 0 : routePosition, fallbackHandoff, streetVeil(local), showStreet, interactive, local,
      reduced || !travel ? 0 : beat(window.scrollY - journeyTop - travel, 0, height * .70));
    try {
      if (showStreet) street.render(local, width, height, dt);
      else renderer.render(scene, camera);
    } catch (error) {
      if (showStreet) {
        street.dispose();
        street = null;
        streetState = 'unavailable';
        local = 0;
        console.warn('WYNKIE kept the satellite view after a street rendering error.', error);
        schedule();
        return;
      }
      dispose();
      root.dataset.state = 'unavailable';
      root.dispatchEvent(new Event('earthunavailable'));
      console.warn('WYNKIE Earth could not render.', error);
      return;
    }
    marker.copy(direction).multiplyScalar(1.008).project(camera);
    pin.hidden = Boolean(showStreet) || routePosition > .65 || direction.dot(camera.position) <= 1.02 || Math.abs(marker.x) > .89 || Math.abs(marker.y) > .83;
    if (!pointerOverGlobe) pointerX = pointerY = 0;
    if (!pin.hidden) {
      pin.style.transform = `translate3d(${(marker.x + 1) * width / 2}px, ${(1 - marker.y) * height / 2}px, 0)`;
    }

    if (elapsed > 0 && !reduced && visible && !document.hidden) {
      const mobile = narrow.matches;
      slow = elapsed > (mobile ? .037 : .023) ? slow + dt : Math.max(0, slow - 2 * dt);
      if (quality > 0 && slow > 4) {
        setQuality(quality - 1);
        slow = 0;
      }
      if (diagnostic) {
        samples.push(elapsed * 1000);
        if (samples.length === 180) {
          const ordered = samples.sort((a, b) => a - b);
          const average = ordered.reduce((total, value) => total + value, 0) / ordered.length;
          root.dispatchEvent(new CustomEvent('earthmetrics', { detail: {
            quality: presets[quality].name, averageFps: 1000 / average,
            medianFps: 1000 / ((ordered[89] + ordered[90]) / 2), p95Ms: ordered[170],
            maxMs: ordered.at(-1), ...renderer.info.render,
            textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries,
            width: renderer.domElement.width, height: renderer.domElement.height,
            progress, routePosition, locality: local,
          } }));
          samples = [];
        }
      }
    }
    const settling = Math.abs(target - scrollProgress) > .00005 || Math.abs(desiredRoute - dampedRoute) > .00005 ||
      Math.abs(Number(route) - routeBlend) > .00005 || selectedTurn.angleTo(fullTurn) > .00005 ||
      Math.abs(lookX - pointerX) + Math.abs(lookY - pointerY) > .00005 || Math.abs(nextLocal - local) > .00005;
    if (!reduced && (cloudShell.visible || settling || activeTiles || (showStreet && street.animating()))) schedule();
    else prior = 0;
  }

  const resizeObserver = new ResizeObserver(() => { resize(); schedule(); });
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    prior = 0;
    schedule();
  });
  const listen = (target, type, handler) => target.addEventListener(type, handler, { passive: type === 'scroll', signal: controls.signal });
  try {
    signal?.throwIfAborted();
    signal?.addEventListener('abort', dispose, { once: true, signal: controls.signal });
    setQuality(initialQuality);
    const { maxTextureSize } = renderer.capabilities;
    const dayName = initialQuality && maxTextureSize >= 4096 ? 'day-high.jpg' :
      maxTextureSize >= 2048 ? 'day-medium.jpg' : 'day-low.jpg';
    const day = attachTexture(await readTexture(dayName, jobs.signal, THREE.SRGBColorSpace));
    const uniform = (value) => ({ value });
    surface = addShell(surfaceShader, {
      dayMap: uniform(day), cloudMap: uniform(day),
      tileAtlas: uniform(null), tileIndexMap: uniform(null), tileMaxLevel: uniform(3),
      tileWindows: uniform(Array.from({ length: 10 }, () => new THREE.Vector2())),
      analyticMix: uniform(0), cloudOffset: uniform(0), cloudShadows: uniform(0), cloudsOn: uniform(0),
    }, 1.003);
    descent = createDescent(renderer, surface.material.uniforms, schedule);
    cloudShell = addShell(cloudShader, { cloudMap: uniform(day), cloudOffset: uniform(0), cloudFade: uniform(1) }, 1.004, {
      transparent: true, depthWrite: false,
    });
    cloudShell.visible = false;
    addShell(atmosphereShader, {}, 1.010, {
      transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
    });
    // Link every program before any scroll beat becomes visible.
    cloudShell.visible = true;
    renderer.compile(scene, camera);
    cloudShell.visible = false;
    void addDetail(initialQuality ? 'clouds.jpg' : 'clouds-low.jpg', (texture) => {
      surface.material.uniforms.cloudMap.value = texture;
      cloudsReady = true;
      cloudShell.material.uniforms.cloudMap.value = texture;
      cloudShell.visible = true;
    });
    focusPoint();
    selectedTurn.copy(fullTurn);
    scrollProgress = motion.matches ? 0 : scrollTarget;
    listen(renderer.domElement, 'webglcontextlost', (event) => {
      event.preventDefault();
      lost = true;
      root.dataset.state = 'context-lost';
      pin.hidden = true;
    });
    listen(renderer.domElement, 'webglcontextrestored', () => {
      lost = false;
      prior = 0;
      root.dataset.state = 'ready';
      schedule();
    });
    function pickVendor(event) {
      const area = root.getBoundingClientRect();
      return street.pick(2 * (event.clientX - area.left) / width - 1, 1 - 2 * (event.clientY - area.top) / height);
    }
    listen(journey, 'pointerdown', (event) => {
      if (event.pointerType !== 'mouse' && interactive && event.isPrimary) {
        touchId = event.pointerId;
        touchX = event.clientX;
        touchY = event.clientY;
      }
    });
    listen(journey, 'pointercancel', (event) => {
      if (event.pointerId === touchId) touchId = null;
    });
    listen(journey, 'pointerup', (event) => {
      if (event.pointerId !== touchId) return;
      touchId = null;
      const movement = Math.hypot(event.clientX - touchX, event.clientY - touchY);
      touchX = touchY = NaN;
      if (!interactive || !(movement < 12) || event.target.closest('a, button, details, #vendor-panel')) return;
      const id = pickVendor(event);
      cancelHoverExit();
      heldVendor = id && heldVendor !== id ? id : null;
      hoverVendor = null;
      updateVendor();
    });
    function clearHoverSoon() {
      if (hoverExit || !hoverVendor) return;
      hoverExit = setTimeout(() => {
        hoverExit = undefined;
        hoverVendor = null;
        updateVendor();
      }, 200);
    }
    function cancelHoverExit() {
      clearTimeout(hoverExit);
      hoverExit = undefined;
    }
    listen(journey, 'pointermove', (event) => {
      if (event.pointerId === touchId && Math.hypot(event.clientX - touchX, event.clientY - touchY) >= 12) {
        touchId = null;
      }
      if (!pointerDevice.matches || event.pointerType !== 'mouse') return;
      if (interactive) {
        if (event.target.closest('#vendor-panel')) {
          cancelHoverExit();
          journey.classList.remove('storefront-hit');
          return;
        }
        const id = event.target.closest('a, button, details') ? null : pickVendor(event);
        journey.classList.toggle('storefront-hit', Boolean(id));
        if (id) {
          cancelHoverExit();
          if (id !== hoverVendor) {
            hoverVendor = id;
            updateVendor();
          }
        } else {
          clearHoverSoon();
        }
        return;
      }
      const area = root.getBoundingClientRect();
      const shift = 1 - openingExit(scrollProgress);
      const x = (event.clientX - area.left) / width - (narrow.matches ? .5 : .5 + .253 * shift);
      const y = (event.clientY - area.top) / height - (narrow.matches ? .5 - .235 * shift : .5);
      pointerOverGlobe = !event.target.closest('button, a, details') &&
        Math.hypot(x * width, y * height) < height * (.32 + .40 * beat(journeyProgress(scrollProgress), .25, .72));
      pointerX = clamp(x * 4, -1, 1);
      pointerY = clamp(-y * 3, -1, 1);
      schedule();
    });
    listen(journey, 'pointerleave', () => {
      pointerOverGlobe = false;
      pointerX = pointerY = 0;
      journey.classList.remove('storefront-hit');
      if (interactive) clearHoverSoon();
      schedule();
    });
    listen(window, 'scroll', syncScroll);
    listen(document, 'visibilitychange', () => { prior = 0; schedule(); });
    listen(motion, 'change', () => { prior = 0; resize(); schedule(); });
    root.append(renderer.domElement);
    resizeObserver.observe(root);
    resizeObserver.observe(journey);
    observer.observe(root);
    loaded = true;
    root.classList.add('ready');
    root.dataset.state = 'ready';
    resize();
    schedule();
    return {
      chooseVendor(id) {
        if (!interactive) return;
        cancelHoverExit();
        hoverVendor = null;
        heldVendor = heldVendor === id ? null : id;
        updateVendor();
      },
      select(place) { selected = place; focusPoint(); schedule(); },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
