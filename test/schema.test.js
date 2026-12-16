import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
const schema = readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8') + readFileSync(new URL('../db/extras.sql', import.meta.url), 'utf8');
test('la base impide duplicar tarjetas y cruzar negocios en una compra', () => {
 const db = new DatabaseSync(':memory:'); db.exec(schema);
 db.exec("INSERT INTO users(id,email,display_name,password_hash) VALUES ('u','u@example.test','Usuario','hash'); INSERT INTO businesses(id,name,slug) VALUES ('a','A','a'),('b','B','b'); INSERT INTO cards(id,user_id,business_id,card_number,credential_hash) VALUES ('c','u','a','1','h'); INSERT INTO programs(id,business_id,name,target,minimum_minor,reward) VALUES ('p','b','Programa',8,0,'Premio')");
 assert.throws(()=>db.exec("INSERT INTO cards(id,user_id,business_id,card_number,credential_hash) VALUES ('c2','u','a','2','h2')"));
 assert.throws(()=>db.exec("INSERT INTO purchases(id,business_id,card_id,program_id,actor_id,amount_minor,idempotency_key) VALUES ('x','a','c','p','u',100,'key')"));
 db.close();
});

test('compra y canje son transaccionales, limitados al comercio e idempotentes', async () => {
 const { purchase, redeem } = await import('../src/store.js');
 const db = new DatabaseSync(':memory:'); db.exec(schema);
 db.exec("INSERT INTO users(id,email,display_name,password_hash) VALUES ('u','u@example.test','Usuario','hash'),('e','e@example.test','Empleado','hash'),('o','o@example.test','Otro','hash'); INSERT INTO businesses(id,name,slug) VALUES ('a','A','a'),('b','B','b'); INSERT INTO business_memberships VALUES ('e','a','staff'),('o','b','staff'); INSERT INTO cards(id,user_id,business_id,card_number,credential_hash) VALUES ('c','u','a','1','h'); INSERT INTO programs(id,business_id,name,target,minimum_minor,reward) VALUES ('p','a','Programa',1,100,'Premio')");
 const data={actorId:'e',businessId:'a',cardId:'c',programId:'p',amountMinor:100,purchaseId:'buy',rewardId:'reward',idempotencyKey:'key'};
 assert.throws(()=>purchase(db,{...data,actorId:'o'}),/no autorizada/);
 assert.equal(purchase(db,data).rewardCreated,true);
 assert.equal(purchase(db,data).repeated,true);
 assert.equal(db.prepare('SELECT count(*) AS n FROM rewards').get().n,1);
 assert.throws(()=>purchase(db,{...data,amountMinor:101}),/ya utilizada/);
 redeem(db,{actorId:'e',businessId:'a',rewardId:'reward'});
 assert.throws(()=>redeem(db,{actorId:'e',businessId:'a',rewardId:'reward'}),/no disponible/);
 db.close();
});

test('combina puntos, sellos y cumpleaños sin repetir el beneficio anual', async () => {
 const { purchase } = await import('../src/store.js');
 const { applyBenefits } = await import('../src/extras.js');
 const db = new DatabaseSync(':memory:'); db.exec(schema);
 db.exec("INSERT INTO users(id,email,display_name,password_hash) VALUES ('u','u@example.test','Usuario','hash'),('e','e@example.test','Empleado','hash'); INSERT INTO businesses(id,name,slug) VALUES ('a','A','a'); INSERT INTO business_memberships VALUES ('e','a','staff'); INSERT INTO cards(id,user_id,business_id,card_number,credential_hash) VALUES ('c','u','a','1','h'); INSERT INTO programs(id,business_id,name,target,minimum_minor,reward) VALUES ('p','a','Programa',8,0,'Premio'); INSERT INTO customer_profiles(user_id,birthday) VALUES ('u','1990-12-03'); INSERT INTO extra_benefits(id,business_id,name,kind,reward,target,points_step_minor) VALUES ('x','a','Puntos','points','Puntos premio',3,100),('y','a','Sellos','stamps','Sellos premio',1,100),('z','a','Cumple','birthday','Cumple premio',1,100)");
 const args={actorId:'e',businessId:'a',cardId:'c',programId:'p',amountMinor:300,purchaseId:'buy',rewardId:'reward',idempotencyKey:'key',baseEnabled:false};
 // A fixed birthday date is exercised separately because purchase uses the current clock.
 db.exec("INSERT INTO purchases(id,business_id,card_id,program_id,actor_id,amount_minor,idempotency_key) VALUES ('manual','a','c','p','e',300,'manual')");
 db.exec('BEGIN');assert.equal(applyBenefits(db,{businessId:'a',cardId:'c',purchaseId:'manual',amountMinor:300,now:new Date('2026-12-03T15:00:00Z')}),3);db.exec('COMMIT');
 db.exec('BEGIN');assert.equal(applyBenefits(db,{businessId:'a',cardId:'c',purchaseId:'manual',amountMinor:300,now:new Date('2026-12-03T15:00:00Z')}),2);db.exec('COMMIT');
 assert.equal(db.prepare("SELECT count(*) AS n FROM extra_rewards WHERE benefit_id='z'").get().n,1);
 const result=purchase(db,args);assert.equal(result.extraRewards>=2,true);
 assert.equal(db.prepare('SELECT count(*) AS n FROM progress').get().n,0);
 db.close();
});

test('beneficio de día del mes se otorga una vez en la fecha correcta y respeta el mínimo', async () => {
 const { applyBenefits } = await import('../src/extras.js');
 const db=new DatabaseSync(':memory:');db.exec(schema);
 db.exec("INSERT INTO users(id,email,display_name,password_hash) VALUES ('u','u@example.test','Cliente','hash'); INSERT INTO businesses(id,name,slug) VALUES ('a','A','a'); INSERT INTO cards(id,user_id,business_id,card_number,credential_hash) VALUES ('c','u','a','1','h'); INSERT INTO programs(id,business_id,name,target,minimum_minor,reward) VALUES ('p','a','Programa',8,0,'Premio'); INSERT INTO purchases(id,business_id,card_id,program_id,actor_id,amount_minor,idempotency_key) VALUES ('buy','a','c','p','u',500,'key'); INSERT INTO extra_benefits(id,business_id,name,kind,reward,target,minimum_minor,month) VALUES ('m','a','Día 15','month','Premio mensual',1,100,1); INSERT INTO benefit_month_days(benefit_id,day_of_month) VALUES ('m',15)");
 const base={businessId:'a',cardId:'c',purchaseId:'buy'};
 assert.equal(applyBenefits(db,{...base,amountMinor:500,now:new Date('2026-02-14T15:00:00Z')}),0);
 assert.equal(applyBenefits(db,{...base,amountMinor:99,now:new Date('2026-02-15T15:00:00Z')}),0);
 assert.equal(applyBenefits(db,{...base,amountMinor:500,now:new Date('2026-02-15T15:00:00Z')}),1);
 assert.equal(applyBenefits(db,{...base,amountMinor:500,now:new Date('2026-02-15T16:00:00Z')}),0);
 assert.equal(applyBenefits(db,{...base,amountMinor:500,now:new Date('2026-03-15T15:00:00Z')}),1);
 db.close();
});
