import { getSupabaseClient } from '../lib/supabaseClient';
import { gravarConferencia, hojeBrasilia, janelaPendente, lerListaFaturas, reconferirPendentes } from '../utils/conferenciaFaturasEmail';

const MIGRATION = 'Aplicar a migration supabase/migrations/20261202_003_conferencia_faturas_email.sql.';
export const TAREFA_CONFERENCIA = 'CONFERENCIA_FATURAS_EMAIL';

function cliente() {
  const c = getSupabaseClient();
  if (!c) throw new Error('Supabase não configurado.');
  return c;
}
const erro = (e) => new Error(/does not exist|schema cache|not find/i.test(e?.message || '') ? `Painel ainda sem tabela. ${MIGRATION}` : (e?.message || String(e)));

export async function carregarTarefaConferencia() {
  const { data, error } = await cliente().from('ia_tarefas_fixas').select('*').eq('id', TAREFA_CONFERENCIA).maybeSingle();
  if (error) throw erro(error);
  return data;
}

export async function salvarTarefaConferencia(id, campos) {
  const { data, error } = await cliente().from('ia_tarefas_fixas').update({ ...campos, updated_at: new Date().toISOString() }).eq('id', id).select('*').single();
  if (error) throw erro(error);
  return data;
}

export async function ultimasRodadasConferencia(limite = 10) {
  const { data, error } = await cliente().from('conferencia_faturas_rodadas').select('*').order('executado_em', { ascending: false }).limit(limite);
  if (error) throw erro(error);
  return data || [];
}

// status: 'PENDENTES' (nao integradas + valor diferente), um status especifico ou 'TODAS'. desde: recebidas a partir de (AAAA-MM-DD).
export async function listarConferencia({ status = 'PENDENTES', desde = null } = {}) {
  let q = cliente().from('conferencia_faturas_email').select('*').order('recebido_em', { ascending: false }).limit(5000);
  if (status === 'PENDENTES') q = q.in('status', ['NAO_INTEGRADA', 'VALOR_DIVERGENTE']);
  else if (status !== 'TODAS') q = q.eq('status', status);
  if (desde) q = q.gte('recebido_em', `${desde}T03:00:00Z`);
  const { data, error } = await q;
  if (error) throw erro(error);
  return data || [];
}

export async function marcarTratada(linha, { usuario, observacao }) {
  const { data, error } = await cliente().from('conferencia_faturas_email').update({
    status: 'IGNORADA', observacao: observacao || linha.observacao || null, tratado_por: usuario || null, tratado_em: new Date().toISOString(),
  }).eq('id', linha.id).select('*').single();
  if (error) throw erro(error);
  return data;
}

export async function reabrirLinha(linha) {
  const { data, error } = await cliente().from('conferencia_faturas_email').update({
    status: linha.fatura_id ? 'VALOR_DIVERGENTE' : 'NAO_INTEGRADA', tratado_por: null, tratado_em: null,
  }).eq('id', linha.id).select('*').single();
  if (error) throw erro(error);
  return data;
}

export async function reconferirAgora() {
  return reconferirPendentes(cliente());
}

export async function janelaSugerida(defasagem) {
  return janelaPendente(cliente(), hojeBrasilia(), defasagem || 2);
}

// Upload da lista direto no painel (quando a IA entregou o arquivo por fora).
export async function importarLista({ arquivo, inicio, fim, caixas, usuario }) {
  const XLSX = await import('xlsx');
  const linhas = lerListaFaturas(XLSX, await arquivo.arrayBuffer(), arquivo.name);
  return gravarConferencia(cliente(), linhas, { inicio, fim, caixas, executadoPor: usuario });
}
