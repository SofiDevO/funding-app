import { handle } from "@astrojs/cloudflare/handler";

export { ObsBroadcaster } from "@/infrastructure/realtime/obs-broadcaster";

import { CleanupOrphanImages } from "@/application/use-cases/uploads/cleanup-orphan-images";
import { D1MediaReferenceRepository } from "@/infrastructure/database/media-reference.repository";
import { R2Storage } from "@/infrastructure/storage/R2-storage";

/**
 * Cloudflare Worker entrypoint.
 *
 * Keeps Astro's normal request handler and adds the scheduled handler used by
 * the R2 orphan cleanup cron. `wrangler.jsonc` points `main` here.
 */
export default {
  fetch: handle,

  async scheduled(
    _controller: ScheduledController,
    env: Cloudflare.Env,
    _ctx: ExecutionContext,
  ): Promise<void> {
    const report = await new CleanupOrphanImages(
      new R2Storage(env.R2_BUCKET, env.R2_PUBLIC_URL),
      new D1MediaReferenceRepository(env.DB),
    ).execute();

    console.log("R2 orphan cleanup", JSON.stringify(report));
  },
} satisfies ExportedHandler<Cloudflare.Env>;
