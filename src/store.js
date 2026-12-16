import { applyBenefits } from './extras.js';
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
export function purchase(db, { actorId, businessId, cardId, programId, amountMinor, purchaseId, rewardId, idempotencyKey, baseEnabled = true }) {
  for (const value of [cardId, programId, purchaseId, rewardId, idempotencyKey]) identifier(value);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new Error('Importe inválido');
  return transaction(db, () => {
    requireStaff(db, actorId, businessId);
    const existing = db.prepare('SELECT id, card_id, program_id, amount_minor FROM purchases WHERE business_id = ? AND idempotency_key = ?').get(businessId, idempotencyKey);
    if (existing) {
      if (existing.card_id !== cardId || existing.program_id !== programId || existing.amount_minor !== amountMinor) throw new Error('Clave de operación ya utilizada');
      return { purchaseId: existing.id, repeated: true };
    }
    const card = db.prepare("SELECT id FROM cards WHERE id = ? AND business_id = ? AND status = 'active'").get(cardId, businessId);
    const program = db.prepare('SELECT target, minimum_minor, reward FROM programs WHERE id = ? AND business_id = ? AND active = 1').get(programId, businessId);
    if (!card || !program || (baseEnabled && amountMinor < program.minimum_minor)) throw new Error('Compra no válida');
    const current = db.prepare('SELECT stamps FROM progress WHERE card_id = ? AND program_id = ?').get(cardId, programId)?.stamps ?? 0;
    if (baseEnabled && current >= program.target) throw new Error('Estado de programa inválido');
    db.prepare('INSERT INTO purchases (id,business_id,card_id,program_id,actor_id,amount_minor,idempotency_key) VALUES (?,?,?,?,?,?,?)').run(purchaseId,businessId,cardId,programId,actorId,amountMinor,idempotencyKey);
    const complete = baseEnabled && current + 1 === program.target;
    if (baseEnabled) db.prepare('INSERT INTO progress (card_id,program_id,business_id,stamps) VALUES (?,?,?,?) ON CONFLICT(card_id,program_id) DO UPDATE SET stamps=excluded.stamps').run(cardId,programId,businessId,complete ? 0 : current + 1);
    if (complete) db.prepare('INSERT INTO rewards (id,card_id,program_id,business_id,purchase_id,description) VALUES (?,?,?,?,?,?)').run(rewardId,cardId,programId,businessId,purchaseId,program.reward);
    const extraRewards = applyBenefits(db, {businessId,cardId,purchaseId,amountMinor});
    return { purchaseId, repeated: false, rewardCreated: complete || extraRewards > 0, extraRewards };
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
