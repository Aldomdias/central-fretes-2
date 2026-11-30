import test from 'node:test';
import assert from 'node:assert/strict';
import { contasDoRelatorioFbl1n, converterFbl1nParaSapui5, deParaDoSapui5, normalizarContaSap, pareceRelatorioFbl1n } from '../src/utils/sapFbl1n.js';
import { extrairLancamentosCteSap } from '../src/utils/lancamentosCteSap.js';
import { mapearPagamentoSap, pareceRelatorioPagamentosSap } from '../src/utils/auditoriaFretesDomain.js';

// Cabecalho real exportado da FBL1N (Lista > Exportar > Planilha).
const linhaCte = {
  'Símb.prtds.em aberto/comp': '', 'Nº documento': '5106324658', 'Tipo de documento': 'RE', 'Data do documento': 46353,
  'Montante em moeda interna': -620, 'Moeda interna': 'BRL', 'Doc.compensação': '', Texto: 'Fatura brut. 0097269600 2233180-3',
  'Vencimento líquido': 46383, 'Data de compensação': '', 'Referência': '2233180-3', 'Data de lançamento': 46353, 'Data de entrada': 46353,
  Atribuição: '', Empresa: '1420', Conta: '24866',
};
const linhaFaturaPaga = {
  ...linhaCte, 'Nº documento': '1900030227', 'Tipo de documento': 'KT', 'Referência': '64154', Conta: '0003589830',
  'Montante em moeda interna': -11000, 'Doc.compensação': '2000123456', 'Data de compensação': 46354, Texto: 'Fatura Agrupada CTEs',
};
const total = { 'Nº documento': '', 'Montante em moeda interna': -11620 };
const dePara = new Map([
  ['24866', { cnpj: '00972696000380', nome: 'V. M. RAMOS E CIA LTDA' }],
  ['3589830', { cnpj: '02968651000286', nome: 'RODOTISTA TRANSPORTES LTDA' }],
]);

test('reconhece a FBL1N e nao confunde com o relatorio do Fiori', () => {
  assert.equal(pareceRelatorioFbl1n(Object.keys(linhaCte)), true);
  assert.equal(pareceRelatorioFbl1n(['Referência', 'Nome do fornecedor', 'Montante (ME)', 'Nº documento', 'Conta']), false);
});

test('conta normalizada sem zeros a esquerda', () => {
  assert.equal(normalizarContaSap('0003589830'), '3589830');
  assert.equal(normalizarContaSap('cen6002'), 'CEN6002');
  assert.deepEqual(contasDoRelatorioFbl1n([linhaCte, linhaFaturaPaga, total]).sort(), ['24866', '3589830']);
});

test('converte para o formato do Fiori com o CNPJ da conta e ignora a linha de total', () => {
  const { linhas, contasSemCnpj } = converterFbl1nParaSapui5([linhaCte, linhaFaturaPaga, total], dePara);
  assert.equal(linhas.length, 2);
  assert.equal(contasSemCnpj.size, 0);
  assert.equal(pareceRelatorioPagamentosSap(Object.keys(linhas[0])), true);

  const [cte] = extrairLancamentosCteSap(linhas, 'fbl1n.xlsx');
  assert.equal(cte.cnpj_emitente, '00972696000380');
  assert.equal(cte.numero_cte, '2233180');
  assert.equal(cte.serie_cte, '3');
  assert.equal(cte.montante, -620);
  assert.equal(cte.data_lancamento, '2026-11-27');
  assert.equal(cte.data_vencimento, '2026-12-27');

  const pago = mapearPagamentoSap(linhas[1]);
  assert.equal(pago.numero_fatura, '64154');
  assert.equal(pago.cnpj, '02968651000286');
  assert.equal(pago.compensado, true);
  assert.equal(pago.documento_compensacao, '2000123456');
  assert.equal(pago.data_pagamento, '2026-11-28');
});

test('conta fora do de-para fica sem CNPJ e e contada', () => {
  const { linhas, contasSemCnpj } = converterFbl1nParaSapui5([{ ...linhaCte, Conta: '999' }], dePara);
  assert.equal(linhas[0]['Nº ID fiscal 1'], '');
  assert.equal(contasSemCnpj.get('999'), 1);
  assert.equal(extrairLancamentosCteSap(linhas).length, 0);
});

test('de-para a partir do relatorio do Fiori', () => {
  const lista = deParaDoSapui5([
    { Fornecedor: '0000024866', 'Nº ID fiscal 1': '00.972.696/0003-80', 'Nome do fornecedor': 'V. M. RAMOS' },
    { Fornecedor: '1', 'Nº ID fiscal 1': '' },
  ]);
  assert.deepEqual(lista, [{ codigo_fornecedor: '24866', cnpj: '00972696000380', nome: 'V. M. RAMOS' }]);
});

test('FBL1N sem data de lancamento e sinalizada', () => {
  // So "Data de entrada" nao serve: e o dia da digitacao.
  const semData = { ...linhaCte };
  delete semData['Data de lançamento'];
  assert.equal(converterFbl1nParaSapui5([semData], dePara).semDataLancamento, true);
  assert.equal(converterFbl1nParaSapui5([linhaCte], dePara).semDataLancamento, false);
});
