import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { lerFaixa, lerPedido, triarTabela } from '../scripts/ada/tabelas.mjs';
import { atenderPergunta } from '../scripts/ada-worker.mjs';

const planilha = (abas, nome = 't.xlsx') => {
  const wb = XLSX.utils.book_new();
  Object.entries(abas).forEach(([n, l]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(l), n));
  return { nome, bytes: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) };
};
const cantu = (cidades = [[3509502, 'SP', 'Campinas', '', '', 4, 'INTERIOR 1', 10]]) => planilha({
  'FICHA DE CADASTRO': [['FICHA CADASTRAL', '', 'GENERALIDADES', '', '', 'ORIGEM'], ['Razão Social', 'Alfa Ltda', 'Pedágio (R$)', 8.5, '', 'Serra - ES'], ['', '', 'Gris (%)', 0.15], ['', '', 'Cubagem (Kg/m³)', 200], ['', '', 'ICMS', 'A INCLUIR']],
  TABELA: [['', 'CAPITAL', '', 'INTERIOR 1', ''], ['ESTADO DESTINO', 'FRETE (%)', 'MÍNIMO (R$)', 'FRETE (%)', 'MÍNIMO (R$)'], ['SP', 3, 70, 4, 90]],
  ATENDIMENTO: [['IBGE DESTINO', 'UF DESTINO', 'CIDADE DE DESTINO', 'CEP INICIAL', 'CEP FINAL', 'PRAZO (NÚMERO)', 'REGIÃO (IGUAL ABA TABELA)', 'TDA (R$)'], [3550308, 'SP', 'Sao Paulo', 1000000, 5999999, 3, 'CAPITAL', ''], ...cidades],
});
const verum = (rotas, fretes) => [
  planilha({ 'Prazos de frete': [[], ['', '', 'Prazos de frete'], [], ['', '', 'Nome da transportadora', 'Código da unidade', 'Cotação', 'Código IBGE Origem', 'Código IBGE Destino', 'CEP inicial', 'CEP final', 'Método de envio', 'Prazo de entrega', 'Início da vigência'], ...rotas.map(([c, d]) => ['', '', 'ALFA', '0001 - B2C', c, 4208203, d, '', '', 'Normal', 3, '01/01/2027'])] }, 'r.xlsx'),
  planilha({ 'Valores de frete': [[], ['', '', 'Valores de frete'], [], ['', '', 'Nome da transportadora', 'Código da unidade', 'Regra de cálculo', 'Rota do frete', 'Peso mínimo', 'Peso limite', 'Excesso de peso', 'Taxa aplicada', 'Frete percentual', 'Frete mínimo'], ...fretes.map(([c, a, b, v]) => ['', '', 'ALFA', '0001 - B2C', 'Sem regra', c, a, b, 0, v, 0, 0])] }, 'f.xlsx'),
];
const ids = (t) => t.travas.map((x) => x.id);

test('worker: formatar tabela faz a triagem sem chamar o modelo', async () => {
  let gravado;
  const db = { from: () => ({ update: (v) => { gravado = v; return { eq: async () => ({ error: null }) }; } }) };
  const p = { id: '1', numero: 1, categoria: 'FORMATAR_TABELA', referencia: '', pergunta: 'formatar', mensagens: [{ autor: 'usuario', texto: 'formatar', anexos: [] }] };
  await atenderPergunta(db, p, { nome: 'ADA', model: 'local' }, { chamar: () => { throw new Error('nao pode chamar o modelo'); }, anexosDe: async () => [cantu()] });
  assert.equal(gravado.status, 'AGUARDANDO_HUMANO');
  assert.match(gravado.resposta, /Template Cantu percentual[\s\S]*Preciso disto para seguir/);
});

test('so pede o que falta e rele as respostas da conversa', () => {
  const t1 = triarTabela({ arquivos: [cantu()] });
  assert.deepEqual([t1.codigo, t1.totais.precos, t1.totais.cidades, t1.dados.transportadora, t1.dados.origem, t1.dados.icms, t1.dados.cubagem], ['F3', 2, 2, 'Alfa Ltda', 'Serra - ES', 'a incluir', '200']);
  assert.deepEqual(ids(t1), ['canal', 'vigencia', 'operacao']);
  const t2 = triarTabela({ arquivos: [cantu()], texto: 'É B2C, tabela nova, vigência a partir de 01/01/2027.' });
  assert.deepEqual([ids(t2), t2.completo, t2.dados.canal, t2.dados.vigencia], [[], true, 'B2C', '2027-01-01']);
  assert.ok(!triarTabela({ arquivos: [] }).completo);
  assert.deepEqual(ids(triarTabela({ arquivos: [{ nome: 'tabela.pdf', bytes: Buffer.from('x') }] })).slice(0, 2), ['arquivo', 'transportadora']);
});

test('praca abreviada so liga com confirmacao e IBGE de outra UF aparece', () => {
  const a = [cantu([[3509502, 'SP', 'Campinas', '', '', 4, 1, ''], [3543907, 'RJ', 'Rio Claro', '', '', 4, '', '']])];
  const t = triarTabela({ arquivos: a });
  assert.ok(ids(t).includes('pracaCurta'));
  assert.ok(t.problemas.some((p) => p.grave && /Rio Claro\/RJ com IBGE de SP/.test(p.texto)));
  const ok = triarTabela({ arquivos: a, texto: 'sim, são as mesmas praças: 1 = INTERIOR 1' });
  assert.ok(!ids(ok).includes('pracaCurta') && !ids(ok).includes('praca'));
});

test('rota sem frete, faixa com buraco, sobreposta e preco que cai', () => {
  const t = triarTabela({ arquivos: verum([['NVT X SP', 3550308]], [['SP', 0, 10, 50], ['SP', 12, 20, 40], ['SP', 18, 30, 70]]) });
  assert.equal(t.codigo, 'F1');
  assert.ok(ids(t).includes('praca'));
  const tudo = t.problemas.map((p) => p.texto).join(' | ');
  assert.match(tudo, /10 a 12 kg/); assert.match(tudo, /sobreposta/); assert.match(tudo, /cai quando o peso sobe/);
  const bom = triarTabela({ arquivos: verum([['SP', 3550308]], [['SP', 0, 10, 50], ['SP', 10.001, 20, 60]]), texto: 'correção' });
  assert.deepEqual([bom.problemas, ids(bom), bom.completo], [[], [], true]);
});

test('matriz com faixas nas colunas e excedente; nunca supoe origem', () => {
  const m = planilha({ T: [['UF_TARIFA', 'DS_TARIFA', '0 a 10Kg', '10,001 a 20Kg', 'Acima de 20.000Kg'], ['SP', 'Capital', 'R$ 209.55', 'R$ 1,275.81', 1.5], ['Taxa SUFRAMA', 'R$ 87', '', '', '']] });
  const t = triarTabela({ arquivos: [m] });
  assert.deepEqual([t.codigo, t.totais.precos], ['F8', 3]);
  assert.match(t.travas.find((x) => x.id === 'excedente').texto, /Acima de 20 kg/);
  assert.ok(ids(t).includes('origem') && !t.dados.origem);
  assert.ok(!ids(triarTabela({ arquivos: [m], texto: 'o excedente vale só o que passa' })).includes('excedente'));
});

test('faixas e respostas em texto', () => {
  assert.deepEqual(['0 kG a 2 kg', '10,001 a 20Kg', '10.001 a 20', 'até 5', 'Acima de 300 kg (KG excedente)', '100+', 'CAPITAL', '01/02 a 03/04'].map(lerFaixa), [{ min: 0, max: 2 }, { min: 10.001, max: 20 }, { min: 10.001, max: 20 }, { min: 0, max: 5 }, { min: 300, max: null }, { min: 100, max: null }, null, null]);
  const p = lerPedido('Origem Duque de Caxias, atacado. ICMS não incluso. O mínimo é piso. Vigência: 1 de março de 2027', 'Alfa');
  assert.deepEqual([p.origem, p.canal, p.icms, p.minimo, p.vigencia], ['Duque de Caxias', 'ATACADO', 'a incluir', 'piso', '2027-03-01']);
  assert.equal(lerPedido('não sei a origem').origem, undefined);
});
