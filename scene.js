/* The room in 3D: a small WebGL2 renderer, written for this page, without a library.
 *
 * room.bin holds the meshes, and the soft light that bounces around the room, worked out in advance (see model/).
 * Everything that moves is done here, live: the sun or the lamp with their shadows, the pose of the figure and its
 * face, the two screens, the blocks that stand out of the monitor, the glass and the steam.
 *
 *   Maths       a few vectors and matrices
 *   Shaders     how the figure bends, and how each material answers the light
 *   Figure      one solid form that takes its colours from pictures of it: figure.webp and turned.webp
 *   Model file  room.bin is unpacked
 *   Room        buffers, textures, and one frame
 *
 * Lengths are centimetres. x points to the right, y up, z towards the visitor; the figure sits at x = 0, z = 0.
 */
window.Room = (function () {
  'use strict';

  const { sin, cos, tan, acos, atan2, tanh, exp, log, abs, min, max, hypot, sqrt, round, floor, ceil, PI } = Math;
  const clamp = (v, lo = 0, hi = 1) => min(hi, max(lo, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const ease = (t) => t * t * (3 - 2 * t);

  // =================================================================== maths
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => scale(a, 1 / (hypot(...a) || 1));
  const blend = (a, b, t) => a.map((v, i) => mix(v, b[i], t));

  /** Two 4 by 4 matrices, column by column, as WebGL wants them. */
  function times(a, b) {
    const o = new Float32Array(16);
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        o[i * 4 + j] = a[j] * b[i * 4] + a[j + 4] * b[i * 4 + 1] + a[j + 8] * b[i * 4 + 2] + a[j + 12] * b[i * 4 + 3];
      }
    }
    return o;
  }

  /** A camera: r, u, f point to its right, up and ahead; m is the matrix. */
  function camera(eye, at) {
    const f = unit(sub(at, eye)), r = unit(cross(f, abs(f[1]) > 0.9999 ? [0, 0, -1] : [0, 1, 0])), u = cross(r, f);
    const m = [
      r[0], u[0], -f[0], 0,
      r[1], u[1], -f[1], 0,
      r[2], u[2], -f[2], 0,
      -dot(r, eye), -dot(u, eye), dot(f, eye), 1,
    ];
    return { r, u, f, m };
  }

  /** Its lens. sx and sy move the middle of the picture, so that the subject can stand beside the text. */
  function lens(degrees, aspect, near, far, sx = 0, sy = 0) {
    const k = 1 / tan((degrees * PI) / 360), d = near - far;
    return [k / aspect, 0, 0, 0, 0, k, 0, 0, -sx, -sy, (far + near) / d, -1, 0, 0, (2 * far * near) / d, 0];
  }

  // ================================================================= shaders
  const TURNS = `
    mat3 turnX(float a) { float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }
    mat3 turnY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
    mat3 turnZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0., -s, c, 0., 0., 0., 1.); }`;

  // The picture of the figure. Places in it are pixels of the original, which was larger: the cut starts at FROM and
  // measures SIZE. Under it, in the same file, are the glasses, which lie at GLASSES in the original.
  const FROM = [660, 48], SIZE = [840, 816], GLASSES = [965, 251], SHEET = [840, 928];
  const HOME = { eye: [0, 132, 205], at: [0, 107, 0], middle: [1097, 373], scale: 0.0003735 }; // where it was made from
  const VIEW = camera(HOME.eye, HOME.at);
  const NECK = [0, 100, -2]; // what the head turns about
  const DESK = 74;
  const [PICTURE_ITSELF, HULL, CURLS, RIMS, TEMPLES] = [0, 1, 2, 3, 4]; // what the figure is made of, besides the body
  const IN_PICTURE = `
    /** Where the picture shows a place in the room, while the figure sits still. */
    vec2 picture(vec3 p) {
      vec3 d = p - vec3(${HOME.eye.join('., ')}.);
      float far = dot(d, vec3(${VIEW.f.map((v) => v.toFixed(7)).join(', ')})) * ${HOME.scale};
      return vec2(${HOME.middle.join('., ')}.) + vec2(d.x, -dot(d, vec3(${VIEW.u.map((v) => v.toFixed(7)).join(', ')}))) / far;
    }`;
  const SOFTER = `
    ${IN_PICTURE}
    uniform sampler2D uForm;
    /** The lamp lights the front of the figure as if it had a softer form: see form(). */
    vec3 softer(vec3 n, vec3 p, float shown) {
      vec2 q = (picture(p) - vec2(${FROM.join('., ')}.)) / vec2(${SIZE.join('., ')}.);
      if (shown == 0. || q != clamp(q, 0., 1.)) return n;
      return normalize(mix(n, textureLod(uForm, vec2(q.x, 1. - q.y), 0.).xyz * 2. - 1., shown));
    }`;
  const PICTURE = `
    ${IN_PICTURE}
    uniform sampler2D uFigure;
    uniform vec3 uSoft, uWarm, uCool;       // light from everywhere, from the lamp on the desk, and from the laptop
    vec2 spot(vec2 p) { return vec2(p.x - ${FROM[0]}., ${FROM[1] + SHEET[1]}. - p.y) / vec2(${SHEET.join('., ')}.); }

    /** By day the picture is as it was made. By night the lamp lights it from the desk, and the laptop from the front. */
    vec3 relit(vec3 own, vec3 n, float high) {
      float near = exp((${DESK}. - high) / 38.);
      vec3 light = uSoft + uWarm * near * max(0., dot(n, vec3(.66, -.36, .66)) * .5 + .4)
                 + uCool * near * max(0., dot(n, vec3(0., -.36, .933)));
      return pow(pow(max(own, 0.), vec3(2.2)) * light, vec3(.4545));
    }`;

  // The body: what the camera of the picture saw takes its colour from there.
  const DRAWN = `
    ${PICTURE}
    uniform bool uBody;
    uniform float uExact;                  // 1 when the camera is at HOME
    vec4 drawn(vec4 c, float flatly) { // flatly: how much of the softly lit look of the picture the rest of it gets
      if (!uBody) return c;
      c.rgb = mix(c.rgb, relit(pow(max(vColour, 0.), vec3(.4545)), N, vPlace.y) * (.84 + .16 * N.y), flatly);
      vec2 p = picture(vRest);
      if (p.y > ${FROM[1] + SIZE[1] - 3}.) return c;
      vec4 f = texture(uFigure, spot(p));
      if (f.a < .97 && grain(gl_FragCoord.xy) < uExact) discard; // from there the edge is that of the picture itself
      return vec4(mix(c.rgb, relit(f.rgb / max(f.a, .01), N, vPlace.y), max(vShown, uExact) * smoothstep(.6, 1., f.a)), 1.);
    }`;

  // The parts belong to four groups, and each group moves in its own way.
  const POSE = `
    uniform int uGroup;          // 0 the room, 1 the body, 2 the head, 3 a hand of the wall clock
    uniform vec3 uPivot;         // what a clock hand turns about
    uniform float uHand;         // the angle of a clock hand
    uniform float uBreath;
    uniform vec3 uTurn, uNeck;   // the head's yaw, pitch and roll, and what it turns about
    uniform vec2 uTap;           // how far each arm moves with the typing
    uniform float uSide;         // 1 the left arm, -1 the right arm
    uniform vec4 uKnuckles[4];  // where each finger bends; w: how far it leans to the side on its way forward
    uniform float uFingers[4];   // how far each finger is down
    ${TURNS}

    void breathe(inout vec3 p) {
      p.y += uBreath * .24 * smoothstep(76., 100., p.y);
      float chest = (p.y - 91.) / 9.; // squared by hand, here and below: some phones have no pow() of a negative number
      p.z += uBreath * .28 * exp(-chest * chest) * smoothstep(-4., 4., p.z);
      p.y += smoothstep(21., 27., abs(p.x)) * smoothstep(94., 80., p.y) * (p.x < 0. ? uTap.x : uTap.y);
    }

    /** w: how much this place belongs to the head. The neck turns less and less towards the shoulders. */
    void poseHead(inout vec3 p, inout vec3 n, float w) {
      mat3 r = turnY(uTurn.x * w) * turnX(uTurn.y * w) * turnZ(uTurn.z * w);
      p = r * (p - uNeck) + uNeck;
      n = r * n;
      breathe(p);
    }

    void poseBody(inout vec3 p, inout vec3 n) {
      if (uSide != 0.) for (int i = 0; i < 4; i++) { // the fingers bend at the knuckles
        vec4 k = uKnuckles[i];
        float w = smoothstep(k.z - .7, k.z + 1.1, p.z) * (1. - smoothstep(1., 1.3, abs(p.x * uSide - k.x - k.w * (p.z - k.z))));
        if (w > 0. && uFingers[i] > .001) {
          mat3 r = turnX(-uFingers[i] * w);
          vec3 o = vec3(p.x, k.y, k.z);
          p = r * (p - o) + o;
          n = r * n;
        }
      }
      breathe(p);
    }

    void pose(inout vec3 p, inout vec3 n, float w) {
      if (uGroup == 1) poseBody(p, n);
      else if (uGroup == 2) poseHead(p, n, w);
      else if (uGroup == 3) p = turnX(-uHand) * (p - uPivot) + uPivot;
    }`;

  const VERTEX = `#version 300 es
    precision highp float;
    layout(location = 0) in vec3 aPlace;
    layout(location = 1) in vec4 aNormal;
    layout(location = 2) in vec4 aColour;   // w: for the body, how well the picture of the figure shows this place
    layout(location = 3) in vec3 aDay;      // the light worked out in advance, by day and by night
    layout(location = 4) in vec3 aNight;
    uniform mat4 uView;
    uniform vec2 uRange;                    // what 1 means for that light
    out vec3 vPlace, vNormal, vColour, vDay, vNight;
    out vec3 vRest;                         // the place before posing
    out float vShown, vOpen;                // vOpen: how much light reaches this place at all
    uniform float uExact;
    ${POSE}
    ${SOFTER}
    void main() {
      vec3 p = aPlace, n = aNormal.xyz;
      if (uGroup == 1) n = softer(n, p, max(aColour.w, uExact));
      pose(p, n, 1.);
      vPlace = p;
      vNormal = n;
      vRest = aPlace;
      vShown = aColour.w;
      vColour = aColour.rgb * aColour.rgb * (aColour.rgb * .3 + .7); // from screen colour to light
      vDay = aDay * aDay * uRange.x;
      vNight = aNight * aNight * uRange.y;
      vOpen = clamp(dot(vDay, vec3(.8)), 0., 1.);
      gl_Position = uView * vec4(p, 1.);
    }`;

  const SHADOW_VERTEX = `#version 300 es
    precision highp float;
    layout(location = 0) in vec3 aPlace;
    layout(location = 2) in vec4 aColour;
    uniform mat4 uView;
    ${POSE}
    void main() {
      vec3 p = aPlace, n = vec3(0.);
      pose(p, n, aColour.r);
      gl_Position = uView * vec4(p, 1.);
    }`;

  const SHADOW_FRAGMENT = `#version 300 es
    precision mediump float;
    out vec4 colour;
    void main() { colour = vec4(1.); }`;

  const TONE = `
    uniform float uExposure;
    vec3 tone(vec3 x) { // from light to screen colour: bright parts roll off gently and keep their colour
      x *= uExposure;
      float m = max(max(x.r, x.g), x.b);
      vec3 film = x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14);
      vec3 hue = x * ((1. - exp(-m * 1.25)) / max(m, 1e-4));
      return pow(clamp(mix(film, hue, .62), 0., 1.), vec3(.4545));
    }
    float grain(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }`;

  const LIGHT = `
    precision highp float;
    precision highp sampler2DShadow;
    in vec3 vPlace, vNormal, vColour, vDay, vNight, vRest;
    in float vShown, vOpen;
    out vec4 colour;

    uniform int uMaterial;
    uniform float uSoftness;                  // how soft shadows are on this material; 0: none fall on it
    uniform bool uTwoSided;
    uniform vec3 uEye;
    uniform float uDay, uNight;
    uniform vec4 uKey;                        // where the light comes from: a direction (the sun, w = 1) or a place (the lamp)
    uniform vec3 uKeyColour, uLampDir;
    uniform vec2 uCone;                       // the lamp's cone, inner and outer edge
    uniform vec3 uAcross, uAlong;             // the window's own directions, seen from the sun
    uniform vec4 uWindow;                     // its left, right, lower and upper edge
    uniform vec2 uBars;                       // the first upright bar, and the distance to the next
    uniform vec3 uRail;                       // the level bar: its height, half its width, how soft the edges are
    uniform mat4 uShadowView;
    uniform sampler2DShadow uShadow;
    uniform sampler2D uNoise;
    uniform vec3 uSkyDir, uSkyColour;         // the window, as glossy things reflect it
    uniform vec3 uScreenDir, uScreenColour;   // and the laptop's screen
    ${TONE}

    vec3 N, V, L, H;           // the surface, towards the eye, towards the light, and halfway between those two
    float NL, NV, NH, rim;
    vec3 base, soft, key;      // the colour itself, the light from all around, the light from the sun or the lamp

    float value(vec2 p) { return texture(uNoise, p / 256.).r; }

    /** Sunlight comes through a window with bars. */
    float window(vec3 p) {
      vec2 q = vec2(dot(p, uAcross), dot(p, uAlong));
      float wood = uRail.y, e = uRail.z, n = (q.x - uBars.x) / uBars.y;
      vec2 from = smoothstep(uWindow.xz - e, uWindow.xz + e, q), to = smoothstep(-uWindow.yw - e, -uWindow.yw + e, -q);
      vec2 bars = smoothstep(wood - e * .5, wood + e, vec2(abs(n - round(n)) * uBars.y, abs(q.y - uRail.x)));
      return from.x * to.x * from.y * to.y * bars.x * bars.y;
    }

    /** How much of the key light arrives: eight looks into the shadow map, turned differently for every pixel. */
    float unshaded(vec3 p, vec3 n) {
      vec4 q = uShadowView * vec4(p + n * .35, 1.);
      vec3 c = q.xyz / q.w * .5 + .5;
      if (q.w < 0. || c.z > 1. || any(greaterThan(abs(c.xy - .5), vec2(.498)))) return 1.;
      float g = grain(gl_FragCoord.xy) * 6.283, sum = 0.;
      mat2 m = mat2(cos(g), sin(g), -sin(g), cos(g));
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 2.3999, d = sqrt((float(i) + .5) / 8.);
        sum += textureLod(uShadow, vec3(c.xy + m * vec2(cos(a), sin(a)) * d * uSoftness / 2048., c.z - .0008), 0.);
      }
      return sum / 8.;
    }

    /** A bright rectangle in direction d, as seen along r. at: where on the rectangle; bars: 1 for a window. */
    float pane(vec3 r, vec3 d, vec2 size, float bars, out vec2 at) {
      vec3 sx = normalize(cross(vec3(0., 1., 0.), d)), sy = cross(d, sx);
      float t = dot(r, d);
      at = vec2(9.);
      if (t <= 0.) return 0.;
      vec3 q = r / t - d;
      at = vec2(dot(q, sx), dot(q, sy)) / size;
      vec2 e = fwidth(at) + .03, a = smoothstep(1. + e, 1. - e, abs(at));
      vec2 b = mix(vec2(1.), smoothstep(vec2(.03), vec2(.03) + e, abs(at)), bars);
      return a.x * a.y * b.x * b.y;
    }
    vec3 mirror(vec3 r, vec2 size) {
      vec2 at;
      return uSkyColour * pane(r, uSkyDir, vec2(.42, .6) * size.x, 1., at)
           + uScreenColour * pane(r, uScreenDir, vec2(.42, .27) * size.y, 0., at);
    }

    void meetLight() {
      N = normalize(vNormal);
      V = normalize(uEye - vPlace);
      if (uTwoSided && dot(N, V) < 0.) N = -N;
      base = vColour;
      soft = vDay * uDay + vNight * uNight;
      if (uKey.w > .5) {
        L = uKey.xyz;
        key = uKeyColour * window(vPlace);
      } else {
        vec3 d = uKey.xyz - vPlace;
        float r = dot(d, d);
        L = d * inversesqrt(r);
        key = uKeyColour * smoothstep(uCone.y, uCone.x, -dot(L, uLampDir)) / r;
      }
      NL = dot(N, L);
      NV = max(dot(N, V), 0.);
      H = normalize(L + V);
      NH = max(dot(N, H), 0.);
      rim = pow(max(1. - NV, 0.), 5.);
      bool reached = uSoftness > 0. && max(key.r, key.b) > .002 && NL > -.4;
      key *= reached ? unshaded(vPlace, N) : 0.;
    }
    vec4 solid(vec3 light) { return vec4(tone(light) + (grain(gl_FragCoord.xy) - .5) / 200., 1.); }`;

  // One function for each material. They are read as text, so a program contains only the ones it needs.
  const MATERIALS = {
    skin: `
      ${DRAWN}
      vec4 skin() { // light travels a little way through skin, red light furthest
        vec3 wrap = vec3(.32, .16, .1), d = clamp((NL + wrap) / (1. + wrap), 0., 1.);
        vec3 c = base * (soft + key * d * d * (3. - 2. * d) * .92);
        c += key * max(NL, 0.) * (pow(NH, 18.) + pow(NH, 70.)) * .05;
        return drawn(solid(c + soft * rim * .35 * vOpen), .8);
      }`,
    cloth: `
      ${DRAWN}
      vec4 cloth() { // the fibres at the edge catch some light
        return drawn(solid(base * (soft + key * max(NL, 0.) + soft * pow(max(1. - NV, 0.), 3.) * .8)), .5);
      }`,
    plastic: `
      vec4 plastic() {
        vec3 direct = key * max(NL, 0.);
        vec3 c = base * (soft + direct) + direct * pow(NH, 50.) * .12 + soft * (.02 + rim * .4);
        return solid(c + mirror(reflect(-V, N), vec2(1.4)) * (.012 + rim * .18));
      }`,
    wall: `
      uniform bool uPainted;               // the back wall carries the name
      uniform sampler2D uWords;
      uniform vec4 uWordsBox;              // where it is on the wall
      uniform float uReveal, uName;        // how far the brush has come; 0 when the name is not wanted
      uniform vec3 uPaint, uGlow;
      vec4 wall() {
        vec2 w = vPlace.xy;
        float paint = 0.;
        if (uPainted) {
          vec2 u = (w - uWordsBox.xy) / uWordsBox.zw;
          float bristles = value(w * vec2(.9, 3.5)) * .5 + value(w * vec2(2.5, 9.)) * .35;
          float ahead = smoothstep(uReveal - .035, uReveal + .035, u.x + (bristles - .5) * .05 + (u.y - .5) * .04);
          float worn = smoothstep(.12, .3, value(w * .55) * .6 + value(w * 2.3) * .4);
          paint = texture(uWords, u).r * (1. - ahead) * uName;
          base = mix(base, uPaint * (.92 + .16 * bristles), paint * mix(.93, 1., worn));
        } else w = vPlace.zy * .5 + vPlace.xx * .3;
        base *= .965 + .05 * value(w * vec2(.05, .07)) + .03 * value(w * vec2(.6, 1.7)); // plaster is never even
        return solid(base * (soft + key * max(NL, 0.)) + uGlow * paint);
      }`,
    metal: `
      vec4 metal() {
        return solid(base * (soft * .6 + mirror(reflect(-V, N), vec2(1.6)) * .8 + key * pow(NH, 30.)));
      }`,
    glass: `
      vec4 glass() { // for the chai
        vec3 c = mirror(reflect(-V, N), vec2(1.)) * .045 + soft * (.03 + .3 * rim);
        return vec4(tone(c) * .8, .05 + .3 * rim);
      }`,
    bulb: `
      vec4 bulb() { return solid(base * (uKey.w > .5 ? .55 * soft : vec3(16., 11.5, 6.5))); }`,
  };
  const NAMES = Object.keys(MATERIALS);
  const OWN = ['skin', 'cloth', 'plastic', 'wall']; // these cover most of the picture and get a program each
  const SHARED = NAMES.filter((name) => !OWN.includes(name));
  const SOFTNESS = { wall: 14, glass: 0, bulb: 0 }; // of the shadows; 3.5 for everything else
  const KINDS = { // what the model calls them
    matte: 'cloth', plain: 'wall', clear: 'glass', glow: 'bulb',
  };

  /** A fragment shader for one material, or for several, where uMaterial chooses. */
  function fragment(names) {
    const choice = names.map((name) => `if (uMaterial == ${NAMES.indexOf(name)}) colour = ${name}();`);
    return `#version 300 es
      ${LIGHT}
      ${names.map((name) => MATERIALS[name]).join('\n')}
      void main() {
        meetLight();
        ${names.length > 1 ? choice.join('\n        else ') : `colour = ${names[0]}();`}
      }`;
  }

  // Flat things share one small program: the two screens, the lamp's halo and the steam. A quad with four given corners.
  const QUAD_VERTEX = `#version 300 es
    precision highp float;
    uniform mat4 uView;
    uniform vec3 uCorners[4];
    out vec2 vAt;
    out vec3 vPlace;
    void main() {
      vAt = vec2(gl_VertexID & 1, gl_VertexID >> 1);
      vPlace = mix(mix(uCorners[0], uCorners[1], vAt.x), mix(uCorners[3], uCorners[2], vAt.x), vAt.y);
      gl_Position = uView * vec4(vPlace, 1.);
    }`;
  const SCREEN = 0, HALO = 1, STEAM = 2;
  const QUAD_FRAGMENT = `#version 300 es
    precision highp float;
    in vec2 vAt;
    in vec3 vPlace;
    out vec4 colour;
    uniform int uThing;
    uniform float uAmount, uTime;
    uniform vec3 uTint, uEye, uFacing, uSkyDir, uSkyColour;
    uniform sampler2D uPicture;
    float hash(vec2 q) { return fract(sin(dot(q, vec2(12.9898, 78.233))) * 43758.5453); }
    float value(vec2 q) {
      vec2 i = floor(q), f = fract(q);
      f = f * f * (3. - 2. * f);
      return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
    }
    void main() {
      if (uThing == ${SCREEN}) {
        vec3 v = normalize(uEye - vPlace);
        float rim = pow(1. - clamp(dot(uFacing, v), 0., 1.), 4.), sky = smoothstep(.9, .99, dot(reflect(-v, uFacing), uSkyDir));
        colour = vec4(texture(uPicture, vAt).rgb * uAmount + uTint * (.012 + .25 * rim) + uSkyColour * .01 * sky, 1.);
      } else if (uThing == ${HALO}) {
        colour = vec4(uTint * uAmount * pow(max(0., 1. - length(vAt - .5) * 2.), 2.6), 0.);
      } else {
        float y = vAt.y, sway = value(vec2(y * 2.2 - uTime * .35, 3.)) * .5 - .25, x = (vAt.x - .5) * 2. + sway * y * 1.6;
        float s = exp(-x * x * mix(16., 5., y)) * (value(vec2(vAt.x * 5. + sway * 4., y * 3.5 - uTime * .55)) * .8 + .2);
        s *= uAmount * smoothstep(0., .22, y) * smoothstep(1., .4, y);
        colour = vec4(uTint * s, s * .8);
      }
    }`;

  // The blocks that stand out of the monitor: one rounded box, drawn many times. Sizes are in pixels of that screen.
  const BLOCK_VERTEX = `#version 300 es
    precision highp float;
    layout(location = 0) in vec2 aCorner;    // which corner of the box
    layout(location = 1) in vec3 aRound;     // the direction around that corner, and 0 foot, 1 shoulder, 2 cap
    layout(location = 2) in vec4 iSize;      // its middle and half its size
    layout(location = 3) in vec4 iShape;     // foot, height, radius of the corners, bevel
    layout(location = 4) in vec4 iColour;    // and 1 if the cap shows the picture under it
    uniform mat4 uView;
    uniform vec3 uOrigin, uRight, uDown, uOut;
    uniform vec2 uPixels;
    out vec3 vNormal;
    out vec4 vColour;
    out vec2 vAt;
    out float vHeight;
    void main() {
      bool cap = aRound.z > 1.5;
      float r = min(iShape.z, min(iSize.z, iSize.w)), bevel = min(iShape.w, iShape.y * .5);
      vec2 q = iSize.xy + aCorner * (iSize.zw - r) + aRound.xy * (cap ? r - bevel : r);
      vHeight = cap ? 1. : aRound.z > .5 ? 1. - bevel / iShape.y : 0.;
      vNormal = cap ? vec3(0., 0., 1.) : vec3(aRound.xy, 0.);
      vColour = iColour;
      vAt = vec2(q.x / uPixels.x, 1. - q.y / uPixels.y);
      gl_Position = uView * vec4(uOrigin + uRight * q.x + uDown * q.y + uOut * (iShape.x + iShape.y * vHeight), 1.);
    }`;
  const BLOCK_FRAGMENT = `#version 300 es
    precision highp float;
    in vec3 vNormal;
    in vec4 vColour;
    in vec2 vAt;
    in float vHeight;
    out vec4 colour;
    uniform sampler2D uPicture;
    uniform float uAmount;
    void main() {
      vec3 n = normalize(vNormal);
      float cap = smoothstep(.2, .95, n.z);
      vec3 side = vColour.rgb * (.62 - .24 * n.y - .08 * n.x) * mix(.6, 1., vHeight);
      vec3 c = mix(side, vColour.a > 0. ? texture(uPicture, vAt).rgb : vColour.rgb, cap);
      c += vColour.rgb * .3 * pow(max(dot(n, vec3(-.37, -.62, .69)), 0.), 12.) * (1. - cap); // light on the bevel
      colour = vec4(c * uAmount, 1.);
    }`;

  // ================================================================== figure
  // From the front the figure is a picture, figure.webp. It was made from HOME, and the body and the head take their
  // colours from it, along the lines of sight from there. turned.webp shows the same head from five more sides, next to
  // each other: from half left, half right, left, right and behind. Every place on the head mixes what the views nearest
  // to the camera show of it. The outline of the picture is finer than that of the model, so from HOME it is drawn as well.

  /** The picture on a surface as deep as the outline of the model: a grid, each point on its line of sight from HOME.
   *  Only its rim is ever seen. */
  function relief(hull) {
    const outline = []; // the places on the head that are its edge from HOME: x and y in the picture, and how deep
    for (let i = 0; i < hull.n; i++) {
      if (hull.col[i * 4] < 250) continue;
      const p = [0, 1, 2].map((k) => hull.pos[i * 3 + k] - HOME.eye[k]), n = [0, 1, 2].map((k) => hull.nor[i * 4 + k] / 127);
      if (abs(dot(n, unit(p))) > 0.16) continue;
      const far = dot(p, VIEW.f) * HOME.scale;
      outline.push([HOME.middle[0] + dot(p, VIEW.r) / far, HOME.middle[1] - dot(p, VIEW.u) / far, hull.pos[i * 3 + 2]]);
    }
    function deep(x, y) { // as deep as the edge nearby
      let sum = 0, all = 0;
      for (const [a, b, z] of outline) {
        const w = 1 / ((x - a) ** 2 + (y - b) ** 2 + 60) ** 2;
        sum += w * z;
        all += w;
      }
      return sum / all;
    }
    const STEP = 24, across = SIZE[0] / STEP, down = SIZE[1] / STEP, n = (across + 1) * (down + 1);
    const between = (a, b, v) => ease(clamp((v - a) / (b - a)));
    const pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), col = new Uint8Array(n * 4), idx = [];
    for (let j = 0, k = 0; j <= down; j++) {
      for (let i = 0; i <= across; i++, k++) {
        const x = FROM[0] + i * STEP, y = FROM[1] + j * STEP, side = abs(x - 1085);
        const jaw = 360 + 105 * sqrt(max(0, 1 - ((x - 1099) / 116) ** 2)), head = 1 - between(jaw - 15, jaw + 45, y);
        const reach = mix(12, 15, between(180, 300, side)); // the arms lie on the desk
        const z = mix(mix(-4, reach, between(690, 855, y)), head ? deep(x, y) : 0, head);
        const a = (x - HOME.middle[0]) * HOME.scale, b = (HOME.middle[1] - y) * HOME.scale;
        const ray = VIEW.f.map((v, q) => v + VIEW.r[q] * a + VIEW.u[q] * b), t = (z - HOME.eye[2]) / ray[2];
        HOME.eye.forEach((v, q) => (pos[k * 3 + q] = v + ray[q] * t));
        nor[k * 4 + 2] = 127;
        col[k * 4] = head * 255;
        if (i < across && j < down) idx.push(k, k + across + 1, k + 1, k + 1, k + across + 1, k + across + 2);
      }
    }
    return { pos, nor, col, idx: new Uint32Array(idx), n };
  }

  /** The directions of a softer form: a head, a chest and arms on the desk, over the picture. The lamp needs no more. */
  function form() {
    const STEP = 12, W = SIZE[0] / STEP, H = SIZE[1] / STEP, picture = new ImageData(W, H);
    const between = (a, b, v) => ease(clamp((v - a) / (b - a)));
    const hill = (x, y, high) => max(0, 1 - hypot(x, y) ** 2.3) * high, bump = (x, y, high) => exp((x * x + y * y) / -2) * high;
    function depth(x, y) { // in cm, towards the visitor
      const face = hill((x - 1103) / 138, (y - 275) / (y > 275 ? 300 : 225), 11), hair = hill((x - 1103) / 170, (y - 185) / 135, 10.5);
      const head = log(exp(face) + exp(hair)) + bump((x - 1105) / 14, (y - 340) / 26, 2.6);
      const side = abs(x - 1085), chest = max(0, 1 - (side / 400) ** 2) * between(430, 640, y) * 11;
      const trunk = bump((x - 1092) / 80, (y - 500) / 60, 5) + chest - 4, reach = mix(14.4, 17.3, between(180, 300, side));
      const jaw = 360 + 105 * sqrt(max(0, 1 - ((x - 1099) / 116) ** 2));
      return mix(mix(trunk, reach, between(690, 855, y)), head, 1 - between(jaw - 15, jaw + 45, y));
    }
    function place(x, y) {
      const a = (x - HOME.middle[0]) * HOME.scale, b = (HOME.middle[1] - y) * HOME.scale;
      const ray = VIEW.f.map((v, i) => v + VIEW.r[i] * a + VIEW.u[i] * b), t = (depth(x, y) - HOME.eye[2]) / ray[2];
      return ray.map((v, i) => HOME.eye[i] + v * t);
    }
    for (let i = 0; i < W * H; i++) {
      const x = FROM[0] + ((i % W) + 0.5) * STEP, y = FROM[1] + (floor(i / W) + 0.5) * STEP;
      const n = unit(cross(sub(place(x + 3, y), place(x - 3, y)), sub(place(x, y - 3), place(x, y + 3))));
      picture.data.set([...n.map((v) => (v + 1) * 127.5), 255], i * 4);
    }
    return picture;
  }

  /** Little curls that stand out of the hair, so that its outline is alive from every side. */
  function curls(hull) {
    const RINGS = 8, SIDES = 3, roots = [];
    for (let i = 0; i < hull.n; i++) if (hull.col[i * 4 + 1] > 127) roots.push(i);
    const n = roots.length * RINGS * SIDES, pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), col = new Uint8Array(n * 4);
    const light = [new Uint8Array(n * 4), new Uint8Array(n * 4)], idx = [];
    let seed = 7, v = 0;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, any = () => random() * 2 - 1;
    for (const root of roots) {
      const p = [0, 1, 2].map((k) => hull.pos[root * 3 + k]), up = unit([0, 1, 2].map((k) => hull.nor[root * 4 + k]));
      const along = unit(cross(up, [any(), any(), any()])), aside = scale(cross(up, along), any() * 0.7);
      if (random() < 0.55 || (up[1] < -0.25 && up[2] > 0)) continue; // none hangs from the fringe
      const size = 0.5 + random() ** 2 * 0.8, turn = 1.9 + random() * 1.5, thick = 0.045 + random() * 0.035;
      for (let ring = 0; ring < RINGS; ring++) {
        const t = ring / (RINGS - 1), a = turn * t, c = cos(a), s = sin(a);
        const at = p.map((q, k) => q + up[k] * (size * 0.5 * (1 - c) - 0.3) + size * (along[k] * (s + a * 0.3) + aside[k] * a));
        const d = unit(up.map((q, k) => q * s * 0.5 + along[k] * (c + 0.3) + aside[k])), x = unit(cross(d, [0.31, 0.2, 0.93])), y = cross(d, x);
        for (let i = 0; i < SIDES; i++, v++) {
          const g = (i / SIDES) * 2 * PI, w = thick * (1 - 0.75 * t * t);
          for (let k = 0; k < 3; k++) {
            pos[v * 3 + k] = at[k] + (x[k] * cos(g) + y[k] * sin(g)) * w;
            nor[v * 4 + k] = hull.nor[root * 4 + k];
            for (const l of [0, 1]) light[l][v * 4 + k] = hull.light[l][root * 4 + k];
          }
          col[v * 4] = 255;
          if (ring === RINGS - 1) continue;
          const next = v - i + ((i + 1) % SIDES);
          idx.push(v, next + SIDES, next, v, v + SIDES, next + SIDES);
        }
      }
    }
    return { pos, nor, col, light, idx: new Uint32Array(idx), n };
  }

  const FIGURE_VERTEX = `#version 300 es
    precision highp float;
    layout(location = 0) in vec3 aPlace;
    layout(location = 1) in vec4 aNormal;
    layout(location = 2) in vec4 aColour;  // r: how much this place belongs to the head; g: how bright it is; b: 1 on the ears
    layout(location = 3) in vec3 aAhead;   // how well this place is seen from HOME, from half left and from half right ...
    layout(location = 4) in vec3 aAround;  // ... from the left, from the right and from behind
    uniform mat4 uView;
    uniform vec3 uEye;
    uniform vec2 uExact;                   // 1 when the body, or the head, is seen as in the picture; see settle()
    uniform highp int uKind;
    out vec3 vRest, vFacing, vPlace, vNormal, vAhead, vAround;
    out float vBright, vEar, vExact, vHead;
    ${POSE}
    ${SOFTER}
    void main() {
      vHead = aColour.r;
      vExact = mix(uExact.x, uExact.y, vHead);
      vec3 p = aPlace, n = softer(aNormal.xyz, p, uKind == ${HULL} ? max(aAhead.x, vExact) : uKind == ${PICTURE_ITSELF} ? 1. : 0.);
      poseHead(p, n, vHead);
      vRest = aPlace;
      vFacing = aNormal.xyz;
      vPlace = p;
      vNormal = n;
      vAhead = aAhead;
      vAround = aAround;
      vBright = aColour.g;
      vEar = aColour.b;
      gl_Position = uView * vec4(p, 1.);
      float back = uKind == ${PICTURE_ITSELF} ? 12. : uKind == ${RIMS} ? -2.5 * uExact.y : 0.;
      if (back != 0.) { // the picture stays behind the model, and the glasses in front of the nose
        vec4 there = uView * vec4(p + normalize(p - uEye) * back, 1.);
        gl_Position.z = there.z / there.w * gl_Position.w;
      }
    }`;

  const FIGURE_FRAGMENT = `#version 300 es
    precision highp float;
    in vec3 vRest, vFacing, vPlace, vNormal, vAhead, vAround;
    in float vBright, vEar, vExact, vHead;
    out vec4 colour;
    uniform highp int uKind;
    uniform sampler2D uTurned;
    uniform float uNear[6];                   // how near the camera is to each of the six views
    uniform float uSpare[6];                  // a little of each, for places that those nearby don't show
    uniform vec3 uFrom[6];                    // where each of them looks from
    uniform vec4 uMaps[10];                   // from a place in the room to a place in turned.webp, two rows for each view
    uniform vec2 uLook[2];                    // how far each iris is from its place, in pixels of the picture
    uniform float uLid, uTalk, uSmile, uBrow; // all from 0 to 1
    uniform float uAside;                     // 0 from HOME, 1 when the arms of the glasses can be seen
    uniform float uClose;                     // 1 while the head is turned only a little away from the picture
    uniform float uMoved;                     // 0 while it isn't turned at all
    uniform vec3 uEye;
    ${PICTURE}
    vec2 dx, dy;
    vec4 at(vec2 p) { return textureGrad(uFigure, spot(p), dx, dy); }

    /** An eye. m: its middle; size: half its length, the height of the upper lid and of the lower one; way: its slope. */
    void eye(inout vec4 c, vec2 p, vec2 m, vec3 size, vec2 way, vec2 look) {
      vec2 d = p - m, up = vec2(-way.y, way.x), e = vec2(dot(d, way), dot(d, up));
      float t = e.x / size.x, arc = 1. - t * t;
      if (arc <= .0 || abs(e.y) > 24.) return;
      float high = -size.y * pow(arc, .85), low = size.z * pow(arc, .8), v = (e.y - high) / (low - high);
      if (v > 0. && v < 1.) { // the ball turns behind the lids
        float a = t - look.x * arc / size.x, b = v - look.y * 4. * v * (1. - v) / (size.y + size.z), k = max(0., 1. - a * a);
        c = at(m + way * a * size.x + up * mix(-size.y * pow(k, .85), size.z * pow(k, .8), b));
      }
      if (uLid < .02) return;
      float edge = mix(high, low, uLid), down = smoothstep(.02, .2, uLid); // the upper lid comes down, and the lashes with it
      vec4 skin = textureLod(uFigure, spot(m + way * e.x * .75 + up * (size.z + 8.)), 2.5);
      skin.rgb *= mix(.8, 1.02, smoothstep(high, mix(high, edge, .7), e.y));
      c = mix(c, skin, down * smoothstep(edge + .7, edge - .7, e.y) * smoothstep(high - 1.2, high + .8, e.y));
      float off = (e.y - edge + .4) / 1.7, lash = exp(-off * off) * down * smoothstep(0., .3, arc);
      c.rgb = mix(c.rgb, vec3(.07, .04, .035), lash * .92);
    }

    /** What the picture shows at p, with the face as it is now. */
    vec4 face(vec2 p) {
      vec2 s = p, a = p - vec2(1060., 390.), b = p - vec2(1139., 398.); // a smile pulls the corners of the mouth up and apart
      s += uSmile * (vec2(3.4, 5.2) * exp(-dot(a, a) / 460.) + vec2(-3.4, 5.2) * exp(-dot(b, b) / 460.));
      float brows = smoothstep(283., 262., p.y - (p.x - 1000.) * .085) * smoothstep(202., 232., p.y) * smoothstep(135., 95., abs(p.x - 1110.));
      s.y += uBrow * 6. * brows;

      // Talking: what lies under the line between the lips goes down with the jaw, in the middle more than at the sides.
      float u = clamp((s.x - 1099.5) / 38.8, -1.3, 1.3), side = abs(s.x - 1099.5);
      float below = s.y - (399.3 + u * (3.9 - 4.9 * u));
      float open = uTalk * 11. * sqrt(max(0., 1. - side * side / 1296.));
      float jaw = uTalk * 11. * smoothstep(118., 45., side) * smoothstep(516., 466., s.y);
      float gone = below - mix(open, jaw, smoothstep(0., 26., below));
      if (below > 0.) s.y += gone - below;
      vec4 c = at(s);
      if (below > 0. && open > .5) { // between the lips it is dark, with the edge of the upper teeth
        float teeth = smoothstep(.3, 1.3, below) * smoothstep(5., 3.6, below) * smoothstep(27., 20., side) * smoothstep(3.5, 6.5, open);
        vec3 within = mix(vec3(.17, .05, .05) + .1 * smoothstep(5., 10., below), vec3(.86, .81, .76), teeth * .9);
        c.rgb = mix(c.rgb, within, smoothstep(.7, -.7, gone) * smoothstep(.5, 2., open));
      }
      if (p.y < 330.) {
        eye(c, p, vec2(1057.8, 288.7), vec3(22.4, 13.4, 6.), vec2(.9796, .2011), uLook[0]);
        eye(c, p, vec2(1158.4, 298.8), vec3(22.4, 13.2, 6.4), vec2(.9983, .0576), uLook[1]);
      }
      return c;
    }

    /** What the view i in turned.webp shows here. */
    vec3 shown(int i, vec3 sx, vec3 sy) {
      vec4 u = uMaps[i * 2 - 2], v = uMaps[i * 2 - 1], q = vec4(vRest, 1.);
      vec2 ux = vec2(dot(u.xyz, sx), dot(v.xyz, sx)), uy = vec2(dot(u.xyz, sy), dot(v.xyz, sy));
      return textureGrad(uTurned, vec2(dot(u, q), dot(v, q)), ux * .7, uy * .7).rgb;
    }

    /** How well the view i sees this place. Not a list: the drivers of some phones refuse one that is made here. */
    float see(int i) {
      return i == 0 ? vAhead.x : i == 1 ? vAhead.y : i == 2 ? vAhead.z : i == 3 ? vAround.x : i == 4 ? vAround.y : vAround.z;
    }

    /** What the six views together show here. f: what the picture shows. */
    vec3 around(vec4 f) {
      vec3 n = normalize(vFacing), sx = dFdx(vRest), sy = dFdy(vRest);
      float here = vExact, solid = mix(smoothstep(.75, .98, textureLod(uFigure, spot(picture(vRest)), 3.).a), f.a, here); // its soft rim counts from HOME only
      float ahead = dot(n, uFrom[0]), first = uNear[0] * mix(see(0) * smoothstep(.1, .42, ahead), 1., here) * solid;
      // When the head turns a little, what comes into sight at the edge gets the colours just inside the picture's edge.
      float edge = uClose * smoothstep(-.5, -.3, ahead) * smoothstep(.5, .3, ahead) * (1. - here);
      if (edge > 0.) {
        vec4 inside = at(picture(vRest) - normalize(vec2(n.x, -n.y) + 1e-4) * 5.);
        edge *= smoothstep(.9, 1., inside.a);
        f = mix(f, inside, edge);
        first = max(first, edge);
      }
      ahead = max(0., ahead);
      // The views fit each other to a pixel or two. So that no hair gets onto the ears, and no skin onto the hair above
      // the temples, those places take only what is bright, or dark, enough.
      float ears = vEar * (1. - here) * smoothstep(.3, .8, uNear[0]);
      float under = smoothstep(-.78, -.92, n.y) * smoothstep(116.5, 117.5, vRest.y) * smoothstep(6.3, 7.3, abs(vRest.x)) * smoothstep(.25, .1, dot(n, uFrom[0])) * (1. - here);
      vec3 one = f.rgb / max(f.a, .01);
      float all = first * (ahead + .05) + uSpare[0] * see(0) * solid * smoothstep(.08, .5, ahead);
      all *= mix(1., smoothstep(.45, .6, one.r), ears) * mix(1., smoothstep(.5, .3, one.r), under);
      vec3 sum = one * all;
      for (int i = 1; i < 6; i++) {
        float facing = max(0., dot(n, uFrom[i]));
        float w = see(i) * (uNear[i] * (facing + .02) + uSpare[i] * smoothstep(.08, .5, facing)) * (1. - first);
        if (w < 1e-6) continue;
        one = shown(i, sx, sy);
        w *= mix(1., smoothstep(.45, .6, one.r), ears) * mix(1., smoothstep(.5, .3, one.r), under);
        sum += w * one;
        all += w;
      }
      if (all < 1e-5) { // none of those nearby shows it: any that does
        float w = see(0) * solid * 1e-5;
        sum += w * f.rgb / max(f.a, .01);
        all += w;
        for (int i = 1; i < 6; i++) {
          if (see(i) < .05) continue;
          w = see(i) * 1e-5;
          sum += w * shown(i, sx, sy);
          all += w;
        }
      }
      return mix(all > 0. ? sum / all : vec3(.09, .07, .07), vec3(.91, .57, .36), ears * smoothstep(.0006, .0001, all));
    }

    void main() {
      vec2 p = picture(vRest);
      if (uKind == ${HULL} && vHead < .99) { // what the jaw hides of the neck looks like the neck just below it
        p.y = mix(p.y, max(p.y, 473. - .0754 * pow(abs(p.x - 1092.), 1.5)), uMoved);
      }
      dx = dFdx(spot(p)) * .7; // a little sharper than usual
      dy = dFdy(spot(p)) * .7;
      vec3 n = normalize(vNormal);
      if (uKind == ${RIMS}) {
        vec2 g = vec2(p.x - ${GLASSES[0]}., ${GLASSES[1] + SHEET[1] - SIZE[1]}. - p.y) / vec2(${SHEET.join('., ')}.);
        vec4 c = textureGrad(uFigure, g, dx, dy);
        if (vBright < .99) c = vec4(.1, .1, .14, 1.) * step(.5, textureLod(uFigure, g, 1.6).a) * uAside; // the layers behind are its thickness
        if (c.a < .01) discard;
        colour = vec4(relit(c.rgb / c.a, n, vPlace.y) * c.a, c.a);
        return;
      }
      if (uKind == ${TEMPLES}) {
        vec3 c = vec3(.125, .125, .155) * (.75 + .5 * max(0., n.y) + .25 * abs(n.x));
        colour = vec4(relit(c, n, vPlace.y), 1.) * uAside;
        return;
      }
      vec4 f = face(p);
      vec3 own = uKind == ${PICTURE_ITSELF} ? f.rgb / max(f.a, .004) : around(f);
      if (uKind == ${CURLS}) own = mix(own, vec3(.09, .07, .07), smoothstep(.12, .3, own.r)); // no skin on a curl over the forehead
      if (uKind == ${HULL} && vRest.y > 118. && dot(normalize(vFacing), normalize(uEye - vPlace)) < -.3) own = vec3(.09, .07, .07); // the inside, through a gap in the hair
      float there = uKind == ${PICTURE_ITSELF} ? f.a * vExact : uKind == ${CURLS} ? 1. - vExact : mix(1., f.a, vExact);
      if (uKind == ${PICTURE_ITSELF}) there *= smoothstep(${DESK - 0.6}, ${DESK - 0.1}, vPlace.y); // it ends where the desk begins
      if (uKind == ${HULL} && vHead > .99) { // where the model turns away, the picture's own edge shows; its hair is finer
        vec2 edge = mix(vec2(-.02, .05), vec2(.06, .22), smoothstep(114., 118., vRest.y));
        there *= mix(1., smoothstep(edge.x, edge.y, dot(normalize(vFacing), uFrom[0])), vExact);
      }
      if (there < .004) discard;
      colour = vec4(relit(own, n, vPlace.y) * there, there);
    }`;

  // Should a driver refuse all that: the picture alone, which is right from the front and stretched from the sides, and plain hair where it shows none.
  const PLAIN_FRAGMENT = FIGURE_FRAGMENT.replace(/vec3 around\(vec4 f\) \{[\s\S]*?\n    \}/, `vec3 around(vec4 f) {
      float hair = vHead * smoothstep(114., 119., vRest.y) * (1. - vEar) * (1. - vAhead.x * f.a) * (1. - vExact);
      return mix(f.rgb / max(f.a, .01), vec3(.09, .07, .07), hair);
    }`);

  // ============================================================== model file
  /** Building the room takes a moment. This lets the page answer in between. */
  const breathe = (function () {
    let since = 0;
    return async function () {
      if (performance.now() - since < 9) return;
      await new Promise((done) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = done;
        port2.postMessage(0);
      });
      since = performance.now();
    };
  })();

  /** Opens deflated bytes. Browsers can do that by themselves since 2023, but many phones come with an older one. */
  async function inflate(packed) {
    try {
      const open = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(open).arrayBuffer());
    } catch (e) {
      return inflateHere(new Uint8Array(packed));
    }
  }

  /** The same in plain JavaScript: RFC 1951. */
  function inflateHere(from) {
    const LENGTH = [], FAR = []; // [the smallest value, how many more bits]
    for (let k = 0, v = 3; k < 28; k++) v += 1 << (LENGTH[k] = [v, k < 8 ? 0 : (k >> 2) - 1])[1];
    for (let k = 0, v = 1; k < 30; k++) v += 1 << (FAR[k] = [v, k < 4 ? 0 : (k >> 1) - 1])[1];
    LENGTH[28] = [258, 0];
    let to = new Uint8Array(from.length * 4), at = 0, next = 0, held = 0, count = 0; // held: bits that were read, but not used yet

    function fill(n) {
      for (; count < n; count += 8) held |= from[next++] << count;
    }
    function bits(n) {
      fill(n);
      const value = held & ((1 << n) - 1);
      held >>>= n;
      count -= n;
      return value;
    }
    /** From the lengths of the codes to a table: the coming bits lead to a symbol and to the length of its code. */
    function codes(lengths) {
      const most = max(...lengths), table = new Uint16Array(1 << most);
      let code = 0;
      for (let l = 1; l <= most; l++, code <<= 1) {
        for (let symbol = 0; symbol < lengths.length; symbol++) {
          if (lengths[symbol] !== l) continue;
          let turned = 0;
          for (let i = 0; i < l; i++) turned |= ((code >> i) & 1) << (l - 1 - i);
          for (; turned < table.length; turned += 1 << l) table[turned] = (symbol << 4) | l;
          code++;
        }
      }
      return { table, most };
    }
    function symbol({ table, most }) {
      fill(most);
      const entry = table[held & ((1 << most) - 1)], l = entry & 15;
      held >>>= l;
      count -= l;
      return entry >> 4;
    }
    function room(n) {
      if (at + n <= to.length) return;
      const larger = new Uint8Array((at + n) * 2);
      larger.set(to);
      to = larger;
    }
    function lists() { // the two code lists of a block, which are packed themselves
      const n = bits(5) + 257, m = bits(5) + 1, few = bits(4) + 4, order = new Array(19).fill(0), all = [];
      for (let i = 0; i < few; i++) order[[16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15][i]] = bits(3);
      const short = codes(order);
      while (all.length < n + m) {
        const s = symbol(short);
        if (s < 16) all.push(s);
        else for (let k = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7), v = s === 16 ? all[all.length - 1] : 0; k; k--) all.push(v);
      }
      return [all.slice(0, n), all.slice(n)];
    }

    for (let last = 0; !last;) {
      last = bits(1);
      const kind = bits(2);
      if (!kind) { // not packed at all
        bits(count & 7);
        const n = bits(16);
        bits(16);
        room(n);
        for (let i = 0; i < n; i++) to[at++] = bits(8);
        continue;
      }
      const fixed = Array.from({ length: 288 }, (v, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8));
      const [letters, steps] = (kind === 1 ? [fixed, new Array(30).fill(5)] : lists()).map(codes);
      for (;;) {
        const s = symbol(letters);
        if (s === 256) break;
        room(258);
        if (s < 256) to[at++] = s;
        else { // a piece that was there before
          const [n, more] = LENGTH[s - 257], end = at + n + bits(more), [d, further] = FAR[symbol(steps)], back = d + bits(further);
          for (; at < end; at++) to[at] = to[at - back];
        }
      }
    }
    return to.subarray(0, at);
  }

  /** room.bin is deflated: a list of the parts as JSON, then their numbers, each stored as the step from the one before. */
  async function unpack(packed) {
    const raw = await inflate(packed);
    let at = 4 + new DataView(raw.buffer).getUint32(raw.byteOffset, true);
    const info = JSON.parse(new TextDecoder().decode(raw.subarray(4, at)));

    function bytes(n) {
      const o = raw.subarray(at, (at += n));
      for (let i = 1; i < n; i++) o[i] += o[i - 1];
      return o;
    }
    function shorts(n) { // low bytes first, then the high ones; odd numbers are steps down
      const o = new Uint16Array(n);
      for (let i = 0, value = 0; i < n; i++) {
        const z = raw[at + i] | (raw[at + n + i] << 8);
        o[i] = value += z & 1 ? -(z + 1) / 2 : z / 2;
      }
      at += 2 * n;
      return o;
    }
    function places(part) {
      const o = new Float32Array(part.n * 3);
      for (let k = 0; k < 3; k++) {
        const s = shorts(part.n);
        for (let i = 0; i < part.n; i++) o[i * 3 + k] = part.lo[k] + s[i] * part.s;
      }
      return o;
    }
    function normals(n) { // two bytes each: a point on an octahedron, unfolded
      const a = bytes(n), b = bytes(n), o = new Int8Array(n * 4);
      for (let i = 0; i < n; i++) {
        let x = ((a[i] << 24) >> 24) / 127, y = ((b[i] << 24) >> 24) / 127;
        const z = 1 - abs(x) - abs(y);
        if (z < 0) [x, y] = [(1 - abs(y)) * (x < 0 ? -1 : 1), (1 - abs(x)) * (y < 0 ? -1 : 1)];
        const k = 127 / hypot(x, y, z);
        o[i * 4] = x * k;
        o[i * 4 + 1] = y * k;
        o[i * 4 + 2] = z * k;
      }
      return o;
    }
    function colours(part) {
      const o = new Uint8Array(part.n * 4);
      for (let k = 0; k < 3; k++) {
        const c = part.c ? null : bytes(part.n);
        for (let i = 0; i < part.n; i++) o[i * 4 + k] = c ? c[i] : part.c[k];
      }
      return o;
    }
    function light(n) { // by day, then by night
      const o = [new Uint8Array(n * 4), new Uint8Array(n * 4)];
      for (let k = 0; k < 6; k++) {
        const b = bytes(n), to = o[k > 2 ? 1 : 0];
        for (let i = 0; i < n; i++) to[i * 4 + (k % 3)] = b[i];
      }
      return o;
    }
    function triangles(count) { // each corner as the distance from the newest vertex, so mostly one byte
      const o = new Uint32Array(count * 3);
      let newest = 0;
      for (let i = 0; i < o.length; i++) {
        let back = 0, shift = 0, b;
        do {
          b = raw[at++];
          back |= (b & 127) << shift;
          shift += 7;
        } while (b > 127);
        o[i] = newest - back;
        if (!back) newest++;
      }
      return o;
    }
    for (const part of info.parts) {
      await breathe();
      part.pos = places(part);
      part.nor = normals(part.n);
      part.col = colours(part);
      if (part.v) bytes(part.n).forEach((v, i) => (part.col[i * 4 + 3] = v)); // how well the picture shows each place
      if (part.lit) part.light = light(part.n);
      part.idx = triangles(part.t);
    }
    return info;
  }

  // ==================================================================== room
  const STRIDE = 28; // bytes for each vertex: a place, then four times four bytes
  const NO_SHADOW = ['floor', 'clock', 'chest', 'rims', 'temples'];
  const NO_SHADOW_KINDS = ['wall', 'plain', 'clear', 'glow'];
  const UNIT = { shadow: 0, words: 1, laptop: 2, monitor: 3, noise: 4, figure: 5, turned: 6, form: 7 }; // which texture is where

  /**
   * Opens the room in a canvas. packed: the bytes of room.bin; figure, turned: the two pictures of the figure;
   * map: the size of the shadow map.
   */
  async function open(canvas, packed, { figure, turned, map = 2048 }) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' })
      || canvas.getContext('webgl2', { antialias: false, alpha: false }); // some chips refuse the first
    if (!gl) throw new Error('no WebGL2');

    // ------------------------------------------------------------ programs
    function compile(vertex, fragment) {
      const program = gl.createProgram();
      const shaders = [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].map(([type, text]) => {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, text);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        return shader;
      });
      gl.linkProgram(program);
      return { program, shaders };
    }
    const MATRIX = { [gl.FLOAT_MAT3]: gl.uniformMatrix3fv, [gl.FLOAT_MAT4]: gl.uniformMatrix4fv };
    const VECTOR = { [gl.FLOAT_VEC2]: gl.uniform2fv, [gl.FLOAT_VEC3]: gl.uniform3fv, [gl.FLOAT_VEC4]: gl.uniform4fv };
    /** A function that gives one uniform its value. A number that hasn't changed isn't sent again. */
    function setter(program, { name, type, size }) {
      const to = gl.getUniformLocation(program, name);
      if (MATRIX[type]) return MATRIX[type].bind(gl, to, false);
      if (VECTOR[type]) return VECTOR[type].bind(gl, to);
      if (size > 1) return gl.uniform1fv.bind(gl, to);
      const send = (type === gl.FLOAT ? gl.uniform1f : gl.uniform1i).bind(gl, to); // 1i: whole numbers, switches, textures
      let last;
      return (value) => {
        if (value !== last) send((last = value));
      };
    }
    /** Waits for the driver, then finds the uniforms: set.uEye([0, 135, 205]) moves the eye. */
    async function finish({ program, shaders }) {
      const later = gl.getExtension('KHR_parallel_shader_compile');
      while (later && performance.now() < patience && !gl.getProgramParameter(program, later.COMPLETION_STATUS_KHR)) {
        await new Promise((ok) => setTimeout(ok, 8));
      }
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error([...shaders.map((s) => gl.getShaderInfoLog(s)), gl.getProgramInfoLog(program)].join('\n'));
      }
      const set = {};
      for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
        const uniform = gl.getActiveUniform(program, i);
        set[uniform.name.replace('[0]', '')] = setter(program, uniform);
      }
      return { program, set };
    }
    function tell({ set }, values) { // a program that has no use for a value simply doesn't have that uniform
      for (const name in values) if (set[name]) set[name](values[name]);
    }

    const patience = performance.now() + 8000; // a driver that never says that it's done is asked directly then
    const started = { // the driver compiles while the model is unpacked
      shadow: compile(SHADOW_VERTEX, SHADOW_FRAGMENT),
      quad: compile(QUAD_VERTEX, QUAD_FRAGMENT),
      block: compile(BLOCK_VERTEX, BLOCK_FRAGMENT),
      shared: compile(VERTEX, fragment(SHARED)),
    };
    for (const name of OWN) started[name] = compile(VERTEX, fragment([name]));
    started.figure = compile(FIGURE_VERTEX, FIGURE_FRAGMENT);
    const info = await unpack(packed), { sun, lamp } = info;

    // --------------------------------------------------------------- parts
    function upload(m) {
      const data = new ArrayBuffer(m.n * STRIDE), floats = new Float32Array(data), small = new Uint8Array(data);
      for (let i = 0, f = 0; i < m.n * 3; i += 3, f += STRIDE / 4) {
        floats[f] = m.pos[i];
        floats[f + 1] = m.pos[i + 1];
        floats[f + 2] = m.pos[i + 2];
      }
      [m.nor, m.col, ...(m.light || [])].forEach((from, k) => {
        for (let i = 0, b = 12 + k * 4; i < m.n * 4; i += 4, b += STRIDE) {
          small[b] = from[i];
          small[b + 1] = from[i + 1];
          small[b + 2] = from[i + 2];
          small[b + 3] = from[i + 3];
        }
      });
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const { FLOAT, BYTE, UNSIGNED_BYTE } = gl;
      [FLOAT, BYTE, UNSIGNED_BYTE, UNSIGNED_BYTE, UNSIGNED_BYTE].forEach((type, i) => {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, i ? 4 : 3, type, i > 0, STRIDE, i ? 8 + i * 4 : 0);
      });
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return vao;
    }
    const parts = [];
    for (const part of info.parts) {
      await breathe();
      const { name, mat: kind, g: group, pivot = [0, 0, 0] } = part;
      const material = KINDS[kind] || kind;
      parts.push({
        name, kind, group, pivot, material,
        soft: material in SOFTNESS ? SOFTNESS[material] : 3.5,
        vao: upload(part),
        count: part.idx.length,
        casts: !NO_SHADOW_KINDS.includes(kind) && !NO_SHADOW.includes(name),
        side: { armL: 1, armR: -1 }[name] || 0,
      });
    }
    const walls = parts.filter((p) => p.material === 'wall');
    const clear = parts.filter((p) => p.material === 'glass');
    const solid = parts.filter((p) => p.group !== 2 && !walls.includes(p) && !clear.includes(p));
    solid.sort((a, b) => b.group - a.group || NAMES.indexOf(a.material) - NAMES.indexOf(b.material)); // the figure first: it hides much

    const programs = {}; // the driver may take seconds for them, so everything else is prepared in the meantime
    const programOf = (material) => programs[material] || programs.shared;

    // ------------------------------------------------------------ textures
    function texture(unit, { picture, grey, repeat, cut } = {}) {
      const t = gl.createTexture(), sharper = gl.getExtension('EXT_texture_filter_anisotropic');
      function set(source) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !!cut); // cut: a picture with transparent edges
        gl.texImage2D(gl.TEXTURE_2D, 0, grey ? gl.R8 : gl.RGBA, grey ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      if (sharper) gl.texParameterf(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, 8);
      set(picture || new ImageData(2, 2));
      return { set };
    }
    function noise() {
      const picture = new ImageData(256, 256), { data } = picture;
      for (let i = 0, s = 7; i < data.length; i += 4) {
        s = (s * 16807) % 2147483647;
        data.fill(s & 255, i, i + 3);
        data[i + 3] = 255;
      }
      return picture;
    }
    function shadowMap() {
      gl.activeTexture(gl.TEXTURE0 + UNIT.shadow);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, map, map);
      for (const [name, value] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE],
        [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL],
      ]) gl.texParameteri(gl.TEXTURE_2D, name, value);
      const target = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return target;
    }
    const shadows = shadowMap();
    texture(UNIT.noise, { picture: noise(), grey: true, repeat: true });
    const words = texture(UNIT.words, { grey: true });
    const screens = { laptop: texture(UNIT.laptop), monitor: texture(UNIT.monitor) };
    texture(UNIT.figure, { picture: figure, cut: true });
    await breathe();
    texture(UNIT.turned, { picture: turned });
    await breathe();
    texture(UNIT.form, { picture: form() });
    await breathe();
    let wordsBox = [-160, 60, 320, 160];

    // The room as the sun sees it (all rays side by side), and as the lamp sees it.
    const sunView = (function () {
      const wide = 80, high = 64, middle = 90, { m } = camera(scale(sun.dir, 200), [0, 0, 0]);
      return times([1 / wide, 0, 0, 0, 0, 1 / high, 0, 0, 0, 0, -2 / 400, 0, 0, -middle / high, -1, 1], m);
    })();
    const lampView = times(lens(134, 1, 9, 400), camera(lamp.at, lamp.at.map((v, i) => v + lamp.dir[i])).m);

    // ----------------------------------------- blocks on the monitor
    // The screen as a ruler: where its upper left corner is, and how far one pixel goes to the right, down and out.
    const PIXELS = [1400, 787], [low, lowRight, topRight, top] = info.monitor;
    const facing = (corners) => unit(cross(sub(corners[1], corners[0]), sub(corners[3], corners[0])));
    const screen = { o: top, x: scale(sub(topRight, top), 1 / PIXELS[0]), y: scale(sub(low, top), 1 / PIXELS[1]) };
    screen.z = scale(facing([low, lowRight, topRight, top]), hypot(...screen.x));

    const blocks = (function () {
      const AROUND = 24, side = AROUND / 4; // the outline has 24 points: foot, shoulder, cap
      const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]], points = [], idx = [];
      for (let level = 0; level < 3; level++) {
        for (let i = 0; i < AROUND; i++) {
          const q = (i / side) | 0, a = ((q + (i % side) / (side - 1)) * PI) / 2;
          points.push(...corners[q], cos(a), sin(a), level);
        }
      }
      for (let i = 0; i < AROUND; i++) {
        const j = (i + 1) % AROUND;
        for (const o of [0, AROUND]) idx.push(o + i, o + j, o + AROUND + i, o + AROUND + i, o + j, o + AROUND + j);
        if (i > 1) idx.push(AROUND * 2, AROUND * 2 + i - 1, AROUND * 2 + i);
      }
      const vao = gl.createVertexArray(), each = gl.createBuffer(); // each: twelve numbers for every block
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 20, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 20, 8);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, each);
      for (let k = 0; k < 3; k++) {
        gl.enableVertexAttribArray(2 + k);
        gl.vertexAttribPointer(2 + k, 4, gl.FLOAT, false, 48, k * 16);
        gl.vertexAttribDivisor(2 + k, 1);
      }
      gl.bindVertexArray(null);
      let count = 0;
      return {
        set(data, n) {
          count = n;
          if (!n) return;
          gl.bindBuffer(gl.ARRAY_BUFFER, each);
          gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n * 12), gl.DYNAMIC_DRAW);
        },
        draw(uView, uAmount) {
          if (!count) return;
          gl.useProgram(programs.block.program);
          gl.bindVertexArray(vao);
          tell(programs.block, {
            uView, uAmount,
            uOrigin: screen.o, uRight: screen.x, uDown: screen.y, uOut: screen.z,
            uPixels: PIXELS, uPicture: UNIT.monitor,
          });
          gl.drawElementsInstanced(gl.TRIANGLES, idx.length, gl.UNSIGNED_SHORT, 0, count);
        },
      };
    })();

    // ---------------------------------------------------------------- pose
    // How everything is right now. The page moves these numbers, the next frame shows them.
    const now = {
      yaw: 0, pitch: 0, roll: 0, lid: 0, smile: 0.35, talk: 0, brow: 0, breath: 0, // the head
      eyeL: [0, 0, 1], eyeR: [0, 0, 1], // where each eye looks, seen from the head
      fingers: [0, 0, 0, 0, 0, 0, 0, 0],
      hour: 0, minute: 0, second: 0, // the wall clock, as angles
      night: 0, reveal: 1.1, name: 1, time: 0,
    };
    const view = { eye: [0, 135, 205], at: [0, 107, 0], fov: 27, sx: 0, sy: 0 };
    let cam = null;

    /** Turns a point with the head: roll first, then pitch, then yaw. */
    function turnOf(yaw, pitch, roll) {
      const [cy, sy, cp, sp, cr, sr] = [cos(yaw), sin(yaw), cos(pitch), sin(pitch), cos(roll), sin(roll)];
      return ([x, y, z]) => {
        const a = cr * x - sr * y, b = sr * x + cr * y, c = cp * b - sp * z, d = sp * b + cp * z;
        return [cy * a + sy * d, c, cy * d - sy * a];
      };
    }
    /** The other way round: a direction in the room, seen from the head. */
    function inHead([x, y, z], { yaw, pitch, roll } = now) {
      const a = cos(yaw) * x - sin(yaw) * z, d = sin(yaw) * x + cos(yaw) * z;
      const b = cos(pitch) * y + sin(pitch) * d, c = cos(pitch) * d - sin(pitch) * y;
      return [cos(roll) * a + sin(roll) * b, cos(roll) * b - sin(roll) * a, c];
    }
    const uKnuckles = info.knuckle.flatMap(([x, y, z, lean = 0]) => [x, y, z, lean]);
    const REST = -0.064; // the head's pitch when it looks at HOME, as in the picture
    const bound = (v, most) => most * tanh(v / most); // no further than that, and no sudden stop
    const step = (a, b, v) => ease(clamp((v - a) / (b - a)));

    /** The head as it turns now. For visitors in front of it, it faces them and turns only a little, less the nearer they are: the eyes do the rest. */
    function headTurn() {
      const { eye } = view, there = atan2(eye[0], eye[2]), far = hypot(eye[0], eye[2]), little = clamp(far / HOME.eye[2], 0.5, 1);
      const free = max(step(0.35, 1.3, abs(there)), step(0.6, 1.1, atan2(eye[1] - 113, far))), toward = bound(there, 0.2) * (1 - free);
      return [toward + bound(now.yaw - toward, mix(0.17 * little, 1.6, free)), bound(now.pitch - REST, mix(0.1 * little, 0.8, free)), now.roll];
    }
    function poseAll() {
      const tap = (from) => now.fingers.slice(from, from + 4).reduce((sum, v) => sum + v, 0) * 0.5;
      return { uTurn: headTurn(), uNeck: NECK, uBreath: now.breath, uTap: [tap(4), tap(0)], uKnuckles };
    }
    function posePart(program, { name, group, pivot, side }) {
      const { set } = program;
      set.uGroup(group);
      set.uPivot(pivot);
      set.uHand(group === 3 ? now[name] : 0);
      set.uSide(side);
      if (set.uBody) set.uBody(group === 1);
      if (side) set.uFingers(side > 0 ? now.fingers.slice(0, 4) : now.fingers.slice(4));
    }

    // -------------------------------------------------------------- figure
    const hull = info.parts.find((p) => p.name === 'hull'), loose = curls(hull);
    await breathe();
    const rim = relief(hull);
    const figureOf = (function () {
      const part = (name) => parts.find((p) => p.name === name);
      const things = [ // in this order
        { uKind: PICTURE_ITSELF, vao: upload(rim), count: rim.idx.length }, // behind the others, which are soft at the edge
        { uKind: HULL, vao: part('hull').vao, count: part('hull').count },
        { uKind: CURLS, vao: upload(loose), count: loose.idx.length },
        { uKind: TEMPLES, vao: part('temples').vao, count: part('temples').count },
        { uKind: RIMS, vao: part('rims').vao, count: part('rims').count },
      ];
      const between = (a, b) => acos(clamp(dot(unit(a), unit(b)), -1, 1)); // the angle, in radians
      const { maps, from, middle } = info.figure, first = from.slice(0, 3);

      /** How near the camera is to each of the six views. to: the way to the camera, seen from the head. */
      function near(to) {
        const a = atan2(to[0], to[2]), b = abs(a), level = 1 - step(0.8, 1.3, abs(atan2(to[1], hypot(to[0], to[2]))));
        const half = step(0.35, 0.54, b) * (1 - step(0.8, 1.25, b)) * level, behind = step(1.95, 2.6, b) * level;
        const side = step(0.8, 1.25, b) * (1 - step(1.95, 2.6, b)) * level;
        return [1 - step(0.35, 0.54, between(to, first)), a < 0 ? half : 0, a < 0 ? 0 : half, a < 0 ? 0 : side, a < 0 ? side : 0, behind];
      }

      // Seen from where it was made, the body and the head are drawn just as in the picture, with its own outline: 1. From
      // elsewhere they have that of the model: 0. Halfway one would see both, so they change over quickly.
      const LIMITS = [0.07, 0.26], NEARER = [0.15, 0.6], exact = [1, 1]; // for the body, and for the head: radians away from
      // there, and how much nearer or further than from there, as a share
      let last = 0;
      function settle(eye) {
        const [yaw, pitch, roll] = headTurn(), head = inHead(sub(eye, NECK), { yaw, pitch, roll }), home = sub(HOME.eye, NECK);
        const time = performance.now(), way = min(1, (time - last) / 180);
        last = time;
        [sub(eye, NECK), head].forEach((from, i) => {
          const like = between(from, home) < LIMITS[i] * (exact[i] > 0.5 ? 1.25 : 1) && abs(hypot(...from) / hypot(...home) - 1) < NEARER[i];
          exact[i] = clamp(exact[i] + (like ? way : -way));
        });
        return exact.map(ease);
      }

      return {
        settle,
        draw(uView, uEye, uExact, light) {
          const pose = poseAll(), [yaw, pitch, roll] = pose.uTurn, at = turnOf(yaw, pitch, roll)(sub(middle, NECK));
          const to = inHead(unit(sub(uEye, at.map((v, i) => v + NECK[i]))), { yaw, pitch, roll });
          const look = ([a, b]) => [bound((a + now.yaw - yaw) * 16, 6.5), bound((now.pitch - REST - pitch - b) * 14, 4)];
          const uLook = [...look(now.eyeL), ...look(now.eyeR)], head = uExact[1], uAside = 1 - head;
          const away = acos(min(1, dot(to, first))), uClose = 1 - step(0.24, 0.45, away), uMoved = step(0, 0.05, away);
          gl.useProgram(programs.figure.program);
          tell(programs.figure, {
            ...pose, ...light, uView, uEye, uLook, uExact, uAside, uClose, uMoved,
            uNear: near(to), uSpare: [0, 1, 2, 3, 4, 5].map((i) => 0.003 * max(0.2, dot(to, from.slice(i * 3, i * 3 + 3))) ** 4),
            uFrom: from, uMaps: maps, uFigure: UNIT.figure, uTurned: UNIT.turned, uForm: UNIT.form,
            uLid: clamp(now.lid * 1.15 + max(0, uLook[1]) * 0.06), uTalk: now.talk, uBrow: now.brow,
            uSmile: clamp((now.smile - 0.38) / 0.62),
          });
          for (const { uKind, vao, count } of things) {
            if ((uKind === PICTURE_ITSELF && !uExact[0] && !head) || (uKind === CURLS && head === 1) || (uKind === TEMPLES && !uAside)) continue;
            (uKind === HULL && head ? gl.enable : gl.disable).call(gl, gl.CULL_FACE);
            gl.depthMask(uKind !== PICTURE_ITSELF);
            programs.figure.set.uKind(uKind);
            gl.bindVertexArray(vao);
            gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
          }
          gl.depthMask(false);
        },
      };
    })();

    // ----------------------------------------------------------- one frame
    const nothing = gl.createVertexArray(), nowhere = new Array(12).fill(0);
    let frames = 0;

    function drawShadows(uView, day) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadows);
      gl.viewport(0, 0, map, map);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(programs.shadow.program);
      tell(programs.shadow, { uView, ...poseAll() });
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 2);
      for (const part of parts) {
        if (!part.casts || (!day && part.name === 'lamp')) continue; // the lamp doesn't stand in its own light
        posePart(programs.shadow, part);
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_INT, 0);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    function drawParts(list) {
      let last = null;
      for (const part of list) {
        const program = programOf(part.material);
        if (program !== last) gl.useProgram(program.program);
        last = program;
        posePart(program, part);
        tell(program, {
          uMaterial: NAMES.indexOf(part.material),
          uSoftness: part.soft,
          uTwoSided: part.material !== 'skin',
          uPainted: part.kind === 'wall',
        });
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_INT, 0);
      }
    }

    function drawQuad(uThing, uCorners, uTint, uAmount, more) {
      tell(programs.quad, { uThing, uCorners, uTint, uAmount, ...more });
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    /** Four corners around a point, always facing the camera. */
    function billboard(at, wide, high) {
      const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
      return corners.flatMap(([a, b]) => at.map((v, i) => v + cam.r[i] * a * wide + cam.u[i] * b * high));
    }

    /**
     * Draws the room as it is now. fresh: the shadows as well; every other frame is enough for them.
     * from, to: the part of the height that can be seen, 0 at the top and 1 at the bottom.
     */
    function draw(fresh = true, [from, to] = [0, 1]) {
      const { night } = now, day = night < 0.5, eye = view.eye;
      const power = ease(day ? 1 - night * 2 : night * 2 - 1); // the sun goes down before the lamp comes on
      const shadowView = day ? sunView : lampView;
      cam = camera(eye, view.at);
      const uView = times(lens(view.fov, canvas.width / canvas.height, 6, 900, view.sx, view.sy), cam.m);
      const uSkyColour = blend([2.6, 2.5, 2.3], [0.09, 0.13, 0.3], night), exact = figureOf.settle(eye);
      const shine = mix(1, 1.15, night); // how bright the screens are
      const light = { // on the picture of the figure
        uSoft: blend([0.42, 0.42, 0.42], [0.15, 0.13, 0.15], night).map((v) => v + (day ? 0.58 * power : 0)),
        uWarm: scale([1.3, 0.74, 0.4], day ? 0 : power), uCool: scale([0.16, 0.26, 0.36], day ? 0 : power),
      };

      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      gl.depthMask(true);
      if (fresh || !frames++) drawShadows(shadowView, day);

      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(...blend([0.86, 0.6, 0.13], [0.13, 0.075, 0.03], night), 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, floor((1 - to) * canvas.height), canvas.width, ceil((to - from) * canvas.height) + 1);
      const scene = {
        ...poseAll(), uView, uEye: eye, uRange: info.range,
        uExposure: mix(1.05, 1.25, night), uDay: 1 - night, uNight: night,
        uKey: day ? [...sun.dir, 1] : [...lamp.at, 0],
        uKeyColour: scale(day ? sun.col : lamp.col, power),
        uLampDir: lamp.dir, uCone: [lamp.inner, lamp.outer],
        uAcross: sun.kx, uAlong: sun.ky, uWindow: sun.win, uBars: sun.bars, uRail: [sun.rail, sun.bar, sun.soft],
        uShadowView: shadowView, uShadow: UNIT.shadow, uNoise: UNIT.noise,
        uSkyDir: sun.dir, uSkyColour,
        uScreenDir: [0, -0.36, 0.933], uScreenColour: blend([0.3, 0.38, 0.45], [0.8, 1.05, 1.35], night),
        uWords: UNIT.words, uWordsBox: wordsBox, uReveal: now.reveal, uName: now.name,
        uPaint: [0.052, 0.0035, 0.012], uGlow: scale([0.34, 0.62, 0.36], night * 0.55),
        ...light, uFigure: UNIT.figure, uForm: UNIT.form, uExact: exact[0],
      };
      for (const program of lit) {
        gl.useProgram(program.program);
        tell(program, scene);
      }
      drawParts(solid);
      gl.enable(gl.CULL_FACE); // the walls are seen from inside only
      drawParts(walls);

      gl.useProgram(programs.quad.program);
      gl.bindVertexArray(nothing);
      tell(programs.quad, { uView, uEye: eye, uTime: now.time, uSkyDir: sun.dir, uSkyColour });
      for (const name of ['laptop', 'monitor']) {
        drawQuad(SCREEN, info[name].flat(), [0.5, 0.45, 0.4], shine, { uPicture: UNIT[name], uFacing: facing(info[name]) });
      }
      gl.disable(gl.CULL_FACE);
      blocks.draw(uView, shine);

      gl.enable(gl.BLEND); // what one can look through comes last
      gl.depthMask(false);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      figureOf.draw(uView, eye, exact, light);
      drawParts(clear);
      gl.useProgram(programs.quad.program);
      gl.bindVertexArray(nothing);
      const steam = mix(0.42, 0.3, night) * clamp(2.4 - 3 * abs(cam.f[1])); // not from above
      drawQuad(STEAM, billboard([31, 92, 57], 11, 19), day ? [1, 0.95, 0.84] : [0.72, 0.58, 0.44], steam);
      if (!day) drawQuad(HALO, billboard(lamp.at, 95, 95), [1, 0.68, 0.34], power * 0.34);
      gl.disable(gl.SCISSOR_TEST);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.bindVertexArray(null);
    }

    let trouble = '';
    for (const name in started) {
      programs[name] = await finish(started[name]).catch((reason) => {
        if (name !== 'figure') throw reason;
        trouble = reason.message;
        return finish(compile(FIGURE_VERTEX, PLAIN_FRAGMENT));
      });
    }
    const lit = [programs.shared, ...OWN.map((name) => programs[name])];

    return {
      gl, draw, now, view, info, parts, screens, screen, turnOf, inHead, trouble,
      blocks: blocks.set,
      /** Puts the name on the wall: a black canvas with white letters, and where it goes, in cm: x, y, width, height. */
      paint(picture, box) {
        wordsBox = box;
        words.set(picture);
      },
      get cam() { return cam; },
      get triangles() { return parts.reduce((sum, p) => sum + p.count / 3, 0); },
    };
  }

  return { open };
})();
