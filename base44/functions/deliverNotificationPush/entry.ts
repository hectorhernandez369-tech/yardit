import { createClientFromRequest } from 'npm:@base44/sdk@0.8.64';
import { v5 as uuidv5 } from 'npm:uuid@13.0.2';
import { getPublicAlertStop, matchingVendorAlert, vendorAlertContent, allMatching } from '../../shared/vendorCheckInAlerts.ts';
import { preferredVendorFollow } from '../../shared/vendorAlertArea.ts';

const ONESIGNAL_APP_ID = "44d72407-6c94-4258-95f7-fd22c3157040";
const PUSH_TYPES = new Set([
  'nearby_listings_daily_digest',
  'listing_open',
  'saved_listing_active',
  'listing_removed',
  'join_request',
  'join_request_accepted',
  'join_request_denied',
  'co_host_invite',
  'halloween_assisted_approval',
  'admin_listing_created',
  'residential_access_request',
  'residential_access_approved',
  'residential_access_denied',
  'neighborhood_sale_warning_48h',
  'neighborhood_sale_active',
  'neighborhood_sale_participant_standalone',
  'neighborhood_sale_fallback_applied',
  'neighborhood_sale_fallback_cancelled',
  'neighborhood_sale_payment_retry_scheduled',
  'neighborhood_sale_payment_failed_cancelled',
  'vendor_event',
  'vendor_event_invite',
  'event_collaboration_invite',
  'vendor_access_invite',
  'vendor_checkin',
  'vendor_subscription',
  'reserve_deposit',
  'payment_webhook_failure',
]);
const ADMIN_INBOX_TYPES = new Set(['admin', 'admin_note', 'admin_report', 'admin_case', 'admin_billing', 'admin_vendor_account_auto_created', 'billing_cycles']);
const DEPRECATED_PUSH_TYPES = new Set(['fallback_listing', 'vendor', 'nearby_listing', 'vendor_near_me']);

function deliveryMethodsFor(notification, type) {
  if (Array.isArray(notification.delivery_methods) && notification.delivery_methods.length) return notification.delivery_methods;
  if (ADMIN_INBOX_TYPES.has(type)) return ['admin_inbox'];
  if (PUSH_TYPES.has(type)) return ['push', 'bell'];
  return ['bell'];
}

function withBell(methods) {
  return methods.includes('bell') ? methods : [...methods, 'bell'];
}

function compactRecord(record) {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined && value !== null && value !== ''));
}

async function ensureBellHistory(base44, notification, userId, type, methods, dedupeKey) {
  const deliveryMethods = withBell(methods);
  const existingByDedupe = await base44.asServiceRole.entities.Notification.filter({ dedupe_key: dedupeKey });
  const existingById = notification.id ? await base44.asServiceRole.entities.Notification.filter({ id: notification.id }) : [];
  const existing = existingByDedupe[0] || existingById[0];

  if (existing) {
    const currentMethods = Array.isArray(existing.delivery_methods) ? existing.delivery_methods : [];
    if (!currentMethods.includes('bell')) {
      await base44.asServiceRole.entities.Notification.update(existing.id, { delivery_methods: withBell(currentMethods.length ? currentMethods : deliveryMethods) });
    }
    return existing.id;
  }

  const created = await base44.asServiceRole.entities.Notification.create(compactRecord({
    userId,
    user_id: userId,
    title: String(notification.title || 'Yardit notification').slice(0, 120),
    message: String(notification.message || '').slice(0, 500),
    read: false,
    is_read: false,
    type,
    related_entity_type: notification.related_entity_type,
    related_entity_id: notification.related_entity_id,
    metadata: notification.metadata || {},
    recipient: notification.recipient,
    trigger: notification.trigger,
    delivery_methods: deliveryMethods,
    deep_link: notification.deep_link || notification.metadata?.url,
    dedupe_key: dedupeKey,
    registry_status: notification.registry_status,
    registry_version: notification.registry_version,
  }));
  return created.id;
}

function getPreferenceField(type = '') {
  const normalized = String(type).toLowerCase();
  if (normalized === 'nearby_listings_daily_digest') return 'listings_near_me_push_enabled';
  if (normalized === 'vendor_checkin' || normalized === 'vendor_subscription') return 'vendor_near_me_push_enabled';
  if (normalized.includes('billing') || normalized.includes('payment') || normalized === 'reserve_deposit') return 'billing_alerts_push_enabled';
  if (normalized.startsWith('support_') || normalized.startsWith('case_')) return 'support_alerts_push_enabled';
  if (normalized.startsWith('report_') || normalized.includes('safety') || normalized.includes('fraud')) return 'safety_alerts_push_enabled';
  if (normalized.startsWith('join_') || normalized.includes('invite') || normalized.includes('approval') || normalized.startsWith('vendor_event')) return 'approval_alerts_push_enabled';
  if (normalized.includes('policy') || normalized.includes('terms')) return 'policy_alerts_push_enabled';
  return 'account_alerts_push_enabled';
}

function isPushAllowedByPreferences(type, pref) {
  if (type === 'nearby_listings_daily_digest') return pref.listings_near_me_push_enabled === true;
  if (type === 'vendor_subscription') return true;
  if (type === 'vendor_checkin') return pref.vendor_near_me_push_enabled === true;
  if (pref.alerts_push_enabled === false) return false;
  return pref[getPreferenceField(type)] !== false;
}

function notificationAssetUrl(path: string) {
  const base = String(Deno.env.get('APP_BASE_URL') || 'https://yardit.app').trim().replace(/\/$/, '');
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

async function currentVendorPush(entities, notification, userId, pref) {
  const stop = await getPublicAlertStop(entities, notification.related_entity_id);
  if (!stop || stop.vendor.id !== notification.metadata?.vendor_account_id) return null;
  const [[user], follows] = await Promise.all([
    entities.User.filter({ id: userId }, '-created_date', 1),
    allMatching(entities.VendorNotificationSubscription, { user_id: userId, vendor_account_id: stop.vendor.id }),
  ]);
  // Do not send an old subscription alert after an unfollow, a radius change, or a closed stop.
  const match = notification.type === 'vendor_subscription'
    ? matchingVendorAlert(stop, user, preferredVendorFollow(follows), null)
    : matchingVendorAlert(stop, user, null, pref);
  if (!match) return null;
  const content = vendorAlertContent(stop, match);
  return {
    ...content,
    deep_link: notificationAssetUrl(content.deep_link),
    idempotencyKey: uuidv5(`https://yardit.app/vendor-alert/${stop.checkIn.id}/${userId}`, uuidv5.URL),
  };
}

async function sendOneSignal(subscriptionId, title, message, url, idempotencyKey = '') {
  const rawApiKey = Deno.env.get('ONESIGNAL_REST_API_KEY');
  if (!rawApiKey) throw new Error('OneSignal API key is not configured.');
  const apiKey = rawApiKey.trim().replace(/^Basic\s+/i, '').replace(/^Key\s+/i, '');
  const response = await fetch('https://api.onesignal.com/notifications', {
    method: 'POST',
    signal: AbortSignal.timeout(30_000),
    headers: { 'Content-Type': 'application/json; charset=utf-8', Authorization: `Key ${apiKey}` },
    body: JSON.stringify({
      app_id: ONESIGNAL_APP_ID,
      include_subscription_ids: [subscriptionId],
      ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
      headings: { en: title },
      contents: { en: message },
      chrome_web_icon: notificationAssetUrl('/yardit-notification-icon-192.png'),
      chrome_web_badge: notificationAssetUrl('/yardit-notification-badge-72.png'),
      ...(url ? { url } : {})
    })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || (idempotencyKey && !result.id)) throw new Error(JSON.stringify(result.errors || result.error || result));
  return result;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    const [lockRows, pushRows] = await Promise.all([
      base44.asServiceRole.entities.AppSetting.filter({ key: 'cost_emergency_lock' }),
      base44.asServiceRole.entities.AppSetting.filter({ key: 'cost_push_enabled' }),
    ]);
    const emergencyLock = String(lockRows?.[0]?.value || 'false').toLowerCase() === 'true';
    const pushEnabled = String(pushRows?.[0]?.value ?? 'true').toLowerCase() !== 'false';
    if (emergencyLock || !pushEnabled) {
      return Response.json({ skipped: true, reason: emergencyLock ? 'Emergency cost lock active' : 'External push disabled by cost protection' });
    }

    const payload = await req.json();
    let notification = payload.data || payload.notification || payload;
    const entityId = payload.entity_id || payload.event?.entity_id;
    if (typeof entityId === 'string' && !notification.id) {
      const [stored] = await base44.asServiceRole.entities.Notification.filter({ id: entityId }, '-created_date', 1);
      if (!stored) return Response.json({ skipped: true, reason: 'Notification unavailable' });
      notification = stored;
    }
    const vendorPush = ['vendor_checkin', 'vendor_subscription'].includes(notification.type);
    if (vendorPush) {
      const actor = await base44.auth.me().catch(() => null);
      if (actor?.role !== 'admin') return Response.json({ error: 'Workflow access required' }, { status: actor ? 403 : 401 });
      if (typeof notification.id !== 'string') return Response.json({ skipped: true });
      const [stored] = await base44.asServiceRole.entities.Notification.filter({ id: notification.id }, '-created_date', 1);
      if (!stored || stored.type !== notification.type) return Response.json({ skipped: true });
      notification = stored;
    }
    const userId = notification.user_id || notification.userId;
    if (!userId) return Response.json({ skipped: true, reason: 'No user id' });

    const type = notification.type || 'notification';
    const methods = deliveryMethodsFor(notification, type);
    if (!methods.includes('push') || ADMIN_INBOX_TYPES.has(type) || DEPRECATED_PUSH_TYPES.has(type)) {
      return Response.json({ skipped: true, reason: 'Notification registry does not allow push for this type', type, delivery_methods: methods });
    }

    const dedupeKey = notification.dedupe_key || notification.metadata?.dedupe_key || `notification_${userId}_${notification.id || type}_${notification.related_entity_id || 'general'}`;
    const historyNotificationId = await ensureBellHistory(base44, notification, userId, type, methods, dedupeKey);
    const existing = await base44.asServiceRole.entities.PushNotificationDeliveryLog.filter({ dedupe_key: dedupeKey });
    if (existing.length) return Response.json({ skipped: true, reason: 'Duplicate push', history_notification_id: historyNotificationId });

    const prefs = await base44.asServiceRole.entities.NotificationPreference.filter({ user_id: userId });
    const pref = prefs[0] || { push_enabled: false, alerts_push_enabled: true };
    if (!pref.push_enabled || !isPushAllowedByPreferences(type, pref)) {
      await base44.asServiceRole.entities.PushNotificationDeliveryLog.create({ user_id: userId, notification_id: historyNotificationId, notification_type: type, source_type: notification.related_entity_type, source_id: notification.related_entity_id, push_sent: false, error_message: 'Push disabled by preference', dedupe_key: dedupeKey });
      return Response.json({ skipped: true, reason: 'Push disabled' });
    }

    const subscriptions = await base44.asServiceRole.entities.PushSubscription.filter({ user_id: userId, is_active: true, permission_status: 'enabled' });
    const subscriptionId = subscriptions[0]?.onesignal_subscription_id;
    if (!subscriptionId) return Response.json({ skipped: true, reason: 'No active push subscription' });

    let content = notification;
    let idempotencyKey = '';
    if (vendorPush) {
      content = await currentVendorPush(base44.asServiceRole.entities, notification, userId, pref);
      if (!content) return Response.json({ skipped: true, reason: 'Check-in or nearby alert is no longer active' });
      idempotencyKey = content.idempotencyKey;
    }
    await sendOneSignal(subscriptionId, String(content.title || 'Yardit notification').slice(0, 80), String(content.message || '').slice(0, 180), content.deep_link || content.metadata?.url || '', idempotencyKey);
    await base44.asServiceRole.entities.PushNotificationDeliveryLog.create({ user_id: userId, notification_id: historyNotificationId, notification_type: type, source_type: notification.related_entity_type, source_id: notification.related_entity_id, push_sent: true, push_sent_at: new Date().toISOString(), onesignal_player_id: subscriptionId, dedupe_key: dedupeKey });
    return Response.json({ success: true, history_notification_id: historyNotificationId });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
});