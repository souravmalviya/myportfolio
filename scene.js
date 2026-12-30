/* The port.
 *
 * A small WebGL2 renderer and the scene it draws. No libraries, no model files,
 * no images: everything on screen is a box, a cylinder or a prism placed in
 * metres, plus one canvas of lettering painted on the container sides.
 *
 * The page works without this file. If WebGL2 is missing, app.js shows a still.
 *
 *   Port.start(canvas, options)   begin drawing
 *   Port.goTo(from, to, t, pan)   camera between two stops, t from 0 to 1
 *   Port.jump(ms)                 fly straight to wherever goTo points next
 *   Port.regions(map)             which part of the screen each stop may use
 *   Port.night(on, instant)       day shift or night shift
 *   Port.play(on)                 ambient motion on or off
 *   Port.set(name, value)         let a demo move something in the yard
 *   Port.project(x, y, z)         where a point in the yard lands on screen
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------- maths
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const ease = (t) => t * t * (3 - 2 * t);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const lin = (h) => rgb(h).map((v) => Math.pow(v, 2.2));

  // 3x4 affine, row-major. Rotation order: yaw, then roll, then pitch.
  const ID = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
  function trs(x, y, z, ry = 0, rz = 0, rx = 0, sx = 1, sy = 1, sz = 1) {
    const a = Math.cos(ry), b = Math.sin(ry), c = Math.cos(rz), d = Math.sin(rz), e = Math.cos(rx), f = Math.sin(rx);
    return [
      a * c * sx, (-a * d * e + b * f) * sy, (a * d * f + b * e) * sz, x,
      d * sx, c * e * sy, -c * f * sz, y,
      -b * c * sx, (b * d * e + a * f) * sy, (-b * d * f + a * e) * sz, z,
    ];
  }
  function mulA(a, b) {
    const o = new Array(12);
    for (let r = 0; r < 12; r += 4) for (let c = 0; c < 4; c++)
      o[r + c] = a[r] * b[c] + a[r + 1] * b[4 + c] + a[r + 2] * b[8 + c] + (c === 3 ? a[r + 3] : 0);
    return o;
  }
  // 4x4, column-major.
  function mul4(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  }
  function look(eye, at, up) {
    const z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x);
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
  }
  function persp(tf, asp, n, f, sx, sy) {
    return new Float32Array([1 / (tf * asp), 0, 0, 0, 0, 1 / tf, 0, 0, -sx, -sy, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]);
  }
  function ortho(s, n, f) {
    return new Float32Array([1 / s, 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, 2 / (n - f), 0, 0, 0, (f + n) / (n - f), 1]);
  }
  let seedN = 7;
  const rnd = () => { seedN = (seedN * 16807) % 2147483647; return seedN / 2147483647; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];

  // -------------------------------------------------------------- shaders
  const NG = 56; // moving groups; group 0 never moves. 56 x 4 vectors fits the 256 every WebGL2 device has

  const SKY = `
  uniform vec3 uZen, uMid, uHor, uGlow; uniform vec2 uGlowD; uniform float uNight, uT;
  float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  vec3 skyBase(vec3 d){
    float e = max(d.y, 0.);
    vec3 c = mix(uHor, uMid, smoothstep(0., .2, e));
    c = mix(c, uZen, smoothstep(.1, .8, e));
    float g = max(dot(normalize(d.xz + 1e-4), uGlowD), 0.);
    return c + uGlow * g*g*g * exp(-e*6.);
  }
  vec3 tone(vec3 c){ c = max(c, 0.); c = (c*(2.35*c+.05))/(c*(2.25*c+.62)+.14); return pow(clamp(c, 0., 1.), vec3(1./2.2)); }`;

  const VS = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
  layout(location=2) in vec4 a0; layout(location=3) in vec4 a1; layout(location=4) in vec4 a2;
  layout(location=5) in vec4 aC; layout(location=6) in vec4 aR; layout(location=7) in vec4 aX;
  uniform mat4 uVP; uniform vec4 uG[${NG * 3}]; uniform vec4 uE[${NG}]; uniform float uT;
  out vec3 vW, vL, vN; flat out vec3 vF, vS, vTx, vX; flat out vec4 vC, vR;
  void main(){
    int g = int(aX.x + .5);
    vec3 p = aP;
    if (aX.w > .5 && aX.w < 1.5) { float a = uE[g].y, c = cos(a), s = sin(a); p.xy = vec2(c*p.x - s*p.y, s*p.x + c*p.y); }
    vec4 q = vec4(p, 1.);
    vec3 a = vec3(dot(a0,q), dot(a1,q), dot(a2,q));
    if (aX.w > 1.5) a.y += abs(a.x) * .8 * sin(uT*7. + aX.z*40.);
    vec3 s = vec3(length(vec3(a0.x,a1.x,a2.x)), length(vec3(a0.y,a1.y,a2.y)), length(vec3(a0.z,a1.z,a2.z)));
    vec3 n = aN/(s*s);
    n = vec3(dot(a0.xyz,n), dot(a1.xyz,n), dot(a2.xyz,n));
    vec3 tx = vec3(a0.x,a1.x,a2.x)/s.x;
    vec4 b = vec4(a, 1.);
    vW = vec3(dot(uG[g*3],b), dot(uG[g*3+1],b), dot(uG[g*3+2],b));
    vN = normalize(vec3(dot(uG[g*3].xyz,n), dot(uG[g*3+1].xyz,n), dot(uG[g*3+2].xyz,n)));
    vTx = vec3(dot(uG[g*3].xyz,tx), dot(uG[g*3+1].xyz,tx), dot(uG[g*3+2].xyz,tx));
    vL = aP*s; vS = s; vF = aN; vC = aC; vR = aR; vX = vec3(uE[g].x, aX.y, aX.z);
    gl_Position = uVP * vec4(vW, 1.);
  }`;

  const FS = `#version 300 es
  precision highp float; precision highp sampler2DShadow;
  in vec3 vW, vL, vN; flat in vec3 vF, vS, vTx, vX; flat in vec4 vC, vR;
  uniform sampler2D uAtlas; uniform sampler2DShadow uSh; uniform mat4 uSM;
  uniform vec3 uEye, uSunD, uSunC, uAmbU, uAmbD; uniform float uClip, uFogN, uFogK;
  uniform vec4 uL[8]; uniform vec3 uLC[8];
  out vec4 o;
  ${SKY}
  float shade(vec3 w, vec3 n){
    vec4 s = uSM * vec4(w + n*.14, 1.); vec3 c = s.xyz*.5 + .5;
    vec2 m = min(c.xy, 1.-c.xy); float inb = smoothstep(0., .04, min(m.x, m.y));
    if (inb <= 0. || c.z > 1.) return 1.;
    c.z -= .0007; float t = 1./2048., r = 0.;
    r += texture(uSh, vec3(c.xy + vec2(-.6,-1.4)*t, c.z)); r += texture(uSh, vec3(c.xy + vec2(1.4,-.6)*t, c.z));
    r += texture(uSh, vec3(c.xy + vec2(.6,1.4)*t, c.z));   r += texture(uSh, vec3(c.xy + vec2(-1.4,.6)*t, c.z));
    return mix(1., r*.25, inb);
  }
  void main(){
    if (vW.y < uClip) discard;
    vec3 N = normalize(vN), V = uEye - vW; float dist = length(V); V /= dist;
    vec3 base = pow(vC.rgb, vec3(2.2)); int k = int(vC.w + .5);
    vec3 h = vS*.5, d = h - abs(vL), emit = vec3(0.); float gloss = 0.;
    float ao = k == 3 ? 1. : mix(.55, 1., smoothstep(-.2, 2.2, vW.y));

    if (k == 1) { // container
      base *= .86 + .3*hash(vec2(vX.z, 3.7));
      if (abs(vF.y) < .5) {
        bool side = abs(vF.z) > .5;
        float rail = side ? min(d.x, d.y) : min(d.z, d.y);
        float u = (side ? vL.x : vL.z)/.3, a = (1. - smoothstep(.25, .8, fwidth(u))) * step(.16, rail);
        float f = fract(u);
        if (side) {
          float s = smoothstep(0.,.05,f) - smoothstep(.2,.25,f) - smoothstep(.5,.55,f) + smoothstep(.7,.75,f);
          N = normalize(N + vTx*s*.8*a);
          base *= 1. - .14*a*(smoothstep(.2,.25,f) - smoothstep(.5,.55,f));
        } else {
          float z = abs(vL.z);
          float bar = (1.-smoothstep(.03,.05,abs(z-.34))) + (1.-smoothstep(.03,.05,abs(z-.86)));
          base = mix(base, vec3(.42), bar*.55*step(.16, rail)); base *= 1. - .5*(1.-smoothstep(.0,.03,z));
        }
        base *= rail < .16 ? .74 : 1.;
        if (vR.z > 0. && side) {
          vec2 uv = vL.xy/vS.xy + .5; if (vF.z < 0.) uv.x = 1.-uv.x;
          float t = texture(uAtlas, vR.xy + uv*vR.zw).r;
          t *= .97 - .16*smoothstep(.5, 1., noise(vL.xy*vec2(2.2,3.1) + vX.z*20.)*.6 + noise(vL.xy*9.)*.4);
          base = mix(base, dot(base, vec3(.3,.6,.1)) > .34 ? vec3(.012,.03,.06) : vec3(.93,.92,.87), t);
        }
      } else { float f = fract(vL.x/.3); base *= .9 + .1*step(.5, f); }
      base *= mix(1., .55, (1.-smoothstep(.15,.2,d.y)) * (1.-smoothstep(.17,.22,abs(vF.x) > .5 ? d.z : d.x)));
      base *= 1. - .16*smoothstep(.4, .85, noise(vL.xz*.55 + vL.yy*.35 + vX.z*31.));
      gloss = .05;
    } else if (k == 2 && abs(vF.y) < .5) { // building: a grid of windows
      vec2 p = vec2(abs(vF.z) > .5 ? vL.x : vL.z, vL.y + h.y); vec2 c = vec2(1.9, 3.1);
      vec2 id = floor(p/c), q = abs(fract(p/c) - .5); float w = step(q.x, .33)*step(q.y, .24);
      float on = step(.36, hash(id + vX.z*17.));
      base = mix(base, vec3(.05,.09,.13), w); gloss = w*.6;
      emit += w*on*vec3(1.,.62,.26)*1.5*uNight;
    } else if (k == 3) { // ground: concrete slabs, worn where the trucks run
      vec2 p = vW.xz; float fw = max(fwidth(p.x), fwidth(p.y));
      vec2 j = min(fract(p/6.5), 1.-fract(p/6.5))*6.5;
      float line = (1.-smoothstep(.03, .05+fw, min(j.x, j.y))) * (1.-smoothstep(.2, 1.1, fw));
      base *= 1. - .22*line;
      base *= .9 + .16*noise(p*.09) + .07*noise(p*.7)*(1.-smoothstep(.1,.9,fw));
      base *= .95 + .09*hash(floor(p/6.5));
    } else if (k == 4) { emit += pow(vC.rgb, vec3(2.2)) * vX.y * uNight * 2.2; // lamp
    } else if (k == 5) { emit += pow(vC.rgb, vec3(2.2)) * vX.x * 2.6; base *= .5; // signal
    } else if (k == 6) { base = vW.y < -1.6 ? vec3(.24,.03,.02) : base; base *= .92 + .1*noise(vL.xy*.3); gloss = .12; // hull
    } else if (k == 7) { base = vec3(.012,.022,.03); gloss = .75; emit += vec3(1.,.6,.25)*vX.y*uNight; // glass
    } else if (k == 8) { // wheel
      float r = length(vL.xy); if (abs(vF.z) > .5) {
        float rim = 1.-smoothstep(.29,.31,r); base = mix(base, vec3(.36), rim);
        float an = atan(vL.y, vL.x)*8./6.2832; base *= 1. - .75*rim*step(length(vec2((fract(an)-.5)*r*.78, r-.2)), .036);
      }
    } else if (k == 9) { base = mix(base, vec3(.85,.84,.8), step(.5, fract((vL.x+vL.y+vL.z)*.55))); // banded
    } else if (k == 10 && vR.z > 0. && abs(vF.z) > .5) { // sign
      vec2 uv = vL.xy/vS.xy + .5; if (vF.z < 0.) uv.x = 1.-uv.x;
      float t = texture(uAtlas, vR.xy + uv*vR.zw).r; vec3 ink = dot(base, vec3(.3,.6,.1)) > .3 ? vec3(.012,.03,.06) : vec3(.93,.92,.87);
      base = mix(base, ink, t); emit += base*vX.y*uNight;
    }

    if (k != 1 && k != 3) { // a drawn edge
      float e = min(min(d.x + abs(vF.x)*9., d.y + abs(vF.y)*9.), d.z + abs(vF.z)*9.);
      base *= mix(.84, 1., max(smoothstep(0., .05, e), smoothstep(.04, .2, fwidth(e))));
    }

    float up = N.y*.5 + .5;
    vec3 col = base * mix(uAmbD, uAmbU, up) * ao;
    float nl = max(dot(N, uSunD), 0.);
    if (nl > 0.) { float s = shade(vW, normalize(vN)); col += base*uSunC*nl*s;
      col += gloss*uSunC*.35*s*pow(max(dot(N, normalize(uSunD+V)), 0.), 40.); }
    if (gloss > .3) { vec3 r = reflect(-V, N); r.y = abs(r.y); col += skyBase(r)*gloss*.55; }
    if (uNight > .02) for (int i = 0; i < 8; i++) {
      vec3 L = uL[i].xyz - vW; float q = dot(L, L); L *= inversesqrt(q);
      col += base * uLC[i] * (max(dot(N, L), 0.)*.86 + .14) * uL[i].w / (q + 26.) * uNight * mix(ao, 1., .5);
    }
    col += emit;
    float fd = max(dist - uFogN, 0.);
    float fog = (1. - exp(-fd*uFogK)) * mix(1., .72, smoothstep(0., 90., vW.y));
    col = mix(col, skyBase(normalize(vec3(-V.x, max(-V.y, .015), -V.z))), fog);
    o = vec4(tone(col), 1.);
  }`;

  const VS_DEPTH = VS.replace(/out vec3 vW[^;]*;[^;]*;[^;]*;/, 'vec3 vW, vL, vN, vF, vS, vTx, vX; vec4 vC, vR;');
  const FS_DEPTH = `#version 300 es
  precision mediump float; void main(){}`;

  const VS_FULL = `#version 300 es
  precision highp float; out vec2 vU; void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); vU = p*2.-1.; gl_Position = vec4(vU, 1., 1.); }`;
  const FS_SKY = `#version 300 es
  precision highp float; in vec2 vU; uniform vec3 uR, uU, uF; uniform vec4 uLens; uniform float uFlip; out vec4 o;
  ${SKY}
  void main(){
    vec3 d = normalize(uF + uR*(vU.x - uLens.z)*uLens.x + uU*(vU.y - uLens.w)*uLens.y); d.y *= uFlip;
    vec3 c = skyBase(d);
    if (d.y > .0) {
      vec2 p = d.xz/(d.y + .16)*vec2(1.1, 2.) + vec2(uT*.006, 0.);
      float n = noise(p)*.5 + noise(p*2.3 + 4.)*.3 + noise(p*5.1 + 9.)*.2;
      float m = smoothstep(.54, .86, n)*smoothstep(.02, .18, d.y)*(1.-smoothstep(.55, .95, d.y));
      c = mix(c, mix(uHor*1.12 + .06*(1.-uNight), uMid*1.4, uNight), m*mix(.62, .3, uNight));
      if (uNight > .3) {
        vec2 g = d.xz/(d.y + .5)*95.; vec2 id = floor(g); float s = hash(id);
        c += step(.987, s) * smoothstep(.34, .0, length(fract(g) - .5)) * (.35 + .65*hash(id+7.)) * (uNight-.3) * .75 * smoothstep(.06, .4, d.y);
      }
    }
    o = vec4(tone(c), 1.);
  }`;

  const VS_WATER = `#version 300 es
  precision highp float; uniform mat4 uVP; out vec3 vW;
  void main(){ vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1)*2.-1.; vW = vec3(p.x*2600., -3., p.y*2600.); gl_Position = uVP*vec4(vW, 1.); }`;
  const FS_WATER = `#version 300 es
  precision highp float; in vec3 vW; uniform sampler2D uRefl; uniform vec2 uRes; uniform vec3 uEye, uSunD, uSunC, uDeep; uniform float uFogN, uFogK; out vec4 o;
  ${SKY}
  void main(){
    vec3 V = uEye - vW; float dist = length(V); V /= dist; vec2 p = vW.xz;
    float far = exp(-dist*.006);
    vec2 n = vec2(cos(p.x*.55 + p.y*.2 + uT*1.1), cos(p.y*.8 - p.x*.15 + uT*.9))*.045;
    n += (vec2(noise(p*.35 + uT*.32), noise(p*.35 + 40. - uT*.27)) - .5)*.34;
    n += (vec2(noise(p*1.5 - uT*.6), noise(p*1.5 + 17. + uT*.7)) - .5)*.2*far;
    vec3 N = normalize(vec3(n.x*.55, 1., n.y*.55));
    vec2 uv = gl_FragCoord.xy/uRes; vec2 w = vec2(n.x*.045, n.y*.11)*(.25 + .75*far);
    vec3 r = vec3(0.); float tot = 0.;
    for (int i = 0; i < 5; i++) { float f = float(i) - 1.5; vec2 u = uv + w*(1. + f*.35) + vec2(0., f*mix(.006, .013, uNight)*(.3+far));
      vec3 s = texture(uRefl, clamp(u, .002, .998)).rgb; float g = 1. - .13*abs(f); r += pow(s, vec3(2.2))*g; tot += g; }
    r /= tot;
    float fr = .05 + .95*pow(1. - max(dot(N, V), 0.), 4.);
    vec3 c = mix(uDeep*(.85 + .5*n.x), r, clamp(fr*.92 + .06, 0., .94));
    c += uSunC*.5*pow(max(dot(reflect(-V, N), uSunD), 0.), 180.);
    c += smoothstep(.66, .8, noise(p*vec2(.12, .5) + uT*.12))*.035*far*(1.-uNight*.8);
    float fog = 1. - exp(-max(dist - uFogN, 0.)*uFogK*.8);
    c = mix(c, skyBase(normalize(vec3(-V.x, .015, -V.z))), fog);
    o = vec4(tone(c), 1.);
  }`;

  const VS_GLOW = `#version 300 es
  precision highp float; layout(location=0) in vec4 aP; layout(location=1) in vec4 aC;
  uniform mat4 uVP; uniform vec3 uR, uU, uEye; uniform vec4 uG[${NG * 3}]; uniform vec4 uE[${NG}]; uniform float uNight; out vec2 vU; out vec3 vK;
  void main(){
    vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1)*2.-1.; int g = int(abs(aC.w) + .5); vec4 b = vec4(aP.xyz, 1.);
    vec3 w = vec3(dot(uG[g*3],b), dot(uG[g*3+1],b), dot(uG[g*3+2],b));
    w += normalize(uEye - w)*1.2; float d = length(uEye - w);
    vU = q; vK = aC.rgb * (aC.w < 0. ? uE[g].x : uNight) * exp(-d*.0022);
    gl_Position = uVP*vec4(w + (uR*q.x + uU*q.y)*aP.w, 1.);
  }`;
  const FS_GLOW = `#version 300 es
  precision mediump float; in vec2 vU; in vec3 vK; out vec4 o;
  void main(){ float r = length(vU); float a = pow(max(1.-r, 0.), 2.6)*.55 + smoothstep(.16, .04, r)*.8; o = vec4(vK*a, 1.); }`;

  // --------------------------------------------------------- scene builder
  function Builder() {
    const lists = { box: [], cyl: [], tri: [] };
    const lamps = [], glows = [];
    let cur = ID, group = 0;
    const put = (mesh, m, col, o) => {
      const f = mulA(cur, m), c = typeof col === 'string' ? rgb(col) : col, r = o.label || [0, 0, 0, 0];
      lists[mesh].push(...f, c[0], c[1], c[2], o.k || 0, r[0], r[1], r[2], r[3], group, o.glow || 0, o.seed === undefined ? rnd() : o.seed, o.flag || 0);
    };
    const b = {
      lists, lamps, glows,
      at(x, y, z, ry, fn) { const s = cur; cur = mulA(cur, trs(x, y, z, ry)); fn(); cur = s; },
      group(g, fn) { const s = cur, p = group; cur = ID; group = g; fn(); cur = s; group = p; },
      // x and z are the centre, y is the underside
      box(x, y, z, w, h, d, col, o = {}) { put('box', trs(x, y + h / 2, z, o.ry, o.rz, o.rx, w, h, d), col, o); },
      cyl(x, y, z, r, len, col, o = {}) { put('cyl', trs(x, y, z, o.ry, o.rz, o.rx, r * 2, r * 2, len), col, o); },
      tri(x, y, z, w, h, d, col, o = {}) { put('tri', trs(x, y + h / 2, z, o.ry, o.rz, o.rx, w, h, d), col, o); },
      beam(p, q, t, col, o = {}) {
        const v = sub(q, p), L = Math.hypot(...v);
        put('box', trs((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2, Math.atan2(-v[2], v[0]), Math.asin(v[1] / L), 0, L, t, o.t2 || t), col, o);
      },
      can(x, y, z, col, o = {}) { b.box(x, y, z, o.len || 12.19, 2.59, 2.44, col, Object.assign({ k: 1 }, o)); },
      lamp(x, y, z, col, power, size) {
        const w = mulA(cur, trs(x, y, z)), c = lin(col);
        if (power) lamps.push({ p: [w[3], w[7], w[11]], c, w: power });
        glows.push(w[3], w[7], w[11], size, c[0], c[1], c[2], group);
      },
      signal(x, y, z, col, size) { const w = mulA(cur, trs(x, y, z)), c = lin(col); glows.push(w[3], w[7], w[11], size, c[0] * 1.6, c[1] * 1.6, c[2] * 1.6, -group); },
    };
    return b;
  }

  const PAINT = { rust: '#9a4029', red: '#a4342c', maroon: '#6d2830', blue: '#23608f', navy: '#1d3a5f', teal: '#206a6c', green: '#3a6650', orange: '#c4602f', mustard: '#cf972f', grey: '#7d888d', sky: '#5b8fa8', cream: '#c9c5b7' };
  const DARK = [PAINT.rust, PAINT.red, PAINT.maroon, PAINT.blue, PAINT.navy, PAINT.teal, PAINT.green];
  const ANY = DARK.concat([PAINT.orange, PAINT.mustard, PAINT.grey, PAINT.sky, PAINT.cream, PAINT.blue, PAINT.rust]);
  const SODIUM = '#ffb765', COOL = '#d9efff';

  // Names for the moving groups.
  const G = {}; let gN = 1;
  const gid = (n) => (G[n] === undefined ? (G[n] = gN++) : G[n]);

  const CW = 12.19, CH = 2.59, GAPX = 0.25, GAPY = 0.03, COLS = 3, ROWS = 6;
  const WALL_W = COLS * CW + (COLS - 1) * GAPX, WALL_H = ROWS * CH + (ROWS - 1) * GAPY;
  const slotX = (c) => -WALL_W / 2 + CW / 2 + c * (CW + GAPX), slotY = (r) => r * (CH + GAPY);
  const LAST = ROWS * COLS - 1; // the box the crane sets down

  function truck(b, o) {
    const trim = o.trim || '#e8b63a', cab = o.cab;
    b.box(-1.5, 0.98, 0, 12.3, 0.28, 0.95, '#2a3036');
    if (o.load !== false) b.can(-1.5, 1.3, 0, o.box || pick(DARK), { label: o.label });
    b.box(5.5, 0.72, 0, 5, 0.32, 0.95, '#242a30');
    for (const x of o.wheels || [-6.4, -5.1, 3.7, 5]) for (const z of [-0.98, 0.98]) b.cyl(x, 0.52, z, 0.52, 0.42, '#14181c', { k: 8, flag: 1 });
    for (const z of [-1.04, 1.04]) b.cyl(7.05, 0.52, z, 0.52, 0.34, '#14181c', { k: 8, flag: 1 });
    b.box(6.95, 0.72, 0, 2, 1.62, 2.44, cab); b.box(6.82, 2.3, 0, 1.74, 1.2, 2.36, cab);
    b.box(7.5, 3.42, 0, 1.1, 0.3, 2.4, trim); b.box(6.7, 3.5, 0, 1.3, 0.42, 2, cab);
    b.box(7.72, 2.36, 0, 0.06, 0.94, 2.08, '#101820', { k: 7 });
    for (const z of [-1.2, 1.2]) {
      b.box(7.05, 2.42, z, 0.95, 0.76, 0.05, '#101820', { k: 7 }); b.box(6.95, 1.5, z * 1.02, 1.98, 0.16, 0.04, trim);
      b.box(7.98, 0.98, z * 0.78, 0.08, 0.24, 0.4, '#fff2d0', { k: 4, glow: 1 }); b.box(7.86, 2.4, z * 1.18, 0.1, 0.62, 0.18, '#1b2228');
      b.box(-7.72, 1.02, z * 0.8, 0.06, 0.18, 0.4, '#ff3b2a', { k: 4, glow: 0.6 });
      b.lamp(8.1, 1.05, z * 0.78, '#fff0cf', 0, 1.5);
    }
    b.box(7.97, 1.05, 0, 0.06, 0.8, 1.3, '#1b2228'); b.box(8.02, 0.45, 0, 0.26, 0.46, 2.44, trim);
    b.cyl(5.75, 2.1, 1.05, 0.11, 2.6, '#9aa3a8', { rx: Math.PI / 2 }); b.cyl(5.3, 0.86, -1.02, 0.3, 1.1, '#8b9499', { ry: Math.PI / 2 });
    b.box(-7.78, 0.46, 0, 2.3, 0.46, 0.05, '#e3a92c', { ry: -Math.PI / 2, k: 10, label: b.text.horn });
  }

  function quayCrane(b, x, col, hang) {
    const z0 = -31, z1 = -11, w = 8, H = 37, top = 58, band = { k: 9 };
    for (const s of [-w, w]) {
      for (const z of [z0, z1]) {
        b.box(x + s, 1.1, z, 1.3, H - 1, 1.5, col); b.box(x + s, 0, z, 2.6, 1.3, 1.8, '#2a3036');
        for (const o of [-0.75, 0.75]) b.cyl(x + s + o, 0.4, z, 0.4, 0.5, '#14181c');
      }
      b.box(x + s, 14, (z0 + z1) / 2, 1.1, 1.7, z1 - z0, col); b.box(x + s, H - 2, (z0 + z1) / 2, 1.1, 1.6, z1 - z0, col);
      b.beam([x + s, 15, z1], [x + s, H - 2, z0], 0.7, col);
      b.beam([x + s, H, z0], [x + s * 0.45, top, z0 + 3], 0.95, col); b.beam([x + s, H, z1], [x + s * 0.45, top, z0 + 3], 0.7, col);
    }
    for (const z of [z0, z1]) { b.box(x, 14, z, w * 2, 1.7, 1.2, col); b.box(x, H - 2, z, w * 2, 1.5, 1.2, col); }
    b.box(x, top - 0.6, z0 + 3, 8.4, 1.3, 1.3, '#c23a2a', band);
    for (const s of [-2.6, 2.6]) {
      b.box(x + s, H, -39, 0.95, 1.9, 92, col); // boom and back reach
      b.beam([x + s, top, z0 + 3], [x + s, H + 1.8, -56], 0.28, '#59646b'); b.beam([x + s, top, z0 + 3], [x + s, H + 1.8, -81], 0.28, '#59646b');
      b.beam([x + s, top, z0 + 3], [x + s, H + 1.8, 5], 0.28, '#59646b');
    }
    for (let z = -83; z < 7; z += 7.5) b.box(x, H + 0.5, z, 5.4, 0.5, 0.5, col);
    b.box(x, H, -84.7, 6.4, 2, 1.4, '#c23a2a', band);
    b.box(x, H + 1.9, -3, 6.4, 4.6, 9.5, '#dfe3e0'); b.box(x, H + 6.5, -3, 6.8, 0.4, 9.9, '#7b858b');
    for (const z of [-20, -44, -66]) { b.box(x, H - 0.5, z, 1.6, 0.25, 0.6, '#fff3d8', { k: 4, glow: 1.4 }); b.lamp(x, H - 0.9, z, COOL, z === -20 ? 300 : 0, 4.5); }
    b.lamp(x, top + 1.2, z0 + 3, '#ff4a35', 0, 3.4);
    if (hang) {
      b.group(hang.trolley, () => { b.box(0, H - 1.1, 0, 5.6, 1.2, 4, '#39434a'); b.box(3.6, H - 4.2, 1, 2, 2.7, 2.4, '#dfe3e0'); b.box(3.6, H - 3.6, 2.22, 1.7, 1.6, 0.06, '#101820', { k: 7, glow: 0.35 }); });
      b.group(hang.ropes, () => { for (const a of [-1.8, 1.8]) for (const c of [-0.8, 0.8]) b.box(a, 0, c, 0.09, 1, 0.09, '#20262b'); });
      b.group(hang.load, () => { spreader(b); if (hang.box) b.can(0, 0, 0, hang.box, { label: hang.label }); });
    }
  }
  const spreader = (b) => { b.box(0, CH + 0.02, 0, 12.1, 0.34, 0.5, '#e0a72a'); for (const s of [-5.95, 5.95]) b.box(s, CH, 0, 0.35, 0.42, 2.44, '#e0a72a'); b.box(0, CH + 0.36, 0, 4.6, 0.5, 2, '#39434a'); };

  function build(text) {
    const b = Builder(); b.text = text;

    // Ground, quay edge, roads
    b.box(40, -8, 106, 560, 8, 280, '#94938d', { k: 3 });
    b.box(40, 0, -33.4, 560, 0.55, 1.1, '#d9a12c'); b.box(40, -7.6, -34.35, 560, 7.2, 0.5, '#6f7576');
    for (let x = -230; x < 310; x += 9) b.box(x, -5, -34.9, 1.3, 4.4, 0.7, '#22282c');
    for (let x = -226; x < 310; x += 18) { b.cyl(x, 0.45, -32.2, 0.32, 0.9, '#2a3036', { rx: Math.PI / 2 }); }
    for (const z of [-31, -11]) b.box(40, 0, z, 560, 0.05, 0.24, '#5b6266');
    b.box(40, 0.005, 29, 560, 0.03, 13.4, '#575b5f', { k: 3 });
    for (let x = -235; x < 315; x += 7) b.box(x, 0.03, 29, 3, 0.025, 0.2, '#e9e4d3');
    for (const z of [22.7, 35.3]) b.box(40, 0.03, z, 560, 0.025, 0.2, '#d9a12c');

    // The name wall: eighteen boxes, each its own group, painted as one mural
    const wall = [
      ['maroon', 'rust', 'red'], ['orange', 'red', 'maroon'], ['red', 'maroon', 'rust'],
      ['blue', 'navy', 'teal'], ['navy', 'teal', 'blue'], ['teal', 'blue', 'navy'],
    ];
    const mu = CW / WALL_W, mv = CH / WALL_H, M = text.mural;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const u = (c * (CW + GAPX)) / WALL_W, v = (r * (CH + GAPY)) / WALL_H;
      b.group(gid('w' + (r * COLS + c)), () => b.can(0, 0, 0, PAINT[wall[r][c]], { label: [M[0] + u * M[2], M[1] + v * M[3], mu * M[2], mv * M[3]], seed: (r * 5 + c * 3) / 37 }));
    }
    for (const z of [-2.75, -5.5]) for (let c = 0; c < COLS; c++) for (let r = 0; r < (z < -4 ? 5 : 6) - (c === 1 ? 1 : 0); r++) if (!(z > -4 && c === 2 && r === 5)) b.can(slotX(c), slotY(r), z, pick(ANY));

    // The portal crane that sets the last box down
    const V = '#e04a2b', V2 = '#c43d22';
    for (const s of [-24.6, 24.6]) {
      for (const z of [-8.5, 7]) { b.box(s, 1.3, z, 1.35, 21.4, 1.35, V); b.box(s, 0, z, 3.4, 1.4, 1.9, '#2a3036'); for (const o of [-0.95, 0.95]) b.cyl(s + o, 0.5, z, 0.5, 0.6, '#14181c'); }
      b.box(s, 2.2, -0.75, 1, 1.2, 15.5, V2); b.box(s, 21.2, -0.75, 1.35, 1.7, 17, V); b.beam([s, 3.4, 7], [s, 21, -8.5], 0.5, V2);
      b.beam([s, 16.8, 3.2], [s - Math.sign(s) * 5.4, 22.4, 3.2], 0.6, V); b.beam([s, 16.8, -4.6], [s - Math.sign(s) * 5.4, 22.4, -4.6], 0.6, V);
    }
    for (const z of [3.2, -4.6]) { b.box(0, 22.4, z, 57, 1.8, 1.15, V); b.box(0, 25, z, 57, 0.09, 0.09, V2); for (let x = -28; x <= 28; x += 4) b.box(x, 24.2, z, 0.09, 0.85, 0.09, V2); }
    b.box(0, 22.55, 3.84, 15, 1.5, 0.08, V, { k: 10, label: text.port, glow: 0.25 });
    for (const x of [-19, -6.5, 6.5, 19]) { b.box(x, 22.05, 3.4, 1.7, 0.28, 0.7, '#fff3d8', { k: 4, glow: 1.4 }); b.lamp(x, 21.7, 3.9, SODIUM, Math.abs(x) > 10 ? 150 : 0, 5); }
    for (const s of [-12, 12]) { b.box(s, 0, 11, 1.6, 0.7, 0.8, '#2a3036'); b.box(s, 0.7, 10.7, 1.3, 0.4, 0.3, '#fff3d8', { k: 4, glow: 1.6 }); b.lamp(s, 1, 10.4, '#ffd9a0', 0, 2.2); b.lamp(s, 5, 15, '#ffd9a0', 120, 0); }
    b.group(gid('trolley'), () => { b.box(0, 23.6, -0.7, 6, 1.3, 9.4, '#39434a'); b.box(0, 24.9, -0.7, 3.8, 1.5, 3.4, '#dfe3e0'); b.box(4.3, 19.4, 1.2, 2.1, 2.7, 2.2, '#dfe3e0'); b.box(4.3, 20, 2.34, 1.8, 1.5, 0.06, '#101820', { k: 7, glow: 0.4 }); b.box(4.3, 22, 1.2, 0.4, 1.7, 0.4, '#39434a'); });
    b.group(gid('ropes'), () => { for (const a of [-1.8, 1.8]) for (const c of [-0.8, 0.8]) b.box(a, 0, c, 0.1, 1, 0.1, '#20262b'); });
    b.group(gid('hook'), () => spreader(b));

    // Yard blocks around it
    const block = (x0, z0, cols, rows, lo, hi) => { for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) { const h = lo + Math.floor(rnd() * (hi - lo + 1)); for (let i = 0; i < h; i++) b.can(x0 + c * 12.6, slotY(i), z0 - r * 2.75, pick(ANY)); } };
    block(-58, -1, 2, 3, 2, 4); block(37, -1, 2, 3, 2, 4); block(-58, 50, 3, 3, 1, 3); block(40, 52, 4, 3, 1, 3); block(-132, 9, 3, 3, 1, 3);
    block(118, -6, 3, 3, 1, 4); block(205, -4, 4, 4, 1, 4); block(110, 52, 5, 3, 1, 3);

    // Tall yard lights
    for (const [x, z] of [[-39, 6], [39, 6], [-118, 14], [66, -9], [140, -10], [-60, 40], [216, 14]]) {
      b.box(x, 0, z, 0.55, 27, 0.55, '#8b9499'); b.box(x, 0, z, 1.6, 1, 1.6, '#d9a12c'); b.box(x, 27, z, 4.2, 0.45, 1.8, '#4b555b');
      for (const s of [-1.5, 0, 1.5]) b.box(x + s, 26.6, z, 0.9, 0.4, 1.1, '#fff3d8', { k: 4, glow: 1.6 });
      b.lamp(x, 26.4, z, SODIUM, 270, 9);
    }

    // Quay cranes and the ship
    quayCrane(b, -95, '#d7dcd9', { trolley: gid('qT'), ropes: gid('qR'), load: gid('qL'), box: PAINT.blue, label: text.verity });
    quayCrane(b, -40, '#cfd6d6', { trolley: gid('pT'), ropes: gid('pR'), load: gid('pL'), box: PAINT.orange });
    quayCrane(b, 58, '#2f6f9f'); quayCrane(b, 112, '#d7dcd9');
    b.group(gid('ship'), () => {
      const hull = '#1b3a57';
      b.box(0, -5, 0, 196, 14.5, 30, hull, { k: 6 }); b.tri(-111, -5, 0, 26, 16.5, 30, hull, { k: 6, ry: Math.PI });
      b.box(-101, 9.5, 0, 8, 2, 28, hull, { k: 6 }); b.box(0, 9.4, 0, 196, 0.5, 30.4, '#7e2f26');
      b.box(74, 9.5, 0, 11, 25, 27, '#e4e4dc', { k: 2 }); b.box(74, 34.5, 0, 9, 3.4, 33, '#e4e4dc'); b.box(69.4, 35.3, 0, 0.2, 1.6, 31, '#101820', { k: 7, glow: 0.4 });
      b.box(74, 37.9, 0, 0.7, 9, 0.7, '#e4e4dc'); b.box(88, 9.5, 0, 9, 21, 10, '#c4502e'); b.box(88, 27, 0, 9.2, 2.6, 10.2, '#e4e4dc');
      for (let c = 0; c < 12; c++) for (let z = 0; z < 10; z++) { const h = 3 + Math.floor(rnd() * 4 + Math.sin(c * 0.7) * 1.2); if (c * 12.9 - 92 > 62) continue; for (let i = 0; i < h; i++) if (z < 2 || z > 7 || i >= h - 2) b.can(c * 12.9 - 92, 10 + slotY(i), 12.4 - z * 2.72, pick(ANY)); }
      b.lamp(74, 47, 0, '#ffffff', 0, 3.4); b.lamp(-112, 13, 0, '#ffffff', 0, 3.2); b.lamp(74, 30, 15, SODIUM, 0, 8);
      b.box(-60, 2.4, 15.05, 44, 5.2, 0.1, hull, { k: 10, label: text.ship });
    });

    // Documents office, where Verity lives
    b.box(-70, 0, -4, 15, 6.6, 7.4, '#e9e5d8', { k: 2, seed: 0.31 }); b.box(-70, 6.6, -4, 16, 0.5, 8.4, '#4b555b'); b.box(-70, 7.1, -0.4, 11, 1.7, 0.3, '#17436c', { k: 10, label: text.docs, glow: 0.8 });
    b.box(-65, 0, -0.25, 1.4, 2.5, 0.12, '#17436c'); b.box(-70, 3.05, 0.6, 15.2, 0.2, 1.9, '#d9a12c'); b.lamp(-70, 5, 2.2, SODIUM, 60, 4.5);
    b.group(gid('vT'), () => truck(b, { cab: '#cf5b2a', load: false }));
    for (const [n, c, dz] of [['vOk', '#3fb6ff', 1.35], ['vNo', '#ff3a28', -0.1]]) b.group(gid(n), () => { b.box(-83.5, 5.1 + dz, -13, 0.9, 0.9, 0.9, c, { k: 5 }); b.signal(-83.5, 5.55 + dz, -12.4, c, 5.5); });
    b.box(-83.5, 0, -13.1, 0.36, 7.4, 0.36, '#2a3036'); b.box(-83.5, 4.7, -13.35, 1.4, 3, 0.4, '#20262b');

    // Three trucks waiting for a load
    [['c1', '#2b6f8f', PAINT.teal, text.c1], ['c2', '#e0a021', PAINT.rust, text.c2], ['c3', '#b8322a', PAINT.navy, text.c3]].forEach(([g, cab, box, label], i) => {
      b.group(gid(g), () => truck(b, { cab, box, label, trim: i === 1 ? '#b8322a' : '#e8b63a', wheels: i === 1 ? [-6.2, 4.3] : undefined }));
      const z = 14 - i * 7.5;
      b.box(84, 0.03, z + 3.75, 26, 0.03, 0.22, '#e9e4d3'); b.box(97, 0.03, z, 0.35, 0.03, 6.4, '#e9e4d3');
    });
    b.box(84, 0.03, 14 - 3 * 7.5 + 3.75, 26, 0.03, 0.22, '#e9e4d3');
    b.box(72, 0, -8.6, 0.4, 6.4, 0.4, '#8b9499'); b.box(72, 6, -8.6, 6.4, 2, 0.35, '#17436c', { k: 10, label: text.bays, glow: 0.7 }); b.lamp(82, 15, 24, SODIUM, 190, 0.01);

    // The exit gate
    b.at(172, 0, 8, 0, () => {
      b.box(0, 7, 0, 8, 1.3, 24, '#e04a2b'); b.box(0, 8.3, 0, 8.6, 0.3, 24.6, '#4b555b');
      for (const z of [-11, -4.2, 4.2, 11]) { b.box(2.8, 0, z, 0.7, 7, 0.7, '#8b9499'); b.box(-2.8, 0, z, 0.7, 7, 0.7, '#8b9499'); }
      for (const z of [-4.2, 4.2]) { b.box(-2, 0, z, 17, 0.4, 2.1, '#cfcabd'); b.box(-10.6, 0, z, 0.5, 1.2, 2.1, '#d9a12c', { k: 9 }); }
      b.box(0.4, 0.4, 4.4, 3.6, 3, 1.9, '#e9e5d8'); b.box(0.4, 1.6, 5.37, 2.9, 1.3, 0.05, '#101820', { k: 7, glow: 0.5 }); b.box(-1.42, 1.6, 4.4, 0.05, 1.3, 1.5, '#101820', { k: 7, glow: 0.5 });
      b.box(-4.1, 6.9, 0, 15, 1.55, 0.14, '#e04a2b', { ry: -Math.PI / 2, k: 10, label: text.gate, glow: 0.55 });
      b.box(-6.6, 0.4, -3.6, 0.5, 2.3, 0.5, '#2a3036'); b.box(-6.6, 2.2, -3.6, 0.9, 1.1, 0.7, '#20262b');
      for (const z of [-2.4, 2.4]) { b.box(-2.7, 6.7, z, 0.5, 0.25, 1.4, '#fff3d8', { k: 4, glow: 1.6 }); b.lamp(-2.7, 6.5, z, SODIUM, 60, 3.6); }
      b.box(-4.4, 5.1, -4.2, 0.5, 1.7, 1.1, '#20262b');
      b.box(-9.4, 0, 3.2, 0.7, 1.35, 0.7, '#d9a12c'); b.box(-9.4, 0, -3.2, 0.7, 1.35, 0.7, '#d9a12c');
    });
    for (const [n, c, y] of [['gOk', '#3fb6ff', 6.05], ['gNo', '#ff3a28', 5.3]]) b.group(gid(n), () => { b.box(167.3, y, 3.8, 0.2, 0.62, 0.62, c, { k: 5 }); b.signal(167, y + 0.3, 3.8, c, 3.6); });
    for (const [n, s] of [['armA', -1], ['armB', 1]]) b.group(gid(n), () => { for (let i = 0; i < 6; i++) b.box(0, -0.09, s * (0.3 + i * 0.5), 0.14, 0.2, 0.5, i % 2 ? '#f2efe6' : '#d5301f'); });
    b.group(gid('agv'), () => {
      b.box(0, 0.55, 0, 14.6, 0.75, 2.8, '#eef0ec'); b.box(0, 0.42, 0, 13.6, 0.2, 2.4, '#20262b'); b.box(7.34, 0.75, 0, 0.06, 0.2, 2.5, '#45c8ff', { k: 5 }); b.box(-7.34, 0.75, 0, 0.06, 0.2, 2.5, '#ff5a3c', { k: 5 });
      for (const z of [-1.42, 1.42]) b.box(0, 0.86, z, 14, 0.1, 0.05, '#45c8ff', { k: 5 });
      for (const x of [-5.2, 5.2]) for (const z of [-1.1, 1.1]) b.cyl(x, 0.45, z, 0.45, 0.5, '#14181c', { k: 8, flag: 1 });
      b.can(-0.4, 1.32, 0, PAINT.teal, { label: text.agent }); b.cyl(6.6, 1.55, 0, 0.32, 0.5, '#20262b', { rx: Math.PI / 2 }); b.box(6.6, 1.78, 0, 0.5, 0.12, 0.5, '#45c8ff', { k: 5 });
      b.signal(7.5, 0.85, 0, '#45c8ff', 3.2);
    });

    // Where the career is stacked
    const cx = -165, cz = -9;
    b.can(cx - 3.1, 0, cz, PAINT.maroon, { len: 6.06, label: text.tvelp }); b.can(cx + 3.1, 0, cz, PAINT.green, { len: 6.06, label: text.bargad });
    b.group(gid('k1'), () => b.can(0, 0, 0, PAINT.navy, { label: text.onclusive }));
    b.group(gid('k2'), () => { b.can(0, 0, 0, PAINT.red, { label: text.morningstar }); });
    b.group(gid('k3'), () => spreader(b));
    b.group(gid('k4'), () => { for (const a of [-1.8, 1.8]) for (const c of [-0.8, 0.8]) b.box(a, 0, c, 0.1, 1, 0.1, '#20262b'); });
    for (const s of [-11.5, 11.5]) for (const z of [-15, -3]) b.box(cx + s, 0, z, 0.9, 17, 0.9, '#d9a12c');
    for (const z of [-15, -3]) b.box(cx, 17, z, 25, 1.3, 0.9, '#d9a12c'); for (const s of [-11.5, 11.5]) b.box(cx + s, 16, -9, 0.9, 1, 12, '#d9a12c');
    b.box(cx, 18.2, -9, 5, 1, 13, '#39434a'); b.lamp(cx, 16.4, -3, SODIUM, 110, 5); b.lamp(cx - 9, 9, 6, SODIUM, 110, 0.01);

    // Breakwater and light
    for (let i = 0; i < 34; i++) b.box(-232 - i * 3.1, -5 + rnd() * 1.2, -36 - i * 4.2 + rnd() * 3, 5 + rnd() * 3, 4, 5 + rnd() * 3, pick(['#6b6f6d', '#7b7f7b', '#5d6260']), { ry: rnd() * 3 });
    b.at(-340, 0, -184, 0, () => {
      b.cyl(0, -1, 0, 7, 3, '#7b7f7b', { rx: Math.PI / 2 }); b.cyl(0, 5, 0, 2.6, 9, '#f2efe6', { rx: Math.PI / 2 }); b.cyl(0, 12, 0, 2.3, 5, '#d5301f', { rx: Math.PI / 2 }); b.cyl(0, 17, 0, 2, 5, '#f2efe6', { rx: Math.PI / 2 });
      b.cyl(0, 19.8, 0, 2.8, 0.5, '#2a3036', { rx: Math.PI / 2 }); b.cyl(0, 21.2, 0, 1.3, 2.4, '#ffe9b0', { rx: Math.PI / 2, k: 4, glow: 2 }); b.cyl(0, 22.8, 0, 1.7, 0.7, '#d5301f', { rx: Math.PI / 2 });
      b.lamp(0, 21.2, 0, '#ffe2a0', 0, 26);
    });

    // Passing traffic, a second ship, gulls, people
    [['#d06a2b', PAINT.blue], ['#2b6f8f', PAINT.mustard], ['#7f8b91', PAINT.rust]].forEach(([cab, box], i) => b.group(gid('t' + i), () => truck(b, { cab, box, label: undefined })));
    const coaster = (hull) => {
      b.box(0, -5, 0, 104, 12, 21, hull, { k: 6 }); b.tri(-61, -5, 0, 18, 13.5, 21, hull, { k: 6, ry: Math.PI }); b.box(0, 7, 0, 104, 0.4, 21.3, '#7b858b');
      b.box(43, 7, 0, 9, 17, 18, '#dedfd8', { k: 2 }); b.box(43, 24, 0, 8, 2.8, 21, '#dedfd8'); b.box(38.9, 24.7, 0, 0.2, 1.4, 20, '#101820', { k: 7, glow: 0.4 }); b.box(43, 26.8, 0, 0.6, 7, 0.6, '#dedfd8');
      for (let c = 0; c < 6; c++) for (let z = 0; z < 7; z++) { const h = 1 + Math.floor(rnd() * 3); for (let i = 0; i < h; i++) b.can(c * 12.9 - 41, 7.4 + slotY(i), 8.3 - z * 2.75, pick(ANY)); }
      b.lamp(43, 34, 0, '#ffffff', 0, 3.6); b.lamp(-66, 10, 0, '#7dff9a', 0, 2.8); b.lamp(43, 17, 10, SODIUM, 0, 8);
    };
    b.group(gid('ship2'), () => coaster('#7c2d28')); b.group(gid('ship3'), () => coaster('#1b3a57'));
    for (let i = 0; i < 5; i++) b.group(gid('g' + i), () => { for (const s of [-1, 1]) b.box(s * 0.62, 0, 0, 1.24, 0.07, 0.42, '#f4f3ee', { flag: 2, seed: i * 0.21 }); b.box(0, -0.08, 0.1, 0.26, 0.24, 1.1, '#f4f3ee'); });
    const person = (x, z, v) => { b.box(x, 0, z, 0.42, 0.85, 0.34, '#23303c'); b.box(x, 0.85, z, 0.52, 0.72, 0.36, v || '#f07a24'); b.box(x, 1.2, z, 0.54, 0.1, 0.38, '#f4f1d8'); b.box(x, 1.58, z, 0.3, 0.26, 0.28, '#8a5a3c'); b.box(x, 1.8, z, 0.38, 0.14, 0.38, '#f4c12e'); };
    person(-16, 12); person(-14.7, 12.6, '#c8d62b'); person(20.5, 10.5); person(-80, -8); person(-78.6, -7.4, '#c8d62b'); person(73.5, 15.4); person(165, 14.2); person(166.3, 14.8, '#c8d62b'); person(cx + 9, 2);

    // Low hills across the creek
    const hills = [];
    [[-520, 34, 0.012, '#5b7a78', 3], [-760, 62, 0.008, '#6d8a88', 11], [-1050, 96, 0.006, '#829c9b', 23]].forEach(([z, amp, f, col, s]) => {
      const c = rgb(col), n = 60, dx = 3400 / n; let p0 = null;
      const hgt = (x) => amp * (0.35 + 0.42 * Math.sin(x * f + s) + 0.24 * Math.sin(x * f * 2.7 + s * 2) + 0.12 * Math.sin(x * f * 6.1 + s * 5) + 0.35);
      for (let i = 0; i <= n; i++) {
        const x = -1700 + i * dx, y = Math.max(hgt(x), 2), p1 = [x, y];
        if (p0) { const a = [p0[0], p0[1], z], e = [p1[0], p1[1], z], q = [p0[0], -4, z + 90], r = [p1[0], -4, z + 90]; hills.push([a, q, r, c], [a, r, e, c]); }
        p0 = p1;
      }
    });
    b.hills = hills;
    return b;
  }

  // ------------------------------------------------------------- lettering
  function lettering() {
    const S = 2048, cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
    const face = '"Anek Latin", "Arial Narrow", Arial, sans-serif';
    const fit = (str, x, y, w, h, stretch, wmax) => { // cap height h, centred in w
      g.font = `${stretch} 800 200px ${face}`; const m = g.measureText(str), cap = g.measureText('H').actualBoundingBoxAscent || 140;
      const sy = h / cap, sx = Math.min(sy * 1.35, (wmax || w) / m.width);
      g.save(); g.translate(x + w / 2 - (m.width * sx) / 2, y); g.scale(sx, sy); g.fillText(str, 0, 0); g.restore();
    };
    const mh = Math.round((S * WALL_H) / WALL_W), row = mh / 2;
    fit('SOURAV', 0, row - row * 0.085, S, row * 0.8, 'semi-condensed', S * 0.965);
    fit('MALVIYA', 0, mh - row * 0.115, S, row * 0.8, 'condensed', S * 0.965);
    const rect = (x, y, w, h) => [x / S, 1 - (y + h) / S, w / S, h / S];
    const out = { canvas: cv, mural: rect(0, 0, S, mh) };
    let y = mh + 8;
    const shelf = (h, items) => { let x = 0; for (const [name, str, w, cap, stretch] of items) { fit(str, x, y + h / 2 + (h * cap) / 2, w, h * cap, stretch || 'condensed', w * 0.9); out[name] = rect(x, y, w, h); x += w + 8; } y += h + 8; };
    shelf(196, [['morningstar', 'MORNINGSTAR', 960, 0.52], ['onclusive', 'ONCLUSIVE', 960, 0.52]]);
    shelf(196, [['verity', 'VERITY', 960, 0.56], ['agent', 'AI AGENT', 960, 0.56]]);
    shelf(196, [['c1', 'STEADY', 960, 0.56], ['c2', 'HUSTLER', 960, 0.56]]);
    shelf(196, [['c3', 'EXPRESS', 960, 0.56], ['tvelp', 'TVELP', 478, 0.5], ['bargad', 'BARGAD.AI', 478, 0.46]]);
    shelf(140, [['ship', 'NHAVA SHEVA', 1184, 0.7], ['docs', 'DOCUMENTS', 800, 0.62]]);
    shelf(88, [['port', 'NHAVA SHEVA', 880, 0.68, 'normal'], ['gate', 'FAREGATE', 800, 0.7, 'normal']]);
    shelf(84, [['horn', 'HORN OK PLEASE', 420, 0.68], ['bays', 'LOADING', 270, 0.7]]);
    if (y > S) throw new Error('lettering sheet is full');
    return out;
  }

  // --------------------------------------------------------------- weather
  const SKYES = {
    day: { zen: lin('#2f86b8'), mid: lin('#86c3d8'), hor: lin('#f6e0c0'), glow: [0.42, 0.2, 0.05], sun: [2.75, 2.2, 1.55], dir: norm([-0.44, 0.56, 0.68]), up: [0.42, 0.58, 0.72], dn: [0.34, 0.29, 0.24], deep: lin('#1b6b7c'), k: 0.0034 },
    dusk: { zen: lin('#24406b'), mid: lin('#8d6f86'), hor: lin('#ff9d5c'), glow: [0.9, 0.3, 0.06], sun: [2.4, 0.95, 0.34], dir: norm([-0.93, 0.1, 0.36]), up: [0.3, 0.32, 0.46], dn: [0.3, 0.2, 0.18], deep: lin('#173a52'), k: 0.004 },
    night: { zen: lin('#050c1b'), mid: lin('#0b2237'), hor: lin('#1f4a60'), glow: [0.05, 0.035, 0.012], sun: [0.05, 0.085, 0.15], dir: norm([0.5, 0.62, 0.5]), up: [0.028, 0.052, 0.095], dn: [0.016, 0.018, 0.026], deep: lin('#06182a'), k: 0.0036 },
  };
  function weather(n) {
    const a = n < 0.5 ? SKYES.day : SKYES.dusk, b = n < 0.5 ? SKYES.dusk : SKYES.night, t = ease(n < 0.5 ? n * 2 : n * 2 - 1), o = {};
    for (const k of ['zen', 'mid', 'hor', 'glow', 'up', 'dn', 'deep']) o[k] = mix3(a[k], b[k], t);
    o.k = lerp(a.k, b.k, t);
    // the sun drops out of the sky before the moon takes over, so shadows never swing through midnight
    if (n < 0.5) { o.dir = norm(mix3(a.dir, b.dir, t)); o.sun = mix3(a.sun, b.sun, t).map((v) => v * (1 - Math.pow(t, 6))); }
    else { o.dir = SKYES.night.dir; o.sun = SKYES.night.sun.map((v) => v * t); }
    return o;
  }

  // ----------------------------------------------------------------- stops
  // at: what to look at. az, el: from which side. w, h: metres that must fit.
  const STOPS = {
    home: { at: [0, 11.8, 0], az: -0.15, el: -0.055, fov: 36, w: 55, h: 28, wMin: 39.5, focus: [0, 0, 0] },
    yard: { at: [50, 0, -30], az: 0.33, el: 0.41, fov: 40, w: 340, h: 118, wMin: 150, focus: [40, 0, -6] },
    verity: { at: [-92.5, 8.4, -18], az: 0.13, el: 0.03, fov: 34, w: 24, h: 21, wMin: 18.5, focus: [-90, 0, -14] },
    bilty: { at: [82, 2.6, 6.8], az: 0.78, el: 0.34, fov: 32, w: 29.5, h: 18, wMin: 22, focus: [92, 0, 6] },
    faregate: { at: [157.6, 3.9, 8], az: -0.62, el: 0.13, fov: 36, w: 29, h: 17, wMin: 25, focus: [163, 0, 8] },
    work: { at: [-165, 6.9, -9], az: 0.24, el: 0.03, fov: 36, w: 25, h: 19, wMin: 20, focus: [-160, 0, -6] },
    contact: { at: [-318, 10, -170], az: 0.2, el: 0.05, fov: 40, w: 128, h: 60, wMin: 84, focus: [-200, 0, -10] },
  };

  // -------------------------------------------------------------- renderer
  const Port = { ready: false };
  let gl, canvas, prog = {}, mesh = {}, tex = {}, fbo = {}, B, opt;
  let W = 0, H = 0, scale = 1, raf = 0, last = 0, clock = 0, playing = true, visible = true, dirty = 3;
  let nightT = 0, nightV = 0, camA = 'home', camB = 'home', camT = 0, pan = 0, regions = {};
  const ptr = { x: 0, y: 0, sx: 0, sy: 0, in: false, px: -9, py: -9 };
  const gm = new Float32Array(NG * 12), ge = new Float32Array(NG * 4);
  const state = { drop: 0, push: new Float32Array(ROWS * COLS), hot: -1, kick: new Float32Array(ROWS * COLS), verity: 0, verityV: 0, vOk: 0, vNo: 0, truckX: [0, 0, 0], winner: -1, bilty: 'idle', bT: 0, gate: 0, gateV: 0, gOk: 0, gNo: 0, agv: 0, agvV: 0, role: -1, role1: 0, role2: 0 };

  // Shaders are compiled side by side and, where the browser allows it, off the
  // main thread. Asking for a result too early is what freezes a page, so nobody
  // asks until ready() says so.
  function compile(sources) {
    const side = gl.getExtension('KHR_parallel_shader_compile'), jobs = Object.keys(sources).map((name) => {
      const p = gl.createProgram(), parts = sources[name].map((src, i) => { const h = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER); gl.shaderSource(h, src); gl.compileShader(h); gl.attachShader(p, h); return h; });
      gl.linkProgram(p); return { name, p, parts };
    });
    return {
      ready: () => !side || jobs.every((j) => gl.getProgramParameter(j.p, side.COMPLETION_STATUS_KHR)),
      collect() {
        for (const { name, p, parts } of jobs) {
          if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(name + ' shader: ' + (parts.map((h) => gl.getShaderInfoLog(h)).join('') || gl.getProgramInfoLog(p)));
          const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
          for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name.replace('[0]', '')] = gl.getUniformLocation(p, a.name); }
          prog[name] = { p, u };
        }
      },
    };
  }

  function shapes() {
    const cube = [], cyl = [], tri = [];
    const quad = (o, a, b, c, d, n) => { for (const v of [a, b, c, a, c, d]) o.push(...v, ...n); };
    for (const [ax, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
      const u = (ax + 1) % 3, v = (ax + 2) % 3, n = [0, 0, 0]; n[ax] = s;
      const c = (i, j) => { const p = [0, 0, 0]; p[ax] = s * 0.5; p[u] = i * 0.5; p[v] = j * 0.5 * s; return p; };
      quad(cube, c(-1, -1), c(1, -1), c(1, 1), c(-1, 1), n);
    }
    const N = 16;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TAU, b = ((i + 1) / N) * TAU, p = [Math.cos(a) / 2, Math.sin(a) / 2], q = [Math.cos(b) / 2, Math.sin(b) / 2], m = (a + b) / 2;
      quad(cyl, [p[0], p[1], -0.5], [q[0], q[1], -0.5], [q[0], q[1], 0.5], [p[0], p[1], 0.5], [Math.cos(m), Math.sin(m), 0]);
      cyl.push(0, 0, 0.5, 0, 0, 1, p[0], p[1], 0.5, 0, 0, 1, q[0], q[1], 0.5, 0, 0, 1, 0, 0, -0.5, 0, 0, -1, q[0], q[1], -0.5, 0, 0, -1, p[0], p[1], -0.5, 0, 0, -1);
    }
    const f = norm([0.5, 0, 1]), g = norm([0.5, 0, -1]);
    quad(tri, [-0.5, -0.5, 0.5], [0.5, -0.5, 0], [0.5, 0.5, 0], [-0.5, 0.5, 0.5], f);
    quad(tri, [0.5, -0.5, 0], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [0.5, 0.5, 0], g);
    quad(tri, [-0.5, -0.5, -0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [-0.5, 0.5, -0.5], [-1, 0, 0]);
    tri.push(-0.5, 0.5, 0.5, 0, 1, 0, 0.5, 0.5, 0, 0, 1, 0, -0.5, 0.5, -0.5, 0, 1, 0, -0.5, -0.5, 0.5, 0, -1, 0, -0.5, -0.5, -0.5, 0, -1, 0, 0.5, -0.5, 0, 0, -1, 0);
    return { box: cube, cyl, tri };
  }

  function vao(verts, inst) {
    const v = gl.createVertexArray(); gl.bindVertexArray(v);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(inst), gl.STATIC_DRAW);
    for (let i = 0; i < 6; i++) { gl.enableVertexAttribArray(2 + i); gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, 96, i * 16); gl.vertexAttribDivisor(2 + i, 1); }
    gl.bindVertexArray(null);
    return { v, n: verts.length / 6, c: inst.length / 24 };
  }

  function setup() {
    seedN = 7; gN = 1; for (const k in G) delete G[k];
    const text = lettering(); B = build(text);
    if (gN > NG) throw new Error('too many moving groups: ' + gN);
    const s = shapes(); for (const k of ['box', 'cyl', 'tri']) mesh[k] = vao(s[k], B.lists[k]);
    const hv = [], colors = {};
    for (const [a, q, r, c] of B.hills) { let n = norm(cross(sub(q, a), sub(r, a))); if (n[1] < 0) n = n.map((x) => -x); const key = c.join(); (colors[key] = colors[key] || { c, v: [] }).v.push(...a, ...n, ...q, ...n, ...r, ...n); }
    mesh.hills = Object.values(colors).map((h) => vao(h.v, [...ID, ...h.c, 0, 0, 0, 0, 0, 0, 0, 0.5, 0]));
    mesh.glow = (() => {
      const v = gl.createVertexArray(); gl.bindVertexArray(v); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(B.glows), gl.STATIC_DRAW);
      for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); }
      gl.bindVertexArray(null); return { v, c: B.glows.length / 8 };
    })();
    mesh.none = gl.createVertexArray();

    tex.atlas = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex.atlas); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, text.canvas); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);

    tex.sh = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex.sh); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 2048, 2048);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    fbo.sh = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.sh); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex.sh, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    fbo.rf = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
  }

  function resize() {
    const r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, opt.maxDpr || 1.75) * scale;
    const w = Math.max(2, Math.round(r.width * dpr)), h = Math.max(2, Math.round(r.height * dpr));
    if (w === W && h === H) return;
    W = canvas.width = w; H = canvas.height = h;
    const rw = Math.max(2, W >> 1), rh = Math.max(2, H >> 1);
    if (tex.rf) gl.deleteTexture(tex.rf); if (tex.rd) gl.deleteRenderbuffer(tex.rd);
    tex.rf = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex.rf); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, rw, rh);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    tex.rd = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, tex.rd); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, rw, rh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.rf); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex.rf, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, tex.rd);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); tex.rw = rw; tex.rh = rh; dirty = 3;
  }

  function pose(name) {
    const s = STOPS[name], r = regions[name] || [0, 1, 0.05, 0.95], asp = W / H, tall = clamp((1.15 - asp) / 0.65, 0, 1);
    const tf = Math.tan((s.fov * Math.PI) / 360) * (1 + tall * 0.8), rw = r[1] - r[0], rh = r[3] - r[2], wide = clamp((asp * rw) / rh / (s.w / s.h), 0, 1), w = lerp(s.wMin, s.w, wide);
    const d = Math.max(w / (2 * tf * asp * rw), (s.h * lerp(1, 0.72, tall)) / (2 * tf * rh));
    return { at: s.at, az: s.az, el: s.el, d, tf, sx: r[0] + r[1] - 1, sy: 1 - r[2] - r[3], focus: s.focus };
  }
  let hopFrom = null, hopAt = 0, hopMs = 1, live = null;
  function camera(now) {
    let v = aim();
    if (hopFrom) {
      const t = clamp((now - hopAt) / hopMs, 0, 1), e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2, a = hopFrom, far = Math.hypot(...sub(a.at, v.at)), up = Math.sin(Math.PI * e) * Math.min(40, far * 0.14), o = {};
      if (t >= 1) hopFrom = null;
      for (const k of ['az', 'el', 'd', 'tf', 'sx', 'sy']) o[k] = lerp(a[k], v[k], e);
      o.at = mix3(a.at, v.at, e); o.focus = mix3(a.focus, v.focus, e); o.at[1] += up * 0.25; o.d += up * 1.3; o.el += up * 0.006; v = o;
    }
    live = v;
    const { at, az, el, d } = v, dir = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)], eye = [at[0] + dir[0] * d, Math.max(at[1] + dir[1] * d, 1.4), at[2] + dir[2] * d];
    const f = norm(sub(at, eye)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
    return { eye, at, f, r, u, tf: v.tf, sx: v.sx, sy: v.sy, d, focus: v.focus };
  }
  function aim() {
    const a = pose(camA), b = camA === camB ? a : pose(camB), t = ease(camT), m = (k) => lerp(a[k], b[k], t);
    const hop = Math.sin(Math.PI * t) * Math.min(34, Math.hypot(...sub(a.at, b.at)) * 0.13);
    const at = mix3(a.at, b.at, t), az = m('az') + ptr.sx * 0.055 + pan * 0.1, el = m('el') - ptr.sy * 0.022 + hop * 0.006, d = m('d') + hop * 1.4;
    at[1] += hop * 0.25;
    return { at, az, el, d, tf: m('tf'), sx: m('sx'), sy: m('sy'), focus: mix3(a.focus, b.focus, t) };
  }

  const setG = (n, m) => gm.set(m, G[n] * 12);
  const spring = (v, to, dt, k) => v + (to - v) * (1 - Math.exp(-dt * k));

  function animate(dt, t) {
    const s = state;
    // The last container: trolley across, then down, then let go.
    const q = s.drop, x = lerp(-13, slotX(COLS - 1), ease(clamp((q - 0.25) / 1.5, 0, 1))), low = slotY(ROWS - 1);
    const y = lerp(17.6, low, ease(clamp((q - 1.65) / 1.2, 0, 1))), up = ease(clamp((q - 3.05) / 1.3, 0, 1)), sway = Math.sin(q * 4.2) * 0.02 * clamp(2.9 - q, 0, 1) * (q > 0.25 ? 1 : 0.3);
    for (let i = 0; i < ROWS * COLS; i++) {
      const c = i % COLS, r = (i / COLS) | 0; s.push[i] = spring(s.push[i], s.hot === i ? 0.95 : 0, dt, s.hot === i ? 14 : 6);
      s.kick[i] = Math.max(0, s.kick[i] - dt * 1.4);
      const z = s.push[i] + Math.sin(s.kick[i] * Math.PI) * 2.1;
      if (i === LAST) setG('w' + i, trs(x, y, z + sway * 12, 0, sway)); else setG('w' + i, trs(slotX(c), slotY(r), z));
    }
    const hy = lerp(y, 17.9, up); setG('trolley', trs(x, 0, 0)); setG('hook', trs(x, hy, sway * 12, 0, sway)); setG('ropes', trs(x, hy + CH + 0.8, 0, 0, 0, 0, 1, 23.6 - (hy + CH + 0.8), 1));

    // Quay cranes
    const hold = 9.2 + Math.sin(t * 0.9) * 0.12; s.verityV += ((s.verity > 0 ? 1.32 : hold) - s.verityV) * (1 - Math.exp(-dt * 2.6));
    const qy = s.verityV, qs = Math.sin(t * 1.1) * 0.012 * clamp((qy - 1.4) / 5, 0, 1);
    setG('qT', trs(-95, 0, -21)); setG('qL', trs(-95, qy, -21, 0, qs)); setG('qR', trs(-95, qy + CH + 0.8, -21, 0, 0, 0, 1, 36 - (qy + CH + 0.8), 1)); setG('vT', trs(-93.5, 0, -21));
    s.vOk = spring(s.vOk, s.verity > 0 ? 1 : 0, dt, 7); s.vNo = spring(s.vNo, s.verity < 0 ? 0.62 + 0.38 * Math.sin(t * 7) : 0, dt, 12);
    ge[G.vOk * 4] = s.vOk; ge[G.vNo * 4] = s.vNo;
    const p = (t * 0.045) % 1, pz = p < 0.5 ? lerp(-18, -62, ease(p * 2)) : lerp(-62, -18, ease(p * 2 - 1)), py = 20 + 6 * Math.cos(p * TAU * 2);
    setG('pT', trs(-40, 0, pz)); setG('pL', trs(-40, py, pz)); setG('pR', trs(-40, py + CH + 0.8, pz, 0, 0, 0, 1, 36 - (py + CH + 0.8), 1));
    setG('ship', trs(172, Math.sin(t * 0.5) * 0.1, -57, 0, 0, Math.sin(t * 0.37) * 0.002));
    setG('ship2', trs(-84, Math.sin(t * 0.45) * 0.1, -52)); setG('ship3', trs(-330 - ((t * 1.5 + 40) % 240), Math.sin(t * 0.45) * 0.14, -330, -0.16));

    // Loading bays
    s.bT += dt;
    ['c1', 'c2', 'c3'].forEach((n, i) => {
      const go = s.winner === i, to = go ? { won: 4, loaded: 7, done: 150 }[s.bilty] || 0 : 0;
      const v = (to - s.truckX[i]) * (to > 20 ? 0.55 : 1.5); s.truckX[i] += clamp(v, -30, 24) * dt; if (s.bilty === 'idle' && !go) s.truckX[i] = spring(s.truckX[i], 0, dt, 5);
      const nod = s.bilty === 'bid' ? Math.sin(t * 26 + i * 2) * 0.012 : 0;
      setG(n, trs(84.5 + s.truckX[i], nod, 14 - i * 7.5)); ge[G[n] * 4 + 1] = -s.truckX[i] / 0.52;
    });

    // The gate
    const open = s.gate === 2 ? 1 : 0; s.gateV = spring(s.gateV, open, dt, 5); setG('armA', trs(162.6, 1.2, 11.2, 0, 0, s.gateV * 1.42)); setG('armB', trs(162.6, 1.2, 4.8, 0, 0, -s.gateV * 1.42));
    const goal = s.gate === 2 ? 44 : 0; s.agvV = spring(s.agvV, goal ? clamp((goal - s.agv) * 0.9, 0, 13) * clamp((s.gateV - 0.6) * 3, 0, 1) : 0, dt, 5);
    if (goal) s.agv += s.agvV * dt; else if (s.agv > 0.01) { s.agv = s.agv > 20 ? -26 : s.agv; s.agv = spring(s.agv, 0, dt, 2.4); } else s.agv = spring(s.agv, 0, dt, 2.4);
    setG('agv', trs(153.4 + s.agv, 0, 8)); ge[G.agv * 4 + 1] = -s.agv / 0.45; ge[G.agv * 4] = 0.75 + 0.25 * Math.sin(t * 3);
    s.gOk = spring(s.gOk, s.gate === 2 ? 1 : 0, dt, 8); s.gNo = spring(s.gNo, s.gate < 0 ? 1 : s.gate === 1 ? 0.35 + 0.35 * Math.sin(t * 5) : 0.12, dt, 10); ge[G.gOk * 4] = s.gOk; ge[G.gNo * 4] = s.gNo;

    // The stack of jobs
    s.role1 = spring(s.role1, s.role === 1 ? 1.7 : 0, dt, 7); s.role2 = spring(s.role2, s.role === 0 ? 1.7 : 0, dt, 7);
    const ky = CH * 2 + 0.06, hk = ky + 0.02; setG('k1', trs(-165, CH + 0.03, -9 + s.role1)); setG('k2', trs(-165, ky, -9 + s.role2)); setG('k3', trs(-165, hk + 2.2 + Math.sin(t * 0.8) * 0.08, -9)); setG('k4', trs(-165, hk + CH + 3, -9, 0, 0, 0, 1, 18.2 - (hk + CH + 3), 1));

    // Traffic and gulls
    [[27, 1, 11, 0], [31.6, -1, 9, 170], [27, 1, 11, 300]].forEach(([z, dir, v, off], i) => { const d = (t * v + off) % 470; setG('t' + i, trs(dir > 0 ? -195 + d : 275 - d, 0, z, dir > 0 ? 0 : Math.PI)); ge[G['t' + i] * 4 + 1] = -d / 0.52; });
    for (let i = 0; i < 5; i++) { const a = t * (0.11 + i * 0.013) + i * 1.35, R = 26 + i * 8; setG('g' + i, trs(-20 + Math.cos(a) * R * 1.7 + i * 7, 29 + i * 1.7 + Math.sin(a * 2.3) * 2.4, -18 + Math.sin(a) * R, -a, 0, 0, 1.25, 1.25, 1.25)); }
  }

  function sharedSky(u, w) { gl.uniform3fv(u.uZen, w.zen); gl.uniform3fv(u.uMid, w.mid); gl.uniform3fv(u.uHor, w.hor); gl.uniform3fv(u.uGlow, w.glow); const g = norm([w.dir[0], 0, w.dir[2]]); gl.uniform2f(u.uGlowD, g[0], g[2]); gl.uniform1f(u.uNight, nightV); gl.uniform1f(u.uT, clock); }
  function drawMeshes(hills) { for (const m of [mesh.box, mesh.cyl, mesh.tri, ...(hills ? mesh.hills : [])]) { gl.bindVertexArray(m.v); gl.drawArraysInstanced(gl.TRIANGLES, 0, m.n, m.c); } }

  function render(now) {
    const c = camera(now), w = weather(nightV), asp = W / H, tf = c.tf, P = persp(tf, asp, 0.8, 2600, c.sx, c.sy), Vw = look(c.eye, c.at, [0, 1, 0]), VP = mul4(P, Vw);
    Port.cam = c; Port.VP = VP;
    // sun shadows, snapped to texels so edges do not crawl
    const half = clamp(c.d * 0.92, 34, 92), sv = look([c.focus[0] + w.dir[0] * 160, c.focus[1] + w.dir[1] * 160, c.focus[2] + w.dir[2] * 160], c.focus, [0, 1, 0]), tx = (half * 2) / 2048;
    sv[12] = Math.round(sv[12] / tx) * tx; sv[13] = Math.round(sv[13] / tx) * tx; const SM = mul4(ortho(half, 1, 340), sv);
    gl.useProgram(prog.depth.p); gl.uniformMatrix4fv(prog.depth.u.uVP, false, SM); gl.uniform4fv(prog.depth.u.uG, gm); gl.uniform4fv(prog.depth.u.uE, ge); gl.uniform1f(prog.depth.u.uT, clock);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.sh); gl.viewport(0, 0, 2048, 2048); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.6, 3); drawMeshes(false); gl.disable(gl.POLYGON_OFFSET_FILL);

    const near = B.lamps.map((l) => ({ l, d: Math.hypot(l.p[0] - c.at[0], l.p[2] - c.at[2]) })).sort((a, b) => a.d - b.d).slice(0, 8);
    const L = new Float32Array(32), LC = new Float32Array(24);
    near.forEach(({ l, d }, i) => { const f = 1 - clamp((d - 70) / 40, 0, 1); L.set([...l.p, l.w * f], i * 4); LC.set(l.c, i * 3); });

    const scene = (vp, eye, clip, flip, rw, rh) => {
      gl.viewport(0, 0, rw, rh); gl.clear(gl.DEPTH_BUFFER_BIT);
      let u = prog.sky.u; gl.useProgram(prog.sky.p); gl.disable(gl.DEPTH_TEST); sharedSky(u, w); gl.uniform3fv(u.uR, c.r); gl.uniform3fv(u.uU, c.u); gl.uniform3fv(u.uF, c.f); gl.uniform4f(u.uLens, tf * asp, tf, c.sx, c.sy); gl.uniform1f(u.uFlip, flip);
      gl.bindVertexArray(mesh.none); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.enable(gl.DEPTH_TEST);
      u = prog.main.u; gl.useProgram(prog.main.p); sharedSky(u, w); gl.uniformMatrix4fv(u.uVP, false, vp); gl.uniformMatrix4fv(u.uSM, false, SM); gl.uniform4fv(u.uG, gm); gl.uniform4fv(u.uE, ge);
      gl.uniform3fv(u.uEye, eye); gl.uniform3fv(u.uSunD, w.dir); gl.uniform3fv(u.uSunC, w.sun); gl.uniform3fv(u.uAmbU, w.up); gl.uniform3fv(u.uAmbD, w.dn); gl.uniform1f(u.uClip, clip); gl.uniform1f(u.uFogN, c.d * 1.05 + 14); gl.uniform1f(u.uFogK, w.k); gl.uniform4fv(u.uL, L); gl.uniform3fv(u.uLC, LC);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex.atlas); gl.uniform1i(u.uAtlas, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex.sh); gl.uniform1i(u.uSh, 1);
      drawMeshes(true);
    };
    const glow = (vp, eye) => {
      const u = prog.glow.u; gl.useProgram(prog.glow.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
      gl.uniformMatrix4fv(u.uVP, false, vp); gl.uniform3fv(u.uR, c.r); gl.uniform3fv(u.uU, c.u); gl.uniform3fv(u.uEye, eye); gl.uniform4fv(u.uG, gm); gl.uniform4fv(u.uE, ge); gl.uniform1f(u.uNight, nightV);
      gl.bindVertexArray(mesh.glow.v); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, mesh.glow.c); gl.depthMask(true); gl.disable(gl.BLEND);
    };

    // what the water sees: the same scene, mirrored about y = -3
    const mir = new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, -6, 0, 1]), RVP = mul4(VP, mir), reye = [c.eye[0], -6 - c.eye[1], c.eye[2]];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.rf); scene(RVP, reye, -3, -1, tex.rw, tex.rh); if (nightV > 0.02) glow(RVP, reye);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null); scene(VP, c.eye, -50, 1, W, H);
    const u = prog.water.u; gl.useProgram(prog.water.p); sharedSky(u, w); gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniform3fv(u.uEye, c.eye); gl.uniform3fv(u.uSunD, w.dir); gl.uniform3fv(u.uSunC, w.sun); gl.uniform3fv(u.uDeep, w.deep); gl.uniform2f(u.uRes, W, H); gl.uniform1f(u.uFogN, c.d * 1.05 + 14); gl.uniform1f(u.uFogK, w.k);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex.rf); gl.uniform1i(u.uRefl, 0); gl.bindVertexArray(mesh.none); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    glow(VP, c.eye);
    gl.bindVertexArray(null);
  }

  // Which wall container is under the pointer?
  function hit() {
    const c = Port.cam; if (!c || !ptr.in || camT > 0.12 || camA !== 'home') return -1;
    const nx = (ptr.px - c.sx) * c.tf * (W / H), ny = (ptr.py - c.sy) * c.tf, d = [0, 1, 2].map((i) => c.f[i] + c.r[i] * nx + c.u[i] * ny);
    if (Math.abs(d[2]) < 1e-4) return -1; const t = (1.22 - c.eye[2]) / d[2]; if (t < 0) return -1;
    const x = c.eye[0] + d[0] * t + WALL_W / 2, y = c.eye[1] + d[1] * t; if (x < 0 || x > WALL_W || y < 0 || y > WALL_H) return -1;
    return Math.min(ROWS - 1, (y / (CH + GAPY)) | 0) * COLS + Math.min(COLS - 1, (x / (CW + GAPX)) | 0);
  }

  // Too slow? Draw fewer pixels. If that does not help, the pace is set elsewhere
  // (a phone saving its battery, a 30 Hz screen), so go back to full sharpness.
  let frames = 0, spent = 0, before = 0, settled = false, calm = false;
  function pace(gap) {
    frames++; spent += gap; if (frames < 45) return;
    const mean = spent / frames; frames = spent = 0;
    if (before && mean > before * 0.9) { scale /= 0.8; settled = true; resize(); }
    else if (mean > 0.026 && scale > 0.55) { before = mean; scale *= 0.8; resize(); }
    else before = 0;
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const gap = (now - last) / 1000; if (!visible) { last = now; return; }
    const moving = Math.abs(ptr.x - ptr.sx) + Math.abs(ptr.y - ptr.sy) > 0.002 || Math.abs(nightT - nightV) > 0.001 || dirty > 0 || state.drop < 4.6 || busy > now || hopFrom;
    if (!playing && !moving) { last = now; return; }
    if (playing && !moving && gap < 1 / 34) return; // idle water does not need sixty frames
    const dt = Math.min(gap, 0.05); last = now;
    if (gap < 0.25 && moving && !settled) pace(gap);
    if (playing) clock += dt; if (!playing && !opt.still) state.drop = 5; state.drop += dt; dirty = Math.max(0, dirty - 1);
    ptr.sx = spring(ptr.sx, ptr.x, dt, 4); ptr.sy = spring(ptr.sy, ptr.y, dt, 4);
    const dn = nightT - nightV; nightV = Math.abs(dn) < 0.004 ? nightT : nightV + Math.sign(dn) * Math.min(Math.abs(dn), dt / 2.1);
    const h = hit(); if (h !== state.hot) { state.hot = h; busy = now + 900; if (opt.onHover) opt.onHover(h); }
    if (calm) for (let i = 0; i < 80; i++) animate(0.05, clock); else animate(dt, clock);
    render(now); if (opt.onFrame) opt.onFrame();
    if (!Port.ready) { Port.ready = true; if (opt.onReady) opt.onReady(); }
  }
  let busy = 0; const wake = (ms = 1600) => { busy = Math.max(busy, performance.now() + ms); };

  Port.start = function (el, options) {
    canvas = el; opt = options || {};
    gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: !opt.anyGpu }); // drawn in software it would crawl, so a still is better
    if (!gl) return false;
    for (let i = 0; i < NG; i++) { gm.set(ID, i * 12); ge.set([1, 0, 0, 0], i * 4); }
    state.verityV = 9.2; nightV = nightT = opt.night ? 1 : 0; playing = opt.play !== false; calm = !!opt.calm; if (!playing || opt.skipIntro) state.drop = 5;
    clock = opt.clock || 0;
    let over = false;
    const quit = (why) => { if (over) return; over = true; cancelAnimationFrame(raf); Port.ready = false; if (why && window.console) console.warn('Port scene off:', why); if (opt.onLost) opt.onLost(); };
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); quit(); });
    const step = (fn, ms) => setTimeout(() => { if (!over) try { fn(); } catch (e) { quit(e.message); } }, ms);
    const shaders = compile({ main: [VS, FS], depth: [VS_DEPTH, FS_DEPTH], sky: [VS_FULL, FS_SKY], water: [VS_WATER, FS_WATER], glow: [VS_GLOW, FS_GLOW] });
    const open = () => {
      if (!shaders.ready()) return step(open, 12);
      shaders.collect(); resize();
      if (window.ResizeObserver) new ResizeObserver(() => { resize(); wake(200); }).observe(canvas); else window.addEventListener('resize', resize);
      last = performance.now(); raf = requestAnimationFrame(frame);
    };
    step(() => { setup(); step(open); }); // build the port while the shaders compile
    return true;
  };
  Port.goTo = function (a, b, t, p) { if (a === camA && b === camB && Math.abs(t - camT) < 1e-4 && Math.abs((p || 0) - pan) < 1e-3) return; camA = a; camB = b; camT = t; pan = p || 0; dirty = 2; };
  // Where on the canvas is this point? Fractions from the top left, or null when it is behind the camera.
  Port.project = function (x, y, z) {
    const m = Port.VP; if (!m) return null; const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return w > 0 ? [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2, (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2] : null;
  };
  Port.jump = function (ms) { if (!live || calm) return; hopFrom = Object.assign({}, live); hopAt = performance.now(); hopMs = ms || 1500; dirty = 2; };
  Port.calm = function (on) { calm = on; dirty = 2; };
  Port.regions = function (r) { regions = r; dirty = 3; };
  Port.night = function (on, instant) { nightT = on ? 1 : 0; if (instant) nightV = nightT; dirty = 2; };
  Port.play = function (on) { playing = on; dirty = 2; };
  Port.visible = function (on) { visible = on; };
  Port.pointer = function (x, y, inside) { ptr.in = inside; ptr.px = x; ptr.py = y; ptr.x = inside ? x : 0; ptr.y = inside ? y : 0; };
  Port.kick = function () { if (state.hot >= 0) { state.kick[state.hot] = 1; wake(1200); return true; } return false; };
  Port.set = function (n, v) {
    const s = state; wake(4000);
    if (n === 'verity') s.verity = v; // 1 released, -1 held, 0 waiting
    if (n === 'bilty') { s.bilty = v; s.bT = 0; if (v === 'idle') s.winner = -1; }
    if (n === 'winner') s.winner = v;
    if (n === 'gate') s.gate = v; // 0 idle, 1 waiting for a person, 2 open, -1 refused
    if (n === 'role') s.role = v;
    if (n === 'intro') s.drop = v;
  };
  window.Port = Port;
})();
