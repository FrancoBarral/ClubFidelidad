import { backup, DatabaseSync } from 'node:sqlite';
import { openSync, closeSync, unlinkSync, chmodSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// SQLite's online backup API makes a consistent snapshot even during writes.
export async function backupDatabase(source, destination) {
  const sourcePath = resolve(source);
  const destinationPath = resolve(destination);
  // Read-only mode refuses to create a missing source database.
  const db = new DatabaseSync(sourcePath, { readOnly: true });
  let created = false;
  try {
    const fd = openSync(destinationPath, 'wx', 0o600);
    created = true;
    closeSync(fd);
    await backup(db, destinationPath);
    chmodSync(destinationPath, 0o600);
    const copy = new DatabaseSync(destinationPath, { readOnly: true });
    try {
      if (copy.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('Copia inválida');
      if (!copy.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get()) throw new Error('La base no corresponde a la aplicación');
    } finally { copy.close(); }
  } catch (error) {
    if (created) unlinkSync(destinationPath);
    throw error;
  } finally { db.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const destination = process.argv[2];
  if (!destination) {
    console.error('Uso: npm run backup -- ruta/nueva-copia.sqlite');
    process.exitCode = 1;
  } else {
    try {
      await backupDatabase(process.env.CLUB_DATABASE_PATH || 'data/club.sqlite', destination);
      console.log('Copia creada y verificada.');
    } catch {
      console.error('No se pudo crear la copia. Comprobá que la base exista y que el destino sea nuevo y escribible.');
      process.exitCode = 1;
    }
  }
}
