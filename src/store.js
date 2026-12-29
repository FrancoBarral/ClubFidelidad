import { applyBenefits, temporalPeriod, usageAvailability, scheduleAllows } from './extras.js';
import { discountPercent,discountAmount } from './discounts.js';
/** Operaciones transaccionales internas. El llamador debe proporcionar identidad verificada. */
function identifier(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > 200) throw new Error('Identificador inválido');
}
function requireStaff(db, actorId, businessId) {
  identifier(actorId); identifier(businessId);
  const membership = db.prepare('SELECT role FROM business_memberships WHERE user_id = ? AND business_id = ?').get(actorId, businessId);
  if (!membership || !['owner', 'admin', 'staff'].includes(membership.role)) throw new Error('Operación no autorizada');
}
function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = fn(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}
/** Identificadores e identidad se generan y verifican en una capa de servicio confiable. */
export function purchase(db, { actorId, businessId, cardId, programId, amountMinor, purchaseId, rewardId, idempotencyKey, baseEnabled = true, discountBenefitId = undefined, discountRewardId = undefined }) {
  for (const value of [cardId, programId, purchaseId, rewardId, idempotencyKey]) identifier(value);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new Error('Importe inválido');
  return transaction(db, () => {
    requireStaff(db, actorId, businessId);
    const existing = db.prepare('SELECT id, card_id, program_id, amount_minor FROM purchases WHERE business_id = ? AND idempotency_key = ?').get(businessId, idempotencyKey);
    if (existing) {
      const previous=db.prepare('SELECT benefit_id,gross_minor FROM purchase_discounts WHERE purchase_id=? AND business_id=?').get(existing.id,businessId);
      const previousReward=db.prepare('SELECT reward_id FROM purchase_discount_rewards WHERE purchase_id=?').get(existing.id);
      if ((previousReward?.reward_id??undefined)!==discountRewardId || existing.card_id !== cardId || existing.program_id !== programId || (previous?.gross_minor ?? existing.amount_minor) !== amountMinor || (!discountRewardId && (previous?.benefit_id ?? undefined)!==discountBenefitId)) throw new Error('Clave de operación ya utilizada');
      return { purchaseId: existing.id, repeated: true };
    }
    const card = db.prepare("SELECT id FROM cards WHERE id = ? AND business_id = ? AND status = 'active'").get(cardId, businessId);
    const program = db.prepare('SELECT target, minimum_minor, reward FROM programs WHERE id = ? AND business_id = ? AND active = 1').get(programId, businessId);
    if (!card || !program) throw new Error('Compra no válida');
    if(discountBenefitId&&discountRewardId)throw new Error('Seleccioná un solo descuento.');
    let discount=null;
    if(discountRewardId){
      identifier(discountRewardId);
      const b=db.prepare("SELECT b.id,b.name,b.minimum_minor,r.description,r.id AS reward_id FROM extra_rewards r JOIN extra_benefits b ON b.id=r.benefit_id AND b.business_id=r.business_id WHERE r.id=? AND r.card_id=? AND r.business_id=? AND r.status='available'").get(discountRewardId,cardId,businessId);
      const percent=b&&discountPercent(b.description);if(!percent||amountMinor<b.minimum_minor)throw new Error('El descuento ya no está disponible o no cumple las condiciones.');
      const cap=db.prepare('SELECT cap_minor FROM benefit_discount_caps WHERE benefit_id=?').get(b.id)?.cap_minor;discount={id:b.id,name:b.name,percent,value:Math.min(discountAmount(amountMinor,percent),cap??Infinity),rewardId:b.reward_id};
    }
    if(discountBenefitId){
      identifier(discountBenefitId);
      const b=db.prepare("SELECT b.*,d.day_of_month,bp.period AS birthday_period FROM extra_benefits b LEFT JOIN benefit_month_days d ON d.benefit_id=b.id LEFT JOIN benefit_birthday_periods bp ON bp.benefit_id=b.id WHERE b.id=? AND b.business_id=? AND b.active=1 AND b.kind IN ('weekday','month','birthday')").get(discountBenefitId,businessId);
      const birthday=db.prepare('SELECT p.birthday FROM cards c LEFT JOIN customer_profiles p ON p.user_id=c.user_id WHERE c.id=? AND c.business_id=?').get(cardId,businessId)?.birthday;
      const first=b&&!!db.prepare('SELECT 1 FROM benefit_first_purchase WHERE benefit_id=?').get(b.id);
      const hasPurchases=first&&!!db.prepare('SELECT 1 FROM purchases p JOIN cards old ON old.id=p.card_id WHERE old.user_id=(SELECT user_id FROM cards WHERE id=?) AND p.business_id=? LIMIT 1').get(cardId,businessId);
      const period=first?'first_purchase':b&&temporalPeriod(b,birthday);const percent=b&&discountPercent(b.reward);
      const schedule=b&&db.prepare('SELECT starts_on,ends_on,weekdays FROM benefit_schedule WHERE benefit_id=?').get(b.id);
      if(!period||!percent||!scheduleAllows(schedule)||amountMinor<b.minimum_minor||(first?hasPurchases:!usageAvailability(db,cardId,b.id,period).allowed))throw new Error('El descuento ya no está disponible o no cumple las condiciones.');
      const cap=db.prepare('SELECT cap_minor FROM benefit_discount_caps WHERE benefit_id=?').get(b.id)?.cap_minor;const value=Math.min(discountAmount(amountMinor,percent),cap??Infinity);if(value>=amountMinor)throw new Error('El descuento ya no está disponible o no cumple las condiciones.');
      discount={id:b.id,name:b.name,percent,value,period,first};
    }
    const netAmount=amountMinor-(discount?.value||0);
    const earnsBase = baseEnabled && amountMinor >= program.minimum_minor;
    const current = db.prepare('SELECT stamps FROM progress WHERE card_id = ? AND program_id = ?').get(cardId, programId)?.stamps ?? 0;
    if (earnsBase && current >= program.target) throw new Error('Estado de programa inválido');
    db.prepare('INSERT INTO purchases (id,business_id,card_id,program_id,actor_id,amount_minor,idempotency_key) VALUES (?,?,?,?,?,?,?)').run(purchaseId,businessId,cardId,programId,actorId,netAmount,idempotencyKey);
    const complete = earnsBase && current + 1 === program.target;
    if (earnsBase) db.prepare('INSERT INTO progress (card_id,program_id,business_id,stamps) VALUES (?,?,?,?) ON CONFLICT(card_id,program_id) DO UPDATE SET stamps=excluded.stamps').run(cardId,programId,businessId,complete ? 0 : current + 1);
    if (complete) db.prepare('INSERT INTO rewards (id,card_id,program_id,business_id,purchase_id,description) VALUES (?,?,?,?,?,?)').run(rewardId,cardId,programId,businessId,purchaseId,program.reward);
    if(discount)db.prepare('INSERT INTO purchase_discounts(purchase_id,business_id,benefit_id,benefit_name,percent,gross_minor,discount_minor) VALUES (?,?,?,?,?,?,?)').run(purchaseId,businessId,discount.id,discount.name,discount.percent,amountMinor,discount.value);
    if(discount?.rewardId)db.prepare('INSERT INTO purchase_discount_rewards(purchase_id,reward_id) VALUES (?,?)').run(purchaseId,discount.rewardId);
    const extraRewards = applyBenefits(db, {businessId,cardId,purchaseId,amountMinor:netAmount,eligibilityAmountMinor:amountMinor,recordPoints:true});
    if(discount?.first)db.prepare("INSERT INTO extra_rewards(id,card_id,benefit_id,business_id,purchase_id,description,period_key,status,redeemed_by,redeemed_at) VALUES (?,?,?,?,?,?,?,'redeemed',?,CURRENT_TIMESTAMP)").run(rewardId,cardId,discount.id,businessId,purchaseId,`${discount.percent}% de descuento`,discount.period,actorId);
    if(discount?.rewardId){const result=db.prepare("UPDATE extra_rewards SET status='redeemed',redeemed_by=?,redeemed_at=CURRENT_TIMESTAMP WHERE id=? AND card_id=? AND business_id=? AND status='available'").run(actorId,discount.rewardId,cardId,businessId);if(result.changes!==1)throw new Error('El descuento ya no está disponible o no cumple las condiciones.');}
    if(discount&&!discount.first&&!discount.rewardId){const result=db.prepare("UPDATE extra_rewards SET status='redeemed',redeemed_by=?,redeemed_at=CURRENT_TIMESTAMP WHERE card_id=? AND benefit_id=? AND period_key=? AND purchase_id=? AND status='available'").run(actorId,cardId,discount.id,discount.period,purchaseId);if(result.changes!==1)throw new Error('El descuento ya no está disponible o no cumple las condiciones.');}
    db.prepare('UPDATE purchases SET points_recorded=1 WHERE id=? AND business_id=?').run(purchaseId,businessId);
    return { purchaseId, repeated: false, rewardCreated: complete || extraRewards > (discount&&!discount.first&&!discount.rewardId?1:0), extraRewards, grossMinor:amountMinor, discountMinor:discount?.value||0, totalMinor:netAmount };
  });
}
export function redeem(db, { actorId, businessId, rewardId }) {
  identifier(rewardId);
  return transaction(db, () => {
    requireStaff(db, actorId, businessId);
    const result = db.prepare("UPDATE rewards SET status='redeemed', redeemed_by=?, redeemed_at=CURRENT_TIMESTAMP WHERE id=? AND business_id=? AND status='available'").run(actorId,rewardId,businessId);
    if (result.changes !== 1) throw new Error('Recompensa no disponible');
  });
}
