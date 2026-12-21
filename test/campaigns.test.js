import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCampaignSender } from '../src/campaigns.js';

test('envía una plantilla WhatsApp aprobada con parámetros en orden y sin exponer el token', async () => {
  let request;
  const send=createCampaignSender({smtp:{host:'localhost',port:465,secure:true,user:'u',pass:'secret',from:'club@example.test'},whatsapp:{accessToken:'sensitive-token',phoneNumberId:'123456789',apiVersion:'v22.0',language:'es_AR'}},async(url,options)=>{
    request={url,options};return {ok:true,status:200};
  });
  const result=await send({channel:'whatsapp',templateName:'novedades_club',message:'Hola\nPicada especial',recipients:[{address:'+5491112345678',record(){}}]});
  assert.deepEqual(result,{sent:1,failed:0});
  assert.equal(request.url,'https://graph.facebook.com/v22.0/123456789/messages');
  assert.equal(request.options.headers.authorization,'Bearer sensitive-token');
  const body=JSON.parse(request.options.body);
  assert.equal(body.to,'5491112345678');
  assert.equal(body.template.name,'novedades_club');
  assert.deepEqual(body.template.components[0].parameters.map(x=>x.text),['Hola','Picada especial']);
});


test('prepara correo de campaña en texto plano para un destinatario autorizado', async () => {
  let message;
  const send=createCampaignSender({smtp:{host:'smtp.example.test',port:587,secure:false,user:'u',pass:'secret',from:'club@example.test'}},fetch,options=>{
    assert.equal(options.requireTLS,true);
    assert.equal(options.auth.pass,'secret');
    return {sendMail:async mail=>{message=mail;return {accepted:[mail.to]}}};
  });
  const result=await send({channel:'email',name:'Novedades',subject:'Picada de la semana',message:'Este viernes hay novedades.',recipients:[{address:'cliente@example.test',record(){}}]});
  assert.deepEqual(result,{sent:1,failed:0});
  assert.equal(message.from,'club@example.test');
  assert.equal(message.to,'cliente@example.test');
  assert.equal(message.subject,'Picada de la semana');
  assert.match(message.text,/actualizá tus preferencias/);
  assert.equal(message.html,undefined);
});
