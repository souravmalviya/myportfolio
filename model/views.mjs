// lines the sheet's views up with the shape: atlas.png (five views, side by side), and for each point which view can see it
import fs from 'fs';
import v8 from 'v8';
import sharp from 'sharp';
import { norm, sub, dot, clamp, smooth } from './core.mjs';
import { bend, toRoom, toSheet, home, EYE } from './shape.mjs';
import { raster } from './raster.mjs';
import { spread } from './cut.mjs';
const S = 512,
  N = S * S;
export const hull = v8.deserialize(fs.readFileSync('out/hull.bin')),
  n = hull.pos.length / 3;
export const P = new Float32Array(n * 3),
  R = new Float32Array(n * 3),
  idx = hull.idx;
for (let i = 0; i < n; i++) {
  const p = bend([hull.pos[i * 3], hull.pos[i * 3 + 1], hull.pos[i * 3 + 2]]);
  P.set(p, i * 3);
  R.set(toRoom(p), i * 3);
}
export const nor = new Float32Array(n * 3);
{
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((j) => P[idx[t + k] * 3 + j])),
      u = sub(b, a),
      v = sub(c, a),
      g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) nor[idx[t + k] * 3 + j] += g[j];
  }
  let s = 0;
  for (let i = 0; i < n; i++) {
    const g = norm([nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]]);
    nor.set(g, i * 3);
    s += g[0] * hull.nor[i * 3] + g[1] * hull.nor[i * 3 + 1] + g[2] * hull.nor[i * 3 + 2];
  }
  if (s < 0) for (let i = 0; i < n * 3; i++) nor[i] = -nor[i];
}
const C = [0, 160, 10],
  dF = norm(sub(toSheet(EYE), C)),
  q = Math.PI / 6;
export const VIEWS = [
  { name: 'F', dir: dF, at: (p) => home(toRoom(p)) },
  {
    name: 'Q',
    tile: 'Q',
    dir: [-Math.sin(q), 0, Math.cos(q)],
    at: ([X, Y, Z]) => [258 + 0.841 * X + 0.483 * Z, Y + 5],
  }, // camera at the visitor's left
  { name: 'P', tile: 'Q', dir: [Math.sin(q), 0, Math.cos(q)], at: ([X, Y, Z]) => [258 - 0.841 * X + 0.483 * Z, Y + 5] }, // the same picture, mirrored
  { name: 'L', tile: 'L', dir: [1, 0, 0], at: ([X, Y, Z]) => [290 - Z, Y] },
  { name: 'R', tile: 'R', dir: [-1, 0, 0], at: ([X, Y, Z]) => [225 + Z, Y - 1] },
  { name: 'B', tile: 'B', dir: [0, 0, -1], at: ([X, Y, Z]) => [261.5 - X, Y] },
];
const get = (A, i, k = 3) => [A[i * 3], A[i * 3 + 1], A[i * 3 + 2]];
// ---- who sees what
export const seen = VIEWS.map((v) => {
  const k = v.name === 'F' ? 0.6 : 1,
    o = v.name === 'F' ? [850, 20] : [0, 0],
    W = 512,
    r = raster(
      P,
      idx,
      (p) => {
        const a = v.at(p);
        return [(a[0] - o[0]) * k + (v.name === 'F' ? 60 : 0), (a[1] - o[1]) * k, -dot(sub(p, C), v.dir)];
      },
      W,
      W,
    ),
    s = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = get(P, i),
      a = v.at(p),
      x = Math.round((a[0] - o[0]) * k + (v.name === 'F' ? 60 : 0) - 0.5),
      y = Math.round((a[1] - o[1]) * k - 0.5),
      z = -dot(sub(p, C), v.dir),
      f = dot(get(nor, i), v.dir);
    let c = 0,
      m = 0;
    for (let b = -1; b <= 1; b++)
      for (let d = -1; d <= 1; d++) {
        const X = x + d,
          Y = y + b;
        if (X < 0 || Y < 0 || X >= W || Y >= W) continue;
        m++;
        if (z < r.Z[Y * W + X] + 4 + 5 * (1 - Math.max(0, f))) c++;
      }
    s[i] = (m ? c / m : 0) * smooth(-0.06, 0.1, f);
  }
  let a = s;
  const near = Array.from({ length: n }, () => []);
  for (let t = 0; t < idx.length; t += 3) for (let j = 0; j < 3; j++) near[idx[t + j]].push(idx[t + ((j + 1) % 3)]);
  for (let pass = 0; pass < 2; pass++) {
    const b = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let u = 0,
        lo = a[i];
      for (const j of near[i]) {
        u += a[j];
        lo = Math.min(lo, a[j]);
      }
      b[i] = pass ? (a[i] + u) / (1 + near[i].length) : (lo + a[i]) / 2;
    }
    a = b;
  }
  return a;
});
// ---- the same places in 2.png and in the views
const both = {
  // [2.png, three-quarter from the left, mirrored one from the right, left profile, right profile]
  irisL: [[1057, 285.3], [278, 192], [172, 193], , [331, 185]],
  irisR: [
    [1157.7, 295],
    [339, 193],
    [233, 192],
    [186, 186],
  ],
  outL: [[1035, 285], [259, 193], , , [320, 184]],
  outR: [[1181, 297], , [252, 193], [200, 185]],
  inL: [
    [1080, 293],
    [292, 197],
    [182, 196],
  ],
  inR: [
    [1137, 297],
    [329, 196],
    [219, 197],
  ],
  browL: [
    [1020, 262],
    [248, 173],
    [155, 170],
  ],
  browLm: [
    [1060, 243],
    [280, 161],
    [166, 162],
  ],
  browLi: [
    [1096, 252],
    [309, 166],
    [181, 170],
  ],
  browRi: [
    [1136, 253],
    [330, 170],
    [202, 166],
  ],
  browRm: [
    [1155, 250],
    [345, 162],
    [231, 161],
  ],
  browR: [
    [1200, 277],
    [356, 170],
    [263, 173],
  ],
  tip: [
    [1107, 350],
    [331, 234],
    [180, 234],
    [136, 226],
    [380, 222],
  ],
  wingL: [
    [1074, 355],
    [294, 237],
    [174, 238],
  ],
  wingR: [
    [1138, 360],
    [337, 238],
    [217, 237],
  ],
  base: [
    [1105, 370],
    [316, 247],
    [195, 247],
    [150, 237],
    [367, 235],
  ],
  beardL: [
    [1042, 393],
    [272, 268],
    [172, 265],
  ],
  beardR: [
    [1154, 400],
    [339, 265],
    [239, 268],
  ],
  beard: [
    [1101, 377],
    [316, 254],
    [195, 254],
    [153, 246],
    [366, 243],
  ],
  lipL: [[1060, 390], [280, 266], [178, 266], , [338, 257]],
  lipR: [
    [1139, 398],
    [333, 266],
    [231, 266],
    [180, 259],
  ],
  line: [
    [1101.7, 399.5],
    [315, 270],
    [196, 270],
    [158, 261],
    [359, 257],
  ],
  under: [
    [1102, 413],
    [312, 282],
    [199, 282],
    [160, 272],
    [357, 270],
  ],
  patch: [
    [1096, 434],
    [311, 296],
    [200, 296],
    [165, 282],
    [352, 282],
  ],
  chin: [
    [1098, 462],
    [300, 320],
    [211, 320],
    [178, 311],
    [337, 309],
  ],
  earL: [[962, 300], [150, 197], , , [197, 195]],
  lobeL: [[984, 347], [181, 242], , , [235, 239]],
  earR: [[1227, 312], , [361, 197], [322, 195]],
  lobeR: [[1203, 364], , [330, 242], [286, 238]],
};
const front = raster(
  P,
  idx,
  (p) => {
    const a = home(toRoom(p));
    return [(a[0] - 880) * 1, a[1] - 20, a[2]];
  },
  460,
  520,
);
const place = ([x, y]) => {
  for (let r = 0; r < 26; r++)
    for (let k = 0; k < Math.max(1, r * 8); k++) {
      const g = (k / Math.max(1, r * 8)) * 2 * Math.PI,
        X = Math.round(x - 880.5 + r * Math.cos(g)),
        Y = Math.round(y - 20.5 + r * Math.sin(g)),
        i = Y * 460 + X;
      if (front.T[i] >= 0) return [front.at(P, i), r];
    }
  return [null, 99];
};
const spots = Object.fromEntries(Object.entries(both).map(([k, v]) => [k, place(v[0])]));
export const warps = VIEWS.map((v, vi) => {
  if (!vi || v.name === 'B') return null;
  const list = [];
  for (const k in both) {
    const to = both[k][vi];
    if (!to || !spots[k][0]) continue;
    const u = v.at(spots[k][0]),
      t = v.name === 'P' ? [S - 1 - to[0], to[1]] : to;
    list.push({ k, u, d: [t[0] - u[0], t[1] - u[1]], w: [0, 0] });
  }
  const sig = 15,
    field = (x, y, key) => {
      let a = 0,
        b = 0,
        w = 0.25;
      for (const l of list) {
        const g = Math.exp(-((x - l.u[0]) ** 2 + (y - l.u[1]) ** 2) / (2 * sig * sig));
        w += g;
        a += g * l[key][0];
        b += g * l[key][1];
      }
      return [a / w, b / w];
    };
  for (const l of list) l.w = l.d.slice();
  for (let r = 0; r < 60; r++) {
    const f = list.map((l) => field(...l.u, 'w'));
    list.forEach((l, i) => {
      l.w[0] += 0.7 * (l.d[0] - f[i][0]);
      l.w[1] += 0.7 * (l.d[1] - f[i][1]);
    });
  }
  return (x, y) => field(x, y, 'w');
});
// ---- colours like 2.png's: measured where the sheet's own front view and 2.png show the same spot
const fig = await sharp('out/bare-F.png').ensureAlpha().raw().toBuffer(),
  FW = 840;
const sheetF = (() => {
    const b = fs.readFileSync('out/mat-F.bin');
    return {
      A: new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + N * 4)),
      C: new Float32Array(b.buffer.slice(b.byteOffset + N * 4, b.byteOffset + N * 16)),
    };
  })(),
  ortho = raster(P, idx, ([X, Y, Z]) => [276 + X, Y, -Z], S, S);
const rat = { skin: [[], [], []], dark: [[], [], []] };
for (let y = 60; y < 330; y += 2)
  for (let x = 150; x < 400; x += 2) {
    const i = y * S + x;
    if (ortho.T[i] < 0 || sheetF.A[i] < 1) continue;
    const h = home(toRoom(ortho.at(P, i))),
      j = (Math.round(h[1] - 48.5) * FW + Math.round(h[0] - 660.5)) * 4;
    if (fig[j + 3] < 255) continue;
    const a = [0, 1, 2].map((k) => sheetF.C[i * 3 + k]),
      b = [fig[j], fig[j + 1], fig[j + 2]],
      skin = (c) => c[0] > 150 && c[0] - c[2] > 60,
      dark = (c) => Math.max(...c) < 62;
    const to = skin(a) && skin(b) ? rat.skin : dark(a) && dark(b) && y < 130 ? rat.dark : null;
    if (to) for (let k = 0; k < 3; k++) to[k].push(b[k] / Math.max(4, a[k]));
  }
const mid = (a) => a.sort((x, y) => x - y)[a.length >> 1],
  gain = { skin: rat.skin.map(mid), dark: rat.dark.map(mid) };
// ---- the atlas: 300 x 384 for each view
export const TW = 300,
  TH = 384;
const OX = { Q: 120, P: 120, L: 112, R: 100, B: 112 };
export const off = OX;
const strip = new Float32Array(TW * 5 * TH * 3);
// beyond its outline each view goes on as if mirrored there, so the shape may be a little larger than the picture
const beyond = (E, inside) => {
  const D2 = new Float32Array(N).fill(1e9),
    from = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++)
    if (inside[i]) {
      D2[i] = 0;
      from[i] = i;
    }
  const near = (i, j, x, y) => {
    if (from[j] < 0) return;
    const f = from[j],
      d = (x - (f % S)) ** 2 + (y - ((f / S) | 0)) ** 2;
    if (d < D2[i]) {
      D2[i] = d;
      from[i] = f;
    }
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 1; y < S - 1; y++)
      for (let x = 1; x < S - 1; x++) {
        const i = y * S + x;
        near(i, i - 1, x, y);
        near(i, i - S, x, y);
        near(i, i - S - 1, x, y);
        near(i, i - S + 1, x, y);
      }
    for (let y = S - 2; y > 0; y--)
      for (let x = S - 2; x > 0; x--) {
        const i = y * S + x;
        near(i, i + 1, x, y);
        near(i, i + S, x, y);
        near(i, i + S + 1, x, y);
        near(i, i + S - 1, x, y);
      }
  }
  const O = new Float32Array(N * 3);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      let j = i;
      if (!inside[i] && from[i] >= 0) {
        const f = from[i],
          fx = f % S,
          fy = (f / S) | 0,
          d = Math.sqrt(D2[i]),
          m = Math.min(1, 26 / Math.max(d, 1));
        let k = 1;
        j = f;
        while (k > 0.05) {
          const X = clamp(Math.round(fx + (fx - x) * m * k), 0, S - 1),
            Y = clamp(Math.round(fy + (fy - y) * m * k), 0, S - 1),
            q = Y * S + X;
          if (inside[q]) {
            j = q;
            break;
          }
          k -= 0.15;
        }
      }
      for (let k = 0; k < 3; k++) O[i * 3 + k] = E[j * 3 + k];
    }
  return O;
};
const worn = (A, r) => {
  let a = A;
  for (let p = 0; p < r; p++) {
    const o = new Uint8Array(N);
    for (let i = S + 1; i < N - S - 1; i++) o[i] = a[i] && a[i - 1] && a[i + 1] && a[i - S] && a[i + S] ? 1 : 0;
    a = o;
  }
  return a;
};
const clean = {};
for (const t of ['Q', 'L', 'R', 'B']) {
  const b = fs.readFileSync(`out/mat-${t}.bin`),
    A = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + N * 4));
  let E;
  if (t === 'B') E = new Float32Array(b.buffer.slice(b.byteOffset + N * 4, b.byteOffset + N * 16));
  else {
    const e = fs.readFileSync(`out/bare-${t}.bin`);
    E = new Float32Array(e.buffer.slice(e.byteOffset, e.byteOffset + N * 12));
  }
  let inside = new Uint8Array(N);
  for (let i = 0; i < N; i++)
    inside[i] = A[i] > 0.97 && !(E[i * 3 + 1] > 0.715 * E[i * 3] && E[i * 3] - E[i * 3 + 2] > 32) ? 1 : 0; // nothing of the yellow wall; the far lens, seen past the face, is not part of the head
  if (t === 'Q') for (let y = 172; y < 236; y++) for (let x = 353; x < S; x++) inside[y * S + x] = 0;
  if (t === 'L')
    for (let y = 160; y < 204; y++)
      for (let x = 0; x < (y < 190 ? 158 : 158 - (y - 190) * 0.75); x++) inside[y * S + x] = 0;
  if (t === 'R')
    for (let y = 160; y < 202; y++)
      for (let x = y < 188 ? 358 : 358 + (y - 188) * 0.75; x < S; x++) inside[y * S + (x | 0)] = 0;
  const dark = new Uint8Array(N),
    thin = worn(inside, 1),
    thick = worn(inside, 8);
  for (let i = 0; i < N; i++) {
    const y = (i / S) | 0;
    dark[i] =
      y < 150 ||
      (t === 'B' && y < 292 && !(y > 168 && y < 250 && (i % S < 196 || i % S > 329))) ||
      (t === 'L' && i % S > 330 && y < 285) ||
      (t === 'R' && i % S < 185 && y < 285) ||
      (t === 'Q' && i % S < 200 && y < 275 && y > 245)
        ? 1
        : 0;
    inside[i] = dark[i] ? thick[i] : thin[i];
  }
  for (let i = 0; i < N; i++) if (dark[i] && ((i / S) | 0) < 128 && E[i * 3] - E[i * 3 + 2] > 30) inside[i] = 0;
  E = beyond(E, inside);
  for (let i = 0; i < N; i++) {
    const l = Math.max(E[i * 3], E[i * 3 + 1], E[i * 3 + 2]),
      m = dark[i] * smooth(112, 84, l) * 0.8;
    if (m) for (let k = 0; k < 3; k++) E[i * 3 + k] += (l * [1, 0.8, 0.77][k] - E[i * 3 + k]) * m;
  }
  const HAIR = [31.1, 23.2, 22.2],
    mean = [0, 0, 0];
  let c = 0;
  for (let i = 0; i < N; i++)
    if (dark[i] && inside[i] && Math.max(E[i * 3], E[i * 3 + 1], E[i * 3 + 2]) < 110) {
      c++;
      for (let k = 0; k < 3; k++) mean[k] += E[i * 3 + k];
    }
  const tone = mean.map((v, k) => HAIR[k] / (v / c)); // as dark and as warm as the hair in 2.png
  for (let i = 0; i < N; i++) {
    const l = Math.max(E[i * 3], E[i * 3 + 1], E[i * 3 + 2]),
      s = smooth(60, 150, l);
    for (let k = 0; k < 3; k++)
      E[i * 3 + k] = Math.min(255, E[i * 3 + k] * ((dark[i] ? tone[k] : 1) * (1 - s) + gain.skin[k] * s));
  }
  clean[t] = E;
}
const cubic = (t) => {
  const a = Math.abs(t);
  return a < 1 ? 1.5 * a ** 3 - 2.5 * a * a + 1 : a < 2 ? -0.5 * a ** 3 + 2.5 * a * a - 4 * a + 2 : 0;
};
VIEWS.slice(1).forEach((v, k) => {
  const E = clean[v.tile],
    w = warps[k + 1];
  for (let y = 0; y < TH; y++)
    for (let x = 0; x < TW; x++) {
      const X = x + 0.5 + OX[v.name],
        Y = y + 0.5,
        d = w ? w(X, Y) : [0, 0],
        sx = clamp(X + d[0] - 0.5, 1, S - 3),
        sy = clamp(Y + d[1] - 0.5, 1, S - 3),
        ix = Math.floor(sx),
        iy = Math.floor(sy),
        o = [0, 0, 0];
      for (let b = -1; b < 3; b++)
        for (let a = -1; a < 3; a++) {
          const g = cubic(ix + a - sx) * cubic(iy + b - sy),
            j = ((iy + b) * S + ix + a) * 3;
          for (let c = 0; c < 3; c++) o[c] += E[j + c] * g;
        }
      for (let c = 0; c < 3; c++) strip[(y * TW * 5 + k * TW + x) * 3 + c] = clamp(o[c], 0, 255);
    }
});
export { strip, fig };
if (process.argv[1].endsWith('views.mjs'))
  await sharp(Buffer.from(strip.map(Math.round)), { raw: { width: TW * 5, height: TH, channels: 3 } })
    .png()
    .toFile('out/atlas.png');
