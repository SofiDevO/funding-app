export type MessageTriggerStatus = "available" | "queued" | "wall_only" | "sent";

export interface MessageTrigger {
  id: string;
  sourceType: "goal" | "tip";
  sourceId: string;
  donorId: string;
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
