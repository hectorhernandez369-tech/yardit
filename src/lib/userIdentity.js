import { getNameValidationError } from "./profileValidation.js";

export function splitLegacyFullName(fullName) {
  const normalized = String(fullName || "").trim().replace(/\s+/g, " ");
  if (!normalized) return { first_name: "", last_name: "" };

  const parts = normalized.split(" ");
  if (parts.length === 1) {
    return { first_name: parts[0], last_name: "" };
  }

  return {
    first_name: parts[0],
    last_name: parts.slice(1).join(" "),
  };
}

export function getUserDisplayName(user) {
  const first = String(user?.first_name || "").trim();
  const last = String(user?.last_name || "").trim();
  const full = [first, last].filter(Boolean).join(" ").trim();
  return full || "Yardit member";
}

export function getUserIdentityFields(user) {
  const first = String(user?.first_name || "").trim();
  const last = String(user?.last_name || "").trim();

  if (first || last) {
    return { first_name: first, last_name: last };
  }

  // An account label can be the login address, including an Apple relay.
  const accountName = String(user?.full_name || "").trim();
  return splitLegacyFullName(accountName.includes("@") ? "" : accountName);
}

// The two editable fields override the account label as a pair. Leave the
// provider's name alone unless the member actively changes their profile name.
export function profileNameEdit(user, form) {
  const saved = getUserIdentityFields(user);
  const first_name = String(form.first_name || "").trim();
  const last_name = String(form.last_name || "").trim();
  const firstChanged = first_name !== saved.first_name;
  const lastChanged = last_name !== saved.last_name;
  const error =
    (firstChanged && first_name && getNameValidationError(first_name, "First name")) ||
    (lastChanged && last_name && getNameValidationError(last_name, "Last name")) || "";
  return {
    error,
    fields: !error && (firstChanged || lastChanged) ? { first_name, last_name } : {},
  };
}
