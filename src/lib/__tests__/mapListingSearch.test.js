import test from "node:test";
import assert from "node:assert/strict";
import { rankMapSearchOptions } from "../mapSearchOptions.js";
import { buildMapListingOptions, nameMatchRank } from "../mapListingSearch.js";

test("business name matching ignores accents, case and an initial article", () => {
  assert.equal(nameMatchRank("Jalapeno Grill", "The Jalapeño Grill"), 0);
  assert.equal(nameMatchRank("jalapeño gr", "The Jalapeno Grill"), 1);
  assert.equal(nameMatchRank("grill jala", "Jalapeño Grill"), 2);
  assert.equal(nameMatchRank("other", "The Jalapeño Grill"), Infinity);
  assert.equal(nameMatchRank(" ", "The Jalapeño Grill"), Infinity);
});

test("name, partial, keyword and misspelling matches precede street-only and city suggestions", () => {
  const listings = [
    {id: "address", title: "Estate Sale", addressText: "20 Jalapeño Grill Avenue"},
    {id: "keywords", title: "Market", description: "Hosted across from Jalapeño Grill"},
    {id: "fuzzy", title: "Jalapene Grill"},
    {id: "exact", title: "Jalapeño Grill"},
    {id: "prefix", title: "Jalapeño Grill Market"},
  ];
  const options = buildMapListingOptions({query: "jalapeno grill", listings, cities: ["Jalapeño Grill Village, CA"]});
  assert.deepEqual(options.map(item => item.rank), [0, 1, 3, 4, 5, 6]);
  assert.equal(options[0].listingId, "exact");
  assert.match(options.find(item => item.id === "address").detail, /20 Jalapeño Grill/);
  assert.equal(buildMapListingOptions({query: "20 Jalapeno Grill Ave", listings})[0].id, "address");
});

test("public people and organizers are discoverable through their listing or event", () => {
  const listings = [
    {id: "private", title: "Market", owner_name: "Jules", owner_email: "jules@example.com"},
    {id: "halloween", title: "Haunted House", halloween_contributor_name: "Jules"},
  ];
  const events = [{id: "1", title: "First Friday", organizer_business_name: "Jules"}];
  const holidayLights = [{id: "2", display_title: "Holiday Lane", christmas_host_name: "Jules"}];
  const options = buildMapListingOptions({query: "Jules", listings, events, holidayLights});
  assert.deepEqual(options.map(item => item.key).sort(), ["event:1", "holiday:2", "listing:halloween"]);
  assert.ok(options.every(item => item.rank === 0));
});

test("same-title listings remain distinct and repeated IDs appear only once", () => {
  const listings = [{id: "a", title: "Flea Market"}, {id: "b", title: "Flea Market"}, {id: "a", title: "Flea Market"}];
  assert.deepEqual(buildMapListingOptions({query: "flea", listings}).map(item => item.key), ["listing:a", "listing:b"]);
  assert.deepEqual(buildMapListingOptions({query: "?", listings}), []);
});

test("an exact city query keeps city navigation ahead of a street-only match", () => {
  const listings = [{ id: "sale", title: "Garage Sale", addressText: "123 Main St", city: "Lindsay" }];
  assert.deepEqual(buildMapListingOptions({ query: "Lindsay", listings, cities: ["Lindsay, CA"] }).map(item => item.type),
    ["city", "listing"]);
});

test("the registered business wins a name tie and stays above an address-only match", () => {
  const local = buildMapListingOptions({ query: "Jalapeno Grill", listings: [
    { id: "sale", title: "Garage Sale", addressText: "17 Jalapeño Grill Way" },
    { id: "event", title: "Jalapeño Grill" },
  ] });
  const profiles = [{id: "shop", business_name: "The Jalapeño Grill", business_category: "Restaurant"}];
  assert.deepEqual(rankMapSearchOptions("Jalapeno Grill", profiles, local, 0).map(option => option.key),
    ["vendor:shop", "listing:event", "listing:sale"]);
});
