import { createInterface } from 'node:readline';
import bcrypt from 'bcryptjs';
import { openDatabase } from './database.js';

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error('Este comando debe ejecutarse directamente en Terminal.');
  process.exit(1);
}
function question(prompt) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise(resolve => rl.question(prompt, value => { rl.close(); resolve(value); }));
}
function secret(prompt) {
  return new Promise((resolve, reject) => {
    let value = '';
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    function finish(error) {
      process.stdin.removeListener('data', input);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write('\n');
      if (error) reject(error); else resolve(value);
    }
    function input(chunk) {
      for (const c of chunk.toString('utf8')) {
        if (c === '\u0003') return finish(new Error('Cancelado.'));
        if (c === '\r' || c === '\n') return finish();
        if (c === '\u007f' || c === '\b') value = Array.from(value).slice(0,-1).join('');
        else if (c >= ' ' && value.length < 72) value += c;
      }
    }
    process.stdin.on('data', input);
  });
}
let db;
try {
  const email = (await question('Correo de la cuenta: ')).trim().toLowerCase();
  if (!email || email.length > 254) throw new Error('Correo inválido.');
  db = openDatabase();
  const user = db.prepare('SELECT id FROM users WHERE email=?').get(email);
  if (!user) throw new Error('No se encontró una cuenta con ese correo.');
  const first = await secret('Nueva contraseña (no se muestra): ');
  const second = await secret('Repetí la contraseña (no se muestra): ');
  if (first.length < 10 || Buffer.byteLength(first, 'utf8') > 72) throw new Error('La contraseña debe tener al menos 10 caracteres y hasta 72 bytes.');
  if (first !== second) throw new Error('Las contraseñas no coinciden; no se realizó ningún cambio.');
  const passwordHash = await bcrypt.hash(first, 12);
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(passwordHash,user.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  console.log('Contraseña restablecida. Ya podés ingresar de nuevo.');
} catch (error) {
  const messages=['Correo inválido.','No se encontró una cuenta con ese correo.','La contraseña debe tener al menos 10 caracteres y hasta 72 bytes.','Las contraseñas no coinciden; no se realizó ningún cambio.','Cancelado.'];
  console.error(messages.includes(error.message) ? error.message : 'No se pudo restablecer la contraseña.');
  process.exitCode=1;
} finally { db?.close(); }
