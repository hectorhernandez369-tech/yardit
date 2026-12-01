import { getVendorDisplayName } from "./vendorAccountIdentity.js";
import { nameMatchRank, normalizeMapSearch } from "./mapListingSearch.js";

function accountNameRank(query, account) {
  const names = [getVendorDisplayName(account), account.business_name];
  const compact = (value) => normalizeMapSearch(value).replace(/^the /, "").replaceAll(" ", "");
  return Math.min(nameMatchRank(query, ...names), nameMatchRank(compact(query), ...names.map(compact)));
}

export function currentSearchCheckIn(checkIn, now) {
  return checkIn?.id && checkIn.vendor_pin_id && Date.parse(checkIn.checkin_end_time) > now ? checkIn : null;
}

export function rankMapSearchOptions(query, accounts, mapResults, now) {
  const profiles = accounts.map((account) => {
    const label = getVendorDisplayName(account);
    const isOrganizer = /organizer|league|team/.test(account.organization_type || "");
    const rank = accountNameRank(query, account);
    const liveCheckIn = currentSearchCheckIn(account.live_checkin, now);
    const detail = [
      isOrganizer ? "Yardit organizer" : "Yardit business",
      account.business_category,
      liveCheckIn || Date.parse(account.live_until) > now ? "Checked in now" : "",
    ].filter(Boolean).join(" · ");
    return {
      key: "vendor:" + account.id, id: account.id, type: "vendor", label, detail, liveCheckIn,
      logoUrl: account.business_logo || "",
      nameMatch: account.name_match === true || Number.isFinite(rank), rank: Math.min(rank, 3),
    };
  });
  return [...profiles, ...mapResults].sort((a, b) =>
    Number(!!b.nameMatch) - Number(!!a.nameMatch) || a.rank - b.rank ||
    Number(!!b.liveCheckIn) - Number(!!a.liveCheckIn));
}
