import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { geocode } from '../services/geocode.js';

const router = Router();
const limiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.RATE_LIMIT_OFF === '1',
});

// Public on purpose: the sign-up form needs it before an account exists. Rate-limited per IP.
router.get('/', limiter, async (req, res) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 3 || q.length > 120) return res.status(400).json({ error: 'Type at least 3 characters' });
  try {
    res.json(await geocode(q));
  } catch (err) {
    console.error(JSON.stringify({ id: req.id, geocode: err.message }));
    res.status(502).json({ error: 'Address search is unavailable right now. Use the city list or type coordinates.' });
  }
});

export default router;
