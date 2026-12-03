import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import { urlBaseApp } from '../utils/urlBaseApp';
import { aplicarReauditoriaDetalhes, ENCERRADOS, gerarProtocolo, isoDate, montarPagamentoVinculado, normalizarChaveCte, normalizarReferenciaSap } from '../utils/auditoriaFretesDomain';
import { chaveFatura, excelDateToISO } from '../utils/auditoriaFretesImport';
import { obterRaizCnpj, raizCnpjValida } from '../utils/cnpj';
import { gerarTokenAleatorio } from './auditoriaCteJornadaService';
import { carregarSaldosAutorizadosPorChave } from './transporteAutorizacoesService';
import { buscarTrackingParaRealizado, enriquecerRealizadoComTracking, obterTrackingDaLinha } from './realizadoTrackingEnrichment';
import { avaliarEstornoSap, compararReferenciasFatura } from '../utils/portalFinanceiroDomain';
import { carregarGruposRaizTransportadora } from './transportadoraCnpjsService';

const STORAGE_KEY = 'central_fretes_plataforma_auditoria_440_v1';

function uid(prefix) {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function addDays(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return isoDate(date);
}

function demoState() {
  const faturas = [
    {
      id: 'fat-demo-1', numero_fatura: '84521', transportadora: 'Tomasi', data_emissao: addDays(-8),
      data_vencimento: addDays(2), valor_fatura: 128450.72, valor_calculado: 124930.5, diferenca: 3520.22,
      valor_recuperado: 2100, ctes_totais: 38, ctes_vinculados: 38, ctes_auditados: 38,
      ctes_divergentes: 3, ctes_sem_calculo: 1, ctes_sem_tabela: 0, auditor_nome: 'Joao',
      auditor_email: 'joao@amdlog.local', status: 'COM_DIVERGENCIA', boleto_status: 'RECEBIDO',
    },
    {
      id: 'fat-demo-2', numero_fatura: 'WM-2026-190', transportadora: 'WM', data_emissao: addDays(-5),
      data_vencimento: addDays(6), valor_fatura: 88730, valor_calculado: 88730, diferenca: 0,
      ctes_totais: 27, ctes_vinculados: 27, ctes_auditados: 27, ctes_divergentes: 0,
      ctes_sem_calculo: 0, ctes_sem_tabela: 0, auditor_nome: 'Maria',
      auditor_email: 'maria@amdlog.local', status: 'PRONTA_PARA_PAGAMENTO', boleto_status: 'RECEBIDO',
    },
    {
      id: 'fat-demo-3', numero_fatura: 'AT-7781', transportadora: 'Atual', data_emissao: addDays(-12),
      data_vencimento: addDays(-1), valor_fatura: 64200, valor_calculado: 63000, diferenca: 1200,
      ctes_totais: 19, ctes_vinculados: 18, ctes_auditados: 18, ctes_divergentes: 2,
      ctes_sem_calculo: 1, ctes_sem_tabela: 1, auditor_nome: 'Joao',
      auditor_email: 'joao@amdlog.local', status: 'AGUARDANDO_TRANSPORTADORA', boleto_status: 'SEM_BOLETO',
    },
    {
      id: 'fat-demo-4', numero_fatura: 'CP-00441', transportadora: 'CP Comercial', data_emissao: addDays(-15),
      data_vencimento: addDays(1), valor_fatura: 45110.35, valor_calculado: 45110.35, diferenca: 0,
      ctes_totais: 14, ctes_vinculados: 14, ctes_auditados: 14, ctes_divergentes: 0,
      ctes_sem_calculo: 0, ctes_sem_tabela: 0, auditor_nome: '', auditor_email: '',
      status: 'ENVIADA_AO_FINANCEIRO', boleto_status: 'ENVIADO_FINANCEIRO',
    },
  ];
  const detalhes = {
    'fat-demo-1': [
      { id: 'cte-d1', chave_cte: '35260600000000000000570010000018211000018210', numero_cte: '1821', valor_frete: 4250.22, calculado_frete: 3900, diferenca: 350.22, status: 'DIVERGENTE', motivo_divergencia: 'TARIFA_DIVERGENTE', observacao: 'Tarifa acima da tabela.' },
      { id: 'cte-d2', chave_cte: '35260600000000000000570010000018221000018220', numero_cte: '1822', valor_frete: 3170, calculado_frete: 0, diferenca: 3170, status: 'SEM_CALCULO', motivo_divergencia: 'SEM_TABELA', observacao: 'Rota sem tabela vigente.' },
      { id: 'cte-d3', chave_cte: '35260600000000000000570010000018231000018230', numero_cte: '1823', valor_frete: 2890, calculado_frete: 2890, diferenca: 0, status: 'OK', observacao: '' },
    ],
    'fat-demo-2': [
      { id: 'cte-d4', chave_cte: '41260600000000000000570010000099211000099210', numero_cte: '9921', valor_frete: 3286.3, calculado_frete: 3286.3, diferenca: 0, status: 'OK' },
    ],
    'fat-demo-3': [
      { id: 'cte-d5', chave_cte: '42260600000000000000570010000044011000044010', numero_cte: '4401', valor_frete: 5400, calculado_frete: 4200, diferenca: 1200, status: 'DIVERGENTE', motivo_divergencia: 'ADICIONAL_INDEVIDO' },
    ],
    'fat-demo-4': [],
  };
  return {
    faturas,
    detalhes,
    carteiras: [
      { id: 'cart-1', transportadora: 'Tomasi', auditor_nome: 'Joao', auditor_email: 'joao@amdlog.local' },
      { id: 'cart-2', transportadora: 'Atual', auditor_nome: 'Joao', auditor_email: 'joao@amdlog.local' },
      { id: 'cart-3', transportadora: 'Brenex', auditor_nome: 'Joao', auditor_email: 'joao@amdlog.local' },
      { id: 'cart-4', transportadora: 'WM', auditor_nome: 'Maria', auditor_email: 'maria@amdlog.local' },
      { id: 'cart-5', transportadora: 'Tausen', auditor_nome: 'Maria', auditor_email: 'maria@amdlog.local' },
      { id: 'cart-6', transportadora: 'CP Comercial', auditor_nome: '', auditor_email: '' },
    ],
    tratativas: [
      { id: 'trt-1', fatura_id: 'fat-demo-1', protocolo: 'TRT-2026-000001', descricao: 'Validar tarifa e solicitar correcao.', status: 'AGUARDANDO_TRANSPORTADORA', prazo_sla: addDays(1), created_at: new Date().toISOString() },
    ],
    historico: [
      { id: 'hist-1', fatura_id: 'fat-demo-1', acao: 'FATURA_RECEBIDA', descricao: 'Fatura importada do Verum.', created_at: new Date(Date.now() - 86400000 * 8).toISOString(), usuario_nome: 'Sistema' },
      { id: 'hist-2', fatura_id: 'fat-demo-1', acao: 'REAUDITORIA_CONCLUIDA', descricao: '3 divergencias identificadas.', created_at: new Date(Date.now() - 86400000 * 2).toISOString(), usuario_nome: 'Joao' },
    ],
    doccobs: [],
    protocolos: [
      { id: 'fin-1', protocolo: 'FIN-2026-000001', fatura_ids: ['fat-demo-4'], valor: 45110.35, canal: 'PROTOCOLO_FINANCEIRO', status: 'ENVIADO', lote: '2026-06-13 14:00', responsavel_nome: 'Maria', created_at: new Date().toISOString() },
    ],
    solicitacoes: [
      { id: 'sol-1', protocolo: 'FIN-SLA-2026-000001', tipo: 'COMPROVANTE_PAGAMENTO', descricao: 'Enviar comprovante da fatura CP-00441.', status: 'ABERTA', prazo_sla: addDays(1), responsavel_nome: 'Financeiro', created_at: new Date().toISOString() },
    ],
    solicitacaoHistorico: [],
    boletos: faturas.map((fatura) => ({
      id: `bol-${fatura.id}`, fatura_id: fatura.id, status: fatura.boleto_status, vencimento: fatura.data_vencimento,
    })),
    pagamentos: [],
  };
}

function readLocal() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (parsed?.faturas) return parsed;
  } catch {
    // Recria a base local quando o armazenamento estiver invalido.
  }
  const initial = demoState();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
  return initial;
}

function writeLocal(state) {
  // Com Supabase configurado o estado vive só no banco: gravar no localStorage
  // misturaria dados de demonstração/antigos com dados reais entre sessões.
  if (!isSupabaseConfigured()) localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  return state;
}

const CODIGO_TABELA_INEXISTENTE = '42P01';
const CAMPOS_OPCIONAIS_FATURA = [
  'auditoria_cobranca_acima',
  'auditoria_cobranca_abaixo',
  'auditoria_total_descontar',
  'auditoria_tolerancia_acima',
  'auditoria_tolerancia_abaixo',
];

async function selecionarTabela(table, order = 'created_at') {
  const client = getSupabaseClient();
  const { data, error } = await client.from(table).select('*').order(order, { ascending: false }).limit(1000);
  if (error) {
    if (error.code === CODIGO_TABELA_INEXISTENTE) return [];
    throw new Error(`Erro ao carregar ${table}: ${error.message}`);
  }
  return data || [];
}

async function safeUpsert(table, payload) {
  if (!isSupabaseConfigured()) return false;
  const client = getSupabaseClient();
  let { error } = await client.from(table).upsert(payload, { onConflict: 'id' });
  // Remove campo a campo o que nao e coluna (a linha da tela traz campos calculados): ate 40 tentativas.
  for (let tentativa = 0; error && tentativa < 40; tentativa += 1) {
    const mensagemOriginal = String(error.message || '');
    const mensagem = mensagemOriginal.toLowerCase();
    const matchColuna = mensagemOriginal.match(/'([^']+)'\s+column/i);
    const campoInexistente = matchColuna?.[1];
    const campoOpcionalFatura = table === 'faturas'
      ? CAMPOS_OPCIONAIS_FATURA.find((campo) => mensagem.includes(campo))
      : '';
    const campoParaRemover = campoInexistente || campoOpcionalFatura;
    // Coluna do link de confirmacao ausente (migration nao aplicada): nao
    // descartar em silencio, senao o link vai no laudo mas nao fica salvo.
    if (String(campoParaRemover || '').startsWith('confirmacao_transportador')) break;
    // Escolha "considerar cobranca a menor": sem a coluna, falha em voz alta (nao perde a escolha em silencio).
    if (String(campoParaRemover || '') === 'auditoria_considerar_menor') break;
    if (campoParaRemover && (mensagem.includes('schema cache') || mensagem.includes('column'))) {
      const limpar = (row) => {
        const next = { ...(row || {}) };
        delete next[campoParaRemover];
        if (table === 'faturas') CAMPOS_OPCIONAIS_FATURA.forEach((campo) => delete next[campo]);
        return next;
      };
      const payloadCompat = Array.isArray(payload) ? payload.map(limpar) : limpar(payload);
      ({ error } = await client.from(table).upsert(payloadCompat, { onConflict: 'id' }));
      payload = payloadCompat;
    } else {
      break;
    }
  }
  if (error) throw new Error(`Erro ao salvar em ${table}: ${error.message}`);
  return true;
}

async function inserirHistorico(table, payload) {
  // Historico é trilha de auditoria: só insert, nunca upsert/update.
  if (!isSupabaseConfigured()) return false;
  const client = getSupabaseClient();
  const { error } = await client.from(table).insert(payload);
  if (error) throw new Error(`Erro ao registrar historico em ${table}: ${error.message}`);
  return true;
}

export async function carregarPlataformaAuditoria() {
  if (!isSupabaseConfigured()) return { ...readLocal(), modo: 'DEMONSTRACAO_LOCAL' };

  // Faturas não pode ficar preso no limite de 1000 do selecionarTabela: com
  // mais que isso no banco, faturas mais antigas somem da tela (mas continuam
  // no banco e no dedup, que já consulta direto).
  // protocolos/solicitacaoHistorico/pagamentos ficam de fora do carregamento
  // inicial (só a aba Financeiro usa) — ver carregarPlataformaAuditoriaFinanceiro,
  // chamada sob demanda quando o usuario abre essa aba, pra nao atrasar o
  // primeiro carregamento da pagina com dados que a maioria das visitas nao usa.
  const client = getSupabaseClient();
  const [faturas, carteiras, tratativas, historico, doccobs, solicitacoes, boletos] = await Promise.all([
    paginarTudo(client, 'faturas', '*'),
    selecionarTabela('auditoria_carteiras', 'transportadora'),
    selecionarTabela('tratativas'),
    selecionarTabela('auditoria_fatura_historico'),
    selecionarTabela('auditoria_doccobs'),
    selecionarTabela('financeiro_solicitacoes'),
    selecionarTabela('financeiro_boletos', 'vencimento'),
  ]);

  // Detalhes (CT-es) são carregados sob demanda ao abrir cada fatura.
  return {
    faturas,
    detalhes: {},
    carteiras,
    tratativas,
    historico,
    doccobs,
    protocolos: [],
    solicitacoes,
    solicitacaoHistorico: [],
    boletos,
    pagamentos: [],
    modo: 'SUPABASE',
  };
}

// Historico de decisoes da gestao direto do banco: o state.historico so tem os
// 1000 eventos mais recentes da plataforma toda e as decisoes caiam fora.
export async function listarDecisoesGestao(acoes = []) {
  if (!isSupabaseConfigured() || !acoes.length) return [];
  const client = getSupabaseClient();
  const PAGE = 1000;
  const linhas = [];
  for (let inicio = 0; inicio < 50000; inicio += PAGE) {
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await client.from('auditoria_fatura_historico')
      .select('*')
      .in('acao', acoes)
      .order('created_at', { ascending: false })
      .range(inicio, inicio + PAGE - 1);
    if (error) throw new Error(`Erro ao carregar decisoes da gestao: ${error.message}`);
    linhas.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return linhas;
}

export async function carregarPlataformaAuditoriaFinanceiro() {
  if (!isSupabaseConfigured()) return {};
  const [protocolos, solicitacaoHistorico, pagamentos] = await Promise.all([
    selecionarTabela('financeiro_protocolos'),
    selecionarTabela('financeiro_solicitacao_historico'),
    selecionarTabela('financeiro_pagamentos', 'imported_at'),
  ]);
  return { protocolos, solicitacaoHistorico, pagamentos };
}

// Eventos do historico de faturas que marcam auditoria/liberacao/envio, no
// intervalo [inicioISO, fimISO). Alimenta o painel de produtividade por pessoa.
export async function carregarHistoricoProdutividade(inicioISO, fimISO) {
  if (!isSupabaseConfigured()) return [];
  return paginarTudo(
    getSupabaseClient(),
    'auditoria_fatura_historico',
    'id,fatura_id,acao,status_anterior,status_novo,usuario_nome,created_at',
    undefined,
    (q) => q.gte('created_at', inicioISO).lt('created_at', fimISO)
      .or('status_novo.in.(PRONTA_PARA_PAGAMENTO,LIBERADA_COM_DESCONTO,AGUARDANDO_APROVACAO_GESTAO,AGUARDANDO_TRANSPORTADORA,ENVIADA_AO_FINANCEIRO),acao.eq.REAUDITORIA_CONCLUIDA,status_anterior.eq.AGUARDANDO_APROVACAO_GESTAO'),
  );
}

// Quem enviou cada fatura para aprovacao da gestao (ultimo envio de cada uma).
// Usado pra creditar a liberacao a quem auditou, nao a quem aprovou.
export async function carregarRemetentesAprovacaoGestao(faturaIds = []) {
  const mapa = new Map();
  const lista = [...new Set((faturaIds || []).filter(Boolean))];
  if (!isSupabaseConfigured() || !lista.length) return mapa;
  const client = getSupabaseClient();
  for (let i = 0; i < lista.length; i += 100) {
    const { data, error } = await client
      .from('auditoria_fatura_historico')
      .select('fatura_id,usuario_nome,created_at')
      .in('fatura_id', lista.slice(i, i + 100))
      .eq('status_novo', 'AGUARDANDO_APROVACAO_GESTAO')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    (data || []).forEach((r) => { if (!mapa.has(r.fatura_id)) mapa.set(r.fatura_id, r.usuario_nome); });
  }
  return mapa;
}

// Decisoes de Transporte (B2C/Atacado) e Suprimentos no periodo (quem aprovou/recusou).
export async function carregarDecisoesAutorizacoesProdutividade(inicioISO, fimISO) {
  if (!isSupabaseConfigured()) return [];
  try {
    return await paginarTudo(
      getSupabaseClient(),
      'transporte_autorizacoes',
      'id,canal,status,decidido_por,decidido_em,fatura_id',
      undefined,
      (q) => q.eq('ativo', true).in('status', ['AUTORIZADA', 'RECUSADA']).gte('decidido_em', inicioISO).lt('decidido_em', fimISO),
    );
  } catch {
    return [];
  }
}

// Envios da auditoria para Suprimentos / Transporte (B2C, Atacado) no periodo.
export async function carregarAutorizacoesProdutividade(inicioISO, fimISO) {
  if (!isSupabaseConfigured()) return [];
  try {
    return await paginarTudo(
      getSupabaseClient(),
      'transporte_autorizacoes',
      'id,canal,status,enviado_por,enviado_em,fatura_id',
      undefined,
      (q) => q.eq('ativo', true).gte('enviado_em', inicioISO).lt('enviado_em', fimISO),
    );
  } catch {
    return [];
  }
}

// Faturas enviadas ao ERP no periodo (coluna "Data de envio para ERP" do Verum).
export async function carregarEnviosErpPeriodo(inicioISO, fimISO) {
  if (!isSupabaseConfigured()) return [];
  try {
    return await paginarTudo(
      getSupabaseClient(),
      'faturas',
      'id,enviado_por,data_envio_erp',
      undefined,
      (q) => q.gte('data_envio_erp', inicioISO).lt('data_envio_erp', fimISO),
    );
  } catch {
    return [];
  }
}

// Dados basicos das faturas por id (detalhe dos numeros da Produtividade).
export async function carregarFaturasPorIds(ids) {
  if (!isSupabaseConfigured() || !ids?.length) return [];
  const client = getSupabaseClient();
  const lista = [...new Set(ids)];
  const saida = [];
  for (let i = 0; i < lista.length; i += 100) {
    const { data, error } = await client
      .from('faturas')
      .select('id,numero_fatura,serie_fatura,transportadora,status,valor_fatura,data_vencimento')
      .in('id', lista.slice(i, i + 100));
    if (error) throw new Error(error.message);
    saida.push(...(data || []));
  }
  return saida;
}

// Fotografia de agora: o que esta aguardando resposta (fornecedor, gestao, suprimentos, transporte).
export async function carregarPendenciasAtuais() {
  if (!isSupabaseConfigured()) return {};
  const client = getSupabaseClient();
  const contar = async (consulta) => {
    const { count, error } = await consulta;
    return error ? null : (count || 0);
  };
  const faturasStatus = (status) => client.from('faturas').select('id', { count: 'exact', head: true }).eq('status', status);
  const autorizacoes = (canais) => client.from('transporte_autorizacoes').select('id', { count: 'exact', head: true })
    .eq('ativo', true).eq('status', 'PENDENTE').in('canal', canais);
  const [fornecedor, gestao, suprimentos, transporte] = await Promise.all([
    contar(faturasStatus('AGUARDANDO_TRANSPORTADORA')),
    contar(faturasStatus('AGUARDANDO_APROVACAO_GESTAO')),
    contar(autorizacoes(['SUPRIMENTOS'])),
    contar(autorizacoes(['B2C', 'ATACADO'])),
  ]);
  return { fornecedor, gestao, suprimentos, transporte };
}

// Faturas com so as colunas que o painel de produtividade usa (leve: sem CT-es).
export async function carregarFaturasParaControle() {
  if (!isSupabaseConfigured()) return [];
  return paginarTudo(
    getSupabaseClient(),
    'faturas',
    'id,numero_fatura,serie_fatura,cnpj_transportadora,transportadora,status,valor_fatura,valor_enviado,data_envio_erp,enviado_por,data_vencimento,partida,lancamento_financeiro',
  );
}

// Todos os pagamentos compensados (PAGO/DIVERGENTE), sem o limite de 1000 do
// carregamento inicial - usado pra reaplicar a baixa nas faturas.
export async function carregarPagamentosCompensados() {
  if (!isSupabaseConfigured()) return [];
  return paginarTudo(getSupabaseClient(), 'financeiro_pagamentos', '*', undefined, (q) => q.in('resultado', ['PAGO', 'DIVERGENTE']));
}

// Busca faturas existentes por numero_fatura direto no banco, sem depender do
// state.faturas em memória (que só carrega as 1000 mais recentes — com mais
// faturas que isso no banco, faturas antigas "somem" da checagem de dedup e
// reimportar duplica em vez de atualizar).
export async function buscarFaturasExistentesPorNumero(numeros = []) {
  const mapa = new Map();
  const unicos = [...new Set((numeros || []).map((n) => String(n || '').trim()).filter(Boolean))];
  if (!isSupabaseConfigured() || !unicos.length) return mapa;
  const client = getSupabaseClient();
  for (let inicio = 0; inicio < unicos.length; inicio += 200) {
    const lote = unicos.slice(inicio, inicio + 200);
    const { data, error } = await client
      .from('faturas')
      .select('id, numero_fatura, serie_fatura, transportadora, cnpj_transportadora, created_at')
      .in('numero_fatura', lote);
    if (error) throw new Error(`Erro ao verificar faturas existentes: ${error.message}`);
    // Se ja existem duplicatas, reaproveita sempre a mais antiga.
    const maisAntigoPrimeiro = [...(data || [])].sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
    for (const row of maisAntigoPrimeiro) {
      const chave = `${chaveFatura(row.numero_fatura, row.serie_fatura)}::${String(row.transportadora || '').trim().toUpperCase()}`;
      if (!mapa.has(chave)) mapa.set(chave, row.id);
      // A importacao regrava o nome pelo cadastro (via CNPJ), entao o nome do
      // banco pode diferir do nome do arquivo e a chave por nome nao casa mais:
      // por isso tambem indexa por CNPJ completo.
      const chaveCnpj = chaveFaturaPorCnpj(row.numero_fatura, row.serie_fatura, row.cnpj_transportadora);
      if (chaveCnpj && !mapa.has(chaveCnpj)) mapa.set(chaveCnpj, row.id);
    }
  }
  return mapa;
}

// Chave de reimportacao por CNPJ (14 digitos); '' quando a fatura nao tem CNPJ valido.
export function chaveFaturaPorCnpj(numero, serie, cnpj) {
  const digitos = String(cnpj || '').replace(/\D/g, '');
  if (digitos.length !== 14) return '';
  return `${chaveFatura(numero, serie)}::CNPJ:${digitos}`;
}

// Campos do link de confirmacao: um objeto de fatura velho (carregado antes do
// laudo ser enviado) nao pode zerar o token no banco — senao o link enviado
// para a transportadora passa a dar "Link invalido".
const CAMPOS_PROTEGIDOS_CONFIRMACAO = [
  'confirmacao_transportador_token',
  'confirmacao_transportador_status',
  'confirmacao_transportador_enviado_em',
];

export async function atualizarFaturaAuditoria(state, fatura, evento) {
  const atual = state.faturas.find((item) => item.id === fatura.id);
  if (atual) {
    fatura = { ...fatura };
    CAMPOS_PROTEGIDOS_CONFIRMACAO.forEach((campo) => {
      if (!fatura[campo] && atual[campo]) fatura[campo] = atual[campo];
    });
  }
  // Nunca manda null/vazio nos campos do link: um objeto velho (sem o token que
  // acabou de ser gerado) sobrescreveria o token no banco e o link daria "invalido".
  fatura = { ...fatura };
  CAMPOS_PROTEGIDOS_CONFIRMACAO.forEach((campo) => {
    if (!fatura[campo]) delete fatura[campo];
  });
  const next = {
    ...state,
    faturas: state.faturas.map((item) => item.id === fatura.id ? { ...item, ...fatura, updated_at: new Date().toISOString() } : item),
  };
  await safeUpsert('faturas', fatura);
  if (evento) {
    const historico = {
      id: uid('hist'), fatura_id: fatura.id, created_at: new Date().toISOString(), ...evento,
    };
    next.historico = [historico, ...(next.historico || [])];
    await inserirHistorico('auditoria_fatura_historico', historico);
  }
  return writeLocal(next);
}

// Exclui faturas (ex.: importada em duplicidade). Detalhes/historico saem por
// cascade no banco; o que estiver preso por FK sem cascade (pagamento,
// solicitacao financeira, fatura que substitui outra) bloqueia a exclusao da
// fatura especifica e volta em `erros` com o motivo.
const TABELA_FATURAS_EXCLUIDAS = 'auditoria_faturas_excluidas';

// Controle da gestao: lista as exclusoes mais recentes (mais nova primeiro).
export async function listarFaturasExcluidas(limite = 100) {
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await getSupabaseClient()
    .from(TABELA_FATURAS_EXCLUIDAS)
    .select('id,numero_fatura,serie_fatura,transportadora,valor_fatura,status,motivo,excluido_por,excluido_em')
    .order('excluido_em', { ascending: false })
    .limit(limite);
  if (error) throw new Error(error.message || 'Erro ao carregar faturas excluidas.');
  return data || [];
}

// Quem exclui uma fatura fica registrado (e a gestao ve na aba Faturas).
// Excluir exige conseguir registrar: sem o registro nao ha controle.
export async function excluirFaturasAuditoria(state, ids = [], { usuarioNome = '', usuarioEmail = '', motivo = '' } = {}) {
  const alvo = [...new Set((ids || []).filter(Boolean))];
  const excluidas = [];
  const erros = [];
  if (isSupabaseConfigured()) {
    const client = getSupabaseClient();
    for (const id of alvo) {
      const faturaLog = state.faturas.find((item) => item.id === id);
      const numeroLog = faturaLog?.numero_fatura || faturaLog?.numero || id;
      const { data: registro, error: erroLog } = await client.from(TABELA_FATURAS_EXCLUIDAS).insert({
        fatura_id: id,
        numero_fatura: faturaLog?.numero_fatura || null,
        serie_fatura: faturaLog?.serie_fatura || null,
        transportadora: faturaLog?.transportadora || null,
        cnpj_transportadora: faturaLog?.cnpj_transportadora || null,
        valor_fatura: faturaLog?.valor_fatura ?? null,
        data_emissao: faturaLog?.data_emissao || null,
        data_vencimento: faturaLog?.data_vencimento || null,
        status: faturaLog?.status || null,
        ctes_totais: faturaLog?.ctes_totais ?? null,
        motivo: motivo || null,
        excluido_por: usuarioNome || null,
        excluido_por_email: usuarioEmail || null,
        snapshot: faturaLog || null,
      }).select('id').single();
      if (erroLog) {
        erros.push({ id, numero: numeroLog, motivo: 'nao foi possivel registrar a exclusao (migration 20261006120000 aplicada?)' });
        continue;
      }
      await client.from('fatura_cte_divergencias').delete().eq('fatura_id', String(id));
      // A jornada do CT-e so aponta pra fatura (sem cascade): desvincula em vez de bloquear a exclusao.
      await client.from('auditoria_cte_jornada').update({ fatura_id: null }).eq('fatura_id', id);
      const { data: apagadas, error } = await client.from('faturas').delete().eq('id', id).select('id');
      const fatura = state.faturas.find((item) => item.id === id);
      const numero = fatura?.numero_fatura || fatura?.numero || id;
      if (error) {
        // "is still referenced from table X" diz exatamente qual vinculo segura a fatura.
        const tabela = String(error.details || error.message || '').match(/table "([^"]+)"/i)?.[1];
        const motivo = error.code === '23503'
          ? `tem vinculos${tabela ? ` na tabela ${tabela}` : ' (pagamento, solicitacao financeira ou substituicao de outra fatura)'}`
          : error.message;
        erros.push({ id, numero, motivo });
        await client.from(TABELA_FATURAS_EXCLUIDAS).delete().eq('id', registro.id);
      } else if (!apagadas?.length) {
        // O banco nao devolveu erro mas nao removeu nada (permissao/RLS ou fatura ja inexistente).
        erros.push({ id, numero, motivo: 'o banco nao removeu a fatura (sem permissao de exclusao ou ja nao existe)' });
        await client.from(TABELA_FATURAS_EXCLUIDAS).delete().eq('id', registro.id);
      } else {
        excluidas.push(id);
      }
    }
  } else {
    excluidas.push(...alvo);
  }
  const fora = new Set(excluidas);
  const next = {
    ...state,
    faturas: state.faturas.filter((item) => !fora.has(item.id)),
    historico: (state.historico || []).filter((item) => !fora.has(item.fatura_id)),
  };
  return { state: writeLocal(next), excluidas, erros };
}

// Atribui um auditor a varias faturas de uma vez (lote), usado pra corrigir o
// vinculo de uma transportadora cujo nome na fatura nao casa com a carteira.
// So mexe nas faturas informadas que ainda estao SEM auditor.
export async function atribuirAuditorEmLote(state, ids = [], { auditorNome, auditorEmail = '', descricao = '', usuarioNome = 'Gestao' } = {}) {
  const alvo = new Set(ids);
  const agora = new Date().toISOString();
  const afetadas = state.faturas.filter((f) => alvo.has(f.id) && !f.auditor_nome);
  if (!afetadas.length || !auditorNome) return { state, atualizadas: 0 };
  const TAM = 200;
  for (let i = 0; i < afetadas.length; i += TAM) {
    const lote = afetadas.slice(i, i + TAM);
    // eslint-disable-next-line no-await-in-loop
    await safeUpsert('faturas', lote.map((f) => ({ id: f.id, auditor_nome: auditorNome, auditor_email: auditorEmail, updated_at: agora })));
  }
  const historicos = afetadas.map((f) => ({
    id: uid('hist'), fatura_id: f.id, created_at: agora, acao: 'AUDITOR_ATRIBUIDO',
    descricao: descricao || `Auditor ${auditorNome} atribuido em lote.`, usuario_nome: usuarioNome,
  }));
  try {
    for (let i = 0; i < historicos.length; i += 200) {
      // eslint-disable-next-line no-await-in-loop
      await inserirHistorico('auditoria_fatura_historico', historicos.slice(i, i + 200));
    }
  } catch (histError) {
    console.warn('Não foi possível registrar histórico da atribuição em lote.', histError.message || histError);
  }
  const ids2 = new Set(afetadas.map((f) => f.id));
  const next = {
    ...state,
    faturas: state.faturas.map((f) => (ids2.has(f.id) ? { ...f, auditor_nome: auditorNome, auditor_email: auditorEmail, updated_at: agora } : f)),
  };
  return { state: writeLocal(next), atualizadas: afetadas.length };
}

async function consultarResultadosLote(client, lote, comDetalhes) {
  // A listagem precisa apenas do resumo. `detalhes_calculo` pode conter a memoria completa e
  // comparativos de tabelas; so e pedido na geracao de laudo (comDetalhes). O fator de cubagem da tabela vem
  // sempre (campo leve do JSON): a coluna "Peso Tracking" usa o fator da tabela e nao o x300.
  return client
    .from('auditoria_cte_resultados')
    .select(`chave_cte, numero_cte, competencia, cidade_origem, uf_origem, cidade_destino, uf_destino, canal, peso, valor_nf, valor_cte, valor_calculado, valor_calculado_verum, diferenca, diferenca_verum, status_calculo, motivo_sem_calculo, updated_at, fator_cubagem:detalhes_calculo->componentes_base->fatorCubagem, origem_motor:detalhes_calculo->>motor, origem_dist:detalhes_calculo->>dist, origem_tabela:detalhes_calculo->>tabela_nome_aplicada, origem_rota:detalhes_calculo->>rota_nome, origem_cidade:detalhes_calculo->>origem_cidade, origem_destino_cidade:detalhes_calculo->>destino_cidade, origem_transgp_situacao:detalhes_calculo->>transgp_situacao, origem_contratado:detalhes_calculo->>valor_autorizado_viagem, origem_transportadora:detalhes_calculo->>transportadora_tabela${comDetalhes ? ', detalhes_calculo' : ''}`)
    .in('chave_cte', lote);
}

// Enriquecimento: puxa da base reauditada (auditoria_cte_resultados) o que ja
// sabemos de cada CT-e da fatura - rota, peso, canal, competencia e valores.
// E consulta de referencia: falha aqui nao pode travar a tela da fatura.
export async function buscarReferenciaCtes(chaves = [], { comDetalhes = false, lancarErro = false } = {}) {
  const referencia = new Map();
  if (!isSupabaseConfigured() || !chaves.length) return referencia;
  const normalizadas = [...new Set(chaves.map(normalizarChaveCte).filter(Boolean))];
  const client = getSupabaseClient();
  // Com detalhes_calculo cada linha e pesada: lotes pequenos evitam timeout (que antes
  // era engolido e o laudo saia "sem detalhe de calculo").
  const tamanhoLote = comDetalhes ? 25 : 200;
  referencia.falhas = 0;
  for (let inicio = 0; inicio < normalizadas.length; inicio += tamanhoLote) {
    const lote = normalizadas.slice(inicio, inicio + tamanhoLote);
    let { data, error } = await consultarResultadosLote(client, lote, comDetalhes);
    if (error && comDetalhes && lote.length > 1) {
      // Falhou o lote: tenta CT-e a CT-e para nao perder todos.
      data = [];
      error = null;
      for (const unico of lote) {
        // eslint-disable-next-line no-await-in-loop
        const r = await consultarResultadosLote(client, [unico], comDetalhes);
        if (r.error) referencia.falhas += 1; else data.push(...(r.data || []));
      }
    }
    if (error) {
      if (lancarErro) throw new Error(`Erro ao consultar a base: ${error.message}`);
      referencia.falhas += lote.length;
      continue;
    }
    // Podem existir registros duplicados pra mesma chave/competencia (recalculos
    // antigos que inseriram em vez de atualizar) — sempre ficar com o mais
    // recente por updated_at, senao a tela pode pegar um resultado desatualizado
    // (sem detalhe de calculo ou com motivo de uma falha ja corrigida).
    const maisRecente = (atual, novo) => {
      if (!atual) return novo;
      const tAtual = new Date(atual.updated_at || 0).getTime();
      const tNovo = new Date(novo.updated_at || 0).getTime();
      return tNovo >= tAtual ? novo : atual;
    };
    for (const linha of data || []) {
      // Calculado pela DIST = lotacao, inclusive resultados gravados antes de o motor corrigir o canal.
      // DIST encontrada ou canal INTERCOMPANY (padronizado como lotação): exibe LOTACAO
      const row = (linha.origem_dist || linha.canal === 'INTERCOMPANY') ? { ...linha, canal: 'LOTACAO' } : linha;
      const chave = normalizarChaveCte(row.chave_cte);
      if (chave) referencia.set(chave, maisRecente(referencia.get(chave), row));
      const numero = normalizarChaveCte(row.numero_cte);
      if (numero) referencia.set(numero, maisRecente(referencia.get(numero), row));
    }
  }
  // Fallback: CT-e que ainda nao foi calculado na auditoria mas existe no
  // realizado. So enriquece rota/canal/peso/NF (por chave, nunca por numero,
  // que se repete entre emitentes); valores calculados ficam zerados de
  // proposito para nao passar como resultado da auditoria.
  const faltando = normalizadas.filter((chave) => chave.length >= 40 && !referencia.has(chave));
  for (let inicio = 0; inicio < faltando.length; inicio += 200) {
    const lote = faltando.slice(inicio, inicio + 200);
    const { data, error } = await client
      .from('realizado_local_ctes')
      .select('chave_cte, numero_cte, competencia, cidade_origem, uf_origem, ibge_origem, cidade_destino, uf_destino, ibge_destino, canal, peso, valor_nf, valor_cte, updated_at')
      .in('chave_cte', lote);
    if (error) {
      if (lancarErro) throw new Error(`Erro ao consultar o realizado: ${error.message}`);
      break;
    }
    for (const row of data || []) {
      const chave = normalizarChaveCte(row.chave_cte);
      if (!chave || referencia.has(chave)) continue;
      referencia.set(chave, {
        ...row,
        valor_calculado: 0,
        valor_calculado_verum: 0,
        status_calculo: 'SEM_CALCULO',
        motivo_sem_calculo: 'CT-e no realizado, ainda nao calculado na auditoria',
        origem_referencia: 'realizado',
      });
    }
  }
  return referencia;
}

// Corrige no realizado (base dos CT-es) a origem/destino que divergem do
// tracking (ex.: importacao gravou "VITORIA/SE" com IBGE de Vitoria/ES quando o
// tracking diz Serra/ES -> Aracaju/SE). O tracking manda; so corrige quando o
// tracking traz IBGE de origem e destino validos. Depois disso o CT-e pode ser
// recalculado normalmente.
export async function corrigirBaseCtesPeloTracking(chaves = [], onProgress = null) {
  const resultado = { corrigidos: [], iguais: 0, semTracking: 0 };
  const normalizadas = [...new Set((chaves || []).map((c) => String(c || '').replace(/\D/g, '')).filter((c) => c.length >= 40))];
  if (!isSupabaseConfigured() || !normalizadas.length) return resultado;
  const client = getSupabaseClient();
  const dig7 = (v) => String(v || '').replace(/\D/g, '').slice(0, 7);
  for (let inicio = 0; inicio < normalizadas.length; inicio += 100) {
    const lote = normalizadas.slice(inicio, inicio + 100);
    const [{ data: tracking, error: erroTracking }, { data: base, error: erroBase }] = await Promise.all([
      client.from('tracking_rows').select('chave_cte, cidade_origem, uf_origem, ibge_origem, cidade_destino, uf_destino, ibge_destino').in('chave_cte', lote),
      client.from('realizado_local_ctes').select('chave_cte, cidade_origem, uf_origem, ibge_origem, cidade_destino, uf_destino, ibge_destino').in('chave_cte', lote),
    ]);
    if (erroTracking) throw new Error(`Erro ao consultar o tracking: ${erroTracking.message}`);
    if (erroBase) throw new Error(`Erro ao consultar a base de CT-es: ${erroBase.message}`);
    onProgress?.({ etapa: 'consultando', processados: inicio, total: normalizadas.length, corrigidos: resultado.corrigidos.length });
    const trackingPorChave = new Map();
    (tracking || []).forEach((row) => {
      if (dig7(row.ibge_origem).length !== 7 || dig7(row.ibge_destino).length !== 7) return;
      if (!trackingPorChave.has(row.chave_cte)) trackingPorChave.set(row.chave_cte, row);
    });
    let processados = 0;
    for (const atual of base || []) {
      processados += 1;
      onProgress?.({ etapa: 'corrigindo', processados: inicio + processados, total: normalizadas.length, corrigidos: resultado.corrigidos.length });
      const t = trackingPorChave.get(atual.chave_cte);
      if (!t) { resultado.semTracking += 1; continue; }
      if (dig7(t.ibge_origem) === dig7(atual.ibge_origem) && dig7(t.ibge_destino) === dig7(atual.ibge_destino)
        && String(t.uf_origem || '') === String(atual.uf_origem || '') && String(t.uf_destino || '') === String(atual.uf_destino || '')) {
        resultado.iguais += 1;
        continue;
      }
      const novo = {
        cidade_origem: t.cidade_origem, uf_origem: t.uf_origem, ibge_origem: dig7(t.ibge_origem),
        cidade_destino: t.cidade_destino, uf_destino: t.uf_destino, ibge_destino: dig7(t.ibge_destino),
        chave_rota_ibge: `${dig7(t.ibge_origem)}-${dig7(t.ibge_destino)}`,
        updated_at: new Date().toISOString(),
      };
      const { error } = await client.from('realizado_local_ctes').update(novo).eq('chave_cte', atual.chave_cte);
      if (error) throw new Error(`Erro ao corrigir o CT-e na base: ${error.message}`);
      resultado.corrigidos.push({
        chave: atual.chave_cte,
        de: `${atual.cidade_origem}/${atual.uf_origem} → ${atual.cidade_destino}/${atual.uf_destino}`,
        para: `${t.cidade_origem}/${t.uf_origem} → ${t.cidade_destino}/${t.uf_destino}`,
      });
    }
  }
  return resultado;
}

// Grava na base de CT-es (realizado_local_ctes) um CT-e lido do XML. Upsert por
// chave_cte; colunas vazias nao sao enviadas pra nao apagar dado que ja exista.
// Colunas que a tabela nao tiver sao descartadas uma a uma (como no salvamento
// dos detalhes de fatura).
export async function importarCteXmlNaBase(cte = {}, { canal = '' } = {}) {
  if (!isSupabaseConfigured()) throw new Error('Supabase não configurado: não é possível gravar na base de CT-es.');
  const client = getSupabaseClient();
  const agora = new Date().toISOString();
  const { arquivo, ...campos } = cte;
  // Cruza com o Tracking (por chave do CT-e, chave/numero da NF) do mesmo jeito que
  // a importacao por planilha: traz canal, volumes, cubagem e, quando o Tracking
  // tem IBGE valido de origem e destino, a rota dele (o tracking manda).
  let tracking = null;
  let trackingInfo = { encontrado: false };
  try {
    const entrada = { chaveCte: cte.chave_cte, chaveNfe: cte.chave_nfe, notaFiscal: cte.nota_fiscal, numeroCte: cte.numero_cte, peso: cte.peso, pesoDeclarado: cte.peso_declarado, valorNF: cte.valor_nf };
    const mapas = await buscarTrackingParaRealizado([entrada]);
    tracking = obterTrackingDaLinha(entrada, mapas) ? enriquecerRealizadoComTracking([entrada], mapas).linhas[0] : null;
  } catch (erroTracking) {
    console.warn('Tracking indisponivel ao importar XML de CT-e.', erroTracking?.message || erroTracking);
  }
  const dig7 = (v) => String(v || '').replace(/\D/g, '').slice(0, 7);
  if (tracking?.trackingMatch) {
    const rotaTracking = dig7(tracking.ibgeOrigem).length === 7 && dig7(tracking.ibgeDestino).length === 7;
    Object.assign(campos, {
      qtd_volumes: tracking.qtdVolumes || campos.qtd_volumes,
      cubagem: tracking.cubagem || campos.cubagem,
      peso_cubado: tracking.pesoCubado || campos.peso_cubado,
      valor_nf: campos.valor_nf || tracking.valorNF,
      documento_destinatario: campos.documento_destinatario || tracking.documentoDestinatario,
    });
    if (rotaTracking) {
      Object.assign(campos, {
        cidade_origem: tracking.cidadeOrigem, uf_origem: tracking.ufOrigem, ibge_origem: dig7(tracking.ibgeOrigem),
        cidade_destino: tracking.cidadeDestino, uf_destino: tracking.ufDestino, ibge_destino: dig7(tracking.ibgeDestino),
        chave_rota_ibge: `${dig7(tracking.ibgeOrigem)}-${dig7(tracking.ibgeDestino)}`,
      });
    }
    trackingInfo = { encontrado: true, canal: tracking.canal || '', rota: rotaTracking };
  }
  const canalFinal = canal || tracking?.canal || '';
  let linha = { ...campos, canal: canalFinal || undefined, canal_original: canalFinal || undefined, arquivo_origem: `XML ${arquivo || cte.chave_cte}`, ibge_ok: Boolean(cte.ibge_origem && cte.ibge_destino), updated_at: agora };
  linha = Object.fromEntries(Object.entries(linha).filter(([, v]) => v !== undefined && v !== '' && v !== null));
  for (let tentativa = 0; tentativa < 10; tentativa += 1) {
    const { error } = await client.from('realizado_local_ctes').upsert([linha], { onConflict: 'chave_cte' });
    if (!error) return { linha, tracking: trackingInfo };
    const coluna = String(error.message || '').match(/'([^']+)' column/)?.[1];
    if (!coluna || !(coluna in linha)) throw new Error(`Erro ao gravar o CT-e na base: ${error.message}`);
    delete linha[coluna];
  }
  throw new Error('Erro ao gravar o CT-e na base: colunas incompatíveis.');
}

export async function buscarResumoOrigensFaturas(faturaIds = []) {
  const resumo = new Map();
  if (!isSupabaseConfigured() || !faturaIds.length) return resumo;
  const client = getSupabaseClient();
  const ids = [...new Set(faturaIds.filter(Boolean))];
  const detalhes = [];
  for (let inicio = 0; inicio < ids.length; inicio += 100) {
    const { data, error } = await client
      .from('fatura_detalhes')
      .select('fatura_id, chave_cte, numero_cte')
      .in('fatura_id', ids.slice(inicio, inicio + 100));
    if (error) return resumo;
    detalhes.push(...(data || []));
  }

  const porChave = new Map();
  const chaves = [];
  for (const item of detalhes) {
    const chave = normalizarChaveCte(item.chave_cte);
    if (!chave) continue;
    chaves.push(chave);
    if (!porChave.has(chave)) porChave.set(chave, []);
    porChave.get(chave).push(item.fatura_id);
  }

  for (let inicio = 0; inicio < chaves.length; inicio += 200) {
    const lote = [...new Set(chaves.slice(inicio, inicio + 200))];
    const { data, error } = await client
      .from('auditoria_cte_resultados')
      .select('chave_cte, cidade_origem, uf_origem')
      .in('chave_cte', lote);
    if (error) continue;
    for (const row of data || []) {
      const origem = [row.cidade_origem, row.uf_origem].filter(Boolean).join('/');
      if (!origem) continue;
      for (const faturaId of porChave.get(normalizarChaveCte(row.chave_cte)) || []) {
        if (!resumo.has(faturaId)) resumo.set(faturaId, new Map());
        const mapa = resumo.get(faturaId);
        mapa.set(origem, (mapa.get(origem) || 0) + 1);
      }
    }
  }

  return new Map([...resumo.entries()].map(([faturaId, mapa]) => {
    const origens = [...mapa.entries()]
      .map(([origem, qtd]) => ({ origem, qtd }))
      .sort((a, b) => b.qtd - a.qtd || a.origem.localeCompare(b.origem));
    return [faturaId, {
      principal: origens[0]?.origem || '',
      totalOrigens: origens.length,
      origens,
      tooltip: origens.map((item) => `${item.origem}: ${item.qtd} CT-e(s)`).join('\n'),
    }];
  }));
}

// Reauditoria da fatura: cruza cada CT-e (chave) com a base recalculada pelo
// motor (auditoria_cte_resultados), grava calculado/diferenca/status nos
// detalhes e atualiza os agregados e o status da fatura.
// Linhas de fatura importadas so com o numero do CT-e (sem chave): procura a
// chave na base de CT-es pelo numero + raiz do CNPJ da transportadora da fatura
// (numero sozinho repete entre transportadoras) e grava a chave na linha.
export async function vincularChavesDetalhesPorNumero(fatura, detalhes = []) {
  const semChave = (detalhes || []).filter((d) => !normalizarChaveCte(d.chave_cte) && String(d.numero_cte || '').replace(/\D/g, ''));
  if (!semChave.length || !isSupabaseConfigured()) return { detalhes, vinculados: 0, pendentes: semChave.length };
  const client = getSupabaseClient();
  const raizFatura = obterRaizCnpj(fatura?.cnpj_transportadora);
  const numeros = [...new Set(semChave.flatMap((d) => {
    const n = String(d.numero_cte).replace(/\D/g, '');
    return [n, String(Number(n))];
  }))];
  const porNumero = new Map();
  for (let i = 0; i < numeros.length; i += 200) {
    const { data, error } = await client
      .from('realizado_local_ctes')
      .select('chave_cte,numero_cte,cnpj_transportadora,chave_nfe')
      .in('numero_cte', numeros.slice(i, i + 200));
    if (error) throw new Error(`Erro ao buscar CT-es por numero: ${error.message}`);
    for (const row of data || []) {
      const chave = normalizarChaveCte(row.chave_cte);
      if (chave.length !== 44) continue;
      if (raizCnpjValida(raizFatura) && obterRaizCnpj(row.cnpj_transportadora) !== raizFatura) continue;
      const k = String(Number(String(row.numero_cte).replace(/\D/g, '')));
      porNumero.set(k, [...(porNumero.get(k) || []), row]);
    }
  }
  let vinculados = 0;
  const alterados = [];
  const novos = (detalhes || []).map((d) => {
    if (normalizarChaveCte(d.chave_cte)) return d;
    const k = String(Number(String(d.numero_cte || '').replace(/\D/g, '')));
    const candidatos = porNumero.get(k) || [];
    let unicos = [...new Set(candidatos.map((c) => normalizarChaveCte(c.chave_cte)))];
    // Numero repete entre filiais/series da mesma transportadora (ex.: TAM Rio serie 6 x
    // Itajai serie 7). A chave traz o CNPJ do emitente (pos. 7-20) e a serie (pos. 23-25):
    // desempata pelo que a linha da fatura informa.
    if (unicos.length > 1) {
      const emissor = String(d.cnpj_emissor || '').replace(/\D/g, '');
      const serie = String(d.serie_cte ?? '').replace(/\D/g, '');
      const filtrados = unicos.filter((chave) => (
        (emissor.length !== 14 || chave.slice(6, 20) === emissor)
        && (!serie || Number(chave.slice(22, 25)) === Number(serie))
      ));
      if (filtrados.length) unicos = filtrados;
    }
    if (unicos.length !== 1) return d; // sem candidato ou ambiguo: nao chuta
    vinculados += 1;
    const escolhido = candidatos.find((c) => normalizarChaveCte(c.chave_cte) === unicos[0]) || candidatos[0];
    const novo = { ...d, chave_cte: unicos[0], ...(d.chave_nfe ? {} : { chave_nfe: escolhido.chave_nfe || d.chave_nfe }) };
    alterados.push(novo);
    return novo;
  });
  for (let i = 0; i < alterados.length; i += 200) await safeUpsert('fatura_detalhes', alterados.slice(i, i + 200));
  return { detalhes: novos, vinculados, pendentes: semChave.length - vinculados };
}

export async function reauditarFatura(state, fatura, detalhes, usuarioNome = 'Usuario local') {
  if (!isSupabaseConfigured()) {
    throw new Error('Reauditoria disponivel apenas com o Supabase configurado.');
  }
  if (!detalhes?.length) {
    throw new Error('Esta fatura nao possui CT-es vinculados para reauditar.');
  }
  const chaves = [...new Set(detalhes.map((item) => normalizarChaveCte(item.chave_cte)).filter(Boolean))];
  const client = getSupabaseClient();
  const resultados = new Map();
  for (let inicio = 0; inicio < chaves.length; inicio += 200) {
    const lote = chaves.slice(inicio, inicio + 200);
    let { data, error } = await client
      .from('auditoria_cte_resultados')
      .select('chave_cte, numero_cte, valor_cte, valor_calculado, valor_calculado_verum, diferenca, diferenca_verum, competencia, status_calculo, motivo_sem_calculo, detalhes_calculo, updated_at')
      .in('chave_cte', lote);
    if (error && String(error.message || '').includes('detalhes_calculo')) {
      ({ data, error } = await client
        .from('auditoria_cte_resultados')
        .select('chave_cte, numero_cte, valor_cte, valor_calculado, valor_calculado_verum, diferenca, diferenca_verum, competencia, status_calculo, motivo_sem_calculo, updated_at')
        .in('chave_cte', lote));
    }
    if (error) throw new Error(`Erro ao consultar a base reauditada: ${error.message}`);
    for (const row of data || []) {
      const guardarMaisRecente = (chave) => {
        if (!chave) return;
        const anterior = resultados.get(chave);
        const dataAnterior = new Date(anterior?.updated_at || 0).getTime();
        const dataAtual = new Date(row.updated_at || 0).getTime();
        if (!anterior || dataAtual >= dataAnterior) resultados.set(chave, row);
      };
      guardarMaisRecente(normalizarChaveCte(row.chave_cte));
      const numero = normalizarChaveCte(row.numero_cte);
      guardarMaisRecente(numero);
    }
  }

  // Saldos autorizados pelo gestor do transporte (B2C/Atacado) por chave de CT-e
  // ou NF: somam ao calculado na comparacao, sem tocar no motor.
  const saldosAutorizados = await carregarSaldosAutorizadosPorChave(
    detalhes.flatMap((item) => [item.chave_cte, item.chave_nfe]),
  );
  const { detalhes: atualizados, resumo } = aplicarReauditoriaDetalhes(detalhes, resultados, saldosAutorizados);
  for (let inicio = 0; inicio < atualizados.length; inicio += 200) {
    await safeUpsert('fatura_detalhes', atualizados.slice(inicio, inicio + 200));
  }

  // Diferenca da fatura = valor_fatura (confiavel, vem da aba Faturas) menos
  // o calculado total — nao a soma da diferenca de cada CT-e (resumo.valorDivergente),
  // que fica errada quando o valor_frete por CT-e veio zerado/incompleto no
  // arquivo mas o total da fatura esta correto.
  const diferencaFatura = Number((Number(fatura.valor_fatura || 0) - resumo.valorCalculado).toFixed(2));
  const statusNovo = resumo.divergentes > 0 ? 'COM_DIVERGENCIA' : 'REAUDITADA_CENTRAL';
  const next = await atualizarFaturaAuditoria(state, {
    ...fatura,
    valor_calculado: resumo.valorCalculado,
    diferenca: diferencaFatura,
    ctes_auditados: resumo.total - resumo.semCalculo,
    ctes_divergentes: resumo.divergentes,
    ctes_sem_calculo: resumo.semCalculo,
    status: statusNovo,
  }, {
    acao: 'REAUDITORIA_CONCLUIDA',
    status_anterior: fatura.status,
    status_novo: statusNovo,
    descricao: `${resumo.total} CT-e(s) reauditado(s): ${resumo.divergentes} divergente(s), ${resumo.semCalculo} sem calculo.`,
    usuario_nome: usuarioNome,
  });
  next.detalhes = { ...next.detalhes, [fatura.id]: atualizados };
  return writeLocal(next);
}

export async function vincularNovaFatura(state, original, nova, usuarioNome = 'Usuario local') {
  if (!original?.id || !nova?.id || original.id === nova.id) {
    throw new Error('Selecione uma nova fatura diferente da original.');
  }
  if (original.substituida_por_id) {
    throw new Error('Esta fatura ja possui uma substituta vinculada.');
  }
  let next = await atualizarFaturaAuditoria(state, {
    ...original,
    substituida_por_id: nova.id,
    status: 'SUBSTITUIDA',
  }, {
    acao: 'FATURA_SUBSTITUIDA',
    status_anterior: original.status,
    status_novo: 'SUBSTITUIDA',
    descricao: `Substituida pela fatura ${nova.numero_fatura} (${nova.transportadora}).`,
    metadata: { nova_fatura_id: nova.id, nova_fatura_numero: nova.numero_fatura },
    usuario_nome: usuarioNome,
  });
  next = await atualizarFaturaAuditoria(next, { ...nova }, {
    acao: 'VINCULADA_COMO_SUBSTITUTA',
    descricao: `Substitui a fatura ${original.numero_fatura} (${original.transportadora}).`,
    metadata: { fatura_original_id: original.id, fatura_original_numero: original.numero_fatura },
    usuario_nome: usuarioNome,
  });
  return next;
}

export async function salvarCarteiraAuditoria(state, carteira) {
  // ...carteira precisa vir ANTES do id: se carteira.id for null (transportadora
  // sem carteira ainda), colocar id: antes seria sobrescrito de volta pra null
  // pelo spread — e o insert falha com "null value in column id" (not-null).
  const payload = { ...carteira, id: carteira.id || uid('cart'), updated_at: new Date().toISOString() };
  const existe = state.carteiras.some((item) => item.id === payload.id);
  const next = { ...state, carteiras: existe
    ? state.carteiras.map((item) => item.id === payload.id ? payload : item)
    : [...state.carteiras, payload] };
  await safeUpsert('auditoria_carteiras', payload);
  return writeLocal(next);
}

/**
 * Registra 1 evento de troca de auditor por transportadora, independente de
 * ela ter fatura vinculada (o historico de fatura so grava se houver fatura
 * relacionada na hora da atribuicao). E' esse registro que responde "quem
 * era responsavel pela transportadora X na data Y".
 */
export async function registrarHistoricoCarteiraAuditoria({ transportadora, auditorNome, auditorEmail, atribuidoPor }) {
  const payload = {
    id: uid('cart-hist'),
    transportadora,
    auditor_nome: auditorNome || '',
    auditor_email: auditorEmail || '',
    atribuido_por: atribuidoPor || '',
    atribuido_em: new Date().toISOString(),
  };
  try {
    await safeUpsert('auditoria_carteiras_historico', payload);
  } catch (error) {
    // Nao deixa a atribuicao do auditor falhar so porque o historico nao
    // gravou (ex.: migration da tabela auditoria_carteiras_historico ainda
    // nao rodou no banco). A atribuicao em si (auditoria_carteiras/faturas)
    // ja foi salva antes desta chamada.
    console.warn('Não foi possível registrar histórico de carteira.', error.message || error);
  }
  return payload;
}

// Espelha o auditor da carteira nas faturas ABERTAS e ainda sem auditor
// dessa transportadora. Usada fora do modulo de auditoria (ex.: tela de
// Transportadoras em Ferramentas), que so grava em auditoria_carteiras e,
// sem isso, deixava as faturas existentes com "SEM AUDITOR DEFINIDO" mesmo
// depois de a transportadora ja ter responsavel definido.
// `matchesTransportadora(nomeFatura)` decide o casamento de nome (o chamador
// resolve vinculo/normalizacao do jeito que ja usa) — faturas com outro
// auditor ja definido nunca sao tocadas aqui (evita pisar em atribuicao
// alheia sem o fluxo de confirmacao que existe no Centro de Gestores).
// Casamento em duas etapas: primeiro tenta pela raiz do CNPJ da carteira
// (mais confiavel, imune a variacao de nome/razao social), so cai pro nome
// com vinculo manual (matchesTransportadora) quando a carteira nao tem CNPJ
// cadastrado ou a fatura nao tem CNPJ pra comparar.
function raizBateComCarteira(fatura, raizCarteira, cnpjCarteiraValido, matchesTransportadora) {
  if (cnpjCarteiraValido) {
    const raizFatura = obterRaizCnpj(fatura.cnpj_transportadora);
    if (raizCnpjValida(raizFatura)) return raizFatura === raizCarteira;
  }
  return matchesTransportadora(fatura.transportadora);
}

// Le as faturas da transportadora antes de decidir o que propagar — usado
// pra saber se precisa perguntar (tem fatura aberta com OUTRO auditor? tem
// encerrada sem nenhum?) antes de chamar propagarAuditorParaFaturas. Mesmo
// casamento em 2 etapas (CNPJ, depois nome+vinculo) do propagar.
export async function analisarImpactoAuditor({ novoAuditorNome, matchesTransportadora, cnpjTransportadora }) {
  if (!isSupabaseConfigured() || typeof matchesTransportadora !== 'function') return { abertasComOutroAuditor: 0, encerradasSemAuditor: 0 };
  const client = getSupabaseClient();
  const { data, error } = await client.from('faturas').select('id, transportadora, cnpj_transportadora, status, auditor_nome');
  if (error) return { abertasComOutroAuditor: 0, encerradasSemAuditor: 0 };
  const raizCarteira = obterRaizCnpj(cnpjTransportadora);
  const cnpjCarteiraValido = raizCnpjValida(raizCarteira);
  const daTransportadora = (data || []).filter((f) => raizBateComCarteira(f, raizCarteira, cnpjCarteiraValido, matchesTransportadora));
  return {
    abertasComOutroAuditor: daTransportadora.filter((f) => !ENCERRADOS.has(f.status) && f.auditor_nome && f.auditor_nome !== novoAuditorNome).length,
    encerradasSemAuditor: daTransportadora.filter((f) => ENCERRADOS.has(f.status) && !f.auditor_nome).length,
  };
}

// `transferirAbertas`: faturas abertas com OUTRO auditor tambem mudam pro
// novo (default false = so preenche o que estava vazio, comportamento
// seguro de sempre). `atualizarEncerradasAgora`: faturas ja encerradas
// (pagas/canceladas) sem nenhum auditor recebem `auditorAntigoNome` (o dono
// anterior da carteira, preenchimento provisorio ate a base historica
// entrar) ou o novo auditor se nunca teve um antes. Encerrada que JA TEM
// auditor nunca muda, em nenhum caso — preserva a metrica de delegacao.
export async function propagarAuditorParaFaturas({
  auditorNome, auditorEmail, atribuidoPor, matchesTransportadora, cnpjTransportadora,
  transferirAbertas = false, atualizarEncerradasAgora = false, auditorAntigoNome = null, auditorAntigoEmail = '',
}) {
  if (!isSupabaseConfigured() || !auditorNome || typeof matchesTransportadora !== 'function') return { atualizadas: 0 };
  const client = getSupabaseClient();
  const { data, error } = await client.from('faturas').select('id, transportadora, cnpj_transportadora, status, auditor_nome');
  if (error) {
    console.warn('Não foi possível carregar faturas para propagar auditor.', error.message || error);
    return { atualizadas: 0 };
  }
  const raizCarteira = obterRaizCnpj(cnpjTransportadora);
  const cnpjCarteiraValido = raizCnpjValida(raizCarteira);
  const daTransportadora = (data || []).filter((f) => raizBateComCarteira(f, raizCarteira, cnpjCarteiraValido, matchesTransportadora));

  const preenchimentoEncerradas = auditorAntigoNome
    ? { auditor_nome: auditorAntigoNome, auditor_email: auditorAntigoEmail || '' }
    : { auditor_nome: auditorNome, auditor_email: auditorEmail || '' };

  const alvo = [];
  daTransportadora.forEach((f) => {
    if (ENCERRADOS.has(f.status)) {
      if (f.auditor_nome || !atualizarEncerradasAgora) return;
      alvo.push({ id: f.id, ...preenchimentoEncerradas, descricao: `Preenchimento provisorio (${preenchimentoEncerradas.auditor_nome}) ao atribuir carteira a ${auditorNome}.` });
      return;
    }
    if (f.auditor_nome && f.auditor_nome !== auditorNome && !transferirAbertas) return;
    alvo.push({ id: f.id, auditor_nome: auditorNome, auditor_email: auditorEmail || '', descricao: `Carteira atribuida a ${auditorNome}.` });
  });
  if (!alvo.length) return { atualizadas: 0 };
  const agora = new Date().toISOString();
  await safeUpsert('faturas', alvo.map((f) => ({ id: f.id, auditor_nome: f.auditor_nome, auditor_email: f.auditor_email, updated_at: agora })));
  try {
    await inserirHistorico('auditoria_fatura_historico', alvo.map((f) => ({
      id: uid('hist'), fatura_id: f.id, created_at: agora,
      acao: 'AUDITOR_ATRIBUIDO', descricao: f.descricao, usuario_nome: atribuidoPor || 'Gestao',
    })));
  } catch (histError) {
    console.warn('Não foi possível registrar histórico de atribuição em massa.', histError.message || histError);
  }
  return { atualizadas: alvo.length };
}

// Passivo antigo: faturas ja encerradas (pagas/canceladas/etc) sem nenhum
// auditor, de antes do fluxo atual de atribuicao existir. Usa o campo
// `usuario` da base Verum (fatura_detalhes — quem enviou cada CT-e pro
// pagamento) como fonte real do auditor da epoca, em vez de um chute.
// Acao manual, chamada sob demanda (nao roda sozinha) — varre a base de
// CT-es fatura por fatura e pode pesar em bases grandes.
export async function preencherAuditorPagasPeloHistoricoCte({ usuarioNome } = {}) {
  if (!isSupabaseConfigured()) return { corrigidas: 0, semUsuarioNoCte: 0 };
  const client = getSupabaseClient();
  const { data: faturas, error } = await client.from('faturas').select('id, status, auditor_nome');
  if (error) throw new Error(error.message || 'Erro ao carregar faturas.');
  const pendentes = (faturas || []).filter((f) => ENCERRADOS.has(f.status) && !f.auditor_nome);
  if (!pendentes.length) return { corrigidas: 0, semUsuarioNoCte: 0 };

  const usuarioPorFatura = new Map();
  const CHUNK = 300;
  for (let inicio = 0; inicio < pendentes.length; inicio += CHUNK) {
    const lote = pendentes.slice(inicio, inicio + CHUNK).map((f) => f.id);
    // eslint-disable-next-line no-await-in-loop
    const { data, error: errDetalhes } = await client.from('fatura_detalhes').select('fatura_id, usuario').in('fatura_id', lote);
    if (errDetalhes) throw new Error(errDetalhes.message || 'Erro ao consultar histórico de CT-es.');
    (data || []).forEach((linha) => {
      const nome = String(linha.usuario || '').trim();
      if (!nome) return;
      const contagem = usuarioPorFatura.get(linha.fatura_id) || new Map();
      contagem.set(nome, (contagem.get(nome) || 0) + 1);
      usuarioPorFatura.set(linha.fatura_id, contagem);
    });
  }

  const alvoCte = pendentes
    .map((f) => {
      const contagem = usuarioPorFatura.get(f.id);
      if (!contagem || !contagem.size) return null;
      const nomeMaisFrequente = [...contagem.entries()].sort((a, b) => b[1] - a[1])[0][0];
      return { id: f.id, auditor_nome: nomeMaisFrequente, descricao: 'Preenchido a partir do histórico Verum (usuário que enviou o CT-e para pagamento).' };
    })
    .filter(Boolean);

  // Sobrou sem usuario no CT-e: tenta pela trilha de eventos da fatura
  // (auditoria_fatura_historico) — nomes genericos ('Sistema', 'Gestao',
  // vazio) nao contam, só quem realmente mexeu na fatura em algum momento.
  const idsResolvidosCte = new Set(alvoCte.map((f) => f.id));
  const semUsuarioCte = pendentes.filter((f) => !idsResolvidosCte.has(f.id));
  const NOMES_GENERICOS = new Set(['', 'SISTEMA', 'GESTAO', 'GESTÃO', 'USUARIO LOCAL', 'FINANCEIRO']);
  const usuarioPorFaturaHistorico = new Map();
  for (let inicio = 0; inicio < semUsuarioCte.length; inicio += CHUNK) {
    const lote = semUsuarioCte.slice(inicio, inicio + CHUNK).map((f) => f.id);
    // eslint-disable-next-line no-await-in-loop
    const { data, error: errHistorico } = await client.from('auditoria_fatura_historico').select('fatura_id, usuario_nome').in('fatura_id', lote);
    if (errHistorico) throw new Error(errHistorico.message || 'Erro ao consultar histórico de eventos da fatura.');
    (data || []).forEach((linha) => {
      const nome = String(linha.usuario_nome || '').trim();
      if (NOMES_GENERICOS.has(nome.toUpperCase())) return;
      const contagem = usuarioPorFaturaHistorico.get(linha.fatura_id) || new Map();
      contagem.set(nome, (contagem.get(nome) || 0) + 1);
      usuarioPorFaturaHistorico.set(linha.fatura_id, contagem);
    });
  }
  const alvoHistorico = semUsuarioCte
    .map((f) => {
      const contagem = usuarioPorFaturaHistorico.get(f.id);
      if (!contagem || !contagem.size) return null;
      const nomeMaisFrequente = [...contagem.entries()].sort((a, b) => b[1] - a[1])[0][0];
      return { id: f.id, auditor_nome: nomeMaisFrequente, descricao: 'Preenchido a partir da trilha de eventos da fatura (histórico de atendimento).' };
    })
    .filter(Boolean);

  const alvo = [...alvoCte, ...alvoHistorico];
  if (!alvo.length) return { corrigidas: 0, semUsuarioNoCte: pendentes.length };

  const agora = new Date().toISOString();
  await safeUpsert('faturas', alvo.map((f) => ({ id: f.id, auditor_nome: f.auditor_nome, auditor_email: '', updated_at: agora })));
  try {
    await inserirHistorico('auditoria_fatura_historico', alvo.map((f) => ({
      id: uid('hist'), fatura_id: f.id, created_at: agora,
      acao: 'AUDITOR_ATRIBUIDO', descricao: f.descricao, usuario_nome: usuarioNome || 'Gestao',
    })));
  } catch (histError) {
    console.warn('Não foi possível registrar histórico de preenchimento retroativo.', histError.message || histError);
  }
  return { corrigidas: alvo.length, semUsuarioNoCte: pendentes.length - alvo.length };
}

// Lista leve de carteiras (transportadora -> auditor), sem o resto do estado
// da plataforma de auditoria. Usada em telas fora do módulo de auditoria que
// só precisam saber quem é o auditor responsável por cada transportadora.
export async function listarCarteirasAuditoria() {
  if (!isSupabaseConfigured()) return [];
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('auditoria_carteiras')
    .select('id, transportadora, cnpj_transportadora, auditor_nome, auditor_email');
  if (error) {
    console.warn('Não foi possível carregar carteiras de auditoria.', error.message || error);
    return [];
  }
  return data || [];
}

// Mapa raiz do CNPJ -> nome oficial da transportadora no cadastro. Considera o
// CNPJ da transportadora e o das origens (filiais). Raiz ambigua (mais de uma
// transportadora) fica de fora, para nunca renomear fatura no chute.
export async function carregarMapaNomeOficialPorRaizCnpj() {
  const mapa = new Map();
  if (!isSupabaseConfigured()) return mapa;
  const client = getSupabaseClient();
  // Consultas sem paginar ficam limitadas a 1000 linhas pelo Supabase.
  const [transportadoras, origens] = await Promise.all([
    paginarTudo(client, 'transportadoras', 'id, nome, cnpj, cnpj_raiz'),
    paginarTudo(client, 'origens', 'id, transportadora_id, cnpj, cnpj_raiz'),
  ]);
  const porId = new Map((transportadoras || []).map((item) => [item.id, item.nome]));
  const candidatos = new Map();
  const registrar = (raizBruta, id) => {
    const raiz = obterRaizCnpj(raizBruta);
    if (!raizCnpjValida(raiz) || !porId.has(id)) return;
    if (!candidatos.has(raiz)) candidatos.set(raiz, new Set());
    candidatos.get(raiz).add(id);
  };
  (transportadoras || []).forEach((item) => registrar(item.cnpj_raiz || item.cnpj, item.id));
  (origens || []).forEach((item) => registrar(item.cnpj_raiz || item.cnpj, item.transportadora_id));
  candidatos.forEach((ids, raiz) => {
    if (ids.size === 1) mapa.set(raiz, porId.get([...ids][0]));
  });
  return mapa;
}

// Corrige faturas ja gravadas cujo nome nao bate com o cadastro mas cujo CNPJ
// bate: grava o nome oficial (filtros/carteira passam a funcionar) e, se a
// fatura esta sem auditor, aplica o da carteira da transportadora.
export async function corrigirNomesFaturasPorCnpj({ usuarioNome = 'Sistema' } = {}) {
  if (!isSupabaseConfigured()) return { renomeadas: 0, comAuditor: 0 };
  const client = getSupabaseClient();
  const [mapa, carteiras, faturas] = await Promise.all([
    carregarMapaNomeOficialPorRaizCnpj(),
    listarCarteirasAuditoria(),
    paginarTudo(client, 'faturas', 'id, transportadora, cnpj_transportadora, auditor_nome, auditor_email, status'),
  ]);
  const carteiraPorNome = new Map();
  (carteiras || []).forEach((c) => { if (c.auditor_nome) carteiraPorNome.set(normalizarTexto(c.transportadora), c); });
  const agora = new Date().toISOString();
  const alvo = [];
  (faturas || []).forEach((f) => {
    const oficial = mapa.get(obterRaizCnpj(f.cnpj_transportadora));
    if (!oficial) return;
    const nomeDiferente = normalizarTexto(oficial) !== normalizarTexto(f.transportadora);
    const carteira = !f.auditor_nome && !ENCERRADOS.has(f.status) ? carteiraPorNome.get(normalizarTexto(oficial)) : null;
    if (!nomeDiferente && !carteira) return;
    // Upsert em lote preenche com NULL a coluna que falta em alguma linha: toda
    // linha leva auditor_nome/auditor_email (o atual quando nao ha carteira),
    // senao o auditor das faturas sem carteira no mesmo lote e apagado.
    alvo.push({
      id: f.id,
      transportadora: oficial,
      auditor_nome: carteira ? carteira.auditor_nome : (f.auditor_nome ?? null),
      auditor_email: carteira ? (carteira.auditor_email || '') : (f.auditor_email ?? null),
      updated_at: agora,
      _antes: f.transportadora,
      _carteira: Boolean(carteira),
    });
  });
  if (!alvo.length) return { renomeadas: 0, comAuditor: 0 };
  await safeUpsert('faturas', alvo.map(({ _antes, _carteira, ...row }) => row));
  try {
    await inserirHistorico('auditoria_fatura_historico', alvo.map((f) => ({
      id: uid('hist'), fatura_id: f.id, created_at: agora,
      acao: 'TRANSPORTADORA_CORRIGIDA_CNPJ',
      descricao: `Transportadora "${f._antes}" corrigida para "${f.transportadora}" pelo CNPJ.${f._carteira ? ` Auditor ${f.auditor_nome} aplicado pela carteira.` : ''}`,
      usuario_nome: usuarioNome,
    })));
  } catch (histError) {
    console.warn('Não foi possível registrar histórico da correção por CNPJ.', histError.message || histError);
  }
  return { renomeadas: alvo.length, comAuditor: alvo.filter((f) => f._carteira).length };
}

export async function listarHistoricoCarteiraAuditoria(transportadora) {
  if (!isSupabaseConfigured()) return [];
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('auditoria_carteiras_historico')
    .select('id, transportadora, auditor_nome, auditor_email, atribuido_por, atribuido_em')
    .eq('transportadora', transportadora)
    .order('atribuido_em', { ascending: false });
  if (error) throw new Error(error.message || 'Erro ao carregar histórico da carteira.');
  return data || [];
}

export async function registrarDoccob(state, doccob) {
  const payload = { id: uid('doccob'), created_at: new Date().toISOString(), ...doccob };
  const next = { ...state, doccobs: [payload, ...(state.doccobs || [])] };
  await safeUpsert('auditoria_doccobs', payload);
  return writeLocal(next);
}

// O numero do protocolo é gerado no cliente a partir do estado carregado: dois
// usuários simultâneos podem gerar o mesmo. A unique do banco barra a colisão e
// aqui tentamos de novo com o próximo número em vez de estourar para o usuário.
async function salvarComProtocoloUnico(table, montarPayload, prefixo, existentes) {
  const usados = existentes.map((item) => item?.protocolo).filter(Boolean);
  // O estado local pode estar sem os protocolos ja gravados (ou incompleto): parte do
  // maior numero que ja existe no banco, senao as tentativas batem nos numeros usados.
  try {
    const inicio = `${prefixo}-${new Date().getFullYear()}-`;
    const { data } = await getSupabaseClient().from(table).select('protocolo').like('protocolo', `${inicio}%`).order('protocolo', { ascending: false }).limit(5);
    (data || []).forEach((linha) => linha?.protocolo && usados.push(linha.protocolo));
  } catch { /* segue com o estado local */ }
  for (let tentativa = 0; tentativa < 8; tentativa += 1) {
    const protocolo = gerarProtocolo(prefixo, usados);
    const payload = montarPayload(protocolo);
    try {
      await safeUpsert(table, payload);
      return payload;
    } catch (error) {
      if (!/duplicate key|23505/i.test(error?.message || '')) throw error;
      usados.push(protocolo);
    }
  }
  throw new Error(`Nao foi possivel gerar um protocolo ${prefixo} unico. Atualize a pagina e tente novamente.`);
}

export async function criarProtocoloFinanceiro(state, dados) {
  const montar = (protocolo) => ({
    id: uid('fin'),
    protocolo,
    status: 'ENVIADO',
    created_at: new Date().toISOString(),
    ...dados,
  });
  const payload = isSupabaseConfigured()
    ? await salvarComProtocoloUnico('financeiro_protocolos', montar, 'FIN', state.protocolos)
    : montar(gerarProtocolo('FIN', state.protocolos));
  const next = { ...state, protocolos: [payload, ...state.protocolos] };
  return writeLocal(next);
}

export async function criarSolicitacaoFinanceira(state, dados) {
  const montar = (protocolo) => ({
    id: uid('fin-sla'),
    protocolo,
    status: 'ABERTA',
    created_at: new Date().toISOString(),
    ...dados,
  });
  const payload = isSupabaseConfigured()
    ? await salvarComProtocoloUnico('financeiro_solicitacoes', montar, 'FIN-SLA', state.solicitacoes)
    : montar(gerarProtocolo('FIN-SLA', state.solicitacoes));
  const next = { ...state, solicitacoes: [payload, ...state.solicitacoes] };
  return writeLocal(next);
}

// Fecha o protocolo do dia: os protocolos selecionados passam a pertencer ao lote
// (a planilha enviada ao Financeiro sai desse lote).
export async function fecharLoteProtocolos(state, ids = [], lote) {
  if (!ids.length || !lote) return state;
  if (isSupabaseConfigured()) {
    const { error } = await getSupabaseClient().from('financeiro_protocolos').update({ lote, updated_at: new Date().toISOString() }).in('id', ids);
    if (error) throw new Error(error.message || 'Erro ao fechar o lote.');
  }
  const alvo = new Set(ids);
  return writeLocal({ ...state, protocolos: (state.protocolos || []).map((item) => (alvo.has(item.id) ? { ...item, lote } : item)) });
}

export async function atenderSolicitacaoFinanceira(state, solicitacao, atendimento) {
  const agora = new Date().toISOString();
  const statusAnterior = solicitacao.status;
  const payload = {
    ...solicitacao,
    status: atendimento.status,
    responsavel_id: atendimento.responsavel_id || solicitacao.responsavel_id || null,
    responsavel_nome: atendimento.responsavel_nome || solicitacao.responsavel_nome || 'Financeiro',
    concluido_em: atendimento.status === 'CONCLUIDA' ? agora : null,
    updated_at: agora,
  };
  const evento = {
    id: uid('fin-hist'),
    solicitacao_id: solicitacao.id,
    acao: atendimento.status,
    comentario: atendimento.comentario || '',
    anexos: atendimento.anexo_nome ? [{ nome: atendimento.anexo_nome }] : [],
    usuario_id: atendimento.usuario_id || '',
    usuario_nome: atendimento.usuario_nome || '',
    created_at: agora,
  };
  const next = {
    ...state,
    solicitacoes: state.solicitacoes.map((item) => item.id === solicitacao.id ? payload : item),
    solicitacaoHistorico: [evento, ...(state.solicitacaoHistorico || [])],
  };
  if (isSupabaseConfigured()) {
    // Update condicional: se outro usuario ja concluiu a solicitacao, nao
    // sobrescreve o atendimento dele — avisa para recarregar a fila.
    const client = getSupabaseClient();
    const { data, error } = await client
      .from('financeiro_solicitacoes')
      .update({
        status: payload.status,
        responsavel_id: payload.responsavel_id,
        responsavel_nome: payload.responsavel_nome,
        concluido_em: payload.concluido_em,
        updated_at: payload.updated_at,
      })
      .eq('id', solicitacao.id)
      .neq('status', 'CONCLUIDA')
      .select('id');
    if (error) throw new Error(`Erro ao atender solicitacao: ${error.message}`);
    if (!data?.length) {
      throw new Error('Esta solicitacao ja foi concluida por outro usuario. Recarregue a pagina para atualizar a fila.');
    }
    await inserirHistorico('financeiro_solicitacao_historico', evento);
  }
  return writeLocal(next);
}

export async function salvarBoletoFinanceiro(state, boleto) {
  const payload = { id: boleto.id || uid('bol'), ...boleto, updated_at: new Date().toISOString() };
  const existe = state.boletos.some((item) => item.fatura_id === payload.fatura_id);
  const next = { ...state, boletos: existe
    ? state.boletos.map((item) => item.fatura_id === payload.fatura_id ? { ...item, ...payload } : item)
    : [payload, ...state.boletos] };
  await safeUpsert('financeiro_boletos', payload);
  return writeLocal(next);
}

export async function salvarPagamentosFinanceiros(state, pagamentos) {
  const novos = pagamentos.map((item) => ({ id: item.id || uid('pag'), imported_at: new Date().toISOString(), ...item }));
  const next = { ...state, pagamentos: [...novos, ...state.pagamentos] };
  if (isSupabaseConfigured()) {
    const client = getSupabaseClient();
    await client.from('financeiro_pagamentos').upsert(novos, { onConflict: 'id' });
  }
  return writeLocal(next);
}

// Importacao de relatorios grandes (ex.: exportacao SAP com dezenas de
// milhares de linhas de toda a empresa): grava só os pagamentos que
// casaram com uma fatura (os demais nao dizem respeito a fretes) e em
// lotes, pra nao estourar o limite de uma unica chamada ao Supabase nem
// travar a aba com uma tabela gigante.
// Um lancamento contabil de uma fatura e' uma linha so: chave = fatura +
// lancamento + valor. Reimportar o mesmo arquivo nao duplica - a linha
// existente e' reaproveitada e so e' regravada se algo mudou. Campo vazio no
// arquivo novo nunca apaga dado que ja existia (ex.: partida/data de
// pagamento), e uma linha compensada nao volta a "partida lancada".
const CAMPOS_PAGAMENTO_COMPARAVEIS = [
  'fatura_id', 'numero_fatura', 'resultado', 'valor_pago', 'diferenca', 'data_pagamento',
  'documento_compensacao', 'partida', 'lancamento_contabil', 'data_lancamento', 'origem',
];
const RANK_RESULTADO_PAGAMENTO = { PAGO: 3, DIVERGENTE: 3, LANCADA_FINANCEIRO: 2, PARTIDA_LANCADA: 1 };

function chavePagamento(item) {
  return `${item.fatura_id}|${String(item.lancamento_contabil || '').trim()}|${Math.round(Number(item.valor_pago || 0) * 100)}`;
}

function campoVazio(valor) {
  return valor == null || valor === '';
}

function mesclarPagamento(existente, novo) {
  if (!existente) return novo;
  const rank = (item) => RANK_RESULTADO_PAGAMENTO[item.resultado] || 0;
  const [base, outro] = rank(novo) >= rank(existente) ? [novo, existente] : [existente, novo];
  const mesclado = { ...existente };
  for (const campo of CAMPOS_PAGAMENTO_COMPARAVEIS) {
    mesclado[campo] = campoVazio(base[campo]) ? (outro[campo] ?? null) : base[campo];
  }
  return mesclado;
}

function pagamentoIgual(a, b) {
  return CAMPOS_PAGAMENTO_COMPARAVEIS.every((campo) => {
    const x = a[campo];
    const y = b[campo];
    if (campo === 'valor_pago' || campo === 'diferenca') return Number(x || 0) === Number(y || 0);
    return (campoVazio(x) ? null : String(x)) === (campoVazio(y) ? null : String(y));
  });
}

async function pagamentosExistentesDasFaturas(client, faturaIds) {
  const existentes = [];
  const TAM = 50;
  for (let inicio = 0; inicio < faturaIds.length; inicio += TAM) {
    const chunk = faturaIds.slice(inicio, inicio + TAM);
    for (let pagina = 0; ; pagina += 1) {
      const { data, error } = await client.from('financeiro_pagamentos').select('*')
        .in('fatura_id', chunk).order('id').range(pagina * 1000, pagina * 1000 + 999);
      if (error) throw new Error(`Erro ao ler pagamentos existentes: ${error.message}`);
      existentes.push(...(data || []));
      if ((data || []).length < 1000) break;
    }
  }
  return existentes;
}

// Devolve, das faturas tocadas pelo arquivo, TODOS os lancamentos ja
// consolidados (arquivo novo + o que ja estava no banco), pra quem chama
// decidir a ultima partida/lancamento por data sem depender so do arquivo.
export async function salvarPagamentosFinanceirosEmLote(pagamentosConciliados, onProgress) {
  // transportadora/compensado/cnpj sao so pra conciliar e exibir na tela -
  // nao existem em financeiro_pagamentos.
  // campos_vinculo (evidencia do casamento) vai para a fatura, nao para financeiro_pagamentos:
  // sai do upsert e volta so no retorno em memoria.
  const doArquivo = new Map();
  const camposPorChave = new Map();
  for (const item of pagamentosConciliados.filter((p) => p.fatura_id)) {
    const { transportadora, compensado, cnpj, atribuicao, campos_vinculo, empresa, moeda, vencimento, ...limpo } = item;
    const chave = chavePagamento(limpo);
    doArquivo.set(chave, mesclarPagamento(doArquivo.get(chave), limpo));
    if (campos_vinculo) camposPorChave.set(chave, campos_vinculo);
  }
  const comEvidencia = (item) => {
    const campos = camposPorChave.get(chavePagamento(item));
    return campos ? { ...item, campos_vinculo: campos } : item;
  };
  if (!isSupabaseConfigured() || !doArquivo.size) {
    return [...doArquivo.values()].map((item) => comEvidencia({ id: item.id || uid('pag'), ...item }));
  }

  const client = getSupabaseClient();
  const faturaIds = [...new Set([...doArquivo.values()].map((item) => item.fatura_id))];
  const existentes = await pagamentosExistentesDasFaturas(client, faturaIds);
  const existentePorChave = new Map();
  for (const linha of existentes) {
    const chave = chavePagamento(linha);
    const atual = existentePorChave.get(chave);
    // Duplicatas antigas da mesma chave: a melhor prevalece, o id do primeiro fica.
    existentePorChave.set(chave, atual ? { ...mesclarPagamento(atual, linha), id: atual.id } : linha);
  }

  const paraSalvar = [];
  const finalPorChave = new Map(existentePorChave);
  for (const [chave, novo] of doArquivo) {
    const existente = existentePorChave.get(chave);
    const final = existente
      ? { ...mesclarPagamento(existente, novo), id: existente.id, imported_at: existente.imported_at }
      : { id: novo.id || uid('pag'), imported_at: new Date().toISOString(), ...novo };
    finalPorChave.set(chave, final);
    if (!existente || !pagamentoIgual(existente, final)) {
      paraSalvar.push({ ...final, imported_at: new Date().toISOString() });
    }
  }

  const LOTE = 500;
  for (let inicio = 0; inicio < paraSalvar.length; inicio += LOTE) {
    const lote = paraSalvar.slice(inicio, inicio + LOTE);
    const { error } = await client.from('financeiro_pagamentos').upsert(lote, { onConflict: 'id' });
    if (error) throw new Error(`Erro ao salvar pagamentos: ${error.message}`);
    onProgress?.({ carregados: Math.min(inicio + LOTE, paraSalvar.length), total: paraSalvar.length });
  }
  const ids = new Set(faturaIds);
  return [...finalPorChave.values()].filter((item) => ids.has(item.fatura_id)).map(comEvidencia);
}

// Atualiza em lote o status das faturas cujo pagamento SAP ja compensou
// (PAGO/DIVERGENTE). Faturas so com partida lancada (ainda nao compensada)
// nao mudam de status aqui.
export async function atualizarStatusFaturasPagasEmLote(state, pagamentosCompensados, usuarioNome, onProgress) {
  if (!isSupabaseConfigured() || !pagamentosCompensados.length) return state;
  const client = getSupabaseClient();
  const agora = new Date().toISOString();
  // Uma mesma fatura pode ter mais de uma linha compensada no relatorio (ex.:
  // pagamento parcelado): o upsert nao aceita dois updates pro mesmo id no
  // mesmo lote, entao consolida por fatura antes de enviar (soma o valor
  // pago e fica com a data mais recente).
  // Fatura que passou por aprovacao da gestao com desconto (LIBERADA_COM_DESCONTO)
  // vira PAGA_COM_DESCONTO em vez de PAGA simples, pra nao perder esse historico
  // quando o pagamento compensa — mesma logica de "esse pagamento teve desconto".
  const faturasPorId = new Map((state.faturas || []).map((item) => [item.id, item]));
  const porFatura = new Map();
  for (const pagamento of pagamentosCompensados) {
    const atual = porFatura.get(pagamento.fatura_id);
    const teveDesconto = faturasPorId.get(pagamento.fatura_id)?.status === 'LIBERADA_COM_DESCONTO';
    const status = pagamento.resultado === 'PAGO' ? (teveDesconto ? 'PAGA_COM_DESCONTO' : 'PAGA') : 'PAGA_COM_DIVERGENCIA';
    if (!atual) {
      porFatura.set(pagamento.fatura_id, {
        id: pagamento.fatura_id,
        status,
        valor_pago: Number(pagamento.valor_pago || 0),
        data_pagamento: pagamento.data_pagamento,
        partida: pagamento.partida || null,
        pagamento_confirmado: true,
        pagamento_confirmado_em: agora,
        pagamento_campos_vinculo: pagamento.campos_vinculo || null,
        updated_at: agora,
      });
    } else {
      atual.valor_pago = Number((atual.valor_pago + Number(pagamento.valor_pago || 0)).toFixed(2));
      if (status === 'PAGA_COM_DIVERGENCIA') atual.status = 'PAGA_COM_DIVERGENCIA';
      if (pagamento.data_pagamento && (!atual.data_pagamento || pagamento.data_pagamento > atual.data_pagamento)) {
        atual.data_pagamento = pagamento.data_pagamento;
        atual.partida = pagamento.partida || atual.partida;
      }
    }
  }
  const atualizacoesFatura = [...porFatura.values()];
  const historico = pagamentosCompensados.map((pagamento) => ({
    id: uid('hist'),
    fatura_id: pagamento.fatura_id,
    acao: 'PAGAMENTO_CONCILIADO',
    status_novo: porFatura.get(pagamento.fatura_id)?.status || (pagamento.resultado === 'PAGO' ? 'PAGA' : 'PAGA_COM_DIVERGENCIA'),
    descricao: `Pagamento conciliado via relatorio SAP: ${pagamento.resultado} (doc. ${pagamento.documento_compensacao || '-'}).`,
    usuario_nome: usuarioNome,
    created_at: agora,
  }));

  for (let inicio = 0; inicio < atualizacoesFatura.length; inicio += 200) {
    const lote = atualizacoesFatura.slice(inicio, inicio + 200);
    // safeUpsert descarta colunas ainda inexistentes (migration do Portal Financeiro nao aplicada):
    // a baixa do pagamento nunca pode parar por causa da evidencia nova.
    try { await safeUpsert('faturas', lote); } catch (error) { throw new Error(`Erro ao atualizar status das faturas: ${error.message}`); }
    onProgress?.({ carregados: Math.min(inicio + 200, atualizacoesFatura.length), total: atualizacoesFatura.length });
  }
  for (let inicio = 0; inicio < historico.length; inicio += 500) {
    await client.from('auditoria_fatura_historico').insert(historico.slice(inicio, inicio + 500));
  }
  // Fatura com partida (paga) ja passou pelo ERP: sem data de envio, ganha a do lancamento (ou do pagamento).
  const erpPagas = await preencherEnvioErpPeloLancamento(client, atualizacoesFatura.map((item) => ({
    id: item.id, data: faturasPorId.get(item.id)?.lancamento_financeiro_em || item.data_pagamento,
  })));
  erpPagas.forEach((data, id) => { const item = atualizacoesFatura.find((a) => a.id === id); if (item) item.data_envio_erp = data; });

  const statusPorFatura = new Map(atualizacoesFatura.map((item) => [item.id, item]));
  return {
    ...state,
    faturas: state.faturas.map((fatura) => statusPorFatura.has(fatura.id) ? { ...fatura, ...statusPorFatura.get(fatura.id) } : fatura),
    historico: [...historico, ...(state.historico || [])],
  };
}

// Avalia estornos por sequência de movimentos da mesma referência. Documento 17 isolado é apenas
// indício; só grava ESTORNADA_SEM_RELANÇAMENTO quando a origem anulada está explicitamente ligada.
export async function registrarEstornosSapFaturas(rows = [], faturas = [], usuarioNome = '') {
  if (!rows.length || !faturas.length) return new Map();
  const valor = (row, nomes) => nomes.map((n) => row[n]).find((v) => v !== undefined && v !== null && String(v).trim() !== '');
  const porFatura = new Map();
  const faturasPorRaiz = new Map();
  faturas.forEach((f) => {
    const raiz = obterRaizCnpj(f.cnpj_transportadora);
    if (raizCnpjValida(raiz)) faturasPorRaiz.set(raiz, [...(faturasPorRaiz.get(raiz) || []), f]);
  });
  for (const row of rows) {
    const referencia = valor(row, ['Referência', 'Referencia']);
    if (!referencia) continue;
    // Referencia sozinha nao basta (aceita sequencia continua): exige a mesma raiz de CNPJ da linha do SAP
    // e candidata unica. Sem CNPJ valido na linha, nada e atribuido.
    const raizLinha = obterRaizCnpj(valor(row, ['Nº ID fiscal 1', 'No ID fiscal 1', 'CNPJ']));
    if (!raizCnpjValida(raizLinha)) continue;
    // So as faturas dessa raiz (indice montado uma vez): evita varrer todas as faturas a cada linha do relatorio.
    const candidatas = (faturasPorRaiz.get(raizLinha) || []).filter((f) => compararReferenciasFatura(f.numero_fatura, referencia).corresponde);
    if (candidatas.length !== 1) continue;
    const documento = String(valor(row, ['Lançamento contábil', 'Lancamento contabil', 'Documento']) || '').trim();
    const original = String(valor(row, ['Documento original', 'Documento estornado', 'Doc.original', 'Anula documento']) || '').trim();
    const mov = {
      documento,
      documento_original: original,
      anulacao_confirmada: Boolean(original || valor(row, ['Anulação confirmada', 'Estornado por'])),
      tipo: documento.startsWith('17') ? 'ESTORNO' : documento.startsWith('19') ? 'LANCAMENTO' : 'OUTRO',
      data: excelDateToISO(valor(row, ['Data de lançamento', 'Dt.lançamento', 'Dt.lçto.cont.'])),
      motivo: String(valor(row, ['Motivo do estorno', 'Motivo']) || ''),
      valido: String(valor(row, ['Status', 'Status documento']) || '').toUpperCase() !== 'ESTORNADO',
    };
    porFatura.set(candidatas[0].id, [...(porFatura.get(candidatas[0].id) || []), mov]);
  }
  const avaliadas = new Map();
  porFatura.forEach((movimentos, id) => avaliadas.set(id, { ...avaliarEstornoSap(movimentos), movimentos }));
  if (!isSupabaseConfigured()) return avaliadas;
  const client = getSupabaseClient();
  const agora = new Date().toISOString();
  for (const [faturaId, avaliacao] of avaliadas) {
    if (!['ESTORNADA_SEM_RELANÇAMENTO', 'RELANÇADA'].includes(avaliacao.status)) continue;
    const patch = {
      sap_estorno_status: avaliacao.status,
      sap_lancamento_original: avaliacao.lancamento_original?.documento || null,
      sap_documento_estorno: avaliacao.documento_estorno || null,
      sap_data_estorno: avaliacao.data_estorno || null,
      sap_motivo_estorno: avaliacao.motivo || null,
      sap_relancamento: avaliacao.relancamento?.documento || null,
    };
    // eslint-disable-next-line no-await-in-loop
    const { error } = await client.from('faturas').update(patch).eq('id', faturaId);
    if (error) {
      // Migration do Portal Financeiro ausente: a importacao SAP segue sem o estorno (nada e aplicado na tela).
      if (/sap_|schema cache|column/i.test(error.message || '')) {
        console.warn('[SAP] Estornos nao gravados (migration 20261118_001 aplicada?):', error.message);
        return new Map();
      }
      throw new Error(`Erro ao registrar estorno SAP: ${error.message}`);
    }
    // eslint-disable-next-line no-await-in-loop
    await client.from('sap_estornos_fatura').upsert({
      fatura_id: faturaId, lancamento_original: patch.sap_lancamento_original,
      documento_estorno: patch.sap_documento_estorno, data_estorno: patch.sap_data_estorno,
      motivo: patch.sap_motivo_estorno, relancamento: patch.sap_relancamento,
      movimentos: avaliacao.movimentos, created_at: agora,
    }, { onConflict: 'fatura_id,documento_estorno' });
    // eslint-disable-next-line no-await-in-loop
    await client.from('auditoria_fatura_historico').insert({
      id: uid('hist'), fatura_id: faturaId, acao: avaliacao.status === 'RELANÇADA' ? 'SAP_RELANCAMENTO_CONFIRMADO' : 'SAP_ESTORNO_CONFIRMADO',
      descricao: avaliacao.status === 'RELANÇADA' ? `Relançamento SAP ${patch.sap_relancamento} após estorno ${patch.sap_documento_estorno}.` : `Estorno SAP ${patch.sap_documento_estorno} confirmou a anulação de ${patch.sap_lancamento_original}.`,
      usuario_nome: usuarioNome || 'Importação SAP/HANA', created_at: agora,
    });
  }
  return avaliadas;
}

// Lancamento / partida no financeiro so acontecem depois do envio ao ERP: fatura sem data de envio ao ERP ganha a data
// do lancamento (ou do pagamento) como envio ao ERP. So preenche onde esta vazia: nunca sobrescreve a data real do Verum,
// e o caminho contrario (ERP preenchendo lancamento) nao existe. itens: [{ id, data }]. Devolve Map(id -> data gravada).
async function preencherEnvioErpPeloLancamento(client, itens = []) {
  const agora = new Date().toISOString();
  const porData = new Map();
  itens.forEach(({ id, data }) => {
    const chave = data ? `${String(data).slice(0, 10)}T12:00:00-03:00` : agora;
    porData.set(chave, [...(porData.get(chave) || []), id]);
  });
  const preenchidas = new Map();
  for (const [data, ids] of porData) {
    for (let inicio = 0; inicio < ids.length; inicio += 200) {
      // eslint-disable-next-line no-await-in-loop
      const { data: alterados, error } = await client.from('faturas').update({ data_envio_erp: data })
        .in('id', ids.slice(inicio, inicio + 200)).is('data_envio_erp', null).select('id');
      if (error) throw new Error(`Erro ao marcar envio ao ERP das faturas lancadas: ${error.message}`);
      (alterados || []).forEach((linha) => preenchidas.set(linha.id, data));
    }
  }
  return preenchidas;
}

// Grava na fatura a "Atribuição" do relatorio SAP (ex.: "Cessão" = antecipacao). A mesma fatura se repete em varias
// linhas: vale a linha de DATA MAIS RECENTE (lancamento/compensacao) que tem atribuicao. Entre importacoes, so troca se
// a linha for mais nova que a ja gravada (atribuicao_sap_em = data da linha). faturasAtuais: [{ id, atribuicao_sap_em }].
// Sem a coluna no banco (migration 20261023_001 pendente) nao trava a importacao: so avisa.
export async function gravarAtribuicaoSapFaturas(itens = [], faturasAtuais = []) {
  const dataLinha = (i) => String(i.data_pagamento || i.data_lancamento || '').slice(0, 10);
  const maisRecente = new Map();
  itens.filter((i) => i.fatura_id && i.atribuicao).forEach((i) => {
    const id = String(i.fatura_id);
    const atual = maisRecente.get(id);
    if (!atual || dataLinha(i) >= dataLinha(atual)) maisRecente.set(id, i);
  });
  const gravadaEm = new Map((faturasAtuais || []).map((f) => [String(f.id), String(f.atribuicao_sap_em || '').slice(0, 10)]));
  const porValorData = new Map();
  maisRecente.forEach((i, id) => {
    const data = dataLinha(i);
    if (gravadaEm.get(id) && data && gravadaEm.get(id) > data) return; // ja tem atribuicao de linha mais nova
    const chave = `${i.atribuicao}|${data}`;
    porValorData.set(chave, [...(porValorData.get(chave) || []), id]);
  });
  const gravadas = new Map();
  if (!isSupabaseConfigured() || !porValorData.size) return gravadas;
  const client = getSupabaseClient();
  const agora = new Date().toISOString();
  try {
    for (const [chave, ids] of porValorData) {
      const [valor, data] = chave.split('|');
      for (let inicio = 0; inicio < ids.length; inicio += 200) {
        // eslint-disable-next-line no-await-in-loop
        const { error } = await client.from('faturas').update({ atribuicao_sap: valor, atribuicao_sap_em: data ? `${data}T12:00:00-03:00` : agora })
          .in('id', ids.slice(inicio, inicio + 200));
        if (error) throw error;
      }
      ids.forEach((id) => gravadas.set(id, valor));
    }
  } catch (error) {
    console.warn('[SAP] Atribuicao nao gravada (migration 20261023_001 aplicada?):', error?.message || error);
  }
  return gravadas;
}

// Marca na fatura que ela ja foi lancada/reclassificada no financeiro
// (resultado LANCADA_FINANCEIRO - documento "190..." intermediario, ainda
// nao e' pagamento). Nao altera o status da fatura, so' da visibilidade.
export async function marcarFaturasLancadasFinanceiroEmLote(state, pagamentosLancados, onProgress) {
  if (!isSupabaseConfigured() || !pagamentosLancados.length) return state;
  const client = getSupabaseClient();
  const agora = new Date().toISOString();
  const porFatura = new Map();
  for (const pagamento of pagamentosLancados) {
    if (!pagamento.lancamento_contabil) continue;
    const atual = porFatura.get(pagamento.fatura_id);
    if (!atual) {
      porFatura.set(pagamento.fatura_id, {
        id: pagamento.fatura_id,
        lancamento_financeiro: pagamento.lancamento_contabil || null,
        lancamento_financeiro_em: pagamento.data_lancamento || null,
        updated_at: agora,
      });
    } else if (pagamento.data_lancamento && (!atual.lancamento_financeiro_em || pagamento.data_lancamento > atual.lancamento_financeiro_em)) {
      // Fica com o lancamento mais recente quando ha varios hops de reclassificacao.
      atual.lancamento_financeiro = pagamento.lancamento_contabil || atual.lancamento_financeiro;
      atual.lancamento_financeiro_em = pagamento.data_lancamento;
    }
  }
  const atualizacoesFatura = [...porFatura.values()].filter((item) => item.lancamento_financeiro);
  if (!atualizacoesFatura.length) return state;

  for (let inicio = 0; inicio < atualizacoesFatura.length; inicio += 200) {
    const lote = atualizacoesFatura.slice(inicio, inicio + 200);
    const { error } = await client.from('faturas').upsert(lote, { onConflict: 'id' });
    if (error) throw new Error(`Erro ao marcar faturas lancadas no financeiro: ${error.message}`);
    onProgress?.({ carregados: Math.min(inicio + 200, atualizacoesFatura.length), total: atualizacoesFatura.length });
  }
  const erpPreenchido = await preencherEnvioErpPeloLancamento(client, atualizacoesFatura.map((item) => ({ id: item.id, data: item.lancamento_financeiro_em })));
  erpPreenchido.forEach((data, id) => { const item = atualizacoesFatura.find((a) => a.id === id); if (item) item.data_envio_erp = data; });

  const porFaturaFinal = new Map(atualizacoesFatura.map((item) => [item.id, item]));
  return {
    ...state,
    faturas: state.faturas.map((fatura) => porFaturaFinal.has(fatura.id) ? { ...fatura, ...porFaturaFinal.get(fatura.id) } : fatura),
  };
}

// Reconcilia TODAS as faturas com o que ja esta gravado em financeiro_pagamentos
// (sem limite de 1000): baixa as compensadas ("200...") e grava em cada fatura
// o lancamento mais recente por data. Nunca troca dado preenchido por vazio.
export async function reaplicarPagamentosNasFaturas(state, usuarioNome, onProgress) {
  if (!isSupabaseConfigured()) return { state, pagas: 0, lancadas: 0, lidos: 0 };
  const pagamentos = await paginarTudo(getSupabaseClient(), 'financeiro_pagamentos', '*');
  const jaPagas = new Set(['PAGA', 'PAGA_COM_DIVERGENCIA', 'PAGA_COM_DESCONTO']);
  const faturasPorId = new Map((state.faturas || []).map((item) => [item.id, item]));

  const ultimaPartida = new Map();
  const ultimoLancamento = new Map();
  for (const item of pagamentos) {
    const fatura = faturasPorId.get(item.fatura_id);
    if (!fatura) continue;
    if (item.resultado === 'PAGO' || item.resultado === 'DIVERGENTE') {
      const atual = ultimaPartida.get(item.fatura_id);
      if (!atual || String(item.data_pagamento || '') > String(atual.data_pagamento || '')) ultimaPartida.set(item.fatura_id, item);
    }
    if (item.lancamento_contabil) {
      const atual = ultimoLancamento.get(item.fatura_id);
      if (!atual || String(item.data_lancamento || '') > String(atual.data_lancamento || '')) ultimoLancamento.set(item.fatura_id, item);
    }
  }

  const compensadosParaAplicar = pagamentos.filter((item) => {
    const fatura = faturasPorId.get(item.fatura_id);
    if (!fatura || !(item.resultado === 'PAGO' || item.resultado === 'DIVERGENTE')) return false;
    const ultima = ultimaPartida.get(item.fatura_id);
    return !jaPagas.has(fatura.status) || (ultima?.partida && fatura.partida !== ultima.partida);
  });
  const lancadosParaAplicar = [...ultimoLancamento.values()].filter((item) => (
    faturasPorId.get(item.fatura_id)?.lancamento_financeiro !== item.lancamento_contabil
  ));

  let next = state;
  if (compensadosParaAplicar.length) {
    next = await atualizarStatusFaturasPagasEmLote(next, compensadosParaAplicar, usuarioNome, onProgress);
  }
  if (lancadosParaAplicar.length) {
    next = await marcarFaturasLancadasFinanceiroEmLote(next, lancadosParaAplicar, onProgress);
  }
  return {
    state: next,
    pagas: new Set(compensadosParaAplicar.map((item) => item.fatura_id)).size,
    lancadas: lancadosParaAplicar.length,
    lidos: pagamentos.length,
  };
}

// Le a tabela inteira em paginas de 1000 (limite do PostgREST), disparando um
// lote de paginas em paralelo por vez. Era sequencial: com 14 mil faturas isso
// segurava a Central de Auditoria em "Carregando..." por dezenas de segundos.
//
// Sem ORDER BY de proposito: ordenar por id fazia o Postgres reordenar a tabela
// inteira em cada pagina e, com varias paginas simultaneas, ficava mais lento
// que o modo sequencial. Como o range sem ordem nao garante particao perfeita,
// o resultado e deduplicado por id no final.
const PAGINACAO_LOTE = 8;

async function paginarTudo(client, table, select, onProgress, filtro) {
  const PAGE = 1000;
  const porId = new Map();
  const semId = [];

  const acumular = (linhas) => {
    for (const linha of linhas) {
      if (linha?.id == null) semId.push(linha);
      else porId.set(linha.id, linha);
    }
    onProgress?.({ tabela: table, carregados: porId.size + semId.length });
  };

  const lerPagina = async (inicio) => {
    let consulta = client.from(table).select(select);
    if (filtro) consulta = filtro(consulta);
    const { data, error } = await consulta.range(inicio, inicio + PAGE - 1);
    if (error) throw new Error(`Erro ao ler ${table}: ${error.message}`);
    return data || [];
  };

  for (let lote = 0; ; lote += 1) {
    const inicios = Array.from({ length: PAGINACAO_LOTE }, (_, i) => (lote * PAGINACAO_LOTE + i) * PAGE);
    const paginas = await Promise.all(inicios.map(lerPagina));
    paginas.forEach(acumular);
    // Ultima pagina do lote incompleta = a tabela acabou dentro deste lote.
    if (paginas[paginas.length - 1].length < PAGE) break;
  }

  return [...porId.values(), ...semId];
}

// Canal não vem no arquivo Verum (nem em Faturas nem em Detalhes) — só existe
// por CT-e, em auditoria_cte_resultados. Essa função varre fatura_detalhes +
// auditoria_cte_resultados uma vez, calcula o canal predominante de cada
// fatura e grava em faturas.canal, pra dar pra filtrar a lista sem reabrir
// cada fatura. É uma ação sob demanda (não roda automático), porque varre as
// duas tabelas inteiras.
export async function detectarCanaisFaturas(state, onProgress) {
  if (!isSupabaseConfigured()) {
    throw new Error('Detecção de canal disponível apenas com o Supabase configurado.');
  }
  const client = getSupabaseClient();

  const detalhes = await paginarTudo(client, 'fatura_detalhes', 'fatura_id, chave_cte', onProgress);
  const chavesPorFatura = new Map();
  for (const item of detalhes) {
    const chave = normalizarChaveCte(item.chave_cte);
    if (!chave) continue;
    if (!chavesPorFatura.has(item.fatura_id)) chavesPorFatura.set(item.fatura_id, []);
    chavesPorFatura.get(item.fatura_id).push(chave);
  }

  const resultados = await paginarTudo(client, 'auditoria_cte_resultados', 'chave_cte, canal', onProgress);
  const canalPorChave = new Map();
  for (const item of resultados) {
    const chave = normalizarChaveCte(item.chave_cte);
    if (chave && item.canal) canalPorChave.set(chave, item.canal);
  }

  const atualizacoes = [];
  for (const [faturaId, chaves] of chavesPorFatura.entries()) {
    const contagem = new Map();
    for (const chave of chaves) {
      const canal = canalPorChave.get(chave);
      if (!canal) continue;
      contagem.set(canal, (contagem.get(canal) || 0) + 1);
    }
    if (!contagem.size) continue;
    const predominante = [...contagem.entries()].sort((a, b) => b[1] - a[1])[0][0];
    atualizacoes.push({ id: faturaId, canal: predominante });
  }

  for (let inicio = 0; inicio < atualizacoes.length; inicio += 200) {
    const lote = atualizacoes.slice(inicio, inicio + 200);
    const { error } = await client.from('faturas').upsert(lote, { onConflict: 'id' });
    if (error) throw new Error(`Erro ao gravar canal das faturas: ${error.message}`);
    onProgress?.({ tabela: 'faturas.canal', carregados: Math.min(inicio + 200, atualizacoes.length), total: atualizacoes.length });
  }

  const canalPorFatura = new Map(atualizacoes.map((item) => [item.id, item.canal]));
  const next = {
    ...state,
    faturas: state.faturas.map((fatura) => canalPorFatura.has(fatura.id) ? { ...fatura, canal: canalPorFatura.get(fatura.id) } : fatura),
  };
  return { state: writeLocal(next), atualizadas: atualizacoes.length };
}

// --- Protocolo Financeiro (demanda 4.40A) ---------------------------------

function normalizarTexto(valor) {
  return String(valor || '').trim().toUpperCase();
}

// Busca o cadastro de dados bancarios da transportadora (por CNPJ, com
// fallback pelo nome). Retorna a conta principal e a lista completa, para o
// auditor poder trocar de conta quando houver mais de uma cadastrada.
export async function buscarDadosBancariosTransportadora(transportadora, cnpj) {
  if (!isSupabaseConfigured()) return { principal: null, contas: [] };
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('transportadora_dados_bancarios')
    .select('*')
    .eq('ativo', true)
    .order('principal', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) return { principal: null, contas: [] };
  const cnpjAlvo = normalizarTexto(cnpj).replace(/\D/g, '');
  const nomeAlvo = normalizarTexto(transportadora);
  const contas = (data || []).filter((item) => {
    const itemCnpj = normalizarTexto(item.cnpj).replace(/\D/g, '');
    if (cnpjAlvo && itemCnpj) return itemCnpj === cnpjAlvo;
    return normalizarTexto(item.transportadora) === nomeAlvo;
  });
  return { principal: contas.find((item) => item.principal) || contas[0] || null, contas };
}

export async function salvarDadosBancariosTransportadora(payload) {
  if (!isSupabaseConfigured()) throw new Error('Cadastro de dados bancarios disponivel apenas com o Supabase configurado.');
  const registro = { id: payload.id || uid('banc'), updated_at: new Date().toISOString(), ...payload };
  await safeUpsert('transportadora_dados_bancarios', registro);
  return registro;
}

export async function listarDadosBancariosTransportadoras() {
  if (!isSupabaseConfigured()) return [];
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('transportadora_dados_bancarios')
    .select('*')
    .order('transportadora')
    .order('principal', { ascending: false });
  if (error) throw new Error(`Erro ao carregar dados bancarios: ${error.message}`);
  return data || [];
}

export async function inativarDadosBancariosTransportadora(id) {
  if (!isSupabaseConfigured()) throw new Error('Disponivel apenas com o Supabase configurado.');
  await safeUpsert('transportadora_dados_bancarios', { id, ativo: false, updated_at: new Date().toISOString() });
}

// Importacao em massa da planilha de dados bancarios (cadastro inicial ou
// atualizacao). Faz upsert por CNPJ quando disponivel; senao, casa pelo nome
// normalizado da transportadora. Cada transportadora fica com no maximo um
// registro "principal" - se ja existir cadastro ativo, a importacao atualiza
// os dados em vez de duplicar.
export async function importarDadosBancariosTransportadoras(registros = [], usuario = {}) {
  if (!isSupabaseConfigured()) throw new Error('Importacao disponivel apenas com o Supabase configurado.');
  if (!registros.length) return { importados: 0, atualizados: 0 };
  const existentes = await listarDadosBancariosTransportadoras();
  const porCnpj = new Map();
  const porNome = new Map();
  for (const item of existentes) {
    const cnpjNorm = normalizarTexto(item.cnpj).replace(/\D/g, '');
    if (cnpjNorm) porCnpj.set(cnpjNorm, item);
    porNome.set(normalizarTexto(item.transportadora), item);
  }

  let importados = 0;
  let atualizados = 0;
  const payloads = [];
  for (const registro of registros) {
    const cnpjNorm = normalizarTexto(registro.cnpj).replace(/\D/g, '');
    const existente = (cnpjNorm && porCnpj.get(cnpjNorm)) || porNome.get(normalizarTexto(registro.transportadora));
    const agora = new Date().toISOString();
    if (existente) {
      atualizados += 1;
      payloads.push({ ...existente, ...registro, id: existente.id, atualizado_por: usuario.nome || 'Importacao', updated_at: agora });
    } else {
      importados += 1;
      payloads.push({ id: uid('banc'), ...registro, criado_por: usuario.nome || 'Importacao', atualizado_por: usuario.nome || 'Importacao', created_at: agora, updated_at: agora });
    }
  }
  await safeUpsert('transportadora_dados_bancarios', payloads);
  return { importados, atualizados };
}

export async function listarCentrosCusto() {
  if (!isSupabaseConfigured()) return [];
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('financeiro_centros_custo')
    .select('*')
    .eq('ativo', true)
    .order('codigo');
  if (error) return [];
  return data || [];
}

// Fatura ja protocolada e ativa (evita duplicidade acidental - secao 17).
export async function buscarProtocoloAtivoPorFatura(faturaId) {
  if (!isSupabaseConfigured() || !faturaId) return null;
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('financeiro_protocolos')
    .select('*')
    .contains('fatura_ids', JSON.stringify([faturaId]))
    .eq('ativo', true)
    .order('created_at', { ascending: false })
    .limit(1);
  if (error || !data?.length) return null;
  return data[0];
}

export async function listarHistoricoProtocoloFinanceiro(protocoloId) {
  if (!isSupabaseConfigured() || !protocoloId) return [];
  const client = getSupabaseClient();
  const { data, error } = await client
    .from('financeiro_protocolo_historico')
    .select('*')
    .eq('protocolo_id', protocoloId)
    .order('created_at', { ascending: false });
  if (error) return [];
  return data || [];
}

// Cria o protocolo financeiro a partir da tela de conferencia da Auditoria de
// Fretes: grava o protocolo (financeiro_protocolos, ja usado pela demanda
// 4.40), os anexos de lancamento manual e o historico de criacao, atualiza a
// fatura para ENVIADA_AO_FINANCEIRO e registra o evento no historico da
// fatura. dados ja deve ter passado por validarProtocoloFinanceiro().
export async function enviarFaturaParaProtocolo(state, fatura, dados, usuario = {}) {
  if (!isSupabaseConfigured()) {
    throw new Error('Envio para Protocolo Financeiro disponivel apenas com o Supabase configurado.');
  }
  const ativo = await buscarProtocoloAtivoPorFatura(fatura.id);
  if (ativo && !dados.substituirProtocoloId) {
    const erro = new Error('Esta fatura ja possui protocolo financeiro.');
    erro.protocoloExistente = ativo;
    throw erro;
  }

  const montar = (protocolo) => ({
    id: uid('fin'),
    protocolo,
    canal: 'PROTOCOLO_FINANCEIRO',
    fatura_ids: [fatura.id],
    numero_fatura: fatura.numero_fatura,
    transportadora: fatura.transportadora,
    cnpj_transportadora: fatura.cnpj_transportadora,
    vencimento: fatura.data_vencimento,
    valor: Number(dados.valor_real_a_pagar || 0),
    valor_fatura_original: Number(dados.valor_fatura_original || 0),
    desconto_automatico: Number(dados.desconto_automatico || 0),
    desconto_manual: Number(dados.desconto_manual || 0),
    desconto_manual_justificativa: dados.desconto_manual_justificativa || null,
    desconto_total: Number(dados.desconto_total || 0),
    valor_real_a_pagar: Number(dados.valor_real_a_pagar || 0),
    partida: dados.partida || null,
    valor_cobranca_processada: dados.valor_cobranca_processada != null ? Number(dados.valor_cobranca_processada) : null,
    valor_lancamento_manual: dados.valor_lancamento_manual != null ? Number(dados.valor_lancamento_manual) : null,
    centro_custo_codigo: dados.centro_custo_codigo || null,
    centro_custo_descricao: dados.centro_custo_descricao || null,
    tipo_envio: dados.tipo_envio,
    status_fatura_protocolo: dados.status_fatura_protocolo,
    dados_bancarios: dados.dados_bancarios || null,
    dados_bancarios_id: dados.dados_bancarios?.id || null,
    dados_bancarios_divergentes: !!dados.dados_bancarios_divergentes,
    composicao_descontos: dados.composicao_descontos || [],
    observacoes: dados.observacoes || null,
    responsavel_id: dados.responsavel_id || null,
    responsavel_user_id: dados.responsavel_id || null,
    responsavel_nome: dados.responsavel_nome || '',
    lote: dados.lote || null,
    ativo: true,
    protocolo_anterior_id: dados.substituirProtocoloId || null,
    criado_por_id: usuario.id || '',
    criado_por_nome: usuario.nome || '',
    status: 'ENVIADO',
    enviado_em: new Date().toISOString(),
  });

  const payload = await salvarComProtocoloUnico('financeiro_protocolos', montar, 'FIN', state.protocolos || []);

  if (ativo && dados.substituirProtocoloId) {
    await safeUpsert('financeiro_protocolos', { id: ativo.id, ativo: false, updated_at: new Date().toISOString() });
  }

  if (dados.anexos?.length) {
    const anexos = dados.anexos.map((anexo) => ({
      id: uid('fin-anexo'),
      protocolo_id: payload.id,
      tipo: 'LANCAMENTO_MANUAL',
      nome_arquivo: anexo.nome,
      url: anexo.url || null,
      tamanho: anexo.tamanho || null,
      enviado_por_id: usuario.id || '',
      enviado_por_nome: usuario.nome || '',
      enviado_em: new Date().toISOString(),
    }));
    await safeUpsert('financeiro_protocolo_anexos', anexos);
  }

  const eventoProtocolo = {
    id: uid('fin-prot-hist'),
    protocolo_id: payload.id,
    acao: 'PROTOCOLO_ENVIADO',
    descricao: `Protocolo ${payload.protocolo} enviado para o Financeiro. Valor real a pagar ${Number(payload.valor_real_a_pagar || 0).toFixed(2)}.`,
    dados: {
      status_fatura_protocolo: payload.status_fatura_protocolo,
      desconto_total: payload.desconto_total,
      centro_custo_codigo: payload.centro_custo_codigo,
      partida: payload.partida,
    },
    usuario_id: usuario.id || '',
    usuario_nome: usuario.nome || '',
    created_at: new Date().toISOString(),
  };
  await inserirHistorico('financeiro_protocolo_historico', eventoProtocolo);

  const faturaAtualizada = {
    ...fatura,
    status: 'ENVIADA_AO_FINANCEIRO',
    canal_envio_financeiro: 'PROTOCOLO_FINANCEIRO',
    protocolo_financeiro_id: payload.id,
    encaminhado_financeiro_em: payload.enviado_em,
    encaminhado_financeiro_por: usuario.nome || dados.responsavel_nome || null,
    encaminhamento_tipo: dados.tipo_envio === 'BOLETO' ? 'BOLETO_NA_PASTA' : 'DADOS_BANCARIOS',
    encaminhamento_evidencia: {
      protocolo_id: payload.id,
      protocolo: payload.protocolo,
      anexos: (dados.anexos || []).map((a) => ({ nome: a.nome, url: a.url || null })),
    },
  };
  // Trilha do encaminhamento: sem a migration do Portal Financeiro a tabela nao existe e o protocolo segue normalmente.
  try {
    if (isSupabaseConfigured()) {
      await getSupabaseClient().from('financeiro_encaminhamentos').update({ ativo: false }).eq('fatura_id', fatura.id).eq('ativo', true);
    }
    // Sem id: a coluna e' uuid com default gen_random_uuid() (um id de texto geraria erro 22P02).
    await inserirHistorico('financeiro_encaminhamentos', {
      fatura_id: fatura.id,
      tipo: faturaAtualizada.encaminhamento_tipo,
      responsavel: faturaAtualizada.encaminhado_financeiro_por || 'Usuario local',
      evidencia: faturaAtualizada.encaminhamento_evidencia,
      ativo: true, created_at: payload.enviado_em,
    });
  } catch (error) {
    console.warn('[Protocolo] Encaminhamento nao registrado na trilha (migration 20261118_001 aplicada?):', error?.message || error);
  }
  const proximoEstado = await atualizarFaturaAuditoria({ ...state, protocolos: [payload, ...(state.protocolos || [])] }, faturaAtualizada, {
    acao: 'ENVIADA_AO_FINANCEIRO',
    status_anterior: fatura.status,
    status_novo: 'ENVIADA_AO_FINANCEIRO',
    descricao: `Enviada para Protocolo Financeiro (${payload.protocolo}).`,
    usuario_nome: usuario.nome || 'Usuario local',
    usuario_email: usuario.email || '',
  });

  return { state: proximoEstado, protocolo: payload };
}

export function restaurarDemonstracaoAuditoria() {
  return writeLocal(demoState());
}

export function urlPortalFatura(token) {
  if (!token) return '';
  const base = urlBaseApp();
  return `${base}/api/portal-fatura/${token}`;
}

// Guarda os numeros que o laudo do transportador mostrou, pra pagina de
// confirmacao exibir o mesmo (e nao o calculo AMD cheio). Silencioso: sem a
// migration (colunas ausentes) a pagina cai no comportamento antigo.
export async function registrarNumerosLaudoConfirmacao(faturaId, { calculado, desconto } = {}) {
  if (!faturaId || !isSupabaseConfigured()) return;
  try {
    await getSupabaseClient().from('faturas').update({
      confirmacao_laudo_calculado: Number(Number(calculado || 0).toFixed(2)),
      confirmacao_laudo_desconto: Number(Number(desconto || 0).toFixed(2)),
    }).eq('id', faturaId);
  } catch { /* coluna inexistente: ignora */ }
}

// Gera (uma vez) o link de confirmacao da fatura pro transportador clicar OK
// direto no laudo — reaproveita o mesmo token em reenvios, ate ele confirmar.
export async function gerarLinkConfirmacaoFatura(state, fatura) {
  const viva = state.faturas?.find((item) => item.id === fatura.id);
  if (viva?.confirmacao_transportador_token && !fatura.confirmacao_transportador_token) {
    fatura = { ...fatura, confirmacao_transportador_token: viva.confirmacao_transportador_token };
  }
  if (!fatura.confirmacao_transportador_token && isSupabaseConfigured()) {
    // Estado local pode estar sem o token que ja existe no banco: reaproveita
    // em vez de gerar outro (que invalidaria o link ja enviado).
    try {
      const { data } = await getSupabaseClient().from('faturas').select('confirmacao_transportador_token').eq('id', fatura.id).maybeSingle();
      if (data?.confirmacao_transportador_token) fatura = { ...fatura, confirmacao_transportador_token: data.confirmacao_transportador_token };
    } catch { /* segue e gera um novo */ }
  }
  if (fatura.confirmacao_transportador_token) {
    return { state, url: urlPortalFatura(fatura.confirmacao_transportador_token), token: fatura.confirmacao_transportador_token };
  }
  const token = gerarTokenAleatorio();
  const agora = new Date().toISOString();
  const next = await atualizarFaturaAuditoria(state, {
    ...fatura,
    confirmacao_transportador_token: token,
    confirmacao_transportador_status: fatura.confirmacao_transportador_status || 'ENVIADO',
    confirmacao_transportador_enviado_em: agora,
  }, {
    acao: 'LINK_CONFIRMACAO_GERADO',
    descricao: 'Link de confirmacao da fatura gerado para envio ao transportador.',
  });
  // So devolve o link se o token realmente ficou no banco (o portal busca la).
  if (isSupabaseConfigured()) {
    const { data } = await getSupabaseClient().from('faturas').select('confirmacao_transportador_token').eq('id', fatura.id).maybeSingle();
    if (data?.confirmacao_transportador_token !== token) {
      throw new Error('o token do link nao foi gravado no banco. Tente novamente.');
    }
  }
  return { state: next, url: urlPortalFatura(token), token };
}

// Devolutiva do Financeiro (externo a auditoria) sobre um protocolo do lote:
// marca como pago ou reporta um problema (dados bancarios errados, duplicidade etc.).
export async function registrarDevolutivaProtocolo(protocolo, { statusPagamento, problemaDescricao = '', usuarioNome = '' }) {
  const client = getSupabaseClient();
  const agora = new Date().toISOString();
  const payload = {
    status_pagamento: statusPagamento,
    pago_em: statusPagamento === 'PAGO' ? agora : null,
    problema_descricao: statusPagamento === 'PROBLEMA' ? problemaDescricao : null,
    devolutiva_por: usuarioNome || null,
    devolutiva_em: agora,
  };
  const { error } = await client.from('financeiro_protocolos').update(payload).eq('id', protocolo.id);
  if (error) throw new Error(error.message || 'Erro ao registrar a devolutiva.');
  const historico = {
    id: uid('hist'),
    fatura_id: (protocolo.fatura_ids || [])[0] || protocolo.id,
    created_at: agora,
    acao: statusPagamento === 'PAGO' ? 'PROTOCOLO_MARCADO_PAGO' : 'PROTOCOLO_COM_PROBLEMA',
    descricao: statusPagamento === 'PAGO'
      ? `Financeiro marcou o protocolo ${protocolo.protocolo} como pago.`
      : `Financeiro reportou problema no protocolo ${protocolo.protocolo}: ${problemaDescricao}`,
    usuario_nome: usuarioNome || 'Financeiro',
  };
  await client.from('auditoria_fatura_historico').insert(historico);
  return { ...payload, historico };
}

// ---------------------------------------------------------------------------
// Linhas do SAP sem vinculo automatico: o importador guarda as que nao casaram
// (CNPJ divergente, ambiguas, ou valor igual ao de uma fatura em aberto) e o
// auditor vincula a mao na aba Financeiro > Pagamentos.
// ---------------------------------------------------------------------------
const TABELA_SAP_SEM_VINCULO = 'financeiro_sap_sem_vinculo';

function chaveSapSemVinculo(linha) {
  return [linha.numero_fatura, linha.lancamento_contabil || '', linha.documento_compensacao || '', Math.round(Number(linha.valor_pago || 0) * 100), linha.cnpj || ''].join('|');
}

// Nunca quebra a importacao: se a tabela ainda nao existe (migration pendente), so avisa.
export async function salvarSapSemVinculo(linhas = []) {
  if (!isSupabaseConfigured() || !linhas.length) return { salvas: 0 };
  const porChave = new Map();
  for (const linha of linhas) {
    const chave = chaveSapSemVinculo(linha);
    porChave.set(chave, {
      chave,
      numero_fatura: linha.numero_fatura || null,
      transportadora_sap: linha.transportadora || null,
      cnpj: linha.cnpj || null,
      valor_pago: Number(linha.valor_pago || 0),
      documento_compensacao: linha.documento_compensacao || null,
      partida: linha.partida || null,
      lancamento_contabil: linha.lancamento_contabil || null,
      data_pagamento: linha.data_pagamento || null,
      data_lancamento: linha.data_lancamento || null,
      compensado: Boolean(linha.compensado),
      lancada_financeiro: Boolean(linha.lancadaFinanceiro),
      motivo: linha.resultado || null,
    });
  }
  const lista = [...porChave.values()];
  const client = getSupabaseClient();
  try {
    // ignoreDuplicates: reimportar nao desfaz um vinculo ja feito.
    for (let inicio = 0; inicio < lista.length; inicio += 500) {
      const { error } = await client.from(TABELA_SAP_SEM_VINCULO).upsert(lista.slice(inicio, inicio + 500), { onConflict: 'chave', ignoreDuplicates: true });
      if (error) throw error;
    }
    return { salvas: lista.length };
  } catch (error) {
    console.warn('[Pagamentos SAP] linhas sem vinculo nao salvas (migration 20261002_001 aplicada?).', error?.message || error);
    return { salvas: 0, erro: error?.message || String(error) };
  }
}

// Linhas da fila "sem vinculo" que numa reimportacao passaram a casar sozinhas
// (ex.: CNPJ adicional cadastrado depois): marca como vinculadas a fatura casada.
export async function marcarSapSemVinculoResolvidas(conciliados = []) {
  if (!isSupabaseConfigured() || !conciliados.length) return { marcadas: 0 };
  const porFatura = new Map();
  conciliados.filter((item) => item.fatura_id).forEach((item) => {
    const chaves = porFatura.get(item.fatura_id) || new Set();
    chaves.add(chaveSapSemVinculo(item));
    porFatura.set(item.fatura_id, chaves);
  });
  const client = getSupabaseClient();
  let marcadas = 0;
  try {
    for (const [faturaId, chaves] of porFatura) {
      const lista = [...chaves];
      for (let inicio = 0; inicio < lista.length; inicio += 200) {
        const { data, error } = await client.from(TABELA_SAP_SEM_VINCULO).update({
          vinculado_fatura_id: faturaId,
          vinculado_por: 'Conciliacao automatica',
          vinculado_em: new Date().toISOString(),
        }).in('chave', lista.slice(inicio, inicio + 200)).is('vinculado_em', null).select('id');
        if (error) throw error;
        marcadas += (data || []).length;
      }
    }
  } catch (error) {
    console.warn('[Pagamentos SAP] nao marquei linhas sem vinculo resolvidas.', error?.message || error);
  }
  return { marcadas };
}

export async function listarSapSemVinculo() {
  if (!isSupabaseConfigured()) return [];
  return paginarTudo(getSupabaseClient(), TABELA_SAP_SEM_VINCULO, '*', undefined, (q) => q.is('vinculado_em', null));
}

// Vincula a linha do SAP a fatura escolhida: grava o pagamento como a
// conciliacao automatica faria e marca a linha como vinculada.
export async function vincularLinhaSapAFatura(state, linha, fatura, usuarioNome) {
  const pagamento = montarPagamentoVinculado(linha, fatura);
  const salvos = await salvarPagamentosFinanceirosEmLote([pagamento]);
  const compensados = salvos.filter((item) => item.resultado === 'PAGO' || item.resultado === 'DIVERGENTE');
  const lancados = salvos.filter((item) => item.resultado === 'PARTIDA_LANCADA' || item.resultado === 'LANCADA_FINANCEIRO');
  let next = { ...state, pagamentos: [...salvos, ...(state.pagamentos || [])] };
  next = await atualizarStatusFaturasPagasEmLote(next, compensados, usuarioNome || 'Usuario local');
  next = await marcarFaturasLancadasFinanceiroEmLote(next, lancados);
  const { error } = await getSupabaseClient().from(TABELA_SAP_SEM_VINCULO).update({
    vinculado_fatura_id: fatura.id,
    vinculado_por: usuarioNome || null,
    vinculado_em: new Date().toISOString(),
  }).eq('id', linha.id);
  if (error) throw new Error(`Pagamento gravado, mas nao consegui marcar a linha como vinculada: ${error.message}`);
  return next;
}

// Referencia manual da fatura no SAP (excecao: a "Referência" lancada no SAP ficou diferente do numero
// da fatura, ex.: 1225 lancada como 12225). Grava na fatura e procura na fila de linhas do SAP sem
// vinculo as linhas com essa referencia; as do mesmo grupo de CNPJ da transportadora sao vinculadas
// na hora. As proximas importacoes do relatorio SAP tambem casam por ela (conciliarPagamentosSap).
export async function salvarReferenciaSapFatura(state, fatura, referencia, usuarioNome) {
  const valor = normalizarReferenciaSap(referencia) || null;
  const agora = new Date().toISOString();
  const client = getSupabaseClient();
  const { error } = await client.from('faturas')
    .update({ referencia_sap: valor, referencia_sap_por: valor ? (usuarioNome || null) : null, referencia_sap_em: valor ? agora : null })
    .eq('id', fatura.id);
  if (error) throw new Error(`${error.message} — a migration 20261125_011_faturas_referencia_sap.sql ja foi aplicada?`);
  const historico = {
    id: uid('hist'), fatura_id: fatura.id, created_at: agora, acao: 'REFERENCIA_SAP',
    descricao: valor ? `Referencia no SAP informada a mao: ${valor} (fatura ${fatura.numero_fatura}).` : 'Referencia manual no SAP removida.',
    usuario_nome: usuarioNome || 'Usuario local',
  };
  await inserirHistorico('auditoria_fatura_historico', historico);
  let next = {
    ...state,
    faturas: state.faturas.map((item) => (item.id === fatura.id
      ? { ...item, referencia_sap: valor, referencia_sap_por: valor ? usuarioNome : null, referencia_sap_em: valor ? agora : null } : item)),
    historico: [historico, ...(state.historico || [])],
  };
  next = writeLocal(next);
  if (!valor) return { state: next, vinculadas: [], outrasTransportadoras: [] };

  // Linhas guardadas na fila "sem vinculo" com essa referencia (o SAP as vezes exporta "12225.0").
  const { data: linhas, error: erroFila } = await client.from(TABELA_SAP_SEM_VINCULO).select('*')
    .in('numero_fatura', [valor, `${valor}.0`]).is('vinculado_em', null);
  if (erroFila) throw new Error(`Referencia salva, mas nao consegui ler a fila do SAP: ${erroFila.message}`);
  let gruposRaiz = new Map();
  try { gruposRaiz = await carregarGruposRaizTransportadora(); } catch { /* sem grupos: compara so a raiz da fatura */ }
  const raizFatura = obterRaizCnpj(fatura.cnpj_transportadora);
  const mesmoGrupo = (linha) => {
    const raiz = obterRaizCnpj(linha.cnpj);
    return !!raiz && !!raizFatura && (raiz === raizFatura || (gruposRaiz.get(raizFatura) || []).includes(raiz));
  };
  const vinculadas = [];
  for (const linha of (linhas || []).filter(mesmoGrupo)) {
    const faturaAtual = next.faturas.find((f) => f.id === fatura.id) || fatura;
    next = await vincularLinhaSapAFatura(next, linha, faturaAtual, usuarioNome);
    vinculadas.push(linha);
  }
  return { state: next, vinculadas, outrasTransportadoras: (linhas || []).filter((l) => !mesmoGrupo(l)) };
}

// ---------------------------------------------------------------------------
// Desfazer vinculo de pagamento SAP feito errado (conciliacao automatica ou a
// mao): a linha do pagamento sai da fatura, volta pra fila "sem vinculo" pra
// ser vinculada na fatura certa, e a fatura recupera o estado anterior.
// ---------------------------------------------------------------------------
export async function listarPagamentosDaFatura(faturaId) {
  if (!isSupabaseConfigured()) return [];
  const { data, error } = await getSupabaseClient().from('financeiro_pagamentos').select('*').eq('fatura_id', faturaId);
  if (error) throw new Error(`Erro ao ler pagamentos da fatura: ${error.message}`);
  return data || [];
}

export async function desfazerPagamentoFatura(state, pagamento, fatura, usuarioNome) {
  const client = getSupabaseClient();
  const agora = new Date().toISOString();
  const { data: apagados, error: erroApagar } = await client.from('financeiro_pagamentos').delete().eq('id', pagamento.id).select('id');
  if (erroApagar) throw new Error(`Erro ao remover o pagamento: ${erroApagar.message}`);
  if (!apagados?.length) throw new Error('O banco nao removeu o pagamento (sem permissao de exclusao em financeiro_pagamentos ou ja removido).');

  // Devolve a linha do SAP pra fila de vinculo manual (nao perde o dado do pagamento).
  try {
    const { data: reabertas } = await client.from(TABELA_SAP_SEM_VINCULO)
      .update({ vinculado_fatura_id: null, vinculado_por: null, vinculado_em: null })
      .eq('vinculado_fatura_id', fatura.id)
      .eq('numero_fatura', pagamento.numero_fatura || '')
      .eq('valor_pago', Number(pagamento.valor_pago || 0))
      .select('id');
    if (!reabertas?.length) {
      await client.from(TABELA_SAP_SEM_VINCULO).upsert([{
        chave: chaveSapSemVinculo({ ...pagamento, cnpj: '' }),
        numero_fatura: pagamento.numero_fatura || null,
        valor_pago: Number(pagamento.valor_pago || 0),
        documento_compensacao: pagamento.documento_compensacao || null,
        partida: pagamento.partida || null,
        lancamento_contabil: pagamento.lancamento_contabil || null,
        data_pagamento: pagamento.data_pagamento || null,
        data_lancamento: pagamento.data_lancamento || null,
        compensado: pagamento.resultado === 'PAGO' || pagamento.resultado === 'DIVERGENTE',
        lancada_financeiro: pagamento.resultado === 'LANCADA_FINANCEIRO',
        motivo: 'VINCULO_DESFEITO',
      }], { onConflict: 'chave' });
    }
  } catch (error) {
    console.warn('[Pagamentos SAP] linha nao devolvida a fila sem vinculo:', error?.message || error);
  }

  // Recalcula o que a fatura mostra a partir dos pagamentos que sobraram.
  const restantes = await listarPagamentosDaFatura(fatura.id);
  const compensados = restantes.filter((p) => p.resultado === 'PAGO' || p.resultado === 'DIVERGENTE');
  const lancados = restantes.filter((p) => p.resultado === 'LANCADA_FINANCEIRO');
  const maisRecente = (lista, campo) => lista.slice().sort((a, b) => String(b[campo] || '').localeCompare(String(a[campo] || '')))[0];
  const ultimaCompensacao = maisRecente(compensados, 'data_pagamento');
  const ultimoLancamento = maisRecente(lancados, 'data_lancamento');
  const ultimaPartida = maisRecente(restantes.filter((p) => p.partida), 'data_pagamento');
  const patch = {
    partida: ultimaCompensacao?.partida || ultimaPartida?.partida || null,
    valor_pago: compensados.length ? Number(compensados.reduce((acc, p) => acc + Number(p.valor_pago || 0), 0).toFixed(2)) : null,
    data_pagamento: ultimaCompensacao?.data_pagamento || null,
    lancamento_financeiro: ultimoLancamento?.lancamento_contabil || null,
    lancamento_financeiro_em: ultimoLancamento?.data_lancamento || null,
    updated_at: agora,
  };
  let statusNovo = fatura.status;
  if (!compensados.length && String(fatura.status).startsWith('PAGA')) {
    const anteriores = ['ENVIADA_AO_FINANCEIRO', 'LIBERADA_COM_DESCONTO', 'PRONTA_PARA_PAGAMENTO'];
    const ultimoEvento = (state.historico || [])
      .filter((h) => h.fatura_id === fatura.id && anteriores.includes(h.status_novo))
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
    statusNovo = ultimoEvento?.status_novo || (fatura.status === 'PAGA_COM_DESCONTO' ? 'LIBERADA_COM_DESCONTO' : 'PRONTA_PARA_PAGAMENTO');
    patch.status = statusNovo;
  }
  const { error: erroFatura } = await client.from('faturas').update(patch).eq('id', fatura.id);
  if (erroFatura) throw new Error(`Pagamento removido, mas nao consegui atualizar a fatura: ${erroFatura.message}`);

  const historico = {
    id: uid('hist'), fatura_id: fatura.id, created_at: agora, acao: 'VINCULO_PAGAMENTO_DESFEITO',
    status_anterior: fatura.status, status_novo: statusNovo,
    descricao: `Vinculo de pagamento SAP desfeito (doc. ${pagamento.partida || pagamento.lancamento_contabil || pagamento.documento_compensacao || '-'}, valor ${Number(pagamento.valor_pago || 0).toFixed(2)}): vinculado a fatura errada.`,
    usuario_nome: usuarioNome || 'Usuario',
  };
  await client.from('auditoria_fatura_historico').insert(historico);

  return {
    ...state,
    faturas: state.faturas.map((f) => (f.id === fatura.id ? { ...f, ...patch } : f)),
    historico: [historico, ...(state.historico || [])],
    pagamentos: (state.pagamentos || []).filter((p) => p.id !== pagamento.id),
  };
}
