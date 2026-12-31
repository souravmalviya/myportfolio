// a small z-buffer: which triangle is where, and how near
export function raster(pos, idx, project, W, H, cull = false) {
  // project(p) -> [x, y, depth (small = near)]
  const n = pos.length / 3,
    P = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) P.set(project([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]), i * 3);
  const Z = new Float32Array(W * H).fill(1e9),
    T = new Int32Array(W * H).fill(-1),
    U = new Float32Array(W * H),
    V = new Float32Array(W * H);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3,
      b = idx[t + 1] * 3,
      c = idx[t + 2] * 3,
      ax = P[a],
      ay = P[a + 1],
      bx = P[b],
      by = P[b + 1],
      cx = P[c],
      cy = P[c + 1],
      D = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(D) < 1e-9 || (cull && D > 0)) continue;
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)),
      x1 = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)),
      y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)),
      y1 = Math.min(H - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5,
          py = y + 0.5,
          u = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / D,
          v = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / D;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = P[a + 2] * (1 - u - v) + P[b + 2] * u + P[c + 2] * v,
          i = y * W + x;
        if (z < Z[i]) {
          Z[i] = z;
          T[i] = t;
          U[i] = u;
          V[i] = v;
        }
      }
  }
  return {
    Z,
    T,
    U,
    V,
    at: (A, i, k = 3) => {
      const t = T[i];
      if (t < 0) return null;
      const a = idx[t] * k,
        b = idx[t + 1] * k,
        c = idx[t + 2] * k,
        u = U[i],
        v = V[i],
        o = [];
      for (let j = 0; j < k; j++) o.push(A[a + j] * (1 - u - v) + A[b + j] * u + A[c + j] * v);
      return o;
    },
  };
}
