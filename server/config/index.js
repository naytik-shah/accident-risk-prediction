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
  // v3 accounts (TRD §21). Without JWT_SECRET a random one is used, so logins reset on restart.
  jwtSecret: process.env.JWT_SECRET || '',
  // Accounts whose email is listed here can remove any report and run the simulated trip.
  adminEmails: (process.env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
  // External calls should never hang a refresh cycle.
  httpTimeoutMs: 8000,
};
