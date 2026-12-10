import { z } from 'zod';

const VALID_NODE_ENVS = ['development', 'test', 'production'];
const DURATION_PATTERN = /^[1-9]\d*[smhdw]?$/;
const PLACEHOLDER_SECRET_PATTERNS = [
  /^replace_this_/i,
  /changeme/i,
  /your[_-]?secret/i,
  /default[_-]?secret/i,
  /jwt[_-]?secret/i,
  /secret[_-]?key/i,
  /password/i,
  /0123456789/,
  /qwerty/i,
];

function emptyToUndefined(value) {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

function isLocalHostname(hostname) {
  const normalized = hostname.toLowerCase();
  return (
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '[::1]' ||
    normalized === '0.0.0.0'
  );
}

function isValidHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function parsePostgresUrl(value) {
  try {
    const parsed = new URL(value);
    const isPostgres = parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:';
    const hasDbName = parsed.pathname.length > 1;
    if (!isPostgres || !parsed.hostname || !hasDbName) return null;
    return parsed;
  } catch {
    return null;
  }
}

function getJwtSecretError(secret, isProduction) {
  if (secret.trim().length !== secret.length) {
    return 'must not start or end with whitespace';
  }
  if (secret.length < 32) {
    return 'must contain at least 32 characters';
  }
  if (new Set(secret).size < 8) {
    return 'is too repetitive; use a high-entropy random secret';
  }

  const matchedWeakPattern = PLACEHOLDER_SECRET_PATTERNS.some((pattern) => {
    if (!isProduction && pattern.source === '^replace_this_') return false;
    return pattern.test(secret);
  });
  if (matchedWeakPattern) {
    return 'must not use a placeholder or predictable value';
  }

  return null;
}

/**
 * Validates and normalizes server environment variables without exposing secret values.
 * @param {Record<string, string | undefined>} [rawEnv=process.env]
 * @returns {{
 *   nodeEnv: 'development' | 'test' | 'production',
 *   port: number,
 *   clientUrl: string,
 *   databaseUrl: string,
 *   jwtSecret: string,
 *   jwtExpiresIn: string
 * }}
 */
export function validateEnv(rawEnv = process.env) {
  const normalizedInput = {
    NODE_ENV: emptyToUndefined(rawEnv.NODE_ENV),
    PORT: emptyToUndefined(rawEnv.PORT),
    CLIENT_URL: emptyToUndefined(rawEnv.CLIENT_URL),
    DATABASE_URL: emptyToUndefined(rawEnv.DATABASE_URL),
    JWT_SECRET:
      typeof rawEnv.JWT_SECRET === 'string' && rawEnv.JWT_SECRET.trim().length === 0
        ? undefined
        : rawEnv.JWT_SECRET,
    JWT_EXPIRES_IN: emptyToUndefined(rawEnv.JWT_EXPIRES_IN),
  };

  const isProduction = normalizedInput.NODE_ENV === 'production';

  const schema = z.object({
    NODE_ENV: z
      .string()
      .default('development')
      .refine((val) => VALID_NODE_ENVS.includes(val), {
        message: `must be one of: ${VALID_NODE_ENVS.join(', ')}`,
      }),
    PORT: z
      .string()
      .default('5000')
      .refine((val) => /^\d+$/.test(val.trim()), {
        message: 'must be an integer between 1 and 65535',
      })
      .transform((val) => Number(val.trim()))
      .refine((num) => Number.isInteger(num) && num >= 1 && num <= 65535, {
        message: 'must be an integer between 1 and 65535',
      }),
    CLIENT_URL: z
      .string()
      .optional()
      .superRefine((val, ctx) => {
        if (!val) {
          if (isProduction) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'is required in production',
            });
          }
          return;
        }
        if (!isValidHttpUrl(val)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'must be a valid http:// or https:// URL',
          });
          return;
        }
        if (isProduction && isLocalHostname(new URL(val).hostname)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'must not point to localhost or a loopback address in production',
          });
        }
      }),
    DATABASE_URL: z
      .string({ required_error: 'is required' })
      .min(1, 'is required')
      .superRefine((val, ctx) => {
        const parsedDbUrl = parsePostgresUrl(val);
        if (!parsedDbUrl) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'must be a valid PostgreSQL connection URL (postgresql://...)',
          });
          return;
        }
        if (isProduction && parsedDbUrl.password === 'devflow_local_password') {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'must not use the local development password in production',
          });
        }
      }),
    JWT_SECRET: z
      .string({ required_error: 'is required' })
      .min(1, 'is required')
      .superRefine((val, ctx) => {
        const secretError = getJwtSecretError(val, isProduction);
        if (secretError) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: secretError,
          });
        }
      }),
    JWT_EXPIRES_IN: z
      .string()
      .default('1d')
      .refine((val) => DURATION_PATTERN.test(val.trim()), {
        message: 'must be a positive duration (e.g. 15m, 1d, 7d) or seconds',
      })
      .transform((val) => val.trim()),
  });

  const result = schema.safeParse(normalizedInput);

  if (!result.success) {
    // Format strictly as "<VAR_NAME>: <reason>" so secret values are never echoed.
    const seen = new Set();
    const lines = [];
    for (const issue of result.error.issues) {
      const key = String(issue.path[0] || 'ENVIRONMENT');
      const entry = `- ${key}: ${issue.message}`;
      if (!seen.has(entry)) {
        seen.add(entry);
        lines.push(entry);
      }
    }
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }

  return {
    nodeEnv: result.data.NODE_ENV,
    port: result.data.PORT,
    clientUrl: result.data.CLIENT_URL ?? 'http://localhost:5173',
    databaseUrl: result.data.DATABASE_URL,
    jwtSecret: result.data.JWT_SECRET,
    jwtExpiresIn: result.data.JWT_EXPIRES_IN,
  };
}
