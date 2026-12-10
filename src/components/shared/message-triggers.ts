// Client actions for /dashboard/messages.
// Each available trigger can save a draft, publish to the wall, or queue for
// the stream. In production the stream action requires the channel to be
// live; on localhost it stays available for testing because the Durable
// Object queue holds the alert until the overlay connects.

type LiveState = "live" | "offline" | "unknown";

async function fetchLiveState(): Promise<LiveState> {
  try {
    const res = await fetch("/api/twitch/live", { cache: "no-store" });
    if (!res.ok) return "unknown";
    const data = (await res.json()) as { live?: boolean };
    return data.live === true ? "live" : "offline";
  } catch {
    return "unknown";
  }
}

function setBusy(card: Element, busy: boolean) {
  card.querySelectorAll("button").forEach((button) => {
    (button as HTMLButtonElement).disabled = busy;
  });
}

function showFeedback(card: Element, text: string, isError = false) {
  const feedback = card.querySelector<HTMLElement>("[data-trigger-feedback]");
  if (!feedback) return;
  feedback.textContent = text;
  feedback.classList.toggle("is-error", isError);
  feedback.hidden = false;
}

async function readError(res: Response): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    return data.error ?? "No se pudo completar la acción.";
  } catch {
    return "No se pudo completar la acción.";
  }
}

function initCard(card: Element, liveState: LiveState) {
  if (card instanceof HTMLElement && card.dataset.bound === "true") return;
  if (card instanceof HTMLElement) card.dataset.bound = "true";

  const id = card instanceof HTMLElement ? card.dataset.triggerId : undefined;
  const textarea = card.querySelector<HTMLTextAreaElement>("[data-trigger-message]");
  const streamButton = card.querySelector<HTMLButtonElement>('[data-action="stream"]');
  const liveNote = card.querySelector<HTMLElement>("[data-live-note]");
  const isLocal =
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";
  if (!id || !textarea) return;

  if (liveNote) {
    liveNote.hidden = false;
    if (liveState === "live") {
      liveNote.textContent = "El canal está en vivo: puedes enviar tu mensaje al stream.";
      liveNote.classList.add("is-live");
    } else if (liveState === "offline") {
      liveNote.textContent = isLocal
        ? "El canal está offline: tu mensaje quedará en cola y sonará cuando el overlay se conecte."
        : "El canal está offline: si publicas ahora solo aparecerá en el muro. Puedes guardarlo para después.";
    } else {
      liveNote.textContent = isLocal
        ? "No pudimos verificar el estado del stream: tu mensaje quedará en cola y sonará cuando el overlay se conecte."
        : "No pudimos verificar el estado del stream. Puedes publicar en el muro o guardar el mensaje.";
    }
  }

  if (streamButton && liveState !== "live" && !isLocal) {
    streamButton.hidden = true;
  }

  card.querySelectorAll<HTMLButtonElement>("[data-action]").forEach((button) => {
    button.addEventListener("click", async () => {
      const action = button.dataset.action;
      const message = textarea.value.trim();
      if (!message) {
        showFeedback(card, "Escribe un mensaje antes de continuar.", true);
        textarea.focus();
        return;
      }

      setBusy(card, true);
      try {
        if (action === "draft") {
          const res = await fetch(`/api/account/message-triggers/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message }),
          });
          if (!res.ok) {
            showFeedback(card, await readError(res), true);
            return;
          }
          showFeedback(card, "Borrador guardado.");
          return;
        }

        const destination = action === "stream" ? "stream" : "wall";
        const res = await fetch(`/api/account/message-triggers/${id}/publish`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message, destination }),
        });
        if (!res.ok) {
          showFeedback(card, await readError(res), true);
          return;
        }
        // Reload so the card reflects the consumed trigger from D1.
        window.location.reload();
      } catch {
        showFeedback(card, "Sin conexión. Intenta de nuevo.", true);
      } finally {
        setBusy(card, false);
      }
    });
  });
}

function initMessageTriggers() {
  const cards = document.querySelectorAll("[data-trigger-card]");
  if (cards.length === 0) return;

  fetchLiveState().then((liveState) => {
    cards.forEach((card) => initCard(card, liveState));
  });
}

document.addEventListener("astro:page-load", initMessageTriggers);

// Keep this file a module so its helpers do not collide with other global
// scripts bundled for the same page.
export {};
