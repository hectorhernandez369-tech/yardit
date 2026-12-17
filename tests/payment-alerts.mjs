import assert from 'node:assert/strict'
import fs from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {fileURLToPath} from 'node:url'
const base = new URL('../base44/',import.meta.url)
const read = path => fs.readFileSync(new URL(path,base),'utf8').replace(/^import .*$/gm,'')
const src = read('shared/paymentAlert.ts')+'\n'+read('functions/stripeWebhook/entry.ts')
const now = Date.now()
let live = true, rejectSignature = false, getFail = false, failAlert=false, eventId='evt_private', supported='payment_intent.succeeded'
let messages=[], inbox=[], receipts=[], webhook, verifyCount=0
const users=[{id:'A',role:'admin'},{id:'B',role:'master'},{id:'C',role:'user'},{id:'D',role:'admin'},{id:'E',role:'admin'}]
const admins=[{user_id:'A',is_active:true,role_label:'master'},{user_id:'A',is_active:true,role_label:'master'},{user_id:'B',is_active:true,role_label:'master'},{user_id:'C',is_active:true,role_label:'master'},{user_id:'D',is_active:false,role_label:'master'},{user_id:'E',is_active:true,role_label:'basic'}]
const repo=(items,bucket)=>({filter:async q=>{if(getFail&&bucket==='payment') throw new Error('test database outage');return items.filter(row=>Object.entries(q).every(([k,v])=>row[k]===v))},create:async obj=>{if(failAlert&&bucket==='inbox')throw new Error('simulated inbox outage');const record={...obj,id:'row'+items.length};items.push(record);return record}})
const entities={AdminProfile:repo(admins),User:repo(users),PaymentTransaction:repo(receipts,'payment'),Notification:repo(messages,'push'),AdminInboxItem:repo(inbox,'inbox')}
globalThis.createClientFromRequest=()=>({asServiceRole:{entities}})
globalThis.Deno={env:{get:()=> 'local-mock'},serve: h=>webhook=h}
globalThis.Stripe=class{webhooks={constructEventAsync:async()=>{verifyCount++;if(rejectSignature)throw new Error('simulated invalid signature');return {type:supported,livemode:live,id:eventId,data:{object:{object:'payment_intent',id:'pi_private',customer_email:'nobody@example.com',last_payment_error:{message:'private decline'}}}}}}}
globalThis.fetch=()=>{throw new Error('no network in test')}
const {activePaymentAdmin}=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(src)).toString('base64'))
const call=async(status=400,signed=true)=>{const r=await webhook({method:'POST',headers:{get:()=>signed?'sig':''},text:async()=>''});assert.equal(r.status,status);return r.json()}
await call(400,false);assert.equal(verifyCount,0)
rejectSignature=true;await call();rejectSignature=false;assert.equal(messages.length+inbox.length,0)
live=false;getFail=true;await call();assert.equal(messages.length+inbox.length,0)
live=true; supported='anything.else';await call();assert.equal(messages.length+inbox.length,0)
supported='payment_intent.succeeded';assert.deepEqual(await call(),{error:'Webhook processing failed'})
assert.equal(inbox.length,1);assert.equal(inbox[0].category,'billing');assert.equal(inbox[0].priority,'critical')
assert.equal(messages.length,2);assert.deepEqual(messages.map(i=>i.user_id).sort(),['A','B'])
assert.ok(messages.every(i=>i.type==='payment_webhook_failure' && i.delivery_methods.join(',')==='push'))
assert.doesNotMatch(JSON.stringify([...messages,...inbox]),/evt_private|customer_email|example.com|pi_private|decline|database outage/)
await call();assert.equal(inbox.length,1);assert.equal(messages.length,2)
eventId='evt_other';failAlert=true;await call();assert.equal(inbox.length,1);assert.equal(messages.length,4)
failAlert=false;await call();assert.equal(inbox.length,2);assert.equal(messages.length,4)
getFail=false; supported='payment_intent.payment_failed';eventId='evt_decline';assert.equal((await call(200)).status,'recorded_failed_payment');assert.equal(receipts.length,1);assert.equal(messages.length,4)
assert.equal((await call(200)).duplicate,true);assert.equal(messages.length,4)
eventId='evt_success';supported='payment_intent.succeeded';assert.equal((await call(200)).status,'processed');assert.equal(receipts.length,2);assert.equal(inbox.length,2)
users[0].role='user';assert.equal(await activePaymentAdmin(entities,'A'),false)
console.log('PASS signature, supported live event, role filtering, generic content, no duplicate retry, partial failures, declines, success and revoked role')
