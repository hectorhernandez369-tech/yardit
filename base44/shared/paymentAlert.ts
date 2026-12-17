// A master profile alone does not grant access to payment incidents.
// Recheck at delivery in case the administrator's access has changed.
export async function activePaymentAdmin(entities, userId) {
  if (typeof userId !== 'string' || !userId) return false;
  const [[user], [profile]] = await Promise.all([
    entities.User.filter({ id: userId }, '-created_date', 1),
    entities.AdminProfile.filter({ user_id: userId, role_label: 'master', is_active: true }, '-created_date', 1),
  ]);
  return user?.id === userId && ['admin', 'master', 'super_master'].includes(user.role) &&
    profile?.user_id === userId && profile.is_active === true && profile.role_label === 'master';
}

// Called only after Stripe signature verification. A provider-declined charge
// that was processed normally is not a failure of Yardit's payment system.
export async function queuePaymentIncident(entities, event) {
  if (event?.livemode !== true || !event.id) return;
  // A stable opaque key lets Stripe retries fill in a missing channel or
  // recipient without exposing any payment identifiers or error details.
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(event.id));
  const incident = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
  const notice = {
    type: 'payment_webhook_failure',
    title: 'Payment processing alert',
    message: 'Yardit could not process a payment update. Review the payments dashboard.',
    deep_link: '/AdminLite?liteTab=payments',
    related_entity_type: 'payment_incident',
    related_entity_id: incident,
  };
  const inbox = async () => {
    const [existing] = await entities.AdminInboxItem.filter({
      type: notice.type, related_entity_id: incident,
    }, '-created_date', 1);
    if (!existing) {
      await entities.AdminInboxItem.create({
        ...notice, category: 'billing', priority: 'critical', status: 'unread', recipient_role: 'master',
      });
    }
  };
  const notify = async userId => {
    if (!await activePaymentAdmin(entities, userId)) return;
    const key = 'payment_incident_' + incident + '_' + userId;
    const [existing] = await entities.Notification.filter({ user_id: userId, dedupe_key: key }, '-created_date', 1);
    if (!existing) {
      // The normal delivery workflow applies billing opt-outs and pause controls.
      await entities.Notification.create({
        ...notice, user_id: userId, userId, delivery_methods: ['push'], dedupe_key: key,
        registry_status: 'active', read: true, is_read: true,
      });
    }
  };
  const push = async () => {
    const masters = await entities.AdminProfile.filter({ role_label: 'master', is_active: true });
    const ids = [...new Set(masters.map(profile => profile.user_id).filter(Boolean))];
    const results = await Promise.allSettled(ids.map(notify));
    if (results.some(result => result.status === 'rejected')) throw new Error('Unable to queue all payment alerts');
  };
  const results = await Promise.allSettled([inbox(), push()]);
  if (results.some(result => result.status === 'rejected')) throw new Error('Unable to queue all payment alerts');
}
