import crypto from 'node:crypto';

function base64UrlDecode(str) {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(str.length / 4) * 4, '=');
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function verifySignedJwt(token, secret) {
  if (!token || !secret) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, signatureB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64url');

  const sigBuf = Buffer.from(signatureB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(base64UrlDecode(payloadB64));
    if (payload.exp && Date.now() >= payload.exp * 1000) {
      return null;
    }
    if (!payload.sub || !payload.orgId) {
      return null;
    }
    return { id: payload.sub, organizationId: payload.orgId };
  } catch {
    return null;
  }
}

export function createAuthMiddleware({ testAuthenticator } = {}) {
  return function requireAuth(req, res, next) {
    // Test-only injected authenticator, strictly disabled outside NODE_ENV === 'test'
    if (process.env.NODE_ENV === 'test' && typeof testAuthenticator === 'function') {
      const testUser = testAuthenticator(req);
      if (testUser?.id && testUser?.organizationId) {
        req.user = { id: testUser.id, organizationId: testUser.organizationId };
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

    const verified = verifySignedJwt(match[1], secret);
    if (!verified) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired authentication token'
      });
    }

    req.user = verified;
    return next();
  };
}

export const requireAuth = createAuthMiddleware();
