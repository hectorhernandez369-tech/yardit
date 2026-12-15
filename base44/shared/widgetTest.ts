// The only storage used here is a private test collection. It is never a source
// for vendor searches, follower notifications, billing, or public map feeds.
const hour = 3600000;
const fail = (error, status = 400) => ({ status, body: { error } });
const ok = (values) => ({ status: 200, body: { ok: true, ...values } });
const present = ({ id, status, lat, lng, start, end, businessId, businessName }) => ({ id, status, lat, lng, start, end, businessId, businessName });
export const widgetAdmin = user => Boolean(user?.id && ["master", "super_master", "admin"].includes(user.role));

export async function widgetAction(user, body, records, bundle, now = Date.now(), business = null) {
  if (!widgetAdmin(user)) return fail("Sign in with a Yardit administrator account.", 403);
  const action = body?.action;
  if (action === "download") return ok({ apk: bundle.apk, digest: bundle.digest });
  if (!["start", "status", "pause", "resume", "end"].includes(action)) return fail("Unsupported action.");
  const owner = { tester: user.id };
  const list = async () => (await records.filter(owner, "-created_date", 20))
    .filter(stop => stop.tester === user.id);
  const rows = await list();
  const current = rows.find(stop => stop.end > now);
  // Never let a prior stop reappear after a newer stop has ended.
  await Promise.all(rows.filter(row => row !== current).map(row => records.delete(row.id)));
  if (action === "status") return ok({ stop: current ? present(current) : null });
  if (action === "start") {
    if (current) return fail("You already have a stop. Open My stop to manage it.", 409);
    const { lat, lng, hours, endAt } = body;
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180)
      return fail("Use your phone’s location first.");
    if (body.confirmed !== true) return fail("Confirm the map location.");
    if ((hours != null) === (endAt != null)) return fail("Choose hours or one closing time.");
    if (hours != null && ![1,2,3,4].includes(hours)) return fail("Choose one to four hours.");
    const end = hours != null ? now + hours * hour : endAt;
    if (!Number.isSafeInteger(end) || end <= now || end > now + 4 * hour)
      return fail("Choose a future closing time within four hours.");
    const saved = await records.create({ ...owner, ...(business ? {businessId:business.id,businessName:business.name} : {}), status: "live", lat, lng, start: now, end });
    // Converge on one record if the same phone submitted twice from different tabs.
    const candidates = (await list()).filter(row => row.end > now);
    const winner = candidates[0] || saved;
    if (winner.id !== saved.id) {
      await records.delete(saved.id).catch(() => {});
      return fail("Another check-in was saved. Review My stop.", 409);
    }
    return ok({ stop: present(saved) });
  }
  if (!current || current.id !== body.id) return fail("Your stop changed or expired. Check My stop.", 409);
  if (action === "end") {
    await records.delete(current.id);
    return ok({ stop: null });
  }
  const status = action === "pause" ? "paused" : "live";
  if (current.status === status) return ok({ stop: present(current) });
  await records.update(current.id, { status });
  return ok({ stop: present({ ...current, status }) });
}
