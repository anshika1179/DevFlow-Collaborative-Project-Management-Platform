import express from 'express';
import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { validateRequest } from './validate-request.js';

function createResponse() {
  return {
    statusCode: 200,
    body: null,

    status(code) {
      this.statusCode = code;
      return this;
    },

    json(data) {
      this.body = data;
      return this;
    }
  };
}

function executeMiddleware(schemas, request) {
  const response = createResponse();
  let nextCalled = false;

  const next = () => {
    nextCalled = true;
  };

  validateRequest(schemas)(request, response, next);

  return { response, nextCalled };
}

test('allows a valid request and stores parsed data', () => {
  const request = {
    body: { title: '  DevFlow  ' },
    params: { taskId: '123' },
    query: { page: '2' }
  };

  const { response, nextCalled } = executeMiddleware(
    {
      body: z.object({
        title: z.string().trim()
      }),
      params: z.object({
        taskId: z.string()
      }),
      query: z.object({
        page: z.coerce.number().int()
      })
    },
    request
  );

  assert.equal(nextCalled, true);
  assert.equal(response.body, null);

  assert.deepEqual(request.validated, {
    body: { title: 'DevFlow' },
    params: { taskId: '123' },
    query: { page: 2 }
  });
});

test('rejects invalid request body', () => {
  const request = {
    body: { title: 123 },
    params: {},
    query: {}
  };

  const { response, nextCalled } = executeMiddleware(
    {
      body: z.object({
        title: z.string()
      })
    },
    request
  );

  assert.equal(nextCalled, false);
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.success, false);
  assert.equal(response.body.message, 'Validation failed');
  assert.equal(response.body.errors[0].field, 'body.title');
});

test('rejects invalid request parameters', () => {
  const request = {
    body: {},
    params: { taskId: 123 },
    query: {}
  };

  const { response, nextCalled } = executeMiddleware(
    {
      params: z.object({
        taskId: z.string()
      })
    },
    request
  );

  assert.equal(nextCalled, false);
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.errors[0].field, 'params.taskId');
});

test('rejects invalid query parameters', () => {
  const request = {
    body: {},
    params: {},
    query: { page: 'invalid' }
  };

  const { response, nextCalled } = executeMiddleware(
    {
      query: z.object({
        page: z.coerce.number().int()
      })
    },
    request
  );

  assert.equal(nextCalled, false);
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.errors[0].field, 'query.page');
});

test('returns all validation errors across request parts', () => {
  const request = {
    body: { title: 123 },
    params: { taskId: 456 },
    query: { page: 'invalid' }
  };

  const { response, nextCalled } = executeMiddleware(
    {
      body: z.object({ title: z.string() }),
      params: z.object({ taskId: z.string() }),
      query: z.object({ page: z.coerce.number() })
    },
    request
  );

  assert.equal(nextCalled, false);
  assert.equal(response.statusCode, 400);

  assert.deepEqual(
    response.body.errors.map((error) => error.field),
    ['body.title', 'params.taskId', 'query.page']
  );
});

test('allows requests when no schemas are provided', () => {
  const request = {
    body: {},
    params: {},
    query: {}
  };

  const { response, nextCalled } = executeMiddleware({}, request);

  assert.equal(nextCalled, true);
  assert.equal(response.body, null);
});

test('validates only the request parts with supplied schemas', () => {
  const request = {
    body: { title: 'Valid task' },
    params: { taskId: 123 },
    query: {}
  };

  const { response, nextCalled } = executeMiddleware(
    {
      body: z.object({
        title: z.string()
      })
    },
    request
  );

  assert.equal(nextCalled, true);
  assert.equal(response.body, null);
});

test('integrates with Express and validates real HTTP requests', async () => {
  const app = express();
  app.use(express.json());

  let controllerCalls = 0;

  app.post(
    '/tasks/:taskId',
    validateRequest({
      body: z.object({
        title: z.string().trim().min(3)
      }),
      params: z.object({
        taskId: z.string()
      }),
      query: z.object({
        page: z.coerce.number().int().positive()
      })
    }),
    (req, res) => {
      controllerCalls++;

      res.json({
        success: true,
        data: req.validated
      });
    }
  );

  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));

  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // Valid request
    const validResponse = await fetch(
      `${baseUrl}/tasks/123?page=2`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '  DevFlow Task  ' })
      }
    );

    const validData = await validResponse.json();

    assert.equal(validResponse.status, 200);
    assert.equal(validData.success, true);
    assert.equal(validData.data.body.title, 'DevFlow Task');
    assert.equal(validData.data.query.page, 2);
    assert.equal(controllerCalls, 1);

    // Invalid request
    const invalidResponse = await fetch(
      `${baseUrl}/tasks/123?page=invalid`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'x' })
      }
    );

    const invalidData = await invalidResponse.json();

    assert.equal(invalidResponse.status, 400);
    assert.equal(invalidData.success, false);
    assert.equal(invalidData.message, 'Validation failed');
    assert.ok(invalidData.errors.length >= 2);

    // Invalid request must never reach the controller
    assert.equal(controllerCalls, 1);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
