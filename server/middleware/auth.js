import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config/index.js';

// Sessions (TRD §21): a signed JWT in an httpOnly cookie, so page scripts can never read it.
export const COOKIE = 'mmr_session';
const MAX_AGE_MS = 7 * 24 * 3600 * 1000;

const usable = config.jwtSecret && !config.jwtSecret.startsWith('change_me');
const secret = usable ? config.jwtSecret : randomBytes(32).toString('hex');
if (!usable) console.warn('JWT_SECRET is not set: using a random one, so everyone is logged out when the API restarts.');

export const isAdminEmail = (email) => config.adminEmails.includes(String(email).toLowerCase());

export function publicUser(u) {
  return { id: String(u._id ?? u.id), name: u.name, email: u.email, isAdmin: isAdminEmail(u.email) };
}

export function setSession(req, res, user) {
  const token = jwt.sign({ sub: String(user._id), name: user.name, email: user.email }, secret, { expiresIn: '7d' });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: MAX_AGE_MS, path: '/' });
}

export function clearSession(req, res) {
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/' });
}

/** Attach req.user when a valid session cookie is present; never blocks the request. */
export function optionalUser(req, res, next) {
  const token = req.cookies?.[COOKIE];
  if (token) {
    try {
      const p = jwt.verify(token, secret);
      req.user = { id: p.sub, name: p.name, email: p.email, isAdmin: isAdminEmail(p.email) };
    } catch {
      // expired or tampered: treat as logged out
    }
  }
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in first.' });
  next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please log in first.' });
  if (!req.user.isAdmin) return res.status(403).json({ error: 'Only an admin can do that.' });
  next();
}
