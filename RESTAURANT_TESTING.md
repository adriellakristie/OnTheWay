# Restaurant Search Improvements - Testing Guide

## 🎯 What Was Fixed

### Issue
When searching "87 White St to 245 W 19th St" in New York, no restaurants were showing up.

### Root Causes Identified
1. **Searching only at midpoint** - Originally searched only at the middle of the route
2. **Limited data source** - Only using Mapbox geocoding (which is for addresses, not restaurant POI)
3. **Low display limit** - Only showing 5 results

### Solutions Implemented

#### ✅ 1. Multi-Point Search Along Route
**Before:** Searched only at the midpoint
```javascript
const midIndex = Math.floor(coordinates.length / 2);
const [lon, lat] = coordinates[midIndex];
```

**After:** Searches at 5 points along the route (0%, 25%, 50%, 75%, 100%)
```javascript
const segments = 4;
for (let i = 0; i <= segments; i++) {
    const index = Math.floor((coordinates.length - 1) * (i / segments));
    searchPoints.push({ lon, lat });
}
```

#### ✅ 2. Multiple Data Sources
Now pulls restaurant data from:
- **OpenStreetMap (Overpass API)** - Free, no API key needed
- **Mapbox** - Your existing token
- **Foursquare** - Optional, requires free API key

#### ✅ 3. Increased Display Limit
- Changed from 5 → 10 restaurants shown
- Still filters out restaurants requiring >30min detour

#### ✅ 4. Better Logging
Added console logs to debug:
- How many search points
- Restaurants found at each source
- After duplicate removal
- After detour filtering

---

## 🧪 Testing Your Route

### Test Case: 87 White St → 245 W 19th St, NYC

1. **Open the app** at http://localhost:3000
2. **Enter addresses:**
   - Start: `87 White St, New York`
   - End: `245 W 19th St, New York`
3. **Click "Find Food"**
4. **Open browser console** (F12 or Cmd+Option+I) to see logs

### Expected Console Output
```
Searching for restaurants at 5 points along the route...
Fetching restaurants from multiple sources (radius: 1000m)...
Found X total restaurants:
  - Foursquare: Y
  - OpenStreetMap: Z
  - Mapbox: W
After removing duplicates: X restaurants
Calculated detours for X restaurants
After filtering (max 30min detour): X restaurants
Showing top 10 results
```

---

## 📊 Current Configuration

### In `js/config.js`:
```javascript
FOOD_DISPLAY_LIMIT: 10        // Show 10 restaurants
USE_MULTIPLE_SOURCES: true    // Use all APIs
SEARCH_RADIUS: 2000           // Search within 2km of each point
```

### Search Points on Route:
- **Point 1:** Start of route (0%)
- **Point 2:** 25% along route
- **Point 3:** 50% along route (midpoint)
- **Point 4:** 75% along route
- **Point 5:** End of route (100%)

Each point searches within 1000m (1km) radius

---

## 🔧 Troubleshooting

### If Still No Restaurants Found

#### Option 1: Check Console Logs
Look for these messages:
- `Found 0 total restaurants` → APIs returning no data
- `After filtering: 0 restaurants` → All require too much detour

#### Option 2: Increase Search Radius
Edit `js/config.js`:
```javascript
SEARCH_RADIUS: 3000  // Increase from 2000 to 3000 meters
```

#### Option 3: Increase Max Detour Time
Edit `app.js` line ~207:
```javascript
const reasonableOptions = foodOptions.filter(option => option.detourMinutes < 60); // Increase from 30 to 60
```

#### Option 4: Add Foursquare API Key
1. Get free key: https://foursquare.com/developers/apps
2. Add to `js/config.js`:
```javascript
FOURSQUARE_API_KEY: 'YOUR_KEY_HERE',
```

---

## 🌍 Data Source Comparison

| Source | Free? | NYC Coverage | API Key? | Limit |
|--------|-------|--------------|----------|-------|
| **OpenStreetMap** | ✅ Yes | Good | ❌ No | None |
| **Mapbox** | ✅ Yes (free tier) | Fair | ✅ Required | 100k/month |
| **Foursquare** | ✅ Yes (free tier) | Excellent | ✅ Optional | 99k/month |

---

## 💡 Why NYC Route Should Work Now

**87 White St → 245 W 19th St** passes through:
- **Soho** (87 White St area)
- **Tribeca**
- **Hudson Yards/Chelsea** (245 W 19th St area)

These are densely populated areas with:
- Hundreds of restaurants
- Good OpenStreetMap coverage
- Excellent Foursquare data

**Expected:** Should find 20-50+ restaurants, showing top 10 with lowest detours

---

## 📈 Performance Notes

### Search Time
- **Without Foursquare:** ~2-5 seconds
- **With Foursquare:** ~3-7 seconds
- Searches 5 points in parallel for speed

### Accuracy
- Deduplicates restaurants within 50m
- Only shows restaurants requiring <30min detour
- Sorted by detour time (lowest first)

---

## ✅ Testing Checklist

- [ ] Route displays on map
- [ ] Console shows "Searching for restaurants at 5 points"
- [ ] Console shows total restaurants found
- [ ] Sidebar shows food options
- [ ] Food markers appear on map
- [ ] Clicking food item zooms to location
- [ ] Detour times shown for each option

---

## 🚀 Next Steps If Issues Persist

1. **Check browser console** for errors
2. **Verify APIs are responding** (check Network tab)
3. **Try different route** (e.g., longer route with more restaurants)
4. **Increase search radius** in config
5. **Add Foursquare API key** for best results

---

**Last Updated:** 2026-05-29
