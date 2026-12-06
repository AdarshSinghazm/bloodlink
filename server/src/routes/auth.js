import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';
import { AuditLog, Donor, Match, Report, Request, Token, User } from '../models/index.js';
import { requireAuth, signStreamTicket, signToken } from '../middleware/auth.js';
import { cancelRequest, deleteDonorData } from '../services/respond.js';
import { issueToken, consumeToken } from '../services/tokens.js';
import { resetLink, sendResetEmail, sendVerifyEmail, verifyLink } from '../services/notify.js';
import {
  forgotSchema, loginSchema, passwordSchema, registerSchema, resetSchema, tokenSchema, validate,
} from '../validation.js';

const router = Router();

// Tight limit for endpoints that send email, so they cannot be used to spam someone's inbox.
const mailLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.RATE_LIMIT_OFF === '1',
});

export function parsePoint(lng, lat) {
  const x = Number(lng);
  const y = Number(lat);
  if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) return null;
  return { type: 'Point', coordinates: [x, y] };
}

function publicUser(u) {
  return {
    id: u._id, name: u.name, email: u.email, role: u.role, phone: u.phone,
    hospitalName: u.hospitalName, verified: u.verified, emailVerified: u.emailVerified,
  };
}

router.post('/register', validate(registerSchema), async (req, res) => {
  const { name, email, password, role, phone, hospitalName, bloodGroup, lng, lat } = req.body;

  if (await User.exists({ email })) return res.status(409).json({ error: 'Email already registered' });

  const user = await User.create({
    name,
    email,
    phone,
    role,
    hospitalName: role === 'hospital' ? hospitalName : undefined,
    // Hospitals wait for admin approval unless the deployment opts into auto-verify (demos only).
    verified: role === 'hospital' ? config.autoVerifyHospitals : true,
    passwordHash: await bcrypt.hash(password, 10),
  });
  if (role === 'donor') {
    await Donor.create({
      user: user._id,
      bloodGroup,
      location: parsePoint(lng, lat),
      eligibilityConfirmedAt: new Date(),
    });
  }

  const token = await issueToken(user._id, 'verify');
  sendVerifyEmail(user, token);
  res.status(201).json({
    token: signToken(user),
    user: publicUser(user),
    // Demo mode only: lets you click through without an SMTP account. Never set in production.
    ...(config.seedDemo ? { verifyUrl: verifyLink(token) } : {}),
  });
});

router.post('/login', validate(loginSchema), async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email: String(email).toLowerCase() });
  // Same message for unknown email and wrong password: no account enumeration.
  const ok = user && (await bcrypt.compare(String(password), user.passwordHash));
  if (!ok) return res.status(401).json({ error: 'Invalid email or password' });
  res.json({ token: signToken(user), user: publicUser(user) });
});

router.get('/me', requireAuth(), async (req, res) => {
  const user = await User.findById(req.auth.id);
  if (!user) return res.status(401).json({ error: 'Account no longer exists' });
  res.json({ user: publicUser(user) });
});

router.post('/stream-ticket', requireAuth(), async (req, res) => {
  res.json({ ticket: signStreamTicket({ _id: req.auth.id, role: req.auth.role }) });
});

/** Opens the emailed link: marks the email as confirmed, which lets the donor be matched. */
router.post('/verify-email', validate(tokenSchema), async (req, res) => {
  const userId = await consumeToken(req.body.token, 'verify');
  if (!userId) return res.status(400).json({ error: 'This link is invalid or has expired. Request a new one.' });
  await User.updateOne({ _id: userId }, { emailVerified: true });
  await Donor.updateOne({ user: userId }, { emailVerified: true });
  res.json({ ok: true });
});

router.post('/resend-verification', mailLimiter, requireAuth(), async (req, res) => {
  const user = await User.findById(req.auth.id);
  if (user.emailVerified) return res.json({ ok: true, alreadyVerified: true });
  const token = await issueToken(user._id, 'verify');
  sendVerifyEmail(user, token);
  res.json({ ok: true, ...(config.seedDemo ? { verifyUrl: verifyLink(token) } : {}) });
});

/** Always answers the same way, so it cannot be used to discover which emails have accounts. */
router.post('/forgot-password', mailLimiter, validate(forgotSchema), async (req, res) => {
  const user = await User.findOne({ email: req.body.email });
  let demo = {};
  if (user) {
    const token = await issueToken(user._id, 'reset');
    sendResetEmail(user, token);
    if (config.seedDemo) demo = { resetUrl: resetLink(token) };
  }
  res.json({ ok: true, message: 'If that email has an account, a reset link is on its way.', ...demo });
});

router.post('/reset-password', validate(resetSchema), async (req, res) => {
  const userId = await consumeToken(req.body.token, 'reset');
  if (!userId) return res.status(400).json({ error: 'This link is invalid or has expired. Request a new one.' });
  await User.updateOne(
    { _id: userId },
    // Bumping tokenVersion signs out every device that was logged in with the old password.
    // Opening the emailed link also proves the email is theirs.
    { passwordHash: await bcrypt.hash(req.body.password, 10), $inc: { tokenVersion: 1 }, emailVerified: true },
  );
  await Donor.updateOne({ user: userId }, { emailVerified: true });
  await Token.deleteMany({ user: userId });
  res.json({ ok: true });
});

/** Right to erasure. Requires the password so a stolen token alone cannot wipe an account. */
router.delete('/me', requireAuth(), validate(passwordSchema), async (req, res) => {
  const user = await User.findById(req.auth.id);
  if (!user || !(await bcrypt.compare(req.body.password, user.passwordHash))) {
    return res.status(401).json({ error: 'Password is incorrect' });
  }
  if (user.role === 'admin') return res.status(403).json({ error: 'Admin accounts cannot be deleted here' });

  if (user.role === 'donor') {
    await deleteDonorData(user._id);
  } else {
    const open = await Request.find({ hospital: user._id, status: 'OPEN' }).select('_id');
    for (const r of open) await cancelRequest(r._id, user._id);
    const ids = (await Request.find({ hospital: user._id }).select('_id')).map((r) => r._id);
    await Promise.all([
      Match.deleteMany({ request: { $in: ids } }),
      AuditLog.deleteMany({ request: { $in: ids } }),
      Report.deleteMany({ request: { $in: ids } }),
      Request.deleteMany({ hospital: user._id }),
    ]);
  }
  await Token.deleteMany({ user: user._id });
  await User.deleteOne({ _id: user._id });
  res.json({ ok: true });
});

export default router;
