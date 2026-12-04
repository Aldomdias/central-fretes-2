/**
 * Painel de antecipação da transportadora (piloto WM; vale para qualquer transportadora com faz_antecipacao).
 *
 * Mesma razão de ser do api/portal/[token].js: função serverless com a service_role no servidor. O SPA carrega
 * a anon key e as tabelas têm RLS aberta, então a transportadora NUNCA entra no app; aqui ela só recebe HTML já
 * renderizado com as faturas cuja raiz de CNPJ é do grupo da transportadora do token.
 *
 * GET  /api/portal-antecipacao/<token>                  -> lista: aptas à antecipação (CT-e) e faturas de NFS-e (só o disponível)
 * GET  /api/portal-antecipacao/<token>?fatura=<id>      -> fatura: auditoria, CT-es lançados e importação de XML
 * GET  /api/portal-antecipacao/<token>?laudo=<id>       -> abre o portal da fatura (/api/portal-fatura/<token>), só se o laudo foi enviado
 * POST /api/portal-antecipacao/<token>  JSON { acao: 'xmls', faturaId, enviadoPor, arquivos: [{ nome, xml(Base64) }] }
 *      -> por XML: já lançado = OK; não lançado = OMS (mesmo cliente de api/oms-faturas.js) + fila do robô de partidas;
 *         raiz do emitente estranha = recusado.
 * POST /api/portal-antecipacao/<token>  JSON { acao: 'nfse', faturaId, enviadoPor, arquivo: { nome, pdf(Base64) } }
 *      -> PDF da NFS-e lido no servidor e descartado; cada nota vai para a fila do robô "Lançamento NFS-e" (api/_portalNfse.mjs).
 * Toda chamada reconfere que a fatura é da transportadora do token.
 *
 * Acesso por usuário e senha (preferido): /api/portal-antecipacao/acesso
 *   GET sem sessão -> tela de login; POST form { acao: 'login', login (CNPJ), senha } -> cookie de sessão (api/_portalAcesso.mjs);
 *   GET ?sair=1 -> encerra. Com sessão, as mesmas páginas e POSTs acima, com base /api/portal-antecipacao/acesso.
 */
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { DOMParser as XmlDomParser } from '@xmldom/xmldom';
import { criarClienteOms, dividirXmls, lerConfigOms, OmsError } from '../_omsFreteAudit.mjs';
import { htmlNfse, processarNfsePdf, resumoNfseTexto, SCRIPT_NFSE, situacoesNfse } from '../_portalNfse.mjs';
import { carregarResumoCtesFaturasCore, raizesPorTransportadora } from '../../src/services/resumoCtesFaturasCore.js';
import { situacaoAuditoria } from '../../src/utils/diagnosticoFaturas.js';
import { chaveDoXml } from '../../src/utils/chaveCteXml.js';
import { lerCteXml } from '../../src/utils/cteXml.js';
import { extrairZip } from '../../src/utils/zipNavegador.js';
import { cookieSair, cookieSessao, entrar, sair, sessaoAtual } from '../_portalAcesso.mjs';
import {
  ACAO_HISTORICO_XML_PORTAL, LIMITE_ARQUIVOS_POR_CHAMADA, LIMITE_BYTES_XML, ROTULO_AUDITORIA, ROTULO_CONFIRMACAO, ROTULO_FILA_ROBO, ROTULO_PARTIDA,
  base64Valido, bytesBase64, candidataPortal, classificarFaturasPortal, contarResultados, criadoPorPortal, decidirXml, faturaDoGrupo,
  situacaoRetornoOms, textoDoXmlBase64, auditoriaPortal, laudoEnviado, ROTULO_AUDITORIA_PORTAL,
} from '../../src/utils/portalAntecipacao.js';
import { montarTrilhaCalculo, reais } from '../../src/utils/trilhaCalculoCte.js';

export const config = { maxDuration: 120 };

const LIMITE_CORPO_BYTES = 4 * 1024 * 1024; // a Vercel corta em 4,5 MB; o navegador manda grupos de ~3 MB

// ---------------------------------------------------------------- utilitários
function getClient() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRole) throw new Error('Portal indisponível: variáveis SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY não configuradas.');
  return createClient(url, serviceRole, { auth: { persistSession: false } });
}

function esc(valor) {
  return String(valor ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const dinheiro = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
function dataBr(valor) {
  if (!valor) return '-';
  const [ano, mes, dia] = String(valor).slice(0, 10).split('-');
  return ano && mes && dia ? `${dia}/${mes}/${ano}` : String(valor);
}
const dataHoraBr = (v) => (v ? new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '-');
const digitos = (v) => String(v || '').replace(/\D/g, '');
const semZeros = (v) => digitos(v).replace(/^0+/, '');
const limpar = (v, max) => String(v || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const tabelaAusente = (m = '') => /relation .* does not exist|could not find the table|schema cache|42P01|PGRST205/i.test(String(m));

// DOMParser do xmldom que trata erro de parse como erro (o do navegador devolve <parsererror>).
class ParserEstrito extends XmlDomParser {
  constructor() {
    const falhar = (msg) => { throw new Error(String(msg || 'XML inválido').split('\n')[0]); };
    super({ errorHandler: { warning: () => {}, error: falhar, fatalError: falhar } });
  }
}

function enviarHtml(res, status, html) {
  res.status(status).setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.send(html);
}
function enviarJson(res, status, corpo) {
  res.status(status).setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.send(JSON.stringify(corpo));
}
function corpoJson(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  const txt = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : typeof req.body === 'string' ? req.body : '';
  try { return txt ? JSON.parse(txt) : {}; } catch { return Object.fromEntries(new URLSearchParams(txt)); }
}

// ---------------------------------------------------------------- contexto do token
async function carregarContexto(db, token) {
  if (!/^[0-9a-f]{64}$/i.test(String(token || ''))) return { erro: ['Link inválido', 'Este link do painel de antecipação não é válido.'] };
  const { data: tok, error } = await db.from('transportadora_portal_antecipacao_tokens').select('*').eq('token', token).maybeSingle();
  if (error) {
    if (tabelaAusente(error.message)) return { erro: ['Painel indisponível', 'O painel ainda não foi ativado. Fale com o time de auditoria.'] };
    throw error;
  }
  if (!tok) return { erro: ['Link inválido', 'Este link do painel de antecipação não foi encontrado. Solicite um novo link ao time de auditoria.'] };
  if (tok.revogado) return { erro: ['Link cancelado', 'Este link foi cancelado. Solicite um novo link ao time de auditoria.'] };
  if (tok.expira_em && new Date(tok.expira_em) < new Date()) return { erro: ['Link expirado', 'O prazo deste link terminou. Solicite um novo link ao time de auditoria.'] };

  const ctx = await carregarTransportadora(db, tok.transportadora_id);
  return ctx.erro ? ctx : { ...ctx, tok };
}

// Transportadora do acesso (link ou login) + grupo de raízes de CNPJ dela.
async function carregarTransportadora(db, transportadoraId) {
  let r = await db.from('transportadoras').select('id,nome,cnpj,cnpj_raiz,faz_antecipacao').eq('id', transportadoraId).maybeSingle();
  if (r.error && /faz_antecipacao/i.test(r.error.message || '')) r = await db.from('transportadoras').select('id,nome,cnpj,cnpj_raiz').eq('id', transportadoraId).maybeSingle();
  if (r.error) throw r.error;
  const transportadora = r.data;
  if (!transportadora) return { erro: ['Link inválido', 'A transportadora deste link não está mais cadastrada.'] };
  if (transportadora.faz_antecipacao !== true) return { erro: ['Painel desativado', 'O painel de antecipação está desativado para esta transportadora. Fale com o time de auditoria.'] };

  const [origens, adicionais] = await Promise.all([
    db.from('origens').select('transportadora_id,cnpj,cnpj_raiz').eq('transportadora_id', transportadora.id).limit(5000),
    db.from('transportadora_cnpjs').select('transportadora_id,cnpj_raiz').eq('transportadora_id', transportadora.id).eq('ativo', true).limit(5000),
  ]);
  if (origens.error || adicionais.error) throw (origens.error || adicionais.error);
  const raizes = raizesPorTransportadora({ transportadoras: [transportadora], origens: origens.data || [], adicionais: adicionais.data || [] }).get(String(transportadora.id)) || new Set();
  if (!raizes.size) return { erro: ['Cadastro incompleto', 'A transportadora deste link não tem CNPJ cadastrado. Fale com o time de auditoria.'] };
  return { tok: null, transportadora, raizes };
}

// Grupos de raiz do cadastro inteiro (partidas SAP em outra empresa/filial do grupo), carregados uma vez por chamada.
function gruposRaizDe(raizes) {
  // Grupo de CNPJ só da transportadora do link: os CT-es dela são do grupo dela. Carregar o cadastro inteiro
  // (origens de todas as transportadoras) deixava a lista lenta e não muda o resultado aqui.
  const grupo = new Map([...raizes].map((r) => [r, [...raizes]]));
  return () => Promise.resolve(grupo);
}

// Faturas da transportadora: pela raiz do CNPJ (só dígitos ou formatado), sem canceladas/substituídas/pagas.
async function carregarFaturasDoGrupo(db, raizes) {
  const padroes = [...raizes].flatMap((r) => [`${r}%`, `${r.slice(0, 2)}.${r.slice(2, 5)}.${r.slice(5, 8)}%`]);
  const vistos = new Map();
  for (const padrao of padroes) {
    let ultimo = null;
    for (;;) {
      const montar = (comStatus) => {
        let q = db.from('faturas').select('*').like('cnpj_transportadora', padrao);
        if (comStatus) q = q.or('status.is.null,and(status.not.like.PAGA*,status.not.in.(CANCELADA,SUBSTITUIDA))');
        q = q.order('id').limit(1000);
        return ultimo ? q.gt('id', ultimo) : q;
      };
      // eslint-disable-next-line no-await-in-loop
      let { data, error } = await montar(true);
      // Filtro de status recusado pelo PostgREST: busca tudo e as regras abaixo separam (pagas não entram em bloco nenhum).
      // eslint-disable-next-line no-await-in-loop
      if (error) ({ data, error } = await montar(false));
      if (error) throw error;
      (data || []).forEach((f) => { if (faturaDoGrupo(f, raizes)) vistos.set(String(f.id), f); });
      if ((data || []).length < 1000) break;
      ultimo = data[data.length - 1].id;
    }
  }
  return [...vistos.values()];
}

async function carregarFaturaDoGrupo(db, faturaId, raizes) {
  if (!faturaId) return null;
  const { data, error } = await db.from('faturas').select('*').eq('id', faturaId).maybeSingle();
  if (error) throw error;
  // A fatura tem que ser da transportadora do token: sem isso, um id trocado na URL abriria fatura de outra.
  return data && faturaDoGrupo(data, raizes) ? data : null;
}

async function emLotes(ids, tamanho, fn) {
  const saida = [];
  for (let i = 0; i < ids.length; i += tamanho) {
    // eslint-disable-next-line no-await-in-loop
    saida.push(...((await fn(ids.slice(i, i + tamanho))) || []));
  }
  return saida;
}

// Auditoria por fatura (só leitura): divergências e respostas, CT-es sem NF, retirados, XMLs já enviados pelo portal.
async function carregarAuditoria(db, ids) {
  const vazio = () => new Map(ids.map((id) => [String(id), []]));
  const div = vazio(); const semNf = vazio(); const ret = vazio(); const xmlPortal = vazio();
  const seguro = async (fn) => { try { return await fn(); } catch { return []; } };
  const [divs, robos, retiradas, hist] = await Promise.all([
    seguro(() => emLotes(ids, 200, async (l) => (await db.from('fatura_cte_divergencias').select('fatura_id,chave,numero_cte,valor_cobrado,valor_calculado,diferenca,resposta,valor_desconto,justificativa,respondido_por,respondido_em,status_validacao,observacao_validacao').in('fatura_id', l)).data)),
    seguro(() => emLotes(ids, 200, async (l) => (await db.from('auditor_robo_execucoes').select('fatura_id,ctes_sem_nf').in('fatura_id', l)).data)),
    seguro(() => emLotes(ids, 200, async (l) => (await db.from('fatura_cte_retiradas').select('fatura_id,chave_cte,numero_cte,valor_cte,motivo,retirado_em').in('fatura_id', l).is('restaurado_em', null)).data)),
    seguro(() => emLotes(ids, 200, async (l) => (await db.from('auditoria_fatura_historico').select('fatura_id,created_at,descricao,usuario_nome').eq('acao', ACAO_HISTORICO_XML_PORTAL).in('fatura_id', l).order('created_at', { ascending: false })).data)),
  ]);
  divs.forEach((d) => div.get(String(d.fatura_id))?.push(d));
  robos.forEach((r) => semNf.get(String(r.fatura_id))?.push(...(Array.isArray(r.ctes_sem_nf) ? r.ctes_sem_nf : [])));
  retiradas.forEach((r) => ret.get(String(r.fatura_id))?.push(r));
  hist.forEach((h) => xmlPortal.get(String(h.fatura_id))?.push(h));
  return { div, semNf, ret, xmlPortal };
}

// ---------------------------------------------------------------- HTML
const CSS = `
body{margin:0;background:#eef3f9;color:#0f172a;font-family:Arial,Helvetica,sans-serif}
.page{max-width:1180px;margin:24px auto;background:#fff;border:1px solid #dbe3ef;border-radius:14px;overflow:hidden}
header{padding:24px 30px;background:#06183d;color:#fff}header h1{margin:0 0 6px;font-size:22px}header p{margin:3px 0;color:#cbd5e1;font-size:14px}
header a{color:#93c5fd}
.resumo{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;padding:18px 30px;background:#f8fafc}
.card{padding:12px;border:1px solid #dbe3ef;border-radius:9px;background:#fff}.card small{display:block;color:#64748b;margin-bottom:4px}.card strong{font-size:18px}
.sec{padding:16px 30px}.sec h2{margin:0 0 10px;font-size:17px;color:#001848}
.abas{display:flex;gap:6px;padding:0 30px;border-bottom:1px solid #e2e8f0;flex-wrap:wrap}
.abas a{padding:10px 14px;text-decoration:none;color:#334155;border-bottom:3px solid transparent;font-weight:700;font-size:14px}
.abas a.ativa{color:#001848;border-color:#001848}
.tw{overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:left;background:#f1f5f9;padding:9px;border-bottom:1px solid #cbd5e1;font-size:12px;white-space:nowrap}
td{padding:9px;border-bottom:1px solid #e2e8f0;vertical-align:top}
.num{text-align:right;white-space:nowrap}.ch{font-size:10px;color:#94a3b8;font-family:monospace;word-break:break-all}
.tag{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:#e2e8f0;color:#334155;white-space:nowrap}
.tag.ok{background:#dcfce7;color:#065f46}.tag.falta{background:#fee2e2;color:#991b1b}.tag.aviso{background:#fef3c7;color:#92400e}.tag.info{background:#dbeafe;color:#1e3a8a}
.btn{display:inline-block;border:0;border-radius:8px;background:#001848;color:#fff;font-weight:700;padding:8px 12px;cursor:pointer;font-size:13px;text-decoration:none;white-space:nowrap}
.btn.verde{background:#0f6b3e}.btn.cinza{background:#475569}.btn:disabled{background:#94a3b8;cursor:not-allowed}
.vazio{padding:18px;color:#64748b;text-align:center}
.box{margin:0 0 14px;padding:12px 14px;border-radius:9px;font-size:13px;line-height:1.5}
.box.ok{background:#dcfce7;border:1px solid #86efac;color:#065f46}.box.aviso{background:#fffbeb;border:1px solid #fcd34d;color:#78350f}.box.erro{background:#fef2f2;border:1px solid #fca5a5;color:#991b1b}.box.info{background:#eff6ff;border:1px solid #bfdbfe;color:#1e3a8a}
.upload{padding:14px;border:2px dashed #94a3b8;border-radius:10px;background:#f8fafc}
.upload input[type=text]{box-sizing:border-box;width:100%;max-width:420px;padding:8px;border:1px solid #cbd5e1;border-radius:7px;font-size:13px}
.btn-det{background:none;border:none;cursor:pointer;color:#1e3a8a;font-size:11px;padding:2px 6px;border:1px solid #bfdbfe;border-radius:5px;vertical-align:middle;margin-left:6px}
.det-row{display:none}.det-row.aberto{display:table-row}
.det-corpo{padding:12px 14px;background:#f8fafc;font-size:12px;line-height:1.6;border-top:2px solid #e2e8f0}
label.small{display:block;font-size:12px;color:#64748b;margin:8px 0 4px}
.filtros{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;margin:0 0 12px;padding:10px 12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:9px}
.filtros label{display:flex;flex-direction:column;font-size:11px;color:#64748b;gap:3px}
.filtros input,.filtros select{padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:13px;background:#fff}
.filtros .cont{margin-left:auto;font-size:12px;color:#334155;font-weight:700}
header .topo{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap}
header .btn{background:#fff;color:#001848}
footer{padding:16px 30px;color:#64748b;font-size:12px;border-top:1px solid #e2e8f0}
@media(max-width:760px){.resumo{grid-template-columns:1fr 1fr}}
`;

function layout(titulo, corpo, sub = '') {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(titulo)}</title><style>${CSS}</style></head><body><main class="page">
<header><div class="topo"><div><h1>Painel de antecipação</h1>${sub}</div>
<div><button type="button" class="btn" onclick="location.reload()" title="Busca de novo as faturas e a situação dos CT-es e notas">⟳ Atualizar</button><!--SAIR--></div></div></header>${corpo}
<footer>Central Fretes · Este link é exclusivo da sua transportadora e só mostra as faturas dela. Não compartilhe.</footer></main></body></html>`;
}

function paginaLogin(erro = '') {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Painel de antecipação — Entrar</title>
<style>body{margin:0;background:#eef3f9;color:#0f172a;font-family:Arial,Helvetica,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px}
.box{width:100%;max-width:400px;background:#fff;border:1px solid #dbe3ef;border-radius:14px;overflow:hidden}
.box header{background:#06183d;color:#fff;padding:22px 26px}.box h1{margin:0;font-size:20px}.box header p{margin:4px 0 0;color:#cbd5e1;font-size:13px}
form{padding:22px 26px}label{display:block;font-size:12px;color:#64748b;margin:10px 0 4px}
input{box-sizing:border-box;width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:8px;font-size:15px}
button{margin-top:16px;width:100%;border:0;border-radius:9px;background:#001848;color:#fff;font-weight:700;padding:12px;font-size:15px;cursor:pointer}
.erro{margin:0 0 6px;padding:10px;background:#fef2f2;border:1px solid #fca5a5;border-radius:8px;color:#991b1b;font-size:13px}
.dica{font-size:12px;color:#64748b;margin-top:14px;line-height:1.5}</style></head>
<body><div class="box"><header><h1>Painel de antecipação</h1><p>Central Fretes · acesso da transportadora</p></header>
<form method="POST" autocomplete="on">${erro ? `<div class="erro">${esc(erro)}</div>` : ''}
<input type="hidden" name="acao" value="login">
<label for="login">Usuário (CNPJ da transportadora)</label><input id="login" name="login" inputmode="numeric" autocomplete="username" required>
<label for="senha">Senha</label><input id="senha" name="senha" type="password" autocomplete="current-password" required>
<button type="submit">Entrar</button>
<div class="dica">Usuário e senha são enviados pelo time de auditoria. Esqueceu a senha? Peça uma nova a eles.</div>
</form></div></body></html>`;
}

function paginaErro(titulo, detalhe) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(titulo)}</title>
<style>body{margin:0;background:#eef3f9;color:#0f172a;font-family:Arial,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px}
.box{max-width:520px;background:#fff;border:1px solid #dbe3ef;border-radius:14px;padding:32px;text-align:center}h1{margin:0 0 10px;font-size:20px}p{color:#475569;line-height:1.5}</style></head>
<body><div class="box"><h1>${esc(titulo)}</h1><p>${esc(detalhe)}</p></div></body></html>`;
}

const tagCtes = (r, nfseStatus) => {
  if (!r) return '<span class="tag">verificando</span>';
  const partes = [];
  if (r.total > 0) {
    const falta = r.total - r.lancados;
    partes.push(`<span class="tag ${falta > 0 ? 'falta' : 'ok'}">${r.lancados} de ${r.total} CT-es lançados</span>${falta > 0 ? `<div class="ch">faltam ${falta}</div>` : ''}`);
  }
  if (r.nfse > 0) {
    if (nfseStatus) {
      const { total, enviadas, lancadas } = nfseStatus;
      const cls = enviadas < total ? 'falta' : lancadas === total ? 'ok' : 'info';
      const txt = enviadas < total
        ? `${total - enviadas} de ${total} NFS-e sem PDF`
        : lancadas === total ? `${total} NFS-e lançadas` : `${total} NFS-e recebidas`;
      partes.push(`<div><span class="tag ${cls}">${txt}</span></div>`);
    } else {
      partes.push(`<div><span class="tag info">${r.nfse} NFS-e</span></div>`);
    }
  }
  return partes.join('') || '<span class="tag">sem documentos</span>';
};

// Auditoria na lista: só o laudo que foi enviado à transportadora; o resto aparece como "Aguardando auditoria".
const CLASSE_AUDITORIA = { RESPONDER: 'aviso', APROVADO: 'ok', CONTESTADO: 'aviso', CONCLUIDA: 'ok', AGUARDANDO: '' };
function tagAuditoria(f, aud) {
  const sit = auditoriaPortal(f);
  const partes = [`<span class="tag ${CLASSE_AUDITORIA[sit]}">${esc(ROTULO_AUDITORIA_PORTAL[sit])}</span>`];
  if (laudoEnviado(f)) {
    const divs = aud.div.get(String(f.id)) || [];
    const semNf = aud.semNf.get(String(f.id)) || [];
    if (divs.length) partes.push(`<span class="tag aviso">${divs.length} CT-e(s) com divergência</span>`);
    if (semNf.length) partes.push(`<span class="tag falta">${semNf.length} CT-e(s) sem NF</span>`);
    if (sit !== 'RESPONDER' && f.confirmacao_transportador_em) partes.push(`<div class="ch">${esc(dataBr(f.confirmacao_transportador_em))}</div>`);
  }
  return partes.join(' ');
}

function linhasFaturas(lista, resumos, aud, base, comAcoes, nfseStatuses = new Map()) {
  if (!lista.length) return '<div class="vazio">Nenhuma fatura neste bloco.</div>';
  const linhas = lista.map((f) => {
    const r = resumos.get(String(f.id));
    const nfseStatus = nfseStatuses.get(String(f.id));
    const viaPortal = (aud.xmlPortal.get(String(f.id)) || []).length || (nfseStatus?.enviadas > 0 ? 1 : 0);
    const falta = r ? Math.max(r.total - r.lancados, 0) : 0;
    const nfseFaltam = nfseStatus ? nfseStatus.total - nfseStatus.enviadas : -1;
    return `<tr data-num="${esc(String(f.numero_fatura || '').toLowerCase())}" data-venc="${esc(String(f.data_vencimento || '').slice(0, 10))}" data-valor="${Number(f.valor_fatura || 0)}" data-falta="${falta > 0 ? 1 : 0}" data-aud="${esc(auditoriaPortal(f))}" data-portal="${viaPortal ? 1 : 0}" data-nfsest="${nfseFaltam > 0 ? 'falta' : nfseStatus ? 'ok' : ''}">
      <td><strong>${esc(f.numero_fatura || '-')}</strong>${viaPortal && !nfseStatus ? '<div><span class="tag info">XML enviado por você</span></div>' : ''}</td>
      <td>${esc(dataBr(f.data_emissao))}</td><td>${esc(dataBr(f.data_vencimento))}</td>
      <td class="num">${esc(dinheiro(f.valor_fatura))}</td>
      <td>${tagCtes(r, nfseStatus)}</td><td>${tagAuditoria(f, aud)}</td>
      <td>${comAcoes ? `<a class="btn" href="${base}?fatura=${encodeURIComponent(f.id)}">Abrir fatura</a>` : `<a class="btn cinza" href="${base}?fatura=${encodeURIComponent(f.id)}">Ver</a>`}</td></tr>`;
  }).join('');
  return `${FILTROS_LISTA}<div class="tw"><table><thead><tr><th>Fatura</th><th>Emissão</th><th>Vencimento</th><th class="num">Valor</th><th>Documentos</th><th>Auditoria</th><th></th></tr></thead><tbody id="corpoLista">${linhas}</tbody></table></div><script>${SCRIPT_FILTROS}</script>`;
}

const FILTROS_LISTA = `<div class="filtros">
  <label>Fatura<input type="search" id="fNum" placeholder="número"></label>
  <label>Vencimento de<input type="date" id="fDe"></label>
  <label>até<input type="date" id="fAte"></label>
  <label>CT-es<select id="fCtes"><option value="">Todos</option><option value="1">Falta lançar</option><option value="0">Todos lançados</option></select></label>
  <label>Auditoria<select id="fAud"><option value="">Todas</option>${Object.entries(ROTULO_AUDITORIA_PORTAL).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></label>
  <label>Enviado por você<select id="fPortal"><option value="">Todas</option><option value="1">Já enviei arquivo</option><option value="0">Ainda não enviei</option></select></label>
  <label>NFS-e<select id="fNfse"><option value="">Todas</option><option value="falta">Faltam PDFs</option><option value="ok">Todas recebidas</option></select></label>
  <button type="button" class="btn cinza" id="fLimpar">Limpar</button>
  <span class="cont" id="fCont"></span>
</div>`;

const SCRIPT_FILTROS = `
(function(){
  var ids=['fNum','fDe','fAte','fCtes','fAud','fPortal','fNfse'];
  var el={}; ids.forEach(function(i){el[i]=document.getElementById(i)});
  var linhas=Array.prototype.slice.call(document.querySelectorAll('#corpoLista tr'));
  var chave='portalAntecFiltros';
  try{var salvo=JSON.parse(sessionStorage.getItem(chave)||'{}');ids.forEach(function(i){if(salvo[i]!=null&&el[i])el[i].value=salvo[i]})}catch(e){}
  function brl(v){return v.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}
  function aplicar(){
    var num=el.fNum.value.trim().toLowerCase(),de=el.fDe.value,ate=el.fAte.value,ctes=el.fCtes.value,aud=el.fAud.value,portal=el.fPortal.value,nfse=el.fNfse?el.fNfse.value:'';
    var n=0,soma=0;
    linhas.forEach(function(tr){var d=tr.dataset;var ok=(!num||d.num.indexOf(num)>=0)&&(!de||d.venc>=de)&&(!ate||(d.venc&&d.venc<=ate))&&(!ctes||d.falta===ctes)&&(!aud||d.aud===aud)&&(!portal||d.portal===portal)&&(!nfse||d.nfsest===nfse);
      tr.style.display=ok?'':'none'; if(ok){n++;soma+=Number(d.valor||0)}});
    el.fCont.textContent=n+' de '+linhas.length+' fatura(s) · '+brl(soma);
    var v={};ids.forEach(function(i){v[i]=el[i].value});try{sessionStorage.setItem(chave,JSON.stringify(v))}catch(e){}
  }
  ids.forEach(function(i){el[i].addEventListener('input',aplicar);el[i].addEventListener('change',aplicar)});
  document.getElementById('fLimpar').addEventListener('click',function(){ids.forEach(function(i){el[i].value=''});aplicar()});
  aplicar();
})();`;

function paginaLista({ transportadora, blocos, resumos, aud, base, aba, nfseStatuses = new Map() }) {
  // Só o que está disponível: faturas já enviadas para antecipação ou já antecipadas (Cessão) não aparecem.
  const abas = [['aptas', 'Aptas à antecipação (CT-e)', blocos.aptas], ['nfse', 'Faturas de NFS-e', blocos.nfse]];
  const atual = abas.find((a) => a[0] === aba) || abas[0];
  const totalApto = blocos.aptas.reduce((s, f) => s + Number(f.valor_fatura || 0), 0);
  const faltam = blocos.aptas.reduce((s, f) => { const r = resumos.get(String(f.id)); return s + (r ? r.total - r.lancados : 0); }, 0);
  const corpo = `
  <div class="resumo">
    <div class="card"><small>Aptas à antecipação</small><strong>${blocos.aptas.length}</strong></div>
    <div class="card"><small>Valor apto</small><strong>${esc(dinheiro(totalApto))}</strong></div>
    <div class="card"><small>CT-es que faltam lançar (aptas)</small><strong style="color:${faltam ? '#b91c1c' : '#065f46'}">${faltam}</strong></div>
    <div class="card"><small>Faturas de NFS-e em aberto</small><strong>${blocos.nfse.length}</strong></div>
  </div>
  <div class="abas">${abas.map(([id, rot, l]) => `<a href="${base}?aba=${id}" class="${id === atual[0] ? 'ativa' : ''}">${esc(rot)} (${l.length})</a>`).join('')}</div>
  <div class="sec">
    ${atual[0] === 'nfse' ? '<div class="box info">Faturas com <b>nota fiscal de serviço (NFS-e)</b>. Abra a fatura e envie o <b>PDF original</b> de cada nota: ela é lida na hora e entra direto na fila de lançamento no SAP. O PDF não fica guardado, só os dados da nota.</div>' : atual[0] === 'aptas' ? '<div class="box info">Para antecipar, todos os CT-es da fatura precisam estar <b>lançados no SAP</b>. Abra a fatura, veja quais faltam e importe os XMLs originais: os já lançados ficam OK e os que faltam seguem para lançamento. Quando o laudo de auditoria de uma fatura for enviado a você, ele aparece como <b>Laudo enviado — aguardando sua resposta</b> e pode ser respondido dentro da fatura; as demais ficam como <b>Aguardando auditoria</b>. Os XMLs podem ser enviados a qualquer momento.</div>' : ''}
    ${linhasFaturas(atual[2], resumos, aud, base, true, nfseStatuses)}
  </div>`;
  return layout(`Painel de antecipação — ${transportadora.nome}`, corpo, `<p>${esc(transportadora.nome)}</p><p>Atualizado em ${esc(dataHoraBr(new Date()))} · o link é sempre o mesmo, cada abertura mostra a situação do momento</p>`);
}

// Linhas dos CT-es da fatura (também devolvidas no JSON do POST para atualizar a tabela sem recarregar).
function htmlCtes(resumo, extras) {
  const itens = (resumo?.itens || []).filter((i) => i.situacao !== 'NFSE');
  if (!itens.length) return '<tr><td colspan="5" class="vazio">Fatura sem CT-es vinculados.</td></tr>';
  const ordem = { SEM_PARTIDA: 0, ESTORNADO: 1, COM_PARTIDA: 2 };
  return itens.slice().sort((a, b) => (ordem[a.situacao] ?? 9) - (ordem[b.situacao] ?? 9) || semZeros(a.numero_cte).localeCompare(semZeros(b.numero_cte), 'pt-BR', { numeric: true }))
    .map((i) => {
      const chave = digitos(i.chave_cte);
      const fila = extras.fila.get(chave);
      const xml = extras.xmls.get(chave);
      const lancado = i.situacao === 'COM_PARTIDA';
      const andamento = [];
      if (xml?.enviado_oms_em) andamento.push(`XML no OMS desde ${esc(dataHoraBr(xml.enviado_oms_em))}`);
      else if (xml) andamento.push('XML guardado (aguardando envio pela auditoria)');
      if (fila) andamento.push(`${esc(ROTULO_FILA_ROBO[fila.status] || fila.status)}${fila.motivo ? ` (${esc(fila.motivo)})` : ''}`);
      return `<tr data-lancado="${lancado ? 1 : 0}"><td><strong>${esc(i.numero_cte || '-')}</strong>${i.serie_cte ? `<span class="ch"> série ${esc(i.serie_cte)}</span>` : ''}<div class="ch">${esc(chave || 'sem chave na fatura')}</div></td>
        <td class="num">${esc(dinheiro(i.valor_frete))}</td>
        <td><span class="tag ${lancado ? 'ok' : 'falta'}">${esc(ROTULO_PARTIDA[i.situacao] || i.situacao)}</span>${lancado && i.data_lancamento ? `<div class="ch">${esc(dataBr(i.data_lancamento))}</div>` : ''}</td>
        <td>${andamento.join('<br>') || (lancado ? '' : '<span class="ch">envie o XML</span>')}</td></tr>`;
    }).join('');
}

async function extrasCtes(db, resumo) {
  const chaves = [...new Set((resumo?.itens || []).map((i) => digitos(i.chave_cte)).filter((c) => c.length === 44))];
  const fila = new Map(); const xmls = new Map();
  if (!chaves.length) return { fila, xmls };
  const seguro = async (fn) => { try { return await fn(); } catch { return []; } };
  const [f, x] = await Promise.all([
    seguro(() => emLotes(chaves, 200, async (l) => (await db.from('sap_reprocessar_chaves').select('chave_cte,status,motivo,miro,criado_por,atualizado_em').in('chave_cte', l)).data)),
    seguro(() => emLotes(chaves, 200, async (l) => (await db.from('cte_xml_originais').select('chave_cte,enviado_oms_em,updated_at').in('chave_cte', l)).data)),
  ]);
  f.forEach((r) => fila.set(digitos(r.chave_cte), r));
  x.forEach((r) => xmls.set(digitos(r.chave_cte), r));
  return { fila, xmls };
}

function htmlDetalheCalculo(trilha) {
  if (!trilha) return '<p style="color:#64748b;font-size:12px">Detalhe não disponível.</p>';
  const { tabela, regra, resultado, motivos } = trilha;
  const parcelasHtml = regra.parcelas.length
    ? regra.parcelas.map((p) => `<tr><td style="padding:2px 8px 2px 0;color:#64748b">${esc(p.nome)}</td><td style="padding:2px 0;text-align:right;white-space:nowrap">${esc(reais(p.valor))}</td></tr>`).join('')
      + `<tr style="font-weight:700;border-top:1px solid #cbd5e1"><td style="padding:4px 8px 2px 0">Total calculado</td><td style="padding:4px 0;text-align:right">${esc(reais(regra.soma))}</td></tr>`
    : '<tr><td colspan="2" style="color:#64748b">Parcelas não registradas.</td></tr>';
  const tabelaInfo = [tabela.nome, tabela.rota, tabela.faixa ? `faixa ${tabela.faixa}` : ''].filter(Boolean).join(' · ') || 'Não registrada';
  const motivosHtml = motivos.filter((m) => m.codigo !== 'DIFERENCA').map((m) => `<li style="margin-bottom:3px">${esc(m.texto)}</li>`).join('');
  return `<div class="det-corpo"><div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:10px">
    <div>
      <div style="font-weight:700;margin-bottom:4px;color:#001848">Tabela aplicada</div>
      <div>${esc(tabelaInfo)}</div>
      <div style="color:#64748b;margin-top:4px">${esc(regra.descricao)}</div>
    </div>
    <div>
      <div style="font-weight:700;margin-bottom:4px;color:#001848">Composição do frete calculado</div>
      <table style="border-collapse:collapse;width:100%">${parcelasHtml}</table>
    </div>
  </div>
  ${motivosHtml ? `<div style="border-top:1px solid #e2e8f0;padding-top:8px"><b>Análise:</b><ul style="margin:4px 0 0 16px;padding:0">${motivosHtml}</ul></div>` : ''}
  </div>`;
}

const SCRIPT_DET = `<script>function toggleDet(id){var el=document.getElementById(id);el.className=el.className.indexOf('aberto')>=0?'det-row':'det-row aberto'}</script>`;

function blocoAuditoria(f, aud, base, resultadosCte = null) {
  if (!laudoEnviado(f)) {
    const concluida = auditoriaPortal(f) === 'CONCLUIDA';
    return `<div class="sec"><h2>Auditoria da fatura</h2>
      <div class="box ${concluida ? 'ok' : 'info'}"><b>${esc(ROTULO_AUDITORIA_PORTAL[auditoriaPortal(f)])}.</b> ${concluida
    ? 'Não há laudo para responder nesta fatura.'
    : 'O laudo ainda não foi enviado a você. Quando for, ele aparece aqui para responder. Enquanto isso, você já pode enviar os arquivos abaixo.'}</div></div>`;
  }
  const divs = aud.div.get(String(f.id)) || [];
  const semNf = aud.semNf.get(String(f.id)) || [];
  const ret = aud.ret.get(String(f.id)) || [];
  const calculado = f.confirmacao_laudo_calculado != null ? f.confirmacao_laudo_calculado : f.valor_calculado;
  const diferenca = Number(f.valor_fatura || 0) - Number(calculado || 0);
  const respondidas = divs.filter((d) => d.resposta);
  const st = f.confirmacao_transportador_status;
  const resposta = st === 'APROVADO' || st === 'CONTESTADO'
    ? `<div class="box ${st === 'APROVADO' ? 'ok' : 'aviso'}">Laudo <b>${esc(ROTULO_CONFIRMACAO[st])}</b> em ${esc(dataBr(f.confirmacao_transportador_em))}${f.confirmacao_transportador_por ? ` por ${esc(f.confirmacao_transportador_por)}` : ''}.${f.confirmacao_transportador_observacao ? `<br>${esc(f.confirmacao_transportador_observacao)}` : ''}</div>`
    : '';
  const tabelaDiv = divs.length ? `<div class="tw"><table><thead><tr><th>CT-e</th><th class="num">Cobrado</th><th class="num">Calculado</th><th class="num">Diferença</th><th>Sua resposta</th></tr></thead><tbody>${divs.flatMap((d, i) => {
    const detId = `det-${i}`;
    const trilha = resultadosCte ? resultadosCte.get(String(d.chave)) : null;
    const btnDet = `<button class="btn-det" onclick="toggleDet('${detId}')">Ver cálculo ▾</button>`;
    const linhaResume = `<tr>
      <td><strong>${esc(d.numero_cte || String(d.chave).slice(-9))}</strong>${btnDet}</td><td class="num">${esc(dinheiro(d.valor_cobrado))}</td><td class="num">${esc(dinheiro(d.valor_calculado))}</td><td class="num" style="color:#b91c1c">${esc(dinheiro(d.diferenca))}</td>
      <td>${d.resposta ? `<span class="tag ${d.resposta === 'CONCORDO' ? 'ok' : 'aviso'}">${d.resposta === 'CONCORDO' ? `Concordou (desconto ${esc(dinheiro(d.valor_desconto))})` : 'Não concordou'}</span>${d.status_validacao === 'REJEITADO' ? ' <span class="tag falta">rejeitada pela auditoria</span>' : ''}${d.justificativa ? `<div class="ch">${esc(d.justificativa)}</div>` : ''}` : '<span class="tag">sem resposta</span>'}</td></tr>`;
    const linhaDet = `<tr id="${detId}" class="det-row"><td colspan="5">${htmlDetalheCalculo(trilha)}</td></tr>`;
    return [linhaResume, linhaDet];
  }).join('')}</tbody></table></div>` : '';
  const listaSemNf = semNf.length ? `<div class="box erro"><b>${semNf.length} CT-e(s) sem vínculo com a NF</b>: ${semNf.slice(0, 30).map((c) => esc(c.numero_cte || c.numero || String(c.chave_cte || c.chave || '').slice(-9))).join(', ')}${semNf.length > 30 ? ` +${semNf.length - 30}` : ''}. Responda pelo laudo.</div>` : '';
  const listaRet = ret.length ? `<div class="box aviso"><b>${ret.length} CT-e(s) retirado(s) desta fatura</b> (não serão pagos nela): ${ret.map((r) => `${esc(r.numero_cte || r.chave_cte)} (${esc(dinheiro(r.valor_cte))})`).join(', ')}.</div>` : '';
  return `<div class="sec"><h2>Auditoria da fatura</h2>
    <div class="resumo" style="padding:0 0 12px;background:none">
      <div class="card"><small>Valor cobrado</small><strong>${esc(dinheiro(f.valor_fatura))}</strong></div>
      <div class="card"><small>Calculado pela auditoria</small><strong>${calculado != null ? esc(dinheiro(calculado)) : '-'}</strong></div>
      <div class="card"><small>Diferença</small><strong style="color:${diferenca > 0.01 ? '#b91c1c' : '#065f46'}">${calculado != null ? esc(dinheiro(diferenca)) : '-'}</strong></div>
      <div class="card"><small>CT-es com divergência</small><strong>${divs.length}${divs.length ? ` <span style="font-size:12px;color:#64748b">(${respondidas.length} respondido(s))</span>` : ''}</strong></div>
    </div>
    ${resposta}${listaSemNf}${listaRet}${tabelaDiv}
    <p><a class="btn" href="${base}?laudo=${encodeURIComponent(f.id)}" target="_blank" rel="noopener">Ver laudo / responder auditoria</a></p>
  </div>`;
}

const SCRIPT_UPLOAD = `
(function(){
  var LIM_ARQ=${LIMITE_ARQUIVOS_POR_CHAMADA}, LIM_XML=${LIMITE_BYTES_XML}, LIM_GRUPO=3*1024*1024;
  var ROT={JA_LANCADO:['ok','Já lançado — OK'],GUARDAR:['info','Guardado — a auditoria envia'],RECUSADO:['falta','Recusado']};
  var extrairZip = ${extrairZip.toString()};
  function b64(buf){var bytes=new Uint8Array(buf),bin='';for(var i=0;i<bytes.length;i+=0x8000)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+0x8000));return btoa(bin)}
  function lerArquivo(a){return new Promise(function(ok,err){var r=new FileReader();r.onload=function(){ok(b64(r.result))};r.onerror=function(){err(r.error)};r.readAsArrayBuffer(a)})}
  function e(t){return String(t==null?'':t).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  var form=document.getElementById('frmXml'); if(!form) return;
  form.addEventListener('submit', async function(ev){
    ev.preventDefault();
    var quem=document.getElementById('enviadoPor'), inp=document.getElementById('arquivos'), msg=document.getElementById('msgXml'), btn=document.getElementById('btnXml'), out=document.getElementById('resXml');
    if(!quem.value.trim()||quem.value.trim().length<3){alert('Informe quem está enviando (nome e e-mail).');quem.focus();return}
    var arqs=Array.prototype.slice.call(inp.files||[]); if(!arqs.length){alert('Escolha os arquivos XML.');return}
    var itens=[], linhas=[];
    for(var i=0;i<arqs.length;i++){var a=arqs[i];
      if(/\\.zip$/i.test(a.name)){
        msg.className='box info'; msg.textContent='Abrindo '+a.name+'...';
        try{var dentro=await extrairZip(await a.arrayBuffer(),function(n){return /\\.xml$/i.test(n)});
          if(!dentro.length)linhas.push({nome:a.name,decisao:'RECUSADO',motivo:'Nenhum XML dentro do zip'});
          dentro.forEach(function(d){var nm=a.name+' › '+d.nome;if(d.bytes.length>LIM_XML)linhas.push({nome:nm,decisao:'RECUSADO',motivo:'Arquivo acima de 1 MB'});else itens.push({nome:nm,xml:b64(d.bytes)})});
        }catch(err){linhas.push({nome:a.name,decisao:'RECUSADO',motivo:err.message})}
        continue}
      if(!/\\.xml$/i.test(a.name)){linhas.push({nome:a.name,decisao:'RECUSADO',motivo:'Não é arquivo .xml'});continue}
      if(a.size>LIM_XML){linhas.push({nome:a.name,decisao:'RECUSADO',motivo:'Arquivo acima de 1 MB'});continue}
      itens.push({nome:a.name,xml:await lerArquivo(a)})}
    var grupos=[],g=[],bytes=0; itens.forEach(function(it){if(g.length&&(g.length>=LIM_ARQ||bytes+it.xml.length>LIM_GRUPO)){grupos.push(g);g=[];bytes=0}g.push(it);bytes+=it.xml.length}); if(g.length)grupos.push(g);
    btn.disabled=true; var ultimo=null;
    for(var k=0;k<grupos.length;k++){
      msg.className='box info'; msg.textContent='Enviando grupo '+(k+1)+' de '+grupos.length+'... não feche a página.';
      try{var r=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({acao:'xmls',faturaId:form.getAttribute('data-fatura'),enviadoPor:quem.value.trim(),arquivos:grupos[k]})});
        var j=await r.json().catch(function(){return{ok:false,erro:'Resposta inválida do servidor ('+r.status+').'}});
        if(!j.ok){grupos[k].forEach(function(it){linhas.push({nome:it.nome,decisao:'RECUSADO',motivo:j.erro||'Falha no envio'})});continue}
        linhas=linhas.concat(j.resultados||[]); ultimo=j;
      }catch(err){grupos[k].forEach(function(it){linhas.push({nome:it.nome,decisao:'RECUSADO',motivo:'Falha de rede: '+err.message})})}
    }
    btn.disabled=false; inp.value='';
    if(ultimo){ if(ultimo.htmlCtes) document.getElementById('corpoCtes').innerHTML=ultimo.htmlCtes; if(ultimo.lancadosTexto) document.getElementById('lancadosTxt').textContent=ultimo.lancadosTexto; }
    var rec=linhas.filter(function(l){return l.decisao==='RECUSADO'||(l.decisao==='ENVIAR_OMS'&&!l.aceito)}).length;
    msg.className='box '+(rec?'aviso':'ok'); msg.textContent=linhas.length+' arquivo(s) processado(s)'+(rec?'; '+rec+' não aceito(s), veja o motivo abaixo.':'. Os aceitos entram na fila de lançamento (o robô de partidas confere a cada ~10 min).');
    out.innerHTML='<div class="tw"><table><thead><tr><th>Arquivo</th><th>CT-e</th><th>Resultado</th><th>Detalhe</th></tr></thead><tbody>'+linhas.map(function(l){
      var t=l.decisao==='ENVIAR_OMS'?[l.aceito?'ok':'falta',l.rotulo||'']:(ROT[l.decisao]||['',l.decisao]);
      return '<tr><td>'+e(l.nome)+'</td><td>'+e(l.numero_cte||'')+'</td><td><span class="tag '+t[0]+'">'+e(t[1])+'</span></td><td>'+e(l.code?l.code+(l.message?' - '+l.message:''):(l.motivo||''))+'</td></tr>'}).join('')+'</tbody></table></div>';
  });
})();`;

function secaoNfse(fatura, nfse) {
  return `<div class="sec"><h2>Notas fiscais de serviço (NFS-e) — <span id="nfseTxt">${esc(resumoNfseTexto(nfse))}</span> recebidas</h2>
    <div class="tw"><table><thead><tr><th>NFS-e</th><th class="num">Valor</th><th>Situação</th></tr></thead><tbody id="corpoNfse">${htmlNfse(nfse)}</tbody></table></div>
    <div class="upload" style="margin-top:12px">
      <p style="margin:0 0 8px;font-size:13px;line-height:1.5">Envie o <b>PDF original</b> de cada NFS-e (o arquivo baixado da prefeitura, não uma foto ou impressão escaneada).
      A nota é lida na hora e entra direto na <b>fila de lançamento</b>: código de imposto e CFOP saem da própria nota. Só são aceitas notas emitidas pelos CNPJs da sua transportadora,
      com tomador do nosso grupo, que constam nesta fatura e com o mesmo valor. <b>O PDF não fica guardado</b>: depois de lido, só os dados da nota são registrados. Até 3 MB por arquivo; um PDF pode ter várias notas e pode mandar um <b>.zip</b> com os PDFs.</p>
      <form id="frmNfse" data-fatura="${esc(fatura.id)}">
        <label class="small" for="enviadoPorNfse">Quem está enviando (nome e e-mail) *</label>
        <input type="text" id="enviadoPorNfse" placeholder="Nome — email@transportadora.com.br" maxlength="200" required>
        <label class="small" for="pdfsNfse">PDFs das notas</label>
        <input type="file" id="pdfsNfse" accept=".pdf,.zip,application/pdf,application/zip" multiple>
        <p><button type="submit" class="btn verde" id="btnNfse">Enviar notas</button></p>
      </form>
      <div id="msgNfse"></div><div id="resNfse"></div>
    </div>
  </div>
  <script>${SCRIPT_NFSE}</script>`;
}

// Status das NFS-es por fatura para a lista: quantas faltam PDF, quantas foram enviadas (fila ou lançadas).
async function carregarStatusNfseLista(db, resumos, ids) {
  const nfComSufF = (n) => { const s = semZeros(n); return s ? `${s}-F` : ''; };
  const docPorFatura = new Map();
  ids.forEach((id) => {
    const r = resumos.get(String(id));
    const linhas = (r?.itens || []).filter((i) => i.situacao === 'NFSE');
    if (!linhas.length) return;
    const docs = [...new Set(linhas.map((l) => nfComSufF(l.numero_cte)).filter((d) => d && d !== '-F'))];
    if (docs.length) docPorFatura.set(String(id), { total: linhas.length, docs });
  });
  if (!docPorFatura.size) return new Map();

  const todosDocs = [...new Set([...docPorFatura.values()].flatMap((v) => v.docs))];
  const [filaRows, lancRows] = await Promise.all([
    emLotes(todosDocs, 200, async (l) => { try { const { data } = await db.from('robos_fila').select('documento,miro,descartado').eq('tipo', 'NFSE').in('documento', l); return data || []; } catch { return []; } }),
    emLotes(todosDocs, 200, async (l) => { try { const { data } = await db.from('robos_lancamentos').select('documento,miro').eq('tipo', 'NFSE').in('documento', l); return data || []; } catch { return []; } }),
  ]);

  const filaAtiva = new Map();
  filaRows.forEach((f) => { if (!f.descartado && !filaAtiva.has(f.documento)) filaAtiva.set(f.documento, f); });
  const lancado = new Set(lancRows.filter((l) => l.miro).map((l) => l.documento));

  const result = new Map();
  docPorFatura.forEach((v, faturaId) => {
    let enviadas = 0; let lancadas = 0;
    v.docs.forEach((doc) => {
      if (lancado.has(doc) || filaAtiva.get(doc)?.miro) { lancadas += 1; enviadas += 1; }
      else if (filaAtiva.has(doc)) { enviadas += 1; }
    });
    result.set(faturaId, { total: v.total, enviadas, lancadas });
  });
  return result;
}

function paginaFatura({ transportadora, fatura, resumo, aud, extras, base, nfse, resultadosCte = null }) {
  const total = resumo?.total || 0; const lancados = resumo?.lancados || 0;
  const temNfse = Number(resumo?.nfse || 0) > 0;
  const temCte = total > 0 || !temNfse;
  const corpo = `
  <div class="sec" style="padding-bottom:0"><a href="${base}">← Voltar para as faturas</a></div>
  <div class="resumo">
    <div class="card"><small>Fatura</small><strong>${esc(fatura.numero_fatura || '-')}</strong></div>
    <div class="card"><small>Emissão / vencimento</small><strong>${esc(dataBr(fatura.data_emissao))} · ${esc(dataBr(fatura.data_vencimento))}</strong></div>
    <div class="card"><small>Valor</small><strong>${esc(dinheiro(fatura.valor_fatura))}</strong></div>
    ${temCte
    ? `<div class="card"><small>CT-es lançados no SAP</small><strong id="lancadosTxt" style="color:${total - lancados ? '#b91c1c' : '#065f46'}">${lancados} de ${total}</strong></div>`
    : `<div class="card"><small>NFS-e na fatura</small><strong>${resumo.nfse}</strong></div>`}
  </div>
  ${blocoAuditoria(fatura, aud, base, resultadosCte)}
  ${temNfse ? secaoNfse(fatura, nfse) : ''}
  ${temCte ? `<div class="sec"><h2>CT-es da fatura</h2>
    <label style="display:inline-flex;gap:6px;align-items:center;font-size:13px;margin:0 0 8px"><input type="checkbox" id="soFaltam" onchange="var s=this.checked;document.querySelectorAll('#corpoCtes tr').forEach(function(tr){tr.style.display=s&&tr.getAttribute('data-lancado')==='1'?'none':''})"> Mostrar só os que faltam lançar</label>
    <div class="tw"><table><thead><tr><th>CT-e</th><th class="num">Valor</th><th>SAP</th><th>Andamento</th></tr></thead><tbody id="corpoCtes">${htmlCtes(resumo, extras)}</tbody></table></div>
  </div>
  <div class="sec"><h2>Importar XMLs dos CT-es</h2>
    <div class="upload">
      <p style="margin:0 0 8px;font-size:13px;line-height:1.5">Envie o <b>arquivo original</b> autorizado (cteProc), sem abrir e salvar de novo: qualquer alteração invalida a assinatura digital.
      CT-e já lançado fica <b>OK</b>; o que falta lançar segue para o OMS e para a fila de lançamento no SAP. Só são aceitos CT-es emitidos pelos CNPJs da sua transportadora e que constam nesta fatura.
      Pode mandar o <b>.zip</b> baixado: os XMLs de dentro são enviados um a um, sem alteração. Até 1 MB por XML; muitos arquivos são enviados em grupos automaticamente.</p>
      <form id="frmXml" data-fatura="${esc(fatura.id)}">
        <label class="small" for="enviadoPor">Quem está enviando (nome e e-mail) *</label>
        <input type="text" id="enviadoPor" placeholder="Nome — email@transportadora.com.br" maxlength="200" required>
        <label class="small" for="arquivos">Arquivos XML</label>
        <input type="file" id="arquivos" accept=".xml,.zip,text/xml,application/xml,application/zip" multiple>
        <p><button type="submit" class="btn verde" id="btnXml">Enviar XMLs</button></p>
      </form>
      <div id="msgXml"></div><div id="resXml"></div>
    </div>
  </div>
  <script>${SCRIPT_UPLOAD}</script>` : ''}
  ${SCRIPT_DET}`;
  return layout(`Fatura ${fatura.numero_fatura} — ${transportadora.nome}`, corpo, `<p>${esc(transportadora.nome)}</p><p>Fatura ${esc(fatura.numero_fatura || '-')}</p>`);
}

// ---------------------------------------------------------------- ações
let omsCache = null;
function clienteOms() { if (!omsCache) omsCache = criarClienteOms(lerConfigOms()); return omsCache; }

// Grava o CT-e lido do XML na base (realizado_local_ctes), como importarCteXmlNaBase do app, SEM o cruzamento
// com o Tracking (fica para o auditor: "Atualizar da base"). Colunas ausentes na tabela são descartadas.
async function gravarNaBase(db, cte, canal) {
  const { arquivo, ...campos } = cte;
  const canalOk = /^(ATACADO|B2C|AMBOS)$/i.test(String(canal || '')) ? String(canal).toUpperCase() : undefined;
  let linha = { ...campos, canal: canalOk, canal_original: canalOk, arquivo_origem: `XML ${arquivo || cte.chave_cte} (portal antecipação)`, ibge_ok: Boolean(cte.ibge_origem && cte.ibge_destino), updated_at: new Date().toISOString() };
  linha = Object.fromEntries(Object.entries(linha).filter(([, v]) => v !== undefined && v !== '' && v !== null));
  for (let t = 0; t < 10; t += 1) {
    // eslint-disable-next-line no-await-in-loop
    const { error } = await db.from('realizado_local_ctes').upsert([linha], { onConflict: 'chave_cte' });
    if (!error) return;
    const coluna = String(error.message || '').match(/'([^']+)' column/)?.[1];
    if (!coluna || !(coluna in linha)) throw new Error(error.message);
    delete linha[coluna];
  }
}

async function processarXmls(db, { fatura, transportadora, raizes, arquivos, enviadoPor }) {
  const gruposRaiz = gruposRaizDe(raizes);
  const resumo = (await carregarResumoCtesFaturasCore({ client: db, faturaIds: [String(fatura.id)], gruposRaiz })).get(String(fatura.id));
  const itens = resumo?.itens || [];

  // 1) decisão por arquivo (nada de rede ainda)
  const resultados = arquivos.map((a) => {
    const nome = limpar(a?.nome, 200) || 'arquivo.xml';
    const b64 = String(a?.xml || '').trim();
    if (!b64 || !base64Valido(b64)) return { nome, decisao: 'RECUSADO', motivo: 'Arquivo vazio ou corrompido.' };
    if (bytesBase64(b64) > LIMITE_BYTES_XML) return { nome, decisao: 'RECUSADO', motivo: 'Arquivo acima de 1 MB.' };
    const texto = textoDoXmlBase64(b64);
    const chave = chaveDoXml(texto);
    const d = decidirXml({ chave, raizes, itens, omsInvoiceId: fatura.oms_invoice_id });
    let cte = null;
    try { cte = lerCteXml(texto, nome, { DOMParser: ParserEstrito }); } catch { cte = null; } // evento de cancelamento etc.
    return { nome, b64, chave, cte, temProtocolo: /protCTe/.test(texto), numero_cte: d.partes?.numero_cte || cte?.numero_cte || '', ...d };
  });

  // 2) OMS: só os não lançados, com Id do OMS. Falha do OMS vale só para o grupo (nunca derruba a página).
  const paraOms = resultados.filter((r) => r.decisao === 'ENVIAR_OMS');
  if (paraOms.length) {
    let oms = null;
    try { oms = clienteOms(); } catch (e) { paraOms.forEach((r) => Object.assign(r, { aceito: false, rotulo: 'Erro no envio ao OMS', code: 'OMS_INDISPONIVEL', message: e.message })); }
    if (oms) {
      let inicio = 0;
      for (const grupo of dividirXmls(paraOms.map((r) => r.b64))) {
        const itensGrupo = paraOms.slice(inicio, inicio + grupo.length);
        inicio += grupo.length;
        try {
          // eslint-disable-next-line no-await-in-loop
          const r = await oms.enviarCtes({ requestId: randomUUID(), invoiceId: String(fatura.oms_invoice_id).trim(), ctes: grupo.map((xml) => ({ xml })) });
          itensGrupo.forEach((it, i) => {
            const c = (r.ctes || []).find((y) => y.index === i) || {};
            const s = situacaoRetornoOms(c.status);
            Object.assign(it, { aceito: s.aceito, rotulo: s.rotulo, status_oms: c.status || 'erro', code: c.code || null, message: c.message || null });
          });
        } catch (e) {
          const code = e instanceof OmsError ? e.code : 'ERRO';
          itensGrupo.forEach((it) => Object.assign(it, { aceito: false, rotulo: 'Erro no envio ao OMS', status_oms: 'erro', code, message: e.message }));
        }
      }
    }
  }

  const agora = new Date().toISOString();
  const avisos = [];
  const aceitos = resultados.filter((r) => r.decisao === 'ENVIAR_OMS' && r.aceito);

  // 3) fila do robô de partidas (mesmo registro de registrarChavesParaReprocessar)
  if (aceitos.length) {
    const linhas = [...new Map(aceitos.map((r) => [r.chave, r])).values()].map((r) => ({
      chave_cte: r.chave, cnpj_emitente: r.partes.cnpj_emitente, serie_cte: r.partes.serie_cte, numero_cte: r.partes.numero_cte,
      oms_invoice_id: String(fatura.oms_invoice_id), numero_fatura: fatura.numero_fatura || null, status: 'PENDENTE', tentativas: 0, motivo: null,
      criado_por: criadoPorPortal(transportadora.nome), atualizado_em: agora,
    }));
    const { error } = await db.from('sap_reprocessar_chaves').upsert(linhas, { onConflict: 'chave_cte' });
    if (error) avisos.push(`Fila do robô: ${error.message}`);
  }

  // 4) XML original guardado (mesmo registro de montarRegistroXml/guardarXmlsOriginais); enviado_oms_em nos aceitos
  const guardar = resultados.filter((r) => r.cte && r.decisao !== 'RECUSADO');
  if (guardar.length) {
    const registros = [...new Map(guardar.map((r) => [r.cte.chave_cte, r])).values()].map((r) => ({
      chave_cte: r.cte.chave_cte, numero_cte: String(r.cte.numero_cte || ''), serie_cte: String(r.cte.serie_cte || ''), cnpj_emissor: digitos(r.cte.cnpj_transportadora),
      tem_protocolo: r.temProtocolo, nome_arquivo: r.nome, tamanho_bytes: bytesBase64(r.b64), xml_base64: r.b64, updated_at: agora,
      ...(r.decisao === 'ENVIAR_OMS' && r.aceito ? { enviado_oms_em: agora } : {}),
    }));
    for (let i = 0; i < registros.length; i += 50) {
      // eslint-disable-next-line no-await-in-loop
      const { error } = await db.from('cte_xml_originais').upsert(registros.slice(i, i + 50), { onConflict: 'chave_cte' });
      if (error) { avisos.push(`XML original não guardado: ${error.message}`); break; }
    }
  }

  // 5) base de CT-es: só o que ainda não está em realizado_local_ctes; e chave na linha da fatura sem chave
  const importados = [];
  const comCte = guardar.filter((r) => r.decisao !== 'RECUSADO');
  if (comCte.length) {
    const chaves = [...new Set(comCte.map((r) => r.cte.chave_cte))];
    const naBase = new Set();
    try {
      const { data } = await db.from('realizado_local_ctes').select('chave_cte').in('chave_cte', chaves);
      (data || []).forEach((x) => naBase.add(digitos(x.chave_cte)));
    } catch { /* sem conferir: tenta gravar (upsert não duplica) */ }
    let detalhes = [];
    try { detalhes = (await db.from('fatura_detalhes').select('id,chave_cte,numero_cte,canal,excluido_da_versao').eq('fatura_id', fatura.id)).data || []; } catch { detalhes = []; }
    for (const r of comCte) {
      const linha = detalhes.find((d) => digitos(d.chave_cte) === r.cte.chave_cte)
        || detalhes.find((d) => digitos(d.chave_cte).length !== 44 && semZeros(d.numero_cte) && semZeros(d.numero_cte) === semZeros(r.cte.numero_cte));
      if (!naBase.has(r.cte.chave_cte)) {
        try {
          // eslint-disable-next-line no-await-in-loop
          await gravarNaBase(db, r.cte, linha?.canal || fatura.canal);
          naBase.add(r.cte.chave_cte);
          importados.push(r.cte.numero_cte || r.cte.chave_cte);
        } catch (e) { avisos.push(`CT-e ${r.cte.numero_cte} não importado na base: ${e.message}`); }
      }
      if (linha && digitos(linha.chave_cte).length !== 44) {
        // eslint-disable-next-line no-await-in-loop
        const { error } = await db.from('fatura_detalhes').update({ chave_cte: r.cte.chave_cte }).eq('id', linha.id);
        if (!error) linha.chave_cte = r.cte.chave_cte;
      }
    }
  }

  // 6) histórico da fatura
  const c = contarResultados(resultados);
  const recusados = resultados.filter((r) => r.decisao === 'RECUSADO' || (r.decisao === 'ENVIAR_OMS' && !r.aceito));
  const descricao = `Transportadora enviou ${c.enviados} XML(s) pelo painel de antecipação (${enviadoPor}): ${c.aceitos} aceito(s) no OMS e na fila do robô, `
    + `${c.jaLancados} já lançado(s), ${c.guardados} guardado(s) sem envio (fatura sem Id do OMS), ${c.recusados} recusado(s)`
    + `${recusados.length ? ` [${recusados.slice(0, 20).map((r) => `${r.numero_cte || r.nome}: ${r.code || r.motivo || r.rotulo}`).join('; ')}]` : ''}.`
    + `${importados.length ? ` ${importados.length} CT-e(s) importado(s) na base sem cruzar com o Tracking: use "Atualizar da base" na fatura.` : ''}`;
  await db.from('auditoria_fatura_historico').insert({
    fatura_id: fatura.id, created_at: agora, acao: ACAO_HISTORICO_XML_PORTAL, descricao: descricao.slice(0, 4000), usuario_nome: enviadoPor,
    metadata: { origem: 'portal_antecipacao', transportadora: transportadora.nome, ...c, importados_base: importados.length, chaves_aceitas: aceitos.map((r) => r.chave) },
  }).then(({ error }) => { if (error) avisos.push(`Histórico: ${error.message}`); });

  // 7) resumo atualizado ("X de Y") + linhas dos CT-es com OMS / fila do robô
  const novo = (await carregarResumoCtesFaturasCore({ client: db, faturaIds: [String(fatura.id)], gruposRaiz })).get(String(fatura.id));
  const extras = await extrasCtes(db, novo);
  return {
    ok: true,
    resultados: resultados.map(({ nome, decisao, motivo, aceito, rotulo, code, message, numero_cte }) => ({ nome, decisao, motivo, aceito, rotulo, code, message, numero_cte })),
    contagem: c, avisos,
    lancadosTexto: `${novo?.lancados || 0} de ${novo?.total || 0}`,
    htmlCtes: htmlCtes(novo, extras),
  };
}

// ---------------------------------------------------------------- handler
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  const { token } = req.query || {};

  let db;
  try { db = getClient(); } catch (e) { return enviarHtml(res, 500, paginaErro('Painel indisponível', e.message)); }

  try {
    const modoAcesso = token === 'acesso';
    let ctx;
    if (modoAcesso) {
      const q0 = req.query || {};
      const cookies = req.headers?.cookie || '';
      if (req.method === 'GET' && q0.sair) {
        await sair(db, cookies);
        res.setHeader('Set-Cookie', cookieSair());
        res.statusCode = 303; res.setHeader('Location', '/api/portal-antecipacao/acesso'); return res.end();
      }
      if (req.method === 'POST') {
        const corpoLogin = corpoJson(req);
        if (corpoLogin.acao === 'login') {
          const ip = String(req.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
          const r = await entrar(db, { login: corpoLogin.login, senha: corpoLogin.senha, ip });
          if (!r.ok) return enviarHtml(res, 401, paginaLogin(r.motivo));
          res.setHeader('Set-Cookie', cookieSessao(r.sessao));
          res.statusCode = 303; res.setHeader('Location', '/api/portal-antecipacao/acesso'); return res.end();
        }
      }
      const sessao = await sessaoAtual(db, cookies);
      if (!sessao) {
        if (req.method === 'POST') return enviarJson(res, 401, { ok: false, erro: 'Sua sessão terminou. Recarregue a página e entre de novo.' });
        return enviarHtml(res, 200, paginaLogin());
      }
      ctx = await carregarTransportadora(db, sessao.usuario.transportadora_id);
    } else {
      ctx = await carregarContexto(db, token);
    }
    if (ctx.erro) {
      if (req.method === 'POST') return enviarJson(res, 403, { ok: false, erro: ctx.erro[1] });
      return enviarHtml(res, 404, paginaErro(ctx.erro[0], ctx.erro[1]));
    }
    const { tok, transportadora, raizes } = ctx;
    const base = modoAcesso ? '/api/portal-antecipacao/acesso' : `/api/portal-antecipacao/${encodeURIComponent(token)}`;
    // Com login, as páginas ganham o botão Sair no topo.
    const pagina = (html) => (modoAcesso ? html.replace('<!--SAIR-->', ' <a class="btn" href="?sair=1">Sair</a>') : html);


    if (req.method === 'GET') {
      const q = req.query || {};
      if (q.laudo) {
        const fatura = await carregarFaturaDoGrupo(db, String(q.laudo), raizes);
        if (!fatura) return enviarHtml(res, 404, paginaErro('Fatura não encontrada', 'Esta fatura não pertence à sua transportadora.'));
        // Só o laudo enviado à transportadora (o painel não gera link de laudo).
        if (!laudoEnviado(fatura)) return enviarHtml(res, 404, paginaErro('Aguardando auditoria', 'O laudo desta fatura ainda não foi enviado. Quando for, ele aparece no painel para você responder.'));
        res.statusCode = 302;
        res.setHeader('Location', `/api/portal-fatura/${encodeURIComponent(fatura.confirmacao_transportador_token)}`);
        return res.end();
      }

      const agora = new Date().toISOString();
      if (tok) db.from('transportadora_portal_antecipacao_tokens').update({ acessos: Number(tok.acessos || 0) + 1, ultimo_acesso_em: agora }).eq('id', tok.id).then(() => {}, () => {});
      const gruposRaiz = gruposRaizDe(raizes);

      if (q.fatura) {
        const fatura = await carregarFaturaDoGrupo(db, String(q.fatura), raizes);
        if (!fatura) return enviarHtml(res, 404, paginaErro('Fatura não encontrada', 'Esta fatura não pertence à sua transportadora.'));
        const [resumos, aud] = await Promise.all([
          carregarResumoCtesFaturasCore({ client: db, faturaIds: [String(fatura.id)], gruposRaiz }),
          carregarAuditoria(db, [String(fatura.id)]),
        ]);
        const resumo = resumos.get(String(fatura.id));
        const divsCte = (aud.div.get(String(fatura.id)) || []).filter((d) => d.chave);
        const resultadosCte = await (async () => {
          if (!divsCte.length) return null;
          const chaves = divsCte.map((d) => String(d.chave));
          const { data } = await db.from('auditoria_cte_resultados').select('*').in('chave_cte', chaves);
          if (!data?.length) return null;
          const m = new Map();
          data.forEach((r) => {
            try {
              const resultado = { ...r, detalhes_calculo: typeof r.detalhes_calculo === 'string' ? JSON.parse(r.detalhes_calculo) : (r.detalhes_calculo || {}) };
              m.set(String(r.chave_cte), montarTrilhaCalculo({ resultado }));
            } catch {}
          });
          return m.size ? m : null;
        })();
        const [extras, nfse] = await Promise.all([extrasCtes(db, resumo), situacoesNfse(db, resumo, raizes)]);
        return enviarHtml(res, 200, pagina(paginaFatura({ transportadora, fatura, resumo, aud, extras, base, nfse, resultadosCte })));
      }

      const faturas = (await carregarFaturasDoGrupo(db, raizes)).filter((f) => candidataPortal(f));
      const ids = faturas.map((f) => String(f.id));
      const [resumos, aud] = await Promise.all([
        carregarResumoCtesFaturasCore({ client: db, faturaIds: ids, gruposRaiz }),
        carregarAuditoria(db, ids),
      ]);
      const blocos = classificarFaturasPortal(faturas, resumos);
      const nfseStatuses = blocos.nfse.length ? await carregarStatusNfseLista(db, resumos, blocos.nfse.map((f) => String(f.id))) : new Map();
      return enviarHtml(res, 200, pagina(paginaLista({ transportadora, blocos, resumos, aud, base, aba: String(q.aba || ''), nfseStatuses })));
    }

    if (req.method === 'POST') {
      if (Number(req.headers?.['content-length'] || 0) > LIMITE_CORPO_BYTES) return enviarJson(res, 413, { ok: false, erro: 'Envio grande demais: mande menos arquivos por vez.' });
      const corpo = corpoJson(req);
      if (!['xmls', 'nfse'].includes(corpo.acao)) return enviarJson(res, 400, { ok: false, erro: 'Ação desconhecida.' });
      const enviadoPor = limpar(corpo.enviadoPor, 200);
      if (enviadoPor.length < 3) return enviarJson(res, 400, { ok: false, erro: 'Informe quem está enviando (nome e e-mail).' });
      if (corpo.acao === 'nfse') {
        // Reconfere a dona da fatura em TODO POST (o id vem do navegador).
        const fatura = await carregarFaturaDoGrupo(db, String(corpo.faturaId || ''), raizes);
        if (!fatura) return enviarJson(res, 403, { ok: false, erro: 'Esta fatura não pertence à sua transportadora.' });
        const resumo = (await carregarResumoCtesFaturasCore({ client: db, faturaIds: [String(fatura.id)], gruposRaiz: gruposRaizDe(raizes) })).get(String(fatura.id));
        return enviarJson(res, 200, await processarNfsePdf(db, { fatura, transportadora, raizes, resumo, arquivo: corpo.arquivo, enviadoPor }));
      }
      const arquivos = Array.isArray(corpo.arquivos) ? corpo.arquivos : [];
      if (!arquivos.length) return enviarJson(res, 400, { ok: false, erro: 'Nenhum arquivo enviado.' });
      if (arquivos.length > LIMITE_ARQUIVOS_POR_CHAMADA) return enviarJson(res, 400, { ok: false, erro: `No máximo ${LIMITE_ARQUIVOS_POR_CHAMADA} arquivos por envio.` });
      // Reconfere a dona da fatura em TODO POST (o id vem do navegador).
      const fatura = await carregarFaturaDoGrupo(db, String(corpo.faturaId || ''), raizes);
      if (!fatura) return enviarJson(res, 403, { ok: false, erro: 'Esta fatura não pertence à sua transportadora.' });
      return enviarJson(res, 200, await processarXmls(db, { fatura, transportadora, raizes, arquivos, enviadoPor }));
    }

    return enviarHtml(res, 405, paginaErro('Método não permitido', 'Use o link recebido.'));
  } catch (e) {
    console.error('[portal-antecipacao]', e?.message);
    if (req.method === 'POST') return enviarJson(res, 500, { ok: false, erro: e?.message || 'Falha inesperada.' });
    return enviarHtml(res, 500, paginaErro('Erro ao carregar o painel', e?.message || 'Tente novamente mais tarde.'));
  }
}
