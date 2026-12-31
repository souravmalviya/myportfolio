// The head as one solid form, in the pixels of the six-view sheet: X to the visitor's right, Y down, Z to the face.
import { smin, smax, ell, cone, clamp, lerp, smooth, norm, cross, sub, dot, add, mul } from './core.mjs';
const curve = (...p) => {
  const xs = p.map((q) => q[0]),
    n = xs.length;
  return (x) => {
    if (x <= xs[0]) return p[0][1];
    if (x >= xs[n - 1]) return p[n - 1][1];
    let i = 0;
    while (xs[i + 1] < x) i++;
    const h = xs[i + 1] - xs[i],
      t = (x - xs[i]) / h,
      s = (k) => (k <= 0 || k >= n - 1 ? 0 : (p[k + 1][1] - p[k - 1][1]) / (xs[k + 1] - xs[k - 1])),
      a = s(i) * h,
      b = s(i + 1) * h,
      t2 = t * t,
      t3 = t2 * t;
    return p[i][1] * (2 * t3 - 3 * t2 + 1) + a * (t3 - 2 * t2 + t) + p[i + 1][1] * (3 * t2 - 2 * t3) + b * (t3 - t2);
  };
};
// hair: half its width, its front and its back at each height
const HW = curve(
  [4, 0],
  [5, 14],
  [8, 26],
  [12, 34],
  [20, 47],
  [30, 61],
  [40, 74],
  [50, 87],
  [60, 96],
  [70, 105],
  [80, 111],
  [90, 114],
  [100, 117],
  [110, 119],
  [120, 118],
  [130, 116],
  [140, 114],
  [150, 110],
  [160, 105],
  [170, 101],
  [180, 93],
  [190, 86],
  [200, 81],
  [210, 75],
  [220, 68],
  [230, 62],
  [240, 58],
  [250, 56],
  [260, 54],
  [270, 51],
  [280, 45],
  [290, 32],
  [298, 0],
);
const HF = curve(
  [4, 34],
  [8, 54],
  [14, 70],
  [20, 88],
  [30, 100],
  [40, 127],
  [50, 145],
  [60, 158],
  [70, 168],
  [80, 172],
  [90, 173],
  [100, 172],
  [108, 172],
  [116, 167],
  [122, 155],
  [127, 134],
  [132, 106],
  [138, 78],
  [146, 60],
  [158, 47],
  [170, 36],
  [180, 15],
  [190, -2],
  [200, -14],
  [220, -24],
  [240, -29],
  [260, -32],
  [280, -36],
  [298, -40],
);
const HB = curve(
  [4, 24],
  [8, 10],
  [14, -6],
  [20, -18],
  [30, -40],
  [40, -56],
  [50, -69],
  [60, -79],
  [70, -87],
  [80, -93],
  [90, -98],
  [100, -103],
  [110, -109],
  [120, -113],
  [130, -114],
  [150, -113],
  [160, -112],
  [170, -109],
  [180, -107],
  [190, -101],
  [200, -94],
  [210, -89],
  [220, -83],
  [230, -77],
  [240, -72],
  [250, -68],
  [260, -64],
  [270, -60],
  [280, -52],
  [290, -46],
  [298, -42],
);
// face, without nose, lips and glasses: half its width, its front, the middle of its depth, how far back it goes
const FW = curve(
  [92, 40],
  [100, 56],
  [110, 66],
  [122, 73],
  [140, 77],
  [160, 79],
  [187, 79.5],
  [205, 79],
  [220, 77.5],
  [240, 75],
  [250, 72.5],
  [260, 69],
  [270, 64],
  [280, 57],
  [290, 48.5],
  [300, 37],
  [308, 25],
  [314, 11],
  [316, 0],
);
const FF = curve(
  [92, 110],
  [105, 130],
  [120, 135],
  [140, 137],
  [160, 135],
  [172, 128],
  [187, 121],
  [205, 119],
  [222, 121],
  [240, 122],
  [255, 122],
  [265, 123],
  [274, 123],
  [284, 127],
  [294, 128],
  [302, 125],
  [309, 120],
  [316, 112],
);
const FC = curve(
    [92, 20],
    [240, 22],
    [250, 22],
    [260, 24],
    [270, 29],
    [280, 39],
    [290, 52],
    [300, 72],
    [308, 92],
    [316, 109],
  ),
  FD = curve(
    [92, 60],
    [240, 60],
    [250, 58],
    [260, 55],
    [270, 48],
    [280, 38],
    [290, 28],
    [300, 20],
    [308, 13],
    [316, 4],
  );
const slice = (X, Z, w, f, b, n, c = (f + b) / 2, m = n) => {
  const d = Z > c ? f - c : c - b;
  if (Z < c) n = m;
  const g = ((Math.abs(X) / Math.max(w, 1)) ** n + (Math.abs(Z - c) / Math.max(d, 1)) ** n) ** (1 / n);
  return (g - 1) * Math.min(Math.max(w, 1), Math.max(d, 1));
};
export const EAR = [92, 206, -3];
export const ear = (X, Y, Z) => {
  const x = Math.abs(X) - EAR[0],
    y = Y - EAR[1],
    z = Z - EAR[2],
    c = 0.87,
    s = 0.49;
  return ell(x * c + z * s, y, z * c - x * s, 0, 0, 0, 10.5, 36, 19);
};
export const hair = (X, Y, Z, more = -1.5) => {
  const d = slice(X, Z, HW(Y) + more, HF(Y) + more * smooth(135, 110, Y), HB(Y) - more, 2.2, undefined, 2.9);
  return smax(
    smax(d, Math.max(6 - more - Y, Y - 294 - more), 4),
    -ell(Math.abs(X), Y, Z, 108, 134, 92, 36, 17, 25),
    13,
  );
}; // at the temples the hair ends higher
export const face = (X, Y, Z) => {
  let d = smax(
    slice(X, Z, FW(Y) + 0.5, FF(Y), FC(Y) - FD(Y), lerp(1.7, 2.1, smooth(195, 260, Y)), FC(Y)),
    Math.max(92 - Y, Y - 316.5),
    3,
  );
  let nose = cone(X, Y, Z, 0, 176, 116, 0, 222, 137.5, 9, 18.5);
  nose = smin(nose, ell(Math.abs(X), Y, Z, 14, 229.5, 121, 11.5, 9.5, 14), 8);
  d = smin(d, nose, 9);
  d = smin(d, ell(X, Y, Z, 0, 261, 112, 30, 16, 25), 9);
  return smin(d, ell(X, Y, Z, 0, 297, 98, 33, 18, 29), 9);
};
export const neck = (X, Y, Z) =>
  smax(
    slice(X, Z, 56 + 3 * smooth(300, 380, Y), 70 - 6 * smooth(300, 345, Y), -53 - 4 * smooth(280, 330, Y), 2.1),
    Math.max(236 - Y, Y - 392),
    4,
  );
// the locks: soft lumps, two or three centimetres wide, none at the nape and above the ears
const spot = (a, b, c) => {
    let h = (a * 374761393 + b * 668265263 + c * 1274126177) | 0;
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  },
  ease3 = (t) => t * t * (3 - 2 * t);
const cloud = (x, y, z) => {
  const i = Math.floor(x),
    j = Math.floor(y),
    k = Math.floor(z),
    a = ease3(x - i),
    b = ease3(y - j),
    c = ease3(z - k),
    l = (u, v, t) => u + (v - u) * t,
    e = (q, s) => l(spot(i, j + q, k + s), spot(i + 1, j + q, k + s), a);
  return l(l(e(0, 0), e(1, 0), b), l(e(0, 1), e(1, 1), b), c);
};
export const locks = (X, Y, Z) => {
  const w = smooth(205, 150, Y);
  if (!w) return 0;
  return (
    w * (20 * (cloud(X / 19, Y / 17 + 40, Z / 19 + 20) - 0.5) + 9 * (cloud(X / 9 + 70, Y / 9, Z / 9 + 50) - 0.5) - 3.5)
  );
};
export const head = (X, Y, Z) =>
  smin(smin(smin(face(X, Y, Z), hair(X, Y, Z) - locks(X, Y, Z), 5), ear(X, Y, Z), 5), neck(X, Y, Z), 7);

// ---- the camera of the first view: its picture is 2.png
const EYE = [0, 132, 205],
  f0 = norm(sub([0, 107, 0], EYE)),
  r0 = [1, 0, 0],
  u0 = cross(r0, f0),
  K = 0.0003735;
export const home = (p) => {
  const d = sub(p, EYE),
    t = dot(d, f0);
  return [1097 + dot(d, r0) / t / K, 373 - dot(d, u0) / t / K, t];
};
export const ray = (px, py) => norm(add(f0, add(mul(r0, (px - 1097) * K), mul(u0, (373 - py) * K))));
export { EYE };
// ---- places that both have: in the sheet (X, Y, Z), and in 2.png
export const MARKS = {
  irisL: [
    [-35.5, 186.5, 103],
    [1057, 285.3],
  ],
  irisR: [
    [37, 186.5, 103],
    [1157.7, 295],
  ],
  nose: [
    [0, 228, 155],
    [1105, 354],
  ],
  lipL: [
    [-32, 259, 110],
    [1060.8, 390.5],
  ],
  lipR: [
    [30, 259, 110],
    [1138.3, 398.3],
  ],
  lips: [
    [0, 263, 132],
    [1101.7, 399.5],
  ],
  chin: [
    [1, 315, 110],
    [1098, 465],
  ],
  rimL: [
    [-79, 176, 112],
    [990, 268],
  ],
  rimR: [
    [80, 176, 112],
    [1228, 290],
  ],
  earL: [
    [-94, 206, -10],
    [976, 307],
  ],
  earR: [
    [91, 238, -10],
    [1205, 365],
  ],
  top: [
    [5, 12, 28],
    [1108, 60],
  ],
  hairL: [
    [-119, 108, 25],
    [943, 200],
  ],
  hairR: [
    [119, 108, 25],
    [1266, 190],
  ],
};
const turn = ([a, b, c], p) => {
  let [x, y, z] = p,
    t;
  t = x * Math.cos(c) - y * Math.sin(c);
  y = x * Math.sin(c) + y * Math.cos(c);
  x = t;
  t = y * Math.cos(b) - z * Math.sin(b);
  z = y * Math.sin(b) + z * Math.cos(b);
  y = t;
  t = x * Math.cos(a) + z * Math.sin(a);
  z = z * Math.cos(a) - x * Math.sin(a);
  return [t, y, z];
};
const put = (q, [X, Y, Z]) => {
  const p = turn(q, [X * q[5], (206 - Y) * q[5], (Z - 6) * q[5]]);
  return [p[0] + q[3], p[1] + q[4], p[2] - 3.9];
};
const wt = { rimL: 0.4, rimR: 0.4, top: 0.4, hairL: 0.4, hairR: 0.4, earR: 0.5 },
  miss = (q) =>
    Object.entries(MARKS).reduce((s, [k, [P, [x, y]]]) => {
      const h = home(put(q, P));
      return s + (wt[k] || 1) * ((h[0] - x) ** 2 + (h[1] - y) ** 2);
    }, 0);
let q = [0, 0, -0.09, 0.5, 118, 0.105],
  step = [0.05, 0.05, 0.05, 1, 1, 0.004],
  best = miss(q);
for (let r = 0; r < 400; r++)
  for (let i = 0; i < 6; i++) {
    let hit = false;
    for (const s of [1, -1]) {
      const t = q.slice();
      t[i] += s * step[i];
      const m = miss(t);
      if (m < best) {
        best = m;
        q = t;
        hit = true;
        step[i] *= 1.3;
        break;
      }
    }
    if (!hit) step[i] *= 0.6;
    if (step[i] < 1e-7) step[i] = 1e-4;
  }
export const FIT = q;
const left = Object.values(MARKS).map(([P, [x, y]]) => {
  const h = home(put(q, P)),
    k = (K * h[2]) / q[5];
  return [P, (x - h[0]) * k, (y - h[1]) * k];
}); // what the rigid fit leaves over, in sheet pixels, is bent away softly
const soft = (P) => {
  let a = 0,
    b = 0,
    w = 0.35;
  for (const [Q, dx, dy] of left) {
    const g = Math.exp(-((P[0] - Q[0]) ** 2 + (P[1] - Q[1]) ** 2 + 0.25 * (P[2] - Q[2]) ** 2) / (2 * 26 * 26));
    w += g;
    a += g * dx;
    b += g * dy;
  }
  return [a / w, b / w];
};
export const bend = (P) => {
  const [a, b] = soft(P);
  return [P[0] + a, P[1] + b, P[2]];
};
export const toRoom = (P) => put(FIT, P); // from the sheet's pixels to the room, in cm
export const toSheet = (p) => {
  const o = put(FIT, [0, 206, 6]),
    ex = sub(put(FIT, [1, 206, 6]), o),
    ey = sub(put(FIT, [0, 207, 6]), o),
    ez = sub(put(FIT, [0, 206, 7]), o),
    d = sub(p, o),
    s2 = FIT[5] ** 2;
  return [dot(d, ex) / s2, 206 + dot(d, ey) / s2, 6 + dot(d, ez) / s2];
};
