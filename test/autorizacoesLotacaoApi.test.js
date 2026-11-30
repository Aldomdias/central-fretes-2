import test from 'node:test';
import assert from 'node:assert/strict';
import { chaveValida, montarItem, parseValor, validarDecisao } from '../api/_autorizacoesLotacao.mjs';

test('chaveValida exige chave configurada e igual', () => {
  assert.equal(chaveValida('abc', 'abc'), true);
  assert.equal(chaveValida('abd', 'abc'), false);
  assert.equal(chaveValida('abc', ''), false);
  assert.equal(chaveValida(undefined, 'abc'), false);
});

test('parseValor aceita formato BR e numerico', () => {
  assert.equal(parseValor('1.234,56'), 1234.56);
  assert.equal(parseValor('R$ 367,70'), 367.7);
  assert.equal(parseValor(2552.72), 2552.72);
  assert.equal(parseValor(''), null);
});

test('montarItem reproduz as colunas da tela (linha 2335843)', () => {
  const item = montarItem({
    id: 'x', status: 'PENDENTE', valor_nf: 122719.63, valor_cte: 8723.18,
    valor_calculado: 6170.46, valor_divergente: 2552.72, cidade_origem: 'ITAJAI', cidade_destino: 'SAO BERNARDO DO CAMPO',
  });
  assert.equal(item.frete_atual, 6170.46);
  assert.equal(item.frete_com_adicional, 8723.18);
  assert.equal(item.percentual_nf_atual, 5.03);
  assert.equal(item.percentual_nf_com_adicional, 7.11);
  assert.equal(item.valor_sugerido, 2552.72);
  assert.equal(item.decisao, null);
});

test('validarDecisao: justificativa e valor obrigatorios', () => {
  assert.equal(validarDecisao({ id: '1', decisao: 'AUTORIZAR', valor_autorizado: 10 }).ok, false);
  assert.equal(validarDecisao({ id: '1', decisao: 'AUTORIZAR', justificativa: 'ok', valor_autorizado: 0 }).ok, false);
  assert.equal(validarDecisao({ id: '1', decisao: 'TALVEZ', justificativa: 'ok' }).ok, false);
  assert.equal(validarDecisao({ decisao: 'RECUSAR', justificativa: 'ok' }).ok, false);
  const aut = validarDecisao({ id: '1', decisao: 'autorizar', valor_autorizado: '2.552,72', justificativa: 'Aprovado', decidido_por: 'Maria' });
  assert.equal(aut.ok, true);
  assert.equal(aut.decisao.valor, 2552.72);
  assert.equal(aut.decisao.decidido_por, 'API - Maria');
  const rec = validarDecisao({ id: '1', decisao: 'RECUSAR', justificativa: 'Fora da tabela', valor_autorizado: 999 });
  assert.equal(rec.ok, true);
  assert.equal(rec.decisao.valor, 0);
  assert.equal(rec.decisao.autorizar, false);
});
