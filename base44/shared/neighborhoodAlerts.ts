// Each persisted alert has one delivery workflow. Never send from a browser mutation.
export async function queueNeighborhoodAlert(client, record) {
  const userId = record.user_id || record.userId;
  if (!userId || !record.related_entity_id) throw new Error('Missing Neighborhood Sale alert recipient or source.');
  const key = record.dedupe_key || [record.type, record.related_entity_id, userId].join('_');
  const notifications = client.asServiceRole.entities.Notification;
  const existing = await notifications.filter({ user_id: userId, dedupe_key: key }, '-created_date', 1);
  if (existing[0]) return existing[0];
  return notifications.create({
    read: false, is_read: false, deep_link: '/Notifications',
    ...record,
    user_id: userId, userId, dedupe_key: key,
    delivery_methods: record.delivery_methods || ['push', 'bell'],
  });
}
