export interface PaymentProvider{

    createCheckout(params:{
        goalId:string,
        amount:number,
        intendedAmount:number,
        coverFees:boolean,
        userName:string,
        userEmail:string,
        origin:string
    }):Promise<{sessionId:string, url:string}>

    // Verify Webhook authenticity

    verifyWebhook(body:string, signature:string):Promise<{
        goalId:string,
        userName:string,
        userEmail:string,
        amount:number,
        intendedAmount:number | null,
        paymentId:string,
    }| null >
};