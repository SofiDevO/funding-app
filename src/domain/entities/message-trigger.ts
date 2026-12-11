export type MessageTriggerStatus = "available" | "queued" | "wall_only" | "sent";

export interface MessageTrigger {
  id: string;
  sourceType: "goal" | "tip";
  sourceId: string;
  /** Owning account id; null for anonymous (guest) payments. */
  donorId: string | null;
  donorName: string;
  sourceTitle: string;
  sourceImage: string | null;
  /** MXN amount credited by this contribution: `credited` for goals, `total` for tips. */
  amount: number;
  /** Tip units; `null` for goal donations. */
  quantity: number | null;
  message: string | null;
  status: MessageTriggerStatus;
  createdAt: string;
  usedAt: string | null;
}
