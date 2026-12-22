import { REGIMES, normalizarNomeReforma } from './reformaTributaria.js';
import { parseNumeroPlanilha } from './parseNumeroPlanilha.js';

export const COLUNAS_BASE_REFORMA = ['ID', 'Transportadora', 'Status', 'Regime', '% PIS/Cofins', '% Desconto', 'Aplicar redução'];

export function montarBaseReforma(transportadoras = [], configs = []) {
  const porId = new Map(configs.map((c) => [String(c.transportadoraId), c]));
  return transportadoras.map((t) => {
    const c = porId.get(String(t.id));
    return {
      ID: t.id,
      Transportadora: t.nome,
      Status: t.status || '',
      Regime: REGIMES[c?.regime] || '',
      '% PIS/Cofins': c?.pisCofins ?? '',
      '% Desconto': c?.desconto ?? '',
      'Aplicar redução': c?.regime ? (c.aplicarReducao === false ? 'NÃO' : 'SIM') : '',
    };
  });
}

const limpo = (v) => String(v ?? '').trim();
const semAcento = (v) => limpo(v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

function lerRegime(texto) {
  const v = semAcento(texto);
  if (['REAL', 'LUCRO REAL'].includes(v)) return 'REAL';
  if (['PRESUMIDO', 'LUCRO PRESUMIDO'].includes(v)) return 'PRESUMIDO';
  if (['SIMPLES', 'SIMPLES NACIONAL'].includes(v)) return 'SIMPLES';
  return '';
}

// Percentual vazio = usa o padrao do regime.
function lerPercentual(valor) {
  if (limpo(valor) === '') return null;
  const n = parseNumeroPlanilha(valor, NaN);
  return n >= 0 && n < 100 ? n : NaN;
}

// Le a planilha de volta. Linha sem regime e ignorada (nunca apaga o que ja esta cadastrado).
export function lerBaseReforma(linhas = [], transportadoras = [], configs = []) {
  const porId = new Map(transportadoras.map((t) => [String(t.id), t]));
  const porNome = new Map(transportadoras.map((t) => [normalizarNomeReforma(t.nome), t]));
  const atuais = new Map(configs.map((c) => [String(c.transportadoraId), c]));
  const alteracoes = [];
  const erros = [];
  let semRegime = 0;
  let iguais = 0;

  linhas.forEach((linha, i) => {
    const numero = i + 2;
    if (!limpo(linha.Regime)) { semRegime += 1; return; }
    const t = porId.get(limpo(linha.ID)) || porNome.get(normalizarNomeReforma(linha.Transportadora));
    if (!t) { erros.push(`Linha ${numero}: transportadora "${limpo(linha.Transportadora)}" não encontrada.`); return; }
    const regime = lerRegime(linha.Regime);
    if (!regime) { erros.push(`Linha ${numero}: regime "${limpo(linha.Regime)}" inválido.`); return; }
    const pisCofins = lerPercentual(linha['% PIS/Cofins']);
    const desconto = lerPercentual(linha['% Desconto']);
    if (Number.isNaN(pisCofins) || Number.isNaN(desconto)) { erros.push(`Linha ${numero}: percentual inválido.`); return; }
    const aplicarReducao = !['NAO', 'N', 'FALSE', '0'].includes(semAcento(linha['Aplicar redução']));

    const atual = atuais.get(String(t.id));
    const mesmo = (a, b) => (a === null || a === undefined ? b === null : b !== null && Number(a) === b);
    if (atual?.regime === regime && mesmo(atual.pisCofins, pisCofins) && mesmo(atual.desconto, desconto)
      && (atual.aplicarReducao !== false) === aplicarReducao) { iguais += 1; return; }
    alteracoes.push({ transportadora: t, config: { regime, pisCofins, desconto, aplicarReducao } });
  });

  return { alteracoes, erros, semRegime, iguais };
}
