// Configuration
const CONFIG = {
    MAPBOX_TOKEN: 'pk.eyJ1IjoiYWRyaWVsbGFrcmlzdGllIiwiYSI6ImNtcG9kODg1bzAyYTMyc29zMnFjbHAxdHgifQ.LPiITvZ7f1k_sOnEuBafAw', // Replace with your token
    FOURSQUARE_API_KEY: '', // Optional: Get free key at https://foursquare.com/developers/apps
    MAP_STYLE: 'mapbox://styles/mapbox/streets-v12',
    DEFAULT_CENTER: [-122.4194, 37.7749], // San Francisco
    DEFAULT_ZOOM: 12,
    FOOD_SEARCH_LIMIT: 10,
    FOOD_DISPLAY_LIMIT: 15, // Increased to show more results
    // Geocoding settings
    AUTOCOMPLETE_LIMIT: 10,
    AUTOCOMPLETE_TYPES: 'poi,address,place,locality,neighborhood,postcode',
    FUZZY_MATCH: true, // Allow fuzzy matching for better international support
    // Restaurant search settings
    USE_MULTIPLE_SOURCES: true, // Use multiple APIs for more restaurant data
    SEARCH_RADIUS: 1500 // Search radius in meters (1.5km) - increased for better coverage
};

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = CONFIG;
}
