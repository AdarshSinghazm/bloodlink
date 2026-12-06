import { Router } from 'express';
import mongoose from 'mongoose';
import { Report, Request, User } from '../models/index.js';
import { requireAuth } from '../middleware/auth.js';
import { cancelRequest } from '../services/respond.js';

const router = Router();
router.use(requireAuth('admin'));

const validId = (req, res, next) =>
  mongoose.isValidObjectId(req.params.id) ? next() : res.status(404).json({ error: 'Not found' });

router.get('/hospitals', async (req, res) => {
  const filter = { role: 'hospital' };
  if (req.query.status === 'pending') filter.verified = false;
  if (req.query.status === 'approved') filter.verified = true;
  const list = await User.find(filter).sort({ createdAt: -1 }).limit(100).select('name email phone hospitalName verified createdAt');
  res.json(list);
});

router.post('/hospitals/:id/approve', validId, async (req, res) => {
  const u = await User.findOneAndUpdate({ _id: req.params.id, role: 'hospital' }, { verified: true }, { new: true });
  if (!u) return res.status(404).json({ error: 'Hospital not found' });
  res.json({ ok: true });
});

/** Revoke approval (e.g. after reports) and close the hospital's open requests. */
router.post('/hospitals/:id/suspend', validId, async (req, res) => {
  const u = await User.findOneAndUpdate({ _id: req.params.id, role: 'hospital' }, { verified: false }, { new: true });
  if (!u) return res.status(404).json({ error: 'Hospital not found' });
  const open = await Request.find({ hospital: u._id, status: 'OPEN' }).select('_id');
  for (const r of open) await cancelRequest(r._id, u._id);
  res.json({ ok: true, cancelled: open.length });
});

router.get('/reports', async (req, res) => {
  const reports = await Report.find({ status: 'OPEN' })
    .sort({ createdAt: -1 })
    .limit(100)
    .populate('hospital', 'hospitalName email verified')
    .populate('request', 'bloodGroup units urgency createdAt');
  res.json(reports);
});

router.post('/reports/:id/resolve', validId, async (req, res) => {
  const r = await Report.findByIdAndUpdate(req.params.id, { status: 'RESOLVED' });
  if (!r) return res.status(404).json({ error: 'Report not found' });
  res.json({ ok: true });
});

export default router;
