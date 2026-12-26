import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {timingSafeEqual} from "node:crypto";
import * as helpers from "../lib/crossSiteTicketVerification.ts";
const NYE_EVENT_ID="fixture-event";
const secret="synthetic-test-secret-over-32-characters";
const env={CROSS_SITE_TICKET_VERIFY_SECRET:secret,SUPABASE_URL:"https://vzzabkviwyarrdkevqco.supabase.co",SUPABASE_SECRET_KEY:"dummy-fixture-only"};
const NextResponse={json:(body,opts)=>({body,status:opts.status})};
const src=readFileSync(new URL("../app/api/internal/validate-paid-ticket/route.ts",import.meta.url),"utf8").replace(/^import[^\n]*\n/gm,"").replace(/^export /gm,"");
const compiled=stripTypeScriptTypes(src)+"\nreturn POST;";
function setup({allowed=true,limitError=null,status="confirmed",paid="paid",email="guest@example.invalid",child=false,gift=null}={}){
 const seen=[];
 const db={rpc:async(name,keys)=>{seen.push("limit");assert.equal(name,"consume_cross_site_ticket_attempt");assert.match(keys.p_email_key,/^[a-f0-9]{64}$/);return {data:allowed,error:limitError};},from(name){
  seen.push(name);
  const rows={bookings:{id:"fixture",status},booking_live_checkouts:{state:paid,stripe_session_id:"cs_live_fixture",stripe_payment_intent_id:"pi_fixture"},booking_guests:[{category:child?"child":"adult",email,is_child_with_adult_seat:false}],complimentary_bookings:gift};
  return {select(){return this;},eq(){return this;},maybeSingle:async()=>({data:rows[name]}),then(resolve){return Promise.resolve({data:rows[name]}).then(resolve);}};
 }};
 const bindings={timingSafeEqual,NextResponse,NYE_EVENT_ID,...helpers,process:{env},createClient:()=>{seen.push("client");return db;}};
 const POST=new Function(...Object.keys(bindings),compiled)(...Object.values(bindings));
 return {POST,seen};
}
const req=(ref="Y-01234",email="guest@example.invalid",eventId=NYE_EVENT_ID,key=secret)=>({headers:new Headers({authorization:"Bearer "+key}),text:async()=>JSON.stringify({eventId,reference:ref,email})});
test("authorisation and event checked before database access",async()=>{
 const {POST,seen}=setup();assert.equal((await POST(req("Y-01234","guest@example.invalid",NYE_EVENT_ID,"wrong"))).status,401);
 assert.equal((await POST(req("Y-01234","guest@example.invalid","wrong-event"))).body.valid,false);
 assert.deepEqual(seen,[]);
});
test("legacy, compact and long references use matching paid adult eligibility",async()=>{
 for(const ref of ["Y-01234","NY27-KF27","YMR-ABCDE-12345"]){
  const {POST,seen}=setup();assert.equal((await POST(req(ref))).body.valid,true);
  if(helpers.isCompactTicketReference(ref))assert.deepEqual(seen.slice(0,3),["client","limit","bookings"]);
  else assert.deepEqual(seen.slice(0,2),["client","bookings"]);
 }
});
test("quota denial and limiter errors fail closed before booking lookup",async()=>{
 const a=setup({allowed:false});assert.equal((await a.POST(req())).status,429);assert.deepEqual(a.seen,["client","limit"]);
 const b=setup({allowed:null,limitError:{message:"fixture unavailable"}});assert.equal((await b.POST(req())).status,503);assert.deepEqual(b.seen,["client","limit"]);
});
test("wrong email, cancelled, refunded, child and revoked comp remain invalid",async()=>{
 for(const opts of [{email:"other@example.invalid"},{status:"cancelled"},{paid:"refunded"},{child:true},{paid:"unpaid",gift:{revoked_at:"fixture-revoked"}}]){
  const {POST}=setup(opts);assert.equal((await POST(req())).body.valid,false);
 }
 const {POST}=setup({paid:"unpaid",gift:{revoked_at:null}});assert.equal((await POST(req())).body.valid,true);
});
