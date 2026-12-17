import {createClientFromRequest} from 'npm:@base44/sdk@0.8.67';
import {queueVendorInvitation, respondVendorInvitation} from '../../shared/vendorInvitationAlerts.ts';

Deno.serve(async req => {
  if (req.method !== 'POST') return Response.json({error:'POST required'}, {status:405});
  try {
    const client = createClientFromRequest(req);
    const user = await client.auth.me().catch(() => null);
    if (!user?.id) return Response.json({error:'Sign in first.'}, {status:401});
    const {source, id, action} = await req.json().catch(() => ({}));
    const queued = source === 'reply'
      ? await respondVendorInvitation(client.asServiceRole.entities, user, id, action)
      : await queueVendorInvitation(client.asServiceRole.entities, user, source, id);
    return Response.json({queued}, {status:queued ? 200 : 403});
  } catch {
    return Response.json({error:'The notification could not be queued.'}, {status:500});
  }
});
