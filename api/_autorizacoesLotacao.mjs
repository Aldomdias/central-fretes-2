/**
 * Regras puras da API de autorizacoes de Lotacao (sem I/O), para testar sem Supabase.
 * Espelham a tela "Autorizacoes de transporte - Lotacao": valor autorizado > 0 para
 * autorizar e justificativa obrigatoria para autorizar ou recusar.
 */
import { timingSafeEqual } from 'node:crypto';

export const CANAL = 'LOTACAO';
export const MAX_DECISOES_POR_CHAMADA = 100;

const num = (v) => Number(v || 0) || 0;
const arred = (v) => Math.round((num(v) + Number.EPSILON) * 100) / 100;

export function chaveValida(recebida, esperada) {
  if (!esperada || !recebida) return false;
  const a = Buffer.from(String(recebida));
  const b = Buffer.from(String(esperada));
  return a.length === b.length && timingSafeEqual(a, b);
}

// Valor em numero ou texto (aceita "1.234,56" e "1234.56").
export function parseValor(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let t = String(v).replace(/R\$/gi, '').replace(/\s/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

// Linha da tabela -> payload enviado ao parceiro (as colunas da tela).
export function montarItem(row = {}) {
  const nf = num(row.valor_nf);
  const atual = num(row.valor_calculado);
  const adicional = num(row.valor_divergente);
  const cte = num(row.valor_cte);
  const comAdicional = atual > 0 ? atual + adicional : cte;
  const pct = (v) => (nf > 0 ? arred((v / nf) * 100) : null);
  return {
    id: row.id,
    status: row.status,
    chave_cte: row.chave_cte || null,
    chave_nfe: row.chave_nfe || null,
    numero_pedido: row.numero_pedido || null,
    transportadora: row.transportadora || null,
    origem: row.cidade_origem || null,
    destino: row.cidade_destino || null,
    valor_nf: arred(nf),
    valor_cte: arred(cte),
    frete_atual: arred(atual),
    percentual_nf_atual: atual > 0 ? pct(atual) : null,
    adicional: arred(adicional),
    frete_com_adicional: arred(comAdicional),
    percentual_nf_com_adicional: pct(comAdicional),
    observacao_auditoria: row.observacao_auditoria || null,
    valor_sugerido: arred(adicional),
    enviado_em: row.enviado_em || null,
    decisao: row.status === 'PENDENTE' ? null : {
      valor_autorizado: arred(row.valor_autorizado),
      justificativa: row.observacao_gestor || null,
      decidido_por: row.decidido_por || null,
      decidido_em: row.decidido_em || null,
    },
  };
}

// Valida uma decisao recebida; devolve { ok, erro, decisao }.
export function validarDecisao(d = {}, { sistema = 'API' } = {}) {
  const id = String(d.id || '').trim();
  if (!id) return { ok: false, erro: 'Informe o id da autorizacao.' };
  const texto = String(d.decisao || '').toUpperCase().trim();
  const autorizar = ['AUTORIZAR', 'AUTORIZADA', 'APROVAR', 'APROVADA', 'OK'].includes(texto);
  const recusar = ['RECUSAR', 'RECUSADA', 'REPROVAR', 'REPROVADA'].includes(texto);
  if (!autorizar && !recusar) return { ok: false, id, erro: 'decisao deve ser AUTORIZAR ou RECUSAR.' };
  const justificativa = String(d.justificativa || '').trim();
  if (!justificativa) return { ok: false, id, erro: 'Justificativa obrigatoria.' };
  let valor = 0;
  if (autorizar) {
    valor = parseValor(d.valor_autorizado);
    if (!(valor > 0)) return { ok: false, id, erro: 'valor_autorizado deve ser maior que zero para autorizar.' };
    valor = arred(valor);
  }
  const quem = String(d.decidido_por || '').trim();
  return {
    ok: true,
    decisao: {
      id,
      autorizar,
      valor,
      justificativa,
      decidido_por: `${sistema}${quem ? ` - ${quem}` : ''}`,
    },
  };
}
