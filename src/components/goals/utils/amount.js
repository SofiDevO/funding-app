import { MIN_DONATION_AMOUNT_MXN } from "@/consts";
import { formatCurrency } from "@/lib/format";

// Mirror of src/lib/fees.ts (Stripe Mexico, MXN charge, worst case:
// international card + IVA). Keep both in sync; the backend recalculates
// before creating the Checkout Session.
const STRIPE_FEE_RATE = 0.0476;
const STRIPE_FEE_FIXED = 3.48;

function grossUpFees(net) {
  return Math.ceil(((net + STRIPE_FEE_FIXED) / (1 - STRIPE_FEE_RATE)) * 100) / 100;
}

// Tier colors mirror src/lib/tier-colors.ts (REWARD_TIERS + getTierColor):
// the card border and donate button repaint with the selected amount's tier.
const TIER_STOPS = [
  [200, "#ff6467"],
  [100, "#ff8904"],
  [50, "#ffb900"],
  [20, "#a3e635"],
  [10, "#00c950"],
];

function tierColorFor(amount) {
  for (const [minAmount, color] of TIER_STOPS) {
    if (amount >= minAmount) return color;
  }
  return "#ffffff";
}

function initAmountForms() {
  document.querySelectorAll("[data-donation-form]").forEach((form) => {
    if (form.dataset.amountInit) return;
    form.dataset.amountInit = "true";

    const amountInput = form.querySelector("input[name='amount']:not([type='radio'])");
    const coverFeesCheckbox = form.querySelector("[data-cover-fees]");
    const feeSpan = form.querySelector("[data-fee]");
    const totalP = form.querySelector("[data-total]");
    const errorP = form.querySelector("[data-form-error]");
    const goalId = form.dataset.goalId ?? "";
    const card = form.closest("[data-goal-card]");
    const submitButton = form.querySelector("button[type='submit']");
    const donateLabel = form.querySelector("[data-donate-label]");

    function getNetAmount() {
      // Detail page: free-amount text input. Home card: preset radios only.
      if (amountInput) return parseFloat(amountInput.value ?? "0") || 0;

      const checked = form.querySelector("input[type='radio'][name='amount']:checked");
      return checked ? parseFloat(checked.value) || 0 : 0;
    }

    function updateFeePreview() {
      if (errorP && !errorP.hidden) {
        errorP.hidden = true;
        errorP.textContent = "";
      }

      const net = getNetAmount();
      if (!net || net < MIN_DONATION_AMOUNT_MXN) {
        if (feeSpan) feeSpan.textContent = "";
        if (totalP) { totalP.textContent = ""; totalP.hidden = true; }
        if (donateLabel) donateLabel.textContent = "Donar";
        return;
      }

      // Repaint the card (home) with the selected amount's tier color.
      (card ?? form).style.setProperty("--tier-color", tierColorFor(net));
      if (donateLabel) donateLabel.textContent = `Donar ${formatCurrency(net)}`;

      if (coverFeesCheckbox?.checked) {
        const gross = grossUpFees(net);
        const fee = (gross - net).toFixed(2);
        if (feeSpan) feeSpan.textContent = ` (+${formatCurrency(Number(fee))} MXN)`;
        if (totalP) { totalP.textContent = `Total a pagar: ${formatCurrency(gross)} MXN (incluye la comisión)`; totalP.hidden = false; }
      } else {
        if (feeSpan) feeSpan.textContent = "";
        if (totalP) { totalP.textContent = `Total a pagar: ${formatCurrency(net)} MXN`; totalP.hidden = false; }
      }
    }

    // Amount buttons → fill input + update preview
    const amountButtons = form.querySelectorAll("button[data-amount]");
    amountButtons.forEach((btn) => {
      btn.setAttribute("aria-pressed", "false");
      btn.addEventListener("click", () => {
        if (!amountInput) return;
        amountButtons.forEach((other) =>
          other.setAttribute("aria-pressed", String(other === btn)),
        );
        amountInput.value = btn.dataset.amount ?? "";
        amountInput.focus();
        updateFeePreview();
      });
    });

    amountInput?.addEventListener("input", () => {
      amountButtons.forEach((btn) => btn.setAttribute("aria-pressed", "false"));
      updateFeePreview();
    });

    // Preset radios (home card): repaint tier color and totals on change.
    form
      .querySelectorAll("input[type='radio'][name='amount']")
      .forEach((radio) => radio.addEventListener("change", updateFeePreview));

    coverFeesCheckbox?.addEventListener("change", updateFeePreview);

    // Paint the initial tier color/total (home card preselects $50).
    updateFeePreview();



    // Submit via fetch
    form.addEventListener("submit", async (e) => {
      e.preventDefault();

      if (errorP) { errorP.hidden = true; errorP.textContent = ""; }

      const net = getNetAmount();

      if (!net || net < MIN_DONATION_AMOUNT_MXN) {
        if (errorP) { errorP.textContent = "Elige un monto de al menos $10 MXN."; errorP.hidden = false; }
        (amountInput ?? form.querySelector("input[type='radio'][name='amount']"))?.focus();
        return;
      }

      const coverFees = coverFeesCheckbox?.checked ?? false;

      if (submitButton) submitButton.disabled = true;
      if (donateLabel) donateLabel.textContent = "Redirigiendo a Stripe…";

      try {
        const res = await fetch("/api/donations/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ goalId, amount: net, coverFees }),
        });

        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error((data).error ?? `Error ${res.status}`);
        }

        const { url } = await res.json();
        window.location.href = url;
      } catch (err) {
        if (submitButton) submitButton.disabled = false;
        updateFeePreview();
        if (errorP) {
          errorP.textContent = err instanceof Error ? err.message : "Ocurrio un error. Intenta de nuevo.";
          errorP.hidden = false;
        }
      }
    });
  });
}

document.addEventListener("astro:page-load", initAmountForms);
