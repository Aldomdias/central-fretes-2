import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import { chaveDoXml, partesDaChave } from '../utils/chaveCteXml';

export { chaveDoXml, partesDaChave };

// Fila do robo de partidas (sap_reprocessar_chaves): CT-e cujo XML foi mandado a Verum pela fatura. O robo
// reprocessa a chave na ZMMCTE_PED_LOG na rodada seguinte (a cada 10 min) e marca quando a partida sai.
const TABELA = 'sap_reprocessar_chaves';
const tabelaAusente = (m = '') => /relation .* does not exist|could not find the table|schema cache|42P01|PGRST205/i.test(String(m));

export async function registrarChavesParaReprocessar(chaves = [], { omsInvoiceId = '', numeroFatura = '', usuario = '' } = {}) {
  const unicas = [...new Set(chaves.map((c) => String(c || '').replace(/\D/g, '')).filter((c) => c.length === 44))];
  if (!unicas.length || !isSupabaseConfigured()) return { registradas: 0 };
  const agora = new Date().toISOString();
  // Reenviar a mesma chave volta ela para PENDENTE (nova tentativa), sem perder quem criou.
  const linhas = unicas.map((chave) => ({
    chave_cte: chave, ...partesDaChave(chave), oms_invoice_id: omsInvoiceId ? String(omsInvoiceId) : null,
    numero_fatura: numeroFatura || null, status: 'PENDENTE', tentativas: 0, motivo: null, criado_por: usuario || null, criado_em: agora, atualizado_em: agora,
  }));
  const { error } = await getSupabaseClient().from(TABELA).upsert(linhas, { onConflict: 'chave_cte' });
  if (error) {
    if (tabelaAusente(error.message)) return { registradas: 0, aviso: 'Fila do robo ainda nao criada (migration 20261129_001_sap_reprocessar_chaves.sql).' };
    throw new Error(`Erro ao colocar as chaves na fila do robo: ${error.message}`);
  }
  return { registradas: linhas.length };
}

export async function listarChavesReprocessarDaFatura(omsInvoiceId) {
  if (!omsInvoiceId || !isSupabaseConfigured()) return [];
  const { data, error } = await getSupabaseClient().from(TABELA)
    .select('chave_cte,numero_cte,serie_cte,status,tentativas,ultima_tentativa,miro,data_lancamento,motivo,criado_em')
    .eq('oms_invoice_id', String(omsInvoiceId)).order('criado_em', { ascending: false }).limit(200);
  if (error) return [];
  return data || [];
}

// Painel da fila (Automacao > Fila de XML): todas as chaves desde uma data (paginado).
export async function listarFilaReprocessar({ desde = null } = {}) {
  if (!isSupabaseConfigured()) return [];
  const client = getSupabaseClient();
  const linhas = [];
  for (let inicio = 0; inicio < 100000; inicio += 1000) {
    let q = client.from(TABELA)
      .select('chave_cte,cnpj_emitente,numero_cte,serie_cte,numero_fatura,oms_invoice_id,status,tentativas,ultima_tentativa,miro,data_lancamento,motivo,criado_por,criado_em,atualizado_em')
      .order('criado_em', { ascending: false }).range(inicio, inicio + 999);
    if (desde) q = q.gte('criado_em', desde);
    const { data, error } = await q;
    if (error) {
      if (tabelaAusente(error.message)) return [];
      throw new Error(`Erro ao ler a fila do robo: ${error.message}`);
    }
    linhas.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return linhas;
}

// Devolve chaves para a fila (ex.: "sem partida" depois de corrigir o problema no SAP): nova tentativa com prazo novo.
export async function devolverParaFila(chaves = []) {
  const lista = [...new Set(chaves.filter(Boolean))];
  if (!lista.length || !isSupabaseConfigured()) return 0;
  const agora = new Date().toISOString();
  for (let i = 0; i < lista.length; i += 200) {
    const { error } = await getSupabaseClient().from(TABELA)
      .update({ status: 'PENDENTE', tentativas: 0, motivo: null, criado_em: agora, atualizado_em: agora })
      .in('chave_cte', lista.slice(i, i + 200));
    if (error) throw new Error(`Erro ao devolver para a fila: ${error.message}`);
  }
  return lista.length;
}
