import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';

const TABELA = 'cte_alertas_percentual';
const TABELA_CONFIG = 'cte_alerta_percentual_config';
const CONFIG_PADRAO = { limiar_percentual: 10, ativo: true, enviar_email: true, emails: '' };

function client() {
  const supabase = getSupabaseClient();
  if (!supabase || !isSupabaseConfigured()) throw new Error('Supabase não configurado.');
  return supabase;
}

export async function carregarConfigAlertaPercentual() {
  try {
    const { data, error } = await client().from(TABELA_CONFIG).select('*').eq('id', 1).maybeSingle();
    if (error) throw error;
    return { ...CONFIG_PADRAO, ...(data || {}), limiar_percentual: Number(data?.limiar_percentual ?? CONFIG_PADRAO.limiar_percentual) };
  } catch {
    return { ...CONFIG_PADRAO };
  }
}

export async function salvarConfigAlertaPercentual({ limiar_percentual, ativo, enviar_email, emails }, usuario = '') {
  const valor = Number(limiar_percentual);
  if (!Number.isFinite(valor) || valor <= 0) throw new Error('Informe um limiar maior que zero.');
  const { error } = await client().from(TABELA_CONFIG).upsert({
    id: 1,
    limiar_percentual: valor,
    ativo: Boolean(ativo),
    enviar_email: Boolean(enviar_email),
    emails: String(emails || '').trim(),
    atualizado_em: new Date().toISOString(),
    atualizado_por: usuario || null,
  });
  if (error) throw new Error(`Não foi possível salvar a configuração. Detalhe: ${error.message}`);
}

function calcPct(valorCte, valorNf) {
  const c = Number(valorCte || 0);
  const n = Number(valorNf || 0);
  if (c <= 0 || n <= 0) return null;
  return (c / n) * 100;
}

function linhaAlerta(row = {}, limiar) {
  const pct = calcPct(row.valor_cte, row.valor_nf);
  return {
    chave_cte: row.chave_cte,
    numero_cte: row.numero_cte || null,
    transportadora: row.transportadora || null,
    tomador_servico: row.tomador_servico || null,
    cnpj_transportadora: row.cnpj_transportadora || null,
    competencia: row.competencia || null,
    data_emissao: row.data_emissao ? String(row.data_emissao).slice(0, 10) : null,
    valor_cte: Number(row.valor_cte || 0),
    valor_nf: Number(row.valor_nf || 0),
    percentual_frete: pct != null ? Math.round(pct * 100) / 100 : null,
    limiar_aplicado: limiar,
    canal: row.canal || null,
    cidade_origem: row.cidade_origem || null,
    uf_origem: row.uf_origem || null,
    cidade_destino: row.cidade_destino || null,
    uf_destino: row.uf_destino || null,
    peso: row.peso != null && row.peso !== '' ? Number(row.peso) : null,
    arquivo_origem: row.arquivo_origem || null,
  };
}

/**
 * Chamado pela importação a cada lote gravado na base oficial.
 * Nunca lança erro — o alerta é acessório e não pode derrubar a importação.
 */
export async function registrarAlertasPercentuaisCte(rows = [], config = null, coletorIds = null) {
  try {
    const cfg = config || await carregarConfigAlertaPercentual();
    if (!cfg.ativo) return 0;
    const altos = rows.filter((row) => {
      if (!row?.chave_cte) return false;
      const pct = calcPct(row.valor_cte, row.valor_nf);
      return pct != null && pct >= cfg.limiar_percentual;
    });
    if (!altos.length) return 0;
    const { data, error } = await client()
      .from(TABELA)
      .upsert(altos.map((row) => linhaAlerta(row, cfg.limiar_percentual)), { onConflict: 'chave_cte', ignoreDuplicates: true })
      .select('id');
    if (error) throw error;
    if (coletorIds) (data || []).forEach((r) => coletorIds.push(r.id));
    return (data || []).length;
  } catch (error) {
    console.warn('Alerta de frete em % não registrado:', error?.message || error);
    return 0;
  }
}

export async function enviarEmailAlertasPercentuais(ids = null) {
  try {
    const resposta = await fetch('/api/alerta-cte-percentual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ids ? { ids } : {}),
    });
    const json = await resposta.json().catch(() => null);
    if (!json) {
      return { ok: false, erro: `O envio de e-mail só funciona no site publicado (Vercel); aqui no teste local a rota /api não existe (HTTP ${resposta.status}).` };
    }
    return { ok: resposta.ok, ...json };
  } catch (error) {
    return { ok: false, erro: error?.message || 'Falha ao chamar o envio de e-mail.' };
  }
}

const CHAVE_ULTIMO_ENVIO = 'central-fretes:alertas-percentual:ultimo-envio';

export function registrarUltimoEnvioAutoPercentual(dados) {
  try { localStorage.setItem(CHAVE_ULTIMO_ENVIO, JSON.stringify({ em: new Date().toISOString(), ...dados })); } catch { /* sem armazenamento */ }
}

export function lerUltimoEnvioAutoPercentual() {
  try { return JSON.parse(localStorage.getItem(CHAVE_ULTIMO_ENVIO) || 'null'); } catch { return null; }
}

export async function limparEnvioAlertasPercentuais(ids = []) {
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await client().from(TABELA).update({ email_enviado_em: null }).in('id', ids.slice(i, i + 200));
    if (error) throw new Error(`Não foi possível limpar o envio. Detalhe: ${error.message}`);
  }
}

export const LIMITE_LISTA_ALERTAS_PCT = 2000;

export async function listarAlertasPercentuais({
  status = '', limiarMinimo = 0, busca = '', email = '', canal = '', transportadora = '', dataInicio = '', dataFim = '', criadoDesde = '', tomadores = [], limite = LIMITE_LISTA_ALERTAS_PCT,
} = {}) {
  let query = client().from(TABELA).select('*').order('percentual_frete', { ascending: false }).limit(limite);
  if (status) query = query.eq('status', status);
  if (Number(limiarMinimo) > 0) query = query.gte('percentual_frete', Number(limiarMinimo));
  if (email === 'enviado') query = query.not('email_enviado_em', 'is', null);
  if (email === 'pendente') query = query.is('email_enviado_em', null);
  if (canal) query = query.eq('canal', canal);
  const termosTomador = (tomadores || []).map((t) => String(t).trim().replace(/[%,()*]/g, ' ')).filter(Boolean);
  if (termosTomador.length) query = query.or(termosTomador.map((t) => `tomador_servico.ilike.%${t}%`).join(','));
  if (transportadora.trim()) query = query.ilike('transportadora', `%${transportadora.trim().replace(/[%,]/g, ' ')}%`);
  if (dataInicio) query = query.gte('data_emissao', dataInicio);
  if (dataFim) query = query.lte('data_emissao', dataFim);
  if (criadoDesde) query = query.gte('criado_em', `${criadoDesde}T00:00:00-03:00`);
  const { data, error } = await query;
  if (error) throw new Error(`Não foi possível carregar os alertas. Detalhe: ${error.message}`);
  const termo = String(busca || '').trim().toLowerCase();
  if (!termo) return data || [];
  return (data || []).filter((a) => [a.numero_cte, a.chave_cte, a.transportadora, a.cidade_origem, a.cidade_destino]
    .some((v) => String(v || '').toLowerCase().includes(termo)));
}

export async function atualizarStatusAlertaPercentual(id, { status, observacao }, usuario = '') {
  const { error } = await client().from(TABELA).update({
    status,
    observacao: observacao ?? null,
    analisado_por: usuario || null,
    analisado_em: status === 'novo' ? null : new Date().toISOString(),
  }).eq('id', id);
  if (error) throw new Error(`Não foi possível atualizar o alerta. Detalhe: ${error.message}`);
}

export async function varrerBaseAlertasPercentuais({ limiar_percentual, dataInicio, dataFim }) {
  const supabase = client();
  const cfg = { ativo: true, limiar_percentual: Number(limiar_percentual) };
  let total = 0;
  let de = 0;
  const pagina = 1000;
  for (;;) {
    let query = supabase
      .from('realizado_local_ctes')
      .select('chave_cte,numero_cte,transportadora,tomador_servico,cnpj_transportadora,competencia,data_emissao,valor_cte,valor_nf,canal,cidade_origem,uf_origem,cidade_destino,uf_destino,peso,arquivo_origem')
      .gt('valor_nf', 0)
      .gt('valor_cte', 0)
      .order('data_emissao', { ascending: false })
      .range(de, de + pagina - 1);
    if (dataInicio) query = query.gte('data_emissao', dataInicio);
    if (dataFim) query = query.lte('data_emissao', dataFim);
    const { data, error } = await query;
    if (error) throw new Error(`Erro ao varrer a base. Detalhe: ${error.message}`);
    if (!data?.length) break;
    total += await registrarAlertasPercentuaisCte(data, cfg);
    if (data.length < pagina) break;
    de += pagina;
  }
  return total;
}
