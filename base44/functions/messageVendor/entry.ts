import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { isPublicVendor } from '../../shared/vendorAccess.ts';

export default async function(req) {
  try {
    const client = createClientFromRequest(req);
    const { accountId, name, contact, message } = await req.json();
    if (typeof accountId !== 'string' || typeof message !== 'string' || !message.trim() || message.length > 1500) {
      return Response.json({ error: 'Enter a message of up to 1500 characters.' }, { status: 400 });
    }
    const entities = client.asServiceRole.entities;
    const [account] = await entities.VendorAccount.filter({ id: accountId });
    if (!isPublicVendor(account) || !account.owner_user_id) {
      return Response.json({ error: 'This business is unavailable.' }, { status: 404 });
    }
    const recipient = account.owner_user_id;
    const sender = String(name || '').trim().slice(0, 100);
    const reply = String(contact || '').trim().slice(0, 180);
    await entities.Notification.create({
      userId: recipient, user_id: recipient, user_email: recipient.includes('@') ? recipient : undefined,
      title: 'New business message', type: 'vendor_message', related_entity_type: 'vendor_account',
      related_entity_id: account.id, read: false, is_read: false,
      message: (sender || 'A customer') + ': ' + message.trim() + (reply ? ' Contact: ' + reply : ''),
      metadata: { vendor_account_id: account.id, sender_name: sender, sender_contact: reply },
    });
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: 'Could not send this message.' }, { status: 500 });
  }
}
