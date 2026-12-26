import {createHmac} from "node:crypto";
export function isYumorilnikTicketReference(value:string):boolean {
 return /^(?:YMR-[A-Z0-9-]{5,80}|NY27-[A-Z]{2}[0-9]{2}|Y-[0-9]{5})$/.test(value);
}
export function isCompactTicketReference(value:string):boolean {
 return /^(?:NY27-[A-Z]{2}[0-9]{2}|Y-[0-9]{5})$/.test(value);
}
/** Keyed digests keep raw references and contact emails out of rate-limit storage. */
export function ticketAttemptKeys(secret:string,eventId:string,reference:string,email:string){
 const digest=(kind:string,value:string)=>createHmac("sha256",secret)
  .update(JSON.stringify(["yumorilnik-cross-site-attempt-v1",eventId,kind,value])).digest("hex");
 return {p_email_key:digest("email",email),p_reference_key:digest("reference",reference)};
}
type Paid={state?:string|null;stripe_session_id?:string|null;stripe_payment_intent_id?:string|null}|null;
type Gift={revoked_at?:string|null}|null;
type Guest={category?:string|null;is_child_with_adult_seat?:boolean|null;email?:string|null};
export function ticketEligibility(bookingStatus:string,paid:Paid,gift:Gift,guests:Guest[],contact:string):boolean {
 if(bookingStatus!=="confirmed")return false;
 const paidLive=paid?.state==="paid"&&paid.stripe_session_id?.startsWith("cs_live_")&&paid.stripe_payment_intent_id?.startsWith("pi_");
 const validGift=!!gift&&!gift.revoked_at;
 const matchingAdult=guests.some(g=>g.category==="adult"&&!g.is_child_with_adult_seat&&typeof g.email==="string"&&g.email.trim().toLowerCase()===contact);
 return (!!paidLive||validGift)&&matchingAdult;
}
