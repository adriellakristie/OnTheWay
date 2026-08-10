// Restaurant data sources - Multiple APIs for comprehensive coverage
// Depends on: js/borough-utils.js (NYC_SERVICE_BBOX)

/**
 * Fetch restaurants from Foursquare API
 * Free tier: 99,999 requests/month
 */
async function fetchFoursquareRestaurants(lat, lon, radius = 2000) {
    // You'll need to get a free API key from: https://foursquare.com/developers/apps
    const FOURSQUARE_API_KEY = CONFIG.FOURSQUARE_API_KEY || '';
    
    if (!FOURSQUARE_API_KEY) {
        console.log('Foursquare API key not configured');
        return [];
    }
    
    try {
        const url = `https://api.foursquare.com/v3/places/search?ll=${lat},${lon}&radius=${radius}&categories=13000&limit=50`;
        
        const response = await fetch(url, {
            headers: {
                'Authorization': FOURSQUARE_API_KEY,
                'Accept': 'application/json'
            }
        });
        
        if (!response.ok) {
            throw new Error('Foursquare API request failed');
        }
        
        const data = await response.json();
        
        return data.results.map(place => ({
            name: place.name,
            lat: place.geocodes.main.latitude,
            lon: place.geocodes.main.longitude,
            address: place.location.formatted_address || place.location.address || '',
            source: 'foursquare',
            rating: place.rating,
            categories: place.categories.map(c => c.name)
        }));
    } catch (error) {
        console.error('Foursquare API error:', error);
        return [];
    }
}

/**
 * Fetch restaurants from Overpass API (OpenStreetMap)
 * Completely free, no API key needed
 */
async function fetchOverpassRestaurants(lat, lon, radius = 2000) {
    try {
        console.log(`🔍 Searching OpenStreetMap at (${lat.toFixed(4)}, ${lon.toFixed(4)}) within ${radius}m`);
        
        const query = `
            [out:json][timeout:25];
            (
                node["amenity"="restaurant"](around:${radius},${lat},${lon});
                way["amenity"="restaurant"](around:${radius},${lat},${lon});
                node["amenity"="fast_food"](around:${radius},${lat},${lon});
                way["amenity"="fast_food"](around:${radius},${lat},${lon});
                node["amenity"="cafe"](around:${radius},${lat},${lon});
                way["amenity"="cafe"](around:${radius},${lat},${lon});
                node["amenity"="bar"](around:${radius},${lat},${lon});
                way["amenity"="bar"](around:${radius},${lat},${lon});
                node["amenity"="pub"](around:${radius},${lat},${lon});
                way["amenity"="pub"](around:${radius},${lat},${lon});
                node["amenity"="food_court"](around:${radius},${lat},${lon});
                way["amenity"="food_court"](around:${radius},${lat},${lon});
            );
            out center;
        `;
        
        const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`;
        
        const response = await fetch(url);
        
        if (!response.ok) {
            console.warn('❌ Overpass API request failed:', response.status);
            return [];
        }
        
        const data = await response.json();
        
        console.log(`✅ Overpass raw results: ${data.elements.length} POIs`);
        
        const restaurants = data.elements.map((place, index) => {
            // Get coordinates - use center for ways, direct for nodes
            const placeLat = place.lat || (place.center && place.center.lat);
            const placeLon = place.lon || (place.center && place.center.lon);
            
            // Create a name - use the actual name or generate one from cuisine/amenity
            let name = place.tags && place.tags.name;
            if (!name) {
                const amenity = place.tags && place.tags.amenity;
                const cuisine = place.tags && place.tags.cuisine;
                if (cuisine) {
                    name = `${cuisine.charAt(0).toUpperCase() + cuisine.slice(1)} ${amenity || 'Restaurant'}`;
                } else {
                    name = `${amenity || 'Restaurant'} #${index + 1}`;
                }
            }
            
            return {
                name: name,
                lat: placeLat,
                lon: placeLon,
                address: formatOSMAddress(place.tags, placeLat, placeLon),
                source: 'openstreetmap',
                cuisine: place.tags && place.tags.cuisine,
                amenity: place.tags && place.tags.amenity
            };
        }).filter(r => r.lat && r.lon); // Only keep ones with valid coordinates
        
        console.log(`✅ Overpass processed: ${restaurants.length} valid restaurants`);
        return restaurants;
    } catch (error) {
        console.error('❌ Overpass API error:', error);
        return [];
    }
}

function formatOSMAddress(tags, lat, lon) {
    if (!tags) return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
    
    const parts = [
        tags['addr:housenumber'],
        tags['addr:street'],
        tags['addr:city'] || tags['addr:town'],
        tags['addr:state'],
        tags['addr:postcode']
    ].filter(Boolean);
    
    if (parts.length > 0) {
        return parts.join(', ');
    }
    
    return tags.name || `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}

/**
 * Fetch restaurants from Mapbox Search Box's category endpoint.
 * Previously used a text search for the literal word "restaurant" against
 * the legacy Geocoding API — that matched place NAMES (e.g. streets
 * literally called "Restaurant Row" in Massachusetts) instead of actually
 * finding restaurants, which is why results were showing up states away.
 * The category endpoint searches by POI category instead of name text,
 * and bbox properly constrains it to the NYC service area.
 * Billed per request (not per session) — 25,000 free requests/month.
 */
async function fetchMapboxRestaurants(lat, lon, token, radius = 2000) {
    try {
        const params = new URLSearchParams({
            proximity: `${lon},${lat}`,
            bbox: NYC_SERVICE_BBOX.join(','),
            limit: 25,
            access_token: token
        });

        const url = `https://api.mapbox.com/search/searchbox/v1/category/restaurant?${params}`;

        const response = await fetch(url);

        if (!response.ok) {
            throw new Error('Mapbox API request failed');
        }

        const data = await response.json();

        return (data.features || [])
            .map(place => ({
                name: place.properties.name,
                lat: place.geometry.coordinates[1],
                lon: place.geometry.coordinates[0],
                address: place.properties.full_address || place.properties.place_formatted || '',
                source: 'mapbox'
            }))
            // The category endpoint biases by proximity/bbox but doesn't take
            // a hard radius cutoff — filter client-side so results stay
            // genuinely comparable to the Foursquare/OSM sources.
            .filter(r => calculateDistance(lat, lon, r.lat, r.lon) <= radius);
    } catch (error) {
        console.error('Mapbox API error:', error);
        return [];
    }
}

/**
 * Combine results from multiple sources and remove duplicates
 */
async function fetchRestaurantsFromMultipleSources(lat, lon, token, radius = 2000) {
    console.log(`Fetching restaurants from multiple sources (radius: ${radius}m)...`);
    
    // Fetch from all sources in parallel
    const [foursquareResults, overpassResults, mapboxResults] = await Promise.all([
        fetchFoursquareRestaurants(lat, lon, radius),
        fetchOverpassRestaurants(lat, lon, radius),
        fetchMapboxRestaurants(lat, lon, token, radius)
    ]);
    
    // Combine all results
    const allRestaurants = [
        ...foursquareResults,
        ...overpassResults,
        ...mapboxResults
    ];
    
    console.log(`Found ${allRestaurants.length} total restaurants:`);
    console.log(`  - Foursquare: ${foursquareResults.length}`);
    console.log(`  - OpenStreetMap: ${overpassResults.length}`);
    console.log(`  - Mapbox: ${mapboxResults.length}`);
    
    // Remove duplicates based on proximity (within 50 meters)
    const uniqueRestaurants = removeDuplicatesByProximity(allRestaurants, 50);
    
    console.log(`After removing duplicates: ${uniqueRestaurants.length} restaurants`);
    
    return uniqueRestaurants;
}

/**
 * Remove duplicate restaurants based on geographic proximity
 */
function removeDuplicatesByProximity(restaurants, maxDistanceMeters = 50) {
    const unique = [];
    
    for (const restaurant of restaurants) {
        const isDuplicate = unique.some(existing => {
            const distance = calculateDistance(
                existing.lat, existing.lon,
                restaurant.lat, restaurant.lon
            );
            return distance < maxDistanceMeters;
        });
        
        if (!isDuplicate) {
            unique.push(restaurant);
        }
    }
    
    return unique;
}

/**
 * Calculate distance between two points in meters (Haversine formula)
 */
function calculateDistance(lat1, lon1, lat2, lon2) {
    const R = 6371e3; // Earth's radius in meters
    const φ1 = lat1 * Math.PI / 180;
    const φ2 = lat2 * Math.PI / 180;
    const Δφ = (lat2 - lat1) * Math.PI / 180;
    const Δλ = (lon2 - lon1) * Math.PI / 180;

    const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
              Math.cos(φ1) * Math.cos(φ2) *
              Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c; // Distance in meters
}