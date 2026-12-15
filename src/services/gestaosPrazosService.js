import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';

function db() {
  if (!isSupabaseConfigured()) throw new Error('Supabase não configurado.');
  return getSupabaseClient();
}

// ─── Opções para formulários ─────────────────────────────────────────────────

// Fonte: tabela transportadoras (cadastro oficial, um nome por transportadora)
export async function listarTransportadorasDisponiveis() {
  const { data, error } = await db()
    .from('transportadoras')
    .select('nome')
    .order('nome')
    .limit(1000);
  if (error) throw new Error(error.message);
  return (data || []).map((r) => r.nome).filter(Boolean);
}

// Remove caracteres não-alfanuméricos para comparação tolerante a variações de grafia
function normTransp(s) {
  return (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// Verifica se dois nomes de transportadora correspondem ao mesmo operador,
// mesmo com variações de grafia (ex: "CONEXAO LOG TRANSPORTE" vs "CONEXAO LOG TRANSPORTES E LOGISTICA")
export function transportadorasBatem(nomeRegra, nomeTracking) {
  if (!nomeRegra) return true;
  const r = normTransp(nomeRegra);
  const t = normTransp(nomeTracking);
  return t.includes(r) || r.includes(t);
}

// Origens da transportadora: combina tracking (CT-es reais) + tabelas de negociação.
// Tracking mostra de onde a transportadora efetivamente coletou; tabelas mostram CDs oficiais.
// UFs ausentes no tracking são preenchidas consultando destinos no sistema.
export async function listarOrigensPorTransportadora(transportadora) {
  if (!transportadora) return [];

  const ancora = transportadora.trim().split(/\s+/).find((w) => w.length >= 4) || transportadora.split(' ')[0];

  // Tracking + tabelas em paralelo
  const [{ data: trackData, error: e1 }, { data: tabData, error: e2 }] = await Promise.all([
    db()
      .from('tracking_rows')
      .select('cidade_origem, uf_origem')
      .ilike('transportadora', `%${ancora}%`)
      .not('cidade_origem', 'is', null)
      .limit(50000),
    db()
      .from('tabelas_negociacao_itens')
      .select('cidade_origem, uf_origem')
      .ilike('transportadora', `%${transportadora}%`)
      .not('cidade_origem', 'is', null)
      .order('cidade_origem')
      .limit(100000),
  ]);
  if (e1) throw new Error(e1.message);
  if (e2) throw new Error(e2.message);

  // Mapa cidade→UF das tabelas (fonte confiável)
  const ufMap = new Map();
  for (const r of (tabData || [])) {
    if (r.uf_origem) ufMap.set(r.cidade_origem.toUpperCase(), r.uf_origem);
  }

  // Cidades do tracking sem UF que ainda não estão no mapa → busca nos destinos
  const semUF = [...new Set(
    (trackData || []).filter((r) => !r.uf_origem && r.cidade_origem).map((r) => r.cidade_origem.toUpperCase()),
  )].filter((c) => !ufMap.has(c));

  if (semUF.length > 0) {
    const { data: destData } = await db()
      .from('tabelas_negociacao_itens')
      .select('cidade_destino, uf_destino')
      .or(semUF.map((c) => `cidade_destino.ilike.${c}`).join(','))
      .not('uf_destino', 'is', null)
      .neq('uf_destino', '')
      .limit(1000);
    for (const r of (destData || [])) {
      if (r.cidade_destino && r.uf_destino) {
        ufMap.set(r.cidade_destino.toUpperCase(), r.uf_destino);
      }
    }
  }

  // Merge: tracking + tabelas, deduplica por cidade+UF
  const seen = new Set();
  const result = [];
  for (const r of [...(trackData || []), ...(tabData || [])]) {
    const cidade = r.cidade_origem;
    if (!cidade) continue;
    const uf = r.uf_origem || ufMap.get(cidade.toUpperCase()) || '';
    if (!uf) continue;
    const key = `${cidade.toUpperCase()}|||${uf}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push({ cidade, uf, label: `${cidade} (${uf})` });
    }
  }
  return result.sort((a, b) => a.label.localeCompare(b.label));
}

// ─── Regras internas ────────────────────────────────────────────────────────

export async function listarRegras() {
  const { data, error } = await db()
    .from('prazo_transportadora_regra')
    .select('*')
    .order('transportadora')
    .order('nome_cd');
  if (error) throw new Error(error.message);
  return data || [];
}

export async function salvarRegra(regra) {
  const payload = {
    transportadora: regra.transportadora,
    nome_cd: regra.nome_cd,
    uf_origem: regra.uf_origem || null,
    uf_destino: regra.uf_destino || null,
    prazo_base_dias: Number(regra.prazo_base_dias) || 1,
    dias_expedicao: Number(regra.dias_expedicao) || 1,
    acrescimo_apos_almoco: Boolean(regra.acrescimo_apos_almoco),
    dias_adicionais: Number(regra.dias_adicionais) || 0,
    vigencia_inicio: regra.vigencia_inicio || null,
    vigencia_fim: regra.vigencia_fim || null,
    descricao: regra.descricao || null,
    ativo: regra.ativo !== false,
    updated_at: new Date().toISOString(),
  };

  if (regra.id) {
    const { error } = await db().from('prazo_transportadora_regra').update(payload).eq('id', regra.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await db().from('prazo_transportadora_regra').insert(payload);
    if (error) throw new Error(error.message);
  }
}

export async function excluirRegra(id) {
  const { error } = await db().from('prazo_transportadora_regra').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

// ─── Prazos cadastrados (tabelas_negociacao_itens) ───────────────────────────

export async function listarPrazosCadastrados({ transportadora = '', canal = '', ufOrigem = '' } = {}) {
  let q = db()
    .from('tabelas_negociacao_itens')
    .select(`
      transportadora, canal, uf_origem, cidade_origem, uf_destino, cidade_destino, prazo,
      tabela_negociacao_id, tipo_tabela
    `)
    .not('prazo', 'is', null)
    .gt('prazo', 0)
    .order('transportadora')
    .order('uf_origem')
    .order('uf_destino')
    .limit(5000);

  if (transportadora) q = q.ilike('transportadora', `%${transportadora}%`);
  if (canal) q = q.eq('canal', canal);
  if (ufOrigem) q = q.eq('uf_origem', ufOrigem);

  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data || [];
}

export async function resumoPrazosPorTransportadora({ transportadora = '', canal = '' } = {}) {
  let q = db()
    .from('tabelas_negociacao_itens')
    .select('transportadora, canal, uf_origem, uf_destino, prazo')
    .not('prazo', 'is', null)
    .gt('prazo', 0)
    .order('transportadora')
    .order('uf_origem')
    .limit(200000);

  if (transportadora) q = q.ilike('transportadora', `%${transportadora}%`);
  if (canal) q = q.eq('canal', canal);

  const { data, error } = await q;
  if (error) throw new Error(error.message);

  const mapa = new Map();
  for (const row of (data || [])) {
    const chave = row.transportadora;
    if (!mapa.has(chave)) {
      mapa.set(chave, {
        transportadora: chave,
        canais: new Set(),
        ufs_origem: new Set(),
        ufs_destino: new Set(),
        prazos: [],
        total_rotas: 0,
      });
    }
    const item = mapa.get(chave);
    item.canais.add(row.canal);
    item.ufs_origem.add(row.uf_origem);
    item.ufs_destino.add(row.uf_destino);
    item.prazos.push(Number(row.prazo));
    item.total_rotas++;
  }

  return Array.from(mapa.values())
    .map((item) => ({
      transportadora: item.transportadora,
      canais: [...item.canais].filter(Boolean).sort().join(', '),
      total_origens: item.ufs_origem.size,
      total_destinos: item.ufs_destino.size,
      total_rotas: item.total_rotas,
      prazo_minimo: Math.min(...item.prazos),
      prazo_maximo: Math.max(...item.prazos),
      prazo_medio: Math.round(item.prazos.reduce((a, b) => a + b, 0) / item.prazos.length),
    }))
    .sort((a, b) => a.transportadora.localeCompare(b.transportadora));
}

// ─── Simulação de desempenho ─────────────────────────────────────────────────

function encontrarRegra(regras, row) {
  const candidatas = regras.filter((r) => {
    if (!r.ativo) return false;
    // Matching tolerante: "CONEXAO LOG TRANSPORTE" casa com "CONEXAO LOG TRANSPORTES E LOGISTICA"
    if (r.transportadora && !transportadorasBatem(r.transportadora, row.transportadora)) return false;
    if (r.uf_origem && r.uf_origem !== row.uf_origem) return false;
    if (r.uf_destino && r.uf_destino !== row.uf_destino) return false;
    const dataRef = row.data_transporte;
    if (r.vigencia_inicio && dataRef && dataRef < r.vigencia_inicio) return false;
    if (r.vigencia_fim && dataRef && dataRef > r.vigencia_fim) return false;
    return true;
  });
  candidatas.sort((a, b) => {
    const eA = (a.transportadora ? 4 : 0) + (a.uf_origem ? 2 : 0) + (a.uf_destino ? 1 : 0) + (a.vigencia_inicio ? 1 : 0);
    const eB = (b.transportadora ? 4 : 0) + (b.uf_origem ? 2 : 0) + (b.uf_destino ? 1 : 0) + (b.vigencia_inicio ? 1 : 0);
    return eB - eA;
  });
  return candidatas[0] || null;
}

function addDias(dataStr, dias) {
  const d = new Date(`${dataStr}T12:00:00`);
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
}

export async function simularDesempenho({ diasHistorico = 90, transportadora = '', ufOrigem = '' } = {}) {
  const dataLimite = new Date(Date.now() - diasHistorico * 86400000).toISOString().slice(0, 10);
  const [regras, { data: rows, error }] = await Promise.all([
    listarRegras(),
    (() => {
      let q = db()
        .from('tracking_rows')
        .select('id, chave_cte, transportadora, cidade_origem, uf_origem, cidade_destino, uf_destino, data_transporte, data_entrega, previsao_cliente, previsao_transportadora, canal')
        .gte('data_transporte', dataLimite)
        .not('transportadora', 'is', null)
        .not('data_transporte', 'is', null);
      if (transportadora) q = q.ilike('transportadora', `%${transportadora}%`);
      if (ufOrigem) q = q.eq('uf_origem', ufOrigem);
      return q.limit(10000);
    })(),
  ]);

  if (error) throw new Error(error.message);

  const hoje = new Date().toISOString().slice(0, 10);
  const linhas = (rows || []).map((row) => {
    const regra = encontrarRegra(regras, row);
    if (!regra) return { ...row, status_proprio: 'SEM_REGRA', data_esperada_propria: null, desvio_proprio: null };

    const totalDias = regra.prazo_base_dias + regra.dias_adicionais;
    const dataEsperada = addDias(row.data_transporte, totalDias);

    let status_proprio;
    let desvio_proprio = null;

    if (row.data_entrega) {
      const entregue = row.data_entrega <= dataEsperada;
      status_proprio = entregue ? 'NO_PRAZO' : 'ATRASADO';
      desvio_proprio = Math.round((new Date(`${row.data_entrega}T12:00:00`) - new Date(`${dataEsperada}T12:00:00`)) / 86400000);
    } else {
      status_proprio = hoje > dataEsperada ? 'EM_TRANSITO_ATRASADO' : 'EM_TRANSITO_NO_PRAZO';
      if (hoje > dataEsperada) {
        desvio_proprio = Math.round((new Date(`${hoje}T12:00:00`) - new Date(`${dataEsperada}T12:00:00`)) / 86400000);
      }
    }

    return {
      ...row,
      regra_id: regra.id,
      nome_cd: regra.nome_cd,
      prazo_base_dias: regra.prazo_base_dias,
      dias_adicionais: regra.dias_adicionais,
      data_esperada_propria: dataEsperada,
      status_proprio,
      desvio_proprio,
    };
  });

  const porTransportadora = new Map();
  for (const row of linhas) {
    const chave = row.transportadora;
    if (!porTransportadora.has(chave)) {
      porTransportadora.set(chave, { transportadora: chave, total: 0, no_prazo: 0, atrasados: 0, em_transito_ok: 0, em_transito_atrasado: 0, sem_regra: 0, desvios: [] });
    }
    const item = porTransportadora.get(chave);
    item.total++;
    if (row.status_proprio === 'NO_PRAZO') { item.no_prazo++; }
    else if (row.status_proprio === 'ATRASADO') { item.atrasados++; if (row.desvio_proprio > 0) item.desvios.push(row.desvio_proprio); }
    else if (row.status_proprio === 'EM_TRANSITO_NO_PRAZO') { item.em_transito_ok++; }
    else if (row.status_proprio === 'EM_TRANSITO_ATRASADO') { item.em_transito_atrasado++; }
    else { item.sem_regra++; }
  }

  const rankingTransportadoras = Array.from(porTransportadora.values())
    .map((item) => {
      const avaliados = item.no_prazo + item.atrasados;
      return {
        ...item,
        aderencia_pct: avaliados > 0 ? Math.round((item.no_prazo / avaliados) * 100) : null,
        desvio_medio: item.desvios.length > 0 ? Math.round(item.desvios.reduce((a, b) => a + b, 0) / item.desvios.length) : 0,
        desvios: undefined,
      };
    })
    .sort((a, b) => (a.aderencia_pct ?? 101) - (b.aderencia_pct ?? 101) || b.total - a.total);

  return { linhas, rankingTransportadoras };
}

// ─── Solicitações de alteração de prazo ─────────────────────────────────────

export async function listarSolicitacoes({ transportadora = '', status = '' } = {}) {
  let q = db()
    .from('prazo_solicitacao_alteracao')
    .select('*, itens:prazo_solicitacao_item(count)')
    .order('solicitado_em', { ascending: false })
    .limit(200);
  if (transportadora) q = q.ilike('transportadora', `%${transportadora}%`);
  if (status) q = q.eq('status', status);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data || [];
}

export async function carregarSolicitacao(id) {
  const [{ data: sol, error: e1 }, { data: itens, error: e2 }] = await Promise.all([
    db().from('prazo_solicitacao_alteracao').select('*').eq('id', id).single(),
    db().from('prazo_solicitacao_item').select('*').eq('solicitacao_id', id).order('uf_origem').order('uf_destino'),
  ]);
  if (e1) throw new Error(e1.message);
  if (e2) throw new Error(e2.message);
  return { ...sol, itens: itens || [] };
}

export async function criarSolicitacao({ transportadora, canal, descricao, observacao, solicitadoPor, itens = [] }) {
  const { data: sol, error: e1 } = await db()
    .from('prazo_solicitacao_alteracao')
    .insert({
      protocolo: 'PSA-TEMP',
      transportadora,
      canal: canal || null,
      descricao: descricao || null,
      observacao_transportadora: observacao || null,
      solicitado_por: solicitadoPor || null,
      total_itens: itens.length,
      total_alteracoes: itens.filter((i) => i.prazo_atual !== i.prazo_proposto).length,
    })
    .select()
    .single();
  if (e1) throw new Error(e1.message);

  if (itens.length > 0) {
    const itensMapped = itens.map((item) => ({
      solicitacao_id: sol.id,
      transportadora,
      canal: canal || null,
      uf_origem: item.uf_origem || null,
      cidade_origem: item.cidade_origem || null,
      uf_destino: item.uf_destino || null,
      cidade_destino: item.cidade_destino || null,
      prazo_atual: item.prazo_atual ?? null,
      prazo_proposto: Number(item.prazo_proposto),
      motivo: item.motivo || null,
    }));
    const { error: e2 } = await db().from('prazo_solicitacao_item').insert(itensMapped);
    if (e2) throw new Error(e2.message);
  }

  return sol;
}

export async function atualizarStatusSolicitacao(id, { status, observacaoInterna, usuario }) {
  const agora = new Date().toISOString();
  const payload = {
    status,
    observacao_interna: observacaoInterna || null,
    updated_at: agora,
  };
  if (status === 'EM_ANALISE') { payload.analisado_por = usuario; payload.analisado_em = agora; }
  if (status === 'APROVADO') { payload.aprovado_por = usuario; payload.aprovado_em = agora; }
  if (status === 'APLICADO') { payload.aplicado_por = usuario; payload.aplicado_em = agora; }

  const { error } = await db().from('prazo_solicitacao_alteracao').update(payload).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function gerarArquivoVerum(solicitacaoId) {
  const sol = await carregarSolicitacao(solicitacaoId);
  const itens = (sol.itens || []).filter((i) => i.status_item !== 'REJEITADO');

  const linhas = [
    ['Transportadora', 'Canal', 'UF Origem', 'Cidade Origem', 'UF Destino', 'Cidade Destino', 'Prazo Anterior', 'Prazo Novo', 'Protocolo'].join(';'),
    ...itens.map((i) => [
      sol.transportadora,
      i.canal || sol.canal || '',
      i.uf_origem || '',
      i.cidade_origem || '',
      i.uf_destino || '',
      i.cidade_destino || '',
      i.prazo_atual ?? '',
      i.prazo_proposto,
      sol.protocolo,
    ].join(';')),
  ];

  return linhas.join('\n');
}

export async function listarHistorico({ transportadora = '' } = {}) {
  let q = db()
    .from('prazo_historico_alteracao')
    .select('*')
    .order('alterado_em', { ascending: false })
    .limit(500);
  if (transportadora) q = q.ilike('transportadora', `%${transportadora}%`);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data || [];
}
