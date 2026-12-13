#!/usr/bin/env python3
"""One-off cleanup for the Cat Sprite Pack sheets in public/pets/cat/.

The shipped sheets were produced by downscaling/thresholding larger art, which
baked in two defects (measured 2026-12-12: ~900-1200 unique colors per 64x64
frame and white speckle pixels fused along the silhouette):

1. Per-pixel color jitter inside flat fur areas (a clean pixel-art frame has
   well under 100 colors). Fixed by quantizing each sheet to a 128-color
   median-cut palette shared by all its frames, so flats become uniform and
   frames do not flicker between palettes.
2. White speckle bumps along the outline. Fixed by despeckling: near-white
   pixels with few opaque neighbours (<= 4 of 8, iterated) are removed. Body
   pixels are surrounded by opaque neighbours and survive.

This is deterministic cleanup of the shipped pixels, not a redraw. Run it
once from the pristine pack (git checkout the assets first if re-running):
despeckle is mildly erosive, so repeated runs keep nibbling the outline.

Usage: python3 scripts/clean-cat-assets.py [root]   (default public/pets/cat)
Only spritesheets (width > 64) are processed; 64x64 accessory/eye overlays
are left untouched.
"""

import collections
import glob
import os
import struct
import sys
import zlib

MAX_COLORS = 128
SPECKLE_LUMINANCE = 200
SPECKLE_MAX_NEIGHBOURS = 4
SPECKLE_ITERATIONS = 3


def decode(path: str) -> tuple[int, int, bytearray]:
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
    if color_type != 6:
        raise ValueError(f"expected RGBA (color type 6), got {color_type}: {path}")
    channels = 4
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
    return width, height, pixels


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


def despeckle(pixels: bytearray, width: int, height: int) -> int:
    removed = 0
    for _ in range(SPECKLE_ITERATIONS):
        kill: list[int] = []
        for y in range(height):
            for x in range(width):
                index = (y * width + x) * 4
                r, g, b, a = pixels[index : index + 4]
                if a == 0 or r <= SPECKLE_LUMINANCE or g <= SPECKLE_LUMINANCE or b <= SPECKLE_LUMINANCE:
                    continue
                neighbours = 0
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if dx == 0 and dy == 0:
                            continue
                        nx, ny = x + dx, y + dy
                        if 0 <= nx < width and 0 <= ny < height and pixels[(ny * width + nx) * 4 + 3] > 0:
                            neighbours += 1
                if neighbours <= SPECKLE_MAX_NEIGHBOURS:
                    kill.append(index)
        for index in kill:
            pixels[index : index + 4] = b"\x00\x00\x00\x00"
        removed += len(kill)
        if not kill:
            break
    return removed


def median_cut_palette(pixels: list[tuple[int, int, int]], max_colors: int) -> list[tuple[int, int, int]]:
    boxes: list[list[tuple[tuple[int, int, int], int]]] = [list(collections.Counter(pixels).items())]

    def ranges(box: list[tuple[tuple[int, int, int], int]]) -> tuple[int, int, int]:
        return tuple(
            max(c[channel] for c, _ in box) - min(c[channel] for c, _ in box) for channel in range(3)
        )  # type: ignore[return-value]

    while len(boxes) < max_colors:
        best_index, best_score = -1, -1
        for i, box in enumerate(boxes):
            if len(box) < 2:
                continue
            score = max(ranges(box)) * sum(count for _, count in box)
            if score > best_score:
                best_index, best_score = i, score
        if best_index < 0:
            break
        box = boxes.pop(best_index)
        channel = ranges(box).index(max(ranges(box)))
        box.sort(key=lambda item: item[0][channel])
        total = sum(count for _, count in box)
        accumulated = 0
        split = len(box) // 2
        for i, (_, count) in enumerate(box):
            accumulated += count
            if accumulated >= total // 2:
                split = max(1, min(len(box) - 1, i + 1))
                break
        boxes.append(box[:split])
        boxes.append(box[split:])

    palette = []
    for box in boxes:
        total = sum(count for _, count in box)
        palette.append(
            tuple(sum(color[channel] * count for color, count in box) // total for channel in range(3))  # type: ignore[arg-type]
        )
    return palette


def quantize(pixels: bytearray, max_colors: int) -> int:
    colors = [
        (pixels[i], pixels[i + 1], pixels[i + 2])
        for i in range(0, len(pixels), 4)
        if pixels[i + 3] > 0
    ]
    palette = median_cut_palette(colors, max_colors)
    lookup: dict[tuple[int, int, int], tuple[int, int, int]] = {}
    for i in range(0, len(pixels), 4):
        if pixels[i + 3] == 0:
            continue
        color = (pixels[i], pixels[i + 1], pixels[i + 2])
        if color not in lookup:
            lookup[color] = min(
                palette,
                key=lambda p: (p[0] - color[0]) ** 2 + (p[1] - color[1]) ** 2 + (p[2] - color[2]) ** 2,
            )
        replacement = lookup[color]
        pixels[i], pixels[i + 1], pixels[i + 2] = replacement
    return len(palette)


def main(root: str) -> None:
    sheets = sorted(glob.glob(os.path.join(root, "**/*.png"), recursive=True))
    processed = 0
    for path in sheets:
        width, height, pixels = decode(path)
        if width <= 64:
            continue  # accessory / eye overlays: leave untouched
        removed = despeckle(pixels, width, height)
        colors = quantize(pixels, MAX_COLORS)
        encode(path, width, height, pixels)
        processed += 1
        print(f"{path}: despeckled={removed} palette={colors}")
    print(f"done: {processed} spritesheets cleaned under {root}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "public/pets/cat")
