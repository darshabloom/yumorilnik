import {createHash,createHmac} from "node:crypto";
import {NextRequest,NextResponse,after} from "next/server";
import {liveServices,NYE_EVENT_ID,checkoutSiteOrigin} from "@/lib/stripeLiveCheckout";
export const runtime="nodejs";export const dynamic="force-dynamic";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"private, no-store"}});

async function organiser(req:NextRequest){
 const bearer=req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
 if(!bearer)return null;
 const {db}=liveServices();
 const {data:{user}}=await db.auth.getUser(bearer);
 if(!user)return null;
 const {data:admin}=await db.from("admin_users").select("role").eq("user_id",user.id).maybeSingle();
 if(!admin||!["owner","admin"].includes(admin.role))return null;
 return {db,userId:user.id};
}

export async function GET(req:NextRequest){
 const admin=await organiser(req);
 if(!admin)return reply({error:"Sign in as an organiser to unlock all tables."},403);
 const {data:tables,error}=await admin.db.from("seating_tables")
  .select("id,label,shape,x,y,width,height,rotation_deg,seats_top,seats_bottom,seats_left,seats_right,table_price_cents,seat_price_cents,price_zone_id,is_active,seat_gap_top,seat_gap_right,seat_gap_bottom,seat_gap_left")
  .eq("event_id",NYE_EVENT_ID).eq("is_active",true);
 if(error||!tables?.length)return reply({error:"Seating unavailable"},503);
 return reply({valid:true,tables});
}

export async function POST(req:NextRequest){
 if(process.env.NEXT_PUBLIC_REAL_BOOKINGS_ENABLED!=="true")return reply({error:"Bookings are not open"},503);
 let origin:string;try{origin=checkoutSiteOrigin(req)}catch{return reply({error:"Unrecognised host"},403)}
 const incomingOrigin=req.headers.get("origin");
 if(incomingOrigin&&incomingOrigin!==origin)return reply({error:"Cross-site request rejected"},403);
 let body:Record<string,unknown>;
 try{const raw=await req.text();if(raw.length>64000)return reply({error:"Request too large"},413);body=JSON.parse(raw)}catch{return reply({error:"Invalid request"},400)}
 if(!body||body.p_event_id!==NYE_EVENT_ID||body.p_expected_amount_cents!==0||
    typeof body.p_client_request_id!=="string"||!uuid.test(body.p_client_request_id)||
    !Array.isArray(body.p_guests)||!Array.isArray(body.p_tickets)||!Array.isArray(body.p_selections))
  return reply({error:"Invalid booking"},400);
 try{
  const admin=await organiser(req);
  if(!admin)return reply({error:"Sign in as an organiser to confirm."},403);
  const key=process.env.SUPABASE_SECRET_KEY??process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!key)throw Error("Missing configuration");
  const input={
   p_admin_id:admin.userId,p_client_request_id:body.p_client_request_id,
   p_tickets:body.p_tickets,p_guests:body.p_guests,p_selections:body.p_selections
  };
  const token=createHmac("sha256",key).update("admin-booking-v1:"+JSON.stringify(input)).digest("hex");
  const {data,error}=await admin.db.rpc("issue_admin_booking",{
   ...input,p_token_hash:createHash("sha256").update(token).digest("hex")
  });
  if(error||data?.state!=="confirmed")
   return reply({error:"Could not confirm. Check guest details and seat availability."},409);
  if(data.booking_id&&process.env.BOOKING_EMAILS_ENABLED==="true"&&process.env.BOOKING_EMAIL_PROCESSOR_SECRET){
   const bookingId=String(data.booking_id),secret=process.env.BOOKING_EMAIL_PROCESSOR_SECRET;
   after(async()=>{try{await fetch(origin+"/api/internal/send-booking-confirmations",{
    method:"POST",headers:{"Authorization":"Bearer "+secret,"Content-Type":"application/json"},
    body:JSON.stringify({bookingId}),cache:"no-store",signal:AbortSignal.timeout(45000)
   })}catch(e){console.error("Complimentary confirmation dispatch failed",e instanceof Error?e.message:"unknown")}});
  }
  return reply({state:"confirmed",reference:data.reference,url:"/booking/complete?complimentary_token="+token});
 }catch(e){console.error("Complimentary checkout failed",e instanceof Error?e.message:"unknown");return reply({error:"Complimentary checkout temporarily unavailable"},503)}
}