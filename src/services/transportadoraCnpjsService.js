import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import { cnpjPreenchidoValido, formatarCnpj, normalizarCnpj, obterRaizCnpj } from '../utils/cnpj';

function client() {
  const supabase = getSupabaseClient();
  if (!supabase || !isSupabaseConfigured()) throw new Error('Supabase não configurado.');
  return supabase;
}

export async function listarCnpjsAdicionaisTransportadora(transportadoraId) {
  if (!transportadoraId || !isSupabaseConfigured()) return [];
  const { data, error } = await client()
    .from('transportadora_cnpjs')
    .select('id,transportadora_id,cnpj,cnpj_raiz,descricao,ativo,created_at,updated_at')
    .eq('transportadora_id', transportadoraId)
    .eq('ativo', true)
    .order('created_at', { ascending: true });
  if (error) throw new Error(error.message || 'Erro ao carregar CNPJs adicionais.');
  return data || [];
}

export async function adicionarCnpjTransportadora(transportadoraId, valor, descricao = '') {
  const cnpj = normalizarCnpj(valor);
  if (!transportadoraId) throw new Error('Transportadora não informada.');
  if (!cnpjPreenchidoValido(cnpj)) throw new Error('Informe um CNPJ válido com 14 dígitos.');
  const raiz = obterRaizCnpj(cnpj);
  const { data: existente, error: erroConsulta } = await client()
    .from('transportadora_cnpjs')
    .select('id,transportadora_id')
    .eq('cnpj', cnpj)
    .maybeSingle();
  if (erroConsulta) throw new Error(erroConsulta.message || 'Erro ao conferir o CNPJ.');
  if (existente && existente.transportadora_id !== transportadoraId) {
    throw new Error('Este CNPJ já pertence a outra transportadora.');
  }
  // Conflito pela RAIZ: a mesma raiz nao pode estar em duas transportadoras
  // (adicional, principal ou origem).
  const [adicionais, principais, origens] = await Promise.all([
    client().from('transportadora_cnpjs').select('transportadora_id,transportadoras(nome)').eq('cnpj_raiz', raiz).eq('ativo', true).neq('transportadora_id', transportadoraId),
    client().from('transportadoras').select('id,nome').eq('cnpj_raiz', raiz).neq('id', transportadoraId),
    client().from('origens').select('transportadora_id,transportadoras(nome)').eq('cnpj_raiz', raiz).neq('transportadora_id', transportadoraId),
  ]);
  const conflito = adicionais.data?.[0]?.transportadoras?.nome
    || principais.data?.[0]?.nome
    || origens.data?.[0]?.transportadoras?.nome;
  if (conflito) {
    throw new Error(`A raiz ${raiz} (${formatarCnpj(cnpj)}) já está cadastrada na transportadora ${conflito}. Não é possível duplicar.`);
  }
  const payload = {
    ...(existente?.id ? { id: existente.id } : {}),
    transportadora_id: transportadoraId,
    cnpj,
    cnpj_raiz: obterRaizCnpj(cnpj),
    descricao: String(descricao || '').trim() || null,
    ativo: true,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await client()
    .from('transportadora_cnpjs')
    .upsert(payload, { onConflict: 'cnpj' })
    .select('*')
    .single();
  if (error) throw new Error(error.message || 'Erro ao adicionar CNPJ.');
  return data;
}

export async function removerCnpjTransportadora(id) {
  const { error } = await client().from('transportadora_cnpjs').delete().eq('id', id);
  if (error) throw new Error(error.message || 'Erro ao remover CNPJ adicional.');
  return true;
}

// Raizes adicionais indexadas por id da transportadora (usado no vinculo de CT-es).
export async function carregarRaizesAdicionaisPorId() {
  const mapa = new Map();
  if (!isSupabaseConfigured()) return mapa;
  const { data, error } = await client()
    .from('transportadora_cnpjs')
    .select('transportadora_id,cnpj_raiz')
    .eq('ativo', true);
  if (error) throw new Error(error.message || 'Erro ao carregar CNPJs adicionais.');
  (data || []).forEach((item) => {
    if (!item.transportadora_id || !item.cnpj_raiz) return;
    mapa.set(item.transportadora_id, [...(mapa.get(item.transportadora_id) || []), item.cnpj_raiz]);
  });
  return mapa;
}

// Quantos CT-es e pagamentos estao vinculados a cada raiz adicional.
export async function contarVinculosPorRaiz(raizes = []) {
  const resultado = {};
  if (!isSupabaseConfigured()) return resultado;
  for (const raiz of Array.from(new Set(raizes))) {
    const [ctes, faturas] = await Promise.all([
      client().from('auditoria_cte_resultados').select('id', { count: 'exact', head: true }).like('cnpj_transportadora', `${raiz}%`),
      client().from('faturas').select('id').like('cnpj_transportadora', `${raiz}%`).limit(5000),
    ]);
    // Pagamentos ficam ligados a fatura (financeiro_pagamentos.fatura_id).
    const ids = (faturas.data || []).map((item) => item.id);
    let pagamentos = 0;
    for (let i = 0; i < ids.length; i += 200) {
      const { count } = await client().from('financeiro_pagamentos').select('id', { count: 'exact', head: true }).in('fatura_id', ids.slice(i, i + 200));
      pagamentos += count || 0;
    }
    resultado[raiz] = { ctes: ctes.count ?? 0, pagamentos };
  }
  return resultado;
}

export async function carregarRaizesAdicionaisPorTransportadora() {
  if (!isSupabaseConfigured()) return new Map();
  const { data, error } = await client()
    .from('transportadora_cnpjs')
    .select('cnpj_raiz,transportadoras!inner(nome)')
    .eq('ativo', true);
  if (error) throw new Error(error.message || 'Erro ao carregar CNPJs adicionais.');
  const mapa = new Map();
  (data || []).forEach((item) => {
    const nome = String(item.transportadoras?.nome || '').trim().toUpperCase();
    if (!nome || !item.cnpj_raiz) return;
    const atuais = mapa.get(nome) || [];
    atuais.push(item.cnpj_raiz);
    mapa.set(nome, atuais);
  });
  return mapa;
}

// Raiz -> todas as raizes da MESMA transportadora (principal, origens e CNPJs
// adicionais). Usado na conciliacao SAP: a fatura vem com um CNPJ (ex.: TAP) e
// a partida no SAP com outro do mesmo grupo (ex.: L. J.). Indexar pela raiz
// evita depender do nome da fatura bater exatamente com o nome do cadastro.
export async function carregarGruposRaizTransportadora() {
  const grupos = new Map();
  if (!isSupabaseConfigured()) return grupos;
  const [transportadoras, origens, adicionais] = await Promise.all([
    client().from('transportadoras').select('id,cnpj,cnpj_raiz').limit(20000),
    client().from('origens').select('transportadora_id,cnpj,cnpj_raiz').limit(50000),
    client().from('transportadora_cnpjs').select('transportadora_id,cnpj_raiz').eq('ativo', true).limit(20000),
  ]);
  const erro = transportadoras.error || origens.error || adicionais.error;
  if (erro) throw new Error(erro.message || 'Erro ao carregar raizes das transportadoras.');
  const porId = new Map();
  const adicionar = (id, valor) => {
    const raiz = obterRaizCnpj(valor);
    if (!id || !/^\d{8}$/.test(raiz) || /^0+$/.test(raiz)) return;
    if (!porId.has(id)) porId.set(id, new Set());
    porId.get(id).add(raiz);
  };
  (transportadoras.data || []).forEach((t) => adicionar(t.id, t.cnpj_raiz || t.cnpj));
  (origens.data || []).forEach((o) => adicionar(o.transportadora_id, o.cnpj_raiz || o.cnpj));
  (adicionais.data || []).forEach((a) => adicionar(a.transportadora_id, a.cnpj_raiz));
  porId.forEach((raizes) => {
    raizes.forEach((raiz) => {
      grupos.set(raiz, Array.from(new Set([...(grupos.get(raiz) || []), ...raizes])));
    });
  });
  return grupos;
}

// Raiz -> transportadora do cadastro dona dela ({ id, nome }): principal, origens e CNPJs adicionais.
// Usado no Diagnostico para mostrar uma transportadora so, mesmo com nomes/CNPJs diferentes nas faturas.
export async function carregarCadastroPorRaiz() {
  const porRaiz = new Map();
  if (!isSupabaseConfigured()) return porRaiz;
  const buscarTransportadoras = async () => {
    const r = await client().from('transportadoras').select('id,nome,cnpj,cnpj_raiz,faz_antecipacao').limit(20000);
    // Migration do flag de antecipação ainda não aplicada: segue sem a coluna.
    if (r.error && /faz_antecipacao/i.test(r.error.message || '')) return client().from('transportadoras').select('id,nome,cnpj,cnpj_raiz').limit(20000);
    return r;
  };
  const [transportadoras, origens, adicionais] = await Promise.all([
    buscarTransportadoras(),
    client().from('origens').select('transportadora_id,cnpj,cnpj_raiz').limit(50000),
    client().from('transportadora_cnpjs').select('transportadora_id,cnpj_raiz').eq('ativo', true).limit(20000),
  ]);
  const erro = transportadoras.error || origens.error || adicionais.error;
  if (erro) throw new Error(erro.message || 'Erro ao carregar o cadastro das transportadoras.');
  const nomePorId = new Map((transportadoras.data || []).map((t) => [t.id, t.nome]));
  const antecipaPorId = new Map((transportadoras.data || []).map((t) => [t.id, t.faz_antecipacao === true]));
  const adicionar = (id, valor) => {
    const raiz = obterRaizCnpj(valor);
    if (!id || !nomePorId.has(id) || !/^\d{8}$/.test(raiz) || /^0+$/.test(raiz) || porRaiz.has(raiz)) return;
    porRaiz.set(raiz, { id, nome: nomePorId.get(id), fazAntecipacao: antecipaPorId.get(id) === true });
  };
  // Ordem de prioridade se a mesma raiz estiver em dois cadastros: principal, adicional, origem.
  (transportadoras.data || []).forEach((t) => adicionar(t.id, t.cnpj_raiz || t.cnpj));
  (adicionais.data || []).forEach((a) => adicionar(a.transportadora_id, a.cnpj_raiz));
  (origens.data || []).forEach((o) => adicionar(o.transportadora_id, o.cnpj_raiz || o.cnpj));
  return porRaiz;
}

// Raizes de CNPJ que sao de transportadora: cadastro (principal) + CNPJs adicionais ativos.
// Fica de fora a tabela de origens: ela tem CNPJ de remetente/CD (empresas do grupo), nao de transportadora.
// Usado na importacao SAP para gravar so partida de transportadora (o relatorio traz todos os fornecedores).
export async function carregarRaizesTransportadoras() {
  const raizes = new Set();
  if (!isSupabaseConfigured()) return raizes;
  const [transportadoras, adicionais] = await Promise.all([
    client().from('transportadoras').select('cnpj,cnpj_raiz').limit(20000),
    client().from('transportadora_cnpjs').select('cnpj_raiz').eq('ativo', true).limit(20000),
  ]);
  const erro = transportadoras.error || adicionais.error;
  if (erro) throw new Error(erro.message || 'Erro ao carregar raizes das transportadoras.');
  const adicionar = (valor) => {
    const d = String(valor || '').replace(/\D/g, '');
    // CNPJ salvo como numero perde o zero a esquerda: completa para 14 antes de tirar a raiz.
    const raiz = d.length > 8 ? d.padStart(14, '0').slice(0, 8) : d.padStart(8, '0');
    if (/^\d{8}$/.test(raiz) && !/^0+$/.test(raiz)) raizes.add(raiz);
  };
  (transportadoras.data || []).forEach((t) => { adicionar(t.cnpj_raiz); adicionar(t.cnpj); });
  (adicionais.data || []).forEach((a) => adicionar(a.cnpj_raiz));
  return raizes;
}
