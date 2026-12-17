import assert from "node:assert/strict";
import {queueVendorInvitation as submit,respondVendorInvitation as respond} from "../base44/shared/vendorInvitationAlerts.ts";
const org={id:'org'},staff={id:'staff',is_verified:true,email:'staff@example.org'},vendor={id:'vendor'},manager={id:'manager'};
const db={
  User:[staff], VendorAccount:[{id:'host',owner_user_id:'org',business_name:'Test host'},{id:'target',owner_user_id:'vendor',business_name:'Test vendor'},{id:'manorg',owner_user_id:'manager',business_name:'Manager'}],
  VendorAuthorizedUser:[{id:'access',created_by_id:'org',vendor_account_id:'host',status:'pending',added_by_owner_user_id:'org',authorized_email:'staff@example.org'}],
  VendorEvent:[{id:'event',organizer_business_id:'host',status:'active',title:'Vendor event'}],
  EventVendorInvite:[{id:'invite',created_by_id:'org',vendor_business_id:'target',vendor_user_id:'vendor',status:'invited',event_id:'event'}],
  EventCollaborator:[{id:'collab',created_by_id:'org',organization_id:'target',invited_by_user_id:'org',status:'pending',event_id:'event'},{id:'managed',created_by_id:'org',organization_id:'manorg',invited_by_user_id:'org',status:'accepted',event_id:'event',role:'vendor_manager'}],
  EventVendorRequest:[{id:'application',event_id:'event',created_by_id:'service_test',vendor_business_id:'target',vendor_user_id:'vendor',status:'pending'}],Notification:[],
};
const match=(r,q)=>Object.entries(q).every(([k,v])=>k==='$or'?v.some(a=>match(r,a)):v&&typeof v==='object'?v.$exists===(k in r):r[k]===v)
let fail=false;
const e=Object.fromEntries(Object.entries(db).map(([key,items])=>[key,{
 filter:async q=>structuredClone(items.filter(i=>match(i,q))),create:async data=>{
 if (fail)throw Error('simulate');
 const saved={id:'item'+items.length,created_by_id:'service_test',...data};items.push(saved);return saved},
 updateMany:async (q,d)=>{const rows=items.filter(i=>match(i,q));for(const item of rows){Object.assign(item,d.$set);for(const k in d.$unset)delete item[k]};return {updated:rows.length}},
 update:async(id,d)=>Object.assign(items.find(i=>i.id===id),d)
}]));
const latest=()=>db.Notification.at(-1);
assert.equal(await submit(e,staff,'access','access'),false);
assert.equal(await submit(e,org,'access',{id:'access'}),false);
assert.equal(await submit(e,org,'forged','access'),false);
assert.equal(await submit(e,org,'event','invite',{target:'fake'}),true);
assert.equal(latest().user_id,'vendor');assert.equal(latest().type,'vendor_event_invite');assert.equal(latest().deep_link,'/Notifications');
assert.equal(await respond(e,org,latest().id,'accept'),false);
let vid=latest().id;assert.equal(await respond(e,vendor,vid,'accept'),true);
assert.equal(await respond(e,vendor,vid,'accept'),false);
assert.equal(latest().user_id,'org');assert.equal(latest().type,'vendor_event');assert.equal(db.EventVendorInvite[0].status,'pending_setup')
assert.equal(await submit(e,org,'access','access'),true);assert.equal(latest().user_id,'staff');assert.deepEqual(latest().delivery_methods,['push','bell']);
assert.equal(await respond(e,vendor,latest().id,'accept'),false);
assert.equal(await respond(e,staff,latest().id,'accept'),true);
assert.equal(db.VendorAuthorizedUser[0].status,'accepted')
assert.equal(await submit(e,vendor,'collaborator','collab'),false);
let n=db.Notification.length;
await Promise.all([submit(e,org,'collaborator','collab'),submit(e,org,'collaborator','collab')]);assert.equal(db.Notification.length,n+1);
assert.equal(latest().user_id,'vendor');assert.equal(latest().type,'event_collaboration_invite');assert.ok(latest().deep_link.includes('collabInvite=collab'));
db.EventCollaborator[0].status='declined';assert.equal(await submit(e,vendor,'collaborator','collab'),true);assert.equal(latest().user_id,'org');assert.equal(latest().type,'event_collaboration_declined');
assert.equal(await submit(e,staff,'request','application'),false);
fail=true;await assert.rejects(submit(e,vendor,'request','application'));fail=false;
assert.equal(await submit(e,vendor,'request','application'),true);assert.equal(latest().user_id,'org');
db.EventVendorRequest[0].status='approved';assert.equal(await submit(e,staff,'request','application'),false);
assert.equal(await submit(e,manager,'request','application'),true);assert.equal(latest().user_id,'vendor');assert.equal(latest().title,'Vendor request approved');
db.VendorAuthorizedUser.push({id:'noacct',created_by_id:'org',vendor_account_id:'host',status:'pending',added_by_owner_user_id:'org',authorized_email:'none@example.org'})
assert.equal(await submit(e,org,'access','noacct'),true);assert.deepEqual(latest().delivery_methods,['bell']);assert.equal(latest().user_email,'none@example.org');
console.log('PASS vendor access, invites, events, responses, authorization, lookup, retries, deduplication and verified-only targets')
