#!/bin/sh
# Builds assets/wasm/seedmap.wasm. Needs git and zig 0.13 (pip install ziglang==0.13.0).
set -e
cd "$(dirname "$0")"
COMMIT=beb97a3ccd6e88dfaffd1362b681975eec0dc7cd
LIB="${CUBIOMES:-/tmp/cubiomes-$COMMIT}"
if [ ! -d "$LIB" ]; then
  git clone https://github.com/xpple/cubiomes "$LIB"
  git -C "$LIB" checkout "$COMMIT"
fi
mkdir -p ../../assets/wasm
python3 -m ziglang cc --target=wasm32-wasi -mexec-model=reactor -O3 -fwrapv -DNDEBUG -w \
  -I"$LIB" -ffunction-sections -fdata-sections -Wl,--gc-sections -Wl,--strip-all \
  -Wl,-z,stack-size=4194304 -o ../../assets/wasm/seedmap.wasm seedmap.c \
  "$LIB"/biomenoise.c "$LIB"/biomes.c "$LIB"/finders.c "$LIB"/generator.c "$LIB"/layers.c \
  "$LIB"/noise.c "$LIB"/terrainnoise.c "$LIB"/util.c "$LIB"/sin.c "$LIB"/xrms.c "$LIB"/quadbase.c \
  "$LIB"/features/*.c "$LIB"/loot/*.c "$LIB"/loot/cjson/*.c $(find "$LIB"/loot/loot_tables -name '*.c')
cp "$LIB/LICENSE" ../../assets/wasm/LICENSE-cubiomes.txt
ls -l ../../assets/wasm
