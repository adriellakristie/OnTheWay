# 🎯 Quick Deploy to Vercel - 2 Minutes

## Easiest Method: Import from GitHub

### Step 1: Go to Vercel
👉 Visit: **https://vercel.com/new**

### Step 2: Sign In
- Click **"Continue with GitHub"**
- Authorize Vercel to access your repos

### Step 3: Import Your Repository
- Find **"adriellakristie/OnTheWay"** in the list
- Click **"Import"**

### Step 4: Configure (Auto-detected!)
Vercel will automatically detect everything:
```
✅ Project Name: ontheway
✅ Framework: Other (Static Site)
✅ Root Directory: ./
✅ Build Command: (none needed)
✅ Output Directory: (none needed)
```

Click **"Deploy"** → Done! 🎉

### Step 5: Get Your Live URL
After ~30 seconds, you'll get:
```
🌐 https://ontheway-[random].vercel.app
```

Click the URL to test your live app!

---

## 🔒 IMPORTANT: Secure Your Mapbox Token

After deployment:

1. Go to: https://account.mapbox.com/access-tokens/
2. Click your token
3. Under **"URL restrictions"**, add:
   ```
   https://*.vercel.app/*
   http://localhost:3000/*
   ```
4. Click **"Update token"**

This prevents others from using your token on their sites.

---

## ✅ Test Your Live Site

Visit these URLs (replace with your actual URL):
- **Main app**: `https://ontheway-xyz.vercel.app`
- **NYC test**: `https://ontheway-xyz.vercel.app/test-route.html`
- **Global test**: `https://ontheway-xyz.vercel.app/test-global.html`

---

## 🎨 Optional: Custom Domain

Want `ontheway.com` instead of `ontheway-xyz.vercel.app`?

1. In Vercel dashboard, go to **Settings** → **Domains**
2. Add your domain
3. Update your DNS (Vercel shows you how)
4. Free SSL included!

---

## 🔄 Future Updates

Every time you push to GitHub, Vercel auto-deploys! No manual steps needed.

```bash
# Make changes locally
git add -A
git commit -m "Updated restaurant search"
git push

# ✅ Vercel automatically deploys your changes!
```

---

## 📊 What You Get (Free Tier)

- ✅ Unlimited bandwidth
- ✅ Global CDN (fast worldwide)
- ✅ Automatic HTTPS
- ✅ Auto-deployments from Git
- ✅ Preview URLs for branches
- ✅ 100 GB/month bandwidth

Perfect for your app! 🚀

---

## Need Help?

See `DEPLOYMENT.md` for:
- CLI deployment method
- Troubleshooting guide
- Environment variables setup
- Performance optimization

---

**Ready?** Go to https://vercel.com/new and click Import! 
Your app will be live in 2 minutes! 🎉
