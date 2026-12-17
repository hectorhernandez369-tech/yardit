import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { canRunPushWorkflow } from '../../shared/phonePush.ts';

const fifteenMinutes = 15 * 60 * 1000;
function recent(timestamp) {
  const age = Date.now() - Date.parse(timestamp);
  return age >= 0 && age <= fifteenMinutes;
}

// The existing activity row is the single claim point across tabs and retries.
async function enqueue(entities, source, event, data) {
  const claim = new Date().toISOString();
  const locked = await source.updateMany({
    id: event.id, created_by_id: event.created_by_id,
    $or: [{ notification_claimed_at: { $exists: false } }, { notification_claimed_at: null }],
  }, { $set: { notification_claimed_at: claim } });
  if (locked.updated !== 1) return false;
  try {
    const [existing] = await entities.Notification.filter({
      dedupe_key: data.dedupe_key, user_id: data.user_id,
    }, '-created_date', 1);
    if (existing) return false;
    await entities.Notification.create({
      ...data, userId: data.user_id, is_read: false, read: false, registry_status: 'active',
    });
    return true;
  } catch (error) {
    await source.updateMany({ id: event.id, notification_claimed_at: claim }, { $unset: { notification_claimed_at: '' } });
    throw error;
  }
}

async function welcome(entities, actor) {
  if (!recent(actor.created_date)) return false;
  const [event] = await entities.UserActivityLog.filter({
    user_id: actor.id, created_by_id: actor.id, event_type: 'account_created',
  }, 'created_date', 1);
  if (!event || !recent(event.created_date)) return false;
  return enqueue(entities, entities.UserActivityLog, event, {
    user_id: actor.id, type: 'account_created', delivery_methods: ['bell'],
    title: 'Welcome to Yardit', message: 'Your Yardit account was created.',
    deep_link: '/Profile', dedupe_key: 'welcome_' + actor.id,
  });
}

const statusMessages = new Map([
  ['waiting_for_user', ['Waiting For User', 'Yardit Support needs your response. Please check your email.']],
  ['resolved', ['Resolved', 'Your Yardit support request was resolved.']],
  ['closed', ['Closed', 'Your Yardit support request was closed.']],
]);

async function notifyRequester(entities, actor, actionId) {
  const [event] = await entities.TicketAction.filter({
    id: actionId, created_by_id: actor.id, admin_id: actor.id,
  }, '-created_date', 1);
  if (!event || !recent(event.created_date) || !event.ticket_id) return false;
  const [ticket] = await entities.SupportTicket.filter({ id: event.ticket_id }, '-created_date', 1);
  // A form email or a caller-supplied recipient is never enough to choose a phone.
  const owner = ticket?.created_by_id;
  if (!owner || ticket.requester_user_id !== owner || owner === actor.id) return false;
  const replied = event.action === 'AI draft reply emailed';
  const status = statusMessages.get(ticket.status);
  if (replied) {
    if (event.details !== 'Reply sent to ' + ticket.email) return false;
  } else if (!status || !(
    (event.action === 'Status changed' && event.details === 'Status changed to ' + status[0]) ||
    (event.action === 'Master approved' && ticket.master_approved && ticket.status === 'resolved')
  )) return false;
  const [requester] = await entities.User.filter({ id: owner }, '-created_date', 1);
  if (!requester?.email || requester.email.toLowerCase() !== ticket.email?.trim().toLowerCase()) return false;
  return enqueue(entities, entities.TicketAction, event, {
    user_id: owner, type: replied ? 'support_reply' : 'support_status', delivery_methods: ['push', 'bell'],
    title: 'Yardit Support',
    message: replied ? 'We replied to your support request. Check your email to read the reply.' : status[1],
    deep_link: '/MySupportTickets', dedupe_key: 'support_action_' + event.id,
    related_entity_type: 'SupportTicket', related_entity_id: ticket.id,
  });
}

Deno.serve(async req => {
  if (req.method !== 'POST') return Response.json({ error: 'POST required' }, { status: 405 });
  try {
    const client = createClientFromRequest(req);
    const actor = await client.auth.me().catch(() => null);
    if (!actor?.id) return Response.json({ error: 'Sign in first' }, { status: 401 });
    const body = await req.json().catch(() => null);
    const entities = client.asServiceRole.entities;
    if (body?.kind === 'welcome') return Response.json({ queued: await welcome(entities, actor) });
    if (body?.kind !== 'support' || typeof body.action_id !== 'string' || !body.action_id) {
      return Response.json({ error: 'Unknown activity' }, { status: 400 });
    }
    if (!await canRunPushWorkflow(client, actor)) {
      if (!['admin_lite', 'supervisor', 'master'].includes(actor.role)) return Response.json({ error: 'Staff only' }, { status: 403 });
      const [profile] = await entities.AdminProfile.filter({user_id: actor.id, is_active: true}, '-created_date', 1);
      if (!['basic', 'supervisor', 'master'].includes(profile?.role_label)) return Response.json({ error: 'Staff only' }, { status: 403 });
    }
    return Response.json({ queued: await notifyRequester(entities, actor, body.action_id) });
  } catch {
    return Response.json({ error: 'Could not queue activity notice' }, { status: 500 });
  }
});
