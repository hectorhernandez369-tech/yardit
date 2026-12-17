import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { canRunPushWorkflow } from '../../shared/phonePush.ts';
import { allMatching } from '../../shared/vendorCheckInAlerts.ts';
import { currentOpening, PUBLIC_REMINDER_STATUSES } from '../../shared/listingOpenAlerts.ts';

const REGISTRY_VERSION = '2026-06-24';

async function queueOpening(entities, listing, opening, userId, saved, dryRun) {
  const type = saved ? 'saved_listing_active' : 'listing_open';
  const dedupeKey = [type, userId, listing.id, opening.localDate].join('_');
  const [existing] = await entities.Notification.filter({user_id:userId, dedupe_key:dedupeKey}, '-created_date', 1);
  if (existing) return false;
  const title = listing.title || listing.event_name || listing.listingNumber || 'Yardit listing';
  const link = '/ListingDetail?id=' + encodeURIComponent(listing.id);
  if (!dryRun) {
    await entities.Notification.create({
      userId, user_id:userId, type,
      title: saved ? 'A saved listing is open' : 'Your listing is open',
      message: saved ? '“' + title + '” is scheduled to open now.' : 'Your Yardit listing "' + title + '" is scheduled to be open now.',
      read:false, is_read:false,
      recipient: saved ? 'user who saved this listing' : 'listing owner',
      trigger:'Seller-selected open time on an active listing date',
      delivery_methods:['push', 'bell'], deep_link:link, dedupe_key:dedupeKey,
      registry_status:'active', registry_version:REGISTRY_VERSION,
      related_entity_type:'listing', related_entity_id:listing.id,
      metadata:{
        dedupe_key:dedupeKey, listing_id:listing.id, listing_number:listing.listingNumber || '',
        active_date:opening.localDate, open_time:opening.openTime, time_zone_id:opening.timeZoneId, url:link,
      },
    });
  }
  return true;
}

async function queueSavedOpenings(entities, listing, opening, dryRun) {
  // SavedListing is the active bookmark feature. Legacy TrackedListing rows
  // refer to Location records and cannot establish that a Listing was saved.
  const bookmarks = await allMatching(entities.SavedListing, {listing_id:listing.id});
  const recipients = new Set();
  for (const row of bookmarks) {
    if (row.user_id && row.user_id !== listing.ownerUserId && row.created_by_id === row.user_id) recipients.add(row.user_id);
  }
  let count = 0;
  for (const userId of recipients) {
    const [pref] = await entities.NotificationPreference.filter({user_id:userId}, '-created_date', 1);
    if (pref?.push_enabled !== true || pref.saved_listing_push_enabled !== true) continue;
    if (await queueOpening(entities, listing, opening, userId, true, dryRun)) count++;
  }
  return count;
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
    const dryRun = payload?.dry_run === true;
    const now = dryRun && payload.now ? new Date(payload.now) : new Date();
    const created = [];
    let savedCount = 0;
    let skippedCount = 0;
    let cursor;
    do {
      const page = await entities.Listing.filter({status:{$in:PUBLIC_REMINDER_STATUSES}}, {limit:200, cursor});
      for (const listing of page.items) {
        const opening = currentOpening(listing, now);
        if (!opening) { skippedCount++; continue; }
        if (listing.listingType === 'yard_sale' && listing.ownerUserId &&
            await queueOpening(entities, listing, opening, listing.ownerUserId, false, dryRun)) {
          created.push({listing_id:listing.id, owner_user_id:listing.ownerUserId, dry_run:dryRun});
        }
        // A previous owner notice must not suppress reminders to shoppers.
        savedCount += await queueSavedOpenings(entities, listing, opening, dryRun);
      }
      cursor = page.next_cursor;
    } while (cursor);
    return Response.json({
      success:true, dry_run:dryRun, created_count:created.length + savedCount, created,
      saved_count:savedCount, skipped_count:skippedCount,
    });
  } catch {
    return Response.json({error:'Unable to process listing opening alerts.'}, {status:500});
  }
});
