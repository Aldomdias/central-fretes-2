import { urlBaseApp } from '../utils/urlBaseApp';

function paraBase64(bytes) {
  let bin = '';
  const passo = 0x8000;
  for (let i = 0; i < bytes.length; i += passo) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + passo));
  return btoa(bin);
}

// O laudo HTML pode passar de varios MB; compacta (gzip) para caber no limite de requisicao da Vercel.
async function gzipBase64(texto) {
  if (typeof CompressionStream === 'undefined') throw new Error('Este navegador nao compacta o laudo para envio. Use Chrome ou Edge.');
  const cs = new CompressionStream('gzip');
  const escritor = cs.writable.getWriter();
  escritor.write(new TextEncoder().encode(String(texto || '')));
  escritor.close();
  const buffer = await new Response(cs.readable).arrayBuffer();
  return paraBase64(new Uint8Array(buffer));
}

// Envia o laudo direto pelo botão da Auditoria de CT-es: destinatário vem do email_contato
// cadastrado na tabela transportadoras; o auditor (sessao) vai sempre em cópia.
export async function enviarLaudoDireto({ transportadora, assunto, corpoHtml, anexoHtml, anexoNome, anexosExtras = [], auditorEmail = '', auditorNome = '' }) {
  const extras = [];
  for (const extra of anexosExtras || []) {
    if (!extra?.conteudo) continue;
    extras.push({ nome: extra.nome, gzip_base64: await gzipBase64(extra.conteudo) });
  }
  const resposta = await fetch(`${urlBaseApp()}/api/enviar-laudo-direto`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      transportadora,
      assunto,
      corpo_html: corpoHtml,
      anexo_nome: anexoNome,
      anexo_gzip_base64: await gzipBase64(anexoHtml),
      anexos_extras: extras,
      auditor_email: auditorEmail,
      auditor_nome: auditorNome,
    }),
  });
  let json = null;
  try { json = await resposta.json(); } catch { /* resposta sem JSON */ }
  if (!resposta.ok || !json?.ok) {
    throw new Error(json?.erro || `Falha no envio do e-mail (HTTP ${resposta.status}).`);
  }
  return json; // { ok, para, copia }
}

// Envia o laudo consolidado por e-mail (api/enviar-laudo-robo): destinatarios vem da lista do robo
// no servidor; so sai laudo aprovado pelo auditor e ainda nao enviado.
// anexosExtras: [{ nome, conteudo }] (ex.: o Excel do laudo), tambem compactados.
export async function enviarLaudoPorEmail({ faturaIds, assunto, corpoHtml, anexoHtml, anexoNome, anexosExtras = [], origem = 'manual', reenvio = false }) {
  const extras = [];
  for (const extra of anexosExtras || []) {
    if (!extra?.conteudo) continue;
    extras.push({ nome: extra.nome, gzip_base64: await gzipBase64(extra.conteudo) });
  }
  const resposta = await fetch(`${urlBaseApp()}/api/enviar-laudo-robo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fatura_ids: faturaIds.map(String),
      assunto,
      corpo_html: corpoHtml,
      anexo_nome: anexoNome,
      anexo_gzip_base64: await gzipBase64(anexoHtml),
      anexos_extras: extras,
      origem,
      reenvio,
    }),
  });
  let json = null;
  try { json = await resposta.json(); } catch { /* resposta sem JSON */ }
  if (!resposta.ok || !json?.ok) {
    throw new Error(json?.erro || `Falha no envio do e-mail (HTTP ${resposta.status}).`);
  }
  return json; // { ok, faturas, para, copia }
}
