# Testing Guide for OnTheWay

## Quick Testing

### Main App
1. Start server: `npm start`
2. Open: http://localhost:3000
3. Check browser console for detailed logs

### Test Page
1. Open: http://localhost:3000/test-route.html
2. Click "Test NYC Route" to verify the reported issue
3. View detailed search results and coordinates

## Test Routes

### NYC Route (User Reported Issue)
- **Start**: 87 White Street, New York, NY
- **End**: 245 West 19th Street, New York, NY
- **Expected**: Restaurants in Manhattan, NOT Queens (70th Road)
- **Distance**: ~3.5 km
- **Duration**: ~15 minutes

### Other Test Routes

#### San Francisco (Short)
- **Start**: Ferry Building
- **End**: Golden Gate Park
- **Distance**: ~7 km

#### Los Angeles (Medium)
- **Start**: Santa Monica Pier
- **End**: Hollywood Walk of Fame
- **Distance**: ~25 km

#### Cross-City (Long)
- **Start**: Brooklyn Bridge, New York
- **End**: Times Square, New York
- **Distance**: ~8 km

## What to Look For

### In Browser Console

1. **Search Points**
   ```
   🗺️ Searching for restaurants at 5 points along the route...
   Point 1: (40.XXXXX, -73.XXXXX)
   Point 2: (40.XXXXX, -73.XXXXX)
   ...
   ```

2. **OpenStreetMap Results**
   ```
   🔍 Searching OpenStreetMap at (40.XXXX, -73.XXXX) within 1500m
   ✅ Overpass raw results: XX POIs
   ✅ Overpass processed: XX valid restaurants
   ```

3. **Deduplication**
   ```
   📊 Total restaurants before deduplication: XX
   📊 After deduplication: XX unique restaurants
   ```

4. **Final Results**
   ```
   🏆 Top Results:
   1. Restaurant Name (+X.X min)
      📍 123 Main St, City, State
   ```

### Common Issues

#### No Restaurants Found
- **Check**: Are search points on the actual route?
- **Check**: Is search radius too small? (default: 1500m)
- **Fix**: Increase `SEARCH_RADIUS` in `js/config.js`

#### Wrong Location (e.g., Queens instead of Manhattan)
- **Check**: Console logs for restaurant coordinates
- **Check**: Are coordinates near the route points?
- **Fix**: Verify OpenStreetMap has correct data in that area

#### Duplicate Restaurants
- **Check**: Deduplication threshold (default: 50m)
- **Fix**: Adjust threshold in `restaurant-sources.js`

#### Unnamed Restaurants
- **Status**: Now generates names from cuisine type
- **Example**: "Italian Restaurant", "Fast Food #1"

## Console Commands for Debugging

Open browser console and run:

```javascript
// Check current config
console.log(CONFIG);

// Test OpenStreetMap search at coordinates
fetchOverpassRestaurants(40.7176, -73.9975, 1500).then(r => console.log(r));

// Test route calculation
geocode('87 White Street, New York, NY').then(console.log);

// Check if multi-source is enabled
console.log('Multi-source enabled:', CONFIG.USE_MULTIPLE_SOURCES);
```

## Verification Checklist

- [ ] Routes display correctly on map
- [ ] Start/end markers appear
- [ ] Restaurant markers show along route (not far away)
- [ ] Detour times are reasonable (<30 min)
- [ ] Restaurant names display (not "undefined")
- [ ] Addresses show (or coordinates if no address)
- [ ] Console shows detailed search logs
- [ ] No JavaScript errors in console

## Performance Monitoring

Expected timing:
- Geocoding: <1 second per address
- Route calculation: <1 second
- Restaurant search: 1-3 seconds per point (5 points = 5-15 seconds)
- Detour calculation: 1-2 seconds per restaurant
- **Total**: ~30-60 seconds for full search

## Data Sources

Current configuration:
1. **OpenStreetMap** (Overpass API) - Primary, FREE ✅
2. **Foursquare** - Optional, needs API key
3. **Mapbox** - Limited POI data, used for geocoding ✅

## Next Steps If Issues Persist

1. Check OpenStreetMap data at: https://www.openstreetmap.org
2. Verify coordinates are on the route (not random)
3. Try increasing search radius to 2000m
4. Add Foursquare API key for better coverage
5. Check network tab for failed API requests
