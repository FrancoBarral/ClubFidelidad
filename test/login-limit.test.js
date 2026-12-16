import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { checkLoginLimit } from '../src/login-limit.js';

test('limita intentos por dirección y vuelve a permitirlos al vencer la ventana', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE login_attempts(address_hash TEXT PRIMARY KEY, attempts INTEGER NOT NULL, expires_at INTEGER NOT NULL)');
  for (let i = 0; i < 10; i++) assert.equal(checkLoginLimit(db, '127.0.0.1', 1000), true);
  assert.equal(checkLoginLimit(db, '127.0.0.1', 1000), false);
  assert.equal(checkLoginLimit(db, '127.0.0.2', 1000), true);
  assert.equal(checkLoginLimit(db, '127.0.0.1', 901000), true);
  assert.equal(db.prepare('SELECT address_hash FROM login_attempts').all().some(x => x.address_hash === '127.0.0.1'), false);
  db.close();
});
