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

function initAmountForms() {
  document.querySelectorAll("[data-donation-form]").forEach((form) => {
    if (form.dataset.amountInit) return;
    form.dataset.amountInit = "true";

    const amountInput = form.querySelector("input[name='amount']");
    const coverFeesCheckbox = form.querySelector("[data-cover-fees]");
    const feeSpan = form.querySelector("[data-fee]");
    const totalP = form.querySelector("[data-total]");
    const errorP = form.querySelector("[data-form-error]");
    const goalId = form.dataset.goalId ?? "";

    function updateFeePreview() {
      if (errorP && !errorP.hidden) {
        errorP.hidden = true;
        errorP.textContent = "";
      }

      const net = parseFloat(amountInput?.value ?? "0");
      if (!net || net < MIN_DONATION_AMOUNT_MXN) {
        if (feeSpan) feeSpan.textContent = "";
        if (totalP) { totalP.textContent = ""; totalP.hidden = true; }
        return;
      }

      if (coverFeesCheckbox?.checked) {
        const gross = grossUpFees(net);
        const fee = (gross - net).toFixed(2);
        if (feeSpan) feeSpan.textContent = ` (+${formatCurrency(Number(fee))} MXN)`;
        if (totalP) { totalP.textContent = `Total cobrado: ${formatCurrency(gross)} MXN`; totalP.hidden = false; }
      } else {
        if (feeSpan) feeSpan.textContent = "";
        if (totalP) { totalP.hidden = true; totalP.textContent = ""; }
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
    coverFeesCheckbox?.addEventListener("change", updateFeePreview);



    // Submit via fetch
    form.addEventListener("submit", async (e) => {
      e.preventDefault();

      if (errorP) { errorP.hidden = true; errorP.textContent = ""; }

      const net = parseFloat(amountInput?.value ?? "0");

      if (!net || net < MIN_DONATION_AMOUNT_MXN) {
        if (errorP) { errorP.textContent = "Ingresa un monto de al menos $10 MXN."; errorP.hidden = false; }
        amountInput?.focus();
        return;
      }

      const coverFees = coverFeesCheckbox?.checked ?? false;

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
        if (errorP) {
          errorP.textContent = err instanceof Error ? err.message : "Ocurrio un error. Intenta de nuevo.";
          errorP.hidden = false;
        }
      }
    });
  });
}

document.addEventListener("astro:page-load", initAmountForms);
