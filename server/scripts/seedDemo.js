// Creates (or resets) two demo accounts for presentations: an admin and a normal user (TRD §21).
// Their passwords are generated here and written to server/.env (which is never committed), so
// they are not in the repo. Run: npm --prefix server run seed:demo
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { config } from '../config/index.js';
import User from '../models/User.js';

const ENV = fileURLToPath(new URL('../.env', import.meta.url));
const ACCOUNTS = [
  { key: 'DEMO_ADMIN', name: 'Demo Admin', email: 'admin@demo.test' },
  { key: 'DEMO_USER', name: 'Demo User', email: 'user@demo.test' },
];

let env = readFileSync(ENV, 'utf8');
const setVar = (k, v) => {
  const line = `${k}=${v}`;
  env = new RegExp(`^${k}=.*$`, 'm').test(env) ? env.replace(new RegExp(`^${k}=.*$`, 'm'), line) : `${env.replace(/\n?$/, '\n')}${line}\n`;
};
const getVar = (k) => env.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1]?.trim() || '';

await mongoose.connect(config.mongoUri);
for (const a of ACCOUNTS) {
  const password = getVar(`${a.key}_PASSWORD`) || randomBytes(6).toString('base64url');
  await User.findOneAndUpdate(
    { email: a.email },
    { name: a.name, email: a.email, passwordHash: await bcrypt.hash(password, 10) },
    { upsert: true },
  );
  setVar(`${a.key}_EMAIL`, a.email);
  setVar(`${a.key}_PASSWORD`, password);
}
// Make the demo admin an admin, keeping any emails already listed.
const admins = new Set(getVar('ADMIN_EMAILS').split(',').map((e) => e.trim()).filter(Boolean));
admins.add(ACCOUNTS[0].email);
setVar('ADMIN_EMAILS', [...admins].join(','));
writeFileSync(ENV, env);
await mongoose.disconnect();
console.log('Demo accounts ready. Their emails and passwords are in server/.env (DEMO_ADMIN_* and DEMO_USER_*).');
console.log('Restart the API (npm run dev) so the admin list is picked up.');
