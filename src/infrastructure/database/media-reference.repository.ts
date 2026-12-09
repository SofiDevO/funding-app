import type { MediaReferenceRepository } from "@/domain/interfaces/media-reference.repository";
import { executeQuery } from "./d1-connection";

interface GoalImageRow {
  image_url: string;
  gallery: string | null;
}

interface PictureRow {
  profile_picture: string;
}

interface TipImageRow {
  product_image: string;
}

function parseGallery(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

/**
 * D1 implementation of `MediaReferenceRepository`.
 *
 * Queries every table that stores an R2-backed URL. If any query throws, the
 * caller must abort the cleanup: deleting with an incomplete reference set
 * could remove images that are still in use.
 */
export class D1MediaReferenceRepository implements MediaReferenceRepository {
  constructor(private readonly db: D1Database) {}

  async listReferencedUrls(): Promise<string[]> {
    const [goals, adminPictures, userPictures, tipImages] = await Promise.all([
      executeQuery<GoalImageRow>(this.db, "SELECT image_url, gallery FROM goals"),
      executeQuery<PictureRow>(
        this.db,
        "SELECT profile_picture FROM admin WHERE profile_picture IS NOT NULL",
      ),
      executeQuery<PictureRow>(
        this.db,
        "SELECT profile_picture FROM users WHERE profile_picture IS NOT NULL",
      ),
      executeQuery<TipImageRow>(this.db, "SELECT product_image FROM tips"),
    ]);

    const urls: string[] = [];
    for (const goal of goals) {
      urls.push(goal.image_url, ...parseGallery(goal.gallery));
    }
    for (const row of adminPictures) urls.push(row.profile_picture);
    for (const row of userPictures) urls.push(row.profile_picture);
    for (const row of tipImages) urls.push(row.product_image);

    return urls.filter((url): url is string => typeof url === "string" && url.length > 0);
  }
}
