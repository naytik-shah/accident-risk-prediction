import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { config } from './config/index.js';
import { seedLocations } from './db.js';
import riskRoutes from './routes/risk.js';

const app = express();
app.use(cors({ origin: config.clientOrigin }));
app.use(express.json());
app.use('/api', riskRoutes);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 5000 });
await seedLocations();
app.listen(config.port, () => {
  console.log(`API on http://localhost:${config.port}  (ML: ${config.mlServiceUrl})`);
});
