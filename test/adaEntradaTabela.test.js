import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { ehEntradaTabela, ehImagemTabela, linhasDoTextoTabela, normalizarEntradaTabela } from '../api/_adaEntradaTabela.mjs';
import { pedidoDeTabela } from '../scripts/ada-worker.mjs';

test('ADA reconhece planilha, PDF e formatos comuns de imagem como entrada de tabela', () => {
  for (const nome of ['a.xlsx', 'a.csv', 'a.pdf', 'a.png', 'a.jpg', 'a.jpeg', 'a.webp', 'a.bmp', 'a.tif', 'a.tiff']) assert.equal(ehEntradaTabela(nome), true, nome);
  assert.equal(ehImagemTabela('tabela.PNG'), true);
  assert.equal(ehEntradaTabela('contrato.docx'), false);
  assert.equal(pedidoDeTabela({ categoria: 'GERAL', mensagens: [{ autor: 'usuario', texto: 'formate esta tabela', anexos: [{ nome: 'foto.jpg' }] }] }), true);
  assert.equal(pedidoDeTabela({ categoria: 'GERAL', mensagens: [{ autor: 'usuario', texto: 'audite e implante esta tabela', anexos: [{ nome: 'rotas.xlsx' }, { nome: 'fretes.xlsx' }] }] }), true);
});

test('texto extraido preserva linhas e separa colunas por espaco amplo', () => {
  assert.deepEqual(linhasDoTextoTabela('Faixa  Peso  Valor\n0 a 10 kg   10,00\nGRIS;0,15%'), [['Faixa', 'Peso', 'Valor'], ['0 a 10 kg', '10,00'], ['GRIS', '0,15%']]);
});

test('planilha existente passa sem conversao', async () => {
  const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['UF', 'Frete'], ['SP', 10]]), 'Tabela');
  const arquivo = { nome: 'tabela.xlsx', bytes: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) };
  assert.equal(await normalizarEntradaTabela(arquivo), arquivo);
});
