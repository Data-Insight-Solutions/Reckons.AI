#!/usr/bin/env bash
# Install the music tool for scripts/content/gen-music.ts (F337.2): acestep.cpp and the ACE-Step 1.5 model.
#
# Everything goes OUTSIDE the repository, into RECKONS_GEN_HOME (default ~/.local/share/reckons/gen): about 5.7 GB
# to download and 5.8 GB on disk. No sudo. Tried on Ubuntu 24.04 with an NVIDIA RTX 3090 only (2026-12-30).
#
#   src/acestep.cpp/      acestep.cpp (MIT), a pinned commit, built here because it has no ready-made Linux build
#   lib/vkdev/            what the build needs from Vulkan, if the system has none (Debian/Ubuntu `apt download`)
#   models/acestep/       ACE-Step 1.5 (MIT) and Qwen3-Embedding 0.6B (Apache-2.0), at a pinned revision
#
# Running it again skips what is there and right, and goes on with a download that stopped.
set -euo pipefail

if [ "$(uname -s)/$(uname -m)" != Linux/x86_64 ]; then
  echo "Music has only been set up and tried on Linux x86-64. This is $(uname -s)/$(uname -m)."; exit 1
fi
missing=""
for c in curl git cmake g++ ffmpeg ffprobe sha256sum; do command -v "$c" >/dev/null || missing="$missing $c"; done
if [ -n "$missing" ]; then echo "Missing:$missing. Install them with your package manager (on Ubuntu: sudo apt install git curl cmake g++ ffmpeg)."; exit 1; fi

G="${RECKONS_GEN_HOME:-$HOME/.local/share/reckons/gen}"
COMMIT="dea01b490beb0a58dfd6d4b8d37bfb8392236176"
REVISION="666ac70204440867d8c01ba4b119cc79c95b370a"
SRC="$G/src/acestep.cpp"
LIBS="usr/lib/x86_64-linux-gnu"
known="$(ldconfig -p)"
mkdir -p "$G"/{src,dl,lib,models/acestep}

echo "== acestep.cpp $COMMIT"
[ -d "$SRC/.git" ] || git clone -q https://github.com/ServeurpersoCom/acestep.cpp.git "$SRC"
if [ "$(git -C "$SRC" rev-parse HEAD)" != "$COMMIT" ]; then
  git -C "$SRC" fetch -q origin "$COMMIT"
  git -C "$SRC" -c advice.detachedHead=false checkout -q "$COMMIT"
  rm -rf "$SRC/build"
fi
git -C "$SRC" submodule update -q --init --recursive

if [ ! -x "$SRC/build/ace-synth" ] || [ ! -x "$SRC/build/ace-lm" ]; then
  flags=()
  if ! command -v glslc >/dev/null || [ ! -e /usr/include/vulkan/vulkan.h ]; then
    command -v apt >/dev/null || { echo "Install glslc and the Vulkan headers with your package manager, then run this again."; exit 1; }
    if [ ! -x "$G/lib/vkdev/usr/bin/glslc" ]; then
      mkdir -p "$G/dl/vkdev"
      (cd "$G/dl/vkdev" && apt download glslc libshaderc1 libvulkan-dev libvulkan1 spirv-headers && for d in *.deb; do dpkg -x "$d" "$G/lib/vkdev"; done)
    fi
    loader="$(awk '/libvulkan\.so\.1 .*x86-64/ {print $NF; exit}' <<<"$known")"
    flags=(-DVulkan_GLSLC_EXECUTABLE="$G/lib/vkdev/usr/bin/glslc" -DVulkan_INCLUDE_DIR="$G/lib/vkdev/usr/include" -DSPIRV-Headers_DIR="$G/lib/vkdev/usr/share/cmake/SPIRV-Headers" -DVulkan_LIBRARY="${loader:-$G/lib/vkdev/$LIBS/libvulkan.so.1}" "-DCMAKE_CXX_FLAGS=-I$G/lib/vkdev/usr/include")
  fi
  # Half the cores: the shaders take a lot of memory to build.
  LD_LIBRARY_PATH="$G/lib/vkdev/$LIBS:${LD_LIBRARY_PATH:-}" cmake -S "$SRC" -B "$SRC/build" -DCMAKE_BUILD_TYPE=Release -DGGML_VULKAN=ON "${flags[@]}" >/dev/null
  LD_LIBRARY_PATH="$G/lib/vkdev/$LIBS:${LD_LIBRARY_PATH:-}" cmake --build "$SRC/build" --target ace-lm ace-synth -j "$(( ($(nproc) + 1) / 2 ))"
fi
if ! grep -q 'libvulkan.so.1 ' <<<"$known" && [ ! -e "$G/lib/vk/$LIBS/libvulkan.so.1" ]; then
  mkdir -p "$G/lib/vk/$LIBS"; cp -a "$G/lib/vkdev/$LIBS"/libvulkan.so.1* "$G/lib/vk/$LIBS/"
fi

echo "== model files"
fetch() { # name, sha256
  local out="$G/models/acestep/$1"
  if [ -e "$out" ] && echo "$2  $out" | sha256sum -c --status -; then echo "   $1: here"; return; fi
  curl -fL -C - --retry 5 -o "$out" "https://huggingface.co/Serveurperso/ACE-Step-1.5-GGUF/resolve/$REVISION/$1"
  echo "$2  $out" | sha256sum -c - || { echo "$1 is not the file it should be. Delete it and run this again."; exit 1; }
}
fetch acestep-5Hz-lm-1.7B-Q8_0.gguf 726f99a82f050b32ebc5c5e36acaa9d7acd06bfe5e579a62b00e0d0d6d0b7ec6
fetch acestep-v15-turbo-Q8_0.gguf 288f708a61cfc241013a98a62f98ba331f83fe34d0d3559acdd9b0f6a2f7cd6b
fetch Qwen3-Embedding-0.6B-Q8_0.gguf 972f23255e46adfe744a0eb9a0039f3c63988f65753b0968d776e8b27168c321
fetch vae-BF16.gguf 0599862ac5d15cd308e1d2e368373aea6c02e25ebd1737ad4a4562a0901b0ef8

echo '== done. Try it: npx tsx scripts/content/gen-music.ts "Calm piano and warm strings" --out=calm.mp3'
