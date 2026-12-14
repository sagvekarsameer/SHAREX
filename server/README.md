# SHAREX Signaling Backend (Render-Ready)

Standalone Express + Socket.IO signaling and encrypted relay server for **SHAREX**.
Can be deployed directly to **Render** either from this `server/` folder inside the monorepo or copied into its own repository.

## Deploy on Render

1. Create a new **Web Service** on Render and connect your repository.
2. Configure:
   - **Root Directory:** `server` (leave empty if you pushed `server/` as its own separate repo)
   - **Runtime:** `Node`
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
3. Add Environment Variables on Render:
   - `NODE_ENV` = `production`
   - `CORS_ORIGINS` = `https://sharex-wine.vercel.app,https://*.vercel.app`
4. Copy your live Render URL (e.g. `https://sharex-backend.onrender.com`).

## Connect Your Vercel Frontend

In your **Vercel** project settings → **Environment Variables**, add:

- `VITE_SIGNALING_URL` = `https://sharex-backend.onrender.com`

Then redeploy on Vercel so the frontend connects to your Render backend for `/api/ice-config` and `/socket.io/`.
