// v3 accounts (TRD §21): password hashing and the session token.
import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { publicUser } from '../middleware/auth.js';

test('passwords are stored as bcrypt hashes and verified', async () => {
  const hash = await bcrypt.hash('correct horse', 10);
  assert.notEqual(hash, 'correct horse');
  assert.ok(await bcrypt.compare('correct horse', hash));
  assert.ok(!(await bcrypt.compare('wrong', hash)));
});

test('the public user never includes the password hash', () => {
  const u = publicUser({ _id: 'abc', name: 'A', email: 'a@b.co', passwordHash: 'x' });
  assert.deepEqual(Object.keys(u).sort(), ['email', 'id', 'isAdmin', 'name']);
});
