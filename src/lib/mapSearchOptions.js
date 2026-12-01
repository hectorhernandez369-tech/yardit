import { getVendorDisplayName } from "./vendorAccountIdentity.js";
import { nameMatchRank } from "./mapListingSearch.js";

export function rankMapSearchOptions(query, accounts, mapResults, now) {
  const profiles = accounts.map((account) => {
    const label = getVendorDisplayName(account);
    const isOrganizer = /organizer|league|team/.test(account.organization_type || "");
    const detail = [
      isOrganizer ? "Yardit organizer" : "Yardit business",
      account.business_category,
      Date.parse(account.live_until) > now ? "Checked in now" : "",
    ].filter(Boolean).join(" · ");
    return {
      key: "vendor:" + account.id, id: account.id, type: "vendor", label, detail,
      rank: Math.min(nameMatchRank(query, label, account.business_name), 3),
    };
  });
  // Stable sorting keeps a business profile ahead of equally matching listings.
  return [...profiles, ...mapResults].sort((a, b) => a.rank - b.rank);
}
