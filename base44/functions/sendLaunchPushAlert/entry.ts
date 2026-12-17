import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { latestPreferences, pushEnabledForApp } from '../../shared/phonePush.ts';
import { activePaymentAdmin } from '../../shared/paymentAlert.ts';

// This action is always manual. Do not broadcast to a vendor or browser segment.
Deno.serve(async req => {
  if (req.method !== 'POST') return Response.json({error:'POST required'},{status:405});
  try {
    const client = createClientFromRequest(req);
    const actor = await client.auth.me().catch(() => null);
    if (!actor?.id) return Response.json({error:'Sign in first.'},{status:401});
    const entities = client.asServiceRole.entities;
    if (!await activePaymentAdmin(entities,actor.id)) return Response.json({error:'Active master admin required.'},{status:403});
    const body = await req.json();
    if (body?.kind && !['terms','privacy','launch'].includes(body.kind)) return Response.json({error:'Invalid alert kind.'},{status:400});
    const policy = ['terms','privacy'].includes(body?.kind);
    const document = body?.kind === 'terms' ? 'Terms of Service' : 'Privacy Policy';
    const message = policy ? 'Please review the updated Yardit ' + document + '.' : String(body?.message || '').trim().slice(0,180);
    const path = policy ? (body.kind === 'terms' ? '/TermsOfService' : '/PrivacyPolicy') : '/ComingSoon';
    if (!message) return Response.json({error:'Enter an announcement.'},{status:400});
    if (!await pushEnabledForApp(entities)) return Response.json({error:'Push alerts are paused.'},{status:409});
    const prefs = (await latestPreferences(entities, policy ? 'policy_alerts_push_enabled' : 'marketing_push_enabled'))
      .filter(p => !policy || p.alerts_push_enabled !== false);
    if (body.dry_run === true) return Response.json({success:true,dry_run:true,eligible:prefs.length});
    const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(message));
    const batch = (policy ? 'policy_' : 'launch_') + new Date().toISOString().slice(0,10) + '_' +
      Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
    let queued = 0;
    for (const {user_id} of prefs) {
      const dedupe_key = batch + '_' + user_id;
      const [prior] = await entities.Notification.filter({user_id,dedupe_key},'-created_date',1);
      if (prior) continue;
      await entities.Notification.create({
        userId:user_id,user_id,dedupe_key,type:policy ? 'policy_notice' : 'yardit_announcement',
        title:policy ? 'Yardit policy update' : 'Yardit launch alert',message,delivery_methods:['push','bell'],
        deep_link:path,read:false,is_read:false,
      });
      queued++;
    }
    return Response.json({success:true,queued,eligible:prefs.length});
  } catch {
    return Response.json({error:'Could not finish queuing announcements.'},{status:500});
  }
});
