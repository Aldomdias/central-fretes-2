import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMParser } from '@xmldom/xmldom';
import {
  carregarPartidasCtesCore, carregarResumoCtesFaturasCore, montarGruposRaiz, raizesPorTransportadora,
} from '../src/services/resumoCtesFaturasCore.js';
import { resumirCtesFatura } from '../src/utils/diagnosticoFaturas.js';
import { chaveCasamentoCte } from '../src/utils/lancamentosCteSap.js';
import { lerCteXml } from '../src/utils/cteXml.js';
import { chaveDoXml } from '../src/utils/chaveCteXml.js';
import {
  classificarFaturasPortal, contarResultados, decidirXml, ehCriadoPeloPortal, criadoPorPortal, faturaDoGrupo,
  itemDaFaturaParaChave, situacaoRetornoOms, textoDoXmlBase64, validarEmitenteXml,
} from '../src/utils/portalAntecipacao.js';

// ---------------------------------------------------------------- client Supabase em memória
function clienteFalso(tabelas) {
  const consultas = [];
  return {
    consultas,
    from(nome) {
      const filtros = [];
      let limite = Infinity;
      let ordem = null;
      const b = {
        select() { return b; },
        in(col, vals) { filtros.push((r) => vals.map(String).includes(String(r[col]))); return b; },
        eq(col, v) { filtros.push((r) => String(r[col]) === String(v)); return b; },
        like(col, padrao) { const p = padrao.replace(/%$/, ''); filtros.push((r) => String(r[col] ?? '').startsWith(p)); return b; },
        gt(col, v) { filtros.push((r) => r[col] > v); return b; },
        order(col) { ordem = col; return b; },
        limit(n) { limite = n; return b; },
        then(ok, erro) {
          consultas.push(nome);
          let linhas = (tabelas[nome] || []).filter((r) => filtros.every((f) => f(r)));
          if (ordem) linhas = linhas.slice().sort((a, c) => (a[ordem] > c[ordem] ? 1 : -1));
          return Promise.resolve({ data: linhas.slice(0, limite), error: null }).then(ok, erro);
        },
      };
      return b;
    },
  };
}

const CNPJ_WM = '12345678000190';
const CNPJ_WM_FILIAL_OUTRA_RAIZ = '87654321000155'; // mesma transportadora, outra raiz (CNPJ adicional)
// Chave: cUF(2) + AAMM(4) + CNPJ(14) + modelo 57 + serie(3) + numero(9) + tpEmis(1) + cCT(8) + DV(1).
const chaveCte = (cnpj, serie, numero) => `352611${cnpj}57${String(serie).padStart(3, '0')}${String(numero).padStart(9, '0')}1123456780`;

test('chave de teste tem 44 digitos e o CNPJ nas posicoes 7-20', () => {
  const c = chaveCte(CNPJ_WM, 1, 4567);
  assert.equal(c.length, 44);
  assert.equal(c.slice(6, 20), CNPJ_WM);
});

function cenario() {
  const detalhes = [
    // lancado no proprio CNPJ
    { id: 'd1', fatura_id: 'F1', chave_cte: chaveCte(CNPJ_WM, 1, 100), numero_cte: '100', serie_cte: '1', cnpj_emissor: CNPJ_WM, valor_frete: 50 },
    // sem partida
    { id: 'd2', fatura_id: 'F1', chave_cte: chaveCte(CNPJ_WM, 1, 101), numero_cte: '101', serie_cte: '1', cnpj_emissor: CNPJ_WM, valor_frete: 70 },
    // lancado em OUTRA raiz do grupo (casa pelo grupo + valor)
    { id: 'd3', fatura_id: 'F1', chave_cte: chaveCte(CNPJ_WM, 1, 102), numero_cte: '102', serie_cte: '1', cnpj_emissor: CNPJ_WM, valor_frete: 80 },
    // estornado (lanca e estorna)
    { id: 'd4', fatura_id: 'F1', chave_cte: chaveCte(CNPJ_WM, 1, 103), numero_cte: '103', serie_cte: '1', cnpj_emissor: CNPJ_WM, valor_frete: 90 },
    // NFS-e e linha excluida da versao
    { id: 'd5', fatura_id: 'F1', chave_cte: '', numero_cte: '9', serie_cte: 'SPN', cnpj_emissor: CNPJ_WM, valor_frete: 10 },
    { id: 'd6', fatura_id: 'F1', chave_cte: chaveCte(CNPJ_WM, 1, 104), numero_cte: '104', serie_cte: '1', cnpj_emissor: CNPJ_WM, valor_frete: 5, excluido_da_versao: true },
    // outra fatura
    { id: 'd7', fatura_id: 'F2', chave_cte: chaveCte(CNPJ_WM, 1, 200), numero_cte: '200', serie_cte: '1', cnpj_emissor: CNPJ_WM, valor_frete: 30 },
  ];
  const lanc = [
    { id: 'l1', cnpj_emitente: CNPJ_WM, numero_cte: '100', serie_cte: '1', lancamento_contabil: '5100000001', data_lancamento: '2026-11-10', montante: -50 },
    { id: 'l2', cnpj_emitente: CNPJ_WM_FILIAL_OUTRA_RAIZ, numero_cte: '102', serie_cte: '1', lancamento_contabil: '5100000002', data_lancamento: '2026-11-11', montante: -80 },
    { id: 'l3', cnpj_emitente: CNPJ_WM, numero_cte: '103', serie_cte: '1', lancamento_contabil: '5100000003', data_lancamento: '2026-11-12', montante: -90 },
    { id: 'l4', cnpj_emitente: CNPJ_WM, numero_cte: '103', serie_cte: '1', lancamento_contabil: '5100000004', data_lancamento: '2026-11-13', montante: 90 },
    { id: 'l5', cnpj_emitente: CNPJ_WM, numero_cte: '200', serie_cte: '1', lancamento_contabil: '5100000005', data_lancamento: '2026-11-14', montante: -30 },
  ];
  const cadastro = {
    transportadoras: [{ id: 'T1', cnpj: CNPJ_WM, cnpj_raiz: '12345678' }, { id: 'T2', cnpj: '11111111000191', cnpj_raiz: '11111111' }],
    origens: [{ transportadora_id: 'T1', cnpj: '', cnpj_raiz: '' }],
    adicionais: [{ transportadora_id: 'T1', cnpj_raiz: '87654321' }],
  };
  return { detalhes, lanc, cadastro };
}

test('nucleo: resumo por fatura igual ao resumirCtesFatura com as partidas esperadas (CNPJ direto + grupo de raiz)', async () => {
  const { detalhes, lanc, cadastro } = cenario();
  const client = clienteFalso({ fatura_detalhes: detalhes, ctes_lancamentos_sap: lanc });
  const grupos = montarGruposRaiz(cadastro);
  let chamadasGrupo = 0;
  const mapa = await carregarResumoCtesFaturasCore({ client, faturaIds: ['F1', 'F2'], gruposRaiz: async () => { chamadasGrupo += 1; return grupos; } });

  // O que o service antigo montava: lancamentos por chave de casamento (o de outra raiz entra na chave do CT-e).
  const esperado = new Map([
    [chaveCasamentoCte({ cnpj: CNPJ_WM, numero: '100', serie: '1' }), [lanc[0]]],
    [chaveCasamentoCte({ cnpj: CNPJ_WM, numero: '102', serie: '1' }), [lanc[1]]],
    [chaveCasamentoCte({ cnpj: CNPJ_WM, numero: '103', serie: '1' }), [lanc[2], lanc[3]]],
    [chaveCasamentoCte({ cnpj: CNPJ_WM, numero: '200', serie: '1' }), [lanc[4]]],
  ]);
  const f1 = mapa.get('F1');
  assert.deepEqual(f1, resumirCtesFatura(detalhes.filter((d) => d.fatura_id === 'F1'), esperado, null));
  assert.equal(f1.total, 4);
  assert.equal(f1.lancados, 2); // 100 e 102 (grupo); 101 sem partida; 103 estornado
  assert.equal(f1.nfse, 1);
  assert.deepEqual(f1.itens.filter((i) => i.situacao !== 'NFSE').map((i) => [i.numero_cte, i.situacao]),
    [['100', 'COM_PARTIDA'], ['101', 'SEM_PARTIDA'], ['102', 'COM_PARTIDA'], ['103', 'ESTORNADO']]);
  assert.equal(mapa.get('F2').lancados, 1);
  assert.equal(chamadasGrupo, 1);
  assert.equal(f1.compras, null); // portal: sem Compras
});

test('nucleo: sem CT-e faltando nao carrega os grupos de raiz; partidas por linha', async () => {
  const { detalhes, lanc } = cenario();
  const client = clienteFalso({ fatura_detalhes: detalhes, ctes_lancamentos_sap: lanc });
  let chamou = false;
  const so200 = detalhes.filter((d) => d.fatura_id === 'F2');
  const partidas = await carregarPartidasCtesCore({ client, detalhes: so200, gruposRaiz: async () => { chamou = true; return new Map(); } });
  assert.equal(chamou, false);
  assert.equal(partidas.get('d7').situacao, 'COM_PARTIDA');
  assert.equal(partidas.get('d7').lancamento_contabil, '5100000005');
});

test('grupos de raiz: principal + origens + adicionais, por transportadora', () => {
  const { cadastro } = cenario();
  const porId = raizesPorTransportadora(cadastro);
  assert.deepEqual([...porId.get('T1')].sort(), ['12345678', '87654321']);
  const grupos = montarGruposRaiz(cadastro);
  assert.deepEqual([...grupos.get('87654321')].sort(), ['12345678', '87654321']);
  assert.deepEqual(grupos.get('11111111'), ['11111111']);
});

// ---------------------------------------------------------------- raiz do emitente / fatura do grupo
const RAIZES_WM = new Set(['12345678', '87654321']);

test('fatura do grupo: so pela raiz do CNPJ (digitos ou formatado)', () => {
  assert.equal(faturaDoGrupo({ cnpj_transportadora: '12.345.678/0002-71' }, RAIZES_WM), true);
  assert.equal(faturaDoGrupo({ cnpj_transportadora: '87654321000155' }, RAIZES_WM), true);
  assert.equal(faturaDoGrupo({ cnpj_transportadora: '99999999000100' }, RAIZES_WM), false);
  assert.equal(faturaDoGrupo({ cnpj_transportadora: '' , transportadora: 'WM' }, RAIZES_WM), false);
});

test('validacao da raiz do emitente do XML', () => {
  assert.equal(validarEmitenteXml(chaveCte(CNPJ_WM, 1, 1), RAIZES_WM).ok, true);
  assert.equal(validarEmitenteXml(chaveCte(CNPJ_WM_FILIAL_OUTRA_RAIZ, 1, 1), RAIZES_WM).ok, true);
  const fora = validarEmitenteXml(chaveCte('55555555000199', 1, 1), RAIZES_WM);
  assert.equal(fora.ok, false);
  assert.match(fora.motivo, /não pertence/);
  assert.equal(validarEmitenteXml('123', RAIZES_WM).ok, false);
});

// ---------------------------------------------------------------- decisao por CT-e
const ITENS = [
  { numero_cte: '100', serie_cte: '1', chave_cte: chaveCte(CNPJ_WM, 1, 100), situacao: 'COM_PARTIDA' },
  { numero_cte: '101', serie_cte: '1', chave_cte: chaveCte(CNPJ_WM, 1, 101), situacao: 'SEM_PARTIDA' },
  { numero_cte: '000105', serie_cte: '', chave_cte: '', situacao: 'SEM_PARTIDA' }, // linha sem chave: casa pelo numero
  { numero_cte: '103', serie_cte: '1', chave_cte: chaveCte(CNPJ_WM, 1, 103), situacao: 'ESTORNADO' },
];
const OMS_ID = '65a1b2c3d4e5f60718293a4b';

test('decisao: lancado -> OK; nao lancado -> OMS; raiz estranha -> recusado', () => {
  assert.equal(decidirXml({ chave: chaveCte(CNPJ_WM, 1, 100), raizes: RAIZES_WM, itens: ITENS, omsInvoiceId: OMS_ID }).decisao, 'JA_LANCADO');
  assert.equal(decidirXml({ chave: chaveCte(CNPJ_WM, 1, 101), raizes: RAIZES_WM, itens: ITENS, omsInvoiceId: OMS_ID }).decisao, 'ENVIAR_OMS');
  assert.equal(decidirXml({ chave: chaveCte(CNPJ_WM, 1, 103), raizes: RAIZES_WM, itens: ITENS, omsInvoiceId: OMS_ID }).decisao, 'ENVIAR_OMS'); // estornado = falta lancar
  const estranha = decidirXml({ chave: chaveCte('55555555000199', 1, 101), raizes: RAIZES_WM, itens: ITENS, omsInvoiceId: OMS_ID });
  assert.equal(estranha.decisao, 'RECUSADO');
  assert.match(estranha.motivo, /não pertence/);
});

test('decisao: linha sem chave casa pelo numero; CT-e fora da fatura recusa; sem Id do OMS guarda', () => {
  const pelaNumero = decidirXml({ chave: chaveCte(CNPJ_WM, 1, 105), raizes: RAIZES_WM, itens: ITENS, omsInvoiceId: OMS_ID });
  assert.equal(pelaNumero.decisao, 'ENVIAR_OMS');
  assert.equal(pelaNumero.item, ITENS[2]);
  assert.equal(itemDaFaturaParaChave(ITENS, chaveCte(CNPJ_WM, 1, 999)), null);
  const fora = decidirXml({ chave: chaveCte(CNPJ_WM, 1, 999), raizes: RAIZES_WM, itens: ITENS, omsInvoiceId: OMS_ID });
  assert.equal(fora.decisao, 'RECUSADO');
  assert.match(fora.motivo, /não consta/);
  assert.equal(decidirXml({ chave: chaveCte(CNPJ_WM, 1, 101), raizes: RAIZES_WM, itens: ITENS, omsInvoiceId: '' }).decisao, 'GUARDAR');
  // lancado continua OK mesmo sem Id do OMS
  assert.equal(decidirXml({ chave: chaveCte(CNPJ_WM, 1, 100), raizes: RAIZES_WM, itens: ITENS, omsInvoiceId: '' }).decisao, 'JA_LANCADO');
});

test('retorno do OMS e contagem para o historico', () => {
  assert.equal(situacaoRetornoOms('queued').aceito, true);
  assert.equal(situacaoRetornoOms('alreadyExists').rotulo, 'OMS já tem — OK');
  assert.equal(situacaoRetornoOms('rejected').aceito, false);
  assert.equal(situacaoRetornoOms(undefined).aceito, false);
  const c = contarResultados([
    { decisao: 'JA_LANCADO' }, { decisao: 'ENVIAR_OMS', aceito: true }, { decisao: 'ENVIAR_OMS', aceito: false },
    { decisao: 'RECUSADO' }, { decisao: 'GUARDAR' },
  ]);
  assert.deepEqual(c, { enviados: 5, aceitos: 1, jaLancados: 1, guardados: 1, recusados: 2 });
  assert.equal(ehCriadoPeloPortal(criadoPorPortal('WM')), true);
  assert.equal(criadoPorPortal('WM'), 'Portal antecipação – WM');
});

test('classificacao das faturas nos blocos do painel (mesmas regras do Diagnostico)', () => {
  const ref = new Date('2026-12-01T12:00:00');
  const apta = { id: 'A', status: 'PENDENTE', valor_fatura: 1000, data_emissao: '2026-11-10', data_vencimento: '2026-12-20' };
  const aptaNfse = { ...apta, id: 'N' };
  const enviada = { ...apta, id: 'E', antecipacao_enviada: true };
  const antecipada = { ...apta, id: 'C', atribuicao_sap: 'Cessão' };
  const vencendo = { ...apta, id: 'V', data_vencimento: '2026-12-03' };
  const resumos = new Map([['A', { total: 3, nfse: 0 }], ['N', { total: 0, nfse: 2 }], ['V', { total: 1, nfse: 0 }]]);
  const b = classificarFaturasPortal([apta, aptaNfse, enviada, antecipada, vencendo], resumos, ref);
  assert.deepEqual(b.aptas.map((f) => f.id), ['A']);
  assert.deepEqual(b.enviadas.map((f) => f.id), ['E']);
  assert.deepEqual(b.antecipadas.map((f) => f.id), ['C']);
});

// ---------------------------------------------------------------- lerCteXml com xmldom
const XML_CTE = `<?xml version="1.0" encoding="UTF-8"?>
<cteProc xmlns="http://www.portalfiscal.inf.br/cte" versao="4.00">
 <CTe xmlns="http://www.portalfiscal.inf.br/cte">
  <infCte Id="CTe${chaveCte(CNPJ_WM, 1, 4567)}" versao="4.00">
   <ide><cUF>35</cUF><serie>1</serie><nCT>4567</nCT><dhEmi>2026-11-20T10:00:00-03:00</dhEmi>
    <cMunIni>3550308</cMunIni><xMunIni>SÃO PAULO</xMunIni><UFIni>SP</UFIni>
    <cMunFim>4205407</cMunFim><xMunFim>FLORIANÓPOLIS</xMunFim><UFFim>SC</UFFim>
    <toma3><toma>0</toma></toma3></ide>
   <emit><CNPJ>${CNPJ_WM}</CNPJ><xNome>WM TRANSPORTES LTDA</xNome></emit>
   <rem><CNPJ>22333444000155</CNPJ><xNome>REMETENTE</xNome></rem>
   <dest><CPF>12345678909</CPF><xNome>CLIENTE</xNome></dest>
   <vPrest><vTPrest>123.45</vTPrest></vPrest>
   <infCTeNorm><infCarga><vCarga>2500.00</vCarga><proPred>ELETRONICOS</proPred>
     <infQ><cUnid>01</cUnid><tpMed>PESO BRUTO</tpMed><qCarga>12.5000</qCarga></infQ>
     <infQ><cUnid>03</cUnid><tpMed>VOLUMES</tpMed><qCarga>3</qCarga></infQ>
     <infQ><cUnid>00</cUnid><tpMed>CUBAGEM</tpMed><qCarga>0.0600</qCarga></infQ></infCarga>
    <infDoc><infNFe><chave>35261122333444000155550010000012341000012345</chave></infNFe></infDoc></infCTeNorm>
  </infCte>
 </CTe>
 <protCTe versao="4.00"><infProt><chCTe>${chaveCte(CNPJ_WM, 1, 4567)}</chCTe><cStat>100</cStat></infProt></protCTe>
</cteProc>`;

test('lerCteXml no servidor com o DOMParser do xmldom', () => {
  const cte = lerCteXml(XML_CTE, 'cte.xml', { DOMParser });
  assert.equal(cte.chave_cte, chaveCte(CNPJ_WM, 1, 4567));
  assert.equal(cte.numero_cte, '4567');
  assert.equal(cte.serie_cte, '1');
  assert.equal(cte.data_emissao, '2026-11-20');
  assert.equal(cte.cnpj_transportadora, CNPJ_WM);
  assert.equal(cte.transportadora, 'WM TRANSPORTES LTDA');
  assert.equal(cte.documento_remetente, '22333444000155');
  assert.equal(cte.documento_destinatario, '12345678909');
  assert.equal(cte.valor_cte, 123.45);
  assert.equal(cte.valor_nf, 2500);
  assert.equal(cte.peso, 12.5);
  assert.equal(cte.qtd_volumes, 3);
  assert.equal(cte.cubagem, 0.06);
  assert.equal(cte.cidade_destino, 'FLORIANÓPOLIS');
  assert.equal(cte.chave_rota_ibge, '3550308-4205407');
  assert.equal(cte.nota_fiscal, '1234');
  assert.equal(cte.cnpj_tomador, '22333444000155');
  assert.equal(chaveDoXml(XML_CTE), cte.chave_cte);
});

test('lerCteXml: sem DOMParser no Node avisa; XML que nao e CT-e e recusado', () => {
  assert.throws(() => lerCteXml(XML_CTE, 'x.xml'), /DOMParser indisponível/);
  assert.throws(() => lerCteXml('<procEventoCTe><x/></procEventoCTe>', 'evento.xml', { DOMParser }), /não é um XML de CT-e/);
});

test('Base64 do XML: texto lido sem alterar o original (UTF-8 e ISO-8859-1)', () => {
  const b64 = Buffer.from(XML_CTE, 'utf8').toString('base64');
  assert.equal(textoDoXmlBase64(b64), XML_CTE);
  const latin = '<?xml version="1.0" encoding="ISO-8859-1"?><a>SÃO</a>';
  assert.equal(textoDoXmlBase64(Buffer.from(latin, 'latin1').toString('base64')), latin);
});

// ---------------------------------------------------------------- auditoria: so o laudo enviado
test('auditoria no portal: so o laudo enviado pode ser respondido; o resto fica aguardando', async () => {
  const { auditoriaPortal, laudoEnviado } = await import('../src/utils/portalAntecipacao.js');
  const base = { status: 'PENDENTE', ctes_totais: 3, ctes_auditados: 3 };
  assert.equal(auditoriaPortal(base), 'AGUARDANDO');
  // token sem status (link nunca enviado) nao conta
  assert.equal(laudoEnviado({ ...base, confirmacao_transportador_token: 'x' }), false);
  assert.equal(auditoriaPortal({ ...base, confirmacao_transportador_token: 'x', confirmacao_transportador_status: 'ENVIADO' }), 'RESPONDER');
  assert.equal(auditoriaPortal({ ...base, confirmacao_transportador_token: 'x', confirmacao_transportador_status: 'APROVADO' }), 'APROVADO');
  assert.equal(auditoriaPortal({ ...base, confirmacao_transportador_token: 'x', confirmacao_transportador_status: 'CONTESTADO' }), 'CONTESTADO');
  assert.equal(auditoriaPortal({ ...base, status: 'PRONTA_PARA_PAGAMENTO' }), 'CONCLUIDA');
});

test('NFS-e no painel: so as disponiveis (sem enviadas para antecipacao nem ja antecipadas)', () => {
  const ref = new Date('2026-12-01T12:00:00');
  const base = { status: 'PENDENTE', valor_fatura: 1000, data_emissao: '2026-11-10', data_vencimento: '2026-12-20' };
  const faturas = [{ ...base, id: 'N' }, { ...base, id: 'E', antecipacao_enviada: true }, { ...base, id: 'C', atribuicao_sap: 'Cessão' }];
  const resumos = new Map(faturas.map((f) => [f.id, { total: 0, nfse: 1 }]));
  assert.deepEqual(classificarFaturasPortal(faturas, resumos, ref).nfse.map((f) => f.id), ['N']);
});
