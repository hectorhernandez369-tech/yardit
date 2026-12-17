import { createClientFromRequest } from 'npm:@base44/sdk@0.8.67';
import { canRunPushWorkflow, latestPreferences, pushEnabledForApp } from '../../shared/phonePush.ts';
import { isPublicReminderListing, PUBLIC_REMINDER_STATUSES } from '../../shared/listingOpenAlerts.ts';
import { getVerifiedVendorAlertHome } from '../../shared/vendorAlertArea.ts';

const PACIFIC = 'America/Los_Angeles';

function milesBetween(lat1, lon1, lat2, lon2) {
  const toRad = (value) => value * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 3958.8 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getYmd(date, timeZoneId) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: timeZoneId || 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function isCandidateListing(listing, now) {
  if (!isPublicReminderListing(listing, now)) return false;
  try {
    const tz = listing.timeZoneId || PACIFIC;
    const today = getYmd(now, tz);
    if (listing.earlyVisibilityDates?.includes(today)) return false;
    if (listing.activeDates?.length) return listing.activeDates.includes(today);
    const first = listing.selectedRangeStartDate || (listing.startDateTime && getYmd(new Date(listing.startDateTime),tz));
    const last = listing.selectedRangeEndDate || (listing.endDateTime && getYmd(new Date(listing.endDateTime),tz)) || first;
    return !!first && first <= today && today <= last;
  } catch { return false; }
}

Deno.serve(async req => {
  try {
    const client = createClientFromRequest(req);
    const user = await client.auth.me().catch(() => null);
    if (!await canRunPushWorkflow(client,user)) return Response.json({error:'Workflow access required'}, {status:user ? 403 : 401});
    const entities = client.asServiceRole.entities;
    const dryRun = (await req.json().catch(() => ({})))?.dry_run === true;
    const now = new Date();
    const runDate = getYmd(now, PACIFIC);
    if (!await pushEnabledForApp(entities)) return Response.json({skipped:true, reason:'Delivery paused'});
    const prefs = await latestPreferences(entities,'listings_near_me_push_enabled');
    if (!prefs.length) return Response.json({created:0, success:true});
    const candidates = [];
    let cursor;
    do {
      const page = await entities.Listing.filter({status:{$in:PUBLIC_REMINDER_STATUSES}}, {limit:200,cursor});
      for (const listing of page.items) if (isCandidateListing(listing,now)) candidates.push(listing);
      cursor = page.next_cursor;
    } while (cursor);
    let created = 0;
    for (let offset=0; candidates.length && offset<prefs.length; offset+=75) {
      const batch = prefs.slice(offset,offset+75);
      const users = await entities.User.filter({id:{$in:batch.map(p=>p.user_id)}}, 'id',batch.length);
      for (const pref of batch) {
        const home = getVerifiedVendorAlertHome(users.find(item => item.id === pref.user_id));
        if (!home) continue;
        const radius = Number(pref.listings_near_me_radius_miles ?? 2);
        if (![1,2,5,10,25].includes(radius)) continue;
        const count = candidates.filter(listing => {
          const owner = listing.ownerUserId ?? listing.owner_user_id ?? listing.created_by_id;
          return owner !== pref.user_id && milesBetween(home.area_latitude,home.area_longitude,listing.lat,listing.lng) <= radius;
        }).length;
        if (!count) continue;
        const key = 'nearby_listings_daily_digest_' + pref.user_id + '_' + runDate;
        const [prior] = await entities.Notification.filter({user_id:pref.user_id,dedupe_key:key}, '-created_date',1);
        if (prior) continue;
        if (!dryRun) await entities.Notification.create({
          userId:pref.user_id, user_id:pref.user_id, type:'nearby_listings_daily_digest',
          title:'Listings near you today',
          message: count === 1 ? '1 Yardit listing is happening near you today.' : count + ' Yardit listings are happening near you today.',
          delivery_methods:['push'], deep_link:'/?nearbyToday=1', dedupe_key:key, registry_status:'active',
          trigger:'Daily 5 AM Pacific nearby listings summary', related_entity_type:'listing_summary', related_entity_id:runDate,
          metadata:{dedupe_key:key,listing_count:count,radius_miles:radius}, read:true, is_read:true,
        });
        created++;
      }
    }
    return Response.json({success:true,dry_run:dryRun,created,candidate_count:candidates.length});
  } catch {
    return Response.json({error:'Unable to process nearby alerts.'},{status:500});
  }
});
