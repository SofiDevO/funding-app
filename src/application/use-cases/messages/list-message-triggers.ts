import type { MessageTrigger } from "@/domain/entities/message-trigger";
import type { MessageTriggerRepository } from "@/domain/interfaces/message-trigger.repository";

/** Returns the donor's one-use message entitlements without knowing D1. */
export class ListMessageTriggers {
  constructor(private readonly triggers: MessageTriggerRepository) {}

  execute(donorId: string): Promise<MessageTrigger[]> {
    return this.triggers.listForDonor(donorId);
  }
}
