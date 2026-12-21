// Motor unico da Reforma Tributaria (PIS/Cofins -> CBS/IBS por fora).
//
// E uma CAMADA sobre o calculo da tabela: nunca altera os valores cadastrados. O ponto de ligacao e o
// freteCalcEngine (calcularFretePercentual / calcularFreteFaixaPeso), por onde passam auditoria,
// simuladores, comparativos, e-commerce e perda. Sem contexto carregado (ou antes das migrations)
// nada muda no calculo atual.
//
// Modulo puro (sem import de Supabase) para rodar tambem em Web Worker, no robo e nos testes.

export const PREFIXO_VERSAO_REFORMA = '__REFORMA__';
export const PIS_COFINS_REFERENCIA = 9.25; // custo liquido comparavel antes da data de inicio

export const REGIMES = {
  REAL: 'Lucro Real',
  PRESUMIDO: 'Lucro Presumido',
  SIMPLES: 'Simples Nacional',
};

export const TIPOS_PRECIFICACAO = {
  PRE: 'Pré-reforma (com PIS/Cofins)',
  POS: 'Pós-reforma (valor líquido)',
};

export const PADRAO_REFORMA = {
  dataInicio: '2027-01-01',
  auditoriaUsaBrutoReforma: true,
  regimes: {
    REAL: { pisCofins: 9.25, desconto: 0 },
    PRESUMIDO: { pisCofins: 3.65, desconto: 5.81 },
    SIMPLES: { pisCofins: 0, desconto: 0 },
  },
  aliquotas: [{ inicio: '2027-01-01', fim: '', cbs: 10.4, ibs: 0.1 }],
};

const CHAVE_DATA_SIMULACAO = 'central-fretes:reforma-data-simulacao';

let contextoAtual = null;
let dataSimulacaoManual = '';

export function criarContextoReforma({ global = {}, aliquotas, transportadoras = [], tabelas = [] } = {}) {
  const regimes = { ...PADRAO_REFORMA.regimes, ...(global.regimes || {}) };
  const porId = {};
  const porNome = {};
  transportadoras.forEach((item) => {
    if (item.transportadoraId) porId[String(item.transportadoraId)] = item;
    if (item.nome) porNome[normalizarNomeReforma(item.nome)] = item;
  });
  const porTabela = {};
  tabelas.forEach((item) => { porTabela[item.chave] = item; });
  return {
    ativo: true,
    dataInicio: global.dataInicio || PADRAO_REFORMA.dataInicio,
    auditoriaUsaBrutoReforma: global.auditoriaUsaBrutoReforma ?? true,
    regimes,
    aliquotas: aliquotas?.length ? aliquotas : PADRAO_REFORMA.aliquotas,
    porId,
    porNome,
    porTabela,
  };
}

export function setContextoReforma(contexto) { contextoAtual = contexto || null; }
export function getContextoReforma() { return contextoAtual; }

export function hojeIso() {
  const agora = new Date();
  return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`;
}

// Web Workers nao enxergam o contexto da tela: vai junto na mensagem.
export function payloadReforma() {
  return { contextoReforma: contextoAtual, dataSimulacao: getDataSimulacao() };
}

export function aplicarPayloadReforma(mensagem = {}) {
  setContextoReforma(mensagem.contextoReforma);
  setDataSimulacao(mensagem.dataSimulacao);
}

// Data de referencia das simulacoes, comparativos e provisao (seletor; default hoje).
export function getDataSimulacao() {
  if (dataSimulacaoManual) return dataSimulacaoManual;
  try {
    const salva = globalThis.sessionStorage?.getItem(CHAVE_DATA_SIMULACAO);
    if (salva) return salva;
  } catch { /* worker ou navegador sem storage */ }
  return hojeIso();
}

export function setDataSimulacao(data) {
  dataSimulacaoManual = /^\d{4}-\d{2}-\d{2}$/.test(String(data || '')) ? data : '';
  try {
    if (dataSimulacaoManual) globalThis.sessionStorage?.setItem(CHAVE_DATA_SIMULACAO, dataSimulacaoManual);
    else globalThis.sessionStorage?.removeItem(CHAVE_DATA_SIMULACAO);
  } catch { /* sem storage */ }
}

export function normalizarNomeReforma(nome) {
  return String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}

export function paraDataIso(valor) {
  const texto = String(valor || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(texto)) return texto.slice(0, 10);
  const br = texto.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return br ? `${br[3]}-${br[2]}-${br[1]}` : '';
}

export function aliquotaNaData(contexto, data) {
  const vigentes = (contexto?.aliquotas || [])
    .filter((a) => (!a.inicio || data >= a.inicio) && (!a.fim || data <= a.fim))
    .sort((a, b) => String(b.inicio || '').localeCompare(String(a.inicio || '')));
  const linha = vigentes[0];
  const cbs = Number(linha?.cbs || 0);
  const ibs = Number(linha?.ibs || 0);
  return { cbs, ibs, total: cbs + ibs };
}

const informado = (v) => v !== null && v !== undefined && v !== '';
const primeiro = (...valores) => valores.find(informado);

export function chaveTabelaReforma({ origemId, grupo = '', negociacaoId } = {}) {
  return negociacaoId ? `neg:${negociacaoId}` : `org:${origemId}|${grupo || ''}`;
}

export function configDaTransportadora(contexto, transportadora = {}) {
  const id = String(transportadora.tabelaAlternativaDe || transportadora.transportadoraId || transportadora.id || '');
  return contexto?.porId?.[id]
    || contexto?.porNome?.[normalizarNomeReforma(transportadora.nomeOriginal || transportadora.nome)]
    || null;
}

// Precedencia: ajuste da tabela > padrao da transportadora > default global do regime.
export function resolverConfigReforma(contexto, { transportadora = {}, origem = {} } = {}) {
  const daTransportadora = configDaTransportadora(contexto, transportadora);
  const grupo = transportadora.origemNegociacao ? '' : (transportadora.varianteTabela || '');
  const chave = transportadora.origemNegociacao
    ? chaveTabelaReforma({ negociacaoId: transportadora.negociacaoId })
    : chaveTabelaReforma({ origemId: origem.id, grupo });
  const daTabela = contexto?.porTabela?.[chave] || null;
  const regime = daTransportadora?.regime || '';
  const padrao = contexto?.regimes?.[regime] || null;
  const versaoEfetivada = Boolean(origem.__versaoReforma?.[grupo]);

  const ajustadaNaTabela = daTabela
    && [daTabela.aplicarReducao, daTabela.pisCofins, daTabela.desconto].some(informado);
  const daEntidade = daTransportadora
    && [daTransportadora.pisCofins, daTransportadora.desconto, daTransportadora.aplicarReducao].some(informado);

  return {
    regime,
    tipoPrecificacao: versaoEfetivada ? 'POS' : (daTabela?.tipoPrecificacao || 'PRE'),
    // Sem regime cadastrado a reducao nao se aplica (CBS/IBS continua sendo calculado).
    aplicarReducao: Boolean(regime) && Boolean(primeiro(daTabela?.aplicarReducao, daTransportadora?.aplicarReducao, true)),
    pisCofins: Number(primeiro(daTabela?.pisCofins, daTransportadora?.pisCofins, padrao?.pisCofins, 0)),
    desconto: Number(primeiro(daTabela?.desconto, daTransportadora?.desconto, padrao?.desconto, 0)),
    origemConfig: ajustadaNaTabela ? 'tabela' : daEntidade ? 'transportadora' : 'global',
  };
}

export function fatorReducao(pisCofins, desconto) {
  return (1 - Number(pisCofins || 0) / 100) * (1 - Number(desconto || 0) / 100);
}

/**
 * Funcao central. `freteTabela` e o calculo atual SEM ICMS (peso, ad valorem, GRIS, pedagio, TAS,
 * minimos e taxas). `aliquotaIcms` aceita 12 ou 0.12; 0 quando a tabela nao incide ICMS.
 */
export function calcularFreteReforma({ freteTabela = 0, config = {}, contexto = contextoAtual, dataReferencia = '', aliquotaIcms = 0 } = {}) {
  const tabela = Number(freteTabela) || 0;
  const data = paraDataIso(dataReferencia) || getDataSimulacao();
  const icmsBruto = Number(aliquotaIcms) || 0;
  const aliqIcms = icmsBruto > 1 ? icmsBruto / 100 : icmsBruto;
  const porDentro = (valor) => (aliqIcms > 0 && aliqIcms < 1 ? valor / (1 - aliqIcms) : valor);
  const regraAplicada = Boolean(contexto?.ativo) && data >= contexto.dataInicio;
  const tipo = config.tipoPrecificacao === 'POS' ? 'POS' : 'PRE';
  const comum = {
    data_referencia: data,
    frete_tabela: tabela,
    regra_aplicada: regraAplicada,
    tipo_tabela: tipo,
    regime: config.regime || '',
    pis_cofins_pct: Number(config.pisCofins || 0),
    desconto_pct: Number(config.desconto || 0),
    origem_config: config.origemConfig || 'global',
    aliquota_icms: aliqIcms,
  };

  if (!regraAplicada) {
    const bruto = porDentro(tabela);
    return {
      ...comum,
      reducao_aplicada: false,
      fator: 1,
      frete_liquido: tabela,
      aliquota_cbs_ibs: 0,
      cbs_pct: 0,
      ibs_pct: 0,
      cbs_ibs: 0,
      base_icms: bruto,
      icms: bruto - tabela,
      frete_bruto: bruto,
      custo_liquido_cantu: tabela * (1 - PIS_COFINS_REFERENCIA / 100),
    };
  }

  const reducao = tipo === 'PRE' && Boolean(config.aplicarReducao);
  const fator = reducao ? fatorReducao(config.pisCofins, config.desconto) : 1;
  const liquido = tabela * fator;
  const aliq = aliquotaNaData(contexto, data);
  const cbsIbs = liquido * (aliq.total / 100);
  const bruto = porDentro(liquido + cbsIbs);
  const icms = bruto - liquido - cbsIbs;

  return {
    ...comum,
    reducao_aplicada: reducao,
    fator,
    frete_liquido: liquido,
    aliquota_cbs_ibs: aliq.total / 100,
    cbs_pct: aliq.cbs,
    ibs_pct: aliq.ibs,
    cbs_ibs: cbsIbs,
    base_icms: bruto,
    icms,
    frete_bruto: bruto,
    custo_liquido_cantu: bruto - icms - cbsIbs,
  };
}

// Contexto do calculo de uma linha, anexado as generalidades que vao para o freteCalcEngine.
export function prepararReforma({ transportadora, origem, dataReferencia = '' }) {
  if (!contextoAtual?.ativo) return null;
  return {
    contexto: contextoAtual,
    config: resolverConfigReforma(contextoAtual, { transportadora, origem }),
    dataReferencia: paraDataIso(dataReferencia) || getDataSimulacao(),
  };
}

// Valor usado para ordenar rankings/comparativos entre transportadoras.
export function valorComparacao(item) {
  const reforma = item?.reforma;
  return reforma?.regra_aplicada ? reforma.custo_liquido_cantu : Number(item?.total || 0);
}

/* ------------------------------------------------------------------ versoes efetivadas */

export function ehGrupoReforma(grupo) {
  return String(grupo || '').startsWith(PREFIXO_VERSAO_REFORMA);
}

export function grupoBaseReforma(grupo) {
  const texto = String(grupo || '');
  return ehGrupoReforma(texto) ? texto.slice(PREFIXO_VERSAO_REFORMA.length) : texto;
}

function gruposEfetivados(origem) {
  return Object.entries(origem?.vigenciasAlternativas || {})
    .filter(([grupo, v]) => ehGrupoReforma(grupo) && v?.inicio)
    .map(([grupo, v]) => ({ base: grupoBaseReforma(grupo), inicio: v.inicio, fim: v.fim || '' }));
}

const cacheOrigem = new WeakMap();

// Deixa na origem somente a versao valida na data: a efetivada (a partir da vigencia) ou a original.
// Origem sem versao de reforma volta intacta (mesma referencia).
export function origemNaData(origem, dataReferencia) {
  const efetivados = gruposEfetivados(origem);
  const temLinhasReforma = (origem?.cotacoes || []).some((c) => ehGrupoReforma(c.grupoTabelaAlternativa))
    || (origem?.rotas || []).some((r) => ehGrupoReforma(r.grupoTabelaAlternativa));
  if (!efetivados.length && !temLinhasReforma) return origem;

  const data = paraDataIso(dataReferencia) || getDataSimulacao();
  const ativos = new Set(efetivados.filter((e) => data >= e.inicio && (!e.fim || data <= e.fim)).map((e) => e.base));
  const chave = [...ativos].sort().map((base) => `[${base}]`).join('');
  const porChave = cacheOrigem.get(origem) || new Map();
  cacheOrigem.set(origem, porChave);
  if (porChave.has(chave)) return porChave.get(chave);

  const filtrar = (linhas = []) => linhas.filter((linha) => {
    const grupo = linha.grupoTabelaAlternativa || '';
    const base = grupoBaseReforma(grupo);
    return ativos.has(base) === ehGrupoReforma(grupo);
  }).map((linha) => (ehGrupoReforma(linha.grupoTabelaAlternativa)
    ? { ...linha, grupoTabelaAlternativa: grupoBaseReforma(linha.grupoTabelaAlternativa) || null }
    : linha));

  // Taxas especiais: a versao efetivada tem todos os destinos da original.
  const taxas = filtrar(origem.taxasEspeciais);
  let { generalidades } = origem;
  let generalidadesAlternativas = origem.generalidadesAlternativas || [];
  const efetivadas = generalidadesAlternativas.filter((g) => ehGrupoReforma(g.grupoTabelaAlternativa)
    && ativos.has(grupoBaseReforma(g.grupoTabelaAlternativa)));
  efetivadas.forEach((g) => {
    const base = grupoBaseReforma(g.grupoTabelaAlternativa);
    if (!base) generalidades = { ...generalidades, ...g, grupoTabelaAlternativa: undefined };
    else {
      generalidadesAlternativas = [
        ...generalidadesAlternativas.filter((x) => x.grupoTabelaAlternativa !== base),
        { ...g, grupoTabelaAlternativa: base },
      ];
    }
  });

  const resultado = {
    ...origem,
    generalidades,
    generalidadesAlternativas: generalidadesAlternativas.filter((g) => !ehGrupoReforma(g.grupoTabelaAlternativa)),
    rotas: filtrar(origem.rotas),
    cotacoes: filtrar(origem.cotacoes),
    taxasEspeciais: taxas,
    __versaoReforma: Object.fromEntries([...ativos].map((base) => [base, true])),
  };
  porChave.set(chave, resultado);
  return resultado;
}

const cacheTransportadoras = new WeakMap();

export function transportadorasNaData(transportadoras, dataReferencia) {
  if (!Array.isArray(transportadoras)) return transportadoras;
  const data = paraDataIso(dataReferencia) || getDataSimulacao();
  const porData = cacheTransportadoras.get(transportadoras) || new Map();
  cacheTransportadoras.set(transportadoras, porData);
  if (porData.has(data)) return porData.get(data);

  let mudou = false;
  const lista = transportadoras.map((t) => {
    let mudouOrigem = false;
    const origens = (t.origens || []).map((origem) => {
      const nova = origemNaData(origem, data);
      if (nova !== origem) mudouOrigem = true;
      return nova;
    });
    if (!mudouOrigem) return t;
    mudou = true;
    return { ...t, origens };
  });
  const resultado = mudou ? lista : transportadoras;
  // Lotes de auditoria trazem uma data por CT-e: nao deixa o cache crescer sem limite.
  if (porData.size > 60) porData.clear();
  porData.set(data, resultado);
  return resultado;
}

/* ------------------------------------------------------------------ efetivacao e propagacao */

const arredondar = (v) => Math.round((v + Number.EPSILON) * 1e6) / 1e6;

function paraNumero(v) {
  if (typeof v === 'number') return v;
  const t = String(v ?? '').replace(/R\$|%|\s/g, '');
  if (!t) return NaN;
  return Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
}

function escalarCampos(objeto, campos, fator) {
  if (!objeto || typeof objeto !== 'object') return objeto;
  const saida = { ...objeto };
  campos.forEach((campo) => {
    if (!informado(saida[campo])) return;
    const n = paraNumero(saida[campo]);
    if (Number.isFinite(n)) saida[campo] = arredondar(n * fator);
  });
  return saida;
}

// Valores monetarios e percentuais sobre a NF. Cubagem, prazos, faixas de peso, taxa emergencial,
// reentrega e devolucao (percentuais sobre o frete) NAO mudam.
export const CAMPOS_EFETIVACAO = {
  cotacoes: ['rs_kg', 'excesso', 'percentual', 'valor_fixo', 'rsKg', 'percentualFrete', 'fretePercentual', 'valorFixo', 'taxaAplicada', 'freteMinimo', 'frete_minimo', 'valorMinimoFrete', 'minimo', 'valorExcedente', 'valor_excedente'],
  rotas: ['valor_minimo_frete', 'valorMinimoFrete'],
  generalidades: ['ad_valorem', 'ad_valorem_minimo', 'pedagio', 'gris', 'gris_minimo', 'tas', 'ctrc', 'frete_minimo'],
  taxas_especiais: ['tda', 'tdr', 'trt', 'suframa', 'outras', 'gris', 'gris_minimo', 'ad_val', 'ad_val_minimo', 'grisMinimo', 'adVal', 'adValMinimo'],
  taxasExtras: ['pct', 'valor', 'min', 'valorPorPeso', 'valor_por_peso', 'valorKg', 'valor_kg'],
};

export function escalarLinhaReforma(tabela, linha, fator) {
  const campos = CAMPOS_EFETIVACAO[tabela];
  const saida = escalarCampos(linha, campos, fator);
  if (saida.extra) saida.extra = escalarCampos(saida.extra, campos, fator);
  if (tabela === 'cotacoes' && saida.extra) {
    // Formato importado em que excesso_kg e o proprio R$/kg (faixa aberta, excedente zerado).
    const limite = paraNumero(saida.extra.excessoPeso ?? saida.extra.excesso_kg);
    const inicioFaixa = paraNumero(linha.peso_min) || 0;
    if (!(paraNumero(linha.excesso) > 0) && limite > 0 && limite < Math.floor(inicioFaixa)) {
      saida.extra = escalarCampos(saida.extra, ['excessoPeso', 'excesso_kg'], fator);
    }
  }
  if (tabela === 'taxas_especiais') {
    const escalarExtras = (lista) => (Array.isArray(lista)
      ? lista.map((te) => escalarCampos(te, CAMPOS_EFETIVACAO.taxasExtras, fator))
      : lista);
    if (saida.taxas_extras) saida.taxas_extras = escalarExtras(saida.taxas_extras);
    if (saida.extra?.taxasExtras) saida.extra = { ...saida.extra, taxasExtras: escalarExtras(saida.extra.taxasExtras) };
  }
  return saida;
}

// Separa as tabelas de uma transportadora para o "Aplicar a todas?".
export function planejarPropagacao(tabelas = [], contexto = contextoAtual) {
  const plano = { herdando: [], ajustadas: [], posReforma: [] };
  tabelas.forEach((tabela) => {
    const cfg = contexto?.porTabela?.[tabela.chave];
    if ((cfg?.tipoPrecificacao || tabela.tipoPrecificacao) === 'POS') plano.posReforma.push(tabela);
    else if (cfg && [cfg.aplicarReducao, cfg.pisCofins, cfg.desconto].some(informado)) plano.ajustadas.push(tabela);
    else plano.herdando.push(tabela);
  });
  return plano;
}
