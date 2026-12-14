import { test } from "node:test";
import assert from "node:assert/strict";
import { HOUR, nextClosingTime, readWidgetTime, quickOptions, previewPath } from "../vendorQuickCheckIn.js";

const now = Date.parse("2026-12-18T13:00:00-08:00");
const account = { id: "test", vendor_profile_public: true, vendor_tier: "free" };
const pin = { id: "truck", vendor_account_id: "test", is_active: true };
const data = { account, pins: [pin], checkIns: [] };
const params = query => new URLSearchParams(query);

test("Only the authorized pin and a bounded widget duration reach the location preview", () => {
  const [item] = quickOptions([data], now);
  for (const h of [1, 2, 3, 4]) {
    const url = previewPath(item, params("hours=" + h + "&pinId=x&lat=123&status=live"), now);
    assert.equal(url, "/VendorPinPreview?accountId=test&pinId=truck&widget=1&hours=" + h);
  }
  for (const bad of ["0", "-1", "4.1", "bad", "12"]) {
    assert.equal(readWidgetTime(params("hours=" + bad), now).hours, 2);
  }
});

test("A custom time must still be in the next four hours, including across midnight", () => {
  const end = now + 4 * HOUR;
  assert.equal(readWidgetTime(params("endAt=" + end), now).end, end);
  for (const bad of [end + 1, now, "bad"]) {
    assert.equal(readWidgetTime(params("endAt=" + bad), now).end, null);
  }
  const late = new Date(2026, 11, 18, 23, 30).getTime();
  assert.equal(nextClosingTime("00:30", late), late + HOUR);
  assert.equal(nextClosingTime("24:00", late), null);
});

test("Active and paused stops go to management, with ended stops counted for the day", () => {
  for (const status of ["live", "paused", "ended"]) {
    const stop = { vendor_pin_id: pin.id, vendor_account_id: account.id, status,
      checkin_start_time: new Date(now - HOUR).toISOString(), checkin_end_time: new Date(now + HOUR).toISOString() };
    const [item] = quickOptions([{ ...data, checkIns: [stop] }], now);
    assert.equal(previewPath(item, params("hours=2"), now), null);
    assert.equal(!!item.active, status !== "ended");
    assert.equal(!!item.problem, status === "ended");
  }
});

test("Weekdays, drafts and inactive or mismatched pins never request a location", () => {
  for (const item of [
    ...quickOptions([data], now + 72 * HOUR),
    ...quickOptions([{ ...data, account: { ...account, vendor_profile_public: false } }], now),
    ...quickOptions([{ ...data, pins: [{ ...pin, is_active: false }] }], now),
    ...quickOptions([{ ...data, pins: [{ ...pin, vendor_account_id: "other" }] }], now),
  ]) assert.equal(previewPath(item, params(""), now), null);
});
