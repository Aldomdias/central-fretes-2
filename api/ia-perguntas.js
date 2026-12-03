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
import { agoraIso, avisarAndamento, conversaDe, finalizar, formatarTabela, responderPergunta } from './_iaAgente.mjs';
import { avisarChamadosClaude } from './_avisoClaude.mjs';
import { janelaPendente } from '../src/utils/conferenciaFaturasEmail.js';

export const config = { maxDuration: 300 };

const ORCAMENTO_MS = 230000; // nao comeca pergunta nova depois disso
const MAX_PERGUNTAS = 20; // por rodada
const MAX_TENTATIVAS = 3;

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
const MAX_ENCADEAMENTO = 40;

function configProvedor(atendente) {
  const p = PROVEDORES[atendente];
  if (!p) return null;
  return { atendente, nome: p.nome, apiKey: p.chave(), baseUrl: p.baseUrl(), model: p.modelo(), variavel: p.variavel };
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
      const j = await janelaPendente(db, hoje, t.config?.defasagem_dias || 2);
      const br = (d) => d.split('-').reverse().join('/');
      referencia = `${t.titulo} · ${br(j.inicio)} a ${br(j.fim)}`;
      extra = `\n\nJANELA: e-mails recebidos de ${br(j.inicio)} a ${br(j.fim)} (horário de Brasília).\nCAIXAS: ${(t.config?.caixas || []).join(', ')}\nAo gravar use: --inicio ${j.inicio} --fim ${j.fim}\n\nCOMO ENTREGAR SEM O SCRIPT: anexe nesta pergunta a lista em CSV, XLSX ou JSON e use "Responder como equipe e encerrar". O sistema compara com a AMD e grava no painel. Colunas: recebido_em; caixa (FATURAS ou EDI); tipo; remetente; assunto; transportadora; cnpj (14 dígitos); numero_fatura; valor (1234,56); vencimento (dd/mm/aaaa). Pode anexar mais de um arquivo na mesma resposta. Entregue TODAS as faturas da janela: lista parcial faz o dia contar como conferido. Se não conseguir ler tudo, não anexe a lista parcial; responda dizendo o que faltou. Sem lista, o pedido continua aberto.`;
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
      // Aprendizado: salva perguntas respondidas com sucesso para a ADA local aprender o padrao
      if (!formatar && r.texto && !r.avaliacao?.precisa_humano) {
        const consultasStr = JSON.stringify((r.consultas || []).slice(0, 6).map((c) => ({ f: c.ferramenta, t: (c.args?.tabela || c.args?.chave_ou_numero || ''), l: c.linhas }))).slice(0, 400);
        db.from('ada_aprendizados').insert({
          ferramenta: 'leitura',
          pergunta_resumo: String(p.pergunta || '').slice(0, 300),
          args_resumo: consultasStr,
          resultado_resumo: String(r.texto || '').replace(/\s+/g, ' ').slice(0, 300),
          modelo: ia.atendente?.toLowerCase(),
          pergunta_id: p.id,
        }).then(() => {}).catch(() => {});
      }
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
