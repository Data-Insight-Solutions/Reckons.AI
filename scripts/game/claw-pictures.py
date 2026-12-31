#!/usr/bin/env python3
"""The pictures of the candy claw machine (F326): the five places behind the glass, the ground, and the winner.

  python3 scripts/game/claw-pictures.py            cut what is there already
  python3 scripts/game/claw-pictures.py --make     first make the pictures that are missing (13 s to 1 min each on an RTX 3090)

Z-Image Turbo (Apache-2.0) drew them on our own computer from the words and seeds below. The words name no film, game,
person or brand, on purpose: the places and the driver are our own. Needs Pillow and numpy; --make also needs
stable-diffusion.cpp, see scripts/content/gen-setup.sh.
"""
import os, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / 'static/assets/claw'
WORK = Path(os.environ.get('XDG_CACHE_HOME', Path.home() / '.cache')) / 'reckons/claw'
GEN = Path(os.environ.get('XDG_DATA_HOME', Path.home() / '.local/share')) / 'reckons/gen'

LOOK = "photorealistic 3D animated film render, glossy sugar, soft subsurface light, shallow haze, rich detail, no text, no people, no vehicles"
ABOVE = "seen exactly from straight above, flat, filling the whole frame, even soft light, no shadows at the edges, macro food photograph, sharp, no text"
MADE = {
    'view1': (11, 1280, 768, f"A cozy candy workshop garage interior made of gingerbread and wafers, shelves of colorful jars of sweets, icing dripping from beams, warm lamps, wide empty floor, eye level, {LOOK}"),
    'view2': (12, 1280, 768, f"A wide valley landscape made of candy, rolling pink frosting hills with sprinkles, giant lollipop trees, mint green sky with cotton candy clouds, a winding chocolate road in the distance, sunny morning, eye level, {LOOK}"),
    'view3': (13, 1280, 768, f"A canyon of layered cake and chocolate cliffs with a caramel waterfall and wafer bridges, golden afternoon light, giant peppermints, eye level, {LOOK}"),
    'view4': (44, 1280, 768, "A winter forest of many tall red and white striped candy canes planted like trees at dusk, low round sugar covered gumdrop bushes shaped like smooth domes in red, green and orange, warm string lights hanging between the canes, sugar snow ground with a path, blue and violet sky, eye level, photorealistic 3D animated film render, glossy sugar, soft light, rich detail, no text, no people, no vehicles, no bottles, no lamps"),
    'view5': (15, 1280, 768, f"A huge racing stadium made of candy at night, grandstands of colorful jelly beans, floodlights, fireworks, banners of striped sugar, chocolate race track curving in the distance, eye level, {LOOK}"),
    'frosting': (21, 768, 768, f"Smooth pink strawberry buttercream frosting spread flat with small swirls, scattered rainbow sugar sprinkles, {ABOVE}"),
    'waffle': (22, 768, 768, f"Golden brown crisp waffle wafer with a fine square grid, {ABOVE}"),
    'crumbs': (23, 768, 768, f"Dark chocolate cookie crumb ground, fine crumbs pressed flat like asphalt, {ABOVE}"),
    'race': (32, 1280, 768, "A cheerful original cartoon racing driver made entirely of soft white marshmallow, round body, mint green helmet made of hard candy with a cherry on top, big kind eyes, standing on a winners podium made of layered cake, proudly lifting one big shiny round gold coin above its head with both hands, the coin is stamped with a simple wrapped sweet, chocolate race cart decorated with peppermint wheels beside it, candy confetti falling, a candy race stadium at night behind, 3D animated film render, glossy, rich detail, no letters, no numbers, no dollar sign, no text"),
}
# The model put a currency sign on the coin. Its face is painted over, as smooth as the gold round it: middle, radius of the
# face, and radius up to which it is good to take the gold from.
FACE = ((641, 128), 64, 71)


def make(name):
    seed, w, h, words = MADE[name]
    zimage = GEN / 'models/zimage'
    env = {**os.environ, 'LD_LIBRARY_PATH': f"{GEN}/lib/vk/usr/lib/x86_64-linux-gnu:{GEN}/bin/sd-vulkan"}
    subprocess.run([GEN / 'bin/sd-vulkan/sd-cli', '--diffusion-model', zimage / 'z_image_turbo-Q8_0.gguf', '--llm', zimage / 'Qwen3-4B-Instruct-2507-Q8_0.gguf', '--vae', zimage / 'ae.safetensors',
                    '--cfg-scale', '1.0', '--steps', '8', '-W', str(w), '-H', str(h), '--seed', str(seed), '-p', words, '-o', WORK / f'{name}.png'], env=env, check=True, stdout=subprocess.DEVNULL)


def main():
    WORK.mkdir(parents=True, exist_ok=True); OUT.mkdir(parents=True, exist_ok=True)
    for name in MADE:
        if not (WORK / f'{name}.png').exists():
            if '--make' not in sys.argv: sys.exit(f'{name}.png is not in {WORK}: run with --make')
            make(name)
        a = np.asarray(Image.open(WORK / f'{name}.png').convert('RGB')).copy()
        if name == 'race':
            (cx, cy), r, far = FACE; y, x = np.mgrid[:a.shape[0], :a.shape[1]]; x = (x - cx) / r; y = (y - cy) / r; d = np.hypot(x, y)
            terms = lambda m: np.stack([np.ones(m.sum()), x[m], y[m]], 1)
            ring, face = (d > 1) & (d < far / r), d <= 1
            fit = np.linalg.lstsq(terms(ring), a[ring].astype(float), rcond=None)[0]
            glint = 26 * np.exp(-(((x[face] + y[face]) * 0.7 + 0.35) / 0.22) ** 2)
            soft = np.clip((1 - d[face]) / 0.12, 0, 1)[:, None]
            a[face] = np.clip(a[face] * (1 - soft) + (terms(face) @ fit + glint[:, None]) * soft, 0, 255)
        im = Image.fromarray(a)
        if name in ('waffle', 'crumbs'): im = im.resize((512, 512), Image.LANCZOS)
        im.save(OUT / f'{name}.webp', quality=84, method=6); print(f'{name:10} {(OUT / f"{name}.webp").stat().st_size:8} bytes')


if __name__ == '__main__': main()
