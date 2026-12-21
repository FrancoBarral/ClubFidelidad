import {test} from 'node:test';
import assert from 'node:assert/strict';
import {temporalPeriod,applyBenefits} from '../src/extras.js';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';

const at=iso=>new Date(iso);
test('calcula día semanal, día del mes y mes en horario de Argentina',()=>{
 const date=at('2026-12-17T15:00:00Z');
 assert.equal(temporalPeriod({kind:'weekday',weekday:4},null,date),'2026-12-17');
 assert.equal(temporalPeriod({kind:'weekday',weekday:5},null,date),null);
 assert.equal(temporalPeriod({kind:'month',day_of_month:17},null,date),'2026-12');
 assert.equal(temporalPeriod({kind:'month',day_of_month:18},null,date),null);
 assert.equal(temporalPeriod({kind:'month',month:12},null,date),'2026-12');
 assert.equal(temporalPeriod({kind:'month',month:1},null,date),null);
 assert.equal(temporalPeriod({kind:'month',day_of_month:17},null,at('2026-12-18T02:00:00Z')),'2026-12');
 assert.equal(temporalPeriod({kind:'month',day_of_month:17},null,at('2026-12-18T03:00:00Z')),null);
});
test('cumpleaños usa la fecha del perfil y distingue día y mes',()=>{
 const date=at('2026-12-17T15:00:00Z');
 assert.equal(temporalPeriod({kind:'birthday'},'1995-12-17',date),'2026');
 assert.equal(temporalPeriod({kind:'birthday'},'1995-12-20',date),null);
 assert.equal(temporalPeriod({kind:'birthday',birthday_period:'month'},'1995-12-20',date),'2026');
 assert.equal(temporalPeriod({kind:'birthday',birthday_period:'month'},'1995-11-17',date),null);
 assert.equal(temporalPeriod({kind:'birthday',birthday_period:'month'},null,date),null);
});
test('el beneficio del mes de cumpleaños respeta mínimo y se genera una sola vez al año',()=>{
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../db/schema.sql',import.meta.url),'utf8')+readFileSync(new URL('../db/extras.sql',import.meta.url),'utf8'));
 db.exec("INSERT INTO users(id,email,display_name,password_hash) VALUES ('u','u@e.test','Cliente','hash'); INSERT INTO businesses(id,name,slug) VALUES ('a','A','a'); INSERT INTO cards(id,user_id,business_id,card_number,credential_hash) VALUES ('c','u','a','1','h'); INSERT INTO programs(id,business_id,name,target,minimum_minor,reward) VALUES ('p','a','P',8,0,'R'); INSERT INTO purchases(id,business_id,card_id,program_id,actor_id,amount_minor,idempotency_key) VALUES ('buy','a','c','p','u',500,'key'); INSERT INTO customer_profiles(user_id,birthday) VALUES ('u','1995-12-20'); INSERT INTO extra_benefits(id,business_id,name,kind,reward,target,minimum_minor) VALUES ('b','a','Cumple','birthday','10% de descuento',1,100); INSERT INTO benefit_birthday_periods(benefit_id,period) VALUES ('b','month')");
 const args={businessId:'a',cardId:'c',purchaseId:'buy',now:at('2026-12-17T15:00:00Z')};
 assert.equal(applyBenefits(db,{...args,amountMinor:99}),0);
 assert.equal(applyBenefits(db,{...args,amountMinor:100}),1);
 assert.equal(applyBenefits(db,{...args,amountMinor:100}),0);
 assert.equal(db.prepare("SELECT description FROM extra_rewards WHERE benefit_id='b'").get().description,'10% de descuento');db.close();
});
