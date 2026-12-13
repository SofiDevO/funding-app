#!/usr/bin/env python3
"""Bakes palette-variant spritesheets for the pets overlay.

The Clean Final pack ships only the base (classic gray) cat plus per-frame
recolor masks and palette definitions. The overlay runtime animates plain
spritesheets, so variants are baked offline here instead of recoloured per
cat at runtime:

- For every palette in `scripts/cat-assets/palettes.json` (except `classic`,
  which is the base cat itself) and every animation, each frame is recoloured
  through its mask in `scripts/cat-assets/recolor_masks/`:
    mask white  + dark gray base  -> palette secondary
    mask white  + gray base       -> palette primary
    mask white  + light gray base -> primary lightened 45% toward palette white
    mask black                    -> pixel unchanged (outline, white fur,
                                     eyes and ears are never recoloured)
- Output: `public/pets/cat/palette_variants/<animation>_<palette>.png`,
  horizontal sheets matching the base frame counts.

Source material lives in scripts/cat-assets/ (palettes.json + recolor_masks/)
and the base sheets in public/pets/cat/animations/. Rebuild any time with:

    python3 scripts/build-cat-variants.py

Note on the base sheets: as shipped in the zip, the generator had inverted
the outline (#181622) and white (#F7F2EF) palette entries, so the cat came
out near-black with a white outline instead of the approved gray-and-white
design in source_reference.png. The sheets committed under
public/pets/cat/animations/ have those two colors swapped back (a pure
two-color exchange, verified pixel by pixel); re-extracting from the raw zip
requires reapplying that swap before baking.
"""

import glob
import json
import os
import struct
import sys
import zlib

# Base-cat gray shades the masks mark as recolorable (from animations.json).
DARK_GRAY = (0x5B, 0x58, 0x6F)   # -> secondary
GRAY = (0x89, 0x84, 0x9D)        # -> primary
LIGHT_GRAY = (0xBE, 0xB9, 0xC8)  # -> primary lightened toward palette white
LIGHTEN_TOWARD_WHITE = 0.45


def decode(path: str) -> tuple[int, int, int, bytearray]:
    """Decodes an 8-bit PNG into (width, height, channels, pixels)."""
    data = open(path, "rb").read()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"not a PNG: {path}")
    pos = 8
    idat = b""
    width = height = color_type = None
    while pos < len(data):
        length = struct.unpack(">I", data[pos : pos + 4])[0]
        kind = data[pos + 4 : pos + 8]
        chunk = data[pos + 8 : pos + 8 + length]
        if kind == b"IHDR":
            width, height, _depth, color_type = struct.unpack(">IIBB", chunk[:10])
        elif kind == b"IDAT":
            idat += chunk
        pos += 12 + length
        if kind == b"IEND":
            break
    channels = {0: 1, 2: 3, 4: 2, 6: 4}[color_type]
    raw = zlib.decompress(idat)
    stride = width * channels
    pixels = bytearray(width * height * channels)
    prev = bytearray(stride)
    cursor = 0
    for y in range(height):
        filter_type = raw[cursor]
        cursor += 1
        line = bytearray(raw[cursor : cursor + stride])
        cursor += stride
        if filter_type == 1:
            for i in range(channels, stride):
                line[i] = (line[i] + line[i - channels]) & 0xFF
        elif filter_type == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 0xFF
        elif filter_type == 3:
            for i in range(stride):
                left = line[i - channels] if i >= channels else 0
                line[i] = (line[i] + ((left + prev[i]) >> 1)) & 0xFF
        elif filter_type == 4:
            for i in range(stride):
                left = line[i - channels] if i >= channels else 0
                up = prev[i]
                up_left = prev[i - channels] if i >= channels else 0
                pa, pb, pc = abs(up - up_left), abs(left - up_left), abs(left + up - 2 * up_left)
                predictor = left if (pa <= pb and pa <= pc) else (up if pb <= pc else up_left)
                line[i] = (line[i] + predictor) & 0xFF
        pixels[y * stride : (y + 1) * stride] = line
        prev = line
    return width, height, channels, pixels


def encode(path: str, width: int, height: int, pixels: bytearray) -> None:
    raw = b"".join(
        b"\x00" + bytes(pixels[y * width * 4 : (y + 1) * width * 4]) for y in range(height)
    )

    def chunk(kind: bytes, payload: bytes) -> bytes:
        return (
            struct.pack(">I", len(payload))
            + kind
            + payload
            + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)
        )

    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw))
        + chunk(b"IEND", b"")
    )
    with open(path, "wb") as handle:
        handle.write(png)


def hex_rgb(value: str) -> tuple[int, int, int]:
    value = value.lstrip("#")
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]


def shade_map(palette: dict[str, str]) -> dict[tuple[int, int, int], tuple[int, int, int]]:
    primary = hex_rgb(palette["primary"])
    secondary = hex_rgb(palette["secondary"])
    white = hex_rgb(palette["white"])
    lightened = tuple(
        round(primary[channel] + (white[channel] - primary[channel]) * LIGHTEN_TOWARD_WHITE)
        for channel in range(3)
    )
    return {DARK_GRAY: secondary, GRAY: primary, LIGHT_GRAY: lightened}  # type: ignore[dict-item]


def build_variant(
    sheet_path: str,
    mask_paths: list[str],
    mapping: dict[tuple[int, int, int], tuple[int, int, int]],
    out_path: str,
) -> None:
    width, height, _channels, pixels = decode(sheet_path)
    frames = width // 64
    if len(mask_paths) != frames:
        raise ValueError(f"{sheet_path}: {len(mask_paths)} masks for {frames} frames")

    for frame, mask_path in enumerate(mask_paths):
        mask_w, mask_h, mask_ch, mask = decode(mask_path)
        if (mask_w, mask_h) != (64, 64) or mask_ch != 1:
            raise ValueError(f"{mask_path}: expected 64x64 grayscale mask")
        for y in range(64):
            for x in range(64):
                if mask[y * 64 + x] <= 127:
                    continue
                index = (y * width + frame * 64 + x) * 4
                if pixels[index + 3] == 0:
                    continue
                replacement = mapping.get(tuple(pixels[index : index + 3]))
                if replacement is not None:
                    pixels[index : index + 3] = bytes(replacement)
    encode(out_path, width, height, pixels)


def main(source_dir: str, public_dir: str) -> None:
    with open(os.path.join(source_dir, "palettes.json")) as handle:
        palettes: dict[str, dict[str, str]] = json.load(handle)
    with open(os.path.join(public_dir, "animations.json")) as handle:
        animations: dict = json.load(handle)["animations"]

    out_dir = os.path.join(public_dir, "palette_variants")
    os.makedirs(out_dir, exist_ok=True)
    written = 0
    for palette_id, palette in palettes.items():
        if palette_id == "classic":
            continue  # the base sheets are the classic palette
        mapping = shade_map(palette)
        for animation_id, spec in animations.items():
            sheet_path = os.path.join(public_dir, spec["spritesheet"])
            mask_paths = sorted(
                glob.glob(os.path.join(source_dir, "recolor_masks", f"{animation_id}_frame_*_coat.png"))
            )
            out_path = os.path.join(out_dir, f"{animation_id}_{palette_id}.png")
            build_variant(sheet_path, mask_paths, mapping, out_path)
            written += 1
            print(f"{out_path}")
    print(f"done: {written} variant spritesheets baked into {out_dir}")


if __name__ == "__main__":
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    main(
        sys.argv[1] if len(sys.argv) > 1 else os.path.join(root, "scripts", "cat-assets"),
        sys.argv[2] if len(sys.argv) > 2 else os.path.join(root, "public", "pets", "cat"),
    )
