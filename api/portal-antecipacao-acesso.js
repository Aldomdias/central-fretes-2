/**
 * Gestão do acesso (usuário e senha) da transportadora ao Painel de antecipação — chamada pela tela de Transportadoras.
 * As tabelas de usuário/sessão não têm acesso pela anon key; aqui a service_role grava, depois de identificar o
 * usuário do app (mesma identificação de api/oms-faturas.js: sessão do Supabase ou login legado ativo).
 *
 * POST /api/portal-antecipacao-acesso  { acao: 'status' | 'gerar' | 'desativar', transportadoraId, usuarioEmail }
 *   gerar: cria o usuário (CNPJ principal) ou troca a senha; devolve a senha UMA vez; revoga os links antigos por token.
 */
import { createClient } from '@supabase/supabase-js';
import { desativarAcesso, gerarAcesso, statusAcesso } from './_portalAcesso.mjs';

const tabelaAusente = (m = '') => /relation .* does not exist|could not find the table|schema cache|42P01|PGRST205/i.test(String(m));

function corpoDe(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  return {};
}

async function usuarioAutenticado(db, req, body) {
  const m = /^Bearer\s+(.+)$/i.exec(String(req.headers.authorization || ''));
  if (m) {
    const { data, error } = await db.auth.getUser(m[1]);
    if (!error && data?.user) return { id: data.user.id, nome: data.user.user_metadata?.nome || data.user.email || '' };
  }
  const email = String(body?.usuarioEmail || '').trim().toLowerCase();
  if (email) {
    const { data } = await db.from('usuarios_central').select('id, nome, email, ativo').eq('email', email).maybeSingle();
    if (data && data.ativo !== false) return { id: String(data.id), nome: data.nome || data.email };
  }
  return null;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, erro: 'Método não permitido.' });
  try {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !chave) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY não configuradas.');
    const db = createClient(url, chave, { auth: { persistSession: false } });
    const body = corpoDe(req);
    const usuario = await usuarioAutenticado(db, req, body);
    if (!usuario) return res.status(401).json({ ok: false, erro: 'Sessão inválida. Entre novamente no sistema.' });
    const id = String(body.transportadoraId || '').trim();
    if (!id) return res.status(400).json({ ok: false, erro: 'Informe a transportadora.' });

    if (body.acao === 'status') return res.status(200).json({ ok: true, acesso: await statusAcesso(db, id) });

    if (body.acao === 'desativar') {
      await desativarAcesso(db, id);
      return res.status(200).json({ ok: true, acesso: await statusAcesso(db, id) });
    }

    if (body.acao === 'gerar') {
      let r = await db.from('transportadoras').select('id,nome,cnpj,faz_antecipacao').eq('id', id).maybeSingle();
      if (r.error) throw r.error;
      const t = r.data;
      if (!t) return res.status(404).json({ ok: false, erro: 'Transportadora não encontrada.' });
      if (t.faz_antecipacao !== true) return res.status(400).json({ ok: false, erro: 'Ligue primeiro "Transportadora que faz antecipação de faturas".' });
      const { login, senha } = await gerarAcesso(db, t, usuario.nome);
      // Com usuário e senha, os links antigos (por token) deixam de valer.
      await db.from('transportadora_portal_antecipacao_tokens').update({ revogado: true, revogado_por: `${usuario.nome} (acesso por senha)`, revogado_em: new Date().toISOString() })
        .eq('transportadora_id', id).eq('revogado', false);
      return res.status(200).json({ ok: true, login, senha, acesso: await statusAcesso(db, id) });
    }
    return res.status(400).json({ ok: false, erro: 'Ação desconhecida.' });
  } catch (e) {
    if (tabelaAusente(e?.message)) return res.status(500).json({ ok: false, erro: 'A migration 20261202_001_portal_antecipacao_acesso.sql ainda não foi aplicada no Supabase.' });
    console.error('[portal-antecipacao-acesso]', e?.message);
    return res.status(500).json({ ok: false, erro: e?.message || 'Falha inesperada.' });
  }
}
