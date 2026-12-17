import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { canRunPushWorkflow } from '../../shared/phonePush.ts';
import { queueNeighborhoodAlert } from '../../shared/neighborhoodAlerts.ts';

function clean(value) {
  return String(value || '').trim();
}

function displayName(user) {
  return user?.full_name || [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.email || 'Co-host';
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const payload = await req.json().catch(() => ({}));
    const user = await base44.auth.me().catch(() => null);
    if (!user?.id) return Response.json({ error: 'Sign in required.' }, { status: 401 });
    const manual = ['send', 'resend'].includes(payload.action);
    if (!manual && !await canRunPushWorkflow(base44, user)) {
      return Response.json({ error: 'Workflow access required' }, { status: 403 });
    }
    const id = manual ? payload.saleListingId : payload.entity_id || payload.event?.entity_id || payload.data?.id || payload.id;
    if (!id || typeof id !== 'string') return Response.json({ skipped: true });
    const entities = base44.asServiceRole.entities;
    const [listing] = await entities.Listing.filter({ id }, '-created_date', 1);
    if (listing?.listingType !== 'neighborhood_sale' || !listing.ownerUserId ||
        ['draft', 'closed', 'cancelled', 'canceled', 'expired'].includes(listing.status)) {
      return Response.json({ skipped: true });
    }
    if (manual && user.id !== listing.ownerUserId) return Response.json({ error: 'Owner required.' }, { status: 403 });
    if (!manual && listing.co_host_status !== 'pending') return Response.json({ skipped: true });
    const hostId = manual ? payload.hostUserId : listing.co_host_user_id;
    if (typeof hostId !== 'string' || !hostId || hostId === listing.ownerUserId) return Response.json({ skipped: true });

    const [coHost] = await entities.User.filter({ id: hostId }, '-created_date', 1);
    if (!coHost) return Response.json({ error: 'Selected co-host user not found.' }, { status: 404 });
    const existing = await entities.NeighborhoodCoHostInvite.filter({
      related_listing_id: listing.id, host_user_id: coHost.id, organizer_user_id: listing.ownerUserId,
    }, '-created_date', 20);
    const pending = existing.find(row => row.status === 'pending');
    const resend = payload.action === 'resend';
    if (existing.some(row => ['accepted', 'active', 'suspended'].includes(row.status)) ||
        (resend && (!pending || pending.id !== payload.inviteId)) ||
        (!manual && existing.length && !pending)) {
      return Response.json({ skipped: true, error: 'The co-host invitation is no longer available.' });
    }
    // A declined or revoked invite stays closed. Old notification buttons must not reopen it.
    const inviteRecord = pending || await entities.NeighborhoodCoHostInvite.create({
      organizer_user_id: listing.ownerUserId,
      organizer_email: listing.created_by || '',
      organizer_name: listing.organizer_name || 'Neighborhood Sale organizer',
      event_title: listing.title || 'Neighborhood Sale',
      related_listing_id: listing.id,
      address_key: `listing|${listing.id}|${coHost.id}`,
      street_address: clean(listing.addressText || listing.host_addressText || 'Neighborhood Sale'),
      city: clean(listing.city || listing.host_city || 'Unknown'),
      state: clean(listing.state || listing.host_state || 'XX').toUpperCase(),
      zip_code: clean(listing.zip || listing.host_zip || '00000'),
      host_user_id: coHost.id,
      host_email: coHost.email || '',
      host_name: displayName(coHost),
      status: 'pending',
    });

    if (!manual && listing.cohost_invite_id !== inviteRecord.id) await entities.Listing.update(listing.id, {
      cohost_invite_id: inviteRecord.id,
      cohost_invite_status: 'pending',
      co_host_status: 'pending',
    });

    const resendKey = resend ? `_reminder_${Math.floor(Date.now() / 300000)}` : '';
    await queueNeighborhoodAlert(base44, {
      dedupe_key: `co_host_invite_${inviteRecord.id}_${coHost.id}${resendKey}`,
      userId: coHost.id,
      user_id: coHost.id,
      user_email: coHost.email || '',
      title: 'Neighborhood Sale Co-Host Invite',
      message: `You were invited to co-host "${listing.title || 'Neighborhood Sale'}".`,
      type: 'co_host_invite',
      related_entity_type: 'NeighborhoodCoHostInvite',
      related_entity_id: inviteRecord.id,
      read: false,
      is_read: false,
      metadata: {
        invite_id: inviteRecord.id,
        sale_listing_id: listing.id,
        event_title: listing.title || 'Neighborhood Sale',
        inviter_user_id: listing.ownerUserId,
        invite_type: 'co_host',
        invited_user_id: coHost.id,
      },
    });

    return Response.json({ success: true, inviteId: inviteRecord.id });
  } catch (error) {
    console.error('finalizeNeighborhoodCoHostInvite error', error);
    return Response.json({ error: error.message }, { status: 500 });
  }
});