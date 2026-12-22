import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import { TOMADORES_CTE_PADRAO } from './cteBasePolicy';

const TABELA = 'cte_alertas_percentual';
const TABELA_CONFIG = 'cte_alerta_percentual_config';
const TABELA_EXCLUIDOS = 'cte_alerta_percentual_excluidos';
const CONFIG_PADRAO_CANAL = { limiar_percentual: 10, valor_minimo_nf: 0, ativo: true, enviar_email: true, emails: '' };

function client() {
  const supabase = getSupabaseClient();
  if (!supabase || !isSupabaseConfigured()) throw new Error('Supabase não configurado.');
  return supabase;
}

// ─── Configurações por canal ─────────────────────────────────────────────────

/** Retorna todas as configs de canais cadastrados. */
export async function carregarConfigsCanais() {
  try {
    const { data, error } = await client().from(TABELA_CONFIG).select('*').order('canal');
    if (error) throw error;
    return (data || []).map((r) => ({ ...CONFIG_PADRAO_CANAL, ...r, limiar_percentual: Number(r.limiar_percentual), valor_minimo_nf: Number(r.valor_minimo_nf || 0) }));
  } catch {
    return [];
  }
}

/** Retorna a config de um canal específico (cria com padrões se não existir na memória). */
export function configDeCanal(configs, canal) {
  return configs.find((c) => c.canal === canal) || { ...CONFIG_PADRAO_CANAL, canal, id: null };
}

export async function salvarConfigCanal({ canal, limiar_percentual, valor_minimo_nf, ativo, enviar_email, emails }, usuario = '') {
  if (!canal) throw new Error('Canal obrigatório.');
  const valor = Number(limiar_percentual);
  if (!Number.isFinite(valor) || valor <= 0) throw new Error('Informe um limiar maior que zero.');
  const minimo = Number(String(valor_minimo_nf ?? 0).replace(',', '.')) || 0;
  const linha = {
    canal,
    limiar_percentual: valor,
    ativo: Boolean(ativo),
    enviar_email: Boolean(enviar_email),
    emails: String(emails || '').trim(),
    atualizado_em: new Date().toISOString(),
    atualizado_por: usuario || null,
  };
  let { error } = await client().from(TABELA_CONFIG).upsert({ ...linha, valor_minimo_nf: minimo }, { onConflict: 'canal' });
  if (error && /valor_minimo_nf/i.test(error.message || '')) {
    if (minimo > 0) throw new Error('A coluna valor_minimo_nf ainda não existe no banco. Rode a migration 20261222_001_alerta_pct_valor_minimo.sql no Supabase.');
    ({ error } = await client().from(TABELA_CONFIG).upsert(linha, { onConflict: 'canal' }));
  }
  if (error) throw new Error(`Não foi possível salvar a configuração. Detalhe: ${error.message}`);
}

export async function excluirConfigCanal(canal) {
  const { error } = await client().from(TABELA_CONFIG).delete().eq('canal', canal);
  if (error) throw new Error(`Não foi possível remover o canal. Detalhe: ${error.message}`);
}

// ─── Exclusões de transportadoras ────────────────────────────────────────────

export async function carregarExcluidos() {
  try {
    const { data, error } = await client().from(TABELA_EXCLUIDOS).select('*').order('transportadora');
    if (error) throw error;
    return data || [];
  } catch {
    return [];
  }
}

export async function adicionarExcluido({ transportadora, canal, motivo }, usuario = '') {
  if (!transportadora?.trim()) throw new Error('Nome da transportadora obrigatório.');
  const { error } = await client().from(TABELA_EXCLUIDOS).upsert({
    transportadora: transportadora.trim(),
    canal: canal?.trim() || null,
    motivo: motivo?.trim() || null,
    criado_por: usuario || null,
  }, { onConflict: 'transportadora,canal', ignoreDuplicates: false });
  if (error) throw new Error(`Não foi possível adicionar. Detalhe: ${error.message}`);
}

export async function removerExcluido(id) {
  const { error } = await client().from(TABELA_EXCLUIDOS).delete().eq('id', id);
  if (error) throw new Error(`Não foi possível remover. Detalhe: ${error.message}`);
}

/** Checa se uma transportadora+canal está na lista de exclusões (global ou específica). */
function estaExcluido(excluidos, transportadora, canal) {
  if (!transportadora) return false;
  const tr = String(transportadora).trim().toLowerCase();
  return excluidos.some((e) => {
    const nome = String(e.transportadora || '').trim().toLowerCase();
    if (nome !== tr) return false;
    return !e.canal || e.canal === canal;
  });
}

// ─── Registro de alertas ─────────────────────────────────────────────────────

function isTomadorPermitido(tomador) {
  if (!tomador) return false;
  const t = String(tomador).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return TOMADORES_CTE_PADRAO.some((p) => t.includes(p.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')));
}

function calcPct(valorCte, valorNf) {
  const c = Number(valorCte || 0);
  const n = Number(valorNf || 0);
  if (c <= 0 || n <= 0) return null;
  return (c / n) * 100;
}

function linhaAlerta(row, limiar) {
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
 * Chamado pela importação a cada lote gravado.
 * - Só alerta canais que têm config ativa cadastrada.
 * - Ignora transportadoras excluídas (global ou pelo canal).
 * - Nunca lança erro — o alerta é acessório.
 *
 * @param {object[]} rows Linhas do lote gravado.
 * @param {object[]} configs Resultado de carregarConfigsCanais().
 * @param {object[]} excluidos Resultado de carregarExcluidos().
 * @param {Map<string,number[]>} coletorPorCanal Mapa canal → ids novos (preenchido aqui).
 */
export async function registrarAlertasPercentuaisCte(rows = [], configs = [], excluidos = [], coletorPorCanal = null) {
  try {
    const configAtivas = configs.filter((c) => c.ativo);
    if (!configAtivas.length) return 0;

    const candidatos = rows.filter((row) => {
      if (!row?.chave_cte) return false;
      if (!isTomadorPermitido(row.tomador_servico)) return false;
      const canal = row.canal || null;
      const cfg = configAtivas.find((c) => c.canal === canal);
      if (!cfg) return false; // canal sem config (ex.: "A DEFINIR")
      if (estaExcluido(excluidos, row.transportadora, canal)) return false;
      const pct = calcPct(row.valor_cte, row.valor_nf);
      if (Number(row.valor_nf || 0) < Number(cfg.valor_minimo_nf || 0)) return false; // NF abaixo do mínimo: venda pequena, frete mínimo
      return pct != null && pct >= cfg.limiar_percentual;
    });
    if (!candidatos.length) return 0;

    const { data, error } = await client()
      .from(TABELA)
      .upsert(candidatos.map((row) => {
        const cfg = configAtivas.find((c) => c.canal === (row.canal || null));
        return linhaAlerta(row, cfg.limiar_percentual);
      }), { onConflict: 'chave_cte', ignoreDuplicates: true })
      .select('id, canal');
    if (error) throw error;
    if (coletorPorCanal) {
      for (const r of data || []) {
        const c = r.canal || '_global';
        if (!coletorPorCanal.has(c)) coletorPorCanal.set(c, []);
        coletorPorCanal.get(c).push(r.id);
      }
    }
    return (data || []).length;
  } catch (error) {
    console.warn('Alerta de frete em % não registrado:', error?.message || error);
    return 0;
  }
}

// ─── Envio de e-mail ─────────────────────────────────────────────────────────

/**
 * Chama a API serverless.
 * - Com `canal`: envia só os alertas daquele canal.
 * - Com `ids`: envia exatamente esses (reenvio manual).
 * - Sem nenhum: envia todos os pendentes, respeitando as configs por canal.
 */
export async function enviarEmailAlertasPercentuais({ canal, ids } = {}) {
  try {
    const body = {};
    if (canal) body.canal = canal;
    if (ids) body.ids = ids;
    const resposta = await fetch('/api/alerta-cte-percentual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await resposta.json().catch(() => null);
    if (!json) return { ok: false, erro: `O envio só funciona no site publicado (Vercel). HTTP ${resposta.status}.` };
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

// ─── Listagem e ações ────────────────────────────────────────────────────────

export const LIMITE_LISTA_ALERTAS_PCT = 2000;

function aplicarFiltrosQuery(query, { canal, status, email, transportadora, dataInicio, dataFim, limiarMinimo, tomadores, criadoDesde, valorMinimo } = {}) {
  if (canal) query = query.eq('canal', canal);
  if (status) query = query.eq('status', status);
  if (Number(valorMinimo) > 0) query = query.gte('valor_nf', Number(valorMinimo));
  if (Number(limiarMinimo) > 0) query = query.gte('percentual_frete', Number(limiarMinimo));
  if (email === 'enviado') query = query.not('email_enviado_em', 'is', null);
  if (email === 'pendente') query = query.is('email_enviado_em', null);
  const termosTomador = (tomadores || []).map((t) => String(t).trim().replace(/[%,()*]/g, ' ')).filter(Boolean);
  if (termosTomador.length) query = query.or(termosTomador.map((t) => `tomador_servico.ilike.%${t}%`).join(','));
  if (transportadora?.trim()) query = query.ilike('transportadora', `%${transportadora.trim().replace(/[%,]/g, ' ')}%`);
  if (dataInicio) query = query.gte('data_emissao', dataInicio);
  if (dataFim) query = query.lte('data_emissao', dataFim);
  if (criadoDesde) query = query.gte('criado_em', `${criadoDesde}T00:00:00-03:00`);
  return query;
}

export async function listarAlertasPercentuais({
  canal = '', status = '', limiarMinimo = 0, busca = '', email = '',
  transportadora = '', dataInicio = '', dataFim = '', criadoDesde = '',
  tomadores = [], valorMinimo = 0, limite = LIMITE_LISTA_ALERTAS_PCT,
} = {}) {
  const query = aplicarFiltrosQuery(
    client().from(TABELA).select('*').order('percentual_frete', { ascending: false }).limit(limite),
    { canal, status, limiarMinimo, email, transportadora, dataInicio, dataFim, criadoDesde, tomadores, valorMinimo },
  );
  const { data, error } = await query;
  if (error) throw new Error(`Não foi possível carregar os alertas. Detalhe: ${error.message}`);
  const termo = String(busca || '').trim().toLowerCase();
  if (!termo) return data || [];
  return (data || []).filter((a) => [a.numero_cte, a.chave_cte, a.transportadora, a.cidade_origem, a.cidade_destino]
    .some((v) => String(v || '').toLowerCase().includes(termo)));
}

/**
 * Conta alertas via queries COUNT para contornar o limite max-rows do PostgREST.
 * Retorna { qtd, novos, enviados, bandas } com números reais, independente do volume.
 */
export async function carregarResumoAlertas(filtros = {}) {
  try {
    const base = () => aplicarFiltrosQuery(
      client().from(TABELA).select('*', { count: 'exact', head: true }),
      filtros,
    );
    const [
      { count: qtd },
      { count: novos },
      { count: enviados },
      { count: b10 },
      { count: b15 },
      { count: b20 },
      { count: b25 },
    ] = await Promise.all([
      base(),
      base().eq('status', 'novo'),
      base().not('email_enviado_em', 'is', null),
      base().gte('percentual_frete', 10),
      base().gte('percentual_frete', 15),
      base().gte('percentual_frete', 20),
      base().gte('percentual_frete', 25),
    ]);
    return {
      qtd: qtd ?? 0,
      novos: novos ?? 0,
      enviados: enviados ?? 0,
      bandas: [
        { pct: 10, qtd: b10 ?? 0 },
        { pct: 15, qtd: b15 ?? 0 },
        { pct: 20, qtd: b20 ?? 0 },
        { pct: 25, qtd: b25 ?? 0 },
      ],
    };
  } catch {
    return null;
  }
}

export async function atualizarStatusAlertaPercentual(id, { status, observacao }, usuario = '') {
  const { error } = await client().from(TABELA).update({
    status,
    observacao: observacao ?? null,
    analisado_por: usuario || null,
    analisado_em: status === 'novo' ? null : new Date().toISOString(),
  }).eq('id', id);
  if (error) throw new Error(`Não foi possível atualizar. Detalhe: ${error.message}`);
}

export async function listarTransportadorasNosAlertas(canal = null) {
  try {
    let query = client().from(TABELA).select('transportadora, percentual_frete, canal').not('transportadora', 'is', null);
    if (canal) query = query.eq('canal', canal);
    const { data, error } = await query;
    if (error) throw error;
    const map = {};
    for (const r of data || []) {
      const nome = (r.transportadora || '').trim();
      if (!nome) continue;
      if (!map[nome]) map[nome] = { transportadora: nome, qtd: 0, somaPct: 0 };
      map[nome].qtd++;
      map[nome].somaPct += Number(r.percentual_frete || 0);
    }
    return Object.values(map)
      .map((d) => ({ ...d, avgPct: d.qtd ? d.somaPct / d.qtd : 0 }))
      .sort((a, b) => b.avgPct - a.avgPct);
  } catch {
    return [];
  }
}

export async function buscarTransportadorasSugestoes(termo = '') {
  try {
    const t = termo.trim();
    if (!t || t.length < 2) return [];
    const { data, error } = await client()
      .from('realizado_local_ctes')
      .select('transportadora')
      .ilike('transportadora', `%${t}%`)
      .not('transportadora', 'is', null)
      .limit(200);
    if (error) throw error;
    const unicos = [...new Set((data || []).map((r) => r.transportadora).filter(Boolean).map((s) => s.trim()))];
    return unicos.sort((a, b) => a.localeCompare(b, 'pt-BR')).slice(0, 20);
  } catch {
    return [];
  }
}

export async function varrerBaseAlertasPercentuais({ canal, limiar_percentual, valor_minimo_nf = 0, dataInicio, dataFim }) {
  const configs = canal
    ? [{ canal, limiar_percentual: Number(limiar_percentual), valor_minimo_nf: Number(valor_minimo_nf) || 0, ativo: true }]
    : await carregarConfigsCanais();
  const excluidos = await carregarExcluidos();
  const supabase = client();
  let total = 0;
  let de = 0;
  const pagina = 1000;
  for (;;) {
    let query = supabase
      .from('realizado_local_ctes')
      .select('chave_cte,numero_cte,transportadora,tomador_servico,cnpj_transportadora,competencia,data_emissao,valor_cte,valor_nf,canal,cidade_origem,uf_origem,cidade_destino,uf_destino,peso,arquivo_origem')
      .gt('valor_nf', 0).gt('valor_cte', 0)
      .or(TOMADORES_CTE_PADRAO.map((t) => `tomador_servico.ilike.%${t}%`).join(','))
      .order('data_emissao', { ascending: false })
      .range(de, de + pagina - 1);
    if (canal) query = query.eq('canal', canal);
    if (dataInicio) query = query.gte('data_emissao', dataInicio);
    if (dataFim) query = query.lte('data_emissao', dataFim);
    const { data, error } = await query;
    if (error) throw new Error(`Erro ao varrer a base. Detalhe: ${error.message}`);
    if (!data?.length) break;
    total += await registrarAlertasPercentuaisCte(data, configs, excluidos);
    if (data.length < pagina) break;
    de += pagina;
  }
  return total;
}
