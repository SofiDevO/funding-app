import type { DonationRepository } from "@/domain/interfaces/donation.repository";

export class SaveDonationMesaage{
    constructor(private readonly donations:DonationRepository){};


    async execute(data:{orderId:string;email:string; message:string}): Promise<boolean>{
        const donation = await this.donations.findByPaymentID(data.orderId);

        if(!donation || donation?.userEmail !== data.email)return false;
        await this.donations.saveMessage(donation.id, data.message);
        return true;
    }
}