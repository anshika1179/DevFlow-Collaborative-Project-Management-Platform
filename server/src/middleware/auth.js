export function requireAuth(req, res, next) {
  const userId = req.user?.id || req.header('x-user-id');
  const organizationId = req.user?.organizationId || req.header('x-org-id');

  if (!userId || !organizationId) {
    return res.status(401).json({
      success: false,
      message: 'Authentication and organization context required'
    });
  }

  req.user = { id: userId, organizationId };
  return next();
}
