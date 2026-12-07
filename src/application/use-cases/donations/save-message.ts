import type { DonationRepository } from "@/domain/interfaces/donation.repository";

export type SaveMessageResult =
  | { ok: true }
  | { ok: false; reason: "not_found" | "already_sent" };

export class SaveDonationMessage {
    constructor(private readonly donations: DonationRepository) { }

    async execute(data: { sessionId: string; message: string }): Promise<SaveMessageResult> {
        const donation = await this.donations.findByPaymentID(data.sessionId);

        // Only a completed donation can receive a message. The session id is
        // the bearer token: it is unguessable and only the donor who paid
        // receives it in the redirect URL.
        if (!donation || donation.status !== "completed") {
            return { ok: false, reason: "not_found" };
        }

        // One message per donation: the form is hidden on revisit, and this
        // check gives a clear error if the API is called again.
        if (donation.message) {
            return { ok: false, reason: "already_sent" };
        }

        // The repository enforces the same rule atomically, so two concurrent
        // requests cannot both store a message.
        const saved = await this.donations.saveMessage(donation.id, data.message);
        return saved ? { ok: true } : { ok: false, reason: "already_sent" };
    }
}
