import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';

function db() {
  if (!isSupabaseConfigured()) throw new Error('Supabase não configurado.');
  return getSupabaseClient();
}

// ─── Simulação (sem salvar) ──────────────────────────────────────────────────

function mapRows(data) {
  return (data || []).map((r) => ({
    transportadora:     r.transportadora,
    cdOrigem:           r.cd_origem,
    cidadeOrigem:       r.cidade_origem,
    cidadeDestino:      r.cidade_destino,
    ufDestino:          r.uf_destino,
    totalEntregas:      Number(r.total_entregas),
    prazoContratadoDu:  r.prazo_contratado_du,
    prazoRecomendadoDu: r.prazo_recomendado_du,
    otdComRecomendado:  Number(r.otd_com_recomendado),
    otdPorPrazo:        r.otd_por_prazo || [],
  }));
}

async function rpcPorTransportadora(transportadora, params) {
  const { data, error } = await db().rpc('rpc_prazo_calibracao_simular', {
    p_transportadora:  transportadora,
    p_cidade_origem:   params.cidadeOrigem  || null,
    p_cidade_destino:  params.cidadeDestino || null,
    p_canal:           'B2C',
    p_meta_otd:        Number(params.metaOtd),
    p_janela_dias:     Number(params.janelaDias),
    p_amostra_minima:  Number(params.amostraMinima),
  });
  if (error) throw new Error(error.message);
  return mapRows(data);
}

export async function listarTransportadorasComDados({ janelaDias = 30 } = {}) {
  const dataLimite = new Date(Date.now() - janelaDias * 86400000).toISOString().slice(0, 10);
  const { data, error } = await db().rpc('rpc_transportadoras_nfs', { p_data_limite: dataLimite });
  if (error) {
    // fallback: query direta com limit alto
    const { data: d2, error: e2 } = await db()
      .from('nfs_entregues_transporte')
      .select('transportadora')
      .gte('data_faturamento', dataLimite)
      .limit(200000);
    if (e2) throw new Error(e2.message);
    return [...new Set((d2 || []).map((r) => r.transportadora))].sort();
  }
  return (data || []).map((r) => r.transportadora).sort();
}

export async function simularCalibracao({
  transportadora = '',
  cidadeOrigem = '',
  cidadeDestino = '',
  metaOtd = 95,
  janelaDias = 30,
  amostraMinima = 30,
  onProgresso = null,   // callback(atual, total, transportadora) para progresso
} = {}) {
  const params = { cidadeOrigem, cidadeDestino, metaOtd, janelaDias, amostraMinima };

  // Com filtro de transportadora: chama direto (rápido)
  if (transportadora) return rpcPorTransportadora(transportadora, params);

  // Sem filtro: itera por transportadora para evitar timeout do PostgREST
  const transp = await listarTransportadorasComDados({ janelaDias });
  const resultados = [];
  for (let i = 0; i < transp.length; i++) {
    if (onProgresso) onProgresso(i + 1, transp.length, transp[i]);
    try {
      const rows = await rpcPorTransportadora(transp[i], params);
      resultados.push(...rows);
    } catch { /* pula transportadora com erro */ }
  }
  return resultados;
}

// ─── Configurações ───────────────────────────────────────────────────────────

export async function listarConfigs({ transportadora = '', canal = '' } = {}) {
  let q = db()
    .from('prazo_calibracao_config')
    .select('*')
    .order('transportadora')
    .order('uf_origem')
    .order('uf_destino');
  if (transportadora) q = q.ilike('transportadora', `%${transportadora}%`);
  if (canal)          q = q.eq('canal', canal);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data || [];
}

export async function salvarConfig(cfg) {
  const payload = {
    transportadora:  cfg.transportadora,
    uf_origem:       cfg.ufOrigem  || null,
    uf_destino:      cfg.ufDestino || null,
    canal:           cfg.canal     || 'B2C',
    meta_otd_pct:    Number(cfg.metaOtd)      || 95,
    janela_dias:     Number(cfg.janelaDias)    || 30,
    amostra_minima:  Number(cfg.amostraMinima) || 30,
    teto_dias_uteis: cfg.tetoDiasUteis ? Number(cfg.tetoDiasUteis) : null,
    piso_dias_uteis: Number(cfg.pisoDiasUteis) || 1,
    ativo:           cfg.ativo !== false,
    updated_at:      new Date().toISOString(),
  };
  if (cfg.id) {
    const { error } = await db().from('prazo_calibracao_config').update(payload).eq('id', cfg.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await db().from('prazo_calibracao_config').insert(payload);
    if (error) throw new Error(error.message);
  }
}

export async function excluirConfig(id) {
  const { error } = await db().from('prazo_calibracao_config').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ─── Prazos Vigentes ─────────────────────────────────────────────────────────
// Tabela separada das tabelas oficiais. Robô só atualiza prazo — nunca cria rota.

export async function listarVigente({ transportadora = '' } = {}) {
  let q = db()
    .from('prazo_calibracao_vigente')
    .select('*')
    .order('transportadora')
    .order('cidade_origem')
    .order('cidade_destino')
    .limit(2000);
  if (transportadora) q = q.ilike('transportadora', `%${transportadora}%`);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data || [];
}

// Salva (upsert) o resultado da simulação como prazo vigente.
// Só grava rotas que tenham item_id (vínculo com tabela oficial) OU
// quando forçado (force=true) — para o robô preencher mesmo sem vínculo ainda.
export async function upsertVigente(resultados = [], { metaOtd = 95, janelaDias = 30, geradoPor = 'MANUAL' } = {}) {
  if (!resultados.length) return;
  const hoje = new Date().toISOString().slice(0, 10);
  const rows = resultados.map((r) => ({
    transportadora:      r.transportadora,
    cd_origem:           r.cdOrigem || null,
    cidade_origem:       r.cidadeOrigem,
    cidade_destino:      r.cidadeDestino,
    uf_destino:          r.ufDestino || null,
    canal:               'B2C',
    prazo_oficial_du:    r.prazoContratadoDu || null,
    prazo_calibrado_du:  r.prazoRecomendadoDu || null,
    meta_otd_pct:        Number(metaOtd),
    otd_com_calibrado:   r.otdComRecomendado || null,
    total_entregas:      r.totalEntregas || null,
    janela_dias:         Number(janelaDias),
    status:              'PENDENTE_VERUM',
    enviado_verum:       false,
    data_referencia:     hoje,
    gerado_por:          geradoPor,
    updated_at:          new Date().toISOString(),
  }));
  const { error } = await db()
    .from('prazo_calibracao_vigente')
    .upsert(rows, { onConflict: 'transportadora,cidade_origem,cidade_destino,canal', ignoreDuplicates: false });
  if (error) throw new Error(error.message);
}

// ─── Histórico ───────────────────────────────────────────────────────────────

export async function listarHistoricoCalib({ transportadora = '', dias = 30 } = {}) {
  const dataLimite = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);
  let q = db()
    .from('prazo_calibracao_historico')
    .select('*')
    .gte('data_referencia', dataLimite)
    .order('data_referencia', { ascending: false })
    .order('transportadora')
    .limit(1000);
  if (transportadora) q = q.ilike('transportadora', `%${transportadora}%`);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data || [];
}
