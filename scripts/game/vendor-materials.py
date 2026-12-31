"""Curate two known Poly Haven CC0 materials; run manually, never at app startup.

Preserves 2048px maps, converts JPEG to WebP (quality 92) for local delivery, and emits
source/creator/licence/upstream and packaged hashes as TTL for review. No generated art.
Usage: python3 scripts/game/vendor-materials.py /path/to/download-cache
"""
import hashlib
import io
import json
from pathlib import Path
import sys
import urllib.request
from PIL import Image

PACKS = {'brick': 'castle_brick_02_red', 'wood': 'medieval_wood'}

def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'ReckonsAI asset curation'})
    return urllib.request.urlopen(req, timeout=60).read()

def main(cache):
    cache.mkdir(parents=True, exist_ok=True)
    dest = Path('static/assets/materials'); dest.mkdir(parents=True, exist_ok=True)
    receipts = []
    for material, slug in PACKS.items():
        info = json.loads(get('https://api.polyhaven.com/info/' + slug))
        files = json.loads(get('https://api.polyhaven.com/files/' + slug))
        for channel, key in [('color', 'Diffuse'), ('normal', 'nor_gl'), ('arm', 'arm')]:
            entry = files[key]['2k']['jpg']
            url = entry['url']
            assert url.startswith('https://dl.polyhaven.org/file/ph-assets/Textures/jpg/2k/')
            original = cache / url.split('/')[-1]
            if not original.exists(): original.write_bytes(get(url))
            data = original.read_bytes()
            assert len(data) == entry['size'] and hashlib.md5(data).hexdigest() == entry['md5']
            image = Image.open(io.BytesIO(data)); assert image.size == (2048, 2048)
            path = dest / f'spell-{material}-{channel}.webp'
            image.save(path, 'WEBP', quality=92, method=6)
            packed = path.read_bytes()
            subject = f'kb:spell-material-{material}-{channel}'
            creators = ', '.join(json.dumps(a) for a in info['authors'])
            receipts.append(f'''{subject} rdf:type ktype:Concept ; rdfs:label "{info['name']} / {channel}" ;
    kpred:description "Bundled 2048px {channel} map, JPEG converted to WebP quality 92; no resizing. Poly Haven CC0." ;
    kpred:asset-path "{path.as_posix().removeprefix('static/')}" ; kpred:creator {creators} ;
    kpred:license "CC0-1.0" ; kpred:source-url <https://polyhaven.com/a/{slug}> ;
    kpred:license-url <https://polyhaven.com/license> ; kpred:download-url <{url}> ;
    kpred:sha256 "{hashlib.sha256(packed).hexdigest()}" ;
    kpred:upstream-sha256 "{hashlib.sha256(data).hexdigest()}" ; kpred:byte-size {len(packed)} .''')
            print(path, len(packed))
    (cache / 'material-receipts.ttl').write_text('\n\n'.join(receipts) + '\n')

if __name__ == '__main__': main(Path(sys.argv[1]))
