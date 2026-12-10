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

document.addEventListener("astro:page-load", initAlertsTest);
initAlertsTest();

export {};
