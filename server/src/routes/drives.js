import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { Drive, User } from '../models/index.js';

const router = Router();

const createSchema = z.object({
  title: z.string().trim().min(3).max(100),
  venue: z.string().trim().min(3).max(160),
  startsAt: z.coerce.date(),
  capacity: z.coerce.number().int().min(1).max(5000).default(100),
});

const view = (d, me) => ({
  id: String(d._id),
  title: d.title,
  venue: d.venue,
  hostName: d.hostName,
  startsAt: d.startsAt,
  capacity: d.capacity,
  registered: d.attendees.length,
  joined: d.attendees.some((a) => String(a) === me),
  mine: String(d.host) === me,
});

// Upcoming drives, soonest first.
router.get('/', requireAuth(), async (req, res) => {
  const drives = await Drive.find({ startsAt: { $gte: new Date(Date.now() - 6 * 3600_000) } }).sort({ startsAt: 1 }).limit(50).lean();
  res.json(drives.map((d) => view(d, req.auth.id)));
});

router.post('/', requireAuth(), async (req, res) => {
  const me = await User.findById(req.auth.id).select('role verified hospitalName name').lean();
  if (!me || !['hospital', 'admin'].includes(me.role)) return res.status(403).json({ error: 'Only hospitals can host a blood drive' });
  if (me.role === 'hospital' && !me.verified) return res.status(403).json({ error: 'Your hospital must be approved before it can host a drive' });
  const parsed = createSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Check the title, venue and date' });
  if (parsed.data.startsAt < new Date()) return res.status(400).json({ error: 'Pick a date in the future' });
  const d = await Drive.create({ ...parsed.data, host: me._id, hostName: me.hospitalName || me.name });
  res.status(201).json(view(d.toObject(), req.auth.id));
});

router.post('/:id/join', requireAuth('donor'), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Drive not found' });
  // Atomic: only adds if there is room and the donor is not already registered.
  const d = await Drive.findOneAndUpdate(
    {
      _id: req.params.id,
      startsAt: { $gte: new Date() },
      attendees: { $ne: req.auth.id },
      $expr: { $lt: [{ $size: '$attendees' }, '$capacity'] },
    },
    { $addToSet: { attendees: req.auth.id } },
    { new: true },
  ).lean();
  if (!d) return res.status(409).json({ error: 'This drive is full, has started, or you are already registered' });
  res.json(view(d, req.auth.id));
});

router.post('/:id/leave', requireAuth('donor'), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Drive not found' });
  const d = await Drive.findByIdAndUpdate(req.params.id, { $pull: { attendees: req.auth.id } }, { new: true }).lean();
  if (!d) return res.status(404).json({ error: 'Drive not found' });
  res.json(view(d, req.auth.id));
});

router.delete('/:id', requireAuth(), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: 'Drive not found' });
  const filter = req.auth.role === 'admin' ? { _id: req.params.id } : { _id: req.params.id, host: req.auth.id };
  const r = await Drive.deleteOne(filter);
  if (!r.deletedCount) return res.status(404).json({ error: 'Drive not found' });
  res.json({ ok: true });
});

export default router;
