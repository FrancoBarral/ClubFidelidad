import { createHash } from 'node:crypto';

// Local single-instance protection. A distributed deployment needs a shared limiter
// and a trusted proxy configuration before accepting public traffic.
export function checkLoginLimit(db, address, now = Date.now(), scope = 'login') {
  const key = createHash('sha256').update(`${scope}:${String(address || 'unknown')}`).digest('hex');
  const windowMs = 15 * 60 * 1000;
  const limit = 10;
  db.prepare('DELETE FROM login_attempts WHERE expires_at <= ?').run(now);
  const row = db.prepare('SELECT attempts, expires_at FROM login_attempts WHERE address_hash = ?').get(key);
  if (row && row.attempts >= limit) return false;
  db.prepare(`INSERT INTO login_attempts(address_hash, attempts, expires_at) VALUES (?, 1, ?)
    ON CONFLICT(address_hash) DO UPDATE SET attempts = attempts + 1`).run(key, now + windowMs);
  return true;
}
