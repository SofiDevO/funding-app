/**
 * Deterministic cat appearance for a donor.
 *
 * The same donor name always yields the same cat: a stable FNV-1a hash of the
 * normalized name picks the coat (one of the 8 palette recolours, one of the
 * 5 pattern variants, or the original gray cat), an optional accessory and an
 * eye colour. Everything here is pure and side-effect free so it can be
 * unit-tested without a DOM.
 *
 * Verified against the shipped files in `public/pets/cat/`: palette/pattern
 * spritesheets do NOT always have the frame count `animations.json` claims
 * for the base cat (idle 6 vs 8, walk 7 vs 8, somersault 8 vs 10), so frame
 * counts are kept per origin instead of trusting the pack metadata blindly.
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

/** Where a spritesheet comes from; frame counts differ per origin. */
export type CoatKind = "palette" | "pattern";

/** A coat is either a palette recolour or a fur-pattern variant. */
export interface CatCoat {
  kind: CoatKind;
  /** Palette id (`original`, `orange`, ...) or pattern id (`tabby`, ...). */
  id: string;
}

/** Full visual identity of one donor's cat. */
export interface CatAppearance {
  coat: CatCoat;
  /** Accessory file id (`collar_purple`, `bow_pink`, ...), or null for none. */
  accessory: string | null;
  /** Eye overlay id (`amber`, `blue`, ...); files are `eyes_<id>.png`. */
  eyes: string;
}

interface AnimationDef {
  fps: number;
  loop: boolean;
  /** Frames in the base (original gray) spritesheet. */
  baseFrames: number;
  /** Frames in palette/pattern variant spritesheets. */
  variantFrames: number;
}

/** Frame size is fixed by the pack: every frame is 64x64 RGBA. */
export const FRAME_SIZE = 64;

/**
 * Animation catalog. FPS/loop come from the pack's `animations.json`; frame
 * counts come from measuring the actual PNG widths (width / 64), because the
 * variants were exported with fewer frames than the base sheets.
 */
export const ANIMATIONS: Record<CatAnimationId, AnimationDef> = {
  walk_right: { fps: 8, loop: true, baseFrames: 8, variantFrames: 7 },
  walk_left: { fps: 8, loop: true, baseFrames: 8, variantFrames: 7 },
  idle: { fps: 5, loop: true, baseFrames: 8, variantFrames: 6 },
  rest: { fps: 5, loop: true, baseFrames: 8, variantFrames: 8 },
  grooming: { fps: 7, loop: false, baseFrames: 8, variantFrames: 8 },
  jump: { fps: 10, loop: false, baseFrames: 8, variantFrames: 8 },
  somersault: { fps: 10, loop: false, baseFrames: 10, variantFrames: 8 },
};

/** Palette recolour ids; `original` is the gray cat's own spritesheet. */
export const PALETTE_IDS = [
  "original",
  "orange",
  "ginger",
  "black",
  "blue_gray",
  "lavender",
  "mint",
  "brown",
  "pink",
] as const;

/** Fur-pattern variant ids. */
export const PATTERN_IDS = ["tabby", "calico", "tuxedo", "cream", "blue_point"] as const;

/** Accessory overlay ids (`accessories/<id>.png`); null means bare neck. */
export const ACCESSORY_IDS: readonly (string | null)[] = [
  "collar_purple",
  "collar_red",
  "bell_gold",
  "bow_pink",
  "bow_blue",
  "flower_yellow",
  null,
];

/** Eye overlay ids (`eye_variants/eyes_<id>.png`). */
export const EYE_IDS = ["amber", "blue", "green", "violet", "pink"] as const;

/** Every coat a cat can wear, in hash-selection order. */
const ALL_COATS: readonly CatCoat[] = [
  ...PALETTE_IDS.map((id) => ({ kind: "palette" as const, id })),
  ...PATTERN_IDS.map((id) => ({ kind: "pattern" as const, id })),
];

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
 * `hash % n` directly skews the picks (e.g. most cats would end up with amber
 * eyes). Mixing first spreads every bit across the result.
 */
function mixHash(hash: number, salt: number): number {
  let x = (hash ^ salt) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x ^= x >>> 16;
  return x >>> 0;
}

/**
 * Returns the appearance a donor always gets.
 *
 * Three decorrelated picks are derived from the hash so coat, accessory and
 * eyes do not march in lockstep for similar names.
 */
export function appearanceForDonor(donorName: string): CatAppearance {
  const hash = hashDonorName(donorKey(donorName));

  const coatHash = mixHash(hash, 0x9e3779b9);
  const accessoryHash = mixHash(hash, 0x85ebca6b);
  const eyesHash = mixHash(hash, 0xc2b2ae35);

  const coat = ALL_COATS[coatHash % ALL_COATS.length] ?? ALL_COATS[0]!;
  const accessory =
    ACCESSORY_IDS[accessoryHash % ACCESSORY_IDS.length] ?? null;
  const eyes = EYE_IDS[eyesHash % EYE_IDS.length] ?? "amber";

  return { coat: { ...coat }, accessory, eyes };
}

/** Frame count of the sheet behind an animation for this appearance. */
export function framesFor(appearance: CatAppearance, animation: CatAnimationId): number {
  const def = ANIMATIONS[animation];
  return appearance.coat.id === "original" ? def.baseFrames : def.variantFrames;
}

/**
 * URL of the spritesheet for one animation/appearance pair, relative to the
 * pack root (`/pets/cat` in production). The original gray coat lives under
 * `animations/<id>/spritesheet.png`; recolours and patterns live in their
 * variant folders as `<animation>_<coat>.png`.
 */
export function sheetUrl(
  baseUrl: string,
  appearance: CatAppearance,
  animation: CatAnimationId,
): string {
  const root = baseUrl.replace(/\/+$/, "");
  if (appearance.coat.kind === "palette" && appearance.coat.id === "original") {
    return `${root}/animations/${animation}/spritesheet.png`;
  }
  const folder =
    appearance.coat.kind === "palette" ? "palette_variants" : "pattern_variants";
  return `${root}/${folder}/${animation}_${appearance.coat.id}.png`;
}

/** URL of an accessory overlay (idle pose only), or null when the cat has none. */
export function accessoryUrl(baseUrl: string, appearance: CatAppearance): string | null {
  if (!appearance.accessory) return null;
  return `${baseUrl.replace(/\/+$/, "")}/accessories/${appearance.accessory}.png`;
}

/** URL of the eye overlay for an appearance (idle pose only). */
export function eyesUrl(baseUrl: string, appearance: CatAppearance): string {
  return `${baseUrl.replace(/\/+$/, "")}/eye_variants/eyes_${appearance.eyes}.png`;
}
