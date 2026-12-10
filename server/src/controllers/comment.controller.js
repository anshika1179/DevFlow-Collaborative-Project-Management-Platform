import { z } from 'zod';
import { prisma as defaultPrisma } from '../config/database.js';

const commentContentSchema = z.object({
  content: z
    .string({ required_error: 'Comment content is required' })
    .trim()
    .min(1, 'Comment content cannot be empty')
    .max(2000, 'Comment content must be at most 2000 characters')
});

function formatComment(comment) {
  if (comment.deletedAt) {
    return {
      id: comment.id,
      taskId: comment.taskId,
      authorId: comment.authorId,
      author: comment.author ?? null,
      content: null,
      editedAt: comment.editedAt,
      deletedAt: comment.deletedAt,
      deletedById: comment.deletedById,
      createdAt: comment.createdAt,
      updatedAt: comment.updatedAt
    };
  }
  return comment;
}

export function createCommentController(prisma = defaultPrisma) {
  async function getMembership(userId, organizationId) {
    return prisma.membership.findUnique({
      where: {
        userId_organizationId: { userId, organizationId }
      }
    });
  }

  function isScopedOut(userOrgId, targetOrgId) {
    return Boolean(userOrgId && userOrgId !== targetOrgId);
  }

  async function listComments(req, res, next) {
    try {
      const { taskId } = req.params;
      const { id: userId, organizationId: scopedOrgId } = req.user;

      const task = await prisma.task.findUnique({
        where: { id: taskId },
        include: { project: { select: { organizationId: true } } }
      });

      if (!task || isScopedOut(scopedOrgId, task.project.organizationId)) {
        return res.status(404).json({ success: false, message: 'Task not found' });
      }

      const membership = await getMembership(userId, task.project.organizationId);
      if (!membership) {
        return res.status(403).json({ success: false, message: 'Forbidden: not a member of this organization' });
      }

      const comments = await prisma.comment.findMany({
        where: { taskId },
        orderBy: { createdAt: 'asc' },
        include: {
          author: { select: { id: true, name: true, email: true } }
        }
      });

      return res.json({
        success: true,
        data: comments.map(formatComment)
      });
    } catch (err) {
      return next(err);
    }
  }

  async function createComment(req, res, next) {
    try {
      const { taskId } = req.params;
      const { id: userId, organizationId: scopedOrgId } = req.user;

      const parsed = commentContentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: parsed.error.issues[0]?.message || 'Invalid comment input'
        });
      }

      const task = await prisma.task.findUnique({
        where: { id: taskId },
        include: { project: { select: { organizationId: true } } }
      });

      if (!task || isScopedOut(scopedOrgId, task.project.organizationId)) {
        return res.status(404).json({ success: false, message: 'Task not found' });
      }

      const membership = await getMembership(userId, task.project.organizationId);
      if (!membership) {
        return res.status(403).json({ success: false, message: 'Forbidden: not a member of this organization' });
      }

      const comment = await prisma.comment.create({
        data: {
          taskId,
          authorId: userId,
          content: parsed.data.content
        },
        include: {
          author: { select: { id: true, name: true, email: true } }
        }
      });

      return res.status(201).json({ success: true, data: comment });
    } catch (err) {
      return next(err);
    }
  }

  async function editComment(req, res, next) {
    try {
      const { commentId } = req.params;
      const { id: userId, organizationId: scopedOrgId } = req.user;

      const parsed = commentContentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: parsed.error.issues[0]?.message || 'Invalid comment input'
        });
      }

      const existing = await prisma.comment.findUnique({
        where: { id: commentId },
        include: {
          task: {
            include: { project: { select: { organizationId: true } } }
          }
        }
      });

      if (!existing || existing.deletedAt || isScopedOut(scopedOrgId, existing.task.project.organizationId)) {
        return res.status(404).json({ success: false, message: 'Comment not found' });
      }

      const membership = await getMembership(userId, existing.task.project.organizationId);
      if (!membership) {
        return res.status(403).json({ success: false, message: 'Forbidden: not a member of this organization' });
      }

      if (existing.authorId !== userId) {
        return res.status(403).json({ success: false, message: 'Forbidden: only the comment author can edit' });
      }

      const updated = await prisma.comment.update({
        where: { id: commentId },
        data: {
          content: parsed.data.content,
          editedAt: new Date()
        },
        include: {
          author: { select: { id: true, name: true, email: true } }
        }
      });

      return res.json({ success: true, data: updated });
    } catch (err) {
      return next(err);
    }
  }

  async function deleteComment(req, res, next) {
    try {
      const { commentId } = req.params;
      const { id: userId, organizationId: scopedOrgId } = req.user;

      const existing = await prisma.comment.findUnique({
        where: { id: commentId },
        include: {
          task: {
            include: { project: { select: { organizationId: true } } }
          }
        }
      });

      if (!existing || existing.deletedAt || isScopedOut(scopedOrgId, existing.task.project.organizationId)) {
        return res.status(404).json({ success: false, message: 'Comment not found' });
      }

      const membership = await getMembership(userId, existing.task.project.organizationId);
      if (!membership) {
        return res.status(403).json({ success: false, message: 'Forbidden: not a member of this organization' });
      }

      const isAuthor = existing.authorId === userId;
      const isAdmin = membership.role === 'ADMIN';

      if (!isAuthor && !isAdmin) {
        return res.status(403).json({
          success: false,
          message: 'Forbidden: only the comment author or an organization admin can delete'
        });
      }

      const deleted = await prisma.comment.update({
        where: { id: commentId },
        data: {
          deletedAt: new Date(),
          deletedById: userId
        }
      });

      return res.json({
        success: true,
        data: {
          id: deleted.id,
          deletedAt: deleted.deletedAt,
          deletedById: deleted.deletedById
        }
      });
    } catch (err) {
      return next(err);
    }
  }

  return {
    listComments,
    createComment,
    editComment,
    deleteComment
  };
}
