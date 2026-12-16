import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProgress, recordPurchase, redeemReward } from '../src/fidelidad.js';
const program = { id: 'programa-1', businessId: 'barral', target: 2, minimumAmountMinor: 10000, rewardDescription: '10 % de descuento' };
const initial = () => createProgress({ businessId: 'barral', programId: 'programa-1' });
test('acumula, emite premio al completar y permite un solo canje', () => {
  const original = initial();
  const one = recordPurchase(original, program, { id: 'compra-1', amountMinor: 15000 });
  assert.equal(original.stamps, 0); assert.equal(one.stamps, 1);
  const two = recordPurchase(one, program, { id: 'compra-2', amountMinor: 15000, rewardId: 'premio-1' });
  assert.equal(two.stamps, 0); assert.equal(two.rewards[0].status, 'available');
  const redeemed = redeemReward(two, program, 'premio-1');
  assert.equal(redeemed.rewards[0].status, 'redeemed');
  assert.throws(() => redeemReward(redeemed, program, 'premio-1'), /no disponible/);
});
test('rechaza compras repetidas y montos que no alcanzan el mínimo', () => {
  const one = recordPurchase(initial(), program, { id: 'compra-1', amountMinor: 10000 });
  assert.throws(() => recordPurchase(one, program, { id: 'compra-1', amountMinor: 10000 }), /ya registrada/);
  assert.throws(() => recordPurchase(one, program, { id: 'compra-2', amountMinor: 9999 }), /mínimo/);
  assert.throws(() => recordPurchase(one, program, { id: 'compra-2', amountMinor: 1.5 }), /inválido/);
});
test('impide aplicar reglas de otro negocio o programa', () => {
  assert.throws(() => recordPurchase(initial(), { ...program, businessId: 'otro' }, { id: 'x', amountMinor: 10000 }), /no pertenece/);
});
test('requiere identificador de premio cuando se alcanza la meta', () => {
  const one = recordPurchase(initial(), program, { id: 'compra-1', amountMinor: 10000 });
  assert.throws(() => recordPurchase(one, program, { id: 'compra-2', amountMinor: 10000 }), /Recompensa/);
});
