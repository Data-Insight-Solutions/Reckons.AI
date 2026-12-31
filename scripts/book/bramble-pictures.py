#!/usr/bin/env python3
"""
The pictures of the picture book maker (F294.11), drawn 2026-12-30 with Z-Image Turbo (Apache-2.0) on a local card.

Every prompt is put together from bramble.ttl, so the words for the character are the same everywhere. The ten poses come
from two sheets of six, because drawings made in one picture agree with each other. The places are painted empty; the app
puts the light of a place on the character (src/lib/book/light.ts).

  python3 scripts/book/bramble-pictures.py OUT_FOLDER        needs numpy, scipy, pillow and sd-cli (SD_CLI, SD_MODELS)

By hand afterwards: 'rows a boat' and 'hugs' were left out (a hug drew two badgers), and the white glow around the
lantern and the painted shadows under 'lantern' and 'asleep' were taken out, so that the app can draw its own.
"""
import os, re, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

HERE = Path(__file__).parent
GEN = Path.home() / '.local/share/reckons/gen'
CLI = os.environ.get('SD_CLI', str(GEN / 'bin/sd-vulkan/sd-cli'))
MODELS = Path(os.environ.get('SD_MODELS', GEN / 'models/zimage'))
STYLE = 'Soft watercolor and ink picture book illustration, warm paper texture, gentle light. No text, no letters.'
FACTS = {m[1]: dict(re.findall(r'p:([\w-]+) "([^"]*)"', m[2])) for m in re.finditer(r'^kb:([\w-]+) (.*) \.$', (HERE / 'bramble.ttl').read_text(), re.M)}
POSES = [('arms-up', 'stands with both arms stretched up'), ('look-up', 'stands and looks up'), ('jump', 'jumps with both feet off the ground'), ('look-down', 'crouches and looks down'), ('run', 'runs and waves one arm'), ('cry', 'sits and cries'),
         ('lantern', 'stands and holds up a glowing lantern'), ('', 'sits and pulls two oars'), ('', 'stands with both arms open for a hug, seen from the side'), ('asleep', 'lies curled up asleep, eyes closed'), ('front', 'stands still facing the viewer'), ('walk', 'walks, seen from the side')]
# These two did not match their facts the first time and were painted again with more exact words.
AGAIN = {'lake': ('a calm lake with reeds, deep blue night sky, one big full moon and its long white reflection on the dark water, a sandy grassy shore across the whole lower part', 71),
         'hill': ('a green hill with tall grass, blue sky with white clouds blown by the wind, many leaves flying in the air, a grassy path across the whole lower part', 72)}

SEEDS = {'bedroom': 200, 'lane': 201, 'forest-floor': 203, 'dark-forest': 205, 'night-path': 206, 'oak': 208, 'hearth': 209}


def who() -> str:
    b, o = FACTS['bramble'], FACTS['rainwear']
    return f"Bramble, a {b['build']} {b['species']} with a {b['face']} and {b['mark']}, wearing: {o['coat']}; {o['head']}; {o['feet']}"


def draw(prompt: str, out: Path, w: int, h: int, seed: int) -> None:
    if out.exists(): return
    subprocess.run([CLI, '--diffusion-model', str(MODELS / 'z_image_turbo-Q8_0.gguf'), '--llm', str(MODELS / 'Qwen3-4B-Instruct-2507-Q8_0.gguf'), '--vae', str(MODELS / 'ae.safetensors'),
                    '--cfg-scale', '1.0', '--steps', '8', '-p', prompt, '-W', str(w), '-H', str(h), '--seed', str(seed), '-o', str(out)], check=True)


def cut(sheet: Path) -> list[Image.Image]:
    """What is near white AND connected to the edge of the sheet is paper. The rest is cut into six drawings."""
    im = Image.open(sheet).convert('RGB'); c = np.asarray(im, np.float32) / 255
    d = np.sqrt(((nd.gaussian_filter(c, (.6, .6, 0)) - 1) ** 2).sum(-1)); lab, _ = nd.label(d < .10)
    edge = np.unique(np.r_[lab[0], lab[-1], lab[:, 0], lab[:, -1]]); solid = nd.binary_fill_holes(nd.binary_closing(~np.isin(lab, edge[edge > 0]), iterations=2))
    a = np.where(nd.binary_erosion(solid, iterations=2), 1, np.where(nd.binary_dilation(solid, iterations=2), np.clip((d - .03) / .12, 0, 1), 0)); a = nd.grey_erosion(a, 3)
    w, h = im.width // 3, im.height // 2; lab, n = nd.label(a > .35); size = nd.sum(a > .35, lab, range(1, n + 1)); cells: list[list[int]] = [[] for _ in range(6)]
    for i, s in enumerate(size, 1):
        if s > w * h * .05: y, x = nd.center_of_mass(lab == i); cells[min(1, int(y // h)) * 3 + min(2, int(x // w))].append(i)
    done = []
    for ids in cells:
        keep = nd.binary_dilation(np.isin(lab, ids), iterations=3); o = Image.fromarray(np.dstack([np.asarray(im), (a * keep * 255).astype(np.uint8)])); done.append(o.crop(o.getchannel('A').point(lambda v: 255 * (v > 20)).getbbox()))
    return done


def main(out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    for n in (0, 1):
        six = POSES[n * 6:n * 6 + 6]; say = [p for _, p in six]; sheet = out / f'sheet-{n}.png'
        draw(f"Character pose sheet: exactly 6 drawings, 3 columns and 2 rows, evenly spaced and not touching, on a plain white background without scenery. Every drawing is the same single character, full body: {who()}. Top row, left to right: {'; '.join(say[:3])}. Bottom row, left to right: {'; '.join(say[3:])}. Identical face, hat, coat, buttons and boots in every drawing. {STYLE}", sheet, 1536, 1024, 1)
        for (name, _), one in zip(six, cut(sheet)):
            if name: one.save(out / f'pose-{name}.webp', quality=90, method=6)
    for name in (k for k, f in FACTS.items() if 'place' in f):
        words, seed = AGAIN[name] if name in AGAIN else (f"{FACTS[name]['place']}, {FACTS[name]['light']}. Clear ground in the lower middle", SEEDS[name]); png = out / f'place-{name}.png'
        draw(f'Empty scenery with no animal and no person: {words}. {STYLE}', png, 1024, 1024, seed); Image.open(png).convert('RGB').save(png.with_suffix('.webp'), quality=84, method=6)


if __name__ == '__main__':
    if len(sys.argv) != 2: sys.exit(__doc__)
    main(Path(sys.argv[1]))
