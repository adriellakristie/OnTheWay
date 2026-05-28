# 🍔 How to Add More Restaurant Data

## Current Implementation

Your app now supports **3 data sources** for restaurants:

1. ✅ **OpenStreetMap (Overpass API)** - FREE, no API key needed (ENABLED)
2. ⚪ **Foursquare** - FREE up to 99,999 requests/month (Optional - needs API key)
3. ✅ **Mapbox** - Already configured (ENABLED)

---

## Quick Setup: Enable Foursquare (Recommended)

Foursquare has excellent restaurant data globally. Here's how to add it:

### Step 1: Get a Free Foursquare API Key

1. Go to https://foursquare.com/developers/apps
2. Sign up for a free account
3. Click "Create a new app"
4. Fill in:
   - **App Name**: OnTheWay
   - **Web App URL**: http://localhost:3000 (or your domain)
5. Click "Create App"
6. Copy your **API Key** (it looks like: `fsq3xxxxxxxxxxxxx`)

### Step 2: Add API Key to Config

Open `js/config.js` and add your key:

```javascript
const CONFIG = {
    MAPBOX_TOKEN: 'pk.xxxxx...',
    FOURSQUARE_API_KEY: 'fsq3xxxxxxxxxxxxx', // ← Add your key here
    // ...rest of config
};
```

### Step 3: Done! 🎉

Your app will now fetch restaurants from:
- ✅ OpenStreetMap (community data)
- ✅ Foursquare (commercial POI data)
- ✅ Mapbox (geocoding data)

This typically **3-10x more restaurants** than Mapbox alone!

---

## How It Works

The app automatically:

1. Searches **all enabled sources** in parallel
2. Combines the results
3. **Removes duplicates** (restaurants within 50m of each other)
4. Shows restaurants sorted by detour time

### What You'll See in Console:

```
Fetching restaurants from multiple sources...
Found 127 total restaurants:
  - Foursquare: 48
  - OpenStreetMap: 63
  - Mapbox: 16
After removing duplicates: 89 restaurants
```

---

## Advanced Options

### Option 1: Adjust Search Radius

In `js/config.js`:

```javascript
SEARCH_RADIUS: 2000, // 2km (default)
// Try: 1000 for nearby only, 5000 for wider search
```

### Option 2: Disable Multi-Source Search

If you want ONLY Mapbox (faster but fewer results):

```javascript
USE_MULTIPLE_SOURCES: false,
```

### Option 3: Add Google Places API (Best Data, But Paid)

**Cost**: $17 per 1,000 requests

1. Get API key: https://console.cloud.google.com/
2. Enable "Places API"
3. Add to `js/restaurant-sources.js`:

```javascript
async function fetchGooglePlaces(lat, lon, token) {
    const url = `https://maps.googleapis.com/maps/api/place/nearbysearch/json?location=${lat},${lon}&radius=2000&type=restaurant&key=${token}`;
    // ... implementation
}
```

### Option 4: Add Yelp Fusion API

**Cost**: FREE up to 5,000 requests/day (US-focused)

1. Get API key: https://www.yelp.com/developers
2. Add similar implementation

---

## Comparison Table

| Source | Cost | Coverage | Data Quality | API Key? |
|--------|------|----------|--------------|----------|
| **OpenStreetMap** | FREE | Global | Good | ❌ No |
| **Foursquare** | FREE (99k/mo) | Global | Excellent | ✅ Yes |
| **Mapbox** | FREE (100k/mo) | Global | Good | ✅ Already have |
| Google Places | $17/1k req | Best | Excellent | ✅ Yes |
| Yelp | FREE (5k/day) | US-focused | Excellent | ✅ Yes |

---

## Troubleshooting

### "Still not finding enough restaurants"

1. **Check console** - See which sources are active
2. **Increase radius** - Change `SEARCH_RADIUS` to 5000 (5km)
3. **Add Foursquare** - Get free API key (recommended!)
4. **Check region** - Some areas have better data than others

### "Too many API requests"

1. Reduce `SEARCH_RADIUS`
2. Cache results (future feature)
3. Disable one source

### "Foursquare not working"

- Check API key is correct in `config.js`
- Check browser console for errors
- Verify key at: https://foursquare.com/developers/apps

---

## What's Next?

Future improvements you could add:

- [ ] **Cache results** to reduce API calls
- [ ] **Filter by cuisine type** (pizza, burger, etc.)
- [ ] **Show restaurant ratings** from Foursquare
- [ ] **Add photos** from APIs
- [ ] **Save favorite restaurants**
- [ ] **Search along entire route** (not just midpoint)

---

## Current Status

✅ **OpenStreetMap** - Active (no setup needed)
⚪ **Foursquare** - Ready (just add API key)
✅ **Mapbox** - Active (already configured)

**Recommendation**: Add Foursquare API key for 3-10x more restaurant results! It's free and takes 5 minutes.
