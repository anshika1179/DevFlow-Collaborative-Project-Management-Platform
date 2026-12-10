import { env } from './config/env.js';
import app from './app.js';
import { prisma } from './config/database.js';
const server = app.listen(env.port, () => console.log(`DevFlow API listening on http://localhost:${env.port}`));
async function shutdown(signal) {
  console.log(`${signal} received. Shutting down gracefully...`);
  server.close(async () => { await prisma.$disconnect(); process.exit(0); });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
