import { linhasCbsIbs } from '../utils/reformaColunas.js';
import SeloReforma, { DataReferenciaReforma } from '../components/reforma/SeloReforma';
import { criarGerencialReajuste, acumularGerencialReajuste, consolidarGerenciaisReajuste } from '../utils/laudoGerencialReajuste';
import { LaudoGerencialReajuste } from '../components/laudos/LaudoGerencialReajuste';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { gerarHtmlLaudoProjecaoAderencia, gerarWorkbookTabelaSugerida, planejarAjustesParaAderencia } from '../utils/tabelaSugeridaAderencia';
import BaseCtesStatus from '../components/BaseCtesStatus';
import {
  montarDadosAjusteRotaFaixa,
  prepararAnaliseRotaFaixaParaNegociacao,
  chaveRotaFaixaLaudo,
  detalheCalculoCteTransportador,
  gerarHtmlAjusteRotaFaixa,
  gerarWorkbookAjusteRotaFaixa,
  MAX_ITENS_AMOSTRA_POR_ROTA,
} from '../utils/ajusteRotaFaixaLaudo';
import {
  analisarCoberturaTabela,
  analisarOrigemPorGrade,
  analisarTransportadoraPorGrade,
  buildDestinoIndex,
  buildLookupTables,
  diagnosticarAusenciaTransportadora,
  exportarLinhasCsv,
  getCidadeByIbge,
  getUfByIbge,
  simularPorTransportadora,
  simularSimples,
} from '../utils/calculoFrete';
import { carregarGradeFrete, salvarGradeFrete } from '../utils/gradeFreteConfig';
import { carregarGradeFreteCentralizada, salvarGradeFreteCentralizada, restaurarGradeFreteCentralizadaPadrao } from '../services/gradeFreteSupabaseService';
import { buscarBaseSimulacaoDb, buscarBaseSimulacaoPorRotasDb, carregarMunicipiosIbgeDb, carregarOpcoesSimuladorDb, carregarOrigensTransportadoraDb, resolverDestinoIbgeDb, listarCoberturaDestinoDb } from '../services/freteDatabaseService';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import { aguardarVezProcessamento, atualizarProcessamentoPesado, criarProcessamentoPesado, finalizarProcessamentoPesado, verificarTarefaPesadaAtiva } from '../services/processamentoFilaService';
import { iniciarProcessoTelemetria } from '../services/telemetriaService';
import { carregarVinculosTransportadoras, criarMapaVinculosTransportadoras, aplicarVinculoTransportadora } from '../services/vinculosTransportadorasService';
import {
  carregarSimulacaoRealizadoMensal,
  carregarSimulacoesRealizadoMensalPorIds,
  excluirSimulacaoRealizadoMensal,
  excluirSimulacoesRealizadoMensal,
  listarSimulacoesRealizadoMensal,
  salvarParcialSimulacaoRealizadoMensal,
  salvarSimulacaoRealizadoMensal,
} from '../services/simulacaoRealizadoMensalService';
import { normalizarCidadeIbge, compactarCidadeIbge, resolverIbgeComRegras } from '../utils/ibgeCidadeMatch';
import {
  buscarTabelasNegociacaoParaSimulacao,
  listarCapasNegociacaoParaSimulacao,
  carregarDetalhesNegociacaoParaSimulacao,
  criarTabelaNegociacao,
  importarTabelaOficialParaNegociacao,
  listarNegociacoesDaTransportadora,
  salvarResultadoSimulacaoNegociacao,
  carregarSimulacaoSalvaDaNegociacao,
} from '../services/tabelasNegociacaoService';
import {
  converterTabelasNegociacaoParaSimulador,
  nomesTabelasNegociacaoSimulador,
  labelTabelaNegociacaoSimulador,
  marcarDesambiguacaoNegociacoesSimulador,
} from '../utils/tabelasNegociacaoSimuladorAdapter';
import { LaudoNegociacaoTemplate } from '../components/laudos';
import amdLogo from '../assets/amd-log.png';
import { prepararLaudosNegociacao, salvarLaudosNegociacao } from '../services/laudosNegociacaoService';
import { CANAL_A_DEFINIR, normalizarCanalOperacional } from '../utils/canalTransportadora';
import { listarProdutosCatalogo } from '../services/produtosCatalogoService';
import { listarEstoquePorCodigos, listarEstoquePorCentroDoCodigo } from '../services/estoqueCatalogoService';
import { mapaCentroParaCidade } from '../services/centrosDistribuicaoService';
import {
  aplicarPoliticaBaseCte,
  carregarConfiguracaoBaseCte,
  filtrarCpComercialCte,
  particionarCtesPorPolitica,
  salvarConfiguracaoBaseCte,
  TOMADORES_CTE_PADRAO,
} from '../services/cteBasePolicy';
import {
  validarCubagemOperacional,
  criarTrackingAgregado,
  adicionarTrackingNoMapa,
  cubagemTrackingParaCalculo,
} from '../utils/trackingCubagem';
import { enriquecerRealizadoComTracking } from '../services/realizadoTrackingEnrichment';
import { gravarHandoffSaidaTransportadora, urlTelaSaidaTransportadora } from '../utils/saidaTransportadoraHandoff';
import { resolverPesoCteRealizado } from '../utils/pesoRealizadoSimulador';
import { cederThread, esperarLeve } from '../utils/cederThread';



function sleep(ms) {
  return esperarLeve(ms);
}

function isFetchNetworkError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('fetch failed') || msg.includes('timeout') || msg.includes('aborted');
}

const COLUNAS_REALIZADO_LOCAL_CTES_SIMULADOR = [
  'id',
  'chave_cte',
  'competencia',
  'data_emissao',
  'numero_cte',
  'transportadora',
  'tomador_servico',
  'cidade_origem',
  'uf_origem',
  'ibge_origem',
  'cidade_destino',
  'uf_destino',
  'ibge_destino',
  'peso',
  'peso_declarado',
  'peso_cubado',
  'cubagem',
  'valor_nf',
  'valor_cte',
  'qtd_volumes',
  'canal',
  'canal_original',
].join(',');

const MAX_CTES_DETALHES_REALIZADO = 3000;

function prioridadeDetalheRealizado(item = {}) {
  const status = String(item.statusSelecionada || '').toUpperCase();
  return (
    (item.cubagemOutlierTracking ? 1000000000 : 0) +
    (status === 'PERDERIA' ? 100000000 : 0) +
    Number(item.diferencaParaVencedor || 0) +
    Number(item.savingSelecionada || 0) +
    Number(item.savingVencedor || 0)
  );
}

function adicionarDetalheRealizadoAmostra(amostra = [], detalhe = {}) {
  if (amostra.length < MAX_CTES_DETALHES_REALIZADO) {
    amostra.push(detalhe);
    return;
  }

  const novaPrioridade = prioridadeDetalheRealizado(detalhe);
  let menorIndice = -1;
  let menorPrioridade = Infinity;
  for (let i = 0; i < amostra.length; i += 1) {
    const prioridade = prioridadeDetalheRealizado(amostra[i]);
    if (prioridade < menorPrioridade) {
      menorPrioridade = prioridade;
      menorIndice = i;
    }
  }

  if (menorIndice >= 0 && novaPrioridade > menorPrioridade) {
    amostra[menorIndice] = detalhe;
  }
}

const CANAIS_B2C_QUERY_REALIZADO = [
  'B2C',
  'b2c',
  'B2C ',
  'ECOMMERCE',
  'E-COMMERCE',
  'E COMMERCE',
  'MARKETPLACE',
  'MARKET PLACE',
  'MERCADO LIVRE',
  'SHOPEE',
  'MAGAZINE LUIZA',
  'AMAZON',
  'VIA VAREJO',
  'B2W',
];

async function executarQueryRealizadoComRetry(montarQuery, contexto = 'consulta realizado_local_ctes', tentativas = 3) {
  let ultimoErro = null;

  for (let tentativa = 1; tentativa <= tentativas; tentativa += 1) {
    try {
      return await montarQuery();
    } catch (error) {
      ultimoErro = error;
      if (!isFetchNetworkError(error) || tentativa >= tentativas) break;
      await sleep(600 * tentativa);
    }
  }

  const detalhe = ultimoErro?.message || String(ultimoErro || 'erro desconhecido');
  throw new Error(`${contexto}: ${detalhe}`);
}

function normalizarCanalSim(r) {
  return normalizarCanalOperacional(r.canal || r.canal_original || r.canal_vendas || r.canais, { permitirInferencia: false }) || CANAL_A_DEFINIR;
}

function pickRealizadoField(row = {}, keys = []) {
  for (const key of keys) {
    const value = row?.[key];
    if (value !== undefined && value !== null && String(value).trim() !== '') return value;
  }
  return '';
}

function onlyDigitsRealizado(value = '') {
  return String(value || '').replace(/\D/g, '');
}

function canalFiltroRealizadoSim(canal = '') {
  return normalizarCanalOperacional(canal, { permitirInferencia: false }) || '';
}

// Uma origem do CADASTRO atende o canal alvo? "AMBOS" (ou "ATACADO+B2C",
// "ATACADO E B2C") atende qualquer canal — mesma regra dos motores de cálculo.
// Combobox de seleção única com busca — substitui o <datalist> nativo (que
// renderiza uma lista enorme e ruim de filtrar).
function ComboBuscavel({ value, onChange, opcoes = [], placeholder, onSelecionar }) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const ref = useRef(null);

  useEffect(() => {
    const fora = (e) => { if (ref.current && !ref.current.contains(e.target)) setAberto(false); };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, []);

  const termo = busca.trim().toLowerCase();
  const filtradas = termo ? opcoes.filter((o) => String(o).toLowerCase().includes(termo)) : opcoes;

  const escolher = (o) => {
    onChange(o);
    onSelecionar?.(o);
    setAberto(false);
    setBusca('');
  };

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <input
        value={aberto ? busca : value}
        onChange={(e) => { setBusca(e.target.value); onChange(e.target.value); if (!aberto) setAberto(true); }}
        onFocus={() => { setBusca(''); setAberto(true); }}
        placeholder={placeholder}
        title={!aberto ? value : ''}
        autoComplete="off"
        style={{ width: '100%', boxSizing: 'border-box', textOverflow: 'ellipsis' }}
      />
      {aberto ? (
        <div style={{ position: 'absolute', zIndex: 40, top: '100%', left: 0, right: 0, marginTop: 4, maxHeight: 260, overflowY: 'auto', background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.12)' }}>
          {filtradas.slice(0, 300).map((o) => (
            <div
              key={o}
              onMouseDown={() => escolher(o)}
              style={{ padding: '7px 10px', fontSize: 13, cursor: 'pointer', borderBottom: '1px solid #f1f5f9', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', background: o === value ? '#eff6ff' : '#fff', fontWeight: o === value ? 700 : 500 }}
              onMouseEnter={(e) => { e.currentTarget.style.background = '#f1f5f9'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = o === value ? '#eff6ff' : '#fff'; }}
            >
              {o}
            </div>
          ))}
          {!filtradas.length ? <div style={{ padding: '8px 10px', fontSize: 12, color: '#94a3b8' }}>Nada encontrado.</div> : null}
          {filtradas.length > 300 ? <div style={{ padding: '6px 10px', fontSize: 11, color: '#94a3b8' }}>Mostrando 300. Refine a busca.</div> : null}
        </div>
      ) : null}
    </div>
  );
}

function canalOrigemAtende(origemCanal, canalAlvo) {
  if (!canalAlvo) return true;
  const c = String(origemCanal || '').toUpperCase();
  const alvo = String(canalAlvo).toUpperCase();
  if (!c) return false;
  if (c === alvo) return true;
  if (c.includes('AMBOS') || c.includes('TODOS')) return true;
  // combinações ("ATACADO+B2C", "ATACADO E B2C") atendem cada um dos canais
  return c.includes(alvo);
}

function limparCidadeConsultaRealizadoDb(value = '') {
  return String(value || '')
    .split('/')
    .shift()
    .replace(/[(),%*_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function removerAcentosConsultaRealizadoDb(value = '') {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function prefixoCidadePrincipalConsultaRealizadoDb(value = '') {
  const cidade = limparCidadeConsultaRealizadoDb(value);
  if (!cidade) return '';
  const base = removerAcentosConsultaRealizadoDb(cidade) || cidade;
  return (base.length > 5 ? base.slice(0, 5) : base).trim();
}

function aplicarFiltrosRealizadoQuery(query, filtros) {
  if (filtros.transportadora) query = query.ilike('transportadora', `%${filtros.transportadora}%`);
  const origensDb = normalizarOrigensFiltroRealizadoSim(
    filtros.origem ? [filtros.origem] : filtros.origens
  );
  // Malhas com mais de uma origem (comum em transportadora oficial, ex.: Campinas +
  // Itupeva) precisam de um OR entre os prefixos — usar só origensDb[0] descartava
  // silenciosamente todas as origens além da primeira antes do filtro no cliente.
  const origensPrefixos = [...new Set(
    origensDb.map((origem) => prefixoCidadePrincipalConsultaRealizadoDb(origem)).filter(Boolean)
  )];
  // Só um prefixo por consulta. Um .or() de vários ilike em cidade_origem foi
  // medido em ~30s por página de 500 contra ~1,6s do ilike simples — era o que
  // fazia a busca de CT-es de uma malha com 2 origens (ex.: LUZON = Campinas +
  // Itupeva) parecer travada. Quem chama quebra a busca por origem e junta.
  if (origensPrefixos.length === 1) {
    query = query.ilike('cidade_origem', `${origensPrefixos[0]}%`);
  }
  const destinoPrefixo = prefixoCidadePrincipalConsultaRealizadoDb(filtros.destino || '');
  if (destinoPrefixo) query = query.ilike('cidade_destino', `${destinoPrefixo}%`);
  // O banco faz o recorte grosso; o cliente mantém a validação final normalizada.
  if (filtros.ufOrigem) query = query.eq('uf_origem', filtros.ufOrigem);
  if (filtros.canal) {
    const canalNorm = canalFiltroRealizadoSim(filtros.canal) || String(filtros.canal || '').toUpperCase();
    if (canalNorm === 'ATACADO' || canalNorm === 'B2B') query = query.in('canal', ['ATACADO', 'B2B', 'Atacado', 'b2b']);
    else if (canalNorm === 'B2C') query = query.in('canal', CANAIS_B2C_QUERY_REALIZADO);
    else query = query.eq('canal', filtros.canal);
  }
  if (Array.isArray(filtros.ufDestino)) {
    if (filtros.ufDestino.length) query = query.in('uf_destino', filtros.ufDestino);
  } else if (filtros.ufDestino) {
    query = query.eq('uf_destino', filtros.ufDestino);
  }
  if (filtros.somenteDadosCompletos) {
    query = query.gt('qtd_volumes', 0).gt('cubagem', 0);
    query = query.not('ibge_origem', 'is', null).neq('ibge_origem', '');
    query = query.not('ibge_destino', 'is', null).neq('ibge_destino', '');
  }
  if (filtros.inicio) query = query.gte('data_emissao', filtros.inicio);
  if (filtros.fim) {
    const fimIso = dataIsoValidaRealizado(filtros.fim);
    query = fimIso
      ? query.lt('data_emissao', adicionarDiasIsoRealizado(fimIso, 1))
      : query.lte('data_emissao', filtros.fim);
  }
  return query;
}

function dataIsoValidaRealizado(value = '') {
  const texto = String(value || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return '';

  // Datas de calendário inválidas (ex.: 2026-06-31, junho só tem 30 dias) passam
  // no formato mas quebram a query no Postgres ("date/time field value out of
  // range"), derrubando aquela janela de busca silenciosamente. Em vez de deixar
  // o erro acontecer, ajusta pro último dia real do mês (a intenção do usuário
  // ao digitar "31" é claramente "fim do mês").
  const [anoTxt, mesTxt, diaTxt] = texto.split('-');
  const ano = Number(anoTxt);
  const mes = Number(mesTxt);
  const dia = Number(diaTxt);
  if (mes < 1 || mes > 12) return '';
  const ultimoDiaDoMes = new Date(ano, mes, 0).getDate();
  const diaAjustado = Math.min(Math.max(dia, 1), ultimoDiaDoMes);
  return diaAjustado === dia ? texto : `${anoTxt}-${mesTxt}-${String(diaAjustado).padStart(2, '0')}`;
}

function adicionarDiasIsoRealizado(iso, dias) {
  const data = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(data.getTime())) return '';
  data.setDate(data.getDate() + dias);
  return data.toISOString().slice(0, 10);
}

function montarJanelasDataRealizado(inicio, fim) {
  const inicioIso = dataIsoValidaRealizado(inicio);
  const fimIso = dataIsoValidaRealizado(fim);
  if (!inicioIso || !fimIso || inicioIso > fimIso) return [];

  const janelas = [];
  for (let cursor = fimIso; cursor && cursor >= inicioIso; cursor = adicionarDiasIsoRealizado(cursor, -1)) {
    janelas.push({ inicio: cursor, fim: cursor });
    if (cursor === inicioIso) break;
  }
  return janelas;
}

const DIAS_POR_PARCELA_SIMULACAO = 5;
const CHAVE_STORAGE_PARCELAS_SIMULACAO = 'cf2:simRealizadoParcelas:v1';
const LIMITE_AUTO_BLOCOS_SIMULACAO = 5000;
const LINHAS_POR_BLOCO_SIMULACAO = 1200;

// Janelas de N dias (ascendente) para o modo "dividir simulação". Quando o
// período não vem dos filtros, deriva do min/max de dataEmissao das linhas.
function montarJanelasParcelasRealizado(rows = [], inicio = '', fim = '', diasPorJanela = DIAS_POR_PARCELA_SIMULACAO) {
  let inicioIso = dataIsoValidaRealizado(inicio);
  let fimIso = dataIsoValidaRealizado(fim);

  if (!inicioIso || !fimIso) {
    for (const row of rows) {
      const dataIso = dataIsoValidaRealizado(row?.dataEmissao);
      if (!dataIso) continue;
      if (!inicioIso || dataIso < inicioIso) inicioIso = dataIso;
      if (!fimIso || dataIso > fimIso) fimIso = dataIso;
    }
  }
  if (!inicioIso || !fimIso || inicioIso > fimIso) return [];

  const janelas = [];
  let cursor = inicioIso;
  while (cursor && cursor <= fimIso) {
    const fimJanela = adicionarDiasIsoRealizado(cursor, diasPorJanela - 1);
    janelas.push({ inicio: cursor, fim: fimJanela > fimIso ? fimIso : fimJanela });
    cursor = adicionarDiasIsoRealizado(cursor, diasPorJanela);
  }
  return janelas;
}

function filtrarRowsPorJanelaRealizado(rows = [], janela = {}) {
  return (rows || []).filter((row) => {
    const dataIso = dataIsoValidaRealizado(row?.dataEmissao);
    // Linhas sem data válida entram na primeira janela para não serem perdidas.
    if (!dataIso) return Boolean(janela.primeira);
    return dataIso >= janela.inicio && dataIso <= janela.fim;
  });
}

function montarBlocosQuantidadeRealizado(rows = [], tamanho = LINHAS_POR_BLOCO_SIMULACAO) {
  const blocos = [];
  const lista = rows || [];
  for (let inicio = 0; inicio < lista.length; inicio += tamanho) {
    blocos.push({
      indice: blocos.length,
      inicio,
      fim: Math.min(inicio + tamanho, lista.length),
      rows: lista.slice(inicio, inicio + tamanho),
    });
  }
  return blocos;
}

function salvarCheckpointParcelasSimulacao(dados) {
  try {
    window.localStorage.setItem(CHAVE_STORAGE_PARCELAS_SIMULACAO, JSON.stringify(dados));
    return true;
  } catch (e) {
    // Cota excedida ou storage indisponível: segue sem checkpoint (só perde a retomada pós-crash).
    return false;
  }
}

function carregarCheckpointParcelasSimulacao(chaveContexto) {
  try {
    const bruto = window.localStorage.getItem(CHAVE_STORAGE_PARCELAS_SIMULACAO);
    if (!bruto) return null;
    const dados = JSON.parse(bruto);
    if (!dados || dados.chaveContexto !== chaveContexto) return null;
    return dados;
  } catch (e) {
    return null;
  }
}

function limparCheckpointParcelasSimulacao() {
  try { window.localStorage.removeItem(CHAVE_STORAGE_PARCELAS_SIMULACAO); } catch (e) { /* noop */ }
}

async function buscarRealizadoLocalCtes(filtros = {}, onProgresso = null) {
  if (!isSupabaseConfigured()) return [];
  const supabase = getSupabaseClient();
  const totalMax = Math.min(Number(filtros.limit) || 100000, 200000);
  const PAGE_SIZE = 500; // menor para evitar Failed to fetch em bases grandes
  let allRows = [];

  const janelasData = montarJanelasDataRealizado(filtros.inicio, filtros.fim);
  const janelas = janelasData.length ? janelasData : [{ inicio: filtros.inicio || '', fim: filtros.fim || '' }];

  // Uma consulta por origem em vez de um .or() com vários ilike: o OR custava
  // ~30s por página de 500 e a busca nunca terminava em malha com 2+ origens.
  const origensBusca = normalizarOrigensFiltroRealizadoSim(
    filtros.origem ? [filtros.origem] : filtros.origens
  );
  const recortesOrigem = origensBusca.length > 1
    ? origensBusca.map((origem) => ({ origem, origens: [] }))
    : [{ origem: filtros.origem || origensBusca[0] || '', origens: [] }];

  // Um mês é quebrado em dias para as consultas usarem o índice de data e não
  // estourarem timeout. Executar os 31 dias em série, porém, fazia um filtro
  // como Itajaí/julho/B2C levar quase um minuto. Quatro janelas simultâneas
  // reduzem a espera sem disparar uma rajada grande contra o Supabase.
  const CONCORRENCIA_JANELAS = 1;
  const buscarJanela = async (recorte, janela) => {
    const linhasJanela = [];
    let from = 0;

    while (linhasJanela.length < totalMax) {
      const to = Math.min(from + PAGE_SIZE - 1, totalMax - 1);
      const filtrosJanela = { ...filtros, ...recorte, inicio: janela.inicio, fim: janela.fim };
      let query = supabase
        .from('realizado_local_ctes')
        .select(COLUNAS_REALIZADO_LOCAL_CTES_SIMULADOR)
        .range(from, to);
      query = aplicarFiltrosRealizadoQuery(query, filtrosJanela);
      if (filtros.signal) query = query.abortSignal(filtros.signal);

      const paginaInicio = from + 1;
      const paginaFim = to + 1;
      const contextoJanela = janela.inicio && janela.fim
        ? `${janela.inicio}${janela.inicio !== janela.fim ? ` a ${janela.fim}` : ''}`
        : 'periodo completo';
      const resposta = await executarQueryRealizadoComRetry(
        async () => query,
        `Erro ao buscar realizado_local_ctes (${contextoJanela}, ${paginaInicio}-${paginaFim})`,
      );
      const { data, error } = resposta || {};
      if (error) throw new Error('Erro ao buscar realizado_local_ctes: ' + error.message);
      if (!data?.length) break;

      linhasJanela.push(...data);
      if (data.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }

    return linhasJanela;
  };

  for (const recorte of recortesOrigem) {
    for (let inicioLote = 0; inicioLote < janelas.length && allRows.length < totalMax; inicioLote += CONCORRENCIA_JANELAS) {
      const loteJanelas = janelas.slice(inicioLote, inicioLote + CONCORRENCIA_JANELAS);
      const resultadosLote = await Promise.all(loteJanelas.map((janela) => buscarJanela(recorte, janela)));
      allRows.push(...resultadosLote.flat());
      if (allRows.length > totalMax) allRows = allRows.slice(0, totalMax);
      if (onProgresso) onProgresso(allRows.length);
    }
  }

  const rows = allRows.slice(0, totalMax);
  const linhasMapeadas = rows.map(r => ({
    transportadora: pickRealizadoField(r, ['transportadora', 'nome_transportadora', 'transportador']) || '',
    tomador: pickRealizadoField(r, ['tomador_servico', 'tomadorServico', 'tomador', 'nome_tomador', 'razao_social_tomador']) || '',
    valorCte: Number(pickRealizadoField(r, ['valor_cte', 'valorCte', 'frete_realizado', 'freteRealizado', 'valor_frete'])) || 0,
    valorNF: Number(pickRealizadoField(r, ['valor_nf', 'valorNF', 'nf_venda', 'valor_nota', 'valor_mercadoria'])) || 0,
    cidadeDestino: pickRealizadoField(r, ['cidade_destino', 'cidadeDestino', 'destino', 'municipio_destino']) || '',
    ufDestino: String(pickRealizadoField(r, ['uf_destino', 'ufDestino', 'estado_destino']) || '').toUpperCase(),
    cidadeOrigem: pickRealizadoField(r, ['cidade_origem', 'cidadeOrigem', 'origem', 'municipio_origem']) || '',
    ufOrigem: String(pickRealizadoField(r, ['uf_origem', 'ufOrigem', 'estado_origem']) || '').toUpperCase(),
    canal: normalizarCanalSim(r),
    numeroCte: pickRealizadoField(r, ['numero_cte', 'numeroCte', 'cte', 'n_cte']) || '',
    chaveCte: pickRealizadoField(r, ['chave_cte', 'chaveCte', 'chave']) || '',
    chaveNfe: pickRealizadoField(r, ['chave_nfe', 'chaveNfe', 'chave_nf', 'chaveNf', 'chave_nota', 'chaveNota']) || '',
    notaFiscal: pickRealizadoField(r, ['nota_fiscal', 'notaFiscal', 'nf', 'numero_nf', 'numeroNf', 'nfe_numero']) || '',
    // Mantém os dois conceitos separados. `peso` é o peso do CT-e escolhido
    // pela opção da tela; `peso_declarado` pode ser o bruto da NF e só serve
    // como fallback quando o CT-e não trouxe peso.
    peso: numeroRealizado(pickRealizadoField(r, ['peso'])) || 0,
    pesoDeclarado: numeroRealizado(pickRealizadoField(r, ['peso_declarado', 'pesoDeclarado', 'peso_real', 'pesoReal'])) || 0,
    qtdVolumes: numeroRealizado(pickRealizadoField(r, ['qtd_volumes', 'qtdVolumes', 'volume', 'volumes', 'quantidade_volumes', 'total_unidades', 'totalUnidades'])) || 0,
    totalUnidades: numeroRealizado(pickRealizadoField(r, ['total_unidades', 'totalUnidades', 'Total de unidades', 'TOTAL DE UNIDADES'])) || 0,
    quantidadeItens: numeroRealizado(pickRealizadoField(r, ['quantidade_itens', 'quantidadeItens', 'qtd_itens', 'qtdItens', 'Quantidade de itens', 'QUANTIDADE DE ITENS'])) || 0,
    cubagemUnitaria: numeroRealizado(pickRealizadoField(r, ['cubagem_unitaria', 'cubagemUnitaria', 'cubagem'])) || 0,
    cubagemTotal: numeroRealizado(pickRealizadoField(r, ['cubagem_total', 'cubagemTotal'])) || 0,
    pesoCubado: numeroRealizado(pickRealizadoField(r, ['peso_cubado', 'pesoCubado'])) || 0,
    raw: r.raw || null,
    ibgeOrigem: onlyDigitsRealizado(pickRealizadoField(r, ['ibge_origem', 'ibgeOrigem', 'codigo_ibge_origem', 'codigoMunicipioOrigem', 'cod_mun_origem'])).slice(0, 7),
    ibgeDestino: onlyDigitsRealizado(pickRealizadoField(r, ['ibge_destino', 'ibgeDestino', 'codigo_ibge_destino', 'codigoMunicipioDestino', 'cod_mun_destino'])).slice(0, 7),
    competencia: pickRealizadoField(r, ['competencia', 'mes_competencia']) || '',
    dataEmissao: pickRealizadoField(r, ['data_emissao', 'dataEmissao', 'emissao']) || '',
    tipo_veiculo: pickRealizadoField(r, ['tipo_veiculo', 'tipoVeiculo', 'veiculo', 'tipo']) || '',
  }));

  // Filtro de cidade (origem/destino) aplicado no cliente com normalização,
  // resolvendo o problema de acento/maiúsculas/espaços (ITAJAI = Itajaí = itajai).
  const origensNorm = montarOrigensNormRealizadoSim(filtros);
  const destinoNorm = normalizarChaveSimulador(filtros.destino || '');

  return linhasMapeadas.filter((row) => {
    if (origensNorm.size && !cidadeBateNormalizadaSim(row.cidadeOrigem, origensNorm)) return false;
    if (destinoNorm && !cidadeBateNormalizadaSim(row.cidadeDestino, new Set([destinoNorm]))) return false;
    return true;
  });
}


function criarChaveUnicaRealizadoSim(row = {}) {
  const chaveCte = normalizarChaveLongaTracking(row.chaveCte || row.chave_cte || row.chave || '');
  if (chaveCte) return `cte:${chaveCte}`;
  const numeroCte = apenasDigitosTracking(row.numeroCte || row.numero_cte || row.cte || '');
  const notaFiscal = apenasDigitosTracking(row.notaFiscal || row.nota_fiscal || row.nf || '');
  const data = String(row.dataEmissao || row.data_emissao || '').slice(0, 10);
  const origem = normalizarChaveSimulador(row.cidadeOrigem || row.cidade_origem || '');
  const destino = normalizarChaveSimulador(row.cidadeDestino || row.cidade_destino || '');
  if (numeroCte || notaFiscal) return `doc:${numeroCte}|${notaFiscal}|${data}|${origem}|${destino}`;
  return `row:${data}|${origem}|${destino}|${Number(row.valorCte || row.valor_cte || 0)}|${Number(row.valorNF || row.valor_nf || 0)}`;
}

function criarChavePedidoRealizadoSim(row = {}) {
  const pedido = normalizarChaveLongaTracking(row.pedido || row.pedidoErp || row.pedido_erp || '');
  if (pedido) return `pedido:${pedido}`;
  const chaveNfe = normalizarChaveLongaTracking(row.chaveNfe || row.chave_nfe || row.chave_nf || '');
  if (chaveNfe) return `nfe:${chaveNfe}`;
  const notaFiscal = apenasDigitosTracking(row.notaFiscal || row.nota_fiscal || row.nf || '');
  if (notaFiscal) return `nf:${notaFiscal}`;
  return criarChaveUnicaRealizadoSim(row);
}

function normalizarOrigensFiltroRealizadoSim(origens = []) {
  const lista = Array.isArray(origens)
    ? origens
    : String(origens || '').split(',');

  const vistos = new Set();
  const saida = [];
  lista.forEach((origem) => {
    const texto = String(origem || '').trim();
    const chave = normalizarChaveSimulador(texto);
    if (!texto || !chave || vistos.has(chave)) return;
    vistos.add(chave);
    saida.push(texto);
  });
  return expandirOrigensTextoOperacionaisSimulador(saida);
}

// Monta o conjunto de chaves normalizadas de origem a partir de filtros.origem
// e/ou filtros.origens (aceita string única ou lista).
function montarOrigensNormRealizadoSim(filtros = {}) {
  const lista = [];
  if (filtros.origem) lista.push(filtros.origem);
  if (Array.isArray(filtros.origens)) lista.push(...filtros.origens);
  else if (typeof filtros.origens === 'string' && filtros.origens) lista.push(...filtros.origens.split(','));

  const set = new Set();
  lista.forEach((origem) => {
    const chave = normalizarChaveSimulador(origem);
    if (chave) set.add(chave);
  });
  return expandirOrigensOperacionaisSimulador(set);
}

// Compara uma cidade (origem/destino) contra um conjunto de chaves normalizadas.
// Tolera acento, maiúsculas/minúsculas, espaços extras e prefixos
// (ex.: "ITAJAI" casa com "ITAJAI SC" e vice-versa).
function cidadeBateNormalizadaSim(cidade, chavesNorm) {
  if (!chavesNorm || !chavesNorm.size) return true;
  const chave = normalizarChaveSimulador(cidade);
  if (!chave) return false;
  for (const alvo of chavesNorm) {
    if (!alvo) continue;
    if (chave === alvo || chave.startsWith(`${alvo} `) || alvo.startsWith(`${chave} `)) return true;
  }
  return false;
}

function filtrarRowsPorOrigensRealizado(rows = [], origens = []) {
  const chaves = expandirOrigensOperacionaisSimulador(new Set((origens || []).map((origem) => normalizarChaveSimulador(origem)).filter(Boolean)));
  if (!chaves.size) return rows || [];
  return (rows || []).filter((row) => cidadeBateNormalizadaSim(row.cidadeOrigem || row.origem || '', chaves));
}

async function buscarRealizadoLocalCtesExpandido(filtros = {}, onProgresso = null) {
  // A query faz um recorte inicial no banco e o cliente aplica a checagem
  // normalizada final. Assim mantemos desempenho sem depender de unaccent no DB.
  const origens = normalizarOrigensFiltroRealizadoSim(filtros.origens);
  const origemUnica = String(filtros.origem || '').trim();
  const origensDaOrigemUnica = origemUnica ? expandirOrigensTextoOperacionaisSimulador([origemUnica]) : [];
  const origemExpandida = origensDaOrigemUnica.length > 1;

  return buscarRealizadoLocalCtes({
    ...filtros,
    origem: origemExpandida ? '' : origemUnica,
    origens: origemUnica ? (origemExpandida ? origensDaOrigemUnica : []) : origens,
  }, onProgresso);
}

function filtrarBasePorTransportadoraSimulador(base = [], nomeTransportadora = '') {
  const nome = String(nomeTransportadora || '').trim();
  const lista = Array.isArray(base) ? base : [];
  if (!nome) return lista;

  return lista.filter((item) => (
    normalizarTransportadoraSimulador(item?.nome) === normalizarTransportadoraSimulador(nome) ||
    transportadoraCompativelSimulador(item?.nome, nome) ||
    nomesCompativeisTransportadoraOficialSimulador(item?.nome, nome)
  ));
}

function extrairOrigensBaseSimulador(bases = [], canal = '') {
  const vistos = new Set();
  const saida = [];
  (bases || []).flat().filter(Boolean).forEach((base) => {
    (base.origens || [])
      .filter((origem) => canalOrigemAtende(origem.canal, canal))
      .forEach((origem) => {
        const cidade = String(origem.cidade || '').trim();
        const chave = normalizarChaveSimulador(cidade);
        if (!cidade || !chave || vistos.has(chave)) return;
        vistos.add(chave);
        saida.push(cidade);
      });
  });
  return saida.sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function extrairUfsDestinoBaseSimulador(bases = [], canal = '', origemFiltro = '') {
  const ufs = new Set();
  const origemNorm = normalizarChaveSimulador(origemFiltro);
  let encontrouOrigem = false;

  (bases || []).flat().filter(Boolean).forEach((base) => {
    (base.origens || [])
      .filter((origem) => canalOrigemAtende(origem.canal, canal))
      .filter((origem) => {
        if (!origemNorm) return true;
        const ok = normalizarChaveSimulador(origem.cidade) === origemNorm;
        if (ok) encontrouOrigem = true;
        return ok;
      })
      .forEach((origem) => {
        if (!origemNorm) encontrouOrigem = true;
        (origem.rotas || []).forEach((rota) => {
          const uf = String(rota.ufDestino || getUfByIbge(rota.ibgeDestino) || '').trim().toUpperCase();
          if (uf) ufs.add(uf);
        });
      });
  });

  if (origemNorm && !encontrouOrigem) return [];
  return [...ufs].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function extrairIbgesDestinoBaseSimulador(bases = [], canal = '', origemFiltro = '', limite = 800) {
  const ibges = new Set();
  const origemNorm = normalizarChaveSimulador(origemFiltro);
  let encontrouOrigem = false;

  (bases || []).flat().filter(Boolean).forEach((base) => {
    (base.origens || [])
      .filter((origem) => canalOrigemAtende(origem.canal, canal))
      .filter((origem) => {
        if (!origemNorm) return true;
        const ok = normalizarChaveSimulador(origem.cidade) === origemNorm;
        if (ok) encontrouOrigem = true;
        return ok;
      })
      .forEach((origem) => {
        if (!origemNorm) encontrouOrigem = true;
        (origem.rotas || []).forEach((rota) => {
          const ibge = String(rota.ibgeDestino || '').replace(/\D/g, '').slice(0, 7);
          if (ibge) ibges.add(ibge);
        });
      });
  });

  if (origemNorm && !encontrouOrigem) return [];
  return [...ibges].slice(0, limite);
}

const GRADE_STORAGE_KEY = 'amd-grade-peso-v2';
const GRADE_PADRAO = {
  B2C: [
    { peso: 1, valorNF: 150, cubagem: 0 },
    { peso: 5, valorNF: 250, cubagem: 0 },
    { peso: 10, valorNF: 400, cubagem: 0 },
    { peso: 20, valorNF: 800, cubagem: 0 },
    { peso: 50, valorNF: 1800, cubagem: 0 },
    { peso: 100, valorNF: 3000, cubagem: 0 },
    { peso: 150, valorNF: 4500, cubagem: 0 },
  ],
  ATACADO: [
    { peso: 50, valorNF: 2000, cubagem: 0 },
    { peso: 100, valorNF: 3000, cubagem: 0 },
    { peso: 150, valorNF: 5000, cubagem: 0 },
    { peso: 250, valorNF: 8000, cubagem: 0 },
    { peso: 500, valorNF: 12000, cubagem: 0 },
  ],
};

// Expande "AMBOS"/"TODOS" e combos ("ATACADO+B2C", "ATACADO E B2C") nos canais
// concretos, para a transportadora aparecer tanto em ATACADO quanto em B2C.
function expandirCanaisCadastro(canais = []) {
  const out = new Set();
  for (const c of canais) {
    const up = String(c || '').toUpperCase().trim();
    if (!up) continue;
    if (up.includes('AMBOS') || up.includes('TODOS')) { out.add('ATACADO'); out.add('B2C'); continue; }
    if (up.includes('+') || /\sE\s/.test(up)) {
      up.split(/\+|\sE\s/).map((s) => s.trim()).filter(Boolean).forEach((s) => out.add(s));
      continue;
    }
    out.add(up);
  }
  return [...out];
}

function canaisDaTransportadora(nome, opcoesOnline, transportadoras) {
  const online = opcoesOnline.canaisPorTransportadora?.[nome];
  if (online?.length) return expandirCanaisCadastro(online);

  const local = transportadoras.find((item) => item.nome === nome);
  return [...new Set(expandirCanaisCadastro((local?.origens || []).map((origem) => origem.canal).filter(Boolean)))].sort();
}

function filtrarTransportadorasPorCanal(nomes = [], canal, opcoesOnline, transportadoras) {
  if (!canal) return nomes;
  return (nomes || []).filter((nome) => canaisDaTransportadora(nome, opcoesOnline, transportadoras).includes(canal));
}

function normalizeBuscaIbge(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function limparCidadeDigitada(texto) {
  return String(texto || '').replace(/\s*·\s*\d+$/i, '').replace(/\s*\/\s*[A-Z]{2}$/i, '').trim();
}

function montarLabelMunicipio(item) {
  if (!item) return '';
  return `${item.cidade || 'IBGE'}${item.uf ? `/${item.uf}` : ''} · ${item.ibge}`;
}

const UF_OPTIONS = ['', 'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];

function formatMoney(value) {
  return Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
function formatPercent(value) {
  return `${Number(value || 0).toFixed(2)}%`;
}
function downloadCsv(nomeArquivo, csv) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.setAttribute('download', nomeArquivo);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(link.href);
}
function formatNumberBR(value, digits = 0) {
  return Number(value || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}
function nomeArquivoSeguro(value, fallback = 'arquivo') {
  return String(value || fallback).toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || fallback;
}
function periodoLaudoRealizado(resultado = {}) {
  const inicio = resultado.filtros?.inicio || '';
  const fim = resultado.filtros?.fim || '';
  if (inicio || fim) return `${inicio || 'início'} a ${fim || 'fim'}`;
  return 'período selecionado';
}
function simOuNaoTexto(value) {
  return Number(value || 0) > 0;
}


function gerarLaudosEmailRealizado(resultado = {}) {
  if (!resultado?.ctesAnalisados) return null;
  const transportadora = resultado.filtros?.transportadora || 'transportadora selecionada';
  const periodo = periodoLaudoRealizado(resultado);
  const dataGeracao = new Date().toLocaleDateString('pt-BR');
  const rotasGanhas = (resultado.rotasGanhasDestaque || [])
    .filter((item) => Number(item.qtdGanhasSelecionada || 0) > 0)
    .slice(0, 8);
  const rotasPerdidas = (resultado.rotasPerdidasDestaque || resultado.rotas || [])
    .filter((item) => Number(item.diferencaParaVencedor || 0) > 0 || Number(item.qtdPerdidasSelecionada || 0) > 0)
    .sort((a, b) => Number(b.diferencaParaVencedor || 0) - Number(a.diferencaParaVencedor || 0) || Number(b.qtdPerdidasSelecionada || 0) - Number(a.qtdPerdidasSelecionada || 0))
    .slice(0, 8);
  const estados = (resultado.resumoPorEstado || resultado.estadosGanhadoresDestaque || []).slice(0, 8);
  const perdasTransportadoras = (resultado.transportadorasPerdaDestaque || resultado.impactoTransportadoras || [])
    .filter((item) => Number(item.freteCedidoSelecionada || 0) > 0)
    .slice(0, 8);
  const cubagemOutliers = Number(resultado.filtros?.trackingCubagemOutliers || 0);
  const ehReajuste = resultado.tipoNegociacao === 'REAJUSTE_TABELA_EXISTENTE'
    || resultado.modoNegociacao === 'REAJUSTE'
    || resultado.filtros?.tipoNegociacao === 'REAJUSTE_TABELA_EXISTENTE';
  const impactoProprio = resultado.analiseReajuste?.impactoProprio || {};
  const valorAtualReajuste = Number(impactoProprio.valorAtual || resultado.freteRealizadoRetidoSelecionada || 0);
  const valorNovoReajuste = Number(impactoProprio.valorNovo || resultado.freteSelecionadaRetida || 0);
  const impactoValorReajuste = Number(impactoProprio.impactoValor || (valorNovoReajuste - valorAtualReajuste));
  const impactoPercentualReajuste = Number(impactoProprio.impactoPercentual || (valorAtualReajuste ? (impactoValorReajuste / valorAtualReajuste) * 100 : 0));
  const impactoMensalReajuste = Number(impactoProprio.impactoMensal || (resultado.meses ? impactoValorReajuste / resultado.meses : impactoValorReajuste));
  const impactoAnualReajuste = Number(impactoProprio.impactoAnual || impactoMensalReajuste * 12);
  const coberturaMensal = Number(resultado.faturamentoSelecionadaMes || 0);
  const faturamentoProjetadoNegociacaoPeriodo = Number(
    ehReajuste
      ? (resultado.faturamentoProjetadoNegociacao || resultado.freteSelecionadaGanhadora || 0)
      : (resultado.freteSelecionadaGanhadora || resultado.faturamentoProjetadoNegociacao || 0)
  );
  const faturamentoProjetadoNegociacaoMensal = Number(
    ehReajuste
      ? (resultado.faturamentoProjetadoNegociacaoMes || resultado.faturamentoSelecionadaGanhadoraMes || 0)
      : (resultado.faturamentoSelecionadaGanhadoraMes || resultado.faturamentoProjetadoNegociacaoMes || 0)
  );
  const faturamentoPerdidoPeriodo = Math.max(Number(resultado.freteSelecionada || 0) - faturamentoProjetadoNegociacaoPeriodo, 0);
  const faturamentoPerdidoMensal = Math.max(coberturaMensal - faturamentoProjetadoNegociacaoMensal, 0);
  const savingNegociacaoMensal = Number(resultado.savingProjetadoNegociacaoMes || resultado.savingSelecionadaVsRealMes || 0);
  const savingNegociacaoAnual = Number(resultado.savingProjetadoNegociacaoAno || resultado.savingSelecionadaVsRealAno || 0);

  const linhasRotas = (lista, externo = false) => lista.map((item, index) => {
    const partes = [
      `${index + 1}. ${item.rota || 'Rota não identificada'}`,
      `${formatNumberBR(item.qtdGanhasSelecionada || item.ctes || 0)} CT-es`,
    ];
    if (!externo && Number(item.freteSelecionadaGanhadora || 0) > 0) partes.push(`faturamento ganho ${formatMoney(item.freteSelecionadaGanhadora)}`);
    if (Number(item.reducaoMediaNecessaria || 0) > 0) partes.push(`redução média necessária ${formatPercent(item.reducaoMediaNecessaria)}`);
    if (item.principalVencedor && item.principalVencedor !== '-') partes.push(`referência: ${item.principalVencedor}`);
    return partes.join(' · ');
  });

  const assuntoDiretoria = `Análise de competitividade - ${transportadora} - Simulação de frete realizado`;
  const diretoriaPartes = [
    'Prezados,',
    '',
    `Segue análise de competitividade da transportadora ${transportadora}, considerando a base de CT-es realizados no ${periodo} e a comparação da tabela simulada contra as demais tabelas disponíveis no sistema.`,
    '',
    `A transportadora participou da simulação em ${formatNumberBR(resultado.ctesComTabelaSelecionada)} CT-es de ${formatNumberBR(resultado.ctesAnalisados)} analisados, apresentando ganho em ${formatNumberBR(resultado.ctesGanhariaSelecionada)} CT-es (${formatPercent(resultado.aderenciaSelecionada)}) e perda em ${formatNumberBR(resultado.ctesPerdidosSelecionada)} CT-es para concorrentes mais competitivos.`,
    '',
    'Resumo executivo',
    ehReajuste ? `- Impacto do reajuste na carteira atual: de ${formatMoney(valorAtualReajuste)} para ${formatMoney(valorNovoReajuste)} no período, variação de ${formatMoney(impactoValorReajuste)} (${formatPercent(impactoPercentualReajuste)}).` : '',
    ehReajuste ? `- Impacto projetado: ${formatMoney(impactoMensalReajuste)} por mês e ${formatMoney(impactoAnualReajuste)} em 12 meses.` : '',
    `- O faturamento total das rotas cobertas pela tabela representa ${formatMoney(coberturaMensal)} por mês.`,
    ehReajuste
      ? `- Na disputa geral, o faturamento projetado da negociação, considerando volume retido pela transportadora e volume capturado, é ${formatMoney(faturamentoProjetadoNegociacaoMensal)} por mês.`
      : `- O faturamento projetado da negociação, considerando somente os CT-es ganhos pela tabela, é ${formatMoney(faturamentoProjetadoNegociacaoMensal)} por mês.`,
    `- O faturamento que permanece fora da captura representa aproximadamente ${formatMoney(faturamentoPerdidoMensal)} por mês dentro do recorte comparado.`,
    `- O saving projetado da negociação é ${formatMoney(savingNegociacaoMensal)} por mês e ${formatMoney(savingNegociacaoAnual)} em 12 meses.`,
    `- A redução média necessária nas rotas perdidas é de ${formatPercent(resultado.reducaoMediaNecessaria)}.`,
    '',
    'Potencial financeiro',
    `- Faturamento projetado da negociação: ${formatMoney(faturamentoProjetadoNegociacaoPeriodo)} no período.`,
    `- Faturamento que perde/não captura: ${formatMoney(faturamentoPerdidoPeriodo)} no período.`,
    `- Saving projetado no período: ${formatMoney(resultado.savingProjetadoNegociacao || resultado.savingSelecionadaVsReal || 0)}.`,
    `- Referência de mercado: a melhor tabela disponível geraria ${formatMoney(resultado.savingVencedorVsReal)} de saving potencial no mesmo recorte.`,
    perdasTransportadoras.length ? `- Faturamento que migra de transportadoras atuais: ${formatMoney(resultado.freteCapturadoRealizado || 0)} em ${formatNumberBR(resultado.ctesCapturadosDeOutras || 0)} CT-es.` : '',
    '',
    'Principais rotas ganhas',
    ...(rotasGanhas.length ? linhasRotas(rotasGanhas, false).map((linha) => `- ${linha}`) : ['- Não disponível para os filtros atuais.']),
    '',
    'Principais rotas perdidas',
    ...(rotasPerdidas.length ? linhasRotas(rotasPerdidas, false).map((linha) => `- ${linha}`) : ['- Não foram identificadas rotas perdidas com diferença relevante.']),
    '',
    'Oportunidades de negociação',
    estados.length ? `- Estados com maior relevância na análise: ${estados.slice(0, 5).map((item) => `${item.uf} (${formatNumberBR(item.ctesGanhas || 0)} ganhos, aderência ${formatPercent(item.aderencia || 0)})`).join('; ')}.` : '',
    perdasTransportadoras.length ? `- Transportadoras com maior exposição de perda: ${perdasTransportadoras.slice(0, 4).map((item) => `${item.transportadora} (${formatMoney(item.freteCedidoSelecionada || 0)})`).join('; ')}.` : '',
    simOuNaoTexto(cubagemOutliers) ? `- Observação técnica: ${formatNumberBR(cubagemOutliers)} CT-e(s) apresentaram cubagem fora do padrão e foram tratados para evitar distorção, utilizando o peso real na análise.` : '',
    '',
    'Recomendação final',
    'Diante dos resultados, a recomendação é seguir com negociação direcionada nas rotas de maior perda, priorizando aquelas com maior volume e maior diferença percentual. Caso a transportadora ajuste os pontos críticos identificados, há potencial de aumento de competitividade e captura de saving no período analisado.',
  ].filter((linha) => linha !== '');

  const assuntoTransportadora = `Devolutiva de competitividade - ${transportadora} - Oportunidades de ajuste`;
  const transportadoraPartes = [
    'Prezados,',
    '',
    `Realizamos uma análise de competitividade da tabela da ${transportadora} considerando as rotas e CT-es movimentados no ${periodo}. O objetivo é compartilhar uma visão prática dos pontos em que a tabela apresenta boa aderência e também das oportunidades de ajuste para ampliar a competitividade da operação.`,
    '',
    'Visão geral da participação na simulação',
    `- Foram analisados ${formatNumberBR(resultado.ctesAnalisados)} CT-es, dos quais ${formatNumberBR(resultado.ctesComTabelaSelecionada)} possuíam cobertura da tabela simulada.`,
    `- A tabela ficou competitiva em ${formatNumberBR(resultado.ctesGanhariaSelecionada)} CT-es, com aderência de ${formatPercent(resultado.aderenciaSelecionada)} no recorte comparado.`,
    `- Foram identificados ${formatNumberBR(resultado.ctesPerdidosSelecionada)} CT-es com oportunidade de melhoria frente às referências mais competitivas da base analisada.`,
    '',
    'Rotas com boa competitividade',
    ...(rotasGanhas.length ? linhasRotas(rotasGanhas, true).map((linha) => `- ${linha}`) : ['- Não disponível para os filtros atuais.']),
    '',
    'Rotas com perda de competitividade',
    ...(rotasPerdidas.length ? linhasRotas(rotasPerdidas, true).map((linha) => `- ${linha}`) : ['- Não foram identificadas rotas críticas com os filtros atuais.']),
    '',
    'Pontos prioritários de revisão',
    `- Nas rotas em que a tabela não ficou em primeiro lugar, foi identificada uma necessidade média de redução de aproximadamente ${formatPercent(resultado.reducaoMediaNecessaria)} para que a transportadora se aproxime dos valores mais competitivos do mercado analisado.`,
    '- Recomendamos priorizar a revisão das rotas com maior volume de CT-es e maior diferença percentual.',
    simOuNaoTexto(cubagemOutliers) ? '- Alguns registros apresentaram inconsistência de cubagem e foram tratados para evitar distorções na análise.' : '',
    '',
    'Direcional comercial',
    'O ajuste direcionado das rotas críticas pode aumentar a competitividade da tabela e ampliar a participação da transportadora nas próximas movimentações.',
    '',
    'Próximos passos sugeridos',
    'Ficamos à disposição para avaliar uma contraproposta direcionada, principalmente nas rotas destacadas como críticas. O ajuste nesses pontos pode aumentar a competitividade da transportadora e ampliar sua participação nas próximas movimentações.',
  ].filter((linha) => linha !== '');

  return {
    diretoria: {
      tipo: 'diretoria',
      titulo: 'Laudo para Diretoria',
      assunto: assuntoDiretoria,
      corpo: diretoriaPartes.join('\n'),
      completo: `Assunto: ${assuntoDiretoria}\n\n${diretoriaPartes.join('\n')}`,
      rotasGanhas,
      rotasPerdidas,
      estados,
      perdasTransportadoras,
      kpis: [
        ['Aderência', formatPercent(resultado.aderenciaSelecionada)],
        ['Faturamento projetado/mês', formatMoney(faturamentoProjetadoNegociacaoMensal)],
        ['Faturamento total rotas/mês', formatMoney(coberturaMensal)],
        ['Faturamento que perde/mês', formatMoney(faturamentoPerdidoMensal)],
        ['Saving/mês', formatMoney(savingNegociacaoMensal)],
        ['Rotas com ganho', formatNumberBR(resultado.qtdRotasComGanhoSelecionada || 0)],
        ['Redução média', formatPercent(resultado.reducaoMediaNecessaria)],
      ],
      observacaoCubagem: simOuNaoTexto(cubagemOutliers) ? `${formatNumberBR(cubagemOutliers)} CT-e(s) com cubagem fora do padrão foram tratados para evitar distorção.` : '',
    },
    transportadora: {
      tipo: 'transportadora',
      titulo: 'Laudo Devolutivo para Transportadora',
      assunto: assuntoTransportadora,
      corpo: transportadoraPartes.join('\n'),
      completo: `Assunto: ${assuntoTransportadora}\n\n${transportadoraPartes.join('\n')}`,
      rotasGanhas,
      rotasPerdidas,
      estados,
      perdasTransportadoras: [],
      kpis: [
        ['Aderência', formatPercent(resultado.aderenciaSelecionada)],
        ['CT-es comparados', formatNumberBR(resultado.ctesComTabelaSelecionada)],
        ['CT-es competitivos', formatNumberBR(resultado.ctesGanhariaSelecionada)],
        ['CT-es a revisar', formatNumberBR(resultado.ctesPerdidosSelecionada)],
        ['Rotas com boa competitividade', formatNumberBR(resultado.qtdRotasComGanhoSelecionada || 0)],
        ['Redução média sugerida', formatPercent(resultado.reducaoMediaNecessaria)],
      ],
      observacaoCubagem: simOuNaoTexto(cubagemOutliers) ? 'Alguns registros apresentaram inconsistência de cubagem e foram tratados para evitar distorções na análise.' : '',
    },
    meta: { transportadora, periodo, dataGeracao },
  };
}
function buildDestinoLabel(item) {
  if (item.cidadeDestino) return `${item.cidadeDestino}${item.ufDestino ? `/${item.ufDestino}` : ''}`;
  return `IBGE ${item.ibgeDestino}`;
}
function getGradeInicial() {
  return carregarGradeFrete();
}
function getRankingBadge(ranking) {
  if (ranking === 1) return '🏆 1º lugar';
  if (ranking === 2) return '🥈 2º lugar';
  if (ranking === 3) return '🥉 3º lugar';
  return `#${ranking || '-'} lugar`;
}

function ResultadoCard({ item }) {
  const [aberto, setAberto] = useState(false);
  const destaque = item.ranking === 1
    ? { borderColor: '#92d6a5', boxShadow: '0 0 0 1px rgba(74, 222, 128, 0.20) inset' }
    : {};

  return (
    <div className="sim-resultado-card" style={destaque}>
      <div className="sim-resultado-topo compact-top">
        <div>
          <strong>{item.transportadora}</strong>
          <div className="sim-resultado-linha">Origem {item.origem} • Destino {buildDestinoLabel(item)}</div>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{getRankingBadge(item.ranking)} • {item.prazo} dia(s)</span>
          <button className="sim-tab" type="button" onClick={() => setAberto((v) => !v)}>
            {aberto ? 'Fechar detalhes' : 'Ver detalhes'}
          </button>
        </div>
      </div>

      <div className="sim-resultado-grade">
        <div>
          <span>Frete final</span>
          <strong>{formatMoney(item.total)}</strong>
          <SeloReforma reforma={item.reforma} />
        </div>
        <div>
          <span>% sobre NF</span>
          <strong>{formatPercent(item.percentualSobreNF)}</strong>
        </div>
        <div>
          <span>{item.ranking === 1 ? 'Próxima se bloquear' : 'Perdeu para'}</span>
          <strong>{item.ranking === 1 ? (item.proximaSeBloquear || 'Sem substituta') : (item.perdeuPara || '-')}</strong>
        </div>
        <div>
          <span>Redução p/ líder</span>
          <strong>{formatPercent(item.reducaoNecessariaPct)}</strong>
        </div>
      </div>

      {aberto && (
        <div style={{ marginTop: 14, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }}>
          <div className="sim-parametros-box">
            <div className="sim-parametros-header">
              <div>
                <strong>Formação do frete e prazo</strong>
                <p>Como o valor base foi encontrado.</p>
              </div>
            </div>
            <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
              <div>Tipo de cálculo: <strong>{item.detalhes?.frete?.tipoCalculo}</strong></div>
              <div>Prazo: <strong>{item.detalhes?.prazo} dia(s)</strong></div>
              <div>Rota/cotação: <strong>{item.detalhes?.frete?.rotaNome || '—'}</strong></div>
              {item.detalhes?.frete?.cepFaixaAplicada ? (
                <div>Escolhido por faixa de CEP: <strong>{item.detalhes.frete.cepFaixaAplicada}</strong></div>
              ) : null}
              <div>Faixa aplicada: <strong>{item.detalhes?.frete?.faixaPeso}</strong></div>
              <div>Peso informado: <strong>{item.detalhes?.frete?.pesoInformado} kg</strong></div>
              <div>Peso da grade: <strong>{item.detalhes?.frete?.pesoGrade} kg</strong></div>
              <div>Cubagem da grade: <strong>{Number(item.detalhes?.frete?.cubagemGrade || 0).toFixed(6)} m³</strong></div>
              <div>Cubagem usada no cálculo: <strong>{Number(item.detalhes?.frete?.cubagemAplicada || 0).toFixed(6)} m³</strong></div>
              <div>Regra da cubagem: <strong>{item.detalhes?.frete?.origemCubagem === 'grade' ? 'somente grade' : 'sem cubagem na grade'}</strong></div>
              <div>Fator cubagem: <strong>{item.detalhes?.frete?.fatorCubagem} kg/m³</strong></div>
              <div>Peso cubado: <strong>{Number(item.detalhes?.frete?.pesoCubado || 0).toFixed(2)} kg</strong></div>
              <div>Peso considerado: <strong>{Number(item.detalhes?.frete?.pesoConsiderado || 0).toFixed(2)} kg</strong></div>
              <div>R$/kg: <strong>{Number(item.detalhes?.frete?.rsKgAplicado || 0).toFixed(4)}</strong></div>
              <div>% aplicado: <strong>{formatPercent(item.detalhes?.frete?.percentualAplicado)}</strong></div>
              <div>Valor fixo/faixa: <strong>{formatMoney(item.detalhes?.frete?.valorFixoAplicado)}</strong></div>
              <div>Valor NF utilizado: <strong>{formatMoney(item.detalhes?.frete?.valorNFInformado)}</strong> <span style={{ color: '#64748b' }}>({item.detalhes?.frete?.valorNFOrigem === 'manual' ? 'informado' : 'grade padrão'})</span></div>
              <div>Limite para excedente: <strong>{Number(item.detalhes?.frete?.pesoLimiteExcedente || 0).toFixed(0)} kg</strong></div>
              <div>Peso excedente: <strong>{Number(item.detalhes?.frete?.pesoExcedente || 0).toFixed(2)} kg</strong></div>
              <div>Valor do excedente: <strong>{formatMoney(item.detalhes?.frete?.valorExcedente)}</strong></div>
              <div>Mínimo da rota: <strong>{formatMoney(item.detalhes?.frete?.minimoRota)}</strong></div>
              <div>Valor base: <strong>{formatMoney(item.detalhes?.frete?.valorBase)}</strong></div>
              <div>Subtotal antes do ICMS: <strong>{formatMoney(item.detalhes?.frete?.subtotal)}</strong></div>
              {linhasCbsIbs(item.reforma).map(([rotulo, valor]) => <div key={rotulo}>{rotulo}: <strong>{valor}</strong></div>)}
              <div>ICMS ({formatPercent(item.detalhes?.frete?.aliquotaIcms)}): <strong>{formatMoney(item.detalhes?.frete?.icms)}</strong> <span style={{ color: '#64748b' }}>({item.detalhes?.frete?.origemAliquotaIcms})</span></div>
            </div>
          </div>

          <div className="sim-parametros-box">
            <div className="sim-parametros-header">
              <div>
                <strong>Taxas adicionais vinculadas</strong>
                <p>Taxas gerais e específicas do destino.</p>
              </div>
            </div>
            <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
              <div>Ad Valorem: <strong>{formatMoney(item.detalhes?.taxas?.adValorem)}</strong> ({formatPercent(item.detalhes?.taxas?.adValPct)} • mín. {formatMoney(item.detalhes?.taxas?.adValMin)})</div>
              <div>GRIS: <strong>{formatMoney(item.detalhes?.taxas?.gris)}</strong> ({formatPercent(item.detalhes?.taxas?.grisPct)} • mín. {formatMoney(item.detalhes?.taxas?.grisMin)})</div>
              <div>Pedágio: <strong>{formatMoney(item.detalhes?.taxas?.pedagio)}</strong></div>
              <div>TAS: <strong>{formatMoney(item.detalhes?.taxas?.tas)}</strong></div>
              <div>CTRC: <strong>{formatMoney(item.detalhes?.taxas?.ctrc)}</strong></div>
              <div>TDA/STDA: <strong>{formatMoney(item.detalhes?.taxas?.tda)}</strong></div>
              <div>TDE: <strong>{formatMoney(item.detalhes?.taxas?.tde)}</strong></div>
              <div>TRT: <strong>{formatMoney(item.detalhes?.taxas?.trt)}</strong></div>
              <div>Suframa: <strong>{formatMoney(item.detalhes?.taxas?.suframa)}</strong></div>
              <div>Outras: <strong>{formatMoney(item.detalhes?.taxas?.outras)}</strong></div>
              {(Array.isArray(item.detalhes?.taxas?.taxasExtrasDetalhes) ? item.detalhes.taxas.taxasExtrasDetalhes : []).map((taxa, indice) => (
                <div key={`taxa-vinculada-${indice}`}>
                  {taxa.nome || `Taxa coringa ${indice + 1}`}: <strong>{formatMoney(taxa.valor)}</strong>
                  {Number(taxa.valorPorPeso) > 0 && <span> ({formatMoney(taxa.valorPorPeso)} / {Number(taxa.pesoBase) || 100} kg)</span>}
                  {Number(taxa.valorKg) > 0 && <span> ({formatMoney(taxa.valorKg)}/kg{Number(taxa.franquiaKg) > 0 ? ` acima de ${Number(taxa.franquiaKg)} kg` : ''}{Number(taxa.min) > 0 ? `, mín. ${formatMoney(taxa.min)}` : ''})</span>}
                  {Number(taxa.pct) > 0 && <span> ({formatPercent(taxa.pct)} sobre NF)</span>}
                  {Number(taxa.valorFixo) > 0 && <span> (fixo)</span>}
                </div>
              ))}
              <div>Total de taxas: <strong>{formatMoney(item.detalhes?.taxas?.totalTaxas)}</strong></div>
              <div>Frete substituta: <strong>{item.freteSubstituta ? formatMoney(item.freteSubstituta) : '-'}</strong></div>
              <div>Frete final: <strong>{formatMoney(item.detalhes?.frete?.total)}</strong></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function GraficoUf({ itens }) {
  if (!itens?.length) return null;
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      {itens.slice(0, 8).map((item) => {
        const largura = `${Math.max(Math.min(Number(item.aderencia || 0), 100), 0)}%`;
        return (
          <div key={item.uf}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <strong>{item.uf}</strong>
              <span>{item.aderencia !== undefined ? `${item.total} rotas • ${formatPercent(item.aderencia)}` : `${item.faltantes} faltantes`}</span>
            </div>
            <div style={{ background: '#e7eefb', borderRadius: 999, height: 10, overflow: 'hidden' }}>
              <div style={{ width: largura, height: '100%', background: '#071b49' }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}


function numeroRealizado(value) {
  if (typeof value === 'string') {
    const texto = value.trim();
    if (!texto) return 0;
    const normalizado = texto.includes(',')
      ? texto.replace(/\./g, '').replace(',', '.')
      : texto;
    const numeroTexto = Number(normalizado.replace(/[^0-9.-]/g, '') || 0);
    return Number.isFinite(numeroTexto) ? numeroTexto : 0;
  }
  const numero = Number(value || 0);
  return Number.isFinite(numero) ? numero : 0;
}

function volumeRealizado(row = {}) {
  const candidatos = [
    row.qtdVolumes,
    row.qtd_volumes,
    row.volume,
    row.volumes,
    row.quantidade_volumes,
    row.totalUnidades,
    row.total_unidades,
    row.quantidadeItens,
    row.quantidade_itens,
  ];
  const valor = candidatos.map(numeroRealizado).find((numero) => numero > 0);
  return valor || 0;
}

function pesoRealizado(row = {}, filtros = {}) {
  return resolverPesoCteRealizado(row, filtros);
}

function cubagemRealizado(row = {}, filtros = {}) {
  if (filtros.ignorarCubagem) return 0;
  // Regra do realizado:
  // cubagem só é confiável quando veio do Tracking.
  // O CT-e pode trazer cubagem divergente, então não usamos cubagem do CT-e como fallback.
  if (!row.trackingMatch) return 0;

  return cubagemTrackingParaCalculo(row);
}


function normalizarChaveTracking(value = '') {
  return String(value || '').trim().toUpperCase().replace(/\s+/g, '');
}

function apenasDigitosTracking(value = '') {
  return String(value || '').replace(/\D/g, '');
}

function normalizarChaveLongaTracking(value = '') {
  // Para CT-e/NF-e, a comparação precisa ser pela chave limpa, apenas dígitos.
  // Isso evita perder vínculo quando uma base traz máscara/espaços e a outra não.
  return apenasDigitosTracking(value);
}

function chunksTracking(lista = [], tamanho = 300) {
  const saida = [];
  for (let i = 0; i < lista.length; i += tamanho) saida.push(lista.slice(i, i + tamanho));
  return saida;
}

function numeroTracking(value) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n : 0;
}

function validarCubagemTracking({ cubagemTotal = 0, qtdVolumes = 0, peso = 0 }) {
  const cubagem = numeroTracking(cubagemTotal);
  const volumes = numeroTracking(qtdVolumes);
  const pesoRef = numeroTracking(peso);

  if (cubagem <= 0) {
    return { cubagemTotal: 0, cubagemOriginal: 0, outlier: false, limiteCubagem: 0 };
  }

  // Proteção contra cubagem claramente fora de escala no Tracking.
  // Ex.: 2.500 kg com 398 m³ faz o frete explodir e não representa a operação.
  // Quando estourar o limite, desconsideramos a cubagem e calculamos pelo peso real.
  const limitePorPeso = pesoRef > 0 ? Math.max(8, (pesoRef / 250) * 4) : 0;
  const limitePorVolume = volumes > 0 ? Math.max(5, volumes * 0.35) : 0;
  const limiteCubagem = Math.max(30, limitePorPeso, limitePorVolume);
  const outlier = cubagem > 20 && limiteCubagem > 0 && cubagem > limiteCubagem;

  return {
    cubagemTotal: outlier ? 0 : cubagem,
    cubagemOriginal: cubagem,
    outlier,
    limiteCubagem,
  };
}

// criarTrackingAgregado/somarTrackingAgregado agora vivem em utils/trackingCubagem.js
// (compartilhados com a Gestão Base e testados em test/freteCalcEngine.test.js).

async function buscarTrackingParaRealizado(rows = [], onProgresso = null) {
  const vazio = { mapaChaveCte: new Map(), mapaChaveNfe: new Map(), mapaNota: new Map(), mapaNumeroCte: new Map(), total: 0, erro: '' };
  if (!isSupabaseConfigured() || !rows?.length) return vazio;

  const chavesCte = [...new Set(rows.map((r) => normalizarChaveLongaTracking(r.chaveCte)).filter((v) => v.length >= 20))];
  const chavesNfe = [...new Set(rows.map((r) => normalizarChaveLongaTracking(r.chaveNfe)).filter((v) => v.length >= 20))];
  const notas = [...new Set(rows.map((r) => apenasDigitosTracking(r.notaFiscal)).filter(Boolean))];

  // Número de CT-e fica como último recurso. Não deve ser usado quando a linha possui chave.
  const numerosCte = [...new Set(rows.map((r) => apenasDigitosTracking(r.numeroCte)).filter(Boolean))];

  if (!chavesCte.length && !chavesNfe.length && !notas.length && !numerosCte.length) return vazio;

  const supabase = getSupabaseClient();
  const mapaChaveCte = new Map();
  const mapaChaveNfe = new Map();
  const mapaNota = new Map();
  const mapaNumeroCte = new Map();
  let totalEncontrado = 0;
  let erroView = '';
  let progressoAtual = 0;
  let progressoTotal = Math.max(
    1,
    chunksTracking(chavesCte, 300).length
      + chunksTracking(chavesNfe, 300).length
      + chunksTracking(notas, 300).length
      + chunksTracking(numerosCte, 300).length
  );
  const reportarProgresso = (tipo = 'tracking') => {
    progressoAtual += 1;
    onProgresso?.(Math.min(progressoAtual, progressoTotal), progressoTotal, tipo);
  };

  async function consultarViewAgregadaPorChaveCte(chavesConsulta = chavesCte) {
    if (!chavesConsulta.length) return false;
    let consultou = false;
    const partes = chunksTracking(chavesConsulta, 300);
    progressoTotal += partes.length;
    for (const parte of partes) {
      if (!parte.length) continue;
      const { data, error } = await supabase
        .from('vw_tracking_cte_agregado')
        .select('chave_cte_limpa,chave_cte,chave_nfe,cte_numero,nota_fiscal,canal,transportadora,cidade_origem,uf_origem,ibge_origem,cidade_destino,uf_destino,ibge_destino,peso,peso_declarado,peso_cubado,cubagem_unitaria,cubagem_total,valor_nf,qtd_volumes,linhas_tracking,data_transporte,data_entrega,previsao_transportadora')
        .in('chave_cte_limpa', parte);
      reportarProgresso('view tracking');

      if (error) {
        erroView = error.message || String(error);
        return false;
      }

      consultou = true;
      (data || []).forEach((item) => {
        const chave = normalizarChaveLongaTracking(item.chave_cte_limpa || item.chave_cte);
        adicionarTrackingNoMapa(mapaChaveCte, chave, criarTrackingAgregado(item, 'VIEW_CHAVE_CTE'));
        totalEncontrado += Number(item.linhas_tracking || 1);
      });
    }
    return consultou;
  }

  async function consultarRawPorColuna(coluna, valores, tipo) {
    for (const parte of chunksTracking(valores, 300)) {
      if (!parte.length) continue;
      const { data, error } = await supabase
        .from('tracking_rows')
        .select('chave_nfe,chave_cte,cte_numero,nota_fiscal,canal,transportadora,cidade_origem,uf_origem,ibge_origem,cidade_destino,uf_destino,ibge_destino,peso,peso_declarado,peso_cubado,cubagem_unitaria,cubagem_total,cubagem_final,quantidade_itens,valor_nf,qtd_volumes,data_transporte,data_entrega,previsao_transportadora,raw')
        .in(coluna, parte);
      reportarProgresso(tipo);
      if (error) throw error;

      (data || []).forEach((item) => {
        totalEncontrado += 1;
        const bruta = numeroRealizado(item.cubagem_final) || numeroRealizado(item.cubagem_total);
        if (tipo === 'CHAVE_CTE') adicionarTrackingNoMapa(mapaChaveCte, normalizarChaveLongaTracking(item.chave_cte), criarTrackingAgregado(item, 'RAW_CHAVE_CTE'), bruta);
        if (tipo === 'CHAVE_NFE') adicionarTrackingNoMapa(mapaChaveNfe, normalizarChaveLongaTracking(item.chave_nfe), criarTrackingAgregado(item, 'RAW_CHAVE_NFE'), bruta);
        if (tipo === 'NOTA') adicionarTrackingNoMapa(mapaNota, apenasDigitosTracking(item.nota_fiscal), criarTrackingAgregado(item, 'RAW_NOTA_FISCAL'), bruta);
        if (tipo === 'NUMERO_CTE') adicionarTrackingNoMapa(mapaNumeroCte, apenasDigitosTracking(item.cte_numero), criarTrackingAgregado(item, 'RAW_NUMERO_CTE'), bruta);
      });
    }
  }

  try {
    let erroRawChaves = null;
    if (chavesCte.length) {
      try {
        // As linhas brutas preservam a cubagem original de cada NF do CT-e.
        // A view pode somar totais que ja vieram multiplicados pelos volumes.
        await consultarRawPorColuna('chave_cte', chavesCte, 'CHAVE_CTE');
      } catch (error) {
        erroRawChaves = error;
      }
    }

    const chavesSemRaw = chavesCte.filter((chave) => !mapaChaveCte.has(chave));
    const viewOk = chavesSemRaw.length
      ? await consultarViewAgregadaPorChaveCte(chavesSemRaw)
      : true;

    if (erroRawChaves && !viewOk) {
      throw erroRawChaves;
    }

    if (chavesNfe.length) await consultarRawPorColuna('chave_nfe', chavesNfe, 'CHAVE_NFE');
    if (notas.length) await consultarRawPorColuna('nota_fiscal', notas, 'NOTA');
    if (numerosCte.length) await consultarRawPorColuna('cte_numero', numerosCte, 'NUMERO_CTE');
  } catch (error) {
    console.warn('Tracking no Supabase indisponível para enriquecer realizado.', error?.message || error);
    return { ...vazio, erro: error?.message || String(error || '') };
  }

  return {
    mapaChaveCte,
    mapaChaveNfe,
    mapaNota,
    mapaNumeroCte,
    total: totalEncontrado,
    erro: '',
    aviso: erroView ? `View agregada indisponível, usado fallback raw: ${erroView}` : '',
  };
}

// Modo "apenas dados completos": NÃO consulta o tracking. Usa volumes/cubagem
// já gravados na própria base de CT-es (enriquecidos antes pela Gestão Base, que
// copiou o tracking para dentro do CT-e). Mantém só os CT-es completos
// (IBGE origem+destino + cubagem + volume) e descarta o resto, pra não calcular
// com cubagem zero. É o caminho rápido: dispensa o cruzamento ao vivo.
function enriquecerRealizadoComBase(rows = []) {
  let vinculados = 0;
  let incompletos = 0;
  let volumesTracking = 0;
  let cubagemTracking = 0;
  let cubagemOutliers = 0;
  const linhas = [];

  for (const row of rows || []) {
    // Atenção ao mapeamento do loader: a coluna `cubagem` da base (que guarda o
    // TOTAL vindo do tracking, via Gestão Base) é carregada em `cubagemUnitaria`.
    // `cubagemTotal` não existe como coluna, então fica 0. Por isso lemos as duas.
    const cubagem = numeroRealizado(row.cubagemTotal)
      || numeroRealizado(row.cubagemUnitaria)
      || numeroRealizado(row.cubagem)
      || numeroRealizado(row.metros_cubicos);
    const volumes = numeroRealizado(row.qtdVolumes || row.qtd_volumes || row.totalUnidades || row.total_unidades || row.volume || row.volumes);
    const temIbge = String(row.ibgeOrigem || '').replace(/\D/g, '').length >= 7
      && String(row.ibgeDestino || '').replace(/\D/g, '').length >= 7;

    if (cubagem > 0 && volumes > 0 && temIbge) {
      const pesoFisico = pesoRealizado(row);
      const cubagemValidada = validarCubagemOperacional({
        cubagemTotal: cubagem,
        qtdVolumes: volumes,
        peso: pesoFisico,
      });
      const cubagemAplicada = cubagemValidada.cubagemTotal;
      if (cubagemValidada.outlier) cubagemOutliers += 1;
      vinculados += 1;
      volumesTracking += volumes;
      cubagemTracking += cubagemAplicada;
      linhas.push({
        ...row,
        // A cubagem da base veio do tracking (via Gestão Base), então é confiável.
        trackingMatch: true,
        trackingPendente: false,
        baseCompletaSemTracking: true,
        qtdVolumes: volumes,
        cubagemTotal: cubagemAplicada,
        cubagemUnitaria: cubagemAplicada > 0 && volumes > 0 ? cubagemAplicada / volumes : 0,
        cubagemTotalOriginalTracking: cubagemValidada.cubagemOriginal,
        cubagemOutlierTracking: cubagemValidada.outlier,
        cubagemCorrigidaTracking: false,
        cubagemTotalArmazenadaTracking: cubagem,
        limiteCubagemTracking: cubagemValidada.limiteCubagem,
        pesoCubado: cubagemValidada.outlier ? 0 : numeroRealizado(row.pesoCubado || row.peso_cubado),
      });
    } else {
      incompletos += 1;
    }
  }

  return {
    linhas,
    vinculados,
    semTracking: incompletos,
    incompletosDescartados: incompletos,
    volumesTracking,
    cubagemTracking,
    cubagemOutliers,
    erroTracking: '',
    avisoTracking: '',
    apenasBaseCompleta: true,
  };
}

function mesclarTrackingComBase(enriquecidoTracking = {}, enriquecidoBase = {}) {
  const basePorChave = new Map();
  (enriquecidoBase.linhas || []).forEach((row) => {
    const chave = normalizarChaveLongaTracking(row.chaveCte || row.chave_cte || row.numeroCte || row.numero_cte || row.notaFiscal || row.nota_fiscal);
    if (chave) basePorChave.set(chave, row);
  });

  const linhas = (enriquecidoTracking.linhas || []).map((row) => {
    if (row.trackingMatch) return row;
    const chave = normalizarChaveLongaTracking(row.chaveCte || row.chave_cte || row.numeroCte || row.numero_cte || row.notaFiscal || row.nota_fiscal);
    return (chave && basePorChave.get(chave)) || row;
  });

  return {
    ...enriquecidoTracking,
    linhas,
    vinculados: linhas.filter((row) => row.trackingMatch).length,
    semTracking: linhas.filter((row) => !row.trackingMatch).length,
    volumesTracking: linhas.reduce((acc, row) => acc + volumeRealizado(row), 0),
    cubagemTracking: linhas.reduce((acc, row) => acc + numeroRealizado(row.cubagemTotal || row.cubagem), 0),
    cubagemOutliers: linhas.filter((row) => row.cubagemOutlierTracking).length,
    avisoTracking: enriquecidoTracking.avisoTracking || enriquecidoBase.avisoTracking || '',
    erroTracking: enriquecidoTracking.erroTracking || enriquecidoBase.erroTracking || '',
  };
}


function normalizarTransportadoraSimulador(nome = '') {
  return String(nome || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

function tipoNegociacaoSimulador(tabela = {}) {
  const tipo = String(tabela?.tipo_negociacao || tabela?.tipoNegociacao || '').trim().toUpperCase();
  if (tipo) return tipo;
  if (String(tabela?.tipo_tabela || tabela?.tipoTabela || '').trim().toUpperCase() === 'LOTACAO') return 'TABELA_LOTACAO';
  return 'NOVA_TABELA';
}

function isReajusteNegociacaoSimulador(tabela = {}) {
  return tipoNegociacaoSimulador(tabela) === 'REAJUSTE_TABELA_EXISTENTE';
}

function transportadoraBaseNegociacaoSimulador(tabela = {}) {
  return String(tabela?.transportadora_base_nome || tabela?.transportadoraBaseNome || tabela?.transportadora || '').trim();
}

function extrairOrigensCapasNegociacaoSimulador(tabelas = [], canal = '', transportadoraLabel = '') {
  const canalFiltro = normalizarCanalOperacional(canal || '');
  const transportadoraNorm = normalizarTransportadoraSimulador(transportadoraLabel);
  const vistos = new Set();
  const saida = [];

  (tabelas || []).forEach((tabela) => {
    if (!tabela) return;
    const canalTabela = normalizarCanalOperacional(tabela.canal || '');
    if (canalFiltro && canalTabela && canalTabela !== canalFiltro) return;
    if (transportadoraNorm) {
      const labelNorm = normalizarTransportadoraSimulador(labelTabelaNegociacaoSimulador(tabela));
      const nomeNorm = normalizarTransportadoraSimulador(tabela.transportadora || '');
      if (labelNorm !== transportadoraNorm && nomeNorm !== transportadoraNorm && !transportadoraCompativelSimulador(labelNorm, transportadoraLabel)) return;
    }

    const origem = String(tabela.origem || tabela.cidade_origem || '').trim();
    const uf = String(tabela.uf_origem || tabela.ufOrigem || '').trim().toUpperCase();
    const texto = origem && uf ? `${origem}/${uf}` : origem;
    const chave = normalizarChaveSimulador(texto);
    if (!texto || !chave || vistos.has(chave)) return;
    vistos.add(chave);
    saida.push(texto);
  });

  return saida.sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function registroDaTransportadoraBaseSimulador(row = {}, transportadoraBase = '') {
  const baseNorm = normalizarTransportadoraSimulador(transportadoraBase);
  if (!baseNorm) return true;
  const nomes = [
    row.transportadora,
    row.transportadoraReal,
    row.transportadora_real,
    row.nomeTransportadora,
    row.nome_transportadora,
    row.transportador,
    row.raw?.transportadora,
    row.raw?.nome_transportadora,
  ];
  return nomes.some((nome) => {
    const norm = normalizarTransportadoraSimulador(nome);
    return norm && (norm === baseNorm || norm.includes(baseNorm) || baseNorm.includes(norm));
  });
}

function enriquecerResultadoReajusteNegociacao(resultado = {}, negociacao = {}, transportadoraBase = '', compararConcorrentes = false, compararTabelaAtual = false) {
  // Modo "comparar por tabela": em vez de usar o valor efetivamente pago (que
  // pode carregar erro de cobrança do passado e distorcer a análise), usa o
  // valor que a TABELA ATUAL/vigente calcularia pros mesmos dados reais
  // (peso, NF, rota) — tabela x tabela, tirando o viés de cobrança errada.
  const usarTabelaAtual = Boolean(compararTabelaAtual);
  const valorAtual = numeroRealizado((usarTabelaAtual ? resultado.freteTabelaAtualPropriaRetida : resultado.freteRealizadoRetidoSelecionada) || 0);
  const valorNovo = numeroRealizado(resultado.freteSelecionadaRetida || 0);
  const impactoValor = valorNovo - valorAtual;
  const impactoPercentual = valorAtual ? (impactoValor / valorAtual) * 100 : 0;
  const meses = numeroRealizado(resultado.meses) || 1;
  const impactoMensal = meses ? impactoValor / meses : impactoValor;
  const impactoAnual = impactoMensal * 12;
  const qtdComTabela = Number(resultado.ctesComTabelaSelecionada || 0);
  const qtdAnalisados = Number(resultado.ctesAnalisados || 0);
  const detalhes = Array.isArray(resultado.ctesDetalhes) ? resultado.ctesDetalhes : [];
  // Cobertura da comparação por tabela: quantos CT-es (na amostra de detalhes)
  // realmente acharam uma cotação na tabela atual vs quantos caíram no
  // fallback (usam o valor pago por falta de cadastro) — pra não passar a
  // falsa impressão de que TODOS os CT-es foram recalculados de verdade.
  const tabelaAtualTentativas = usarTabelaAtual ? detalhes.filter((d) => d.tabelaAtualTentada).length : 0;
  const tabelaAtualEncontradas = usarTabelaAtual ? detalhes.filter((d) => d.tabelaAtualDetalhes).length : 0;
  const aderenciaTabelaAtual = detalhes.reduce((acc, item) => {
    const tabelaAtual = numeroRealizado(item.freteTabelaAtualPropria);
    const realizado = numeroRealizado(item.freteRealizado);
    const baseValida = Boolean(item.tabelaAtualDetalhes && tabelaAtual > 0);
    const ehTransportadoraBase = registroDaTransportadoraBaseSimulador(item, transportadoraBase);
    const seriaMaisBarata = baseValida && !ehTransportadoraBase && realizado > 0 && tabelaAtual < realizado;
    const entraPotencial = baseValida && (ehTransportadoraBase || seriaMaisBarata);
    if (baseValida) acc.ctesComTabelaAtual += 1;
    if (ehTransportadoraBase) {
      acc.ctesAderentes += 1;
      acc.freteAderenteAtual += tabelaAtual;
      acc.freteAderenteRealizado += realizado;
      acc.volumesAderentes += numeroRealizado(item.volumes);
    }
    if (entraPotencial) {
      acc.ctesPotenciais += 1;
      acc.fretePotencialAtual += tabelaAtual;
      acc.fretePotencialRealizado += ehTransportadoraBase ? tabelaAtual : realizado;
      acc.volumesPotenciais += numeroRealizado(item.volumes);
    }
    if (seriaMaisBarata) {
      acc.ctesNaoAderentes += 1;
      acc.perdaNaoAderencia += realizado - tabelaAtual;
      acc.freteNaoAderenteRealizado += realizado;
      acc.freteNaoAderenteAtual += tabelaAtual;
      acc.volumesNaoAderentes += numeroRealizado(item.volumes);
    }
    return acc;
  }, {
    ctesComTabelaAtual: 0,
    ctesPotenciais: 0,
    ctesAderentes: 0,
    ctesNaoAderentes: 0,
    perdaNaoAderencia: 0,
    fretePotencialAtual: 0,
    fretePotencialRealizado: 0,
    freteAderenteAtual: 0,
    freteAderenteRealizado: 0,
    freteNaoAderenteRealizado: 0,
    freteNaoAderenteAtual: 0,
    volumesPotenciais: 0,
    volumesAderentes: 0,
    volumesNaoAderentes: 0,
  });
  aderenciaTabelaAtual.aderenciaOperacional = aderenciaTabelaAtual.ctesPotenciais
    ? (aderenciaTabelaAtual.ctesAderentes / aderenciaTabelaAtual.ctesPotenciais) * 100
    : 0;
  aderenciaTabelaAtual.perdaMediaNaoAderencia = aderenciaTabelaAtual.ctesNaoAderentes
    ? aderenciaTabelaAtual.perdaNaoAderencia / aderenciaTabelaAtual.ctesNaoAderentes
    : 0;
  const porRota = new Map();

  detalhes.forEach((item) => {
    const rota = `${item.origem || '-'}${item.ufOrigem ? `/${item.ufOrigem}` : ''} -> ${item.destino || '-'}${item.ufDestino ? `/${item.ufDestino}` : ''}`;
    const faixa = item.selecionadaDetalhes?.frete?.faixaPeso || item.faixaPeso || '';
    const chave = [rota, faixa, item.canal || ''].join('|');
    const atual = porRota.get(chave) || {
      chave,
      rota,
      origem: item.origem || '',
      destino: item.destino || '',
      ufOrigem: item.ufOrigem || '',
      ufDestino: item.ufDestino || '',
      faixaPeso: faixa,
      canal: item.canal || '',
      ctes: 0,
      volumes: 0,
      valorNF: 0,
      freteAtual: 0,
      freteNovo: 0,
      ganhosAtuais: 0,
      ganhosProjetados: 0,
    };
    atual.ctes += 1;
    atual.volumes += numeroRealizado(item.volumes);
    atual.valorNF += numeroRealizado(item.valorNF);
    atual.freteAtual += numeroRealizado(usarTabelaAtual ? item.freteTabelaAtualPropria : item.freteRealizado);
    atual.freteNovo += numeroRealizado(item.freteSelecionada);
    if (registroDaTransportadoraBaseSimulador(item, transportadoraBase) || item.ganhouRealizado) atual.ganhosAtuais += 1;
    if (item.statusSelecionada === 'Ganharia') atual.ganhosProjetados += 1;
    porRota.set(chave, atual);
  });

  const rotasImpacto = [...porRota.values()].map((item) => {
    const diferenca = item.freteNovo - item.freteAtual;
    return {
      ...item,
      diferenca,
      diferencaPercentual: item.freteAtual ? (diferenca / item.freteAtual) * 100 : 0,
      fretePctAtual: item.valorNF ? (item.freteAtual / item.valorNF) * 100 : 0,
      fretePctNovo: item.valorNF ? (item.freteNovo / item.valorNF) * 100 : 0,
      variacaoGanhos: item.ganhosProjetados - item.ganhosAtuais,
    };
  });

  const rotasAumento = rotasImpacto.filter((item) => item.diferenca > 0.01).sort((a, b) => b.diferenca - a.diferenca);
  const rotasReducao = rotasImpacto.filter((item) => item.diferenca < -0.01).sort((a, b) => a.diferenca - b.diferenca);
  const rotasGanhamCompetitividade = rotasImpacto.filter((item) => item.variacaoGanhos > 0).sort((a, b) => b.variacaoGanhos - a.variacaoGanhos);
  const rotasPerdemCompetitividade = rotasImpacto.filter((item) => item.variacaoGanhos < 0).sort((a, b) => a.variacaoGanhos - b.variacaoGanhos);
  const rotasMantemCompetitividade = rotasImpacto.filter((item) => item.variacaoGanhos === 0 && item.ganhosProjetados > 0);
  const ganhosAtuais = rotasImpacto.reduce((acc, item) => acc + item.ganhosAtuais, 0);
  const ganhosProjetados = rotasImpacto.reduce((acc, item) => acc + item.ganhosProjetados, 0);
  const volumesAtuais = rotasImpacto.filter((item) => item.ganhosAtuais > 0).reduce((acc, item) => acc + item.volumes, 0);
  const volumesProjetados = rotasImpacto.filter((item) => item.ganhosProjetados > 0).reduce((acc, item) => acc + item.volumes, 0);
  const detalhesComRanking = detalhes.filter((item) => Number(item.rankingSelecionada || 0) > 0);
  const rankingMedioNovo = detalhesComRanking.length
    ? detalhesComRanking.reduce((acc, item) => acc + Number(item.rankingSelecionada || 0), 0) / detalhesComRanking.length
    : 0;

  const analiseReajuste = {
    compararConcorrentes: Boolean(compararConcorrentes),
    aderenciaTabelaAtual,
    impactoProprio: {
      valorAtual,
      valorNovo,
      impactoValor,
      impactoPercentual,
      impactoMensal,
      impactoAnual,
      usarTabelaAtual,
      tabelaAtualTentativas,
      tabelaAtualEncontradas,
      fretePctAtual: numeroRealizado(resultado.percentualFreteRealizadoComTabela || resultado.percentualFreteRealizado || 0),
      fretePctNovo: numeroRealizado(resultado.percentualFreteSelecionadaComTabela || resultado.percentualFreteSelecionada || 0),
      ctesAtual: numeroRealizado(resultado.ctesRetidosSelecionada),
      valorNFAtual: numeroRealizado(resultado.valorNFRetidoSelecionada),
      pesoAtual: numeroRealizado(resultado.pesoRetidoSelecionada),
      volumesAtual: numeroRealizado(resultado.volumesRetidosSelecionada),
      cubagemAtual: numeroRealizado(resultado.cubagemRetidaSelecionada),
      rotasAumento: rotasAumento.slice(0, 30),
      rotasReducao: rotasReducao.slice(0, 30),
      volumetriaImpactada: rotasImpacto.reduce((acc, item) => acc + item.volumes, 0),
    },
    capturaRealizado: {
      ctesCapturados: numeroRealizado(resultado.ctesCapturadosDeOutras),
      freteRealCapturado: numeroRealizado(resultado.freteCapturadoRealizado),
      freteNovaTabela: numeroRealizado(resultado.freteCapturadoTabela),
      savingCapturado: numeroRealizado(resultado.savingCapturado),
      volumesCapturados: numeroRealizado(resultado.volumesCapturados),
      transportadoras: (resultado.transportadorasPerdaDestaque || resultado.impactoTransportadoras || [])
        .filter((item) => numeroRealizado(item.freteCedidoSelecionada) > 0)
        .slice(0, 30),
    },
    competitividade: {
      ganhosAtuais,
      ganhosProjetados,
      rotasGanhas: rotasGanhamCompetitividade.length,
      rotasPerdidas: rotasPerdemCompetitividade.length,
      rotasMantidas: rotasMantemCompetitividade.length,
      aderenciaAtual: qtdAnalisados ? (ganhosAtuais / qtdAnalisados) * 100 : 0,
      aderenciaProjetada: qtdAnalisados ? (ganhosProjetados / qtdAnalisados) * 100 : 0,
      volumesAtuais,
      volumesProjetados,
      freteTotalCompetitivo: numeroRealizado(resultado.freteSelecionadaGanhadora || resultado.freteSelecionada || 0),
      rankingMedioNovo,
      primeirosLugares: detalhesComRanking.filter((item) => Number(item.rankingSelecionada) === 1).length,
      rotasGanhamCompetitividade: rotasGanhamCompetitividade.slice(0, 30),
      rotasPerdemCompetitividade: rotasPerdemCompetitividade.slice(0, 30),
      rotasMantemCompetitividade: rotasMantemCompetitividade.slice(0, 30),
    },
  };

  return {
    ...resultado,
    tipoNegociacao: 'REAJUSTE_TABELA_EXISTENTE',
    modoNegociacao: 'REAJUSTE',
    transportadoraBaseRealizado: transportadoraBase || transportadoraBaseNegociacaoSimulador(negociacao),
    valor_atual_realizado: valorAtual,
    valor_simulado_nova_tabela: valorNovo,
    impacto_valor: impactoValor,
    impacto_percentual: impactoPercentual,
    impacto_mensal: impactoMensal,
    impacto_anual: impactoAnual,
    frete_percentual_nf_atual: numeroRealizado(resultado.percentualFreteRealizadoComTabela || resultado.percentualFreteRealizado || 0),
    frete_percentual_nf_simulado: numeroRealizado(resultado.percentualFreteSelecionadaComTabela || resultado.percentualFreteSelecionada || 0),
    qtd_registros_analisados: qtdAnalisados,
    qtd_registros_com_tabela: qtdComTabela,
    aderenciaSelecionada: qtdAnalisados ? (qtdComTabela / qtdAnalisados) * 100 : 0,
    analiseReajuste,
  };
}

function isCpsLogSimulador(nome = '') {
  const texto = normalizarTransportadoraSimulador(nome);
  return texto.includes('CPS LOG') || texto.includes('CPSLOG');
}

function registroTemCpsLogSimulador(row = {}) {
  const campos = [
    row.transportadora,
    row.transportadoraReal,
    row.transportadora_real,
    row.nomeTransportadora,
    row.nome_transportadora,
    row.transportador,
    row.tomador,
    row.tomadorServico,
    row.tomador_servico,
    row.nomeTomador,
    row.nome_tomador,
    row.raw?.transportadora,
    row.raw?.nome_transportadora,
    row.raw?.tomador,
    row.raw?.tomador_servico,
  ];

  return campos.some((campo) => isCpsLogSimulador(campo));
}

function filtrarCpsLogRealizadoSim(rows = [], incluirCpsLog = false) {
  const lista = Array.isArray(rows) ? rows : [];
  if (incluirCpsLog) return lista;
  return lista.filter((row) => !registroTemCpsLogSimulador(row));
}

function filtrarOpcoesRealizadoSim(
  rows = [],
  { incluirCpsLog = false, incluirCpComercial = false } = {},
) {
  return filtrarCpComercialCte(
    filtrarCpsLogRealizadoSim(rows, incluirCpsLog),
    { incluirCpComercial },
  );
}

function aplicarFiltrosPadraoRealizadoSim(
  rows = [],
  { incluirCpsLog = false, incluirCpComercial = false, incluirTodosTomadores = false } = {},
) {
  return aplicarPoliticaBaseCte(rows, {
    ocultarEbazar: true,
    incluirCpsLog,
    incluirCpComercial,
    incluirTodosTomadores,
  });
}

function transportadoraCompativelSimulador(nomeTabela = '', nomeFiltro = '') {
  const tabela = normalizarTransportadoraSimulador(nomeTabela);
  const filtro = normalizarTransportadoraSimulador(nomeFiltro);
  if (!tabela || !filtro) return false;
  if (tabela === filtro) return true;
  const tokensTabela = tabela.split(/\s+/).filter(Boolean);
  const tokensFiltro = filtro.split(/\s+/).filter(Boolean);
  if (tokensTabela.some((token) => token.length >= 3 && tokensFiltro.includes(token))) return true;
  // Nomes vindos do CT-e e da tabela raramente são idênticos.
  // Ex.: CPS LOG x CPS LOG TRANSPORTES LTDA.
  // Para o simulador do realizado, aceita correspondência parcial segura.
  return (tabela.length >= 5 && filtro.includes(tabela)) || (filtro.length >= 5 && tabela.includes(filtro));
}

function nomesCompativeisTransportadoraOficialSimulador(a = '', b = '') {
  const nomeA = String(a || '').trim();
  const nomeB = String(b || '').trim();
  if (!nomeA || !nomeB) return false;
  if (transportadoraCompativelSimulador(nomeA, nomeB)) return true;

  const chaveA = normalizarChaveSimulador(nomeA);
  const chaveB = normalizarChaveSimulador(nomeB);
  if (!chaveA || !chaveB) return false;
  if (chaveA === chaveB) return true;

  const menor = chaveA.length <= chaveB.length ? chaveA : chaveB;
  const maior = chaveA.length <= chaveB.length ? chaveB : chaveA;
  const maiorCompacto = maior.replace(/\s+/g, '');

  if (menor.length >= 3 && (
    maior.startsWith(`${menor} `) ||
    maior.endsWith(` ${menor}`) ||
    maior.includes(` ${menor} `) ||
    maiorCompacto.startsWith(menor)
  )) {
    return true;
  }

  const aliasesOficiais = {
    TAM: ['LATAM', 'LATAM CARGO', 'TAM LINHAS AEREAS', 'TAM CARGO'],
    GOL: ['GOLLOG', 'GOL LOG', 'GOL LINHAS AEREAS'],
  };
  return (aliasesOficiais[chaveA] || []).some((alias) => normalizarChaveSimulador(alias) === chaveB)
    || (aliasesOficiais[chaveB] || []).some((alias) => normalizarChaveSimulador(alias) === chaveA);
}

function criarMetricaRealizadoTransportadora(nome) {
  return {
    transportadora: nome || 'Sem transportadora',
    ctesConcorreu: 0,
    ctesGanharia: 0,
    ctesCarregou: 0,
    ctesCarregadosComTabela: 0,
    ctesCarregouGanhando: 0,
    ctesCarregouPerdendo: 0,
    freteRealizado: 0,
    freteTabelaPropria: 0,
    freteMelhorParaCargasCarregadas: 0,
    valorNF: 0,
    peso: 0,
    volumes: 0,
    exemplosCarregadas: [],
    exemplosGanharia: [],
  };
}

function obterMetricaRealizado(mapa, nome) {
  const nomeLimpo = String(nome || 'Sem transportadora').trim() || 'Sem transportadora';
  const chave = normalizarTransportadoraSimulador(nomeLimpo);
  if (!mapa.has(chave)) mapa.set(chave, criarMetricaRealizadoTransportadora(nomeLimpo));
  return mapa.get(chave);
}

function montarExemploSimulacaoOrigem({ row, transportadoraReal, valorCte, vencedor, resultado, itemTabela, tipo = 'carregada' }) {
  const freteMelhor = numeroRealizado(vencedor?.total);
  const freteTabela = numeroRealizado(itemTabela?.total);
  const economiaMelhor = valorCte - freteMelhor;
  return {
    tipo,
    cte: row.numeroCte || row.chaveCte || '',
    data: row.dataEmissao || '',
    origem: row.cidadeOrigem || '',
    ufOrigem: row.ufOrigem || '',
    destino: row.cidadeDestino || vencedor?.cidadeDestino || '',
    ufDestino: row.ufDestino || vencedor?.ufDestino || '',
    transportadoraReal,
    freteRealizado: valorCte,
    vencedor: vencedor?.transportadora || '',
    freteMelhor,
    transportadoraTabela: itemTabela?.transportadora || '',
    freteTabela,
    diferencaPotencial: economiaMelhor,
    savingPositivo: Math.max(economiaMelhor, 0),
    rankingTabela: itemTabela?.ranking || '',
    concorrentes: resultado.length,
    topConcorrentes: resultado.slice(0, 3).map((concorrente) => ({
      transportadora: concorrente.transportadora,
      frete: numeroRealizado(concorrente.total),
      ranking: concorrente.ranking,
    })),
  };
}

function resumirRealizadoPorOrigem(rows = [], baseOnline = [], filtros = {}, cidadePorIbge, gradeCanal = []) {
  const porTransportadoraMap = new Map();
  const simulacaoTransportadoraMap = new Map();
  const porDestinoMap = new Map();
  const simulacoes = [];
  let freteRealizado = 0;
  let freteRealizadoComTabela = 0;
  let freteGanhadorTotal = 0;
  let valorNF = 0;
  let peso = 0;
  let volumes = 0;
  let semTabela = 0;
  let savingPotencial = 0;
  let diferencaPotencialTotal = 0;
  let ganhoRealizado = 0;
  let ctesSimulados = 0;

  (rows || []).forEach((row) => {
    const transportadora = String(row.transportadora || 'Sem transportadora').trim() || 'Sem transportadora';
    const transportadoraKey = normalizarTransportadoraSimulador(transportadora);
    const valorCte = numeroRealizado(row.valorCte);
    const nf = numeroRealizado(row.valorNF);
    const pesoLinha = pesoRealizado(row, filtros);
    const cubagemLinha = cubagemRealizado(row, filtros);
    const vol = volumeRealizado(row);
    const destino = String(row.ibgeDestino || '').trim();
    freteRealizado += valorCte;
    valorNF += nf;
    peso += pesoLinha;
    volumes += vol;

    const t = porTransportadoraMap.get(transportadora) || { transportadora, ctes: 0, frete: 0, valorNF: 0, peso: 0, volumes: 0 };
    t.ctes += 1;
    t.frete += valorCte;
    t.valorNF += nf;
    t.peso += pesoLinha;
    t.volumes += vol;
    porTransportadoraMap.set(transportadora, t);

    const metricaReal = obterMetricaRealizado(simulacaoTransportadoraMap, transportadora);
    metricaReal.ctesCarregou += 1;
    metricaReal.freteRealizado += valorCte;
    metricaReal.valorNF += nf;
    metricaReal.peso += pesoLinha;
    metricaReal.volumes += vol;

    const chaveDestino = `${row.cidadeDestino || ''}/${row.ufDestino || ''}|${destino}`;
    const d = porDestinoMap.get(chaveDestino) || {
      destino: row.cidadeDestino || '',
      uf: row.ufDestino || '',
      ibge: destino,
      ctes: 0,
      transportadoras: new Set(),
      concorrentesTabela: new Set(),
      frete: 0,
    };
    d.ctes += 1;
    d.frete += valorCte;
    d.transportadoras.add(transportadora);
    porDestinoMap.set(chaveDestino, d);

    if (!destino) {
      semTabela += 1;
      return;
    }

    const resultado = simularSimples({
      transportadoras: baseOnline,
      origem: filtros.origem,
      canal: filtros.canal,
      peso: pesoLinha,
      valorNF: nf,
      cubagem: cubagemLinha,
      ignorarCubagem: filtros.ignorarCubagem,
      fatorCubagemPadrao: 300,
      cubagemSomenteInformada: true,
      destinoCodigo: destino,
      cidadePorIbge,
      gradeCanal,
    }) || [];

    resultado.forEach((item) => {
      const nomeTabela = item.transportadora || 'Sem transportadora';
      const metrica = obterMetricaRealizado(simulacaoTransportadoraMap, nomeTabela);
      metrica.ctesConcorreu += 1;
      d.concorrentesTabela.add(nomeTabela);
      if (Number(item.ranking) === 1) {
        metrica.ctesGanharia += 1;
      }
    });

    const vencedor = resultado[0];
    if (!vencedor) {
      semTabela += 1;
      return;
    }

    ctesSimulados += 1;
    freteRealizadoComTabela += valorCte;
    freteGanhadorTotal += numeroRealizado(vencedor.total);

    const resultadoReal = resultado.find((item) => normalizarTransportadoraSimulador(item.transportadora) === transportadoraKey);
    if (resultadoReal) {
      metricaReal.ctesCarregadosComTabela += 1;
      metricaReal.freteTabelaPropria += numeroRealizado(resultadoReal.total);
    }

    metricaReal.freteMelhorParaCargasCarregadas += numeroRealizado(vencedor.total);

    const exemploCarregada = montarExemploSimulacaoOrigem({
      row,
      transportadoraReal: transportadora,
      valorCte,
      vencedor,
      resultado,
      itemTabela: resultadoReal,
      tipo: 'carregada',
    });
    metricaReal.exemplosCarregadas.push(exemploCarregada);

    const metricaVencedor = obterMetricaRealizado(simulacaoTransportadoraMap, vencedor.transportadora || 'Sem transportadora');
    metricaVencedor.exemplosGanharia.push(montarExemploSimulacaoOrigem({
      row,
      transportadoraReal: transportadora,
      valorCte,
      vencedor,
      resultado,
      itemTabela: vencedor,
      tipo: 'ganharia',
    }));

    const economia = valorCte - numeroRealizado(vencedor.total);
    diferencaPotencialTotal += economia;
    savingPotencial += Math.max(economia, 0);

    const realFoiGanhador = normalizarTransportadoraSimulador(vencedor.transportadora) === transportadoraKey;
    if (realFoiGanhador) {
      ganhoRealizado += 1;
      metricaReal.ctesCarregouGanhando += 1;
    } else {
      metricaReal.ctesCarregouPerdendo += 1;
    }

    simulacoes.push({
      cte: row.numeroCte || row.chaveCte || '',
      destino: row.cidadeDestino || vencedor.cidadeDestino || '',
      uf: row.ufDestino || vencedor.ufDestino || '',
      ibge: destino,
      transportadoraReal: transportadora,
      freteRealizado: valorCte,
      vencedor: vencedor.transportadora,
      freteVencedor: vencedor.total,
      saving: Math.max(economia, 0),
      diferenca: economia,
      realEraGanhador: realFoiGanhador,
      concorrentes: resultado.length,
      cubagemAplicada: numeroRealizado(vencedor?.detalhes?.frete?.cubagemAplicada),
      origemCubagem: vencedor?.detalhes?.frete?.origemCubagem || '',
      pesoCubado: numeroRealizado(vencedor?.detalhes?.frete?.pesoCubado),
      pesoConsiderado: numeroRealizado(vencedor?.detalhes?.frete?.pesoConsiderado),
    });
  });

  const porTransportadora = [...porTransportadoraMap.values()].map((item) => ({
    ...item,
    pctCtes: rows.length ? (item.ctes / rows.length) * 100 : 0,
    pctFrete: freteRealizado ? (item.frete / freteRealizado) * 100 : 0,
    percentualFrete: item.valorNF ? (item.frete / item.valorNF) * 100 : 0,
  })).sort((a, b) => b.ctes - a.ctes || b.frete - a.frete);

  const simulacaoPorTransportadora = [...simulacaoTransportadoraMap.values()].map((item) => {
    const diferencaPotencial = item.freteRealizado - item.freteMelhorParaCargasCarregadas;
    return {
      ...item,
      pctGanharia: item.ctesConcorreu ? (item.ctesGanharia / item.ctesConcorreu) * 100 : 0,
      pctCarregou: rows.length ? (item.ctesCarregou / rows.length) * 100 : 0,
      acertoOperacional: item.ctesCarregadosComTabela ? (item.ctesCarregouGanhando / item.ctesCarregadosComTabela) * 100 : 0,
      diferencaPotencial,
      economiaPotencial: Math.max(diferencaPotencial, 0),
      percentualEconomiaPotencial: item.freteRealizado ? (Math.max(diferencaPotencial, 0) / item.freteRealizado) * 100 : 0,
      exemplosCarregadas: [...(item.exemplosCarregadas || [])]
        .sort((a, b) => Math.abs(b.diferencaPotencial) - Math.abs(a.diferencaPotencial))
        .slice(0, 10),
      exemplosGanharia: [...(item.exemplosGanharia || [])]
        .sort((a, b) => Math.abs(b.diferencaPotencial) - Math.abs(a.diferencaPotencial))
        .slice(0, 10),
    };
  }).sort((a, b) => b.economiaPotencial - a.economiaPotencial || b.ctesCarregou - a.ctesCarregou || b.ctesGanharia - a.ctesGanharia);

  const porDestino = [...porDestinoMap.values()].map((item) => ({
    ...item,
    qtdTransportadoras: item.transportadoras.size,
    qtdConcorrentesTabela: item.concorrentesTabela.size,
    transportadoras: [...item.transportadoras].sort(),
    concorrentesTabela: [...item.concorrentesTabela].sort(),
    statusCobertura: item.concorrentesTabela.size === 0
      ? 'Sem cobertura'
      : item.concorrentesTabela.size === 1
        ? 'Baixa concorrência'
        : item.concorrentesTabela.size === 2
          ? 'Concorrência limitada'
          : 'Concorrência saudável',
  })).sort((a, b) => a.qtdConcorrentesTabela - b.qtdConcorrentesTabela || b.ctes - a.ctes || a.uf.localeCompare(b.uf));

  const destinosSemTabela = porDestino.filter((item) => item.qtdConcorrentesTabela === 0);
  const destinosUmaOpcao = porDestino.filter((item) => item.qtdConcorrentesTabela === 1);
  const destinosDuasOpcoes = porDestino.filter((item) => item.qtdConcorrentesTabela === 2);

  return {
    ctes: rows.length,
    ctesSimulados,
    freteRealizado,
    freteRealizadoComTabela,
    freteGanhadorTotal,
    diferencaPotencialTotal,
    valorNF,
    peso,
    volumes,
    percentualFreteRealizado: valorNF ? (freteRealizado / valorNF) * 100 : 0,
    savingPotencial,
    percentualSavingPotencial: freteRealizadoComTabela ? (savingPotencial / freteRealizadoComTabela) * 100 : 0,
    semTabela,
    ganhoRealizado,
    aderenciaRealizada: ctesSimulados ? (ganhoRealizado / ctesSimulados) * 100 : 0,
    destinosSemTabela: destinosSemTabela.length,
    destinosUmaOpcao: destinosUmaOpcao.length,
    destinosDuasOpcoes: destinosDuasOpcoes.length,
    porTransportadora,
    simulacaoPorTransportadora,
    porDestino,
    destinosCriticos: porDestino.filter((item) => item.qtdConcorrentesTabela <= 2).slice(0, 150),
    simulacoes: simulacoes.sort((a, b) => b.saving - a.saving).slice(0, 150),
  };
}

function normalizarChaveSimulador(valor = '') {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*[/\-]\s*[A-Z]{2}\s*$/i, '')
    .replace(/[^A-Z0-9]+/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

const ORIGEM_DUQUE_CAXIAS_SIM = normalizarChaveSimulador('Duque de Caxias/RJ');
const ORIGEM_RIO_JANEIRO_SIM = normalizarChaveSimulador('Rio de Janeiro/RJ');

function expandirOrigensOperacionaisSimulador(chavesNorm = new Set()) {
  const expandido = new Set(chavesNorm || []);
  if (expandido.has(ORIGEM_DUQUE_CAXIAS_SIM)) {
    expandido.add(ORIGEM_RIO_JANEIRO_SIM);
  }
  return expandido;
}

function origensNormListaSimulador(origens = []) {
  const lista = Array.isArray(origens)
    ? origens
    : String(origens || '').split(',');
  return new Set(lista.map((origem) => normalizarChaveSimulador(origem)).filter(Boolean));
}

function origemOperacionalTabelaSimulador(origemLinha = '', filtros = {}) {
  const origemLinhaNorm = normalizarChaveSimulador(origemLinha);
  if (origemLinhaNorm !== ORIGEM_RIO_JANEIRO_SIM) return '';
  const origensTabelaNorm = origensNormListaSimulador([
    filtros.origem,
    ...(Array.isArray(filtros.origensPadraoTabela) ? filtros.origensPadraoTabela : []),
    ...(Array.isArray(filtros.origens) ? filtros.origens : []),
  ]);
  return origensTabelaNorm.has(ORIGEM_DUQUE_CAXIAS_SIM) ? 'Duque de Caxias/RJ' : '';
}

function expandirOrigensTextoOperacionaisSimulador(origens = []) {
  const saida = [];
  const vistos = new Set();
  (origens || []).forEach((origem) => {
    const texto = String(origem || '').trim();
    const chave = normalizarChaveSimulador(texto);
    if (!texto || !chave || vistos.has(chave)) return;
    vistos.add(chave);
    saida.push(texto);
  });
  if (vistos.has(ORIGEM_DUQUE_CAXIAS_SIM) && !vistos.has(ORIGEM_RIO_JANEIRO_SIM)) {
    saida.push('Rio de Janeiro/RJ');
  }
  return saida;
}

function getTipoVeiculo(row) {
  return (
    row?.tipo_veiculo ||
    row?.tipoVeiculo ||
    row?.tipo ||
    row?.veiculo ||
    ''
  ).trim() || 'Não informado';
}

function periodoRealizadoDias(rows = [], inicio = '', fim = '') {
  const datas = rows
    .map((row) => String(row.dataEmissao || '').slice(0, 10))
    .filter(Boolean)
    .sort();
  const dataInicio = inicio || datas[0];
  const dataFim = fim || datas[datas.length - 1];
  if (!dataInicio || !dataFim) return 1;
  const ini = new Date(`${dataInicio}T00:00:00`);
  const end = new Date(`${dataFim}T00:00:00`);
  const dias = Math.round((end - ini) / 86400000) + 1;
  return Math.max(Number.isFinite(dias) ? dias : 1, 1);
}

function periodoRealizadoMeses(rows = [], inicio = '', fim = '') {
  const datas = rows
    .map((row) => String(row.dataEmissao || '').slice(0, 10))
    .filter(Boolean)
    .sort();
  const dataInicio = inicio || datas[0];
  const dataFim = fim || datas[datas.length - 1];
  if (!dataInicio || !dataFim) return 1;
  const ini = new Date(`${dataInicio}T00:00:00`);
  const end = new Date(`${dataFim}T00:00:00`);
  const meses = (end.getFullYear() - ini.getFullYear()) * 12 + (end.getMonth() - ini.getMonth()) + 1;
  return Math.max(Number.isFinite(meses) ? meses : 1, 1);
}

function resolverIbgeRealizadoPorCidade(row = {}, tipo = 'destino', indice) {
  const campoIbge = tipo === 'origem' ? 'ibgeOrigem' : 'ibgeDestino';
  const atual = String(row?.[campoIbge] || '').replace(/\D/g, '').slice(0, 7);
  if (atual) return atual;

  const cidade = tipo === 'origem' ? row.cidadeOrigem : row.cidadeDestino;
  const uf = tipo === 'origem' ? row.ufOrigem : row.ufDestino;
  if (!indice || !cidade) return '';
  return resolverIbgeComRegras(
    cidade,
    uf,
    (k) => indice.porChave?.get(k) || '',
    (k) => indice.porCompacto?.get(k) || '',
  );
}

function criarRouteKeysRealizado(rows = [], canalPadrao = '') {
  const keys = new Set();
  (rows || []).forEach((row) => {
    const origem = String(row.ibgeOrigem || '').replace(/\D/g, '').slice(0, 7);
    const destino = String(row.ibgeDestino || '').replace(/\D/g, '').slice(0, 7);
    if (!origem || !destino) return;
    keys.add(`${row.canal || canalPadrao || ''}|${origem}-${destino}`);
  });
  return [...keys];
}

function montarRecorteNegociacaoRealizado(rows = []) {
  const ibgesDestino = new Set();
  const ufsDestino = new Set();
  const ibgesOrigem = new Set();
  const ufsOrigem = new Set();

  (rows || []).forEach((row) => {
    const ibgeDestino = String(row.ibgeDestino || '').replace(/\D/g, '').slice(0, 7);
    const ibgeOrigem = String(row.ibgeOrigem || '').replace(/\D/g, '').slice(0, 7);
    const ufDestino = String(row.ufDestino || '').trim().toUpperCase();
    const ufOrigem = String(row.ufOrigem || '').trim().toUpperCase();

    if (ibgeDestino) ibgesDestino.add(ibgeDestino);
    if (ibgeOrigem) ibgesOrigem.add(ibgeOrigem);
    if (/^[A-Z]{2}$/.test(ufDestino)) ufsDestino.add(ufDestino);
    if (/^[A-Z]{2}$/.test(ufOrigem)) ufsOrigem.add(ufOrigem);
  });

  return {
    ibgesDestino: [...ibgesDestino],
    ufsDestino: [...ufsDestino],
    ibgesOrigem: [...ibgesOrigem],
    ufsOrigem: [...ufsOrigem],
  };
}

function extrairOrigensCapaNegociacao(tabela = {}) {
  const origem = String(tabela?.origem || tabela?.cidade_origem || '').trim();
  const uf = String(tabela?.uf_origem || tabela?.ufOrigem || '').trim().toUpperCase();
  return valoresUnicosValidos([
    origem && uf ? `${origem}/${uf}` : '',
    origem,
  ]);
}

function extrairUfOrigemCapaNegociacao(tabela = {}) {
  const uf = String(tabela?.uf_origem || tabela?.ufOrigem || '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(uf) ? uf : '';
}

function mesclarBasesTransportadorasSimulador(bases = []) {
  const mapa = new Map();

  (bases || []).flat().filter(Boolean).forEach((transportadora) => {
    const nome = String(transportadora?.nome || '').trim();
    if (!nome) return;
    const chave = normalizarTransportadoraSimulador(nome);
    const atual = mapa.get(chave) || {
      ...transportadora,
      nome,
      origens: [],
    };

    const origemKeys = new Set((atual.origens || []).map((origem) => {
      const ibge = String(origem?.rotas?.[0]?.ibgeOrigem || origem?.ibgeOrigem || '').replace(/\D/g, '').slice(0, 7);
      return [normalizarChaveSimulador(origem?.cidade), String(origem?.canal || '').toUpperCase(), ibge].join('|');
    }));

    (transportadora.origens || []).forEach((origem) => {
      const ibge = String(origem?.rotas?.[0]?.ibgeOrigem || origem?.ibgeOrigem || '').replace(/\D/g, '').slice(0, 7);
      const chaveOrigem = [normalizarChaveSimulador(origem?.cidade), String(origem?.canal || '').toUpperCase(), ibge].join('|');
      if (!origemKeys.has(chaveOrigem)) {
        atual.origens.push(origem);
        origemKeys.add(chaveOrigem);
      }
    });

    mapa.set(chave, atual);
  });

  return [...mapa.values()].filter((item) => (item.origens || []).length);
}

function valoresUnicosValidos(lista = []) {
  const vistos = new Set();
  const saida = [];
  (lista || []).forEach((item) => {
    const texto = String(item || '').trim();
    const chave = normalizarChaveSimulador(texto);
    if (!texto || !chave || vistos.has(chave)) return;
    vistos.add(chave);
    saida.push(texto);
  });
  return saida;
}

function simularLinhaRealizadoComFallback({ baseOnline = [], row = {}, canal = '', pesoLinha = 0, nf = 0, destino = '', cidadePorIbge, gradeCanal = [], filtros = {}, indicePorDestino }) {
  const origemLinha = String(row.cidadeOrigem || '').trim();
  const ufOrigem = String(row.ufOrigem || '').trim().toUpperCase();
  const canalLinha = canal || filtros.canal || row.canal || CANAL_A_DEFINIR;
  const origemOperacionalTabela = origemOperacionalTabelaSimulador(origemLinha, filtros);

  const origensTentativa = valoresUnicosValidos([
    origemLinha,
    origemLinha && ufOrigem ? `${origemLinha}/${ufOrigem}` : '',
    origemOperacionalTabela,
    filtros.origem,
  ]);

  for (const origemTentativa of origensTentativa) {
    const resultado = simularSimples({
      transportadoras: baseOnline,
      origem: origemTentativa,
      canal: canalLinha,
      peso: pesoLinha,
      valorNF: nf,
      cubagem: cubagemRealizado(row, filtros),
      ignorarCubagem: filtros.ignorarCubagem,
      fatorCubagemPadrao: 300,
      cubagemSomenteInformada: true,
      destinoCodigo: destino,
      cidadePorIbge,
      gradeCanal,
      indicePorDestino,
    }) || [];
    if (resultado.length) return { resultado, origemUsada: origemTentativa, fallback: false };
  }

  // Fallback controlado: quando o CT-e vem com origem escrita diferente da tabela
  // ou sem IBGE de origem, simula pelo destino e depois tenta manter apenas a mesma origem textual.
  const resultadoDestino = simularSimples({
    transportadoras: baseOnline,
    origem: '',
    canal: canalLinha,
    peso: pesoLinha,
    valorNF: nf,
    cubagem: cubagemRealizado(row, filtros),
    ignorarCubagem: filtros.ignorarCubagem,
    fatorCubagemPadrao: 300,
    cubagemSomenteInformada: true,
    destinoCodigo: destino,
    cidadePorIbge,
    gradeCanal,
    indicePorDestino,
  }) || [];

  if (!resultadoDestino.length) return { resultado: [], origemUsada: origemLinha || filtros.origem || '', fallback: true };

  const origemNorm = normalizarChaveSimulador(origemLinha || filtros.origem || '');
  const origemOperacionalNorm = normalizarChaveSimulador(origemOperacionalTabela);
  const resultadoMesmaOrigem = origemNorm
    ? resultadoDestino.filter((item) => {
        const origemItemNorm = normalizarChaveSimulador(item.origem);
        return origemItemNorm === origemNorm
          || origemItemNorm.includes(origemNorm)
          || origemNorm.includes(origemItemNorm)
          || (origemOperacionalNorm && origemItemNorm === origemOperacionalNorm);
      })
    : resultadoDestino;

  return {
    resultado: resultadoMesmaOrigem.length ? resultadoMesmaOrigem : resultadoDestino,
    origemUsada: origemLinha || filtros.origem || '',
    fallback: true,
  };
}

function criarResumoRotaRealizado(row, itemSelecionada, vencedor, resultado, economiaSelecionadaVsReal, reducaoNecessaria, diferencaVencedor) {
  return {
    origem: row.cidadeOrigem || '',
    ufOrigem: row.ufOrigem || '',
    destino: row.cidadeDestino || '',
    ufDestino: row.ufDestino || '',
    ibgeDestino: row.ibgeDestino || '',
    tipo: getTipoVeiculo(row),
    ctes: 0,
    volumes: 0,
    peso: 0,
    valorNF: 0,
    freteRealizado: 0,
    freteSelecionada: 0,
    freteVencedor: 0,
    savingSelecionada: 0,
    savingTabelaSelecionadaBruto: 0,
    savingVencedor: 0,
    diferencaParaVencedor: 0,
    reducaoNecessariaSoma: 0,
    qtdComSelecionada: 0,
    qtdPerdidasSelecionada: 0,
    qtdGanhasSelecionada: 0,
    freteSelecionadaGanhadora: 0,
    freteRealizadoGanharia: 0,
    valorNFGanharia: 0,
    savingGanhasSelecionada: 0,
    qtdSemTabelaSelecionada: 0,
    qtdSemTabelaGeral: 0,
    concorrentesSoma: 0,
    vencedores: new Map(),
    exemploVencedor: vencedor?.transportadora || '',
    exemploRankingSelecionada: itemSelecionada?.ranking || '',
    exemploReducao: reducaoNecessaria,
    exemploDiferenca: diferencaVencedor,
  };
}

function finalizarResumoRotaRealizado(item) {
  const vencedores = [...item.vencedores.entries()]
    .map(([transportadora, qtd]) => ({ transportadora, qtd }))
    .sort((a, b) => b.qtd - a.qtd);

  const mediaReducao = item.qtdPerdidasSelecionada
    ? item.reducaoNecessariaSoma / item.qtdPerdidasSelecionada
    : 0;

  return {
    ...item,
    rota: `${item.origem}${item.ufOrigem ? `/${item.ufOrigem}` : ''} → ${item.destino}${item.ufDestino ? `/${item.ufDestino}` : ''}`,
    percentualFreteRealizado: item.valorNF ? (item.freteRealizado / item.valorNF) * 100 : 0,
    ticketMedioRealizado: item.ctes ? item.freteRealizado / item.ctes : 0,
    ticketMedioSelecionada: item.qtdComSelecionada ? item.freteSelecionada / item.qtdComSelecionada : 0,
    ticketMedioVencedor: item.ctes ? item.freteVencedor / item.ctes : 0,
    ticketMedioSelecionadaGanhadora: item.qtdGanhasSelecionada ? item.freteSelecionadaGanhadora / item.qtdGanhasSelecionada : 0,
    percentualFreteSelecionada: item.valorNF ? (item.freteSelecionada / item.valorNF) * 100 : 0,
    percentualFreteVencedor: item.valorNF ? (item.freteVencedor / item.valorNF) * 100 : 0,
    percentualFreteTabelaGanhadora: item.valorNFGanharia ? (item.freteSelecionadaGanhadora / item.valorNFGanharia) * 100 : 0,
    percentualSavingGanhas: item.freteRealizadoGanharia ? (item.savingGanhasSelecionada / item.freteRealizadoGanharia) * 100 : 0,
    savingTabelaSelecionadaBruto: item.savingTabelaSelecionadaBruto || 0,
    reducaoMediaNecessaria: mediaReducao,
    concorrentesMedio: item.ctes ? item.concorrentesSoma / item.ctes : 0,
    principalVencedor: vencedores[0]?.transportadora || item.exemploVencedor || '-',
    oportunidade: Math.max(item.savingSelecionada, 0) + Math.max(item.diferencaParaVencedor, 0),
    statusRotaSelecionada: item.qtdGanhasSelecionada > 0 && item.qtdPerdidasSelecionada === 0
      ? 'Ganha'
      : item.qtdGanhasSelecionada > 0
        ? 'Parcial'
        : item.qtdComSelecionada > 0
          ? 'Perdida'
          : 'Sem tabela',
    vencedores,
  };
}


function calcularPareto80Volume(rotas = []) {
  const ordenadas = [...(rotas || [])]
    .map((item) => ({ ...item, volumePareto: numeroRealizado(item.volumes) || numeroRealizado(item.ctes) }))
    .filter((item) => item.volumePareto > 0)
    .sort((a, b) => b.volumePareto - a.volumePareto || b.ctes - a.ctes || b.freteRealizado - a.freteRealizado);

  const totalVolume = ordenadas.reduce((acc, item) => acc + item.volumePareto, 0);
  let acumulado = 0;
  const selecionadas = [];
  for (const item of ordenadas) {
    if (acumulado >= totalVolume * 0.8 && selecionadas.length) break;
    acumulado += item.volumePareto;
    selecionadas.push({
      ...item,
      pctVolume: totalVolume ? (item.volumePareto / totalVolume) * 100 : 0,
      pctAcumulado: totalVolume ? (acumulado / totalVolume) * 100 : 0,
    });
  }

  const total = selecionadas.reduce((acc, item) => {
    acc.ctes += numeroRealizado(item.ctes);
    acc.volumes += numeroRealizado(item.volumes);
    acc.peso += numeroRealizado(item.peso);
    acc.valorNF += numeroRealizado(item.valorNF);
    acc.freteRealizado += numeroRealizado(item.freteRealizado);
    acc.freteSelecionada += numeroRealizado(item.freteSelecionada);
    acc.freteVencedor += numeroRealizado(item.freteVencedor);
    acc.savingSelecionada += numeroRealizado(item.savingSelecionada);
    acc.savingTabelaSelecionadaBruto += numeroRealizado(item.savingTabelaSelecionadaBruto);
    acc.savingVencedor += numeroRealizado(item.savingVencedor);
    acc.diferencaParaVencedor += numeroRealizado(item.diferencaParaVencedor);
    acc.perdidas += numeroRealizado(item.qtdPerdidasSelecionada);
    acc.reducaoSoma += numeroRealizado(item.reducaoMediaNecessaria) * numeroRealizado(item.qtdPerdidasSelecionada);
    return acc;
  }, { ctes: 0, volumes: 0, peso: 0, valorNF: 0, freteRealizado: 0, freteSelecionada: 0, freteVencedor: 0, savingSelecionada: 0, savingTabelaSelecionadaBruto: 0, savingVencedor: 0, diferencaParaVencedor: 0, perdidas: 0, reducaoSoma: 0 });

  return {
    rotas: selecionadas,
    totalVolume,
    volumeCoberto: acumulado,
    pctCoberto: totalVolume ? (acumulado / totalVolume) * 100 : 0,
    qtdRotas: selecionadas.length,
    reducaoMediaNecessaria: total.perdidas ? total.reducaoSoma / total.perdidas : 0,
    ...total,
  };
}

function gerarLaudoTextoRealizado(resumo, transportadora) {
  if (!resumo) return [];
  const linhas = [];
  linhas.push(`A transportadora ${transportadora || 'selecionada'} participou da simulação em ${resumo.ctesComTabelaSelecionada} CT-es de ${resumo.ctesAnalisados} analisados.`);
  linhas.push(`Ela ganharia ${resumo.ctesGanhariaSelecionada} CT-es (${formatPercent(resumo.aderenciaSelecionada)}) e perderia ${resumo.ctesPerdidosSelecionada} CT-es para concorrentes mais baratos.`);
  if (resumo.qtdRotasComTabelaSelecionada) {
    linhas.push(`Em rotas com tabela, ela aparece em ${resumo.qtdRotasComTabelaSelecionada} rota(s): ${resumo.qtdRotasGanhasSelecionada} ganha(s), ${resumo.qtdRotasParciaisSelecionada} parcial(is), ${resumo.qtdRotasComGanhoSelecionada} com algum CT-e ganho e ${resumo.qtdRotasPerdidasSelecionada} perdida(s).`);
  }
  if (Array.isArray(resumo.rotasGanhasDestaque) && resumo.rotasGanhasDestaque.length) {
    const rotas = resumo.rotasGanhasDestaque.map((rota) => `${rota.rota} (${rota.qtdGanhasSelecionada} CT-es, ${formatMoney(rota.freteSelecionadaGanhadora || 0)})`).join('; ');
    linhas.push(`Principais rotas ganhas: ${rotas}.`);
  }
  linhas.push(`A projeção de faturamento nos CT-es ganhos pela tabela selecionada é ${formatMoney(resumo.faturamentoSelecionadaGanhadoraMes)} por mês e ${formatMoney(resumo.faturamentoSelecionadaGanhadoraAno)} em 12 meses.`);
  linhas.push(`O saving da tabela ganhadora contra o frete realizado é ${formatMoney(resumo.savingSelecionadaVsReal)} no período, considerando somente os CT-es em que a tabela selecionada ficaria em 1º lugar.`);
  linhas.push(`Como referência de mercado, o melhor preço entre todas as tabelas geraria ${formatMoney(resumo.savingVencedorVsReal)} de saving potencial no mesmo recorte.`);
  if (Array.isArray(resumo.estadosGanhadoresDestaque) && resumo.estadosGanhadoresDestaque.length) {
    const estados = resumo.estadosGanhadoresDestaque.map((item) => `${item.uf}: ${item.ctesGanhas} CT-es e ${formatMoney(item.freteSelecionadaGanhas)}`).join('; ');
    linhas.push(`Estados com maior volume ganho: ${estados}.`);
  }
  if (Array.isArray(resumo.transportadorasPerdaDestaque) && resumo.transportadorasPerdaDestaque.length) {
    const perdas = resumo.transportadorasPerdaDestaque.map((item) => `${item.transportadora}: ${formatMoney(item.freteCedidoSelecionada || 0)} em ${Number(item.ctesCedidosSelecionada || 0).toLocaleString('pt-BR')} CT-es`).join('; ');
    linhas.push(`Transportadoras atuais com maior perda de faturamento: ${perdas}.`);
  }
  linhas.push(`Nas rotas perdidas, a redução média necessária para virar ganhadora é de ${formatPercent(resumo.reducaoMediaNecessaria)}.`);
  if (Array.isArray(resumo.rotasPerdidasDestaque) && resumo.rotasPerdidasDestaque.length) {
    const rotas = resumo.rotasPerdidasDestaque.map((rota) => `${rota.rota} (reduzir ${formatPercent(rota.reducaoMediaNecessaria)}, diferença ${formatMoney(rota.diferencaParaVencedor || 0)})`).join('; ');
    linhas.push(`Rotas críticas para negociação: ${rotas}.`);
  }
  return linhas;
}


function calcularResumoGanhasNegociacao(resultado = {}) {
  const detalhes = Array.isArray(resultado.ctesDetalhes) ? resultado.ctesDetalhes : [];
  const comTabela = detalhes.filter((item) => Number(item.freteSelecionada || 0) > 0);
  const ganhas = comTabela.filter((item) => item.statusSelecionada === 'Ganharia');
  const dias = Math.max(1, Number(resultado.dias || 1));
  const meses = Math.max(1, Number(resultado.meses || 1));

  const soma = (lista, campo) => lista.reduce((acc, item) => acc + Number(item?.[campo] || 0), 0);
  const ctesGanhas = ganhas.length;
  const ctesComTabela = comTabela.length || Number(resultado.ctesComTabelaSelecionada || 0);
  const freteRealizadoGanhas = soma(ganhas, 'freteRealizado');
  const freteTabelaGanhas = soma(ganhas, 'freteSelecionada');
  const valorNFGanhas = soma(ganhas, 'valorNF');
  const volumesGanhas = soma(ganhas, 'volumes');
  const cubagemGanhas = soma(ganhas, 'cubagem');
  const pesoGanhas = soma(ganhas, 'peso');
  const savingGanhas = Math.max(0, freteRealizadoGanhas - freteTabelaGanhas);

  return {
    ctesComTabela,
    ctesGanhas,
    ctesPerdidas: Math.max(0, ctesComTabela - ctesGanhas),
    aderencia: ctesComTabela ? (ctesGanhas / ctesComTabela) * 100 : 0,
    freteRealizadoGanhas,
    freteTabelaGanhas,
    faturamentoMes: freteTabelaGanhas / meses,
    faturamentoAno: (freteTabelaGanhas / meses) * 12,
    savingGanhas,
    savingMes: savingGanhas / meses,
    savingAno: (savingGanhas / meses) * 12,
    valorNFGanhas,
    percentualRealizadoGanhas: valorNFGanhas ? (freteRealizadoGanhas / valorNFGanhas) * 100 : 0,
    percentualTabelaGanhas: valorNFGanhas ? (freteTabelaGanhas / valorNFGanhas) * 100 : 0,
    variacaoPercentual: freteRealizadoGanhas && valorNFGanhas
      ? (((freteTabelaGanhas / valorNFGanhas) / (freteRealizadoGanhas / valorNFGanhas)) - 1) * 100
      : 0,
    cargasDia: ctesGanhas / dias,
    cargasMes: ctesGanhas / meses,
    volumesGanhas,
    volumesDia: volumesGanhas / dias,
    volumesMes: volumesGanhas / meses,
    cubagemGanhas,
    cubagemDia: cubagemGanhas / dias,
    cubagemMes: cubagemGanhas / meses,
    pesoGanhas,
    pesoDia: pesoGanhas / dias,
    pesoMes: pesoGanhas / meses,
  };
}

function calcularResumoPorEstadoRealizado(detalhes = []) {
  const porUf = new Map();

  detalhes.forEach((item) => {
    const uf = String(item.ufDestino || 'N/A').trim().toUpperCase() || 'N/A';
    const atual = porUf.get(uf) || {
      uf,
      ctes: 0,
      ctesComTabela: 0,
      ctesGanhas: 0,
      ctesPerdidas: 0,
      ctesSemTabela: 0,
      freteRealizado: 0,
      freteSelecionada: 0,
      freteSelecionadaGanhas: 0,
      freteRealizadoGanhas: 0,
      freteVencedor: 0,
      savingGanhas: 0,
      diferencaParaVencedor: 0,
      valorNF: 0,
      volumes: 0,
      peso: 0,
      cubagem: 0,
      reducaoSoma: 0,
      reducaoQtd: 0,
    };

    const freteSelecionada = Number(item.freteSelecionada || 0);
    const freteRealizado = Number(item.freteRealizado || 0);
    const ganhou = item.statusSelecionada === 'Ganharia';
    const perdeu = item.statusSelecionada === 'Perderia';

    atual.ctes += 1;
    if (freteSelecionada > 0) atual.ctesComTabela += 1;
    if (ganhou) atual.ctesGanhas += 1;
    else if (perdeu) atual.ctesPerdidas += 1;
    else atual.ctesSemTabela += 1;

    atual.freteRealizado += freteRealizado;
    atual.freteSelecionada += freteSelecionada;
    atual.freteVencedor += Number(item.freteVencedor || 0);
    atual.valorNF += Number(item.valorNF || 0);
    atual.volumes += Number(item.volumes || 0);
    atual.peso += Number(item.peso || 0);
    atual.cubagem += Number(item.cubagem || 0);
    atual.diferencaParaVencedor += Number(item.diferencaParaVencedor || 0);

    if (ganhou) {
      atual.freteSelecionadaGanhas += freteSelecionada;
      atual.freteRealizadoGanhas += freteRealizado;
      atual.savingGanhas += Math.max(freteRealizado - freteSelecionada, 0);
    }

    if (perdeu && Number(item.reducaoNecessaria || 0) > 0) {
      atual.reducaoSoma += Number(item.reducaoNecessaria || 0);
      atual.reducaoQtd += 1;
    }

    porUf.set(uf, atual);
  });

  return [...porUf.values()]
    .map((item) => ({
      ...item,
      aderencia: item.ctesComTabela ? (item.ctesGanhas / item.ctesComTabela) * 100 : 0,
      percentualFreteRealizado: item.valorNF ? (item.freteRealizado / item.valorNF) * 100 : 0,
      percentualFreteTabela: item.valorNF ? (item.freteSelecionada / item.valorNF) * 100 : 0,
      reducaoMediaNecessaria: item.reducaoQtd ? item.reducaoSoma / item.reducaoQtd : 0,
    }))
    .sort((a, b) => b.freteSelecionadaGanhas - a.freteSelecionadaGanhas || b.ctesGanhas - a.ctesGanhas || a.uf.localeCompare(b.uf, 'pt-BR'));
}

function criarResumoUfRealizado(uf) {
  return {
    uf,
    ctes: 0,
    ctesComTabela: 0,
    ctesGanhas: 0,
    ctesPerdidas: 0,
    ctesSemTabela: 0,
    freteRealizado: 0,
    freteSelecionada: 0,
    freteSelecionadaGanhas: 0,
    freteRealizadoGanhas: 0,
    freteVencedor: 0,
    savingGanhas: 0,
    diferencaParaVencedor: 0,
    valorNF: 0,
    volumes: 0,
    peso: 0,
    cubagem: 0,
    reducaoSoma: 0,
    reducaoQtd: 0,
  };
}

function finalizarResumoUfRealizado(item = {}) {
  return {
    ...item,
    aderencia: item.ctesComTabela ? (item.ctesGanhas / item.ctesComTabela) * 100 : 0,
    percentualFreteRealizado: item.valorNF ? (item.freteRealizado / item.valorNF) * 100 : 0,
    percentualFreteTabela: item.valorNF ? (item.freteSelecionada / item.valorNF) * 100 : 0,
    reducaoMediaNecessaria: item.reducaoQtd ? item.reducaoSoma / item.reducaoQtd : 0,
  };
}

const MARGEM_OPERACIONAL_VEICULO_SIM = 0.9;

const VEICULOS_OPERACIONAIS_SIM = [
  {
    tipo: 'Fiorino / utilitário leve',
    cubagemMin: 3,
    cubagemRef: 4,
    pesoMin: 500,
    pesoRef: 700,
    uso: 'Coleta pequena, e-commerce, volumes leves',
  },
  {
    tipo: 'HR / Kia Bongo / VUC pequeno',
    cubagemMin: 8,
    cubagemRef: 12,
    pesoMin: 1000,
    pesoRef: 1500,
    uso: 'Coletas urbanas pequenas/médias',
  },
  {
    tipo: 'Van / Sprinter / Master',
    cubagemMin: 10,
    cubagemRef: 15,
    pesoMin: 1200,
    pesoRef: 1800,
    uso: 'Fracionado leve, coleta expressa',
  },
  {
    tipo: 'VUC / 3/4',
    cubagemMin: 18,
    cubagemRef: 25,
    pesoMin: 2000,
    pesoRef: 3500,
    uso: 'Coleta urbana, restrição de cidade, fracionado médio',
  },
  {
    tipo: 'Toco',
    cubagemMin: 35,
    cubagemRef: 45,
    pesoMin: 5000,
    pesoRef: 7000,
    uso: 'Coletas maiores e transferência curta',
  },
  {
    tipo: 'Truck',
    cubagemMin: 50,
    cubagemRef: 60,
    pesoMin: 10000,
    pesoRef: 14000,
    uso: 'Coletas grandes, fracionado pesado, filial/CD',
  },
  {
    tipo: 'Bitruck',
    cubagemMin: 60,
    cubagemRef: 70,
    pesoMin: 16000,
    pesoRef: 18000,
    uso: 'Alto peso com cubagem média',
  },
  {
    tipo: 'Carreta simples / sider / baú',
    cubagemMin: 90,
    cubagemRef: 100,
    pesoMin: 24000,
    pesoRef: 28000,
    uso: 'Transferência, grandes coletas, lotação',
  },
  {
    tipo: 'Carreta LS / Vanderleia',
    cubagemMin: 95,
    cubagemRef: 105,
    pesoMin: 28000,
    pesoRef: 32000,
    uso: 'Transferência pesada / lotação',
  },
  {
    tipo: 'Rodotrem / Bitrem',
    cubagemMin: 110,
    cubagemRef: 140,
    pesoMin: 38000,
    pesoRef: 45000,
    uso: 'Transferência de alto volume/peso',
  },
];

function formatNumeroOperacionalSim(value, casas = 1) {
  return Number(value || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: casas,
    maximumFractionDigits: casas,
  });
}

function calcularIndicadorVeiculoOperacionalSim({ cubagemDia = 0, pesoDia = 0 } = {}) {
  const cubagem = Math.max(0, numeroRealizado(cubagemDia));
  const peso = Math.max(0, numeroRealizado(pesoDia));

  if (!cubagem && !peso) {
    return {
      semDados: true,
      cubagemDia: cubagem,
      pesoDia: peso,
      veiculo: VEICULOS_OPERACIONAIS_SIM[0],
      veiculoMinimo: VEICULOS_OPERACIONAIS_SIM[0],
      ocupacaoOperacional: 0,
      ocupacaoFisica: 0,
      qtdVeiculos: 1,
      fatorLimitante: 'cubagem',
      alerta: 'Sem cubagem/peso suficiente para sugerir veículo.',
    };
  }

  const atendeCapacidadeFisica = (veiculo) => cubagem <= veiculo.cubagemRef && peso <= veiculo.pesoRef;
  const atendeCapacidadeOperacional = (veiculo) => (
    cubagem <= veiculo.cubagemRef * MARGEM_OPERACIONAL_VEICULO_SIM
    && peso <= veiculo.pesoRef * MARGEM_OPERACIONAL_VEICULO_SIM
  );

  const veiculoMinimo = VEICULOS_OPERACIONAIS_SIM.find(atendeCapacidadeFisica) || VEICULOS_OPERACIONAIS_SIM[VEICULOS_OPERACIONAIS_SIM.length - 1];
  const veiculoComFolga = VEICULOS_OPERACIONAIS_SIM.find(atendeCapacidadeOperacional) || VEICULOS_OPERACIONAIS_SIM[VEICULOS_OPERACIONAIS_SIM.length - 1];
  const cargaAcimaMaiorVeiculo = !VEICULOS_OPERACIONAIS_SIM.some(atendeCapacidadeOperacional);
  const veiculo = cargaAcimaMaiorVeiculo ? VEICULOS_OPERACIONAIS_SIM[VEICULOS_OPERACIONAIS_SIM.length - 1] : veiculoComFolga;

  const ocupacaoCubagemFisica = veiculo.cubagemRef ? cubagem / veiculo.cubagemRef : 0;
  const ocupacaoPesoFisica = veiculo.pesoRef ? peso / veiculo.pesoRef : 0;
  const ocupacaoFisica = Math.max(ocupacaoCubagemFisica, ocupacaoPesoFisica);
  const qtdVeiculos = Math.max(1, Math.ceil(ocupacaoFisica));
  const capacidadeCubagemOperacional = veiculo.cubagemRef * MARGEM_OPERACIONAL_VEICULO_SIM * qtdVeiculos;
  const capacidadePesoOperacional = veiculo.pesoRef * MARGEM_OPERACIONAL_VEICULO_SIM * qtdVeiculos;
  const ocupacaoCubagemOperacional = capacidadeCubagemOperacional ? cubagem / capacidadeCubagemOperacional : 0;
  const ocupacaoPesoOperacional = capacidadePesoOperacional ? peso / capacidadePesoOperacional : 0;
  const ocupacaoOperacional = Math.max(ocupacaoCubagemOperacional, ocupacaoPesoOperacional);
  const fatorLimitante = ocupacaoCubagemOperacional >= ocupacaoPesoOperacional ? 'cubagem' : 'peso';
  const minimoNoLimite = veiculoMinimo.tipo !== veiculo.tipo;

  let alerta = 'Capacidade adequada com folga operacional.';
  if (cargaAcimaMaiorVeiculo && qtdVeiculos > 1) {
    alerta = `Demanda acima de 1 veículo; estimar ${qtdVeiculos} veículo(s)/dia.`;
  } else if (minimoNoLimite) {
    alerta = `${veiculoMinimo.tipo} comporta, mas fica acima da folga operacional; recomendado subir para ${veiculo.tipo}.`;
  } else if (ocupacaoOperacional >= 0.9) {
    alerta = 'Ocupação alta; acompanhar peso, cubagem e janela de coleta.';
  }

  return {
    semDados: false,
    cubagemDia: cubagem,
    pesoDia: peso,
    veiculo,
    veiculoMinimo,
    veiculoComFolga: veiculo,
    ocupacaoOperacional,
    ocupacaoFisica,
    ocupacaoCubagemOperacional,
    ocupacaoPesoOperacional,
    qtdVeiculos,
    fatorLimitante,
    minimoNoLimite,
    alerta,
    margemOperacional: MARGEM_OPERACIONAL_VEICULO_SIM,
  };
}


function getTipoIlustracaoVeiculoSim(tipo = '') {
  const nome = String(tipo || '').toLowerCase();
  if (nome.includes('fiorino') || nome.includes('utilitário')) return 'fiorino';
  if (nome.includes('bongo') || nome.includes('hr') || nome.includes('vuc pequeno')) return 'vucPequeno';
  if (nome.includes('van') || nome.includes('sprinter') || nome.includes('master')) return 'van';
  if (nome.includes('vuc') || nome.includes('3/4')) return 'vuc';
  if (nome.includes('toco')) return 'toco';
  if (nome.includes('bitruck')) return 'bitruck';
  if (nome.includes('truck')) return 'truck';
  if (nome.includes('rodotrem') || nome.includes('bitrem')) return 'rodotrem';
  if (nome.includes('ls') || nome.includes('vanderleia')) return 'carretaLs';
  if (nome.includes('carreta')) return 'carreta';
  return 'truck';
}

function VeiculoOcupacaoIlustracaoSim({ tipo = '', ocupacaoPercentual = 0 }) {
  const ilustracao = getTipoIlustracaoVeiculoSim(tipo);
  const fill = Math.max(0, Math.min(100, ocupacaoPercentual));
  const fillColor = fill >= 90 ? '#fb923c' : fill >= 70 ? '#34d399' : '#60a5fa';
  const stroke = '#bfdbfe';
  const baseFill = '#eff6ff';
  const cabFill = '#e0f2fe';
  const glassFill = '#f8fafc';
  const wheelFill = '#0f172a';
  const wheelInner = '#f8fafc';

  const renderWheel = (cx, cy = 68, r = 9) => (
    <g key={`wheel-${cx}-${cy}-${r}`}>
      <circle cx={cx} cy={cy} r={r} fill={wheelFill} />
      <circle cx={cx} cy={cy} r={Math.max(3, r * 0.44)} fill={wheelInner} />
    </g>
  );

  const renderCargo = (x, y, width, height, rx = 6) => {
    const fillWidth = Math.max(0, Math.min(width - 4, (width - 4) * (fill / 100)));
    return (
      <>
        <rect x={x} y={y} width={width} height={height} rx={rx} fill={baseFill} stroke={stroke} strokeWidth="2" />
        <rect x={x + 2} y={y + 2} width={fillWidth} height={Math.max(0, height - 4)} rx={Math.max(4, rx - 2)} fill={fillColor} opacity="0.9" />
      </>
    );
  };

  const desenhos = {
    fiorino: (
      <>
        <path d="M18 53c0-10 8-18 18-18h84c15 0 24 6 30 14l13 1c5 0 9 4 9 9v6H18v-12Z" fill={baseFill} stroke={stroke} strokeWidth="2" />
        <rect x="30" y="39" width="92" height="22" rx="8" fill={baseFill} stroke={stroke} strokeWidth="2" />
        <rect x="32" y="41" width={Math.max(0, 88 * (fill / 100))} height="18" rx="6" fill={fillColor} opacity="0.9" />
        <path d="M120 39h18c10 0 16 6 21 14h-39V39Z" fill={cabFill} stroke={stroke} strokeWidth="2" />
        <path d="M132 42h10c6 0 10 4 13 9h-23V42Z" fill={glassFill} stroke={stroke} strokeWidth="1.5" />
        {renderWheel(52, 66, 8)}
        {renderWheel(136, 66, 8)}
        <line x1="22" y1="64" x2="168" y2="64" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
    vucPequeno: (
      <>
        {renderCargo(18, 28, 92, 34, 8)}
        <path d="M110 38h22l18 16v8h-40V38Z" fill={cabFill} stroke={stroke} strokeWidth="2" />
        <path d="M123 41h8l11 10h-19V41Z" fill={glassFill} stroke={stroke} strokeWidth="1.5" />
        {renderWheel(40)}
        {renderWheel(116)}
        <line x1="18" y1="66" x2="150" y2="66" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
    van: (
      <>
        <path d="M20 54c0-12 9-22 21-22h86c13 0 22 5 31 15h16v18H20V54Z" fill={baseFill} stroke={stroke} strokeWidth="2" />
        <rect x="34" y="36" width="96" height="24" rx="8" fill="none" stroke={stroke} strokeWidth="2" />
        <rect x="36" y="38" width={Math.max(0, 92 * (fill / 100))} height="20" rx="6" fill={fillColor} opacity="0.9" />
        <path d="M128 37h14c8 0 14 4 19 10h-33V37Z" fill={cabFill} stroke={stroke} strokeWidth="2" />
        <path d="M139 40h8c5 0 9 3 12 7h-20V40Z" fill={glassFill} stroke={stroke} strokeWidth="1.5" />
        {renderWheel(56, 67, 8)}
        {renderWheel(138, 67, 8)}
        <line x1="22" y1="65" x2="174" y2="65" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
    vuc: (
      <>
        {renderCargo(14, 24, 108, 38, 8)}
        <path d="M122 35h24l18 19v8h-42V35Z" fill={cabFill} stroke={stroke} strokeWidth="2" />
        <path d="M136 39h8l11 11h-19V39Z" fill={glassFill} stroke={stroke} strokeWidth="1.5" />
        {renderWheel(38)}
        {renderWheel(132)}
        <line x1="14" y1="66" x2="164" y2="66" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
    toco: (
      <>
        {renderCargo(10, 24, 124, 38, 8)}
        <path d="M134 35h25l18 19v8h-43V35Z" fill={cabFill} stroke={stroke} strokeWidth="2" />
        <path d="M149 39h8l11 11h-19V39Z" fill={glassFill} stroke={stroke} strokeWidth="1.5" />
        {renderWheel(36)}
        {renderWheel(96)}
        {renderWheel(144)}
        <line x1="12" y1="66" x2="176" y2="66" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
    truck: (
      <>
        {renderCargo(8, 23, 138, 39, 8)}
        <path d="M146 34h26l19 20v8h-45V34Z" fill={cabFill} stroke={stroke} strokeWidth="2" />
        <path d="M162 38h8l12 12h-20V38Z" fill={glassFill} stroke={stroke} strokeWidth="1.5" />
        {renderWheel(34)}
        {renderWheel(96)}
        {renderWheel(144)}
        {renderWheel(176)}
        <line x1="10" y1="66" x2="190" y2="66" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
    bitruck: (
      <>
        {renderCargo(6, 23, 148, 39, 8)}
        <path d="M154 34h24l18 20v8h-42V34Z" fill={cabFill} stroke={stroke} strokeWidth="2" />
        <path d="M168 38h7l11 12h-18V38Z" fill={glassFill} stroke={stroke} strokeWidth="1.5" />
        {renderWheel(30)}
        {renderWheel(84)}
        {renderWheel(122)}
        {renderWheel(156)}
        {renderWheel(181)}
        <line x1="8" y1="66" x2="196" y2="66" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
    carreta: (
      <>
        {renderCargo(8, 24, 152, 38, 8)}
        <path d="M160 35h22l16 19v8h-38V35Z" fill={cabFill} stroke={stroke} strokeWidth="2" />
        <path d="M172 39h7l10 11h-17V39Z" fill={glassFill} stroke={stroke} strokeWidth="1.5" />
        {renderWheel(36)}
        {renderWheel(98)}
        {renderWheel(132)}
        {renderWheel(162)}
        {renderWheel(184)}
        <line x1="10" y1="66" x2="198" y2="66" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
    carretaLs: (
      <>
        {renderCargo(4, 24, 164, 38, 8)}
        <path d="M168 35h20l16 19v8h-36V35Z" fill={cabFill} stroke={stroke} strokeWidth="2" />
        <path d="M179 39h6l10 11h-16V39Z" fill={glassFill} stroke={stroke} strokeWidth="1.5" />
        {renderWheel(32)}
        {renderWheel(90)}
        {renderWheel(122)}
        {renderWheel(152)}
        {renderWheel(176)}
        <line x1="8" y1="66" x2="202" y2="66" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
    rodotrem: (
      <>
        {renderCargo(4, 24, 86, 38, 8)}
        {renderCargo(100, 24, 78, 38, 8)}
        <path d="M178 35h20l16 19v8h-36V35Z" fill={cabFill} stroke={stroke} strokeWidth="2" />
        <path d="M189 39h6l10 11h-16V39Z" fill={glassFill} stroke={stroke} strokeWidth="1.5" />
        <circle cx="94" cy="56" r="3" fill="#94a3b8" />
        {renderWheel(28)}
        {renderWheel(66)}
        {renderWheel(112)}
        {renderWheel(146)}
        {renderWheel(182)}
        {renderWheel(201)}
        <line x1="6" y1="66" x2="214" y2="66" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
  };

  return (
    <svg viewBox="0 0 220 88" role="img" aria-label={`Ocupação estimada do veículo ${tipo || 'selecionado'}`} style={{ width: '100%', maxWidth: 190 }}>
      {desenhos[ilustracao] || desenhos.truck}
    </svg>
  );
}

function VeiculoOcupacaoCard({ cubagemDia = 0, pesoDia = 0, titulo = 'Veículo sugerido' }) {
  const indicador = calcularIndicadorVeiculoOperacionalSim({ cubagemDia, pesoDia });
  const ocupacaoPercentual = indicador.ocupacaoOperacional * 100;
  const faixaCubagem = `${formatNumeroOperacionalSim(indicador.veiculo.cubagemMin, 0)} a ${formatNumeroOperacionalSim(indicador.veiculo.cubagemRef, 0)} m³`;
  const faixaPeso = `${formatNumeroOperacionalSim(indicador.veiculo.pesoMin, 0)} a ${formatNumeroOperacionalSim(indicador.veiculo.pesoRef, 0)} kg`;
  const badgeBg = indicador.semDados ? '#f8fafc' : indicador.ocupacaoOperacional >= 0.9 ? '#fff7ed' : indicador.ocupacaoOperacional >= 0.7 ? '#ecfdf5' : '#eff6ff';
  const badgeColor = indicador.semDados ? '#64748b' : indicador.ocupacaoOperacional >= 0.9 ? '#c2410c' : indicador.ocupacaoOperacional >= 0.7 ? '#047857' : '#1d4ed8';

  return (
    <div className="summary-card" style={{ gridColumn: 'span 2', minWidth: 260, alignItems: 'stretch', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
        <div>
          <span>{titulo}</span>
          <strong style={{ fontSize: '1rem', lineHeight: 1.15 }}>{indicador.veiculo.tipo}</strong>
        </div>
        <div style={{ padding: '4px 8px', borderRadius: 999, background: badgeBg, color: badgeColor, fontSize: '0.72rem', fontWeight: 800, whiteSpace: 'nowrap' }}>
          {formatPercent(ocupacaoPercentual)} ocupado
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '170px minmax(0, 1fr)', gap: 12, alignItems: 'center' }}>
        <VeiculoOcupacaoIlustracaoSim tipo={indicador.veiculo.tipo} ocupacaoPercentual={ocupacaoPercentual} />

        <small style={{ display: 'grid', gap: 4 }}>
          <span>Cubagem/dia: <strong>{formatNumeroOperacionalSim(indicador.cubagemDia, 2)} m³</strong></span>
          <span>Peso/dia: <strong>{formatNumeroOperacionalSim(indicador.pesoDia, 0)} kg</strong></span>
          <span>Referência: <strong>{faixaCubagem} • {faixaPeso}</strong></span>
          {indicador.qtdVeiculos > 1 && <span>Necessidade: <strong>{indicador.qtdVeiculos} veículo(s)/dia</strong></span>}
          <span>Limitante: <strong>{indicador.fatorLimitante === 'peso' ? 'peso' : 'cubagem'}</strong></span>
        </small>
      </div>

      <small style={{ color: badgeColor }}>
        {indicador.alerta}
        {indicador.minimoNoLimite ? ` Menor veículo físico: ${indicador.veiculoMinimo.tipo}.` : ''}
      </small>
      <small>Uso comum: {indicador.veiculo.uso}</small>
    </div>
  );
}

const CAMPOS_SOMA_RESULTADO_SALVO = [
  'ctesAnalisados', 'ctesSimulados', 'ctesComTabelaSelecionada', 'ctesGanhariaSelecionada',
  'ctesPerdidosSelecionada', 'ctesSemTabelaSelecionada', 'ctesSemTabelaGeral', 'freteRealizado',
  'freteRealizadoComTabelaSelecionada', 'freteSelecionada', 'freteVencedor', 'valorNF',
  'valorNFComTabelaSelecionada', 'peso', 'volumes', 'cubagemTotal', 'pesoComTabelaSelecionada',
  'volumesComTabelaSelecionada', 'cubagemComTabelaSelecionada', 'linhasComTracking',
  'savingSelecionadaVsReal', 'savingTabelaSelecionadaVsRealBruto', 'savingVencedorVsReal',
  'freteRealizadoGanhariaSelecionada', 'freteSelecionadaGanhadora', 'valorNFGanhariaSelecionada',
  'pesoGanhariaSelecionada', 'volumesGanhariaSelecionada', 'cubagemGanhariaSelecionada',
  'ctesRetidosSelecionada', 'freteRealizadoRetidoSelecionada', 'freteTabelaAtualPropriaRetida', 'freteSelecionadaRetida',
  'valorNFRetidoSelecionada', 'pesoRetidoSelecionada', 'volumesRetidosSelecionada', 'cubagemRetidaSelecionada',
  'diferencaSelecionadaVsVencedor', 'ctesCapturadosDeOutras', 'freteCapturadoRealizado',
  'freteCapturadoTabela', 'valorNFCapturado', 'pesoCapturado', 'volumesCapturados', 'cubagemCapturada',
  'ctesVencedorVsRealizado', 'ctesPerdedorVsRealizado',
  'pedidosGanhariaSelecionada', 'pedidosRetidosSelecionada', 'pedidosCapturadosDeOutras',
  'pedidosComTabelaSelecionada',
];

function numeroConsolidacaoRealizado(value) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n : 0;
}

function mergePorChaveConsolidacao(lista = [], chaveFn = () => '', limite = 300) {
  const map = new Map();
  (lista || []).forEach((item = {}) => {
    const chave = chaveFn(item) || JSON.stringify(item).slice(0, 120);
    const atual = map.get(chave) || { ...item };
    Object.entries(item).forEach(([campo, valor]) => {
      if (typeof valor === 'number') atual[campo] = numeroConsolidacaoRealizado(atual[campo]) + valor;
      else if (atual[campo] === undefined || atual[campo] === null || atual[campo] === '') atual[campo] = valor;
    });
    map.set(chave, atual);
  });
  return [...map.values()].slice(0, limite);
}

function consolidarRotasCotacaoRealizado(resultados = []) {
  const camposSoma = [
    'ctes', 'ctesSemCalculo', 'ctesComCalculo', 'ctesGanharia', 'ctesPerderia',
    'valorNF', 'peso', 'volumes', 'freteRealizado', 'freteTabela', 'freteTabelaLaudo',
    'freteTabelaGanharia', 'freteTabelaGanhariaLaudo', 'freteRealizadoPerderia',
    'reducaoNecessariaSoma', 'reducaoNecessariaLaudoSoma', 'volumesGanharia', 'pesoGanharia',
  ];
  const map = new Map();

  (resultados || []).flatMap((item) => item.rotasCotacao || []).forEach((rota = {}) => {
    const nomeRota = String(rota.nome || rota.rota || 'Sem rota/cotacao').trim() || 'Sem rota/cotacao';
    const faixaRota = String(rota.faixaPeso || rota.faixa || '').trim();
    const chave = chaveRotaFaixaLaudo(nomeRota, faixaRota);
    const atual = map.get(chave) || {
      nome: nomeRota,
      chave,
      faixaPeso: faixaRota,
      itensAmostra: [],
    };

    camposSoma.forEach((campo) => {
      atual[campo] = numeroConsolidacaoRealizado(atual[campo]) + numeroConsolidacaoRealizado(rota[campo]);
    });

    if (Array.isArray(rota.itensAmostra) && atual.itensAmostra.length < MAX_ITENS_AMOSTRA_POR_ROTA) {
      atual.itensAmostra.push(...rota.itensAmostra.slice(0, MAX_ITENS_AMOSTRA_POR_ROTA - atual.itensAmostra.length));
    }

    map.set(chave, atual);
  });

  return [...map.values()].map((item) => {
    const ctesComCalculo = Math.max(0, numeroConsolidacaoRealizado(item.ctes) - numeroConsolidacaoRealizado(item.ctesSemCalculo));
    return {
      ...item,
      ctesComCalculo,
      percentualFreteRealizado: item.valorNF ? (item.freteRealizado / item.valorNF) * 100 : 0,
      percentualFreteSelecionada: item.valorNF ? (item.freteTabela / item.valorNF) * 100 : 0,
      percentualFreteSelecionadaLaudo: item.valorNF ? (numeroConsolidacaoRealizado(item.freteTabelaLaudo || item.freteTabela) / item.valorNF) * 100 : 0,
      reducaoMediaNecessaria: item.ctesPerderia ? item.reducaoNecessariaSoma / item.ctesPerderia : 0,
      reducaoMediaNecessariaLaudo: item.ctesPerderia ? numeroConsolidacaoRealizado(item.reducaoNecessariaLaudoSoma || item.reducaoNecessariaSoma) / item.ctesPerderia : 0,
    };
  }).sort((a, b) => numeroConsolidacaoRealizado(b.ctes) - numeroConsolidacaoRealizado(a.ctes));
}

function consolidarResultadosRealizadoSalvos(analises = []) {
  const ordenadas = [...(analises || [])].sort((a, b) => String(a.periodo_inicio || '').localeCompare(String(b.periodo_inicio || '')));
  const resultados = ordenadas.map((item) => item.resultado || {}).filter(Boolean);
  if (!resultados.length) throw new Error('Nenhum resultado salvo para unificar.');

  const base = { ...resultados[0] };
  base.gerencialReajuste = consolidarGerenciaisReajuste(resultados.map(r => r.gerencialReajuste));
  CAMPOS_SOMA_RESULTADO_SALVO.forEach((campo) => {
    base[campo] = resultados.reduce((acc, item) => acc + numeroConsolidacaoRealizado(item[campo]), 0);
  });

  const inicio = ordenadas.map((item) => item.periodo_inicio).filter(Boolean).sort()[0] || base.filtros?.inicio || '';
  const fim = ordenadas.map((item) => item.periodo_fim).filter(Boolean).sort().slice(-1)[0] || base.filtros?.fim || '';
  base.dias = periodoRealizadoDias([], inicio, fim);
  base.meses = periodoRealizadoMeses([], inicio, fim);
  base.filtros = {
    ...(base.filtros || {}),
    inicio,
    fim,
    competencia: ordenadas[0]?.competencia || base.filtros?.competencia || '',
    consolidadoDeParcelas: ordenadas.length,
    parcelasIds: ordenadas.map((item) => item.id),
  };

  base.aderenciaSelecionada = base.ctesComTabelaSelecionada ? (base.ctesGanhariaSelecionada / base.ctesComTabelaSelecionada) * 100 : 0;
  base.faturamentoSelecionadaMes = base.meses ? base.freteSelecionada / base.meses : base.freteSelecionada;
  base.faturamentoSelecionadaAno = base.faturamentoSelecionadaMes * 12;
  base.faturamentoSelecionadaGanhadoraMes = base.meses ? base.freteSelecionadaGanhadora / base.meses : base.freteSelecionadaGanhadora;
  base.faturamentoSelecionadaGanhadoraAno = base.faturamentoSelecionadaGanhadoraMes * 12;
  base.savingSelecionadaVsRealMes = base.meses ? base.savingSelecionadaVsReal / base.meses : base.savingSelecionadaVsReal;
  base.savingSelecionadaVsRealAno = base.savingSelecionadaVsRealMes * 12;
  base.faturamentoProjetadoNegociacao = base.freteSelecionadaRetida + base.freteCapturadoTabela;
  base.faturamentoProjetadoNegociacaoMes = base.meses ? base.faturamentoProjetadoNegociacao / base.meses : base.faturamentoProjetadoNegociacao;
  base.faturamentoProjetadoNegociacaoAno = base.faturamentoProjetadoNegociacaoMes * 12;
  base.savingProjetadoNegociacao = Math.max((base.freteRealizadoRetidoSelecionada + base.freteCapturadoRealizado) - base.faturamentoProjetadoNegociacao, 0);
  base.savingProjetadoNegociacaoMes = base.meses ? base.savingProjetadoNegociacao / base.meses : base.savingProjetadoNegociacao;
  base.savingProjetadoNegociacaoAno = base.savingProjetadoNegociacaoMes * 12;
  base.impacto_valor = base.freteSelecionadaRetida - base.freteRealizadoRetidoSelecionada;
  base.impacto_percentual = base.freteRealizadoRetidoSelecionada ? (base.impacto_valor / base.freteRealizadoRetidoSelecionada) * 100 : 0;
  base.impacto_mensal = base.meses ? base.impacto_valor / base.meses : base.impacto_valor;
  base.impacto_anual = base.impacto_mensal * 12;
  base.percentualFreteRealizado = base.valorNF ? (base.freteRealizado / base.valorNF) * 100 : 0;
  base.percentualFreteRealizadoComTabela = base.valorNFComTabelaSelecionada ? (base.freteRealizadoComTabelaSelecionada / base.valorNFComTabelaSelecionada) * 100 : 0;
  base.percentualFreteSelecionadaComTabela = base.valorNFComTabelaSelecionada ? (base.freteSelecionada / base.valorNFComTabelaSelecionada) * 100 : 0;
  base.percentualFreteRealizadoGanharia = base.valorNFGanhariaSelecionada ? (base.freteRealizadoGanhariaSelecionada / base.valorNFGanhariaSelecionada) * 100 : 0;
  base.percentualFreteTabelaGanharia = base.valorNFGanhariaSelecionada ? (base.freteSelecionadaGanhadora / base.valorNFGanhariaSelecionada) * 100 : 0;
  base.variacaoPercentualFreteGanharia = base.percentualFreteRealizadoGanharia ? ((base.percentualFreteTabelaGanharia / base.percentualFreteRealizadoGanharia) - 1) * 100 : 0;
  base.variacaoPercentualFreteComTabela = base.percentualFreteRealizadoComTabela ? ((base.percentualFreteSelecionadaComTabela / base.percentualFreteRealizadoComTabela) - 1) * 100 : 0;
  base.cargasDia = base.dias ? base.ctesAnalisados / base.dias : 0;
  base.volumesDia = base.dias ? base.volumes / base.dias : 0;
  base.freteRealizadoMes = base.meses ? base.freteRealizado / base.meses : base.freteRealizado;
  base.freteRealizadoAno = base.freteRealizadoMes * 12;
  base.analiseReajuste = {
    ...(base.analiseReajuste || {}),
    impactoProprio: {
      ...((base.analiseReajuste || {}).impactoProprio || {}),
      valorAtual: base.freteRealizadoRetidoSelecionada,
      valorNovo: base.freteSelecionadaRetida,
      impactoValor: base.impacto_valor,
      impactoPercentual: base.impacto_percentual,
      impactoMensal: base.impacto_mensal,
      impactoAnual: base.impacto_anual,
      ctesAtual: base.ctesRetidosSelecionada,
      valorNFAtual: base.valorNFRetidoSelecionada,
      pesoAtual: base.pesoRetidoSelecionada,
      volumesAtual: base.volumesRetidosSelecionada,
      cubagemAtual: base.cubagemRetidaSelecionada,
    },
    capturaRealizado: {
      ...((base.analiseReajuste || {}).capturaRealizado || {}),
      ctesCapturados: base.ctesCapturadosDeOutras,
      freteRealCapturado: base.freteCapturadoRealizado,
      freteNovaTabela: base.freteCapturadoTabela,
      volumesCapturados: base.volumesCapturados,
    },
  };

  base.rotas = mergePorChaveConsolidacao(resultados.flatMap((item) => item.rotas || []), (item) => [item.origem, item.ufOrigem, item.destino, item.ufDestino, item.tipoVeiculo].join('|'), 500)
    .sort((a, b) => numeroConsolidacaoRealizado(b.savingSelecionada) - numeroConsolidacaoRealizado(a.savingSelecionada) || numeroConsolidacaoRealizado(b.ctes) - numeroConsolidacaoRealizado(a.ctes));
  base.porTransportadoraReal = mergePorChaveConsolidacao(resultados.flatMap((item) => item.porTransportadoraReal || []), (item) => item.transportadora, 300)
    .sort((a, b) => numeroConsolidacaoRealizado(b.frete) - numeroConsolidacaoRealizado(a.frete));
  base.impactoTransportadoras = mergePorChaveConsolidacao(resultados.flatMap((item) => item.impactoTransportadoras || []), (item) => item.transportadora, 300)
    .sort((a, b) => numeroConsolidacaoRealizado(b.freteCedidoSelecionada) - numeroConsolidacaoRealizado(a.freteCedidoSelecionada));
  base.rotasCotacao = consolidarRotasCotacaoRealizado(resultados);
  base.ctesDetalhes = resultados.flatMap((item) => item.ctesDetalhes || []).slice(0, MAX_CTES_DETALHES_REALIZADO);
  const ctesAjusteRotaExcelUnificados = resultados.flatMap((item) => item.ctesAjusteRotaExcel || []);
  base.ctesAjusteRotaExcel = ctesAjusteRotaExcelUnificados.slice(0, MAX_CTES_DETALHES_REALIZADO);
  base.ctesAjusteRotaExcelTotal = ctesAjusteRotaExcelUnificados.length;
  base.ctesAjusteRotaExcelLimitados = ctesAjusteRotaExcelUnificados.length > base.ctesAjusteRotaExcel.length;
  base.ctesDetalhesTotal = base.ctesAnalisados;
  base.ctesDetalhesLimitados = base.ctesAnalisados > base.ctesDetalhes.length;
  base.ctesDetalhesLimite = MAX_CTES_DETALHES_REALIZADO;
  base.laudo = gerarLaudoTextoRealizado(base, base.filtros?.transportadora || '');

  return base;
}

// Campos escalares acumulados durante a simulação do realizado. A lista é usada
// para criar/transportar o estado entre parcelas (modo "dividir simulação").
const CAMPOS_ESCALARES_SIMULACAO_REALIZADO = [
  'ctesAnalisados', 'ctesSimulados', 'ctesComTabelaSelecionada', 'ctesGanhariaSelecionada',
  'ctesPerdidosSelecionada', 'ctesSemTabelaSelecionada', 'ctesSemTabelaGeral', 'freteRealizado',
  'freteRealizadoComTabelaSelecionada', 'freteSelecionada', 'freteVencedor', 'valorNF',
  'valorNFComTabelaSelecionada', 'peso', 'volumes', 'cubagemTotal', 'pesoComTabelaSelecionada',
  'volumesComTabelaSelecionada', 'cubagemComTabelaSelecionada', 'linhasComTracking',
  'savingSelecionadaVsReal', 'savingTabelaSelecionadaVsRealBruto', 'savingVencedorVsReal',
  'freteRealizadoGanhariaSelecionada', 'freteSelecionadaGanhadora', 'valorNFGanhariaSelecionada',
  'pesoGanhariaSelecionada', 'volumesGanhariaSelecionada', 'cubagemGanhariaSelecionada',
  'ctesRetidosSelecionada', 'freteRealizadoRetidoSelecionada', 'freteTabelaAtualPropriaRetida', 'freteSelecionadaRetida',
  'valorNFRetidoSelecionada', 'pesoRetidoSelecionada', 'volumesRetidosSelecionada', 'cubagemRetidaSelecionada',
  'diferencaSelecionadaVsVencedor', 'reducaoNecessariaSoma', 'ctesCapturadosDeOutras',
  'freteCapturadoRealizado', 'freteCapturadoTabela', 'valorNFCapturado', 'pesoCapturado',
  'volumesCapturados', 'cubagemCapturada', 'ctesVencedorVsRealizado', 'ctesPerdedorVsRealizado',
];

// Estado acumulador da simulação do realizado. `rows` deve ser o conjunto COMPLETO
// do período (mesmo no modo parcelas) para dias/meses saírem corretos.
function criarEstadoSimulacaoRealizado({ rows = [], filtros = {} } = {}) {
  const estado = {
    gerencialReajuste: criarGerencialReajuste(),
    rotasMap: new Map(),
    cotacaoMap: new Map(),
    transportadorasMap: new Map(),
    ufsMap: new Map(),
    pedidosGanhariaSet: new Set(),
    pedidosRetidosSet: new Set(),
    pedidosCapturadosSet: new Set(),
    pedidosComTabelaSet: new Set(),
    pedidosTotaisSet: new Set(),
    ctesDetalhes: [],
    ctesAjusteRotaExcel: [],
    dias: periodoRealizadoDias(rows, filtros.inicio, filtros.fim),
    meses: periodoRealizadoMeses(rows, filtros.inicio, filtros.fim),
    diagnostico: {
      linhasSemIbgeDestino: 0,
      linhasSemResultado: 0,
      canaisUsados: new Map(),
      origensUsadas: new Map(),
      destinosSemResultado: new Map(),
      vencedorDivergente: new Map(),
      // Laudo de diagnóstico ("por que essa transportadora não ganhou?"),
      // só preenchido quando filtros.diagnosticoAusenciaAtivo está ligado.
      ausenciaPorMotivo: new Map(),
      ausenciaDestinosPorMotivo: new Map(),
      ausenciaPioresCasosPreco: [],
    },
  };
  CAMPOS_ESCALARES_SIMULACAO_REALIZADO.forEach((campo) => { estado[campo] = 0; });
  return estado;
}

// Serializa o estado para checkpoint em localStorage (modo parcelas). Os detalhes
// pesados de auditoria (raio-x de cálculo) são removidos do checkpoint para caber
// na cota — os agregados/KPIs não dependem deles.
function serializarEstadoSimulacaoRealizado(estado) {
  const escalares = {};
  CAMPOS_ESCALARES_SIMULACAO_REALIZADO.forEach((campo) => { escalares[campo] = estado[campo]; });
  return JSON.stringify({
    v: 1,
    gerencialReajuste: estado.gerencialReajuste,
    escalares,
    dias: estado.dias,
    meses: estado.meses,
    rotas: [...estado.rotasMap.entries()].map(([chave, rota]) => [chave, { ...rota, vencedores: [...(rota.vencedores || new Map()).entries()] }]),
    cotacoes: [...estado.cotacaoMap.entries()],
    transportadoras: [...estado.transportadorasMap.entries()],
    ufs: [...estado.ufsMap.entries()],
    pedidosGanharia: [...(estado.pedidosGanhariaSet || new Set()).values()],
    pedidosRetidos: [...(estado.pedidosRetidosSet || new Set()).values()],
    pedidosCapturados: [...(estado.pedidosCapturadosSet || new Set()).values()],
    pedidosComTabela: [...(estado.pedidosComTabelaSet || new Set()).values()],
    pedidosTotais: [...(estado.pedidosTotaisSet || new Set()).values()],
    diagnostico: {
      linhasSemIbgeDestino: estado.diagnostico.linhasSemIbgeDestino,
      linhasSemResultado: estado.diagnostico.linhasSemResultado,
      canaisUsados: [...estado.diagnostico.canaisUsados.entries()],
      origensUsadas: [...estado.diagnostico.origensUsadas.entries()],
      destinosSemResultado: [...estado.diagnostico.destinosSemResultado.entries()],
      vencedorDivergente: [...estado.diagnostico.vencedorDivergente.entries()],
      ausenciaPorMotivo: [...(estado.diagnostico.ausenciaPorMotivo || new Map()).entries()],
      ausenciaDestinosPorMotivo: [...(estado.diagnostico.ausenciaDestinosPorMotivo || new Map()).entries()].map(([motivo, mapa]) => [motivo, [...mapa.entries()]]),
      ausenciaPioresCasosPreco: estado.diagnostico.ausenciaPioresCasosPreco || [],
    },
    ctesDetalhes: estado.ctesDetalhes.map((item) => ({
      ...item,
      vencedorDetalhes: null,
      selecionadaDetalhes: null,
      todosResultados: [],
    })),
  });
}

function desserializarEstadoSimulacaoRealizado(texto) {
  const dados = JSON.parse(texto);
  const estado = criarEstadoSimulacaoRealizado();
  Object.assign(estado, dados.escalares || {});
  estado.gerencialReajuste = dados.gerencialReajuste || criarGerencialReajuste();
  estado.dias = Number(dados.dias) || 1;
  estado.meses = Number(dados.meses) || 1;
  estado.rotasMap = new Map((dados.rotas || []).map(([chave, rota]) => [chave, { ...rota, vencedores: new Map(rota.vencedores || []) }]));
  estado.cotacaoMap = new Map(dados.cotacoes || []);
  estado.transportadorasMap = new Map(dados.transportadoras || []);
  estado.ufsMap = new Map(dados.ufs || []);
  estado.pedidosGanhariaSet = new Set(dados.pedidosGanharia || []);
  estado.pedidosRetidosSet = new Set(dados.pedidosRetidos || []);
  estado.pedidosCapturadosSet = new Set(dados.pedidosCapturados || []);
  estado.pedidosComTabelaSet = new Set(dados.pedidosComTabela || []);
  estado.pedidosTotaisSet = new Set(dados.pedidosTotais || []);
  // Mantém o formato de criarEstadoSimulacaoRealizado(). Reescrever o objeto
  // inteiro aqui já deixou vencedorDivergente de fora, e o laço de simulação
  // chama .set() nele — ao retomar um checkpoint a simulação morria com
  // "Cannot read properties of undefined" e não devolvia resultado nenhum.
  estado.diagnostico = {
    ...estado.diagnostico,
    linhasSemIbgeDestino: Number(dados.diagnostico?.linhasSemIbgeDestino) || 0,
    linhasSemResultado: Number(dados.diagnostico?.linhasSemResultado) || 0,
    canaisUsados: new Map(dados.diagnostico?.canaisUsados || []),
    origensUsadas: new Map(dados.diagnostico?.origensUsadas || []),
    destinosSemResultado: new Map(dados.diagnostico?.destinosSemResultado || []),
    vencedorDivergente: new Map(dados.diagnostico?.vencedorDivergente || []),
    ausenciaPorMotivo: new Map(dados.diagnostico?.ausenciaPorMotivo || []),
    ausenciaDestinosPorMotivo: new Map((dados.diagnostico?.ausenciaDestinosPorMotivo || []).map(([motivo, entradas]) => [motivo, new Map(entradas)])),
    ausenciaPioresCasosPreco: Array.isArray(dados.diagnostico?.ausenciaPioresCasosPreco) ? dados.diagnostico.ausenciaPioresCasosPreco : [],
  };
  estado.ctesDetalhes = Array.isArray(dados.ctesDetalhes) ? dados.ctesDetalhes : [];
  return estado;
}

function mensagemAguardandoFila(fila) {
  const base = `Aguardando fila · posição ${fila.posicao || 1}`;
  const emAndamento = Array.isArray(fila.emAndamento) ? fila.emAndamento : [];
  if (!emAndamento.length) return base;
  const resumo = emAndamento.map((tarefa) => {
    const t = Number(tarefa.total_itens || 0);
    const f = Number(tarefa.itens_processados || 0);
    return `${tarefa.usuario_nome || 'alguém'} (${tarefa.titulo}${t ? ` · ${f.toLocaleString('pt-BR')}/${t.toLocaleString('pt-BR')}` : ''})`;
  }).join(', ');
  return `${base} · rodando agora: ${resumo}`;
}

// Processa um lote de linhas acumulando no estado. Pode ser chamada várias vezes
// (uma por parcela) — o corpo do loop é o mesmo da simulação de passada única.
async function processarLinhasSimulacaoRealizado(estado, { rows = [], baseOnline = [], baseOnlineAtual = [], transportadoraSelecionada = '', filtros = {}, cidadePorIbge, gradePorCanal = {}, municipioPorCidade, indicePorDestino, onProgress }) {
  const nomeSelecionadoNorm = normalizarTransportadoraSimulador(transportadoraSelecionada);
  const { rotasMap, cotacaoMap, transportadorasMap, ufsMap, pedidosGanhariaSet, pedidosRetidosSet, pedidosCapturadosSet, pedidosComTabelaSet, pedidosTotaisSet, ctesDetalhes, ctesAjusteRotaExcel, diagnostico } = estado;
  let {
    ctesAnalisados, ctesSimulados, ctesComTabelaSelecionada, ctesGanhariaSelecionada,
    ctesPerdidosSelecionada, ctesSemTabelaSelecionada, ctesSemTabelaGeral, freteRealizado,
    freteRealizadoComTabelaSelecionada, freteSelecionada, freteVencedor, valorNF,
    valorNFComTabelaSelecionada, peso, volumes, cubagemTotal, pesoComTabelaSelecionada,
    volumesComTabelaSelecionada, cubagemComTabelaSelecionada, linhasComTracking,
    savingSelecionadaVsReal, savingTabelaSelecionadaVsRealBruto, savingVencedorVsReal,
    freteRealizadoGanhariaSelecionada, freteSelecionadaGanhadora, valorNFGanhariaSelecionada,
    pesoGanhariaSelecionada, volumesGanhariaSelecionada, cubagemGanhariaSelecionada,
    ctesRetidosSelecionada, freteRealizadoRetidoSelecionada, freteTabelaAtualPropriaRetida, freteSelecionadaRetida,
    valorNFRetidoSelecionada, pesoRetidoSelecionada, volumesRetidosSelecionada, cubagemRetidaSelecionada,
    diferencaSelecionadaVsVencedor, reducaoNecessariaSoma, ctesCapturadosDeOutras,
    freteCapturadoRealizado, freteCapturadoTabela, valorNFCapturado, pesoCapturado,
    volumesCapturados, cubagemCapturada, ctesVencedorVsRealizado, ctesPerdedorVsRealizado,
  } = estado;

  const linhasParaSimular = rows || [];
  const CHUNK_SIMULACAO_REALIZADO = 200;
  for (let indiceLinha = 0; indiceLinha < linhasParaSimular.length; indiceLinha += 1) {
    const row = linhasParaSimular[indiceLinha];
    if (indiceLinha > 0 && indiceLinha % CHUNK_SIMULACAO_REALIZADO === 0) {
      // Cede o main thread periodicamente para a UI (barra de progresso) não travar em bases grandes.
      onProgress?.({
        processados: indiceLinha,
        total: linhasParaSimular.length,
        ctesSimulados,
        ctesSemTabelaGeral,
      });
      await sleep(0);
    }
    ctesAnalisados += 1;
    const valorCte = numeroRealizado(row.valorCte);
    const nf = numeroRealizado(row.valorNF);
    const pesoLinha = pesoRealizado(row, filtros);
    const pesoOriginalLinha = pesoRealizado(row, { ...filtros, ignorarCubagem: true, percentualContingenciaPeso: 0 });
    const vol = volumeRealizado(row);
    const cubagemLinha = cubagemRealizado(row, filtros);
    const chavePedido = criarChavePedidoRealizadoSim(row);
    pedidosTotaisSet.add(chavePedido);
    if (row.trackingMatch) linhasComTracking += 1;
    cubagemTotal += cubagemLinha;
    const origem = row.cidadeOrigem || filtros.origem || '';
    const canal = filtros.canal || row.canal || CANAL_A_DEFINIR;
    const canalDiag = String(canal || 'SEM CANAL').toUpperCase();
    diagnostico.canaisUsados.set(canalDiag, (diagnostico.canaisUsados.get(canalDiag) || 0) + 1);
    const origemDiag = String(origem || 'SEM ORIGEM').trim();
    diagnostico.origensUsadas.set(origemDiag, (diagnostico.origensUsadas.get(origemDiag) || 0) + 1);
    let destino = String(row.ibgeDestino || '').trim();

    if (!destino && municipioPorCidade) {
      const cidadeNorm = normalizeBuscaIbge(row.cidadeDestino || '');
      const cidadeUfNorm = normalizeBuscaIbge(`${row.cidadeDestino || ''}/${row.ufDestino || ''}`);
      const municipio = municipioPorCidade.get(cidadeUfNorm) || municipioPorCidade.get(cidadeNorm);
      destino = municipio?.ibge || '';
    }

    freteRealizado += valorCte;
    valorNF += nf;
    peso += pesoLinha;
    volumes += vol;

    const chaveTransportadoraReal = normalizarChaveSimulador(row.transportadora || 'Sem transportadora');
    if (!transportadorasMap.has(chaveTransportadoraReal)) {
      transportadorasMap.set(chaveTransportadoraReal, {
        transportadora: row.transportadora || 'Sem transportadora',
        ctes: 0,
        frete: 0,
        valorNF: 0,
        peso: 0,
        volumes: 0,
        ctesCedidosSelecionada: 0,
        freteCedidoSelecionada: 0,
        freteTabelaCapturadoSelecionada: 0,
        valorNFCedidoSelecionada: 0,
        pesoCedidoSelecionada: 0,
        volumesCedidosSelecionada: 0,
      });
    }
    const metricaReal = transportadorasMap.get(chaveTransportadoraReal);
    metricaReal.ctes += 1;
    metricaReal.frete += valorCte;
    metricaReal.valorNF += nf;
    metricaReal.peso += pesoLinha;
    metricaReal.volumes += vol;

    const proprioGerencial = Boolean(filtros.transportadoraBaseRealizado) && transportadoraCompativelSimulador(row.transportadora || '', filtros.transportadoraBaseRealizado);
    const registrarGerencial = (cotacoes = {}) => acumularGerencialReajuste(estado.gerencialReajuste, {
      origem, ufOrigem: row.ufOrigem, destino: row.cidadeDestino, ufDestino: row.ufDestino,
      cte: row.numeroCte, chaveCte: row.chaveCte, proprio: proprioGerencial,
      realizado: row.valorCte == null ? null : valorCte, compararConcorrentes: Boolean(filtros.compararConcorrentes), ...cotacoes,
    });
    if (!destino) {
      registrarGerencial();
      diagnostico.linhasSemIbgeDestino += 1;
      ctesSemTabelaGeral += 1;
      continue;
    }

    const gradeCanal = canal === CANAL_A_DEFINIR ? [] : (gradePorCanal[canal] || gradePorCanal.ATACADO || []);
    const { resultado, origemUsada, fallback } = simularLinhaRealizadoComFallback({
      baseOnline,
      row,
      canal,
      pesoLinha,
      nf,
      destino,
      cidadePorIbge,
      gradeCanal,
      filtros,
      indicePorDestino,
    });

    const vencedor = resultado[0] || null;
    if (!vencedor) {
      registrarGerencial();
      diagnostico.linhasSemResultado += 1;
      const destinoLabelDiag = `${row.cidadeDestino || ''}/${row.ufDestino || ''} ${destino}`.trim();
      diagnostico.destinosSemResultado.set(destinoLabelDiag, (diagnostico.destinosSemResultado.get(destinoLabelDiag) || 0) + 1);
      ctesSemTabelaGeral += 1;
      continue;
    }

    ctesSimulados += 1;
    const itemSelecionada = resultado.find((item) => transportadoraCompativelSimulador(item.transportadora, transportadoraSelecionada) || normalizarTransportadoraSimulador(item.transportadora) === nomeSelecionadoNorm) || null;
    if (!itemSelecionada && vencedor) {
      const nomeVencedorDiag = String(vencedor.transportadora || 'SEM NOME') || 'SEM NOME';
      diagnostico.vencedorDivergente.set(nomeVencedorDiag, (diagnostico.vencedorDivergente.get(nomeVencedorDiag) || 0) + 1);

      // Laudo "por que essa transportadora não ganhou?" — só roda quando o
      // usuário liga o flag e só pra CT-es onde ela já não venceu (custo
      // extra é 1 diagnóstico a mais por linha perdida, não por todas).
      if (filtros.diagnosticoAusenciaAtivo) {
        const diagAusencia = diagnosticarAusenciaTransportadora({
          transportadoras: baseOnline,
          nomeTransportadora: transportadoraSelecionada,
          origem: origemUsada,
          canal,
          destinoCodigo: destino,
          peso: pesoLinha,
          valorNF: nf,
          cidadePorIbge,
          gradeCanal,
          ignorarCubagem: filtros.ignorarCubagem,
          indicePorDestino,
        });
        diagnostico.ausenciaPorMotivo.set(diagAusencia.motivo, (diagnostico.ausenciaPorMotivo.get(diagAusencia.motivo) || 0) + 1);
        const destinoLabelAusencia = `${row.cidadeDestino || ''}/${row.ufDestino || ''} ${destino}`.trim();
        if (!diagnostico.ausenciaDestinosPorMotivo.has(diagAusencia.motivo)) {
          diagnostico.ausenciaDestinosPorMotivo.set(diagAusencia.motivo, new Map());
        }
        const mapaDestinosMotivo = diagnostico.ausenciaDestinosPorMotivo.get(diagAusencia.motivo);
        mapaDestinosMotivo.set(destinoLabelAusencia, (mapaDestinosMotivo.get(destinoLabelAusencia) || 0) + 1);
        if (diagAusencia.motivo === 'PERDEU_PRECO') {
          diagnostico.ausenciaPioresCasosPreco.push({
            destino: destinoLabelAusencia,
            rota: diagAusencia.rotaNome || '',
            valorCalculado: diagAusencia.valorCalculado || 0,
            valorVencedor: vencedor.total || 0,
            diferenca: (diagAusencia.valorCalculado || 0) - (vencedor.total || 0),
          });
          // Evita crescer sem limite em bases grandes: mantém só os piores
          // casos (maior diferença de preço), que é o que interessa no laudo.
          if (diagnostico.ausenciaPioresCasosPreco.length > 500) {
            diagnostico.ausenciaPioresCasosPreco.sort((a, b) => b.diferenca - a.diferenca);
            diagnostico.ausenciaPioresCasosPreco.length = 200;
          }
        }
      }
    }
    // Valor da TABELA ATUAL (calculada separadamente, pela tabela oficial
    // vigente carregada à parte — não pela "resultado" acima, que só tem a
    // tabela NOVA da negociação), usando os mesmos dados reais de peso/NF/rota.
    // Base alternativa do reajuste, no lugar do valor efetivamente pago, que
    // pode carregar erro de cobrança do passado e distorcer a comparação.
    let freteTabelaAtualPropria = valorCte;
    let itemTabelaAtualPropria = null;
    const tabelaAtualTentada = Boolean(filtros.compararTabelaAtualReajuste && baseOnlineAtual.length);
    if (tabelaAtualTentada) {
      // A tabela oficial pode ter VÁRIAS origens com a mesma tag de rota (ex.:
      // "PIC" repetida em Crato, Jaboatão e São Luís, cada uma com % e mínimo
      // diferentes) — restringe à origem exata do CT-e antes de calcular, pra
      // não correr risco de pegar a cotação de outra cidade por engano.
      const origemTabelaAtualNorm = normalizarChaveSimulador(filtros.origemTabelaAtualReajuste || '');
      const origemLinhaNorm = origemTabelaAtualNorm || normalizarChaveSimulador(row.cidadeOrigem || '');
      const baseOnlineAtualOrigem = origemLinhaNorm
        ? baseOnlineAtual.map((transp) => {
            const origensMesmaCidade = (transp.origens || []).filter((o) => normalizarChaveSimulador(o.cidade) === origemLinhaNorm);
            return origensMesmaCidade.length ? { ...transp, origens: origensMesmaCidade } : transp;
          })
        : baseOnlineAtual;
      // Sem indicePorDestino aqui de propósito: aquele índice foi construído
      // em cima de baseOnline (tabela nova), não de baseOnlineAtual — reusá-lo
      // faria a busca devolver candidatos da base errada.
      const { resultado: resultadoAtual } = simularLinhaRealizadoComFallback({
        baseOnline: baseOnlineAtualOrigem,
        row,
        canal,
        pesoLinha,
        nf,
        destino,
        cidadePorIbge,
        gradeCanal,
        filtros,
      });
      if (resultadoAtual[0]) {
        itemTabelaAtualPropria = resultadoAtual[0];
        freteTabelaAtualPropria = numeroRealizado(itemTabelaAtualPropria.total);
      }
    }
    const precosConcorrentesGerencial = resultado.filter(item => item !== itemSelecionada
      && !transportadoraCompativelSimulador(item.transportadora, filtros.transportadoraBaseRealizado || transportadoraSelecionada))
      .map(item => Number(item.total)).filter(v => Number.isFinite(v) && v > 0);
    registrarGerencial({
      proposta: itemSelecionada ? Number(itemSelecionada.total) : null,
      atual: itemTabelaAtualPropria ? Number(itemTabelaAtualPropria.total) : null,
      concorrente: precosConcorrentesGerencial.length ? Math.min(...precosConcorrentesGerencial) : null,
    });
    const nomeBaseComparativaNorm = normalizarTransportadoraSimulador(filtros.transportadoraBaseRealizado || transportadoraSelecionada || '');
    const transportadoraLinhaEhBaseComparativa = Boolean(
      nomeBaseComparativaNorm
      && (
        transportadoraCompativelSimulador(row.transportadora || '', filtros.transportadoraBaseRealizado || transportadoraSelecionada)
        || normalizarTransportadoraSimulador(row.transportadora || '') === nomeBaseComparativaNorm
      )
    );
    const usarTabelaAtualComoBase = Boolean(
      filtros.usarTabelaAtualComoBaseRealizado
      && tabelaAtualTentada
      && itemTabelaAtualPropria
      && freteTabelaAtualPropria > 0
      && transportadoraLinhaEhBaseComparativa
    );
    // Modo tabela x tabela: o frete pago não entra. A referência passa a ser a
    // média das OUTRAS tabelas que atendem o mesmo caso (peso/cubagem/rota).
    const modoTabelaVsTabela = Boolean(filtros.tabelaVsTabela);
    const concorrentesTabela = modoTabelaVsTabela
      ? resultado.filter((item) => item !== itemSelecionada).map((item) => numeroRealizado(item.total)).filter((v) => v > 0)
      : [];
    const freteBaseComparativa = modoTabelaVsTabela
      ? (concorrentesTabela.length ? concorrentesTabela.reduce((soma, v) => soma + v, 0) / concorrentesTabela.length : numeroRealizado(itemSelecionada?.total))
      : (usarTabelaAtualComoBase ? freteTabelaAtualPropria : valorCte);
    const fonteBaseComparativa = modoTabelaVsTabela ? 'MEDIA_TABELAS' : (usarTabelaAtualComoBase ? 'TABELA_ATUAL' : 'REALIZADO');
    const rotuloBaseComparativa = modoTabelaVsTabela ? 'média das tabelas' : (usarTabelaAtualComoBase ? 'tabela atual' : 'realizado');

    const freteVenc = numeroRealizado(vencedor.total);
    freteVencedor += freteVenc;
    savingVencedorVsReal += Math.max(freteBaseComparativa - freteVenc, 0);

    let freteSel = 0;
    let economiaSelecionadaVsReal = 0;
    let economiaTabelaSelecionadaVsRealBruto = 0;
    let diferencaVencedor = 0;
    let reducaoNecessaria = 0;
    let statusSelecionada = 'Sem tabela';

    if (itemSelecionada) {
      ctesComTabelaSelecionada += 1;
      freteSel = numeroRealizado(itemSelecionada.total);
      freteSelecionada += freteSel;
      freteRealizadoComTabelaSelecionada += freteBaseComparativa;
      valorNFComTabelaSelecionada += nf;
      pesoComTabelaSelecionada += pesoLinha;
      volumesComTabelaSelecionada += vol;
      cubagemComTabelaSelecionada += cubagemLinha;
      pedidosComTabelaSet.add(chavePedido);
      economiaTabelaSelecionadaVsRealBruto = Math.max(freteBaseComparativa - freteSel, 0);
      savingTabelaSelecionadaVsRealBruto += economiaTabelaSelecionadaVsRealBruto;

      const temConcorrenteTabela = resultado.length > 1;
      const ganhaVsConcorrencia = Number(itemSelecionada.ranking) === 1;
      const ganhaVsRealizado = modoTabelaVsTabela
        ? freteSel > 0 && (!temConcorrenteTabela || ganhaVsConcorrencia)
        : freteSel > 0 && freteBaseComparativa > 0 && freteSel < freteBaseComparativa;

      // Contagem completa (nao limitada aos 3000 CT-es do ctesDetalhes, que e
      // uma amostra enviesada pra auditoria) — usada no painel "Vencedor vs
      // realizado" pra nao mostrar 0 vencedores quando a base e grande.
      if (freteSel > 0) {
        if (ganhaVsRealizado) ctesVencedorVsRealizado += 1;
        else ctesPerdedorVsRealizado += 1;
      }

      // Regra corrigida de vencedor:
      // a tabela só "ganha" se for mais barata que o realizado.
      // Se estiver acima do realizado, mesmo sendo 1ª entre as tabelas carregadas,
      // ela deve entrar como perda/acima do realizado.
      const ganhaTudoOuRealizado = ganhaVsRealizado && (!temConcorrenteTabela || ganhaVsConcorrencia);

      if (ganhaTudoOuRealizado) {
        ctesGanhariaSelecionada += 1;
        statusSelecionada = 'Ganharia';
        economiaSelecionadaVsReal = economiaTabelaSelecionadaVsRealBruto;
        savingSelecionadaVsReal += economiaSelecionadaVsReal;
        freteRealizadoGanhariaSelecionada += freteBaseComparativa;
        freteSelecionadaGanhadora += freteSel;
        valorNFGanhariaSelecionada += nf;
        pesoGanhariaSelecionada += pesoLinha;
        volumesGanhariaSelecionada += vol;
        cubagemGanhariaSelecionada += cubagemLinha;
        pedidosGanhariaSet.add(chavePedido);
      } else {
        ctesPerdidosSelecionada += 1;
        statusSelecionada = 'Perderia';

        const referenciasPerda = [
          freteBaseComparativa > 0 ? freteBaseComparativa : null,
          temConcorrenteTabela && freteVenc > 0 ? freteVenc : null,
        ].filter((valor) => Number(valor) > 0);
        const referenciaPerda = referenciasPerda.length ? Math.min(...referenciasPerda) : freteVenc;

        diferencaVencedor = Math.max(freteSel - referenciaPerda, 0);
        diferencaSelecionadaVsVencedor += diferencaVencedor;
        reducaoNecessaria = freteSel ? (diferencaVencedor / freteSel) * 100 : 0;
        reducaoNecessariaSoma += reducaoNecessaria;
      }
    } else {
      ctesSemTabelaSelecionada += 1;
    }

    const deveMedirRetencaoSelecionada = Boolean(
      filtros.compararComProprioRealizado
      || filtros.tipoNegociacao === 'REAJUSTE_TABELA_EXISTENTE'
      || filtros.transportadoraBaseRealizado
    );
    const nomeBaseSelecionadaNorm = normalizarTransportadoraSimulador(filtros.transportadoraBaseRealizado || '');
    const selecionadaJaCarregava = transportadoraCompativelSimulador(row.transportadora || '', transportadoraSelecionada)
      || normalizarTransportadoraSimulador(row.transportadora || '') === nomeSelecionadoNorm
      || (nomeBaseSelecionadaNorm && (
        transportadoraCompativelSimulador(row.transportadora || '', filtros.transportadoraBaseRealizado)
        || normalizarTransportadoraSimulador(row.transportadora || '') === nomeBaseSelecionadaNorm
      ));

    if (deveMedirRetencaoSelecionada && itemSelecionada && selecionadaJaCarregava) {
      ctesRetidosSelecionada += 1;
      freteRealizadoRetidoSelecionada += freteBaseComparativa;
      freteTabelaAtualPropriaRetida += freteTabelaAtualPropria;
      freteSelecionadaRetida += freteSel;
      valorNFRetidoSelecionada += nf;
      pesoRetidoSelecionada += pesoLinha;
      volumesRetidosSelecionada += vol;
      cubagemRetidaSelecionada += cubagemLinha;
      pedidosRetidosSet.add(chavePedido);
    }

    const capturouDaTransportadoraAtual = statusSelecionada === 'Ganharia'
      && itemSelecionada
      && freteSel > 0
      && !selecionadaJaCarregava;

    if (capturouDaTransportadoraAtual) {
      metricaReal.ctesCedidosSelecionada += 1;
      metricaReal.freteCedidoSelecionada += freteBaseComparativa;
      metricaReal.freteTabelaCapturadoSelecionada += freteSel;
      metricaReal.valorNFCedidoSelecionada += nf;
      metricaReal.pesoCedidoSelecionada += pesoLinha;
      metricaReal.volumesCedidosSelecionada += vol;
      ctesCapturadosDeOutras += 1;
      freteCapturadoRealizado += freteBaseComparativa;
      freteCapturadoTabela += freteSel;
      valorNFCapturado += nf;
      pesoCapturado += pesoLinha;
      volumesCapturados += vol;
      cubagemCapturada += cubagemLinha;
      pedidosCapturadosSet.add(chavePedido);
    }

    const origemResumo = origemUsada || origem;
    const chaveRota = [origemResumo, row.ufOrigem, row.cidadeDestino, row.ufDestino, getTipoVeiculo(row)].map(normalizarChaveSimulador).join('|');
    const rota = rotasMap.get(chaveRota) || criarResumoRotaRealizado(row, itemSelecionada, vencedor, resultado, economiaSelecionadaVsReal, reducaoNecessaria, diferencaVencedor);
    rota.ctes += 1;
    rota.volumes += vol;
    rota.peso += pesoLinha;
    rota.valorNF += nf;
    rota.freteRealizado += freteBaseComparativa;
    rota.freteSelecionada += freteSel;
    rota.freteVencedor += freteVenc;
    rota.savingSelecionada += economiaSelecionadaVsReal;
    rota.savingTabelaSelecionadaBruto += economiaTabelaSelecionadaVsRealBruto;
    rota.savingVencedor += Math.max(freteBaseComparativa - freteVenc, 0);
    rota.diferencaParaVencedor += diferencaVencedor;
    rota.concorrentesSoma += resultado.length;

    if (itemSelecionada) {
      rota.qtdComSelecionada += 1;
      if (statusSelecionada === 'Ganharia') {
        rota.qtdGanhasSelecionada += 1;
        rota.freteSelecionadaGanhadora += freteSel;
        rota.freteRealizadoGanharia += freteBaseComparativa;
        rota.valorNFGanharia += nf;
        rota.savingGanhasSelecionada += economiaSelecionadaVsReal;
      } else {
        rota.qtdPerdidasSelecionada += 1;
      }
    } else {
      rota.qtdSemTabelaSelecionada += 1;
    }

    if (!resultado.length) rota.qtdSemTabelaGeral += 1;
    if (reducaoNecessaria) rota.reducaoNecessariaSoma += reducaoNecessaria;
    const vencedorNome = vencedor?.transportadora || 'Sem vencedor';
    rota.vencedores.set(vencedorNome, (rota.vencedores.get(vencedorNome) || 0) + 1);
    rotasMap.set(chaveRota, rota);

    // Agregado COMPLETO por rota/cotacao da tabela (o "rota" que o laudo de
    // ajuste usa — nome da cotacao cadastrada, nao a rota geografica). Cobre
    // 100% dos CT-es do periodo, ao contrario de ctesDetalhes (amostra).
    const nomeCotacao = itemSelecionada?.detalhes?.frete?.rotaNome || itemSelecionada?.rotaNome || 'Sem rota/cotacao';
    const faixaCotacao = itemSelecionada?.detalhes?.frete?.faixaPeso || itemSelecionada?.faixaPeso || '';
    const chaveCotacao = chaveRotaFaixaLaudo(nomeCotacao, faixaCotacao);
    const cotacaoAtual = cotacaoMap.get(chaveCotacao) || {
      nome: nomeCotacao,
      chave: chaveCotacao,
      faixaPeso: faixaCotacao,
      ctes: 0,
      ctesSemCalculo: 0,
      ctesGanharia: 0,
      ctesPerderia: 0,
      valorNF: 0,
      peso: 0,
      volumes: 0,
      freteRealizado: 0,
      freteTabela: 0,
      freteTabelaLaudo: 0,
      freteTabelaGanharia: 0,
      freteTabelaGanhariaLaudo: 0,
      freteRealizadoPerderia: 0,
      reducaoNecessariaSoma: 0,
      reducaoNecessariaLaudoSoma: 0,
      volumesGanharia: 0,
      pesoGanharia: 0,
      itensAmostra: [],
    };
    cotacaoAtual.ctes += 1;
    cotacaoAtual.peso += pesoLinha;
    cotacaoAtual.volumes += vol;
    cotacaoAtual.valorNF += nf;
    cotacaoAtual.freteRealizado += freteBaseComparativa;
    if (itemSelecionada) {
      const detalheLaudoSelecionada = detalheCalculoCteTransportador({
        valorNF: nf,
        freteBaseComparativa,
        freteSelecionada: freteSel,
        selecionadaDetalhes: itemSelecionada?.detalhes || null,
      });
      const freteSelLaudo = Number(detalheLaudoSelecionada.tabelaRpa || freteSel || 0);
      cotacaoAtual.freteTabela += freteSel;
      cotacaoAtual.freteTabelaLaudo += freteSelLaudo;
      if (statusSelecionada === 'Ganharia') {
        cotacaoAtual.ctesGanharia += 1;
        cotacaoAtual.freteTabelaGanharia += freteSel;
        cotacaoAtual.freteTabelaGanhariaLaudo += freteSelLaudo;
        cotacaoAtual.volumesGanharia += vol;
        cotacaoAtual.pesoGanharia += pesoLinha;
      } else {
        cotacaoAtual.ctesPerderia += 1;
        cotacaoAtual.freteRealizadoPerderia += freteBaseComparativa;
        if (reducaoNecessaria) cotacaoAtual.reducaoNecessariaSoma += reducaoNecessaria;
        const referenciasPerdaLaudo = [
          freteBaseComparativa > 0 ? freteBaseComparativa : null,
          freteVenc > 0 ? freteVenc : null,
        ].filter((valor) => Number(valor) > 0);
        const referenciaPerdaLaudo = referenciasPerdaLaudo.length ? Math.min(...referenciasPerdaLaudo) : freteVenc;
        const reducaoNecessariaLaudo = freteSelLaudo > 0 ? (Math.max(freteSelLaudo - referenciaPerdaLaudo, 0) / freteSelLaudo) * 100 : 0;
        if (reducaoNecessariaLaudo) cotacaoAtual.reducaoNecessariaLaudoSoma += reducaoNecessariaLaudo;
      }
    } else {
      cotacaoAtual.ctesSemCalculo += 1;
    }
    cotacaoMap.set(chaveCotacao, cotacaoAtual);

    const ufResumo = String(row.ufDestino || vencedor?.ufDestino || 'N/A').trim().toUpperCase() || 'N/A';
    const resumoUf = ufsMap.get(ufResumo) || criarResumoUfRealizado(ufResumo);
    resumoUf.ctes += 1;
    resumoUf.freteRealizado += freteBaseComparativa;
    resumoUf.freteSelecionada += freteSel;
    resumoUf.freteVencedor += freteVenc;
    resumoUf.valorNF += nf;
    resumoUf.volumes += vol;
    resumoUf.peso += pesoLinha;
    resumoUf.cubagem += cubagemLinha;
    resumoUf.diferencaParaVencedor += diferencaVencedor;
    if (itemSelecionada) {
      resumoUf.ctesComTabela += 1;
      if (statusSelecionada === 'Ganharia') {
        resumoUf.ctesGanhas += 1;
        resumoUf.freteSelecionadaGanhas += freteSel;
        resumoUf.freteRealizadoGanhas += freteBaseComparativa;
        resumoUf.savingGanhas += Math.max(freteBaseComparativa - freteSel, 0);
      } else if (statusSelecionada === 'Perderia') {
        resumoUf.ctesPerdidas += 1;
        if (reducaoNecessaria > 0) {
          resumoUf.reducaoSoma += reducaoNecessaria;
          resumoUf.reducaoQtd += 1;
        }
      }
    } else {
      resumoUf.ctesSemTabela += 1;
    }
    ufsMap.set(ufResumo, resumoUf);

    const detalheCteRealizado = {
      cte: row.numeroCte || row.chaveCte || '',
      data: row.dataEmissao || '',
      origem: origemResumo,
      ufOrigem: row.ufOrigem || '',
      destino: row.cidadeDestino || vencedor?.cidadeDestino || '',
      ufDestino: row.ufDestino || vencedor?.ufDestino || '',
      canal,
      transportadoraReal: row.transportadora || '',
      freteRealizado: valorCte,
      freteBaseComparativa,
      fonteBaseComparativa,
      rotuloBaseComparativa,
      freteTabelaAtualPropria,
      tabelaAtualDetalhes: itemTabelaAtualPropria?.detalhes || null,
      tabelaAtualNome: itemTabelaAtualPropria?.transportadora || '',
      tabelaAtualTentada,
      freteSelecionada: freteSel,
      vencedor: vencedor?.transportadora || '',
      freteVencedor: freteVenc,
      volumes: vol,
      peso: pesoOriginalLinha,
      pesoOriginalCte: pesoOriginalLinha,
      pesoCalculo: pesoLinha,
      contingenciaPesoPercentual: Number(filtros.percentualContingenciaPeso || 0),
      cubagem: cubagemLinha,
      cubagemOriginalTracking: numeroRealizado(row.cubagemTotalOriginalTracking),
      cubagemTotalArmazenadaTracking: numeroRealizado(row.cubagemTotalArmazenadaTracking),
      cubagemOutlierTracking: Boolean(row.cubagemOutlierTracking),
      cubagemCorrigidaTracking: Boolean(row.cubagemCorrigidaTracking),
      limiteCubagemTracking: numeroRealizado(row.limiteCubagemTracking),
      valorNF: nf,
      percentualFreteRealizado: nf ? (valorCte / nf) * 100 : 0,
      percentualFreteBaseComparativa: nf ? (freteBaseComparativa / nf) * 100 : 0,
      percentualFreteSelecionada: nf && freteSel ? (freteSel / nf) * 100 : 0,
      percentualFreteVencedor: nf && freteVenc ? (freteVenc / nf) * 100 : 0,
      variacaoPctFreteSelecionada: nf && freteBaseComparativa && freteSel ? (((freteSel / nf) / (freteBaseComparativa / nf)) - 1) * 100 : 0,
      savingTabelaSelecionadaBruto: economiaTabelaSelecionadaVsRealBruto,
      savingVencedor: Math.max(freteBaseComparativa - freteVenc, 0),
      trackingMatch: Boolean(row.trackingMatch),
      trackingOrigemVinculo: row.trackingOrigemVinculo || '',
      trackingLinhas: Number(row.trackingLinhas || 0),
      chaveCte: row.chaveCte || '',
      chaveNfe: row.chaveNfe || '',
      statusSelecionada,
      rankingSelecionada: itemSelecionada?.ranking || '',
      faixaPeso: itemSelecionada?.detalhes?.frete?.faixaPeso || vencedor?.detalhes?.frete?.faixaPeso || '',
      reducaoNecessaria,
      savingSelecionada: economiaSelecionadaVsReal,
      diferencaParaVencedor: diferencaVencedor,
      concorrentes: resultado.length,
      origemUsada,
      fallbackOrigem: fallback,
      // Mantem o raio-x completo apenas na amostra navegavel. A simulacao usa
      // todos os CT-es, mas guardar auditoria detalhada de bases gigantes
      // derruba o navegador.
      vencedorDetalhes: vencedor?.detalhes || null,
      selecionadaDetalhes: itemSelecionada?.detalhes || null,
      ganhouRealizado: modoTabelaVsTabela ? statusSelecionada === 'Ganharia' : freteSel > 0 && freteBaseComparativa > 0 && freteSel < freteBaseComparativa,
      todosResultados: resultado.slice(0, 8).map((r) => ({
        transportadora: r.transportadora,
        total: r.total,
        reforma: r.reforma || null,
        ranking: r.ranking,
        origem: r.origem,
        detalhes: r.detalhes || null,
      })),
    };
    const cotacaoComAmostra = cotacaoMap.get(chaveCotacao);
    if (cotacaoComAmostra && Array.isArray(cotacaoComAmostra.itensAmostra) && cotacaoComAmostra.itensAmostra.length < MAX_ITENS_AMOSTRA_POR_ROTA) {
      cotacaoComAmostra.itensAmostra.push(detalheCteRealizado);
      cotacaoMap.set(chaveCotacao, cotacaoComAmostra);
    }
    const detalheTransportadorExcel = detalheCalculoCteTransportador(detalheCteRealizado);
    const freteSelecionadaDetalhe = Number(detalheCteRealizado.freteSelecionada || detalheTransportadorExcel.tabelaRpa || 0);
    const freteExcel = detalheCteRealizado.selecionadaDetalhes?.frete || {};
    const taxasExcel = detalheCteRealizado.selecionadaDetalhes?.taxas || {};
    ctesAjusteRotaExcel.push({
      rota: nomeCotacao,
      cte: detalheCteRealizado.cte,
      chaveCte: detalheCteRealizado.chaveCte,
      data: detalheCteRealizado.data,
      origem: detalheCteRealizado.origem,
      ufOrigem: detalheCteRealizado.ufOrigem,
      destino: detalheCteRealizado.destino,
      ufDestino: detalheCteRealizado.ufDestino,
      canal: detalheCteRealizado.canal,
      peso: Number(detalheCteRealizado.peso || 0),
      volumes: Number(detalheCteRealizado.volumes || 0),
      valorNF: Number(detalheCteRealizado.valorNF || 0),
      freteCobrado: Number(detalheCteRealizado.freteBaseComparativa || 0),
      tabelaSimulacao: freteSelecionadaDetalhe,
      tabelaRpa: freteSelecionadaDetalhe,
      percentualCobrado: Number(detalheTransportadorExcel.percentualCobrado || 0),
      percentualCalc: Number(detalheTransportadorExcel.percentualCalc || 0),
      percentualBase: Number(detalheTransportadorExcel.percentualBase || 0),
      taxaAplicadaTexto: detalheTransportadorExcel.taxaAplicadaTexto || '',
      tipoCalculo: freteExcel.tipoCalculo || '',
      faixaPeso: freteExcel.faixaPeso || detalheCteRealizado.faixaPeso || '',
      prazo: Number(detalheCteRealizado.selecionadaDetalhes?.prazo || 0),
      pesoConsiderado: Number(freteExcel.pesoConsiderado || detalheCteRealizado.pesoCalculo || detalheCteRealizado.peso || 0),
      percentualAplicado: Number(freteExcel.percentualAplicado || detalheTransportadorExcel.percentualBase || 0),
      valorFixoAplicado: Number(freteExcel.valorFixoAplicado || freteExcel.valorFaixa || freteExcel.valorBaseFaixa || 0),
      valorPercentual: Number(freteExcel.valorPercentual || 0),
      valorKgAplicado: Number(freteExcel.valorKgAplicado || 0),
      valorKgGarantia: Number(freteExcel.valorKgGarantia || 0),
      valorExcedente: Number(freteExcel.valorExcedente || 0),
      minimoRota: Number(freteExcel.minimoRota || 0),
      freteMinimoCotacao: Number(freteExcel.freteMinimoCotacao || 0),
      freteMinimoGeneralidade: Number(freteExcel.freteMinimoGeneralidade || 0),
      minimoAplicavel: Number(freteExcel.minimoAplicavel || 0),
      componenteVencedor: freteExcel.componenteVencedor || '',
      valorBase: Number(freteExcel.valorBase || 0),
      subtotal: Number(freteExcel.subtotal || 0),
      taxaEmergencialPct: Number(freteExcel.taxaEmergencialPct || 0),
      valorEmergencial: Number(freteExcel.valorEmergencial || 0),
      aliquotaIcms: Number(freteExcel.aliquotaIcms || 0),
      gris: Number(detalheTransportadorExcel.gris || 0),
      grisPct: Number(taxasExcel.grisPct || 0),
      adValorem: Number(taxasExcel.adValorem || 0),
      adValPct: Number(taxasExcel.adValPct || 0),
      tas: Number(detalheTransportadorExcel.tas || 0),
      ctrc: Number(detalheTransportadorExcel.ctrc || 0),
      pedagio: Number(detalheTransportadorExcel.pedagio || 0),
      tda: Number(taxasExcel.tda || 0),
      tde: Number(taxasExcel.tde || 0),
      tdr: Number(taxasExcel.tdr || 0),
      trt: Number(taxasExcel.trt || 0),
      suframa: Number(taxasExcel.suframa || 0),
      outras: Number(taxasExcel.outras || 0),
      taxaExtra: Number(taxasExcel.taxaExtra || 0),
      icms: Number(detalheTransportadorExcel.icms || 0),
      statusSelecionada: detalheCteRealizado.statusSelecionada,
    });
    adicionarDetalheRealizadoAmostra(ctesDetalhes, detalheCteRealizado);
  }

  onProgress?.({
    processados: linhasParaSimular.length,
    total: linhasParaSimular.length,
    ctesSimulados,
    ctesSemTabelaGeral,
  });

  Object.assign(estado, {
    ctesAnalisados, ctesSimulados, ctesComTabelaSelecionada, ctesGanhariaSelecionada,
    ctesPerdidosSelecionada, ctesSemTabelaSelecionada, ctesSemTabelaGeral, freteRealizado,
    freteRealizadoComTabelaSelecionada, freteSelecionada, freteVencedor, valorNF,
    valorNFComTabelaSelecionada, peso, volumes, cubagemTotal, pesoComTabelaSelecionada,
    volumesComTabelaSelecionada, cubagemComTabelaSelecionada, linhasComTracking,
    savingSelecionadaVsReal, savingTabelaSelecionadaVsRealBruto, savingVencedorVsReal,
    freteRealizadoGanhariaSelecionada, freteSelecionadaGanhadora, valorNFGanhariaSelecionada,
    pesoGanhariaSelecionada, volumesGanhariaSelecionada, cubagemGanhariaSelecionada,
    ctesRetidosSelecionada, freteRealizadoRetidoSelecionada, freteTabelaAtualPropriaRetida, freteSelecionadaRetida,
    valorNFRetidoSelecionada, pesoRetidoSelecionada, volumesRetidosSelecionada, cubagemRetidaSelecionada,
    diferencaSelecionadaVsVencedor, reducaoNecessariaSoma, ctesCapturadosDeOutras,
    freteCapturadoRealizado, freteCapturadoTabela, valorNFCapturado, pesoCapturado,
    volumesCapturados, cubagemCapturada, ctesVencedorVsRealizado, ctesPerdedorVsRealizado,
  });
}

// Gera o resultado final (KPIs, rotas, laudo) a partir do estado acumulado.
function finalizarSimulacaoRealizado(estado, { transportadoraSelecionada = '' } = {}) {
  const {
    rotasMap, cotacaoMap, transportadorasMap, ufsMap, pedidosGanhariaSet, pedidosRetidosSet, pedidosCapturadosSet, pedidosComTabelaSet, pedidosTotaisSet, ctesDetalhes, ctesAjusteRotaExcel, diagnostico, dias, meses,
    ctesAnalisados, ctesSimulados, ctesComTabelaSelecionada, ctesGanhariaSelecionada,
    ctesPerdidosSelecionada, ctesSemTabelaSelecionada, ctesSemTabelaGeral, freteRealizado,
    freteRealizadoComTabelaSelecionada, freteSelecionada, freteVencedor, valorNF,
    valorNFComTabelaSelecionada, peso, volumes, cubagemTotal, pesoComTabelaSelecionada,
    volumesComTabelaSelecionada, cubagemComTabelaSelecionada, linhasComTracking,
    savingSelecionadaVsReal, savingTabelaSelecionadaVsRealBruto, savingVencedorVsReal,
    freteRealizadoGanhariaSelecionada, freteSelecionadaGanhadora, valorNFGanhariaSelecionada,
    pesoGanhariaSelecionada, volumesGanhariaSelecionada, cubagemGanhariaSelecionada,
    ctesRetidosSelecionada, freteRealizadoRetidoSelecionada, freteTabelaAtualPropriaRetida, freteSelecionadaRetida,
    valorNFRetidoSelecionada, pesoRetidoSelecionada, volumesRetidosSelecionada, cubagemRetidaSelecionada,
    diferencaSelecionadaVsVencedor, reducaoNecessariaSoma, ctesCapturadosDeOutras,
    freteCapturadoRealizado, freteCapturadoTabela, valorNFCapturado, pesoCapturado,
    volumesCapturados, cubagemCapturada, ctesVencedorVsRealizado, ctesPerdedorVsRealizado,
  } = estado;

  const rotas = [...rotasMap.values()]
    .map(finalizarResumoRotaRealizado)
    .sort((a, b) => b.oportunidade - a.oportunidade || b.ctes - a.ctes || b.freteRealizado - a.freteRealizado);

  // Rota/cotacao = nome da cotacao cadastrada na tabela (o que o laudo de
  // ajuste chama de "rota"), agregado sobre 100% dos CT-es do periodo.
  const rotasCotacao = [...cotacaoMap.values()].map((item) => {
    const ctesComCalculo = Math.max(0, item.ctes - item.ctesSemCalculo);
    return {
      ...item,
      ctesComCalculo,
      percentualFreteRealizado: item.valorNF ? (item.freteRealizado / item.valorNF) * 100 : 0,
      percentualFreteSelecionada: item.valorNF ? (item.freteTabela / item.valorNF) * 100 : 0,
      percentualFreteSelecionadaLaudo: item.valorNF ? ((Number(item.freteTabelaLaudo || item.freteTabela || 0)) / item.valorNF) * 100 : 0,
      reducaoMediaNecessaria: item.ctesPerderia ? item.reducaoNecessariaSoma / item.ctesPerderia : 0,
      reducaoMediaNecessariaLaudo: item.ctesPerderia ? (Number(item.reducaoNecessariaLaudoSoma || item.reducaoNecessariaSoma || 0) / item.ctesPerderia) : 0,
    };
  }).sort((a, b) => b.ctes - a.ctes);

  const freteProjetadoCenario = Math.max(freteRealizado - freteCapturadoRealizado + freteCapturadoTabela, 0);
  const porTransportadoraReal = [...transportadorasMap.values()]
    .map((item) => {
      const ctesCedidosSelecionada = numeroRealizado(item.ctesCedidosSelecionada);
      const freteCedidoSelecionada = numeroRealizado(item.freteCedidoSelecionada);
      const freteTabelaCapturadoSelecionada = numeroRealizado(item.freteTabelaCapturadoSelecionada);
      const novoFaturamentoProjetado = Math.max(numeroRealizado(item.frete) - freteCedidoSelecionada, 0);
      return {
        ...item,
        ctesCedidosSelecionada,
        freteCedidoSelecionada,
        freteTabelaCapturadoSelecionada,
        valorNFCedidoSelecionada: numeroRealizado(item.valorNFCedidoSelecionada),
        pesoCedidoSelecionada: numeroRealizado(item.pesoCedidoSelecionada),
        volumesCedidosSelecionada: numeroRealizado(item.volumesCedidosSelecionada),
        novoFaturamentoProjetado,
        reducaoFaturamentoPct: item.frete ? (freteCedidoSelecionada / item.frete) * 100 : 0,
        reducaoCtesPct: item.ctes ? (ctesCedidosSelecionada / item.ctes) * 100 : 0,
        pctCtes: ctesAnalisados ? (item.ctes / ctesAnalisados) * 100 : 0,
        pctFrete: freteRealizado ? (item.frete / freteRealizado) * 100 : 0,
        pctFreteProjetado: freteProjetadoCenario ? (novoFaturamentoProjetado / freteProjetadoCenario) * 100 : 0,
        percentualFrete: item.valorNF ? (item.frete / item.valorNF) * 100 : 0,
      };
    })
    .sort((a, b) => b.frete - a.frete || b.ctes - a.ctes);

  const impactoTransportadoras = [...porTransportadoraReal]
    .sort((a, b) => b.freteCedidoSelecionada - a.freteCedidoSelecionada || b.ctesCedidosSelecionada - a.ctesCedidosSelecionada || b.frete - a.frete);

  const reducaoMediaNecessaria = ctesPerdidosSelecionada ? reducaoNecessariaSoma / ctesPerdidosSelecionada : 0;
  const aderenciaSelecionada = ctesComTabelaSelecionada ? (ctesGanhariaSelecionada / ctesComTabelaSelecionada) * 100 : 0;
  const faturamentoSelecionadaMes = meses ? freteSelecionada / meses : freteSelecionada;
  const faturamentoSelecionadaAno = faturamentoSelecionadaMes * 12;
  const faturamentoSelecionadaGanhadoraMes = meses ? freteSelecionadaGanhadora / meses : freteSelecionadaGanhadora;
  const faturamentoSelecionadaGanhadoraAno = faturamentoSelecionadaGanhadoraMes * 12;
  const savingSelecionadaVsRealMes = meses ? savingSelecionadaVsReal / meses : savingSelecionadaVsReal;
  const savingSelecionadaVsRealAno = savingSelecionadaVsRealMes * 12;
  const faturamentoProjetadoNegociacao = freteSelecionadaRetida + freteCapturadoTabela;
  const freteBaseProjetadoNegociacao = freteRealizadoRetidoSelecionada + freteCapturadoRealizado;
  const savingProjetadoNegociacao = Math.max(freteBaseProjetadoNegociacao - faturamentoProjetadoNegociacao, 0);
  const faturamentoProjetadoNegociacaoMes = meses ? faturamentoProjetadoNegociacao / meses : faturamentoProjetadoNegociacao;
  const faturamentoProjetadoNegociacaoAno = faturamentoProjetadoNegociacaoMes * 12;
  const savingProjetadoNegociacaoMes = meses ? savingProjetadoNegociacao / meses : savingProjetadoNegociacao;
  const savingProjetadoNegociacaoAno = savingProjetadoNegociacaoMes * 12;
  const pareto80Volume = calcularPareto80Volume(rotas);
  const rotasComTabelaSelecionada = rotas.filter((rota) => Number(rota.qtdComSelecionada || 0) > 0);
  const rotasGanhasSelecionada = rotasComTabelaSelecionada.filter((rota) => Number(rota.qtdGanhasSelecionada || 0) > 0 && Number(rota.qtdPerdidasSelecionada || 0) === 0);
  const rotasComGanhoSelecionada = rotasComTabelaSelecionada.filter((rota) => Number(rota.qtdGanhasSelecionada || 0) > 0);
  const rotasParciaisSelecionada = rotasComTabelaSelecionada.filter((rota) => Number(rota.qtdGanhasSelecionada || 0) > 0 && Number(rota.qtdPerdidasSelecionada || 0) > 0);
  const rotasPerdidasSelecionada = rotasComTabelaSelecionada.filter((rota) => Number(rota.qtdGanhasSelecionada || 0) === 0 && Number(rota.qtdPerdidasSelecionada || 0) > 0);
  const rotasGanhasDestaque = [...rotasComGanhoSelecionada]
    .sort((a, b) => Number(b.freteSelecionadaGanhadora || 0) - Number(a.freteSelecionadaGanhadora || 0) || Number(b.qtdGanhasSelecionada || 0) - Number(a.qtdGanhasSelecionada || 0))
    .slice(0, 8);
  const rotasPerdidasDestaque = [...rotasPerdidasSelecionada, ...rotasParciaisSelecionada]
    .filter((rota) => Number(rota.diferencaParaVencedor || 0) > 0)
    .sort((a, b) => Number(b.diferencaParaVencedor || 0) - Number(a.diferencaParaVencedor || 0) || Number(b.qtdPerdidasSelecionada || 0) - Number(a.qtdPerdidasSelecionada || 0))
    .slice(0, 8);
  const resumoPorEstadoCompleto = [...(ufsMap || new Map()).values()]
    .map(finalizarResumoUfRealizado)
    .sort((a, b) => b.freteSelecionadaGanhas - a.freteSelecionadaGanhas || b.ctesGanhas - a.ctesGanhas || a.uf.localeCompare(b.uf, 'pt-BR'));
  const resumoPorEstado = resumoPorEstadoCompleto.length
    ? resumoPorEstadoCompleto
    : calcularResumoPorEstadoRealizado(ctesDetalhes);
  const estadosGanhadoresDestaque = resumoPorEstado
    .filter((item) => Number(item.ctesGanhas || 0) > 0)
    .slice(0, 6);
  const estadosPerdidosDestaque = [...resumoPorEstado]
    .filter((item) => Number(item.ctesPerdidas || 0) > 0)
    .sort((a, b) => Number(b.diferencaParaVencedor || 0) - Number(a.diferencaParaVencedor || 0) || Number(b.ctesPerdidas || 0) - Number(a.ctesPerdidas || 0))
    .slice(0, 6);
  const transportadorasPerdaDestaque = impactoTransportadoras
    .filter((item) => Number(item.freteCedidoSelecionada || 0) > 0)
    .slice(0, 6);
  const freteRealizadoMes = meses ? freteRealizado / meses : freteRealizado;
  const freteRealizadoAno = freteRealizadoMes * 12;

  const resumo = {
    ctesAnalisados,
    ctesSimulados,
    ctesComTabelaSelecionada,
    ctesGanhariaSelecionada,
    ctesPerdidosSelecionada,
    ctesVencedorVsRealizado,
    ctesPerdedorVsRealizado,
    ctesSemTabelaSelecionada,
    ctesSemTabelaGeral,
    freteRealizado,
    freteRealizadoComTabelaSelecionada,
    freteSelecionada,
    freteVencedor,
    valorNF,
    valorNFComTabelaSelecionada,
    peso,
    volumes,
    cubagemTotal,
    pesoComTabelaSelecionada,
    volumesComTabelaSelecionada,
    cubagemComTabelaSelecionada,
    linhasComTracking,
    dias,
    meses,
    cargasDia: ctesAnalisados / dias,
    volumesDia: volumes / dias,
    freteRealizadoMes,
    freteRealizadoAno,
    freteProjetadoCenario,
    ctesCapturadosDeOutras,
    pedidosCapturadosDeOutras: pedidosCapturadosSet?.size || 0,
    freteCapturadoRealizado,
    freteCapturadoTabela,
    valorNFCapturado,
    pesoCapturado,
    volumesCapturados,
    cubagemCapturada,
    savingCapturado: Math.max(freteCapturadoRealizado - freteCapturadoTabela, 0),
    reducaoFaturamentoTotalPct: freteRealizado ? (freteCapturadoRealizado / freteRealizado) * 100 : 0,
    faturamentoSelecionadaMes,
    faturamentoSelecionadaAno,
    faturamentoSelecionadaGanhadoraMes,
    faturamentoSelecionadaGanhadoraAno,
    savingSelecionadaVsReal,
    savingSelecionadaVsRealMes,
    savingSelecionadaVsRealAno,
    savingTabelaSelecionadaVsRealBruto,
    savingVencedorVsReal,
    freteRealizadoGanhariaSelecionada,
    freteSelecionadaGanhadora,
    valorNFGanhariaSelecionada,
    pesoGanhariaSelecionada,
    volumesGanhariaSelecionada,
    cubagemGanhariaSelecionada,
    pedidosComTabelaSelecionada: pedidosComTabelaSet?.size || 0,
    pedidosGanhariaSelecionada: pedidosGanhariaSet?.size || 0,
    pedidosTotais: pedidosTotaisSet?.size || 0,
    ctesRetidosSelecionada,
    freteRealizadoRetidoSelecionada,
    freteTabelaAtualPropriaRetida,
    freteSelecionadaRetida,
    valorNFRetidoSelecionada,
    pesoRetidoSelecionada,
    volumesRetidosSelecionada,
    cubagemRetidaSelecionada,
    pedidosRetidosSelecionada: pedidosRetidosSet?.size || 0,
    faturamentoProjetadoNegociacao,
    faturamentoProjetadoNegociacaoMes,
    faturamentoProjetadoNegociacaoAno,
    savingProjetadoNegociacao,
    savingProjetadoNegociacaoMes,
    savingProjetadoNegociacaoAno,
    diferencaSelecionadaVsVencedor,
    reducaoMediaNecessaria,
    aderenciaSelecionada,
    percentualFreteRealizado: valorNF ? (freteRealizado / valorNF) * 100 : 0,
    percentualFreteRealizadoComTabela: valorNFComTabelaSelecionada ? (freteRealizadoComTabelaSelecionada / valorNFComTabelaSelecionada) * 100 : 0,
    percentualFreteSelecionadaComTabela: valorNFComTabelaSelecionada ? (freteSelecionada / valorNFComTabelaSelecionada) * 100 : 0,
    variacaoPercentualFreteComTabela: freteRealizadoComTabelaSelecionada && valorNFComTabelaSelecionada ? (((freteSelecionada / valorNFComTabelaSelecionada) / (freteRealizadoComTabelaSelecionada / valorNFComTabelaSelecionada)) - 1) * 100 : 0,
    percentualFreteRealizadoGanharia: valorNFGanhariaSelecionada ? (freteRealizadoGanhariaSelecionada / valorNFGanhariaSelecionada) * 100 : 0,
    percentualFreteTabelaGanharia: valorNFGanhariaSelecionada ? (freteSelecionadaGanhadora / valorNFGanhariaSelecionada) * 100 : 0,
    variacaoPercentualFreteGanharia: freteRealizadoGanhariaSelecionada && valorNFGanhariaSelecionada ? (((freteSelecionadaGanhadora / valorNFGanhariaSelecionada) / (freteRealizadoGanhariaSelecionada / valorNFGanhariaSelecionada)) - 1) * 100 : 0,
    percentualSavingSelecionada: freteRealizadoGanhariaSelecionada ? (savingSelecionadaVsReal / freteRealizadoGanhariaSelecionada) * 100 : 0,
    percentualSavingSelecionadaBruto: freteRealizadoComTabelaSelecionada ? (savingTabelaSelecionadaVsRealBruto / freteRealizadoComTabelaSelecionada) * 100 : 0,
    percentualSavingVencedor: freteRealizado ? (savingVencedorVsReal / freteRealizado) * 100 : 0,
    rotas,
    rotasCotacao,
    qtdRotasComTabelaSelecionada: rotasComTabelaSelecionada.length,
    qtdRotasGanhasSelecionada: rotasGanhasSelecionada.length,
    qtdRotasComGanhoSelecionada: rotasComGanhoSelecionada.length,
    qtdRotasParciaisSelecionada: rotasParciaisSelecionada.length,
    qtdRotasPerdidasSelecionada: rotasPerdidasSelecionada.length,
    rotasGanhasDestaque,
    rotasPerdidasDestaque,
    resumoPorEstado,
    estadosGanhadoresDestaque,
    estadosPerdidosDestaque,
    transportadorasPerdaDestaque,
    porTransportadoraReal,
    impactoTransportadoras,
    pareto80Volume,
    ctesDetalhes: ctesDetalhes.sort((a, b) => b.savingSelecionada - a.savingSelecionada || b.diferencaParaVencedor - a.diferencaParaVencedor),
    ctesAjusteRotaExcel,
    gerencialReajuste: estado.gerencialReajuste,
    ctesDetalhesTotal: ctesAnalisados,
    ctesDetalhesLimitados: ctesAnalisados > ctesDetalhes.length,
    ctesDetalhesLimite: MAX_CTES_DETALHES_REALIZADO,
    diagnostico: {
      linhasSemIbgeDestino: diagnostico.linhasSemIbgeDestino,
      linhasSemResultado: diagnostico.linhasSemResultado,
      canaisUsados: [...diagnostico.canaisUsados.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
      origensUsadas: [...diagnostico.origensUsadas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12),
      destinosSemResultado: [...diagnostico.destinosSemResultado.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12),
      vencedorDivergente: [...diagnostico.vencedorDivergente.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
    },
    // Laudo "por que essa transportadora não ganhou?" — vazio quando o flag
    // não foi ligado (ausenciaPorMotivo fica sem entradas nesse caso).
    diagnosticoAusencia: {
      porMotivo: [...(diagnostico.ausenciaPorMotivo || new Map()).entries()].sort((a, b) => b[1] - a[1]),
      destinosPorMotivo: Object.fromEntries(
        [...(diagnostico.ausenciaDestinosPorMotivo || new Map()).entries()].map(([motivo, mapa]) => [
          motivo,
          [...mapa.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10),
        ]),
      ),
      pioresCasosPreco: [...(diagnostico.ausenciaPioresCasosPreco || [])]
        .sort((a, b) => b.diferenca - a.diferenca)
        .slice(0, 15),
    },
  };

  return {
    ...resumo,
    laudo: gerarLaudoTextoRealizado(resumo, transportadoraSelecionada),
  };
}

// Simulação de passada única (comportamento original): cria o estado, processa
// todas as linhas e finaliza. O modo parcelas usa as três etapas separadamente.
async function simularRealizadoComTabela(args = {}) {
  const estado = criarEstadoSimulacaoRealizado(args);
  // Construido uma unica vez para toda a base: evita varrer todas as rotas de todas as
  // origens/transportadoras a cada CT-e (era o principal gargalo de CPU em bases grandes).
  const indicePorDestino = buildDestinoIndex(args.baseOnline || [], args.cidadePorIbge);
  await processarLinhasSimulacaoRealizado(estado, { ...args, indicePorDestino });
  return finalizarSimulacaoRealizado(estado, args);
}

function statusCombinadoCte(item) {
  const temTabela = Number(item?.freteSelecionada || 0) > 0 && item?.statusSelecionada !== 'Sem tabela';
  if (!temTabela) return { label: 'Sem tabela', bg: '#f1f5f9', color: '#64748b', icon: '—' };

  const ganhaRealizado = item.ganhouRealizado === true || (Number(item.freteSelecionada || 0) > 0 && Number(item.freteRealizado || 0) > 0 && Number(item.freteSelecionada || 0) < Number(item.freteRealizado || 0));
  const ganhaTabelas = item.statusSelecionada === 'Ganharia';
  const temConcorrencia = Number(item.concorrentes || 0) > 1;

  // Tabela x tabela: só conta a disputa entre tabelas (sem frete realizado).
  if (item.fonteBaseComparativa === 'MEDIA_TABELAS') {
    if (ganhaTabelas) return { label: temConcorrencia ? 'Ganha (1º)' : 'Vencedor', bg: '#dcfce7', color: '#15803d', icon: '✅' };
    return { label: 'Perde para concorrente', bg: '#fee2e2', color: '#dc2626', icon: '❌' };
  }

  if (!temConcorrencia) {
    if (ganhaRealizado) return { label: 'Vencedor', bg: '#dcfce7', color: '#15803d', icon: '✅' };
    return { label: 'Acima do realizado', bg: '#fee2e2', color: '#dc2626', icon: '❌' };
  }

  // Regra corrigida:
  // "Ganharia" só pode ser usado quando a tabela também é mais barata que o realizado.
  // Quando a tabela fica em 1º entre as tabelas, mas está acima do frete realizado,
  // o status correto é "Acima do realizado", não "Ganha concorrência".
  if (ganhaRealizado && ganhaTabelas) return { label: 'Ganha tudo', bg: '#dcfce7', color: '#15803d', icon: '✅' };
  if (ganhaRealizado && !ganhaTabelas) return { label: 'Ganha realizado', bg: '#fef3c7', color: '#b45309', icon: '💰' };
  if (!ganhaRealizado && ganhaTabelas && temConcorrencia) return { label: 'Acima do realizado', bg: '#dbeafe', color: '#1d4ed8', icon: '⚠️' };
  if (!ganhaRealizado) return { label: 'Acima do realizado', bg: '#fee2e2', color: '#dc2626', icon: '❌' };

  return { label: 'Perde para concorrente', bg: '#fff7f0', color: '#c2410c', icon: '⚠️' };
}

export default function SimuladorPage({ transportadoras = [] }) {
  const [aba, setAba] = useState('simples');
  const [grade, setGrade] = useState(getGradeInicial());
  const [gradeFonte, setGradeFonte] = useState('local');
  const [gradeStatus, setGradeStatus] = useState('Grade carregada do navegador.');
  const [salvandoGrade, setSalvandoGrade] = useState(false);
  const [opcoesOnline, setOpcoesOnline] = useState({
    transportadoras: [],
    origens: [],
    canais: [],
    origensPorTransportadora: {},
    canaisPorTransportadora: {},
    origensPorCanal: {},
    municipiosIbge: [],
    fonte: '',
    atualizadoEm: '',
  });
  const [carregandoOpcoes, setCarregandoOpcoes] = useState(false);
  const [negociacoesSimuladorBase, setNegociacoesSimulador] = useState([]);
  // Duas negociações sem rótulo com a mesma transportadora+origem+rodada
  // ganham a data de criação no rótulo, para o simulador separar uma da outra.
  const negociacoesSimulador = useMemo(
    () => marcarDesambiguacaoNegociacoesSimulador(negociacoesSimuladorBase),
    [negociacoesSimuladorBase]
  );
  const [carregandoNegociacoesSimulador, setCarregandoNegociacoesSimulador] = useState(false);
  const [erroNegociacoesSimulador, setErroNegociacoesSimulador] = useState('');
  const [negociacoesAtualizadasEm, setNegociacoesAtualizadasEm] = useState('');
  // Etapa de carregamento das negociações (status claro por fase):
  // '' | 'lista' | 'detalhe' | 'concluido' | 'erro'
  const [etapaNegociacoesSimulador, setEtapaNegociacoesSimulador] = useState('');
  const [carregandoDetalheNegociacao, setCarregandoDetalheNegociacao] = useState(false);
  const negociacoesHidratadasRef = useRef(new Set());
  const capasNegociacaoCarregadasRef = useRef(false);
  const [incluirNegociacoesRealizado, setIncluirNegociacoesRealizado] = useState(false);
  const [compararConcorrentesRealizado, setCompararConcorrentesRealizado] = useState(false);
  // Aba 'Análise de tabela (realizado)': mesma tela/motor do realizado, mas as
  // tabelas competem entre si usando peso/cubagem/rota dos CT-es (sem o frete pago).
  const [modoTabelaVsTabela, setModoTabelaVsTabela] = useState(false);
  const [transportadorasForaDisputa, setTransportadorasForaDisputa] = useState([]);
  const cacheBaseTabelaRef = useRef(null);
  const primeiraRenderForaDisputaRef = useRef(true);
  const [considerarRealizadoNaAnalise, setConsiderarRealizadoNaAnalise] = useState(false);
  const [diagnosticoAusenciaAtivo, setDiagnosticoAusenciaAtivo] = useState(false);
  const [incluirCpsLogRealizado, setIncluirCpsLogRealizado] = useState(false);
  const [incluirCpComercialRealizado, setIncluirCpComercialRealizado] = useState(
    () => carregarConfiguracaoBaseCte().incluirCpComercial,
  );
  const [incluirTodosTomadoresRealizado, setIncluirTodosTomadoresRealizado] = useState(false);
  const [baseRealizadoTracking, setBaseRealizadoTracking] = useState('com_tracking'); // 'com_tracking' | 'todos'
  const [baseOficialRealizadoSelecionada, setBaseOficialRealizadoSelecionada] = useState([]);
  const [carregandoBaseOficialRealizado, setCarregandoBaseOficialRealizado] = useState(false);

  // Ao abrir o simulador, carrega TODAS as negociações disponíveis pra simular
  // (sem filtro de canal) para que apareçam como concorrentes "(negociação)" em
  // todas as abas (simples, por transportadora, análise). Silencioso; o Realizado
  // continua re-hidratando por canal quando precisa.
  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const completas = await buscarTabelasNegociacaoParaSimulacao({ tipoTabela: 'FRACIONADO' });
        if (!ativo || !completas?.length) return;
        completas.forEach((tabela) => negociacoesHidratadasRef.current.add(tabela.id));
        capasNegociacaoCarregadasRef.current = true;
        setNegociacoesSimulador((prev) => (prev && prev.length ? prev : completas));
        setNegociacoesAtualizadasEm(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
      } catch { /* silencioso — não bloqueia o simulador */ }
    })();
    return () => { ativo = false; };
  }, []);
  const [opcoesAvancadasRealizadoAberto, setOpcoesAvancadasRealizadoAberto] = useState(false);
  const [salvandoResultadoNegociacao, setSalvandoResultadoNegociacao] = useState(false);
  const [erroOpcoes, setErroOpcoes] = useState('');
  const [municipiosIbge, setMunicipiosIbge] = useState([]);

  const lookup = useMemo(() => buildLookupTables(transportadoras), [transportadoras]);
  const { cidadePorIbge, destinosDisponiveis } = lookup;

  const municipiosDisponiveis = useMemo(() => {
    const fonte = municipiosIbge.length ? municipiosIbge : opcoesOnline.municipiosIbge || [];
    const porIbge = new Map();
    (fonte || []).forEach((item) => {
      if (item?.ibge && item?.cidade) porIbge.set(String(item.ibge), item);
    });
    return [...porIbge.values()].sort((a, b) => `${a.cidade}/${a.uf}`.localeCompare(`${b.cidade}/${b.uf}`, 'pt-BR'));
  }, [municipiosIbge, opcoesOnline.municipiosIbge]);

  const cidadePorIbgeCompleto = useMemo(() => {
    const mapa = new Map(cidadePorIbge || []);
    municipiosDisponiveis.forEach((item) => {
      if (item.ibge && item.cidade) mapa.set(String(item.ibge), item.uf ? `${item.cidade}/${item.uf}` : item.cidade);
    });
    return mapa;
  }, [cidadePorIbge, municipiosDisponiveis]);

  const municipioPorIbge = useMemo(() => {
    const mapa = new Map();
    municipiosDisponiveis.forEach((item) => mapa.set(String(item.ibge), item));
    return mapa;
  }, [municipiosDisponiveis]);

  const municipioPorCidade = useMemo(() => {
    const mapa = new Map();
    municipiosDisponiveis.forEach((item) => {
      const cidade = normalizeBuscaIbge(item.cidade);
      const cidadeUf = normalizeBuscaIbge(`${item.cidade}/${item.uf}`);
      if (cidade && !mapa.has(cidade)) mapa.set(cidade, item);
      if (cidadeUf && !mapa.has(cidadeUf)) mapa.set(cidadeUf, item);
    });
    return mapa;
  }, [municipiosDisponiveis]);

  // Índice dedicado ao resolvedor do realizado, com as regras de casamento
  // (DF, sufixo de UF, parêntese e chave compacta p/ apóstrofo).
  const indiceIbgeRealizado = useMemo(() => {
    const porChave = new Map();
    const porCompacto = new Map();
    municipiosDisponiveis.forEach((item) => {
      const ibge = String(item.ibge || item.codigo_ibge || item.codigo || '').replace(/\D/g, '').slice(0, 7);
      const cidade = item.cidade || item.nome || item.municipio || '';
      const uf = item.uf || item.estado || '';
      if (!ibge || !cidade) return;
      const c = normalizarCidadeIbge(cidade);
      const comp = compactarCidadeIbge(cidade);
      const cUf = uf ? normalizarCidadeIbge(`${cidade}/${uf}`) : '';
      const compUf = uf ? compactarCidadeIbge(`${cidade}/${uf}`) : '';
      if (c && !porChave.has(c)) porChave.set(c, ibge);
      if (cUf && !porChave.has(cUf)) porChave.set(cUf, ibge);
      if (comp && !porCompacto.has(comp)) porCompacto.set(comp, ibge);
      if (compUf && !porCompacto.has(compUf)) porCompacto.set(compUf, ibge);
    });
    return { porChave, porCompacto };
  }, [municipiosDisponiveis]);

  const canaisLocal = useMemo(() => [...new Set(transportadoras.flatMap((item) => (item.origens || []).map((origem) => origem.canal)).filter(Boolean))], [transportadoras]);
  const origensLocal = useMemo(() => [...new Set(transportadoras.flatMap((item) => (item.origens || []).map((origem) => origem.cidade)).filter(Boolean))].sort(), [transportadoras]);
  // "AMBOS" é conceito de cadastro (tabela serve aos dois canais), não um canal
  // de simulação — expande em ATACADO/B2C para não aparecer no seletor.
  const canais = useMemo(() => {
    const base = opcoesOnline.canais?.length ? opcoesOnline.canais : canaisLocal.length ? canaisLocal : ['ATACADO'];
    const expandidos = expandirCanaisCadastro(base);
    return expandidos.length ? expandidos : ['ATACADO'];
  }, [opcoesOnline.canais, canaisLocal]);
  const todasOrigens = useMemo(() => (opcoesOnline.origens?.length ? opcoesOnline.origens : origensLocal), [opcoesOnline.origens, origensLocal]);

  const todosDestinosComCidade = useMemo(() => {
    const porIbge = new Map();

    destinosDisponiveis.forEach((ibge) => {
      porIbge.set(String(ibge), {
        ibge: String(ibge),
        cidade: getCidadeByIbge(ibge, cidadePorIbgeCompleto),
        uf: getUfByIbge(ibge),
      });
    });

    municipiosDisponiveis.forEach((item) => {
      if (!porIbge.has(String(item.ibge))) porIbge.set(String(item.ibge), item);
    });

    return [...porIbge.values()].sort((a, b) => `${a.cidade}/${a.uf}`.localeCompare(`${b.cidade}/${b.uf}`, 'pt-BR'));
  }, [destinosDisponiveis, cidadePorIbgeCompleto, municipiosDisponiveis]);

  const [origemSimples, setOrigemSimples] = useState('');
  const [destinoCodigo, setDestinoCodigo] = useState('');
  const [canalSimples, setCanalSimples] = useState(canais[0] || 'ATACADO');
  const [pesoSimples, setPesoSimples] = useState('');
  const [nfSimples, setNfSimples] = useState('');
  const [resultadoSimples, setResultadoSimples] = useState([]);
  const [incluirNegociacoesSimples, setIncluirNegociacoesSimples] = useState(false);

  const [origemProduto, setOrigemProduto] = useState('');
  const [destinoCodigoProduto, setDestinoCodigoProduto] = useState('');
  const [canalProduto, setCanalProduto] = useState(canais[0] || 'ATACADO');
  const [buscaProduto, setBuscaProduto] = useState('');
  // Guarda o produto inteiro (não só o id) pra seleção sobreviver quando o filtro de busca muda.
  const [produtosSelecionadosMapa, setProdutosSelecionadosMapa] = useState(new Map());
  const produtosSelecionadosIds = new Set(produtosSelecionadosMapa.keys());
  const [somenteComEstoque, setSomenteComEstoque] = useState(false);
  const [quantidadeProduto, setQuantidadeProduto] = useState('');
  const [mapeandoOrigensComEstoque, setMapeandoOrigensComEstoque] = useState(false);
  const [origensEstoqueProduto, setOrigensEstoqueProduto] = useState([]);
  const [origensEstoqueSelecionadas, setOrigensEstoqueSelecionadas] = useState(new Set());
  const [nfProduto, setNfProduto] = useState('');
  const [usarPrazoProduto, setUsarPrazoProduto] = useState(true);
  const [resultadoProduto, setResultadoProduto] = useState([]);
  const [produtosCatalogo, setProdutosCatalogo] = useState([]);
  const [carregandoProdutos, setCarregandoProdutos] = useState(false);
  const [estoquePorCodigoProduto, setEstoquePorCodigoProduto] = useState(new Map());
  const produtosComEstoqueInfo = produtosCatalogo.map((item) => ({
    ...item,
    disponivel: estoquePorCodigoProduto.get(String(item.codigo).toUpperCase())?.disponivel ?? null,
  }));
  const produtosListaProduto = produtosComEstoqueInfo;
  const produtosSelecionadosBase = Array.from(produtosSelecionadosMapa.values());
  const produtosSelecionados = somenteComEstoque
    ? produtosSelecionadosBase.filter((item) => Number(item.disponivel) > 0)
    : produtosSelecionadosBase;

  const [coberturaProduto, setCoberturaProduto] = useState([]);
  const [origensSelecionadasProduto, setOrigensSelecionadasProduto] = useState(new Set());
  const [carregandoCoberturaProduto, setCarregandoCoberturaProduto] = useState(false);
  const [erroCoberturaProduto, setErroCoberturaProduto] = useState('');

  useEffect(() => {
    if (aba !== 'produto') return;
    let cancelado = false;
    setCarregandoProdutos(true);
    listarProdutosCatalogo({ busca: buscaProduto })
      .then(async (lista) => {
        if (cancelado) return;
        setProdutosCatalogo(lista);
        try {
          setEstoquePorCodigoProduto(await listarEstoquePorCodigos(lista.map((item) => item.codigo)));
        } catch {
          setEstoquePorCodigoProduto(new Map());
        }
      })
      .catch(() => { if (!cancelado) setProdutosCatalogo([]); })
      .finally(() => { if (!cancelado) setCarregandoProdutos(false); });
    return () => { cancelado = true; };
  }, [aba, buscaProduto]);

  const alternarProdutoSelecionado = (id) => {
    const produto = produtosComEstoqueInfo.find((item) => item.id === id);
    setProdutosSelecionadosMapa((atual) => {
      const novo = new Map(atual);
      if (novo.has(id)) novo.delete(id); else if (produto) novo.set(id, produto);
      return novo;
    });
  };

  const [transportadora, setTransportadora] = useState('');
  const [canalTransportadora, setCanalTransportadora] = useState(canais[0] || 'ATACADO');
  const [origemTransportadora, setOrigemTransportadora] = useState('');
  const [destinoTransportadora, setDestinoTransportadora] = useState('');
  const [pesoTransportadora, setPesoTransportadora] = useState('');
  const [nfTransportadora, setNfTransportadora] = useState('');
  const [modoLista, setModoLista] = useState(false);
  const [listaCodigos, setListaCodigos] = useState('');
  const [resultadoTransportadora, setResultadoTransportadora] = useState([]);
  const [incluirNegociacoesTransportadora, setIncluirNegociacoesTransportadora] = useState(false);

  const [transportadoraAnalise, setTransportadoraAnalise] = useState('');
  const [canalAnalise, setCanalAnalise] = useState(canais[0] || 'ATACADO');
  const [origemAnalise, setOrigemAnalise] = useState('');
  const [ufAnalise, setUfAnalise] = useState('');
  const [resultadoAnalise, setResultadoAnalise] = useState(null);
  const [incluirNegociacoesAnalise, setIncluirNegociacoesAnalise] = useState(false);

  const [canalCobertura, setCanalCobertura] = useState(canais[0] || 'ATACADO');
  const [origemCobertura, setOrigemCobertura] = useState('');
  const [transportadoraCobertura, setTransportadoraCobertura] = useState('');
  const [ufCobertura, setUfCobertura] = useState('');
  const [resultadoCobertura, setResultadoCobertura] = useState(null);
  const [incluirNegociacoesCobertura, setIncluirNegociacoesCobertura] = useState(false);

  const [canalOrigem, setCanalOrigem] = useState(canais[0] || 'ATACADO');
  const [origemOrigem, setOrigemOrigem] = useState('');
  const [buscarOrigemOrigem, setBuscarOrigemOrigem] = useState('');
  const [ufDestinoOrigem, setUfDestinoOrigem] = useState('');
  const [inicioOrigem, setInicioOrigem] = useState('');
  const [fimOrigem, setFimOrigem] = useState('');
  const [usarRealizadoOrigem, setUsarRealizadoOrigem] = useState(true);
  const [resultadoOrigem, setResultadoOrigem] = useState(null);
  const [incluirNegociacoesOrigem, setIncluirNegociacoesOrigem] = useState(false);
  const [detalheOrigemAberto, setDetalheOrigemAberto] = useState('');

  const [transportadoraRealizado, setTransportadoraRealizado] = useState('');
  const [canalRealizado, setCanalRealizado] = useState(canais[0] || 'ATACADO');
  const [modoRealizado, setModoRealizado] = useState('malha');
  const [origemRealizado, setOrigemRealizado] = useState('');
  const [origensRealizadoMarcadas, setOrigensRealizadoMarcadas] = useState([]);
  const [origensRealizadoAberto, setOrigensRealizadoAberto] = useState(false);
  const [destinoRealizado, setDestinoRealizado] = useState('');
  const [ufOrigemRealizado, setUfOrigemRealizado] = useState('');
  const [ufDestinoRealizado, setUfDestinoRealizado] = useState('');
  const [ufsDestinoRealizado, setUfsDestinoRealizado] = useState([]);
  const [ufDestinoRealizadoAberto, setUfDestinoRealizadoAberto] = useState(false);
  const [inicioRealizado, setInicioRealizado] = useState('');
  const [fimRealizado, setFimRealizado] = useState('');
  const [limiteRealizado, setLimiteRealizado] = useState(200000);
  const [resultadoRealizado, setResultadoRealizado] = useState(null);
  const [analisesMensaisRealizado, setAnalisesMensaisRealizado] = useState([]);
  const [analiseMensalRealizadoId, setAnaliseMensalRealizadoId] = useState('');
  const [carregandoAnaliseMensalRealizado, setCarregandoAnaliseMensalRealizado] = useState(false);
  const [salvandoAnaliseMensalRealizado, setSalvandoAnaliseMensalRealizado] = useState(false);
  const [feedbackAnaliseMensalRealizado, setFeedbackAnaliseMensalRealizado] = useState('');
  const [nomesRealizadoParaComparar, setNomesRealizadoParaComparar] = useState([]);
  const [buscaNomeRealizadoComparacao, setBuscaNomeRealizadoComparacao] = useState('');
  // --- Fluxo em duas etapas: Buscar CT-es -> Simular ---
  // baseRealizadoCarregada guarda a base navegável (tipo BI) já buscada/enriquecida
  // e o contexto necessário para a simulação rodar só sobre o que está na tela.
  const [baseRealizadoCarregada, setBaseRealizadoCarregada] = useState(null);
  const [buscandoCtesRealizado, setBuscandoCtesRealizado] = useState(false);
  // Quando true, usa volumes/cubagem da própria base (sem consultar o tracking)
  // e considera só os CT-es completos. Caminho rápido, depende da base enriquecida.
  // Padrão desligado por enquanto: a base pré-gravada (realizado_local_ctes)
  // ainda tem cubagem antiga incorreta em algumas competências (ver "Corrigir
  // cubagem de TODA a base" em Gestão Base CT-e). Até isso ser resincronizado,
  // o padrão cruza o Tracking ao vivo em vez de confiar no valor já gravado.
  const [apenasDadosCompletosRealizado, setApenasDadosCompletosRealizado] = useState(false);
  // Enquanto a cubagem do Tracking não está 100% validada, o padrão é usar o peso
  // real do CT-e (ignora cubagem por completo) em vez do maior entre peso e peso
  // cubado. O percentual de contingência serve pra simular, de forma controlada,
  // o efeito que a cubagem teria no peso — plano B até a fórmula ser validada.
  const [usarPesoCteRealizado, setUsarPesoCteRealizado] = useState(false);
  // Persistidos em localStorage: sem isso, um F5 zerava esses campos e o
  // usuário precisava redigitar transportadora/origem toda vez, caindo de
  // volta no nome ruim da negociação ("Gbex Reajuste" em vez de "GUANABARA
  // EXPRESS") e fazendo a comparação falhar silenciosamente de novo.
  const [compararTabelaAtualReajuste, setCompararTabelaAtualReajuste] = useState(
    () => localStorage.getItem('sim-comparar-tabela-atual-reajuste') === '1'
  );
  const [usarTabelaAtualComoBaseRealizado, setUsarTabelaAtualComoBaseRealizado] = useState(
    () => localStorage.getItem('sim-usar-tabela-atual-como-base-realizado') === '1'
  );
  const [tabelaAtualReajusteOverride, setTabelaAtualReajusteOverride] = useState(
    () => localStorage.getItem('sim-tabela-atual-reajuste-nome') || ''
  );
  const [origemAtualReajusteOverride, setOrigemAtualReajusteOverride] = useState(
    () => localStorage.getItem('sim-tabela-atual-reajuste-origem') || ''
  );

  useEffect(() => {
    localStorage.setItem('sim-comparar-tabela-atual-reajuste', compararTabelaAtualReajuste ? '1' : '0');
  }, [compararTabelaAtualReajuste]);
  useEffect(() => {
    localStorage.setItem('sim-usar-tabela-atual-como-base-realizado', usarTabelaAtualComoBaseRealizado ? '1' : '0');
  }, [usarTabelaAtualComoBaseRealizado]);
  useEffect(() => {
    localStorage.setItem('sim-tabela-atual-reajuste-nome', tabelaAtualReajusteOverride);
  }, [tabelaAtualReajusteOverride]);
  useEffect(() => {
    localStorage.setItem('sim-tabela-atual-reajuste-origem', origemAtualReajusteOverride);
  }, [origemAtualReajusteOverride]);
  const [percentualContingenciaPesoRealizado, setPercentualContingenciaPesoRealizado] = useState(0);
  const [atualizandoNegociacaoRealizado, setAtualizandoNegociacaoRealizado] = useState(false);
  const [recarregarMalhaOficialRealizado, setRecarregarMalhaOficialRealizado] = useState(0);

  // Filtros tipo BI aplicados sobre a base carregada (antes de simular).
  const [biTransportadorasRealizado, setBiTransportadorasRealizado] = useState([]); // preenchido = modo seleção manual
  const [biTransportadorasExcluidasRealizado, setBiTransportadorasExcluidasRealizado] = useState([]); // preenchido = Todas, exceto...
  const [biTranspRealizadoAberto, setBiTranspRealizadoAberto] = useState(false);
  const [biOrigemRealizado, setBiOrigemRealizado] = useState('');
  const [biDestinoRealizado, setBiDestinoRealizado] = useState('');
  const [biUfOrigemRealizado, setBiUfOrigemRealizado] = useState('');
  const [biUfDestinoRealizado, setBiUfDestinoRealizado] = useState('');
  const [biCanalRealizado, setBiCanalRealizado] = useState('');
  const [biPesoMinRealizado, setBiPesoMinRealizado] = useState('');
  const [biPesoMaxRealizado, setBiPesoMaxRealizado] = useState('');

  const limparFiltrosBiRealizado = () => {
    setBiTransportadorasRealizado([]);
    setBiTransportadorasExcluidasRealizado([]);
    setBiOrigemRealizado('');
    setBiDestinoRealizado('');
    setBiUfOrigemRealizado('');
    setBiUfDestinoRealizado('');
    setBiCanalRealizado('');
    setBiPesoMinRealizado('');
    setBiPesoMaxRealizado('');
  };

  const toggleBiTransportadoraRealizado = (nome) => {
    if (!nome) {
      setBiTransportadorasRealizado([]);
      setBiTransportadorasExcluidasRealizado([]);
      return;
    }

    // Regra UX 4.21b:
    // - Quando está em "Todas", clicar em uma transportadora DESMARCA/EXCLUI aquela transportadora.
    // - Quando está em seleção manual, clicar alterna a seleção manual.
    // Isso evita precisar marcar todas as transportadoras só para retirar uma ou duas.
    if (biTransportadorasRealizado.length) {
      setBiTransportadorasExcluidasRealizado([]);
      setBiTransportadorasRealizado((selecionadasAtuais) => (
        selecionadasAtuais.includes(nome)
          ? selecionadasAtuais.filter((item) => item !== nome)
          : [...selecionadasAtuais, nome]
      ));
      return;
    }

    setBiTransportadorasExcluidasRealizado((excluidasAtuais) => (
      excluidasAtuais.includes(nome)
        ? excluidasAtuais.filter((item) => item !== nome)
        : [...excluidasAtuais, nome]
    ));
  };

  // "Desmarcar todas" parte do mesmo mecanismo de exclusao (nao do modo de
  // selecao manual), pra que clicar numa transportadora depois simplesmente a
  // reinclua — assim da pra escolher so 1 ou 2 sem precisar desmarcar o resto.
  const desmarcarTodasBiTransportadorasRealizado = () => {
    setBiTransportadorasRealizado([]);
    setBiTransportadorasExcluidasRealizado(opcoesBiRealizado.transportadoras.map((item) => item.nome));
  };
  const [filtroDetalhe, setFiltroDetalhe] = useState('');
  const [paginaDetalhe, setPaginaDetalhe] = useState(0);
  const DETALHE_POR_PAGINA = 50;
  const [linhasExpandidas, setLinhasExpandidas] = useState(new Set());
  const [abaDetalheRealizado, setAbaDetalheRealizado] = useState('ctes'); // 'ctes' | 'uf'
  const [abaLaudoRealizado, setAbaLaudoRealizado] = useState('diretoria');
  const [feedbackCopiaLaudo, setFeedbackCopiaLaudo] = useState('');
  const [laudoVisualAberto, setLaudoVisualAberto] = useState(null);
  const [salvandoLaudosVisuais, setSalvandoLaudosVisuais] = useState(false);
  const [secoesFechadas, setSecoesFechadas] = useState(new Set(['laudo', 'transp-realizado', 'rotas-perda-box', 'diagnostico-resumo']));
  const toggleSecao = (id) => setSecoesFechadas((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const secaoAberta = (id) => !secoesFechadas.has(id);
  const laudosEmailRealizado = useMemo(() => gerarLaudosEmailRealizado(resultadoRealizado), [resultadoRealizado]);
  const laudoEmailAtual = laudosEmailRealizado?.[abaLaudoRealizado] || null;

  const [carregandoSimulacao, setCarregandoSimulacao] = useState(false);
  const [erroSimulacao, setErroSimulacao] = useState('');
  // Modo "dividir simulação": processa o realizado em parcelas de 5 dias com
  // checkpoint local e unificação manual no final.
  const [dividirSimulacaoRealizado, setDividirSimulacaoRealizado] = useState(false);
  const [parcelasSimulacaoInfo, setParcelasSimulacaoInfo] = useState(null);
  const parcelasSimulacaoRef = useRef(null);
  const simulacaoRealizadoEmCursoRef = useRef(false);
  const buscaRealizadoAbortRef = useRef(null);
  const timerProcessamentoRef = useRef(null);
  const hideProcessamentoRef = useRef(null);
  const [processamentoUi, setProcessamentoUi] = useState({
    ativo: false,
    titulo: '',
    mensagem: '',
    percentual: 0,
  });

  const limparTimersProcessamento = () => {
    if (timerProcessamentoRef.current) {
      clearInterval(timerProcessamentoRef.current);
      timerProcessamentoRef.current = null;
    }
    if (hideProcessamentoRef.current) {
      clearTimeout(hideProcessamentoRef.current);
      hideProcessamentoRef.current = null;
    }
  };

  const iniciarProcessamentoUi = (titulo, mensagem, percentualInicial = 8) => {
    limparTimersProcessamento();
    setProcessamentoUi({
      ativo: true,
      titulo,
      mensagem,
      percentual: percentualInicial,
    });
  };

  const atualizarProcessamentoUi = (mensagem, percentual = null) => {
    setProcessamentoUi((prev) => ({
      ...prev,
      ativo: true,
      mensagem: mensagem || prev.mensagem,
      percentual: percentual === null ? prev.percentual : percentual,
    }));
  };

  const finalizarProcessamentoUi = (tituloFinal = 'Processamento concluído', mensagemFinal = 'Resultado carregado.', percentualFinal = 100) => {
    limparTimersProcessamento();
    setProcessamentoUi((prev) => ({
      ...prev,
      ativo: true,
      titulo: tituloFinal,
      mensagem: mensagemFinal,
      percentual: percentualFinal,
    }));

    hideProcessamentoRef.current = setTimeout(() => {
      setProcessamentoUi({
        ativo: false,
        titulo: '',
        mensagem: '',
        percentual: 0,
      });
      hideProcessamentoRef.current = null;
    }, 900);
  };

  const limparProcessamentoUi = () => {
    limparTimersProcessamento();
    setProcessamentoUi({
      ativo: false,
      titulo: '',
      mensagem: '',
      percentual: 0,
    });
  };

  const cancelarBuscaRealizado = () => {
    if (buscaRealizadoAbortRef.current) {
      buscaRealizadoAbortRef.current.abort();
      buscaRealizadoAbortRef.current = null;
    }
    simulacaoRealizadoEmCursoRef.current = false;
    setBuscandoCtesRealizado(false);
    setCarregandoSimulacao(false);
    limparProcessamentoUi();
    setErroSimulacao('Processamento cancelado pelo usuário. Nenhum resultado parcial foi salvo.');
  };

  const origensPorCanalSimples = useMemo(() => {
    const origensNegociacao = extrairOrigensCapasNegociacaoSimulador(negociacoesSimulador, canalSimples);
    const online = opcoesOnline.origensPorCanal?.[canalSimples];
    if (online?.length) return valoresUnicosValidos([...online, ...origensNegociacao]).sort((a, b) => a.localeCompare(b, 'pt-BR'));

    const locais = transportadoras.flatMap((item) =>
      (item.origens || [])
        .filter((origem) => canalOrigemAtende(origem.canal, canalSimples))
        .map((origem) => origem.cidade)
        .filter(Boolean)
    );

    return valoresUnicosValidos([...(locais.length ? locais : todasOrigens), ...origensNegociacao]).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [opcoesOnline.origensPorCanal, canalSimples, transportadoras, todasOrigens, negociacoesSimulador]);
  const atualizarOpcoesSimulador = async () => {
    setCarregandoOpcoes(true);
    setErroOpcoes('');
    try {
      const opcoes = await carregarOpcoesSimuladorDb();
      setOpcoesOnline(opcoes || {});
      if (opcoes?.municipiosIbge?.length) {
        setMunicipiosIbge(opcoes.municipiosIbge);
      } else {
        const municipios = await carregarMunicipiosIbgeDb();
        setMunicipiosIbge(municipios || []);
      }
      return opcoes;
    } catch (error) {
      setErroOpcoes(error.message || 'Erro ao carregar opções do simulador no Supabase.');
      return null;
    } finally {
      setCarregandoOpcoes(false);
    }
  };


  // Carrega apenas a LISTA LEVE (capas) das negociações. Resolve rápido e
  // sempre finaliza o loading — nunca deixa preso em "atualizando negociações...".
  // Os itens/rotas/taxas só são buscados quando a negociação é selecionada.
  const carregarNegociacoesSimulador = async () => {
    setCarregandoNegociacoesSimulador(true);
    setErroNegociacoesSimulador('');
    setEtapaNegociacoesSimulador('lista');

    try {
      const capas = marcarDesambiguacaoNegociacoesSimulador(await listarCapasNegociacaoParaSimulacao({ tipoTabela: 'FRACIONADO' }));

      // Preserva os detalhes já hidratados (itens/taxas) ao recarregar a lista,
      // para não perder o que já foi buscado da negociação selecionada.
      setNegociacoesSimulador((anteriores) => {
        const detalhesPorId = new Map();
        (anteriores || []).forEach((tabela) => {
          if (tabela?.tabelas_negociacao_itens || tabela?.tabelas_negociacao_taxas_destino) {
            detalhesPorId.set(tabela.id, tabela);
          }
        });

        const idsAtuais = new Set((capas || []).map((capa) => capa.id));
        // Limpa do controle de hidratação as negociações que não existem mais.
        negociacoesHidratadasRef.current.forEach((id) => {
          if (!idsAtuais.has(id)) negociacoesHidratadasRef.current.delete(id);
        });

        return (capas || []).map((capa) => {
          const detalhe = detalhesPorId.get(capa.id);
          if (!detalhe) return capa;
          return {
            ...capa,
            tabelas_negociacao_itens: detalhe.tabelas_negociacao_itens,
            tabelas_negociacao_taxas_destino: detalhe.tabelas_negociacao_taxas_destino,
          };
        });
      });

      setNegociacoesAtualizadasEm(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
      setEtapaNegociacoesSimulador('concluido');
      capasNegociacaoCarregadasRef.current = true;
      return capas || [];
    } catch (error) {
      setErroNegociacoesSimulador(error.message || 'Erro ao carregar a lista de negociações para simulação.');
      setEtapaNegociacoesSimulador('erro');
      return [];
    } finally {
      setCarregandoNegociacoesSimulador(false);
    }
  };

  // Hidrata UMA negociação (itens/rotas/taxas) sob demanda e mescla na lista.
  // Idempotente: não rebusca a mesma negociação já hidratada.
  const hidratarNegociacaoSimulador = async (capa) => {
    if (!capa?.id) return null;
    if (negociacoesHidratadasRef.current.has(capa.id)) return capa;

    setCarregandoDetalheNegociacao(true);
    setErroNegociacoesSimulador('');
    setEtapaNegociacoesSimulador('detalhe');

    try {
      const detalhada = await carregarDetalhesNegociacaoParaSimulacao(capa);
      negociacoesHidratadasRef.current.add(capa.id);
      setNegociacoesSimulador((anteriores) => (anteriores || []).map((tabela) => (
        tabela.id === capa.id ? { ...tabela, ...detalhada } : tabela
      )));
      setEtapaNegociacoesSimulador('concluido');
      return detalhada;
    } catch (error) {
      setErroNegociacoesSimulador(error.message || 'Erro ao carregar os detalhes da negociação selecionada.');
      setEtapaNegociacoesSimulador('erro');
      return null;
    } finally {
      setCarregandoDetalheNegociacao(false);
    }
  };

  // Hidrata TODAS as negociações do canal ativo de uma vez (apenas itens/taxas
  // das tabelas do canal/origem/filtro atual). Usado ao comparar a simulação
  // com várias tabelas em negociação ao mesmo tempo. Mostra loading claro e
  // sempre finaliza.
  const hidratarNegociacoesCanalSimulador = async () => {
    if (!capasNegociacaoCarregadasRef.current) {
      await carregarNegociacoesSimulador();
    }

    setCarregandoNegociacoesSimulador(true);
    setErroNegociacoesSimulador('');
    setEtapaNegociacoesSimulador('detalhe');

    try {
      const filtros = { tipoTabela: 'FRACIONADO' };
      if (canalRealizado) filtros.canal = canalRealizado;
      const completas = await buscarTabelasNegociacaoParaSimulacao(filtros);
      const detalhePorId = new Map((completas || []).map((tabela) => [tabela.id, tabela]));
      (completas || []).forEach((tabela) => negociacoesHidratadasRef.current.add(tabela.id));

      setNegociacoesSimulador((anteriores) => {
        const base = (anteriores && anteriores.length) ? anteriores : (completas || []);
        return base.map((tabela) => {
          const detalhe = detalhePorId.get(tabela.id);
          return detalhe ? { ...tabela, ...detalhe } : tabela;
        });
      });

      setNegociacoesAtualizadasEm(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
      setEtapaNegociacoesSimulador('concluido');
    } catch (error) {
      setErroNegociacoesSimulador(error.message || 'Erro ao carregar as negociações do canal para comparação.');
      setEtapaNegociacoesSimulador('erro');
    } finally {
      setCarregandoNegociacoesSimulador(false);
    }
  };

  const carregarNegociacoesCompletasCanalSimulador = async (canal = '') => {
    const canalFiltro = canal || canalRealizado || canalSimples || canalTransportadora || canalAnalise || canalOrigem || canalCobertura || '';
    setCarregandoNegociacoesSimulador(true);
    setErroNegociacoesSimulador('');
    setEtapaNegociacoesSimulador('detalhe');

    try {
      const completas = await executarComTimeout(buscarTabelasNegociacaoParaSimulacao({
        tipoTabela: 'FRACIONADO',
        canal: canalFiltro,
      }), 10000);
      const detalhePorId = new Map((completas || []).map((tabela) => [tabela.id, tabela]));
      (completas || []).forEach((tabela) => negociacoesHidratadasRef.current.add(tabela.id));

      setNegociacoesSimulador((anteriores) => {
        const ids = new Set((anteriores || []).map((tabela) => tabela.id));
        const mescladas = (anteriores || []).map((tabela) => {
          const detalhe = detalhePorId.get(tabela.id);
          return detalhe ? { ...tabela, ...detalhe } : tabela;
        });
        (completas || []).forEach((tabela) => {
          if (!ids.has(tabela.id)) mescladas.push(tabela);
        });
        return mescladas;
      });

      setNegociacoesAtualizadasEm(new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
      setEtapaNegociacoesSimulador('concluido');
      return completas || [];
    } catch (error) {
      setErroNegociacoesSimulador(error.message || 'Erro ao carregar as negociações para simulação.');
      setEtapaNegociacoesSimulador('erro');
      return [];
    } finally {
      setCarregandoNegociacoesSimulador(false);
    }
  };

  const carregarNegociacoesComparacaoSimulador = async ({
    canal = '',
    origem = '',
    transportadoraSelecionada = '',
    ibgesDestino = [],
    ufsDestino = [],
  } = {}) => {
    let capasBase = negociacoesSimulador || [];
    if (!capasNegociacaoCarregadasRef.current) {
      capasBase = await carregarNegociacoesSimulador();
    }

    const canalFiltro = normalizarCanalOperacional(canal || '');
    const origemFiltro = normalizarChaveSimulador(origem || '');
    const transportadoraNorm = normalizarTransportadoraSimulador(transportadoraSelecionada || '');

    const candidatas = capasBase.filter((tabela) => {
      if (!tabela) return false;
      const canalTabela = normalizarCanalOperacional(tabela.canal || '');
      if (canalFiltro && canalTabela && canalTabela !== canalFiltro) return false;
      if (origemFiltro) {
        const origemTabela = normalizarChaveSimulador(`${tabela.origem || tabela.cidade_origem || ''}/${tabela.uf_origem || tabela.ufOrigem || ''}`);
        const origemTabelaSemUf = normalizarChaveSimulador(tabela.origem || tabela.cidade_origem || '');
        if (origemTabela !== origemFiltro && origemTabelaSemUf !== origemFiltro) return false;
      }
      if (transportadoraNorm) {
        const labelNorm = normalizarTransportadoraSimulador(labelTabelaNegociacaoSimulador(tabela));
        const nomeNorm = normalizarTransportadoraSimulador(tabela.transportadora || '');
        const baseNorm = normalizarTransportadoraSimulador(transportadoraBaseNegociacaoSimulador(tabela));
        if (
          labelNorm === transportadoraNorm
          || nomeNorm === transportadoraNorm
          || baseNorm === transportadoraNorm
          || transportadoraCompativelSimulador(labelNorm, transportadoraSelecionada)
          || transportadoraCompativelSimulador(nomeNorm, transportadoraSelecionada)
          || transportadoraCompativelSimulador(baseNorm, transportadoraSelecionada)
        ) return true;
        return false;
      }
      return true;
    });

    if (!candidatas.length) return [];

    const ibgesRecorte = (Array.isArray(ibgesDestino) ? ibgesDestino : [ibgesDestino]).map((item) => String(item || '').trim()).filter(Boolean);
    const ufsRecorte = (Array.isArray(ufsDestino) ? ufsDestino : [ufsDestino]).map((item) => String(item || '').trim().toUpperCase()).filter(Boolean);
    const recorte = ibgesRecorte.length || ufsRecorte.length
      ? { ibgesDestino: ibgesRecorte, ufsDestino: ufsRecorte }
      : null;

    try {
      const timeoutMs = recorte ? 20000 : 90000;
      const completas = await executarComTimeout(Promise.all(
        candidatas.map((tabela) => carregarDetalhesNegociacaoParaSimulacao(tabela, recorte))
      ), timeoutMs);
      return converterTabelasNegociacaoParaSimulador(completas, { canal });
    } catch (error) {
      setErroNegociacoesSimulador(error.message || 'Erro ao carregar tabelas em negociação para comparação.');
      return [];
    }
  };

  useEffect(() => {
    atualizarOpcoesSimulador();
  }, []);

  // Ao abrir o Simulador do Realizado, carrega apenas a LISTA LEVE uma única vez.
  // Guardado por ref para não entrar em loop quando não houver negociações.
  useEffect(() => {
    if (!capasNegociacaoCarregadasRef.current && !carregandoNegociacoesSimulador) {
      carregarNegociacoesSimulador();
    }
  }, [aba]);

  useEffect(() => {
    let ativo = true;
    async function carregarGradeCentral() {
      const resultado = await carregarGradeFreteCentralizada();
      if (!ativo) return;
      setGrade(resultado.grade);
      setGradeFonte(resultado.fonte || 'local');
      setGradeStatus(resultado.mensagem || 'Grade carregada.');
    }
    carregarGradeCentral();
    return () => { ativo = false; };
  }, []);


  const executarComTimeout = (promise, ms = 120000) => Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error('Tempo limite atingido ao buscar a base. Tente filtrar por origem para reduzir a análise.')), ms);
    }),
  ]);

  const carregarBaseOnline = async (filtros) => {
    setCarregandoSimulacao(true);
    setErroSimulacao('');
    try {
      const base = await executarComTimeout(buscarBaseSimulacaoDb(filtros), 120000);
      if (Array.isArray(base) && base.length) return base;

      // Fallback para evitar cenário zero por divergência de canal/origem digitada
      // Ex.: origem digitada sem acento ou canal salvo como B2B em vez de ATACADO.
      if (filtros?.origem || filtros?.canal) {
        const fallbackSemCanal = await executarComTimeout(buscarBaseSimulacaoDb({ ...filtros, canal: '' }), 120000);
        if (Array.isArray(fallbackSemCanal) && fallbackSemCanal.length) return fallbackSemCanal;
      }

      return [];
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao buscar base online do Supabase.');
      return [];
    } finally {
      setCarregandoSimulacao(false);
    }
  };


  const carregarBaseOnlinePorUfDestino = async (filtros = {}) => {
    const ufs = Array.isArray(filtros.ufDestino)
      ? filtros.ufDestino.map((uf) => String(uf || '').trim().toUpperCase()).filter(Boolean)
      : String(filtros.ufDestino || '').split(',').map((uf) => uf.trim().toUpperCase()).filter(Boolean);

    if (ufs.length <= 1) {
      return carregarBaseOnline({ ...filtros, ufDestino: ufs[0] || '' });
    }

    const bases = [];
    for (const uf of ufs) {
      const baseUf = await carregarBaseOnline({ ...filtros, ufDestino: uf });
      if (Array.isArray(baseUf) && baseUf.length) bases.push(baseUf);
    }

    return mesclarBasesTransportadorasSimulador(bases);
  };

  const carregarMapaVinculosSimulador = async () => {
    try {
      const vinculos = await carregarVinculosTransportadoras();
      return criarMapaVinculosTransportadoras(vinculos);
    } catch (err) {
      try {
        const locais = JSON.parse(localStorage.getItem('vinculos-transportadoras') || '[]');
        return criarMapaVinculosTransportadoras(Array.isArray(locais) ? locais : []);
      } catch {
        return new Map();
      }
    }
  };

  useEffect(() => () => {
    limparTimersProcessamento();
  }, []);

  useEffect(() => {
    if (!canalSimples && canais[0]) setCanalSimples(canais[0]);
    if (!canalTransportadora && canais[0]) setCanalTransportadora(canais[0]);
    if (!canalAnalise && canais[0]) setCanalAnalise(canais[0]);
    if (!canalCobertura && canais[0]) setCanalCobertura(canais[0]);
    if (!canalOrigem && canais[0]) setCanalOrigem(canais[0]);
    if (!canalRealizado && canais[0]) setCanalRealizado(canais[0]);
  }, [canalSimples, canalTransportadora, canalAnalise, canalCobertura, canalOrigem, canalRealizado, canais]);

  const todasTransportadorasDisponiveis = useMemo(() => (
    opcoesOnline.transportadoras?.length ? opcoesOnline.transportadoras : transportadoras.map((item) => item.nome).sort()
  ), [opcoesOnline.transportadoras, transportadoras]);

  const transportadorasDisponiveis = todasTransportadorasDisponiveis;

  const transportadorasPorCanalTransportadora = useMemo(
    () => valoresUnicosValidos([
      ...filtrarTransportadorasPorCanal(todasTransportadorasDisponiveis, canalTransportadora, opcoesOnline, transportadoras),
      ...nomesTabelasNegociacaoSimulador(negociacoesSimulador, { canal: canalTransportadora }),
    ]).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [todasTransportadorasDisponiveis, canalTransportadora, opcoesOnline, transportadoras, negociacoesSimulador]
  );

  const transportadorasPorCanalAnalise = useMemo(
    () => valoresUnicosValidos([
      ...filtrarTransportadorasPorCanal(todasTransportadorasDisponiveis, canalAnalise, opcoesOnline, transportadoras),
      ...nomesTabelasNegociacaoSimulador(negociacoesSimulador, { canal: canalAnalise }),
    ]).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [todasTransportadorasDisponiveis, canalAnalise, opcoesOnline, transportadoras, negociacoesSimulador]
  );

  const transportadorasPorCanalCobertura = useMemo(
    () => valoresUnicosValidos([
      ...filtrarTransportadorasPorCanal(todasTransportadorasDisponiveis, canalCobertura, opcoesOnline, transportadoras),
      ...nomesTabelasNegociacaoSimulador(negociacoesSimulador, { canal: canalCobertura }),
    ]).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [todasTransportadorasDisponiveis, canalCobertura, opcoesOnline, transportadoras, negociacoesSimulador]
  );

  const transportadorasNegociacaoRealizado = useMemo(
    () => converterTabelasNegociacaoParaSimulador(negociacoesSimulador, { canal: canalRealizado }),
    [negociacoesSimulador, canalRealizado]
  );

  // Lista de seleção montada a partir da LISTA LEVE (capas). Aparece mesmo antes
  // de a negociação ter os itens/taxas carregados (que são buscados sob demanda).
  const nomesNegociacaoRealizado = useMemo(
    () => nomesTabelasNegociacaoSimulador(negociacoesSimulador, { canal: canalRealizado }),
    [negociacoesSimulador, canalRealizado]
  );

  const ehTabelaNegociacaoRealizadoSelecionada = useMemo(
    () => nomesNegociacaoRealizado.includes(transportadoraRealizado),
    [nomesNegociacaoRealizado, transportadoraRealizado]
  );

  // Status claro por etapa do carregamento das negociações. Nunca fica preso:
  // ou está em uma etapa ativa, ou concluiu, ou mostra erro/aguardando.
  const statusNegociacoesRealizado = useMemo(() => {
    if (erroNegociacoesSimulador) return `erro ao carregar negociações: ${erroNegociacoesSimulador}`;
    if (carregandoNegociacoesSimulador && etapaNegociacoesSimulador === 'lista') return 'carregando lista de negociações...';
    if (carregandoNegociacoesSimulador) return 'carregando negociações do canal...';
    if (carregandoDetalheNegociacao) return 'carregando negociação selecionada (itens e taxas)...';
    if (negociacoesAtualizadasEm) return `negociações atualizadas às ${negociacoesAtualizadasEm}`;
    return 'negociações aguardando atualização';
  }, [erroNegociacoesSimulador, carregandoNegociacoesSimulador, carregandoDetalheNegociacao, etapaNegociacoesSimulador, negociacoesAtualizadasEm]);

  const basesMalhaRealizadoSelecionada = useMemo(() => {
    if (!transportadoraRealizado) return [];

    const bases = [];

    const negociacao = transportadorasNegociacaoRealizado.find((item) => item.nome === transportadoraRealizado);
    if (negociacao) bases.push(negociacao);

    const local = transportadoras.find((item) => (
      normalizarTransportadoraSimulador(item.nome) === normalizarTransportadoraSimulador(transportadoraRealizado) ||
      transportadoraCompativelSimulador(item.nome, transportadoraRealizado)
    ));
    if (local) bases.push(local);

    const oficiaisCarregadas = filtrarBasePorTransportadoraSimulador(baseOficialRealizadoSelecionada, transportadoraRealizado);
    if (oficiaisCarregadas.length) bases.push(...oficiaisCarregadas);

    return mesclarBasesTransportadorasSimulador(bases);
  }, [transportadoraRealizado, transportadorasNegociacaoRealizado, transportadoras, baseOficialRealizadoSelecionada]);

  // Sugestão de origem: usa só negociação + cadastro oficial vivo do Supabase.
  // Não usa a "grade" local (prop `transportadoras`, cache que pode ficar meses
  // desatualizada) — ela já causou sugestão de cidade que a transportadora não
  // atende mais (cadastro antigo divergente do Supabase atual).
  const basesMalhaRealizadoAutoritativas = useMemo(() => {
    if (!transportadoraRealizado) return [];
    const bases = [];
    const negociacao = transportadorasNegociacaoRealizado.find((item) => item.nome === transportadoraRealizado);
    if (negociacao) bases.push(negociacao);
    const oficiaisCarregadas = filtrarBasePorTransportadoraSimulador(baseOficialRealizadoSelecionada, transportadoraRealizado);
    if (oficiaisCarregadas.length) bases.push(...oficiaisCarregadas);
    return mesclarBasesTransportadorasSimulador(bases);
  }, [transportadoraRealizado, transportadorasNegociacaoRealizado, baseOficialRealizadoSelecionada]);

  const origensMalhaRealizadoDisponiveis = useMemo(
    () => extrairOrigensBaseSimulador(basesMalhaRealizadoAutoritativas, canalRealizado),
    [basesMalhaRealizadoAutoritativas, canalRealizado]
  );

  const ufsDestinoDaMalhaRealizado = useMemo(
    () => extrairUfsDestinoBaseSimulador(basesMalhaRealizadoSelecionada, canalRealizado, origemRealizado),
    [basesMalhaRealizadoSelecionada, canalRealizado, origemRealizado]
  );

  useEffect(() => {
    let ativo = true;

    async function carregarMalhaOficialRealizadoSelecionada() {
      setBaseOficialRealizadoSelecionada([]);

      if (!transportadoraRealizado || ehTabelaNegociacaoRealizadoSelecionada) {
        setCarregandoBaseOficialRealizado(false);
        return;
      }

      setCarregandoBaseOficialRealizado(true);
      try {
        // Só as origens: a malha completa de uma transportadora grande passa de
        // 300 mil rotas e estourava o tempo limite, deixando o seletor vazio e a
        // simulação sem tabela. A malha é buscada depois, recortada pela origem.
        const base = await executarComTimeout(carregarOrigensTransportadoraDb(transportadoraRealizado), 60000);

        if (!ativo) return;
        setBaseOficialRealizadoSelecionada(base || []);
      } catch (error) {
        if (ativo) {
          console.warn('Não foi possível carregar a malha oficial da transportadora selecionada.', error?.message || error);
          setBaseOficialRealizadoSelecionada([]);
        }
      } finally {
        if (ativo) setCarregandoBaseOficialRealizado(false);
      }
    }

    carregarMalhaOficialRealizadoSelecionada();
    return () => { ativo = false; };
  }, [transportadoraRealizado, canalRealizado, ehTabelaNegociacaoRealizadoSelecionada, recarregarMalhaOficialRealizado]);

  const transportadorasPorCanalRealizado = useMemo(() => {
    const oficiaisDoCanal = filtrarTransportadorasPorCanal(todasTransportadorasDisponiveis, canalRealizado, opcoesOnline, transportadoras);

    // No Simulador do Realizado a transportadora selecionada pode ser:
    // 1) tabela oficial já cadastrada; ou
    // 2) tabela em negociação.
    // Por isso não podemos esconder uma tabela oficial só porque o canal/origem ainda não
    // foi reconhecido nas opções online. A simulação depois busca a tabela no Supabase e
    // aplica os filtros informados.
    return [...new Set([...(oficiaisDoCanal || []), ...(todasTransportadorasDisponiveis || []), ...nomesNegociacaoRealizado])]
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [todasTransportadorasDisponiveis, canalRealizado, opcoesOnline, transportadoras, nomesNegociacaoRealizado]);

  const negociacaoSelecionadaRealizado = useMemo(
    () => negociacoesSimulador.find((tabela) => labelTabelaNegociacaoSimulador(tabela) === transportadoraRealizado) || null,
    [negociacoesSimulador, transportadoraRealizado]
  );

  const isReajusteRealizadoSelecionado = useMemo(
    () => isReajusteNegociacaoSimulador(negociacaoSelecionadaRealizado),
    [negociacaoSelecionadaRealizado]
  );

  const transportadoraBaseReajusteRealizado = useMemo(
    () => transportadoraBaseNegociacaoSimulador(negociacaoSelecionadaRealizado),
    [negociacaoSelecionadaRealizado]
  );

  // Origens cadastradas da transportadora escolhida como "tabela atual" — pra
  // deixar o usuário escolher a origem explicitamente também, sem depender de
  // o sistema adivinhar sozinho (uma mesma tag de rota, ex.: "PIC", pode
  // existir em várias origens da transportadora com % e mínimo diferentes).
  // Busca direto no Supabase (não no prop `transportadoras`, que pode não ter
  // as origens completas carregadas ainda pra essa transportadora).
  const [origensTabelaAtualReajuste, setOrigensTabelaAtualReajuste] = useState([]);
  const [carregandoOrigensTabelaAtual, setCarregandoOrigensTabelaAtual] = useState(false);

  useEffect(() => {
    let ativo = true;
    const nomeBusca = (tabelaAtualReajusteOverride || transportadoraBaseReajusteRealizado || '').trim();
    if (!compararTabelaAtualReajuste || !nomeBusca) {
      setOrigensTabelaAtualReajuste([]);
      return undefined;
    }
    setCarregandoOrigensTabelaAtual(true);
    // Busca direto na tabela origens (não via buscarBaseSimulacaoDb, que não
    // garante devolver TODAS as origens da transportadora — só as que casaram
    // com alguma lógica interna de simulação).
    (async () => {
      try {
        const supabase = getSupabaseClient();
        const { data: transps, error: errT } = await supabase
          .from('transportadoras')
          .select('id, nome')
          .ilike('nome', nomeBusca);
        if (errT) throw errT;
        let lista = transps || [];
        if (!lista.length) {
          const { data: transpsFuzzy, error: errFuzzy } = await supabase
            .from('transportadoras')
            .select('id, nome')
            .ilike('nome', `%${nomeBusca}%`);
          if (errFuzzy) throw errFuzzy;
          lista = transpsFuzzy || [];
        }
        if (!lista.length) { if (ativo) setOrigensTabelaAtualReajuste([]); return; }
        const ids = lista.map((t) => t.id);
        const { data: origensData, error: errO } = await supabase
          .from('origens')
          .select('cidade')
          .in('transportadora_id', ids);
        if (errO) throw errO;
        const cidades = [...new Set((origensData || []).map((o) => o.cidade).filter(Boolean))]
          .sort((a, b) => a.localeCompare(b, 'pt-BR'));
        if (ativo) setOrigensTabelaAtualReajuste(cidades);
      } catch {
        if (ativo) setOrigensTabelaAtualReajuste([]);
      } finally {
        if (ativo) setCarregandoOrigensTabelaAtual(false);
      }
    })();
    return () => { ativo = false; };
  }, [compararTabelaAtualReajuste, tabelaAtualReajusteOverride, transportadoraBaseReajusteRealizado, canalRealizado]);

  // Opções dos filtros BI extraídas da base carregada (após "Buscar CT-es").
  const opcoesBiRealizado = useMemo(() => {
    const linhas = baseRealizadoCarregada?.linhas || [];
    const transp = new Map();
    const origens = new Set();
    const destinos = new Set();
    const ufsOrigem = new Set();
    const ufsDestino = new Set();
    const canaisBase = new Set();

    linhas.forEach((row) => {
      const nomeTransp = String(row.transportadora || '').trim();
      if (nomeTransp) transp.set(nomeTransp, (transp.get(nomeTransp) || 0) + 1);
      if (row.cidadeOrigem) origens.add(String(row.cidadeOrigem).trim());
      if (row.cidadeDestino) destinos.add(String(row.cidadeDestino).trim());
      if (row.ufOrigem) ufsOrigem.add(String(row.ufOrigem).toUpperCase());
      if (row.ufDestino) ufsDestino.add(String(row.ufDestino).toUpperCase());
      if (row.canal) canaisBase.add(String(row.canal).toUpperCase());
    });

    const ordenarPt = (a, b) => a.localeCompare(b, 'pt-BR');
    return {
      transportadoras: [...transp.entries()]
        .map(([nome, qtd]) => ({ nome, qtd }))
        .sort((a, b) => b.qtd - a.qtd || ordenarPt(a.nome, b.nome)),
      origens: [...origens].sort(ordenarPt),
      destinos: [...destinos].sort(ordenarPt),
      ufsOrigem: [...ufsOrigem].sort(ordenarPt),
      ufsDestino: [...ufsDestino].sort(ordenarPt),
      canais: [...canaisBase].sort(ordenarPt),
    };
  }, [baseRealizadoCarregada]);

  // Base efetivamente visível: base carregada + modo Tracking + filtros BI.
  // É exatamente esta base que a simulação utiliza.
  const rowsRealizadoVisiveis = useMemo(() => {
    let linhas = baseRealizadoCarregada?.linhas || [];
    if (!linhas.length) return [];

    if (baseRealizadoTracking === 'com_tracking') {
      linhas = linhas.filter((row) => row.trackingMatch);
    }

    if (biTransportadorasRealizado.length) {
      const selecionadas = new Set(biTransportadorasRealizado.map((nome) => normalizarTransportadoraSimulador(nome)));
      linhas = linhas.filter((row) => selecionadas.has(normalizarTransportadoraSimulador(row.transportadora)));
    } else if (biTransportadorasExcluidasRealizado.length) {
      const excluidas = new Set(biTransportadorasExcluidasRealizado.map((nome) => normalizarTransportadoraSimulador(nome)));
      linhas = linhas.filter((row) => !excluidas.has(normalizarTransportadoraSimulador(row.transportadora)));
    }

    if (biOrigemRealizado) {
      const chave = normalizarChaveSimulador(biOrigemRealizado);
      linhas = linhas.filter((row) => cidadeBateNormalizadaSim(row.cidadeOrigem, new Set([chave])));
    }
    if (biDestinoRealizado) {
      const chave = normalizarChaveSimulador(biDestinoRealizado);
      linhas = linhas.filter((row) => cidadeBateNormalizadaSim(row.cidadeDestino, new Set([chave])));
    }
    if (biUfOrigemRealizado) {
      linhas = linhas.filter((row) => String(row.ufOrigem || '').toUpperCase() === biUfOrigemRealizado);
    }
    if (biUfDestinoRealizado) {
      linhas = linhas.filter((row) => String(row.ufDestino || '').toUpperCase() === biUfDestinoRealizado);
    }
    if (biCanalRealizado) {
      linhas = linhas.filter((row) => String(row.canal || '').toUpperCase() === biCanalRealizado);
    }

    const pesoMin = Number(biPesoMinRealizado) || 0;
    const pesoMax = Number(biPesoMaxRealizado) || 0;
    if (pesoMin > 0) linhas = linhas.filter((row) => Number(row.pesoDeclarado || 0) >= pesoMin);
    if (pesoMax > 0) linhas = linhas.filter((row) => Number(row.pesoDeclarado || 0) <= pesoMax);

    return linhas;
  }, [
    baseRealizadoCarregada,
    baseRealizadoTracking,
    biTransportadorasRealizado,
    biTransportadorasExcluidasRealizado,
    biOrigemRealizado,
    biDestinoRealizado,
    biUfOrigemRealizado,
    biUfDestinoRealizado,
    biCanalRealizado,
    biPesoMinRealizado,
    biPesoMaxRealizado,
  ]);

  const resumoBaseVisivelRealizado = useMemo(() => {
    const total = baseRealizadoCarregada?.linhas?.length || 0;
    const visiveis = rowsRealizadoVisiveis.length;
    const comTracking = rowsRealizadoVisiveis.filter((row) => row.trackingMatch).length;
    const valorFrete = rowsRealizadoVisiveis.reduce((soma, row) => soma + Number(row.valorCte || 0), 0);
    return { total, visiveis, comTracking, semTracking: visiveis - comTracking, valorFrete };
  }, [baseRealizadoCarregada, rowsRealizadoVisiveis]);

  const negociacaoResultadoRealizado = useMemo(() => {
    const negociacaoId = resultadoRealizado?.negociacaoId;
    if (!negociacaoId) return null;

    return negociacoesSimulador.find((tabela) => tabela.id === negociacaoId)
      || resultadoRealizado.negociacao
      || null;
  }, [negociacoesSimulador, resultadoRealizado]);

  // Abertura vinda de Negociações: ?nf_page=simulador&nf_sim_neg=<id>&nf_sim_reg=<registro>
  // carrega a simulação salva na negociação direto no Simulador do realizado.
  const [aberturaNegociacaoStatus, setAberturaNegociacaoStatus] = useState('');
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const params = new URLSearchParams(window.location.search);
    const negociacaoId = params.get('nf_sim_neg') || '';
    if (!negociacaoId) return undefined;
    const registroId = params.get('nf_sim_reg') || '';
    params.delete('nf_sim_neg');
    params.delete('nf_sim_reg');
    const qs = params.toString();
    window.history.replaceState(window.history.state, '', qs ? `${window.location.pathname}?${qs}` : window.location.pathname);

    let ativo = true;
    setModoTabelaVsTabela(false);
    setAba('realizado');
    setAberturaNegociacaoStatus('Carregando a simulação salva na negociação...');
    (async () => {
      try {
        const { tabela, registro } = await carregarSimulacaoSalvaDaNegociacao(negociacaoId, registroId);
        const resumo = registro.resumo || {};
        let base = null;
        let completa = false;
        let avisoCompleta = '';
        if (resumo.analise_completa_id) {
          try {
            const pacote = await carregarSimulacaoRealizadoMensal(resumo.analise_completa_id);
            if (pacote?.resultado) {
              base = pacote.resultado;
              completa = true;
            }
          } catch (erroCompleta) {
            avisoCompleta = erroCompleta.message || 'cópia completa indisponível';
          }
        }
        if (!base) base = resumo;
        if (!ativo) return;
        const rotuloNegociacao = `${tabela.transportadora || 'Negociação'}${tabela.origem ? ` — ${tabela.origem}` : ''}`;
        setResultadoRealizado({
          ...base,
          filtros: { ...(resumo.filtros || {}), ...(base.filtros || {}) },
          laudos: base.laudos || resumo.laudos || null,
          laudosEmail: base.laudosEmail || resumo.laudosEmail || null,
          negociacaoId: tabela.id,
          negociacaoNome: tabela.transportadora,
          negociacaoLabel: rotuloNegociacao,
          origemResultado: 'negociacao_salva',
          visaoNegociacao: {
            id: tabela.id,
            rotulo: rotuloNegociacao,
            rodada: registro.rodada || resumo.rodada || 1,
            canal: registro.canal || resumo.canal || resumo.filtros?.canal || '',
            salvoEm: registro.criado_em || resumo.salvo_em || '',
            completa,
            avisoCompleta,
          },
        });
        setFiltroDetalhe('');
        setPaginaDetalhe(0);
        setLinhasExpandidas(new Set());
        setAberturaNegociacaoStatus('');
      } catch (error) {
        if (!ativo) return;
        setAberturaNegociacaoStatus('');
        setErroSimulacao(error.message || 'Erro ao abrir a simulação salva na negociação.');
      }
    })();
    return () => { ativo = false; };
  }, []);

  // Guarda a simulação inteira (CT-es, rotas, laudos) para que a negociação
  // possa reabri-la no Simulador. Falha aqui não impede salvar o resumo.
  const salvarAnaliseCompletaDaNegociacao = async (resultado, rotulo = '') => {
    if (!resultado?.ctesAnalisados) return { id: '', nome: '', aviso: '' };
    try {
      const filtros = resultado.filtros || {};
      const salva = await salvarSimulacaoRealizadoMensal({
        resultado,
        filtros: {
          transportadora: filtros.transportadora || transportadoraRealizado,
          canal: filtros.canal || canalRealizado,
          origem: filtros.origem || origemRealizado,
          inicio: filtros.inicio || inicioRealizado,
          fim: filtros.fim || fimRealizado,
        },
        nome: `[Negociação] ${rotulo || resultado.negociacaoLabel || resultado.negociacaoNome || filtros.transportadora || 'simulação'}${filtros.origem ? ` — ${filtros.origem}` : ''}${filtros.canal ? ` — ${filtros.canal}` : ''}`,
      });
      return { id: salva?.id || '', nome: salva?.nome || '', aviso: '' };
    } catch (error) {
      return { id: '', nome: '', aviso: error.message || 'não foi possível guardar a simulação completa' };
    }
  };

  // Abre a Simular Saída de Transportadora numa nova aba com o mesmo recorte
  // desta análise (período, canal, transportadora executada) e a tabela em
  // negociação já marcada — para ver, no mesmo estudo, o impacto de aceitar o
  // reajuste e o impacto de trocar a transportadora.
  const abrirSaidaTransportadoraDaNegociacao = () => {
    if (!resultadoRealizado?.negociacaoId) return;
    const filtros = resultadoRealizado.filtros || {};
    const negociacao = negociacaoResultadoRealizado || {};
    gravarHandoffSaidaTransportadora({
      dataInicio: filtros.inicio || inicioRealizado || '',
      dataFim: filtros.fim || fimRealizado || '',
      canal: filtros.canal || canalRealizado || negociacao.canal || '',
      transportadora: filtros.transportadora || transportadoraRealizado || negociacao.transportadora_base_nome || negociacao.transportadora || '',
      negociacaoId: resultadoRealizado.negociacaoId,
      negociacaoLabel: resultadoRealizado.negociacaoLabel || negociacao.transportadora || '',
    });
    window.open(urlTelaSaidaTransportadora(), '_blank', 'noopener');
  };

  const salvarResultadoNegociacaoRealizado = async () => {
    if (!resultadoRealizado) return;

    const negociacaoId = resultadoRealizado.negociacaoId;
    if (!negociacaoId) {
      setErroSimulacao('Este resultado não está vinculado a uma negociação. Busque os CT-es e simule novamente selecionando a negociação correta.');
      return;
    }

    setSalvandoResultadoNegociacao(true);
    setErroSimulacao('');

    try {
      const contextoLaudos = {
        transportadora: resultadoRealizado.filtros?.transportadora,
        canal: resultadoRealizado.filtros?.canal,
        origem: resultadoRealizado.filtros?.origem,
        tipoNegociacao: resultadoRealizado.tipoNegociacao || resultadoRealizado.filtros?.tipoNegociacao || tipoNegociacaoSimulador(negociacaoResultadoRealizado),
        transportadoraBase: resultadoRealizado.transportadoraBaseRealizado || transportadoraBaseReajusteRealizado,
        analiseRotaFaixa: prepararAnaliseRotaFaixaParaNegociacao(resultadoRealizado),
      };
      const laudosSalvar = prepararLaudosNegociacao(resultadoRealizado, contextoLaudos);
      const analiseCompleta = await salvarAnaliseCompletaDaNegociacao(
        { ...resultadoRealizado, laudosEmail: laudosEmailRealizado, laudos: laudosSalvar },
        negociacaoResultadoRealizado?.transportadora || resultadoRealizado.negociacaoNome,
      );
      const negociacaoAtualizada = await salvarResultadoSimulacaoNegociacao(negociacaoId, {
        ...resultadoRealizado,
        laudosEmail: laudosEmailRealizado,
        laudos: laudosSalvar,
        analiseCompletaId: analiseCompleta.id,
        analiseCompletaNome: analiseCompleta.nome,
      });
      setNegociacoesSimulador((anteriores) => (anteriores || []).map((tabela) => (
        tabela.id === negociacaoId
          ? { ...tabela, ...negociacaoAtualizada, incluir_simulacao: negociacaoAtualizada.incluir_simulacao ?? false }
          : tabela
      )));
      const canaisPendentes = negociacaoAtualizada.resumo_simulacao?.canais_pendentes_rodada || [];
      const mensagemDisponibilidade = canaisPendentes.length
        ? `A negociação continua no Simulador para analisar: ${canaisPendentes.join(', ')}.`
        : 'Todos os canais da rodada foram analisados e a negociação saiu do Simulador.';
      const mensagemAnalise = analiseCompleta.id
        ? 'A simulação completa (CT-es, rotas e laudos) foi guardada e pode ser reaberta pela negociação.'
        : `Atenção: só o resumo foi salvo (${analiseCompleta.aviso || 'simulação completa indisponível'}).`;
      alert(`Resultado salvo em ${negociacaoAtualizada.transportadora || resultadoRealizado.negociacaoNome || 'negociação'}. ${mensagemDisponibilidade}\n\n${mensagemAnalise}`);
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao salvar resultado na negociação.');
    } finally {
      setSalvandoResultadoNegociacao(false);
    }
  };

  const abrirRevisaoCompetitividadeNegociacao = async () => {
    if (!resultadoRealizado?.ctesAnalisados || resultadoRealizado.negociacaoId) return;
    const contexto = baseRealizadoCarregada?.contexto || {};
    const tabelaOficial = contexto.baseSelecionada?.[0] || {};
    const transportadora = contexto.nomeTabelaSelecionada || contexto.transportadora || transportadoraRealizado;
    const origem = contexto.origem || resultadoRealizado.filtros?.origem || '';
    const aderencia = Number(resultadoRealizado.aderenciaSelecionada || 0);
    const savingMensal = Number(resultadoRealizado.savingSelecionadaVsRealMes || 0);

    const canalRevisao = contexto.canal || resultadoRealizado.filtros?.canal || canalRealizado;

    // Nada é sobrescrito: se já existe negociação em andamento para a mesma
    // transportadora/origem, o usuário decide se continua nela ou abre um novo
    // ciclo; as encerradas apenas numeram o ciclo da nova revisão.
    let existentes = { abertas: [], encerradas: [], total: 0 };
    try {
      existentes = await listarNegociacoesDaTransportadora({ transportadora, canal: canalRevisao, origem });
    } catch (erroConsulta) {
      setErroSimulacao(erroConsulta.message || 'Não foi possível verificar negociações existentes desta transportadora.');
      return;
    }

    const rotulo = `${transportadora}${origem ? ` / ${origem}` : ''}`;
    const ciclo = existentes.total + 1;

    if (existentes.abertas.length) {
      const listaAbertas = existentes.abertas
        .slice(0, 5)
        .map((item) => `• ${item.origem || 'sem origem'} — ${item.status_gestao || item.status || 'em andamento'}`)
        .join('\n');
      if (!window.confirm(`${rotulo} já tem ${existentes.abertas.length} negociação(ões) em andamento:\n${listaAbertas}\n\nAbrir MAIS UMA revisão (ciclo ${ciclo})? Nenhuma negociação existente será alterada — mas o normal é continuar na que já está aberta.`)) return;
    } else {
      const historico = existentes.encerradas.length
        ? `\n\n${existentes.encerradas.length} negociação(ões) anterior(es) já encerrada(s) continuam intactas no histórico — esta será o ciclo ${ciclo}.`
        : '';
      if (!window.confirm(`Abrir uma revisão de competitividade de ${rotulo} em Negociações? A tabela oficial (rotas, cotações, taxas por destino e generalidades) será copiada para a rodada 1 e este diagnóstico será salvo como marco inicial.${historico}`)) return;
    }

    setSalvandoResultadoNegociacao(true);
    setErroSimulacao('');
    iniciarProcessamentoUi('Abrindo revisão de competitividade', 'Criando negociação e vinculando o diagnóstico inicial...', 35);
    try {
      const nova = await criarTabelaNegociacao({
        transportadora,
        canal: canalRevisao,
        tipo_negociacao: 'REAJUSTE_TABELA_EXISTENTE',
        transportadora_base_id: tabelaOficial.id || '',
        transportadora_base_nome: transportadora,
        tabela_base_id: tabelaOficial.id || '',
        modalidade: 'REVISAO_COMPETITIVIDADE',
        comparar_com_proprio_realizado: true,
        periodo_realizado_inicio: contexto.inicio || inicioRealizado,
        periodo_realizado_fim: contexto.fim || fimRealizado,
        origem,
        uf_origem: contexto.ufOrigem || resultadoRealizado.filtros?.ufOrigem || '',
        descricao: `Revisão de competitividade e recuperação de volume iniciada pelo Simulador do Realizado (ciclo ${ciclo}).`,
        observacao: `Ciclo ${ciclo}${existentes.total ? ` — ${existentes.total} negociação(ões) anterior(es) preservada(s)` : ''}. Diagnóstico inicial: ${resultadoRealizado.ctesAnalisados.toLocaleString('pt-BR')} CT-es; aderência ${aderencia.toFixed(2)}%; saving mensal potencial ${formatMoney(savingMensal)}.`,
        saving_projetado: savingMensal,
        aderencia_projetada: aderencia,
        origem_importacao: 'SIMULADOR_REALIZADO',
        incluir_simulacao: true,
      });

      atualizarProcessamentoUi('Copiando a tabela oficial vigente para a negociação...', 60);
      let resumoImportacao = null;
      let avisoImportacao = '';
      try {
        resumoImportacao = await importarTabelaOficialParaNegociacao(nova, tabelaOficial, {
          canal: nova.canal,
          origem: nova.origem,
          observacao: 'Tabela oficial vigente copiada ao abrir a revisão de competitividade',
          onProgress: (mensagem) => atualizarProcessamentoUi(mensagem, 65),
        });
      } catch (erroImportacao) {
        avisoImportacao = erroImportacao.message || 'Não foi possível copiar a tabela oficial para a negociação.';
      }

      atualizarProcessamentoUi('Salvando diagnóstico como marco inicial da negociação...', 85);
      const analiseCompleta = await salvarAnaliseCompletaDaNegociacao(resultadoRealizado, `${nova.transportadora} — diagnóstico inicial (ciclo ${ciclo})`);
      const atualizada = await salvarResultadoSimulacaoNegociacao(nova.id, {
        ...resultadoRealizado,
        analiseCompletaId: analiseCompleta.id,
        analiseCompletaNome: analiseCompleta.nome,
        negociacaoId: nova.id,
        negociacaoNome: nova.transportadora,
        negociacaoLabel: `${nova.transportadora}${nova.origem ? ` — ${nova.origem}` : ''} — Revisão de competitividade (ciclo ${ciclo})`,
        tipoNegociacao: 'REAJUSTE_TABELA_EXISTENTE',
        modoNegociacao: 'REAJUSTE',
        diagnosticoInicial: true,
      });
      setNegociacoesSimulador((anteriores) => [atualizada, ...(anteriores || []).filter((item) => item.id !== atualizada.id)]);
      setResultadoRealizado((anterior) => ({
        ...anterior,
        negociacaoId: atualizada.id,
        negociacaoNome: atualizada.transportadora,
        negociacaoLabel: `${atualizada.transportadora}${atualizada.origem ? ` — ${atualizada.origem}` : ''} — Revisão de competitividade (ciclo ${ciclo})`,
      }));
      finalizarProcessamentoUi('Revisão aberta em Negociações', 'Tabela oficial copiada e diagnóstico inicial salvo na rodada 1.', 100);
      const detalheImportacao = resumoImportacao
        ? `Tabela copiada para a rodada 1: ${resumoImportacao.rotas.toLocaleString('pt-BR')} rota(s), ${resumoImportacao.cotacoes.toLocaleString('pt-BR')} cotação(ões), ${resumoImportacao.taxas.toLocaleString('pt-BR')} taxa(s) por destino e as generalidades da tabela oficial.`
        : `Atenção: a tabela oficial não foi copiada (${avisoImportacao}). Importe a tabela manualmente na negociação.`;
      alert(`Revisão de competitividade criada em Negociações.\n\n${detalheImportacao}\n\nO diagnóstico do realizado foi salvo como marco inicial da rodada.`);
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao abrir revisão de competitividade em Negociações.');
      finalizarProcessamentoUi('Erro ao abrir revisão', 'Não foi possível criar a negociação.', 100);
    } finally {
      setSalvandoResultadoNegociacao(false);
    }
  };

  const salvarLaudosVisuaisNegociacao = async () => {
    if (!negociacaoSelecionadaRealizado?.id || !resultadoRealizado) return;

    setSalvandoLaudosVisuais(true);
    setErroSimulacao('');

    try {
      await salvarLaudosNegociacao(negociacaoSelecionadaRealizado.id, resultadoRealizado, {
        transportadora: resultadoRealizado.filtros?.transportadora,
        canal: resultadoRealizado.filtros?.canal,
        origem: resultadoRealizado.filtros?.origem,
        tipoNegociacao: resultadoRealizado.tipoNegociacao || resultadoRealizado.filtros?.tipoNegociacao || tipoNegociacaoSimulador(negociacaoSelecionadaRealizado),
        transportadoraBase: resultadoRealizado.transportadoraBaseRealizado || transportadoraBaseReajusteRealizado,
        analiseRotaFaixa: prepararAnaliseRotaFaixaParaNegociacao(resultadoRealizado),
      });

      alert('Laudos executivo e transportador salvos na negociação.');
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao salvar laudos na negociação.');
    } finally {
      setSalvandoLaudosVisuais(false);
    }
  };

  const origensAnaliseDisponiveis = useMemo(() => {
    const origensNegociacao = extrairOrigensCapasNegociacaoSimulador(negociacoesSimulador, canalAnalise, transportadoraAnalise);
    const porTransportadora = opcoesOnline.origensPorTransportadora?.[transportadoraAnalise];
    if (porTransportadora?.length) return valoresUnicosValidos([...porTransportadora, ...origensNegociacao]).sort((a, b) => a.localeCompare(b, 'pt-BR'));

    const porCanal = opcoesOnline.origensPorCanal?.[canalAnalise];
    if (porCanal?.length) return valoresUnicosValidos([...porCanal, ...origensNegociacao]).sort((a, b) => a.localeCompare(b, 'pt-BR'));

    const selecionada = transportadoras.find((item) => item.nome === transportadoraAnalise);
    if (selecionada) {
      return valoresUnicosValidos([...(selecionada.origens || [])
        .filter((origem) => canalOrigemAtende(origem.canal, canalAnalise))
        .map((origem) => origem.cidade)
        .filter(Boolean), ...origensNegociacao])
        .sort((a, b) => a.localeCompare(b, 'pt-BR'));
    }

    return valoresUnicosValidos([...todasOrigens, ...origensNegociacao]).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [opcoesOnline.origensPorTransportadora, opcoesOnline.origensPorCanal, transportadoraAnalise, canalAnalise, transportadoras, todasOrigens, negociacoesSimulador]);


  const origensOrigemDisponiveis = useMemo(() => {
    const origensNegociacao = extrairOrigensCapasNegociacaoSimulador(negociacoesSimulador, canalOrigem);
    const online = opcoesOnline.origensPorCanal?.[canalOrigem];
    if (online?.length) return valoresUnicosValidos([...online, ...origensNegociacao]).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    return valoresUnicosValidos([...todasOrigens, ...origensNegociacao]).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [opcoesOnline.origensPorCanal, canalOrigem, todasOrigens, negociacoesSimulador]);

  const origensRealizadoDisponiveis = useMemo(() => {
    // Sem transportadora/tabela selecionada: sugestão genérica (canal ou tudo).
    if (!transportadoraRealizado) {
      const porCanal = opcoesOnline.origensPorCanal?.[canalRealizado];
      return porCanal?.length ? porCanal : todasOrigens;
    }

    if (origensMalhaRealizadoDisponiveis.length) return origensMalhaRealizadoDisponiveis;

    // Match por nome tolerante a acento/maiúscula/espaço — a chave em
    // opcoesOnline.origensPorTransportadora vem direto do cadastro (nome exato),
    // que pode não bater 100% com o valor selecionado no campo.
    const chaveNorm = normalizarTransportadoraSimulador(transportadoraRealizado);
    const entrada = Object.entries(opcoesOnline.origensPorTransportadora || {})
      .find(([nome]) => normalizarTransportadoraSimulador(nome) === chaveNorm);
    if (entrada?.[1]?.length) return entrada[1];

    // Nenhuma origem reconhecida para esta transportadora especificamente: não
    // sugerir origens de outras transportadoras, senão o usuário testa uma
    // cidade que ela não atende e o resultado vem zerado sem explicação.
    return [];
  }, [opcoesOnline.origensPorTransportadora, opcoesOnline.origensPorCanal, transportadoraRealizado, canalRealizado, todasOrigens, origensMalhaRealizadoDisponiveis]);


  const ufsDestinoRealizadoDisponiveis = useMemo(() => {
    if (!transportadoraRealizado) return UF_OPTIONS;
    if (ufsDestinoDaMalhaRealizado.length) return ['', ...ufsDestinoDaMalhaRealizado];

    // Se o usuário digitou uma origem que não faz parte da malha da tabela selecionada,
    // liberamos todas as UFs para permitir simular essa origem manualmente.
    if (origemRealizado && basesMalhaRealizadoSelecionada.length) return UF_OPTIONS;

    return UF_OPTIONS;
  }, [transportadoraRealizado, ufsDestinoDaMalhaRealizado, origemRealizado, basesMalhaRealizadoSelecionada]);

  const ufsDestinoFiltroRealizado = useMemo(() => {
    const disponiveis = new Set((ufsDestinoRealizadoDisponiveis || []).filter(Boolean));
    return (ufsDestinoRealizado || [])
      .map((uf) => String(uf || '').trim().toUpperCase())
      .filter((uf, index, arr) => uf && arr.indexOf(uf) === index)
      .filter((uf) => !disponiveis.size || disponiveis.has(uf));
  }, [ufsDestinoRealizado, ufsDestinoRealizadoDisponiveis]);

  const ufDestinoRealizadoLabel = useMemo(() => {
    if (!ufsDestinoFiltroRealizado.length) return 'Todas';
    if (ufsDestinoFiltroRealizado.length <= 3) return ufsDestinoFiltroRealizado.join(', ');
    return `${ufsDestinoFiltroRealizado.length} UFs selecionadas`;
  }, [ufsDestinoFiltroRealizado]);

  const toggleUfDestinoRealizado = (uf) => {
    const ufNorm = String(uf || '').trim().toUpperCase();
    if (!ufNorm) {
      setUfsDestinoRealizado([]);
      setUfDestinoRealizado('');
      return;
    }

    setUfsDestinoRealizado((prev) => {
      const atual = new Set((prev || []).map((item) => String(item || '').trim().toUpperCase()).filter(Boolean));
      if (atual.has(ufNorm)) atual.delete(ufNorm);
      else atual.add(ufNorm);
      const lista = [...atual].sort((a, b) => a.localeCompare(b, 'pt-BR'));
      setUfDestinoRealizado(lista.length === 1 ? lista[0] : '');
      return lista;
    });
  };

  const toggleOrigemRealizadoMarcada = (origem) => {
    const texto = String(origem || '').trim();
    if (!texto) {
      setOrigensRealizadoMarcadas([]);
      return;
    }

    setOrigemRealizado('');
    setOrigensRealizadoMarcadas((prev) => {
      const atual = new Set(prev || []);
      if (atual.has(texto)) atual.delete(texto);
      else atual.add(texto);
      return [...atual].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    });
  };

  const origensRealizadoMarcadasValidas = useMemo(() => {
    const disponiveis = new Set((origensRealizadoDisponiveis || []).map((origem) => normalizarChaveSimulador(origem)).filter(Boolean));
    return (origensRealizadoMarcadas || [])
      .filter((origem) => !disponiveis.size || disponiveis.has(normalizarChaveSimulador(origem)));
  }, [origensRealizadoMarcadas, origensRealizadoDisponiveis]);

  useEffect(() => {
    const permitidas = new Set((ufsDestinoRealizadoDisponiveis || []).filter(Boolean));
    setUfsDestinoRealizado((prev) => {
      const filtradas = (prev || []).filter((uf) => permitidas.has(uf));
      if (filtradas.length !== (prev || []).length) {
        setUfDestinoRealizado(filtradas.length === 1 ? filtradas[0] : '');
      }
      return filtradas;
    });
  }, [ufsDestinoRealizadoDisponiveis]);

  useEffect(() => {
    setOrigensRealizadoMarcadas((prev) => {
      const validas = (prev || []).filter((origem) =>
        origensRealizadoDisponiveis.some((disponivel) => normalizarChaveSimulador(disponivel) === normalizarChaveSimulador(origem))
      );
      return validas.length === (prev || []).length ? prev : validas;
    });
  }, [origensRealizadoDisponiveis]);

  useEffect(() => {
    if (transportadora && transportadorasPorCanalTransportadora.length && !transportadorasPorCanalTransportadora.includes(transportadora)) {
      setTransportadora('');
      setOrigemTransportadora('');
    }
  }, [transportadorasPorCanalTransportadora, transportadora]);

  useEffect(() => {
    if (transportadoraAnalise && transportadorasPorCanalAnalise.length && !transportadorasPorCanalAnalise.includes(transportadoraAnalise)) {
      setTransportadoraAnalise('');
    }
  }, [transportadorasPorCanalAnalise, transportadoraAnalise]);

  useEffect(() => {
    if (transportadoraCobertura && !transportadorasPorCanalCobertura.includes(transportadoraCobertura)) {
      setTransportadoraCobertura('');
    }
  }, [transportadorasPorCanalCobertura, transportadoraCobertura]);

  useEffect(() => {
    if (transportadoraRealizado && transportadorasPorCanalRealizado.length && !transportadorasPorCanalRealizado.includes(transportadoraRealizado)) {
      setTransportadoraRealizado('');
      setOrigemRealizado('');
      setOrigensRealizadoMarcadas([]);
    }
  }, [transportadorasPorCanalRealizado, transportadoraRealizado]);

  // Preenche automaticamente o periodo quando uma negociacao ja existente e selecionada
  // e o periodo ainda nao foi preenchido manualmente.
  // Garante que rodadas subsequentes usem sempre o mesmo recorte de dados.
  useEffect(() => {
    if (!negociacaoSelecionadaRealizado) return;
    const inicio = negociacaoSelecionadaRealizado.periodo_realizado_inicio || '';
    const fim    = negociacaoSelecionadaRealizado.periodo_realizado_fim    || '';
    if (inicio && !inicioRealizado) setInicioRealizado(inicio);
    if (fim    && !fimRealizado)    setFimRealizado(fim);
  }, [negociacaoSelecionadaRealizado]);


  const origensTransportadora = useMemo(() => {
    const origensNegociacao = extrairOrigensCapasNegociacaoSimulador(negociacoesSimulador, canalTransportadora, transportadora);
    const online = opcoesOnline.origensPorTransportadora?.[transportadora];
    if (online?.length) return valoresUnicosValidos([...online, ...origensNegociacao]).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const selecionada = transportadoras.find((item) => item.nome === transportadora);
    if (!selecionada) return origensNegociacao;
    return valoresUnicosValidos([
      ...(selecionada.origens || []).filter((item) => canalOrigemAtende(item.canal, canalTransportadora)).map((item) => item.cidade),
      ...origensNegociacao,
    ]).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [transportadoras, transportadora, canalTransportadora, opcoesOnline.origensPorTransportadora, negociacoesSimulador]);

  const canaisTransportadora = useMemo(() => {
    const online = opcoesOnline.canaisPorTransportadora?.[transportadora];
    if (online?.length) return expandirCanaisCadastro(online);
    const selecionada = transportadoras.find((item) => item.nome === transportadora);
    if (!selecionada) return canais;
    return expandirCanaisCadastro((selecionada.origens || []).map((item) => item.canal).filter(Boolean));
  }, [transportadoras, transportadora, canais, opcoesOnline.canaisPorTransportadora]);

  const identificarDestinoLocal = (valor) => {
    const raw = String(valor || '').trim();
    if (!raw) return null;

    const digitos = raw.replace(/\D/g, '');
    if (digitos.length === 7 && municipioPorIbge.has(digitos)) return municipioPorIbge.get(digitos);

    const cidadeLimpa = limparCidadeDigitada(raw);
    const chaveCidade = normalizeBuscaIbge(cidadeLimpa);
    if (municipioPorCidade.has(chaveCidade)) return municipioPorCidade.get(chaveCidade);

    if (digitos.length === 7) {
      const cidade = getCidadeByIbge(digitos, cidadePorIbgeCompleto);
      return cidade ? { ibge: digitos, cidade, uf: getUfByIbge(digitos) } : { ibge: digitos, cidade: '', uf: getUfByIbge(digitos) };
    }

    return null;
  };

  const resolverDestinoInput = async (valor) => {
    const local = identificarDestinoLocal(valor);
    if (local?.ibge) return local;

    const remoto = await resolverDestinoIbgeDb(valor);
    if (remoto?.ibge) return remoto;

    return null;
  };

  const destinoIdentificado = useMemo(() => {
    const destino = identificarDestinoLocal(destinoCodigo);
    return destino ? montarLabelMunicipio(destino) : '';
  }, [destinoCodigo, municipioPorIbge, municipioPorCidade, cidadePorIbgeCompleto]);

  const destinoTransportadoraIdentificado = useMemo(() => {
    const destino = identificarDestinoLocal(destinoTransportadora);
    return destino ? montarLabelMunicipio(destino) : '';
  }, [destinoTransportadora, municipioPorIbge, municipioPorCidade, cidadePorIbgeCompleto]);

  const onSimularSimples = async () => {
    iniciarProcessamentoUi('Simulação simples', 'Validando destino e buscando tabela no Supabase...', 12);
    const destinoResolvido = await resolverDestinoInput(destinoCodigo);
    const destinoFinal = destinoResolvido?.ibge || destinoCodigo;

    if (destinoCodigo && !destinoResolvido?.ibge) {
      setErroSimulacao('Não foi possível identificar o destino informado na base IBGE/CEP. Use cidade, IBGE ou CEP válido.');
      finalizarProcessamentoUi('Destino não identificado', 'Revise o destino informado e tente novamente.', 100);
      return;
    }

    atualizarProcessamentoUi('Carregando tabelas disponíveis para a rota...', 42);
    const baseOnline = await carregarBaseOnline({
      origem: origemSimples,
      canal: canalSimples,
      destinoCodigo: destinoFinal,
    });

    atualizarProcessamentoUi('Calculando fretes e comparando transportadoras...', 82);
    const lookupOnline = buildLookupTables(baseOnline);
    const mapaCidades = new Map(cidadePorIbgeCompleto);
    (lookupOnline.cidadePorIbge || new Map()).forEach((cidade, ibge) => mapaCidades.set(ibge, cidade));
    if (destinoResolvido?.ibge && destinoResolvido?.cidade) {
      mapaCidades.set(destinoResolvido.ibge, destinoResolvido.uf ? `${destinoResolvido.cidade}/${destinoResolvido.uf}` : destinoResolvido.cidade);
    }

    // Inclui as negociações disponíveis pra simular como concorrentes "(negociação)".
    const baseNegociacoes = incluirNegociacoesSimples
      ? await carregarNegociacoesComparacaoSimulador({
        canal: canalSimples,
        origem: origemSimples,
        ibgesDestino: destinoFinal ? [destinoFinal] : [],
      })
      : [];
    const baseSimplesComNegoc = [
      ...baseOnline,
      ...baseNegociacoes,
    ];
    // Se o usuário digitou um CEP (8 dígitos), guarda pra desempatar tabelas
    // que têm preços diferentes por faixa de CEP dentro do mesmo IBGE (ver
    // getCotacaoPorRota em calculoFrete.js). Sem CEP cadastrado na tabela, não
    // muda nada — continua casando só por IBGE.
    const digitosDestino = String(destinoCodigo || '').replace(/\D/g, '');
    const destinoCepInformado = digitosDestino.length === 8 ? digitosDestino : '';

    setResultadoSimples(simularSimples({
      transportadoras: baseSimplesComNegoc,
      origem: origemSimples,
      canal: canalSimples,
      peso: Number(pesoSimples || 0),
      valorNF: Number(nfSimples || 0),
      destinoCodigo: destinoFinal,
      destinoCep: destinoCepInformado,
      cidadePorIbge: mapaCidades,
      gradeCanal: grade[canalSimples] || grade.ATACADO || [],
    }));
    finalizarProcessamentoUi('Simulação concluída', 'Resultado da simulação simples carregado.', 100);
  };
  // Fase 1: mapeia rápido (só pela tabela rotas, filtrando por ibge_destino)
  // quais transportadoras/origens têm tabela pro destino, sem calcular frete
  // ainda. Evita a varredura das ~299 origens que estourava os 120s quando o
  // usuário deixava a origem em branco.
  const onMapearCoberturaProduto = async () => {
    if (!destinoCodigoProduto) {
      setErroCoberturaProduto('Informe o destino (CEP, IBGE ou cidade) para mapear as opções.');
      return;
    }
    setCarregandoCoberturaProduto(true);
    setErroCoberturaProduto('');
    setCoberturaProduto([]);
    try {
      const destinoResolvido = await resolverDestinoInput(destinoCodigoProduto);
      const destinoFinal = destinoResolvido?.ibge || destinoCodigoProduto;
      if (!destinoResolvido?.ibge) {
        setErroCoberturaProduto('Não foi possível identificar o destino informado na base IBGE/CEP. Use cidade, IBGE ou CEP válido.');
        return;
      }
      let combos = await listarCoberturaDestinoDb({ destinoCodigo: destinoFinal, canal: canalProduto });
      const filtroOrigem = String(origemProduto || '').trim().toLowerCase();
      if (filtroOrigem) combos = combos.filter((item) => item.origem.toLowerCase().includes(filtroOrigem));
      setCoberturaProduto(combos);
      setOrigensSelecionadasProduto(new Set(combos.map((item) => item.origemId)));
      if (!combos.length) setErroCoberturaProduto('Nenhuma transportadora tem tabela cadastrada para esse destino/canal.');
    } catch (error) {
      setErroCoberturaProduto(error.message || 'Erro ao mapear opções para o destino.');
    } finally {
      setCarregandoCoberturaProduto(false);
    }
  };

  function normalizarNomeOrigem(valor) {
    return String(valor || '')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .trim().toUpperCase();
  }

  // Passo 1: lista as cidades onde o(s) produto(s) selecionado(s) têm estoque
  // >= quantidade pedida (estoque_por_centro + mapa centro -> cidade). Ainda não
  // consulta transportadora: o usuário escolhe as origens antes.
  const onMapearOrigensComEstoque = async () => {
    if (!produtosSelecionadosBase.length) {
      setErroCoberturaProduto('Selecione ao menos um produto do catálogo para mapear origens com estoque.');
      return;
    }
    const quantidadeAlvo = Number(String(quantidadeProduto).replace(',', '.')) || 0;
    if (quantidadeAlvo <= 0) {
      setErroCoberturaProduto('Informe a quantidade desejada para mapear as origens com estoque.');
      return;
    }
    setMapeandoOrigensComEstoque(true);
    setErroCoberturaProduto('');
    setOrigensEstoqueProduto([]);
    setOrigensEstoqueSelecionadas(new Set());
    setCoberturaProduto([]);
    setResultadoProduto([]);
    try {
      const mapaCentros = await mapaCentroParaCidade();
      let porCidadeComum = null;
      for (const produto of produtosSelecionadosBase) {
        // eslint-disable-next-line no-await-in-loop
        const linhasEstoque = await listarEstoquePorCentroDoCodigo(produto.codigo);
        const porCidade = new Map();
        linhasEstoque.forEach((linha) => {
          const centro = String(linha.centro).trim().toUpperCase();
          const cidade = mapaCentros.get(centro);
          if (!cidade) return;
          const chave = normalizarNomeOrigem(cidade);
          const atual = porCidade.get(chave) || { chave, cidade, quantidade: 0, centros: [] };
          atual.quantidade += Number(linha.quantidade || 0);
          atual.centros.push(centro);
          porCidade.set(chave, atual);
        });
        const suficientes = new Map(Array.from(porCidade.entries()).filter(([, item]) => item.quantidade >= quantidadeAlvo));
        if (porCidadeComum === null) {
          porCidadeComum = suficientes;
        } else {
          const intersecao = new Map();
          porCidadeComum.forEach((item, chave) => {
            const outro = suficientes.get(chave);
            if (!outro) return;
            intersecao.set(chave, {
              ...item,
              quantidade: Math.min(item.quantidade, outro.quantidade),
              centros: Array.from(new Set([...item.centros, ...outro.centros])),
            });
          });
          porCidadeComum = intersecao;
        }
      }
      const lista = Array.from((porCidadeComum || new Map()).values()).sort((a, b) => b.quantidade - a.quantidade);
      setOrigensEstoqueProduto(lista);
      setOrigensEstoqueSelecionadas(new Set(lista.map((item) => item.chave)));
      if (!lista.length) setErroCoberturaProduto('Nenhuma origem tem estoque suficiente (≥ quantidade informada) para o(s) produto(s) selecionado(s).');
    } catch (error) {
      setErroCoberturaProduto(error.message || 'Erro ao mapear origens com estoque.');
    } finally {
      setMapeandoOrigensComEstoque(false);
    }
  };

  const alternarOrigemEstoqueSelecionada = (chave) => {
    setOrigensEstoqueSelecionadas((atual) => {
      const novo = new Set(atual);
      if (novo.has(chave)) novo.delete(chave); else novo.add(chave);
      return novo;
    });
  };

  // Origem da tabela casa com a cidade de estoque pelo código do centro ou pelo
  // nome — as origens costumam vir como "Itajaí X São Paulo HUB", então aceita
  // prefixo/contém e não só igualdade.
  function origemCasaComEstoque(combo, origensEscolhidas) {
    const centroCombo = String(combo.codigoCentro || '').trim().toUpperCase();
    const nomeCombo = normalizarNomeOrigem(combo.origem).replace(/\s+/g, ' ');
    return origensEscolhidas.some((item) => {
      if (centroCombo && item.centros.includes(centroCombo)) return true;
      const cidade = item.chave.replace(/\s+/g, ' ');
      return nomeCombo === cidade || nomeCombo.startsWith(`${cidade} `) || (cidade.length >= 5 && nomeCombo.includes(cidade));
    });
  }

  // Passo 2: com as origens escolhidas, busca só as transportadoras que atendem o destino a partir delas.
  const onBuscarTransportadorasOrigensEstoque = async () => {
    if (!destinoCodigoProduto) {
      setErroCoberturaProduto('Informe o destino (CEP, IBGE ou cidade) para buscar as transportadoras.');
      return;
    }
    const origensEscolhidas = origensEstoqueProduto.filter((item) => origensEstoqueSelecionadas.has(item.chave));
    if (!origensEscolhidas.length) {
      setErroCoberturaProduto('Selecione ao menos uma origem com estoque.');
      return;
    }
    setCarregandoCoberturaProduto(true);
    setErroCoberturaProduto('');
    setCoberturaProduto([]);
    setResultadoProduto([]);
    try {
      const destinoResolvido = await resolverDestinoInput(destinoCodigoProduto);
      if (!destinoResolvido?.ibge) {
        setErroCoberturaProduto('Não foi possível identificar o destino informado na base IBGE/CEP. Use cidade, IBGE ou CEP válido.');
        return;
      }
      const combos = (await listarCoberturaDestinoDb({ destinoCodigo: destinoResolvido.ibge, canal: canalProduto }))
        .filter((combo) => origemCasaComEstoque(combo, origensEscolhidas));
      setCoberturaProduto(combos);
      setOrigensSelecionadasProduto(new Set(combos.map((item) => item.origemId)));
      if (!combos.length) setErroCoberturaProduto('Nenhuma transportadora atende esse destino/canal a partir das origens selecionadas.');
    } catch (error) {
      setErroCoberturaProduto(error.message || 'Erro ao buscar transportadoras.');
    } finally {
      setCarregandoCoberturaProduto(false);
    }
  };

  const alternarOrigemSelecionadaProduto = (origemId) => {
    setOrigensSelecionadasProduto((atual) => {
      const novo = new Set(atual);
      if (novo.has(origemId)) novo.delete(origemId); else novo.add(origemId);
      return novo;
    });
  };

  // Fase 2: com as opções já mapeadas, busca a malha só das origens
  // selecionadas (chamadas pequenas em paralelo) em vez de uma consulta única
  // com todas as origens do canal, e calcula o frete/ranking.
  const onSimularProduto = async () => {
    setErroSimulacao('');
    try {
      await executarSimulacaoProduto();
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao simular por produto.');
      finalizarProcessamentoUi('Falha na simulação', error.message || 'Erro ao simular por produto.', 100);
    }
  };

  const executarSimulacaoProduto = async () => {
    if (!produtosSelecionados.length) {
      setErroSimulacao(somenteComEstoque
        ? 'Nenhum produto selecionado tem estoque disponível. Desmarque o filtro ou selecione outro produto.'
        : 'Selecione ao menos um produto do catálogo para simular.');
      return;
    }
    if (!coberturaProduto.length) {
      setErroSimulacao('Mapeie as opções para o destino antes de simular.');
      return;
    }
    const combosSelecionados = coberturaProduto.filter((item) => origensSelecionadasProduto.has(item.origemId));
    if (!combosSelecionados.length) {
      setErroSimulacao('Selecione ao menos uma transportadora/origem para simular.');
      return;
    }

    iniciarProcessamentoUi('Simulação por produto', 'Validando destino...', 12);
    const destinoResolvido = await resolverDestinoInput(destinoCodigoProduto);
    const destinoFinal = destinoResolvido?.ibge || destinoCodigoProduto;

    if (destinoCodigoProduto && !destinoResolvido?.ibge) {
      setErroSimulacao('Não foi possível identificar o destino informado na base IBGE/CEP. Use cidade, IBGE ou CEP válido.');
      finalizarProcessamentoUi('Destino não identificado', 'Revise o destino informado e tente novamente.', 100);
      return;
    }

    atualizarProcessamentoUi('Buscando tabela das origens selecionadas...', 42);
    const origensUnicas = Array.from(new Set(combosSelecionados.map((item) => item.origem)));
    const basesPorOrigem = await Promise.all(
      origensUnicas.map((origemCidade) => carregarBaseOnline({
        origem: origemCidade,
        canal: canalProduto,
        destinoCodigo: destinoFinal,
      })),
    );
    // A busca por cidade traz todas as transportadoras daquela origem; restringe
    // às combinações transportadora/origem que o usuário deixou marcadas.
    const idsOrigensSelecionadas = new Set(combosSelecionados.map((item) => item.origemId));
    const baseOnline = basesPorOrigem.flat()
      .map((transportadora) => ({
        ...transportadora,
        origens: (transportadora.origens || []).filter((origemItem) => idsOrigensSelecionadas.has(origemItem.id)),
      }))
      .filter((transportadora) => transportadora.origens.length);

    atualizarProcessamentoUi('Calculando fretes e comparando transportadoras...', 82);
    const lookupOnline = buildLookupTables(baseOnline);
    const mapaCidades = new Map(cidadePorIbgeCompleto);
    (lookupOnline.cidadePorIbge || new Map()).forEach((cidade, ibge) => mapaCidades.set(ibge, cidade));
    if (destinoResolvido?.ibge && destinoResolvido?.cidade) {
      mapaCidades.set(destinoResolvido.ibge, destinoResolvido.uf ? `${destinoResolvido.cidade}/${destinoResolvido.uf}` : destinoResolvido.cidade);
    }

    const digitosDestino = String(destinoCodigoProduto || '').replace(/\D/g, '');
    const destinoCepInformado = digitosDestino.length === 8 ? digitosDestino : '';

    // simularSimples ranqueia separado por nome de origem ("Itajaí" vs "Itajaí X São
    // Paulo HUB"), o que deixava todo mundo em 1º. Aqui a pergunta é "qual a opção
    // mais barata entre todas as origens", então o ranking é refeito numa lista só.
    const rankearGlobal = (lista) => {
      const ordenados = [...lista].sort((a, b) => a.total - b.total || (usarPrazoProduto ? a.prazo - b.prazo : 0));
      const lider = ordenados[0] || null;
      return ordenados.map((item, idx) => {
        const substituta = idx === 0 ? ordenados[1] : ordenados[idx - 1];
        return {
          ...item,
          ranking: idx + 1,
          liderTransportadora: lider?.transportadora || '',
          liderValor: lider?.total || 0,
          perdeuPara: idx > 0 ? (lider?.transportadora || '') : '',
          proximaSeBloquear: substituta?.transportadora || '',
          freteSubstituta: substituta?.total || 0,
          diferencaLider: Math.max(item.total - (lider?.total || 0), 0),
          reducaoNecessariaPct: item.total > (lider?.total || 0) ? ((item.total - lider.total) / item.total) * 100 : 0,
          savingSegundo: idx === 0 && ordenados[1] ? Math.max(ordenados[1].total - item.total, 0) : 0,
        };
      });
    };

    const gruposPorProduto = produtosSelecionados.map((produto) => ({
      produto,
      resultados: rankearGlobal(simularSimples({
        transportadoras: baseOnline,
        origem: '',
        canal: canalProduto,
        peso: Number(produto.peso_kg || 0),
        cubagem: Number(produto.cubagem_m3 || 0),
        valorNF: Number(nfProduto || 0),
        destinoCodigo: destinoFinal,
        destinoCep: destinoCepInformado,
        cidadePorIbge: mapaCidades,
        gradeCanal: grade[canalProduto] || grade.ATACADO || [],
        usarPrazo: usarPrazoProduto,
      })),
    }));

    setResultadoProduto(gruposPorProduto);
    finalizarProcessamentoUi('Simulação concluída', 'Resultado da simulação por produto carregado.', 100);
  };

  const onSimularTransportadora = async () => {
    const entradas = modoLista
      ? listaCodigos.split(/\n|,|;/).map((item) => item.trim()).filter(Boolean)
      : destinoTransportadora ? [destinoTransportadora.trim()] : [];

    const resolvidos = await Promise.all(entradas.map(async (entrada) => {
      const destino = await resolverDestinoInput(entrada);
      return destino?.ibge ? destino : { ibge: entrada, cidade: '', uf: '' };
    }));

    const codigos = resolvidos.map((item) => item.ibge).filter(Boolean);

    if (entradas.length && !codigos.length) {
      setErroSimulacao('Não foi possível identificar os destinos informados na base IBGE/CEP.');
      return;
    }

    iniciarProcessamentoUi('Simulação por transportadora', 'Validando destinos e preparando consulta...', 12);

    atualizarProcessamentoUi('Buscando concorrentes no Supabase...', 36);

    const baseOnline = await carregarBaseOnline({
      origem: origemTransportadora,
      canal: canalTransportadora,
      destinoCodigos: codigos,
      nomeTransportadora: transportadora,
    });

    atualizarProcessamentoUi('Montando base da análise...', 72);

    const lookupOnline = buildLookupTables(baseOnline);
    const mapaCidades = new Map(cidadePorIbgeCompleto);
    (lookupOnline.cidadePorIbge || new Map()).forEach((cidade, ibge) => mapaCidades.set(ibge, cidade));
    resolvidos.forEach((destino) => {
      if (destino?.ibge && destino?.cidade) {
        mapaCidades.set(destino.ibge, destino.uf ? `${destino.cidade}/${destino.uf}` : destino.cidade);
      }
    });

    atualizarProcessamentoUi('Calculando cenário competitivo...', 88);

    // Inclui as negociações disponíveis pra simular como concorrentes "(negociação)".
    const ibgesRecorteTransportadora = codigos.length
      ? codigos
      : extrairIbgesDestinoBaseSimulador(baseOnline, canalTransportadora, origemTransportadora);
    const baseNegociacoes = incluirNegociacoesTransportadora && transportadora
      ? await carregarNegociacoesComparacaoSimulador({
        canal: canalTransportadora,
        origem: origemTransportadora,
        transportadoraSelecionada: transportadora,
        ibgesDestino: ibgesRecorteTransportadora,
      })
      : [];
    const baseTranspComNegoc = [
      ...baseOnline,
      ...baseNegociacoes,
    ];
    setResultadoTransportadora(simularPorTransportadora({
      transportadoras: baseTranspComNegoc,
      nomeTransportadora: transportadora,
      canal: canalTransportadora,
      origem: origemTransportadora,
      destinoCodigos: codigos,
      peso: Number(pesoTransportadora || 0),
      valorNF: Number(nfTransportadora || 0),
      cidadePorIbge: mapaCidades,
      gradeCanal: grade[canalTransportadora] || grade.ATACADO || [],
    }));

    finalizarProcessamentoUi('Simulação concluída', 'A comparação entre transportadoras foi carregada.', 100);
  };
  const exportarSimulacaoTransportadora = () => {
    if (!resultadoTransportadora.length) return;
    const { nomeArquivo, csv } = exportarLinhasCsv(`simulacao-${transportadora.toLowerCase().replace(/\s+/g, '-')}.csv`, [
      ['Transportadora', 'Origem', 'Destino', 'UF', 'IBGE', 'Prazo', 'Frete Final', '% sobre NF', 'Perdeu para', 'Substituta se bloquear', 'Frete substituta', 'Saving vs 2º', 'Diferença Líder', 'Redução % Líder'],
      ...resultadoTransportadora.map((item) => [
        item.transportadora,
        item.origem,
        item.cidadeDestino || `IBGE ${item.ibgeDestino}`,
        item.ufDestino,
        item.ibgeDestino,
        item.prazo,
        item.total.toFixed(2),
        item.percentualSobreNF.toFixed(2),
        item.perdeuPara || '',
        item.proximaSeBloquear || '',
        item.freteSubstituta?.toFixed?.(2) || '0.00',
        item.savingSegundo.toFixed(2),
        item.diferencaLider.toFixed(2),
        item.reducaoNecessariaPct.toFixed(2),
      ]),
    ]);
    downloadCsv(nomeArquivo, csv);
  };
  const onSimularGrade = async () => {
    if (!transportadoraAnalise) {
      setErroSimulacao('Informe a transportadora para gerar a análise.');
      return;
    }

    // Com "Incluir negociações" a origem pode ficar vazia: ela vem das próprias negociações da transportadora.
    if (!origemAnalise && !incluirNegociacoesAnalise) {
      setErroSimulacao('Para evitar travamento em bases B2C grandes, selecione uma Origem para quebrar a análise (ou marque "Incluir negociações" para usar a origem da negociação). Depois você pode repetir para Itajaí, Itupeva, Campo Grande etc.');
      return;
    }

    iniciarProcessamentoUi('Análise de transportadora', `Preparando análise de ${transportadoraAnalise}${origemAnalise ? ` em ${origemAnalise}` : ''}...`, 8);

    try {
      atualizarProcessamentoUi('Buscando apenas destinos da transportadora nesta origem/UF...', 28);

      let baseOnline = [];
      let baseNegociacoes = [];
      let origemEfetiva = origemAnalise;

      if (origemAnalise) {
        baseOnline = await carregarBaseOnline({
          canal: canalAnalise,
          origem: origemAnalise,
          nomeTransportadora: transportadoraAnalise,
          ufDestino: ufAnalise,
        });
        const ibgesRecorteAnalise = extrairIbgesDestinoBaseSimulador(baseOnline, canalAnalise, origemAnalise);
        // Transportadora só em negociação: base online vazia → busca as negociações sem recorte de destino.
        baseNegociacoes = incluirNegociacoesAnalise
          ? await carregarNegociacoesComparacaoSimulador({
            canal: canalAnalise,
            origem: origemAnalise,
            transportadoraSelecionada: transportadoraAnalise,
            ibgesDestino: ufAnalise ? [] : ibgesRecorteAnalise,
            ufsDestino: ufAnalise ? [ufAnalise] : [],
          })
          : [];
      } else {
        // Sem origem: descobre as origens pelas negociações da transportadora.
        baseNegociacoes = await carregarNegociacoesComparacaoSimulador({
          canal: canalAnalise,
          origem: '',
          transportadoraSelecionada: transportadoraAnalise,
          ibgesDestino: [],
          ufsDestino: ufAnalise ? [ufAnalise] : [],
        });
        const origensNegociacao = [...new Set(
          baseNegociacoes.flatMap((t) => (t.origens || []).map((o) => String(o.cidade || '').trim()).filter(Boolean))
        )];
        if (origensNegociacao.length === 1) origemEfetiva = origensNegociacao[0];
        for (const origemNeg of origensNegociacao.slice(0, 5)) {
          const parcial = await carregarBaseOnline({
            canal: canalAnalise,
            origem: origemNeg,
            nomeTransportadora: transportadoraAnalise,
            ufDestino: ufAnalise,
          });
          baseOnline = mesclarBasesTransportadorasSimulador([baseOnline, parcial].filter((b) => b.length));
        }
        if (origemEfetiva) setOrigemAnalise(origemEfetiva);
      }
      const baseAnaliseComNegoc = [
        ...baseOnline,
        ...baseNegociacoes,
      ];

      if (!baseAnaliseComNegoc.length) {
        setResultadoAnalise(null);
        finalizarProcessamentoUi('Sem dados para analisar', 'Não foram encontradas rotas/cotações para essa transportadora, origem e canal.', 100);
        return;
      }

      atualizarProcessamentoUi('Organizando rotas, destinos e faixas...', 62);

      const lookupOnline = buildLookupTables(baseAnaliseComNegoc);
      const mapaCidades = new Map(cidadePorIbgeCompleto);
      (lookupOnline.cidadePorIbge || new Map()).forEach((cidade, ibge) => mapaCidades.set(ibge, cidade));

      atualizarProcessamentoUi('Calculando aderência, saving e ranking da origem...', 84);
      await cederThread();

      const resultado = analisarTransportadoraPorGrade({
        transportadoras: baseAnaliseComNegoc,
        nomeTransportadora: transportadoraAnalise,
        canal: canalAnalise,
        origem: origemEfetiva,
        ufDestino: ufAnalise,
        grade: grade[canalAnalise] || grade.ATACADO || [],
        cidadePorIbge: mapaCidades,
      });

      const detalhes = ufAnalise
        ? (resultado.detalhes || []).filter((item) => String(item.ufDestino || '').toUpperCase() === ufAnalise)
        : resultado.detalhes || [];

      const resultadoFinal = ufAnalise ? {
        ...resultado,
        detalhes,
        rotasAvaliadas: detalhes.length,
        vitorias: detalhes.filter((item) => Number(item.ranking) === 1).length,
        aderencia: detalhes.length ? (detalhes.filter((item) => Number(item.ranking) === 1).length / detalhes.length) * 100 : 0,
        saving: detalhes.reduce((acc, item) => acc + Number(item.savingSegundo || 0), 0),
        freteMedio: detalhes.length ? detalhes.reduce((acc, item) => acc + Number(item.total || 0), 0) / detalhes.length : 0,
        prazoMedio: detalhes.length ? detalhes.reduce((acc, item) => acc + Number(item.prazo || 0), 0) / detalhes.length : 0,
      } : resultado;

      setResultadoAnalise(resultadoFinal);

      finalizarProcessamentoUi('Análise concluída', `Relatório gerado para ${transportadoraAnalise}${origemEfetiva ? ` em ${origemEfetiva}` : ''}.`, 100);
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao gerar análise. Tente uma origem menor ou atualize as opções.');
      finalizarProcessamentoUi('Erro na análise', 'A análise foi interrompida. Tente filtrar outra origem.', 100);
    }
  };
  const exportarAnalise = () => {
    if (!resultadoAnalise?.detalhes?.length) return;
    const { nomeArquivo, csv } = exportarLinhasCsv(`analise-${transportadoraAnalise.toLowerCase().replace(/\s+/g, '-')}.csv`, [
      ['Transportadora', 'Origem', 'Destino', 'UF', 'IBGE', 'Peso', 'Valor NF', 'Prazo', 'Ranking', 'Frete Final', '% sobre NF', 'Perdeu para', 'Substituta', 'Saving 2º'],
      ...resultadoAnalise.detalhes.map((item) => [
        item.transportadora,
        item.origem,
        item.cidadeDestino || `IBGE ${item.ibgeDestino}`,
        item.ufDestino,
        item.ibgeDestino,
        item.gradePeso,
        item.gradeValorNF,
        item.prazo,
        item.ranking,
        item.total.toFixed(2),
        item.percentualSobreNF.toFixed(2),
        item.perdeuPara || '',
        item.proximaSeBloquear || '',
        item.savingSegundo.toFixed(2),
      ]),
    ]);
    downloadCsv(nomeArquivo, csv);
  };
  const onAnalisarCobertura = async () => {
    iniciarProcessamentoUi('Cobertura de tabela', 'Buscando base online no Supabase...', 15);
    try {
      const baseOnline = await carregarBaseOnline({
        canal: canalCobertura,
        origem: origemCobertura,
      });
      const ibgesRecorteCobertura = extrairIbgesDestinoBaseSimulador(baseOnline, canalCobertura, origemCobertura);
      const baseNegociacoes = incluirNegociacoesCobertura && (ufCobertura || ibgesRecorteCobertura.length)
        ? await carregarNegociacoesComparacaoSimulador({
          canal: canalCobertura,
          origem: origemCobertura,
          transportadoraSelecionada: transportadoraCobertura,
          ibgesDestino: ufCobertura ? [] : ibgesRecorteCobertura,
          ufsDestino: ufCobertura ? [ufCobertura] : [],
        })
        : [];
      const base = [...(baseOnline.length ? baseOnline : transportadoras), ...baseNegociacoes];
      setResultadoCobertura(analisarCoberturaTabela({
        transportadoras: base,
        canal: canalCobertura,
        origem: origemCobertura,
        transportadora: transportadoraCobertura,
        ufDestino: ufCobertura,
        cidadePorIbge: cidadePorIbgeCompleto,
      }));
      finalizarProcessamentoUi('Cobertura analisada', 'Resultado carregado.', 100);
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao analisar cobertura.');
      finalizarProcessamentoUi('Erro', 'Não foi possível analisar a cobertura.', 100);
    }
  };
  const exportarCobertura = () => {
    if (!resultadoCobertura?.faltantes?.length) return;
    const { nomeArquivo, csv } = exportarLinhasCsv('cobertura-faltantes.csv', [
      ['Origem', 'UF Destino', 'Cidade Destino', 'IBGE Destino', 'Status'],
      ...resultadoCobertura.faltantes.map((item) => [item.origem, item.uf, item.cidade || '', item.ibge, 'Sem tabela']),
    ]);
    downloadCsv(nomeArquivo, csv);
  };

  // ETAPA 1 — Buscar CT-es: monta a base navegável (tipo BI) em tela.
  // Não roda simulação; apenas busca/normaliza/enriquece os CT-es e guarda o
  // contexto necessário para a etapa 2 simular somente o que estiver na tela.
  const onBuscarCtesRealizado = async () => {
    if (buscaRealizadoAbortRef.current) buscaRealizadoAbortRef.current.abort();
    const controladorBusca = new AbortController();
    buscaRealizadoAbortRef.current = controladorBusca;
    simulacaoRealizadoEmCursoRef.current = false;
    setResultadoRealizado(null);
    if (!transportadoraRealizado) {
      setErroSimulacao('Selecione a transportadora/tabela que será simulada no realizado.');
      return;
    }

    setErroSimulacao('');
    setFiltroDetalhe('');
    setPaginaDetalhe(0);
    setLinhasExpandidas(new Set());
    setResultadoRealizado(null);
    limparFiltrosBiRealizado();
    setBuscandoCtesRealizado(true);
    iniciarProcessamentoUi('Buscar CT-es do realizado', 'Carregando negociação, vínculos e CT-es...', 8);

    try {
      atualizarProcessamentoUi('Carregando negociação...', 12);
      const mapaVinculos = await carregarMapaVinculosSimulador();
      // Seleção exclusiva desta execução: ajuda a localizar os CT-es que serão
      // comparados sem alterar o cadastro global nem o cache local de vínculos.
      if (isReajusteRealizadoSelecionado && transportadoraBaseReajusteRealizado) {
        nomesRealizadoParaComparar.forEach((nomeRealizado) => {
          const chave = normalizarChaveSimulador(nomeRealizado);
          if (chave) mapaVinculos.set(chave, transportadoraBaseReajusteRealizado);
        });
      }
      atualizarProcessamentoUi('Carregando vínculos de transportadoras...', 16);
      const ehNegociacaoSelecionada = nomesNegociacaoRealizado.includes(transportadoraRealizado);
      // Vínculo traduz nome-do-CT-e -> nome-da-tabela; só faz sentido aplicar quando
      // o texto selecionado NÃO é já um nome de cadastro oficial conhecido (ex.: veio
      // digitado/colado de fora). Aplicar em cima de um nome oficial já correto
      // (ex.: "3G TRANSPORTE") podia trocá-lo por um apelido cadastrado em outro
      // fluxo (ex.: "3G", criado pelo reajuste) e quebrar o casamento de nome
      // depois — a malha carregava, mas a linha vencedora nunca era reconhecida
      // como a transportadora selecionada.
      const ehTransportadoraOficialConhecida = todasTransportadorasDisponiveis.includes(transportadoraRealizado);
      const nomeTabelaSelecionada = (ehNegociacaoSelecionada || ehTransportadoraOficialConhecida)
        ? transportadoraRealizado
        : aplicarVinculoTransportadora(transportadoraRealizado, mapaVinculos);
      let negociacaoRealizadoAtual = ehNegociacaoSelecionada ? negociacaoSelecionadaRealizado : null;
      const ehReajusteSelecionado = isReajusteNegociacaoSimulador(negociacaoRealizadoAtual);
      const transportadoraBaseReajuste = ehReajusteSelecionado
        ? transportadoraBaseNegociacaoSimulador(negociacaoRealizadoAtual)
        : '';

      atualizarProcessamentoUi('Buscando malha da transportadora/tabela selecionada...', 20);
      let baseSelecionada = [];

      if (ehNegociacaoSelecionada) {
        let capaNegociacao = negociacaoRealizadoAtual;

        // Nunca hidrate a negociação inteira antes de buscar o realizado. Uma
        // importação pode ter centenas de milhares de itens e derrubar a aba
        // mesmo quando o usuário pediu poucos dias. A capa fornece a origem; os
        // itens/rotas serão carregados abaixo, já recortados pelos CT-es reais.
        const negociacoesConvertidas = capaNegociacao
          ? converterTabelasNegociacaoParaSimulador([capaNegociacao], { canal: canalRealizado })
          : transportadorasNegociacaoRealizado;

        baseSelecionada = negociacoesConvertidas.filter((item) =>
          normalizarTransportadoraSimulador(item.nome) === normalizarTransportadoraSimulador(nomeTabelaSelecionada)
          || transportadoraCompativelSimulador(item.nome, nomeTabelaSelecionada)
        );
      } else {
        const baseJaCarregada = basesMalhaRealizadoSelecionada.length
          ? filtrarBasePorTransportadoraSimulador(basesMalhaRealizadoSelecionada, transportadoraRealizado)
          : [];

        // A pré-carga da tela traz só as origens (sem rotas), para o seletor.
        // Ela nunca serve como malha de simulação.
        const malhaJaTemRotas = baseJaCarregada.some((transportadora) => (
          !transportadora?.apenasOrigens
          && (transportadora?.origens || []).some((origem) => (origem?.rotas || []).length)
        ));

        // Sem origem nem UF, uma transportadora com muitas origens obriga a ler a
        // malha inteira (centenas de milhares de rotas) e a busca nunca termina.
        const origensDaTabela = extrairOrigensBaseSimulador(baseJaCarregada, canalRealizado);
        if (!malhaJaTemRotas && !origemRealizado && !ufsDestinoFiltroRealizado.length && origensDaTabela.length > 1) {
          setErroSimulacao(`${transportadoraRealizado} tem ${origensDaTabela.length} origens no canal ${canalRealizado}. Escolha uma origem (ou pelo menos uma UF de destino) antes de buscar — carregar a malha inteira de uma vez não termina.`);
          finalizarProcessamentoUi('Escolha uma origem', 'A malha completa da transportadora é grande demais para carregar de uma vez.', 100);
          setBuscandoCtesRealizado(false);
          return;
        }

        const precisaBuscarMalha = !malhaJaTemRotas || origemRealizado || ufsDestinoFiltroRealizado.length;
        if (precisaBuscarMalha) {
          const baseOficial = await carregarBaseOnlinePorUfDestino({
            nomeTransportadora: nomeTabelaSelecionada,
            canal: canalRealizado,
            origem: origemRealizado || '',
            ufDestino: ufsDestinoFiltroRealizado,
            // Aqui só interessa a malha da tabela escolhida; a concorrência é
            // montada depois, por rota real dos CT-es.
            somenteTransportadora: true,
          });
          baseSelecionada = filtrarBasePorTransportadoraSimulador(baseOficial, nomeTabelaSelecionada);
        }

        if (!baseSelecionada.length && malhaJaTemRotas) baseSelecionada = baseJaCarregada;
      }

      let origensTabelaSelecionada = extrairOrigensBaseSimulador(baseSelecionada, canalRealizado);
      let ufsDestinoTabelaSelecionada = extrairUfsDestinoBaseSimulador(baseSelecionada, canalRealizado, origemRealizado);
      if (ehNegociacaoSelecionada && negociacaoRealizadoAtual) {
        if (!origensTabelaSelecionada.length) {
          origensTabelaSelecionada = extrairOrigensCapaNegociacao(negociacaoRealizadoAtual);
        }
        if (!ufsDestinoTabelaSelecionada.length) {
          ufsDestinoTabelaSelecionada = [];
        }
      }
      const origensMarcadasFiltro = origemRealizado ? [] : origensRealizadoMarcadasValidas;
      const origensFiltroEfetivo = origemRealizado
        ? []
        : (origensMarcadasFiltro.length ? origensMarcadasFiltro : origensTabelaSelecionada);
      const ufsDestinoEfetivasRealizado = ufsDestinoFiltroRealizado.length
        ? ufsDestinoFiltroRealizado
        : ufsDestinoTabelaSelecionada;
      const ufOrigemEfetivaRealizado = ufOrigemRealizado
        || (ehNegociacaoSelecionada ? extrairUfOrigemCapaNegociacao(negociacaoRealizadoAtual) : '');

      // Uma negociação sem destinos conhecidos nunca pode virar uma consulta
      // irrestrita por origem/canal. Para tabelas grandes, exige um recorte de
      // UF e carrega os itens somente depois que os CT-es forem encontrados.
      if (
        ehNegociacaoSelecionada
        && !ufsDestinoEfetivasRealizado.length
        && !destinoRealizado
        && !origemRealizado
        && !origensFiltroEfetivo.length
      ) {
        const resumoCapaBusca = negociacaoRealizadoAtual?.resumo_simulacao || negociacaoRealizadoAtual?.resumo_capa || {};
        const totalItensBusca = Number(resumoCapaBusca?.totais_itens?.total || 0);
        setErroSimulacao(
          totalItensBusca > 5000
            ? `A negociação tem ${totalItensBusca.toLocaleString('pt-BR')} itens. Selecione ao menos uma UF de destino para buscar somente o recorte necessário.`
            : 'Não foi possível identificar os destinos da negociação. Atualize a negociação ou selecione ao menos uma UF de destino.',
        );
        finalizarProcessamentoUi('Escolha uma UF de destino', 'A busca ampla foi bloqueada para não sobrecarregar a base.', 100);
        return;
      }

      atualizarProcessamentoUi('Buscando CT-es realizados — página 1...', 28);
      let rowsBrutos = await buscarRealizadoLocalCtesExpandido({
        canal: canalRealizado,
        origem: origemRealizado,
        origens: origensFiltroEfetivo,
        destino: destinoRealizado,
        ufOrigem: ufOrigemEfetivaRealizado,
        ufDestino: ufsDestinoEfetivasRealizado,
        inicio: inicioRealizado,
        fim: fimRealizado,
        limit: limiteRealizado,
        somenteDadosCompletos: apenasDadosCompletosRealizado,
        signal: controladorBusca.signal,
      }, (qtd) => {
        atualizarProcessamentoUi(`Buscando CT-es realizados... ${qtd.toLocaleString('pt-BR')} carregados`, Math.min(58, 28 + Math.floor(qtd / 500)));
      });
      rowsBrutos = filtrarRowsPorOrigensRealizado(rowsBrutos, origensMarcadasFiltro);
      const temFiltroManualRealizado = Boolean(
        origemRealizado
        || origensMarcadasFiltro.length
        || destinoRealizado
        || ufOrigemRealizado
        || ufsDestinoFiltroRealizado.length
      );
      const usouRecorteDaMalhaRealizado = Boolean(
        (Array.isArray(origensFiltroEfetivo) && origensFiltroEfetivo.length)
        || (Array.isArray(ufsDestinoEfetivasRealizado) && ufsDestinoEfetivasRealizado.length)
      );
      if (!ehNegociacaoSelecionada && !rowsBrutos.length && (temFiltroManualRealizado || usouRecorteDaMalhaRealizado)) {
        atualizarProcessamentoUi('Nenhum CT-e pela malha oficial. Refazendo busca pelo recorte informado/canal...', 60);
        rowsBrutos = await buscarRealizadoLocalCtesExpandido({
          canal: canalRealizado,
          origem: origemRealizado,
          origens: origensMarcadasFiltro,
          destino: destinoRealizado,
          ufOrigem: ufOrigemEfetivaRealizado,
          ufDestino: ufsDestinoFiltroRealizado,
          inicio: inicioRealizado,
          fim: fimRealizado,
          limit: limiteRealizado,
          somenteDadosCompletos: apenasDadosCompletosRealizado,
          signal: controladorBusca.signal,
        }, (qtd) => {
          atualizarProcessamentoUi(`Buscando CT-es sem o recorte da malha oficial... ${qtd.toLocaleString('pt-BR')} carregados`, Math.min(68, 60 + Math.floor(qtd / 500)));
        });
        rowsBrutos = filtrarRowsPorOrigensRealizado(rowsBrutos, origensMarcadasFiltro);
      }

      let rowsBrutosFiltrados = aplicarFiltrosPadraoRealizadoSim(rowsBrutos, {
        // CPS LOG fica excluído por padrão em qualquer base.
        // Marque a opção na tela somente quando quiser analisar CPS LOG.
        incluirCpsLog: incluirCpsLogRealizado,
        incluirCpComercial: incluirCpComercialRealizado,
        incluirTodosTomadores: incluirTodosTomadoresRealizado,
      });

      atualizarProcessamentoUi('Resolvendo IBGE dos CT-es e aplicando vínculos...', 70);
      let rowsComIbgeBaseAntesCps = rowsBrutosFiltrados.map((row) => {
        const ibgeDestino = resolverIbgeRealizadoPorCidade(row, 'destino', indiceIbgeRealizado);
        const ibgeOrigem = resolverIbgeRealizadoPorCidade(row, 'origem', indiceIbgeRealizado);
        const nomeOriginal = String(row.transportadora || '').trim();
        const nomeVinculado = aplicarVinculoTransportadora(nomeOriginal, mapaVinculos);
        return { ...row, ibgeOrigem, ibgeDestino, transportadora: nomeVinculado };
      });

      // Segunda barreira: depois dos vínculos, a transportadora pode virar CPS LOG.
      let rowsComIbgeBase = filtrarOpcoesRealizadoSim(rowsComIbgeBaseAntesCps, {
        incluirCpsLog: incluirCpsLogRealizado,
        incluirCpComercial: incluirCpComercialRealizado,
      });

      let mapasTracking;
      let trackingEnriquecido;
      if (apenasDadosCompletosRealizado) {
        atualizarProcessamentoUi('Usando volumes/cubagem final da base de CT-e realizado...', 82);
        mapasTracking = { mapaChaveCte: new Map(), mapaChaveNfe: new Map(), mapaNota: new Map(), mapaNumeroCte: new Map(), total: 0, erro: '' };
        trackingEnriquecido = enriquecerRealizadoComBase(rowsComIbgeBase);
      } else {
        atualizarProcessamentoUi('Cruzando CT-es com Tracking no Supabase para volumes e cubagem...', 82);
        mapasTracking = await buscarTrackingParaRealizado(rowsComIbgeBase, (processados, total, tipo) => {
          atualizarProcessamentoUi(
            `Cruzando CT-es com Tracking... ${processados.toLocaleString('pt-BR')}/${total.toLocaleString('pt-BR')} lote(s) (${tipo})`,
            Math.min(87, 82 + Math.floor((processados / Math.max(total, 1)) * 5)),
          );
        });
        trackingEnriquecido = enriquecerRealizadoComTracking(rowsComIbgeBase, mapasTracking);
      }

      // Terceira barreira: garante que CPS LOG não entre mesmo se vier enriquecido/vinculado no Tracking.
      let linhasEnriquecidasFiltradas = filtrarRowsPorOrigensRealizado(
        filtrarOpcoesRealizadoSim(trackingEnriquecido.linhas || [], {
          incluirCpsLog: incluirCpsLogRealizado,
          incluirCpComercial: incluirCpComercialRealizado,
        }),
        origensMarcadasFiltro
      );

      if (!ehNegociacaoSelecionada && !linhasEnriquecidasFiltradas.length && usouRecorteDaMalhaRealizado) {
        atualizarProcessamentoUi('Base final zerou pela malha oficial. Refazendo sem esse recorte...', 84);
        rowsBrutos = await buscarRealizadoLocalCtesExpandido({
          canal: canalRealizado,
          origem: origemRealizado,
          origens: origensMarcadasFiltro,
          destino: destinoRealizado,
          ufOrigem: ufOrigemEfetivaRealizado,
          ufDestino: ufsDestinoFiltroRealizado,
          inicio: inicioRealizado,
          fim: fimRealizado,
          limit: limiteRealizado,
          somenteDadosCompletos: apenasDadosCompletosRealizado,
          signal: controladorBusca.signal,
        }, (qtd) => {
          atualizarProcessamentoUi(`Buscando CT-es sem o recorte da malha oficial... ${qtd.toLocaleString('pt-BR')} carregados`, Math.min(88, 84 + Math.floor(qtd / 500)));
        });
        rowsBrutos = filtrarRowsPorOrigensRealizado(rowsBrutos, origensMarcadasFiltro);

        rowsBrutosFiltrados = aplicarFiltrosPadraoRealizadoSim(rowsBrutos, {
          incluirCpsLog: incluirCpsLogRealizado,
          incluirCpComercial: incluirCpComercialRealizado,
          incluirTodosTomadores: incluirTodosTomadoresRealizado,
        });
        rowsComIbgeBaseAntesCps = rowsBrutosFiltrados.map((row) => {
          const ibgeDestino = resolverIbgeRealizadoPorCidade(row, 'destino', indiceIbgeRealizado);
          const ibgeOrigem = resolverIbgeRealizadoPorCidade(row, 'origem', indiceIbgeRealizado);
          const nomeOriginal = String(row.transportadora || '').trim();
          const nomeVinculado = aplicarVinculoTransportadora(nomeOriginal, mapaVinculos);
          return { ...row, ibgeOrigem, ibgeDestino, transportadora: nomeVinculado };
        });
        rowsComIbgeBase = filtrarOpcoesRealizadoSim(rowsComIbgeBaseAntesCps, {
          incluirCpsLog: incluirCpsLogRealizado,
          incluirCpComercial: incluirCpComercialRealizado,
        });
        if (apenasDadosCompletosRealizado) {
          mapasTracking = { mapaChaveCte: new Map(), mapaChaveNfe: new Map(), mapaNota: new Map(), mapaNumeroCte: new Map(), total: 0, erro: '' };
          trackingEnriquecido = enriquecerRealizadoComBase(rowsComIbgeBase);
        } else {
          mapasTracking = await buscarTrackingParaRealizado(rowsComIbgeBase, (processados, total, tipo) => {
            atualizarProcessamentoUi(
              `Cruzando CT-es com Tracking... ${processados.toLocaleString('pt-BR')}/${total.toLocaleString('pt-BR')} lote(s) (${tipo})`,
              Math.min(88, 84 + Math.floor((processados / Math.max(total, 1)) * 4)),
            );
          });
          trackingEnriquecido = enriquecerRealizadoComTracking(rowsComIbgeBase, mapasTracking);
        }
        linhasEnriquecidasFiltradas = filtrarRowsPorOrigensRealizado(
          filtrarOpcoesRealizadoSim(trackingEnriquecido.linhas || [], {
            incluirCpsLog: incluirCpsLogRealizado,
            incluirCpComercial: incluirCpComercialRealizado,
          }),
          origensMarcadasFiltro
        );
      }

      if (ehNegociacaoSelecionada && negociacaoRealizadoAtual?.id && linhasEnriquecidasFiltradas.length) {
        const recorteNegociacao = {
          ...montarRecorteNegociacaoRealizado(linhasEnriquecidasFiltradas),
          signal: controladorBusca.signal,
        };
        const totalDestinosRecorte = recorteNegociacao.ibgesDestino.length || recorteNegociacao.ufsDestino.length;
        atualizarProcessamentoUi(
          totalDestinosRecorte
            ? `Carregando tabela da negociacao para ${totalDestinosRecorte.toLocaleString('pt-BR')} destino(s) do recorte...`
            : 'Carregando tabela da negociacao para o recorte...',
          88,
        );

        const detalhadaRecorte = await carregarDetalhesNegociacaoParaSimulacao(
          negociacaoRealizadoAtual,
          recorteNegociacao,
          (processados, total) => {
            atualizarProcessamentoUi(
              `Carregando tabela da negociacao... ${processados.toLocaleString('pt-BR')}/${total.toLocaleString('pt-BR')} destino(s) do recorte`,
              Math.min(91, 88 + Math.floor((processados / total) * 3)),
            );
          },
        );
        negociacaoRealizadoAtual = detalhadaRecorte;

        const negociacoesConvertidas = converterTabelasNegociacaoParaSimulador([detalhadaRecorte], { canal: canalRealizado });
        baseSelecionada = negociacoesConvertidas.filter((item) =>
          normalizarTransportadoraSimulador(item.nome) === normalizarTransportadoraSimulador(nomeTabelaSelecionada)
          || transportadoraCompativelSimulador(item.nome, nomeTabelaSelecionada)
        );
        origensTabelaSelecionada = extrairOrigensBaseSimulador(baseSelecionada, canalRealizado);
        ufsDestinoTabelaSelecionada = extrairUfsDestinoBaseSimulador(baseSelecionada, canalRealizado, origemRealizado);
      }

      const diagnosticoBuscaRealizado = {
        transportadora: transportadoraRealizado,
        tabelaUsada: nomeTabelaSelecionada,
        canal: canalRealizado,
        oficial: !ehNegociacaoSelecionada,
        origem: origemRealizado,
        origensMarcadas: origensMarcadasFiltro,
        destino: destinoRealizado,
        ufOrigem: ufOrigemEfetivaRealizado,
        ufDestino: ufsDestinoEfetivasRealizado,
        malha: {
          tabelas: baseSelecionada.length,
          origens: origensTabelaSelecionada.length,
          ufsDestino: ufsDestinoTabelaSelecionada.length,
        },
        etapas: {
          brutos: rowsBrutos.length,
          aposFiltrosPadrao: rowsBrutosFiltrados.length,
          aposVinculoIbge: rowsComIbgeBase.length,
          tracking: trackingEnriquecido.linhas?.length || 0,
          final: linhasEnriquecidasFiltradas.length,
          trackingVinculados: trackingEnriquecido.vinculados,
          trackingSemVinculo: trackingEnriquecido.semTracking,
        },
      };
      if (!linhasEnriquecidasFiltradas.length) {
        setBaseRealizadoCarregada(null);
        const detalheEtapas = ` Etapas: brutos=${rowsBrutos.length}, aposFiltrosPadrao=${rowsBrutosFiltrados.length}, aposVinculoIbge=${rowsComIbgeBase.length}, tracking=${trackingEnriquecido.linhas?.length || 0}, final=${linhasEnriquecidasFiltradas.length}.`;
        const detalheMalha = !ehNegociacaoSelecionada
          ? ` Malha oficial usada: ${baseSelecionada.length} tabela(s), ${origensTabelaSelecionada.length} origem(ns), ${ufsDestinoTabelaSelecionada.length} UF(s) destino.`
          : '';
        // Quando o filtro padrão de tomadores zera toda a base (brutos > 0, mas
        // aposFiltrosPadrao = 0), mostra o motivo e os tomadores encontrados para
        // o usuário entender por que nenhum CT-e passou e como destravar.
        let detalheTomadores = '';
        if (rowsBrutos.length > 0 && rowsBrutosFiltrados.length === 0) {
          const { ignorados } = particionarCtesPorPolitica(rowsBrutos, {
            ocultarEbazar: true,
            incluirCpsLog: incluirCpsLogRealizado,
            incluirCpComercial: incluirCpComercialRealizado,
            incluirTodosTomadores: incluirTodosTomadoresRealizado,
          });
          const porCodigo = new Map();
          const porTomador = new Map();
          ignorados.forEach((row) => {
            porCodigo.set(row.codigoExclusao, (porCodigo.get(row.codigoExclusao) || 0) + 1);
            const tom = String(row.tomadorExclusao || '').trim() || '(vazio)';
            porTomador.set(tom, (porTomador.get(tom) || 0) + 1);
          });
          const motivoPrincipal = [...porCodigo.entries()].sort((a, b) => b[1] - a[1])[0];
          const topTomadores = [...porTomador.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([nome, qtd]) => `${nome} (${qtd})`)
            .join(', ');
          const ehFiltroTomador = motivoPrincipal
            && (motivoPrincipal[0] === 'tomador_nao_aceito' || motivoPrincipal[0] === 'tomador_vazio');
          detalheTomadores = ` Todos os ${rowsBrutos.length.toLocaleString('pt-BR')} CT-es foram removidos pelo filtro padrão (a base mantém só os tomadores ${TOMADORES_CTE_PADRAO.join(', ')}). Tomadores encontrados: ${topTomadores || '—'}.`;
          if (ehFiltroTomador && !incluirTodosTomadoresRealizado) {
            detalheTomadores += ' Marque "Incluir todos os tomadores" em Expandir opções para simular estes CT-es.';
          }
        }
        setErroSimulacao(`Nenhum CT-e encontrado para os filtros informados. Revise período, origem, UF, canal ou aumente o limite.${detalheTomadores}${detalheMalha}${detalheEtapas}`);
        finalizarProcessamentoUi('Sem CT-es', 'Nenhum CT-e foi encontrado para os filtros informados.', 100);
        return;
      }

      const totalComTracking = linhasEnriquecidasFiltradas.filter((row) => row.trackingMatch).length;

      setBaseRealizadoCarregada({
        geradoEm: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        linhas: linhasEnriquecidasFiltradas,
        contexto: {
          transportadora: transportadoraRealizado,
          nomeTabelaSelecionada,
          ehNegociacaoSelecionada,
          negociacaoRealizadoAtual,
          ehReajusteSelecionado,
          transportadoraBaseReajuste,
          baseSelecionada,
          origensFiltroEfetivo,
          ufsDestinoEfetivasRealizado,
          ufsDestinoFiltroRealizado: [...ufsDestinoFiltroRealizado],
          canal: canalRealizado,
          modo: modoRealizado,
          origem: origemRealizado,
          origensMarcadas: origensMarcadasFiltro,
          destino: destinoRealizado,
          ufOrigem: ufOrigemEfetivaRealizado,
          inicio: inicioRealizado,
          fim: fimRealizado,
          limite: limiteRealizado,
          incluirCpsLog: incluirCpsLogRealizado,
          incluirCpComercial: incluirCpComercialRealizado,
          rowsBrutos: rowsBrutos.length,
          rowsComIbgeBase: rowsComIbgeBase.length,
          rowsComIbgeBaseAntesCps: rowsComIbgeBaseAntesCps.length,
          tracking: {
            vinculados: trackingEnriquecido.vinculados,
            semTracking: trackingEnriquecido.semTracking,
            cubagemOutliers: trackingEnriquecido.cubagemOutliers,
            erroTracking: trackingEnriquecido.erroTracking,
            volumesTracking: trackingEnriquecido.volumesTracking,
            cubagemTracking: trackingEnriquecido.cubagemTracking,
            total: mapasTracking.total,
          },
        },
        resumoBusca: {
          ctesBrutos: rowsBrutos.length,
          ctesBase: linhasEnriquecidasFiltradas.length,
          ctesComTracking: totalComTracking,
          ctesSemTracking: linhasEnriquecidasFiltradas.length - totalComTracking,
        },
      });

      finalizarProcessamentoUi(
        'CT-es carregados',
        `${linhasEnriquecidasFiltradas.length.toLocaleString('pt-BR')} CT-es prontos. Clique em "2) Simular" para calcular com a mesma métrica das negociações.`,
        100,
      );
    } catch (error) {
      setBaseRealizadoCarregada(null);
      if (controladorBusca.signal.aborted) {
        setErroSimulacao('Processamento cancelado pelo usuário. Nenhum resultado parcial foi salvo.');
        limparProcessamentoUi();
      } else {
        setErroSimulacao(error.message || 'Erro ao buscar CT-es do realizado.');
        finalizarProcessamentoUi('Erro ao buscar CT-es', 'Não foi possível carregar a base.', 100);
      }
    } finally {
      if (buscaRealizadoAbortRef.current === controladorBusca) {
        buscaRealizadoAbortRef.current = null;
        setBuscandoCtesRealizado(false);
      }
    }
  };

  // ETAPA 2 — Simular: roda a simulação SOMENTE sobre os CT-es visíveis na tela
  // (base carregada + modo Tracking + filtros BI), sem rebuscar o banco.
  const onSimularRealizadoBase = async () => {
    if (simulacaoRealizadoEmCursoRef.current) return;
    const carregada = baseRealizadoCarregada;
    if (!carregada?.contexto) {
      setErroSimulacao('Clique em "Buscar CT-es" antes de simular.');
      return;
    }

    const ctx = carregada.contexto;
    const rowsBase = rowsRealizadoVisiveis;
    if (!rowsBase.length) {
      setErroSimulacao('Nenhum CT-e visível após os filtros aplicados. Ajuste os filtros antes de simular.');
      return;
    }

    setErroSimulacao('');
    setFiltroDetalhe('');
    setPaginaDetalhe(0);
    setLinhasExpandidas(new Set());
    parcelasSimulacaoRef.current = null;
    setParcelasSimulacaoInfo(null);
    simulacaoRealizadoEmCursoRef.current = true;
    setCarregandoSimulacao(true);
    let tarefaFila = null;
    let erroExecucaoFila = null;
    let heartbeatFila = null;
    let medicaoTelemetria = null;
    iniciarProcessamentoUi('Simulação do realizado', `Simulando ${rowsBase.length.toLocaleString('pt-BR')} CT-es filtrados...`, 20);

    // Permite que o botão e o painel de progresso apareçam antes do cálculo pesado.
    try {
      tarefaFila = await criarProcessamentoPesado({
        tipo: 'SIMULACAO_SUPRIMENTOS',
        titulo: `Simulação / ${transportadoraRealizado || 'realizado'}`,
        totalItens: rowsBase.length,
        metadados: { canal: canalRealizado, transportadora: transportadoraRealizado || null },
      });
      if (tarefaFila) {
        await aguardarVezProcessamento(tarefaFila.id, (fila) => {
          atualizarProcessamentoUi(mensagemAguardandoFila(fila), 10);
        });
        heartbeatFila = window.setInterval(() => {
          atualizarProcessamentoPesado(tarefaFila.id, { etapa: 'simulando', total: rowsBase.length });
        }, 15000);
      }
      medicaoTelemetria = iniciarProcessoTelemetria('SIMULACAO_REALIZADO', `Simulação / ${transportadoraRealizado || 'realizado'}`, {
        itens: rowsBase.length,
        metadados: { canal: canalRealizado, transportadora: transportadoraRealizado || null },
      });
      await cederThread();
      const ehReajusteSelecionado = ctx.ehReajusteSelecionado;
      const transportadoraBaseReajuste = ctx.transportadoraBaseReajuste;
      const nomeTabelaSelecionada = ctx.nomeTabelaSelecionada;
      const baseSelecionada = ctx.baseSelecionada || [];
      const origensFiltroEfetivo = ctx.origensFiltroEfetivo || [];
      const ufsDestinoEfetivasRealizado = ctx.ufsDestinoEfetivasRealizado || [];
      const negociacaoRealizadoAtual = ctx.negociacaoRealizadoAtual;

      // A transportadora base identifica a negociação. O reajuste disputa todos
      // os CT-es realizados no recorte para mostrar de quem capturaria volume.
      const rowsComIbgeEscopoNegociacao = rowsBase;

      atualizarProcessamentoUi('Aplicando malha da transportadora/tabela...', 40);

      const origensMalha = expandirOrigensOperacionaisSimulador(new Set(
        baseSelecionada
          .flatMap((t) => (t.origens || []).map((o) => normalizarChaveSimulador(o.cidade)))
          .filter(Boolean)
      ));

      const origemMalhaNaoReconhecida = new Set();
      const aplicarFiltroOrigemMalha = ctx.modo === 'malha' && !ctx.origem && origensMalha.size;
      const rowsFiltrados = aplicarFiltroOrigemMalha
        ? rowsComIbgeEscopoNegociacao.filter((row) => {
            const origemNorm = normalizarChaveSimulador(row.cidadeOrigem);
            const ok = origensMalha.has(origemNorm);
            if (!ok && row.cidadeOrigem) origemMalhaNaoReconhecida.add(row.cidadeOrigem);
            return ok;
          })
        : rowsComIbgeEscopoNegociacao;

      const routeKeysRealizado = criarRouteKeysRealizado(rowsFiltrados, ctx.canal);
      const deveCompararConcorrentes = Boolean(compararConcorrentesRealizado) || modoTabelaVsTabela;
      // Na aba de análise de tabela o usuário pode ligar o frete realizado (compara também com o pago).
      const tabelaVsTabelaAtivo = modoTabelaVsTabela && !considerarRealizadoNaAnalise;
      // Reexecuções (ex.: tirar/voltar transportadora da disputa) reaproveitam as tabelas já carregadas.
      const chaveCacheBase = [ctx.canal, ctx.origem, ctx.inicio, ctx.fim, nomeTabelaSelecionada, rowsFiltrados.length, incluirNegociacoesRealizado].join('|');
      const cacheBase = modoTabelaVsTabela && cacheBaseTabelaRef.current?.chave === chaveCacheBase ? cacheBaseTabelaRef.current : null;
      const basesParaMesclar = [baseSelecionada].filter((base) => Array.isArray(base) ? base.length : Boolean(base));

      if (deveCompararConcorrentes && incluirNegociacoesRealizado && transportadorasNegociacaoRealizado.length) {
        basesParaMesclar.push(transportadorasNegociacaoRealizado);
      }
      let baseRotas = cacheBase ? cacheBase.baseRotas : [];

      if (!cacheBase && deveCompararConcorrentes && routeKeysRealizado.length) {
        atualizarProcessamentoUi(`Buscando concorrentes por ${routeKeysRealizado.length.toLocaleString('pt-BR')} rota(s) reais...`, 58);
        baseRotas = await buscarBaseSimulacaoPorRotasDb({
          routeKeys: routeKeysRealizado.slice(0, 5000),
          canal: ctx.canal,
        });
        if (Array.isArray(baseRotas) && baseRotas.length) basesParaMesclar.push(baseRotas);
      }

      const origensParaBuscar = valoresUnicosValidos([
        ctx.origem,
        ...rowsFiltrados.map((row) => row.cidadeOrigem),
        ...baseSelecionada.flatMap((t) => (t.origens || []).map((o) => o.cidade)),
      ]).slice(0, 20);

      // Recorta a concorrência pelos destinos que realmente aparecem nos CT-es.
      // Carregar a malha inteira da origem custava 169s só em Itupeva/ATACADO
      // (42.587 rotas de 19 transportadoras) para usar uma fração disso — e o
      // laço repete isso para até 20 origens.
      const ibgesDestinoRealizado = [...new Set(
        rowsFiltrados
          .map((row) => String(row.ibgeDestino || '').replace(/\D/g, '').slice(0, 7))
          .filter((ibge) => ibge.length >= 6)
      )];

      let basesOrigemCarregadas = cacheBase ? cacheBase.basesOrigemCarregadas : 0;
      if (cacheBase) {
        atualizarProcessamentoUi('Reaproveitando tabelas já carregadas...', 72);
      } else if (deveCompararConcorrentes) {
        for (let idx = 0; idx < origensParaBuscar.length; idx += 1) {
          const origemBusca = origensParaBuscar[idx];
          atualizarProcessamentoUi(`Buscando tabelas concorrentes da origem ${origemBusca}...`, Math.min(72, 60 + idx));
          // Sem IBGE nos CT-es não dá para recortar por destino; aí cai no
          // recorte antigo por UF, que é lento mas não perde rota.
          const baseOrigem = ibgesDestinoRealizado.length
            ? await carregarBaseOnline({
              canal: ctx.canal,
              origem: origemBusca,
              destinoCodigos: ibgesDestinoRealizado,
            })
            : await carregarBaseOnlinePorUfDestino({
              canal: ctx.canal,
              origem: origemBusca,
              ufDestino: ufsDestinoEfetivasRealizado,
            });
          if (Array.isArray(baseOrigem) && baseOrigem.length) {
            basesOrigemCarregadas += baseOrigem.length;
            basesParaMesclar.push(baseOrigem);
          }
        }
      } else {
        atualizarProcessamentoUi('Simulando somente a negociação selecionada contra o realizado...', 72);
      }

      let baseParaSimulacao = cacheBase ? cacheBase.base : mesclarBasesTransportadorasSimulador(basesParaMesclar);
      if (modoTabelaVsTabela && !cacheBase) {
        cacheBaseTabelaRef.current = { chave: chaveCacheBase, base: baseParaSimulacao, baseRotas, basesOrigemCarregadas };
      }
      // Transportadoras tiradas da disputa (aba de análise de tabela): somem da base e o ranking sobe.
      if (modoTabelaVsTabela && transportadorasForaDisputa.length) {
        const foraNorm = new Set(transportadorasForaDisputa.map((nome) => normalizarTransportadoraSimulador(nome)));
        const selecionadaNorm = normalizarTransportadoraSimulador(nomeTabelaSelecionada || "");
        baseParaSimulacao = baseParaSimulacao.filter((t) => {
          const nomeNorm = normalizarTransportadoraSimulador(t.nome || t.transportadora || "");
          return nomeNorm === selecionadaNorm || !foraNorm.has(nomeNorm);
        });
      }

      if (!baseParaSimulacao.length) {
        setErroSimulacao('Não encontrei nenhuma tabela compatível para simular. Confira se as tabelas estão no Supabase e se a origem/canal existem no cadastro.');
        const resultadoSemTabela = await simularRealizadoComTabela({
          rows: rowsFiltrados,
          baseOnline: [],
          transportadoraSelecionada: nomeTabelaSelecionada,
          filtros: {
            canal: ctx.canal,
            origem: ctx.origem,
            destino: ctx.destino,
            ufOrigem: ctx.ufOrigem,
            ufDestino: ufsDestinoEfetivasRealizado,
            inicio: ctx.inicio,
            fim: ctx.fim,
            modo: ctx.modo,
            tipoNegociacao: ehReajusteSelecionado ? 'REAJUSTE_TABELA_EXISTENTE' : tipoNegociacaoSimulador(negociacaoRealizadoAtual),
            compararConcorrentes: deveCompararConcorrentes,
            compararComProprioRealizado: ehReajusteSelecionado,
            transportadoraBaseRealizado: transportadoraBaseReajuste,
            compararTabelaAtualReajuste,
            usarTabelaAtualComoBaseRealizado,
          },
          cidadePorIbge: cidadePorIbgeCompleto,
          gradePorCanal: grade,
          municipioPorCidade,
        });
        setResultadoRealizado({
          ...resultadoSemTabela,
          compararConcorrentes: deveCompararConcorrentes,
          negociacaoId: negociacaoRealizadoAtual?.id || '',
          negociacaoNome: negociacaoRealizadoAtual?.transportadora || '',
          negociacaoLabel: negociacaoRealizadoAtual ? labelTabelaNegociacaoSimulador(negociacaoRealizadoAtual) : '',
          negociacao: negociacaoRealizadoAtual
            ? {
                id: negociacaoRealizadoAtual.id,
                transportadora: negociacaoRealizadoAtual.transportadora,
                canal: negociacaoRealizadoAtual.canal,
                tipo_negociacao: negociacaoRealizadoAtual.tipo_negociacao,
              }
            : null,
        });
        finalizarProcessamentoUi('Sem tabelas para simular', 'A base foi carregada, mas não há tabela concorrente disponível.', 100);
        return;
      }

      const lookupOnline = buildLookupTables(baseParaSimulacao);
      const mapaCidades = new Map(cidadePorIbgeCompleto);
      (lookupOnline.cidadePorIbge || new Map()).forEach((cidade, ibge) => mapaCidades.set(ibge, cidade));

      // Modo "comparar por tabela": busca separadamente a tabela ATUAL/vigente
      // (oficial, cadastrada — não a nova negociada) pra calcular o valor que
      // ela cobraria nos mesmos CT-es reais. Precisa ser buscada à parte porque
      // a base montada acima (baseParaSimulacao) só tem a tabela NOVA da
      // negociação — a oficial nunca entra nela nesse fluxo.
      let baseTabelaAtualReajuste = [];
      if (ehReajusteSelecionado && compararTabelaAtualReajuste) {
        const nomeTabelaAtualBusca = (tabelaAtualReajusteOverride || transportadoraBaseReajuste || '').trim();
        if (nomeTabelaAtualBusca) {
          atualizarProcessamentoUi(`Buscando tabela atual de ${nomeTabelaAtualBusca}...`, 78);
          try {
            const baseOficialAtual = await carregarBaseOnlinePorUfDestino({
              nomeTransportadora: nomeTabelaAtualBusca,
              canal: ctx.canal,
              origem: origemAtualReajusteOverride || ctx.origem || '',
              ufDestino: ufsDestinoEfetivasRealizado,
              somenteTransportadora: true,
            });
            baseTabelaAtualReajuste = filtrarBasePorTransportadoraSimulador(baseOficialAtual, nomeTabelaAtualBusca);
            // Se a origem foi escolhida explicitamente, restringe AQUI, pra base
            // inteira já sair só com aquela cidade — mais previsível do que
            // depender do texto de origem de cada CT-e bater exatamente.
            const origemEscolhidaNorm = normalizarChaveSimulador(origemAtualReajusteOverride || '');
            if (origemEscolhidaNorm) {
              baseTabelaAtualReajuste = baseTabelaAtualReajuste.map((transp) => ({
                ...transp,
                origens: (transp.origens || []).filter((o) => normalizarChaveSimulador(o.cidade) === origemEscolhidaNorm),
              }));
            }
            if (!baseTabelaAtualReajuste.length || !baseTabelaAtualReajuste.some((t) => (t.origens || []).length)) {
              setErroSimulacao(`Tabela atual "${nomeTabelaAtualBusca}" não encontrada no cadastro — a comparação por tabela não vai aparecer nos detalhes. Confira o nome no campo "Tabela atual/vigente" nas opções avançadas.`);
            }
          } catch (error) {
            setErroSimulacao(`Não encontrei a tabela atual "${nomeTabelaAtualBusca}" para comparar o reajuste: ${error.message}`);
          }
        } else {
          setErroSimulacao('Marque "Comparar com a tabela atual calculada" mas preencha o nome da transportadora no campo "Tabela atual/vigente" — não consegui identificar automaticamente qual tabela usar.');
        }
      }

      const rowsSimulacao = tabelaVsTabelaAtivo
        ? rowsFiltrados.map((row) => ({ ...row, valorCte: 0 }))
        : rowsFiltrados;
      const paramsSimulacao = {
        rows: rowsSimulacao,
        baseOnline: baseParaSimulacao,
        baseOnlineAtual: baseTabelaAtualReajuste,
        transportadoraSelecionada: nomeTabelaSelecionada,
        filtros: {
          canal: ctx.canal,
          origem: ctx.origem,
          destino: ctx.destino,
          ufOrigem: ctx.ufOrigem,
          ufDestino: ufsDestinoEfetivasRealizado,
          ufDestinoSelecionado: ctx.ufsDestinoFiltroRealizado,
          ufDestinoPadraoTabela: ctx.ufsDestinoFiltroRealizado.length ? [] : ufsDestinoEfetivasRealizado,
          origensPadraoTabela: ctx.origem ? [] : origensFiltroEfetivo,
          inicio: ctx.inicio,
          fim: ctx.fim,
          modo: ctx.modo,
          tipoNegociacao: ehReajusteSelecionado ? 'REAJUSTE_TABELA_EXISTENTE' : tipoNegociacaoSimulador(negociacaoRealizadoAtual),
          compararConcorrentes: deveCompararConcorrentes,
          compararComProprioRealizado: ehReajusteSelecionado,
          transportadoraBaseRealizado: transportadoraBaseReajuste,
          compararTabelaAtualReajuste,
          usarTabelaAtualComoBaseRealizado,
          origemTabelaAtualReajuste: origemAtualReajusteOverride,
          ignorarCubagem: usarPesoCteRealizado,
          percentualContingenciaPeso: percentualContingenciaPesoRealizado,
          diagnosticoAusenciaAtivo,
          tabelaVsTabela: tabelaVsTabelaAtivo,
        },
        cidadePorIbge: mapaCidades,
        gradePorCanal: grade,
        municipioPorCidade,
        onProgress: (progresso) => {
          verificarTarefaPesadaAtiva(tarefaFila?.id);
          const processados = Number(progresso?.processados || 0);
          const total = Number(progresso?.total || rowsFiltrados.length);
          atualizarProcessamentoUi(`Simulando lote ${Math.max(1, Math.ceil(processados / 200))}/${Math.max(1, Math.ceil(total / 200))} · ${processados.toLocaleString('pt-BR')}/${total.toLocaleString('pt-BR')} CT-es`, Math.min(96, 88 + Math.floor((processados / Math.max(total, 1)) * 8)));
          if (tarefaFila) atualizarProcessamentoPesado(tarefaFila.id, { etapa: 'simulando', carregados: processados, total });
        },
      };

      // Aplica o resultado final na tela (mesmo bloco para passada única e parcelas).
      const aplicarResultadoSimulacaoRealizado = (resultado) => {
        const resultadoComTipo = ehReajusteSelecionado
          ? enriquecerResultadoReajusteNegociacao(
              resultado,
              negociacaoRealizadoAtual,
              transportadoraBaseReajuste,
              deveCompararConcorrentes,
              compararTabelaAtualReajuste,
            )
          : resultado;

        setResultadoRealizado({
        ...resultadoComTipo,
        gradeFrete: grade,
        compararConcorrentes: deveCompararConcorrentes,
        negociacaoId: negociacaoRealizadoAtual?.id || '',
        negociacaoNome: negociacaoRealizadoAtual?.transportadora || '',
        negociacaoLabel: negociacaoRealizadoAtual ? labelTabelaNegociacaoSimulador(negociacaoRealizadoAtual) : '',
        negociacao: negociacaoRealizadoAtual
          ? {
              id: negociacaoRealizadoAtual.id,
              transportadora: negociacaoRealizadoAtual.transportadora,
              canal: negociacaoRealizadoAtual.canal,
              tipo_negociacao: negociacaoRealizadoAtual.tipo_negociacao,
            }
          : null,
        filtros: {
          transportadora: ctx.transportadora,
          transportadoraTabelaUsada: nomeTabelaSelecionada,
          tipoNegociacao: ehReajusteSelecionado ? 'REAJUSTE_TABELA_EXISTENTE' : tipoNegociacaoSimulador(negociacaoRealizadoAtual),
          transportadoraBaseRealizado: transportadoraBaseReajuste,
          compararConcorrentes: deveCompararConcorrentes,
          compararComProprioRealizado: ehReajusteSelecionado,
          compararTabelaAtualReajuste,
          usarTabelaAtualComoBaseRealizado,
          tabelaVsTabela: tabelaVsTabelaAtivo,
          canal: ctx.canal,
          modo: ctx.modo,
          origem: ctx.origem,
          destino: ctx.destino,
          ufOrigem: ctx.ufOrigem,
          ufDestino: ufsDestinoEfetivasRealizado,
          ufDestinoSelecionado: ctx.ufsDestinoFiltroRealizado,
          ufDestinoPadraoTabela: ctx.ufsDestinoFiltroRealizado.length ? [] : ufsDestinoEfetivasRealizado,
          origensPadraoTabela: ctx.origem ? [] : origensFiltroEfetivo,
          inicio: ctx.inicio,
          fim: ctx.fim,
          limite: ctx.limite,
          ctesBrutos: ctx.rowsBrutos,
          ctesAposFiltroPadrao: ctx.rowsComIbgeBase,
          ctesRemovidosFiltroPadrao: Math.max(0, ctx.rowsBrutos - ctx.rowsComIbgeBase),
          ctesRemovidosCpsAposVinculo: Math.max(0, ctx.rowsComIbgeBaseAntesCps - ctx.rowsComIbgeBase),
          incluirCpsLog: ctx.incluirCpsLog,
          incluirCpComercial: ctx.incluirCpComercial,
          baseRealizadoTracking,
          // Filtros BI aplicados nesta simulação (somente base visível):
          filtrosBiAplicados: {
            modoTransportadoras: biTransportadorasRealizado.length ? 'selecionadas' : (biTransportadorasExcluidasRealizado.length ? 'todas_exceto' : 'todas'),
            transportadoras: biTransportadorasRealizado,
            transportadorasExcluidas: biTransportadorasExcluidasRealizado,
            origem: biOrigemRealizado,
            destino: biDestinoRealizado,
            ufOrigem: biUfOrigemRealizado,
            ufDestino: biUfDestinoRealizado,
            canal: biCanalRealizado,
            pesoMin: biPesoMinRealizado,
            pesoMax: biPesoMaxRealizado,
          },
          ctesBaseCarregada: carregada.linhas.length,
          ctesComTracking: ctx.tracking.vinculados,
          ctesSemTracking: ctx.tracking.semTracking,
          ctesBaseSimulada: rowsComIbgeEscopoNegociacao.length,
          ctesBaseAntesEscopoNegociacao: rowsBase.length,
          ctesForaTransportadoraBase: Math.max(0, rowsBase.length - rowsComIbgeEscopoNegociacao.length),
          ctesNaMalha: rowsFiltrados.length,
          ctesVisiveis: rowsBase.length,
          origemMalhaNaoReconhecida: [...origemMalhaNaoReconhecida].slice(0, 20),
          trackingVinculados: ctx.tracking.vinculados,
          trackingSemVinculo: ctx.tracking.semTracking,
          trackingCubagemOutliers: ctx.tracking.cubagemOutliers,
          trackingTotalEncontrado: ctx.tracking.total,
          trackingErro: ctx.tracking.erroTracking,
          volumesTracking: ctx.tracking.volumesTracking,
          cubagemTracking: ctx.tracking.cubagemTracking,
          rotasReaisComIbge: routeKeysRealizado.length,
          tabelasCarregadas: baseParaSimulacao.length,
          tabelasBaseSelecionada: baseSelecionada.length,
          tabelasBaseRotas: Array.isArray(baseRotas) ? baseRotas.length : 0,
          tabelasBaseOrigem: basesOrigemCarregadas,
          origensBuscadas: origensParaBuscar.join(', '),
          fonteTabela: 'selecionada_rotas_origens',
        },
      });
      };

      if (dividirSimulacaoRealizado) {
        // ── Modo parcelas: processa em janelas de 5 dias com checkpoint local ──
        const janelas = montarJanelasParcelasRealizado(rowsFiltrados, ctx.inicio, ctx.fim);
        if (janelas.length) janelas[0].primeira = true;
        if (!janelas.length) {
          setErroSimulacao('Não foi possível montar as parcelas: informe o período (emissão início/fim) ou verifique as datas dos CT-es.');
          finalizarProcessamentoUi('Parcelas indisponíveis', 'Período das parcelas não identificado.', 100);
          return;
        }

        const chaveContexto = [
          negociacaoRealizadoAtual?.id || '', nomeTabelaSelecionada, ctx.canal,
          ctx.inicio, ctx.fim, ctx.modo, rowsFiltrados.length, janelas.length,
        ].join('|');

        let estadoParcelas = null;
        let janelaInicial = 0;
        const checkpoint = carregarCheckpointParcelasSimulacao(chaveContexto);
        if (checkpoint && checkpoint.totalJanelas === janelas.length && Number(checkpoint.janelasConcluidas) > 0) {
          try {
            estadoParcelas = desserializarEstadoSimulacaoRealizado(checkpoint.estadoJson);
            janelaInicial = Math.min(Number(checkpoint.janelasConcluidas), janelas.length);
            atualizarProcessamentoUi(`Retomando parcelas salvas: ${janelaInicial}/${janelas.length} já concluídas...`, 88);
          } catch (e) {
            estadoParcelas = null;
            janelaInicial = 0;
          }
        }
        if (!estadoParcelas) {
          estadoParcelas = criarEstadoSimulacaoRealizado({ rows: rowsFiltrados, filtros: paramsSimulacao.filtros });
        }

        let analiseParceladaId = '';
        const filtrosAnaliseParcelada = {
          competencia: competenciaAnaliseMensalRealizado,
          transportadora: ctx.transportadora || nomeTabelaSelecionada,
          canal: ctx.canal,
          origem: ctx.origem,
          inicio: ctx.inicio,
          fim: ctx.fim,
        };
        const indicePorDestinoParcelas = buildDestinoIndex(baseParaSimulacao, mapaCidades);
        for (let j = janelaInicial; j < janelas.length; j += 1) {
          const janela = janelas[j];
          const rowsJanela = filtrarRowsPorJanelaRealizado(rowsFiltrados, janela);
          atualizarProcessamentoUi(
            `Parcela ${j + 1}/${janelas.length} (${janela.inicio} a ${janela.fim}) — ${rowsJanela.length.toLocaleString('pt-BR')} CT-es...`,
            Math.min(97, 88 + Math.floor(((j + 1) / janelas.length) * 9)),
          );
          await sleep(0);
          await processarLinhasSimulacaoRealizado(estadoParcelas, {
            ...paramsSimulacao,
            rows: rowsJanela,
            indicePorDestino: indicePorDestinoParcelas,
            onProgress: ({ processados, total }) => {
              const totalJanela = Math.max(Number(total || rowsJanela.length), 1);
              atualizarProcessamentoUi(
                `Parcela ${j + 1}/${janelas.length}: ${Number(processados || 0).toLocaleString('pt-BR')}/${totalJanela.toLocaleString('pt-BR')} CT-es...`,
                Math.min(97, 88 + Math.floor(((j + (Number(processados || 0) / totalJanela)) / janelas.length) * 9)),
              );
            },
          });
          const resultadoParcial = finalizarSimulacaoRealizado(estadoParcelas, paramsSimulacao);
          const salvaParcial = await salvarParcialSimulacaoRealizadoMensal({
            id: analiseParceladaId,
            resultado: {
              ...resultadoParcial,
              filtros: {
                ...(resultadoParcial.filtros || {}),
                ...filtrosAnaliseParcelada,
                parcial: j + 1 < janelas.length,
              },
            },
            filtros: filtrosAnaliseParcelada,
            nome: `${competenciaAnaliseMensalRealizado || 'periodo'} - ${ctx.transportadora || nomeTabelaSelecionada} - parcelada`,
            totalParcelas: janelas.length,
            parcelasConcluidas: j + 1,
            concluida: j + 1 >= janelas.length,
          });
          analiseParceladaId = salvaParcial.id;
          setAnaliseMensalRealizadoId(salvaParcial.id);
          setFeedbackAnaliseMensalRealizado(`Analise mensal salva: parcela ${j + 1}/${janelas.length} (${salvaParcial.status}).`);
          try {
            // Serializar pode falhar (cota do localStorage) em bases muito grandes.
            // Isso não deve derrubar a simulação — só perde a retomada pós-crash.
            salvarCheckpointParcelasSimulacao({
              chaveContexto,
              totalJanelas: janelas.length,
              janelasConcluidas: j + 1,
              estadoJson: serializarEstadoSimulacaoRealizado(estadoParcelas),
              atualizadoEm: new Date().toISOString(),
            });
          } catch (e) {
            limparCheckpointParcelasSimulacao();
          }
          setParcelasSimulacaoInfo({ concluidas: j + 1, total: janelas.length, prontas: false });
        }

        // Todas as parcelas processadas nesta mesma sessão: aplica o resultado
        // direto, sem exigir um clique extra em "Unificar análise" (que existe
        // só para retomar depois de fechar/recarregar a aba no meio do processo).
        atualizarProcessamentoUi('Parcelas concluídas. Consolidando dossiê final...', 98);
        await sleep(0);
        const resultadoParcelas = finalizarSimulacaoRealizado(estadoParcelas, paramsSimulacao);
        aplicarResultadoSimulacaoRealizado(resultadoParcelas);
        limparCheckpointParcelasSimulacao();
        parcelasSimulacaoRef.current = null;
        setParcelasSimulacaoInfo(null);
        finalizarProcessamentoUi(
          'Simulação do realizado concluída',
          `Dossiê gerado a partir de ${janelas.length} parcela(s).`,
          100,
        );
        return;
      }

      atualizarProcessamentoUi(deveCompararConcorrentes ? 'Simulando CT-e a CT-e contra a tabela selecionada e concorrentes...' : 'Simulando CT-e a CT-e contra a tabela selecionada e o realizado...', 88);
      const resultado = await simularRealizadoComTabela(paramsSimulacao);

      // Funil da simulação: diz em qual passo os CT-es se perderam. Sem isto,
      // uma simulação que devolve zero é indistinguível de uma que quebrou.
      console.info('[simulador/realizado] funil da simulação', {
        tabela: nomeTabelaSelecionada,
        origem: ctx.origem,
        canal: ctx.canal,
        malha: {
          tabelas: baseParaSimulacao.length,
          origens: baseParaSimulacao.reduce((n, t) => n + (t.origens || []).length, 0),
          rotas: baseParaSimulacao.reduce((n, t) => n + (t.origens || []).reduce((m, o) => m + (o.rotas || []).length, 0), 0),
          cotacoes: baseParaSimulacao.reduce((n, t) => n + (t.origens || []).reduce((m, o) => m + (o.cotacoes || []).length, 0), 0),
        },
        ctesEnviados: rowsFiltrados.length,
        ctesAnalisados: resultado.ctesAnalisados,
        ctesComCalculo: resultado.ctesSimulados,
        ctesComTabelaSelecionada: resultado.ctesComTabelaSelecionada,
        semIbgeDestino: resultado.diagnostico?.linhasSemIbgeDestino,
        comIbgeMasSemCalculo: resultado.diagnostico?.linhasSemResultado,
        destinosSemCobertura: resultado.diagnostico?.destinosSemResultado,
        vencedorDeOutraTransportadora: resultado.diagnostico?.vencedorDivergente,
      });

      aplicarResultadoSimulacaoRealizado(resultado);

      finalizarProcessamentoUi('Simulação do realizado concluída', 'Dossiê gerado com projeção, saving e rotas prioritárias.', 100);
    } catch (error) {
      erroExecucaoFila = error;
      console.error('[simulador/realizado] a simulação quebrou', error);
      setErroSimulacao(error.message || String(error) || 'Erro ao simular realizado.');
      finalizarProcessamentoUi('Erro na simulação do realizado', 'Não foi possível gerar o dossiê.', 100);
    } finally {
      if (heartbeatFila) window.clearInterval(heartbeatFila);
      void medicaoTelemetria?.finalizar(erroExecucaoFila ? 'ERRO' : 'CONCLUIDO', erroExecucaoFila?.message || null);
      if (tarefaFila) {
        await finalizarProcessamentoPesado(tarefaFila.id, erroExecucaoFila ? 'ERRO' : 'CONCLUIDO', erroExecucaoFila?.message || null);
      }
      simulacaoRealizadoEmCursoRef.current = false;
      setCarregandoSimulacao(false);
    }
  };

  // Consolida as parcelas processadas (modo "dividir simulação") no dossiê final.
  const onUnificarAnaliseParcelas = async () => {
    const pacote = parcelasSimulacaoRef.current;
    if (!pacote?.estado || !pacote?.aplicar) {
      setErroSimulacao('Nenhuma parcela pronta nesta sessão. Rode "2) Simular" com "Dividir simulação" marcado — parcelas já salvas são retomadas automaticamente.');
      return;
    }
    setCarregandoSimulacao(true);
    iniciarProcessamentoUi('Unificar análise', 'Consolidando as parcelas no dossiê final...', 40);
    try {
      await sleep(0);
      const resultado = finalizarSimulacaoRealizado(pacote.estado, pacote.params);
      pacote.aplicar(resultado);
      limparCheckpointParcelasSimulacao();
      parcelasSimulacaoRef.current = null;
      setParcelasSimulacaoInfo(null);
      finalizarProcessamentoUi('Análise unificada', 'Dossiê gerado a partir das parcelas.', 100);
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao unificar as parcelas.');
      finalizarProcessamentoUi('Erro ao unificar', 'Não foi possível consolidar as parcelas.', 100);
    } finally {
      setCarregandoSimulacao(false);
    }
  };

  // Recarrega a negociação selecionada (e a malha oficial), sem precisar
  // fechar e reabrir o simulador. Mantém a base de CT-es já carregada e
  // atualiza o contexto usado pelo botão "Simular" para refletir a tabela revisada.
  const competenciaAnaliseMensalRealizado = useMemo(() => {
    const inicio = String(inicioRealizado || '').slice(0, 7);
    const fim = String(fimRealizado || '').slice(0, 7);
    return /^\d{4}-\d{2}$/.test(inicio) ? inicio : (/^\d{4}-\d{2}$/.test(fim) ? fim : '');
  }, [inicioRealizado, fimRealizado]);

  const analisesMensaisRealizadoVisiveis = useMemo(() => {
    const competenciaAtual = competenciaAnaliseMensalRealizado;
    const transportadoraAtual = transportadoraRealizado;
    const canalAtual = canalRealizado;

    return (analisesMensaisRealizado || []).filter((item) => {
      if (competenciaAtual && item.competencia && item.competencia !== competenciaAtual) return false;
      if (canalAtual && item.canal && String(item.canal).toUpperCase() !== String(canalAtual).toUpperCase()) return false;
      if (transportadoraAtual) {
        const transportadoraItem = item.transportadora || item.nome || '';
        const itemNorm = normalizarTransportadoraSimulador(transportadoraItem);
        const atualNorm = normalizarTransportadoraSimulador(transportadoraAtual);
        if (itemNorm && atualNorm && itemNorm !== atualNorm && !transportadoraCompativelSimulador(transportadoraItem, transportadoraAtual)) {
          return false;
        }
      }
      return true;
    });
  }, [analisesMensaisRealizado, canalRealizado, competenciaAnaliseMensalRealizado, transportadoraRealizado]);

  useEffect(() => {
    if (!analiseMensalRealizadoId) return;
    if (!analisesMensaisRealizadoVisiveis.some((item) => item.id === analiseMensalRealizadoId)) {
      setAnaliseMensalRealizadoId('');
    }
  }, [analiseMensalRealizadoId, analisesMensaisRealizadoVisiveis]);

  const atualizarAnalisesMensaisRealizado = async () => {
    setCarregandoAnaliseMensalRealizado(true);
    setFeedbackAnaliseMensalRealizado('');
    try {
      const lista = await listarSimulacoesRealizadoMensal({
        competencia: competenciaAnaliseMensalRealizado,
        transportadora: transportadoraRealizado,
        canal: canalRealizado,
        limite: 50,
      });
      setAnalisesMensaisRealizado(lista);
      setAnaliseMensalRealizadoId((atual) => (lista.some((item) => item.id === atual) ? atual : (lista[0]?.id || '')));
      const escopo = transportadoraRealizado ? ` para ${transportadoraRealizado}` : '';
      setFeedbackAnaliseMensalRealizado(`${lista.length.toLocaleString('pt-BR')} analise(s) salva(s) encontrada(s)${escopo}.`);
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao listar analises salvas.');
    } finally {
      setCarregandoAnaliseMensalRealizado(false);
    }
  };

  const salvarAnaliseMensalRealizadoAtual = async () => {
    if (!resultadoRealizado?.ctesAnalisados) {
      setErroSimulacao('Gere uma simulacao antes de salvar a analise mensal.');
      return;
    }

    setSalvandoAnaliseMensalRealizado(true);
    setFeedbackAnaliseMensalRealizado('Salvando analise mensal...');
    try {
      const filtrosPersistencia = {
        competencia: competenciaAnaliseMensalRealizado,
        transportadora: resultadoRealizado.filtros?.transportadora || transportadoraRealizado,
        canal: resultadoRealizado.filtros?.canal || canalRealizado,
        origem: resultadoRealizado.filtros?.origem || origemRealizado,
        inicio: resultadoRealizado.filtros?.inicio || inicioRealizado,
        fim: resultadoRealizado.filtros?.fim || fimRealizado,
      };
      const salva = await salvarSimulacaoRealizadoMensal({
        resultado: resultadoRealizado,
        filtros: filtrosPersistencia,
      });
      setAnaliseMensalRealizadoId(salva.id);
      setFeedbackAnaliseMensalRealizado(`Analise salva: ${salva.nome || salva.id}.`);
      await atualizarAnalisesMensaisRealizado();
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao salvar analise mensal.');
      setFeedbackAnaliseMensalRealizado('');
    } finally {
      setSalvandoAnaliseMensalRealizado(false);
    }
  };

  const carregarAnaliseMensalRealizadoSelecionada = async () => {
    if (!analiseMensalRealizadoId) {
      setErroSimulacao('Selecione uma analise mensal salva.');
      return;
    }

    setCarregandoAnaliseMensalRealizado(true);
    setFeedbackAnaliseMensalRealizado('Carregando analise mensal salva...');
    try {
      const pacote = await carregarSimulacaoRealizadoMensal(analiseMensalRealizadoId);
      setResultadoRealizado({
        ...(pacote.resultado || {}),
        origemResultado: 'analise_mensal_salva',
        analiseMensalId: pacote.id,
        analiseMensalNome: pacote.nome,
        analiseMensalAtualizadaEm: pacote.updated_at,
      });
      setFiltroDetalhe('');
      setPaginaDetalhe(0);
      setLinhasExpandidas(new Set());
      setFeedbackAnaliseMensalRealizado(`Analise carregada: ${pacote.nome || pacote.id}.`);
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao carregar analise mensal.');
      setFeedbackAnaliseMensalRealizado('');
    } finally {
      setCarregandoAnaliseMensalRealizado(false);
    }
  };

  const excluirAnaliseMensalRealizadoSelecionada = async () => {
    if (!analiseMensalRealizadoId) {
      setErroSimulacao('Selecione uma analise mensal salva para excluir.');
      return;
    }

    const selecionada = analisesMensaisRealizadoVisiveis.find((item) => item.id === analiseMensalRealizadoId);
    const label = selecionada
      ? `${selecionada.periodo_inicio || 'sem inicio'} a ${selecionada.periodo_fim || 'sem fim'} - ${selecionada.transportadora || 'transportadora'}`
      : analiseMensalRealizadoId;
    const confirmou = window.confirm(`Excluir esta analise salva do Supabase?\n\n${label}`);
    if (!confirmou) return;

    setCarregandoAnaliseMensalRealizado(true);
    setFeedbackAnaliseMensalRealizado('Excluindo analise salva...');
    try {
      await excluirSimulacaoRealizadoMensal(analiseMensalRealizadoId);
      setAnaliseMensalRealizadoId('');
      setFeedbackAnaliseMensalRealizado('Analise salva excluida.');
      await atualizarAnalisesMensaisRealizado();
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao excluir analise mensal.');
      setFeedbackAnaliseMensalRealizado('');
    } finally {
      setCarregandoAnaliseMensalRealizado(false);
    }
  };

  const unificarAnalisesMensaisRealizado = async () => {
    if (!analiseMensalRealizadoId) {
      setErroSimulacao('Selecione uma das parcelas salvas para unificar.');
      return;
    }

    const referencia = analisesMensaisRealizadoVisiveis.find((item) => item.id === analiseMensalRealizadoId);
    if (!referencia) {
      setErroSimulacao('Atualize a lista e selecione uma analise salva para unificar.');
      return;
    }

    const mesmasParcelas = analisesMensaisRealizadoVisiveis.filter((item) => item.transportadora === referencia.transportadora
      && (item.canal || '') === (referencia.canal || '')
      && (item.origem || '') === (referencia.origem || '')
      && item.status === 'CONCLUIDA');

    if (mesmasParcelas.length < 2) {
      setErroSimulacao('Encontrei apenas uma analise concluida com a mesma transportadora/canal/origem. Salve as demais competencias ou parcelas antes de unificar.');
      return;
    }

    const competencias = [...new Set(mesmasParcelas.map((item) => item.competencia).filter(Boolean))].sort();
    const competenciaLabel = competencias.length > 1 ? `${competencias[0]} a ${competencias[competencias.length - 1]}` : (competencias[0] || referencia.competencia || 'sem competencia');
    const confirmou = window.confirm(`Unificar ${mesmasParcelas.length} analise(s) salvas de ${competenciaLabel} / ${referencia.transportadora}?\n\nDepois de criar a consolidada, posso apagar as parcelas usadas.`);
    if (!confirmou) return;

    setCarregandoAnaliseMensalRealizado(true);
    setFeedbackAnaliseMensalRealizado('Carregando parcelas salvas para unificar...');
    try {
      const completas = await carregarSimulacoesRealizadoMensalPorIds(mesmasParcelas.map((item) => item.id));
      const consolidado = consolidarResultadosRealizadoSalvos(completas);
      const inicio = completas.map((item) => item.periodo_inicio).filter(Boolean).sort()[0] || referencia.periodo_inicio;
      const fim = completas.map((item) => item.periodo_fim).filter(Boolean).sort().slice(-1)[0] || referencia.periodo_fim;
      const salva = await salvarSimulacaoRealizadoMensal({
        resultado: consolidado,
        filtros: {
          competencia: competenciaLabel,
          transportadora: referencia.transportadora,
          canal: referencia.canal,
          origem: referencia.origem,
          inicio,
          fim,
        },
        nome: `${inicio} a ${fim} - ${referencia.transportadora} - CONSOLIDADA`,
      });

      setResultadoRealizado({
        ...consolidado,
        origemResultado: 'analise_mensal_consolidada',
        analiseMensalId: salva.id,
        analiseMensalNome: salva.nome,
      });
      setAnaliseMensalRealizadoId(salva.id);
      setFeedbackAnaliseMensalRealizado(`Analise consolidada salva com ${consolidado.ctesAnalisados.toLocaleString('pt-BR')} CT-es.`);

      const apagar = window.confirm('Consolidada criada. Deseja apagar as parcelas usadas e deixar somente a consolidada?');
      if (apagar) {
        await excluirSimulacoesRealizadoMensal(mesmasParcelas.map((item) => item.id));
        setFeedbackAnaliseMensalRealizado('Analise consolidada salva e parcelas usadas excluidas.');
      }

      await atualizarAnalisesMensaisRealizado();
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao unificar analises salvas.');
      setFeedbackAnaliseMensalRealizado('');
    } finally {
      setCarregandoAnaliseMensalRealizado(false);
    }
  };

  const onAtualizarNegociacaoRealizado = async () => {
    if (!transportadoraRealizado) {
      setErroSimulacao('Selecione a transportadora/tabela antes de atualizar a negociação.');
      return;
    }
    setAtualizandoNegociacaoRealizado(true);
    iniciarProcessamentoUi('Atualizar negociação', 'Recarregando dados da negociação selecionada...', 30);
    try {
      // Recarrega a lista leve (capas) para refletir mudanças de rótulo/status.
      const capasAtualizadas = await carregarNegociacoesSimulador();

      // Re-busca de forma forçada os detalhes (itens/rotas/taxas) da negociação
      // selecionada, refletindo edições feitas na tela de Negociações.
      const capaSelecionada = (capasAtualizadas || []).find(
        (tabela) => labelTabelaNegociacaoSimulador(tabela) === transportadoraRealizado
      ) || null;

      let negociacaoAtualizada = null;
      if (capaSelecionada?.id) {
        negociacoesHidratadasRef.current.delete(capaSelecionada.id);
        negociacaoAtualizada = await carregarDetalhesNegociacaoParaSimulacao(capaSelecionada);
        negociacoesHidratadasRef.current.add(capaSelecionada.id);
        setNegociacoesSimulador((anteriores) => (anteriores || []).map((tabela) => (
          tabela.id === capaSelecionada.id ? { ...tabela, ...negociacaoAtualizada } : tabela
        )));
      }

      const negociacoesConvertidas = negociacaoAtualizada
        ? converterTabelasNegociacaoParaSimulador([negociacaoAtualizada], { canal: canalRealizado })
        : [];
      const baseNegociacaoAtualizada = negociacoesConvertidas.filter((item) => (
        normalizarTransportadoraSimulador(item.nome) === normalizarTransportadoraSimulador(transportadoraRealizado)
        || transportadoraCompativelSimulador(item.nome, transportadoraRealizado)
      ));

      if (baseRealizadoCarregada?.contexto && (negociacaoAtualizada || baseNegociacaoAtualizada.length)) {
        const negociacaoContextoAtualizada = negociacaoAtualizada || baseRealizadoCarregada.contexto.negociacaoRealizadoAtual;
        const ehReajusteAtualizado = isReajusteNegociacaoSimulador(negociacaoContextoAtualizada);
        const transportadoraBaseReajusteAtualizada = ehReajusteAtualizado
          ? transportadoraBaseNegociacaoSimulador(negociacaoContextoAtualizada)
          : '';
        const origensTabelaSelecionada = baseNegociacaoAtualizada.length
          ? extrairOrigensBaseSimulador(baseNegociacaoAtualizada, canalRealizado)
          : baseRealizadoCarregada.contexto.origensFiltroEfetivo || [];
        const ufsDestinoTabelaSelecionada = baseNegociacaoAtualizada.length
          ? extrairUfsDestinoBaseSimulador(baseNegociacaoAtualizada, canalRealizado, origemRealizado)
          : baseRealizadoCarregada.contexto.ufsDestinoEfetivasRealizado || [];
        const origensFiltroAtualizadas = origemRealizado ? [] : origensTabelaSelecionada;
        const ufsDestinoEfetivasAtualizadas = ufsDestinoFiltroRealizado.length
          ? [...ufsDestinoFiltroRealizado]
          : ufsDestinoTabelaSelecionada;

        setBaseRealizadoCarregada((prev) => {
          if (!prev?.contexto) return prev;
          return {
            ...prev,
            atualizadoNegociacaoEm: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
            contexto: {
              ...prev.contexto,
              negociacaoRealizadoAtual: negociacaoContextoAtualizada,
              ehReajusteSelecionado: ehReajusteAtualizado,
              transportadoraBaseReajuste: transportadoraBaseReajusteAtualizada,
              baseSelecionada: baseNegociacaoAtualizada.length ? baseNegociacaoAtualizada : prev.contexto.baseSelecionada,
              origensFiltroEfetivo: origensFiltroAtualizadas,
              ufsDestinoEfetivasRealizado: ufsDestinoEfetivasAtualizadas,
              ufsDestinoFiltroRealizado: [...ufsDestinoFiltroRealizado],
            },
          };
        });
      }

      setRecarregarMalhaOficialRealizado((n) => n + 1);
      finalizarProcessamentoUi('Negociação atualizada', 'Os dados da negociação foram recarregados e o contexto da simulação foi atualizado.', 100);
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao atualizar a negociação.');
      finalizarProcessamentoUi('Erro ao atualizar negociação', 'Não foi possível recarregar a negociação.', 100);
    } finally {
      setAtualizandoNegociacaoRealizado(false);
    }
  };

  const exportarSimuladorRealizado = () => {
    if (!resultadoRealizado?.rotas?.length) return;
    const linhas = [
      ['Resumo', 'Valor'],
      ['Transportadora simulada', resultadoRealizado.filtros?.transportadora || ''],
      ['CT-es analisados', resultadoRealizado.ctesAnalisados],
      ['CT-es simulados', resultadoRealizado.ctesSimulados],
      ['CT-es com tabela selecionada', resultadoRealizado.ctesComTabelaSelecionada],
      ['CT-es que ganharia', resultadoRealizado.ctesGanhariaSelecionada],
      ['CT-es perdidos', resultadoRealizado.ctesPerdidosSelecionada],
      ['Aderência %', resultadoRealizado.aderenciaSelecionada.toFixed(2)],
      ['Frete realizado', resultadoRealizado.freteRealizado.toFixed(2)],
      ['Faturamento tabela selecionada', resultadoRealizado.freteSelecionada.toFixed(2)],
      ['Faturamento mensal projetado', resultadoRealizado.faturamentoSelecionadaMes.toFixed(2)],
      ['Faturamento 12 meses projetado', resultadoRealizado.faturamentoSelecionadaAno.toFixed(2)],
      ['Saving ganhadora vs realizado', resultadoRealizado.savingSelecionadaVsReal.toFixed(2)],
      ['Saving tabela amplo', Number(resultadoRealizado.savingTabelaSelecionadaVsRealBruto || 0).toFixed(2)],
      ['Saving mercado', Number(resultadoRealizado.savingVencedorVsReal || 0).toFixed(2)],
      ['Saving 12 meses ganhadora', resultadoRealizado.savingSelecionadaVsRealAno.toFixed(2)],
      ['Tracking vinculados', Number(resultadoRealizado.linhasComTracking || 0).toFixed(0)],
      [],
      ['Rotas', 'Origem', 'Destino', 'Tipo', 'CT-es', 'Volumes', 'Peso', 'Valor NF', 'Frete realizado', 'Frete tabela selecionada', 'Frete vencedor', 'Saving selecionada', 'Diferença para vencedor', 'Redução média necessária %', 'Principal vencedor', 'Concorrentes médio'],
      ...resultadoRealizado.rotas.map((item) => [
        'Rota', item.origem, item.destino, item.tipo, item.ctes, item.volumes, item.peso.toFixed(2), item.valorNF.toFixed(2), item.freteRealizado.toFixed(2), item.freteSelecionada.toFixed(2), item.freteVencedor.toFixed(2), item.savingSelecionada.toFixed(2), item.diferencaParaVencedor.toFixed(2), item.reducaoMediaNecessaria.toFixed(2), item.principalVencedor, item.concorrentesMedio.toFixed(2),
      ]),
    ];

    const nomeBase = (resultadoRealizado.filtros?.transportadora || 'realizado').toLowerCase().replace(/[^a-z0-9]+/gi, '-');
    const { nomeArquivo, csv } = exportarLinhasCsv(`simulador-realizado-${nomeBase}.csv`, linhas);
    downloadCsv(nomeArquivo, csv);
  };

  // ── Relatório Fornecedor: Tabela Selecionada × Realizado (SEM concorrentes) ──
  const exportarRelatorioFornecedorVsRealizado = () => {
    if (!resultadoRealizado?.ctesAnalisados) return;
    const r = resultadoRealizado;
    const transp = r.filtros?.transportadora || 'Transportadora';
    const periodo = `${r.filtros?.inicio || ''} a ${r.filtros?.fim || ''}`;
    const comparaTabelaAtual = Boolean(r.filtros?.compararTabelaAtualReajuste);
    const valorAtualComparacao = (item) => (
      comparaTabelaAtual && item.tabelaAtualDetalhes
        ? Number(item.freteTabelaAtualPropria || 0)
        : Number(item.freteRealizado || 0)
    );
    const pctAtualComparacao = (item) => {
      const atual = valorAtualComparacao(item);
      return Number(item.valorNF || 0) > 0 ? (atual / Number(item.valorNF || 0)) * 100 : 0;
    };
    const detalhesCalculoExport = (detalhes) => {
      const frete = detalhes?.frete || {};
      const taxas = detalhes?.taxas || {};
      return {
        tipo: frete.tipoCalculo || '',
        rota: frete.rotaNome || '',
        faixa: frete.faixaPeso || '',
        pesoConsiderado: Number(frete.pesoConsiderado || 0),
        rsKg: Number(frete.rsKgAplicado || 0),
        percentual: Number(frete.percentualAplicado || 0),
        valorBase: Number(frete.valorBase || 0),
        subtotal: Number(frete.subtotal || 0),
        icms: Number(frete.icms || 0),
        adValorem: Number(taxas.adValorem || 0),
        gris: Number(taxas.gris || 0),
        pedagio: Number(taxas.pedagio || 0),
      };
    };

    // Métricas globais tabela nova vs base atual (valor pago ou tabela vigente calculada).
    const cteComTabela = (r.ctesDetalhes || []).filter((i) => i.freteSelecionada > 0);
    const totalRealizado = cteComTabela.reduce((acc, i) => acc + valorAtualComparacao(i), 0);
    const totalTabela = cteComTabela.reduce((acc, i) => acc + (i.freteSelecionada || 0), 0);
    const totalDiferenca = totalRealizado - totalTabela;
    const qtdMaisBarata = cteComTabela.filter((i) => (i.freteSelecionada || 0) < valorAtualComparacao(i)).length;
    const qtdMaisCara = cteComTabela.filter((i) => (i.freteSelecionada || 0) >= valorAtualComparacao(i)).length;

    // Rotas: agrupa por rota usando ctesDetalhes
    const rotaMap = new Map();
    cteComTabela.forEach((item) => {
      const chave = `${item.origem}/${item.ufOrigem} → ${item.destino}/${item.ufDestino}`;
      const d = rotaMap.get(chave) || { rota: chave, ctes: 0, realizado: 0, tabela: 0, maisBarata: 0, maisCara: 0, volumesTotais: 0, pesoTotal: 0 };
      const atual = valorAtualComparacao(item);
      d.ctes += 1;
      d.realizado += atual;
      d.tabela += item.freteSelecionada || 0;
      d.volumesTotais += item.volumes || 0;
      d.pesoTotal += item.peso || 0;
      if ((item.freteSelecionada || 0) < atual) d.maisBarata += 1; else d.maisCara += 1;
      rotaMap.set(chave, d);
    });
    const rotasFornecedor = [...rotaMap.values()]
      .map((d) => ({ ...d, diferenca: d.realizado - d.tabela, pctDiferenca: d.realizado > 0 ? ((d.realizado - d.tabela) / d.realizado) * 100 : 0 }))
      .sort((a, b) => b.tabela - a.tabela);

    const linhas = [
      ['ANÁLISE DE TABELA DE FRETE — COMPARATIVO COM REALIZADO'],
      ['Empresa:', 'Central Fretes'],
      ['Transportadora:', transp],
      ['Tabela usada:', r.filtros?.transportadoraTabelaUsada || transp],
      ['Base de comparação:', comparaTabelaAtual ? 'Tabela atual/vigente calculada quando encontrada; fallback para valor pago quando sem rota/cotação' : 'Valor pago/realizado'],
      ['Canal:', r.filtros?.canal || ''],
      ['Período:', periodo],
      ['Data do relatório:', new Date().toLocaleDateString('pt-BR')],
      [],
      ['VISÃO GERAL'],
      ['CT-es com tabela para comparação', cteComTabela.length],
      ['CT-es em que a tabela é mais competitiva que o praticado', qtdMaisBarata],
      ['CT-es em que a tabela é menos competitiva que o praticado', qtdMaisCara],
      ['Percentual de rotas competitivas (%)', cteComTabela.length ? ((qtdMaisBarata / cteComTabela.length) * 100).toFixed(2) : 0],
      ['CT-es com detalhe da tabela atual calculada', cteComTabela.filter((item) => item.tabelaAtualDetalhes).length],
      [],
      ['VALORES TOTAIS'],
      [comparaTabelaAtual ? 'Frete total base atual (tabela vigente/fallback)' : 'Frete total praticado no período (realizado)', totalRealizado.toFixed(2)],
      ['Frete total pela tabela simulada', totalTabela.toFixed(2)],
      ['Diferença total (positivo = tabela nova mais barata)', totalDiferenca.toFixed(2)],
      ['Diferença % sobre base atual', totalRealizado > 0 ? ((totalDiferenca / totalRealizado) * 100).toFixed(2) + '%' : ''],
      ['Faturamento mensal projetado (tabela)', r.meses ? (totalTabela / r.meses).toFixed(2) : totalTabela.toFixed(2)],
      ['Faturamento 12 meses projetado (tabela)', r.meses ? ((totalTabela / r.meses) * 12).toFixed(2) : ''],
      [],
      ['RESUMO POR ROTA'],
      ['Rota', 'CT-es', 'Volumes', 'Peso (kg)', 'Frete realizado', 'Frete tabela', 'Diferença', 'Diferença %', 'CT-es tabela mais competitiva', 'CT-es tabela menos competitiva'],
      ...rotasFornecedor.map((d) => [
        d.rota, d.ctes,
        Number(d.volumesTotais).toLocaleString('pt-BR'),
        d.pesoTotal.toFixed(2),
        d.realizado.toFixed(2),
        d.tabela.toFixed(2),
        d.diferenca.toFixed(2),
        d.pctDiferenca.toFixed(2) + '%',
        d.maisBarata,
        d.maisCara,
      ]),
      [],
      ['DETALHE CT-E A CT-E'],
      ['CT-e', 'Data', 'Origem', 'Destino', 'Transp. atual', 'Peso (kg)', 'Cubagem (m³)', 'Valor NF', 'Volumes', 'Frete pago', 'Frete tabela atual', 'Tabela atual encontrada', 'Rota atual', 'Faixa atual', 'Tipo atual', 'R$/kg atual', '% atual', 'Base atual', 'Subtotal atual', 'ICMS atual', 'Ad Valorem atual', 'GRIS atual', 'Pedágio atual', '% NF base atual', 'Frete tabela nova', '% NF tabela nova', 'Rota nova', 'Faixa nova', 'Tipo novo', 'R$/kg novo', '% novo', 'Base nova', 'Subtotal novo', 'ICMS novo', 'Ad Valorem novo', 'GRIS novo', 'Pedágio novo', 'Diferença atual - nova', 'Diferença %', 'Resultado'],
      ...cteComTabela.map((item) => {
        const atualValor = valorAtualComparacao(item);
        const atual = detalhesCalculoExport(item.tabelaAtualDetalhes);
        const nova = detalhesCalculoExport(item.selecionadaDetalhes || item.vencedorDetalhes);
        const diferenca = atualValor - (item.freteSelecionada || 0);
        const pctDif = atualValor > 0 ? (diferenca / atualValor) * 100 : 0;
        return [
          item.cte || '',
          item.data ? String(item.data).slice(0, 10) : '',
          `${item.origemUsada || item.origem}/${item.ufOrigem}`,
          `${item.destino}/${item.ufDestino}`,
          item.transportadoraReal || '',
          (item.peso || 0).toFixed(2),
          (item.cubagem || 0).toFixed(4),
          (item.valorNF || 0).toFixed(2),
          Number(item.volumes || 0).toLocaleString('pt-BR'),
          (item.freteRealizado || 0).toFixed(2),
          item.tabelaAtualDetalhes ? (item.freteTabelaAtualPropria || 0).toFixed(2) : '',
          item.tabelaAtualDetalhes ? 'Sim' : (item.tabelaAtualTentada ? 'Não' : ''),
          atual.rota,
          atual.faixa,
          atual.tipo,
          atual.rsKg ? atual.rsKg.toFixed(4) : '',
          atual.percentual ? atual.percentual.toFixed(2) + '%' : '',
          atual.valorBase ? atual.valorBase.toFixed(2) : '',
          atual.subtotal ? atual.subtotal.toFixed(2) : '',
          atual.icms ? atual.icms.toFixed(2) : '',
          atual.adValorem ? atual.adValorem.toFixed(2) : '',
          atual.gris ? atual.gris.toFixed(2) : '',
          atual.pedagio ? atual.pedagio.toFixed(2) : '',
          pctAtualComparacao(item) ? pctAtualComparacao(item).toFixed(2) + '%' : '',
          (item.freteSelecionada || 0).toFixed(2),
          item.percentualFreteSelecionada ? item.percentualFreteSelecionada.toFixed(2) + '%' : '',
          nova.rota,
          nova.faixa,
          nova.tipo,
          nova.rsKg ? nova.rsKg.toFixed(4) : '',
          nova.percentual ? nova.percentual.toFixed(2) + '%' : '',
          nova.valorBase ? nova.valorBase.toFixed(2) : '',
          nova.subtotal ? nova.subtotal.toFixed(2) : '',
          nova.icms ? nova.icms.toFixed(2) : '',
          nova.adValorem ? nova.adValorem.toFixed(2) : '',
          nova.gris ? nova.gris.toFixed(2) : '',
          nova.pedagio ? nova.pedagio.toFixed(2) : '',
          diferenca.toFixed(2),
          pctDif.toFixed(2) + '%',
          (item.freteSelecionada || 0) < atualValor ? 'Tabela nova mais competitiva' : 'Tabela nova mais cara/igual',
        ];
      }),
    ];

    const nomeBase = transp.toLowerCase().replace(/[^a-z0-9]+/gi, '-');
    const { nomeArquivo, csv } = exportarLinhasCsv(`fornecedor-vs-realizado-${nomeBase}.csv`, linhas);
    downloadCsv(nomeArquivo, csv);
  };
  const exportarLaudoAjusteRotaFaixaTransportador = ({ incluirSavingGerencial = false } = {}) => {
    if (!resultadoRealizado?.rotasCotacao?.length) return;
    const { transportadora } = montarDadosAjusteRotaFaixa(resultadoRealizado);
    const html = gerarHtmlAjusteRotaFaixa(resultadoRealizado, { incluirSavingGerencial });
    const nomeBase = nomeArquivoSeguro(incluirSavingGerencial
      ? `ajuste-rota-faixa-gerencia-${transportadora}`
      : `ajuste-rota-faixa-transportador-${transportadora}`);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `${nomeBase}.html`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Mesmo laudo de ajuste rota, em Excel: aba de resumo (cards), aba com o
  // resumo por rota e aba com a amostra de ajustes do motor de calculo.
  const exportarExcelAjusteRotaFaixaTransportador = ({ incluirSavingGerencial = false } = {}) => {
    if (!resultadoRealizado?.rotasCotacao?.length) return;
    const { transportadora } = montarDadosAjusteRotaFaixa(resultadoRealizado);
    const wb = gerarWorkbookAjusteRotaFaixa(resultadoRealizado, { incluirSavingGerencial });
    const nomeBase = nomeArquivoSeguro(incluirSavingGerencial
      ? `ajuste-rota-gerencia-${transportadora}`
      : `ajuste-rota-transportador-${transportadora}`);
    XLSX.writeFile(wb, `${nomeBase}.xlsx`);
  };

  const gerarTabelaSugeridaAderencia = async () => {
    if (!resultadoRealizado?.rotasCotacao?.length || !negociacaoSelecionadaRealizado?.id) return;
    const entrada = window.prompt('Qual a aderencia minima desejada? Informe um valor entre 0 e 100.', '70');
    if (entrada === null) return;
    const meta = Number(String(entrada).replace(',', '.').replace('%', '').trim());
    if (!Number.isFinite(meta) || meta <= 0 || meta > 100) {
      window.alert('Informe uma aderencia minima valida, maior que 0 e ate 100%.');
      return;
    }
    const entradaMargem = window.prompt('Qual margem competitiva deseja abaixo do frete ganhador? Exemplo: informe 2 para ficar 2% abaixo.', '2');
    if (entradaMargem === null) return;
    const margemCompetitiva = Number(String(entradaMargem).replace(',', '.').replace('%', '').trim());
    if (!Number.isFinite(margemCompetitiva) || margemCompetitiva < 0 || margemCompetitiva > 50) {
      window.alert('Informe uma margem valida entre 0 e 50%.');
      return;
    }
    const previa = planejarAjustesParaAderencia(resultadoRealizado, meta, margemCompetitiva);
    const dinheiroPrevia = (valor) => Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const percentualPrevia = (valor) => `${Number(valor || 0).toFixed(2).replace('.', ',')}%`;
    const continuar = window.confirm([
      'PREVIA INTERNA DA PROJECAO',
      '',
      `Aderencia atual: ${percentualPrevia(previa.aderenciaAtual)}`,
      `Meta informada: ${percentualPrevia(previa.meta)}`,
      `Aderencia projetada: ${percentualPrevia(previa.aderenciaProjetada)}`,
      `CT-es ganhos atuais: ${Number(previa.ganhosAtuais || 0).toLocaleString('pt-BR')}`,
      `CT-es ganhos projetados: ${Number(previa.ganhosProjetados || 0).toLocaleString('pt-BR')}`,
      '',
      `Saving projetado no periodo: ${dinheiroPrevia(previa.savingProjetadoPeriodo)}`,
      `Saving projetado por mes: ${dinheiroPrevia(previa.savingProjetadoMensal)}`,
      `Saving projetado em 12 meses: ${dinheiroPrevia(previa.savingProjetadoAnual)}`,
      `Faturamento projetado nas ganhas: ${dinheiroPrevia(previa.faturamentoProjetadoNasGanhas)}`,
      '',
      'OK = continuar e gerar os arquivos',
      'Cancelar = voltar e alterar os parametros',
      '',
      'A margem e o saving desta previa sao internos e nao aparecerao nos arquivos.',
    ].join('\n'));
    if (!continuar) return;
    try {
      const negociacaoDetalhada = await carregarDetalhesNegociacaoParaSimulacao(negociacaoSelecionadaRealizado);
      const { workbook, plano } = gerarWorkbookTabelaSugerida({ resultado: resultadoRealizado, negociacao: negociacaoDetalhada, meta, margemCompetitiva });
      const nome = nomeArquivoSeguro(negociacaoDetalhada.transportadora || resultadoRealizado.negociacaoNome || 'transportadora');
      const html = gerarHtmlLaudoProjecaoAderencia(resultadoRealizado, meta, margemCompetitiva);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `laudo-projecao-aderencia-${nome}-${String(meta).replace('.', '_')}pct.html`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      XLSX.writeFile(workbook, `tabela-sugerida-${nome}-${String(meta).replace('.', '_')}pct.xlsx`);
      if (!plano.atingivel) {
        window.alert(`A tabela foi gerada, mas a meta de ${meta.toFixed(2)}% nao e projetada como atingivel apenas com as rotas/faixas calculadas. A projecao maxima deste arquivo e ${plano.aderenciaProjetada.toFixed(2)}%.`);
      }
    } catch (error) {
      window.alert(error?.message || 'Nao foi possivel gerar a tabela sugerida.');
    }
  };

  const copiarTextoLaudo = async (texto, label) => {
    if (!texto) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(texto);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = texto;
        textarea.setAttribute('readonly', 'true');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setFeedbackCopiaLaudo(`${label} copiado.`);
      window.setTimeout(() => setFeedbackCopiaLaudo(''), 2500);
    } catch {
      setFeedbackCopiaLaudo('Não foi possível copiar automaticamente.');
      window.setTimeout(() => setFeedbackCopiaLaudo(''), 3000);
    }
  };

  const imprimirLaudoVisualIsolado = () => {
    const laudo = document.querySelector('.modal-overlay .laudo-page');
    if (!laudo) {
      window.print();
      return;
    }

    if (laudo.classList.contains('gerencial-reajuste')) laudo.querySelectorAll('details').forEach(node => { node.open = true; });
    const estilos = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
      .map((node) => node.outerHTML)
      .join('\n');
    const janela = window.open('', '_blank', 'width=1000,height=900');
    if (!janela) {
      window.print();
      return;
    }

    janela.document.write(`<!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Laudo de competitividade</title>
          ${estilos}
          <style>
            body { margin: 0; background: #fff; }
            .laudo-page { box-shadow: none !important; border-radius: 0 !important; max-width: none !important; width: 100% !important; }
          </style>
        </head>
        <body>${laudo.outerHTML}</body>
      </html>`);
    janela.document.close();
    janela.focus();
    setTimeout(() => {
      janela.print();
      janela.close();
    }, 250);
  };

  const clonarLaudoComEstiloInline = (origem) => {
    const clone = origem.cloneNode(true);
    const copiarEstilos = (noOriginal, noClone) => {
      if (!noOriginal || !noClone || noOriginal.nodeType !== 1 || noClone.nodeType !== 1) return;
      const estilos = window.getComputedStyle(noOriginal);
      let css = '';
      for (let i = 0; i < estilos.length; i += 1) {
        const prop = estilos[i];
        css += `${prop}:${estilos.getPropertyValue(prop)};`;
      }
      noClone.setAttribute('style', `${noClone.getAttribute('style') || ''};${css}`);
      Array.from(noOriginal.children || []).forEach((filho, index) => {
        copiarEstilos(filho, noClone.children[index]);
      });
    };

    copiarEstilos(origem, clone);
    clone.setAttribute('contenteditable', 'true');
    clone.setAttribute('spellcheck', 'true');
    clone.style.outline = 'none';
    return clone;
  };

  const baixarLaudoVisualHtml = () => {
    const laudo = document.querySelector('.modal-overlay .laudo-page');
    if (!laudo) return;

    const clone = clonarLaudoComEstiloInline(laudo);
    const tipo = laudoVisualAberto === 'transportador' ? 'transportador' : 'diretoria';
    const transportadora = resultadoRealizado?.filtros?.transportadora || 'transportadora';
    const nomeArquivo = `laudo-${tipo}-${nomeArquivoSeguro(transportadora)}.html`;
    const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Laudo ${tipo} - ${transportadora}</title>
  <style>
    body { margin: 0; background: #f4f6fa; color: #0f172a; font-family: Arial, sans-serif; }
    .laudo-export-shell { padding: 24px; }
    .laudo-page { box-shadow: 0 0 30px rgba(15, 23, 42, 0.12) !important; }
    .laudo-page[contenteditable="true"]:focus { outline: 3px solid #93c5fd; outline-offset: 4px; }
    @media print {
      body { background: #fff; }
      .laudo-export-shell { padding: 0; }
      .laudo-page { box-shadow: none !important; border-radius: 0 !important; max-width: none !important; width: 100% !important; }
    }
  </style>
</head>
<body>
  <main class="laudo-export-shell">
    ${clone.outerHTML}
  </main>
</body>
</html>`;

    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = nomeArquivo;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
  };

  const exportarLaudoEmailRealizado = (tipo = abaLaudoRealizado) => {
    const pacote = laudosEmailRealizado?.[tipo];
    if (!resultadoRealizado?.ctesAnalisados || !pacote) return;
    const meta = laudosEmailRealizado.meta || {};
    const interno = tipo === 'diretoria';
    const linhasResumo = [
      ['Central Fretes / Simulador de Fretes'],
      [pacote.titulo],
      ['Transportadora', meta.transportadora || resultadoRealizado.filtros?.transportadora || ''],
      ['Período analisado', meta.periodo || periodoLaudoRealizado(resultadoRealizado)],
      ['Data de geração', meta.dataGeracao || new Date().toLocaleDateString('pt-BR')],
      [],
      ['Assunto sugerido'],
      [pacote.assunto],
      [],
      ['Corpo do e-mail'],
      ...pacote.corpo.split('\n').map((linha) => [linha]),
      [],
      ['Principais indicadores'],
      ['Indicador', 'Valor'],
      ...(pacote.kpis || []),
      [],
      ['Principais rotas ganhas'],
      ['Rota', 'CT-es ganhos', 'Faturamento ganho', interno ? 'Saving' : 'Observação', 'Aderência rota'],
      ...(pacote.rotasGanhas || []).map((item) => [
        item.rota || '',
        Number(item.qtdGanhasSelecionada || 0),
        interno ? Number(item.freteSelecionadaGanhadora || 0) : '',
        interno ? Number(item.savingGanhasSelecionada || item.savingSelecionada || 0) : 'Boa competitividade no recorte analisado',
        `${Number(item.qtdComSelecionada || 0) ? ((Number(item.qtdGanhasSelecionada || 0) / Number(item.qtdComSelecionada || 1)) * 100).toFixed(2) : '0.00'}%`,
      ]),
      [],
      ['Principais rotas perdidas'],
      ['Rota', 'CT-es perdidos', interno ? 'Diferença para vencedor' : 'Direcional', 'Redução média necessária', 'Principal referência'],
      ...(pacote.rotasPerdidas || []).map((item) => [
        item.rota || '',
        Number(item.qtdPerdidasSelecionada || item.ctes || 0),
        interno ? Number(item.diferencaParaVencedor || 0) : 'Revisar competitividade comercial',
        `${Number(item.reducaoMediaNecessaria || 0).toFixed(2)}%`,
        item.principalVencedor || '-',
      ]),
      [],
      ['Resumo por estado'],
      ['UF', 'CT-es ganhos', 'CT-es perdidos', 'Aderência', interno ? 'Faturamento ganho' : 'Direcional'],
      ...(pacote.estados || []).map((item) => [
        item.uf || '',
        Number(item.ctesGanhas || 0),
        Number(item.ctesPerdidas || 0),
        `${Number(item.aderencia || 0).toFixed(2)}%`,
        interno ? Number(item.freteSelecionadaGanhas || 0) : 'Priorizar rotas com maior volume e menor aderência',
      ]),
      [],
      ['Observações'],
      [pacote.observacaoCubagem || 'Não disponível'],
      [],
      ['Rodapé'],
      ['Análise gerada pelo sistema Central Fretes / Simulador de Fretes.'],
    ];

    if (interno && (pacote.perdasTransportadoras || []).length) {
      linhasResumo.push(
        [],
        ['Transportadoras atuais com maior perda projetada'],
        ['Transportadora', 'CT-es cedidos', 'Faturamento cedido', 'Redução de faturamento'],
        ...(pacote.perdasTransportadoras || []).map((item) => [
          item.transportadora || '',
          Number(item.ctesCedidosSelecionada || 0),
          Number(item.freteCedidoSelecionada || 0),
          `${Number(item.reducaoFaturamentoPct || 0).toFixed(2)}%`,
        ])
      );
    }

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(linhasResumo);
    ws['!cols'] = [{ wch: 38 }, { wch: 28 }, { wch: 24 }, { wch: 24 }, { wch: 30 }];
    XLSX.utils.book_append_sheet(wb, ws, interno ? 'Diretoria' : 'Transportadora');
    const nomeBase = nomeArquivoSeguro(meta.transportadora || resultadoRealizado.filtros?.transportadora || 'transportadora');
    XLSX.writeFile(wb, `${interno ? 'laudo-diretoria' : 'laudo-transportadora'}-${nomeBase}.xlsx`);
  };

  const exportarRelatorioTransportadora = () => {
    if (laudosEmailRealizado?.transportadora) {
      exportarLaudoEmailRealizado('transportadora');
      return;
    }
    if (!resultadoRealizado?.ctesAnalisados) return;
    const r = resultadoRealizado;
    const transp = r.filtros?.transportadora || 'Transportadora';
    const linhas = [
      ['DEVOLUTIVA DE ANÁLISE DE TABELA DE FRETE'],
      ['Preparado por:', 'Central Fretes'],
      ['Transportadora analisada:', transp],
      ['Tabela usada na simulação:', r.filtros?.transportadoraTabelaUsada || transp],
      ['Canal:', r.filtros?.canal || ''],
      ['Período analisado:', `${r.filtros?.inicio || 'início'} a ${r.filtros?.fim || 'fim'}`],
      ['Data do relatório:', new Date().toLocaleDateString('pt-BR')],
      [],
      ['RESUMO EXECUTIVO'],
      ['CT-es analisados', r.ctesAnalisados],
      ['CT-es com sua tabela coberta', r.ctesComTabelaSelecionada],
      ['CT-es que você ganharia (melhor preço)', r.ctesGanhariaSelecionada],
      ['CT-es que você perderia para concorrentes', r.ctesPerdidosSelecionada],
      ['Aderência da tabela (%)', r.aderenciaSelecionada?.toFixed(2)],
      ['Período base (meses)', r.meses],
      [],
      ['PROJEÇÃO DE FATURAMENTO'],
      ['Faturamento projetado mensal (tabela)', r.faturamentoSelecionadaMes?.toFixed(2)],
      ['Faturamento projetado 12 meses (tabela)', r.faturamentoSelecionadaAno?.toFixed(2)],
      ['Faturamento nas rotas ganhas (período)', r.freteSelecionadaGanhadora?.toFixed(2)],
      ['Faturamento nas rotas perdidas (período)', (r.freteSelecionada - r.freteSelecionadaGanhadora)?.toFixed(2)],
      ['Redução média necessária para virar ganhadora (%)', r.reducaoMediaNecessaria?.toFixed(2)],
      [],
      ['ROTAS ONDE VOCÊ GANHA (oportunidade de crescimento)'],
      ['Rota', 'CT-es', 'Volumes', 'Faturamento tabela (período)', '% sobre NF', 'Faturamento mensal projetado'],
      ...(r.rotas || [])
        .filter((item) => item.savingSelecionada > 0 || item.qtdGanhasSelecionada > 0)
        .sort((a, b) => b.freteSelecionada - a.freteSelecionada)
        .map((item) => [
          item.rota, item.ctes, Number(item.volumes || 0).toLocaleString('pt-BR'),
          item.freteSelecionada?.toFixed(2),
          item.percentualFreteSelecionada?.toFixed(2) + '%',
          r.meses ? (item.freteSelecionada / r.meses)?.toFixed(2) : '',
        ]),
      [],
      ['ROTAS ONDE VOCÊ PERDE (oportunidade de ajuste)'],
      ['Rota', 'CT-es', 'Volumes', 'Faturamento tabela', 'Faturamento vencedor', 'Redução necessária (%)', 'Principal concorrente vencedor'],
      ...(r.rotas || [])
        .filter((item) => item.diferencaParaVencedor > 0)
        .sort((a, b) => b.diferencaParaVencedor - a.diferencaParaVencedor)
        .map((item) => [
          item.rota, item.ctes, Number(item.volumes || 0).toLocaleString('pt-BR'),
          item.freteSelecionada?.toFixed(2),
          item.freteVencedor?.toFixed(2),
          item.reducaoMediaNecessaria?.toFixed(2) + '%',
          item.principalVencedor || '-',
        ]),
      [],
      ['PARETO 80% — ROTAS PRIORITÁRIAS'],
      ['Rota', 'CT-es', 'Volumes', '% do volume total', '% acumulado', 'Faturamento tabela', 'Redução necessária (%)', 'Principal vencedor'],
      ...(r.pareto80Volume?.rotas || []).map((item) => [
        item.rota, item.ctes, Number(item.volumes || item.ctes || 0).toLocaleString('pt-BR'),
        item.pctVolume?.toFixed(2) + '%', item.pctAcumulado?.toFixed(2) + '%',
        item.freteSelecionada?.toFixed(2),
        item.reducaoMediaNecessaria?.toFixed(2) + '%',
        item.principalVencedor || '-',
      ]),
    ];
    const nomeBase = transp.toLowerCase().replace(/[^a-z0-9]+/gi, '-');
    const { nomeArquivo, csv } = exportarLinhasCsv(`devolutiva-transportadora-${nomeBase}.csv`, linhas);
    downloadCsv(nomeArquivo, csv);
  };

  // ── Relatório para Diretoria (COM saving, linguagem estratégica) ──────────────
  const exportarRelatorioDiretoria = () => {
    if (laudosEmailRealizado?.diretoria) {
      exportarLaudoEmailRealizado('diretoria');
      return;
    }
    if (!resultadoRealizado?.ctesAnalisados) return;
    const r = resultadoRealizado;
    const transp = r.filtros?.transportadora || 'Transportadora';
    const linhas = [
      ['ANÁLISE DE OPORTUNIDADE DE FRETE — USO INTERNO'],
      ['Transportadora analisada:', transp],
      ['Canal:', r.filtros?.canal || ''],
      ['Período:', `${r.filtros?.inicio || ''} a ${r.filtros?.fim || ''}`],
      ['Data:', new Date().toLocaleDateString('pt-BR')],
      [],
      ['VISÃO GERAL'],
      ['CT-es analisados', r.ctesAnalisados],
      ['Frete realizado total (período)', r.freteRealizado?.toFixed(2)],
      ['Frete realizado mensal', r.freteRealizadoMes?.toFixed(2)],
      ['% frete sobre NF', r.percentualFreteRealizado?.toFixed(2) + '%'],
      [],
      ['RESULTADO DA SIMULAÇÃO'],
      ['CT-es com tabela selecionada', r.ctesComTabelaSelecionada],
      ['CT-es que ganharia (melhor preço)', r.ctesGanhariaSelecionada],
      ['CT-es que perderia para concorrentes', r.ctesPerdidosSelecionada],
      ['Aderência (%)', r.aderenciaSelecionada?.toFixed(2) + '%'],
      [],
      ['IMPACTO FINANCEIRO'],
      ['Saving se ficarmos só nas rotas ganhas (período)', r.savingSelecionadaVsReal?.toFixed(2)],
      ['Saving mensal projetado (rotas ganhas)', r.savingSelecionadaVsRealMes?.toFixed(2)],
      ['Saving 12 meses projetado (rotas ganhas)', r.savingSelecionadaVsRealAno?.toFixed(2)],
      ['Saving tabela geral (todos CT-es com tabela)', r.savingTabelaSelecionadaVsRealBruto?.toFixed(2)],
      ['Saving mercado (melhor tabela disponível)', r.savingVencedorVsReal?.toFixed(2)],
      ['Perda para concorrentes (diferença)', r.diferencaSelecionadaVsVencedor?.toFixed(2)],
      ['Redução média necessária para virar ganhador (%)', r.reducaoMediaNecessaria?.toFixed(2) + '%'],
      [],
      ['PARETO 80% — PRIORIZAÇÃO DE NEGOCIAÇÃO'],
      ['Rota', 'CT-es', 'Volumes', '% vol.', '% acum.', 'Frete realizado', 'Frete tabela', 'Frete vencedor', 'Saving ganhadora', 'Saving mercado', 'Redução necessária (%)', 'Principal vencedor'],
      ...(r.pareto80Volume?.rotas || []).map((item) => [
        item.rota, item.ctes, Number(item.volumes || item.ctes || 0).toLocaleString('pt-BR'),
        item.pctVolume?.toFixed(2) + '%', item.pctAcumulado?.toFixed(2) + '%',
        item.freteRealizado?.toFixed(2), item.freteSelecionada?.toFixed(2),
        item.freteVencedor?.toFixed(2), item.savingSelecionada?.toFixed(2),
        item.savingVencedor?.toFixed(2), item.reducaoMediaNecessaria?.toFixed(2) + '%',
        item.principalVencedor || '-',
      ]),
      [],
      ['TODAS AS ROTAS — DETALHE COMPLETO'],
      ['Rota', 'Tipo', 'CT-es', 'Volumes', 'Frete realizado', 'Frete tabela', 'Frete vencedor', '% NF real', '% NF tabela', '% NF vencedor', 'Saving ganhadora', 'Saving tabela amplo', 'Saving mercado', 'Dif. vencedor', 'Redução média (%)', 'Principal vencedor', 'Concorrentes médio'],
      ...(r.rotas || []).map((item) => [
        item.rota, item.tipo, item.ctes, Number(item.volumes || 0).toLocaleString('pt-BR'),
        item.freteRealizado?.toFixed(2), item.freteSelecionada?.toFixed(2),
        item.freteVencedor?.toFixed(2),
        item.percentualFreteRealizado?.toFixed(2) + '%',
        item.percentualFreteSelecionada?.toFixed(2) + '%',
        item.percentualFreteVencedor?.toFixed(2) + '%',
        item.savingSelecionada?.toFixed(2), (item.savingTabelaSelecionadaBruto || 0)?.toFixed(2),
        item.savingVencedor?.toFixed(2), item.diferencaParaVencedor?.toFixed(2),
        item.reducaoMediaNecessaria?.toFixed(2) + '%', item.principalVencedor || '-',
        item.concorrentesMedio?.toFixed(2),
      ]),
      [],
      ['CT-E A CT-E — AMOSTRA COMPLETA'],
      ['CT-e', 'Data', 'Canal', 'Origem', 'Destino', 'Transp. real', 'Peso', 'Cubagem', 'Valor NF', 'Volumes', 'Frete realizado', '% NF real', 'Frete tabela', '% NF tabela', 'Vencedor', 'Frete vencedor', 'Status', 'Ranking', 'Redução (%)', 'Saving ganhadora', 'Saving mercado', 'Concorrentes', 'Fallback origem'],
      ...(r.ctesDetalhes || []).map((item) => [
        item.cte, item.data?.slice(0, 10) || '', item.canal,
        `${item.origemUsada || item.origem}/${item.ufOrigem}`,
        `${item.destino}/${item.ufDestino}`,
        item.transportadoraReal, item.peso?.toFixed(2), item.cubagem?.toFixed(4),
        item.valorNF?.toFixed(2), Number(item.volumes || 0).toLocaleString('pt-BR'),
        item.freteRealizado?.toFixed(2), item.percentualFreteRealizado?.toFixed(2) + '%',
        item.freteSelecionada ? item.freteSelecionada?.toFixed(2) : '',
        item.freteSelecionada ? item.percentualFreteSelecionada?.toFixed(2) + '%' : '',
        item.vencedor, item.freteVencedor?.toFixed(2),
        item.statusSelecionada, item.rankingSelecionada || '',
        item.reducaoNecessaria > 0 ? item.reducaoNecessaria?.toFixed(2) + '%' : '',
        item.savingSelecionada?.toFixed(2), item.savingVencedor?.toFixed(2),
        item.concorrentes, item.fallbackOrigem ? 'Sim' : 'Não',
      ]),
    ];
    const nomeBase = transp.toLowerCase().replace(/[^a-z0-9]+/gi, '-');
    const { nomeArquivo, csv } = exportarLinhasCsv(`relatorio-diretoria-${nomeBase}.csv`, linhas);
    downloadCsv(nomeArquivo, csv);
  };

  const atualizarGradePadrao = async () => {
    setSalvandoGrade(true);
    setGradeStatus('Restaurando grade padrão...');
    try {
      const resultado = await restaurarGradeFreteCentralizadaPadrao();
      setGrade(resultado.grade);
      setGradeFonte(resultado.fonte || 'local');
      setGradeStatus(resultado.mensagem || 'Grade padrão restaurada.');
    } catch (error) {
      const gradeLocal = salvarGradeFrete(grade);
      setGrade(gradeLocal);
      setGradeFonte('local');
      setGradeStatus(`Não foi possível salvar no Supabase. Grade mantida localmente. ${error.message || ''}`);
    } finally {
      setSalvandoGrade(false);
    }
  };

  const salvarGradeAtual = async () => {
    setSalvandoGrade(true);
    setGradeStatus('Salvando grade no Supabase...');
    try {
      const resultado = await salvarGradeFreteCentralizada(grade);
      setGrade(resultado.grade);
      setGradeFonte(resultado.fonte || 'local');
      setGradeStatus(resultado.mensagem || 'Grade salva.');
    } catch (error) {
      const gradeLocal = salvarGradeFrete(grade);
      setGrade(gradeLocal);
      setGradeFonte('local');
      setGradeStatus(`Erro ao salvar no Supabase. Grade salva apenas localmente. ${error.message || ''}`);
    } finally {
      setSalvandoGrade(false);
    }
  };

  const onAnalisarOrigem = async () => {
    if (!origemOrigem) {
      setErroSimulacao('Informe a origem para gerar a análise por origem.');
      return;
    }

    iniciarProcessamentoUi('Análise por origem', `Buscando tabelas e volumetria de ${origemOrigem}...`, 8);

    try {
      atualizarProcessamentoUi('Buscando tabelas do simulador no Supabase...', 28);
      const baseOnline = await carregarBaseOnline({
        canal: canalOrigem,
        origem: origemOrigem,
        ufDestino: ufDestinoOrigem,
      });

      const ibgesRecorteOrigem = extrairIbgesDestinoBaseSimulador(baseOnline, canalOrigem, origemOrigem);
      const baseNegociacoes = incluirNegociacoesOrigem && (ufDestinoOrigem || ibgesRecorteOrigem.length)
        ? await carregarNegociacoesComparacaoSimulador({
          canal: canalOrigem,
          origem: origemOrigem,
          ibgesDestino: ufDestinoOrigem ? [] : ibgesRecorteOrigem,
          ufsDestino: ufDestinoOrigem ? [ufDestinoOrigem] : [],
        })
        : [];
      const baseOrigemComNegoc = [
        ...baseOnline,
        ...baseNegociacoes,
      ];

      const lookupOnline = buildLookupTables(baseOrigemComNegoc);
      const mapaCidades = new Map(cidadePorIbgeCompleto);
      (lookupOnline.cidadePorIbge || new Map()).forEach((cidade, ibge) => mapaCidades.set(ibge, cidade));

      atualizarProcessamentoUi('Calculando ranking, cobertura e rotas críticas...', 62);
      const resultadoTabela = analisarOrigemPorGrade({
        transportadoras: baseOrigemComNegoc,
        canal: canalOrigem,
        origem: origemOrigem,
        ufDestino: ufDestinoOrigem,
        grade: grade[canalOrigem] || grade.ATACADO || [],
        cidadePorIbge: mapaCidades,
      });

      let realizado = null;
      if (usarRealizadoOrigem) {
        atualizarProcessamentoUi('Lendo volumetria do Realizado Local...', 78);
        const rowsBrutos = await buscarRealizadoLocalCtes({
          canal: canalOrigem,
          origem: origemOrigem,
          ufDestino: ufDestinoOrigem,
          inicio: inicioOrigem,
          fim: fimOrigem,
          limit: 5000,
        });
        // Carrega vínculos de transportadoras do Supabase com fallback local
        const mapaVinculos = await carregarMapaVinculosSimulador();

        // Resolve ibgeDestino e aplica vínculos de nome de transportadora
        const rowsComIbge = rowsBrutos.map((row) => {
          // Resolve IBGE
          let ibgeDestino = row.ibgeDestino || '';
          if (!ibgeDestino) {
            const cidadeNorm = normalizeBuscaIbge(row.cidadeDestino || '');
            const cidadeUfNorm = normalizeBuscaIbge((row.cidadeDestino || '') + '/' + (row.ufDestino || ''));
            const municipio = municipioPorCidade.get(cidadeUfNorm) || municipioPorCidade.get(cidadeNorm);
            ibgeDestino = municipio?.ibge || '';
          }
          // Aplica vínculo de transportadora
          const nomeOriginal = String(row.transportadora || '').trim();
          const nomeVinculado = aplicarVinculoTransportadora(nomeOriginal, mapaVinculos);
          return { ...row, ibgeDestino, transportadora: nomeVinculado };
        });

        realizado = {
          totalCompativel: rowsComIbge.length,
          limit: 5000,
          ...resumirRealizadoPorOrigem(rowsComIbge, baseOrigemComNegoc, { canal: canalOrigem, origem: origemOrigem, ignorarCubagem: usarPesoCteRealizado, percentualContingenciaPeso: percentualContingenciaPesoRealizado }, mapaCidades, grade[canalOrigem] || grade.ATACADO || []),
        };
      }

      setDetalheOrigemAberto('');
      setResultadoOrigem({
        tabela: resultadoTabela,
        realizado,
        filtros: {
          canal: canalOrigem,
          origem: origemOrigem,
          ufDestino: ufDestinoOrigem,
          inicio: inicioOrigem,
          fim: fimOrigem,
        },
      });
      finalizarProcessamentoUi('Análise concluída', 'Laudo da origem gerado com ranking, volumetria e rotas críticas.', 100);
    } catch (error) {
      setErroSimulacao(error.message || 'Erro ao gerar análise por origem.');
      finalizarProcessamentoUi('Erro na análise', 'Não foi possível gerar o laudo da origem.', 100);
    }
  };

  const exportarAnaliseOrigem = () => {
    if (!resultadoOrigem?.tabela) return;
    const linhas = [
      ['Tipo', 'Transportadora', 'Participações', 'Vitórias', '% Aderência', 'Frete médio', 'Prazo médio', 'Diferença média líder'],
      ...(resultadoOrigem.tabela.porTransportadora || []).map((item) => [
        'Tabela', item.transportadora, item.participacoes, item.vitorias, item.aderencia.toFixed(2), item.freteMedio.toFixed(2), item.prazoMedio.toFixed(2), item.diferencaMediaLider.toFixed(2),
      ]),
      [],
      ['Realizado', 'Transportadora', 'CT-es', '% CT-es', 'Frete realizado', '% Frete', 'Valor NF', '% Frete/NF'],
      ...((resultadoOrigem.realizado?.porTransportadora || []).map((item) => [
        'Realizado', item.transportadora, item.ctes, item.pctCtes.toFixed(2), item.frete.toFixed(2), item.pctFrete.toFixed(2), item.valorNF.toFixed(2), item.percentualFrete.toFixed(2),
      ])),
      [],
      ['Simulação sobre realizado', 'Transportadora', 'CT-es concorreu', 'CT-es ganharia', '% ganharia', 'CT-es carregou', '% carregou', 'Acerto operacional', 'Frete realizado', 'Frete melhor nas cargas', 'Diferença potencial'],
      ...((resultadoOrigem.realizado?.simulacaoPorTransportadora || []).map((item) => [
        'Simulação sobre realizado', item.transportadora, item.ctesConcorreu, item.ctesGanharia, item.pctGanharia.toFixed(2), item.ctesCarregou, item.pctCarregou.toFixed(2), item.acertoOperacional.toFixed(2), item.freteRealizado.toFixed(2), item.freteMelhorParaCargasCarregadas.toFixed(2), item.diferencaPotencial.toFixed(2),
      ])),
    ];
    const { nomeArquivo, csv } = exportarLinhasCsv(`analise-origem-${origemOrigem.toLowerCase().replace(/\s+/g, '-')}.csv`, linhas);
    downloadCsv(nomeArquivo, csv);
  };

  // A aderencia salva em `resultadoRealizado.aderenciaSelecionada` pode ficar
  // desatualizada em simulacoes antigas carregadas do banco (a regra de
  // vencedor foi corrigida depois que elas foram salvas, e o campo nao e
  // recalculado no load/unificacao). Por isso o card "Aderência da tabela" e
  // o texto "Vencedor/Perdedor vs realizado" sempre derivam do mesmo par
  // vencedor/perdedor aqui, pra nunca mostrar numeros diferentes entre si.
  const temContagemCompletaRealizadoUi = Boolean(resultadoRealizado) && (
    Number.isFinite(resultadoRealizado.ctesVencedorVsRealizado)
    || Number.isFinite(resultadoRealizado.ctesPerdedorVsRealizado)
  );
  const vencedorRealizadoUi = temContagemCompletaRealizadoUi
    ? Number(resultadoRealizado.ctesVencedorVsRealizado || 0)
    : Number(resultadoRealizado?.ctesGanhariaSelecionada || 0);
  const perdedorRealizadoUi = temContagemCompletaRealizadoUi
    ? Number(resultadoRealizado.ctesPerdedorVsRealizado || 0)
    : Number(resultadoRealizado?.ctesPerdidosSelecionada || 0);
  const totalComparadoRealizadoUi = vencedorRealizadoUi + perdedorRealizadoUi;
  const aderenciaRealizadoUi = totalComparadoRealizadoUi ? (vencedorRealizadoUi / totalComparadoRealizadoUi) * 100 : 0;

  // Marcar/desmarcar transportadora fora da disputa re-simula sozinho (sem buscar tabelas de novo).
  useEffect(() => {
    if (primeiraRenderForaDisputaRef.current) { primeiraRenderForaDisputaRef.current = false; return undefined; }
    if (!modoTabelaVsTabela || !resultadoRealizado || !baseRealizadoCarregada?.contexto) return undefined;
    const timer = window.setTimeout(() => { onSimularRealizadoBase(); }, 700);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transportadorasForaDisputa]);

  return (
    <div className="simulador-shell">
      <div className="simulador-header compact-top">
        <div className="simulador-subtitulo">AMD Log • Plataforma de Fretes</div>
        <h1>Simulador de fretes</h1>
        <p>Simulação com base nas tabelas reais importadas por transportadora, origem, rota, cotação e taxas especiais.</p>
        <BaseCtesStatus />
        <DataReferenciaReforma />
      </div>

      <div className="sim-tabs sim-tabs-polished">
        {[
          ['simples', 'Simulação simples'],
          ['produto', 'Simulação por produto'],
          ['transportadora', 'Simulação por transportadora'],
          ['analise', 'Análise de transportadora'],
          ['origem', 'Análise por origem'],
          ['realizado', 'Simulador do realizado'],
          ['tabela-realizado', 'Análise de tabela (realizado)'],
          ['cobertura', 'Cobertura de tabela'],
        ].map(([id, label]) => (
          <button
            key={id}
            className={`sim-tab ${(id === 'tabela-realizado' ? aba === 'realizado' && modoTabelaVsTabela : id === 'realizado' ? aba === 'realizado' && !modoTabelaVsTabela : aba === id) ? 'active' : ''}`}
            onClick={() => {
              if (id === 'tabela-realizado' || id === 'realizado') {
                const novoModo = id === 'tabela-realizado';
                if (novoModo !== modoTabelaVsTabela) setResultadoRealizado(null);
                setModoTabelaVsTabela(novoModo);
                setAba('realizado');
              } else {
                setAba(id);
              }
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="sim-overview-grid">
        <span>
          Base do simulador: <strong>{carregandoOpcoes ? 'carregando opções' : (opcoesOnline.fonte === 'supabase' ? 'Supabase online' : 'sem conexão/fallback local')}</strong>
          {opcoesOnline.transportadoras?.length ? ` · ${opcoesOnline.transportadoras.length} transportadoras` : ''}
          {opcoesOnline.origens?.length ? ` · ${opcoesOnline.origens.length} origens` : ''}{municipiosDisponiveis.length ? ` · ${municipiosDisponiveis.length} municípios IBGE` : ''}
        </span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <button className="sim-tab" type="button" onClick={atualizarOpcoesSimulador} disabled={carregandoOpcoes}>
            {carregandoOpcoes ? 'Atualizando opções...' : 'Atualizar opções'}
          </button>
          <button className="sim-tab" type="button" onClick={salvarGradeAtual} disabled={salvandoGrade}>
            {salvandoGrade ? 'Salvando grade...' : 'Salvar grade atual'}
          </button>
          <button className="sim-tab" type="button" onClick={atualizarGradePadrao} disabled={salvandoGrade}>
            Restaurar grade padrão
          </button>
        </div>
      </div>
      {erroOpcoes ? <div className="sim-alert error">{erroOpcoes}</div> : null}


      <div className="sim-grade-strip" style={{ display: 'grid', gap: 8 }}>
        <strong>Grade em uso no simulador <small style={{ fontWeight: 600, color: '#64748b' }}>({gradeFonte === 'supabase' ? 'Supabase' : 'local'})</small></strong>
        <small style={{ color: gradeFonte === 'supabase' ? '#047857' : '#92400e' }}>{gradeStatus}</small>
        <span>
          ATACADO: {(grade.ATACADO || []).map((item) => `${item.peso}kg`).join(' · ') || '-'}
        </span>
        <span>
          B2C: {(grade.B2C || []).map((item) => `${item.peso}kg`).join(' · ') || '-'}
        </span>
      </div>

      {carregandoSimulacao ? (
        <div className="sim-alert info">Consultando o Supabase para esta simulação...</div>
      ) : null}
      {processamentoUi.ativo ? (
        <>
          <div className="sim-processing-strip" aria-live="polite">
            <div>
              <strong>{processamentoUi.titulo}</strong>
              <span>{processamentoUi.mensagem}</span>
            </div>
            <strong>{processamentoUi.percentual}%</strong>
          </div>

          <div className="brand-processing-overlay" role="status" aria-live="polite">
            <div className="brand-processing-card">
              <div className="brand-processing-logo-wrap">
                <img src={amdLogo} alt="AMD LOG" />
              </div>
              <strong>{processamentoUi.titulo}</strong>
              <span>{processamentoUi.mensagem}</span>
              <div className="brand-processing-bar" aria-hidden="true">
                <div style={{ width: `${Math.max(6, Math.min(processamentoUi.percentual, 100))}%` }} />
              </div>
              <em>{processamentoUi.percentual}%</em>
              <small>Essa análise pode levar mais tempo quando houver muitas rotas, destinos e concorrentes.</small>
              {buscandoCtesRealizado ? (
                <button className="danger" type="button" onClick={cancelarBuscaRealizado}>
                  Cancelar processamento
                </button>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
      {erroSimulacao ? (
        <div className="sim-alert error">{erroSimulacao}</div>
      ) : null}

      {aba === 'simples' && (
        <section className="sim-card">
          <h2>Simulação simples</h2>
          <div className="sim-form-grid sim-grid-5">
            <label>Origem
              <input list="origens-simples-lista" value={origemSimples} onChange={(e) => setOrigemSimples(e.target.value)} placeholder="Clique ou digite a origem" />
              <datalist id="origens-simples-lista">
                {origensPorCanalSimples.map((item) => <option key={item} value={item} />)}
              </datalist>
            </label>
            <label>Destino (CEP ou IBGE)
              <input list="destinos-lista" value={destinoCodigo} onChange={(e) => setDestinoCodigo(e.target.value)} placeholder="Digite cidade, IBGE ou CEP" />
              <datalist id="destinos-lista">
                {todosDestinosComCidade.map((item) => (
                  <option key={item.ibge} value={item.cidade && item.uf ? `${item.cidade}/${item.uf} · ${item.ibge}` : item.ibge}>
                    {item.ibge}
                  </option>
                ))}
              </datalist>
              {destinoIdentificado && <small style={{ color: '#64748b' }}>Destino identificado: {destinoIdentificado}</small>}
            </label>
            <label>Canal
              <select value={canalSimples} onChange={(e) => { setCanalSimples(e.target.value); setOrigemSimples(''); }}>{canais.map((item) => <option key={item}>{item}</option>)}</select>
            </label>
            <label>Peso
              <input value={pesoSimples} onChange={(e) => setPesoSimples(e.target.value)} placeholder="Ex: 150" />
            </label>
            <label>Valor NF (opcional)
              <input value={nfSimples} onChange={(e) => setNfSimples(e.target.value)} placeholder="Se vazio, usa a grade" />
              <small style={{ color: '#64748b' }}>Se não informar, o simulador usa o Valor NF da grade.</small>
            </label>
          </div>
          <div className="sim-actions">
            <label className="sim-flag">
              <input type="checkbox" checked={incluirNegociacoesSimples} onChange={(e) => setIncluirNegociacoesSimples(e.target.checked)} />
              Incluir tabelas em negociação liberadas
            </label>
            <button className="primary" onClick={onSimularSimples} disabled={carregandoSimulacao}>{carregandoSimulacao ? "Simulando..." : "Simular"}</button>
          </div>
          <div className="sim-resultados">{resultadoSimples.map((item, idx) => <ResultadoCard key={`${item.transportadora}-${idx}`} item={item} />)}</div>
        </section>
      )}

      {aba === 'produto' && (
        <section className="sim-card">
          <h2>Simulação por produto</h2>
          <div className="sim-form-grid sim-grid-5">
            <label>Origem
              <input list="origens-produto-lista" value={origemProduto} onChange={(e) => setOrigemProduto(e.target.value)} placeholder="Clique ou digite a origem (opcional)" />
              <datalist id="origens-produto-lista">
                {origensPorCanalSimples.map((item) => <option key={item} value={item} />)}
              </datalist>
            </label>
            <label>Destino (CEP ou IBGE)
              <input list="destinos-lista-produto" value={destinoCodigoProduto} onChange={(e) => setDestinoCodigoProduto(e.target.value)} placeholder="Digite cidade, IBGE ou CEP" />
              <datalist id="destinos-lista-produto">
                {todosDestinosComCidade.map((item) => (
                  <option key={item.ibge} value={item.cidade && item.uf ? `${item.cidade}/${item.uf} · ${item.ibge}` : item.ibge}>
                    {item.ibge}
                  </option>
                ))}
              </datalist>
            </label>
            <label>Canal
              <select value={canalProduto} onChange={(e) => { setCanalProduto(e.target.value); setOrigemProduto(''); }}>{canais.map((item) => <option key={item}>{item}</option>)}</select>
            </label>
            <label>Valor NF (opcional)
              <input value={nfProduto} onChange={(e) => setNfProduto(e.target.value)} placeholder="Se vazio, usa a grade" />
              <small style={{ color: '#64748b' }}>Se não informar, o simulador usa o Valor NF da grade.</small>
            </label>
            <label>Quantidade
              <input value={quantidadeProduto} onChange={(e) => setQuantidadeProduto(e.target.value)} placeholder="Ex: 10" />
              <small style={{ color: '#64748b' }}>Usada em "Mapear origens com estoque".</small>
            </label>
          </div>

          <div className="sim-cobertura-box" style={{ marginTop: 16 }}>
            <div className="sim-resultado-topo compact-top">
              <strong>Produtos</strong>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input value={buscaProduto} onChange={(e) => setBuscaProduto(e.target.value)} placeholder="Filtrar por código ou nome" />
                <button className="sim-tab" type="button" onClick={() => setProdutosSelecionadosMapa((atual) => { const novo = new Map(atual); produtosListaProduto.forEach((item) => novo.set(item.id, item)); return novo; })}>Selecionar todos</button>
                <button className="sim-tab" type="button" onClick={() => setProdutosSelecionadosMapa(new Map())}>Limpar seleção</button>
              </div>
            </div>
            <div className="tracking-prazos-table-wrap" style={{ maxHeight: 280, overflowY: 'auto' }}>
              <table>
                <thead><tr><th></th><th>Código</th><th>Nome</th><th>Peso (kg)</th><th>Cubagem (m³)</th><th>Disponível</th></tr></thead>
                <tbody>
                  {produtosListaProduto.map((item) => (
                    <tr key={item.id}>
                      <td><input type="checkbox" checked={produtosSelecionadosIds.has(item.id)} onChange={() => alternarProdutoSelecionado(item.id)} /></td>
                      <td>{item.codigo}</td>
                      <td>{item.nome}</td>
                      <td>{Number(item.peso_kg).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</td>
                      <td>{Number(item.cubagem_m3).toLocaleString('pt-BR', { minimumFractionDigits: 6 })}</td>
                      <td>{item.disponivel == null ? '-' : Number(item.disponivel).toLocaleString('pt-BR')}</td>
                    </tr>
                  ))}
                  {!produtosListaProduto.length && !carregandoProdutos ? <tr><td colSpan="6" className="empty">Nenhum produto encontrado.</td></tr> : null}
                </tbody>
              </table>
            </div>
            <small style={{ color: '#64748b' }}>
              {produtosSelecionadosIds.size} produto(s) selecionado(s) para simular
              {produtosSelecionadosBase.length ? `: ${produtosSelecionadosBase.map((item) => item.codigo).join(', ')}` : ''}.
            </small>
          </div>

          <div className="sim-actions" style={{ marginTop: 12 }}>
            <button className="primary" onClick={onMapearOrigensComEstoque} disabled={mapeandoOrigensComEstoque || carregandoCoberturaProduto}>
              {mapeandoOrigensComEstoque ? 'Mapeando origens...' : '1. Mapear origens com estoque'}
            </button>
            <button className="sim-tab" onClick={() => { setOrigensEstoqueProduto([]); setResultadoProduto([]); onMapearCoberturaProduto(); }} disabled={mapeandoOrigensComEstoque || carregandoCoberturaProduto}>
              Ignorar estoque: mapear transportadoras de todas as origens
            </button>
          </div>
          {erroCoberturaProduto ? <div className="sim-alert error">{erroCoberturaProduto}</div> : null}

          {origensEstoqueProduto.length > 0 && (
            <div className="sim-cobertura-box" style={{ marginTop: 16 }}>
              <div className="sim-resultado-topo compact-top">
                <strong>{origensEstoqueProduto.length} origem(ns) com estoque ≥ {quantidadeProduto}</strong>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="sim-tab" type="button" onClick={() => setOrigensEstoqueSelecionadas(new Set(origensEstoqueProduto.map((item) => item.chave)))}>Selecionar todas</button>
                  <button className="sim-tab" type="button" onClick={() => setOrigensEstoqueSelecionadas(new Set())}>Limpar seleção</button>
                </div>
              </div>
              <div className="tracking-prazos-table-wrap" style={{ maxHeight: 280, overflowY: 'auto' }}>
                <table>
                  <thead><tr><th></th><th>Origem</th><th>Centros</th><th>Estoque</th></tr></thead>
                  <tbody>
                    {origensEstoqueProduto.map((item) => (
                      <tr key={item.chave}>
                        <td><input type="checkbox" checked={origensEstoqueSelecionadas.has(item.chave)} onChange={() => alternarOrigemEstoqueSelecionada(item.chave)} /></td>
                        <td>{item.cidade}</td>
                        <td>{item.centros.join(', ')}</td>
                        <td>{Number(item.quantidade).toLocaleString('pt-BR')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="sim-actions" style={{ marginTop: 12 }}>
                <button className="primary" onClick={onBuscarTransportadorasOrigensEstoque} disabled={carregandoCoberturaProduto || !origensEstoqueSelecionadas.size}>
                  {carregandoCoberturaProduto ? 'Buscando transportadoras...' : '2. Buscar transportadoras dessas origens para o destino'}
                </button>
              </div>
            </div>
          )}

          {coberturaProduto.length > 0 && (
            <div className="sim-cobertura-box" style={{ marginTop: 16 }}>
              <div className="sim-resultado-topo compact-top">
                <strong>{coberturaProduto.length} opção(ões) de transportadora/origem encontradas para esse destino</strong>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="sim-tab" type="button" onClick={() => setOrigensSelecionadasProduto(new Set(coberturaProduto.map((item) => item.origemId)))}>Selecionar todas</button>
                  <button className="sim-tab" type="button" onClick={() => setOrigensSelecionadasProduto(new Set())}>Limpar seleção</button>
                </div>
              </div>
              <div className="tracking-prazos-table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
                <table>
                  <thead><tr><th></th><th>Transportadora</th><th>Origem</th><th>Canal</th><th>Prazo</th></tr></thead>
                  <tbody>
                    {coberturaProduto.map((item) => (
                      <tr key={item.origemId}>
                        <td><input type="checkbox" checked={origensSelecionadasProduto.has(item.origemId)} onChange={() => alternarOrigemSelecionadaProduto(item.origemId)} /></td>
                        <td>{item.transportadora}</td>
                        <td>{item.origem}</td>
                        <td>{item.canal}</td>
                        <td>{item.prazo == null ? '-' : `${item.prazo} dia(s)`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="sim-actions" style={{ marginTop: 12 }}>
                <label className="sim-flag">
                  <input type="checkbox" checked={usarPrazoProduto} onChange={(e) => setUsarPrazoProduto(e.target.checked)} />
                  Usar preço e prazo para ordenar (desmarque para ordenar só por preço)
                </label>
                <label className="sim-flag">
                  <input type="checkbox" checked={somenteComEstoque} onChange={(e) => setSomenteComEstoque(e.target.checked)} />
                  Simular apenas produtos selecionados com estoque disponível
                </label>
                <button className="primary" onClick={onSimularProduto} disabled={carregandoSimulacao}>{carregandoSimulacao ? "Simulando..." : "3. Simular selecionadas"}</button>
              </div>
              {erroSimulacao ? <div className="sim-alert error">{erroSimulacao}</div> : null}
            </div>
          )}
          {resultadoProduto.map((grupo) => (
            <div key={grupo.produto.id} style={{ marginTop: 20 }}>
              <h3 style={{ margin: '0 0 8px' }}>{grupo.produto.codigo} - {grupo.produto.nome}</h3>
              <div className="sim-resultados">
                {grupo.resultados.map((item, idx) => <ResultadoCard key={`${item.transportadora}-${idx}`} item={item} />)}
                {!grupo.resultados.length ? <p className="empty">Nenhuma transportadora calculou frete para esse produto nas origens selecionadas.</p> : null}
              </div>
            </div>
          ))}
        </section>
      )}

      {aba === 'transportadora' && (
        <section className="sim-card">
          <div className="sim-resultado-topo compact-top">
            <h2 style={{ margin: 0 }}>Simulação por transportadora</h2>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}><button className="sim-tab" type="button" onClick={exportarSimulacaoTransportadora}>Exportar relatório</button></div>
          </div>
          <div className="sim-form-grid sim-grid-6">
            <label>Transportadora
              <ComboBuscavel
                value={transportadora}
                opcoes={transportadorasPorCanalTransportadora}
                placeholder="Digite a transportadora"
                onChange={(nome) => {
                  setTransportadora(nome);
                  setOrigemTransportadora('');
                  const primeiroCanal = opcoesOnline.canaisPorTransportadora?.[nome]?.[0] || canalTransportadora || canais[0] || '';
                  if (opcoesOnline.canaisPorTransportadora?.[nome]?.length && !opcoesOnline.canaisPorTransportadora[nome].includes(canalTransportadora)) {
                    setCanalTransportadora(primeiroCanal);
                  }
                }}
              />
            </label>
            <label>Canal
              <select value={canalTransportadora} onChange={(e) => { setCanalTransportadora(e.target.value); setOrigemTransportadora(''); }}>{canais.map((item) => <option key={item}>{item}</option>)}</select>
            </label>
            <label>Origem (opcional)
              <input list="origens-transportadora-lista" value={origemTransportadora} onChange={(e) => setOrigemTransportadora(e.target.value)} placeholder="Todas ou digite a origem" />
              <datalist id="origens-transportadora-lista">
                {origensTransportadora.map((item) => <option key={item} value={item} />)}
              </datalist>
            </label>
            <label>Destino opcional (cidade, CEP ou IBGE)
              <input disabled={modoLista} list="destinos-lista-transportadora" value={destinoTransportadora} onChange={(e) => setDestinoTransportadora(e.target.value)} placeholder="Digite cidade, IBGE ou CEP" />
              <datalist id="destinos-lista-transportadora">
                {todosDestinosComCidade.map((item) => (
                  <option key={item.ibge} value={item.cidade && item.uf ? `${item.cidade}/${item.uf} · ${item.ibge}` : item.ibge}>
                    {item.ibge}
                  </option>
                ))}
              </datalist>
              {destinoTransportadoraIdentificado && <small style={{ color: '#64748b' }}>Destino identificado: {destinoTransportadoraIdentificado}</small>}
            </label>
            <label>Peso
              <input value={pesoTransportadora} onChange={(e) => setPesoTransportadora(e.target.value)} placeholder="Ex: 150" />
            </label>
            <label>Valor NF (opcional)
              <input value={nfTransportadora} onChange={(e) => setNfTransportadora(e.target.value)} placeholder="Se vazio, usa a grade" />
            </label>
          </div>
          <div className="sim-inline-tools">
            <label className="sim-flag">
              <input type="checkbox" checked={modoLista} onChange={(e) => setModoLista(e.target.checked)} />
              Simulação em massa por lista de CEP/IBGE
            </label>
            <label className="sim-flag">
              <input type="checkbox" checked={incluirNegociacoesTransportadora} onChange={(e) => setIncluirNegociacoesTransportadora(e.target.checked)} />
              Incluir tabelas em negociação liberadas
            </label>
            {modoLista && (
              <div className="sim-lista-box" style={{ marginTop: 12 }}>
                <label>Lista de cidades, CEPs ou IBGEs
                  <textarea value={listaCodigos} onChange={(e) => setListaCodigos(e.target.value)} placeholder={"São Paulo/SP\n3506003\n88300000"} />
                </label>
              </div>
            )}
          </div>
          <div className="sim-actions"><button className="primary" onClick={onSimularTransportadora} disabled={carregandoSimulacao}>{carregandoSimulacao ? "Simulando..." : "Simular transportadora"}</button></div>
          <div className="sim-resultados">{resultadoTransportadora.map((item, idx) => <ResultadoCard key={`${item.transportadora}-${item.ibgeDestino}-${idx}`} item={item} />)}</div>
        </section>
      )}

      {aba === 'analise' && (
        <section className="sim-card">
          <div className="sim-resultado-topo compact-top">
            <h2 style={{ margin: 0 }}>Análise de transportadora</h2>
            <button className="sim-tab" type="button" onClick={exportarAnalise}>Exportar relatório</button>
          </div>
          <div className="sim-form-grid sim-grid-5">
            <label>Transportadora
              <ComboBuscavel
                value={transportadoraAnalise}
                opcoes={transportadorasPorCanalAnalise}
                placeholder="Digite a transportadora"
                onChange={(v) => { setTransportadoraAnalise(v); setOrigemAnalise(''); }}
              />
              {!transportadorasPorCanalAnalise.length ? <small>Nenhuma transportadora cadastrada neste canal.</small> : null}
            </label>
            <label>Canal
              <select value={canalAnalise} onChange={(e) => { setCanalAnalise(e.target.value); setOrigemAnalise(''); }}>{canais.map((item) => <option key={item}>{item}</option>)}</select>
            </label>
            <label>Origem
              <input list="origens-analise-lista" value={origemAnalise} onChange={(e) => setOrigemAnalise(e.target.value)} placeholder={incluirNegociacoesAnalise ? 'Opcional (usa a origem da negociação)' : 'Obrigatório para B2C grande'} />
              <datalist id="origens-analise-lista">
                {origensAnaliseDisponiveis.map((item) => <option key={item} value={item} />)}
              </datalist>
              <small style={{ color: '#64748b' }}>Quebre por origem: Itajaí, Itupeva, Campo Grande...</small>
            </label>
            <label>UF destino
              <select value={ufAnalise} onChange={(e) => setUfAnalise(e.target.value)}>
                {UF_OPTIONS.map((item) => <option key={item} value={item}>{item || 'Todas'}</option>)}
              </select>
            </label>
            <label className="sim-flag" style={{ justifyContent: 'end' }}>
              <input type="checkbox" checked={incluirNegociacoesAnalise} onChange={(e) => setIncluirNegociacoesAnalise(e.target.checked)} />
              Incluir negociações
            </label>
            <div className="sim-actions" style={{ alignItems: 'flex-end' }}><button className="primary" onClick={onSimularGrade} disabled={carregandoSimulacao || processamentoUi.ativo}>{carregandoSimulacao || processamentoUi.ativo ? "Processando..." : "Gerar relatório"}</button></div>
          </div>
          {resultadoAnalise && (
            <div className="sim-cobertura-box">
              <div className="sim-alert info">
                Filtros aplicados: <strong>{transportadoraAnalise}</strong> · Canal: <strong>{canalAnalise}</strong> · Origem: <strong>{origemAnalise}</strong>{ufAnalise ? ` · UF destino: ${ufAnalise}` : ''}
              </div>
              <div className="sim-analise-resumo">
                <div><span>Rotas avaliadas</span><strong>{resultadoAnalise.rotasAvaliadas}</strong></div>
                <div><span>Vitórias</span><strong>{resultadoAnalise.vitorias}</strong></div>
                <div><span>Aderência</span><strong>{formatPercent(resultadoAnalise.aderencia)}</strong></div>
                <div><span>Saving potencial</span><strong>{formatMoney(resultadoAnalise.saving)}</strong></div>
                <div><span>Prazo médio</span><strong>{resultadoAnalise.prazoMedio.toFixed(1)} dia(s)</strong></div>
                <div><span>Frete médio</span><strong>{formatMoney(resultadoAnalise.freteMedio)}</strong></div>
              </div>
              <div className="sim-grid-2" style={{ display: 'grid', gap: 16 }}>
                <div className="sim-parametros-box"><div className="sim-parametros-header"><div><strong>Desempenho por UF</strong><p>Onde a transportadora fica mais competitiva.</p></div></div><div style={{ marginTop: 12 }}><GraficoUf itens={resultadoAnalise.porUf} /></div></div>
                <div className="sim-parametros-box"><div className="sim-parametros-header"><div><strong>Leitura do relatório</strong><p>Base para devolutiva, reunião ou negociação.</p></div></div><div style={{ display: 'grid', gap: 8, marginTop: 12 }}><div>Total de linhas geradas: <strong>{resultadoAnalise.detalhes.length}</strong></div><div>Vitórias na grade: <strong>{resultadoAnalise.vitorias}</strong></div><div>Rotas fora do 1º lugar: <strong>{resultadoAnalise.rotasAvaliadas - resultadoAnalise.vitorias}</strong></div><div>Melhor uso: <strong>comparar aderência, prazo e necessidade de redução.</strong></div></div></div>
              </div>
              <div className="sim-resultados">{resultadoAnalise.detalhes.slice(0, 30).map((item, idx) => <ResultadoCard key={`${item.transportadora}-${idx}`} item={item} />)}</div>
            </div>
          )}
        </section>
      )}


      {aba === 'origem' && (
        <section className="sim-card">
          <div className="sim-resultado-topo compact-top">
            <h2 style={{ margin: 0 }}>Análise por origem</h2>
            <button className="sim-tab" type="button" onClick={exportarAnaliseOrigem} disabled={!resultadoOrigem?.tabela}>Exportar laudo</button>
          </div>

          <div className="sim-form-grid sim-grid-6">
            <label>Canal
              <select value={canalOrigem} onChange={(e) => { setCanalOrigem(e.target.value); setOrigemOrigem(''); }}>
                {canais.map((item) => <option key={item}>{item}</option>)}
              </select>
            </label>
            <label>Origem
              <input
                value={origemOrigem}
                onChange={(e) => setOrigemOrigem(e.target.value)}
                placeholder="Digite a origem"
                list="origens-origem-lista"
              />
              <datalist id="origens-origem-lista">
                {origensOrigemDisponiveis.map((item) => <option key={item} value={item} />)}
              </datalist>
              {origemOrigem && <small style={{ color: '#64748b' }}>Busca por: {origemOrigem}</small>}
            </label>
            <label>UF destino
              <select value={ufDestinoOrigem} onChange={(e) => setUfDestinoOrigem(e.target.value)}>
                {UF_OPTIONS.map((item) => <option key={item} value={item}>{item || 'Todas'}</option>)}
              </select>
            </label>
            <label>Início realizado
              <input type="date" value={inicioOrigem} onChange={(e) => setInicioOrigem(e.target.value)} />
            </label>
            <label>Fim realizado
              <input type="date" value={fimOrigem} onChange={(e) => setFimOrigem(e.target.value)} />
            </label>
            <label className="sim-flag" style={{ justifyContent: 'end' }}>
              <input type="checkbox" checked={usarRealizadoOrigem} onChange={(e) => setUsarRealizadoOrigem(e.target.checked)} />
              Usar CT-e Online (Supabase)
            </label>
            <label className="sim-flag" style={{ justifyContent: 'end' }}>
              <input type="checkbox" checked={incluirNegociacoesOrigem} onChange={(e) => setIncluirNegociacoesOrigem(e.target.checked)} />
              Incluir negociações
            </label>
          </div>

          <div className="sim-actions"><button className="primary" onClick={onAnalisarOrigem} disabled={carregandoSimulacao || processamentoUi.ativo}>{carregandoSimulacao || processamentoUi.ativo ? 'Processando...' : 'Gerar laudo da origem'}</button></div>

          {resultadoOrigem?.tabela && (
            <div className="sim-cobertura-box">
              <div className="sim-alert info">
                Origem: <strong>{resultadoOrigem.filtros.origem}</strong> · Canal: <strong>{resultadoOrigem.filtros.canal}</strong>{resultadoOrigem.filtros.ufDestino ? ` · UF destino: ${resultadoOrigem.filtros.ufDestino}` : ''}
              </div>

              <div className="sim-analise-resumo">
                <div><span>Cenários tabela</span><strong>{resultadoOrigem.tabela.cenariosAvaliados}</strong></div>
                <div><span>Destinos cobertos</span><strong>{resultadoOrigem.tabela.destinosCobertos}</strong></div>
                <div><span>Rotas com 1 transp.</span><strong>{resultadoOrigem.tabela.rotasComUmaTransportadora}</strong></div>
                <div><span>Saving vs 2º menor</span><strong>{formatMoney(resultadoOrigem.tabela.savingVsSegundo)}</strong></div>
                <div><span>Frete médio ganhador</span><strong>{formatMoney(resultadoOrigem.tabela.freteMedioVencedor)}</strong></div>
                <div><span>Realizado local</span><strong>{resultadoOrigem.realizado ? `${resultadoOrigem.realizado.ctes} CT-es` : 'Não usado'}</strong></div>
              </div>

              {resultadoOrigem.realizado && (
                <div className="sim-analise-resumo">
                  <div><span>Frete realizado</span><strong>{formatMoney(resultadoOrigem.realizado.freteRealizado)}</strong></div>
                  <div><span>Frete se fosse ganhador</span><strong>{formatMoney(resultadoOrigem.realizado.freteGanhadorTotal)}</strong></div>
                  <div><span>Diferença potencial</span><strong>{formatMoney(resultadoOrigem.realizado.diferencaPotencialTotal)}</strong></div>
                  <div><span>% economia potencial</span><strong>{formatPercent(resultadoOrigem.realizado.percentualSavingPotencial)}</strong></div>
                  <div><span>Acerto operacional</span><strong>{formatPercent(resultadoOrigem.realizado.aderenciaRealizada)}</strong></div>
                  <div><span>Sem tabela no realizado</span><strong>{resultadoOrigem.realizado.semTabela}</strong></div>
                  <div><span>Destinos sem cobertura</span><strong>{resultadoOrigem.realizado.destinosSemTabela}</strong></div>
                  <div><span>Destinos com 1 opção</span><strong>{resultadoOrigem.realizado.destinosUmaOpcao}</strong></div>
                </div>
              )}

              <div className="sim-grid-2" style={{ display: 'grid', gap: 16 }}>
                <div className="sim-parametros-box">
                  <div className="sim-parametros-header"><div><strong>Potencial por grade</strong><p>Quem ganha mais rotas/faixas simuladas da origem. Esta visão não representa volume real carregado.</p></div></div>
                  <div className="sim-analise-tabela-wrap" style={{ marginTop: 12 }}>
                    <table className="sim-analise-tabela">
                      <thead><tr><th>Transportadora</th><th>Rotas/faixas ganhas</th><th>Aderência</th><th>Frete médio</th><th>Prazo</th></tr></thead>
                      <tbody>
                        {(resultadoOrigem.tabela.porTransportadora || []).slice(0, 20).map((item) => (
                          <tr key={item.transportadora}>
                            <td><strong>{item.transportadora}</strong></td>
                            <td>{item.vitorias}</td>
                            <td>{formatPercent(item.aderencia)}</td>
                            <td>{formatMoney(item.freteMedio)}</td>
                            <td>{item.prazoMedio.toFixed(1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="sim-parametros-box">
                  <div className="sim-parametros-header"><div><strong>Quem carrega no realizado</strong><p>Participação real da origem, vindo da base local.</p></div></div>
                  <div className="sim-analise-tabela-wrap" style={{ marginTop: 12 }}>
                    <table className="sim-analise-tabela">
                      <thead><tr><th>Transportadora</th><th>CT-es</th><th>% CT-es</th><th>Frete</th><th>% Frete</th></tr></thead>
                      <tbody>
                        {((resultadoOrigem.realizado?.porTransportadora || []).slice(0, 20)).map((item) => (
                          <tr key={item.transportadora}>
                            <td><strong>{item.transportadora}</strong></td>
                            <td>{item.ctes}</td>
                            <td>{formatPercent(item.pctCtes)}</td>
                            <td>{formatMoney(item.frete)}</td>
                            <td>{formatPercent(item.pctFrete)}</td>
                          </tr>
                        ))}
                        {!resultadoOrigem.realizado && <tr><td colSpan="5">Ative “Usar CT-e Online (Supabase)” para ver a volumetria carregada.</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {resultadoOrigem.realizado && (
                <div className="sim-parametros-box">
                  <div className="sim-parametros-header">
                    <div>
                      <strong>Simulação sobre realizado local</strong>
                      <p>Usa peso e valor NF do realizado, mas volumes e cubagem vêm obrigatoriamente do Tracking. CT-es sem vínculo com Tracking ficam com volume/cubagem zerados para não contaminar capacidade e cálculo.</p>
                    </div>
                  </div>
                  <div className="sim-analise-tabela-wrap" style={{ marginTop: 12 }}>
                    <table className="sim-analise-tabela">
                      <thead>
                        <tr>
                          <th>Transportadora</th>
                          <th>CT-es concorreu</th>
                          <th>CT-es ganharia</th>
                          <th>% ganharia</th>
                          <th>CT-es carregou</th>
                          <th>% carregou</th>
                          <th>Acerto operacional</th>
                          <th>Frete realizado</th>
                          <th>Frete melhor</th>
                          <th>Dif. potencial</th>
                          <th>Detalhes</th>
                        </tr>
                      </thead>
                      <tbody>
                        {((resultadoOrigem.realizado?.simulacaoPorTransportadora || []).slice(0, 30)).map((item) => {
                          const aberto = detalheOrigemAberto === item.transportadora;
                          const exemplos = aberto
                            ? ((item.exemplosCarregadas || []).length ? item.exemplosCarregadas : item.exemplosGanharia || [])
                            : [];
                          return (
                            <React.Fragment key={item.transportadora}>
                              <tr>
                                <td><strong>{item.transportadora}</strong></td>
                                <td>{item.ctesConcorreu}</td>
                                <td>{item.ctesGanharia}</td>
                                <td>{formatPercent(item.pctGanharia)}</td>
                                <td>{item.ctesCarregou}</td>
                                <td>{formatPercent(item.pctCarregou)}</td>
                                <td>{formatPercent(item.acertoOperacional)}</td>
                                <td>{formatMoney(item.freteRealizado)}</td>
                                <td>{formatMoney(item.freteMelhorParaCargasCarregadas)}</td>
                                <td>{formatMoney(item.diferencaPotencial)}</td>
                                <td>
                                  <button
                                    className="sim-tab"
                                    type="button"
                                    onClick={() => setDetalheOrigemAberto(aberto ? '' : item.transportadora)}
                                    disabled={!(item.exemplosCarregadas?.length || item.exemplosGanharia?.length)}
                                  >
                                    {aberto ? 'Fechar' : 'Ver 10 casos'}
                                  </button>
                                </td>
                              </tr>
                              {aberto && (
                                <tr>
                                  <td colSpan="11" style={{ background: '#f8fafc' }}>
                                    <div style={{ display: 'grid', gap: 10 }}>
                                      <div style={{ fontSize: 13 }}>
                                        <strong>Como ler a Dif. potencial:</strong> soma do frete realizado nos CT-es carregados pela transportadora menos o melhor frete simulado para esses mesmos CT-es. Se ficar positivo, existia saving potencial; se ficar negativo, o realizado estava abaixo da melhor tabela encontrada.
                                      </div>
                                      <div className="sim-analise-tabela-wrap">
                                        <table className="sim-analise-tabela">
                                          <thead>
                                            <tr>
                                              <th>CT-e</th>
                                              <th>Destino</th>
                                              <th>Real</th>
                                              <th>Frete realizado</th>
                                              <th>Melhor tabela</th>
                                              <th>Frete melhor</th>
                                              <th>Diferença</th>
                                              <th>Tabela da transp.</th>
                                              <th>Concorrentes</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {exemplos.slice(0, 10).map((exemplo, idx) => (
                                              <tr key={`${exemplo.cte}-${idx}`}>
                                                <td>{exemplo.cte || '-'}</td>
                                                <td>{exemplo.destino}/{exemplo.ufDestino}</td>
                                                <td>{exemplo.transportadoraReal}</td>
                                                <td>{formatMoney(exemplo.freteRealizado)}</td>
                                                <td>{exemplo.vencedor || '-'}</td>
                                                <td>{formatMoney(exemplo.freteMelhor)}</td>
                                                <td className={exemplo.diferencaPotencial > 0 ? 'positivo' : exemplo.diferencaPotencial < 0 ? 'negativo' : ''}>{formatMoney(exemplo.diferencaPotencial)}</td>
                                                <td>{exemplo.freteTabela ? formatMoney(exemplo.freteTabela) : '-'}</td>
                                                <td>{exemplo.concorrentes}</td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="sim-grid-2" style={{ display: 'grid', gap: 16 }}>
                <div className="sim-parametros-box">
                  <div className="sim-parametros-header"><div><strong>Buracos e rotas sensíveis</strong><p>Sem cobertura = 0 transportadoras com tabela. Baixa concorrência = 1 transportadora. Concorrência limitada = 2 transportadoras.</p></div></div>
                  <div className="sim-cobertura-lista">
                    {((resultadoOrigem.realizado?.destinosCriticos || resultadoOrigem.tabela.rotasCriticas || []).slice(0, 60)).map((item, idx) => (
                      <div key={`${item.ibgeDestino || item.ibge}-${idx}`}>
                        {(item.origem || resultadoOrigem.filtros.origem)} → {item.cidadeDestino || item.destino || `IBGE ${item.ibgeDestino || item.ibge}`}/{item.ufDestino || item.uf} · {item.statusCobertura || 'Baixa concorrência'} · {(item.concorrentesTabela || item.transportadoras || []).join(', ') || 'Sem tabela'}
                      </div>
                    ))}
                    {resultadoOrigem.realizado && !resultadoOrigem.realizado.destinosCriticos?.length && <div>Nenhum destino crítico no realizado filtrado.</div>}
                    {!resultadoOrigem.realizado && !resultadoOrigem.tabela.rotasCriticas?.length && <div>Nenhuma rota com apenas uma transportadora encontrada nos filtros.</div>}
                  </div>
                </div>
                <div className="sim-parametros-box">
                  <div className="sim-parametros-header"><div><strong>Maiores oportunidades no realizado</strong><p>CT-es onde a tabela simulada indica menor preço que o frete realizado. A simulação considera cubagem real ou cubagem da faixa da grade.</p></div></div>
                  <div className="sim-cobertura-lista">
                    {(resultadoOrigem.realizado?.simulacoes || []).slice(0, 60).map((item, idx) => (
                      <div key={`${item.cte}-${idx}`}>{item.destino}/{item.uf} · Real: {item.transportadoraReal} {formatMoney(item.freteRealizado)} · Melhor: {item.vencedor} {formatMoney(item.freteVencedor)} · Dif.: {formatMoney(item.saving)}</div>
                    ))}
                    {resultadoOrigem.realizado && !resultadoOrigem.realizado.simulacoes?.length && <div>Não houve oportunidade simulada com a base realizada filtrada.</div>}
                    {!resultadoOrigem.realizado && <div>Ative a base realizada para listar oportunidades por CT-e.</div>}
                  </div>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {aba === 'realizado' && (
        <div className="sim-card">
          <div className="sim-resultado-topo compact-top">
            <div>
              <h2 style={{ margin: 0 }}>{modoTabelaVsTabela ? 'Análise de tabela (realizado)' : 'Simulador do realizado'}</h2>
              <p>
                {modoTabelaVsTabela
                  ? 'Usa só peso, cubagem, origem e destino dos CT-es do período (o frete pago e a transportadora que carregou são ignorados). Todas as tabelas são recalculadas e competem entre si; laudos e negociação funcionam como no simulador do realizado.'
                  : 'Simule uma tabela sobre os CT-es realizados para medir projeção de faturamento, saving, rotas perdidas e redução necessária por rota.'}
              </p>
              {modoTabelaVsTabela && (
                <details style={{ marginTop: 6 }}>
                  <summary style={{ cursor: 'pointer', fontWeight: 700 }}>
                    Tirar transportadoras da disputa{transportadorasForaDisputa.length ? ` (${transportadorasForaDisputa.length} fora)` : ''}
                  </summary>
                  <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid #cbd5e1', borderRadius: 8, padding: 8, marginTop: 4, background: '#fff' }}>
                    {transportadorasForaDisputa.length > 0 && (
                      <button type="button" className="sim-tab" style={{ marginBottom: 6 }} onClick={() => setTransportadorasForaDisputa([])}>Limpar exclusões</button>
                    )}
                    {todasTransportadorasDisponiveis.map((nome) => (
                      <label key={nome} style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '2px 0' }}>
                        <input
                          type="checkbox"
                          checked={transportadorasForaDisputa.includes(nome)}
                          onChange={(e) => setTransportadorasForaDisputa((atual) => (e.target.checked ? [...atual, nome] : atual.filter((item) => item !== nome)))}
                        />
                        {nome}
                      </label>
                    ))}
                  </div>
                  <small style={{ color: '#64748b' }}>Marcadas somem da simulação (a transportadora analisada nunca é removida) e o ranking sobe. A simulação roda de novo sozinha ao marcar/desmarcar.</small>
                </details>
              )}
              {modoTabelaVsTabela && (
                <label className="sim-flag" style={{ marginTop: 6 }}>
                  <input type="checkbox" checked={considerarRealizadoNaAnalise} onChange={(e) => setConsiderarRealizadoNaAnalise(e.target.checked)} />
                  Considerar também o frete realizado (ganhar só conta se ficar 1º entre as tabelas e abaixo do pago). Desligado = só entre tabelas. Simule de novo após trocar.
                </label>
              )}
            </div>
            <button className="sim-tab" type="button"
              onClick={() => exportarLaudoAjusteRotaFaixaTransportador({ incluirSavingGerencial: false })}
              disabled={!resultadoRealizado?.rotasCotacao?.length}
              title="Laudo para negociar reducao por rota/cotacao com a transportadora — cobre 100% dos CT-es do periodo"
              style={{ background: '#eef2ff', color: '#3730a3', border: '1px solid #c7d2fe' }}>
              Ajuste por rota transportador
            </button>
            <button className="sim-tab" type="button"
              onClick={() => exportarLaudoAjusteRotaFaixaTransportador({ incluirSavingGerencial: true })}
              disabled={!resultadoRealizado?.rotasCotacao?.length}
              title="Laudo interno com saving mensal e anual para gerencia/diretoria"
              style={{ background: '#dcfce7', color: '#15803d', border: '1px solid #86efac' }}>
              Ajuste por rota gerencia
            </button>
            <button className="sim-tab" type="button"
              onClick={() => exportarExcelAjusteRotaFaixaTransportador({ incluirSavingGerencial: false })}
              disabled={!resultadoRealizado?.rotasCotacao?.length}
              title="Mesmo laudo de ajuste por rota, em Excel (resumo, rota e amostra de ajustes do motor)"
              style={{ background: '#eef2ff', color: '#3730a3', border: '1px solid #c7d2fe' }}>
              📥 Ajuste por rota (Excel)
            </button>
            <button className="sim-tab" type="button"
              onClick={() => exportarExcelAjusteRotaFaixaTransportador({ incluirSavingGerencial: true })}
              disabled={!resultadoRealizado?.rotasCotacao?.length}
              title="Excel interno com saving mensal e anual para gerencia/diretoria"
              style={{ background: '#dcfce7', color: '#15803d', border: '1px solid #86efac' }}>
              Ajuste por rota Excel gerencia
            </button>
            <button className="sim-tab" type="button"
              onClick={gerarTabelaSugeridaAderencia}
              disabled={!resultadoRealizado?.rotasCotacao?.length || !negociacaoSelecionadaRealizado?.id}
              title="Gera o laudo de projecao no mesmo padrao do ajuste por rota e a tabela sugerida complementar"
              style={{ background: '#fff7ed', color: '#c2410c', border: '1px solid #fdba74' }}>
              Gerar laudo projetado + tabela
            </button>
            <button className="sim-tab" type="button"
              onClick={salvarResultadoNegociacaoRealizado}
              disabled={!resultadoRealizado?.ctesAnalisados || !resultadoRealizado?.negociacaoId || salvandoResultadoNegociacao}
              title={resultadoRealizado?.negociacaoLabel
                ? `Salva tudo em ${resultadoRealizado.negociacaoLabel}: resultado, laudos e a simulação completa (CT-es e rotas)`
                : 'O resultado precisa ser gerado a partir de uma tabela em negociação'}
              style={{ background: '#fef3c7', color: '#b45309', border: '1px solid #fcd34d' }}>
              {salvandoResultadoNegociacao ? 'Salvando...' : '💾 Salvar na negociação'}
            </button>
            {resultadoRealizado?.negociacaoId ? (
              <button className="sim-tab" type="button"
                onClick={abrirSaidaTransportadoraDaNegociacao}
                disabled={!resultadoRealizado?.ctesAnalisados}
                title="Abre a Simular Saída de Transportadora numa nova aba, com este período, canal, transportadora e a tabela em negociação já marcados: impacto de aceitar o reajuste x impacto de trocar a transportadora"
                style={{ background: '#e0f2fe', color: '#0369a1', border: '1px solid #7dd3fc' }}>
                🚪 Simular saída da transportadora
              </button>
            ) : null}
            {!resultadoRealizado?.negociacaoId ? (
              <button className="sim-tab" type="button"
                onClick={abrirRevisaoCompetitividadeNegociacao}
                disabled={!resultadoRealizado?.ctesAnalisados || salvandoResultadoNegociacao}
                title="Cria uma revisão de competitividade em Negociações usando a tabela oficial e este diagnóstico como base inicial"
                style={{ background: '#ede9fe', color: '#6d28d9', border: '1px solid #c4b5fd' }}>
                {salvandoResultadoNegociacao ? 'Criando revisão...' : 'Abrir revisão em Negociações'}
              </button>
            ) : null}
          </div>
          {resultadoRealizado?.negociacaoId && (
            <div className="sim-alert info" style={{ marginTop: 10 }}>
              <strong>Destino do salvamento:</strong>{' '}
              {resultadoRealizado.negociacaoLabel || resultadoRealizado.negociacaoNome || resultadoRealizado.negociacaoId}.
              O resultado será salvo na negociação usada quando a base foi buscada e simulada.
            </div>
          )}

          <div className="sim-form-grid sim-grid-5">
            <label>
              Transportadora / tabela
              <select
                value={transportadoraRealizado}
                onChange={(event) => { setTransportadoraRealizado(event.target.value); setOrigemRealizado(''); setOrigensRealizadoMarcadas([]); setNomesRealizadoParaComparar([]); setBuscaNomeRealizadoComparacao(''); }}
                title={transportadoraRealizado}
                style={{ maxWidth: '100%', textOverflow: 'ellipsis' }}
              >
                <option value="">Selecione</option>
                {transportadorasPorCanalRealizado.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
              </select>
              {carregandoBaseOficialRealizado && (
                <small style={{ color: '#64748b' }}>Carregando origens e UFs atendidas pela tabela...</small>
              )}
              {isReajusteRealizadoSelecionado && (
                <small style={{ color: '#b45309', fontWeight: 700 }}>Reajuste: filtra o realizado por {transportadoraBaseReajusteRealizado || 'transportadora base'}.</small>
              )}
            </label>
            {isReajusteRealizadoSelecionado && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <strong style={{ color: 'var(--text)' }}>Localizar nome no realizado para comparação</strong>
                <small style={{ color: '#64748b' }}>A seleção vale somente para esta simulação e não é salva na base.</small>
                {opcoesBiRealizado.transportadoras.length ? (
                  <>
                    <input
                      value={buscaNomeRealizadoComparacao}
                      onChange={(event) => setBuscaNomeRealizadoComparacao(event.target.value)}
                      placeholder="Digite para localizar o nome no realizado..."
                      autoComplete="off"
                    />
                    <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid #cbd5e1', borderRadius: 8, background: '#fff' }}>
                      {opcoesBiRealizado.transportadoras
                        .filter(({ nome }) => !buscaNomeRealizadoComparacao.trim() || nome.toLowerCase().includes(buscaNomeRealizadoComparacao.trim().toLowerCase()))
                        .slice(0, 200)
                        .map(({ nome, qtd }) => {
                          const marcado = nomesRealizadoParaComparar.includes(nome);
                          return (
                            <label key={nome} style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 8, padding: '7px 10px', fontSize: 13, cursor: 'pointer', borderBottom: '1px solid #f1f5f9', background: marcado ? '#eff6ff' : '#fff' }}>
                              <input
                                type="checkbox"
                                checked={marcado}
                                onChange={() => setNomesRealizadoParaComparar((prev) => (
                                  marcado ? prev.filter((item) => item !== nome) : [...prev, nome]
                                ))}
                              />
                              <span style={{ flex: 1, fontWeight: marcado ? 700 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nome}</span>
                              <small style={{ color: '#94a3b8' }}>{qtd.toLocaleString('pt-BR')} CT-es</small>
                            </label>
                          );
                        })}
                    </div>
                  </>
                ) : (
                  <small style={{ color: '#64748b' }}>Busque os CT-es primeiro para listar os nomes encontrados.</small>
                )}
              </div>
            )}
            <label>
              Canal
              <select value={canalRealizado} onChange={(event) => {
                setCanalRealizado(event.target.value);
                setOrigemRealizado('');
                setOrigensRealizadoMarcadas([]);
                setBaseRealizadoCarregada(null);
                setResultadoRealizado(null);
                setErroSimulacao('Canal alterado. Busque os CT-es novamente antes de simular para garantir o recorte correto.');
              }}>
                {canais.map((canal) => <option key={canal} value={canal}>{canal}</option>)}
              </select>
            </label>
            <label>
              Modo
              <select value={modoRealizado} onChange={(event) => setModoRealizado(event.target.value)}>
                <option value="malha">Usar malha da transportadora</option>
                <option value="filtros">Usar apenas filtros informados</option>
              </select>
            </label>
            <label>
              Emissão início
              <input type="date" value={inicioRealizado} onChange={(event) => setInicioRealizado(event.target.value)} />
            </label>
            <label>
              Emissão fim
              <input type="date" value={fimRealizado} onChange={(event) => setFimRealizado(event.target.value)} />
            </label>
          </div>

          <div className="sim-form-grid sim-grid-5" style={{ marginTop: 12 }}>
            <div style={{ position: 'relative' }}>
              <label style={{ display: 'grid', gap: 6 }}>
                Origem
                <input
                  list="origens-realizado-list"
                  value={origemRealizado}
                  onChange={(event) => { setOrigemRealizado(event.target.value); setOrigensRealizadoMarcadas([]); }}
                  placeholder="Opcional"
                />
                <datalist id="origens-realizado-list">
                  {origensRealizadoDisponiveis.map((origem) => <option key={origem} value={origem} />)}
                </datalist>
              </label>
              <button
                type="button"
                className="sim-tab"
                onClick={() => setOrigensRealizadoAberto((aberto) => !aberto)}
                style={{ marginTop: 6, width: '100%', justifyContent: 'space-between' }}
              >
                {origensRealizadoMarcadasValidas.length ? `${origensRealizadoMarcadasValidas.length} origem(ns) marcadas` : 'Marcar origens da malha'}
                <span>▼</span>
              </button>
              {origensRealizadoAberto && (
                <div style={{
                  position: 'absolute',
                  zIndex: 30,
                  top: '100%',
                  left: 0,
                  right: 0,
                  maxHeight: 260,
                  overflow: 'auto',
                  background: '#fff',
                  border: '1px solid #cbd5e1',
                  borderRadius: 8,
                  boxShadow: '0 12px 28px rgba(15,23,42,0.18)',
                  padding: 10,
                }}>
                  <button type="button" className="sim-tab" onClick={() => setOrigensRealizadoMarcadas([])} style={{ width: '100%', marginBottom: 8 }}>Todas / limpar marcação</button>
                  {(origensRealizadoDisponiveis || []).map((origem) => (
                    <label key={origem} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 4px', fontWeight: 600 }}>
                      <input
                        type="checkbox"
                        checked={origensRealizadoMarcadasValidas.some((item) => normalizarChaveSimulador(item) === normalizarChaveSimulador(origem))}
                        onChange={() => toggleOrigemRealizadoMarcada(origem)}
                      />
                      <span>{origem}</span>
                    </label>
                  ))}
                  {!origensRealizadoDisponiveis.length && <small style={{ color: '#64748b' }}>Sem origens carregadas para a malha selecionada.</small>}
                </div>
              )}
              {origensRealizadoMarcadasValidas.length > 0 && (
                <small style={{ color: '#64748b' }}>
                  Busca limitada a: {origensRealizadoMarcadasValidas.slice(0, 3).join(', ')}{origensRealizadoMarcadasValidas.length > 3 ? ` +${origensRealizadoMarcadasValidas.length - 3}` : ''}
                </small>
              )}
            </div>
            <label>
              Destino
              <input value={destinoRealizado} onChange={(event) => setDestinoRealizado(event.target.value)} placeholder="Cidade opcional" />
            </label>
            <label>
              UF origem
              <select value={ufOrigemRealizado} onChange={(event) => setUfOrigemRealizado(event.target.value)}>
                {UF_OPTIONS.map((uf) => <option key={uf || 'todas'} value={uf}>{uf || 'Todas'}</option>)}
              </select>
            </label>
            <div style={{ position: 'relative' }}>
              <label style={{ display: 'grid', gap: 6 }}>
                UF destino
                <button
                  type="button"
                  className="sim-tab"
                  onClick={() => setUfDestinoRealizadoAberto((aberto) => !aberto)}
                  style={{
                    width: '100%',
                    minHeight: 36,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    textAlign: 'left',
                    padding: '0.55rem 0.75rem',
                    background: '#fff',
                  }}
                >
                  <span>{ufDestinoRealizadoLabel}</span>
                  <span>{ufDestinoRealizadoAberto ? '▲' : '▼'}</span>
                </button>
              </label>

              {ufDestinoRealizadoAberto && (
                <div
                  style={{
                    position: 'absolute',
                    zIndex: 60,
                    top: 'calc(100% + 4px)',
                    left: 0,
                    right: 0,
                    maxHeight: 300,
                    overflow: 'auto',
                    background: '#fff',
                    border: '1px solid #cbd5e1',
                    borderRadius: 10,
                    boxShadow: '0 14px 34px rgba(15, 23, 42, 0.18)',
                    padding: 10,
                  }}
                >
                  <button
                    type="button"
                    onClick={() => toggleUfDestinoRealizado('')}
                    style={{
                      width: '100%',
                      border: '1px solid #cbd5e1',
                      borderRadius: 8,
                      background: !ufsDestinoFiltroRealizado.length ? '#dbeafe' : '#f8fafc',
                      color: '#0f172a',
                      padding: '7px 9px',
                      textAlign: 'left',
                      fontWeight: 700,
                      cursor: 'pointer',
                      marginBottom: 8,
                    }}
                  >
                    {!ufsDestinoFiltroRealizado.length ? '☑' : '☐'} Todas
                  </button>

                  <div style={{ display: 'grid', gap: 6 }}>
                    {(ufsDestinoRealizadoDisponiveis || []).filter(Boolean).map((uf) => {
                      const marcado = ufsDestinoFiltroRealizado.includes(uf);
                      return (
                        <button
                          key={uf}
                          type="button"
                          onClick={() => toggleUfDestinoRealizado(uf)}
                          style={{
                            width: '100%',
                            border: '1px solid #e2e8f0',
                            borderRadius: 8,
                            background: marcado ? '#e0f2fe' : '#fff',
                            color: '#0f172a',
                            padding: '7px 9px',
                            textAlign: 'left',
                            fontWeight: marcado ? 700 : 500,
                            cursor: 'pointer',
                          }}
                        >
                          {marcado ? '☑' : '☐'} {uf}
                        </button>
                      );
                    })}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 10, borderTop: '1px solid #e2e8f0', paddingTop: 8 }}>
                    <button
                      type="button"
                      className="sim-tab"
                      onClick={() => toggleUfDestinoRealizado('')}
                    >
                      Limpar UFs
                    </button>
                    <button
                      type="button"
                      className="primary"
                      onClick={() => setUfDestinoRealizadoAberto(false)}
                      style={{ padding: '0.45rem 0.9rem' }}
                    >
                      Aplicar
                    </button>
                  </div>
                </div>
              )}
            </div>
            <label>
              Limite CT-es
              <select value={limiteRealizado} onChange={(event) => setLimiteRealizado(Number(event.target.value))}>
                <option value={3000}>3.000</option>
                <option value={5000}>5.000</option>
                <option value={10000}>10.000</option>
                <option value={20000}>20.000</option>
                <option value={50000}>50.000</option>
                <option value={100000}>100.000</option>
                <option value={200000}>200.000 / mês completo</option>
              </select>
            </label>
          </div>

          <div className="sim-alert info" style={{ marginTop: 14, display: 'grid', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <div>
                <strong>Base da simulação: {baseRealizadoTracking === 'com_tracking' ? 'somente CT-es com Tracking' : 'todos os CT-es'}</strong>
                <div style={{ color: '#64748b', fontSize: '0.82rem', marginTop: 3 }}>
                  CPS LOG excluído por padrão • Concorrentes {compararConcorrentesRealizado ? 'ativos' : 'desativados'} • Negociações {incluirNegociacoesRealizado ? 'ativas' : 'desativadas'} • {statusNegociacoesRealizado}
                </div>
              </div>
              <button
                className="sim-tab"
                type="button"
                onClick={() => setOpcoesAvancadasRealizadoAberto((valor) => !valor)}
              >
                {opcoesAvancadasRealizadoAberto ? 'Recolher opções' : 'Expandir opções'}
              </button>
            </div>

            <label className="sim-flag" style={{ fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={apenasDadosCompletosRealizado}
                onChange={(event) => setApenasDadosCompletosRealizado(event.target.checked)}
              />
              Considerar apenas CT-es com dados completos (não consultar Tracking)
            </label>
            <div style={{ color: '#64748b', fontSize: '0.78rem', marginTop: -2 }}>
              Padrão: cruza o Tracking ao vivo pra completar quem falta. Marque para usar só o que já está gravado na base (mais rápido, mas depende dela estar em dia).
            </div>

            <label className="sim-flag" style={{ fontWeight: 600, marginTop: 8 }}>
              <input
                type="checkbox"
                checked={usarPesoCteRealizado}
                onChange={(event) => setUsarPesoCteRealizado(event.target.checked)}
              />
              Usar peso do CT-e (ignora cubagem)
            </label>
            <div style={{ color: '#64748b', fontSize: '0.78rem', marginTop: -2 }}>
              Marcado: usa o peso do CT-e. Desmarcado: usa a mesma regra da auditoria, o maior entre peso físico do Tracking e cubagem final do Tracking × fator da tabela.
            </div>

            {isReajusteRealizadoSelecionado && (
              <>
                <label className="sim-flag" style={{ fontWeight: 600, marginTop: 8 }}>
                  <input
                    type="checkbox"
                    checked={compararTabelaAtualReajuste}
	                    onChange={(event) => {
	                      setCompararTabelaAtualReajuste(event.target.checked);
	                      if (!event.target.checked) setUsarTabelaAtualComoBaseRealizado(false);
	                    }}
                  />
	                  Calcular tabela atual/vigente para comparar
                </label>
                <div style={{ color: '#64748b', fontSize: '0.78rem', marginTop: -2 }}>
                  Padrão: compara a tabela nova contra o valor que foi realmente cobrado no passado (pode incluir erro de cobrança). Marque para comparar tabela x tabela — recalcula o valor pela tabela atual/vigente usando os mesmos dados reais (peso, NF, rota), sem usar o valor pago como base.
                </div>
                {compararTabelaAtualReajuste && (
                  <div style={{ marginTop: 4, display: 'grid', gap: 4 }}>
                    <label className="sim-flag" style={{ fontWeight: 600 }}>
                      <input
                        type="checkbox"
                        checked={usarTabelaAtualComoBaseRealizado}
                        onChange={(event) => setUsarTabelaAtualComoBaseRealizado(event.target.checked)}
                      />
                      Usar tabela atual como base (simulado x simulado atual)
                    </label>
                    <div style={{ color: '#64748b', fontSize: '0.78rem', marginTop: -2 }}>
                      Vale apenas para CT-es da transportadora analisada. Para as demais transportadoras, o simulador continua usando o frete realizado.
                    </div>
                    <span style={{ fontWeight: 600, fontSize: '0.85rem' }}>Tabela atual/vigente (cadastrada) a usar na comparação:</span>
                    <div style={{ maxWidth: 340 }}>
                      <ComboBuscavel
                        value={tabelaAtualReajusteOverride}
                        onChange={setTabelaAtualReajusteOverride}
                        opcoes={transportadorasPorCanalRealizado}
                        placeholder={transportadoraBaseReajusteRealizado || 'Buscar transportadora (tabela oficial)'}
                      />
                    </div>
                    <div style={{ color: '#64748b', fontSize: '0.78rem' }}>
                      Deixe em branco para usar automaticamente "{transportadoraBaseReajusteRealizado || 'a transportadora do reajuste'}". Preencha só se o nome cadastrado for diferente — assim não tem risco do sistema comparar com a tabela errada.
                    </div>
                    <span style={{ fontWeight: 600, fontSize: '0.85rem', marginTop: 6 }}>Origem/cidade da tabela atual:</span>
                    <div style={{ maxWidth: 340 }}>
                      <ComboBuscavel
                        value={origemAtualReajusteOverride}
                        onChange={setOrigemAtualReajusteOverride}
                        opcoes={origensTabelaAtualReajuste}
                        placeholder="Buscar origem cadastrada"
                      />
                    </div>
                    <div style={{ color: '#64748b', fontSize: '0.78rem' }}>
                      {carregandoOrigensTabelaAtual
                        ? 'Buscando origens cadastradas...'
                        : origensTabelaAtualReajuste.length
                          ? `Escolha se a transportadora tiver mais de uma origem (${origensTabelaAtualReajuste.length} cadastrada(s)) — evita pegar a rota de outra cidade por engano. Deixe em branco pra usar a origem do próprio CT-e.`
                          : 'Nenhuma origem encontrada — confira se o nome da tabela atual acima está correto.'}
                    </div>
                  </div>
                )}
              </>
            )}

            {usarPesoCteRealizado && (
              <label className="sim-flag" style={{ marginTop: 4 }}>
                % de contingência sobre o peso:
                <input
                  type="number"
                  min="0"
                  max="500"
                  step="1"
                  value={percentualContingenciaPesoRealizado}
                  onChange={(event) => setPercentualContingenciaPesoRealizado(Number(event.target.value) || 0)}
                  style={{ width: 70, marginLeft: 8 }}
                />
                <span style={{ color: '#64748b', fontSize: '0.78rem', marginLeft: 8 }}>
                  Plano de contingência: aumenta o peso usado no cálculo em X%, pra simular o efeito que a cubagem teria enquanto ela não é validada.
                </span>
              </label>
            )}

            {opcoesAvancadasRealizadoAberto && (
              <div style={{ display: 'grid', gap: 10, paddingTop: 10, borderTop: '1px solid #cbd5e1' }}>
                <label className="sim-flag">
                  <input
                    type="checkbox"
                    checked={incluirNegociacoesRealizado}
                    onChange={(event) => {
                      const marcado = event.target.checked;
                      setIncluirNegociacoesRealizado(marcado);

                      // Só hidrata negociações como concorrentes quando a comparação estiver ativa.
                      // Evita carregar itens/taxas à toa quando concorrentes estão desativados.
                      if (marcado && compararConcorrentesRealizado && !carregandoNegociacoesSimulador) {
                        hidratarNegociacoesCanalSimulador();
                      }
                    }}
                  />
                  Incluir tabelas em negociação marcadas como “Simulação = Sim”
                </label>

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', color: '#475569' }}>
                  <span>
                    Negociações disponíveis no canal atual: <strong>{nomesNegociacaoRealizado.length}</strong>
                    {` · ${statusNegociacoesRealizado}`}
                  </span>
                  <button
                    type="button"
                    className="sim-tab"
                    onClick={carregarNegociacoesSimulador}
                    disabled={carregandoNegociacoesSimulador}
                    title="Recarrega a lista leve de negociações (sem carregar todos os itens)"
                  >
                    {carregandoNegociacoesSimulador ? 'Atualizando...' : '↻ Atualizar negociações'}
                  </button>
                </div>

                <div style={{ display: 'grid', gap: 6 }}>
                  <strong>Base da simulação</strong>
                  <label className="sim-flag">
                    <input
                      type="radio"
                      name="base-realizado-tracking"
                      checked={baseRealizadoTracking === 'com_tracking'}
                      onChange={() => setBaseRealizadoTracking('com_tracking')}
                    />
                    Somente CT-es com Tracking vinculado
                  </label>
                  <label className="sim-flag">
                    <input
                      type="radio"
                      name="base-realizado-tracking"
                      checked={baseRealizadoTracking === 'todos'}
                      onChange={() => setBaseRealizadoTracking('todos')}
                    />
                    Todos os CT-es encontrados
                  </label>
                  <small style={{ color: '#64748b' }}>
                    Recomendado: usar somente CT-es com Tracking para garantir NF, volume e cubagem reais na simulação.
                  </small>
                </div>

                <label className="sim-flag">
                  <input
                    type="checkbox"
                    checked={incluirCpsLogRealizado}
                    onChange={(event) => setIncluirCpsLogRealizado(event.target.checked)}
                  />
                  Incluir CPS LOG nesta análise
                </label>

                <label className="sim-flag">
                  <input
                    type="checkbox"
                    checked={incluirCpComercialRealizado}
                    onChange={(event) => {
                      const marcado = event.target.checked;
                      setIncluirCpComercialRealizado(marcado);
                      salvarConfiguracaoBaseCte({ incluirCpComercial: marcado });
                    }}
                  />
                  Incluir CP COMERCIAL nesta análise
                </label>

                <label className="sim-flag">
                  <input
                    type="checkbox"
                    checked={incluirTodosTomadoresRealizado}
                    onChange={(event) => setIncluirTodosTomadoresRealizado(event.target.checked)}
                  />
                  Incluir todos os tomadores (ignorar lista padrão)
                </label>


                <label className="sim-flag">
                  <input
                    type="checkbox"
                    checked={compararConcorrentesRealizado}
                    onChange={(event) => {
                      const marcado = event.target.checked;
                      setCompararConcorrentesRealizado(marcado);

                      // Se negociações já estiverem marcadas e agora ativar concorrentes,
                      // hidrata somente nesse momento as negociações do canal ativo.
                      if (marcado && incluirNegociacoesRealizado && !carregandoNegociacoesSimulador) {
                        hidratarNegociacoesCanalSimulador();
                      }
                    }}
                  />
                  Comparar com tabelas oficiais/concorrentes
                </label>

                <label className="sim-flag">
                  <input
                    type="checkbox"
                    checked={diagnosticoAusenciaAtivo}
                    onChange={(event) => setDiagnosticoAusenciaAtivo(event.target.checked)}
                  />
                  Modo diagnóstico: por que essa transportadora não ganhou?
                </label>

                <small style={{ color: '#64748b' }}>
                  Padrão recomendado: simular somente CT-es com Tracking vinculado, mantendo NF, volumes e cubagem rastreáveis. Em qualquer modo, o sistema mantém tomadores CPX, ITR e GP PNEUS, exclui EBAZAR, CPS LOG e CP COMERCIAL por padrão. Marque "Incluir todos os tomadores" quando a origem tiver CT-es de tomadores fora dessa lista (ex.: operações novas) e a simulação retornar zero por causa do filtro padrão.
                </small>
              </div>
            )}

            {erroNegociacoesSimulador ? <span style={{ color: '#dc2626' }}>{erroNegociacoesSimulador}</span> : null}
          </div>

          <div className="sim-actions" style={{ marginTop: 14, flexWrap: 'wrap', gap: 8 }}>
            <button className="primary" type="button" onClick={onBuscarCtesRealizado} disabled={buscandoCtesRealizado || !transportadoraRealizado}>
              {buscandoCtesRealizado ? 'Buscando CT-es...' : '1) Buscar CT-es'}
            </button>
            <button
              className="primary"
              type="button"
              onClick={onSimularRealizadoBase}
              disabled={carregandoSimulacao || processamentoUi.ativo || !baseRealizadoCarregada?.linhas?.length || !rowsRealizadoVisiveis.length}
              style={{ background: '#15803d' }}
              title={!baseRealizadoCarregada?.linhas?.length ? 'Busque os CT-es antes de simular' : 'Simula apenas os CT-es visíveis na tela (após filtros)'}
            >
              {carregandoSimulacao || processamentoUi.ativo
                ? 'Simulando...'
                : `${resultadoRealizado ? 'Simular novamente' : '2) Simular'}${baseRealizadoCarregada?.linhas?.length ? ` (${rowsRealizadoVisiveis.length.toLocaleString('pt-BR')} CT-es)` : ''}`}
            </button>
            <label
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', color: '#334155', padding: '6px 10px', border: '1px solid #cbd5e1', borderRadius: 8, background: dividirSimulacaoRealizado ? '#eff6ff' : '#f8fafc', cursor: 'pointer' }}
              title="Processa a simulação em parcelas de 5 dias, salvando o progresso localmente. Ao final, clique em Unificar análise. Indicado para bases muito grandes."
            >
              <input
                type="checkbox"
                checked={dividirSimulacaoRealizado}
                onChange={(event) => setDividirSimulacaoRealizado(event.target.checked)}
                disabled={carregandoSimulacao}
              />
              Dividir simulação (parcelas de 5 dias)
            </label>
            {parcelasSimulacaoInfo ? (
              <button
                className="primary"
                type="button"
                onClick={onUnificarAnaliseParcelas}
                disabled={carregandoSimulacao || !parcelasSimulacaoInfo.prontas}
                style={{ background: parcelasSimulacaoInfo.prontas ? '#7c3aed' : '#94a3b8' }}
                title={parcelasSimulacaoInfo.prontas ? 'Consolida as parcelas processadas no dossiê final' : 'Aguarde as parcelas terminarem'}
              >
                {parcelasSimulacaoInfo.prontas
                  ? 'Unificar análise'
                  : `Parcelas ${parcelasSimulacaoInfo.concluidas}/${parcelasSimulacaoInfo.total}...`}
              </button>
            ) : null}
            <button
              className="sim-tab"
              type="button"
              onClick={onAtualizarNegociacaoRealizado}
              disabled={!negociacaoSelecionadaRealizado || atualizandoNegociacaoRealizado}
              title="Recarrega os dados da negociação selecionada sem fechar a tela"
              style={{ background: '#fef3c7', color: '#b45309', border: '1px solid #fcd34d' }}
            >
              {atualizandoNegociacaoRealizado ? 'Atualizando...' : '🔄 Atualizar negociação'}
            </button>
            {baseRealizadoCarregada?.linhas?.length ? (
              <button
                className="sim-tab"
                type="button"
                onClick={() => { setBaseRealizadoCarregada(null); setResultadoRealizado(null); setOrigemRealizado(''); setOrigensRealizadoMarcadas([]); limparFiltrosBiRealizado(); }}
              >
                Limpar base
              </button>
            ) : null}
            <button className="sim-tab" type="button" onClick={() => setResultadoRealizado(null)}>
              Limpar resultado
            </button>
          </div>

          <div className="sim-alert" style={{ marginTop: 14, display: 'grid', gap: 10, background: '#f8fafc', border: '1px solid #cbd5e1' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <div>
                <strong>AnÃ¡lise mensal salva</strong>
                <div style={{ color: '#64748b', fontSize: '0.82rem' }}>
                  Use para abrir rÃ¡pido uma simulaÃ§Ã£o jÃ¡ processada. Para bases grandes, salve cada parcela com o perÃ­odo correto para consolidar depois sem se perder.
                </div>
              </div>
              <button
                className="sim-tab"
                type="button"
                onClick={atualizarAnalisesMensaisRealizado}
                disabled={carregandoAnaliseMensalRealizado}
              >
                {carregandoAnaliseMensalRealizado ? 'Buscando...' : 'Atualizar lista'}
              </button>
            </div>

            <div className="sim-form-grid" style={{ gridTemplateColumns: 'minmax(260px, 1fr) auto auto auto auto', alignItems: 'end' }}>
              <label>
                Resultado salvo
                <select value={analiseMensalRealizadoId} onChange={(event) => setAnaliseMensalRealizadoId(event.target.value)}>
                  <option value="">Selecione...</option>
                  {analisesMensaisRealizadoVisiveis.map((item) => (
                    <option key={item.id} value={item.id}>
                      {(item.competencia || 'sem mes')} - {item.periodo_inicio || 'sem inicio'} a {item.periodo_fim || 'sem fim'} - {item.transportadora || 'transportadora'} - {item.status || 'CONCLUIDA'} {item.total_parcelas > 1 ? `(${item.parcelas_concluidas}/${item.total_parcelas})` : ''} - {(item.ctes_analisados || 0).toLocaleString('pt-BR')} CT-es - {formatMoney(item.saving || 0)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="primary"
                type="button"
                onClick={carregarAnaliseMensalRealizadoSelecionada}
                disabled={carregandoAnaliseMensalRealizado || !analiseMensalRealizadoId}
                style={{ background: '#0f766e' }}
              >
                {carregandoAnaliseMensalRealizado ? 'Carregando...' : 'Carregar salva'}
              </button>
              <button
                className="sim-tab"
                type="button"
                onClick={excluirAnaliseMensalRealizadoSelecionada}
                disabled={carregandoAnaliseMensalRealizado || !analiseMensalRealizadoId}
                style={{ color: '#b91c1c', borderColor: '#fecaca', background: '#fff1f2' }}
                title="Exclui do Supabase a analise salva selecionada"
              >
                Excluir salva
              </button>
              <button
                className="primary"
                type="button"
                onClick={unificarAnalisesMensaisRealizado}
                disabled={carregandoAnaliseMensalRealizado || !analiseMensalRealizadoId}
                style={{ background: '#4338ca' }}
                title="Unifica as analises salvas da mesma transportadora, canal e origem"
              >
                Unificar salvas
              </button>
              <button
                className="primary"
                type="button"
                onClick={salvarAnaliseMensalRealizadoAtual}
                disabled={salvandoAnaliseMensalRealizado || !resultadoRealizado?.ctesAnalisados}
                style={{ background: '#7c3aed' }}
                title={!resultadoRealizado?.ctesAnalisados ? 'Simule antes de salvar' : 'Salva o resultado atual para reabrir depois sem recalcular'}
              >
                {salvandoAnaliseMensalRealizado ? 'Salvando...' : 'Salvar resultado mensal'}
              </button>
            </div>
            {feedbackAnaliseMensalRealizado ? <small style={{ color: '#475569' }}>{feedbackAnaliseMensalRealizado}</small> : null}
            {!carregandoAnaliseMensalRealizado && analisesMensaisRealizado.length > 0 && analisesMensaisRealizadoVisiveis.length === 0 ? (
              <small style={{ color: '#92400e' }}>
                Nenhuma analise salva encontrada para a negociacao selecionada.
              </small>
            ) : null}
          </div>

          <div className="sim-alert info" style={{ marginTop: 14 }}>
            <strong>Regra:</strong> por padrão, o sistema simula somente CT-es vinculados ao Tracking, garantindo NF, volumes e cubagem rastreáveis. CPS LOG fica excluído por padrão em qualquer modo e só entra quando a opção "Incluir CPS LOG nesta análise" estiver marcada. No modo “Todos os CT-es”, a simulação considera também CT-es sem Tracking. Tabelas oficiais cadastradas e tabelas em negociação ficam disponíveis separadamente na seleção. Concorrentes só são buscados quando a opção "Comparar com tabelas oficiais/concorrentes" estiver marcada.
          </div>

          {baseRealizadoCarregada?.linhas?.length ? (
            <div className="sim-alert" style={{ marginTop: 14, display: 'grid', gap: 12, background: '#f8fafc', border: '1px solid #cbd5e1' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <strong style={{ fontSize: '0.95rem' }}>🔎 Filtros (base carregada — refine antes de simular)</strong>
                <button type="button" className="sim-tab" onClick={limparFiltrosBiRealizado} style={{ fontSize: '0.8rem' }}>
                  Limpar filtros
                </button>
              </div>

              <div className="sim-analise-resumo" style={{ marginTop: 0 }}>
                <div><span>CT-es visíveis</span><strong>{resumoBaseVisivelRealizado.visiveis.toLocaleString('pt-BR')}</strong><small style={{ fontSize: '0.7em', color: '#64748b' }}>de {resumoBaseVisivelRealizado.total.toLocaleString('pt-BR')} carregados</small></div>
                <div><span>Com Tracking</span><strong>{resumoBaseVisivelRealizado.comTracking.toLocaleString('pt-BR')}</strong></div>
                <div><span>Sem Tracking</span><strong>{resumoBaseVisivelRealizado.semTracking.toLocaleString('pt-BR')}</strong></div>
                <div><span>Frete realizado (visível)</span><strong>{resumoBaseVisivelRealizado.valorFrete.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</strong></div>
                {baseRealizadoCarregada.geradoEm ? <div><span>Base carregada às</span><strong>{baseRealizadoCarregada.geradoEm}</strong></div> : null}
              </div>

              <div className="sim-form-grid sim-grid-5">
                {/* Transportadora — seleção MÚLTIPLA */}
                <div style={{ position: 'relative' }}>
                  <label style={{ display: 'grid', gap: 6 }}>
                    Transportadora (múltipla)
                    <button
                      type="button"
                      className="sim-tab"
                      onClick={() => setBiTranspRealizadoAberto((aberto) => !aberto)}
                      style={{ width: '100%', minHeight: 36, display: 'flex', alignItems: 'center', justifyContent: 'space-between', textAlign: 'left', padding: '0.55rem 0.75rem', background: '#fff' }}
                    >
                      <span>{biTransportadorasRealizado.length
                        ? `${biTransportadorasRealizado.length} selecionada(s)`
                        : (biTransportadorasExcluidasRealizado.length
                          ? (biTransportadorasExcluidasRealizado.length >= opcoesBiRealizado.transportadoras.length
                            ? 'Nenhuma selecionada'
                            : `Todas exceto ${biTransportadorasExcluidasRealizado.length}`)
                          : 'Todas')}</span>
                      <span>{biTranspRealizadoAberto ? '▲' : '▼'}</span>
                    </button>
                  </label>

                  {biTranspRealizadoAberto && (
                    <div style={{ position: 'absolute', zIndex: 60, top: 'calc(100% + 4px)', left: 0, right: 0, maxHeight: 320, overflow: 'auto', background: '#fff', border: '1px solid #cbd5e1', borderRadius: 10, boxShadow: '0 14px 34px rgba(15, 23, 42, 0.18)', padding: 10 }}>
                      <button
                        type="button"
                        onClick={() => toggleBiTransportadoraRealizado('')}
                        style={{ width: '100%', border: '1px solid #cbd5e1', borderRadius: 8, background: !biTransportadorasRealizado.length && !biTransportadorasExcluidasRealizado.length ? '#dbeafe' : '#f8fafc', color: '#0f172a', padding: '7px 9px', textAlign: 'left', fontWeight: 700, cursor: 'pointer', marginBottom: 8 }}
                      >
                        {!biTransportadorasRealizado.length && !biTransportadorasExcluidasRealizado.length ? '☑' : '☐'} Todas
                        {biTransportadorasExcluidasRealizado.length ? ` (limpar ${biTransportadorasExcluidasRealizado.length} exclusão(ões))` : ''}
                      </button>
                      <div style={{ display: 'grid', gap: 6 }}>
                        {opcoesBiRealizado.transportadoras.map(({ nome, qtd }) => {
                          const modoSelecaoManual = biTransportadorasRealizado.length > 0;
                          const excluida = biTransportadorasExcluidasRealizado.includes(nome);
                          const marcado = modoSelecaoManual ? biTransportadorasRealizado.includes(nome) : !excluida;
                          return (
                            <button
                              key={nome}
                              type="button"
                              onClick={() => toggleBiTransportadoraRealizado(nome)}
                              title={marcado ? 'Clique para desmarcar esta transportadora da simulação' : 'Clique para incluir esta transportadora novamente'}
                              style={{ width: '100%', border: '1px solid #e2e8f0', borderRadius: 8, background: marcado ? '#fff' : '#fee2e2', color: '#0f172a', padding: '7px 9px', textAlign: 'left', fontWeight: marcado ? 500 : 700, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', gap: 8 }}
                            >
                              <span>{marcado ? '☑' : '☐'} {nome}</span>
                              <span style={{ color: '#64748b', fontSize: '0.8em' }}>{qtd.toLocaleString('pt-BR')}</span>
                            </button>
                          );
                        })}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 10, borderTop: '1px solid #e2e8f0', paddingTop: 8 }}>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button type="button" className="sim-tab" onClick={() => toggleBiTransportadoraRealizado('')}>Marcar todas</button>
                          <button type="button" className="sim-tab" onClick={desmarcarTodasBiTransportadorasRealizado}>Desmarcar todas</button>
                        </div>
                        <button type="button" className="primary" onClick={() => setBiTranspRealizadoAberto(false)} style={{ padding: '0.45rem 0.9rem' }}>Aplicar</button>
                      </div>
                    </div>
                  )}
                </div>

                <label>
                  Origem
                  <input list="bi-origens-realizado-list" value={biOrigemRealizado} onChange={(event) => setBiOrigemRealizado(event.target.value)} placeholder="Todas" />
                  <datalist id="bi-origens-realizado-list">
                    {opcoesBiRealizado.origens.map((origem) => <option key={origem} value={origem} />)}
                  </datalist>
                </label>

                <label>
                  Destino
                  <input list="bi-destinos-realizado-list" value={biDestinoRealizado} onChange={(event) => setBiDestinoRealizado(event.target.value)} placeholder="Todos" />
                  <datalist id="bi-destinos-realizado-list">
                    {opcoesBiRealizado.destinos.map((destino) => <option key={destino} value={destino} />)}
                  </datalist>
                </label>

                <label>
                  UF origem
                  <select value={biUfOrigemRealizado} onChange={(event) => setBiUfOrigemRealizado(event.target.value)}>
                    <option value="">Todas</option>
                    {opcoesBiRealizado.ufsOrigem.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
                  </select>
                </label>

                <label>
                  UF destino
                  <select value={biUfDestinoRealizado} onChange={(event) => setBiUfDestinoRealizado(event.target.value)}>
                    <option value="">Todas</option>
                    {opcoesBiRealizado.ufsDestino.map((uf) => <option key={uf} value={uf}>{uf}</option>)}
                  </select>
                </label>
              </div>

              <div className="sim-form-grid sim-grid-5">
                <label>
                  Canal
                  <select value={biCanalRealizado} onChange={(event) => setBiCanalRealizado(event.target.value)}>
                    <option value="">Todos</option>
                    {opcoesBiRealizado.canais.map((canal) => <option key={canal} value={canal}>{canal}</option>)}
                  </select>
                </label>
                <label>
                  Peso mín. (kg)
                  <input type="number" min="0" value={biPesoMinRealizado} onChange={(event) => setBiPesoMinRealizado(event.target.value)} placeholder="0" />
                </label>
                <label>
                  Peso máx. (kg)
                  <input type="number" min="0" value={biPesoMaxRealizado} onChange={(event) => setBiPesoMaxRealizado(event.target.value)} placeholder="∞" />
                </label>
                <div style={{ alignSelf: 'end', color: '#64748b', fontSize: '0.8rem', gridColumn: 'span 2' }}>
                  Status ganho/perdido fica disponível na tabela de detalhes <strong>após simular</strong>.
                </div>
              </div>

              <small style={{ color: '#475569' }}>
                A simulação roda <strong>somente sobre os {resumoBaseVisivelRealizado.visiveis.toLocaleString('pt-BR')} CT-es visíveis</strong> acima. Ajuste os filtros e clique em <strong>“2) Simular”</strong>.
              </small>
            </div>
          ) : null}

          {aberturaNegociacaoStatus ? (
            <div className="sim-alert info" style={{ marginTop: 18 }}>{aberturaNegociacaoStatus}</div>
          ) : null}

          {resultadoRealizado && (
            <div style={{ marginTop: 18, display: 'grid', gap: 16 }}>
              {resultadoRealizado.visaoNegociacao ? (() => {
                const visao = resultadoRealizado.visaoNegociacao;
                const filtrosVisao = resultadoRealizado.filtros || {};
                const salvoEm = visao.salvoEm ? new Date(visao.salvoEm) : null;
                return (
                  <div className={`sim-alert ${visao.completa ? 'info' : 'warning'}`}>
                    <strong>Simulação salva na negociação {visao.rotulo}</strong>
                    {' '}· Rodada {visao.rodada}{visao.canal ? ` · ${visao.canal === 'ATACADO' ? 'B2B / Atacado' : visao.canal}` : ''}
                    {salvoEm && !Number.isNaN(salvoEm.getTime()) ? ` · salva em ${salvoEm.toLocaleString('pt-BR')}` : ''}
                    <div style={{ marginTop: 6, fontSize: '0.85rem' }}>
                      Usado na simulação: transportadora <strong>{filtrosVisao.transportadora || visao.rotulo}</strong>
                      {filtrosVisao.origem ? <> · origem <strong>{filtrosVisao.origem}</strong></> : null}
                      {filtrosVisao.inicio || filtrosVisao.fim ? <> · período <strong>{filtrosVisao.inicio || '…'} a {filtrosVisao.fim || '…'}</strong></> : null}
                      {' '}· {Number(resultadoRealizado.ctesAnalisados || 0).toLocaleString('pt-BR')} CT-es analisados
                    </div>
                    <div style={{ marginTop: 6, fontSize: '0.85rem' }}>
                      {visao.completa
                        ? 'Visão completa: CT-es, rotas, cálculo de frete e laudos exatamente como foram salvos. Use os botões de laudo abaixo para conferir.'
                        : `Visão parcial: esta simulação foi salva antes da gravação completa${visao.avisoCompleta ? ` (${visao.avisoCompleta})` : ''}. Aparecem só os totais, as principais rotas/UFs e até 800 CT-es de amostra, sem o memorial de cálculo. Para ter a visão completa, simule de novo e salve na negociação.`}
                    </div>
                  </div>
                );
              })() : null}
              <div className="sim-analise-resumo">
                <div><span>CT-es buscados</span><strong>{resultadoRealizado.filtros?.ctesBrutos ?? resultadoRealizado.ctesAnalisados}</strong></div>
                <div><span>{resultadoRealizado.filtros?.modo === 'malha' ? 'Na malha (filtro)' : 'Após filtros'}</span><strong>{resultadoRealizado.filtros?.ctesNaMalha ?? resultadoRealizado.ctesAnalisados}</strong></div>
                <div><span>Com cálculo</span><strong>{resultadoRealizado.ctesSimulados}</strong><small style={{fontSize:'0.7em',color:'#64748b'}}>{resultadoRealizado.compararConcorrentes ? 'tabela + concorrentes' : 'tabela selecionada'}</small></div>
                <div><span>Sem cálculo/cobertura</span><strong style={{color: resultadoRealizado.ctesSemTabelaGeral > 0 ? '#b45309' : undefined}}>{resultadoRealizado.ctesSemTabelaGeral}</strong></div>
                <div><span>Ganharia</span><strong style={{color:'#15803d'}}>{resultadoRealizado.ctesGanhariaSelecionada}</strong></div>
                <div><span>Perderia</span><strong style={{color:'#dc2626'}}>{resultadoRealizado.ctesPerdidosSelecionada}</strong></div>
                <div>
                  <span>Aderência da tabela</span>
                  <strong>{totalComparadoRealizadoUi ? formatPercent(aderenciaRealizadoUi) : 'Sem base calculável'}</strong>
                </div>
                <div><span>Saving mensal</span><strong>{formatMoney(resultadoRealizado.savingSelecionadaVsRealMes || 0)}</strong></div>
              </div>

              <div>
                <button className="sim-tab" type="button" onClick={() => toggleSecao('diagnostico-resumo')} style={{ fontSize: '0.8rem' }}>
                  {secaoAberta('diagnostico-resumo') ? '▲ Recolher diagnóstico' : '▼ Ver detalhes do diagnóstico'}
                </button>
                {secaoAberta('diagnostico-resumo') && (
                  <div className="sim-analise-resumo" style={{ marginTop: 10 }}>
                    <div><span>CT-es analisados</span><strong>{resultadoRealizado.ctesAnalisados}</strong></div>
                    <div><span>Com Tracking</span><strong>{resultadoRealizado.filtros?.ctesComTracking ?? resultadoRealizado.linhasComTracking ?? 0}</strong></div>
                    <div><span>Sem Tracking</span><strong>{resultadoRealizado.filtros?.ctesSemTracking ?? 0}</strong></div>
                    <div><span>Base elegível</span><strong>{resultadoRealizado.filtros?.ctesBaseSimulada ?? resultadoRealizado.ctesAnalisados}</strong></div>
                    <div><span>Com tabela selecionada</span><strong>{resultadoRealizado.ctesComTabelaSelecionada}</strong></div>
                    <div><span>Sem tabela selecionada</span><strong>{resultadoRealizado.ctesSemTabelaSelecionada}</strong></div>
                  </div>
                )}
              </div>

              {resultadoRealizado.ctesSemTabelaGeral > 0 && (() => {
                const baseElegivel = Number(resultadoRealizado.filtros?.ctesBaseSimulada ?? resultadoRealizado.ctesAnalisados ?? 0);
                const comCalculo = Number(resultadoRealizado.ctesSimulados || 0);
                const semCobertura = Number(resultadoRealizado.ctesSemTabelaGeral || Math.max(0, baseElegivel - comCalculo));
                const destinosSemCobertura = resultadoRealizado.diagnostico?.destinosSemResultado || [];
                return (
                  <div className="sim-alert warning">
                    <strong>
                      {semCobertura.toLocaleString('pt-BR')} CT-e(s) da base elegível ficaram sem cobertura/cálculo.
                    </strong>
                    {' '}
                    A tabela foi carregada, mas esses CT-es não encontraram combinação válida por origem, destino, canal ou IBGE.
                    <div style={{ marginTop: 8, display: 'grid', gap: 4, fontSize: '0.82rem' }}>
                      <div>
                        Base elegível: <strong>{baseElegivel.toLocaleString('pt-BR')}</strong>
                        {' '}| Com cálculo: <strong>{comCalculo.toLocaleString('pt-BR')}</strong>
                        {' '}| Sem cobertura/cálculo: <strong>{semCobertura.toLocaleString('pt-BR')}</strong>
                      </div>
                      <div>
                        Sem IBGE destino: <strong>{Number(resultadoRealizado.diagnostico?.linhasSemIbgeDestino || 0).toLocaleString('pt-BR')}</strong>
                        {' '}| Com IBGE, mas sem tabela/cálculo: <strong>{Number(resultadoRealizado.diagnostico?.linhasSemResultado || 0).toLocaleString('pt-BR')}</strong>
                      </div>
                      {destinosSemCobertura.length > 0 && (
                        <div>
                          Principais destinos sem cobertura: <strong>{destinosSemCobertura.slice(0, 8).map(([destino, qtd]) => `${destino} (${qtd}x)`).join(', ')}</strong>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {(resultadoRealizado.diagnostico?.vencedorDivergente || []).length > 0 && (
                <div className="sim-alert warning">
                  ⚠️ Em {resultadoRealizado.diagnostico.vencedorDivergente.reduce((soma, [, qtd]) => soma + qtd, 0).toLocaleString('pt-BR')}
                  {' '}CT-e(s), o simulador achou candidato/preço na base carregada, mas de outra transportadora — não de
                  {' '}"{resultadoRealizado.filtros?.transportadora || transportadoraRealizado}":
                  {' '}<strong>{resultadoRealizado.diagnostico.vencedorDivergente.map(([nome, qtd]) => `${nome} (${qtd}x)`).join(', ')}</strong>
                </div>
              )}

              {(resultadoRealizado.diagnosticoAusencia?.porMotivo || []).length > 0 && (() => {
                const laudo = resultadoRealizado.diagnosticoAusencia;
                const rotulosMotivo = {
                  SEM_COBERTURA_DESTINO: 'Sem cobertura pro destino',
                  SEM_FAIXA_PESO: 'Sem faixa de peso cadastrada',
                  PERDEU_PRECO: 'Perdeu no preço',
                };
                const totalAusencia = laudo.porMotivo.reduce((soma, [, qtd]) => soma + qtd, 0);
                return (
                  <div className="sim-parametros-card" style={{ marginTop: 12 }}>
                    <div className="sim-parametros-header">
                      <div>
                        <strong>Laudo de diagnóstico — por que "{transportadoraRealizado}" não ganhou</strong>
                        <p>{totalAusencia.toLocaleString('pt-BR')} CT-e(s) analisado(s) nesse laudo.</p>
                      </div>
                    </div>
                    <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', marginTop: 8 }}>
                      {laudo.porMotivo.map(([motivo, qtd]) => (
                        <div key={motivo} className="sim-resumo-card">
                          <span>{rotulosMotivo[motivo] || motivo}</span>
                          <strong>{qtd.toLocaleString('pt-BR')}</strong>
                        </div>
                      ))}
                    </div>
                    {Object.entries(laudo.destinosPorMotivo || {}).map(([motivo, destinos]) => (
                      destinos.length ? (
                        <div key={motivo} style={{ marginTop: 10 }}>
                          <strong>{rotulosMotivo[motivo] || motivo} — principais destinos:</strong>{' '}
                          {destinos.map(([destino, qtd]) => `${destino} (${qtd}x)`).join(', ')}
                        </div>
                      ) : null
                    ))}
                    {(laudo.pioresCasosPreco || []).length > 0 && (
                      <div style={{ marginTop: 10 }}>
                        <strong>Piores casos de "perdeu no preço" (maior diferença pro vencedor):</strong>
                        <div style={{ display: 'grid', gap: 4, marginTop: 6 }}>
                          {laudo.pioresCasosPreco.slice(0, 8).map((caso, idx) => (
                            <div key={idx}>
                              {caso.destino} · rota {caso.rota || '—'} · calculado {formatMoney(caso.valorCalculado)} vs vencedor {formatMoney(caso.valorVencedor)} (+{formatMoney(caso.diferenca)})
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 4 estados */}
              {(resultadoRealizado.ctesDetalhes || []).length > 0 && (() => {
                const detalhesStatus = resultadoRealizado.ctesDetalhes || [];
                if (resultadoRealizado.filtros?.tabelaVsTabela) {
                  const ganhou = Number(resultadoRealizado.ctesGanhariaSelecionada || 0);
                  const perdeu = Number(resultadoRealizado.ctesPerdidosSelecionada || 0);
                  const semTabela = Number(resultadoRealizado.ctesSemTabelaSelecionada || 0);
                  const totalDisputa = ganhou + perdeu;
                  return (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                      <div style={{ background: '#dcfce7', border: '1px solid #bbf7d0', borderRadius: 8, padding: '10px 14px', textAlign: 'center' }}>
                        <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#15803d' }}>{ganhou.toLocaleString('pt-BR')}</div>
                        <div style={{ fontSize: '0.75rem', fontWeight: 600, color: '#15803d' }}>✅ Ganha (1º entre as tabelas)</div>
                        <div style={{ fontSize: '0.7rem', color: '#166534' }}>Aderência: {formatPercent(totalDisputa ? (ganhou / totalDisputa) * 100 : 0)}</div>
                      </div>
                      <div style={{ background: '#fee2e2', border: '1px solid #fecaca', borderRadius: 8, padding: '10px 14px', textAlign: 'center' }}>
                        <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#dc2626' }}>{perdeu.toLocaleString('pt-BR')}</div>
                        <div style={{ fontSize: '0.75rem', fontWeight: 600, color: '#dc2626' }}>❌ Perde para concorrente</div>
                        <div style={{ fontSize: '0.7rem', color: '#b91c1c' }}>Outra tabela fica mais barata</div>
                      </div>
                      <div style={{ background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: 8, padding: '10px 14px', textAlign: 'center' }}>
                        <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#64748b' }}>{semTabela.toLocaleString('pt-BR')}</div>
                        <div style={{ fontSize: '0.75rem', fontWeight: 600, color: '#64748b' }}>— Sem tabela</div>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>Transportadora não atende o caso</div>
                      </div>
                    </div>
                  );
                }
                if (!resultadoRealizado.compararConcorrentes) {
                  // Mesma contagem do card "Aderência da tabela" acima
                  // (aderenciaRealizadoUi), pra nunca divergir do que essa caixa
                  // mostra. Fallback pra amostra de ctesDetalhes só quando a
                  // contagem completa (ctesVencedorVsRealizado/ctesPerdedorVsRealizado)
                  // não veio no resultado.
                  const vencedor = temContagemCompletaRealizadoUi
                    ? vencedorRealizadoUi
                    : detalhesStatus.filter((i) => Number(i.freteSelecionada || 0) > 0 && i.ganhouRealizado).length;
                  const perdedor = temContagemCompletaRealizadoUi
                    ? perdedorRealizadoUi
                    : detalhesStatus.filter((i) => Number(i.freteSelecionada || 0) > 0 && !i.ganhouRealizado).length;
                  const total = vencedor + perdedor;
                  const aderencia = total ? (vencedor / total) * 100 : 0;
                  return (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(220px, 1fr))', gap: 8 }}>
                      <div style={{ background: '#dcfce7', border: '1px solid #bbf7d0', borderRadius: 8, padding: '12px 16px', textAlign: 'center' }}>
                        <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#15803d' }}>{vencedor}</div>
                        <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#15803d' }}>✅ Vencedor vs realizado</div>
                        <div style={{ fontSize: '0.72rem', color: '#166534' }}>Tabela menor que o frete realizado</div>
                      </div>
                      <div style={{ background: '#fee2e2', border: '1px solid #fecaca', borderRadius: 8, padding: '12px 16px', textAlign: 'center' }}>
                        <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#dc2626' }}>{perdedor}</div>
                        <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#dc2626' }}>❌ Perdedor / acima do realizado</div>
                        <div style={{ fontSize: '0.72rem', color: '#b91c1c' }}>Aderência: {formatPercent(aderencia)} sobre {total.toLocaleString('pt-BR')} CT-e(s) comparados</div>
                      </div>
                    </div>
                  );
                }
                const ganhaTabGanhaReal = (resultadoRealizado.ctesDetalhes || []).filter((i) => i.statusSelecionada === 'Ganharia' && i.ganhouRealizado).length;
                const ganhaTabPerdeReal = (resultadoRealizado.ctesDetalhes || []).filter((i) => i.statusSelecionada === 'Ganharia' && !i.ganhouRealizado && i.freteSelecionada > 0).length;
                const perdeTabGanhaReal = (resultadoRealizado.ctesDetalhes || []).filter((i) => i.statusSelecionada === 'Perderia' && i.ganhouRealizado).length;
                const perdeTabPerdeReal = (resultadoRealizado.ctesDetalhes || []).filter((i) => i.statusSelecionada === 'Perderia' && !i.ganhouRealizado && i.freteSelecionada > 0).length;
                const totalComTabela = ganhaTabGanhaReal + ganhaTabPerdeReal + perdeTabGanhaReal + perdeTabPerdeReal;
                return (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                    <div style={{ background: '#dcfce7', border: '1px solid #bbf7d0', borderRadius: 8, padding: '10px 14px', textAlign: 'center' }}>
                      <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#15803d' }}>{ganhaTabGanhaReal}</div>
                      <div style={{ fontSize: '0.75rem', fontWeight: 600, color: '#15803d' }}>✅ Ganha tudo</div>
                      <div style={{ fontSize: '0.7rem', color: '#166534' }}>1º + mais barato que realizado</div>
                    </div>
                    <div style={{ background: '#dbeafe', border: '1px solid #bfdbfe', borderRadius: 8, padding: '10px 14px', textAlign: 'center' }}>
                      <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#1d4ed8' }}>{ganhaTabPerdeReal}</div>
                      <div style={{ fontSize: '0.75rem', fontWeight: 600, color: '#1d4ed8' }}>⚠️ Acima do realizado</div>
                      <div style={{ fontSize: '0.7rem', color: '#1e40af' }}>Tabela acima do frete realizado</div>
                    </div>
                    <div style={{ background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 8, padding: '10px 14px', textAlign: 'center' }}>
                      <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#b45309' }}>{perdeTabGanhaReal}</div>
                      <div style={{ fontSize: '0.75rem', fontWeight: 600, color: '#b45309' }}>💰 Ganha realizado</div>
                      <div style={{ fontSize: '0.7rem', color: '#92400e' }}>Mais barato que real, perde concorrência</div>
                    </div>
                    <div style={{ background: '#fee2e2', border: '1px solid #fecaca', borderRadius: 8, padding: '10px 14px', textAlign: 'center' }}>
                      <div style={{ fontSize: '1.4rem', fontWeight: 800, color: '#dc2626' }}>{perdeTabPerdeReal}</div>
                      <div style={{ fontSize: '0.75rem', fontWeight: 600, color: '#dc2626' }}>❌ Perde tudo</div>
                      <div style={{ fontSize: '0.7rem', color: '#b91c1c' }}>Mais caro que real + perde concorrência</div>
                    </div>
                  </div>
                );
              })()}

              {(() => {
                const brutos = resultadoRealizado.filtros?.ctesBrutos ?? 0;
                const naMalha = resultadoRealizado.filtros?.ctesNaMalha ?? resultadoRealizado.ctesAnalisados;
                const descartados = brutos - naMalha;
                const pctDescartados = brutos > 0 ? (descartados / brutos) * 100 : 0;
                const origemNaoRec = resultadoRealizado.filtros?.origemMalhaNaoReconhecida || [];
                if (descartados > 0 && pctDescartados > 5) {
                  return (
                    <div className="sim-alert warning">
                      <strong>⚠ Atenção ao filtro de malha:</strong> {brutos.toLocaleString('pt-BR')} CT-es foram buscados do banco, mas apenas {naMalha.toLocaleString('pt-BR')} ({(100 - pctDescartados).toFixed(1)}%) têm a cidade de origem cadastrada na malha da transportadora selecionada. Os outros {descartados.toLocaleString('pt-BR')} CT-es foram excluídos da simulação por não terem origem reconhecida na malha. Para ver todos os CT-es do período, mude para o modo <strong>"Usar apenas filtros informados"</strong>.
                      {origemNaoRec.length > 0 && (
                        <div style={{ marginTop: 6, fontSize: '0.82rem' }}>
                          Origens do realizado não encontradas na malha: <strong>{origemNaoRec.join(', ')}</strong>
                        </div>
                      )}
                    </div>
                  );
                }
                return null;
              })()}

              {(() => {
                const ehReajusteResultado = resultadoRealizado.tipoNegociacao === 'REAJUSTE_TABELA_EXISTENTE'
                  || resultadoRealizado.modoNegociacao === 'REAJUSTE'
                  || resultadoRealizado.filtros?.tipoNegociacao === 'REAJUSTE_TABELA_EXISTENTE';
                const impactoReajuste = resultadoRealizado.analiseReajuste?.impactoProprio || {};
                const aderenciaAtual = resultadoRealizado.analiseReajuste?.aderenciaTabelaAtual || {};
                const valorAtualReajuste = Number(impactoReajuste.valorAtual || resultadoRealizado.freteRealizadoRetidoSelecionada || 0);
                const valorNovoReajuste = Number(impactoReajuste.valorNovo || resultadoRealizado.freteSelecionadaRetida || 0);
                const impactoValorReajuste = Number(impactoReajuste.impactoValor || (valorNovoReajuste - valorAtualReajuste));
                const impactoPercentualReajuste = Number(impactoReajuste.impactoPercentual || (valorAtualReajuste ? (impactoValorReajuste / valorAtualReajuste) * 100 : 0));
                const impactoMensalReajuste = Number(impactoReajuste.impactoMensal || (resultadoRealizado.meses ? impactoValorReajuste / resultadoRealizado.meses : impactoValorReajuste));
                const impactoAnualReajuste = Number(impactoReajuste.impactoAnual || impactoMensalReajuste * 12);
                const mesesAnalise = Math.max(1, Number(resultadoRealizado.meses || 1));
                const perdaNaoAderenciaMensal = Number(aderenciaAtual.perdaNaoAderencia || 0) / mesesAnalise;
                const faturamentoTotalRotas = Number(resultadoRealizado.freteSelecionada || 0);
                const faturamentoProjetado = Number(
                  ehReajusteResultado
                    ? (resultadoRealizado.faturamentoProjetadoNegociacao || resultadoRealizado.freteSelecionadaGanhadora || 0)
                    : (resultadoRealizado.freteSelecionadaGanhadora || resultadoRealizado.faturamentoProjetadoNegociacao || 0)
                );
                const faturamentoPerdido = Math.max(faturamentoTotalRotas - faturamentoProjetado, 0);
                const faturamentoTotalRotasMensal = faturamentoTotalRotas / mesesAnalise;
                const faturamentoProjetadoMensal = faturamentoProjetado / mesesAnalise;
                const faturamentoPerdidoMensal = faturamentoPerdido / mesesAnalise;
                const savingMensal = Number(
                  ehReajusteResultado
                    ? (resultadoRealizado.savingProjetadoNegociacaoMes || resultadoRealizado.savingSelecionadaVsRealMes || 0)
                    : (resultadoRealizado.savingSelecionadaVsRealMes || resultadoRealizado.savingProjetadoNegociacaoMes || 0)
                );
                const savingAnual = Number(
                  ehReajusteResultado
                    ? (resultadoRealizado.savingProjetadoNegociacaoAno || resultadoRealizado.savingSelecionadaVsRealAno || 0)
                    : (resultadoRealizado.savingSelecionadaVsRealAno || resultadoRealizado.savingProjetadoNegociacaoAno || 0)
                );
                const pedidosProjetadosUnicos = Number(
                  ehReajusteResultado
                    ? ((resultadoRealizado.pedidosRetidosSelecionada || 0) + (resultadoRealizado.pedidosCapturadosDeOutras || 0))
                    : (resultadoRealizado.pedidosGanhariaSelecionada || 0)
                );
                const ctesProjetados = Number(
                  ehReajusteResultado
                    ? ((resultadoRealizado.ctesRetidosSelecionada || 0) + (resultadoRealizado.ctesCapturadosDeOutras || 0))
                    : (resultadoRealizado.ctesGanhariaSelecionada || 0)
                );
                const pedidosProjetados = pedidosProjetadosUnicos || ctesProjetados;
                const usandoCteComoPedido = !pedidosProjetadosUnicos && ctesProjetados > 0;
                const volumesProjetados = Number(
                  ehReajusteResultado
                    ? ((resultadoRealizado.volumesRetidosSelecionada || 0) + (resultadoRealizado.volumesCapturados || 0))
                    : (resultadoRealizado.volumesGanhariaSelecionada || resultadoRealizado.volumesCapturados || 0)
                );
                const cubagemProjetada = Number(
                  ehReajusteResultado
                    ? ((resultadoRealizado.cubagemRetidaSelecionada || 0) + (resultadoRealizado.cubagemCapturada || 0))
                    : (resultadoRealizado.cubagemGanhariaSelecionada || resultadoRealizado.cubagemCapturada || 0)
                );
                const pesoProjetado = Number(
                  ehReajusteResultado
                    ? ((resultadoRealizado.pesoRetidoSelecionada || 0) + (resultadoRealizado.pesoCapturado || 0))
                    : (resultadoRealizado.pesoGanhariaSelecionada || resultadoRealizado.pesoCapturado || 0)
                );
                const pedidosDia = pedidosProjetados / Math.max(1, Number(resultadoRealizado.dias || 1));
                const pedidosMes = pedidosProjetados / Math.max(1, Number(resultadoRealizado.meses || 1));
                const volumesDia = volumesProjetados / Math.max(1, Number(resultadoRealizado.dias || 1));
                const volumesMes = volumesProjetados / mesesAnalise;
                const cubagemDia = cubagemProjetada / Math.max(1, Number(resultadoRealizado.dias || 1));
                const pesoDia = pesoProjetado / Math.max(1, Number(resultadoRealizado.dias || 1));

                return (
                  <div className="sim-parametros-box" style={{ border: '1px solid #bfdbfe', background: '#f8fbff' }}>
                    <div className="sim-parametros-header">
                      <div>
                        <strong>Resumo executivo da negociação</strong>
                        <p>{ehReajusteResultado ? 'Uma análise com duas leituras: reajuste da carteira atual e desempenho da tabela nova no mercado.' : 'Simulação normal: disputa pura da tabela contra o realizado e concorrentes.'}</p>
                      </div>
                    </div>
                    {ehReajusteResultado && (
                      <>
                        <div style={{ margin: '12px 0 6px', fontSize: '0.82rem', fontWeight: 800, color: '#0f172a' }}>1. Aderencia a tabela atual</div>
                        <div className="summary-strip" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
                          <div className="summary-card"><span>Perda por nao aderencia</span><strong>{formatMoney(aderenciaAtual.perdaNaoAderencia || 0)}</strong><small>{formatMoney(perdaNaoAderenciaMensal)} / mes no periodo analisado</small></div>
                          <div className="summary-card"><span>Deveria ter carregado</span><strong>{Number(aderenciaAtual.ctesPotenciais || 0).toLocaleString('pt-BR')} CT-es</strong><small>{Number(aderenciaAtual.ctesAderentes || 0).toLocaleString('pt-BR')} carregou; {Number(aderenciaAtual.ctesNaoAderentes || 0).toLocaleString('pt-BR')} deveriam ter carregado para evitar a perda</small></div>
                          <div className="summary-card"><span>Se usasse a tabela atual</span><strong>{formatMoney(aderenciaAtual.fretePotencialAtual || 0)}</strong><small>transportadora analisada nas cargas potenciais</small></div>
                          <div className="summary-card"><span>Valor pago/base comparativa</span><strong>{formatMoney(aderenciaAtual.fretePotencialRealizado || 0)}</strong><small>na propria transportadora usa tabela atual; nas demais usa realizado</small></div>
                          <div className="summary-card"><span>Volumes fora da aderencia</span><strong>{Number(aderenciaAtual.volumesNaoAderentes || 0).toLocaleString('pt-BR')}</strong><small>{formatMoney(aderenciaAtual.perdaMediaNaoAderencia || 0)} perda media por CT-e</small></div>
                        </div>
                        <div style={{ marginTop: 8, padding: '8px 12px', borderRadius: 8, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a', fontSize: '0.8rem' }}>
                          Nesta leitura, CT-es da transportadora analisada usam a tabela atual como base. CT-es das demais transportadoras continuam no realizado; se a tabela atual da analisada era menor, entra como perda por nao aderencia.
                        </div>
                        <div style={{ margin: '14px 0 6px', fontSize: '0.82rem', fontWeight: 800, color: '#0f172a' }}>2. Reajuste da carteira atual</div>
                        <div className="summary-strip" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
                          <div className="summary-card"><span>Faturamento atual</span><strong>{formatMoney(valorAtualReajuste)}</strong><small>{Number(resultadoRealizado.ctesRetidosSelecionada || 0).toLocaleString('pt-BR')} CT-es atuais da transportadora</small></div>
                          <div className="summary-card"><span>Nova tabela no mesmo volume</span><strong>{formatMoney(valorNovoReajuste)}</strong><small>mesma carteira, preço reajustado</small></div>
                          <div className="summary-card"><span>{impactoValorReajuste >= 0 ? 'Aumento no período' : 'Redução no período'}</span><strong>{formatMoney(impactoValorReajuste)}</strong><small>{formatPercent(impactoPercentualReajuste)} vs atual</small></div>
                          <div className="summary-card"><span>Impacto mensal</span><strong>{formatMoney(impactoMensalReajuste)}</strong><small>{formatMoney(impactoAnualReajuste)} em 12 meses</small></div>
                          <div className="summary-card"><span>Volumes atuais</span><strong>{Number(resultadoRealizado.volumesRetidosSelecionada || 0).toLocaleString('pt-BR')}</strong><small>{Number(resultadoRealizado.cubagemRetidaSelecionada || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m³ na carteira</small></div>
                        </div>
                        {impactoReajuste.usarTabelaAtual && (
                          <div style={{ marginTop: 8, padding: '8px 12px', borderRadius: 8, background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e', fontSize: '0.8rem' }}>
                            ⚠ "Faturamento atual" está usando a tabela vigente calculada (não o valor pago). Cobertura na amostra de detalhes: <strong>{impactoReajuste.tabelaAtualEncontradas || 0} de {impactoReajuste.tabelaAtualTentativas || 0}</strong> CT-es acharam rota/cotação cadastrada na tabela atual — os demais caíram no valor pago por falta de cadastro (não distorce pra cima, mas pode subestimar o impacto real do reajuste). Confira os CT-es sinalizados em "não encontrei" no detalhe.
                          </div>
                        )}
                        <div style={{ margin: '14px 0 6px', fontSize: '0.82rem', fontWeight: 800, color: '#0f172a' }}>3. Tabela nova no mercado</div>
                      </>
                    )}
                    <div className="summary-strip" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', marginTop: 12 }}>
                      <div className="summary-card"><span>Faturamento total das rotas</span><strong>{formatMoney(faturamentoTotalRotas)}</strong><small>{formatMoney(faturamentoTotalRotasMensal)} / mes no periodo</small></div>
                      <div className="summary-card"><span>Faturamento projetado</span><strong>{formatMoney(faturamentoProjetado)}</strong><small>{formatMoney(faturamentoProjetadoMensal)} / mes - {ehReajusteResultado ? 'retido + capturado' : 'CT-es ganhos'}</small></div>
                      <div className="summary-card"><span>Faturamento que perde</span><strong>{formatMoney(faturamentoPerdido)}</strong><small>{formatMoney(faturamentoPerdidoMensal)} / mes - {Number(resultadoRealizado.ctesPerdidosSelecionada || 0).toLocaleString('pt-BR')} CT-es</small></div>
                      <div className="summary-card"><span>Saving mensal</span><strong>{formatMoney(savingMensal)}</strong><small>retido + capturado</small></div>
                      <div className="summary-card"><span>Saving anual</span><strong>{formatMoney(savingAnual)}</strong><small>projeção 12 meses</small></div>
                      <div className="summary-card"><span>% redução média</span><strong>{formatPercent(resultadoRealizado.reducaoMediaNecessaria || 0)}</strong><small>necessária nas perdidas</small></div>
                      <div className="summary-card"><span>Volumes capturados/dia</span><strong>{Number(volumesDia || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}</strong><small>{Number(volumesProjetados || 0).toLocaleString('pt-BR')} no periodo; {Number(volumesMes || 0).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} / mes</small></div>
                      <div className="summary-card"><span>{usandoCteComoPedido ? 'CT-es/dia' : 'Pedidos/dia'}</span><strong>{Number(pedidosDia || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}</strong><small>{Number(pedidosMes || 0).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} {usandoCteComoPedido ? 'CT-es' : 'pedidos'} / m�s projetados</small></div>
                      <VeiculoOcupacaoCard
                        titulo="Veículo operacional"
                        cubagemDia={cubagemDia}
                        pesoDia={pesoDia}
                      />
                    </div>
                  </div>
                );
              })()}

              {/* Botões colapso + alerta de discrepância */}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <button className="sim-tab" onClick={() => setSecoesFechadas(new Set())} style={{ fontSize: '0.8rem' }}>📂 Abrir tudo</button>
                <button className="sim-tab" onClick={() => setSecoesFechadas(new Set(['laudo', 'ganho-perdido', 'pareto', 'transp-realizado', 'rotas-perda-box', 'rotas-prioritarias', 'detalhes']))} style={{ fontSize: '0.8rem' }}>📁 Fechar tudo</button>
              </div>

              {/* Alerta de discrepância extrema de valores */}
              {(() => {
                const rotasDiscrepantes = (resultadoRealizado.rotas || []).filter((r) => r.freteSelecionada > 0 && r.freteVencedor > 0 && r.freteSelecionada / r.freteVencedor > 5);
                if (!rotasDiscrepantes.length) return null;
                const maxRatio = Math.max(...rotasDiscrepantes.map((r) => r.freteSelecionada / r.freteVencedor));
                return (
                  <div className="sim-alert warning" style={{ borderColor: '#dc2626', background: '#fff1f2' }}>
                    <strong>🚨 Atenção: discrepância suspeita nos valores calculados</strong>
                    <p style={{ margin: '6px 0 0', fontSize: '0.85rem' }}>
                      {rotasDiscrepantes.length} rota(s) têm o faturamento da tabela selecionada {maxRatio.toFixed(0)}× maior que o vencedor do mercado — o que não faz sentido competitivo.
                      <strong> Causa mais provável: o campo "valor_nf" nos CT-es importados está com valor incorreto (talvez o valor total da fatura do cliente em vez do valor da mercadoria por entrega).</strong>
                      Rotas afetadas: {rotasDiscrepantes.slice(0, 3).map((r) => `${r.rota} (${(r.freteSelecionada / r.freteVencedor).toFixed(0)}×)`).join(', ')}.
                      Clique em um CT-e na aba de detalhes para ver o "Valor NF utilizado" e confirmar.
                    </p>
                  </div>
                );
              })()}

              {resultadoRealizado.filtros?.trackingErro && (
                <div className="sim-alert warning">
                  <strong>Tracking não foi cruzado.</strong> {resultadoRealizado.filtros.trackingErro}. Volumes e cubagem do CT-e foram desconsiderados; CT-es sem Tracking ficam com volume/cubagem zerados.
                </div>
              )}

              {Number(resultadoRealizado.filtros?.trackingSemVinculo || 0) > 0 && (
                <div className="sim-alert warning">
                  <strong>Tracking incompleto:</strong> {Number(resultadoRealizado.filtros.trackingSemVinculo || 0).toLocaleString('pt-BR')} CT-e(s) não encontraram vínculo no Tracking por chave do CT-e, chave da NF, número da NF ou número do CT-e. Para esses casos, volumes e cubagem foram zerados no cálculo.
                </div>
              )}

              {Number(resultadoRealizado.filtros?.trackingCubagemOutliers || 0) > 0 && (
                <div className="sim-alert warning">
                  <strong>Cubagem fora do padrão:</strong> {Number(resultadoRealizado.filtros.trackingCubagemOutliers || 0).toLocaleString('pt-BR')} CT-e(s) vieram do Tracking com cubagem muito acima do limite operacional estimado. Para evitar distorção, a cubagem desses casos foi desconsiderada e o cálculo usou o peso real.
                </div>
              )}

              {resultadoRealizado.ctesSimulados === 0 && (
                <div className="sim-alert warning">
                  <strong>Nenhum CT-e foi simulado.</strong> O sistema encontrou o realizado, mas não achou tabela compatível por origem/destino/canal. Confira abaixo o diagnóstico para saber onde travou.
                  <div style={{ marginTop: 10, display: 'grid', gap: 6 }}>
                    <div>Sem IBGE destino: <strong>{resultadoRealizado.diagnostico?.linhasSemIbgeDestino || 0}</strong></div>
                    <div>Com IBGE, mas sem tabela encontrada: <strong>{resultadoRealizado.diagnostico?.linhasSemResultado || 0}</strong></div>
                    <div>Canais usados na simulação: <strong>{(resultadoRealizado.diagnostico?.canaisUsados || []).map(([c, q]) => `${c}: ${q}`).join(' | ') || '-'}</strong></div>
                    <div>Origens mais usadas: <strong>{(resultadoRealizado.diagnostico?.origensUsadas || []).map(([o, q]) => `${o}: ${q}`).join(' | ') || '-'}</strong></div>
                    <div>Destinos sem tabela: <strong>{(resultadoRealizado.diagnostico?.destinosSemResultado || []).map(([d, q]) => `${d}: ${q}`).join(' | ') || '-'}</strong></div>
                  </div>
                </div>
              )}
              {resultadoRealizado.ctesSimulados > 0 && resultadoRealizado.ctesComTabelaSelecionada === 0 && (
                <div className="sim-alert warning">
                  <strong>Concorrentes foram simulados, mas a tabela selecionada não apareceu nas rotas.</strong> Isso indica que a transportadora escolhida não tem tabela para esses CT-es ou o nome da tabela/vínculo está diferente.
                </div>
              )}

              <div className="sim-parametros-box">
                <div className="sim-parametros-header" onClick={() => toggleSecao('laudo')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                  <div>
                    <strong>Laudos da simulação</strong>
                    <p>Versões prontas para diretoria e para devolutiva comercial à transportadora.</p>
                  </div>
                  <span style={{ fontSize: '1.2rem', color: '#64748b' }}>{secaoAberta('laudo') ? '▲' : '▼'}</span>
                </div>
                {secaoAberta('laudo') && (
                <>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                    <button className="sim-tab" type="button" onClick={() => setLaudoVisualAberto('gerencial')}>Laudo gerencial de reajuste</button>
                    {[
                      ['diretoria', 'Diretoria'],
                      ['transportadora', 'Transportadora'],
                    ].map(([id, label]) => (
                      <button
                        key={id}
                        className={abaLaudoRealizado === id ? 'primary' : 'sim-tab'}
                        type="button"
                        onClick={() => setAbaLaudoRealizado(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {laudoEmailAtual && (
                    <div style={{ marginTop: 12, display: 'grid', gap: 12, minWidth: 0 }}>
                      <div style={{ border: '1px solid #bfdbfe', background: '#f8fbff', borderRadius: 12, padding: 14, display: 'grid', gap: 10, minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                          <div>
                            <strong>{laudoEmailAtual.titulo}</strong>
                            <p style={{ margin: '4px 0 0', color: '#64748b' }}>Assunto e corpo prontos para copiar e enviar por e-mail.</p>
                          </div>
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button className="sim-tab" type="button" onClick={() => copiarTextoLaudo(laudoEmailAtual.assunto, 'Assunto')}>Copiar assunto</button>
                            <button className="sim-tab" type="button" onClick={() => copiarTextoLaudo(laudoEmailAtual.corpo, 'Corpo')}>Copiar corpo</button>
                            <button className="sim-tab" type="button" onClick={() => copiarTextoLaudo(laudoEmailAtual.completo, 'Laudo completo')}>Copiar laudo</button>
                            <button className="primary" type="button" onClick={() => exportarLaudoEmailRealizado(abaLaudoRealizado)}>Exportar XLSX</button>
                          </div>
                        </div>
                        {feedbackCopiaLaudo && <div className="sim-alert info" style={{ margin: 0 }}>{feedbackCopiaLaudo}</div>}
                        <div>
                          <span style={{ display: 'block', fontSize: 12, color: '#64748b', fontWeight: 700, marginBottom: 4 }}>Assunto sugerido</span>
                          <div style={{ background: '#fff', border: '1px solid #dbeafe', borderRadius: 8, padding: '10px 12px', fontWeight: 700, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{laudoEmailAtual.assunto}</div>
                        </div>
                        <div>
                          <span style={{ display: 'block', fontSize: 12, color: '#64748b', fontWeight: 700, marginBottom: 4 }}>Corpo do e-mail</span>
                          <pre style={{ margin: 0, background: '#fff', border: '1px solid #dbeafe', borderRadius: 8, padding: 14, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word', fontFamily: 'inherit', lineHeight: 1.55, maxHeight: 520, overflowY: 'auto' }}>{laudoEmailAtual.corpo}</pre>
                        </div>
                      </div>

                      <div className="summary-grid">
                        {(laudoEmailAtual.kpis || []).map(([label, valor]) => (
                          <div className="summary-card" key={`${abaLaudoRealizado}-${label}`}>
                            <span>{label}</span>
                            <strong>{valor}</strong>
                          </div>
                        ))}
                      </div>

                      {laudoEmailAtual.observacaoCubagem && (
                        <div className="sim-alert info" style={{ margin: 0 }}>{laudoEmailAtual.observacaoCubagem}</div>
                      )}

                      <div className="feature-grid import-grid">
                        <div className="sim-parametros-box">
                          <div className="sim-parametros-header"><div><strong>Principais rotas ganhas</strong><p>Rotas em que a tabela ficou competitiva no recorte.</p></div></div>
                          <div className="sim-analise-tabela-wrap" style={{ marginTop: 10 }}>
                            <table className="sim-analise-tabela">
                              <thead><tr><th>Rota</th><th>CT-es</th><th>{abaLaudoRealizado === 'diretoria' ? 'Faturamento' : 'Posicionamento'}</th><th>{abaLaudoRealizado === 'diretoria' ? 'Saving' : 'Observação'}</th></tr></thead>
                              <tbody>
                                {(laudoEmailAtual.rotasGanhas || []).slice(0, 6).map((item) => (
                                  <tr key={`${abaLaudoRealizado}-ganha-${item.rota}`}>
                                    <td><strong>{item.rota}</strong></td>
                                    <td>{formatNumberBR(item.qtdGanhasSelecionada || 0)}</td>
                                    <td>{abaLaudoRealizado === 'diretoria' ? formatMoney(item.freteSelecionadaGanhadora || 0) : 'Boa competitividade'}</td>
                                    <td>{abaLaudoRealizado === 'diretoria' ? formatMoney(item.savingGanhasSelecionada || item.savingSelecionada || 0) : 'Manter competitividade'}</td>
                                  </tr>
                                ))}
                                {!(laudoEmailAtual.rotasGanhas || []).length && <tr><td colSpan={4}>Nenhuma rota ganhadora encontrada.</td></tr>}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        <div className="sim-parametros-box">
                          <div className="sim-parametros-header"><div><strong>Principais rotas perdidas</strong><p>Rotas prioritárias para revisão comercial.</p></div></div>
                          <div className="sim-analise-tabela-wrap" style={{ marginTop: 10 }}>
                            <table className="sim-analise-tabela">
                              <thead><tr><th>Rota</th><th>CT-es</th><th>Redução média</th><th>Referência</th></tr></thead>
                              <tbody>
                                {(laudoEmailAtual.rotasPerdidas || []).slice(0, 6).map((item) => (
                                  <tr key={`${abaLaudoRealizado}-perda-${item.rota}`}>
                                    <td><strong>{item.rota}</strong></td>
                                    <td>{formatNumberBR(item.qtdPerdidasSelecionada || item.ctes || 0)}</td>
                                    <td>{formatPercent(item.reducaoMediaNecessaria || 0)}</td>
                                    <td>{item.principalVencedor || '-'}</td>
                                  </tr>
                                ))}
                                {!(laudoEmailAtual.rotasPerdidas || []).length && <tr><td colSpan={4}>Nenhuma rota perdida crítica encontrada.</td></tr>}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        <div className="sim-parametros-box">
                          <div className="sim-parametros-header"><div><strong>Resumo por estado</strong><p>Leitura rápida de aderência por UF.</p></div></div>
                          <div className="sim-cobertura-lista" style={{ marginTop: 10 }}>
                            {(laudoEmailAtual.estados || []).slice(0, 6).map((item) => (
                              <div key={`${abaLaudoRealizado}-uf-${item.uf}`}>
                                <strong>{item.uf}</strong> · {formatNumberBR(item.ctesGanhas || 0)} ganhos · {formatNumberBR(item.ctesPerdidas || 0)} perdidos · aderência {formatPercent(item.aderencia || 0)}
                              </div>
                            ))}
                            {!(laudoEmailAtual.estados || []).length && <div>Resumo por UF não disponível.</div>}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  <details style={{ marginTop: 12 }}>
                    <summary style={{ cursor: 'pointer', fontWeight: 700, color: '#475569' }}>Ver resumo legado em bullets</summary>
                  <ul style={{ marginTop: 12 }}>
                    {(resultadoRealizado.laudo || []).map((linha, index) => <li key={index}>{linha}</li>)}
                  </ul>
                  <div className="summary-grid" style={{ marginTop: 12 }}>
                    <div className="summary-card"><span>Rotas com ganho</span><strong>{Number(resultadoRealizado.qtdRotasComGanhoSelecionada || 0).toLocaleString('pt-BR')}</strong><small>{Number(resultadoRealizado.qtdRotasGanhasSelecionada || 0).toLocaleString('pt-BR')} 100% ganhas · {Number(resultadoRealizado.qtdRotasParciaisSelecionada || 0).toLocaleString('pt-BR')} parciais</small></div>
                    <div className="summary-card"><span>Faturamento ganho</span><strong>{formatMoney(resultadoRealizado.freteSelecionadaGanhadora || 0)}</strong><small>{formatMoney(resultadoRealizado.faturamentoSelecionadaGanhadoraMes || 0)} / mês</small></div>
                    <div className="summary-card"><span>Estados com ganho</span><strong>{Number((resultadoRealizado.estadosGanhadoresDestaque || []).length || 0).toLocaleString('pt-BR')}</strong><small>{(resultadoRealizado.estadosGanhadoresDestaque || []).slice(0, 3).map((item) => item.uf).join(', ') || 'Sem UF ganhadora'}</small></div>
                    <div className="summary-card"><span>Quem perde fat.</span><strong>{formatMoney(resultadoRealizado.freteCapturadoRealizado || 0)}</strong><small>{Number(resultadoRealizado.ctesCapturadosDeOutras || 0).toLocaleString('pt-BR')} CT-es capturados</small></div>
                  </div>

                  <div className="feature-grid import-grid" style={{ marginTop: 12 }}>
                    <div className="sim-parametros-box">
                      <div className="sim-parametros-header">
                        <div><strong>Rotas ganhadoras</strong><p>Principais rotas onde a tabela entra vencedora.</p></div>
                      </div>
                      <div className="sim-cobertura-lista" style={{ marginTop: 10 }}>
                        {(resultadoRealizado.rotasGanhasDestaque || []).slice(0, 8).map((item) => (
                          <div key={`${item.rota}-${item.tipo}-ganha`}>
                            <strong>{item.rota}</strong> · {Number(item.qtdGanhasSelecionada || 0).toLocaleString('pt-BR')} CT-es · {formatMoney(item.freteSelecionadaGanhadora || 0)} · saving {formatMoney(item.savingGanhasSelecionada || 0)}
                          </div>
                        ))}
                        {!(resultadoRealizado.rotasGanhasDestaque || []).length && <div>Nenhuma rota ganhadora encontrada com os filtros atuais.</div>}
                      </div>
                    </div>

                    <div className="sim-parametros-box">
                      <div className="sim-parametros-header">
                        <div><strong>Resumo por estado</strong><p>Onde ganha, onde perde e onde precisa negociar.</p></div>
                      </div>
                      <div className="sim-analise-tabela-wrap" style={{ marginTop: 10 }}>
                        <table className="sim-analise-tabela">
                          <thead>
                            <tr><th>UF</th><th>Ganha</th><th>Perde</th><th>Aderência</th><th>Fat. ganho</th><th>Dif. p/ virar</th></tr>
                          </thead>
                          <tbody>
                            {(resultadoRealizado.resumoPorEstado || []).slice(0, 8).map((item) => (
                              <tr key={`laudo-uf-${item.uf}`}>
                                <td><strong>{item.uf}</strong></td>
                                <td>{Number(item.ctesGanhas || 0).toLocaleString('pt-BR')}</td>
                                <td>{Number(item.ctesPerdidas || 0).toLocaleString('pt-BR')}</td>
                                <td>{formatPercent(item.aderencia || 0)}</td>
                                <td>{formatMoney(item.freteSelecionadaGanhas || 0)}</td>
                                <td>{formatMoney(item.diferencaParaVencedor || 0)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="sim-parametros-box">
                      <div className="sim-parametros-header">
                        <div><strong>Faturamento que muda de transportadora</strong><p>Quem tende a perder volume se a negociação for aplicada.</p></div>
                      </div>
                      <div className="sim-cobertura-lista" style={{ marginTop: 10 }}>
                        {(resultadoRealizado.transportadorasPerdaDestaque || []).slice(0, 8).map((item) => (
                          <div key={`laudo-perda-${item.transportadora}`}>
                            <strong>{item.transportadora}</strong> · perde {formatMoney(item.freteCedidoSelecionada || 0)} · {Number(item.ctesCedidosSelecionada || 0).toLocaleString('pt-BR')} CT-es · redução {formatPercent(item.reducaoFaturamentoPct || 0)}
                          </div>
                        ))}
                        {!(resultadoRealizado.transportadorasPerdaDestaque || []).length && <div>Nenhuma transportadora atual perderia faturamento para a selecionada nos filtros atuais.</div>}
                      </div>
                    </div>
                  </div>
                  </details>
                </>
                )}
              </div>

              <div className="feature-grid import-grid">
                <div className="sim-parametros-box">
                  <div className="sim-parametros-header" onClick={() => toggleSecao('transp-realizado')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                    <div><strong>Transportadoras atuais no realizado</strong><p>Quem está carregando nos CT-es filtrados.</p></div>
                    <span style={{ fontSize: '1.1rem', color: '#64748b' }}>{secaoAberta('transp-realizado') ? '▲' : '▼'}</span>
                  </div>
                  {secaoAberta('transp-realizado') && (
                  <>
                    <div className="summary-grid" style={{ marginTop: 12 }}>
                      <div className="summary-card"><span>CT-es capturados</span><strong>{(resultadoRealizado.ctesCapturadosDeOutras || 0).toLocaleString('pt-BR')}</strong><small>volume que sai das atuais</small></div>
                      <div className="summary-card"><span>Faturamento que baixa</span><strong>{formatMoney(resultadoRealizado.freteCapturadoRealizado || 0)}</strong><small>{formatPercent(resultadoRealizado.reducaoFaturamentoTotalPct || 0)} do realizado filtrado</small></div>
                      <div className="summary-card"><span>Faturamento na tabela</span><strong>{formatMoney(resultadoRealizado.freteCapturadoTabela || 0)}</strong><small>valor absorvido pela selecionada</small></div>
                      <div className="summary-card"><span>Saving capturado</span><strong>{formatMoney(resultadoRealizado.savingCapturado || 0)}</strong><small>diferença do realizado para tabela</small></div>
                    </div>

                    <div className="sim-analise-tabela-wrap" style={{ marginTop: 12 }}>
                      <table className="sim-analise-tabela">
                        <thead>
                          <tr>
                            <th>Transportadora atual</th>
                            <th>CT-es atuais</th>
                            <th>Frete atual</th>
                            <th>% frete atual</th>
                            <th>CT-es cedidos</th>
                            <th>Frete que baixa</th>
                            <th>% redução fat.</th>
                            <th>Novo fat. proj.</th>
                            <th>Nova % frete</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(resultadoRealizado.impactoTransportadoras || resultadoRealizado.porTransportadoraReal || []).slice(0, 20).map((item) => (
                            <tr key={item.transportadora}>
                              <td><strong>{item.transportadora}</strong></td>
                              <td>{Number(item.ctes || 0).toLocaleString('pt-BR')}</td>
                              <td>{formatMoney(item.frete)}</td>
                              <td>{formatPercent(item.pctFrete)}</td>
                              <td style={{ color: item.ctesCedidosSelecionada ? '#dc2626' : '#64748b', fontWeight: item.ctesCedidosSelecionada ? 700 : 400 }}>{Number(item.ctesCedidosSelecionada || 0).toLocaleString('pt-BR')}</td>
                              <td style={{ color: item.freteCedidoSelecionada ? '#dc2626' : '#64748b', fontWeight: item.freteCedidoSelecionada ? 700 : 400 }}>{formatMoney(item.freteCedidoSelecionada || 0)}</td>
                              <td style={{ color: item.reducaoFaturamentoPct ? '#dc2626' : '#64748b', fontWeight: item.reducaoFaturamentoPct ? 700 : 400 }}>{formatPercent(item.reducaoFaturamentoPct || 0)}</td>
                              <td>{formatMoney(item.novoFaturamentoProjetado ?? item.frete)}</td>
                              <td>{formatPercent(item.pctFreteProjetado ?? item.pctFrete)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <small style={{ display: 'block', marginTop: 8, color: '#64748b' }}>
                      CT-es cedidos considera somente cargas em que a tabela selecionada ganha da transportadora atual e fica abaixo do frete realizado. Quando a própria selecionada já carregava o CT-e, o volume é tratado como retenção, não como perda de outra transportadora.
                    </small>
                  </>
                  )}
                </div>

                <div className="sim-parametros-box">
                  <div className="sim-parametros-header" onClick={() => toggleSecao('rotas-perda-box')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                    <div><strong>Rotas acima do realizado / perdidas</strong><p>Maiores diferenças contra o realizado e, quando houver concorrentes, contra a melhor tabela.</p></div>
                    <span style={{ fontSize: '1.1rem', color: '#64748b' }}>{secaoAberta('rotas-perda-box') ? '▲' : '▼'}</span>
                  </div>
                  {secaoAberta('rotas-perda-box') && (
                  <div className="sim-cobertura-lista" style={{ marginTop: 12 }}>
                    {(resultadoRealizado.rotas || []).filter((item) => item.diferencaParaVencedor > 0).slice(0, 12).map((item) => (
                      <div key={`${item.rota}-${item.tipo}`}>
                        <strong>{item.rota}</strong> · {item.ctes} CT-es · perde para {item.principalVencedor} · reduzir média {formatPercent(item.reducaoMediaNecessaria)}
                      </div>
                    ))}
                    {!(resultadoRealizado.rotas || []).some((item) => item.diferencaParaVencedor > 0) && <div>Nenhuma rota perdida encontrada com os filtros atuais.</div>}
                  </div>
                  )}
                </div>
              </div>

              <div className="sim-parametros-box">
                <div className="sim-parametros-header" onClick={() => toggleSecao('ganho-perdido')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                  <div>
                    <strong>💰 Faturamento Ganho × Perdido</strong>
                    <p>Visão consolidada do que a tabela ganha e perde no período analisado.</p>
                  </div>
                  <span style={{ fontSize: '1.1rem', color: '#64748b' }}>{secaoAberta('ganho-perdido') ? '▲' : '▼'}</span>
                </div>
                {secaoAberta('ganho-perdido') && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginTop: 12 }}>
                  <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8, padding: 16 }}>
                    <div style={{ fontWeight: 700, color: '#15803d', marginBottom: 8 }}>✅ Rotas GANHAS</div>
                    <div style={{ display: 'grid', gap: 6, fontSize: '0.88rem' }}>
                      <div>CT-es ganharia: <strong>{resultadoRealizado.ctesGanhariaSelecionada}</strong></div>
                      <div>Faturamento tabela (período): <strong>{formatMoney(resultadoRealizado.freteSelecionadaGanhadora)}</strong></div>
                      <div>Faturamento mensal projetado: <strong style={{ fontSize: '1.05em' }}>{formatMoney(resultadoRealizado.meses ? resultadoRealizado.freteSelecionadaGanhadora / resultadoRealizado.meses : 0)}</strong></div>
                      <div>Faturamento 12 meses projetado: <strong style={{ fontSize: '1.05em' }}>{formatMoney(resultadoRealizado.meses ? (resultadoRealizado.freteSelecionadaGanhadora / resultadoRealizado.meses) * 12 : 0)}</strong></div>
                      <div>% NF nas rotas ganhas: <strong>{formatPercent(resultadoRealizado.percentualFreteTabelaGanharia)}</strong></div>
                    </div>
                  </div>
                  <div style={{ background: '#fff7f0', border: '1px solid #fed7aa', borderRadius: 8, padding: 16 }}>
                    <div style={{ fontWeight: 700, color: '#c2410c', marginBottom: 8 }}>❌ Rotas PERDIDAS</div>
                    <div style={{ display: 'grid', gap: 6, fontSize: '0.88rem' }}>
                      <div>CT-es perderia: <strong>{resultadoRealizado.ctesPerdidosSelecionada}</strong></div>
                      <div>Faturamento tabela (perdidas): <strong>{formatMoney((resultadoRealizado.freteSelecionada || 0) - (resultadoRealizado.freteSelecionadaGanhadora || 0))}</strong></div>
                      <div>Faturamento mensal nas perdidas: <strong style={{ fontSize: '1.05em' }}>{formatMoney(resultadoRealizado.meses ? ((resultadoRealizado.freteSelecionada || 0) - (resultadoRealizado.freteSelecionadaGanhadora || 0)) / resultadoRealizado.meses : 0)}</strong></div>
                      <div>Diferença para o vencedor: <strong style={{ color: '#dc2626' }}>{formatMoney(resultadoRealizado.diferencaSelecionadaVsVencedor)}</strong></div>
                      <div>Redução média necessária: <strong style={{ color: '#dc2626' }}>{formatPercent(resultadoRealizado.reducaoMediaNecessaria)}</strong></div>
                    </div>
                  </div>
                </div>
                )}
              </div>

              <div className="sim-parametros-box">
                <div className="sim-parametros-header" onClick={() => toggleSecao('pareto')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                  <div>
                    <strong>🎯 Pareto 80% — Rotas Prioritárias com Redução Necessária</strong>
                    <p>Rotas que concentram ~80% do volume. Linha a linha com quanto precisa reduzir para virar ganhadora. <strong>Use para negociação e devolutiva ao transportador.</strong></p>
                  </div>
                  <span style={{ fontSize: '1.1rem', color: '#64748b' }}>{secaoAberta('pareto') ? '▲' : '▼'}</span>
                </div>
                {secaoAberta('pareto') && (<>
                <div className="sim-analise-resumo" style={{ marginTop: 12 }}>
                  <div><span>Rotas no Pareto 80%</span><strong>{resultadoRealizado.pareto80Volume?.qtdRotas || 0}</strong></div>
                  <div><span>Volume coberto</span><strong>{formatPercent(resultadoRealizado.pareto80Volume?.pctCoberto || 0)}</strong></div>
                  <div><span>Frete tabela no Pareto 80%</span><strong>{formatMoney(resultadoRealizado.pareto80Volume?.freteSelecionada || 0)}</strong></div>
                  <div><span>Frete realizado no Pareto 80%</span><strong>{formatMoney(resultadoRealizado.pareto80Volume?.freteRealizado || 0)}</strong></div>
                  <div><span>Fora da captura no Pareto 80%</span><strong style={{color:'#dc2626'}}>{formatMoney(resultadoRealizado.pareto80Volume?.diferencaParaVencedor || 0)}</strong></div>
                  <div><span>Redução média necessária no Pareto 80%</span><strong style={{color:'#c2410c'}}>{formatPercent(resultadoRealizado.pareto80Volume?.reducaoMediaNecessaria || 0)}</strong></div>
                </div>
                <p style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 6 }}>
                  Os valores acima consideram apenas as {resultadoRealizado.pareto80Volume?.qtdRotas || 0} rota(s) que concentram ~80% do volume analisado — por isso podem (e devem) ser diferentes do resumo geral da simulação, que cobre todas as rotas.
                  "Fora da captura" soma só as rotas perdedoras dentro deste recorte; "Redução média" também considera só as perdedoras do recorte.
                </p>
                <div className="sim-analise-tabela-wrap" style={{ marginTop: 12 }}>
                  <table className="sim-analise-tabela" style={{ fontSize: '0.8rem' }}>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Rota</th>
                        <th>CT-es</th>
                        <th>Volumes</th>
                        <th>% vol.</th>
                        <th>% acum.</th>
                        <th>Frete realizado</th>
                        <th>Faturamento tabela</th>
                        {resultadoRealizado.compararConcorrentes && <th>Frete melhor tabela</th>}
                        <th>% NF tabela</th>
                        {resultadoRealizado.compararConcorrentes && <th>% NF melhor</th>}
                        <th>Status predominante</th>
                        <th style={{color:'#dc2626'}}>⬇ Redução necessária</th>
                        {resultadoRealizado.compararConcorrentes && <th>Principal melhor tabela</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {(resultadoRealizado.pareto80Volume?.rotas || []).map((item, idx) => {
                        const statusPred = item.qtdGanhasSelecionada >= item.qtdPerdidasSelecionada ? 'Ganharia' : 'Perderia';
                        return (
                          <tr key={`pareto-${item.rota}-${item.tipo}`}
                            style={{ background: statusPred === 'Ganharia' ? '#f0fdf4' : item.reducaoMediaNecessaria > 0 ? '#fff7f0' : undefined }}>
                            <td style={{ color: '#94a3b8' }}>{idx + 1}</td>
                            <td><strong>{item.rota}</strong></td>
                            <td>{item.ctes}</td>
                            <td>{Number(item.volumes || item.ctes || 0).toLocaleString('pt-BR')}</td>
                            <td>{formatPercent(item.pctVolume)}</td>
                            <td>{formatPercent(item.pctAcumulado)}</td>
                            <td>{formatMoney(item.freteRealizado)}</td>
                            <td>{formatMoney(item.freteSelecionada)}</td>
                            {resultadoRealizado.compararConcorrentes && <td>{formatMoney(item.freteVencedor)}</td>}
                            <td>{formatPercent(item.percentualFreteSelecionada)}</td>
                            {resultadoRealizado.compararConcorrentes && <td>{formatPercent(item.percentualFreteVencedor)}</td>}
                            <td>
                              <span style={{
                                padding: '2px 7px', borderRadius: 10, fontSize: '0.75rem', fontWeight: 600,
                                background: statusPred === 'Ganharia' ? '#dcfce7' : '#fee2e2',
                                color: statusPred === 'Ganharia' ? '#15803d' : '#dc2626',
                              }}>{statusPred}</span>
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: 700, color: item.reducaoMediaNecessaria > 0 ? '#dc2626' : '#15803d' }}>
                              {item.reducaoMediaNecessaria > 0 ? `↓ ${formatPercent(item.reducaoMediaNecessaria)}` : '✓ Ganhador'}
                            </td>
                            {resultadoRealizado.compararConcorrentes && <td style={{ color: '#64748b' }}>{item.principalVencedor || '-'}</td>}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                </>)}
              </div>

              <div className="sim-parametros-box">
                <div className="sim-parametros-header" onClick={() => toggleSecao('rotas-prioritarias')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                  <div>
                    <strong>Rotas prioritárias para ajuste</strong>
                    <p>Ordenado por oportunidade: saving contra realizado + diferença para o vencedor + volume.</p>
                  </div>
                  <span style={{ fontSize: '1.1rem', color: '#64748b' }}>{secaoAberta('rotas-prioritarias') ? '▲' : '▼'}</span>
                </div>
                {secaoAberta('rotas-prioritarias') && (
                <div className="sim-analise-tabela-wrap" style={{ marginTop: 12 }}>
                  <table className="sim-analise-tabela">
                    <thead>
                      <tr>
                        <th>Rota</th>
                        <th>Tipo</th>
                        <th>CT-es</th>
                        <th>Volumes</th>
                        <th>Realizado</th>
                        <th>Tabela selecionada</th>
                        <th>Melhor tabela</th>
                        <th>% NF real</th>
                        <th>% NF tabela</th>
                        <th>% NF melhor</th>
                        <th>Saving ganhadora</th>
                        <th>Saving tabela amplo</th>
                        <th>Dif. vencedor</th>
                        <th>Redução média</th>
                        <th>Principal melhor tabela</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(resultadoRealizado.rotas || []).slice(0, 80).map((item) => (
                        <tr key={`${item.rota}-${item.tipo}`}>
                          <td><strong>{item.rota}</strong></td>
                          <td>{item.tipo}</td>
                          <td>{item.ctes}</td>
                          <td>{Number(item.volumes || 0).toLocaleString('pt-BR')}</td>
                          <td>{formatMoney(item.freteRealizado)}</td>
                          <td>{formatMoney(item.freteSelecionada)}</td>
                          <td>{formatMoney(item.freteVencedor)}</td>
                          <td>{formatPercent(item.percentualFreteRealizado)}</td>
                          <td>{formatPercent(item.percentualFreteSelecionada)}</td>
                          <td>{formatPercent(item.percentualFreteVencedor)}</td>
                          <td className={item.savingSelecionada > 0 ? 'positivo' : ''}>{formatMoney(item.savingSelecionada)}</td>
                          <td>{formatMoney(item.savingTabelaSelecionadaBruto || 0)}</td>
                          <td className={item.diferencaParaVencedor > 0 ? 'negativo' : ''}>{formatMoney(item.diferencaParaVencedor)}</td>
                          <td>{formatPercent(item.reducaoMediaNecessaria)}</td>
                          <td>{item.principalVencedor}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                )}
              </div>

              <div className="sim-parametros-box">
                <div className="sim-parametros-header" onClick={() => toggleSecao('detalhes')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                  <div>
                    <strong>Análise Detalhada</strong>
                    <p>
                      Simulação calculada sobre {(resultadoRealizado.ctesDetalhesTotal || resultadoRealizado.ctesAnalisados || 0).toLocaleString('pt-BR')} CT-es. Exibindo {(resultadoRealizado.ctesDetalhes || []).length.toLocaleString('pt-BR')} CT-es prioritários com a visão completa do cálculo para auditoria.
                      Clique em qualquer linha para ver o cálculo completo.
                    </p>
                  </div>
                  <span style={{ fontSize: '1.1rem', color: '#64748b' }}>{secaoAberta('detalhes') ? '▲' : '▼'}</span>
                </div>
                {secaoAberta('detalhes') && (<>
                {/* Mini-abas */}
                <div style={{ display: 'flex', gap: 8, margin: '12px 0 0', borderBottom: '2px solid #e2e8f0', paddingBottom: 0 }}>
                  {[['ctes', '📋 CT-e a CT-e'], ['uf', '🗺 Por Estado (UF)']].map(([id, label]) => (
                    <button key={id}
                      onClick={() => setAbaDetalheRealizado(id)}
                      style={{
                        padding: '6px 14px', border: 'none', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600,
                        background: 'none', borderBottom: abaDetalheRealizado === id ? '2px solid #3b82f6' : '2px solid transparent',
                        color: abaDetalheRealizado === id ? '#2563eb' : '#64748b', marginBottom: -2,
                      }}>{label}</button>
                  ))}
                </div>

                {/* ── ABA: POR UF ── */}
                {abaDetalheRealizado === 'uf' && (() => {
                  const lista = (resultadoRealizado.resumoPorEstado || calcularResumoPorEstadoRealizado(resultadoRealizado.ctesDetalhes || []))
                    .map((item) => ({
                      uf: item.uf,
                      ctes: Number(item.ctes || 0),
                      ganhou: Number(item.ctesGanhas || item.ganhou || 0),
                      perdeu: Number(item.ctesPerdidas || item.perdeu || 0),
                      semTabela: Number(item.ctesSemTabela || item.semTabela || 0),
                      freteRealizado: Number(item.freteRealizado || 0),
                      freteSelecionada: Number(item.freteSelecionada || 0),
                      freteVencedor: Number(item.freteVencedor || 0),
                      valorNF: Number(item.valorNF || 0),
                      diferencaTotal: Number(item.diferencaParaVencedor || item.diferencaTotal || 0),
                      reducaoMedia: Number(item.reducaoMediaNecessaria || 0),
                      reducaoSoma: Number(item.reducaoSoma || 0),
                      reducaoQtd: Number(item.reducaoQtd || 0),
                    }))
                    .sort((a, b) => b.ctes - a.ctes);
                  return (
                    <div className="sim-analise-tabela-wrap" style={{ marginTop: 12 }}>
                      <table className="sim-analise-tabela" style={{ fontSize: '0.8rem' }}>
                        <thead>
                          <tr>
                            <th>UF Destino</th><th>CT-es</th><th>Ganharia</th><th>Perderia</th><th>Aderência</th>
                            <th>Frete realizado</th><th>Faturamento tabela</th><th>Frete melhor tabela</th>
                            <th>% NF tabela</th><th>% NF melhor</th>
                            <th style={{color:'#dc2626'}}>Dif. total vencedor</th>
                            <th style={{color:'#dc2626'}}>Redução média</th>
                          </tr>
                        </thead>
                        <tbody>
                          {lista.map((d) => {
                            const aderencia = (d.ganhou + d.perdeu) > 0 ? (d.ganhou / (d.ganhou + d.perdeu)) * 100 : 0;
                            const pctNFTabela = d.valorNF > 0 ? (d.freteSelecionada / d.valorNF) * 100 : 0;
                            const pctNFVencedor = d.valorNF > 0 ? (d.freteVencedor / d.valorNF) * 100 : 0;
                            const reducaoMedia = d.reducaoMedia || (d.reducaoQtd > 0 ? d.reducaoSoma / d.reducaoQtd : 0);
                            return (
                              <tr key={d.uf} style={{ background: aderencia > 60 ? '#f0fdf4' : aderencia > 0 ? '#fff7f0' : undefined }}>
                                <td><strong>{d.uf}</strong></td>
                                <td>{d.ctes}</td>
                                <td style={{ color: '#15803d', fontWeight: 600 }}>{d.ganhou}</td>
                                <td style={{ color: '#dc2626', fontWeight: 600 }}>{d.perdeu}</td>
                                <td style={{ fontWeight: 700, color: aderencia > 60 ? '#15803d' : aderencia > 30 ? '#c2410c' : '#dc2626' }}>{aderencia > 0 ? formatPercent(aderencia) : '-'}</td>
                                <td>{formatMoney(d.freteRealizado)}</td>
                                <td>{d.freteSelecionada > 0 ? formatMoney(d.freteSelecionada) : '-'}</td>
                                <td>{formatMoney(d.freteVencedor)}</td>
                                <td>{pctNFTabela > 0 ? formatPercent(pctNFTabela) : '-'}</td>
                                <td>{formatPercent(pctNFVencedor)}</td>
                                <td style={{ color: '#dc2626', fontWeight: d.diferencaTotal > 0 ? 600 : undefined }}>{d.diferencaTotal > 0 ? formatMoney(d.diferencaTotal) : '-'}</td>
                                <td style={{ color: '#dc2626' }}>{reducaoMedia > 0 ? `↓ ${formatPercent(reducaoMedia)}` : <span style={{ color: '#15803d' }}>✓</span>}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  );
                })()}

                {/* ── ABA: CT-E A CT-E ── */}
                {abaDetalheRealizado === 'ctes' && (
                  <>
                    <div style={{ display: 'flex', gap: 8, marginTop: 12, marginBottom: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <input
                        value={filtroDetalhe}
                        onChange={(e) => { setFiltroDetalhe(e.target.value); setPaginaDetalhe(0); }}
                        placeholder="Filtrar por CT-e, transportadora, origem, destino, status..."
                        style={{ flex: 1, minWidth: 220, padding: '6px 10px', border: '1px solid #cbd5e1', borderRadius: 6, fontSize: '0.85rem' }}
                      />
                      <button className="sim-tab" onClick={() => setLinhasExpandidas(new Set())} style={{ fontSize: '0.8rem' }}>Fechar todos</button>
                      <span style={{ fontSize: '0.8rem', color: '#64748b', whiteSpace: 'nowrap' }}>
                        {(() => {
                          const q = filtroDetalhe.toLowerCase();
                          return `${(resultadoRealizado.ctesDetalhes || []).filter((item) => !q || [item.cte, item.transportadoraReal, item.origem, item.destino, item.vencedor, item.statusSelecionada, item.canal, item.ufDestino].some((v) => String(v || '').toLowerCase().includes(q))).length} CT-e(s)`;
                        })()}
                      </span>
                    </div>
                    <div className="sim-analise-tabela-wrap" style={{ marginTop: 4 }}>
                      <table className="sim-analise-tabela" style={{ fontSize: '0.78rem' }}>
                        <thead>
                          <tr>
                            <th></th><th>#</th><th>CT-e</th><th>Data</th><th>Origem</th><th>Destino/UF</th>
                            <th>Transp. real</th><th>Peso</th><th>Cubagem</th><th>Valor NF</th><th>Vol.</th>
	                            <th>Frete base</th><th>% NF base</th>
                            <th>Tabela selecionada</th><th>% NF tabela</th>
                            <th>Melhor tabela</th><th>Frete melhor tabela</th><th>% NF melhor</th>
                            <th>Status</th><th>Rank</th><th>Redução</th><th>Conc.</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(() => {
                            const todos = resultadoRealizado.ctesDetalhes || [];
                            const q = filtroDetalhe.toLowerCase();
                            const filtrados = q ? todos.filter((item) => [item.cte, item.transportadoraReal, item.origem, item.destino, item.vencedor, item.statusSelecionada, item.canal, item.ufDestino, item.ufOrigem].some((v) => String(v || '').toLowerCase().includes(q))) : todos;
                            const totalPaginas = Math.ceil(filtrados.length / DETALHE_POR_PAGINA);
                            const pagina = Math.min(paginaDetalhe, Math.max(0, totalPaginas - 1));
                            const slice = filtrados.slice(pagina * DETALHE_POR_PAGINA, (pagina + 1) * DETALHE_POR_PAGINA);
	                            return slice.map((item, index) => {
	                              const key = `${item.cte}-${pagina * DETALHE_POR_PAGINA + index}`;
	                              const expandido = linhasExpandidas.has(key);
	                              const statusC = statusCombinadoCte(item);
	                              const freteBaseLinha = Number(item.freteBaseComparativa || item.freteRealizado || 0);
	                              const percentualBaseLinha = Number(item.percentualFreteBaseComparativa || item.percentualFreteRealizado || 0);
	                              const bgRow = statusC.label === 'Ganha tudo' ? '#f0fdf4' : statusC.label === 'Ganha realizado' ? '#fffbeb' : statusC.label === 'Acima do realizado' ? '#fff7f0' : statusC.label === 'Perde tudo' ? '#fff7f0' : undefined;
                              return (
                                <>
                                  <tr key={key}
                                    onClick={() => setLinhasExpandidas((prev) => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; })}
                                    style={{ background: bgRow, cursor: 'pointer' }}
                                    title="Clique para ver detalhes do cálculo">
                                    <td style={{ textAlign: 'center', color: '#3b82f6', fontSize: '1em' }}>{expandido ? '▼' : '▶'}</td>
                                    <td style={{ color: '#94a3b8' }}>{pagina * DETALHE_POR_PAGINA + index + 1}</td>
                                    <td style={{ fontFamily: 'monospace', fontSize: '0.73rem' }}>{item.cte || '-'}{item.fallbackOrigem ? ' ⚡' : ''}</td>
                                    <td>{item.data ? String(item.data).slice(0, 10) : '-'}</td>
                                    <td>{item.origemUsada || item.origem}/{item.ufOrigem}</td>
                                    <td><strong>{item.destino}</strong>/{item.ufDestino}</td>
                                    <td>{item.transportadoraReal}</td>
                                    <td style={{ textAlign: 'right' }}>{Number(item.peso || 0).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}</td>
                                    <td style={{ textAlign: 'right' }}>{Number(item.cubagem || 0).toFixed(4)}</td>
                                    <td style={{ textAlign: 'right' }}>{formatMoney(item.valorNF)}</td>
                                    <td style={{ textAlign: 'right' }}>{Number(item.volumes || 0).toLocaleString('pt-BR')}{item.trackingMatch ? ' ✓' : ''}</td>
	                                    <td style={{ textAlign: 'right' }}><strong>{formatMoney(freteBaseLinha)}</strong></td>
	                                    <td style={{ textAlign: 'right', color: percentualBaseLinha < 1 ? '#dc2626' : undefined }}>{formatPercent(percentualBaseLinha)}</td>
                                    <td style={{ textAlign: 'right' }}>{item.freteSelecionada ? formatMoney(item.freteSelecionada) : <span style={{ color: '#94a3b8' }}>—</span>}</td>
                                    <td style={{ textAlign: 'right' }}>{item.freteSelecionada ? formatPercent(item.percentualFreteSelecionada) : '—'}</td>
                                    <td style={{ maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.vencedor || '-'}</td>
                                    <td style={{ textAlign: 'right' }}>{formatMoney(item.freteVencedor)}</td>
                                    <td style={{ textAlign: 'right' }}>{formatPercent(item.percentualFreteVencedor)}</td>
                                    <td><span style={{ padding: '2px 6px', borderRadius: 10, fontSize: '0.72rem', fontWeight: 700, background: statusC.bg, color: statusC.color, whiteSpace: 'nowrap' }}>{statusC.icon} {statusC.label}</span></td>
                                    <td style={{ textAlign: 'center' }}>{item.rankingSelecionada || '—'}</td>
                                    <td style={{ textAlign: 'right', color: '#dc2626', fontWeight: 600 }}>{item.reducaoNecessaria > 0 ? `↓${formatPercent(item.reducaoNecessaria)}` : ''}</td>
                                    <td style={{ textAlign: 'center' }}>{item.concorrentes}</td>
                                  </tr>
                                  {expandido && (
                                    <tr key={`${key}-detail`} style={{ background: '#f8fafc' }}>
                                      <td colSpan={22} style={{ padding: '12px 16px', borderTop: '2px solid #3b82f6' }}>
                                        {/* Painel de cálculo detalhado */}
                                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
                                          {item.tabelaAtualDetalhes && item.freteSelecionada > 0 && (
                                            <div style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, padding: 12 }}>
                                              {(() => {
                                                const diferenca = Number(item.freteSelecionada || 0) - Number(item.freteTabelaAtualPropria || 0);
                                                const pct = Number(item.freteTabelaAtualPropria || 0) > 0 ? (diferenca / Number(item.freteTabelaAtualPropria || 0)) * 100 : 0;
                                                const cor = diferenca > 0 ? '#b91c1c' : diferenca < 0 ? '#15803d' : '#334155';
                                                return (
                                                  <>
                                                    <div style={{ fontWeight: 700, color: '#334155', marginBottom: 8, fontSize: '0.85rem' }}>
                                                      Comparativo tabela base x tabela nova
                                                    </div>
                                                    <div style={{ display: 'grid', gap: 5, fontSize: '0.78rem', color: '#334155' }}>
                                                      <div>Base comparativa: <strong>{item.tabelaAtualNome || 'tabela escolhida'}</strong></div>
                                                      <div>Rota/faixa base: <strong>{item.tabelaAtualDetalhes?.frete?.rotaNome || '—'} / {item.tabelaAtualDetalhes?.frete?.faixaPeso || '—'}</strong></div>
                                                      <div>Rota/faixa nova: <strong>{item.selecionadaDetalhes?.frete?.rotaNome || item.vencedorDetalhes?.frete?.rotaNome || '—'} / {item.selecionadaDetalhes?.frete?.faixaPeso || item.vencedorDetalhes?.frete?.faixaPeso || '—'}</strong></div>
                                                      <div>Valor base comparativa: <strong>{formatMoney(item.freteTabelaAtualPropria)}</strong></div>
                                                      <div>Valor tabela nova: <strong>{formatMoney(item.freteSelecionada)}</strong></div>
                                                      <div style={{ padding: '6px 8px', borderRadius: 6, background: diferenca > 0 ? '#fee2e2' : diferenca < 0 ? '#dcfce7' : '#f1f5f9', color: cor, fontWeight: 700 }}>
                                                        {diferenca > 0 ? 'Aumento' : diferenca < 0 ? 'Redução' : 'Sem variação'}: {formatMoney(Math.abs(diferenca))} ({formatPercent(Math.abs(pct))})
                                                      </div>
                                                    </div>
                                                  </>
                                                );
                                              })()}
                                            </div>
                                          )}

                                          {/* Bloco: Vencedor da simulação */}
                                          {item.vencedorDetalhes && (
                                            <div style={{ background: '#fff', border: '1px solid #bbf7d0', borderRadius: 8, padding: 12 }}>
                                              <div style={{ fontWeight: 700, color: '#15803d', marginBottom: 8, fontSize: '0.85rem' }}>
                                                🏆 Melhor tabela simulada: {item.vencedor} — {formatMoney(item.freteVencedor)}
                                              </div>
                                              {/* Status combinado em destaque */}
                                              {item.freteSelecionada > 0 && (() => { const s = statusCombinadoCte(item); return (
                                                <div style={{ marginBottom: 8, padding: '4px 8px', borderRadius: 6, background: s.bg, color: s.color, fontSize: '0.78rem', fontWeight: 700 }}>
                                                  {s.icon} {s.label}
                                                  {item.ganhouRealizado && <span style={{ fontWeight: 400, marginLeft: 6 }}>— economia de {formatMoney(item.freteRealizado - item.freteSelecionada)} vs realizado</span>}
                                                  {!item.ganhouRealizado && item.freteSelecionada > 0 && <span style={{ fontWeight: 400, marginLeft: 6 }}>— tabela {formatPercent(((item.freteSelecionada - item.freteRealizado) / item.freteRealizado) * 100)} acima do realizado</span>}
                                                </div>
                                              ); })()}
                                              <div style={{ display: 'grid', gap: 3, fontSize: '0.78rem', color: '#334155' }}>
                                                <div>Tipo de cálculo: <strong>{item.vencedorDetalhes?.frete?.tipoCalculo || '—'}</strong></div>
                                                <div>Prazo: <strong>{item.vencedorDetalhes?.prazo} dia(s)</strong></div>
                                                <div>Rota/cotação: <strong>{item.vencedorDetalhes?.frete?.rotaNome || '—'}</strong></div>
                                                <div>Faixa aplicada: <strong>{item.vencedorDetalhes?.frete?.faixaPeso || '?'}</strong></div>
                                                <div>Peso CT-e original: <strong>{Number(item.pesoOriginalCte || item.peso || 0).toFixed(2)} kg</strong></div>
                                                {Number(item.contingenciaPesoPercentual || 0) > 0 && (
                                                  <div>Contingencia aplicada: <strong>{Number(item.contingenciaPesoPercentual || 0).toFixed(0)}%</strong> - peso usado <strong>{Number(item.pesoCalculo || item.peso || 0).toFixed(2)} kg</strong></div>
                                                )}

                                                <div>Peso considerado: <strong>{Number(item.vencedorDetalhes?.frete?.pesoConsiderado || 0).toFixed(2)} kg</strong></div>
                                                <div>Peso cubado: <strong>{Number(item.vencedorDetalhes?.frete?.pesoCubado || 0).toFixed(2)} kg</strong> (fator {item.vencedorDetalhes?.frete?.fatorCubagem})</div>
                                                <div>Cubagem usada: <strong>{Number(item.vencedorDetalhes?.frete?.cubagemAplicada || 0).toFixed(6)} m³</strong></div>
                                                <div>
                                                  Origem da cubagem:{' '}
                                                  <strong>{item.trackingMatch ? 'Tracking vinculado ao CT-e' : 'sem vínculo com Tracking'}</strong>
                                                </div>
                                                {item.trackingMatch && (
                                                  <div style={{ color: '#475569' }}>
                                                    Chave CT-e: <strong>{item.chaveCte || 'não informada'}</strong>
                                                    {' · '}Vínculo: <strong>{item.trackingOrigemVinculo || 'não identificado'}</strong>
                                                    {' · '}Linha(s) agregada(s): <strong>{item.trackingLinhas || 1}</strong>
                                                    {' · '}Cubagem recebida: <strong>{Number(item.cubagemOriginalTracking || item.cubagem || 0).toFixed(6)} m³</strong>
                                                  </div>
                                                )}
                                                {item.cubagemCorrigidaTracking ? (
                                                  <div style={{ color: '#b45309', fontWeight: 700 }}>
                                                    ⚠ Cubagem recalculada pelo Tracking: unitária/volume {Number(item.cubagemOriginalTracking || 0).toLocaleString('pt-BR', { maximumFractionDigits: 4 })} m³ × volumes, resultando em {Number(item.cubagem || 0).toLocaleString('pt-BR', { maximumFractionDigits: 4 })} m³ para o CT-e.
                                                  </div>
                                                ) : item.cubagemOutlierTracking && (
                                                  <div style={{ color: '#b45309', fontWeight: 700 }}>
                                                    ⚠ Cubagem do Tracking desconsiderada: {Number(item.cubagemOriginalTracking || 0).toLocaleString('pt-BR', { maximumFractionDigits: 4 })} m³ acima do limite estimado de {Number(item.limiteCubagemTracking || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 })} m³. Cálculo feito pelo peso real.
                                                  </div>
                                                )}
                                                <div>R$/kg: <strong>{Number(item.vencedorDetalhes?.frete?.rsKgAplicado || 0).toFixed(4)}</strong></div>
                                                <div>% aplicado: <strong style={{ color: Number(item.vencedorDetalhes?.frete?.percentualAplicado || 0) < 1 ? '#dc2626' : undefined }}>{formatPercent(item.vencedorDetalhes?.frete?.percentualAplicado)}</strong></div>
                                                <div>Valor NF usado: <strong>{formatMoney(item.vencedorDetalhes?.frete?.valorNFInformado)}</strong></div>
                                                <div>Valor fixo/faixa: <strong>{formatMoney(item.vencedorDetalhes?.frete?.valorFixoAplicado)}</strong></div>
                                                {item.vencedorDetalhes?.frete?.tipoCalculo === 'PERCENTUAL' && (
                                                  <div style={{ padding: '6px 8px', background: '#eff6ff', borderRadius: 6 }}>
                                                    <strong>Maior valor:</strong>{' '}
                                                    kg garantia {formatMoney(item.vencedorDetalhes?.frete?.valorKgGarantia)}
                                                    {' × '}frete % {formatMoney(item.vencedorDetalhes?.frete?.valorPercentualCalculado)}
                                                    {' × '}frete mínimo {formatMoney(item.vencedorDetalhes?.frete?.minimoAplicavel)}
                                                    {' → '}<strong>{formatMoney(item.vencedorDetalhes?.frete?.valorBase)}</strong>
                                                  </div>
                                                )}
                                                {(() => {
                                                  const frete = item.vencedorDetalhes?.frete || {};
                                                  const limiteExcedente = Number(frete.pesoLimiteExcedente || 0);
                                                  const pesoExcedente = Number(frete.pesoExcedente || 0);
                                                  const valorExcedente = Number(frete.valorExcedente || 0);
                                                  const valorExcedenteUnitario = Number(frete.valorExcedenteUnitario || (pesoExcedente > 0 ? valorExcedente / pesoExcedente : 0));
                                                  const valorFaixaSemExcedente = Number(frete.valorFaixaSemExcedente ?? frete.valorFixoAplicado ?? 0);
                                                  const valorFaixaComExcedente = Number(frete.valorFaixaComExcedente ?? (valorFaixaSemExcedente + valorExcedente));
                                                  return (
                                                    <>
                                                      <div>Limite para excedente: <strong>{limiteExcedente > 0 ? `${limiteExcedente.toFixed(0)} kg` : '—'}</strong></div>
                                                      <div>Peso excedente: <strong>{pesoExcedente.toFixed(2)} kg</strong></div>
                                                      <div>R$/kg excedente: <strong>{valorExcedenteUnitario > 0 ? formatMoney(valorExcedenteUnitario) : '—'}</strong></div>
                                                      <div>Valor excedente: <strong>{formatMoney(valorExcedente)}</strong></div>
                                                      {frete.tipoCalculo === 'FAIXA_DE_PESO' && (
                                                        <div>
                                                          Base da faixa: <strong>{formatMoney(valorFaixaSemExcedente)}</strong>
                                                          {' + percentual '}{formatMoney(frete.valorPercentualCalculado)}
                                                          {' + excedente '}{formatMoney(valorExcedente)}
                                                          {' = '}<strong>{formatMoney(valorFaixaComExcedente)}</strong>
                                                        </div>
                                                      )}
                                                      {frete.tipoCalculo === 'FAIXA_DE_PESO' && (
                                                        <div style={{ padding: '6px 8px', background: '#fef3c7', borderRadius: 6 }}>
                                                          Valor base = MAIOR entre base da faixa (<strong>{formatMoney(valorFaixaComExcedente)}</strong>) e mínimo aplicável (<strong>{formatMoney(frete.minimoAplicavel)}</strong>) = <strong>{formatMoney(frete.valorBase)}</strong>
                                                        </div>
                                                      )}
                                                    </>
                                                  );
                                                })()}
                                                <div>Mínimo rota: <strong>{formatMoney(item.vencedorDetalhes?.frete?.minimoRota)}</strong></div>
                                                <div>Mínimo cotação: <strong>{formatMoney(item.vencedorDetalhes?.frete?.freteMinimoCotacao)}</strong></div>
                                                <div>Mínimo geral (generalidade): <strong>{formatMoney(item.vencedorDetalhes?.frete?.freteMinimoGeneralidade)}</strong></div>
                                                <div>Mínimo aplicável (maior dos 3): <strong>{formatMoney(item.vencedorDetalhes?.frete?.minimoAplicavel)}</strong></div>
                                                <div>Valor base: <strong>{formatMoney(item.vencedorDetalhes?.frete?.valorBase)}</strong></div>
                                                <div>Ad Valorem: <strong>{formatMoney(item.vencedorDetalhes?.taxas?.adValorem)}</strong> ({formatPercent(item.vencedorDetalhes?.taxas?.adValPct)})</div>
                                                <div>GRIS: <strong>{formatMoney(item.vencedorDetalhes?.taxas?.gris)}</strong> ({formatPercent(item.vencedorDetalhes?.taxas?.grisPct)})</div>
                                                <div>Pedágio: <strong>{formatMoney(item.vencedorDetalhes?.taxas?.pedagio)}</strong></div>
                                                {Number(item.vencedorDetalhes?.taxas?.tas) > 0 && <div>TAS: <strong>{formatMoney(item.vencedorDetalhes?.taxas?.tas)}</strong></div>}
                                                {Number(item.vencedorDetalhes?.taxas?.ctrc) > 0 && <div>CTRC: <strong>{formatMoney(item.vencedorDetalhes?.taxas?.ctrc)}</strong></div>}
                                                {Number(item.vencedorDetalhes?.taxas?.tda) > 0 && <div>TDA: <strong>{formatMoney(item.vencedorDetalhes?.taxas?.tda)}</strong></div>}
                                                {Number(item.vencedorDetalhes?.taxas?.tdr) > 0 && <div>TDR: <strong>{formatMoney(item.vencedorDetalhes?.taxas?.tdr)}</strong></div>}
                                                {Number(item.vencedorDetalhes?.taxas?.trt) > 0 && <div>TRT: <strong>{formatMoney(item.vencedorDetalhes?.taxas?.trt)}</strong></div>}
                                                {Number(item.vencedorDetalhes?.taxas?.suframa) > 0 && <div>Suframa: <strong>{formatMoney(item.vencedorDetalhes?.taxas?.suframa)}</strong></div>}
                                                {Number(item.vencedorDetalhes?.taxas?.outras) > 0 && <div>Outras: <strong>{formatMoney(item.vencedorDetalhes?.taxas?.outras)}</strong></div>}
                                                {Number(item.vencedorDetalhes?.taxas?.taxaExtra) > 0 && <div>Taxas coringa (total): <strong>{formatMoney(item.vencedorDetalhes?.taxas?.taxaExtra)}</strong></div>}
                                                {(Array.isArray(item.vencedorDetalhes?.taxas?.taxasExtrasDetalhes) ? item.vencedorDetalhes?.taxas?.taxasExtrasDetalhes : []).filter((taxa) => Number(taxa?.valor) > 0).map((taxa, indice) => <div key={`item.vencedorDetalhes-coringa-${indice}`}><span style={{ color: '#64748b' }}>↳ </span>{taxa.nome || `Taxa coringa ${indice + 1}`}: <strong>{formatMoney(taxa.valor)}</strong>{Number(taxa.valorPorPeso) > 0 && <span style={{ color: '#64748b' }}> ({formatMoney(taxa.valorPorPeso)} / {Number(taxa.pesoBase) || 100} kg)</span>}{Number(taxa.valorKg) > 0 && <span style={{ color: '#64748b' }}> ({formatMoney(taxa.valorKg)}/kg{Number(taxa.franquiaKg) > 0 ? ` acima de ${Number(taxa.franquiaKg)} kg` : ''}{Number(taxa.min) > 0 ? `, mín. ${formatMoney(taxa.min)}` : ''})</span>}</div>)}
                                                {Number(item.vencedorDetalhes?.frete?.valorEmergencial) > 0 && <div>Taxa emergencial ({formatPercent(item.vencedorDetalhes?.frete?.taxaEmergencialPct)}): <strong>{formatMoney(item.vencedorDetalhes?.frete?.valorEmergencial)}</strong></div>}
                                                <div>Subtotal: <strong>{formatMoney(item.vencedorDetalhes?.frete?.subtotal)}</strong></div>
                                                <div>ICMS ({formatPercent(item.vencedorDetalhes?.frete?.aliquotaIcms)}): <strong>{formatMoney(item.vencedorDetalhes?.frete?.icms)}</strong> <span style={{ color: '#64748b' }}>({item.vencedorDetalhes?.frete?.origemAliquotaIcms})</span></div>
                                                <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 4, marginTop: 4 }}>Total: <strong style={{ fontSize: '1.05em', color: '#15803d' }}>{formatMoney(item.freteVencedor)}</strong></div>
                                              </div>
                                            </div>
                                          )}

                                          {/* Bloco: Tabela Atual (reajuste) — só quando "comparar por tabela" está ligado.
                                              Mesmo nível de detalhe do bloco "Melhor tabela simulada" acima. */}
                                          {item.tabelaAtualDetalhes && (
                                            <div style={{ background: '#fff', border: '1px solid #fcd34d', borderRadius: 8, padding: 12 }}>
                                              <div style={{ fontWeight: 700, color: '#92400e', marginBottom: 8, fontSize: '0.85rem' }}>
                                                📋 Tabela atual (vigente) — {item.tabelaAtualNome || 'tabela oficial'} — {formatMoney(item.freteTabelaAtualPropria)}
                                              </div>
                                              <div style={{ marginBottom: 8, padding: '4px 8px', borderRadius: 6, background: '#fef3c7', color: '#92400e', fontSize: '0.78rem', fontWeight: 700 }}>
                                                {item.freteRealizado - item.freteTabelaAtualPropria >= 0 ? '↓' : '↑'} Diferença vs valor pago: {formatMoney(item.freteRealizado - item.freteTabelaAtualPropria)}
                                              </div>
                                              <div style={{ display: 'grid', gap: 3, fontSize: '0.78rem', color: '#334155' }}>
                                                <div>Tipo de cálculo: <strong>{item.tabelaAtualDetalhes?.frete?.tipoCalculo || '—'}</strong></div>
                                                <div>Prazo: <strong>{item.tabelaAtualDetalhes?.prazo} dia(s)</strong></div>
                                                <div>Rota/cotação: <strong>{item.tabelaAtualDetalhes?.frete?.rotaNome || '—'}</strong></div>
                                                <div>Faixa aplicada: <strong>{item.tabelaAtualDetalhes?.frete?.faixaPeso || '—'}</strong></div>
                                                <div>Peso considerado: <strong>{Number(item.tabelaAtualDetalhes?.frete?.pesoConsiderado || 0).toFixed(2)} kg</strong></div>
                                                <div>Peso cubado: <strong>{Number(item.tabelaAtualDetalhes?.frete?.pesoCubado || 0).toFixed(2)} kg</strong> (fator {item.tabelaAtualDetalhes?.frete?.fatorCubagem})</div>
                                                <div>Cubagem usada: <strong>{Number(item.tabelaAtualDetalhes?.frete?.cubagemAplicada || 0).toFixed(6)} m³</strong></div>
                                                <div>R$/kg: <strong>{Number(item.tabelaAtualDetalhes?.frete?.rsKgAplicado || 0).toFixed(4)}</strong></div>
                                                <div>% aplicado: <strong>{formatPercent(item.tabelaAtualDetalhes?.frete?.percentualAplicado)}</strong></div>
                                                <div>Valor NF usado: <strong>{formatMoney(item.tabelaAtualDetalhes?.frete?.valorNFInformado)}</strong></div>
                                                <div>Valor fixo/faixa: <strong>{formatMoney(item.tabelaAtualDetalhes?.frete?.valorFixoAplicado)}</strong></div>
                                                {item.tabelaAtualDetalhes?.frete?.tipoCalculo === 'PERCENTUAL' && (
                                                  <div style={{ padding: '6px 8px', background: '#fffbeb', borderRadius: 6 }}>
                                                    <strong>Maior valor:</strong>{' '}
                                                    kg garantia {formatMoney(item.tabelaAtualDetalhes?.frete?.valorKgGarantia)}
                                                    {' × '}frete % {formatMoney(item.tabelaAtualDetalhes?.frete?.valorPercentualCalculado)}
                                                    {' × '}frete mínimo {formatMoney(item.tabelaAtualDetalhes?.frete?.minimoAplicavel)}
                                                    {' → '}<strong>{formatMoney(item.tabelaAtualDetalhes?.frete?.valorBase)}</strong>
                                                  </div>
                                                )}
                                                {(() => {
                                                  const frete = item.tabelaAtualDetalhes?.frete || {};
                                                  const limiteExcedente = Number(frete.pesoLimiteExcedente || 0);
                                                  const pesoExcedente = Number(frete.pesoExcedente || 0);
                                                  const valorExcedente = Number(frete.valorExcedente || 0);
                                                  const valorExcedenteUnitario = Number(frete.valorExcedenteUnitario || (pesoExcedente > 0 ? valorExcedente / pesoExcedente : 0));
                                                  const valorFaixaSemExcedente = Number(frete.valorFaixaSemExcedente ?? frete.valorFixoAplicado ?? 0);
                                                  const valorFaixaComExcedente = Number(frete.valorFaixaComExcedente ?? (valorFaixaSemExcedente + valorExcedente));
                                                  return (
                                                    <>
                                                      <div>Limite para excedente: <strong>{limiteExcedente > 0 ? `${limiteExcedente.toFixed(0)} kg` : '—'}</strong></div>
                                                      <div>Peso excedente: <strong>{pesoExcedente.toFixed(2)} kg</strong></div>
                                                      <div>R$/kg excedente: <strong>{valorExcedenteUnitario > 0 ? formatMoney(valorExcedenteUnitario) : '—'}</strong></div>
                                                      <div>Valor excedente: <strong>{formatMoney(valorExcedente)}</strong></div>
                                                      {frete.tipoCalculo === 'FAIXA_DE_PESO' && (
                                                        <div>
                                                          Base da faixa: <strong>{formatMoney(valorFaixaSemExcedente)}</strong>
                                                          {' + percentual '}{formatMoney(frete.valorPercentualCalculado)}
                                                          {' + excedente '}{formatMoney(valorExcedente)}
                                                          {' = '}<strong>{formatMoney(valorFaixaComExcedente)}</strong>
                                                        </div>
                                                      )}
                                                      {frete.tipoCalculo === 'FAIXA_DE_PESO' && (
                                                        <div style={{ padding: '6px 8px', background: '#fef3c7', borderRadius: 6 }}>
                                                          Valor base = MAIOR entre base da faixa (<strong>{formatMoney(valorFaixaComExcedente)}</strong>) e mínimo aplicável (<strong>{formatMoney(frete.minimoAplicavel)}</strong>) = <strong>{formatMoney(frete.valorBase)}</strong>
                                                        </div>
                                                      )}
                                                    </>
                                                  );
                                                })()}
                                                <div>Mínimo rota: <strong>{formatMoney(item.tabelaAtualDetalhes?.frete?.minimoRota)}</strong></div>
                                                <div>Mínimo cotação: <strong>{formatMoney(item.tabelaAtualDetalhes?.frete?.freteMinimoCotacao)}</strong></div>
                                                <div>Mínimo geral (generalidade): <strong>{formatMoney(item.tabelaAtualDetalhes?.frete?.freteMinimoGeneralidade)}</strong></div>
                                                <div>Mínimo aplicável (maior dos 3): <strong>{formatMoney(item.tabelaAtualDetalhes?.frete?.minimoAplicavel)}</strong></div>
                                                <div>Valor base: <strong>{formatMoney(item.tabelaAtualDetalhes?.frete?.valorBase)}</strong></div>
                                                <div>Ad Valorem: <strong>{formatMoney(item.tabelaAtualDetalhes?.taxas?.adValorem)}</strong> ({formatPercent(item.tabelaAtualDetalhes?.taxas?.adValPct)})</div>
                                                <div>GRIS: <strong>{formatMoney(item.tabelaAtualDetalhes?.taxas?.gris)}</strong> ({formatPercent(item.tabelaAtualDetalhes?.taxas?.grisPct)})</div>
                                                <div>Pedágio: <strong>{formatMoney(item.tabelaAtualDetalhes?.taxas?.pedagio)}</strong></div>
                                                {Number(item.tabelaAtualDetalhes?.taxas?.tas) > 0 && <div>TAS: <strong>{formatMoney(item.tabelaAtualDetalhes?.taxas?.tas)}</strong></div>}
                                                {Number(item.tabelaAtualDetalhes?.taxas?.ctrc) > 0 && <div>CTRC: <strong>{formatMoney(item.tabelaAtualDetalhes?.taxas?.ctrc)}</strong></div>}
                                                {Number(item.tabelaAtualDetalhes?.taxas?.tda) > 0 && <div>TDA: <strong>{formatMoney(item.tabelaAtualDetalhes?.taxas?.tda)}</strong></div>}
                                                {Number(item.tabelaAtualDetalhes?.taxas?.tdr) > 0 && <div>TDR: <strong>{formatMoney(item.tabelaAtualDetalhes?.taxas?.tdr)}</strong></div>}
                                                {Number(item.tabelaAtualDetalhes?.taxas?.trt) > 0 && <div>TRT: <strong>{formatMoney(item.tabelaAtualDetalhes?.taxas?.trt)}</strong></div>}
                                                {Number(item.tabelaAtualDetalhes?.taxas?.suframa) > 0 && <div>Suframa: <strong>{formatMoney(item.tabelaAtualDetalhes?.taxas?.suframa)}</strong></div>}
                                                {Number(item.tabelaAtualDetalhes?.taxas?.outras) > 0 && <div>Outras: <strong>{formatMoney(item.tabelaAtualDetalhes?.taxas?.outras)}</strong></div>}
                                                {Number(item.tabelaAtualDetalhes?.taxas?.taxaExtra) > 0 && <div>Taxas coringa (total): <strong>{formatMoney(item.tabelaAtualDetalhes?.taxas?.taxaExtra)}</strong></div>}
                                                {(Array.isArray(item.tabelaAtualDetalhes?.taxas?.taxasExtrasDetalhes) ? item.tabelaAtualDetalhes?.taxas?.taxasExtrasDetalhes : []).filter((taxa) => Number(taxa?.valor) > 0).map((taxa, indice) => <div key={`item.tabelaAtualDetalhes-coringa-${indice}`}><span style={{ color: '#64748b' }}>↳ </span>{taxa.nome || `Taxa coringa ${indice + 1}`}: <strong>{formatMoney(taxa.valor)}</strong>{Number(taxa.valorPorPeso) > 0 && <span style={{ color: '#64748b' }}> ({formatMoney(taxa.valorPorPeso)} / {Number(taxa.pesoBase) || 100} kg)</span>}{Number(taxa.valorKg) > 0 && <span style={{ color: '#64748b' }}> ({formatMoney(taxa.valorKg)}/kg{Number(taxa.franquiaKg) > 0 ? ` acima de ${Number(taxa.franquiaKg)} kg` : ''}{Number(taxa.min) > 0 ? `, mín. ${formatMoney(taxa.min)}` : ''})</span>}</div>)}
                                                {Number(item.tabelaAtualDetalhes?.frete?.valorEmergencial) > 0 && <div>Taxa emergencial ({formatPercent(item.tabelaAtualDetalhes?.frete?.taxaEmergencialPct)}): <strong>{formatMoney(item.tabelaAtualDetalhes?.frete?.valorEmergencial)}</strong></div>}
                                                <div>Subtotal: <strong>{formatMoney(item.tabelaAtualDetalhes?.frete?.subtotal)}</strong></div>
                                                <div>ICMS ({formatPercent(item.tabelaAtualDetalhes?.frete?.aliquotaIcms)}): <strong>{formatMoney(item.tabelaAtualDetalhes?.frete?.icms)}</strong> <span style={{ color: '#64748b' }}>({item.tabelaAtualDetalhes?.frete?.origemAliquotaIcms})</span></div>
                                                <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 4, marginTop: 4 }}>Total: <strong style={{ fontSize: '1.05em', color: '#b45309' }}>{formatMoney(item.freteTabelaAtualPropria)}</strong></div>
                                              </div>
                                            </div>
                                          )}
                                          {!item.tabelaAtualDetalhes && item.tabelaAtualTentada && (
                                            <div style={{ background: '#fff', border: '1px solid #fcd34d', borderRadius: 8, padding: 12, fontSize: '0.78rem', color: '#92400e' }}>
                                              📋 <strong>Tabela atual (vigente):</strong> não encontrei uma rota/cotação cadastrada pra esse destino ({item.destino}/{item.uf}) na origem/tabela atual configurada. O valor usado como "atual" caiu no valor pago (sem comparação real). Confira se essa rota já foi cadastrada na tabela vigente.
                                            </div>
                                          )}

                                          {/* Bloco: Tabela Selecionada (se diferente do vencedor) */}
                                          {item.selecionadaDetalhes && item.vencedor !== (item.rankingSelecionada === 1 ? item.vencedor : 'outro') && (
                                            <div style={{ background: '#fff', border: '1px solid #bfdbfe', borderRadius: 8, padding: 12 }}>
                                              <div style={{ fontWeight: 700, color: '#1d4ed8', marginBottom: 8, fontSize: '0.85rem' }}>
                                                📋 Tabela selecionada — {formatMoney(item.freteSelecionada)} (rank {item.rankingSelecionada})
                                              </div>
                                              <div style={{ display: 'grid', gap: 3, fontSize: '0.78rem', color: '#334155' }}>
                                                <div>Tipo de cálculo: <strong>{item.selecionadaDetalhes?.frete?.tipoCalculo || '—'}</strong></div>
                                                <div>Prazo: <strong>{item.selecionadaDetalhes?.prazo} dia(s)</strong></div>
                                                <div>Rota/cotação: <strong>{item.selecionadaDetalhes?.frete?.rotaNome || '—'}</strong></div>
                                                <div>Faixa: <strong>{item.selecionadaDetalhes?.frete?.faixaPeso || '—'}</strong></div>
                                                <div>Peso considerado: <strong>{Number(item.selecionadaDetalhes?.frete?.pesoConsiderado || 0).toFixed(2)} kg</strong></div>
                                                <div>% aplicado: <strong style={{ color: Number(item.selecionadaDetalhes?.frete?.percentualAplicado || 0) < 1 ? '#dc2626' : undefined }}>{formatPercent(item.selecionadaDetalhes?.frete?.percentualAplicado)}</strong></div>
                                                <div>Valor NF usado: <strong>{formatMoney(item.selecionadaDetalhes?.frete?.valorNFInformado)}</strong></div>
                                                {(() => {
                                                  const frete = item.selecionadaDetalhes?.frete || {};
                                                  const limiteExcedente = Number(frete.pesoLimiteExcedente || 0);
                                                  const pesoExcedente = Number(frete.pesoExcedente || 0);
                                                  const valorExcedente = Number(frete.valorExcedente || 0);
                                                  const valorExcedenteUnitario = Number(frete.valorExcedenteUnitario || (pesoExcedente > 0 ? valorExcedente / pesoExcedente : 0));
                                                  const valorFaixaSemExcedente = Number(frete.valorFaixaSemExcedente ?? frete.valorFixoAplicado ?? 0);
                                                  const valorFaixaComExcedente = Number(frete.valorFaixaComExcedente ?? (valorFaixaSemExcedente + valorExcedente));
                                                  return (
                                                    <>
                                                      <div>Valor fixo/faixa: <strong>{formatMoney(frete.valorFixoAplicado)}</strong></div>
                                                      <div>Limite para excedente: <strong>{limiteExcedente > 0 ? `${limiteExcedente.toFixed(0)} kg` : '—'}</strong></div>
                                                      <div>Peso excedente: <strong>{pesoExcedente.toFixed(2)} kg</strong></div>
                                                      <div>R$/kg excedente: <strong>{valorExcedenteUnitario > 0 ? formatMoney(valorExcedenteUnitario) : '—'}</strong></div>
                                                      <div>Valor excedente: <strong>{formatMoney(valorExcedente)}</strong></div>
                                                      <div>Base faixa + excedente: <strong>{formatMoney(valorFaixaSemExcedente)}</strong> + <strong>{formatMoney(valorExcedente)}</strong> = <strong>{formatMoney(valorFaixaComExcedente)}</strong></div>
                                                      <div style={{ padding: '6px 8px', background: '#fef3c7', borderRadius: 6 }}>
                                                        Valor base = MAIOR entre base da faixa (<strong>{formatMoney(valorFaixaComExcedente)}</strong>) e mínimo aplicável (<strong>{formatMoney(frete.minimoAplicavel)}</strong>) = <strong>{formatMoney(frete.valorBase)}</strong>
                                                      </div>
                                                    </>
                                                  );
                                                })()}
                                                <div>Mínimo rota: <strong>{formatMoney(item.selecionadaDetalhes?.frete?.minimoRota)}</strong></div>
                                                <div>Mínimo cotação: <strong>{formatMoney(item.selecionadaDetalhes?.frete?.freteMinimoCotacao)}</strong></div>
                                                <div>Mínimo geral (generalidade): <strong>{formatMoney(item.selecionadaDetalhes?.frete?.freteMinimoGeneralidade)}</strong></div>
                                                <div>Mínimo aplicável (maior dos 3): <strong>{formatMoney(item.selecionadaDetalhes?.frete?.minimoAplicavel)}</strong></div>
                                                <div>Valor base: <strong>{formatMoney(item.selecionadaDetalhes?.frete?.valorBase)}</strong></div>
                                                <div>Ad Valorem: <strong>{formatMoney(item.selecionadaDetalhes?.taxas?.adValorem)}</strong></div>
                                                <div>GRIS: <strong>{formatMoney(item.selecionadaDetalhes?.taxas?.gris)}</strong></div>
                                                <div>Pedágio: <strong>{formatMoney(item.selecionadaDetalhes?.taxas?.pedagio)}</strong></div>
                                                {Number(item.selecionadaDetalhes?.taxas?.tas) > 0 && <div>TAS: <strong>{formatMoney(item.selecionadaDetalhes?.taxas?.tas)}</strong></div>}
                                                {Number(item.selecionadaDetalhes?.taxas?.ctrc) > 0 && <div>CTRC: <strong>{formatMoney(item.selecionadaDetalhes?.taxas?.ctrc)}</strong></div>}
                                                {Number(item.selecionadaDetalhes?.taxas?.tda) > 0 && <div>TDA: <strong>{formatMoney(item.selecionadaDetalhes?.taxas?.tda)}</strong></div>}
                                                {Number(item.selecionadaDetalhes?.taxas?.tdr) > 0 && <div>TDR: <strong>{formatMoney(item.selecionadaDetalhes?.taxas?.tdr)}</strong></div>}
                                                {Number(item.selecionadaDetalhes?.taxas?.trt) > 0 && <div>TRT: <strong>{formatMoney(item.selecionadaDetalhes?.taxas?.trt)}</strong></div>}
                                                {Number(item.selecionadaDetalhes?.taxas?.suframa) > 0 && <div>Suframa: <strong>{formatMoney(item.selecionadaDetalhes?.taxas?.suframa)}</strong></div>}
                                                {Number(item.selecionadaDetalhes?.taxas?.outras) > 0 && <div>Outras: <strong>{formatMoney(item.selecionadaDetalhes?.taxas?.outras)}</strong></div>}
                                                {Number(item.selecionadaDetalhes?.taxas?.taxaExtra) > 0 && <div>Taxas coringa (total): <strong>{formatMoney(item.selecionadaDetalhes?.taxas?.taxaExtra)}</strong></div>}
                                                {(Array.isArray(item.selecionadaDetalhes?.taxas?.taxasExtrasDetalhes) ? item.selecionadaDetalhes?.taxas?.taxasExtrasDetalhes : []).filter((taxa) => Number(taxa?.valor) > 0).map((taxa, indice) => <div key={`item.selecionadaDetalhes-coringa-${indice}`}><span style={{ color: '#64748b' }}>↳ </span>{taxa.nome || `Taxa coringa ${indice + 1}`}: <strong>{formatMoney(taxa.valor)}</strong>{Number(taxa.valorPorPeso) > 0 && <span style={{ color: '#64748b' }}> ({formatMoney(taxa.valorPorPeso)} / {Number(taxa.pesoBase) || 100} kg)</span>}{Number(taxa.valorKg) > 0 && <span style={{ color: '#64748b' }}> ({formatMoney(taxa.valorKg)}/kg{Number(taxa.franquiaKg) > 0 ? ` acima de ${Number(taxa.franquiaKg)} kg` : ''}{Number(taxa.min) > 0 ? `, mín. ${formatMoney(taxa.min)}` : ''})</span>}</div>)}
                                                {Number(item.selecionadaDetalhes?.frete?.valorEmergencial) > 0 && <div>Taxa emergencial ({formatPercent(item.selecionadaDetalhes?.frete?.taxaEmergencialPct)}): <strong>{formatMoney(item.selecionadaDetalhes?.frete?.valorEmergencial)}</strong></div>}
                                                <div>Subtotal: <strong>{formatMoney(item.selecionadaDetalhes?.frete?.subtotal)}</strong></div>
                                                <div>ICMS ({formatPercent(item.selecionadaDetalhes?.frete?.aliquotaIcms)}): <strong>{formatMoney(item.selecionadaDetalhes?.frete?.icms)}</strong></div>
                                                <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 4, marginTop: 4 }}>Total: <strong style={{ fontSize: '1.05em', color: '#1d4ed8' }}>{formatMoney(item.freteSelecionada)}</strong></div>
                                                {item.reducaoNecessaria > 0 && <div style={{ color: '#dc2626', fontWeight: 700 }}>⬇ Precisa reduzir {formatPercent(item.reducaoNecessaria)} para ganhar</div>}
                                              </div>
                                            </div>
                                          )}

                                          {/* Bloco: Ranking de todos concorrentes */}
                                          {(item.todosResultados || []).length > 0 && (
                                            <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: 12 }}>
                                              <div style={{ fontWeight: 700, color: '#475569', marginBottom: 8, fontSize: '0.85rem' }}>
                                                🏁 Ranking completo ({item.concorrentes} tabelas)
                                              </div>
                                              <table style={{ width: '100%', fontSize: '0.76rem', borderCollapse: 'collapse' }}>
                                                <thead><tr style={{ color: '#64748b' }}><th style={{ textAlign: 'left', paddingBottom: 4 }}>Pos.</th><th style={{ textAlign: 'left' }}>Transportadora</th><th style={{ textAlign: 'right' }}>Total</th><th style={{ textAlign: 'right' }}>% NF</th></tr></thead>
                                                <tbody>
                                                  {(item.todosResultados || []).map((r, ri) => (
                                                    <tr key={ri} style={{ background: ri === 0 ? '#f0fdf4' : undefined }}>
                                                      <td style={{ padding: '2px 4px', color: ri === 0 ? '#15803d' : '#64748b', fontWeight: ri === 0 ? 700 : undefined }}>{ri + 1}º</td>
                                                      <td style={{ padding: '2px 4px', fontWeight: ri === 0 ? 700 : undefined }}>{r.transportadora}</td>
                                                      <td style={{ textAlign: 'right', padding: '2px 4px' }}>{formatMoney(r.total)}<SeloReforma reforma={r.reforma} /></td>
                                                      <td style={{ textAlign: 'right', padding: '2px 4px', color: item.valorNF > 0 && (r.total / item.valorNF) * 100 < 1 ? '#dc2626' : undefined }}>{item.valorNF > 0 ? formatPercent((r.total / item.valorNF) * 100) : '—'}</td>
                                                    </tr>
                                                  ))}
                                                </tbody>
                                              </table>
                                              {/* Alerta de % muito baixo */}
                                              {item.vencedorDetalhes?.frete?.percentualAplicado > 0 && item.vencedorDetalhes.frete.percentualAplicado < 1 && (
                                                <div style={{ marginTop: 8, padding: '6px 8px', background: '#fef3c7', borderRadius: 6, fontSize: '0.75rem', color: '#78350f' }}>
                                                  ⚠ % aplicado ({formatPercent(item.vencedorDetalhes.frete.percentualAplicado)}) abaixo de 1% — verifique se o valor da NF ({formatMoney(item.vencedorDetalhes.frete.valorNFInformado)}) está correto na tabela.
                                                </div>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      </td>
                                    </tr>
                                  )}
                                </>
                              );
                            });
                          })()}
                        </tbody>
                      </table>
                    </div>

                    {/* Paginação */}
                    {(() => {
                      const q = filtroDetalhe.toLowerCase();
                      const filtrados = q ? (resultadoRealizado.ctesDetalhes || []).filter((item) => [item.cte, item.transportadoraReal, item.origem, item.destino, item.vencedor, item.statusSelecionada].some((v) => String(v || '').toLowerCase().includes(q))) : (resultadoRealizado.ctesDetalhes || []);
                      const totalPaginas = Math.ceil(filtrados.length / DETALHE_POR_PAGINA);
                      if (totalPaginas <= 1) return null;
                      const pagina = Math.min(paginaDetalhe, Math.max(0, totalPaginas - 1));
                      return (
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'center', marginTop: 12, flexWrap: 'wrap' }}>
                          <button className="sim-tab" disabled={pagina === 0} onClick={() => { setPaginaDetalhe(0); setLinhasExpandidas(new Set()); }}>« Início</button>
                          <button className="sim-tab" disabled={pagina === 0} onClick={() => { setPaginaDetalhe((p) => Math.max(0, p - 1)); setLinhasExpandidas(new Set()); }}>‹ Anterior</button>
                          <span style={{ fontSize: '0.85rem', color: '#64748b' }}>Página {pagina + 1} de {totalPaginas} ({filtrados.length} CT-es)</span>
                          <button className="sim-tab" disabled={pagina >= totalPaginas - 1} onClick={() => { setPaginaDetalhe((p) => Math.min(totalPaginas - 1, p + 1)); setLinhasExpandidas(new Set()); }}>Próxima ›</button>
                          <button className="sim-tab" disabled={pagina >= totalPaginas - 1} onClick={() => { setPaginaDetalhe(totalPaginas - 1); setLinhasExpandidas(new Set()); }}>Final »</button>
                        </div>
                      );
                    })()}
                  </>
                )}

                {/* CT-es sem tabela concorrente */}
                {resultadoRealizado.ctesSemTabelaGeral > 0 && (
                  <div style={{ marginTop: 16, padding: 12, background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 8 }}>
                    <strong>⚠ {resultadoRealizado.ctesSemTabelaGeral} CT-e(s) sem tabela concorrente</strong>
                    <p style={{ margin: '4px 0 0', fontSize: '0.82rem', color: '#78350f' }}>
                      Esses CT-es foram analisados mas não encontraram nenhuma tabela de frete compatível (sem IBGE destino ou sem cobertura nas transportadoras carregadas).
                      Detalhes: {resultadoRealizado.diagnostico?.linhasSemIbgeDestino || 0} sem IBGE destino,
                      {' '}{resultadoRealizado.diagnostico?.linhasSemResultado || 0} com IBGE mas sem tabela cobrindo o destino.
                      {(resultadoRealizado.diagnostico?.destinosSemResultado || []).length > 0 && (
                        <> Destinos sem cobertura: {(resultadoRealizado.diagnostico.destinosSemResultado || []).slice(0, 5).map(([d, q]) => `${d} (${q}x)`).join(', ')}.</>
                      )}
                    </p>
                  </div>
                )}
                </>)}
              </div>

            </div>
          )}
        </div>
      )}

      {aba === 'cobertura' && (
        <section className="sim-card">
          <div className="sim-resultado-topo compact-top"><h2 style={{ margin: 0 }}>Cobertura de tabela</h2><button className="sim-tab" type="button" onClick={exportarCobertura}>Exportar faltantes</button></div>
          <div className="sim-form-grid sim-grid-4" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
            <label>Canal<select value={canalCobertura} onChange={(e) => setCanalCobertura(e.target.value)}>{canais.map((item) => <option key={item}>{item}</option>)}</select></label>
            <label>Origem<input list="origens-cobertura-lista" value={origemCobertura} onChange={(e) => setOrigemCobertura(e.target.value)} placeholder="Todas ou digite a origem" /><datalist id="origens-cobertura-lista">{todasOrigens.map((item) => <option key={item} value={item} />)}</datalist></label>
            <label>Transportadora<ComboBuscavel value={transportadoraCobertura} opcoes={transportadorasPorCanalCobertura} placeholder="Todas ou digite a transportadora" onChange={(v) => setTransportadoraCobertura(v)} /></label>
            <label>UF destino<select value={ufCobertura} onChange={(e) => setUfCobertura(e.target.value)}>{UF_OPTIONS.map((item) => <option key={item} value={item}>{item || 'Todas'}</option>)}</select></label>
          </div>
          <div className="sim-actions">
            <label className="sim-flag">
              <input type="checkbox" checked={incluirNegociacoesCobertura} onChange={(e) => setIncluirNegociacoesCobertura(e.target.checked)} />
              Incluir tabelas em negociação liberadas
            </label>
            <button className="primary" onClick={onAnalisarCobertura} disabled={carregandoSimulacao || processamentoUi.ativo}>{carregandoSimulacao || processamentoUi.ativo ? "Analisando..." : "Analisar cobertura"}</button>
          </div>
          {resultadoCobertura && (
            <div className="sim-cobertura-box">
              <p>{resultadoCobertura.explicacao}</p>
              <div className="sim-resultado-grade" style={{ marginTop: 12 }}>
                <div><span>Combinações possíveis</span><strong>{resultadoCobertura.totalCombinacoes}</strong></div>
                <div><span>Cobertas</span><strong>{resultadoCobertura.totalCobertas}</strong></div>
                <div><span>Sem tabela</span><strong>{resultadoCobertura.totalFaltantes}</strong></div>
                <div><span>Cobertura</span><strong>{formatPercent(resultadoCobertura.percentualCobertura)}</strong></div>
              </div>
              <div className="sim-grid-2" style={{ display: 'grid', gap: 16, marginTop: 12 }}>
                <div><strong>Faltantes</strong><div className="sim-cobertura-lista">{resultadoCobertura.faltantes.slice(0, 40).map((item, idx) => <div key={`${item.ibge}-${idx}`}>{item.origem} • {item.cidade || `IBGE ${item.ibge}`} • {item.uf}</div>)}</div></div>
                <div><strong>Exemplos com tabela</strong><div className="sim-cobertura-lista">{resultadoCobertura.cobertas.slice(0, 40).map((item, idx) => <div key={`${item.ibge}-${idx}`}>{item.origem} • {item.cidade || `IBGE ${item.ibge}`} • {item.uf} • {item.transportadora}</div>)}</div></div>
              </div>
            </div>
          )}
        </section>
      )}

      {laudoVisualAberto && resultadoRealizado && (
        <div
          className="modal-overlay"
          onClick={() => setLaudoVisualAberto(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15,23,42,0.72)',
            zIndex: 9999,
            overflow: 'auto',
            padding: 24,
          }}
        >
          <div onClick={(event) => event.stopPropagation()} style={{ maxWidth: 1060, margin: '54px auto 0', display: 'grid', gap: 12 }}>
            <div
              className="laudo-print-actions"
              style={{
                position: 'fixed',
                top: 12,
                right: 24,
                zIndex: 10000,
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 8,
                flexWrap: 'wrap',
                padding: 8,
                background: 'rgba(255,255,255,0.96)',
                border: '1px solid #cbd5e1',
                borderRadius: 8,
                boxShadow: '0 12px 28px rgba(15,23,42,0.18)',
              }}
            >
              <button className="sim-tab" type="button" onClick={() => {
                const contextoLaudos = {
                  transportadora: resultadoRealizado.filtros?.transportadora,
                  canal: resultadoRealizado.filtros?.canal,
                  origem: resultadoRealizado.filtros?.origem,
                };
                const laudo = prepararLaudosNegociacao(resultadoRealizado, contextoLaudos)?.[laudoVisualAberto]?.dados;
                copiarTextoLaudo(laudo?.relatorioTexto, 'Relatorio');
              }}>
                Copiar relatório
              </button>
              <button className="sim-tab" type="button" onClick={() => {
                const contextoLaudos = {
                  transportadora: resultadoRealizado.filtros?.transportadora,
                  canal: resultadoRealizado.filtros?.canal,
                  origem: resultadoRealizado.filtros?.origem,
                };
                const laudo = prepararLaudosNegociacao(resultadoRealizado, contextoLaudos)?.[laudoVisualAberto]?.dados;
                copiarTextoLaudo(laudo?.corpoEmail, 'E-mail');
              }}>
                Copiar e-mail
              </button>
              <button className="sim-tab" type="button" onClick={baixarLaudoVisualHtml}>
                Baixar HTML editável
              </button>
              <button className="sim-tab" type="button" onClick={imprimirLaudoVisualIsolado}>
                Gerar PDF
              </button>
              <button className="sim-tab" type="button" onClick={() => setLaudoVisualAberto(null)}>
                Fechar
              </button>
            </div>

            {laudoVisualAberto === 'gerencial' ? <LaudoGerencialReajuste resultado={resultadoRealizado} /> : <LaudoNegociacaoTemplate tipo={laudoVisualAberto} resultado={resultadoRealizado} />}
          </div>
        </div>
      )}
    </div>
  );
}
