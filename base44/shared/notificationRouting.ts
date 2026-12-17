// Only server-issued events listed here may interrupt a user. Inbox-only events
// stay in the inbox even if a caller supplies delivery_methods containing "push".
const ALIASES = new Map([
  ['join_response_accept', 'join_request_accepted'],
  ['join_response_deny', 'join_request_denied'],
  ['join_request_approved', 'join_request_accepted'],
  ['co_host_accepted', 'co_host_accept'],
  ['co_host_declined', 'co_host_decline'],
]);
export function notificationType(type) {
  return ALIASES.get(type) || type;
}
const ROUTES = {
  account_alerts_push_enabled: [
    'listing_open','neighborhood_sale_active','neighborhood_sale_warning_48h',
    'neighborhood_sale_canceled','neighborhood_rescue_ready','neighborhood_sale_participant_standalone',
    'neighborhood_sale_fallback_applied','neighborhood_sale_fallback_cancelled','admin_test_push',
  ],
  billing_alerts_push_enabled: [
    'neighborhood_sale_payment_retry_scheduled','neighborhood_sale_payment_failed_cancelled','payment_webhook_failure',
  ],
  approval_alerts_push_enabled: [
    'join_request','join_request_accepted','join_request_denied','removed_from_neighborhood',
    'co_host_invite','co_host_accept','co_host_decline','halloween_assisted_approval',
    'admin_listing_created','residential_access_request','residential_access_approved','residential_access_denied',
    'vendor_event','vendor_event_invite','event_collaboration_invite','event_collaboration_accepted',
    'event_collaboration_declined','vendor_access_invite',
  ],
  safety_alerts_push_enabled: ['listing_removed','admin_safety_priority'],
  policy_alerts_push_enabled: ['policy_notice'],
  support_alerts_push_enabled: ['support_reply','support_status'],
};
const category = new Map<string,string>();
for (const [setting, types] of Object.entries(ROUTES)) {
  for (const type of types) category.set(type, setting);
}
const independent = new Map([
  ['nearby_listings_daily_digest','listings_near_me_push_enabled'],
  ['saved_listing_active','saved_listing_push_enabled'],
  ['vendor_checkin','vendor_near_me_push_enabled'],
  ['yardit_announcement','marketing_push_enabled'],
]);

export function pushMethods(notification, type) {
  if (!category.has(type) && !independent.has(type) && type !== 'vendor_subscription') return [];
  return Array.isArray(notification.delivery_methods) && notification.delivery_methods.length
    ? notification.delivery_methods : ['push','bell'];
}

export function allowsPush(type, pref) {
  if (pref?.push_enabled !== true) return false;
  // Per-business opt-in, distance and live status are verified by currentVendorPush.
  if (type === 'vendor_subscription') return true;
  const optIn = independent.get(type);
  if (optIn) return pref[optIn] === true;
  const field = category.get(type);
  return !!field && pref.alerts_push_enabled !== false && pref[field] !== false;
}
