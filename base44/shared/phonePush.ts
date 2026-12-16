import { isDeveloperAccount } from './developerAccess.ts';

// Legacy Yardit workflows run as the app owner, whose app role is "master".
// Neither an email address nor a client-supplied role can grant this permission.
export async function canRunPushWorkflow(client, user) {
  if (!user?.id) return false;
  if (user.role === 'admin') return true;
  if (!isDeveloperAccount(user) || user.role !== 'master') return false;
  const rows = await client.asServiceRole.entities.AdminProfile.filter({
    user_id: user.id, role_label: 'master', is_active: true,
  }, '-created_date', 1);
  return rows.some(row => row.user_id === user.id && row.role_label === 'master' && row.is_active === true);
}

export async function pushEnabledForApp(entities) {
  const [lock, toggle] = await Promise.all(['cost_emergency_lock', 'cost_push_enabled'].map(
    key => entities.AppSetting.filter({ key }, '-created_date', 1)
  ));
  return String(lock[0]?.value).toLowerCase() !== 'true' &&
    String(toggle[0]?.value).toLowerCase() !== 'false';
}

export function yarditLink(path) {
  try {
    const url = new URL(path || '/Notifications', 'https://yardit.app');
    if (url.origin === 'https://yardit.app' && !url.username && !url.password) return url.href;
  } catch { /* Unknown destinations open the signed-in inbox. */ }
  return 'https://yardit.app/Notifications';
}

// The mobile app registers its own tokens. Never use a browser subscription
// as a proxy for whether the signed-in user can receive a native notification.
export async function sendPhonePush(client, userId, title, message, path) {
  const response = await client.asServiceRole.integrations.Core.SendPushNotification({
    user_id: userId,
    title: String(title || 'Yardit').slice(0, 80),
    content: String(message || title || 'Open Yardit for details.').slice(0, 180),
    action_label: 'Open Yardit',
    action_url: yarditLink(path),
  });
  const result = response?.data ?? response;
  if (result === false || result?.success === false || result?.error || result?.sent === false ||
      result?.sent === 0 || result?.recipients === 0 || result?.sent_count === 0 ||
      result?.errors?.length || ['failed', 'error', 'skipped'].includes(result?.status)) {
    throw new Error('Phone notification was not accepted.');
  }
}
