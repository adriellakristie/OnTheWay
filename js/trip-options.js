// Trip options: travel modes, when-to-eat segments, and cuisine filters.
// Pure data + small helpers — no DOM. Loaded before mapbox-api.js.

/**
 * Travel modes. Car / Walk / Bike are Mapbox Directions profiles. Subway is
 * routed in the browser on MTA data (js/subway-router.js); its `profile` is
 * used for the walks to and from stations, where its food stops are.
 *  - routeBufferKm: how far off the path a place can be and still count as
 *    "on the way" (a walker won't go as far out of their way as a driver)
 *  - searchRadiusM: radius of each Mapbox search circle along the route
 */
const TRAVEL_MODES = {
    driving: { label: 'Car', profile: 'driving', routeBufferKm: 0.5, searchRadiusM: 1500, maxDetourMinutes: 10 },
    walking: { label: 'Walk', profile: 'walking', routeBufferKm: 0.25, searchRadiusM: 800, maxDetourMinutes: 10 },
    cycling: { label: 'Bike', profile: 'cycling', routeBufferKm: 0.35, searchRadiusM: 1000, maxDetourMinutes: 10 },
    subway: { label: 'Subway', profile: 'walking', transit: true, routeBufferKm: 0.3, searchRadiusM: 600, maxDetourMinutes: 10 }
};

/** On the subway, food is only near your first and last stations (no hopping off mid-route). */
const SUBWAY_SEGMENTS = ['beginning', 'end', 'anytime'];
const DEFAULT_TRAVEL_MODE = 'driving';

/**
 * When along the trip the user wants to eat, as a fraction of the route's
 * length (0 = start, 1 = destination).
 */
const TRIP_SEGMENTS = {
    beginning: { label: 'Beginning', range: [0, 1 / 3] },
    middle: { label: 'Middle', range: [1 / 3, 2 / 3] },
    end: { label: 'End', range: [2 / 3, 1] },
    anytime: { label: 'Anytime', range: [0, 1] }
};
const DEFAULT_TRIP_SEGMENT = 'anytime';

/**
 * Cuisine filters. Every `mapbox` id is a real Search Box category
 * (checked against /list/category); `osm` values match OpenStreetMap's
 * `cuisine` tag, and `osmAmenity` its `amenity` tag.
 * Not offered because no source has the data: halal, vegan, vegetarian,
 * "rice meals".
 */
const CUISINE_GROUPS = [
    { id: 'chinese', label: 'Chinese', mapbox: ['chinese_restaurant'], osm: ['chinese', 'cantonese', 'sichuan', 'dim_sum'] },
    { id: 'japanese', label: 'Japanese', mapbox: ['japanese_restaurant', 'sushi_restaurant'], osm: ['japanese', 'sushi'] },
    { id: 'korean', label: 'Korean', mapbox: ['korean_restaurant', 'korean_barbeque_restaurant'], osm: ['korean'] },
    { id: 'thai', label: 'Thai', mapbox: ['thai_restaurant'], osm: ['thai'] },
    { id: 'vietnamese', label: 'Vietnamese', mapbox: ['vietnamese_restaurant'], osm: ['vietnamese'] },
    { id: 'indian', label: 'Indian', mapbox: ['indian_restaurant'], osm: ['indian'] },
    { id: 'noodles', label: 'Noodles & ramen', mapbox: ['noodle_restaurant', 'ramen_restaurant'], osm: ['noodle', 'ramen', 'pho'] },
    { id: 'mexican', label: 'Mexican', mapbox: ['mexican_restaurant', 'taco_shop'], osm: ['mexican', 'tex-mex', 'tacos'] },
    { id: 'italian', label: 'Italian', mapbox: ['italian_restaurant'], osm: ['italian', 'pasta'] },
    { id: 'pizza', label: 'Pizza', mapbox: ['pizza_restaurant'], osm: ['pizza'] },
    { id: 'burgers', label: 'Burgers', mapbox: ['burger_restaurant'], osm: ['burger'] },
    { id: 'sandwiches', label: 'Sandwiches & delis', mapbox: ['sandwich_shop', 'deli', 'bagel_shop'], osm: ['sandwich', 'deli', 'bagel'] },
    { id: 'middle_eastern', label: 'Middle Eastern', mapbox: ['middle_eastern_restaurant', 'mediterranean_restaurant', 'greek_restaurant', 'turkish_restaurant'], osm: ['middle_eastern', 'mediterranean', 'greek', 'turkish', 'lebanese', 'falafel', 'kebab'] },
    { id: 'seafood', label: 'Seafood', mapbox: ['seafood_restaurant'], osm: ['seafood', 'fish'] },
    { id: 'breakfast', label: 'Breakfast & brunch', mapbox: ['breakfast_restaurant', 'brunch_restaurant', 'diner_restaurant'], osm: ['breakfast', 'brunch', 'diner'] },
    { id: 'fast_food', label: 'Fast food', mapbox: ['fast_food'], osm: [], osmAmenity: ['fast_food'] },
    { id: 'cafe', label: 'Coffee & cafés', mapbox: ['cafe', 'coffee_shop'], osm: ['coffee_shop'], osmAmenity: ['cafe'] },
    { id: 'dessert', label: 'Bakery & dessert', mapbox: ['bakery', 'dessert_shop', 'donut_shop', 'ice_cream'], osm: ['dessert', 'ice_cream', 'donut', 'cake'] },
    { id: 'bubble_tea', label: 'Bubble tea', mapbox: ['bubble_tea'], osm: ['bubble_tea'] }
];
const ANY_CUISINE_MAPBOX_CATEGORIES = ['restaurant'];
// When many cuisines are picked, searching each category separately costs
// too many requests and spreads search points thin. Broad categories
// (whose results still carry specific ids like "sushi_restaurant") are
// then searched instead, and filtered by cuisine afterwards.
const BROAD_MAPBOX_CATEGORIES = ['restaurant', 'fast_food', 'cafe', 'bakery'];
const MAX_SPECIFIC_CATEGORIES = 12;

function getCuisineGroups(ids) {
    return CUISINE_GROUPS.filter(g => ids.includes(g.id));
}

/** Mapbox category ids to search for the chosen cuisines ("any" = restaurants). */
function mapboxCategoriesFor(cuisineIds) {
    if (cuisineIds.length === 0) return ANY_CUISINE_MAPBOX_CATEGORIES;
    const specific = [...new Set(getCuisineGroups(cuisineIds).flatMap(g => g.mapbox))];
    return specific.length > MAX_SPECIFIC_CATEGORIES ? BROAD_MAPBOX_CATEGORIES : specific;
}

/** OSM cuisine tags can be "pizza;italian" — split them. */
function osmCuisineValues(cuisineTag) {
    return (cuisineTag || '').toLowerCase().split(';').map(c => c.trim()).filter(Boolean);
}

function groupMatchesPlace(group, place) {
    const categoryIds = place.categoryIds || [];
    const osmCuisines = osmCuisineValues(place.cuisine);
    return group.mapbox.some(id => categoryIds.includes(id)) ||
        group.osm.some(c => osmCuisines.includes(c)) ||
        (group.osmAmenity || []).includes(place.amenity);
}

/**
 * Which cuisine group a place belongs to, for the label on its card.
 * Prefers the cuisines the user filtered by, so a sushi-and-ramen place
 * found via "Noodles" says "Noodles & ramen", not "Japanese".
 * Returns null if unknown.
 */
function cuisineLabelFor(place, preferredCuisineIds = []) {
    const group = getCuisineGroups(preferredCuisineIds).find(g => groupMatchesPlace(g, place)) ||
        CUISINE_GROUPS.find(g => groupMatchesPlace(g, place));
    return group ? group.label : null;
}

/** True if a place matches any of the chosen cuisines (always true for "any"). */
function placeMatchesCuisines(place, cuisineIds) {
    if (cuisineIds.length === 0) return true;
    return getCuisineGroups(cuisineIds).some(g => groupMatchesPlace(g, place));
}

/** "45 min", "1 hr 20 min" */
function formatDuration(seconds) {
    const totalMinutes = Math.max(1, Math.round(seconds / 60));
    if (totalMinutes < 60) return `${totalMinutes} min`;
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return minutes ? `${hours} hr ${minutes} min` : `${hours} hr`;
}

/**
 * Time window for a segment, e.g. "first ~11 min". Approximate: segments
 * are split by distance, and speed varies along a route.
 */
function describeSegmentTime(segmentKey, routeDurationSeconds) {
    const [lo, hi] = TRIP_SEGMENTS[segmentKey].range;
    const from = Math.round((routeDurationSeconds * lo) / 60);
    const to = Math.round((routeDurationSeconds * hi) / 60);
    if (segmentKey === 'anytime') return 'whole trip';
    if (segmentKey === 'beginning') return `first ~${to} min`;
    if (segmentKey === 'end') return `last ~${to - from} min`;
    return `~${from}–${to} min in`;
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { TRAVEL_MODES, TRIP_SEGMENTS, CUISINE_GROUPS, mapboxCategoriesFor, placeMatchesCuisines, cuisineLabelFor, formatDuration, describeSegmentTime };
}
