
const REQUEST_PARTS = ['body', 'params', 'query'];

export function validateRequest(schemas = {}) {
  return function requestValidationMiddleware(req, res, next) {
    const errors = [];
    const validated = {};

    for (const part of REQUEST_PARTS) {
      const schema = schemas[part];

      if (!schema) continue;

      const result = schema.safeParse(req[part]);

      if (!result.success) {
        errors.push(
          ...result.error.issues.map((issue) => ({
            field: [part, ...issue.path].join('.'),
            message: issue.message,
            code: issue.code
          }))
        );
      } else {
        validated[part] = result.data;
      }
    }

    if (errors.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors
      });
    }

    req.validated = {
      ...(req.validated || {}),
      ...validated
    };

    return next();
  };
}
