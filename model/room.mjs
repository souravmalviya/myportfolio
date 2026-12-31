// The room: a painted wall, a white desk, a laptop, a monitor, a lamp, a plant, a glass of chai.
import {
  join,
  move,
  grid,
  tube,
  curve,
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
  spin,
  normals,
} from './core.mjs';
export const C = {
  wall: hex('#f0a72c'),
  desk: hex('#f3efe6'),
  dark: hex('#2c2d33'),
  grey: hex('#7b7f87'),
  leg: hex('#d8d2c5'),
};
const D = Math.PI / 180;
// a box with rounded edges, cut fine enough to hold soft shadows
export function slab([x, y, z], [w, h, d], r, colour, step = 6) {
  const list = [],
    face = (o, a, b, n, la, lb) => {
      const na = Math.max(3, Math.round(la / step) + 2),
        nb = Math.max(3, Math.round(lb / step) + 2),
        at = (t, L, n) => {
          const i = Math.round(t * n);
          return i === 0 ? 0 : i === n ? L : r + ((L - 2 * r) * (i - 1)) / (n - 2);
        };
      list.push(
        grid(
          na,
          nb,
          (u, v) => {
            const s = at(u, la, na) - la / 2,
              t = at(v, lb, nb) - lb / 2;
            const p = add(o, add(mul(a, s), mul(b, t)));
            return p;
          },
          () => colour,
        ),
      );
    };
  const c = [x, y + h / 2, z];
  face(add(c, [0, h / 2, 0]), [1, 0, 0], [0, 0, -1], 0, w, d);
  face(add(c, [0, -h / 2, 0]), [1, 0, 0], [0, 0, 1], 0, w, d);
  face(add(c, [0, 0, d / 2]), [1, 0, 0], [0, 1, 0], 0, w, h);
  face(add(c, [0, 0, -d / 2]), [-1, 0, 0], [0, 1, 0], 0, w, h);
  face(add(c, [w / 2, 0, 0]), [0, 0, -1], [0, 1, 0], 0, d, h);
  face(add(c, [-w / 2, 0, 0]), [0, 0, 1], [0, 1, 0], 0, d, h);
  const m = join(list),
    H = [w / 2, h / 2, d / 2]; // pull the outer ring in, so that edges are round
  for (let i = 0; i < m.pos.length; i += 3) {
    const p = [m.pos[i] - c[0], m.pos[i + 1] - c[1], m.pos[i + 2] - c[2]],
      q = p.map((v, k) => clamp(v, -(H[k] - r), H[k] - r)),
      e = sub(p, q),
      l = Math.hypot(...e);
    if (l > 1e-6) {
      const n = mul(e, 1 / l),
        k = p.filter((v, a) => Math.abs(Math.abs(v) - H[a]) < 1e-3).length;
      const t = k > 1 ? add(q, mul(n, r)) : p,
        nn = k > 1 ? n : [m.nor[i], m.nor[i + 1], m.nor[i + 2]];
      for (let a = 0; a < 3; a++) {
        m.pos[i + a] = t[a] + c[a];
        m.nor[i + a] = nn[a];
      }
    }
  }
  return m;
}
const outward = (m, at) => {
  let s = 0;
  for (let i = 0; i < m.pos.length; i += 3) s += (m.pos[i] - at[0]) * m.nor[i] + (m.pos[i + 2] - at[2]) * m.nor[i + 2];
  if (s < 0) {
    for (let i = 0; i < m.nor.length; i++) m.nor[i] *= -1;
    for (let i = 0; i < m.idx.length; i += 3) {
      const t = m.idx[i];
      m.idx[i] = m.idx[i + 1];
      m.idx[i + 1] = t;
    }
  }
  return m;
};
export const lathe = (at, prof, n, colour) => {
  const p = curve(
    prof.map((q) => [q[0], q[1], 0]),
    prof.length * 3,
  );
  return outward(
    move(
      grid(
        n,
        p.length - 1,
        (u, v) => {
          const q = p[Math.round(v * (p.length - 1))],
            a = u * 2 * Math.PI;
          return [Math.cos(a) * q[0], q[1], Math.sin(a) * q[0]];
        },
        (u, v) => (typeof colour === 'function' ? colour(v) : colour),
      ),
      (q) => add(q, at),
    ),
    at,
  );
};
const tilt = (m, at, ax, a) =>
  move(
    m,
    (p) => add(spin(sub(p, at), ax, a), at),
    (n) => spin(n, ax, a),
  );

const cap = (x, y, z, w, h, d, c) => {
  const X = w / 2,
    Z = d / 2,
    i = 0.14,
    q = (a, b, e, f) =>
      grid(
        1,
        1,
        (u, v) => add(a, add(mul(sub(b, a), u), mul(sub(f, a), v))),
        () => c,
      ),
    T = [
      [-X + i, h, Z - i],
      [X - i, h, Z - i],
      [X - i, h, -Z + i],
      [-X + i, h, -Z + i],
    ],
    B = [
      [-X, 0, Z],
      [X, 0, Z],
      [X, 0, -Z],
      [-X, 0, -Z],
    ],
    side = (k) => q(B[k], B[(k + 1) % 4], 0, T[k]);
  return move(join([q(T[0], T[1], 0, T[3]), side(0), side(1), side(2), side(3)]), (p) => add(p, [x, y, z]));
}; // one key
export function laptop() {
  // base, keys, lid; the hinge is at the back
  const base = slab([0, 74, 45], [32, 1.6, 22.5], 0.6, C.dark, 7),
    keys = [],
    key = hex('#43454f');
  const rows = [
    [14, 0],
    [14, 0.4],
    [13, 0.9],
    [12, 1.4],
  ];
  rows.forEach(([n, off], r) => {
    for (let i = 0; i < n; i++)
      keys.push(cap(-14 + off + (i + 0.5) * ((28 - off * 1.2) / n), 75.6, 52.2 - r * 2.25, 1.66, 0.36, 1.86, key));
  });
  keys.push(cap(0, 75.6, 43.2, 11, 0.36, 1.8, key), cap(0, 75.6, 38.2, 9.5, 0.06, 5.4, hex('#383a42')));
  const A = 22 * D,
    hinge = [0, 75.6, 56.6],
    lid = tilt(slab(hinge, [32, 20.6, 0.9], 0.4, C.dark, 7), hinge, [1, 0, 0], A),
    q = (u, v) => add(spin([(0.5 - u) * 30, 1.3 + v * 18.4, -0.47], [1, 0, 0], A), hinge);
  return { base: join([base, lid]), keys: join(keys), quad: [q(0, 0), q(1, 0), q(1, 1), q(0, 1)] }; // the corners as the figure sees them, from the lower left
}
export function monitor(at, yaw) {
  // faces the figure
  const turn = (m) =>
      move(
        m,
        (p) => add(spin(p, [0, 1, 0], yaw), at),
        (n) => spin(n, [0, 1, 0], yaw),
      ),
    back = slab([0, 12, 0], [70, 40.5, 2.2], 0.7, C.dark, 7),
    neck = slab([0, 1, 2.6], [5, 18, 1.6], 0.5, C.grey, 8),
    foot = slab([0, 0, 1.5], [24, 1.1, 17], 0.5, C.grey, 8),
    q = (u, v) => add(spin([(0.5 - u) * 67.8, 13.2 + v * 38.1, -1.14], [0, 1, 0], yaw), at);
  return { case: turn(join([back, neck, foot])), quad: [q(0, 0), q(1, 0), q(1, 1), q(0, 1)] };
}
export function lamp([x, y, z]) {
  const red = hex('#a83246');
  const foot = lathe(
      [x, y, z],
      [
        [0.1, 0],
        [7, 0],
        [7.4, 0.5],
        [7, 1.2],
        [1.2, 1.5],
        [0.9, 2.2],
      ],
      24,
      red,
    ),
    j1 = [x, y + 2, z],
    j2 = [x + 8, y + 25, z - 3],
    j3 = [x - 9, y + 43, z + 3],
    arm = tube(
      [j1, mix(j1, j2, 0.5), j2],
      () => 0.62,
      8,
      () => C.leg,
    ),
    arm2 = tube(
      [j2, mix(j2, j3, 0.5), j3],
      () => 0.62,
      8,
      () => C.leg,
    );
  const dir = norm([-0.68, -0.68, -0.06]),
    side = norm(cross(dir, [0, 0, 1])),
    up = cross(side, dir),
    prof = [
      [1.6, -1],
      [2.2, 1.2],
      [3.1, 3.6],
      [6.2, 8.2],
      [8.4, 12.4],
      [8.2, 12.4],
      [6.0, 8.0],
      [2.9, 3.6],
      [0.1, 3.0],
    ],
    shade = grid(
      28,
      prof.length - 1,
      (u, v) => {
        const [r, t] = prof[Math.round(v * (prof.length - 1))],
          a = u * 2 * Math.PI;
        return add(j3, add(mul(dir, t), add(mul(side, Math.cos(a) * r), mul(up, Math.sin(a) * r))));
      },
      (u, v) => (v > 0.6 ? hex('#fff3d8') : red),
    );
  outward(shade, add(j3, mul(dir, 6)));
  const c = add(j3, mul(dir, 7)),
    bulb = grid(
      14,
      9,
      (u, v) => {
        const a = u * 2 * Math.PI,
          e = v * Math.PI;
        return add(c, [Math.sin(e) * Math.cos(a) * 2.7, Math.cos(e) * 2.7, -Math.sin(e) * Math.sin(a) * 2.7]);
      },
      () => [1, 0.93, 0.78],
    );
  return { body: join([foot, arm, arm2, shade]), bulb, light: c, dir };
}
const mix = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
export function plant([x, y, z], k = 1) {
  const R = rng(4),
    pot = lathe(
      [x, y, z],
      [
        [0.1, 0],
        [5.4 * k, 0],
        [6.6 * k, 4 * k],
        [7.4 * k, 11 * k],
        [7.0 * k, 11.4 * k],
        [6.4 * k, 10.4 * k],
        [0.1, 10.2 * k],
      ],
      24,
      (v) => (v > 0.8 ? hex('#4a3527') : hex('#e9e2d4')),
    ),
    leaves = [];
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4,
      r = (0.6 + 2.6 * R()) * k,
      h = (17 + 17 * R()) * k,
      lean = 0.1 + 0.22 * R(),
      w = (1.9 + 0.8 * R()) * k,
      o = [x + Math.cos(a) * r, y + 9.5 * k, z + Math.sin(a) * r],
      tw = R() * 3;
    const pts = [0, 0.33, 0.66, 1].map((t) =>
      add(o, [Math.cos(a) * h * lean * t * t + Math.sin(tw + t * 2) * 0.6, h * t, Math.sin(a) * h * lean * t * t]),
    );
    leaves.push(
      tube(
        curve(pts, 10),
        (t) => {
          const s = Math.sin(Math.PI * Math.pow(0.12 + t * 0.88, 0.62));
          return [w * Math.max(0.03, s), 0.28];
        },
        6,
        (t, p, n) => {
          const b = Math.sin(t * 34 + Math.sin(t * 9) * 2) > 0.3 ? 1.35 : 0.9;
          return mul(hex('#3f7a52'), b);
        },
        { up: () => [Math.cos(a + 0.8), 0.1, Math.sin(a + 0.8)] },
      ),
    );
  }
  return join([pot, ...leaves]);
}
export function chai([x, y, z]) {
  return {
    tea: lathe(
      [x, y, z],
      [
        [0.02, 0.5],
        [2.35, 0.5],
        [2.75, 6.2],
        [0.02, 6.2],
      ],
      20,
      (v) => (v > 0.85 ? hex('#c98a55') : hex('#b06f3c')),
    ),
    glass: lathe(
      [x, y, z],
      [
        [0.1, 0],
        [2.5, 0],
        [2.7, 1],
        [3.15, 8.4],
        [2.95, 8.4],
        [2.55, 0.6],
      ],
      20,
      [1, 1, 1],
    ),
  };
}

const disc = ([x, y, z], r, n, colour, turn) =>
  move(
    grid(
      n,
      3,
      (u, v) => {
        const a = u * 2 * Math.PI;
        return [Math.cos(a) * r * v, Math.sin(a) * r * v, 0];
      },
      () => colour,
    ),
    (p) => add(turn ? turn(p) : p, [x, y, z]),
    (n) => (turn ? turn(n) : n),
  );
const turned = (l) => {
  const m = join(l);
  for (let i = 0; i < m.idx.length; i += 3) [m.idx[i], m.idx[i + 1]] = [m.idx[i + 1], m.idx[i]];
  return { ...m, nor: m.nor.map((v) => -v) };
};
export function room(quick) {
  const W = quick ? [45, 25] : [65, 38],
    plane = (nu, nv, f, c) => grid(nu, nv, f, () => c),
    wall = plane(
      W[0],
      W[1],
      (u, v) => [u < 0.8 ? lerp(-150, 230, u / 0.8) : lerp(230, 460, (u - 0.8) / 0.2), v * 340, -72],
      C.wall,
    ),
    left = join([
      plane(28, 25, (u, v) => [-150, v * 340, lerp(150, -72, u)], C.wall),
      plane(14, 14, (u, v) => [-150, v * 340, lerp(-72, -330, u)], C.wall),
    ]),
    front = plane(24, 14, (u, v) => [lerp(230, -150, u), v * 340, 150], C.wall),
    floor = plane(24, 20, (u, v) => [lerp(-150, 460, u), 0, lerp(260, -140, v)], hex('#b98a5a'));
  const L = laptop(),
    M = monitor([-80, 74, 37], -68 * D),
    lp = lamp([59, 74, 24]),
    ch = chai([31, 74, 57]);
  const top = slab([0, 71, 50], [196, 3, 70], 0.9, C.desk, quick ? 7 : 4),
    legs = [
      [-92, 82],
      [92, 82],
      [-92, 20],
      [92, 20],
    ].map(([x, z]) => slab([x, 0, z], [4, 71, 4], 0.5, C.leg, 24));
  const chair = join([
    slab([0, 43, -4], [44, 6, 42], 2.4, hex('#3a373c'), 10),
    slab([0, 8, -4], [5, 36, 5], 1, C.grey, 18),
  ]);
  const yaw = (m, at, a) =>
    move(
      m,
      (p) => add(spin(sub(p, at), [0, 1, 0], a), at),
      (n) => spin(n, [0, 1, 0], a),
    );
  const book = yaw(
      join([
        slab([-31, 74, 40], [17, 1.5, 23], 0.4, hex('#1f6f66'), 6),
        slab([-31, 74.25, 40.1], [16.4, 1.1, 22.4], 0.2, hex('#f6eedd'), 9),
      ]),
      [-31, 74, 40],
      0.22,
    ),
    pen = tube(
      [
        [-42.5, 74.5, 32],
        [-40.5, 74.5, 39],
        [-38.5, 74.5, 46],
      ],
      () => 0.45,
      8,
      (t) => (t > 0.8 ? hex('#d8d2c5') : hex('#1f2024')),
    ),
    phone = yaw(slab([26, 74, 34], [7.4, 0.85, 15.4], 0.4, hex('#1d1e23'), 6), [26, 74, 34], -0.18),
    coaster = lathe(
      [31, 74, 57],
      [
        [0.1, 0],
        [4.6, 0],
        [4.6, 0.5],
        [0.1, 0.5],
      ],
      26,
      hex('#1f6f66'),
    );
  const to = (p) => [p[2], p[1], -p[0]],
    dial = [-148.2, 160, 40],
    bar = (a, from, till, w, lift, c) =>
      move(
        grid(
          1,
          1,
          (u, v) => {
            const r = lerp(from, till, v),
              t = (u - 0.5) * w;
            return to([Math.cos(a) * r - Math.sin(a) * t, Math.sin(a) * r + Math.cos(a) * t, 0]);
          },
          () => c,
        ),
        (p) => add(p, add(dial, [lift, 0, 0])),
      );
  const marks = Array.from({ length: 12 }, (_, i) =>
      bar((i / 6) * Math.PI, i % 3 ? 8.9 : 8.1, 10, i % 3 ? 0.4 : 0.85, 0.12, hex('#5c1a2d')),
    ),
    clock = turned([
      disc(add(dial, [-0.4, 0, 0]), 12.4, 40, hex('#5c1a2d'), to),
      disc(dial, 11.2, 40, hex('#fbf4e6'), to),
      ...marks,
    ]);
  const hand = (from, till, w, lift, c) => ({
      mat: 'plain',
      turns: true,
      pivot: dial,
      mesh: turned([bar(Math.PI / 2, from, till, w, lift, c)]),
    }),
    hands = {
      hour: hand(-1.6, 5.6, 1.05, 0.3, hex('#2a1018')),
      minute: hand(-2, 8.3, 0.7, 0.42, hex('#2a1018')),
      second: hand(-2.6, 9, 0.28, 0.54, hex('#c9302f')),
    };
  const parts = {
    wall: { mat: 'wall', mesh: wall },
    walls: { mat: 'plain', mesh: join([left, front]) },
    floor: { mat: 'matte', mesh: floor },
    desk: { mat: 'matte', mesh: join([top, ...legs]) },
    chair: { mat: 'matte', mesh: chair },
    laptop: { mat: 'plastic', mesh: join([L.base, L.keys]) },
    monitor: { mat: 'plastic', mesh: M.case },
    lamp: { mat: 'plastic', mesh: lp.body },
    bulb: { mat: 'glow', mesh: lp.bulb },
    plant: {
      mat: 'matte',
      mesh: join([plant([-112, 44, -44], 1.5), slab([-112, 0, -44], [26, 44, 26], 1, hex('#8a5a35'), 12)]),
    },
    tea: { mat: 'plastic', mesh: ch.tea },
    glass: { mat: 'clear', mesh: ch.glass },
    things: { mat: 'matte', mesh: join([book, pen, phone, coaster]) },
    clock: { mat: 'matte', mesh: clock },
    ...hands,
  };
  return { parts, laptop: L.quad, monitor: M.quad, lamp: { at: lp.light, dir: lp.dir } };
}
