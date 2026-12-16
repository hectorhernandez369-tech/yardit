import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { pushEnabledForApp, sendPhonePush } from '../../shared/phonePush.ts';

// This is a self-test. It never accepts a target, URL, or message from the client.
Deno.serve(async req => {
  if (req.method !== 'POST') return Response.json({error:'POST required'}, {status:405});
  try {
    const client = createClientFromRequest(req);
    const user = await client.auth.me().catch(() => null);
    if (!user?.id) return Response.json({error:'Sign in first.'}, {status:401});
    const entities = client.asServiceRole.entities;
    const prefs = entities.NotificationPreference;
    const [pref] = await prefs.filter({user_id:user.id}, '-created_date', 1);
    if (!pref?.push_enabled || !pref.native_push_enabled) {
      return Response.json({accepted:false, reason:'Enable phone alerts first.'});
    }
    if (!await pushEnabledForApp(entities)) return Response.json({accepted:false, reason:'Alerts are paused.'});
    const claim = await prefs.updateMany({
      id:pref.id, user_id:user.id, push_enabled:true, native_push_enabled:true,
      $or:[{phone_test_at:{$exists:false}}, {phone_test_at:null}, {phone_test_at:{$lt:new Date(Date.now()-60000).toISOString()}}],
    }, {$set:{phone_test_at:new Date().toISOString()}});
    if (claim.updated !== 1) return Response.json({accepted:false, reason:'Wait a minute before testing again.'});
    // Give the tester time to lock the screen. This also works when the web view is suspended.
    await new Promise(resolve => setTimeout(resolve, 6000));
    const [current] = await prefs.filter({user_id:user.id}, '-created_date', 1);
    if (!current?.push_enabled || !current.native_push_enabled || !await pushEnabledForApp(entities)) {
      return Response.json({accepted:false, reason:'Phone alerts were turned off.'});
    }
    await sendPhonePush(client, user.id, 'Yardit phone test', 'Your phone received a Yardit alert. Tap to review your settings.', '/Notifications?tab=settings');
    return Response.json({accepted:true});
  } catch (err) {
    console.error('Phone self-test failed', err?.response?.status || err?.status || 'delivery error');
    return Response.json({accepted:false, reason:'Could not send. Check Yardit notification permissions and sign in again.'});
  }
});
