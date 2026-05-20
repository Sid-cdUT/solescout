# SoleScout 👟

AI-powered shoe price finder. Searches Amazon, Zappos, New Balance, Foot Locker, Running Warehouse, DSW, Road Runner Sports, and Dick's Sporting Goods in real time.

## Features
- Real-time AI web search across 8 major US retailers
- Strict width/size filtering — only confirmed listings
- Auto-email results via Gmail
- Search history (saved locally)
- Works as a PWA — add to iPhone home screen

## Deploy to Vercel (free, ~3 minutes)

### Step 1 — Push to GitHub
1. Create a new repo at github.com (name it `solescout`)
2. Upload all these files to the repo root

Or via terminal:
```bash
git init
git add .
git commit -m "Initial SoleScout"
git remote add origin https://github.com/YOUR_USERNAME/solescout.git
git push -u origin main
```

### Step 2 — Deploy on Vercel
1. Go to vercel.com → **Add New Project**
2. Import your `solescout` GitHub repo
3. Leave all settings as default (no framework needed — it's plain HTML/JS)
4. Click **Deploy**
5. Your app is live at `https://solescout-YOUR_USERNAME.vercel.app`

### Step 3 — Custom domain (optional, free on Vercel)
- Vercel gives you a free `.vercel.app` subdomain automatically
- For a custom domain like `solescout.app`, buy it on Namecheap (~$15/yr) and add it in Vercel → Settings → Domains

## API Note
The app calls the Anthropic API via Claude.ai's session when run inside Claude.
For standalone hosting, you need to proxy the API key through a serverless function.

### Adding your own API key (for standalone use)
1. Get an Anthropic API key at console.anthropic.com
2. In Vercel → Settings → Environment Variables, add :
   - `ANTHROPIC_API_KEY` = your key
3. Create `/api/chat.js` as a Vercel serverless function that proxies requests to Anthropic
4. Update `API_URL` in `app.js` to `/api/chat`

## Add to iPhone Home Screen (PWA)
1. Open your Vercel URL in Safari on iPhone
2. Tap the Share button → **Add to Home Screen**
3. Tap Add — SoleScout now lives on your home screen like a native app
