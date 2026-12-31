// node pack.mjs [draft]: makes ../room.bin, with every mesh and the baked light in one deflated file.
import fs from 'fs';
import crypto from 'crypto';
import v8 from 'v8';
import zlib from 'zlib';
import { MeshoptEncoder } from 'meshoptimizer';
import { join, move, norm, dot, clamp, mirror } from './core.mjs';
import { SET, bake, calm } from './light.mjs';
await MeshoptEncoder.ready;
const quick = process.argv.includes('draft'),
  t0 = Date.now(),
  log = [];
fs.mkdirSync('out/cache', { recursive: true });
const src = (...f) =>
  crypto
    .createHash('md5')
    .update(f.map((n) => fs.readFileSync(n)).join('') + quick)
    .digest('hex')
    .slice(0, 10);
async function keep(name, files, make) {
  const f = `out/cache/${name}-${src(...files)}.bin`;
  if (fs.existsSync(f)) return v8.deserialize(fs.readFileSync(f));
  const t = Date.now(),
    r = await make();
  for (const o of fs.readdirSync('out/cache')) if (o.startsWith(name + '-')) fs.rmSync('out/cache/' + o);
  fs.writeFileSync(f, v8.serialize(r));
  log.push(name + ' ' + (Date.now() - t) + 'ms');
  return r;
}
const F = await import('./figure.mjs'),
  B = F.dress(await keep('body', ['core.mjs', 'body.mjs'], async () => (await import('./body.mjs')).body(quick))),
  R = await keep('room', ['core.mjs', 'room.mjs'], async () => (await import('./room.mjs')).room(quick));
const { KNUCKLE } = await import('./body.mjs'),
  bare = (m) => ({ pos: m.pos, nor: m.nor, col: m.col, idx: m.idx });

// one list of parts; each mesh is reordered so that neighbours sit next to each other in the file
const parts = [],
  push = (name, o, group) => {
    let { mesh, mat, pivot } = o;
    {
      const tri = new Uint32Array(mesh.idx),
        [re, use] = MeshoptEncoder.reorderMesh(tri, true, false),
        g = {};
      for (const k of ['pos', 'nor', 'col']) {
        g[k] = new Float32Array(use * 3);
        for (let v = 0; v < re.length; v++)
          if (re[v] < use) for (let j = 0; j < 3; j++) g[k][re[v] * 3 + j] = mesh[k][v * 3 + j];
      }
      for (const [k, w] of [
        ['seen', 6],
        ['v', 1],
      ])
        if (mesh[k]) {
          g[k] = new Float32Array(use * w);
          for (let v = 0; v < re.length; v++)
            if (re[v] < use) for (let j = 0; j < w; j++) g[k][re[v] * w + j] = mesh[k][v * w + j];
        }
      mesh = { ...g, idx: tri };
    }
    parts.push({ name, mat, pivot, group, mesh, real: bare(mesh) });
  };
for (const n in R.parts) push(n, R.parts[n], R.parts[n].turns ? 3 : 0);
push('back', { mat: 'matte', mesh: await keep('chairback', ['figure.mjs'], F.chairBack) }, 0);
for (const n in B) push(n, B[n], 1);
push('hull', F.head, 2);
push('rims', F.rims, 2);
push('temples', F.temples, 2);

const ghosts = new Set(['lens', 'clear', 'glow', 'plain', 'rims', 'temples']),
  solid = parts.filter((p) => !ghosts.has(p.mat)),
  open = parts.filter((p) => p.mat === 'plain'),
  all = join([...solid, ...open].map((p) => p.real));
const set = {
  ...SET,
  lamp: { ...SET.lamp, ...R.lamp },
  screens: [
    { quad: R.laptop, col: [2.6, 3.3, 4.2], flip: 1 },
    { quad: R.monitor, col: [1.5, 2.0, 2.7], flip: 1 },
  ],
};
// the two far walls catch light but do not block it: the window is there
const E = await keep(
  'light',
  ['core.mjs', 'body.mjs', 'room.mjs', 'light.mjs', 'shape.mjs', 'figure.mjs', 'out/hull.bin'],
  () => bake(all, set, quick ? { rays: 100, bounces: 2 } : { rays: 196, bounces: 3 }),
);
const RANGE = [2.4, 2.4],
  bytes = [],
  put = (a) => bytes.push(Buffer.from(a.buffer, a.byteOffset, a.byteLength)),
  size = {};
const plane8 = (get, n) => {
    const o = new Uint8Array(n);
    let p = 0;
    for (let i = 0; i < n; i++) {
      const v = get(i) & 255;
      o[i] = (v - p) & 255;
      p = v;
    }
    put(o);
  },
  plane16 = (get, n) => {
    const lo = new Uint8Array(n),
      hi = new Uint8Array(n);
    let p = 0;
    for (let i = 0; i < n; i++) {
      const v = get(i),
        d = v - p,
        z = d < 0 ? -d * 2 - 1 : d * 2;
      lo[i] = z & 255;
      hi[i] = z >> 8;
      p = v;
    }
    put(lo);
    put(hi);
  };
const places = (P, n) => {
  const lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n * 3; i++) {
    lo[i % 3] = Math.min(lo[i % 3], P[i]);
    hi[i % 3] = Math.max(hi[i % 3], P[i]);
  }
  const s = Math.max(...[0, 1, 2].map((k) => hi[k] - lo[k])) || 1,
    Q = Math.min(32767, Math.max(255, Math.round(s / 0.004)));
  for (let k = 0; k < 3; k++) plane16((i) => Math.round(((P[i * 3 + k] - lo[k]) / s) * Q), n);
  return { lo: lo.map((v) => +v.toFixed(4)), s: +(s / Q).toFixed(8) };
};
const oct = (x, y, z) => {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z);
  let a = x / l,
    b = y / l;
  if (z < 0) {
    const t = (1 - Math.abs(b)) * (a < 0 ? -1 : 1);
    b = (1 - Math.abs(a)) * (b < 0 ? -1 : 1);
    a = t;
  }
  return [Math.round(a * 127), Math.round(b * 127)];
};
const code = (e, k) => clamp(Math.round(255 * Math.sqrt(Math.max(0, e) / RANGE[k < 3 ? 0 : 1])), 0, 255),
  out = [];
let at = 0;
const total = {};
let lap = 0;
const mark = (k) => {
  const n = bytes.reduce((s, b) => s + b.length, 0);
  size[k] = (size[k] || 0) + n - lap;
  lap = n;
};
for (const p of [...solid, ...open]) {
  p.from = at;
  at += p.mesh.pos.length / 3;
  if (p.mat !== 'figure')
    calm(
      E,
      p.real,
      p.from,
      p.mesh.pos.length / 3,
      p.mat === 'wall' || p.mat === 'plain' ? 5 : p.mat === 'skin' || p.mat === 'cloth' ? 4 : 2,
    );
}
for (const p of parts) {
  const m = p.mesh,
    n = m.pos.length / 3,
    lit = p.from !== undefined,
    h = { name: p.name, mat: p.mat, g: p.group, n, pivot: p.pivot };
  total[p.group] = (total[p.group] || 0) + n;
  {
    h.t = m.idx.length / 3;
    Object.assign(h, places(m.pos, n));
    mark('positions');
    const O = Array.from({ length: n }, (_, i) => oct(m.nor[i * 3], m.nor[i * 3 + 1], m.nor[i * 3 + 2]));
    plane8((i) => O[i][0], n);
    plane8((i) => O[i][1], n);
    mark('normals');
    const one = m.col.every((v, i) => Math.abs(v - m.col[i % 3]) < 1 / 512);
    if (one) h.c = [0, 1, 2].map((k) => Math.round(m.col[k] * 255));
    else for (let k = 0; k < 3; k++) plane8((i) => Math.round(m.col[i * 3 + k] * 255), n);
    mark('colours');
  }
  if (m.v) {
    h.v = 1;
    plane8((i) => Math.round(m.v[i] * 255), n);
  }
  if (lit) {
    h.lit = 1;
    for (let k = 0; k < 6; k++)
      plane8((i) => (m.seen ? Math.round(m.seen[i * 6 + k] * 255) : code(E[(p.from + i) * 6 + k], k)), n);
  }
  mark('light');
  {
    const o = [];
    let top = 0;
    for (const v of m.idx) {
      let c = top - v;
      if (!c) top++;
      while (c > 127) {
        o.push((c & 127) | 128);
        c >>= 7;
      }
      o.push(c);
    }
    h.i = o.length;
    put(new Uint8Array(o));
    mark('triangles');
  }
  out.push(h);
}
const f4 = (a) => a.map((v) => (Array.isArray(v) ? f4(v) : +v.toFixed(4))),
  info = {
    figure: F.info,
    knuckle: KNUCKLE,
    range: RANGE,
    sun: {
      dir: f4(set.sun.dir),
      kx: f4(set.sun.kx),
      ky: f4(set.sun.ky),
      col: set.sun.col,
      win: set.sun.win,
      bars: set.sun.bars,
      rail: set.sun.rail,
      bar: set.sun.bar,
      soft: set.sun.soft,
    },
    lamp: {
      at: f4(set.lamp.at),
      dir: f4(set.lamp.dir),
      col: set.lamp.col,
      inner: set.lamp.inner,
      outer: set.lamp.outer,
    },
    laptop: f4(R.laptop),
    monitor: f4(R.monitor),
    parts: out,
  };
let head = Buffer.from(JSON.stringify(info));
const len = Buffer.alloc(4);
len.writeUInt32LE(head.length);
const raw = Buffer.concat([len, head, ...bytes]),
  z = zlib.deflateRawSync(raw, { level: 9, memLevel: 9 });
fs.writeFileSync(quick ? 'out/draft.bin' : '../room.bin', z);
let mx = [0, 0];
for (let i = 0; i < E.length; i++) mx[i % 6 < 3 ? 0 : 1] = Math.max(mx[i % 6 < 3 ? 0 : 1], E[i]);
console.log(
  'raw',
  raw.length,
  'packed',
  z.length,
  '| points: room',
  total[0],
  'body',
  total[1],
  'head',
  total[2],
  '| max light',
  mx.map((v) => v.toFixed(2)).join(' '),
  '|',
  Object.entries(size)
    .map(([k, v]) => k + ' ' + (v / 1024).toFixed(0) + 'k')
    .join(', '),
  '|',
  log.join(', '),
  '|',
  Date.now() - t0,
  'ms',
);
