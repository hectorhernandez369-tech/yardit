import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {Buffer} from "node:buffer";
const src=readFileSync(new URL("../../../base44/shared/vendorFlyer.ts",import.meta.url));
const {vendorFlyer}=await import("data:text/javascript;base64,"+Buffer.from(src).toString("base64"));
const day=86400000, now=1797360000000;
const staff={id:"staff",is_verified:true,email:"staff@example.test"};
const owner={id:"owner",is_verified:true,email:"owner@example.test",full_name:"Test Owner"};
const business={business_name:"Cedar Coffee",business_category:"Food Truck",owner_email:"  Owner@Example.Test ",
  business_city:"Lindsay",description:"Fresh coffee",phone:"555-0100",website:"example.test",vendor_tier:"growth"};
function entity(rows=[]){
  const find=q=>rows.filter(r=>Object.entries(q).every(([k,v])=>{
    if(v?.$in)return v.$in.includes(r[k]);
    if(v?.$gt!==undefined)return r[k]>v.$gt;
    if(v?.$lte!==undefined)return r[k]<=v.$lte;
    return r[k]===v;
  }));
  return {
    rows,
    async filter(q,sort,limit=500,skip=0){return structuredClone(find(q).slice(skip,skip+limit));},
    async create(value){const item={id:"row"+rows.length,...value};rows.push(item);return structuredClone(item);},
    async update(id,values){Object.assign(find({id})[0],values);},
    async updateMany(q,patch){
      const items=find(q);
      for(const item of items){
        Object.assign(item,patch.$set);
        for(const [k,v] of Object.entries(patch.$inc||{}))item[k]+=v;
      }
      return {updated:items.length};
    },
  };
}
function setup(){
  const db={AdminProfile:entity([{user_id:staff.id,email:staff.email,is_active:true,role_label:"master"}]),
    VendorFlyerInvite:entity(),VendorAccount:entity(),VendorAccountIdentityReservation:entity()};
  const call=(user,action,values={},t=now)=>vendorFlyer(user,{action,...values},db,t);
  const issue=async (values={})=>(await call(staff,"issue",{business:{...business,...values}})).body;
  const claim=async ({code,invitation},t=now)=>call(owner,"claim",{code,id:invitation.id,revision:invitation.revision,confirmed:true},t);
  return {db,call,issue,claim};
}
test("only active verified masters or delegated admins can issue",async()=>{
  const {call,db}=setup();
  assert.equal((await call(owner,"issue",{business})).status,403);
  const p=db.AdminProfile.rows[0];
  p.role_label="basic";
  assert.equal((await call(staff,"issue",{business})).status,403);
  p.capabilities=["vendors.flyers"];
  assert.equal((await call(staff,"issue",{business})).status,200);
  p.is_active=false;
  assert.equal((await call(staff,"list")).status,403);
});
test("draft remains private, tracker omits code and digest, scopes staff",async()=>{
  const {db,issue,call}=setup();
  const x=await issue();
  assert.match(x.code,/^\d{3}-\d{3}$/);
  assert.equal(x.invitation.expires,now+30*day);
  assert.equal(db.VendorAccount.rows.length,0);
  assert.ok(!JSON.stringify(db.VendorFlyerInvite.rows).includes(x.code));
  const list=await call(staff,"list");
  assert.equal(list.body.invitations.length,1);
  assert.doesNotMatch(JSON.stringify(list.body),/digest|retired|code/);
  db.AdminProfile.rows.push({user_id:owner.id,email:owner.email,is_active:true,role_label:"basic",capabilities:["vendors.flyers"]});
  assert.equal((await call(owner,"list")).body.invitations.length,0);
  assert.equal((await call(owner,"replace",x.invitation)).status,409);
});
test("no public account access or preview for a mismatched or unverified login",async()=>{
  const {call,issue,claim}=setup();const x=await issue();
  for(const user of [null,staff,{...owner,is_verified:false},{...owner,is_verified:undefined},{...owner,email_verified:false}]){
    const r=await call(user,"preview",{code:x.code,email:owner.email});
    assert.ok(r.status>=400);assert.equal(r.body.business,undefined);
  }
  assert.equal((await call(owner,"preview",{code:"000000"})).status,400);
  assert.equal((await claim(x)).status,200);
});
test("confirmation is explicit, prefilled, free, and cannot be replayed",async()=>{
  const {db,call,issue,claim}=setup();const x=await issue();
  const preview=await call(owner,"preview",{code:x.code.replace("-","")});
  assert.equal(preview.body.business.business_name,business.business_name);
  assert.equal(preview.body.business.website,"https://example.test/");
  assert.equal((await call(owner,"claim",{...x.invitation,code:x.code})).status,409);
  assert.equal(db.VendorAccount.rows.length,0);
  assert.equal((await claim(x)).status,200);
  assert.equal((await claim(x)).status,400);
  const a=db.VendorAccount.rows[0];
  assert.equal(a.owner_user_id,owner.id);assert.equal(a.owner_email,owner.email);
  assert.equal(a.vendor_tier,"free");assert.equal(a.current_vendor_pins,0);
  assert.equal(a.business_city,"Lindsay");
  assert.equal((await call(staff,"list")).body.invitations[0].status,"claimed");
  assert.equal((await call(staff,"replace",x.invitation)).status,409);
});
test("expiration boundary, replacement and stale review",async()=>{
  const {call,issue,claim}=setup();const x=await issue();
  assert.equal((await call(owner,"preview",x,now+30*day-1)).status,200);
  assert.equal((await claim(x,now+30*day)).status,400);
  assert.equal((await call(staff,"list",{},now+30*day)).body.invitations[0].status,"expired");
  const y=(await call(staff,"replace",x.invitation,now+31*day)).body;
  assert.notEqual(x.code,y.code);
  assert.equal((await claim(x,now+31*day)).status,400);
  assert.equal((await claim({...x,code:y.code},now+31*day)).status,409);
  assert.equal((await claim(y,now+31*day)).status,200);
});
test("concurrent claim submissions create one account",async()=>{
  const {issue,claim,db}=setup();const x=await issue();
  const results=await Promise.all([claim(x),claim(x),claim(x)]);
  assert.equal(results.filter(r=>r.status===200).length,1);
  assert.equal(db.VendorAccount.rows.length,1);
});
test("a concurrent replacement and claim cannot both win",async()=>{
  const {call,issue,claim}=setup();const x=await issue();
  const results=await Promise.all([call(staff,"replace",x.invitation),claim(x)]);
  assert.equal(results.filter(r=>r.status===200).length,1);
});
test("rate limiting is temporary and a failed attempt never burns the code",async()=>{
  const {issue,claim,call}=setup();const x=await issue();
  for(let i=0;i<8;i++)await call(owner,"preview",{code:"000000"});
  assert.equal((await claim(x)).status,429);
  assert.equal((await claim(x,now+600001)).status,200);
});
test("prevent duplicate invitations but allow multiple businesses",async()=>{
  const {db,issue,claim}=setup();const a=await issue();
  assert.ok((await issue({business_name:"cedar COFFEE"})).error);
  const b=await issue({business_name:"Cedar Snacks"});
  assert.notEqual(a.code,b.code);
  await claim(b);await claim(a);
  assert.equal(db.VendorAccount.rows.length,2);
  assert.ok((await issue()).error);
});
test("recover lost writes without creating duplicate accounts or reservations",async()=>{
  const {db,issue,claim}=setup();const x=await issue();
  const save=db.VendorAccount.create;
  db.VendorAccount.create=async()=>{throw Error("before create");};
  await assert.rejects(claim(x),/before create/);
  db.VendorAccount.create=async r=>{await save(r); throw Error("response lost");};
  await assert.rejects(claim(x),/response lost/);
  db.VendorAccount.create=save;
  assert.equal((await claim(x)).status,200);
  assert.equal(db.VendorAccount.rows.length,1);
  assert.equal(db.VendorAccountIdentityReservation.rows.length,2);
});
test("reject invalid business fields",async()=>{
  const {issue}=setup();
  for(const values of [{website:"javascript:alert(1)"},{business_name:""},{owner_email:"blank"},{description:"x".repeat(501)}]){
    assert.ok((await issue(values)).error);
  }
});
