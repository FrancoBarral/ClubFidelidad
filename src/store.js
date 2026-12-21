import { applyBenefits, temporalPeriod, usageAvailability } from './extras.js';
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
export function purchase(db, { actorId, businessId, cardId, programId, amountMinor, purchaseId, rewardId, idempotencyKey, baseEnabled = true, discountBenefitId = undefined }) {
  for (const value of [cardId, programId, purchaseId, rewardId, idempotencyKey]) identifier(value);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new Error('Importe inválido');
  return transaction(db, () => {
    requireStaff(db, actorId, businessId);
    const existing = db.prepare('SELECT id, card_id, program_id, amount_minor FROM purchases WHERE business_id = ? AND idempotency_key = ?').get(businessId, idempotencyKey);
    if (existing) {
      const previous=db.prepare('SELECT benefit_id,gross_minor FROM purchase_discounts WHERE purchase_id=? AND business_id=?').get(existing.id,businessId);
      if (existing.card_id !== cardId || existing.program_id !== programId || (previous?.gross_minor ?? existing.amount_minor) !== amountMinor || (previous?.benefit_id ?? undefined)!==discountBenefitId) throw new Error('Clave de operación ya utilizada');
      return { purchaseId: existing.id, repeated: true };
    }
    const card = db.prepare("SELECT id FROM cards WHERE id = ? AND business_id = ? AND status = 'active'").get(cardId, businessId);
    const program = db.prepare('SELECT target, minimum_minor, reward FROM programs WHERE id = ? AND business_id = ? AND active = 1').get(programId, businessId);
    if (!card || !program) throw new Error('Compra no válida');
    let discount=null;
    if(discountBenefitId){
      identifier(discountBenefitId);
      const b=db.prepare("SELECT b.*,d.day_of_month,bp.period AS birthday_period FROM extra_benefits b LEFT JOIN benefit_month_days d ON d.benefit_id=b.id LEFT JOIN benefit_birthday_periods bp ON bp.benefit_id=b.id WHERE b.id=? AND b.business_id=? AND b.active=1 AND b.kind IN ('weekday','month','birthday')").get(discountBenefitId,businessId);
      const birthday=db.prepare('SELECT p.birthday FROM cards c LEFT JOIN customer_profiles p ON p.user_id=c.user_id WHERE c.id=? AND c.business_id=?').get(cardId,businessId)?.birthday;
      const period=b&&temporalPeriod(b,birthday);const percent=b&&discountPercent(b.reward);
      if(!period||!percent||amountMinor<b.minimum_minor||!usageAvailability(db,cardId,b.id,period).allowed)throw new Error('El descuento ya no está disponible o no cumple las condiciones.');
      const value=discountAmount(amountMinor,percent);if(value>=amountMinor)throw new Error('El descuento ya no está disponible o no cumple las condiciones.');
      discount={id:b.id,name:b.name,percent,value,period};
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
    const extraRewards = applyBenefits(db, {businessId,cardId,purchaseId,amountMinor:netAmount,eligibilityAmountMinor:amountMinor,recordPoints:true});
    if(discount){const result=db.prepare("UPDATE extra_rewards SET status='redeemed',redeemed_by=?,redeemed_at=CURRENT_TIMESTAMP WHERE card_id=? AND benefit_id=? AND period_key=? AND purchase_id=? AND status='available'").run(actorId,cardId,discount.id,discount.period,purchaseId);if(result.changes!==1)throw new Error('El descuento ya no está disponible o no cumple las condiciones.');}
    db.prepare('UPDATE purchases SET points_recorded=1 WHERE id=? AND business_id=?').run(purchaseId,businessId);
    return { purchaseId, repeated: false, rewardCreated: complete || extraRewards > (discount?1:0), extraRewards, grossMinor:amountMinor, discountMinor:discount?.value||0, totalMinor:netAmount };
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
