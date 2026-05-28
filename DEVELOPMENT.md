# 🛠️ Development Guide

## Architecture Overview

OnTheWay is built with a modular architecture for easy maintenance and scalability.

### Module Breakdown

#### 1. **config.js** - Configuration Management
- Stores all API keys and app settings
- Single source of truth for configuration
- Easy to modify without touching business logic

#### 2. **mapbox-api.js** - API Layer
Functions:
- `geocodeAddress(address, token)` - Convert address to coordinates
- `getRoute(start, end, token)` - Get route between two points
- `getRouteWithStop(start, waypoint, end, token)` - Calculate detour route
- `searchPlaces(query, lon, lat, limit, token)` - Find places near location

#### 3. **map-manager.js** - Map Display Layer
Class: `MapManager`
- Manages Mapbox GL map instance
- Handles markers, routes, and map interactions
- Provides clean API for map operations

Key Methods:
- `addMarker(lon, lat, options)` - Add marker to map
- `displayRoute(route)` - Draw route on map
- `fitBounds(coordinates)` - Fit map to show all points
- `flyTo(lon, lat, zoom)` - Animate to location

#### 4. **ui-manager.js** - UI Layer
Class: `UIManager`
- Manages all UI elements (loading, errors, sidebar)
- Formats display data
- Keeps UI logic separate from business logic

Key Methods:
- `showError(message)` - Display error message
- `showLoading(message)` - Show loading indicator
- `createFoodItemHTML(option, index)` - Generate food item HTML
- `createPopupContent(option)` - Create marker popup

#### 5. **app.js** - Main Application Logic
- Orchestrates all modules
- Handles user interactions
- Manages application state
- Coordinates API calls and UI updates

## Data Flow

```
User Input (addresses)
    ↓
geocodeAddress() → Coordinates
    ↓
getRoute() → Route Data
    ↓
displayRouteOnMap() → Visual Route
    ↓
findFoodAlongRoute() → Food Options
    ↓
calculateDetour() → Detour Times
    ↓
displayFoodOptions() → UI Update
```

## Key Algorithms

### Detour Calculation
```javascript
detour_time = route_with_stop.duration - original_route.duration
```

### Food Ranking
Food options are sorted by detour time (ascending), so:
- Options with minimal detour appear first
- Users see most efficient stops at the top

## Adding New Features

### Example: Add cuisine filter

1. **Update config.js**
```javascript
CUISINE_TYPES: ['restaurant', 'cafe', 'pizza', 'burger']
```

2. **Update index.html**
Add dropdown for cuisine selection

3. **Update app.js**
Modify `findFoodAlongRoute()` to use selected cuisine

4. **Update ui-manager.js**
Add UI for cuisine filter

## Best Practices

1. **Error Handling**: All async functions should have try/catch
2. **API Limits**: Respect Mapbox API rate limits
3. **User Feedback**: Always show loading states
4. **Clean Code**: Keep functions small and focused
5. **Comments**: Document complex logic

## Performance Optimization

### Current Optimizations
- Search limited to 10 places, display 5 (configurable)
- Single API call per restaurant for detour calculation
- Marker reuse with custom elements

### Future Optimizations
- Batch detour calculations
- Cache geocoding results
- Debounce address input
- Service worker for offline support

## Testing Checklist

- [ ] Valid addresses geocode correctly
- [ ] Invalid addresses show error
- [ ] Route displays on map
- [ ] Food markers appear
- [ ] Detour times calculate correctly
- [ ] Sidebar shows results
- [ ] Clicking food item zooms to location
- [ ] Mobile responsive
- [ ] Works without API token (shows error)

## Common Development Tasks

### Change default map location
Edit `config.js`:
```javascript
DEFAULT_CENTER: [-74.0060, 40.7128], // New York
```

### Change number of results
Edit `config.js`:
```javascript
FOOD_DISPLAY_LIMIT: 10
```

### Add new search category
Modify `findFoodAlongRoute()` in `app.js`:
```javascript
const places = await searchPlaces('cafe', lon, lat, ...)
```

### Customize marker colors
Edit `map-manager.js` in `createNumberedMarker()`:
```javascript
background-color: ${color};
```

## Debugging Tips

1. Check browser console for errors
2. Verify API token in Network tab
3. Log API responses to see data structure
4. Use Mapbox Studio to verify coordinates
5. Test with known addresses first

## API Rate Limits (Free Tier)

- **Geocoding**: 100,000 requests/month
- **Directions**: 100,000 requests/month
- **Map Loads**: 200,000 loads/month

Monitor usage at: https://account.mapbox.com/

## Resources

- [Mapbox GL JS Docs](https://docs.mapbox.com/mapbox-gl-js/)
- [Mapbox Geocoding API](https://docs.mapbox.com/api/search/geocoding/)
- [Mapbox Directions API](https://docs.mapbox.com/api/navigation/directions/)
