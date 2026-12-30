#!/usr/bin/env python3
"""The pictures of the soccer shootout (F315): grass, the stand full of people, and the keeper.

  python3 scripts/game/soccer-pictures.py            cut what is there already
  python3 scripts/game/soccer-pictures.py --make     first make the pictures that are missing (about 13 s to 1 min each on an RTX 3090)

Nobody in them is real: Z-Image Turbo (Apache-2.0) drew the people, on this machine, from the words and seeds below. The
grass is a real scan from ambientCG (CC0). Needs Pillow, numpy and OpenCV; --make also needs stable-diffusion.cpp, see
scripts/content/gen-setup.sh.
"""
import io, os, subprocess, sys, urllib.request, zipfile
from pathlib import Path
import cv2, numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / 'static/assets/soccer'
WORK = Path(os.environ.get('XDG_CACHE_HOME', Path.home() / '.cache')) / 'reckons/soccer'
GEN = Path(os.environ.get('XDG_DATA_HOME', Path.home() / '.local/share')) / 'reckons/gen'

STAND = "Professional sports photograph taken with a telephoto lens, looking straight and level at a grandstand of a huge modern stadium at night. Two steep tiers packed with thousands of cheering adult fans, many red and white scarves and shirts, raised arms, a few red flags, a dark balcony between the tiers. The top of the frame shows the dark underside of the roof with a long row of brilliant white floodlights. The bottom edge of the frame is a plain low dark wall directly below the first row of fans. Sharp faces, natural skin, realistic. Only the grandstand is visible: no grass, no field, no net, no players, no text, no logos."
READY = "Full body professional sports photograph of one adult male football goalkeeper facing the camera, standing in the middle of the frame in a low ready stance, knees bent, feet apart, both arms held out wide with open gloves, bright orange long sleeve jersey, black shorts, orange socks, black boots, white gloves. Whole body visible with wide empty margins on both sides. Even bright studio light, sharp, realistic. Perfectly plain flat uniform chroma key green background, no shadow, no text, no logo."
WHO = "Professional sports photograph of one adult male football goalkeeper with short brown hair, clean-shaven, bright orange long sleeve jersey, plain black shorts, orange socks, black boots, white gloves."
PLAIN = "The whole body from gloves to boots is visible with wide empty margins. Anatomically correct, two arms, two legs, sharp, realistic, even bright studio light. Perfectly plain flat uniform chroma key green background, no shadow, no ball, no text, no logo."
PUSH = f"{WHO} Seen from the front, he is pushing off from one bent leg and starting to leap sideways toward the left side of the frame: body leaning diagonally to the left at 45 degrees, both arms reaching up and to the left with open gloves, the other leg pushing off the ground at the right. {PLAIN}"
DIVE = f"{WHO} He is in mid air, frozen in a full stretch dive toward the left side of the frame: his body is stretched out long and horizontal, chest facing the camera, head and both outstretched arms at the left with open gloves reaching to the left, legs trailing to the right. {PLAIN}"
JUMP = f"{WHO} Seen from the front, he is jumping straight up, both arms stretched up above his head with open gloves close together, legs slightly bent, feet off the ground. {PLAIN}"
MADE = {'stand': (15, 1536, 1024, STAND), 'stand2': (14, 1536, 1024, STAND), 'ready': (21, 1024, 576, READY), 'push': (52, 1024, 576, PUSH), 'dive': (42, 1024, 576, DIVE), 'jump': (61, 768, 768, JUMP)}

# One cell of the sheet for each pose, in this order. scale: pixels of the picture for a metre. at: the point of the
# picture that goes in the middle of the cell. marks: boxes where the model drew something like a maker's mark; painted out.
CELL, METRE = (512, 448), 170
POSES = [
    ('ready', 300, (512, 318), [(601, 315, 617, 328)]),
    ('push', 345, (550, 300), []),
    ('dive', 372, (532, 252), [(721, 276, 739, 315), (858, 297, 878, 321), (419, 262, 462, 293)]),
    ('jump', 295, (380, 370), [(434, 478, 446, 492), (314, 580, 330, 594), (424, 580, 440, 594)]),
]


def make(name):
    seed, w, h, words = MADE[name]
    zimage = GEN / 'models/zimage'
    env = {**os.environ, 'LD_LIBRARY_PATH': f"{GEN}/lib/vk/usr/lib/x86_64-linux-gnu:{GEN}/bin/sd-vulkan"}
    subprocess.run([GEN / 'bin/sd-vulkan/sd-cli', '--diffusion-model', zimage / 'z_image_turbo-Q8_0.gguf', '--llm', zimage / 'Qwen3-4B-Instruct-2507-Q8_0.gguf', '--vae', zimage / 'ae.safetensors',
                    '--cfg-scale', '1.0', '--steps', '8', '-W', str(w), '-H', str(h), '--seed', str(seed), '-p', words, '-o', WORK / f'{name}.png'], env=env, check=True, stdout=subprocess.DEVNULL)


def cut(im):
    """Take the green away, also where it shines on the edges."""
    a = np.asarray(im).astype(np.float32) / 255
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    top = np.maximum(r, b)
    alpha = 1 - np.clip((g - top - 0.05) / 0.12, 0, 1)
    return Image.fromarray((np.dstack([r, np.minimum(g, top + 0.01), b, alpha]) * 255).astype(np.uint8), 'RGBA')


def main():
    WORK.mkdir(parents=True, exist_ok=True); OUT.mkdir(parents=True, exist_ok=True)
    for name in MADE:
        if not (WORK / f'{name}.png').exists():
            if '--make' not in sys.argv: sys.exit(f'{name}.png is not in {WORK}: run with --make')
            make(name)
    if not (WORK / 'Grass004.zip').exists():
        ask = urllib.request.Request('https://ambientcg.com/get?file=Grass004_1K-JPG.zip', headers={'User-Agent': 'asset-fetch/1.0'})
        (WORK / 'Grass004.zip').write_bytes(urllib.request.urlopen(ask, timeout=60).read())
    with zipfile.ZipFile(WORK / 'Grass004.zip') as z:
        for part, name, quality in (('Color', 'color', 78), ('NormalGL', 'normal', 80), ('Roughness', 'rough', 60)):
            Image.open(io.BytesIO(z.read(f'Grass004_1K-JPG_{part}.jpg'))).convert('RGB').save(OUT / f'grass-{name}.webp', quality=quality)
    # Below 880 the stands' pictures show grass of their own.
    for name in ('stand', 'stand2'): Image.open(WORK / f'{name}.png').convert('RGB').crop((0, 0, 1536, 880)).save(OUT / f'{name}.webp', quality=80)

    sheet = Image.new('RGBA', (CELL[0] * 2, CELL[1] * 2))
    for i, (name, scale, at, marks) in enumerate(POSES):
        a = np.asarray(Image.open(WORK / f'{name}.png').convert('RGB')).copy()
        mask = np.zeros(a.shape[:2], np.uint8)
        for x0, y0, x1, y1 in marks: mask[y0:y1, x0:x1] = 255
        im = cut(Image.fromarray(cv2.inpaint(a, mask, 5, cv2.INPAINT_TELEA) if marks else a))
        k = METRE / scale
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
        cell = Image.new('RGBA', CELL); cell.alpha_composite(im.crop((max(0, x := round(at[0] * k - CELL[0] / 2)), max(0, y := round(at[1] * k - CELL[1] / 2)), min(im.width, x + CELL[0]), min(im.height, y + CELL[1]))), (max(0, -x), max(0, -y)))
        sheet.paste(cell, ((i % 2) * CELL[0], (i // 2) * CELL[1]))
    sheet.save(OUT / 'keeper.webp', quality=88)
    for f in sorted(OUT.iterdir()): print(f'{f.name:18} {f.stat().st_size:8} bytes')


if __name__ == '__main__': main()
