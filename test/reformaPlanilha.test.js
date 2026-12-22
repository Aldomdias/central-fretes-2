import test from 'node:test';
import assert from 'node:assert/strict';
import { lerBaseReforma, montarBaseReforma } from '../src/utils/reformaPlanilha.js';

const transportadoras = [{ id: 'a', nome: 'Alfa', status: 'Ativa' }, { id: 'b', nome: 'Beta' }];
const configs = [{ transportadoraId: 'a', regime: 'REAL', pisCofins: 9.25, desconto: 0, aplicarReducao: true }];

test('baixar e importar sem mexer não altera nada', () => {
  const r = lerBaseReforma(montarBaseReforma(transportadoras, configs), transportadoras, configs);
  assert.deepEqual([r.alteracoes.length, r.iguais, r.semRegime, r.erros.length], [0, 1, 1, 0]);
});

test('importa por ID ou nome, com vírgula decimal, e aponta erros', () => {
  const r = lerBaseReforma([
    { ID: 'b', Transportadora: 'Beta', Regime: 'lucro presumido', '% PIS/Cofins': '3,65', '% Desconto': 5.81, 'Aplicar redução': '' },
    { ID: '', Transportadora: 'alfa', Regime: 'Simples Nacional' },
    { ID: 'x', Transportadora: 'Gama', Regime: 'Lucro Real' },
    { ID: 'a', Transportadora: 'Alfa', Regime: 'Outro' },
  ], transportadoras, configs);
  assert.deepEqual(r.alteracoes[0].config, { regime: 'PRESUMIDO', pisCofins: 3.65, desconto: 5.81, aplicarReducao: true });
  assert.equal(r.alteracoes[1].config.regime, 'SIMPLES');
  assert.equal(r.erros.length, 2);
});
