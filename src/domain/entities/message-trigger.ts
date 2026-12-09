export type MessageTriggerStatus = "available" | "queued" | "wall_only" | "sent";

export interface MessageTrigger {
  id: string;
  sourceType: "goal" | "tip";
  sourceId: string;
  donorId: string;
  sourceTitle: string;
  sourceImage: string | null;
  message: string | null;
  status: MessageTriggerStatus;
  createdAt: string;
  usedAt: string | null;
}
