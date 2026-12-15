import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {widgetAction} from "../../../base44/shared/widgetTest.ts";
import {apk,digest} from "../../../base44/shared/widgetPackage.ts";
import {HOUR, readWidgetTime, nextClosingTime} from "../widgetTime.js";

const now = Date.parse("2026-12-14T12:15:00-08:00");
const admin = {id:"primary",role:"master"};
const other = {id:"other",role:"admin"};
const start = {action:"start",lat:35,lng:-119,hours:3,confirmed:true};
function api() {
  const rows = new Map();
  let counter = 0;
  const records = {
    filter:async q => [...rows.values()].filter(s=>s.tester===q.tester).reverse(),
    create:async item => {
      const id = String(++counter);
      rows.set(id,{id,...item});
      return rows.get(id);
    },
    delete:async id => rows.delete(id),
    update:async (id,changes) => Object.assign(rows.get(id),changes),
  };
  const run=(body,who=admin,at=now)=>widgetAction(who,body,records,{apk,digest},at);
  return {rows,run};
}

test("Guest and ordinary accounts cannot access the download or private data",async()=>{
  const {run,rows} = api();
  for(const user of [null,{id:"not-admin",role:"user"},{role:"master"}])
    for(const action of ["download","start","status","pause","resume","end"])
      assert.equal((await run({...start,action,role:"master"},user)).status,403);
  assert.equal(rows.size,0);
});

test("The admin download contains the packaged build with the expected digest",async()=>{
  const result=await api().run({action:"download"});
  const bytes=Buffer.from(result.body.apk,"base64");
  assert.equal(bytes.subarray(0,2).toString(),"PK");
  assert.equal(createHash("sha256").update(bytes).digest("hex"),result.body.digest);
});

test("Duration starts on confirmation and links never set the account or coordinates",async()=>{
  for(const hours of [1,2,3,4]){
    const {run}=api();
    const choice=readWidgetTime(new URLSearchParams("hours="+hours+"&lat=125&user=no"),now);
    assert.deepEqual(choice,{hours,end:null});
    const {body}=await run({...start,hours});
    assert.equal(body.stop.end,now+hours*HOUR);
    assert.equal(body.stop.start,now);
    assert.equal(body.stop.status,"live");
  }
});
test("An exact closing time stays fixed and expires without rollover",async()=>{
  const {run,rows}=api();
  const endAt=now+HOUR;
  const selected=readWidgetTime(new URLSearchParams("endAt="+endAt),now);
  assert.equal(selected.end,endAt);
  const {body}=await run({...start,hours:null,endAt},admin,now+10000);
  assert.equal(body.stop.end,endAt);
  assert.equal((await run({action:"status"},admin,endAt)).body.stop,null);
  assert.equal(rows.size,0);
  assert.equal(readWidgetTime(new URLSearchParams("endAt="+endAt),endAt).end,null);
  const late=new Date(2026,11,14,23,10).getTime();
  assert.equal(nextClosingTime("00:10",late),late+HOUR);
});
test("Missing confirmation, bogus location, stale or contradictory time fail closed",async()=>{
  const {run,rows}=api();
  for(const bad of [{lat:null},{lng:190},{lat:-95},{lat:"35"},{hours:0},{hours:8},{hours:1.5},
    {confirmed:false},{hours:null},{endAt:now+HOUR},{hours:null,endAt:now-1},{hours:null,endAt:now+4*HOUR+1}])
    assert.equal((await run({...start,...bad})).status,400);
  assert.equal(rows.size,0);
});
test("Stops belong to one signed-in admin, including pause, resume and removal",async()=>{
  const {run,rows}=api();
  const {stop}= (await run({...start,tester:other.id})).body;
  const id=stop.id;
  assert.equal((await run({action:"status",id},other)).body.stop,null);
  for(const action of ["pause","resume","end"]) assert.equal((await run({action,id},other)).status,409);
  assert.equal((await run(start)).status,409);
  assert.equal((await run({action:"pause",id})).body.stop.status,"paused");
  const resumed=(await run({action:"resume",id,hours:4},admin,now+HOUR)).body.stop;
  assert.equal(resumed.status,"live");
  assert.equal(resumed.end,stop.end);
  assert.equal((await run({action:"end",id})).body.stop,null);
  assert.equal(rows.size,0);
  assert.equal((await run({action:"resume",id})).status,409);
});
test("No public table or public action is used and all direct data access is closed",()=>{
  const schema=JSON.parse(readFileSync(new URL("../../../base44/entities/VendorWidgetTestStop.jsonc",import.meta.url)));
  assert.deepEqual(schema.rls,{create:false,read:false,update:false,delete:false});
  const code=readFileSync(new URL("../../../base44/functions/vendorWidget/entry.ts",import.meta.url),"utf8");
  assert.deepEqual(code.match(/entities\.\w+/g),["entities.VendorWidgetDevice","entities.VendorWidgetTestStop"]);
});

import { businesses, deviceOwner } from "../../../base44/shared/widgetBusinesses.ts";
test("Widget offers owned and accepted businesses only",async()=>{
  const user={id:"a",email:"a@example.com"};
  const org={owner_user_id:"b",business_name:"Cafe"};
  const entities={
    VendorAccount:{filter:async()=>[{...org,id:"one",owner_user_id:"a"}, {...org,id:"two"}, {...org,id:"three"}, {...org,id:"four",owner_user_id:"a",is_active:false}]},
    VendorAuthorizedUser:{filter:async()=>[{vendor_account_id:"two",status:"accepted",created_by_id:"b"}]}
  };
  assert.deepEqual((await businesses(user,entities)).map(b=>b.id),["one","two"]);
});
test("A device must match an active admin connection",async()=>{
  const secret=crypto.randomUUID()+crypto.randomUUID();
  const digest=createHash("sha256").update(secret).digest("hex");
  const records={VendorWidgetDevice:{filter:async q=>q.digest===digest?[{tester:admin.id,expires:now+1}]:[]},User:{filter:async()=>[admin]}};
  assert.equal(await deviceOwner(secret,records,now),admin);
  assert.equal(await deviceOwner(secret,records,now+1),null);
  assert.equal(await deviceOwner(crypto.randomUUID()+crypto.randomUUID(),records,now),null);
});
test("Device can only use authorized business identity, cannot pair itself or download",async()=>{
  const code=readFileSync(new URL("../../../base44/functions/vendorWidget/entry.ts",import.meta.url),"utf8");
  const handler=Function("createClientFromRequest","businesses","deviceOwner","widgetAdmin","widgetAction","apk","digest",
   code.replace(/^import .*$/gm,"").replace("export default","return"))(
   ()=>({asServiceRole:{entities:{}}}),async()=>[{id:"allowed",name:"Store"}],async()=>admin,
   u=>u===admin,async(u,body,table,bundle,time,selected)=>({body:selected,status:200}),"","");
  const invoke=body=>handler(new Request("https://example.com",{method:"POST",headers:{"X-Widget-Device":"test"},body:JSON.stringify(body)}));
  for(const action of ["authorize","pair","download","disconnect","status"]) assert.equal((await invoke({action})).status,403);
  assert.equal((await invoke({action:"start",businessId:"other"})).status,403);
  assert.deepEqual(await (await invoke({action:"start",businessId:"allowed",name:"wrong"})).json(),{id:"allowed",name:"Store"});
});

import {loginGrant} from "../../../base44/shared/widgetBusinesses.ts";
test("Yardit sign-in authorizes only the requesting app with the local return value",async()=>{
  const secret=crypto.randomUUID()+crypto.randomUUID();
  const challenge=createHash("sha256").update(secret).digest("hex");
  const grant=await loginGrant(challenge);
  assert.equal(await loginGrant("bad"),null);
  const records={VendorWidgetDevice:{filter:async q=>q.digest===grant.digest?[{tester:admin.id,expires:now+1}]:[]},User:{filter:async()=>[admin]}};
  assert.equal(await deviceOwner(secret+grant.salt,records,now),admin);
  assert.equal(await deviceOwner(secret,records,now),null);
  assert.equal(await deviceOwner(secret+challenge,records,now),null);
  assert.equal(await deviceOwner(crypto.randomUUID()+crypto.randomUUID()+grant.salt,records,now),null);
  assert.equal(await deviceOwner(secret+grant.salt,records,now+1),null);
});
