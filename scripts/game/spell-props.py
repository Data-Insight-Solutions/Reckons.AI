#!/usr/bin/env python3
"""The scanned things and materials of the spell game (F314): fetched from Poly Haven, all CC0, made small enough for a phone.

  python3 scripts/game/spell-props.py            fetch what is missing, make the models and materials, write the credits
  python3 scripts/game/spell-props.py chest pit  only these

Poly Haven asks for nothing back; its API is made for this (https://polyhaven.com/llms.txt). Every download is compared
with the checksum its API gives. Needs Blender 4 or later and Pillow. The credits, addresses and checksums go into static/starter-spellbook.ttl.
"""
import concurrent.futures, hashlib, json, os, subprocess, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORK = Path(os.environ.get('XDG_CACHE_HOME', Path.home() / '.cache')) / 'reckons/spells'
API = 'https://api.polyhaven.com'
A, B = 'assets/models', 'assets/spells'  # things a person can touch and edit; and what only stands in the room

# our name: (folder, their name, most triangles, picture size, only these parts, parts that move: their ending to our name)
MODELS = {
    'chest': (A, 'treasure_chest', 8000, 1024, [], {'_lid': 'lid'}),
    'barrel': (A, 'wine_barrel_01', 3500, 512, [], {}),
    'crate': (A, 'wooden_crate_02', 2600, 512, [], {}),
    'books': (A, 'book_encyclopedia_set_01', 1500, 512, [f'book{i:02}' for i in (1, 2, 3, 4, 5, 6)], {}),
    'table': (A, 'WoodenTable_01', 1000, 512, [], {}),
    'chair': (A, 'WoodenChair_01', 4500, 512, [], {}),
    'bookcase': (A, 'wooden_bookshelf_worn', 6000, 512, [], {}),
    'aloe': (A, 'potted_plant_04', 5000, 512, [], {}),
    'boulder': (A, 'rock_moss_set_01', 3500, 512, ['rock01'], {}),
    'gazania': (A, 'flower_gazania', 8000, 512, ['_h_LOD0'], {}),
    'lamp': (A, 'wooden_lantern_01', 6000, 512, [], {}),
    'gate': (B, 'large_castle_door', 7000, 1024, [], {'_left': 'left', '_right': 'right'}),
    'cabinet': (B, 'GothicCabinet_01', 6000, 512, [], {}),
    'candles': (B, 'brass_candleholders', 5500, 512, ['_02'], {}),
    'candelabra': (B, 'brass_candleholders', 8000, 512, ['_03'], {}),
    'clock': (B, 'vintage_grandfather_clock_01', 6000, 512, [], {}),
    'statue': (B, 'gothic_statue', 8000, 1024, [], {}),
    'fern': (B, 'fern_02', 4000, 512, ['_b'], {}),
    'rocks': (B, 'rock_moss_set_01', 9000, 512, [], {}),
    'stump': (B, 'tree_stump_01', 6000, 512, [], {}),
    'pot': (B, 'brass_pot_02', 3400, 512, [], {}),
    'pit': (B, 'stone_fire_pit', 3900, 512, [], {}),
    'goblets': (B, 'brass_goblets', 5000, 512, [], {}),
    'shield': (B, 'kite_shield', 3500, 512, [], {}),
    'hammer': (B, 'cross_pein_hammer', 2200, 512, [], {}),
    'hanging': (B, 'brass_diya_lantern', 5000, 512, [], {}),
}
# What a room's object is drawn with, if its statements name no model.
KINDS = {'chest': 'chest', 'barrel': 'barrel', 'crate': 'box', 'books': 'book', 'chair': 'chair', 'aloe': 'plant', 'boulder': 'rock', 'gazania': 'flowers', 'lamp': 'lantern', 'bottle': 'potion'}
# our name: their name
MATERIALS = {
    'study-wall': 'japanese_stone_wall', 'study-floor': 'dark_wooden_planks', 'workshop-wall': 'castle_brick_01',
    'workshop-floor': 'cobblestone_floor_08', 'grove-wall': 'mossy_stone_wall', 'grove-floor': 'mossy_cobblestone', 'grove-ground': 'forest_leaves_02',
}
MAPS = {'color': ('Diffuse', 1024, 80), 'normal': ('nor_gl', 1024, 78), 'arm': ('arm', 512, 76)}


MARK = '# The scanned things, surfaces and views. Written by scripts/game/spell-props.py: change that, not this.'


def ask(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'asset-fetch/1.0'}), timeout=90).read()


def listing(name):
    at = WORK / 'src' / name; at.mkdir(parents=True, exist_ok=True)
    for part in ('files', 'info'):
        if not (at / f'{part}.json').exists(): (at / f'{part}.json').write_bytes(ask(f'{API}/{part}/{name}'))
    return at, json.loads((at / 'files.json').read_text())


def bring(at, path, f):
    to = (at / path).resolve()
    if at.resolve() not in to.parents: sys.exit(f'{path}: outside its folder')
    if to.exists() and hashlib.md5(to.read_bytes()).hexdigest() == f['md5']: return to
    b = ask(f['url'])
    if hashlib.md5(b).hexdigest() != f['md5']: sys.exit(f'{path}: not the file it should be')
    to.parent.mkdir(parents=True, exist_ok=True); to.write_bytes(b); return to


def fetch_model(name):
    at, files = listing(name); it = files['gltf']['1k']['gltf']
    for path, f in {f'{name}.gltf': it, **it['include']}.items(): bring(at, path, f)


def make_material(item):
    from PIL import Image
    ours, theirs = item; at, files = listing(theirs)
    for ch, (key, size, q) in MAPS.items():
        im = Image.open(bring(at, f'{ch}.jpg', files[key]['1k']['jpg'])).convert('RGB')
        im.resize((size, size), Image.LANCZOS).save(ROOT / 'static' / B / f'{ours}-{ch}.webp', quality=q, method=6)


BLENDER = '''
import bpy, json, os, sys
work, jobs = sys.argv[sys.argv.index('--') + 1:][:2]
for name, (folder, theirs, most, size, only, apart) in json.loads(jobs).items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(work, 'src', theirs, theirs + '.gltf'))
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    if only:
        for o in [o for o in meshes if not any(o.name.endswith(k) for k in only)]: meshes.remove(o); bpy.data.objects.remove(o)
    if not meshes: raise SystemExit(f'{name}: no part is named {only}')
    count = lambda: sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == 'MESH' for p in o.data.polygons)
    before, groups = count(), {}
    for o in meshes:
        groups.setdefault(next((ours for end, ours in apart.items() if o.name.endswith(end)), name), []).append(o)
        for ratio in ([most / before] if before > most else []):
            m = o.modifiers.new('less', 'DECIMATE'); m.ratio = ratio; bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='less')
    for key, parts in groups.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in parts: o.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        if len(parts) > 1: bpy.ops.object.join()
        parts[0].name = key
    for i in bpy.data.images:
        if i.size[0] > size: i.scale(size, size)
    at = os.path.join(work, 'out', f'{name}.glb')
    bpy.ops.export_scene.gltf(filepath=at, export_format='GLB', export_image_format='WEBP', export_image_quality=76, export_animations=False, export_tangents=False)
    print('MADE', name, before, '->', count(), 'triangles,', os.path.getsize(at) // 1024, 'kB', sorted(groups))
'''


BOTTLE = '''
import bpy, math, sys
bpy.ops.wm.read_factory_settings(use_empty=True)
def turned(name, line, color, rough, alpha=1.0, light=0.0, metal=0.0):
    n, v, f = 40, [], []
    for r, y in line: v += [(r * math.cos(6.283185 * i / n), r * math.sin(6.283185 * i / n), y) for i in range(n)]
    for k in range(len(line) - 1): f += [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for i in range(n)]
    m = bpy.data.meshes.new(name); m.from_pydata(v, [], f); m.polygons.foreach_set('use_smooth', [True] * len(f)); o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o)
    mat = bpy.data.materials.new(name); mat.use_nodes = True; b = mat.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal; b.inputs['Alpha'].default_value = alpha
    if alpha < 1: mat.surface_render_method = 'BLENDED'
    if light: b.inputs['Emission Color'].default_value = (*color, 1); b.inputs['Emission Strength'].default_value = light
    m.materials.append(mat)
arc = lambda r, c, a, b, n=14: [(r * math.sin(a + (b - a) * i / n), c - r * math.cos(a + (b - a) * i / n)) for i in range(n + 1)]
turned('liquid', [(0, .035)] + arc(.262, .30, .25, 1.75) + [(0, .347)], (.01, .55, .28), .2, 1, .55)
turned('glass', [(0, 0), (.1, 0)] + arc(.30, .30, .3, 2.75) + [(.085, .62), (.085, .80), (.125, .82), (.125, .86), (.075, .87)], (.7, .95, .9), .04, .16)
turned('cork', [(0, .74), (.07, .74), (.085, .95), (0, .95)], (.42, .26, .13), .9)
turned('band', [(.092, .66), (.105, .665), (.105, .70), (.092, .705)], (.85, .6, .25), .3, 1, 0, 1.0)
bpy.ops.export_scene.gltf(filepath=sys.argv[-1], export_format='GLB', export_animations=False)
'''


def quoted(v): return '"' + str(v).replace('\\', '\\\\').replace('"', '\\"') + '"'


def credits():
    """Every file as a thing in the spellbook: who made it, where it is from, its license and its checksum."""
    sha = lambda f: hashlib.sha256(f.read_bytes()).hexdigest(); out, parts = [MARK], []
    for k, (folder, theirs, *_ ) in {**MODELS, 'bottle': (A, '')}.items():
        rel = f'{folder}/' + (f'spell-{k}.glb' if folder == A else f'{k}.glb'); f = ROOT / 'static' / rel; name = f"kb:spell-asset-{k}" if folder == A else f'kb:spell-thing-{k}'; parts.append(name)
        if theirs:
            info = json.loads((WORK / 'src' / theirs / 'info.json').read_text()); who, src, said = '; '.join(info['authors']), f'https://polyhaven.com/a/{theirs}', f"{info['name']}, a scanned or modelled thing from Poly Haven; fewer triangles and smaller pictures, made by scripts/game/spell-props.py on 2026-12-30."
        else: who, src, said = 'Reckons.AI', 'https://github.com/Data-Insight-Solutions/Reckons.AI/blob/main/scripts/game/spell-props.py', 'A round flask turned from a few lines by scripts/game/spell-props.py, given to everybody under CC0.'
        out.append(f"{name} rdf:type ktype:Concept ; rdfs:label {quoted(k.capitalize() + ' asset')} ; dcterms:creator {quoted(who)} ; dcterms:source <{src}> ; dcterms:license <https://creativecommons.org/publicdomain/zero/1.0/> ; kpred:license \"CC0-1.0\" ; kpred:sha256 \"{sha(f)}\" ; kpred:bytes {f.stat().st_size} ; kpred:has-file \"static/{rel}\" ; "
                   + (f'kasset:model "{rel}" ; ' if folder == A else f'kpred:asset-path "{rel}" ; ') + (f'kpred:model-kind "{KINDS[k]}" ; ' if k in KINDS else '') + f'kpred:description {quoted(said)} .')
    for ours, theirs in MATERIALS.items():
        info = json.loads((WORK / 'src' / theirs / 'info.json').read_text())
        for ch, (_, size, q) in MAPS.items():
            rel = f'{B}/{ours}-{ch}.webp'; f = ROOT / 'static' / rel; parts.append(f'kb:spell-material-{ours}-{ch}')
            out.append(f"kb:spell-material-{ours}-{ch} rdf:type ktype:Concept ; rdfs:label {quoted(info['name'] + ' / ' + ch)} ; kpred:asset-path \"{rel}\" ; kpred:creator {quoted('; '.join(info['authors']))} ; kpred:license \"CC0-1.0\" ; kpred:source-url <https://polyhaven.com/a/{theirs}> ; kpred:license-url <https://polyhaven.com/license> ; kpred:sha256 \"{sha(f)}\" ; kpred:byte-size {f.stat().st_size} ; kpred:description \"The {ch} picture of a scanned surface from Poly Haven, {size} pixels wide, WebP quality {q}.\" .")
    for name in ('study', 'workshop', 'grove'):
        rel = f'{B}/{name}-view.webp'; f = ROOT / 'static' / rel; parts.append(f'kb:spell-view-{name}')
        if f.exists(): out.append(f'kb:spell-view-{name} rdf:type ktype:Concept ; rdfs:label "What is seen from the {name}" ; kpred:asset-path "{rel}" ; kpred:creator "Z-Image Turbo, on our own computer" ; kpred:license "Drawn by an Apache-2.0 image model from our own words" ; kpred:source-url <https://huggingface.co/Tongyi-MAI/Z-Image-Turbo> ; kpred:sha256 "{sha(f)}" ; kpred:byte-size {f.stat().st_size} ; kpred:description "The words and the seed are in scripts/game/spell-pictures.py." .')
    out.append(f"kb:spellbook kpred:has-part {', '.join(parts)} .")
    book = ROOT / 'static/starter-spellbook.ttl'; s = book.read_text().split(MARK)[0].rstrip() + '\n\n'; book.write_text(s + '\n'.join(out) + '\n')


def convert(jobs):
    r = subprocess.run(['blender', '-b', '--factory-startup', '-P', str(WORK / 'make.py'), '--', str(WORK), json.dumps(jobs)], capture_output=True, text=True)
    lines = [l for l in r.stdout.splitlines() if l.startswith('MADE')]
    if len(lines) != len(jobs): sys.exit(r.stdout[-1500:] + r.stderr[-1500:])
    return lines


if __name__ == '__main__':
    asked = sys.argv[1:]; models = {k: v for k, v in MODELS.items() if not asked or k in asked}; materials = {k: v for k, v in MATERIALS.items() if not asked or k in asked}
    for d in (WORK / 'out', ROOT / 'static' / B): d.mkdir(parents=True, exist_ok=True)
    (WORK / 'make.py').write_text(BLENDER)
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        list(pool.map(fetch_model, {v[1] for v in models.values()})); list(pool.map(make_material, materials.items()))
        names = list(models); parts = [{k: models[k] for k in names[i::3]} for i in range(3)]
        for lines in pool.map(convert, [p for p in parts if p]): print('\n'.join(lines))
    if not asked or 'bottle' in asked:
        (WORK / 'bottle.py').write_text(BOTTLE); subprocess.run(['blender', '-b', '--factory-startup', '-P', str(WORK / 'bottle.py'), '--', str(WORK / 'out/bottle.glb')], check=True, capture_output=True); (ROOT / 'static' / A / 'spell-bottle.glb').write_bytes((WORK / 'out/bottle.glb').read_bytes())
    for k, v in models.items():
        to = ROOT / 'static' / v[0] / (f'spell-{k}.glb' if v[0] == A else f'{k}.glb'); to.write_bytes((WORK / 'out' / f'{k}.glb').read_bytes())
    credits()
