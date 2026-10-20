import 'dotenv/config';

export const config = {
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGO_URI || 'mongodb://localhost:27017/accident_risk',
  // Accepts a bare host (e.g. "my-ml.onrender.com") as well as a full URL.
  mlServiceUrl: (() => {
    const u = (process.env.ML_SERVICE_URL || 'http://localhost:8000').replace(/\/+$/, '');
    return /^https?:\/\//.test(u) ? u : `https://${u}`;
  })(),
  tomtomKey: process.env.TOMTOM_API_KEY || '',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  // External calls should never hang a refresh cycle.
  httpTimeoutMs: 8000,
};
