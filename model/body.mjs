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
  const arm = cone(x, y, z, 17, 97, -5.5, 24.2, 82.5, 3.4, 6.9, 6.3);
  d = smin(d, arm, 4.6);
  // folds: from the armpit, across the belly, round the sleeve
  const r = Math.hypot(x - 15.5, y - 87, z - 2),
    a = Math.atan2(y - 87, x - 15.5);
  d += 0.4 * Math.exp(-(((r - 8.5) / 4.6) ** 2)) * smooth(3, 8, r) * Math.sin(a * 6 + r * 0.24) * smooth(-9, -2, z);
  d += 0.5 * smooth(82, 68, y) * Math.sin(y * 0.62 + 1.3 * Math.sin(X * 0.16 + 0.6) + z * 0.12) * 0.7;
  d += 0.22 * Math.sin((x * 0.55 - y * 0.9) * 0.62) * smooth(19, 22, x);
  // open ends: sleeve, neck, hem
  const s = dot(sub([x, y, z], sleeveEnd), sleeveDir),
    ax = sub(sub([x, y, z], sleeveEnd), mul(sleeveDir, s));
  if (x > 14) d = smax(d, s, 0.7);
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

// Fingers: knuckle, two joints, tip. All four curl down onto the keys.
export const KNUCKLE = [
    [5.5, 78.7, 43.2],
    [7.8, 79.0, 43.9],
    [10.1, 78.8, 43.4],
    [12.2, 78.2, 41.9],
  ],
  LONG = [0.96, 1.05, 0.98, 0.8];
const thumb = [
  [5.4, 77.6, 37.4],
  [3.6, 77.5, 41.2],
  [2.7, 76.9, 44.0],
];
export function arm(X, y, z) {
  // the figure's left arm; the other is its mirror image
  let d = cone(X, y, z, 18, 95, -5, 25, 79, 8.6, 4.7, 4.15);
  d = smin(d, cone(X, y, z, 25, 79, 8.6, 11.2, 78.1, 34, 4.4, 2.75), 2.2);
  d = smin(d, ell(X, y, z, 21.6, 78.7, 14.5, 4.4, 4.1, 6.5), 3);
  let h = ell(X, y, z, 8.9, 77.9, 39.4, 4.5, 1.75, 5.6);
  h = smin(h, cone(X, y, z, 11, 78, 33.5, 9.2, 78, 38, 2.6, 2.2), 2);
  d = smin(d, h, 2);
  let f = 1e3;
  KNUCKLE.forEach(([kx, ky, kz], i) => {
    const L = LONG[i],
      a = [kx, ky, kz],
      b = [kx * 0.985, ky + 0.35, kz + 3.7 * L],
      c = [kx * 0.975, ky - 0.95, kz + 5.9 * L],
      e = [kx * 0.97, 76.55, kz + 6.9 * L];
    let q = cone(X, y, z, ...a, ...b, 1.06, 0.93);
    q = smin(q, cone(X, y, z, ...b, ...c, 0.93, 0.82), 0.25);
    q = smin(q, cone(X, y, z, ...c, ...e, 0.82, 0.68), 0.25);
    f = smin(f, q, 0.12);
  });
  d = smin(d, f, 1.0);
  let t = cone(X, y, z, ...thumb[0], ...thumb[1], 1.5, 1.02);
  t = smin(t, cone(X, y, z, ...thumb[1], ...thumb[2], 1.0, 0.82), 0.3);
  d = smin(d, t, 1.1);
  return smax(d, -dot(sub([X, y, z], sleeveEnd), sleeveDir) - 1.6, 0.3); // nothing inside the sleeve
}
const flesh = (p) => {
  let k = 1;
  for (const [x, y, z] of KNUCKLE)
    k -= 0.12 * Math.exp(-((p[0] - x) ** 2 + (p[1] - y - 0.9) ** 2 + (p[2] - z) ** 2) / 1.1);
  return [P.skin[0] * k, P.skin[1] * k * 0.98, P.skin[2] * k * 0.97];
};

export async function body(quick) {
  const tee = await simplify(
    sculpt(plain, [-32, 48, -19], [32, 112, 12], quick ? 1.1 : 0.75, cloth),
    quick ? 6000 : 9500,
    0.004,
    0.5,
  );
  const a = await simplify(
    sculpt(arm, [0, 73, -11], [31, 101, 53], quick ? 0.62 : 0.42, flesh),
    quick ? 5000 : 7600,
    0.004,
    0.5,
  );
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
    armL: { mat: 'skin', mesh: a },
    armR: { mat: 'skin', mesh: mirror(a) },
  };
}
