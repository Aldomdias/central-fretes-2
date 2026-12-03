// Formatacao de tabela de transportadora no padrao Verum, no servidor (modulo Perguntas para a IA).
// Mesmo prompt/formato da tela Importacao IA de tabelas (api/importacao-ia-openai.js e importacao-ia-tabelas.js):
// se mudar a regra la, mudar aqui tambem.
import * as XLSX from 'xlsx';
import { montarXlsxVerum } from '../src/utils/verumXlsx.js';
import { CONHECIMENTO_VERUM_ADA, POLITICA_CONFIANCA_ADA } from './_adaConhecimentoFretes.mjs';

export const LOTE_LINHAS = 40;
export const EXTENSOES_PLANILHA = ['xlsx', 'xls', 'xlsb', 'xlsm', 'csv'];
export const ehPlanilha = (nome = '') => EXTENSOES_PLANILHA.includes(String(nome).split('.').pop().toLowerCase());

// Le todas as abas de uma planilha (mesma leitura da tela: sheet_to_json com defval '').
export function lerPlanilha(buffer, nomeArquivo) {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  return (wb.SheetNames || []).flatMap((aba) => XLSX.utils.sheet_to_json(wb.Sheets[aba], { defval: '' })
    .map((row) => ({ __arquivo: nomeArquivo, __aba: aba, ...row })));
}

// Tira linhas vazias e repetidas (ignorando de que arquivo/aba vieram).
export function prepararLinhas(linhas = []) {
  const vistos = new Set();
  return linhas.filter((l) => {
    const valores = Object.entries(l).filter(([k]) => !k.startsWith('__')).map(([, v]) => String(v ?? '').trim());
    if (!valores.some(Boolean)) return false;
    const chave = JSON.stringify(valores);
    if (vistos.has(chave)) return false;
    vistos.add(chave);
    return true;
  });
}

export function dividirLotes(linhas, tamanho = LOTE_LINHAS) {
  const lotes = [];
  for (let i = 0; i < linhas.length; i += tamanho) lotes.push(linhas.slice(i, i + tamanho));
  return lotes;
}

export function mensagensLote({ linhas, contexto, arquivo }) {
  return [
    { role: 'system', content: PROMPT_TABELA },
    {
      role: 'user',
      content: [
        `Contexto do usuário: ${JSON.stringify(contexto)}`,
        `Arquivo: ${arquivo || 'não informado'}`,
        `Formato obrigatório: ${schemaPedidoTabela()}`,
        `Linhas extraídas da planilha: ${JSON.stringify(linhas)}`,
      ].join('\n\n'),
    },
  ];
}

// Igual a mesclarResultadosIa da tela Importacao IA de tabelas.
export function mesclarResultados(lista) {
  const validos = lista.filter(Boolean);
  if (!validos.length) return { rotas: [], fretes: [], generalidades: {}, gaps: [], resumo: {} };
  const base = validos.find((r) => r.transportadora || r.origem?.cidade) || validos[0];
  const coberturas = validos.map((r) => Number(r.resumo?.cobertura_percentual)).filter((v) => Number.isFinite(v));
  return {
    transportadora: base.transportadora,
    origem: base.origem,
    vigencia: base.vigencia,
    modelo: base.modelo,
    rotas: validos.flatMap((r) => r.rotas || []),
    fretes: validos.flatMap((r) => r.fretes || []),
    generalidades: validos.reduce((acc, r) => Object.assign(acc, r.generalidades || {}), {}),
    gaps: validos.flatMap((r) => r.gaps || []),
    resumo: {
      cobertura_percentual: coberturas.length ? Math.round(coberturas.reduce((a, b) => a + b, 0) / coberturas.length) : 0,
      prazos_pendentes: validos.reduce((s, r) => s + (Number(r.resumo?.prazos_pendentes) || 0), 0),
      observacoes: [...new Set(validos.flatMap((r) => r.resumo?.observacoes || []))],
    },
  };
}

const txt = (v) => (v === null || v === undefined ? '' : String(v).trim());
const num = (v) => {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? n : v;
};
const paraNomeArquivo = (v) => txt(v).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'tabela';

// Converte o resultado da IA nas linhas dos arquivos oficiais do Verum e gera os xlsx (+ conferencia).
// Devolve { arquivos: [{nome, bytes}], rotas, fretes, gaps, generalidades }.
export function gerarArquivosVerum(resultado, { canal = 'B2B', transportadora = '' } = {}) {
  const nome = txt(resultado.transportadora) || txt(transportadora) || 'Transportadora';
  const unidade = String(canal).toUpperCase() === 'B2C' ? '0001 - B2C' : '0001 - B2B';
  const vig = resultado.vigencia || {};
  const origem = resultado.origem || {};
  const rotas = (resultado.rotas || []).map((r) => ({
    'Nome da transportadora': nome,
    'Código da unidade': unidade,
    Cotação: txt(r.cotacao),
    'Código IBGE Origem': txt(r.ibge_origem) || txt(origem.ibge),
    'Código IBGE Destino': txt(r.ibge_destino),
    'CEP inicial': txt(r.cep_inicial),
    'CEP final': txt(r.cep_final),
    'Método de envio': 'Normal',
    'Prazo de entrega': num(r.prazo),
    'Início da vigência': txt(r.inicio_vigencia) || txt(vig.inicio),
    'Término da vigência': txt(r.fim_vigencia) || txt(vig.fim),
  }));
  const fretes = (resultado.fretes || []).map((f) => ({
    'Nome da transportadora': nome,
    'Código da unidade': unidade,
    'Regra de cálculo': Number(f.taxa_aplicada) > 0 ? 'Sem regra' : 'Maior valor',
    'Rota do frete': txt(f.rota_do_frete),
    'Peso mínimo': num(f.peso_minimo),
    'Peso limite': num(f.peso_limite),
    'Excesso de peso': num(f.excesso_de_peso),
    'Taxa aplicada': num(f.taxa_aplicada),
    'Frete percentual': num(f.frete_percentual),
    'Frete mínimo': num(f.frete_minimo),
    'Início da vigência': txt(f.inicio_vigencia) || txt(vig.inicio),
    'Fim da vigência': txt(f.fim_vigencia) || txt(vig.fim),
  }));
  const base = `${paraNomeArquivo(nome)}${origem.cidade ? `-${paraNomeArquivo(origem.cidade)}` : ''}-${String(canal).toLowerCase()}`;
  const arquivos = [];
  if (rotas.length) arquivos.push({ nome: `${base}-rotas-verum.xlsx`, bytes: Buffer.from(montarXlsxVerum('rotas', rotas)) });
  if (fretes.length) arquivos.push({ nome: `${base}-fretes-verum.xlsx`, bytes: Buffer.from(montarXlsxVerum('cotacoes', fretes)) });

  const wb = XLSX.utils.book_new();
  const gen = Object.entries(resultado.generalidades || {}).map(([taxa, valor]) => ({ Taxa: taxa, Valor: typeof valor === 'object' ? JSON.stringify(valor) : valor }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gen.length ? gen : [{ Taxa: '(nenhuma)', Valor: '' }]), 'Generalidades');
  const gaps = (resultado.gaps || []).map((g) => ({ Tipo: g.tipo, Descricao: g.descricao, 'Linhas afetadas': g.linhas_afetadas }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(gaps.length ? gaps : [{ Tipo: '(nenhum)', Descricao: '', 'Linhas afetadas': '' }]), 'Gaps');
  const obs = (resultado.resumo?.observacoes || []).map((o) => ({ Observacao: o }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(obs.length ? obs : [{ Observacao: '(nenhuma)' }]), 'Observacoes');
  arquivos.push({ nome: `${base}-conferencia.xlsx`, bytes: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) });
  return { arquivos, rotas: rotas.length, fretes: fretes.length, gaps: gaps.length, generalidades: gen.length };
}

export const PROMPT_TABELA = `Você normaliza tabelas de frete para o padrão Verum da Central Fretes.
Nunca invente dados. Origem, canal, unidade e vigência precisam de evidência; se faltarem, gere gap.
Regra de cálculo: taxa fixa positiva = Sem regra; taxa zero com percentual/mínimo = Maior valor.
Faixa de peso: taxa_aplicada é o valor fixo; excesso_de_peso só na última faixa; frete_minimo 0.
Percentual puro: pesos 0 e 999999999; taxa 0; excesso 0; percentual e mínimo conforme a rota.
Gris, pedágio, TAS, CTRC, despacho e taxas gerais nunca entram em fretes ou rotas: coloque em generalidades.
Preserve códigos próprios de praça; caso não existam, use UF-CAPITAL, UF-INT1 etc.
Prazo ausente deve ser 999 e gerar gap. Não bloqueie rotas válidas por destinos faltantes.
Não suponha vigência: use somente a informada no contexto ou documento.
${POLITICA_CONFIANCA_ADA}
${CONHECIMENTO_VERUM_ADA}
Retorne exclusivamente JSON válido, sem markdown, seguindo exatamente o formato pedido.`;

export function schemaPedidoTabela() {
  return `{
    "transportadora":"string", "origem":{"cidade":"string","uf":"string","ibge":"string"},
    "vigencia":{"inicio":"YYYY-MM-DD","fim":"YYYY-MM-DD","fonte":"documento|informada_usuario"},
    "modelo":"percentual|faixa_peso|misto",
    "fretes":[{"rota_do_frete":"string","cidade_origem":"string","uf_origem":"string","uf_destino":"string","peso_minimo":0,"peso_limite":0,"excesso_de_peso":0,"taxa_aplicada":0,"frete_percentual":0,"frete_minimo":0,"inicio_vigencia":"YYYY-MM-DD","fim_vigencia":"YYYY-MM-DD"}],
    "rotas":[{"cotacao":"string","cidade_origem":"string","uf_origem":"string","ibge_origem":"string","cidade_destino":"string","uf_destino":"string","ibge_destino":"string","cep_inicial":"string","cep_final":"string","prazo":0,"inicio_vigencia":"YYYY-MM-DD","fim_vigencia":"YYYY-MM-DD"}],
    "generalidades":{}, "gaps":[{"tipo":"string","descricao":"string","linhas_afetadas":0}],
    "resumo":{"cobertura_percentual":0,"prazos_pendentes":0,"observacoes":["string"]}
  }`;
}

