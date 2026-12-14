// Vercel Serverless Function: menjalankan Ningen Engine di server (gambar -> SVG).
// Butuh dependency "sharp" di package.json dan maxDuration di vercel.json (lihat README di bawah).
const sharp = require('sharp');
const {EXP} = require('./_engine.js');

const MAX_SIDE = 2000;
function cleanOpts(o) {
  const out = {};
  if (!o || typeof o !== 'object') return out;
  for (const k of Object.keys(o)) {
    if (!/^[a-zA-Z0-9]{1,12}$/.test(k)) continue;
    const v = o[k];
    if (typeof v === 'number' && isFinite(v)) out[k] = v;
    else if (typeof v === 'boolean') out[k] = v;
  }
  if (out.maxDim > MAX_SIDE || !out.maxDim) out.maxDim = Math.min(out.maxDim || 1100, MAX_SIDE);
  if (out.up > 4) out.up = 4;
  return out;
}

module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(JSON.stringify({error: 'POST saja'})); }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
    if (!body.image || typeof body.image !== 'string') throw new Error('image kosong');
    const buf = Buffer.from(body.image, 'base64');
    if (buf.length > 4500000) throw new Error('gambar terlalu besar');
    const {data, info} = await sharp(buf).rotate().flatten({background: '#ffffff'}).resize({width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true}).ensureAlpha().raw().toBuffer({resolveWithObject: true});
    const img = {width: info.width, height: info.height, _buf: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length)};
    const r = EXP.run(img, cleanOpts(body.opts));
    res.statusCode = 200;
    res.end(JSON.stringify({svg: r.svg, shapes: r.shapes, nodes: r.nodes, gradients: r.gradients, regions0: r.regions0, ms: r.ms, W: r.W, H: r.H}));
  } catch (e) {
    res.statusCode = 500; res.end(JSON.stringify({error: String(e && e.message || e)}));
  }
};
