import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from './config/index.js';
import { seedLocations } from './db.js';
import riskRoutes from './routes/risk.js';
import mmrRoutes from './routes/mmr.js';
import authRoutes from './routes/auth.js';
import liveRoutes from './routes/live.js';
import { loadReports } from './services/reports.js';
import { optionalUser } from './middleware/auth.js';
import { wakeModelService } from './services/model.js';
import { startTileTraffic } from './services/tiletraffic.js';
import { warmStatewide } from './services/riskEngine.js';

const app = express();
app.set('trust proxy', 1); // behind Render's proxy: real client IPs for rate limiting
app.use(cors({ origin: config.clientOrigin, credentials: true }));
app.use(express.json());
app.use(cookieParser());
app.use(optionalUser); // v3: req.user when logged in (viewing never needs it)
app.use('/api/auth', authRoutes);
app.use('/api', liveRoutes); // v3: reports, trips, live stream
app.use('/api/mmr', mmrRoutes);
app.use('/api', riskRoutes);

// Production: serve the built React app from the same origin (no CORS, one URL).
const dist = fileURLToPath(new URL('../client/dist', import.meta.url));
if (existsSync(dist)) {
  app.get('/.well-known/assetlinks.json', (req, res) => res.type('json').sendFile(`${dist}/.well-known/assetlinks.json`, { dotfiles: 'allow' }));
  app.get('/sw.js', (req, res) => res.set('Cache-Control', 'no-cache').type('js').sendFile(`${dist}/sw.js`));
  app.use(express.static(dist, { maxAge: '1h', index: false }));
  app.use((req, res, next) => (req.method === 'GET' && !req.path.startsWith('/api') ? res.sendFile(`${dist}/index.html`) : next()));
}

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

// Free hosting sleeps idle services: start waking the model service right away.
wakeModelService();

// Wait for MongoDB instead of crashing (Docker Desktop can take a while after
// the laptop wakes up).
for (let attempt = 1; ; attempt++) {
  try {
    await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10000 });
    break;
  } catch (err) {
    console.error(`MongoDB not reachable (attempt ${attempt}): ${err.message} — retrying in 5 s`);
    await new Promise((r) => setTimeout(r, 5000));
  }
}
await seedLocations();
await loadReports().catch((err) => console.error(`Live reports: ${err.message}`));
startTileTraffic(); // TomTom traffic for the whole MMR map, every 15 min (TRD §19)
warmStatewide(); // statewide grid + highway scores, so a restart never shows a blank map
app.listen(config.port, () => {
  console.log(`API on http://localhost:${config.port}  (ML: ${config.mlServiceUrl})${existsSync(dist) ? ' · serving client/dist' : ''}`);
});
