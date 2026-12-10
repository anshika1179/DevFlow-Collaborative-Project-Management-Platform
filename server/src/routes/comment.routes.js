import { Router } from 'express';
import { requireAuth } from '../middleware/require-auth.js';
import { createCommentController } from '../controllers/comment.controller.js';

export function createCommentRouter(prisma) {
  const router = Router();
  const controller = createCommentController(prisma);

  router.use(requireAuth);

  router.get('/tasks/:taskId/comments', controller.listComments);
  router.post('/tasks/:taskId/comments', controller.createComment);
  router.patch('/comments/:commentId', controller.editComment);
  router.delete('/comments/:commentId', controller.deleteComment);

  return router;
}

export default createCommentRouter();
