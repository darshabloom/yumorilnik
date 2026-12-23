"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {NEW_YEARS_2026_EVENT_ID,childcarePriceCents} from "@/lib/newYearsBooking";
import {supabase} from "@/lib/supabaseClient";
import {buildBookingSubmission} from "@/lib/bookingSubmission";
import type {DemoBookingDraft} from "@/lib/localDemoBookings";
import Link from "next/link";
import {useSiteLanguage} from "@/lib/useSiteLanguage";
import type {PriceZone} from "@/lib/priceZones";
import CustomerVenueMap,{type PublicTable,type PublicStage} from "@/components/CustomerVenueMap";
import type {VenueFeature} from "@/components/VenueLines";
import {partyCounts,canStartBooking,guestValidationProblems,reservedAdultSeats,bookingTotalCents,classifyTicket,changeNamedSeat,selectedTableCapacity,bookingReadyForReview,tablePlacePriceCents,admissionTotalForEventCents} from "@/lib/bookingRules";

export type BookingTicket = {
 id:string; name:string; description:string|null; price_cents:number;
 currency:string; quantity_total:number|null; quantity_sold:number|null;show_remaining?:boolean;
};
export type BookingEvent = { id?:string;slug:string;title:string;title_en?:string|null;image_url:string|null;booking_image_url?:string|null;booking_image_fit?:string|null;booking_image_position_x?:number|null;booking_image_position_y?:number|null;banner_fit?:string|null;seating_mode?:string|null;table_booking_mode?:string|null;adult_seat_required?:boolean;pricing_model?:string;child_unseated_price_cents?:number; require_individual_guest_details?:boolean };
export default function BookingExperience({event,tickets,venue:initialVenue,privateLiveTest=false}:{event:BookingEvent;tickets:BookingTicket[];venue?:{zones:PriceZone[];tables:PublicTable[];features:VenueFeature[];stage:PublicStage|null};privateLiveTest?:boolean}) {
 const [venue,setVenue]=useState(initialVenue);
 const [performerInput,setPerformerInput]=useState("");
 const [performerCode,setPerformerCode]=useState("");
 const [performerError,setPerformerError]=useState("");
 const [performerBusy,setPerformerBusy]=useState(false);
 const [performerUnlocked,setPerformerUnlocked]=useState<string[]>([]);
 const adminFree=performerCode==="ADMINFREE"&&event.id===NEW_YEARS_2026_EVENT_ID;
 async function organiserHeaders(){
  const {data:{session}}=await supabase.auth.getSession();
  if(!session)throw Error(en?"Sign in as an organiser first.":"Сначала войдите как организатор.");
  return {Authorization:"Bearer "+session.access_token};
 }
 async function unlockPerformerTables(){
  setPerformerBusy(true);setPerformerError("");
  try{
   if(performerInput.trim().toUpperCase()==="ADMINFREE"){
    const response=await fetch("/api/admin/complimentary",{headers:await organiserHeaders(),cache:"no-store"});
    const result=await response.json();
    if(!response.ok||!result.valid)throw Error(result.error||"Access denied");
    setVenue(old=>old?{...old,tables:result.tables}:old);
    setPerformerCode("ADMINFREE");
    setPromoCode("");setPromoInput("");setPromoResult(null);setPromoFeedback("");
    setBookingConsent(false);
    requestId.current=null;
    return;
   }
   const response=await fetch("/api/performer-access",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code:performerInput})});
   const result=await response.json();
   if(!response.ok||result.valid!==true)throw Error(result.error||"Access denied");
   setVenue(old=>old?{...old,tables:[...old.tables.filter(t=>!result.tables.some((u:PublicTable)=>u.id===t.id)),...result.tables]}:old);
   if(performerInput.trim().toUpperCase()==="FRIENDNY27"){setPromoInput("FRIENDNY27");setPromoCode("");setPromoResult(null);setPromoFeedback("");}
   setPerformerCode(performerInput.trim().toUpperCase());setPerformerUnlocked(result.tables.map((t:PublicTable)=>t.id));
  }catch(err){setPerformerError(err instanceof Error?err.message:"Access unavailable")}
  finally{setPerformerBusy(false)}
 }
 const igrisha=event.slug.toLowerCase().includes("igrisha");
 const skipAccountStep=false;
 const [quantities,setQuantities]=useState<Record<string,number>>({});
 const [mapSelections,setMapSelections]=useState<string[]>([]);
 const [step,setStep]=useState<"tickets"|"seats"|"access"|"guests"|"review">("tickets");
 const [guestInfo,setGuestInfo]=useState<Record<string,{name:string;email:string;phone:string}>>({});
 const [guestErrors,setGuestErrors]=useState(false);
 const [authReady,setAuthReady]=useState(false);
 const [signedIn,setSignedIn]=useState(false);
 const [childParents,setChildParents]=useState<Record<string,string>>({});
 const [adultSeatChildren,setAdultSeatChildren]=useState<Record<string,boolean>>({});
 const [childcareHours,setChildcareHours]=useState<Record<string,string>>({});
 const [childAges,setChildAges]=useState<Record<string,string>>({});
 const [accessChoice,setAccessChoice]=useState<"choose"|"guest"|"google"|"email">("choose");
 const [emailAuth,setEmailAuth]=useState({email:"",password:""});
 const [emailAuthMode,setEmailAuthMode]=useState<"signin"|"signup">("signin");
 const [accessBusy,setAccessBusy]=useState(false);
 const [accessError,setAccessError]=useState("");
 const [seatAssignments,setSeatAssignments]=useState<Record<string,string>>({});
 const [activeSeatGuest,setActiveSeatGuest]=useState<string>("0");
 const [seatFeedback,setSeatFeedback]=useState("");
 const [unavailableSeats,setUnavailableSeats]=useState<string[]>([]);
 const [availabilityError,setAvailabilityError]=useState(false);
 useEffect(()=>{
  if(!event.id||event.seating_mode==="general_admission")return;
  let active=true;
  const refresh=async()=>{try{const response=await fetch("/api/booking/seat-availability?eventId="+encodeURIComponent(event.id!),{cache:"no-store"});if(!response.ok)throw Error("Unavailable");const body=await response.json();if(active){setUnavailableSeats(body.unavailable??[]);setAvailabilityError(false)}}catch{if(active)setAvailabilityError(true)}};
  void refresh();const timer=setInterval(()=>void refresh(),12000);
  return()=>{active=false;clearInterval(timer)};
 },[event.id,event.seating_mode]);
 const [savingBooking,setSavingBooking]=useState(false);
 const [bookingConsent,setBookingConsent]=useState(false);
 const [promoCode,setPromoCode]=useState("");
 const [promoInput,setPromoInput]=useState("");
 const [promoResult,setPromoResult]=useState<{code:string;discount_cents:number;seat_keys:string}|null>(null);
 const [promoFeedback,setPromoFeedback]=useState("");
 const [promoFeedbackError,setPromoFeedbackError]=useState(false);
 const [promoBusy,setPromoBusy]=useState(false);
 const [discountQuote,setDiscountQuote]=useState<{discount_cents:number;discount_type:string|null;seat_keys:string}|null>(null);
 const [discountQuoteLoading,setDiscountQuoteLoading]=useState(false);
 const [discountQuoteError,setDiscountQuoteError]=useState(false);
 const [discountQuoteRefresh,setDiscountQuoteRefresh]=useState(0);
 const [sandboxAccessCode,setSandboxAccessCode]=useState("");
 const [liveTestAccessCode,setLiveTestAccessCode]=useState("");
 const [savedStatus,setSavedStatus]=useState<"requested"|"confirmed"|null>(null);
 const [savedEmailStatus,setSavedEmailStatus]=useState<string|null>(null);
 const [marketingOptIn,setMarketingOptIn]=useState(false);
 const [marketingAdultIndex,setMarketingAdultIndex]=useState(0);
 const [marketingResult,setMarketingResult]=useState<"none"|"subscribed"|"not_subscribed"|"failed">("none");
 const [marketingBusy,setMarketingBusy]=useState(false);
 const [bookingError,setBookingError]=useState("");
 const [savedReference,setSavedReference]=useState<string|null>(null);
 const requestId=useRef<string|null>(null);
 const realBookingsEnabled=process.env.NEXT_PUBLIC_REAL_BOOKINGS_ENABLED==="true";
 const privatePaymentTest=privateLiveTest&&!realBookingsEnabled;
 const stripeSandboxEnabled=process.env.NEXT_PUBLIC_STRIPE_TEST_CHECKOUT_ENABLED==="true"&&
   event.id===NEW_YEARS_2026_EVENT_ID;
 const localTestMode=process.env.NODE_ENV==="development"&&!realBookingsEnabled&&!stripeSandboxEnabled;
 const requestsEnabled=localTestMode||realBookingsEnabled||stripeSandboxEnabled||privatePaymentTest;
 const language=useSiteLanguage();
 const [restored,setRestored]=useState(false);
 useEffect(()=>{try{const d=JSON.parse(sessionStorage.getItem(`yumorilnik_draft_${event.slug}`)||"null");if(d){setQuantities(d.quantities??{});setMapSelections(d.mapSelections??[]);setSeatAssignments(d.seatAssignments??{});setPromoCode(d.promoCode??"");setPromoInput(d.promoCode??"");setStep(["tickets","seats","access","guests"].includes(d.step)?d.step:"tickets");}}catch{}setRestored(true)},[event.slug]);
 useEffect(()=>{if(restored)sessionStorage.setItem(`yumorilnik_draft_${event.slug}`,JSON.stringify({quantities,mapSelections,seatAssignments,promoCode,step}));},[restored,event.slug,quantities,mapSelections,seatAssignments,promoCode,step]);
 const en=language==="en";
 const nyeChildcare=event.id===NEW_YEARS_2026_EVENT_ID;
 useEffect(()=>{
  let active=true;
  void supabase.auth.getUser().then(({data})=>{if(!active)return;const u=data.user;setSignedIn(!!u);if(u){setAccessChoice(u.app_metadata?.provider==="email"?"email":"google");setGuestInfo(old=>({...old,"0":{name:old["0"]?.name||String(u.user_metadata?.full_name||u.user_metadata?.name||u.email?.split("@")[0]||""),email:u.email||"",phone:old["0"]?.phone||String(u.phone||u.user_metadata?.phone||"")}}));}setAuthReady(true);}).catch(()=>{if(active)setAuthReady(true)});
  return()=>{active=false};
 },[]);
 async function chooseEmail(){setAccessBusy(true);setAccessError("");try{const r=emailAuthMode==="signin"?await supabase.auth.signInWithPassword(emailAuth):await supabase.auth.signUp(emailAuth);if(r.error)throw r.error;if(!r.data.session){setAccessError(en?"Confirm your email, then sign in.":"Подтвердите email, затем войдите.");return;}setAccessChoice("email");setSignedIn(true);setGuestInfo(old=>({...old,"0":{name:old["0"]?.name||emailAuth.email.split("@")[0],email:emailAuth.email,phone:old["0"]?.phone||""}}));setStep(igrisha?"review":"guests");}catch(e){setAccessError(e instanceof Error?e.message:String(e))}finally{setAccessBusy(false)}}
 async function chooseGoogle(){
  setAccessBusy(true);setAccessError("");
  const {error}=await supabase.auth.signInWithOAuth({provider:"google",
   options:{redirectTo:`${window.location.origin}${window.location.pathname}`}});
  if(error){setAccessError(error.message);setAccessBusy(false);}
 }
 useEffect(()=>{if(step==="access"&&accessChoice!=="choose")setStep(igrisha?"review":"guests");},[step,accessChoice,skipAccountStep]);
 const tableBooking=event.seating_mode==="tables"&&event.table_booking_mode==="whole_table";
 const seatedPricing=event.seating_mode!=="general_admission";
 const seatingMode=tableBooking?"whole_table":"individual_seats";
 function toggleMapSelection(key:string){
   if(unavailableSeats.includes(key)||unavailableSeats.includes(key.split(":")[0])){setSeatFeedback(en?"This seat is already reserved. Choose another.":"Это место уже забронировано. Выберите другое.");return;}
   setSeatFeedback("");
   if(tableBooking){setMapSelections(old=>old.includes(key)?old.filter(item=>item!==key):[...old,key]);return;}
   const first=0;
   const limit=adultTicketCount;
   const result=changeNamedSeat(seatAssignments,key,Number(activeSeatGuest),adultTicketCount,childTicketCount,"seats");
   if(result.outcome==="occupied"){
     setSeatFeedback(en?"This seat belongs to another guest. Select their name to change it.":"Это место уже закреплено за другим гостем. Выберите его имя, чтобы изменить место.");
     return;
   }
   if(result.outcome==="invalid")return;
   setSeatAssignments(result.assignments);
   setMapSelections(Object.keys(result.assignments));
   if(result.outcome==="assigned"){
     const taken=new Set(Object.values(result.assignments));
     const nextGuest=Array.from({length:limit-first},(_,i)=>String(first+i)).find(id=>!taken.has(id));
     if(nextGuest)setActiveSeatGuest(nextGuest);
   }
 }
 const count=tickets.reduce((total,t)=>total+(quantities[t.id]??0),0);
 const party=partyCounts(tickets.map(t=>({name:t.name,quantity:quantities[t.id]??0})));
 const adultTicketCount=party.adults;
 const childTicketCount=party.children;
 const eligibleMarketingAdults=Array.from({length:adultTicketCount},(_,i)=>i).filter(i=>!adultSeatChildren[String(i)]);
 const marketingRecipientIndex=eligibleMarketingAdults.includes(marketingAdultIndex)?marketingAdultIndex:(eligibleMarketingAdults[0]??-1);
 const baseAdmissionTotal=admissionTotalForEventCents(event.seating_mode,tickets.map(t=>({name:t.name,price_cents:t.price_cents,quantity:quantities[t.id]??0})));
 const childBaseAdmission=tickets.filter(t=>classifyTicket(t.name)==="child").reduce((sum,t)=>sum+t.price_cents*(quantities[t.id]??0),0);
 const childHoursTotal=Array.from({length:childTicketCount},(_,i)=>childcarePriceCents(childcareHours[String(adultTicketCount+i)]==="6"?"6":"3")).reduce((sum,p)=>sum+p,0);
 const admissionTotal=baseAdmissionTotal===null?null:nyeChildcare?baseAdmissionTotal-childBaseAdmission+childHoursTotal:baseAdmissionTotal;
 const ticketTotal=admissionTotal??0;
 const seatsStillNeeded=!tableBooking&&seatedPricing?Math.max(0,adultTicketCount-reservedAdultSeats(adultTicketCount,seatAssignments)):0;
 const selectedSeatPrice=(key:string)=>{const table=venue?.tables.find(t=>t.id===key.split(":")[0]);return tablePlacePriceCents(table);};
 const seatTotal=!tableBooking?mapSelections.reduce((sum,key)=>sum+(selectedSeatPrice(key)??0),0):0;

 const seatOverage=!tableBooking&&event.seating_mode!=="general_admission"&&mapSelections.length>adultTicketCount;
 const leadOnly=event.require_individual_guest_details===false&&event.seating_mode==="general_admission"&&childTicketCount===0;
 const leadGuest=guestInfo["0"]??{name:"",email:"",phone:""};
 const guestProblems=leadOnly?[
  ...(!leadGuest.name.trim()?[{guestIndex:0,field:"name" as const}]:[]),
  ...(!leadGuest.email.trim().includes("@")||!leadGuest.email.trim().split("@")[1]?.includes(".")?[{guestIndex:0,field:"email" as const}]:[]),
  ...(!leadGuest.phone.trim()?[{guestIndex:0,field:"phone" as const}]:[])
 ]:guestValidationProblems(adultTicketCount,childTicketCount,guestInfo,childParents,
  {adultSeatChildren,childcareHours,childAges,requireChildcareHours:nyeChildcare});
 const guestDetailsComplete=guestProblems.length===0;
 const selectedPrices=mapSelections.map(key=>tableBooking?venue?.tables.find(t=>t.id===key)?.table_price_cents??null:selectedSeatPrice(key));
 const ticketPricesInvalid=admissionTotal===null||
   (stripeSandboxEnabled&&(!Number.isSafeInteger(admissionTotal)||admissionTotal<0));
 const calculatedTotal=ticketPricesInvalid?null:bookingTotalCents(ticketTotal,selectedPrices);
 const pricingIncomplete=calculatedTotal===null;
 const tableCapacity=tableBooking?selectedTableCapacity(mapSelections,venue?.tables??[]):0;
 const tableHasAdultCapacity=!tableBooking||tableCapacity>=adultTicketCount;
 const canReview=bookingReadyForReview({ticketCount:count,guestDetailsComplete,totalCents:calculatedTotal,generalAdmission:event.seating_mode==="general_admission",wholeTable:tableBooking,selectedCount:mapSelections.length,tableCapacity,adultCount:adultTicketCount,assignedAdultSeats:reservedAdultSeats(adultTicketCount,seatAssignments),adultSeatsRequired:seatedPricing,seatOverage});
 const selections=mapSelections.map(key=>{
  const table=venue?.tables.find(t=>t.id===(tableBooking?key:key.split(":")[0]));
  return {key,label:table?.label??(en?"Table":"Стол"),seat:tableBooking?null:key.split(":")[1],cost:tableBooking?table?.table_price_cents:selectedSeatPrice(key)};
 });
 const tablesWithoutPrices=Array.from(new Set(selections.filter(item=>item.cost===null||item.cost===undefined).map(item=>item.label)));
 const tableTotal=tableBooking?mapSelections.reduce((sum,key)=>sum+(venue?.tables.find(t=>t.id===key)?.table_price_cents??0),0):0;
 const quoteKeys=mapSelections.join("|");
 const promoApplied=!!promoResult&&promoResult.code===promoCode.trim()&&promoResult.seat_keys===quoteKeys;
 const promoDiscountCents=adminFree?(calculatedTotal??0):promoApplied?promoResult!.discount_cents:0;
 async function applyPromo(){
  const code=promoInput.trim().toUpperCase();setPromoBusy(true);setPromoFeedback("");setPromoFeedbackError(false);
  try{const response=await fetch("/api/discounts/promo",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code,event_id:event.id,seat_keys:mapSelections})});const result=await response.json();
   if(!response.ok||!result.valid)throw Error(result.error||"Promo code unavailable.");
   setPromoCode(result.code);setPromoInput(result.code);setPromoResult({code:result.code,discount_cents:result.discount_cents,seat_keys:result.seat_keys});
   setPromoFeedback(en?"✓ Promo code applied. Final discount is checked at checkout.":"✓ Промокод применён. Скидка повторно проверяется при оплате.");
  }catch(error){setPromoFeedbackError(true);setPromoFeedback(error instanceof Error?error.message:"Code could not be validated.");}
  finally{setPromoBusy(false)}
 }
 useEffect(()=>{
  if(adminFree||event.id!==NEW_YEARS_2026_EVENT_ID||event.seating_mode==="general_admission"||tableBooking||mapSelections.length===0||promoCode.trim()){
   setDiscountQuote(null);setDiscountQuoteLoading(false);setDiscountQuoteError(false);return;
  }
  const controller=new AbortController();
  setDiscountQuote(null);setDiscountQuoteLoading(true);setDiscountQuoteError(false);
  void fetch("/api/discounts/quote",{
   method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify({seat_keys:mapSelections}),signal:controller.signal
  }).then(async response=>{
   if(!response.ok)throw Error("Quote unavailable");
   return response.json() as Promise<{discount_cents:number;discount_type:string|null}>;
  }).then(quote=>{
   if(!controller.signal.aborted&&Number.isSafeInteger(quote.discount_cents)&&quote.discount_cents>=0)
    setDiscountQuote({...quote,seat_keys:quoteKeys});
  }).catch(()=>{if(!controller.signal.aborted){setDiscountQuote(null);setDiscountQuoteError(true)}})
    .finally(()=>{if(!controller.signal.aborted)setDiscountQuoteLoading(false)});
  return ()=>controller.abort();
 // Map selections are represented by the stable join key for this request.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[event.id,event.seating_mode,tableBooking,quoteKeys,promoCode,discountQuoteRefresh,adminFree]);
 const automaticDiscountCents=!adminFree&&!promoCode.trim()&&!discountQuoteLoading&&discountQuote?.seat_keys===quoteKeys?discountQuote.discount_cents:0;
 const displayedPayableCents=Math.max(0,(calculatedTotal??0)-automaticDiscountCents-promoDiscountCents);
 const total=calculatedTotal;
 const currency=tickets[0]?.currency?.toUpperCase()||"NZD";
 const format=useMemo(()=>new Intl.NumberFormat("en-NZ",{style:"currency",currency}),[currency]);
 const linePrice=(cents:number)=>format.format(adminFree?0:cents/100);
 const max=10;
 const needsSeats=event.seating_mode!=="general_admission";
 const canContinueTickets=canStartBooking(party)&&!ticketPricesInvalid;
 const adultSeats=reservedAdultSeats(adultTicketCount,seatAssignments);
 function adjust(ticket:BookingTicket,delta:number){
   const available=ticket.quantity_total==null?max:Math.max(0,ticket.quantity_total-(ticket.quantity_sold??0));
   const next=Math.max(0,Math.min(max,available,(quantities[ticket.id]??0)+delta));
   if(next===(quantities[ticket.id]??0))return;
   // Indexed guests and seats must not silently transfer when the party changes.
   setQuantities(prev=>({...prev,[ticket.id]:next}));
   setGuestInfo({});
   setChildParents({});
   setAdultSeatChildren({});
   setChildcareHours({});
   setChildAges({});
   setGuestErrors(false);
   setMapSelections([]);
   setSeatAssignments({});
    setSeatFeedback("");
   setActiveSeatGuest("0");
 }
 const guestErrorLabel=(problem:{guestIndex:number;field:"name"|"email"|"phone"|"parent"|"duration"|"age"})=>{
  const isChild=problem.guestIndex>=adultTicketCount||adultSeatChildren[String(problem.guestIndex)]===true;
  const index=problem.guestIndex;
  const person=isChild?`${en?"Child":"Ребёнок"} ${index>=adultTicketCount?index-adultTicketCount+1:index+1}`:`${en?"Adult":"Взрослый"} ${index+1}`;
  const enteredName=guestInfo[String(index)]?.name.trim();
  const who=enteredName?`${person} (${enteredName})`:person;
  const message={
   name:en?"please enter a full name.":"укажите имя и фамилию.",
   email:en?"please enter a valid email address (e.g. name@example.com).":"укажите правильный email (например, name@example.com).",
   phone:en?"please enter a phone number.":"укажите номер телефона.",
   parent:en?"please select an accompanying adult who is not marked as a child.":"выберите сопровождающего взрослого, не отмеченного как ребёнок.",
   duration:en?"please choose 3 or 6 hours of childcare.":"выберите 3 или 6 часов присмотра.",
   age:en?"enter the child’s age in whole years (0–17).":"укажите возраст ребёнка в полных годах (0–17).",
  }[problem.field];
  return `${who}: ${message}`;
 };
 function continueFromGuestInfo(){
  setGuestErrors(guestProblems.length>0);
  if(guestProblems.length>0){
   const first=guestProblems[0];
   document.querySelector<HTMLElement>(`[data-guest-index="${first.guestIndex}"][data-guest-field="${first.field}"]`)?.focus();
   return;
  }
  if(!needsSeats&&pricingIncomplete)return;
  setActiveSeatGuest("0");
  setStep("review");
  window.scrollTo({top:0,behavior:"smooth"});
 }
 async function saveOptionalMarketingConsent(idempotency:string){
  setMarketingBusy(true);
  try{
   const {data,error}=await supabase.rpc("marketing_opt_in",{
    p_client_request_id:idempotency,p_adult_guest_index:marketingRecipientIndex,
   });
   if(error)throw error;
   setMarketingResult(data===true?"subscribed":"not_subscribed");
  }catch{setMarketingResult("failed")}
  finally{setMarketingBusy(false)}
 }
 async function submitBookingRequest(){
  if(!requestsEnabled||(!localTestMode&&!event.id)||!canReview||!bookingConsent||savingBooking||savedReference||(promoCode.trim()&&!promoApplied)||
   ((stripeSandboxEnabled||realBookingsEnabled||privatePaymentTest)&&pricingIncomplete)||
   (privatePaymentTest&&(adultTicketCount!==1||childTicketCount!==0||liveTestAccessCode.length<32))||
   (!stripeSandboxEnabled&&!realBookingsEnabled&&!privatePaymentTest&&!localTestMode&&promoCode.trim()!=="TEST12"))return;
  const idempotency=requestId.current??window.crypto.randomUUID();
  requestId.current=idempotency;
  setSavingBooking(true);setBookingError("");
  try{
   if(localTestMode){
    const draft:DemoBookingDraft={
     clientRequestId:idempotency,
     eventTitle:(en&&event.title_en?event.title_en:event.title),
     eventSlug:event.slug,currency,totalCents:total,
     tickets:tickets.filter(t=>(quantities[t.id]??0)>0).map(t=>({
      name:t.name,quantity:quantities[t.id]??0,
      admissionCents:seatedPricing&&classifyTicket(t.name)==="adult"?0:t.price_cents,
     })),
     guests:Array.from({length:adultTicketCount+childTicketCount},(_,i)=>{
      const guest=guestInfo[String(i)];
      return {
       guestIndex:i,category:i<adultTicketCount?"adult" as const:"child" as const,
       name:guest.name.trim(),email:i<adultTicketCount?guest.email.trim():null,
       phone:i<adultTicketCount?guest.phone.trim():null,
       parentIndex:i<adultTicketCount?null:Number(childParents[String(i)]),
      };
     }),
     selections:selections.map(selection=>({
      tableLabel:selection.label,seatNumber:selection.seat===null?null:Number(selection.seat),
      guestIndex:tableBooking?null:Number(seatAssignments[selection.key]),
      priceCents:selection.cost??null,
     })),
    };
    const response=await fetch("/api/dev/bookings",{method:"POST",
     headers:{"Content-Type":"application/json"},body:JSON.stringify(draft)});
    const result=await response.json() as {reference?:string;error?:string};
    if(!response.ok||!result.reference)throw new Error(result.error??"Unable to save local test booking");
    setSavedReference(result.reference);
    setSavedStatus("requested");
    return;
   }
   const payload=buildBookingSubmission({
    eventId:event.id!,clientRequestId:idempotency,
    tickets:tickets.map(t=>({id:t.id,quantity:quantities[t.id]??0})),
    guestInfo:leadOnly?Object.fromEntries(Array.from({length:adultTicketCount},(_,i)=>[String(i),i===0?leadGuest:{...leadGuest,name:`Attendee ${i+1} (booked by ${leadGuest.name.trim()})`}])):guestInfo,childParents,adultCount:adultTicketCount,childCount:childTicketCount,
    adultSeatChildren,childcareHours,childAges,
    wholeTable:tableBooking,selectedKeys:mapSelections,seatAssignments,
   });
   if(stripeSandboxEnabled){
    // The server recomputes prices and promotions from Supabase. Client totals
    // are only previews, never a trusted charge amount.
    const response=await fetch("/api/checkout/test",{
     method:"POST",headers:{"Content-Type":"application/json"},
     body:JSON.stringify({...payload,p_promo_code:promoCode.trim()||null,p_test_access_code:sandboxAccessCode}),
    });
    const result=await response.json() as {url?:string;state?:string;reference?:string;error?:string};
    if(!response.ok)throw new Error(result.error??"Unable to prepare sandbox payment");
    if(result.state==="test_confirmed"&&result.reference){
     setSavedReference(result.reference);
     setSavedStatus("confirmed");
     return;
    }
    if(result.state!=="open"||!result.url||
       new URL(result.url).hostname!=="checkout.stripe.com")
     throw new Error("Stripe did not provide a secure test Checkout page");
    window.location.assign(result.url);
    return;
   }
   if(realBookingsEnabled||privatePaymentTest){
    if(event.id===NEW_YEARS_2026_EVENT_ID&&!adminFree&&!promoCode.trim()&&(discountQuoteLoading||discountQuoteError||!discountQuote||discountQuote.seat_keys!==quoteKeys))throw new Error(en?"Unable to verify the current discount. Refresh the quotation before paying.":"Не удалось проверить скидку. Обновите расчёт перед оплатой.");
    const approvedAmount=privatePaymentTest?50:displayedPayableCents;
    const response=adminFree
     ?await fetch("/api/admin/complimentary",{
       method:"POST",headers:{"Content-Type":"application/json",...await organiserHeaders()},
       body:JSON.stringify({...payload,p_expected_amount_cents:0})
      })
     :await fetch(!privatePaymentTest&&promoCode.trim().toUpperCase()==="FRIENDNY27"&&approvedAmount===0?"/api/checkout/complimentary":"/api/checkout/live",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,p_expected_amount_cents:approvedAmount,p_performer_access_code:performerCode||null,p_promo_code:privatePaymentTest?null:promoCode.trim()||null,...(privatePaymentTest?{p_live_test_access_code:liveTestAccessCode}:{})})});
    const result=await response.json() as {url?:string;error?:string;code?:string;state?:string;reference?:string};
    if(result.code==="PRICE_CHANGED"){
     requestId.current=null;
     setDiscountQuote(null);
     setDiscountQuoteRefresh(n=>n+1);
     throw new Error(en?"The price or discount changed. Please review the updated amount and press payment again.":"Цена или скидка изменилась. Проверьте обновлённую сумму и нажмите оплату ещё раз.");
    }
    if(response.ok&&result.state==="confirmed"&&result.url?.startsWith("/booking/complete?complimentary_token=")){
     window.location.assign(result.url);return;
    }
    if(!response.ok||!result.url)throw new Error(result.error||"Live checkout is unavailable");
    if(new URL(result.url).hostname!=="checkout.stripe.com")throw new Error("Invalid Stripe checkout destination");
    window.location.assign(result.url);
    return;
   }
   const {data,error}=await supabase.rpc("submit_test12_booking",{...payload,p_promo_code:promoCode.trim()});
   if(error)throw error;
   const result=data as {reference?:unknown;status?:unknown;confirmation_email_status?:unknown}|null;
   if(typeof result?.reference!=="string"||!result.reference.startsWith("YMR-"))throw new Error("Invalid response");
   setSavedReference(result.reference);
   setSavedStatus(result.status==="confirmed"?"confirmed":"requested");
   setSavedEmailStatus(typeof result.confirmation_email_status==="string"?result.confirmation_email_status:null);
   if(marketingOptIn&&marketingRecipientIndex>=0)await saveOptionalMarketingConsent(idempotency);
  }catch(error){
   const detail=error instanceof Error?error.message:"Unknown error";
   setBookingError(stripeSandboxEnabled?(en?`Sandbox checkout: ${detail}`:`Тестовая оплата: ${detail}`):
    localTestMode?(en?`Could not save this test booking: ${detail}`:`Не удалось сохранить тестовую заявку: ${detail}`):
    (en?`Unable to open payment: ${detail}`:`Не удалось перейти к оплате: ${detail}`));
  }finally{setSavingBooking(false)}
 }
 const accessPanel=  <section className="mx-auto mt-7 w-full max-w-3xl space-y-5 rounded-2xl border-2 border-black bg-white p-6 shadow-[5px_5px_0_#171717] sm:p-9">
   <Link href={`/events/${event.slug}`} className="text-sm font-semibold underline">{en?"← Event details":"← О мероприятии"}</Link>
   <h1 className="text-2xl font-black">{en?"How would you like to continue?":"Как хотите продолжить?"}</h1>
   <p className="text-sm text-gray-700">{en?"Sign in to manage bookings or continue as a guest. Your seats and tickets will be kept.":"Войдите для управления бронью или продолжите как гость. Ваши билеты и места сохранятся."}</p>
   {accessError&&<p role="alert" className="rounded-lg bg-red-100 p-3 text-sm text-red-900">{accessError}</p>}
   <button type="button" disabled={accessBusy} onClick={()=>void chooseGoogle()} className="w-full rounded-lg border-2 border-black bg-white px-4 py-4 font-bold disabled:opacity-50">{en?"Continue with Google":"Продолжить через Google"}</button>
   <div className="space-y-2 rounded-lg border p-3"><h2 className="font-bold">{en?"Email and password":"Email и пароль"}</h2><input type="email" value={emailAuth.email} onChange={e=>setEmailAuth(v=>({...v,email:e.target.value}))} placeholder="Email" className="w-full rounded-lg border p-3"/><input type="password" value={emailAuth.password} onChange={e=>setEmailAuth(v=>({...v,password:e.target.value}))} placeholder={en?"Password":"Пароль"} className="w-full rounded-lg border p-3"/><button type="button" disabled={accessBusy||!emailAuth.email.includes("@")||emailAuth.password.length<6} onClick={()=>void chooseEmail()} className="w-full rounded-lg bg-black p-3 text-white disabled:opacity-50">{emailAuthMode==="signin"?(en?"Sign in":"Войти"):(en?"Create account":"Создать аккаунт")}</button><button type="button" className="text-sm underline" onClick={()=>setEmailAuthMode(m=>m==="signin"?"signup":"signin")}>{emailAuthMode==="signin"?(en?"Create an account":"Создать аккаунт"):(en?"Sign in instead":"Войти")}</button></div>{!igrisha&&<button type="button" onClick={()=>{setAccessChoice("guest");setStep("guests")}} className="w-full rounded-lg bg-black px-4 py-4 font-bold text-white">{en?"Continue as guest":"Продолжить как гость"}</button> }
   {!igrisha&&<p className="text-xs text-gray-600">{en?"Guest checkout still requires booking contact details. Seats are not reserved until confirmation.":"При оформлении без регистрации всё равно нужны контактные данные. Места закрепляются только после подтверждения."}</p>}
  </section>;

 return <main className="min-h-screen bg-[#fffaf1] pb-36 text-black">
   <div className="relative bg-[#fffaf1]">
     {(event.booking_image_url||event.image_url)?<img src={event.booking_image_url||event.image_url||""} alt="" className="h-[102px] w-full sm:h-[141px] lg:h-[154px]" style={{objectFit:event.booking_image_fit==="contain"?"contain":"cover",objectPosition:`${event.booking_image_position_x??50}% ${event.booking_image_position_y??50}%`}}/>:<div className="h-32 w-full bg-[#f5a047]/30"/>}
   </div>
   <div className="mx-auto w-full max-w-[1600px] px-3 py-5 sm:px-6 sm:py-7 lg:px-10">
     <Link href={`/events/${event.slug}`} className="text-sm font-bold underline">{en?"← Back to event":"← Вернуться к мероприятию"}</Link>
     <h1 className="mt-3 text-2xl font-bold sm:text-3xl lg:text-4xl">{en&&event.title_en?event.title_en:event.title}</h1>
      {privatePaymentTest&&<div role="note" className="mt-4 rounded-xl border-2 border-red-600 bg-red-50 p-4 text-sm font-semibold">{en?"PRIVATE REAL PAYMENT TEST: one adult ticket and one seat. Charge exactly NZ$0.50; ordinary event prices are unchanged.":"ЗАКРЫТЫЙ ТЕСТ РЕАЛЬНОЙ ОПЛАТЫ: один взрослый билет и одно место. Списание строго NZ$0.50; обычные цены на мероприятие не меняются."}</div>}
      {localTestMode&&<div role="note" className="mt-4 rounded-xl border-2 border-amber-500 bg-amber-50 p-4 text-sm">
       <strong>{en?"LOCAL TEST MODE — fictional details only":"ЛОКАЛЬНЫЙ ТЕСТ — только вымышленные данные"}</strong>
       <p className="mt-1">{en?"Requests are saved only on this computer; they are not real reservations or tickets and are not sent to Supabase. Do not enter real personal information.":"Заявки сохраняются только на этом компьютере, не являются бронями или билетами и не отправляются в Supabase. Не вводите настоящие личные данные."}</p>
      </div>}
     <div className="mt-5 flex flex-wrap items-center gap-2 text-xs font-semibold sm:text-sm">{([{id:"tickets",en:"Tickets",ru:"Билеты"},{id:"seats",en:tableBooking?"Tables":"Seats",ru:tableBooking?"Столы":"Места"},{id:"access",en:"Sign in",ru:"Вход"},{id:"guests",en:"Guest details",ru:"Данные гостей"},{id:"review",en:"Payment",ru:"Оплата"}] as const).filter(s=>(s.id!=="seats"||needsSeats)&&(s.id!=="access"||!igrisha||!signedIn)&&(s.id!=="guests"||!igrisha)).map((s,i,steps)=><button type="button" key={s.id} disabled={i>steps.findIndex(item=>item.id===step)} onClick={()=>{if(!savedReference){setStep(s.id);window.scrollTo({top:0,behavior:"smooth"});}}} aria-current={step===s.id?"step":undefined} className={`rounded-full border px-3 py-2 ${step===s.id?"border-black bg-black text-white":i<steps.findIndex(item=>item.id===step)?"border-black/25 bg-white text-black underline underline-offset-2":"border-black/15 bg-white text-gray-400"} disabled:cursor-default`}>{i+1} · {en?s.en:s.ru}</button>)}</div>
     {step==="access"?accessPanel:step==="guests"?<section className="mx-auto mt-7 w-full max-w-3xl space-y-5 rounded-2xl border border-black/15 bg-white p-5 sm:p-8">
       <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-bold">{leadOnly?(en?"Booking contact":"Контактные данные"):(en?"Guest details":"Данные гостей")}</h2><button type="button" className="text-sm underline" onClick={()=>{setStep(skipAccountStep?(needsSeats?"seats":"tickets"):"access")}}>{skipAccountStep?(en?"← Back":"← Назад"):(en?"← Back to sign in":"← К гостям")}</button></div>
       {Array.from({length:leadOnly?1:adultTicketCount+childTicketCount},(_,i)=>{
 const key=String(i),guest=guestInfo[key]??{name:"",email:"",phone:""};
 const admissionChild=i>=adultTicketCount;
 const seatedChild=false;
 const childGuest=admissionChild;
 const assigned=!tableBooking&&!admissionChild?selections.find(s=>seatAssignments[s.key]===key):null;
 const seatLabel=admissionChild?(en?"Spare seating at venue":"Дополнительные места на мероприятии"):tableBooking?(en?"Whole-table selection":"Бронирование целого стола"):assigned?`${assigned.label} · ${en?"seat":"место"} ${assigned.seat}`:(en?"No seat selected":"Место не выбрано");
 const update=(field:"name"|"email"|"phone",value:string)=>setGuestInfo(old=>({...old,[key]:{...(old[key]??{name:"",email:"",phone:""}),[field]:value}}));
 const fieldClass="mt-1 block w-full rounded-lg border border-black/30 p-3";
 return <fieldset key={key} className="space-y-3 rounded-xl border border-black/15 p-4">
  <legend className="px-2 font-semibold">{leadOnly?(en?"Lead booker":"Основной покупатель"):admissionChild?(en?"Playroom Supervision Area":"Зона присмотра за детьми"):(en?"Adult seat":"Место взрослого")} {leadOnly?"":admissionChild?i-adultTicketCount+1:i+1}</legend>
  {!leadOnly&&<p className={`text-sm font-semibold ${assigned?"rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-emerald-900":"text-gray-700"}`}>{seatLabel}</p>}


  <label className="block text-sm font-semibold">{en?"Full name":"Имя и фамилия"} *<input type="text" required autoComplete="off" value={guest.name} onChange={e=>update("name",e.target.value)} aria-invalid={guestErrors&&!guest.name.trim()} data-guest-index={i} data-guest-field="name" className={fieldClass}/></label>
  {childGuest?<div className="space-y-3">
   {(childAges[key]!==undefined&&Number(childAges[key])<=5&&childAges[key]!=="" )&&<p role="note" className="rounded-lg bg-amber-50 p-3 text-sm font-semibold">{en?"A parent or guardian must remain with this child at all times.":"Родитель или опекун должен постоянно находиться рядом с ребёнком."}</p>}
   <label className="block text-sm font-semibold">{en?"Age":"Возраст"} *
    <input type="number" min={0} max={17} step={1} required inputMode="numeric" value={childAges[key]??""} onChange={e=>setChildAges(old=>({...old,[key]:e.target.value}))} className={fieldClass} aria-invalid={guestErrors&&guestProblems.some(p=>p.guestIndex===i&&p.field==="age")} data-guest-index={i} data-guest-field="age"/>
   </label>
   <label className="block text-sm font-semibold">{en?"Parent / guardian":"Родитель / опекун"} *
    <select required value={childParents[key]??""} onChange={e=>setChildParents(old=>({...old,[key]:e.target.value}))} className={fieldClass} aria-invalid={guestErrors&&guestProblems.some(p=>p.guestIndex===i&&p.field==="parent")} data-guest-index={i} data-guest-field="parent">
     <option value="">{en?"Choose adult":"Выберите взрослого"}</option>
     {Array.from({length:adultTicketCount},(_,j)=>j).filter(j=>j!==i&&!adultSeatChildren[String(j)]).map(j=><option key={j} value={String(j)}>{guestInfo[String(j)]?.name.trim()||`${en?"Adult":"Взрослый"} ${j+1}`}</option>)}
    </select>
   </label>
   {admissionChild&&nyeChildcare&&<label className="block text-sm font-semibold">{en?"Playroom supervision duration":"Продолжительность присмотра"} *
    <select required value={childcareHours[key]??""} onChange={e=>setChildcareHours(old=>({...old,[key]:e.target.value}))} className={fieldClass} aria-invalid={guestErrors&&guestProblems.some(p=>p.guestIndex===i&&p.field==="duration")} data-guest-index={i} data-guest-field="duration">
     <option value="">{en?"Choose duration":"Выберите время"}</option>
     <option value="3">{en?"3 hours":"3 часа"} — {linePrice(childcarePriceCents("3"))}</option>
     <option value="6">{en?"6 hours":"6 часов"} — {linePrice(childcarePriceCents("6"))}</option>
    </select>
   </label>}
   <p className="text-xs text-gray-600">{seatedChild?(en?"The guardian's email and phone will be used. No babysitting fee is added online.":"Используются email и телефон сопровождающего. Присмотр не оплачивается онлайн."):(en?"The child's booking and emergency contact are linked to the chosen adult.":"Детский билет и экстренный контакт привязаны к выбранному взрослому.")}</p>
  </div>:<div className="grid gap-3 sm:grid-cols-2">
   <label className="block text-sm font-semibold">{en?"Email address":"Электронная почта"} *<input type="email" required value={guest.email} onChange={e=>update("email",e.target.value)} aria-invalid={guestErrors&&guestProblems.some(p=>p.guestIndex===i&&p.field==="email")} data-guest-index={i} data-guest-field="email" className={fieldClass}/></label>
   <label className="block text-sm font-semibold">{en?"Phone number":"Номер телефона"} *<input type="tel" required value={guest.phone} onChange={e=>update("phone",e.target.value)} aria-invalid={guestErrors&&!guest.phone.trim()} data-guest-index={i} data-guest-field="phone" className={fieldClass}/></label>
  </div>}
 </fieldset>;
})}
       {!needsSeats&&pricingIncomplete&&<p role="status" className="text-sm font-semibold text-red-700">{en?"A ticket price is invalid. The organiser must correct it before review.":"Цена билета некорректна. Организатор должен исправить её перед проверкой."}</p>}
        {guestErrors&&guestProblems.length>0&&<div role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm font-semibold text-red-800"><p>{en?"Please complete these specific details:":"Пожалуйста, заполните следующие поля:"}</p><ul className="mt-2 list-inside list-disc">{guestProblems.map(p=><li key={`${p.guestIndex}:${p.field}`}>{guestErrorLabel(p)}</li>)}</ul></div>}
       <button type="button" onClick={continueFromGuestInfo} className="w-full rounded-lg bg-black px-4 py-3 font-semibold text-white">{en?"Review and pay →":"Проверка и оплата →"}</button>
       <p className="rounded-lg bg-[#fff2db] p-4 text-sm">{en?"Your booking is not saved yet. Complete the next steps to reach the final review.":"Заявка ещё не сохранена. Продолжите оформление до последней страницы проверки."}</p>
       <button type="button" onClick={()=>{setStep(skipAccountStep?(needsSeats?"seats":"tickets"):"access")}} className="w-full rounded-lg border border-black/30 px-5 py-3 font-semibold">{skipAccountStep?(en?"Back":"Назад"):(en?"Back to sign in":"Назад к гостям")}</button>
     </section>:step==="review"?<section className="mx-auto mt-7 w-full max-w-3xl space-y-5 rounded-2xl border border-black/15 bg-white p-5 sm:p-8" aria-label={en?"Order review":"Проверка заказа"}>
       <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-bold">{en?"Review your selection":"Проверьте ваш выбор"}</h2><button type="button" onClick={()=>{if(!savedReference)setStep("guests")}} className="text-sm font-semibold underline">{en?"← Edit":"← Изменить"}</button></div>
       <p className="text-sm text-gray-600">{privatePaymentTest?(en?"Review your guest and seat. The normal seat price must be set first; the private test will then charge NZ$0.50.":"Проверьте гостя и место. Сначала нужно установить обычную цену места; затем закрытый тест спишет NZ$0.50."):en?"Check guest details, assigned seats and total before proceeding.":"Проверьте данные гостей, выбранные места и итоговую сумму."}</p>
       <div><h3 className="mb-2 font-semibold">{en?"Admission tickets":"Входные билеты"}</h3>{tickets.filter(t=>(quantities[t.id]??0)>0).map(t=><div key={t.id} className="flex justify-between gap-3 border-b border-black/10 py-2 text-sm"><span>{t.name} × {quantities[t.id]}</span><span>{adminFree?format.format(0):seatedPricing&&classifyTicket(t.name)==="adult"?(en?"Included in seat prices":"Включено в стоимость мест"):nyeChildcare&&classifyTicket(t.name)==="child"?(en?"See duration prices below":"Цены по времени ниже"):linePrice(t.price_cents*(quantities[t.id]??0))}</span></div>)}</div>
       {nyeChildcare&&childTicketCount>0&&<div className="rounded-lg border border-amber-200 bg-white p-4"><h3 className="font-semibold">{en?"Childcare duration per child":"Присмотр для каждого ребёнка"}</h3>{Array.from({length:childTicketCount},(_,i)=>{const index=adultTicketCount+i;const hours=childcareHours[String(index)];return <div key={index} className="mt-2 flex justify-between gap-3 text-sm"><span>{guestInfo[String(index)]?.name||`${en?"Child":"Ребёнок"} ${i+1}`} · {hours?`${hours} ${en?"hours":"часов"}`:(en?"Choose duration":"Выберите часы")}</span><span>{linePrice(childcarePriceCents(hours==="6"?"6":"3"))}</span></div>})}</div>}
        {!adminFree&&Object.values(adultSeatChildren).some(Boolean)&&<p className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm">{en?"Children booked into adult-priced table seats pay only the selected seat price. Babysitting can be arranged with Marina at the event.":"Дети на местах по взрослому тарифу оплачивают только место. Присмотр согласовывается с Мариной на мероприятии."}</p>}
        {event.seating_mode!=="general_admission"&&<div><h3 className="mb-2 font-semibold">{tableBooking?(en?"Selected tables":"Выбранные столы"):(en?"Selected seats":"Выбранные места")}</h3>{selections.length===0?<p className="text-sm text-gray-600">{en?"No seats selected":"Места не выбраны"}</p>:selections.map(s=><div key={s.key} className="flex justify-between gap-3 border-b border-black/10 py-2 text-sm"><span>{s.label}{s.seat?` · ${en?"seat":"место"} ${s.seat}`:""}</span><span>{s.cost==null?(en?"Price not set":"Цена не указана"):linePrice(s.cost)}</span></div>)}</div>}
       {event.id===NEW_YEARS_2026_EVENT_ID&&!adminFree&&!promoCode.trim()&&mapSelections.length>0&&<div aria-live="polite" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
        {discountQuoteLoading?(en?"Checking available discounts…":"Проверяем доступные скидки…"):
         discountQuoteError?<span role="alert">{en?"Discount quote unavailable. Please reselect the seat or refresh the page before paying.":"Расчёт скидки недоступен. Выберите место заново или обновите страницу перед оплатой."}</span>:automaticDiscountCents>0?<>
          <div className="flex justify-between gap-3"><span>{discountQuote?.discount_type==="early_bird"?(en?"Early-bird discount":"Скидка за раннее бронирование"):(en?"Group booking discount":"Групповая скидка")}</span><strong>−{format.format(automaticDiscountCents/100)}</strong></div>
          <div className="mt-1 flex justify-between gap-3 font-bold"><span>{en?"Estimated payable total":"Предварительная сумма к оплате"}</span><span>{format.format(Math.max(0,(total??0)-automaticDiscountCents)/100)}</span></div>
          <p className="mt-2 text-xs text-gray-600">{en?"Discount availability is confirmed when the booking is reserved. Do not pay if Stripe displays a different total.":"Скидка подтверждается при бронировании. Не оплачивайте, если сумма в Stripe отличается."}</p>
         </>:en?"No automatic discount currently available.":"Автоматические скидки сейчас недоступны."}
       </div>}
       {step==="review"&&!privatePaymentTest&&!adminFree&&<div className="w-full max-w-md rounded-lg border border-black/15 bg-white p-3"><label htmlFor="booking-promo" className="block text-sm font-semibold">{en?"Promo code (optional)":"Промокод (необязательно)"}</label><div className="mt-2 flex gap-2"><input id="booking-promo" value={promoInput} onChange={e=>{setPromoInput(e.target.value.toUpperCase().trimStart());setPromoFeedback("");}} maxLength={32} autoComplete="off" placeholder={en?"Enter promo code":"Введите промокод"} className="min-w-0 flex-1 rounded-lg border px-3 py-2"/><button type="button" disabled={!promoInput.trim()||promoBusy||mapSelections.length===0} onClick={()=>void applyPromo()} className="rounded-lg bg-black px-4 py-2 font-bold text-white disabled:opacity-40">{promoBusy?(en?"Checking…":"Проверка…"):(en?"Apply":"Применить")}</button></div>{promoApplied&&promoInput.trim()!==promoCode.trim()&&<p className="mt-2 text-xs text-gray-600">{en?`Current discount: ${promoCode}. Apply another code to compare.`:`Текущий промокод: ${promoCode}. Примените другой код для сравнения.`}</p>}{promoFeedback&&<p role="status" className={`mt-2 text-sm font-semibold ${promoFeedbackError?"text-red-700":"text-green-800"}`}>{promoFeedback}</p>}{promoApplied&&<p className="mt-1 text-sm font-bold text-green-800">{en?"Discount":"Скидка"}: −{format.format(promoDiscountCents/100)} · {en?"Estimated payable":"К оплате"}: {format.format(displayedPayableCents/100)}</p>}{mapSelections.length===0&&<p className="mt-2 text-xs text-gray-600">{en?"Select seats before applying your code.":"Выберите места перед применением промокода."}</p>}</div>}
       <div className="space-y-1 border-t border-black/20 pt-4"><div className="flex justify-between text-sm"><span>{en?"Tickets":"Билеты"}</span><span>{linePrice(ticketTotal)}</span></div><div className="flex justify-between text-sm"><span>{tableBooking?(en?"Tables":"Столы"):(en?"Seats":"Места")}</span><span>{pricingIncomplete?(en?"Price pending":"Цена уточняется"):linePrice((tableBooking?tableTotal:seatTotal))}</span></div><div className="flex justify-between pt-2 text-lg font-bold"><span>{en?"Total":"Итого"}</span><span>{pricingIncomplete?(en?"Price pending":"Цена уточняется"):privatePaymentTest?<span className="flex flex-col items-end"><s className="text-sm font-normal text-gray-500">{format.format((total??0)/100)}</s><strong>{format.format(0.5)}</strong><small className="text-xs font-normal text-gray-600">{en?"Private single-use test price, verified by server":"Закрытая тестовая цена, проверяется сервером"}</small></span>:!localTestMode&&!stripeSandboxEnabled&&!realBookingsEnabled&&promoCode.trim()==="TEST12"?<span className="flex flex-col items-end"><s className="text-sm font-normal text-gray-500">{format.format((total??0)/100)}</s><strong>{format.format(0)}</strong><small className="text-xs font-normal text-gray-600">{en?"Subject to database approval":"После проверки кода в базе"}</small></span>:adminFree?format.format(displayedPayableCents/100):(automaticDiscountCents>0||promoDiscountCents>0)?<span className="flex flex-col items-end"><s className="text-sm font-normal text-gray-500">{format.format((total??0)/100)}</s><strong>{format.format(displayedPayableCents/100)}</strong></span>:format.format((total??0)/100)}</span></div></div>
       {pricingIncomplete&&<p role="status" className="rounded-lg border border-orange-300 bg-orange-50 p-4 text-sm">{privatePaymentTest?(en?`Normal seat price missing: ${tablesWithoutPrices.join(", ")||"ticket type"}. Set the original table seat price in admin first. Your private test still costs only NZ$0.50.`:`Не установлена обычная цена места: ${tablesWithoutPrices.join(", ")||"тип билета"}. Сначала укажите исходную цену в настройках стола. Тестовая оплата останется NZ$0.50.`):en?`Unpriced table(s): ${tablesWithoutPrices.join(", ")||"ticket type"}. Marina needs to set these prices.`:`Нет цены для стола: ${tablesWithoutPrices.join(", ")||"тип билета"}. Марина должна указать эту цену.`}</p>}
       
       {!igrisha&&!adminFree&&<p className="rounded-lg bg-[#fff2db] p-4 text-sm">{privatePaymentTest?(en?"Private LIVE payment test: the final Stripe charge must be exactly NZ$0.50. Seats are reserved only when checkout begins; the database needs an original seat price first.":"Закрытый тест РЕАЛЬНОЙ оплаты: Stripe должен показать ровно NZ$0.50. Место временно закрепляется при начале оплаты; сначала в базе должна быть установлена исходная цена места."):stripeSandboxEnabled?(en?"This is an estimate. Stripe uses test cards and will not issue a valid ticket. Server-verified discounts may change the amount shown.":"Это предварительная оценка. Stripe принимает тестовые карты и не выдаёт действительных билетов. Скидку и окончательную сумму проверяет сервер.") :realBookingsEnabled?(en?"Seats are held when you continue to secure checkout and confirmed after successful payment.":"Места временно закрепляются при переходе к оплате и подтверждаются после успешной оплаты."):(en?"Seat selection is currently unavailable for payment.":"Оплата выбранных мест сейчас недоступна.")}</p>}
       {igrisha&&leadOnly&&<div className="rounded-lg border border-black/15 p-4">
        <h3 className="mb-2 font-semibold">{en?"Booking contact":"Контакт бронирования"}</h3>
        <p className="text-sm">{leadGuest.name} · {leadGuest.email}</p>
        <label className="mt-3 block text-sm font-semibold">{en?"Contact phone required for tickets":"Номер телефона для билетов"}<input type="tel" className="mt-1 block w-full rounded-lg border p-3" required value={leadGuest.phone} onChange={e=>setGuestInfo(old=>({...old,"0":{...leadGuest,phone:e.target.value}}))}/></label>
       </div>}
       <div className="rounded-lg border border-black/15 p-4"><h3 className="font-semibold">{en?"Guests and assigned seats":"Гости и их места"}</h3>{Array.from({length:adultTicketCount+childTicketCount},(_,i)=>{const key=String(i);const seat=selections.find(s=>seatAssignments[s.key]===key);return <p key={key} className="mt-2 text-sm">{guestInfo[key]?.name||`${i<adultTicketCount&&!adultSeatChildren[key]?(en?"Adult":"Взрослый"):(en?"Child":"Ребёнок")} ${i+1}`} — {i>=adultTicketCount?(en?"Spare seating at venue":"Дополнительные места на мероприятии"):tableBooking?(en?"Included in whole-table selection · no individual seat assigned":"Включён в бронирование стола · отдельное место не назначено"):seat?`${seat.label} · ${seat.seat}`:(en?"No reserved seat":"Без закреплённого места")}{(i>=adultTicketCount||adultSeatChildren[key])&&childParents[key]!==undefined?<span className="block pl-3 text-xs text-gray-600">{en?"Accompanying adult":"Сопровождающий взрослый"}: {guestInfo[childParents[key]]?.name||`${en?"Adult":"Взрослый"} ${Number(childParents[key])+1}`} · {guestInfo[childParents[key]]?.email}</span>:null}{nyeChildcare&&i>=adultTicketCount&&childcareHours[key]&&<span className="block pl-3 text-xs font-semibold">{en?"Childcare":"Присмотр"}: {childcareHours[key]} {en?"hours":"часов"} · {linePrice(childcarePriceCents(childcareHours[key]==="6"?"6":"3"))}</span>}{adultSeatChildren[key]&&<span className="block pl-3 text-xs font-semibold">{en?"Child in an adult-priced seat · no babysitting charge":"Ребёнок на взрослом месте · присмотр не оплачивается"}</span>}</p>})}</div>
       {savedReference?<section role="status" className="rounded-xl border-2 border-green-700 bg-green-50 p-5">
         <h3 className="text-lg font-bold">{stripeSandboxEnabled?(en?"Sandbox test completed — NOT a real ticket":"Тест завершён — НЕ настоящий билет"):savedStatus==="confirmed"?(en?"Free reservation confirmed":"Бесплатная бронь подтверждена"):(en?"Booking request received":"Заявка на бронирование получена")}</h3>
         <p className="mt-2">{en?"Your reference":"Номер заявки"}: <strong className="font-mono text-xl">{savedReference}</strong></p>
         <p className="mt-2 text-sm">{stripeSandboxEnabled?(en?"Sandbox-only test: no money was charged and this is not an event ticket or seat reservation.":"Только тест: деньги не списаны, это не действующий билет или настоящая бронь."):localTestMode?(en?"Saved locally for testing only. No seat is reserved.":"Сохранено только для локального теста. Место не закреплено."):savedStatus==="confirmed"?(en?"TEST12 covered the full price: NZ$0 payable. Your selected seats are reserved.":"Промокод TEST12 полностью покрыл стоимость: к оплате NZ$0. Выбранные места забронированы."):(en?"Request received, but seats are not yet reserved.":"Заявка получена, но места пока не забронированы.")}</p>
         {!localTestMode&&savedEmailStatus==="pending"&&<p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm">{en?"Confirmation email pending. It has not been sent yet; please keep your reference.":"Отправка письма с подтверждением ожидается. Письмо ещё не отправлено; сохраните номер брони."}</p>}
         {localTestMode&&<Link href="/admin/bookings" className="mt-3 inline-block rounded-lg border border-green-800 bg-white px-4 py-3 font-semibold underline">{en?"View saved test bookings →":"Смотреть тестовые заявки →"}</Link>}
          {marketingResult==="subscribed"&&<p className="mt-3 rounded bg-white p-3 text-sm font-semibold text-green-900">{en?"Future-event invitations: the chosen adult is on Marina's opt-in email list. Every email will include an unsubscribe option.":"Приглашения на будущие мероприятия: выбранный взрослый добавлен в список по согласию. В каждом письме будет ссылка отписки."}</p>}
          {marketingResult==="not_subscribed"&&<p className="mt-3 rounded bg-white p-3 text-sm text-orange-900">{en?"This email was previously unsubscribed and has not been re-added. Contact Marina if you wish to sign up again.":"Этот адрес ранее отписался и не был добавлен повторно. Чтобы подписаться снова, свяжитесь с Мариной."}</p>}
          {marketingResult==="failed"&&<div className="mt-3 rounded bg-white p-3 text-sm"><p>{en?"Your booking request was saved, but the optional future-event signup could not be completed.":"Заявка сохранена, но подписка на будущие мероприятия не удалась."}</p><button type="button" disabled={marketingBusy} onClick={()=>{if(requestId.current)void saveOptionalMarketingConsent(requestId.current)}} className="mt-2 rounded border border-black px-3 py-2 font-semibold disabled:opacity-50">{en?"Retry optional signup":"Повторить подписку"}</button></div>}

       </section>:(localTestMode||(event.id&&requestsEnabled))?<section className="space-y-3 rounded-xl border border-black/20 bg-[#fffaf1] p-5">
         <h3 className="font-bold">{adminFree?(en?"Complimentary booking":"Бесплатное бронирование"):privatePaymentTest?(en?"Private real-money checkout test":"Закрытый тест реальной оплаты"):stripeSandboxEnabled?(en?"Stripe sandbox checkout":"Тестовая оплата Stripe"):realBookingsEnabled?(en?"Secure ticket payment":"Безопасная оплата билетов"):localTestMode?(en?"Save fictional test booking":"Сохранить тестовую заявку"):(en?"Send booking request":"Отправить заявку на бронирование")}</h3>
         <p className="text-sm">{adminFree?(en?"Confirm all tickets for NZ$0.":"Подтвердите все билеты за NZ$0."):privatePaymentTest?(en?"This is a REAL NZ$0.50 card charge for one adult ticket. Do not pay if Stripe shows anything other than NZ$0.50. A refund is a separate operation.":"Это НАСТОЯЩЕЕ списание NZ$0.50 за один взрослый билет. Не оплачивайте, если Stripe показывает другую сумму. Возврат оформляется отдельно."):stripeSandboxEnabled?(en?"SANDBOX ONLY: Stripe uses test cards, not real money. No event tickets are issued. Final prices and promo codes are checked by the server.":"ТОЛЬКО ТЕСТ: Stripe использует тестовые карты без списания настоящих денег. Действительные билеты не выдаются. Цены и промокоды проверяются сервером."):realBookingsEnabled?(en?"Seat availability and the final amount are verified before opening secure Stripe Checkout. Your tickets will only be confirmed after successful payment.":"Наличие мест и итоговая сумма проверяются перед переходом к безопасной оплате Stripe. Билеты подтверждаются только после успешной оплаты."):localTestMode?(en?"Use fictional details only. This is a local demonstration.":"Используйте только вымышленные данные. Это локальная демонстрация."):(en?"Use TEST12 to reserve selected seats without payment. You will see a booking reference immediately; email delivery may still be pending.":"С TEST12 можно забронировать выбранные места без оплаты. Номер брони появится сразу; отправка письма может ожидать настройки.")}</p>
         {pricingIncomplete&&<p className="text-sm font-semibold text-orange-800">{(realBookingsEnabled||privatePaymentTest||stripeSandboxEnabled)?(en?"One or more prices are missing. Checkout cannot continue until the organiser sets them.":"Некоторые цены не указаны. Продолжить оплату можно после того, как организатор их установит."):en?"One or more prices are pending. Your request can still be saved, but is not confirmed.":"Одна или несколько цен ещё не указаны. Заявку можно сохранить, но она не подтверждена."}</p>}
         <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={bookingConsent} onChange={e=>setBookingConsent(e.target.checked)} className="mt-1 h-5 w-5" /><span>{adminFree?(en?"I confirm the guest details and authorise free tickets for everyone listed.":"Подтверждаю данные гостей и выдачу бесплатных билетов всем указанным гостям."):privatePaymentTest?(en?"I agree to a real charge of the final NZD total and understand that a refund needs a separate operation.":"Я согласен(-на) на реальное списание указанной суммы NZD и понимаю, что возврат оформляется отдельно."):stripeSandboxEnabled?(en?"I understand this is a Stripe TEST payment and will not create real event tickets.":"Я понимаю, что это ТЕСТОВАЯ оплата Stripe без выдачи настоящих билетов."):realBookingsEnabled?(en?"I agree that attendee names and adult contact details will be used to manage tickets, and that payment is required to confirm my booking.":"Я согласен(-на), что имена гостей и контактные данные взрослых будут использованы для оформления билетов, а бронирование подтверждается после оплаты."):localTestMode?(en?"I understand this is fictional test data saved only on this computer, not a real booking.":"Я понимаю, что это вымышленные тестовые данные, сохранённые только на этом компьютере, а не настоящая бронь."):(en?"I understand Marina's event organisers will use these names and adult contact details to manage this request. No payment will be taken.":"Я понимаю, что организаторы Марины будут использовать имена гостей и контактные данные взрослых для обработки заявки. Оплата не производится.")}</span></label>
         {!localTestMode&&!stripeSandboxEnabled&&<>
          <div className="space-y-2 rounded-lg border border-black/15 bg-white p-4">
           <label className="flex items-start gap-3 text-sm">
             <input type="checkbox" aria-label={en?"Email me about future Yumorilnik events (optional)":"Присылать приглашения на будущие мероприятия (необязательно)"} checked={marketingOptIn} onChange={e=>setMarketingOptIn(e.target.checked)} className="mt-1 h-5 w-5" />
             <span><strong>{en?"Optional — future event invitations":"Необязательно — приглашения на будущие мероприятия"}</strong>
               <span className="mt-1 block text-gray-700">{en?"The selected adult agrees to receive occasional Yumorilnik/Marina event invitations by email, and I am this person or have their permission. This is separate from this booking; they can unsubscribe at any time.":"Выбранный взрослый согласен получать приглашения на мероприятия Юморильника / Марины по электронной почте. Я и есть этот человек или у меня есть его разрешение. Это отдельно от бронирования; отписаться можно в любой момент."}</span>
             </span>
           </label>
           {marketingOptIn&&adultTicketCount>0&&<label className="block text-sm font-semibold">{en?"Email invitations to":"Кому присылать приглашения"}
             <select value={marketingRecipientIndex} onChange={e=>setMarketingAdultIndex(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-black/30 bg-white p-3">
              {eligibleMarketingAdults.map(i=><option key={i} value={i}>{guestInfo[String(i)]?.name||`${en?"Adult":"Взрослый"} ${i+1}`} · {guestInfo[String(i)]?.email}</option>)}
             </select>
             <span className="mt-1 block text-xs font-normal text-gray-600">{en?"Only this adult's email will be added, and only if this separate checkbox is ticked.":"Добавится только электронная почта этого взрослого и только при отдельном согласии."}</span>
           </label>}
         </div>
                  </>}
         {privatePaymentTest&&<label className="block rounded-lg border border-red-300 bg-red-50 p-4 text-sm font-semibold">
           {en?"PRIVATE REAL PAYMENT TEST — your card will be charged exactly NZ$0.50. Choose ONE adult ticket and ONE assigned seat.":"ЗАКРЫТЫЙ ТЕСТ РЕАЛЬНОЙ ОПЛАТЫ — с карты спишут строго NZ$0.50. Выберите ОДИН взрослый билет и ОДНО место."} *
           <input type="password" autoComplete="off" required value={liveTestAccessCode} onChange={e=>setLiveTestAccessCode(e.target.value)} placeholder={en?"Private live-test access code":"Закрытый код для теста"} className="mt-2 w-full rounded-lg border border-red-300 bg-white p-3"/>
           <span className="mt-2 block text-xs font-normal">{en?"This is a real NZ$0.50 payment, not a test card. It must be verified and refunded separately in Stripe. If Stripe shows a higher amount, do not pay.":"Это реальный платёж NZ$0.50, не тестовая карта. Его нужно проверить и отдельно вернуть в Stripe. Если Stripe показывает большую сумму, не платите."}</span>
          </label>}
         {stripeSandboxEnabled&&<label className="block rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm font-semibold">{en?"Private sandbox access code":"Закрытый код для тестирования"} *
           <input type="password" autoComplete="off" required value={sandboxAccessCode} onChange={e=>setSandboxAccessCode(e.target.value)} placeholder={en?"Enter the test access code":"Введите тестовый код"} className="mt-2 w-full rounded-lg border border-black/30 bg-white p-3"/>
           <span className="mt-2 block text-xs font-normal">{en?"Only authorised testers can create Stripe test payments and temporary holds.":"Только уполномоченные тестировщики могут создавать тестовые платежи и удерживать места."}</span>
          </label>}
          {bookingError&&<p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-800">{bookingError}</p>}
         <button type="button" disabled={!bookingConsent||!canReview||savingBooking||promoBusy||(promoCode.trim()&&!promoApplied)||discountQuoteLoading||(event.id===NEW_YEARS_2026_EVENT_ID&&!adminFree&&!promoCode.trim()&&mapSelections.length>0&&(discountQuoteError||!discountQuote||discountQuote.seat_keys!==quoteKeys))||(stripeSandboxEnabled&&(pricingIncomplete||sandboxAccessCode.length<16))||((realBookingsEnabled||privatePaymentTest)&&pricingIncomplete)||(privatePaymentTest&&(adultTicketCount!==1||childTicketCount!==0||liveTestAccessCode.length<32))||(!stripeSandboxEnabled&&!realBookingsEnabled&&!privatePaymentTest&&!localTestMode&&promoCode.trim()!=="TEST12")} onClick={()=>void submitBookingRequest()} className="min-h-12 w-full rounded-lg bg-black px-5 py-4 font-bold text-white disabled:opacity-40">{savingBooking?(privatePaymentTest?(en?"Opening REAL Stripe checkout…":"Открываем НАСТОЯЩУЮ оплату Stripe…"):stripeSandboxEnabled?(en?"Opening Stripe test page…":"Открываем тестовую оплату Stripe…"):realBookingsEnabled?(adminFree||(promoCode.trim().toUpperCase()==="FRIENDNY27"&&displayedPayableCents===0)?(en?"Confirming complimentary ticket…":"Подтверждаем бесплатный билет…"):(en?"Opening secure Stripe payment…":"Открываем безопасную оплату Stripe…")):(en?"Saving request…":"Сохраняем заявку…")):privatePaymentTest?(en?"Continue to REAL NZD payment →":"Перейти к НАСТОЯЩЕЙ оплате NZD →"):stripeSandboxEnabled?(en?"Continue to Stripe test payment →":"Перейти к тестовой оплате Stripe →"):realBookingsEnabled?(adminFree||(promoCode.trim().toUpperCase()==="FRIENDNY27"&&displayedPayableCents===0)?(en?"Confirm free booking →":"Подтвердить бесплатное бронирование →"):(en?"Continue to secure payment →":"Перейти к безопасной оплате →")):localTestMode?(en?"Save test booking":"Сохранить тестовую заявку"):(en?"Reserve seats for NZ$0 with TEST12":"Забронировать места за NZ$0 с TEST12")}</button>
       </section>:<p className="rounded-lg bg-gray-100 p-4 text-sm">{en?"Booking request saving is not enabled yet; please contact Marina.":"Сохранение заявок пока не подключено. Свяжитесь с Мариной."}</p>}

       {!igrisha&&!savedReference&&<button type="button" onClick={()=>setStep("guests")} className="w-full rounded-lg border border-black/30 px-5 py-3 font-semibold">{en?"Edit guest details":"Изменить данные гостей"}</button>}
     </section>:<div className="mt-6 flex flex-col gap-8">
       {step==="tickets"&&<section aria-labelledby="tickets-title" className="space-y-3">
         {nyeChildcare&&<p role="note" className="rounded-lg border border-orange-300 bg-orange-50 px-4 py-3 text-sm font-semibold">{en?"If you want your child to have an assigned seat, book them as an adult. Otherwise, choose a child ticket for babysitting (without an assigned table seat).":"Если ребёнку нужно закреплённое место за столом, оформите билет по взрослому тарифу. Если место не нужно, выберите детский билет с присмотром (без закреплённого места за столом)."}</p>}
         <h2 id="tickets-title" className="text-xl font-bold">{en?"How many tickets?":"Сколько билетов?"}</h2>
         <p className="text-sm text-gray-600">{en?"Choose the number of adults and children attending.":"Выберите количество взрослых и детей."}</p>
         {count>0&&!canContinueTickets&&<p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">{ticketPricesInvalid?(en?"A ticket price is invalid. The organiser needs to correct it before booking can continue.":"Цена билета некорректна. Организатор должен исправить её перед продолжением."):(en?"Please include an adult for every child booking, and use Adult/Child ticket types for this journey.":"Для заказа с детьми добавьте хотя бы одного взрослого. Используйте типы билетов «Взрослый» и «Детский».")}</p>}
         {tickets.length===0?<p className="rounded-xl border border-black/15 bg-white p-5">{en?"No tickets have been added yet.":"Билеты пока не добавлены."}</p>:<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{tickets.map(ticket=>{
            const quantity=quantities[ticket.id]??0;
            const remaining=ticket.quantity_total==null?max:Math.max(0,ticket.quantity_total-(ticket.quantity_sold??0));
            const nyChildTicket=nyeChildcare&&classifyTicket(ticket.name)==="child";
            return <div key={ticket.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-black/15 bg-white px-4 py-3">
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold">{nyeChildcare&&classifyTicket(ticket.name)==="child"?(en?"Playroom Supervision Area":"Зона присмотра за детьми"):nyeChildcare&&classifyTicket(ticket.name)==="adult"?(en?"Adult-priced seat":"Место по взрослому тарифу"):ticket.name}</h3>
                {!nyChildTicket&&ticket.description&&<p className="mt-1 text-sm text-gray-600">{ticket.description}</p>}
                {!nyChildTicket&&<p className="mt-1 font-semibold">{seatedPricing&&/adult|взросл/i.test(ticket.name)?null:linePrice(ticket.price_cents)}</p>}
                {seatedPricing&&/child|детск|ребён|ребен/i.test(ticket.name)&&<div className="mt-2 rounded-lg bg-[#f7f5f1] p-3 text-sm leading-5 text-gray-700">
                  <strong className="block">{nyeChildcare?(en?"Playroom Supervision Area":"Зона присмотра за детьми"):(en?"Child admission":"Детский вход")}</strong>
                  <p className="mt-1">{nyeChildcare?(en?"Want your child to have an assigned seat? Book an adult-priced ticket. Otherwise, choose a child ticket for babysitting.":"Хотите, чтобы у ребёнка было закреплённое место? Выберите взрослый билет. Если нужен присмотр без закреплённого места, выберите детский билет."): (en?"There will be spare seats at the venue for children. No table seat selection or extra seat charge is needed.":"На мероприятии будут дополнительные места для детей. Выбирать место за столом и доплачивать за него не нужно.")}</p>
                </div>}
                {remaining===0?<p className="text-sm text-red-700">{en?"Sold out":"Нет в наличии"}</p>:ticket.show_remaining&&<p className="mt-1 text-xs text-gray-600">{en?"Tickets remaining: ":"Осталось билетов: "}{remaining}</p>}
              </div>
              <div className="flex items-center gap-2" aria-label={`${en?"Quantity":"Количество"}: ${ticket.name}`}>
                <button type="button" aria-label={`${en?"Decrease quantity":"Уменьшить количество"}: ${ticket.name}`} disabled={quantity===0} onClick={()=>adjust(ticket,-1)} className="flex h-9 w-9 items-center justify-center rounded-lg border border-black/40 text-xl disabled:opacity-30">−</button>
                <output className="w-5 text-center text-lg font-bold">{quantity}</output>
                <button type="button" aria-label={`${en?"Increase quantity":"Увеличить количество"}: ${ticket.name}`} disabled={quantity>=Math.min(max,remaining)} onClick={()=>adjust(ticket,1)} className="flex h-11 w-11 items-center justify-center rounded-lg border border-black text-2xl disabled:opacity-30">+</button>
              </div>
            </div>;
         })}</div>}
       </section>}
        {(step==="tickets"||step==="seats")&&!privatePaymentTest&&!adminFree&&<div className="w-full max-w-md rounded-lg border border-black/15 bg-white p-3"><label htmlFor="booking-promo" className="block text-sm font-semibold">{en?"Promo code (optional)":"Промокод (необязательно)"}</label><div className="mt-2 flex gap-2"><input id="booking-promo" value={promoInput} onChange={e=>{setPromoInput(e.target.value.toUpperCase().trimStart());setPromoFeedback("");}} maxLength={32} autoComplete="off" placeholder={en?"Enter promo code":"Введите промокод"} className="min-w-0 flex-1 rounded-lg border px-3 py-2"/><button type="button" disabled={!promoInput.trim()||promoBusy||mapSelections.length===0} onClick={()=>void applyPromo()} className="rounded-lg bg-black px-4 py-2 font-bold text-white disabled:opacity-40">{promoBusy?(en?"Checking…":"Проверка…"):(en?"Apply":"Применить")}</button></div>{promoApplied&&promoInput.trim()!==promoCode.trim()&&<p className="mt-2 text-xs text-gray-600">{en?`Current discount: ${promoCode}. Apply another code to compare.`:`Текущий промокод: ${promoCode}. Примените другой код для сравнения.`}</p>}{promoFeedback&&<p role="status" className={`mt-2 text-sm font-semibold ${promoFeedbackError?"text-red-700":"text-green-800"}`}>{promoFeedback}</p>}{promoApplied&&<p className="mt-1 text-sm font-bold text-green-800">{en?"Discount":"Скидка"}: −{format.format(promoDiscountCents/100)} · {en?"Estimated payable":"К оплате"}: {format.format(displayedPayableCents/100)}</p>}{mapSelections.length===0&&<p className="mt-2 text-xs text-gray-600">{en?"Select seats before applying your code.":"Выберите места перед применением промокода."}</p>}</div>}
       {adminFree&&<p role="status" className="rounded-lg bg-emerald-50 p-3 font-semibold text-emerald-900">
         {en?"Admin booking · All zones · Adults and children free":"Бронь организатора · Все зоны · Взрослые и дети бесплатно"}
         <button type="button" className="ml-3 underline" disabled={savingBooking} onClick={()=>{
          setPerformerCode("");setPerformerInput("");setPerformerUnlocked([]);setVenue(initialVenue);
          setMapSelections([]);setSeatAssignments({});setBookingConsent(false);setStep("seats");requestId.current=null;
         }}>{en?"Exit":"Выйти"}</button>
        </p>}
        {!adminFree&&event.id===NEW_YEARS_2026_EVENT_ID&&(step==="tickets"||step==="seats")&&<div className="w-full max-w-xs rounded-lg border border-black/15 bg-white p-3"><label className="block text-sm font-semibold">{en?"Performer access code (optional)":"Код доступа для артистов (необязательно)"}</label><div className="mt-2 flex gap-2"><input value={performerInput} onChange={e=>setPerformerInput(e.target.value.toUpperCase().trimStart())} placeholder={en?"Access code":"Код доступа"} className="min-w-0 flex-1 rounded-lg border px-3 py-2"/><button type="button" disabled={performerBusy||performerInput.trim().length<6} onClick={()=>void unlockPerformerTables()} className="rounded-lg bg-black px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">{en?"Apply":"Применить"}</button></div>{performerError&&<p role="alert" className="mt-2 text-sm text-red-700">{performerError}</p>}{performerUnlocked.length>0&&<p role="status" className="mt-2 text-sm font-semibold text-green-800">{en?"Reserved tables 22 and 23 unlocked. Choose your seats on the map.":"Зарезервированные столы открыты. Выберите места на схеме."}</p>}</div>}
       {step==="seats"&&<section aria-labelledby="seating-title" className="min-w-0 space-y-4">
         <button type="button" onClick={()=>setStep("tickets")} className="text-sm font-semibold underline">{en?"← Edit tickets":"← Изменить билеты"}</button>
         {availabilityError&&<p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-red-800">{en?"Seat availability cannot be verified. Please refresh before booking.":"Не удалось проверить доступность мест. Обновите страницу перед бронированием."}</p>}
         {seatFeedback&&<p role="status" className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm font-semibold">{seatFeedback}</p>}
          {tableBooking&&<div className="rounded-xl border border-[#f5a047] bg-white p-4"><h3 className="font-bold">{en?"Whole tables":"Целые столы"}</h3><p className="mt-1 text-sm">{en?"Choose enough table places for every adult. Children do not receive separately assigned seats in this mode.":"Выберите столы с достаточным количеством мест для всех взрослых. В этом режиме отдельные места для детей не назначаются."}</p><p className="mt-2 font-semibold">{en?"Available places for adults":"Мест для взрослых"}: {tableCapacity}/{adultTicketCount}</p>{!tableHasAdultCapacity&&<p role="status" className="mt-2 text-sm text-amber-800">{en?"Select additional tables before continuing.":"Выберите дополнительные столы для продолжения."}</p>}</div>}
          {step==="seats"&&!tableBooking&&<div className="rounded-xl border border-[#f5a047] bg-white p-4"><h3 className="font-bold">{en?"Assign a seat to each adult":"Выберите место для каждого взрослого"}</h3><p className="mt-1 text-sm text-gray-600">{en?"Select a name, then tap their numbered seat on the map.":"Выберите имя, затем нажмите на номер места на схеме."}</p><div className="mt-3 flex flex-wrap gap-2">{Array.from({length:adultTicketCount},(_,i)=>{const key=String(i);const assigned=selections.find(s=>seatAssignments[s.key]===key);return <button type="button" key={key} onClick={()=>{setActiveSeatGuest(key);setSeatFeedback("");}} className={`rounded-lg border px-3 py-2 text-sm font-semibold ${activeSeatGuest===key?"border-black bg-black text-white":assigned?"border-emerald-600 bg-emerald-50 text-emerald-900":"border-black/20 bg-[#fffaf1]"}`}>{guestInfo[key]?.name||`${en?"Adult":"Взрослый"} ${i+1}`}{assigned?` · ${assigned.label}/${assigned.seat} ✓`:" · +"}</button>})}</div><p className="mt-3 text-sm font-bold">{adultSeats}/{adultTicketCount} {en?"adult seats assigned":"мест для взрослых выбрано"}</p></div>}
         {step==="seats"&&seatsStillNeeded>0&&<p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold">{en?`Assign ${seatsStillNeeded} more adult ${seatsStillNeeded===1?"seat":"seats"} to continue.`:`Чтобы продолжить, выберите ещё ${seatsStillNeeded} ${seatsStillNeeded===1?"место":"места"} для взрослых.`}</p>}
         {step==="seats"&&seatsStillNeeded===0&&!tableBooking&&<p role="status" className="rounded-lg border border-green-300 bg-green-50 px-4 py-3 text-sm font-semibold">{en?"All adult seats assigned. You can continue below.":"Все взрослые рассажены. Можно переходить дальше."}</p>}
         {pricingIncomplete&&mapSelections.length>0&&<p role="status" className="rounded-lg border border-orange-300 bg-orange-50 px-4 py-3 text-sm">{en?`Price not set for table(s): ${tablesWithoutPrices.join(", ")||"ticket type"}. You can continue to the review preview, but payment and confirmed reservations remain unavailable.`:`Не указана цена за место для стола: ${tablesWithoutPrices.join(", ")||"тип билета"}. Вы можете продолжить проверку, но оплата и подтверждение брони пока недоступны.`}</p>}
         {!adminFree&&event.id===NEW_YEARS_2026_EVENT_ID&&!tableBooking&&mapSelections.length>0&&<div className="rounded-xl border border-amber-300 bg-amber-50 p-4" aria-live="polite">
          <h3 className="font-bold">{en?"Your selected seat prices":"Стоимость выбранных мест"}</h3>
          {discountQuoteLoading?<p className="mt-2 text-sm">{en?"Checking current discounts…":"Проверяем доступные скидки…"}</p>:
           discountQuoteError?<p role="alert" className="mt-2 text-sm text-red-800">{en?"Discount prices temporarily unavailable. Please refresh before payment.":"Цены со скидкой временно недоступны. Обновите страницу перед оплатой."}</p>:
           <>
            {automaticDiscountCents>0&&<p className="mt-1 text-sm font-semibold text-emerald-800">{discountQuote?.discount_type==="early_bird"?(en?"✓ Early-bird discount applied":"✓ Скидка за раннее бронирование применена"):(en?"✓ Group discount applied":"✓ Групповая скидка применена")}</p>}
            <div className="mt-2 space-y-2">
             {mapSelections.map(key=>{
              const original=selectedSeatPrice(key);
              const seatSaving=original===null?0:discountQuote?.discount_type==="early_bird"&&automaticDiscountCents>0?1000:discountQuote?.discount_type==="group"&&automaticDiscountCents>0?Math.floor(original*0.05):0;
              const table=venue?.tables.find(t=>t.id===key.split(":")[0]);
              return <div key={key} className="flex items-center justify-between gap-3 border-b border-amber-200 pb-2 text-sm">
               <span>{table?.label??(en?"Table":"Стол")} · {en?"Seat":"Место"} {key.split(":")[1]}</span>
               <span className="flex items-center gap-2 font-bold">{original===null?(en?"Price pending":"Цена уточняется"):seatSaving>0?<><s className="font-normal text-gray-500">{format.format(original/100)}</s><span className="text-emerald-800">{format.format((original-seatSaving)/100)}</span></>:format.format(original/100)}</span>
              </div>;
             })}
            </div>
            {automaticDiscountCents>0&&<div className="mt-3 flex justify-between gap-3 text-sm font-bold"><span>{en?"Total savings":"Общая скидка"}</span><span>−{format.format(automaticDiscountCents/100)}</span></div>}
            <p className="mt-2 text-xs text-gray-600">{en?"Discount availability is verified again at checkout.":"Наличие скидки повторно проверяется при оплате."}</p>
           </>}
         </div>}
         <h2 id="seating-title" className="text-xl font-bold">{event.seating_mode==="general_admission"?(en?"General admission":"Вход без закреплённых мест"):event.seating_mode==="tables"?(event.table_booking_mode==="individual_seats"?(en?"Seats at tables":"Места за столами"):(en?"Whole-table booking":"Бронирование столов")):(en?"Seating":"Рассадка")}</h2>
         {event.seating_mode!=="general_admission"&&venue&&(venue.tables.length>0||venue.features.length>0)?<CustomerVenueMap tables={venue.tables} features={venue.features} stage={venue.stage} mode={seatingMode} selectedKeys={mapSelections} unavailableKeys={unavailableSeats} onToggle={toggleMapSelection} zones={venue.zones} complimentary={adminFree} showEarlyBirdGuide={!adminFree&&event.id===NEW_YEARS_2026_EVENT_ID} />:event.seating_mode==="general_admission"?null:<div className="flex min-h-80 flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed border-black/20 bg-white p-6 text-center sm:min-h-[450px]">
            <div className="flex h-12 w-40 items-center justify-center rounded-lg bg-[#f5a047]/50 text-sm font-bold">{en?"Stage":"Сцена"}</div>
            <div className="grid grid-cols-3 gap-6 opacity-35" aria-hidden="true">
              {Array.from({length:9},(_,i)=><div key={i} className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-black/50 bg-[#fff2db]">○</div>)}
            </div>
            <p className="max-w-sm font-semibold">{event.seating_mode==="general_admission"?(en?"No reserved seat needed":"Выбор мест не требуется"):event.seating_mode==="tables"?(event.table_booking_mode==="individual_seats"?(en?"Seat selection will be available soon":"Выбор мест за столами скоро появится"):(en?"Table selection will be available soon":"Выбор целых столов скоро появится")):(en?"Venue map coming soon":"План зала скоро появится")}</p>
            <p className="max-w-sm text-sm text-gray-600">{en?"This is an illustration, not the real seating plan. Seat selection is not available yet.":"Схема выше — только иллюстрация, а не настоящая рассадка. Выбор конкретных мест пока недоступен."}</p>
         </div>}
       </section>}
     </div>}
   </div>
   <div className="fixed inset-x-0 bottom-0 z-40 border-t border-black/20 bg-white px-3 py-3 shadow-[0_-4px_20px_rgba(0,0,0,0.08)] sm:px-8">
     <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
       <div className="min-w-0">
         <p className="text-[11px] font-semibold text-gray-600 sm:text-xs">{privatePaymentTest?(en?"Private NZ$0.50 test · before payment":"Закрытый тест NZ$0.50 · до оплаты"):stripeSandboxEnabled?(en?"Sandbox estimate · not a ticket":"Тестовый расчёт · не билет"):(en?"Your receipt · Preview":"Ваш чек · Предпросмотр")}</p>
         <p className="text-xs text-gray-600">{en?"Adult-priced tickets":"Билеты по взрослому тарифу"}: {adultTicketCount} · {en?"Child tickets":"Детские билеты"}: {childTicketCount} · {tableBooking?(en?"Tables":"Столы"):(en?"Seats":"Места")}: {mapSelections.length}</p>
         <p className="text-xs text-gray-600">{en?"Admission":"Вход"}: {linePrice(ticketTotal)} · {en?"Reserved seats":"Места"}: {pricingIncomplete?(en?"Price pending":"Цена уточняется"):linePrice((tableBooking?tableTotal:seatTotal))}</p>
         <p className="text-xl font-black sm:text-2xl">{pricingIncomplete?(en?"Price pending":"Цена уточняется"):format.format(displayedPayableCents/100)}</p>
       </div>
       {step==="tickets"?<button type="button" disabled={!canContinueTickets||(igrisha&&!authReady)} onClick={()=>{setStep(needsSeats?"seats":igrisha?(signedIn?"review":"access"):"access");window.scrollTo({top:0,behavior:"smooth"})}} className="min-h-12 shrink-0 rounded-lg bg-black px-4 py-3 text-sm font-bold text-white disabled:opacity-45">{needsSeats?(en?"Choose seats →":"Выбрать места →"):(en?"Continue →":"Далее →")}</button>:
        step==="seats"?<button type="button" disabled={seatsStillNeeded>0||!tableHasAdultCapacity||mapSelections.length===0} onClick={()=>{setStep(igrisha?(signedIn?"review":"access"):"access");window.scrollTo({top:0,behavior:"smooth"})}} className="min-h-12 shrink-0 rounded-lg bg-black px-4 py-3 text-sm font-bold text-white disabled:opacity-45">{skipAccountStep?(en?"Continue to booking details →":"Далее: данные бронирования →"):(en?"Continue to sign in →":"Далее: вход →")}</button>:
         <span className="max-w-40 text-right text-xs text-gray-500">{privatePaymentTest?(en?"NZ$0.50 live test · not reserved yet":"Тест NZ$0.50 · место ещё не закреплено"):en?"Preview only · Not a reservation":"Предпросмотр · Не бронь"}</span>}
     </div>
   </div>
 </main>;
}
