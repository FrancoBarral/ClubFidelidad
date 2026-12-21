import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:tls';
import { createServer as createTcpServer } from 'node:net';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';

test('envía enlaces de verificación usando SMTP autenticado y TLS', async () => {
  const dir = mkdtempSync(join(tmpdir(),'club-mail-'));
  const key=join(dir,'key.pem'), cert=join(dir,'cert.pem'), cnf=join(dir,'cert.cnf');
  writeFileSync(cnf,'[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=localhost\n[ext]\nsubjectAltName=DNS:localhost\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,digitalSignature,keyEncipherment,keyCertSign\n');
  const generated=spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-config',cnf],{stdio:'ignore'});
  assert.equal(generated.status,0,'No se pudo generar certificado temporal');
  let message='';
  const smtp=createServer({key:readFileSync(key),cert:readFileSync(cert)},socket=>{
    socket.write('220 localhost ESMTP\r\n');let buffer='', data=false;
    socket.on('data',chunk=>{buffer+=chunk.toString();let index;while((index=buffer.indexOf('\r\n'))>=0){const line=buffer.slice(0,index);buffer=buffer.slice(index+2);if(data){if(line==='.') {data=false;socket.write('250 accepted\r\n');} else message+=line+'\n';continue;}
      if(/^EHLO /i.test(line)) socket.write('250-localhost\r\n250-AUTH PLAIN\r\n250 OK\r\n');
      else if(/^AUTH PLAIN /i.test(line)) socket.write('235 authenticated\r\n');
      else if(/^MAIL FROM:|^RCPT TO:/i.test(line)) socket.write('250 OK\r\n');
      else if(line==='DATA'){data=true;socket.write('354 send data\r\n');}
      else if(line==='QUIT'){socket.write('221 bye\r\n');socket.end();}
      else socket.write('250 OK\r\n');
    }});
  });
  try {
    await new Promise((ok,fail)=>smtp.once('error',fail).listen(0,'127.0.0.1',ok));
    const script=`import { createMailer } from ${JSON.stringify(pathToFileURL(resolve('src/mail.js')).href)}; const send=createMailer({origins:['https://club.example.test'],smtp:{host:'localhost',port:Number(process.env.TEST_SMTP_PORT),secure:true,user:'test',pass:'test',from:'club@example.test'}});await send('client@example.test','verify','test-token');`;
    const child=spawn(process.execPath,['--input-type=module','-e',script],{env:{...process.env,NODE_EXTRA_CA_CERTS:cert,TEST_SMTP_PORT:String(smtp.address().port)},stdio:['ignore','pipe','pipe']});
    let errors='';child.stderr.on('data',chunk=>{errors+=chunk.toString()});
    const [code]=await once(child,'exit');
    assert.equal(code,0,errors);
    const decoded=message.replace(/=\n/g,'').replace(/=3D/gi,'=');
    assert.match(decoded,/https:\/\/club\.example\.test\/#verify=test-token/);
    const reservation=createTcpServer();
    await new Promise((ok,fail)=>reservation.once('error',fail).listen(0,'127.0.0.1',ok));
    const port=reservation.address().port;
    await new Promise(ok=>reservation.close(ok));
    const env={...process.env,NODE_ENV:'production',CLUB_OWNER_EMAIL:'client@example.test',CLUB_PORT:String(port),CLUB_ORIGIN:'https://club.example.test',CLUB_DATABASE_PATH:join(dir,'db.sqlite'),SMTP_HOST:'localhost',SMTP_PORT:String(smtp.address().port),SMTP_SECURE:'true',SMTP_USER:'test',SMTP_PASSWORD:'test',SMTP_FROM:'club@example.test',NODE_EXTRA_CA_CERTS:cert};
    const app=spawn(process.execPath,[resolve('src/server.js')],{env,stdio:['ignore','pipe','pipe']});let appErrors='';app.stderr.on('data',chunk=>{appErrors+=chunk.toString()});
    const base=`http://127.0.0.1:${port}`;
    try {
      let ready=false;
      for(let i=0;i<100;i++){try{if((await fetch(base)).ok){ready=true;break}}catch{} await new Promise(ok=>setTimeout(ok,50));}
      assert.ok(ready,`El servidor no inició: ${appErrors}`);
      const post=async(path,body,cookie)=>{const response=await fetch(base+path,{method:'POST',headers:{'content-type':'application/json',origin:env.CLUB_ORIGIN,...(cookie?{cookie}:{})},body:JSON.stringify(body)});return {response,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]}};
      message='';
      const registered=await post('/api/register',{name:'Cliente',email:'client@example.test',password:'clave-segura-123'});
      assert.equal(registered.body.verificationRequired,true);
      assert.equal(registered.cookie,undefined);
      assert.equal((await post('/api/login',{email:'client@example.test',password:'clave-segura-123'})).response.status,400);
      const verify=message.replace(/=\n/g,'').replace(/=3D/gi,'=').match(/#verify=([A-Za-z0-9_-]{43})/)[1];
      const verified=await post('/api/verify-email',{token:verify});
      assert.equal(verified.response.status,200);
      assert.match(verified.response.headers.get('set-cookie'),/Secure/i);
      const profile=await fetch(base+'/api/me',{headers:{cookie:verified.cookie}});
      assert.equal((await profile.json()).user.role,'owner');
      assert.equal((await post('/api/verify-email',{token:verify})).response.status,400);
      message='';
      assert.equal((await post('/api/account-email',{email:'client@example.test'})).response.status,200);
      const reset=message.replace(/=\n/g,'').replace(/=3D/gi,'=').match(/#reset=([A-Za-z0-9_-]{43})/)[1];
      assert.equal((await post('/api/reset-password',{token:reset,password:'clave-nueva-456'})).response.status,200);
      const me=await fetch(base+'/api/me',{headers:{cookie:verified.cookie}});
      assert.equal((await me.json()).user,null);
      assert.equal((await post('/api/login',{email:'client@example.test',password:'clave-nueva-456'})).response.status,200);
    } finally {app.kill();if(app.exitCode===null&&app.signalCode===null)await once(app,'exit');}
  } finally { await new Promise(ok=>smtp.close(ok));rmSync(dir,{recursive:true,force:true}); }
});
