// Offline regression suite. Run with Node 24: node tests/phone-notifications.mjs
// Mock the platform and providers before importing the actual edge handlers.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DEVELOPER_USER_ID as id } from '../base44/shared/developerAccess.ts';
import { allowsPush, pushMethods, notificationType } from '../base44/shared/notificationRouting.ts';
import { NOTIFICATION_REGISTRY } from '../src/lib/notificationRegistry.js';
import { readFileSync } from 'node:fs';

let actor, accepted=true, webOK=true;
const phone=[], web=[];
globalThis.fetch = async (_url, options) => {
  web.push(JSON.parse(options.body));
  return Response.json(webOK ? {id:'simulated'} : {errors:['rejected']});
};
globalThis.Deno = { env:{get:()=> 'offline'}, serve: handler => { globalThis.handler=handler; } };
globalThis.mockClient = () => ({auth:{me:async()=>actor},asServiceRole:{entities,integrations:{
  Core:{SendPushNotification:async payload=>{phone.push(payload);return {success:accepted}}}
}}});
registerHooks({resolve(specifier,context,next) {
  const module = specifier.startsWith('npm:@base44/sdk@') ? 'export const createClientFromRequest=globalThis.mockClient' :
    specifier.startsWith('npm:uuid@') ? 'export const v5=s=>s' : null;
  if (!module) return next(specifier,context);
  return {shortCircuit:true,url:'data:text/javascript,'+encodeURIComponent(module)};
}});
async function load(name) {
  await import('../base44/functions/'+name+'/entry.ts');
  return globalThis.handler;
}
const queue=await load('notifyVendorCheckInPush');
const send=await load('deliverNotificationPush');
const self=await load('testPhoneAlert');
const admin=await load('sendAdminTestPush');
const digest=await load('sendDailyNearbyListingSummary');
const open=await load('sendListingOpenNotifications');
const announcement=await load('sendLaunchPushAlert');
const moderation=await load('notifyListingModeration');
const report=await load('createCaseFromReport');
const welcome=await load('notifyAccountActivity');

for(const [type, spec] of Object.entries(NOTIFICATION_REGISTRY)) {
  assert.equal(pushMethods({}, type).includes('push'), spec.status==='active' && spec.delivery_methods.includes('push'), type);
  assert.equal(allowsPush(type, {push_enabled:false}), false, type);
}
for(const [before,after] of [['join_response_accept','join_request_accepted'],['join_response_deny','join_request_denied']]) {
  assert.equal(notificationType(before),after);
  assert.equal(allowsPush(after,{push_enabled:true, approval_alerts_push_enabled:false}),false);
}
assert.equal(pushMethods({delivery_methods:['push']}, 'unrecognized').length,0);
const schedule=JSON.parse(readFileSync(new URL('../base44/workflows/Daily Nearby Listings Summary Push.jsonc', import.meta.url))).trigger.config;
assert.equal(schedule.timezone,'America/Los_Angeles');
assert.equal(schedule.cron_expression,'0 5 * * *');
const realDate=Date;
let time=Date.parse('2026-12-17T13:00:00Z');
globalThis.Date=class extends realDate {
  constructor(...args){super(...(args.length ? args : [time]))}
  static now(){return time}
};
const owner={id,role:'master'}
const user={id:'u',primary_address_verified:true,primary_latitude:36,primary_longitude:-119}
const stop={id:'s',created_by_id:'o',vendor_pin_id:'p',vendor_account_id:'v',status:'live',checkin_latitude:36,checkin_longitude:-119,checkin_start_time:new Date(Date.now()-30000).toISOString(),checkin_end_time:new Date(Date.now()+3600000).toISOString()}
const pref={id:'r',user_id:'u',push_enabled:true,native_push_enabled:true,vendor_near_me_push_enabled:true}
const follow={user_id:'u',vendor_account_id:'v',is_following:true,subscription_enabled:true}
const db={Report:[],Case:[],UserActivityLog:[],TicketAction:[],SupportTicket:[],AdminInboxItem:[],Listing:[],SavedListing:[],VendorAuthorizedUser:[],AdminProfile:[{user_id:id,role_label:'master',is_active:true}],AppSetting:[],VendorAccount:[{id:'v',owner_user_id:'o',business_name:'Sample'}],VendorPin:[{id:'p',vendor_account_id:'v'}],VendorPinCheckIn:[stop],User:[user,owner,{...user,id:'far',primary_latitude:23},{...user,id:'o'}],NotificationPreference:[pref,{...pref,user_id:'far'},{...pref,user_id:'o'}],VendorNotificationSubscription:[follow],Notification:[],PushNotificationDeliveryLog:[],PushSubscription:[]}
const match=(r,q)=>Object.entries(q).every(([k,v])=>k==='$or'?v.some(a=>match(r,a)):k==='$and'?v.every(a=>match(r,a)):v&&typeof v==='object'?Object.entries(v).every(([op,z])=>({$exists:(k in r)===z,$lt:r[k]<z,$gt:r[k]>z,$lte:r[k]<=z,$ne:r[k]!==z,$in:Array.isArray(z)&&z.includes(r[k])})[op]):r[k]===v)
const entities=Object.fromEntries(Object.entries(db).map(([name,rows])=>[name,{
 filter:async (q,o)=>{let items=structuredClone(rows.filter(r=>match(r,q)));return o?.limit?{items}:items},
 create:async p=>{const a={...p,created_by_id:'service_test',id:'n'+rows.length};rows.push(a);return a},
 updateMany:async (q,d)=>{const hit=rows.filter(r=>match(r,q));for(const r of hit){Object.assign(r,d.$set);for(const k of Object.keys(d.$unset||{}))delete r[k]}return {updated:hit.length}}
}]))
const call=async(h,data={},status=200)=>{const r=await h({method:'POST',json:async()=>data});const b=await r.json();assert.equal(r.status,status,JSON.stringify(b));return b}
actor=null;await call(self,{},401)
actor={id:'fake',role:'master'};for (const handler of [queue,send,admin,open,digest,report,announcement,moderation])await call(handler,{},403)
actor=owner;db.AdminProfile[0].is_active=false;await call(send,{},403);db.AdminProfile[0].is_active=true
stop.created_by_id='far'
assert.ok((await call(queue,{id:'s'})).skipped)
stop.created_by_id='o'
const end=stop.checkin_end_time,start=stop.checkin_start_time
stop.checkin_start_time='2026-12-01T17:12:43.161Z'
stop.checkin_end_time='2026-12-01T21:12:31.711Z'
assert.equal((await call(queue,{id:'s'})).skipped,true)
assert.equal(db.Notification.length,0)
assert.equal(phone.length+web.length,0)
assert(!stop.alert_lease_token)
console.log('PASS Dec 1 expired event in isolated test, no writes or messages')
stop.checkin_start_time=start;stop.checkin_end_time=end
assert.equal((await call(queue,{data:{id:'s'}})).created,1)
assert.equal((await call(queue,{data:{id:'s'}})).skipped,true)
const item=db.Notification[0];assert.equal(item.type,'vendor_subscription');assert.equal(item.is_read,false)
const event={data:{id:item.id,user_id:'other',title:'Wrong'}}
item.created_by_id='customer';assert.ok((await call(send,event)).skipped);assert.equal(phone.length,0);item.created_by_id='service_test'
await Promise.all([call(send,event),call(send,event)])
assert.equal((await call(send,event)).skipped,true)
assert.equal(phone.length,1);assert.equal(phone[0].user_id,'u');assert.equal(web.length,0);assert.match(phone[0].title,/Sample/);assert.match(phone[0].action_url,/vendorPin=p/)
console.log('PASS external link prevention, workflow authorization, live stop, distance, owner exclusion, stored recipient, concurrent retry and phone-only delivery')
function reset(){delete item.push_accepted_at;delete item.push_claimed_at;db.PushNotificationDeliveryLog.length=0}
reset();follow.is_following=false;assert.ok((await call(send,event)).skipped);follow.is_following=true
reset();stop.status='closed';assert.ok((await call(send,event)).skipped);stop.status='live'
reset();pref.push_enabled=false;assert.ok((await call(send,event)).skipped);pref.push_enabled=true
reset();db.AppSetting.push({key:'cost_emergency_lock',value:true});assert.ok((await call(send,event)).skipped);db.AppSetting.pop()
assert.equal(phone.length,1)
reset();accepted=false;await call(send,event,502);assert.equal(db.PushNotificationDeliveryLog.at(-1).delivery_status,'failed');accepted=true;assert.equal((await call(send,event)).channel,'native')
reset();pref.native_push_enabled=false;for(const token of ['a','b','a'])db.PushSubscription.push({user_id:'u',permission_status:'enabled',is_active:true,onesignal_subscription_id:token})
webOK=false;await call(send,event,502);webOK=true;assert.equal((await call(send,event)).channel,'onesignal');assert.deepEqual(web.at(-1).include_subscription_ids,['a','b'])
console.log('PASS unfollow, closed stop, opt-out, pause, failed requests, retry, separate browser route and duplicate subscription handling')
actor=user;assert.equal((await call(self)).accepted,false);pref.native_push_enabled=true
const delay=globalThis.setTimeout;globalThis.setTimeout=(f,n)=>{assert.equal(n,6000);f()}
assert.equal((await call(self,{user_id:'other'})).accepted,true);assert.equal(phone.at(-1).user_id,'u');assert.equal((await call(self)).accepted,false)
globalThis.setTimeout=delay
console.log('PASS self-test scope, opt-in, delay and rate limit')
actor=owner
const listing={id:'l',ownerUserId:'seller',listingType:'yard_sale',lat:36,lng:-119,status:'active',openTime:'05:00',activeDates:['2026-12-17','2027-06-17']}
const old={...pref,id:'old',listings_near_me_push_enabled:true,marketing_push_enabled:true}
db.NotificationPreference.push(old)
db.Listing.push(listing,{...listing,id:'invisible',status:'hidden'},{...listing,id:'mine',ownerUserId:'u',openTime:'11:00'})
assert.equal((await call(digest)).created,0)
pref.listings_near_me_push_enabled=true
assert.equal((await call(digest)).created,1)
assert.equal(db.Notification.at(-1).metadata.listing_count,1)
assert.equal((await call(digest)).created,0)
const dispatch=async n=>call(send,{entity_id:n.id})
assert.equal((await dispatch(db.Notification.at(-1))).channel,'native')
db.SavedListing.push({id:'save',created_by_id:'u',user_id:'u',listing_id:'l'})
assert.equal((await call(open)).saved_count,0)
pref.saved_listing_push_enabled=true
assert.equal((await call(open)).saved_count,1)
assert.equal((await call(open)).saved_count,0)
const saved=db.Notification.at(-1)
db.SavedListing.pop()
assert.ok((await dispatch(saved)).skipped)
time=Date.parse('2027-06-17T12:00:00Z')
assert.equal((await call(digest)).created,1)
db.SavedListing.push({id:'save',created_by_id:'u',user_id:'u',listing_id:'l'})
assert.equal((await call(open)).saved_count,1)
assert.equal((await dispatch(db.Notification.at(-1))).channel,'native')
console.log('PASS winter/summer 5 AM summary, latest preference, hidden listing, owner, saved and unsaved cases')
assert.equal((await call(announcement,{message:'Test'})).queued,0)
pref.marketing_push_enabled=true
assert.equal((await call(announcement,{message:'Test'})).queued,1)
assert.equal((await call(announcement,{message:'Test'})).queued,0)
pref.marketing_push_enabled=false
assert.ok((await dispatch(db.Notification.at(-1))).skipped)
pref.policy_alerts_push_enabled=true
assert.equal((await call(announcement,{kind:'terms',message:'ignore this'})).queued,1)
assert.equal((await dispatch(db.Notification.at(-1))).channel,'native')
assert.equal(phone.at(-1).action_url,'https://yardit.app/TermsOfService')
assert.ok(!phone.at(-1).content.includes('ignore this'))
for(const type of ['join_response_deny','join_response_accept','co_host_accept','removed_from_neighborhood','vendor_event_invite','vendor_access_invite','event_collaboration_invite','residential_access_request','halloween_assisted_approval','support_reply','support_status']) {
  const record=await entities.Notification.create({user_id:'u',type,dedupe_key:type,title:'fixture'})
  assert.equal((await dispatch(record)).channel,'native',type)
  const duplicate=await entities.Notification.create({...record})
  assert.ok((await dispatch(duplicate)).skipped)
}
listing.status='hidden';listing.ownerUserId='u'
assert.ok((await call(moderation,{id:listing.id})).queued)
pref.safety_alerts_push_enabled=false
assert.ok((await dispatch(db.Notification.at(-1))).skipped)
db.NotificationPreference.push({...pref,id:'a',user_id:id,safety_alerts_push_enabled:true})
db.Report.push({id:'rep',reason_code:'SAFETY_THREAT',listingId:'l',details:'private text'})
await call(report,{event:{type:'create',entity_id:'rep'}})
const alert=db.Notification.at(-1)
assert.equal(alert.type,'admin_safety_priority')
assert.equal((await dispatch(alert)).channel,'native')
assert.equal(phone.at(-1).user_id,id)
assert.ok(!phone.at(-1).content.includes('private text'))
actor={...user,created_date:new Date().toISOString()}
db.UserActivityLog.push({id:'act',user_id:'u',created_by_id:'u',created_date:actor.created_date,event_type:'account_created'})
assert.ok((await call(welcome,{kind:'welcome'})).queued)
assert.equal((await call(welcome,{kind:'welcome'})).queued,false)
actor=owner
assert.ok((await dispatch(db.Notification.at(-1))).skipped)
console.log('PASS announcements, policies, approvals, invitations, duplicate events, safety, privacy and inbox-only welcome')
