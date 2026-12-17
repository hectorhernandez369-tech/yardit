import { canRunPushWorkflow, latestPreferences } from '../../shared/phonePush.ts';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { preferredVendorFollow } from '../../shared/vendorAlertArea.ts';
import { allMatching, getPublicAlertStop, matchingVendorAlert, vendorAlertContent } from '../../shared/vendorCheckInAlerts.ts';

const LEASE_MS = 5 * 60_000;

async function queueVendorAlerts(entities, stop, token) {
  const { vendor, checkIn } = stop;
  const [follows, globalPrefs] = await Promise.all([
    allMatching(entities.VendorNotificationSubscription, { vendor_account_id: vendor.id }),
    latestPreferences(entities, 'vendor_near_me_push_enabled'),
  ]);
  const followsByUser = new Map();
  for (const follow of follows) {
    const rows = followsByUser.get(follow.user_id) || [];
    rows.push(follow);
    followsByUser.set(follow.user_id, rows);
  }
  const globalByUser = new Map(globalPrefs.map(pref => [pref.user_id, pref]));
  const userIds = [...new Set([...followsByUser.keys(), ...globalByUser.keys()])].filter(Boolean);
  let created = 0;
  let renewAt = Date.now() + LEASE_MS / 2;
  for (let offset = 0; offset < userIds.length; offset += 75) {
    const ids = userIds.slice(offset, offset + 75);
    if (Date.now() >= renewAt) {
      const lease = await entities.VendorPinCheckIn.updateMany(
        { id: checkIn.id, alert_lease_token: token, status: 'live', checkin_end_time: { $gt: new Date().toISOString() } },
        { $set: { alert_lease_until: new Date(Date.now() + LEASE_MS).toISOString() } },
      );
      if (lease.updated !== 1) throw new Error('Check-in changed during notification delivery');
      renewAt = Date.now() + LEASE_MS / 2;
    }
    const [users, existing] = await Promise.all([
      entities.User.filter({ id: { $in: ids } }, 'id', ids.length),
      allMatching(entities.Notification, { related_entity_type: 'vendor_checkin', related_entity_id: checkIn.id, user_id: { $in: ids } }),
    ]);
    const queued = new Set(existing.filter(n => String(n.created_by_id || '').startsWith('service_')).map(n => n.user_id));
    for (let start = 0; start < users.length; start += 8) {
      const results = await Promise.allSettled(users.slice(start, start + 8).map(async (user) => {
        if (queued.has(user.id)) return;
        const follow = preferredVendorFollow(followsByUser.get(user.id) || []);
        const match = matchingVendorAlert(stop, user, follow, globalByUser.get(user.id));
        if (!match) return;
        const content = vendorAlertContent(stop, match);
        const dedupeKey = `vendor_stop_${checkIn.id}_${user.id}`;
        await entities.Notification.create({
          userId: user.id, user_id: user.id, ...content, type: match.type,
          recipient: match.type === 'vendor_subscription' ? 'users subscribed to a specific vendor' : 'users near a live vendor check-in',
          trigger: 'Vendor checks in at a public live location', delivery_methods: ['push', 'bell'],
          dedupe_key: dedupeKey, registry_status: 'active', registry_version: '2026-06-24',
          related_entity_type: 'vendor_checkin', related_entity_id: checkIn.id,
          metadata: { dedupe_key: dedupeKey, vendor_account_id: vendor.id, checkin_id: checkIn.id, url: content.deep_link },
          read: false, is_read: false,
        });
        created++;
      }));
      const failed = results.find(result => result.status === 'rejected');
      if (failed?.status === 'rejected') throw failed.reason;
    }
  }
  return created;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const actor = await base44.auth.me().catch(() => null);
    if (!await canRunPushWorkflow(base44, actor)) return Response.json({ error: 'Workflow access required' }, { status: actor ? 403 : 401 });
    const payload = await req.json();
    const checkInId = payload.entity_id || payload.event?.entity_id || payload.data?.id || payload.checkIn?.id || payload.id;
    const entities = base44.asServiceRole.entities;
    const stop = await getPublicAlertStop(entities, checkInId, true);
    if (!stop || stop.checkIn.alert_dispatch_complete) return Response.json({ skipped: true });

    // Claim the existing check-in atomically. A retry resumes from already-created notifications.
    const token = crypto.randomUUID();
    const claim = await entities.VendorPinCheckIn.updateMany({
      id: checkInId, alert_dispatch_complete: { $ne: true },
      $or: [{ alert_lease_until: { $exists: false } }, { alert_lease_until: null }, { alert_lease_until: { $lte: new Date().toISOString() } }],
    }, { $set: { alert_lease_token: token, alert_lease_until: new Date(Date.now() + LEASE_MS).toISOString() } });
    if (claim.updated !== 1) {
      // A prior worker may have timed out while holding this lease. Keep the invocation retryable.
      return Response.json({ reason: 'Another worker is processing this check-in' }, {
        status: 503, headers: { 'Retry-After': String(LEASE_MS / 1000) },
      });
    }
    const owned = { id: checkInId, alert_lease_token: token };
    try {
      const created = await queueVendorAlerts(entities, stop, token);
      await entities.VendorPinCheckIn.updateMany(owned, { $set: { alert_dispatch_complete: true }, $unset: { alert_lease_token: '', alert_lease_until: '' } });
      return Response.json({ success: true, created });
    } catch (error) {
      await entities.VendorPinCheckIn.updateMany(owned, { $unset: { alert_lease_token: '', alert_lease_until: '' } });
      throw error;
    }
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});
