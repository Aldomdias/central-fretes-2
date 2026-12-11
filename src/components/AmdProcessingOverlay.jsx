import amdLogo from '../assets/amd-log.png';

export const ETAPA_LABEL_AUDITORIA = {
  carregando_tabelas: 'Carregando tabelas cadastradas',
  carregando_tabelas_rotas: 'Carregando tabelas pelas rotas dos CT-es',
  carregando_tabelas_transportadora: 'Carregando tabela da transportadora',
  carregando_tabelas_completas_fallback: 'Carregando base completa de tabelas',
  processando_ctes: 'Recalculando CT-es',
  cruzando_tracking: 'Cruzando CT-es com o Tracking',
  indexando_tracking: 'Indexando a base atualizada de Tracking',
  localizando_existentes: 'Localizando CT-es já salvos',
  resimulando: 'Resimulando recorte',
  buscando_ctes: 'Buscando CT-es',
  corrigindo_tracking: 'Corrigindo base pelo tracking',
  carregando_ctes_analise: 'Carregando CT-es para análise',
  montando_painel: 'Montando o painel de gestão',
  salvando_faturas: 'Gravando faturas e CT-es',
  verificando_existentes: 'Verificando faturas já existentes',
  verificando_pedidos_existentes: 'Verificando pedidos já existentes',
  calculando_amd: 'Calculando status AMD',
  atualizando_faturas: 'Atualizando status AMD nas faturas',
  salvando_resultado_detalhado: 'Salvando resultados',
  salvando_resultados: 'Salvando resultados',
  limpando_resultado_anterior: 'Limpando resultado anterior',
  carregando_resultado_salvo: 'Carregando resultado salvo',
  concluido: 'Concluído',
  carregando_partidas_sap: 'Carregando partidas SAP do mês',
  buscando_ctes_verum: 'Buscando CT-es na base Verum',
  cruzando_competencia: 'Cruzando dados de competência',
  robo_lendo: 'Lendo os CT-es da fatura',
  robo_corrigindo_tracking: 'Corrigindo origem/destino pelo tracking',
  robo_calculando: 'Calculando status AMD',
  robo_apurando: 'Apurando desconto e entrega',
  salvando_pedidos_ecommerce: 'Salvando pedidos do marketplace',
  mapeando_destinos_pedidos: 'Mapeando destinos dos pedidos',
  coletando_pedidos_do_recorte: 'Coletando pedidos do recorte',
  processando_origem: 'Processando origem',
  salvando_jornada: 'Gravando decisão na jornada dos CT-es',
  salvando_candidatos_origem: 'Calculando e salvando candidatos da origem',
  lendo_arquivos: 'Lendo arquivos',
  gravando_registros: 'Gravando registros',
};

export function rotuloEtapaAuditoria(progresso) {
  return ETAPA_LABEL_AUDITORIA[progresso?.etapa]
    || String(progresso?.etapa || 'Processando').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

// Overlay central com a logo AMD LOG — mostra etapa atual e percentual por
// cima do resto da tela enquanto processa. Usado no Simulador, Auditoria CTe
// e na importação de Faturas.
export default function AmdProcessingOverlay({
  ativo,
  progresso,
  mensagemRodape = 'Pode levar mais tempo em bases grandes.',
  onCancelar = null,
  cancelando = false,
  detalhe = '',
}) {
  if (!ativo) return null;

  const progressoOrigemDeterminado = Number(progresso?.totalPedidosOrigem || 0) > 0;
  const carregados = progressoOrigemDeterminado
    ? Number(progresso?.pedidosProcessadosOrigem || 0)
    : Number(progresso?.carregados || 0);
  const total = progressoOrigemDeterminado
    ? Number(progresso?.totalPedidosOrigem || 0)
    : Number(progresso?.total || 0);
  const determinada = total > 0;
  // Sem total conhecido, sobe o percentual devagar conforme os registros vão
  // chegando (em vez de ficar travado num número fixo, o que parecia travamento).
  const percentual = determinada
    ? Math.min(100, Math.round((carregados / total) * 100))
    : Math.min(90, 8 + Math.round(Math.log10(carregados + 1) * 15));
  const etapa = rotuloEtapaAuditoria(progresso);
  const mensagem = progressoOrigemDeterminado
    ? `${carregados.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')} pedido(s) processado(s)${progresso?.origemAtual ? ` â€” ${progresso.origemAtual}` : ''}`
    : progresso?.etapa === 'processando_origem'
    ? `Origem ${carregados.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')}${progresso?.origemAtual ? ` — ${progresso.origemAtual}` : ''}${progresso?.pedidosNaOrigem ? ` (${progresso.pedidosNaOrigem.toLocaleString('pt-BR')} pedido(s) nessa origem)` : ''}`
    : determinada
      ? `${carregados.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')}`
      : carregados > 0
        ? `${carregados.toLocaleString('pt-BR')} registro(s) carregado(s)...`
        : 'Aguardando resposta do banco...';

  return (
    <div className="brand-processing-overlay" role="status" aria-live="polite">
      <div className="brand-processing-card">
        <div className="brand-processing-logo-wrap">
          <img src={amdLogo} alt="AMD LOG" />
        </div>
        <strong>{etapa}…</strong>
        <span>{detalhe || mensagem}</span>
        <div className="brand-processing-bar" aria-hidden="true">
          <div style={{ width: `${Math.max(6, Math.min(percentual, 100))}%` }} />
        </div>
        <em>{percentual}%</em>
        <small>{mensagemRodape}</small>
        {onCancelar && (
          <button
            type="button"
            className="danger"
            onClick={onCancelar}
            disabled={cancelando}
            style={{ marginTop: 14, padding: '9px 16px', borderRadius: 8, border: '1px solid #dc2626', background: '#fff', color: '#dc2626', fontWeight: 700, cursor: cancelando ? 'default' : 'pointer', opacity: cancelando ? 0.7 : 1 }}
          >
            {cancelando ? 'Cancelando...' : (detalhe ? 'Parar apos esta fatura' : 'Cancelar processamento')}
          </button>
        )}
      </div>
    </div>
  );
}
