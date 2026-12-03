import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { CONHECIMENTO, } from '../api/_iaAgente.mjs';
import { PROMPT_TABELA, gerarArquivosVerum } from '../api/_iaTabelasVerum.mjs';
import { CONHECIMENTO_COMPLETO_ADA } from '../api/_adaConhecimentoFretes.mjs';

test('conhecimento geral entra na ADA com limites de confianca', () => {
  assert.match(CONHECIMENTO_COMPLETO_ADA, /Nunca acuse fraude/);
  assert.match(CONHECIMENTO_COMPLETO_ADA, /Legislacao e regra fiscal exigem fonte oficial vigente/);
  assert.match(CONHECIMENTO, /Analista de cadastro de tabelas/);
  assert.match(CONHECIMENTO, /CONFIRMADO NOS DADOS/);
  assert.match(CONHECIMENTO, /Aldo pensa em fluxo completo/);
  assert.match(CONHECIMENTO, /previsao ou programacao nao e pagamento/i);
  assert.match(CONHECIMENTO, /Contagem parcial nao pode ser apresentada/);
});

test('prompt Verum nao presume origem, canal ou vigencia', () => {
  assert.match(PROMPT_TABELA, /Origem, canal, unidade e vigência precisam de evidência/);
  assert.doesNotMatch(PROMPT_TABELA, /Origem padrão: Itajaí/);
  assert.match(PROMPT_TABELA, /taxa fixa positiva = Sem regra/);
  assert.match(PROMPT_TABELA, /prazo ausente/i);
});

test('xlsx usa a regra de calculo vigente para taxa fixa e percentual', () => {
  const resultado = { transportadora: 'ALFA', origem: {}, vigencia: {}, rotas: [], generalidades: {}, gaps: [], resumo: {}, fretes: [
    { rota_do_frete: 'FIXA', peso_minimo: 0, peso_limite: 10, taxa_aplicada: 50, excesso_de_peso: 0, frete_percentual: 0, frete_minimo: 0 },
    { rota_do_frete: 'PCT', peso_minimo: 0, peso_limite: 999999999, taxa_aplicada: 0, excesso_de_peso: 0, frete_percentual: 3, frete_minimo: 40 },
  ] };
  const gerado = gerarArquivosVerum(resultado);
  const arq = gerado.arquivos.find((a) => /fretes-verum/.test(a.nome));
  const wb = XLSX.read(arq.bytes, { type: 'buffer' });
  const linhas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', range: 3 });
  const regras = linhas.map((l) => l['Regra de cálculo']).filter(Boolean);
  assert.deepEqual(regras, ['Sem regra', 'Maior valor']);
});
