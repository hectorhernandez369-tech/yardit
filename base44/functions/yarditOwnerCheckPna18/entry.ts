import {createClientFromRequest} from 'npm:@base44/sdk@0.8.67';
import {isDeveloperAccount} from '../../shared/developerAccess.ts';
import {pushEnabledForApp,sendPhonePush} from '../../shared/phonePush.ts';
Deno.serve(async req=>{
 const client=createClientFromRequest(req);
 const me=await client.auth.me().catch(()=>null);
 if(!isDeveloperAccount(me)||!['master','admin'].includes(me.role))return new Response('Owner only',{status:403});
 const e=client.asServiceRole.entities;
 if(Date.now()>Date.parse('2026-12-17T04:50:48.126Z')||!await pushEnabledForApp(e))return new Response('Paused',{status:409});
 const [p]=await e.NotificationPreference.filter({user_id:me.id},'-created_date',1);
 const lock=await e.NotificationPreference.updateMany({id:p.id,user_id:me.id,push_enabled:true,phone_test_at:{$lt:'2026-12-17T04:39:48.126Z'}},{$set:{phone_test_at:new Date().toISOString()}});
 if(lock.updated!==1)return new Response('Already tested',{status:409});
 await sendPhonePush(client,me.id,'Yardit test','Hey Hector! This is your private Yardit phone notification. PN.A18','/Notifications');
 console.info('PN.A18 native request accepted');
 return Response.json({accepted:true});
});
