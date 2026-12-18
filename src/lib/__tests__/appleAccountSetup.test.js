import assert from "node:assert/strict";
import test from "node:test";
import {
  agreementUpdate, getProfileCompletionPercent, getSetupStep, isAccountSetupComplete,
} from "../accountSetup.js";
import { getUserDisplayName, getUserIdentityFields, profileNameEdit } from "../userIdentity.js";

const signedIn = { id: "member", email: "member@privaterelay.appleid.com" };
const consent = agreementUpdate("2026-12-18T12:00:00Z");
const browser = { ...signedIn, ...consent };
const seller = {
  ...browser,
  street_address: "1 Sample St", city: "San Diego", state: "CA", zip_code: "92101",
  primary_address_verified: true, primary_latitude: 32.7, primary_longitude: -117.1,
  phone_number: "6195550100",
};

test("a first login only requires agreements; missing names never block browsing", () => {
  for (const account of [signedIn, { ...signedIn, email: "shared@example.org", full_name: "A B" }]) {
    assert.equal(getSetupStep(account, "Home"), "agreements");
    assert.equal(getSetupStep(account, "TermsOfService"), null);
    assert.equal(getSetupStep({ ...account, ...consent }, "Home"), null);
    assert.equal(getSetupStep({ ...account, ...consent }, "Profile"), null);
  }
  assert.equal(getSetupStep(null, "Home"), null);
  assert.equal(getSetupStep({ ...seller, terms_version: "expired" }, "Home"), "agreements");
  assert.equal(getSetupStep({ ...seller, privacy_accepted: false }, "CreateListing"), "agreements");
  assert.equal(getSetupStep({ ...seller, community_guidelines_accepted: false }, "Home"), "agreements");
  for (const key of ["email", "first_name", "last_name", "full_name", "phone", "street_address"]) {
    assert.equal(key in consent, false);
  }
});

test("posting still needs a phone and verified address, but no separate name", () => {
  for (const page of ["CreateListing", "CreateListingAI", "CreateHolidayLights", "JoinNeighborhoodSale", "join-neighborhood-sale"]) {
    assert.equal(getSetupStep(browser, page), "posting");
    assert.equal(getSetupStep({ ...seller, phone_number: "" }, page), "posting");
    assert.equal(getSetupStep({ ...seller, primary_latitude: null }, page, true), "posting");
    assert.equal(getSetupStep({ ...seller, primary_address_verified: false }, page), "posting");
    assert.equal(getSetupStep(seller, page), null);
  }
  assert.equal(isAccountSetupComplete(seller), true);
  assert.equal(getProfileCompletionPercent({ ...seller, profile_photo_url: "photo" }), 100);
});

test("a name from the provider is optional; unrelated edits never rewrite it", () => {
  for (const full_name of [null, "Prince", "A B", "Mary Anne Lee", signedIn.email]) {
    const member = { ...signedIn, full_name };
    const form = getUserIdentityFields(member);
    assert.deepEqual(profileNameEdit(member, { ...form, phone: "6195550100" }), { fields: {}, error: "" });
    assert.ok(!getUserDisplayName(member).includes("@"));
    assert.ok(!form.first_name.includes("@"));
  }
  assert.deepEqual(getUserIdentityFields({ full_name: "Mary Anne Lee" }), { first_name: "Mary", last_name: "Anne Lee" });
  assert.deepEqual(getUserIdentityFields({ full_name: "A B", first_name: "Chosen" }), { first_name: "Chosen", last_name: "" });
  assert.deepEqual(profileNameEdit(browser, { first_name: "River" }).fields, { first_name: "River", last_name: "" });
  assert.ok(profileNameEdit(browser, { first_name: "123" }).error);
});
