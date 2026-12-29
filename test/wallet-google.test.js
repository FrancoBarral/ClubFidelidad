import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { googleWalletConfig, googleWalletLink } from '../src/wallet-google.js';

test('Google Wallet emite un pase único con el QR de la tarjeta y firma verificable',()=>{
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const env={GOOGLE_WALLET_ISSUER_ID:'12345',GOOGLE_WALLET_CLASS_ID:'12345.club',GOOGLE_WALLET_SERVICE_EMAIL:'wallet@example.test',GOOGLE_WALLET_PRIVATE_KEY:privateKey.export({type:'pkcs8',format:'pem'})};
 const cfg=googleWalletConfig(env);assert.ok(cfg);
 const options={cardId:'a037cb99-1245-4230-8bba-c9bacf0e7284',cardNumber:'AB1234567890',businessName:'Charcutería Barral',customerName:'Cliente',origin:'https://club.example'};
 const link=googleWalletLink(cfg,options);const token=new URL(link).pathname.split('/').at(-1);const [head,body,signature]=token.split('.');
 assert.equal(verify('RSA-SHA256',Buffer.from(`${head}.${body}`),publicKey,Buffer.from(signature,'base64url')),true);
 const payload=JSON.parse(Buffer.from(body,'base64url').toString());assert.equal(payload.iss,env.GOOGLE_WALLET_SERVICE_EMAIL);assert.deepEqual(payload.origins,[options.origin]);
 const card=payload.payload.loyaltyObjects[0];assert.equal(card.barcode.value,'CLUB:AB1234567890');assert.equal(card.classId,env.GOOGLE_WALLET_CLASS_ID);assert.equal(card.textModulesData[0].body,options.businessName);
 assert.notEqual(card.id,JSON.parse(Buffer.from(new URL(googleWalletLink(cfg,{...options,cardId:'d037cb99-1245-4230-8bba-c9bacf0e7284'})).pathname.split('/').at(-1).split('.')[1],'base64url')).payload.loyaltyObjects[0].id);
 assert.equal(googleWalletConfig({...env,GOOGLE_WALLET_CLASS_ID:'999.other'}),null);assert.equal(googleWalletConfig({...env,GOOGLE_WALLET_PRIVATE_KEY:'invalid'}),null);
});
