import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularMetaPagamento, gerarLaudoMetaPagamentoHtml, planilhaMetaPagamento, vencimentoUtil } from '../src/utils/metaPagamentoPrazo.js';

const f = (extra) => ({ id: Math.random(), numero_fatura: '1', transportadora: 'A<b>', status: 'PAGA', valor_fatura: 100, data_vencimento: '2026-11-10', data_pagamento: '2026-11-10', ...extra });

test('vencimento em fim de semana/feriado vai ao proximo dia util', () => {
  assert.equal(vencimentoUtil('2026-11-07'), '2026-11-09');
  assert.equal(vencimentoUtil('2026-11-20'), '2026-11-23'); // sexta feriado
  assert.equal(vencimentoUtil('2026-04-03'), '2026-04-06'); // sexta santa
  assert.equal(vencimentoUtil('2026-02-16'), '2026-02-18'); // carnaval
  assert.equal(vencimentoUtil('2027-01-01'), '2027-01-04');
});

test('so pagas entram no %, abertas vencidas aparecem a parte', () => {
  const m = calcularMetaPagamento([
    f(), f({ data_vencimento: '2026-11-07', data_pagamento: '2026-11-09' }), f({ data_pagamento: '2026-11-12', status: 'PAGA_COM_DIVERGENCIA' }),
    f({ status: 'RECEBIDA', data_pagamento: null }), f({ status: 'CANCELADA' }), f({ baixada_saneamento: true }), f({ dup: true }),
    f({ data_pagamento: null }), f({ sap_estorno_status: 'ESTORNADA_SEM_RELANÇAMENTO' }), f({ data_vencimento: '2026-10-10' }),
  ], { mes: '2026-11', hoje: '2026-12-02', duplicada: (x) => x.dup });
  assert.equal(m.pagas.qtd, 3);
  assert.equal(m.situacoes.NO_PRAZO.qtd, 2);
  assert.equal(m.situacoes.ABERTA_VENCIDA.qtd, 2);
  assert.equal(m.situacoes.SEM_DATA.qtd, 1);
  assert.deepEqual([m.fora.canceladas.qtd, m.fora.baixadas.qtd, m.fora.duplicadas.qtd], [1, 1, 1]);
  assert.equal(m.atingiu, false);
  assert.equal(m.pctComAbertas, 40);
  const html = gerarLaudoMetaPagamentoHtml(m);
  assert.ok(html.includes('66,6%') && html.includes('A&lt;b&gt;') && !html.includes('A<b>'));
  assert.equal(planilhaMetaPagamento(m).linhas.length, 6);
});

test('mes vazio nao atinge a meta', () => {
  assert.equal(calcularMetaPagamento([], { mes: '2026-11' }).atingiu, false);
});
