import { Router } from 'express';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import { clearSession, publicUser, setSession } from '../middleware/auth.js';
import { rateLimiter } from '../middleware/rateLimit.js';

// Email + password accounts (TRD §21).
const router = Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

const authLimit = rateLimiter({
  limit: 10,
  windowMs: 10 * 60 * 1000,
  message: 'Too many attempts — please wait a few minutes and try again.',
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const str = (v) => (typeof v === 'string' ? v.trim() : '');

router.post('/signup', authLimit, wrap(async (req, res) => {
  const name = str(req.body?.name);
  const email = str(req.body?.email).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!name || name.length > 60) return res.status(400).json({ error: 'Please enter your name (up to 60 characters).' });
  if (!EMAIL.test(email) || email.length > 120) return res.status(400).json({ error: 'Please enter a valid email address.' });
  if (password.length < 8 || password.length > 128) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  if (await User.exists({ email })) return res.status(409).json({ error: 'An account with this email already exists. Log in instead.' });
  const user = await User.create({ name, email, passwordHash: await bcrypt.hash(password, 10) });
  setSession(req, res, user);
  res.status(201).json({ user: publicUser(user) });
}));

router.post('/login', authLimit, wrap(async (req, res) => {
  const email = str(req.body?.email).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const user = email ? await User.findOne({ email }) : null;
  // Same message either way, so the form doesn't reveal which emails have accounts.
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }
  setSession(req, res, user);
  res.json({ user: publicUser(user) });
}));

router.post('/logout', (req, res) => {
  clearSession(req, res);
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  res.json({ user: req.user ? { id: req.user.id, name: req.user.name, email: req.user.email, isAdmin: req.user.isAdmin } : null });
});

export default router;
