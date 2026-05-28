# 🚀 Deploy OnTheWay to Vercel

## Quick Deploy (Recommended)

### Option 1: Deploy via Vercel Website

1. **Go to**: https://vercel.com
2. **Sign in** with GitHub
3. **Click "Add New Project"**
4. **Import** `adriellakristie/OnTheWay` repository
5. **Configure** (usually auto-detected):
   - Framework Preset: **Other**
   - Root Directory: `./`
   - Build Command: *(leave empty)*
   - Output Directory: *(leave empty)*
6. **Click "Deploy"**

✅ **Done!** Your app will be live at: `https://ontheway-[random].vercel.app`

---

### Option 2: Deploy via CLI

```bash
# Install Vercel CLI
npm install -g vercel

# Login to Vercel
vercel login

# Deploy from project directory
cd "/Users/adriellakristie/Documents/creative coding/OnTheWay"
vercel

# Follow the prompts:
# - Set up and deploy? Yes
# - Which scope? (select your account)
# - Link to existing project? No
# - What's your project's name? ontheway
# - In which directory is your code located? ./
# - Want to override settings? No

# For production deployment:
vercel --prod
```

---

## ⚙️ Configuration

### Environment Variables (Optional)

If you want to add a Foursquare API key later:

1. Go to your project on Vercel dashboard
2. Click **Settings** → **Environment Variables**
3. Add:
   - **Name**: `FOURSQUARE_API_KEY`
   - **Value**: Your API key

Then update `js/config.js` to read from environment if available.

---

## ✅ What Gets Deployed

Your static site includes:
- ✅ Main app (`index.html`)
- ✅ All JavaScript modules
- ✅ CSS files
- ✅ Images (arrow.png, OnTheWay.png)
- ✅ Test pages (test-route.html, test-global.html)
- ✅ Documentation files

---

## 🔒 Security Note

**Your Mapbox token is exposed in the frontend code.** This is normal for frontend apps, but:

### Protect Your Token:
1. Go to https://account.mapbox.com/access-tokens/
2. Click on your token
3. Add **URL Restrictions**:
   - Add your Vercel domain: `https://ontheway-*.vercel.app`
   - Add localhost for testing: `http://localhost:3000`
4. This prevents others from using your token on their sites

---

## 📱 Custom Domain (Optional)

After deployment, you can add a custom domain:

1. Go to **Project Settings** → **Domains**
2. Add your domain (e.g., `ontheway.com`)
3. Follow DNS configuration instructions
4. Vercel provides free SSL certificate

---

## 🔄 Automatic Deployments

Once connected, Vercel will automatically deploy:
- ✅ Every push to `main` branch → Production
- ✅ Every push to other branches → Preview deployments
- ✅ Every pull request → Preview URL

---

## 🧪 Test Your Deployment

After deployment, test these URLs:

1. **Main App**: `https://your-app.vercel.app`
2. **NYC Test**: `https://your-app.vercel.app/test-route.html`
3. **Global Test**: `https://your-app.vercel.app/test-global.html`

---

## 📊 Expected Performance

Vercel's free tier includes:
- ✅ Unlimited bandwidth
- ✅ Global CDN
- ✅ Automatic HTTPS
- ✅ Fast page loads (~100ms)
- ✅ 100 GB/month bandwidth

Perfect for your app since:
- Static files (HTML/CSS/JS)
- API calls go directly to Mapbox/OpenStreetMap
- No server-side rendering needed

---

## 🐛 Troubleshooting

### Build Fails
- Check that all files are committed to Git
- Verify `vercel.json` is in root directory

### App Doesn't Load
- Check browser console for errors
- Verify Mapbox token is valid
- Add Vercel URL to Mapbox token restrictions

### Routes Don't Work
- The `vercel.json` handles routing
- Make sure it's committed to Git

---

## 📝 After Deployment Checklist

- [ ] Site loads at Vercel URL
- [ ] Intro animation plays
- [ ] Can enter addresses
- [ ] Route displays on map
- [ ] Restaurants appear
- [ ] Test pages work
- [ ] Add URL restriction to Mapbox token
- [ ] (Optional) Add custom domain
- [ ] Share your app! 🎉

---

## 🎯 Next Steps

1. **Deploy now** using Option 1 or 2 above
2. **Test** the live site
3. **Secure** your Mapbox token with URL restrictions
4. **Share** the link!

Your app will be live in under 2 minutes! 🚀
