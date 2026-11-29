// Only the four curated Lindsay December events receive these visual treatments.
export const LINDSAY_DECEMBER_EVENTS = Object.freeze({
  'EVENT-LINDSAY-TREE-20261204': { icon: '/assets/lindsay-december/tree.svg', label: 'Tree Lighting & Parade', short: 'Dec 4 · 5:45 PM', theme: 'tree' },
  'EVENT-LINDSAY-TASTE-20261211': { icon: '/assets/lindsay-december/taste.svg', label: 'Taste of Downtown', short: 'Dec 11 · 6–8 PM', theme: 'taste' },
  'EVENT-LINDSAY-SANTA-20261211': { icon: '/assets/lindsay-december/santa.svg', label: 'Santa Night', short: 'Dec 11 · 6 PM', theme: 'santa' },
  'EVENT-LINDSAY-GRINCH-20261218': { icon: '/assets/lindsay-december/movie.svg', label: 'Grinch Movie Night', short: 'Dec 18 · 5:30–8:30 PM', theme: 'movie' },
});
export function getLindsayDecemberEvent(listing) {
  if (listing?.listingType !== 'event') return null;
  return LINDSAY_DECEMBER_EVENTS[listing?.listingNumber] || null;
}
