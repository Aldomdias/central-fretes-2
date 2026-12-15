import { useState, useCallback } from 'react';
import { usuarioTemAcesso } from '../utils/authLocal';
import amdLogo from '../assets/amd-log.png';

export const MENU_GRUPOS = [
  {
    titulo: 'Inicio',
    itens: [
      { chave: 'dashboard', label: 'Dashboard' },
      { chave: 'conceito-app', label: 'Conceito visual' },
    ],
  },
  {
    titulo: 'Simulacao',
    itens: [
      { chave: 'simulador', label: 'Simulador' },
      { chave: 'simulador-reversa', label: 'Simulador Reversa' },
      { chave: 'produtos-catalogo', label: 'Catalogo de produtos' },
      { chave: 'tabelas-negociacao', label: 'Negociacoes' },
      { chave: 'fracionado-portal', label: 'Portal tabelas fracionado' },
      { chave: 'tabelas-originais', label: 'Tabelas originais' },
      { chave: 'reajustes', label: 'Reajustes' },
      { chave: 'perda-realizado', label: 'Perda por transportadora' },
      { chave: 'oportunidade-origem', label: 'Oportunidade por origem' },
      { chave: 'oportunidade-transportadora', label: 'Oportunidade transportadora' },
      { chave: 'simular-saida-transportadora', label: 'Saida de transportadora' },
      { chave: 'tabela-padrao-b2c', label: 'Tabela padrao B2C' },
      { chave: 'rotas-b2c', label: 'Rotas B2C (download)' },
      { chave: 'gestao-contratos', label: 'Gestao de contratos' },
    ],
  },
  {
    titulo: 'Operacao',
    itens: [
      { chave: 'tracking', label: 'Tracking' },
      { chave: 'consulta-tracking', label: 'Consulta Tracking' },
      { chave: 'tracking-prazos', label: 'Acompanhar entregas' },
      { chave: 'torre-controle', label: 'Torre de controle' },
      { chave: 'painel-black', label: 'Painel Black' },
      { chave: 'painel-operacao', label: 'Painel operacao' },
      { chave: 'lotacao-cotacao', label: 'Gestao de tabelas lotacao' },
      { chave: 'lotacao', label: 'Gestao de tabelas lotacao', soSemAcesso: 'lotacao-cotacao' },
      { chave: 'lotacao-operacao', label: 'Lotacao operacao' },
      { chave: 'lotacao-transgp', label: 'Auditoria TransGP (API)' },
      { chave: 'autorizacoes-transporte-b2c', label: 'Autorizacoes transporte B2C' },
      { chave: 'autorizacoes-transporte-atacado', label: 'Autorizacoes transporte Atacado' },
      { chave: 'autorizacoes-transporte-lotacao', label: 'Autorizacoes Lotacao' },
      { chave: 'autorizacoes-suprimentos', label: 'Autorizacoes Suprimentos' },
    ],
  },
  {
    titulo: 'Metas',
    itens: [
      { chave: 'metas', label: 'Metas' },
    ],
  },
  {
    titulo: 'Auditoria',
    itens: [
      { chave: 'cte', label: 'CT-e' },
      { chave: 'cte-origem-destino', label: 'CT-e Origem x Destino' },
      { chave: 'auditoria-cte', label: 'Auditoria CT-e' },
      { chave: 'alertas-cte-valor', label: 'Alerta CT-e valor alto' },
      { chave: 'alertas-frete-pct', label: 'Frete fracionado — % da NF' },
      { chave: 'auditoria-ecommerce', label: 'Auditoria E-commerce' },
      { chave: 'lotacao-auditoria', label: 'Auditoria lotacao' },
      { chave: 'painel-auditoria', label: 'Painel auditoria' },
      { chave: 'faturas', label: 'Auditoria fretes' },
      { chave: 'gestao-auditoria-fretes', label: 'Gestao auditoria' },
      { chave: 'financeiro-auditoria', label: 'Central financeira' },
      { chave: 'provisao', label: 'Provisão' },
      { chave: 'tratativas', label: 'Tratativas' },
      { chave: 'gestao-base-cte', label: 'Base CT-e' },
      { chave: 'avaliacao-prazos', label: 'Prazos' },
      { chave: 'gestao-prazos', label: 'Gestão de Prazos' },
      { chave: 'prazo-pagamento', label: 'Prazo de pagamento' },
      { chave: 'importar-descontos-obtidos', label: 'Importar descontos obtidos' },
      { chave: 'painel-descontos-obtidos', label: 'Central de controle' },
    ],
  },
  {
    titulo: 'Automacao',
    itens: [
      { chave: 'robos', label: 'Robos (Automacao)' },
      { chave: 'perguntas-ia', label: 'Perguntas para a IA' },
      { chave: 'ada-monitor', label: 'Monitor da ADA' },
    ],
  },
  {
    titulo: 'Base e cadastros',
    itens: [
      { chave: 'importacao', label: 'Importacao' },
      { chave: 'formatacao', label: 'Formatacao de tabelas' },
      { chave: 'importar-template', label: 'Importar template' },
      { chave: 'importacao-ia-tabelas', label: 'Importacao IA tabelas' },
      { chave: 'consulta-ibge', label: 'Consulta IBGE' },
      { chave: 'icms-uf', label: 'Matriz ICMS UF' },
      { chave: 'transportadoras', label: 'Transportadoras' },
      { chave: 'usuarios', label: 'Usuarios' },
      { chave: 'usuarios-ativos', label: 'Usuarios ativos' },
      { chave: 'consumo-sistema', label: 'Consumo do sistema' },
      { chave: 'ferramentas', label: 'Ferramentas' },
    ],
  },
  {
    titulo: 'Conta',
    itens: [
      { chave: 'minha-senha', label: 'Alterar senha' },
    ],
  },
];

const ICONS = {
  dashboard: 'M4 5a1 1 0 011-1h5v7H4V5zm10-1h5a1 1 0 011 1v4h-6V4zM4 15h6v5H5a1 1 0 01-1-1v-4zm10-2h6v6a1 1 0 01-1 1h-5v-7z',
  'conceito-app': 'M8 2h8a2 2 0 012 2v16a2 2 0 01-2 2H8a2 2 0 01-2-2V4a2 2 0 012-2zm2 3h4m-1 14h-2',
  simulador: 'M6 4h12a2 2 0 012 2v12a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2zm3 4h6m-6 4h2m3 0h1m-6 4h1m4 0h2',
  'tabelas-negociacao': 'M7 3h7l5 5v13H7a2 2 0 01-2-2V5a2 2 0 012-2zm7 0v5h5M8 12h8M8 16h8',
  cte: 'M7 3h7l5 5v13H7a2 2 0 01-2-2V5a2 2 0 012-2zm2 10h6m-6 4h6',
  tracking: 'M12 3l8 4-8 4-8-4 8-4zm8 8l-8 4-8-4m16 4l-8 4-8-4',
  'tracking-prazos': 'M4 19V5m0 14h16M7 15l3-3 3 2 5-7m0 0h-4m4 0v4',
  'gestao-prazos': 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4',
  'auditoria-ecommerce': 'M3 3v18h18M7 15l4-4 3 3 5-6',
  'torre-controle': 'M5 20V9h4v11H5zm5 0V4h4v16h-4zm5 0v-7h4v7h-4z',
  'painel-black': 'M3 7h11v9H3V7zm11 3h4l3 3v3h-7v-6zM7 19a2 2 0 100-4 2 2 0 000 4zm10 0a2 2 0 100-4 2 2 0 000 4z',
  reajustes: 'M4 17l6-6 4 4 6-8m0 0h-5m5 0v5',
  'gestao-contratos': 'M7 3h7l5 5v13H7a2 2 0 01-2-2V5a2 2 0 012-2zm7 0v5h5M9 13h6M9 17h4',
  robos: 'M9 3h6v3H9V3zm-4 5h14a1 1 0 011 1v9a1 1 0 01-1 1H5a1 1 0 01-1-1V9a1 1 0 011-1zm4 4h.01M15 12h.01M9 16h6',
  importacao: 'M12 3v12m0 0l-4-4m4 4l4-4M5 19h14',
  'importacao-ia-tabelas': 'M12 3l2.2 4.5L19 8.2l-3.5 3.3.8 4.8L12 14l-4.3 2.3.8-4.8L5 8.2l4.8-.7L12 3z',
  formatacao: 'M4 6h16M4 11h16M4 16h10',
  ferramentas: 'M12 8a4 4 0 100 8 4 4 0 000-8zm0-5v3m0 12v3M4.2 4.2l2.1 2.1m11.4 11.4l2.1 2.1M3 12h3m12 0h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
  'icms-uf': 'M4 4h16v16H4V4zm4 4h8M8 12h8M8 16h5',
  usuarios: 'M16 11a4 4 0 10-8 0 4 4 0 008 0zm-12 9a8 8 0 0116 0',
  'usuarios-ativos': 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z',
  'consumo-sistema': 'M4 19h16M6 16V9m4 7V5m4 11v-5m4 5V7',
  'perguntas-ia': 'M8 10h8M8 14h5m-7 6l3-3h9a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v9a2 2 0 002 2h1v3z',
  'ada-monitor': 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z',
  'minha-senha': 'M7 11V8a5 5 0 0110 0v3m-11 0h12v10H6V11zm6 4v3',
  metas: 'M12 2a10 10 0 100 20A10 10 0 0012 2zm0 6a4 4 0 100 8 4 4 0 000-8zm0 2a2 2 0 100 4 2 2 0 000-4z',
  provisao: 'M9 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-4M9 7V5a2 2 0 012-2h2a2 2 0 012 2v2M9 7h6m-3 4v4m-2-2h4',
};

function Icon({ chave }) {
  const path = ICONS[chave] || 'M4 6h16M4 12h16M4 18h16';
  return (
    <svg className="nav-icon-svg" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={path} />
    </svg>
  );
}

function ChevronIcon({ aberto }) {
  return (
    <svg
      className={`menu-section-chevron ${aberto ? 'is-open' : ''}`}
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
    </svg>
  );
}

function BotaoMenu({ item, paginaAtual, onMudarPagina, onFecharMobile }) {
  const ativo = paginaAtual === item.chave;
  return (
    <button
      type="button"
      title={item.label}
      aria-label={item.label}
      onClick={() => {
        onMudarPagina(item.chave);
        onFecharMobile?.();
      }}
      className={`nav-item ${ativo ? 'active' : ''}`}
    >
      <Icon chave={item.chave} />
      <span className="nav-label">{item.label}</span>
    </button>
  );
}

function lerGruposRecolhidos() {
  try {
    const saved = localStorage.getItem('sidebar-grupos-recolhidos');
    return saved ? new Set(JSON.parse(saved)) : new Set();
  } catch {
    return new Set();
  }
}

export default function Sidebar({
  paginaAtual,
  onMudarPagina,
  usuario,
  onLogout,
  recolhida = false,
  menuMobileAberto = false,
  onFecharMobile,
  preferencias,
  onPreferencias,
}) {
  const inicial = (usuario?.nome || 'A')[0].toUpperCase();
  const [busca, setBusca] = useState('');
  const [gruposRecolhidos, setGruposRecolhidos] = useState(lerGruposRecolhidos);

  const toggleGrupo = useCallback((titulo) => {
    setGruposRecolhidos((prev) => {
      const next = new Set(prev);
      if (next.has(titulo)) next.delete(titulo);
      else next.add(titulo);
      try { localStorage.setItem('sidebar-grupos-recolhidos', JSON.stringify([...next])); } catch {}
      return next;
    });
  }, []);

  const termoBusca = busca.trim().toLowerCase();

  const grupos = MENU_GRUPOS
    .map((grupo) => ({
      ...grupo,
      itens: grupo.itens.filter((item) => {
        if (item.soSemAcesso && usuarioTemAcesso(usuario, item.soSemAcesso)) return false;
        if (item.chave !== 'conceito-app' && !usuarioTemAcesso(usuario, item.chave)) return false;
        if (termoBusca) return item.label.toLowerCase().includes(termoBusca);
        return true;
      }),
    }))
    .filter((grupo) => grupo.itens.length);

  return (
    <>
      <button
        type="button"
        className={`sidebar-backdrop ${menuMobileAberto ? 'show' : ''}`}
        onClick={onFecharMobile}
        aria-label="Fechar menu"
      />

      <aside className={`sidebar-app ${recolhida ? 'is-collapsed' : ''} ${menuMobileAberto ? 'is-mobile-open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">{preferencias?.identidade === 'cantu' ? 'C' : 'A'}</div>
          {preferencias?.identidade === 'cantu' ? <div className="cantu-wordmark" aria-label="Cantu">cantu</div> : <img src={amdLogo} alt="AMD LOG" className="brand-logo" />}
          <div className="brand-copy">
            <strong>Central de Fretes</strong>
            <span>Operacao, simulacao e auditoria</span>
          </div>
        </div>

        <div className="sidebar-search-wrap">
          <svg className="sidebar-search-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M17 11A6 6 0 115 11a6 6 0 0112 0z" />
          </svg>
          <input
            type="search"
            className="sidebar-search"
            placeholder="Buscar..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            aria-label="Buscar no menu"
          />
          {busca && (
            <button
              type="button"
              className="sidebar-search-clear"
              onClick={() => setBusca('')}
              aria-label="Limpar busca"
            >
              ×
            </button>
          )}
        </div>

        <nav className="sidebar-nav" aria-label="Menu principal">
          {grupos.map((grupo) => {
            const estaAberto = recolhida || termoBusca || !gruposRecolhidos.has(grupo.titulo);
            return (
              <section className="menu-section" key={grupo.titulo}>
                <button
                  type="button"
                  className="menu-section-header"
                  onClick={() => toggleGrupo(grupo.titulo)}
                  aria-expanded={estaAberto}
                  title={estaAberto ? `Recolher ${grupo.titulo}` : `Expandir ${grupo.titulo}`}
                >
                  <span className="menu-section-title">{grupo.titulo}</span>
                  <ChevronIcon aberto={estaAberto} />
                </button>
                {estaAberto && (
                  <div className="menu-section-items">
                    {grupo.itens.map((item) => (
                      <BotaoMenu
                        key={item.chave}
                        item={item}
                        paginaAtual={paginaAtual}
                        onMudarPagina={onMudarPagina}
                        onFecharMobile={onFecharMobile}
                      />
                    ))}
                  </div>
                )}
              </section>
            );
          })}
          {termoBusca && grupos.length === 0 && (
            <div className="sidebar-search-empty">Nenhum resultado</div>
          )}
        </nav>

        <div className="sidebar-footer-note">
          <div className="appearance-controls" aria-label="Aparência">
            <label>
              <span>Identidade</span>
              <select value={preferencias?.identidade || 'amd'} onChange={(event) => onPreferencias({ ...preferencias, identidade: event.target.value })}>
                <option value="amd">AMD</option>
                <option value="cantu">Cantu</option>
              </select>
            </label>
            <label>
              <span>Tema</span>
              <select value={preferencias?.modoCor || 'automatico'} onChange={(event) => onPreferencias({ ...preferencias, modoCor: event.target.value })}>
                <option value="claro">Claro</option>
                <option value="escuro">Escuro</option>
                <option value="automatico">Automático</option>
              </select>
            </label>
          </div>
          <div className="sidebar-user-row">
            <div className="sidebar-avatar">{inicial}</div>
            <div className="sidebar-user-meta">
              <div className="sidebar-user-name">{usuario?.nome || 'Usuario'}</div>
              <button type="button" className="logout-button" onClick={onLogout}>
                Sair do sistema
              </button>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
}
