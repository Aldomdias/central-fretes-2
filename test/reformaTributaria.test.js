import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PREFIXO_VERSAO_REFORMA, criarContextoReforma, setContextoReforma, setDataSimulacao, calcularFreteReforma,
  resolverConfigReforma, planejarPropagacao, escalarLinhaReforma, origemNaData, fatorReducao,
} from '../src/utils/reformaTributaria.js';
import { calcularItem } from '../src/utils/calculoFrete.js';
import { calcularItemTabela } from '../src/utils/realizadoLocalEngine.js';
import { processarCte, normalizarTransportadoras, expandirTabelasAlternativasOficiais } from '../src/services/auditoriaCteProcessamentoService.js';

const contexto = criarContextoReforma({
  aliquotas: [{ inicio: '2027-01-01', fim: '', cbs: 10.4, ibs: 0.1 }],
  transportadoras: [
    { transportadoraId: 'real', nome: 'REAL', regime: 'REAL' },
    { transportadoraId: 'pres', nome: 'PRESUMIDO', regime: 'PRESUMIDO' },
    { transportadoraId: 'wm', nome: 'WM', regime: 'PRESUMIDO', desconto: 0 },
  ],
  tabelas: [
    { chave: 'org:pos|', tipoPrecificacao: 'POS' },
    { chave: 'org:off|', aplicarReducao: false },
  ],
});

const calc = (transportadoraId, origemId = 'o', valor = 72.03, data = '2027-03-10') => calcularFreteReforma({
  freteTabela: valor,
  config: resolverConfigReforma(contexto, { transportadora: { id: transportadoraId }, origem: { id: origemId } }),
  contexto, dataReferencia: data, aliquotaIcms: 12,
});
const r2 = (v) => Math.round(v * 100) / 100;
const resumo = (m) => [m.frete_liquido, m.cbs_ibs, m.icms, m.frete_bruto, m.custo_liquido_cantu].map(r2);

test('1. Lucro Real', () => assert.deepEqual(resumo(calc('real')), [65.37, 6.86, 9.85, 82.08, 65.37]));
test('2. Presumido com desconto = mesmo resultado', () => assert.deepEqual(resumo(calc('pres')), [65.37, 6.86, 9.85, 82.08, 65.37]));
// O enunciado cita bruto 87,14; a conta exata e 87,147 (arredonda para 87,15).
test('3. Presumido WM (desconto 0)', () => assert.deepEqual(resumo(calc('wm')), [69.4, 7.29, 10.46, 87.15, 69.4]));
test('4. Tabela pós-reforma', () => {
  const m = calc('real', 'pos', 65.37);
  assert.equal(m.reducao_aplicada, false);
  assert.deepEqual([r2(m.cbs_ibs), r2(m.frete_bruto)], [6.86, 82.08]);
});
test('5. Flag desligado em tabela pré-reforma', () => {
  const m = calc('real', 'off');
  assert.deepEqual([r2(m.frete_liquido), r2(m.cbs_ibs), r2(m.frete_bruto)], [72.03, 7.56, 90.45]);
});
test('6. Antes do início: cálculo atual', () => {
  const m = calc('real', 'o', 72.03, '2026-12-31');
  assert.equal(m.regra_aplicada, false);
  assert.equal(r2(m.frete_bruto), r2(72.03 / 0.88));
  assert.equal(r2(m.custo_liquido_cantu), r2(72.03 * 0.9075));
});
test('7. Propagação: 2 herdam, 1 ajustada é listada, pós não é tocada', () => {
  const ctx = criarContextoReforma({ tabelas: [{ chave: 'c', desconto: 2 }, { chave: 'd', tipoPrecificacao: 'POS' }] });
  const plano = planejarPropagacao(['a', 'b', 'c', 'd'].map((chave) => ({ chave })), ctx);
  assert.deepEqual([plano.herdando, plano.ajustadas, plano.posReforma].map((l) => l.map((t) => t.chave)), [['a', 'b'], ['c'], ['d']]);
});

// Origem com R$ 72,03 de frete (100% sobre NF zerada: só taxa de faixa) e ICMS 12%.
const origem = (id = 'o', extra = {}) => ({
  id, cidade: 'Itajai', canal: 'ATACADO', status: 'Ativa',
  generalidades: { incideIcms: true, aliquotaIcms: 12, tipoCalculo: 'FAIXA_DE_PESO' },
  rotas: [{ id: 'r', nomeRota: 'CAPITAL', ibgeOrigem: '4208203', ibgeDestino: '4205407', prazoEntregaDias: 2 }],
  cotacoes: [{ id: 'c', rota: 'CAPITAL', pesoMin: 0, pesoMax: 100, valorFixo: 72.03 }],
  taxasEspeciais: [], ...extra,
});
const versaoEfetivada = () => {
  const fator = fatorReducao(9.25, 0);
  const g = `${PREFIXO_VERSAO_REFORMA}`;
  const base = origem('o');
  const linha = escalarLinhaReforma('cotacoes', { rota: 'CAPITAL', peso_min: 0, peso_max: 100, valor_fixo: 72.03 }, fator);
  return {
    ...base,
    vigenciasAlternativas: { [g]: { inicio: '2027-01-01', fim: '' } },
    generalidadesAlternativas: [{ ...base.generalidades, grupoTabelaAlternativa: g }],
    rotas: [...base.rotas, { ...base.rotas[0], id: 'r2', grupoTabelaAlternativa: g }],
    cotacoes: [...base.cotacoes, { ...base.cotacoes[0], id: 'c2', valorFixo: linha.valor_fixo, grupoTabelaAlternativa: g }],
  };
};
const cte = (emissao) => ({
  data_emissao: emissao, transportadora: 'REAL', valor_cte: 82.08, peso: 50, valor_nf: 0, canal: 'ATACADO',
  cidade_origem: 'Itajai', uf_origem: 'SC', ibge_origem: '4208203', cidade_destino: 'Florianopolis', uf_destino: 'SC', ibge_destino: '4205407',
});
const base = (o) => expandirTabelasAlternativasOficiais(normalizarTransportadoras([{ id: 'real', nome: 'REAL', status: 'Ativa', origens: [o] }]));
const auditar = (o, emissao) => processarCte(cte(emissao), base(o), null, '', { ignorarCubagem: true, semComparativoPesos: true });

test('8. Efetivar: nova versão × 0,9075 vale a partir da vigência; 2026 usa a original', () => {
  const o = versaoEfetivada();
  assert.equal(r2(origemNaData(o, '2027-02-01').cotacoes[0].valorFixo), 65.37);
  assert.equal(origemNaData(o, '2027-02-01').cotacoes.length, 1);
  assert.equal(origemNaData(o, '2026-12-31').cotacoes[0].valorFixo, 72.03);
  setContextoReforma(contexto);
  const novo = auditar(o, '2027-02-01');
  const antigo = auditar(o, '2026-12-15');
  assert.equal(r2(novo.valor_calculado), 82.08);
  assert.equal(novo.detalhes_calculo.reforma.reducao_aplicada, false);
  assert.equal(r2(antigo.valor_calculado), r2(72.03 / 0.88));
  setContextoReforma(null);
});

test('9. Mesma rota em auditoria, simulação, realizado e função central', () => {
  setContextoReforma(contexto);
  setDataSimulacao('2027-03-10');
  const o = origem();
  const t = { id: 'real', nome: 'REAL', origens: [o] };
  const simulacao = calcularItem({ transportadora: t, origem: o, rota: o.rotas[0], peso: 50, valorNF: 0 });
  const realizado = calcularItemTabela({ transportadora: t, origem: o, rota: o.rotas[0], cte: { peso: 50, valorNF: 0, ufOrigem: 'SC', ufDestino: 'SC' } });
  const auditoria = auditar(o, '2027-03-10');
  const central = calc('real');
  for (const valor of [simulacao.total, realizado.total, auditoria.valor_calculado]) assert.equal(r2(valor), r2(central.frete_bruto));
  for (const m of [simulacao.reforma, realizado.reforma, auditoria.detalhes_calculo.reforma]) assert.equal(r2(m.custo_liquido_cantu), 65.37);
  setContextoReforma(null);
  setDataSimulacao('');
});

test('Sem contexto (migration pendente) nada muda', () => {
  setContextoReforma(null);
  const o = origem();
  const item = calcularItem({ transportadora: { id: 'real', nome: 'REAL' }, origem: o, rota: o.rotas[0], peso: 50, valorNF: 0 });
  assert.equal(r2(item.total), r2(72.03 / 0.88));
  assert.equal(item.reforma, null);
});
