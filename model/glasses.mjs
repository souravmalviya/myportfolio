// Takes the glasses off: out/bare-F.png is front.webp without them, out/glass.png only the glasses, out/bare-<name>.bin the views without.
import fs from 'fs';
import sharp from 'sharp';
import { spread } from './cut.mjs';
import { clamp, smooth } from './core.mjs';
const S = 512,
  N = S * S;
const poly = (l) => 'M' + l.map((p) => p.join(' ')).join('L') + 'Z',
  draw = async (body, ox = 0, oy = 0) => {
    const b = await sharp(
        Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#000"/><g transform="translate(${-ox} ${-oy})">${body}</g></svg>`,
        ),
      )
        .removeAlpha()
        .raw()
        .toBuffer(),
      o = new Float32Array(N);
    for (let i = 0; i < N; i++) o[i] = b[i * 3] / 255;
    return o;
  };
const shape = (g, grow) => {
  const s = Math.abs(grow) * 2,
    c = grow > 0 ? '#fff' : '#000';
  return (
    g.solid
      .map((p) => `<path d="${poly(p)}" fill="#fff" stroke="${c}" stroke-width="${s}" stroke-linejoin="round"/>`)
      .join('') +
    g.open
      .map(
        (p) =>
          `<path d="${poly(p)}" fill="#000"/><path d="${poly(p)}" fill="none" stroke="${c}" stroke-width="${s}" stroke-linejoin="round"/>`,
      )
      .join('') +
    (g.also || []).map((p) => `<path d="${poly(p)}" fill="#fff"/>`).join('')
  );
};
const F = {
    solid: [
      [
        [996, 266.5],
        [1020, 264.5],
        [1045, 264.5],
        [1065, 267.5],
        [1085, 274.5],
        [1097, 281],
        [1110, 283],
        [1125, 283],
        [1140, 278],
        [1165, 276],
        [1190, 278.5],
        [1215, 285.5],
        [1229.5, 288.5],
        [1229.5, 299],
        [1219, 303],
        [1213, 313],
        [1207, 328],
        [1197, 341],
        [1183, 349],
        [1168, 351],
        [1152, 348],
        [1138, 338],
        [1128, 323],
        [1122, 306],
        [1120, 296],
        [1113, 293],
        [1106, 294.5],
        [1099, 308],
        [1092, 321],
        [1082, 332],
        [1068, 339.5],
        [1050, 341.5],
        [1032, 338.5],
        [1017, 328],
        [1009, 312],
        [1004, 296],
        [1002, 284],
        [996, 281],
      ],
    ],
    open: [
      [
        [1011, 292],
        [1012.5, 281],
        [1021, 274],
        [1040, 270.5],
        [1058, 271.5],
        [1075, 277.5],
        [1088, 286.5],
        [1095, 297],
        [1094, 308],
        [1087, 320],
        [1075, 331],
        [1058, 336.5],
        [1042, 336],
        [1027, 329],
        [1017, 316],
        [1012, 302],
      ],
      [
        [1130, 306],
        [1130.5, 293],
        [1141, 284],
        [1158, 281],
        [1180, 281.5],
        [1198, 285.5],
        [1209, 293.5],
        [1211, 305],
        [1206, 320],
        [1196, 334],
        [1182, 343],
        [1168, 345],
        [1152, 341],
        [1139, 330],
        [1132, 317],
      ],
    ],
  },
  WIDE = {
    solid: [
      [
        [996, 266.5],
        [1020, 264.5],
        [1045, 264.5],
        [1065, 267.5],
        [1085, 274.5],
        [1097, 281],
        [1110, 283],
        [1125, 283],
        [1140, 278],
        [1165, 276],
        [1190, 278.5],
        [1215, 285.5],
        [1229.5, 288.5],
        [1229.5, 299],
        [1219, 303],
        [1215.5, 314],
        [1210, 329.5],
        [1199.5, 343.5],
        [1184.5, 351.5],
        [1168, 353],
        [1151, 350],
        [1136, 340.5],
        [1125.5, 324.5],
        [1120, 308],
        [1119.5, 299],
        [1113, 296],
        [1106, 297.5],
        [1099, 309],
        [1092, 321],
        [1082, 332],
        [1068, 339.5],
        [1050, 341.5],
        [1030, 340.5],
        [1013.5, 330],
        [1006, 313],
        [1002, 297],
        [1000.5, 284],
        [996, 281],
      ],
    ],
    open: [
      [
        [1011, 292],
        [1012.5, 281],
        [1021, 274],
        [1040, 270.5],
        [1058, 271.5],
        [1075, 277.5],
        [1088, 286.5],
        [1095, 297],
        [1094, 308],
        [1087, 320],
        [1075, 331],
        [1058, 336.5],
        [1042, 336],
        [1027, 329],
        [1017, 316],
        [1012, 302],
      ],
      [
        [1130, 306],
        [1130.5, 293],
        [1141, 284],
        [1158, 281],
        [1180, 281.5],
        [1198, 285.5],
        [1209, 293.5],
        [1211, 305],
        [1206, 320],
        [1196, 334],
        [1182, 343],
        [1168, 345],
        [1152, 341],
        [1139, 330],
        [1132, 317],
      ],
    ],
  };
const Q = {
  solid: [
    [
      [180, 175],
      [205, 175],
      [249, 179.5],
      [262, 177],
      [280, 175.5],
      [295, 177.5],
      [307, 182.5],
      [313, 185.5],
      [326, 185.5],
      [333, 180.5],
      [345, 177],
      [358, 177],
      [370, 179.5],
      [381, 181.5],
      [381, 190.5],
      [376, 194],
      [374, 204],
      [369, 216],
      [361, 225],
      [350, 228.5],
      [342, 228.5],
      [335, 224],
      [329.5, 214],
      [324, 202],
      [321, 194.5],
      [316, 193.5],
      [313, 197],
      [311, 205],
      [305, 215],
      [297, 223],
      [287, 228],
      [277, 228.5],
      [266, 226.5],
      [257, 219],
      [253, 208],
      [251, 196],
      [249, 189.5],
      [240, 187.5],
      [180, 180],
    ],
  ],
  open: [
    [
      [258, 191],
      [261, 184.5],
      [270, 181.5],
      [285, 180.5],
      [298, 183],
      [307, 188.5],
      [309, 195],
      [306, 204],
      [301, 212],
      [293, 219],
      [283, 224],
      [272, 224.5],
      [263, 221],
      [258, 212],
      [257, 200],
    ],
    [
      [331, 196],
      [333, 189],
      [342, 183.5],
      [352, 181.5],
      [352, 223],
      [349, 224],
      [342, 222],
      [336, 214],
      [332, 204],
    ],
  ],
  also: [
    [
      [293, 221],
      [303, 211],
      [309, 196],
      [304, 197],
      [299, 210],
    ],
    [
      [352.5, 176],
      [390, 176],
      [390, 234],
      [351, 234],
      [352, 215],
      [351, 197],
      [353, 184],
    ],
  ],
};
const L = {
  solid: [
    [
      [157, 169],
      [165, 166],
      [175, 165.5],
      [184, 167],
      [240, 167],
      [270, 167.5],
      [291, 171],
      [291, 174],
      [270, 176.5],
      [240, 177.5],
      [200, 177],
      [184, 177],
      [184, 190],
      [183.5, 205],
      [180, 214],
      [173, 218],
      [165, 216],
      [159, 205],
      [156, 190],
      [155, 178],
    ],
  ],
  open: [
    [
      [160.5, 180],
      [161.5, 173.5],
      [167, 170],
      [174, 170],
      [178, 174.5],
      [180, 190],
      [179.5, 203],
      [176, 211.5],
      [171, 213.5],
      [166, 209],
      [162, 198],
    ],
  ],
  also: [
    [
      [138, 164],
      [157, 166],
      [157, 190],
      [151, 197],
      [147, 203],
      [138, 203],
    ],
  ],
};
const R = {
  solid: [
    [
      [334, 166],
      [342, 165],
      [350, 164],
      [358, 167.5],
      [361, 180],
      [358.5, 195],
      [353, 209],
      [346, 217],
      [337, 213],
      [333, 202],
      [332, 190],
      [332, 177],
      [262, 177],
      [233, 175],
      [233, 171],
      [262, 167],
    ],
  ],
  open: [
    [
      [340.5, 176],
      [344, 169.5],
      [350, 168],
      [355, 172],
      [357, 182],
      [355, 195],
      [350, 207],
      [345, 213],
      [340.5, 210],
      [338, 200],
      [339, 186],
    ],
  ],
  also: [
    [
      [359, 166],
      [375, 163],
      [375, 202],
      [367, 200],
      [363, 192],
      [360, 185],
    ],
  ],
};
// ---- 2.png: the glasses as a layer of their own
const OX = 860,
  OY = 60,
  fig = await sharp('front.webp').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
if (fig.info.width !== 840) throw Error('size ' + fig.info.width);
const fd = fig.data,
  px = new Float32Array(N * 3),
  al = new Float32Array(N * 3); // premultiplied
for (let y = 0; y < S; y++)
  for (let x = 0; x < S; x++) {
    const j = ((y + OY - 48) * 840 + x + OX - 660) * 4,
      i = y * S + x,
      a = fd[j + 3] / 255;
    for (let k = 0; k < 3; k++) {
      px[i * 3 + k] = fd[j + k] * a;
      al[i * 3 + k] = a * 255;
    }
  }
const big = await draw(shape(WIDE, 2.6), OX, OY),
  core = await draw(shape(F, -0.9), OX, OY),
  wide = await draw(shape(WIDE, -0.9), OX, OY),
  sure = new Uint8Array(N);
for (let i = 0; i < N; i++) sure[i] = big[i] < 0.04 ? 1 : 0;
const soften = (() => {
  const o = new Float32Array(N);
  for (let y = 3; y < S - 3; y++)
    for (let x = 3; x < S - 3; x++) {
      let s = 0;
      for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) s += wide[(y + b) * S + x + a];
      o[y * S + x] = s / 25;
    }
  return o;
})();
const bc = spread(px, sure),
  ba = spread(al, sure),
  out = Buffer.from(fd),
  GW = 280,
  GH = 112,
  GX = 965,
  GY = 251,
  glass = Buffer.alloc(GW * GH * 4);
let worst = 0,
  sum = 0,
  cnt = 0;
const cover = new Float32Array(N);
for (const pass of [0, 1])
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      if (big[i] < 0.04) continue;
      const m = smooth(0.04, 0.6, big[i]),
        Bs = (al[i * 3] * (1 - m) + ba[i * 3] * m) / 255,
        Ba = x + OX > 1200 ? Bs * (1 - m) + smooth(0.42, 0.7, Bs) * m : Bs,
        B = [0, 1, 2].map((k) => (px[i * 3 + k] * (1 - m) + bc[i * 3 + k] * m) * (Bs > 0.004 ? Ba / Bs : 0)),
        o = [0, 1, 2].map((k) => px[i * 3 + k]),
        oa = al[i * 3] / 255;
      const dark = [34, 35, 47],
        n = Math.hypot(...o.map((v, k) => v - B[k])),
        d = Math.hypot(...dark.map((v, k) => v - B[k]));
      var a = Math.max(core[i], clamp((n / Math.max(20, d)) * 1.05, 0, 1) * smooth(0.02, 0.5, big[i]));
      if (!pass) {
        cover[i] = a;
        continue;
      }
      a = Math.max(
        core[i],
        (cover[i] * 4 +
          (cover[i - 1] + cover[i + 1] + cover[i - S] + cover[i + S]) * 2 +
          cover[i - S - 1] +
          cover[i - S + 1] +
          cover[i + S - 1] +
          cover[i + S + 1]) /
          16,
      );
      if (soften[i] < 0.004 || a < 0.2) {
        a = 0;
        for (let k = 0; k < 3; k++) B[k] = o[k];
      }
      const j = ((y + OY - 48) * 840 + x + OX - 660) * 4;
      const c = o.map((v, k) => clamp(a ? (v - (1 - a) * B[k]) / a : 0, 0, 255));
      const back = c.map((v, k) => v * a + (1 - a) * B[k]),
        e = Math.max(...back.map((v, k) => Math.abs(v - o[k])));
      worst = Math.max(worst, e);
      sum += e;
      cnt++;
      for (let k = 0; k < 3; k++) out[j + k] = clamp(Math.round(B[k] / Math.max(Ba, 0.004)), 0, 255);
      out[j + 3] = Math.round(Ba * 255);
      const gx = x + OX - GX,
        gy = y + OY - GY;
      if (gx >= 0 && gy >= 0 && gx < GW && gy < GH) {
        const g = (gy * GW + gx) * 4;
        for (let k = 0; k < 3; k++) glass[g + k] = Math.round(c[k]);
        glass[g + 3] = Math.round(a * 255);
      }
    }
for (let y = 1; y < GH - 1; y++)
  for (let x = 1; x < GW - 1; x++) {
    const g = (y * GW + x) * 4;
    if (!glass[g + 3]) continue;
    let s = 0;
    for (const [a, b] of [
      [-1, -1],
      [0, -1],
      [1, -1],
      [-1, 0],
      [1, 0],
      [-1, 1],
      [0, 1],
      [1, 1],
    ])
      s += glass[((y + b) * GW + x + a) * 4 + 3];
    if (s > 300) continue;
    glass[g + 3] = 0;
    const j = ((y + GY - 48) * 840 + x + GX - 660) * 4;
    for (let k = 0; k < 4; k++) out[j + k] = fd[j + k];
  } // lone specks belong to the skin
console.log(
  'put back together, the picture differs by at most',
  worst.toFixed(1),
  'of 255, on average',
  (sum / cnt).toFixed(2),
);
for (let y = 0; y < 270; y++)
  for (let x = 0; x < 840; x++) {
    const j = (y * 840 + x) * 4,
      [r, g, b] = [out[j], out[j + 1], out[j + 2]];
    if ((x + 660 < 984 || x + 660 > 1212 || y + 48 < 212) && out[j + 3] && r > 120 && g > 0.725 * r && r - b > 60)
      out[j + 3] = Math.round(out[j + 3] * (1 - smooth(0.725, 0.76, g / r)));
  } // the wall that shows between the curls
await sharp(out, { raw: { width: 840, height: 816, channels: 4 } })
  .png()
  .toFile('out/bare-F.png');
await sharp(glass, { raw: { width: GW, height: GH, channels: 4 } })
  .png()
  .toFile('out/glass.png');
// ---- the side views
for (const [t, g] of Object.entries({ Q, L, R })) {
  const b = fs.readFileSync(`out/mat-${t}.bin`),
    A = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + N * 4)),
    C = new Float32Array(b.buffer.slice(b.byteOffset + N * 4, b.byteOffset + N * 16)),
    m = await draw(shape(g, 2)),
    ok = new Uint8Array(N);
  for (let i = 0; i < N; i++) ok[i] = m[i] < 0.04 && A[i] > 0.97 ? 1 : 0;
  const E = spread(C, ok);
  for (let i = 0; i < N; i++) {
    const w = Math.max(smooth(0.04, 0.6, m[i]), 1 - smooth(0.5, 0.97, A[i]));
    for (let k = 0; k < 3; k++) E[i * 3 + k] = E[i * 3 + k] * w + C[i * 3 + k] * (1 - w);
  }
  fs.writeFileSync(`out/bare-${t}.bin`, Buffer.from(E.buffer));
}
