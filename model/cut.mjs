// Cuts the six views out of views.webp, the sheet: out/mat-<name>.bin, with how much of each pixel is the head, and clean colours.
import sharp from 'sharp';
import fs from 'fs';
export const TILES = { F: [0, 0], Q: [1024, 0], L: [0, 512], R: [512, 512], B: [1024, 512] },
  S = 512,
  N = S * S;
const at = (x, y) => y * S + x,
  clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)),
  smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
const box = (src, r) => {
  const t = new Float32Array(N),
    o = new Float32Array(N);
  for (let y = 0; y < S; y++) {
    let s = 0;
    for (let x = -r; x < S; x++) {
      if (x + r < S) s += src[at(x + r, y)];
      if (x - r - 1 >= 0) s -= src[at(x - r - 1, y)];
      if (x >= 0) t[at(x, y)] = s;
    }
  }
  for (let x = 0; x < S; x++) {
    let s = 0;
    for (let y = -r; y < S; y++) {
      if (y + r < S) s += t[at(x, y + r)];
      if (y - r - 1 >= 0) s -= t[at(x, y - r - 1)];
      if (y >= 0) o[at(x, y)] = s;
    }
  }
  return o;
};
export function spread(data, sure) {
  // colours of the sure places, pulled into the others
  let c = new Float32Array(N * 3),
    w = new Float32Array(N);
  for (let i = 0; i < N; i++)
    if (sure[i]) {
      w[i] = 1;
      for (let k = 0; k < 3; k++) c[i * 3 + k] = data[i * 3 + k];
    }
  const L = [];
  let lw = S;
  while (lw > 2) {
    L.push([c, w, lw]);
    const n = lw >> 1,
      nc = new Float32Array(n * n * 3),
      nn = new Float32Array(n * n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let s = 0;
        const j = y * n + x;
        for (const [dx, dy] of [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ]) {
          const q = (y * 2 + dy) * lw + x * 2 + dx;
          s += w[q];
          for (let k = 0; k < 3; k++) nc[j * 3 + k] += c[q * 3 + k] * w[q];
        }
        if (s > 0) for (let k = 0; k < 3; k++) nc[j * 3 + k] /= s;
        nn[j] = Math.min(1, s);
      }
    c = nc;
    w = nn;
    lw = n;
  }
  L.push([c, w, lw]);
  for (let l = L.length - 2; l >= 0; l--) {
    const [a, aw, n1] = L[l],
      [b, , n2] = L[l + 1];
    for (let y = 0; y < n1; y++)
      for (let x = 0; x < n1; x++) {
        const j = y * n1 + x,
          m = aw[j];
        if (m >= 1) continue;
        const fx = clamp((x - 0.5) / 2, 0, n2 - 1.001),
          fy = clamp((y - 0.5) / 2, 0, n2 - 1.001),
          ix = fx | 0,
          iy = fy | 0,
          u = fx - ix,
          v = fy - iy;
        for (let k = 0; k < 3; k++) {
          const B = (p, q) => b[((iy + q) * n2 + ix + p) * 3 + k];
          a[j * 3 + k] =
            a[j * 3 + k] * m +
            ((B(0, 0) * (1 - u) + B(1, 0) * u) * (1 - v) + (B(0, 1) * (1 - u) + B(1, 1) * u) * v) * (1 - m);
        }
        aw[j] = 1;
      }
  }
  return L[0][0];
}
export async function mat(name) {
  const [ox, oy] = TILES[name],
    raw = await sharp('views.webp').removeAlpha().extract({ left: ox, top: oy, width: S, height: S }).raw().toBuffer(),
    wall = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const [r, g, b] = [raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]];
    if (r > 190 && b / r < 0.31 && g / r > 0.7 && g / r < 0.9) wall[i] = 1;
  }
  const n1 = box(wall, 1),
    n2 = box(wall, 2),
    out = new Uint8Array(N),
    ins = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (n1[i] >= 9) out[i] = 1;
    else if (n2[i] === 0) ins[i] = 1;
  }
  const Bg = spread(raw, out),
    Fg = spread(raw, ins),
    A = new Float32Array(N),
    C = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    let a = ins[i] ? 1 : 0;
    if (!ins[i] && !out[i]) {
      let n = 0,
        d = 0;
      for (let k = 0; k < 3; k++) {
        const f = Fg[i * 3 + k] - Bg[i * 3 + k];
        n += (raw[i * 3 + k] - Bg[i * 3 + k]) * f;
        d += f * f;
      }
      a = smooth(0.03, 0.97, n / d);
    }
    A[i] = a;
    const t = smooth(0.3, 0.9, a);
    for (let k = 0; k < 3; k++) {
      const own = a > 0.02 ? (raw[i * 3 + k] - (1 - a) * Bg[i * 3 + k]) / a : 0;
      C[i * 3 + k] = clamp(Fg[i * 3 + k] * (1 - t) + own * t, 0, 255);
    }
  }
  const keep = box(
    A.map((v) => (v > 0.5 ? 1 : 0)),
    4,
  );
  for (let i = 0; i < N; i++) if (keep[i] < 3) A[i] = 0;
  return { A, C, raw };
}
if (process.argv[1].endsWith('cut.mjs'))
  for (const n of Object.keys(TILES)) {
    const { A, C } = await mat(n);
    fs.writeFileSync(`out/mat-${n}.bin`, Buffer.concat([Buffer.from(A.buffer), Buffer.from(C.buffer)]));
  }
