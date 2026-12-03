import test from 'node:test';
import assert from 'node:assert/strict';
import { analisarEntradaCtes, calcularMetaLancamento, recalcularMetaSalva, reconstruirItensMeta } from '../src/utils/metaLancamentoCte.js';

const itens = Array.from({ length: 600 }, (_, i) => ({
  situacao: i % 5 === 0 ? 'NAO_LANCADO' : (i % 17 === 0 ? 'APOS_MES' : 'NO_MES'),
  created_at: i % 47 === 0 ? null : new Date(Date.UTC(2026, 10, 5 + (i % 28), 2)).toISOString(),
  data_emissao: `2026-11-${String(1 + (i % 25)).padStart(2, '0')}`,
  valor_cte: 100 + i, transportadora: `T${i % 4}`,
}));
const calc = (corte, janela, meta) => {
  const m = calcularMetaLancamento(itens, '2026-11', corte, meta);
  m.entrada = analisarEntradaCtes(itens, '2026-11', corte, janela, meta);
  return m;
};
// Soma de ponto flutuante: compara em centavos.
const norm = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)));
const salva = JSON.parse(JSON.stringify(calc('2026-11-30', 3, 95)));
const itensSalvos = itens.filter((c) => c.situacao !== 'NO_MES');

test('provisao salva recalcula igual ao calculo ao vivo', () => {
  const base = reconstruirItensMeta(salva, itensSalvos);
  for (const [corte, janela, meta] of [['2026-11-30', 3, 95], ['2026-11-27', 3, 90], ['2026-11-30', 7, 80], ['2026-12-02', 0, 99]]) {
    assert.deepEqual(norm(recalcularMetaSalva(salva, base, { corte, janela, meta })), norm(calc(corte, janela, meta)));
  }
});

test('salvo sem detalhe por dia ou divergente fica travado', () => {
  assert.equal(reconstruirItensMeta({ ...salva, entrada: undefined }, itensSalvos), null);
  assert.equal(reconstruirItensMeta(salva, itensSalvos.slice(1)), null);
});
