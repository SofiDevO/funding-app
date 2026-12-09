import type { MediaReferenceRepository } from "@/domain/interfaces/media-reference.repository";
import type { StorageService } from "@/domain/interfaces/storage-service";

export interface CleanupOrphanImagesOptions {
  /** Minimum age of an object before it can be deleted. Default: 24 h. */
  olderThanSeconds?: number;
  /** Only report what would be deleted. */
  dryRun?: boolean;
  /** Maximum number of objects to delete in one run. Default: 1000. */
  limit?: number;
}

export interface CleanupOrphanImagesReport {
  scanned: number;
  referenced: number;
  skippedRecent: number;
  candidates: string[];
  deleted: number;
  dryRun: boolean;
}

const DEFAULT_MAX_AGE_SECONDS = 24 * 60 * 60;
const DEFAULT_LIMIT = 1000;

/**
 * Deletes R2 objects under the managed prefix that D1 no longer references.
 *
 * Safety order:
 * 1. Read every D1 reference first; if that fails, the use case throws before
 *    listing or deleting anything.
 * 2. Keep objects newer than the age threshold, covering uploads that are
 *    still in flight or waiting for their goal form to be submitted.
 * 3. Delete only keys returned by the storage listing, never a key supplied
 *    directly by a client.
 */
export class CleanupOrphanImages {
  constructor(
    private readonly storage: StorageService,
    private readonly references: MediaReferenceRepository,
  ) {}

  async execute(
    options: CleanupOrphanImagesOptions = {},
  ): Promise<CleanupOrphanImagesReport> {
    const olderThanSeconds = Math.max(
      0,
      options.olderThanSeconds ?? DEFAULT_MAX_AGE_SECONDS,
    );
    const limit = Math.min(
      Math.max(1, options.limit ?? DEFAULT_LIMIT),
      DEFAULT_LIMIT,
    );
    const dryRun = options.dryRun ?? false;

    const referencedUrls = await this.references.listReferencedUrls();
    const referencedKeys = new Set(
      referencedUrls
        .map((url) => this.storage.keyFromUrl(url))
        .filter((key): key is string => key !== null),
    );

    const cutoff = Date.now() - olderThanSeconds * 1000;
    const candidates: string[] = [];
    let scanned = 0;
    let referenced = 0;
    let skippedRecent = 0;
    let cursor: string | undefined;

    do {
      const page = await this.storage.list("", cursor);

      for (const image of page.images) {
        if (candidates.length >= limit) break;

        scanned++;
        if (referencedKeys.has(image.key)) {
          referenced++;
          continue;
        }
        if (image.uploaded.getTime() > cutoff) {
          skippedRecent++;
          continue;
        }

        candidates.push(image.key);
      }

      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor && candidates.length < limit);

    if (!dryRun && candidates.length > 0) {
      await this.storage.deleteMany(candidates);
    }

    return {
      scanned,
      referenced,
      skippedRecent,
      candidates,
      deleted: dryRun ? 0 : candidates.length,
      dryRun,
    };
  }
}
