import { isPublicVendor } from '../../shared/vendorAccess.ts';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.64';
import { getSavedVendorAlertArea, getVerifiedVendorAlertHome, isVendorFollow, preferredVendorFollow } from '../../shared/vendorAlertArea.ts';
import { allMatching } from '../../shared/vendorCheckInAlerts.ts';

const radiusOptions = [1, 2, 5, 10, 25];
const actions = ['get', 'list', 'follow', 'unfollow', 'set_alerts'];

function fail(error, status = 400) {
  return Response.json({ error }, { status });
}

function shopperSubscription(row) {
  if (!isVendorFollow(row)) return null;
  return {
    vendor_account_id: row.vendor_account_id,
    is_following: true,
    subscription_enabled: row.subscription_enabled === true,
    radius_miles: radiusOptions.includes(row.radius_miles) ? row.radius_miles : 2,
    ...getSavedVendorAlertArea(row),
  };
}

async function listFollowing(entity, userId, cursor) {
  // Paginate businesses, not individual preference rows, to include each vendor once.
  const page = await entity.filter({
    user_id: userId,
    $or: [{ is_following: true }, { subscription_enabled: true }],
  }, { distinct: 'vendor_account_id', limit: 40, cursor });
  const byVendor = new Map();
  if (page.items.length) {
    const rows = await allMatching(entity, { user_id: userId, vendor_account_id: { $in: page.items } });
    for (const row of rows) {
      if (!byVendor.has(row.vendor_account_id)) byVendor.set(row.vendor_account_id, []);
      byVendor.get(row.vendor_account_id).push(row);
    }
  }
  const subscriptions = page.items.map(id => shopperSubscription(preferredVendorFollow(byVendor.get(id) || []))).filter(Boolean);
  return Response.json({ subscriptions, next_cursor: page.next_cursor || null });
}

export default async function(req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(error => {
      if (error.status === 401 || error.status === 403) return null;
      throw error;
    });
    if (!user?.id) return fail('Sign in to follow vendors.', 401);
    if (user.accountStatus === 'deleted' || user.data?.accountStatus === 'deleted'
      || user.account_deletion_status === 'completed') return fail('Account is closed.', 403);

    const body = await req.json().catch(() => null);
    if (!actions.includes(body?.action)) return fail('Unknown follow action.');
    const entity = base44.asServiceRole.entities.VendorNotificationSubscription;
    if (body.action === 'list') {
      if (body.cursor != null && (typeof body.cursor !== 'string' || body.cursor.length > 4096)) return fail('Invalid page cursor.');
      return await listFollowing(entity, user.id, body.cursor);
    }
    const vendorId = body.vendor_account_id;
    if (typeof vendorId !== 'string' || !vendorId.trim() || vendorId.length > 128) return fail('Choose a vendor page.');
    const key = { user_id: user.id, vendor_account_id: vendorId };
    if (body.action === 'unfollow') {
      await entity.deleteMany(key);
      return Response.json({ subscription: null });
    }
    const existing = preferredVendorFollow(await allMatching(entity, key));
    if (body.action === 'get') return Response.json({ subscription: shopperSubscription(existing) });

    const now = new Date().toISOString();
    const stamp = { preferences_updated_at: now, updated_at: now };
    if (body.action === 'set_alerts') {
      if (typeof body.subscription_enabled !== 'boolean') return fail('Choose whether to receive alerts.');
      if (!body.subscription_enabled) {
        if (!isVendorFollow(existing)) return Response.json({ subscription: null });
        await entity.update(existing.id, { is_following: true, subscription_enabled: false, ...stamp });
        return Response.json({ subscription: shopperSubscription({ ...existing, is_following: true, subscription_enabled: false }) });
      }
    }

    const [vendor] = await base44.asServiceRole.entities.VendorAccount.filter({ id: vendorId }, '-created_date', 1);
    if (!isPublicVendor(vendor)) return fail('This vendor page is unavailable.', 404);
    if (vendor.owner_user_id === user.id || (user.email && vendor.owner_email?.toLowerCase() === user.email.toLowerCase())) {
      return fail('You already manage this vendor.', 403);
    }

    let choices = {};
    if (body.action === 'set_alerts') {
      const radius = body.radius_miles ?? existing?.radius_miles ?? 2;
      if (!radiusOptions.includes(radius)) return fail('Choose a supported alert distance.');
      const hasArea = ['area_latitude', 'area_longitude', 'area_label'].some(field => field in body);
      if (body.use_home != null && typeof body.use_home !== 'boolean') return fail('Choose a valid alert area.');
      if (hasArea && body.use_home) return fail('Choose one alert area.');
      let area = getSavedVendorAlertArea(existing) || getVerifiedVendorAlertHome(user);
      if (body.use_home) area = getVerifiedVendorAlertHome(user);
      if (hasArea) area = getSavedVendorAlertArea(body);
      if (!area) return fail('Choose a location to use for nearby alerts.');
      choices = { subscription_enabled: true, radius_miles: radius, ...area };
    } else if (isVendorFollow(existing)) {
      // Tapping Follow again never changes previously saved alert preferences.
      return Response.json({ subscription: shopperSubscription(existing) });
    }

    const data = { ...key, is_following: true, ...choices, ...stamp };
    let saved;
    if (existing) {
      saved = await entity.update(existing.id, data);
    } else {
      // A partial upsert preserves an opt-in if Follow and Enable arrive together.
      const result = await entity.upsert([data], { key: ['user_id', 'vendor_account_id'] });
      [saved] = result.records;
    }
    return Response.json({ subscription: shopperSubscription(saved) });
  } catch (error) {
    console.error('manageVendorFollow', error?.status || error?.name || 'unknown');
    return fail('Could not load or save this vendor follow. Please try again.', 500);
  }
}
