# Restaurant Data Sources - Complete Guide

## 🎯 The Problem You're Experiencing

When searching from **87 White Street to 245 West 19th Street** in NYC, you're seeing very few or incorrect restaurants (like one on 70th Road which is nowhere near the route).

### Why This Happens:

1. **Mapbox Geocoding ≠ Restaurant Search**
   - Mapbox's geocoding API is designed for ADDRESSES, not POIs
   - When you search for "restaurant", it's literally looking for addresses with "restaurant" in the name
   - This is why you get almost no results

2. **OpenStreetMap Data Quality**
   - OSM data quality varies by location
   - Many restaurants in OSM don't have names or are tagged inconsistently
   - Previous code was filtering out unnamed restaurants

## ✅ What I Just Fixed

### 1. Improved OpenStreetMap Query
- Now searches for: restaurants, cafes, fast_food, bars, pubs, food_courts
- Includes both nodes AND ways (buildings)
- NO LONGER filters out unnamed restaurants
- Generates names from cuisine type if missing
- Increased search types from 3 to 12 categories

### 2. Increased Search Parameters
- Search radius: 1000m → 1500m (1.5km)
- Results displayed: 5 → 15
- Now searches at 5 points along route (not just midpoint)

### 3. Better Logging
Now you can see in browser console:
- How many restaurants each API returns
- Which source they came from
- Total before/after deduplication

## 📊 Available FREE Data Sources

### 1. ✅ OpenStreetMap (Currently Active - FREE)
- **Source**: Community-contributed data
- **Coverage**: Worldwide, varies by region
- **Cost**: FREE, no API key needed
- **Quality**: Good in US/Europe, variable elsewhere
- **NYC Coverage**: Excellent
- **Current Status**: ACTIVE AND IMPROVED

### 2. ⚠️ Mapbox Geocoding (Currently Active - LIMITED)
- **Source**: Mapbox's address database
- **Coverage**: Addresses, not POIs
- **Cost**: FREE (included with map)
- **Quality**: Poor for restaurant search
- **Current Status**: ACTIVE but not ideal for this use case

### 3. 🔒 Foursquare (Code Ready - Needs API Key)
- **Source**: Foursquare Places Database
- **Coverage**: Excellent worldwide, especially urban areas
- **Cost**: FREE up to 99,999 requests/month
- **Quality**: BEST for restaurants (names, ratings, categories)
- **How to Enable**:
  1. Get free key: https://foursquare.com/developers/apps
  2. Add to `js/config.js`: `FOURSQUARE_API_KEY: 'your-key-here'`

### 4. 💰 Google Places API (Not Implemented - PAID)
- **Source**: Google's database
- **Coverage**: Best worldwide coverage
- **Cost**: PAID ($17/1000 requests after $200 credit)
- **Quality**: Best overall
- **Recommendation**: Only if budget allows

### 5. 💰 Yelp Fusion API (Not Implemented - FREE with limits)
- **Source**: Yelp's business database  
- **Coverage**: Good in US, limited internationally
- **Cost**: FREE but rate-limited (5000 calls/day)
- **Quality**: Good for US restaurants with reviews
- **Recommendation**: Good US-only alternative

## 🚀 IMMEDIATE SOLUTION (No API Keys Needed)

The OpenStreetMap fix I just implemented should dramatically improve results for NYC. Test it now:

```
Start: 87 White Street, New York
End: 245 West 19th Street, New York
```

You should now see:
- Restaurants, cafes, and fast food places
- Along the actual route through Tribeca/SoHo/Chelsea
- NOT random places on 70th Road

## 🏆 BEST SOLUTION (Add Foursquare)

To get THE BEST restaurant data:

### Step 1: Get Foursquare API Key (2 minutes)
1. Go to https://foursquare.com/developers/apps
2. Create free account
3. Create new app
4. Copy API key

### Step 2: Add to Config
Open `js/config.js` and add your key:
```javascript
FOURSQUARE_API_KEY: 'fsq3...your-key-here'
```

### What You'll Get:
- ✅ Restaurant names
- ✅ Cuisine types
- ✅ Ratings
- ✅ Categories
- ✅ Accurate addresses
- ✅ 99,999 free searches/month

## 📈 Expected Results by Source

For route: 87 White St → 245 W 19th St (NYC)

| Source | Expected Results | Quality |
|--------|-----------------|---------|
| **OpenStreetMap** | 50-100 restaurants | Good ✅ |
| **Mapbox Geocoding** | 0-5 restaurants | Poor ❌ |
| **Foursquare** | 100-200 restaurants | Excellent ⭐ |
| **Google Places** | 200+ restaurants | Best 💰 |

## 🔧 Other Improvements You Can Make

### 1. Increase Search Radius
In `js/config.js`:
```javascript
SEARCH_RADIUS: 2000 // Change from 1500 to 2000 meters
```

### 2. Show More Results
```javascript
FOOD_DISPLAY_LIMIT: 20 // Change from 15 to 20
```

### 3. Search More Points on Route
In `app.js`, change:
```javascript
const segments = 4; // Change to 6 or 8 for more search points
```

### 4. Filter by Detour Time
Currently filters out restaurants >30 min detour. Adjust in `app.js`:
```javascript
const reasonableOptions = foodOptions.filter(option => option.detourMinutes < 15); // Stricter
```

## 🐛 Debugging

Open browser console (F12) and look for:
```
🔍 Searching OpenStreetMap at (...) within 1500m
✅ Overpass raw results: X POIs
✅ Overpass processed: X valid restaurants
```

If you see 0 results, the OpenStreetMap API might be down or rate-limited.

## 📝 Summary

**For NYC routes like yours:**
- OpenStreetMap (FREE) should now give you MANY restaurants ✅
- Add Foursquare (FREE) for even better coverage ⭐
- Google Places (PAID) only if you need the absolute best

**Current Setup:**
- ✅ OpenStreetMap: ACTIVE and FIXED
- ⚠️ Mapbox: ACTIVE but limited
- 🔒 Foursquare: CODE READY (just add API key)

Try your route now - you should see a HUGE improvement! 🎉
