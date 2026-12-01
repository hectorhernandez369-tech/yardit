export function normalizeMapSearch(value) {
  return String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/['’]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function rankName(query, name) {
  const value = normalizeMapSearch(name);
  if (!value) return Infinity;
  const nameWithoutArticle = value.replace(/^the /, "");
  const queryWithoutArticle = query.replace(/^the /, "");
  if (value === query || nameWithoutArticle === queryWithoutArticle) return 0;
  if (value.startsWith(query) || nameWithoutArticle.startsWith(queryWithoutArticle)) return 1;
  const words = value.split(" ");
  if (value.includes(query) || queryWithoutArticle.split(" ").every(term => words.some(word => word.startsWith(term)))) return 2;
  return Infinity;
}

export function nameMatchRank(query, ...names) {
  const needle = normalizeMapSearch(query);
  if (!needle) return Infinity;
  return Math.min(...names.map(name => rankName(needle, name)));
}

// Bound edit distance to one change for ordinary words or two for long words.
function closeWord(needle, word) {
  if (word.startsWith(needle)) return true;
  if (needle.length < 4) return false;
  const limit = needle.length >= 8 ? 2 : 1;
  if (Math.abs(needle.length - word.length) > limit) return false;
  let row = Array.from({length: word.length + 1}, (_, index) => index);
  for (let i = 1; i <= needle.length; i++) {
    const next = [i];
    for (let j = 1; j <= word.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + Number(needle[i - 1] !== word[j - 1]));
    }
    if (Math.min(...next) > limit) return false;
    row = next;
  }
  return row[word.length] <= limit;
}

function fuzzyMatch(query, value) {
  const terms = normalizeMapSearch(value).split(" ");
  return query.split(" ").every(term => terms.some(word => closeWord(term, word)));
}

const addressWords = {
  street: "st", avenue: "ave", boulevard: "blvd", road: "rd", drive: "dr", lane: "ln", court: "ct",
  north: "n", south: "s", east: "e", west: "w",
};

function normalizeAddress(value) {
  return normalizeMapSearch(value).split(" ").map(word => addressWords[word] || word).join(" ");
}

export function buildMapListingOptions({query, listings = [], events = [], holidayLights = [], cities = []}) {
  const needle = normalizeMapSearch(query);
  if (needle.length < 2) return [];
  const options = [];
  const seen = new Set();

  function addRecord(type, record, label, names, keywords, address, kind) {
    const key = type + ":" + record.id;
    if (!record.id || seen.has(key)) return;
    let rank = nameMatchRank(needle, ...names);
    if (!Number.isFinite(rank) && keywords.some(value => rankName(needle, value) < Infinity)) rank = 3;
    if (!Number.isFinite(rank) && names.some(value => value && fuzzyMatch(needle, value))) rank = 4;
    if (!Number.isFinite(rank) && rankName(normalizeAddress(needle), normalizeAddress(address)) < Infinity) rank = 5;
    if (!Number.isFinite(rank)) return;
    seen.add(key);
    options.push({
      key, id: record.id, type, label, detail: [kind, address].filter(Boolean).join(" · "), rank,
      ...(type === "listing" && {listingId: record.id}),
    });
  }

  for (const listing of listings) {
    const names = [listing.title, listing.display_title, listing.event_name, listing.listingNumber, listing.halloween_listing_number,
      listing.halloween_host_name, listing.halloween_contributor_name, listing.halloween_added_by_name];
    const keywords = [listing.description, listing.event_description, listing.category, listing.event_category, ...(listing.categories || [])];
    const street = listing.display_address || listing.addressText || listing.address_text || listing.street_address;
    const locality = [listing.city, listing.state, listing.zip || listing.zip_code].filter(Boolean).join(" ");
    const address = [street, locality && !normalizeMapSearch(street).includes(normalizeMapSearch(locality)) && locality].filter(Boolean).join(", ");
    addRecord("listing", listing, listing.display_title || listing.title || listing.event_name || "Listing", names, keywords, address, "Yardit listing");
  }
  for (const event of events) {
    addRecord("event", event, event.title || "Event", [event.title, event.organizer_business_name],
      [event.category, event.event_type, event.description], event.display_address, "Yardit event");
  }
  for (const light of holidayLights) {
    const address = light.address || [light.street_address, light.city, light.state, light.zip_code].filter(Boolean).join(", ");
    addRecord("holiday", light, light.display_title || light.title || "Holiday display",
      [light.display_title, light.title, light.christmas_host_name], [light.description, light.christmas_spot_type, ...(light.christmas_tags || [])],
      address, "Yardit holiday display");
  }
  for (const city of cities) {
    const key = "city:" + normalizeMapSearch(city);
    if (seen.has(key) || (rankName(needle, city) === Infinity && !fuzzyMatch(needle, city))) continue;
    seen.add(key);
    // A direct city search centers the map after matching names, before individual street addresses.
    const exactCity = normalizeMapSearch(city.split(",")[0]) === needle;
    options.push({key, id: city, type: "city", label: city, detail: "City", rank: exactCity ? 5 : 6});
  }
  return options.sort((a, b) => a.rank - b.rank || Number(b.type === "city") - Number(a.type === "city") || a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
}
