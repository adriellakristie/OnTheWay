# OnTheWay

A route-aware decision system that helps you find food options along your route, not just near you.

## 🎯 Features

- 📍 Enter start and destination addresses
- 🗺️ Visualize your route on an interactive map
- 🍔 Find restaurants along your route
- ⏱️ See the detour cost (in minutes) for each option
- 🎯 Make informed decisions about where to stop

## 📁 Project Structure

```
OnTheWay/
├── index.html              # Main HTML file
├── app.js                  # Main application logic
├── css/
│   └── styles.css         # All styles
├── js/
│   ├── config.js          # Configuration (API keys, settings)
│   ├── mapbox-api.js      # Mapbox API utilities
│   ├── map-manager.js     # Map display and interaction
│   └── ui-manager.js      # UI utilities
├── package.json           # Project metadata
├── .gitignore            # Git ignore file
└── README.md             # This file
```

## 🚀 Setup

### 1. Get a Mapbox Access Token
Get a free Mapbox access token at https://account.mapbox.com/access-tokens/

### 2. Configure the App
Open `js/config.js` and replace `YOUR_MAPBOX_ACCESS_TOKEN` with your actual token:

```javascript
const CONFIG = {
    MAPBOX_TOKEN: 'pk.your-actual-token-here',
    // ...other settings
};
```

### 3. Run the App

**Option A: Simple (Double-click)**
Just open `index.html` in your browser

**Option B: With a Local Server (Recommended)**
```bash
npm start
```

This will start a local server at http://localhost:8080

## 💡 How it works

1. **Enter** your starting point and destination
2. **Click** "Find Food" 
3. The app will:
   - 🔍 Geocode both addresses using Mapbox Geocoding API
   - 🛣️ Calculate the optimal route using Mapbox Directions API
   - 🍕 Find restaurants along the route
   - ⏱️ Calculate detour time for each option
   - 🗺️ Display everything on an interactive map

## 🛠️ Technologies

- **Mapbox GL JS** - Interactive maps and visualization
- **Mapbox Geocoding API** - Address → coordinates conversion
- **Mapbox Directions API** - Route calculation
- **Vanilla JavaScript** - No frameworks, just pure JS

## 🎨 Code Organization

- **config.js** - Centralized configuration
- **mapbox-api.js** - All Mapbox API calls
- **map-manager.js** - Map display logic (routes, markers, etc.)
- **ui-manager.js** - UI elements (sidebar, messages, etc.)
- **app.js** - Main application flow and event handlers

## 🔮 Future Enhancements

- [ ] Search along entire route (not just midpoint)
- [ ] Filter by cuisine type
- [ ] Show restaurant ratings and reviews
- [ ] Calculate fuel cost impact
- [ ] Multi-stop optimization
- [ ] Save favorite routes
- [ ] Share routes with friends

## 📝 License

MIT
