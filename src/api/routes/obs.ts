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
/** Local Piper behind Cloudflare Access (Zero Trust self-hosted app). */
const PIPER_TTS_URL = "https://piper.sofidev.top/tts";
/** Below the overlay's 30 s local-TTS timeout, so a slow Piper still falls back. */
const PIPER_TIMEOUT_MS = 25_000;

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

/**
 * Proxies speech synthesis to the local Piper server on the home server.
 *
 * Piper sits behind a Cloudflare Access application whose policy action is
 * Service Auth, so the request must carry the service token pair
 * (`CF-Access-Client-Id` / `CF-Access-Client-Secret`) or Access rejects it
 * before it reaches the tunnel. The Worker is the automated system that
 * holds the token: the browser only presents the OBS token here, and this
 * endpoint adds both auth layers on the way to Piper (the service token for
 * Access, then Piper's own `Authorization: Bearer <OBS_SECRET_TOKEN>`).
 * Keeping the client secret server-side also means it never ships in the
 * overlay page. Any failure returns 502 so the overlay falls back to
 * Workers AI instead of losing the alert voice.
 */
obs.post("/piper-tts", async (c) => {
  if (!(await verifyObsToken(readToken(c), env.OBS_SECRET_TOKEN))) {
    throw new UnauthorizedError("Token de OBS invalido");
  }

  const { text } = await parseBody(c, obsSpeechSchema);

  if (!env.PIPER_CLIENT_ID || !env.PIPER_CLIENT_SECRET) {
    console.error("OBS Piper TTS is not configured (missing PIPER_CLIENT_ID/PIPER_CLIENT_SECRET)");
    return new Response("Piper no disponible", { status: 502 });
  }

  let upstream: Response;
  try {
    upstream = await fetch(PIPER_TTS_URL, {
      method: "POST",
      headers: {
        "CF-Access-Client-Id": env.PIPER_CLIENT_ID,
        "CF-Access-Client-Secret": env.PIPER_CLIENT_SECRET,
        Authorization: `Bearer ${env.OBS_SECRET_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(PIPER_TIMEOUT_MS),
    });
  } catch (error) {
    // Piper is on-demand (piper-start/piper-stop on the home server): a
    // refused or timed-out fetch just means it is off.
    console.error("OBS Piper TTS unreachable", error);
    return new Response("Piper no disponible", { status: 502 });
  }

  if (!upstream.ok || !upstream.body) {
    console.error(`OBS Piper TTS failed with status ${upstream.status}`);
    return new Response("Piper no disponible", { status: 502 });
  }

  return new Response(upstream.body, {
    headers: {
      "Content-Type": "audio/wav",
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
    message: "Sofi dime onichan 😜😈🥰",
    speech: "Sofi dime onichan 😜😈🥰",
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
