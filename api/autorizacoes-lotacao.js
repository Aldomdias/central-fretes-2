/**
 * Integracao: aprovacao de Lotacao pelo sistema do parceiro.
 *
 * Em vez de entrar na tela "Autorizacoes de transporte - Lotacao", a equipe
 * consulta a fila por aqui, aprova/recusa no sistema deles e devolve a decisao.
 * A decisao grava na MESMA tabela da tela (transporte_autorizacoes, canal LOTACAO),
 * entao a tela atualiza sozinha e o valor autorizado ja soma ao CT-e na fatura
 * (carregarSaldosAutorizadosPorChave) na proxima reauditoria.
 *
 * GET  /api/autorizacoes-lotacao                 -> fila PENDENTE (padrao)
 *      filtros: ?status=PENDENTE|AUTORIZADA|RECUSADA|TODAS  &transportadora=  &chave_cte=
 *               &numero_pedido=  &desde=AAAA-MM-DD (por enviado_em)  &limite=  &pagina=
 * POST /api/autorizacoes-lotacao                 -> registra decisoes
 *      { "decisoes": [ { "id", "decisao": "AUTORIZAR"|"RECUSAR",
 *                        "valor_autorizado", "justificativa", "decidido_por" } ] }
 *      (tambem aceita um unico objeto de decisao direto no corpo)
 *
 * Idempotente: so decide item PENDENTE. Reenviar a mesma decisao devolve
 * "ja_decidido" sem sobrescrever o que ja foi gravado.
 *
 * Autenticacao: header `x-api-key` = AUTORIZACOES_LOTACAO_API_KEY.
 * Sem a variavel configurada o endpoint responde 503 (nao fica aberto).
 */
import { createClient } from '@supabase/supabase-js';
import {
  CANAL, MAX_DECISOES_POR_CHAMADA, chaveValida, montarItem, validarDecisao,
} from './_autorizacoesLotacao.mjs';

const TABELA = 'transporte_autorizacoes';
const STATUS = ['PENDENTE', 'AUTORIZADA', 'RECUSADA'];
const soDigitos = (v) => String(v ?? '').replace(/\D/g, '');

function getClient() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const serviceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRole) throw new Error('Integracao indisponivel: configure SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY.');
  return createClient(url, serviceRole, { auth: { persistSession: false } });
}

async function listar(supabase, q) {
  const statusPedido = String(q.status || 'PENDENTE').toUpperCase();
  const limite = Math.min(Math.max(parseInt(q.limite, 10) || 200, 1), 500);
  const pagina = Math.max(parseInt(q.pagina, 10) || 1, 1);
  let query = supabase.from(TABELA).select('*', { count: 'exact' })
    .eq('ativo', true).eq('canal', CANAL)
    .order('enviado_em', { ascending: true }).order('id', { ascending: true })
    .range((pagina - 1) * limite, pagina * limite - 1);
  if (statusPedido !== 'TODAS') {
    if (!STATUS.includes(statusPedido)) return { http: 400, corpo: { succeeded: false, error: 'status invalido.' } };
    query = query.eq('status', statusPedido);
  }
  if (q.chave_cte) query = query.eq('chave_cte', soDigitos(q.chave_cte));
  if (q.numero_pedido) query = query.eq('numero_pedido', String(q.numero_pedido).trim());
  if (q.transportadora) query = query.ilike('transportadora', `%${String(q.transportadora).replace(/[%,()]/g, ' ').trim()}%`);
  if (q.desde && /^\d{4}-\d{2}-\d{2}/.test(q.desde)) query = query.gte('enviado_em', q.desde);
  const { data, error, count } = await query;
  if (error) return { http: 500, corpo: { succeeded: false, error: error.message } };
  return {
    http: 200,
    corpo: { succeeded: true, total: count ?? (data || []).length, pagina, limite, data: (data || []).map(montarItem), error: null },
  };
}

async function decidirUma(supabase, d) {
  // So atualiza se continua PENDENTE: protege contra decisao dupla / corrida com a tela.
  const { data, error } = await supabase.from(TABELA).update({
    status: d.autorizar ? 'AUTORIZADA' : 'RECUSADA',
    valor_autorizado: d.autorizar ? d.valor : 0,
    observacao_gestor: d.justificativa,
    decidido_por: d.decidido_por,
    decidido_em: new Date().toISOString(),
  }).eq('id', d.id).eq('canal', CANAL).eq('ativo', true).eq('status', 'PENDENTE').select('id, status').maybeSingle();
  if (error) return { id: d.id, resultado: 'erro', erro: error.message };
  if (data) return { id: d.id, resultado: d.autorizar ? 'AUTORIZADA' : 'RECUSADA' };

  const { data: atual, error: erroLeitura } = await supabase.from(TABELA)
    .select('id, status, canal, ativo').eq('id', d.id).maybeSingle();
  if (erroLeitura) return { id: d.id, resultado: 'erro', erro: erroLeitura.message };
  if (!atual || atual.canal !== CANAL || !atual.ativo) return { id: d.id, resultado: 'nao_encontrado', erro: 'Autorizacao de Lotacao nao encontrada.' };
  return { id: d.id, resultado: 'ja_decidido', status_atual: atual.status };
}

export default async function handler(req, res) {
  const esperada = process.env.AUTORIZACOES_LOTACAO_API_KEY;
  if (!esperada) return res.status(503).json({ succeeded: false, error: 'Integracao nao configurada (AUTORIZACOES_LOTACAO_API_KEY).' });
  if (!chaveValida(req.headers['x-api-key'], esperada)) {
    return res.status(401).json({ succeeded: false, error: 'x-api-key invalida ou ausente.' });
  }

  let supabase;
  try {
    supabase = getClient();
  } catch (error) {
    return res.status(500).json({ succeeded: false, error: error.message });
  }

  if (req.method === 'GET') {
    const { http, corpo } = await listar(supabase, req.query || {});
    return res.status(http).json(corpo);
  }

  if (req.method === 'POST' || req.method === 'PUT') {
    const corpo = req.body || {};
    const lista = Array.isArray(corpo.decisoes) ? corpo.decisoes : (corpo.id ? [corpo] : []);
    if (!lista.length) return res.status(400).json({ succeeded: false, error: 'Envie "decisoes": [ ... ].' });
    if (lista.length > MAX_DECISOES_POR_CHAMADA) {
      return res.status(400).json({ succeeded: false, error: `Maximo de ${MAX_DECISOES_POR_CHAMADA} decisoes por chamada.` });
    }
    const resultados = [];
    for (const bruta of lista) {
      const v = validarDecisao(bruta);
      if (!v.ok) { resultados.push({ id: v.id || bruta?.id || null, resultado: 'invalido', erro: v.erro }); continue; }
      resultados.push(await decidirUma(supabase, v.decisao));
    }
    const falhou = resultados.some((r) => ['invalido', 'erro', 'nao_encontrado'].includes(r.resultado));
    return res.status(falhou ? 207 : 200).json({ succeeded: !falhou, resultados, error: null });
  }

  res.setHeader('Allow', 'GET, POST, PUT');
  return res.status(405).json({ succeeded: false, error: 'Metodo nao permitido.' });
}
