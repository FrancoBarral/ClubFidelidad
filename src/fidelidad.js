/** Reglas puras de un programa de sellos. No maneja autenticación ni persistencia. */
const MAX_TARGET = 100;

function integer(value, min, max, name) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${name}: valor inválido`);
  }
}
function text(value, name) {
  if (typeof value !== 'string' || !value.trim() || value.length > 200) {
    throw new TypeError(`${name}: valor inválido`);
  }
}
function validateProgram(program) {
  if (!program || typeof program !== 'object') throw new TypeError('Programa inválido');
  text(program.id, 'Programa');
  text(program.businessId, 'Negocio');
  text(program.rewardDescription, 'Beneficio');
  integer(program.target, 1, MAX_TARGET, 'Meta');
  integer(program.minimumAmountMinor, 0, Number.MAX_SAFE_INTEGER, 'Monto mínimo');
}
function validateState(state, program) {
  if (!state || state.programId !== program.id || state.businessId !== program.businessId) {
    throw new Error('La tarjeta no pertenece al programa');
  }
  integer(state.stamps, 0, program.target - 1, 'Sellos');
  if (!Array.isArray(state.rewards) || !Array.isArray(state.purchaseIds)) throw new TypeError('Estado inválido');
}
/** Crear una relación entre tarjeta y programa; IDs provienen de la capa persistente. */
export function createProgress({ businessId, programId }) {
  text(businessId, 'Negocio'); text(programId, 'Programa');
  return { businessId, programId, stamps: 0, rewards: [], purchaseIds: [] };
}
/** Un sello por compra elegible; el premio emitido queda disponible para un canje. */
export function recordPurchase(state, program, purchase) {
  validateProgram(program); validateState(state, program);
  if (!purchase || typeof purchase !== 'object') throw new TypeError('Compra inválida');
  text(purchase.id, 'Compra');
  integer(purchase.amountMinor, 1, Number.MAX_SAFE_INTEGER, 'Importe');
  if (state.purchaseIds.includes(purchase.id)) throw new Error('Compra ya registrada');
  if (purchase.amountMinor < program.minimumAmountMinor) throw new Error('La compra no alcanza el mínimo');
  const nextStamps = state.stamps + 1;
  const completes = nextStamps === program.target;
  if (completes) {
    text(purchase.rewardId, 'Recompensa');
    if (state.rewards.some(r => r.id === purchase.rewardId)) throw new Error('Recompensa duplicada');
  }
  const reward = completes ? { id: purchase.rewardId, description: program.rewardDescription, status: 'available' } : null;
  return {
    ...state,
    stamps: completes ? 0 : nextStamps,
    purchaseIds: [...state.purchaseIds, purchase.id],
    rewards: reward ? [...state.rewards, reward] : [...state.rewards],
  };
}
/** Solo puede canjearse una recompensa disponible. */
export function redeemReward(state, program, rewardId) {
  validateProgram(program); validateState(state, program); text(rewardId, 'Recompensa');
  const reward = state.rewards.find(item => item.id === rewardId);
  if (!reward || reward.status !== 'available') throw new Error('Recompensa no disponible');
  return { ...state, rewards: state.rewards.map(item => item.id === rewardId ? { ...item, status: 'redeemed' } : item) };
}
