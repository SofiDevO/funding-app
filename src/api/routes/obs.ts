import type { Context } from "hono";
import { Hono } from "hono";
import { env } from "cloudflare:workers";

import type { AppEnv } from "@/types/env";
import type { ObsAlertPayload } from "@/domain/entities/obs-alert";
import { requireAdmin } from "@/api/middleware/auth";
import { parseBody } from "@/api/middleware/validate";
import { obsSpeechSchema } from "@/api/schemas/obs-schema";
import type { TtsSpeaker } from "@/api/schemas/obs-schema";
import { UnauthorizedError } from "@/api/errors/http-error";
import { OBS_BROADCASTER_NAME } from "@/infrastructure/realtime/obs-broadcaster";
import { CloudflareAlertBroadcaster } from "@/infrastructure/realtime/cloudflare-alert-broadcaster";
import { verifyObsToken } from "@/lib/obs-token";

const TTS_MODEL = "@cf/deepgram/aura-2-es";
const TTS_SPEAKER: TtsSpeaker = "javier";

const obs = new Hono<AppEnv>();

/**
 * WebSocket endpoint for the OBS browser source.
 *
 * OBS cannot send custom headers, so the shared token travels in the query
 * string. Valid requests are forwarded to the Durable Object, which accepts the
 * upgrade and replays any pending alerts.
 */
obs.get("/ws", async (c) => {
  if (!(await verifyObsToken(c.req.query("token"), env.OBS_SECRET_TOKEN))) {
    throw new UnauthorizedError("Token de OBS invalido");
  }

  const stub = env.OBS_BROADCASTER.getByName(OBS_BROADCASTER_NAME);
  return stub.fetch(c.req.raw);
});

/** Generates Spanish speech for one alert and streams it back as MPEG audio. */
obs.post("/tts", async (c) => {
  if (!(await verifyObsToken(readToken(c), env.OBS_SECRET_TOKEN))) {
    throw new UnauthorizedError("Token de OBS invalido");
  }

  const { text, speaker } = await parseBody(c, obsSpeechSchema);

  let audio: unknown;
  try {
    audio = await env.AI.run(TTS_MODEL, {
      text,
      speaker: speaker ?? TTS_SPEAKER,
      encoding: "mp3",
    });
  } catch (error) {
    // Includes the daily free-tier exhaustion (AiError 4006): the overlay
    // falls back to the browser voice when this returns non-OK.
    console.error("OBS TTS generation failed", error);
    return new Response("TTS no disponible", { status: 502 });
  }
  const body = toAudioBody(audio);

  if (!body) {
    console.error("OBS TTS returned no audio");
    return new Response("TTS no disponible", { status: 502 });
  }

  return new Response(body, {
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "no-store",
    },
  });
});

/** Enqueues a fake alert so the overlay and TTS can be tested without paying. */
obs.post("/test", requireAdmin, async (c) => {
  const alert: ObsAlertPayload = {
    id: `test-${crypto.randomUUID()}`,
    kind: "donation",
    donorName: "Prueba",
    amount: 20,
    currency: "MXN",
    message: "Mucho exito con la alerta de OBS.",
    speech: "Mucho exito con la alerta de OBS.",
    sourceTitle: "Vestido MAID",
    quantity: null,
    createdAt: new Date().toISOString(),
  };

  const result = await new CloudflareAlertBroadcaster(
    env.OBS_BROADCASTER,
  ).enqueue(alert);

  c.header("Cache-Control", "no-store");
  return c.json({ success: true, ...result });
});

function readToken(c: Context<AppEnv>): string | null {
  const header = c.req.header("Authorization");
  if (header?.startsWith("Bearer ")) {
    const value = header.slice("Bearer ".length).trim();
    if (value) return value;
  }
  return c.req.query("token") ?? null;
}

/**
 * Normalizes the Workers AI TTS output to a body the Response constructor takes.
 *
 * The binding documents a `ReadableStream` in MPEG format, but the generated
 * types still describe a base64 string, so every known shape is handled.
 */
function toAudioBody(output: unknown): BodyInit | null {
  if (output instanceof Response) return output.body;
  if (output instanceof ReadableStream) return output;
  if (output instanceof ArrayBuffer) return output;
  if (output instanceof Uint8Array) {
    return new Blob([output as unknown as BlobPart], { type: "audio/mpeg" });
  }
  if (typeof output === "string") return decodeBase64(output);
  return null;
}

function decodeBase64(value: string): Blob | null {
  const binary = atob(value);
  if (binary.length === 0) return null;
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new Blob([bytes as unknown as BlobPart], { type: "audio/mpeg" });
}

export default obs;
