export interface Donation{
    id:string;
    goalId:string;
    donorId:string | null;
    userName:string;
    userEmail:string;
    amount:number;
    /** Net MXN credited to the goal (intended amount when fees are covered). */
    credited:number;
    message:string | null;
    paymentMethod: string;
    paymentId:string | null;
    status: "pending" |"completed" | "failed";
    createdAt:string;
};
export interface DonationCreate{
    goalId:string;
    donorId:string | null;
    userName:string;
    userEmail:string;
    amount:number;
};
