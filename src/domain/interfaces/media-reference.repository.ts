/**
 * Read model that returns every media URL still referenced by D1.
 *
 * Used by the R2 orphan cleanup: an object may be deleted only when none of
 * these URLs resolves to its key.
 */
export interface MediaReferenceRepository {
  listReferencedUrls(): Promise<string[]>;
}
