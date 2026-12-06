import { Router } from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import { config, WAVES } from '../config.js';
import { AuditLog, Donor, Match, Request, User } from '../models/index.js';
import { requireAuth, requireStreamTicket } from '../middleware/auth.js';
import { runWave } from '../services/matching.js';
import { acceptMatch, cancelRequest, completeMatch, declineMatch, noShowMatch } from '../services/respond.js';
import { audit } from '../services/audit.js';
import { subscribe } from '../services/events.js';
import { requestSchema, validate } from '../validation.js';

const router = Router();
const MAX_OPEN_REQUESTS = 5; // per hospital, so one account cannot flood donors

// Stream endpoints authenticate with a short-lived ticket, so they sit before requireAuth.
router.get('/:id/stream', requireStreamTicket, async (req, res) => {
  if (req.auth.role !== 'hospital') return res.status(403).end();
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).end();
  const owns = await Request.exists({ _id: req.params.id, hospital: req.auth.id });
  if (!owns) return res.status(404).end();
  subscribe(req, res, `request:${req.params.id}`);
});

router.use(requireAuth('hospital'));

const createLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.RATE_LIMIT_OFF === '1', // tests share one IP and burst well past 10/min
});
const round2 = (n) => Math.round(n * 100) / 100; // about 1 km: enough for a map, not enough to find a home

function summary(r) {
  return {
    id: r._id,
    bloodGroup: r.bloodGroup,
    units: r.units,
    unitsAccepted: r.unitsAccepted,
    urgency: r.urgency,
    status: r.status,
    wave: r.wave,
    exhausted: r.exhausted,
    nextWaveAt: r.nextWaveAt,
    deadline: r.deadline,
    note: r.note,
    createdAt: r.createdAt,
  };
}

router.post('/', createLimiter, validate(requestSchema), async (req, res) => {
  const hospital = await User.findById(req.auth.id);
  if (!hospital?.verified) return res.status(403).json({ error: 'Your hospital account is awaiting admin approval' });

  const open = await Request.countDocuments({ hospital: hospital._id, status: 'OPEN' });
  if (open >= MAX_OPEN_REQUESTS) {
    return res.status(429).json({ error: `You already have ${MAX_OPEN_REQUESTS} open requests. Close one first.` });
  }

  const { bloodGroup, units, urgency, lng, lat, deadlineMinutes, note } = req.body;
  const request = await Request.create({
    hospital: hospital._id,
    hospitalName: hospital.hospitalName,
    contactPhone: hospital.phone,
    bloodGroup,
    units,
    urgency,
    location: { type: 'Point', coordinates: [lng, lat] },
    note,
    deadline: new Date(Date.now() + deadlineMinutes * 60_000),
  });
  audit(request._id, 'request.created', 'hospital', { bloodGroup, units, urgency });

  await runWave(request._id, 0); // wave 1 goes out immediately
  const fresh = await Request.findById(request._id);
  res.status(201).json(summary(fresh));
});

router.get('/', async (req, res) => {
  const list = await Request.find({ hospital: req.auth.id }).sort({ createdAt: -1 }).limit(50);
  res.json(list.map(summary));
});

/** Dashboard numbers. Must be declared before '/:id'. */
// How many eligible donors of each blood group are reachable from a point. Counts only: no names, no contact details.
router.get('/availability', async (req, res) => {
  const lng = Number(req.query.lng);
  const lat = Number(req.query.lat);
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || Math.abs(lng) > 180 || Math.abs(lat) > 90) return res.status(400).json({ error: 'Give a valid location' });
  const cutoff = new Date(Date.now() - config.cooldownDays * 86_400_000);
  const rows = await Donor.aggregate([
    {
      $geoNear: {
        near: { type: 'Point', coordinates: [lng, lat] },
        distanceField: 'distM',
        maxDistance: 50_000,
        spherical: true,
        query: { available: true, emailVerified: true, $or: [{ lastDonationAt: null }, { lastDonationAt: { $lte: cutoff } }] },
      },
    },
    {
      $group: {
        _id: '$bloodGroup',
        within5: { $sum: { $cond: [{ $lte: ['$distM', 5000] }, 1, 0] } },
        within15: { $sum: { $cond: [{ $lte: ['$distM', 15000] }, 1, 0] } },
        within50: { $sum: 1 },
      },
    },
  ]);
  const by = Object.fromEntries(rows.map((r) => [r._id, r]));
  const groups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
  res.json(groups.map((g) => ({ group: g, within5: by[g]?.within5 || 0, within15: by[g]?.within15 || 0, within50: by[g]?.within50 || 0 })));
});

router.get('/stats/summary', async (req, res) => {
  const requests = await Request.find({ hospital: req.auth.id }).select('_id status createdAt fulfilledAt');
  const ids = requests.map((r) => r._id);
  const fulfilled = requests.filter((r) => r.status === 'FULFILLED' || r.fulfilledAt);
  const minutes = requests.filter((r) => r.fulfilledAt).map((r) => (r.fulfilledAt - r.createdAt) / 60000);

  const perWave = await Match.aggregate([
    { $match: { request: { $in: ids } } },
    {
      $group: {
        _id: '$wave',
        contacted: { $sum: 1 },
        accepted: { $sum: { $cond: [{ $in: ['$status', ['ACCEPTED', 'COMPLETED', 'NO_SHOW', 'WITHDRAWN']] }, 1, 0] } },
      },
    },
    { $sort: { _id: 1 } },
  ]);

  res.json({
    total: requests.length,
    open: requests.filter((r) => r.status === 'OPEN').length,
    fulfilled: fulfilled.length,
    expired: requests.filter((r) => r.status === 'EXPIRED').length,
    fulfilmentRate: requests.length ? Math.round((fulfilled.length / requests.length) * 100) : null,
    avgMinutesToFulfil: minutes.length ? Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length) : null,
    perWave: perWave.map((w) => ({
      wave: w._id + 1,
      radiusKm: WAVES[Math.min(w._id, WAVES.length - 1)].radiusKm,
      contacted: w.contacted,
      accepted: w.accepted,
      acceptRate: Math.round((w.accepted / w.contacted) * 100),
    })),
  });
});

router.get('/:id', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  const request = await Request.findOne({ _id: req.params.id, hospital: req.auth.id });
  if (!request) return res.status(404).json({ error: 'Not found' });

  const matches = await Match.find({ request: request._id })
    .sort({ wave: 1, distanceKm: 1 })
    .populate('user', 'name phone')
    .populate('donor', 'location');
  res.json({
    ...summary(request),
    location: request.location.coordinates,
    rings: WAVES.map((w) => w.radiusKm),
    demo: config.seedDemo,
    matches: matches.map((m) => {
      const committed = ['ACCEPTED', 'COMPLETED'].includes(m.status);
      const c = m.donor?.location?.coordinates;
      return {
        id: m._id,
        wave: m.wave,
        status: m.status,
        distanceKm: m.distanceKm,
        etaAt: m.status === 'ACCEPTED' ? m.etaAt : undefined,
        donorName: m.user?.name,
        approx: c ? [round2(c[0]), round2(c[1])] : undefined, // never the exact position
        // Privacy: a donor's phone number is shared only after they accept.
        donorPhone: committed ? m.user?.phone : undefined,
      };
    }),
  });
});

router.get('/:id/audit', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  if (!(await Request.exists({ _id: req.params.id, hospital: req.auth.id }))) return res.status(404).json({ error: 'Not found' });
  const entries = await AuditLog.find({ request: req.params.id }).sort({ createdAt: 1 }).limit(300);
  res.json(entries.map((e) => ({ at: e.createdAt, action: e.action, actor: e.actor, detail: e.detail })));
});

router.post('/:id/cancel', async (req, res) => {
  const request = await cancelRequest(req.params.id, req.auth.id);
  if (!request) return res.status(404).json({ error: 'Open request not found' });
  res.json({ ok: true });
});

router.post('/matches/:matchId/complete', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.matchId)) return res.status(404).json({ error: 'Not found' });
  const match = await completeMatch(req.params.matchId, req.auth.id);
  if (!match) return res.status(404).json({ error: 'Accepted donation not found' });
  res.json({ ok: true });
});

router.post('/matches/:matchId/no-show', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.matchId)) return res.status(404).json({ error: 'Not found' });
  const match = await noShowMatch(req.params.matchId, req.auth.id);
  if (!match) return res.status(404).json({ error: 'Accepted donation not found' });
  res.json({ ok: true });
});

/** Demo only: make the currently-notified fake donors reply after random delays (60% accept). */
router.post('/:id/simulate', async (req, res) => {
  if (!config.seedDemo) return res.status(404).json({ error: 'Not available' });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Not found' });
  if (!(await Request.exists({ _id: req.params.id, hospital: req.auth.id }))) return res.status(404).json({ error: 'Not found' });
  const pending = await Match.find({ request: req.params.id, status: 'NOTIFIED' }).select('user');
  for (const m of pending) {
    const delay = 1000 + Math.random() * 11_000;
    const accept = Math.random() < 0.6;
    setTimeout(() => (accept ? acceptMatch(m._id, m.user) : declineMatch(m._id, m.user)).catch(() => {}), delay);
  }
  res.json({ scheduled: pending.length });
});

export default router;
