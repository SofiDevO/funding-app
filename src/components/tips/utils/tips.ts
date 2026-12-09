// Controles del carrusel y redireccion al Checkout hospedado de Stripe.

import { MAX_QUANTITY, MIN_QUANTITY } from "./quantity";
import { formatCurrency } from "@/lib/format";

const CARD_SELECTOR = "[data-tip-card]";
const CONTROL_SELECTOR = "[data-tip-plus], [data-tip-minus]";
const INVITE_SELECTOR = "[data-tip-invite]";

function clampQuantity(value: number): number {
  return Math.min(MAX_QUANTITY, Math.max(MIN_QUANTITY, value));
}

function getQuantity(card: HTMLElement): number {
  const value = Number.parseInt(card.dataset.tipQuantity ?? "", 10);
  return Number.isFinite(value) ? clampQuantity(value) : MIN_QUANTITY;
}

/** Sincroniza cantidad, total y estado de los botones de una card. */
function renderCard(card: HTMLElement): void {
  const quantity = getQuantity(card);
  const price = Number.parseFloat(card.dataset.tipPrice ?? "0");
  const unitPrice = Number.isFinite(price) ? price : 0;

  card.dataset.tipQuantity = String(quantity);

  const quantityOutput = card.querySelector<HTMLOutputElement>("[data-tip-qty]");
  const totalOutput = card.querySelector<HTMLElement>("[data-tip-total]");
  const minusButton = card.querySelector<HTMLButtonElement>("[data-tip-minus]");
  const plusButton = card.querySelector<HTMLButtonElement>("[data-tip-plus]");

  if (quantityOutput) quantityOutput.textContent = String(quantity);
  if (totalOutput) totalOutput.textContent = formatCurrency(unitPrice * quantity);

  if (minusButton) minusButton.disabled = quantity <= MIN_QUANTITY;
  if (plusButton) plusButton.disabled = quantity >= MAX_QUANTITY;
}

function stepCard(card: HTMLElement, delta: number): void {
  card.dataset.tipQuantity = String(clampQuantity(getQuantity(card) + delta));
  renderCard(card);
}

/**
 * Handler delegado. Al escuchar en `document` no necesita cablear cada card:
 * funciona con las cards que llegan despues por el server island
 * (`server:defer`) y con las que reemplaza ClientRouter en cada navegacion.
 */
function onTipControlClick(event: MouseEvent): void {
  if (!(event.target instanceof Element)) return;

  const control = event.target.closest(CONTROL_SELECTOR);
  if (!control) return;

  const card = control.closest<HTMLElement>(CARD_SELECTOR);
  if (!card) return;

  stepCard(card, control.hasAttribute("data-tip-plus") ? 1 : -1);
}

async function onTipInviteClick(event: MouseEvent): Promise<void> {
  if (!(event.target instanceof Element)) return;

  const invite = event.target.closest<HTMLButtonElement>(INVITE_SELECTOR);
  const card = invite?.closest<HTMLElement>(CARD_SELECTOR);
  if (!invite || !card || invite.disabled) return;

  event.preventDefault();
  const tipId = card.dataset.tipId;
  if (!tipId) return;

  const quantity = getQuantity(card);
  const feedback = card.querySelector<HTMLElement>("[data-tip-error]");
  const totalText = invite.querySelector<HTMLElement>("[data-tip-total]")?.textContent ?? "";
  if (feedback) {
    feedback.hidden = true;
    feedback.textContent = "";
  }

  invite.disabled = true;
  invite.setAttribute("aria-busy", "true");
  invite.textContent = "Conectando con Stripe…";

  try {
    const response = await fetch("/api/tips/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tipId, quantity }),
    });
    const body: unknown = await response.json().catch(() => null);
    const url =
      body && typeof body === "object" && "url" in body &&
      typeof body.url === "string"
        ? body.url
        : null;

    if (!response.ok || !url || new URL(url).origin !== "https://checkout.stripe.com") {
      const message =
        body && typeof body === "object" && "error" in body &&
        typeof body.error === "string"
          ? body.error
          : "No se pudo iniciar el pago. Intenta de nuevo.";
      throw new Error(message);
    }

    window.location.assign(url);
  } catch (error) {
    invite.disabled = false;
    invite.removeAttribute("aria-busy");
    invite.textContent = "Invitar ";
    const total = document.createElement("span");
    total.className = "tip-item__total";
    total.dataset.tipTotal = "";
    total.textContent = totalText;
    invite.appendChild(total);

    if (feedback) {
      feedback.textContent =
        error instanceof Error ? error.message : "No se pudo iniciar el pago.";
      feedback.hidden = false;
    }
  }
}

/**
 * Monta la interaccion una sola vez por documento. El listener delegado vive
 * en `document`, que ClientRouter no reemplaza (solo reemplaza `<body>`), asi
 * que sobrevive a las navegaciones aunque el script del componente no vuelva
 * a ejecutarse.
 */
export function mountTipCards(): void {
  const registry = window as Window & { __tipsCardsMounted?: boolean };
  if (registry.__tipsCardsMounted) return;
  registry.__tipsCardsMounted = true;

  document.addEventListener("click", onTipControlClick);
  document.addEventListener("click", onTipInviteClick);

  // Normaliza las cards que ya estaban en el DOM al montar.
  document.querySelectorAll<HTMLElement>(CARD_SELECTOR).forEach(renderCard);
}
