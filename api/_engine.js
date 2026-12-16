'use strict';
// ===== Shim kanvas minimal supaya engine (yang ditulis untuk browser) bisa jalan di Node =====
function resize(src, sw, sh, dw, dh) {
  // filter tent (bilinear saat membesar, rata-rata berbobot saat mengecil), dua tahap
  const kern = (s, d) => { const sc = d / s, r = Math.max(1, 1 / sc); const out = new Array(d);
    for (let i = 0; i < d; i++) { const c = (i + 0.5) / sc - 0.5, lo = Math.max(0, Math.ceil(c - r)), hi = Math.min(s - 1, Math.floor(c + r)); const idx = [], w = []; let tot = 0;
      for (let j = lo; j <= hi; j++) { const wt = 1 - Math.abs(j - c) / r; if (wt > 0) { idx.push(j); w.push(wt); tot += wt; } }
      if (!idx.length) { idx.push(Math.min(s - 1, Math.max(0, Math.round(c)))); w.push(1); tot = 1; }
      out[i] = {idx, w: w.map(x => x / tot)}; }
    return out; };
  if (sw === dw && sh === dh) return Uint8ClampedArray.from(src);
  const kx = kern(sw, dw), ky = kern(sh, dh), tmp = new Float32Array(dw * sh * 4);
  for (let y = 0; y < sh; y++) for (let x = 0; x < dw; x++) { const {idx, w} = kx[x]; let r = 0, g = 0, b = 0, a = 0;
    for (let k = 0; k < idx.length; k++) { const p = (y * sw + idx[k]) * 4, wt = w[k]; r += src[p] * wt; g += src[p + 1] * wt; b += src[p + 2] * wt; a += src[p + 3] * wt; }
    const q = (y * dw + x) * 4; tmp[q] = r; tmp[q + 1] = g; tmp[q + 2] = b; tmp[q + 3] = a; }
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) { const {idx, w} = ky[y]; for (let x = 0; x < dw; x++) { let r = 0, g = 0, b = 0, a = 0;
    for (let k = 0; k < idx.length; k++) { const p = (idx[k] * dw + x) * 4, wt = w[k]; r += tmp[p] * wt; g += tmp[p + 1] * wt; b += tmp[p + 2] * wt; a += tmp[p + 3] * wt; }
    const q = (y * dw + x) * 4; out[q] = r; out[q + 1] = g; out[q + 2] = b; out[q + 3] = a; } }
  return out;
}
function makeCanvas() {
  const c = {width: 0, height: 0, _buf: null};
  c.getContext = () => ({
    imageSmoothingQuality: 'high', imageSmoothingEnabled: true,
    drawImage(src, x, y, w, h) { c._buf = resize(src._buf, src.width, src.height, w, h); },
    getImageData(x, y, w, h) { if (!c._buf) c._buf = new Uint8ClampedArray(c.width * c.height * 4); return {data: c._buf, width: c.width, height: c.height}; },
    putImageData(id) { c._buf = id.data; }
  });
  return c;
}
const document = {createElement: () => makeCanvas()};
const performance = {now: () => Date.now()};
// ===== akhir shim =====

/* ===== HYBRID: penelusur garis mulus (kontur sub-piksel + kurva Bezier Schneider) ===== */
const LA = (() => {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], add = (a, b) => [a[0] + b[0], a[1] + b[1]], mul = (a, k) => [a[0] * k, a[1] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1], len = (a) => Math.hypot(a[0], a[1]), norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
  const bez = (c, t) => { const m = 1 - t; return [m*m*m*c[0][0] + 3*m*m*t*c[1][0] + 3*m*t*t*c[2][0] + t*t*t*c[3][0], m*m*m*c[0][1] + 3*m*m*t*c[1][1] + 3*m*t*t*c[2][1] + t*t*t*c[3][1]]; };
  const chord = (pts) => { const u = [0]; for (let i = 1; i < pts.length; i++) u.push(u[i-1] + len(sub(pts[i], pts[i-1]))); const L = u[u.length-1] || 1; return u.map((v) => v / L); };
  function gen(pts, u, t1, t2) {
    const n = pts.length, p0 = pts[0], p3 = pts[n-1]; let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
    for (let i = 0; i < n; i++) { const t = u[i], m = 1 - t, b0 = m*m*m, b1 = 3*m*m*t, b2 = 3*m*t*t, b3 = t*t*t; const A1 = mul(t1, b1), A2 = mul(t2, b2);
      c00 += dot(A1, A1); c01 += dot(A1, A2); c11 += dot(A2, A2); const tmp = sub(pts[i], add(mul(p0, b0 + b1), mul(p3, b2 + b3))); x0 += dot(A1, tmp); x1 += dot(A2, tmp); }
    const det = c00 * c11 - c01 * c01, seg = len(sub(p3, p0)); let a1 = 0, a2 = 0;
    if (Math.abs(det) > 1e-12) { a1 = (x0 * c11 - x1 * c01) / det; a2 = (c00 * x1 - c01 * x0) / det; }
    if (a1 < 1e-6 * seg || a2 < 1e-6 * seg || a1 > 1.5 * seg + 1 || a2 > 1.5 * seg + 1) a1 = a2 = seg / 3; // pegangan ekstrem = lonjakan garis tipis
    return [p0, add(p0, mul(t1, a1)), add(p3, mul(t2, a2)), p3];
  }
  function errOf(pts, b, u) { let mx = 0, idx = pts.length >> 1; for (let i = 1; i < pts.length - 1; i++) { const q = sub(bez(b, u[i]), pts[i]), d = q[0]*q[0] + q[1]*q[1]; if (d > mx) { mx = d; idx = i; } } return [mx, idx]; }
  function reparam(pts, b, u) {
    return u.map((t, i) => { const m = 1 - t;
      const d1 = [3*(m*m*(b[1][0]-b[0][0]) + 2*m*t*(b[2][0]-b[1][0]) + t*t*(b[3][0]-b[2][0])), 3*(m*m*(b[1][1]-b[0][1]) + 2*m*t*(b[2][1]-b[1][1]) + t*t*(b[3][1]-b[2][1]))];
      const d2 = [6*(m*(b[2][0]-2*b[1][0]+b[0][0]) + t*(b[3][0]-2*b[2][0]+b[1][0])), 6*(m*(b[2][1]-2*b[1][1]+b[0][1]) + t*(b[3][1]-2*b[2][1]+b[1][1]))];
      const df = sub(bez(b, t), pts[i]), num = dot(df, d1), den = dot(d1, d1) + dot(df, d2); return Math.abs(den) < 1e-12 ? t : Math.min(1, Math.max(0, t - num / den)); });
  }
  function fit(pts, t1, t2, e2, out, depth) {
    if (pts.length === 2) { const d = len(sub(pts[1], pts[0])) / 3; out.push([pts[0], add(pts[0], mul(t1, d)), add(pts[1], mul(t2, d)), pts[1]]); return; }
    let u = chord(pts), b = gen(pts, u, t1, t2), [mx, sp] = errOf(pts, b, u);
    if (mx < e2) { out.push(b); return; }
    if (mx < e2 * 16) for (let k = 0; k < 4; k++) { u = reparam(pts, b, u); b = gen(pts, u, t1, t2); [mx, sp] = errOf(pts, b, u); if (mx < e2) { out.push(b); return; } }
    if (depth > 24) { out.push(b); return; }
    sp = Math.min(pts.length - 2, Math.max(1, sp)); const tc = norm(sub(pts[sp-1], pts[sp+1]));
    fit(pts.slice(0, sp + 1), t1, tc, e2, out, depth + 1); fit(pts.slice(sp), mul(tc, -1), t2, e2, out, depth + 1);
  }
  // loop tertutup -> daftar kurva Bezier (sudut tajam dipertahankan)
  function fitLoop(P, eps) {
    const n = P.length; if (n < 4) return null;
    const cornerWin = Math.max(3 * eps, 2.5), corner = new Array(n).fill(false);
    for (let i = 0; i < n; i++) {
      let a = i, da = 0; while (da < cornerWin && (i - a + n) % n < n - 1) { a = (a - 1 + n) % n; da = Math.hypot(P[i][0]-P[a][0], P[i][1]-P[a][1]); }
      let b = i, db = 0; while (db < cornerWin && (b - i + n) % n < n - 1) { b = (b + 1) % n; db = Math.hypot(P[i][0]-P[b][0], P[i][1]-P[b][1]); }
      const v1 = sub(P[i], P[a]), v2 = sub(P[b], P[i]);
      if (len(v1) > 0 && len(v2) > 0 && dot(norm(v1), norm(v2)) < Math.cos(60 * Math.PI / 180)) corner[i] = true;
    }
    let br = []; for (let i = 0; i < n; i++) if (corner[i]) br.push(i);
    // satu titik sudut per kelompok berdekatan (ambil yang belokannya paling tajam)
    const keep = []; let grp = [];
    const flush = () => { if (grp.length) { let best = grp[0], bs = 2; for (const i of grp) { const a = P[(i - 2 + n) % n], b = P[i], c = P[(i + 2) % n]; const s = dot(norm(sub(b, a)), norm(sub(c, b))); if (s < bs) { bs = s; best = i; } } keep.push(best); grp = []; } };
    for (const i of br) { if (grp.length && i - grp[grp.length - 1] > 3) flush(); grp.push(i); } flush();
    br = keep; if (br.length === 0) br = [0, n >> 1]; else if (br.length === 1) br.push((br[0] + (n >> 1)) % n);
    const e2 = eps * eps, curves = [];
    for (let k = 0; k < br.length; k++) {
      const a = br[k], b = br[(k + 1) % br.length], seg = [];
      for (let i = a; ; i = (i + 1) % n) { seg.push(P[i]); if (i === b && seg.length > 1) break; if (seg.length > n + 1) break; }
      if (seg.length < 2) continue; const lk = Math.min(seg.length - 1, 3);
      fit(seg, norm(sub(seg[lk], seg[0])), norm(sub(seg[seg.length-1-lk], seg[seg.length-1])), e2, curves, 0);
    }
    return curves.length ? curves : null;
  }
  // haluskan loop: rata-rata berjendela panjang busur, sudut sejati dipertahankan
  function smoothLoop(P, R, cth) {
    const n = P.length; if (n < 8 || !(R > 0)) return P;
    const at = (i, off) => { let j = i, rem = Math.abs(off); const dir = off >= 0 ? 1 : -1; for (let g = 0; g < n; g++) { const k = (j + dir + n) % n, d = Math.hypot(P[k][0]-P[j][0], P[k][1]-P[j][1]); if (d >= rem) { const t = d > 0 ? rem / d : 0; return [P[j][0] + (P[k][0]-P[j][0])*t, P[j][1] + (P[k][1]-P[j][1])*t]; } rem -= d; j = k; } return P[i]; };
    return P.map((q, i) => { const a = at(i, -R), c = at(i, R), ux = q[0]-a[0], uy = q[1]-a[1], vx = c[0]-q[0], vy = c[1]-q[1], l = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      if (l > 1e-9 && (ux*vx + uy*vy) / l < (typeof cth === 'number' ? cth : 0.6)) return q;
      let sx = q[0], sy = q[1], c2 = 1; for (const o of [-R/2, R/2]) { const m = at(i, o); sx += m[0]; sy += m[1]; c2++; } return [sx / c2, sy / c2]; });
  }

  const pip = (pt, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { if ((P[i][1] > pt[1]) !== (P[j][1] > pt[1]) && pt[0] < (P[j][0] - P[i][0]) * (pt[1] - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; } return c; };
  const segX = (a, b, c, d) => { const o = (p, q, r) => (q[0]-p[0])*(r[1]-p[1]) - (q[1]-p[1])*(r[0]-p[0]); const d1 = o(a, b, c), d2 = o(a, b, d), d3 = o(c, d, a), d4 = o(c, d, b); return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0)) && d1 * d2 !== 0 && d3 * d4 !== 0; };
  // lubang digabung ke kontur luar lewat "jembatan" sempit -> satu kontur tanpa lubang (Alight hanya merender satu kontur per shape)
  function mergeHoles(outer, holes) {
    let poly = outer.slice(); const rest = holes.slice();
    const bb = (P) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const q of P) { if (q[0] < a) a = q[0]; if (q[0] > c) c = q[0]; if (q[1] < b) b = q[1]; if (q[1] > d) d = q[1]; } return [a, b, c, d]; };
    rest.sort((x, y) => bb(x)[0] - bb(y)[0]);
    while (rest.length) {
      const H = rest.shift(), sa = Math.max(1, Math.floor(poly.length / 50)), sh = Math.max(1, Math.floor(H.length / 50)), cand = [];
      for (let i = 0; i < poly.length; i += sa) for (let j = 0; j < H.length; j += sh) cand.push([Math.hypot(poly[i][0]-H[j][0], poly[i][1]-H[j][1]), i, j]);
      cand.sort((x, y) => x[0] - y[0]);
      let done = false;
      for (let t = 0; t < cand.length && t < 400 && !done; t++) {
        const [, i, j] = cand[t], a = poly[i], b = H[j]; let bad = false;
        for (let k = 0; k < poly.length && !bad; k++) { if (k === i || (k + 1) % poly.length === i) continue; if (segX(a, b, poly[k], poly[(k + 1) % poly.length])) bad = true; }
        for (const O of rest.concat([H])) for (let k = 0; k < O.length && !bad; k++) { if (O === H && (k === j || (k + 1) % O.length === j)) continue; if (segX(a, b, O[k], O[(k + 1) % O.length])) bad = true; }
        if (bad) continue;
        const hh = []; for (let k = 0; k <= H.length; k++) hh.push(H[(j + k) % H.length]);   // mulai & berakhir di titik jembatan lubang
        poly = poly.slice(0, i + 1).concat(hh, [a], poly.slice(i + 1)); done = true;
      }
      if (!done) { /* gagal menyambung: lubang dibiarkan (jarang) */ }
    }
    return poly;
  }
  function boxBlur(src, W, H, r) {
    const tmp = new Float32Array(W * H), out = new Float32Array(W * H), k = 2 * r + 1;
    for (let y = 0; y < H; y++) { let s = 0; const o = y * W; for (let x = -r; x <= r; x++) s += src[o + Math.min(W - 1, Math.max(0, x))];
      for (let x = 0; x < W; x++) { tmp[o + x] = s / k; s += src[o + Math.min(W - 1, x + r + 1)] - src[o + Math.max(0, x - r)]; } }
    for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y <= r; y++) s += tmp[Math.min(H - 1, Math.max(0, y)) * W + x];
      for (let y = 0; y < H; y++) { out[y * W + x] = s / k; s += tmp[Math.min(H - 1, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x]; } }
    return out;
  }
  function grayOf(canvas) {
    const W = canvas.width, H = canvas.height, d = canvas.getContext('2d').getImageData(0, 0, W, H).data, g = new Float32Array(W * H);
    for (let i = 0, p = 0; i < g.length; i++, p += 4) g[i] = 0.299 * d[p] + 0.587 * d[p+1] + 0.114 * d[p+2];
    return {g, d};
  }
  // medan garis: positif = garis. delta = seberapa lebih gelap dari sekitarnya; abs = di bawah ini selalu dianggap gelap/garis
  function field(g, W, H, rad, delta, abs) {
    const mean = boxBlur(g, W, H, rad), v = new Float32Array(W * H);
    for (let i = 0; i < v.length; i++) v[i] = Math.max(mean[i] - g[i] - delta, abs - g[i]);
    return v;
  }
  // buang bagian TEBAL (iris, area hitam lebar): itu urusan lapisan warna, bukan garis. r = radius jendela (piksel).
  function thin(v, W, H, r) {
    if (!(r >= 1)) return v;
    const m = new Float32Array(W * H); for (let i = 0; i < m.length; i++) m[i] = v[i] > 0 ? 1 : 0;
    const core = boxBlur(m, W, H, r); for (let i = 0; i < core.length; i++) core[i] = core[i] > 0.999 ? 1 : 0;
    const grown = boxBlur(core, W, H, r + 1); for (let i = 0; i < v.length; i++) if (grown[i] > 1e-4) v[i] = -1000;
    return v;
  }
  function mkCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  // marching squares dengan interpolasi linear -> loop tertutup (koordinat piksel di kanvas)
  function contours(v, W, H) {
    const V = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? -1 : v[y * W + x];
    const pt = (key) => { const e = key & 1, c = key >> 1, x = c % (W + 2) - 1, y = (c / (W + 2) | 0) - 1;
      if (e === 0) { const a = V(x, y), b = V(x + 1, y), t = a / (a - b); return [x + t, y]; }
      const a = V(x, y), b = V(x, y + 1), t = a / (a - b); return [x, y + t]; };
    const eK = (x, y, e) => (((y + 1) * (W + 2) + (x + 1)) << 1) | e;
    const adj = new Map(); const link = (a, b) => { let l = adj.get(a); if (!l) adj.set(a, l = []); l.push(b); l = adj.get(b); if (!l) adj.set(b, l = []); l.push(a); };
    for (let y = -1; y < H; y++) for (let x = -1; x < W; x++) {
      const a = V(x, y), b = V(x + 1, y), c = V(x + 1, y + 1), d = V(x, y + 1);
      const m = (a > 0 ? 1 : 0) | (b > 0 ? 2 : 0) | (c > 0 ? 4 : 0) | (d > 0 ? 8 : 0); if (m === 0 || m === 15) continue;
      const T = eK(x, y, 0), R = eK(x + 1, y, 1), B = eK(x, y + 1, 0), L = eK(x, y, 1);
      switch (m) {
        case 1: case 14: link(L, T); break; case 2: case 13: link(T, R); break; case 3: case 12: link(L, R); break;
        case 4: case 11: link(R, B); break; case 6: case 9: link(T, B); break; case 7: case 8: link(L, B); break;
        case 5: if ((a + b + c + d) > 0) { link(L, B); link(T, R); } else { link(L, T); link(R, B); } break;
        case 10: if ((a + b + c + d) > 0) { link(L, T); link(R, B); } else { link(L, B); link(T, R); } break;
      }
    }
    const loops = [], used = new Set();
    for (const [start] of adj) {
      if (used.has(start)) continue; const keys = []; let prev = -1, cur = start;
      for (let guard = 0; guard < 5e7; guard++) { used.add(cur); keys.push(cur); const nb = adj.get(cur); let nx = nb[0] === prev && nb.length > 1 ? nb[1] : nb[0]; if (nb.length === 2 && nb[0] === prev) nx = nb[1]; prev = cur; cur = nx; if (cur === start || used.has(cur)) break; }
      if (keys.length >= 4) loops.push(keys.map(pt));
    }
    return loops;
  }
  const area = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const q = P[(i + 1) % P.length]; s += P[i][0] * q[1] - q[0] * P[i][1]; } return s / 2; };
  /* img: elemen gambar; w,h: ukuran kanvas kirim (koordinat SVG); opt: {delta, abs, up, eps, minArea, smooth} */
  function trace(img, w, h, opt) {
    const o = Object.assign({delta: 18, abs: 55, up: 3, eps: 0.35, minArea: 3, smooth: 1, dark: true, thick: 3, minPeak: 0, minDim: 14, minW: 0}, opt || {});
    const up = Math.max(1, Math.min(o.up, Math.sqrt(7e6 / (w * h)))), W = Math.round(w * up), H = Math.round(h * up);
    const cv = mkCanvas(W, H), cx = cv.getContext('2d'); cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high'; cx.drawImage(img, 0, 0, W, H);
    const {g, d} = grayOf(cv), rad = Math.max(2, Math.round(5 * up));
    const pass = (v) => {
      let rs = 0, gs = 0, bs = 0, nc = 0; for (let i = 0, p = 0; i < v.length; i += 4, p += 16) if (v[i] > 30) { rs += d[p]; gs += d[p+1]; bs += d[p+2]; nc++; }
      const col = nc ? [rs, gs, bs].map((x) => Math.round(x / nc)) : [30, 30, 30];
      const loops = contours(v, W, H); const dparts = []; let nodes = 0;
      const polys = [];
      for (const L of loops) {
        if (o.minPeak > 0) { // buang bercak kecil yang kontrasnya lemah (noise JPEG), garis asli sangat gelap
          let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9; for (const q of L) { if (q[0] < bx0) bx0 = q[0]; if (q[0] > bx1) bx1 = q[0]; if (q[1] < by0) by0 = q[1]; if (q[1] > by1) by1 = q[1]; }
          if (Math.max(bx1 - bx0, by1 - by0) < o.minDim * up) { let pk = -1e9; for (let yy = Math.max(0, Math.floor(by0)); yy <= Math.min(H - 1, Math.ceil(by1)); yy++) for (let xx = Math.max(0, Math.floor(bx0)); xx <= Math.min(W - 1, Math.ceil(bx1)); xx++) if (v[yy * W + xx] > pk) pk = v[yy * W + xx]; if (pk < o.minPeak) continue; }
        }
        let P = L.map((q) => [(q[0] + 0.5) / up, (q[1] + 0.5) / up]); const ar = area(P); if (Math.abs(ar) < o.minArea) continue;
        if (o.minW > 0) { let per = 0; for (let k = 0; k < P.length; k++) { const q = P[(k + 1) % P.length]; per += Math.hypot(q[0] - P[k][0], q[1] - P[k][1]); } if (per > 0 && 2 * Math.abs(ar) / per < o.minW) continue; } // loop setipis rambut (pola kotak JPEG) bukan garis
        if (o.smooth > 0) P = smoothLoop(P, 1.2 * o.smooth);
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const q of P) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; }
        polys.push({P, a: Math.abs(area(P)), bb: [x0, y0, x1, y1], parent: -1, depth: 0, holes: []});
      }
      polys.sort((p, q) => q.a - p.a);                                   // besar dulu
      for (let i = 0; i < polys.length; i++) {
        let best = -1;
        for (let j = i - 1; j >= 0; j--) { const A = polys[j], B = polys[i]; if (B.bb[0] < A.bb[0] || B.bb[1] < A.bb[1] || B.bb[2] > A.bb[2] || B.bb[3] > A.bb[3]) continue; if (pip(B.P[0], A.P)) { best = j; break; } }
        if (best >= 0) { polys[i].parent = best; polys[i].depth = polys[best].depth + 1; }
      }
      const fmt = (x) => (Math.round(x * 100) / 100);
      for (let i = 0; i < polys.length; i++) {
        const p = polys[i]; if (p.depth % 2 === 1) { polys[p.parent].holes.push(i); }
      }
      for (let i = 0; i < polys.length; i++) {
        const p = polys[i]; if (p.depth % 2 === 1) continue;             // lubang diproses bersama induknya
        let outer = p.P; if (area(outer) < 0) outer = outer.slice().reverse();
        const holes = p.holes.map((k) => { const H = polys[k].P; return area(H) > 0 ? H.slice().reverse() : H; });
        const merged = holes.length ? mergeHoles(outer, holes) : outer;
        const cs = fitLoop(merged, o.eps); if (!cs) continue;
        let s = `M${fmt(cs[0][0][0])} ${fmt(cs[0][0][1])}`;
        for (const c of cs) s += `C${fmt(c[1][0])} ${fmt(c[1][1])} ${fmt(c[2][0])} ${fmt(c[2][1])} ${fmt(c[3][0])} ${fmt(c[3][1])}`;
        dparts.push(s + 'Z'); nodes += cs.length;
      }
      return {paths: dparts, d: dparts.join(''), color: '#' + col.map((x) => x.toString(16).padStart(2, '0')).join(''), loops: dparts.length, nodes};
    };
    const tr = Math.round(o.thick * up), fl = (dl) => thin(field(g, W, H, rad, dl, o.abs), W, H, tr);
    const layers = [pass(fl(o.delta))];
    if (o.dark) layers.push(pass(fl(o.delta + 45)));     // inti garis yang jauh lebih gelap, digambar di atas
    return {layers: layers.filter((l) => l.d), loops: layers.reduce((a, l) => a + l.loops, 0), nodes: layers.reduce((a, l) => a + l.nodes, 0), up};
  }
  // gambar untuk lapisan warna: piksel garis diisi dengan warna tetangganya agar VTracer tidak membuat shape dari garis
  function cleanForColor(img, w, h, opt) {
    const o = Object.assign({delta: 18, abs: 55, thick: 3}, opt || {});
    const cv = mkCanvas(w, h), cx = cv.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.drawImage(img, 0, 0, w, h);
    const id = cx.getImageData(0, 0, w, h), d = id.data, {g} = grayOf(cv), v = thin(field(g, w, h, 5, o.delta, o.abs), w, h, o.thick);
    let m = new Uint8Array(w * h); for (let i = 0; i < m.length; i++) if (v[i] > -6) m[i] = 1;   // sedikit lebih lebar dari garis
    for (let pass = 0; pass < 14; pass++) {
      const nm = m.slice(); let left = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!m[i]) continue;
        let r = 0, gg = 0, b = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; if (m[j]) continue; r += d[j*4]; gg += d[j*4+1]; b += d[j*4+2]; c++; }
        if (c) { d[i*4] = r / c; d[i*4+1] = gg / c; d[i*4+2] = b / c; nm[i] = 0; } else left++;
      }
      m = nm; if (!left) break;
    }
    cx.putImageData(id, 0, 0); return cv;
  }
  return {trace, cleanForColor, contours, pip, area, smoothLoop, fitLoop, boxBlur};
})();

/* ===== POTRACE (PT) =====
   Port JavaScript Potrace oleh kilobtye (https://github.com/kilobtye/potrace), lisensi GPL-2.0 (sama dengan Potrace asli oleh Peter Selinger).
   Diubah: tanpa DOM; masukan langsung mask 0/1; keluaran = daftar bentuk (lubang disambung ke induknya). */
const PT = (() => {
  function Point(x, y) {
    this.x = x;
    this.y = y;
  }
  
  Point.prototype.copy = function(){
    return new Point(this.x, this.y);
  };

  function Bitmap(w, h) {
    this.w = w;
    this.h = h;
    this.size = w * h;
    this.arraybuffer = new ArrayBuffer(this.size);
    this.data = new Int8Array(this.arraybuffer);
  }

  Bitmap.prototype.at = function (x, y) {
    return (x >= 0 && x < this.w && y >=0 && y < this.h) && 
        this.data[this.w * y + x] === 1;
  };

  Bitmap.prototype.index = function(i) {
    var point = new Point();
    point.y = Math.floor(i / this.w);
    point.x = i - point.y * this.w;
    return point;
  };

  Bitmap.prototype.flip = function(x, y) {
    if (this.at(x, y)) {
      this.data[this.w * y + x] = 0;
    } else {
      this.data[this.w * y + x] = 1;
    }
  };
    
  Bitmap.prototype.copy = function() {
    var bm = new Bitmap(this.w, this.h), i;
    for (i = 0; i < this.size; i++) {
      bm.data[i] = this.data[i];
    }
    return bm;
  };

  function Path() {
    this.area = 0;
    this.len = 0;
    this.curve = {};
    this.pt = [];
    this.minX = 100000;
    this.minY = 100000;
    this.maxX= -1;
    this.maxY = -1;
  }

  function Curve(n) {
    this.n = n;
    this.tag = new Array(n);
    this.c = new Array(n * 3);
    this.alphaCurve = 0;
    this.vertex = new Array(n);
    this.alpha = new Array(n);
    this.alpha0 = new Array(n);
    this.beta = new Array(n);
  }

  var bm = null, pathlist = [], info = {turnpolicy: "minority", turdsize: 2, optcurve: true, alphamax: 1, opttolerance: 0.2};
  function bmToPathlist() {
  
    var bm1 = bm.copy(),
      currentPoint = new Point(0, 0),
      path;
    
    function findNext(point) {
      var i = bm1.w * point.y + point.x;
      while (i < bm1.size && bm1.data[i] !== 1) {
        i++;
      }
      return i < bm1.size && bm1.index(i);
    }
    
    function majority(x, y) {
      var i, a, ct;
      for (i = 2; i < 5; i++) {
        ct = 0;
        for (a = -i + 1; a <= i - 1; a++) {
          ct += bm1.at(x + a, y + i - 1) ? 1 : -1;
          ct += bm1.at(x + i - 1, y + a - 1) ? 1 : -1;
          ct += bm1.at(x + a - 1, y - i) ? 1 : -1;
          ct += bm1.at(x - i, y + a) ? 1 : -1;
        }
        if (ct > 0) {
          return 1;
        } else if (ct < 0) {
          return 0;
        }
      }
      return 0;
    }
    
    function findPath(point) {
      var path = new Path(),
        x = point.x, y = point.y,
        dirx = 0, diry = 1, tmp;
      
      path.sign = bm.at(point.x, point.y) ? "+" : "-";
      
      while (1) {
        path.pt.push(new Point(x, y));
        if (x > path.maxX)
          path.maxX = x;
        if (x < path.minX)
          path.minX = x;
        if (y > path.maxY)
          path.maxY = y;
        if (y < path.minY)
          path.minY = y;
        path.len++;
        
        x += dirx;
        y += diry;
        path.area -= x * diry;
        
        if (x === point.x && y === point.y)
          break;
        
        var l = bm1.at(x + (dirx + diry - 1 ) / 2, y + (diry - dirx - 1) / 2);
        var r = bm1.at(x + (dirx - diry - 1) / 2, y + (diry + dirx - 1) / 2);
        
        if (r && !l) {
          if (info.turnpolicy === "right" ||
          (info.turnpolicy === "black" && path.sign === '+') ||
          (info.turnpolicy === "white" && path.sign === '-') ||
          (info.turnpolicy === "majority" && majority(x, y)) ||
          (info.turnpolicy === "minority" && !majority(x, y))) {
            tmp = dirx;
            dirx = -diry;
            diry = tmp;
          } else {
            tmp = dirx;
            dirx = diry;
            diry = -tmp;
          }
        } else if (r) {
          tmp = dirx;
          dirx = -diry;
          diry = tmp;
        } else if (!l) {
          tmp = dirx;
          dirx = diry;
          diry = -tmp;
        }
      }
      return path;
    }
    
    function xorPath(path){
      var y1 = path.pt[0].y,
        len = path.len,
        x, y, maxX, minY, i, j;
      for (i = 1; i < len; i++) {
        x = path.pt[i].x;
        y = path.pt[i].y;
        
        if (y !== y1) {
          minY = y1 < y ? y1 : y;
          maxX = path.maxX;
          for (j = x; j < maxX; j++) {
            bm1.flip(j, minY);
          }
          y1 = y;
        }
      }
      
    }
    
    while (currentPoint = findNext(currentPoint)) {

      path = findPath(currentPoint);
      
      xorPath(path);
      
      if (path.area > info.turdsize) {
        pathlist.push(path);
      }
    }
    
  }
  

  function processPath() {
  
    function Quad() {
      this.data = [0,0,0,0,0,0,0,0,0];
    }

    Quad.prototype.at = function(x, y) {
      return this.data[x * 3 + y];
    };
    
    function Sum(x, y, xy, x2, y2) {
      this.x = x;
      this.y = y;
      this.xy = xy;
      this.x2 = x2;
      this.y2 = y2;
    }
    
    function mod(a, n) {
        return a >= n ? a % n : a>=0 ? a : n-1-(-1-a) % n;
    }
  
    function xprod(p1, p2) {
      return p1.x * p2.y - p1.y * p2.x;
    }
    
    function cyclic(a, b, c) {
      if (a <= c) {
        return (a <= b && b < c);
      } else {
        return (a <= b || b < c);
      }
    }
      
    function sign(i) {
      return i > 0 ? 1 : i < 0 ? -1 : 0;
    }
    
    function quadform(Q, w) {
      var v = new Array(3), i, j, sum;
    
      v[0] = w.x;
      v[1] = w.y;
      v[2] = 1;
      sum = 0.0;
    
      for (i=0; i<3; i++) {
        for (j=0; j<3; j++) {
          sum += v[i] * Q.at(i, j) * v[j];
        }
      }
      return sum;
    }
  
    function interval(lambda, a, b) {
      var res = new Point();
    
      res.x = a.x + lambda * (b.x - a.x);
      res.y = a.y + lambda * (b.y - a.y);
      return res;
    }
    
    function dorth_infty(p0, p2) {
      var r = new Point();
      
      r.y = sign(p2.x - p0.x);
      r.x = -sign(p2.y - p0.y);
    
      return r;
    }
    
    function ddenom(p0, p2) {
      var r = dorth_infty(p0, p2);
    
      return r.y * (p2.x - p0.x) - r.x * (p2.y - p0.y);
    }
    
    function dpara(p0, p1, p2) {
      var x1, y1, x2, y2;
    
      x1 = p1.x - p0.x;
      y1 = p1.y - p0.y;
      x2 = p2.x - p0.x;
      y2 = p2.y - p0.y;
    
      return x1 * y2 - x2 * y1;
    }
    
    function cprod(p0, p1, p2, p3) {
      var x1, y1, x2, y2;
    
      x1 = p1.x - p0.x;
      y1 = p1.y - p0.y;
      x2 = p3.x - p2.x;
      y2 = p3.y - p2.y;
    
      return x1 * y2 - x2 * y1;
    }
      
    function iprod(p0, p1, p2) {
      var x1, y1, x2, y2;
    
      x1 = p1.x - p0.x;
      y1 = p1.y - p0.y;
      x2 = p2.x - p0.x;
      y2 = p2.y - p0.y;
    
      return x1*x2 + y1*y2;
    }
      
    function iprod1(p0, p1, p2, p3) {
      var x1, y1, x2, y2;
    
      x1 = p1.x - p0.x;
      y1 = p1.y - p0.y;
      x2 = p3.x - p2.x;
      y2 = p3.y - p2.y;
    
      return x1 * x2 + y1 * y2;
    }
    
    function ddist(p, q) {
      return Math.sqrt((p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y));
    }
    
    function bezier(t, p0, p1, p2, p3) {
      var s = 1 - t, res = new Point();
    
      res.x = s*s*s*p0.x + 3*(s*s*t)*p1.x + 3*(t*t*s)*p2.x + t*t*t*p3.x;
      res.y = s*s*s*p0.y + 3*(s*s*t)*p1.y + 3*(t*t*s)*p2.y + t*t*t*p3.y;
    
      return res;
    }
  
    function tangent(p0, p1, p2, p3, q0, q1) {
      var A, B, C, a, b, c, d, s, r1, r2;
    
      A = cprod(p0, p1, q0, q1);
      B = cprod(p1, p2, q0, q1);
      C = cprod(p2, p3, q0, q1);
    
      a = A - 2 * B + C;
      b = -2 * A + 2 * B;
      c = A;
      
      d = b * b - 4 * a * c;
    
      if (a===0 || d<0) {
        return -1.0;
      }
    
      s = Math.sqrt(d);
    
      r1 = (-b + s) / (2 * a);
      r2 = (-b - s) / (2 * a);
    
      if (r1 >= 0 && r1 <= 1) {
        return r1;
      } else if (r2 >= 0 && r2 <= 1) {
        return r2;
      } else {
        return -1.0;
      }
    }
    
    function calcSums(path) {
      var i, x, y;
      path.x0 = path.pt[0].x;
      path.y0 = path.pt[0].y;
      
      path.sums = [];
      var s = path.sums;
      s.push(new Sum(0, 0, 0, 0, 0));
      for(i = 0; i < path.len; i++){
        x = path.pt[i].x - path.x0;
        y = path.pt[i].y - path.y0;
        s.push(new Sum(s[i].x + x, s[i].y + y, s[i].xy + x * y,
            s[i].x2 + x * x, s[i].y2 + y * y));
      }
    }
   
    function calcLon(path) {
      
      var n = path.len, pt = path.pt, dir,
        pivk = new Array(n),
        nc = new Array(n),
        ct = new Array(4);
      path.lon = new Array(n);
      
      var constraint = [new Point(), new Point()],
          cur = new Point(),
          off = new Point(),
          dk = new Point(),
          foundk;
      
      var i, j, k1, a, b, c, d, k = 0;
      for(i = n - 1; i >= 0; i--){
        if (pt[i].x != pt[k].x && pt[i].y != pt[k].y) {
          k = i + 1;
        }
        nc[i] = k;
      }
      
      for (i = n - 1; i >= 0; i--) {
        ct[0] = ct[1] = ct[2] = ct[3] = 0;
        dir = (3 + 3 * (pt[mod(i + 1, n)].x - pt[i].x) + 
            (pt[mod(i + 1, n)].y - pt[i].y)) / 2;
        ct[dir]++;
        
        constraint[0].x = 0;
        constraint[0].y = 0;
        constraint[1].x = 0;
        constraint[1].y = 0;
        
        k = nc[i];
        k1 = i;
        while (1) {
          foundk = 0;
          dir =  (3 + 3 * sign(pt[k].x - pt[k1].x) + 
              sign(pt[k].y - pt[k1].y)) / 2;
          ct[dir]++;
          
          if (ct[0] && ct[1] && ct[2] && ct[3]) {
            pivk[i] = k1;
            foundk = 1;
            break;
          }
          
          cur.x = pt[k].x - pt[i].x;
          cur.y = pt[k].y - pt[i].y;
          
          if (xprod(constraint[0], cur) < 0 || xprod(constraint[1], cur) > 0) {
            break;
          }
              
          if (Math.abs(cur.x) <= 1 && Math.abs(cur.y) <= 1) {
          
          } else {
            off.x = cur.x + ((cur.y >= 0 && (cur.y > 0 || cur.x < 0)) ? 1 : -1);
            off.y = cur.y + ((cur.x <= 0 && (cur.x < 0 || cur.y < 0)) ? 1 : -1);
            if (xprod(constraint[0], off) >= 0) {
              constraint[0].x = off.x;
              constraint[0].y = off.y;
            }
            off.x = cur.x + ((cur.y <= 0 && (cur.y < 0 || cur.x < 0)) ? 1 : -1);
            off.y = cur.y + ((cur.x >= 0 && (cur.x > 0 || cur.y < 0)) ? 1 : -1);
            if (xprod(constraint[1], off) <= 0) {
              constraint[1].x = off.x;
              constraint[1].y = off.y;
            }
          }
          k1 = k;
          k = nc[k1];
          if (!cyclic(k, i, k1)) {
            break;
          }
        }
        if (foundk === 0) {
          dk.x = sign(pt[k].x-pt[k1].x);
          dk.y = sign(pt[k].y-pt[k1].y);
          cur.x = pt[k1].x - pt[i].x;
          cur.y = pt[k1].y - pt[i].y;
  
          a = xprod(constraint[0], cur);
          b = xprod(constraint[0], dk);
          c = xprod(constraint[1], cur);
          d = xprod(constraint[1], dk);
  
          j = 10000000;
          if (b < 0) {
            j = Math.floor(a / -b);
          }
          if (d > 0) {
            j = Math.min(j, Math.floor(-c / d));
          }
          pivk[i] = mod(k1+j,n);
        }
      }
      
      j=pivk[n-1];
      path.lon[n-1]=j;
      for (i=n-2; i>=0; i--) {
        if (cyclic(i+1,pivk[i],j)) {
          j=pivk[i];
        }
        path.lon[i]=j;
      }
  
      for (i=n-1; cyclic(mod(i+1,n),j,path.lon[i]); i--) {
        path.lon[i] = j;
      }
    }
    
    function bestPolygon(path) {
      
      function penalty3(path, i, j) {
        
        var n = path.len, pt = path.pt, sums = path.sums;
        var x, y, xy, x2, y2,
          k, a, b, c, s,
          px, py, ex, ey,
          r = 0;
        if (j>=n) {
          j -= n;
          r = 1;
        }
        
        if (r === 0) {
          x = sums[j+1].x - sums[i].x;
          y = sums[j+1].y - sums[i].y;
          x2 = sums[j+1].x2 - sums[i].x2;
          xy = sums[j+1].xy - sums[i].xy;
          y2 = sums[j+1].y2 - sums[i].y2;
          k = j+1 - i;
        } else {
          x = sums[j+1].x - sums[i].x + sums[n].x;
          y = sums[j+1].y - sums[i].y + sums[n].y;
          x2 = sums[j+1].x2 - sums[i].x2 + sums[n].x2;
          xy = sums[j+1].xy - sums[i].xy + sums[n].xy;
          y2 = sums[j+1].y2 - sums[i].y2 + sums[n].y2;
          k = j+1 - i + n;
        } 
      
        px = (pt[i].x + pt[j].x) / 2.0 - pt[0].x;
        py = (pt[i].y + pt[j].y) / 2.0 - pt[0].y;
        ey = (pt[j].x - pt[i].x);
        ex = -(pt[j].y - pt[i].y);
      
        a = ((x2 - 2*x*px) / k + px*px);
        b = ((xy - x*py - y*px) / k + px*py);
        c = ((y2 - 2*y*py) / k + py*py);
        
        s = ex*ex*a + 2*ex*ey*b + ey*ey*c;
      
        return Math.sqrt(s);
      }
      
      var i, j, m, k,    
      n = path.len,
      pen = new Array(n + 1),
      prev = new Array(n + 1),
      clip0 = new Array(n),
      clip1 = new Array(n + 1),
      seg0 = new Array (n + 1),
      seg1 = new Array(n + 1),
      thispen, best, c;
      
      for (i=0; i<n; i++) {
        c = mod(path.lon[mod(i-1,n)]-1,n);
        if (c == i) {
          c = mod(i+1,n);
        }
        if (c < i) {
          clip0[i] = n;
        } else {
          clip0[i] = c;
        }
      }
      
      j = 1;
      for (i=0; i<n; i++) {
        while (j <= clip0[i]) {
          clip1[j] = i;
          j++;
        }
      }
      
      i = 0;
      for (j=0; i<n; j++) {
        seg0[j] = i;
        i = clip0[i];
      }
      seg0[j] = n;
      m = j;
    
      i = n;
      for (j=m; j>0; j--) {
        seg1[j] = i;
        i = clip1[i];
      }
      seg1[0] = 0;
      
      pen[0]=0;
      for (j=1; j<=m; j++) {
        for (i=seg1[j]; i<=seg0[j]; i++) {
          best = -1;
          for (k=seg0[j-1]; k>=clip1[i]; k--) {
            thispen = penalty3(path, k, i) + pen[k];
            if (best < 0 || thispen < best) {
              prev[i] = k;
              best = thispen;
            }
          }
          pen[i] = best;
        }
      }
      path.m = m;
      path.po = new Array(m);
    
      for (i=n, j=m-1; i>0; j--) {
        i = prev[i];
        path.po[j] = i;
      }
    }
    
    function adjustVertices(path) {
      
      function pointslope(path, i, j, ctr, dir) {
    
        var n = path.len, sums = path.sums,
          x, y, x2, xy, y2,
          k, a, b, c, lambda2, l, r=0;
      
        while (j>=n) {
          j-=n;
          r+=1;
        }
        while (i>=n) {
          i-=n;
          r-=1;
        }
        while (j<0) {
          j+=n;
          r-=1;
        }
        while (i<0) {
          i+=n;
          r+=1;
        }
        
        x = sums[j+1].x-sums[i].x+r*sums[n].x;
        y = sums[j+1].y-sums[i].y+r*sums[n].y;
        x2 = sums[j+1].x2-sums[i].x2+r*sums[n].x2;
        xy = sums[j+1].xy-sums[i].xy+r*sums[n].xy;
        y2 = sums[j+1].y2-sums[i].y2+r*sums[n].y2;
        k = j+1-i+r*n;
        
        ctr.x = x/k;
        ctr.y = y/k;
      
        a = (x2-x*x/k)/k;
        b = (xy-x*y/k)/k;
        c = (y2-y*y/k)/k;
        
        lambda2 = (a+c+Math.sqrt((a-c)*(a-c)+4*b*b))/2;
      
        a -= lambda2;
        c -= lambda2;
      
        if (Math.abs(a) >= Math.abs(c)) {
          l = Math.sqrt(a*a+b*b);
          if (l!==0) {
            dir.x = -b/l;
            dir.y = a/l;
          }
        } else {
          l = Math.sqrt(c*c+b*b);
          if (l!==0) {
            dir.x = -c/l;
            dir.y = b/l;
          }
        }
        if (l===0) {
          dir.x = dir.y = 0; 
        }
      }
      
      var m = path.m, po = path.po, n = path.len, pt = path.pt,
        x0 = path.x0, y0 = path.y0,
        ctr = new Array(m), dir = new Array(m),
        q = new Array(m),
        v = new Array(3), d, i, j, k, l,
        s = new Point();
      
      path.curve = new Curve(m);
  
      for (i=0; i<m; i++) {
        j = po[mod(i+1,m)];
        j = mod(j-po[i],n)+po[i];
        ctr[i] = new Point();
        dir[i] = new Point();
        pointslope(path, po[i], j, ctr[i], dir[i]);
      }
    
      for (i=0; i<m; i++) {
        q[i] = new Quad();
        d = dir[i].x * dir[i].x + dir[i].y * dir[i].y;
        if (d === 0.0) {
          for (j=0; j<3; j++) {
            for (k=0; k<3; k++) {
              q[i].data[j * 3 + k] = 0;
            }
          }
        } else {
          v[0] = dir[i].y;
          v[1] = -dir[i].x;
          v[2] = - v[1] * ctr[i].y - v[0] * ctr[i].x;
          for (l=0; l<3; l++) {
            for (k=0; k<3; k++) {
              q[i].data[l * 3 + k] = v[l] * v[k] / d;
            }
          }
        }
      }
     
      var Q, w, dx, dy, det, min, cand, xmin, ymin, z;
      for (i=0; i<m; i++) {
        Q = new Quad();
        w = new Point();
    
        s.x = pt[po[i]].x-x0;
        s.y = pt[po[i]].y-y0;
    
        j = mod(i-1,m);
        
        for (l=0; l<3; l++) {
          for (k=0; k<3; k++) {
            Q.data[l * 3 + k] = q[j].at(l, k) + q[i].at(l, k);
          }
        }
        
        while(1) {
          
          det = Q.at(0, 0)*Q.at(1, 1) - Q.at(0, 1)*Q.at(1, 0);
          if (det !== 0.0) {
            w.x = (-Q.at(0, 2)*Q.at(1, 1) + Q.at(1, 2)*Q.at(0, 1)) / det;
            w.y = ( Q.at(0, 2)*Q.at(1, 0) - Q.at(1, 2)*Q.at(0, 0)) / det;
            break;
          }
    
          if (Q.at(0, 0)>Q.at(1, 1)) {
            v[0] = -Q.at(0, 1);
            v[1] = Q.at(0, 0);
          } else if (Q.at(1, 1)) {
            v[0] = -Q.at(1, 1);
            v[1] = Q.at(1, 0);
          } else {
            v[0] = 1;
            v[1] = 0;
          }
          d = v[0] * v[0] + v[1] * v[1];
          v[2] = - v[1] * s.y - v[0] * s.x;
          for (l=0; l<3; l++) {
            for (k=0; k<3; k++) {
              Q.data[l * 3 + k] += v[l] * v[k] / d;
            }
          }
        }
        dx = Math.abs(w.x-s.x);
        dy = Math.abs(w.y-s.y);
        if (dx <= 0.5 && dy <= 0.5) {
          path.curve.vertex[i] = new Point(w.x+x0, w.y+y0);
          continue;
        }
    
        min = quadform(Q, s);
        xmin = s.x;
        ymin = s.y;
    
        if (Q.at(0, 0) !== 0.0) {
          for (z=0; z<2; z++) {
            w.y = s.y-0.5+z;
            w.x = - (Q.at(0, 1) * w.y + Q.at(0, 2)) / Q.at(0, 0);
            dx = Math.abs(w.x-s.x);
            cand = quadform(Q, w);
            if (dx <= 0.5 && cand < min) {
              min = cand;
              xmin = w.x;
              ymin = w.y;
            }
          }
        }
  
        if (Q.at(1, 1) !== 0.0) {
          for (z=0; z<2; z++) {
            w.x = s.x-0.5+z;
            w.y = - (Q.at(1, 0) * w.x + Q.at(1, 2)) / Q.at(1, 1);
            dy = Math.abs(w.y-s.y);
            cand = quadform(Q, w);
            if (dy <= 0.5 && cand < min) {
              min = cand;
              xmin = w.x;
              ymin = w.y;
            }
          }
        }
  
        for (l=0; l<2; l++) {
          for (k=0; k<2; k++) {
            w.x = s.x-0.5+l;
            w.y = s.y-0.5+k;
            cand = quadform(Q, w);
            if (cand < min) {
              min = cand;
              xmin = w.x;
              ymin = w.y;
            }
          }
        }
    
        path.curve.vertex[i] = new Point(xmin + x0, ymin + y0);
      }
    }
    
    function reverse(path) {
      var curve = path.curve, m = curve.n, v = curve.vertex, i, j, tmp;
    
      for (i=0, j=m-1; i<j; i++, j--) {
        tmp = v[i];
        v[i] = v[j];
        v[j] = tmp;
      }
    }
    
    function smooth(path) {
      var m = path.curve.n, curve = path.curve;

      var i, j, k, dd, denom, alpha,
        p2, p3, p4;
    
      for (i=0; i<m; i++) {
        j = mod(i+1, m);
        k = mod(i+2, m);
        p4 = interval(1/2.0, curve.vertex[k], curve.vertex[j]);
    
        denom = ddenom(curve.vertex[i], curve.vertex[k]);
        if (denom !== 0.0) {
          dd = dpara(curve.vertex[i], curve.vertex[j], curve.vertex[k]) / denom;
          dd = Math.abs(dd);
          alpha = dd>1 ? (1 - 1.0/dd) : 0;
          alpha = alpha / 0.75;
        } else {
          alpha = 4/3.0;
        }
        curve.alpha0[j] = alpha;
    
        if (alpha >= info.alphamax) { 
          curve.tag[j] = "CORNER";
          curve.c[3 * j + 1] = curve.vertex[j];
          curve.c[3 * j + 2] = p4;
        } else {
          if (alpha < 0.55) {
            alpha = 0.55;
          } else if (alpha > 1) {
            alpha = 1;
          }
          p2 = interval(0.5+0.5*alpha, curve.vertex[i], curve.vertex[j]);
          p3 = interval(0.5+0.5*alpha, curve.vertex[k], curve.vertex[j]);
          curve.tag[j] = "CURVE";
          curve.c[3 * j + 0] = p2;
          curve.c[3 * j + 1] = p3;
          curve.c[3 * j + 2] = p4;
        }
        curve.alpha[j] = alpha;  
        curve.beta[j] = 0.5;
      }
      curve.alphacurve = 1;
    }
    
    function optiCurve(path) {
      function Opti(){
        this.pen = 0;
        this.c = [new Point(), new Point()];
        this.t = 0;
        this.s = 0;
        this.alpha = 0;
      }
      
      function opti_penalty(path, i, j, res, opttolerance, convc, areac) {
        var m = path.curve.n, curve = path.curve, vertex = curve.vertex, 
          k, k1, k2, conv, i1,
          area, alpha, d, d1, d2,
          p0, p1, p2, p3, pt,
          A, R, A1, A2, A3, A4,
          s, t;
      
        if (i==j) {
          return 1;
        }
      
        k = i;
        i1 = mod(i+1, m);
        k1 = mod(k+1, m);
        conv = convc[k1];
        if (conv === 0) {
          return 1;
        }
        d = ddist(vertex[i], vertex[i1]);
        for (k=k1; k!=j; k=k1) {
          k1 = mod(k+1, m);
          k2 = mod(k+2, m);
          if (convc[k1] != conv) {
            return 1;
          }
          if (sign(cprod(vertex[i], vertex[i1], vertex[k1], vertex[k2])) !=
              conv) {
            return 1;
          }
          if (iprod1(vertex[i], vertex[i1], vertex[k1], vertex[k2]) <
              d * ddist(vertex[k1], vertex[k2]) * -0.999847695156) {
            return 1;
          }
        }
    
        p0 = curve.c[mod(i,m) * 3 + 2].copy();
        p1 = vertex[mod(i+1,m)].copy();
        p2 = vertex[mod(j,m)].copy();
        p3 = curve.c[mod(j,m) * 3 + 2].copy();
      
        area = areac[j] - areac[i];
        area -= dpara(vertex[0], curve.c[i * 3 + 2], curve.c[j * 3 + 2])/2;
        if (i>=j) {
          area += areac[m];
        }
      
        A1 = dpara(p0, p1, p2);
        A2 = dpara(p0, p1, p3);
        A3 = dpara(p0, p2, p3);
  
        A4 = A1+A3-A2;    
        
        if (A2 == A1) {
          return 1;
        }
      
        t = A3/(A3-A4);
        s = A2/(A2-A1);
        A = A2 * t / 2.0;
        
        if (A === 0.0) {
          return 1;
        }
      
        R = area / A;
        alpha = 2 - Math.sqrt(4 - R / 0.3);
      
        res.c[0] = interval(t * alpha, p0, p1);
        res.c[1] = interval(s * alpha, p3, p2);
        res.alpha = alpha;
        res.t = t;
        res.s = s;
      
        p1 = res.c[0].copy();
        p2 = res.c[1].copy(); 
      
        res.pen = 0;
      
        for (k=mod(i+1,m); k!=j; k=k1) {
          k1 = mod(k+1,m);
          t = tangent(p0, p1, p2, p3, vertex[k], vertex[k1]);
          if (t<-0.5) {
            return 1;
          }
          pt = bezier(t, p0, p1, p2, p3);
          d = ddist(vertex[k], vertex[k1]);
          if (d === 0.0) {
            return 1;
          }
          d1 = dpara(vertex[k], vertex[k1], pt) / d;
          if (Math.abs(d1) > opttolerance) {
            return 1;
          }
          if (iprod(vertex[k], vertex[k1], pt) < 0 ||
              iprod(vertex[k1], vertex[k], pt) < 0) {
            return 1;
          }
          res.pen += d1 * d1;
        }
      
        for (k=i; k!=j; k=k1) {
          k1 = mod(k+1,m);
          t = tangent(p0, p1, p2, p3, curve.c[k * 3 + 2], curve.c[k1 * 3 + 2]);
          if (t<-0.5) {
            return 1;
          }
          pt = bezier(t, p0, p1, p2, p3);
          d = ddist(curve.c[k * 3 + 2], curve.c[k1 * 3 + 2]);
          if (d === 0.0) {
            return 1;
          }
          d1 = dpara(curve.c[k * 3 + 2], curve.c[k1 * 3 + 2], pt) / d;
          d2 = dpara(curve.c[k * 3 + 2], curve.c[k1 * 3 + 2], vertex[k1]) / d;
          d2 *= 0.75 * curve.alpha[k1];
          if (d2 < 0) {
            d1 = -d1;
            d2 = -d2;
          }
          if (d1 < d2 - opttolerance) {
            return 1;
          }
          if (d1 < d2) {
            res.pen += (d1 - d2) * (d1 - d2);
          }
        }
      
        return 0;
      }
    
      var curve = path.curve, m = curve.n, vert = curve.vertex, 
        pt = new Array(m + 1),
        pen = new Array(m + 1),
        len = new Array(m + 1),
        opt = new Array(m + 1),
        om, i,j,r,
        o = new Opti(), p0,
        i1, area, alpha, ocurve,
        s, t;
      
      var convc = new Array(m), areac = new Array(m + 1);
      
      for (i=0; i<m; i++) {
        if (curve.tag[i] == "CURVE") {
          convc[i] = sign(dpara(vert[mod(i-1,m)], vert[i], vert[mod(i+1,m)]));
        } else {
          convc[i] = 0;
        }
      }
    
      area = 0.0;
      areac[0] = 0.0;
      p0 = curve.vertex[0];
      for (i=0; i<m; i++) {
        i1 = mod(i+1, m);
        if (curve.tag[i1] == "CURVE") {
          alpha = curve.alpha[i1];
          area += 0.3 * alpha * (4-alpha) *
              dpara(curve.c[i * 3 + 2], vert[i1], curve.c[i1 * 3 + 2])/2;
          area += dpara(p0, curve.c[i * 3 + 2], curve.c[i1 * 3 + 2])/2;
        }
        areac[i+1] = area;
      }
    
      pt[0] = -1;
      pen[0] = 0;
      len[0] = 0;
    
    
      for (j=1; j<=m; j++) {
        pt[j] = j-1;
        pen[j] = pen[j-1];
        len[j] = len[j-1]+1;
    
        for (i=j-2; i>=0; i--) {
          r = opti_penalty(path, i, mod(j,m), o, info.opttolerance, convc, 
              areac);
          if (r) {
            break;
          }
            if (len[j] > len[i]+1 ||
                (len[j] == len[i]+1 && pen[j] > pen[i] + o.pen)) {
              pt[j] = i;
              pen[j] = pen[i] + o.pen;
              len[j] = len[i] + 1;
              opt[j] = o;
              o = new Opti();
            }
        }
      }
      om = len[m];
      ocurve = new Curve(om);
      s = new Array(om);
      t = new Array(om);
    
      j = m;
      for (i=om-1; i>=0; i--) {
        if (pt[j]==j-1) {
          ocurve.tag[i]     = curve.tag[mod(j,m)];
          ocurve.c[i * 3 + 0]    = curve.c[mod(j,m) * 3 + 0];
          ocurve.c[i * 3 + 1]    = curve.c[mod(j,m) * 3 + 1];
          ocurve.c[i * 3 + 2]    = curve.c[mod(j,m) * 3 + 2];
          ocurve.vertex[i]  = curve.vertex[mod(j,m)];
          ocurve.alpha[i]   = curve.alpha[mod(j,m)];
          ocurve.alpha0[i]  = curve.alpha0[mod(j,m)];
          ocurve.beta[i]    = curve.beta[mod(j,m)];
          s[i] = t[i] = 1.0;
        } else {
          ocurve.tag[i] = "CURVE";
          ocurve.c[i * 3 + 0] = opt[j].c[0];
          ocurve.c[i * 3 + 1] = opt[j].c[1];
          ocurve.c[i * 3 + 2] = curve.c[mod(j,m) * 3 + 2];
          ocurve.vertex[i] = interval(opt[j].s, curve.c[mod(j,m) * 3 + 2],
                                       vert[mod(j,m)]);
          ocurve.alpha[i] = opt[j].alpha;
          ocurve.alpha0[i] = opt[j].alpha;
          s[i] = opt[j].s;
          t[i] = opt[j].t;
        }
        j = pt[j];
      }
    
      for (i=0; i<om; i++) {
        i1 = mod(i+1,om);
        ocurve.beta[i] = s[i] / (s[i] + t[i1]);
      }
      ocurve.alphacurve = 1;
      path.curve = ocurve;
    }
    
    for (var i = 0; i < pathlist.length; i++) {
      var path = pathlist[i];
      calcSums(path);
      calcLon(path);
      bestPolygon(path);
      adjustVertices(path);
      
      if (path.sign === "-") {
        reverse(path);
      }
      
      smooth(path);
      
      if (info.optcurve) {
        optiCurve(path);
      }
    }
  
  }

  // ---- antarmuka: mask 0/1 (w*h) -> [{pts:[[x,y]..], d:'M..C..Z', n}] ; lubang disambung ke bentuk induk dengan jembatan nol-lebar
  function trace(mask, w, h, opt) {
    opt = opt || {};
    bm = new Bitmap(w, h); bm.data.set(mask);
    info.turdsize = opt.turd == null ? 8 : opt.turd; info.alphamax = opt.alphamax == null ? 1 : opt.alphamax; info.opttolerance = opt.opttol == null ? 0.3 : opt.opttol; info.optcurve = true; info.turnpolicy = "minority";
    pathlist = []; bmToPathlist(); processPath();
    const cs = [];
    for (const p of pathlist) {
      const cv = p.curve, n = cv.n; if (n < 2) continue;
      const st = [cv.c[(n - 1) * 3 + 2].x, cv.c[(n - 1) * 3 + 2].y], sg = [];
      for (let i = 0; i < n; i++) {
        if (cv.tag[i] === "CURVE") sg.push(['C', [cv.c[i*3].x, cv.c[i*3].y], [cv.c[i*3+1].x, cv.c[i*3+1].y], [cv.c[i*3+2].x, cv.c[i*3+2].y]]);
        else { sg.push(['L', [cv.c[i*3+1].x, cv.c[i*3+1].y]]); sg.push(['L', [cv.c[i*3+2].x, cv.c[i*3+2].y]]); }
      }
      const poly = [st].concat(sg.map(endp)); let a = 0; for (let i = 0; i < poly.length; i++) { const q = poly[(i + 1) % poly.length]; a += poly[i][0] * q[1] - q[0] * poly[i][1]; }
      cs.push({st, sg, ar: a / 2, poly});
    }
    if (!cs.length) return [];
    let big = cs[0]; for (const c of cs) if (Math.abs(c.ar) > Math.abs(big.ar)) big = c;
    const sgn = Math.sign(big.ar), outers = cs.filter((c) => Math.sign(c.ar) === sgn), holes = cs.filter((c) => Math.sign(c.ar) !== sgn);
    for (const o of outers) o.h = [];
    for (const hl of holes) { let best = null; for (const o of outers) if (Math.abs(o.ar) > Math.abs(hl.ar) && pip(hl.st, o.poly) && (!best || Math.abs(o.ar) < Math.abs(best.ar))) best = o; if (best) best.h.push(hl); }
    const res = [];
    for (const o of outers) {
      const st = o.st; let sg = o.sg;
      for (const hl of o.h) {
        const oe = [st].concat(sg.map(endp)), he = hl.sg.map(endp); let bd = Infinity, bi = 0, bj = 0;
        for (let i = 1; i < oe.length; i++) for (let j = 0; j < he.length; j++) { const dd = (oe[i][0] - he[j][0]) ** 2 + (oe[i][1] - he[j][1]) ** 2; if (dd < bd) { bd = dd; bi = i - 1; bj = j; } }
        const hs = he[bj], hsg = hl.sg.slice(bj + 1).concat(hl.sg.slice(0, bj + 1)), P = endp(sg[bi]);
        sg = sg.slice(0, bi + 1).concat([['L', hs]], hsg, [['L', P]], sg.slice(bi + 1));
      }
      res.push(build(st, sg, opt.ox || 0, opt.oy || 0));
    }
    return res;
  }
  function endp(s) { return s[s.length - 1]; }
  function pip(p, poly) { const x = p[0], y = p[1]; let c = false; for (let i = 0, n = poly.length; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1] + 1e-12) + a[0]) c = !c; } return c; }
  function build(st, sg, ox, oy) {   // hanya M/C/Z; garis lurus jadi kubik
    const f2 = (v) => Math.round(v * 100) / 100, pts = [[st[0] + ox, st[1] + oy]]; let d = 'M' + f2(st[0] + ox) + ' ' + f2(st[1] + oy), cur = st, nseg = 0;
    for (const s of sg) {
      let c1, c2, e;
      if (s[0] === 'L') { e = s[1]; c1 = [cur[0] + (e[0] - cur[0]) / 3, cur[1] + (e[1] - cur[1]) / 3]; c2 = [cur[0] + 2 * (e[0] - cur[0]) / 3, cur[1] + 2 * (e[1] - cur[1]) / 3]; } else { c1 = s[1]; c2 = s[2]; e = s[3]; }
      d += 'C' + f2(c1[0] + ox) + ' ' + f2(c1[1] + oy) + ' ' + f2(c2[0] + ox) + ' ' + f2(c2[1] + oy) + ' ' + f2(e[0] + ox) + ' ' + f2(e[1] + oy); pts.push([e[0] + ox, e[1] + oy]); cur = e; nseg++;
    }
    return {d: d + 'Z', pts, n: nseg};
  }
  return {trace};
})();
/* ===== POTRACE SELESAI ===== */

/* ===== EKSPERIMEN MULAI ===== (hapus seluruh blok ini + opsi dropdown "exp" + #expOptions kalau tidak dipakai)
   Engine: segmentasi k-means (Lab) -> penggabungan area yang bisa dijelaskan SATU bidang gradien (kriteria kuadrat terkecil)
           -> kontur sub-piksel dari indikator yang diblur -> kurva Bezier (Schneider) -> isi warna datar / gradien 2 warna */
const EXP = (() => {
  const srgb2lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const LUT = new Float32Array(256); for (let i = 0; i < 256; i++) LUT[i] = srgb2lin(i);
  function toLab(d, n) {
    const L = new Float32Array(n), A = new Float32Array(n), B = new Float32Array(n);
    const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const r = LUT[d[p]], g = LUT[d[p + 1]], b = LUT[d[p + 2]];
      const X = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047, Y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b, Z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
      const fy = f(Y); L[i] = 116 * fy - 16; A[i] = 500 * (f(X) - fy); B[i] = 200 * (fy - f(Z));
    }
    return {L, A, B};
  }
  function kmeans(lab, n, K, seed) {
    let rs = seed || 12345; const rnd = () => { rs = (rs * 1664525 + 1013904223) >>> 0; return rs / 4294967296; };
    const step = Math.max(1, Math.floor(n / 40000)), idx = []; for (let i = 0; i < n; i += step) idx.push(i);
    const cx = new Float32Array(K * 3), d2 = new Float32Array(idx.length).fill(1e30);
    let first = idx[(rnd() * idx.length) | 0]; cx[0] = lab.L[first]; cx[1] = lab.A[first]; cx[2] = lab.B[first];
    for (let k = 1; k < K; k++) {
      let tot = 0; for (let j = 0; j < idx.length; j++) { const i = idx[j], dl = lab.L[i] - cx[(k-1)*3], da = lab.A[i] - cx[(k-1)*3+1], db = lab.B[i] - cx[(k-1)*3+2]; const dd = dl*dl + da*da + db*db; if (dd < d2[j]) d2[j] = dd; tot += d2[j]; }
      let r = rnd() * tot, pick = idx.length - 1; for (let j = 0; j < idx.length; j++) { r -= d2[j]; if (r <= 0) { pick = j; break; } }
      const i = idx[pick]; cx[k*3] = lab.L[i]; cx[k*3+1] = lab.A[i]; cx[k*3+2] = lab.B[i];
    }
    const asg = new Int32Array(idx.length);
    for (let it = 0; it < 10; it++) {
      const sum = new Float64Array(K * 3), cnt = new Float64Array(K);
      for (let j = 0; j < idx.length; j++) { const i = idx[j]; let best = 0, bd = 1e30; for (let k = 0; k < K; k++) { const dl = lab.L[i]-cx[k*3], da = lab.A[i]-cx[k*3+1], db = lab.B[i]-cx[k*3+2], dd = dl*dl+da*da+db*db; if (dd < bd) { bd = dd; best = k; } } asg[j] = best; sum[best*3] += lab.L[i]; sum[best*3+1] += lab.A[i]; sum[best*3+2] += lab.B[i]; cnt[best]++; }
      for (let k = 0; k < K; k++) if (cnt[k]) { cx[k*3] = sum[k*3]/cnt[k]; cx[k*3+1] = sum[k*3+1]/cnt[k]; cx[k*3+2] = sum[k*3+2]/cnt[k]; }
    }
    const lab2 = new Int32Array(n);
    for (let i = 0; i < n; i++) { let best = 0, bd = 1e30; for (let k = 0; k < K; k++) { const dl = lab.L[i]-cx[k*3], da = lab.A[i]-cx[k*3+1], db = lab.B[i]-cx[k*3+2], dd = dl*dl+da*da+db*db; if (dd < bd) { bd = dd; best = k; } } lab2[i] = best; }
    lab2.cx = cx; return lab2;
  }

  // Ide dari "source-guided" (C = t*A + (1-t)*B): piksel anti-alias dipindah ke sisi warna stabil yang benar,
  // dan warna datar yang stabil tapi belum punya klaster (mis. abu muda) diberi klaster sendiri.
  function unmixAA(lab, lbl, K, W, H, o) {
    const N = W * H, L = lab.L, A = lab.A, B = lab.B; let cx = Array.from(lbl.cx); const K0 = K;
    const d2 = (i, k) => { const dl = L[i]-cx[k*3], da = A[i]-cx[k*3+1], db = B[i]-cx[k*3+2]; return dl*dl+da*da+db*db; };
    const stable = new Uint8Array(N), near = (i, j) => { const dl = L[i]-L[j], da = A[i]-A[j], db = B[i]-B[j]; return dl*dl+da*da+db*db < (o.ustab || 4); };
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y*W+x; if (near(i, i-1) && near(i, i+1) && near(i, i-W) && near(i, i+W) && near(i, i-W-1) && near(i, i+W+1)) stable[i] = 1; }
    // 1) klaster baru dari piksel stabil yang jauh dari semua klaster
    const cell = new Map(), CS = o.useed || 6, kk = new Int32Array(N).fill(-1);
    for (let i = 0; i < N; i++) { if (!stable[i]) continue; let b = 1e30; for (let k = 0; k < K; k++) { const d = d2(i, k); if (d < b) b = d; } if (b < (o.usd || 49)) continue;
      kk[i] = Math.round(L[i]/CS) * 1000000 + Math.round(A[i]/CS) * 1000 + Math.round(B[i]/CS); }
    const SR = o.usolid == null ? 2 : o.usolid; // hanya piksel 'padat' (tetangga radius SR sewarna) -> bukan pita anti-alias
    for (let y = SR; y < H - SR; y++) for (let x = SR; x < W - SR; x++) { const i = y*W+x, key = kk[i]; if (key < 0) continue;
      if (SR > 0 && !(kk[i-SR] === key && kk[i+SR] === key && kk[i-SR*W] === key && kk[i+SR*W] === key && kk[i-SR*W-SR] === key && kk[i+SR*W+SR] === key && kk[i-SR*W+SR] === key && kk[i+SR*W-SR] === key)) continue;
      const c = cell.get(key) || [0, 0, 0, 0]; c[0]++; c[1] += L[i]; c[2] += A[i]; c[3] += B[i]; cell.set(key, c); }
    const add = [...cell.values()].filter((c) => c[0] >= (o.uarea || 0.0015) * N).sort((a, b) => b[0] - a[0]).slice(0, 8);
    if (o.dbg) console.log('SEED', cell.size, JSON.stringify([...cell.values()].sort((a,b)=>b[0]-a[0]).slice(0,6).map(c=>[c[0],Math.round(c[1]/c[0]),Math.round(c[2]/c[0]),Math.round(c[3]/c[0])])), 'N', N);
    for (const c of add) { cx.push(c[1]/c[0], c[2]/c[0], c[3]/c[0]); K++; }
    const out = new Int32Array(N);
    for (let i = 0; i < N; i++) { let bk = 0, bd = 1e30; for (let k = 0; k < K; k++) { const d = d2(i, k); if (d < bd) { bd = d; bk = k; } } out[i] = bk; }
    // 2) piksel tak stabil: pilih dua warna stabil terdekat di sekitar (radius R) dan proyeksikan
    const R = o.ur || 3, res = out.slice(), cnt = new Int32Array(K);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y*W+x; if (stable[i]) continue;
      cnt.fill(0); for (let dy = -R; dy <= R; dy++) { const yy = y+dy; if (yy < 0 || yy >= H) continue; for (let dx = -R; dx <= R; dx++) { const xx = x+dx; if (xx < 0 || xx >= W) continue; const j = yy*W+xx; if (stable[j]) cnt[out[j]]++; } }
      let a = -1, b = -1; for (let k = 0; k < K; k++) if (cnt[k] >= 3) { if (a < 0 || cnt[k] > cnt[a]) { b = a; a = k; } else if (b < 0 || cnt[k] > cnt[b]) b = k; }
      if (a < 0 || b < 0) continue;
      const ax = cx[a*3], ay = cx[a*3+1], az = cx[a*3+2], vx = cx[b*3]-ax, vy = cx[b*3+1]-ay, vz = cx[b*3+2]-az, l2 = vx*vx+vy*vy+vz*vz; if (l2 < 100) continue;
      const t = ((L[i]-ax)*vx + (A[i]-ay)*vy + (B[i]-az)*vz) / l2; if (t < -0.1 || t > 1.1) continue;
      const px = ax+vx*t-L[i], py = ay+vy*t-A[i], pz = az+vz*t-B[i]; if (px*px+py*py+pz*pz > (o.ures || 64)) continue;
      res[i] = t < 0.5 ? a : b; }
    res.cx = Float32Array.from(cx); res.K = K; res.seed = new Uint8Array(K); for (let k = K0; k < K; k++) res.seed[k] = 1; return res;
  }
  // buang klaster 'perantara' (campuran anti-alias dua warna lain) -> piksel dipindah ke klaster terdekat
  function dropBlends(lab, lbl, K, thr, keep, W, H, ikeep) {
    const cnt0 = new Int32Array(K); for (let i = 0; i < lbl.length; i++) cnt0[lbl[i]]++; const kp = (keep || 0) * lbl.length;
    const prot = new Uint8Array(K); if (lbl.seed) for (let k = 0; k < K; k++) if (lbl.seed[k]) prot[k] = 1; if (ikeep > 0) { const tot = new Int32Array(K), inn = new Int32Array(K); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, l = lbl[i]; tot[l]++; if (lbl[i-1] === l && lbl[i+1] === l && lbl[i-W] === l && lbl[i+W] === l && lbl[i-W-1] === l && lbl[i+W+1] === l) inn[l]++; } for (let k = 0; k < K; k++) if (tot[k] > 0.0006 * lbl.length && inn[k] / tot[k] > ikeep) prot[k] = 1; }
    const cx = lbl.cx, dead = new Uint8Array(K), P = (k) => [cx[k*3], cx[k*3+1], cx[k*3+2]];
    for (let it = 0; it < K; it++) {
      let best = -1, bs = 1e9;
      for (let c = 0; c < K; c++) { if (dead[c] || prot[c] || cnt0[c] > kp && kp > 0) continue; const pc = P(c);
        for (let a = 0; a < K; a++) { if (a === c || dead[a]) continue; const pa = P(a);
          for (let b = a + 1; b < K; b++) { if (b === c || dead[b]) continue; const pb = P(b);
            const ab = [pb[0]-pa[0], pb[1]-pa[1], pb[2]-pa[2]], l2 = ab[0]*ab[0]+ab[1]*ab[1]+ab[2]*ab[2]; if (l2 < 64) continue;
            let t = ((pc[0]-pa[0])*ab[0] + (pc[1]-pa[1])*ab[1] + (pc[2]-pa[2])*ab[2]) / l2; if (t < 0.15 || t > 0.85) continue;
            const q = [pa[0]+ab[0]*t-pc[0], pa[1]+ab[1]*t-pc[1], pa[2]+ab[2]*t-pc[2]], d = Math.hypot(q[0], q[1], q[2]); if (d < bs) { bs = d; best = c; } } } }
      if (best < 0 || bs > thr) break; dead[best] = 1;
    }
    const n = lbl.length, out = new Int32Array(n);
    for (let i = 0; i < n; i++) { let bk = 0, bd = 1e30; for (let k = 0; k < K; k++) { if (dead[k]) continue; const dl = lab.L[i]-cx[k*3], da = lab.A[i]-cx[k*3+1], db = lab.B[i]-cx[k*3+2], dd = dl*dl+da*da+db*db; if (dd < bd) { bd = dd; bk = k; } } out[i] = bk; }
    return out;
  }
  function components(lbl, W, H) {
    const comp = new Int32Array(W * H).fill(-1), stack = new Int32Array(W * H); let R = 0;
    for (let s = 0; s < W * H; s++) {
      if (comp[s] >= 0) continue; const v = lbl[s]; let sp = 0; stack[sp++] = s; comp[s] = R;
      while (sp) { const i = stack[--sp], x = i % W, y = (i / W) | 0;
        if (x > 0 && comp[i-1] < 0 && lbl[i-1] === v) { comp[i-1] = R; stack[sp++] = i-1; }
        if (x < W-1 && comp[i+1] < 0 && lbl[i+1] === v) { comp[i+1] = R; stack[sp++] = i+1; }
        if (y > 0 && comp[i-W] < 0 && lbl[i-W] === v) { comp[i-W] = R; stack[sp++] = i-W; }
        if (y < H-1 && comp[i+W] < 0 && lbl[i+W] === v) { comp[i+W] = R; stack[sp++] = i+W; } }
      R++;
    }
    return {comp, R};
  }
  // statistik aditif per area: [n,sx,sy,sxx,sxy,syy, (sc,sxc,syc,scc) x3]
  const NS = 18;
  function sseOf(s) {
    const n = s[0]; if (n <= 0) return 0;
    const mx = s[1] / n, my = s[2] / n, cxx = s[3] - n * mx * mx, cxy = s[4] - n * mx * my, cyy = s[5] - n * my * my, det = cxx * cyy - cxy * cxy;
    const planar = n >= 12 && det > 1e-6 * (cxx + cyy) * (cxx + cyy) && det > 1e-9;
    let tot = 0;
    for (let c = 0; c < 3; c++) {
      const o = 6 + c * 4, sc = s[o], cc = s[o + 3] - sc * sc / n; if (!planar) { tot += cc; continue; }
      const cxc = s[o + 1] - mx * sc, cyc = s[o + 2] - my * sc, gx = (cxc * cyy - cyc * cxy) / det, gy = (cyc * cxx - cxc * cxy) / det;
      tot += Math.max(0, cc - (gx * cxc + gy * cyc));
    }
    return tot;
  }
  class Heap {
    constructor() { this.a = []; }
    push(e) { const a = this.a; a.push(e); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p].k <= a[i].k) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
    pop() { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { let l = 2*i+1, r = l+1, m = i; if (l < a.length && a[l].k < a[m].k) m = l; if (r < a.length && a[r].k < a[m].k) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
    get size() { return this.a.length; }
  }
  function run(img, opt) {
    const o = Object.assign({k: 40, tau: 6, target: 450, eps: 0.5, maxDim: 1100, level: 0.3, minPx: 4, thin: 0, adapt: 99, blend: 0, lines: false, cth: 0.6, lk: 1, lw: 0, labs: 55, lpk: 0, ldim: 14, ld: 24, lmin: 10, lup: 2, sm: 1, bp: 2, lsm: 1.0, li: 1, dE: 22, lines: false}, opt || {});
    const t0 = performance.now();
    const sc0 = Math.min(o.up > 1 ? o.up : 1, o.maxDim / Math.max(img.width, img.height)), W = Math.round(img.width * sc0), H = Math.round(img.height * sc0), N = W * H;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d', {willReadFrequently: true}); cx.imageSmoothingQuality = 'high'; cx.drawImage(img, 0, 0, W, H);
    const px = cx.getImageData(0, 0, W, H).data;
    for (let it = 0; it < (o.med | 0); it++) { // median 3x3 per kanal: buang noise JPEG, tepi tetap tajam
      const src = px.slice(), v = new Array(9);
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = (y * W + x) * 4;
        for (let c = 0; c < 3; c++) { let n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) v[n++] = src[i + (dy * W + dx) * 4 + c]; v.sort((a, b) => a - b); px[i + c] = v[4]; } }
    }
    const lab = toLab(px, N); if (o.cw && o.cw !== 1) for (let i = 0; i < N; i++) { lab.A[i] *= o.cw; lab.B[i] *= o.cw; }
    let lbl = kmeans(lab, N, o.k), KK = o.k; if (o.unmix) { lbl = unmixAA(lab, lbl, KK, W, H, o); KK = lbl.K; } if (o.dbg) { const c = new Int32Array(KK); for (let i = 0; i < N; i++) c[lbl[i]]++; console.log('SEED A', JSON.stringify([...c].map((v, k) => [v, Math.round(lbl.cx[k*3]), Math.round(lbl.cx[k*3+1]), Math.round(lbl.cx[k*3+2])]).filter(x => x[0] > 300))); } if (o.blend > 0) lbl = dropBlends(lab, lbl, KK, o.blend, o.bkeep, W, H, o.ikeep); if (o.dbg) { const c = new Int32Array(KK); for (let i = 0; i < N; i++) c[lbl[i]]++; console.log('SEED B', JSON.stringify([...c].map((v, k) => [v, k]).filter(x => x[0] > 300))); } const {comp, R: R0} = components(lbl, W, H);
    // statistik awal
    const st = new Float64Array(R0 * NS), chn = [lab.L, lab.A, lab.B];
    for (let i = 0; i < N; i++) { const r = comp[i] * NS, x = i % W + 0.5, y = ((i / W) | 0) + 0.5; st[r]++; st[r+1] += x; st[r+2] += y; st[r+3] += x*x; st[r+4] += x*y; st[r+5] += y*y;
      for (let c = 0; c < 3; c++) { const v = chn[c][i], q = r + 6 + c * 4; st[q] += v; st[q+1] += x*v; st[q+2] += y*v; st[q+3] += v*v; } }
    const adj = Array.from({length: R0}, () => new Set());
    for (let i = 0; i < N; i++) { const x = i % W, a = comp[i]; if (x < W-1) { const b = comp[i+1]; if (a !== b) { adj[a].add(b); adj[b].add(a); } } if (i + W < N) { const b = comp[i+W]; if (a !== b) { adj[a].add(b); adj[b].add(a); } } }
    const par = new Int32Array(R0).map((_, i) => i), ver = new Int32Array(R0), alive = new Uint8Array(R0).fill(1), sse = new Float64Array(R0);
    for (let r = 0; r < R0; r++) sse[r] = sseOf(st.subarray(r * NS, r * NS + NS));
    const tmp = new Float64Array(NS); let count = R0;
    const evalPair = (a, b, tauD, tau) => {
      for (let q = 0; q < NS; q++) tmp[q] = st[a*NS+q] + st[b*NS+q];
      const su = sseOf(tmp), nA = st[a*NS], nB = st[b*NS], mn = Math.min(nA, nB), dS = Math.max(0, su - sse[a] - sse[b]);
      let dE = 0; for (let c = 0; c < 3; c++) { const m = st[a*NS+6+c*4]/nA - st[b*NS+6+c*4]/nB; dE += m*m; } dE = Math.sqrt(dE);
      const per = dS / (3 * mn), ok = mn <= o.minPx || (dE <= o.dE && per <= tauD * tauD && su / (3 * tmp[0]) <= tau * tau);
      return {k: dS / mn, ok, su};
    };
    const mergePass = (tauD, tau) => {
      const h = new Heap();
      for (let a = 0; a < R0; a++) if (alive[a]) for (const b of adj[a]) if (b > a) { const e = evalPair(a, b, tauD, tau); if (e.ok) h.push({k: e.k, a, b, va: ver[a], vb: ver[b]}); }
      while (h.size) {
        const e = h.pop(); if (!alive[e.a] || !alive[e.b] || ver[e.a] !== e.va || ver[e.b] !== e.vb) continue;
        const {a, b} = e; // gabungkan b ke a
        for (let q = 0; q < NS; q++) st[a*NS+q] += st[b*NS+q];
        const big = o.fastmerge !== 0 && st[a*NS] >= (o.fmr || 30) * st[b*NS]; // a jauh lebih besar dari b: statistik a nyaris tak berubah
        sse[a] = sseOf(st.subarray(a*NS, a*NS+NS)); alive[b] = 0; par[b] = a; if (!big) ver[a]++; ver[b]++; count--;
        const nbB = big ? [...adj[b]] : null;
        for (const nb of adj[b]) { adj[nb].delete(b); if (nb !== a) { adj[nb].add(a); adj[a].add(nb); } } adj[a].delete(b); adj[b].clear();
        for (const nb of (big ? nbB : adj[a])) { if (nb === a) continue; const x = Math.min(a, nb), y = Math.max(a, nb); const ee = evalPair(x, y, tauD, tau); if (ee.ok) h.push({k: ee.k, a: x, b: y, va: ver[x], vb: ver[y]}); }
      }
    };
    let tauD = o.tau, tau = o.tau * 1.2, rounds = 0;
    mergePass(tauD, tau);
    while (count > o.target && rounds < 14) { tauD *= 1.25; tau *= 1.25; rounds++; mergePass(tauD, tau); }
    const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    const idMap = new Int32Array(R0).fill(-1); let R = 0; for (let r = 0; r < R0; r++) if (alive[r]) idMap[r] = R++;
    const L2 = new Int32Array(N); for (let i = 0; i < N; i++) L2[i] = idMap[find(comp[i])];
    if (o.thin > 0) { // area setipis <=2 px hilang saat dihaluskan -> celah. Serap ke tetangga yang warnanya terdekat (garis tipis = tugas lapisan garis)
      for (let pass = 0; pass < 3; pass++) {
        const core = new Uint8Array(R);
        for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, l = L2[i]; if (core[l]) continue;
          if (L2[i-1] === l && L2[i+1] === l && L2[i-W] === l && L2[i+W] === l && L2[i-W-1] === l && L2[i-W+1] === l && L2[i+W-1] === l && L2[i+W+1] === l) core[l] = 1; }
        const mc = new Float64Array(R * 4); for (let i = 0; i < N; i++) { const l = L2[i] * 4; mc[l]++; mc[l+1] += lab.L[i]; mc[l+2] += lab.A[i]; mc[l+3] += lab.B[i]; }
        let moved = 0; const nl = L2.slice();
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, l = L2[i]; if (core[l]) continue;
          let best = -1, bd = 1e30; const m = l * 4, n0 = mc[m] || 1, cl = mc[m+1]/n0, ca = mc[m+2]/n0, cb = mc[m+3]/n0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue; const l2 = L2[yy * W + xx]; if (l2 === l || !core[l2]) continue;
            const m2 = l2 * 4, n2 = mc[m2], dd = (mc[m2+1]/n2 - cl) ** 2 + (mc[m2+2]/n2 - ca) ** 2 + (mc[m2+3]/n2 - cb) ** 2; if (dd < bd) { bd = dd; best = l2; } }
          if (best >= 0) { nl[i] = best; moved++; } }
        L2.set(nl); if (!moved) break;
      }
    }
    // wilayah tipis (pita anti-alias/halo): seluruh pikselnya dipindah ke tetangga yang warnanya paling dekat
    if (o.rthin > 0) { const R2 = 2, cntr = new Int32Array(R), deep = new Int32Array(R);
      for (let y = R2; y < H - R2; y++) for (let x = R2; x < W - R2; x++) { const i = y * W + x, r = L2[i]; cntr[r]++; if (L2[i-R2] === r && L2[i+R2] === r && L2[i-R2*W] === r && L2[i+R2*W] === r && L2[i-R2*W-R2] === r && L2[i+R2*W+R2] === r && L2[i-R2*W+R2] === r && L2[i+R2*W-R2] === r) deep[r]++; }
      const kill = new Uint8Array(R); for (let r = 0; r < R; r++) if (cntr[r] > 0 && cntr[r] < (o.rbig || 0.02) * N && deep[r] / cntr[r] < o.rthin) kill[r] = 1;
      const nl = L2.slice(); let any = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, r = L2[i]; if (!kill[r]) continue; any++;
        let best = -1, bd = 1e30; for (let dy = -4; dy <= 4; dy += 2) for (let dx = -4; dx <= 4; dx += 2) { const yy = y + dy, xx = x + dx; if (yy < 0 || yy >= H || xx < 0 || xx >= W) continue; const j = yy * W + xx, q = L2[j]; if (kill[q]) continue; const dl = lab.L[i] - lab.L[j], da = lab.A[i] - lab.A[j], db = lab.B[i] - lab.B[j], dd = dl*dl + da*da + db*db; if (dd < bd) { bd = dd; best = q; } }
        if (best >= 0) nl[i] = best; }
      L2.set(nl); }
    // bbox + statistik RGB akhir
    const bb = new Int32Array(R * 4); for (let r = 0; r < R; r++) { bb[r*4] = 1e9; bb[r*4+1] = 1e9; bb[r*4+2] = -1; bb[r*4+3] = -1; }
    const cnt = new Float64Array(R);
    for (let i = 0; i < N; i++) { const r = L2[i], x = i % W, y = (i / W) | 0, b = r * 4; if (x < bb[b]) bb[b] = x; if (y < bb[b+1]) bb[b+1] = y; if (x > bb[b+2]) bb[b+2] = x; if (y > bb[b+3]) bb[b+3] = y; cnt[r]++; }
    const rst = new Float64Array(R * NS), rgb = [0, 1, 2];
    for (let i = 0; i < N; i++) { const r = L2[i] * NS, x = i % W + 0.5, y = ((i / W) | 0) + 0.5; rst[r]++; rst[r+1] += x; rst[r+2] += y; rst[r+3] += x*x; rst[r+4] += x*y; rst[r+5] += y*y;
      for (const c of rgb) { const v = px[i * 4 + c], q = r + 6 + c * 4; rst[q] += v; rst[q+1] += x*v; rst[q+2] += y*v; rst[q+3] += v*v; } }
    // warna inti: median piksel yang seluruh tetangganya satu wilayah (bebas anti-alias/halo)
    const coreMed = new Float64Array(R * 3).fill(-1);
    if (o.core) { const HG = new Uint32Array(R * 3 * 256), cc = new Int32Array(R);
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, r = L2[i]; if (L2[i-1] === r && L2[i+1] === r && L2[i-W] === r && L2[i+W] === r) { cc[r]++; for (let c = 0; c < 3; c++) HG[(r * 3 + c) * 256 + px[i * 4 + c]]++; } }
      for (let r = 0; r < R; r++) if (cc[r] >= 20) for (let c = 0; c < 3; c++) { let t = 0; const h = (r * 3 + c) * 256; for (let v = 0; v < 256; v++) { t += HG[h + v]; if (t * 2 >= cc[r]) { coreMed[r * 3 + c] = v; break; } } } }
    const defs = [], shapes = [], f2 = (x) => Math.round(x * 100) / 100, hex = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
    const majors = []; for (let r = 0; r < R; r++) if (cnt[r] >= 0.01 * N) majors.push([0, 1, 2].map((c) => (o.core && coreMed[r*3] >= 0) ? coreMed[r*3+c] : rst[r*NS+6+c*4] / rst[r*NS]));
    const items = []; let nodes = 0, nGrad = 0;
    for (let r = 0; r < R; r++) {
      if (!cnt[r]) continue;
      const pd = 3 + Math.max(1, Math.round(o.sm)) * o.bp, x0 = bb[r*4] - pd, y0 = bb[r*4+1] - pd, w = bb[r*4+2] - bb[r*4] + 1 + 2 * pd, h = bb[r*4+3] - bb[r*4+1] + 1 + 2 * pd;
      let ind = new Float32Array(w * h);
      for (let y = bb[r*4+1]; y <= bb[r*4+3]; y++) for (let x = bb[r*4]; x <= bb[r*4+2]; x++) if (L2[y * W + x] === r) ind[(y - y0) * w + (x - x0)] = 1;
      if (o.sub && coreMed[r*3] >= 0) { // medan cakupan sub-piksel dari piksel asli: C = t*A + (1-t)*B (tanpa blur)
        const cr = [coreMed[r*3], coreMed[r*3+1], coreMed[r*3+2]], fld = ind.slice(), RR = 2;
        for (let y = bb[r*4+1] - RR; y <= bb[r*4+3] + RR; y++) for (let x = bb[r*4] - RR; x <= bb[r*4+2] + RR; x++) { if (x < 0 || y < 0 || x >= W || y >= H) continue; const i = y * W + x, k = (y - y0) * w + (x - x0);
          // tetangga terdekat yang bukan wilayah ini (atau, bila pikselnya di luar, label sendiri) sebagai lawan warna
          let q = -1, qd = 1e9, near = false;
          for (let dy = -RR; dy <= RR; dy++) for (let dx = -RR; dx <= RR; dx++) { const yy = y + dy, xx = x + dx; if (yy < 0 || yy >= H || xx < 0 || xx >= W) continue; const j = yy * W + xx, lj = L2[j]; if (lj === r) { near = true; } else if (coreMed[lj*3] >= 0) { const dd = dx*dx + dy*dy; if (dd < qd) { qd = dd; q = lj; } } }
          if (!near || q < 0) continue; const own = L2[i];
          const cq = [coreMed[q*3], coreMed[q*3+1], coreMed[q*3+2]], vx = cr[0]-cq[0], vy = cr[1]-cq[1], vz = cr[2]-cq[2], l2 = vx*vx+vy*vy+vz*vz; if (l2 < 900) continue;
          const pr = px[i*4]-cq[0], pg = px[i*4+1]-cq[1], pb = px[i*4+2]-cq[2], t = (pr*vx + pg*vy + pb*vz) / l2; if (t < -0.15 || t > 1.15) continue;
          const ex = pr - t*vx, ey = pg - t*vy, ez = pb - t*vz; if (ex*ex + ey*ey + ez*ez > (o.sres || 900)) continue;
          fld[k] = Math.max(0, Math.min(1, t)); }
        ind = fld; }
      let d = '', gx0 = 1e9, gy0 = 1e9, gx1 = -1e9, gy1 = -1e9, encl = 0, outer = null;
      if (o.potrace && typeof PT !== 'undefined') {   // kurva dari Potrace: mask biner (medan sub-piksel >= 0.5); tanpa blur dan penghalusan sendiri
        const mk = new Uint8Array(w * h); for (let i = 0; i < mk.length; i++) mk[i] = ind[i] >= 0.5 ? 1 : 0;
        outer = [];
        for (const sh of PT.trace(mk, w, h, {turd: o.pturd == null ? 8 : o.pturd, ox: x0, oy: y0})) {
          const P = sh.pts; outer.push(P); encl = Math.max(encl, Math.abs(LA.area(P))); nodes += sh.n; d += sh.d;
          for (const q of P) { if (q[0] < gx0) gx0 = q[0]; if (q[0] > gx1) gx1 = q[0]; if (q[1] < gy0) gy0 = q[1]; if (q[1] > gy1) gy1 = q[1]; }
        }
      } else {
      for (let q = 0; q < o.bp; q++) ind = LA.boxBlur(ind, w, h, Math.max(1, Math.round(o.sm))); let pk = 0; for (let i = 0; i < ind.length; i++) if (ind[i] > pk) pk = ind[i]; const lv = Math.min(o.level, o.adapt * pk); for (let i = 0; i < ind.length; i++) ind[i] -= lv;
      let loops = LA.contours(ind, w, h).map((Lp) => Lp.map((q) => [q[0] + x0 + 0.5, q[1] + y0 + 0.5])).filter((P) => Math.abs(LA.area(P)) >= 3);
      if (!loops.length) continue;
      const bbx = loops.map((P) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const q of P) { if (q[0] < a) a = q[0]; if (q[0] > c) c = q[0]; if (q[1] < b) b = q[1]; if (q[1] > d) d = q[1]; } return [a, b, c, d]; });
      outer = loops.filter((P, i) => !loops.some((Q, j) => j !== i && Math.abs(LA.area(Q)) > Math.abs(LA.area(P)) && bbx[i][0] >= bbx[j][0] && bbx[i][1] >= bbx[j][1] && bbx[i][2] <= bbx[j][2] && bbx[i][3] <= bbx[j][3] && LA.pip(P[0], Q)));
      for (let P of outer) {
        for (let q = 0; q < o.li; q++) P = LA.smoothLoop(P, o.lsm, o.cth); const cs = LA.fitLoop(P, o.eps); if (!cs) continue;
        for (const q of P) { if (q[0] < gx0) gx0 = q[0]; if (q[0] > gx1) gx1 = q[0]; if (q[1] < gy0) gy0 = q[1]; if (q[1] > gy1) gy1 = q[1]; }
        encl = Math.max(encl, Math.abs(LA.area(P)));
        d += `M${f2(cs[0][0][0])} ${f2(cs[0][0][1])}`; for (const c of cs) d += `C${f2(c[1][0])} ${f2(c[1][1])} ${f2(c[2][0])} ${f2(c[2][1])} ${f2(c[3][0])} ${f2(c[3][1])}`; d += 'Z'; nodes += cs.length;
      }
      }
      if (!d) continue;
      // isi: datar atau gradien 2 warna dari bidang kuadrat terkecil RGB
      const s = rst.subarray(r * NS, r * NS + NS), n = s[0], mx = s[1] / n, my = s[2] / n, cxx = s[3] - n*mx*mx, cxy = s[4] - n*mx*my, cyy = s[5] - n*my*my, det = cxx*cyy - cxy*cxy;
      let mean = [0, 1, 2].map((c) => s[6 + c*4] / n), snapped = false; if (o.core && coreMed[r*3] >= 0) mean = [coreMed[r*3], coreMed[r*3+1], coreMed[r*3+2]];
      if (o.blend > 0 && cnt[r] < (o.snap || 0.002) * N) { let bd = 1e9, bm = null; for (const M of majors) { const dd = Math.hypot(M[0]-mean[0], M[1]-mean[1], M[2]-mean[2]); if (dd < bd) { bd = dd; bm = M; } } if (bm && (bd < 70 || cnt[r] < 0.0006 * N)) { mean = bm; snapped = true; } }
      let fill = '#' + mean.map(hex).join('');
      if (!snapped && n >= 60 && det > 1e-6 * (cxx + cyy) * (cxx + cyy) && det > 1e-9) {
        const gs = [], flatSSE = [], planeSSE = [];
        for (let c = 0; c < 3; c++) { const o2 = 6 + c*4, sc = s[o2], cc = s[o2+3] - sc*sc/n, cxc = s[o2+1] - mx*sc, cyc = s[o2+2] - my*sc, gx = (cxc*cyy - cyc*cxy)/det, gy = (cyc*cxx - cxc*cxy)/det; gs.push([gx, gy]); flatSSE.push(cc); planeSSE.push(Math.max(0, cc - (gx*cxc + gy*cyc))); }
        const fS = flatSSE[0] + flatSSE[1] + flatSSE[2], pS = planeSSE[0] + planeSSE[1] + planeSSE[2];
        // arah dominan (vektor eigen matriks gradien 2x2)
        let a11 = 0, a12 = 0, a22 = 0; for (const [gx, gy] of gs) { a11 += gx*gx; a12 += gx*gy; a22 += gy*gy; }
        const ang = 0.5 * Math.atan2(2 * a12, a11 - a22), ux = Math.cos(ang), uy = Math.sin(ang);
        const slope = gs.map(([gx, gy]) => gx * ux + gy * uy);
        // rentang proyeksi dari kontur
        let tmin = 1e9, tmax = -1e9; for (const P of outer) for (const q of P) { const t = (q[0] - mx) * ux + (q[1] - my) * uy; if (t < tmin) tmin = t; if (t > tmax) tmax = t; }
        const c0 = mean.map((m, c) => m + slope[c] * tmin), c1 = mean.map((m, c) => m + slope[c] * tmax), dmax = Math.max(...c0.map((v, c) => Math.abs(c1[c] - v)));
        if (fS - pS > 0.3 * fS && dmax >= 10) {
          const bw = Math.max(1e-6, gx1 - gx0), bh = Math.max(1e-6, gy1 - gy0), id = 'g' + defs.length;
          const X1 = (mx + ux * tmin - gx0) / bw, Y1 = (my + uy * tmin - gy0) / bh, X2 = (mx + ux * tmax - gx0) / bw, Y2 = (my + uy * tmax - gy0) / bh;
          defs.push(`<linearGradient id="${id}" x1="${X1.toFixed(5)}" y1="${Y1.toFixed(5)}" x2="${X2.toFixed(5)}" y2="${Y2.toFixed(5)}"><stop offset="0" stop-color="#${c0.map(hex).join('')}"/><stop offset="1" stop-color="#${c1.map(hex).join('')}"/></linearGradient>`);
          fill = `url(#${id})`; nGrad++;
        }
      }
      items.push({encl, el: `<path fill="${fill}" d="${d}"/>`});
    }
    items.sort((a, b) => b.encl - a.encl);                       // wadah lebih besar digambar lebih dulu
    const bgc = (() => { let bi = 0; for (let r = 1; r < R; r++) if (cnt[r] > cnt[bi]) bi = r; return '#' + [0,1,2].map((c) => hex(rst[bi*NS+6+c*4]/rst[bi*NS])).join(''); })();
    let lineSvg = '', lineN = 0;
    if (o.lines) { const tr = LA.trace(img, W, H, {delta: o.ld, thick: 3, up: o.lup, eps: 0.4, dark: true, minArea: o.lmin, minPeak: o.lpk, minDim: o.ldim, abs: o.labs, minW: o.lw}); lineN = tr.loops; const dk = (c) => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(c); if (!m || o.lk >= 1) return c; return '#' + [1, 2, 3].map((q) => hex(parseInt(m[q], 16) * o.lk)).join(''); };
      if (o.lbright > 0) { const lum = (x, y) => { x = Math.max(0, Math.min(W - 1, Math.round(x))); y = Math.max(0, Math.min(H - 1, Math.round(y))); const k = (y * W + x) * 4; return 0.299 * px[k] + 0.587 * px[k+1] + 0.114 * px[k+2]; };
        for (const l of tr.layers) l.d = l.d.split(/(?=M)/).filter((sp) => { const v = (sp.match(/-?\d+\.?\d*/g) || []).map(Number); if (v.length < 4) return false; let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i + 1 < v.length; i += 2) { a = Math.min(a, v[i]); c = Math.max(c, v[i]); b = Math.min(b, v[i+1]); d = Math.max(d, v[i+1]); }
          const m = 5, pts = [[a-m,b-m],[(a+c)/2,b-m],[c+m,b-m],[a-m,(b+d)/2],[c+m,(b+d)/2],[a-m,d+m],[(a+c)/2,d+m],[c+m,d+m]]; let br = 0; for (const p of pts) br += lum(p[0], p[1]); return br / pts.length > o.lbright; }).join(''); }
      lineSvg = tr.layers.map((l, i) => `<g id="garis-${i + 1}"><path fill="${dk(l.color)}" d="${l.d}"/></g>`).join('\n'); nodes += tr.nodes || 0; }
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" data-bezier="1" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">\n<defs>${defs.join('')}</defs>\n<rect width="${W}" height="${H}" fill="${bgc}"/>
<g id="warna-1">\n${items.map((x) => x.el).join('\n')}\n</g>\n${lineSvg}\n</svg>\n`;
    return {svg, lineN, W, H, regions0: R0, regions: R, shapes: items.length, nodes, gradients: nGrad, rounds, ms: Math.round(performance.now() - t0)};
  }
  // deteksi jenis gambar dari statistik sederhana (dipakai preset "Otomatis")
  function analyze(img) {
    const sc = Math.min(1, 700 / Math.max(img.width, img.height)), W = Math.max(8, Math.round(img.width * sc)), H = Math.max(8, Math.round(img.height * sc));
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d', {willReadFrequently: true}); c.drawImage(img, 0, 0, W, H);
    const d = c.getImageData(0, 0, W, H).data, N = W * H, g = new Float32Array(N), cnt = new Int32Array(32768);
    for (let i = 0; i < N; i++) { g[i] = 0.299 * d[i*4] + 0.587 * d[i*4+1] + 0.114 * d[i*4+2]; cnt[((d[i*4] >> 3) << 10) | ((d[i*4+1] >> 3) << 5) | (d[i*4+2] >> 3)]++; }
    let bins = 0; const top = []; for (let k = 0; k < 32768; k++) { if (cnt[k] >= 0.001 * N) bins++; if (cnt[k]) top.push(cnt[k]); }
    top.sort((a, b) => b - a); let cov6 = 0; for (let i = 0; i < 6 && i < top.length; i++) cov6 += top[i]; cov6 /= N;
    // simpangan baku lokal 7x7 (integral image)
    const I = new Float64Array((W+1)*(H+1)), I2 = new Float64Array((W+1)*(H+1));
    for (let y = 0; y < H; y++) { let r = 0, r2 = 0; for (let x = 0; x < W; x++) { const v = g[y*W+x]; r += v; r2 += v*v; I[(y+1)*(W+1)+x+1] = I[y*(W+1)+x+1] + r; I2[(y+1)*(W+1)+x+1] = I2[y*(W+1)+x+1] + r2; } }
    let flat = 0, ramp = 0, edge = 0; const R = 3;
    for (let y = R; y < H - R; y++) for (let x = R; x < W - R; x++) {
      const x0 = x - R, y0 = y - R, x1 = x + R + 1, y1 = y + R + 1, n = (2*R+1) ** 2;
      const s = I[y1*(W+1)+x1] - I[y0*(W+1)+x1] - I[y1*(W+1)+x0] + I[y0*(W+1)+x0], s2 = I2[y1*(W+1)+x1] - I2[y0*(W+1)+x1] - I2[y1*(W+1)+x0] + I2[y0*(W+1)+x0];
      const sd = Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2)); const i = y*W+x, gm = Math.hypot(g[i+1] - g[i-1], g[i+W] - g[i-W]) / 2;
      if (sd < 1) flat++; else if (sd < 5 && gm > 0.4) ramp++; if (sd >= 12) edge++; }
    const M = (W - 2*R) * (H - 2*R); flat /= M; ramp /= M; edge /= M;
    const rr = ramp / (1 - flat + 1e-9);
    let type = 'logo'; if (edge < 0.06 && rr > 0.33) type = 'gradien'; else if (cov6 > 0.88 && bins < 30) type = 'crisp'; else if (cov6 < 0.7 && bins > 60) type = 'anime'; else if (bins > 60) type = 'anime';
    return {type, cov6, bins, flat, ramp: rr, edge};
  }
  return {run, analyze};
})();
/* ===== EKSPERIMEN SELESAI ===== */

module.exports = {EXP};
