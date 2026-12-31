// The figure's parts for room.bin: the head's shape with what each view sees of it, the glasses, and the body bent to fit 2.png
import sharp from 'sharp';
import {
  clamp,
  lerp,
  smooth,
  norm,
  sub,
  add,
  mul,
  dot,
  cross,
  mirror,
  join,
  hex,
  sculpt,
  simplify,
  smax,
} from './core.mjs';
import { face, hair, ear, neck, bend, toRoom, toSheet, home, ray, EYE, FIT } from './shape.mjs';
import { raster } from './raster.mjs';
import { hull, n, P, R, idx, nor, seen, VIEWS, TW, TH, off, fig, strip } from './views.mjs';
const f0 = norm(sub([0, 107, 0], EYE)),
  get = (A, i) => [A[i * 3], A[i * 3 + 1], A[i * 3 + 2]],
  C = [0, 160, 10],
  toDir = (d) => norm(sub(toRoom(add(C, d)), toRoom(C)));
const at = (px, py, t) => {
  const r = ray(px, py);
  return add(EYE, mul(r, t / dot(r, f0)));
}; // the place that is t in front of the first camera, seen at a pixel
export const normals = (pos, tri, like) => {
  const o = new Float32Array(pos.length);
  for (let t = 0; t < tri.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => get(pos, tri[t + k])),
      g = cross(sub(b, a), sub(c, a));
    for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) o[tri[t + k] * 3 + j] += g[j];
  }
  let s = 0;
  for (let i = 0; i < o.length; i += 3) {
    const g = norm([o[i], o[i + 1], o[i + 2]]);
    o.set(g, i);
    if (like) s += g[0] * like[i] + g[1] * like[i + 1] + g[2] * like[i + 2];
  }
  if (s < 0) for (let i = 0; i < o.length; i++) o[i] = -o[i];
  return o;
};
// ---- head: turned over when Y goes from down to up, so the corners change places
const tri = Uint32Array.from(idx);
for (let i = 0; i < tri.length; i += 3) [tri[i + 1], tri[i + 2]] = [tri[i + 2], tri[i + 1]];
const roomN = new Float32Array(n * 3);
for (let i = 0; i < n; i++) roomN.set(toDir(get(nor, i)), i * 3);
const col = new Float32Array(n * 3);
for (let i = 0; i < n; i++) {
  const [X, Y, Z] = get(hull.pos, i),
    dn = neck(X, Y, Z),
    dh = Math.min(face(X, Y, Z), hair(X, Y, Z), ear(X, Y, Z)),
    own = 1 - smooth(262, 352, Y);
  col[i * 3] = lerp(own, 1, smooth(-7, 7, dn - dh));
  col[i * 3 + 1] =
    hair(X, Y, Z) < 14 && face(X, Y, Z) > 4 && ear(X, Y, Z) > 5 && Y < 196 && !(Z > 24 && Y > 80) ? 1 : 0;
}
const sees = new Float32Array(n * 6);
seen.forEach((s, k) => {
  for (let i = 0; i < n; i++) sees[i * 6 + k] = s[i];
});
for (let i = 0; i < n; i++) {
  const [x, y] = home(get(R, i));
  if ((x > 1201 && x < 1240 && y > 264 && y < 306) || (x > 975 && x < 1006 && y > 258 && y < 292)) sees[i * 6] *= 0.05;
} // behind the hinges the picture had to be made up
for (let i = 0; i < n; i++) {
  const [X, Y, Z] = get(P, i);
  if (ear(X, Y, Z) > 2.2 || ear(X, Y, Z) > face(X, Y, Z) || (Math.abs(X) < 92 && Y < 226)) continue;
  col[i * 3 + 2] = 1;
} // the shader leaves out the hair behind it
for (let i = 0; i < n; i++)
  if (col[i * 3 + 1]) {
    // curls grow only where the views show hair
    const p = get(P, i),
      d = get(nor, i);
    let best = 0,
      c = null;
    VIEWS.forEach((v, k) => {
      const w = seen[k][i] * Math.max(0, dot(d, v.dir)) * (k ? 1 : 1.3);
      if (w <= best) return;
      best = w;
      const [x, y] = v.at(p);
      if (!k) {
        const j = (clamp(Math.round(y - 48.5), 0, 815) * 840 + clamp(Math.round(x - 660.5), 0, 839)) * 4;
        c = fig[j + 3] > 200 ? [fig[j], fig[j + 1], fig[j + 2]] : [0, 0, 0];
      } else {
        const j =
          (clamp(Math.round(y), 0, TH - 1) * TW * 5 + (k - 1) * TW + clamp(Math.round(x - off[v.name]), 0, TW - 1)) * 3;
        c = [strip[j], strip[j + 1], strip[j + 2]];
      }
    });
    if (c && Math.max(...c) > 88) col[i * 3 + 1] = 0;
  }
{
  // a place that none of the views sees borrows from the nearest one that is seen
  const all = (i) => {
      let s = 0;
      for (let k = 0; k < 6; k++) s += sees[i * 6 + k];
      return s;
    },
    good = [],
    bad = [];
  for (let i = 0; i < n; i++) (all(i) > 0.5 ? good : all(i) < 0.16 ? bad : []).push(i);
  for (const i of bad) {
    const p = get(R, i);
    let best = 9,
      from = -1;
    for (const j of good) {
      const d = (R[j * 3] - p[0]) ** 2 + (R[j * 3 + 1] - p[1]) ** 2 + (R[j * 3 + 2] - p[2]) ** 2;
      if (d < best) {
        best = d;
        from = j;
      }
    }
    if (from >= 0) for (let k = 0; k < 6; k++) sees[i * 6 + k] = sees[from * 6 + k] * 0.6;
  }
}
export const head = { mat: 'figure', mesh: { pos: R, nor: roomN, col, idx: tri, seen: sees } };
// ---- glasses: four thin layers behind one another, on the lines of sight of the first camera
const Zg = (X) => 138 - 28 * (Math.abs(X) / 86) ** 2.2,
  onGlass = (px, py) => {
    let t = 192;
    for (let k = 0; k < 30; k++) {
      const q = toSheet(at(px, py, t));
      t += (q[2] - Zg(q[0])) * FIT[5];
    }
    return t;
  };
const { data: gd } = await sharp('out/glass.png').ensureAlpha().raw().toBuffer({ resolveWithObject: true }),
  gp = [],
  gn = [],
  gc = [],
  gi = [],
  STEP = 5,
  map = new Map();
for (let layer = 6; layer >= 0; layer--)
  for (let y = 251; y < 363; y += STEP)
    for (let x = 965; x < 1245; x += STEP) {
      let any = false;
      for (let b = -1; b <= STEP && !any; b++)
        for (let a = -1; a <= STEP; a++) {
          const X = x + a - 965,
            Y = y + b - 251;
          if (X >= 0 && Y >= 0 && X < 280 && Y < 112 && gd[(Y * 280 + X) * 4 + 3] > 3) {
            any = true;
            break;
          }
        }
      if (!any) continue;
      const q = [
        [0, 0],
        [0, 1],
        [1, 1],
        [1, 0],
      ].map(([a, b]) => {
        const X = x + a * STEP,
          Y = y + b * STEP,
          k = [layer, X, Y].join();
        if (!map.has(k)) {
          const t = onGlass(X, Y) + layer * 0.062,
            p = at(X, Y, t),
            s = toSheet(p);
          map.set(k, gp.length / 3);
          gp.push(...p);
          gn.push(...toDir(norm([((28 * 2.2) / 86) * (Math.abs(s[0]) / 86) ** 1.2 * Math.sign(s[0]), 0, 1])));
          gc.push(1, 1 - layer * 0.1, 0);
        }
        return map.get(k);
      });
      gi.push(q[0], q[1], q[2], q[0], q[2], q[3]);
    }
export const rims = {
  mat: 'rims',
  mesh: { pos: new Float32Array(gp), nor: new Float32Array(gn), col: new Float32Array(gc), idx: new Uint32Array(gi) },
};
const temple = (side, hx, hy) => {
  const s0 = toSheet(at(hx, hy, onGlass(hx, hy) + 0.35)),
    path = [
      s0,
      ...[
        [85, 172, 70],
        [88, 171.5, 34],
        [90, 171.5, 6],
        [90, 178, -12],
      ].map(([x, y, z]) => bend([x * side, y, z])),
    ],
    pos = [],
    no = [],
    co = [],
    ix = [];
  path.forEach((p, k) => {
    const tall = [6, 5, 4.4, 3.6, 2.4][k],
      thin = 1.9;
    for (const [a, b] of [
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1],
    ]) {
      pos.push(...toRoom([p[0] + a * thin * side, p[1] + b * tall, p[2]]));
      no.push(...toDir(norm([a * side, b * 0.6, 0])));
      co.push(1, 0, 0);
    }
    if (k)
      for (let j = 0; j < 4; j++) {
        const a = (k - 1) * 4 + j,
          b = (k - 1) * 4 + ((j + 1) % 4);
        ix.push(...(side > 0 ? [a, b, b + 4, a, b + 4, a + 4] : [a, b + 4, b, a, a + 4, b + 4]));
      }
  });
  return { pos: new Float32Array(pos), nor: new Float32Array(no), col: new Float32Array(co), idx: new Uint32Array(ix) };
};
export const temples = { mat: 'temples', mesh: join([temple(-1, 1002, 275), temple(1, 1222, 294)]) };
// ---- body: a soft sheet of rubber over the first camera's picture; its outline goes to that of 2.png, the hands stay
const pairs = [
  [985, 400, 990, 437],
  [930, 396, 940, 458],
  [860, 397, 895, 475],
  [830, 412, 856, 484],
  [805, 440, 826, 496],
  [780, 480, 804, 516],
  [765, 520, 782, 543],
  [740, 565, 756, 581],
  [715, 620, 729, 633],
  [706, 655, 702, 688],
  [694, 662, 678, 718],
  [700, 735, 701, 736],
  [698, 765, 689, 775],
  [705, 795, 679, 814],
  [737, 822, 684, 846],
  [780, 853, 760, 860],
  [815, 740, 815, 752],
  [1209, 400, 1194, 437],
  [1264, 396, 1254, 458],
  [1334, 397, 1300, 472],
  [1364, 412, 1339, 484],
  [1389, 440, 1374, 496],
  [1414, 480, 1396, 517],
  [1429, 520, 1412, 549],
  [1454, 565, 1432, 591],
  [1479, 620, 1451, 637],
  [1488, 655, 1470, 692],
  [1500, 662, 1485, 720],
  [1494, 735, 1474, 742],
  [1496, 765, 1482, 780],
  [1489, 795, 1488, 814],
  [1457, 822, 1485, 846],
  [1414, 853, 1420, 860],
  [1379, 740, 1379, 752],
  ...[
    [1097, 480],
    [1097, 522],
    [1097, 640],
    [960, 640],
    [1234, 640],
    [1097, 760],
    [900, 860],
    [1000, 860],
    [1194, 860],
    [1294, 860],
    [950, 960],
    [1244, 960],
    [1097, 960],
    [870, 960],
    [1324, 960],
  ].map(([x, y]) => [x, y, x, y]),
];
const U = (r2) => (r2 < 1e-9 ? 0 : r2 * Math.log(r2));
const sheetOf = (pairs, give) => {
  const K = pairs.length,
    M = Array.from({ length: K + 3 }, () => new Float64Array(K + 5));
  for (let i = 0; i < K; i++) {
    const [x, y, a, b] = pairs[i].map((v) => v / 100);
    for (let j = 0; j < K; j++)
      M[i][j] = U((x - pairs[j][0] / 100) ** 2 + (y - pairs[j][1] / 100) ** 2) + (i === j ? give : 0);
    M[i][K] = M[K][i] = 1;
    M[i][K + 1] = M[K + 1][i] = x;
    M[i][K + 2] = M[K + 2][i] = y;
    M[i][K + 3] = a - x;
    M[i][K + 4] = b - y;
  }
  for (let c = 0; c < K + 3; c++) {
    let p = c;
    for (let r = c; r < K + 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < K + 3; r++)
      if (r !== c) {
        const f = M[r][c] / M[c][c];
        if (f) for (let k = c; k < K + 5; k++) M[r][k] -= f * M[c][k];
      }
  }
  const W = M.map((r, i) => [r[K + 3] / r[i], r[K + 4] / r[i]]);
  return (px, py) => {
    const x = px / 100,
      y = py / 100,
      o = [0, 0];
    for (let k = 0; k < 2; k++) {
      o[k] = W[K][k] + W[K + 1][k] * x + W[K + 2][k] * y;
      for (let j = 0; j < K; j++) o[k] += W[j][k] * U((x - pairs[j][0] / 100) ** 2 + (y - pairs[j][1] / 100) ** 2);
    }
    return [px + o[0] * 100, py + o[1] * 100];
  };
};
// the second one takes the ends of the sleeves down to where the picture has them
const cuffs = [
  [780, 560, 768, 560],
  [752, 605, 741, 608],
  [730, 643, 725, 646],
  [705, 670, 702, 682],
  [696, 694, 687, 712],
  [704, 697, 694, 721],
  [735, 693, 705, 728],
  [752, 663, 716, 711],
  [765, 658, 729, 712],
  [795, 672, 752, 727],
  [829, 700, 784, 746],
  [847, 723, 812, 752],
  [712, 730, 699, 747],
  [700, 752, 692, 765],
  [689, 780, 683, 789],
  [681, 826, 672, 826],
  [694, 845, 681, 850],
  [1409, 560, 1417, 560],
  [1439, 620, 1443, 620],
  [1450, 648, 1456, 651],
  [1468, 675, 1471, 686],
  [1473, 698, 1486, 719],
  [1468, 703, 1479, 728],
  [1448, 700, 1469, 735],
  [1433, 672, 1460, 722],
  [1413, 672, 1440, 726],
  [1386, 688, 1412, 736],
  [1366, 702, 1389, 746],
  [1349, 723, 1370, 754],
  [1459, 727, 1472, 752],
  [1473, 757, 1480, 775],
  [1480, 787, 1486, 797],
  [1487, 830, 1492, 828],
  [1480, 842, 1488, 848],
  ...[
    [880, 520],
    [900, 620],
    [910, 700],
    [905, 790],
    [860, 500],
    [830, 520],
    [1097, 430],
    [1097, 620],
    [1097, 800],
    [1290, 520],
    [1290, 620],
    [1284, 700],
    [1290, 790],
    [1330, 500],
    [1360, 520],
    [800, 860],
    [900, 880],
    [1000, 900],
    [1097, 960],
    [1194, 900],
    [1294, 880],
    [1394, 860],
    [940, 440],
    [1254, 440],
  ].map(([x, y]) => [x, y, x, y]),
];
const first = sheetOf(pairs, 0.002),
  second = sheetOf(cuffs, 0.0005),
  rubber = (x, y) => second(...first(x, y));
const collar = (m) =>
  m.idx.filter((_, i) => {
    const t = i - (i % 3),
      z = (m.pos[m.idx[t] * 3 + 2] + m.pos[m.idx[t + 1] * 3 + 2] + m.pos[m.idx[t + 2] * 3 + 2]) / 3,
      y = m.pos[m.idx[t] * 3 + 1];
    return y < 92 || z < -1.8;
  });
/** Where the shirt ends and the skin begins, both follow one smooth line. A, B: them before they were bent; a, b: after. */
function seam(A, B, a, b) {
  const name = (m, i) =>
      get(m.pos, i)
        .map((v) => v.toFixed(3))
        .join(),
    edges = new Map(),
    next = new Map(),
    at = new Map();
  for (let t = 0; t < B.idx.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const e = [name(B, B.idx[t + k]), name(B, B.idx[t + ((k + 1) % 3)])];
      if (e[0] === e[1]) continue;
      const key = e.sort().join('|');
      edges.set(key, (edges.get(key) || 0) + 1);
    }
  for (const [key, count] of edges)
    if (count === 1) {
      const [p, q] = key.split('|');
      for (const [x, y] of [
        [p, q],
        [q, p],
      ])
        next.set(x, [...(next.get(x) || []), y]);
    }
  for (let i = 0; i < A.pos.length / 3; i++) if (next.has(name(A, i))) at.set(name(A, i), get(a.pos, i));
  const step = (w) => {
    const o = new Map();
    for (const [k, p] of at) {
      const l = next.get(k).filter((x) => at.has(x));
      o.set(k, l.length === 2 ? p.map((v, j) => v + w * ((at.get(l[0])[j] + at.get(l[1])[j]) / 2 - v)) : p);
    }
    for (const [k, p] of o) at.set(k, p);
  };
  for (let i = 0; i < 40; i++) {
    step(0.5);
    step(-0.51);
  }
  for (const [M, m] of [
    [A, a],
    [B, b],
  ])
    for (let i = 0; i < M.pos.length / 3; i++) {
      const p = at.get(name(M, i));
      if (p) {
        m.pos.set(p, i * 3);
      }
    }
}
/** The arms reach forward to the desk, and the sleeves go with them. From the first camera that changes nothing. */
const forward = ([x, y, z]) => {
  const down = ((Math.abs(x) - 17) * 0.389 - (y - 97) * 0.784 + (z + 5.5) * 0.481) / 18.5; // 0 at the shoulder, 1 at the hem
  return 3 * smooth(0.2, 1, down) * smooth(14.5, 19, Math.abs(x));
};
export function dress(B) {
  // B: the parts from body.mjs
  const out = {};
  for (const [k, o] of Object.entries(B)) {
    if (k.startsWith('arm')) {
      out[k] = { ...o, mesh: { ...o.mesh } }; // made to fit already
      continue;
    }
    const m = o.mesh,
      pos = m.pos.slice();
    for (let i = 0; i < pos.length; i += 3) {
      const p = [pos[i], pos[i + 1], pos[i + 2]],
        [x, y, far] = home(p),
        q = rubber(x, y),
        t = far - forward(p);
      if (k === 'chest') {
        const most = lerp(84, 200, smooth(446, 474, q[1]));
        q[0] = clamp(q[0], 1097 - most, 1097 + most);
      }
      const w = at(q[0], q[1], t);
      if (k === 'hems' && w[1] > 92) w[1] -= 1.1 * smooth(-3.6, -1.6, w[2]);
      pos.set(w, i);
    }
    out[k] = {
      ...o,
      mesh: {
        ...m,
        pos,
        nor: k === 'hems' || k === 'chest' ? m.nor : normals(pos, m.idx, m.nor),
        ...(k === 'hems' ? { idx: collar(m) } : {}),
      },
    };
  }
  seam(B.tee.mesh, B.chest.mesh, out.tee.mesh, out.chest.mesh);
  // what the first camera sees of it, and where 2.png really shows it: not behind the laptop
  const all = join([
      ...Object.values(out).map((o) => ({ pos: o.mesh.pos, nor: o.mesh.nor, col: o.mesh.col, idx: o.mesh.idx })),
      { pos: R, nor: roomN, col, idx: tri },
    ]),
    S = 0.6,
    r = raster(
      all.pos,
      all.idx,
      (p) => {
        const a = home(p);
        return [(a[0] - 640) * S, (a[1] - 40) * S, a[2]];
      },
      530,
      500,
    );
  for (const [k, o] of Object.entries(out)) {
    const m = o.mesh,
      N = m.pos.length / 3,
      v = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const p = get(m.pos, i),
        [x, y, t] = home(p),
        f = dot(get(m.nor, i), norm(sub(EYE, p))),
        X = Math.round((x - 640) * S - 0.5),
        Y = Math.round((y - 40) * S - 0.5);
      let c = 0;
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const q = (Y + b) * 530 + X + a;
          if (X + a >= 0 && Y + b >= 0 && X + a < 530 && Y + b < 500 && t < r.Z[q] + 0.9) c++;
        }
      const fx = Math.round(x - 660.5),
        fy = Math.round(y - 48.5),
        inside = fx >= 0 && fy >= 0 && fx < 840 && fy < 816,
        j = (fy * 840 + fx) * 4,
        al = inside
          ? (fig[j + 3] / 255) *
            Math.max(
              k === 'chest' ? 1 : 0,
              smooth(0.44, 0.32, fig[j + 1] / (fig[j] + 1)),
              smooth(102, 96, Math.abs(x - 1097)) * smooth(432, 436, y) * smooth(625, 610, y),
            )
          : 0,
        hidden = smooth(700, 718, y) * smooth(775, 789, x) * smooth(1393, 1379, x);
      v[i] = k.startsWith('arm') ? 0 : smooth(0.05, 0.6, c / 9) * smooth(0.0, 0.3, f) * al * (1 - hidden);
    }
    m.v = v;
    if (k === 'chest') {
      const c = m.col.slice(),
        tee = hex('#701623');
      for (let i = 0; i < N; i++) {
        const w = smooth(0.5, 0.1, v[i]) * smooth(4.5, 2.5, m.pos[i * 3 + 2]);
        for (let j = 0; j < 3; j++) c[i * 3 + j] = lerp(c[i * 3 + j], tee[j], w);
      }
      m.col = c;
    }
  }
  return out;
}
export const chairBack = async () => {
  const rr = (x, y, hw, hh, r) => {
    const a = Math.abs(x) - hw + r,
      b = Math.abs(y) - hh + r;
    return Math.min(Math.max(a, b), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0)) - r;
  };
  let top = 90;
  while (home([3, top, -20])[1] > 427) top += 0.05;
  const c = hex('#3a373c');
  return simplify(
    sculpt(
      (x, y, z) =>
        smax(
          rr(x - 3.1, y - (top + 60) / 2, 23.6, (top - 60) / 2, 15),
          Math.abs(z + 21.5 - 0.0045 * (x - 3.1) ** 2) - 2.1,
          2.4,
        ),
      [-24, 56, -26],
      [30, top + 2, -14],
      1.5,
      () => c,
    ),
    1400,
    0.01,
    0.6,
  );
};
// ---- for the shader: from a place in the room to a place in the strip of views, and where each view looks from
const rows = VIEWS.slice(1).map((v, k) => {
  const uv = (p) => {
      const [x, y] = v.at(toSheet(p));
      return [((v.name === 'P' ? x : x) - off[v.name] + k * TW) / (5 * TW), 1 - y / TH];
    },
    o = uv([0, 0, 0]),
    e = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ].map(uv);
  return [0, 1].map((j) => [...e.map((q) => q[j] - o[j]), o[j]]);
});
export const info = {
  maps: rows.flat(2).map((v) => +v.toFixed(7)),
  from: VIEWS.flatMap((v) => toDir(v.dir)).map((v) => +v.toFixed(5)),
  neck: [0, 100, -2],
  middle: toRoom([0, 180, 10]).map((v) => +v.toFixed(2)),
};
