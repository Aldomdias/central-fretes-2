import { LaudoGerencialReajuste } from '../components/laudos/LaudoGerencialReajuste';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import { atualizarSolicitacaoCentralNegociacao, buscarSolicitacaoCentralPorProtocolo, garantirSubsolicitacoesCentralNegociacao, obterOuCriarSolicitacaoCentralNegociacao } from '../services/centralSolicitacoesService';
import { importarTemplatePadraoSeparado } from '../utils/importadorTemplatePadrao';
import { baixarModeloTemplateFretes, baixarModeloTemplateRotas } from '../utils/modelosTemplateFormatacao';
import {
  importarTemplateCantu,
  importarModeloLotacao,
  baixarModeloLotacao,
} from '../utils/importadorTemplatesCantu';
import {
  STATUS_TABELA_NEGOCIACAO,
  TIPOS_TABELA_NEGOCIACAO,
  TIPOS_NEGOCIACAO,
  DEFAULT_GENERALIDADES,
  alternarTabelaNegociacaoNaSimulacao,
  abrirNovaRodadaTabelaNegociacao,
  abrirRevisaoNegociacaoPublicada,
  aprovarTabelaNegociacao,
  atualizarTabelaNegociacao,
  criarTabelaNegociacao,
  excluirTabelaNegociacao,
  excluirRodadaNegociacao,
  contarItensTabelaNegociacao,
  carregarItensTabelaNegociacaoParaUI,
  buscarItensTabelaNegociacaoPorTermo,
  extrairQtdItensResumoTabela,
  listarTabelasNegociacao,
  carregarHistoricoGestaoNegociacoes,
  obterTabelaNegociacao,
  carregarResumoCompletoNegociacao,
  carregarLaudoTransportadoraConsolidado,
  substituirItensTabelaNegociacao,
  limparItensTabelaNegociacao,
  listarTaxasDestino,
  salvarTaxaDestino,
  excluirTaxaDestino,
  substituirTaxasDestino,
  salvarGeneralidades,
  simularLotacaoNegociacao,
  enviarParaAprovacaoGestor,
  descontinuarNegociacao,
  aprovarGestorNegociacao,
  recusarGestorNegociacao,
  devolverParaAjusteNegociacao,
  solicitarComplementoNegociacao,
  publicarNegociacaoNaBaseOficial,
  marcarNegociacaoJaPublicada,
  garantirNegociadorAoAbrir,
  buscarCnpjTransportadoraCadastro,
  listarTransportadorasCadastro,
  buscarTabelasPrincipaisDisponiveis,
  montarTransportadoraVerumDaNegociacao,
  duplicarNegociacaoComIbgeOrigem,
} from '../services/tabelasNegociacaoService';
import { gerarArquivosVerum } from '../utils/importacao';
import { cnpjPreenchidoValido, formatarCnpj, normalizarCnpj, obterRaizCnpj } from '../utils/cnpj';
import { LaudoNegociacaoTemplate, LaudoRodadasNegociacaoTemplate } from '../components/laudos';
import LaudoTransportadoraConsolidadoTemplate from '../components/laudos/LaudoTransportadoraConsolidadoTemplate';
import LaudoEmailAcoes from '../components/laudos/LaudoEmailAcoes';
import CampoOrigemMunicipio from '../components/CampoOrigemMunicipio';
import { laudoConsolidadoPorAudience, LAUDO_AUDIENCE, montarExcelAjusteRotaFaixaConsolidado } from '../utils/laudoTransportadoraConsolidado';
import { montarLaudosNegociacao, recuperarLaudoNegociacao } from '../utils/laudosNegociacaoHtml';
import { montarLaudosRodadasNegociacao } from '../utils/laudosRodadasNegociacaoHtml';
import {
  baixarLaudoRodadasEmail,
  baixarLaudoRodadasExcel,
  baixarLaudoRodadasHtml,
  baixarLaudoRodadasTexto,
  baixarLaudoTransportadoraConsolidadoHtml,
  baixarLaudoTransportadoraConsolidadoTexto,
  baixarLaudoTransportadoraConsolidadoEmail,
  baixarLaudoTransportadoraConsolidadoEml,
  gerarLaudoRodadasPdf,
  gerarLaudoTransportadoraConsolidadoPdf,
} from '../utils/laudoRodadasExport';
import { carregarSessao } from '../utils/authLocal';
import { podePublicarOficial, usuarioEhGestor, enriquecerTabelaGestao, getEstadoSimulacaoNegociacao } from '../utils/tabelasNegociacaoGestao';
import PublicacaoOficialModal from '../components/tabelasNegociacao/PublicacaoOficialModal';
import GestaoShell from '../components/tabelasNegociacao/GestaoShell';
import NegociacaoDetalheCabecalho from '../components/tabelasNegociacao/NegociacaoDetalheCabecalho';
import {
  lerEstadoUrlNegociacao,
  abrirNegociacaoNaUrl,
  limparNegociacaoDaUrl,
  escreverEstadoUrlNegociacao,
} from '../utils/negociacaoUrlState';
import { cederThread, esperarLeve } from '../utils/cederThread';

// ─── helpers ──────────────────────────────────────────────────────────────────

function hojeISO() { return new Date().toISOString().slice(0, 10); }
function fimTresAnosISO() {
  const d = new Date(); d.setFullYear(d.getFullYear() + 3); return d.toISOString().slice(0, 10);
}
function gerarId(p) {
  return globalThis.crypto?.randomUUID
    ? p + '-' + globalThis.crypto.randomUUID()
    : p + '-' + Date.now() + '-' + Math.random().toString(16).slice(2);
}
function normalizarTexto(v) { return String(v ?? '').trim(); }
function numeroOuVazio(v) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v); return Number.isFinite(n) ? n : v;
}
function formatMoney(v) {
  return Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}
function formatPercent(v) { return Number(v || 0).toFixed(2) + '%'; }
function formatNumber(v, casas = 0) {
  return Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
}
function nomeArquivoSeguro(v, fallback = 'arquivo') {
  return String(v || fallback).toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') || fallback;
}
function formatDateBR(v) {
  if (!v) return '-';
  var d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString('pt-BR');
}

class LaudoRodadasErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { erro: null };
  }

  static getDerivedStateFromError(error) {
    return { erro: error };
  }

  componentDidCatch(error, info) {
    console.error('Erro ao renderizar LaudoRodadasNegociacaoTemplate:', error, info);
  }

  render() {
    if (this.state.erro) {
      return (
        <div className="sim-alert danger" style={{ marginTop: 12 }}>
          <strong>Erro ao carregar o laudo geral das rodadas.</strong>
          <br />
          <span>{this.state.erro?.message || String(this.state.erro || 'Erro desconhecido')}</span>
          <br />
          <small>A tabela de rodadas foi preservada. Abra o console do navegador para ver o detalhe técnico.</small>
        </div>
      );
    }

    return this.props.children;
  }
}

function getResumoTabela(tabela) {
  return tabela && tabela.resumo_simulacao && typeof tabela.resumo_simulacao === 'object' && !Array.isArray(tabela.resumo_simulacao)
    ? tabela.resumo_simulacao
    : {};
}
function getTipoNegociacaoTabela(tabela) {
  var tipo = normalizarTexto(tabela && (tabela.tipo_negociacao || tabela.tipoNegociacao)).toUpperCase();
  if (tipo) return tipo;
  if (normalizarTexto(tabela && tabela.tipo_tabela).toUpperCase() === 'LOTACAO') return 'TABELA_LOTACAO';
  return 'NOVA_TABELA';
}
function getTipoNegociacaoLabel(tipo) {
  var normalizado = normalizarTexto(tipo).toUpperCase();
  var found = TIPOS_NEGOCIACAO.find(function(item) { return item.value === normalizado; });
  return found ? found.label : 'Nova tabela / Novo transportador';
}
// Texto curto do que a publicação fez: alternativa com vigência nas origens
// que já existiam e/ou origens novas incluídas na transportadora.
function resumoPublicacaoOficial(tabela) {
  var promo = (tabela && (tabela.nova_tabela_aprovada_snapshot || (tabela.resumo_simulacao || {}).promocao_oficial)) || {};
  var partes = [];
  var reaj = promo.reajuste_vigencia;
  if (reaj && reaj.origens) {
    partes.push('Aba "' + reaj.grupo + '" criada em ' + reaj.origens + ' origem(ns) existente(s)'
      + (reaj.cidades && reaj.cidades.length ? ' (' + reaj.cidades.join(', ') + ')' : '')
      + (reaj.inicio ? ', vigente a partir de ' + String(reaj.inicio).split('-').reverse().join('/') : '') + '.');
  }
  if (promo.origens_novas && promo.origens_novas.length) {
    partes.push('Origem(ns) nova(s) incluída(s) em ' + (promo.transportadora || 'transportadora') + ': ' + promo.origens_novas.join(', ') + '.');
  }
  if (promo.transportadora && promo.transportadora_existente === false) {
    partes.push('Transportadora ' + promo.transportadora + ' não existia na base oficial e foi cadastrada.');
  }
  return partes.join(' ');
}
function isReajusteNegociacao(tabela) {
  return getTipoNegociacaoTabela(tabela) === 'REAJUSTE_TABELA_EXISTENTE';
}
function isLotacaoNegociacao(tabela) {
  return getTipoNegociacaoTabela(tabela) === 'TABELA_LOTACAO' || normalizarTexto(tabela && tabela.tipo_tabela).toUpperCase() === 'LOTACAO';
}
function getLaudosTabela(tabela) {
  var resumo = getResumoTabela(tabela);
  var laudosSalvos = resumo.laudos && typeof resumo.laudos === 'object' && !Array.isArray(resumo.laudos)
    ? resumo.laudos
    : {};
  if (!resumo.ctesAnalisados && !resumo.ctesComTabelaSelecionada && !laudosSalvos.executivo && !laudosSalvos.transportador) return {};

  var laudosGerados = montarLaudosNegociacao(resumo, {
    transportadora: tabela?.transportadora,
    canal: tabela?.canal,
    origem: tabela?.origem,
    tipoNegociacao: getTipoNegociacaoTabela(tabela),
    transportadoraBase: tabela?.transportadora_base_nome || tabela?.transportadora,
  });
  var regenerarReajuste = getTipoNegociacaoTabela(tabela) === 'REAJUSTE_TABELA_EXISTENTE';

  return {
    executivo: recuperarLaudoNegociacao(laudosSalvos.executivo, laudosGerados.executivo, regenerarReajuste),
    transportador: recuperarLaudoNegociacao(laudosSalvos.transportador, laudosGerados.transportador, regenerarReajuste),
  };
}
function getDadosLaudoSalvo(laudo) {
  if (!laudo || typeof laudo !== 'object') return null;
  return laudo.dados && typeof laudo.dados === 'object' ? laudo.dados : laudo;
}
function getHistoricoRodadasTabela(tabela) {
  var resumo = getResumoTabela(tabela);
  if (Array.isArray(resumo.historico_rodadas)) return resumo.historico_rodadas;
  if (Array.isArray(resumo.rodadas)) return resumo.rodadas;
  return [];
}
function getRodadaAtualTabela(tabela) {
  var resumo = getResumoTabela(tabela);
  var hist = getHistoricoRodadasTabela(tabela);
  return Number(resumo.rodada_atual || (hist.length ? hist[hist.length - 1].rodada : 1) || 1);
}
function negociacaoPublicada(tabela) {
  return String((tabela || {}).status_gestao || '').toUpperCase() === 'PUBLICADA_OFICIAL';
}
// O vinculo mora nas colunas revisao_* e, enquanto a migration nao roda,
// tambem em resumo_simulacao.revisao — por isso as duas leituras.
function getVinculoRevisao(tabela) {
  var resumo = getResumoTabela(tabela);
  var doJson = resumo.revisao || {};
  return {
    revisaoDeId: (tabela || {}).revisao_de_id || doJson.revisao_de_id || '',
    revisaoNumero: Number((tabela || {}).revisao_numero || doJson.revisao_numero || 0),
    revisaoAbertaId: (tabela || {}).revisao_aberta_id || doJson.revisao_aberta_id || '',
  };
}
function getCanalRegistroSimulacao(registro) {
  var canal = String((registro || {}).canal || (registro || {}).resumo?.canal || (registro || {}).resumo?.filtros?.canal || '').toUpperCase();
  return canal === 'B2B' ? 'ATACADO' : canal;
}
function getSimulacoesRodadaAtualPorCanal(tabela) {
  var rodadaAtual = getRodadaAtualTabela(tabela);
  var porCanal = new Map();
  getHistoricoRodadasTabela(tabela).forEach(function(registro) {
    if (String(registro.tipo_registro || 'SIMULACAO').toUpperCase() !== 'SIMULACAO') return;
    if (Number(registro.rodada || 1) !== rodadaAtual) return;
    var canal = getCanalRegistroSimulacao(registro);
    if (!canal) return;
    porCanal.set(canal, registro);
  });
  return Array.from(porCanal.values());
}
// Abre, em outra aba, a simulação salva na negociação dentro do Simulador do
// realizado (CT-es, rotas, memorial de cálculo e laudos).
function abrirSimulacaoSalvaNoSimulador(tabela, registro) {
  if (typeof window === 'undefined' || !tabela || !tabela.id) return;
  var params = new URLSearchParams();
  params.set('nf_page', 'simulador');
  params.set('nf_sim_neg', tabela.id);
  if (registro && registro.id) params.set('nf_sim_reg', registro.id);
  window.open(window.location.pathname + '?' + params.toString(), '_blank');
}
function BotaoAbrirSimulacaoSalva(props) {
  var registro = props.registro || null;
  var completa = Boolean(registro && registro.resumo && registro.resumo.analise_completa_id);
  return (
    <button
      className={props.compacto ? 'sim-tab' : 'primary'}
      type="button"
      title={completa
        ? 'Abre a simulação completa no Simulador: CT-es, rotas, cálculo do frete e laudos.'
        : 'Simulação salva antes da gravação completa: abre totais, rotas/UFs e amostra de CT-es. Salve de novo pelo Simulador para ter tudo.'}
      onClick={function(event) { event.preventDefault(); event.stopPropagation(); abrirSimulacaoSalvaNoSimulador(props.tabela, registro); }}
      style={props.compacto ? { marginTop: 6, fontSize: 11 } : undefined}
    >
      {props.compacto ? 'Abrir' : '🔎 Abrir simulação no Simulador'}
      {!props.compacto && registro && !completa ? ' (visão parcial)' : ''}
    </button>
  );
}
function getIndicadoresTabela(tabela, simulacaoCanal) {
  var tabelaBase = simulacaoCanal ? {} : tabela;
  var resumo = simulacaoCanal && simulacaoCanal.resumo ? simulacaoCanal.resumo : getResumoTabela(tabela);
  var ultimaSim = simulacaoCanal && simulacaoCanal.indicadores
    ? simulacaoCanal.indicadores
    : (resumo.ultima_simulacao && resumo.ultima_simulacao.indicadores ? resumo.ultima_simulacao.indicadores : {});
  var canal = simulacaoCanal ? getCanalRegistroSimulacao(simulacaoCanal) : '';
  var savingMes = Number(tabelaBase.saving_projetado || ultimaSim.saving_mes || resumo.savingSelecionadaVsRealMes || resumo.savingSelecionadaVsReal || 0);
  var savingAno = Number(ultimaSim.saving_ano || resumo.savingSelecionadaVsRealAno || (savingMes * 12) || 0);
  var faturamentoMes = Number(tabelaBase.faturamento_projetado || ultimaSim.faturamento_mes || resumo.faturamentoSelecionadaGanhadoraMes || resumo.faturamentoSelecionadaMes || resumo.freteSelecionada || 0);
  var faturamentoAno = Number(ultimaSim.faturamento_ano || resumo.faturamentoSelecionadaGanhadoraAno || resumo.faturamentoSelecionadaAno || (faturamentoMes * 12) || 0);
  var tipoNegociacao = getTipoNegociacaoTabela(tabela);
  var diasResumo = Math.max(1, Number(resumo.dias || resumo.diasBase || 0) || 1);
  var pedidosProjetadosResumo = tipoNegociacao === 'REAJUSTE_TABELA_EXISTENTE'
    ? Number(resumo.pedidosRetidosSelecionada || 0) + Number(resumo.pedidosCapturadosDeOutras || 0)
    : Number(resumo.pedidosGanhariaSelecionada || resumo.pedidosCapturadosDeOutras || resumo.ctesGanhariaSelecionada || 0);
  var volumesProjetadosResumo = tipoNegociacao === 'REAJUSTE_TABELA_EXISTENTE'
    ? Number(resumo.volumesRetidosSelecionada || 0) + Number(resumo.volumesCapturados || 0)
    : Number(resumo.volumesGanhariaSelecionada || resumo.volumesCapturados || 0);
  var pedidosDia = Number(resumo.pedidosProjetadosDia || (pedidosProjetadosResumo ? pedidosProjetadosResumo / diasResumo : 0) || ultimaSim.pedidos_ganhos_dia || ultimaSim.pedidos_dia || tabela.volumetria_dia || resumo.cargasDia || 0);
  var pedidosMes = pedidosDia * 22;
  var pedidosAno = pedidosMes * 12;
  var volumesDia = Number(resumo.volumesProjetadosDia || (volumesProjetadosResumo ? volumesProjetadosResumo / diasResumo : 0) || ultimaSim.volumes_ganhos_dia || ultimaSim.volumes_dia || resumo.volumesDia || 0);
  var volumesMes = volumesDia * 22;
  var volumesAno = volumesMes * 12;
  var percentualReal = Number(ultimaSim.percentual_frete_realizado || resumo.percentualFreteRealizado || 0);
  var percentualTabela = Number(tabelaBase.percentual_frete_projetado || ultimaSim.percentual_frete_simulado || resumo.percentualFreteTabelaGanharia || resumo.percentualFreteSelecionada || 0);
  var valorAtualRealizado = Number(tabelaBase.valor_atual_realizado || ultimaSim.valor_atual_realizado || resumo.valor_atual_realizado || resumo.freteRealizadoComTabelaSelecionada || resumo.freteRealizado || 0);
  var valorSimuladoNovaTabela = Number(tabelaBase.valor_simulado_nova_tabela || ultimaSim.valor_simulado_nova_tabela || resumo.valor_simulado_nova_tabela || resumo.freteSelecionada || 0);
  var impactoValor = Number(tabelaBase.impacto_valor || ultimaSim.impacto_valor || resumo.impacto_valor || (valorSimuladoNovaTabela - valorAtualRealizado) || 0);
  var impactoPercentual = Number(tabelaBase.impacto_percentual || ultimaSim.impacto_percentual || resumo.impacto_percentual || (valorAtualRealizado ? (impactoValor / valorAtualRealizado) * 100 : 0));
  var impactoMensal = Number(tabelaBase.impacto_mensal || ultimaSim.impacto_mensal || resumo.impacto_mensal || impactoValor || 0);
  var impactoAnual = Number(tabelaBase.impacto_anual || ultimaSim.impacto_anual || resumo.impacto_anual || (impactoMensal * 12) || 0);
  var fretePctAtual = Number(tabelaBase.frete_percentual_nf_atual || ultimaSim.frete_percentual_nf_atual || resumo.frete_percentual_nf_atual || resumo.percentualFreteRealizadoComTabela || percentualReal || 0);
  var fretePctSimulado = Number(tabelaBase.frete_percentual_nf_simulado || ultimaSim.frete_percentual_nf_simulado || resumo.frete_percentual_nf_simulado || resumo.percentualFreteSelecionadaComTabela || percentualTabela || 0);
  var qtdAnalisados = Number(tabelaBase.qtd_registros_analisados || tabelaBase.ctes_analisados || ultimaSim.qtd_registros_analisados || resumo.qtd_registros_analisados || resumo.ctesAnalisados || 0);
  var qtdComTabela = Number(tabelaBase.qtd_registros_com_tabela || tabelaBase.ctes_atendidos || ultimaSim.qtd_registros_com_tabela || resumo.qtd_registros_com_tabela || resumo.ctesComTabelaSelecionada || 0);
  return {
    tipoNegociacao: tipoNegociacao,
    isReajuste: tipoNegociacao === 'REAJUSTE_TABELA_EXISTENTE',
    isLotacao: tipoNegociacao === 'TABELA_LOTACAO',
    canal: canal,
    canalLabel: canal === 'ATACADO' ? 'B2B / Atacado' : canal,
    temSimulacao: Boolean(simulacaoCanal || resumo.ultima_simulacao || resumo.salvo_em || tabela.aderencia_projetada || tabela.saving_projetado || tabela.faturamento_projetado || tabela.impacto_valor || tabela.valor_simulado_nova_tabela),
    rodada: getRodadaAtualTabela(tabela),
    aderencia: Number(tabelaBase.aderencia_projetada || ultimaSim.aderencia || resumo.aderenciaSelecionada || 0),
    savingMes: savingMes, savingAno: savingAno, faturamentoMes: faturamentoMes, faturamentoAno: faturamentoAno,
    pedidosDia: pedidosDia, pedidosMes: pedidosMes, pedidosAno: pedidosAno,
    volumesDia: volumesDia, volumesMes: volumesMes, volumesAno: volumesAno,
    percentualReal: percentualReal, percentualTabela: percentualTabela, reducaoPercentual: percentualReal && percentualTabela ? percentualReal - percentualTabela : 0,
    fretePctAtual: fretePctAtual, fretePctSimulado: fretePctSimulado,
    valorAtualRealizado: valorAtualRealizado, valorSimuladoNovaTabela: valorSimuladoNovaTabela,
    impactoValor: impactoValor, impactoPercentual: impactoPercentual, impactoMensal: impactoMensal, impactoAnual: impactoAnual,
    ctesAnalisados: qtdAnalisados,
    ctesAtendidos: qtdComTabela,
    rotasSemCobertura: Number(tabelaBase.rotas_sem_cobertura || resumo.ctesSemTabelaSelecionada || 0),
    rotasComGanho: Number(ultimaSim.rotas_com_ganho || resumo.qtdRotasComGanhoSelecionada || 0),
    rotasGanhas: Number(ultimaSim.rotas_ganhas || resumo.qtdRotasGanhasSelecionada || 0),
    rotasParciais: Number(ultimaSim.rotas_parciais || resumo.qtdRotasParciaisSelecionada || 0),
    freteCapturado: Number(ultimaSim.frete_capturado || resumo.freteCapturadoRealizado || 0),
    ctesCapturados: Number(ultimaSim.ctes_capturados || resumo.ctesCapturadosDeOutras || 0),
    estadosComparacao: Array.isArray(resumo.resumoPorEstado) ? resumo.resumoPorEstado : [],
    estadosGanhadores: Array.isArray(resumo.estadosGanhadoresDestaque) ? resumo.estadosGanhadoresDestaque : [],
    transportadorasPerda: Array.isArray(resumo.transportadorasPerdaDestaque) ? resumo.transportadorasPerdaDestaque : [],
    rotasGanhasDestaque: Array.isArray(resumo.rotasGanhasDestaque) ? resumo.rotasGanhasDestaque : [],
    analiseReajuste: resumo.analiseReajuste || {},
  };
}
function origemTabelaLabel(tabela) {
  var origem = normalizarTexto(tabela && tabela.origem);
  var ufOrigem = normalizarTexto(tabela && tabela.uf_origem);
  var ufDestino = normalizarTexto(tabela && tabela.uf_destino);
  var resumo = getResumoTabela(tabela);
  var origensDetectadas = Array.isArray(resumo.origens_detectadas) ? resumo.origens_detectadas : [];
  var partes = [];

  if (origem || ufOrigem) {
    partes.push('Origem: ' + (origem || 'Todas') + (ufOrigem ? '/' + ufOrigem : ''));
  } else if (origensDetectadas.length) {
    var principais = origensDetectadas.slice(0, 2).map(function(o) {
      var cidade = normalizarTexto(o.cidade);
      var uf = normalizarTexto(o.uf);
      return (cidade || 'Origem') + (uf ? '/' + uf : '');
    }).join(', ');
    var extra = origensDetectadas.length > 2 ? ' +' + (origensDetectadas.length - 2) : '';
    partes.push('Origem detectada: ' + principais + extra);
  }

  if (ufDestino) partes.push('Destino: ' + ufDestino);
  return partes.join(' · ') || '-';
}

function origemTabelaChipLabel(tabela) {
  var origem = normalizarTexto(tabela && tabela.origem);
  var ufOrigem = normalizarTexto(tabela && tabela.uf_origem);
  if (origem || ufOrigem) {
    return (origem || 'Todas') + (ufOrigem ? '/' + ufOrigem : '');
  }
  var resumo = getResumoTabela(tabela);
  var origensDetectadas = Array.isArray(resumo.origens_detectadas) ? resumo.origens_detectadas : [];
  var detectada = origensDetectadas.find(function(o) {
    return normalizarTexto(o && o.cidade) || normalizarTexto(o && o.uf);
  });
  if (detectada) {
    var cidade = normalizarTexto(detectada.cidade);
    var uf = normalizarTexto(detectada.uf);
    return (cidade || 'Origem') + (uf ? '/' + uf : '');
  }
  return '';
}

// Identifica a tabela quando a mesma transportadora+origem tem mais de uma
// (ex.: "Agrícola" x "Normal"). Retorna '' para tabela principal sem rótulo.
function rotuloVarianteTabela(tabela) {
  var variante = normalizarTexto(tabela && tabela.variante_tabela);
  if (variante) return variante;
  return normalizarTexto(tabela && tabela.tabela_alternativa_de) ? 'Alternativa' : '';
}

function negociacaoTemOrigemIdentificavel(tabela) {
  return Boolean(origemTabelaChipLabel(tabela));
}

function normalizarOrigemComparacao(valor) {
  return normalizarTexto(valor)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

function itemOrigemDivergeNegociacao(tabela, item) {
  if (!tabela || !item) return false;
  var origemNeg = normalizarOrigemComparacao(tabela.origem);
  var ufNeg = normalizarOrigemComparacao(tabela.uf_origem);
  if (!origemNeg && !ufNeg) return false;
  var origemItem = normalizarOrigemComparacao(item.cidade_origem || item.origem);
  var ufItem = normalizarOrigemComparacao(item.uf_origem);
  if (origemNeg && origemItem && origemItem !== origemNeg) return true;
  if (ufNeg && ufItem && ufItem !== ufNeg) return true;
  return false;
}

function origemItemLabel(item) {
  var cidade = normalizarTexto(item && item.cidade_origem);
  var uf = normalizarTexto(item && item.uf_origem);
  if (!cidade && !uf) return '-';
  return cidade + (uf ? '/' + uf : '');
}

// ─── constantes ───────────────────────────────────────────────────────────────

function PainelAnaliseReajuste({ analise = {} }) {
  var impacto = analise.impactoProprio || {};
  var captura = analise.capturaRealizado || {};
  var competitivo = analise.competitividade || {};
  var compararConcorrentes = analise.compararConcorrentes === true;
  var aumentos = Array.isArray(impacto.rotasAumento) ? impacto.rotasAumento : [];
  var reducoes = Array.isArray(impacto.rotasReducao) ? impacto.rotasReducao : [];
  var transportadoras = Array.isArray(captura.transportadoras) ? captura.transportadoras : [];
  var perdas = Array.isArray(competitivo.rotasPerdemCompetitividade) ? competitivo.rotasPerdemCompetitividade : [];
  var ganhos = Array.isArray(competitivo.rotasGanhamCompetitividade) ? competitivo.rotasGanhamCompetitividade : [];
  if (!Object.keys(impacto).length && !Object.keys(competitivo).length) return null;

  return (
    <div style={{ display: 'grid', gap: 16, marginBottom: 18 }}>
      <div className="sim-parametros-box">
        <div className="sim-parametros-header"><div><strong>Visão 1 · Impacto contra o realizado</strong><p style={{ margin: '4px 0 0', color: '#64748b', fontSize: 12 }}>Quanto o custo muda ao aplicar a tabela reajustada nos CT-es cobertos do recorte realizado.</p></div></div>
        <div className="summary-strip" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginTop: 12 }}>
          <div className="summary-card"><span>Frete atual</span><strong>{formatMoney(impacto.valorAtual)}</strong></div>
          <div className="summary-card"><span>Frete reajustado</span><strong>{formatMoney(impacto.valorNovo)}</strong></div>
          <div className="summary-card"><span>Impacto financeiro</span><strong style={{ color: Number(impacto.impactoValor) > 0 ? '#dc2626' : '#15803d' }}>{formatMoney(impacto.impactoValor)}</strong><small>{formatPercent(impacto.impactoPercentual)}</small></div>
          <div className="summary-card"><span>Frete sobre NF</span><strong>{formatPercent(impacto.fretePctNovo)}</strong><small>Atual: {formatPercent(impacto.fretePctAtual)}</small></div>
          <div className="summary-card"><span>Rotas alteradas</span><strong>{aumentos.length + reducoes.length}</strong><small>{aumentos.length} aumentos · {reducoes.length} reduções</small></div>
          <div className="summary-card"><span>Volumetria impactada</span><strong>{formatNumber(impacto.volumetriaImpactada, 0)}</strong></div>
        </div>
        <div className="feature-grid import-grid" style={{ marginTop: 12 }}>
          <div className="sim-cobertura-lista"><strong>Maiores aumentos</strong>{aumentos.slice(0, 6).map(function(item) { return <div key={'reaj-aum-' + item.chave}>{item.rota} · {formatMoney(item.diferenca)} ({formatPercent(item.diferencaPercentual)})</div>; })}{!aumentos.length ? <div>Sem aumento por rota.</div> : null}</div>
          <div className="sim-cobertura-lista"><strong>Maiores reduções</strong>{reducoes.slice(0, 6).map(function(item) { return <div key={'reaj-red-' + item.chave}>{item.rota} · {formatMoney(item.diferenca)} ({formatPercent(item.diferencaPercentual)})</div>; })}{!reducoes.length ? <div>Sem redução por rota.</div> : null}</div>
        </div>
      </div>

      <div className="sim-parametros-box">
        {compararConcorrentes ? (
          <>
            <div className="sim-parametros-header"><div><strong>Visão 2 · Comparação com tabelas concorrentes</strong><p style={{ margin: '4px 0 0', color: '#64748b', fontSize: 12 }}>Exibida porque a comparação com tabelas oficiais/concorrentes foi selecionada na simulação.</p></div></div>
            <div className="summary-strip" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginTop: 12 }}>
              <div className="summary-card"><span>Ganhos atuais</span><strong>{formatNumber(competitivo.ganhosAtuais, 0)}</strong></div>
              <div className="summary-card"><span>Ganhos projetados</span><strong>{formatNumber(competitivo.ganhosProjetados, 0)}</strong></div>
              <div className="summary-card"><span>Aderência atual</span><strong>{formatPercent(competitivo.aderenciaAtual)}</strong></div>
              <div className="summary-card"><span>Aderência projetada</span><strong>{formatPercent(competitivo.aderenciaProjetada)}</strong></div>
              <div className="summary-card"><span>Rotas ganhas/perdidas</span><strong>{formatNumber(competitivo.rotasGanhas, 0)} / {formatNumber(competitivo.rotasPerdidas, 0)}</strong></div>
              <div className="summary-card"><span>Volume atual/projetado</span><strong>{formatNumber(competitivo.volumesAtuais, 0)} / {formatNumber(competitivo.volumesProjetados, 0)}</strong></div>
            </div>
            <div className="feature-grid import-grid" style={{ marginTop: 12 }}>
              <div className="sim-cobertura-lista"><strong>Passa a ganhar</strong>{ganhos.slice(0, 6).map(function(item) { return <div key={'reaj-ganho-' + item.chave}>{item.rota} · +{formatNumber(item.variacaoGanhos, 0)} CT-e(s)</div>; })}{!ganhos.length ? <div>Nenhuma rota ganhou aderência.</div> : null}</div>
              <div className="sim-cobertura-lista"><strong>Perde aderência</strong>{perdas.slice(0, 6).map(function(item) { return <div key={'reaj-perda-' + item.chave}>{item.rota} · {formatNumber(item.variacaoGanhos, 0)} CT-e(s)</div>; })}{!perdas.length ? <div>Nenhuma rota perdeu aderência.</div> : null}</div>
            </div>
          </>
        ) : (
          <>
            <div className="sim-parametros-header"><div><strong>Visão 2 · Captura sobre o realizado</strong><p style={{ margin: '4px 0 0', color: '#64748b', fontSize: 12 }}>Compara a nova tabela com os CT-es realizados por todas as transportadoras que carregaram, sem consultar outras tabelas.</p></div></div>
            <div className="summary-strip" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginTop: 12 }}>
              <div className="summary-card"><span>CT-es capturados</span><strong>{formatNumber(captura.ctesCapturados, 0)}</strong></div>
              <div className="summary-card"><span>Frete que migra</span><strong>{formatMoney(captura.freteRealCapturado)}</strong></div>
              <div className="summary-card"><span>Frete na nova tabela</span><strong>{formatMoney(captura.freteNovaTabela)}</strong></div>
              <div className="summary-card"><span>Diferença capturada</span><strong>{formatMoney(captura.savingCapturado)}</strong></div>
              <div className="summary-card"><span>Volumes capturados</span><strong>{formatNumber(captura.volumesCapturados, 0)}</strong></div>
              <div className="summary-card"><span>Transportadoras afetadas</span><strong>{formatNumber(transportadoras.length, 0)}</strong></div>
            </div>
            <div className="sim-cobertura-lista" style={{ marginTop: 12 }}>
              <strong>De quem a nova tabela retira volume</strong>
              {transportadoras.slice(0, 10).map(function(item) {
                return <div key={'reaj-captura-' + item.transportadora}><strong>{item.transportadora}</strong> · {formatNumber(item.ctesCedidosSelecionada, 0)} CT-e(s) · {formatNumber(item.volumesCedidosSelecionada, 0)} volume(s) · {formatMoney(item.freteCedidoSelecionada)}</div>;
              })}
              {!transportadoras.length ? <div>Nenhuma transportadora perderia volume para a nova tabela neste recorte.</div> : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const CANAIS = ['ATACADO', 'B2C', 'INTERCOMPANY', 'REVERSA'];
const UF_OPTIONS = ['','AC','AL','AM','AP','BA','CE','DF','ES','GO','MA','MG','MS','MT','PA','PB','PE','PI','PR','RJ','RN','RO','RR','RS','SC','SE','SP','TO'];
const TIPOS_IMPORTACAO = [
  { value: 'VERUM_ROTAS_FRETES', label: '1. Verum/Sistema — Rotas + Fretes' },
  { value: 'CANTU_MODELO_UNICO', label: '2. Cantu Fracionado — Arquivo único' },
  { value: 'LOTACAO_TRANSPORTADORA', label: '3. Lotação — Modelo Transportadora' },
];
const SUBTIPOS_CANTU = [
  { value: 'B2B_FAIXA_PESO', label: 'B2B — Faixa de Peso' },
  { value: 'B2B_PERCENTUAL', label: 'B2B — Percentual' },
  { value: 'B2C_FAIXA_PESO', label: 'B2C — Faixa de Peso' },
  { value: 'B2C_PERCENTUAL', label: 'B2C — Percentual' },
];
function descreverCoringasTaxa(lista) {
  var itens = Array.isArray(lista) ? lista : [];
  if (!itens.length) return '-';
  return itens.map(function(te) {
    var partes = [];
    var min = Number(te.min) || 0;
    var valorKg = Number(te.valorKg ?? te.valor_kg) || 0;
    var franquia = Number(te.franquiaKg ?? te.franquia_kg) || 0;
    if (Number(te.pct) > 0) partes.push(Number(te.pct).toLocaleString('pt-BR') + '% NF' + (min > 0 ? ' (mín. ' + formatMoney(min) + ')' : ''));
    if (Number(te.pctFrete ?? te.pct_frete) > 0) partes.push(Number(te.pctFrete ?? te.pct_frete).toLocaleString('pt-BR') + '% Frete' + (min > 0 && !Number(te.pct) ? ' (mín. ' + formatMoney(min) + ')' : ''));
    if (Number(te.valor) > 0) partes.push(formatMoney(te.valor) + ' fixo');
    if (Number(te.valorPorPeso) > 0) partes.push(formatMoney(te.valorPorPeso) + '/' + (Number(te.pesoBase) || 100) + ' kg');
    if (valorKg > 0) {
      var minKg = Number(te.pct) > 0 ? 0 : min;
      partes.push(franquia > 0
        ? 'até ' + franquia.toLocaleString('pt-BR') + ' kg: ' + formatMoney(minKg) + ' · acima: ' + formatMoney(valorKg) + '/kg (mín. ' + formatMoney(minKg) + ')'
        : formatMoney(valorKg) + '/kg' + (minKg > 0 ? ' (mín. ' + formatMoney(minKg) + ')' : ''));
    }
    return (te.nome || 'Coringa') + ': ' + (partes.join(' + ') || '-');
  }).join(' | ');
}

const TAXA_EXTRA_VAZIA = { nome: '', valor: '', pct: '', pctFrete: '', min: '', valorPorPeso: '', pesoBase: '', valorKg: '', franquiaKg: '' };
const TAXA_VAZIA = {
  ibge_destino: '', uf_destino: '', cidade_destino: '',
  tda: '', trt: '', suframa: '', outras_taxas: '',
  gris: '', gris_minimo: '', advalorem: '', advalorem_minimo: '', observacao: '',
  taxas_extras: [],
};
const FORM_VAZIO = {
  transportadora: '', canal: 'ATACADO', tipo_tabela: 'FRACIONADO',
  tipo_negociacao: 'NOVA_TABELA', transportadora_base_nome: '', tabela_base_id: '',
  comparar_com_proprio_realizado: false, periodo_realizado_inicio: '', periodo_realizado_fim: '',
  tipo_veiculo: '',
  status: 'EM NEGOCIAÇÃO', descricao: '', regiao: '', origem: '',
  uf_origem: '', uf_destino: '', data_recebimento: hojeISO(),
  data_inicio_prevista: '', incluir_simulacao: false, observacao: '',
  numero_amd: '', solicitacao_amd_id: '',
  saving_projetado: '', aderencia_projetada: '',
  // Tabela alternativa (ex.: OTR/fora de estrada, rodas) de uma tabela
  // principal já cadastrada, mesma transportadora+origem. Vazio = tabela
  // principal normal, sem mudar nada do fluxo padrão.
  tabela_alternativa_de: '', variante_tabela: '',
};
const NOVA_ORIGEM_VAZIA = {
  origem: '', uf_origem: '', uf_destino: '', descricao: '', observacao: '',
  copiar_generalidades: true, incluir_simulacao: true,
};

function ajustarFormPorTipoNegociacao(form, tipo) {
  var tipoNorm = normalizarTexto(tipo).toUpperCase() || 'NOVA_TABELA';
  var next = Object.assign({}, form, { tipo_negociacao: tipoNorm });
  if (tipoNorm === 'TABELA_LOTACAO') {
    next.tipo_tabela = 'LOTACAO';
    next.canal = 'LOTACAO';
    next.comparar_com_proprio_realizado = false;
  } else {
    next.tipo_tabela = 'FRACIONADO';
    if (next.canal === 'LOTACAO') next.canal = 'ATACADO';
    if (tipoNorm === 'REAJUSTE_TABELA_EXISTENTE') {
      next.comparar_com_proprio_realizado = true;
      if (!next.transportadora_base_nome) next.transportadora_base_nome = next.transportadora;
    }
  }
  return next;
}

// ─── helpers ──────────────────────────────────────────────────────────────────

function exportarXlsx(linhas, nomeArquivo, aba) {
  if (!linhas || !linhas.length) return;
  const ws = XLSX.utils.json_to_sheet(linhas);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, aba || 'Dados');
  XLSX.writeFile(wb, nomeArquivo);
}

function aguardarTela() {
  return new Promise(function(resolve) {
    cederThread().then(resolve);
  });
}

// Monta as linhas intermediárias de rotas e cotações a partir do resultado
// bruto do importador. A saída é usada apenas para preview e para alimentar
// montarItensVerum — não é salva diretamente no banco.
function normalizarChaveImportacaoNegociacao(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

// Rotas e cotações NÃO são cruzadas (expandidas) aqui — ver comentário em
// montarLinhasFormatadas. O motor do simulador junta pelo nome na hora de
// calcular.
function montarLinhasFormatadas({ resultado, transportadora, canal, inicioVigencia, fimVigencia, origemFallback, ufOrigemFallback }) {
  const nomeT = normalizarTexto(transportadora);
  const c = normalizarTexto(canal || 'ATACADO').toUpperCase();
  const rotas = (resultado.rotas || []).map(function(item) {
    return {
      id: gerarId('rota'),
      nomeRota: item.cotacaoFinal || item.cotacao || (item.origem + ' - ' + item.ufDestino + ' - ' + item.cotacaoBase),
      ibgeOrigem: item.ibgeOrigem || '',
      cidadeOrigem: origemFallback || item.origem || '',
      ufOrigem: ufOrigemFallback || item.ufOrigem || '',
      ibgeDestino: item.ibgeDestino || '', cidadeDestino: item.cidadeDestino || '', ufDestino: item.ufDestino || '',
      cepInicial: item.cepInicial || '', cepFinal: item.cepFinal || '',
      canal: c, prazoEntregaDias: item.prazo || '', cotacaoBase: item.cotacaoBase || '',
      cotacaoFinal: item.cotacaoFinal || item.cotacao || '', inicioVigencia: inicioVigencia, fimVigencia: fimVigencia,
    };
  });
  // Não expande frete x rota aqui (uma linha por combinação de peso x CEP
  // explodia pra milhões de linhas — 4.592 fretes x 33.029 rotas já vira 1,8
  // milhão). O motor do simulador já sabe juntar rota (destino) e cotação
  // (preço) pelo nome na hora de calcular (rotaCombinaComCotacao, igual às
  // tabelas cadastradas manualmente) — inclusive escolhendo a rota certa por
  // CEP quando existem várias com o mesmo nome. Aqui só formatamos cada preço
  // como cotação "solta", sem destino próprio.
  const cotacoes = (resultado.fretes || []).map(function(item) {
    return {
      id: gerarId('cotacao'),
      rota: item.cotacaoFinal || item.cotacao || (item.origem + ' - ' + item.ufDestino + ' - ' + item.cotacaoBase),
      origem: origemFallback || item.origem || '',
      ufOrigem: ufOrigemFallback || item.ufOrigem || '',
      ufDestino: item.ufDestino || '',
      cotacaoBase: item.cotacaoBase || '', faixaPeso: item.faixaPeso || '',
      pesoMin: item.pesoInicial != null ? item.pesoInicial : '',
      pesoMax: item.pesoFinal != null ? item.pesoFinal : '',
      taxaAplicada: item.taxaAplicada != null ? item.taxaAplicada : (item.freteValor != null ? item.freteValor : ''),
      // excesso = limiar kg (ex.: 100); valorExcedente = R$/kg acima do limiar
      excesso: item.excessoKg != null ? item.excessoKg : (item.excedente != null ? item.excedente : ''),
      valorExcedente: item.valorExcedente != null ? item.valorExcedente : '',
      percentual: item.fretePercentual != null ? item.fretePercentual : '',
      freteMinimo: item.freteMinimo != null ? item.freteMinimo : '',
      advalorem: item.advalorem != null ? item.advalorem : '',
      prazo: item.prazo != null ? item.prazo : '',
      canal: c, inicioVigencia: inicioVigencia, fimVigencia: fimVigencia,
    };
  });
  return { rotas: rotas, cotacoes: cotacoes };
}

// Converte rotas e cotacoes formatadas para itens prontos para salvar em
// tabelas_negociacao_itens.
function montarItensVerum(formatado) {
  if (!formatado) return [];

  var itensRotas = (formatado.rotas || []).map(function(rota) {
    return {
      cidade_origem: rota.cidadeOrigem || '',
      uf_origem: rota.ufOrigem || '',
      ibge_origem: rota.ibgeOrigem || '',
      cidade_destino: rota.cidadeDestino || '',
      uf_destino: rota.ufDestino || '',
      ibge_destino: rota.ibgeDestino || '',
      faixa_peso: 'ROTA',
      peso_inicial: '',
      peso_final: '',
      prazo: rota.prazoEntregaDias || '',
      observacao: rota.cotacaoFinal || rota.nomeRota || '',
      origem_importacao: 'VERUM_ROTAS_FRETES',
      dados_originais: { tipo_item: 'ROTA', ...rota },
    };
  });

  var itensCotacoes = (formatado.cotacoes || []).map(function(cotacao) {
    // ── faixa_peso: "COTAÇÃO | FAIXA" ou "COTAÇÃO" (igual ao padrão Cantu) ──
    // Exemplos:
    //   faixa de peso : "CAPITAL | 0 a 2"
    //   percentual    : "CAPITAL"
    var cotNome  = String(cotacao.rota || '').toUpperCase().trim();
    var faixaRaw = String(cotacao.faixaPeso || '').trim();
    var faixaPesoFormatada = faixaRaw
      ? (cotNome ? cotNome + ' | ' + faixaRaw : faixaRaw)
      : cotNome || '';

    return {
      // dados_originais.tipo_item = 'COTACAO' para que getTipoItem() funcione
      cidade_origem: cotacao.origem || '',
      uf_origem: cotacao.ufOrigem || '',
      ibge_origem: '',
      cidade_destino: cotacao.cidadeDestino || '',
      uf_destino: cotacao.ufDestino || '',
      ibge_destino: cotacao.ibgeDestino || '',
      faixa_peso: faixaPesoFormatada,
      peso_inicial: cotacao.pesoMin != null ? cotacao.pesoMin : '',
      peso_final: cotacao.pesoMax != null ? cotacao.pesoMax : '',
      frete_minimo: cotacao.freteMinimo != null ? cotacao.freteMinimo : '',
      taxa_aplicada: cotacao.taxaAplicada != null ? cotacao.taxaAplicada : '',
      frete_percentual: cotacao.percentual != null ? cotacao.percentual : '',
      // excesso_kg  = limiar kg onde começa a cobrar excedente (ex.: 100)
      // valor_excedente = R$/kg acima do limiar (ex.: 0.50)
      excesso_kg: cotacao.excesso != null ? cotacao.excesso : '',
      valor_excedente: cotacao.valorExcedente != null ? cotacao.valorExcedente : '',
      advalorem: cotacao.advalorem != null ? cotacao.advalorem : '',
      prazo: cotacao.prazo || '',
      observacao: cotacao.rota || '',
      origem_importacao: 'VERUM_ROTAS_FRETES',
      dados_originais: { tipo_item: 'COTACAO', ...cotacao },
    };
  });

  return itensRotas.concat(itensCotacoes);
}

function getTipoItem(item) {
  return (item && item.dados_originais && item.dados_originais.tipo_item)
    || (item && item.item_tipo)
    || (item && item.faixa_peso === 'ROTA' ? 'ROTA' : 'COTACAO');
}

function statusStyle(status) {
  if (status === 'APROVADA') return { background: '#dcfce7', color: '#15803d', border: '1px solid #86efac' };
  if (status === 'EM TESTE') return { background: '#dbeafe', color: '#1d4ed8', border: '1px solid #93c5fd' };
  if (status === 'REPROVADA' || status === 'CANCELADA') return { background: '#fee2e2', color: '#dc2626', border: '1px solid #fecaca' };
  if (status === 'PROMOVIDA PARA OFICIAL') return { background: '#f3e8ff', color: '#7c3aed', border: '1px solid #c4b5fd' };
  return { background: '#fef3c7', color: '#b45309', border: '1px solid #fcd34d' };
}

function BadgeImportacao({ tipo }) {
  if (!tipo) return null;
  var map = {
    VERUM_ROTAS_FRETES: { label: 'Verum', bg: '#e0f2fe', color: '#0369a1' },
    CANTU_MODELO_UNICO: { label: 'Cantu', bg: '#fef3c7', color: '#b45309' },
    LOTACAO_TRANSPORTADORA: { label: 'Lotação', bg: '#f3e8ff', color: '#7c3aed' },
  };
  var s = map[tipo];
  if (!s) return null;
  return React.createElement('span', {
    style: { background: s.bg, color: s.color, borderRadius: 999, padding: '2px 7px', fontSize: 11, fontWeight: 700, marginLeft: 6 }
  }, s.label);
}

function normalizarCabecalhoTaxa(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function normalizarLinhaTaxaDestino(row) {
  var normalizado = {};
  Object.keys(row || {}).forEach(function(key) {
    normalizado[normalizarCabecalhoTaxa(key)] = row[key];
  });
  return normalizado;
}

function pegarCampoTaxaDestino(row, aliases) {
  var normalizado = normalizarLinhaTaxaDestino(row);
  for (var i = 0; i < aliases.length; i += 1) {
    var chave = normalizarCabecalhoTaxa(aliases[i]);
    if (normalizado[chave] !== undefined && normalizado[chave] !== null && String(normalizado[chave]).trim() !== '') {
      return normalizado[chave];
    }
  }
  return '';
}

function parseNumero(value) {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'number') return Number.isFinite(value) ? value : '';

  var texto = String(value)
    .replace(/R\$/gi, '')
    .replace(/%/g, '')
    .replace(/\s/g, '')
    .trim();

  if (!texto) return '';

  var negativo = /^-/.test(texto) || /^\(.*\)$/.test(texto);
  texto = texto.replace(/[()]/g, '').replace(/^-/, '');

  var temVirgula = texto.includes(',');
  var temPonto = texto.includes('.');

  if (temVirgula && temPonto) {
    // O separador decimal é o ÚLTIMO dos dois: cobre o formato brasileiro
    // "1.234,56" e o americano "1,065.00" (como o XLSX formata milhares).
    if (texto.lastIndexOf(',') > texto.lastIndexOf('.')) {
      texto = texto.replace(/\./g, '').replace(',', '.');
    } else {
      texto = texto.replace(/,/g, '');
    }
  } else if (temVirgula) {
    // Formato decimal brasileiro: 2,5
    texto = texto.replace(',', '.');
  } else if (temPonto) {
    // Mantém decimal americano 2.5, mas trata 1.234 / 12.345 / 123.456 como milhar.
    var partes = texto.split('.');
    var pareceMilhar = partes.length > 1 && partes.slice(1).every(function(parte) { return parte.length === 3; }) && partes[0].length <= 3;
    if (pareceMilhar) texto = texto.replace(/\./g, '');
  }

  var limpo = texto.replace(/[^0-9.]/g, '');
  if (!limpo) return '';
  var n = Number((negativo ? '-' : '') + limpo);
  return Number.isFinite(n) ? n : '';
}

function numeroPlanilha(value) {
  return parseNumero(value);
}

// Compatibilidade com nomes usados no ajuste anterior.
function normalizarLinhaModeloTaxa(row) { return normalizarLinhaTaxaDestino(row); }
function pegarCampoModeloTaxa(row, aliases) { return pegarCampoTaxaDestino(row, aliases); }
function numeroModeloTaxa(value) { return numeroPlanilha(value); }

function normalizarLinhaTaxaDestinoNegociacao(row) {
  var tde = numeroPlanilha(pegarCampoTaxaDestino(row, ['TDE (R$)', 'TDE', 'Taxa TDE']));
  var trt = numeroPlanilha(pegarCampoTaxaDestino(row, ['TRT (R$)', 'TRT', 'Taxa TRT']));

  return {
    ibge_destino: normalizarTexto(pegarCampoTaxaDestino(row, ['IBGE Destino', 'IBGE', 'Código IBGE', 'Codigo IBGE', 'Código IBGE Destino', 'Codigo IBGE Destino'])),
    uf_destino: normalizarTexto(pegarCampoTaxaDestino(row, ['UF Destino', 'UF', 'Estado Destino', 'Estado'])).toUpperCase(),
    cidade_destino: normalizarTexto(pegarCampoTaxaDestino(row, ['Cidade Destino', 'Cidade', 'Município Destino', 'Municipio Destino', 'Destino'])),
    tda: numeroPlanilha(pegarCampoTaxaDestino(row, ['TDA (R$)', 'TDA', 'Taxa TDA'])),
    tdr: 0,
    // A tabela do Supabase usa o campo trt. Quando o modelo vier com TDE, salvamos no mesmo campo para entrar no cálculo de taxa por destino.
    trt: trt !== '' ? trt : tde,
    suframa: numeroPlanilha(pegarCampoTaxaDestino(row, ['SUFRAMA (R$)', 'SUFRAMA'])),
    outras_taxas: numeroPlanilha(pegarCampoTaxaDestino(row, ['Outras (R$)', 'Outras', 'Outras Taxas', 'Outras Taxas (R$)'])),
    gris: numeroPlanilha(pegarCampoTaxaDestino(row, ['GRIS %', 'GRIS', '% GRIS', 'GRIS (%)'])),
    gris_minimo: numeroPlanilha(pegarCampoTaxaDestino(row, ['GRIS mín (R$)', 'GRIS min (R$)', 'GRIS mínimo', 'GRIS minimo', 'GRIS Mínimo (R$)', 'GRIS Minimo (R$)', 'GRIS Minimo'])),
    advalorem: numeroPlanilha(pegarCampoTaxaDestino(row, ['Ad Valorem %', 'ADV %', 'AdValorem %', 'Ad Valorem', 'ADV', '% NF', 'Ad Val', 'Ad Val (%)'])),
    advalorem_minimo: numeroPlanilha(pegarCampoTaxaDestino(row, ['Ad Val mín (R$)', 'Ad Val min (R$)', 'Ad Val mínimo', 'Ad Val minimo', 'Ad Valorem mín (R$)', 'Ad Valorem min (R$)', 'ADV mín (R$)', 'ADV min (R$)', 'Ad Val Minimo'])),
    observacao: normalizarTexto(pegarCampoTaxaDestino(row, ['Observação', 'Observacao', 'Obs'])),
    _colunas: row,
  };
}

function normalizarLinhaTaxaDestinoValida(taxa) {
  return taxa.ibge_destino || taxa.cidade_destino || taxa.uf_destino;
}

function extrairCoringasDaLinha(row) {
  // Detecta colunas dinamicas: "EMEX R$", "EMEX % NF", "EMEX Min", "EMEX R$/fracao", "EMEX kg/fracao".
  var coringas = {};
  Object.keys(row).forEach(function(col) {
    var mR = col.match(/^(.+)\s+R\$$/);
    var mRPeso = col.match(/^(.+)\s+R\$\/(?:fracao|peso|kg|100kg)$/i) || col.match(/^(.+)\s+R\$\s+por\s+(?:fracao|peso)$/i);
    var mBasePeso = col.match(/^(.+)\s+(?:kg\/fracao|Base\s*kg|kg\s*base)$/i);
    var mP = col.match(/^(.+)\s+%\s*NF$/i);
    var mM = col.match(/^(.+)\s+(?:Min|Minimo)$/i);
    var mRKg = col.match(/^(.+)\s+R\$\s+por\s+kg$/i);
    var mFranquia = col.match(/^(.+)\s+Franquia\s*kg$/i);
    if (mRKg) { var nk = mRKg[1].trim(); if (!coringas[nk]) coringas[nk] = { nome: nk }; coringas[nk].valorKg = numeroPlanilha(row[col]); }
    if (mFranquia) { var nf = mFranquia[1].trim(); if (!coringas[nf]) coringas[nf] = { nome: nf }; coringas[nf].franquiaKg = numeroPlanilha(row[col]); }
    if (mR) { var n = mR[1].trim(); if (!coringas[n]) coringas[n] = { nome: n }; coringas[n].valor = numeroPlanilha(row[col]); }
    if (mRPeso) { var np = mRPeso[1].trim(); if (!coringas[np]) coringas[np] = { nome: np }; coringas[np].valorPorPeso = numeroPlanilha(row[col]); if (/100kg/i.test(col) && !coringas[np].pesoBase) coringas[np].pesoBase = 100; }
    if (mBasePeso) { var nb = mBasePeso[1].trim(); if (!coringas[nb]) coringas[nb] = { nome: nb }; coringas[nb].pesoBase = numeroPlanilha(row[col]); }
    if (mP) { var n2 = mP[1].trim(); if (!coringas[n2]) coringas[n2] = { nome: n2 }; coringas[n2].pct = numeroPlanilha(row[col]); }
    if (mM) { var n3 = mM[1].trim(); if (!coringas[n3]) coringas[n3] = { nome: n3 }; coringas[n3].min = numeroPlanilha(row[col]); }
  });
  return Object.values(coringas).filter(function(te) { return (te.pct || 0) > 0 || (te.valor || 0) > 0 || (te.valorPorPeso || 0) > 0 || (te.valorKg || 0) > 0; });
}

function agruparLinhasTaxaDestino(linhas) {
  var mapa = new Map();
  var ordem = [];
  linhas.forEach(function(linha) {
    var chave = linha.ibge_destino || linha.cidade_destino || linha.uf_destino;
    if (!mapa.has(chave)) {
      var { _colunas, ...base } = linha;
      base.taxas_extras = extrairCoringasDaLinha(_colunas || {});
      mapa.set(chave, base);
      ordem.push(chave);
    }
  });
  return ordem.map(function(k) { return mapa.get(k); });
}

function montarTaxaDestinoDoModelo(row) {
  return normalizarLinhaTaxaDestinoNegociacao(row);
}

function exportarTaxasDestinoNegociacao(taxas, nomeTabela) {
  var nomesCoringas = [];
  (taxas || []).forEach(function(t) {
    (t.taxas_extras || []).forEach(function(te) {
      var n = (te.nome || 'Coringa').trim();
      if (!nomesCoringas.includes(n)) nomesCoringas.push(n);
    });
  });

  var linhas = (taxas || []).map(function(t) {
    var extrasMap = {};
    (t.taxas_extras || []).forEach(function(te) {
      var n = (te.nome || 'Coringa').trim();
      extrasMap[n] = te;
    });

    var linha = {
      'IBGE Destino': t.ibge_destino || '',
      'UF Destino': t.uf_destino || '',
      'Cidade Destino': t.cidade_destino || '',
      'TDA (R$)': t.tda || '',
      'TRT (R$)': t.trt || '',
      'SUFRAMA (R$)': t.suframa || '',
      'Outras (R$)': t.outras_taxas || '',
      'GRIS %': t.gris || '',
      'GRIS min (R$)': t.gris_minimo || '',
      'Ad Valorem %': t.advalorem || '',
      'Ad Val min (R$)': t.advalorem_minimo || '',
      'Observacao': t.observacao || '',
    };

    nomesCoringas.forEach(function(n) {
      var te = extrasMap[n];
      linha[n + ' R$'] = te ? (te.valor || '') : '';
      linha[n + ' R$/fracao'] = te ? (te.valorPorPeso || te.valor_por_peso || '') : '';
      linha[n + ' kg/fracao'] = te ? (te.pesoBase || te.peso_base || '') : '';
      linha[n + ' % NF'] = te ? (te.pct || '') : '';
      linha[n + ' % Frete'] = te ? (te.pctFrete || te.pct_frete || '') : '';
      linha[n + ' Min'] = te ? (te.min || '') : '';
      linha[n + ' R$ por kg'] = te ? (te.valorKg || te.valor_kg || '') : '';
      linha[n + ' Franquia kg'] = te ? (te.franquiaKg || te.franquia_kg || '') : '';
    });

    return linha;
  });

  if (!linhas.length) linhas = [{ 'IBGE Destino': '', 'UF Destino': '', 'Cidade Destino': '', 'TDA (R$)': '', 'TRT (R$)': '', 'SUFRAMA (R$)': '', 'Outras (R$)': '', 'GRIS %': '', 'GRIS min (R$)': '', 'Ad Valorem %': '', 'Ad Val min (R$)': '', 'Observacao': 'Nenhuma taxa cadastrada' }];

  var ws = XLSX.utils.json_to_sheet(linhas);
  var wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Taxas por Destino');
  var nome = (nomeTabela || 'taxas').replace(/[^a-z0-9]/gi, '_').toLowerCase();
  XLSX.writeFile(wb, 'taxas_destino_' + nome + '.xlsx');
}

function baixarModeloTaxasDestinoNegociacao() {
  var linhas = [
    {
      'IBGE Destino': '3550308',
      'UF Destino': 'SP',
      'Cidade Destino': 'SAO PAULO',
      'TDA (R$)': 0,
      'TRT (R$)': 0,
      'TDE (R$)': 0,
      'SUFRAMA (R$)': 0,
      'Outras (R$)': 0,
      'GRIS %': 0.2,
      'GRIS min (R$)': 0,
      'Ad Valorem %': 0.15,
      'Ad Val min (R$)': 0,
      'Taxa Coringa': 'TRT por destino',
      'Taxa Extra %': 0.5,
      'Taxa Extra Min': 15,
      'Taxa Extra R$': '',
      'Taxa Extra R$/fracao': '',
      'Taxa Extra kg/fracao': '',
      'Taxa Extra R$ por kg': '',
      'Taxa Extra Franquia kg': '',
      'Observacao': 'Primeira coringa desta linha',
    },
    {
      'IBGE Destino': '3550308',
      'UF Destino': 'SP',
      'Cidade Destino': 'SAO PAULO',
      'TDA (R$)': '',
      'TRT (R$)': '',
      'TDE (R$)': '',
      'SUFRAMA (R$)': '',
      'Outras (R$)': '',
      'GRIS %': '',
      'GRIS min (R$)': '',
      'Ad Valorem %': '',
      'Ad Val min (R$)': '',
      'Taxa Coringa': 'Taxa por peso',
      'Taxa Extra %': '',
      'Taxa Extra Min': '',
      'Taxa Extra R$': '',
      'Taxa Extra R$/fracao': 8.5,
      'Taxa Extra kg/fracao': 100,
      'Taxa Extra R$ por kg': '',
      'Taxa Extra Franquia kg': '',
      'Observacao': 'Valor por fracao de peso no mesmo IBGE',
    },
    {
      'IBGE Destino': '3106200',
      'UF Destino': 'MG',
      'Cidade Destino': 'BELO HORIZONTE',
      'TDA (R$)': 25,
      'TRT (R$)': 0,
      'TDE (R$)': 0,
      'SUFRAMA (R$)': 0,
      'Outras (R$)': 0,
      'GRIS %': '',
      'GRIS min (R$)': '',
      'Ad Valorem %': '',
      'Ad Val min (R$)': '',
      'Taxa Coringa': '',
      'Taxa Extra %': '',
      'Taxa Extra Min': '',
      'Taxa Extra R$': '',
      'Taxa Extra R$/fracao': '',
      'Taxa Extra kg/fracao': '',
      'Taxa Extra R$ por kg': '',
      'Taxa Extra Franquia kg': '',
      'Observacao': 'Sem coringa - campos vazios ignorados',
    },
    {
      'IBGE Destino': '3131307',
      'UF Destino': 'MG',
      'Cidade Destino': 'IPATINGA',
      'TDA (R$)': '',
      'TRT (R$)': '',
      'TDE (R$)': '',
      'SUFRAMA (R$)': '',
      'Outras (R$)': '',
      'GRIS %': '',
      'GRIS min (R$)': '',
      'Ad Valorem %': '',
      'Ad Val min (R$)': '',
      'Taxa Coringa': 'Coleta/entrega com franquia',
      'Taxa Extra %': '',
      'Taxa Extra Min': 20,
      'Taxa Extra R$': '',
      'Taxa Extra R$/fracao': '',
      'Taxa Extra kg/fracao': '',
      'Taxa Extra R$ por kg': 0.2,
      'Taxa Extra Franquia kg': 100,
      'Observacao': 'Ate 100 kg cobra o Min; acima, o maior entre Min e peso x R$ por kg',
    },
  ];
  var ws = XLSX.utils.json_to_sheet(linhas);
  var wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Taxas por Destino');
  XLSX.writeFile(wb, 'modelo_taxas_por_destino_negociacao.xlsx');
}

async function importarModeloTaxasDestinoNegociacao(file) {
  if (!file) return [];
  var buffer = await file.arrayBuffer();
  var wb = XLSX.read(buffer, { type: 'array' });
  var sheetName = wb.SheetNames && wb.SheetNames[0];
  if (!sheetName) throw new Error('Arquivo sem abas válidas.');
  var sheet = wb.Sheets[sheetName];
  var rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  var linhas = rows
    .map(normalizarLinhaTaxaDestinoNegociacao)
    .filter(normalizarLinhaTaxaDestinoValida);
  return agruparLinhasTaxaDestino(linhas);
}

// ─── componente principal ─────────────────────────────────────────────────────

export default function TabelasNegociacaoPage() {
  const [tabelas, setTabelas] = useState([]);
  const [selecionada, setSelecionada] = useState(null);
  const [itensSelecionada, setItensSelecionada] = useState([]);
  const [qtdItensDb, setQtdItensDb] = useState(0);
  const [itensCarregamentoParcial, setItensCarregamentoParcial] = useState(false);
  const [generalidades, setGeneralidades] = useState(Object.assign({}, DEFAULT_GENERALIDADES));
  const [salvandoGen, setSalvandoGen] = useState(false);
  const [taxasDestino, setTaxasDestino] = useState([]);
  const [novaTaxa, setNovaTaxa] = useState(Object.assign({}, TAXA_VAZIA));
  const [editandoTaxa, setEditandoTaxa] = useState(null);
  const [salvandoTaxa, setSalvandoTaxa] = useState(false);
  const [abaNegoc, setAbaNegoc] = useState('importacao');
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');
  const [filtros, setFiltros] = useState({ status: '', tipoTabela: '', tipoNegociacao: '', canal: '', transportadora: '' });
  const [form, setForm] = useState(Object.assign({}, FORM_VAZIO));
  // Tabela alternativa: quando marcado, o formulário exige escolher qual
  // tabela principal (mesma transportadora+origem) esta linha é alternativa.
  const [ehTabelaAlternativa, setEhTabelaAlternativa] = useState(false);
  const [tabelasPrincipaisDisponiveis, setTabelasPrincipaisDisponiveis] = useState([]);
  const [carregandoTabelasPrincipais, setCarregandoTabelasPrincipais] = useState(false);
  const [criandoSolicitacaoAmd, setCriandoSolicitacaoAmd] = useState(false);
  // Identificação da tabela já existente (variante + principal), editável no
  // painel de detalhe da negociação.
  const [identificacaoTabela, setIdentificacaoTabela] = useState({ variante: '', principalId: '' });
  const [salvandoIdentificacao, setSalvandoIdentificacao] = useState(false);
  const inputTaxasDestinoRef = useRef(null);

  const [tipoImportacao, setTipoImportacao] = useState('VERUM_ROTAS_FRETES');
  const [subtipoCantu, setSubtipoCantu] = useState('B2B_FAIXA_PESO');

  const [arquivoRotas, setArquivoRotas] = useState(null);
  const [arquivoFretes, setArquivoFretes] = useState(null);
  const [resultadoTemplate, setResultadoTemplate] = useState(null);
  const [formatado, setFormatado] = useState(null);
  const [mostrarPreview, setMostrarPreview] = useState(false);
  const [statusVerum, setStatusVerum] = useState('');
  const [lendoVerum, setLendoVerum] = useState(false);

  const [arquivoCantu, setArquivoCantu] = useState(null);
  const [resultadoCantu, setResultadoCantu] = useState(null);

  const [arquivoLotacao, setArquivoLotacao] = useState(null);
  const [resultadoLotacao, setResultadoLotacao] = useState(null);
  const [filtroItens, setFiltroItens] = useState('COTACAO');
  const [buscaItens, setBuscaItens] = useState('');
  const [somenteItensSemDestino, setSomenteItensSemDestino] = useState(false);
  const [resultadoBuscaDb, setResultadoBuscaDb] = useState(null);
  const [buscandoDb, setBuscandoDb] = useState(false);
  const [erroBuscaDb, setErroBuscaDb] = useState('');

  const [inicioVigencia, setInicioVigencia] = useState(hojeISO());
  const [fimVigencia, setFimVigencia] = useState(fimTresAnosISO());

  const [modalAprovacao, setModalAprovacao] = useState(null);
  const [aprovacao, setAprovacao] = useState({
    data_inicio_vigencia: hojeISO(), substituir_tabela_anterior: false, promover_para_oficial: false,
    usuario_aprovacao: '', observacao_aprovacao: '', justificativa_aprovacao: '', cnpj_transportadora: '',
  });
  // Escolha da transportadora da base oficial que vai receber a tabela publicada.
  // Sem isso a publicacao sempre criava um cadastro novo com o nome da negociacao
  // (era assim que nascia "CARVALIMA B2C" separada de "CARVALIMA TRANSPORTES").
  const [modalDestinoOficial, setModalDestinoOficial] = useState(null);
  const [modalNovaOrigem, setModalNovaOrigem] = useState(null);
  const [novaOrigem, setNovaOrigem] = useState(Object.assign({}, NOVA_ORIGEM_VAZIA));
  const [abrindoRodada, setAbrindoRodada] = useState(false);
  const [abrindoRevisao, setAbrindoRevisao] = useState(false);
  const [gerandoVerum, setGerandoVerum] = useState(false);
  const [laudoSalvoAberto, setLaudoSalvoAberto] = useState(null);
  const [tipoLaudoRodadas, setTipoLaudoRodadas] = useState('transportador');
  const [canalLaudoRodadas, setCanalLaudoRodadas] = useState('');
  const [tipoLaudoConsolidado, setTipoLaudoConsolidado] = useState(LAUDO_AUDIENCE.TRANSPORTADORA);
  const [exibirFaturamentoGanhoConsolidado, setExibirFaturamentoGanhoConsolidado] = useState(true);
  const [laudoTransportadora, setLaudoTransportadora] = useState(null);
  const [carregandoLaudoTransportadora, setCarregandoLaudoTransportadora] = useState(false);
  const [carregandoItensNegociacao, setCarregandoItensNegociacao] = useState(false);
  const [carregandoResumoCompleto, setCarregandoResumoCompleto] = useState(false);
  const [simulandoLotacao, setSimulandoLotacao] = useState(false);
  const [salvandoGestao, setSalvandoGestao] = useState(false);
  const [processamentoPublicacao, setProcessamentoPublicacao] = useState(null);
  const [modalDuplicarIbge, setModalDuplicarIbge] = useState(null); // { tabela } | null
  const [novaOrigemDuplicar, setNovaOrigemDuplicar] = useState({ cidade: '', uf: '', ibge: '' });
  const [telaAtiva, setTelaAtiva] = useState(function() {
    return lerEstadoUrlNegociacao().negociacaoId ? 'negociacao' : 'central';
  });
  const [carregandoDetalhe, setCarregandoDetalhe] = useState(false);
  const [abaGestao, setAbaGestao] = useState(function() { return lerEstadoUrlNegociacao().aba; });
  const urlNegociacaoRef = useRef('');
  const detalheLoadSeq = useRef(0);
  const itensLoadSeq = useRef(0);
  const resumoLoadSeq = useRef(0);
  const historicoGestaoCarregadoRef = useRef(false);
  const modalNovaOrigemAbertoEm = useRef(0);
  const [urlReopenTick, setUrlReopenTick] = useState(0);
  const sessao = useMemo(function() { return carregarSessao(); }, []);
  const itensVerumParaSalvar = useMemo(function() {
    if (!formatado) return [];
    return montarItensVerum(formatado);
  }, [formatado]);
  // Para a Revisão: quantas rotas (destinos) e quais UFs cada cotação cobre.
  const resumoRotasPorCotacao = useMemo(function() {
    var mapa = {};
    ((formatado && formatado.rotas) || []).forEach(function(r) {
      var chave = normalizarChaveImportacaoNegociacao(r.cotacaoFinal || r.nomeRota);
      if (!mapa[chave]) mapa[chave] = { qtd: 0, ufsSet: {} };
      mapa[chave].qtd += 1;
      if (r.ufDestino) mapa[chave].ufsSet[r.ufDestino] = true;
    });
    Object.keys(mapa).forEach(function(k) { mapa[k].ufs = Object.keys(mapa[k].ufsSet).join(', ') || '-'; });
    return mapa;
  }, [formatado]);
  const resumoVerumParaSalvar = useMemo(function() {
    return itensVerumParaSalvar.reduce(function(acc, item) {
      if (getTipoItem(item) === 'ROTA') acc.rotas += 1;
      else acc.cotacoes += 1;
      acc.total += 1;
      return acc;
    }, { total: 0, rotas: 0, cotacoes: 0 });
  }, [itensVerumParaSalvar]);

  const negociacoesMesmaTransportadora = useMemo(function() {
    if (!selecionada) return [];
    var nomeBase = normalizarTexto(selecionada.transportadora).toUpperCase();
    if (!nomeBase) return [];
    return tabelas
      .filter(function(t) { return normalizarTexto(t.transportadora).toUpperCase() === nomeBase; })
      .filter(negociacaoTemOrigemIdentificavel)
      .sort(function(a, b) {
        var origemA = (normalizarTexto(a.origem) + '/' + normalizarTexto(a.uf_origem)).toUpperCase();
        var origemB = (normalizarTexto(b.origem) + '/' + normalizarTexto(b.uf_origem)).toUpperCase();
        return origemA.localeCompare(origemB, 'pt-BR') || getRodadaAtualTabela(b) - getRodadaAtualTabela(a);
      });
  }, [tabelas, selecionada]);

  // Candidatas a tabela principal da selecionada: mesma transportadora e mesma
  // origem, que não sejam elas próprias alternativas.
  const candidatasTabelaPrincipal = useMemo(function() {
    if (!selecionada) return [];
    var origemSel = normalizarTexto(origemTabelaChipLabel(selecionada)).toUpperCase();
    return negociacoesMesmaTransportadora.filter(function(t) {
      if (t.id === selecionada.id) return false;
      if (normalizarTexto(t.tabela_alternativa_de)) return false;
      return !origemSel || normalizarTexto(origemTabelaChipLabel(t)).toUpperCase() === origemSel;
    });
  }, [negociacoesMesmaTransportadora, selecionada]);

  var selecionadaIdIdentificacao = selecionada ? selecionada.id : '';
  var selecionadaVariante = selecionada ? (selecionada.variante_tabela || '') : '';
  var selecionadaPrincipalId = selecionada ? (selecionada.tabela_alternativa_de || '') : '';
  useEffect(function() {
    setIdentificacaoTabela({ variante: selecionadaVariante, principalId: selecionadaPrincipalId });
  }, [selecionadaIdIdentificacao, selecionadaVariante, selecionadaPrincipalId]);

  const resumo = useMemo(() => ({
    total: tabelas.length,
    emSimulacao: tabelas.filter(function(t) { return t.incluir_simulacao; }).length,
    emTeste: tabelas.filter(function(t) { return t.status === 'EM TESTE'; }).length,
    aprovadas: tabelas.filter(function(t) { return t.status === 'APROVADA'; }).length,
    lotacao: tabelas.filter(function(t) { return t.tipo_tabela === 'LOTACAO'; }).length,
    fracionado: tabelas.filter(function(t) { return t.tipo_tabela === 'FRACIONADO'; }).length,
    novas: tabelas.filter(function(t) { return getTipoNegociacaoTabela(t) === 'NOVA_TABELA'; }).length,
    reajustes: tabelas.filter(function(t) { return getTipoNegociacaoTabela(t) === 'REAJUSTE_TABELA_EXISTENTE'; }).length,
    negociacaoLotacao: tabelas.filter(function(t) { return getTipoNegociacaoTabela(t) === 'TABELA_LOTACAO'; }).length,
  }), [tabelas]);

  const qtdItensResumo = useMemo(function() {
    return extrairQtdItensResumoTabela(selecionada || {});
  }, [selecionada]);

  const qtdItensExibicao = Math.max(qtdItensDb, itensSelecionada.length, qtdItensResumo);
  const temItensSalvos = qtdItensExibicao > 0;
  const suspeitaContagemZerada = Boolean(
    selecionada
    && qtdItensDb === 0
    && itensSelecionada.length === 0
    && qtdItensResumo > 0
    && !carregandoDetalhe
  );

  const resumoItens = useMemo(() => {
    var totaisResumo = getResumoTabela(selecionada).totais_itens || {};
    if (itensCarregamentoParcial && Number(totaisResumo.total || 0) > 0) {
      var ufsResumo = new Set(itensSelecionada.map(function(i) { return i.uf_destino; }).filter(Boolean));
      return {
        rotas: Number(totaisResumo.rotas || 0),
        cotacoes: Number(totaisResumo.cotacoes || 0),
        ufs: ufsResumo.size,
        parcial: true,
      };
    }
    var rotas = itensSelecionada.filter(function(i) { return getTipoItem(i) === 'ROTA'; });
    var cotacoes = itensSelecionada.filter(function(i) { return getTipoItem(i) !== 'ROTA'; });
    var ufs = new Set(itensSelecionada.map(function(i) { return i.uf_destino; }).filter(Boolean));
    return { rotas: rotas.length, cotacoes: cotacoes.length, ufs: ufs.size, parcial: false };
  }, [itensSelecionada, itensCarregamentoParcial, selecionada]);

  // ROTA (linha técnica) não carrega taxa/percentual/etc próprios — quem tem o
  // preço é a COTAÇÃO/FAIXA com o mesmo nome (ex.: "RJ", "ES", "MG"). Sem isso,
  // a tela mostrava zero em tudo pras 229 rotas e parecia que "não achou nada",
  // quando na verdade a cotação está vinculada por nome, só não aparecia na tabela.
  const cotacaoPorTag = useMemo(function() {
    var mapa = new Map();
    (itensSelecionada || []).forEach(function(item) {
      if (getTipoItem(item) === 'ROTA') return;
      var tag = normalizarTexto(item.observacao || (item.faixa_peso || '').split('|')[0]).trim();
      if (tag && !mapa.has(tag)) mapa.set(tag, item);
    });
    return mapa;
  }, [itensSelecionada]);

  function cotacaoResolvidaDaRota(item) {
    if (getTipoItem(item) !== 'ROTA') return null;
    var tag = normalizarTexto(item.observacao || '').trim();
    return tag ? cotacaoPorTag.get(tag) || null : null;
  }

  const itensOrigemDivergente = useMemo(function() {
    if (!selecionada || !itensSelecionada.length) return null;
    var divergentes = itensSelecionada.filter(function(item) {
      return itemOrigemDivergeNegociacao(selecionada, item);
    });
    if (!divergentes.length) return null;
    return {
      total: divergentes.length,
      origemItem: origemItemLabel(divergentes[0]),
      origemNegociacao: origemTabelaLabel(selecionada),
    };
  }, [selecionada, itensSelecionada]);

  const itensVisualizacao = useMemo(function() {
    return [].concat(itensSelecionada || []).sort(function(a, b) {
      var tipoA = getTipoItem(a) === 'ROTA' ? 1 : 0;
      var tipoB = getTipoItem(b) === 'ROTA' ? 1 : 0;
      if (tipoA !== tipoB) return tipoA - tipoB;

      var ufA = String(a.uf_destino || '');
      var ufB = String(b.uf_destino || '');
      if (ufA !== ufB) return ufA.localeCompare(ufB, 'pt-BR');

      var ibgeA = String(a.ibge_destino || '');
      var ibgeB = String(b.ibge_destino || '');
      if (ibgeA !== ibgeB) return ibgeA.localeCompare(ibgeB, 'pt-BR');

      return Number(a.peso_inicial || 0) - Number(b.peso_inicial || 0);
    });
  }, [itensSelecionada]);

  // Enquanto a busca no banco (resultadoBuscaDb) nao responde, usa a amostra
  // local carregada; quando responde, ela vira a fonte (ja veio filtrada pelo
  // termo direto no Supabase, sem limite de amostra).
  var itensBase = resultadoBuscaDb !== null ? resultadoBuscaDb : itensVisualizacao;

  const itensPorTipo = useMemo(function() {
    if (filtroItens === 'TODOS') return itensBase;
    if (filtroItens === 'ROTA') return itensBase.filter(function(i) { return getTipoItem(i) === 'ROTA'; });
    return itensBase.filter(function(i) { return getTipoItem(i) !== 'ROTA'; });
  }, [itensBase, filtroItens]);

  function itemSemDestino(item) {
    // Cotação/faixa é só preço (o destino vem das rotas de mesmo nome): não é "sem destino".
    if (getTipoItem(item) !== 'ROTA') return false;
    return !String(item.uf_destino || '').trim() && !String(item.ibge_destino || '').trim();
  }

  const itensFiltrados = useMemo(function() {
    var buscaJaFeitaNoBanco = resultadoBuscaDb !== null;
    var termo = normalizarTexto(buscaItens).toLowerCase();
    return itensPorTipo.filter(function(item) {
      if (somenteItensSemDestino && !itemSemDestino(item)) return false;
      if (buscaJaFeitaNoBanco || !termo) return true;
      var alvo = normalizarTexto([
        item.faixa_peso, item.cidade_origem, item.uf_origem,
        item.cidade_destino, item.uf_destino, item.ibge_destino,
      ].join(' ')).toLowerCase();
      return alvo.includes(termo);
    });
  }, [itensPorTipo, buscaItens, somenteItensSemDestino, resultadoBuscaDb]);

  const qtdItensSemDestino = useMemo(function() {
    return itensPorTipo.filter(itemSemDestino).length;
  }, [itensPorTipo]);

  // Busca no banco com debounce: so dispara depois que o usuario para de
  // digitar, e sempre que muda a negociacao aberta ou o termo eh apagado.
  useEffect(function() {
    var termo = String(buscaItens || '').trim();
    if (!selecionada?.id || termo.length < 2) {
      setResultadoBuscaDb(null);
      setErroBuscaDb('');
      setBuscandoDb(false);
      return undefined;
    }

    setBuscandoDb(true);
    setErroBuscaDb('');
    var cancelado = false;
    var timer = setTimeout(async function() {
      try {
        var data = await buscarItensTabelaNegociacaoPorTermo(selecionada.id, termo);
        if (!cancelado) setResultadoBuscaDb(data);
      } catch (e) {
        if (!cancelado) setErroBuscaDb(e.message || String(e));
      } finally {
        if (!cancelado) setBuscandoDb(false);
      }
    }, 400);

    return function() {
      cancelado = true;
      clearTimeout(timer);
    };
  }, [buscaItens, selecionada?.id]);

  function labelTipoItem(item) {
    return getTipoItem(item) === 'ROTA' ? 'ROTA' : 'COTAÇÃO/FAIXA';
  }

  function destinoItem(item) {
    var cidade = normalizarTexto(item.cidade_destino);
    var uf = normalizarTexto(item.uf_destino);
    var ibge = normalizarTexto(item.ibge_destino);

    if (cidade) {
      return cidade + (uf ? '/' + uf : '') + (ibge ? ' · ' + ibge : '');
    }

    if (ibge) {
      return ibge + (uf ? '/' + uf : '');
    }

    if (uf) return uf;
    // Cotação/faixa não tem destino próprio: mostra a UF do nome (ex.: "RS-INTERIOR | 0 a 30" -> RS)
    var nomeUf = String(item.faixa_peso || '').toUpperCase().match(/^([A-Z]{2})\s*-/);
    if (getTipoItem(item) !== 'ROTA' && nomeUf) return nomeUf[1] + ' (todas as rotas deste grupo)';
    return '-';
  }

  function origemItem(item) {
    return origemItemLabel(item);
  }

  function limparImport() {
    setResultadoTemplate(null); setFormatado(null); setMostrarPreview(false);
    setStatusVerum(''); setLendoVerum(false);
    setResultadoCantu(null); setResultadoLotacao(null);
    setArquivoRotas(null); setArquivoFretes(null);
    setArquivoCantu(null); setArquivoLotacao(null);
  }

  async function reportarStatusImportacao(mensagem) {
    setStatusVerum(mensagem || '');
    await aguardarTela();
  }

  async function reportarStatusVerum(mensagem) {
    return reportarStatusImportacao(mensagem);
  }

  async function copiarTextoLaudoSalvo(texto, label) {
    var conteudo = String(texto || '').trim();
    if (!conteudo) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(conteudo);
      } else {
        var area = document.createElement('textarea');
        area.value = conteudo;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.focus();
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
      setSucesso((label || 'Texto') + ' copiado para a area de transferencia.');
    } catch (e) {
      setErro('Nao foi possivel copiar o texto automaticamente.');
    }
  }

  function imprimirLaudoSalvoIsolado() {
    var laudo = document.querySelector('.modal-overlay .laudo-page');
    if (!laudo) {
      window.print();
      return;
    }

    if (laudo.classList.contains('gerencial-reajuste')) laudo.querySelectorAll('details').forEach(function(node) { node.open = true; });
    var estilos = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
      .map(function(node) { return node.outerHTML; })
      .join('\n');
    var janela = window.open('', '_blank', 'width=1000,height=900');
    if (!janela) {
      window.print();
      return;
    }

    janela.document.write(`<!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Laudo de competitividade</title>
          ${estilos}
          <style>
            body { margin: 0; background: #fff; }
            .laudo-page { box-shadow: none !important; border-radius: 0 !important; max-width: none !important; width: 100% !important; }
          </style>
        </head>
        <body>${laudo.outerHTML}</body>
      </html>`);
    janela.document.close();
    janela.focus();
    setTimeout(function() {
      janela.print();
      janela.close();
    }, 250);
  }

  function clonarLaudoSalvoComEstiloInline(origem) {
    var clone = origem.cloneNode(true);
    function copiarEstilos(noOriginal, noClone) {
      if (!noOriginal || !noClone || noOriginal.nodeType !== 1 || noClone.nodeType !== 1) return;
      var estilos = window.getComputedStyle(noOriginal);
      var css = '';
      for (var i = 0; i < estilos.length; i += 1) {
        var prop = estilos[i];
        css += prop + ':' + estilos.getPropertyValue(prop) + ';';
      }
      noClone.setAttribute('style', (noClone.getAttribute('style') || '') + ';' + css);
      Array.from(noOriginal.children || []).forEach(function(filho, index) {
        copiarEstilos(filho, noClone.children[index]);
      });
    }

    copiarEstilos(origem, clone);
    clone.setAttribute('contenteditable', 'true');
    clone.setAttribute('spellcheck', 'true');
    clone.style.outline = 'none';
    return clone;
  }

  function baixarLaudoSalvoHtml() {
    var laudo = document.querySelector('.modal-overlay .laudo-page');
    if (!laudo) return;

    var clone = clonarLaudoSalvoComEstiloInline(laudo);
    var tipo = laudoSalvoAberto?.tipo === 'transportador' ? 'transportador' : 'diretoria';
    var transportadora = laudoSalvoAberto?.dados?.transportadora || 'transportadora';
    var nomeArquivo = 'laudo-' + tipo + '-' + nomeArquivoSeguro(transportadora) + '.html';
    var html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Laudo ${tipo} - ${transportadora}</title>
  <style>
    body { margin: 0; background: #f4f6fa; color: #0f172a; font-family: Arial, sans-serif; }
    .laudo-export-shell { padding: 24px; }
    .laudo-page { box-shadow: 0 0 30px rgba(15, 23, 42, 0.12) !important; }
    .laudo-page[contenteditable="true"]:focus { outline: 3px solid #93c5fd; outline-offset: 4px; }
    @media print {
      body { background: #fff; }
      .laudo-export-shell { padding: 0; }
      .laudo-page { box-shadow: none !important; border-radius: 0 !important; max-width: none !important; width: 100% !important; }
    }
  </style>
</head>
<body>
  <main class="laudo-export-shell">
    ${clone.outerHTML}
  </main>
</body>
</html>`;

    var blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = nomeArquivo;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
  }

  function obterLaudoGeralRodadasAtual() {
    if (!selecionada) return null;
    var laudos = montarLaudosRodadasNegociacao(selecionada, { canal: canalLaudoRodadas });
    return tipoLaudoRodadas === 'transportador' ? laudos.transportador : laudos.executivo;
  }

  function obterNoLaudoGeralRodadas() {
    return document.querySelector('.laudo-rodadas-page');
  }

  function exportarLaudoGeralRodadas(tipoExport) {
    var laudo = obterLaudoGeralRodadasAtual();
    if (!laudo) {
      setErro('Não há dados suficientes para exportar o laudo geral das rodadas.');
      return;
    }
    var laudoNode = obterNoLaudoGeralRodadas();
    var ok = false;
    if (tipoExport === 'pdf') ok = gerarLaudoRodadasPdf(laudoNode, laudo);
    else if (tipoExport === 'html') ok = baixarLaudoRodadasHtml(laudoNode, laudo, tipoLaudoRodadas);
    else if (tipoExport === 'excel') ok = baixarLaudoRodadasExcel(laudo, tipoLaudoRodadas);
    else if (tipoExport === 'texto') ok = baixarLaudoRodadasTexto(laudo, tipoLaudoRodadas);
    else if (tipoExport === 'email') ok = baixarLaudoRodadasEmail(laudo, tipoLaudoRodadas);
    if (!ok && tipoExport !== 'pdf') {
      setErro('Não foi possível gerar o arquivo do laudo geral.');
      return;
    }
    if (ok || tipoExport === 'pdf') {
      setSucesso('Exportação do laudo geral iniciada.');
    }
  }

  function feedbackLaudo(mensagem, erro) {
    if (erro) setErro(mensagem);
    else setSucesso(mensagem);
  }

  function obterLaudoConsolidadoAtual() {
    if (!laudoTransportadora) return null;
    return laudoConsolidadoPorAudience(laudoTransportadora, tipoLaudoConsolidado, {
      exibirFaturamentoGanho: exibirFaturamentoGanhoConsolidado,
    });
  }

  function exportarLaudoTransportadoraConsolidado(tipoExport) {
    var laudo = obterLaudoConsolidadoAtual();
    if (!laudo) return;
    var laudoNode = document.querySelector('[data-laudo-consolidado="1"] .laudo-page');
    var ok = false;
    if (tipoExport === 'pdf') ok = gerarLaudoTransportadoraConsolidadoPdf(laudoNode, laudo);
    else if (tipoExport === 'html') ok = baixarLaudoTransportadoraConsolidadoHtml(laudoNode, laudo, tipoLaudoConsolidado);
    else if (tipoExport === 'texto') ok = baixarLaudoTransportadoraConsolidadoTexto(laudo, { exibirFaturamentoGanho: exibirFaturamentoGanhoConsolidado });
    else if (tipoExport === 'email') ok = baixarLaudoTransportadoraConsolidadoEmail(laudo, { exibirFaturamentoGanho: exibirFaturamentoGanhoConsolidado });
    if (!ok && tipoExport !== 'pdf') {
      setErro('Não foi possível gerar o arquivo do laudo consolidado.');
      return;
    }
    if (ok || tipoExport === 'pdf') {
      setSucesso('Exportação do laudo consolidado iniciada.');
    }
  }

  function exportarExcelLaudoTransportadoraConsolidado() {
    var laudo = obterLaudoConsolidadoAtual();
    if (!laudo) return;
    var tabelasOrigens = laudoTransportadora?.tabelasOrigens || [];
    if (!tabelasOrigens.length) {
      setErro('Não foi possível localizar as origens do laudo consolidado para exportar o Excel.');
      return;
    }
    var wb = montarExcelAjusteRotaFaixaConsolidado(tabelasOrigens, laudo.transportadora);
    var nomeBase = String(laudo.transportadora || 'transportadora').toLowerCase().replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '');
    XLSX.writeFile(wb, `laudo-devolutiva-ajuste-rota-${nomeBase}.xlsx`);
    setSucesso('Excel do laudo devolutiva (ajuste por rota) exportado.');
  }

  function exportarEmlLaudoTransportadoraConsolidado() {
    var laudo = obterLaudoConsolidadoAtual();
    if (!laudo) return;
    var tabelasOrigens = laudoTransportadora?.tabelasOrigens || [];
    var ok = baixarLaudoTransportadoraConsolidadoEml(laudo, tabelasOrigens);
    if (!ok) {
      setErro('Não foi possível gerar o e-mail (.eml) do laudo consolidado.');
      return;
    }
    setSucesso('E-mail (.eml) do laudo devolutiva gerado — abra o arquivo para revisar como rascunho no seu cliente de e-mail.');
  }

  async function carregar() {
    setCarregando(true); setErro('');
    try { setTabelas(await listarTabelasNegociacao(filtros)); }
    catch (e) {
      const msg = String(e?.message || 'Erro ao carregar.');
      if (/statement timeout|canceling statement/i.test(msg)) {
        setErro('Consulta cancelada por timeout no Supabase. Rode a migration resumo_capa, evite abrir várias telas pesadas ao mesmo tempo e considere upgrade do compute.');
      } else {
        setErro(msg);
      }
    }
    finally { setCarregando(false); }
  }

  async function carregarHistoricoGestaoSeNecessario() {
    if (historicoGestaoCarregadoRef.current) return;
    try {
      const rows = await carregarHistoricoGestaoNegociacoes();
      historicoGestaoCarregadoRef.current = true;
      const porId = new Map((rows || []).map((row) => [row.id, row.historico_gestao]));
      setTabelas((prev) => prev.map((t) => ({
        ...t,
        historico_gestao: porId.get(t.id) || t.historico_gestao || [],
      })));
    } catch (e) {
      setErro(e.message || 'Erro ao carregar histórico de gestão.');
    }
  }

  useEffect(function() { carregar(); }, []); // eslint-disable-line

  // Mensagens de erro/sucesso ficam no topo da página; leva a tela até elas.
  useEffect(function() {
    if ((erro || sucesso) && typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [erro, sucesso]);

  useEffect(function() {
    async function abrirNegociacaoDaUrl() {
      var estadoUrl = lerEstadoUrlNegociacao();
      var negociacaoId = estadoUrl.negociacaoId;
      if (!negociacaoId) return;
      if (carregando) return;
      if (urlNegociacaoRef.current === negociacaoId) return;

      var alvo = tabelas.find(function(t) { return String(t.id) === negociacaoId; });
      if (!alvo) {
        try {
          alvo = await obterTabelaNegociacao(negociacaoId);
          setTabelas(function(p) { return p.some(function(t) { return t.id === alvo.id; }) ? p : [alvo].concat(p); });
        } catch (_e) {
          setErro('Link inválido ou negociação não encontrada.');
          limparNegociacaoDaUrl(abaGestao);
          urlNegociacaoRef.current = '';
          setTelaAtiva('central');
          return;
        }
      }

      urlNegociacaoRef.current = negociacaoId;
      await abrirTabela(alvo, { telaNegociacao: true, sincronizarUrl: false });
    }
    abrirNegociacaoDaUrl();
  }, [carregando, tabelas, urlReopenTick]); // eslint-disable-line

  useEffect(function() {
    function onPopState() {
      var estadoUrl = lerEstadoUrlNegociacao();
      setAbaGestao(estadoUrl.aba);
      if (!estadoUrl.negociacaoId) {
        urlNegociacaoRef.current = '';
        setTelaAtiva('central');
        setSelecionada(null);
        limparImport();
        return;
      }
      if (!selecionada || selecionada.id !== estadoUrl.negociacaoId) {
        urlNegociacaoRef.current = '';
        setUrlReopenTick(function(n) { return n + 1; });
      }
    }
    window.addEventListener('popstate', onPopState);
    return function() { window.removeEventListener('popstate', onPopState); };
  }, [selecionada]);

  function handleAbaGestaoChange(aba) {
    setAbaGestao(aba);
    if (aba === 'historico' || aba === 'transportadora') {
      carregarHistoricoGestaoSeNecessario();
    }
    if (telaAtiva === 'central') {
      escreverEstadoUrlNegociacao({ page: 'tabelas-negociacao', negociacaoId: '', aba: aba });
    }
  }

  async function carregarItensNegociacao(tabelaId, tabelaRef) {
    if (!tabelaId) return;
    var loadSeq = ++itensLoadSeq.current;
    setCarregandoItensNegociacao(true);
    try {
      var detalheItens = await carregarItensTabelaNegociacaoParaUI(tabelaId);
      if (loadSeq !== itensLoadSeq.current) return;
      var tabelaAtual = tabelaRef || selecionada;
      var totalDb = Number(detalheItens.total || 0);
      var qtdResumo = extrairQtdItensResumoTabela(tabelaAtual);

      if (!totalDb && qtdResumo > 0) {
        try {
          totalDb = await contarItensTabelaNegociacao(tabelaId);
          if (loadSeq !== itensLoadSeq.current) return;
        } catch (_retryErr) {
          // mantém fallback do resumo
        }
      }

      setQtdItensDb(totalDb);
      setItensCarregamentoParcial(Boolean(detalheItens.carregamentoParcial) || (totalDb > (detalheItens.itens || []).length));
      setItensSelecionada(detalheItens.itens || []);
    } catch (e) {
      if (loadSeq === itensLoadSeq.current) {
        setErro(e.message || 'Erro ao carregar itens da negociação.');
      }
    } finally {
      if (loadSeq === itensLoadSeq.current) setCarregandoItensNegociacao(false);
    }
  }

  async function carregarTaxasNegociacao(tabelaId) {
    if (!tabelaId) return;
    try {
      var taxas = await listarTaxasDestino(tabelaId);
      setTaxasDestino(taxas);
    } catch (_e) {
      setTaxasDestino([]);
    }
  }

  async function carregarResumoCompletoNegociacaoSelecionada(tabelaId) {
    if (!tabelaId) return;
    var loadSeq = ++resumoLoadSeq.current;
    setCarregandoResumoCompleto(true);
    try {
      var resposta = await carregarResumoCompletoNegociacao(tabelaId);
      if (loadSeq !== resumoLoadSeq.current) return;
      if (!resposta?.resumo_simulacao) return;
      setSelecionada(function(prev) {
        if (!prev || prev.id !== tabelaId) return prev;
        return Object.assign({}, prev, { resumo_simulacao: resposta.resumo_simulacao, resumo_completo_disponivel: true });
      });
      setTabelas(function(prev) {
        return prev.map(function(item) {
          if (item.id !== tabelaId) return item;
          return Object.assign({}, item, { resumo_simulacao: resposta.resumo_simulacao, resumo_completo_disponivel: true });
        });
      });
    } catch (e) {
      if (loadSeq === resumoLoadSeq.current) {
        setErro(e.message || 'Erro ao carregar histórico completo das rodadas.');
      }
    } finally {
      if (loadSeq === resumoLoadSeq.current) setCarregandoResumoCompleto(false);
    }
  }

  async function handleGerarLaudoTransportadora(transportadoraNome) {
    if (!transportadoraNome) return;
    setCarregandoLaudoTransportadora(true);
    setErro('');
    try {
      var laudo = await carregarLaudoTransportadoraConsolidado(transportadoraNome, tabelas);
      setTipoLaudoConsolidado(LAUDO_AUDIENCE.TRANSPORTADORA);
      setLaudoTransportadora(laudo);
    } catch (e) {
      setErro(e.message || 'Erro ao gerar laudo consolidado da transportadora.');
    } finally {
      setCarregandoLaudoTransportadora(false);
    }
  }

  useEffect(function() {
    if (!selecionada?.id) return;
    if (abaNegoc === 'importacao' || abaNegoc === 'itens') {
      carregarItensNegociacao(selecionada.id, selecionada);
    }
    if (abaNegoc === 'taxas') {
      carregarTaxasNegociacao(selecionada.id);
    }
    if (abaNegoc === 'rodadas' || getResumoTabela(selecionada)._capa) {
      carregarResumoCompletoNegociacaoSelecionada(selecionada.id);
    }
  }, [abaNegoc, selecionada?.id]); // eslint-disable-line

  async function abrirTabela(tabela, opcoes = {}) {
    if (!tabela?.id) return;
    var loadSeq = ++detalheLoadSeq.current;
    var tabelaId = tabela.id;
    setSelecionada(tabela);
    setItensSelecionada([]);
    setQtdItensDb(0);
    setItensCarregamentoParcial(false);
    setTaxasDestino([]);
    if (opcoes.telaNegociacao) {
      setTelaAtiva('negociacao');
      if (opcoes.sincronizarUrl !== false) abrirNegociacaoNaUrl(tabela.id, abaGestao);
      urlNegociacaoRef.current = String(tabela.id);
    }
    setCarregandoDetalhe(true);
    limparImport(); setErro(''); setSucesso('');
    if (!opcoes.manterAba) setAbaNegoc('importacao');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    try {
      var tabelaAtual = await obterTabelaNegociacao(tabelaId).catch(function() { return tabela; });
      if (loadSeq !== detalheLoadSeq.current) return;
      setSelecionada(tabelaAtual);
      setTabelas(function(p) {
        return p.map(function(i) { return i.id === tabelaAtual.id ? Object.assign({}, i, tabelaAtual) : i; });
      });

      if (sessao?.id) {
        try {
          var comNegociador = await garantirNegociadorAoAbrir(tabelaId, sessao);
          if (comNegociador) {
            if (loadSeq !== detalheLoadSeq.current) return;
            tabelaAtual = comNegociador;
            setSelecionada(comNegociador);
            setTabelas(function(p) { return p.map(function(i) { return i.id === comNegociador.id ? comNegociador : i; }); });
          }
        } catch (_err) {
          // Colunas de gestão podem ainda não existir no Supabase — segue sem bloquear abertura.
        }
      }

      setGeneralidades(Object.assign({}, DEFAULT_GENERALIDADES, tabelaAtual.generalidades || {}));
      setInicioVigencia(tabelaAtual.data_inicio_prevista || hojeISO());
      setFimVigencia(fimTresAnosISO());
      if (isLotacaoNegociacao(tabelaAtual)) setTipoImportacao('LOTACAO_TRANSPORTADORA');

      if (opcoes.carregarItens === true) {
        await carregarItensNegociacao(tabelaId, tabelaAtual);
      }
      if (opcoes.carregarResumoCompleto === true) {
        await carregarResumoCompletoNegociacaoSelecionada(tabelaId);
      }
    } catch (e) {
      if (loadSeq === detalheLoadSeq.current) {
        setErro(e.message || 'Erro ao abrir negociação.');
      }
    }
    finally {
      if (loadSeq === detalheLoadSeq.current) setCarregandoDetalhe(false);
    }
  }

  async function salvarNovaTabela() {
    setSalvando(true); setErro(''); setSucesso('');
    try {
      var nova = await criarTabelaNegociacao(Object.assign({}, form, {
        usuario: sessao,
        criado_por: sessao?.id,
        criado_por_nome: sessao?.nome,
        negociador_id: sessao?.id,
        negociador_nome: sessao?.nome,
      }));
      setSucesso('Tabela criada com sucesso.');
      setForm(Object.assign({}, FORM_VAZIO));
      await carregar();
      await abrirTabela(nova, { telaNegociacao: true });
    } catch (e) { setErro(e.message || 'Erro ao salvar.'); }
    finally { setSalvando(false); }
  }

  async function vincularOuCriarSolicitacaoAmdParaForm() {
    if (!normalizarTexto(form.transportadora)) return setErro('Informe a transportadora antes de criar a solicitação AMD.');

    setCriandoSolicitacaoAmd(true); setErro(''); setSucesso('');
    try {
      if (normalizarTexto(form.numero_amd)) {
        var busca = await buscarSolicitacaoCentralPorProtocolo(form.numero_amd);
        if (!busca?.solicitacao?.protocolo) {
          throw new Error('Não encontrei esse número AMD na Central de Solicitações.');
        }
        setForm(function(p) {
          return Object.assign({}, p, {
            numero_amd: busca.solicitacao.protocolo,
            solicitacao_amd_id: busca.solicitacao.id || '',
          });
        });
        setSucesso('Vínculo encontrado na Central: ' + busca.solicitacao.protocolo + '.');
        return;
      }

      var tipoLabel = TIPOS_NEGOCIACAO.find(function(t) { return t.value === form.tipo_negociacao; })?.label || form.tipo_negociacao;
      var resultado = await obterOuCriarSolicitacaoCentralNegociacao({
        usuario: sessao,
        nome: sessao?.nome,
        email: sessao?.email,
        transportadora: form.transportadora,
        origem: form.origem || form.uf_origem,
        canal: form.canal,
        tipoNegociacao: tipoLabel,
        tipoAjuste: form.tipo_negociacao === 'REAJUSTE_TABELA_EXISTENTE' ? 'Reajuste de tabela' : 'Inclusão de tabela',
        descricao: form.descricao,
        observacao: form.observacao,
      });
      if (!resultado?.ok || !resultado?.solicitacao?.protocolo) {
        throw new Error('A Central de Solicitações não retornou um protocolo AMD.');
      }
      setForm(function(p) {
        return Object.assign({}, p, {
          numero_amd: resultado.solicitacao.protocolo,
          solicitacao_amd_id: resultado.solicitacao.id || '',
        });
      });
      var mensagemAmd = resultado.encontrada ? 'Solicitação aberta encontrada na Central: ' : 'Solicitação criada na Central: ';
      setSucesso(mensagemAmd + resultado.solicitacao.protocolo + '.');
    } catch (e) {
      setErro(e.message || 'Erro ao criar solicitação AMD.');
    } finally {
      setCriandoSolicitacaoAmd(false);
    }
  }

  function atualizarTabelaNaLista(atualizada) {
    if (!atualizada?.id) return;
    setTabelas(function(p) { return p.map(function(i) { return i.id === atualizada.id ? Object.assign({}, i, atualizada) : i; }); });
    if (selecionada && selecionada.id === atualizada.id) setSelecionada(function(s) { return Object.assign({}, s, atualizada); });
  }

  async function salvarIdentificacaoTabelaSelecionada() {
    if (!selecionada?.id) return;
    var variante = normalizarTexto(identificacaoTabela.variante);
    var principalId = normalizarTexto(identificacaoTabela.principalId);
    if (principalId && principalId === selecionada.id) return setErro('A tabela não pode ser alternativa dela mesma.');
    if (principalId && !variante) return setErro('Informe o rótulo da tabela alternativa (ex.: "Agrícola") para diferenciá-la da principal.');

    setSalvandoIdentificacao(true); setErro(''); setSucesso('');
    try {
      var atualizada = await atualizarTabelaNegociacao(selecionada.id, {
        variante_tabela: variante,
        tabela_alternativa_de: principalId,
      });
      if (principalId && atualizada && !normalizarTexto(atualizada.tabela_alternativa_de)) {
        throw new Error('A base ainda não tem as colunas de tabela alternativa (migration 20260909120000 pendente).');
      }
      atualizarTabelaNaLista(atualizada);
      setSucesso(principalId
        ? 'Tabela marcada como alternativa "' + variante + '". No Simulador Realizado ela aparece com esse rótulo.'
        : 'Identificação salva' + (variante ? ': "' + variante + '"' : '') + ' (tabela principal).');
    } catch (e) {
      setErro(e.message || 'Erro ao salvar identificação da tabela.');
    } finally {
      setSalvandoIdentificacao(false);
    }
  }

  async function buscarVinculoAmdSelecionada() {
    if (!selecionada?.id) return;
    if (!normalizarTexto(selecionada.numero_amd)) return setErro('Informe o número AMD antes de buscar o vínculo.');

    setCriandoSolicitacaoAmd(true); setErro(''); setSucesso('');
    try {
      var busca = await buscarSolicitacaoCentralPorProtocolo(selecionada.numero_amd);
      if (!busca?.solicitacao?.protocolo) throw new Error('Não encontrei esse número AMD na Central de Solicitações.');
      var atualizada = await atualizarTabelaNegociacao(selecionada.id, {
        numero_amd: busca.solicitacao.protocolo,
        solicitacao_amd_id: busca.solicitacao.id || '',
      });
      atualizarTabelaNaLista(atualizada);
      setSucesso('Vínculo AMD salvo: ' + busca.solicitacao.protocolo + '.');
    } catch (e) {
      setErro(e.message || 'Erro ao buscar vínculo AMD.');
    } finally {
      setCriandoSolicitacaoAmd(false);
    }
  }

  async function salvarVinculoAmdSelecionada() {
    if (!selecionada?.id) return;

    setCriandoSolicitacaoAmd(true); setErro(''); setSucesso('');
    try {
      var negociacoesFluxo = negociacoesMesmoFluxoAmd(selecionada);
      var ehReajuste = isReajusteNegociacao(selecionada);
      var tipoLabel = TIPOS_NEGOCIACAO.find(function(t) { return t.value === getTipoNegociacaoTabela(selecionada); })?.label || getTipoNegociacaoTabela(selecionada);
      var atualizadas = await Promise.all(negociacoesFluxo.map(function(t) {
        return atualizarTabelaNegociacao(t.id, {
          numero_amd: selecionada.numero_amd || '',
          solicitacao_amd_id: selecionada.solicitacao_amd_id || '',
          observacao: t.observacao,
        });
      }));
      atualizadas.forEach(atualizarTabelaNaLista);
      var atualizadaSelecionada = atualizadas.find(function(t) { return String(t.id) === String(selecionada.id); }) || atualizadas[0];
      if (atualizadaSelecionada) setSelecionada(atualizadaSelecionada);
      var subsolicitacoes = await garantirSubsolicitacoesCentralNegociacao(
        selecionada.numero_amd,
        detalhesOrigensFluxoAmd(negociacoesFluxo),
        {
          usuario: sessao,
          nome: sessao?.nome,
          email: sessao?.email,
          transportadora: selecionada.transportadora,
          canal: selecionada.canal,
          tipoNegociacao: tipoLabel,
          tipoAjuste: ehReajuste ? 'Reajuste de tabela' : 'Inclusão de tabela',
          ehReajuste,
          transportadoraBase: selecionada.transportadora_base_nome || '',
        }
      );
      setSucesso('Vínculo AMD salvo em ' + atualizadas.length + ' origem(ns)' + (subsolicitacoes.total ? ' e ' + subsolicitacoes.total + ' subsolicitação(ões).' : '.'));
    } catch (e) {
      setErro(e.message || 'Erro ao salvar vínculo AMD.');
    } finally {
      setCriandoSolicitacaoAmd(false);
    }
  }

  function negociacoesMesmoFluxoAmd(tabelaBase) {
    if (!tabelaBase?.id) return [];
    var nomeBase = normalizarTexto(tabelaBase.transportadora).toUpperCase();
    var tipoBase = getTipoNegociacaoTabela(tabelaBase);
    var amdBase = normalizarTexto(tabelaBase.numero_amd).toUpperCase();
    var fonte = (tabelas || []).length ? tabelas : negociacoesMesmaTransportadora;
    var lista = (fonte || [])
      .filter(function(t) {
        var mesmoAmd = amdBase && normalizarTexto(t.numero_amd).toUpperCase() === amdBase;
        var mesmoFluxo = normalizarTexto(t.transportadora).toUpperCase() === nomeBase
          && getTipoNegociacaoTabela(t) === tipoBase;
        return (mesmoAmd || mesmoFluxo)
          && !['CANCELADA', 'REPROVADA', 'PROMOVIDA PARA OFICIAL'].includes(String(t.status || '').toUpperCase());
      });
    if (!lista.some(function(t) { return String(t.id) === String(tabelaBase.id); })) lista = [tabelaBase].concat(lista);
    return lista;
  }

  function resumoOrigensFluxoAmd(lista = []) {
    var origens = [...new Set((lista || []).map(origemTabelaChipLabel).filter(Boolean))];
    if (!origens.length) return '';
    return origens.length === 1 ? origens[0] : origens.length + ' origens: ' + origens.join(', ');
  }

  function detalhesOrigensFluxoAmd(lista = []) {
    var vistos = new Set();
    return (lista || []).map(function(t) {
      var origem = origemTabelaChipLabel(t);
      if (!origem || vistos.has(origem)) return null;
      vistos.add(origem);
      return { origem, label: origem, negociacaoId: t.id };
    }).filter(Boolean);
  }

  async function criarOuVincularAmdSelecionada() {
    if (!selecionada?.id) return;
    if (!normalizarTexto(selecionada.transportadora)) return setErro('Negociação sem transportadora para criar solicitação AMD.');

    setCriandoSolicitacaoAmd(true); setErro(''); setSucesso('');
    try {
      var ehReajuste = isReajusteNegociacao(selecionada);
      var tipoLabel = TIPOS_NEGOCIACAO.find(function(t) { return t.value === getTipoNegociacaoTabela(selecionada); })?.label || getTipoNegociacaoTabela(selecionada);
      var negociacoesFluxo = negociacoesMesmoFluxoAmd(selecionada);
      var resumoOrigens = resumoOrigensFluxoAmd(negociacoesFluxo);
      var assuntoCentral = [
        ehReajuste ? 'Reajuste de tabela' : 'Inclusão de tabela',
        selecionada.transportadora,
        resumoOrigens || selecionada.origem || selecionada.uf_origem,
      ].filter(Boolean).join(' - ');
      var resultado = await obterOuCriarSolicitacaoCentralNegociacao({
        usuario: sessao,
        nome: sessao?.nome,
        email: sessao?.email,
        transportadora: selecionada.transportadora,
        origem: resumoOrigens || selecionada.origem || selecionada.uf_origem,
        canal: selecionada.canal,
        tipoNegociacao: tipoLabel,
        tipoAjuste: ehReajuste ? 'Reajuste de tabela' : 'Inclusão de tabela',
        assunto: assuntoCentral,
        ehReajuste,
        transportadoraBase: selecionada.transportadora_base_nome || '',
        tabelaBase: selecionada.tabela_base_id || '',
        negociacaoId: selecionada.id,
        descricao: (selecionada.descricao || '') + (resumoOrigens ? '\nOrigens vinculadas: ' + resumoOrigens : ''),
        observacao: selecionada.observacao,
      });
      if (!resultado?.ok || !resultado?.solicitacao?.protocolo) {
        throw new Error('A Central de Solicitações não retornou um protocolo AMD.');
      }
      var atualizadas = await Promise.all(negociacoesFluxo.map(function(t) {
        return atualizarTabelaNegociacao(t.id, {
          numero_amd: resultado.solicitacao.protocolo,
          solicitacao_amd_id: resultado.solicitacao.id || '',
          observacao: t.observacao,
        });
      }));
      atualizadas.forEach(atualizarTabelaNaLista);
      var atualizadaSelecionada = atualizadas.find(function(t) { return String(t.id) === String(selecionada.id); }) || atualizadas[0];
      if (atualizadaSelecionada) setSelecionada(atualizadaSelecionada);
      await atualizarSolicitacaoCentralNegociacao(resultado.solicitacao.protocolo, {
        usuario: sessao?.nome || 'Central Fretes',
        transportadora: selecionada.transportadora,
        origem: resumoOrigens || selecionada.origem || selecionada.uf_origem,
        canal: selecionada.canal,
        status: selecionada.status,
        statusGestao: selecionada.status_gestao,
        tipoNegociacao: tipoLabel,
        tipoAjuste: ehReajuste ? 'Reajuste de tabela' : 'Inclusão de tabela',
        ehReajuste,
        transportadoraBase: selecionada.transportadora_base_nome || '',
        negociacaoId: selecionada.id,
        assunto: assuntoCentral,
        descricao: (selecionada.descricao || '') + (resumoOrigens ? '\nOrigens vinculadas: ' + resumoOrigens : ''),
        observacao: selecionada.observacao,
      });
      var subsolicitacoes = await garantirSubsolicitacoesCentralNegociacao(
        resultado.solicitacao.protocolo,
        detalhesOrigensFluxoAmd(negociacoesFluxo),
        {
          usuario: sessao,
          nome: sessao?.nome,
          email: sessao?.email,
          transportadora: selecionada.transportadora,
          canal: selecionada.canal,
          tipoNegociacao: tipoLabel,
          tipoAjuste: ehReajuste ? 'Reajuste de tabela' : 'Inclusão de tabela',
          ehReajuste,
          transportadoraBase: selecionada.transportadora_base_nome || '',
        }
      );
      setSucesso((resultado.encontrada ? 'Solicitação aberta vinculada: ' : 'Solicitação criada e vinculada: ') + resultado.solicitacao.protocolo + ' em ' + atualizadas.length + ' origem(ns)' + (subsolicitacoes.total ? ' e ' + subsolicitacoes.total + ' subsolicitação(ões).' : '.'));
    } catch (e) {
      setErro(e.message || 'Erro ao criar/vincular solicitação AMD.');
    } finally {
      setCriandoSolicitacaoAmd(false);
    }
  }

  async function alternarSimulacao(tabela) {
    setErro(''); setSucesso('');
    try {
      var at = await alternarTabelaNegociacaoNaSimulacao(tabela.id, !tabela.incluir_simulacao);
      atualizarTabelaNaLista(at);
      if (at.incluir_simulacao) {
        setSucesso('Disponível no Simulador Realizado. Após salvar a análise, ela sai automaticamente da lista do simulador.');
      } else {
        setSucesso('Removida do Simulador. A análise já salva foi preservada na rodada atual.');
      }
    } catch (e) { setErro(e.message || 'Erro.'); }
  }

  async function prepararSimulacao(tabela) {
    if (!tabela) return;
    if (isLotacaoNegociacao(tabela)) {
      setErro('');
      setSucesso('Abra a negociacao e use "Simular Lotacao" na aba de importacao para salvar aderencia e impacto.');
      await abrirTabela(tabela);
      setAbaNegoc('importacao');
      return;
    }
    setErro(''); setSucesso('');
    try {
      var estado = getEstadoSimulacaoNegociacao(tabela);
      var at = tabela.incluir_simulacao
        ? tabela
        : await alternarTabelaNegociacaoNaSimulacao(tabela.id, true);
      atualizarTabelaNaLista(at);
      if (estado.temSimulacao) {
        setSucesso((estado.rodada || getRodadaAtualTabela(at)) + 'ª rodada liberada para simular novamente no Simulador Realizado.');
      } else if (isReajusteNegociacao(at)) {
        setSucesso('Reajuste disponível no Simulador Realizado. A base será filtrada pela transportadora base.');
      } else {
        setSucesso('Disponível no Simulador Realizado. Após salvar, sairá da lista até clicar em "Simular novamente" ou abrir "+ Nova rodada".');
      }
    } catch (e) { setErro(e.message || 'Erro ao preparar simulacao.'); }
  }

  async function gerenciarSimulacaoLista(tabela) {
    if (!tabela) return;
    if (tabela.incluir_simulacao) return alternarSimulacao(tabela);
    return prepararSimulacao(tabela);
  }

  async function handleSimularLotacaoNegociacao() {
    if (!selecionada) return;
    setSimulandoLotacao(true); setErro(''); setSucesso('');
    try {
      var resposta = await simularLotacaoNegociacao(selecionada.id, {
        origem: selecionada.origem || '',
        tipoVeiculo: selecionada.tipo_veiculo || '',
        inicio: selecionada.periodo_realizado_inicio || '',
        fim: selecionada.periodo_realizado_fim || '',
      });
      var at = resposta.tabela;
      setSelecionada(at);
      setTabelas(function(p) { return p.map(function(i) { return i.id === at.id ? at : i; }); });
      setSucesso('Simulacao de lotacao salva: ' + formatNumber(resposta.resultado.qtd_registros_com_tabela, 0) + ' viagem(ns) com tabela e impacto de ' + formatMoney(resposta.resultado.impacto_mensal) + '/mes.');
    } catch (e) { setErro(e.message || 'Erro ao simular lotacao.'); }
    finally { setSimulandoLotacao(false); }
  }

  async function atualizarStatus(tabela, status) {
    setErro(''); setSucesso('');
    try {
      var at = await atualizarTabelaNegociacao(tabela.id, { status: status });
      setTabelas(function(p) { return p.map(function(i) { return i.id === tabela.id ? at : i; }); });
      if (selecionada && selecionada.id === tabela.id) setSelecionada(at);
      setSucesso('Status atualizado.');
    } catch (e) { setErro(e.message || 'Erro.'); }
  }


  async function handleExcluirRodadaCompleta(rodadaLinha) {
    if (!selecionada || !rodadaLinha) return;

    var numeroRodada = Number(rodadaLinha.rodada || 0);
    if (!numeroRodada) {
      setErro('Não foi possível identificar a rodada para exclusão.');
      return;
    }

    var historico = getHistoricoRodadasTabela(selecionada);
    var registrosDaRodada = historico.filter(function(item) {
      return Number(item.rodada || 0) === numeroRodada;
    });

    if (!registrosDaRodada.length) {
      setErro('Nenhum registro encontrado para esta rodada.');
      return;
    }

    if (!window.confirm('Apagar a análise da ' + numeroRodada + 'ª rodada? A simulação e marcadores vazios serão removidos, mas a importação real da tabela será preservada.')) {
      return;
    }

    setSalvando(true);
    setErro('');
    setSucesso('Apagando ' + numeroRodada + 'ª rodada...');

    try {
      var atualizada = await excluirRodadaNegociacao(selecionada.id, numeroRodada);

      setSelecionada(atualizada);
      setTabelas(function(lista) {
        return lista.map(function(item) {
          return item.id === atualizada.id ? atualizada : item;
        });
      });

      setSucesso('Análise da ' + numeroRodada + 'ª rodada apagada. Importações reais foram preservadas.');
    } catch (e) {
      setErro(e.message || 'Erro ao apagar rodada.');
    } finally {
      setSalvando(false);
    }
  }

  async function excluirTabela(tabela) {
    if (!usuarioEhGestor(sessao)) { setErro('Apenas o gestor pode excluir uma negociação inteira.'); return; }
    if (!window.confirm('Excluir a negociação de ' + tabela.transportadora + ' inteira? Isso remove a negociação e todos os itens/taxas dela do banco. Não pode ser desfeito.')) return;
    setErro(''); setSucesso('');
    try {
      await excluirTabelaNegociacao(tabela.id);
      if (selecionada && selecionada.id === tabela.id) {
        setSelecionada(null);
        setItensSelecionada([]);
        setQtdItensDb(0);
        setItensCarregamentoParcial(false);
      }
      await carregar();
      setSucesso('Tabela excluída.');
    } catch (e) { setErro(e.message || 'Erro.'); }
  }

  async function apagarItensImportados() {
    if (!selecionada) return setErro('Abra uma negociação antes de apagar.');

    var qtdApagar = Math.max(qtdItensDb, itensSelecionada.length, extrairQtdItensResumoTabela(selecionada));
    if (!qtdApagar) {
      try {
        qtdApagar = await contarItensTabelaNegociacao(selecionada.id);
      } catch (e) {
        return setErro(e.message || 'Erro ao verificar itens no banco de dados.');
      }
    }
    if (!qtdApagar) return setErro('Esta negociação não tem itens importados no banco de dados.');

    var origem = origemTabelaLabel(selecionada);
    var mensagem = 'Apagar toda a tabela importada desta negociação'
      + (origem && origem !== '-' ? ' (' + origem + ')' : '')
      + '?\n\nSerão removidos ' + qtdApagar.toLocaleString('pt-BR') + ' item(ns) (rotas + cotações) diretamente no banco.'
      + ' Depois disso você poderá subir a nova proposta do zero.';
    if (!window.confirm(mensagem)) return;

    setSalvando(true); setErro(''); setSucesso('');
    try {
      await reportarStatusImportacao('Apagando tabela importada (' + qtdApagar.toLocaleString('pt-BR') + ' itens)...');
      await limparItensTabelaNegociacao(selecionada, {
        observacao: 'Tabela importada apagada manualmente antes de nova subida',
        onProgress: reportarStatusImportacao,
      });
      var detalhe = await obterTabelaNegociacao(selecionada.id).catch(function() { return selecionada; });
      if (!negociacaoTemOrigemIdentificavel(detalhe)) {
        var transportadoraRemovida = detalhe.transportadora;
        var negociacaoRemovidaId = detalhe.id;
        await excluirTabelaNegociacao(negociacaoRemovidaId);
        setItensSelecionada([]);
        setQtdItensDb(0);
        limparImport();
        var listaAtualizada = await listarTabelasNegociacao(filtros);
        setTabelas(listaAtualizada);
        var proxima = listaAtualizada.find(function(t) {
          return t.id !== negociacaoRemovidaId
            && normalizarTexto(t.transportadora).toUpperCase() === normalizarTexto(transportadoraRemovida).toUpperCase()
            && negociacaoTemOrigemIdentificavel(t);
        });
        if (proxima) {
          await abrirTabela(proxima, { telaNegociacao: telaAtiva === 'negociacao', sincronizarUrl: true });
          setSucesso('Origem removida. Aberta a negociação de ' + origemTabelaChipLabel(proxima) + '.');
        } else {
          setSelecionada(null);
          if (telaAtiva === 'negociacao') voltarListaGestao();
          setSucesso('Origem removida da negociação desta transportadora.');
        }
        return;
      }
      var at = await atualizarTabelaNegociacao(selecionada.id, {
        status: 'EM NEGOCIAÇÃO',
        origem_importacao: '',
      });
      setSelecionada(at);
      setTabelas(function(p) { return p.map(function(i) { return i.id === at.id ? at : i; }); });
      limparImport();
      await abrirTabela(at, { telaNegociacao: telaAtiva === 'negociacao', sincronizarUrl: false });
      await reportarStatusImportacao('Tabela importada apagada. Você já pode subir a nova proposta.');
      setSucesso('Tabela importada apagada (' + qtdApagar.toLocaleString('pt-BR') + ' itens removidos). Agora você pode subir a nova proposta na aba Importação.');
    } catch (e) { setErro(e.message || 'Erro ao apagar itens importados.'); }
    finally { setSalvando(false); }
  }

  async function salvarItens(itens, origemImportacao, extraUpdate, opcoesSalvar) {
    if (!selecionada) return setErro('Abra uma negociação antes de salvar.');
    if (!Array.isArray(itens) || !itens.length) return setErro('Nenhum item para salvar.');

    var qtdAtual = Math.max(qtdItensDb, itensSelecionada.length, extrairQtdItensResumoTabela(selecionada));
    if (!qtdAtual) {
      try {
        qtdAtual = await contarItensTabelaNegociacao(selecionada.id);
      } catch (_e) {
        qtdAtual = 0;
      }
    }
    var origemLabel = origemTabelaLabel(selecionada);
    if (qtdAtual > 0) {
      var mensagemConfirm = 'Já existe uma tabela cadastrada nesta negociação'
        + (origemLabel && origemLabel !== '-' ? ' (' + origemLabel + ')' : '')
        + ' com ' + qtdAtual.toLocaleString('pt-BR') + ' item(ns).\n\n'
        + 'Deseja apagar a tabela anterior antes de subir a nova?\n\n'
        + 'Nova proposta: ' + itens.length.toLocaleString('pt-BR') + ' item(ns).';
      if (!window.confirm(mensagemConfirm)) return;
    }

    setSalvando(true); setErro(''); setSucesso('');
    var onProgress = (opcoesSalvar && opcoesSalvar.onProgress) || reportarStatusImportacao;

    try {
      if (!(qtdAtual > 0) && opcoesSalvar && opcoesSalvar.statusInicial) {
        await onProgress(opcoesSalvar.statusInicial);
      } else if (!(qtdAtual > 0)) {
        await onProgress('Subindo nova tabela (' + itens.length.toLocaleString('pt-BR') + ' itens)...');
      }

      var totalItens = itens.length;
      await substituirItensTabelaNegociacao(selecionada, itens, {
        onProgress: onProgress,
        substituirTudo: !(opcoesSalvar && opcoesSalvar.substituirPorTipo),
        origemImportacao: origemImportacao,
      });
      await onProgress('Finalizando cadastro da nova tabela...');
      var updates = Object.assign({
        data_inicio_prevista: inicioVigencia,
        status: selecionada.status === 'EM NEGOCIAÇÃO' ? 'EM TESTE' : selecionada.status,
        origem_importacao: origemImportacao,
      }, extraUpdate || {});
      var at = await atualizarTabelaNegociacao(selecionada.id, updates);
      setSelecionada(at);
      setTabelas(function(p) { return p.map(function(i) { return i.id === at.id ? at : i; }); });
      setItensSelecionada(totalItens > 500 ? [] : itens);
      setQtdItensDb(totalItens);
      setItensCarregamentoParcial(totalItens > 500);
      await onProgress('Concluído: ' + totalItens.toLocaleString('pt-BR') + ' item(ns) salvos.');
      setSucesso(totalItens.toLocaleString('pt-BR') + ' item(ns) salvos com sucesso.');
      if (!(opcoesSalvar && opcoesSalvar.manterStatusAoFinal)) {
        window.setTimeout(function() { setStatusVerum(''); }, 4000);
      }
    } catch (e) {
      setErro(e.message || 'Erro ao salvar itens.');
      await onProgress('Erro: ' + (e.message || 'falha ao salvar itens.'));
    } finally {
      setSalvando(false);
    }
  }

  async function processarVerum() {
    if (!selecionada) return setErro('Abra uma tabela antes de importar.');
    setErro(''); setSucesso(''); setResultadoTemplate(null); setFormatado(null);
    setLendoVerum(true);
    try {
      await reportarStatusVerum('Preparando leitura dos arquivos Verum...');
      var r = await importarTemplatePadraoSeparado({
        arquivoRotas: arquivoRotas,
        arquivoFretes: arquivoFretes,
        onProgress: reportarStatusVerum,
      });
      setResultadoTemplate(r);
      setStatusVerum('Leitura concluida. Revise os totais e clique em Formatar.');
      setSucesso('Lido: ' + r.rotas.length + ' rota(s), ' + r.quebrasFaixa.length + ' quebra(s), ' + r.fretes.length + ' frete(s). Clique em "Formatar".');
    } catch (e) { setErro(e.message || 'Erro ao importar template.'); }
    finally { setLendoVerum(false); }
  }

  async function formatarVerum() {
    if (!resultadoTemplate) return setErro('Leia o template primeiro.');
    setLendoVerum(true);
    setErro(''); setSucesso('');
    await reportarStatusVerum('Formatando no padrao do sistema...');
    var f = montarLinhasFormatadas({
      resultado: resultadoTemplate, transportadora: selecionada.transportadora,
      canal: selecionada.canal, inicioVigencia: inicioVigencia, fimVigencia: fimVigencia,
      origemFallback: selecionada.origem || '', ufOrigemFallback: selecionada.uf_origem || '',
    });
    setFormatado(f); setMostrarPreview(true);
    setStatusVerum('Formatado: ' + f.rotas.length + ' rota(s) e ' + f.cotacoes.length + ' cotacao(oes) prontas.');
    setSucesso('Formatado: ' + f.rotas.length + ' rota(s) e ' + f.cotacoes.length + ' cotação(ões) prontas para salvar.');
    setLendoVerum(false);
  }

  async function processarCantu() {
    if (!selecionada) return setErro('Abra uma tabela antes de importar.');
    if (!arquivoCantu) return setErro('Selecione o arquivo Cantu.');
    setErro(''); setSucesso(''); setResultadoCantu(null);
    setSalvando(true);
    try {
      await reportarStatusImportacao('Lendo arquivo Cantu...');
      var r = await importarTemplateCantu(arquivoCantu, subtipoCantu, selecionada.origem || '');
      setResultadoCantu(r);
      await reportarStatusImportacao('Leitura Cantu concluida. Revise e clique em Salvar na negociacao.');
      setSucesso('Cantu lido: ' + r.meta.totalItens + ' item(ns). Canal: ' + r.meta.canal + '. Revise e salve.');
    } catch (e) {
      setErro(e.message || 'Erro ao importar Cantu.');
      await reportarStatusImportacao('');
    } finally { setSalvando(false); }
  }

  async function processarLotacao() {
    if (!selecionada) return setErro('Abra uma tabela antes de importar.');
    if (!arquivoLotacao) return setErro('Selecione o arquivo de Lotação.');
    setErro(''); setSucesso(''); setResultadoLotacao(null);
    setSalvando(true);
    try {
      await reportarStatusImportacao('Lendo arquivo de Lotacao...');
      var r = await importarModeloLotacao(arquivoLotacao, selecionada.origem || '');
      setResultadoLotacao(r);
      await reportarStatusImportacao('Leitura de Lotacao concluida. Revise e clique em Salvar na negociacao.');
      setSucesso('Lotação lida: ' + r.meta.totalItens + ' rota(s). Revise e salve.');
    } catch (e) {
      setErro(e.message || 'Erro ao importar Lotação.');
      await reportarStatusImportacao('');
    } finally { setSalvando(false); }
  }

  async function handleSalvarGeneralidades() {
    if (!selecionada) return;
    setSalvandoGen(true); setErro(''); setSucesso('');
    try {
      var at = await salvarGeneralidades(selecionada.id, generalidades);
      setSelecionada(at);
      setTabelas(function(p) { return p.map(function(i) { return i.id === at.id ? at : i; }); });
      setSucesso('Generalidades salvas.');
    } catch (e) { setErro(e.message || 'Erro ao salvar generalidades.'); }
    finally { setSalvandoGen(false); }
  }

  function handleGenField(campo, valor) {
    setGeneralidades(function(p) { return Object.assign({}, p, { [campo]: valor }); });
  }

  async function handleSalvarTaxa() {
    if (!selecionada) return;
    if (!novaTaxa.ibge_destino && !novaTaxa.cidade_destino) return setErro('Informe IBGE ou cidade destino.');
    setSalvandoTaxa(true); setErro(''); setSucesso('');
    try {
      var taxa = editandoTaxa ? Object.assign({}, novaTaxa, { id: editandoTaxa.id }) : novaTaxa;
      var salva = await salvarTaxaDestino(selecionada.id, taxa);
      if (editandoTaxa) {
        setTaxasDestino(function(p) { return p.map(function(t) { return t.id === salva.id ? salva : t; }); });
        setSucesso('Taxa atualizada.');
      } else {
        setTaxasDestino(function(p) { return p.concat([salva]); });
        setSucesso('Taxa adicionada.');
      }
      setNovaTaxa(Object.assign({}, TAXA_VAZIA));
      setEditandoTaxa(null);
    } catch (e) { setErro(e.message || 'Erro ao salvar taxa.'); }
    finally { setSalvandoTaxa(false); }
  }

  function handleEditarTaxa(taxa) {
    setEditandoTaxa(taxa);
    setNovaTaxa({
      ibge_destino: taxa.ibge_destino || '', uf_destino: taxa.uf_destino || '',
      cidade_destino: taxa.cidade_destino || '', tda: taxa.tda || '',
      trt: taxa.trt || '', suframa: taxa.suframa || '',
      outras_taxas: taxa.outras_taxas || '', gris: taxa.gris || '',
      gris_minimo: taxa.gris_minimo || '', advalorem: taxa.advalorem || '',
      advalorem_minimo: taxa.advalorem_minimo || '', observacao: taxa.observacao || '',
      taxas_extras: Array.isArray(taxa.taxas_extras) ? taxa.taxas_extras.map(function(te) { return { nome: te.nome || '', valor: te.valor || '', pct: te.pct || '', pctFrete: te.pctFrete || te.pct_frete || '', min: te.min || '', valorPorPeso: te.valorPorPeso || te.valor_por_peso || '', pesoBase: te.pesoBase || te.peso_base || '', valorKg: te.valorKg || te.valor_kg || '', franquiaKg: te.franquiaKg || te.franquia_kg || '' }; }) : [],
    });
    setAbaNegoc('taxas');
  }

  async function handleExcluirTaxa(taxa) {
    if (!window.confirm('Excluir taxa do IBGE ' + (taxa.ibge_destino || taxa.cidade_destino) + '?')) return;
    setErro(''); setSucesso('');
    try {
      await excluirTaxaDestino(taxa.id);
      setTaxasDestino(function(p) { return p.filter(function(t) { return t.id !== taxa.id; }); });
      setSucesso('Taxa excluída.');
    } catch (e) { setErro(e.message || 'Erro ao excluir taxa.'); }
  }

  function handleImportarTaxasDoAtendimento() {
    var comTaxas = itensSelecionada.filter(function(i) {
      return i.ibge_destino && (Number(i.tda) > 0 || Number(i.tde) > 0);
    });
    if (!comTaxas.length) return setErro('Nenhum item com TDA ou TRT encontrado nos itens salvos.');
    var novas = comTaxas.map(function(i) {
      return {
        ibge_destino: i.ibge_destino, uf_destino: i.uf_destino, cidade_destino: i.cidade_destino,
        tda: i.tda || 0, tdr: 0, trt: i.tde || 0, suframa: 0,
        outras_taxas: i.outras_taxas || 0, gris: 0, gris_minimo: 0, advalorem: 0, advalorem_minimo: 0, observacao: '',
      };
    });
    setSalvandoTaxa(true); setErro(''); setSucesso('');
    substituirTaxasDestino(selecionada.id, novas)
      .then(function(salvas) { setTaxasDestino(salvas); setSucesso(salvas.length + ' taxas importadas dos itens.'); })
      .catch(function(e) { setErro(e.message || 'Erro ao importar taxas.'); })
      .finally(function() { setSalvandoTaxa(false); });
  }

  async function handleImportarModeloTaxasDestino(event) {
    var file = event && event.target && event.target.files ? event.target.files[0] : null;
    if (event && event.target) event.target.value = '';
    if (!file) return;
    if (!selecionada) return setErro('Abra uma negociação antes de importar taxas.');

    setSalvandoTaxa(true); setErro(''); setSucesso('');
    try {
      var novas = await importarModeloTaxasDestinoNegociacao(file);
      if (!novas.length) throw new Error('Nenhuma taxa válida encontrada no arquivo. Verifique o modelo.');

      var mensagem = 'Isso substituirá as taxas por destino atuais desta negociação. Deseja continuar?';
      if (!window.confirm(mensagem)) return;

      var salvas = await substituirTaxasDestino(selecionada.id, novas);
      setTaxasDestino(salvas);
      setSucesso(salvas.length + ' taxa(s) importada(s) pelo modelo.');
    } catch (e) {
      setErro(e.message || 'Erro ao importar modelo de taxas.');
    } finally {
      setSalvandoTaxa(false);
    }
  }

  function fecharModalNovaOrigem() {
    setModalNovaOrigem(null);
  }

  function abrirModalNovaOrigem(tabela) {
    if (!tabela?.id) return;
    modalNovaOrigemAbertoEm.current = Date.now();
    setErro('');
    setSucesso('');
    setModalNovaOrigem(tabela);
    setNovaOrigem(Object.assign({}, NOVA_ORIGEM_VAZIA, {
      uf_origem: tabela.uf_origem || '',
      uf_destino: tabela.uf_destino || '',
      descricao: tabela.descricao ? 'Nova origem - ' + tabela.descricao : '',
      observacao: 'Origem criada a partir da negociação ' + (tabela.transportadora || ''),
      copiar_generalidades: true,
      incluir_simulacao: true,
    }));
  }

  async function confirmarNovaOrigem() {
    if (!modalNovaOrigem) return;
    var origem = normalizarTexto(novaOrigem.origem);
    var ufOrigem = normalizarTexto(novaOrigem.uf_origem).toUpperCase();
    if (!origem && !ufOrigem) return setErro('Informe a cidade ou UF da nova origem.');

    var duplicada = tabelas.find(function(t) {
      if (String(t.id) === String(modalNovaOrigem.id)) return false;
      return normalizarTexto(t.transportadora).toUpperCase() === normalizarTexto(modalNovaOrigem.transportadora).toUpperCase()
        && normalizarTexto(t.origem).toUpperCase() === origem.toUpperCase()
        && normalizarTexto(t.uf_origem).toUpperCase() === ufOrigem;
    });
    if (duplicada) return setErro('Já existe uma negociação para ' + modalNovaOrigem.transportadora + ' · ' + origemTabelaLabel(duplicada) + '.');

    setSalvando(true); setErro(''); setSucesso('');
    try {
      var payload = {
        transportadora: modalNovaOrigem.transportadora,
        canal: modalNovaOrigem.canal || 'ATACADO',
        tipo_tabela: modalNovaOrigem.tipo_tabela || 'FRACIONADO',
        tipo_negociacao: modalNovaOrigem.tipo_negociacao || getTipoNegociacaoTabela(modalNovaOrigem),
        transportadora_base_nome: modalNovaOrigem.transportadora_base_nome || modalNovaOrigem.transportadora,
        tabela_base_id: modalNovaOrigem.tabela_base_id || '',
        comparar_com_proprio_realizado: Boolean(modalNovaOrigem.comparar_com_proprio_realizado),
        status: 'EM NEGOCIAÇÃO',
        descricao: novaOrigem.descricao || modalNovaOrigem.descricao || '',
        regiao: modalNovaOrigem.regiao || '',
        origem: origem,
        uf_origem: ufOrigem,
        uf_destino: novaOrigem.uf_destino || modalNovaOrigem.uf_destino || '',
        data_recebimento: hojeISO(),
        data_inicio_prevista: modalNovaOrigem.data_inicio_prevista || '',
        incluir_simulacao: Boolean(novaOrigem.incluir_simulacao),
        observacao: novaOrigem.observacao || '',
        origem_importacao: modalNovaOrigem.origem_importacao || '',
        generalidades: novaOrigem.copiar_generalidades
          ? Object.assign({}, DEFAULT_GENERALIDADES, modalNovaOrigem.generalidades || generalidades || {})
          : Object.assign({}, DEFAULT_GENERALIDADES),
      };
      var criada = await criarTabelaNegociacao(Object.assign({}, payload, {
        usuario: sessao,
        criado_por: sessao?.id,
        criado_por_nome: sessao?.nome,
        negociador_id: sessao?.id,
        negociador_nome: sessao?.nome,
      }));
      fecharModalNovaOrigem();
      abrirNegociacaoNaUrl(criada.id, abaGestao);
      urlNegociacaoRef.current = String(criada.id);
      setTabelas(function(p) { return [criada].concat((p || []).filter(function(i) { return i.id !== criada.id; })); });
      await abrirTabela(criada, { telaNegociacao: true, sincronizarUrl: false });
      setSucesso('Nova origem criada para ' + criada.transportadora + '. Importe a tabela desta origem na aba Importação.');
    } catch (e) { setErro(e.message || 'Erro ao criar nova origem.'); }
    finally { setSalvando(false); }
  }

  async function abrirModalNovaOrigemTransportadora(nomeTransportadora) {
    var nomeBase = normalizarTexto(nomeTransportadora).toUpperCase();
    if (!nomeBase) return;
    var lista = tabelas
      .filter(function(t) { return normalizarTexto(t.transportadora).toUpperCase() === nomeBase; })
      .sort(function(a, b) {
        var origemA = (normalizarTexto(a.origem) + '/' + normalizarTexto(a.uf_origem)).toUpperCase();
        var origemB = (normalizarTexto(b.origem) + '/' + normalizarTexto(b.uf_origem)).toUpperCase();
        return origemA.localeCompare(origemB, 'pt-BR');
      });
    if (!lista.length) return setErro('Nenhuma negociação encontrada para ' + nomeTransportadora + '.');
    var base = lista[0];
    await abrirTabela(base, { telaNegociacao: true });
    abrirModalNovaOrigem(base);
  }

  async function handleAbrirNovaRodadaTabela(tabelaBase) {
    var tabela = tabelaBase || selecionada;
    if (!tabela) return;
    var rodadaAtual = getRodadaAtualTabela(tabela);
    var proximaRodada = rodadaAtual + 1;
    var origem = origemTabelaLabel(tabela);
    var ok = window.confirm('Abrir a ' + proximaRodada + 'ª rodada para ' + tabela.transportadora + (origem && origem !== '-' ? ' · ' + origem : '') + '?\n\nA análise da rodada atual será mantida no histórico e a nova rodada ficará liberada para importação.');
    if (!ok) return;

    setAbrindoRodada(true); setErro(''); setSucesso('');
    try {
      var at = await abrirNovaRodadaTabelaNegociacao(tabela.id, {
        observacao: 'Nova rodada aberta manualmente na tela de negociação',
      });
      setTabelas(function(p) { return p.map(function(i) { return i.id === at.id ? at : i; }); });
      await abrirTabela(at, { telaNegociacao: telaAtiva === 'negociacao', sincronizarUrl: telaAtiva === 'negociacao' });
      setAbaNegoc('importacao');
      setSucesso(proximaRodada + 'ª rodada aberta para ' + at.transportadora + '. Já está disponível no Simulador — importe a nova proposta se necessário.');
    } catch (e) { setErro(e.message || 'Erro ao abrir nova rodada.'); }
    finally { setAbrindoRodada(false); }
  }

  async function handleAbrirNovaRodada() {
    return handleAbrirNovaRodadaTabela(selecionada);
  }

  // Tabela ja publicada nao usa "+ Nova rodada": reabrir a propria negociacao
  // a tiraria do ar (status volta pra EM NEGOCIACAO e ela some do painel de
  // savings) e, ao aprovar, sobrescreveria a origem sem deixar o periodo
  // anterior fechado. A revisao nasce como negociacao nova, ligada a publicada.
  async function handleAbrirRevisaoPublicada(tabelaBase) {
    var tabela = tabelaBase || selecionada;
    if (!tabela) return;

    var origem = origemTabelaLabel(tabela);
    // Sem origem definida na negociacao, a copia da base oficial nao tem como
    // recortar e traz TODAS as origens da transportadora — avisa antes.
    var semOrigem = !String(tabela.origem || '').trim();
    var ok = window.confirm(
      'Abrir uma REVISÃO da tabela publicada de ' + tabela.transportadora + (origem && origem !== '-' ? ' · ' + origem : '') + '?'
      + '\n\nA tabela vigente NÃO é alterada: ela continua publicada e o saving dela continua contando.'
      + '\nA revisão entra como uma negociação nova, já com a tabela oficial vigente copiada para a rodada 1.'
      + (semOrigem ? '\n\nATENÇÃO: esta negociação não tem origem definida, então a revisão vai copiar TODAS as origens da transportadora.' : '')
    );
    if (!ok) return;

    setAbrindoRevisao(true); setErro(''); setSucesso('');
    try {
      var res = await abrirRevisaoNegociacaoPublicada(tabela.id, {
        usuario: sessao,
      });

      if (res.ja_existe) {
        var jaAberta = tabelas.filter(function(i) { return i.id === res.revisao_id; })[0];
        setErro('Esta tabela já tem uma revisão em andamento' + (jaAberta ? ' (' + (jaAberta.descricao || jaAberta.transportadora) + ')' : '') + '. Continue nela em vez de abrir outra.');
        if (jaAberta) await abrirTabela(jaAberta, { telaNegociacao: true });
        return;
      }

      setTabelas(function(p) {
        var semOriginal = p.map(function(i) { return i.id === res.original.id ? res.original : i; });
        return [res.revisao].concat(semOriginal);
      });
      await abrirTabela(res.revisao, { telaNegociacao: telaAtiva === 'negociacao', sincronizarUrl: telaAtiva === 'negociacao' });
      setAbaNegoc('importacao');
      setSucesso(
        'Revisão ' + res.numero_revisao + ' aberta para ' + res.revisao.transportadora + '. A tabela publicada continua vigente.'
        + (res.aviso_importacao ? ' Atenção: ' + res.aviso_importacao : ' A tabela oficial vigente foi copiada para a rodada 1.')
      );
    } catch (e) { setErro(e.message || 'Erro ao abrir a revisão da tabela publicada.'); }
    finally { setAbrindoRevisao(false); }
  }

  async function abrirModalAprovacao(tabela) {
    setModalAprovacao(tabela);
    const cnpjSalvo = normalizarCnpj(tabela?.cnpj_transportadora);
    setAprovacao({
      data_inicio_vigencia: hojeISO(),
      substituir_tabela_anterior: isReajusteNegociacao(tabela),
      promover_para_oficial: false,
      usuario_aprovacao: sessao?.nome || '',
      observacao_aprovacao: '',
      justificativa_aprovacao: '',
      tabela_base_id: tabela?.tabela_base_id || '',
      transportadora_base_nome: tabela?.transportadora_base_nome || tabela?.transportadora || '',
      cnpj_transportadora: formatarCnpj(cnpjSalvo),
      transportadora_oficial_nome: '',
      modo: podePublicarOficial(tabela) && usuarioEhGestor(sessao) ? 'publicar' : 'enviar',
    });
    if (!cnpjSalvo) {
      try {
        const cadastro = await buscarCnpjTransportadoraCadastro(tabela?.transportadora);
        if (cadastro?.cnpj) {
          setAprovacao(function(p) { return Object.assign({}, p, { cnpj_transportadora: formatarCnpj(cadastro.cnpj) }); });
        }
      } catch {
        // O preenchimento automático é auxiliar; o campo permanece editável.
      }
    }
  }

  // Abre a tela de publicação e resolve com o destino escolhido
  // ({ transportadora_oficial_nome, data_inicio_vigencia, modo_tabela,
  // nome_aba, mapa_origens }) ou null se cancelar.
  function escolherDestinoPublicacao(tabela, titulo) {
    return new Promise(function(resolve) {
      setModalDestinoOficial({ tabela: tabela, titulo: titulo, resolver: resolve });
    });
  }

  function fecharDestinoOficial(resultado) {
    setModalDestinoOficial(function(atual) {
      if (atual && typeof atual.resolver === 'function') atual.resolver(resultado);
      return null;
    });
  }

  async function confirmarAprovacao() {
    if (!modalAprovacao) return;
    if (!aprovacao.justificativa_aprovacao.trim()) return setErro('Informe uma justificativa.');
    if (!cnpjPreenchidoValido(aprovacao.cnpj_transportadora)) return setErro('Informe o CNPJ completo da transportadora.');
    if (aprovacao.modo === 'publicar' && !aprovacao.data_inicio_vigencia) {
      return setErro('Informe a data de início da vigência: o reajuste entra a partir dela e a tabela anterior vale até o dia anterior.');
    }
    const dadosAprovacao = Object.assign({}, aprovacao, {
      cnpj_transportadora: normalizarCnpj(aprovacao.cnpj_transportadora),
      cnpj_raiz_transportadora: obterRaizCnpj(aprovacao.cnpj_transportadora),
    });
    setSalvando(true); setErro(''); setSucesso('');
    try {
      var at;
      if (aprovacao.modo === 'publicar' && podePublicarOficial(modalAprovacao)) {
        var destinoModal = await escolherDestinoPublicacao(modalAprovacao, 'Publicar ' + modalAprovacao.transportadora + ' na base oficial');
        if (!destinoModal) { setSalvando(false); return; }
        at = await publicarNegociacaoNaBaseOficial(modalAprovacao.id, Object.assign({}, dadosAprovacao, destinoModal, {
          usuario: sessao,
          observacao: aprovacao.observacao_aprovacao || aprovacao.justificativa_aprovacao,
        }));
        setSucesso('Negociação publicada na base oficial. ' + resumoPublicacaoOficial(at));
      } else if (aprovacao.modo === 'aprovar_gestor' && usuarioEhGestor(sessao)) {
        at = await aprovarGestorNegociacao(modalAprovacao.id, Object.assign({}, dadosAprovacao, {
          usuario: sessao,
          aprovador_id: sessao?.id,
          aprovador_nome: sessao?.nome,
        }));
        setSucesso('Negociação aprovada pelo gestor. Use a aba Aprovações para publicar na base oficial.');
      } else {
        at = await enviarParaAprovacaoGestor(modalAprovacao.id, {
          usuario: sessao,
          observacao: aprovacao.justificativa_aprovacao,
          cnpj_transportadora: dadosAprovacao.cnpj_transportadora,
        });
        setSucesso('Negociação enviada para aprovação do gestor.');
      }
      setTabelas(function(p) { return p.map(function(i) { return i.id === at.id ? at : i; }); });
      if (selecionada && selecionada.id === at.id) setSelecionada(at);
      setModalAprovacao(null);
    } catch (e) { setErro(e.message || 'Erro ao processar aprovação.'); }
    finally { setSalvando(false); }
  }

  async function handleEnviarAprovacaoGestao(tabela) {
    if (!tabela?.id) return;
    var ok = window.confirm('Enviar ' + tabela.transportadora + ' para aprovação do gestor?');
    if (!ok) return;
    var cnpjEnvio = await garantirCnpjTransportadora(tabela, 'enviar para aprovação');
    if (!cnpjEnvio) return;
    setSalvandoGestao(true); setErro(''); setSucesso('');
    try {
      var at = await enviarParaAprovacaoGestor(tabela.id, { usuario: sessao, observacao: 'Enviada pela lista gerencial', cnpj_transportadora: cnpjEnvio });
      setTabelas(function(p) { return p.map(function(i) { return i.id === at.id ? at : i; }); });
      setSucesso('Enviada para aprovação do gestor.');
    } catch (e) { setErro(e.message || 'Erro ao enviar para aprovação.'); }
    finally { setSalvandoGestao(false); }
  }

  async function handleDescontinuarNegociacao(tabela) {
    if (!tabela?.id) return;
    var motivo = window.prompt('Informe o motivo para descontinuar esta negociação:');
    if (motivo === null) return;
    motivo = String(motivo || '').trim();
    if (!motivo) { setErro('Informe o motivo da descontinuação.'); return; }
    var avisoPublicada = tabela.status_gestao === 'PUBLICADA_OFICIAL'
      ? '\n\nA tabela já publicada continuará na base oficial; esta ação encerra apenas o acompanhamento da negociação.'
      : '';
    var ok = window.confirm('Descontinuar a negociação de ' + tabela.transportadora + '?\n\nOs itens, laudos e histórico serão preservados, mas ela sairá dos cálculos de saving.' + avisoPublicada);
    if (!ok) return;
    setSalvandoGestao(true); setErro(''); setSucesso('');
    try {
      var at = await descontinuarNegociacao(tabela.id, { usuario: sessao, motivo: motivo });
      setTabelas(function(p) { return p.map(function(i) { return i.id === at.id ? at : i; }); });
      if (selecionada && selecionada.id === at.id) setSelecionada(at);
      setSucesso('Negociação descontinuada. Histórico e dados foram preservados.');
    } catch (e) { setErro(e.message || 'Erro ao descontinuar negociação.'); }
    finally { setSalvandoGestao(false); }
  }

  function handleDuplicarIbge(tabela) {
    if (!tabela?.id) return;
    setNovaOrigemDuplicar({ cidade: '', uf: '', ibge: '' });
    setModalDuplicarIbge({ tabela });
    setErro(''); setSucesso('');
  }

  async function confirmarDuplicarIbge() {
    if (!modalDuplicarIbge?.tabela?.id) return;
    if (!novaOrigemDuplicar.ibge) { setErro('Selecione uma cidade válida para a nova origem.'); return; }
    setSalvandoGestao(true); setErro(''); setSucesso('');
    try {
      var nova = await duplicarNegociacaoComIbgeOrigem(modalDuplicarIbge.tabela.id, novaOrigemDuplicar, sessao);
      setModalDuplicarIbge(null);
      await carregar();
      setSucesso('Cópia criada para ' + novaOrigemDuplicar.cidade + '/' + novaOrigemDuplicar.uf + '. Abrindo...');
      await abrirNegociacaoGestao(nova);
    } catch (e) { setErro(e.message || 'Erro ao duplicar negociação.'); }
    finally { setSalvandoGestao(false); }
  }

  function handleSavingSalvo(id, cacheSalvo) {
    setTabelas(function(lista) {
      return lista.map(function(tabela) {
        return tabela.id === id ? Object.assign({}, tabela, cacheSalvo) : tabela;
      });
    });
  }

  async function garantirCnpjTransportadora(tabela, acao) {
    var verbo = acao || 'aprovar';
    var cnpj = normalizarCnpj(tabela?.cnpj_transportadora);
    if (cnpjPreenchidoValido(cnpj)) return cnpj;
    var sugestao = '';
    try {
      var cadastro = await buscarCnpjTransportadoraCadastro(tabela?.transportadora);
      if (cnpjPreenchidoValido(cadastro?.cnpj)) return normalizarCnpj(cadastro.cnpj);
    } catch {
      // sugestão é auxiliar; segue com o campo vazio
    }
    var informado = window.prompt('Informe o CNPJ completo de ' + (tabela?.transportadora || 'transportadora') + ' para ' + verbo + ':', sugestao);
    if (informado === null) return null;
    var normalizado = normalizarCnpj(informado);
    if (!cnpjPreenchidoValido(normalizado)) {
      setErro('CNPJ inválido. Informe os 14 dígitos da transportadora para ' + verbo + '.');
      return null;
    }
    return normalizado;
  }

  async function handleMarcarJaPublicada(tabela) {
    var ok = window.confirm('Marcar ' + tabela.transportadora + ' como já publicada na base oficial?' + String.fromCharCode(10,10) + 'Use apenas quando a tabela já foi inserida manualmente na base. Nada será copiado para a base oficial.');
    if (!ok) return;
    setSalvandoGestao(true); setErro(''); setSucesso('');
    try {
      var at = await marcarNegociacaoJaPublicada(tabela.id, { usuario: sessao });
      setTabelas(function(p) { return p.map(function(i) { return i.id === at.id ? at : i; }); });
      if (selecionada && selecionada.id === at.id) setSelecionada(at);
      setSucesso('Negociação marcada como já publicada na base oficial.');
    } catch (e) { setErro(e.message || 'Erro ao marcar como já publicada.'); }
    finally { setSalvandoGestao(false); }
  }

  async function handleAprovarGestor(tabela, obs) {
    var cnpjAprovacao = await garantirCnpjTransportadora(tabela, 'aprovar');
    if (!cnpjAprovacao) return;
    setSalvandoGestao(true); setErro(''); setSucesso('');
    try {
      var at = await aprovarGestorNegociacao(tabela.id, {
        usuario: sessao,
        cnpj_transportadora: cnpjAprovacao,
        aprovador_id: sessao?.id,
        aprovador_nome: sessao?.nome,
        observacao_aprovacao: obs,
        justificativa_aprovacao: obs || 'Aprovada pelo gestor',
      });
      setTabelas(function(p) { return p.map(function(i) { return i.id === at.id ? at : i; }); });
      setSucesso('Aprovada pelo gestor, mas ainda NÃO está na base oficial. Ela foi para "Aprovadas — prontas para publicação": clique em "Publicar na base oficial" para escolher transportadora e origem.');
    } catch (e) { setErro(e.message || 'Erro ao aprovar.'); }
    finally { setSalvandoGestao(false); }
  }

  async function handleAprovarPublicarOficial(tabela, obs) {
    var cnpjPublicacao = await garantirCnpjTransportadora(tabela, 'aprovar e publicar');
    if (!cnpjPublicacao) return;
    var destino = await escolherDestinoPublicacao(tabela, 'Aprovar e publicar ' + tabela.transportadora);
    if (!destino) return;
    setProcessamentoPublicacao({ etapa: 'Aprovando negociação', transportadora: tabela.transportadora });
    setSalvandoGestao(true); setErro(''); setSucesso('');
    var aprovada = null;
    try {
      aprovada = await aprovarGestorNegociacao(tabela.id, {
        usuario: sessao,
        cnpj_transportadora: cnpjPublicacao,
        aprovador_id: sessao?.id,
        aprovador_nome: sessao?.nome,
        data_inicio_vigencia: destino.data_inicio_vigencia,
        observacao_aprovacao: obs,
        justificativa_aprovacao: obs || 'Aprovada pelo gestor',
      });
      setTabelas(function(p) { return p.map(function(i) { return i.id === aprovada.id ? aprovada : i; }); });
      setProcessamentoPublicacao({ etapa: 'Publicando na base oficial', transportadora: tabela.transportadora });
      var publicada = await publicarNegociacaoNaBaseOficial(aprovada.id, Object.assign({}, destino, {
        usuario: sessao,
        cnpj_transportadora: cnpjPublicacao,
        observacao: obs || 'Aprovada pelo gestor e publicada na base oficial',
      }));
      setTabelas(function(p) { return p.map(function(i) { return i.id === publicada.id ? publicada : i; }); });
      if (selecionada && selecionada.id === publicada.id) setSelecionada(publicada);
      setSucesso('Aprovada e publicada na base oficial. ' + resumoPublicacaoOficial(publicada));
    } catch (e) {
      // Aprovou mas não publicou: deixar claro que ela NÃO está na base oficial.
      setErro(aprovada
        ? 'Aprovada, mas NÃO foi publicada na base oficial: ' + (e.message || 'erro na publicação') + ' Ela está em "Aprovadas — prontas para publicação"; corrija e clique em "Publicar na base oficial".'
        : (e.message || 'Erro ao aprovar e publicar.'));
    }
    finally { setSalvandoGestao(false); setProcessamentoPublicacao(null); }
  }

  async function handleRecusarGestor(tabela, obs) {
    setSalvandoGestao(true); setErro(''); setSucesso('');
    try {
      var at = await recusarGestorNegociacao(tabela.id, { usuario: sessao, observacao: obs, justificativa: obs });
      setTabelas(function(p) { return p.map(function(i) { return i.id === at.id ? at : i; }); });
      setSucesso('Negociação recusada.');
    } catch (e) { setErro(e.message || 'Erro ao recusar.'); }
    finally { setSalvandoGestao(false); }
  }

  async function handleDevolverGestor(tabela, obs) {
    setSalvandoGestao(true); setErro(''); setSucesso('');
    try {
      var at = await devolverParaAjusteNegociacao(tabela.id, { usuario: sessao, observacao: obs, justificativa: obs });
      setTabelas(function(p) { return p.map(function(i) { return i.id === at.id ? at : i; }); });
      setSucesso('Devolvida para ajuste.');
    } catch (e) { setErro(e.message || 'Erro ao devolver.'); }
    finally { setSalvandoGestao(false); }
  }

  async function handleComplementoGestor(tabela, obs) {
    setSalvandoGestao(true); setErro(''); setSucesso('');
    try {
      var at = await solicitarComplementoNegociacao(tabela.id, { usuario: sessao, observacao: obs });
      setTabelas(function(p) { return p.map(function(i) { return i.id === at.id ? at : i; }); });
      setSucesso('Complemento solicitado ao negociador.');
    } catch (e) { setErro(e.message || 'Erro ao solicitar complemento.'); }
    finally { setSalvandoGestao(false); }
  }

  async function handleGerarVerumNegociacao(tabela) {
    setGerandoVerum(true); setErro(''); setSucesso('');
    try {
      var transportadoraVerum = await montarTransportadoraVerumDaNegociacao(tabela.id);
      var arquivos = gerarArquivosVerum(transportadoraVerum);
      setSucesso('Arquivos Verum gerados (' + arquivos.rotas.length + ' rotas, ' + arquivos.cotacoes.length + ' fretes) a partir da negociação, sem publicar.');
    } catch (e) { setErro(e.message || 'Erro ao gerar Verum.'); }
    finally { setGerandoVerum(false); }
  }

  async function handlePublicarOficial(tabela) {
    var cnpjPublicar = await garantirCnpjTransportadora(tabela, 'publicar na base oficial');
    if (!cnpjPublicar) return;
    var destino = await escolherDestinoPublicacao(tabela, 'Publicar ' + tabela.transportadora + ' na base oficial');
    if (!destino) return;
    setProcessamentoPublicacao({ etapa: 'Publicando na base oficial', transportadora: tabela.transportadora });
    setSalvandoGestao(true); setErro(''); setSucesso('');
    try {
      var at = await publicarNegociacaoNaBaseOficial(tabela.id, Object.assign({}, destino, {
        usuario: sessao,
        cnpj_transportadora: cnpjPublicar,
      }));
      setTabelas(function(p) { return p.map(function(i) { return i.id === at.id ? at : i; }); });
      setSucesso('Publicada na base oficial. ' + resumoPublicacaoOficial(at));
    } catch (e) { setErro('Não foi publicada na base oficial: ' + (e.message || 'erro ao publicar.')); }
    finally { setSalvandoGestao(false); setProcessamentoPublicacao(null); }
  }

  async function abrirNegociacaoGestao(tabelaOuId) {
    var id = typeof tabelaOuId === 'string' || typeof tabelaOuId === 'number'
      ? String(tabelaOuId)
      : (tabelaOuId && tabelaOuId.id ? String(tabelaOuId.id) : '');
    if (!id) return;

    var alvo = tabelas.find(function(t) { return String(t.id) === id; });
    if (!alvo || !alvo.transportadora) {
      try {
        alvo = await obterTabelaNegociacao(id);
        setTabelas(function(p) {
          return p.some(function(t) { return String(t.id) === id; })
            ? p.map(function(t) { return String(t.id) === id ? alvo : t; })
            : [alvo].concat(p);
        });
      } catch (e) {
        setErro(e.message || 'Negociação não encontrada.');
        return;
      }
    }
    await abrirTabela(alvo, { telaNegociacao: true });
  }

  function voltarListaGestao() {
    if (window.history.state && window.history.state.nfNegociacao) {
      window.history.back();
      return;
    }
    setTelaAtiva('central');
    setSelecionada(null);
    urlNegociacaoRef.current = '';
    limparImport();
    limparNegociacaoDaUrl(abaGestao);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function copiarLinkNegociacao() {
    if (!selecionada?.id) return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setSucesso('Link da negociação copiado.');
    } catch (_e) {
      setErro('Não foi possível copiar o link.');
    }
  }

  var styBtn = function(active) {
    return {
      padding: '8px 16px', borderRadius: 8, border: '2px solid',
      borderColor: active ? '#3b82f6' : '#e2e8f0',
      background: active ? '#eff6ff' : '#fff',
      color: active ? '#1d4ed8' : '#374151',
      fontWeight: active ? 700 : 400, cursor: 'pointer', transition: 'all 0.15s',
    };
  };

  var ABAS = [
    { key: 'importacao', label: '📥 Importação' },
    { key: 'generalidades', label: '⚙️ Generalidades' },
    { key: 'taxas', label: '🏷️ Taxas por Destino' },
    { key: 'itens', label: '📋 Itens (' + qtdItensExibicao.toLocaleString('pt-BR') + ')' },
    { key: 'rodadas', label: '🔁 Rodadas' },
  ];

  var emTelaNegociacao = telaAtiva === 'negociacao';

  function renderModalPortal(conteudo) {
    if (typeof document === 'undefined' || !conteudo) return null;
    return createPortal(conteudo, document.body);
  }

  return (
    <div className="simulador-shell">
      {processamentoPublicacao ? renderModalPortal(
        <div className="brand-processing-overlay" role="status" aria-live="polite" aria-atomic="true" aria-busy="true">
          <div className="brand-processing-card">
            <span className="loading-spinner" aria-hidden="true" />
            <strong>{processamentoPublicacao.etapa}…</strong>
            <span>{processamentoPublicacao.transportadora}</span>
            <small>Aguarde a conclusão. Mantenha esta tela aberta.</small>
          </div>
        </div>
      ) : null}
      {erro ? <div className="sim-alert error">{erro}</div> : null}
      {sucesso ? <div className="sim-alert success">{sucesso}</div> : null}

      {!emTelaNegociacao ? (
      <>
      <div className="simulador-header compact-top">
        <div className="simulador-subtitulo">Central Fretes • Negociações</div>
        <h1>Central de Gestão — Tabelas de Negociação</h1>
        <p>Acompanhe negociações por transportadora, negociador, saving e reajustes. A publicação na base oficial exige aprovação final do gestor.</p>
      </div>

      <GestaoShell
        tabelas={tabelas}
        onAbrirNegociacao={abrirNegociacaoGestao}
        onAdicionarOrigem={abrirModalNovaOrigemTransportadora}
        onGerarLaudoTransportadora={handleGerarLaudoTransportadora}
        carregandoLaudoTransportadora={carregandoLaudoTransportadora}
        onEnviarAprovacao={handleEnviarAprovacaoGestao}
        onAlternarSimulacao={gerenciarSimulacaoLista}
        onDescontinuar={handleDescontinuarNegociacao}
        onDuplicarIbge={handleDuplicarIbge}
        onSavingSalvo={handleSavingSalvo}
        onExcluir={excluirTabela}
        onExcluido={carregar}
        onAprovarGestor={handleAprovarGestor}
        onRecusarGestor={handleRecusarGestor}
        onDevolverGestor={handleDevolverGestor}
        onComplementoGestor={handleComplementoGestor}
        onPublicarOficial={handlePublicarOficial}
        onAprovarPublicarOficial={handleAprovarPublicarOficial}
        onMarcarJaPublicada={handleMarcarJaPublicada}
        mensagemErro={erro}
        mensagemSucesso={sucesso}
        salvandoGestao={salvandoGestao}
        selecionadaId={selecionada?.id}
        abaInicial={abaGestao}
        onAbaChange={handleAbaGestaoChange}
      />

      {/* NOVA TABELA */}
      <section className="sim-card">
        <h2>Nova tabela em negociação</h2>
        <div className="sim-form-grid sim-grid-5">
          <label>Transportadora
            <input value={form.transportadora} onChange={function(e) { var valor = e.target.value; setForm(function(p) { return Object.assign({}, p, { transportadora: valor, transportadora_base_nome: p.tipo_negociacao === 'REAJUSTE_TABELA_EXISTENTE' && !p.transportadora_base_nome ? valor : p.transportadora_base_nome }); }); }} placeholder="Ex: JADLOG" />
          </label>
          <label>Canal
            {form.tipo_negociacao === 'TABELA_LOTACAO' ? (
              <select value="LOTACAO" disabled><option value="LOTACAO">LOTACAO</option></select>
            ) : (
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', padding: '6px 2px' }}>
                {CANAIS.filter(function(c) { return String(c).toUpperCase() !== 'LOTACAO'; }).map(function(c) {
                  var atuais = String(form.canal || 'ATACADO').toUpperCase().split('+').map(function(x) { return x.trim(); }).filter(Boolean);
                  var cu = String(c).toUpperCase();
                  var marcado = atuais.indexOf(cu) >= 0;
                  return (
                    <label key={c} style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                      <input type="checkbox" checked={marcado} onChange={function() {
                        setForm(function(p) {
                          var lista = String(p.canal || '').toUpperCase().split('+').map(function(x) { return x.trim(); }).filter(Boolean);
                          var next = lista.indexOf(cu) >= 0 ? lista.filter(function(x) { return x !== cu; }) : lista.concat([cu]);
                          return Object.assign({}, p, { canal: next.join('+') || 'ATACADO' });
                        });
                      }} />
                      {c}
                    </label>
                  );
                })}
              </div>
            )}
            <small style={{ color: '#94a3b8' }}>Marque os dois (ATACADO + B2C) para uma tabela só que vale nos dois canais.</small>
          </label>
          <label>Tipo de negociacao
            <select value={form.tipo_negociacao} onChange={function(e) { setForm(function(p) { return ajustarFormPorTipoNegociacao(p, e.target.value); }); }}>
              {TIPOS_NEGOCIACAO.map(function(t) { return <option key={t.value} value={t.value}>{t.label}</option>; })}
            </select>
          </label>
          <label>Status
            <select value={form.status} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { status: e.target.value }); }); }}>
              {STATUS_TABELA_NEGOCIACAO.map(function(s) { return <option key={s}>{s}</option>; })}
            </select>
          </label>
          <label>Data recebimento
            <input type="date" value={form.data_recebimento} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { data_recebimento: e.target.value }); }); }} />
          </label>
        </div>
        <div className="sim-form-grid sim-grid-3" style={{ marginTop: 12 }}>
          <label>Número AMD / Solicitação
            <input value={form.numero_amd || ''} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { numero_amd: e.target.value }); }); }} placeholder="Ex: AMD-2026-000123" />
          </label>
          <label>ID da solicitação
            <input value={form.solicitacao_amd_id || ''} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { solicitacao_amd_id: e.target.value }); }); }} placeholder="Opcional, para integração" />
          </label>
          <div style={{ display: 'flex', alignItems: 'end', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="sim-tab"
              type="button"
              onClick={vincularOuCriarSolicitacaoAmdParaForm}
              disabled={criandoSolicitacaoAmd}
              title={form.numero_amd ? 'Buscar esse número AMD na Central e preencher o ID' : 'Criar uma solicitação na Central e vincular ao formulário'}
            >
              {criandoSolicitacaoAmd ? 'Buscando AMD...' : (form.numero_amd ? 'Buscar vínculo' : 'Buscar/criar na Central')}
            </button>
            <small style={{ color: '#64748b', fontSize: 12 }}>
              {form.numero_amd ? 'Vinculado à Central de Solicitações.' : 'Ou informe manualmente um código já existente.'}
            </small>
          </div>
        </div>
        <div className="sim-form-grid sim-grid-5" style={{ marginTop: 12 }}>
          <label>Origem
            <CampoOrigemMunicipio
              value={form.origem}
              uf={form.uf_origem}
              placeholder="Ex: Itajaí"
              onTexto={function(texto) { setForm(function(p) { return Object.assign({}, p, { origem: texto }); }); }}
              onSelect={function(m) { setForm(function(p) { return Object.assign({}, p, { origem: m.cidade, uf_origem: m.uf || p.uf_origem }); }); }}
            />
          </label>
          <label>UF origem
            <select value={form.uf_origem} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { uf_origem: e.target.value }); }); }}>
              {UF_OPTIONS.map(function(uf) { return <option key={uf || 't'} value={uf}>{uf || 'Todas'}</option>; })}
            </select>
          </label>
          <label>UF destino
            <select value={form.uf_destino} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { uf_destino: e.target.value }); }); }}>
              {UF_OPTIONS.map(function(uf) { return <option key={uf || 't'} value={uf}>{uf || 'Todas'}</option>; })}
            </select>
          </label>
          <label>Início previsto
            <input type="date" value={form.data_inicio_prevista} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { data_inicio_prevista: e.target.value }); }); }} />
          </label>
          <label className="sim-flag" style={{ justifyContent: 'end' }}>
            <input type="checkbox" checked={form.incluir_simulacao} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { incluir_simulacao: e.target.checked }); }); }} />
            Incluir nas simulações
          </label>
        </div>
        <div className="sim-form-grid sim-grid-5" style={{ marginTop: 12 }}>
          <label className="sim-flag">
            <input
              type="checkbox"
              checked={ehTabelaAlternativa}
              onChange={function(e) {
                var marcado = e.target.checked;
                setEhTabelaAlternativa(marcado);
                if (!marcado) {
                  setForm(function(p) { return Object.assign({}, p, { tabela_alternativa_de: '', variante_tabela: '' }); });
                  setTabelasPrincipaisDisponiveis([]);
                  return;
                }
                if (!normalizarTexto(form.transportadora)) return;
                setCarregandoTabelasPrincipais(true);
                buscarTabelasPrincipaisDisponiveis({ transportadora: form.transportadora, origem: form.origem })
                  .then(function(lista) { setTabelasPrincipaisDisponiveis(lista || []); })
                  .catch(function() { setTabelasPrincipaisDisponiveis([]); })
                  .finally(function() { setCarregandoTabelasPrincipais(false); });
              }}
            />
            Esta é uma tabela alternativa (ex.: OTR, rodas)
          </label>
          {ehTabelaAlternativa ? (
            <React.Fragment>
              <label>Tabela principal
                <select
                  value={form.tabela_alternativa_de}
                  onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { tabela_alternativa_de: e.target.value }); }); }}
                >
                  <option value="">{carregandoTabelasPrincipais ? 'Carregando…' : 'Selecione a tabela principal'}</option>
                  {tabelasPrincipaisDisponiveis.map(function(t) {
                    return <option key={t.id} value={t.id}>{t.transportadora} — {t.origem || 'sem origem'} ({t.status_gestao || t.status})</option>;
                  })}
                </select>
              </label>
              <label>Rótulo da variante
                <input
                  value={form.variante_tabela}
                  onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { variante_tabela: e.target.value }); }); }}
                  placeholder='Ex: "OTR / Fora de estrada", "Rodas"'
                />
              </label>
            </React.Fragment>
          ) : null}
        </div>
        {form.tipo_negociacao === 'REAJUSTE_TABELA_EXISTENTE' ? (
          <div className="sim-form-grid sim-grid-5" style={{ marginTop: 12 }}>
            <label>Transportadora base atual
              <input value={form.transportadora_base_nome} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { transportadora_base_nome: e.target.value }); }); }} placeholder="Ex: Panservice" />
            </label>
            <label>Tabela oficial atual
              <input value={form.tabela_base_id} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { tabela_base_id: e.target.value }); }); }} placeholder="ID/nome da tabela atual" />
            </label>
            <label>Realizado inicio
              <input type="date" value={form.periodo_realizado_inicio} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { periodo_realizado_inicio: e.target.value }); }); }} />
            </label>
            <label>Realizado fim
              <input type="date" value={form.periodo_realizado_fim} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { periodo_realizado_fim: e.target.value }); }); }} />
            </label>
            <label className="sim-flag" style={{ justifyContent: 'end' }}>
              <input type="checkbox" checked={form.comparar_com_proprio_realizado} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { comparar_com_proprio_realizado: e.target.checked }); }); }} />
              Proprio realizado
            </label>
          </div>
        ) : null}
        {form.tipo_negociacao === 'TABELA_LOTACAO' ? (
          <div className="sim-form-grid sim-grid-5" style={{ marginTop: 12 }}>
            <label>Tipo de veiculo
              <input value={form.tipo_veiculo} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { tipo_veiculo: e.target.value }); }); }} placeholder="Opcional" />
            </label>
            <label>Realizado inicio
              <input type="date" value={form.periodo_realizado_inicio} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { periodo_realizado_inicio: e.target.value }); }); }} />
            </label>
            <label>Realizado fim
              <input type="date" value={form.periodo_realizado_fim} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { periodo_realizado_fim: e.target.value }); }); }} />
            </label>
            <label>Modalidade
              <input value={form.modalidade || ''} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { modalidade: e.target.value }); }); }} placeholder="Entrada ou reajuste" />
            </label>
            <label>Tipo tabela
              <input value="LOTACAO" disabled />
            </label>
          </div>
        ) : null}
        <div className="sim-form-grid sim-grid-3" style={{ marginTop: 12 }}>
          <label>Descrição<input value={form.descricao} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { descricao: e.target.value }); }); }} /></label>
          <label>Região<input value={form.regiao} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { regiao: e.target.value }); }); }} placeholder="Ex: SP/MG/ES" /></label>
          <label>Observação<input value={form.observacao} onChange={function(e) { setForm(function(p) { return Object.assign({}, p, { observacao: e.target.value }); }); }} /></label>
        </div>
        <div className="sim-actions" style={{ marginTop: 14 }}>
          <button className="primary" type="button" onClick={salvarNovaTabela} disabled={salvando}>{salvando ? 'Salvando...' : 'Criar tabela em negociação'}</button>
          <button className="sim-tab" type="button" onClick={function() { setForm(Object.assign({}, FORM_VAZIO)); }}>Limpar</button>
        </div>
      </section>
      </>
      ) : (
      <>
      <NegociacaoDetalheCabecalho
        tabela={selecionada}
        sessao={sessao}
        onVoltar={voltarListaGestao}
        onCopiarLink={copiarLinkNegociacao}
        carregando={carregandoDetalhe}
      />
      {carregandoDetalhe ? <div className="sim-alert info">Carregando negociação...</div> : null}

      {/* PAINEL DE DETALHE */}
      {selecionada ? (
        <section className="sim-card" id="painel-detalhe-negociacao">
          <div className="sim-resultado-topo compact-top">
            <div>
              <h2 style={{ margin: 0 }}>
                {selecionada.transportadora}
                <BadgeImportacao tipo={selecionada.origem_importacao} />
                {rotuloVarianteTabela(selecionada) || candidatasTabelaPrincipal.length ? (
                  <span
                    title={selecionada.tabela_alternativa_de ? 'Tabela alternativa (mesma transportadora+origem)' : 'Tabela principal'}
                    style={{ display: 'inline-block', marginLeft: 10, verticalAlign: 'middle', fontSize: 12, fontWeight: 800, padding: '3px 10px', borderRadius: 999, background: selecionada.tabela_alternativa_de ? '#ede9fe' : '#e0f2fe', color: selecionada.tabela_alternativa_de ? '#5b21b6' : '#0369a1' }}
                  >
                    {selecionada.tabela_alternativa_de ? 'Alternativa' : 'Principal'}
                    {normalizarTexto(selecionada.variante_tabela) ? ': ' + normalizarTexto(selecionada.variante_tabela) : ''}
                  </span>
                ) : null}
              </h2>
              <p>{selecionada.tipo_tabela} · {selecionada.canal} · {selecionada.status} · Rodada {getRodadaAtualTabela(selecionada)}ª</p>
              <p style={{ marginTop: 4, color: '#475569' }}>{origemTabelaLabel(selecionada)}{selecionada.descricao ? ' · ' + selecionada.descricao : ''}</p>
              {(function() {
                var vinc = getVinculoRevisao(selecionada);
                if (vinc.revisaoDeId) {
                  var origemRev = tabelas.filter(function(i) { return i.id === vinc.revisaoDeId; })[0];
                  return (
                    <p style={{ marginTop: 6, fontSize: 12, color: '#0369a1', background: '#e0f2fe', border: '1px solid #7dd3fc', borderRadius: 6, padding: '6px 10px', display: 'inline-block' }}>
                      <strong>Revisão{vinc.revisaoNumero ? ' ' + vinc.revisaoNumero : ''}</strong>
                      {' · a tabela publicada continua vigente até esta revisão ser aprovada.'}
                      {origemRev ? (
                        <button type="button" className="link-button" style={{ marginLeft: 8 }} onClick={function() { abrirTabela(origemRev, { telaNegociacao: true }); }}>
                          Ver a publicada
                        </button>
                      ) : null}
                    </p>
                  );
                }
                if (vinc.revisaoAbertaId) {
                  var revAberta = tabelas.filter(function(i) { return i.id === vinc.revisaoAbertaId; })[0];
                  return (
                    <p style={{ marginTop: 6, fontSize: 12, color: '#92400e', background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 6, padding: '6px 10px', display: 'inline-block' }}>
                      <strong>Em revisão</strong>
                      {' · esta tabela está publicada e vigente; a renegociação corre em outra negociação.'}
                      {revAberta ? (
                        <button type="button" className="link-button" style={{ marginLeft: 8 }} onClick={function() { abrirTabela(revAberta, { telaNegociacao: true }); }}>
                          Ir para a revisão
                        </button>
                      ) : null}
                    </p>
                  );
                }
                return null;
              })()}
              {selecionada ? (function() {
                var estSim = getEstadoSimulacaoNegociacao(selecionada);
                return (
                  <p style={{ marginTop: 6, fontSize: 12, color: estSim.statusCor }}>
                    <strong>{estSim.rotuloStatus}</strong>
                    {estSim.temSimulacao && !estSim.disponivel ? ' · Use "+ Nova rodada" quando chegar nova proposta do transportador.' : null}
                  </p>
                );
              })() : null}
            </div>
            <div className="sim-actions" style={{ justifyContent: 'flex-end' }}>
              {selecionada ? (function() {
                var estSim = getEstadoSimulacaoNegociacao(selecionada);
                return (
                  <>
                    <button className={estSim.disponivel ? 'sim-tab' : 'primary'} type="button" onClick={function() { gerenciarSimulacaoLista(selecionada); }}>
                      {estSim.rotuloAcao}
                    </button>
                    {negociacaoPublicada(selecionada) ? (
                      <button className="primary" type="button" onClick={function() { handleAbrirRevisaoPublicada(selecionada); }} disabled={abrindoRevisao}>
                        {abrindoRevisao ? 'Abrindo revisão...' : 'Abrir revisão da tabela publicada'}
                      </button>
                    ) : (
                      <button className="primary" type="button" onClick={handleAbrirNovaRodada} disabled={abrindoRodada}>{abrindoRodada ? 'Abrindo...' : '+ Nova rodada'}</button>
                    )}
                  </>
                );
              })() : null}
              <button className="sim-tab" type="button" onClick={function(event) { event.preventDefault(); event.stopPropagation(); abrirModalNovaOrigem(selecionada); }}>+ Adicionar origem</button>
              {temItensSalvos ? (
                <button
                  className="sim-tab"
                  type="button"
                  onClick={apagarItensImportados}
                  disabled={salvando}
                  style={{ color: '#dc2626', borderColor: '#fecaca' }}
                >
                  Apagar tabela importada ({qtdItensExibicao.toLocaleString('pt-BR')})
                </button>
              ) : null}
              <button
                className="primary"
                type="button"
                onClick={function() { abrirTabela(selecionada, { telaNegociacao: emTelaNegociacao, carregarItens: true }); }}
                disabled={carregandoDetalhe || carregandoItensNegociacao}
                style={{ minWidth: 148 }}
              >
                {carregandoItensNegociacao ? 'Carregando itens...' : 'Recarregar itens'}
              </button>
              {temItensSalvos && !negociacaoPublicada(selecionada) ? (
                <button className="sim-tab" type="button" onClick={function() { handleGerarVerumNegociacao(selecionada); }} disabled={gerandoVerum || salvando}>
                  {gerandoVerum ? 'Gerando Verum...' : 'Gerar Verum'}
                </button>
              ) : null}
              <button className="sim-tab" type="button" onClick={function() { abrirModalAprovacao(selecionada); }}>
                {podePublicarOficial(selecionada) && usuarioEhGestor(sessao) ? 'Publicar' : 'Enviar p/ gestor'}
              </button>
            </div>
          </div>

          <div className="sim-parametros-box" style={{ marginTop: 14, marginBottom: 12 }}>
            <div className="sim-parametros-header">
              <div>
                <strong>Identificação da tabela</strong>
                <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: 12 }}>
                  Quando a transportadora tem mais de uma tabela na mesma origem (ex.: Agrícola e Normal), dê um rótulo a cada uma e marque qual é a alternativa. O rótulo aparece na lista, nas origens e no Simulador Realizado.
                </p>
              </div>
            </div>
            <div className="sim-form-grid sim-grid-3" style={{ marginTop: 12 }}>
              <label>Rótulo da tabela
                <input
                  value={identificacaoTabela.variante}
                  onChange={function(e) {
                    var valor = e.target.value;
                    setIdentificacaoTabela(function(p) { return Object.assign({}, p, { variante: valor }); });
                  }}
                  placeholder='Ex: "Agrícola", "Normal"'
                />
              </label>
              <label>Esta tabela é
                <select
                  value={identificacaoTabela.principalId}
                  onChange={function(e) {
                    var valor = e.target.value;
                    setIdentificacaoTabela(function(p) { return Object.assign({}, p, { principalId: valor }); });
                  }}
                >
                  <option value="">Principal</option>
                  {candidatasTabelaPrincipal.map(function(t) {
                    var rotulo = rotuloVarianteTabela(t);
                    return (
                      <option key={t.id} value={t.id}>
                        Alternativa de: {origemTabelaChipLabel(t)}{rotulo ? ' · ' + rotulo : ''} · R{getRodadaAtualTabela(t)} (criada {formatDateBR(t.criado_em)})
                      </option>
                    );
                  })}
                  {identificacaoTabela.principalId && !candidatasTabelaPrincipal.some(function(t) { return t.id === identificacaoTabela.principalId; }) ? (
                    <option value={identificacaoTabela.principalId}>Alternativa de outra tabela ({identificacaoTabela.principalId.slice(0, 8)})</option>
                  ) : null}
                </select>
              </label>
              <div style={{ display: 'flex', alignItems: 'end', gap: 8, flexWrap: 'wrap' }}>
                <button
                  className="primary"
                  type="button"
                  onClick={salvarIdentificacaoTabelaSelecionada}
                  disabled={salvandoIdentificacao
                    || (normalizarTexto(identificacaoTabela.variante) === normalizarTexto(selecionada.variante_tabela)
                      && normalizarTexto(identificacaoTabela.principalId) === normalizarTexto(selecionada.tabela_alternativa_de))}
                >
                  {salvandoIdentificacao ? 'Salvando...' : 'Salvar identificação'}
                </button>
              </div>
            </div>
          </div>

          <div className="sim-parametros-box" style={{ marginTop: 14, marginBottom: 18 }}>
            <div className="sim-parametros-header">
              <div>
                <strong>Vínculo com Central de Solicitações</strong>
                <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: 12 }}>
                  Informe um AMD existente, busque o ID na Central ou salve o vínculo manualmente nesta negociação.
                </p>
              </div>
            </div>
            <div className="sim-form-grid sim-grid-3" style={{ marginTop: 12 }}>
              <label>Número AMD / Solicitação
                <input
                  value={selecionada.numero_amd || ''}
                  onChange={function(e) {
                    var valor = e.target.value;
                    setSelecionada(function(s) { return Object.assign({}, s, { numero_amd: valor }); });
                  }}
                  placeholder="Ex: AMD-2026-000123"
                />
              </label>
              <label>ID da solicitação
                <input
                  value={selecionada.solicitacao_amd_id || ''}
                  onChange={function(e) {
                    var valor = e.target.value;
                    setSelecionada(function(s) { return Object.assign({}, s, { solicitacao_amd_id: valor }); });
                  }}
                  placeholder="UUID da Central, opcional"
                />
              </label>
              <div style={{ display: 'flex', alignItems: 'end', gap: 8, flexWrap: 'wrap' }}>
                {!selecionada.numero_amd ? (
                  <button className="primary" type="button" onClick={criarOuVincularAmdSelecionada} disabled={criandoSolicitacaoAmd}>
                    {criandoSolicitacaoAmd ? 'Criando...' : 'Criar na Central'}
                  </button>
                ) : null}
                <button className="sim-tab" type="button" onClick={buscarVinculoAmdSelecionada} disabled={criandoSolicitacaoAmd || !selecionada.numero_amd}>
                  {criandoSolicitacaoAmd ? 'Buscando...' : 'Buscar vínculo'}
                </button>
                <button className="primary" type="button" onClick={salvarVinculoAmdSelecionada} disabled={criandoSolicitacaoAmd}>
                  Salvar vínculo
                </button>
              </div>
            </div>
          </div>

          {selecionada ? (function() {
            var ind = getIndicadoresTabela(selecionada);
            var simulacoesPorCanal = getSimulacoesRodadaAtualPorCanal(selecionada);
            var indicadoresPorCanal = simulacoesPorCanal.map(function(simulacao) {
              return Object.assign(getIndicadoresTabela(selecionada, simulacao), { registroSimulacao: simulacao });
            });
            var exibirSeparadoPorCanal = indicadoresPorCanal.length > 1;
            var indicadoresExibidos = exibirSeparadoPorCanal
              ? indicadoresPorCanal
              : [Object.assign({}, ind, { registroSimulacao: simulacoesPorCanal[0] || null })];
            var savingConsolidado = indicadoresPorCanal.reduce(function(total, item) { return total + item.savingMes; }, 0);
            var faturamentoConsolidado = indicadoresPorCanal.reduce(function(total, item) { return total + item.faturamentoMes; }, 0);
            var ctesConsolidados = indicadoresPorCanal.reduce(function(total, item) { return total + item.ctesAnalisados; }, 0);
            var laudos = getLaudosTabela(selecionada);
            return ind.temSimulacao ? (
              <>
              {ind.isReajuste ? <PainelAnaliseReajuste analise={ind.analiseReajuste} /> : null}
              {exibirSeparadoPorCanal ? (
                <div className="sim-parametros-box" style={{ marginBottom: 18, borderColor: '#93c5fd', background: '#eff6ff' }}>
                  <div className="sim-parametros-header">
                    <div>
                      <strong>Negociação com {indicadoresPorCanal.length} canais analisados nesta rodada</strong>
                      <p style={{ margin: '4px 0 0', color: '#475569', fontSize: 12 }}>
                        {indicadoresPorCanal.map(function(item) { return item.canalLabel; }).join(' + ')} foram salvos separadamente e permanecem dentro desta mesma negociação.
                      </p>
                    </div>
                  </div>
                  <div className="summary-strip" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', marginTop: 12 }}>
                    {indicadoresPorCanal.map(function(item) {
                      return (
                        <div className="summary-card" key={'canal-consolidado-' + item.canal}>
                          <span>{item.canalLabel}</span>
                          <strong>{formatMoney(item.savingMes)}</strong>
                          <small>Saving mês · Faturamento {formatMoney(item.faturamentoMes)} · {formatNumber(item.ctesAnalisados, 0)} CT-es</small>
                        </div>
                      );
                    })}
                    <div className="summary-card" style={{ borderColor: '#2563eb' }}>
                      <span>Total dos canais</span>
                      <strong>{formatMoney(savingConsolidado)}</strong>
                      <small>Faturamento {formatMoney(faturamentoConsolidado)} · {formatNumber(ctesConsolidados, 0)} CT-es analisados</small>
                    </div>
                  </div>
                </div>
              ) : null}
              {indicadoresExibidos.map(function(indCanal, indiceCanal) {
                var ind = indCanal;
                var chaveCanal = ind.canal || ('geral-' + indiceCanal);
                return (
                <section key={'resumo-negociacao-' + chaveCanal} style={exibirSeparadoPorCanal ? { marginBottom: 24 } : undefined}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '2px 0 10px', flexWrap: 'wrap' }}>
                  {exibirSeparadoPorCanal ? (
                    <>
                      <h3 style={{ margin: 0 }}>Análise {ind.canalLabel}</h3>
                      <span className="sim-badge">Rodada {ind.rodada}</span>
                    </>
                  ) : null}
                  <span style={{ flex: 1 }} />
                  <BotaoAbrirSimulacaoSalva tabela={selecionada} registro={ind.registroSimulacao} />
                </div>
              <div className="summary-strip" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', marginBottom: 18 }}>
                {(ind.isReajuste || ind.isLotacao) ? (
                  <>
                    <div className="summary-card"><span>{ind.isLotacao ? 'Viagens aderentes' : 'Aderencia'}</span><strong>{formatPercent(ind.aderencia)}</strong><small>{ind.ctesAtendidos}/{ind.ctesAnalisados} com tabela</small></div>
                    <div className="summary-card"><span>Valor atual</span><strong>{formatMoney(ind.valorAtualRealizado)}</strong><small>base realizada</small></div>
                    <div className="summary-card"><span>Nova tabela</span><strong>{formatMoney(ind.valorSimuladoNovaTabela)}</strong><small>simulado</small></div>
                    <div className="summary-card"><span>Impacto mes</span><strong>{formatMoney(ind.impactoMensal)}</strong><small>Ano: {formatMoney(ind.impactoAnual)}</small></div>
                  </>
                ) : (
                  <>
                    <div className="summary-card"><span>Aderência</span><strong>{formatPercent(ind.aderencia)}</strong><small>{ind.ctesAtendidos}/{ind.ctesAnalisados} CT-es com tabela</small></div>
                    <div className="summary-card"><span>Saving mês</span><strong>{formatMoney(ind.savingMes)}</strong><small>Ano: {formatMoney(ind.savingAno)}</small></div>
                    <div className="summary-card"><span>Faturamento mês</span><strong>{formatMoney(ind.faturamentoMes)}</strong><small>Ano: {formatMoney(ind.faturamentoAno)}</small></div>
                  </>
                )}
                <div className="summary-card"><span>Rotas ganhas</span><strong>{formatNumber(ind.rotasComGanho, 0)}</strong><small>{formatNumber(ind.rotasGanhas, 0)} 100% ganhas · {formatNumber(ind.rotasParciais, 0)} parciais</small></div>
                <div className="summary-card"><span>Perda transportadoras</span><strong>{formatMoney(ind.freteCapturado)}</strong><small>{formatNumber(ind.ctesCapturados, 0)} CT-es capturados</small></div>
                <div className="summary-card"><span>Pedidos</span><strong>{formatNumber(ind.pedidosDia, 1)}/dia</strong><small>{formatNumber(ind.pedidosMes, 0)}/mês</small></div>
                <div className="summary-card"><span>Volumes</span><strong>{formatNumber(ind.volumesDia, 1)}/dia</strong><small>{formatNumber(ind.volumesAno, 0)}/ano</small></div>
                <div className="summary-card"><span>Frete % NF</span><strong>{formatPercent(ind.percentualTabela)}</strong><small>Real: {formatPercent(ind.percentualReal)} · Redução: {formatPercent(ind.reducaoPercentual)}</small></div>
              </div>
              <div className="feature-grid import-grid" style={{ marginTop: -6, marginBottom: 18 }}>
                <div className="sim-parametros-box">
                  <div className="sim-parametros-header"><div><strong>Rotas ganhadoras da simulação</strong></div></div>
                  <div className="sim-cobertura-lista" style={{ marginTop: 10 }}>
                    {(ind.rotasGanhasDestaque || []).slice(0, 6).map(function(item) {
                      return <div key={'neg-rota-' + item.rota}><strong>{item.rota}</strong> · {formatNumber(item.qtdGanhasSelecionada || 0, 0)} CT-es · {formatMoney(item.freteSelecionadaGanhadora || 0)}</div>;
                    })}
                    {!(ind.rotasGanhasDestaque || []).length ? <div>Sem rotas ganhadoras salvas nesta simulação.</div> : null}
                  </div>
                </div>
                <div className="sim-parametros-box">
                  <div className="sim-parametros-header"><div><strong>Resumo por estado</strong></div></div>
                  <div className="sim-cobertura-lista" style={{ marginTop: 10 }}>
                    {ind.isReajuste && ind.estadosComparacao.length ? (
                      <table className="sim-analise-tabela"><thead><tr><th>UF destino</th><th>CT-es</th><th>Base comparativa</th><th>Proposta</th><th>Impacto</th><th>Reajuste</th></tr></thead><tbody>
                        {ind.estadosComparacao.map(function(item) {
                          var base = Number(item.freteRealizado || 0);
                          var proposta = Number(item.freteSelecionada || 0);
                          var impacto = proposta - base;
                          return <tr key={'impacto-uf-' + item.uf}><td>{item.uf}</td><td>{formatNumber(item.ctes, 0)}</td><td>{formatMoney(base)}</td><td>{formatMoney(proposta)}</td><td>{formatMoney(impacto)}</td><td>{base > 0 ? formatPercent(impacto / base * 100) : 'Sem base'}</td></tr>;
                        })}
                      </tbody></table>
                    ) : (ind.estadosGanhadores || []).slice(0, 6).map(function(item) {
                      return <div key={'neg-uf-' + item.uf}><strong>{item.uf}</strong> · {formatNumber(item.ctesGanhas || 0, 0)} ganhos · {formatMoney(item.freteSelecionadaGanhas || 0)} · aderência {formatPercent(item.aderencia || 0)}</div>;
                    })}
                    {!(ind.estadosGanhadores || []).length && !(ind.isReajuste && ind.estadosComparacao.length) ? <div>Sem resumo por UF salvo nesta simulação.</div> : null}
                  </div>
                </div>
                <div className="sim-parametros-box">
                  <div className="sim-parametros-header"><div><strong>Quem perde faturamento</strong></div></div>
                  <div className="sim-cobertura-lista" style={{ marginTop: 10 }}>
                    {(ind.transportadorasPerda || []).slice(0, 6).map(function(item) {
                      return <div key={'neg-perda-' + item.transportadora}><strong>{item.transportadora}</strong> · {formatMoney(item.freteCedidoSelecionada || 0)} · {formatNumber(item.ctesCedidosSelecionada || 0, 0)} CT-es</div>;
                    })}
                    {!(ind.transportadorasPerda || []).length && ind.freteCapturado > 0 ? <div>Há {formatMoney(ind.freteCapturado)} capturados, mas o detalhamento por transportadora não foi salvo nesta análise.</div> : null}
                    {!(ind.transportadorasPerda || []).length && !(ind.freteCapturado > 0) ? <div>Nenhuma perda de transportadora salva nesta simulação.</div> : null}
                  </div>
                </div>
              </div>
              </section>
                );
              })}
              {(laudos.executivo || laudos.transportador) ? (
                <div className="sim-parametros-box" style={{ marginTop: -4, marginBottom: 18 }}>
                  <div className="sim-parametros-header">
                    <div>
                      <strong>Laudos salvos da simulação</strong>
                      <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: 12 }}>
                        Conteudo gravado junto com o resultado desta negociação para consulta posterior.
                      </p>
                    </div>
                  </div>
                  <div className="sim-actions" style={{ marginTop: 12 }}>
                    <button className="sim-tab" type="button" onClick={() => setLaudoSalvoAberto({ tipo: 'gerencial', dados: selecionada.resultado_simulacao_json || getResumoTabela(selecionada), contexto: selecionada })}>Abrir Laudo Gerencial de Reajuste</button>
                    {laudos.executivo ? (
                      <button className="sim-tab" type="button" onClick={function() { setLaudoSalvoAberto({ tipo: 'executivo', dados: getDadosLaudoSalvo(laudos.executivo) }); }}>
                        Abrir Laudo Diretoria
                      </button>
                    ) : null}
                    {laudos.transportador ? (
                      <button className="sim-tab" type="button" onClick={function() { setLaudoSalvoAberto({ tipo: 'transportador', dados: getDadosLaudoSalvo(laudos.transportador) }); }}>
                        Abrir Laudo Transportador
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
              </>
            ) : (
              <div className="sim-alert info" style={{ marginBottom: 18 }}>
                Esta negociação ainda não tem simulação salva. Execute o Simulador Realizado, selecione esta tabela e salve o resultado para alimentar aderência, saving, faturamento, pedidos e volumes.
              </div>
            );
          })() : null}

          {selecionada ? (
            <div className="sim-alert info" style={{ marginBottom: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                <div>
                  <strong>Origens desta transportadora na negociação:</strong>
                  <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {negociacoesMesmaTransportadora.map(function(t) {
                      var ativo = selecionada && selecionada.id === t.id;
                      var chipLabel = origemTabelaChipLabel(t);
                      if (!chipLabel) return null;
                      var publicada = t.status_gestao === 'PUBLICADA_OFICIAL';
                      var estiloChip = ativo
                        ? { background: '#dbeafe', color: '#1d4ed8', borderColor: '#93c5fd' }
                        : (publicada ? { background: '#dcfce7', color: '#15803d', borderColor: '#86efac' } : null);
                      return (
                        <span key={t.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                          <button
                            type="button"
                            className="sim-tab"
                            onClick={function() { abrirTabela(t, { telaNegociacao: emTelaNegociacao, sincronizarUrl: emTelaNegociacao }); }}
                            style={estiloChip}
                          >
                            {chipLabel}{rotuloVarianteTabela(t) ? ' · ' + rotuloVarianteTabela(t) : (negociacoesMesmaTransportadora.filter(function(o) { return o.id !== t.id && origemTabelaChipLabel(o) === chipLabel && !rotuloVarianteTabela(o); }).length ? ' · criada ' + formatDateBR(t.criado_em) + ' ' + (new Date(t.criado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })) : '')} · R{getRodadaAtualTabela(t)}{publicada ? ' · Publicada' : ''}
                          </button>
                          {!ativo && usuarioEhGestor(sessao) && (
                            <button
                              type="button"
                              title={'Excluir origem ' + chipLabel}
                              onClick={function(e) { e.stopPropagation(); excluirTabela(t); }}
                              style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: 14, padding: '0 2px', lineHeight: 1 }}
                            >×</button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>
                <button className="sim-tab" type="button" onClick={function(event) { event.preventDefault(); event.stopPropagation(); abrirModalNovaOrigem(selecionada); }}>+ Adicionar outra origem</button>
              </div>
            </div>
          ) : null}

          {/* abas */}
          <div style={{ display: 'flex', gap: 0, flexWrap: 'wrap', marginBottom: 20, borderBottom: '2px solid #e2e8f0' }}>
            {ABAS.map(function(aba) {
              return (
                <button key={aba.key} type="button" onClick={function() { setAbaNegoc(aba.key); }}
                  style={{ padding: '8px 16px', border: 'none', background: 'none', cursor: 'pointer',
                    fontWeight: abaNegoc === aba.key ? 700 : 400,
                    color: abaNegoc === aba.key ? '#3b82f6' : '#64748b',
                    borderBottom: abaNegoc === aba.key ? '3px solid #3b82f6' : '3px solid transparent',
                    marginBottom: -2, fontSize: 14 }}>
                  {aba.label}
                </button>
              );
            })}
          </div>

          {/* ABA: IMPORTAÇÃO */}
          {abaNegoc === 'importacao' ? (
            <div>
              {carregandoItensNegociacao ? <div className="sim-alert info">Carregando amostra de itens importados...</div> : null}
              <div className="sim-actions" style={{ marginBottom: 16, alignItems: 'center' }}>
                <button
                  className="primary"
                  type="button"
                  onClick={function() { abrirTabela(selecionada, { telaNegociacao: emTelaNegociacao, sincronizarUrl: false }); }}
                  disabled={carregandoDetalhe || !selecionada}
                  style={{ minWidth: 168, fontWeight: 700 }}
                >
                  {carregandoDetalhe ? 'Recarregando itens...' : 'Recarregar itens'}
                </button>
                {suspeitaContagemZerada ? (
                  <span style={{ color: '#b45309', fontSize: 13 }}>
                    Resumo indica {qtdItensResumo.toLocaleString('pt-BR')} itens, mas a tela mostra 0 — recarregue.
                  </span>
                ) : null}
              </div>
              {suspeitaContagemZerada ? (
                <div className="sim-alert danger" style={{ marginBottom: 16 }}>
                  <strong>Contagem possivelmente desatualizada:</strong> o resumo desta negociação registra{' '}
                  {qtdItensResumo.toLocaleString('pt-BR')} item(ns), mas o carregamento retornou 0.
                  {' '}Clique em <strong>Recarregar itens</strong>. Se persistir, use <strong>Apagar tabela importada</strong> apenas se tiver certeza.
                </div>
              ) : null}
              {(statusVerum || salvando) ? (
                <div className="sim-alert info" style={{ marginBottom: 16 }}>
                  <strong>{salvando ? 'Processando importação...' : 'Status:'}</strong>{' '}
                  {statusVerum || 'Aguarde, operação em andamento...'}
                </div>
              ) : null}
              {temItensSalvos ? (
                <div className="sim-alert info" style={{ marginBottom: 16 }}>
                  <strong>Tabela atual:</strong> {qtdItensExibicao.toLocaleString('pt-BR')} item(ns) no banco
                  {resumoItens.parcial ? ' (resumo por tipo do último import)' : ''}
                  {' — '}{resumoItens.rotas.toLocaleString('pt-BR')} rota(s) · {resumoItens.cotacoes.toLocaleString('pt-BR')} cotação(ões) · {resumoItens.ufs} UF(s).
                  {' '}Ao clicar em <strong>Salvar na negociação</strong>, o sistema perguntará se deseja apagar a tabela anterior antes de subir a nova.
                </div>
              ) : null}
              <div className="sim-parametros-box" style={{ marginBottom: 20 }}>
                <div className="sim-parametros-header"><div><strong>Tipo de importação</strong><p>Escolha o modelo de acordo com o arquivo recebido.</p></div></div>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 12 }}>
                  {TIPOS_IMPORTACAO.filter(function(tipo) {
                    return isLotacaoNegociacao(selecionada) ? tipo.value === 'LOTACAO_TRANSPORTADORA' : tipo.value !== 'LOTACAO_TRANSPORTADORA';
                  }).map(function(tipo) {
                    return (
                      <button key={tipo.value} type="button" style={styBtn(tipoImportacao === tipo.value)}
                        onClick={function() { setTipoImportacao(tipo.value); setErro(''); setSucesso(''); limparImport(); }}>
                        {tipo.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {temItensSalvos ? (
                <div className="sim-actions" style={{ marginBottom: 16 }}>
                  <button
                    className="sim-tab"
                    type="button"
                    onClick={apagarItensImportados}
                    disabled={salvando}
                    style={{ color: '#dc2626', borderColor: '#fecaca' }}
                  >
                    {salvando ? 'Apagando...' : 'Apagar tabela importada (' + qtdItensExibicao.toLocaleString('pt-BR') + ' itens)'}
                  </button>
                </div>
              ) : null}

              {tipoImportacao === 'VERUM_ROTAS_FRETES' ? (
                <div>
                  <div className="sim-alert info">Usa o motor da tela <strong>Importar Template</strong>: dois arquivos separados (Rotas e Fretes). Ao salvar, a proposta inteira substitui a anterior.</div>
                  <div className="sim-parametros-box" style={{ marginTop: 14 }}>
                    <div className="sim-parametros-header"><div><strong>Modelos oficiais</strong></div></div>
                    <div className="sim-actions" style={{ marginTop: 12 }}>
                      <button className="sim-tab" type="button" onClick={baixarModeloTemplateRotas}>Baixar modelo de Rotas</button>
                      <button className="sim-tab" type="button" onClick={baixarModeloTemplateFretes}>Baixar modelo de Fretes</button>
                    </div>
                  </div>
                  <div className="sim-form-grid sim-grid-4" style={{ marginTop: 14 }}>
                    <label>Início vigência<input type="date" value={inicioVigencia} onChange={function(e) { setInicioVigencia(e.target.value); }} /></label>
                    <label>Fim vigência<input type="date" value={fimVigencia} onChange={function(e) { setFimVigencia(e.target.value); }} /></label>
                    <label>Arquivo de Rotas<input type="file" accept=".xlsx,.xls,.xlsb,.csv" onChange={function(e) { setArquivoRotas(e.target.files ? e.target.files[0] : null); setResultadoTemplate(null); setFormatado(null); setStatusVerum(''); }} /></label>
                    <label>Arquivo de Fretes<input type="file" accept=".xlsx,.xls,.xlsb,.csv" onChange={function(e) { setArquivoFretes(e.target.files ? e.target.files[0] : null); setResultadoTemplate(null); setFormatado(null); setStatusVerum(''); }} /></label>
                  </div>
                  <div className="sim-actions" style={{ marginTop: 12 }}>
                    <button className="primary" type="button" onClick={processarVerum} disabled={lendoVerum || salvando}>{lendoVerum ? 'Lendo...' : 'Ler template'}</button>
                    <button className="sim-tab" type="button" onClick={formatarVerum} disabled={!resultadoTemplate || lendoVerum || salvando}>Formatar no padrão do sistema</button>
                    <button className="sim-tab" type="button" onClick={function() { setMostrarPreview(function(p) { return !p; }); }} disabled={!formatado || lendoVerum || salvando}>{mostrarPreview ? 'Recolher' : 'Visualizar tabela'}</button>
                    <button className="sim-tab" type="button" onClick={function() { exportarXlsx(formatado ? formatado.cotacoes : [], 'fretes-negoc-' + normalizarTexto(selecionada.transportadora) + '.xlsx', 'Fretes'); }} disabled={!formatado || lendoVerum || salvando}>Baixar fretes</button>
                    <button className="sim-tab" type="button" onClick={function() { exportarXlsx(formatado ? formatado.rotas : [], 'rotas-negoc-' + normalizarTexto(selecionada.transportadora) + '.xlsx', 'Rotas'); }} disabled={!formatado || lendoVerum || salvando}>Baixar rotas</button>
                    <button className="primary" type="button" onClick={function() {
                      salvarItens(itensVerumParaSalvar, 'VERUM_ROTAS_FRETES', null, {
                        onProgress: reportarStatusImportacao,
                      });
                    }} disabled={!formatado || salvando || lendoVerum}>{salvando ? 'Salvando...' : 'Salvar na negociação'}</button>
                  </div>
                  {resultadoTemplate ? (
                    <>
                      <div className="summary-strip" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', marginTop: 14 }}>
                        <div className="summary-card"><span>Rotas lidas</span><strong>{resultadoTemplate.rotas.length}</strong></div>
                        <div className="summary-card"><span>Quebras</span><strong>{resultadoTemplate.quebrasFaixa.length}</strong></div>
                        <div className="summary-card"><span>Fretes lidos</span><strong>{resultadoTemplate.fretes.length}</strong></div>
                        <div className="summary-card"><span>Rotas para salvar</span><strong>{formatado ? resumoVerumParaSalvar.rotas.toLocaleString('pt-BR') : '-'}</strong></div>
                        <div className="summary-card"><span>Cotações para salvar</span><strong>{formatado ? resumoVerumParaSalvar.cotacoes.toLocaleString('pt-BR') : '-'}</strong></div>
                        <div className="summary-card"><span>Total real para salvar</span><strong>{formatado ? resumoVerumParaSalvar.total.toLocaleString('pt-BR') : '-'}</strong></div>
                      </div>
                      {formatado && ((formatado.rotas || []).length + (formatado.cotacoes || []).length) !== resumoVerumParaSalvar.total ? (
                        <div className="sim-alert warn" style={{ marginTop: 10, fontSize: 13 }}>
                          O total real para salvar ficou diferente da prÃ©via porque o sistema removeu duplicidades exatas antes de gravar.
                        </div>
                      ) : null}
                      {resultadoTemplate.rotasNaoEncontradas && resultadoTemplate.rotasNaoEncontradas.length > 0 ? (
                        <div className="sim-alert warn" style={{ marginTop: 10, fontSize: 13 }}>
                          <strong>⚠ {resultadoTemplate.rotasNaoEncontradas.length} cotação(ões) do arquivo de Fretes sem rota correspondente no arquivo de Prazos</strong> — IBGE e Destino ficarão em branco para essas rotas. A tabela será salva normalmente.
                          <details style={{ marginTop: 6 }}>
                            <summary style={{ cursor: 'pointer', color: '#92400e' }}>Ver cotações sem rota ({resultadoTemplate.rotasNaoEncontradas.length})</summary>
                            <ul style={{ margin: '6px 0 0 16px', padding: 0 }}>
                              {resultadoTemplate.rotasNaoEncontradas.map(function(r) { return <li key={r}>{r}</li>; })}
                            </ul>
                          </details>
                        </div>
                      ) : null}
                    </>
                  ) : null}
                  {formatado && mostrarPreview ? (
                    <div className="sim-parametros-box" style={{ marginTop: 14 }}>
                      <div className="sim-parametros-header"><div><strong>Revisão</strong><p>{formatado.rotas.length} rota(s) e {formatado.cotacoes.length} cotação(ões) prontas.</p></div></div>
                      <div className="sim-analise-tabela-wrap" style={{ marginTop: 12 }}>
                        <table className="sim-analise-tabela">
                          <thead><tr><th>Faixa/Rota</th><th>Origem</th><th>Destino</th><th>IBGE</th><th>Peso ini</th><th>Peso fim</th><th>Taxa</th><th>% NF</th><th>Mín</th><th>ADV%</th><th>Excedente</th><th>Prazo</th></tr></thead>
                          <tbody>
                            {formatado.cotacoes.slice(0, 100).map(function(item) {
                              var cotNome  = String(item.rota || '').toUpperCase().trim();
                              var faixaRaw = String(item.faixaPeso || '').trim();
                              var faixaLabel = faixaRaw ? (cotNome ? cotNome + ' | ' + faixaRaw : faixaRaw) : cotNome || '-';
                              return (
                                <tr key={item.id}>
                                  <td>{faixaLabel}</td>
                                  <td>{item.origem}</td>
                                  <td>{item.cidadeDestino || item.ufDestino || (resumoRotasPorCotacao[normalizarChaveImportacaoNegociacao(item.rota)] ? resumoRotasPorCotacao[normalizarChaveImportacaoNegociacao(item.rota)].ufs : '-')}</td>
                                  <td style={{ fontSize: 11, color: '#64748b' }}>{item.ibgeDestino || (resumoRotasPorCotacao[normalizarChaveImportacaoNegociacao(item.rota)] ? resumoRotasPorCotacao[normalizarChaveImportacaoNegociacao(item.rota)].qtd.toLocaleString('pt-BR') + ' rotas' : 'sem rota')}</td>
                                  <td>{numeroOuVazio(item.pesoMin)}</td>
                                  <td>{numeroOuVazio(item.pesoMax)}</td>
                                  <td>{numeroOuVazio(item.taxaAplicada)}</td>
                                  <td>{numeroOuVazio(item.percentual)}</td>
                                  <td>{numeroOuVazio(item.freteMinimo)}</td>
                                  <td>{numeroOuVazio(item.advalorem)}</td>
                                  <td>{Number(item.valorExcedente || 0) > 0
                                    ? `R$ ${item.valorExcedente}/kg${Number(item.excesso || 0) > 0 ? ` (acima de ${item.excesso} kg)` : ''}`
                                    : (Number(item.excesso || 0) > 0 ? item.excesso + ' kg' : '-')}</td>
                                  <td>{item.prazo || '-'}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      {formatado.cotacoes.length > 100 ? <div className="empty-note">Primeiras 100 linhas.</div> : null}
                      <div className="empty-note" style={{ marginTop: 12 }}>
                        Rotas (destino/IBGE ficam aqui, não nas cotações): {formatado.rotas.length.toLocaleString('pt-BR')} total, {formatado.rotas.filter(function(r) { return r.ibgeDestino; }).length.toLocaleString('pt-BR')} com IBGE de destino.
                      </div>
                      <div className="sim-analise-tabela-wrap" style={{ marginTop: 8 }}>
                        <table className="sim-analise-tabela">
                          <thead><tr><th>Rota</th><th>IBGE origem</th><th>IBGE destino</th><th>UF destino</th><th>CEP inicial</th><th>CEP final</th><th>Prazo</th></tr></thead>
                          <tbody>
                            {formatado.rotas.slice(0, 20).map(function(r) {
                              return (
                                <tr key={r.id}>
                                  <td>{r.nomeRota}</td><td>{r.ibgeOrigem || '-'}</td><td>{r.ibgeDestino || '-'}</td><td>{r.ufDestino || '-'}</td>
                                  <td>{r.cepInicial || '-'}</td><td>{r.cepFinal || '-'}</td><td>{r.prazoEntregaDias || '-'}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {tipoImportacao === 'CANTU_MODELO_UNICO' ? (
                <div>
                  <div className="sim-alert info">Importa o template Cantu. O sistema lê automaticamente as abas <strong>FICHA DE CADASTRO</strong>, <strong>TABELA</strong> e <strong>ATENDIMENTO</strong>.</div>
                  <div className="sim-form-grid sim-grid-4" style={{ marginTop: 14 }}>
                    <label>Subtipo do modelo
                      <select value={subtipoCantu} onChange={function(e) { setSubtipoCantu(e.target.value); setResultadoCantu(null); }}>
                        {SUBTIPOS_CANTU.map(function(s) { return <option key={s.value} value={s.value}>{s.label}</option>; })}
                      </select>
                    </label>
                    <label>Início vigência<input type="date" value={inicioVigencia} onChange={function(e) { setInicioVigencia(e.target.value); }} /></label>
                    <label>Fim vigência<input type="date" value={fimVigencia} onChange={function(e) { setFimVigencia(e.target.value); }} /></label>
                    <label>Arquivo Cantu (único)<input type="file" accept=".xlsx,.xls,.xlsb" onChange={function(e) { setArquivoCantu(e.target.files ? e.target.files[0] : null); setResultadoCantu(null); }} /></label>
                  </div>
                  <div className="sim-actions" style={{ marginTop: 12 }}>
                    <button className="primary" type="button" onClick={processarCantu} disabled={!arquivoCantu}>Ler modelo Cantu</button>
                    <button className="sim-tab" type="button" onClick={function() { exportarXlsx(resultadoCantu ? resultadoCantu.itens.map(function(i) { return { IBGE: i.ibge_destino, Cidade: i.cidade_destino, UF: i.uf_destino, Regiao: i.faixa_peso, Perc: i.frete_percentual, Min: i.frete_minimo, TDA: i.tda, Prazo: i.prazo }; }) : [], 'cantu-prev-' + normalizarTexto(selecionada.transportadora) + '.xlsx', 'Prévia'); }} disabled={!resultadoCantu}>Exportar prévia</button>
                    <button className="primary" type="button" onClick={function() {
                      salvarItens(resultadoCantu ? resultadoCantu.itens : [], 'CANTU_MODELO_UNICO', { canal: resultadoCantu ? resultadoCantu.meta.canal : undefined }, {
                        onProgress: reportarStatusImportacao,
                      });
                    }} disabled={!resultadoCantu || salvando}>{salvando ? 'Salvando...' : 'Salvar na negociação'}</button>
                  </div>
                  {resultadoCantu ? (
                    <div>
                      <div className="summary-strip" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', marginTop: 14 }}>
                        <div className="summary-card"><span>Itens extraídos</span><strong>{resultadoCantu.meta.totalItens}</strong></div>
                        <div className="summary-card"><span>Canal</span><strong>{resultadoCantu.meta.canal}</strong></div>
                        <div className="summary-card"><span>Subtipo</span><strong>{subtipoCantu.replace('_', ' ')}</strong></div>
                        {resultadoCantu.meta.temAtendimento ? (
                          <div className="summary-card"><span>Cidades c/ prazo</span><strong>{resultadoCantu.meta.totalCidades}</strong></div>
                        ) : null}
                        {resultadoCantu.meta.cidadesComTarifa != null ? (
                          <div className="summary-card"><span>Com tarifa</span><strong>{resultadoCantu.meta.cidadesComTarifa}</strong></div>
                        ) : null}
                        <div className="summary-card"><span>Ficha lida</span><strong>{resultadoCantu.meta.fichaLida ? 'Sim' : 'Não'}</strong></div>
                      </div>
                      <div className="sim-parametros-box" style={{ marginTop: 14 }}>
                        <div className="sim-parametros-header"><div><strong>Prévia dos itens</strong></div></div>
                        <div className="sim-analise-tabela-wrap" style={{ marginTop: 12 }}>
                          <table className="sim-analise-tabela">
                            <thead><tr><th>IBGE</th><th>Cidade</th><th>UF</th><th>Região/Faixa</th><th>% NF</th><th>Frete Mín</th><th>TDA</th><th>Prazo</th></tr></thead>
                            <tbody>
                              {resultadoCantu.itens.slice(0, 150).map(function(item, i) {
                                return (
                                  <tr key={i}>
                                    <td style={{ fontSize: 11, color: '#64748b' }}>{item.ibge_destino || '-'}</td>
                                    <td>{item.cidade_destino || '-'}</td>
                                    <td><strong>{item.uf_destino}</strong></td>
                                    <td>{item.faixa_peso}</td>
                                    <td>{Number(item.frete_percentual || 0).toFixed(4)}%</td>
                                    <td>{formatMoney(item.frete_minimo)}</td>
                                    <td>{item.tda ? formatMoney(item.tda) : '-'}</td>
                                    <td>{item.prazo || '-'}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        {resultadoCantu.itens.length > 150 ? <div className="empty-note">Mostrando 150 de {resultadoCantu.itens.length} itens.</div> : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {tipoImportacao === 'LOTACAO_TRANSPORTADORA' ? (
                <div>
                  <div className="sim-alert info">Importa modelo de Lotação. Aba: <strong>MODELO TRANSPORTADORA</strong>. Colunas: Transportadora · Origem · UF ORIGEM · Destino · UF DESTINO · KM · TIPO · TARGET · ICMS · Pedágio.</div>
                  <div className="sim-parametros-box" style={{ marginTop: 14 }}>
                    <div className="sim-parametros-header"><div><strong>Modelo oficial de Lotação</strong></div></div>
                    <div className="sim-actions" style={{ marginTop: 12 }}>
                      <button className="sim-tab" type="button" onClick={baixarModeloLotacao}>Baixar modelo de Lotação (.xlsx)</button>
                    </div>
                  </div>
                  <div className="sim-form-grid sim-grid-3" style={{ marginTop: 14 }}>
                    <label>Início vigência<input type="date" value={inicioVigencia} onChange={function(e) { setInicioVigencia(e.target.value); }} /></label>
                    <label>Fim vigência<input type="date" value={fimVigencia} onChange={function(e) { setFimVigencia(e.target.value); }} /></label>
                    <label>Arquivo de Lotação<input type="file" accept=".xlsx,.xls,.xlsb" onChange={function(e) { setArquivoLotacao(e.target.files ? e.target.files[0] : null); setResultadoLotacao(null); }} /></label>
                  </div>
                  <div className="sim-actions" style={{ marginTop: 12 }}>
                    <button className="primary" type="button" onClick={processarLotacao} disabled={!arquivoLotacao}>Ler modelo de Lotação</button>
                    <button className="sim-tab" type="button" onClick={function() { exportarXlsx(resultadoLotacao ? resultadoLotacao.itens.map(function(i) { return { Origem: i.cidade_origem, UFOrig: i.uf_origem, Destino: i.cidade_destino, UFDest: i.uf_destino, KM: i.km, Tipo: i.tipo_veiculo, Target: i.valor_lotacao, ICMS: i.icms, Pedagio: i.pedagio, Prazo: i.prazo }; }) : [], 'lotacao-prev-' + normalizarTexto(selecionada.transportadora) + '.xlsx', 'Lotação'); }} disabled={!resultadoLotacao}>Exportar prévia</button>
                    <button className="primary" type="button" onClick={function() {
                      salvarItens(resultadoLotacao ? resultadoLotacao.itens : [], 'LOTACAO_TRANSPORTADORA', { tipo_tabela: 'LOTACAO', tipo_negociacao: 'TABELA_LOTACAO', canal: 'LOTACAO' }, {
                        onProgress: reportarStatusImportacao,
                      });
                    }} disabled={!resultadoLotacao || salvando}>{salvando ? 'Salvando...' : 'Salvar na negociação'}</button>
                    <button className="sim-tab" type="button" onClick={handleSimularLotacaoNegociacao} disabled={simulandoLotacao || salvando || !temItensSalvos}>{simulandoLotacao ? 'Simulando...' : 'Simular Lotacao'}</button>
                  </div>
                  {resultadoLotacao ? (
                    <div>
                      <div className="summary-strip" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', marginTop: 14 }}>
                        <div className="summary-card"><span>Rotas extraídas</span><strong>{resultadoLotacao.meta.totalItens}</strong></div>
                        <div className="summary-card"><span>Tipo</span><strong>LOTAÇÃO</strong></div>
                      </div>
                      <div className="sim-parametros-box" style={{ marginTop: 14 }}>
                        <div className="sim-parametros-header"><div><strong>Prévia das rotas de lotação</strong></div></div>
                        <div className="sim-analise-tabela-wrap" style={{ marginTop: 12 }}>
                          <table className="sim-analise-tabela">
                            <thead><tr><th>Origem</th><th>UF Orig</th><th>Destino</th><th>UF Dest</th><th>KM</th><th>Tipo Veículo</th><th>Target</th><th>ICMS</th><th>Pedágio</th><th>Prazo</th></tr></thead>
                            <tbody>
                              {resultadoLotacao.itens.slice(0, 200).map(function(item, i) {
                                return (
                                  <tr key={i}>
                                    <td>{item.cidade_origem}</td><td>{item.uf_origem}</td>
                                    <td>{item.cidade_destino}</td><td>{item.uf_destino}</td>
                                    <td>{item.km}</td><td>{item.tipo_veiculo || '-'}</td>
                                    <td>{formatMoney(item.valor_lotacao)}</td>
                                    <td>{Number(item.icms || 0).toFixed(2)}%</td>
                                    <td>{formatMoney(item.pedagio)}</td><td>{item.prazo || '-'}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        {resultadoLotacao.itens.length > 200 ? <div className="empty-note">Mostrando 200 de {resultadoLotacao.itens.length} rotas.</div> : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* ABA: GENERALIDADES */}
          {abaNegoc === 'generalidades' ? (
            <div>
              <h3 style={{ margin: '0 0 16px' }}>Generalidades</h3>
              <p style={{ color: '#64748b', marginBottom: 16 }}>Taxas e condições aplicadas a todas as rotas desta tabela. Taxas especiais por IBGE prevalecem sobre as generalidades.</p>
              <div className="sim-form-grid sim-grid-5">
                <label>Tipo de cálculo
                  <select value={generalidades.tipoCalculo || 'PERCENTUAL'} onChange={function(e) { handleGenField('tipoCalculo', e.target.value); }}>
                    <option value="PERCENTUAL">PERCENTUAL</option>
                    <option value="FAIXA_DE_PESO">FAIXA_DE_PESO</option>
                    <option value="PESO_CUBADO">PESO_CUBADO</option>
                  </select>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 20 }}>
                  <input type="checkbox" checked={generalidades.incideIcms ? true : false} onChange={function(e) { handleGenField('incideIcms', e.target.checked); }} />
                  Incide ICMS
                </label>
                <label>Alíquota ICMS %
                  <input type="number" step="0.01" value={generalidades.aliquotaIcms || 0} onChange={function(e) { handleGenField('aliquotaIcms', e.target.value); }} />
                </label>
                <label>Cubagem (kg/m³)
                  <input type="number" step="1" value={generalidades.cubagem || 300} onChange={function(e) { handleGenField('cubagem', e.target.value); }} />
                </label>
                <label>CTRC emitido (R$)
                  <input type="number" step="0.01" value={generalidades.ctrc || 0} onChange={function(e) { handleGenField('ctrc', e.target.value); }} />
                </label>
              </div>
              <div className="sim-form-grid sim-grid-5" style={{ marginTop: 12 }}>
                <label>GRIS %<input type="number" step="0.0001" value={generalidades.gris || 0} onChange={function(e) { handleGenField('gris', e.target.value); }} /></label>
                <label>GRIS mínimo (R$)<input type="number" step="0.01" value={generalidades.grisMinimo || 0} onChange={function(e) { handleGenField('grisMinimo', e.target.value); }} /></label>
                <label>Ad Valorem %<input type="number" step="0.0001" value={generalidades.adValorem || 0} onChange={function(e) { handleGenField('adValorem', e.target.value); }} /></label>
                <label>Ad Valorem mínimo (R$)<input type="number" step="0.01" value={generalidades.adValoremMinimo || 0} onChange={function(e) { handleGenField('adValoremMinimo', e.target.value); }} /></label>
                <label>Pedágio (R$/100kg)<input type="number" step="0.01" value={generalidades.pedagio || 0} onChange={function(e) { handleGenField('pedagio', e.target.value); }} /></label>
              </div>
              <div className="sim-form-grid sim-grid-3" style={{ marginTop: 12 }}>
                <label>TAS (R$)<input type="number" step="0.01" value={generalidades.tas || 0} onChange={function(e) { handleGenField('tas', e.target.value); }} /></label>
                <label>Taxa Emergencial (%)<input type="number" step="0.01" value={generalidades.taxaEmergencial || 0} onChange={function(e) { handleGenField('taxaEmergencial', e.target.value); }} /></label>
                <label>Observações<input value={generalidades.observacoes || ''} onChange={function(e) { handleGenField('observacoes', e.target.value); }} /></label>
              </div>
              <div className="sim-actions" style={{ marginTop: 16 }}>
                <button className="primary" type="button" onClick={handleSalvarGeneralidades} disabled={salvandoGen}>{salvandoGen ? 'Salvando...' : 'Salvar generalidades'}</button>
                <button className="sim-tab" type="button" onClick={function() { setGeneralidades(Object.assign({}, DEFAULT_GENERALIDADES)); }}>Resetar padrões</button>
              </div>
            </div>
          ) : null}

          {/* ABA: TAXAS POR DESTINO */}
          {abaNegoc === 'taxas' ? (
            <div>
              <h3 style={{ margin: '0 0 8px' }}>Taxas por Destino (IBGE)</h3>
              <p style={{ color: '#64748b', marginBottom: 16 }}>Taxas específicas por IBGE/cidade. Prevalecem sobre as generalidades. GRIS e Ad Valorem específicos têm prioridade no cálculo.</p>

              <div className="sim-alert info" style={{ marginBottom: 16, display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <div>
                  <strong>Importação em massa de taxas por destino</strong>
                  <div style={{ fontSize: 12, color: '#475569', marginTop: 3 }}>
                    Baixe o modelo, preencha uma linha por IBGE/cidade e importe para substituir as taxas especiais desta negociação.
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button className="sim-tab" type="button" onClick={baixarModeloTaxasDestinoNegociacao}>Baixar modelo</button>
                  <button className="sim-tab" type="button" onClick={function() { exportarTaxasDestinoNegociacao(taxasDestino, selecionada && (selecionada.transportadora || selecionada.id)); }} disabled={!selecionada || !taxasDestino.length}>Exportar taxas</button>
                  <button className="primary" type="button" onClick={function() { if (inputTaxasDestinoRef.current) inputTaxasDestinoRef.current.click(); }} disabled={salvandoTaxa || !selecionada}>
                    {salvandoTaxa ? 'Importando...' : 'Importar modelo'}
                  </button>
                  <input
                    ref={inputTaxasDestinoRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    style={{ display: 'none' }}
                    onChange={handleImportarModeloTaxasDestino}
                  />
                </div>
              </div>

              {itensSelecionada.some(function(i) { return i.ibge_destino && (Number(i.tda) > 0 || Number(i.tde) > 0); }) ? (
                <div className="sim-alert info" style={{ marginBottom: 16 }}>
                  Itens importados contêm TDA/TRT por cidade.
                  <button className="sim-tab" type="button" onClick={handleImportarTaxasDoAtendimento} style={{ marginLeft: 12 }}>
                    Importar taxas dos itens salvos
                  </button>
                </div>
              ) : null}

              <div className="sim-parametros-box" style={{ marginBottom: 20 }}>
                <div className="sim-parametros-header">
                  <div><strong>{editandoTaxa ? 'Editando taxa' : 'Nova taxa por destino'}</strong></div>
                </div>
                <div className="sim-form-grid sim-grid-5" style={{ marginTop: 12 }}>
                  <label>IBGE Destino<input value={novaTaxa.ibge_destino} onChange={function(e) { setNovaTaxa(function(p) { return Object.assign({}, p, { ibge_destino: e.target.value }); }); }} placeholder="Ex: 4209102" /></label>
                  <label>UF
                    <select value={novaTaxa.uf_destino} onChange={function(e) { setNovaTaxa(function(p) { return Object.assign({}, p, { uf_destino: e.target.value }); }); }}>
                      {UF_OPTIONS.map(function(uf) { return <option key={uf || 't'} value={uf}>{uf || 'UF'}</option>; })}
                    </select>
                  </label>
                  <label>Cidade<input value={novaTaxa.cidade_destino} onChange={function(e) { setNovaTaxa(function(p) { return Object.assign({}, p, { cidade_destino: e.target.value }); }); }} /></label>
                  <label>TDA (R$)<input type="number" step="0.01" value={novaTaxa.tda} onChange={function(e) { setNovaTaxa(function(p) { return Object.assign({}, p, { tda: e.target.value }); }); }} /></label>
                </div>
                <div className="sim-form-grid sim-grid-5" style={{ marginTop: 12 }}>
                  <label>TRT (R$)<input type="number" step="0.01" value={novaTaxa.trt} onChange={function(e) { setNovaTaxa(function(p) { return Object.assign({}, p, { trt: e.target.value }); }); }} /></label>
                  <label>SUFRAMA (R$)<input type="number" step="0.01" value={novaTaxa.suframa} onChange={function(e) { setNovaTaxa(function(p) { return Object.assign({}, p, { suframa: e.target.value }); }); }} /></label>
                  <label>Outras (R$)<input type="number" step="0.01" value={novaTaxa.outras_taxas} onChange={function(e) { setNovaTaxa(function(p) { return Object.assign({}, p, { outras_taxas: e.target.value }); }); }} /></label>
                  <label>GRIS % <small style={{ color: '#94a3b8' }}>(vazio=geral)</small><input type="number" step="0.0001" value={novaTaxa.gris} onChange={function(e) { setNovaTaxa(function(p) { return Object.assign({}, p, { gris: e.target.value }); }); }} /></label>
                  <label>GRIS mín (R$)<input type="number" step="0.01" value={novaTaxa.gris_minimo} onChange={function(e) { setNovaTaxa(function(p) { return Object.assign({}, p, { gris_minimo: e.target.value }); }); }} /></label>
                </div>
                <div className="sim-form-grid sim-grid-4" style={{ marginTop: 12 }}>
                  <label>Ad Valorem % <small style={{ color: '#94a3b8' }}>(vazio=geral)</small><input type="number" step="0.0001" value={novaTaxa.advalorem} onChange={function(e) { setNovaTaxa(function(p) { return Object.assign({}, p, { advalorem: e.target.value }); }); }} /></label>
                  <label>Ad Val mín (R$)<input type="number" step="0.01" value={novaTaxa.advalorem_minimo} onChange={function(e) { setNovaTaxa(function(p) { return Object.assign({}, p, { advalorem_minimo: e.target.value }); }); }} /></label>
                  <label style={{ gridColumn: 'span 2' }}>Observação<input value={novaTaxa.observacao} onChange={function(e) { setNovaTaxa(function(p) { return Object.assign({}, p, { observacao: e.target.value }); }); }} /></label>
                </div>
                <div style={{ marginTop: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                    <strong style={{ fontSize: '0.85rem' }}>Taxas coringa</strong>
                    <small style={{ color: '#94a3b8' }}>% NF, % Frete com mínimo, R$ fixo, R$ por fração, ou R$/kg com franquia — pode adicionar quantas quiser</small>
                    <button type="button" className="sim-tab" style={{ marginLeft: 'auto', fontSize: '0.78rem', padding: '2px 10px' }}
                      onClick={function() { setNovaTaxa(function(p) { return Object.assign({}, p, { taxas_extras: (p.taxas_extras || []).concat([Object.assign({}, TAXA_EXTRA_VAZIA)]) }); }); }}>
                      + Adicionar coringa
                    </button>
                  </div>
                  {(novaTaxa.taxas_extras || []).map(function(te, idx) {
                    function upd(field, val) { setNovaTaxa(function(p) { var arr = (p.taxas_extras || []).slice(); arr[idx] = Object.assign({}, arr[idx], { [field]: val }); return Object.assign({}, p, { taxas_extras: arr }); }); }
                    function rem() { setNovaTaxa(function(p) { var arr = (p.taxas_extras || []).filter(function(_, i) { return i !== idx; }); return Object.assign({}, p, { taxas_extras: arr }); }); }
                    return (
                      <div key={idx} className="sim-form-grid" style={{ gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr 1fr 1fr 1fr 1fr auto', gap: 8, marginBottom: 6, alignItems: 'end' }}>
                        <label style={{ margin: 0 }}>Nome<input value={te.nome} onChange={function(e) { upd('nome', e.target.value); }} placeholder="Ex: TRT por destino" /></label>
                        <label style={{ margin: 0 }}>% NF <small style={{ color: '#94a3b8' }}>(prior.)</small><input type="number" step="0.0001" value={te.pct} onChange={function(e) { upd('pct', e.target.value); }} /></label>
                        <label style={{ margin: 0 }}>% Frete<input type="number" step="0.0001" value={te.pctFrete} onChange={function(e) { upd('pctFrete', e.target.value); }} placeholder="Ex: 2" /></label>
                        <label style={{ margin: 0 }}>Mín (R$)<input type="number" step="0.01" value={te.min} onChange={function(e) { upd('min', e.target.value); }} /></label>
                        <label style={{ margin: 0 }}>R$ fixo <small style={{ color: '#94a3b8' }}>(se %=0)</small><input type="number" step="0.01" value={te.valor} onChange={function(e) { upd('valor', e.target.value); }} /></label>
                        <label style={{ margin: 0 }}>R$ por fracao<input type="number" step="0.01" value={te.valorPorPeso} onChange={function(e) { upd('valorPorPeso', e.target.value); }} placeholder="Ex: 8,50" /></label>
                        <label style={{ margin: 0 }}>kg/fracao<input type="number" step="0.001" value={te.pesoBase} onChange={function(e) { upd('pesoBase', e.target.value); }} placeholder="100" /></label>
                        <label style={{ margin: 0 }}>R$/kg<input type="number" step="0.0001" value={te.valorKg} onChange={function(e) { upd('valorKg', e.target.value); }} placeholder="Ex: 0,20" /></label>
                        <label style={{ margin: 0 }}>Franquia kg<input type="number" step="0.001" value={te.franquiaKg} onChange={function(e) { upd('franquiaKg', e.target.value); }} placeholder="100" /></label>
                        <button type="button" style={{ background: 'none', border: '1px solid #ef4444', color: '#ef4444', borderRadius: 4, padding: '0 8px', cursor: 'pointer', height: 30, alignSelf: 'end' }} onClick={rem}>✕</button>
                      </div>
                    );
                  })}
                </div>
                <div className="sim-actions" style={{ marginTop: 14 }}>
                  <button className="primary" type="button" onClick={handleSalvarTaxa} disabled={salvandoTaxa}>{salvandoTaxa ? 'Salvando...' : editandoTaxa ? 'Atualizar taxa' : 'Adicionar taxa'}</button>
                  {editandoTaxa ? (
                    <button className="sim-tab" type="button" onClick={function() { setEditandoTaxa(null); setNovaTaxa(Object.assign({}, TAXA_VAZIA)); }}>Cancelar edição</button>
                  ) : null}
                </div>
              </div>

              <div className="sim-analise-tabela-wrap">
                <table className="sim-analise-tabela">
                  <thead>
                    <tr><th>IBGE</th><th>Cidade</th><th>UF</th><th>TDA</th><th>TRT</th><th>SUFRAMA</th><th>Outras</th><th>GRIS %</th><th>ADV %</th><th>Coringas</th><th>Ações</th></tr>
                  </thead>
                  <tbody>
                    {taxasDestino.map(function(taxa) {
                      return (
                        <tr key={taxa.id}>
                          <td style={{ fontSize: 11, color: '#64748b' }}>{taxa.ibge_destino || '-'}</td>
                          <td>{taxa.cidade_destino || '-'}</td>
                          <td><strong>{taxa.uf_destino}</strong></td>
                          <td>{Number(taxa.tda) > 0 ? formatMoney(taxa.tda) : '-'}</td>
                          <td>{Number(taxa.trt) > 0 ? formatMoney(taxa.trt) : '-'}</td>
                          <td>{Number(taxa.suframa) > 0 ? formatMoney(taxa.suframa) : '-'}</td>
                          <td>{Number(taxa.outras_taxas) > 0 ? formatMoney(taxa.outras_taxas) : '-'}</td>
                          <td>{Number(taxa.gris) > 0 ? <strong>{Number(taxa.gris).toFixed(4)}%</strong> : <span style={{ color: '#94a3b8', fontSize: 11 }}>geral</span>}</td>
                          <td>{Number(taxa.advalorem) > 0 ? <strong>{Number(taxa.advalorem).toFixed(4)}%</strong> : <span style={{ color: '#94a3b8', fontSize: 11 }}>geral</span>}</td>
                          <td style={{ fontSize: 12 }}>{descreverCoringasTaxa(taxa.taxas_extras)}</td>
                          <td>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button className="sim-tab" type="button" onClick={function() { handleEditarTaxa(taxa); }}>Editar</button>
                              <button className="sim-tab" type="button" onClick={function() { handleExcluirTaxa(taxa); }}>Excluir</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                    {!taxasDestino.length ? <tr><td colSpan="12">Nenhuma taxa especial cadastrada. Adicione acima ou importe dos itens salvos.</td></tr> : null}
                  </tbody>
                </table>
              </div>
              <div className="empty-note" style={{ marginTop: 8 }}>{taxasDestino.length} taxa(s) cadastrada(s)</div>
            </div>
          ) : null}

          {/* ABA: ITENS SALVOS */}
          {abaNegoc === 'itens' ? (
            <div>
              <h3 style={{ margin: '0 0 12px' }}>Itens salvos nesta negociação</h3>
              {carregandoDetalhe ? (
                <div className="sim-alert info" style={{ marginBottom: 14 }}>Carregando itens desta origem...</div>
              ) : null}
              {suspeitaContagemZerada ? (
                <div className="sim-alert danger" style={{ marginBottom: 14 }}>
                  <strong>Contagem possivelmente desatualizada:</strong> resumo com {qtdItensResumo.toLocaleString('pt-BR')} item(ns), tela com 0.
                  {' '}Use <strong>Recarregar itens</strong> na aba Importação.
                </div>
              ) : null}
              {itensOrigemDivergente ? (
                <div className="sim-alert danger" style={{ marginBottom: 14 }}>
                  <strong>Atenção:</strong> {itensOrigemDivergente.total.toLocaleString('pt-BR')} item(ns) desta negociação estão gravados com origem{' '}
                  <strong>{itensOrigemDivergente.origemItem}</strong>, mas esta negociação é de{' '}
                  <strong>{itensOrigemDivergente.origemNegociacao}</strong>.
                  {' '}Use <strong>Apagar tabela importada</strong> e importe novamente o arquivo correto desta origem.
                </div>
              ) : null}
              {itensCarregamentoParcial ? (
                <div className="sim-alert info" style={{ marginBottom: 14 }}>
                  <strong>Grande volume:</strong> há {qtdItensExibicao.toLocaleString('pt-BR')} itens no banco.
                  A tela carrega uma amostra de {itensSelecionada.length.toLocaleString('pt-BR')} para visualização.
                  O total exibido vem da contagem no Supabase — use <strong>Recarregar</strong> ou <strong>Apagar tabela importada</strong> conforme necessário.
                </div>
              ) : null}
              <div className="summary-strip" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', marginBottom: 14 }}>
                <div className="summary-card"><span>Total</span><strong>{qtdItensExibicao.toLocaleString('pt-BR')}</strong></div>
                <div className="summary-card"><span>Rotas</span><strong>{resumoItens.rotas}</strong></div>
                <div className="summary-card"><span>Cotações/Faixas</span><strong>{resumoItens.cotacoes}</strong></div>
                <div className="summary-card"><span>UF destino</span><strong>{resumoItens.ufs}</strong></div>
              </div>

              {qtdItensSemDestino > 0 ? (
                <div className="sim-alert warning" style={{ marginBottom: 12 }}>
                  ⚠ {qtdItensSemDestino} item(ns) {resultadoBuscaDb !== null ? 'do resultado da busca' : 'da amostra carregada'} estão <strong>sem UF/destino</strong> (não vão puxar nada em simulação).
                </div>
              ) : null}

              <div className="formatacao-grid two" style={{ marginBottom: 12 }}>
                <label className="field-block">
                  <span>Buscar rota/origem/destino/UF (a partir de 2 letras, busca direto no banco — todas as faixas, sem limite de amostra)</span>
                  <input
                    value={buscaItens}
                    onChange={function(e) { setBuscaItens(e.target.value); }}
                    placeholder="Ex.: AC-INT1, Itajai, SP..."
                  />
                </label>
                <label style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
                  <input type="checkbox" checked={somenteItensSemDestino} onChange={function(e) { setSomenteItensSemDestino(e.target.checked); }} />
                  <span>Mostrar só as sem destino ({qtdItensSemDestino})</span>
                </label>
              </div>
              {buscandoDb ? (
                <div className="sim-alert info" style={{ marginBottom: 12 }}>Buscando "{buscaItens}" direto no banco...</div>
              ) : null}
              {erroBuscaDb ? (
                <div className="sim-alert error" style={{ marginBottom: 12 }}>Erro na busca: {erroBuscaDb}</div>
              ) : null}
              {resultadoBuscaDb !== null && !buscandoDb ? (
                <div className="empty-note" style={{ marginBottom: 12 }}>
                  ✓ Resultado vindo direto do banco ({resultadoBuscaDb.length.toLocaleString('pt-BR')} item(ns) encontrados para "{buscaItens}") — não é limitado à amostra da tela.
                </div>
              ) : null}
              {resultadoBuscaDb === null && itensCarregamentoParcial ? (
                <div className="empty-note" style={{ marginBottom: 12 }}>
                  Sem busca ativa: a lista abaixo mostra a amostra de {itensSelecionada.length.toLocaleString('pt-BR')} itens carregada na tela, não os {qtdItensExibicao.toLocaleString('pt-BR')} do banco. Digite acima pra buscar no banco inteiro.
                </div>
              ) : null}

              <div className="sim-actions" style={{ marginBottom: 12 }}>
                <button
                  className="sim-tab"
                  type="button"
                  onClick={function() { setFiltroItens('COTACAO'); }}
                  style={filtroItens === 'COTACAO' ? { background: '#dbeafe', color: '#1d4ed8', borderColor: '#93c5fd' } : null}
                >
                  Cotações/Faixas ({resumoItens.cotacoes})
                </button>
                <button
                  className="sim-tab"
                  type="button"
                  onClick={function() { setFiltroItens('ROTA'); }}
                  style={filtroItens === 'ROTA' ? { background: '#dbeafe', color: '#1d4ed8', borderColor: '#93c5fd' } : null}
                >
                  Rotas ({resumoItens.rotas})
                </button>
                <button
                  className="sim-tab"
                  type="button"
                  onClick={function() { setFiltroItens('TODOS'); }}
                  style={filtroItens === 'TODOS' ? { background: '#dbeafe', color: '#1d4ed8', borderColor: '#93c5fd' } : null}
                >
                  Todos ({qtdItensExibicao.toLocaleString('pt-BR')})
                </button>
                {temItensSalvos ? (
                  <button
                    className="sim-tab"
                    type="button"
                    onClick={apagarItensImportados}
                    disabled={salvando}
                    style={{ color: '#dc2626', borderColor: '#fecaca' }}
                  >
                    Apagar tabela importada ({qtdItensExibicao.toLocaleString('pt-BR')})
                  </button>
                ) : null}
              </div>

              <div className="sim-analise-tabela-wrap">
                <table className="sim-analise-tabela">
                  <thead>
                    <tr>
                      <th>Tipo</th>
                      <th>Origem</th>
                      <th>Destino</th>
                      <th>Faixa/Rota</th>
                      <th>Peso inicial</th>
                      <th>Peso final</th>
                      <th>Taxa</th>
                      <th>% NF</th>
                      <th>ADV %</th>
                      <th>Excedente</th>
                      <th>Prazo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {itensFiltrados.slice(0, 120).map(function(item) {
                      var cotacaoResolvida = cotacaoResolvidaDaRota(item);
                      // Rota usa a taxa/percentual/etc da COTAÇÃO/FAIXA vinculada pelo
                      // mesmo nome (ex.: "RJ"), já que a linha técnica não tem preço próprio.
                      var itemExibicao = cotacaoResolvida || item;
                      return (
                        <tr key={item.id} style={itemSemDestino(item) ? { background: '#fff3cd' } : undefined}>
                          <td>
                            <strong>{labelTipoItem(item)}</strong>
                            {getTipoItem(item) === 'ROTA' ? (
                              <div style={{ fontSize: 11, color: '#64748b' }}>
                                {cotacaoResolvida ? 'usa cotação: ' + (item.observacao || '-') : 'linha técnica — sem cotação vinculada'}
                              </div>
                            ) : null}
                          </td>
                          <td>{origemItem(item)}</td>
                          <td>{destinoItem(item)}</td>
                          <td>{getTipoItem(item) === 'ROTA' ? (item.observacao || item.faixa_peso || '-') : (item.faixa_peso || '-')}</td>
                          <td>{Number(itemExibicao.peso_inicial || 0).toLocaleString('pt-BR')}</td>
                          <td>{Number(itemExibicao.peso_final || 0).toLocaleString('pt-BR')}</td>
                          <td>{formatMoney(itemExibicao.taxa_aplicada)}</td>
                          <td>{(Number(itemExibicao.frete_percentual || 0) * 100).toFixed(2)}%</td>
                          <td>{(Number(itemExibicao.advalorem || 0) * 100).toFixed(2)}%</td>
                          <td>{Number(itemExibicao.excesso_kg || 0) > 0 || Number(itemExibicao.valor_excedente || 0) > 0 ? (
                            <span>{Number(itemExibicao.excesso_kg || 0).toLocaleString('pt-BR')} kg · {formatMoney(itemExibicao.valor_excedente)}</span>
                          ) : '-'}</td>
                          <td>{item.prazo || '-'}</td>
                        </tr>
                      );
                    })}
                    {!itensFiltrados.length ? <tr><td colSpan="11">Nenhum item encontrado para este filtro.</td></tr> : null}
                  </tbody>
                </table>
              </div>
              {itensFiltrados.length > 120 || itensCarregamentoParcial ? (
                <div className="empty-note">
                  Mostrando {Math.min(120, itensFiltrados.length).toLocaleString('pt-BR')} de {itensFiltrados.length.toLocaleString('pt-BR')} itens na amostra carregada.
                  Total no banco: {qtdItensExibicao.toLocaleString('pt-BR')}.
                </div>
              ) : null}
            </div>
          ) : null}

          {/* ABA: RODADAS */}
          {abaNegoc === 'rodadas' ? (function() {
            if (carregandoResumoCompleto) {
              return <div className="sim-alert info">Carregando histórico completo das rodadas...</div>;
            }
            var historicoCompleto = getHistoricoRodadasTabela(selecionada).slice().reverse();
            var historico = historicoCompleto.filter(function(registro) {
              if (!canalLaudoRodadas || registro.tipo_registro !== 'SIMULACAO') return true;
              var canalRegistro = String(registro.canal || registro.resumo?.canal || registro.resumo?.filtros?.canal || '').toUpperCase();
              if (canalRegistro === 'B2B') canalRegistro = 'ATACADO';
              return canalRegistro === canalLaudoRodadas;
            });
            var simulacoes = historico.filter(function(r) { return r.tipo_registro === 'SIMULACAO'; });
            return (
              <div>
                <h3 style={{ margin: '0 0 12px' }}>Histórico de rodadas e análises</h3>
                <div className="sim-alert info" style={{ marginBottom: 14 }}>
                  <strong>Fluxo:</strong> disponibilize para o Simulador → salve a análise → a negociação sai do Simulador automaticamente.
                  Para rodar de novo na <em>mesma</em> proposta, clique em <strong>Simular novamente</strong>.
                  Para uma <em>nova</em> proposta do transportador, abra <strong>+ Nova rodada</strong> (isso já libera o Simulador de novo).
                  Os resultados anteriores ficam guardados para comparação.
                </div>

                <div className="sim-actions" style={{ marginBottom: 14 }}>
                  <button className="primary" type="button" onClick={handleAbrirNovaRodada} disabled={abrindoRodada}>{abrindoRodada ? 'Abrindo rodada...' : '+ Abrir próxima rodada'}</button>
                  <button className="sim-tab" type="button" onClick={function() { setAbaNegoc('importacao'); }}>Ir para importação</button>
                  <button className="sim-tab" type="button" onClick={function(event) { event.preventDefault(); event.stopPropagation(); abrirModalNovaOrigem(selecionada); }}>+ Adicionar origem</button>
                </div>

                <div className="sim-actions" style={{ marginBottom: 14, alignItems: 'center' }}>
                  <strong>Canal da análise:</strong>
                  <select value={canalLaudoRodadas} onChange={function(event) { setCanalLaudoRodadas(event.target.value); }}>
                    <option value="">Todos os canais</option>
                    <option value="B2C">B2C</option>
                    <option value="ATACADO">B2B / Atacado</option>
                  </select>
                  <small style={{ color: '#64748b' }}>O histórico e o laudo abaixo usam somente o canal escolhido.</small>
                </div>

                {simulacoes.length > 1 ? (
                  <div className="summary-strip" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', marginBottom: 14 }}>
                    {simulacoes.slice(0, 4).map(function(rodada) {
                      var ind = rodada.indicadores || {};
                      return (
                        <div className="summary-card" key={rodada.id || rodada.criado_em}>
                          <span>{rodada.rodada}ª rodada</span>
                          <strong>{formatPercent(ind.aderencia || 0)}</strong>
                          <small>Saving mês: {formatMoney(ind.saving_mes || 0)}</small>
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(300px, 380px)', gap: 16, alignItems: 'start' }}>
                  <div className="sim-card" style={{ marginBottom: 0 }}>
                    <div className="sim-parametros-header" style={{ alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                      <div style={{ flex: '1 1 240px', minWidth: 0 }}>
                        <h3 style={{ margin: 0 }}>Laudo geral das rodadas</h3>
                        <p style={{ margin: '6px 0 0', color: '#64748b' }}>
                          Analisa a evolução da negociação por rodada e mostra onde a transportadora melhorou, onde ainda perde e quais rotas, cotações, UFs e faixas precisam de ajuste.
                        </p>
                      </div>
                      <div className="sim-actions" style={{ margin: 0, flexWrap: 'wrap' }}>
                        <button
                          className={tipoLaudoRodadas === 'transportador' ? 'primary' : 'sim-tab'}
                          type="button"
                          onClick={function() { setTipoLaudoRodadas('transportador'); }}
                        >
                          Versão Transportadora
                        </button>
                        <button
                          className={tipoLaudoRodadas === 'executivo' ? 'primary' : 'sim-tab'}
                          type="button"
                          onClick={function() { setTipoLaudoRodadas('executivo'); }}
                        >
                          Versão Diretoria
                        </button>
                      </div>
                    </div>

                    <div className="sim-actions" style={{ marginTop: 12, flexWrap: 'wrap' }}>
                      <button className="primary" type="button" onClick={function() { exportarLaudoGeralRodadas('pdf'); }}>Gerar PDF</button>
                      <button className="sim-tab" type="button" onClick={function() { exportarLaudoGeralRodadas('html'); }}>Exportar HTML</button>
                      <button className="sim-tab" type="button" onClick={function() { exportarLaudoGeralRodadas('excel'); }}>Baixar Excel</button>
                      <button className="sim-tab" type="button" onClick={function() { exportarLaudoGeralRodadas('texto'); }}>Baixar laudo (.txt)</button>
                      <button className="sim-tab" type="button" onClick={function() { exportarLaudoGeralRodadas('email'); }}>Baixar e-mail (.txt)</button>
                    </div>

                    {simulacoes.length < 2 ? (
                      <div className="sim-alert info" style={{ marginTop: 12 }}>
                        Para uma análise completa de evolução, o ideal é ter pelo menos duas simulações salvas. Com uma única simulação, o laudo mostra o diagnóstico atual sem comparação entre rodadas.
                      </div>
                    ) : null}

                    <div style={{ marginTop: 14 }}>
                      <LaudoRodadasErrorBoundary key={(selecionada?.id || 'sem-tabela') + '-' + tipoLaudoRodadas}>
                        <LaudoRodadasNegociacaoTemplate
                          tipo={tipoLaudoRodadas}
                          tabela={selecionada}
                          canal={canalLaudoRodadas}
                          onFeedback={feedbackLaudo}
                        />
                      </LaudoRodadasErrorBoundary>
                    </div>
                  </div>

                  <aside
                    className="sim-card"
                    style={{ position: 'sticky', top: 12, maxHeight: 'calc(100vh - 24px)', overflow: 'auto', marginBottom: 0 }}
                  >
                    <h3 style={{ margin: '0 0 8px' }}>Histórico de rodadas</h3>
                    <p style={{ margin: '0 0 12px', color: '#64748b', fontSize: 13 }}>
                      Importações e simulações salvas desta negociação.
                    </p>
                    <div className="sim-analise-tabela-wrap">
                      <table className="sim-analise-tabela">
                        <thead>
                          <tr>
                            <th>Rodada</th>
                            <th>Tipo</th>
                            <th>Canal</th>
                            <th>Data</th>
                            <th>Aderência</th>
                            <th>% atual</th>
                            <th>% tabela</th>
                            <th>Saving</th>
                            <th>Obs.</th>
                          </tr>
                        </thead>
                        <tbody>
                          {historico.map(function(rodada, idx) {
                            var ind = rodada.indicadores || {};
                            var imp = rodada.itens_importados || {};
                            var salvos = rodada.itens_salvos_apos_importacao || {};
                            var isSim = rodada.tipo_registro === 'SIMULACAO';
                            return (
                              <tr key={rodada.id || rodada.criado_em || idx}>
                                <td>
                                  <strong>{rodada.rodada || '-' }ª</strong>
                                  <br />
                                  <button
                                    className="sim-tab"
                                    type="button"
                                    disabled={salvando}
                                    onClick={function(event) {
                                      event.preventDefault();
                                      event.stopPropagation();
                                      handleExcluirRodadaCompleta(rodada);
                                    }}
                                    style={{ marginTop: 6, color: '#dc2626', borderColor: '#fecaca', fontSize: 11 }}
                                  >
                                    Apagar
                                  </button>
                                </td>
                                <td style={{ fontSize: 11 }}>
                                  {isSim ? 'SIM' : 'IMP'}
                                  {isSim ? <><br /><BotaoAbrirSimulacaoSalva tabela={selecionada} registro={rodada} compacto /></> : null}
                                </td>
                                <td style={{ fontSize: 11 }}>{isSim ? (rodada.canal || rodada.resumo?.canal || rodada.resumo?.filtros?.canal || '-') : '-'}</td>
                                <td style={{ fontSize: 11 }}>{formatDateBR(rodada.criado_em)}</td>
                                <td style={{ fontSize: 11 }}>{isSim ? formatPercent(ind.aderencia || 0) : '-'}</td>
                                <td style={{ fontSize: 11 }}>{isSim ? formatPercent(ind.percentual_frete_realizado || 0) : '-'}</td>
                                <td style={{ fontSize: 11 }}>{isSim ? formatPercent(ind.percentual_frete_simulado || 0) : '-'}</td>
                                <td style={{ fontSize: 11 }}>{isSim ? formatMoney(ind.saving_mes || 0) : <span>{imp.rotas || 0}r · {imp.cotacoes || 0}f<br /><small>{salvos.rotas || 0}r · {salvos.cotacoes || 0}f</small></span>}</td>
                                <td style={{ fontSize: 11, color: '#475569', maxWidth: 120 }}>{rodada.observacao || rodada.origem_importacao || rodada.modo_substituicao || '-'}</td>
                              </tr>
                            );
                          })}
                          {!historico.length ? <tr><td colSpan="9">Nenhuma rodada registrada ainda.</td></tr> : null}
                        </tbody>
                      </table>
                    </div>
                  </aside>
                </div>
              </div>
            );
          })() : null}

        </section>
      ) : null}
      </>
      )}

      {laudoSalvoAberto ? (
        <div
          className="modal-overlay"
          onClick={function() { setLaudoSalvoAberto(null); }}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15,23,42,0.72)',
            zIndex: 9999,
            overflow: 'auto',
            padding: 24,
          }}
        >
          <div onClick={function(event) { event.stopPropagation(); }} style={{ maxWidth: 1060, margin: '54px auto 0', display: 'grid', gap: 12 }}>
            <div
              className="laudo-print-actions"
              style={{
                position: 'fixed',
                top: 12,
                right: 24,
                zIndex: 10000,
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 8,
                flexWrap: 'wrap',
                padding: 8,
                background: 'rgba(255,255,255,0.96)',
                border: '1px solid #cbd5e1',
                borderRadius: 8,
                boxShadow: '0 12px 28px rgba(15,23,42,0.18)',
              }}
            >
              <button className="sim-tab" type="button" onClick={function() { copiarTextoLaudoSalvo(laudoSalvoAberto.dados?.relatorioTexto || laudoSalvoAberto.dados?.laudoCompleto, 'Relatorio'); }}>
                Copiar relatório
              </button>
              <button className="sim-tab" type="button" onClick={function() { copiarTextoLaudoSalvo(laudoSalvoAberto.dados?.assunto, 'Assunto'); }}>
                Copiar assunto
              </button>
              <button className="sim-tab" type="button" onClick={function() { copiarTextoLaudoSalvo(laudoSalvoAberto.dados?.corpoEmail, 'Corpo do e-mail'); }}>
                Copiar corpo
              </button>
              <button className="sim-tab" type="button" onClick={function() { copiarTextoLaudoSalvo(laudoSalvoAberto.dados?.laudoCompleto, 'Laudo completo'); }}>
                Copiar e-mail completo
              </button>
              <button className="sim-tab" type="button" onClick={baixarLaudoSalvoHtml}>
                Baixar HTML editável
              </button>
              <button className="sim-tab" type="button" onClick={imprimirLaudoSalvoIsolado}>
                Gerar PDF
              </button>
              <button className="sim-tab" type="button" onClick={function() { setLaudoSalvoAberto(null); }}>
                Fechar
              </button>
            </div>

            {laudoSalvoAberto.tipo === 'gerencial'
              ? <LaudoGerencialReajuste resultado={laudoSalvoAberto.dados} contexto={laudoSalvoAberto.contexto} />
              : <LaudoNegociacaoTemplate tipo={laudoSalvoAberto.tipo} dados={laudoSalvoAberto.dados} />}

          </div>
        </div>
      ) : null}

      {/* MODAL DUPLICAR COM NOVA ORIGEM IBGE */}
      {renderModalPortal(modalDuplicarIbge ? (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 100000, display: 'grid', placeItems: 'center', padding: 20 }}
          onMouseDown={function(e) { if (e.target === e.currentTarget) setModalDuplicarIbge(null); }}
        >
          <div className="sim-card" style={{ width: '100%', maxWidth: 440, padding: 24 }}>
            <h3 style={{ margin: '0 0 4px' }}>Duplicar negociação com nova origem</h3>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: '#64748b' }}>
              Copiando tabela de <strong>{modalDuplicarIbge.tabela.transportadora}</strong>
              {modalDuplicarIbge.tabela.origem ? ' · ' + modalDuplicarIbge.tabela.origem : ''}.
              Todos os itens terão a nova cidade, UF e IBGE origem.
            </p>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Nova origem (cidade)</label>
            <CampoOrigemMunicipio
              value={novaOrigemDuplicar.cidade}
              uf={novaOrigemDuplicar.uf}
              onTexto={function(v) { setNovaOrigemDuplicar(function(p) { return Object.assign({}, p, { cidade: v, ibge: '' }); }); }}
              onSelect={function(sel) { setNovaOrigemDuplicar({ cidade: sel.cidade, uf: sel.uf, ibge: sel.ibge }); }}
              placeholder="Ex.: Serra"
            />
            {novaOrigemDuplicar.ibge ? (
              <div style={{ marginTop: 8, fontSize: 12, color: '#14733b' }}>
                ✔ {novaOrigemDuplicar.cidade}/{novaOrigemDuplicar.uf} · IBGE {novaOrigemDuplicar.ibge}
              </div>
            ) : null}
            {erro ? <div className="sim-alert error" style={{ marginTop: 10 }}>{erro}</div> : null}
            <div style={{ display: 'flex', gap: 8, marginTop: 20 }}>
              <button className="primary" type="button" disabled={!novaOrigemDuplicar.ibge || salvandoGestao} onClick={confirmarDuplicarIbge}>
                {salvandoGestao ? 'Duplicando...' : 'Duplicar'}
              </button>
              <button className="sim-tab" type="button" onClick={function() { setModalDuplicarIbge(null); }}>Cancelar</button>
            </div>
          </div>
        </div>
      ) : null)}

      {/* MODAL NOVA ORIGEM */}
      {renderModalPortal(modalNovaOrigem ? (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 100000, display: 'grid', placeItems: 'center', padding: 20 }}
          onMouseDown={function(event) {
            if (event.target !== event.currentTarget) return;
            if (Date.now() - modalNovaOrigemAbertoEm.current < 400) return;
            fecharModalNovaOrigem();
          }}
        >
          <div
            className="sim-card"
            style={{ width: 'min(760px,100%)', maxHeight: '90vh', overflow: 'auto' }}
            onMouseDown={function(event) { event.stopPropagation(); }}
          >
            <h2>Adicionar origem na negociação</h2>
            <p>
              Transportadora: <strong>{modalNovaOrigem.transportadora}</strong>. A nova origem será criada como uma negociação separada da mesma transportadora, mantendo o histórico por origem e rodada.
            </p>
            {erro ? <div className="sim-alert error" style={{ marginTop: 12 }}>{erro}</div> : null}
            <div className="sim-form-grid sim-grid-3" style={{ marginTop: 12 }}>
              <label>Origem
                <CampoOrigemMunicipio
                  value={novaOrigem.origem}
                  uf={novaOrigem.uf_origem}
                  placeholder="Ex: Joinville"
                  onTexto={function(texto) { setNovaOrigem(function(p) { return Object.assign({}, p, { origem: texto }); }); }}
                  onSelect={function(m) { setNovaOrigem(function(p) { return Object.assign({}, p, { origem: m.cidade, uf_origem: m.uf || p.uf_origem }); }); }}
                />
              </label>
              <label>UF origem
                <select value={novaOrigem.uf_origem} onChange={function(e) { setNovaOrigem(function(p) { return Object.assign({}, p, { uf_origem: e.target.value }); }); }}>
                  {UF_OPTIONS.map(function(uf) { return <option key={uf} value={uf}>{uf || 'Selecione'}</option>; })}
                </select>
              </label>
              <label>UF destino padrão
                <select value={novaOrigem.uf_destino} onChange={function(e) { setNovaOrigem(function(p) { return Object.assign({}, p, { uf_destino: e.target.value }); }); }}>
                  {UF_OPTIONS.map(function(uf) { return <option key={uf} value={uf}>{uf || 'Todas'}</option>; })}
                </select>
              </label>
            </div>
            <div className="sim-form-grid sim-grid-2" style={{ marginTop: 12 }}>
              <label>Descrição
                <input value={novaOrigem.descricao} onChange={function(e) { setNovaOrigem(function(p) { return Object.assign({}, p, { descricao: e.target.value }); }); }} placeholder="Ex: Brasil Web - Joinville/SC" />
              </label>
              <label>Observação
                <input value={novaOrigem.observacao} onChange={function(e) { setNovaOrigem(function(p) { return Object.assign({}, p, { observacao: e.target.value }); }); }} placeholder="Motivo da nova origem" />
              </label>
            </div>
            <div className="sim-actions" style={{ marginTop: 12 }}>
              <label className="sim-flag">
                <input type="checkbox" checked={novaOrigem.copiar_generalidades} onChange={function(e) { setNovaOrigem(function(p) { return Object.assign({}, p, { copiar_generalidades: e.target.checked }); }); }} />
                Copiar generalidades da origem atual
              </label>
              <label className="sim-flag">
                <input type="checkbox" checked={novaOrigem.incluir_simulacao} onChange={function(e) { setNovaOrigem(function(p) { return Object.assign({}, p, { incluir_simulacao: e.target.checked }); }); }} />
                Deixar marcada para simulação
              </label>
            </div>
            <div className="sim-alert info" style={{ marginTop: 12 }}>
              Depois de criar, a tela abrirá a nova origem na aba Importação para você subir a proposta da Rodada 1.
            </div>
            <div className="sim-actions" style={{ marginTop: 14 }}>
              <button className="primary" type="button" onClick={confirmarNovaOrigem} disabled={salvando}>{salvando ? 'Criando...' : 'Criar origem'}</button>
              <button className="sim-tab" type="button" onClick={fecharModalNovaOrigem}>Cancelar</button>
            </div>
          </div>
        </div>
      ) : null)}

      {renderModalPortal(laudoTransportadora ? (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 100000, display: 'grid', placeItems: 'center', padding: 20 }}
          onClick={function() { setLaudoTransportadora(null); }}
        >
          <div
            className="sim-card"
            style={{ width: 'min(960px,100%)', maxHeight: '92vh', overflow: 'auto' }}
            onClick={function(event) { event.stopPropagation(); }}
          >
            <div className="laudo-consolidado-toolbar sim-actions" style={{ justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 12 }}>
              <div>
                <h2 style={{ margin: 0 }}>Laudo consolidado</h2>
                <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: 13 }}>
                  {laudoTransportadora.transportadora}
                </p>
              </div>
              <div className="sim-actions" style={{ margin: 0, flexWrap: 'wrap' }}>
                <button
                  className={tipoLaudoConsolidado === LAUDO_AUDIENCE.TRANSPORTADORA ? 'primary' : 'sim-tab'}
                  type="button"
                  onClick={function() { setTipoLaudoConsolidado(LAUDO_AUDIENCE.TRANSPORTADORA); }}
                >
                  Versão Transportadora
                </button>
                <button
                  className={tipoLaudoConsolidado === LAUDO_AUDIENCE.DIRETORIA ? 'primary' : 'sim-tab'}
                  type="button"
                  onClick={function() { setTipoLaudoConsolidado(LAUDO_AUDIENCE.DIRETORIA); }}
                >
                  Versão Diretoria
                </button>
              </div>
            </div>
            <div className="laudo-consolidado-toolbar sim-actions" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <label className="sim-tab" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', margin: 0 }}>
                <input
                  type="checkbox"
                  checked={exibirFaturamentoGanhoConsolidado}
                  onChange={function(event) { setExibirFaturamentoGanhoConsolidado(event.target.checked); }}
                />
                Exibir faturamento ganho (proposta)
              </label>
              <button className="sim-tab" type="button" onClick={function() { exportarLaudoTransportadoraConsolidado('pdf'); }}>Gerar PDF</button>
              <button className="sim-tab" type="button" onClick={function() { exportarLaudoTransportadoraConsolidado('html'); }}>Exportar HTML</button>
              <button className="sim-tab" type="button" onClick={function() { exportarLaudoTransportadoraConsolidado('texto'); }}>Baixar laudo (.txt)</button>
              <button className="sim-tab" type="button" onClick={function() { exportarLaudoTransportadoraConsolidado('email'); }}>Baixar e-mail (.txt)</button>
              <button className="sim-tab" type="button" onClick={exportarExcelLaudoTransportadoraConsolidado}>Exportar Excel (ajuste por rota)</button>
              <button className="sim-tab" type="button" onClick={exportarEmlLaudoTransportadoraConsolidado}>Baixar e-mail (.eml)</button>
              <LaudoEmailAcoes laudo={obterLaudoConsolidadoAtual()} onFeedback={feedbackLaudo} compact />
              <button className="sim-tab" type="button" onClick={function() { setLaudoTransportadora(null); }}>Fechar</button>
            </div>
            <div data-laudo-consolidado="1">
              <LaudoTransportadoraConsolidadoTemplate
                key={tipoLaudoConsolidado + '-' + (exibirFaturamentoGanhoConsolidado ? '1' : '0')}
                laudo={laudoTransportadora}
                audience={tipoLaudoConsolidado}
                exibirFaturamentoGanho={exibirFaturamentoGanhoConsolidado}
              />
            </div>
          </div>
        </div>
      ) : null)}

      {/* MODAL APROVAÇÃO */}
      {renderModalPortal(modalDestinoOficial ? (
        <PublicacaoOficialModal
          tabela={modalDestinoOficial.tabela}
          titulo={modalDestinoOficial.titulo}
          onCancelar={function() { fecharDestinoOficial(null); }}
          onConfirmar={function(resultado) { fecharDestinoOficial(resultado); }}
        />
      ) : null)}
      {renderModalPortal(modalAprovacao ? (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 100000, display: 'grid', placeItems: 'center', padding: 20 }}
          onClick={function() { setModalAprovacao(null); }}
        >
          <div
            className="sim-card"
            style={{ width: 'min(720px,100%)', maxHeight: '90vh', overflow: 'auto' }}
            onClick={function(event) { event.stopPropagation(); }}
          >
            <h2>
              {aprovacao.modo === 'publicar' ? 'Publicar na base oficial' : aprovacao.modo === 'aprovar_gestor' ? 'Aprovar como gestor' : 'Enviar para aprovação do gestor'}
            </h2>
            <p>
              Transportadora <strong>{modalAprovacao.transportadora}</strong> · Tipo: <strong>{getTipoNegociacaoLabel(getTipoNegociacaoTabela(modalAprovacao))}</strong>.
              {aprovacao.modo === 'publicar'
                ? ' Esta negociação já foi aprovada pelo gestor e pode ser promovida para a base oficial.'
                : ' A negociação não irá direto para a base oficial — o gestor precisa aprovar antes da publicação.'}
            </p>
            <div className="sim-form-grid sim-grid-2" style={{ marginBottom: 12 }}>
              <label>CNPJ da transportadora <strong style={{ color: '#b91c1c' }}>*</strong>
                <input
                  value={aprovacao.cnpj_transportadora}
                  onChange={function(e) { setAprovacao(function(p) { return Object.assign({}, p, { cnpj_transportadora: e.target.value }); }); }}
                  placeholder="00.000.000/0000-00"
                  required
                />
              </label>
              <label>Raiz usada nos vínculos
                <input value={obterRaizCnpj(aprovacao.cnpj_transportadora)} readOnly placeholder="00000000" />
              </label>
            </div>
            <div className="sim-form-grid sim-grid-2">
              <label>Data início de vigência
                <input type="date" value={aprovacao.data_inicio_vigencia} onChange={function(e) { setAprovacao(function(p) { return Object.assign({}, p, { data_inicio_vigencia: e.target.value }); }); }} />
              </label>
              <label className="sim-flag" style={{ justifyContent: 'end' }}>
                <input type="checkbox" checked={aprovacao.substituir_tabela_anterior} onChange={function(e) { setAprovacao(function(p) { return Object.assign({}, p, { substituir_tabela_anterior: e.target.checked }); }); }} />
                Substitui tabela anterior
              </label>
            </div>
            <div className="sim-form-grid sim-grid-2" style={{ marginTop: 12 }}>
              <label>Usuario aprovador
                <input value={aprovacao.usuario_aprovacao} onChange={function(e) { setAprovacao(function(p) { return Object.assign({}, p, { usuario_aprovacao: e.target.value }); }); }} placeholder="Nome ou e-mail" />
              </label>
              {aprovacao.modo === 'publicar' ? (
                <label className="sim-flag" style={{ justifyContent: 'end' }}>
                  <input type="checkbox" checked readOnly />
                  Publicação na base oficial autorizada
                </label>
              ) : (
                <label className="sim-flag" style={{ justifyContent: 'end', color: '#64748b' }}>
                  Publicação bloqueada até aprovação do gestor
                </label>
              )}
            </div>
            {aprovacao.modo === 'publicar' ? (
              <div className="sim-alert info" style={{ marginTop: 12 }}>
                Ao confirmar, abre a tela de publicação para escolher a transportadora, a origem de destino e se a tabela substitui a atual a partir da vigência ou entra como nova aba. Nada vai para a base oficial sem destino definido.
              </div>
            ) : null}
            <label style={{ marginTop: 12 }}>Observacao da aprovacao
              <textarea value={aprovacao.observacao_aprovacao} onChange={function(e) { setAprovacao(function(p) { return Object.assign({}, p, { observacao_aprovacao: e.target.value }); }); }} placeholder="Observacao complementar..." style={{ minHeight: 70 }} />
            </label>
            <label style={{ marginTop: 12 }}>Justificativa
              <textarea value={aprovacao.justificativa_aprovacao} onChange={function(e) { setAprovacao(function(p) { return Object.assign({}, p, { justificativa_aprovacao: e.target.value }); }); }} placeholder="Explique o motivo da aprovação..." style={{ minHeight: 100 }} />
            </label>
            <div className="sim-actions" style={{ marginTop: 14 }}>
              <button className="primary" type="button" onClick={confirmarAprovacao} disabled={salvando}>
                {salvando ? 'Processando...' : aprovacao.modo === 'publicar' ? 'Publicar na base oficial' : aprovacao.modo === 'aprovar_gestor' ? 'Aprovar como gestor' : 'Enviar para aprovação do gestor'}
              </button>
              <button className="sim-tab" type="button" onClick={function() { setModalAprovacao(null); }}>Cancelar</button>
            </div>
          </div>
        </div>
      ) : null)}
    </div>
  );
}
