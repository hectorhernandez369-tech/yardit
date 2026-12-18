import { getPhoneValidationError } from "./profileValidation.js";

export const TERMS_VERSION = "2026-06-03";
export const PRIVACY_VERSION = "2026-06-03";
export const COMMUNITY_GUIDELINES_VERSION = "2026-06-28";

export function hasConfirmedAddress(user) {
  if (!user) return false;

  const flagSet = user.primary_address_verified === true || user.address_confirmation_status === "confirmed";
  const street = String(user.street_address || "").trim();
  const city = String(user.city || "").trim();
  const state = String(user.state || "").trim();
  const zip = String(user.zip_code || "").trim();
  const lat = user.primary_latitude ?? user.address_lat;
  const lng = user.primary_longitude ?? user.address_lng;

  return Boolean(flagSet && street && city && state && zip && typeof lat === "number" && typeof lng === "number");
}

export function hasCurrentAgreements(user) {
  return Boolean(
    user &&
    user.terms_accepted === true &&
    user.terms_version === TERMS_VERSION &&
    user.privacy_accepted === true &&
    user.privacy_version === PRIVACY_VERSION &&
    user.community_guidelines_accepted === true &&
    user.community_guidelines_version === COMMUNITY_GUIDELINES_VERSION
  );
}

export function hasPostingPhone(user) {
  return !getPhoneValidationError(user?.phone || user?.phone_number);
}

export function isAccountSetupComplete(user) {
  return hasCurrentAgreements(user) && hasPostingPhone(user) && hasConfirmedAddress(user);
}

const postingPages = new Set([
  "CreateListing", "CreateListingAI", "CreateHolidayLights",
  "JoinNeighborhoodSale", "join-neighborhood-sale",
]);
const agreementPages = new Set(["PrivacyPolicy", "TermsOfService", "CommunityGuidelines"]);

// Base44 owns the sign-in identity. No provider, name or email test belongs here:
// Apple can send a relay address and may omit the name on later logins.
export function getSetupStep(user, page, fastOnboarding = false) {
  if (!user?.id || agreementPages.has(page)) return null;
  const posting = postingPages.has(page);
  if (fastOnboarding && !posting) return null;
  if (!hasCurrentAgreements(user)) return "agreements";
  return posting && !isAccountSetupComplete(user) ? "posting" : null;
}

export function agreementUpdate(now) {
  return {
    terms_accepted: true,
    terms_accepted_at: now,
    terms_version: TERMS_VERSION,
    privacy_accepted: true,
    privacy_accepted_at: now,
    privacy_version: PRIVACY_VERSION,
    community_guidelines_accepted: true,
    community_guidelines_accepted_at: now,
    community_guidelines_version: COMMUNITY_GUIDELINES_VERSION,
  };
}

export function getProfileCompletionPercent(user) {
  if (!user) return 0;

  const items = [
    hasCurrentAgreements(user),
    hasPostingPhone(user),
    hasConfirmedAddress(user),
    Boolean(user.profile_photo_url),
  ];

  const completed = items.filter(Boolean).length;
  return Math.round((completed / items.length) * 100);
}
