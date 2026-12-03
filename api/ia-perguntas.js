/**
 * Agente de nuvem do modulo "Perguntas para a IA" (OpenAI ou Kimi, escolhido por pergunta no campo "atendente").
 *
 * GET /api/ia-perguntas — cron da Vercel de hora em hora (vercel.json). ?agora=1 = botao "Processar fila agora".
 * So pega perguntas com atendente OPENAI ou KIMI; as do CLAUDE (padrao) sao atendidas pelo script local
 * scripts/ia-perguntas-atender.mjs (guia em docs/ia-perguntas-atendimento.md).
 *  - Duvidas (fatura, auditoria, CT-e, AMD...): agente com ferramentas de CONSULTA somente leitura no Supabase;
 *    responde e avalia (tipo, prioridade, se precisa da equipe). Planilhas anexadas entram como amostra.
 *  - Formatar tabela (modelo Verum): le as planilhas anexadas, manda em lotes de 40 linhas com o mesmo prompt da
 *    tela Importacao IA de tabelas (api/_iaTabelasVerum.mjs), guarda o progresso em ia_perguntas.trabalho e, se nao
 *    couber em uma chamada, aciona a continuacao (?continuar=<id>). No fim anexa os xlsx oficiais (rotas/fretes) e
 *    um de conferencia (generalidades, gaps, observacoes).
 * Variaveis: SUPABASE_URL (ou VITE_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET (opcional),
 * OpenAI: OPENAI_API_KEY, OPENAI_MODEL / IA_PERGUNTAS_MODEL, OPENAI_BASE_URL;
 * Kimi: KIMI_API_KEY, KIMI_MODEL / IA_PERGUNTAS_KIMI_MODEL, KIMI_BASE_URL. ROBO_URL_BASE para a continuacao.
 */
import { createClient } from '@supabase/supabase-js';
import * as tabelasVerum from './_iaTabelasVerum.mjs';
import { avisarChamadosClaude } from './_avisoClaude.mjs';
import { janelaConferencia } from '../src/utils/conferenciaFaturasEmail.js';

export const config = { maxDuration: 300 };

const ORCAMENTO_MS = 230000; // nao comeca pergunta nova depois disso
const MAX_PERGUNTAS = 20; // por rodada
const MAX_PASSOS = 10; // idas e voltas com ferramentas por pergunta
const MAX_TENTATIVAS = 3;
const LIMITE_LINHAS = 50;
const LIMITE_SAIDA = 14000; // caracteres por resultado de ferramenta

// Somente leitura. Tabelas com dado sensivel (usuarios, senhas, tokens, dados bancarios) ficam de fora.
const TABELAS = {
  faturas: 'Faturas de frete (cabecalho): numero_fatura, transportadora, status, valor_fatura, datas, auditor, partida/pagamento.',
  fatura_detalhes: 'CT-es/NFS-e de cada fatura (fatura_id): chave_cte, numero_cte, serie_cte, valor_frete, valores calculados, canal, excluido_da_versao.',
  auditoria_fatura_historico: 'Historico de acoes da fatura (fatura_id, acao, status_anterior, status_novo, descricao, usuario_nome, created_at).',
  auditor_robo_config: 'Configuracao do Robo Auditor (id=1): ativo, horas, dias_semana, max_faturas.',
  auditor_robo_transportadoras: 'Transportadoras na lista do Robo Auditor (ativo, modo, data_inicio, created_at, auditor).',
  auditor_robo_execucoes: 'Decisao do robo por fatura (fatura_id, decisao ENVIAR_LAUDO|ENVIAR_APROVACAO|REVISAO_AUDITOR, motivo, valor_descontar, acao_executada).',
  auditor_robo_rodadas: 'Historico de rodadas do robo (iniciado_em, analisadas, erros, faturas jsonb).',
  auditoria_cte_resultados: 'Resultado da auditoria por CT-e.',
  auditoria_cte_jornada: 'Jornada/etapas de auditoria por CT-e.',
  fatura_cte_divergencias: 'Divergencias por CT-e de fatura.',
  fatura_cte_retiradas: 'CT-es retirados de faturas.',
  cte_aguardando_nova_fatura: 'CT-es aguardando nova fatura.',
  transportadoras: 'Cadastro de transportadoras (nome, status, flags).',
  transportadora_cnpjs: 'CNPJs por transportadora.',
  transportadora_vinculos: 'Vinculos de nome/CNPJ das transportadoras (Ferramentas).',
  origens: 'Origens (CDs) de cada transportadora: transportadora_id, cidade, canal, status. Tabela vigente = origem + rotas + cotacoes + generalidades.',
  rotas: 'Rotas da tabela vigente (origem_id, destino, IBGE, prazo). Grande: sempre filtrar por origem_id.',
  cotacoes: 'Fretes/faixas de peso da tabela vigente (origem_id). Filtrar por origem_id.',
  generalidades: 'Taxas gerais da tabela vigente (origem_id): gris, ad valorem, pedagio, TDA etc.',
  origem_equivalencias: 'Excecoes de origem por transportadora (ex.: Serra equivale a Vitoria).',
  tabelas_negociacao: 'Tabelas em negociacao (simulador).',
  reajustes_controle: 'Reajustes de tabela (vigencia por origem).',
  realizado_local_ctes: 'Base de CT-es realizados (1,3M linhas). Filtrar por chave_cte, numero_cte ou transportadora+periodo; nunca ilike em cidade.',
  lotacao_cargas: 'Cargas de lotacao (DIST).',
  lotacao_tabelas: 'Tabelas de lotacao.',
  financeiro_pagamentos: 'Pagamentos de faturas.',
  ctes_lancamentos_sap: 'Lancamentos SAP por CT-e (partidas).',
  robo_faturas_transportadoras: 'Transportadoras do robo identificador de faturas ausentes.',
  robo_faturas_execucoes: 'Execucoes do robo identificador de faturas ausentes.',
  entrega_baixas_manuais: 'Baixas manuais de entrega de CT-e.',
  auditoria_carteiras: 'Carteiras de auditores (qual auditor cuida de qual transportadora).',
  fatura_boleto_controle: 'Controle de boletos das faturas.',
  canal_transportadora_parametrizacoes: 'Parametrizacao de canal por transportadora (ex.: aceita canal invertido).',
  ibge_municipios: 'Municipios IBGE.',
};
const TABELAS_PEQUENAS = new Set(['auditor_robo_config', 'auditor_robo_transportadoras', 'transportadoras', 'robo_faturas_transportadoras', 'auditoria_carteiras', 'canal_transportadora_parametrizacoes', 'origem_equivalencias']);
const OPERADORES = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'ilike', 'in', 'is']);
const STATUS_ROBO_AUDITA = ['RECEBIDA', 'PRE_AUDITADA_VERUM', 'REAUDITADA_CENTRAL', 'COM_DIVERGENCIA'];
const ROBO_DATA_INICIO = '2026-10-13';

const CONHECIMENTO = `Voce e o assistente de auditoria de fretes da Central Fretes (AMD). Responde duvidas de usuarios internos
sobre faturas, auditoria, CT-es, tabelas de frete e o calculo AMD. Sempre em portugues do Brasil, claro e objetivo.
Use as ferramentas para CONSULTAR o banco antes de afirmar qualquer coisa sobre um caso concreto. Nunca invente dados;
se nao encontrou, diga o que procurou e o que faltou. Voce NAO altera nada no sistema: so explica e orienta.

Regras do negocio que voce deve conhecer:
- Robo Auditor (Automacao > Robo Auditor): roda nos horarios/dias de auditor_robo_config. So audita fatura que:
  (1) esta com status RECEBIDA, PRE_AUDITADA_VERUM, REAUDITADA_CENTRAL ou COM_DIVERGENCIA;
  (2) e de transportadora ATIVA em auditor_robo_transportadoras (nome comparado sem acento/caixa);
  (3) entrou (created_at, horario de Brasilia) a partir do data_inicio da transportadora (padrao: 1 dia antes de ela entrar na lista);
  (4) ainda nao tem linha em auditor_robo_execucoes (se tem, ja foi analisada: veja decisao e motivo).
  Decisoes: ENVIAR_APROVACAO (correta, vai p/ gestao), ENVIAR_LAUDO (tem desconto), REVISAO_AUDITOR (precisa de pessoa).
  Fatura que nao coube no tempo aparece em auditor_robo_rodadas.faturas com tipo "nao_concluiu" e vai para o fim da fila.
  Fatura so de NFS-e e liberada quando as notas lancadas (MIRO) somam o valor da fatura.
  Para "por que nao auditou a fatura X" use primeiro a ferramenta diagnosticar_fatura.
- Calculo do frete por taxa: se a taxa da faixa > 0, soma tudo (inclui minimo); se taxa = 0, pega o maior.
- AMD so calcula transportadoras contratadas (com tabela); courier/aereas sem tabela dao AMD = 0 (esperado, nao e bug).
- Canal AMBOS = tabela serve ATACADO e B2C. Vigencia de reajuste e a da ORIGEM do CT-e.
- Transportadora com "opera lotacao": DIST primeiro, depois tabela, depois fracionado.
- peso_cubado da base e calculado com fator 300 fixo.
- Fatura tratada e documento fechado: reimportacao so preenche campos vazios.

Ao terminar, responda SOMENTE com JSON valido:
{"resposta":"texto para o usuario (pode ter quebras de linha, listas com -)",
 "avaliacao":{"tipo":"DUVIDA|PROBLEMA_DADOS|BUG_SISTEMA|MELHORIA|OUTRO","prioridade":"BAIXA|MEDIA|ALTA",
 "precisa_humano":true|false,"acao_sugerida":"o que alguem do time deveria fazer (ou vazio)","resumo":"1 linha"}}
Marque precisa_humano=true quando a resposta depender de decisao/acao de uma pessoa, de dado que voce nao achou, ou de correcao no sistema.`;

const FERRAMENTAS = [
  {
    type: 'function',
    function: {
      name: 'diagnosticar_fatura',
      description: 'Diagnostico completo de uma fatura: dados, status, se o Robo Auditor deveria pegar, decisao do robo, historico e CT-es. Use para perguntas sobre uma fatura especifica.',
      parameters: {
        type: 'object',
        properties: {
          numero_fatura: { type: 'string', description: 'Numero da fatura (com ou sem zeros a esquerda).' },
          transportadora: { type: 'string', description: 'Parte do nome da transportadora (opcional, para desempatar).' },
        },
        required: ['numero_fatura'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'buscar_cte',
      description: 'Procura um CT-e pela chave (44 digitos) ou numero: em quais faturas esta, resultado de auditoria e linha da base realizada.',
      parameters: {
        type: 'object',
        properties: {
          chave_ou_numero: { type: 'string' },
          transportadora: { type: 'string', description: 'Opcional; recomendado quando busca por numero.' },
        },
        required: ['chave_ou_numero'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'descrever_tabela',
      description: 'Mostra as colunas e uma linha de exemplo de uma tabela permitida.',
      parameters: { type: 'object', properties: { tabela: { type: 'string', enum: Object.keys(TABELAS) } }, required: ['tabela'] },
    },
  },
  {
    type: 'function',
    function: {
      name: 'consultar_tabela',
      description: `Consulta somente leitura (max ${LIMITE_LINHAS} linhas). Tabelas grandes exigem pelo menos um filtro. Tabelas: ${Object.entries(TABELAS).map(([k, v]) => `${k} = ${v}`).join(' | ')}`,
      parameters: {
        type: 'object',
        properties: {
          tabela: { type: 'string', enum: Object.keys(TABELAS) },
          colunas: { type: 'string', description: 'Lista separada por virgula; vazio = todas.' },
          filtros: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                coluna: { type: 'string' },
                operador: { type: 'string', enum: [...OPERADORES] },
                valor: { description: 'Para "in" use lista; para "is" use null/true/false; para "ilike" use %texto%.' },
              },
              required: ['coluna', 'operador', 'valor'],
            },
          },
          ordenar_por: { type: 'string' },
          decrescente: { type: 'boolean' },
          limite: { type: 'integer' },
          contar: { type: 'boolean', description: 'true = devolve tambem o total de linhas que batem com o filtro.' },
        },
        required: ['tabela'],
      },
    },
  },
];

const norm = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
const digitos = (v) => String(v ?? '').replace(/\D+/g, '');
const coluna = (v) => String(v || '').replace(/[^a-zA-Z0-9_]/g, '');
const dataBrasilia = (v) => (v ? new Date(new Date(v).getTime() - 3 * 36e5).toISOString().slice(0, 10) : '');

function enxugar(valor, profundidade = 0) {
  if (valor == null) return valor;
  if (typeof valor === 'string') return valor.length > 300 ? `${valor.slice(0, 300)}…` : valor;
  if (Array.isArray(valor)) return valor.slice(0, 30).map((v) => enxugar(v, profundidade + 1));
  if (typeof valor === 'object') {
    if (profundidade > 3) return '[...]';
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, enxugar(v, profundidade + 1)]));
  }
  return valor;
}

function saida(obj) {
  const texto = JSON.stringify(enxugar(obj));
  return texto.length > LIMITE_SAIDA ? `${texto.slice(0, LIMITE_SAIDA)}… (resultado cortado; refine o filtro)` : texto;
}

function dataInicioRobo(cfg) {
  if (/^\d{4}-\d{2}-\d{2}/.test(String(cfg?.data_inicio || ''))) return String(cfg.data_inicio).slice(0, 10);
  if (!cfg?.created_at) return ROBO_DATA_INICIO;
  const b = new Date(new Date(cfg.created_at).getTime() - 3 * 36e5);
  b.setUTCDate(b.getUTCDate() - 1);
  return b.toISOString().slice(0, 10);
}

async function diagnosticarFatura(db, { numero_fatura: numero, transportadora }) {
  const bruto = String(numero || '').trim();
  const semZeros = digitos(bruto).replace(/^0+/, '');
  const candidatos = [...new Set([bruto, semZeros].filter(Boolean))];
  if (!candidatos.length) return { erro: 'Informe o numero da fatura.' };
  let q = db.from('faturas').select('*').or(candidatos.map((c) => `numero_fatura.eq.${c.replace(/[,()]/g, '')}`).join(',')).limit(10);
  if (transportadora) q = q.ilike('transportadora', `%${String(transportadora).replace(/[%,()]/g, '')}%`);
  let { data: faturas, error } = await q;
  if (error) return { erro: error.message };
  if (!faturas?.length && semZeros) {
    ({ data: faturas } = await db.from('faturas').select('*').ilike('numero_fatura', `%${semZeros}`).limit(10));
  }
  if (!faturas?.length) return { encontrada: false, observacao: `Nenhuma fatura com numero ${candidatos.join(' / ')}. Pode nao ter sido importada (DOCCOB/Verum) ainda.` };

  const [{ data: cfgRobo }, { data: lista }] = await Promise.all([
    db.from('auditor_robo_config').select('*').eq('id', 1).maybeSingle(),
    db.from('auditor_robo_transportadoras').select('*'),
  ]);
  const listaPorNome = new Map((lista || []).map((r) => [norm(r.transportadora), r]));
  const resultado = [];
  for (const f of faturas.slice(0, 5)) {
    const id = String(f.id);
    // eslint-disable-next-line no-await-in-loop
    const [exec, hist, dets, rodadas] = await Promise.all([
      db.from('auditor_robo_execucoes').select('*').eq('fatura_id', id).maybeSingle(),
      db.from('auditoria_fatura_historico').select('acao,status_anterior,status_novo,descricao,usuario_nome,created_at').eq('fatura_id', id).order('created_at', { ascending: false }).limit(12),
      db.from('fatura_detalhes').select('numero_cte,serie_cte,chave_cte,valor_frete,canal,excluido_da_versao').eq('fatura_id', id).limit(400),
      db.from('auditor_robo_rodadas').select('iniciado_em,faturas').gte('iniciado_em', new Date(Date.now() - 7 * 864e5).toISOString()).order('iniciado_em', { ascending: false }).limit(150),
    ]);
    const naLista = listaPorNome.get(norm(f.transportadora));
    const entrada = dataBrasilia(f.created_at || f.importado_em);
    const inicio = naLista ? dataInicioRobo(naLista) : null;
    const detalhes = (dets.data || []).filter((d) => !d.excluido_da_versao);
    const nfse = detalhes.filter((d) => digitos(d.chave_cte).length !== 44 && (/^[A-Z]{2}N$/.test(String(d.serie_cte || '').toUpperCase()) || String(d.serie_cte || '').toUpperCase() === 'OS'));
    const naoConcluiu = (rodadas.data || []).flatMap((r) => (Array.isArray(r.faturas) ? r.faturas : []).filter((x) => String(x?.fatura_id || '') === id || (x?.numero === f.numero_fatura && norm(x?.transportadora) === norm(f.transportadora))).map((x) => ({ em: r.iniciado_em, tipo: x.tipo, decisao: x.decisao, motivo: x.motivo })));
    const checagens = {
      status_elegivel: STATUS_ROBO_AUDITA.includes(f.status),
      transportadora_na_lista_do_robo: Boolean(naLista),
      transportadora_ativa_no_robo: Boolean(naLista?.ativo),
      data_entrada_fatura: entrada,
      data_inicio_robo_transportadora: inicio,
      entrada_apos_inicio: inicio ? entrada >= inicio : null,
      ja_tem_execucao_do_robo: Boolean(exec.data),
    };
    const motivos = [];
    if (!checagens.status_elegivel) motivos.push(`Status ${f.status} nao e auditado pelo robo (so ${STATUS_ROBO_AUDITA.join(', ')}).`);
    if (!naLista) motivos.push(`Transportadora "${f.transportadora}" nao esta na lista do Robo Auditor.`);
    else if (!naLista.ativo) motivos.push(`Transportadora "${f.transportadora}" esta na lista do robo, mas INATIVA.`);
    if (inicio && entrada && entrada < inicio) motivos.push(`Fatura entrou em ${entrada}, antes do inicio do robo para a transportadora (${inicio}).`);
    if (exec.data) motivos.push(`Robo ja analisou: decisao ${exec.data.decisao} (${exec.data.motivo || 'sem motivo'})${exec.data.acao_executada ? ', acao executada' : ', ainda sem acao executada'}.`);
    if (naoConcluiu.some((x) => x.tipo === 'nao_concluiu')) motivos.push('Nos ultimos 7 dias o robo tentou e nao concluiu no tempo (foi para o fim da fila).');
    if (nfse.length && nfse.length === detalhes.length) motivos.push('Fatura so de NFS-e: e liberada quando as notas lancadas (MIRO) somam o valor da fatura.');
    if (!motivos.length) motivos.push('Fatura elegivel e ainda nao analisada: deve entrar na proxima rodada do robo (ver horarios na configuracao).');
    resultado.push({
      fatura: f,
      checagens,
      motivos_provaveis: motivos,
      execucao_robo: exec.data || null,
      tentativas_recentes_robo: naoConcluiu.slice(0, 10),
      historico_recente: hist.data || [],
      ctes: { total: detalhes.length, nfse: nfse.length, excluidos_da_versao: (dets.data || []).length - detalhes.length, amostra: detalhes.slice(0, 10) },
    });
  }
  return { encontrada: true, config_robo: cfgRobo || '(sem config: padrao ativo 6h/12h/19h)', faturas: resultado, outras_com_mesmo_numero: Math.max(faturas.length - 5, 0) };
}

async function buscarCte(db, { chave_ou_numero: valor, transportadora }) {
  const d = digitos(valor);
  if (!d) return { erro: 'Informe chave ou numero.' };
  const porChave = d.length === 44;
  const filtroTransp = (q) => (transportadora ? q.ilike('transportadora', `%${String(transportadora).replace(/[%,()]/g, '')}%`) : q);
  const numeros = [...new Set([d, d.replace(/^0+/, '')])];
  const [det, realizado] = await Promise.all([
    filtroTransp(porChave
      ? db.from('fatura_detalhes').select('*').eq('chave_cte', d)
      : db.from('fatura_detalhes').select('*').in('numero_cte', numeros)).limit(20),
    filtroTransp(porChave
      ? db.from('realizado_local_ctes').select('*').eq('chave_cte', d)
      : db.from('realizado_local_ctes').select('*').in('numero_cte', numeros)).limit(10),
  ]);
  const idsFat = [...new Set((det.data || []).map((x) => x.fatura_id).filter(Boolean))];
  const { data: faturas } = idsFat.length ? await db.from('faturas').select('id,numero_fatura,transportadora,status,valor_fatura,created_at').in('id', idsFat) : { data: [] };
  let auditoria = null;
  if (porChave) {
    const r = await db.from('auditoria_cte_resultados').select('*').eq('chave_cte', d).limit(5);
    auditoria = r.error ? `indisponivel: ${r.error.message}` : r.data;
  }
  return {
    em_faturas: (det.data || []).map((x) => ({ ...x, fatura: (faturas || []).find((f) => String(f.id) === String(x.fatura_id)) || null })),
    erro_faturas: det.error?.message,
    base_realizado: realizado.data || [],
    erro_base: realizado.error?.message,
    auditoria_cte: auditoria,
  };
}

async function descreverTabela(db, { tabela }) {
  if (!TABELAS[tabela]) return { erro: 'Tabela nao permitida.' };
  const { data, error } = await db.from(tabela).select('*').limit(1);
  if (error) return { erro: error.message };
  return { tabela, descricao: TABELAS[tabela], colunas: data?.[0] ? Object.keys(data[0]) : '(tabela vazia)', exemplo: data?.[0] || null };
}

async function consultarTabela(db, args) {
  const { tabela, colunas, filtros = [], ordenar_por: ordenar, decrescente, limite, contar } = args || {};
  if (!TABELAS[tabela]) return { erro: `Tabela nao permitida. Use uma de: ${Object.keys(TABELAS).join(', ')}` };
  const lista = Array.isArray(filtros) ? filtros : [];
  if (!lista.length && !TABELAS_PEQUENAS.has(tabela)) return { erro: 'Tabela grande: informe pelo menos um filtro.' };
  const cols = String(colunas || '').split(',').map(coluna).filter(Boolean).join(',') || '*';
  let q = db.from(tabela).select(cols, contar ? { count: 'exact' } : undefined);
  for (const f of lista) {
    const c = coluna(f?.coluna);
    const op = String(f?.operador || '');
    if (!c || !OPERADORES.has(op)) return { erro: `Filtro invalido: ${JSON.stringify(f)}` };
    if (op === 'in') q = q.in(c, (Array.isArray(f.valor) ? f.valor : String(f.valor).split(',')).slice(0, 200));
    else if (op === 'is') q = q.is(c, f.valor === 'null' ? null : f.valor);
    else q = q[op](c, f.valor);
  }
  if (ordenar) q = q.order(coluna(ordenar), { ascending: !decrescente });
  q = q.limit(Math.min(Math.max(Number(limite) || 20, 1), LIMITE_LINHAS));
  const { data, error, count } = await q;
  if (error) return { erro: error.message, dica: /timeout|statement/i.test(error.message) ? 'Consulta pesada: use filtro por igualdade (chave, id, transportadora) em vez de ilike.' : undefined };
  return { linhas: data?.length || 0, total: contar ? count : undefined, dados: data };
}

async function executarFerramenta(db, nome, args) {
  if (nome === 'diagnosticar_fatura') return diagnosticarFatura(db, args);
  if (nome === 'buscar_cte') return buscarCte(db, args);
  if (nome === 'descrever_tabela') return descreverTabela(db, args);
  if (nome === 'consultar_tabela') return consultarTabela(db, args);
  return { erro: `Ferramenta desconhecida: ${nome}` };
}

function extrairJson(texto = '') {
  const limpo = String(texto).replace(/^```(json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try { return JSON.parse(limpo); } catch { /* segue */ }
  const m = limpo.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* segue */ } }
  return { resposta: limpo, avaliacao: { tipo: 'OUTRO', prioridade: 'MEDIA', precisa_humano: true, acao_sugerida: 'Resposta fora do formato; revisar.', resumo: '' } };
}

// ---------------------------------------------------------------------------------------------------------------
// Provedores (mesmas variaveis da tela Importacao IA de tabelas). Os dois falam o formato chat/completions.
const PROVEDORES = {
  OPENAI: {
    nome: 'OpenAI',
    chave: () => process.env.OPENAI_API_KEY,
    baseUrl: () => String(process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, ''),
    modelo: () => process.env.IA_PERGUNTAS_MODEL || process.env.OPENAI_MODEL || 'gpt-5.6-luna',
    variavel: 'OPENAI_API_KEY',
  },
  KIMI: {
    nome: 'Kimi',
    chave: () => process.env.KIMI_API_KEY,
    baseUrl: () => String(process.env.KIMI_BASE_URL || 'https://api.moonshot.ai/v1').replace(/\/$/, ''),
    modelo: () => process.env.IA_PERGUNTAS_KIMI_MODEL || process.env.KIMI_MODEL || 'kimi-k3',
    variavel: 'KIMI_API_KEY',
  },
};
const ATENDENTES_NUVEM = Object.keys(PROVEDORES);
const BUCKET = 'ia-perguntas-anexos';
const TIMEOUT_CHAMADA_MS = 200000;
const CONCORRENCIA_LOTES = 4;
const MAX_ENCADEAMENTO = 40;

function configProvedor(atendente) {
  const p = PROVEDORES[atendente];
  if (!p) return null;
  return { atendente, nome: p.nome, apiKey: p.chave(), baseUrl: p.baseUrl(), model: p.modelo(), variavel: p.variavel };
}

async function chamarModelo(ia, { messages, ferramentas = null, semFerramentas = false, json = false }) {
  const corpo = { model: ia.model, messages };
  if (ferramentas) { corpo.tools = ferramentas; corpo.tool_choice = semFerramentas ? 'none' : 'auto'; }
  if (json) corpo.response_format = { type: 'json_object' };
  // Modelos de raciocinio da OpenAI (ex.: gpt-5.6-luna) recusam ferramentas no chat/completions com reasoning ligado:
  // nesse caso manda reasoning_effort 'none' (ou o de IA_PERGUNTAS_REASONING_EFFORT) e lembra para as proximas chamadas.
  if (ferramentas && ia.reasoningEffort) corpo.reasoning_effort = ia.reasoningEffort;
  const r = await fetch(`${ia.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ia.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(TIMEOUT_CHAMADA_MS),
  });
  const payload = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = payload?.error?.message || payload?.message || `HTTP ${r.status}`;
    if (ferramentas && !ia.reasoningEffort && /reasoning_effort/i.test(msg)) {
      ia.reasoningEffort = process.env.IA_PERGUNTAS_REASONING_EFFORT || 'none';
      return chamarModelo(ia, { messages, ferramentas, semFerramentas, json });
    }
    if (/insufficient_quota|exceeded your current quota|billing|balance/i.test(msg)) throw new Error(`${ia.nome} sem saldo/quota: ${msg}`);
    throw new Error(`${ia.nome}: ${msg}`);
  }
  return payload;
}

const conversaDe = (p) => (Array.isArray(p.mensagens) && p.mensagens.length ? p.mensagens : [{ autor: 'usuario', nome: p.usuario_nome, texto: p.pergunta, em: p.criado_em, anexos: [] }]);
const agoraIso = () => new Date().toISOString();
const totalAnexos = (mensagens) => mensagens.reduce((t, m) => t + ((m.anexos || []).length), 0);

async function baixarAnexo(db, anexo) {
  const { data, error } = await db.storage.from(BUCKET).download(anexo.path);
  if (error) throw new Error(`Nao baixou ${anexo.nome}: ${error.message}`);
  return Buffer.from(await data.arrayBuffer());
}

async function subirArquivos(db, p, arquivos) {
  const pasta = `${agoraIso().slice(0, 10)}/resp-${p.numero}-${Math.random().toString(36).slice(2, 8)}`;
  const anexos = [];
  for (const a of arquivos) {
    const caminho = `${pasta}/${a.nome}`;
    // eslint-disable-next-line no-await-in-loop
    const { error } = await db.storage.from(BUCKET).upload(caminho, a.bytes, { upsert: false, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    if (error) throw new Error(`Upload de ${a.nome}: ${error.message}`);
    const { data } = db.storage.from(BUCKET).getPublicUrl(caminho);
    anexos.push({ nome: a.nome, tamanho: a.bytes.length, path: caminho, url: data?.publicUrl || '' });
  }
  return anexos;
}

// Amostra das planilhas anexadas (para a IA de duvidas enxergar o que o usuario mandou).
async function amostraAnexos(db, p) {
  const partes = [];
  for (const m of conversaDe(p).filter((x) => x.autor === 'usuario')) {
    for (const a of m.anexos || []) {
      if (!tabelasVerum.ehPlanilha(a.nome)) { partes.push(`Anexo ${a.nome}: (arquivo nao lido automaticamente)`); continue; }
      try {
        // eslint-disable-next-line no-await-in-loop
        const linhas = tabelasVerum.lerPlanilha(await baixarAnexo(db, a), a.nome);
        partes.push(`Anexo ${a.nome} (${linhas.length} linhas; amostra): ${JSON.stringify(linhas.slice(0, 25)).slice(0, 6000)}`);
      } catch (e) { partes.push(`Anexo ${a.nome}: ${e.message}`); }
    }
  }
  return partes.join('\n');
}

async function responderPergunta(db, pergunta, ia, prazoFinal) {
  const conversa = conversaDe(pergunta);
  const anexos = await amostraAnexos(db, pergunta);
  const messages = [
    { role: 'system', content: CONHECIMENTO },
    { role: 'user', content: `Dados da solicitacao #${pergunta.numero}: categoria ${pergunta.categoria}; referencia informada: ${pergunta.referencia || '(nenhuma)'}; usuario: ${pergunta.usuario_nome || '-'}; aberta em ${pergunta.criado_em}. Hoje: ${new Date().toISOString().slice(0, 10)}.${anexos ? `\n${anexos}` : ''}` },
    ...conversa.map((m) => ({ role: m.autor === 'usuario' ? 'user' : 'assistant', content: `${m.autor === 'humano' ? `[Resposta de ${m.nome || 'equipe'}] ` : ''}${m.texto}` })),
  ];
  const consultas = [];
  let tokens = 0;
  for (let passo = 0; passo < MAX_PASSOS; passo += 1) {
    const ultimoPasso = passo === MAX_PASSOS - 1 || Date.now() > prazoFinal;
    if (ultimoPasso) messages.push({ role: 'user', content: 'Limite de consultas atingido: responda agora com o que ja apurou, no formato JSON pedido.' });
    // eslint-disable-next-line no-await-in-loop
    const payload = await chamarModelo(ia, { messages, ferramentas: FERRAMENTAS, semFerramentas: ultimoPasso });
    tokens += Number(payload?.usage?.total_tokens || 0);
    const msg = payload?.choices?.[0]?.message;
    if (!msg) throw new Error(`${ia.nome} nao devolveu mensagem.`);
    const chamadas = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (!chamadas.length || ultimoPasso) return { ...extrairJson(msg.content || ''), consultas, tokens };
    messages.push(msg);
    for (const chamada of chamadas) {
      let args = {};
      try { args = JSON.parse(chamada.function?.arguments || '{}'); } catch { args = {}; }
      let resultado;
      try {
        // eslint-disable-next-line no-await-in-loop
        resultado = await executarFerramenta(db, chamada.function?.name, args);
      } catch (e) {
        resultado = { erro: e.message || String(e) };
      }
      consultas.push({ ferramenta: chamada.function?.name, args, linhas: resultado?.linhas ?? (resultado?.faturas?.length || undefined), erro: resultado?.erro });
      messages.push({ role: 'tool', tool_call_id: chamada.id, content: saida(resultado) });
    }
  }
  throw new Error('Agente nao concluiu.');
}

// ---------------------------------------------------------------------------------------------------------------
// Formatar tabela no modelo Verum: le as planilhas anexadas, manda em lotes para a IA (mesmo prompt da Importacao IA),
// guarda o progresso em ia_perguntas.trabalho (continua na chamada seguinte se nao couber no tempo) e devolve os xlsx.
function contextoFormatacao(p) {
  const textos = conversaDe(p).filter((m) => m.autor !== 'ia').map((m) => m.texto).join('\n');
  const canal = /\bb2c\b|e-?commerce/i.test(`${p.referencia || ''} ${textos}`) ? 'B2C' : 'B2B';
  return { canal, contexto: { pedido_do_usuario: textos.slice(0, 3000), referencia: p.referencia || '', canal } };
}

async function linhasDaFormatacao(db, p) {
  // Planilhas da ultima mensagem do usuario que tem anexo (num questionamento novo vale o arquivo novo).
  const doUsuario = conversaDe(p).filter((m) => m.autor === 'usuario' && (m.anexos || []).some((a) => tabelasVerum.ehPlanilha(a.nome)));
  const msg = doUsuario[doUsuario.length - 1];
  if (!msg) return { linhas: [], arquivos: [] };
  const planilhas = msg.anexos.filter((a) => tabelasVerum.ehPlanilha(a.nome));
  const brutas = [];
  for (const a of planilhas) {
    // eslint-disable-next-line no-await-in-loop
    brutas.push(...tabelasVerum.lerPlanilha(await baixarAnexo(db, a), a.nome));
  }
  return { linhas: tabelasVerum.prepararLinhas(brutas), arquivos: planilhas.map((a) => a.nome) };
}

async function formatarTabela(db, p, ia, prazoFinal) {
  const { linhas, arquivos } = await linhasDaFormatacao(db, p);
  if (!linhas.length) {
    return {
      final: true,
      texto: 'Não encontrei planilha (xlsx, xls ou csv) anexada para formatar. Se a tabela veio em PDF ou imagem, reabra a solicitação escolhendo o Claude como atendente, ou anexe a planilha.',
      anexos: [], status: 'AGUARDANDO_HUMANO', tokens: 0,
      avaliacao: { tipo: 'TAREFA', prioridade: 'MEDIA', precisa_humano: true, acao_sugerida: 'Anexar a tabela em planilha.', resumo: 'Sem planilha para formatar' },
    };
  }
  const lotes = tabelasVerum.dividirLotes(linhas);
  const chaveArquivos = `${arquivos.join('|')}#${linhas.length}`;
  const anterior = p.trabalho && p.trabalho.chave === chaveArquivos && p.trabalho.atendente === ia.atendente ? p.trabalho : null;
  const trabalho = anterior || { chave: chaveArquivos, atendente: ia.atendente, total_lotes: lotes.length, resultados: {}, iniciado_em: agoraIso() };
  const { canal, contexto } = contextoFormatacao(p);
  let tokens = 0;
  const faltam = lotes.map((_, i) => i).filter((i) => !trabalho.resultados[i]);
  let proximo = 0;
  const erros = [];
  const trabalhador = async () => {
    while (proximo < faltam.length && Date.now() < prazoFinal) {
      const i = faltam[proximo];
      proximo += 1;
      try {
        // eslint-disable-next-line no-await-in-loop
        const payload = await chamarModelo(ia, { messages: tabelasVerum.mensagensLote({ linhas: lotes[i], contexto, arquivo: arquivos.join(', ') }), json: true });
        tokens += Number(payload?.usage?.total_tokens || 0);
        const texto = payload?.choices?.[0]?.message?.content || '';
        trabalho.resultados[i] = JSON.parse(String(texto).replace(/^```json\s*/i, '').replace(/\s*```$/i, '').trim());
      } catch (e) {
        erros.push(`lote ${i + 1}: ${e.message || e}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCORRENCIA_LOTES, faltam.length) }, trabalhador));
  const feitos = Object.keys(trabalho.resultados).length;
  trabalho.feitos = feitos;
  trabalho.erros = [...(trabalho.erros || []), ...erros].slice(-20);
  if (feitos < lotes.length) {
    // Erro de quota/chave nao adianta repetir: encerra com erro. Senao, continua depois.
    if (erros.length && erros.every((e) => /sem saldo|quota|api key|unauthorized|401/i.test(e))) throw new Error(erros[0]);
    if (erros.length && Number(trabalho.falhas_seguidas || 0) >= 3) throw new Error(`Lotes falhando: ${erros.slice(0, 3).join(' | ')}`);
    trabalho.falhas_seguidas = erros.length && feitos === Number(anterior?.feitos || 0) ? Number(trabalho.falhas_seguidas || 0) + 1 : 0;
    return { final: false, trabalho, tokens, progresso: `${feitos}/${lotes.length} lote(s)` };
  }
  const resultado = tabelasVerum.mesclarResultados(lotes.map((_, i) => trabalho.resultados[i]));
  const gerado = tabelasVerum.gerarArquivosVerum(resultado, { canal, transportadora: p.referencia || '' });
  const anexos = await subirArquivos(db, p, gerado.arquivos);
  const gaps = (resultado.gaps || []).slice(0, 8).map((g) => `- ${g.tipo}: ${g.descricao}${g.linhas_afetadas ? ` (${g.linhas_afetadas} linha(s))` : ''}`);
  const texto = [
    `Tabela formatada no modelo Verum (${ia.nome}), a partir de ${arquivos.join(', ')} — ${linhas.length} linha(s) lida(s).`,
    `- Transportadora: ${resultado.transportadora || p.referencia || '(não identificada)'}; origem: ${resultado.origem?.cidade || '-'}${resultado.origem?.uf ? `/${resultado.origem.uf}` : ''}; canal/unidade: ${canal}.`,
    `- Vigência: ${resultado.vigencia?.inicio || '(não informada — o arquivo usa a padrão do Verum)'}${resultado.vigencia?.fim ? ` a ${resultado.vigencia.fim}` : ''}.`,
    `- ${gerado.rotas} rota(s), ${gerado.fretes} frete(s), ${gerado.generalidades} taxa(s) em generalidades.`,
    gerado.gaps ? `- ${gerado.gaps} ponto(s) para conferir (aba Gaps do arquivo de conferência):\n${gaps.join('\n')}` : '- Sem gaps apontados.',
    'Confira o arquivo de conferência (generalidades, gaps e observações) antes de subir. Se algo estiver errado, responda aqui que eu refaço.',
  ].join('\n');
  return {
    final: true, texto, anexos, tokens, status: 'RESPONDIDA',
    avaliacao: { tipo: 'TAREFA', prioridade: 'MEDIA', precisa_humano: gerado.gaps > 0, acao_sugerida: gerado.gaps ? 'Conferir os gaps antes de subir a tabela.' : '', resumo: `Formatação Verum: ${gerado.rotas} rotas, ${gerado.fretes} fretes` },
  };
}

async function avisarAndamento(db, p, ia, texto) {
  const mensagens = [...conversaDe(p), { autor: 'ia', tipo: 'andamento', nome: `IA (${ia.nome})`, texto, em: agoraIso(), anexos: [] }];
  await db.from('ia_perguntas').update({ mensagens, status: 'EM_ANDAMENTO', atendido_por: `IA (${ia.nome})`, em_analise_desde: agoraIso(), atualizado_em: agoraIso() }).eq('id', p.id);
  return mensagens;
}

async function finalizar(db, p, ia, r, mensagensAtuais) {
  const texto = String(r.texto || r.resposta || '').trim() || 'Nao consegui elaborar uma resposta.';
  const avaliacao = r.avaliacao && typeof r.avaliacao === 'object' ? r.avaliacao : {};
  const mensagens = [...mensagensAtuais, { autor: 'ia', nome: `IA (${ia.nome})`, texto, em: agoraIso(), anexos: r.anexos || [] }];
  const { error } = await db.from('ia_perguntas').update({
    atendido_por: `IA (${ia.nome})`,
    status: r.status || (avaliacao.precisa_humano ? 'AGUARDANDO_HUMANO' : 'RESPONDIDA'),
    resposta: texto, avaliacao, consultas: r.consultas || null, modelo: ia.model,
    tokens: Number(p.tokens || 0) + Number(r.tokens || 0), erro: null, mensagens, qtd_anexos: totalAnexos(mensagens), trabalho: null,
    respondido_em: agoraIso(), atualizado_em: agoraIso(), em_analise_desde: null,
  }).eq('id', p.id);
  if (error) throw new Error(error.message);
}

// Cria na fila a pergunta de cada tarefa fixa ativa, uma vez por dia, a partir da hora configurada (Brasilia),
// nos dias da semana configurados. A conferencia de faturas leva a janela de datas calculada.
async function gerarTarefasFixas(db) {
  const { data: tarefas, error } = await db.from('ia_tarefas_fixas').select('*').eq('ativo', true);
  if (error || !tarefas?.length) return [];
  const agoraBr = new Date(Date.now() - 3 * 3600000);
  const hoje = agoraBr.toISOString().slice(0, 10);
  const geradas = [];
  for (const t of tarefas) {
    const ultimaDia = t.ultima_geracao_em ? new Date(new Date(t.ultima_geracao_em).getTime() - 3 * 3600000).toISOString().slice(0, 10) : '';
    if (ultimaDia === hoje || agoraBr.getUTCHours() < Number(t.hora ?? 8) || !(t.dias_semana || []).includes(agoraBr.getUTCDay())) continue;
    // Trava: so uma chamada gera (a que conseguir gravar a data de hoje).
    // eslint-disable-next-line no-await-in-loop
    const { data: travou } = await db.from('ia_tarefas_fixas').update({ ultima_geracao_em: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq('id', t.id).or(`ultima_geracao_em.is.null,ultima_geracao_em.lt.${hoje}T03:00:00Z`).select('id').maybeSingle();
    if (!travou) continue;
    let extra = '';
    let referencia = t.titulo;
    if (t.id === 'CONFERENCIA_FATURAS_EMAIL') {
      // eslint-disable-next-line no-await-in-loop
      const { data: ultima } = await db.from('conferencia_faturas_rodadas').select('janela_fim').order('executado_em', { ascending: false }).limit(1).maybeSingle();
      const j = janelaConferencia(hoje, ultima?.janela_fim || null, t.config?.defasagem_dias || 2);
      const br = (d) => d.split('-').reverse().join('/');
      referencia = `${t.titulo} · ${br(j.inicio)} a ${br(j.fim)}`;
      extra = `\n\nJANELA: e-mails recebidos de ${br(j.inicio)} a ${br(j.fim)} (horário de Brasília).\nCAIXAS: ${(t.config?.caixas || []).join(', ')}\nAo gravar use: --inicio ${j.inicio} --fim ${j.fim}`;
    }
    const texto = `${t.instrucoes}${extra}`;
    const linha = {
      usuario_id: null, usuario_nome: 'Tarefa fixa (agendada)', usuario_email: '',
      categoria: 'TAREFA_FIXA', atendente: t.atendente || 'CLAUDE', referencia, pergunta: texto,
      mensagens: [{ autor: 'usuario', nome: 'Tarefa fixa (agendada)', texto, em: new Date().toISOString(), anexos: [] }],
      origem: { tipo: 'TAREFA_FIXA', tarefa_id: t.id, dia: hoje },
    };
    // eslint-disable-next-line no-await-in-loop
    let { data: p, error: eP } = await db.from('ia_perguntas').insert(linha).select('numero').single();
    if (eP && /origem/.test(eP.message)) {
      const { origem, ...semOrigem } = linha; // migration 006 ainda nao aplicada
      // eslint-disable-next-line no-await-in-loop
      ({ data: p, error: eP } = await db.from('ia_perguntas').insert(semOrigem).select('numero').single());
    }
    if (eP) { geradas.push(`${t.id}: ${eP.message}`); continue; }
    // eslint-disable-next-line no-await-in-loop
    await db.from('ia_tarefas_fixas').update({ ultima_pergunta_numero: p.numero }).eq('id', t.id);
    geradas.push(`${t.id}: #${p.numero}`);
  }
  return geradas;
}

export default async function handler(req, res) {
  const urlReq = String(req.url || '');
  const manual = /[?&]agora=1\b/.test(urlReq);
  const soAvisar = /[?&]avisar=1\b/.test(urlReq); // tela: acabou de entrar chamado do Claude
  const continuar = (urlReq.match(/[?&]continuar=([0-9a-f-]{36})/) || [])[1] || '';
  const profundidade = Number(req.headers['x-ia-encadeamento'] || 0);
  const segredo = process.env.CRON_SECRET;
  if (!manual && !soAvisar && segredo && req.headers.authorization !== `Bearer ${segredo}`) return res.status(401).json({ erro: 'Nao autorizado.' });
  const inicio = Date.now();
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !chave) return res.status(500).json({ erro: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY nao configuradas.' });
  const db = createClient(url, chave, { auth: { persistSession: false } });

  if (soAvisar) {
    try {
      const r = await avisarChamadosClaude(db);
      return res.status(200).json({ ok: true, avisados: r.avisados.length });
    } catch (e) {
      console.error(e);
      return res.status(502).json({ erro: 'Nao foi possivel enviar o aviso; o cron tenta de novo.' });
    }
  }

  // Tarefas fixas (ex.: conferencia diaria das faturas do e-mail x AMD as 8h): entram sozinhas na fila.
  let tarefasGeradas = [];
  if (!continuar) {
    try { tarefasGeradas = await gerarTarefasFixas(db); } catch (e) { tarefasGeradas = [`erro: ${e.message}`]; }
  }

  // Chamados do Claude ainda sem aviso (inclui a tarefa fixa recem-criada e o que falhou antes).
  let avisoClaude = null;
  if (!continuar) {
    try { avisoClaude = await avisarChamadosClaude(db); } catch (e) { console.error(e); avisoClaude = { erro: 'falha no aviso' }; }
  }

  // So as perguntas destinadas a OpenAI/Kimi. As do Claude (padrao) sao atendidas pelo script local.
  const presaDesde = new Date(Date.now() - 12 * 60000).toISOString();
  let q = db.from('ia_perguntas').select('*').in('atendente', ATENDENTES_NUVEM);
  q = continuar
    ? q.eq('id', continuar)
    : q.or(`status.eq.PENDENTE,and(status.in.(EM_ANALISE,EM_ANDAMENTO),em_analise_desde.lt.${presaDesde})`);
  const { data: fila, error } = await q.order('criado_em', { ascending: true }).limit(MAX_PERGUNTAS);
  if (error) return res.status(500).json({ erro: `ia_perguntas: ${error.message} (aplicar as migrations 20261201_003 a 005 de ia_perguntas)` });

  let rodadaId = null;
  try {
    const { data } = await db.from('ia_perguntas_rodadas').insert({ origem: continuar ? 'continuacao' : (manual ? 'manual' : 'cron'), pendentes: fila?.length || 0 }).select('id').single();
    rodadaId = data?.id || null;
  } catch { rodadaId = null; }

  let respondidas = 0;
  let erros = 0;
  let tokensTotal = 0;
  const detalhe = [];
  const continuarDepois = [];
  for (const p of fila || []) {
    if (Date.now() - inicio > ORCAMENTO_MS) break;
    const ia = configProvedor(p.atendente);
    if (!ia?.apiKey) {
      // eslint-disable-next-line no-await-in-loop
      await db.from('ia_perguntas').update({ status: 'ERRO', erro: `${ia?.nome || p.atendente} nao configurada no servidor (${ia?.variavel || '?'}). Reabra escolhendo outro atendente.`, atualizado_em: agoraIso() }).eq('id', p.id);
      erros += 1;
      detalhe.push(`#${p.numero}: ${p.atendente} sem chave`);
      continue;
    }
    // Trava: so segue se ninguem pegou a pergunta no meio tempo (marca o horario do atendimento).
    // eslint-disable-next-line no-await-in-loop
    const { data: travada } = await db.from('ia_perguntas').update({ em_analise_desde: agoraIso(), tentativas: Number(p.tentativas || 0) + 1, ...(p.status === 'PENDENTE' ? { status: 'EM_ANALISE' } : {}) })
      .eq('id', p.id).eq('status', p.status).select('id').maybeSingle();
    if (!travada) continue;
    const formatar = p.categoria === 'FORMATAR_TABELA';
    try {
      let mensagens = conversaDe(p);
      if (formatar && p.status === 'PENDENTE') {
        // eslint-disable-next-line no-await-in-loop
        mensagens = await avisarAndamento(db, p, ia, `Recebi a tabela e já comecei a formatar no modelo Verum (${ia.nome}). Tabelas grandes são processadas em partes; devolvo os arquivos aqui ao terminar.`);
      }
      const prazo = inicio + ORCAMENTO_MS;
      // eslint-disable-next-line no-await-in-loop
      const r = formatar ? await formatarTabela(db, { ...p, mensagens }, ia, prazo) : await responderPergunta(db, p, ia, prazo + 30000);
      tokensTotal += Number(r.tokens || 0);
      if (formatar && !r.final) {
        // eslint-disable-next-line no-await-in-loop
        await db.from('ia_perguntas').update({ trabalho: r.trabalho, status: 'EM_ANDAMENTO', tentativas: 0, tokens: Number(p.tokens || 0) + Number(r.tokens || 0), atualizado_em: agoraIso(), em_analise_desde: agoraIso() }).eq('id', p.id);
        continuarDepois.push(p.id);
        detalhe.push(`#${p.numero}: formatando ${r.progresso}`);
        break; // o tempo desta chamada acabou
      }
      // eslint-disable-next-line no-await-in-loop
      await finalizar(db, p, ia, r, mensagens);
      respondidas += 1;
      detalhe.push(`#${p.numero}: ${ia.nome} ${r.avaliacao?.tipo || '-'}`);
    } catch (e) {
      erros += 1;
      const tentativas = Number(p.tentativas || 0) + 1;
      const definitivo = tentativas >= MAX_TENTATIVAS || /sem saldo|quota|nao configurada/i.test(String(e.message));
      // eslint-disable-next-line no-await-in-loop
      await db.from('ia_perguntas').update({
        status: definitivo ? 'ERRO' : 'PENDENTE', erro: String(e.message || e).slice(0, 500),
        atualizado_em: agoraIso(), em_analise_desde: null,
      }).eq('id', p.id);
      detalhe.push(`#${p.numero}: erro ${String(e.message || e).slice(0, 120)}`);
    }
  }

  // Formatacao que nao coube no tempo: aciona a proxima chamada (como o Robo Auditor), sem esperar o cron.
  let encadeou = false;
  if (continuarDepois.length && profundidade < MAX_ENCADEAMENTO) {
    const base = String(process.env.ROBO_URL_BASE || process.env.VITE_APP_URL || 'https://central-fretes-2.vercel.app').replace(/\/$/, '');
    const cab = { 'x-ia-encadeamento': String(profundidade + 1) };
    if (segredo) cab.authorization = `Bearer ${segredo}`;
    const resp = await fetch(`${base}/api/ia-perguntas?continuar=${continuarDepois[0]}`, { headers: cab, signal: AbortSignal.timeout(4000) }).catch(() => null);
    encadeou = !resp || resp.ok;
    if (resp && !resp.ok) detalhe.push(`continuacao recusada HTTP ${resp.status}`);
  }

  if (rodadaId) {
    await db.from('ia_perguntas_rodadas').update({
      finalizado_em: agoraIso(), respondidas, erros, tokens: tokensTotal, detalhe: detalhe.join(' | ').slice(0, 2000),
    }).eq('id', rodadaId);
  }
  return res.status(200).json({ ok: true, pendentes: fila?.length || 0, respondidas, erros, tokens: tokensTotal, encadeou, tarefas_fixas: tarefasGeradas, aviso_claude: avisoClaude, detalhe });
}

// Para teste local (scripts de teste com banco/IA simulados).
export const _interno = { formatarTabela, responderPergunta, configProvedor };
