// Light for the two moods, worked out ahead of time: day (sky, sun bouncing off the walls) and night (lamp and screens).
// The sun and the lamp themselves are drawn live with a shadow map; only what they bounce is stored here.
import { Worker, isMainThread, parentPort, workerData } from 'worker_threads';
import { fileURLToPath } from 'url';
import { bvh, caster, rng, norm, cross, sub, add, mul, dot, smooth } from './core.mjs';

const key = norm([-0.62, 0.42, 0.66]),
  kx = norm(cross([0, 1, 0], key)),
  ky = cross(key, kx);
export const SET = {
  sun: {
    dir: key,
    kx,
    ky,
    col: [2.55, 2.2, 1.62],
    win: [-136, 92, 44, 172],
    bars: [-22, 57],
    rail: 129,
    bar: 2.6,
    soft: 1.8,
  },
  lamp: { col: [5200, 3500, 1750], inner: 0.62, outer: 0.36 },
  day: [
    [[-0.75, 0.3, 0.6], [1.5, 1.5, 1.55], 3],
    [[0.8, 0.15, 0.55], [0.62, 0.52, 0.36], 2],
    [[0, 1, 0.1], [0.55, 0.55, 0.55], 1],
    [[0, 0, 0], [0.42, 0.38, 0.32], 0],
  ],
  night: [
    [[-0.75, 0.35, 0.55], [0.05, 0.075, 0.19], 2],
    [[0, 0, 0], [0.012, 0.013, 0.026], 0],
  ],
};
export const pane = (S, p) => {
  const u = dot(p, S.kx),
    v = dot(p, S.ky),
    e = S.soft,
    [a, b, c, d] = S.win;
  let k = smooth(a - e, a + e, u) * smooth(b + e, b - e, u) * smooth(c - e, c + e, v) * smooth(d + e, d - e, v);
  const q = (u - S.bars[0]) / S.bars[1];
  k *= smooth(S.bar - e / 2, S.bar + e, Math.abs(q - Math.round(q)) * S.bars[1]);
  return k * smooth(S.bar - e / 2, S.bar + e, Math.abs(v - S.rail));
};
const FILE = fileURLToPath(import.meta.url),
  THREADS = 6;
const split = (job, N) =>
  Promise.all(
    Array.from(
      { length: THREADS },
      (_, i) =>
        new Promise((ok, no) => {
          const w = new Worker(FILE, {
            workerData: {
              bake: 1,
              ...job,
              from: Math.floor((N * i) / THREADS),
              to: Math.floor((N * (i + 1)) / THREADS),
            },
          });
          w.once('message', ok);
          w.once('error', no);
        }),
    ),
  );
const gather = async (job, N) => {
  const out = new Float32Array(N * 6);
  for (const r of await split(job, N)) out.set(r.out, r.from * 6);
  return out;
};

export async function bake(m, set, { rays = 144, bounces = 3 } = {}) {
  // m has every solid mesh; set adds lamp.at, lamp.dir and screens [{ quad, col }]
  const N = m.pos.length / 3,
    alb = m.col.map((c) => Math.pow(c, 2.2)),
    base = { m: { pos: m.pos, nor: m.nor, idx: m.idx }, B: bvh(m.pos, m.idx), alb, set };
  const direct = await gather({ ...base, kind: 'direct' }, N),
    glow = await gather({ ...base, kind: 'glow' }, N);
  let E = glow;
  for (let b = 0; b < bounces; b++) {
    const G = await gather(
      {
        ...base,
        kind: 'gather',
        src: direct.map((v, i) => v + E[i]),
        rays: b === bounces - 1 ? rays : Math.round(rays / 2),
        seed: b,
      },
      N,
    );
    E = G.map((v, i) => v + glow[i]);
  }
  return E;
}
export function calm(L, m, from, n, times) {
  // average with the neighbours that face the same way
  const near = Array.from({ length: n }, () => new Set());
  for (let i = 0; i < m.idx.length; i += 3) {
    const [a, b, c] = [m.idx[i], m.idx[i + 1], m.idx[i + 2]];
    near[a].add(b).add(c);
    near[b].add(a).add(c);
    near[c].add(a).add(b);
  }
  for (let t = 0; t < times; t++) {
    const S = L.slice(from * 6, (from + n) * 6);
    for (let v = 0; v < n; v++) {
      const s = new Float64Array(6);
      let w = 1;
      for (let k = 0; k < 6; k++) s[k] = S[v * 6 + k];
      for (const q of near[v]) {
        const g =
          m.nor[v * 3] * m.nor[q * 3] + m.nor[v * 3 + 1] * m.nor[q * 3 + 1] + m.nor[v * 3 + 2] * m.nor[q * 3 + 2];
        if (g < 0.8) continue;
        const e = 0.7 * (g - 0.8) * 5;
        w += e;
        for (let k = 0; k < 6; k++) s[k] += S[q * 6 + k] * e;
      }
      for (let k = 0; k < 6; k++) L[(from + v) * 6 + k] = s[k] / w;
    }
  }
}
if (!isMainThread && workerData.bake) {
  const { m, B, alb, set, kind, from, to, src, rays, seed = 0 } = workerData,
    cast = caster(B),
    out = new Float32Array((to - from) * 6),
    R = rng(from * 7 + seed * 131 + 3),
    { sun, lamp } = set,
    n = Math.round(Math.sqrt(rays || 1));
  const env = (d, lobes, o) => {
    for (const [dir, col, p] of lobes) {
      const k = p ? Math.pow(Math.max(0, (d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2]) / Math.hypot(...dir)), p) : 1;
      o[0] += col[0] * k;
      o[1] += col[1] * k;
      o[2] += col[2] * k;
    }
    return o;
  };
  for (let q = from; q < to; q++) {
    const N = [m.nor[q * 3], m.nor[q * 3 + 1], m.nor[q * 3 + 2]],
      P = [m.pos[q * 3], m.pos[q * 3 + 1], m.pos[q * 3 + 2]],
      o = [0, 1, 2].map((k) => P[k] + N[k] * 0.06),
      e = new Float64Array(6),
      w = (q - from) * 6;
    if (kind === 'direct') {
      const c = dot(N, sun.dir);
      if (c > 0) {
        const g = pane(sun, P);
        if (g > 0) {
          let s = 0;
          for (let i = 0; i < 6; i++) {
            const d = norm(add(sun.dir, [(R() - 0.5) * 0.05, (R() - 0.5) * 0.05, (R() - 0.5) * 0.05]));
            if (!cast(o[0], o[1], o[2], d[0], d[1], d[2], 600, true)) s++;
          }
          for (let k = 0; k < 3; k++) e[k] = (sun.col[k] * c * g * s) / 6;
        }
      }
      for (let i = 0; i < 6; i++) {
        const T = add(lamp.at, [(R() - 0.5) * 4, (R() - 0.5) * 4, (R() - 0.5) * 4]),
          d = sub(T, o),
          r = Math.hypot(...d),
          u = mul(d, 1 / r),
          cs = dot(N, u),
          sp = smooth(lamp.outer, lamp.inner, -dot(u, lamp.dir));
        if (cs <= 0 || sp <= 0 || cast(o[0], o[1], o[2], u[0], u[1], u[2], r - 6, true)) continue;
        for (let k = 0; k < 3; k++) e[3 + k] += (lamp.col[k] * cs * sp) / (r * r) / 6;
      }
    } else if (kind === 'glow') {
      for (const s of set.screens) {
        const [a, b, , d] = s.quad,
          U = sub(b, a),
          V = sub(d, a),
          F = cross(U, V),
          A = Math.hypot(...F),
          f = mul(F, s.flip / A);
        for (let i = 0; i < 4; i++)
          for (let j = 0; j < 4; j++) {
            const T = add(a, add(mul(U, (i + R()) / 4), mul(V, (j + R()) / 4))),
              t = sub(T, o),
              r = Math.hypot(...t),
              u = mul(t, 1 / r),
              c1 = dot(N, u),
              c2 = -dot(f, u);
            if (c1 <= 0 || c2 <= 0 || cast(o[0], o[1], o[2], u[0], u[1], u[2], r - 1.2, true)) continue;
            const g = (((c1 * c2) / (r * r)) * (A / 16)) / Math.PI;
            for (let k = 0; k < 3; k++) e[3 + k] += s.col[k] * g;
          }
      }
    } else {
      const a = norm(cross(Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], N)),
        b = cross(N, a),
        D = [0, 0, 0],
        S = [0, 0, 0];
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const u = (i + R()) / n,
            v = ((j + R()) / n) * 2 * Math.PI,
            r = Math.sqrt(u),
            z = Math.sqrt(1 - u),
            x = r * Math.cos(v),
            y = r * Math.sin(v),
            d = [a[0] * x + b[0] * y + N[0] * z, a[1] * x + b[1] * y + N[1] * z, a[2] * x + b[2] * y + N[2] * z],
            h = cast(o[0], o[1], o[2], d[0], d[1], d[2], 500, false);
          if (!h) {
            env(d, set.day, D);
            env(d, set.night, S);
            continue;
          }
          const t = h.tri * 3,
            W = [1 - h.u - h.v, h.u, h.v];
          for (let c = 0; c < 3; c++) {
            const p = m.idx[t + c],
              g = W[c];
            for (let k = 0; k < 3; k++) {
              const A = alb[p * 3 + k] * g;
              D[k] += A * src[p * 6 + k];
              S[k] += A * src[p * 6 + 3 + k];
            }
          }
        }
      for (let k = 0; k < 3; k++) {
        e[k] = D[k] / (n * n);
        e[k + 3] = S[k] / (n * n);
      }
    }
    out.set(e, w);
  }
  parentPort.postMessage({ from, out });
}
