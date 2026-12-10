import { useCallback, useEffect, useMemo, useState } from 'react';
import Sidebar from './components/Sidebar';
import DashboardPage from './pages/DashboardPage';
import SimuladorPage from './pages/SimuladorPage';
import TransportadorasPage from './pages/TransportadorasPage';
import ImportacaoPage from './pages/ImportacaoPage';
import FormatacaoPage from './pages/FormatacaoPage';
import ImportarTemplatePage from './pages/ImportarTemplatePage';
import ImportacaoIaTabelasPage from './pages/ImportacaoIaTabelasPage';
import GestaoTabelasLotacaoPage from './pages/GestaoTabelasLotacaoPage';
import FracionadoPortalPage from './pages/FracionadoPortalPage';
import TransgpAuditoriaPage from './pages/TransgpAuditoriaPage';
import LotacaoOperacaoPage from './pages/LotacaoOperacaoPage';
import LotacaoAuditoriaPage from './pages/LotacaoAuditoriaPage';
import ConsultaIbgePage from './pages/ConsultaIbgePage';
import IbgeRapidoModal from './components/IbgeRapidoModal';
import CteRapidoModal from './components/CteRapidoModal';
import ChamadoRapidoModal from './components/ChamadoRapidoModal';
import AtalhosFlutuantesToggle from './components/AtalhosFlutuantesToggle';
import AvisoAprovacoesSuprimentos from './components/AvisoAprovacoesSuprimentos';
import AvisoPrazoFaturas from './components/AvisoPrazoFaturas';
import AvisoDecisoesAuditor from './components/AvisoDecisoesAuditor';
import LoginPage from './pages/LoginPage';
import UserManagementPage from './pages/UserManagementPage';
import PainelUsuariosAtivosPage from './pages/PainelUsuariosAtivosPage';
import ConsumoSistemaPage from './pages/ConsumoSistemaPage';
import MinhaSenhaPage from './pages/MinhaSenhaPage';
import FerramentasPage from './pages/FerramentasPage';
import TrackingPage from './pages/TrackingPage';
import TrackingPrazosPage from './pages/TrackingPrazosPage';
import ProdutosCatalogoPage from './pages/ProdutosCatalogoPage';
import TorreControlePage from './pages/TorreControlePage';
import ReajustesPage from './pages/ReajustesPage';
import AvaliacaoPrazosPage from './pages/AvaliacaoPrazosPage';
import PrazoPagamentoPage from './pages/PrazoPagamentoPage';
import CtePage from './pages/CtePage';
import ConsultaTrackingPage from './pages/ConsultaTrackingPage';
import CteOrigemDestinoPage from './pages/CteOrigemDestinoPage';
import TabelasNegociacaoPageWithEditor from './pages/TabelasNegociacaoPageWithEditor';
import AuditoriaCtePage from './pages/AuditoriaCtePage';
import CentralAuditoriaFretesPage from './pages/CentralAuditoriaFretesPage';
import TratativasPage from './pages/TratativasPage';
import PainelAuditoriaPage from './pages/PainelControleAuditoriaPage';
import PainelOperacaoPage from './pages/PainelOperacaoPage';
import PerdaRealizadoPage from './pages/PerdaRealizadoPage';
import OportunidadeOrigemPage from './pages/OportunidadeOrigemPage';
import OportunidadeTransportadoraPage from './pages/OportunidadeTransportadoraPage';
import SimularSaidaTransportadoraPage from './pages/SimularSaidaTransportadoraPage';
import TabelaPadraoB2cPage from './pages/TabelaPadraoB2cPage';
import RotasB2cExportPage from './pages/RotasB2cExportPage';
import SimuladorReversaPage from './pages/SimuladorReversaPage';
import GestaoBaseCtePage from './pages/GestaoBaseCtePage';
import VisualConceptPage from './pages/VisualConceptPage';
import IcmsUfPage from './pages/IcmsUfPage';
import AuditoriaEcommercePage from './pages/AuditoriaEcommercePage';
import ImportarDescontosObtidosPage from './pages/ImportarDescontosObtidosPage';
import CentralControlePage from './pages/CentralControlePage';
import AutorizacoesTransportePage from './pages/AutorizacoesTransportePage';
import GestaoContratosPage from './pages/GestaoContratosPage';
import RobosPage from './pages/RobosPage';
import PerguntasIaPage from './pages/PerguntasIaPage';
import AdaMonitorPage from './pages/AdaMonitorPage';
import AlertasCteValorPage from './pages/AlertasCteValorPage';
import AlertasFretePctPage from './pages/AlertasFretePctPage';
import PainelBlackPage from './pages/PainelBlackPage';
import MetasPage from './pages/MetasPage';
import TabelasOriginaisPage from './pages/TabelasOriginaisPage';
import { useFreteStore } from './data/store';
import { carregarSessao, carregarUsuariosAsync, contaSomentePainelBlack, MODULOS_SISTEMA, sairLocal, usuarioPodeAdministrarUsuarios, usuarioTemAcesso } from './utils/authLocal';
import { lerEstadoUrlNegociacao, sincronizarPaginaAppNaUrl } from './utils/negociacaoUrlState';
import { entrarPresenca, sairPresenca } from './services/presencaService';
import { definirPaginaTelemetria, encerrarTelemetria, iniciarTelemetria } from './services/telemetriaService';
import { sairSupabaseAuth } from './services/biometriaService';
import { assinarManutencao } from './services/manutencaoService';
import ManutencaoOverlay from './components/ManutencaoOverlay';
import SupabaseStatusBanner from './components/SupabaseStatusBanner';
import MinhaAreaTrabalhoPage from './pages/MinhaAreaTrabalhoPage';
import AdaGlobal from './components/AdaGlobal';
import AdaBoasVindas from './components/AdaBoasVindas';
import MenuRapido from './components/MenuRapido';
import { aplicarPreferenciasInterface, carregarPreferenciasInterface, salvarPreferenciasInterface } from './utils/preferenciasInterface';

const PAGINAS_PERMITIDAS = [
  'dashboard', 'conceito-app', 'simulador', 'simulador-reversa', 'tabelas-negociacao', 'cte', 'cte-origem-destino', 'auditoria-cte', 'tracking', 'tracking-prazos',
  'torre-controle', 'reajustes', 'avaliacao-prazos', 'importacao', 'formatacao', 'importar-template',
  'importacao-ia-tabelas',
  'lotacao', 'lotacao-cotacao', 'fracionado-portal', 'tabelas-originais', 'lotacao-operacao', 'lotacao-transgp', 'lotacao-auditoria', 'painel-auditoria', 'painel-operacao',
  'faturas', 'gestao-auditoria-fretes', 'financeiro-auditoria', 'tratativas', 'prazo-pagamento',
  'perda-realizado', 'oportunidade-origem', 'oportunidade-transportadora', 'simular-saida-transportadora', 'tabela-padrao-b2c', 'rotas-b2c', 'gestao-base-cte', 'consulta-ibge', 'ferramentas', 'transportadoras', 'usuarios', 'minha-senha',
  'icms-uf', 'auditoria-ecommerce', 'usuarios-ativos', 'consumo-sistema', 'ada-monitor',
  'importar-descontos-obtidos', 'painel-descontos-obtidos',
  'gestao-contratos', 'autorizacoes-transporte-b2c', 'autorizacoes-transporte-atacado', 'autorizacoes-transporte-lotacao', 'autorizacoes-suprimentos', 'robos', 'alertas-cte-valor', 'alertas-frete-pct', 'consulta-tracking', 'painel-black',
  'metas',
];

function primeiraPaginaPermitida(usuario) {
  return PAGINAS_PERMITIDAS.find((pagina) => usuarioTemAcesso(usuario, pagina)) || 'dashboard';
}

export default function App() {
  const [sessao, setSessao] = useState(() => carregarSessao());
  const [manutencao, setManutencao] = useState(null);
  const store = useFreteStore(sessao);
  const [paginaAtual, setPaginaAtual] = useState('dashboard');
  const [filtroFaturasExterno, setFiltroFaturasExterno] = useState(null);
  const [sidebarRecolhida, setSidebarRecolhida] = useState(true);
  const [menuMobileAberto, setMenuMobileAberto] = useState(false);
  // Painel geral antigo (Central de importacoes etc.) continua acessivel pela Minha Area de Trabalho.
  const [painelGeralAberto, setPainelGeralAberto] = useState(false);
  const [menuRapidoAberto, setMenuRapidoAberto] = useState(false);
  const [perguntaIaAberta, setPerguntaIaAberta] = useState(null); // aberta pelo chat da ADA
  const abrirMenuRapido = useCallback(() => setMenuRapidoAberto(true), []);
  const fecharMenuRapido = useCallback(() => setMenuRapidoAberto(false), []);
  const [preferenciasInterface, setPreferenciasInterface] = useState(() => carregarPreferenciasInterface(sessao));
  const [avisosOcultos, setAvisosOcultos] = useState(() => {
    try { return window.localStorage.getItem('central_fretes_avisos_ocultos') === '1'; } catch { return false; }
  });
  const [transportadoraSelecionadaId, setTransportadoraSelecionadaId] = useState(null);
  const [origemSelecionadaId, setOrigemSelecionadaId] = useState(null);
  const [tituloAbaExtra, setTituloAbaExtra] = useState(null);
  const transportadorasMemo = useMemo(() => store.transportadoras, [store.transportadoras]);

  // Perfil/modulos vivem no Supabase; a sessao le do cache local, que so atualizava no
  // login. Ao abrir o app, rebusca e atualiza a sessao (sem precisar sair e entrar).
  const sessaoId = sessao?.id;
  useEffect(() => {
    if (!sessaoId) return undefined;
    let ativo = true;
    carregarUsuariosAsync({ migrarLocal: false }).then((r) => {
      if (!ativo || !r?.sincronizado) return;
      const nova = carregarSessao();
      if (!nova) { setSessao(null); return; }
      setSessao((atual) => (atual && (atual.perfil !== nova.perfil || JSON.stringify(atual.permissoesPaginas) !== JSON.stringify(nova.permissoesPaginas)) ? { ...atual, ...nova } : atual));
    }).catch(() => {});
    return () => { ativo = false; };
  }, [sessaoId]);

  useEffect(() => {
    if (!sessao) return;
    const paginaUrl = lerEstadoUrlNegociacao().page;
    if (paginaUrl && usuarioTemAcesso(sessao, paginaUrl)) setPaginaAtual(paginaUrl);
  }, [sessao]);

  useEffect(() => {
    if (sessao && !usuarioTemAcesso(sessao, paginaAtual)) setPaginaAtual(primeiraPaginaPermitida(sessao));
  }, [sessao, paginaAtual]);

  useEffect(() => {
    if (!sessao) return undefined;
    const paginaLabel = MODULOS_SISTEMA.find((modulo) => modulo.chave === paginaAtual)?.label || paginaAtual;
    entrarPresenca(sessao, paginaAtual, paginaLabel);
    definirPaginaTelemetria(paginaAtual, paginaLabel);
    setTituloAbaExtra(null);
  }, [sessao, paginaAtual]);

  useEffect(() => {
    if (!sessao) {
      document.title = 'AMD LOG | Central de Fretes';
      return;
    }
    const paginaLabel = MODULOS_SISTEMA.find((modulo) => modulo.chave === paginaAtual)?.label || paginaAtual;
    document.title = tituloAbaExtra
      ? `${tituloAbaExtra} · ${paginaLabel} | AMD LOG`
      : `${paginaLabel} | AMD LOG`;
  }, [sessao, paginaAtual, tituloAbaExtra]);

  // Telemetria de consumo (modulo Consumo do Sistema): mede rede/CPU/RAM/tempo online.
  useEffect(() => {
    if (!sessaoId) return undefined;
    iniciarTelemetria(carregarSessao() || { id: sessaoId });
    return undefined;
  }, [sessaoId]);

  useEffect(() => {
    if (sessao) return undefined;
    sairPresenca();
    encerrarTelemetria();
    return undefined;
  }, [sessao]);

  useEffect(() => () => sairPresenca(), []);

  useEffect(() => {
    return assinarManutencao(setManutencao);
  }, []);

  useEffect(() => {
    aplicarPreferenciasInterface(preferenciasInterface);
    salvarPreferenciasInterface(sessao, preferenciasInterface);
  }, [preferenciasInterface, sessao]);

  useEffect(() => {
    if (!sessao?.expiraEm) return undefined;
    const tempoRestante = new Date(sessao.expiraEm).getTime() - Date.now();
    if (!Number.isFinite(tempoRestante) || tempoRestante <= 0) {
      sairLocal();
      setSessao(null);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      sairLocal();
      setSessao(null);
    }, tempoRestante);
    return () => window.clearTimeout(timer);
  }, [sessao?.expiraEm]);

  if (!sessao) return <LoginPage onLogin={setSessao} />;

  if (manutencao?.ativo && !usuarioPodeAdministrarUsuarios(sessao)) {
    const liberado = Array.isArray(manutencao.perfis_liberados) && manutencao.perfis_liberados.length > 0
      ? manutencao.perfis_liberados.includes(sessao.perfil)
      : false;
    if (!liberado) return <ManutencaoOverlay mensagem={manutencao.mensagem} />;
  }

  const mudarPagina = (pagina) => {
    if (!usuarioTemAcesso(sessao, pagina)) return;
    setPaginaAtual(pagina);
    setPainelGeralAberto(false);
    setMenuMobileAberto(false);
    sincronizarPaginaAppNaUrl(pagina);
    if (pagina !== 'transportadoras') {
      setTransportadoraSelecionadaId(null);
      setOrigemSelecionadaId(null);
    }
  };

  const abrirTransportadoras = () => {
    mudarPagina('transportadoras');
    setTransportadoraSelecionadaId(null);
    setOrigemSelecionadaId(null);
  };

  const abrirSimulador = () => {
    mudarPagina('simulador');
    setTransportadoraSelecionadaId(null);
    setOrigemSelecionadaId(null);
  };

  const abrirImportacao = () => {
    mudarPagina('importacao');
    setTransportadoraSelecionadaId(null);
    setOrigemSelecionadaId(null);
  };

  const abrirTransportadora = (id) => {
    mudarPagina('transportadoras');
    setTransportadoraSelecionadaId(id);
    setOrigemSelecionadaId(null);
  };

  const voltarTransportadoras = () => {
    if (origemSelecionadaId) return setOrigemSelecionadaId(null);
    if (transportadoraSelecionadaId) return setTransportadoraSelecionadaId(null);
    return mudarPagina('dashboard');
  };

  const sair = () => {
    sairPresenca();
    encerrarTelemetria();
    sairLocal();
    void sairSupabaseAuth();
    setSessao(null);
  };

  // Conta compartilhada so do Painel Black (TV/monitor da equipe): abre direto o painel na janela
  // toda, sem menu, cabecalho nem botoes flutuantes. Fica so Atualizar, Tela cheia e Sair.
  if (contaSomentePainelBlack(sessao)) return <PainelBlackPage modoPainel onSair={sair} />;

  const paginas = {
    dashboard: painelGeralAberto ? (
      <>
        <div style={{ marginBottom: 12 }}>
          <button type="button" className="btn-secondary" onClick={() => setPainelGeralAberto(false)}>← Voltar para Minha Área de Trabalho</button>
        </div>
        <DashboardPage transportadoras={transportadorasMemo} onAbrirSimulador={abrirSimulador} onAbrirTransportadoras={abrirTransportadoras} onAbrirImportacao={abrirImportacao} onAbrirFormatacaoTabelas={() => mudarPagina('formatacao')} onMudarPagina={mudarPagina} onAtualizarBase={store.atualizarResumo} onConferirBase={store.conferirBase} syncStatus={store.syncStatus} />
      </>
    ) : (
      <MinhaAreaTrabalhoPage usuario={sessao} preferencias={preferenciasInterface} onPreferencias={setPreferenciasInterface} onMudarPagina={mudarPagina} onAbrirPainelGeral={() => setPainelGeralAberto(true)} onAbrirMenuRapido={() => setMenuRapidoAberto(true)} />
    ),
    'conceito-app': <VisualConceptPage />,
    simulador: <SimuladorPage transportadoras={transportadorasMemo} onAbrirTransportadoras={abrirTransportadoras} />,
    'tabelas-negociacao': <TabelasNegociacaoPageWithEditor />,
    cte: <CtePage transportadoras={transportadorasMemo} />,
    'cte-origem-destino': <CteOrigemDestinoPage />,
    'auditoria-cte': <AuditoriaCtePage onMudarPagina={mudarPagina} onAbrirTransportadoras={abrirTransportadoras} />,
    importacao: <ImportacaoPage store={store} transportadoras={transportadorasMemo} onAbrirTransportadoras={abrirTransportadoras} />,
    formatacao: <FormatacaoPage store={store} transportadoras={transportadorasMemo} />,
    'importar-template': <ImportarTemplatePage store={store} transportadoras={transportadorasMemo} />,
    'importacao-ia-tabelas': <ImportacaoIaTabelasPage usuario={sessao} onMudarPagina={mudarPagina} />,
    tracking: <TrackingPage />,
    'tracking-prazos': <TrackingPrazosPage />,
    'produtos-catalogo': <ProdutosCatalogoPage />,
    'auditoria-ecommerce': <AuditoriaEcommercePage />,
    'torre-controle': <TorreControlePage />,
    reajustes: <ReajustesPage transportadoras={transportadorasMemo} />,
    'avaliacao-prazos': <AvaliacaoPrazosPage />,
    'prazo-pagamento': <PrazoPagamentoPage />,
    lotacao: <GestaoTabelasLotacaoPage abaInicial="tabelas" podeAcessar={(pagina) => usuarioTemAcesso(sessao, pagina)} />,
    'lotacao-cotacao': <GestaoTabelasLotacaoPage abaInicial="cotacao" podeAcessar={(pagina) => usuarioTemAcesso(sessao, pagina)} />,
    'fracionado-portal': <FracionadoPortalPage />,
    'lotacao-operacao': <LotacaoOperacaoPage onRespostaConcluida={() => mudarPagina('lotacao-auditoria')} onIrAutorizacoesLotacao={() => mudarPagina('autorizacoes-transporte-lotacao')} />,
    'lotacao-auditoria': <LotacaoAuditoriaPage />,
    'lotacao-transgp': <TransgpAuditoriaPage />,
    'painel-auditoria': <PainelAuditoriaPage />,
    'painel-operacao': <PainelOperacaoPage />,
    faturas: <CentralAuditoriaFretesPage initialTab="faturas" filtroExterno={filtroFaturasExterno} onMudarPagina={mudarPagina} onAbrirTransportadoras={abrirTransportadoras} onTituloAba={setTituloAbaExtra} />,
    'gestao-auditoria-fretes': <CentralAuditoriaFretesPage initialTab="gestao" onMudarPagina={mudarPagina} onAbrirTransportadoras={abrirTransportadoras} onTituloAba={setTituloAbaExtra} />,
    'financeiro-auditoria': <CentralAuditoriaFretesPage initialTab="financeiro" onMudarPagina={mudarPagina} onAbrirTransportadoras={abrirTransportadoras} onTituloAba={setTituloAbaExtra} />,
    tratativas: <TratativasPage />,
    'perda-realizado': <PerdaRealizadoPage />,
    'oportunidade-origem': <OportunidadeOrigemPage />,
    'oportunidade-transportadora': <OportunidadeTransportadoraPage />,
    'simular-saida-transportadora': <SimularSaidaTransportadoraPage />,
    'tabela-padrao-b2c': <TabelaPadraoB2cPage />,
    'rotas-b2c': <RotasB2cExportPage />,
    'simulador-reversa': <SimuladorReversaPage />,
    'gestao-base-cte': <GestaoBaseCtePage />,
    'consulta-ibge': <ConsultaIbgePage />,
    'icms-uf': <IcmsUfPage />,
    ferramentas: <FerramentasPage transportadoras={transportadorasMemo} />,
    usuarios: <UserManagementPage usuarioAtual={sessao} />,
    'usuarios-ativos': <PainelUsuariosAtivosPage />,
    'consumo-sistema': <ConsumoSistemaPage />,
    'minha-senha': <MinhaSenhaPage usuarioAtual={sessao} onSenhaAlterada={setSessao} />,
    'importar-descontos-obtidos': <ImportarDescontosObtidosPage />,
    'painel-descontos-obtidos': <CentralControlePage />,
    'autorizacoes-transporte-b2c': <AutorizacoesTransportePage canal="B2C" />,
    'autorizacoes-transporte-atacado': <AutorizacoesTransportePage canal="ATACADO" />,
    'autorizacoes-transporte-lotacao': <AutorizacoesTransportePage canal="LOTACAO" />,
    'autorizacoes-suprimentos': <AutorizacoesTransportePage canal="SUPRIMENTOS" />,
    'gestao-contratos': <GestaoContratosPage sessao={sessao} />,
    robos: <RobosPage />,
    'perguntas-ia': <PerguntasIaPage sessao={sessao} abrir={perguntaIaAberta} />,
    'ada-monitor': <AdaMonitorPage />,
    'alertas-cte-valor': <AlertasCteValorPage sessao={sessao} />,
    'alertas-frete-pct': <AlertasFretePctPage sessao={sessao} />,
    'consulta-tracking': <ConsultaTrackingPage />,
    'painel-black': <PainelBlackPage />,
    metas: <MetasPage />,
    'tabelas-originais': <TabelasOriginaisPage transportadoras={transportadorasMemo} sessao={sessao} />,
    transportadoras: <TransportadorasPage transportadoras={transportadorasMemo} transportadoraSelecionadaId={transportadoraSelecionadaId} origemSelecionadaId={origemSelecionadaId} onOpenTransportadora={abrirTransportadora} onOpenOrigem={setOrigemSelecionadaId} onVoltar={voltarTransportadoras} store={store} sessao={sessao} />,
  };

  const content = paginas[paginaAtual] || (
    <div className="panel-card">
      <div className="panel-title">Sem acesso</div>
      <p>Seu perfil não tem permissão para acessar esta tela.</p>
    </div>
  );

  return (
    <div className={`app-layout ${sidebarRecolhida ? 'sidebar-collapsed' : ''}`}>
      <AdaBoasVindas />
      <SupabaseStatusBanner />
      <button
        type="button"
        className="mobile-menu-button"
        onClick={() => setMenuMobileAberto(true)}
        aria-label="Abrir menu"
      >
        <span />
        <span />
        <span />
      </button>
      <Sidebar
        paginaAtual={paginaAtual}
        onMudarPagina={mudarPagina}
        usuario={sessao}
        onLogout={sair}
        recolhida={sidebarRecolhida}
        menuMobileAberto={menuMobileAberto}
        onFecharMobile={() => setMenuMobileAberto(false)}
        preferencias={preferenciasInterface}
        onPreferencias={setPreferenciasInterface}
      />
      <main className="app-content">{content}</main>
      <MenuRapido
        usuario={sessao}
        preferencias={preferenciasInterface}
        onPreferencias={setPreferenciasInterface}
        paginaAtual={paginaAtual}
        onMudarPagina={mudarPagina}
        aberto={menuRapidoAberto}
        onAbrir={abrirMenuRapido}
        onFechar={fecharMenuRapido}
      />
      <AtalhosFlutuantesToggle />
      {/* ADA em todas as telas: por enquanto so Gestao. Os demais seguem com ela em Perguntas para a IA. */}
      {sessao.perfil === 'GESTAO' && <AdaGlobal key={sessao.id} sessao={sessao} onVerNaTela={(id) => { setPerguntaIaAberta({ id }); mudarPagina('perguntas-ia'); }} />}
      <IbgeRapidoModal />
      <ChamadoRapidoModal sessao={sessao} paginaAtual={paginaAtual} />
      {(usuarioTemAcesso(sessao, 'cte') || usuarioTemAcesso(sessao, 'auditoria-cte')) && <CteRapidoModal onRecalcular={usuarioTemAcesso(sessao, 'auditoria-cte') ? () => mudarPagina('auditoria-cte') : undefined} />}
      {usuarioTemAcesso(sessao, 'faturas') && ['GESTAO', 'GESTOR_AUDITORIA_FRETES', 'AUDITORIA_FRETES', 'AUDITORIA_LOTACAO'].includes(sessao?.perfil) && (
        <AvisoPrazoFaturas minimizavel oculto={avisosOcultos} sessao={sessao} onAbrir={(filtros) => { setFiltroFaturasExterno({ chave: Date.now(), ...filtros }); mudarPagina('faturas'); }} />
      )}
      {(usuarioTemAcesso(sessao, 'autorizacoes-suprimentos') || sessao?.perfil === 'NEGOCIACAO_FRETES') && paginaAtual !== 'autorizacoes-suprimentos' && (
        <AvisoAprovacoesSuprimentos movivel usuarioId={sessao?.id || sessao?.email || ''} oculto={avisosOcultos && sessao?.perfil !== 'NEGOCIACAO_FRETES'} onAbrir={() => mudarPagina('autorizacoes-suprimentos')} />
      )}
      {(usuarioTemAcesso(sessao, 'faturas') || usuarioTemAcesso(sessao, 'auditoria-cte')) && (
        <AvisoDecisoesAuditor
          usuarioId={sessao?.id || ''}
          onAbrirAuditoriaCte={usuarioTemAcesso(sessao, 'auditoria-cte') ? () => {
            mudarPagina('auditoria-cte');
            // O painel de respostas carrega depois da tela: tenta rolar ate ele por alguns segundos.
            let tentativas = 0;
            const rolar = () => {
              const painel = document.getElementById('painel-respostas-portal');
              if (painel) { painel.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
              if ((tentativas += 1) < 20) window.setTimeout(rolar, 300);
            };
            window.setTimeout(rolar, 300);
          } : undefined}
          usuarioNome={sessao?.nome || sessao?.email || ''}
          usuarioEmail={sessao?.email || ''}
          oculto={avisosOcultos}
          onAbrirFatura={usuarioTemAcesso(sessao, 'faturas') ? (fatura) => {
            setFiltroFaturasExterno({ chave: Date.now(), visao: 'todas', ...(fatura?.numero_fatura ? { abrirNumeroFatura: fatura.numero_fatura, abrirTransportadora: fatura.transportadora || '' } : {}) });
            mudarPagina('faturas');
          } : undefined}
        />
      )}
      {/* Um botao so pra esconder/mostrar todos os avisos fixos de uma vez — em vez
          de cada um ter seu proprio minimizar, o que tampava outros botoes fixos. */}
      {sessao?.perfil !== 'NEGOCIACAO_FRETES' && (
      <button
        type="button"
        onClick={() => setAvisosOcultos((v) => { const next = !v; try { window.localStorage.setItem('central_fretes_avisos_ocultos', next ? '1' : '0'); } catch { /* localStorage indisponivel: segue so na sessao */ } return next; })}
        title={avisosOcultos ? 'Mostrar avisos (Faturas, Suprimentos, Decididas)' : 'Esconder avisos (Faturas, Suprimentos, Decididas)'}
        style={{ position: 'fixed', right: 16, bottom: 244, zIndex: 9998, width: 30, height: 30, borderRadius: '50%', cursor: 'pointer', border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 2px 8px rgba(0,0,0,.15)' }}
      >
        {avisosOcultos ? '👁' : '−'}
      </button>
      )}
    </div>
  );
}
