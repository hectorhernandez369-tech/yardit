import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { canRunPushWorkflow, pushEnabledForApp } from '../../shared/phonePush.ts';

Deno.serve(async req => {
  try {
    const client = createClientFromRequest(req);
    const user = await client.auth.me().catch(() => null);
    if (!await canRunPushWorkflow(client, user)) return Response.json({error:'Admin access required.'}, {status:user ? 403 : 401});
    const entities = client.asServiceRole.entities;
    if (!await pushEnabledForApp(entities)) return Response.json({error:'Push delivery is paused.'}, {status:409});
    const body = await req.json().catch(() => ({}));
    const all = body?.target === 'all';
    const profiles = all ? await entities.AdminProfile.filter({is_active:true}, '-created_date', 100) : [];
    const ids = all ? [...new Set(profiles.map(p => p.user_id?.id || p.user_id).filter(id => typeof id === 'string' && id))] : [user.id];
    const results = [];
    for (const id of ids) {
      const [pref] = await entities.NotificationPreference.filter({user_id:id}, '-created_date', 1);
      if (!pref?.push_enabled) { results.push({status:'skipped'}); continue; }
      await entities.Notification.create({
        user_id:id, userId:id, title:'Yardit test', message:'This is a test of Yardit admin alerts.',
        type:'admin_test_push', delivery_methods:['push','bell'], deep_link:'/Notifications?tab=settings',
        dedupe_key:'admin_test_' + crypto.randomUUID(), read:false, is_read:false,
      });
      results.push({status:'queued'});
    }
    return Response.json({recipients:ids.length, results});
  } catch {
    return Response.json({error:'Unable to queue admin tests.'}, {status:500});
  }
});
