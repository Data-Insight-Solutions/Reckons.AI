#!/usr/bin/env python3
"""The ready-made looks of the game maker (F294.9): for each, the place behind the glass, the ground, and six prizes.
With these a game can be made on any device; new pictures need a computer that can draw them.

  python3 scripts/game/maker-pictures.py            cut what is there already
  python3 scripts/game/maker-pictures.py --make     first make the pictures that are missing (10 s to 1 min each on an RTX 3090)

Z-Image Turbo (Apache-2.0) drew them on our own computer from the words and seeds below, which name no film, game,
person or brand. Needs Pillow; --make also needs stable-diffusion.cpp, see scripts/content/gen-setup.sh.
"""
import os, subprocess, sys
from pathlib import Path
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / 'static/assets/maker'
WORK = Path(os.environ.get('XDG_CACHE_HOME', Path.home() / '.cache')) / 'reckons/maker'
GEN = Path(os.environ.get('XDG_DATA_HOME', Path.home() / '.local/share')) / 'reckons/gen'

VIEW = "eye level, wide view, photorealistic 3D animated film render, soft light, light haze, rich detail, no text, no people"
ABOVE = "seen exactly from straight above, flat, filling the whole frame, even soft light, sharp, no text"
PRIZE = "one single toy in the middle, whole toy visible, glossy, big soft studio light, 3D animated film render, plain smooth {} background, no text, no letters"
# look: (background of its prizes, view, ground, six prizes; the last is the one that wins)
LOOKS = {
    # The candy country has its pictures already: claw-pictures.py.
    'candy': ('soft pink', None, None,
              {'gumdrop': 'One soft orange jelly candy shaped like a tall smooth dome with a flat bottom, covered in white sugar crystals', 'mint': 'A round red and white swirled peppermint candy in clear wrapping', 'bear': 'A see-through green gummy bear', 'lolly': 'A round purple and white swirled lollipop on a white stick', 'donut': 'A donut with pink icing and colorful sprinkles', 'coin': 'One thick round shiny gold coin standing on its edge, a simple heart pressed into it, no currency sign'}),
    'space': ('deep violet', "The surface of a friendly purple moon with round craters, a huge ringed planet and many bright stars in the sky, a small glowing round space station far away", "Fine lilac moon dust with small round craters and tiny pebbles",
              {'rocket': 'A chubby red and white toy rocket', 'star': 'A shiny yellow five pointed star with a smooth surface', 'alien': 'A round fluffy mint green ball shaped creature toy with two friendly eyes, a small smile, two short striped feelers and tiny orange feet', 'planet': 'A blue and orange striped planet with a golden ring', 'robot': 'A small round silver robot toy with blue lights for eyes', 'win': 'A golden crescent moon made of polished metal, simple and smooth'}),
    'sea': ('light turquoise', "A sunny coral reef under water, colorful corals and sea plants, rays of light coming down through clear blue water, a small sunken stone arch far away", "Fine pale sand under water with small ripples, tiny shells and a net of light on it",
            {'fish': 'A chubby orange and white striped toy fish', 'shell': 'A pink spiral sea shell', 'octopus': 'A cute purple baby octopus toy with big eyes', 'star': 'An orange starfish toy with small white dots', 'turtle': 'A cute green baby sea turtle toy', 'win': 'A big shining white pearl lying in an open golden shell'}),
    'dino': ('soft green', "A lush valley long ago with giant ferns, tall palm trees, a waterfall and a volcano with a small cloud of smoke far away, warm morning sun", "Even short soft green moss, the same everywhere, very fine, no leaves, no stones, no dark spots",
             {'egg': 'A cream colored dinosaur egg with green spots', 'trex': 'A cute chubby green baby tyrannosaurus toy, smiling', 'long': 'A cute blue baby long neck dinosaur toy', 'horns': 'A cute orange baby triceratops toy', 'leaf': 'A big bright green fern leaf curled at the tip', 'win': 'One smooth shiny golden egg standing upright in a small nest of green ferns'}),
    'farm': ('soft sky blue', "A sunny farm on green hills, a red barn, a windmill, sunflowers and white fluffy clouds", "Short fresh green grass with small daisies and clover",
             {'chick': 'A fluffy round yellow baby chick toy', 'pig': 'A cute chubby pink piglet toy', 'cow': 'A cute black and white baby cow toy', 'pumpkin': 'A shiny round orange pumpkin', 'sheep': 'A cute round white woolly sheep toy', 'win': 'One apple made of solid polished gold metal, one green leaf at its stem'}),
}


def pictures():
    seed = 0
    for look, (back, view, ground, prizes) in LOOKS.items():
        if view:
            yield f'{look}-view', seed, 1280, 768, f'{view}, {VIEW}'
            yield f'{look}-ground', seed + 1, 768, 768, f'{ground}, {ABOVE}'
        for i, (name, words) in enumerate(prizes.items()): yield f'{look}-{name}', seed + 2 + i, 512, 512, f'{words}, {PRIZE.format(back)}'
        seed += 100


def make(name, seed, w, h, words):
    z = GEN / 'models/zimage'
    env = {**os.environ, 'LD_LIBRARY_PATH': f"{GEN}/lib/vk/usr/lib/x86_64-linux-gnu:{GEN}/bin/sd-vulkan"}
    subprocess.run([GEN / 'bin/sd-vulkan/sd-cli', '--diffusion-model', z / 'z_image_turbo-Q8_0.gguf', '--llm', z / 'Qwen3-4B-Instruct-2507-Q8_0.gguf', '--vae', z / 'ae.safetensors',
                    '--cfg-scale', '1.0', '--steps', '8', '-W', str(w), '-H', str(h), '--seed', str(seed), '-p', words, '-o', WORK / f'{name}.png'], env=env, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main():
    WORK.mkdir(parents=True, exist_ok=True); OUT.mkdir(parents=True, exist_ok=True); total = 0
    for name, seed, w, h, words in pictures():
        at = WORK / f'{name}.png'
        if not at.exists():
            if '--make' not in sys.argv: sys.exit(f'{at.name} is not in {WORK}: run with --make')
            make(name, seed, w, h, words)
        im = Image.open(at).convert('RGB')
        if h == 768: im = im if w > h else im.resize((512, 512), Image.LANCZOS)
        else: im = im.resize((256, 256), Image.LANCZOS)
        im.save(OUT / f'{name}.webp', quality=82, method=6); total += (OUT / f'{name}.webp').stat().st_size; print(name, flush=True)
    print(f'{total} bytes in all')


if __name__ == '__main__': main()
