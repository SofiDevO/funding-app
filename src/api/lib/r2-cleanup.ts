import type { StorageService } from "@/domain/interfaces/storage-service";

/**
 * Best-effort deletion of images that D1 no longer references.
 *
 * R2 and D1 have no shared transaction, so this runs only after the D1 write
 * has committed. Failures are logged and swallowed: the row is already
 * correct and the client must not receive an error for a storage cleanup
 * problem. External URLs are ignored by `StorageService.keyFromUrl`.
 */
export async function deleteUnreferencedImages(
  storage: StorageService,
  urls: Iterable<string>,
): Promise<void> {
  const keys = new Set<string>();
  for (const url of urls) {
    const key = storage.keyFromUrl(url);
    if (key) keys.add(key);
  }

  await Promise.all(
    Array.from(keys, async (key) => {
      try {
        await storage.delete(key);
      } catch (error) {
        console.error(`R2 cleanup failed for key "${key}"`, error);
      }
    }),
  );
}

/** All image URLs owned by a goal, cover first. */
export function goalImageUrls(goal: {
  imageUrl: string;
  gallery: string[];
}): string[] {
  return [goal.imageUrl, ...goal.gallery];
}
