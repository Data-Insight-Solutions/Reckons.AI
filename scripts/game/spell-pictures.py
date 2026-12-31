#!/usr/bin/env python3
"""What is seen from the three rooms of the spell game (F314): a valley by night, a great forge, and an old forest.

  python3 scripts/game/spell-pictures.py            cut what is there already
  python3 scripts/game/spell-pictures.py --make     first make the pictures that are missing (about 1 min each on an RTX 3090)

Z-Image Turbo (Apache-2.0) drew them on our own computer from the words and seeds below, which name no film, book, game,
person or brand. Needs Pillow; --make also needs stable-diffusion.cpp, see scripts/content/gen-setup.sh.
"""
import os, subprocess, sys
from pathlib import Path
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / 'static/assets/spells'
WORK = Path(os.environ.get('XDG_CACHE_HOME', Path.home() / '.cache')) / 'reckons/spells/pictures'
GEN = Path(os.environ.get('XDG_DATA_HOME', Path.home() / '.local/share')) / 'reckons/gen'
HOW = 'photorealistic, cinematic light, fine detail, deep depth, no text, no people, no animals'
PICTURES = {
    'study-view': (11, f'Wide view from a high tower over a mountain valley at night, a still lake reflecting starlight, dark pine forests, snowy peaks, thin mist between the hills, a few tiny warm lights of a village by the shore far below, deep blue sky full of stars and the milky way, no moon in the sky, {HOW}'),
    'workshop-view': (21, f'Inside a vast old stone hall used as a forge, tall pillars and round arches going far back, glowing furnaces with orange fire, sparks in the air, chains and copper pipes, wooden workbenches with tools, smoke and warm shafts of light, seen at eye level looking straight down the hall, {HOW}'),
    'grove-view': (31, f'An ancient mossy forest in the morning, huge old trees with twisted roots, soft shafts of sunlight through green leaves, ferns, a small clear stream with stepping stones, light mist, glowing pollen in the air, seen at eye level, {HOW}'),
}


def make(name, seed, words):
    z = GEN / 'models/zimage'
    env = {**os.environ, 'LD_LIBRARY_PATH': f"{GEN}/lib/vk/usr/lib/x86_64-linux-gnu:{GEN}/bin/sd-vulkan"}
    subprocess.run([GEN / 'bin/sd-vulkan/sd-cli', '--diffusion-model', z / 'z_image_turbo-Q8_0.gguf', '--llm', z / 'Qwen3-4B-Instruct-2507-Q8_0.gguf', '--vae', z / 'ae.safetensors',
                    '--cfg-scale', '1.0', '--steps', '8', '-W', '1536', '-H', '864', '--seed', str(seed), '-p', words, '-o', WORK / f'{name}.png'], env=env, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


if __name__ == '__main__':
    WORK.mkdir(parents=True, exist_ok=True); OUT.mkdir(parents=True, exist_ok=True)
    for name, (seed, words) in PICTURES.items():
        at = WORK / f'{name}.png'
        if not at.exists():
            if '--make' not in sys.argv: sys.exit(f'{at.name} is not in {WORK}: run with --make')
            make(name, seed, words)
        Image.open(at).convert('RGB').save(OUT / f'{name}.webp', quality=80, method=6); print(name, flush=True)
