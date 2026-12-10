import {
  listarUsuariosSupabase,
  registrarUltimoLoginSupabase,
  salvarUsuariosSupabase,
  usuarioSupabaseDisponivel,
} from '../services/usuariosSupabaseService';
import { getSupabaseClient } from '../lib/supabaseClient';

const USERS_KEY = 'central_fretes_usuarios_v1';
const SESSION_KEY = 'central_fretes_sessao_v1';
const ADMIN_EMAIL = 'aldo.dias@cantu.inc';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export const MODULOS_SISTEMA = [
  { chave: 'dashboard', label: 'Dashboard', grupo: 'Geral' },
  { chave: 'conceito-app', label: 'Conceito visual', grupo: 'Geral' },
  { chave: 'simulador', label: 'Simulador', grupo: 'Fretes' },
  { chave: 'simulador-reversa', label: 'Simulador Reversa', grupo: 'Fretes' },
  { chave: 'produtos-catalogo', label: 'Catálogo de Produtos', grupo: 'Fretes' },
  { chave: 'tabelas-negociacao', label: 'Tabelas em Negociação', grupo: 'Suprimentos' },
  { chave: 'cte', label: 'CT-e', grupo: 'Auditoria' },
  { chave: 'cte-origem-destino', label: 'CT-e Origem x Destino', grupo: 'Auditoria' },
  { chave: 'auditoria-cte', label: 'Laboratorio Auditoria CT-e', grupo: 'Auditoria' },
  { chave: 'auditoria-ecommerce', label: 'Auditoria E-commerce', grupo: 'Auditoria' },
  { chave: 'tracking', label: 'Tracking', grupo: 'Operação' },
  { chave: 'tracking-prazos', label: 'Acompanhamento de Entregas', grupo: 'Operação' },
  { chave: 'torre-controle', label: 'Torre de Controle', grupo: 'Operação' },
  { chave: 'reajustes', label: 'Reajustes', grupo: 'Fretes' },
  { chave: 'avaliacao-prazos', label: 'Avaliação de Prazos', grupo: 'Transportadoras' },
  { chave: 'importacao', label: 'Importação', grupo: 'Suprimentos' },
  { chave: 'formatacao', label: 'Formatação de Tabelas', grupo: 'Suprimentos' },
  { chave: 'importar-template', label: 'Importar Template', grupo: 'Suprimentos' },
  { chave: 'importacao-ia-tabelas', label: 'Importação IA de Tabelas', grupo: 'Suprimentos' },
  { chave: 'fracionado-portal', label: 'Portal de Tabelas Fracionado', grupo: 'Suprimentos' },
  { chave: 'tabelas-originais', label: 'Tabelas Originais das Transportadoras', grupo: 'Suprimentos' },
  { chave: 'lotacao', label: 'Gestão de Tabelas Lotação (vigentes)', grupo: 'Lotação' },
  { chave: 'lotacao-cotacao', label: 'Gestão de Tabelas Lotação (cotação)', grupo: 'Lotação' },
  { chave: 'lotacao-operacao', label: 'Lotação Operação', grupo: 'Lotação' },
  { chave: 'lotacao-transgp', label: 'Auditoria TransGP (API)', grupo: 'Lotação' },
  { chave: 'lotacao-auditoria', label: 'Auditoria Lotação', grupo: 'Auditoria' },
  { chave: 'painel-auditoria', label: 'Painel Auditoria', grupo: 'Auditoria' },
  { chave: 'painel-operacao', label: 'Painel Operação', grupo: 'Operação' },
  { chave: 'faturas', label: 'Central Auditoria de Fretes', grupo: 'Auditoria' },
  { chave: 'gestao-auditoria-fretes', label: 'Gestao da Auditoria', grupo: 'Auditoria' },
  { chave: 'financeiro-auditoria', label: 'Central Financeira', grupo: 'Financeiro' },
  { chave: 'provisao', label: 'Provisão de Fretes', grupo: 'Financeiro' },
  { chave: 'prazo-pagamento', label: 'Prazo de Pagamento', grupo: 'Financeiro' },
  { chave: 'metas', label: 'Metas operacionais', grupo: 'Metas' },
  { chave: 'tratativas', label: 'Tratativas', grupo: 'Auditoria' },
  { chave: 'importar-descontos-obtidos', label: 'Importar Descontos Obtidos', grupo: 'Financeiro' },
  { chave: 'painel-descontos-obtidos', label: 'Central de Controle (produtividade e descontos)', grupo: 'Financeiro' },
  { chave: 'autorizacoes-transporte-b2c', label: 'Autorizações Transporte B2C', grupo: 'Operação' },
  { chave: 'autorizacoes-transporte-atacado', label: 'Autorizações Transporte Atacado', grupo: 'Operação' },
  { chave: 'autorizacoes-transporte-lotacao', label: 'Autorizações Lotação', grupo: 'Operação' },
  { chave: 'autorizacoes-suprimentos', label: 'Autorizações Suprimentos', grupo: 'Operação' },
  { chave: 'consulta-ibge', label: 'Consulta IBGE', grupo: 'Cadastros' },
  { chave: 'icms-uf', label: 'Matriz ICMS UF', grupo: 'Cadastros' },
  { chave: 'ferramentas', label: 'Ferramentas', grupo: 'Geral' },
  { chave: 'transportadoras', label: 'Transportadoras', grupo: 'Cadastros' },
  { chave: 'perda-realizado',      label: 'Perda por Transp. Mais Cara', grupo: 'Transportadoras' },
  { chave: 'oportunidade-origem', label: 'Oportunidade de Origem',       grupo: 'Transportadoras' },
  { chave: 'oportunidade-transportadora', label: 'Oportunidade Transportadora', grupo: 'Transportadoras' },
  { chave: 'simular-saida-transportadora', label: 'Simular Saída de Transportadora', grupo: 'Transportadoras' },
  { chave: 'tabela-padrao-b2c', label: 'Tabela Padrão B2C', grupo: 'Transportadoras' },
  { chave: 'rotas-b2c', label: 'Rotas B2C (download)', grupo: 'Transportadoras' },
  { chave: 'gestao-contratos', label: 'Gestão de Contratos', grupo: 'Transportadoras' },
  { chave: 'gestao-base-cte', label: 'Gestão da Base CT-e', grupo: 'Auditoria' },
  { chave: 'alertas-cte-valor', label: 'Alerta CT-e valor alto', grupo: 'Auditoria' },
  { chave: 'alertas-frete-pct', label: 'Frete fracionado — % da NF', grupo: 'Auditoria' },
  { chave: 'consulta-tracking', label: 'Consulta Tracking', grupo: 'Operação' },
  { chave: 'painel-black', label: 'Painel Black', grupo: 'Operação' },
  { chave: 'robos', label: 'Automação (Robôs)', grupo: 'Automação' },
  { chave: 'perguntas-ia', label: 'Perguntas para a IA', grupo: 'Automação' },
  { chave: 'usuarios', label: 'Gestão de Usuários', grupo: 'Administração', somenteAdmin: true },
  { chave: 'usuarios-ativos', label: 'Usuários Ativos', grupo: 'Administração', somenteAdmin: true },
  { chave: 'consumo-sistema', label: 'Consumo do Sistema', grupo: 'Administração', somenteAdmin: true },
];

const CHAVES_MODULOS = MODULOS_SISTEMA.map((modulo) => modulo.chave);
const CHAVES_MODULOS_USUARIO = MODULOS_SISTEMA.filter((modulo) => !modulo.somenteAdmin).map((modulo) => modulo.chave);

export const PERFIS_USUARIO = {
  GESTAO: {
    nome: 'Gestão',
    descricao: 'Acesso total ao sistema e gestão de usuários.',
    paginas: ['*'],
  },
  NEGOCIACAO_FRETES: {
    nome: 'Negociação de Fretes',
    descricao: 'Acesso ao simulador, reajustes, transportadoras e tabelas em negociação.',
    paginas: [
      'dashboard',
      'conceito-app',
      'simulador',
      'simulador-reversa',
      'tabelas-negociacao',
      'fracionado-portal',
      'cte',
      'tracking',
      'torre-controle',
      'reajustes',
      'avaliacao-prazos',
      'perda-realizado',
      'oportunidade-origem',
      'oportunidade-transportadora',
      'simular-saida-transportadora',
      'tabela-padrao-b2c',
      'gestao-contratos',
      'formatacao',
      'importar-template',
      'importacao-ia-tabelas',
      'consulta-ibge',
      'icms-uf',
      'ferramentas',
      'transportadoras',
    ],
  },
  OPERACAO_LOTACAO: {
    nome: 'Operação Lotação',
    descricao: 'Consulta lotação, histórico de cargas, custos adicionais e aprovações.',
    paginas: ['dashboard', 'conceito-app', 'lotacao', 'lotacao-cotacao', 'lotacao-operacao', 'lotacao-transgp', 'autorizacoes-transporte-lotacao', 'painel-operacao', 'tratativas', 'avaliacao-prazos'],
  },
  AUDITORIA_LOTACAO: {
    nome: 'Auditoria Lotação',
    descricao: 'Consulta DIST/CT-e e registro de auditoria.',
    paginas: ['dashboard', 'conceito-app', 'cte', 'auditoria-cte', 'lotacao-auditoria', 'lotacao-transgp', 'painel-auditoria', 'faturas', 'tratativas', 'icms-uf'],
  },
  AUDITORIA_FRETES: {
    nome: 'Auditoria de Fretes',
    descricao: 'Carteira de faturas, reauditoria, vencimentos, DOCCOB e tratativas.',
    paginas: ['dashboard', 'conceito-app', 'cte', 'auditoria-cte', 'painel-auditoria', 'faturas', 'tratativas', 'icms-uf'],
  },
  GESTOR_AUDITORIA_FRETES: {
    nome: 'Gestor de Auditoria de Fretes',
    descricao: 'Gestao de carteiras, produtividade, riscos, vencimentos e SLA.',
    paginas: ['dashboard', 'conceito-app', 'cte', 'auditoria-cte', 'painel-auditoria', 'faturas', 'gestao-auditoria-fretes', 'financeiro-auditoria', 'provisao', 'tratativas', 'gestao-base-cte', 'alertas-cte-valor', 'alertas-frete-pct', 'icms-uf', 'prazo-pagamento', 'importar-descontos-obtidos', 'painel-descontos-obtidos'],
  },
  FINANCEIRO: {
    nome: 'Financeiro',
    descricao: 'Time do Financeiro (fora da auditoria): ve os protocolos dos lotes fechados e da a devolutiva (pago / com problema) de cada fatura.',
    paginas: ['dashboard', 'conceito-app', 'financeiro-auditoria'],
  },
  CONSULTA: {
    nome: 'Consulta',
    descricao: 'Acesso de consulta sem gestão de usuários.',
    paginas: [
      'dashboard',
      'conceito-app',
      'lotacao',
      'lotacao-operacao',
      'consulta-ibge',
      'ferramentas',
      'tracking',
      'torre-controle',
      'reajustes',
      'avaliacao-prazos',
      'perda-realizado',
      'oportunidade-origem',
      'oportunidade-transportadora',
      'simular-saida-transportadora',
      'tabela-padrao-b2c',
      'simulador-reversa',
    ],
  },
};

const DEFAULT_USERS = [
  {
    id: 'user-gestao-aldo',
    nome: 'Aldo Dias',
    email: ADMIN_EMAIL,
    senha: '123456',
    perfil: 'GESTAO',
    permissoesPaginas: ['*'],
    ativo: true,
    criadoEm: new Date().toISOString(),
  },
];

function uid(prefix = 'usr') {
  if (globalThis.crypto?.randomUUID) return `${prefix}-${crypto.randomUUID()}`;
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function limparTexto(valor = '') {
  return String(valor ?? '').trim();
}

function normalizarEmail(email = '') {
  return limparTexto(email).toLowerCase();
}

function filtrarPermissoes(permissoes = [], permiteAdmin = false) {
  if (!Array.isArray(permissoes)) return [];
  if (permissoes.includes('*')) return permiteAdmin ? ['*'] : CHAVES_MODULOS_USUARIO;

  const permitidas = permiteAdmin ? CHAVES_MODULOS : CHAVES_MODULOS_USUARIO;
  return [...new Set(permissoes.filter((pagina) => permitidas.includes(pagina)))];
}

function paginasPerfil(perfilChave) {
  const perfil = PERFIS_USUARIO[perfilChave] || PERFIS_USUARIO.CONSULTA;
  if (perfil.paginas.includes('*')) return ['*'];
  return filtrarPermissoes(perfil.paginas, false);
}

export function usuarioPodeAdministrarUsuarios(usuario) {
  return normalizarEmail(usuario?.email) === ADMIN_EMAIL && usuario?.perfil === 'GESTAO';
}

// Painel "Usuarios ativos": admin + e-mails liberados nominalmente.
const EMAILS_USUARIOS_ATIVOS = new Set(['caroline.waldhelm@cantu.inc']);

export function usuarioPodeVerUsuariosAtivos(usuario) {
  return usuarioPodeAdministrarUsuarios(usuario) || EMAILS_USUARIOS_ATIVOS.has(normalizarEmail(usuario?.email));
}

// Perfis com poder de gestão sobre a auditoria (podem anular uma auditoria
// já registrada, diferente do auditor comum que só avança a jornada).
const PERFIS_GESTOR_AUDITORIA = new Set(['GESTAO', 'GESTOR_AUDITORIA_FRETES']);

export function usuarioEhGestorAuditoria(usuario) {
  return PERFIS_GESTOR_AUDITORIA.has(usuario?.perfil);
}

// Edicao de transportadoras/tabelas: gestao + negociacao (nao vale para faturas).
export function usuarioPodeEditarTransportadoras(usuario) {
  return usuario?.perfil === 'GESTAO' || usuario?.perfil === 'NEGOCIACAO_FRETES' || usuarioEhGestorAuditoria(usuario);
}

function normalizarUsuario(usuario = {}) {
  const email = normalizarEmail(usuario.email);
  const candidato = { ...usuario, email };
  const admin = usuarioPodeAdministrarUsuarios(candidato);
  const permissoesBase = usuario.permissoesPaginas ?? usuario.permissoes_paginas ?? paginasPerfil(usuario.perfil);

  return {
    ...usuario,
    email,
    perfil: usuario.perfil || 'CONSULTA',
    permissoesPaginas: admin ? ['*'] : filtrarPermissoes(permissoesBase, false),
  };
}

function salvarUsuariosInterno(usuarios = []) {
  localStorage.setItem(USERS_KEY, JSON.stringify(usuarios.map(normalizarUsuario)));
}

function montarSessao(usuario) {
  const usuarioNormalizado = normalizarUsuario(usuario);
  const loginEm = new Date().toISOString();
  const sessao = {
    id: usuarioNormalizado.id,
    nome: usuarioNormalizado.nome,
    email: usuarioNormalizado.email,
    perfil: usuarioNormalizado.perfil,
    permissoesPaginas: usuarioNormalizado.permissoesPaginas,
    loginEm,
    expiraEm: new Date(Date.now() + SESSION_TTL_MS).toISOString(),
  };

  localStorage.setItem(SESSION_KEY, JSON.stringify(sessao));
  return sessao;
}

export function permissoesPadraoPerfil(perfilChave, usuario = null) {
  if ((perfilChave === 'GESTAO' || usuario?.perfil === 'GESTAO') && usuarioPodeAdministrarUsuarios({ ...usuario, perfil: 'GESTAO' })) {
    return ['*'];
  }

  return paginasPerfil(perfilChave).filter((pagina) => pagina !== 'usuarios');
}

export function permissoesUsuario(usuario) {
  const normalizado = normalizarUsuario(usuario);
  if (usuarioPodeAdministrarUsuarios(normalizado)) return ['*'];

  if (Array.isArray(normalizado.permissoesPaginas) && normalizado.permissoesPaginas.length) {
    return filtrarPermissoes(normalizado.permissoesPaginas, false);
  }

  return permissoesPadraoPerfil(normalizado.perfil, normalizado);
}

export function carregarUsuarios() {
  try {
    const parsed = JSON.parse(localStorage.getItem(USERS_KEY) || '[]');
    if (Array.isArray(parsed) && parsed.length) return parsed.map(normalizarUsuario);
  } catch {
    // segue para seed
  }

  salvarUsuariosInterno(DEFAULT_USERS);
  return DEFAULT_USERS.map(normalizarUsuario);
}

export async function carregarUsuariosAsync({ migrarLocal = true } = {}) {
  const locais = carregarUsuarios();

  if (!usuarioSupabaseDisponivel()) {
    return {
      usuarios: locais,
      origem: 'local',
      sincronizado: false,
      mensagem: 'Supabase não configurado. Usando usuários locais deste navegador.',
    };
  }

  try {
    const remotos = (await listarUsuariosSupabase()).map(normalizarUsuario);

    if (remotos.length) {
      salvarUsuariosInterno(remotos);

      return {
        usuarios: remotos,
        origem: 'supabase',
        sincronizado: true,
        mensagem: 'Usuários carregados do Supabase.',
      };
    }

    if (migrarLocal && locais.length) {
      await salvarUsuariosSupabase(locais);
      salvarUsuariosInterno(locais);

      return {
        usuarios: locais,
        origem: 'supabase',
        sincronizado: true,
        migrado: true,
        mensagem: 'Usuários locais migrados para o Supabase.',
      };
    }

    return {
      usuarios: locais,
      origem: 'local',
      sincronizado: false,
      mensagem: 'Nenhum usuário encontrado no Supabase. Usando base local.',
    };
  } catch (error) {
    return {
      usuarios: locais,
      origem: 'local',
      sincronizado: false,
      erro: error.message || String(error),
      mensagem: 'Não foi possível carregar usuários do Supabase. Usando base local deste navegador.',
    };
  }
}

export function salvarUsuarios(usuarios = []) {
  salvarUsuariosInterno(usuarios);
}

export async function salvarUsuariosAsync(usuarios = []) {
  const normalizados = usuarios.map(normalizarUsuario);
  salvarUsuariosInterno(normalizados);

  if (!usuarioSupabaseDisponivel()) {
    return {
      origem: 'local',
      sincronizado: false,
      mensagem: 'Supabase não configurado. Alteração salva apenas neste navegador.',
    };
  }

  try {
    await salvarUsuariosSupabase(normalizados);

    return {
      origem: 'supabase',
      sincronizado: true,
      mensagem: 'Alteração salva no Supabase.',
    };
  } catch (error) {
    return {
      origem: 'local',
      sincronizado: false,
      erro: error.message || String(error),
      mensagem: 'Alteração salva localmente, mas não sincronizou com o Supabase.',
    };
  }
}

// Conta compartilhada so do Painel Black (ex.: "Usuario Black", varias pessoas com a mesma senha):
// perfil que nao e Gestao e cuja unica pagina liberada e o painel. Ninguem nela pode trocar a senha;
// a senha so muda pela Gestao de Usuarios.
export function contaSomentePainelBlack(usuario) {
  if (!usuario || usuario.perfil === 'GESTAO') return false;
  const permissoes = permissoesUsuario(usuario);
  return permissoes.length > 0 && permissoes.every((pagina) => pagina === 'painel-black');
}

export function usuarioTemAcesso(usuario, pagina) {
  if (!usuario) return false;
  if (import.meta.env.DEV && pagina === 'importacao-ia-tabelas') return true;
  if (pagina === 'minha-senha') return !contaSomentePainelBlack(usuario);
  // Perguntas para a IA: aberto a todos os usuarios (cada um ve as proprias; Gestao ve todas).
  if (pagina === 'perguntas-ia') return !contaSomentePainelBlack(usuario);
  // Gestao decide a fila de Suprimentos mesmo com lista de paginas personalizada.
  if (pagina === 'autorizacoes-suprimentos' && usuario.perfil === 'GESTAO') return true;
  // Modulo novo: Gestao ve sempre, mesmo com lista de paginas salva antes dele existir.
  if (pagina === 'robos' && usuario.perfil === 'GESTAO') return true;
  if (pagina === 'metas' && usuario.perfil === 'GESTAO') return true;
  // Monitor da ADA: exclusivo para Gestao.
  if (pagina === 'ada-monitor') return usuario.perfil === 'GESTAO';
  // Painel Black: tela nova; Gestao ve sempre, demais perfis pela lista de paginas do usuario.
  if (pagina === 'painel-black' && usuario.perfil === 'GESTAO') return true;
  // Autorizacoes Lotacao: a Operacao Lotacao decide; vale mesmo com lista de paginas salva antes dela existir.
  if (pagina === 'autorizacoes-transporte-lotacao' && ['GESTAO', 'OPERACAO_LOTACAO'].includes(usuario.perfil)) return true;
  // Auditoria TransGP (API): tela nova, vale mesmo com lista de paginas salva antes dela existir.
  if (pagina === 'lotacao-transgp' && ['GESTAO', 'OPERACAO_LOTACAO', 'AUDITORIA_LOTACAO'].includes(usuario.perfil)) return true;
  if (pagina === 'usuarios') return usuarioPodeAdministrarUsuarios(usuario);
  if (pagina === 'usuarios-ativos') return usuarioPodeVerUsuariosAtivos(usuario);
  // Consumo do Sistema (quem/qual tela/qual processo puxa rede, CPU e RAM): so o administrador.
  if (pagina === 'consumo-sistema') return usuarioPodeAdministrarUsuarios(usuario);

  const permissoes = permissoesUsuario(usuario);
  if (permissoes.includes('*')) return true;

  if (pagina === 'tracking-prazos' && permissoes.includes('tracking')) return true;
  if (pagina === 'produtos-catalogo' && permissoes.includes('simulador')) return true;

  return permissoes.includes(pagina);
}

export function loginLocal(email, senha) {
  const usuarios = carregarUsuarios();
  const emailNorm = normalizarEmail(email);
  const usuario = usuarios.find((item) => normalizarEmail(item.email) === emailNorm && item.ativo !== false);

  if (!usuario || String(usuario.senha || '') !== String(senha || '')) {
    throw new Error('E-mail ou senha inválidos.');
  }

  return montarSessao(usuario);
}

export async function loginCentral(email, senha) {
  const resultado = await carregarUsuariosAsync({ migrarLocal: true });
  const usuarios = resultado.usuarios || [];
  const emailNorm = normalizarEmail(email);
  const usuario = usuarios.find((item) => normalizarEmail(item.email) === emailNorm && item.ativo !== false);

  if (!usuario || String(usuario.senha || '') !== String(senha || '')) {
    throw new Error('E-mail ou senha inválidos.');
  }

  const sessao = montarSessao(usuario);

  // Se a conta já foi migrada, mantém também uma sessão no Supabase Auth.
  // A falha aqui não interrompe o login legado durante a transição.
  const supabase = getSupabaseClient();
  if (supabase) {
    const { error: authError } = await supabase.auth.signInWithPassword({
      email: emailNorm,
      password: String(senha || ''),
    });
    if (authError && !['invalid_credentials', 'email_not_confirmed'].includes(authError.code)) {
      console.warn('Não foi possível iniciar a sessão biométrica:', authError.message);
    }
  }

  if (resultado.sincronizado) {
    try {
      await registrarUltimoLoginSupabase(usuario.id);
    } catch {
      // login já foi validado; não bloqueia entrada por falha de auditoria
    }
  }

  return {
    ...sessao,
    origemUsuarios: resultado.origem,
    usuariosSincronizados: resultado.sincronizado,
  };
}

export async function loginComBiometria() {
  const supabase = getSupabaseClient();
  if (!supabase?.auth || typeof supabase.auth.signInWithPasskey !== 'function') {
    throw new Error('Login por digital não está disponível neste dispositivo.');
  }

  const { data, error } = await supabase.auth.signInWithPasskey();
  if (error) throw error;

  const email = normalizarEmail(data?.user?.email || data?.session?.user?.email);
  if (!email) throw new Error('A passkey não retornou um usuário válido.');

  const resultado = await carregarUsuariosAsync({ migrarLocal: false });
  const usuario = (resultado.usuarios || []).find((item) => normalizarEmail(item.email) === email);
  if (!usuario || usuario.ativo === false) {
    await supabase.auth.signOut({ scope: 'local' });
    throw new Error('Usuário não encontrado ou inativo na Central de Fretes.');
  }

  try {
    if (resultado.sincronizado) await registrarUltimoLoginSupabase(usuario.id);
  } catch {
    // A autenticação foi concluída; falha de auditoria não bloqueia a entrada.
  }

  return {
    ...montarSessao(usuario),
    origemUsuarios: resultado.origem,
    usuariosSincronizados: resultado.sincronizado,
    autenticacao: 'passkey',
  };
}

export function carregarSessao() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');

    if (!parsed?.id) return null;
    if (!parsed.expiraEm || new Date(parsed.expiraEm).getTime() <= Date.now()) {
      sairLocal();
      return null;
    }

    const usuarioAtual = carregarUsuarios().find((item) => item.id === parsed.id && item.ativo !== false);

    if (!usuarioAtual) {
      sairLocal();
      return null;
    }

    return {
      id: usuarioAtual.id,
      nome: usuarioAtual.nome,
      email: usuarioAtual.email,
      perfil: usuarioAtual.perfil,
      permissoesPaginas: permissoesUsuario(usuarioAtual),
      loginEm: parsed.loginEm || new Date().toISOString(),
      expiraEm: parsed.expiraEm,
    };
  } catch {
    return null;
  }
}

export function sairLocal() {
  localStorage.removeItem(SESSION_KEY);
}

export function criarUsuario(dados, usuariosAtuais = carregarUsuarios()) {
  const email = normalizarEmail(dados.email);

  if (!dados.nome?.trim()) throw new Error('Informe o nome do usuário.');
  if (!email) throw new Error('Informe o e-mail do usuário.');
  if (!dados.senha?.trim()) throw new Error('Informe uma senha inicial.');

  if (usuariosAtuais.some((item) => normalizarEmail(item.email) === email)) {
    throw new Error('Já existe um usuário com este e-mail.');
  }

  const novo = normalizarUsuario({
    id: uid('user'),
    nome: limparTexto(dados.nome),
    email,
    senha: limparTexto(dados.senha),
    perfil: dados.perfil || 'CONSULTA',
    permissoesPaginas: dados.permissoesPaginas || permissoesPadraoPerfil(dados.perfil || 'CONSULTA', { email, perfil: dados.perfil || 'CONSULTA' }),
    ativo: dados.ativo !== false,
    criadoEm: new Date().toISOString(),
    atualizadoEm: new Date().toISOString(),
  });

  return [novo, ...usuariosAtuais.map(normalizarUsuario)];
}

export async function criarUsuarioAsync(dados, usuariosAtuais = carregarUsuarios()) {
  const lista = criarUsuario(dados, usuariosAtuais);
  await salvarUsuariosAsync(lista);
  return lista;
}

export function atualizarUsuario(usuarios = [], id, alteracoes = {}) {
  const emailNovo = alteracoes.email !== undefined ? normalizarEmail(alteracoes.email) : null;

  if (emailNovo && usuarios.some((item) => item.id !== id && normalizarEmail(item.email) === emailNovo)) {
    throw new Error('Já existe outro usuário com este e-mail.');
  }

  return usuarios.map((item) => {
    if (item.id !== id) return normalizarUsuario(item);

    if (usuarioPodeAdministrarUsuarios(item) && alteracoes.ativo === false) {
      throw new Error('O administrador principal não pode ser inativado.');
    }

    return normalizarUsuario({
      ...item,
      ...alteracoes,
      nome: alteracoes.nome !== undefined ? limparTexto(alteracoes.nome) : item.nome,
      email: alteracoes.email !== undefined ? emailNovo : item.email,
      senha: alteracoes.senha !== undefined ? limparTexto(alteracoes.senha) : item.senha,
      atualizadoEm: new Date().toISOString(),
    });
  });
}

export async function atualizarUsuarioAsync(usuarios = [], id, alteracoes = {}) {
  const lista = atualizarUsuario(usuarios, id, alteracoes);
  await salvarUsuariosAsync(lista);
  return lista;
}

export async function alterarSenhaUsuarioLogado({ usuarioId, senhaAtual, novaSenha, confirmarSenha }) {
  const senhaAtualLimpa = limparTexto(senhaAtual);
  const novaSenhaLimpa = limparTexto(novaSenha);
  const confirmarSenhaLimpa = limparTexto(confirmarSenha);

  if (!usuarioId) throw new Error('Sessão inválida. Saia e entre novamente.');
  if (!senhaAtualLimpa) throw new Error('Informe a senha atual.');
  if (!novaSenhaLimpa) throw new Error('Informe a nova senha.');
  if (novaSenhaLimpa.length < 4) throw new Error('A nova senha precisa ter pelo menos 4 caracteres.');
  if (novaSenhaLimpa !== confirmarSenhaLimpa) throw new Error('A confirmação da nova senha não confere.');

  const resultado = await carregarUsuariosAsync({ migrarLocal: false });
  const usuarios = resultado.usuarios || [];
  const usuario = usuarios.find((item) => item.id === usuarioId && item.ativo !== false);

  if (!usuario) throw new Error('Usuário não encontrado ou inativo.');
  if (contaSomentePainelBlack(usuario)) throw new Error('Esta conta é compartilhada; a senha só pode ser alterada pela Gestão de Usuários.');

  if (String(usuario.senha || '') !== String(senhaAtualLimpa)) {
    throw new Error('Senha atual inválida.');
  }

  const lista = atualizarUsuario(usuarios, usuarioId, { senha: novaSenhaLimpa });
  const persistencia = await salvarUsuariosAsync(lista);
  const supabase = getSupabaseClient();
  if (supabase) {
    const { data: authData } = await supabase.auth.getSession();
    if (authData?.session?.user?.email && normalizarEmail(authData.session.user.email) === normalizarEmail(usuario.email)) {
      const { error: authError } = await supabase.auth.updateUser({ password: novaSenhaLimpa });
      if (authError) throw new Error(`A senha foi salva no cadastro legado, mas não no Supabase Auth: ${authError.message}`);
    }
  }
  const usuarioAtualizado = lista.find((item) => item.id === usuarioId) || usuario;
  const sessao = montarSessao(usuarioAtualizado);

  return {
    sessao: {
      ...sessao,
      origemUsuarios: persistencia.origem || resultado.origem,
      usuariosSincronizados: Boolean(persistencia.sincronizado),
    },
    persistencia,
  };
}

export function nomePerfil(perfil) {
  return PERFIS_USUARIO[perfil]?.nome || perfil || '-';
}
