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
    USE_MULTIPLE_SOURCES: true, // Use multiple APIs for more restaurant data
    SEARCH_RADIUS: 1500, // Search radius in meters (1.5km) - increased for better coverage
    MAX_DETOUR_CANDIDATES: 45, // Each candidate costs one Directions request
    // Route-matching settings
    MAX_DISTANCE_FROM_ROUTE_KM: 0.5 // How far off the actual route a restaurant can be and still count as "on the way"
};

// Note: CONFIG.MAPBOX_TOKEN geocoding/search area restriction now lives in
// js/borough-utils.js as NYC_SERVICE_BBOX, so it's defined once and shared
// by mapbox-api.js, autocomplete.js, and map-manager.js.

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = CONFIG;
}