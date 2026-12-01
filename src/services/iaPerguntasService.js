import { getSupabaseClient } from '../lib/supabaseClient';

export const CATEGORIAS_PERGUNTA = [
  { chave: 'FATURA', label: 'Fatura', dicaReferencia: 'Número da fatura' },
  { chave: 'AUDITORIA', label: 'Auditoria / Robô', dicaReferencia: 'Número da fatura ou transportadora' },
  { chave: 'CTE', label: 'CT-e', dicaReferencia: 'Chave ou número do CT-e' },
  { chave: 'TABELA', label: 'Tabela de frete', dicaReferencia: 'Transportadora / origem' },
  { chave: 'AMD', label: 'Cálculo AMD', dicaReferencia: 'CT-e, fatura ou transportadora' },
  { chave: 'GERAL', label: 'Outro assunto', dicaReferencia: 'Opcional' },
];

export const STATUS_PERGUNTA = {
  PENDENTE: { label: 'Aguardando IA', cor: '#b7791f' },
  EM_ANALISE: { label: 'IA analisando', cor: '#3182ce' },
  RESPONDIDA: { label: 'Respondida', cor: '#2f855a' },
  AGUARDANDO_HUMANO: { label: 'Precisa da equipe', cor: '#c05621' },
  ERRO: { label: 'Erro', cor: '#c53030' },
  ENCERRADA: { label: 'Encerrada', cor: '#718096' },
};

const MIGRATION = 'Aplicar a migration supabase/migrations/20261201_003_ia_perguntas.sql.';

function cliente() {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase não configurado.');
  return supabase;
}

function erroAmigavel(error) {
  const msg = error?.message || String(error || '');
  if (/ia_perguntas/.test(msg) && /does not exist|schema cache|not find/i.test(msg)) return new Error(`Tabela de perguntas não existe. ${MIGRATION}`);
  return new Error(msg);
}

const agora = () => new Date().toISOString();

export async function listarPerguntas({ sessao, todas = false, limite = 300 } = {}) {
  let q = cliente().from('ia_perguntas').select('*').order('criado_em', { ascending: false }).limit(limite);
  if (!todas) q = q.eq('usuario_id', String(sessao?.id || ''));
  const { data, error } = await q;
  if (error) throw erroAmigavel(error);
  return data || [];
}

export async function criarPergunta({ sessao, categoria, referencia, pergunta }) {
  const texto = String(pergunta || '').trim();
  if (texto.length < 10) throw new Error('Descreva a pergunta com um pouco mais de detalhe.');
  const nome = sessao?.nome || sessao?.email || 'Usuário';
  const { data, error } = await cliente().from('ia_perguntas').insert({
    usuario_id: sessao?.id ? String(sessao.id) : null,
    usuario_nome: nome,
    usuario_email: sessao?.email || '',
    categoria: categoria || 'GERAL',
    referencia: String(referencia || '').trim() || null,
    pergunta: texto,
    mensagens: [{ autor: 'usuario', nome, texto, em: agora() }],
  }).select('*').single();
  if (error) throw erroAmigavel(error);
  return data;
}

// Usuario replica (ou pede mais detalhe): volta para a fila da IA.
export async function replicarPergunta({ pergunta, sessao, texto }) {
  const conteudo = String(texto || '').trim();
  if (!conteudo) throw new Error('Escreva a mensagem.');
  const mensagens = [...(pergunta.mensagens || []), { autor: 'usuario', nome: sessao?.nome || sessao?.email || 'Usuário', texto: conteudo, em: agora() }];
  const { data, error } = await cliente().from('ia_perguntas').update({
    mensagens, status: 'PENDENTE', tentativas: 0, erro: null, atualizado_em: agora(), encerrado_em: null,
  }).eq('id', pergunta.id).select('*').single();
  if (error) throw erroAmigavel(error);
  return data;
}

// Resposta da equipe (gestao) a uma pergunta que a IA nao resolveu.
export async function responderComoEquipe({ pergunta, sessao, texto, encerrar = true }) {
  const conteudo = String(texto || '').trim();
  if (!conteudo) throw new Error('Escreva a resposta.');
  const nome = sessao?.nome || sessao?.email || 'Equipe';
  const mensagens = [...(pergunta.mensagens || []), { autor: 'humano', nome, texto: conteudo, em: agora() }];
  const { data, error } = await cliente().from('ia_perguntas').update({
    mensagens, resposta: conteudo, status: encerrar ? 'ENCERRADA' : 'RESPONDIDA', respondido_em: agora(), atualizado_em: agora(),
    encerrado_em: encerrar ? agora() : null,
  }).eq('id', pergunta.id).select('*').single();
  if (error) throw erroAmigavel(error);
  return data;
}

export async function avaliarResposta({ pergunta, util }) {
  const { data, error } = await cliente().from('ia_perguntas').update({ util, atualizado_em: agora() }).eq('id', pergunta.id).select('*').single();
  if (error) throw erroAmigavel(error);
  return data;
}

export async function encerrarPergunta({ pergunta }) {
  const { data, error } = await cliente().from('ia_perguntas').update({ status: 'ENCERRADA', encerrado_em: agora(), atualizado_em: agora() }).eq('id', pergunta.id).select('*').single();
  if (error) throw erroAmigavel(error);
  return data;
}

export async function reenviarParaIa({ pergunta }) {
  const { data, error } = await cliente().from('ia_perguntas').update({ status: 'PENDENTE', tentativas: 0, erro: null, atualizado_em: agora() }).eq('id', pergunta.id).select('*').single();
  if (error) throw erroAmigavel(error);
  return data;
}

export async function ultimaRodadaIa() {
  const { data, error } = await cliente().from('ia_perguntas_rodadas').select('*').order('iniciado_em', { ascending: false }).limit(1).maybeSingle();
  if (error) return null;
  return data;
}

export async function processarAgora() {
  const resp = await fetch('/api/ia-perguntas?agora=1');
  const corpo = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(corpo?.erro || `Falha HTTP ${resp.status}.`);
  return corpo;
}
