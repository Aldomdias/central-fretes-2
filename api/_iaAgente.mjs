/**
 * Nucleo dos agentes do modulo "Perguntas para a IA", usado por:
 *  - api/ia-perguntas.js (nuvem: OpenAI/Kimi)
 *  - scripts/ada-worker.mjs (local: ADA, sem provedor remoto)
 * Ferramentas SOMENTE LEITURA, conversa com o modelo (chat/completions), formatacao Verum e gravacao da resposta.
 * O objeto "ia" aceita: nome, atendente, baseUrl, apiKey, model e, opcionais (a nuvem nao usa):
 * timeoutMs, maxPassos, limiteSaida, concorrenciaLotes, loteLinhas, conhecimento, ferramentas, prepararArgs, aoConsultar, corpoExtra.
 */
import * as tabelasVerum from './_iaTabelasVerum.mjs';
import { CONHECIMENTO_COMPLETO_ADA } from './_adaConhecimentoFretes.mjs';
import { CONHECIMENTO_MAPA_SUPABASE_ADA, DESCRICOES_TABELAS_ADA, fonteSeguraParaAda } from './_adaMapaSupabase.mjs';
import { ehEntradaTabela, normalizarEntradaTabela } from './_adaEntradaTabela.mjs';
import { faturasPorVencimento } from '../scripts/ada/contagens.mjs';

const MAX_PASSOS = 10; // idas e voltas com ferramentas por pergunta
const LIMITE_LINHAS = 50;
const LIMITE_SAIDA = 14000; // caracteres por resultado de ferramenta
const BUCKET = 'ia-perguntas-anexos';
const TIMEOUT_CHAMADA_MS = 200000;
const CONCORRENCIA_LOTES = 4;

// Somente leitura. Tabelas com dado sensivel (usuarios, senhas, tokens, dados bancarios) ficam de fora.
export const TABELAS = {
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
  tabelas_negociacao: 'Negociacoes de tabela de frete (abertas e concluidas). Filtrar: status_gestao eq EM_NEGOCIACAO para abertas. Colunas: transportadora, canal, origem, status_gestao, usuario_nome (negociador), tipo_negociacao, data_inicio_prevista, numero_amd, created_at.',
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
  tratativas: 'Central de solicitacoes: protocolo (TRT-NNN), tipo (FATURA|CTE|DIST|LOTACAO|CUSTO_ADICIONAL|TRANSPORTADORA|SISTEMA|OUTRO), transportadora, cte, dist, fatura, nf_op, causa_raiz, descricao, impacto_financeiro, prioridade, responsavel_nome, area_responsavel, status (ABERTO|EM_ANALISE|AGUARDANDO_OPERACAO|AGUARDANDO_TRANSPORTADORA|AGUARDANDO_AUDITORIA|CORRIGIDO|CANCELADO|FINALIZADO), prazo, aberto_por_nome, data_abertura, data_conclusao, observacoes.',
  tratativa_historico: 'Historico de acoes de uma tratativa (tratativa_id, acao, status_anterior, status_novo, comentario, user_name, data_hora).',
  ...DESCRICOES_TABELAS_ADA,
};
const TABELAS_PEQUENAS = new Set(['auditor_robo_config', 'auditor_robo_transportadoras', 'transportadoras', 'robo_faturas_transportadoras', 'auditoria_carteiras', 'canal_transportadora_parametrizacoes', 'origem_equivalencias', 'tratativas', 'tratativa_historico']);
const OPERADORES = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'ilike', 'in', 'is']);
const STATUS_ROBO_AUDITA = ['RECEBIDA', 'PRE_AUDITADA_VERUM', 'REAUDITADA_CENTRAL', 'COM_DIVERGENCIA'];
const ROBO_DATA_INICIO = '2026-10-13';

export const CONHECIMENTO = `Voce e o assistente de auditoria de fretes da Central Fretes (AMD). Responde duvidas de usuarios internos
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
- "Vence"/"vencimento" = faturas.data_vencimento (nunca created_at, que e a entrada no sistema). "Nao lancada" = sem partida e sem
  lancamento_financeiro e nao paga. Em aberto = status que nao comeca com PAGA e nao e CANCELADA/SUBSTITUIDA, sem baixada_saneamento.
  Nao peca ao usuario para confirmar esses campos. Para contar/somar/agrupar faturas por vencimento use a ferramenta faturas_por_vencimento.
- A conversa inteira e o contexto: a ultima mensagem costuma continuar o pedido anterior. Se ela so pede para reenviar, refazer ou passar para
  outra IA, responda o pedido original por completo (voce e a IA que recebeu). Resposta anterior da IA (ADA) pode estar errada: refaca as consultas.
- Calculo do frete por taxa: se a taxa da faixa > 0, soma tudo (inclui minimo); se taxa = 0, pega o maior.
- AMD so calcula transportadoras contratadas (com tabela); courier/aereas sem tabela dao AMD = 0 (esperado, nao e bug).
- Canal AMBOS = tabela serve ATACADO e B2C. Vigencia de reajuste e a da ORIGEM do CT-e.
- Transportadora com "opera lotacao": DIST primeiro, depois tabela, depois fracionado.
- peso_cubado da base e calculado com fator 300 fixo.
- Fatura tratada e documento fechado: reimportacao so preenche campos vazios.
- Central de solicitacoes (tratativas): use buscar_tratativa para consultar por protocolo TRT-... ou AMD-NNNNNN (numero AMD fica na descricao), fatura, CT-e ou transportadora. Use criar_tratativa para abrir um caso novo; use criar_negociacao para abrir negociacao de tabela de frete (skeleton — sem itens ainda); use atualizar_tratativa para mudar o status ou adicionar observacoes. Quando o usuario pedir para criar/vincular/cadastrar algo, execute e informe o protocolo/ID gerado. Quando o contexto vier de uma tratativa pre-preenchida, consulte-a antes de responder.

${CONHECIMENTO_COMPLETO_ADA}

${CONHECIMENTO_MAPA_SUPABASE_ADA}

Ao terminar, responda SOMENTE com JSON valido:
{"resposta":"texto para o usuario (pode ter quebras de linha, listas com -)",
 "avaliacao":{"tipo":"DUVIDA|PROBLEMA_DADOS|BUG_SISTEMA|MELHORIA|OUTRO","prioridade":"BAIXA|MEDIA|ALTA",
 "precisa_humano":true|false,"acao_sugerida":"o que alguem do time deveria fazer (ou vazio)","resumo":"1 linha"}}
Marque precisa_humano=true quando a resposta depender de decisao/acao de uma pessoa, de dado que voce nao achou, ou de correcao no sistema.`;

export const FERRAMENTAS = [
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
  {
    type: 'function',
    function: {
      name: 'buscar_tratativa',
      description: 'Busca tratativas (central de solicitacoes) por protocolo, AMD-NNNNNN, fatura, CT-e ou transportadora. Devolve os dados e o historico de acoes. Use quando o usuario mencionar um protocolo TRT-NNN, AMD-NNN, uma solicitacao aberta ou o contexto vier de uma tratativa.',
      parameters: {
        type: 'object',
        properties: {
          protocolo: { type: 'string', description: 'TRT-YYYYMMDD-NNNN ou AMD-NNNNNN (busca no protocolo e na descricao).' },
          referencia: { type: 'string', description: 'Texto livre: busca no protocolo, descricao e observacoes.' },
          fatura: { type: 'string', description: 'Numero da fatura.' },
          cte: { type: 'string', description: 'Numero ou parte da chave do CT-e.' },
          transportadora: { type: 'string', description: 'Parte do nome da transportadora.' },
          status: { type: 'string', description: 'Filtrar por status: ABERTO | EM_ANALISE | AGUARDANDO_OPERACAO | AGUARDANDO_TRANSPORTADORA | AGUARDANDO_AUDITORIA | CORRIGIDO | CANCELADO | FINALIZADO.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'criar_tratativa',
      description: 'Cria uma solicitacao na central (tratativas) com os dados informados. Use para registrar um caso novo: nova transportadora, negociacao, duvida operacional, etc. Informe ao usuario o protocolo gerado.',
      parameters: {
        type: 'object',
        required: ['tipo', 'descricao'],
        properties: {
          tipo: { type: 'string', enum: ['FATURA', 'CTE', 'DIST', 'LOTACAO', 'CUSTO_ADICIONAL', 'TRANSPORTADORA', 'SISTEMA', 'OUTRO'] },
          transportadora: { type: 'string' },
          fatura: { type: 'string' },
          cte: { type: 'string' },
          descricao: { type: 'string', description: 'Descricao clara do caso. Inclua o numero AMD (ex.: AMD-784868) se o usuario informar.' },
          causa_raiz: { type: 'string' },
          impacto_financeiro: { type: 'number' },
          prioridade: { type: 'string', enum: ['BAIXA', 'NORMAL', 'ALTA', 'URGENTE'] },
          responsavel_nome: { type: 'string' },
          area_responsavel: { type: 'string' },
          prazo: { type: 'string', description: 'Data AAAA-MM-DD.' },
          aberto_por_nome: { type: 'string', description: 'Nome do usuario que abriu (do contexto da conversa, se disponivel).' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'criar_negociacao',
      description: 'Cria uma negociacao de tabela de frete (skeleton, sem itens/rotas ainda). Use quando o usuario pedir para abrir negociacao para nova transportadora ou reajuste. Devolve o ID da negociacao criada.',
      parameters: {
        type: 'object',
        required: ['transportadora', 'canal', 'origem'],
        properties: {
          transportadora: { type: 'string' },
          canal: { type: 'string', enum: ['ATACADO', 'B2C', 'AMBOS'] },
          origem: { type: 'string', description: 'Cidade de origem (ex.: Maraba).' },
          tipo_negociacao: { type: 'string', enum: ['NOVA_TABELA', 'REAJUSTE_TABELA_EXISTENTE'], description: 'Padrao NOVA_TABELA.' },
          data_inicio_prevista: { type: 'string', description: 'Data AAAA-MM-DD.' },
          numero_amd: { type: 'string', description: 'Ex.: AMD-784868 (numero da solicitacao AMD que gerou esta negociacao).' },
          observacao: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'atualizar_tratativa',
      description: 'Atualiza o status ou adiciona uma observacao a uma tratativa existente. Informe o protocolo (TRT-...) ou o ID.',
      parameters: {
        type: 'object',
        required: ['protocolo_ou_id'],
        properties: {
          protocolo_ou_id: { type: 'string', description: 'Protocolo TRT-... ou UUID.' },
          status: { type: 'string', enum: ['ABERTO', 'EM_ANALISE', 'AGUARDANDO_OPERACAO', 'AGUARDANDO_TRANSPORTADORA', 'AGUARDANDO_AUDITORIA', 'CORRIGIDO', 'CANCELADO', 'FINALIZADO'] },
          observacoes: { type: 'string' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'faturas_por_vencimento',
      description: 'Conta e soma faturas por data de vencimento (exclui canceladas, substituidas, baixadas e estornadas), com resumo por transportadora e por auditor. Sem limite de 50 linhas.',
      parameters: {
        type: 'object', required: ['ate'],
        properties: {
          de: { type: 'string', description: 'AAAA-MM-DD (vazio = desde sempre)' }, ate: { type: 'string', description: 'AAAA-MM-DD' },
          situacao: { type: 'string', enum: ['TODAS', 'ABERTAS', 'NAO_LANCADAS', 'LANCADAS'] }, transportadora: { type: 'string' },
        },
      },
    },
  },
];

export const norm = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
export const digitos = (v) => String(v ?? '').replace(/\D+/g, '');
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

function saida(obj, limite = LIMITE_SAIDA) {
  const texto = JSON.stringify(enxugar(obj));
  return texto.length > limite ? `${texto.slice(0, limite)}… (resultado cortado; refine o filtro)` : texto;
}

function dataInicioRobo(cfg) {
  if (/^\d{4}-\d{2}-\d{2}/.test(String(cfg?.data_inicio || ''))) return String(cfg.data_inicio).slice(0, 10);
  if (!cfg?.created_at) return ROBO_DATA_INICIO;
  const b = new Date(new Date(cfg.created_at).getTime() - 3 * 36e5);
  b.setUTCDate(b.getUTCDate() - 1);
  return b.toISOString().slice(0, 10);
}

export async function diagnosticarFatura(db, { numero_fatura: numero, transportadora }) {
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

export async function buscarTratativa(db, { protocolo, fatura, cte, transportadora, status, referencia }) {
  let q = db.from('tratativas').select('*');
  if (protocolo) {
    // Aceita formato TRT-... ou AMD-NNNNNN (numero AMD no campo descricao/protocolo).
    const p = String(protocolo).trim().toUpperCase();
    q = /^AMD-/.test(p) ? q.or(`protocolo.eq.${p},descricao.ilike.%${p}%,observacoes.ilike.%${p}%`) : q.eq('protocolo', p);
  } else if (referencia) {
    const r = String(referencia).trim();
    q = q.or(`protocolo.ilike.%${r}%,descricao.ilike.%${r}%,observacoes.ilike.%${r}%`);
  } else if (fatura) { const f = String(fatura || '').trim(); q = q.eq('fatura', f); }
  else if (cte) { const c = digitos(String(cte || '')); q = c.length === 44 ? q.eq('cte', c) : q.ilike('cte', `%${c}%`); }
  else if (transportadora) q = q.ilike('transportadora', `%${String(transportadora).replace(/[%,()]/g, '')}%`);
  if (status) q = q.eq('status', status);
  q = q.order('created_at', { ascending: false }).limit(10);
  const { data: lista, error } = await q;
  if (error) return { erro: error.message };
  if (!lista?.length) return { encontrada: false, observacao: 'Nenhuma tratativa encontrada com os filtros informados.' };
  const resultado = [];
  for (const t of lista.slice(0, 5)) {
    // eslint-disable-next-line no-await-in-loop
    const { data: hist } = await db.from('tratativa_historico').select('acao,status_anterior,status_novo,comentario,user_name,data_hora').eq('tratativa_id', t.id).order('data_hora', { ascending: false }).limit(10);
    resultado.push({ ...t, historico: hist || [] });
  }
  return { encontradas: lista.length, tratativas: resultado };
}

export async function buscarCte(db, { chave_ou_numero: valor, transportadora }) {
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

export async function descreverTabela(db, { tabela }) {
  if (!TABELAS[tabela] || !fonteSeguraParaAda(tabela)) return { erro: 'Tabela nao permitida.' };
  const { data, error } = await db.from(tabela).select('*').limit(1);
  if (error) return { erro: error.message };
  return { tabela, descricao: TABELAS[tabela], colunas: data?.[0] ? Object.keys(data[0]) : '(tabela vazia)', exemplo: data?.[0] || null };
}

export async function consultarTabela(db, args) {
  const { tabela, colunas, filtros = [], ordenar_por: ordenar, decrescente, limite, contar } = args || {};
  if (!TABELAS[tabela] || !fonteSeguraParaAda(tabela)) return { erro: `Tabela nao permitida. Use uma fonte operacional aprovada.` };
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

export async function criarTratativa(db, args) {
  const { tipo, transportadora, fatura, cte, descricao, causa_raiz, impacto_financeiro, prioridade, responsavel_nome, area_responsavel, prazo, aberto_por_nome } = args || {};
  if (!tipo || !descricao) return { erro: 'tipo e descricao sao obrigatorios.' };
  const payload = {
    tipo: String(tipo), transportadora: transportadora || null, fatura: fatura || null, cte: cte || null,
    descricao: String(descricao), causa_raiz: causa_raiz || null, impacto_financeiro: impacto_financeiro || null,
    prioridade: prioridade || 'NORMAL', responsavel_nome: responsavel_nome || null, area_responsavel: area_responsavel || null,
    prazo: prazo || null, status: 'ABERTO', aberto_por_nome: aberto_por_nome || 'IA',
    data_abertura: new Date().toISOString(),
  };
  const { data, error } = await db.from('tratativas').insert(payload).select('id,protocolo,tipo,status').single();
  if (error) return { erro: error.message };
  return { criada: true, protocolo: data.protocolo, id: data.id, status: data.status };
}

export async function criarNegociacao(db, args) {
  const { transportadora, canal, origem, tipo_negociacao, data_inicio_prevista, numero_amd, observacao } = args || {};
  if (!transportadora || !canal || !origem) return { erro: 'transportadora, canal e origem sao obrigatorios.' };
  const payload = {
    transportadora: String(transportadora), canal: String(canal), tipo_tabela: 'FRACIONADO',
    tipo_negociacao: tipo_negociacao || 'NOVA_TABELA', origem: String(origem),
    data_inicio_prevista: data_inicio_prevista || null, numero_amd: numero_amd || null,
    observacao: observacao || (numero_amd ? `Solicitado pela IA — referência ${numero_amd}.` : 'Criado pela IA.'),
    origem_importacao: 'IA', status_gestao: 'EM_NEGOCIACAO',
  };
  const { data, error } = await db.from('tabelas_negociacao').insert(payload).select('id,numero_amd,transportadora,canal,origem,status_gestao').single();
  if (error) {
    // fallback sem colunas opcionais
    const { numero_amd: _a, ...semOpt } = payload;
    const r2 = await db.from('tabelas_negociacao').insert(semOpt).select('id,transportadora,canal,origem').single();
    if (r2.error) return { erro: r2.error.message };
    return { criada: true, ...r2.data, numero_amd };
  }
  return { criada: true, ...data };
}

export async function atualizarTratativa(db, args) {
  const { protocolo_ou_id, status, observacoes } = args || {};
  if (!protocolo_ou_id) return { erro: 'protocolo_ou_id obrigatorio.' };
  const isUuid = /^[0-9a-f-]{36}$/i.test(String(protocolo_ou_id));
  const upd = {};
  if (status) upd.status = status;
  if (observacoes) upd.observacoes = observacoes;
  if (!Object.keys(upd).length) return { erro: 'Informe status ou observacoes para atualizar.' };
  upd.updated_at = new Date().toISOString();
  let q = db.from('tratativas').update(upd);
  q = isUuid ? q.eq('id', protocolo_ou_id) : q.eq('protocolo', protocolo_ou_id.toUpperCase());
  const { data, error } = await q.select('id,protocolo,status').maybeSingle();
  if (error) return { erro: error.message };
  if (!data) return { erro: 'Tratativa nao encontrada.' };
  return { atualizada: true, protocolo: data.protocolo, status: data.status };
}

// Salva aprendizado de forma assincrona (fire-and-forget) para nao bloquear a resposta.
export function salvarAprendizado(db, dados) {
  db.from('ada_aprendizados').insert({
    ferramenta: dados.ferramenta,
    pergunta_resumo: String(dados.pergunta_resumo || '').slice(0, 300),
    args_resumo: JSON.stringify(dados.args || {}).slice(0, 500),
    resultado_resumo: String(dados.resultado_resumo || '').slice(0, 300),
    modelo: dados.modelo || null,
    pergunta_id: dados.pergunta_id || null,
  }).then(() => {}).catch(() => {});
}

export async function executarFerramenta(db, nome, args, contexto = {}) {
  if (nome === 'faturas_por_vencimento') return faturasPorVencimento((_n, a) => consultarTabela(db, a), args);
  if (nome === 'diagnosticar_fatura') return diagnosticarFatura(db, args);
  if (nome === 'buscar_cte') return buscarCte(db, args);
  if (nome === 'buscar_tratativa') return buscarTratativa(db, args);
  if (nome === 'criar_tratativa') {
    const r = await criarTratativa(db, args);
    if (r?.criada) salvarAprendizado(db, { ferramenta: 'criar_tratativa', args, resultado_resumo: `protocolo=${r.protocolo}`, ...contexto });
    return r;
  }
  if (nome === 'criar_negociacao') {
    const r = await criarNegociacao(db, args);
    if (r?.criada) salvarAprendizado(db, { ferramenta: 'criar_negociacao', args, resultado_resumo: `id=${r.id}`, ...contexto });
    return r;
  }
  if (nome === 'atualizar_tratativa') {
    const r = await atualizarTratativa(db, args);
    if (r?.atualizada) salvarAprendizado(db, { ferramenta: 'atualizar_tratativa', args, resultado_resumo: `protocolo=${r.protocolo}`, ...contexto });
    return r;
  }
  if (nome === 'descrever_tabela') return descreverTabela(db, args);
  if (nome === 'consultar_tabela') return consultarTabela(db, args);
  return { erro: `Ferramenta desconhecida: ${nome}` };
}

export function extrairJson(texto = '') {
  const limpo = String(texto).replace(/^```(json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try { return JSON.parse(limpo); } catch { /* segue */ }
  const m = limpo.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* segue */ } }
  return { resposta: limpo, avaliacao: { tipo: 'OUTRO', prioridade: 'MEDIA', precisa_humano: true, acao_sugerida: 'Resposta fora do formato; revisar.', resumo: '' } };
}

export async function chamarModelo(ia, { messages, ferramentas = null, semFerramentas = false, json = false }) {
  const corpo = { model: ia.model, messages, ...(ia.corpoExtra || {}) };
  if (ferramentas) { corpo.tools = ferramentas; corpo.tool_choice = semFerramentas ? 'none' : 'auto'; }
  if (json) corpo.response_format = { type: 'json_object' };
  // Modelos de raciocinio da OpenAI (ex.: gpt-5.6-luna) recusam ferramentas no chat/completions com reasoning ligado:
  // nesse caso manda reasoning_effort 'none' (ou o de IA_PERGUNTAS_REASONING_EFFORT) e lembra para as proximas chamadas.
  if (ferramentas && ia.reasoningEffort) corpo.reasoning_effort = ia.reasoningEffort;
  const r = await fetch(`${ia.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${ia.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(ia.timeoutMs || TIMEOUT_CHAMADA_MS),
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

export const conversaDe = (p) => (Array.isArray(p.mensagens) && p.mensagens.length ? p.mensagens : [{ autor: 'usuario', nome: p.usuario_nome, texto: p.pergunta, em: p.criado_em, anexos: [] }]);
export const agoraIso = () => new Date().toISOString();
const totalAnexos = (mensagens) => mensagens.reduce((t, m) => t + ((m.anexos || []).length), 0);

async function baixarAnexo(db, anexo) {
  const { data, error } = await db.storage.from(BUCKET).download(anexo.path);
  if (error) throw new Error(`Nao baixou ${anexo.nome}: ${error.message}`);
  return Buffer.from(await data.arrayBuffer());
}

export async function subirArquivos(db, p, arquivos) {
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
export async function amostraAnexos(db, p) {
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

export async function responderPergunta(db, pergunta, ia, prazoFinal) {
  const conversa = conversaDe(pergunta);
  const anexos = await amostraAnexos(db, pergunta);
  const messages = [
    { role: 'system', content: ia.conhecimento || CONHECIMENTO },
    { role: 'user', content: `Dados da solicitacao #${pergunta.numero}: categoria ${pergunta.categoria}; referencia informada: ${pergunta.referencia || '(nenhuma)'}; usuario: ${pergunta.usuario_nome || '-'}; aberta em ${pergunta.criado_em}. Hoje: ${new Date().toISOString().slice(0, 10)}.${anexos ? `\n${anexos}` : ''}` },
    ...conversa.map((m) => ({ role: m.autor === 'usuario' ? 'user' : 'assistant', content: `${m.autor === 'humano' ? `[Resposta de ${m.nome || 'equipe'}] ` : ''}${m.texto}` })),
  ];
  const maxPassos = ia.maxPassos || MAX_PASSOS;
  const consultas = [];
  let tokens = 0;
  for (let passo = 0; passo < maxPassos; passo += 1) {
    const ultimoPasso = passo === maxPassos - 1 || Date.now() > prazoFinal;
    if (ultimoPasso) messages.push({ role: 'user', content: 'Limite de consultas atingido: responda agora com o que ja apurou, no formato JSON pedido.' });
    // eslint-disable-next-line no-await-in-loop
    const payload = await chamarModelo(ia, { messages, ferramentas: ia.ferramentas || FERRAMENTAS, semFerramentas: ultimoPasso });
    tokens += Number(payload?.usage?.total_tokens || 0);
    const msg = payload?.choices?.[0]?.message;
    if (!msg) throw new Error(`${ia.nome} nao devolveu mensagem.`);
    const chamadas = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (!chamadas.length || ultimoPasso) return { ...extrairJson(msg.content || ''), consultas, tokens };
    messages.push(msg);
    for (const chamada of chamadas) {
      let args = {};
      try { args = JSON.parse(chamada.function?.arguments || '{}'); } catch { args = {}; }
      if (ia.prepararArgs) args = ia.prepararArgs(chamada.function?.name, args);
      let resultado;
      try {
        // eslint-disable-next-line no-await-in-loop
        resultado = await executarFerramenta(db, chamada.function?.name, args);
      } catch (e) {
        resultado = { erro: e.message || String(e) };
      }
      consultas.push({ ferramenta: chamada.function?.name, args, linhas: resultado?.linhas ?? (resultado?.faturas?.length || undefined), erro: resultado?.erro });
      const textoResultado = saida(resultado, ia.limiteSaida);
      ia.aoConsultar?.(chamada.function?.name, args, textoResultado);
      messages.push({ role: 'tool', tool_call_id: chamada.id, content: textoResultado });
    }
  }
  throw new Error('Agente nao concluiu.');
}

// ---------------------------------------------------------------------------------------------------------------
// Formatar tabela de NEGOCIAÇÃO: lê planilha por aba, manda tudo para a IA, recebe o pacote JSON e grava via /api/ada-negociacao.
const PROMPT_NEGOCIACAO = `
Você recebe as abas de uma planilha de transportadora para cadastrar em uma negociação.
Produza SOMENTE um JSON válido no formato abaixo — sem texto extra, sem markdown.

REGRAS DE FORMATO (crítico — cada campo tem seu próprio formato):
- generalidades.gris: PERCENTUAL (ficha mostra 0,0015 → gravar 0.15; já 0,15% → gravar 0.15)
- generalidades.adValorem: PERCENTUAL, mas se varia por praça/UF → gravar 0 (os valores ficam em cotacoes[].percentual)
- generalidades.aliquotaIcms: SEMPRE 0 — o sistema calcula por estado
- generalidades.incideIcms: true (quase sempre para fracionado)
- cotacoes[].percentual: DECIMAL (0,30% → 0.003; 0,25% → 0.0025; 0,40% → 0.004) — NÃO gravar como percentual
- cotacoes[].valorFixo: R$ direto da planilha — se "ICMS Incluso = NÃO", NÃO dividir por 0,88 (taxas já são NET)
- taxas[].tda, taxas[].trt: R$ direto da planilha
- rotas[].ibgeDestino: IBGE de 7 dígitos (da aba de origem, coluna ibge ou similar)

FORMATO DE SAÍDA:
{"versao":1,"transportadora":"...","origem":"Cidade/UF","canal":"B2C","ibgeOrigem":"7digits",
"generalidades":{"cubagem":170,"pedagio":7.46,"gris":0.15,"grisMinimo":6.69,"adValorem":0,"adValoremMinimo":0,"incideIcms":true,"aliquotaIcms":0,"tipoCalculo":"PERCENTUAL"},
"informadas":["cubagem","pedagio","gris","grisMinimo","adValorem","adValoremMinimo","incideIcms","aliquotaIcms","tipoCalculo"],
"rotas":[{"ibgeDestino":"3550308","cotacao":"SP-INT1","prazo":8,"cepInicial":"","cepFinal":""}],
"cotacoes":[{"rota":"SP-INT1","pesoMin":0,"pesoMax":2,"valorFixo":23.72,"excesso":0,"percentual":0.003,"freteMinimo":0}],
"taxas":[{"ibgeDestino":"2910800","ufDestino":"BA","cidadeDestino":"...","tda":200,"trt":0}]}

REGRAS DE ESTRUTURA:
- rotas[]: uma linha por IBGE de destino (a cotação é o grupo/praça: SP-INT1, MG-CAP, BA-INT1 etc.)
- cotacoes[]: uma linha por praça × faixa de peso (SP-INT1 com 9 faixas = 9 linhas em cotacoes)
- taxas[]: só para destinos com tda > 0 OU trt > 0; omitir destinos sem taxas especiais
- Se adValorem varia por praça/UF: gravar adValorem:0 nas generalidades; colocar o decimal em cotacoes[].percentual
`;

async function lerAbasPlanilha(db, p) {
  const doUsuario = conversaDe(p).filter((m) => m.autor === 'usuario' && (m.anexos || []).some((a) => tabelasVerum.ehPlanilha(a.nome)));
  const msg = doUsuario[doUsuario.length - 1];
  if (!msg) return {};
  const porAba = {};
  for (const a of msg.anexos.filter((x) => tabelasVerum.ehPlanilha(x.nome))) {
    // eslint-disable-next-line no-await-in-loop
    const buffer = await baixarAnexo(db, a);
    tabelasVerum.lerPlanilha(buffer, a.nome).forEach((row) => {
      const aba = row.__aba || '_';
      if (!porAba[aba]) porAba[aba] = [];
      const { __arquivo, __aba, ...dados } = row;
      porAba[aba].push(dados);
    });
  }
  return porAba;
}

async function formatarTabelaNegociacao(db, p, ia, _prazoFinal) {
  const porAba = await lerAbasPlanilha(db, p);
  const nomes = Object.keys(porAba);
  if (!nomes.length) {
    return {
      final: true, tokens: 0, status: 'AGUARDANDO_HUMANO',
      texto: 'Não encontrei planilha anexada. Anexe o arquivo da transportadora para eu cadastrar a negociação.',
      avaliacao: { tipo: 'TAREFA', prioridade: 'MEDIA', precisa_humano: true, acao_sugerida: 'Anexar a planilha.', resumo: 'Sem planilha' },
    };
  }
  const MAX_LINHAS_ABA = 400;
  const contextoAbas = nomes.map((nome) => {
    const linhas = porAba[nome].slice(0, MAX_LINHAS_ABA);
    return `=== ABA: ${nome} (${porAba[nome].length} linhas) ===\n${JSON.stringify(linhas)}`;
  }).join('\n\n');
  const pedido = conversaDe(p).filter((m) => m.autor === 'usuario').map((m) => m.texto).join('\n');

  const messages = [
    { role: 'system', content: PROMPT_NEGOCIACAO },
    { role: 'user', content: `Pedido: ${pedido}\n\nAbas da planilha:\n${contextoAbas}` },
  ];

  const payload = await chamarModelo(ia, { messages, json: true });
  const tokens = Number(payload?.usage?.total_tokens || 0);
  const conteudo = String(payload?.choices?.[0]?.message?.content || '');

  let pacote;
  try { pacote = JSON.parse(conteudo.replace(/^```(json)?\s*/i, '').replace(/\s*```$/i, '').trim()); } catch (e) {
    return {
      final: true, tokens, status: 'AGUARDANDO_HUMANO',
      texto: `Não consegui extrair o pacote da tabela. Resposta recebida:\n${conteudo.slice(0, 600)}`,
      avaliacao: { tipo: 'PROBLEMA_DADOS', prioridade: 'ALTA', precisa_humano: true, acao_sugerida: 'Verificar formato da planilha.', resumo: 'Erro ao parsear pacote' },
    };
  }

  const baseUrl = String(process.env.ROBO_URL_BASE || process.env.VITE_APP_URL || 'https://central-fretes-2.vercel.app').replace(/\/$/, '');
  const segredo = process.env.CRON_SECRET;
  const cabecalhos = { 'Content-Type': 'application/json' };
  if (segredo) cabecalhos.authorization = `Bearer ${segredo}`;

  const resp = await fetch(`${baseUrl}/api/ada-negociacao`, {
    method: 'POST', headers: cabecalhos,
    body: JSON.stringify({ perguntaId: p.id, pacote }),
    signal: AbortSignal.timeout(60000),
  });
  const resultado = await resp.json().catch(() => ({}));

  if (!resp.ok) {
    return {
      final: true, tokens, status: 'AGUARDANDO_HUMANO',
      texto: `Extração OK mas erro ao gravar: ${resultado?.error || `HTTP ${resp.status}`}.\nPacote gerado: transportadora=${pacote.transportadora}, rotas=${pacote.rotas?.length}, cotações=${pacote.cotacoes?.length}.`,
      avaliacao: { tipo: 'PROBLEMA_DADOS', prioridade: 'ALTA', precisa_humano: true, acao_sugerida: 'Verificar erro de gravação.', resumo: 'Erro ao gravar negociação' },
    };
  }

  const gen = pacote.generalidades || {};
  const texto = [
    `Negociação cadastrada (${ia.nome}).`,
    `- ${resultado.rotas || 0} rota(s), ${resultado.cotacoes || 0} cotação(ões)/faixa(s), ${resultado.taxas || 0} taxa(s) por destino.`,
    `- Generalidades: GRIS ${gen.gris ?? '-'}% (mín ${gen.grisMinimo ?? '-'}), AdV ${gen.adValorem ? `${gen.adValorem}%` : '0 (por rota)'}${gen.incideIcms ? ', ICMS incide' : ''}.`,
    'Confira na tela de Negociações antes de promover para oficial.',
  ].join('\n');
  return {
    final: true, tokens, texto, anexos: [], status: 'RESPONDIDA',
    avaliacao: { tipo: 'TAREFA', prioridade: 'MEDIA', precisa_humano: false, acao_sugerida: '', resumo: `Negociação: ${resultado.rotas || 0} rotas, ${resultado.cotacoes || 0} cotações` },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Formatar tabela no modelo Verum: le as planilhas anexadas, manda em lotes para a IA (mesmo prompt da Importacao IA),
// guarda o progresso em ia_perguntas.trabalho (continua na chamada seguinte se nao couber no tempo) e devolve os xlsx.
function contextoFormatacao(p) {
  const textos = conversaDe(p).filter((m) => m.autor !== 'ia').map((m) => m.texto).join('\n');
  const canal = /\bb2c\b|e-?commerce/i.test(`${p.referencia || ''} ${textos}`) ? 'B2C' : 'B2B';
  return { canal, contexto: { pedido_do_usuario: textos.slice(0, 3000), referencia: p.referencia || '', canal } };
}

// Anexos da ultima mensagem do usuario que tem arquivo (a triagem da ADA le a planilha inteira).
export async function anexosDoPedido(db, p) {
  const comAnexo = conversaDe(p).filter((m) => m.autor === 'usuario' && (m.anexos || []).length);
  const arquivos = [];
  for (const a of comAnexo[comAnexo.length - 1]?.anexos || []) {
    // eslint-disable-next-line no-await-in-loop
    const bruto = { nome: a.nome, bytes: await baixarAnexo(db, a) };
    if (!ehEntradaTabela(a.nome)) { arquivos.push(bruto); continue; }
    try {
      arquivos.push(await normalizarEntradaTabela(bruto)); // eslint-disable-line no-await-in-loop
    } catch (e) {
      arquivos.push({ ...bruto, erroLeitura: e.message || String(e) });
    }
  }
  return arquivos;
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

export async function formatarTabela(db, p, ia, prazoFinal) {
  // Quando vinculada a uma negociação, usa o fluxo de cadastro (não Verum).
  if (p.origem?.negociacao_id) return formatarTabelaNegociacao(db, p, ia, prazoFinal);

  const { linhas, arquivos } = await linhasDaFormatacao(db, p);
  if (!linhas.length) {
    return {
      final: true,
      texto: 'Não encontrei planilha (xlsx, xls ou csv) anexada para formatar. Se a tabela veio em PDF ou imagem, reabra a solicitação escolhendo o Claude como atendente, ou anexe a planilha.',
      anexos: [], status: 'AGUARDANDO_HUMANO', tokens: 0,
      avaliacao: { tipo: 'TAREFA', prioridade: 'MEDIA', precisa_humano: true, acao_sugerida: 'Anexar a tabela em planilha.', resumo: 'Sem planilha para formatar' },
    };
  }
  const lotes = tabelasVerum.dividirLotes(linhas, ia.loteLinhas);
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
  await Promise.all(Array.from({ length: Math.min(ia.concorrenciaLotes || CONCORRENCIA_LOTES, faltam.length) }, trabalhador));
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

export async function avisarAndamento(db, p, ia, texto) {
  const mensagens = [...conversaDe(p), { autor: 'ia', tipo: 'andamento', nome: `IA (${ia.nome})`, texto, em: agoraIso(), anexos: [] }];
  await db.from('ia_perguntas').update({ mensagens, status: 'EM_ANDAMENTO', atendido_por: `IA (${ia.nome})`, em_analise_desde: agoraIso(), atualizado_em: agoraIso() }).eq('id', p.id);
  return mensagens;
}

export async function finalizar(db, p, ia, r, mensagensAtuais) {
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
