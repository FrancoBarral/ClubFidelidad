import { randomUUID as getRandomUUID } from 'node:crypto';

/** Ejecutar dentro de la misma transacción que registra la compra. */
export function applyBenefits(db, {businessId,cardId,purchaseId,amountMinor,now = new Date()}) {
 const date = new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const [year,month,day]=date.split('-').map(Number);
 const weekday=new Date(Date.UTC(year,month-1,day)).getUTCDay();
 const birthday=db.prepare('SELECT p.birthday FROM cards c LEFT JOIN customer_profiles p ON p.user_id=c.user_id WHERE c.id=? AND c.business_id=?').get(cardId,businessId)?.birthday;
 const benefits=db.prepare('SELECT b.*, d.day_of_month FROM extra_benefits b LEFT JOIN benefit_month_days d ON d.benefit_id=b.id WHERE b.business_id=? AND b.active=1 ORDER BY b.created_at,b.id').all(businessId);
 let awarded=0;
 for(const b of benefits){
   if(amountMinor < b.minimum_minor) continue;
   let period=null;
   if(b.kind==='weekday'){if(weekday!==b.weekday)continue; period=date;}
   if(b.kind==='month'){if(b.day_of_month ? day!==b.day_of_month : month!==b.month)continue; period=`${year}-${String(month).padStart(2,'0')}`;}
   if(b.kind==='birthday'){if(!birthday || birthday.slice(5)!==date.slice(5))continue;period=String(year);}
   if(period){
     const exists=db.prepare('SELECT 1 FROM extra_rewards WHERE card_id=? AND benefit_id=? AND period_key=?').get(cardId,b.id,period);
     if(exists)continue;
     db.prepare('INSERT INTO extra_rewards(id,card_id,benefit_id,business_id,purchase_id,description,period_key) VALUES (?,?,?,?,?,?,?)').run(getRandomUUID(),cardId,b.id,businessId,purchaseId,b.reward,period);awarded++;continue;
   }
   const current=db.prepare('SELECT balance FROM extra_progress WHERE card_id=? AND benefit_id=?').get(cardId,b.id)?.balance ?? 0;
   const gain=b.kind==='stamps'?1:Math.floor(amountMinor/b.points_step_minor);
   const total=current+gain;
   // One purchase may produce at most 100 rewards to bound work and storage.
   const count=Math.floor(total/b.target);
   if(!Number.isSafeInteger(total) || count>100) throw new Error('La compra supera el límite del programa.');
   db.prepare('INSERT INTO extra_progress(card_id,benefit_id,business_id,balance) VALUES (?,?,?,?) ON CONFLICT(card_id,benefit_id) DO UPDATE SET balance=excluded.balance').run(cardId,b.id,businessId,total%b.target);
   for(let n=0;n<count;n++){db.prepare('INSERT INTO extra_rewards(id,card_id,benefit_id,business_id,purchase_id,description) VALUES (?,?,?,?,?,?)').run(getRandomUUID(),cardId,b.id,businessId,purchaseId,b.reward);awarded++;}
 }
 return awarded;
}
export function redeemExtra(db,{actorId,businessId,rewardId}) {
 db.exec('BEGIN IMMEDIATE');
 try {
  const member=db.prepare('SELECT role FROM business_memberships WHERE user_id=? AND business_id=?').get(actorId,businessId);
  if(!member || !['owner','admin','staff'].includes(member.role)) throw new Error('Operación no autorizada');
  const result=db.prepare("UPDATE extra_rewards SET status='redeemed',redeemed_by=?,redeemed_at=CURRENT_TIMESTAMP WHERE id=? AND business_id=? AND status='available'").run(actorId,rewardId,businessId);
  if(result.changes!==1)throw new Error('Recompensa no disponible');
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
}
