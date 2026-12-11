import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import { PREFIXO_ORIGEM_ROBO, chaveCasamentoCte, cnpj14 } from '../utils/lancamentosCteSap';

const TABELA = 'ctes_lancamentos_sap';
const PAGINA = 1000;

function tabelaAusente(mensagem = '') {
  return /relation .* does not exist|could not find the table|schema cache|42P01|PGRST205/i.test(String(mensagem));
}

const AVISO_MIGRATION = 'Tabela ctes_lancamentos_sap nao existe: aplique a migration supabase/migrations/20261105_002_ctes_lancamentos_sap.sql.';

// Grava as linhas de CT-e do relatorio SAP. Reimportar nao duplica (chave unica) e atualiza a linha:
// a compensacao (documento/data/status) chega depois do lancamento, e e por ela que se ve a partida
// Fenix no CT-e (ou que o estorno dela ja foi feito).
export async function salvarLancamentosCteSap(linhas = [], onProgress) {
  if (!isSupabaseConfigured() || !linhas.length) return { enviadas: 0 };
  const client = getSupabaseClient();
  for (let inicio = 0; inicio < linhas.length; inicio += PAGINA) {
    const { error } = await client.from(TABELA).upsert(linhas.slice(inicio, inicio + PAGINA), { onConflict: 'chave' });
    if (error) {
      if (tabelaAusente(error.message)) return { enviadas: 0, erro: AVISO_MIGRATION };
      throw new Error(`Erro ao salvar lancamentos de CT-e: ${error.message}`);
    }
    onProgress?.({ carregados: Math.min(inicio + PAGINA, linhas.length), total: linhas.length });
  }
  let partidasRoboSubstituidas = 0;
  try { partidasRoboSubstituidas = await apagarPartidasRoboSubstituidas(linhas); } catch (e) { console.warn('Partidas do robo:', e?.message); }
  return { enviadas: linhas.length, partidasRoboSubstituidas };
}

// Partidas que a propria Central gravou ao lancar/escriturar/corrigir saldo pelo robo (ver partidaDoRobo).
// Reenviar nao duplica (chave unica). Sem a tabela: so avisa, o lancamento nao para por isso.
export async function registrarPartidasRobo(partidas = []) {
  const lista = partidas.filter(Boolean);
  if (!isSupabaseConfigured() || !lista.length) return { enviadas: 0 };
  const client = getSupabaseClient();
  for (let inicio = 0; inicio < lista.length; inicio += PAGINA) {
    const { error } = await client.from(TABELA).upsert(lista.slice(inicio, inicio + PAGINA), { onConflict: 'chave', ignoreDuplicates: true });
    if (error) {
      if (tabelaAusente(error.message)) return { enviadas: 0, erro: AVISO_MIGRATION };
      throw new Error(`Erro ao gravar a partida do robo: ${error.message}`);
    }
  }
  return { enviadas: lista.length };
}

// Relatorio do SAP importado: a partida real substitui a que o robo gravou para o mesmo CT-e
// (CNPJ + numero + serie). Le so as do robo (poucas) e apaga as que agora tem a do SAP.
async function apagarPartidasRoboSubstituidas(linhasSap = []) {
  const doSap = new Set(linhasSap.filter((l) => !String(l.arquivo_origem || '').startsWith(PREFIXO_ORIGEM_ROBO))
    .map((l) => chaveCasamentoCte({ cnpj: l.cnpj_emitente, numero: l.numero_cte, serie: l.serie_cte })));
  if (!doSap.size) return 0;
  const client = getSupabaseClient();
  const doRobo = await paginarPorId(() => client.from(TABELA)
    .select('id,cnpj_emitente,numero_cte,serie_cte')
    .like('arquivo_origem', `${PREFIXO_ORIGEM_ROBO}%`));
  const apagar = doRobo.filter((l) => doSap.has(chaveCasamentoCte({ cnpj: l.cnpj_emitente, numero: l.numero_cte, serie: l.serie_cte }))).map((l) => l.id);
  for (let i = 0; i < apagar.length; i += 200) {
    const { error } = await client.from(TABELA).delete().in('id', apagar.slice(i, i + 200));
    if (error) throw error;
  }
  return apagar.length;
}

function intervaloCompetencia(competencia) {
  const [ano, mes] = competencia.split('-').map(Number);
  const proximo = mes === 12 ? `${ano + 1}-01` : `${ano}-${String(mes + 1).padStart(2, '0')}`;
  return { inicio: `${competencia}-01`, fim: `${proximo}-01` };
}

async function paginarPorId(montar) {
  const todos = [];
  let ultimo = null;
  for (;;) {
    let q = montar().order('id').limit(PAGINA);
    if (ultimo) q = q.gt('id', ultimo);
    const { data, error } = await q;
    if (error) throw error;
    todos.push(...(data || []));
    if ((data || []).length < PAGINA) break;
    ultimo = data[data.length - 1].id;
  }
  return todos;
}

// CT-es emitidos na competencia (base realizado_local_ctes). cnpj_tomador (empresa
// SAP) e' coluna opcional: sem a migration 20261104_001 le sem ela.
const COLUNAS_CTE = 'id,chave_cte,chave_nfe,numero_cte,cnpj_transportadora,transportadora,tomador_servico,valor_cte,data_emissao,canal,canal_original,uf_origem,cidade_origem,uf_destino,cidade_destino,created_at';
export async function carregarCtesCompetencia(competencia, onProgress) {
  const client = getSupabaseClient();
  const { inicio, fim } = intervaloCompetencia(competencia);
  let colunas = `${COLUNAS_CTE},cnpj_tomador`;
  const todos = [];
  let ultimo = null;
  for (;;) {
    let q = client.from('realizado_local_ctes')
      .select(colunas)
      .gte('data_emissao', inicio).lt('data_emissao', fim)
      .order('id').limit(PAGINA);
    if (ultimo) q = q.gt('id', ultimo);
    const { data, error } = await q;
    if (error && colunas !== COLUNAS_CTE && /cnpj_tomador/i.test(error.message)) { colunas = COLUNAS_CTE; continue; }
    if (error) throw new Error(`Erro ao ler CT-es da competencia: ${error.message}`);
    todos.push(...(data || []));
    onProgress?.(`Lendo CT-es emitidos: ${todos.length.toLocaleString('pt-BR')}`);
    if ((data || []).length < PAGINA) break;
    ultimo = data[data.length - 1].id;
  }
  return todos;
}

// CT-es emitidos em qualquer intervalo de datas (para meses anteriores na provisão).
export async function carregarCtesPeriodo(inicioData, fimData, onProgress) {
  const client = getSupabaseClient();
  let colunas = `${COLUNAS_CTE},cnpj_tomador`;
  const todos = [];
  let ultimo = null;
  for (;;) {
    let q = client.from('realizado_local_ctes')
      .select(colunas)
      .gte('data_emissao', inicioData).lt('data_emissao', fimData)
      .order('id').limit(PAGINA);
    if (ultimo) q = q.gt('id', ultimo);
    const { data, error } = await q;
    if (error && colunas !== COLUNAS_CTE && /cnpj_tomador/i.test(error.message)) { colunas = COLUNAS_CTE; continue; }
    if (error) throw new Error(`Erro ao ler CT-es do período: ${error.message}`);
    todos.push(...(data || []));
    onProgress?.(`Lendo CT-es de meses anteriores: ${todos.length.toLocaleString('pt-BR')}`);
    if ((data || []).length < PAGINA) break;
    ultimo = data[data.length - 1].id;
  }
  return todos;
}

// Linhas do tracking com data (da NF) dentro da competencia. Le dia a dia (indice data,id).
const COLUNAS_TRACKING = 'id,data,nota_fiscal,chave_nfe,chave_cte,cte_numero,pedido,canal,transportadora,cidade_origem,uf_origem,cidade_destino,uf_destino,valor_nf';
export async function carregarTrackingCompetencia(competencia, onProgress) {
  const client = getSupabaseClient();
  const { inicio, fim } = intervaloCompetencia(competencia);
  // Do raw: frete calculado pelo tracking e "Cte Numero-Serie" (marca NFS-e). Sem eles, le o basico.
  const EXTRAS = 'frete_calculado:raw->>"Vlr. Calculado Frete",cte_numero_serie:raw->>"Cte Numero-Serie",tipo_nf:raw->>"Tipo NF",situacao_tracking:raw->>"Situacao"';
  let colunas = `${COLUNAS_TRACKING},status_pedido,${EXTRAS}`;
  const todos = [];
  const dia = new Date(`${inicio}T00:00:00`);
  while (true) {
    const atual = `${dia.getFullYear()}-${String(dia.getMonth() + 1).padStart(2, '0')}-${String(dia.getDate()).padStart(2, '0')}`;
    if (atual >= fim) break;
    dia.setDate(dia.getDate() + 1);
    const proximo = `${dia.getFullYear()}-${String(dia.getMonth() + 1).padStart(2, '0')}-${String(dia.getDate()).padStart(2, '0')}`;
    let ultimo = null;
    for (;;) {
      let q = client.from('tracking_rows').select(colunas).gte('data', atual).lt('data', proximo).order('id').limit(PAGINA);
      if (ultimo !== null) q = q.gt('id', ultimo);
      const { data, error } = await q;
      if (error && colunas.includes('raw->>')) { colunas = `${COLUNAS_TRACKING},status_pedido`; continue; }
      if (error && colunas !== COLUNAS_TRACKING && /status_pedido/i.test(error.message)) { colunas = COLUNAS_TRACKING; continue; }
      if (error) throw new Error(`Erro ao ler tracking (${atual}): ${error.message}`);
      todos.push(...(data || []));
      onProgress?.(`Lendo tracking do mes: ${todos.length.toLocaleString('pt-BR')} linhas (dia ${atual.slice(8, 10)})`);
      if ((data || []).length < PAGINA) break;
      ultimo = data[data.length - 1].id;
    }
  }
  return todos;
}

// Das chaves informadas, busca canal_original atual na base e (como fallback) canal do tracking.
// Retorna Map(chave -> canal) — prioridade: canal_original da base > canal do tracking_rows.
export async function buscarCanalOriginalNaBase(chaves = [], onProgress) {
  const client = getSupabaseClient();
  const unicas = [...new Set(chaves.map((c) => String(c || '').replace(/\D/g, '')).filter((c) => c.length === 44))];
  const mapa = new Map();
  const LOTE = 150;
  // 1) canal_original da base de CT-es
  for (let i = 0; i < unicas.length; i += LOTE) {
    const { data, error } = await client.from('realizado_local_ctes').select('chave_cte,canal_original').in('chave_cte', unicas.slice(i, i + LOTE));
    if (error) throw new Error(`Erro ao buscar canal_original: ${error.message}`);
    (data || []).forEach((d) => { if (d.canal_original) mapa.set(String(d.chave_cte).replace(/\D/g, ''), d.canal_original); });
    onProgress?.(`Buscando canal dos CT-es (base): ${Math.min(i + LOTE, unicas.length).toLocaleString('pt-BR')}/${unicas.length.toLocaleString('pt-BR')}`);
  }
  // 2) fallback: canal do tracking para chaves ainda sem sub-canal
  const semCanal = unicas.filter((c) => !mapa.get(c));
  for (let i = 0; i < semCanal.length; i += LOTE) {
    const { data, error } = await client.from('tracking_rows').select('chave_cte,canal').in('chave_cte', semCanal.slice(i, i + LOTE));
    if (error) break; // falha silenciosa no fallback
    (data || []).forEach((d) => { if (d.canal && !mapa.has(String(d.chave_cte).replace(/\D/g, ''))) mapa.set(String(d.chave_cte).replace(/\D/g, ''), d.canal); });
    onProgress?.(`Buscando canal dos CT-es (tracking): ${Math.min(i + LOTE, semCanal.length).toLocaleString('pt-BR')}/${semCanal.length.toLocaleString('pt-BR')}`);
  }
  return mapa;
}

// Das chaves informadas, quais CT-es existem na base (qualquer mes). Map(chave -> valor_cte).
export async function buscarCtesNaBase(chaves = [], onProgress) {
  const client = getSupabaseClient();
  const unicas = [...new Set(chaves.map((c) => String(c || '').replace(/\D/g, '')).filter((c) => c.length === 44))];
  const mapa = new Map();
  const LOTE = 150;
  for (let i = 0; i < unicas.length; i += LOTE) {
    const { data, error } = await client.from('realizado_local_ctes').select('chave_cte,valor_cte').in('chave_cte', unicas.slice(i, i + LOTE));
    if (error) throw new Error(`Erro ao conferir CT-es do tracking na base: ${error.message}`);
    (data || []).forEach((d) => mapa.set(String(d.chave_cte).replace(/\D/g, ''), Number(d.valor_cte || 0)));
    onProgress?.(`Conferindo CT-es do tracking fora do mes na base: ${Math.min(i + LOTE, unicas.length).toLocaleString('pt-BR')}/${unicas.length.toLocaleString('pt-BR')}`);
  }
  return mapa;
}

// Linhas SAP dos emitentes informados lancadas a partir do inicio da competencia
// (CT-e nao e' lancado antes de ser emitido). Indexadas pela chave de casamento.
export async function carregarLancamentosPorCnpj(cnpjs = [], competencia, onProgress) {
  const client = getSupabaseClient();
  const { inicio } = intervaloCompetencia(competencia);
  const lista = [...new Set(cnpjs.map(cnpj14).filter(Boolean))];
  const porChave = new Map();
  let total = 0;
  const LOTE = 40;
  for (let i = 0; i < lista.length; i += LOTE) {
    const chunk = lista.slice(i, i + LOTE);
    let linhas;
    try {
      linhas = await paginarPorId(() => client.from(TABELA)
        .select('id,cnpj_emitente,numero_cte,serie_cte,lancamento_contabil,data_lancamento,montante,empresa,arquivo_origem')
        .in('cnpj_emitente', chunk).gte('data_lancamento', inicio));
    } catch (error) {
      if (tabelaAusente(error.message)) throw new Error(AVISO_MIGRATION);
      throw new Error(`Erro ao ler lancamentos de CT-e: ${error.message}`);
    }
    for (const l of linhas) {
      const k = chaveCasamentoCte({ cnpj: l.cnpj_emitente, numero: l.numero_cte, serie: l.serie_cte });
      if (!porChave.has(k)) porChave.set(k, []);
      porChave.get(k).push(l);
    }
    total += linhas.length;
    onProgress?.(`Lendo lancamentos SAP: ${total.toLocaleString('pt-BR')} (${Math.min(i + LOTE, lista.length)}/${lista.length} transportadoras)`);
  }
  return porChave;
}

// Para CT-es sem lancamento proprio: fatura em que o CT-e esta e a data do
// primeiro lancamento dessa fatura no SAP (financeiro_pagamentos).
export async function carregarFaturasLancadasDosCtes(chavesCte = [], onProgress) {
  const client = getSupabaseClient();
  const chaves = [...new Set(chavesCte.map((c) => String(c || '').replace(/\D/g, '')).filter((c) => c.length === 44))];
  const faturaDaChave = new Map();
  const LOTE = 150;
  for (let i = 0; i < chaves.length; i += LOTE) {
    const { data, error } = await client.from('fatura_detalhes')
      .select('chave_cte,fatura_id,numero_fatura,excluido_da_versao')
      .in('chave_cte', chaves.slice(i, i + LOTE));
    if (error) throw new Error(`Erro ao ler CT-es das faturas: ${error.message}`);
    for (const d of data || []) {
      if (d.excluido_da_versao === true || !d.fatura_id) continue;
      faturaDaChave.set(String(d.chave_cte).replace(/\D/g, ''), d);
    }
    onProgress?.(`Procurando CT-es sem lancamento nas faturas: ${Math.min(i + LOTE, chaves.length).toLocaleString('pt-BR')}/${chaves.length.toLocaleString('pt-BR')}`);
  }
  const faturaIds = [...new Set([...faturaDaChave.values()].map((d) => d.fatura_id))];
  const lancamentoDaFatura = new Map();
  for (let i = 0; i < faturaIds.length; i += LOTE) {
    const { data, error } = await client.from('financeiro_pagamentos')
      .select('fatura_id,data_lancamento,data_pagamento,lancamento_contabil')
      .in('fatura_id', faturaIds.slice(i, i + LOTE));
    if (error) throw new Error(`Erro ao ler lancamentos das faturas: ${error.message}`);
    for (const p of data || []) {
      const data = p.data_lancamento || p.data_pagamento;
      if (!data) continue;
      const atual = lancamentoDaFatura.get(p.fatura_id);
      if (!atual || String(data) < String(atual.data_lancamento)) lancamentoDaFatura.set(p.fatura_id, { data_lancamento: String(data).slice(0, 10), lancamento_contabil: p.lancamento_contabil });
    }
  }
  const resultado = new Map();
  for (const [chave, d] of faturaDaChave) {
    resultado.set(chave, { numero_fatura: d.numero_fatura, ...(lancamentoDaFatura.get(d.fatura_id) || {}) });
  }
  return resultado;
}

// ---------------------------------------------------------------- snapshots (historico)
const SNAP = 'provisao_ctes_snapshots';
const SNAP_ITENS = 'provisao_ctes_snapshot_itens';
const AVISO_SNAP = 'Tabela provisao_ctes_snapshots nao existe: aplique a migration supabase/migrations/20261105_004_provisao_ctes_snapshots.sql.';

function erroSnap(error, acao) {
  if (tabelaAusente(error?.message)) return new Error(AVISO_SNAP);
  return new Error(`Erro ao ${acao}: ${error?.message || error}`);
}

export async function salvarSnapshotProvisao(cabecalho, itens = [], onProgress) {
  const client = getSupabaseClient();
  const { data, error } = await client.from(SNAP).insert(cabecalho).select('id').single();
  if (error) throw erroSnap(error, 'salvar a provisao');
  const id = data.id;
  try {
    for (let i = 0; i < itens.length; i += PAGINA) {
      const lote = itens.slice(i, i + PAGINA).map((it) => ({ snapshot_id: id, tipo: it.tipo, dados: it.dados }));
      const { error: e } = await client.from(SNAP_ITENS).insert(lote);
      if (e) throw e;
      onProgress?.(`Salvando provisao: ${Math.min(i + PAGINA, itens.length).toLocaleString('pt-BR')}/${itens.length.toLocaleString('pt-BR')} linhas`);
    }
  } catch (e) {
    await client.from(SNAP).delete().eq('id', id);
    throw erroSnap(e, 'salvar as linhas da provisao');
  }
  return id;
}

export async function listarSnapshotsProvisao() {
  const client = getSupabaseClient();
  const { data, error } = await client.from(SNAP)
    .select('id,competencia,descricao,qtd_provisao,valor_provisao,qtd_nf_sem_cte,valor_estimado_nf_sem_cte,criado_por,criado_em')
    .order('competencia', { ascending: false }).order('criado_em', { ascending: false }).limit(200);
  if (error) {
    if (tabelaAusente(error.message)) return { lista: [], aviso: AVISO_SNAP };
    throw erroSnap(error, 'listar provisoes salvas');
  }
  return { lista: data || [] };
}

export async function carregarSnapshotProvisao(id, onProgress) {
  const client = getSupabaseClient();
  const { data: cab, error } = await client.from(SNAP).select('*').eq('id', id).single();
  if (error) throw erroSnap(error, 'abrir a provisao salva');
  const itens = await paginarPorId(() => client.from(SNAP_ITENS).select('id,tipo,dados').eq('snapshot_id', id));
  onProgress?.(`Provisao salva: ${itens.length.toLocaleString('pt-BR')} linhas`);
  return { cabecalho: cab, itens };
}

export async function excluirSnapshotProvisao(id) {
  const client = getSupabaseClient();
  const { error } = await client.from(SNAP).delete().eq('id', id);
  if (error) throw erroSnap(error, 'excluir a provisao salva');
}

// ---------------------------------------------------------------- analise de competencia

// Partidas SAP (ctes_lancamentos_sap) lançadas num mês específico.
export async function carregarLancamentosDoMes(mes, onProgress) {
  const client = getSupabaseClient();
  const { inicio, fim } = intervaloCompetencia(mes);
  const todos = await paginarPorId(() =>
    client.from(TABELA)
      .select('id,cnpj_emitente,numero_cte,serie_cte,lancamento_contabil,data_lancamento,montante,empresa')
      .gte('data_lancamento', inicio)
      .lt('data_lancamento', fim)
  );
  if (onProgress) onProgress(`Partidas do mês: ${todos.length.toLocaleString('pt-BR')}`);
  return todos;
}

// CTEs na base realizado_local_ctes para os CNPJs informados, cobrindo um janela de ~18 meses
// em torno da competência de referência (para encontrar CTEs atrasados ou adiantados).
export async function buscarCtesBaseParaAnalise(cnpjs, competenciaRef, onProgress) {
  const client = getSupabaseClient();
  const [ano, mes] = competenciaRef.split('-').map(Number);
  // Janela: 4 meses antes + 1 mes depois (janela menor evita timeout na tabela grande)
  const mesIni = mes - 4;
  const dataInicio = mesIni > 0
    ? `${ano}-${String(mesIni).padStart(2, '0')}-01`
    : `${ano - 1}-${String(mesIni + 12).padStart(2, '0')}-01`;
  const mesFim = mes + 1 > 12 ? 1 : mes + 1;
  const anoFim = mes + 1 > 12 ? ano + 1 : ano;
  const dataFim = `${anoFim}-${String(mesFim).padStart(2, '0')}-01`;

  const unicos = [...new Set(cnpjs.map(cnpj14).filter(Boolean))];
  const todos = [];
  // LOTE=3 para nao sobrecarregar a query com muitos CNPJs ao mesmo tempo
  const LOTE = 3;
  for (let i = 0; i < unicos.length; i += LOTE) {
    const chunk = unicos.slice(i, i + LOTE);
    let ultimo = null;
    for (;;) {
      let q = client.from('realizado_local_ctes')
        .select('id,numero_cte,cnpj_transportadora,data_emissao,valor_cte,transportadora')
        .in('cnpj_transportadora', chunk)
        .gte('data_emissao', dataInicio)
        .lt('data_emissao', dataFim)
        .order('id').limit(PAGINA);
      if (ultimo) q = q.gt('id', ultimo);
      const { data, error } = await q;
      if (error) throw new Error(`Erro ao buscar CTEs na base: ${error.message}`);
      todos.push(...(data || []));
      if ((data || []).length < PAGINA) break;
      ultimo = data[data.length - 1].id;
    }
    if (onProgress) onProgress(`Buscando CTEs na base: ${Math.min(i + LOTE, unicos.length)} de ${unicos.length} transportadoras`);
  }
  return todos;
}
