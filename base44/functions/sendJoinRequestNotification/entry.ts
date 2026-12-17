import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { canRunPushWorkflow } from '../../shared/phonePush.ts';
import { queueNeighborhoodAlert } from '../../shared/neighborhoodAlerts.ts';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const actor = await base44.auth.me().catch(() => null);
    if (!await canRunPushWorkflow(base44, actor)) {
      return Response.json({ error: 'Workflow access required' }, { status: actor ? 403 : 401 });
    }
    const payload = await req.json();
    const id = payload?.entity_id || payload?.event?.entity_id || payload?.data?.id || payload?.id;
    if (!id || typeof id !== 'string') return Response.json({ skipped: true });
    const entities = base44.asServiceRole.entities;
    const [joinRequest] = await entities.JoinRequest.filter({ id }, '-created_date', 1);
    if (!joinRequest?.listingId || !joinRequest.saleListingId || !joinRequest.requesterUserId ||
        joinRequest.status !== 'pending' || joinRequest.removed_by_eo || joinRequest.removed_by_listing_owner) {
      return Response.json({ skipped: true });
    }
    const [[sale], [participant]] = await Promise.all([
      entities.Listing.filter({ id: joinRequest.saleListingId }, '-created_date', 1),
      entities.Listing.filter({ id: joinRequest.listingId }, '-created_date', 1),
    ]);
    if (sale?.listingType !== 'neighborhood_sale' || !sale.ownerUserId ||
        sale.ownerUserId !== joinRequest.ownerUserId || sale.ownerUserId === joinRequest.requesterUserId ||
        ['draft', 'closed', 'cancelled', 'canceled', 'expired'].includes(sale.status) ||
        participant?.ownerUserId !== joinRequest.requesterUserId || participant.neighborhood_sale_id !== sale.id) {
      return Response.json({ skipped: true, reason: 'No matching pending request' });
    }
    const [requester] = await entities.User.filter({ id: joinRequest.requesterUserId }, '-created_date', 1);
    const title = sale.title || 'your Neighborhood Sale';
    const notification = await queueNeighborhoodAlert(base44, {
      user_id: sale.ownerUserId,
      title: 'New Join Request',
      message: `${requester?.full_name || 'A seller'} requested to join ${title}.`,
      type: 'join_request', related_entity_type: 'listing', related_entity_id: sale.id,
      dedupe_key: `join_request_${id}_${sale.ownerUserId}`,
      deep_link: `/ListingDetail?id=${encodeURIComponent(sale.id)}`,
      metadata: {
        join_request_id: id, sale_listing_id: sale.id, requester_listing_id: participant.id,
        requester_user_id: joinRequest.requesterUserId, event_title: title,
      },
    });
    return Response.json({ success: true, notification_id: notification.id });
  } catch {
    return Response.json({ error: 'Could not queue the join request alert.' }, { status: 500 });
  }
});
