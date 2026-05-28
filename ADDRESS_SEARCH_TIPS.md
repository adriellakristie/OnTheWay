# Address Search Tips

## Why Some Addresses Don't Appear

OnTheWay uses **Mapbox geocoding**, which has different data coverage than Google Maps. Some specific buildings or POIs (Points of Interest) might not be in Mapbox's database, especially:

- Small local businesses
- New buildings
- Region-specific POIs in certain countries
- Shopping malls in some areas

## How to Find Your Location

If your specific address doesn't show up, try these alternatives:

### ✅ **Option 1: Use Street Address**
Instead of: `Pondok Indah Mall 1`
Try: `Jl. Metro Pondok Indah, Jakarta` or `Pondok Indah, Jakarta Selatan`

### ✅ **Option 2: Use Nearby Major Landmarks**
Search for:
- Main streets nearby
- Well-known intersections
- City districts or neighborhoods
- Major transportation hubs

### ✅ **Option 3: Add City/Region**
Always include the city name:
- `Mall Name, Jakarta, Indonesia`
- `Building Name, City, Country`

### ✅ **Option 4: Use Coordinates**
If you know the coordinates, you can:
1. Find them on Google Maps
2. Enter a nearby address that Mapbox recognizes
3. Manually adjust the route

## Examples

### ❌ Might Not Work:
- `Pondok Indah Mall 1`
- `Grand Indonesia`
- `Plaza Senayan`

### ✅ Better Alternatives:
- `Pondok Indah, Jakarta Selatan, Indonesia`
- `Jl. MH Thamrin, Jakarta, Indonesia`
- `Senayan, Jakarta, Indonesia`

## Why This Happens

Different mapping services have different data sources:
- **Google Maps**: Extensive POI database, especially for businesses
- **Mapbox**: Focuses on OpenStreetMap data + some commercial data
- **Coverage varies by region**: Major cities usually have better coverage

## Future Improvements

We're working on:
- [ ] Fallback to multiple geocoding services
- [ ] Manual coordinate entry
- [ ] Saving custom locations
- [ ] Better international POI support

## For Now

**Pro Tip**: Use general addresses or neighborhoods instead of specific building names for best results!
