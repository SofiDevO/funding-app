import { z } from "zod";

/** Text sent to the Spanish TTS model; keeps one alert cheap and fast. */
export const obsSpeechSchema = z.object({
  text: z.string().trim().min(1).max(400),
});
