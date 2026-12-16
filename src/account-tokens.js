import { randomBytes, createHash } from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest('hex');
export function issueToken(db, userId, purpose, now = Date.now()) {
  if (!['verify', 'reset'].includes(purpose)) throw new Error('Propósito inválido');
  const token = randomBytes(32).toString('base64url');
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM account_tokens WHERE (user_id=? AND purpose=?) OR expires_at<=?').run(userId, purpose, now);
    db.prepare('INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES (?,?,?,?)').run(digest(token), userId, purpose, now + 3600000);
    db.exec('COMMIT');
    return token;
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}

export function consumeToken(db, token, purpose, passwordHash, now = Date.now()) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !['verify', 'reset'].includes(purpose)) return null;
  db.exec('BEGIN IMMEDIATE');
  try {
    const found = db.prepare('SELECT user_id FROM account_tokens WHERE token_hash=? AND purpose=? AND expires_at>?').get(digest(token), purpose, now);
    if (!found) { db.exec('ROLLBACK'); return null; }
    if (purpose === 'verify') db.prepare('UPDATE users SET email_verified=1 WHERE id=?').run(found.user_id);
    else {
      if (!passwordHash) throw new Error('Falta contraseña');
      db.prepare('UPDATE users SET password_hash=?,email_verified=1 WHERE id=?').run(passwordHash, found.user_id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(found.user_id);
    }
    db.prepare('DELETE FROM account_tokens WHERE user_id=? AND purpose=?').run(found.user_id, purpose);
    db.exec('COMMIT');
    return found.user_id;
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
