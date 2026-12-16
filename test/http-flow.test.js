import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';

test('registro, adhesión, compra, sesión y autorización funcionan por HTTP', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'club-http-'));
  const reservation = createServer();
  await new Promise((ok, fail) => reservation.once('error', fail).listen(0, '127.0.0.1', ok));
  const port = reservation.address().port;
  await new Promise(ok => reservation.close(ok));
  const env = { ...process.env, CLUB_PORT: String(port), CLUB_DATABASE_PATH: join(dir, 'db.sqlite') };
  const server = spawn(process.execPath, [resolve('src/server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const base = `http://127.0.0.1:${port}`;
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) throw new Error('El servidor de pruebas terminó antes de iniciar');
      try { if ((await fetch(base)).ok) { ready = true; break; } } catch {}
      await new Promise(ok => setTimeout(ok, 50));
    }
    assert.ok(ready, 'El servidor no inició');
    async function request(path, data, cookie, origin = base) {
      const response = await fetch(base + path, { method: data ? 'POST' : 'GET', headers: { ...(data ? { 'content-type': 'application/json', origin } : {}), ...(cookie ? { cookie } : {}) }, ...(data ? { body: JSON.stringify(data) } : {}) });
      return { response, body: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
    }
    const staff = await request('/api/register', { name:'Encargado', email:'staff@example.test', password:'clave-segura-123' });
    assert.equal(staff.response.status, 200);
    const admin = spawnSync(process.execPath, [resolve('src/admin.js'), 'staff@example.test'], { env });
    assert.equal(admin.status, 0, admin.stderr.toString());
    const client = await request('/api/register', { name:'Cliente', email:'cliente@example.test', password:'clave-segura-456' });
    assert.equal(client.response.status, 200);
    const businesses = await request('/api/businesses', null, client.cookie);
    const business = businesses.body.businesses.find(x => x.name === 'Charcutería Barral');
    assert.ok(business);
    assert.equal((await request('/api/join', { businessId: business.id }, client.cookie)).response.status, 200);
    const me = await request('/api/me', null, client.cookie);
    assert.ok(me.body.card.number);
    assert.equal((await request('/api/business-data', null, client.cookie)).response.status, 400);
    assert.equal((await request('/api/purchase', { number: me.body.card.number, amountMinor: 500, key: randomUUID() }, client.cookie)).response.status, 400);
    const key = randomUUID();
    const purchase = { number: me.body.card.number, amountMinor: 500, key };
    assert.equal((await request('/api/purchase', purchase, staff.cookie, 'https://malicioso.example')).response.status, 403);
    assert.equal((await request('/api/purchase', purchase, staff.cookie)).response.status, 200);
    assert.equal((await request('/api/purchase', purchase, staff.cookie)).body.repeated, true);
    assert.equal((await request('/api/me', null, client.cookie)).body.card.progress, 1);
    const other = businesses.body.businesses.find(x => x.name === 'Café del Barrio (demo)');
    assert.equal((await request('/api/join', { businessId: other.id }, client.cookie)).response.status, 200);
    const otherCard = (await request('/api/me', null, client.cookie)).body.card.number;
    assert.equal((await request('/api/lookup', { number: otherCard }, staff.cookie)).response.status, 400);
    assert.equal((await request('/api/purchase', { number: otherCard, amountMinor: 500, key: randomUUID() }, staff.cookie)).response.status, 400);
    assert.equal((await request('/api/logout', {}, client.cookie)).response.status, 200);
    assert.equal((await request('/api/me', null, client.cookie)).body.user, null);
  } finally {
    server.kill();
    if (server.exitCode === null && server.signalCode === null) await once(server, 'exit');
    rmSync(dir, { recursive: true, force: true });
  }
});
