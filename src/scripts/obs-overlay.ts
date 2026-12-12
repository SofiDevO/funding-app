/**
 * OBS donation overlay client.
 *
 * Connects to the broadcaster WebSocket, plays the alert video with the
 * caption, waits three seconds and then reads the donor message with Workers AI
 * speech. An alert stays queued in the Durable Object until acknowledged, so a
 * reload or a lost connection replays whatever was not confirmed.
 *
 * Donor cats live in the separate `/obs/pets` browser source, which shares
 * this WebSocket but never acknowledges alerts (the ack marks the trigger
 * as sent, and that belongs to this overlay only).
 */

type AlertKind = "donation" | "tip";

interface ObsAlert {
  id: string;
  kind: AlertKind;
  donorName: string;
  amount: number;
  currency: string;
  message: string;
  speech: string;
  sourceTitle: string;
  quantity: number | null;
  createdAt: string;
}

const MAX_QUEUE = 20;
const MAX_SEEN = 200;
const RECONNECT_MIN_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
/** Visual-only window before the donor message is read aloud. */
const SPEECH_DELAY_MS = 3_000;
/** Wait before the text fades in, so the video intro plays unobstructed. */
const TEXT_DELAY_MS = 1_000;
/** Safety net in case the video never reports its end. */
const VIDEO_TIMEOUT_MS = 30_000;
/** Keeps the alert on screen a beat after everything finished. */
const HOLD_AFTER_MS = 600;
/** Pause between two alerts so they never chain instantly. */
const GAP_MS = 1_000;
/** Used when neither Workers AI nor the browser has a voice. */
const SILENT_WAIT_MS = 8_000;
const TTS_TIMEOUT_MS = 15_000;
/** Local Piper synthesis on a small home server can take longer than the cloud. */
const LOCAL_TTS_TIMEOUT_MS = 30_000;
const AUDIO_TIMEOUT_MS = 45_000;
/** Tiny silent WAV used to prime the speech element on the first gesture. */
const SILENT_WAV =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

const root = document.getElementById("obs-root");
if (root) start(root);

function start(stage: HTMLElement): void {
  const token = stage.dataset.token ?? "";
  const speechUrl = stage.dataset.speechUrl ?? "/api/obs/tts";
  const localTtsUrl = stage.dataset.localTtsUrl ?? "";
  const entrySoundUrl = stage.dataset.entrySound ?? "";
  const alertVideoUrl = stage.dataset.alertVideo ?? "";

  const layer = required<HTMLElement>("alert");
  const frame = required<HTMLElement>("alert-frame");
  const video = required<HTMLVideoElement>("alert-video");
  const donor = required<HTMLElement>("alert-donor");
  const caption = required<HTMLElement>("alert-caption");
  const status = required<HTMLElement>("status");
  const statusText = required<HTMLElement>("status-text");
  const soundHint = required<HTMLElement>("sound-hint");

  const queue: ObsAlert[] = [];
  const seen = new Set<string>();
  const seenOrder: string[] = [];

  let socket: WebSocket | null = null;
  let attempt = 0;
  let reconnectTimer: number | null = null;
  let playing = false;
  let hideStatusTimer: number | null = null;

  const money = new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
    maximumFractionDigits: 2,
  });

  const entrySound = createSound(entrySoundUrl);
  // One shared element for every speech clip: priming it on the first user
  // gesture unlocks later playback, unlike a fresh Audio per alert.
  const speechAudio = new Audio();
  speechAudio.preload = "auto";
  let audioUnlocked = false;

  const isLocal =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";
  if (isLocal) soundHint.hidden = false;

  function unlockAudio(): void {
    if (audioUnlocked) return;
    audioUnlocked = true;
    soundHint.hidden = true;
    prime(entrySound);
    prime(speechAudio, SILENT_WAV);
  }

  document.addEventListener("pointerdown", unlockAudio);
  document.addEventListener("keydown", unlockAudio);
  if (alertVideoUrl) {
    video.src = alertVideoUrl;
    video.load();
  }

  // The stage is designed at 1920x1080; scale it to the viewport so the whole
  // alert stays visible in smaller windows without cropping, and stays
  // pixel-identical in a 1920x1080 OBS source (scale 1).
  const DESIGN_WIDTH = 1920;
  const DESIGN_HEIGHT = 1080;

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

  // The caption is positioned as a percentage of the video box, so a different
  // clip keeps the text anchored to its frame.
  const syncAspect = (): void => {
    if (video.videoWidth > 0 && video.videoHeight > 0) {
      frame.style.setProperty(
        "--video-aspect",
        `${video.videoWidth} / ${video.videoHeight}`,
      );
    }
  };
  video.addEventListener("loadedmetadata", syncAspect);
  syncAspect();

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
      setStatus("connected", "Overlay conectado");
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
      if (alert) enqueue(alert);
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

  function enqueue(alert: ObsAlert): void {
    if (seen.has(alert.id) || queue.some((item) => item.id === alert.id)) {
      // A replayed alert is acknowledged again so the queue can drain.
      if (seen.has(alert.id)) acknowledge(alert.id);
      return;
    }

    memory(alert.id);

    if (queue.length >= MAX_QUEUE) {
      // Drop the newest instead of the oldest so the queue keeps chronological
      // order; acknowledge it so the Durable Object stops replaying it.
      acknowledge(alert.id);
      return;
    }

    queue.push(alert);
    void pump();
  }

  function memory(id: string): void {
    seen.add(id);
    seenOrder.push(id);
    while (seenOrder.length > MAX_SEEN) {
      const oldest = seenOrder.shift();
      if (oldest) seen.delete(oldest);
    }
  }

  async function pump(): Promise<void> {
    if (playing) return;
    playing = true;

    try {
      while (queue.length > 0) {
        const alert = queue.shift();
        if (!alert) break;

        try {
          await play(alert);
        } catch (error) {
          console.error("OBS overlay could not play the alert", error);
        }

        acknowledge(alert.id);
        await wait(GAP_MS);
      }
    } finally {
      playing = false;
    }
  }

  async function play(alert: ObsAlert): Promise<void> {
    renderCaption(alert);
    frame.classList.remove("has-text");
    layer.classList.add("is-visible");

    playSound(entrySound);
    const videoDone = playVideo();

    // Start generating the speech right away, in parallel with the intro, so
    // synthesis latency hides behind the video instead of delaying the voice.
    const speechBlob = fetchSpeechBlob(alert.speech, speechUrl, token, localTtsUrl);

    // The video opens its own frame first; the text fades in after the intro
    // so it never covers that animation.
    await wait(TEXT_DELAY_MS);
    frame.classList.add("has-text");

    await wait(SPEECH_DELAY_MS - TEXT_DELAY_MS);
    await speakPrefetched(speechBlob, alert.speech, speechAudio);

    await videoDone;
    await wait(HOLD_AFTER_MS);

    layer.classList.remove("is-visible");
    frame.classList.remove("has-text");
    await wait(320);
  }

  /** Donor above the frame; the frame holds only the action and the target. */
  function renderCaption(alert: ObsAlert): void {
    donor.textContent = `@${alert.donorName}`;

    if (alert.kind === "donation") {
      const amount = document.createElement("strong");
      amount.textContent = money.format(alert.amount);

      caption.replaceChildren(
        document.createTextNode("ha donado "),
        amount,
        document.createTextNode(` para ${alert.sourceTitle}`),
      );
    } else {
      caption.replaceChildren(
        document.createTextNode(`te ha invitado ${alert.sourceTitle}`),
      );
    }

    const frameHeight = frame.clientHeight;
    const donorRoom = frameHeight > 0 ? Math.round(frameHeight * 0.09) : undefined;
    fit(donor, 56, 26, donorRoom);

    // The caption starts at 44% of the frame and may wrap downward until 59%,
    // inside the alert bubble, so a long message grows in height before it is
    // forced to shrink.
    const room = frameHeight > 0 ? Math.round(frameHeight * 0.15) : undefined;
    fit(caption, 56, 20, room);
  }

  /**
   * Shrinks the font until the text fits its box.
   *
   * The box may grow while the text wraps, so the font only shrinks when the
   * content is taller than the box cap. The comparison uses the cap itself
   * because `scrollHeight` and `clientHeight` differ by a few pixels from
   * line-height rounding even when nothing is clipped.
   */
  function fit(
    element: HTMLElement,
    start: number,
    min: number,
    maxHeight?: number,
  ): void {
    if (maxHeight !== undefined) {
      element.style.maxHeight = `${maxHeight}px`;
    }

    const cssMax = Number.parseFloat(getComputedStyle(element).maxHeight);
    const limit = Number.isFinite(cssMax) ? cssMax : Number.POSITIVE_INFINITY;

    let size = start;
    element.style.fontSize = `${size}px`;

    while (size > min && element.scrollHeight > limit + 4) {
      size -= 1;
      element.style.fontSize = `${size}px`;
    }
  }

  function playVideo(): Promise<void> {
    return new Promise<void>((resolve) => {
      let settled = false;
      let retried = false;

      const finish = (): void => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        document.removeEventListener("visibilitychange", onVisible);
        video.onended = null;
        video.onerror = null;

        if (video.ended && Number.isFinite(video.duration) && video.duration > 1) {
          // The clip fades to transparent at the end; hold a full frame while
          // a long speech is still playing instead of showing an empty stage.
          try {
            video.currentTime = video.duration - 1;
          } catch {
            // Nothing to hold; the alert hides right after anyway.
          }
        }
        video.pause();
        resolve();
      };

      const onVisible = (): void => {
        if (document.hidden || settled) return;
        document.removeEventListener("visibilitychange", onVisible);
        tryPlay(true);
      };

      const tryPlay = (isRetry: boolean): void => {
        try {
          video.currentTime = 0;
        } catch {
          // Metadata is not ready yet; play() restarts from the beginning.
        }

        video.play().catch((error: unknown) => {
          console.warn("OBS overlay video play failed", error);
          if (settled) return;

          if (document.hidden) {
            // Browsers may refuse playback while the tab is backgrounded;
            // retry as soon as the overlay becomes visible again.
            document.addEventListener("visibilitychange", onVisible);
            return;
          }

          if (!isRetry && !retried) {
            retried = true;
            video.load();
            video.addEventListener("canplay", () => tryPlay(true), { once: true });
            return;
          }

          finish();
        });
      };

      const timer = window.setTimeout(finish, VIDEO_TIMEOUT_MS);
      video.onended = finish;
      video.onerror = finish;

      tryPlay(false);
    });
  }

  function acknowledge(id: string): void {
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ type: "ack", id }));
  }

  connect();
}

/**
 * Generates the alert speech through the chain local Piper first (no quota
 * spent), then Workers AI, so the cloud free tier stays available as a
 * backup when the home server is down. Returns null when neither produced
 * audio.
 */
async function fetchSpeechBlob(
  text: string,
  speechUrl: string,
  token: string,
  localTtsUrl: string,
): Promise<Blob | null> {
  const clean = text.trim();
  if (clean.length === 0) return null;

  const localBlob = await fetchLocalSpeech(clean, localTtsUrl, token);
  if (localBlob) return localBlob;

  return fetchSpeech(clean, speechUrl, token);
}

/** Plays speech generated earlier; falls back to the browser voice, then silence. */
async function speakPrefetched(
  speechBlob: Promise<Blob | null>,
  text: string,
  speechAudio: HTMLAudioElement,
): Promise<void> {
  const clean = text.trim();
  if (clean.length === 0) return;

  const blob = await speechBlob;
  if (blob) {
    const played = await playBlob(blob, speechAudio);
    if (played) return;
  }

  const spoken = await speakLocally(clean);
  if (spoken) return;

  await wait(SILENT_WAIT_MS);
}

async function fetchLocalSpeech(
  text: string,
  localTtsUrl: string,
  token: string,
): Promise<Blob | null> {
  if (!localTtsUrl) return null;

  try {
    const response = await fetch(localTtsUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(LOCAL_TTS_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.warn(`OBS overlay local TTS failed with status ${response.status}; trying the cloud voice`);
      return null;
    }

    const blob = await response.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    console.warn("OBS overlay local TTS unreachable; trying the cloud voice");
    return null;
  }
}

async function fetchSpeech(
  text: string,
  speechUrl: string,
  token: string,
): Promise<Blob | null> {
  try {
    const response = await fetch(speechUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(TTS_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.warn(`OBS overlay TTS request failed with status ${response.status}; trying fallback voices`);
      return null;
    }

    const blob = await response.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}

function playBlob(blob: Blob, audio: HTMLAudioElement): Promise<boolean> {
  const url = URL.createObjectURL(blob);
  audio.src = url;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (played: boolean): void => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      audio.onended = null;
      audio.onerror = null;
      URL.revokeObjectURL(url);
      resolve(played);
    };

    const timer = window.setTimeout(() => finish(true), AUDIO_TIMEOUT_MS);
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);

    audio.play().catch((error: unknown) => {
      console.warn(
        "OBS overlay speech blocked by the autoplay policy; click the page to enable audio",
        error,
      );
      finish(false);
    });
  });
}

/**
 * Plays an element inside the first user gesture so later playback is
 * allowed, then rewinds it without making a sound.
 */
function prime(audio: HTMLAudioElement | null, src?: string): void {
  if (!audio || !audio.paused) return;
  if (src) audio.src = src;

  const wasMuted = audio.muted;
  audio.muted = true;
  audio
    .play()
    .then(() => {
      audio.pause();
      audio.currentTime = 0;
      audio.muted = wasMuted;
    })
    .catch(() => {
      audio.muted = wasMuted;
    });
}

function speakLocally(text: string): Promise<boolean> {
  const synth = window.speechSynthesis;
  if (!synth) return Promise.resolve(false);

  const utterance = new SpeechSynthesisUtterance(text);
  const voice = pickSpanishVoice(synth.getVoices());
  if (voice) utterance.voice = voice;
  utterance.lang = voice?.lang ?? "es-MX";
  utterance.rate = 1;
  utterance.pitch = 1;

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (spoken: boolean): void => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(spoken);
    };

    const timer = window.setTimeout(() => {
      synth.cancel();
      finish(true);
    }, AUDIO_TIMEOUT_MS);

    utterance.onend = () => finish(true);
    utterance.onerror = () => finish(false);

    synth.cancel();
    synth.speak(utterance);
  });
}

function pickSpanishVoice(
  voices: SpeechSynthesisVoice[],
): SpeechSynthesisVoice | null {
  const spanish = voices.filter((voice) => voice.lang.toLowerCase().startsWith("es"));
  if (spanish.length === 0) return null;

  return (
    spanish.find((voice) => voice.lang === "es-MX") ??
    spanish.find((voice) => voice.lang === "es-ES") ??
    spanish[0] ??
    null
  );
}

function createSound(url: string): HTMLAudioElement | null {
  if (!url) return null;
  const audio = new Audio(url);
  audio.preload = "auto";
  return audio;
}

function playSound(audio: HTMLAudioElement | null): void {
  if (!audio) return;
  try {
    audio.currentTime = 0;
  } catch {
    // Not loaded yet; play() starts from the beginning anyway.
  }
  audio.play().catch((error: unknown) => {
    console.warn(
      "OBS overlay entry sound blocked by the autoplay policy; click the page to enable audio",
      error,
    );
  });
}

function readAlert(payload: unknown): ObsAlert | null {
  if (typeof payload !== "object" || payload === null) return null;

  const envelope = payload as { type?: unknown; alert?: unknown };
  if (envelope.type !== "alert") return null;

  const value = envelope.alert;
  if (typeof value !== "object" || value === null) return null;

  const alert = value as Record<string, unknown>;
  if (typeof alert.id !== "string" || alert.id.length === 0) return null;
  if (typeof alert.donorName !== "string") return null;
  if (typeof alert.amount !== "number" || !Number.isFinite(alert.amount)) return null;
  if (typeof alert.speech !== "string") return null;
  if (typeof alert.message !== "string") return null;
  if (alert.kind !== "donation" && alert.kind !== "tip") return null;

  return {
    id: alert.id,
    kind: alert.kind,
    donorName: alert.donorName,
    amount: alert.amount,
    currency: typeof alert.currency === "string" ? alert.currency : "MXN",
    message: alert.message,
    speech: alert.speech,
    sourceTitle: typeof alert.sourceTitle === "string" ? alert.sourceTitle : "",
    quantity: typeof alert.quantity === "number" ? alert.quantity : null,
    createdAt: typeof alert.createdAt === "string" ? alert.createdAt : "",
  };
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function required<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing overlay element #${id}`);
  return element as T;
}
