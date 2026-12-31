"""Package reviewed Kenney GLBs from local upstream archives, embedding their colour maps.

No geometry is changed. Inputs are the three original CC0 zip archives plus the 1K Poly Haven
HDRI. Network acquisition is separate; source pages, authors, hashes and licences are graph data.
Usage: python3 scripts/game/vendor-assets.py /path/to/reviewed-downloads
"""
import hashlib
import json
import posixpath
from pathlib import Path
import struct
import sys
import zipfile

PACKS = {
    'pirate-kit': {'crate': 'crate', 'bottle': 'bottle', 'chest': 'chest', 'barrel': 'barrel'},
    'furniture-kit': {'books': 'books', 'table': 'tableRound', 'chair': 'chairRounded', 'bookcase': 'bookcaseClosedWide', 'plant': 'pottedPlant'},
    'nature-kit': {'oak': 'tree_oak', 'pine': 'tree_pineTallA', 'rock': 'rock_largeA', 'flowers': 'flower_purpleA'},
}

def embed_images(data, archive, name):
    assert data[:4] == b'glTF' and struct.unpack_from('<I', data, 4)[0] == 2
    length = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20 + length])
    offset = 20 + length
    size, kind = struct.unpack_from('<II', data, offset)
    assert kind == 0x004E4942 and len(doc['buffers']) == 1
    binary = bytearray(data[offset + 8:offset + 8 + size])
    for image in doc.get('images', []):
        uri = image.get('uri')
        if not uri or uri.startswith('data:'):
            continue
        texture = archive.read(posixpath.normpath(posixpath.join(posixpath.dirname(name), uri)))
        assert texture.startswith(b'\x89PNG'), 'Only reviewed local PNG colour maps are embedded'
        binary.extend(b'\0' * (-len(binary) % 4))
        view = {'buffer': 0, 'byteOffset': len(binary), 'byteLength': len(texture)}
        image['bufferView'] = len(doc.setdefault('bufferViews', []))
        doc['bufferViews'].append(view)
        image['mimeType'] = 'image/png'
        del image['uri']
        binary.extend(texture)
    binary.extend(b'\0' * (-len(binary) % 4))
    doc['buffers'][0]['byteLength'] = len(binary)
    encoded = json.dumps(doc, separators=(',', ':')).encode()
    encoded += b' ' * (-len(encoded) % 4)
    return struct.pack('<4sII', b'glTF', 2, 28 + len(encoded) + len(binary)) + struct.pack('<II', len(encoded), 0x4E4F534A) + encoded + struct.pack('<II', len(binary), 0x004E4942) + binary

def main(root):
    dest = Path('static/assets/models'); dest.mkdir(parents=True, exist_ok=True)
    licences = Path('static/assets/licenses'); licences.mkdir(parents=True, exist_ok=True)
    records = []
    for pack, entries in PACKS.items():
        with zipfile.ZipFile(root / (pack + '.zip')) as archive:
            licence = next(n for n in archive.namelist() if n.lower().endswith('license.txt'))
            evidence = archive.read(licence)
            assert b'Creative Commons Zero, CC0' in evidence
            # Preserve the licence wording while normalizing upstream CRLF/trailing whitespace.
            (licences / ('kenney-' + pack + '.txt')).write_text('\n'.join(line.rstrip() for line in evidence.decode('utf-8').splitlines()) + '\n')
            for slug, stem in entries.items():
                name = next(n for n in archive.namelist() if n.endswith('/' + stem + '.glb'))
                original = archive.read(name)
                data = embed_images(original, archive, name)
                path = dest / ('spell-' + slug + '.glb'); path.write_bytes(data)
                records.append({'slug': slug, 'pack': pack, 'archivePath': name, 'path': str(path), 'bytes': len(data),
                    'sha256': hashlib.sha256(data).hexdigest(), 'upstreamSha256': hashlib.sha256(original).hexdigest()})
    hdr = (root / 'spell-sky.hdr').read_bytes()
    assert hdr.startswith(b'#?RADIANCE') and len(hdr) < 2_000_000
    sky = Path('static/assets/environments'); sky.mkdir(parents=True, exist_ok=True)
    (sky / 'spell-sky.hdr').write_bytes(hdr)
    records.append({'slug': 'sky', 'path': 'static/assets/environments/spell-sky.hdr', 'bytes': len(hdr), 'sha256': hashlib.sha256(hdr).hexdigest(),
        'source': 'https://polyhaven.com/a/kloppenheim_06_puresky', 'authors': ['Greg Zaal', 'Jarod Guest']})
    (root / 'selected.json').write_text(json.dumps(records, indent=2))
    print(f'Packaged {len(records) - 1} models and one HDRI ({sum(r["bytes"] for r in records)} bytes).')

if __name__ == '__main__':
    main(Path(sys.argv[1]))
