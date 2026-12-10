import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { createCommentController } from '../src/controllers/comment.controller.js';
import { createRequireAuth } from '../src/middleware/require-auth.js';

function signJwt(payload, secret) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

function createIntegrationApp(prisma) {
  const app = express();
  app.use(express.json());
  const requireAuth = createRequireAuth({ prisma });
  const controller = createCommentController(prisma);
  const router = express.Router();
  router.use(requireAuth);
  router.get('/tasks/:taskId/comments', controller.listComments);
  router.post('/tasks/:taskId/comments', controller.createComment);
  router.patch('/comments/:commentId', controller.editComment);
  router.delete('/comments/:commentId', controller.deleteComment);
  app.use('/api', router);
  return app;
}

function createInMemoryPrisma() {
  const users = {
    'u-author': { id: 'u-author', name: 'Alice', email: 'alice@example.com' },
    'u-admin': { id: 'u-admin', name: 'Carol', email: 'carol@example.com' },
    'u-member': { id: 'u-member', name: 'Bob', email: 'bob@example.com' },
    'u-outsider': { id: 'u-outsider', name: 'Eve', email: 'eve@example.com' }
  };
  const memberships = {
    'u-author:org-1': { userId: 'u-author', organizationId: 'org-1', role: 'MEMBER' },
    'u-admin:org-1': { userId: 'u-admin', organizationId: 'org-1', role: 'ADMIN' },
    'u-member:org-1': { userId: 'u-member', organizationId: 'org-1', role: 'MEMBER' },
    'u-outsider:org-2': { userId: 'u-outsider', organizationId: 'org-2', role: 'ADMIN' }
  };
  const tasks = {
    'task-1': { id: 'task-1', project: { organizationId: 'org-1' } }
  };
  const comments = {
    'c-1': {
      id: 'c-1',
      taskId: 'task-1',
      authorId: 'u-author',
      content: 'Initial comment',
      editedAt: null,
      deletedAt: null,
      deletedById: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      task: tasks['task-1'],
      author: users['u-author']
    }
  };

  return {
    user: {
      async findUnique({ where }) {
        return users[where.id] || null;
      }
    },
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
      async findMany({ where }) {
        return Object.values(comments).filter((c) => c.taskId === where.taskId);
      },
      async findUnique({ where }) {
        return comments[where.id] || null;
      },
      async create({ data }) {
        const id = `c-${Object.keys(comments).length + 1}`;
        const created = {
          id,
          ...data,
          editedAt: null,
          deletedAt: null,
          deletedById: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          task: tasks[data.taskId],
          author: users[data.authorId]
        };
        comments[id] = created;
        return created;
      },
      async update({ where, data }) {
        comments[where.id] = { ...comments[where.id], ...data, updatedAt: new Date() };
        return comments[where.id];
      }
    }
  };
}

test('route integration: cross-tenant attempts, author/admin permissions, and forged headers', async () => {
  process.env.JWT_SECRET = 'integration-secret';
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const prisma = createInMemoryPrisma();
  const app = createIntegrationApp(prisma);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}/api`;

    const authorToken = signJwt({ sub: 'u-author', exp }, 'integration-secret');
    const adminToken = signJwt({ sub: 'u-admin', exp }, 'integration-secret');
    const memberToken = signJwt({ sub: 'u-member', exp }, 'integration-secret');
    const outsiderToken = signJwt({ sub: 'u-outsider', exp }, 'integration-secret');

    // 1. Forged headers without JWT -> 401
    const forgedRes = await fetch(`${base}/tasks/task-1/comments`, {
      headers: { 'x-user-id': 'u-admin', 'x-org-id': 'org-1' }
    });
    assert.equal(forgedRes.status, 401);

    // 2. Cross-tenant outsider (ADMIN of org-2) cannot list, create, edit, or delete in org-1 -> 403
    const outsiderList = await fetch(`${base}/tasks/task-1/comments`, {
      headers: { Authorization: `Bearer ${outsiderToken}` }
    });
    assert.equal(outsiderList.status, 403);

    const outsiderEdit = await fetch(`${base}/comments/c-1`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${outsiderToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Cross-tenant hack' })
    });
    assert.equal(outsiderEdit.status, 403);

    // 3. Author can list, create, and edit their own comment -> 200 / 201
    const listRes = await fetch(`${base}/tasks/task-1/comments`, {
      headers: { Authorization: `Bearer ${authorToken}` }
    });
    assert.equal(listRes.status, 200);

    const createRes = await fetch(`${base}/tasks/task-1/comments`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Second comment' })
    });
    assert.equal(createRes.status, 201);

    const editRes = await fetch(`${base}/comments/c-1`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${authorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'Edited by author' })
    });
    assert.equal(editRes.status, 200);

    // 4. Non-author member cannot edit or delete -> 403
    const memberDelete = await fetch(`${base}/comments/c-1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${memberToken}` }
    });
    assert.equal(memberDelete.status, 403);

    // 5. Org ADMIN can moderate/delete -> 200 with audit fields
    const adminDelete = await fetch(`${base}/comments/c-1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(adminDelete.status, 200);
    const deletedBody = await adminDelete.json();
    assert.equal(deletedBody.data.deletedById, 'u-admin');
    assert.ok(deletedBody.data.deletedAt);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
