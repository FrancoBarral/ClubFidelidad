import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {purchase} from '../src/store.js';
import {discountPercent} from '../src/discounts.js';

test('solo interpreta porcentajes de descuento escritos sin ambigüedad',()=>{
 assert.equal(discountPercent('20% de descuento'),20);
 for(const text of ['hasta 20% de descuento','20% en productos seleccionados','100% descuento','-20% descuento','20% y 10% descuento','20% de descuento en el próximo corte']) assert.equal(discountPercent(text),null);
});
test('aplica descuento vigente sobre el bruto, guarda el neto y suma puntos sobre lo pagado',()=>{
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../db/schema.sql',import.meta.url),'utf8')+readFileSync(new URL('../db/extras.sql',import.meta.url),'utf8'));
 const local=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());const day=Number(local.slice(8));
 db.exec("INSERT INTO users(id,email,display_name,password_hash) VALUES ('u','u@e.test','Cliente','hash'),('e','e@e.test','Empleado','hash'); INSERT INTO businesses(id,name,slug) VALUES ('a','A','a'); INSERT INTO business_memberships VALUES ('e','a','staff'); INSERT INTO cards(id,user_id,business_id,card_number,credential_hash) VALUES ('c','u','a','1','h'); INSERT INTO programs(id,business_id,name,target,minimum_minor,reward) VALUES ('p','a','Programa',8,0,'Premio'); INSERT INTO extra_benefits(id,business_id,name,kind,reward,target,minimum_minor,points_step_minor,month) VALUES ('d','a','Promo','month','20% de descuento',1,4000000,100,1),('pts','a','Puntos','points','Premio',200,0,80000,1)");
 db.prepare('INSERT INTO benefit_month_days(benefit_id,day_of_month) VALUES (?,?)').run('d',day);
 const args={actorId:'e',businessId:'a',cardId:'c',programId:'p',amountMinor:4000000,purchaseId:'buy',rewardId:'reward',idempotencyKey:'key',baseEnabled:false,discountBenefitId:'d'};
 const result=purchase(db,args);assert.equal(result.discountMinor,800000);assert.equal(result.totalMinor,3200000);
 assert.equal(db.prepare('SELECT amount_minor FROM purchases WHERE id=?').get('buy').amount_minor,3200000);
 assert.deepEqual({...db.prepare('SELECT gross_minor,discount_minor,percent FROM purchase_discounts WHERE purchase_id=?').get('buy')},{gross_minor:4000000,discount_minor:800000,percent:20});
 assert.equal(db.prepare('SELECT points FROM purchase_points WHERE purchase_id=? AND benefit_id=?').get('buy','pts').points,40);
 assert.equal(db.prepare('SELECT status FROM extra_rewards WHERE benefit_id=?').get('d').status,'redeemed');
 assert.equal(purchase(db,args).repeated,true);
 assert.throws(()=>purchase(db,{...args,purchaseId:'buy2',rewardId:'reward2',idempotencyKey:'other'}),/descuento ya no está disponible/);
 db.close();
});

test('permite dos compras distintas por día, limita una tercera y respeta el modo ilimitado',()=>{
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../db/schema.sql',import.meta.url),'utf8')+readFileSync(new URL('../db/extras.sql',import.meta.url),'utf8'));
 const local=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());const day=Number(local.slice(8));
 db.exec("INSERT INTO users(id,email,display_name,password_hash) VALUES ('u','u@e.test','Cliente','h'),('e','e@e.test','Empleado','h'); INSERT INTO businesses(id,name,slug) VALUES ('a','A','a'); INSERT INTO business_memberships VALUES ('e','a','staff'); INSERT INTO cards(id,user_id,business_id,card_number,credential_hash) VALUES ('c','u','a','1','h'); INSERT INTO programs(id,business_id,name,target,minimum_minor,reward) VALUES ('p','a','P',8,0,'R'); INSERT INTO extra_benefits(id,business_id,name,kind,reward,target,minimum_minor,month) VALUES ('d','a','Promo','month','20% de descuento',1,0,1); INSERT INTO benefit_usage_limits(benefit_id,max_per_day) VALUES ('d',2)");
 db.prepare('INSERT INTO benefit_month_days(benefit_id,day_of_month) VALUES (?,?)').run('d',day);
 const base={actorId:'e',businessId:'a',cardId:'c',programId:'p',amountMinor:4000000,baseEnabled:false,discountBenefitId:'d'};
 const first={...base,purchaseId:'b1',rewardId:'r1',idempotencyKey:'k1'};
 assert.equal(purchase(db,first).totalMinor,3200000);assert.equal(purchase(db,first).repeated,true);
 assert.equal(purchase(db,{...base,purchaseId:'b2',rewardId:'r2',idempotencyKey:'k2'}).totalMinor,3200000);
 assert.throws(()=>purchase(db,{...base,purchaseId:'b3',rewardId:'r3',idempotencyKey:'k3'}),/descuento ya no está disponible/);
 assert.equal(db.prepare('SELECT count(*) AS n FROM extra_rewards WHERE benefit_id=?').get('d').n,2);
 db.prepare('UPDATE benefit_usage_limits SET max_per_day=0 WHERE benefit_id=?').run('d');
 assert.equal(purchase(db,{...base,purchaseId:'b3',rewardId:'r3',idempotencyKey:'k3'}).totalMinor,3200000);
 db.close();
});
