export const MAX_RIPPLES = 16

/**
 * Unit vector from the chopstick tip back towards the hand, in bowl units (y
 * up). Close to upright, so the tip sits only a little left of the hand and
 * still reaches the right edge of the soup when the bowl nearly fills a phone.
 */
export const STICK_DIR = { x: 0.25 / Math.hypot(0.25, 0.97), y: -0.97 / Math.hypot(0.25, 0.97) }
/** Distance from the chopstick tip to the hand under the pointer, in bowl units. */
export const GRIP = 0.72

/* ------------------------------------------------------------------ */
/* Pass 1: splat oil particles into a density field.                   */
/* ------------------------------------------------------------------ */

export const splatVertex = /* glsl */ `#version 300 es
in vec2 aPos;          // particle position in bowl units
in float aFilm;        // 0 away from a seam, ±1 for the two sides of one
out float vFilm;
uniform vec2 uCenter;  // bowl centre, canvas device pixels
uniform float uScale;  // device pixels per bowl unit
uniform vec2 uCanvas;  // canvas size, device pixels
uniform float uPointSize;
void main() {
  vec2 px = uCenter + aPos * uScale;
  gl_Position = vec4(px / uCanvas * 2.0 - 1.0, 0.0, 1.0);
  gl_PointSize = uPointSize;
  vFilm = aFilm;
}
`

export const splatFragment = /* glsl */ `#version 300 es
precision highp float;
uniform float uGain;
in float vFilm;
out vec4 outColor;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 >= 1.0) discard;
  float w = 1.0 - r2;
  w = w * w * w * uGain;
  // r: oil density; g: which side of a seam; b: how much of it borders a seam.
  outColor = vec4(w, w * vFilm, w * abs(vFilm), 1.0);
}
`

/* ------------------------------------------------------------------ */
/* Pass 2: the scene: table, bowl, broth, oil, chopsticks.            */
/* ------------------------------------------------------------------ */

export const fullscreenVertex = /* glsl */ `#version 300 es
in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

export const sceneFragment = /* glsl */ `#version 300 es
precision highp float;

#define MAX_RIPPLES ${MAX_RIPPLES}

uniform vec2 uCenter;
uniform float uScale;
uniform vec2 uCanvas;
uniform float uTime;
uniform sampler2D uField;
uniform vec2 uFieldTexel;    // 1 / field texture size
uniform float uFieldUnits;   // bowl units per field texel
uniform float uFieldGain;    // field value = texture * this
uniform float uThreshold;    // field value at the oil edge
uniform float uSeam;         // 1 if the field can hold the signed seam channels
uniform vec4 uRipples[MAX_RIPPLES];   // x, y, start time, strength
uniform vec4 uTip;                    // x, y, down (0..1), visible (0/1)
uniform float uDark;                  // 0 light theme, 1 dark theme

out vec4 outColor;

const float RIM_INNER = 1.0;
const float RIM_OUTER = 1.16;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

float capsule(vec2 p, vec2 a, vec2 b, float r0, float r1, out float along) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  along = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * along) - mix(r0, r1, along);
}

float field(vec2 uv) {
  return texture(uField, uv).r * uFieldGain;
}

// Which side of a seam between two stuck droplets, from -1 to 1 (0 on the seam).
float seamSide(vec2 uv) {
  vec3 t = texture(uField, uv).rgb;
  return t.g / max(t.b, 1e-4);
}

vec2 rippleOffset(vec2 p) {
  vec2 off = vec2(0.0);
  for (int i = 0; i < MAX_RIPPLES; i++) {
    vec4 r = uRipples[i];
    float age = uTime - r.z;
    if (r.w <= 0.0 || age < 0.0 || age > 2.0) continue;
    vec2 d = p - r.xy;
    float dist = length(d) + 1e-4;
    float front = age * 0.5;
    float env = exp(-age * 2.5) * exp(-abs(dist - front) * 24.0);
    off += d / dist * sin((dist - front) * 80.0) * env * r.w * 0.004;
  }
  return off;
}

// Plain table surface: the same colour as the page (--bg, light #efeae2 / dark #181715).
const vec3 TABLE_LIGHT = vec3(0.937, 0.918, 0.886);
const vec3 TABLE_DARK = vec3(0.094, 0.09, 0.082);

vec3 tableColor(vec2 p) {
  return mix(TABLE_LIGHT, TABLE_DARK, uDark);
}

vec3 brothColor(vec2 p, float r) {
  vec3 c = mix(vec3(0.86, 0.6, 0.3), vec3(0.72, 0.46, 0.2), smoothstep(0.2, 1.0, r));
  float cloud = fbm(p * 2.2 + vec2(uTime * 0.03, -uTime * 0.02));
  c *= 0.97 + cloud * 0.06;
  float wallShadow = smoothstep(0.82, 1.0, length(p - vec2(-0.06, 0.08)));
  c *= 1.0 - wallShadow * 0.18;
  return c;
}

// Soft reflection of a window above the table, seen on the liquid surface.
float skyReflection(vec2 p, vec3 n) {
  vec2 refl = p * 0.35 + n.xy * 1.2;
  float win = smoothstep(0.35, 0.0, length((refl - vec2(-0.32, 0.38)) * vec2(1.0, 1.6)));
  return win;
}

// Paints one cartoon shape (soft shading plus a thin darker outline) over col.
void paint(inout vec4 col, float d, float r, vec3 base) {
  float aa = 1.5 / uScale;
  float m = 1.0 - smoothstep(-aa, aa, d);
  if (m <= 0.0) return;
  float depth = clamp(-d / r, 0.0, 1.0);
  vec3 c = base * (0.84 + 0.16 * sqrt(depth));
  float edge = 1.0 - smoothstep(0.0, 2.2 / uScale, -d);
  c = mix(c, base * 0.62, edge * 0.8);
  col = vec4(mix(col.rgb, c, m), max(col.a, m));
}

const vec2 STICK_DIR = vec2(${STICK_DIR.x.toFixed(6)}, ${STICK_DIR.y.toFixed(6)});
const float GRIP = ${GRIP.toFixed(6)};
const float HAND_R = 0.1;

// A single round cartoon hand holding a pair of chopsticks.
// The hand's centre (under the pointer) sits GRIP behind the tip.
vec4 chopsticks(vec2 p, out float shadow) {
  shadow = 0.0;
  if (uTip.w < 0.5) return vec4(0.0);

  float lift = 1.0 - uTip.z;
  vec2 dir = STICK_DIR;
  vec2 side = vec2(-dir.y, dir.x);
  vec2 hand = uTip.xy + dir * GRIP;
  vec2 tip = uTip.xy + vec2(0.0, lift * 0.02);
  const float LEN = 1.1;

  // One soft shadow for the hand and sticks, further away while lifted.
  vec2 so = vec2(0.035, -0.05) * (0.25 + lift);
  float hs = length(p - so - hand) - HAND_R;
  shadow = (1.0 - smoothstep(-0.02, 0.04 + lift * 0.03, hs)) * 0.18;

  vec4 col = vec4(0.0);
  for (int k = 0; k < 2; k++) {
    // The two sticks straddle the line from the tip to the hand, so the hand
    // sits between them, with their tips side by side at the same height.
    float sk = float(k) - 0.5;
    vec2 a = tip + vec2(sk * 0.036, 0.0);
    vec2 b = a + dir * LEN + side * sk * 0.06;
    float t;
    float d = capsule(p, a, b, 0.009, 0.022, t);

    float ts;
    float ds = capsule(p, a + so, b + so, 0.009, 0.022, ts);
    shadow = max(shadow, (1.0 - smoothstep(-0.01, 0.03 + lift * 0.02, ds)) * 0.16);

    float aa = 1.5 / uScale;
    float m = 1.0 - smoothstep(-aa, aa, d);
    if (m <= 0.0) continue;

    float across = clamp(-d / mix(0.009, 0.022, t), 0.0, 1.0);
    vec3 wood = mix(vec3(0.72, 0.56, 0.38), vec3(0.9, 0.78, 0.6), across);
    wood *= 0.92 + 0.08 * noise(vec2(t * 60.0, float(k) * 7.0));
    // The dipped end is wet and darker.
    wood *= 1.0 - uTip.z * 0.25 * (1.0 - smoothstep(0.0, 0.04, t));
    col = vec4(mix(col.rgb, wood, m), max(col.a, m));
  }

  vec3 skin = mix(vec3(0.98, 0.84, 0.72), vec3(0.86, 0.7, 0.58), uDark);
  paint(col, length(p - hand) - HAND_R, HAND_R, skin);
  return col;
}

void main() {
  vec2 p = (gl_FragCoord.xy - uCenter) / uScale;
  float r = length(p);
  vec3 color;

  if (r > RIM_OUTER) {
    color = tableColor(p);
    // One soft shadow under the bowl.
    float sd = length(p - vec2(0.0, -0.05));
    color *= 1.0 - (1.0 - smoothstep(RIM_OUTER - 0.03, RIM_OUTER + 0.16, sd)) * mix(0.09, 0.45, uDark);
  } else if (r > RIM_INNER) {
    // Plain porcelain lip, gently rounded: white in the light theme, dark glaze in the dark one.
    float t = (r - RIM_INNER) / (RIM_OUTER - RIM_INNER);
    float slope = cos(t * 3.14159);
    float lit = dot(p / r, normalize(vec2(-0.5, 0.6))) * slope;
    vec3 glaze = mix(vec3(0.985, 0.98, 0.97), vec3(0.2, 0.19, 0.18), uDark);
    color = glaze * (mix(0.93, 0.9, uDark) + mix(0.05, 0.16, uDark) * lit);
    color *= mix(0.92, 1.0, smoothstep(0.0, 0.25, t));
    float edge = smoothstep(RIM_OUTER - 1.5 / uScale, RIM_OUTER, r);
    color = mix(color, tableColor(p) * 0.9, edge);
  } else {
    vec2 wave = rippleOffset(p);
    vec2 q = p + wave;

    // Meniscus where the chopstick pierces the surface.
    if (uTip.w > 0.5 && uTip.z > 0.5) {
      vec2 d = q - uTip.xy;
      float dist = length(d) + 1e-4;
      q += d / dist * exp(-dist * 45.0) * 0.01;
    }

    // Sample the oil field where the (rippled) surface is.
    vec2 uv = gl_FragCoord.xy / uCanvas + wave * uScale / uCanvas;
    float f = field(uv);
    vec2 e = uFieldTexel;
    vec2 grad = vec2(field(uv + vec2(e.x, 0.0)) - field(uv - vec2(e.x, 0.0)),
                     field(uv + vec2(0.0, e.y)) - field(uv - vec2(0.0, e.y))) / (2.0 * uFieldUnits);

    float aaw = clamp(length(grad) / uScale * 1.2, 1e-3, 0.6);
    float oil = smoothstep(uThreshold - aaw, uThreshold + aaw, f);

    // Two droplets stuck together keep a hairline of soup between them.
    const float SEAM_HALF = 0.0035;
    float seamOn = 0.0;
    float seamD = 1.0;
    if (uSeam > 0.5 && oil > 0.0) {
      vec3 t = texture(uField, uv).rgb;
      seamOn = smoothstep(0.15, 0.35, t.b / max(t.r, 1e-4));
      if (seamOn > 0.0) {
        vec2 sg = vec2(seamSide(uv + vec2(e.x, 0.0)) - seamSide(uv - vec2(e.x, 0.0)),
                       seamSide(uv + vec2(0.0, e.y)) - seamSide(uv - vec2(0.0, e.y))) / (2.0 * uFieldUnits);
        seamD = abs(t.g / max(t.b, 1e-4)) / max(length(sg), 1e-3);
      }
    }
    float seamAa = 1.0 / uScale;
    float seam = (1.0 - smoothstep(SEAM_HALF - seamAa, SEAM_HALF + seamAa, seamD)) * seamOn;
    oil *= 1.0 - seam;

    // Oil on soup is a film a fraction of a millimetre thick: optically flat.
    // Distance to the oil edge in bowl units (positive inside).
    float gl = max(length(grad), 1e-3);
    float dEdge = (f - uThreshold) / gl;

    vec3 broth = brothColor(q, r);
    color = broth;
    // Water surface reflection.
    color += vec3(1.0, 0.97, 0.9) * skyReflection(q, vec3(wave * 6.0, 1.0)) * 0.05;

    if (oil > 0.0) {
      // Clear oil: the broth shows through, just a touch paler and more golden.
      vec3 oc = mix(broth, vec3(1.0, 0.8, 0.36), 0.12) * 1.04;
      // Flat surface: reflects the window a little more strongly than water.
      oc += vec3(1.0, 0.97, 0.9) * skyReflection(q, vec3(wave * 6.0, 1.0)) * 0.08;
      // The meniscus at the edge catches the light as a thin, even bright line.
      float rim = 1.0 - smoothstep(0.0, 0.007, dEdge);
      rim = max(rim, (1.0 - smoothstep(0.0, 0.007, seamD - SEAM_HALF)) * seamOn);
      oc += vec3(1.0, 0.96, 0.85) * rim * 0.1;
      // Faint thin-film colour right at the rim.
      vec3 film = 0.5 + 0.5 * cos(6.2832 * (dEdge * 40.0 + vec3(0.0, 0.33, 0.67)) + uTime * 0.2);
      oc += (film - 0.5) * 0.04 * (1.0 - smoothstep(0.0, 0.02, dEdge));
      color = mix(color, oc, oil);
    }

    // A hairline of darker water right outside each oil edge.
    float ring = (1.0 - smoothstep(0.0, 0.005, -dEdge)) * step(dEdge, 0.0) * step(uThreshold * 0.3, f);
    color *= 1.0 - ring * (1.0 - oil) * 0.12;
    color *= 1.0 - seam * 0.12;

    color = mix(color, color * 0.85, smoothstep(RIM_INNER - 0.03, RIM_INNER, r));
  }

  float stickShadow;
  vec4 sticks = chopsticks(p, stickShadow);
  color *= 1.0 - stickShadow;
  color = mix(color, sticks.rgb, sticks.a);

  outColor = vec4(color, 1.0);
}
`
