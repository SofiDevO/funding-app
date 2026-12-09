import { DurableObject } from "cloudflare:workers";

import type { ObsAlertPayload } from "@/domain/entities/obs-alert";
import { D1MessageTriggerRepository } from "@/infrastructure/database/message-trigger.repository";

/** Single broadcaster instance shared by every OBS overlay. */
export const OBS_BROADCASTER_NAME = "global-stream";

const PENDING_KEY = "pending-alerts";
const MAX_PENDING_ALERTS = 50;

/** Envelope sent to the overlay. */
interface AlertEnvelope {
  type: "alert";
  alert: ObsAlertPayload;
}

/** Acknowledgement sent by the overlay once an alert finished playing. */
interface AckMessage {
  type: "ack";
  id: string;
}

/**
 * Hibernatable WebSocket hub for OBS alerts.
 *
 * Alerts stay in storage until the overlay acknowledges them, so a closed OBS
 * browser source does not lose paid messages: the queue is replayed on the next
 * connection. Acknowledgement also moves the message trigger from `queued` to
 * `sent` in D1.
 */
export class ObsBroadcaster extends DurableObject<Cloudflare.Env> {
  /**
   * Accepts the overlay WebSocket and replays every pending alert. All other
   * operations use RPC (`enqueue`, `cancel`) so they stay type-safe.
   */
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);

    const pending = await this.readPending();
    for (const alert of pending) {
      this.send(server, alert);
    }

    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * Persists an alert and pushes it to every connected overlay.
   *
   * Duplicate ids are ignored so a retried publish never shows the same alert
   * twice. The oldest alerts are dropped once the queue reaches its cap.
   */
  async enqueue(
    alert: ObsAlertPayload,
  ): Promise<{ queued: number; delivered: number }> {
    const pending = await this.readPending();

    if (pending.some((item) => item.id === alert.id)) {
      return { queued: pending.length, delivered: 0 };
    }

    const next = [...pending, alert].slice(-MAX_PENDING_ALERTS);
    await this.ctx.storage.put(PENDING_KEY, next);

    return { queued: next.length, delivered: this.broadcast(alert) };
  }

  /** Removes a pending alert without marking its trigger as sent. */
  async cancel(id: string): Promise<boolean> {
    const pending = await this.readPending();
    const next = pending.filter((alert) => alert.id !== id);
    if (next.length === pending.length) return false;

    await this.ctx.storage.put(PENDING_KEY, next);
    return true;
  }

  /**
   * Handles the overlay acknowledgement. The trigger is marked `sent` first;
   * if D1 fails, the alert stays queued and is replayed on the next connection.
   */
  async webSocketMessage(
    _ws: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    const ack = parseAck(message);
    if (!ack) return;

    const pending = await this.readPending();
    if (!pending.some((alert) => alert.id === ack.id)) return;

    try {
      await new D1MessageTriggerRepository(this.env.DB).markSent(ack.id);
    } catch (error) {
      console.error("ObsBroadcaster could not mark trigger as sent", error);
      return;
    }

    await this.ctx.storage.put(
      PENDING_KEY,
      pending.filter((alert) => alert.id !== ack.id),
    );
  }

  async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
    _wasClean: boolean,
  ): Promise<void> {
    try {
      // Compatibility date >= 2026-04-07 auto-replies to Close frames; this is
      // safe and keeps older clients happy.
      ws.close(code, reason);
    } catch {
      // The socket was already closed by the runtime.
    }
  }

  async webSocketError(_ws: WebSocket, error: unknown): Promise<void> {
    console.error("ObsBroadcaster WebSocket error", error);
  }

  private async readPending(): Promise<ObsAlertPayload[]> {
    return (await this.ctx.storage.get<ObsAlertPayload[]>(PENDING_KEY)) ?? [];
  }

  private broadcast(alert: ObsAlertPayload): number {
    let delivered = 0;
    for (const ws of this.ctx.getWebSockets()) {
      if (this.send(ws, alert)) delivered += 1;
    }
    return delivered;
  }

  private send(ws: WebSocket, alert: ObsAlertPayload): boolean {
    const envelope: AlertEnvelope = { type: "alert", alert };
    try {
      ws.send(JSON.stringify(envelope));
      return true;
    } catch (error) {
      console.error("ObsBroadcaster could not send alert", error);
      try {
        ws.close(1011, "send failed");
      } catch {
        // The socket was already closed by the runtime.
      }
      return false;
    }
  }
}

function parseAck(message: string | ArrayBuffer): AckMessage | null {
  if (typeof message !== "string") return null;

  try {
    const value = JSON.parse(message) as { type?: unknown; id?: unknown };
    if (value.type !== "ack" || typeof value.id !== "string") return null;
    if (value.id.trim().length === 0) return null;
    return { type: "ack", id: value.id };
  } catch {
    return null;
  }
}
