const { logger } = require('./logger');

function validateAndNormalizeEnv(env = process.env) {
  if (!env.JWT_SECRET) {
    // With a known secret anyone could sign in as anyone, so never run in public without one.
    if (env.NODE_ENV === 'production') throw new Error('JWT_SECRET must be set in production');
    env.JWT_SECRET = 'dev-insecure-secret-change-me';
    logger.warn('JWT_SECRET not set. Using an insecure development default.');
  }
  if (!env.DATABASE_URL && !env.DB_HOST) {
    logger.warn('No database configured. Set DATABASE_URL, or DB_HOST and the other DB_* values.');
  }
  if (!env.HF_API_TOKEN) {
    logger.warn('HF_API_TOKEN not set. Search will match words instead of meaning.');
  }
}

module.exports = { validateAndNormalizeEnv };
