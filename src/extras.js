import { randomUUID as getRandomUUID } from 'node:crypto';

export function scheduleAllows(schedule,now=new Date()) {
 if(!schedule)return true;
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const [year,month,day]=date.split('-').map(Number);
 const weekday=new Date(Date.UTC(year,month-1,day)).getUTCDay();
 return (!schedule.starts_on||date>=schedule.starts_on)&&(!schedule.ends_on||date<=schedule.ends_on)&&!!(schedule.weekdays & (1<<weekday));
}
// Todas las reglas de fecha usan el horario del comercio piloto en Argentina.
export function temporalPeriod(benefit,birthday,now=new Date()) {
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const [year,month,day]=date.split('-').map(Number);
 const weekday=new Date(Date.UTC(year,month-1,day)).getUTCDay();
 if(benefit.kind==='weekday')return weekday===benefit.weekday?date:null;
 if(benefit.kind==='month')return (benefit.day_of_month?day===benefit.day_of_month:month===benefit.month)?`${year}-${String(month).padStart(2,'0')}`:null;
 if(benefit.kind==='birthday')return birthday && (benefit.birthday_period==='month'?birthday.slice(5,7)===date.slice(5,7):birthday.slice(5)===date.slice(5))?String(year):null;
 return null;
}
// Sin configuración explícita se mantiene el límite histórico de una vez por período.
export function usageAvailability(db,cardId,benefitId,period,now=new Date()) {
 const setting=db.prepare('SELECT max_per_day FROM benefit_usage_limits WHERE benefit_id=?').get(benefitId);
 if(!setting){const used=db.prepare('SELECT COUNT(*) AS n FROM extra_rewards WHERE card_id=? AND benefit_id=? AND period_key=?').get(cardId,benefitId,period).n;return {allowed:used<1,limit:1,used,mode:'period'};}
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const used=db.prepare("SELECT COUNT(*) AS n FROM extra_rewards r JOIN purchases p ON p.id=r.purchase_id WHERE r.card_id=? AND r.benefit_id=? AND r.period_key IS NOT NULL AND date(p.created_at,'-3 hours')=?").get(cardId,benefitId,day).n;
 return {allowed:setting.max_per_day===0||used<setting.max_per_day,limit:setting.max_per_day,used,mode:'day'};
}
/** Ejecutar dentro de la misma transacción que registra la compra. */
export function applyBenefits(db, {businessId,cardId,purchaseId,amountMinor,now = new Date(),recordPoints = false,eligibilityAmountMinor = amountMinor}) {
 const birthday=db.prepare('SELECT p.birthday FROM cards c LEFT JOIN customer_profiles p ON p.user_id=c.user_id WHERE c.id=? AND c.business_id=?').get(cardId,businessId)?.birthday;
 const benefits=db.prepare('SELECT b.*, d.day_of_month, bp.period AS birthday_period, s.starts_on,s.ends_on,COALESCE(s.weekdays,127) AS weekdays FROM extra_benefits b LEFT JOIN benefit_month_days d ON d.benefit_id=b.id LEFT JOIN benefit_birthday_periods bp ON bp.benefit_id=b.id LEFT JOIN benefit_schedule s ON s.benefit_id=b.id WHERE b.business_id=? AND b.active=1 ORDER BY b.created_at,b.id').all(businessId);
 let awarded=0;
 for(const b of benefits){
   if(!scheduleAllows(b,now))continue;
   if(db.prepare('SELECT 1 FROM benefit_first_purchase WHERE benefit_id=?').get(b.id))continue;
   if(eligibilityAmountMinor < b.minimum_minor) continue;
   const temporal=['weekday','month','birthday'].includes(b.kind);
   const period=temporalPeriod(b,birthday,now);
   if(temporal&&!period)continue;
   if(period){
     const usage=usageAvailability(db,cardId,b.id,period,now);
     const existingPurchase=db.prepare('SELECT 1 FROM extra_rewards WHERE card_id=? AND benefit_id=? AND purchase_id=? AND period_key=?').get(cardId,b.id,purchaseId,period);
     if(!usage.allowed||existingPurchase)continue;
     db.prepare('INSERT INTO extra_rewards(id,card_id,benefit_id,business_id,purchase_id,description,period_key) VALUES (?,?,?,?,?,?,?)').run(getRandomUUID(),cardId,b.id,businessId,purchaseId,b.reward,period);awarded++;continue;
   }
   const current=db.prepare('SELECT balance FROM extra_progress WHERE card_id=? AND benefit_id=?').get(cardId,b.id)?.balance ?? 0;
   const gain=b.kind==='stamps'?1:Math.floor(amountMinor/b.points_step_minor);
   if(recordPoints && b.kind==='points') db.prepare('INSERT INTO purchase_points(purchase_id,business_id,benefit_id,benefit_name,points) VALUES (?,?,?,?,?)').run(purchaseId,businessId,b.id,b.name,gain);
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
