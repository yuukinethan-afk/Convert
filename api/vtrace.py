# Vektorisasi gratis memakai VTracer (visioncortex). Tanpa API key, jalan di server Vercel (Python).
import base64
import json
import os
from http.server import BaseHTTPRequestHandler

import sys
import tempfile

# Impor library asli 'vtracer' walau di folder api/ ada file lain bernama sama
_here = os.path.dirname(os.path.abspath(__file__))
_saved = list(sys.path)
sys.path = [p for p in sys.path if os.path.abspath(p or '.') != _here]
sys.modules.pop('vtracer', None)
try:
    import vtracer
finally:
    sys.path = _saved


def clamp(v, lo, hi, default):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return default
    return max(lo, min(hi, v))


class handler(BaseHTTPRequestHandler):
    def _send(self, code, obj):
        data = json.dumps(obj).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        code = os.environ.get('ACCESS_CODE')
        if code and self.headers.get('x-access-code') != code:
            return self._send(401, {'error': 'Kode akses salah atau belum diisi.'})
        try:
            n = int(self.headers.get('Content-Length') or 0)
            body = json.loads(self.rfile.read(n) or b'{}')
            b64 = body.get('image')
            if not isinstance(b64, str) or not b64:
                return self._send(400, {'error': 'Field image (base64 PNG) wajib.'})
            if ',' in b64[:64]:
                b64 = b64.split(',', 1)[1]
            img = base64.b64decode(b64)
            kw = dict(
                colormode='color',
                hierarchical='stacked' if body.get('hierarchical') != 'cutout' else 'cutout',
                mode='spline',
                filter_speckle=int(clamp(body.get('filter_speckle'), 0, 128, 12)),
                color_precision=int(clamp(body.get('color_precision'), 1, 8, 5)),
                layer_difference=int(clamp(body.get('layer_difference'), 0, 128, 32)),
                corner_threshold=int(clamp(body.get('corner_threshold'), 0, 180, 60)),
                length_threshold=clamp(body.get('length_threshold'), 0.5, 20, 8),
                max_iterations=10,
                splice_threshold=45,
                path_precision=8,
            )
            if hasattr(vtracer, 'Config'):
                # vtracer versi baru (API Config)
                cfg = vtracer.Config(
                    clustering='color-cluster',
                    hierarchical=kw['hierarchical'], mode='spline',
                    filter_speckle=kw['filter_speckle'], color_precision=kw['color_precision'],
                    layer_difference=kw['layer_difference'], corner_threshold=kw['corner_threshold'],
                    length_threshold=kw['length_threshold'], max_iterations=10, splice_threshold=45,
                    path_precision=3, optimize=0,
                )
                svg = cfg.convert_bytes(img)
            elif hasattr(vtracer, 'convert_raw_image_to_svg'):
                svg = vtracer.convert_raw_image_to_svg(img, img_format='png', **kw)
            elif hasattr(vtracer, 'convert_image_to_svg_py'):
                with tempfile.TemporaryDirectory() as td:
                    pin, pout = os.path.join(td, 'in.png'), os.path.join(td, 'out.svg')
                    with open(pin, 'wb') as f:
                        f.write(img)
                    vtracer.convert_image_to_svg_py(pin, pout, **kw)
                    with open(pout, 'r', encoding='utf-8') as f:
                        svg = f.read()
            else:
                return self._send(500, {'error': 'VTracer salah: isi=' + ','.join(x for x in dir(vtracer) if not x.startswith('_'))})
            if '<svg' not in svg:
                return self._send(502, {'error': 'VTracer tidak mengembalikan SVG.'})
            self._send(200, {'svg': svg})
        except Exception as e:
            self._send(500, {'error': 'VTracer: ' + str(e)})
