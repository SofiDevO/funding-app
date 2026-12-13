/**
 * Pet layer for the OBS overlay: one animated pixel cat per donor.
 *
 * Cats are DOM elements over a spritesheet (see `appearance.ts` for how a
 * donor maps to a coat palette). A single `requestAnimationFrame`
 * loop drives every cat's tiny state machine: walk in from an edge, wander
 * (walk / idle / rest, occasional grooming), celebrate a repeat donation
 * with a jump or a somersault, and walk out when evicted by the cat cap.
 *
 * Cats are permanent residents across streams: the roster (donor keys in
 * arrival order, each with its last-donation timestamp) is persisted in
 * localStorage and restored on load, so a cat stays until newer donors push
 * it out at the cap — or until its donor has not donated for 10 days, which
 * walks it out as well. A repeat donation renews both the eviction order
 * and the 10-day clock.
 *
 * The layer is deliberately disposable: if anything here throws, the alert
 * flow in `obs-overlay.ts` must keep working, so callers wrap it in
 * try/catch and `spawnForAlert` never touches the alert queue or its ack.
 */

import {
  ANCHOR_BOTTOM_FRAMES,
  ANIMATIONS,
  FRAME_SIZE,
  PALETTE_IDS,
  appearanceForDonor,
  donorKey,
  framesFor,
  hashDonorName,
  sheetUrl,
  type CatAnimationId,
  type CatAppearance,
} from "./appearance";

export interface PetLayerOptions {
  /** Pack root URL, e.g. `/pets/cat`. */
  baseUrl: string;
  /** Maximum simultaneous cats; the oldest walks out when full. Default 12. */
  maxCats?: number;
  /** Sprite render scale over the 64px frame. Default 4 (256px cats). */
  scale?: number;
}

export interface PetLayerHandle {
  /** Spawns (or celebrates) the cat for one alert's donor. */
  spawnForAlert(alert: { donorName: string }): void;
  /** Stops the loop and removes every cat. */
  dispose(): void;
}

/** Minimal alert shape the pet layer needs; the full alert lives upstream. */
interface PetAlert {
  donorName: string;
}

type PetMode = "walk" | "idle" | "rest" | "grooming" | "celebrate" | "leaving";

interface StoredIdentity {
  coatId: string;
}

interface Pet {
  key: string;
  displayName: string;
  appearance: CatAppearance;
  root: HTMLElement;
  sprite: HTMLElement;
  nameEl: HTMLElement;
  x: number;
  dir: 1 | -1;
  speed: number;
  mode: PetMode;
  /** Mode to return to after a one-shot animation (grooming/celebrate). */
  resumeMode: PetMode;
  anim: CatAnimationId;
  spriteAnim: Animation | null;
  /** Bumped on every animation change; stale `onfinish` callbacks check it. */
  animToken: number;
  /** Performance timestamp when the current looped mode expires. */
  modeEndsAt: number;
  /** Monotonic spawn order, used to evict the oldest cat at the cap. */
  seq: number;
  /** Epoch ms of the donor's last donation; expiry is measured from here. */
  lastDonationAt: number;
}

const STORAGE_KEY = "obs-pets:v1";
const ROSTER_KEY = "obs-pets:roster:v1";

/**
 * One persisted resident: enough to rebuild the cat exactly as it was.
 * `updatedAt` is the epoch ms of the donor's last donation; the cat expires
 * `CAT_TTL_MS` after it (a repeat donation renews the residence).
 */
interface RosterEntry {
  key: string;
  displayName: string;
  updatedAt: number;
}

/** Cats are permanent across streams, but only for 10 days without donating. */
const CAT_TTL_MS = 10 * 24 * 60 * 60 * 1_000;
const WALK_MIN_PX_S = 55;
const WALK_MAX_PX_S = 120;
const CELEBRATIONS: readonly CatAnimationId[] = ["jump", "somersault"];

/**
 * Mounts the pet layer inside the overlay stage.
 *
 * @param layer - Empty container sized like the 1920x1080 stage.
 * @param options - Pack URL and limits.
 * @returns Handle to spawn cats per alert and to dispose the layer.
 */
export function mountPetLayer(
  layer: HTMLElement,
  options: PetLayerOptions,
): PetLayerHandle {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const maxCats = options.maxCats ?? 12;
  const scale = options.scale ?? 4;
  const spriteSize = FRAME_SIZE * scale;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const pets = new Map<string, Pet>();
  let seq = 0;
  let frameId = 0;
  let lastTick = 0;
  let disposed = false;

  const stageWidth = (): number => layer.clientWidth || 1920;

  function spawnForAlert(alert: PetAlert): void {
    if (disposed) return;
    const key = donorKey(alert.donorName);
    const displayName = alert.donorName.trim() || "Anonimo";

    const existing = pets.get(key);
    if (existing) {
      // A repeat donor becomes the newest resident, so the eviction order
      // (and the persisted roster) follows latest activity, not first arrival.
      // The donation also renews the 10-day residence.
      existing.seq = ++seq;
      existing.lastDonationAt = Date.now();
      persistRoster();
      celebrate(existing);
      return;
    }

    if (pets.size >= maxCats) evictOldest();

    addPet(createPet(key, displayName, "entry"), true);
    persistRoster();
  }

  /** Registers a pet element, preloads its sheets and gives it a first mode. */
  function addPet(pet: Pet, entering: boolean): void {
    pets.set(pet.key, pet);
    layer.appendChild(pet.root);
    preloadSheets(pet.appearance);
    if (reducedMotion) {
      applyMode(pet, "idle");
    } else {
      startWalking(pet, entering);
    }
    place(pet);
  }

  /**
   * Restores the persisted residents, oldest first, so eviction order after
   * a reload matches the order before it. Restored cats start already inside
   * the stage instead of walking in from an edge. Residents whose last
   * donation is older than the TTL expired while the overlay was closed and
   * are dropped instead of restored.
   */
  function restoreRoster(): void {
    const now = Date.now();
    // Keep the newest residents if the cap shrank since the roster was saved.
    for (const entry of loadRoster().slice(-maxCats)) {
      if (disposed || pets.has(entry.key) || pets.size >= maxCats) continue;
      if (now - entry.updatedAt > CAT_TTL_MS) continue;
      addPet(createPet(entry.key, entry.displayName, "restore", entry.updatedAt), false);
    }
  }

  function createPet(
    key: string,
    displayName: string,
    placement: "entry" | "restore",
    lastDonationAt: number = Date.now(),
  ): Pet {
    const appearance = loadIdentity(key) ?? appearanceForDonor(displayName);
    saveIdentity(key, appearance);

    const fromLeft = Math.random() < 0.5;
    const hash = hashDonorName(key);

    // Critical layout is set inline on purpose: the overlay page's <style>
    // is Astro-scoped and dynamically created elements never receive the
    // scope attribute, so class-only rules would silently not apply.
    const root = document.createElement("div");
    root.className = "pet";
    root.style.position = "absolute";
    root.style.left = "0";
    root.style.width = `${spriteSize}px`;
    root.style.height = `${spriteSize}px`;
    root.style.pointerEvents = "none";
    root.style.willChange = "transform";
    // Per-cat ground lane so cats do not stack on one exact baseline.
    root.style.bottom = `${14 + (hash % 5) * 12}px`;

    const name = document.createElement("span");
    name.className = "pet-name";
    name.style.position = "absolute";
    name.style.left = "50%";
    name.style.bottom = "calc(100% - 6px)";
    name.style.transform = "translateX(-50%)";
    name.style.whiteSpace = "nowrap";
    name.textContent = `@${displayName}`;
    root.appendChild(name);

    const sprite = document.createElement("div");
    sprite.className = "pet-sprite";
    sprite.style.position = "absolute";
    sprite.style.inset = "0";
    sprite.style.backgroundRepeat = "no-repeat";
    sprite.style.imageRendering = "pixelated";
    root.appendChild(sprite);

    return {
      key,
      displayName,
      appearance,
      root,
      sprite,
      nameEl: name,
      // Entry: just off-screen on the side it walks in from, with jitter so
      // simultaneous spawns do not stack on the exact same spot. Restored
      // residents start already inside the stage.
      x:
        reducedMotion || placement === "restore"
          ? Math.random() * Math.max(0, stageWidth() - spriteSize)
          : fromLeft
            ? -spriteSize - 8 - Math.random() * 160
            : stageWidth() + 8 + Math.random() * 160,
      dir: fromLeft ? 1 : -1,
      speed: WALK_MIN_PX_S + Math.random() * (WALK_MAX_PX_S - WALK_MIN_PX_S),
      mode: "walk",
      resumeMode: "idle",
      anim: "idle",
      spriteAnim: null,
      animToken: 0,
      modeEndsAt: Number.POSITIVE_INFINITY,
      seq: ++seq,
      lastDonationAt,
    };
  }

  /** Repeat donor: one-shot celebration, then back to whatever it was doing. */
  function celebrate(pet: Pet): void {
    if (reducedMotion || pet.mode === "celebrate" || pet.mode === "leaving") return;
    pet.resumeMode = pet.mode;
    pet.mode = "celebrate";
    const anim = CELEBRATIONS[Math.floor(Math.random() * CELEBRATIONS.length)] ?? "jump";
    setAnimation(pet, anim, "celebrate");
  }

  function evictOldest(): void {
    let oldest: Pet | null = null;
    for (const pet of pets.values()) {
      if (pet.mode === "leaving") continue;
      if (!oldest || pet.seq < oldest.seq) oldest = pet;
    }
    if (!oldest) {
      // Every cat is already leaving; drop the oldest outright to make room.
      const first = pets.values().next().value as Pet | undefined;
      if (first) {
        remove(first);
        persistRoster();
      }
      return;
    }
    beginLeaving(oldest);
    // Eviction is permanent from this moment, even if the browser source is
    // reloaded while the cat is still walking out.
    persistRoster();
  }

  /** Sends a cat walking out toward the nearest edge (eviction or expiry). */
  function beginLeaving(pet: Pet): void {
    if (pet.mode === "leaving") return;
    pet.mode = "leaving";
    pet.dir = pet.x < stageWidth() / 2 ? -1 : 1;
    setAnimation(pet, petWalkAnim(pet.dir), "leaving");
  }

  /** Cats whose donor has not donated for over the TTL walk out for good. */
  function pruneExpired(): void {
    const now = Date.now();
    let changed = false;
    for (const pet of pets.values()) {
      if (pet.mode !== "leaving" && now - pet.lastDonationAt > CAT_TTL_MS) {
        beginLeaving(pet);
        changed = true;
      }
    }
    if (changed) persistRoster();
  }

  /**
   * Persists the resident roster (oldest first, leaving cats excluded) so the
   * next load restores exactly who lives here now.
   */
  function persistRoster(): void {
    try {
      const entries: RosterEntry[] = [...pets.values()]
        .filter((pet) => pet.mode !== "leaving")
        .sort((a, b) => a.seq - b.seq)
        .map((pet) => ({
          key: pet.key,
          displayName: pet.displayName,
          updatedAt: pet.lastDonationAt,
        }));
      window.localStorage.setItem(ROSTER_KEY, JSON.stringify(entries));
    } catch {
      // Storage unavailable: residents still live for this session, and the
      // deterministic appearance keeps their identity when they return.
    }
  }

  function petWalkAnim(dir: 1 | -1): CatAnimationId {
    return dir === 1 ? "walk_right" : "walk_left";
  }

  /** Switches the spritesheet animation; one-shots resolve via `onfinish`. */
  function setAnimation(
    pet: Pet,
    animation: CatAnimationId,
    followMode: PetMode,
  ): void {
    pet.anim = animation;
    pet.animToken += 1;
    const token = pet.animToken;
    const def = ANIMATIONS[animation];
    const frames = framesFor(animation);

    pet.sprite.style.backgroundImage = `url("${sheetUrl(baseUrl, pet.appearance, animation)}")`;
    pet.sprite.style.backgroundSize = `${frames * spriteSize}px ${spriteSize}px`;
    pet.sprite.style.backgroundPosition = "0px 0px";
    // Ground the content: pack frames are not bottom-aligned (see
    // ANIMATIONS.anchorBottom), so shift this sheet until its average
    // content bottom lands on the shared ground line. The name label rides
    // just above this animation's content top, shifted or not.
    const anchorShiftPx = (ANCHOR_BOTTOM_FRAMES - def.anchorBottom) * scale;
    pet.sprite.style.transform = anchorShiftPx !== 0 ? `translateY(${anchorShiftPx}px)` : "";
    const contentTopPx = def.contentTop * scale + anchorShiftPx;
    pet.nameEl.style.bottom = `${spriteSize - contentTopPx + 8}px`;

    pet.spriteAnim?.cancel();
    pet.spriteAnim = null;

    if (reducedMotion) return;

    const anim = pet.sprite.animate(
      [
        { backgroundPositionX: "0px" },
        { backgroundPositionX: `${-frames * spriteSize}px` },
      ],
      {
        duration: (frames / def.fps) * 1000,
        iterations: def.loop ? Number.POSITIVE_INFINITY : 1,
        easing: `steps(${frames})`,
      },
    );
    pet.spriteAnim = anim;

    if (!def.loop) {
      anim.onfinish = () => {
        if (disposed || pet.animToken !== token) return;
        finishOneShot(pet, followMode);
      };
    }
  }

  /** One-shot (grooming/celebrate) ended: resume prior behavior or walk/rest. */
  function finishOneShot(pet: Pet, followMode: PetMode): void {
    if (followMode === "celebrate") {
      const resume =
        pet.resumeMode === "celebrate" || pet.resumeMode === "idle" ? "walk" : pet.resumeMode;
      applyMode(pet, resume);
      return;
    }
    applyMode(pet, Math.random() < 0.7 ? "walk" : "rest");
  }

  /** Enters a behavior mode and schedules when it should be reconsidered. */
  function applyMode(pet: Pet, mode: PetMode): void {
    const previousMode = pet.mode;
    pet.mode = mode;
    const now = performance.now();

    switch (mode) {
      case "walk": {
        if (Math.random() < 0.4) pet.dir = pet.dir === 1 ? -1 : 1;
        setAnimation(pet, petWalkAnim(pet.dir), "walk");
        pet.modeEndsAt = now + 4000 + Math.random() * 5000;
        break;
      }
      case "idle": {
        setAnimation(pet, "idle", "idle");
        pet.modeEndsAt = now + 3000 + Math.random() * 4000;
        break;
      }
      case "rest": {
        setAnimation(pet, "rest", "rest");
        pet.modeEndsAt = now + 5000 + Math.random() * 3000;
        break;
      }
      case "grooming": {
        setAnimation(pet, "grooming", "grooming");
        pet.modeEndsAt = Number.POSITIVE_INFINITY;
        break;
      }
      case "celebrate": {
        // Ambient trick (jump/somersault picked at random, not only on
        // donations): one-shot, then back to the previous mode.
        pet.resumeMode = previousMode === "celebrate" ? "walk" : previousMode;
        pet.mode = "celebrate";
        const anim = CELEBRATIONS[Math.floor(Math.random() * CELEBRATIONS.length)] ?? "jump";
        setAnimation(pet, anim, "celebrate");
        pet.modeEndsAt = Number.POSITIVE_INFINITY;
        break;
      }
      default:
        break;
    }
  }

  function startWalking(pet: Pet, entering: boolean): void {
    pet.mode = "walk";
    setAnimation(pet, petWalkAnim(pet.dir), "walk");
    pet.modeEndsAt =
      performance.now() + (entering ? 6000 + Math.random() * 4000 : 4000 + Math.random() * 5000);
  }

  /**
   * Weighted pick of the next behavior after walk/rest expires. The seated
   * idle state is deliberately NOT in the repertoire: cats are always doing
   * something (walking, resting lying down, grooming or tricking). Idle
   * remains only as the static first frame for reduced-motion pets.
   */
  function nextMode(pet: Pet): PetMode {
    const roll = Math.random();
    if (roll < 0.18) return "grooming";
    if (roll < 0.36) return "celebrate";
    if (roll < 0.52 && pet.mode !== "rest") return "rest";
    return "walk";
  }

  function tick(now: number): void {
    if (disposed) return;
    const dt = Math.min((now - lastTick) / 1000, 0.05);
    lastTick = now;
    const width = stageWidth();
    const maxX = width - spriteSize;

    pruneExpired();

    for (const pet of [...pets.values()]) {
      // Behavior expiry runs BEFORE movement: chaining it as an else-if of
      // the walk branch made walk-mode cats unreachable for transitions, so
      // they paced edge to edge forever and never rested/groomed/tricked.
      if (
        !reducedMotion &&
        (pet.mode === "idle" || pet.mode === "rest" || pet.mode === "walk") &&
        now >= pet.modeEndsAt
      ) {
        applyMode(pet, nextMode(pet));
      }

      if (!reducedMotion && (pet.mode === "walk" || pet.mode === "leaving")) {
        pet.x += pet.dir * pet.speed * dt;

        if (pet.mode === "leaving") {
          if (pet.x < -spriteSize - 16 || pet.x > width + 16) {
            remove(pet);
            continue;
          }
        } else {
          if (pet.x >= maxX) {
            pet.x = maxX;
            pet.dir = -1;
            setAnimation(pet, "walk_left", "walk");
          } else if (pet.x <= 0) {
            pet.x = 0;
            pet.dir = 1;
            setAnimation(pet, "walk_right", "walk");
          }
        }
      }

      place(pet);
    }

    frameId = window.requestAnimationFrame(tick);
  }

  function place(pet: Pet): void {
    pet.root.style.transform = `translateX(${pet.x}px)`;
  }

  function remove(pet: Pet): void {
    pet.spriteAnim?.cancel();
    pet.root.remove();
    pets.delete(pet.key);
  }

  function preloadSheets(appearance: CatAppearance): void {
    for (const animation of Object.keys(ANIMATIONS) as CatAnimationId[]) {
      const img = new Image();
      img.src = sheetUrl(baseUrl, appearance, animation);
    }
  }

  function dispose(): void {
    disposed = true;
    window.cancelAnimationFrame(frameId);
    for (const pet of [...pets.values()]) remove(pet);
  }

  lastTick = performance.now();
  frameId = window.requestAnimationFrame(tick);
  restoreRoster();

  return { spawnForAlert, dispose };
}

/**
 * Loads the persisted roster; malformed entries are skipped, never fatal.
 * Entries saved before the TTL existed have no `updatedAt`: they are granted
 * a full TTL from first load under this format instead of expiring at once.
 * The short-lived `{startedAt, entries}` shape is also accepted.
 */
function loadRoster(): RosterEntry[] {
  try {
    const raw = window.localStorage.getItem(ROSTER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : typeof parsed === "object" && parsed !== null
        ? (parsed as { entries?: unknown }).entries
        : null;
    if (!Array.isArray(list)) return [];

    const now = Date.now();
    const entries: RosterEntry[] = [];
    for (const entry of list) {
      if (typeof entry !== "object" || entry === null) continue;
      const candidate = entry as Partial<RosterEntry>;
      if (typeof candidate.key !== "string" || typeof candidate.displayName !== "string") {
        continue;
      }
      entries.push({
        key: candidate.key,
        displayName: candidate.displayName,
        updatedAt:
          typeof candidate.updatedAt === "number" && Number.isFinite(candidate.updatedAt)
            ? candidate.updatedAt
            : now,
      });
    }
    return entries;
  } catch {
    return [];
  }
}

/** Loads the persisted identity map; any storage failure means "no cache". */
function loadIdentities(): Record<string, StoredIdentity> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StoredIdentity>;
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function loadIdentity(key: string): CatAppearance | null {
  const stored = loadIdentities()[key];
  // Identities saved under the previous pack may name retired palettes or
  // patterns; only coats that still exist in the catalog are honored, the
  // rest fall back to the deterministic pick for this donor.
  if (!stored || !(PALETTE_IDS as readonly string[]).includes(stored.coatId)) {
    return null;
  }
  return { coat: { id: stored.coatId } };
}

/** Persists one donor's identity so the same cat returns on every stream. */
function saveIdentity(key: string, appearance: CatAppearance): void {
  try {
    const identities = loadIdentities();
    identities[key] = { coatId: appearance.coat.id };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(identities));
  } catch {
    // Storage can be unavailable (private mode, quota); the deterministic
    // hash still gives the same cat, persistence is only a cache.
  }
}
