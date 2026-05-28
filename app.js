// Main application logic
let mapManager;
let uiManager;
let startAutocomplete;
let endAutocomplete;
let startCoords = null;
let endCoords = null;
let routeData = null;

// Get DOM elements
const startInput = document.getElementById('start');
const endInput = document.getElementById('end');
const findBtn = document.getElementById('findBtn');
const sidebar = document.getElementById('sidebar');
const routeInfo = document.getElementById('routeInfo');
const foodList = document.getElementById('foodList');

// Initialize on page load
document.addEventListener('DOMContentLoaded', () => {
    // Handle intro animation
    setTimeout(() => {
        document.body.classList.remove('intro-active');
        document.body.classList.add('intro-complete');
        
        // Remove intro screen after fade out
        setTimeout(() => {
            const introScreen = document.querySelector('.intro-screen');
            if (introScreen) {
                introScreen.remove();
            }
        }, 500);
    }, 5000); // 5 seconds total (2s arrow + 2s logo + 1s extra)
    
    // Initialize managers
    mapManager = new MapManager('map', CONFIG.MAPBOX_TOKEN, CONFIG);
    uiManager = new UIManager();
    
    // Initialize autocomplete for both inputs
    startAutocomplete = new AutocompleteManager(
        startInput,
        document.getElementById('startSuggestions'),
        CONFIG.MAPBOX_TOKEN
    );
    
    endAutocomplete = new AutocompleteManager(
        endInput,
        document.getElementById('endSuggestions'),
        CONFIG.MAPBOX_TOKEN
    );
    
    // Set up event listeners
    findBtn.addEventListener('click', handleFindFood);
    
    // Allow Enter key in inputs
    startInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') handleFindFood();
    });
    
    endInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') handleFindFood();
    });
});

// Main handler for finding food
async function handleFindFood() {
    const startAddress = startInput.value.trim();
    const endAddress = endInput.value.trim();
    
    // Validate inputs
    if (!startAddress || !endAddress) {
        uiManager.showError('Please enter both starting point and destination');
        return;
    }
    
    // Check for API token
    if (CONFIG.MAPBOX_TOKEN === 'YOUR_MAPBOX_ACCESS_TOKEN') {
        uiManager.showError('Please add your Mapbox access token in js/config.js');
        return;
    }
    
    // Disable button and clear previous results
    findBtn.disabled = true;
    uiManager.showLoading('Calculating route...');
    sidebar.classList.remove('visible');
    mapManager.clearMarkers();
    
    try {
        // Step 1: Geocode addresses
        startCoords = await geocodeAddress(startAddress, CONFIG.MAPBOX_TOKEN);
        endCoords = await geocodeAddress(endAddress, CONFIG.MAPBOX_TOKEN);
        
        // Step 2: Get route
        routeData = await getRoute(startCoords, endCoords, CONFIG.MAPBOX_TOKEN);
        
        // Step 3: Display route on map
        displayRouteOnMap();
        
        // Step 4: Find food along route
        uiManager.showLoading('Finding food options...');
        const foodOptions = await findFoodAlongRoute();
        
        // Step 5: Display results
        displayFoodOptions(foodOptions);
        
        uiManager.hideLoading();
        
    } catch (error) {
        console.error('Error:', error);
        uiManager.showError(error.message);
    } finally {
        findBtn.disabled = false;
    }
}

// Display route on map
function displayRouteOnMap() {
    // Draw route
    mapManager.displayRoute(routeData);
    
    // Add start marker
    mapManager.addMarker(startCoords.lon, startCoords.lat, {
        color: '#22c55e',
        popup: new mapboxgl.Popup().setHTML(`<strong>Start:</strong><br>${startCoords.name}`)
    });
    
    // Add end marker
    mapManager.addMarker(endCoords.lon, endCoords.lat, {
        color: '#ef4444',
        popup: new mapboxgl.Popup().setHTML(`<strong>End:</strong><br>${endCoords.name}`)
    });
    
    // Fit map to route
    const coordinates = routeData.geometry.coordinates;
    mapManager.fitBounds(coordinates, 100);
}

// Find food along route
async function findFoodAlongRoute() {
    // Get multiple points along the route (not just midpoint)
    const coordinates = routeData.geometry.coordinates;
    const searchPoints = [];
    
    // Sample points along the route (every 25% of the way)
    const segments = 4; // Start, 25%, 50%, 75%, end
    for (let i = 0; i <= segments; i++) {
        const index = Math.floor((coordinates.length - 1) * (i / segments));
        const [lon, lat] = coordinates[index];
        searchPoints.push({ lon, lat, index: i });
    }
    
    console.log(`🗺️  Searching for restaurants at ${searchPoints.length} points along the route...`);
    searchPoints.forEach((p, i) => {
        console.log(`   Point ${i + 1}: (${p.lat.toFixed(6)}, ${p.lon.toFixed(6)})`);
    });
    
    // Visualize search areas on map (optional but helpful for debugging)
    if (typeof mapManager.addSearchRadiusCircles === 'function') {
        mapManager.addSearchRadiusCircles(searchPoints, CONFIG.SEARCH_RADIUS);
    }
    
    let allRestaurants = [];
    
    // Use multiple sources if enabled
    if (CONFIG.USE_MULTIPLE_SOURCES) {
        // Search at each point along the route
        for (let i = 0; i < searchPoints.length; i++) {
            const point = searchPoints[i];
            console.log(`\n🔍 Searching at point ${i + 1}/${searchPoints.length}...`);
            
            const restaurants = await fetchRestaurantsFromMultipleSources(
                point.lat, 
                point.lon, 
                CONFIG.MAPBOX_TOKEN,
                CONFIG.SEARCH_RADIUS || 1000 // Smaller radius since we're checking multiple points
            );
            
            console.log(`   ✅ Found ${restaurants.length} restaurants at point ${i + 1}`);
            
            // Log first few restaurants from this point for debugging
            if (restaurants.length > 0) {
                console.log(`   Top 3 from this point:`);
                restaurants.slice(0, 3).forEach((r, idx) => {
                    console.log(`      ${idx + 1}. ${r.name} (${r.source}) - ${r.lat.toFixed(4)}, ${r.lon.toFixed(4)}`);
                });
            }
            
            allRestaurants = allRestaurants.concat(restaurants);
        }
        
        console.log(`\n📊 Total restaurants before deduplication: ${allRestaurants.length}`);
        
        // Remove duplicates from multiple search points
        allRestaurants = removeDuplicatesByProximity(allRestaurants, 50);
        
        console.log(`📊 After deduplication: ${allRestaurants.length} unique restaurants`);
        
    } else {
        // Fallback to Mapbox only at midpoint
        const midIndex = Math.floor(coordinates.length / 2);
        const [lon, lat] = coordinates[midIndex];
        
        const places = await searchPlaces(
            'restaurant',
            lon,
            lat,
            50, // Get more results
            CONFIG.MAPBOX_TOKEN
        );
        
        allRestaurants = places.map(place => ({
            name: place.text || place.place_name,
            address: place.place_name,
            lon: place.center[0],
            lat: place.center[1],
            source: 'mapbox'
        }));
    }
    
    console.log(`\n💰 Calculating detours for ${allRestaurants.length} restaurants...`);
    
    // Calculate detour for each restaurant
    const foodOptions = await Promise.all(
        allRestaurants.map(async (restaurant) => {
            const detourMinutes = await calculateDetour(restaurant.lon, restaurant.lat);
            
            return {
                name: restaurant.name,
                address: restaurant.address,
                lon: restaurant.lon,
                lat: restaurant.lat,
                detourMinutes,
                source: restaurant.source || 'unknown'
            };
        })
    );
    
    console.log(`✅ Calculated detours for ${foodOptions.length} restaurants`);
    
    // Filter out restaurants with huge detours (more than 30 minutes)
    const reasonableOptions = foodOptions.filter(option => option.detourMinutes < 30);
    
    console.log(`🎯 After filtering (max 30min detour): ${reasonableOptions.length} restaurants`);
    
    // Sort by detour cost
    reasonableOptions.sort((a, b) => a.detourMinutes - b.detourMinutes);
    
    // Return top results
    const topResults = reasonableOptions.slice(0, CONFIG.FOOD_DISPLAY_LIMIT);
    console.log(`📋 Showing top ${topResults.length} results\n`);
    
    // Log the final results for debugging
    if (topResults.length > 0) {
        console.log(`🏆 Top Results:`);
        topResults.forEach((r, idx) => {
            console.log(`   ${idx + 1}. ${r.name} (+${r.detourMinutes.toFixed(1)} min)`);
            console.log(`      📍 ${r.address || `${r.lat.toFixed(4)}, ${r.lon.toFixed(4)}`}`);
        });
    }
    
    return topResults;
}

// Calculate detour cost in minutes
async function calculateDetour(placeLon, placeLat) {
    try {
        const routeWithStop = await getRouteWithStop(
            startCoords,
            { lon: placeLon, lat: placeLat },
            endCoords,
            CONFIG.MAPBOX_TOKEN
        );
        
        if (!routeWithStop) {
            return 999; // Large number if route not found
        }
        
        const detourDuration = routeWithStop.duration;
        const originalDuration = routeData.duration;
        
        // Return difference in minutes
        return Math.max(0, Math.round((detourDuration - originalDuration) / 60));
    } catch (error) {
        console.error('Error calculating detour:', error);
        return 999;
    }
}

// Display food options in sidebar
function displayFoodOptions(options) {
    if (options.length === 0) {
        uiManager.showEmptyState(foodList, 'No food options found along this route');
        return;
    }
    
    // Update route info
    routeInfo.innerHTML = uiManager.displayRouteInfo(routeData);
    
    // Create food list HTML
    foodList.innerHTML = options.map((option, index) => 
        uiManager.createFoodItemHTML(option, index + 1)
    ).join('');
    
    // Add markers for food options
    options.forEach((option, index) => {
        const markerEl = mapManager.createNumberedMarker(index + 1);
        
        mapManager.addMarker(option.lon, option.lat, {
            element: markerEl,
            popup: new mapboxgl.Popup().setHTML(uiManager.createPopupContent(option))
        });
    });
    
    // Add click handlers to food items
    document.querySelectorAll('.food-item').forEach((item, index) => {
        item.addEventListener('click', () => {
            const option = options[index];
            mapManager.flyTo(option.lon, option.lat);
        });
    });
    
    // Show sidebar
    sidebar.classList.add('visible');
}
