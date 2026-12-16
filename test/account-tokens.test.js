import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../src/database.js';
import { issueToken, consumeToken } from '../src/account-tokens.js';
import { loadConfig, requireMountedDisk } from '../src/config.js';

test('los enlaces vencen, son de un uso y el cambio de clave cierra sesiones', () => {
  const db = openDatabase(':memory:');
  db.prepare('INSERT INTO users(id,email,display_name,password_hash) VALUES (?,?,?,?)').run('u','user@example.test','Usuario','old');
  const verification = issueToken(db,'u','verify',1000);
  assert.equal(consumeToken(db,verification,'reset','x',1001),null);
  assert.equal(consumeToken(db,verification,'verify',null,1001),'u');
  assert.equal(consumeToken(db,verification,'verify',null,1002),null);
  assert.equal(db.prepare('SELECT email_verified FROM users WHERE id=?').get('u').email_verified,1);
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)').run('session','u',9999999);
  const expired=issueToken(db,'u','reset',1000);
  assert.equal(consumeToken(db,expired,'reset','new',3601000),null);
  const old=issueToken(db,'u','reset',5000);
  const latest=issueToken(db,'u','reset',5001);
  assert.equal(consumeToken(db,old,'reset','new',5002),null);
  assert.equal(consumeToken(db,latest,'reset','new',5002),'u');
  assert.equal(db.prepare('SELECT password_hash FROM users WHERE id=?').get('u').password_hash,'new');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id=?').get('u').n,0);
  db.close();
});

test('configuración Render usa puerto y URL de plataforma y exige disco específico', () => {
  const env={NODE_ENV:'production',CLUB_OWNER_EMAIL:'client@example.test',CLUB_DEPLOYMENT:'render',PORT:'10007',RENDER_EXTERNAL_URL:'https://club-demo.onrender.com',CLUB_DATABASE_PATH:'/var/data/club.sqlite',SMTP_HOST:'smtp.example.test',SMTP_PORT:'587',SMTP_SECURE:'false',SMTP_USER:'usuario',SMTP_PASSWORD:'test-only',SMTP_FROM:'club@example.test'};
  const config=loadConfig(env);
  assert.equal(config.port,10007);
  assert.equal(config.host,'0.0.0.0');
  assert.deepEqual(config.origins,['https://club-demo.onrender.com']);
  assert.throws(()=>loadConfig({...env,CLUB_DATABASE_PATH:'/tmp/club.sqlite'}));
  assert.throws(()=>loadConfig({...env,NODE_ENV:'development'}));
  assert.doesNotThrow(()=>requireMountedDisk('/var/data','30 19 0:99 / /var/data rw - ext4 /dev/x rw'));
  assert.throws(()=>requireMountedDisk('/var/data','30 19 0:99 / /var/data-other rw - ext4 /dev/x rw'));
});

test('producción requiere origen HTTPS, ruta absoluta y correo configurado', () => {
  const env = {NODE_ENV:'production',CLUB_OWNER_EMAIL:'client@example.test',CLUB_ORIGIN:'https://club.example.test',CLUB_DATABASE_PATH:'/var/lib/club/club.sqlite',SMTP_HOST:'smtp.example.test',SMTP_PORT:'587',SMTP_SECURE:'false',SMTP_USER:'usuario',SMTP_PASSWORD:'test-only',SMTP_FROM:'club@example.test'};
  assert.equal(loadConfig(env).production,true);
  for(const invalid of [{CLUB_ORIGIN:'http://club.example.test'},{CLUB_ORIGIN:'https://club.example.test/path'},{CLUB_DATABASE_PATH:'data/club.sqlite'},{SMTP_PASSWORD:''},{SMTP_PORT:'0'},{SMTP_SECURE:'no'}]) assert.throws(()=>loadConfig({...env,...invalid}));
});
