import {createClientFromRequest} from 'npm:@base44/sdk@0.8.67';
import {isDeveloperAccount} from '../../shared/developerAccess.ts';
import {pushEnabledForApp} from '../../shared/phonePush.ts';

// Single authorized native self-test. Recipient and text never come from input.
Deno.serve(async req => {
  const client = createClientFromRequest(req);
  const me = await client.auth.me().catch(()=>null);
  if (!me?.id) return Response.json({reason:'sign-in required'}, {status:401});
  if (!isDeveloperAccount(me) || !['admin','master'].includes(me.role)) return Response.json({reason:'owner only'}, {status:403});
  if (Date.now() > Date.parse('2026-12-17T00:24:00Z')) return Response.json({reason:'expired'});
  const e=client.asServiceRole.entities;
  const [owner]=await e.User.filter({id:me.id},'-created_date',1);
  if (!isDeveloperAccount(owner) || !owner.is_verified) return Response.json({reason:'unverified'});
  if (!await pushEnabledForApp(e)) return Response.json({reason:'paused'});
  const [pref]=await e.NotificationPreference.filter({user_id:me.id},'-created_date',1);
  if (pref?.push_enabled!==true) return Response.json({reason:'disabled'});
  const lock=await e.NotificationPreference.updateMany({
    id:pref.id,user_id:me.id,push_enabled:true,
    $or:[{phone_test_at:{$exists:false}},{phone_test_at:null}]
  },{$set:{phone_test_at:new Date().toISOString()}});
  if (lock.updated!==1) return Response.json({reason:'already claimed'});
  try {
    const result=await client.asServiceRole.integrations.Core.SendPushNotification({
      user_id:me.id,title:'Yardit phone test',content:'Hector, this is your private Yardit push test. PN.A8',
      action_label:'Open Yardit',action_url:'https://yardit.app/Notifications?tab=settings'
    });
    const data=result?.data??result;
    const metrics=Object.fromEntries(Object.entries(data||{}).filter(([k,v])=>
      ['success','sent','sent_count','device_count','recipients','failed','failed_count','delivered','notifications_sent','devices_notified','count','total'].includes(k)
      && ['number','boolean'].includes(typeof v)));
    return Response.json({called:true,metrics,fields:Object.keys(data||{}).filter(k=>/^[a-z_]{1,36}$/i.test(k)).slice(0,16),
      status:typeof data?.status==='string'?data.status.slice(0,60):null,
      detail:String(data?.error?.message||data?.error||data?.message||'').slice(0,190)});
  } catch(err) {
    return Response.json({called:true,failed:true,status:err?.response?.status||err?.status,
      detail:String(err?.response?.data?.detail||err?.response?.data?.error||err?.message||'').slice(0,200)});
  }
});
