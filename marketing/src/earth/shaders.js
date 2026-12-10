export const vertexShader = /* glsl */ `
  varying vec2 mapUv;
  varying vec3 worldPoint;
  varying vec3 worldNormal;
  void main() {
    mapUv = uv;
    vec4 p = modelMatrix * vec4(position, 1.);
    worldPoint = p.xyz;
    worldNormal = mat3(modelMatrix) * normal;
    gl_Position = projectionMatrix * viewMatrix * p;
  }
`;

const common = /* glsl */ `
  uniform vec3 sun;
  varying vec2 mapUv;
  varying vec3 worldPoint;
  varying vec3 worldNormal;

  vec3 exposure(vec3 linearLight) {
    linearLight = max(linearLight, vec3(0.));
    return linearLight / (1. + .35 * linearLight);
  }
  float cloudOpacity(float value) {
    return 1. - exp(-2.4 * pow(smoothstep(.10, .94, value), 1.35));
  }

`;

export const surfaceShader = common + /* glsl */ `
  uniform sampler2D dayMap;
  uniform sampler2D cloudMap;
  uniform highp sampler2DArray tileAtlas;
  uniform sampler2D tileIndexMap;
  uniform vec2 tileWindows[10];
  uniform int tileMaxLevel;
  uniform float analyticMix;
  uniform float cloudOffset;
  uniform float cloudsOn;
  uniform float cloudShadows;

  vec2 tileEntry(ivec2 lookup, int row) {
    if (any(lessThan(lookup, ivec2(0))) || any(greaterThanEqual(lookup, ivec2(8)))) return vec2(0.);
    return texelFetch(tileIndexMap, ivec2(lookup.x, row * 8 + lookup.y), 0).rg;
  }

  float joinedEdge(float distanceToEdge, float alpha, ivec2 neighbour, int row) {
    if (distanceToEdge >= .23) return alpha;
    float adjacent = min(alpha, tileEntry(neighbour, row).g);
    return mix(adjacent, alpha, smoothstep(0., .23, distanceToEdge));
  }

  vec3 tiledColour(vec2 coordinate, vec3 base) {
    vec3 composed = vec3(0.);
    float remaining = 1.;
    for (int z = 13; z >= 4; --z) {
      if (z > tileMaxLevel) continue;
      int row = z - 4;
      float count = float(1 << z);
      vec2 uv = vec2(fract(coordinate.x), clamp(1. - coordinate.y, 0., .999999));
      vec2 position = uv * vec2(2. * count, count);
      vec2 cell = floor(position);
      ivec2 lookup = ivec2(cell - tileWindows[row]);
      vec2 entry = tileEntry(lookup, row);
      float layer = floor(entry.x * 255. + .5) - 1.;
      if (layer < 0. || entry.y < .002) continue;
      vec2 within = fract(position);
      float alpha = min(
        min(joinedEdge(within.x, entry.y, lookup + ivec2(-1,0), row),
          joinedEdge(1. - within.x, entry.y, lookup + ivec2(1,0), row)),
        min(joinedEdge(within.y, entry.y, lookup + ivec2(0,-1), row),
          joinedEdge(1. - within.y, entry.y, lookup + ivec2(0,1), row)));
      if (alpha < .002) continue;
      vec2 tileUv = (within * 256. + 2.) / 260.;
      vec3 sampleColour = texture(tileAtlas, vec3(tileUv, layer)).rgb;
      composed += sampleColour * alpha * remaining;
      remaining *= 1. - alpha;
      if (remaining < .002) break;
    }
    return composed + base * remaining;
  }

  void main() {
    vec3 radial = normalize(worldNormal);
    vec2 coordinate = mapUv;
    if (analyticMix > .001) {
      // At close range, intersect the camera ray with the sphere instead of
      // treating the proxy triangles as the ground surface.
      vec3 ray = normalize(worldPoint - cameraPosition);
      vec3 inverseRadii = vec3(6371000. / 6378137., 6371000. / 6356752.314245, 6371000. / 6378137.);
      vec3 origin = cameraPosition * inverseRadii;
      vec3 rayScaled = ray * inverseRadii;
      float a = dot(rayScaled, rayScaled);
      float b = dot(origin, rayScaled);
      float c = dot(origin, origin) - 1.;
      float d = b*b - a*c;
      if (d < 0. || b >= 0.) discard;
      float t = c / (-b + sqrt(d));
      vec3 ground = normalize((cameraPosition + ray * t) * inverseRadii * inverseRadii);
      vec2 hit = vec2(atan(-ground.z, ground.x) / 6.28318530718 + .5,
        asin(clamp(ground.y, -1., 1.)) / 3.14159265359 + .5);
      coordinate = mix(mapUv, hit, analyticMix);
      radial = normalize(mix(radial, ground, analyticMix));
    }
    vec3 base = texture2D(dayMap, coordinate).rgb;
    if (tileMaxLevel >= 4) base = tiledColour(coordinate, base);
    vec3 view = normalize(cameraPosition - worldPoint);
    vec3 east = normalize(vec3(radial.z, 0., -radial.x) + vec3(1e-6, 0., 0.));
    vec3 north = normalize(cross(radial, east));
    // Blue Marble has colour but no water channel.
    float water = smoothstep(.013, .061, base.b - max(base.r, base.g));
    float sunCos = dot(radial, sun);
    float lightAngle = max(dot(radial, sun), 0.);
    float facing = max(dot(radial, view), 0.);
    float visibility = 1.;
    if (cloudShadows > .5 && cloudsOn > .001 && sunCos > .02) {
      vec2 shift = vec2(dot(east, sun), dot(north, sun)) * (.0012 / max(sunCos, .23));
      shift.x /= max(.16, length(radial.xz));
      visibility -= .33 * cloudsOn * cloudOpacity(texture2D(cloudMap, coordinate + shift + vec2(cloudOffset, 0.)).r);
    }

    vec3 halfVector = normalize(view + sun);
    float reflection = pow(max(dot(radial, halfVector), 0.), 85.);
    float fresnel = .021 + .27 * pow(1. - facing, 5.);
    vec3 specular = vec3(.79, .88, 1.) * water * reflection * fresnel * 4.5 * visibility;
    vec3 light = base * (.30 + .97 * lightAngle * visibility);
    gl_FragColor = vec4(exposure(light + specular), 1.);
    #include <colorspace_fragment>
  }
`;

export const cloudShader = common + /* glsl */ `
  uniform sampler2D cloudMap;
  uniform float cloudOffset;
  uniform float cloudFade;
  void main() {
    vec3 n = normalize(worldNormal);
    float density = cloudOpacity(texture2D(cloudMap, mapUv + vec2(cloudOffset, 0.)).r);
    float illumination = dot(n, sun);
    vec3 light = vec3(.88, .93, 1.) * (.33 + .67 * max(illumination, 0.));
    gl_FragColor = vec4(exposure(light), density * cloudFade * .74);
    #include <colorspace_fragment>
  }
`;

export const atmosphereShader = common + /* glsl */ `
  void main() {
    vec3 n = normalize(worldNormal);
    vec3 v = normalize(cameraPosition - worldPoint);
    float tangent = abs(dot(v, n));
    float solar = smoothstep(-.09, .32, dot(n, sun));
    float cosine = dot(v, sun);
    float rayleighPhase = .75 * (1. + cosine * cosine);
    float thickness = exp(-15. * tangent);
    gl_FragColor = vec4(.115, .36, .73, thickness * .17 * solar * rayleighPhase);
    #include <colorspace_fragment>
  }
`;
