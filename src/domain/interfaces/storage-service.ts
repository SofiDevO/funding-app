
export interface StorageService {
  upload(key: string, data: ArrayBuffer, contentType: string): Promise<void>;
  getUrl(key: string): string;
  get(key: string): Promise<R2ObjectBody | null>;
  delete(key: string): Promise<void>;
}
