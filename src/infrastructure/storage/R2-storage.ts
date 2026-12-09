import type { StorageService } from "@/domain/interfaces/storage-service";

const MEDIA_ROUTE_PREFIX = "/api/media/images/";

/** Decodes and validates a logical key before it can reach `bucket.delete`. */
function normalizeKey(rawKey: string): string | null {
  let key: string;
  try {
    key = decodeURIComponent(rawKey);
  } catch {
    return null;
  }

  if (!key) return null;
  const segments = key.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    return null;
  }
  return key;
}

export class R2Storage implements StorageService {
  constructor(
    private bucket: R2Bucket,
    private baseUrl: string,
  ) {}

  async upload(
    imageKey: string,
    arrayBuffer: ArrayBuffer,
    contentType: string,
  ): Promise<void> {
    if (!imageKey.trim()) throw new Error("imageKey is required");

    await this.bucket.put(this.buildKey(imageKey), arrayBuffer, {
      httpMetadata: {
        contentType,
        cacheControl: "public, max-age=31536000, immutable",
      },
    });
  }

  async delete(imageKey: string): Promise<void> {
    if (!imageKey.trim()) throw new Error("imageKey is required");
    await this.bucket.delete(this.buildKey(imageKey));
  }

  getUrl(imageKey: string): string {
    const base = this.baseUrl.endsWith("/") ? this.baseUrl : `${this.baseUrl}/`;

    return new URL(this.buildKey(imageKey), base).toString();
  }

  async get(imageKey: string): Promise<R2ObjectBody | null> {
    if (!imageKey.trim()) throw new Error("imageKey is required");
    return this.bucket.get(this.buildKey(imageKey));
  }

  /**
   * Maps a public URL to its logical key only when it belongs to this bucket's
   * public base URL and lives under the `images/` prefix. External URLs,
   * different origins and unrelated paths return `null`.
   */
  keyFromUrl(url: string): string | null {
    // Local development serves uploads through this Worker, so the stored URL
    // is relative (`/api/media/images/...`) instead of the public bucket URL.
    const path = url.split(/[?#]/, 1)[0];
    if (path.startsWith(MEDIA_ROUTE_PREFIX)) {
      return normalizeKey(path.slice(MEDIA_ROUTE_PREFIX.length));
    }

    let target: URL;
    let base: URL;
    try {
      target = new URL(url);
      base = new URL(this.baseUrl);
    } catch {
      return null;
    }

    if (target.origin !== base.origin) return null;

    const basePath = base.pathname.replace(/\/+$/, "");
    const prefix = `${basePath}/images/`;
    if (!target.pathname.startsWith(prefix)) return null;

    return normalizeKey(target.pathname.slice(prefix.length));
  }

  private buildKey(imageKey: string): string {
    return `images/${imageKey}`;
  }
}
