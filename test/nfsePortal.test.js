import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mesclarFila, montarEntradaPortal, montarItemFilaPortal, situacaoNfseLinha, sugerirEscritorio, validarNotaPortal,
} from '../src/utils/nfsePortal.js';
import { classificarFaturasPortal } from '../src/utils/portalAntecipacao.js';

const PRESTADOR = '12345678000190';
const TOMADOR = '10158356013866';
const RAIZES = new Set(['12345678']);
const PARAMETROS = {
  filiais: [{ cnpj: TOMADOR, emp: '1000', centro: '1013' }],
  escritorios: [{ conc: '1000Z044', titulo: '6210Z044' }, { conc: '1000Z023', titulo: '6210Z023' }, { conc: '1000N/D', titulo: 'CCND01' }],
};
const FILIAIS = new Map(PARAMETROS.filiais.map((f) => [f.cnpj, f]));
const LINHAS = [{ numero_cte: '000123', serie_cte: 'SPN', valor_frete: 57.53, situacao: 'NFSE' }, { numero_cte: '124', serie_cte: 'SPN', valor_frete: 100, situacao: 'NFSE' }];
// Dados como saem de extrairDadosNfse (Cod e CFOP ja pela regra do robo).
const DADOS = { nf: '123-F', numeroNfse: '123', transportadora: 'WM TRANSPORTES LTDA', cnpjTransp: PRESTADOR, cnpjTomador: TOMADOR, dataEmissao: '2026-11-20', valor: 57.53, valorLiquido: 57.53, codImp: 'IQ', cfop: '1933AA' };

test('validacao da nota: prestador, tomador, numero e valor da fatura', () => {
  assert.equal(validarNotaPortal(DADOS, { raizes: RAIZES, filiais: FILIAIS, linhasNfse: LINHAS }).ok, true);
  assert.match(validarNotaPortal({ ...DADOS, cnpjTransp: '99999999000100' }, { raizes: RAIZES, filiais: FILIAIS, linhasNfse: LINHAS }).motivo, /não é da sua transportadora/);
  assert.match(validarNotaPortal({ ...DADOS, cnpjTomador: '11111111000191' }, { raizes: RAIZES, filiais: FILIAIS, linhasNfse: LINHAS }).motivo, /tomador/);
  assert.match(validarNotaPortal({ ...DADOS, nf: '999-F', numeroNfse: '999' }, { raizes: RAIZES, filiais: FILIAIS, linhasNfse: LINHAS }).motivo, /não consta/);
  assert.match(validarNotaPortal({ ...DADOS, valor: 60, valorLiquido: 58 }, { raizes: RAIZES, filiais: FILIAIS, linhasNfse: LINHAS }).motivo, /não bate/);
  // fatura cobrando o liquido (nota com retencao): aceita
  const comRetencao = validarNotaPortal({ ...DADOS, nf: '124-F', numeroNfse: '124', valor: 105, valorLiquido: 100, codImp: 'IN' }, { raizes: RAIZES, filiais: FILIAIS, linhasNfse: LINHAS });
  assert.equal(comRetencao.ok, true);
  assert.equal(comRetencao.linha, LINHAS[1]);
});

test('escritorio sugerido pelo ultimo lancamento do mesmo prestador para o mesmo tomador', () => {
  const fila = [
    { documento: '90-F', miro: '5105', cnpj_transp: PRESTADOR, entrada: { cnpjTransp: PRESTADOR, cnpjTomador: '22222222000100', escrV: 'Z999' } },
    { documento: '88-F', miro: '5104', cnpj_transp: PRESTADOR, entrada: { cnpjTransp: PRESTADOR, cnpjTomador: TOMADOR, escrV: 'z044' } },
  ];
  assert.deepEqual(sugerirEscritorio({ cnpjTransp: PRESTADOR, cnpjTomador: TOMADOR, fila, parametros: PARAMETROS }), { escrV: 'Z044', ccDireto: '', origem: 'NF 88-F' });

  // sem fila: historico de lancamentos (so tem o centro de custo) -> escritorio pela tabela Escritorios BI
  const lancamentos = [{ documento: '70-F', cnpj_transp: PRESTADOR, empresa: '1000', centro: '1013', centro_custo: '6210Z023', miro: '5100' }];
  assert.deepEqual(sugerirEscritorio({ cnpjTransp: PRESTADOR, cnpjTomador: TOMADOR, lancamentos, parametros: PARAMETROS }), { escrV: 'Z023', ccDireto: '', origem: 'NF 70-F' });
  const nd = [{ documento: '71-F', cnpj_transp: PRESTADOR, empresa: '1000', centro: '1013', centro_custo: 'CCND01', miro: '5101' }];
  assert.deepEqual(sugerirEscritorio({ cnpjTransp: PRESTADOR, cnpjTomador: TOMADOR, lancamentos: nd, parametros: PARAMETROS }), { escrV: 'N/D', ccDireto: 'CCND01', origem: 'NF 71-F' });

  // fila sem MIRO nao vale; outro tomador nao vale
  assert.equal(sugerirEscritorio({ cnpjTransp: PRESTADOR, cnpjTomador: TOMADOR, fila: [{ ...fila[1], miro: null }], parametros: PARAMETROS }), null);
  assert.equal(sugerirEscritorio({ cnpjTransp: PRESTADOR, cnpjTomador: '33333333000100', fila, lancamentos, parametros: PARAMETROS }), null);
});

test('item da fila do robo: mesmas contas do robo (empresa, centro, centro de custo) e Cod/CFOP da nota', () => {
  const fatura = { numero_fatura: '5199', data_vencimento: '2099-01-10' };
  const entrada = montarEntradaPortal(DADOS, { fatura, sugestao: { escrV: 'Z044', ccDireto: '' }, hoje: '2026-12-01' });
  assert.equal(entrada.fatura, '5199');
  assert.equal(entrada.vencimento, '2099-01-10');
  const { linha, item } = montarItemFilaPortal(entrada, PARAMETROS);
  assert.deepEqual(linha.erros, []);
  assert.equal(linha.emp, '1000');
  assert.equal(linha.centro, '1013');
  assert.equal(linha.cc, '6210Z044');
  assert.equal(linha.codImp, 'IQ');
  assert.equal(linha.cfop, '1933AA');
  assert.equal(item.tipo, 'NFSE');
  assert.equal(item.chave, `123-F/${PRESTADOR}`);
  assert.equal(item.documento, '123-F');
  assert.equal(item.entrada.escrV, 'Z044');
  assert.equal(item.entrada.registro.centro_custo, '6210Z044');

  // sem lancamento anterior: entra na fila, com a pendencia do escritorio para a equipe completar
  const semEscr = montarItemFilaPortal(montarEntradaPortal(DADOS, { fatura }), PARAMETROS);
  assert.ok(semEscr.linha.erros.includes('escritorio de vendas vazio'));
  // vencimento ja passado nao vai para a grade (o robo usa a data do lote)
  assert.equal(montarEntradaPortal(DADOS, { fatura: { data_vencimento: '2020-01-01' }, hoje: '2026-12-01' }).vencimento, undefined);
});

test('mesclar na fila nao perde pedido/MIRO que ja saiu', () => {
  const novo = { tipo: 'NFSE', chave: 'k', documento: '123-F', valor: 10, entrada: { escrV: 'Z044' }, pedido: '', miro: '' };
  const m = mesclarFila({ pedido: '4500', miro: null, motivo: 'erro SAP', entrada: {} }, novo, 'Portal', 'agora');
  assert.equal(m.pedido, '4500');
  assert.equal(m.motivo, 'erro SAP');
  assert.equal(m.atualizado_por, 'Portal');
  assert.equal(mesclarFila(null, novo, 'Portal', 'agora').descartado, false);
});

test('situacao de cada NFS-e da fatura para a transportadora', () => {
  const l = LINHAS[0];
  assert.equal(situacaoNfseLinha(l, { raizes: RAIZES }).status, 'FALTA_PDF');
  const fila = (extra) => [{ documento: '123-F', cnpj_transp: PRESTADOR, entrada: { escrV: 'Z044' }, ...extra }];
  assert.equal(situacaoNfseLinha(l, { fila: fila({}), raizes: RAIZES }).status, 'FILA');
  assert.equal(situacaoNfseLinha(l, { fila: fila({ entrada: { escrV: '' } }), raizes: RAIZES }).status, 'FILA_PENDENTE');
  assert.equal(situacaoNfseLinha(l, { fila: fila({ pedido: '4500' }), raizes: RAIZES }).status, 'PEDIDO');
  assert.equal(situacaoNfseLinha(l, { fila: fila({ motivo: 'CFOP' }), raizes: RAIZES }).status, 'RECUSADA_SAP');
  assert.equal(situacaoNfseLinha(l, { fila: fila({ miro: '5106' }), raizes: RAIZES }).rotulo, 'Lançada (MIRO 5106)');
  assert.equal(situacaoNfseLinha(l, { lancamentos: [{ documento: '123-F', cnpj_transp: PRESTADOR, miro: '5107' }], raizes: RAIZES }).status, 'LANCADA');
  // nota de mesmo numero de outra transportadora nao conta
  assert.equal(situacaoNfseLinha(l, { fila: [{ documento: '123-F', cnpj_transp: '99999999000100', entrada: {} }], raizes: RAIZES }).status, 'FALTA_PDF');
});

test('painel separa as faturas de NFS-e (em aberto) das aptas de CT-e', () => {
  const ref = new Date('2026-12-01T12:00:00');
  const base = { status: 'PENDENTE', valor_fatura: 1000, data_emissao: '2026-11-10', data_vencimento: '2026-12-20' };
  const faturas = [{ ...base, id: 'C' }, { ...base, id: 'N' }, { ...base, id: 'M' }, { ...base, id: 'P', status: 'PAGA' }];
  const resumos = new Map([['C', { total: 2, nfse: 0 }], ['N', { total: 0, nfse: 2 }], ['M', { total: 1, nfse: 1 }], ['P', { total: 0, nfse: 1 }]]);
  const b = classificarFaturasPortal(faturas, resumos, ref);
  assert.deepEqual(b.aptas.map((f) => f.id), ['C']);
  assert.deepEqual(b.nfse.map((f) => f.id).sort(), ['M', 'N']);
});

// ---------------------------------------------------------------- leitura do PDF no servidor (pdf.js no Node)
function pdfComTexto(linhas) {
  const conteudo = `BT /F1 10 Tf 40 800 Td 14 TL ${linhas.map((l) => `(${l}) Tj T*`).join(' ')} ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objs.map((o, i) => { const off = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return off; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

function dbFalso() {
  const inserts = [];
  const b = (tabela) => {
    const q = { select: () => q, eq: () => q, in: () => q, not: () => q, order: () => q, limit: () => q,
      maybeSingle: () => Promise.resolve({ data: null, error: null }),
      insert: (linha) => { inserts.push([tabela, linha]); return Promise.resolve({ error: null }); },
      upsert: (linha) => { inserts.push([tabela, linha]); return Promise.resolve({ error: null }); },
      then: (ok) => Promise.resolve({ data: [], error: null }).then(ok) };
    return q;
  };
  return { inserts, from: b };
}

test('PDF lido no servidor; nota que nao e reconhecida e recusada e o envio vai para o historico (sem guardar o PDF)', async () => {
  const { paginasDoPdfBytes, processarNfsePdf } = await import('../api/_portalNfse.mjs');
  const bytes = pdfComTexto(['Prefeitura Municipal', 'Documento qualquer']);
  const { paginas, totalPaginas } = await paginasDoPdfBytes(bytes);
  assert.equal(totalPaginas, 1);
  assert.deepEqual(paginas[0], ['Prefeitura Municipal', 'Documento qualquer']);

  const db = dbFalso();
  const r = await processarNfsePdf(db, {
    fatura: { id: 'F1', numero_fatura: '5199' }, transportadora: { nome: 'WM' }, raizes: RAIZES,
    resumo: { itens: LINHAS }, arquivo: { nome: 'nota.pdf', pdf: bytes.toString('base64') }, enviadoPor: 'Fulano',
  });
  assert.equal(r.ok, true);
  assert.equal(r.resultados[0].decisao, 'RECUSADA');
  assert.match(r.resultados[0].motivo, /Não consegui ler a nota/);
  const hist = db.inserts.find(([t]) => t === 'auditoria_fatura_historico')[1];
  assert.equal(hist.acao, 'NFSE_PORTAL_ANTECIPACAO');
  assert.equal(hist.usuario_nome, 'Fulano');
  assert.equal(hist.metadata.sha256.length, 64);
  assert.ok(!JSON.stringify(db.inserts).includes(bytes.toString('base64').slice(0, 40)), 'o PDF nao pode ser gravado');
  assert.equal(db.inserts.some(([t]) => t === 'robos_fila'), false);

  const naoPdf = await processarNfsePdf(db, { fatura: { id: 'F1' }, transportadora: { nome: 'WM' }, raizes: RAIZES, resumo: {}, arquivo: { nome: 'x.pdf', pdf: Buffer.from('ola').toString('base64') }, enviadoPor: 'Fulano' });
  assert.match(naoPdf.resultados[0].motivo, /não é um PDF/);
});
