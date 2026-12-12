import type { GoalRewards, RewardTierKey } from "@/domain/entities/goal";

/**
 * Shared reward tiers and wall colors.
 *
 * One source of truth for every surface that paints an amount by tier:
 * the recognition wall, the goal detail page and the thank-you page.
 * Thresholds are cumulative unlocks (>=), so a bigger donation keeps the
 * benefits of every lower tier.
 */
export interface RewardTier {
  key: RewardTierKey;
  minAmount: number;
  color: string;
  label: string;
}

export const REWARD_TIERS: readonly RewardTier[] = [
  { key: "standard", minAmount: 10, color: "#00c950", label: "Desde $10 MXN" },
  { key: "friend", minAmount: 20, color: "#a3e635", label: "Desde $20 MXN" },
  { key: "supporter", minAmount: 50, color: "#ffb900", label: "Desde $50 MXN" },
  { key: "patron", minAmount: 100, color: "#ff8904", label: "Desde $100 MXN" },
  { key: "legend", minAmount: 200, color: "#ff6467", label: "Desde $200 MXN" },
];

/** Wall color for any amount, following the same tier thresholds. */
export function getTierColor(amount: number): string {
  if (amount >= 200) return "#ff6467";
  if (amount >= 100) return "#ff8904";
  if (amount >= 50) return "#ffb900";
  if (amount >= 20) return "#a3e635";
  if (amount >= 10) return "#00c950";
  return "#ffffff";
}

/** Tiers unlocked by a credited amount, in ascending order. */
export function unlockedRewardTiers(amount: number): RewardTier[] {
  return REWARD_TIERS.filter((tier) => amount >= tier.minAmount);
}

export function emptyGoalRewards(): GoalRewards {
  return { standard: [], friend: [], supporter: [], patron: [], legend: [] };
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/**
 * Parses the `goals.rewards` JSON column. Legacy rows store a plain
 * `string[]`, which reads as the standard tier so existing goals keep
 * showing their rewards without a data migration.
 */
export function parseGoalRewards(value: string | null | unknown): GoalRewards {
  if (!value) return emptyGoalRewards();

  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      return emptyGoalRewards();
    }
  }

  if (Array.isArray(parsed)) {
    return { ...emptyGoalRewards(), standard: stringList(parsed) };
  }

  if (typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    return {
      standard: stringList(record.standard),
      friend: stringList(record.friend),
      supporter: stringList(record.supporter),
      patron: stringList(record.patron),
      legend: stringList(record.legend),
    };
  }

  return emptyGoalRewards();
}

export function goalRewardsHasAny(rewards: GoalRewards): boolean {
  return REWARD_TIERS.some((tier) => rewards[tier.key].length > 0);
}
