import "./server-env.ts";
import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import helmet from "helmet";
import { rateLimit } from 'express-rate-limit';
import compression from "compression";
import { callEventHandler, callFetchHandler } from "./netlify/functions/_shared/express-adapter.ts";
import aiProxyHandler from "./netlify/functions/ai-proxy.ts";
import { handler as liveTokenHandler } from "./netlify/functions/gemini-live-token.ts";
import marketPricesHandler from "./netlify/functions/market-prices.ts";
import shopPricesHandler from "./netlify/functions/shop-prices.ts";
import { handler as ipLocationHandler } from "./netlify/functions/ip-location.ts";
import { handler as linkPreviewHandler } from "./netlify/functions/link-preview.ts";
import { handler as weatherHandler } from "./netlify/functions/weathernext-3.ts";
import locLookupHandler from "./netlify/functions/loc-lookup.ts";
import soilPropertiesHandler from "./netlify/functions/soil-properties.ts";
import areaReportHandler from "./netlify/functions/area-report.ts";
import farmRecordScoreHandler from "./netlify/functions/farm-record-score.ts";
import configStatusHandler from "./netlify/functions/config-status.ts";
import aiModelCheckHandler from "./netlify/functions/ai-model-check.ts";
import dailyForecastHandler from "./netlify/functions/daily-forecast.ts";
import historicalDataHandler from "./netlify/functions/historical-data.ts";
import wbIndicatorsHandler from "./netlify/functions/wb-indicators.ts";
import sentinelHandler from "./netlify/functions/sentinel.ts";
import assistantHandler from "./netlify/functions/assistant.ts";
import briefingHandler from "./netlify/functions/briefing.ts";
import liveToolHandler from "./netlify/functions/live-tool.ts";
import liveSummaryHandler from "./netlify/functions/live-summary.ts";
import expertAlertHandler from "./netlify/functions/expert-alert.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;
  const isProduction = process.env.NODE_ENV === "production";

  // In dev, Vite's HMR client + React Refresh connect over a WebSocket. The app's
  // production CSP intentionally blocks unknown origins, so allow the local dev
  // socket only when not in production.
  const devCspExtras = isProduction ? [] : [
    "ws://localhost:*",
    "ws://127.0.0.1:*",
    "http://localhost:*",
  ];

  // AdSense telemetry endpoints used by adsbygoogle.js.
  const adsCspExtras = [
    "https://googleads.g.doubleclick.net",
    "https://pagead2.googlesyndication.com",
    "https://tpc.googlesyndication.com",
    "https://ep1.adtrafficquality.google",
    "https://ep2.adtrafficquality.google",
    "https://www.googletagmanager.com",
  ];

  // 0. Enable Gzip Compression
  app.use(compression());

  // 0.1 Serve Static Assets with Cache-Control
  if (process.env.NODE_ENV === "production") {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath, {
      maxAge: '1d',
      etag: true,
      lastModified: true
    }));
  }

  // 0.2 Trust Proxy (Required for rate limiting behind Cloud Run/Nginx)
  app.set('trust proxy', 1);

  // 1. Rate Limiting (DDoS & Brute Force Defense)
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 600, // Safe threshold for active farmer dashboard sessions
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: "Too many requests from this IP, please try again later." }
  });

  // Dedicated stricter limiter for AI proxy (Anti-Quota Exhaustion / Anti-Denial of Wallet)
  const aiLimiter = rateLimit({
    windowMs: 5 * 60 * 1000, // 5 minutes
    limit: 60, // 60 requests per 5 minutes per IP
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: "AI request rate limit exceeded. Please wait a few moments before trying again." }
  });

  // Phase 11 briefing: same per-IP limit as the Netlify function's config (30 a minute).
  const briefingLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: "Too many briefing requests. Please wait a minute and try again." }
  });

  // Phase 12 live tools: same per-IP limit as the Netlify function's config (60 a minute).
  const liveToolLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: "Too many live tool requests. Please wait a minute and try again." }
  });

  // Phase 15 expert alerts: same per-IP limit as the Netlify function's config (10 a minute).
  const expertAlertLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: "rate_limited" }
  });

  // Apply general rate limiter to all /api routes
  app.use("/api", limiter);

  // 1. Security Headers with Helmet
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        ...helmet.contentSecurityPolicy.getDefaultDirectives(),
        "script-src": [
"'self'", 
          "'unsafe-inline'", 
          "'unsafe-eval'", 
          "https://maps.googleapis.com",
          "https://pagead2.googlesyndication.com", 
          "https://tpc.googlesyndication.com", 
          "https://googleads.g.doubleclick.net", 
          "https://www.googletagservices.com",
          "https://adservice.google.com",
          "https://partner.googleadservices.com",
          "https://www.googletagmanager.com", 
          "https://apis.google.com",
          // AdSense's sodar telemetry loads its own scripts, so these must be
          // allowed in script-src as well as connect-src.
          ...adsCspExtras,
          ...devCspExtras
        ],
        "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        "font-src": ["'self'", "https://fonts.gstatic.com"],
        "img-src": [
          "'self'", 
          "data:", 
          "blob:", 
          "https:", 
          "https://maps.googleapis.com",
          "https://maps.gstatic.com",
          "https://pagead2.googlesyndication.com", 
          "https://tpc.googlesyndication.com", 
          "https://*.doubleclick.net", 
          "https://googleads.g.doubleclick.net",
          "https://*.google.com"
        ],
        "connect-src": [
          "'self'", 
          "https://weather.googleapis.com",
          "https://maps.googleapis.com", 
          "data:",
          "https://api.open-meteo.com", 
          "https://archive-api.open-meteo.com", 
          "https://rest.isric.org", 
          "https://api.worldbank.org", 
          "https://api.bigdatacloud.net", 
          "https://get.geojs.io", 
          "https://identity.dataspace.copernicus.eu", 
          "https://sh.dataspace.copernicus.eu", 
          "https://services.sentinel-hub.com", 
          "https://*.googleapis.com",
          "https://*.firebaseapp.com",
          "https://*.firebaseio.com",
          "https://*.web.app",
          "https://*.firebase.google.com",
          "https://*.google.com",
          "https://pagead2.googlesyndication.com",
          "https://googleads.g.doubleclick.net",
          "https://tpc.googlesyndication.com",
          "https://*.doubleclick.net",
          "https://adservice.google.com",
          "https://fonts.googleapis.com",
          "https://fonts.gstatic.com",
          "wss://*.googleapis.com",
          "wss://*.google.com",
          "wss://*.firebaseio.com",
          "blob:",
          "https://*.openstreetmap.org",
          "https://www.openstreetmap.org",
          ...adsCspExtras,
          ...devCspExtras
        ],
        "frame-src": [
          "'self'", 
          "https://*.openstreetmap.org",
          "https://www.openstreetmap.org",
          "https://googleads.g.doubleclick.net", 
          "https://pagead2.googlesyndication.com", 
          "https://tpc.googlesyndication.com", 
          "https://*.googlesyndication.com",
          "https://adservice.google.com",
          "https://www.google.com", 
          "https://content-cloudrun-static-files-pa.googleapis.com",
          "https://*.firebaseapp.com",
          // AdSense's invalid-traffic check (sodar) runs in a frame here.
          "https://ep2.adtrafficquality.google"
        ],
        // The AI Studio preview shows this server inside its own page. The live site
        // is served by Netlify, where netlify.toml allows no other site to frame it.
        "frame-ancestors": isProduction ? ["'self'", "https://aistudio.google.com", "https://ai.studio", "https://*.usercontent.goog"] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: false,
    frameguard: false, // Frameguard disabled to allow preview inside Google AI Studio container
  }));

  // 2. Extra Cyber Defense Headers
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=(self)');
    next();
  });

  // Enforce bounded JSON payload to prevent memory flooding DoS
  app.use(express.json({ limit: '10mb' }));

  // AdSense & Bot verification
  app.get("/ads.txt", (req, res) => {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.setHeader("X-Robots-Tag", "all");
    res.send("google.com, pub-8691248886116699, DIRECT, f08c47fec0942fa0\ngoogle.com, pub-8294149074042302, DIRECT, f08c47fec0942fa0\n");
  });

  app.get("/robots.txt", (req, res) => {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.send("User-agent: Mediapartners-Google\nAllow: /\n\nUser-agent: *\nAllow: /\n\nSitemap: https://agri-copilot.netlify.app/sitemap.xml\n");
  });

  app.use("/api", (req, _res, next) => {
    // The path only: a query can hold coordinates.
    console.log(`[API Request] ${req.method} ${req.baseUrl}${req.path}`);
    next();
  });

  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", time: new Date().toISOString() });
  });

  // Every /api route below runs the SAME handler as the Netlify function of that
  // name (see _shared/express-adapter.ts), so the two cannot drift apart.

  // Which provider keys are configured (booleans only, no secrets).
  app.get("/api/config-status", (req, res) => callFetchHandler(configStatusHandler, req, res));

  // Admin-only check of which Gemini models, Search grounding and speech the key can use.
  app.post("/api/ai-model-check", (req, res) => callFetchHandler(aiModelCheckHandler, req, res));

  // Live market prices from the Department of Agricultural Marketing.
  app.get("/api/market-prices", (req, res) => callFetchHandler(marketPricesHandler, req, res));
  app.get("/api/shop-prices", (req, res) => callFetchHandler(shopPricesHandler, req, res));

  // A short-lived token for a Live voice / video session.
  app.post("/api/gemini/live-token", aiLimiter, (req, res) => callEventHandler(liveTokenHandler, req, res));

  // Anonymous area reports (warnings and local prices). Same handler as the
  // Netlify function: build a Request from the Express one and call it.
  app.post("/api/area-report", (req, res) => callFetchHandler(areaReportHandler, req, res));

  // Farm record score (Phase 7). Calculated on the server so the farmer cannot
  // type the number; same handler as the Netlify function.
  app.post("/api/farm-record-score", (req, res) => callFetchHandler(farmRecordScoreHandler, req, res));

  // Phase 9 assistant (talk and read). Same handler as the Netlify function.
  app.post("/api/assistant", aiLimiter, (req, res) => callFetchHandler(assistantHandler, req, res));

  // Phase 11 daily briefing: today's stored briefing or a rule-built one (no AI). Same handler as the Netlify function.
  app.post("/api/briefing", briefingLimiter, (req, res) => callFetchHandler(briefingHandler, req, res));

  // Phase 12: one tool call from a Live session (no AI call, no quota). Same handler as the Netlify function.
  app.post("/api/live-tool", liveToolLimiter, (req, res) => callFetchHandler(liveToolHandler, req, res));

  // Phase 15: tell the expert(s) about a new request (one push per request, no AI). Same handler as the Netlify function.
  app.post("/api/expert-alert", expertAlertLimiter, (req, res) => callFetchHandler(expertAlertHandler, req, res));

  // Phase 12 live session summary: one AI call (charged like an assistant turn), rule summary as the fallback. Same handler as the Netlify function.
  app.post("/api/live-summary", aiLimiter, (req, res) => callFetchHandler(liveSummaryHandler, req, res));

  // All other Gemini calls (text, photos and speech), streamed.
  app.post("/api/ai-proxy", aiLimiter, (req, res) => callFetchHandler(aiProxyHandler, req, res));

  // Sentinel Hub / Copernicus vegetation proxy: same handler as the Netlify function.
  app.post("/api/sentinel", (req, res) => callFetchHandler(sentinelHandler, req, res));

  // Approximate location from the caller's address, and place names for a point.
  app.get("/api/ip-location", (req, res) => callEventHandler(ipLocationHandler, req, res));
  app.get("/api/loc-lookup", (req, res) => callFetchHandler(locLookupHandler, req, res));

  // Open-Meteo forecast and archive proxies: same handlers as the Netlify functions.
  app.get("/api/daily-forecast", (req, res) => callFetchHandler(dailyForecastHandler, req, res));
  app.get("/api/historical-data", (req, res) => callFetchHandler(historicalDataHandler, req, res));

  // The app's main forecast (Google Weather or Open-Meteo).
  app.get("/api/weathernext-3", (req, res) => callEventHandler(weatherHandler, req, res));
  app.get("/api/weather-next", (req, res) => callEventHandler(weatherHandler, req, res));

  // SoilGrids point query.
  app.get("/api/soil-properties", (req, res) => callFetchHandler(soilPropertiesHandler, req, res));

  // World Bank indicators: same handler as the Netlify function.
  app.get("/api/wb-indicators", (req, res) => callFetchHandler(wbIndicatorsHandler, req, res));

  // Link preview (the SSRF rules live in _shared/link-preview-core.ts).
  app.all("/api/link-preview", (req, res) => callEventHandler(linkPreviewHandler, req, res));

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
