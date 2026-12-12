const TEST_ENDPOINT = "/api/obs/test";

interface TestAlertResult {
  success: boolean;
  queued: number;
  delivered: number;
}

function initAlertsTest(): void {
  const button = document.querySelector<HTMLButtonElement>("[data-alerts-test-button]");
  const feedback = document.querySelector<HTMLElement>("[data-alerts-test-feedback]");
  if (!button || button.dataset.bound === "true") return;
  button.dataset.bound = "true";
  initCopyButton();

  button.addEventListener("click", async () => {
    button.disabled = true;
    if (feedback) {
      feedback.hidden = false;
      feedback.classList.remove("text-red-300");
      feedback.classList.add("text-teal-300");
      feedback.textContent = "Enviando alerta de prueba…";
    }

    try {
      const res = await fetch(TEST_ENDPOINT, { method: "POST" });
      const data = (await res.json().catch(() => null)) as TestAlertResult | null;

      if (!res.ok || !data?.success) {
        throw new Error("request failed");
      }

      if (feedback) {
        feedback.textContent =
          data.delivered > 0
            ? `Alerta de prueba enviada a ${data.delivered} overlay(s).`
            : "Alerta en cola: no hay ningún overlay conectado; sonará al conectar.";
      }
    } catch {
      if (feedback) {
        feedback.classList.remove("text-teal-300");
        feedback.classList.add("text-red-300");
        feedback.textContent = "No se pudo lanzar la alerta de prueba. Intenta de nuevo.";
      }
    } finally {
      button.disabled = false;
    }
  });
}

function initCopyButton(): void {
  const feedback = document.querySelector<HTMLElement>("[data-alerts-copy-feedback]");
  if (!feedback) return;

  let hideTimer: number | null = null;

  // One button per overlay URL (mensajes, mascotas); each carries its own
  // full URL in data-overlay-url and shares the single feedback line.
  const buttons = document.querySelectorAll<HTMLButtonElement>("[data-alerts-copy-button]");
  for (const button of buttons) {
    if (button.dataset.bound === "true") continue;
    button.dataset.bound = "true";

    button.addEventListener("click", async () => {
      const url = button.dataset.overlayUrl ?? "";
      const copied = url.length > 0 && (await copyToClipboard(url));

      feedback.hidden = false;
      feedback.classList.toggle("text-red-300", !copied);
      feedback.classList.toggle("text-teal-300", copied);
      feedback.textContent = copied
        ? "Se ha copiado al portapapeles."
        : "No se pudo copiar el enlace.";

      if (hideTimer !== null) window.clearTimeout(hideTimer);
      hideTimer = window.setTimeout(() => {
        feedback.hidden = true;
      }, 4_000);
    });
  }
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
}

document.addEventListener("astro:page-load", initAlertsTest);
initAlertsTest();

export {};
