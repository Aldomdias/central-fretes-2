import test from 'node:test';
import assert from 'node:assert/strict';
import { DESCRICOES_TABELAS_ADA, MAPA_SUPABASE_ADA, TABELAS_ADA_PRIORITARIAS, dominioDaTabela, fonteSeguraParaAda } from '../api/_adaMapaSupabase.mjs';
import { TABELAS } from '../api/_iaAgente.mjs';
import { FERRAMENTAS_ADA } from '../scripts/ada/nucleo.mjs';

test('mapa cobre os dominios operacionais prioritarios', () => {
  assert.deepEqual(Object.keys(MAPA_SUPABASE_ADA), ['FATURAS', 'AUDITORIA_CTE', 'TABELAS_FRETE', 'SAP_FINANCEIRO', 'PROVISAO', 'OPERACAO']);
  for (const tabela of TABELAS_ADA_PRIORITARIAS) assert.ok(TABELAS[tabela], `descricao ausente: ${tabela}`);
  assert.equal(dominioDaTabela('faturas'), 'FATURAS');
  assert.equal(dominioDaTabela('provisao_ctes_snapshot_itens'), 'PROVISAO');
});

test('fontes sensiveis e nao operacionais nunca entram no mapa', () => {
  for (const tabela of TABELAS_ADA_PRIORITARIAS) assert.equal(fonteSeguraParaAda(tabela), true, tabela);
  for (const tabela of ['usuarios_central', 'transportadora_portal_tokens', 'transportadora_dados_bancarios', 'bkp_faturas', 'tmp_chaves', 'realizado_ctes_lixeira']) {
    assert.equal(fonteSeguraParaAda(tabela), false, tabela);
  }
});

test('ADA local recebe o mapa nas ferramentas somente leitura', () => {
  const consulta = FERRAMENTAS_ADA.find((f) => f.function.name === 'consultar_tabela');
  const permitidas = consulta.function.parameters.properties.tabela.enum;
  for (const tabela of Object.keys(DESCRICOES_TABELAS_ADA)) assert.ok(permitidas.includes(tabela), tabela);
  assert.ok(permitidas.includes('faturas'));
  assert.ok(!permitidas.some((t) => /token|senha|bkp|backup|tmp_/i.test(t)));
});
