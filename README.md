# DevFlow — Collaborative Project Management Platform

A student-built project management SaaS using **React + Node.js + Express + PostgreSQL**.

## Monorepo
- `client/`: React + Vite frontend
- `server/`: Express API using MVC-style modules
- `docs/`: architecture, setup, [environment configuration](docs/ENVIRONMENT.md), [pagination](docs/PAGINATION.md), and contribution guides
- `docker-compose.yml`: local PostgreSQL

## Prerequisites
Node.js 20+, npm 10+, Docker Desktop (recommended).

## Quick start
1. Copy `server/.env.example` to `server/.env` (see [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) for variable details and production requirements).
2. Start PostgreSQL: `docker compose up -d`.
3. Install dependencies: `npm install`.
4. Generate Prisma client and migrate: `npm run db:generate && npm run db:migrate`.
5. Start both apps: `npm run dev`.

Frontend: http://localhost:5173  
API: http://localhost:5000/api  
Health: http://localhost:5000/api/health

## Student contribution
Read [CONTRIBUTING.md](CONTRIBUTING.md), choose an open issue, wait for assignment, create a feature branch, and submit a pull request referencing the issue. Do not work on an issue assigned to another student.

## Project status
This repository contains the initial working foundation. Features are intentionally divided into GitHub issues for student implementation.


## Comments API (Issue #61)
- `GET /api/tasks/:taskId/comments` — List comments for a task (tenant-isolated).
- `POST /api/tasks/:taskId/comments` — Create a new comment on a task.
- `PATCH /api/comments/:commentId` — Edit a comment (author only; sets `editedAt`).
- `DELETE /api/comments/:commentId` — Soft-delete a comment (author or organization `ADMIN`; sets `deletedAt` and `deletedById` to preserve audit history).

### Edge cases & authorization
- Requests without a valid `Authorization: Bearer <token>` JWT return `401` (client-supplied `x-user-id` / `x-org-id` headers are ignored/rejected).
- Cross-organization access returns `404` (tenant isolation).
- Non-author edits and non-author, non-admin deletes return `403`.
- Empty or >2000-character comment content returns `400`.
- Editing or deleting an already soft-deleted comment returns `404`.
