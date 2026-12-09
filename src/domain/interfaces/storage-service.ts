
export interface StorageService {
  upload(key: string, data: ArrayBuffer, contentType: string): Promise<void>;
  getUrl(key: string): string;
  get(key: string): Promise<R2ObjectBody | null>;
  delete(key: string): Promise<void>;
  /**
   * Converts a public URL served by this storage back to its logical key.
   * Returns `null` for external URLs or paths outside the managed prefix, so
   * callers never delete objects they do not own.
   */
  keyFromUrl(url: string): string | null;
}
