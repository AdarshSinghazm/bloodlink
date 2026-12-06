import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { User } from '../models/index.js';

export function signToken(user) {
  return jwt.sign({ sub: String(user._id), role: user.role, v: user.tokenVersion || 0 }, config.jwtSecret, { expiresIn: '7d' });
}

// EventSource cannot send an Authorization header, so SSE uses a 60-second,
// single-purpose ticket instead of putting the real token in the URL.
export function signStreamTicket(user) {
  return jwt.sign({ sub: String(user._id), role: user.role, scope: 'stream' }, config.jwtSecret, {
    expiresIn: '60s',
  });
}

function verify(token) {
  try {
    return jwt.verify(token, config.jwtSecret);
  } catch {
    return null;
  }
}

/**
 * Require a normal login token, optionally of a given role.
 * One indexed lookup per request checks the account still exists and the token's version is current,
 * so a password reset or account deletion logs out every older session immediately.
 */
export function requireAuth(role) {
  return async (req, res, next) => {
    const header = req.headers.authorization || '';
    const payload = header.startsWith('Bearer ') ? verify(header.slice(7)) : null;
    if (!payload || payload.scope) return res.status(401).json({ error: 'Not signed in' });

    const user = await User.findById(payload.sub).select('role tokenVersion').lean();
    if (!user || (user.tokenVersion || 0) !== (payload.v || 0)) return res.status(401).json({ error: 'Session expired, please sign in again' });
    if (role && user.role !== role) return res.status(403).json({ error: `Requires ${role} account` });
    req.auth = { id: payload.sub, role: user.role };
    next();
  };
}

/** Require a stream ticket (query string), used only for SSE endpoints. */
export function requireStreamTicket(req, res, next) {
  const payload = verify(String(req.query.ticket || ''));
  if (!payload || payload.scope !== 'stream') return res.status(401).json({ error: 'Invalid stream ticket' });
  req.auth = { id: payload.sub, role: payload.role };
  next();
}
