import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { triarTabela } from '../scripts/ada/tabelas.mjs';
import { compararComCadastro, compararGrupo, converter, gerarMigrationSQL, impedimentosMigration, montarTabelaAmd, semDivergencia } from '../scripts/ada/tabelasAmd.mjs';
import { negociacaoDoPacote } from '../src/utils/pacoteAmd.js';
import { converterTabelaNegociacaoParaSimulador } from '../src/utils/tabelasNegociacaoSimuladorAdapter.js';
import { calcularFreteFaixaPeso } from '../src/services/freteCalcEngine.js';
import { excessoVerum } from '../src/utils/verumTaxas.js';

const planilha = (abas, nome = 't.xlsx') => {
  const wb = XLSX.utils.book_new();
  Object.entries(abas).forEach(([n, l]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(l), n));
  return { nome, bytes: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) };
};
const FICHA = [['FICHA CADASTRAL', '', 'GENERALIDADES', '', '', 'ORIGEM'], ['Razão Social', 'Alfa Ltda', 'Pedágio (R$)', 8.5, '', 'Serra - ES'], ['', '', 'Gris (%)', 0.15], ['', '', 'Cubagem (Kg/m³)', 200], ['', '', 'ICMS', 'A INCLUIR']];
const ATEND = [['IBGE DESTINO', 'UF DESTINO', 'CIDADE DE DESTINO', 'CEP INICIAL', 'CEP FINAL', 'PRAZO (NÚMERO)', 'REGIÃO (IGUAL ABA TABELA)', 'TDA (R$)'], [3550308, 'SP', 'Sao Paulo', '', '', 3, 'CAPITAL', ''], [3509502, 'SP', 'Campinas', '', '', 4, 'INTERIOR 1', 10]];
const TEXTO = 'É B2C, tabela nova, vigência a partir de 01/01/2027. O excedente vale só o que passa.';
const percentual = () => triarTabela({ arquivos: [planilha({ 'FICHA DE CADASTRO': FICHA, TABELA: [['', 'CAPITAL', '', 'INTERIOR 1', ''], ['ESTADO DESTINO', 'FRETE (%)', 'MÍNIMO (R$)', 'FRETE (%)', 'MÍNIMO (R$)'], ['SP', 3, 70, 4, '1,065.00']], ATENDIMENTO: ATEND })], texto: TEXTO });
const faixas = () => triarTabela({ arquivos: [planilha({ 'FICHA DE CADASTRO': FICHA, TABELA: [['', '', 'CAPITAL', '', 'INTERIOR 1', ''], ['ESTADO DESTINO', 'FAIXA PESO', 'FRETE (R$)', 'AD VALOREM (%)', 'FRETE (R$)', 'AD VALOREM (%)'], ['SP', '0 a 10 kg', 50, 0.3, 60, 0.4], ['SP', '10 a 20 kg', 70, 0.3, 80, 0.4], ['SP', 'Acima de 20 kg', 1.5, 0.3, 2, 0.4]], ATENDIMENTO: ATEND })], texto: TEXTO });
const cadDe = (c) => structuredClone({ rotas: c.rotas.map((r) => ({ ...r, grupo: '' })), cotacoes: c.cotacoes.map((x) => ({ ...x, grupo: '' })), taxas: [], generalidades: [] });

test('percentual vira rotas, cotacoes, generalidades e taxas do AMD', () => {
  const c = converter(percentual(), { ibgeOrigem: '3205002' });
  assert.equal(c.impedimento, undefined);
  assert.deepEqual(c.cotacoes.map((x) => [x.rota, x.tipoCalculo, x.pesoMin, x.pesoMax, x.valorFixo, x.percentual, x.freteMinimo]), [['SERRA - SP - CAPITAL', 'PERCENTUAL', 0, 999999999, 0, 3, 70], ['SERRA - SP - INTERIOR 1', 'PERCENTUAL', 0, 999999999, 0, 4, 1065]]);
  assert.deepEqual(c.rotas.map((r) => [r.cotacao, r.ibgeOrigem, r.ibgeDestino, r.prazoEntregaDias, r.canal, r.inicioVigencia]), [['SERRA - SP - CAPITAL', '3205002', '3550308', 3, 'B2C', '2027-01-01'], ['SERRA - SP - INTERIOR 1', '3205002', '3509502', 4, 'B2C', '2027-01-01']]);
  assert.deepEqual([c.generalidades.gris, c.generalidades.pedagio, c.generalidades.cubagem, c.generalidades.incideIcms, c.informadas.includes('tas')], [0.15, 8.5, 200, true, false]);
  assert.deepEqual(c.taxas.map((t) => [t.ibgeDestino, t.tda]), [['3509502', 10]]);
  assert.deepEqual(c.conferencia.gerados, { rotas: 2, cotacoes: 2, taxas: 1, generalidades: 5 });
});

test('faixa de peso: excedente repete a ultima faixa e o motor calcula certo', () => {
  const c = converter(faixas());
  assert.deepEqual(c.cotacoes.filter((x) => /CAPITAL/.test(x.rota)).map((x) => [x.pesoMin, x.pesoMax, x.valorFixo, excessoVerum(x), x.percentual]), [[0, 10, 50, 0, 0.3], [10.001, 20, 70, 0, 0.3], [20.001, 999999999, 70, 1.5, 0.3]]);
  const f = calcularFreteFaixaPeso({ cotacao: c.cotacoes.find((x) => /CAPITAL/.test(x.rota) && x.pesoMax > 1000), pesoKg: 30, valorNf: 1000 });
  assert.equal(Math.round(f.valorBase * 100) / 100, 88); // 70 + 10 kg x 1,50 + 0,3% de 1000
});

test('nao converte com pergunta em aberto, problema grave ou formato desconhecido', () => {
  const t = triarTabela({ arquivos: [planilha({ TABELA: [['', 'CAPITAL', ''], ['ESTADO DESTINO', 'FRETE (%)', 'MÍNIMO (R$)'], ['SP', 3, 70]] })] });
  assert.equal(converter(t).impedimento, 'faltam respostas');
  assert.match(converter({ ...percentual(), problemas: [{ grave: true, texto: 'x' }] }).impedimento, /resolver/);
  assert.match(converter({ ...percentual(), codigo: 'F8' }).impedimento, /ainda não converto/);
});

test('celula formatada como percentual entra como 3, nao 0,03', () => {
  const ws = XLSX.utils.aoa_to_sheet([['', 'CAPITAL', ''], ['ESTADO DESTINO', 'FRETE (%)', 'MÍNIMO (R$)'], ['SP', 0.03, 70]]);
  ws.B3.z = '0.00%';
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(FICHA), 'FICHA DE CADASTRO'); XLSX.utils.book_append_sheet(wb, ws, 'TABELA'); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ATEND.slice(0, 2)), 'ATENDIMENTO');
  const t = triarTabela({ arquivos: [{ nome: 'p.xlsx', bytes: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) }], texto: TEXTO });
  assert.equal(converter(t).cotacoes[0].percentual, 3);
});

test('batimento acha so a diferenca, mesmo com nome de cotacao diferente', () => {
  const c = converter(faixas());
  const igual = compararGrupo(c, cadDe(c));
  assert.deepEqual([igual.iguais, igual.difsPreco, igual.novas, igual.removidas, igual.prazo], [2, 0, [], [], []]);
  const cad = cadDe(c);
  cad.rotas.forEach((r) => { r.cotacao = `OUTRO ${r.cotacao}`; }); cad.cotacoes.forEach((x) => { x.rota = `OUTRO ${x.rota}`; });
  assert.equal(compararGrupo(c, cad).difsPreco, 0);
  cad.cotacoes[1].valorFixo += 0.5; cad.rotas[0].prazoEntregaDias = 9; cad.rotas.push({ ...cad.rotas[0], ibgeDestino: '3304557' });
  const d = compararGrupo(c, cad);
  assert.deepEqual([d.difsPreco, d.prazo.length, d.removidas, d.cidadesDiferentes], [1, 1, ['3304557'], 1]);
  const semFrete = cadDe(c); semFrete.cotacoes = semFrete.cotacoes.filter((x) => !/CAPITAL/.test(x.rota));
  assert.equal(compararGrupo(c, semFrete).semFreteCadastro.length, 1);
  const rep = cadDe(c); rep.cotacoes.push({ ...rep.cotacoes[0], valorFixo: 999 });
  assert.ok(compararGrupo(c, rep).pares.some((p) => p.difs.some((x) => /repetida/.test(x.tipo))));
});

test('negociacao recebe a mesma tabela (volta pelo adaptador do simulador)', () => {
  for (const t of [faixas(), percentual()]) {
    const { conferencia, semRota, ...pacote } = converter(t, { ibgeOrigem: '3205002' });
    const conv = negociacaoDoPacote(JSON.parse(JSON.stringify({ versao: 1, ...pacote })));
    assert.equal(conv.itens.length, pacote.rotas.length + pacote.cotacoes.length);
    const volta = converterTabelaNegociacaoParaSimulador({ id: 'x', transportadora: 'Alfa', canal: 'B2C', origem: 'Serra', generalidades: conv.generalidades, itens: conv.itens, taxas_destino: conv.taxasDestino });
    const o = volta.origens[0];
    assert.deepEqual(o.rotas.map((r) => r.ibgeDestino).sort(), pacote.rotas.map((r) => r.ibgeDestino).sort());
    const chaves = (l) => [...new Set(l.map((x) => [x.valorFixo, x.percentual, x.freteMinimo || 0, x.rsKg || 0, x.excesso && x.valorFixo ? x.excesso : 0].join('|')))].sort();
    assert.deepEqual(chaves(o.cotacoes), chaves(pacote.cotacoes));
    assert.equal(conv.generalidades.gris, 0.15);
    assert.equal(conv.taxasDestino[0].tda, 10);
  }
  assert.throws(() => negociacaoDoPacote({ versao: 2 }));
  const soma = converter(percentual()); soma.cotacoes[0].composicaoFrete = 'PESO_MAIS_PERCENTUAL';
  assert.throws(() => negociacaoDoPacote({ versao: 1, ...soma }), /composição/);
});

// Banco de mentira, so leitura: qualquer gravacao quebra o teste.
const bancoFalso = (dados) => ({
  from: (tabela) => {
    let l = [...(dados[tabela] || [])];
    const q = { select: () => q, eq: (c, v) => { l = l.filter((x) => x[c] === v); return q; }, gt: () => { l = []; return q; }, order: () => q, limit: () => q, then: (ok) => ok({ data: l, error: null }) };
    return q;
  },
});
const doBanco = (c) => ({
  transportadoras: [{ id: 't1', nome: 'ALFA LTDA' }], origens: [{ id: 'o1', transportadora_id: 't1', cidade: 'SERRA', canal: 'B2C+ATACADO' }], ibge_municipios: [{ id: 1, codigo_municipio_completo: '3205002', sigla_uf: 'ES', nome_municipio_sem_acento: 'SERRA' }],
  rotas: c.rotas.map((r, i) => ({ id: i + 1, origem_id: 'o1', nome_rota: r.cotacao, ibge_destino: r.ibgeDestino, prazo_entrega_dias: r.prazoEntregaDias, extra: {}, grupo_tabela_alternativa: null })),
  cotacoes: c.cotacoes.map((x, i) => ({ id: i + 1, origem_id: 'o1', rota: x.rota, peso_min: x.pesoMin, peso_max: x.pesoMax, rs_kg: x.rsKg, excesso: x.excesso, percentual: x.percentual, valor_fixo: x.valorFixo, extra: { freteMinimo: x.freteMinimo, tipoCalculo: x.tipoCalculo }, grupo_tabela_alternativa: null })),
  taxas_especiais: [{ id: 1, origem_id: 'o1', ibge_destino: '3509502', tda: 10, taxas_extras: [] }],
  generalidades: [{ origem_id: 'o1', grupo_tabela_alternativa: '', gris: 0.15, pedagio: 8.5, cubagem: 200, incide_icms: true, tipo_calculo: 'PERCENTUAL' }],
});

test('cadastro completo: igual, depois com GRIS, TDA e transportadora diferentes', async () => {
  const c = converter(percentual(), { ibgeOrigem: '3205002' });
  const b = doBanco(c);
  assert.ok(semDivergencia(await compararComCadastro(bancoFalso(b), c)));
  b.generalidades[0].gris = 0.3; b.taxas_especiais[0].tda = 12;
  const d = await compararComCadastro(bancoFalso(b), c);
  assert.deepEqual(d.taxas.map((x) => [x.campo, x.nova, x.cadastro]), [['GRIS %', 0.15, 0.3], ['TDA', 10, 12]]);
  b.transportadoras[0].nome = 'BETA';
  assert.match((await compararComCadastro(bancoFalso(b), c)).motivo, /não está no cadastro/);
});

test('fecha o ciclo: texto do batimento e arquivos anexados', async () => {
  const t = percentual();
  const r = await montarTabelaAmd(bancoFalso(doBanco(converter(t))), t);
  assert.match(r.texto, /2 rotas, 2 preços, 1 taxas por destino[\s\S]*igual ao cadastro/);
  assert.deepEqual(r.arquivos.map((a) => a.nome.replace('alfa-ltda-serra-b2c-', '')), ['rotas-verum.xlsx', 'fretes-verum.xlsx', 'conferencia.xlsx', 'amd.json']);
  const sql = gerarMigrationSQL(r.conv, r.comp);
  assert.match(sql, /begin;[\s\S]*delete from public\.rotas[\s\S]*insert into public\.cotacoes[\s\S]*insert into public\.generalidades[\s\S]*delete from public\.taxas_especiais[\s\S]*commit;/);
  assert.match(sql, /coalesce\(grupo_tabela_alternativa, ''\) = ''/);
  assert.doesNotMatch(sql, /delete from public\.cotacoes where origem_id = 'o1';/);
  assert.doesNotMatch(sql, /tas=excluded\.tas/); // campo ausente na planilha não pode zerar o cadastro
  // O arquivo Verum gerado volta a ser lido igual.
  const volta = converter(triarTabela({ arquivos: r.arquivos.slice(0, 2), texto: 'correção' }), { nomeOrigem: 'Serra' });
  assert.deepEqual(volta.cotacoes.map((x) => [x.rota, x.percentual, x.freteMinimo]), r.conv.cotacoes.map((x) => [x.rota, x.percentual, x.freteMinimo]));
});

test('migration preserva outros grupos e escapa texto SQL', () => {
  const c = converter(percentual(), { ibgeOrigem: '3205002' });
  const nomeAntigo = c.rotas[0].cotacao;
  c.rotas[0].cotacao = "ROTA D'ÁGUA";
  c.cotacoes.find((x) => x.rota === nomeAntigo).rota = "ROTA D'ÁGUA";
  const sql = gerarMigrationSQL(c, { achou: true, origemCadastro: { id: 'o1', cidade: 'SERRA' }, transportadora: { nome: 'ALFA' }, grupo: 'BLACK' });
  assert.match(sql, /ROTA D''ÁGUA/);
  assert.match(sql, /coalesce\(grupo_tabela_alternativa, ''\) = 'BLACK'/);
  assert.match(sql, /grupo_tabela_alternativa\)[\s\S]*'BLACK'/);
  assert.match(sql, /Validação obrigatória[\s\S]*raise exception[\s\S]*commit;/);
});

test('migration e bloqueada quando o cruzamento tem ambiguidade', () => {
  const c = converter(percentual(), { ibgeOrigem: '3205002' });
  const comp = { achou: true, origemCadastro: { id: 'o1' }, ambiguas: ['3550308'] };
  assert.match(impedimentosMigration(c, comp).join(' '), /ambígua/);
  assert.equal(gerarMigrationSQL(c, comp), null);
});

test('cadastro novo ganha UUIDs e SQL explicito sem gravar no banco', async () => {
  const c = converter(percentual(), { ibgeOrigem: '3205002' });
  const b = doBanco(c); b.origens = [];
  const comp = await compararComCadastro(bancoFalso(b), c);
  assert.equal(comp.novaOrigem, true);
  assert.equal(comp.novaTransportadora, false);
  const sql = gerarMigrationSQL(c, comp);
  assert.match(sql, /insert into public\.origens/);
  assert.match(sql, /insert into public\.rotas/);
});

test('equivalencia de origem encontra um unico cadastro ativo', async () => {
  const c = converter(percentual(), { ibgeOrigem: '3205002' });
  c.origem = 'VITORIA';
  const b = doBanco(c);
  b.origem_equivalencias = [{ id: 'e1', transportadora_norm: 'alfa', origem_tabela: 'SERRA', origem_tabela_norm: 'serra', origem_cte: 'VITORIA', origem_cte_norm: 'vitoria', ibge_tabela: '3205002', ibge_cte: '3205309' }];
  const comp = await compararComCadastro(bancoFalso(b), c);
  assert.equal(comp.achou, true);
  assert.equal(comp.origemCadastro.id, 'o1');
  assert.equal(comp.equivalencia.id, 'e1');
});
