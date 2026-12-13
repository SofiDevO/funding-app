/**
 * Deterministic cat appearance for a donor.
 *
 * The same donor name always yields the same cat: a stable FNV-1a hash of the
 * normalized name picks one of the pack's coat palettes. Everything here is
 * pure and side-effect free so it can be unit-tested without a DOM.
 *
 * Assets come from Cat Sprite Pack — Clean Final (2026-12-13): 8 flat colors,
 * binary alpha, 7 frames per animation (10 for somersault). The pack ships
 * only the classic gray cat plus per-frame recolor masks and palette
 * definitions; the other coat sheets in `public/pets/cat/palette_variants/`
 * are baked offline by `scripts/build-cat-variants.py` (mask-white gray
 * shades remapped to each palette's primary/secondary, outline/white/eyes
 * untouched). The previous pack's pattern variants, accessories and eye
 * overlays were retired with it.
 */

/** Animation identifiers shipped in the Cat Sprite Pack. */
export type CatAnimationId =
  | "walk_right"
  | "walk_left"
  | "idle"
  | "rest"
  | "grooming"
  | "jump"
  | "somersault";

/** A coat is one of the pack's palettes (`original` is the classic gray cat). */
export interface CatCoat {
  id: string;
}

/** Full visual identity of one donor's cat. */
export interface CatAppearance {
  coat: CatCoat;
}

interface AnimationDef {
  fps: number;
  loop: boolean;
  /** Frames per sheet; base and baked variants share the same count. */
  frames: number;
  /**
   * Average content bottom (last opaque row, from frame top) measured on the
   * shipped sheets. Frames are not bottom-aligned in the pack (idle content
   * ends at row 61, walking feet at 54, lying rest at 48), so without
   * compensation the cat floats or sinks every time the animation changes.
   */
  anchorBottom: number;
  /** Average content top (first opaque row); used to park the name label. */
  contentTop: number;
}

/** Ground line every animation's content bottom is shifted to (frames). */
export const ANCHOR_BOTTOM_FRAMES = 61;

/** Frame size is fixed by the pack: every frame is 64x64 RGBA. */
export const FRAME_SIZE = 64;

/**
 * Animation catalog, mirroring the pack's `animations.json` exactly: the
 * Clean Final export holds only the distinct poses found in the reference
 * (7 per cycle, 10 for the somersault) and variants are baked from the same
 * frames, so base and variant counts always match.
 */
export const ANIMATIONS: Record<CatAnimationId, AnimationDef> = {
  walk_right: { fps: 8, loop: true, frames: 7, anchorBottom: 54, contentTop: 9 },
  walk_left: { fps: 8, loop: true, frames: 7, anchorBottom: 54, contentTop: 9 },
  idle: { fps: 5, loop: true, frames: 7, anchorBottom: 61, contentTop: 3 },
  rest: { fps: 5, loop: true, frames: 7, anchorBottom: 48, contentTop: 15 },
  grooming: { fps: 7, loop: false, frames: 7, anchorBottom: 60, contentTop: 3 },
  jump: { fps: 10, loop: false, frames: 7, anchorBottom: 53, contentTop: 11 },
  somersault: { fps: 10, loop: false, frames: 10, anchorBottom: 57, contentTop: 7 },
};

/**
 * Coat palette ids from the pack's `palettes.json`; `original` is the classic
 * palette (the base sheets), the rest are baked into `palette_variants/`.
 */
export const PALETTE_IDS = [
  "original",
  "black_white",
  "orange_white",
  "ginger",
  "cream",
  "chocolate",
  "lavender",
  "blue_gray",
  "pink",
] as const;

/** Normalizes a donor name into the key used for identity and storage. */
export function donorKey(donorName: string): string {
  const key = donorName.trim().toLowerCase();
  return key.length > 0 ? key : "anonimo";
}

/**
 * Stable 32-bit FNV-1a hash of a string.
 *
 * Deterministic across sessions and browsers (unlike `Math.random`), which is
 * what keeps a donor's cat constant. Not cryptographic: it only spreads names
 * across the appearance catalog.
 */
export function hashDonorName(name: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < name.length; i += 1) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Avalanche mixer (murmur3-style finalizer).
 *
 * FNV-1a's low bits correlate strongly between similar names, so taking
 * `hash % n` directly skews the picks. Mixing first spreads every bit
 * across the result.
 */
function mixHash(hash: number, salt: number): number {
  let x = (hash ^ salt) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x ^= x >>> 16;
  return x >>> 0;
}

/** Returns the appearance a donor always gets. */
export function appearanceForDonor(donorName: string): CatAppearance {
  const hash = hashDonorName(donorKey(donorName));
  const coatHash = mixHash(hash, 0x9e3779b9);
  const coatId = PALETTE_IDS[coatHash % PALETTE_IDS.length] ?? "original";
  return { coat: { id: coatId } };
}

/** Frame count of the sheet behind an animation (same for every coat). */
export function framesFor(animation: CatAnimationId): number {
  return ANIMATIONS[animation].frames;
}

/**
 * URL of the spritesheet for one animation/appearance pair, relative to the
 * pack root (`/pets/cat` in production). The classic coat lives under
 * `animations/<id>/spritesheet.png`; baked palettes live in
 * `palette_variants/` as `<animation>_<palette>.png`.
 */
export function sheetUrl(
  baseUrl: string,
  appearance: CatAppearance,
  animation: CatAnimationId,
): string {
  const root = baseUrl.replace(/\/+$/, "");
  if (appearance.coat.id === "original") {
    return `${root}/animations/${animation}/spritesheet.png`;
  }
  return `${root}/palette_variants/${animation}_${appearance.coat.id}.png`;
}
