import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { backupDatabase } from '../src/backup.js';

test('copia una base consistente y no sobrescribe archivos existentes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'club-backup-'));
  try {
    const source = join(dir, 'source.sqlite'), target = join(dir, 'backup.sqlite');
    const db = new DatabaseSync(source);
    db.exec("CREATE TABLE users(id TEXT); INSERT INTO users VALUES ('usuario')");
    await backupDatabase(source, target);
    const restored = new DatabaseSync(target, { readOnly: true });
    assert.equal(restored.prepare('SELECT id FROM users').get().id, 'usuario');
    restored.close();
    assert.equal(statSync(target).mode & 0o777, 0o600);
    const before = readFileSync(target);
    await assert.rejects(backupDatabase(source, target));
    assert.deepEqual(readFileSync(target), before);
    await assert.rejects(backupDatabase(join(dir, 'missing.sqlite'), join(dir, 'missing-copy.sqlite')));
    db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
