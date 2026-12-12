/**
 * OBS pets overlay client (`/obs/pets`).
 *
 * A separate browser source from the alerts overlay (`/obs/donations`): it
 * shares the same broadcaster WebSocket, but it only spawns/celebrates the
 * donor's pixel cat. It deliberately NEVER sends `ack`: acknowledging marks
 * the message trigger as sent in D1 and dequeues the alert in the Durable
 * Object, and that right belongs to the alerts overlay alone. If this source
 * acknowledged, an alert could be consumed before the alerts overlay ever
 * played it. Because the DO replays pending alerts on every (re)connect,
 * seen alert ids are deduplicated here instead.
 *
 * Cats are permanent across streams: the pet layer persists its roster in
 * localStorage and restores it on load, expiring cats whose donor has not
 * donated for 10 days. Closing OBS or ending the stream does not remove
 * them; only the 12-cat cap (newer donors push older cats out) and the
 * 10-day expiry do.
 */

import { mountPetLayer, type PetLayerHandle } from "./pets/cat-pet";

const MAX_SEEN = 200;
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
/** The stage is designed at 1920x1080, same as the alerts overlay. */
const DESIGN_WIDTH = 1920;
const DESIGN_HEIGHT = 1080;

const root = document.getElementById("pets-root");
if (root) start(root);

function start(stage: HTMLElement): void {
  const token = stage.dataset.token ?? "";
  const status = required<HTMLElement>("status");
  const statusText = required<HTMLElement>("status-text");

  let pets: PetLayerHandle | null = null;
  try {
    pets = mountPetLayer(stage, {
      baseUrl: stage.dataset.petsUrl ?? "/pets/cat",
    });
  } catch (error) {
    // A broken pet layer must not break the connection/status feedback.
    console.warn("OBS pets layer unavailable", error);
  }

  const seen = new Set<string>();
  const seenOrder: string[] = [];

  let socket: WebSocket | null = null;
  let attempt = 0;
  let reconnectTimer: number | null = null;
  let hideStatusTimer: number | null = null;

  // Same fit-stage scaling as the alerts overlay: pixel-identical at
  // 1920x1080 in OBS, fully visible in smaller windows.
  function fitStage(): void {
    const scale = Math.min(
      window.innerWidth / DESIGN_WIDTH,
      window.innerHeight / DESIGN_HEIGHT,
    );
    const offsetX = (window.innerWidth - DESIGN_WIDTH * scale) / 2;
    const offsetY = (window.innerHeight - DESIGN_HEIGHT * scale) / 2;
    stage.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${scale})`;
  }

  fitStage();
  window.addEventListener("resize", fitStage);

  function setStatus(state: "connected" | "reconnecting", text: string): void {
    status.dataset.state = state;
    statusText.textContent = text;
    if (hideStatusTimer !== null) window.clearTimeout(hideStatusTimer);
    status.classList.add("is-visible");

    if (state === "connected") {
      hideStatusTimer = window.setTimeout(() => {
        status.classList.remove("is-visible");
        hideStatusTimer = null;
      }, 2_500);
    }
  }

  function websocketUrl(): string {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${window.location.host}/api/obs/ws?token=${encodeURIComponent(token)}`;
  }

  function connect(): void {
    setStatus("reconnecting", attempt === 0 ? "Conectando" : "Reconectando");

    const ws = new WebSocket(websocketUrl());
    socket = ws;

    ws.onopen = () => {
      attempt = 0;
      setStatus("connected", "Mascotas conectadas");
    };

    ws.onmessage = (event: MessageEvent) => {
      if (typeof event.data !== "string") return;
      let payload: unknown;
      try {
        payload = JSON.parse(event.data);
      } catch {
        return;
      }
      const alert = readAlert(payload);
      if (!alert || seen.has(alert.id)) return;
      memory(alert.id);

      try {
        pets?.spawnForAlert(alert);
      } catch (error) {
        console.warn("OBS pets could not spawn the donor cat", error);
      }
    };

    ws.onclose = () => {
      if (socket === ws) socket = null;
      scheduleReconnect();
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  function scheduleReconnect(): void {
    if (reconnectTimer !== null) return;

    setStatus("reconnecting", "Reconectando");
    const exponential = Math.min(
      RECONNECT_MAX_MS,
      RECONNECT_MIN_MS * 2 ** Math.min(attempt, 5),
    );
    const delay = exponential + Math.floor(Math.random() * 500);
    attempt += 1;

    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  }

  function memory(id: string): void {
    seen.add(id);
    seenOrder.push(id);
    while (seenOrder.length > MAX_SEEN) {
      const oldest = seenOrder.shift();
      if (oldest) seen.delete(oldest);
    }
  }

  connect();
}

/**
 * Reads the minimal alert shape pets need from a broadcaster envelope.
 *
 * The full payload (amount, speech, ...) is validated by the alerts
 * overlay; here only `id` + `donorName` matter, so anything else about the
 * payload may evolve without breaking the pets source.
 */
function readAlert(payload: unknown): { id: string; donorName: string } | null {
  if (typeof payload !== "object" || payload === null) return null;

  const envelope = payload as { type?: unknown; alert?: unknown };
  if (envelope.type !== "alert") return null;

  const value = envelope.alert;
  if (typeof value !== "object" || value === null) return null;

  const alert = value as Record<string, unknown>;
  if (typeof alert.id !== "string" || alert.id.length === 0) return null;
  if (typeof alert.donorName !== "string") return null;

  return { id: alert.id, donorName: alert.donorName };
}

function required<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing pets overlay element #${id}`);
  return element as T;
}
