import { Router } from 'express';
import { requireStreamTicket } from '../middleware/auth.js';
import { subscribe } from '../services/events.js';

const router = Router();

// Donor alert stream: pushes "something changed" so the client refetches its list.
router.get('/me', requireStreamTicket, (req, res) => {
  subscribe(req, res, `user:${req.auth.id}`);
});

export default router;
