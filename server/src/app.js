import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import authRoutes from './routes/auth.js';
import adminRoutes from './routes/admin.js';
import donorRoutes from './routes/donors.js';
import geocodeRoutes from './routes/geocode.js';
import driveRoutes from './routes/drives.js';
import publicRoutes from './routes/public.js';
import requestRoutes from './routes/requests.js';
import streamRoutes from './routes/stream.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind Render/Heroku-style proxies, so rate limits see the real client IP
  app.use(helmet());
  app.use(cors({ origin: config.clientOrigin.split(',').map((o) => o.trim()) }));

  // One JSON log line per request, with a request id echoed in the response header.
  // Logs req.path (not the URL), so SSE tickets in query strings never reach the logs.
  app.use((req, res, next) => {
    req.id = req.headers['x-request-id'] || randomUUID();
    res.setHeader('x-request-id', req.id);
    const start = Date.now();
    res.on('finish', () => {
      if (process.env.LOG_OFF) return;
      console.log(JSON.stringify({ t: new Date().toISOString(), id: req.id, method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - start }));
    });
    next();
  });

  app.use(express.json({ limit: '50kb' }));

  app.get('/api/health', (req, res) => res.json({ ok: true, demo: config.seedDemo }));

  // Brute-force protection on login/register.
  const authLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 100,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.RATE_LIMIT_OFF === '1',
  });
  app.use('/api/auth', authLimiter, authRoutes);
  app.use('/api/geocode', geocodeRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/donors', donorRoutes);
  app.use('/api/requests', requestRoutes);
  app.use('/api/stream', streamRoutes);
  app.use('/api/drives', driveRoutes);
  app.use('/api/public', publicRoutes);

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    console.error(JSON.stringify({ id: req.id, error: err.message }));
    res.status(500).json({ error: 'Something went wrong', requestId: req.id });
  });
  return app;
}
