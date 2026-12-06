import 'dotenv/config';

const isProd = process.env.NODE_ENV === 'production';

export const config = {
  isProd,
  port: Number(process.env.PORT) || 4000,
  mongoUri: process.env.MONGODB_URI || '',
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  cooldownDays: 90, // minimum gap between whole-blood donations
  // When set, overrides the per-urgency wave interval (used for demos and tests).
  waveIntervalMs: process.env.WAVE_INTERVAL_MS ? Number(process.env.WAVE_INTERVAL_MS) : null,
  tickMs: Number(process.env.TICK_MS) || 5000,
  // Production never auto-approves hospitals unless explicitly told to.
  autoVerifyHospitals: isProd ? process.env.AUTO_VERIFY_HOSPITALS === 'true' : process.env.AUTO_VERIFY_HOSPITALS !== 'false',
  seedDemo: process.env.SEED_DEMO === 'true' && !isProd,
};

if (isProd) {
  if (config.jwtSecret === 'dev-secret-change-me' || config.jwtSecret.length < 32) throw new Error('JWT_SECRET must be set to 32+ random characters in production');
  if (!config.mongoUri) throw new Error('MONGODB_URI must be set in production (the in-memory database loses all data)');
  if (!/^https:\/\//.test(config.clientOrigin)) throw new Error('CLIENT_ORIGIN must be your https:// site address in production');
  if (!process.env.SMTP_URL) console.warn('[warn] SMTP_URL is not set: verification, reset and alert emails will NOT be delivered');
}

// Escalation plan: each wave widens the search radius and the number of donors contacted.
export const WAVES = [
  { radiusKm: 5, count: 5 },
  { radiusKm: 15, count: 15 },
  { radiusKm: 50, count: 40 },
];

// Minutes between waves when the request is not yet fulfilled.
export const INTERVAL_BY_URGENCY = {
  critical: 5 * 60_000,
  urgent: 10 * 60_000,
  normal: 30 * 60_000,
};
