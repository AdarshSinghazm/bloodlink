import { createHash, randomBytes } from 'node:crypto';
import { Token } from '../models/index.js';

const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const TTL = { verify: 24 * 3600_000, reset: 3600_000 };

/** Creates a fresh single-use token (replacing any older one of the same type) and returns the raw value to email. */
export async function issueToken(userId, type) {
  const raw = randomBytes(32).toString('hex');
  await Token.deleteMany({ user: userId, type });
  await Token.create({ user: userId, type, hash: sha256(raw), expiresAt: new Date(Date.now() + TTL[type]) });
  return raw;
}

/** Returns the user id if the raw token is valid, and burns it so it can never be used twice. */
export async function consumeToken(raw, type) {
  if (typeof raw !== 'string' || raw.length < 32) return null;
  const doc = await Token.findOneAndDelete({ hash: sha256(raw), type, expiresAt: { $gt: new Date() } });
  return doc ? doc.user : null;
}
