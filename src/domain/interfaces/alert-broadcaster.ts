import type { ObsAlertPayload } from "@/domain/entities/obs-alert";

/** Transport port for the OBS alert hub. */
export interface AlertBroadcaster {
  /** Persists an alert and pushes it to the connected overlays. */
  enqueue(
    alert: ObsAlertPayload,
  ): Promise<{ queued: number; delivered: number }>;
  /** Removes a queued alert without marking its trigger as sent. */
  cancel(id: string): Promise<boolean>;
}
