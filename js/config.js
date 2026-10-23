// Configuration
const CONFIG = {
    MAPBOX_TOKEN: 'pk.eyJ1IjoiYWRyaWVsbGFrcmlzdGllIiwiYSI6ImNtcG9kODg1bzAyYTMyc29zMnFjbHAxdHgifQ.LPiITvZ7f1k_sOnEuBafAw', // Replace with your token
    FOURSQUARE_API_KEY: '', // Optional: Get free key at https://foursquare.com/developers/apps
    MAP_STYLE: 'mapbox://styles/mapbox/light-v11',
    DEFAULT_CENTER: [-73.94, 40.70], // Centered roughly over all 5 boroughs
    DEFAULT_ZOOM: 10,
    FOOD_SEARCH_LIMIT: 10,
    FOOD_DISPLAY_LIMIT: 15, // Increased to show more results
    // Geocoding settings
    AUTOCOMPLETE_LIMIT: 10,
    AUTOCOMPLETE_TYPES: 'poi,address,place,locality,neighborhood,postcode',
    FUZZY_MATCH: true, // Allow fuzzy matching for better international support
    // Restaurant search settings
    // (search radius, how far off the route counts as "on the way", and max
    // detour are per travel mode — see TRAVEL_MODES in js/trip-options.js)
    // Each candidate costs one Directions request (and time). 15 results are
    // shown, so checking the best 20 by distance from the route is plenty.
    MAX_DETOUR_CANDIDATES: 20,
    MAX_CATEGORY_SEARCHES: 24 // Mapbox requests per search (points × cuisine categories)
};

// Note: CONFIG.MAPBOX_TOKEN geocoding/search area restriction now lives in
// js/borough-utils.js as NYC_SERVICE_BBOX, so it's defined once and shared
// by mapbox-api.js, autocomplete.js, and map-manager.js.

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = CONFIG;
}