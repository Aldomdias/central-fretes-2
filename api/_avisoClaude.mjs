// Aviso por e-mail dos chamados do Claude em Perguntas para a IA (ele atende por script, fora do sistema).
// Avisa uma vez por chamado novo, replica ou reabertura. Destinatario fixo no servidor: IA_PERGUNTAS_AVISO_EMAIL.
const escapar = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ROTULOS = { FORMATAR_TABELA: 'Formatar tabela', ANALISE: 'Análise / estudo', FATURA: 'Fatura', AUDITORIA: 'Auditoria / Robô', CTE: 'CT-e', TABELA: 'Tabela de frete', AMD: 'Cálculo AMD', TAREFA_FIXA: 'Tarefa fixa' };

export const destinatariosAviso = () => String(process.env.IA_PERGUNTAS_AVISO_EMAIL || 'aldo.dias@cantu.inc')
  .split(/[;,\s]+/).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));

async function enviarEmail({ para, assunto, html }) {
  let r;
  if (process.env.RESEND_API_KEY) {
    r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: process.env.ALERTA_EMAIL_FROM || 'Central de Fretes <onboarding@resend.dev>', to: para, subject: assunto, html }),
      signal: AbortSignal.timeout(20000),
    });
  } else if (process.env.ALERTA_EMAIL_TOKEN) {
    // Mesmos padroes de api/robo-faturas-ausentes.js (chave publica do projeto da Central de Solicitacoes).
    const url = process.env.CENTRAL_SOLICITACOES_SUPABASE_URL || process.env.VITE_CENTRAL_SOLICITACOES_SUPABASE_URL || 'https://zejguyckbnmyxkuagsyj.supabase.co';
    const chave = process.env.CENTRAL_SOLICITACOES_SUPABASE_KEY || process.env.VITE_CENTRAL_SOLICITACOES_SUPABASE_KEY || 'sb_publishable_J0i_Olz3JBp_86-Xcd4MPQ_uH5vnHUS';
    r = await fetch(`${url}/functions/v1/alerta-cte-email`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${chave}`, apikey: chave, 'x-alerta-token': process.env.ALERTA_EMAIL_TOKEN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: para, subject: assunto, html }),
      signal: AbortSignal.timeout(20000),
    });
  } else {
    throw new Error('Nenhum provedor de e-mail configurado (RESEND_API_KEY ou ALERTA_EMAIL_TOKEN).');
  }
  if (!r.ok) throw new Error(`Provedor de e-mail recusou (${r.status}). ${(await r.text().catch(() => '')).slice(0, 200)}`);
}

const doUsuario = (p) => (Array.isArray(p.mensagens) ? p.mensagens : []).filter((m) => m.autor === 'usuario');

export function montarAviso(lista) {
  const primeira = lista[0];
  const nums = lista.map((p) => `#${p.numero}`).join(', ');
  const assunto = lista.length === 1
    ? `[IA Claude] Chamado ${nums} - ${ROTULOS[primeira.categoria] || 'Outro assunto'}`
    : `[IA Claude] ${lista.length} chamados para atender: ${nums}`;
  const blocos = lista.map((p) => {
    const msgs = doUsuario(p);
    const ultima = msgs[msgs.length - 1] || {};
    const texto = String(ultima.texto || p.pergunta || '');
    return `<div style="border:1px solid #dbe3ef;border-radius:8px;padding:12px;margin:0 0 12px">
<b>#${escapar(p.numero)} · ${escapar(ROTULOS[p.categoria] || 'Outro assunto')}${p.referencia ? ` · ${escapar(p.referencia)}` : ''}${msgs.length > 1 ? ' · reaberto' : ''}</b><br>
<small>${escapar(ultima.nome || p.usuario_nome || '-')} · ${(ultima.anexos || []).length} anexo(s)</small>
<div style="white-space:pre-wrap;margin-top:8px">${escapar(texto.slice(0, 1200))}${texto.length > 1200 ? '…' : ''}</div></div>`;
  }).join('');
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1e293b"><p>Há chamado para o Claude na tela Perguntas para a IA.</p>${blocos}<p>Para atender: <code>node scripts/ia-perguntas-atender.mjs listar</code></p></div>`;
  return { assunto, html };
}

export async function avisarChamadosClaude(db) {
  const { data, error } = await db.from('ia_perguntas')
    .select('id,numero,categoria,referencia,usuario_nome,pergunta,mensagens,aviso_claude_msgs')
    .eq('atendente', 'CLAUDE').eq('status', 'PENDENTE').order('criado_em', { ascending: true }).limit(100);
  if (error) throw new Error(`aviso Claude: ${error.message}`);
  const para = destinatariosAviso();
  if (!para.length) throw new Error('IA_PERGUNTAS_AVISO_EMAIL invalido.');
  // Reserva cada chamado antes de enviar: duas chamadas simultaneas nao avisam o mesmo duas vezes.
  const reservados = [];
  for (const p of data || []) {
    const qtd = Math.max(doUsuario(p).length, 1);
    if (qtd <= Number(p.aviso_claude_msgs || 0)) continue;
    if (reservados.length >= 20) break;
    // eslint-disable-next-line no-await-in-loop
    const { data: ok } = await db.from('ia_perguntas').update({ aviso_claude_msgs: qtd, aviso_claude_em: new Date().toISOString() })
      .eq('id', p.id).eq('aviso_claude_msgs', Number(p.aviso_claude_msgs || 0)).select('id').maybeSingle();
    if (ok) reservados.push({ ...p, qtd });
  }
  if (!reservados.length) return { avisados: [] };
  try {
    await enviarEmail({ para, ...montarAviso(reservados) });
  } catch (e) {
    // Nao saiu: devolve para tentar na proxima hora.
    await Promise.all(reservados.map((p) => db.from('ia_perguntas').update({ aviso_claude_msgs: Number(p.aviso_claude_msgs || 0), aviso_claude_em: null }).eq('id', p.id).eq('aviso_claude_msgs', p.qtd)));
    throw e;
  }
  return { avisados: reservados.map((p) => p.numero) };
}
