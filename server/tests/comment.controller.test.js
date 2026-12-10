import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createCommentController } from '../src/controllers/comment.controller.js';
import { createRequireAuth } from '../src/middleware/require-auth.js';

function signTestJwt(payload, secret) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
}

function createMockPrisma({
  memberships = {},
  comments = {},
  tasks = {}
} = {}) {
  return {
    membership: {
      async findUnique({ where }) {
        const key = `${where.userId_organizationId.userId}:${where.userId_organizationId.organizationId}`;
        return memberships[key] || null;
      }
    },
    task: {
      async findUnique({ where }) {
        return tasks[where.id] || null;
      }
    },
    comment: {
      async findUnique({ where }) {
        return comments[where.id] || null;
      },
      async update({ where, data }) {
        const existing = comments[where.id];
        const updated = { ...existing, ...data };
        comments[where.id] = updated;
        return updated;
      }
    }
  };
}

test('requireAuth returns 401 when Bearer token is missing', async () => {
  const requireAuth = createRequireAuth({ prisma: {} });
  const req = { header: () => undefined };
  const res = createMockRes();
  let nextCalled = false;
  await requireAuth(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
  assert.equal(res.body.success, false);
});

test('requireAuth rejects forged x-user-id and x-org-id headers without a valid JWT', async () => {
  const requireAuth = createRequireAuth({ prisma: {} });
  const req = {
    header: (name) => {
      if (name === 'x-user-id') return 'forged-admin';
      if (name === 'x-org-id') return 'forged-org';
      return undefined;
    }
  };
  const res = createMockRes();
  let nextCalled = false;
  await requireAuth(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
});

test('requireAuth rejects JWT missing exp claim with 401', async () => {
  process.env.JWT_SECRET = 'test-secret-key';
  const requireAuth = createRequireAuth({ prisma: {} });
  const token = signTestJwt({ sub: 'u-1' }, 'test-secret-key');
  const req = {
    header: (name) => (name.toLowerCase() === 'authorization' ? `Bearer ${token}` : undefined)
  };
  const res = createMockRes();
  let nextCalled = false;
  await requireAuth(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
});

test('requireAuth rejects tampered JWT with 401', async () => {
  process.env.JWT_SECRET = 'test-secret-key';
  const requireAuth = createRequireAuth({ prisma: {} });
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = signTestJwt({ sub: 'u-1', exp }, 'wrong-secret');
  const req = {
    header: (name) => (name.toLowerCase() === 'authorization' ? `Bearer ${token}` : undefined)
  };
  const res = createMockRes();
  let nextCalled = false;
  await requireAuth(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
});

test('requireAuth reloads user from DB, exposes { id, name, email }, and ignores forged headers', async () => {
  process.env.JWT_SECRET = 'test-secret-key';
  const requireAuth = createRequireAuth({
    prisma: {
      user: {
        async findUnique({ where }) {
          return where.id === 'u-verified'
            ? { id: 'u-verified', name: 'Alice Chen', email: 'alice@example.com' }
            : null;
        }
      }
    }
  });
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = signTestJwt({ sub: 'u-verified', exp }, 'test-secret-key');
  const req = {
    header: (name) => {
      const lower = name.toLowerCase();
      if (lower === 'authorization') return `Bearer ${token}`;
      if (lower === 'x-user-id') return 'forged-user';
      if (lower === 'x-org-id') return 'forged-org';
      return undefined;
    }
  };
  const res = createMockRes();
  let nextCalled = false;
  await requireAuth(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  assert.deepEqual(req.user, {
    id: 'u-verified',
    name: 'Alice Chen',
    email: 'alice@example.com'
  });
});

test('injected testAuthenticator is disabled outside NODE_ENV=test', async () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const prodAuth = createRequireAuth({
    prisma: {},
    testAuthenticator: () => ({ id: 'test-u', name: 'Test', email: 't@example.com' })
  });
  const req = { header: () => undefined };
  const res = createMockRes();
  let nextCalled = false;
  await prodAuth(req, res, () => {
    nextCalled = true;
  });
  process.env.NODE_ENV = prevEnv;
  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 401);
});

test('editComment derives organization from task when req.user.organizationId is omitted', async () => {
  const prisma = createMockPrisma({
    memberships: { 'u-1:org-1': { userId: 'u-1', organizationId: 'org-1', role: 'MEMBER' } },
    comments: {
      'c-1': {
        id: 'c-1',
        authorId: 'u-1',
        content: 'Original',
        deletedAt: null,
        task: { project: { organizationId: 'org-1' } }
      }
    }
  });
  const controller = createCommentController(prisma);
  const req = {
    params: { commentId: 'c-1' },
    user: { id: 'u-1', name: 'Alice', email: 'alice@example.com' },
    body: { content: 'Multi-org edit' }
  };
  const res = createMockRes();
  await controller.editComment(req, res, (err) => {
    throw err;
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.content, 'Multi-org edit');
});

test('editComment rejects empty content with 400', async () => {
  const prisma = createMockPrisma();
  const controller = createCommentController(prisma);
  const req = {
    params: { commentId: 'c-1' },
    user: { id: 'u-1', organizationId: 'org-1' },
    body: { content: '   ' }
  };
  const res = createMockRes();
  await controller.editComment(req, res, (err) => {
    throw err;
  });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.success, false);
});

test('editComment allows author to edit and sets editedAt', async () => {
  const prisma = createMockPrisma({
    memberships: { 'u-1:org-1': { userId: 'u-1', organizationId: 'org-1', role: 'MEMBER' } },
    comments: {
      'c-1': {
        id: 'c-1',
        authorId: 'u-1',
        content: 'Original',
        deletedAt: null,
        task: { project: { organizationId: 'org-1' } }
      }
    }
  });
  const controller = createCommentController(prisma);
  const req = {
    params: { commentId: 'c-1' },
    user: { id: 'u-1', organizationId: 'org-1' },
    body: { content: 'Updated content' }
  };
  const res = createMockRes();
  await controller.editComment(req, res, (err) => {
    throw err;
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.content, 'Updated content');
  assert.ok(res.body.data.editedAt instanceof Date);
});

test('editComment forbids non-author with 403', async () => {
  const prisma = createMockPrisma({
    memberships: { 'u-2:org-1': { userId: 'u-2', organizationId: 'org-1', role: 'MEMBER' } },
    comments: {
      'c-1': {
        id: 'c-1',
        authorId: 'u-1',
        content: 'Original',
        deletedAt: null,
        task: { project: { organizationId: 'org-1' } }
      }
    }
  });
  const controller = createCommentController(prisma);
  const req = {
    params: { commentId: 'c-1' },
    user: { id: 'u-2', organizationId: 'org-1' },
    body: { content: 'Hijacked' }
  };
  const res = createMockRes();
  await controller.editComment(req, res, (err) => {
    throw err;
  });
  assert.equal(res.statusCode, 403);
});

test('editComment enforces tenant isolation (404 for other org)', async () => {
  const prisma = createMockPrisma({
    memberships: { 'u-1:org-2': { userId: 'u-1', organizationId: 'org-2', role: 'ADMIN' } },
    comments: {
      'c-1': {
        id: 'c-1',
        authorId: 'u-1',
        content: 'Original',
        deletedAt: null,
        task: { project: { organizationId: 'org-1' } }
      }
    }
  });
  const controller = createCommentController(prisma);
  const req = {
    params: { commentId: 'c-1' },
    user: { id: 'u-1', organizationId: 'org-2' },
    body: { content: 'Cross-tenant edit' }
  };
  const res = createMockRes();
  await controller.editComment(req, res, (err) => {
    throw err;
  });
  assert.equal(res.statusCode, 404);
});

test('deleteComment allows author to soft-delete and preserves audit fields', async () => {
  const prisma = createMockPrisma({
    memberships: { 'u-1:org-1': { userId: 'u-1', organizationId: 'org-1', role: 'MEMBER' } },
    comments: {
      'c-1': {
        id: 'c-1',
        authorId: 'u-1',
        content: 'To delete',
        deletedAt: null,
        task: { project: { organizationId: 'org-1' } }
      }
    }
  });
  const controller = createCommentController(prisma);
  const req = {
    params: { commentId: 'c-1' },
    user: { id: 'u-1', organizationId: 'org-1' }
  };
  const res = createMockRes();
  await controller.deleteComment(req, res, (err) => {
    throw err;
  });
  assert.equal(res.statusCode, 200);
  assert.ok(res.body.data.deletedAt instanceof Date);
  assert.equal(res.body.data.deletedById, 'u-1');
});

test('deleteComment allows ADMIN to moderate and delete another user comment', async () => {
  const prisma = createMockPrisma({
    memberships: { 'u-admin:org-1': { userId: 'u-admin', organizationId: 'org-1', role: 'ADMIN' } },
    comments: {
      'c-1': {
        id: 'c-1',
        authorId: 'u-1',
        content: 'Inappropriate comment',
        deletedAt: null,
        task: { project: { organizationId: 'org-1' } }
      }
    }
  });
  const controller = createCommentController(prisma);
  const req = {
    params: { commentId: 'c-1' },
    user: { id: 'u-admin', organizationId: 'org-1' }
  };
  const res = createMockRes();
  await controller.deleteComment(req, res, (err) => {
    throw err;
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.deletedById, 'u-admin');
});

test('deleteComment forbids non-author MEMBER with 403', async () => {
  const prisma = createMockPrisma({
    memberships: { 'u-2:org-1': { userId: 'u-2', organizationId: 'org-1', role: 'MEMBER' } },
    comments: {
      'c-1': {
        id: 'c-1',
        authorId: 'u-1',
        content: 'Protected',
        deletedAt: null,
        task: { project: { organizationId: 'org-1' } }
      }
    }
  });
  const controller = createCommentController(prisma);
  const req = {
    params: { commentId: 'c-1' },
    user: { id: 'u-2', organizationId: 'org-1' }
  };
  const res = createMockRes();
  await controller.deleteComment(req, res, (err) => {
    throw err;
  });
  assert.equal(res.statusCode, 403);
});

test('deleteComment returns 404 when comment is already soft-deleted', async () => {
  const prisma = createMockPrisma({
    memberships: { 'u-1:org-1': { userId: 'u-1', organizationId: 'org-1', role: 'MEMBER' } },
    comments: {
      'c-1': {
        id: 'c-1',
        authorId: 'u-1',
        content: 'Already gone',
        deletedAt: new Date(),
        task: { project: { organizationId: 'org-1' } }
      }
    }
  });
  const controller = createCommentController(prisma);
  const req = {
    params: { commentId: 'c-1' },
    user: { id: 'u-1', organizationId: 'org-1' }
  };
  const res = createMockRes();
  await controller.deleteComment(req, res, (err) => {
    throw err;
  });
  assert.equal(res.statusCode, 404);
});
