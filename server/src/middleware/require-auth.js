import crypto from 'node:crypto';
import { prisma as defaultPrisma } from '../config/database.js';

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(str.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function verifyHs256Jwt(token, secret) {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, signatureB64] = parts;
  try {
    const header = JSON.parse(base64UrlDecode(headerB64));
    if (header.alg !== 'HS256') return null;

    const expectedSig = crypto
      .createHmac('sha256', secret)
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');

    const sigBuf = Buffer.from(signatureB64);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    const payload = JSON.parse(base64UrlDecode(payloadB64));
    if (!payload.sub || typeof payload.exp !== 'number') {
      return null;
    }
    if (Date.now() >= payload.exp * 1000) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function createRequireAuth({ prisma = defaultPrisma, testAuthenticator } = {}) {
  return async function requireAuth(req, res, next) {
    try {
      if (process.env.NODE_ENV === 'test' && typeof testAuthenticator === 'function') {
        const testUser = testAuthenticator(req);
        if (testUser?.id) {
          req.user = testUser;
          return next();
        }
      }

      const authHeader = req.header('authorization') || '';
      const match = authHeader.match(/^Bearer\s+(.+)$/i);
      if (!match) {
        return res.status(401).json({
          success: false,
          message: 'Authentication required: missing Bearer token'
        });
      }

      const secret = process.env.JWT_SECRET;
      if (!secret) {
        return res.status(500).json({
          success: false,
          message: 'Server authentication is not configured'
        });
      }

      const payload = verifyHs256Jwt(match[1], secret);
      if (!payload) {
        return res.status(401).json({
          success: false,
          message: 'Invalid or expired authentication token'
        });
      }

      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, name: true, email: true }
      });

      if (!user) {
        return res.status(401).json({
          success: false,
          message: 'Authenticated user not found'
        });
      }

      req.user = {
        id: user.id,
        name: user.name,
        email: user.email,
        ...(payload.orgId ? { organizationId: payload.orgId } : {})
      };

      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export const requireAuth = createRequireAuth();
