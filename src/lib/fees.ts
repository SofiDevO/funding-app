// ============================================
// Stripe fees (Mexico account charging in USD)
// ============================================
// Stripe Mexico charges, per successful card payment:
//   3.6%  base (domestic cards)
// + 0.5%  international cards
// + 2%    mandatory currency conversion (USD charge -> MXN settlement)
// + 16%   IVA on the Stripe fee
//
// The worst case (international card) is ~7.08% + MXN 3.00. We gross up with
// that worst case so the creator always receives the intended net; a domestic
// card simply yields a few extra cents instead of a shortfall.
//
// `STRIPE_FEE_FIXED` is MXN 3.00 + IVA converted to USD at ~17-20 MXN/USD,
// rounded up. Update both constants (and the mirror in
// `src/components/goals/utils/amount.js`) if the account country, settlement
// currency or Stripe pricing changes.
export const STRIPE_FEE_RATE = 0.0708; // 7.08% (3.6 + 0.5 + 2, plus IVA)
export const STRIPE_FEE_FIXED = 0.2; // MXN 3.00 + IVA, rounded up in USD

/**
 * Calculates the gross amount the donor must pay so the creator receives
 * exactly `net` after Stripe fees.
 * Formula: ceil(((net + fixed) / (1 - rate)) * 100) / 100
 */
export function grossUpFees(net: number): number {
  return Math.ceil(((net + STRIPE_FEE_FIXED) / (1 - STRIPE_FEE_RATE)) * 100) / 100;
}

/**
 * Returns only the fee portion for a given net amount.
 */
export function calcFee(net: number): number {
  return grossUpFees(net) - net;
}
