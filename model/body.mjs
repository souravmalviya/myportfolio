// T-shirt, arms and hands, in room coordinates: centimetres, y = 0 is the floor, the figure looks along +z.
import {
  compact,
  smin,
  smax,
  ell,
  ball,
  cone,
  box,
  sculpt,
  simplify,
  tube,
  curve,
  grid,
  join,
  move,
  mirror,
  clamp,
  lerp,
  smooth,
  rng,
  hex,
  norm,
  cross,
  sub,
  add,
  mul,
  dot,
  len,
  spin,
  mix3,
} from './core.mjs';
const P = { skin: hex('#e79a62') };
export const HEAD = { at: [0, 119.2, -3.0], s: 1.2, pivot: [0, -12.5, -2.6] }; // where the head sits, how big it is, what it turns around
const TEE = hex('#7a1a29');

const DESK = 74,
  sleeveEnd = [24.2, 82.5, 3.4],
  sleeveDir = norm([7.2, -14.5, 8.9]);
const NECK = (y) => [lerp(7.7, 8.5, (y - 97) / 17), -3.9]; // the hole for the neck: radius and centre at height y
let EDGE = null;
const edge = () =>
  (EDGE ||= Array.from({ length: 56 }, (_, i) => {
    const g = (i / 56) * 2 * Math.PI,
      q = (y) => {
        const [r, c] = NECK(y);
        return [Math.sin(g) * r, y, c + Math.cos(g) * r];
      };
    let y = 112;
    while (y > 92 && plain(...q(y)) > 0) y -= 0.05;
    return q(y);
  })); // where the neck hole meets the shirt
const bare = (p) => {
  const [r, c] = NECK(p[1]);
  if (p[1] < 92 || Math.hypot(p[0], p[2] - c) > r) return false;
  const g = Math.atan2(p[0], p[2] - c),
    k = ((g < 0 ? g + 2 * Math.PI : g) / (2 * Math.PI)) * 56,
    a = edge()[Math.floor(k) % 56],
    b = edge()[Math.ceil(k) % 56];
  return p[1] > lerp(a[1], b[1], k % 1) - 0.1 - 0.9 * Math.exp(-(g * g) / 0.05);
}; // inside the collar: skin, not cloth
function plain(X, y, z) {
  const x = Math.sqrt(X * X + 3); // both halves alike, without a crease in the middle
  let d = ell(X, y, z, 0, 85, -5.2, 16.2, 19, 10.6);
  d = smin(d, ell(X, y, z, 0, 62, -4, 15.5, 20, 11.5), 9);
  d = smin(d, cone(X, y, z, -14.2, 96.6, -5.6, 14.2, 96.6, -5.6, 6.3, 6.3), 6);
  d = smin(d, cone(x, y, z, 1.5, 102.2, -5.4, 13, 98.2, -5.7, 5.4, 5.4), 5);
  d = smin(d, ell(x, y, z, 7, 90, 2.6, 7.5, 7, 4.2), 5);
  const end = dot(sub([x, y, z], sleeveEnd), sleeveDir), // the sleeve is open there
    sleeve = smax(cone(x, y, z, 17, 97, -5.5, 24.2, 82.5, 3.4, 6.9, 6.3), end, 0.7);
  d = smin(d, sleeve, 4.6);
  // folds: from the armpit, across the belly, round the sleeve
  const r = Math.hypot(x - 15.5, y - 87, z - 2),
    a = Math.atan2(y - 87, x - 15.5);
  d += 0.4 * Math.exp(-(((r - 8.5) / 4.6) ** 2)) * smooth(3, 8, r) * Math.sin(a * 6 + r * 0.24) * smooth(-9, -2, z);
  d += 0.5 * smooth(82, 68, y) * Math.sin(y * 0.62 + 1.3 * Math.sin(X * 0.16 + 0.6) + z * 0.12) * 0.7;
  d += 0.22 * Math.sin((x * 0.55 - y * 0.9) * 0.62) * smooth(19, 22, x);
  return smax(d, 50 - y, 1);
}
const cloth = (p) => (bare(p) ? mul(P.skin, 0.96) : TEE);
const part = (m, keep) => {
  const idx = [];
  for (let i = 0; i < m.idx.length; i += 3) {
    const c = [0, 1, 2].map(
      (k) => (m.pos[m.idx[i] * 3 + k] + m.pos[m.idx[i + 1] * 3 + k] + m.pos[m.idx[i + 2] * 3 + k]) / 3,
    );
    if (bare(c) === keep) idx.push(m.idx[i], m.idx[i + 1], m.idx[i + 2]);
  }
  const o = compact({ ...m, idx: new Uint32Array(idx) }),
    c = keep ? mul(P.skin, 0.96) : TEE;
  for (let i = 0; i < o.col.length; i += 3) o.col.set(c, i);
  return o;
};

// Arms and hands, for the figure's left side; the other is its mirror image, with its own elbow, because the figure in
// the picture sits a little askew. They are made where they are seen, so dress() in figure.mjs leaves them as they are.
const ELBOW = { 1: [25.2, 78.35, 10.4], [-1]: [27.2, 78.35, 10.4] },
  WRIST = [10.7, 78.15, 33.4],
  // where the sleeve ends, and which way it opens, after dress() has bent it to the picture
  SLEEVE = { 1: [24.25, 80.55, 6.4, 0.352, -0.742, 0.571], [-1]: [25.35, 80.65, 6.4, 0.34, -0.76, 0.55] };
export const KNUCKLE = [
  // where each finger bends, and how far it leans to the side on its way forward
  [5.75, 78.75, 42.5, -0.1],
  [7.95, 79.15, 42.9, -0.07],
  [10.1, 78.9, 42.2, -0.03],
  [12.2, 78.2, 40.8, 0.03],
];
const BONES = [
    [4.0, 2.4, 1.9],
    [4.4, 2.7, 2.0],
    [4.1, 2.5, 2.0],
    [3.3, 2.0, 1.7],
  ],
  THICK = [1.05, 1.07, 1.02, 0.92],
  RISE = [0.1, 0.12, 0.1, 0.06], // how steeply the first bone goes up
  TIP = 76.62; // the height of the fingertips, on the keys
const FINGERS = KNUCKLE.map(([x, y, z, lean], i) => {
  const path = (curl) => {
    let at = [x, y, z],
      turn = RISE[i];
    return [
      at,
      ...BONES[i].map((l, k) => {
        turn -= [0, curl, curl * 0.6][k];
        return (at = add(at, mul([lean * Math.cos(turn), Math.sin(turn), Math.cos(turn)], l)));
      }),
    ];
  };
  let lo = 0,
    hi = 1.3;
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    if (path(mid)[3][1] > TIP) lo = mid;
    else hi = mid;
  }
  return path(lo);
});
const THUMB = [
  [8.3, 77.4, 35.0],
  [4.95, 77.05, 38.7],
  [3.05, 77.15, 41.5],
  [2.3, 76.75, 43.9],
];
/** A limb with an oval section along the line from a to b. at: [where, across, up, half width, half height] */
function limb(a, b, at) {
  const N = 240,
    long = len(sub(b, a)),
    d = norm(sub(b, a)),
    w = norm(cross([0, 1, 0], d)),
    u = cross(d, w),
    last = at.length - 1,
    from = at[0][0],
    span = at[last][0] - from,
    slope = (i, k) => {
      const p = at[Math.max(i - 1, 0)],
        q = at[Math.min(i + 1, last)];
      return (q[k] - p[k]) / (q[0] - p[0]);
    },
    table = Array.from({ length: N + 1 }, (_, n) => {
      const t = from + (span * n) / N;
      let i = 0;
      while (i < last - 1 && t > at[i + 1][0]) i++;
      const g = at[i + 1][0] - at[i][0],
        s = (t - at[i][0]) / g;
      return [1, 2, 3, 4].map(
        (k) =>
          (2 * s ** 3 - 3 * s ** 2 + 1) * at[i][k] +
          (s ** 3 - 2 * s ** 2 + s) * g * slope(i, k) +
          (3 * s ** 2 - 2 * s ** 3) * at[i + 1][k] +
          (s ** 3 - s ** 2) * g * slope(i + 1, k),
      );
    });
  return (x, y, z) => {
    const p = [x - a[0], y - a[1], z - a[2]],
      t = dot(p, d) / long,
      f = clamp((t - from) / span, 0, 1),
      i = Math.min(Math.floor(f * N), N - 1),
      [ax, up, rx, ry] = table[i].map((v, k) => lerp(v, table[i + 1][k], f * N - i));
    return ell(dot(p, w) - ax, dot(p, u) - up, (t - from - f * span) * long, 0, 0, 0, rx, ry, Math.min(rx, ry));
  };
}
const forearm = (side) =>
  limb(ELBOW[side], WRIST, [
    [0, -0.1, 0, 3.45, 3.55],
    [0.12, -0.25, 0.05, 3.8, 3.8],
    [0.27, -0.3, 0.05, 3.95, 3.7],
    [0.5, -0.05, 0.05, 3.5, 3.15],
    [0.72, 0, 0, 2.95, 2.5],
    [0.88, 0, 0, 2.7, 2.05],
    [1, 0, 0, 2.8, 1.95],
    [1.08, 0, 0, 2.8, 1.85],
  ]);
/** One bone of a finger: slimmer in the middle than at its two joints. */
function bone(x, y, z, a, b, ra, rm, rb) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    dz = b[2] - a[2],
    t = clamp(((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1),
    r = (1 - t) * (1 - 2 * t) * ra + 4 * t * (1 - t) * rm + t * (2 * t - 1) * rb;
  return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) - r;
}
const PALM = [
  [9.4, 78.3, 34.8],
  [10.3, 78.5, 34.6],
  [11.1, 78.4, 34.6],
  [11.9, 78.1, 34.8],
];
function hand(x, y, z) {
  let d = ell(x, y, z, 9.4, 77.75, 38.0, 3.6, 1.35, 5.4);
  PALM.forEach(([a, b, c], i) => {
    const [e, f, g] = KNUCKLE[i];
    d = smin(d, cone(x, y, z, a, b, c, e, f, g, 1.35, 1.04 * THICK[i]), 1.1);
    d = smin(d, ball(x, y, z, e, f + 0.42, g - 0.1, 0.86 * THICK[i]), 0.6); // the knuckle, and its sinew
    d = smin(d, cone(x, y, z, a, b + 1.1, c + 1.4, e, f + 0.98, g - 0.8, 0.26, 0.3), 0.55);
  });
  d = smin(d, cone(x, y, z, 12.0, 77.5, 35.6, 12.5, 77.4, 39.4, 1.45, 1.2), 1.4); // the heel of the hand
  d = smin(d, cone(x, y, z, ...THUMB[0], ...THUMB[1], 1.75, 1.18), 2.4);
  const t = smin(
    bone(x, y, z, THUMB[1], THUMB[2], 1.14, 1.0, 1.1),
    bone(x, y, z, THUMB[2], THUMB[3], 1.1, 1.02, 0.8),
    0.3,
  );
  d = smin(d, t, 0.9);
  let f = 1e3;
  FINGERS.forEach(([a, b, c, e], i) => {
    const r = THICK[i];
    let q = bone(x, y, z, a, b, 1.04 * r, 0.93 * r, 0.95 * r);
    q = smin(q, bone(x, y, z, b, c, 0.95 * r, 0.87 * r, 0.86 * r), 0.25);
    q = smin(q, bone(x, y, z, c, e, 0.86 * r, 0.81 * r, 0.67 * r), 0.2);
    f = smin(f, q, 0.16);
  });
  return smin(d, f, 0.8);
}
export const arm = (side) => {
  const E = ELBOW[side],
    [sx, sy, sz, ...way] = SLEEVE[side],
    inside = (deep, x, y, z) => add([sx + x, sy + y, sz + z], mul(way, -deep)),
    upper = inside(5, 0.7, 0.2, -0.2),
    back = inside(1, side > 0 ? 0.5 : 1, 0, 0),
    tip = add(E, [2, -2.45, 0.6]), // rests on the desk
    ulna = add(mix3(E, WRIST, 0.62), [0.9, -1.1, 0.6]),
    fore = forearm(side);
  return (x, y, z) => {
    let d = 1e3;
    if (z < 40) {
      // the back of the upper arm goes straight to the tip of the elbow, and from there the bone goes to the wrist
      const u = smin(cone(x, y, z, ...upper, ...E, 3.2, 3.45), cone(x, y, z, ...back, ...tip, 2.7, 1.9), 1.6);
      d = smin(fore(x, y, z), cone(x, y, z, ...tip, ...ulna, 1.9, 1.2), 2.4);
      d = smin(d, u, 1.2);
      d = smin(d, ball(x, y, z, 12.7, 78.9, 31.9, 0.95), 1.3); // the bone at the wrist
    }
    if (z > 26) d = smin(d, hand(x, y, z), 1.6);
    return smax(d, -((x - sx) * way[0] + (y - sy) * way[1] + (z - sz) * way[2]) - 4, 0.3); // nothing far inside the sleeve
  };
};
/** The nails: small shields that lie on the fingertips. */
function nails(shape) {
  const pos = [],
    nor = [],
    col = [],
    idx = [],
    ROUND = 18,
    RINGS = [0, 0.55, 0.88, 1];
  for (const [a, b, r, up] of [
    ...FINGERS.map((f, i) => [f[2], f[3], THICK[i], [0, 1, 0]]),
    [THUMB[2], THUMB[3], 1.18, [-0.75, 0.66, 0]],
  ]) {
    const d = norm(sub(b, a)),
      u = norm(sub(up, mul(d, dot(up, d)))),
      w = cross(d, u),
      top = (p) => {
        let h = 1.6; // down onto the skin
        for (let k = 0; k < 40; k++) h -= 0.8 * shape(...add(p, mul(u, h)));
        return h;
      },
      first = pos.length / 3;
    RINGS.forEach((e, k) => {
      for (let i = 0; i < (k ? ROUND : 1); i++) {
        const g = (i / ROUND) * 2 * Math.PI,
          round = (v) => Math.sign(v) * Math.abs(v) ** 0.75,
          along = e * round(Math.cos(g)),
          p = add(b, add(mul(d, along * 0.6 * r - 0.14), mul(w, e * round(Math.sin(g)) * 0.52 * r))),
          flat = add(p, mul(d, -Math.max(0, along) * 0.6 * r)),
          h = lerp(top(p), top(flat), 0.55) + (e === 1 ? 0.005 : 0.04),
          q = add(flat, mul(u, top(flat))),
          n = norm(
            [0, 1, 2].map(
              (j) => shape(...q.map((v, m) => v + (m === j) * 0.05)) - shape(...q.map((v, m) => v - (m === j) * 0.05)),
            ),
          );
        pos.push(...add(p, mul(u, h)));
        nor.push(...norm(sub(n, mul(d, 0.5 * dot(n, d)))));
        col.push(
          ...mix3(
            mix3([0.95, 0.68, 0.52], [0.98, 0.83, 0.7], smooth(0.6, 0.9, along)),
            [0.82, 0.49, 0.34],
            e === 1 ? 0.7 : 0,
          ),
        );
        if (!k) continue;
        const next = (i + 1) % ROUND,
          at = (ring, j) => first + (ring ? 1 + (ring - 1) * ROUND + j : 0);
        idx.push(at(k, i), at(k, next), at(k - 1, i));
        if (k > 1) idx.push(at(k, next), at(k - 1, next), at(k - 1, i));
      }
    });
  }
  return {
    pos: new Float32Array(pos),
    nor: new Float32Array(nor),
    col: new Float32Array(col),
    idx: new Uint32Array(idx),
  };
}
// Skin: redder and darker where little light gets in, and a little redder at the joints.
const flesh = (shape) => (p, n) => {
  let open = 0;
  for (const [s, w] of [
    [0.5, 0.35],
    [1.3, 0.35],
    [2.8, 0.3],
  ])
    open += w * clamp(shape(p[0] + n[0] * s, p[1] + n[1] * s, p[2] + n[2] * s) / s, 0, 1);
  open = Math.min(open, 1 - 0.55 * smooth(3.5, 0, p[1] - DESK) * smooth(0.2, -0.7, n[1]));
  let c = mix3([0.62, 0.35, 0.22], P.skin, smooth(0.15, 0.95, open)),
    red = 0;
  for (const f of FINGERS)
    for (const [k, s, w] of [
      [0, 1.1, 0.5],
      [1, 0.75, 0.6],
      [2, 0.6, 0.45],
      [3, 0.8, 0.5],
    ])
      red += w * Math.exp(-(len(sub(p, add(f[k], [0, 0.9, 0]))) ** 2) / s ** 2);
  c = mix3(c, [0.8, 0.44, 0.29], Math.min(red, 1) * 0.42);
  return c;
};

export async function body(quick) {
  const tee = await simplify(
    sculpt(plain, [-32, 48, -19], [32, 112, 12], quick ? 1.1 : 0.75, cloth),
    quick ? 6000 : 9500,
    0.004,
    0.5,
  );
  const arms = {};
  for (const side of [1, -1]) {
    const shape = arm(side);
    arms[side] = join([
      await simplify(
        sculpt(shape, [0, 73, -7], [34, 92, 54], quick ? 0.4 : 0.19, flesh(shape)),
        quick ? 6000 : 9000,
        0.004,
        0.5,
        0.7,
      ),
      nails(shape),
    ]);
  }
  // collar: a ribbed band laid exactly over the edge of the hole, a little lower in front
  const ring = edge().map((p, i) => {
    const g = (i / 56) * 2 * Math.PI,
      f = g > Math.PI ? g - 2 * Math.PI : g;
    return [p[0] * 1.02, p[1] + 0.25 - 0.9 * Math.exp(-(f * f) / 0.05), p[2] + 0.05 * Math.cos(g)];
  });
  const collar = tube(
    ring,
    () => [0.85, 1.25],
    10,
    () => mul(TEE, 0.84),
    { closed: true, up: (t, p) => norm([p[0] * 0.05, 1, (p[2] + 3.9) * 0.05]) },
  );
  const hem = (side) => {
    const u = norm(cross(sleeveDir, [0, 0, 1])),
      v = cross(sleeveDir, u),
      R0 = 6.4;
    return tube(
      Array.from({ length: 34 }, (_, i) => {
        const g = (i / 34) * 2 * Math.PI,
          p = add(add(sleeveEnd, mul(sleeveDir, -0.7)), add(mul(u, Math.cos(g) * R0), mul(v, Math.sin(g) * R0)));
        return [p[0] * side, p[1], p[2]];
      }),
      () => [0.62, 1.15],
      8,
      () => mul(TEE, 0.9),
      { closed: true, up: () => [sleeveDir[0] * side, sleeveDir[1], sleeveDir[2]] },
    );
  };
  return {
    tee: { mat: 'cloth', mesh: part(tee, false) },
    hems: { mat: 'cloth', mesh: join([collar, hem(1), hem(-1)]) },
    chest: { mat: 'skin', mesh: part(tee, true) },
    armL: { mat: 'skin', mesh: arms[1] },
    armR: { mat: 'skin', mesh: mirror(arms[-1]) },
  };
}
