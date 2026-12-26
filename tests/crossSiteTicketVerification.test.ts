import test from "node:test";
import assert from "node:assert/strict";
import {isYumorilnikTicketReference as valid,isCompactTicketReference as compact,ticketAttemptKeys,ticketEligibility as eligible} from "../lib/crossSiteTicketVerification.ts";
const paid={state:"paid",stripe_session_id:"cs_live_fixture",stripe_payment_intent_id:"pi_fixture"};
const adult={category:"adult",is_child_with_adult_seat:false,email:" guest@example.invalid "};
const email="guest@example.invalid";
test("issued reference formats and compact protection",()=>{
 for(const r of ["Y-01234","NY27-KF27","YMR-ABCDE-12345"])assert.equal(valid(r),true);
 for(const r of ["Y-1234","Y-123456","Y-ABC12","NY27-KF2","YMR-A","Y-01234\nBAD",""])assert.equal(valid(r),false);
 assert.equal(compact("Y-01234"),true);assert.equal(compact("NY27-KF27"),true);assert.equal(compact("YMR-ABCDE-12345"),false);
});
test("paid live confirmed adult matches; cancelled, unpaid, wrong email and child reject",()=>{
 assert.equal(eligible("confirmed",paid,null,[adult],email),true);
 for(const status of ["cancelled","pending","refunded"])assert.equal(eligible(status,paid,null,[adult],email),false);
 assert.equal(eligible("confirmed",{...paid,state:"refunded"},null,[adult],email),false);
 assert.equal(eligible("confirmed",{...paid,stripe_session_id:"cs_test_fixture"},null,[adult],email),false);
 assert.equal(eligible("confirmed",{...paid,stripe_payment_intent_id:null},null,[adult],email),false);
 assert.equal(eligible("confirmed",paid,null,[adult],"other@example.invalid"),false);
 assert.equal(eligible("confirmed",paid,null,[{...adult,category:"child"}],email),false);
 assert.equal(eligible("confirmed",paid,null,[{...adult,is_child_with_adult_seat:true}],email),false);
});
test("valid complimentary adult accepted; revoked gift alone rejected",()=>{
 assert.equal(eligible("confirmed",null,{revoked_at:null},[adult],email),true);
 assert.equal(eligible("confirmed",null,{revoked_at:"2026-12-20"},[adult],email),false);
 assert.equal(eligible("confirmed",null,{revoked_at:null},[adult],"other@example.invalid"),false);
});
test("independent keyed email and reference buckets resist switching one input",()=>{
 const k="synthetic-local-key-do-not-use-in-production", event="fixture-event";
 const a=ticketAttemptKeys(k,event,"Y-01234",email);
 const b=ticketAttemptKeys(k,event,"Y-01235",email);
 const c=ticketAttemptKeys(k,event,"Y-01234","other@example.invalid");
 assert.equal(a.p_email_key,b.p_email_key);assert.notEqual(a.p_reference_key,b.p_reference_key);
 assert.equal(a.p_reference_key,c.p_reference_key);assert.notEqual(a.p_email_key,c.p_email_key);
 assert.match(a.p_email_key,/^[a-f0-9]{64}$/);assert.match(a.p_reference_key,/^[a-f0-9]{64}$/);
 assert.notDeepEqual(a,ticketAttemptKeys(k,"other-event","Y-01234",email));
});
