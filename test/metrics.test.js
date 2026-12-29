import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {businessMetrics} from '../src/metrics.js';

test('métricas cuentan clientes únicos, recurrencia histórica y actividad por comercio',()=>{
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../db/schema.sql',import.meta.url),'utf8')+readFileSync(new URL('../db/extras.sql',import.meta.url),'utf8'));
 db.exec(`INSERT INTO users(id,email,display_name,password_hash) VALUES ('u1','1@e.test','A','x'),('u2','2@e.test','B','x'),('u3','3@e.test','C','x'),('u4','4@e.test','D','x');
 INSERT INTO businesses(id,name,slug) VALUES ('a','A','a'),('b','B','b');
 INSERT INTO programs(id,business_id,name,target,minimum_minor,reward) VALUES ('p','a','P',8,0,'R'),('q','b','Q',8,0,'R');
 INSERT INTO cards(id,user_id,business_id,card_number,credential_hash) VALUES ('c1','u1','a','1','h1'),('c2','u2','a','2','h2'),('c3','u3','a','3','h3'),('c4','u4','b','4','h4');
 INSERT INTO purchases(id,business_id,card_id,program_id,actor_id,amount_minor,idempotency_key,created_at) VALUES
 ('1','a','c1','p','u1',1000,'1','2026-12-28 15:00:00'),('2','a','c1','p','u1',3000,'2','2026-12-28 16:00:00'),
 ('3','a','c2','p','u1',2000,'3','2026-12-15 15:00:00'),('4','a','c3','p','u1',500,'4','2026-11-20 15:00:00'),
 ('5','b','c4','q','u4',9000,'5','2026-12-28 15:00:00');`);
 const result=businessMetrics(db,'a',new Date('2026-12-28T18:00:00Z'));
 assert.deepEqual({...result,daily:undefined},{asOf:'2026-12-28',members:3,active:2,returning:1,first_time:2,inactive:1,purchases:3,total_minor:6000,daily:undefined});
 assert.equal(result.daily.length,7);assert.equal(result.daily.at(-1).purchases,2);assert.equal(result.daily[0].purchases,0);
 assert.equal(businessMetrics(db,'b',new Date('2026-12-28T18:00:00Z')).total_minor,9000);db.close();
});
