import { Router } from 'express';
import { config } from '../config.js';
import { Donor, Match, Report, Request } from '../models/index.js';
import { isBloodGroup } from '../services/compatibility.js';
import { requireAuth } from '../middleware/auth.js';
import { acceptMatch, declineMatch, withdrawMatch } from '../services/respond.js';
import { audit } from '../services/audit.js';
import { publish } from '../services/events.js';
import { etaSchema, reportSchema, validate } from '../validation.js';
import { parsePoint } from './auth.js';

const router = Router();
router.use(requireAuth('donor'));

function eligibility(donor) {
  const nextDate = donor.lastDonationAt
    ? new Date(donor.lastDonationAt.getTime() + config.cooldownDays * 86_400_000)
    : null;
  return { eligible: !nextDate || nextDate <= new Date(), nextEligibleAt: nextDate };
}

router.get('/me', async (req, res) => {
  const donor = await Donor.findOne({ user: req.auth.id });
  if (!donor) return res.status(404).json({ error: 'Donor profile missing' });
  res.json({
    bloodGroup: donor.bloodGroup,
    available: donor.available,
    location: donor.location.coordinates,
    lastDonationAt: donor.lastDonationAt,
    emailVerified: donor.emailVerified,
    ...eligibility(donor),
  });
});

router.put('/me', async (req, res) => {
  const { available, bloodGroup, lng, lat } = req.body || {};
  const update = {};
  if (typeof available === 'boolean') update.available = available;
  if (bloodGroup !== undefined) {
    if (!isBloodGroup(bloodGroup)) return res.status(400).json({ error: 'Invalid blood group' });
    update.bloodGroup = bloodGroup;
  }
  if (lng !== undefined || lat !== undefined) {
    const point = parsePoint(lng, lat);
    if (!point) return res.status(400).json({ error: 'Invalid location' });
    update.location = point;
  }
  const donor = await Donor.findOneAndUpdate({ user: req.auth.id }, update, { new: true });
  if (!donor) return res.status(404).json({ error: 'Donor profile missing' });
  res.json({ ok: true, available: donor.available, bloodGroup: donor.bloodGroup });
});

/** All alerts for this donor, newest first. Contact details appear only once accepted. */
router.get('/me/matches', async (req, res) => {
  const matches = await Match.find({ user: req.auth.id })
    .sort({ createdAt: -1 })
    .limit(50)
    .populate('request');
  res.json(
    matches
      .filter((m) => m.request)
      .map((m) => {
        const r = m.request;
        const committed = ['ACCEPTED', 'COMPLETED'].includes(m.status);
        return {
          id: m._id,
          status: m.status,
          distanceKm: m.distanceKm,
          createdAt: m.createdAt,
          etaAt: m.etaAt,
          request: {
            id: r._id,
            hospitalName: r.hospitalName,
            bloodGroup: r.bloodGroup,
            urgency: r.urgency,
            unitsRemaining: Math.max(r.units - r.unitsAccepted, 0),
            deadline: r.deadline,
            note: r.note,
            requestStatus: r.status,
            contactPhone: committed ? r.contactPhone : undefined,
          },
        };
      }),
  );
});

router.post('/matches/:id/accept', async (req, res) => {
  const result = await acceptMatch(req.params.id, req.auth.id);
  if (!result.ok) return res.status(result.code).json({ error: result.error });
  res.json({ ok: true, hospitalName: result.request.hospitalName, contactPhone: result.request.contactPhone });
});

router.post('/matches/:id/decline', async (req, res) => {
  const match = await declineMatch(req.params.id, req.auth.id);
  if (!match) return res.status(404).json({ error: 'Alert not found or already answered' });
  res.json({ ok: true });
});

/** An accepted donor says when they expect to arrive; the hospital sees it and can spot who is overdue. */
router.post('/matches/:id/eta', validate(etaSchema), async (req, res) => {
  const match = await Match.findOneAndUpdate(
    { _id: req.params.id, user: req.auth.id, status: 'ACCEPTED' },
    { etaAt: new Date(Date.now() + req.body.minutes * 60_000) },
    { new: true },
  );
  if (!match) return res.status(404).json({ error: 'Accepted request not found' });
  audit(match.request, 'donor.eta', 'donor', { minutes: req.body.minutes });
  publish(`request:${match.request}`, 'update', { eta: true });
  res.json({ ok: true, etaAt: match.etaAt });
});

/** Donor accepted but can no longer make it: frees the unit so the system finds a replacement. */
router.post('/matches/:id/withdraw', async (req, res) => {
  const match = await withdrawMatch(req.params.id, req.auth.id);
  if (!match) return res.status(404).json({ error: 'Accepted request not found' });
  res.json({ ok: true });
});

/** Donor flags a suspicious request (fake, abusive). An admin reviews reports. */
router.post('/matches/:id/report', validate(reportSchema), async (req, res) => {
  const match = await Match.findOne({ _id: req.params.id, user: req.auth.id });
  if (!match) return res.status(404).json({ error: 'Request not found' });
  const request = await Request.findById(match.request).select('hospital');
  if (!request) return res.status(404).json({ error: 'Request not found' });
  try {
    await Report.create({ request: request._id, hospital: request.hospital, reporter: req.auth.id, reason: req.body.reason });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ error: 'You already reported this request' });
    throw err;
  }
  audit(request._id, 'request.reported', 'donor');
  res.status(201).json({ ok: true });
});

export default router;
