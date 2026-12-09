
export interface StoredImage {
  /** Logical key, without the `images/` prefix. */
  key: string;
  uploaded: Date;
}

export interface StoredImagePage {
  images: StoredImage[];
  truncated: boolean;
  cursor?: string;
}

export interface StorageService {
  upload(key: string, data: ArrayBuffer, contentType: string): Promise<void>;
  getUrl(key: string): string;
  get(key: string): Promise<R2ObjectBody | null>;
  delete(key: string): Promise<void>;
  /** Deletes several logical keys; implementations may batch the request. */
  deleteMany(keys: string[]): Promise<void>;
  /** Lists stored images under a logical prefix, with R2 pagination. */
  list(prefix?: string, cursor?: string): Promise<StoredImagePage>;
  /**
   * Converts a public URL served by this storage back to its logical key.
   * Returns `null` for external URLs or paths outside the managed prefix, so
   * callers never delete objects they do not own.
   */
  keyFromUrl(url: string): string | null;
}
