import { canRunPushWorkflow, pushEnabledForApp, sendPhonePush, yarditLink } from '../../shared/phonePush.ts';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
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
    deep_link: yarditLink(content.deep_link),
    idempotencyKey: uuidv5(`https://yardit.app/vendor-alert/${stop.checkIn.id}/${userId}`, uuidv5.URL),
  };
}

async function sendOneSignal(subscriptionIds, title, message, url, idempotencyKey = '') {
  const rawApiKey = Deno.env.get('ONESIGNAL_REST_API_KEY');
  if (!rawApiKey) throw new Error('OneSignal API key is not configured.');
  const apiKey = rawApiKey.trim().replace(/^Basic\s+/i, '').replace(/^Key\s+/i, '');
  const response = await fetch('https://api.onesignal.com/notifications', {
    method: 'POST',
    signal: AbortSignal.timeout(30_000),
    headers: { 'Content-Type': 'application/json; charset=utf-8', Authorization: `Key ${apiKey}` },
    body: JSON.stringify({
      app_id: ONESIGNAL_APP_ID,
      include_subscription_ids: subscriptionIds,
      ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
      headings: { en: title },
      contents: { en: message },
      chrome_web_icon: notificationAssetUrl('/yardit-notification-icon-192.png'),
      chrome_web_badge: notificationAssetUrl('/yardit-notification-badge-72.png'),
      ...(url ? { url } : {})
    })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result?.id) throw new Error('OneSignal did not create a message.');
  return result;
}

Deno.serve(async req => {
  try {
    const client = createClientFromRequest(req);
    const actor = await client.auth.me().catch(() => null);
    if (!await canRunPushWorkflow(client, actor)) {
      return Response.json({error:'Workflow access required'}, {status:actor ? 403 : 401});
    }
    const entities = client.asServiceRole.entities;
    const payload = await req.json().catch(() => ({}));
    const id = payload?.entity_id || payload?.event?.entity_id || payload?.data?.id || payload?.notification?.id || payload?.id;
    // All sends originate from a persisted notification. Ignore caller-supplied
    // recipients, text, preferences, and links, even on a workflow retry.
    if (typeof id !== 'string' || !id) return Response.json({skipped:true, reason:'Missing notification ID'});
    const [notification] = await entities.Notification.filter({id}, '-created_date', 1);
    if (!notification || notification.push_accepted_at) return Response.json({skipped:true});
    // Inbox items can also be created by browsers. Only the platform's
    // server identity may originate a push, even when the workflow runs as admin.
    if (!String(notification.created_by_id || '').startsWith('service_')) {
      return Response.json({skipped:true, reason:'In-app message only'});
    }
    const userId = notification.user_id || notification.userId;
    const type = notification.type;
    const methods = deliveryMethodsFor(notification, type);
    if (!userId || !methods.includes('push') || ADMIN_INBOX_TYPES.has(type) ||
        DEPRECATED_PUSH_TYPES.has(type) || ['deprecated','future'].includes(notification.registry_status)) {
      return Response.json({skipped:true, reason:'Not a push notification'});
    }
    if (!await pushEnabledForApp(entities)) return Response.json({skipped:true, reason:'Delivery paused'});

    const vendor = ['vendor_checkin','vendor_subscription'].includes(type);
    if (vendor && notification.related_entity_type !== 'vendor_checkin') return Response.json({skipped:true});
    const dedupe = vendor ? 'vendor_stop_' + notification.related_entity_id + '_' + userId :
      (notification.dedupe_key || notification.metadata?.dedupe_key || 'notification_' + userId + '_' + id);
    const Log = entities.PushNotificationDeliveryLog;
    const logData = {
      user_id:userId, notification_id:id, notification_type:type,
      source_type:notification.related_entity_type, source_id:notification.related_entity_id, dedupe_key:dedupe,
    };
    const prior = await Log.filter({dedupe_key:dedupe, user_id:userId}, '-created_date', 10);
    if (prior.some(item => item.push_sent || item.delivery_status === 'skipped' || item.error_message === 'Push disabled by preference')) {
      return Response.json({skipped:true, reason:'Already processed'});
    }
    const [pref] = await entities.NotificationPreference.filter({user_id:userId}, '-created_date', 1);
    const skip = async reason => {
      await Log.create({...logData, push_sent:false, delivery_status:'skipped', error_message:reason});
      return Response.json({skipped:true, reason});
    };
    if (pref?.push_enabled !== true || !isPushAllowedByPreferences(type, pref)) return skip('Push disabled by preference');

    // Choose a single route. A browser registration must never block or
    // duplicate a phone alert. Only explicitly opted-in accounts use native.
    const native = pref.native_push_enabled === true;
    const channel = native ? 'native' : 'onesignal';
    let ids = [];
    if (!native) {
      const rows = await entities.PushSubscription.filter({user_id:userId, is_active:true, permission_status:'enabled'});
      ids = [...new Set(rows.map(row => row.onesignal_subscription_id).filter(Boolean))];
      if (!ids.length) return skip('No active push subscription');
    }
    const content = vendor ? await currentVendorPush(entities, notification, userId, pref) : notification;
    if (!content) return skip('Check-in or nearby alert is no longer active');

    const now = new Date().toISOString();
    const claimed = await entities.Notification.updateMany({
      id, $and:[
        {$or:[{push_accepted_at:{$exists:false}}, {push_accepted_at:null}]},
        {$or:[{push_claimed_at:{$exists:false}}, {push_claimed_at:null}, {push_claimed_at:{$lt:new Date(Date.now()-300000).toISOString()}}]},
      ],
    }, {$set:{push_claimed_at:now}});
    if (claimed.updated !== 1) return Response.json({skipped:true, reason:'Already claimed'});

    const url = yarditLink(content.deep_link || content.metadata?.url);
    const title = String(content.title || 'Yardit notification').slice(0,80);
    const message = String(content.message || title).slice(0,180);
    try {
      if (native) {
        await sendPhonePush(client, userId, title, message, url);
      } else {
        await sendOneSignal(ids, title, message, url, content.idempotencyKey || uuidv5(dedupe, uuidv5.URL));
      }
    } catch (err) {
      const error = native ? 'Native phone request failed' : 'OneSignal request failed';
      console.error(error, err?.response?.status || err?.status || 'delivery error');
      await Log.create({...logData, delivery_channel:channel, delivery_status:'failed', push_sent:false, error_message:error});
      await entities.Notification.updateMany({id, push_claimed_at:now}, {$unset:{push_claimed_at:''}});
      return Response.json({error}, {status:502});
    }
    const accepted = new Date().toISOString();
    await Promise.all([
      entities.Notification.updateMany({id, push_claimed_at:now}, {$set:{push_accepted_at:accepted}}),
      Log.create({...logData, delivery_channel:channel, delivery_status:'accepted', push_sent:true,
        push_sent_at:accepted, ...(!native ? {onesignal_player_id:ids[0]} : {})}),
    ]);
    return Response.json({success:true, channel, history_notification_id:id});
  } catch (err) {
    console.error('Push workflow failed', err?.response?.status || err?.status || 'internal error');
    return Response.json({error:'Unable to process push notification.'}, {status:500});
  }
});
