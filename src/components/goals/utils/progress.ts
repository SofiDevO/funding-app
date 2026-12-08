// ============================================================
// Polling del progreso de metas. Actualiza cualquier barra marcada con
// data-goal-progress consultando GET /api/goals/:id/progress.
// ============================================================

import { formatCurrency } from "@/lib/format";
import {
  formatPercentage,
  getBarPercentage,
} from "@/lib/progress";

const POLL_INTERVAL_MS = 3_000;
const PROGRESS_SELECTOR = "[data-goal-progress]";

interface ProgressPayload {
  progress: {
    goalId: string;
    currentAmount: number;
    targetAmount: number;
    percentage: number;
  };
}

interface ProgressTarget {
  root: HTMLElement;
  goalId: string;
  stopped: boolean;
}

let pollId: number | undefined;
let request: AbortController | undefined;
let targets: ProgressTarget[] = [];
let active = false;

// ============================================================
// Validacion de la respuesta
// ============================================================
// El JSON del fetch es `unknown`: no se confia en el contrato hasta
// comprobar la forma. Un type guard evita meter Zod en el bundle del
// cliente para tres numeros.
function isProgressPayload(value: unknown): value is ProgressPayload {
  if (typeof value !== "object" || value === null) return false;

  const progress = (value as { progress?: unknown }).progress;
  if (typeof progress !== "object" || progress === null) return false;

  const data = progress as Record<string, unknown>;

  return (
    typeof data.goalId === "string" &&
    typeof data.currentAmount === "number" &&
    Number.isFinite(data.currentAmount) &&
    typeof data.targetAmount === "number" &&
    Number.isFinite(data.targetAmount) &&
    typeof data.percentage === "number" &&
    Number.isFinite(data.percentage)
  );
}

// ============================================================
// Lectura del DOM
// ============================================================
// Cada barra SSR trae su goalId en data-goal-id. El script no inventa
// IDs ni consulta metas que no estan en la pagina.
function readTargets(): ProgressTarget[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(PROGRESS_SELECTOR),
  ).flatMap((root) => {
    const goalId = root.dataset.goalId;
    return goalId ? [{ root, goalId, stopped: false }] : [];
  });
}

function render(
  target: ProgressTarget,
  progress: ProgressPayload["progress"],
): void {
  const value = Math.min(100, Math.max(0, progress.percentage));
  const barValue = getBarPercentage(value);
  const bar = target.root.querySelector<HTMLElement>(
    "[data-progress-value]",
  );
  const fill = target.root.querySelector<HTMLElement>("[data-progress-fill]");
  const label = target.root.querySelector<HTMLElement>(
    "[data-progress-label]",
  );

  // Solo se toca el DOM si el valor cambio: evita transiciones y
  // repintados innecesarios en cada tick.
  if (bar) {
    bar.setAttribute("aria-valuenow", String(value));
    bar.setAttribute("aria-valuetext", formatPercentage(value));
  }
  if (fill) {
    fill.style.width = `${barValue}%`;
  }

  const text = formatPercentage(value);
  if (label && label.textContent !== text) label.textContent = text;

  // Las cards del home y del detalle muestran montos ademas del porcentaje.
  const amount = target.root.querySelector<HTMLElement>("[data-progress-amount]");
  if (amount) {
    amount.textContent = `${formatCurrency(progress.currentAmount)} de ${formatCurrency(progress.targetAmount)}`;
  }

  const remaining = target.root.querySelector<HTMLElement>(
    "[data-progress-remaining]",
  );
  if (remaining) {
    remaining.textContent = `${formatCurrency(
      Math.max(0, progress.targetAmount - progress.currentAmount),
    )} restantes`;
  }
}

// ============================================================
// Fetch de una meta
// ============================================================
async function refreshTarget(
  target: ProgressTarget,
  signal: AbortSignal,
): Promise<void> {
  if (target.stopped) return;

  try {
    const response = await fetch(
      `/api/goals/${encodeURIComponent(target.goalId)}/progress`,
      {
        signal,
        headers: { Accept: "application/json" },
        // El endpoint ya responde no-store; el cache del fetch lo respeta.
        cache: "no-store",
      },
    );

    // 404: la meta se borro o dejo de ser publica. No tiene sentido
    // seguir consultandola; se atenua y se saca del ciclo.
    if (response.status === 404) {
      target.stopped = true;
      target.root.dataset.progressStale = "true";
      return;
    }

    if (!response.ok) return;

    const payload: unknown = await response.json();
    if (isProgressPayload(payload)) {
      render(target, payload.progress);
    }
  } catch {
    // Error de red o abort intencional: se conserva el ultimo valor y se
    // reintenta en el siguiente tick. No se llena la consola cada 3 s.
  }
}

// ============================================================
// Ciclo completo
// ============================================================
async function refreshAll(): Promise<void> {
  // Si ya hay un ciclo en vuelo, el tick actual se salta: evita
  // solapamientos cuando la red tarda mas que el intervalo.
  if (request || document.visibilityState !== "visible") return;

  const pending = targets.filter((target) => !target.stopped);
  if (pending.length === 0) return;

  const controller = new AbortController();
  request = controller;

  try {
    // allSettled: una meta que falla no cancela a las demas.
    await Promise.allSettled(
      pending.map((target) => refreshTarget(target, controller.signal)),
    );
  } finally {
    // Solo se limpia si este ciclo sigue siendo el actual; un stop pudo
    // haber creado otro controlador mientras tanto.
    if (request === controller) request = undefined;
  }
}

function stopPolling(): void {
  active = false;

  if (pollId !== undefined) {
    window.clearInterval(pollId);
    pollId = undefined;
  }

  // Aborta la request en vuelo para no actualizar DOM que esta a punto
  // de ser reemplazado por una navegacion.
  request?.abort();
  request = undefined;
  targets = [];
}

function startPolling(): void {
  // El primer arranque y `astro:page-load` pueden ejecutarse seguidos;
  // el flag evita un intervalo duplicado.
  if (active) return;

  targets = readTargets();
  if (targets.length === 0) return;
  if (document.visibilityState !== "visible") return;

  active = true;
  void refreshAll();

  pollId = window.setInterval(() => {
    void refreshAll();
  }, POLL_INTERVAL_MS);
}

function handleVisibilityChange(): void {
  if (document.visibilityState === "visible") startPolling();
  else stopPolling();
}

// ============================================================
// Ciclo de vida
// ============================================================
// Arranque directo para el primer load; `astro:page-load` cubre las
// navegaciones de ClientRouter y `astro:before-swap` limpia antes de
// reemplazar el body.
startPolling();
document.addEventListener("astro:page-load", startPolling);
document.addEventListener("astro:before-swap", stopPolling);
document.addEventListener("visibilitychange", handleVisibilityChange);
