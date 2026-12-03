/**
 * Acesso da transportadora ao Painel de antecipação por usuário e senha (no lugar do link com token).
 * - Usuário = CNPJ principal da transportadora (14 dígitos); senha aleatória gerada pela Central e mostrada UMA vez.
 * - Senha guardada só como hash scrypt com sal; tabelas sem acesso pela anon key (só a service_role, no servidor).
 * - Sessão em cookie HttpOnly/Secure/SameSite=Lax, válido só em /api/portal-antecipacao; no banco fica o sha256 do
 *   valor do cookie (quem lê o banco não consegue entrar com ele).
 * - 5 senhas erradas seguidas bloqueiam o usuário por 15 minutos.
 * Usado por api/portal-antecipacao/[token].js e api/portal-antecipacao-acesso.js ("_" no nome: não vira rota).
 */
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';

export const COOKIE_SESSAO = 'pa_sessao';
export const CAMINHO_COOKIE = '/api/portal-antecipacao';
export const DURACAO_SESSAO_S = 12 * 3600;
export const MAX_TENTATIVAS = 5;
export const BLOQUEIO_MIN = 15;
const TABELA_USUARIOS = 'transportadora_portal_usuarios';
const TABELA_SESSOES = 'transportadora_portal_sessoes';

// Sem letras/números que se confundem (0/O, 1/l/I).
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export function gerarSenha(tamanho = 12) {
  let s = '';
  for (let i = 0; i < tamanho; i += 1) s += ALFABETO[randomInt(ALFABETO.length)];
  return s;
}

export const normalizarLogin = (v) => String(v || '').replace(/\D/g, '');

export function hashSenha(senha, sal = randomBytes(16).toString('hex')) {
  return { sal, hash: scryptSync(String(senha), sal, 64).toString('hex') };
}

export function conferirSenha(senha, hash, sal) {
  if (!hash || !sal) return false;
  const esperado = Buffer.from(String(hash), 'hex');
  const calculado = scryptSync(String(senha || ''), sal, 64);
  return esperado.length === calculado.length && timingSafeEqual(esperado, calculado);
}

export const hashToken = (t) => createHash('sha256').update(String(t)).digest('hex');

export function lerCookie(cabecalho, nome) {
  const partes = String(cabecalho || '').split(';');
  for (const p of partes) {
    const i = p.indexOf('=');
    if (i > 0 && p.slice(0, i).trim() === nome) return decodeURIComponent(p.slice(i + 1).trim());
  }
  return '';
}

export function cookieSessao(valor, maxAge = DURACAO_SESSAO_S) {
  return `${COOKIE_SESSAO}=${encodeURIComponent(valor)}; Path=${CAMINHO_COOKIE}; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
export const cookieSair = () => cookieSessao('', 0);

// Bloqueado agora? (tentativas erradas recentes)
export const bloqueado = (u, agora = Date.now()) => Boolean(u?.bloqueado_ate) && new Date(u.bloqueado_ate).getTime() > agora;

/** Confere login e senha. Devolve { ok, usuario, sessao (valor do cookie) } ou { ok:false, motivo }. */
export async function entrar(db, { login, senha, ip = '' }) {
  const l = normalizarLogin(login);
  const generico = { ok: false, motivo: 'Usuário ou senha inválidos.' };
  if (!l || !senha) return generico;
  const { data: u, error } = await db.from(TABELA_USUARIOS).select('*').eq('login', l).maybeSingle();
  if (error) throw error;
  if (!u || !u.ativo) return generico;
  if (bloqueado(u)) return { ok: false, motivo: `Acesso bloqueado por excesso de tentativas. Tente de novo em ${BLOQUEIO_MIN} minutos.` };
  if (!conferirSenha(senha, u.senha_hash, u.senha_sal)) {
    const tentativas = Number(u.tentativas_falhas || 0) + 1;
    await db.from(TABELA_USUARIOS).update({
      tentativas_falhas: tentativas >= MAX_TENTATIVAS ? 0 : tentativas,
      bloqueado_ate: tentativas >= MAX_TENTATIVAS ? new Date(Date.now() + BLOQUEIO_MIN * 60000).toISOString() : null,
    }).eq('id', u.id);
    return generico;
  }
  const valor = randomBytes(32).toString('hex');
  const agora = new Date();
  const { error: eSes } = await db.from(TABELA_SESSOES).insert({
    token_hash: hashToken(valor), usuario_id: u.id, transportadora_id: u.transportadora_id,
    expira_em: new Date(agora.getTime() + DURACAO_SESSAO_S * 1000).toISOString(), ip: String(ip || '').slice(0, 64) || null,
  });
  if (eSes) throw eSes;
  await db.from(TABELA_USUARIOS).update({ tentativas_falhas: 0, bloqueado_ate: null, ultimo_login_em: agora.toISOString(), acessos: Number(u.acessos || 0) + 1 }).eq('id', u.id);
  return { ok: true, usuario: u, sessao: valor };
}

/** Sessão válida do cookie -> { usuario, sessao } ou null. */
export async function sessaoAtual(db, cookieHeader) {
  const valor = lerCookie(cookieHeader, COOKIE_SESSAO);
  if (!/^[0-9a-f]{64}$/.test(valor)) return null;
  const { data: s } = await db.from(TABELA_SESSOES).select('*').eq('token_hash', hashToken(valor)).maybeSingle();
  if (!s || s.encerrada_em || new Date(s.expira_em).getTime() <= Date.now()) return null;
  const { data: u } = await db.from(TABELA_USUARIOS).select('id,transportadora_id,login,ativo').eq('id', s.usuario_id).maybeSingle();
  if (!u || !u.ativo) return null;
  return { usuario: u, sessao: s };
}

export async function sair(db, cookieHeader) {
  const valor = lerCookie(cookieHeader, COOKIE_SESSAO);
  if (/^[0-9a-f]{64}$/.test(valor)) await db.from(TABELA_SESSOES).update({ encerrada_em: new Date().toISOString() }).eq('token_hash', hashToken(valor));
}

/** Gera (ou troca) a senha da transportadora. Encerra as sessões abertas. Devolve { login, senha } — a senha só aqui. */
export async function gerarAcesso(db, transportadora, por = '') {
  const login = normalizarLogin(transportadora.cnpj);
  if (login.length !== 14) throw new Error('A transportadora precisa ter o CNPJ principal (14 dígitos) no cadastro: ele é o usuário de acesso.');
  const senha = gerarSenha();
  const { sal, hash } = hashSenha(senha);
  const agora = new Date().toISOString();
  const { data: existente } = await db.from(TABELA_USUARIOS).select('id').eq('transportadora_id', String(transportadora.id)).maybeSingle();
  const campos = {
    transportadora_id: String(transportadora.id), transportadora: transportadora.nome || null, login,
    senha_hash: hash, senha_sal: sal, ativo: true, tentativas_falhas: 0, bloqueado_ate: null, senha_gerada_por: por || null, senha_gerada_em: agora,
  };
  const { data: u, error } = existente
    ? await db.from(TABELA_USUARIOS).update(campos).eq('id', existente.id).select('id').single()
    : await db.from(TABELA_USUARIOS).insert({ ...campos, criado_por: por || null }).select('id').single();
  if (error) {
    if (/duplicate key|unique/i.test(error.message || '')) throw new Error(`O CNPJ ${login} já é usuário de outra transportadora no painel.`);
    throw error;
  }
  await db.from(TABELA_SESSOES).update({ encerrada_em: agora }).eq('usuario_id', u.id).is('encerrada_em', null);
  return { login, senha };
}

export async function desativarAcesso(db, transportadoraId) {
  const agora = new Date().toISOString();
  const { data: u } = await db.from(TABELA_USUARIOS).update({ ativo: false }).eq('transportadora_id', String(transportadoraId)).select('id').maybeSingle();
  if (u) await db.from(TABELA_SESSOES).update({ encerrada_em: agora }).eq('usuario_id', u.id).is('encerrada_em', null);
}

export async function statusAcesso(db, transportadoraId) {
  const { data, error } = await db.from(TABELA_USUARIOS)
    .select('login,ativo,criado_em,criado_por,senha_gerada_em,senha_gerada_por,ultimo_login_em,acessos,bloqueado_ate')
    .eq('transportadora_id', String(transportadoraId)).maybeSingle();
  if (error) throw error;
  return data || null;
}
