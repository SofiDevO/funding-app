import { z } from "zod";

/** Voices offered by `@cf/deepgram/aura-2-es`. */
export const TTS_SPEAKERS = [
  "sirio",
  "nestor",
  "alvaro",
  "javier",
  "carina",
  "celeste",
  "diana",
  "aquila",
  "selena",
  "estrella",
] as const;

export type TtsSpeaker = (typeof TTS_SPEAKERS)[number];

/** Text sent to the Spanish TTS model; keeps one alert cheap and fast. */
export const obsSpeechSchema = z.object({
  text: z.string().trim().min(1).max(400),
  /** Optional override used to preview the available voices. */
  speaker: z.enum(TTS_SPEAKERS).optional(),
});
