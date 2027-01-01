import { createHash } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';

const RATE_LIMIT_MESSAGE = {
  error: { code: 'rate_limited', message: 'Muitas tentativas. Tente novamente mais tarde.' },
};

export function normalizedLoginUsername(req) {
  const raw = req.body?.username;
  if (typeof raw !== 'string') return null;
  const username = raw.trim().toLowerCase();
  if (!username || username.length > 32) return null;
  return username;
}

export function createLoginRateLimiters({
  windowMs = 15 * 60 * 1000,
  accountLimit = 5,
  coarseLimit = 120,
} = {}) {
  const common = {
    windowMs,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: RATE_LIMIT_MESSAGE,
    skipSuccessfulRequests: true,
  };

  const coarse = rateLimit({
    ...common,
    limit: coarseLimit,
  });

  const account = rateLimit({
    ...common,
    limit: accountLimit,
    keyGenerator: (req) => {
      const username = normalizedLoginUsername(req) ?? 'invalid';
      const accountKey = createHash('sha256').update(username).digest('hex');
      return `login-account:${accountKey}`;
    },
    skip: (req) => normalizedLoginUsername(req) === null,
  });

  return { coarse, account };
}
