import test from 'node:test';
import assert from 'node:assert/strict';
import { decididoViaApi, filtrarHistorico, resumirHistorico, nfSerieDaChave } from '../src/utils/historicoAutorizacoes.js';

const chaveNf = `${'35'.padEnd(22, '0')}002${'000012345'}${'0'.repeat(10)}`;
const base = [
  { id: 'a', status: 'AUTORIZADA', valor_autorizado: 733.6, chave_cte: '11112223334445556667778889990000231000028475', transportadora: 'TRANSGP', decidido_por: 'API - souza@cantu.inc', decidido_em: '2026-12-15T11:52:56Z', enviado_em: '2026-11-18T21:04:17Z', observacao_gestor: 'APROVADO TESTE' },
  { id: 'b', status: 'RECUSADA', valor_autorizado: 0, chave_cte: '999', numero_pedido: '8515393', transportadora: 'OUTRA', decidido_por: 'Leticia', decidido_em: '2026-12-14T12:00:00Z', enviado_em: '2026-12-14T08:00:00Z', chave_nfe: chaveNf },
  { id: 'c', status: 'AUTORIZADA', valor_autorizado: 100, transportadora: 'OUTRA', decidido_por: 'Arthur', decidido_em: '2026-12-11T12:00:00Z', enviado_em: '2026-12-11T08:00:00Z' },
];

test('ordena pela data da decisao (mais recente primeiro) e nao pela entrada na fila', () => {
  assert.deepEqual(filtrarHistorico(base).map((i) => i.id), ['a', 'b', 'c']);
  assert.deepEqual(filtrarHistorico(base, { ordem: 'antigas' }).map((i) => i.id), ['c', 'b', 'a']);
});

test('busca por final da chave do CT-e, pedido, quem decidiu e numero da NF', () => {
  assert.deepEqual(filtrarHistorico(base, { busca: '231000028475' }).map((i) => i.id), ['a']);
  assert.deepEqual(filtrarHistorico(base, { busca: '8515393' }).map((i) => i.id), ['b']);
  assert.deepEqual(filtrarHistorico(base, { busca: 'arthur' }).map((i) => i.id), ['c']);
  assert.deepEqual(filtrarHistorico(base, { busca: '12345 serie' }).length, 0);
  assert.deepEqual(filtrarHistorico(base, { busca: '12345' }).map((i) => i.id), ['b']);
});

test('filtros de status, origem da decisao e transportadora', () => {
  assert.deepEqual(filtrarHistorico(base, { status: 'RECUSADA' }).map((i) => i.id), ['b']);
  assert.deepEqual(filtrarHistorico(base, { origemDecisao: 'API' }).map((i) => i.id), ['a']);
  assert.deepEqual(filtrarHistorico(base, { origemDecisao: 'MANUAL' }).map((i) => i.id), ['b', 'c']);
  assert.deepEqual(filtrarHistorico(base, { transportadora: 'OUTRA' }).map((i) => i.id), ['b', 'c']);
});

test('filtro de periodo pela data da decisao', () => {
  assert.deepEqual(filtrarHistorico(base, { de: '2026-12-14', ate: '2026-12-15' }).map((i) => i.id), ['a', 'b']);
  assert.deepEqual(filtrarHistorico(base, { ate: '2026-12-12' }).map((i) => i.id), ['c']);
});

test('resumo e deteccao de decisao via API', () => {
  assert.equal(decididoViaApi(base[0]), true);
  assert.equal(decididoViaApi(base[1]), false);
  assert.deepEqual(resumirHistorico(base), { total: 3, autorizadas: 2, recusadas: 1, valorAutorizado: 833.6 });
  assert.equal(nfSerieDaChave(chaveNf).numero, '12345');
});
