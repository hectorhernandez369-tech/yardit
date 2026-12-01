import { createClientFromRequest } from 'npm:@base44/sdk@0.8.57';
import tzLookup from 'npm:tz-lookup@6.1.25';
import { getPublicAlertStop, isCurrentPublicCheckIn } from '../../shared/vendorCheckInAlerts.ts';
import { renderVendorStopHtml, renderVendorStopNotice, shareOrigin } from './page.ts';

export default async function(req) {
  const origin = shareOrigin(req);
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': "default-src 'none'; img-src https: http:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  };
  const respond = (body, status, extraHeaders = {}) => new Response(req.method === 'HEAD' ? null : body, {
    status, headers: { ...headers, ...extraHeaders },
  });
  if (!['GET', 'HEAD'].includes(req.method)) return respond(renderVendorStopNotice(origin,
    'Open this share link', 'Open the shared link to see the vendor’s current stop.'), 405, { Allow: 'GET, HEAD' });

  const params = new URL(req.url).searchParams;
  const pinId = params.get('vendorPin'), checkInId = params.get('vendorCheckIn');
  if (params.getAll('vendorPin').length !== 1 || params.getAll('vendorCheckIn').length !== 1 ||
      !/^[a-f0-9]{24}$/i.test(pinId || '') || !/^[a-f0-9]{24}$/i.test(checkInId || '')) {
    return respond(renderVendorStopNotice(origin, 'Invalid vendor stop link',
      'This link is incomplete. Open Yardit to find current vendor locations.'), 400);
  }
  const shareUrl = `${origin}/functions/shareVendorStop?${new URLSearchParams({ vendorPin: pinId, vendorCheckIn: checkInId })}`;
  try {
    // This is deliberately a guest-readable share of an already-public live stop.
    // The shared resolver validates ownership, active records, the current window and the latest stop.
    const base44 = createClientFromRequest(req);
    const stop = await getPublicAlertStop(base44.asServiceRole.entities, checkInId);
    const zonedTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i;
    if (!stop || stop.pin.id !== pinId || stop.checkIn.id !== checkInId ||
        stop.checkIn.vendor_pin_id !== pinId || stop.checkIn.vendor_account_id !== stop.vendor.id ||
        stop.pin.vendor_account_id !== stop.vendor.id || !isCurrentPublicCheckIn(stop.checkIn, Date.now()) ||
        !zonedTimestamp.test(stop.checkIn.checkin_start_time) || !zonedTimestamp.test(stop.checkIn.checkin_end_time)) {
      return respond(renderVendorStopNotice(origin, 'This stop is no longer active',
        'This check-in has ended or is unavailable. Open Yardit to find current vendor locations.', shareUrl), 410);
    }
    const timeZone = tzLookup(stop.checkIn.checkin_latitude, stop.checkIn.checkin_longitude);
    return respond(renderVendorStopHtml(stop, origin, timeZone), 200);
  } catch {
    return respond(renderVendorStopNotice(origin, 'We couldn’t confirm this stop',
      'Current hours and location are temporarily unavailable. Please try this link again shortly.', shareUrl), 503,
      { 'Retry-After': '30' });
  }
}
