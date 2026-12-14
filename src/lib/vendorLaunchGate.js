// Reversible launch gate for public Vendor Account creation.
// Reads from the public AppSetting feed (getPublicAppSettings).
// Default state is CLOSED (vendor_public_signup_enabled = false / missing).

function findSetting(settings, key) {
  const list = Array.isArray(settings) ? settings : [];
  return list.find((item) => item && item.key === key);
}

export function isVendorPublicSignupEnabled(settings) {
  const setting = findSetting(settings, "vendor_public_signup_enabled");
  return String(setting?.value || "").toLowerCase() === "true";
}

export function isVendorLaunchBypassUser(user, settings) {
  if (!user?.id) return false;
  return ["admin", "master", "super_master"].includes(user.role) ||
    findSetting(settings, "vendor_beta_access")?.value === "true";
}

// Allow Vendor signup/access when ANY bypass condition is true.
export function canAccessVendorSignup({ user, settings, vendorAccounts, claimableAccounts } = {}) {
  if (vendorAccounts && vendorAccounts.length > 0) return true;
  if (claimableAccounts && claimableAccounts.length > 0) return true;
  if (isVendorLaunchBypassUser(user, settings)) return true;
  if (isVendorPublicSignupEnabled(settings)) return true;
  return false;
}