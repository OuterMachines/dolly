const SHARED = /* glsl */ `
float roundedBox(vec2 point, vec2 halfSize, float radius) {
  vec2 q = abs(point) - halfSize + radius;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

float hash12(vec2 point) {
  vec3 p3 = fract(vec3(point.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
`

export const WINDOW_VERTEX = /* glsl */ `
uniform vec2 windowSize;
varying vec2 vPoint;
varying vec3 vWorld;
varying float vDepth;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vPoint = vec2(position.x + windowSize.x * 0.5, windowSize.y * 0.5 - position.y);
  vec4 view = viewMatrix * world;
  vDepth = -view.z;
  gl_Position = projectionMatrix * view;
}
`

export const WINDOW_FRAGMENT = /* glsl */ `
precision highp float;
out highp vec4 fragColor;

uniform sampler2D keyFrom;
uniform sampler2D keyTo;
uniform sampler2D keyUnder;
uniform vec4 paintFrom;
uniform vec4 paintTo;
uniform float keyMix;
uniform vec4 revealRect;
uniform float revealX;
uniform float revealOn;
uniform vec4 caretRect;
uniform float caretLevel;
uniform vec3 caretColor;
uniform float caretWidth;
uniform vec2 windowSize;
uniform vec3 lights;
uniform float display;
uniform float density;
uniform float gap;
uniform float rowTop;
uniform float rowBottom;
uniform float glow;
uniform float detailFrom;
uniform float detailTo;
uniform float mipBias;
uniform float sheen;
uniform float rimWidth;
uniform float rim;
uniform float fresnelPower;
uniform float corner;
uniform vec2 poolCentre;
uniform float poolSigma;
uniform float poolLow;
uniform float poolHigh;
uniform vec3 lightPosition;
uniform float depthInAlpha;
uniform float silhouette;
uniform vec3 pointer;
uniform float pointerPress;

varying vec2 vPoint;
varying vec3 vWorld;
varying float vDepth;

${SHARED}

float inside(vec4 rect, vec2 point) {
  vec2 low = rect.xy;
  vec2 high = rect.xy + rect.zw;
  return step(low.x, point.x) * step(point.x, high.x) * step(low.y, point.y) * step(point.y, high.y);
}

float cover(vec4 rect, vec2 point, float aa) {
  vec2 low = rect.xy;
  vec2 high = rect.xy + rect.zw;
  float x = smoothstep(low.x - aa, low.x + aa, point.x) - smoothstep(high.x - aa, high.x + aa, point.x);
  float y = smoothstep(low.y - aa, low.y + aa, point.y) - smoothstep(high.y - aa, high.y + aa, point.y);
  return clamp(x, 0.0, 1.0) * clamp(y, 0.0, 1.0);
}

vec3 sampleKey(sampler2D key, vec4 paint, vec2 point, vec3 under, vec2 gx, vec2 gy) {
  vec3 base = textureGrad(key, point / windowSize, gx, gy).rgb;
  vec4 padded = vec4(paint.xy - 0.75, paint.zw + 1.5);
  float painted = inside(padded, point) * step(0.001, paint.z);
  return mix(base, under, painted);
}

vec3 light(vec3 color, vec2 point, vec2 centre, vec3 tint, float aa) {
  float distanceToCentre = length(point - centre);
  float disc = 1.0 - smoothstep(6.0 - aa, 6.0 + aa, distanceToCentre);
  float edge = smoothstep(4.6, 6.0, distanceToCentre) * 0.22;
  return mix(color, tint * (1.0 - edge), disc);
}

const vec2 ARROW[7] = vec2[7](
  vec2(0.0, 0.0),
  vec2(0.0, 16.2),
  vec2(3.9, 12.5),
  vec2(6.4, 18.3),
  vec2(9.1, 17.2),
  vec2(6.6, 11.5),
  vec2(11.7, 11.5)
);

float arrow(vec2 p) {
  float d = dot(p - ARROW[0], p - ARROW[0]);
  float s = 1.0;
  for (int i = 0; i < 7; i++) {
    int j = (i + 6) % 7;
    vec2 e = ARROW[j] - ARROW[i];
    vec2 w = p - ARROW[i];
    vec2 b = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    d = min(d, dot(b, b));
    bvec3 c = bvec3(p.y >= ARROW[i].y, p.y < ARROW[j].y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) {
      s = -s;
    }
  }
  return s * sqrt(d);
}

vec3 drawPointer(vec3 color, vec2 point, float aa) {
  if (pointer.z <= 0.0) {
    return color;
  }
  float scale = 1.0 - 0.1 * pointerPress;
  vec2 local = (point - pointer.xy) / scale;
  float shade = 1.0 - smoothstep(-0.6, 2.6, arrow(local - vec2(0.3, 1.3)));
  color = mix(color, color * 0.35, shade * 0.55 * pointer.z);
  float shape = arrow(local);
  float outline = 1.0 - smoothstep(-aa, aa, shape);
  float fill = 1.0 - smoothstep(-aa, aa, shape + 1.15);
  color = mix(color, vec3(1.0), outline * pointer.z);
  return mix(color, vec3(0.0), fill * pointer.z);
}

vec3 twin(vec2 point, vec2 gx, vec2 gy, float aa) {
  vec3 under = textureGrad(keyUnder, point / windowSize, gx, gy).rgb;
  vec3 color = mix(
    sampleKey(keyFrom, paintFrom, point, under, gx, gy),
    sampleKey(keyTo, paintTo, point, under, gx, gy),
    keyMix
  );
  vec4 region = vec4(revealRect.x - 1.0, revealRect.y - 3.0, revealRect.z + 10.0, revealRect.w + 6.0);
  float hidden = revealOn * inside(region, point) * step(revealX, point.x);
  color = mix(color, under, hidden);
  vec4 caret = vec4(caretRect.x, caretRect.y, caretWidth, caretRect.w);
  color = mix(color, caretColor, caretLevel * cover(caret, point, aa));
  if (lights.z > 0.5) {
    color = light(color, point, lights.xy, vec3(1.0, 0.1144, 0.0953), aa);
    color = light(color, point, lights.xy + vec2(20.0, 0.0), vec3(0.9911, 0.5089, 0.0262), aa);
    color = light(color, point, lights.xy + vec2(40.0, 0.0), vec3(0.0222, 0.5776, 0.0619), aa);
  }
  return drawPointer(color, point, aa);
}

float band(float value, float low, float high, float width) {
  return smoothstep(low - width, low + width, value) - smoothstep(high - width, high + width, value);
}

vec3 subpixelMask(vec2 cell, vec2 footprint) {
  float x = cell.x * 3.0;
  float wx = max(footprint.x * 1.5, 0.0001);
  float wy = max(footprint.y * 0.5, 0.0001);
  float rows = band(cell.y, rowTop, rowBottom, wy);
  return vec3(
    band(x, gap, 1.0 - gap, wx),
    band(x, 1.0 + gap, 2.0 - gap, wx),
    band(x, 2.0 + gap, 3.0 - gap, wx)
  ) * rows;
}

void main() {
  if (silhouette > 0.5) {
    fragColor = vec4(1.0, 1.0, 1.0, mix(1.0, vDepth, depthInAlpha));
    return;
  }
  vec2 point = vPoint;
  vec2 uv = point / windowSize;
  float bias = exp2(mipBias);
  vec2 gx = dFdx(uv) * bias;
  vec2 gy = dFdy(uv) * bias;
  float aa = max(0.5 * max(length(dFdx(point)), length(dFdy(point))), 0.05);
  vec3 smoothColor = twin(point, gx, gy, aa);

  vec2 pixel = point * density;
  vec2 footprint = fwidth(pixel);
  float detail = 1.0 - smoothstep(detailFrom, detailTo, max(footprint.x, footprint.y));
  vec3 color = smoothColor;
  if (detail > 0.0) {
    vec2 cellCentre = (floor(pixel) + 0.5) / density;
    vec3 lit = twin(cellCentre, vec2(0.0), vec2(0.0), 0.02);
    float fill = ((1.0 - 2.0 * gap) / 3.0) * (rowBottom - rowTop);
    vec3 mask = subpixelMask(fract(pixel), footprint);
    vec3 emitted = lit * (mask * (1.0 / fill) * (1.0 - glow) + glow);
    color = mix(smoothColor, emitted, detail);
  }

  vec2 fromPool = vWorld.xy - poolCentre;
  float pool = exp(-dot(fromPool, fromPool) / (2.0 * poolSigma * poolSigma));
  color *= mix(poolLow, poolHigh, pool) * display;

  vec3 normal = vec3(0.0, 0.0, 1.0);
  vec3 toCamera = normalize(cameraPosition - vWorld);
  float fresnel = pow(1.0 - max(dot(normal, toCamera), 0.0), fresnelPower);
  vec3 toLight = normalize(lightPosition - vWorld);
  float highlight = pow(max(dot(normal, normalize(toLight + toCamera)), 0.0), 24.0);
  color += vec3(1.0, 0.97, 0.93) * sheen * (pool + 6.0 * fresnel + 3.0 * highlight);

  float inward = -roundedBox(point - windowSize * 0.5, windowSize * 0.5, corner);
  float rimMask = 1.0 - smoothstep(0.0, max(rimWidth, 0.001), inward);
  color += vec3(rim) * rimMask * (0.6 + pool + 4.0 * fresnel);

  fragColor = vec4(color, mix(1.0, vDepth, depthInAlpha));
}
`

export const SURFACE_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying float vDepth;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vec4 view = viewMatrix * world;
  vDepth = -view.z;
  gl_Position = projectionMatrix * view;
}
`

export const SURFACE_FRAGMENT = /* glsl */ `
precision highp float;
out highp vec4 fragColor;

uniform vec2 windowSize;
uniform float corner;
uniform float lift;
uniform float albedo;
uniform float shadowStrength;
uniform float softness;
uniform float spill;
uniform float falloff;
uniform float display;
uniform vec2 poolCentre;
uniform float poolSigma;
uniform float depthInAlpha;

varying vec3 vWorld;
varying float vDepth;

${SHARED}

void main() {
  vec2 point = vWorld.xy;
  float edge = roundedBox(point, windowSize * 0.5, corner);
  float penumbra = lift * softness + 6.0;
  float occlusion = 1.0 - smoothstep(-penumbra, penumbra * 1.6, edge);
  float shadow = 1.0 - shadowStrength * occlusion;
  vec2 fromPool = point - poolCentre;
  float wide = poolSigma * 2.4;
  float pool = exp(-dot(fromPool, fromPool) / (2.0 * wide * wide));
  float fall = exp(-length(point) / falloff);
  float glowSpill = display * spill * exp(-max(edge, 0.0) / (lift * 3.0 + 40.0)) * (1.0 - 0.7 * occlusion);
  vec3 color = vec3(albedo) * (0.18 + 0.82 * pool) * fall * shadow + vec3(0.55, 0.62, 0.75) * glowSpill;
  fragColor = vec4(color, mix(1.0, vDepth, depthInAlpha));
}
`

export const QUAD_VERTEX = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const COC = /* glsl */ `
uniform float focus;
uniform float blur;
uniform float maxBlur;
uniform vec2 resolution;

float cocPx(float depth) {
  return min(blur * abs(1.0 - focus / max(depth, 0.001)), maxBlur) * resolution.y;
}
`

export const TILE_FRAGMENT = /* glsl */ `
precision highp float;
out highp vec4 fragColor;

uniform sampler2D sceneMap;
uniform float tile;

${COC}

void main() {
  vec2 origin = floor(gl_FragCoord.xy) * tile;
  float largest = 0.0;
  for (int y = 0; y < 16; y++) {
    for (int x = 0; x < 16; x++) {
      vec2 pixel = min(origin + (vec2(float(x), float(y)) + 0.5) * (tile / 16.0), resolution - 1.0);
      largest = max(largest, cocPx(texelFetch(sceneMap, ivec2(pixel), 0).a));
    }
  }
  fragColor = vec4(largest, 0.0, 0.0, 1.0);
}
`

export const DOF_FRAGMENT = /* glsl */ `
precision highp float;
out highp vec4 fragColor;

uniform sampler2D sceneMap;
uniform sampler2D tileMap;
uniform float samples;
uniform float frame;

varying vec2 vUv;

${COC}
${SHARED}

void main() {
  vec2 texel = 1.0 / resolution;
  vec4 centre = textureLod(sceneMap, vUv, 0.0);
  float centreCoc = cocPx(centre.a);
  ivec2 tiles = textureSize(tileMap, 0);
  ivec2 tile = ivec2(vUv * vec2(tiles));
  float radius = centreCoc;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 neighbour = clamp(tile + ivec2(x, y), ivec2(0), tiles - 1);
      radius = max(radius, texelFetch(tileMap, neighbour, 0).r);
    }
  }
  if (radius < 0.75) {
    fragColor = centre;
    return;
  }
  float spacing = radius * 1.7724539 / sqrt(samples);
  float spin = hash12(gl_FragCoord.xy + frame * 13.0) * 6.2831853;
  vec3 total = centre.rgb;
  float count = 1.0;
  for (int index = 0; index < 512; index++) {
    float i = float(index);
    if (i >= samples) {
      break;
    }
    float distanceOut = sqrt((i + 0.5) / samples) * radius;
    float angle = i * 2.39996323 + spin;
    vec4 tap = textureLod(sceneMap, vUv + vec2(cos(angle), sin(angle)) * distanceOut * texel, 0.0);
    float tapCoc = cocPx(tap.a);
    if (tap.a > centre.a) {
      tapCoc = min(tapCoc, centreCoc * 2.0);
    }
    float weight = smoothstep(distanceOut - spacing, distanceOut + 0.5 * spacing, tapCoc);
    total += mix(total / count, tap.rgb, weight);
    count += 1.0;
  }
  fragColor = vec4(total / count, centre.a);
}
`

export const BLOOM_DOWN_FRAGMENT = /* glsl */ `
precision highp float;
out highp vec4 fragColor;

uniform sampler2D source;
uniform vec2 texel;
uniform float prefilter;
uniform float threshold;
uniform float exposure;

varying vec2 vUv;

vec3 tap(vec2 uv) {
  vec3 color = texture(source, uv).rgb;
  if (prefilter > 0.5) {
    color *= exposure;
    float peak = max(color.r, max(color.g, color.b));
    color *= max(peak - threshold, 0.0) / max(peak, 0.0001);
  }
  return color;
}

void main() {
  vec3 sum = tap(vUv) * 4.0;
  sum += tap(vUv - texel);
  sum += tap(vUv + texel);
  sum += tap(vUv + vec2(texel.x, -texel.y));
  sum += tap(vUv - vec2(texel.x, -texel.y));
  fragColor = vec4(sum / 8.0, 1.0);
}
`

export const BLOOM_UP_FRAGMENT = /* glsl */ `
precision highp float;
out highp vec4 fragColor;

uniform sampler2D source;
uniform sampler2D base;
uniform vec2 texel;

varying vec2 vUv;

void main() {
  vec3 sum = texture(source, vUv + vec2(-2.0 * texel.x, 0.0)).rgb;
  sum += texture(source, vUv + vec2(-texel.x, texel.y)).rgb * 2.0;
  sum += texture(source, vUv + vec2(0.0, 2.0 * texel.y)).rgb;
  sum += texture(source, vUv + vec2(texel.x, texel.y)).rgb * 2.0;
  sum += texture(source, vUv + vec2(2.0 * texel.x, 0.0)).rgb;
  sum += texture(source, vUv + vec2(texel.x, -texel.y)).rgb * 2.0;
  sum += texture(source, vUv + vec2(0.0, -2.0 * texel.y)).rgb;
  sum += texture(source, vUv + vec2(-texel.x, -texel.y)).rgb * 2.0;
  fragColor = vec4(sum / 12.0 + texture(base, vUv).rgb, 1.0);
}
`

export const FINAL_FRAGMENT = /* glsl */ `
precision highp float;
out highp vec4 fragColor;

uniform sampler2D imageMap;
uniform sampler2D bloomMap;
uniform sampler2D titleMap;
uniform float exposure;
uniform float bloomStrength;
uniform float shoulder;
uniform float vignette;
uniform float grain;
uniform float fade;
uniform float titleOpacity;
uniform float frame;
uniform float flip;
uniform float aspect;
uniform float deepen;
uniform float glitch;
uniform float glitchSeed;

varying vec2 vUv;

${SHARED}

vec2 scanline(vec2 uv) {
  float row = floor(gl_FragCoord.y / 3.0);
  float jitter = (hash12(vec2(row, glitchSeed)) - 0.5) * 0.012 * glitch;
  float bands = mix(5.0, 14.0, hash12(vec2(glitchSeed, 1.7)));
  float band = floor(uv.y * bands + hash12(vec2(glitchSeed, 4.2)) * 3.0);
  float torn = step(1.0 - 0.45 * glitch, hash12(vec2(band * 1.31, glitchSeed + 3.1)));
  float tear = (hash12(vec2(band, glitchSeed)) - 0.5) * 0.09 * glitch * torn;
  float slip = (hash12(vec2(glitchSeed, 7.7)) - 0.5) * 0.03 * glitch;
  return vec2(uv.x + jitter + tear, fract(uv.y + slip));
}

vec3 sampleImage(vec2 uv, float exposure, float bloomStrength) {
  return texture(imageMap, uv).rgb * exposure + texture(bloomMap, uv).rgb * bloomStrength;
}

vec3 shoulderCurve(vec3 value, float knee) {
  vec3 over = max(value - knee, 0.0);
  return min(value, vec3(knee)) + (1.0 - knee) * (1.0 - exp(-over / (1.0 - knee)));
}

float encode(float value) {
  return value <= 0.0031308 ? 12.92 * value : 1.055 * pow(value, 1.0 / 2.4) - 0.055;
}

void main() {
  vec2 uv = vec2(vUv.x, mix(vUv.y, 1.0 - vUv.y, flip));
  vec2 shifted = glitch > 0.0 ? scanline(uv) : uv;
  vec3 color = sampleImage(uv, exposure, bloomStrength);
  if (glitch > 0.0) {
    float split = 0.005 * glitch;
    color = vec3(
      sampleImage(shifted + vec2(split, 0.0), exposure, bloomStrength).r,
      sampleImage(shifted, exposure, bloomStrength).g,
      sampleImage(shifted - vec2(split, 0.0), exposure, bloomStrength).b
    );
  }
  color = shoulderCurve(max(color, 0.0), shoulder);
  vec2 centred = (uv - 0.5) * vec2(aspect, 1.0);
  color *= 1.0 - vignette * 0.5 * smoothstep(0.25, 1.05, length(centred));
  vec3 shown = vec3(encode(color.r), encode(color.g), encode(color.b));
  if (deepen > 0.5) {
    vec3 display = pow(clamp(shown, 0.0, 1.0), vec3(2.4));
    shown = vec3(encode(display.r), encode(display.g), encode(display.b));
  }
  float noise = hash12(gl_FragCoord.xy + frame * 17.0) + hash12(gl_FragCoord.xy * 1.37 + frame * 29.0) - 1.0;
  shown += noise * grain * (0.25 + 0.75 * sqrt(clamp(shown, 0.0, 1.0)));
  shown *= 1.0 - fade;
  vec4 title = texture(titleMap, shifted);
  shown = mix(shown, title.rgb, title.a * titleOpacity);
  if (glitch > 0.0) {
    float line = 0.5 + 0.5 * sin(gl_FragCoord.y * 1.5707963);
    shown *= 1.0 - 0.45 * glitch * line;
    float bar = exp(-pow((uv.y - fract(glitchSeed * 0.137)) / 0.012, 2.0));
    shown += vec3(0.75, 0.85, 1.0) * 0.22 * glitch * bar;
    shown *= 1.0 + 0.25 * glitch * (hash12(vec2(glitchSeed, 9.0)) - 0.4);
  }
  shown += (hash12(gl_FragCoord.xy + 0.37) - 0.5) / 255.0;
  fragColor = vec4(clamp(shown, 0.0, 1.0), 1.0);
}
`
