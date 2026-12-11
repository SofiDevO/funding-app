import type { MessageTrigger } from "@/domain/entities/message-trigger";

/** Storage contract for one-use message entitlements granted by completed payments. */
export interface MessageTriggerRepository {
  grantForDonation(donationId: string, donorId: string | null): Promise<void>;
  grantForTipOrder(tipOrderId: string, donorId: string | null): Promise<void>;
  findByIdForDonor(id: string, donorId: string | null): Promise<MessageTrigger | null>;
  findByPaymentForDonor(
    paymentId: string,
    sourceType: "goal" | "tip",
    donorId: string | null,
  ): Promise<MessageTrigger | null>;
  listForDonor(donorId: string): Promise<MessageTrigger[]>;
  saveDraft(id: string, donorId: string, message: string): Promise<boolean>;
  publishToWall(id: string, donorId: string | null, message: string): Promise<boolean>;
  queueForStream(id: string, donorId: string | null, message: string): Promise<boolean>;
  /** Marks a queued trigger as delivered after the overlay acknowledges it. */
  markSent(id: string): Promise<boolean>;
}
