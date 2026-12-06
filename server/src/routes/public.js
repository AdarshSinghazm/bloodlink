import { Router } from 'express';
import { Donor, Match, Request, User } from '../models/index.js';

const router = Router();

// Platform-wide counts only. No personal data, so it is safe to show before sign-in.
router.get('/stats', async (req, res) => {
  const [donors, hospitals, donations, covered] = await Promise.all([
    Donor.countDocuments({ available: true, emailVerified: true }),
    User.countDocuments({ role: 'hospital', verified: true }),
    Match.countDocuments({ status: 'COMPLETED' }),
    Request.countDocuments({ status: 'FULFILLED' }),
  ]);
  res.json({ donors, hospitals, donations, covered });
});

export default router;
