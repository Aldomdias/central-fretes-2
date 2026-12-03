// Regras puras do Painel de antecipação da transportadora (api/portal-antecipacao/[token].js).
// Sem acesso a banco: tudo aqui é testável em node (test/portalAntecipacao.test.js).
// Imports com extensão: roda na função serverless.
import { obterRaizCnpj } from './cnpj.js';
import { partesDaChave } from './chaveCteXml.js';
import { aptaAntecipacao, enviadaAntecipacao, faturaAntecipada, situacaoAuditoria, situacaoPagamento, tipoDocumentoFatura } from './diagnosticoFaturas.js';
import { omsInvoiceIdValido } from './omsEnvioPuro.js';

export const ACAO_HISTORICO_XML_PORTAL = 'XML_PORTAL_ANTECIPACAO';
export const PREFIXO_CRIADO_POR_PORTAL = 'Portal antecipação';
export const LIMITE_ARQUIVOS_POR_CHAMADA = 50;
export const LIMITE_BYTES_XML = 1024 * 1024;

const digitos = (v) => String(v || '').replace(/\D/g, '');
const semZeros = (v) => digitos(v).replace(/^0+/, '');

export const criadoPorPortal = (transportadora) => `${PREFIXO_CRIADO_POR_PORTAL} – ${String(transportadora || '').trim() || 'transportadora'}`;
export const ehCriadoPeloPortal = (criadoPor) => String(criadoPor || '').startsWith(PREFIXO_CRIADO_POR_PORTAL);

// A fatura é da transportadora do token? Só pela raiz do CNPJ da fatura contra o grupo de raízes do cadastro.
export function faturaDoGrupo(fatura, raizes) {
  const raiz = obterRaizCnpj(fatura?.cnpj_transportadora);
  return /^\d{8}$/.test(raiz) && !/^0+$/.test(raiz) && raizes instanceof Set && raizes.has(raiz);
}

// Emitente do XML (posições 7-20 da chave) tem que ser do grupo da transportadora do token.
export function validarEmitenteXml(chave, raizes) {
  const partes = partesDaChave(chave);
  if (!partes) return { ok: false, motivo: 'Chave do CT-e não encontrada no XML (não é um CT-e ou o arquivo está incompleto).' };
  const raiz = partes.cnpj_emitente.slice(0, 8);
  if (!(raizes instanceof Set) || !raizes.has(raiz)) {
    return { ok: false, partes, motivo: `O emitente do CT-e (CNPJ ${partes.cnpj_emitente}) não pertence a esta transportadora.` };
  }
  return { ok: true, partes };
}

// Item do resumo da fatura (resumirCtesFatura().itens) que corresponde ao CT-e da chave: pela chave; se a linha
// não tem chave, pelo número (e série quando houver), dentro do mesmo grupo de raízes do emitente.
export function itemDaFaturaParaChave(itens = [], chave) {
  const c = digitos(chave);
  const partes = partesDaChave(c);
  if (!partes) return null;
  const porChave = itens.find((i) => digitos(i.chave_cte) === c);
  if (porChave) return porChave;
  return itens.find((i) => digitos(i.chave_cte).length !== 44
    && semZeros(i.numero_cte) === semZeros(partes.numero_cte)
    && (!digitos(i.serie_cte) || String(Number(digitos(i.serie_cte))) === partes.serie_cte)) || null;
}

/**
 * Decisão por XML enviado pela transportadora:
 *  RECUSADO   — chave ausente, emitente fora do grupo ou CT-e que não consta na fatura;
 *  JA_LANCADO — CT-e já tem partida no SAP: "Já lançado — OK", não vai ao OMS;
 *  ENVIAR_OMS — não lançado e a fatura tem Id do OMS;
 *  GUARDAR    — não lançado, fatura sem Id do OMS: guarda o XML, a auditoria envia depois.
 */
export function decidirXml({ chave, raizes, itens = [], omsInvoiceId = '' }) {
  const emitente = validarEmitenteXml(chave, raizes);
  if (!emitente.ok) return { decisao: 'RECUSADO', motivo: emitente.motivo, partes: emitente.partes || null, item: null };
  const item = itemDaFaturaParaChave(itens, chave);
  if (!item) return { decisao: 'RECUSADO', motivo: `O CT-e ${emitente.partes.numero_cte} não consta nesta fatura.`, partes: emitente.partes, item: null };
  if (item.situacao === 'NFSE') return { decisao: 'RECUSADO', motivo: 'A linha desta fatura é nota fiscal de serviço (NFS-e), não CT-e.', partes: emitente.partes, item };
  if (item.situacao === 'COM_PARTIDA') return { decisao: 'JA_LANCADO', motivo: 'Já lançado no SAP — OK', partes: emitente.partes, item };
  if (!omsInvoiceIdValido(omsInvoiceId)) return { decisao: 'GUARDAR', motivo: 'Guardado: a fatura ainda não está no OMS, a auditoria envia.', partes: emitente.partes, item };
  return { decisao: 'ENVIAR_OMS', motivo: '', partes: emitente.partes, item };
}

// Resultado do OMS por XML (ctes[].status) → situação para a transportadora.
export function situacaoRetornoOms(status) {
  if (status === 'queued') return { aceito: true, rotulo: 'Enviado ao OMS — na fila' };
  if (status === 'alreadyExists') return { aceito: true, rotulo: 'OMS já tem — OK' };
  if (status === 'rejected') return { aceito: false, rotulo: 'Recusado pelo OMS' };
  return { aceito: false, rotulo: 'Erro no envio ao OMS' };
}

// Contagem do envio para o histórico da fatura.
export function contarResultados(resultados = []) {
  const c = { enviados: resultados.length, aceitos: 0, jaLancados: 0, guardados: 0, recusados: 0 };
  resultados.forEach((r) => {
    if (r.decisao === 'JA_LANCADO') c.jaLancados += 1;
    else if (r.decisao === 'GUARDAR') c.guardados += 1;
    else if (r.decisao === 'ENVIAR_OMS' && r.aceito) c.aceitos += 1;
    else c.recusados += 1;
  });
  return c;
}

// Separa as faturas da transportadora nos blocos do painel (mesmas regras dos cards do Diagnóstico).
// nfse: faturas em aberto com nota fiscal de serviço (só NFS-e ou mista), onde a transportadora envia o PDF das notas.
export function classificarFaturasPortal(faturas = [], resumos = new Map(), referencia = new Date()) {
  const aptas = []; const enviadas = []; const antecipadas = []; const nfse = [];
  faturas.forEach((f) => {
    if (['CANCELADA', 'SUBSTITUIDA'].includes(f.status)) return;
    const resumo = resumos.get(String(f.id));
    // NFS-e: só as disponíveis (não enviadas para antecipação nem já antecipadas).
    if (situacaoPagamento(f) === 'ABERTA' && Number(resumo?.nfse || 0) > 0 && !f.antecipacao_enviada && !faturaAntecipada(f)) nfse.push(f);
    if (aptaAntecipacao(f, referencia) && tipoDocumentoFatura(resumo) === 'CTE') aptas.push(f);
    else if (enviadaAntecipacao(f)) enviadas.push(f);
    else if (faturaAntecipada(f)) antecipadas.push(f);
  });
  const porVencimento = (a, b) => String(a.data_vencimento || '').localeCompare(String(b.data_vencimento || ''));
  return { aptas: aptas.sort(porVencimento), enviadas: enviadas.sort(porVencimento), antecipadas: antecipadas.sort(porVencimento), nfse: nfse.sort(porVencimento) };
}

// Pré-filtro (sem resumo de CT-es): só as faturas disponíveis (em aberto, não enviadas para antecipação nem já
// antecipadas) entram em algum bloco — e só elas passam pela consulta das partidas no SAP.
export const candidataPortal = (f) => Boolean(f) && situacaoPagamento(f) === 'ABERTA' && !f.antecipacao_enviada && !faturaAntecipada(f);

export const ROTULO_PARTIDA = { COM_PARTIDA: 'Lançado ✓', SEM_PARTIDA: 'Falta lançar', ESTORNADO: 'Falta lançar (estornado)', NFSE: 'NFS-e' };
export const ROTULO_FILA_ROBO = { PENDENTE: 'na fila do robô de partidas', ESCRITURADO: 'escriturado no SAP', SEM_PARTIDA: 'robô não achou a partida' };
export const ROTULO_CONFIRMACAO = { ENVIADO: 'Aguardando sua resposta', APROVADO: 'Confirmada', CONTESTADO: 'Contestada' };
export const ROTULO_AUDITORIA = {
  LIBERADA: 'Liberada', GESTAO: 'Em aprovação interna', FORNECEDOR: 'Aguardando transportadora', AUDITADA: 'Auditada',
  VERIFICANDO: 'Em conferência', PARCIAL: 'Auditoria parcial', NAO_AUDITADA: 'Não auditada', CANCELADA: 'Cancelada',
};

// Decodifica o Base64 do XML para texto (só para ler chave/dados; o Base64 original segue intacto para o OMS).
export function textoDoXmlBase64(b64) {
  const buf = Buffer.from(String(b64 || ''), 'base64');
  const cabecalho = buf.subarray(0, 200).toString('latin1');
  return /encoding\s*=\s*["']ISO-8859-1["']/i.test(cabecalho) ? buf.toString('latin1') : buf.toString('utf8');
}

export const base64Valido = (b64) => /^[A-Za-z0-9+/]+={0,2}$/.test(String(b64 || ''));
export const bytesBase64 = (b64) => {
  const s = String(b64 || '');
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((s.length * 3) / 4) - pad);
};

// ---- Auditoria no portal: a transportadora só vê/responde o laudo que foi ENVIADO a ela ----
// Laudo enviado = o app gerou o link de confirmação da fatura (status ENVIADO) ou ela já respondeu.
export const STATUS_LAUDO_ENVIADO = new Set(['ENVIADO', 'APROVADO', 'CONTESTADO']);
export const laudoEnviado = (f) => STATUS_LAUDO_ENVIADO.has(String(f?.confirmacao_transportador_status || '').toUpperCase())
  && Boolean(f?.confirmacao_transportador_token);

// RESPONDER (laudo enviado, sem resposta), APROVADO / CONTESTADO (respondido), CONCLUIDA (liberada sem laudo
// para responder) ou AGUARDANDO (ainda em auditoria: nada para responder).
export function auditoriaPortal(f) {
  if (laudoEnviado(f)) {
    const st = String(f.confirmacao_transportador_status).toUpperCase();
    return st === 'ENVIADO' ? 'RESPONDER' : st;
  }
  return situacaoAuditoria(f) === 'LIBERADA' ? 'CONCLUIDA' : 'AGUARDANDO';
}
export const ROTULO_AUDITORIA_PORTAL = {
  RESPONDER: 'Laudo enviado — aguardando sua resposta',
  APROVADO: 'Laudo confirmado',
  CONTESTADO: 'Laudo contestado',
  CONCLUIDA: 'Auditoria concluída',
  AGUARDANDO: 'Aguardando auditoria',
};
