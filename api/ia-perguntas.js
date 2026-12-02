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

export default async function handler(req, res) {
  const urlReq = String(req.url || '');
  const manual = /[?&]agora=1\b/.test(urlReq);
  const continuar = (urlReq.match(/[?&]continuar=([0-9a-f-]{36})/) || [])[1] || '';
  const profundidade = Number(req.headers['x-ia-encadeamento'] || 0);
  const segredo = process.env.CRON_SECRET;
  if (!manual && segredo && req.headers.authorization !== `Bearer ${segredo}`) return res.status(401).json({ erro: 'Nao autorizado.' });
  const inicio = Date.now();
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !chave) return res.status(500).json({ erro: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY nao configuradas.' });
  const db = createClient(url, chave, { auth: { persistSession: false } });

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
  return res.status(200).json({ ok: true, pendentes: fila?.length || 0, respondidas, erros, tokens: tokensTotal, encadeou, detalhe });
}

// Para teste local (scripts de teste com banco/IA simulados).
export const _interno = { formatarTabela, responderPergunta, configProvedor };
