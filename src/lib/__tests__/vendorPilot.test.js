import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { Buffer } from "node:buffer";
import { canAccessVendorSignup } from "../vendorLaunchGate.js";
import { canVendorCheckInToday } from "../vendorTiers.js";
import { getVendorSetupProgress } from "../vendorSetup.js";

const owner = { id: "owner", email: "owner@example.test", role: "user" };
const guest = { id: "guest", email: "guest@example.test", role: "user" };
const friday = Date.parse("2026-12-18T21:00:00-08:00");
const HOUR = 3600000;
let handler;
globalThis.Deno = {
  serve: fn => { handler = fn; },
  env: { get: key => key === "IOS_CHECKOUT_RETURN_URL" ? "https://yardit.app/IosCheckoutPending" : "true" },
};
globalThis.fetch = () => { throw new Error("Offline tests only"); };
const functions = {};
for (const name of [
  "manageVendorPins", "getPublicAppSettings", "createPublicVendorAccount", "getPublicVendorAccounts",
  "getPublicMapData", "createVendorSubscriptionCheckout", "createVendorEventPromotionCheckout",
  "recordVendorPromoRedemption", "iosWebsiteCheckout", "submitVendorEventJoinRequest",
]) {
  handler = null;
  const result = await build({
    entryPoints: ["base44/functions/" + name + "/entry.ts"], bundle: true, write: false, format: "esm",
    plugins: [{ name: "offline", setup(builder) {
      builder.onResolve({ filter: /^npm:/ }, a => ({ path: a.path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
        contents: "export const createClientFromRequest = req => req.client; export default class NoExternalCalls {}",
      }));
    } }],
  });
  const module = await import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"));
  functions[name] = module.default || handler;
}

function matches(row, query) {
  return Object.entries(query).every(([key, rule]) => {
    if (key === "$or") return rule.some(sub => matches(row, sub));
    const value = row[key];
    if (!rule || typeof rule !== "object") return rule === value;
    if ("$exists" in rule) return Object.hasOwn(row, key) === rule.$exists;
    if ("$ne" in rule) return rule.$ne !== value;
    if ("$lte" in rule) return value <= rule.$lte;
    if ("$gt" in rule) return value > rule.$gt;
    if ("$in" in rule) return rule.$in.includes(value);
    throw new Error("Unknown query " + key);
  });
}

function fixture(t, time = friday) {
  t.mock.timers.enable({ apis: ["Date"], now: time });
  let id = 0;
  const rows = {};
  function table() {
    const items = [];
    return {
      list: async () => items,
      filter: async query => items.filter(item => matches(item, query)),
      create: async data => {
        const item = { ...data, id: (++id).toString(16).padStart(24, "0"), created_date: new Date().toISOString() };
        items.unshift(item);
        return item;
      },
      update: async (id, patch) => Object.assign(items.find(item => item.id === id), patch),
      updateMany: async (query, ops) => {
        const filtered = items.filter(item => matches(item, query));
        for (const item of filtered) {
          Object.assign(item, ops.$set);
          for (const key of Object.keys(ops.$unset || {})) delete item[key];
        }
        return { updated: filtered.length };
      },
    };
  }
  for (const name of ["VendorAccount", "VendorPin", "VendorPinCheckIn", "VendorAccountIdentityReservation",
    "VendorAuthorizedUser", "AppSetting", "AdminProfile", "VendorEvent", "EventVendorAttendee", "EventVendorRequest",
    "EventVendorInvite", "PaymentTransaction", "IosCheckoutHandoff", "VendorPromoRedemption"]) rows[name] = table();
  const call = async (name, body = {}, user = owner, headers = new Headers()) => {
    const client = { auth: { me: async () => user }, asServiceRole: { entities: rows } };
    const res = await functions[name]({ client, headers, json: async () => body });
    return { status: res.status, ...await res.json() };
  };
  const signup = user => call("createPublicVendorAccount", { organizerType: "vendor_event", businessForm: {
    business_name: "Sample Kitchen", business_category: "Food", business_city: "Lindsay", business_state: "CA",
    business_street_address: "private-street", business_zip_code: "00000", business_tax_id: "tax-private",
    phone: "private-phone", email: "private-email@example.test",
  } }, user);
  const invite = () => rows.AppSetting.create({ key: "vendor_beta_allowlist", value: "Owner@Example.Test, another@example.test" });
  return { rows, call, signup, invite };
}

async function ready(t, time) {
  const f = fixture(t, time);
  await f.invite();
  await f.signup(owner);
  const [account] = await f.rows.VendorAccount.list();
  const pins = (action, options = {}, user) => f.call("manageVendorPins", { action, accountId: account.id, ...options }, user);
  const create = () => pins("savePin", { values: { pin_name: "Kitchen", assigned_users: ["guest"], pin_icon_style: "truck_logo" } });
  const { pin } = await create();
  await f.rows.VendorAccount.update(account.id, { vendor_profile_public: true });
  const stop = (action, checkInId, hours = 4, patch = {}) => pins(action, {
    pinId: pin.id, checkInId, iconStyle: "truck_logo", values: {
      checkin_latitude: 36.2, checkin_longitude: -119.1, pin_animation: "pulse",
      checkin_end_time: new Date(Date.now() + hours * HOUR).toISOString(), ...patch,
    },
  });
  return { ...f, account, pins, create, pin, stop };
}

test("Invited users can start privately, without collecting a home address or tax ID", async t => {
  const f = fixture(t);
  assert.equal((await f.signup(guest)).status, 403);
  await f.invite();
  for (const user of [owner, guest, null]) {
    const { settings } = await f.call("getPublicAppSettings", {}, user);
    assert.doesNotMatch(JSON.stringify(settings), /@|allowlist/);
    assert.equal(canAccessVendorSignup({ user, settings }), user === owner);
  }
  assert.equal((await f.signup(guest)).status, 403);
  const { account } = await f.signup(owner);
  assert.equal(account.vendor_tier, "free");
  assert.equal(account.vendor_profile_public, false);
  assert.equal(account.public_contact_visibility, "hide");
  assert.doesNotMatch(JSON.stringify(account), /tax-private|private-street|00000"/);
  assert.equal((await f.signup(owner)).status, 409);
  assert.equal((await f.call("getPublicVendorAccounts", { accountId: account.id }, null)).account, null);
  assert.deepEqual(getVendorSetupProgress(account).remainingSteps.map(s => s.key), ["business_info", "first_pin"]);
});

test("One pin, no special icon, staff assignment, extra pins or scheduling on Free", async t => {
  const { pins, pin, create, account } = await ready(t);
  assert.deepEqual(pin.assigned_users, []);
  assert.equal(pin.pin_icon_style, "default");
  assert.equal((await create()).status, 409);
  assert.equal((await pins("schedule", { pinId: pin.id })).status, 403);
  assert.equal((await pins("list", {}, guest)).status, 403);
  assert.equal((await pins("list", {}, null)).status, 401);
  assert.equal((await pins("start", { pinId: "missing" })).status, 404);
  assert.equal(getVendorSetupProgress(account, [pin]).isComplete, true);
});

test("Pacific weekday checks run before a new stop is saved", async t => {
  const { stop, account } = await ready(t, Date.parse("2026-12-18T07:59:00Z"));
  assert.equal(canVendorCheckInToday(account, []).allowed, false);
  assert.equal((await stop("start")).status, 409);
  t.mock.timers.tick(60000);
  assert.equal(canVendorCheckInToday(account, []).allowed, true);
  assert.equal((await stop("start")).status, 200);
});

test("Pause and resume preserve the first start. Ending or deleting a pin cannot reset today’s allowance", async t => {
  const { stop, pins, pin, create, account } = await ready(t);
  assert.equal((await stop("start", null, 4.01)).status, 409);
  const { checkIn } = await stop("start");
  const id = checkIn.id;
  assert.equal(checkIn.pin_animation, "none");
  assert.equal((await stop("edit", id, 1, { checkin_latitude: 23 })).status, 400);
  assert.equal((await stop("paused", id)).status, 200);
  t.mock.timers.tick(HOUR);
  assert.equal((await stop("edit", id, 4)).status, 409);
  assert.equal((await stop("edit", id, 2)).checkIn.status, "paused");
  assert.equal((await stop("live", id)).checkIn.checkin_start_time, new Date(friday).toISOString());
  const remove = () => pins("savePin", { pinId: pin.id, values: { is_active: false } });
  assert.equal((await remove()).status, 409);
  assert.equal((await stop("ended", id)).status, 200);
  assert.equal((await stop("start")).status, 409);
  assert.equal((await remove()).status, 200);
  assert.equal((await create()).status, 200);
  assert.equal(canVendorCheckInToday(account, (await pins("list")).checkIns).allowed, false);
  t.mock.timers.tick(2 * HOUR);
  assert.equal(canVendorCheckInToday(account, (await pins("list")).checkIns).allowed, true);
});

test("Two rapid confirmations create just one stop", async t => {
  const { stop, pins } = await ready(t);
  const results = await Promise.all([stop("start"), stop("start")]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal((await pins("list")).checkIns.length, 1);
});

test("Map, profile and shared pin agree about privacy, pause and expiry", async t => {
  const { account, stop, call, pin } = await ready(t);
  const publicState = async expected => {
    const map = await call("getPublicMapData", { vendorsOnly: true }, null);
    const link = await call("getPublicMapData", { vendorPinId: pin.id }, null);
    const page = await call("getPublicVendorAccounts", { includeStops: true, accountId: account.id }, null);
    assert.equal(map.vendorCheckIns?.length, Number(expected));
    assert.equal(!!link.vendorPin, expected);
    assert.equal(page.checkIns?.length || 0, Number(expected));
    assert.doesNotMatch(JSON.stringify([map, link, page]), /owner@example|private-(phone|street|email)|owner_user_id|checked_in_by_email/);
    if (expected) assert.equal(page.account.location, "Lindsay, CA");
  };
  account.vendor_profile_public = false;
  assert.equal((await stop("start")).status, 403);
  account.vendor_profile_public = true;
  const { checkIn } = await stop("start");
  await publicState(true);
  for (const key of ["is_demo_vendor", "is_internal_admin_vendor"]) {
    account[key] = true;
    await publicState(false);
    account[key] = false;
  }
  account.vendor_profile_public = false;
  await publicState(false);
  account.vendor_profile_public = true;
  await stop("paused", checkIn.id);
  await publicState(false);
  await stop("live", checkIn.id);
  await publicState(true);
  t.mock.timers.tick(4 * HOUR);
  await publicState(false);
  assert.equal((await stop("live", checkIn.id)).status, 409);
});

test("No free vendor checkout, iOS handoff, promotion or promo redemption", async t => {
  const { account, call, rows } = await ready(t);
  const event = await rows.VendorEvent.create({ organizer_business_id: account.id, promotion_upgrade_required: true });
  const payload = { vendor_account_id: account.id, target_tier: "growth", return_url: "https://example.test/",
    additional_days: 1, vendor_event_id: event.id, promo_code_id: "sample", tier_selected: "growth" };
  for (const name of ["createVendorSubscriptionCheckout", "createVendorEventPromotionCheckout", "recordVendorPromoRedemption"]) {
    assert.equal((await call(name, payload)).status, 403, name);
  }
  assert.equal((await call("iosWebsiteCheckout", { action: "create", checkout_function: "createVendorSubscriptionCheckout", payload })).status, 403);
  account.vendor_tier = "starter";
  const dev = new Headers({ "X-Data-Env": "dev" });
  assert.equal((await call("createVendorSubscriptionCheckout", payload, owner, dev)).status, 403);
  for (const name of ["PaymentTransaction", "IosCheckoutHandoff", "VendorPromoRedemption"]) assert.deepEqual(await rows[name].list(), []);
});

test("Free, cancelled, draft, closed and ended event applications are refused", async t => {
  const { account, call, rows } = await ready(t);
  const event = await rows.VendorEvent.create({ open_to_vendors: true, status: "published", endDateTime: "2099-01-01T00:00:00Z" });
  const apply = () => call("submitVendorEventJoinRequest", { vendorAccountId: account.id, eventId: event.id });
  assert.equal((await apply()).status, 403);
  account.vendor_tier = "pro";
  for (const status of ["cancelled", "draft", "pending_payment"]) {
    event.status = status;
    assert.equal((await apply()).status, 400);
  }
  event.status = "active";
  event.open_to_vendors = false;
  assert.equal((await apply()).status, 400);
  event.open_to_vendors = true;
  event.endDateTime = "2020-01-01T00:00:00Z";
  assert.equal((await apply()).status, 400);
  assert.deepEqual(await rows.EventVendorRequest.list(), []);
});

test("The preview only reports test mode after the server confirms its data environment", async t => {
  const { call } = fixture(t);
  for (const value of ["dev", "prod", ""]) {
    const result = await call("getPublicAppSettings", {}, null, new Headers({ "X-Data-Env": value }));
    assert.equal(result.testData, value === "dev");
  }
});

test("A pre-created business can only be claimed by its matching signed-in owner, once", async t => {
  const { call, rows } = fixture(t);
  const invite = await rows.VendorAccount.create({ owner_email: owner.email, owner_user_id: owner.email, is_active: true });
  const claim = user => call("createPublicVendorAccount", { action: "claim", accountId: invite.id }, user);
  assert.equal((await claim(guest)).status, 403);
  assert.equal((await claim(owner)).status, 200);
  assert.equal(invite.owner_user_id, owner.id);
  assert.equal((await claim(owner)).status, 403);
});

test("Widget hours count from server confirmation even when the phone clock is ahead", async t => {
  const { stop } = await ready(t);
  const { checkIn } = await stop("start", null, 4.01, { durationHours: 4 });
  assert.equal(Date.parse(checkIn.checkin_end_time) - Date.parse(checkIn.checkin_start_time), 4 * HOUR);
});
