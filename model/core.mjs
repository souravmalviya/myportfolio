// A small sculpting kit: shapes as distance functions, meshing, tubes, ray casting, soft-light baking.
import { MeshoptSimplifier } from 'meshoptimizer';
import { Worker, isMainThread, parentPort, workerData } from 'worker_threads';
import { fileURLToPath } from 'url';

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v)),
  lerp = (a, b, t) => a + (b - a) * t,
  smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len = (a) => Math.hypot(a[0], a[1], a[2]),
  norm = (a) => {
    const l = len(a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  },
  mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const rng = (s) => () => {
  s |= 0;
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
export const spin = (p, ax, ang) => {
  const c = Math.cos(ang),
    s = Math.sin(ang),
    d = dot(ax, p) * (1 - c),
    k = cross(ax, p);
  return [p[0] * c + k[0] * s + ax[0] * d, p[1] * c + k[1] * s + ax[1] * d, p[2] * c + k[2] * s + ax[2] * d];
};

// ---- distance functions
export const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a, b, k) => -smin(-a, -b, k);
export const ell = (x, y, z, cx, cy, cz, rx, ry, rz) => {
  x -= cx;
  y -= cy;
  z -= cz;
  const a = x / rx,
    b = y / ry,
    c = z / rz,
    k0 = Math.sqrt(a * a + b * b + c * c),
    d = x / (rx * rx),
    e = y / (ry * ry),
    f = z / (rz * rz),
    k1 = Math.sqrt(d * d + e * e + f * f);
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};
export const ball = (x, y, z, cx, cy, cz, r) =>
  Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy) + (z - cz) * (z - cz)) - r;
export const cone = (x, y, z, ax, ay, az, bx, by, bz, ra, rb) => {
  const px = x - ax,
    py = y - ay,
    pz = z - az,
    dx = bx - ax,
    dy = by - ay,
    dz = bz - az,
    t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1),
    qx = px - dx * t,
    qy = py - dy * t,
    qz = pz - dz * t;
  return Math.sqrt(qx * qx + qy * qy + qz * qz) - (ra + (rb - ra) * t);
};
export const box = (x, y, z, hx, hy, hz, r) => {
  const a = Math.abs(x) - hx + r,
    b = Math.abs(y) - hy + r,
    c = Math.abs(z) - hz + r;
  return Math.min(Math.max(a, b, c), 0) + Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) - r;
};

// ---- mesh = { pos, nor, col, idx } with plain Float32Arrays; tan (hair direction) is optional
export function sculpt(f, lo, hi, h, colour, opts = {}) {
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / h) + 1),
    [nx, ny, nz] = n,
    g = new Float32Array(nx * ny * nz).fill(1e3),
    at = (i, j, k) => i + nx * (j + ny * k),
    B = 6,
    keep = [];
  for (let k = 0; k < nz - 1; k += B)
    for (let j = 0; j < ny - 1; j += B)
      for (let i = 0; i < nx - 1; i += B) {
        const d = f(lo[0] + (i + B / 2) * h, lo[1] + (j + B / 2) * h, lo[2] + (k + B / 2) * h);
        if (Math.abs(d) < B * h * 0.87 * (opts.loose || 1.5)) keep.push([i, j, k]);
      }
  for (const [i0, j0, k0] of keep)
    for (let k = k0; k <= Math.min(k0 + B, nz - 1); k++)
      for (let j = j0; j <= Math.min(j0 + B, ny - 1); j++)
        for (let i = i0; i <= Math.min(i0 + B, nx - 1); i++) {
          const q = at(i, j, k);
          if (g[q] === 1e3) g[q] = f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
        }
  const cell = new Int32Array(nx * ny * nz).fill(-1),
    pos = [],
    idx = [],
    C = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
      [0, 0, 1],
      [1, 0, 1],
      [0, 1, 1],
      [1, 1, 1],
    ],
    E = [
      [0, 1],
      [2, 3],
      [4, 5],
      [6, 7],
      [0, 2],
      [1, 3],
      [4, 6],
      [5, 7],
      [0, 4],
      [1, 5],
      [2, 6],
      [3, 7],
    ];
  for (const [i0, j0, k0] of keep)
    for (let k = k0; k < Math.min(k0 + B, nz - 1); k++)
      for (let j = j0; j < Math.min(j0 + B, ny - 1); j++)
        for (let i = i0; i < Math.min(i0 + B, nx - 1); i++) {
          const v = C.map((c) => g[at(i + c[0], j + c[1], k + c[2])]);
          let m = 0;
          for (let q = 0; q < 8; q++) if (v[q] < 0) m++;
          if (!m || m === 8) continue;
          let x = 0,
            y = 0,
            z = 0,
            c = 0;
          for (const [a, b] of E)
            if (v[a] < 0 !== v[b] < 0) {
              const t = v[a] / (v[a] - v[b]);
              x += lerp(C[a][0], C[b][0], t);
              y += lerp(C[a][1], C[b][1], t);
              z += lerp(C[a][2], C[b][2], t);
              c++;
            }
          cell[at(i, j, k)] = pos.length / 3;
          pos.push(lo[0] + (i + x / c) * h, lo[1] + (j + y / c) * h, lo[2] + (k + z / c) * h);
        }
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  for (const [i0, j0, k0] of keep)
    for (let k = Math.max(k0, 1); k < Math.min(k0 + B, nz - 1); k++)
      for (let j = Math.max(j0, 1); j < Math.min(j0 + B, ny - 1); j++)
        for (let i = Math.max(i0, 1); i < Math.min(i0 + B, nx - 1); i++) {
          const o = g[at(i, j, k)] < 0;
          if (o !== g[at(i + 1, j, k)] < 0)
            quad(cell[at(i, j - 1, k - 1)], cell[at(i, j, k - 1)], cell[at(i, j, k)], cell[at(i, j - 1, k)], !o);
          if (o !== g[at(i, j + 1, k)] < 0)
            quad(cell[at(i - 1, j, k - 1)], cell[at(i - 1, j, k)], cell[at(i, j, k)], cell[at(i, j, k - 1)], !o);
          if (o !== g[at(i, j, k + 1)] < 0)
            quad(cell[at(i - 1, j - 1, k)], cell[at(i, j - 1, k)], cell[at(i, j, k)], cell[at(i - 1, j, k)], !o);
        }
  const N = pos.length / 3,
    nor = new Float32Array(N * 3),
    col = new Float32Array(N * 3),
    e = 0.04,
    grad = (x, y, z) =>
      [f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)].map(
        (v) => v / (2 * e),
      );
  for (let q = 0; q < N; q++) {
    let p = [pos[q * 3], pos[q * 3 + 1], pos[q * 3 + 2]],
      d;
    for (let r = 0; r < 3; r++) {
      d = grad(...p);
      const s = clamp(f(...p) / Math.max(dot(d, d), 0.2), -h * 0.5, h * 0.5);
      p = sub(p, mul(d, s));
    }
    d = norm(grad(...p));
    pos.splice === undefined;
    pos[q * 3] = p[0];
    pos[q * 3 + 1] = p[1];
    pos[q * 3 + 2] = p[2];
    nor.set(d, q * 3);
    col.set(colour ? colour(p, d) : [1, 1, 1], q * 3);
  }
  return { pos: new Float32Array(pos), nor, col, idx: new Uint32Array(idx) };
}

export async function simplify(m, target, err = 0.02, wn = 0.6, wc = 1.2, keep = null) {
  await MeshoptSimplifier.ready;
  const N = m.pos.length / 3,
    at = new Float32Array(N * 6);
  for (let i = 0; i < N; i++) {
    at.set(m.nor.subarray(i * 3, i * 3 + 3), i * 6);
    at.set(m.col.subarray(i * 3, i * 3 + 3), i * 6 + 3);
  }
  const [idx] = MeshoptSimplifier.simplifyWithAttributes(
    m.idx,
    m.pos,
    3,
    at,
    6,
    [wn, wn, wn, wc, wc, wc],
    keep && Uint8Array.from({ length: N }, (_, i) => keep([m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]])),
    Math.min(target * 3, m.idx.length),
    err,
    [],
  );
  return compact({ ...m, idx });
}
export function compact(m) {
  // drop vertices nobody uses
  const map = new Int32Array(m.pos.length / 3).fill(-1),
    pos = [],
    nor = [],
    col = [],
    tan = [],
    idx = new Uint32Array(m.idx.length);
  let n = 0;
  m.idx.forEach((v, i) => {
    if (map[v] < 0) {
      map[v] = n++;
      for (let k = 0; k < 3; k++) {
        pos.push(m.pos[v * 3 + k]);
        nor.push(m.nor[v * 3 + k]);
        col.push(m.col[v * 3 + k]);
        if (m.tan) tan.push(m.tan[v * 3 + k]);
      }
    }
    idx[i] = map[v];
  });
  return {
    pos: new Float32Array(pos),
    nor: new Float32Array(nor),
    col: new Float32Array(col),
    idx,
    ...(m.tan ? { tan: new Float32Array(tan) } : {}),
  };
}
export function join(list) {
  const N = list.reduce((s, m) => s + m.pos.length, 0),
    out = {
      pos: new Float32Array(N),
      nor: new Float32Array(N),
      col: new Float32Array(N),
      idx: new Uint32Array(list.reduce((s, m) => s + m.idx.length, 0)),
    };
  if (list.some((m) => m.tan)) out.tan = new Float32Array(N);
  let v = 0,
    i = 0;
  for (const m of list) {
    for (const k of ['pos', 'nor', 'col', 'tan']) if (out[k] && m[k]) out[k].set(m[k], v);
    for (let q = 0; q < m.idx.length; q++) out.idx[i + q] = m.idx[q] + v / 3;
    v += m.pos.length;
    i += m.idx.length;
  }
  return out;
}
export function move(m, fn, turn = (n) => n) {
  const o = { ...m, pos: m.pos.slice(), nor: m.nor.slice() };
  if (m.tan) o.tan = m.tan.slice();
  for (let i = 0; i < m.pos.length; i += 3) {
    o.pos.set(fn([m.pos[i], m.pos[i + 1], m.pos[i + 2]]), i);
    o.nor.set(norm(turn([m.nor[i], m.nor[i + 1], m.nor[i + 2]])), i);
    if (m.tan) o.tan.set(norm(turn([m.tan[i], m.tan[i + 1], m.tan[i + 2]])), i);
  }
  return o;
}
export function mirror(m) {
  const o = move(
    m,
    (p) => [-p[0], p[1], p[2]],
    (n) => [-n[0], n[1], n[2]],
  );
  o.idx = m.idx.slice();
  for (let i = 0; i < o.idx.length; i += 3) {
    const t = o.idx[i + 1];
    o.idx[i + 1] = o.idx[i + 2];
    o.idx[i + 2] = t;
  }
  return o;
}

// A tube along a path. r(t) may give [across, thick]; up steers which way the flat side faces.
export function tube(path, r, sides, colour, { up = null, closed = false, twist = 0 } = {}) {
  const n = path.length,
    pos = [],
    nor = [],
    col = [],
    tan = [],
    idx = [];
  let u = null;
  const dir = path.map((p, i) =>
    norm(sub(path[closed ? (i + 1) % n : Math.min(i + 1, n - 1)], path[closed ? (i + n - 1) % n : Math.max(i - 1, 0)])),
  );
  for (let i = 0; i < n; i++) {
    const t = i / (closed ? n : n - 1),
      d = dir[i];
    let v = up ? up(t, path[i], d) : u || (Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
    v = norm(sub(v, mul(d, dot(v, d))));
    if (twist) v = spin(v, d, twist * t);
    if (!twist) u = v;
    const w = cross(d, v),
      R = r(t),
      a = R.length ? R[0] : R,
      b = R.length ? R[1] : R;
    for (let s = 0; s < sides; s++) {
      const g = (s / sides) * 2 * Math.PI,
        c = Math.cos(g),
        q = Math.sin(g),
        p = add(path[i], add(mul(w, c * a), mul(v, q * b))),
        m = norm(add(mul(w, c / Math.max(a, 1e-4)), mul(v, q / Math.max(b, 1e-4))));
      pos.push(...p);
      nor.push(...m);
      col.push(...colour(t, p, m));
      tan.push(...d);
    }
  }
  for (let i = 0; i < (closed ? n : n - 1); i++)
    for (let s = 0; s < sides; s++) {
      const a = i * sides + s,
        b = i * sides + ((s + 1) % sides),
        c = ((i + 1) % n) * sides + s,
        d = ((i + 1) % n) * sides + ((s + 1) % sides);
      idx.push(a, d, b, a, c, d);
    }
  return {
    pos: new Float32Array(pos),
    nor: new Float32Array(nor),
    col: new Float32Array(col),
    tan: new Float32Array(tan),
    idx: new Uint32Array(idx),
  };
}
export const curve = (pts, n, closed = false) => {
  // Catmull-Rom through the points
  const m = pts.length,
    out = [];
  for (let i = 0; i < n; i++) {
    const f = (i / (closed ? n : n - 1)) * (closed ? m : m - 1),
      k = Math.min(Math.floor(f), closed ? m - 1 : m - 2),
      t = f - k,
      P = (j) => (closed ? pts[(j + m) % m] : pts[clamp(j, 0, m - 1)]),
      [a, b, c, d] = [P(k - 1), P(k), P(k + 1), P(k + 2)];
    out.push(
      b.map(
        (_, q) =>
          0.5 *
          (2 * b[q] +
            (c[q] - a[q]) * t +
            (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t +
            (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t),
      ),
    );
  }
  return out;
};
export function grid(nu, nv, fn, colour) {
  // a patch: fn(u, v) gives a point
  const pos = [],
    col = [],
    idx = [];
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const p = fn(i / nu, j / nv);
      pos.push(...p);
      col.push(...colour(i / nu, j / nv, p));
    }
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i,
        b = a + 1,
        c = a + nu + 1,
        d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
  return normals({ pos: new Float32Array(pos), col: new Float32Array(col), idx: new Uint32Array(idx) });
}
export function normals(m) {
  const nor = new Float32Array(m.pos.length);
  for (let i = 0; i < m.idx.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => m.idx[i + k] * 3),
      p = (q) => [m.pos[q], m.pos[q + 1], m.pos[q + 2]],
      n = cross(sub(p(b), p(a)), sub(p(c), p(a)));
    for (const q of [a, b, c]) for (let k = 0; k < 3; k++) nor[q + k] += n[k];
  }
  const same = new Map(),
    at = (i) => m.pos[i].toFixed(4) + m.pos[i + 1].toFixed(4) + m.pos[i + 2].toFixed(4);
  for (let i = 0; i < nor.length; i += 3) {
    nor.set(norm([nor[i], nor[i + 1], nor[i + 2]]), i);
    if (Math.hypot(nor[i], nor[i + 1], nor[i + 2]) > 0.5) same.set(at(i), i);
  }
  for (let i = 0; i < nor.length; i += 3)
    if (Math.hypot(nor[i], nor[i + 1], nor[i + 2]) < 0.5) {
      const j = same.get(at(i));
      nor.set(j === undefined ? [0, 1, 0] : [nor[j], nor[j + 1], nor[j + 2]], i);
    }
  return { ...m, nor };
}

// ---- ray casting: a tree of boxes, split where it saves the most work; each node holds its two children's boxes
export function bvh(pos, idx) {
  const T = idx.length / 3,
    tri = new Uint32Array(T).map((_, i) => i),
    lo = new Float32Array(T * 3),
    hi = new Float32Array(T * 3),
    cen = new Float32Array(T * 3),
    BINS = 12;
  for (let t = 0; t < T; t++)
    for (let k = 0; k < 3; k++) {
      const a = pos[idx[t * 3] * 3 + k],
        b = pos[idx[t * 3 + 1] * 3 + k],
        c = pos[idx[t * 3 + 2] * 3 + k];
      lo[t * 3 + k] = Math.min(a, b, c);
      hi[t * 3 + k] = Math.max(a, b, c);
      cen[t * 3 + k] = (lo[t * 3 + k] + hi[t * 3 + k]) / 2;
    }
  const box = new Float32Array(T * 12 + 12),
    kid = new Int32Array(T * 2 + 2);
  let nodes = 0;
  const bounds = (s, e) => {
      const o = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
      for (let i = s; i < e; i++)
        for (let k = 0; k < 3; k++) {
          const q = tri[i] * 3 + k;
          if (lo[q] < o[k]) o[k] = lo[q];
          if (hi[q] > o[k + 3]) o[k + 3] = hi[q];
        }
      return o;
    },
    area = (o) => {
      const x = o[3] - o[0],
        y = o[4] - o[1],
        z = o[5] - o[2];
      return x < 0 ? 0 : x * y + y * z + z * x;
    };
  const cut = (s, e) => {
    // best of 12 slices on each axis
    let best = 1e30,
      ax = -1,
      at = 0;
    const c = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
    for (let i = s; i < e; i++)
      for (let k = 0; k < 3; k++) {
        const v = cen[tri[i] * 3 + k];
        if (v < c[k]) c[k] = v;
        if (v > c[k + 3]) c[k + 3] = v;
      }
    for (let k = 0; k < 3; k++) {
      const w = c[k + 3] - c[k];
      if (w < 1e-7) continue;
      const n = new Int32Array(BINS),
        b = Array.from({ length: BINS }, () => [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]);
      for (let i = s; i < e; i++) {
        const q = tri[i] * 3,
          j = Math.min(BINS - 1, (((cen[q + k] - c[k]) / w) * BINS) | 0),
          g = b[j];
        n[j]++;
        for (let m = 0; m < 3; m++) {
          if (lo[q + m] < g[m]) g[m] = lo[q + m];
          if (hi[q + m] > g[m + 3]) g[m + 3] = hi[q + m];
        }
      }
      const R = new Float64Array(BINS);
      let g = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9],
        cnt = 0;
      const grow = (o) => {
        for (let m = 0; m < 3; m++) {
          if (o[m] < g[m]) g[m] = o[m];
          if (o[m + 3] > g[m + 3]) g[m + 3] = o[m + 3];
        }
      };
      for (let j = BINS - 1; j > 0; j--) {
        grow(b[j]);
        cnt += n[j];
        R[j] = area(g) * cnt;
      }
      g = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
      cnt = 0;
      for (let j = 0; j < BINS - 1; j++) {
        grow(b[j]);
        cnt += n[j];
        const cost = area(g) * cnt + R[j + 1];
        if (cnt && cnt < e - s && cost < best) {
          best = cost;
          ax = k;
          at = c[k] + (w * (j + 1)) / BINS;
        }
      }
    }
    if (ax < 0) return (s + e) >> 1;
    let i = s,
      j = e - 1;
    while (i <= j) {
      if (cen[tri[i] * 3 + ax] < at) i++;
      else {
        const t = tri[i];
        tri[i] = tri[j];
        tri[j--] = t;
      }
    }
    return i === s || i === e ? (s + e) >> 1 : i;
  };
  const build = (s, e) => {
    const id = nodes++,
      m = cut(s, e);
    box.set(bounds(s, m), id * 12);
    box.set(bounds(m, e), id * 12 + 6);
    kid[id * 2] = m - s <= 3 ? ~(s * 4 + (m - s)) : build(s, m);
    kid[id * 2 + 1] = e - m <= 3 ? ~(m * 4 + (e - m)) : build(m, e);
    return id;
  };
  build(0, T);
  const V = new Float32Array(T * 9);
  for (let i = 0; i < T; i++) {
    const t = tri[i] * 3,
      a = idx[t] * 3,
      b = idx[t + 1] * 3,
      c = idx[t + 2] * 3;
    for (let k = 0; k < 3; k++) {
      V[i * 9 + k] = pos[a + k];
      V[i * 9 + 3 + k] = pos[b + k] - pos[a + k];
      V[i * 9 + 6 + k] = pos[c + k] - pos[a + k];
    }
  }
  return { tri, V, box: box.slice(0, nodes * 12), kid: kid.slice(0, nodes * 2) };
}
export function caster(B) {
  const { tri, V, box, kid } = B,
    stack = new Int32Array(128),
    when = new Float64Array(128),
    hit = { t: 0, tri: -1, u: 0, v: 0 };
  return (ox, oy, oz, dx, dy, dz, far, any) => {
    // returns the hit, or null
    const ix = 1 / (dx || 1e-9),
      iy = 1 / (dy || 1e-9),
      iz = 1 / (dz || 1e-9);
    let sp = 0,
      n = 0,
      best = far,
      found = -1,
      U = 0,
      W = 0;
    for (;;) {
      if (n >= 0) {
        const b = n * 12;
        let p = (box[b] - ox) * ix,
          q = (box[b + 3] - ox) * ix,
          a0 = p < q ? p : q,
          a1 = p < q ? q : p;
        p = (box[b + 1] - oy) * iy;
        q = (box[b + 4] - oy) * iy;
        if (p > q) {
          const w = p;
          p = q;
          q = w;
        }
        if (p > a0) a0 = p;
        if (q < a1) a1 = q;
        p = (box[b + 2] - oz) * iz;
        q = (box[b + 5] - oz) * iz;
        if (p > q) {
          const w = p;
          p = q;
          q = w;
        }
        if (p > a0) a0 = p;
        if (q < a1) a1 = q;
        p = (box[b + 6] - ox) * ix;
        q = (box[b + 9] - ox) * ix;
        let b0 = p < q ? p : q,
          b1 = p < q ? q : p;
        p = (box[b + 7] - oy) * iy;
        q = (box[b + 10] - oy) * iy;
        if (p > q) {
          const w = p;
          p = q;
          q = w;
        }
        if (p > b0) b0 = p;
        if (q < b1) b1 = q;
        p = (box[b + 8] - oz) * iz;
        q = (box[b + 11] - oz) * iz;
        if (p > q) {
          const w = p;
          p = q;
          q = w;
        }
        if (p > b0) b0 = p;
        if (q < b1) b1 = q;
        const A = a1 >= a0 && a1 >= 0 && a0 < best,
          C = b1 >= b0 && b1 >= 0 && b0 < best;
        if (A && C) {
          if (a0 < b0) {
            stack[sp] = kid[n * 2 + 1];
            when[sp++] = b0;
            n = kid[n * 2];
          } else {
            stack[sp] = kid[n * 2];
            when[sp++] = a0;
            n = kid[n * 2 + 1];
          }
          continue;
        }
        if (A) {
          n = kid[n * 2];
          continue;
        }
        if (C) {
          n = kid[n * 2 + 1];
          continue;
        }
      } else {
        const c = ~n,
          s = c >> 2,
          e = s + (c & 3);
        for (let i = s; i < e; i++) {
          const t = i * 9,
            ax = V[t + 3],
            ay = V[t + 4],
            az = V[t + 5],
            bx = V[t + 6],
            by = V[t + 7],
            bz = V[t + 8],
            px = dy * bz - dz * by,
            py = dz * bx - dx * bz,
            pz = dx * by - dy * bx,
            det = ax * px + ay * py + az * pz;
          if (det < 1e-10 && det > -1e-10) continue;
          const iv = 1 / det,
            tx = ox - V[t],
            ty = oy - V[t + 1],
            tz = oz - V[t + 2],
            u = (tx * px + ty * py + tz * pz) * iv;
          if (u < 0 || u > 1) continue;
          const qx = ty * az - tz * ay,
            qy = tz * ax - tx * az,
            qz = tx * ay - ty * ax,
            v = (dx * qx + dy * qy + dz * qz) * iv;
          if (v < 0 || u + v > 1) continue;
          const d = (bx * qx + by * qy + bz * qz) * iv;
          if (d > 1e-4 && d < best) {
            best = d;
            found = i;
            U = u;
            W = v;
            if (any) {
              hit.t = d;
              hit.tri = tri[i];
              return hit;
            }
          }
        }
      }
      do {
        if (!sp) {
          if (found < 0) return null;
          hit.t = best;
          hit.tri = tri[found];
          hit.u = U;
          hit.v = W;
          return hit;
        }
        sp--;
      } while (when[sp] >= best);
      n = stack[sp];
    }
  };
}
