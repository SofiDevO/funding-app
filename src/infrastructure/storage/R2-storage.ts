import type { StorageService } from "@/domain/interfaces/storage-service";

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

  private buildKey(imageKey: string): string {
    return `images/${imageKey}`;
  }
}
