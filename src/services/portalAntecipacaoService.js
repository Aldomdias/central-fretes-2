// Link do Painel de antecipação da transportadora (/api/portal-antecipacao/<token>).
// Um link ativo por transportadora: gerar de novo revoga o anterior. O portal valida o token no servidor.
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import { urlBaseApp } from '../utils/urlBaseApp';

const TABELA = 'transportadora_portal_antecipacao_tokens';
const tabelaAusente = (m = '') => /relation .* does not exist|could not find the table|schema cache|42P01|PGRST205/i.test(String(m));
const erroMigration = () => new Error('A migration 20261201_001_portal_antecipacao_tokens.sql ainda não foi aplicada no Supabase.');

export function gerarTokenPortal() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function urlPortalAntecipacao(token) {
  return token ? `${urlBaseApp()}/api/portal-antecipacao/${token}` : '';
}

/** Token ativo (não revogado, não expirado) da transportadora, ou null. */
export async function buscarTokenAtivo(transportadoraId) {
  if (!transportadoraId || !isSupabaseConfigured()) return null;
  const { data, error } = await getSupabaseClient().from(TABELA)
    .select('id,token,criado_por,criado_em,expira_em,acessos,ultimo_acesso_em')
    .eq('transportadora_id', String(transportadoraId)).eq('revogado', false)
    .order('criado_em', { ascending: false }).limit(5);
  if (error) { if (tabelaAusente(error.message)) throw erroMigration(); throw new Error(error.message); }
  const agora = Date.now();
  return (data || []).find((t) => !t.expira_em || new Date(t.expira_em).getTime() > agora) || null;
}

export async function revogarTokens(transportadoraId, usuario = '') {
  if (!transportadoraId || !isSupabaseConfigured()) return;
  const { error } = await getSupabaseClient().from(TABELA)
    .update({ revogado: true, revogado_por: usuario || null, revogado_em: new Date().toISOString() })
    .eq('transportadora_id', String(transportadoraId)).eq('revogado', false);
  if (error) { if (tabelaAusente(error.message)) throw erroMigration(); throw new Error(error.message); }
}

/** Gera um link novo (revoga o anterior). expiraEmDias vazio = sem prazo. */
export async function gerarTokenAntecipacao(transportadora, usuario = '', expiraEmDias = null) {
  if (!isSupabaseConfigured()) throw new Error('Supabase não configurado.');
  if (!transportadora?.id) throw new Error('Transportadora não informada.');
  await revogarTokens(transportadora.id, usuario);
  const dias = Number(expiraEmDias);
  const linha = {
    token: gerarTokenPortal(),
    transportadora_id: String(transportadora.id),
    transportadora: transportadora.nome || null,
    criado_por: usuario || null,
    expira_em: dias > 0 ? new Date(Date.now() + dias * 86400000).toISOString() : null,
  };
  const { data, error } = await getSupabaseClient().from(TABELA).insert(linha).select('id,token,criado_por,criado_em,expira_em,acessos,ultimo_acesso_em').single();
  if (error) { if (tabelaAusente(error.message)) throw erroMigration(); throw new Error(error.message); }
  return data;
}

// ---- Acesso por usuário e senha (preferido ao link) ----
// As tabelas de usuário/sessão não são visíveis pela anon key: a tela fala com /api/portal-antecipacao-acesso.
export const URL_ACESSO_PORTAL = () => `${urlBaseApp()}/api/portal-antecipacao/acesso`;

async function chamarAcesso(corpo) {
  const supabase = getSupabaseClient();
  const { data } = supabase ? await supabase.auth.getSession() : { data: null };
  const token = data?.session?.access_token || '';
  const { carregarSessao } = await import('../utils/authLocal');
  const resp = await fetch('/api/portal-antecipacao-acesso', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ ...corpo, usuarioEmail: carregarSessao()?.email || '' }),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || json.ok === false) throw new Error(json.erro || `Falha ${resp.status} ao falar com o portal.`);
  return json;
}

export const statusAcessoPortal = (transportadoraId) => chamarAcesso({ acao: 'status', transportadoraId: String(transportadoraId) }).then((r) => r.acesso);
export const gerarAcessoPortal = (transportadoraId) => chamarAcesso({ acao: 'gerar', transportadoraId: String(transportadoraId) });
export const desativarAcessoPortal = (transportadoraId) => chamarAcesso({ acao: 'desativar', transportadoraId: String(transportadoraId) }).then((r) => r.acesso);
