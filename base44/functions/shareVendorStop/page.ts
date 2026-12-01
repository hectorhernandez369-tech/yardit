const clean = (value) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function publicHttpUrl(value) {
  try {
    const url = new URL(clean(value));
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

export function shareOrigin(request) {
  const trustedUrl = publicHttpUrl(request.headers.get('X-Base44-App-Url'));
  if (!trustedUrl) return 'https://yardit.app';
  const url = new URL(trustedUrl);
  const knownHost = ['yardit.app', 'yardit.base44.app'].includes(url.hostname) ||
    /^checkpoint--690f554506edf795e5d84121--[a-f0-9]{24}\.base44\.app$/i.test(url.hostname);
  return url.protocol === 'https:' && !url.port && knownHost ? url.origin : 'https://yardit.app';
}

function hoursForStop(checkIn, timeZone) {
  const start = new Date(checkIn.checkin_start_time), end = new Date(checkIn.checkin_end_time);
  const date = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const clock = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true });
  const zone = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' });
  const zoneName = (instant) => zone.formatToParts(instant).find((part) => part.type === 'timeZoneName').value;
  const startZone = zoneName(start), endZone = zoneName(end);
  const startTime = `${clock.format(start)}${startZone !== endZone ? ` ${startZone}` : ''}`;
  const endTime = `${clock.format(end)} ${endZone}`;
  return date.format(start) === date.format(end)
    ? `${date.format(start)} · ${startTime}–${endTime}`
    : `${date.format(start)} · ${startTime} – ${date.format(end)} · ${endTime}`;
}

function htmlPage({ title, description, shareUrl, content, logo = '', imageAlt = '' }) {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Yardit">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(shareUrl)}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
${logo ? `<meta property="og:image" content="${escapeHtml(logo)}"><meta property="og:image:alt" content="${escapeHtml(imageAlt)}"><meta name="twitter:image" content="${escapeHtml(logo)}"><meta name="twitter:image:alt" content="${escapeHtml(imageAlt)}">` : ''}
<link rel="canonical" href="${escapeHtml(shareUrl)}">
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:#f1f6f3;color:#244a43;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;display:grid;place-items:center;padding:24px 16px}.card{width:100%;max-width:460px;background:#fff;border:1px solid #dbe5df;border-radius:24px;box-shadow:0 16px 48px #244a4314;padding:28px}.brand{font-size:12px;font-weight:800;letter-spacing:.12em;margin:0 0 24px;color:#53736a}.identity{display:flex;align-items:center;gap:14px}.logo{height:64px;width:64px;object-fit:contain;flex-shrink:0;border:1px solid #e2e8e4;border-radius:16px;padding:4px}h1{font-size:24px;line-height:1.2;margin:0;overflow-wrap:anywhere}.badge{display:inline-block;margin:10px 0 0;border-radius:20px;background:#e5f4ed;color:#21664e;padding:5px 10px;font-size:13px;font-weight:700}.pin{color:#64756d;margin:14px 0 0;overflow-wrap:anywhere}.details{background:#f1f6f3;border-radius:16px;padding:16px;margin:22px 0}.label{font-size:12px;font-weight:700;color:#53736a;margin:0 0 5px}.value{font-size:15px;line-height:1.55;margin:0;overflow-wrap:anywhere}.location{margin-top:16px}.action{display:block;background:#2c6258;color:#fff;text-decoration:none;text-align:center;border-radius:12px;padding:14px;font-size:15px;font-weight:700}.action:focus-visible{outline:3px solid #f4a849;outline-offset:3px}.notice{line-height:1.6;color:#53736a;margin:18px 0 24px}
</style></head><body><main class="card"><p class="brand">YARDIT · VENDOR LOCATION</p>${content}</main></body></html>`;
}

export function renderVendorStopHtml(stop, origin, timeZone) {
  const { pin, vendor, checkIn } = stop;
  const name = clean(vendor.vendor_display_name) || clean(vendor.business_name) || clean(pin.pin_name) || 'This vendor';
  const pinName = clean(pin.pin_name);
  const address = clean(checkIn.checkin_display_address) || 'Location on map';
  const hours = hoursForStop(checkIn, timeZone);
  const logo = publicHttpUrl(pin.pin_logo_url) || publicHttpUrl(vendor.business_logo);
  const params = new URLSearchParams({ vendorPin: pin.id, vendorCheckIn: checkIn.id });
  const shareUrl = `${origin}/functions/shareVendorStop?${params}`;
  const mapUrl = `${origin}/?${params}`;
  const title = `${name} — Here now!`;
  const description = `${hours} · ${address}. View this stop on Yardit.`;
  const distinctPin = pinName && pinName.toLocaleLowerCase('en-US') !== name.toLocaleLowerCase('en-US');
  return htmlPage({ title, description, shareUrl, logo, imageAlt: `${name} logo`, content:
    `<div class="identity">${logo ? `<img class="logo" src="${escapeHtml(logo)}" alt="${escapeHtml(name)} logo">` : ''}<div><h1>${escapeHtml(name)}</h1><p class="badge">Here now</p></div></div>
${distinctPin ? `<p class="pin">${escapeHtml(pinName)}</p>` : ''}
<section class="details" aria-label="Current stop details"><p class="label">Hours for this stop</p><p class="value">${escapeHtml(hours)}</p><p class="label location">Current location</p><p class="value">${escapeHtml(address)}</p></section>
<a class="action" href="${escapeHtml(mapUrl)}">Open this stop on Yardit</a>` });
}

export function renderVendorStopNotice(origin, title, description, shareUrl = origin + '/') {
  return htmlPage({ title: `${title} | Yardit`, description, shareUrl, content:
    `<h1>${escapeHtml(title)}</h1><p class="notice">${escapeHtml(description)}</p><a class="action" href="${escapeHtml(origin)}/">Find current locations on Yardit</a>` });
}
