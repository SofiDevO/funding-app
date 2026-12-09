import type { ObsAlertPayload } from "@/domain/entities/obs-alert";
import type { AlertBroadcaster } from "@/domain/interfaces/alert-broadcaster";
import type { ObsBroadcaster } from "@/infrastructure/realtime/obs-broadcaster";
import { OBS_BROADCASTER_NAME } from "@/infrastructure/realtime/obs-broadcaster";

/** Durable Object backed implementation of {@link AlertBroadcaster}. */
export class CloudflareAlertBroadcaster implements AlertBroadcaster {
  constructor(
    private readonly namespace: DurableObjectNamespace<ObsBroadcaster>,
  ) {}

  enqueue(alert: ObsAlertPayload): Promise<{
    queued: number;
    delivered: number;
  }> {
    return this.namespace.getByName(OBS_BROADCASTER_NAME).enqueue(alert);
  }

  cancel(id: string): Promise<boolean> {
    return this.namespace.getByName(OBS_BROADCASTER_NAME).cancel(id);
  }
}
