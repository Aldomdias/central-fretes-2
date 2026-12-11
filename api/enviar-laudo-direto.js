/**
 * Envio direto do laudo de auditoria ao transportador pelo auditor (botão na tela).
 *
 * POST /api/enviar-laudo-direto
 * body: {
 *   transportadora: string,           // nome (para buscar o e-mail cadastrado)
 *   assunto: string,
 *   corpo_html: string,
 *   anexo_nome: string,
 *   anexo_gzip_base64: string,        // laudo HTML compactado
 *   anexos_extras?: [{ nome, gzip_base64 }],
 *   auditor_email: string,            // copiado automaticamente
 *   auditor_nome?: string,
 * }
 *
 * Destinatários: vêm exclusivamente do campo email_contato da tabela transportadoras.
 * Se não houver e-mail cadastrado, retorna 400.
 * O auditor vai sempre em cópia (campo auditor_email do body).
 * Provedor: Resend (RESEND_API_KEY) ou Central Supabase (ALERTA_EMAIL_TOKEN).
 */
import { createClient } from '@supabase/supabase-js';
import { gunzipSync } from 'node:zlib';

export const config = { maxDuration: 60 };

const norm = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
const emailsDe = (texto) => [...new Set(String(texto || '').split(/[;,\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))];

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
}

function corpoDe(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  return {};
}

export default async function handler(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, erro: 'Metodo nao permitido.' });
  try {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !chave) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY nao configuradas.');
    const db = createClient(url, chave, { auth: { persistSession: false } });

    const body = corpoDe(req);
    const nomeTransp = String(body.transportadora || '').trim();
    const assunto = String(body.assunto || '').trim().slice(0, 300);
    const corpoHtml = String(body.corpo_html || '');
    const auditorEmail = emailsDe(String(body.auditor_email || '')).shift() || '';

    if (!nomeTransp) return res.status(400).json({ ok: false, erro: 'Informe a transportadora.' });
    if (!assunto || !corpoHtml) return res.status(400).json({ ok: false, erro: 'Assunto e corpo do e-mail sao obrigatorios.' });

    // Busca o e-mail de contato cadastrado na tabela transportadoras
    const { data: transp, error: eTransp } = await db.from('transportadoras')
      .select('id, nome, email_contato')
      .limit(2000);
    if (eTransp) throw new Error(`Leitura de transportadoras: ${eTransp.message}`);
    const registro = (transp || []).find((t) => norm(t.nome) === norm(nomeTransp));
    if (!registro) return res.status(404).json({ ok: false, erro: `Transportadora "${nomeTransp}" nao encontrada no cadastro.` });

    const para = emailsDe(registro.email_contato || '');
    if (!para.length) {
      return res.status(400).json({ ok: false, semEmail: true, erro: `Sem e-mail cadastrado para ${registro.nome}. Cadastre em Ferramentas > Transportadoras.` });
    }

    // Cópia: auditor + grupo padrão da auditoria
    const copiaPadrao = emailsDe(process.env.LAUDO_EMAIL_COPIA_PADRAO || 'fatura@corpcantuinc.onmicrosoft.com; aldo.dias@cantu.inc');
    const copia = [...new Set([...(auditorEmail ? [auditorEmail] : []), ...copiaPadrao])].filter((e) => !para.includes(e));

    // Anexo principal (laudo HTML compactado)
    let anexo = null;
    if (body.anexo_gzip_base64) {
      const html = gunzipSync(Buffer.from(String(body.anexo_gzip_base64), 'base64'));
      anexo = { filename: String(body.anexo_nome || 'laudo.html').replace(/[^\w.\- ]+/g, '_'), content: html.toString('base64') };
    }

    // Anexos extras (ex.: Excel)
    const extras = (Array.isArray(body.anexos_extras) ? body.anexos_extras : []).slice(0, 3).flatMap((x) => {
      if (!x?.gzip_base64) return [];
      try {
        const conteudo = gunzipSync(Buffer.from(String(x.gzip_base64), 'base64'));
        return [{ filename: String(x.nome || 'anexo').replace(/[^\w.\- ]+/g, '_'), content: conteudo.toString('base64') }];
      } catch { return []; }
    });
    const anexos = [...(anexo ? [anexo] : []), ...extras];
    const dados = { subject: assunto, html: corpoHtml, ...(anexos.length ? { attachments: anexos } : {}) };

    let resposta;
    if (process.env.RESEND_API_KEY) {
      resposta = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: process.env.ALERTA_EMAIL_FROM || 'Central de Fretes <onboarding@resend.dev>',
          to: para, ...(copia.length ? { cc: copia, reply_to: copia[0] } : {}), ...dados,
        }),
      });
    } else if (process.env.ALERTA_EMAIL_TOKEN) {
      const centralUrl = process.env.CENTRAL_SOLICITACOES_SUPABASE_URL || process.env.VITE_CENTRAL_SOLICITACOES_SUPABASE_URL || 'https://zejguyckbnmyxkuagsyj.supabase.co';
      const centralKey = process.env.CENTRAL_SOLICITACOES_SUPABASE_KEY || process.env.VITE_CENTRAL_SOLICITACOES_SUPABASE_KEY || 'sb_publishable_J0i_Olz3JBp_86-Xcd4MPQ_uH5vnHUS';
      resposta = await fetch(`${centralUrl}/functions/v1/alerta-cte-email`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${centralKey}`, apikey: centralKey, 'x-alerta-token': process.env.ALERTA_EMAIL_TOKEN, 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: [...para, ...copia], ...dados }),
      });
    } else {
      return res.status(500).json({ ok: false, erro: 'Nenhum provedor de e-mail configurado (RESEND_API_KEY ou ALERTA_EMAIL_TOKEN).' });
    }

    if (!resposta.ok) {
      const detalhe = await resposta.text().catch(() => '');
      return res.status(502).json({ ok: false, erro: `Provedor de e-mail recusou o envio (${resposta.status}). ${detalhe.slice(0, 300)}` });
    }

    return res.status(200).json({ ok: true, para, copia });
  } catch (e) {
    return res.status(500).json({ ok: false, erro: e.message || String(e) });
  }
}
