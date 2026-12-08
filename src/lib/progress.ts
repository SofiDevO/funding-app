export function calculatePercentage(
  currentAmount: number,
  targetAmount: number,
): number {
  if (
    !Number.isFinite(currentAmount) ||
    !Number.isFinite(targetAmount) ||
    targetAmount <= 0
  ) {
    return 0;
  }
  const percentage = (currentAmount / targetAmount) * 100;
  return Math.min(100, Math.max(0, percentage));
}

/** Keep any positive low percentage visible without changing the real percentage. */
export function getBarPercentage(percentage: number): number {
  if (!Number.isFinite(percentage) || percentage <= 0) return 0;
  return Math.min(100, Math.max(5, percentage));
}

export function formatPercentage(percentage: number): string {
  return `${percentage.toFixed(2)}%`;
}
