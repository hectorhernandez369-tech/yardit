import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { isCurrentAlertAdmin } from '../../shared/alertAccess.ts';

Deno.serve(async req => {
  if (req.method !== 'POST') return Response.json({error:'POST required'}, {status:405});
  try {
    const client = createClientFromRequest(req);
    const actor = await client.auth.me().catch(() => null);
    if (!actor?.id) return Response.json({error:'Sign in first.'},{status:401});
    const e = client.asServiceRole.entities;
    if (!await isCurrentAlertAdmin(e,actor.id)) return Response.json({error:'Admin access required.'},{status:403});
    const body = await req.json();
    if (typeof body.id !== 'string' || !body.id) return Response.json({error:'Missing listing.'},{status:400});
    const seasonal = body.source === 'Location';
    const model = seasonal ? e.Location : e.Listing;
    const [item] = await model.filter({id:body.id},'-created_date',1);
    const owner = seasonal ? item?.owner_user_id : item?.ownerUserId;
    if (!owner || !['hidden','suspended'].includes(item.status)) return Response.json({skipped:true});
    const key = ['listing_removed',item.id,owner,item.status,item.updated_date].join('_');
    const [prior] = await e.Notification.filter({user_id:owner,dedupe_key:key},'-created_date',1);
    if (prior) return Response.json({skipped:true});
    await e.Notification.create({
      userId:owner,user_id:owner,type:'listing_removed',title:'Listing removed',
      message:'Your listing “' + (item.title || item.display_title || 'Yardit listing') + '” is no longer visible. Open My Listings for details.',
      related_entity_type:seasonal ? 'location':'listing',related_entity_id:item.id,
      read:false,is_read:false,dedupe_key:key,deep_link:'/MyListings',delivery_methods:['push','bell'],
    });
    return Response.json({queued:true});
  } catch {
    return Response.json({error:'Unable to queue listing notice.'},{status:500});
  }
});
