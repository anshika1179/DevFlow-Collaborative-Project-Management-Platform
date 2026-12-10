import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createRequireAuth } from '../src/middleware/require-auth.js';

const secret = 'test-only-secret-with-enough-entropy-123456';

function invoke(middleware, authorization) {
  return new Promise((resolve) => {
    const req = { headers: authorization ? { authorization } : {} };
    const res = {
      statusCode: 200,
      body: null,
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; resolve({ req, res: this }); return this; }
    };
    middleware(req, res, (error) => resolve({ req, res, error }));
  });
}

describe('shared JWT authentication contract', () => {
  it('rejects missing bearer tokens', async () => {
    const result = await invoke(createRequireAuth({ db: {}, getSecret: () => secret }));
    assert.equal(result.res.statusCode, 401);
    assert.equal(result.res.body.code, 'UNAUTHENTICATED');
  });

  it('rejects an undersized signing secret as a server configuration error', async () => {
    const result = await invoke(createRequireAuth({ db: {}, getSecret: () => 'too-short' }), 'Bearer token');
    assert.equal(result.error.statusCode, 500);
    assert.match(result.error.message, /sufficiently strong secret/);
  });

  it('accepts HS256 token with sub and exp and attaches the canonical DB user', async () => {
    const user = { id: 'user-1', name: 'Ada', email: 'ada@example.test', isActive: true };
    const db = { user: { findUnique: async ({ where }) => where.id === user.id ? user : null } };
    const token = jwt.sign({ orgId: 'org-1' }, secret, { algorithm: 'HS256', subject: user.id, expiresIn: '5m' });
    const result = await invoke(createRequireAuth({ db, getSecret: () => secret }), `Bearer ${token}`);
    assert.equal(result.error, undefined);
    assert.deepEqual(result.req.user, { id: user.id, name: user.name, email: user.email, organizationId: 'org-1' });
  });

  it('rejects tokens without an expiration claim', async () => {
    const token = jwt.sign({}, secret, { algorithm: 'HS256', subject: 'user-1' });
    const result = await invoke(createRequireAuth({ db: { user: { findUnique: async () => ({ id: 'user-1' }) } }, getSecret: () => secret }), `Bearer ${token}`);
    assert.equal(result.res.statusCode, 401);
  });

  it('rejects a whitespace-only subject', async () => {
    const token = jwt.sign({}, secret, { algorithm: 'HS256', subject: '   ', expiresIn: '5m' });
    const result = await invoke(createRequireAuth({ db: { user: { findUnique: async () => ({ id: '   ' }) } }, getSecret: () => secret }), `Bearer ${token}`);
    assert.equal(result.res.statusCode, 401);
  });

  it('rejects tokens signed with an algorithm other than HS256', async () => {
    const token = jwt.sign({}, secret, { algorithm: 'HS384', subject: 'user-1', expiresIn: '5m' });
    const result = await invoke(createRequireAuth({ db: { user: { findUnique: async () => ({ id: 'user-1' }) } }, getSecret: () => secret }), `Bearer ${token}`);
    assert.equal(result.res.statusCode, 401);
  });

  it('rejects a deactivated account even when its JWT is valid', async () => {
    const token = jwt.sign({}, secret, { algorithm: 'HS256', subject: 'user-1', expiresIn: '5m' });
    const db = { user: { findUnique: async () => ({ id: 'user-1', isActive: false }) } };
    const result = await invoke(createRequireAuth({ db, getSecret: () => secret }), `Bearer ${token}`);
    assert.equal(result.res.statusCode, 401);
    assert.match(result.res.body.message, /deactivated/i);
  });

  it('rejects a valid token for a user that no longer exists', async () => {
    const token = jwt.sign({}, secret, { algorithm: 'HS256', subject: 'missing-user', expiresIn: '5m' });
    const db = { user: { findUnique: async () => null } };
    const result = await invoke(createRequireAuth({ db, getSecret: () => secret }), `Bearer ${token}`);
    assert.equal(result.res.statusCode, 401);
  });

  it('allows database failures to reach the shared error handler', async () => {
    const token = jwt.sign({}, secret, { algorithm: 'HS256', subject: 'user-1', expiresIn: '5m' });
    const db = { user: { findUnique: async () => { throw new Error('database unavailable'); } } };
    const result = await invoke(createRequireAuth({ db, getSecret: () => secret }), `Bearer ${token}`);
    assert.match(result.error.message, /database unavailable/);
  });
});
