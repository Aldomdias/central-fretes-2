import { linhasCbsIbs } from '../utils/reformaColunas.js';
import ReformaAuditoriaPainel from '../components/reforma/ReformaAuditoriaPainel';
import { medirProcesso } from '../services/telemetriaService';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { carregarRespostasEntregaFatura, salvarPendenciasEntrega, urlAnexoEntrega, urlPortalEntrega, validarRespostaEntrega } from '../services/entregaPortalService';
import ValidacaoAutomaticaDevolutivas from '../components/ValidacaoAutomaticaDevolutivas';
import { carregarDivergenciasFatura, ctesCobrancaAcima, descontoValidoDivergencia, salvarDivergenciasFatura, validarRespostaDivergencia } from '../services/divergenciaPortalService';
import { buscarPesosTrackingPorChaves } from '../services/realizadoTrackingEnrichment';
import { buscarChavesNfeTracking, buscarStatusEntregaCtes, chaveEntregaRegistro, ROTULO_ENTREGA, STATUS_ENTREGA } from '../services/auditoriaEntregaCteService';
import BaseCtesStatus from '../components/BaseCtesStatus';
import AmdProcessingOverlay from '../components/AmdProcessingOverlay';
import ModalEnviarProtocoloFinanceiro from '../components/ModalEnviarProtocoloFinanceiro';
import DadosBancariosTransportadoras from '../components/DadosBancariosTransportadoras';
import VincularPagamentosSap from '../components/VincularPagamentosSap';
import DesfazerVinculosSap from '../components/DesfazerVinculosSap';
import BaixaEntregaFatura, { BaixaEntregaAprovacaoGestao } from '../components/BaixaEntregaFatura';
import { listarRetiradasDaFatura, MOTIVOS_RETIRADA_CTE, registrarAguardandoNovaFatura, registrarRetiradaCtes } from '../services/baixaEntregaService';
import RespostasCteSemNfFatura from '../components/RespostasCteSemNfFatura';
import { carregarSessao, usuarioEhGestorAuditoria } from '../utils/authLocal';
import { montarCorpoEmailLaudo, montarEml, slugArquivoEmail } from '../utils/emailLaudoTransportador';
import { obterRaizCnpj, raizCnpjValida } from '../utils/cnpj';
import { importarRelatorioSap } from '../services/importacaoSapCore';
import { lerCteXml } from '../utils/cteXml';
import { registrarImportacao } from '../services/importacoesStatusService';
import {
  atualizarStatusJornada,
  buscarJornadaPorIdentificadores,
  registrarLaudoGerado,
  RESULTADOS_RETORNO_TRANSPORTADORA,
  STATUS_OPERACIONAL,
  JORNADA_COR,
} from '../services/auditoriaCteJornadaService';
import {
  agruparDetalhesVerum,
  analisarLayoutVerum,
  chaveFatura,
  detalhesDaFatura,
  parseDetalheFaturaVerum,
  parseFaturaVerum,
  lerOmsInvoiceId,
  camposDaReimportacao,
  faturaJaTratada,
  planejarCtesReimportacao,
} from '../utils/auditoriaFretesImport';
import { omsInvoiceIdValido } from '../utils/omsEnvioPuro';
import { STATUS_LIBERADAS_OMS, aptidaoEnvioSap } from '../utils/diagnosticoFaturas';
import { carregarResumoCtesFaturas } from '../services/diagnosticoFaturasService';
import OmsCtesFaltantesPanel from '../components/OmsCtesFaltantesPanel';
import { guardarXmlsOriginais, montarRegistroXml } from '../services/cteXmlOriginalService';
import { importarIdsOmsDaPlanilha, resumirImportacaoIds } from '../services/omsIdFaturasService';
import { ROTULO_ENVIO_OMS, STATUS_LIBERADOS_AMD, atualizarEnvioOms, estadoEnvioOms, faturasComMesmoCte, listarEnviosOms, liberarFaturaNoOms, liberarNoOmsAposAprovacao } from '../services/omsFaturasEnvioService';
import { paradaNaFilaSap } from '../utils/omsEnvioPuro';
import AlertaBloqueioOms from '../components/AlertaBloqueioOms';
import { explicarTravasOms } from '../utils/omsEnvioPuro';
import { getSupabaseClient as getSupabaseOms } from '../lib/supabaseClient';
import {
  buscarDetalhesFaturasPorCtesSupabase,
  carregarDetalhesFaturaSupabase,
  limparDetalhesFaturaSupabase,
  salvarDetalhesFaturaSupabase,
  salvarFaturaSupabase,
} from '../services/lotacaoSupabaseService';
import {
  BOLETO_STATUS,
  ENCERRADOS,
  FATURA_STATUS,
  SOLICITACAO_FINANCEIRA_TIPOS,
  calcularDashboard,
  conciliarPagamentos,
  diasAte,
  faixaVencimento,
  isoDate,
  montarArquivoDoccobEdi,
  montarLinhasDoccob,
  montarNomeDoccob,
  normalizarChaveCte,
  statusSla,
} from '../utils/auditoriaFretesDomain';
import {
  atualizarFaturaAuditoria,
  salvarReferenciaSapFatura,
  atenderSolicitacaoFinanceira,
  buscarReferenciaCtes,
  importarCteXmlNaBase,
  corrigirBaseCtesPeloTracking,
  buscarResumoOrigensFaturas,
  carregarPlataformaAuditoria,
  carregarPlataformaAuditoriaFinanceiro,
  criarProtocoloFinanceiro,
  fecharLoteProtocolos,
  registrarDevolutivaProtocolo,
  criarSolicitacaoFinanceira,
  buscarFaturasExistentesPorNumero,
  chaveFaturaPorCnpj,
  listarFaturasExcluidas,
  detectarCanaisFaturas,
  reauditarFatura,
  vincularChavesDetalhesPorNumero,
  excluirFaturasAuditoria,
  registrarDoccob,
  restaurarDemonstracaoAuditoria,
  salvarBoletoFinanceiro,
  salvarCarteiraAuditoria,
  salvarPagamentosFinanceiros,
  reaplicarPagamentosNasFaturas,
  atualizarStatusFaturasPagasEmLote,
  vincularNovaFatura,
  registrarHistoricoCarteiraAuditoria,
  listarHistoricoCarteiraAuditoria,
  listarDecisoesGestao,
  gerarLinkConfirmacaoFatura,
  registrarNumerosLaudoConfirmacao,
  atribuirAuditorEmLote,
  carregarMapaNomeOficialPorRaizCnpj,
  corrigirNomesFaturasPorCnpj,
} from '../services/auditoriaFretesService';
import {
  buscarCtesPorIdentificadores,
  buscarResultadosAuditoriaPorIdentificadores,
  processarCtesPorChave,
  enriquecerCtesComFaturas,
  invalidarCacheBaseFreteAuditoriaCte,
  buscarResultadoAuditoriaPorChave,
} from '../services/auditoriaCteProcessamentoService';
import {
  AUDITORIA_MAX_CTES_EXECUCAO,
  AUDITORIA_MAX_FATURAS_BLOCO,
  AUDITORIA_MAX_FATURAS_LOTE,
  pausaAuditoria,
  processarEmBlocosLimitados,
} from '../utils/auditoriaLimites';
import { salvarRecorteCarregadoAuditoria } from '../services/auditoriaService';
import { listarUsuariosSupabase } from '../services/usuariosSupabaseService';
import { getSupabaseClient } from '../lib/supabaseClient';
import { carregarVinculosTransportadoras, criarMapaVinculosTransportadoras, aplicarVinculoTransportadora, salvarVinculosTransportadoras } from '../services/vinculosTransportadorasService';
import { buscarTrackingPorChaveNfeManual } from '../services/trackingSupabaseService';
import { consultarMunicipiosIbge } from '../services/ibgeService';
import { listarProtocolosComDesconto } from '../services/descontosObtidosService';
import { salvarDemanda } from '../services/auditoriaDemandasService';
import { autorizarPelaGestao, normalizarCanalAutorizacao, carregarDecisoesPorChave, carregarSaldosAutorizadosPorChave, enviarAnexosAutorizacao, enviarParaAutorizacao, enviarParaSuprimentos } from '../services/transporteAutorizacoesService';
import AnaliseFreteTabela from '../components/AnaliseFreteTabela';
import ProdutividadeDiaFaturas from '../components/ProdutividadeDiaFaturas';
import MeuPainelAuditor from '../components/MeuPainelAuditor';
import DiagnosticoFaturasPainel from '../components/DiagnosticoFaturasPainel';
import { carregarPartidasCtes } from '../services/diagnosticoFaturasService';
import BoletoDaFatura from '../components/BoletoDaFatura';
import BoletosPendentesPainel from '../components/BoletosPendentesPainel';
import RoboAuditoriaPainel from '../components/RoboAuditoriaPainel';
import LancamentosRoboFatura from '../components/LancamentosRoboFatura';
import CampoCidadeIbge from '../components/CampoCidadeIbge';
import { urlBaseApp } from '../utils/urlBaseApp';
import { enviarLaudoPorEmail } from '../services/laudoEmailService';
import { ctesSemNfDe, listarFilaAuditorRobo, listarRoboTransportadoras, normNome, ROBO_ENVIO_DIRETO_POR, ROBO_SEM_NF_POR, STATUS_ROBO_AUDITA } from '../services/auditorRoboService';
import { parseDetalhesCalculoAuditoria, numeroFlexAuditoria, numeroValorNfAuditoria, numeroPesoAuditoria, montarCorrecoesCalculoFatura, escolherMaiorPeso } from '../utils/correcoesCalculoFatura';
import { conferirNfseLancada, ehLinhaNfse } from '../utils/nfseFatura';
import { listarLancamentosComFatura } from '../services/robosLancamentosService';
import { normalizarNumeroFatura } from '../utils/robos/historicoLancamentos';
import { TIPOS_AJUSTE_TABELA } from '../components/ModalChamadoAmdTabela';

// Abre o detalhe completo de uma fatura por cima da tela atual (sem navegar): carrega a plataforma
// sob demanda e usa o mesmo FaturaDetalhe da aba Faturas. Fechar volta para a tela de origem.
export function FaturaDetalheModal({ faturaId, onClose }) {
  const [estado, setEstado] = useState(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    let ativo = true;
    carregarPlataformaAuditoria().then((r) => { if (ativo) setEstado(r); }).catch((e) => { if (ativo) setErro(e.message || String(e)); });
    return () => { ativo = false; };
  }, []);
  const fatura = estado?.faturas?.find((f) => String(f.id) === String(faturaId));
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 3000, overflow: 'auto', background: '#eef3f9', padding: 16 }}>
      {!estado && !erro && <div className="panel-card">Carregando a fatura...</div>}
      {erro && <div className="panel-card"><p className="error-text">Erro ao carregar: {erro}</p><button className="btn-secondary" onClick={onClose}>Fechar</button></div>}
      {estado && !fatura && <div className="panel-card"><p>Fatura nao encontrada.</p><button className="btn-secondary" onClick={onClose}>Fechar</button></div>}
      {estado && fatura && <FaturaDetalhe state={estado} fatura={fatura} onClose={onClose} onState={setEstado} />}
    </div>
  );
}

// Justificativa gravada quando a gestao libera uma fatura sem diferenca e nao escreve nada;
// e o texto que seguira para a Verum na integracao.
const JUSTIFICATIVA_PADRAO_SEM_DIVERGENCIA = 'Sem divergencia';

const TABS = [
  ['meu-painel', 'Meu Painel'],
  ['robo', 'Robo'],
  ['dashboard', 'Dashboard'],
  ['painel', 'Painel'],
  ['diagnostico', 'Diagnóstico'],
  ['faturas', 'Faturas'],
  ['aprovacao', 'Aprovacao da Gestao'],
  ['gestao', 'Centro de Gestores'],
  ['financeiro', 'Central Financeira'],
];
const ULTIMA_CARGA_FATURAS_KEY = 'amd_ultima_carga_faturas_v1';

function carregarUltimaCargaFaturas() {
  try { return JSON.parse(localStorage.getItem(ULTIMA_CARGA_FATURAS_KEY) || 'null'); } catch { return null; }
}

function dinheiro(valor) {
  return Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function dinheiroMaybe(v) {
  const n = Number(v);
  return Number.isFinite(n) ? dinheiro(n) : '—';
}

function numeroFmt(v, d = 0) {
  return Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function pctFmt(v) {
  const n = Number(v);
  return Number.isFinite(n) ? `${n.toFixed(2).replace('.', ',')}%` : '—';
}

function escapeHtmlAuditoria(valor) {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function detalheLinhaHtmlAuditoria(label, value) {
  return `<div class="calc-line"><span>${escapeHtmlAuditoria(label)}</span><strong>${escapeHtmlAuditoria(value ?? '-')}</strong></div>`;
}

function formatarDinheiroHtmlAuditoria(valor) {
  const n = Number(valor);
  return Number.isFinite(n) ? dinheiro(n) : '-';
}

const OPCOES_LAUDO_TRANSPORTADOR_PADRAO = {
  mostrarCobrancaMaior: true,
  mostrarCobrancaMenor: false,
  mostrarTolerancia: false,
  mostrarSemCalculo: true,
  descontarSemCalculo: false,
};

const DOCCOB_FORM_PADRAO = {
  filial: '',
  numeroDocumento: '',
  serieDocumento: '',
  dataEmissao: isoDate(),
  dataVencimento: '',
  cnpjTransportadora: '',
  razaoSocialTransportadora: '',
  agenteCobranca: '',
  // "BCO" (cobranca via banco) - confirmado num arquivo real que integrou
  // certo nessa mesma integracao AMD/Verum; "CTE" nao e um codigo valido.
  tipoCobranca: 'BCO',
  cnpjEmissorNf: '',
};

// Decide, para o laudo do transportador, se um CT-e deve ser mascarado como
// "OK" (cobrado = calculado, diferenca zero) conforme as opcoes escolhidas ao
// gerar o laudo. Sem calculo nunca e mascarado como OK — so muda o destaque.
function prepararLinhaLaudoTransportador(item = {}, opts = OPCOES_LAUDO_TRANSPORTADOR_PADRAO, tolerancia = TOLERANCIA_PADRAO) {
  const calculado = Number(item.calculado_frete || 0);
  const diferenca = Number(item.diferenca || 0);
  const semCalculo = calculado <= 0;
  const dentroTolerancia = !semCalculo && dentroDaToleranciaAuditoria(diferenca, tolerancia);
  const cobrancaMenorFora = !semCalculo && !dentroTolerancia && diferenca < 0;
  const cobrancaMaiorFora = !semCalculo && !dentroTolerancia && diferenca > 0;
  const masked = Boolean(opts?.transportador) && !semCalculo && (
    (dentroTolerancia && !opts.mostrarTolerancia)
    || (cobrancaMenorFora && !opts.mostrarCobrancaMenor)
    || (cobrancaMaiorFora && !opts.mostrarCobrancaMaior)
  );
  const descontoSemTabela = semCalculo && Boolean(opts?.descontarSemCalculo);
  const statusPublico = descontoSemTabela ? 'SEM TABELA NEGOCIADA' : semCalculo ? nomeStatus(item.status || 'SEM_CALCULO') : masked ? 'OK' : nomeStatus(item.status || '-');
  const diffPublico = descontoSemTabela ? Math.max(0, Number(item.valor_frete || 0)) : masked ? 0 : diferenca;
  const calculadoPublico = masked ? Number(item.valor_frete || 0) : calculado;
  return { statusPublico, diffPublico, calculadoPublico, masked, semCalculo, descontoSemTabela };
}

// Aplica a mascara acima numa lista inteira, pra que os cards/resumo do laudo
// publico batam exatamente com o que aparece nas linhas/detalhe.
function aplicarMascaraLaudoTransportador(linhas = [], opts = OPCOES_LAUDO_TRANSPORTADOR_PADRAO, tolerancia = TOLERANCIA_PADRAO) {
  return linhas.map((item) => {
    const { masked, diffPublico, calculadoPublico, descontoSemTabela } = prepararLinhaLaudoTransportador(item, opts, tolerancia);
    if (descontoSemTabela) return { ...item, diferenca: diffPublico, desconto_sem_tabela: true };
    if (!masked) return item;
    return { ...item, diferenca: diffPublico, calculado_frete: calculadoPublico, status: 'OK' };
  });
}

// Script (ES5) embutido nos laudos HTML: monta o Excel detalhado e formatado (cabecalho agrupado,
// numeros como numero, chave como texto, cores e colunas ajustadas). Usado pelo laudo da fatura e pelo consolidado.
const SCRIPT_EXCEL_LAUDO = `
    function mapaDetalheLaudo(det){
      var mapa={};
      if(det&&det.classList.contains('detail-row')){
        det.querySelectorAll('.calc-box').forEach(function(box){
          var t=String(box.querySelector('h4')&&box.querySelector('h4').textContent||'Detalhes').trim();
          box.querySelectorAll('.calc-line').forEach(function(l){
            var k=String(l.querySelector('span')&&l.querySelector('span').textContent||'').trim();
            var v=String(l.querySelector('strong')&&l.querySelector('strong').textContent||'').trim();
            if(k)mapa[t+' - '+k]=v;
          });
        });
      }
      return mapa;
    }
    function escXls(v){return String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')}
    function celulaXls(v,texto){
      var t=String(v==null?'':v).replace(/\\u00a0/g,' ').trim();
      if(texto)return '<td style="mso-number-format:\\'\\\\@\\'">'+escXls(t)+'</td>';
      var m;
      if((m=t.match(/^R\\$\\s*(-?[\\d.]+,\\d+)$/))){var n=m[1].replace(/\\./g,'').replace(',','.');return '<td x:num="'+n+'" style="mso-number-format:\\'#,##0.00\\'">'+escXls(m[1])+'</td>'}
      if((m=t.match(/^(-?[\\d.]+,\\d+)\\s*%$/))){var p=(parseFloat(m[1].replace(/\\./g,'').replace(',','.'))/100);return '<td x:num="'+p+'" style="mso-number-format:\\'0.00%\\'">'+escXls(t)+'</td>'}
      if((m=t.match(/^(-?[\\d.]*\\d,\\d+)\\s*kg$/))){var k=m[1].replace(/\\./g,'').replace(',','.');return '<td x:num="'+k+'" style="mso-number-format:\\'#,##0.000\\'">'+escXls(m[1])+'</td>'}
      if(/^-?\\d+(\\.\\d{3})*,\\d+$/.test(t)){var d=t.replace(/\\./g,'').replace(',','.');return '<td x:num="'+d+'" style="mso-number-format:\\'#,##0.00\\'">'+escXls(t)+'</td>'}
      return '<td>'+escXls(t)+'</td>';
    }
    function montarXlsLaudo(fixas,registros){
      var colunas=[];
      registros.forEach(function(r){Object.keys(r.mapa).forEach(function(k){
        if(colunas.indexOf(k)<0){colunas.push(k)}
      })});
      var porGrupo={};var ordemGrupos=[];
      colunas.forEach(function(k){
        var i=k.indexOf(' - ');var g=i>0?k.slice(0,i):'Detalhes';var campo=i>0?k.slice(i+3):k;
        if(!porGrupo[g]){porGrupo[g]=[];ordemGrupos.push(g)}
        porGrupo[g].push({chave:k,campo:campo});
      });
      var cores=['#1d4ed8','#0f766e','#9a3412','#6d28d9','#475569','#0e7490'];
      var th='border:1px solid #94a3b8;color:#ffffff;font-weight:bold;text-align:center;vertical-align:middle;white-space:nowrap;';
      var l1='<tr><th colspan="'+fixas.length+'" style="'+th+'background:#071d49">'+'CT-e'+'</th>';
      var l2='<tr>';
      fixas.forEach(function(n){l2+='<th style="'+th+'background:#071d49">'+escXls(n)+'</th>'});
      var ordemCols=[];
      ordemGrupos.forEach(function(g,gi){
        var cor=cores[gi%cores.length];
        l1+='<th colspan="'+porGrupo[g].length+'" style="'+th+'background:'+cor+'">'+escXls(g)+'</th>';
        porGrupo[g].forEach(function(c){l2+='<th style="'+th+'background:'+cor+'">'+escXls(c.campo)+'</th>';ordemCols.push(c.chave)});
      });
      l1+='</tr>';l2+='</tr>';
      var textoFixas={};fixas.forEach(function(n,i){if(/chave|cte|fatura|rota|canal|status|entrega|transportadora/i.test(n))textoFixas[i]=1});
      var corpo='';
      registros.forEach(function(r,idx){
        var bg=idx%2?'#f1f5f9':'#ffffff';
        var tr='<tr style="background:'+bg+'">';
        r.base.forEach(function(v,i){tr+=celulaXls(v,/chave/i.test(fixas[i])||/^CT-e$/i.test(fixas[i])||!/peso|frete|calculo|diferenca/i.test(fixas[i]))});
        ordemCols.forEach(function(k){tr+=celulaXls(r.mapa[k]||'',false)});
        corpo+=tr+'</tr>';
      });
      var cab='<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="utf-8">'
        +'<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Laudo</x:Name><x:WorksheetOptions><x:FreezePanes/><x:FrozenNoSplit/><x:SplitHorizontal>2</x:SplitHorizontal><x:TopRowBottomPane>2</x:TopRowBottomPane><x:ActivePane>2</x:ActivePane></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->'
        +'<style>table{border-collapse:collapse;font-family:Calibri,Arial;font-size:11px}td{border:1px solid #cbd5e1;padding:3px 6px;mso-number-format:General}</style></head><body>';
      return cab+'<table>'+l1+l2+corpo+'</table></body></html>';
    }
    function gerarXlsLaudo(fixas,registros,nomeArquivo){
      var html=montarXlsLaudo(fixas,registros);
      var blob=new Blob(['\\ufeff',html],{type:'application/vnd.ms-excel;charset=utf-8'});
      var url=URL.createObjectURL(blob);
      var link=document.createElement('a');
      link.href=url;link.download=nomeArquivo;
      document.body.appendChild(link);link.click();link.remove();
      setTimeout(function(){URL.revokeObjectURL(url)},1000);
    }
`;

// Mesmo Excel do botao "Exportar Excel" do laudo consolidado, gerado aqui no app a partir do HTML do laudo.
// Vai anexado no e-mail: a pre-visualizacao do Outlook nao roda o script do laudo, entao o botao nao funciona la.
const FIXAS_EXCEL_CONSOLIDADO = ['Fatura', 'Transportadora', 'CT-e', 'Chave', 'Rota', 'Canal', 'Peso', 'Frete pago', 'Calculo AMD', 'Diferenca', 'Status', 'Entrega'];
function gerarXlsDoLaudoConsolidado(htmlLaudo) {
  if (typeof DOMParser === 'undefined') return '';
  // eslint-disable-next-line no-new-func
  const { mapaDetalheLaudo, montarXlsLaudo } = new Function(`${SCRIPT_EXCEL_LAUDO}; return { mapaDetalheLaudo: mapaDetalheLaudo, montarXlsLaudo: montarXlsLaudo };`)();
  const doc = new DOMParser().parseFromString(htmlLaudo, 'text/html');
  const corpo = doc.getElementById('tabela-faturas-body');
  if (!corpo) return '';
  const regs = [];
  [...corpo.children].filter((tr) => tr.classList.contains('main-row')).forEach((fat) => {
    const grupo = fat.nextElementSibling;
    if (!grupo || !grupo.classList.contains('detail-row')) return;
    grupo.querySelectorAll('tbody .main-row').forEach((cte) => {
      const base = [fat.cells[0].textContent.trim(), fat.cells[1].textContent.trim()];
      for (let j = 0; j < cte.cells.length; j += 1) base.push(cte.cells[j].textContent.trim());
      regs.push({ base, mapa: mapaDetalheLaudo(cte.nextElementSibling) });
    });
  });
  return `\ufeff${montarXlsLaudo(FIXAS_EXCEL_CONSOLIDADO, regs)}`;
}

function detalhesCalculoHtmlFatura(item = {}, opts = {}) {
  const { masked = false, calculadoPublico, diffPublico } = opts;
  if (masked) {
    return `<div class="calc-grid">
      <div class="calc-box"><h4>Resumo do calculo</h4>
        ${detalheLinhaHtmlAuditoria('Frete pago', formatarDinheiroHtmlAuditoria(item.valor_frete))}
        ${detalheLinhaHtmlAuditoria('Calculo', formatarDinheiroHtmlAuditoria(item.valor_frete))}
        ${detalheLinhaHtmlAuditoria('Diferenca', formatarDinheiroHtmlAuditoria(0))}
        ${detalheLinhaHtmlAuditoria('Status', 'OK')}
      </div>
    </div>`;
  }
  if (opts.descontoSemTabela) {
    return `<div class="calc-box"><h4>Sem tabela negociada</h4>
      ${detalheLinhaHtmlAuditoria('Frete pago', dinheiro(item.valor_frete))}
      ${detalheLinhaHtmlAuditoria('Valor incluído no desconto', dinheiro(diffPublico))}
      <p>Frete integral incluído no desconto por opção do usuário antes da geração do laudo. Não foi realizado cálculo AMD.</p></div>`;
  }
  const det = parseDetalhesCalculoAuditoria(item.detalhes_calculo);
  if (!det || !Object.keys(det).length) return '<div class="calc-empty">Sem detalhe de calculo salvo para este CT-e.</div>';
  const frete = det.componentes_base || det.frete || {};
  const taxas = det.taxas || {};
  const calculadoFinal = calculadoPublico ?? Number(item.calculado_frete || det.total_calculado || 0);
  const diffFinal = diffPublico ?? Number(item.diferenca || 0);
  const rota = det.rota_nome || det.rota_cotacao || det.rota || `${item.cidade_origem || item.origem || ''} -> ${item.cidade_destino || item.destino || ''}`;
  const taxa = (label, campo) => detalheLinhaHtmlAuditoria(label, formatarDinheiroHtmlAuditoria(taxas?.[campo]));
  return `<div class="calc-grid">
    <div class="calc-box"><h4>Resumo do calculo</h4>
      ${detalheLinhaHtmlAuditoria('Motor', det.motor || 'Auditoria')}
      ${detalheLinhaHtmlAuditoria('Tipo', item.tipo_calculo || det.tipo_calculo || frete.tipoCalculo || '-')}
      ${detalheLinhaHtmlAuditoria('Transportadora', item.transportadora_tabela || det.transportadora_tabela || item.transportadora || '-')}
      ${detalheLinhaHtmlAuditoria('Tabela especifica', det.tabela_nome_aplicada || det.tabela_alternativa_aplicada || (det.tabela_id_aplicada ? `Tabela ${det.tabela_id_aplicada}` : 'Principal'))}
      ${det.tabela_id_aplicada ? detalheLinhaHtmlAuditoria('ID da tabela', det.tabela_id_aplicada) : ''}
      ${detalheLinhaHtmlAuditoria('Canal', item.canal || det.canal || '-')}
      ${detalheLinhaHtmlAuditoria('Origem tabela', det.origem_cidade || det.origem_tabela || item.cidade_origem || '-')}
      ${detalheLinhaHtmlAuditoria('Tabela validada?', det.origem_validada ? `Sim${det.origem_validado_por ? ` (${det.origem_validado_por})` : ''}` : 'Nao')}
      ${detalheLinhaHtmlAuditoria('Rota/cotacao', rota || '-')}
      ${detalheLinhaHtmlAuditoria('Peso usado', `${numeroFmt(det.peso_considerado ?? frete.pesoConsiderado ?? item.peso, 3)} kg`)}
      ${detalheLinhaHtmlAuditoria('Valor NF', formatarDinheiroHtmlAuditoria(det.valor_nf ?? item.valor_nf))}
      ${detalheLinhaHtmlAuditoria('Frete pago', formatarDinheiroHtmlAuditoria(item.valor_frete))}
      ${detalheLinhaHtmlAuditoria('Calculo AMD/local', formatarDinheiroHtmlAuditoria(calculadoFinal))}
      ${detalheLinhaHtmlAuditoria('Diferenca', formatarDinheiroHtmlAuditoria(diffFinal))}
    </div>
    <div class="calc-box"><h4>Base do frete</h4>
      ${detalheLinhaHtmlAuditoria('Percentual aplicado', pctFmt(percentualAplicadoAuditoria(frete, det, item)))}
      ${detalheLinhaHtmlAuditoria('Valor percentual', formatarDinheiroHtmlAuditoria(frete.valorPercentualCalculado ?? frete.valorPercentual ?? det.valor_percentual))}
      ${detalheLinhaHtmlAuditoria('R$/kg aplicado', formatarDinheiroHtmlAuditoria(frete.rsKgAplicado ?? det.valor_kg_aplicado))}
      ${detalheLinhaHtmlAuditoria('Frete minimo rota', formatarDinheiroHtmlAuditoria(frete.minimoRota ?? det.frete_minimo_rota))}
      ${detalheLinhaHtmlAuditoria('Frete minimo cotacao', formatarDinheiroHtmlAuditoria(frete.freteMinimoCotacao ?? frete.minimoCotacao ?? det.frete_minimo_cotacao))}
      ${detalheLinhaHtmlAuditoria('Minimo aplicavel', formatarDinheiroHtmlAuditoria(frete.minimoAplicavel ?? det.minimo_aplicavel))}
      ${detalheLinhaHtmlAuditoria('Componente vencedor', frete.componenteBase || det.componente_base || '-')}
      ${detalheLinhaHtmlAuditoria('Valor base', formatarDinheiroHtmlAuditoria(det.valor_base ?? frete.valorBase))}
    </div>
    <div class="calc-box"><h4>ICMS e totalizacao</h4>
      ${detalheLinhaHtmlAuditoria('Subtotal antes da emergencial', formatarDinheiroHtmlAuditoria(frete.subtotalSemEmergencial))}
      ${Number(frete.taxaEmergencialPct) > 0 ? detalheLinhaHtmlAuditoria('Taxa emergencial', `${pctFmt(frete.taxaEmergencialPct)} = ${formatarDinheiroHtmlAuditoria(frete.valorEmergencial)}`) : ''}
      ${detalheLinhaHtmlAuditoria('Subtotal sem ICMS', formatarDinheiroHtmlAuditoria(det.subtotal_sem_icms ?? det.subtotal))}
      ${detalheLinhaHtmlAuditoria('Aliquota ICMS', pctFmt(det.aliquota_icms ?? frete.aliquotaIcms))}
      ${detalheLinhaHtmlAuditoria('Origem aliquota', det.origem_aliquota_icms || frete.origemAliquotaIcms || '-')}
      ${detalheLinhaHtmlAuditoria('UF origem/destino', `${item.uf_origem || det.uf_origem_icms || '-'} -> ${item.uf_destino || det.uf_destino_icms || '-'}`)}
      ${linhasCbsIbs(det.reforma).map(([rotulo, valor]) => detalheLinhaHtmlAuditoria(rotulo, valor)).join('')}
      ${detalheLinhaHtmlAuditoria('ICMS', formatarDinheiroHtmlAuditoria(det.icms))}
      ${detalheLinhaHtmlAuditoria('Total calculado', formatarDinheiroHtmlAuditoria(calculadoFinal))}
    </div>
    <div class="calc-box"><h4>Taxas</h4>
      ${taxa('Ad Valorem', 'adValorem')}${taxa('GRIS', 'gris')}${taxa('Pedagio', 'pedagio')}${taxa('TAS', 'tas')}${taxa('CTRC', 'ctrc')}${detalheLinhaHtmlAuditoria('Taxa emergencial', formatarDinheiroHtmlAuditoria(frete.valorEmergencial))}${taxa('TDA', 'tda')}${taxa('TDE', 'tde')}${taxa('TDR', 'tdr')}${taxa('TRT', 'trt')}${taxa('Suframa', 'suframa')}${taxa('Outras', 'outras')}${taxa('Taxa extra', 'taxaExtra')}
    </div>
  </div>`;
}
// Numeros de fatura colados (um por linha, virgula, ponto e virgula ou espaco): qualquer tamanho (ex.: 4592), sem
// zeros a esquerda. Diferente do filtro de CT-e, que exige 5+ digitos para nao pegar lixo.
function extrairNumerosFatura(texto = '') {
  return [...new Set(String(texto || '').split(/[\s,;]+/).map((p) => p.replace(/\D/g, '').replace(/^0+(?=\d)/, '')).filter(Boolean))];
}
const numeroFaturaComparavel = (numero) => String(numero || '').replace(/\D/g, '').replace(/^0+(?=\d)/, '');

function extrairIdentificadoresCte(texto = '') {
  return [...new Set(String(texto || '').match(/\d{5,}/g) || [])];
}

// Decisoes do gestor de transporte (autorizou/recusou/na fila) juntando as
// chaves de CT-e e NF do item, sem repetir.
function decisoesTransporteDoItem(mapa, chaves = []) {
  const vistos = new Set();
  return chaves.flatMap((chave) => mapa?.get(normalizarChaveCte(chave)) || []).filter((d) => (vistos.has(d.id) ? false : vistos.add(d.id)));
}

// Celula "Saldo autorizado": valor somado (verde), Recusado (vermelho) ou Na fila;
// o tooltip traz quem decidiu, quando e a justificativa.
function CelulaSaldoTransporte({ saldo, decisoes = [], formatar = dinheiro }) {
  const recusadas = decisoes.filter((d) => d.status === 'RECUSADA');
  const pendentes = decisoes.filter((d) => d.status === 'PENDENTE');
  const texto = decisoes.map((d) => {
    const quem = d.decidido_por || d.enviado_por || '-';
    const quando = d.decidido_em || d.enviado_em;
    if (d.status === 'PENDENTE') return `Na fila do responsavel do transporte (${d.canal}) desde ${dataBr(d.enviado_em)} — enviado por ${quem}. Obs. auditoria: ${d.observacao_auditoria || '-'}`;
    return `${d.status === 'AUTORIZADA' ? 'Autorizado' : 'Recusado'}${d.status === 'AUTORIZADA' ? ` ${dinheiro(d.valor_autorizado)}` : ''} por ${quem} em ${dataBr(quando)} (${d.canal}). Justificativa: ${d.observacao_gestor || '-'}`;
  }).join('\n');
  let conteudo = '-';
  if (saldo > 0) conteudo = <strong style={{ color: '#166534' }}>+ {formatar(saldo)}</strong>;
  else if (recusadas.length) conteudo = <strong style={{ color: '#9b1111' }}>Recusado</strong>;
  else if (pendentes.length) conteudo = <strong style={{ color: '#b45309' }}>Na fila</strong>;
  return <span title={texto || undefined} style={{ cursor: texto ? 'help' : undefined }}>{conteudo}</span>;
}

// Soma o saldo autorizado (por chave de CT-e ou NF) ao AMD de um CT-e da fatura.
// O detalhe ja vem da base pura do motor a cada render, entao nao ha dupla contagem.
function aplicarSaldoTransporteNoDetalhe(item, saldos, referenciaCtes) {
  if (!saldos?.size) return item;
  const nfe = item.chave_nfe || referenciaCtes?.get(normalizarChaveCte(item.chave_cte))?.chave_nfe;
  const saldo = Number(saldos.get(normalizarChaveCte(item.chave_cte)) || saldos.get(normalizarChaveCte(nfe)) || 0);
  if (!(saldo > 0)) return item;
  const calculado = Number((Number(item.calculado_frete) + saldo).toFixed(2));
  const diferenca = Number((Number(item.valor_frete || 0) - calculado).toFixed(2));
  return { ...item, calculado_frete: calculado, diferenca, saldo_autorizado: saldo, status: Math.abs(diferenca) <= 0.01 ? 'OK' : 'DIVERGENTE' };
}

function recalcularLinhaAvulsa(row, valorCalculado, saldo) {
  const diferenca = Number((Number(row.valor_cte || 0) - valorCalculado).toFixed(2));
  const { saldo_transporte_autorizado: _ignorado, ...detalhesSemSaldo } = row.detalhes_calculo || {};
  return {
    ...row,
    valor_calculado: valorCalculado,
    diferenca,
    diferenca_abs: Math.abs(diferenca),
    percentual_diferenca: valorCalculado > 0 ? (diferenca / valorCalculado) * 100 : 0,
    detalhes_calculo: saldo > 0 ? { ...detalhesSemSaldo, saldo_transporte_autorizado: saldo } : (row.detalhes_calculo ? detalhesSemSaldo : row.detalhes_calculo),
  };
}

// Soma o saldo autorizado ao AMD da linha (sem contar duas vezes se ja aplicado).
function aplicarSaldoNaLinhaAvulsa(row, saldos) {
  if (!saldos?.size || row.detalhes_calculo?.saldo_transporte_autorizado) return row;
  const saldo = Number(saldos.get(normalizarChaveCte(row.chave_cte)) || saldos.get(normalizarChaveCte(row.chave_nfe)) || 0);
  if (!(saldo > 0)) return row;
  const semCalculo = !(Number(row.valor_calculado || 0) > 0);
  const nova = recalcularLinhaAvulsa(row, Number((Number(row.valor_calculado || 0) + saldo).toFixed(2)), saldo);
  // Sem tabela/cotacao: o valor autorizado passa a ser o calculado (guarda o status original pra desfazer).
  return semCalculo
    ? { ...nova, status_calculo: 'CALCULADO', motivo_sem_calculo: '', detalhes_calculo: { ...nova.detalhes_calculo, saldo_transporte_origem: { status_calculo: row.status_calculo || '', motivo_sem_calculo: row.motivo_sem_calculo || '' } } }
    : nova;
}

// Desfaz a soma antes de gravar: o banco guarda so o calculo puro do motor.
function removerSaldoDaLinhaAvulsa(row) {
  const saldo = Number(row?.detalhes_calculo?.saldo_transporte_autorizado || 0);
  if (!(saldo > 0)) return row;
  const origem = row.detalhes_calculo?.saldo_transporte_origem;
  const base = recalcularLinhaAvulsa(row, Number((Number(row.valor_calculado || 0) - saldo).toFixed(2)), 0);
  if (!origem) return base;
  const { saldo_transporte_origem: _o, ...detalhes } = base.detalhes_calculo || {};
  return { ...base, status_calculo: origem.status_calculo, motivo_sem_calculo: origem.motivo_sem_calculo, detalhes_calculo: detalhes };
}

function chaveUnicaCteFatura(item = {}) {
  return normalizarChaveCte(item.chave_cte) || normalizarChaveCte(item.numero_cte) || String(item.id || '');
}

function deduplicarDetalhesFatura(lista = []) {
  const mapa = new Map();
  for (const item of lista || []) {
    const chave = chaveUnicaCteFatura(item);
    if (!chave) continue;
    const anterior = mapa.get(chave);
    if (!anterior) {
      mapa.set(chave, item);
      continue;
    }
    const valorAtual = Number(item.valor_frete || 0);
    const valorAnterior = Number(anterior.valor_frete || 0);
    const temCalculoAtual = Number(item.calculado_frete || item.calculado_frete_verum || 0) > 0;
    const temCalculoAnterior = Number(anterior.calculado_frete || anterior.calculado_frete_verum || 0) > 0;
    if ((valorAtual > 0 && valorAnterior <= 0) || (temCalculoAtual && !temCalculoAnterior)) {
      mapa.set(chave, { ...anterior, ...item });
    }
  }
  return [...mapa.values()];
}

function mesclarDetalheComReferenciaAuditoria(item = {}, referenciaCtes = new Map()) {
  const base = referenciaCtes.get(normalizarChaveCte(item.chave_cte))
    || referenciaCtes.get(normalizarChaveCte(item.numero_cte));
  if (!base) return item;
  const valor = Number(item.valor_frete || base.valor_cte || 0);
  // Nao usar item.calculado_frete como fallback: quando a base (resultado
  // fresco da auditoria) diz que nao ha calculo (valor 0), manter o AMD
  // antigo do item junto com o motivo de falha atual e enganoso.
  const amd = Number(base.valor_calculado || 0);
  const verum = Number(base.valor_calculado_verum ?? item.calculado_frete_verum ?? 0);
  const diferenca = amd > 0 ? Number((valor - amd).toFixed(2)) : Number(item.diferenca || 0);
  const diferencaVerum = verum > 0 ? Number((valor - verum).toFixed(2)) : Number(item.diferenca_verum || 0);
  return {
    ...item,
    // Casou com a DIST: canal LOTACAO (so a correcao manual de canal prevalece).
    canal: (base.canal === 'LOTACAO' && !item.canal_corrigido_manual ? 'LOTACAO' : item.canal) || base.canal || '',
    cidade_origem: item.cidade_origem || item.origem || base.cidade_origem || base.origem || '',
    uf_origem: item.uf_origem || base.uf_origem || '',
    cidade_destino: item.cidade_destino || item.destino || base.cidade_destino || base.destino || '',
    uf_destino: item.uf_destino || base.uf_destino || '',
    ibge_origem: item.ibge_origem || base.ibge_origem || '',
    ibge_destino: item.ibge_destino || base.ibge_destino || '',
    peso: numeroPesoAuditoria(item, base),
    valor_frete: valor,
    valor_nf: numeroValorNfAuditoria(item, base) || item.valor_nf || base.valor_nf || base.valorNF || 0,
    // base e o resultado fresco da auditoria (auditoria_cte_resultados) —
    // prioriza sempre ele; item.detalhes_calculo costuma ser antigo/vazio
    // (veio da importacao da fatura, sem o calculo detalhado).
    detalhes_calculo: base.detalhes_calculo || item.detalhes_calculo || null,
    // Campos leves da origem do valor (a listagem nao carrega o detalhe completo).
    origem_motor: base.origem_motor || item.origem_motor || '',
    origem_dist: base.origem_dist || item.origem_dist || '',
    origem_tabela: base.origem_tabela || item.origem_tabela || '',
    origem_rota: base.origem_rota || item.origem_rota || '',
    origem_cidade: base.origem_cidade || item.origem_cidade || '',
    origem_destino_cidade: base.origem_destino_cidade || item.origem_destino_cidade || '',
    origem_transgp_situacao: base.origem_transgp_situacao || item.origem_transgp_situacao || '',
    origem_contratado: base.origem_contratado || item.origem_contratado || '',
    origem_transportadora: base.origem_transportadora || item.origem_transportadora || '',
    calculado_frete_verum: verum || Number(item.calculado_frete_verum || 0),
    diferenca_verum: diferencaVerum,
    calculado_frete: amd,
    diferenca,
    status: amd > 0 ? (Math.abs(diferenca) <= 0.01 ? 'OK' : 'DIVERGENTE') : (item.status || 'SEM_CALCULO'),
    // Idem: se a base calculou com sucesso (motivo vazio), nao reaproveitar
    // o motivo antigo do item ("Transportadora nao encontrada" de uma
    // checagem anterior) so porque o texto da base esta vazio.
    // Canal cobrado divergente (CT-e cobrado pela tabela do outro canal) vira o
    // motivo da linha pro auditor enxergar sem abrir o detalhe.
    motivo_divergencia: amd > 0
      ? (base.motivo_sem_calculo || base.detalhes_calculo?.canal_cobrado_divergente?.observacao || base.detalhes_calculo?.canal_invertido_aceito?.observacao || '')
      : (base.motivo_sem_calculo || item.motivo_divergencia || ''),
  };
}
// Peso do Tracking com o fator de cubagem da TABELA da transportadora (o mesmo do calculo), e nao 300 fixo.
// `pt` vem de buscarPesosTrackingPorChaves (pesoCubado = cubagem x 300). Sem fator conhecido, mantem o x300.
function pesoTrackingComFatorTabela(pt, ...detalhes) {
  if (!pt) return pt;
  const fatorDe = (d) => {
    const det = parseDetalhesCalculoAuditoria(d);
    return Number(det.fatorCubagem || det.fator_cubagem || det.componentes_base?.fatorCubagem || det.componentes_base?.fator_cubagem || 0);
  };
  const fator = detalhes.map(fatorDe).find((v) => v > 0) || 0;
  if (!fator) return pt;
  const pesoCubado = Number(((Number(pt.pesoCubado || 0) / 300) * fator).toFixed(3));
  return { ...pt, pesoCubado, pesoCalculado: Math.max(Number(pt.pesoFisico || 0), pesoCubado), fatorCubagem: fator };
}

function percentualAplicadoAuditoria(frete = {}, detalhes = {}, resultado = {}) {
  const informado = numeroFlexAuditoria(
    frete.percentualAplicado ?? frete.percentual_aplicado ?? detalhes.percentual_aplicado,
  );
  if (informado > 0) return informado;
  const valorPercentual = numeroFlexAuditoria(
    frete.valorPercentualCalculado ?? frete.valorPercentual ?? detalhes.valor_percentual,
  );
  const valorNf = numeroValorNfAuditoria(resultado);
  return valorPercentual > 0 && valorNf > 0 ? (valorPercentual / valorNf) * 100 : 0;
}

function temChaveNfAuditoria(item = {}, base = null) {
  const detalhes = parseDetalhesCalculoAuditoria(item.detalhes_calculo || base?.detalhes_calculo);
  const candidatos = [
    item.chave_nf_manual,
    item.chave_nfe_manual,
    item.chave_nfe,
    item.chaveNfe,
    item.chave_nf,
    item.chaveNf,
    base?.chave_nfe,
    base?.chaveNfe,
    base?.chave_nf,
    base?.chaveNf,
    detalhes.chave_nfe,
    detalhes.chaveNfe,
    detalhes.chave_nf,
    detalhes.chaveNf,
  ];
  return candidatos.some((valor) => String(valor || '').replace(/\D/g, '').length >= 30);
}

function chaveNfAuditoria(item = {}, base = null) {
  const detalhes = parseDetalhesCalculoAuditoria(item.detalhes_calculo || base?.detalhes_calculo);
  const candidatos = [
    item.chave_nf_manual,
    item.chave_nfe_manual,
    item.chave_nfe,
    item.chaveNfe,
    item.chave_nf,
    item.chaveNf,
    base?.chave_nfe,
    base?.chaveNfe,
    base?.chave_nf,
    base?.chaveNf,
    detalhes.chave_nfe,
    detalhes.chaveNfe,
    detalhes.chave_nf,
    detalhes.chaveNf,
  ];
  const encontrada = candidatos.find((valor) => String(valor || '').replace(/\D/g, '').length >= 30);
  return String(encontrada || '').replace(/\D/g, '');
}

function detalheSemValorNf(item = {}, base = null) {
  const temValorNf = numeroValorNfAuditoria(item, base) > 0;
  const temCalculo = Number(item.calculado_frete || item.calculado_frete_verum || base?.valor_calculado || base?.valor_calculado_verum || 0) > 0;
  return !temValorNf && !temChaveNfAuditoria(item, base) && !temCalculo;
}

function motivoAuditoriaLinha(item = {}, semValorNf = false) {
  if (semValorNf) return 'Sem valor NF - informar chave NF';
  const motivo = String(item.motivo_divergencia || item.motivo_sem_calculo || '').trim();
  if (/sem\s+valor\s+nf|informar\s+chave\s+nf/i.test(motivo)) return '-';
  return nomeStatus(motivo || '-');
}
// De onde veio o valor da coluna AMD: DIST (TransGP / fluxo / resposta da Operacao) ou tabela.
// A listagem traz so campos leves (origem_*); o detalhe completo, quando existe, tem prioridade.
function origemValorAuditoria(item = {}) {
  if (!Number(item.calculado_frete || 0)) return { txt: '-', title: 'Sem cálculo' };
  const det = item.detalhes_calculo || {};
  const d = {
    motor: det.motor || item.origem_motor || '',
    dist: det.dist || item.origem_dist || '',
    tabela: det.tabela_nome_aplicada || det.tabela_alternativa_aplicada || item.origem_tabela || '',
    tabelaId: det.tabela_id_aplicada || '',
    rota: det.rota_nome || item.origem_rota || '',
    origem: det.origem_cidade || item.origem_cidade || '',
    destino: det.destino_cidade || item.origem_destino_cidade || '',
    situacao: det.transgp_situacao || item.origem_transgp_situacao || '',
    contratado: det.valor_autorizado_viagem ?? item.origem_contratado ?? '',
    tipoVeiculo: det.tipo_veiculo || '',
    transportadora: item.transportadora_tabela || det.transportadora_tabela || item.origem_transportadora || '',
  };
  const dist = String(d.dist || '').trim();
  const contratado = Number(d.contratado) > 0 ? dinheiro(d.contratado) : '';
  const trajeto = [d.origem, d.destino].filter(Boolean).join(' → ');
  switch (d.motor) {
    case 'transgp_api':
      return { txt: dist ? `DIST ${dist}` : 'DIST TransGP', sub: `TransGP · ${contratado ? `contratado ${contratado}` : 'sem contratado'}`, title: `Auditoria da TransGP (${d.situacao || 'situação não informada'}): a DIST decidiu o pagamento. O AMD repete o valor do CT-e; o frete contratado da DIST é ${contratado || 'vazio'}.` };
    case 'fluxo_lotacao':
      return { txt: dist ? `DIST ${dist}` : 'DIST do fluxo', sub: `Fluxo de lotação${contratado ? ` · ${contratado}` : ''}`, title: `Valor da DIST no fluxo de lotação (tabela lotacao_cargas, campo frete da viagem${contratado ? `: ${contratado}` : ''}). Não vem de tabela de frete.${trajeto ? ` Rota: ${trajeto}.` : ''}${d.tipoVeiculo ? ` Veículo: ${d.tipoVeiculo}.` : ''}` };
    case 'resposta_operacao_lotacao':
      return { txt: dist ? `DIST ${dist}` : 'DIST (Operação)', sub: 'Resposta da Operação', title: 'DIST escolhida pela Operação ao responder o questionamento.' };
    case 'tabela_lotacao':
      return { txt: 'Tabela de lotação', sub: trajeto || 'Lotação', title: `Tabela de lotação${trajeto ? `: ${trajeto}` : ''}${d.tipoVeiculo ? ` (${d.tipoVeiculo})` : ''}` };
    case 'simulador_realizado':
      return { txt: 'Simulador', sub: 'Realizado', title: 'Valor simulado pelo realizado.' };
    default: {
      const tabela = d.tabela || (d.tabelaId ? `Tabela ${d.tabelaId}` : 'Principal');
      const rota = d.rota || trajeto;
      return {
        txt: `Tabela: ${tabela}`,
        sub: rota ? `Rota: ${rota}` : (d.origem ? `Origem: ${d.origem}` : 'Frete'),
        title: ['Calculado pela tabela de frete da transportadora.', d.transportadora && `Transportadora: ${d.transportadora}`, `Tabela: ${tabela}`, d.origem && `Origem da tabela: ${d.origem}`, rota && `Rota: ${rota}`].filter(Boolean).join(' | '),
      };
    }
  }
}

function resumirDetalhesAuditoria(lista = [], tolerancia = TOLERANCIA_PADRAO) {
  const total = lista.length;
  const calculados = lista.filter((item) => Number(item.calculado_frete || 0) > 0).length;
  const semCalculo = total - calculados;
  const divergentes = lista.filter((item) =>
    Number(item.calculado_frete || 0) > 0
    && !dentroDaToleranciaAuditoria(Number(item.diferenca || 0), tolerancia)).length;
  const fretePago = lista.reduce((acc, item) => acc + Number(item.valor_frete || 0), 0);
  const calculoAmd = lista.reduce((acc, item) => acc + Number(item.calculado_frete || 0), 0);
  const cobrancaAcima = lista.reduce((acc, item) => {
    const dif = Number(item.diferenca || 0);
    if (item.desconto_sem_tabela) return acc + Math.max(dif, 0);
    if (Number(item.calculado_frete || 0) <= 0 || dentroDaToleranciaAuditoria(dif, tolerancia)) return acc;
    return acc + Math.max(dif, 0);
  }, 0);
  const cobrancaAbaixo = lista.reduce((acc, item) => {
    const dif = Number(item.diferenca || 0);
    if (Number(item.calculado_frete || 0) <= 0 || dentroDaToleranciaAuditoria(dif, tolerancia)) return acc;
    return acc + Math.abs(Math.min(dif, 0));
  }, 0);
  return {
    total,
    calculados,
    semCalculo,
    divergentes,
    ok: calculados - divergentes,
    fretePago,
    calculoAmd,
    cobrancaAcima,
    cobrancaAbaixo,
    totalDescontar: Math.max(0, cobrancaAcima - cobrancaAbaixo),
  };
}

function auditoriaEstaIncompleta(resumo = {}) {
  const total = Number(resumo.total || 0);
  const calculados = Number(resumo.calculados || 0);
  const semCalculo = Number(resumo.semCalculo || 0);
  return total === 0 || semCalculo > 0 || calculados < total;
}

// Detalhes dos CT-es das faturas EXATAMENTE como a tela da fatura os monta:
// fatura_detalhes deduplicado + resultado fresco da auditoria + saldo autorizado.
// Lista, liberacao em lote e tela da fatura precisam usar o mesmo numero.
async function carregarDetalhesExatosFaturas(faturaIds = []) {
  const saida = new Map();
  const ids = [...new Set(faturaIds.filter(Boolean))];
  for (let i = 0; i < ids.length; i += 10) {
    const parte = ids.slice(i, i + 10);
    const brutos = await Promise.all(parte.map((id) => carregarDetalhesFaturaSupabase(id)));
    const unicos = brutos.map((lista) => deduplicarDetalhesFatura(lista || []));
    const todos = unicos.flat();
    const referencia = await buscarReferenciaCtes(todos.flatMap((item) => [item.chave_cte, item.numero_cte]), { lancarErro: true });
    const chaves = todos.flatMap((item) => [
      item.chave_cte, item.chave_nfe,
      referencia.get(normalizarChaveCte(item.chave_cte))?.chave_nfe,
    ]).filter(Boolean);
    const saldos = chaves.length ? await carregarSaldosAutorizadosPorChave(chaves) : new Map();
    parte.forEach((id, idx) => {
      saida.set(id, unicos[idx]
        .map((item) => mesclarDetalheComReferenciaAuditoria(item, referencia))
        .map((item) => aplicarSaldoTransporteNoDetalhe(item, saldos, referencia)));
    });
  }
  return saida;
}

// Resumo exato por fatura para a lista: valor a descontar (mesmo calculo do
// detalhe) + entrega dos CT-es (tracking/comprovantes).
export async function resumirFaturasExato(faturaIds = []) {
  const resultado = new Map();
  const detalhesPorFatura = await carregarDetalhesExatosFaturas(faturaIds);
  const tolerancia = carregarToleranciaAuditoria();
  const todos = [];
  detalhesPorFatura.forEach((lista, id) => lista.forEach((item) => todos.push({ ...item, __fatura: id })));
  let entrega = new Map();
  try { entrega = await buscarStatusEntregaCtes(todos); } catch { entrega = null; }
  detalhesPorFatura.forEach((lista, id) => {
    const resumo = resumirDetalhesAuditoria(lista, tolerancia);
    let entregues = 0;
    let semTracking = 0;
    lista.forEach((item) => {
      const st = entrega?.get(chaveEntregaRegistro(item))?.status;
      if (st === STATUS_ENTREGA.ENTREGUE) entregues += 1;
      else if (st !== STATUS_ENTREGA.NAO_ENTREGUE) semTracking += 1;
    });
    resultado.set(id, {
      total: lista.length,
      calculados: resumo.calculados,
      entregues,
      pendentes: entrega ? lista.length - entregues : null,
      semTracking,
      fretePago: Number(resumo.fretePago.toFixed(2)),
      calculoAmd: Number(resumo.calculoAmd.toFixed(2)),
      maior: Number(resumo.cobrancaAcima.toFixed(2)),
      menor: Number(resumo.cobrancaAbaixo.toFixed(2)),
      semCalculo: resumo.semCalculo,
      divergentes: resumo.divergentes,
    });
  });
  return resultado;
}

// Robo auditor: garante que os CT-es das faturas tenham o calculo AMD gravado (mesmo passo do
// "Recalcular CT-es" da lista), sem mexer no status da fatura. Depois disso o resumo exato
// (resumirFaturasExato) enxerga o resultado fresco.
export async function calcularCtesFaturasParaRobo(faturas = [], aoProgredir = () => {}) {
  const MAX_CTES_BLOCO = 300;
  const chaves = [];
  for (let i = 0; i < faturas.length; i += 1) {
    const fatura = faturas[i];
    aoProgredir({ etapa: 'buscando_ctes', atual: i + 1, total: faturas.length });
    let detalhes = await carregarDetalhesFaturaSupabase(fatura.id);
    if (detalhes.some((item) => !item.chave_cte)) {
      detalhes = (await vincularChavesDetalhesPorNumero(fatura, detalhes)).detalhes;
    }
    detalhes.forEach((item) => { if (item.chave_cte) chaves.push(item.chave_cte); });
  }
  const unicas = [...new Set(chaves)];
  let calculados = 0;
  for (let i = 0; i < unicas.length; i += MAX_CTES_BLOCO) {
    aoProgredir({ etapa: 'calculando', atual: Math.min(i + MAX_CTES_BLOCO, unicas.length), total: unicas.length });
    const { registros } = await processarCtesPorChave(unicas.slice(i, i + MAX_CTES_BLOCO), () => {}, { ignorarCubagem: true });
    if (registros.length) {
      const competenciaRef = registros.find((r) => r.competencia)?.competencia || new Date().toISOString().slice(0, 7);
      await salvarRecorteCarregadoAuditoria({ competencia: competenciaRef, registros });
      calculados += registros.length;
    }
  }
  return { ctes: unicas.length, calculados };
}

// Valor a descontar da fatura conforme a escolha do auditor (salva na fatura):
// considerar cobranca a menor = maior - menor (minimo zero); senao so a maior.
export function descontoConformeEscolha(cobrancaAcima, cobrancaAbaixo, considerarMenor) {
  const maior = Number(cobrancaAcima || 0);
  const menor = Number(cobrancaAbaixo || 0);
  return Number((considerarMenor ? Math.max(0, maior - menor) : maior).toFixed(2));
}
export const faturaConsideraMenor = (fatura) => Boolean(fatura?.auditoria_considerar_menor);

const AUDITORIA_TOLERANCIA_KEY = 'amd_auditoria_cte_tolerancia_v1';
const TOLERANCIA_PADRAO = { acima: 1, abaixo: 5 };

function carregarToleranciaAuditoria() {
  try {
    const raw = localStorage.getItem(AUDITORIA_TOLERANCIA_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      acima: Number.isFinite(Number(parsed.acima)) ? Number(parsed.acima) : TOLERANCIA_PADRAO.acima,
      abaixo: Number.isFinite(Number(parsed.abaixo)) ? Number(parsed.abaixo) : TOLERANCIA_PADRAO.abaixo,
    };
  } catch {
    return TOLERANCIA_PADRAO;
  }
}

function dentroDaToleranciaAuditoria(diferenca, tolerancia = TOLERANCIA_PADRAO) {
  const valor = Number(diferenca);
  if (!Number.isFinite(valor)) return false;
  const acima = Math.max(0, Number(tolerancia.acima || 0));
  const abaixo = Math.max(0, Number(tolerancia.abaixo || 0));
  return valor <= acima && valor >= -abaixo;
}

// Cor de status de uma linha de CT-e: verde dentro da tolerancia, vermelho
// quando cobrado acima do calculado, amarelo quando cobrado abaixo.
function corStatusLinhaAuditoria(item = {}, tolerancia = TOLERANCIA_PADRAO) {
  if (!(Number(item.calculado_frete || 0) > 0)) return null;
  const diferenca = Number(item.diferenca || 0);
  if (dentroDaToleranciaAuditoria(diferenca, tolerancia)) return { bg: '#f0fdf4', borda: '#16a34a' };
  return diferenca > 0 ? { bg: '#fef2f2', borda: '#dc2626' } : { bg: '#fffbeb', borda: '#d97706' };
}

function baixarArquivoAuditoria(conteudo, nome, tipo) {
  const blob = new Blob([conteudo], { type: tipo });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revogar na hora cancela o download quando o clique não vem direto de um
  // gesto do usuário (ex.: laudo gerado depois de um await no Supabase).
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function pesoAlternativoAuditoriaAvulsa(alt = {}) {
  const peso = Number(alt.peso_considerado || 0);
  if (peso > 0) return peso;
  const cubagem = Number(alt.cubagem_aplicada || 0);
  const fator = Number(alt.fator_cubagem || 0);
  if (cubagem > 0 && fator > 0) return cubagem * fator;
  return Number(alt.peso_cubado_calculado || 0);
}

function valorCalculadoAlternativaAuditoriaAvulsa(alt = {}) {
  return Number(
    alt.valor_calculado
    ?? alt.valorCalculado
    ?? alt.frete_recalculado
    ?? alt.freteRecalculado
    ?? alt.total_calculado
    ?? alt.totalCalculado
    ?? alt.calculo_amd
    ?? alt.calculoAmd
    ?? 0
  );
}

const CAMPOS_TAXAS_CALCULO = ['adValorem', 'gris', 'pedagio', 'tas', 'ctrc', 'tda', 'tde', 'tdr', 'trt', 'suframa', 'outras', 'taxaExtra'];

function somaTaxasCalculo(taxas = {}) {
  return CAMPOS_TAXAS_CALCULO.reduce((acc, campo) => {
    const n = Number(taxas?.[campo] || 0);
    return Number.isFinite(n) ? acc + n : acc;
  }, 0);
}

function linhaDetalhe(label, value, destaque = false) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '4px 0', borderBottom: '1px solid #e2e8f0' }}>
      <span style={{ color: '#64748b' }}>{label}</span>
      <strong style={{ color: destaque ? '#0f172a' : '#334155', textAlign: 'right' }}>{value}</strong>
    </div>
  );
}

// Painel de detalhe do calculo (mesmo layout da Auditoria CT-e), reaproveitado
// aqui pra permitir ver o detalhamento de um CT-e direto na tela de Faturas.
function montarResultadoComTabelaAuditoria(resultado, alternativa) {
  const valorCalculado = Number(alternativa?.valor_calculado || 0);
  const valorPago = Number(resultado?.valor_cte ?? resultado?.valor_frete ?? 0);
  const diferenca = valorPago - valorCalculado;
  const detAtual = parseDetalhesCalculoAuditoria(resultado?.detalhes_calculo);
  return {
    ...resultado,
    transportadora_tabela: alternativa.transportadora_tabela || resultado.transportadora_tabela,
    tipo_calculo: alternativa.tipo_calculo || resultado.tipo_calculo,
    valor_calculado: valorCalculado,
    calculado_frete: valorCalculado,
    diferenca,
    diferenca_abs: Math.abs(diferenca),
    percentual_diferenca: valorCalculado > 0 ? (diferenca / valorCalculado) * 100 : 0,
    detalhes_calculo: {
      ...detAtual,
      origem_cidade: alternativa.origem_cidade ?? detAtual.origem_cidade,
      rota_nome: alternativa.rota_nome ?? detAtual.rota_nome,
      peso_considerado: alternativa.peso_considerado ?? detAtual.peso_considerado,
      valor_base: alternativa.valor_base ?? detAtual.valor_base,
      subtotal: alternativa.subtotal ?? detAtual.subtotal,
      reforma: alternativa.reforma ?? detAtual.reforma ?? null,
      icms: alternativa.icms ?? detAtual.icms,
      aliquota_icms: alternativa.aliquota_icms ?? detAtual.aliquota_icms,
      origem_aliquota_icms: alternativa.origem_aliquota_icms ?? detAtual.origem_aliquota_icms,
      uf_origem_icms: alternativa.uf_origem_icms ?? detAtual.uf_origem_icms,
      uf_destino_icms: alternativa.uf_destino_icms ?? detAtual.uf_destino_icms,
      taxas: alternativa.taxas ?? detAtual.taxas,
      componentes_base: alternativa.componentes_base ?? detAtual.componentes_base,
      componente_base: alternativa.componente_base ?? detAtual.componente_base,
      tabela_id_aplicada: alternativa.tabela_id || null,
      tabela_nome_aplicada: alternativa.tabela_nome || alternativa.variante || (alternativa.principal ? 'Principal' : 'Alternativa'),
      tabela_principal_aplicada: Boolean(alternativa.principal),
      tabela_alternativa_aplicada: alternativa.variante || (alternativa.principal ? 'Principal' : ''),
      tabela_alternativa_override_manual: true,
    },
  };
}

function PainelDetalheCalculo({ resultado, onMudarPagina, onAbrirTransportadoras, onSelecionarTabela, selecionandoTabela = false }) {
  const [ocultarZeradas, setOcultarZeradas] = useState(false);
  if (!resultado) return <span>Sem detalhe de calculo para este CT-e.</span>;
  const det = (() => {
    const d = resultado.detalhes_calculo;
    if (!d) return null;
    if (typeof d === 'object') return d;
    try { return JSON.parse(d); } catch { return null; }
  })();
  if (!det) return <span>Sem detalhe de calculo para este CT-e.</span>;

  const frete = det.componentes_base || {};
  const taxas = det.taxas || {};
  const valorEmergencial = Number(frete.valorEmergencial || 0);
  const totalTaxas = somaTaxasCalculo(taxas) + valorEmergencial;
  const taxaExtraDetalhes = Array.isArray(taxas.taxasExtrasDetalhes) ? taxas.taxasExtrasDetalhes : [];
  const linhaTaxa = (label, valorNumero, extra) => {
    if (ocultarZeradas && !(Number(valorNumero) > 0)) return null;
    return linhaDetalhe(label, dinheiroMaybe(valorNumero), extra);
  };
  const comparativoPesos = Array.isArray(det.comparativo_pesos) ? det.comparativo_pesos : [];
  const comparativoTabelas = Array.isArray(det.comparativo_tabelas) ? det.comparativo_tabelas : [];
  const valorNfDetalhe = numeroValorNfAuditoria(resultado);
  const pesoDetalhe = numeroFlexAuditoria(
    det.peso_considerado ?? frete.pesoConsiderado ?? resultado.peso ?? resultado.peso_declarado,
  );
  const tabelaAplicada = comparativoTabelas.find((alt) => (
    det.tabela_id_aplicada && String(det.tabela_id_aplicada) === String(alt.tabela_id)
  )) || comparativoTabelas.find((alt) => alt.variante === det.tabela_alternativa_aplicada)
    || comparativoTabelas.find((alt) => alt.principal);

  return (
    <>
      {resultado.motivo_sem_calculo ? <div style={{ color: '#b45309', marginBottom: 6 }}><strong>Motivo:</strong> {resultado.motivo_sem_calculo}</div> : null}
      {Number(resultado.valor_calculado || 0) <= 0 ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <button
            className="btn-secondary audit-small-button"
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onMudarPagina?.('consulta-ibge');
            }}
            title="Abrir Consulta IBGE para conferir/vincular codigo de cidade usado na rota"
          >
            Encontrar rota/IBGE
          </button>
          <button
            className="btn-secondary audit-small-button"
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              if (onAbrirTransportadoras) onAbrirTransportadoras();
              else onMudarPagina?.('transportadoras');
            }}
            title="Abrir cadastro para vincular o nome da transportadora do CT-e com a tabela cadastrada"
          >
            Vincular transportadora
          </button>
        </div>
      ) : null}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12, marginTop: 12 }}>
        <div style={{ border: '1px solid #dbe3ef', borderRadius: 8, background: '#fff', padding: 12 }}>
          <div style={{ fontWeight: 800, color: '#0f172a', marginBottom: 8 }}>Resumo do calculo</div>
          {linhaDetalhe('Motor', det.motor === 'simulador_realizado' ? 'Simulador realizado' : 'Auditoria')}
          {linhaDetalhe('Tipo', resultado.tipo_calculo || det.tipo_calculo || frete.tipoCalculo || '-')}
          {linhaDetalhe('Transportadora', resultado.transportadora_tabela || det.transportadora_tabela || '-')}
          {linhaDetalhe('Tabela específica', det.tabela_nome_aplicada || det.tabela_alternativa_aplicada || (det.tabela_id_aplicada ? `Tabela ${det.tabela_id_aplicada}` : 'Principal'), true)}
          {det.tabela_id_aplicada ? linhaDetalhe('ID da tabela', det.tabela_id_aplicada) : null}
          {linhaDetalhe('Canal', resultado.canal || det.canal || '-')}
          {det.canal_cobrado_divergente ? (
            <div style={{ margin: '6px 0', padding: '6px 8px', borderRadius: 6, fontSize: 12, fontWeight: 700, background: det.canal_cobrado_divergente.situacao === 'COBRADO_A_MAIOR' ? '#fef2f2' : '#f0fdf4', color: det.canal_cobrado_divergente.situacao === 'COBRADO_A_MAIOR' ? '#b91c1c' : '#15803d' }}>
              {det.canal_cobrado_divergente.observacao}
            </div>
          ) : null}
          {det.canal_invertido_aceito ? (
            <div style={{ margin: '6px 0', padding: '6px 8px', borderRadius: 6, fontSize: 12, fontWeight: 700, background: '#eff6ff', color: '#1d4ed8' }}>
              {det.canal_invertido_aceito.observacao}
            </div>
          ) : null}
          {det.tabela_hub ? linhaDetalhe('Tabela HUB', det.tabela_hub.observacao || `Calculado pela tabela de ${det.tabela_hub.origem_hub}.`, true) : null}
          {linhaDetalhe('Origem tabela', det.origem_cidade || '-')}
          {linhaDetalhe('Tabela validada?', det.origem_validada ? `Sim${det.origem_validado_por ? ` (${det.origem_validado_por})` : ''}` : 'Não')}
          {det.calculo_devolucao_invertida ? linhaDetalhe('Regra devolucao', det.observacao_devolucao || 'Calculado pela rota de ida equivalente.', true) : null}
          {linhaDetalhe('Rota/cotacao', det.rota_nome || '-')}
          {linhaDetalhe('Peso considerado', pesoDetalhe > 0 ? `${numeroFmt(pesoDetalhe, 3)} kg` : '-', true)}
          {linhaDetalhe('Valor NF', valorNfDetalhe > 0 ? dinheiroMaybe(valorNfDetalhe) : '-', true)}
          {linhaDetalhe('Frete pago', dinheiroMaybe(resultado.valor_cte), true)}
          {linhaDetalhe('Calculado Verum', dinheiroMaybe(resultado.valor_calculado_verum), true)}
          {linhaDetalhe('Calculo AMD/local', dinheiroMaybe(resultado.valor_calculado), true)}
          {linhaDetalhe('Dif. AMD x Verum', dinheiroMaybe(Number(resultado.valor_calculado || 0) - Number(resultado.valor_calculado_verum || 0)), true)}
        </div>
        <div style={{ border: '1px solid #dbe3ef', borderRadius: 8, background: '#fff', padding: 12 }}>
          <div style={{ fontWeight: 800, color: '#0f172a', marginBottom: 8 }}>Base do frete</div>
          {linhaDetalhe('Percentual aplicado', pctFmt(percentualAplicadoAuditoria(frete, det, resultado)), true)}
          {linhaDetalhe('Valor percentual', dinheiroMaybe(frete.valorPercentualCalculado ?? frete.valorPercentual))}
          {linhaDetalhe('R$/kg aplicado', dinheiroMaybe(frete.rsKgAplicado))}
          {linhaDetalhe('Valor kg garantia', dinheiroMaybe(frete.valorKgGarantia ?? frete.valorKg))}
          {frete.composicaoFrete === 'PESO_MAIS_PERCENTUAL' ? linhaDetalhe('Peso + percentual', dinheiroMaybe(frete.valorPesoMaisPercentual), true) : null}
          {linhaDetalhe('Frete minimo rota', dinheiroMaybe(frete.minimoRota))}
          {linhaDetalhe('Frete minimo cotacao', dinheiroMaybe(frete.freteMinimoCotacao ?? frete.minimoCotacao))}
          {linhaDetalhe('Frete minimo geral', dinheiroMaybe(frete.freteMinimoGeneralidade ?? frete.minimoGeneralidade))}
          {linhaDetalhe('Minimo aplicavel', dinheiroMaybe(frete.minimoAplicavel))}
          {linhaDetalhe('Componente vencedor', frete.componenteBase === 'pesoMaisPercentual' ? 'Peso + percentual' : (frete.componenteBase || det.componente_base || '-'), true)}
          {linhaDetalhe('Valor base', dinheiroMaybe(det.valor_base ?? frete.valorBase), true)}
        </div>
        {comparativoPesos.length ? (
          <div style={{ border: '1px solid #dbe3ef', borderRadius: 8, background: '#fff', padding: 12 }}>
            <div style={{ fontWeight: 800, color: '#0f172a', marginBottom: 8 }}>Comparativo de peso</div>
            {linhaDetalhe('Peso declarado CT-e', `${numeroFmt(det.peso_declarado_cte, 3)} kg`)}
            {linhaDetalhe('Peso cubado calculado', `${numeroFmt(det.peso_cubado_tracking, 3)} kg`)}
            {Number(det.peso_cubado_original_tracking) > 0 ? linhaDetalhe('Peso/cubagem original Tracking', numeroFmt(det.peso_cubado_original_tracking, 6)) : null}
            {Number(det.cubagem_tracking) > 0 ? linhaDetalhe('Cubagem Tracking', `${numeroFmt(det.cubagem_tracking, 6)} m³`) : null}
            {comparativoPesos.map((alt) => (
              <div key={alt.nome} style={{ borderTop: '1px solid #e2e8f0', marginTop: 8, paddingTop: 8 }}>
                {linhaDetalhe(alt.nome, dinheiroMaybe(alt.valor_calculado), alt.nome === det.melhor_comparativo_peso)}
                {linhaDetalhe('Peso usado', `${numeroFmt(alt.peso_considerado, 3)} kg`)}
                {Number(alt.cubagem_aplicada) > 0 ? linhaDetalhe('Cubagem usada', `${numeroFmt(alt.cubagem_aplicada, 6)} m³`) : null}
                {Number(alt.fator_cubagem) > 0 ? linhaDetalhe('Fator cubagem', `${numeroFmt(alt.fator_cubagem, 0)} kg/m³`) : null}
                {Number(alt.peso_cubado_calculado) > 0 ? linhaDetalhe('Peso cubado calc.', `${numeroFmt(alt.peso_cubado_calculado, 3)} kg`) : null}
                {linhaDetalhe('Diferença vs pago', dinheiroMaybe(alt.diferenca), alt.nome === det.melhor_comparativo_peso)}
              </div>
            ))}
          </div>
        ) : null}
        {comparativoTabelas.length > 1 ? (
          <div style={{ border: '1px solid #93c5fd', borderRadius: 8, background: '#eff6ff', padding: 12 }}>
            <div style={{ fontWeight: 800, color: '#0f172a', marginBottom: 4 }}>Tabela de frete aplicada</div>
            <p className="compact" style={{ marginTop: 0 }}>Todas as tabelas compatíveis foram calculadas. Selecione qual deve valer para este CT-e.</p>
            <select
              value={String(tabelaAplicada?.tabela_id || '')}
              disabled={selecionandoTabela || !onSelecionarTabela}
              onChange={(event) => {
                const escolhida = comparativoTabelas.find((alt) => String(alt.tabela_id) === event.target.value);
                if (escolhida) onSelecionarTabela?.(escolhida);
              }}
              onClick={(event) => event.stopPropagation()}
              style={{ width: '100%', marginBottom: 8 }}
              aria-label="Selecionar tabela de frete para este CT-e"
            >
              {comparativoTabelas.map((alt) => (
                <option key={alt.tabela_id || alt.variante} value={String(alt.tabela_id || '')}>
                  {alt.variante || (alt.principal ? 'Principal' : 'Alternativa')} — {dinheiroMaybe(alt.valor_calculado)}
                </option>
              ))}
            </select>
            {comparativoTabelas.map((alt) => {
              const aplicadaPorId = det.tabela_id_aplicada && String(det.tabela_id_aplicada) === String(alt.tabela_id);
              const aplicadaPorNome = !det.tabela_id_aplicada && alt.variante === det.tabela_alternativa_aplicada;
              const aplicada = aplicadaPorId || aplicadaPorNome || (!det.tabela_alternativa_aplicada && !det.tabela_id_aplicada && alt.principal);
              const rotulo = alt.principal ? `${alt.variante || 'Principal'} (principal)` : (alt.variante || 'Alternativa');
              return (
                <div key={alt.tabela_id || rotulo} style={{ borderTop: '1px solid #bfdbfe', marginTop: 8, paddingTop: 8 }}>
                  {linhaDetalhe(rotulo, dinheiroMaybe(alt.valor_calculado), aplicada)}
                  {alt.tabela_id ? linhaDetalhe('ID da tabela', alt.tabela_id) : null}
                  {linhaDetalhe('Diferença vs pago', dinheiroMaybe(alt.divergencia))}
                </div>
              );
            })}
          </div>
        ) : null}
        <div style={{ border: '1px solid #dbe3ef', borderRadius: 8, background: '#fff', padding: 12 }}>
          <div style={{ fontWeight: 800, color: '#0f172a', marginBottom: 8 }}>ICMS e totalizacao</div>
          {linhaDetalhe('Subtotal antes da emergencial', dinheiroMaybe(frete.subtotalSemEmergencial))}
          {Number(frete.taxaEmergencialPct) > 0 ? linhaDetalhe('Taxa emergencial', `${pctFmt(frete.taxaEmergencialPct)} = ${dinheiroMaybe(frete.valorEmergencial)}`, true) : null}
          {linhaDetalhe('Subtotal sem ICMS', dinheiroMaybe(det.subtotal ?? frete.subtotal), true)}
          {linhaDetalhe('Aliquota ICMS', pctFmt(det.aliquota_icms ?? frete.aliquotaIcms))}
          {linhaDetalhe('Origem aliquota', det.origem_aliquota_icms || frete.origemAliquotaIcms || '-')}
          {linhaDetalhe('UF origem/destino', `${det.uf_origem_icms || frete.ufOrigem || '-'} -> ${det.uf_destino_icms || frete.ufDestino || '-'}`)}
          {linhasCbsIbs(det.reforma).map(([rotulo, valor]) => <Fragment key={rotulo}>{linhaDetalhe(rotulo, valor, true)}</Fragment>)}
          {linhaDetalhe('ICMS', dinheiroMaybe(det.icms ?? frete.icms), true)}
          {linhaDetalhe('Total calculado', dinheiroMaybe(resultado.valor_calculado), true)}
          {linhaDetalhe('Diferenca vs pago', dinheiroMaybe(resultado.diferenca), true)}
        </div>
        <div style={{ border: '1px solid #dbe3ef', borderRadius: 8, background: '#fff', padding: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <div style={{ fontWeight: 800, color: '#0f172a' }}>Taxas</div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: '#64748b', fontWeight: 400, cursor: 'pointer' }}>
              <input type="checkbox" checked={ocultarZeradas} onChange={(e) => setOcultarZeradas(e.target.checked)} />
              Ocultar zeradas
            </label>
          </div>
          {linhaTaxa('Ad Valorem', taxas.adValorem)}
          {linhaTaxa('GRIS', taxas.gris)}
          {linhaTaxa('Pedagio', taxas.pedagio)}
          {linhaTaxa('TAS', taxas.tas)}
          {linhaTaxa('CTRC', taxas.ctrc)}
          {linhaTaxa('Taxa emergencial', valorEmergencial)}
          {linhaTaxa('TDA', taxas.tda)}
          {linhaTaxa('TDE', taxas.tde)}
          {linhaTaxa('TDR', taxas.tdr)}
          {linhaTaxa('TRT', taxas.trt)}
          {linhaTaxa('Suframa', taxas.suframa)}
          {linhaTaxa('Outras', taxas.outras)}
          {linhaTaxa('Taxas coringa (total)', taxas.taxaExtra)}
          {taxaExtraDetalhes
            .filter((taxa) => !ocultarZeradas || Number(taxa.valor) > 0)
            .map((taxa, i) => linhaDetalhe(
              `${taxa.nome || `Extra ${i + 1}`}${Number(taxa.valorPorPeso) > 0 ? ` (${dinheiroMaybe(taxa.valorPorPeso)} / ${Number(taxa.pesoBase) || 100} kg)` : ''}${Number(taxa.valorKg) > 0 ? ` (${dinheiroMaybe(taxa.valorKg)}/kg${Number(taxa.franquiaKg) > 0 ? ` acima de ${Number(taxa.franquiaKg)} kg` : ''}${Number(taxa.min) > 0 ? `, mín. ${dinheiroMaybe(taxa.min)}` : ''})` : ''}`,
              dinheiroMaybe(taxa.valor)
            ))}
          {linhaDetalhe('Total taxas', dinheiroMaybe(totalTaxas), true)}
        </div>
      </div>
    </>
  );
}

function dataBr(valor) {
  if (!valor) return '-';
  const [ano, mes, dia] = String(valor).slice(0, 10).split('-');
  return ano && mes && dia ? `${dia}/${mes}/${ano}` : valor;
}

function nomeStatus(status = '') {
  return String(status).replaceAll('_', ' ');
}

// Compartilhado entre a Gestao (distribuicao de carteiras) e a importacao de
// faturas — mesma normalizacao pros dois lados baterem o nome da mesma forma.
function normalizarNomeTransportadora(v) {
  return String(v || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

const OPCOES_FILTRO_VENCIMENTO = [
  { value: '', label: 'Todos os vencimentos' },
  { value: 'vence_10', label: 'Vencendo nos próximos 10 dias' },
  { value: 'vence_20', label: 'Vencendo nos próximos 20 dias' },
  { value: 'vence_30', label: 'Vencendo nos próximos 30 dias' },
  { value: 'vencendo', label: 'Vencendo (qualquer prazo futuro)' },
  { value: 'venceu_10', label: 'Venceu nos últimos 10 dias' },
  { value: 'venceu_20', label: 'Venceu nos últimos 20 dias' },
  { value: 'venceu_30', label: 'Venceu nos últimos 30 dias' },
  { value: 'vencida', label: 'Vencida (qualquer prazo)' },
];

function faturaNaJanelaVencimento(fatura, preset) {
  if (!preset || !fatura?.data_vencimento) return false;
  const dias = diasAte(fatura.data_vencimento);
  if (dias == null) return false;
  switch (preset) {
    case 'vence_10': return dias >= 0 && dias <= 10;
    case 'vence_20': return dias >= 0 && dias <= 20;
    case 'vence_30': return dias >= 0 && dias <= 30;
    case 'vencendo': return dias >= 0;
    case 'venceu_10': return dias < 0 && dias >= -10;
    case 'venceu_20': return dias < 0 && dias >= -20;
    case 'venceu_30': return dias < 0 && dias >= -30;
    case 'vencida': return dias < 0;
    default: return false;
  }
}

// Fatura 100% auditada: todos os CT-es vinculados já passaram pelo cálculo
// (auditados >= totais, com pelo menos 1 CT-e). Não exige "sem divergência" —
// só que o resultado já é definitivo, não tem mais nada pendente de cálculo.
// Com a contagem exata (a mesma da tela da fatura, de resumirFaturasExato) o numero gravado na fatura, que pode estar
// velho, deixa de valer: "100% auditada" na capa so aparece se a tela da fatura tambem mostra tudo calculado.
function contagemAuditoria(fatura, exato) {
  if (exato) return { total: Number(exato.total || 0), calculados: Number(exato.calculados || 0), exata: true };
  return { total: Number(fatura.ctes_totais || 0), calculados: Number(fatura.ctes_auditados || 0), exata: false };
}
function faturaTotalmenteAuditada(fatura, exato = null) {
  const { total, calculados } = contagemAuditoria(fatura, exato);
  return total > 0 && calculados >= total;
}

function situacaoPagamentoFatura(fatura) {
  if (fatura.status === 'PAGA' || fatura.status === 'PAGA_COM_DESCONTO') return 'PAGO';
  if (fatura.status === 'PAGA_COM_DIVERGENCIA') return 'PAGO_DIVERGENTE';
  if (fatura.partida || fatura.lancamento_financeiro) return 'LANCADA_FINANCEIRO';
  return 'NAO_PAGO';
}

function corAlerta(fatura) {
  const faixa = faixaVencimento(fatura);
  if (faixa === 'VENCIDA') return '#9b1111';
  if (faixa === 'CRITICO') return '#cf2f2f';
  if (faixa === 'LARANJA') return '#e67e22';
  if (faixa === 'AMARELO' || faixa === 'VENCENDO_7_DIAS') return '#b78700';
  return '#04a484';
}

// Lista com busca: digita um pedaço do nome e filtra as opções (sem acento,
// sem diferenciar maiúscula). opcoes = [{ value, label }].
function SelectBuscavel({ value, onChange, opcoes = [], placeholder = 'Digite para buscar...', style, disabled = false }) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState('');
  const ref = useRef(null);
  useEffect(() => {
    const fora = (e) => { if (ref.current && !ref.current.contains(e.target)) setAberto(false); };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, []);
  const normalizar = (texto) => String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const termo = normalizar(busca.trim());
  const filtradas = termo ? opcoes.filter((o) => normalizar(o.label).includes(termo)) : opcoes;
  const selecionada = opcoes.find((o) => String(o.value) === String(value));
  const escolher = (o) => { onChange(o.value); setAberto(false); setBusca(''); };
  return (
    <div ref={ref} style={{ position: 'relative', minWidth: 260, ...style }}>
      <input
        value={aberto ? busca : (selecionada?.label || '')}
        onChange={(e) => { setBusca(e.target.value); if (!aberto) setAberto(true); }}
        onFocus={() => { setBusca(''); setAberto(true); }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setAberto(false);
          if (e.key === 'Enter' && filtradas.length) { e.preventDefault(); escolher(filtradas[0]); }
        }}
        placeholder={placeholder}
        title={selecionada?.label || ''}
        autoComplete="off"
        disabled={disabled}
        style={{ width: '100%', boxSizing: 'border-box', textOverflow: 'ellipsis' }}
      />
      {aberto && !disabled ? (
        <div style={{ position: 'absolute', zIndex: 60, top: '100%', left: 0, right: 0, marginTop: 4, maxHeight: 280, overflowY: 'auto', background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, boxShadow: '0 8px 24px rgba(0,0,0,0.12)', minWidth: 320 }}>
          {filtradas.slice(0, 300).map((o) => {
            const ativa = String(o.value) === String(value);
            return (
              <div
                key={o.value}
                onMouseDown={(e) => { e.preventDefault(); escolher(o); }}
                style={{ padding: '7px 10px', fontSize: 13, cursor: 'pointer', borderBottom: '1px solid #f1f5f9', background: ativa ? '#eff6ff' : '#fff', fontWeight: ativa ? 700 : 500 }}
                onMouseEnter={(e) => { e.currentTarget.style.background = '#f1f5f9'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = ativa ? '#eff6ff' : '#fff'; }}
              >
                {o.label}
              </div>
            );
          })}
          {!filtradas.length ? <div style={{ padding: '8px 10px', fontSize: 12, color: '#94a3b8' }}>Nada encontrado.</div> : null}
          {filtradas.length > 300 ? <div style={{ padding: '6px 10px', fontSize: 11, color: '#94a3b8' }}>Mostrando 300. Refine a busca.</div> : null}
        </div>
      ) : null}
    </div>
  );
}

function Card({ label, value, detail, color = '#9153F0', onClick, ativo = false, titulo }) {
  return (
    <div
      className="summary-card audit-kpi"
      style={{ borderLeft: `4px solid ${color}`, ...(onClick ? { cursor: 'pointer' } : {}), ...(ativo ? { boxShadow: `0 0 0 2px ${color}`, background: '#f8fafc' } : {}) }}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      title={onClick ? (titulo || 'Clique para filtrar os CT-es') : undefined}
    >
      <span>{label}</span>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </div>
  );
}

function Status({ value }) {
  return <span className={`status-pill audit-status audit-status-${String(value || '').toLowerCase()}`}>{nomeStatus(value || '-')}</span>;
}

// Mesmo badge do Status, mas clicavel — usado no Painel pra filtrar tipo BI
// (clica no status/valor e a tela inteira recorta por ele; clica de novo tira).
function StatusClicavel({ value, ativo, onClick, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`status-pill audit-status audit-status-${String(value || '').toLowerCase()}`}
      style={{ cursor: 'pointer', border: ativo ? '2px solid #071d49' : 'none', font: 'inherit' }}
      title={ativo ? 'Clique para limpar o filtro' : 'Clique para filtrar por este valor'}
    >
      {label || nomeStatus(value || '-')}
    </button>
  );
}

function NomeClicavel({ children, ativo, onClick }) {
  return (
    <button
      type="button"
      className="btn-link"
      onClick={onClick}
      style={{ fontWeight: ativo ? 700 : 400, color: ativo ? '#071d49' : undefined, textDecoration: ativo ? 'underline' : undefined }}
      title={ativo ? 'Clique para limpar o filtro' : 'Clique para filtrar por este valor'}
    >
      {children}
    </button>
  );
}

// Configuracao do que o laudo do transportador mostra. CT-es sem calculo
// nunca viram OK — o checkbox correspondente so controla o destaque visual.
function OpcoesLaudoTransportador({ opcoes, onMudar }) {
  const marcar = (campo) => (event) => onMudar({ ...opcoes, [campo]: event.target.checked });
  return (
    <div className="hint-box compact" style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
      <strong>Laudo transportador mostra:</strong>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input type="checkbox" checked={opcoes.mostrarCobrancaMaior} onChange={marcar('mostrarCobrancaMaior')} /> Cobranca a maior
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input type="checkbox" checked={opcoes.mostrarCobrancaMenor} onChange={marcar('mostrarCobrancaMenor')} /> Cobranca a menor
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input type="checkbox" checked={opcoes.mostrarTolerancia} onChange={marcar('mostrarTolerancia')} /> CT-es dentro da tolerancia
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input type="checkbox" checked={opcoes.mostrarSemCalculo} onChange={marcar('mostrarSemCalculo')} /> Sem calculo (destacado)
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <input type="checkbox" checked={Boolean(opcoes.descontarSemCalculo)} onChange={marcar('descontarSemCalculo')} /> Incluir CT-es sem cálculo no desconto (frete integral)
      </label>
      {opcoes.descontarSemCalculo && <span>Esses CT-es sairão no laudo como “Sem tabela negociada”.</span>}
    </div>
  );
}

function Dashboard({ state }) {
  const resumo = useMemo(() => calcularDashboard(state.faturas), [state.faturas]);
  const boletosSemArquivo = state.boletos.filter((item) => ['PENDENTE', 'SEM_BOLETO'].includes(item.status)).length;
  const solicitacoesForaSla = state.solicitacoes.filter((item) => statusSla(item) === 'FORA_SLA').length;

  return (
    <>
      <div className="audit-section-title">Faturas</div>
      <div className="summary-strip audit-summary-grid">
        <Card label="Recebidas" value={resumo.recebidas} />
        <Card label="Em auditoria" value={resumo.emAuditoria} color="#315ee7" />
        <Card label="Aguardando transportadora" value={resumo.aguardandoTransportadora} color="#e67e22" />
        <Card label="Aguardando nova fatura" value={resumo.aguardandoNovaFatura} color="#b78700" />
        <Card label="Prontas para pagamento" value={resumo.prontas} color="#04a484" />
        <Card label="Enviadas ao financeiro" value={resumo.enviadas} color="#315ee7" />
        <Card label="Pagas" value={resumo.pagas} color="#14733b" />
        <Card label="Vencidas" value={resumo.vencidas} color="#9b1111" />
        <Card label="Vencendo em 3 dias" value={resumo.vencendo3} color="#e67e22" />
        <Card label="Vencendo em 7 dias" value={resumo.vencendo7} color="#b78700" />
      </div>

      <div className="audit-section-title">Financeiro</div>
      <div className="summary-strip audit-summary-grid">
        <Card label="Valor auditado" value={dinheiro(resumo.valorAuditado)} />
        <Card label="Valor divergente" value={dinheiro(resumo.valorDivergente)} color="#9b1111" />
        <Card label="Valor recuperado" value={dinheiro(resumo.valorRecuperado)} color="#04a484" />
        <Card label="Aguardando retorno" value={dinheiro(resumo.valorAguardando)} color="#e67e22" />
        <Card label="Pronto para pagamento" value={dinheiro(resumo.valorPronto)} color="#04a484" />
        <Card label="Enviado ao financeiro" value={dinheiro(resumo.valorEnviado)} color="#315ee7" />
        <Card label="Valor pago" value={dinheiro(resumo.valorPago)} color="#14733b" />
        <Card label="Sem boleto" value={boletosSemArquivo} color="#9b1111" />
        <Card label="Solicitacoes fora SLA" value={solicitacoesForaSla} color="#9b1111" />
      </div>

      <div className="audit-section-title">Operacao da auditoria</div>
      <div className="summary-strip audit-summary-grid">
        <Card label="CT-es auditados" value={resumo.ctesAuditados} />
        <Card label="CT-es divergentes" value={resumo.ctesDivergentes} color="#9b1111" />
        <Card label="CT-es sem calculo" value={resumo.ctesSemCalculo} color="#e67e22" />
        <Card label="CT-es sem tabela" value={resumo.ctesSemTabela} color="#b78700" />
      </div>
    </>
  );
}

const JANELA_VENCIMENTO_OPCOES = [7, 10, 15, 20, 30];
const A_VENCER_ALERTA_DIAS = 10;
const ATRASO_MAX_ALERTA_DIAS = 60; // atrasadas: so ate 2 meses para tras
// "Lancada"/"paga" nao e o campo status (RECEBIDA/COM_DIVERGENCIA/...) — e o
// status de PAGAMENTO (situacaoPagamentoFatura, mesmo usado na coluna
// "Pagamento" da lista de faturas), que depende de lancamento_financeiro/
// partida/data_pagamento, nao so do status principal da fatura.
const STATUS_PAGAMENTO_PAGAS = new Set(['PAGO', 'PAGO_DIVERGENTE']);
const STATUS_PAGAMENTO_LANCADAS = new Set(['LANCADA_FINANCEIRO', 'PARTIDA_LANCADA']);
// Mesmos rotulos do filtro "Pagamento" da aba Faturas — pra nao inventar
// texto novo pra situacao que ja tem nome definido em outro lugar da tela.
const ROTULO_PAGAMENTO = {
  PAGO: 'Pago',
  PAGO_DIVERGENTE: 'Pago com divergencia',
  PARTIDA_LANCADA: 'Partida lancada (aguardando)',
  LANCADA_FINANCEIRO: 'Lancada no financeiro (aguardando)',
  NAO_PAGO: 'Nao pago',
};
// "Liberada" = passou da auditoria pro fluxo de pagamento. Se isso aconteceu
// sem 100% dos CT-es auditados, alguem pulou etapa.
const STATUS_LIBERADAS = new Set(['PRONTA_PARA_PAGAMENTO', 'LIBERADA_COM_DESCONTO', 'ENVIADA_AO_FINANCEIRO', 'PAGA', 'PAGA_COM_DESCONTO', 'PAGA_COM_DIVERGENCIA']);
// Fatura em aberto sem o Id do OMS: nao consegue ser liberada no OMS/SAP (importe o Id pela planilha da Verum).
const semIdOms = (f) => Boolean(f) && !ENCERRADOS.has(f.status) && !String(f.status || '').startsWith('PAGA') && !omsInvoiceIdValido(f.oms_invoice_id);
// Gerar o laudo pro transportador marca AGUARDANDO_TRANSPORTADORA, exceto
// quando a fatura ja esta mais adiante no fluxo (reimprimir o laudo nao pode
// fazer uma fatura ja liberada/paga/cancelada "voltar" de status).
const STATUS_NAO_REGREDIR_LAUDO = new Set([
  'AGUARDANDO_APROVACAO_GESTAO', 'PRONTA_PARA_PAGAMENTO', 'LIBERADA_COM_DESCONTO',
  'ENVIADA_AO_FINANCEIRO', 'PAGA', 'PAGA_COM_DESCONTO', 'PAGA_COM_DIVERGENCIA',
  'TRATADA', 'CANCELADA', 'SUBSTITUIDA',
]);
const TOLERANCIA_DESCONTO_PENDENTE = 1; // abaixo disso nao vale a pena cobrar justificativa

// Chave pra cruzar fatura x protocolo de desconto: numero (sem zeros a
// esquerda) + transportadora normalizada — mesmo cuidado do bug de faturas
// com numero repetido entre transportadoras diferentes (ver auditoriaFretesImport).
function chaveFaturaTransportadora(numeroFatura, transportadora) {
  const numero = String(numeroFatura || '').trim().toUpperCase().replace(/^0+(?=.)/, '');
  return `${numero}::${normalizarNomeTransportadora(transportadora)}`;
}

// Painel de acompanhamento diario: "quantas faturas vencem nos proximos N dias,
// quantas ja foram lancadas/pagas, quem esta com mais pendencia, quem liberou
// sem auditar, quem tem desconto calculado sem confirmacao" — janela e filtros
// configuraveis em vez dos cards fixos (3/7 dias) do Dashboard.
// Filtros do Painel vem de fora (useState no componente pai) em vez de
// nascerem aqui dentro: a aba some quando troca pra Faturas (deixa de
// renderizar), entao um useState local resetaria tudo ao voltar. Vindos de
// cima, sobrevivem a troca de aba — "ir pra Faturas e voltar com o mesmo
// filtro" funciona sem precisar de localStorage/URL.
function PainelAcompanhamento({
  state, onIrParaFaturas,
  janelaDias, setJanelaDias,
  auditorFiltro, setAuditorFiltro,
  statusFiltro, setStatusFiltro,
  pagamentoFiltro, setPagamentoFiltro,
  transportadoraFiltro, setTransportadoraFiltro,
  dataInicio, setDataInicio,
  dataFim, setDataFim,
  somenteAbertas, setSomenteAbertas,
  fornecedorFiltro, setFornecedorFiltro,
}) {
  const [protocolos, setProtocolos] = useState(null);
  const [erroProtocolos, setErroProtocolos] = useState('');

  // Clique-pra-filtrar tipo BI: qualquer badge/nome (status, pagamento,
  // auditor, transportadora) na tabela vira um filtro — clicar de novo no
  // mesmo valor limpa o filtro (toggle).
  const alternarFiltro = (setter, valorAtual) => (valor) => setter(valorAtual === valor ? '' : valor);
  const temFiltroAtivo = Boolean(auditorFiltro || statusFiltro || pagamentoFiltro || transportadoraFiltro || dataInicio || dataFim || fornecedorFiltro);
  const limparTodosFiltros = () => {
    setAuditorFiltro(''); setStatusFiltro(''); setPagamentoFiltro(''); setTransportadoraFiltro(''); setDataInicio(''); setDataFim(''); setFornecedorFiltro('');
  };

  useEffect(() => {
    let ativo = true;
    listarProtocolosComDesconto()
      .then((lista) => { if (ativo) setProtocolos(lista || []); })
      .catch((error) => { if (ativo) { setProtocolos([]); setErroProtocolos(error.message || String(error)); } });
    return () => { ativo = false; };
  }, []);

  const descontoConfirmadoPorFatura = useMemo(() => {
    const mapa = new Map();
    (protocolos || []).forEach((item) => {
      const chave = chaveFaturaTransportadora(item.numero_fatura, item.transportadora);
      mapa.set(chave, (mapa.get(chave) || 0) + Number(item.desconto_total || 0));
    });
    return mapa;
  }, [protocolos]);

  const hoje = useMemo(() => new Date(), []);
  const faturas = state.faturas || [];

  const auditores = useMemo(() => (
    [...new Set(faturas.map((item) => item.auditor_nome).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  ), [faturas]);

  // Filtro de periodo (opcional) restringe por data de vencimento; sem ele,
  // a janela de dias (abaixo) decide o recorte.
  const faturasFiltradas = useMemo(() => faturas.filter((item) => {
    if (auditorFiltro && (item.auditor_nome || 'SEM AUDITOR DEFINIDO') !== auditorFiltro) return false;
    if (statusFiltro && item.status !== statusFiltro) return false;
    if (pagamentoFiltro && situacaoPagamentoFatura(item) !== pagamentoFiltro) return false;
    if (transportadoraFiltro && item.transportadora !== transportadoraFiltro) return false;
    if (dataInicio && (!item.data_vencimento || item.data_vencimento < dataInicio)) return false;
    if (dataFim && (!item.data_vencimento || item.data_vencimento > dataFim)) return false;
    if (fornecedorFiltro === 'AGUARDANDO' && item.confirmacao_transportador_status !== 'ENVIADO') return false;
    if (fornecedorFiltro === 'APROVADA' && item.confirmacao_transportador_status !== 'APROVADO') return false;
    if (fornecedorFiltro === 'NAO_ENVIADO' && item.confirmacao_transportador_status) return false;
    return true;
  }), [faturas, auditorFiltro, statusFiltro, pagamentoFiltro, transportadoraFiltro, dataInicio, dataFim]);

  // Janela: vencimento dentro de N dias — inclui as ja vencidas (dias negativo),
  // pra ficar visivel quem passou do prazo sem ser preciso trocar de aba.
  const naJanela = useMemo(() => faturasFiltradas.filter((item) => {
    if (!item.data_vencimento) return false;
    const dias = diasAte(item.data_vencimento, hoje);
    return dias != null && dias <= janelaDias;
  }), [faturasFiltradas, janelaDias, hoje]);

  const naJanelaAbertas = useMemo(() => naJanela.filter((item) => !ENCERRADOS.has(item.status)), [naJanela]);
  const naJanelaVisivel = somenteAbertas ? naJanelaAbertas : naJanela;

  const vencidas = naJanelaAbertas.filter((item) => diasAte(item.data_vencimento, hoje) < 0);
  const pagas = naJanela.filter((item) => STATUS_PAGAMENTO_PAGAS.has(situacaoPagamentoFatura(item)));
  const lancadas = naJanela.filter((item) => STATUS_PAGAMENTO_LANCADAS.has(situacaoPagamentoFatura(item)));
  const comDivergencia = naJanelaAbertas.filter((item) => item.status === 'COM_DIVERGENCIA');
  const aguardandoAprovacaoGestao = naJanelaAbertas.filter((item) => item.status === 'AGUARDANDO_APROVACAO_GESTAO');
  const aguardandoConfirmacaoTransportador = naJanelaAbertas.filter((item) => item.confirmacao_transportador_status === 'ENVIADO');
  const confirmadasPeloTransportador = naJanela.filter((item) => item.confirmacao_transportador_status === 'APROVADO');
  // Quanto tempo cada uma esta parada esperando o fornecedor — pra saber quem
  // esta demorando demais, nao so quantas tem.
  const aguardandoFornecedorComDias = useMemo(() => aguardandoConfirmacaoTransportador
    .map((item) => ({
      item,
      dias: item.confirmacao_transportador_enviado_em
        ? Math.floor((hoje.getTime() - new Date(item.confirmacao_transportador_enviado_em).getTime()) / 86400000)
        : null,
    }))
    .sort((a, b) => (b.dias ?? -1) - (a.dias ?? -1)), [aguardandoConfirmacaoTransportador, hoje]);
  const diasEsperaMaximo = aguardandoFornecedorComDias[0]?.dias ?? 0;
  const diasEsperaMedio = aguardandoFornecedorComDias.length
    ? Math.round(aguardandoFornecedorComDias.reduce((acc, item) => acc + (item.dias || 0), 0) / aguardandoFornecedorComDias.length)
    : 0;
  const semAuditor = naJanelaAbertas.filter((item) => !item.auditor_nome);
  const valorTotalJanela = naJanela.reduce((acc, item) => acc + Number(item.valor_fatura || 0), 0);
  const valorAbertoJanela = naJanelaAbertas.reduce((acc, item) => acc + Number(item.valor_fatura || 0), 0);

  // Situacao de pagamento (Pago/Pago com divergencia/Partida lancada/Lancada
  // no financeiro/Nao pago) — mesmas 5 categorias do filtro "Pagamento" da
  // aba Faturas. Diferente do "Por status" acima, que mistura status bruto
  // importado do Verum (Disponivel/Indisponivel/...) com o status do nosso
  // fluxo — aqui e so o que interessa pra saber se foi pago ou nao.
  const porPagamento = useMemo(() => {
    const mapa = new Map();
    naJanela.forEach((item) => {
      const situacao = situacaoPagamentoFatura(item);
      const atual = mapa.get(situacao) || { situacao, qtd: 0, valor: 0 };
      atual.qtd += 1;
      atual.valor += Number(item.valor_fatura || 0);
      mapa.set(situacao, atual);
    });
    const ordem = ['NAO_PAGO', 'LANCADA_FINANCEIRO', 'PARTIDA_LANCADA', 'PAGO', 'PAGO_DIVERGENTE'];
    return [...mapa.values()].sort((a, b) => ordem.indexOf(a.situacao) - ordem.indexOf(b.situacao));
  }, [naJanela]);

  const porAuditor = useMemo(() => {
    const mapa = new Map();
    naJanela.forEach((item) => {
      const nome = item.auditor_nome || 'SEM AUDITOR DEFINIDO';
      const atual = mapa.get(nome) || {
        nome, total: 0, abertas: 0, vencidas: 0, pagas: 0, lancadas: 0, divergencia: 0, valorAberto: 0,
      };
      atual.total += 1;
      const dias = diasAte(item.data_vencimento, hoje);
      const aberta = !ENCERRADOS.has(item.status);
      if (aberta) { atual.abertas += 1; atual.valorAberto += Number(item.valor_fatura || 0); }
      if (aberta && dias != null && dias < 0) atual.vencidas += 1;
      const situacaoPagamento = situacaoPagamentoFatura(item);
      if (STATUS_PAGAMENTO_PAGAS.has(situacaoPagamento)) atual.pagas += 1;
      if (STATUS_PAGAMENTO_LANCADAS.has(situacaoPagamento)) atual.lancadas += 1;
      if (item.status === 'COM_DIVERGENCIA') atual.divergencia += 1;
      mapa.set(nome, atual);
    });
    return [...mapa.values()].sort((a, b) => b.vencidas - a.vencidas || b.abertas - a.abertas);
  }, [naJanela, hoje]);

  const listaRisco = useMemo(() => (
    naJanelaVisivel.slice().sort((a, b) => diasAte(a.data_vencimento, hoje) - diasAte(b.data_vencimento, hoje))
  ), [naJanelaVisivel, hoje]);

  // Laudo de pendencias: exporta exatamente a lista que esta na tela (respeita
  // os filtros ativos), agrupada por auditor — pra mandar pro auditor (ou pra
  // Carol/gestao) o "isso aqui esta parado, resolve" sem precisar printar tela.
  const baixarLaudoPendenciasPainel = () => {
    const porAuditorLaudo = new Map();
    listaRisco.forEach((item) => {
      const nome = item.auditor_nome || 'SEM AUDITOR DEFINIDO';
      if (!porAuditorLaudo.has(nome)) porAuditorLaudo.set(nome, []);
      porAuditorLaudo.get(nome).push(item);
    });
    const gruposOrdenados = [...porAuditorLaudo.entries()].sort((a, b) => b[1].length - a[1].length);
    const valorTotal = listaRisco.reduce((acc, item) => acc + Number(item.valor_fatura || 0), 0);
    const blocos = gruposOrdenados.map(([nome, itens]) => {
      const linhas = itens.map((item) => {
        const dias = diasAte(item.data_vencimento, hoje);
        const vencida = dias != null && dias < 0 && !ENCERRADOS.has(item.status);
        return `<tr>
          <td>${escapeHtmlAuditoria(item.numero_fatura || '-')}</td>
          <td>${escapeHtmlAuditoria(item.transportadora || '-')}</td>
          <td>${escapeHtmlAuditoria(dataBr(item.data_vencimento))}</td>
          <td style="color:${vencida ? '#b91c1c' : (dias <= 3 ? '#b45309' : '#334155')};font-weight:700">${dias}</td>
          <td>${escapeHtmlAuditoria(nomeStatus(item.status))}</td>
          <td>${escapeHtmlAuditoria(ROTULO_PAGAMENTO[situacaoPagamentoFatura(item)] || '-')}</td>
          <td>${escapeHtmlAuditoria(dinheiro(item.valor_fatura))}</td>
        </tr>`;
      }).join('');
      const valorGrupo = itens.reduce((acc, item) => acc + Number(item.valor_fatura || 0), 0);
      return `<section>
        <h2>${escapeHtmlAuditoria(nome)} <small>${itens.length} fatura(s) · ${escapeHtmlAuditoria(dinheiro(valorGrupo))}</small></h2>
        <table><thead><tr><th>Fatura</th><th>Transportadora</th><th>Vencimento</th><th>Dias</th><th>Status</th><th>Pagamento</th><th>Valor</th></tr></thead>
        <tbody>${linhas}</tbody></table>
      </section>`;
    }).join('');
    const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Laudo de pendencias - Auditoria de Fretes</title>
<style>
body{margin:0;background:#eef3f9;color:#0f172a;font-family:Arial,Helvetica,sans-serif}
.wrap{max-width:1000px;margin:24px auto;padding:0 16px}
header{background:#06183d;color:#fff;padding:24px 30px;border-radius:14px 14px 0 0}
header h1{margin:0 0 6px;font-size:22px}header p{margin:2px 0;color:#cbd5e1;font-size:13px}
.resumo{display:flex;gap:14px;flex-wrap:wrap;background:#fff;padding:16px 30px;border:1px solid #dbe3ef;border-top:0}
.resumo .card{border:1px solid #dbe3ef;border-radius:9px;padding:10px 14px}
.resumo .card small{display:block;color:#64748b}.resumo .card strong{font-size:18px}
section{background:#fff;border:1px solid #dbe3ef;border-top:0;padding:18px 30px}
section h2{margin:0 0 10px;font-size:16px;color:#06183d}section h2 small{font-weight:400;color:#64748b;font-size:12px;margin-left:8px}
table{width:100%;border-collapse:collapse;font-size:12px}
th{text-align:left;background:#f1f5f9;padding:8px;border-bottom:1px solid #cbd5e1}
td{padding:8px;border-bottom:1px solid #e2e8f0}
footer{background:#fff;border:1px solid #dbe3ef;border-top:0;border-radius:0 0 14px 14px;padding:14px 30px;color:#64748b;font-size:12px}
</style></head><body><div class="wrap">
<header>
  <h1>Laudo de pendencias — Auditoria de Fretes</h1>
  <p>Gerado em ${new Date().toLocaleString('pt-BR')} · janela de ${janelaDias} dias${auditorFiltro ? ` · auditor: ${escapeHtmlAuditoria(auditorFiltro)}` : ''}${statusFiltro ? ` · status: ${escapeHtmlAuditoria(nomeStatus(statusFiltro))}` : ''}${pagamentoFiltro ? ` · pagamento: ${escapeHtmlAuditoria(ROTULO_PAGAMENTO[pagamentoFiltro] || '')}` : ''}</p>
</header>
<div class="resumo">
  <div class="card"><small>Faturas</small><strong>${listaRisco.length}</strong></div>
  <div class="card"><small>Auditores</small><strong>${porAuditorLaudo.size}</strong></div>
  <div class="card"><small>Valor total</small><strong>${escapeHtmlAuditoria(dinheiro(valorTotal))}</strong></div>
</div>
${blocos || '<section>Nenhuma fatura na janela/filtros selecionados.</section>'}
<footer>Central Fretes · Painel de acompanhamento diario da Auditoria de Fretes.</footer>
</div></body></html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `laudo_pendencias_${new Date().toISOString().slice(0, 10)}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  // Desconto calculado pela auditoria (valor_fatura - calculado, quando cobraram
  // a mais) x desconto confirmado pelo protocolo enviado ao Financeiro. Sobra
  // = cobraram a mais, a auditoria já calculou, mas ninguém protocolou/justificou.
  const descontos = useMemo(() => naJanela.map((item) => {
    const calculado = Math.max(Number(item.diferenca || 0), 0);
    const confirmado = descontoConfirmadoPorFatura.get(chaveFaturaTransportadora(item.numero_fatura, item.transportadora)) || 0;
    const pendente = Number((calculado - confirmado).toFixed(2));
    return { fatura: item, calculado, confirmado, pendente: pendente > 0 ? pendente : 0 };
  }), [naJanela, descontoConfirmadoPorFatura]);

  const descontoCalculadoTotal = descontos.reduce((acc, item) => acc + item.calculado, 0);
  const descontoConfirmadoTotal = descontos.reduce((acc, item) => acc + item.confirmado, 0);
  const descontosPendentes = descontos
    .filter((item) => item.pendente >= TOLERANCIA_DESCONTO_PENDENTE)
    .sort((a, b) => b.pendente - a.pendente);
  const descontoPendenteTotal = descontosPendentes.reduce((acc, item) => acc + item.pendente, 0);

  // Alertas de auditor: fatura liberada pro pagamento sem 100% dos CT-es
  // auditados, e fatura parada com auditor definido mas nenhum CT-e tocado.
  const liberadasSemAuditoriaCompleta = useMemo(() => naJanela.filter((item) => (
    STATUS_LIBERADAS.has(item.status)
    && Number(item.ctes_totais || 0) > 0
    && Number(item.ctes_auditados || 0) < Number(item.ctes_totais || 0)
  )), [naJanela]);

  const semNenhumaAuditoria = useMemo(() => naJanela.filter((item) => (
    !ENCERRADOS.has(item.status)
    && item.auditor_nome
    && Number(item.ctes_totais || 0) > 0
    && Number(item.ctes_auditados || 0) === 0
  )), [naJanela]);

  const alertasPorAuditor = useMemo(() => {
    const mapa = new Map();
    const registrar = (item, campo) => {
      const nome = item.auditor_nome || 'SEM AUDITOR DEFINIDO';
      const atual = mapa.get(nome) || { nome, liberouSemAuditar: 0, semTocar: 0 };
      atual[campo] += 1;
      mapa.set(nome, atual);
    };
    liberadasSemAuditoriaCompleta.forEach((item) => registrar(item, 'liberouSemAuditar'));
    semNenhumaAuditoria.forEach((item) => registrar(item, 'semTocar'));
    return [...mapa.values()].sort((a, b) => (b.liberouSemAuditar + b.semTocar) - (a.liberouSemAuditar + a.semTocar));
  }, [liberadasSemAuditoriaCompleta, semNenhumaAuditoria]);

  const alertasDetalhe = useMemo(() => [
    ...liberadasSemAuditoriaCompleta.map((item) => ({ item, motivo: 'Liberada sem 100% auditado' })),
    ...semNenhumaAuditoria.map((item) => ({ item, motivo: 'Sem nenhum CT-e auditado' })),
  ].sort((a, b) => diasAte(a.item.data_vencimento, hoje) - diasAte(b.item.data_vencimento, hoje)), [liberadasSemAuditoriaCompleta, semNenhumaAuditoria, hoje]);

  return (
    <>
      <div className="table-card" style={{ marginBottom: 16 }}>
        <div className="panel-title audit-table-title">Filtros</div>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label className="field">Janela de vencimento
            <select value={janelaDias} onChange={(e) => setJanelaDias(Number(e.target.value))}>
              {JANELA_VENCIMENTO_OPCOES.map((n) => <option key={n} value={n}>{n} dias</option>)}
            </select>
          </label>
          <label className="field">Auditor
            <select value={auditorFiltro} onChange={(e) => setAuditorFiltro(e.target.value)}>
              <option value="">Todos</option>
              {auditores.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
              <option value="SEM AUDITOR DEFINIDO">SEM AUDITOR DEFINIDO</option>
            </select>
          </label>
          <label className="field">Retorno do fornecedor
            <select value={fornecedorFiltro} onChange={(e) => setFornecedorFiltro(e.target.value)}>
              <option value="">Todos</option>
              <option value="AGUARDANDO">Aguardando retorno</option>
              <option value="APROVADA">Confirmada pelo fornecedor</option>
              <option value="NAO_ENVIADO">Laudo nao enviado</option>
            </select>
          </label>
          <label className="field">Vencimento de<input type="date" value={dataInicio} onChange={(e) => setDataInicio(e.target.value)} /></label>
          <label className="field">ate<input type="date" value={dataFim} onChange={(e) => setDataFim(e.target.value)} /></label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, paddingBottom: 8 }}>
            <input type="checkbox" checked={somenteAbertas} onChange={(e) => setSomenteAbertas(e.target.checked)} />
            Só faturas em aberto
          </label>
          {temFiltroAtivo && (
            <button type="button" className="btn-secondary" onClick={limparTodosFiltros}>Limpar filtros</button>
          )}
          {onIrParaFaturas && (
            <button
              type="button"
              className="btn-primary"
              onClick={() => onIrParaFaturas({
                status: statusFiltro,
                filtroPagamento: pagamentoFiltro,
                auditorFiltro,
                filtro: transportadoraFiltro,
                vencimentoInicio: dataInicio,
                vencimentoFim: dataFim,
              })}
            >
              Ver faturas com estes filtros →
            </button>
          )}
        </div>
        {temFiltroAtivo && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10, fontSize: 12, color: '#64748b', alignItems: 'center' }}>
            <span>Filtrando por:</span>
            {auditorFiltro && <span className="status-pill dark">{auditorFiltro} <button type="button" onClick={() => setAuditorFiltro('')} style={{ border: 0, background: 'none', color: 'inherit', cursor: 'pointer', marginLeft: 4 }}>×</button></span>}
            {statusFiltro && <span className="status-pill dark">{nomeStatus(statusFiltro)} <button type="button" onClick={() => setStatusFiltro('')} style={{ border: 0, background: 'none', color: 'inherit', cursor: 'pointer', marginLeft: 4 }}>×</button></span>}
            {pagamentoFiltro && <span className="status-pill dark">{nomeStatus(pagamentoFiltro)} <button type="button" onClick={() => setPagamentoFiltro('')} style={{ border: 0, background: 'none', color: 'inherit', cursor: 'pointer', marginLeft: 4 }}>×</button></span>}
            {transportadoraFiltro && <span className="status-pill dark">{transportadoraFiltro} <button type="button" onClick={() => setTransportadoraFiltro('')} style={{ border: 0, background: 'none', color: 'inherit', cursor: 'pointer', marginLeft: 4 }}>×</button></span>}
            {fornecedorFiltro && <span className="status-pill dark">Fornecedor: {fornecedorFiltro === 'AGUARDANDO' ? 'Aguardando' : fornecedorFiltro === 'APROVADA' ? 'Confirmada' : 'Nao enviado'} <button type="button" onClick={() => setFornecedorFiltro('')} style={{ border: 0, background: 'none', color: 'inherit', cursor: 'pointer', marginLeft: 4 }}>×</button></span>}
          </div>
        )}
      </div>

      <div className="audit-section-title">Na janela de {janelaDias} dias{auditorFiltro ? ` · ${auditorFiltro}` : ''}</div>
      <div className="summary-strip audit-summary-grid">
        <Card label="Faturas na janela" value={naJanela.length} />
        <Card label="Em aberto" value={naJanelaAbertas.length} color="#315ee7" />
        <Card label="Vencidas (sem pagar)" value={vencidas.length} color="#9b1111" />
        <Card label="Com divergencia" value={comDivergencia.length} color="#e67e22" />
        <Card label="Aguardando aprovacao gestao" value={aguardandoAprovacaoGestao.length} color="#9b1111" />
        <Card label="Aguardando confirmacao do fornecedor" value={aguardandoConfirmacaoTransportador.length} color="#e67e22" />
        <Card label="Espera maxima (dias)" value={diasEsperaMaximo} color={diasEsperaMaximo > 5 ? '#9b1111' : '#e67e22'} />
        <Card label="Espera media (dias)" value={diasEsperaMedio} color="#e67e22" />
        <Card label="Confirmadas pelo fornecedor" value={confirmadasPeloTransportador.length} color="#14733b" />
        <Card label="Sem auditor" value={semAuditor.length} color="#9b1111" />
        <Card label="Lancadas no financeiro" value={lancadas.length} color="#315ee7" />
        <Card label="Pagas" value={pagas.length} color="#14733b" />
        <Card label="Valor total na janela" value={dinheiro(valorTotalJanela)} />
        <Card label="Valor em aberto" value={dinheiro(valorAbertoJanela)} color="#9b1111" />
      </div>

      <div className="audit-section-title">Por situacao de pagamento</div>
      <SimpleTable
        headers={['Pagamento', 'Qtd', 'Valor']}
        rows={porPagamento.map((item) => [
          <StatusClicavel key="p" value={item.situacao} label={ROTULO_PAGAMENTO[item.situacao]} ativo={pagamentoFiltro === item.situacao} onClick={() => alternarFiltro(setPagamentoFiltro, pagamentoFiltro)(item.situacao)} />,
          item.qtd,
          dinheiro(item.valor),
        ])}
        empty="Nenhuma fatura na janela selecionada."
      />

      <div className="audit-section-title">Por auditor</div>
      <SimpleTable
        headers={['Auditor', 'Em aberto', 'Vencidas', 'Com divergencia', 'Lancadas', 'Pagas', 'Valor em aberto', '']}
        rows={porAuditor.map((item) => [
          <NomeClicavel key="n" ativo={auditorFiltro === item.nome} onClick={() => alternarFiltro(setAuditorFiltro, auditorFiltro)(item.nome)}>{item.nome}</NomeClicavel>,
          item.abertas,
          item.vencidas,
          item.divergencia,
          item.lancadas,
          item.pagas,
          dinheiro(item.valorAberto),
          onIrParaFaturas ? (
            <button
              key="ir"
              type="button"
              className="btn-secondary"
              onClick={() => onIrParaFaturas({
                status: statusFiltro, filtroPagamento: pagamentoFiltro, auditorFiltro: item.nome, filtro: transportadoraFiltro,
                vencimentoInicio: dataInicio, vencimentoFim: dataFim,
              })}
            >
              Ver faturas
            </button>
          ) : null,
        ])}
        empty="Nenhuma fatura na janela selecionada."
      />

      <div className="audit-section-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span>Faturas na janela — por vencimento{somenteAbertas ? ' (em aberto)' : ''}</span>
        <button type="button" className="btn-secondary" disabled={!listaRisco.length} onClick={baixarLaudoPendenciasPainel}>Gerar laudo de pendencias</button>
      </div>
      <SimpleTable
        headers={['Fatura', 'Transportadora', 'Auditor', 'Vencimento', 'Dias', 'Status', 'Pagamento', 'Valor']}
        rows={listaRisco.map((item) => {
          const dias = diasAte(item.data_vencimento, hoje);
          const vencida = dias != null && dias < 0 && !ENCERRADOS.has(item.status);
          const situacaoPagamento = situacaoPagamentoFatura(item);
          return [
            item.numero_fatura,
            <NomeClicavel key="t" ativo={transportadoraFiltro === item.transportadora} onClick={() => alternarFiltro(setTransportadoraFiltro, transportadoraFiltro)(item.transportadora)}>{item.transportadora}</NomeClicavel>,
            item.auditor_nome
              ? <NomeClicavel key="a" ativo={auditorFiltro === item.auditor_nome} onClick={() => alternarFiltro(setAuditorFiltro, auditorFiltro)(item.auditor_nome)}>{item.auditor_nome}</NomeClicavel>
              : <strong className="error-text">SEM AUDITOR</strong>,
            dataBr(item.data_vencimento),
            <span key="d" style={{ fontWeight: 700, color: vencida ? '#9b1111' : (dias <= 3 ? '#e67e22' : undefined) }}>{dias}</span>,
            <StatusClicavel key="st" value={item.status} ativo={statusFiltro === item.status} onClick={() => alternarFiltro(setStatusFiltro, statusFiltro)(item.status)} />,
            <StatusClicavel key="pg" value={situacaoPagamento} label={ROTULO_PAGAMENTO[situacaoPagamento]} ativo={pagamentoFiltro === situacaoPagamento} onClick={() => alternarFiltro(setPagamentoFiltro, pagamentoFiltro)(situacaoPagamento)} />,
            dinheiro(item.valor_fatura),
          ];
        })}
        empty="Nenhuma fatura na janela selecionada."
      />

      <div className="audit-section-title">Aguardando retorno do fornecedor — por tempo de espera</div>
      <SimpleTable
        headers={['Fatura', 'Transportadora', 'Auditor', 'Laudo enviado em', 'Dias aguardando', 'Valor']}
        rows={aguardandoFornecedorComDias.map(({ item, dias }) => [
          item.numero_fatura,
          <NomeClicavel key="t" ativo={transportadoraFiltro === item.transportadora} onClick={() => alternarFiltro(setTransportadoraFiltro, transportadoraFiltro)(item.transportadora)}>{item.transportadora}</NomeClicavel>,
          item.auditor_nome
            ? <NomeClicavel key="a" ativo={auditorFiltro === item.auditor_nome} onClick={() => alternarFiltro(setAuditorFiltro, auditorFiltro)(item.auditor_nome)}>{item.auditor_nome}</NomeClicavel>
            : <strong className="error-text">SEM AUDITOR</strong>,
          dataBr(item.confirmacao_transportador_enviado_em),
          <strong key="d" style={{ color: dias >= 5 ? '#9b1111' : (dias >= 2 ? '#b45309' : undefined) }}>{dias ?? '—'}</strong>,
          dinheiro(item.valor_fatura),
        ])}
        empty="Nenhuma fatura aguardando retorno do fornecedor na janela selecionada."
      />

      <div className="audit-section-title">Alertas de auditoria — quem passou fatura sem auditar</div>
      <p style={{ margin: '0 0 10px', fontSize: 13, color: '#64748b' }}>
        "Liberou sem auditar" = status ja avancou pra pagamento (pronta/enviada/paga) mas nem todos os CT-es tem calculo AMD.
        "Sem tocar" = fatura com auditor definido, ainda aberta, e nenhum CT-e auditado ate agora.
      </p>
      <div className="summary-strip audit-summary-grid">
        <Card label="Liberadas sem 100% auditado" value={liberadasSemAuditoriaCompleta.length} color="#9b1111" />
        <Card label="Sem nenhum CT-e auditado" value={semNenhumaAuditoria.length} color="#e67e22" />
      </div>
      <SimpleTable
        headers={['Auditor', 'Liberou sem auditar', 'Sem tocar']}
        rows={alertasPorAuditor.map((item) => [
          <NomeClicavel key="n" ativo={auditorFiltro === item.nome} onClick={() => alternarFiltro(setAuditorFiltro, auditorFiltro)(item.nome)}>{item.nome}</NomeClicavel>,
          item.liberouSemAuditar,
          item.semTocar,
        ])}
        empty="Nenhum alerta na janela selecionada."
      />
      <SimpleTable
        headers={['Fatura', 'Transportadora', 'Auditor', 'Status', 'CT-es auditados', 'Motivo', 'Vencimento']}
        rows={alertasDetalhe.map(({ item, motivo }) => [
          item.numero_fatura,
          <NomeClicavel key="t" ativo={transportadoraFiltro === item.transportadora} onClick={() => alternarFiltro(setTransportadoraFiltro, transportadoraFiltro)(item.transportadora)}>{item.transportadora}</NomeClicavel>,
          item.auditor_nome
            ? <NomeClicavel key="a" ativo={auditorFiltro === item.auditor_nome} onClick={() => alternarFiltro(setAuditorFiltro, auditorFiltro)(item.auditor_nome)}>{item.auditor_nome}</NomeClicavel>
            : <strong className="error-text">SEM AUDITOR</strong>,
          <StatusClicavel key="st" value={item.status} ativo={statusFiltro === item.status} onClick={() => alternarFiltro(setStatusFiltro, statusFiltro)(item.status)} />,
          `${item.ctes_auditados || 0}/${item.ctes_totais || 0}`,
          <strong key="m" style={{ color: '#9b1111' }}>{motivo}</strong>,
          dataBr(item.data_vencimento),
        ])}
        empty="Nenhuma fatura com alerta na janela selecionada."
      />

      <div className="audit-section-title">Desconto calculado x confirmado (protocolo)</div>
      <p style={{ margin: '0 0 10px', fontSize: 13, color: '#64748b' }}>
        Desconto calculado = valor cobrado a mais pela transportadora segundo a auditoria (valor da fatura - calculado AMD).
        Desconto confirmado = soma dos protocolos com desconto enviados ao Financeiro pra essa fatura. A diferenca é desconto
        que a auditoria já identificou mas ainda não foi protocolado nem justificado.
      </p>
      {erroProtocolos && <div className="hint-box compact error-text">Erro ao consultar protocolos com desconto: {erroProtocolos}</div>}
      <div className="summary-strip audit-summary-grid">
        <Card label="Desconto calculado" value={dinheiro(descontoCalculadoTotal)} color="#9b1111" />
        <Card label="Desconto confirmado (protocolo)" value={dinheiro(descontoConfirmadoTotal)} color="#14733b" />
        <Card label="Pendente de protocolar/justificar" value={dinheiro(descontoPendenteTotal)} color="#9b1111" />
        <Card label="Faturas com pendencia" value={descontosPendentes.length} color="#9b1111" />
      </div>
      <SimpleTable
        headers={['Fatura', 'Transportadora', 'Auditor', 'Status', 'Desconto calculado', 'Confirmado (protocolo)', 'Pendente — precisa justificativa']}
        rows={descontosPendentes.map(({ fatura, calculado, confirmado, pendente }) => [
          fatura.numero_fatura,
          <NomeClicavel key="t" ativo={transportadoraFiltro === fatura.transportadora} onClick={() => alternarFiltro(setTransportadoraFiltro, transportadoraFiltro)(fatura.transportadora)}>{fatura.transportadora}</NomeClicavel>,
          fatura.auditor_nome
            ? <NomeClicavel key="a" ativo={auditorFiltro === fatura.auditor_nome} onClick={() => alternarFiltro(setAuditorFiltro, auditorFiltro)(fatura.auditor_nome)}>{fatura.auditor_nome}</NomeClicavel>
            : <strong className="error-text">SEM AUDITOR</strong>,
          <StatusClicavel key="st" value={fatura.status} ativo={statusFiltro === fatura.status} onClick={() => alternarFiltro(setStatusFiltro, statusFiltro)(fatura.status)} />,
          dinheiro(calculado),
          dinheiro(confirmado),
          <strong key="p" style={{ color: '#9b1111' }}>{dinheiro(pendente)}</strong>,
        ])}
        empty={protocolos === null ? 'Carregando protocolos...' : 'Nenhuma fatura com desconto pendente de confirmação na janela selecionada.'}
      />
    </>
  );
}

// Liberacao em lote para pagamento (lista de faturas e Diagnostico usam esta MESMA regra): sem cobranca a maior e com a
// auditoria completa vai para PRONTA_PARA_PAGAMENTO (e segue ao OMS/SAP, com a trava de partidas); senao vai para
// AGUARDANDO_APROVACAO_GESTAO e so vai ao OMS quando a gestao aprovar. respostaAuditor = respostas do questionario.
// Trava do AMD (pedido do usuario, 22/11/2026): a fatura so segue para liberacao (pagamento OU aprovacao da gestao)
// com TODOS os CT-es com partida no SAP e nenhuma partida compensada (Fenix ou outra). NFS-e nao entra na conta.
// Identifica ANTES de aprovar, e nao so na hora do envio ao OMS. Map(faturaId -> { apta, mensagem, pendentes }).
export async function conferirPartidasParaLiberar(faturas = []) {
  const mapa = await carregarResumoCtesFaturas(faturas.map((f) => f.id));
  return new Map(faturas.map((f) => [f.id, aptidaoEnvioSap(mapa.get(String(f.id)))]));
}

export async function liberarFaturasEmLote({ state, faturas: faturasEntrada = [], respostaAuditor = '', sessao, aoProgredir = () => {} }) {
  const aptidoes = await conferirPartidasParaLiberar(faturasEntrada);
  const bloqueadasPartida = faturasEntrada.filter((f) => !aptidoes.get(f.id)?.apta)
    .map((f) => ({ fatura: f, mensagem: aptidoes.get(f.id)?.mensagem || 'CT-es sem partida no SAP.' }));
  const faturas = faturasEntrada.filter((f) => aptidoes.get(f.id)?.apta);
  const textoBloqueadas = bloqueadasPartida.length
    ? ` NÃO liberadas (${bloqueadasPartida.length}) por CT-e sem partida no SAP: ${bloqueadasPartida.slice(0, 5).map((b) => `${b.fatura.numero_fatura} (${b.mensagem})`).join(' | ')}${bloqueadasPartida.length > 5 ? ` +${bloqueadasPartida.length - 5}` : ''}. Lance/atualize as partidas no SAP e libere de novo.`
    : '';
  if (!faturas.length) {
    return { next: state, mensagem: `Nenhuma fatura liberada.${textoBloqueadas}`, enviadasParaAprovacao: 0, liberadasOms: { total: 0, pendentes: [] }, bloqueadasPartida };
  }
  let next = state;
  let enviadasParaAprovacao = 0;
  const liberadasOms = { total: 0, pendentes: [] };
  // Uma unica carga agrupada garante o mesmo snapshot para todo o lote e
  // evita repetir detalhes + referencia + saldos uma fatura por vez.
  const detalhesExatosLote = await carregarDetalhesExatosFaturas(faturas.map((item) => item.id));
  for (let i = 0; i < faturas.length; i += 1) {
    const fatura = next.faturas.find((item) => item.id === faturas[i].id) || faturas[i];
    aoProgredir({ etapa: 'atualizando_faturas_lote', carregados: i + 1, total: faturas.length });
    let payload = { ...fatura };
    let evento = {
      acao: 'EDICAO_EM_MASSA',
      descricao: 'Fatura atualizada em massa.',
      usuario_nome: sessao?.nome || sessao?.email || 'Usuario local',
      usuario_email: sessao?.email || '',
    };
    const detalhesFatura = detalhesExatosLote.get(fatura.id) || [];
    const resumo = resumirDetalhesAuditoria(detalhesFatura, carregarToleranciaAuditoria());
    // valor_fatura (confiavel) - calculado, nao cobrancaAcima-cobrancaAbaixo:
    // essas duas dependem da soma do valor_frete por CT-e, que fica errada
    // quando algum CT-e veio com valor_frete zerado/incompleto no arquivo.
    const saldo = Number((Number(fatura.valor_fatura || 0) - resumo.calculoAmd).toFixed(2));
    // Em lote nao da pra perguntar item a item se o desconto vai ser
    // aplicado — quem nao fecha (saldo acima da tolerancia) vai direto
    // pra aprovacao da gestao em vez de liberar com a divergencia solta.
    // Desconto = cobranca a MAIOR por CT-e (o saldo liquido pode ser negativo e esconder CT-es cobrados a mais);
    // so abate a cobranca a menor se a fatura foi marcada para considera-la.
    const descontoDevido = descontoConformeEscolha(resumo.cobrancaAcima, resumo.cobrancaAbaixo, faturaConsideraMenor(fatura));
    // A escolha de considerar a menor altera o valor, mas nao cria uma
    // aprovacao sem valor: desconto final zero libera normalmente.
    const cobrancaMenor = Number(resumo.cobrancaAbaixo.toFixed(2));
    const auditoriaIncompleta = auditoriaEstaIncompleta(resumo);
    const precisaAprovacao = auditoriaIncompleta || descontoDevido > TOLERANCIA_DESCONTO_PENDENTE;
    const statusNovo = precisaAprovacao ? 'AGUARDANDO_APROVACAO_GESTAO' : 'PRONTA_PARA_PAGAMENTO';
    if (precisaAprovacao) enviadasParaAprovacao += 1;
    payload = {
      ...payload,
      status: statusNovo,
      valor_calculado: Number(resumo.calculoAmd.toFixed(2)),
      diferenca: saldo,
      valor_recuperado: descontoDevido,
      ctes_totais: resumo.total || payload.ctes_totais,
      ctes_auditados: resumo.calculados,
      ctes_divergentes: resumo.divergentes,
      ctes_sem_calculo: resumo.semCalculo,
      auditoria_cobranca_acima: Number(resumo.cobrancaAcima.toFixed(2)),
      auditoria_cobranca_abaixo: Number(resumo.cobrancaAbaixo.toFixed(2)),
      auditoria_total_descontar: descontoDevido,
      desconto_aplicado_confirmado: !precisaAprovacao,
      desconto_pendente_valor: precisaAprovacao && !auditoriaIncompleta ? descontoDevido : 0,
      ...(precisaAprovacao ? {
        observacao_aprovacao: auditoriaIncompleta
          ? `[AUDITORIA INCOMPLETA] ${resumo.semCalculo} de ${resumo.total} CT-e(s) sem calculo.${respostaAuditor ? ` ${respostaAuditor}` : ''}`
          : respostaAuditor,
      } : {}),
    };
    evento = {
      ...evento,
      acao: precisaAprovacao ? 'ENVIADA_APROVACAO_GESTAO_EM_MASSA' : 'LIBERACAO_PAGAMENTO_EM_MASSA',
      status_anterior: fatura.status,
      status_novo: statusNovo,
      descricao: precisaAprovacao
        ? (auditoriaIncompleta
          ? `Enviada para aprovacao da gestao (liberacao em massa): auditoria incompleta, com ${resumo.semCalculo} de ${resumo.total} CT-e(s) sem calculo. A liberacao para pagamento exige decisao da gestao.`
          : `Enviada para aprovacao da gestao (liberacao em massa): valor a descontar de ${dinheiro(descontoDevido)}${faturaConsideraMenor(fatura) && cobrancaMenor > 0 ? `, ja abatendo cobranca a menor de ${dinheiro(cobrancaMenor)}` : ''}.${respostaAuditor ? ` ${respostaAuditor}` : ''}`)
        : `Liberada em massa para pagamento. Cobran�a acima ${dinheiro(resumo.cobrancaAcima)}, cobran�a abaixo ${dinheiro(resumo.cobrancaAbaixo)}, saldo a descontar ${dinheiro(Math.max(saldo, 0))}.`,
    };
    next = await atualizarFaturaAuditoria(next, payload, evento);
    // So as que ficaram liberadas (as que foram para a gestao so vao ao OMS quando a gestao aprovar).
    const r = await liberarNoOmsAposAprovacao({ fatura, statusNovo: payload.status, nomeAuditor: sessao?.nome || sessao?.email || 'Auditor' });
    if (r) { liberadasOms.total += 1; if (!['enviado', 'ja_liberada'].includes(r.resultado)) liberadasOms.pendentes.push(`${fatura.numero_fatura}: ${r.mensagem}`); }
  }
  const mensagem = `${faturas.length} fatura(s) processada(s).`
    + (faturas.length - enviadasParaAprovacao ? ` ${faturas.length - enviadasParaAprovacao} liberada(s) para pagamento.` : '')
    + (enviadasParaAprovacao ? ` ${enviadasParaAprovacao} foram para aprovacao da gestao por desconto ou auditoria incompleta.` : '')
    + (liberadasOms.total ? ` OMS/SAP: ${liberadasOms.total - liberadasOms.pendentes.length} de ${liberadasOms.total} liberada(s) no OMS.${liberadasOms.pendentes.length ? ` Pendentes: ${liberadasOms.pendentes.slice(0, 5).join(' | ')}` : ''}` : '');
  return { next, mensagem: `${mensagem}${textoBloqueadas}`, enviadasParaAprovacao, liberadasOms, bloqueadasPartida };
}

// Faturas do lote com cobranca a maior (vao para a gestao): o questionario de desconto e obrigatorio para elas.
export async function conferirCobrancaAMaiorLote(faturas = []) {
  const resumos = await resumirFaturasExato(faturas.map((item) => item.id));
  const comCobranca = faturas.filter((item) => {
    const exato = resumos.get(item.id);
    return exato && descontoConformeEscolha(exato.maior, exato.menor, faturaConsideraMenor(item)) > TOLERANCIA_DESCONTO_PENDENTE;
  });
  return { resumos, comCobranca };
}

function FaturaDetalhe({ state, fatura, onClose, onState }) {
  const sessao = carregarSessao();
  const detalheRef = useRef(null);
  const [tab, setTab] = useState('resumo');
  const [selecionados, setSelecionados] = useState([]);
  const [modalRetirada, setModalRetirada] = useState(false);
  const [retiradaMotivo, setRetiradaMotivo] = useState(MOTIVOS_RETIRADA_CTE[0]);
  const [retiradaJustificativa, setRetiradaJustificativa] = useState('');
  const [retiradaSalvando, setRetiradaSalvando] = useState(false);
  const [retiradaErro, setRetiradaErro] = useState('');
  const [retiradas, setRetiradas] = useState([]);
  const [buscaCtes, setBuscaCtes] = useState('');
  const [filtroStatusCte, setFiltroStatusCte] = useState('todos');
  const [filtroCanalCte, setFiltroCanalCte] = useState('todos');
  const [carregandoDetalhes, setCarregandoDetalhes] = useState(false);
  const [erroDetalhes, setErroDetalhes] = useState('');
  const [emlLaudoFatura, setEmlLaudoFatura] = useState(null);
  const [novaFaturaId, setNovaFaturaId] = useState('');
  const [reauditando, setReauditando] = useState(false);
  const [recalculando, setRecalculando] = useState(false);
  const [pesosTracking, setPesosTracking] = useState(() => new Map());
  const [pesosCteBase, setPesosCteBase] = useState(() => new Map());
  const [modoPesoCte, setModoPesoCte] = useState({});
  const [cancelandoRecalculo, setCancelandoRecalculo] = useState(false);
  const cancelarRecalculoRef = useRef(false);
  const [mensagemLiberacao, setMensagemLiberacao] = useState('');
  const [ocorrenciaDraft, setOcorrenciaDraft] = useState(fatura.ocorrencia_texto || '');
  const [salvandoOcorrencia, setSalvandoOcorrencia] = useState(false);
  const [referenciaSapDraft, setReferenciaSapDraft] = useState(fatura.referencia_sap || '');
  const [salvandoReferenciaSap, setSalvandoReferenciaSap] = useState(false);
  const [infoRecalculo, setInfoRecalculo] = useState('');
  const [progressoRecalculo, setProgressoRecalculo] = useState(null);
  const [referenciaCtes, setReferenciaCtes] = useState(new Map());
  const [saldosTransporte, setSaldosTransporte] = useState(new Map());
  const [decisoesTransporte, setDecisoesTransporte] = useState(new Map());
  const [cteExpandido, setCteExpandido] = useState(null);
  const [resultadosDetalhe, setResultadosDetalhe] = useState(new Map());
  const [carregandoDetalheCte, setCarregandoDetalheCte] = useState(null);
  const [selecionandoTabelaCte, setSelecionandoTabelaCte] = useState(null);
  const [correcaoEndereco, setCorrecaoEndereco] = useState({});
  const [salvandoCorrecaoEndereco, setSalvandoCorrecaoEndereco] = useState(null);
  const [correcaoCanal, setCorrecaoCanal] = useState({});
  const [salvandoCorrecaoCanal, setSalvandoCorrecaoCanal] = useState(null);
  const [chaveNfVisivel, setChaveNfVisivel] = useState({});
  const [entregaCtes, setEntregaCtes] = useState(null);
  const [entregaErroFatura, setEntregaErroFatura] = useState('');
  const [atualizandoEntregaPartida, setAtualizandoEntregaPartida] = useState(false);
  const [msgEntregaPartida, setMsgEntregaPartida] = useState('');
  const [filtroEntregaCte, setFiltroEntregaCte] = useState('todos');
  // "Cobranca a menor" reflete a escolha salva na fatura (padrao: so a maior).
  const [opcoesLaudoTransportador, setOpcoesLaudoTransportador] = useState(() => ({ ...OPCOES_LAUDO_TRANSPORTADOR_PADRAO, mostrarCobrancaMenor: faturaConsideraMenor(fatura) }));
  const [protocoloAberto, setProtocoloAberto] = useState(false);
  const [perguntaProtocolo, setPerguntaProtocolo] = useState(false);
  const [enviosOms, setEnviosOms] = useState([]);
  const [atualizandoOms, setAtualizandoOms] = useState(false);
  // Bloqueio do OMS explicado ao auditor (trava do ultimo envio ou resultado do envio recem feito).
  const [bloqueioOms, setBloqueioOms] = useState(null);
  const ultimoEnvioOms = enviosOms[0];
  useEffect(() => {
    const travas = ultimoEnvioOms?.outcome === 'blocked' || ultimoEnvioOms?.status === 'recusado' ? (ultimoEnvioOms.blocking_checks || []) : [];
    const explicacoes = explicarTravasOms(travas);
    if (!explicacoes.length || !fatura?.id) { setBloqueioOms(null); return undefined; }
    let ativo = true;
    const base = { numero: fatura.numero_fatura, explicacoes, duplicadas: [] };
    setBloqueioOms(base);
    if (explicacoes.some((x) => x.codigo === 'CTE_ALREADY_BILLED')) {
      faturasComMesmoCte(fatura.id).then((duplicadas) => { if (ativo) setBloqueioOms({ ...base, duplicadas }); }).catch(() => {});
    }
    return () => { ativo = false; };
  }, [ultimoEnvioOms, fatura?.id, fatura?.numero_fatura]);
  useEffect(() => {
    let vivo = true;
    if (fatura?.id) listarEnviosOms(fatura.id).then((l) => { if (vivo) setEnviosOms(l); }).catch(() => { if (vivo) setEnviosOms([]); });
    return () => { vivo = false; };
  }, [fatura?.id]);
  const toleranciaFatura = carregarToleranciaAuditoria();
  const detalhesOriginais = state.detalhes[fatura.id] || [];
  const detalhes = useMemo(
    () => deduplicarDetalhesFatura(detalhesOriginais)
      .map((item) => mesclarDetalheComReferenciaAuditoria(item, referenciaCtes))
      .map((item) => aplicarSaldoTransporteNoDetalhe(item, saldosTransporte, referenciaCtes)),
    [detalhesOriginais, referenciaCtes, saldosTransporte]
  );
  const duplicadosRemovidos = Math.max(0, detalhesOriginais.length - detalhes.length);

  // Partida no SAP de cada CT-e (relatorio SAP importado): card com/sem partida e coluna na tabela.
  const [partidasCtes, setPartidasCtes] = useState(null);
  const [erroPartidasCtes, setErroPartidasCtes] = useState('');
  const [filtroPartidaCte, setFiltroPartidaCte] = useState('todos');
  useEffect(() => {
    if (!detalhesOriginais.length) { setPartidasCtes(new Map()); return undefined; }
    let ativo = true;
    setPartidasCtes(null);
    setErroPartidasCtes('');
    carregarPartidasCtes(detalhesOriginais)
      .then((mapa) => { if (ativo) setPartidasCtes(mapa); })
      .catch((error) => { if (ativo) setErroPartidasCtes(error.message || String(error)); });
    return () => { ativo = false; };
  }, [detalhesOriginais]);
  const resumoPartidasCtes = useMemo(() => {
    if (!partidasCtes) return null;
    const r = { com: 0, sem: 0, estornados: 0, nfse: 0, valorSem: 0 };
    detalhes.forEach((item) => {
      const sit = partidasCtes.get(item.id)?.situacao;
      if (sit === 'COM_PARTIDA') r.com += 1;
      else if (sit === 'NFSE') r.nfse += 1;
      else { r.sem += 1; r.valorSem += Number(item.valor_frete || 0); if (sit === 'ESTORNADO') r.estornados += 1; }
    });
    return r;
  }, [partidasCtes, detalhes]);

  // Saldo autorizado pelo gestor do transporte (B2C/Atacado) por chave do CT-e
  // ou da NF — coluna propria na tabela de CT-es; soma ao calculado na reauditoria.
  useEffect(() => {
    let ativo = true;
    const chaves = detalhesOriginais.flatMap((item) => [
      item.chave_cte, item.chave_nfe,
      referenciaCtes.get(normalizarChaveCte(item.chave_cte))?.chave_nfe,
    ]).filter(Boolean);
    if (!chaves.length) { setSaldosTransporte(new Map()); return undefined; }
    carregarSaldosAutorizadosPorChave(chaves).then((mapa) => { if (ativo) setSaldosTransporte(mapa); });
    carregarDecisoesPorChave(chaves).then((mapa) => { if (ativo) setDecisoesTransporte(mapa); });
    return () => { ativo = false; };
  }, [detalhesOriginais.length, fatura.id, mensagemLiberacao, referenciaCtes]);
  const saldoTransporteDoCte = (item) => Number(item.saldo_autorizado || 0);
  const resumoAuditoriaFatura = useMemo(() => resumirDetalhesAuditoria(detalhes, toleranciaFatura), [detalhes, toleranciaFatura.acima, toleranciaFatura.abaixo]);
  // Ao Verum/OMS vai SEMPRE o valor integral da fatura. O desconto so existe no protocolo do
  // financeiro, e quando a fatura passou pela gestao ele e o que o aprovador CONFIRMOU:
  // com desconto = valor confirmado (pode diferir do sugerido); sem desconto, sem diferenca
  // ou auditoria futura = 0 (valor integral). Vale a decisao de liberacao mais recente.
  const decisaoGestaoDesconto = useMemo(() => {
    if (!STATUS_LIBERADOS_AMD.has(fatura.status)) return null;
    const ultima = state.historico
      .filter((item) => item.fatura_id === fatura.id && STATUS_LIBERADOS_AMD.has(item.status_novo))
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
    if (!String(ultima?.acao || '').startsWith('APROVACAO_GESTAO_')) return null;
    if (ultima.acao === 'APROVACAO_GESTAO_CONFIRMOU_DESCONTO') {
      return { acao: ultima.acao, desconto: fatura.desconto_aplicado_confirmado ? Number(fatura.valor_recuperado || 0) : 0 };
    }
    return { acao: ultima.acao, desconto: 0 };
  }, [state.historico, fatura.id, fatura.status, fatura.desconto_aplicado_confirmado, fatura.valor_recuperado]);
  const liberadaAuditoriaFutura = decisaoGestaoDesconto?.acao === 'APROVACAO_GESTAO_LIBEROU_AUDITORIA_FUTURA';
  const totalDescontarFatura = decisaoGestaoDesconto
    ? decisaoGestaoDesconto.desconto
    : descontoConformeEscolha(resumoAuditoriaFatura.cobrancaAcima, resumoAuditoriaFatura.cobrancaAbaixo, faturaConsideraMenor(fatura));
  const diferencaAtualFatura = Number((Number(fatura.valor_fatura || 0) - resumoAuditoriaFatura.calculoAmd).toFixed(2));
  // Marcar/desmarcar "Cobranca a menor" grava a escolha na fatura: a lista e a
  // liberacao (individual e em lote) passam a seguir a mesma regra.
  const mudarOpcoesLaudo = async (novas) => {
    setOpcoesLaudoTransportador(novas);
    const marcada = Boolean(novas.mostrarCobrancaMenor);
    if (marcada === faturaConsideraMenor(fatura)) return;
    try {
      const next = await atualizarFaturaAuditoria(state, { ...fatura, auditoria_considerar_menor: marcada }, {
        acao: 'CONSIDERAR_COBRANCA_MENOR',
        descricao: marcada ? 'Valor a descontar passa a considerar a cobranca a menor (maior - menor).' : 'Valor a descontar volta a considerar so a cobranca a maior.',
        usuario_nome: sessao?.nome || sessao?.email || 'Usuario local',
        usuario_email: sessao?.email || '',
      });
      onState(next);
    } catch (error) {
      setOpcoesLaudoTransportador((atual) => ({ ...atual, mostrarCobrancaMenor: faturaConsideraMenor(fatura) }));
      setErroDetalhes(`Nao foi possivel salvar a escolha de cobranca a menor: ${error.message}`);
    }
  };
  const divergencias = detalhes.filter((item) =>
    Number(item.calculado_frete || 0) > 0
    && !dentroDaToleranciaAuditoria(Number(item.diferenca || 0), toleranciaFatura));
  const semCalculo = detalhes.filter((item) => !Number(item.calculado_frete || 0));
  const linhasNfse = detalhes.filter(ehLinhaNfse);
  // Fatura so de NFS-e: nao ha CT-e para calcular; o "calculo" e o que foi lancado (NFS-e com MIRO) pelo robo de
  // Lancamento NFS-e. Quando a soma lancada fecha com o valor cobrado, a fatura pode ser liberada.
  const soNfse = linhasNfse.length > 0 && linhasNfse.length === detalhes.length;
  const [confNfse, setConfNfse] = useState(null);
  const [liberandoNfse, setLiberandoNfse] = useState(false);
  const [avisoNfse, setAvisoNfse] = useState('');
  useEffect(() => {
    if (!soNfse) { setConfNfse(null); return undefined; }
    let vivo = true;
    const bruto = String(fatura.numero_fatura || '').trim();
    const numeros = [...new Set([bruto, normalizarNumeroFatura(bruto)])].filter(Boolean);
    listarLancamentosComFatura({ numeros })
      .then(({ registros }) => { if (vivo) setConfNfse(conferirNfseLancada(fatura, linhasNfse.length, (registros || []).filter((r) => r.tipo === 'NFSE'))); })
      .catch(() => { if (vivo) setConfNfse(null); });
    return () => { vivo = false; };
  }, [soNfse, fatura.id, fatura.numero_fatura, fatura.valor_fatura, linhasNfse.length]);
  const podeLiberarNfse = Boolean(confNfse?.fechou) && STATUS_ROBO_AUDITA.includes(fatura.status);
  const liberarNfse = async () => {
    if (!window.confirm(`Liberar a fatura ${fatura.numero_fatura} para pagamento? ${confNfse.texto}`)) return;
    setLiberandoNfse(true);
    setAvisoNfse('');
    try {
      const core = await import('../utils/auditoriaRoboCore');
      const r = await core.liberarFaturaNfseRobo(getSupabaseClient(), fatura, confNfse, { usuario: sessao?.nome || sessao?.email || 'auditor', origem: 'tela da fatura' });
      if (!r.liberada) { setAvisoNfse(r.motivo || 'Nao liberada.'); return; }
      onState({ ...state, faturas: state.faturas.map((item) => (item.id === fatura.id ? { ...item, status: 'PRONTA_PARA_PAGAMENTO', valor_calculado: confNfse.valor, diferenca: confNfse.diferenca } : item)) });
      setAvisoNfse('Fatura liberada para pagamento (NFS-e lancada = valor cobrado).');
    } catch (error) {
      setAvisoNfse(error.message || String(error));
    } finally {
      setLiberandoNfse(false);
    }
  };
  const tratativas = state.tratativas.filter((item) => item.fatura_id === fatura.id || item.fatura === fatura.numero_fatura);
  const historico = state.historico.filter((item) => item.fatura_id === fatura.id);
  const faturaSubstituta = fatura.substituida_por_id
    ? state.faturas.find((item) => item.id === fatura.substituida_por_id)
    : null;
  const faturaOriginal = state.faturas.find((item) => item.substituida_por_id === fatura.id);
  const candidatasSubstituta = state.faturas.filter((item) =>
    item.id !== fatura.id
    && item.transportadora === fatura.transportadora
    && !['SUBSTITUIDA', 'CANCELADA'].includes(item.status));

  useEffect(() => {
    // O detalhe substitui a lista como uma tela propria; garante que abre no topo.
    detalheRef.current?.scrollIntoView({ behavior: 'auto', block: 'start' });
  }, [fatura.id]);

  useEffect(() => {
    const aoTeclar = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, [onClose]);

  useEffect(() => {
    let ativo = true;
    setCarregandoDetalhes(true);
    setErroDetalhes('');
    carregarDetalhesFaturaSupabase(fatura.id)
      .then(async (lista) => {
        if (!ativo) return;
        const listaUnica = deduplicarDetalhesFatura(lista || []);
        onState((atual) => ({ ...atual, detalhes: { ...atual.detalhes, [fatura.id]: listaUnica } }));
        // Cruza com a base auditada para exibir rota, peso, canal e valores de referencia.
        const referencia = await buscarReferenciaCtes(listaUnica.flatMap((item) => [item.chave_cte, item.numero_cte]));
        if (ativo) setReferenciaCtes(referencia);
        // Peso calculado pelo Tracking (maior entre fisico e cubagem x 300), so para comparar.
        // Peso original do CT-e (base de CT-es), independente do que foi usado no ultimo calculo.
        buscarCtesPorIdentificadores(listaUnica.map((item) => item.chave_cte))
          .then(({ ctes }) => {
            if (!ativo) return;
            const mapa = new Map();
            (ctes || []).forEach((cte) => {
              const peso = Number(cte.peso || cte.peso_declarado || 0);
              const chave = normalizarChaveCte(cte.chave_cte);
              if (chave && peso > 0) mapa.set(chave, peso);
            });
            setPesosCteBase(mapa);
          })
          .catch(() => { if (ativo) setPesosCteBase(new Map()); });
        buscarPesosTrackingPorChaves(listaUnica.map((item) => item.chave_cte))
          .then((mapa) => { if (ativo) setPesosTracking(mapa); })
          .catch(() => { if (ativo) setPesosTracking(new Map()); });
        // Status de entrega (tracking): fatura só pode ser paga com todos os CT-es entregues.
        setEntregaCtes(null);
        setEntregaErroFatura('');
        buscarStatusEntregaCtes(listaUnica.map((item) => {
          const base = referencia.get(normalizarChaveCte(item.chave_cte)) || referencia.get(normalizarChaveCte(item.numero_cte));
          return { ...item, chave_nfe: item.chave_nfe || base?.chave_nfe };
        }))
          .then((mapa) => { if (ativo) setEntregaCtes(mapa); })
          .catch((error) => { if (ativo) setEntregaErroFatura(error.message || String(error)); });
      })
      .catch((error) => {
        if (ativo) setErroDetalhes(error.message || String(error));
      })
      .finally(() => {
        if (ativo) setCarregandoDetalhes(false);
      });
    return () => {
      ativo = false;
    };
  }, [fatura.id]);

  const mudarStatus = async (status, extras = {}) => {
    const { descricaoHistorico, ...camposFatura } = extras;
    const next = await atualizarFaturaAuditoria(state, { ...fatura, ...camposFatura, status }, {
      acao: 'STATUS_ALTERADO',
      status_anterior: fatura.status,
      status_novo: status,
      descricao: descricaoHistorico || `Status alterado para ${nomeStatus(status)}.`,
      usuario_nome: sessao?.nome || sessao?.email || 'Usuario local',
      usuario_email: sessao?.email || '',
    });
    onState(next);
  };

  // Ocorrencia: texto livre pra registrar algo que pode impactar a fatura
  // (chamado aberto, pendencia externa etc.) — nao muda o status, so fica
  // visivel pra quem abrir a fatura depois. Comeca simples (texto), pode
  // virar indicador/categoria mais pra frente.
  const salvarOcorrencia = async () => {
    setSalvandoOcorrencia(true);
    try {
      const next = await atualizarFaturaAuditoria(state, {
        ...fatura,
        ocorrencia_texto: ocorrenciaDraft.trim(),
        ocorrencia_em: new Date().toISOString(),
        ocorrencia_por: sessao?.nome || sessao?.email || 'Usuario local',
      }, {
        acao: 'OCORRENCIA_REGISTRADA',
        descricao: ocorrenciaDraft.trim() ? `Ocorrencia registrada: ${ocorrenciaDraft.trim()}` : 'Ocorrencia removida.',
        usuario_nome: sessao?.nome || sessao?.email || 'Usuario local',
        usuario_email: sessao?.email || '',
      });
      onState(next);
      setMensagemLiberacao('✓ Ocorrencia salva.');
    } catch (error) {
      setErroDetalhes(`Erro ao salvar ocorrencia: ${error.message}`);
    } finally {
      setSalvandoOcorrencia(false);
    }
  };

  // Referencia manual no SAP: quando a "Referência" do lancamento no SAP ficou diferente do numero da
  // fatura (ex.: 1225 lancada como 12225). Salva, procura nas linhas do SAP sem vinculo e casa as do
  // mesmo CNPJ; as proximas importacoes do relatorio SAP tambem passam a casar por ela.
  const salvarReferenciaSap = async () => {
    setSalvandoReferenciaSap(true);
    setErroDetalhes('');
    try {
      const { state: next, vinculadas, outrasTransportadoras } = await salvarReferenciaSapFatura(
        state, fatura, referenciaSapDraft, sessao?.nome || sessao?.email || 'Usuario local',
      );
      onState(next);
      const ref = referenciaSapDraft.trim();
      if (!ref) setMensagemLiberacao('✓ Referencia manual no SAP removida.');
      else if (vinculadas.length) setMensagemLiberacao(`✓ Referencia ${ref} salva e ${vinculadas.length} linha(s) do SAP vinculada(s) a esta fatura (doc. ${vinculadas.map((l) => l.partida || l.lancamento_contabil).filter(Boolean).join(', ') || '-'}).`);
      else setMensagemLiberacao(`✓ Referencia ${ref} salva. Nenhuma linha do SAP com essa referencia aguardando vinculo${outrasTransportadoras.length ? ` do mesmo CNPJ (${outrasTransportadoras.length} de outro CNPJ — confira em Vincular pagamentos do SAP)` : ''}; a proxima importacao do relatorio SAP ja casa por ela.`);
    } catch (error) {
      setErroDetalhes(`Erro ao salvar referencia SAP: ${error.message}`);
    } finally {
      setSalvandoReferenciaSap(false);
    }
  };

  // CT-es divergentes marcados vao pra fila do gestor do transporte do canal
  // (B2C/Atacado) autorizar um saldo — caso de cotacao/sem tabela. Quando ele
  // autoriza, a proxima reauditoria soma o valor e a divergencia some.
  // Premissa: so vai pra aprovacao caso que a AMD ja simulou (calculado > 0) e
  // que a AMD diz que foi cobrado a mais (diferenca positiva).
  // Excecao: CT-e sem calculo (sem tabela / cotacao via transporte) pode ir pro
  // transporte, mas exige justificativa. Calculado sem cobranca a maior nao vai.
  const semCalculoAmd = (item) => !(Number(item.calculado_frete || 0) > 0);
  const casosForaDaPremissa = (alvo) => alvo.filter((item) => !semCalculoAmd(item) && !(Number(item.diferenca || 0) > 0));
  const [modalSuprimentos, setModalSuprimentos] = useState(null);
  const [modalLiberacao, setModalLiberacao] = useState(null);

  // Itens no formato da fila de autorizacoes, ja com valor da NF pra analise do frete.
  const montarItensEnvio = (alvo) => alvo.map((item) => {
    const base = referenciaCtes.get(normalizarChaveCte(item.chave_cte)) || referenciaCtes.get(normalizarChaveCte(item.numero_cte)) || {};
    return {
      canal: item.canal || base.canal || fatura.canal,
      chave_cte: item.chave_cte,
      numero_cte: item.numero_cte,
      chave_nfe: item.chave_nfe || base.chave_nfe,
      numero_pedido: item.numero_pedido || base.numero_pedido,
      transportadora: fatura.transportadora,
      cidade_origem: item.cidade_origem || base.cidade_origem,
      cidade_destino: item.cidade_destino || base.cidade_destino,
      valor_nf: item.valor_nf || base.valor_nf,
      valor_cte: item.valor_frete,
      valor_calculado: item.calculado_frete,
      // Sem calculo (cotacao): o valor a autorizar e o frete cobrado inteiro.
      valor_divergente: semCalculoAmd(item) ? Math.max(Number(item.valor_frete || 0), 0) : Math.max(Number(item.diferenca || 0), 0),
      fatura_id: fatura.id,
    };
  });

  const abrirModalSuprimentos = () => {
    const alvo = detalhes.filter((item) => selecionados.includes(item.id));
    if (!alvo.length) return;
    setModalSuprimentos({ destino: 'SUPRIMENTOS', itens: montarItensEnvio(alvo), tipoAjuste: TIPOS_AJUSTE_TABELA[0].valor, justificativa: '', enviando: false });
  };

  const confirmarEnvioSuprimentos = async () => {
    const { destino, itens, tipoAjuste, justificativa } = modalSuprimentos;
    const suprimentos = destino === 'SUPRIMENTOS';
    if (suprimentos && String(justificativa).trim().length < 30) { setModalSuprimentos((prev) => ({ ...prev, erro: `Justificativa muito curta (${String(justificativa).trim().length}/30 caracteres). Explique melhor o caso.` })); return; }
    const temSemCalculo = destino === 'TRANSPORTE' && detalhes.some((d) => itens.some((i) => i.chave_cte === d.chave_cte) && semCalculoAmd(d));
    if (temSemCalculo && String(justificativa).trim().length < 30) { setModalSuprimentos((prev) => ({ ...prev, erro: `Ha CT-e sem calculo (cotacao): justifique o caso (${String(justificativa).trim().length}/30 caracteres).` })); return; }
    if (suprimentos && !(modalSuprimentos.anexos || []).length) { setModalSuprimentos((prev) => ({ ...prev, erro: 'Anexe ao menos um arquivo (tabela, lista de TDE ou documento de apoio) para compor a solicitacao.' })); return; }
    const exigeSemDiferenca = destino === 'TRANSPORTE' && Number(modalSuprimentos.foraDaPremissa || 0) > 0;
    const perguntaComplementar = destino === 'TRANSPORTE' && (itens.some((i) => normalizarCanalAutorizacao(i.canal) === 'ATACADO') || exigeSemDiferenca);
    const complementar = perguntaComplementar && modalSuprimentos.complementar === 'SIM';
    if (perguntaComplementar && !modalSuprimentos.complementar) { setModalSuprimentos((prev) => ({ ...prev, erro: 'Responda se e CT-e complementar (Sim ou Nao).' })); return; }
    if (exigeSemDiferenca && !complementar) {
      setModalSuprimentos((prev) => ({ ...prev, erro: `Nao da pra enviar para aprovacao: ${modalSuprimentos.foraDaPremissa} CT-e(s) com calculo da AMD mas sem diferenca positiva (nao foi cobrado a mais) e nao e complementar.` }));
      return;
    }
    if (destino === 'TRANSPORTE') {
      if (modalSuprimentos.buscandoNf) { setModalSuprimentos((prev) => ({ ...prev, erro: 'Aguarde: ainda buscando a chave da NF no tracking.' })); return; }
      const semNf = itens.filter((i) => String(i.chave_nfe || '').replace(/\D/g, '').length !== 44);
      if (semNf.length && !complementar) { setModalSuprimentos((prev) => ({ ...prev, erro: `A chave da NF (44 digitos) e obrigatoria: faltam ${semNf.length} CT-e(s).` })); return; }
      // CT-e complementar pode seguir sem a chave da NF, desde que o usuario justifique.
      if (semNf.length && complementar && String(modalSuprimentos.justSemNf || '').trim().length < 10) {
        setModalSuprimentos((prev) => ({ ...prev, erro: `Complementar sem chave da NF em ${semNf.length} CT-e(s): informe o motivo de nao ter a NF (minimo 10 caracteres).` }));
        return;
      }
    }
    setModalSuprimentos((prev) => ({ ...prev, enviando: true, erro: '' }));
    try {
      const usuarioNome = sessao?.nome || sessao?.email || '';
      if (suprimentos) {
        const anexos = await enviarAnexosAutorizacao(modalSuprimentos.anexos);
        const { enviados, protocolo } = await enviarParaSuprimentos(itens, { tipoAjuste, justificativa, usuarioNome, usuarioEmail: sessao?.email || '', anexos });
        setMensagemLiberacao(`✓ ${enviados} CT-e(s) enviado(s) para Suprimentos${protocolo ? ` — chamado AMD ${protocolo} aberto` : ' (chamado AMD nao foi criado, verifique a Central de Solicitacoes)'}.`);
      } else {
        const justSemNf = String(modalSuprimentos.justSemNf || '').trim();
        const { enviados, jaNaFila } = await enviarParaAutorizacao(itens.map((item) => {
          const semNfItem = String(item.chave_nfe || '').replace(/\D/g, '').length !== 44;
          const prefixoNf = complementar && semNfItem && justSemNf ? `[SEM CHAVE DA NF: ${justSemNf}] ` : '';
          return { ...item, observacao: `${complementar ? '[CT-e COMPLEMENTAR] ' : ''}${prefixoNf}${String(justificativa).trim()}`.trim() };
        }), usuarioNome);
        setMensagemLiberacao(`✓ ${enviados} CT-e(s) enviado(s) para autorizacao do transporte${jaNaFila ? ` (${jaNaFila} ja estavam na fila)` : ''}.`);
      }
      setModalSuprimentos(null);
    } catch (error) {
      setModalSuprimentos((prev) => (prev ? { ...prev, enviando: false, erro: `Erro ao enviar: ${error.message}` } : prev));
    }
  };

  const enviarParaAutorizacaoTransporte = () => {
    const alvo = detalhes.filter((item) => selecionados.includes(item.id));
    if (!alvo.length) return;
    const foraDaPremissa = casosForaDaPremissa(alvo).length;
    const nfValida = (v) => String(v || '').replace(/\D/g, '').length === 44;
    // Chave da NF: usa a que ja existe (base/tracking); so pede ao usuario o que nao for localizado.
    const itens = montarItensEnvio(alvo).map((item) => ({ ...item, chave_nfe_automatica: nfValida(item.chave_nfe) }));
    setModalSuprimentos({ destino: 'TRANSPORTE', itens, tipoAjuste: '', justificativa: '', enviando: false, foraDaPremissa, buscandoNf: itens.some((i) => !i.chave_nfe_automatica) });
    const faltando = itens.filter((i) => !i.chave_nfe_automatica);
    if (!faltando.length) return;
    buscarChavesNfeTracking(faltando.map((i) => i.chave_cte)).then((achadas) => {
      setModalSuprimentos((prev) => (prev && prev.destino === 'TRANSPORTE' ? {
        ...prev,
        buscandoNf: false,
        itens: prev.itens.map((i) => {
          const nfe = achadas.get(String(i.chave_cte || '').replace(/\D/g, ''));
          return !i.chave_nfe_automatica && nfe ? { ...i, chave_nfe: nfe, chave_nfe_automatica: true } : i;
        }),
      } : prev));
    });
  };

  const confirmarLiberacaoComDiferenca = async () => {
    const { saldo, camposAuditoria, descontar, motivo, observacao } = modalLiberacao;
    if (!descontar) { setModalLiberacao((prev) => ({ ...prev, erro: 'Responda se o valor sera descontado (Sim ou Nao).' })); return; }
    if (descontar === 'NAO' && String(motivo).trim().length < 10) { setModalLiberacao((prev) => ({ ...prev, erro: 'Informe o motivo de nao descontar (minimo 10 caracteres).' })); return; }
    const descontoProposto = descontar === 'SIM' ? Number(modalLiberacao.descontoProposto) : 0;
    if (descontar === 'SIM' && (!Number.isFinite(descontoProposto) || descontoProposto <= 0)) {
      setModalLiberacao((prev) => ({ ...prev, erro: 'Informe um desconto maior que zero.' }));
      return;
    }
    // A transportadora pode conceder desconto maior que a diferenca calculada: permitido, com justificativa.
    const valorFaturaLimite = Number(fatura?.valor_fatura || 0);
    if (descontar === 'SIM' && valorFaturaLimite > 0 && descontoProposto > valorFaturaLimite + 0.01) {
      setModalLiberacao((prev) => ({ ...prev, erro: 'O desconto nao pode superar o valor da fatura.' }));
      return;
    }
    if (descontar === 'SIM' && descontoProposto > saldo + 0.01 && String(observacao).trim().length < 10) {
      setModalLiberacao((prev) => ({ ...prev, erro: 'Desconto maior que a diferenca calculada: informe a observacao (minimo 10 caracteres) explicando o desconto concedido pela transportadora.' }));
      return;
    }
    const valorDevido = Number(Math.max(saldo - descontoProposto, 0).toFixed(2));
    const texto = [
      `[DESCONTO: ${descontar === 'SIM' ? 'SIM' : 'NAO'}]`,
      descontar === 'SIM' ? `Desconto proposto: ${dinheiro(descontoProposto)} de uma diferenca de ${dinheiro(saldo)}. Valor devido: ${dinheiro(valorDevido)}.` : '',
      descontar === 'NAO' ? `Motivo de nao descontar: ${String(motivo).trim()}.` : '',
      String(observacao).trim() ? `Obs.: ${String(observacao).trim()}` : '',
    ].filter(Boolean).join(' ');
    setModalLiberacao((prev) => ({ ...prev, enviando: true, erro: '' }));
    try {
      await mudarStatus('AGUARDANDO_APROVACAO_GESTAO', {
        ...camposAuditoria,
        desconto_aplicado_confirmado: false,
        desconto_pendente_valor: descontoProposto,
        valor_recuperado: descontoProposto,
        auditoria_total_descontar: descontoProposto,
        observacao_aprovacao: texto,
        descricaoHistorico: `Enviada para aprovacao da gestao: diferenca calculada de ${dinheiro(saldo)}, desconto proposto de ${dinheiro(descontoProposto)} e valor devido de ${dinheiro(valorDevido)}. ${texto}`,
      });
      setModalLiberacao(null);
      setMensagemLiberacao(`⚠ Nao liberada direto: ha cobranca a maior de ${dinheiro(saldo)}. Fatura enviada para "Aprovacao da Gestao" com as suas respostas.`);
    } catch (error) {
      setModalLiberacao((prev) => (prev ? { ...prev, enviando: false, erro: `Erro ao enviar: ${error.message}` } : prev));
    }
  };

  const liberarParaPagamento = async () => {
    // Trava de partida ANTES de liberar ou mandar para a gestao.
    try {
      setMensagemLiberacao('Conferindo as partidas dos CT-es no SAP...');
      const apt = (await conferirPartidasParaLiberar([fatura])).get(fatura.id);
      if (!apt?.apta) {
        setMensagemLiberacao(`🚫 Não liberada: ${apt?.mensagem || 'CT-es sem partida no SAP.'} A fatura só segue (para pagamento ou para a gestão) com todos os CT-es com partida no SAP e sem compensação. Lance/atualize as partidas e tente de novo.`);
        return;
      }
      setMensagemLiberacao('');
    } catch (error) {
      setMensagemLiberacao(`🚫 Não foi possível conferir as partidas dos CT-es no SAP (${error.message}). Tente de novo.`);
      return;
    }
    if (semIdOms(fatura) && !window.confirm('Esta fatura NÃO tem o Id do OMS: será liberada no AMD, mas NÃO será enviada ao SAP.' + String.fromCharCode(10, 10) + 'Importe o Id pela planilha da Verum (Importar só o Id do OMS) para poder enviar.' + String.fromCharCode(10, 10) + 'Liberar mesmo assim?')) return;
    const resumo = resumirDetalhesAuditoria(detalhes, toleranciaFatura);
    const auditoriaIncompleta = auditoriaEstaIncompleta(resumo);
    // valor_fatura (confiavel) - calculado, nao cobrancaAcima-cobrancaAbaixo:
    // essas duas dependem da soma do valor_frete por CT-e, que fica errada
    // quando algum CT-e veio com valor_frete zerado/incompleto no arquivo.
    const saldo = Number((Number(fatura.valor_fatura || 0) - resumo.calculoAmd).toFixed(2));
    // O desconto a cobrar e a cobranca a MAIOR por CT-e (a menor so compensa se a fatura foi marcada para considera-la):
    // o saldo liquido (fatura - calculado) pode ser negativo e esconder CT-es cobrados a mais.
    const descontoDevido = descontoConformeEscolha(resumo.cobrancaAcima, resumo.cobrancaAbaixo, faturaConsideraMenor(fatura));
    const camposAuditoria = {
      valor_calculado: Number(resumo.calculoAmd.toFixed(2)),
      diferenca: saldo,
      valor_recuperado: descontoDevido,
      ctes_totais: resumo.total,
      ctes_auditados: resumo.calculados,
      ctes_divergentes: resumo.divergentes,
      ctes_sem_calculo: resumo.semCalculo,
      auditoria_cobranca_acima: Number(resumo.cobrancaAcima.toFixed(2)),
      auditoria_cobranca_abaixo: Number(resumo.cobrancaAbaixo.toFixed(2)),
      auditoria_total_descontar: descontoDevido,
      auditoria_tolerancia_acima: Number(toleranciaFatura.acima || 0),
      auditoria_tolerancia_abaixo: Number(toleranciaFatura.abaixo || 0),
    };

    // Sem calculo nao existe base confiavel para liberar nem para propor um
    // desconto. A fatura precisa da decisao explicita da gestao.
    if (auditoriaIncompleta) {
      const motivo = `${resumo.semCalculo} de ${resumo.total} CT-e(s) sem calculo`;
      await mudarStatus('AGUARDANDO_APROVACAO_GESTAO', {
        ...camposAuditoria,
        desconto_aplicado_confirmado: false,
        desconto_pendente_valor: 0,
        observacao_aprovacao: `[AUDITORIA INCOMPLETA] ${motivo}.`,
        descricaoHistorico: `Enviada para aprovacao da gestao: auditoria incompleta, com ${motivo}. A liberacao para pagamento exige decisao da gestao.`,
      });
      setMensagemLiberacao(`⚠ Fatura enviada para "Aprovacao da Gestao": ${motivo}.`);
      return;
    }

    // Valor calculado nao fechou com o cobrado (saldo a descontar): nunca
    // libera direto pro pagamento so no clique do auditor — vai sempre pra
    // aprovacao da gestao (eu/Carol). So a gestao decide, na aba "Aprovacao
    // da Gestao", se aprova (fatura vira LIBERADA_COM_DESCONTO) ou recusa
    // (volta pra COM_DIVERGENCIA). Sem confirm() ambiguo no meio do caminho.
    if (descontoDevido > TOLERANCIA_DESCONTO_PENDENTE) {
      // Questionario pro auditor (vai descontar? por que nao?) antes de ir pra gestao.
      setModalLiberacao({ saldo: descontoDevido, descontoProposto: descontoDevido.toFixed(2), camposAuditoria, itens: montarItensEnvio(detalhes.filter((item) => Number(item.calculado_frete || 0) > 0 && Number(item.diferenca || 0) > 0)), descontar: '', motivo: '', observacao: '', enviando: false, erro: '' });
      return;
    }

    await mudarStatus('PRONTA_PARA_PAGAMENTO', {
      ...camposAuditoria,
      descricaoHistorico: `Liberada para pagamento. Auditoria: ${resumo.total} CT-e(s), ${resumo.divergentes} divergente(s), cobran�a acima ${dinheiro(resumo.cobrancaAcima)}, cobran�a abaixo ${dinheiro(resumo.cobrancaAbaixo)}, saldo a descontar ${dinheiro(Math.max(saldo, 0))}. Toler�ncia aplicada: +${dinheiro(toleranciaFatura.acima)} / -${dinheiro(toleranciaFatura.abaixo)}.`,
    });
    setMensagemLiberacao('✓ Fatura liberada para pagamento — nao ha cobranca a maior.');
    // OMS/SAP: o AMD aprovou, entao libera a fatura la tambem. Falha nao desfaz a liberacao acima.
    try {
      const r = await liberarFaturaNoOms({ fatura: { ...fatura, valor_fatura: fatura.valor_fatura }, nomeAuditor: sessao?.nome || sessao?.email || 'Auditor' });
      setMensagemLiberacao(`✓ Fatura liberada para pagamento — nao ha cobranca a maior. ${r.mensagem}`);
      if (r.envio) setEnviosOms((prev) => [r.envio, ...prev.filter((e) => e.id !== r.envio.id)]);
      if (r.resultado === 'bloqueada' && r.explicacoes?.length) setBloqueioOms({ numero: fatura.numero_fatura, explicacoes: r.explicacoes, duplicadas: r.duplicadas || [] });
    } catch (error) {
      setMensagemLiberacao(`✓ Fatura liberada para pagamento. ⚠ Envio ao OMS nao feito: ${error.message}`);
    }
    // Nao abre o protocolo sozinho: protocolo e mais comum quando ha desconto,
    // entao pergunta ao auditor se quer enviar agora.
    setPerguntaProtocolo(true);
  };

  const baixarArquivo = (blob, nomeArquivo) => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = nomeArquivo;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const exportarDoccob = async (formato, ids = selecionados) => {
    const linhas = montarLinhasDoccob(fatura, detalhes, ids);
    if (!linhas.length) return;
    const nome = montarNomeDoccob(fatura);
    if (formato === 'EDI') {
      // Layout PROCEDA 3.0A (registros fixos de 170 posicoes) para importacao no Verum.
      const conteudo = montarArquivoDoccobEdi(fatura, detalhes, ids);
      baixarArquivo(new Blob([conteudo], { type: 'text/plain;charset=utf-8' }), `${nome}.txt`);
      const next = await registrarDoccob(state, {
        fatura_id: fatura.id,
        nome_arquivo: `${nome}.txt`,
        formato: 'EDI',
        cte_ids: ids,
        quantidade_ctes: linhas.length,
        valor_total: linhas.reduce((total, item) => total + Number(item.Valor || 0), 0),
        gerado_por_nome: sessao?.nome || sessao?.email || 'Usuario local',
      });
      onState(next);
      return;
    }
    const ws = XLSX.utils.json_to_sheet(linhas);
    if (formato === 'CSV') {
      const csv = XLSX.utils.sheet_to_csv(ws, { FS: ';' });
      const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${nome}.csv`;
      link.click();
      URL.revokeObjectURL(link.href);
    } else {
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'DOCCOB');
      XLSX.writeFile(wb, `${nome}.xlsx`);
    }
    const next = await registrarDoccob(state, {
      fatura_id: fatura.id,
      nome_arquivo: `${nome}.${formato.toLowerCase()}`,
      formato,
      cte_ids: ids,
      quantidade_ctes: linhas.length,
      valor_total: linhas.reduce((total, item) => total + Number(item.Valor || 0), 0),
      gerado_por_nome: sessao?.nome || sessao?.email || 'Usuario local',
    });
    onState(next);
  };

  const atualizarDetalheManual = async (item, patch, mensagem = '') => {
    const atualizados = detalhesOriginais.map((det) => (det.id === item.id ? { ...det, ...patch } : det));
    onState((atual) => ({ ...atual, detalhes: { ...atual.detalhes, [fatura.id]: atualizados } }));
    // O painel de detalhe do calculo fica em cache por chave (resultadosDetalhe);
    // sem isso, depois de corrigir endereco/canal o painel continuaria mostrando
    // o resultado antigo ate a pagina ser recarregada.
    if (item.chave_cte) {
      setResultadosDetalhe((atual) => {
        if (!atual.has(item.chave_cte)) return atual;
        const copia = new Map(atual);
        copia.delete(item.chave_cte);
        return copia;
      });
    }
    try {
      // Grava SO os campos alterados (a linha da tela traz campos calculados que nao sao colunas,
      // e mandar a linha inteira fazia o banco recusar e a correcao de canal/endereco nao ficava gravada).
      const { error } = await getSupabaseOms().from('fatura_detalhes').update(patch).eq('id', item.id);
      if (error) throw new Error(error.message);
      if (mensagem) setInfoRecalculo(mensagem);
    } catch (error) {
      setErroDetalhes(`A correcao nao foi gravada: ${error.message || String(error)}`);
    }
  };

  const buscarNfManualTracking = async (item) => {
    const chaveNf = String(item.chave_nf_manual || item.chave_nfe_manual || '').replace(/\D/g, '');
    if (!chaveNf) {
      setErroDetalhes('Informe a chave da NF para buscar no Tracking.');
      return;
    }
    setCarregandoDetalheCte(item.chave_cte || item.id);
    setErroDetalhes('');
    try {
      const tracking = await buscarTrackingPorChaveNfeManual(chaveNf);
      if (!tracking) {
        setErroDetalhes('NF nao encontrada no Tracking. Confira a chave/numero informado.');
        return;
      }
      const patch = {
        chave_nf_manual: chaveNf,
        chave_nfe_manual: chaveNf,
        valor_nf: Number(tracking.valorNF || item.valor_nf || 0),
        peso: Number(tracking.peso || tracking.pesoDeclarado || item.peso || 0),
        cubagem: Number(tracking.cubagemFinal || tracking.cubagemTotal || item.cubagem || 0),
        qtd_volumes: Number(tracking.qtdVolumes || item.qtd_volumes || 0),
        canal: item.canal || tracking.canal || tracking.canalOriginal || '',
        cidade_origem: item.cidade_origem || tracking.cidadeOrigem || '',
        uf_origem: item.uf_origem || tracking.ufOrigem || '',
        cidade_destino: item.cidade_destino || tracking.cidadeDestino || '',
        uf_destino: item.uf_destino || tracking.ufDestino || '',
        ibge_origem: item.ibge_origem || tracking.ibgeOrigem || '',
        ibge_destino: item.ibge_destino || tracking.ibgeDestino || '',
        tracking_manual_nf: true,
        motivo_divergencia: 'NF complementar vinculada manualmente pelo Tracking.',
      };
      await atualizarDetalheManual(item, patch, 'NF localizada no Tracking e vinculada ao CT-e. Recalcule para atualizar a auditoria.');
    } catch (error) {
      setErroDetalhes(error.message || String(error));
    } finally {
      setCarregandoDetalheCte(null);
    }
  };

  const atualizarRascunhoCorrecaoEndereco = (itemId, patch) => {
    setCorrecaoEndereco((atual) => ({
      ...atual,
      [itemId]: { tipo: 'destino', valor: '', justificativa: '', ...atual[itemId], ...patch },
    }));
  };

  const salvarCorrecaoEndereco = async (item) => {
    const rascunho = correcaoEndereco[item.id] || { tipo: 'destino', valor: '', justificativa: '' };
    const valor = String(rascunho.valor || '').trim();
    const justificativa = String(rascunho.justificativa || '').trim();
    if (!valor) {
      setErroDetalhes('Informe o CEP ou o codigo IBGE correto (do rodape do CT-e).');
      return;
    }
    if (!justificativa) {
      setErroDetalhes('Informe a justificativa da correcao de endereco.');
      return;
    }
    setSalvandoCorrecaoEndereco(item.id);
    setErroDetalhes('');
    try {
      const digitos = valor.replace(/\D/g, '');
      let resultados = await consultarMunicipiosIbge({ termo: valor, limite: 1 });
      let municipio = resultados[0];
      if (!municipio && digitos.length === 8) {
        // Faixa CEP->IBGE local nao tem esse CEP cadastrado; tenta o ViaCEP
        // publico pra achar cidade/UF e so entao resolver o IBGE.
        try {
          const resp = await fetch(`https://viacep.com.br/ws/${digitos}/json/`);
          const viaCep = resp.ok ? await resp.json() : null;
          if (viaCep && !viaCep.erro && viaCep.localidade) {
            const porCidade = await consultarMunicipiosIbge({ termo: viaCep.localidade, uf: viaCep.uf, limite: 1 });
            municipio = porCidade[0];
          }
        } catch {
          // Sem internet/ViaCEP fora do ar: segue sem resultado.
        }
      }
      if (!municipio) {
        setErroDetalhes('Nao encontrei cidade para esse CEP/IBGE. Confira o valor informado ou tente o codigo IBGE diretamente.');
        return;
      }
      const ehOrigem = rascunho.tipo === 'origem';
      const patch = ehOrigem ? {
        cidade_origem: municipio.cidade,
        uf_origem: municipio.uf,
        ibge_origem: municipio.ibge,
      } : {
        cidade_destino: municipio.cidade,
        uf_destino: municipio.uf,
        ibge_destino: municipio.ibge,
      };
      patch.endereco_corrigido_manual = true;
      patch.justificativa_correcao_endereco = justificativa;
      patch.motivo_divergencia = `Endereco de ${ehOrigem ? 'origem' : 'destino'} corrigido manualmente para ${municipio.cidade}/${municipio.uf} (endereco do rodape do CT-e). Justificativa: ${justificativa}`;
      await atualizarDetalheManual(item, patch, `Endereco corrigido para ${municipio.cidade}/${municipio.uf}. Recalcule para aplicar.`);
      atualizarRascunhoCorrecaoEndereco(item.id, { valor: '', justificativa: '' });
    } catch (error) {
      setErroDetalhes(error.message || String(error));
    } finally {
      setSalvandoCorrecaoEndereco(null);
    }
  };

  const atualizarRascunhoCorrecaoCanal = (itemId, patch) => {
    setCorrecaoCanal((atual) => ({
      ...atual,
      [itemId]: { canal: '', justificativa: '', ...atual[itemId], ...patch },
    }));
  };

  const salvarCorrecaoCanal = async (item) => {
    const rascunho = correcaoCanal[item.id] || { canal: '', justificativa: '' };
    const canal = String(rascunho.canal || '').trim().toUpperCase();
    const justificativa = String(rascunho.justificativa || '').trim();
    if (!canal) {
      setErroDetalhes('Informe o canal correto do CT-e.');
      return;
    }
    if (!justificativa) {
      setErroDetalhes('Informe a justificativa da correcao de canal.');
      return;
    }
    setSalvandoCorrecaoCanal(item.id);
    setErroDetalhes('');
    try {
      const quemFez = sessao?.nome || sessao?.email || 'Usuario local';
      const patch = {
        canal,
        canal_corrigido_manual: true,
        justificativa_correcao_canal: justificativa,
        canal_corrigido_por: quemFez,
        canal_corrigido_em: new Date().toISOString(),
        motivo_divergencia: `Canal corrigido manualmente de ${item.canal || '?'} para ${canal} por ${quemFez}. Justificativa: ${justificativa}`,
      };
      await atualizarDetalheManual(item, patch, `Canal corrigido para ${canal}. Recalcule para aplicar.`);
      atualizarRascunhoCorrecaoCanal(item.id, { canal: '', justificativa: '' });
    } catch (error) {
      setErroDetalhes(error.message || String(error));
    } finally {
      setSalvandoCorrecaoCanal(null);
    }
  };

  const reauditar = async () => {
    setReauditando(true);
    setErroDetalhes('');
    try {
      const next = await reauditarFatura(state, fatura, detalhes, sessao?.nome || sessao?.email || 'Usuario local');
      onState(next);
    } catch (error) {
      setErroDetalhes(error.message || String(error));
    } finally {
      setReauditando(false);
    }
  };

  // Recalcula de verdade os CT-es que ainda não foram processados (motor de
  // auditoria + tabelas cadastradas), salva o resultado em
  // auditoria_cte_resultados e, na sequência, reauditar a fatura pra puxar os
  // valores recém-calculados pros detalhes e agregados da fatura.
  const recalcular = async (idsAlvo, modoPorId = null) => {
    cancelarRecalculoRef.current = false;
    setCancelandoRecalculo(false);
    setRecalculando(true);
    setErroDetalhes('');
    setInfoRecalculo('');
    try {
      // Se tiver CT-e marcado no checkbox, recalcula só esses; sem marcação,
      // recalcula so a lista da aba aberta (ex.: os 44 "Sem calculo"), não a
      // fatura inteira — senão reprocessa CT-es que já estão OK à toa.
      const idsRecalculo = Array.isArray(idsAlvo) ? idsAlvo : selecionados;
      // Linhas sem chave (fatura importada so com o numero): acha a chave na base pelo numero + CNPJ.
      const vinculo = await vincularChavesDetalhesPorNumero(fatura, detalhesOriginais);
      if (vinculo.vinculados) {
        onState((atual) => ({ ...atual, detalhes: { ...atual.detalhes, [fatura.id]: vinculo.detalhes } }));
      }
      const chaveVinculada = new Map(vinculo.detalhes.map((d) => [d.id, d.chave_cte]));
      const comChave = (lista) => lista.map((d) => (d.chave_cte ? d : { ...d, chave_cte: chaveVinculada.get(d.id) || d.chave_cte }));
      const detalhesAtuais = comChave(detalhes);
      const listaAbaAtiva = tab === 'sem-calculo' ? comChave(semCalculo) : tab === 'divergencias' ? comChave(divergencias) : detalhesAtuais;
      const alvo = idsRecalculo.length
        ? detalhesAtuais.filter((item) => idsRecalculo.includes(item.id))
        : listaAbaAtiva;
      const chaves = alvo.map((item) => item.chave_cte).filter(Boolean);
      if (!chaves.length) throw new Error('Esta fatura não possui CT-es com chave para recalcular.');

      // Correcoes manuais da fatura (NF, peso, endereco, canal, reentrega, forma de peso): mesma montagem do Reavaliar do robo.
      const { valorNfOverridePorChave, trackingOverridePorChave, reentregaPorChave, modoPesoPorChave, chavesAutoPeso } = montarCorrecoesCalculoFatura(alvo, {
        modoPorId,
        pesoTrackingMaisProximo: Boolean(fatura.peso_tracking_mais_proximo),
      });
      const opcoesCalculoFatura = {
        ignorarCubagem: true,
        valorNfOverridePorChave,
        trackingOverridePorChave,
        reentregaPorChave,
        deveCancelar: () => cancelarRecalculoRef.current,
      };
      let { registros, encontrados, naoEncontrados } = await processarEmBlocosLimitados(chaves, processarCtesPorChave, setProgressoRecalculo, {
        ...opcoesCalculoFatura,
        modoPesoPorChave: fatura.peso_tracking_mais_proximo ? Object.fromEntries(Object.entries(modoPesoPorChave).filter(([chave]) => !chavesAutoPeso.has(chave))) : modoPesoPorChave,
      });
      // Flag da fatura "Usar o maior peso (CT-e ou Tracking)": calcula de novo com o peso do Tracking e, CT-e a CT-e,
      // fica com o de MAIOR PESO (CT-e x Tracking cubado). CT-e com forma de peso escolhida manualmente agora
      // (botao da linha) fica de fora e usa a escolha.
      if (fatura.peso_tracking_mais_proximo && chavesAutoPeso.size && !cancelarRecalculoRef.current) {
        const modoTracking = { ...modoPesoPorChave };
        chavesAutoPeso.forEach((chave) => { modoTracking[chave] = 'tracking'; });
        const comTracking = await processarEmBlocosLimitados([...chavesAutoPeso], processarCtesPorChave, setProgressoRecalculo, { ...opcoesCalculoFatura, modoPesoPorChave: modoTracking });
        const porChaveTracking = new Map((comTracking.registros || []).map((r) => [normalizarChaveCte(r.chave_cte), r]));
        let trocados = 0;
        registros = registros.map((r) => {
          const chave = normalizarChaveCte(r.chave_cte);
          if (!chavesAutoPeso.has(chave)) return r;
          const { usarTracking, registro } = escolherMaiorPeso(r, porChaveTracking.get(chave));
          if (usarTracking) trocados += 1;
          return registro;
        });
        setInfoRecalculo(`Maior peso: ${trocados} CT-e(s) ficaram com o peso do Tracking (maior que o do CT-e).`);
      }
      if (cancelarRecalculoRef.current) throw new Error('Processamento cancelado pelo usuário. Nenhum resultado parcial foi salvo.');
      if (registros.length) {
        const competenciaRef = registros.find((r) => r.competencia)?.competencia || new Date().toISOString().slice(0, 7);
        await salvarRecorteCarregadoAuditoria({
          competencia: competenciaRef,
          registros,
          atualizarResumoMensal: false,
          onProgress: setProgressoRecalculo,
        });
      }

      setProgressoRecalculo({ etapa: 'atualizando_faturas', carregados: 0, total: 1 });
      const next = await reauditarFatura(state, fatura, detalhesAtuais, sessao?.nome || sessao?.email || 'Usuario local');
      onState(next);
      // Refaz a referência com TODOS os CT-es da fatura (não só os recalculados
      // agora), senão perde a referência de quem ficou fora da seleção.
      const referencia = await buscarReferenciaCtes(detalhesAtuais.map((item) => item.chave_cte));
      setReferenciaCtes(referencia);
      setProgressoRecalculo({ etapa: 'concluido', carregados: 1, total: 1 });
      const escopo = idsRecalculo.length ? `${idsRecalculo.length} CT-e(s)` : 'todos os CT-es da fatura';
      setInfoRecalculo((anterior) => `Recalculado ${escopo}: ${encontrados} encontrado(s) e salvo(s)${naoEncontrados ? `, ${naoEncontrados} não encontrado(s) na base de CT-es.` : '.'}${anterior && anterior.startsWith('Maior peso') ? ` ${anterior}` : ''}`);
    } catch (error) {
      setErroDetalhes(error.message || String(error));
    } finally {
      setRecalculando(false);
      setCancelandoRecalculo(false);
      setProgressoRecalculo(null);
    }
  };

  const cancelarRecalculo = () => {
    cancelarRecalculoRef.current = true;
    setCancelandoRecalculo(true);
    setInfoRecalculo('Cancelamento solicitado. Encerrando a etapa atual com segurança...');
  };

  const vincularSubstituta = async () => {
    const nova = state.faturas.find((item) => item.id === novaFaturaId);
    if (!nova) return;
    try {
      const next = await vincularNovaFatura(state, fatura, nova, sessao?.nome || sessao?.email || 'Usuario local');
      onState(next);
      setNovaFaturaId('');
      setErroDetalhes('');
    } catch (error) {
      setErroDetalhes(error.message || String(error));
    }
  };

  const baixarLaudoFatura = async (versao = 'interno') => {
    const transportador = versao === 'transportador' || versao === 'email';
    // Link de confirmacao direto no laudo: o transportador clica "OK" e a
    // fatura ja atualiza sozinha (ver AprovacaoGestao/api/portal-fatura).
    let linkConfirmacao = '';
    if (transportador) {
      let estadoLaudo = state;
      let faturaLaudo = fatura;
      try {
        const resultado = await gerarLinkConfirmacaoFatura(state, fatura);
        estadoLaudo = resultado.state;
        faturaLaudo = estadoLaudo.faturas.find((item) => item.id === fatura.id) || fatura;
        onState(estadoLaudo);
        linkConfirmacao = resultado.url;
      } catch (error) {
        setErroDetalhes(`Nao foi possivel gerar o link de confirmacao: ${error.message}`);
      }
      // Mandou o laudo pro transportador: fatura passa a aguardar a resposta
      // dele. So marca se ainda nao passou dessa etapa (nao regride fatura
      // ja liberada/paga/etc so porque reimprimiu o laudo). Usa o estado ja com
      // o token (senao o estado velho apagaria o link recem-gerado).
      if (!STATUS_NAO_REGREDIR_LAUDO.has(fatura.status)) {
        const next = await atualizarFaturaAuditoria(estadoLaudo, { ...faturaLaudo, status: 'AGUARDANDO_TRANSPORTADORA' }, {
          acao: 'STATUS_ALTERADO',
          status_anterior: fatura.status,
          status_novo: 'AGUARDANDO_TRANSPORTADORA',
          descricao: 'Laudo enviado ao transportador — aguardando confirmacao.',
          usuario_nome: sessao?.nome || sessao?.email || 'Usuario local',
          usuario_email: sessao?.email || '',
        });
        onState(next);
      }
    }
    // A referencia da tela vem sem detalhes_calculo (perf); o laudo precisa deles.
    let linhas = detalhes;
    try {
      const refsDetalhe = await buscarReferenciaCtes(detalhes.flatMap((item) => [item.chave_cte, item.numero_cte]), { comDetalhes: true });
      linhas = detalhes.map((item) => {
        const ref = refsDetalhe.get(normalizarChaveCte(item.chave_cte)) || refsDetalhe.get(normalizarChaveCte(item.numero_cte));
        return ref?.detalhes_calculo ? { ...item, detalhes_calculo: ref.detalhes_calculo } : item;
      });
    } catch (error) {
      console.warn('Nao foi possivel carregar os detalhes de calculo para o laudo.', error);
    }
    {
      const semDetalheLaudo = linhas.filter((item) => !item.detalhes_calculo).length;
      if (semDetalheLaudo) setInfoRecalculo(`Atencao: ${semDetalheLaudo} CT-e(s) ficaram sem detalhe de calculo no laudo (falha ao consultar a base ou CT-e nunca calculado). Recalcule esses CT-es e gere o laudo de novo.`);
    }
    const titulo = transportador ? 'Relatorio de divergencias de frete' : 'Laudo interno de auditoria de fatura';
    const toleranciaLaudo = carregarToleranciaAuditoria();
    const opts = { ...opcoesLaudoTransportador, transportador };
    const linhasParaResumo = aplicarMascaraLaudoTransportador(linhas, opts, toleranciaLaudo);
    const resumo = resumirDetalhesAuditoria(linhasParaResumo, toleranciaLaudo);
    const totalDescontarLaudo = descontoConformeEscolha(
      resumo.cobrancaAcima,
      resumo.cobrancaAbaixo,
      faturaConsideraMenor(fatura),
    );
    if (transportador) registrarNumerosLaudoConfirmacao(fatura.id, { calculado: resumo.calculoAmd, desconto: totalDescontarLaudo });
    const cards = [
      ['CT-es', resumo.total],
      ['Calculados AMD', resumo.calculados],
      ['Divergentes', resumo.divergentes],
      ['Sem calculo', resumo.semCalculo],
      ['Frete pago', dinheiro(resumo.fretePago)],
      ['Calculo AMD', dinheiro(resumo.calculoAmd)],
      ['Cobranca acima', dinheiro(resumo.cobrancaAcima)],
      ['Cobranca abaixo', dinheiro(resumo.cobrancaAbaixo)],
      ['Total a descontar', dinheiro(totalDescontarLaudo)],
    ];
    const rows = linhas
      .map((item) => {
      const base = referenciaCtes.get(normalizarChaveCte(item.chave_cte))
        || referenciaCtes.get(normalizarChaveCte(item.numero_cte));
      const origem = base?.cidade_origem || item.origem;
      const destino = base?.cidade_destino || item.destino;
      const rota = origem || destino
        ? `${origem || '-'}/${base?.uf_origem || ''} -> ${destino || '-'}/${base?.uf_destino || ''}`
        : '-';
      const { statusPublico, diffPublico, calculadoPublico, masked, descontoSemTabela } = prepararLinhaLaudoTransportador(item, opts, toleranciaLaudo);
      const detalheId = `cte-${escapeHtmlAuditoria(item.numero_cte || item.id || '')}-${Math.random().toString(36).slice(2)}`;
      const pesoLinha = Number(item.peso || base?.peso || 0);
      return `
        <tr class="main-row" onclick="toggleDetail('${detalheId}')">
          <td>${escapeHtmlAuditoria(item.numero_cte || '-')}</td>
          <td>${escapeHtmlAuditoria(item.chave_cte || '-')}</td>
          <td>${escapeHtmlAuditoria(rota)}</td>
          <td>${escapeHtmlAuditoria(item.canal || base?.canal || '-')}</td>
          <td>${pesoLinha > 0 ? `${numeroFmt(pesoLinha, 3)} kg` : '-'}</td>
          <td>${dinheiro(item.valor_frete)}</td>
          <td>${Number(item.calculado_frete || 0) ? dinheiro(calculadoPublico) : '-'}</td>
          <td>${dinheiro(diffPublico)}</td>
          <td>${escapeHtmlAuditoria(statusPublico)}</td>
        </tr>
        <tr id="${detalheId}" class="detail-row"><td colspan="9">${detalhesCalculoHtmlFatura(item, { masked, calculadoPublico, diffPublico, descontoSemTabela })}</td></tr>`;
    }).join('');
    const semEntrega = entregaCtes ? linhas.filter((item) => entregaCtes.get(chaveEntregaRegistro(item))?.status !== STATUS_ENTREGA.ENTREGUE) : [];
    // CT-es com cobranca acima (os do card): o portal "Confirmar fatura" lista pra ela responder um a um.
    if (transportador && linkConfirmacao) {
      await salvarDivergenciasFatura(fatura, ctesCobrancaAcima(linhasParaResumo, (dif) => dentroDaToleranciaAuditoria(dif, toleranciaLaudo)));
    }
    const linkEntrega = transportador ? urlPortalEntrega(linkConfirmacao) : '';
    if (linkEntrega && semEntrega.length) {
      await salvarPendenciasEntrega(fatura, semEntrega.map((item) => ({ ...item, entrega_status: entregaCtes.get(chaveEntregaRegistro(item))?.status })));
    }
    const blocoEntregaLaudo = semEntrega.length
      ? `<div style="margin:0 0 14px;padding:14px 18px;background:#fef2f2;border:1px solid #fca5a5;border-radius:10px;color:#7f1d1d"><details><summary style="cursor:pointer;font-weight:700">⚠ ${semEntrega.length} CT-e(s) sem entrega comprovada — clique para ver os detalhes</summary><p style="margin:6px 0 0;font-size:13px">O pagamento da fatura só é liberado quando todos os CT-es estiverem entregues. Envie o comprovante de entrega (canhoto/POD) dos CT-es: <b>${semEntrega.map((item) => `${escapeHtmlAuditoria(item.numero_cte || item.chave_cte || '-')}${entregaCtes.get(chaveEntregaRegistro(item))?.status === STATUS_ENTREGA.NAO_ENTREGUE ? ' (não entregue)' : ' (sem rastreamento)'}`).join(' · ')}</b></p></details>${botaoPortalEntrega(linkEntrega)}</div>`
      : '';
    const jaConfirmada = fatura.confirmacao_transportador_status === 'APROVADO';
    const blocoConfirmacaoLaudo = linkConfirmacao
      ? (jaConfirmada
        ? `<div style="margin:0 0 14px;padding:14px 18px;background:#dcfce7;border:1px solid #86efac;border-radius:10px;color:#065f46"><strong>✓ Fatura ja confirmada</strong>${fatura.confirmacao_transportador_em ? ` em ${escapeHtmlAuditoria(new Date(fatura.confirmacao_transportador_em).toLocaleString('pt-BR'))}` : ''}${fatura.confirmacao_transportador_por ? ` por ${escapeHtmlAuditoria(fatura.confirmacao_transportador_por)}` : ''}.</div>`
        : `<div style="margin:0 0 14px;padding:18px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;color:#1e3a8a;display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap"><div><strong>Confirmacao da fatura</strong><p style="margin:4px 0 0;font-size:13px">Confira os CT-es abaixo e clique para confirmar a fatura — a confirmacao atualiza o status automaticamente, sem precisar responder por e-mail.</p></div><a href="${escapeHtmlAuditoria(linkConfirmacao)}" target="_blank" rel="noopener" style="background:#0f6b3e;color:#fff;font-weight:700;padding:12px 20px;border-radius:9px;text-decoration:none;white-space:nowrap">OK, confirmar fatura</a><a href="${escapeHtmlAuditoria(linkConfirmacao)}" target="_blank" rel="noopener" style="background:#b45309;color:#fff;font-weight:700;padding:12px 20px;border-radius:9px;text-decoration:none;white-space:nowrap">Não concordo — contestar / enviar evidências</a></div>`)
      : '';
    const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtmlAuditoria(titulo)} - ${escapeHtmlAuditoria(fatura.numero_fatura)}</title>
  <style>
    body{font-family:Arial,sans-serif;color:#061a44;margin:0;background:#f4f7fb}
    .hero{background:#071d49;color:white;padding:26px 34px}
    .wrap{padding:24px 34px}
    .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin:18px 0}
    .card{border:1px solid #d6e0ef;border-radius:12px;background:white;padding:14px}
    .card span{display:block;color:#64748b;font-size:12px;font-weight:700}
    .card strong{display:block;font-size:22px;margin-top:6px}
    table{width:100%;border-collapse:collapse;background:white;border:1px solid #d6e0ef;border-radius:12px;overflow:hidden}
    th,td{border-bottom:1px solid #e5ebf5;padding:9px 10px;text-align:left;font-size:12px}
    th{background:#eef4ff}.main-row{cursor:pointer}.main-row:hover{background:#f8fbff}.detail-row{display:none;background:#fbfdff}.detail-row.open{display:table-row}.calc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}.calc-box{border:1px solid #dbe3ef;border-radius:10px;background:white;padding:12px}.calc-box h4{margin:0 0 8px}.calc-line{display:flex;justify-content:space-between;gap:12px;border-bottom:1px solid #e5ebf5;padding:4px 0}.calc-line span{color:#64748b}.calc-line strong{text-align:right}.calc-empty{color:#64748b}.note{padding:12px 14px;border-radius:8px;background:#eff6ff;color:#1e3a8a;margin:16px 0;font-size:13px;font-weight:600}
    .report-actions{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:16px 0}
    .export-button{border:0;border-radius:8px;background:#0f6b3e;color:#fff;font-weight:700;padding:11px 16px;cursor:pointer;white-space:nowrap}
    .filters{display:grid;grid-template-columns:minmax(240px,2fr) minmax(170px,1fr) auto auto;align-items:end;gap:10px;padding:12px;margin:0 0 12px;background:#f8fafc;border:1px solid #d6e0ef;border-radius:9px}
    .filters label{display:flex;flex-direction:column;gap:5px;color:#475569;font-size:11px;font-weight:700}
    .filters input,.filters select{box-sizing:border-box;width:100%;border:1px solid #cbd5e1;border-radius:7px;background:#fff;padding:9px;color:#0f172a}
    .clear-button{border:1px solid #cbd5e1;border-radius:7px;background:#fff;padding:9px 12px;cursor:pointer}
    .filters strong{padding:9px 0;white-space:nowrap}
    @media(max-width:850px){.filters{grid-template-columns:1fr 1fr}.filters label:first-child{grid-column:1/-1}}
    @media print{.filters,.export-button{display:none}}
  </style>
</head>
<body>
  <div class="hero">
    <h1>${escapeHtmlAuditoria(titulo)}</h1>
    <p>Fatura ${escapeHtmlAuditoria(fatura.numero_fatura)} - ${escapeHtmlAuditoria(fatura.transportadora)} - gerado em ${new Date().toLocaleString('pt-BR')}</p>
  </div>
  <div class="wrap">
    <div class="cards">${cards.map(([label, value]) => `<div class="card"><span>${escapeHtmlAuditoria(label)}</span><strong>${escapeHtmlAuditoria(value)}</strong></div>`).join('')}</div>
    ${blocoConfirmacaoLaudo}
    ${blocoEntregaLaudo}
    <div class="note">Clique em cima de qualquer CT-e na tabela abaixo para abrir os detalhes completos do calculo (taxas, ICMS, base do frete etc.).</div>
    <div class="filters">
      <label>Buscar<input id="filtro-busca" type="search" placeholder="CT-e, chave, rota ou canal" oninput="aplicarFiltros()"></label>
      <label>Situacao<select id="filtro-status" onchange="aplicarFiltros()">
        <option value="">Todas</option>
        <option value="DIVERGENTE">Somente divergentes</option>
        <option value="OK">OK</option>
      </select></label>
      <button type="button" class="clear-button" onclick="limparFiltros()">Limpar filtros</button>
      <strong id="resultado-filtro"></strong>
    </div>
    <div class="report-actions">
      <button class="export-button" type="button" onclick="exportarExcel()">Exportar Excel</button>
    </div>
    <table>
      <thead><tr><th>CT-e</th><th>Chave</th><th>Rota</th><th>Canal</th><th>Peso</th><th>Frete pago</th><th>Calculo AMD</th><th>Diferenca</th><th>Status</th></tr></thead>
      <tbody id="tabela-fatura-body">${rows || '<tr><td colspan="9">Nenhum CT-e encontrado nesta fatura.</td></tr>'}</tbody>
    </table>
  </div>
  <script>
    function toggleDetail(id){var el=document.getElementById(id);if(!el)return;el.style.display='';el.classList.toggle('open')}
    function normalizarFiltro(v){return String(v||'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toUpperCase()}
    function aplicarFiltros(){
      var busca=normalizarFiltro(document.getElementById('filtro-busca').value);
      var status=document.getElementById('filtro-status').value;
      var visiveis=0;
      document.querySelectorAll('#tabela-fatura-body .main-row').forEach(function(row){
        var cols=row.cells;
        var texto=normalizarFiltro(row.textContent);
        var statusLinha=String(cols[8]&&cols[8].textContent||'').trim().toUpperCase();
        var atendeStatus=!status||(status==='DIVERGENTE'?statusLinha!=='OK':statusLinha===status);
        var mostrar=(!busca||texto.includes(busca))&&atendeStatus;
        row.style.display=mostrar?'':'none';
        var detalhe=row.nextElementSibling;
        if(!mostrar&&detalhe&&detalhe.classList.contains('detail-row')){detalhe.style.display='none';detalhe.classList.remove('open')}
        if(mostrar)visiveis++;
      });
      document.getElementById('resultado-filtro').textContent=visiveis+' CT-e(s) exibido(s)';
    }
    function limparFiltros(){
      document.getElementById('filtro-busca').value='';
      document.getElementById('filtro-status').value='';
      aplicarFiltros();
    }
    ${SCRIPT_EXCEL_LAUDO}
    function exportarExcel(){
      var tabela=document.getElementById('tabela-fatura-body').closest('table');
      var fixas=['CT-e','Chave','Rota','Canal','Peso','Frete pago','Calculo AMD','Diferenca','Status'];
      var regs=[];
      tabela.querySelectorAll('tbody .main-row').forEach(function(row){
        if(row.style.display==='none')return;
        regs.push({base:Array.from(row.cells).map(function(c){return c.textContent.trim()}),mapa:mapaDetalheLaudo(row.nextElementSibling)});
      });
      gerarXlsLaudo(fixas,regs,'laudo_fatura_${escapeHtmlAuditoria(fatura.numero_fatura)}.xls');
    }
    aplicarFiltros();
  </script>
</body>
</html>`;
    const sufixo = versao === 'email' ? 'email_transportador' : versao;
    const nomeLaudoFatura = `laudo_fatura_${fatura.numero_fatura}_${sufixo}.html`;
    baixarArquivo(new Blob([html], { type: 'text/html;charset=utf-8' }), nomeLaudoFatura);
    // Laudo para o transportador: baixa tambem o rascunho de e-mail (.eml) com o
    // laudo anexado. O botao "Baixar e-mail" garante o arquivo se o navegador
    // bloquear o 2o download automatico.
    if (transportador) {
      const corpoEmail = montarCorpoEmailLaudo({
        transportadora: fatura.transportadora,
        faturas: [{ numero: fatura.numero_fatura, url: linkConfirmacao }],
        totalCtes: resumo.total,
        divergentes: resumo.divergentes,
        semEntrega: semEntrega.length,
        cobrancaAcima: resumo.cobrancaAcima,
        totalDescontar: totalDescontarLaudo,
        // Assinatura do e-mail e sempre "Auditoria de Fretes" (sem o nome de quem gerou o laudo).
      }, dinheiro);
      const eml = montarEml({
        assunto: `Laudo de auditoria de fretes${fatura.transportadora ? ` - ${fatura.transportadora}` : ''} - fatura ${fatura.numero_fatura}`,
        corpoHtml: corpoEmail,
        anexoHtml: html,
        anexoNome: nomeLaudoFatura,
      });
      const nomeEml = `email-laudo-fatura-${fatura.numero_fatura}-${slugArquivoEmail(fatura.transportadora) || 'transportadora'}.eml`;
      setEmlLaudoFatura({ conteudo: eml, nome: nomeEml });
      setTimeout(() => baixarArquivo(new Blob([eml], { type: 'message/rfc822' }), nomeEml), 600);
    }
  };

  const selecionar = (id) => setSelecionados((lista) =>
    lista.includes(id) ? lista.filter((item) => item !== id) : [...lista, id]);

  // Busca (uma vez, com cache local) e alterna o painel de detalhe do calculo
  // de um CT-e — mesmo painel usado na Auditoria CT-e.
  const alternarDetalheCte = async (item) => {
    if (cteExpandido === item.id) {
      setCteExpandido(null);
      return;
    }
    setCteExpandido(item.id);
    if (!item.chave_cte || resultadosDetalhe.has(item.chave_cte)) return;
    setCarregandoDetalheCte(item.chave_cte);
    try {
      const resultado = await buscarResultadoAuditoriaPorChave(item.chave_cte);
      const mesclado = resultado ? {
        ...resultado,
        valor_nf: numeroValorNfAuditoria(resultado, item),
        peso: numeroPesoAuditoria(resultado, item),
        valor_cte: numeroFlexAuditoria(resultado.valor_cte) || numeroFlexAuditoria(item.valor_frete),
        valor_calculado_verum: numeroFlexAuditoria(resultado.valor_calculado_verum) || numeroFlexAuditoria(item.calculado_frete_verum),
      } : null;
      setResultadosDetalhe((atual) => new Map(atual).set(item.chave_cte, mesclado));
    } catch (error) {
      setResultadosDetalhe((atual) => new Map(atual).set(item.chave_cte, null));
      setErroDetalhes(error.message || 'Erro ao carregar o detalhe do cálculo.');
    } finally {
      setCarregandoDetalheCte(null);
    }
  };

  const selecionarTabelaCteFatura = async (item, alternativa) => {
    const chave = item.chave_cte;
    const resultadoAtual = resultadosDetalhe.get(chave);
    if (!chave || !resultadoAtual || !alternativa) return;
    const atualizado = montarResultadoComTabelaAuditoria(resultadoAtual, alternativa);
    setSelecionandoTabelaCte(chave);
    setErroDetalhes('');
    setResultadosDetalhe((atual) => new Map(atual).set(chave, atualizado));
    setReferenciaCtes((atual) => {
      const proximo = new Map(atual);
      proximo.set(normalizarChaveCte(chave), atualizado);
      return proximo;
    });
    setDetalhes((atual) => atual.map((detalhe) => (
      detalhe.id === item.id
        ? { ...detalhe, calculado_frete: atualizado.valor_calculado, diferenca: atualizado.diferenca, detalhes_calculo: atualizado.detalhes_calculo }
        : detalhe
    )));
    try {
      const competenciaRef = atualizado.competencia || new Date().toISOString().slice(0, 7);
      await salvarRecorteCarregadoAuditoria({
        competencia: competenciaRef,
        registros: [atualizado],
        atualizarResumoMensal: false,
      });
      setInfoRecalculo(`Tabela "${alternativa.variante || 'Principal'}" aplicada e salva no CT-e ${item.numero_cte || chave}.`);
    } catch (error) {
      setErroDetalhes(error.message || 'Erro ao salvar a tabela escolhida para o CT-e.');
    } finally {
      setSelecionandoTabelaCte(null);
    }
  };

  // Força a releitura da base (auditoria_cte_resultados) só dos CT-es selecionados
  // (ou de todos os "fora da base" se nada estiver selecionado), sem recalcular.
  const [atualizandoBase, setAtualizandoBase] = useState(false);
  const atualizarDaBase = async () => {
    const alvo = selecionados.length
      ? detalhes.filter((item) => selecionados.includes(item.id))
      : detalhes.filter((item) => !referenciaCtes.has(normalizarChaveCte(item.chave_cte)) && !referenciaCtes.has(normalizarChaveCte(item.numero_cte)));
    if (!alvo.length) {
      setInfoRecalculo('Todos os CT-es já estão cruzados com a base.');
      return;
    }
    setAtualizandoBase(true);
    setErroDetalhes('');
    try {
      const nova = await buscarReferenciaCtes(alvo.flatMap((item) => [item.chave_cte, item.numero_cte]), { lancarErro: true });
      const achou = (item) => nova.has(normalizarChaveCte(item.chave_cte)) || nova.has(normalizarChaveCte(item.numero_cte));
      setReferenciaCtes((atual) => {
        const proximo = new Map(atual);
        nova.forEach((valor, chave) => proximo.set(chave, valor));
        return proximo;
      });
      setResultadosDetalhe((atual) => {
        const proximo = new Map(atual);
        alvo.forEach((item) => proximo.delete(item.chave_cte));
        return proximo;
      });
      const encontrados = alvo.filter(achou).length;
      const faltam = alvo.length - encontrados;
      setInfoRecalculo(`Base atualizada: ${encontrados} de ${alvo.length} CT-e(s) encontrado(s)${faltam ? `; ${faltam} continuam fora da base — aí sim vale recalcular.` : '.'}`);
    } catch (error) {
      setErroDetalhes(error.message || 'Erro ao atualizar da base.');
    } finally {
      setAtualizandoBase(false);
    }
  };

  // Importa o XML de um CT-e "fora da base": grava na base de CT-es, vincula a
  // chave ao item da fatura e recarrega a referencia (sem recalcular).
  const [importandoXmlId, setImportandoXmlId] = useState(null);
  const importarXmlDoCte = async (item, arquivo) => {
    if (!arquivo) return;
    setImportandoXmlId(item.id);
    setErroDetalhes('');
    try {
      const cte = lerCteXml(await arquivo.text(), arquivo.name);
      const numeroItem = String(item.numero_cte || '').replace(/\D/g, '').replace(/^0+/, '');
      const numeroXml = String(cte.numero_cte || '').replace(/\D/g, '').replace(/^0+/, '');
      if (item.chave_cte && normalizarChaveCte(item.chave_cte) !== cte.chave_cte) {
        throw new Error(`O XML é do CT-e ${cte.numero_cte} (chave ...${cte.chave_cte.slice(-12)}), diferente da chave deste item (...${normalizarChaveCte(item.chave_cte).slice(-12)}).`);
      }
      if (numeroItem && numeroXml && numeroItem !== numeroXml
        && !window.confirm(`O XML é do CT-e ${cte.numero_cte}, mas a linha é do CT-e ${item.numero_cte}. Importar mesmo assim?`)) return;
      const canal = String(item.canal || fatura.canal || '').trim();
      const gravado = await importarCteXmlNaBase(cte, { canal: /^(ATACADO|B2C|AMBOS)$/i.test(canal) ? canal.toUpperCase() : '' });
      // Guarda o arquivo ORIGINAL (bytes intactos) para enviar depois ao OMS; falha aqui nao desfaz a importacao.
      montarRegistroXml(arquivo, cte).then((r) => guardarXmlsOriginais([r])).catch(() => {});
      if (!item.chave_cte) await atualizarDetalheManual(item, { chave_cte: cte.chave_cte });
      const nova = await buscarReferenciaCtes([cte.chave_cte, cte.numero_cte], { lancarErro: true });
      setReferenciaCtes((atual) => {
        const proximo = new Map(atual);
        nova.forEach((valor, chave) => proximo.set(chave, valor));
        return proximo;
      });
      setInfoRecalculo(`XML do CT-e ${cte.numero_cte} importado na base (${cte.cidade_origem}/${cte.uf_origem} → ${cte.cidade_destino}/${cte.uf_destino}, peso ${cte.peso}, NF ${cte.valor_nf}). ${gravado.tracking.encontrado ? `Cruzado com o Tracking${gravado.tracking.rota ? ' (rota do Tracking)' : ''}.` : 'CT-e sem registro no Tracking.'} Agora recalcule o CT-e.`);
    } catch (error) {
      setErroDetalhes(error.message || 'Erro ao importar o XML do CT-e.');
    } finally {
      setImportandoXmlId(null);
    }
  };

  // XMLs enviados ao OMS (painel "CT-es sem chave no OMS"): os que casam com uma
  // linha desta fatura que esta "Fora da base" ja sao importados aqui tambem,
  // pra nao precisar subir o mesmo arquivo duas vezes. Nunca lanca.
  const importarXmlsEnviadosAoOms = async (arquivos) => {
    const semZeros = (v) => String(v || '').replace(/\D/g, '').replace(/^0+/, '');
    const importados = [];
    const falhas = [];
    const registros = [];
    for (const arquivo of arquivos || []) {
      let cte;
      try { cte = lerCteXml(await arquivo.text(), arquivo.name); } catch { continue; } // evento de cancelamento etc.
      try { registros.push(await montarRegistroXml(arquivo, cte)); } catch { /* guardar o original e opcional */ }
      const item = detalhes.find((d) => normalizarChaveCte(d.chave_cte) === cte.chave_cte)
        || detalhes.find((d) => !d.chave_cte && semZeros(d.numero_cte) && semZeros(d.numero_cte) === semZeros(cte.numero_cte));
      if (!item) continue;
      const jaNaBase = referenciaCtes.get(normalizarChaveCte(item.chave_cte)) || referenciaCtes.get(normalizarChaveCte(item.numero_cte));
      if (jaNaBase) continue;
      try {
        const canal = String(item.canal || fatura.canal || '').trim();
        await importarCteXmlNaBase(cte, { canal: /^(ATACADO|B2C|AMBOS)$/i.test(canal) ? canal.toUpperCase() : '' });
        if (!item.chave_cte) await atualizarDetalheManual(item, { chave_cte: cte.chave_cte });
        importados.push(cte);
      } catch (error) {
        falhas.push(`${cte.numero_cte}: ${error.message}`);
      }
    }
    if (registros.length) guardarXmlsOriginais(registros).catch(() => {});
    if (importados.length) {
      try {
        const nova = await buscarReferenciaCtes(importados.flatMap((c) => [c.chave_cte, c.numero_cte]), { lancarErro: true });
        setReferenciaCtes((atual) => {
          const proximo = new Map(atual);
          nova.forEach((valor, chave) => proximo.set(chave, valor));
          return proximo;
        });
      } catch { /* a importacao ja foi gravada; recarregar a fatura mostra */ }
      setInfoRecalculo(`${importados.length} CT-e(s) que estavam fora da base foram importados aqui também (${importados.map((c) => c.numero_cte).join(', ')}). Agora recalcule esses CT-es.`);
    }
    return { importados: importados.length, falhas };
  };

  // Corrige origem/destino da base pelo tracking (selecionados, ou os sem
  // calculo se nada estiver marcado) e ja recalcula esses CT-es.
  const [corrigindoTracking, setCorrigindoTracking] = useState(false);
  const corrigirBasePeloTracking = async () => {
    const alvo = selecionados.length
      ? detalhes.filter((item) => selecionados.includes(item.id))
      : detalhes.filter((item) => !(Number(item.calculado_frete || 0) > 0));
    if (!alvo.length) { setInfoRecalculo('Nenhum CT-e sem cálculo ou selecionado para corrigir.'); return; }
    setCorrigindoTracking(true);
    setErroDetalhes('');
    setInfoRecalculo('');
    let resumo;
    try {
      setInfoRecalculo(`Etapa 1/2 — consultando o tracking de ${alvo.length} CT-e(s)...`);
      resumo = await corrigirBaseCtesPeloTracking(alvo.map((item) => item.chave_cte), (p) => {
        setInfoRecalculo(`Etapa 1/2 — ${p.etapa === 'consultando' ? 'consultando o tracking' : 'corrigindo a base pelo tracking'}: ${p.processados} de ${p.total} CT-e(s) (${p.corrigidos} corrigido(s) até agora)...`);
      });
    } catch (error) {
      setErroDetalhes(error.message || 'Erro ao corrigir a base pelo tracking.');
      setCorrigindoTracking(false);
      return;
    }
    setCorrigindoTracking(false);
    setInfoRecalculo(`Etapa 1/2 concluída: ${resumo.corrigidos.length} corrigido(s), ${resumo.iguais} já iguais, ${resumo.semTracking} sem tracking. Etapa 2/2 — recalculando ${alvo.length} CT-e(s)...`);
    const lista = resumo.corrigidos.map((c) => `${c.chave.slice(25, 34)}: ${c.de} → ${c.para}`).slice(0, 5).join(' | ');
    await recalcular(alvo.map((item) => item.id));
    setInfoRecalculo(`Base corrigida pelo tracking: ${resumo.corrigidos.length} CT-e(s) corrigido(s), ${resumo.iguais} já estavam iguais, ${resumo.semTracking} sem tracking. Recalculados ${alvo.length}.${lista ? ` Ex.: ${lista}` : ''}`);
  };

  const ctesNaBase = detalhes.filter((item) =>
    referenciaCtes.has(normalizarChaveCte(item.chave_cte))
    || referenciaCtes.has(normalizarChaveCte(item.numero_cte))).length;

  const canaisDisponiveisCtes = [...new Set(detalhes.map((item) =>
    item.canal || referenciaCtes.get(normalizarChaveCte(item.chave_cte))?.canal
    || referenciaCtes.get(normalizarChaveCte(item.numero_cte))?.canal).filter(Boolean))];

  const statusFiltroCte = (item, base) => {
    const semValorNf = detalheSemValorNf(item, base);
    if (semValorNf) return 'sem_nf';
    const cor = corStatusLinhaAuditoria(item, toleranciaFatura);
    if (!cor) return 'sem_calculo';
    if (cor.borda === '#16a34a') return 'ok';
    return cor.borda === '#dc2626' ? 'acima' : 'abaixo';
  };

  // Cards do resumo viram filtro: clicar leva a lista de CT-es filtrada; clicar de novo limpa.
  const cliqueCard = (status) => {
    const ativo = tab === 'ctes' && filtroStatusCte === status && status !== 'todos';
    setTab('ctes');
    setFiltroStatusCte(ativo ? 'todos' : status);
  };
  const cardAtivo = (status) => tab === 'ctes' && filtroStatusCte === status;

  // Reconsulta a entrega (tracking) dos CT-es e o pagamento/partida da fatura aberta,
  // pra nao depender de reabrir a fatura ou recarregar a pagina apos a base do dia.
  const atualizarEntregaEPartida = async () => {
    setAtualizandoEntregaPartida(true);
    setMsgEntregaPartida('');
    setEntregaErroFatura('');
    try {
      const registros = detalhes.map((item) => {
        const base = referenciaCtes.get(normalizarChaveCte(item.chave_cte)) || referenciaCtes.get(normalizarChaveCte(item.numero_cte));
        return { ...item, chave_nfe: item.chave_nfe || base?.chave_nfe };
      });
      const [mapa, extras] = await Promise.all([
        buscarStatusEntregaCtes(registros),
        carregarPlataformaAuditoriaFinanceiro(),
      ]);
      setEntregaCtes(mapa);
      let next = { ...state, ...extras };
      const jaPagas = ['PAGA', 'PAGA_COM_DIVERGENCIA', 'PAGA_COM_DESCONTO'];
      const pagamentosFatura = (extras.pagamentos || []).filter((item) => item.fatura_id === fatura.id
        && (item.resultado === 'PAGO' || item.resultado === 'DIVERGENTE'));
      let baixada = false;
      if (pagamentosFatura.length && !jaPagas.includes(fatura.status)) {
        next = await atualizarStatusFaturasPagasEmLote(next, pagamentosFatura, sessao?.nome || sessao?.email || 'Usuario local');
        baixada = true;
      }
      onState(next);
      const entregues = registros.filter((item) => mapa.get(chaveEntregaRegistro(item))?.status === STATUS_ENTREGA.ENTREGUE).length;
      setMsgEntregaPartida(`Atualizado: ${entregues}/${registros.length} CT-e(s) entregue(s) · ${pagamentosFatura.length ? (baixada ? 'pagamento encontrado e fatura marcada como paga' : 'pagamento ja refletido na fatura') : 'sem pagamento compensado ainda'}.`);
    } catch (error) {
      setEntregaErroFatura(error.message || String(error));
    } finally {
      setAtualizandoEntregaPartida(false);
    }
  };

  // Retira (inativa) CT-es selecionados da fatura, com motivo e justificativa obrigatorios.
  // A linha completa fica guardada em fatura_cte_retiradas (permite restaurar) e a acao vai ao historico.
  const recarregarRetiradas = () => listarRetiradasDaFatura(fatura.id).then(setRetiradas);
  useEffect(() => { recarregarRetiradas(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [fatura.id]);

  const retirarCtesDaFatura = async () => {
    const justificativa = retiradaJustificativa.trim();
    if (justificativa.length < 5) { setRetiradaErro('Informe a justificativa (minimo 5 caracteres).'); return; }
    const usuarioNome = sessao?.nome || sessao?.email || 'Usuario local';
    const alvo = detalhes.filter((item) => selecionados.includes(item.id));
    if (!alvo.length) return;
    setRetiradaSalvando(true);
    setRetiradaErro('');
    try {
      const chavesSaida = new Set(alvo.map((item) => chaveEntregaRegistro(item)));
      const idsSaida = detalhesOriginais.filter((item) => chavesSaida.has(chaveEntregaRegistro(item))).map((item) => item.id);
      const restantes = detalhesOriginais.filter((item) => !chavesSaida.has(chaveEntregaRegistro(item)));
      const restantesUnicos = detalhes.filter((item) => !chavesSaida.has(chaveEntregaRegistro(item)));
      const valorSaida = alvo.reduce((total, item) => total + Number(item.valor_frete || 0), 0);
      // 1) Registro primeiro: se falhar, a fatura nao e alterada.
      await registrarRetiradaCtes({ fatura, itens: alvo, motivo: retiradaMotivo, justificativa, usuarioNome });
      const client = getSupabaseClient();
      for (let i = 0; i < idsSaida.length; i += 100) {
        const { error } = await client.from('fatura_detalhes').delete().in('id', idsSaida.slice(i, i + 100));
        if (error) throw new Error(`Erro ao retirar CT-es da fatura: ${error.message}`);
      }
      const resumo = resumirDetalhesAuditoria(restantesUnicos, toleranciaFatura);
      const valorNovo = Number(Math.max(Number(fatura.valor_fatura || 0) - valorSaida, 0).toFixed(2));
      const faturaNova = {
        ...fatura,
        valor_fatura: valorNovo,
        ctes_totais: resumo.total,
        ctes_vinculados: resumo.total,
        ctes_auditados: resumo.calculados,
        ctes_divergentes: resumo.divergentes,
        ctes_sem_calculo: resumo.semCalculo,
        valor_calculado: Number(resumo.calculoAmd.toFixed(2)),
        diferenca: Number((valorNovo - resumo.calculoAmd).toFixed(2)),
      };
      let next = await atualizarFaturaAuditoria(state, faturaNova, {
        acao: 'CTE_RETIRADO_DA_FATURA',
        status_anterior: fatura.status,
        status_novo: fatura.status,
        descricao: `${alvo.length} CT-e(s) retirado(s) da fatura (${dinheiro(valorSaida)}). Motivo: ${retiradaMotivo}. Justificativa: ${justificativa}. Valor original ${dinheiro(fatura.valor_fatura)}.`,
        metadata: { valor_fatura_original: Number(fatura.valor_fatura || 0), motivo: retiradaMotivo, justificativa, retirados: alvo.map((item) => item.numero_cte || item.chave_cte) },
        usuario_nome: usuarioNome,
        usuario_email: sessao?.email || '',
      });
      next = { ...next, detalhes: { ...next.detalhes, [fatura.id]: restantes } };
      onState(next);
      setSelecionados([]);
      setModalRetirada(false);
      setRetiradaJustificativa('');
      recarregarRetiradas();
    } catch (error) {
      setRetiradaErro(error.message || String(error));
    } finally {
      setRetiradaSalvando(false);
    }
  };

  // Separa a fatura pela entrega: entregues ficam (e geram o DOCCOB EDI); sem entrega saem da
  // fatura, nao geram DOCCOB e passam a "aguardando nova fatura" (fila de espera por CT-e).
  const separarFaturaPorEntrega = async ({ entregues, semEntrega }) => {
    const usuarioNome = sessao?.nome || sessao?.email || 'Usuario local';
    const chavesSaida = new Set(semEntrega.map((item) => chaveEntregaRegistro(item)));
    const idsSaida = detalhesOriginais.filter((item) => chavesSaida.has(chaveEntregaRegistro(item))).map((item) => item.id);
    const restantes = detalhesOriginais.filter((item) => !chavesSaida.has(chaveEntregaRegistro(item)));
    const restantesUnicos = detalhes.filter((item) => !chavesSaida.has(chaveEntregaRegistro(item)));
    const valorSaida = semEntrega.reduce((total, item) => total + Number(item.valor_frete || 0), 0);

    // 1) Registra a espera antes de mexer na fatura: se falhar, nada foi alterado.
    await registrarAguardandoNovaFatura({ fatura, itens: semEntrega, usuarioNome, motivo: `Retirado da fatura ${fatura.numero_fatura} por falta de entrega comprovada.` });
    // 2) Tira os CT-es sem entrega da fatura.
    if (idsSaida.length) {
      const client = getSupabaseClient();
      for (let i = 0; i < idsSaida.length; i += 100) {
        const { error } = await client.from('fatura_detalhes').delete().in('id', idsSaida.slice(i, i + 100));
        if (error) throw new Error(`Erro ao retirar CT-es da fatura: ${error.message}`);
      }
    }
    // 3) Fatura passa a valer so o que ficou; agregados da auditoria recalculados.
    const resumo = resumirDetalhesAuditoria(restantesUnicos, toleranciaFatura);
    const valorNovo = Number(Math.max(Number(fatura.valor_fatura || 0) - valorSaida, 0).toFixed(2));
    const faturaNova = {
      ...fatura,
      valor_fatura: valorNovo,
      ctes_totais: resumo.total,
      ctes_vinculados: resumo.total,
      ctes_auditados: resumo.calculados,
      ctes_divergentes: resumo.divergentes,
      ctes_sem_calculo: resumo.semCalculo,
      valor_calculado: Number(resumo.calculoAmd.toFixed(2)),
      diferenca: Number((valorNovo - resumo.calculoAmd).toFixed(2)),
    };
    let next = await atualizarFaturaAuditoria(state, faturaNova, {
      acao: 'FATURA_SEPARADA_POR_ENTREGA',
      status_anterior: fatura.status,
      status_novo: fatura.status,
      descricao: `Fatura separada por entrega: ${entregues.length} CT-e(s) entregue(s) mantido(s) (${dinheiro(valorNovo)}); ${semEntrega.length} sem entrega retirado(s) (${dinheiro(valorSaida)}) e aguardando nova fatura. Valor original ${dinheiro(fatura.valor_fatura)}.`,
      metadata: { valor_fatura_original: Number(fatura.valor_fatura || 0), retirados: semEntrega.map((item) => item.numero_cte || item.chave_cte) },
      usuario_nome: usuarioNome,
      usuario_email: sessao?.email || '',
    });
    next = { ...next, detalhes: { ...next.detalhes, [fatura.id]: restantes } };
    // 4) DOCCOB (EDI) so dos entregues, ja com a fatura no valor novo.
    const nome = montarNomeDoccob(faturaNova);
    const conteudo = montarArquivoDoccobEdi(faturaNova, restantesUnicos, []);
    baixarArquivo(new Blob([conteudo], { type: 'text/plain;charset=utf-8' }), `${nome}.txt`);
    next = await registrarDoccob(next, {
      fatura_id: fatura.id,
      nome_arquivo: `${nome}.txt`,
      formato: 'EDI',
      cte_ids: restantesUnicos.map((item) => item.id),
      quantidade_ctes: restantesUnicos.length,
      valor_total: restantesUnicos.reduce((total, item) => total + Number(item.valor_frete || 0), 0),
      gerado_por_nome: usuarioNome,
    });
    onState(next);
    setSelecionados([]);
    return `✓ Fatura separada: ${restantesUnicos.length} entregue(s) mantido(s) com DOCCOB gerado; ${semEntrega.length} CT-e(s) sem entrega aguardando nova fatura.`;
  };

  const aplicarFiltrosCtes = (lista) => lista.filter((item) => {
    const base = referenciaCtes.get(normalizarChaveCte(item.chave_cte))
      || referenciaCtes.get(normalizarChaveCte(item.numero_cte));
    if (filtroCanalCte !== 'todos' && (item.canal || base?.canal || '') !== filtroCanalCte) return false;
    if (filtroStatusCte !== 'todos' && statusFiltroCte(item, base) !== filtroStatusCte) return false;
    if (filtroPartidaCte !== 'todos' && partidasCtes) {
      const sit = partidasCtes.get(item.id)?.situacao;
      if (filtroPartidaCte === 'com' ? sit !== 'COM_PARTIDA' : (sit === 'COM_PARTIDA' || sit === 'NFSE')) return false;
    }
    if (filtroEntregaCte !== 'todos') {
      const st = entregaCtes?.get(chaveEntregaRegistro(item))?.status;
      if (filtroEntregaCte === 'entregue' ? st !== STATUS_ENTREGA.ENTREGUE : (!st || st === STATUS_ENTREGA.ENTREGUE)) return false;
    }
    if (buscaCtes.trim()) {
      const termo = buscaCtes.trim().toLowerCase();
      const alvo = [item.numero_cte, item.chave_cte, base?.cidade_origem, base?.cidade_destino, base?.uf_origem, base?.uf_destino]
        .map((v) => String(v || '').toLowerCase()).join(' ');
      if (!alvo.includes(termo)) return false;
    }
    return true;
  });

  const tabelaCtes = (listaOriginal) => {
    const lista = aplicarFiltrosCtes(listaOriginal);
    return (
    <div className="sim-analise-tabela-wrap">
      {detalhes.length > 0 && (
        <p className="compact">
          Mostrando {lista.length} de {listaOriginal.length} CT-e(s){listaOriginal.length !== detalhes.length ? '' : ` da fatura`}. {ctesNaBase} ja cruzaram com a base auditada
          {ctesNaBase < detalhes.length ? '; os demais continuam listados para auditoria.' : '.'}
        </p>
      )}
      {fatura.status === 'AGUARDANDO_APROVACAO_GESTAO' && (
        <div className="hint-box compact" style={{ marginBottom: 10, borderColor: '#fcd34d', background: '#fffbeb', color: '#92400e' }}>
          <strong>⏳ Enviada para liberacao — aguardando aprovacao da gestao.</strong>
          <div style={{ fontSize: 12, marginTop: 4 }}>
            Cobranca a maior pendente: <strong>{dinheiro(fatura.desconto_pendente_valor || fatura.diferenca || 0)}</strong>
            {fatura.observacao_aprovacao ? ` · Resposta enviada: ${fatura.observacao_aprovacao}` : ''}
          </div>
        </div>
      )}
      {detalhes.length > 0 && (() => {
        if (entregaErroFatura) return <div className="hint-box compact" style={{ marginBottom: 10 }}>Não foi possível consultar a entrega no tracking: {entregaErroFatura}</div>;
        if (!entregaCtes) return <div className="hint-box compact" style={{ marginBottom: 10 }}>Consultando entregas no tracking...</div>;
        const pend = detalhes.filter((item) => entregaCtes.get(chaveEntregaRegistro(item))?.status !== STATUS_ENTREGA.ENTREGUE);
        const liberada = pend.length === 0;
        return (
          <div className="hint-box compact" style={{ marginBottom: 10, borderColor: liberada ? '#86efac' : '#fca5a5', background: liberada ? '#f0fdf4' : '#fef2f2', color: liberada ? '#166534' : '#991b1b' }}>
            <strong>{liberada ? '✓ Pagamento liberado: todos os CT-es entregues.' : `🚫 Pagamento bloqueado: ${pend.length} de ${detalhes.length} CT-e(s) sem entrega comprovada.`}</strong>
            {!liberada && <div style={{ fontSize: 12, marginTop: 4 }}>Verificar: {pend.slice(0, 20).map((item) => item.numero_cte || item.chave_cte).join(', ')}{pend.length > 20 ? ` +${pend.length - 20}` : ''}</div>}
          </div>
        );
      })()}
      <RespostasDivergenciaFatura
        faturaId={fatura.id}
        usuarioNome={sessao?.nome || sessao?.email || ''}
        aoMudarConfirmacao={(novoStatus) => novoStatus && onState({ ...state, faturas: state.faturas.map((item) => (item.id === fatura.id ? { ...item, confirmacao_transportador_status: novoStatus } : item)) })}
      />
      <RespostasEntregaFatura
        faturaId={fatura.id}
        usuarioNome={sessao?.nome || sessao?.email || ''}
        aoValidar={() => {
          setEntregaCtes(null);
          buscarStatusEntregaCtes(detalhes.map((item) => {
            const base = referenciaCtes.get(normalizarChaveCte(item.chave_cte)) || referenciaCtes.get(normalizarChaveCte(item.numero_cte));
            return { ...item, chave_nfe: item.chave_nfe || base?.chave_nfe };
          })).then(setEntregaCtes).catch((error) => setEntregaErroFatura(error.message || String(error)));
        }}
      />
      <RespostasCteSemNfFatura faturaId={fatura.id} usuarioNome={sessao?.nome || sessao?.email || 'Auditor'} />
      {retiradas.length > 0 && (
        <div className="hint-box compact" style={{ marginBottom: 10 }}>
          <strong>CT-es retirados desta fatura ({retiradas.length})</strong>
          {retiradas.map((r) => (
            <div key={r.id} style={{ fontSize: 12, marginTop: 4 }}>
              CT-e {r.numero_cte || r.chave} · {dinheiro(r.valor_cte)} · {r.motivo} — {r.justificativa} ({r.retirado_por || '-'}, {r.retirado_em ? new Date(r.retirado_em).toLocaleString('pt-BR') : '-'})
            </div>
          ))}
        </div>
      )}
      <BaixaEntregaFatura
        fatura={fatura}
        detalhes={detalhes}
        entregaCtes={entregaCtes}
        sessao={sessao}
        ehEntregue={(item) => entregaCtes?.get(chaveEntregaRegistro(item))?.status === STATUS_ENTREGA.ENTREGUE}
        aoSeparar={separarFaturaPorEntrega}
      />
      <div className="form-grid three" style={{ marginBottom: 10 }}>
        <label className="field">Entrega
          <select value={filtroEntregaCte} onChange={(e) => setFiltroEntregaCte(e.target.value)}>
            <option value="todos">Todos</option>
            <option value="entregue">Entregues</option>
            <option value="nao_entregue">Não entregues / sem tracking</option>
          </select>
        </label>
        <label className="field">Partida SAP
          <select value={filtroPartidaCte} onChange={(e) => setFiltroPartidaCte(e.target.value)}>
            <option value="todos">Todos</option>
            <option value="com">Com partida</option>
            <option value="sem">Sem partida</option>
          </select>
        </label>
        <label className="field">Buscar (CT-e, chave, cidade, UF)
          <input value={buscaCtes} onChange={(e) => setBuscaCtes(e.target.value)} placeholder="Digite para filtrar..." />
        </label>
        <label className="field">Status
          <select value={filtroStatusCte} onChange={(e) => setFiltroStatusCte(e.target.value)}>
            <option value="todos">Todos</option>
            <option value="ok">Dentro da tolerancia</option>
            <option value="acima">Cobrado acima</option>
            <option value="abaixo">Cobrado abaixo</option>
            <option value="sem_calculo">Sem calculo</option>
            <option value="sem_nf">Sem valor NF</option>
          </select>
        </label>
        <label className="field">Canal
          <select value={filtroCanalCte} onChange={(e) => setFiltroCanalCte(e.target.value)}>
            <option value="todos">Todos</option>
            {canaisDisponiveisCtes.map((canal) => <option key={canal} value={canal}>{canal}</option>)}
          </select>
        </label>
      </div>
      <ReformaAuditoriaPainel registros={lista.map((item) => {
        const base = referenciaCtes.get(normalizarChaveCte(item.chave_cte)) || {};
        return {
          ...base,
          chave_cte: item.chave_cte || base.chave_cte,
          numero_cte: item.numero_cte || base.numero_cte,
          valor_cte: base.valor_cte ?? item.valor_cte ?? item.valor_frete,
          detalhes_calculo: base.detalhes_calculo || item.detalhes_calculo,
        };
      })} />
      <table className="sim-analise-tabela">
        <thead><tr>
          <th>
            <input
              type="checkbox"
              title="Selecionar todos os CT-es desta lista"
              checked={lista.length > 0 && lista.every((item) => selecionados.includes(item.id))}
              onChange={(e) => {
                const idsLista = lista.map((item) => item.id);
                setSelecionados((prev) => (e.target.checked
                  ? [...new Set([...prev, ...idsLista])]
                  : prev.filter((id) => !idsLista.includes(id))));
              }}
            />
          </th>
          <th>CT-e</th><th>Chave</th><th>Rota (base)</th><th>Canal</th><th title="Peso do CT-e (base). Fundo verde = peso usado no calculo.">Peso CT-e</th><th title="Peso calculado pelo Tracking: maior entre peso fisico e cubagem x 300. Vermelho = diverge do peso usado no calculo.">Peso Tracking</th><th>Valor NF</th><th>Valor</th><th>Verum</th><th>Dif. Verum</th><th>AMD</th><th>Dif. AMD</th><th title="De onde veio o valor do AMD: DIST (TransGP / fluxo / Operação) ou tabela">Origem do valor</th><th>Saldo autorizado</th><th>Motivo</th><th>Status</th><th>Entrega</th><th title="Partida do CT-e no relatorio SAP importado">Partida SAP</th>
        </tr></thead>
        <tbody>
          {lista.map((item) => {
            const base = referenciaCtes.get(normalizarChaveCte(item.chave_cte))
              || referenciaCtes.get(normalizarChaveCte(item.numero_cte));
            const expandido = cteExpandido === item.id;
            const semValorNf = detalheSemValorNf(item, base);
            const corStatus = semValorNf ? null : corStatusLinhaAuditoria(item, toleranciaFatura);
            const estiloLinha = semValorNf
              ? { background: '#fff7ed', boxShadow: 'inset 4px 0 #f97316' }
              : corStatus
                ? { background: corStatus.bg, boxShadow: `inset 4px 0 ${corStatus.borda}`, outline: expandido ? '2px solid #3b82f6' : undefined, outlineOffset: expandido ? '-2px' : undefined }
                : expandido ? { background: '#eff6ff' } : undefined;
            return (
              <Fragment key={item.id}>
                <tr style={estiloLinha}>
                  <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={selecionados.includes(item.id)} onChange={() => selecionar(item.id)} /></td>
                  <td style={{ cursor: 'pointer' }} onClick={() => alternarDetalheCte(item)}>{item.numero_cte || '-'}{item.serie_cte ? <small style={{ color: '#64748b', marginLeft: 3 }}>/{item.serie_cte}</small> : null}</td>
                  <td style={{ cursor: 'pointer' }} onClick={() => alternarDetalheCte(item)}><small>{item.chave_cte || '-'}</small></td>
                  <td style={{ cursor: 'pointer' }} onClick={() => alternarDetalheCte(item)}>{base ? <small>{base.cidade_origem || '?'}/{base.uf_origem || '?'} → {base.cidade_destino || '?'}/{base.uf_destino || '?'}</small> : (
                    <>
                      <small className="error-text">Fora da base</small>
                      <label className="btn-secondary" style={{ display: 'inline-block', marginLeft: 6, padding: '1px 8px', fontSize: 11, cursor: 'pointer' }} onClick={(e) => e.stopPropagation()} title="Importar o XML deste CT-e e gravar na base">
                        {importandoXmlId === item.id ? 'Importando...' : 'Importar XML'}
                        <input type="file" accept=".xml,text/xml,application/xml" style={{ display: 'none' }} disabled={importandoXmlId === item.id}
                          onChange={(e) => { const arq = e.target.files?.[0]; e.target.value = ''; importarXmlDoCte(item, arq); }} />
                      </label>
                    </>
                  )}</td>
                  <td style={{ cursor: 'pointer' }} onClick={() => alternarDetalheCte(item)}>{base?.canal || '-'}</td>
                  {(() => {
                    const pt = pesoTrackingComFatorTabela(pesosTracking.get(normalizarChaveCte(item.chave_cte)), base?.detalhes_calculo, item.detalhes_calculo, { fatorCubagem: base?.fator_cubagem });
                    const pesoUsado = Number(base?.peso || item.peso || 0);
                    const pesoCte = pesosCteBase.get(normalizarChaveCte(item.chave_cte)) || pesoUsado;
                    const diverge = Boolean(pt) && Math.abs(pt.pesoCalculado - pesoCte) > 0.5;
                    const usaTracking = Boolean(pt) && diverge && Math.abs(pesoUsado - pt.pesoCalculado) <= 0.5;
                    const fmt = (v) => Number(v).toLocaleString('pt-BR');
                    const pilula = (cores) => ({ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 9px', borderRadius: 999, border: `1px solid ${cores.borda}`, background: cores.fundo, color: cores.texto, fontWeight: 600, whiteSpace: 'nowrap' });
                    const corEmUso = { fundo: '#ecfdf5', borda: '#86efac', texto: '#166534' };
                    const corAlerta = { fundo: '#fef2f2', borda: '#fca5a5', texto: '#b91c1c' };
                    const ponto = (cor) => <span style={{ width: 7, height: 7, borderRadius: '50%', background: cor, display: 'inline-block' }} />;
                    return (
                      <>
                        <td style={{ cursor: 'pointer' }} onClick={() => alternarDetalheCte(item)} title={usaTracking ? 'Peso do CT-e (nao esta sendo usado no calculo)' : 'Peso do CT-e: EM USO no calculo'}>
                          {pesoCte > 0 ? (
                            <span style={!usaTracking ? pilula(corEmUso) : undefined}>
                              {!usaTracking && ponto('#16a34a')}{fmt(pesoCte)}
                            </span>
                          ) : '-'}
                        </td>
                        {pt ? (
                          <td
                            style={{ cursor: 'pointer' }}
                            onClick={() => alternarDetalheCte(item)}
                            title={`Fisico no Tracking: ${fmt(pt.pesoFisico)} kg | Cubado: ${fmt(pt.pesoCubado)} kg${usaTracking ? ' | EM USO no calculo' : diverge ? ' | DIVERGE do peso do CT-e. Abra o CT-e para trocar a forma de calculo.' : ''}`}
                          >
                            <span style={usaTracking ? pilula(corEmUso) : diverge ? pilula(corAlerta) : undefined}>
                              {usaTracking && ponto('#16a34a')}{diverge && !usaTracking && ponto('#dc2626')}{fmt(pt.pesoCalculado)}
                            </span>
                          </td>
                        ) : <td style={{ color: '#94a3b8' }}>—</td>}
                      </>
                    );
                  })()}
                  <td style={{ cursor: 'pointer' }} onClick={() => alternarDetalheCte(item)}>{numeroValorNfAuditoria(item, base) > 0 ? dinheiro(numeroValorNfAuditoria(item, base)) : '-'}</td>
                  <td style={{ cursor: 'pointer' }} onClick={() => alternarDetalheCte(item)}>{dinheiro(item.valor_frete)}</td>
                  <td style={{ cursor: 'pointer' }} onClick={() => alternarDetalheCte(item)}>{Number(item.calculado_frete_verum || 0) ? dinheiro(item.calculado_frete_verum) : 'Sem calculo'}</td>
                  <td style={{ cursor: 'pointer' }} className={Number(item.diferenca_verum || 0) ? 'negativo' : ''} onClick={() => alternarDetalheCte(item)}>{Number(item.calculado_frete_verum || 0) ? dinheiro(item.diferenca_verum) : '-'}</td>
                  <td style={{ cursor: 'pointer' }} onClick={() => alternarDetalheCte(item)}>{Number(item.calculado_frete || 0) ? dinheiro(item.calculado_frete) : 'Sem calculo'}</td>
                  <td style={{ cursor: 'pointer' }} className={Number(item.diferenca || 0) ? 'negativo' : ''} onClick={() => alternarDetalheCte(item)}>{dinheiro(item.diferenca)}</td>
                  {(() => {
                    const o = origemValorAuditoria(item);
                    return (
                      <td style={{ cursor: 'pointer', fontSize: 12, maxWidth: 220 }} onClick={() => alternarDetalheCte(item)} title={o.title}>
                        <strong>{o.txt}</strong>{o.sub && <div style={{ color: '#64748b', fontSize: 11 }}>{o.sub}</div>}
                      </td>
                    );
                  })()}
                  <td style={{ cursor: 'pointer' }} onClick={() => alternarDetalheCte(item)} title="Passe o mouse no valor pra ver quem decidiu e a justificativa">
                    <CelulaSaldoTransporte saldo={saldoTransporteDoCte(item)} decisoes={decisoesTransporteDoItem(decisoesTransporte, [item.chave_cte, item.chave_nfe, referenciaCtes.get(normalizarChaveCte(item.chave_cte))?.chave_nfe])} />
                  </td>
                  <td style={{ cursor: 'pointer' }} onClick={() => alternarDetalheCte(item)}>{motivoAuditoriaLinha(item, semValorNf)}</td>
                  <td style={{ cursor: 'pointer' }} onClick={() => alternarDetalheCte(item)}>
                    <Status value={item.status} />
                    {(() => {
                      const divergenteCte = Number(item.calculado_frete || 0) > 0 && Number(item.diferenca || 0) > 0.01;
                      const naFila = decisoesTransporteDoItem(decisoesTransporte, [item.chave_cte, item.chave_nfe, referenciaCtes.get(normalizarChaveCte(item.chave_cte))?.chave_nfe]).filter((d) => d.status === 'PENDENTE');
                      const badge = { display: 'inline-block', marginTop: 3, padding: '1px 6px', borderRadius: 6, fontSize: 11, fontWeight: 700, background: '#fef3c7', color: '#92400e', whiteSpace: 'nowrap' };
                      return (
                        <>
                          {ehLinhaNfse(item) && <div><span style={{ ...badge, background: '#ccfbf1', color: '#115e59' }} title="Nota fiscal de servico: nao e CT-e, nao entra na base nem no calculo do robo">NFS-e</span></div>}
                          {fatura.status === 'AGUARDANDO_APROVACAO_GESTAO' && divergenteCte && <div><span style={badge} title="A fatura foi enviada para liberacao e aguarda a decisao da gestao">⏳ Aguardando gestao</span></div>}
                          {naFila.length > 0 && <div><span style={badge} title="CT-e na fila de autorizacao, aguardando decisao">⏳ Na fila: {naFila[0].canal === 'SUPRIMENTOS' ? 'Suprimentos' : naFila[0].canal}</span></div>}
                        </>
                      );
                    })()}
                  </td>
                  <td style={{ whiteSpace: 'nowrap', fontSize: 11 }}>
                    {(() => {
                      const ent = entregaCtes?.get(chaveEntregaRegistro(item));
                      if (!ent) return <span style={{ color: '#94a3b8' }}>{entregaCtes ? '—' : '...'}</span>;
                      const [bg, fg] = { ENTREGUE: ['#dcfce7', '#166534'], NAO_ENTREGUE: ['#fee2e2', '#991b1b'], SEM_TRACKING: ['#fef3c7', '#92400e'] }[ent.status];
                      return <span title={ent.dataEntrega ? `Entregue em ${new Date(ent.dataEntrega).toLocaleDateString('pt-BR')}` : ''} style={{ padding: '2px 6px', borderRadius: 6, fontWeight: 700, background: bg, color: fg }}>{ROTULO_ENTREGA[ent.status]}</span>;
                    })()}
                  </td>
                  <td style={{ whiteSpace: 'nowrap', fontSize: 11 }}>
                    {(() => {
                      if (!partidasCtes) return <span style={{ color: '#94a3b8' }}>{erroPartidasCtes ? '—' : '...'}</span>;
                      const p = partidasCtes.get(item.id);
                      if (p?.situacao === 'COM_PARTIDA') return <span title={p.data_lancamento ? `Lançado em ${dataBr(p.data_lancamento)}` : ''} style={{ padding: '2px 6px', borderRadius: 6, fontWeight: 700, background: '#dcfce7', color: '#166534' }}>{p.lancamento_contabil || 'Lançado'}</span>;
                      if (p?.situacao === 'NFSE') return <span style={{ color: '#94a3b8' }} title="NFS-e não entra no relatório SAP de CT-e">NFS-e</span>;
                      return <span style={{ padding: '2px 6px', borderRadius: 6, fontWeight: 700, background: '#fee2e2', color: '#991b1b' }}>{p?.situacao === 'ESTORNADO' ? 'Estornado' : 'Sem partida'}</span>;
                    })()}
                  </td>
                </tr>
                {expandido && (
                  <tr>
                    <td colSpan="18" style={{ background: '#f8fafc', fontSize: 12, color: '#475569' }}>
                      <div className="hint-box compact" style={{ marginBottom: 10, borderColor: semValorNf ? '#fdba74' : '#dbe3ef', background: semValorNf ? '#fff7ed' : '#f8fafc' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                          <strong>{semValorNf ? 'CT-e sem valor NF identificado.' : 'Ajustes manuais do CT-e'}</strong>
                          <button
                            className="btn-secondary audit-small-button"
                            type="button"
                            onClick={() => setChaveNfVisivel((atual) => ({ ...atual, [item.id]: !atual[item.id] }))}
                          >
                            {chaveNfVisivel[item.id] ? 'Ocultar chave da NF' : 'Exibir chave da NF'}
                          </button>
                        </div>
                        {chaveNfVisivel[item.id] ? (
                          <p className="compact">
                            Chave da NF: <strong>{chaveNfAuditoria(item, base) || 'Nao identificada para este CT-e.'}</strong>
                          </p>
                        ) : null}
                        {(() => {
                          const pt = pesoTrackingComFatorTabela(pesosTracking.get(normalizarChaveCte(item.chave_cte)), base?.detalhes_calculo, item.detalhes_calculo, { fatorCubagem: base?.fator_cubagem });
                          if (!pt) return null;
                          const modoGravado = parseDetalhesCalculoAuditoria(item.detalhes_calculo).modo_peso_fatura;
                          const modoAtual = modoPesoCte[item.id] ?? (['tracking', 'tracking_original'].includes(modoGravado) ? modoGravado : 'cte');
                          const diverge = Math.abs(pt.pesoCalculado - (pesosCteBase.get(normalizarChaveCte(item.chave_cte)) || Number(base?.peso || item.peso || 0))) > 0.5;
                          return (
                            <div className="hint-box compact" style={{ marginTop: 8, borderColor: diverge ? '#fca5a5' : '#dbe3ef', background: diverge ? '#fef2f2' : '#f8fafc' }}>
                              <strong style={{ color: diverge ? '#b91c1c' : undefined }}>
                                Peso: CT-e {Number(pesosCteBase.get(normalizarChaveCte(item.chave_cte)) || base?.peso || item.peso || 0).toLocaleString('pt-BR')} kg | usado no calculo {Number(base?.peso || item.peso || 0).toLocaleString('pt-BR')} kg | Tracking {pt.pesoCalculado.toLocaleString('pt-BR')} kg (fisico {pt.pesoFisico.toLocaleString('pt-BR')}, cubado {pt.pesoCubado.toLocaleString('pt-BR')}{pt.fatorCubagem ? ` com fator ${pt.fatorCubagem} da tabela` : ' (fator da tabela nao encontrado - recalcule o CT-e; valor referencia x300 do Tracking)'})
                              </strong>
                              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 6 }}>
                                <label className="compact">Forma de calculo deste CT-e:
                                  <select style={{ marginLeft: 6 }} value={modoAtual} disabled={recalculando} onChange={(e) => setModoPesoCte((atual) => ({ ...atual, [item.id]: e.target.value }))}>
                                    <option value="cte">Peso do CT-e (padrao)</option>
                                    <option value="tracking">Tracking com cubagem (maior vale)</option>
                                    <option value="tracking_original">Tracking, peso original (sem cubagem)</option>
                                  </select>
                                </label>
                                <button className="btn-primary audit-small-button" type="button" disabled={recalculando} onClick={() => recalcular([item.id], { [item.id]: modoAtual })}>
                                  Aplicar e recalcular
                                </button>
                              </div>
                            </div>
                          );
                        })()}
                        <div className="form-grid three" style={{ marginTop: 8 }}>
                          {semValorNf ? (
                            <label className="field">Chave NF para buscar no Tracking
                              <input
                                defaultValue={item.chave_nf_manual || item.chave_nfe_manual || ''}
                                placeholder="Cole a chave NF ou numero da nota"
                                onBlur={(event) => atualizarDetalheManual(item, {
                                  chave_nf_manual: event.target.value.replace(/\D/g, ''),
                                  chave_nfe_manual: event.target.value.replace(/\D/g, ''),
                                })}
                              />
                            </label>
                          ) : null}
                          <label className="field">Reentrega
                            <span style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 36 }}>
                              <input
                                type="checkbox"
                                checked={Boolean(item.reentrega_manual)}
                                onChange={(event) => atualizarDetalheManual(item, {
                                  reentrega_manual: event.target.checked,
                                  motivo_divergencia: event.target.checked ? 'CT-e marcado manualmente como reentrega: calcular 50% da ida.' : item.motivo_divergencia,
                                }, event.target.checked ? 'Reentrega marcada. Recalcule para aplicar 50% do valor da ida.' : 'Reentrega desmarcada.')}
                              />
                              <span>Aplicar 50% do calculo da ida</span>
                            </span>
                          </label>
                          {semValorNf ? (
                            <div className="audit-form-actions">
                              <button className="btn-secondary audit-small-button" type="button" onClick={() => buscarNfManualTracking(item)}>
                                Buscar NF no Tracking
                              </button>
                            </div>
                          ) : null}
                        </div>
                        {item.tracking_manual_nf ? (
                          <p className="compact">NF vinculada manualmente pelo Tracking. Valor NF: <strong>{dinheiro(item.valor_nf)}</strong>; peso: <strong>{numeroFmt(item.peso, 3)} kg</strong>.</p>
                        ) : null}
                      </div>
                      <div className="hint-box compact" style={{ marginBottom: 10, borderColor: '#93c5fd', background: '#eff6ff' }}>
                        <strong>Corrigir endereco pelo rodape do CT-e</strong>
                        <p className="compact">Se o endereco correto (CEP/IBGE) estiver no rodape do CT-e e divergir da base, informe aqui. Ao salvar e recalcular, o calculo AMD passa a usar esse endereco.</p>
                        <div className="form-grid three" style={{ marginTop: 8 }}>
                          <label className="field">Endereco a corrigir
                            <select
                              value={correcaoEndereco[item.id]?.tipo || 'destino'}
                              onChange={(event) => atualizarRascunhoCorrecaoEndereco(item.id, { tipo: event.target.value })}
                            >
                              <option value="destino">Destino</option>
                              <option value="origem">Origem</option>
                            </select>
                          </label>
                          <label className="field">Cidade, CEP ou IBGE correto (rodape)
                            <CampoCidadeIbge
                              value={correcaoEndereco[item.id]?.valor || ''}
                              placeholder="Digite a cidade (ex: Recife), o CEP ou o IBGE"
                              onChange={(valor) => atualizarRascunhoCorrecaoEndereco(item.id, { valor })}
                            />
                          </label>
                          <label className="field">Justificativa (obrigatoria)
                            <input
                              value={correcaoEndereco[item.id]?.justificativa || ''}
                              placeholder="Ex: rodape do CT-e informa CEP divergente da NF"
                              onChange={(event) => atualizarRascunhoCorrecaoEndereco(item.id, { justificativa: event.target.value })}
                            />
                          </label>
                        </div>
                        <div className="audit-form-actions" style={{ marginTop: 8 }}>
                          <button
                            className="btn-secondary audit-small-button"
                            type="button"
                            disabled={salvandoCorrecaoEndereco === item.id}
                            onClick={() => salvarCorrecaoEndereco(item)}
                          >
                            {salvandoCorrecaoEndereco === item.id ? 'Salvando...' : 'Salvar correcao de endereco'}
                          </button>
                        </div>
                        {item.endereco_corrigido_manual ? (
                          <p className="compact">Endereco corrigido manualmente. Origem: <strong>{item.cidade_origem || '-'}/{item.uf_origem || '-'}</strong>; destino: <strong>{item.cidade_destino || '-'}/{item.uf_destino || '-'}</strong>. Justificativa: {item.justificativa_correcao_endereco || '-'}</p>
                        ) : null}
                      </div>
                      <div className="hint-box compact" style={{ marginBottom: 10, borderColor: '#c4b5fd', background: '#f5f3ff' }}>
                        <strong>Corrigir canal do CT-e</strong>
                        <p className="compact">Canal atual: <strong>{item.canal || base?.canal || '-'}</strong>. Se o canal cadastrado estiver errado (ex: saiu como B2C mas era Atacado), informe o correto abaixo. Ao salvar e recalcular, o AMD passa a usar esse canal. LOTAÇÃO: calcula só pela DIST do fluxo de lotação (ex: intercompany); sem DIST, vai para a Operação informar a viagem.</p>
                        <div className="form-grid three" style={{ marginTop: 8 }}>
                          <label className="field">Canal correto
                            <select
                              value={correcaoCanal[item.id]?.canal || ''}
                              onChange={(event) => atualizarRascunhoCorrecaoCanal(item.id, { canal: event.target.value })}
                            >
                              <option value="">Selecione...</option>
                              {[...new Set([...canaisDisponiveisCtes, 'ATACADO', 'B2C', 'AMBOS', 'LOTACAO'])].map((canal) => (
                                <option key={canal} value={canal}>{canal === 'LOTACAO' ? 'LOTAÇÃO (só DIST, não busca fracionado)' : canal}</option>
                              ))}
                            </select>
                          </label>
                          <label className="field">Justificativa (obrigatoria)
                            <input
                              value={correcaoCanal[item.id]?.justificativa || ''}
                              placeholder="Ex: NF confirma pedido Atacado, tabela estava marcada B2C"
                              onChange={(event) => atualizarRascunhoCorrecaoCanal(item.id, { justificativa: event.target.value })}
                            />
                          </label>
                          <div className="audit-form-actions">
                            <button
                              className="btn-secondary audit-small-button"
                              type="button"
                              disabled={salvandoCorrecaoCanal === item.id}
                              onClick={() => salvarCorrecaoCanal(item)}
                            >
                              {salvandoCorrecaoCanal === item.id ? 'Salvando...' : 'Salvar correcao de canal'}
                            </button>
                          </div>
                        </div>
                        {item.canal_corrigido_manual ? (
                          <p className="compact">Canal corrigido manualmente para <strong>{item.canal}</strong> por <strong>{item.canal_corrigido_por || '-'}</strong>{item.canal_corrigido_em ? ` em ${dataBr(item.canal_corrigido_em)}` : ''}. Justificativa: {item.justificativa_correcao_canal || '-'}</p>
                        ) : null}
                      </div>
                      {carregandoDetalheCte === (item.chave_cte || item.id)
                        ? <span>Carregando detalhe do calculo...</span>
                        : <PainelDetalheCalculo
                            resultado={resultadosDetalhe.get(item.chave_cte)}
                            onSelecionarTabela={(alternativa) => selecionarTabelaCteFatura(item, alternativa)}
                            selecionandoTabela={selecionandoTabelaCte === item.chave_cte}
                          />}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
          {!lista.length && <tr><td colSpan="16">Nenhum CT-e nesta visao.</td></tr>}
        </tbody>
      </table>
    </div>
    );
  };

  return (
    <div className="panel-card audit-detail" ref={detalheRef}>
      <div className="section-row compact-top">
        <div>
          <div className="panel-title">Fatura {fatura.numero_fatura} - {fatura.transportadora}</div>
          <p>{dataBr(fatura.data_vencimento)} | {dinheiro(fatura.valor_fatura)} | Auditor: {fatura.auditor_nome || 'SEM AUDITOR DEFINIDO'}</p>
        </div>
        <button className="btn-secondary" onClick={onClose}>Fechar</button>
      </div>

      <div className="audit-flow">
        {['Recebimento', 'Reauditoria', 'Tratativas', 'DOCCOB', 'Nova fatura', 'Liberacao', 'Financeiro', 'Pagamento'].map((item) => <span key={item}>{item}</span>)}
      </div>

      <div className="tabs-row">
        {[
          ['resumo', 'Resumo'], ['ctes', `CT-es (${detalhes.length})`], ['divergencias', `Divergencias (${divergencias.length})`],
          ['sem-calculo', `Sem calculo (${semCalculo.length})`], ['tratativas', `Tratativas (${tratativas.length})`], ['historico', 'Historico'],
        ].map(([id, label]) => <button key={id} className={`toggle-btn ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>{label}</button>)}
      </div>

      <div className="summary-strip auditoria-avulsa-summary">
        <Card label="CT-es" value={resumoAuditoriaFatura.total} onClick={() => { setTab('ctes'); setFiltroStatusCte('todos'); }} ativo={tab === 'ctes' && filtroStatusCte === 'todos'} titulo="Todos os CT-es (limpa o filtro)" />
        <Card label="Calculados AMD" value={resumoAuditoriaFatura.calculados} />
        <Card label="Divergentes" value={resumoAuditoriaFatura.divergentes} color={resumoAuditoriaFatura.divergentes ? '#dc2626' : '#047857'} onClick={() => { setTab('divergencias'); setFiltroStatusCte('todos'); }} ativo={tab === 'divergencias'} titulo="Ver so os CT-es divergentes" />
        <Card label="Sem calculo" value={resumoAuditoriaFatura.semCalculo} color={resumoAuditoriaFatura.semCalculo ? '#d97706' : '#047857'} onClick={() => cliqueCard('sem_calculo')} ativo={cardAtivo('sem_calculo')} />
        <Card label="Frete pago" value={dinheiro(resumoAuditoriaFatura.fretePago)} />
        <Card label="Calculo AMD" value={dinheiro(resumoAuditoriaFatura.calculoAmd)} />
        <Card label="Cobranca acima" value={dinheiro(resumoAuditoriaFatura.cobrancaAcima)} color="#dc2626" onClick={() => cliqueCard('acima')} ativo={cardAtivo('acima')} />
        <Card label="Cobranca abaixo" value={dinheiro(resumoAuditoriaFatura.cobrancaAbaixo)} color="#d97706" onClick={() => cliqueCard('abaixo')} ativo={cardAtivo('abaixo')} />
        <Card label="Total a descontar" value={dinheiro(totalDescontarFatura)} color={totalDescontarFatura ? '#d97706' : '#047857'} detail={liberadaAuditoriaFutura ? 'Auditoria futura: valor cheio, sem desconto' : decisaoGestaoDesconto ? 'Confirmado pela gestao' : faturaConsideraMenor(fatura) ? 'Considerando cobranca a menor' : 'So cobranca a maior'} />
        <Card
          label="CT-es com partida"
          value={resumoPartidasCtes ? resumoPartidasCtes.com : (erroPartidasCtes ? '—' : '...')}
          color="#047857"
          detail={erroPartidasCtes ? `Erro ao consultar SAP: ${erroPartidasCtes}` : 'Relatório SAP importado'}
          onClick={() => { setTab('ctes'); setFiltroPartidaCte(filtroPartidaCte === 'com' ? 'todos' : 'com'); }}
          ativo={tab === 'ctes' && filtroPartidaCte === 'com'}
          titulo="Ver só os CT-es com partida no SAP"
        />
        <Card
          label="CT-es sem partida"
          value={resumoPartidasCtes ? resumoPartidasCtes.sem : (erroPartidasCtes ? '—' : '...')}
          color={resumoPartidasCtes?.sem ? '#dc2626' : '#047857'}
          detail={resumoPartidasCtes ? `${dinheiro(resumoPartidasCtes.valorSem)}${resumoPartidasCtes.estornados ? ` · ${resumoPartidasCtes.estornados} estornado(s)` : ''}${resumoPartidasCtes.nfse ? ` · ${resumoPartidasCtes.nfse} NFS-e fora da conta` : ''}` : ''}
          onClick={() => { setTab('ctes'); setFiltroPartidaCte(filtroPartidaCte === 'sem' ? 'todos' : 'sem'); }}
          ativo={tab === 'ctes' && filtroPartidaCte === 'sem'}
          titulo="Ver só os CT-es sem partida no SAP"
        />
      </div>
      <LancamentosRoboFatura fatura={fatura} />
      {linhasNfse.length > 0 && (
        <div className="hint-box compact" style={{ borderColor: '#5eead4', background: '#f0fdfa', color: '#115e59' }}>
          <strong>Nota fiscal de servico (NFS-e):</strong> {linhasNfse.length === detalhes.length ? 'todos os' : `${linhasNfse.length} de ${detalhes.length}`} documento(s) desta fatura sao NFS-e, nao CT-e
          {' '}(serie {[...new Set(linhasNfse.map((i) => String(i.serie_cte || '').trim().toUpperCase()))].join(', ')}).
          {soNfse
            ? (
              <div style={{ marginTop: 6 }}>
                <strong>Conferencia pelo lancamento:</strong> {confNfse ? confNfse.texto : 'carregando o que foi lancado...'}
                {confNfse?.fechou && !STATUS_ROBO_AUDITA.includes(fatura.status) && <span> Fatura ja saiu da auditoria.</span>}
                {podeLiberarNfse && (
                  <button type="button" className="btn-primary audit-small-button" style={{ marginLeft: 10 }} disabled={liberandoNfse} onClick={liberarNfse}>
                    {liberandoNfse ? 'Liberando...' : 'Liberar: lancado confere com a fatura'}
                  </button>
                )}
                {avisoNfse && <div style={{ marginTop: 4, fontWeight: 600 }}>{avisoNfse}</div>}
              </div>
            )
            : <>{' '}NFS-e nao entra na base de CT-e e o robo nao audita: conferir manualmente.</>}
        </div>
      )}
      {duplicadosRemovidos > 0 && (
        <div className="hint-box compact">
          {duplicadosRemovidos} linha(s) repetida(s) do bloco foram ocultadas. A fatura esta sendo analisada com um registro por CT-e.
        </div>
      )}

      {carregandoDetalhes && <div className="hint-box compact">Carregando CT-es da fatura...</div>}
      {erroDetalhes && <div className="hint-box compact error-text">Erro ao carregar CT-es: {erroDetalhes}</div>}
      {tab === 'resumo' && (
        <>
          <div className="summary-strip">
            <Card label="Valor fatura" value={dinheiro(fatura.valor_fatura)} />
            {soNfse && confNfse ? (
              <>
                <Card label="Valor lancado (NFS-e)" value={dinheiro(confNfse.valor)} color="#04a484" detail={`${confNfse.lancadas} de ${confNfse.esperadas} nota(s) com MIRO`} />
                <Card label="Diferenca" value={dinheiro(confNfse.diferenca)} color={Math.abs(confNfse.diferenca) > 0.05 ? '#9b1111' : '#04a484'} detail="Valor da fatura - valor lancado" />
              </>
            ) : (
              <>
                <Card label="Valor calculado" value={dinheiro(resumoAuditoriaFatura.calculoAmd)} color="#04a484" detail="CT-es atuais + saldo autorizado" />
                <Card label="Diferenca" value={dinheiro(diferencaAtualFatura)} color={Number(diferencaAtualFatura) ? '#9b1111' : '#04a484'} detail="Valor da fatura - calculo atual" />
              </>
            )}
            <Card label="Quantidade CT-es" value={fatura.ctes_totais || detalhes.length} />
            <Card
              label="Confirmacao do transportador"
              value={fatura.confirmacao_transportador_status === 'APROVADO' ? 'Aprovada' : (fatura.confirmacao_transportador_status === 'CONTESTADO' ? 'Contestada' : (fatura.confirmacao_transportador_status === 'ENVIADO' ? 'Aguardando' : 'Nao enviada'))}
              color={fatura.confirmacao_transportador_status === 'APROVADO' ? '#04a484' : (fatura.confirmacao_transportador_status === 'CONTESTADO' ? '#c0392b' : (fatura.confirmacao_transportador_status === 'ENVIADO' ? '#e67e22' : undefined))}
            />
          </div>
          {fatura.confirmacao_transportador_status && (
            <p style={{ margin: '0 0 14px', fontSize: 12, color: '#64748b' }}>
              {fatura.confirmacao_transportador_status === 'APROVADO'
                ? `Confirmada${fatura.confirmacao_transportador_em ? ` em ${dataBr(fatura.confirmacao_transportador_em)}` : ''}${fatura.confirmacao_transportador_por ? ` por ${fatura.confirmacao_transportador_por}` : ''} pelo link enviado no laudo.`
                : fatura.confirmacao_transportador_status === 'CONTESTADO'
                ? `CONTESTADA${fatura.confirmacao_transportador_em ? ` em ${dataBr(fatura.confirmacao_transportador_em)}` : ''}${fatura.confirmacao_transportador_por ? ` por ${fatura.confirmacao_transportador_por}` : ''}. Observação: ${fatura.confirmacao_transportador_observacao || '-'}${fatura.confirmacao_transportador_evidencias ? ` | Evidências: ${fatura.confirmacao_transportador_evidencias}` : ''}`
                : `Link enviado${fatura.confirmacao_transportador_enviado_em ? ` em ${dataBr(fatura.confirmacao_transportador_enviado_em)}` : ''}, aguardando o transportador confirmar (gere o "Laudo transportador" de novo pra reenviar o mesmo link).`}
            </p>
          )}
          <RespostasDivergenciaFatura
            destaque
            faturaId={fatura.id}
            usuarioNome={sessao?.nome || sessao?.email || ''}
            aoMudarConfirmacao={(novoStatus) => novoStatus && onState({ ...state, faturas: state.faturas.map((item) => (item.id === fatura.id ? { ...item, confirmacao_transportador_status: novoStatus } : item)) })}
          />
          <div className="hint-box compact" style={{ marginBottom: 14 }}>
            <strong style={{ display: 'block', marginBottom: 6 }}>Ocorrencia</strong>
            <p style={{ margin: '0 0 8px', fontSize: 12, color: '#64748b' }}>
              Algo acontecendo que pode impactar esta fatura (chamado aberto, pendencia externa etc.) — visivel pra quem abrir a fatura depois.
            </p>
            <textarea
              value={ocorrenciaDraft}
              onChange={(event) => setOcorrenciaDraft(event.target.value)}
              placeholder="Ex.: Aberto chamado #1234 no sistema pra corrigir lancamento duplicado."
              rows={2}
              style={{ width: '100%', boxSizing: 'border-box', padding: 8, borderRadius: 6, border: '1px solid #cbd5e1', fontFamily: 'inherit', fontSize: 13 }}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
              <span style={{ fontSize: 11, color: '#94a3b8' }}>
                {fatura.ocorrencia_em ? `Ultima atualizacao: ${dataBr(fatura.ocorrencia_em)}${fatura.ocorrencia_por ? ` por ${fatura.ocorrencia_por}` : ''}` : 'Nenhuma ocorrencia registrada.'}
              </span>
              <button type="button" className="btn-secondary" disabled={salvandoOcorrencia || ocorrenciaDraft.trim() === (fatura.ocorrencia_texto || '')} onClick={salvarOcorrencia}>
                {salvandoOcorrencia ? 'Salvando...' : 'Salvar ocorrencia'}
              </button>
            </div>
          </div>
          <div className="form-grid three">
            <label className="field">Status
              <select value={fatura.status} onChange={(event) => mudarStatus(event.target.value)}>
                {FATURA_STATUS.map((status) => <option key={status}>{status}</option>)}
              </select>
            </label>
            <label className="field">Vencimento<input value={dataBr(fatura.data_vencimento)} readOnly /></label>
            <label className="field">Boleto<input value={nomeStatus(fatura.boleto_status || 'PENDENTE')} readOnly /></label>
            <label className="field">Data de compensacao<input value={fatura.data_pagamento ? dataBr(fatura.data_pagamento) : '-'} readOnly /></label>
            <label className="field">Partida<input value={fatura.partida || '-'} readOnly /></label>
            <label className="field">Valor pago<input value={fatura.valor_pago ? dinheiro(fatura.valor_pago) : '-'} readOnly /></label>
            <label className="field">Data do lancamento financeiro<input value={fatura.lancamento_financeiro_em ? dataBr(fatura.lancamento_financeiro_em) : '-'} readOnly /></label>
            <label className="field">Lancamento financeiro<input value={fatura.lancamento_financeiro || '-'} readOnly /></label>
          </div>
          <BoletoDaFatura fatura={fatura} />
          <div className="hint-box compact" style={{ marginBottom: 14 }}>
            <strong style={{ display: 'block', marginBottom: 6 }}>Referencia no SAP (excecao)</strong>
            <p style={{ margin: '0 0 8px', fontSize: 12, color: '#64748b' }}>
              Use quando o lancamento no SAP ficou com outra referencia (ex.: fatura 1225 lancada como 12225). A fatura passa a casar com as partidas do SAP por esse numero, alem do proprio — sempre conferindo o CNPJ da transportadora.
            </p>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                value={referenciaSapDraft}
                onChange={(event) => setReferenciaSapDraft(event.target.value)}
                placeholder={`Referencia no SAP (fatura ${fatura.numero_fatura})`}
                style={{ width: 240 }}
              />
              <button type="button" className="btn-secondary" disabled={salvandoReferenciaSap || referenciaSapDraft.trim() === (fatura.referencia_sap || '')} onClick={salvarReferenciaSap}>
                {salvandoReferenciaSap ? 'Buscando...' : 'Salvar e buscar no SAP'}
              </button>
              <span style={{ fontSize: 11, color: '#94a3b8' }}>
                {fatura.referencia_sap ? `Atual: ${fatura.referencia_sap}${fatura.referencia_sap_por ? ` (por ${fatura.referencia_sap_por}${fatura.referencia_sap_em ? ` em ${dataBr(fatura.referencia_sap_em)}` : ''})` : ''}` : 'Sem referencia manual — casa pelo numero da fatura.'}
              </span>
            </div>
          </div>
          {faturaSubstituta && (
            <div className="hint-box compact">
              Fatura substituida pela nova fatura <strong>{faturaSubstituta.numero_fatura}</strong> ({dinheiro(faturaSubstituta.valor_fatura)}, vencimento {dataBr(faturaSubstituta.data_vencimento)}).
            </div>
          )}
          {faturaOriginal && (
            <div className="hint-box compact">
              Esta e a nova fatura que substitui a fatura original <strong>{faturaOriginal.numero_fatura}</strong> ({dinheiro(faturaOriginal.valor_fatura)}).
            </div>
          )}
          {!faturaSubstituta && (
            <div className="form-grid three">
              <label className="field">Nova fatura (substituta)
                <select value={novaFaturaId} onChange={(event) => setNovaFaturaId(event.target.value)}>
                  <option value="">Selecione a fatura ja importada</option>
                  {candidatasSubstituta.map((item) => (
                    <option key={item.id} value={item.id}>{item.numero_fatura} - {dinheiro(item.valor_fatura)} - venc. {dataBr(item.data_vencimento)}</option>
                  ))}
                </select>
              </label>
              <div className="audit-form-actions">
                <button className="btn-secondary" disabled={!novaFaturaId} onClick={vincularSubstituta}>Vincular nova fatura</button>
              </div>
              <p className="compact">Importe a nova fatura pela aba Faturas e vincule aqui: a original passa a SUBSTITUIDA e as duas guardam o vinculo no historico.</p>
            </div>
          )}
        </>
      )}
      {tab === 'ctes' && tabelaCtes(detalhes)}
      {tab === 'divergencias' && tabelaCtes(divergencias)}
      {tab === 'sem-calculo' && tabelaCtes(semCalculo)}
      {tab === 'tratativas' && (
        <div className="audit-timeline">
          {tratativas.map((item) => <div key={item.id}><strong>{item.protocolo || 'Tratativa'}</strong><span>{item.descricao}</span><Status value={item.status} /></div>)}
          {!tratativas.length && <div>Nenhuma tratativa vinculada.</div>}
        </div>
      )}
      {tab === 'historico' && (
        <div className="audit-timeline">
          {historico.map((item) => <div key={item.id}><strong>{nomeStatus(item.acao)}</strong><span>{item.descricao}</span><small>{item.usuario_nome || 'Sistema'} | {new Date(item.created_at).toLocaleString('pt-BR')}</small></div>)}
          {!historico.length && <div>Nenhum evento registrado.</div>}
        </div>
      )}

      <AmdProcessingOverlay
        ativo={recalculando}
        progresso={progressoRecalculo}
        mensagemRodape={cancelandoRecalculo ? 'Cancelamento solicitado. Aguarde a etapa atual encerrar.' : 'Pode levar mais tempo em faturas com muitos CT-es.'}
        onCancelar={cancelarRecalculo}
        cancelando={cancelandoRecalculo}
      />
      {infoRecalculo && <div className="hint-box compact">{infoRecalculo}</div>}
      <OpcoesLaudoTransportador opcoes={opcoesLaudoTransportador} onMudar={mudarOpcoesLaudo} />
      <p className="compact" style={{ marginTop: 4 }}>"Cobranca a menor" marcada = o valor a descontar abate a cobranca a menor (fica salvo nesta fatura). Desmarcada = so a cobranca a maior.</p>
      <div className="audit-action-bar">
        <span>{selecionados.length} CT-e(s) selecionado(s)</span>
        <label className="compact" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 13 }}
          title="Ao recalcular, cada CT-e e calculado com o peso do CT-e e com o peso do Tracking (maior entre fisico e cubagem x fator da tabela); fica o MAIOR peso.">
          <input
            type="checkbox"
            checked={Boolean(fatura.peso_tracking_mais_proximo)}
            disabled={recalculando}
            onChange={async (e) => {
              const ligado = e.target.checked;
              try {
                const next = await atualizarFaturaAuditoria(state, { ...fatura, peso_tracking_mais_proximo: ligado }, {
                  acao: 'CONFIGURACAO_PESO',
                  descricao: ligado ? 'Ligado: usar o maior peso entre o CT-e e o Tracking (cubado).' : 'Desligado: calculo volta a usar o peso do CT-e.',
                  usuario_nome: sessao?.nome || sessao?.email || 'Usuario local',
                  usuario_email: sessao?.email || '',
                });
                onState(next);
                setInfoRecalculo(ligado ? 'Maior peso LIGADO para esta fatura: clique em Recalcular para aplicar.' : 'Maior peso desligado: recalcule para voltar ao peso do CT-e.');
              } catch (erroFlag) { setErroDetalhes(erroFlag.message || String(erroFlag)); }
            }}
          />
          Usar o maior peso (CT-e ou Tracking)
        </label>
        <button className="btn-primary" disabled={recalculando || reauditando || carregandoDetalhes || !detalhes.length} onClick={recalcular} title={selecionados.length ? 'Recalcula só os CT-es selecionados' : tab === 'sem-calculo' ? `Recalcula só os ${semCalculo.length} CT-es sem cálculo` : tab === 'divergencias' ? `Recalcula só os ${divergencias.length} CT-es divergentes` : 'Recalcula todos os CT-es da fatura'}>
          {recalculando ? 'Recalculando...' : selecionados.length ? `Recalcular selecionados (${selecionados.length})` : tab === 'sem-calculo' ? `Recalcular sem cálculo (${semCalculo.length})` : tab === 'divergencias' ? `Recalcular divergentes (${divergencias.length})` : 'Recalcular CT-es'}
        </button>
        <button className="btn-secondary" disabled={corrigindoTracking || atualizandoBase || recalculando || reauditando || carregandoDetalhes || !detalhes.length} onClick={corrigirBasePeloTracking} title="Compara origem/destino do CT-e na base com o tracking, corrige o que divergir e recalcula os CT-es selecionados (ou os sem cálculo)">
          {corrigindoTracking ? 'Corrigindo (etapa 1/2)...' : selecionados.length ? `Corrigir base (tracking) (${selecionados.length})` : 'Corrigir base (tracking)'}
        </button>
        <button className="btn-secondary" disabled={atualizandoBase || recalculando || reauditando || carregandoDetalhes || !detalhes.length} onClick={atualizarDaBase} title="Relê da base já calculada os CT-es selecionados (ou os 'Fora da base'), sem recalcular">
          {atualizandoBase ? 'Buscando...' : selecionados.length ? `Atualizar da base (${selecionados.length})` : 'Atualizar da base'}
        </button>
        <button className="btn-secondary" disabled={reauditando || recalculando || carregandoDetalhes || !detalhes.length} onClick={reauditar} title="Só cruza com o que já está calculado em auditoria_cte_resultados, sem recalcular">
          {reauditando ? 'Reauditando...' : 'Reauditar CT-es'}
        </button>
        <button
          className="btn-secondary"
          onClick={() => { invalidarCacheBaseFreteAuditoriaCte(); setInfoRecalculo('Tabelas de frete atualizadas — o próximo recálculo já usa a versão mais recente.'); }}
          title="Se você ajustou uma tabela de frete agora, clique aqui antes de recalcular para garantir que a mudança seja usada"
        >
          ↻ Atualizar tabela
        </button>
        <button className="btn-secondary" disabled={atualizandoEntregaPartida || !detalhes.length} onClick={atualizarEntregaEPartida}
          title="Reconsulta a entrega dos CT-es no tracking e o pagamento/partida desta fatura">
          {atualizandoEntregaPartida ? 'Atualizando...' : '↻ Atualizar entregas e partidas'}
        </button>
        {msgEntregaPartida && <span className="compact">{msgEntregaPartida}</span>}
        <button className="btn-secondary" disabled={!detalhes.length} onClick={() => baixarLaudoFatura('interno')}>Laudo HTML</button>
        <button className="btn-secondary" disabled={!detalhes.length} onClick={() => baixarLaudoFatura('transportador')}>Laudo transportador</button>
        <button className="btn-secondary" disabled={!detalhes.length} onClick={() => baixarLaudoFatura('email')}>HTML e-mail</button>
        {emlLaudoFatura && (
          <button className="btn-secondary" title="Rascunho de e-mail com o laudo anexado (abre no Outlook)" onClick={() => baixarArquivo(new Blob([emlLaudoFatura.conteudo], { type: 'message/rfc822' }), emlLaudoFatura.nome)}>Baixar e-mail (.eml)</button>
        )}
        <button className="btn-primary" disabled={!detalhes.length} onClick={() => exportarDoccob('EDI', detalhes.map((item) => item.id))} title="Gera o DOCCOB (EDI para o Verum) com todos os CT-es desta fatura">DOCCOB da fatura toda ({detalhes.length})</button>
        <button className="btn-secondary" disabled={!selecionados.length} onClick={() => exportarDoccob('EDI')} title="Gera o DOCCOB (EDI para o Verum) so com os CT-es marcados na lista">DOCCOB só dos selecionados ({selecionados.length})</button>
        <button className="btn-secondary" disabled={!selecionados.length} onClick={() => exportarDoccob('CSV')}>Gerar DOCCOB CSV</button>
        <button className="btn-secondary" disabled={!selecionados.length} onClick={() => exportarDoccob('XLSX')}>Gerar DOCCOB XLSX</button>
        <button className="btn-secondary" disabled={!selecionados.length} onClick={() => { setRetiradaErro(''); setModalRetirada(true); }} title="Retira da fatura os CT-es marcados (ex.: CT-e cancelado). Exige justificativa e fica registrado">Retirar da fatura ({selecionados.length})</button>
        <button className="btn-secondary" disabled={!selecionados.length} onClick={abrirModalSuprimentos} title="Abre um chamado AMD e envia os CT-es marcados para a fila de Suprimentos aprovar o valor">Enviar p/ Suprimentos</button>
        <button className="btn-secondary" disabled={!selecionados.length} onClick={enviarParaAutorizacaoTransporte} title="Envia os CT-es marcados para o responsavel do transporte (B2C/Atacado) autorizar um saldo">Enviar p/ autorizacao transporte</button>
        {modalRetirada && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div className="hint-box" style={{ background: '#fff', width: 'min(560px, 96vw)', padding: 20 }}>
              <strong>Retirar {selecionados.length} CT-e(s) da fatura {fatura.numero_fatura}</strong>
              <p className="compact">Os CT-es saem da fatura e o valor da fatura diminui. Fica registrado quem retirou, o motivo e a justificativa. O DOCCOB ja gerado nao e alterado: gere outro se precisar.</p>
              <label className="field">Motivo
                <select value={retiradaMotivo} onChange={(e) => setRetiradaMotivo(e.target.value)}>
                  {MOTIVOS_RETIRADA_CTE.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
              <label className="field">Justificativa (obrigatoria)
                <textarea rows={3} value={retiradaJustificativa} onChange={(e) => setRetiradaJustificativa(e.target.value)} placeholder="Ex.: transportadora informou cancelamento do CT-e em 02/10" />
              </label>
              {retiradaErro && <div className="hint-box compact error-text">{retiradaErro}</div>}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>
                <button className="btn-secondary" disabled={retiradaSalvando} onClick={() => setModalRetirada(false)}>Cancelar</button>
                <button className="btn-primary" disabled={retiradaSalvando} onClick={retirarCtesDaFatura}>{retiradaSalvando ? 'Retirando...' : 'Confirmar retirada'}</button>
              </div>
            </div>
          </div>
        )}
        {modalSuprimentos && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div className="hint-box" style={{ background: '#fff', width: 'min(900px, 96vw)', maxHeight: '92vh', overflow: 'auto', padding: 20 }}>
              <h3 style={{ marginTop: 0 }}>{modalSuprimentos.destino === 'SUPRIMENTOS' ? 'Enviar para Suprimentos' : 'Enviar para autorizacao do transporte'} ({modalSuprimentos.itens.length} CT-e)</h3>
              <p>{modalSuprimentos.destino === 'SUPRIMENTOS'
                ? 'Abre um chamado AMD na Central de Solicitacoes e coloca os CT-es na fila de Suprimentos. Quem aprovar o valor assume o chamado.'
                : 'Coloca os CT-es na fila do responsavel do transporte do canal (B2C/Atacado) autorizar o saldo.'} Confira a analise abaixo:</p>
              <AnaliseFreteTabela itens={modalSuprimentos.itens} />
              {modalSuprimentos.destino === 'TRANSPORTE' && (modalSuprimentos.itens.some((i) => normalizarCanalAutorizacao(i.canal) === 'ATACADO') || Number(modalSuprimentos.foraDaPremissa || 0) > 0) && (
                <div className="field">
                  <strong>E CT-e complementar? *</strong>
                  {Number(modalSuprimentos.foraDaPremissa || 0) > 0 && (
                    <div className="compact" style={{ color: '#a15c00' }}>{modalSuprimentos.foraDaPremissa} CT-e(s) tem calculo da AMD mas sem diferenca positiva (nao foi cobrado a mais). So da pra enviar se for complementar.</div>
                  )}
                  <div style={{ display: 'flex', gap: 16, margin: '6px 0' }}>
                    {[['SIM', 'Sim'], ['NAO', 'Nao']].map(([valor, rotulo]) => (
                      <label key={valor} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <input type="radio" name="cte-complementar" checked={modalSuprimentos.complementar === valor} onChange={() => setModalSuprimentos((p) => ({ ...p, complementar: valor }))} />{rotulo}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              {modalSuprimentos.destino === 'TRANSPORTE' && (() => {
                if (modalSuprimentos.buscandoNf) return <div className="compact" style={{ margin: '6px 0' }}>Buscando a chave da NF no tracking...</div>;
                const pendentes = modalSuprimentos.itens.map((it, idx) => ({ it, idx })).filter(({ it }) => !it.chave_nfe_automatica);
                const localizadas = modalSuprimentos.itens.length - pendentes.length;
                return (
                  <div className="field">
                    {localizadas > 0 && <div className="compact" style={{ color: '#166534' }}>✓ Chave da NF localizada automaticamente (base/tracking) em {localizadas} CT-e(s).</div>}
                    {pendentes.length > 0 && (
                      <>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
                          <strong>Chave da NF {modalSuprimentos.complementar === 'SIM' ? '' : '* '}— nao localizada no tracking em {pendentes.length} CT-e(s); informe (44 digitos){modalSuprimentos.complementar === 'SIM' ? ' ou justifique abaixo:' : ':'}</strong>
                          <button
                            className="btn-secondary audit-small-button"
                            onClick={() => {
                              const faltando = pendentes.map(({ it }) => it.chave_cte);
                              setModalSuprimentos((p) => ({ ...p, buscandoNf: true }));
                              buscarChavesNfeTracking(faltando).then((achadas) => {
                                setModalSuprimentos((prev) => (prev && prev.destino === 'TRANSPORTE' ? {
                                  ...prev,
                                  buscandoNf: false,
                                  itens: prev.itens.map((i) => {
                                    const nfe = achadas.get(String(i.chave_cte || '').replace(/\D/g, ''));
                                    return !i.chave_nfe_automatica && nfe ? { ...i, chave_nfe: nfe, chave_nfe_automatica: true } : i;
                                  }),
                                } : prev));
                              });
                            }}
                          >Buscar no tracking</button>
                        </div>
                        {pendentes.map(({ it, idx }) => {
                          const ok = String(it.chave_nfe || '').replace(/\D/g, '').length === 44 || modalSuprimentos.complementar === 'SIM';
                          return (
                            <div key={it.chave_cte || idx} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6 }}>
                              <span style={{ fontSize: 11, minWidth: 120 }}>CT-e {it.numero_cte || `...${String(it.chave_cte || '').slice(25, 34)}`}</span>
                              <input style={{ flex: 1, borderColor: ok ? undefined : '#dc2626' }} placeholder="Chave da NF (44 digitos)" value={it.chave_nfe || ''} onChange={(e) => setModalSuprimentos((p) => ({ ...p, itens: p.itens.map((x, j) => (j === idx ? { ...x, chave_nfe: e.target.value.replace(/\D/g, '').slice(0, 44) } : x)) }))} />
                              <span style={{ fontSize: 11, color: ok ? '#166534' : '#b91c1c' }}>{ok ? '✓' : `${String(it.chave_nfe || '').length}/44`}</span>
                            </div>
                          );
                        })}
                        {modalSuprimentos.complementar === 'SIM' && pendentes.some(({ it }) => String(it.chave_nfe || '').replace(/\D/g, '').length !== 44) && (
                          <label className="field" style={{ marginTop: 8 }}>
                            <strong>Por que nao tem a chave da NF? * (CT-e complementar sem NF)</strong>
                            <textarea rows={2} value={modalSuprimentos.justSemNf || ''} placeholder="Ex.: complementar de reentrega/pedagio, sem NF propria; NF original nao localizada" onChange={(e) => setModalSuprimentos((p) => ({ ...p, justSemNf: e.target.value }))} />
                          </label>
                        )}
                      </>
                    )}
                  </div>
                );
              })()}
              {modalSuprimentos.destino === 'SUPRIMENTOS' && (
                <label className="field">Tipo de ajuste
                  <select value={modalSuprimentos.tipoAjuste} onChange={(e) => setModalSuprimentos((p) => ({ ...p, tipoAjuste: e.target.value }))}>
                    {TIPOS_AJUSTE_TABELA.map((t) => <option key={t.valor} value={t.valor}>{t.valor}</option>)}
                  </select>
                </label>
              )}
              <label className="field">{modalSuprimentos.destino === 'SUPRIMENTOS' ? 'Justificativa * (explique bem o caso, minimo 30 caracteres)' : 'Observacao pra ele (o que aconteceu)'}
                <textarea rows={modalSuprimentos.destino === 'SUPRIMENTOS' ? 6 : 3} value={modalSuprimentos.justificativa} onChange={(e) => setModalSuprimentos((p) => ({ ...p, justificativa: e.target.value }))} />
              </label>
              {modalSuprimentos.destino === 'SUPRIMENTOS' && (
                <div className="field">
                  <label>Anexos * (tabela, lista de TDE ou documento de apoio; vao junto no chamado AMD)</label>
                  <input type="file" multiple onChange={(e) => { const novos = Array.from(e.target.files || []); setModalSuprimentos((p) => ({ ...p, anexos: [...(p.anexos || []), ...novos] })); e.target.value = ''; }} />
                  {(modalSuprimentos.anexos || []).map((arq, i) => (
                    <div key={`${arq.name}-${i}`} className="compact">
                      📎 {arq.name} ({Math.max(1, Math.round(arq.size / 1024))} KB){' '}
                      <button className="btn-secondary audit-small-button" onClick={() => setModalSuprimentos((p) => ({ ...p, anexos: p.anexos.filter((_, j) => j !== i) }))}>Remover</button>
                    </div>
                  ))}
                  {!(modalSuprimentos.anexos || []).length && <span className="compact">Nenhum anexo adicionado.</span>}
                </div>
              )}
              {modalSuprimentos.erro && <div className="hint-box compact error-text">{modalSuprimentos.erro}</div>}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button className="btn-secondary" disabled={modalSuprimentos.enviando} onClick={() => setModalSuprimentos(null)}>Cancelar</button>
                <button className="btn-primary" disabled={modalSuprimentos.enviando} onClick={confirmarEnvioSuprimentos}>{modalSuprimentos.enviando ? 'Enviando...' : (modalSuprimentos.destino === 'SUPRIMENTOS' ? 'Abrir chamado e enviar' : 'Enviar para autorizacao')}</button>
              </div>
            </div>
          </div>
        )}
        {modalLiberacao && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div className="hint-box" style={{ background: '#fff', width: 'min(900px, 96vw)', maxHeight: '92vh', overflow: 'auto', padding: 20 }}>
              <h3 style={{ marginTop: 0 }}>Enviar para aprovacao da gestao</h3>
              <p>Ha cobranca a maior de <strong>{dinheiro(modalLiberacao.saldo)}</strong> nesta fatura. Responda para quem vai aprovar:</p>
              {modalLiberacao.itens.length > 0 && <AnaliseFreteTabela itens={modalLiberacao.itens} />}
              <div className="field" style={{ marginTop: 10 }}>
                <span>Esse valor de diferenca sera descontado? *</span>
                <div style={{ display: 'flex', gap: 16, marginTop: 4 }}>
                  <label><input type="radio" name="descontar" checked={modalLiberacao.descontar === 'SIM'} onChange={() => setModalLiberacao((p) => ({ ...p, descontar: 'SIM' }))} /> Sim, sera descontado</label>
                  <label><input type="radio" name="descontar" checked={modalLiberacao.descontar === 'NAO'} onChange={() => setModalLiberacao((p) => ({ ...p, descontar: 'NAO' }))} /> Nao</label>
                </div>
              </div>
              {modalLiberacao.descontar === 'SIM' && (() => {
                const proposto = Number(modalLiberacao.descontoProposto);
                const devido = Number.isFinite(proposto) ? Math.max(modalLiberacao.saldo - proposto, 0) : modalLiberacao.saldo;
                return (
                  <div className="hint-box compact" style={{ marginTop: 10 }}>
                    <label className="field">Valor do desconto proposto *
                      <input type="number" min="0.01" step="0.01" value={modalLiberacao.descontoProposto ?? ''} onChange={(e) => setModalLiberacao((p) => ({ ...p, descontoProposto: e.target.value }))} />
                    </label>
                    <div>Diferenca calculada: <strong>{dinheiro(modalLiberacao.saldo)}</strong></div>
                    {Number.isFinite(proposto) && proposto > modalLiberacao.saldo + 0.01 && (
                      <div style={{ color: '#b45309' }}>Desconto maior que a diferenca calculada: preencha a observacao explicando o desconto concedido.</div>
                    )}
                    <div>Valor reconhecido como devido: <strong style={{ color: devido > 0.005 ? '#b45309' : '#14733b' }}>{dinheiro(devido)}</strong></div>
                  </div>
                );
              })()}
              {modalLiberacao.descontar === 'NAO' && (
                <label className="field">Qual o motivo de nao descontar? * (minimo 10 caracteres)
                  <textarea rows={3} value={modalLiberacao.motivo} onChange={(e) => setModalLiberacao((p) => ({ ...p, motivo: e.target.value }))} />
                </label>
              )}
              <label className="field">Observacao para a gestao (opcional)
                <textarea rows={2} value={modalLiberacao.observacao} onChange={(e) => setModalLiberacao((p) => ({ ...p, observacao: e.target.value }))} />
              </label>
              {modalLiberacao.erro && <div className="hint-box compact error-text">{modalLiberacao.erro}</div>}
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button className="btn-secondary" disabled={modalLiberacao.enviando} onClick={() => setModalLiberacao(null)}>Cancelar</button>
                <button className="btn-primary" disabled={modalLiberacao.enviando} onClick={confirmarLiberacaoComDiferenca}>{modalLiberacao.enviando ? 'Enviando...' : 'Enviar para a gestao'}</button>
              </div>
            </div>
          </div>
        )}
        {perguntaProtocolo && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div className="hint-box" style={{ background: '#fff', width: 'min(520px, 94vw)', padding: 20 }}>
              <h3 style={{ marginTop: 0 }}>Enviar para o Protocolo Financeiro?</h3>
              <p>A fatura foi liberada para pagamento. Deseja enviar para o Protocolo Financeiro agora? Em geral o protocolo e usado quando ha desconto.</p>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button className="btn-secondary" onClick={() => setPerguntaProtocolo(false)}>Nao, so liberar</button>
                <button className="btn-primary" onClick={() => { setPerguntaProtocolo(false); setProtocoloAberto(true); }}>Sim, abrir protocolo</button>
              </div>
            </div>
          </div>
        )}
        <button className="btn-secondary" onClick={() => mudarStatus('AGUARDANDO_NOVA_FATURA')}>Solicitar nova fatura</button>
        <button className="btn-primary" onClick={liberarParaPagamento}>Liberar para pagamento</button>
        <button
          className="btn-primary"
          disabled={ENCERRADOS.has(fatura.status)}
          title={ENCERRADOS.has(fatura.status) ? 'Fatura encerrada' : 'Preparar e enviar a fatura para o Protocolo Financeiro'}
          onClick={() => setProtocoloAberto(true)}
        >
          Enviar para Protocolo
        </button>
      </div>
      {semIdOms(fatura) && (
        <div className="hint-box compact" style={{ marginTop: 8, borderColor: '#fca5a5', background: '#fef2f2', color: '#991b1b' }}>
          <strong>Fatura não apta para enviar ao SAP: sem o Id do OMS.</strong> Ela pode ser liberada no AMD, mas não vai ao OMS. Importe o Id (botão "Importar só o Id do OMS" na lista de faturas, com a planilha da Verum).
        </div>
      )}
      {mensagemLiberacao && (
        <div className="hint-box compact" style={{ marginTop: 8 }}>{mensagemLiberacao}</div>
      )}
      {bloqueioOms && <AlertaBloqueioOms itens={[bloqueioOms]} onFechar={() => setBloqueioOms(null)} />}
      {STATUS_LIBERADAS_OMS.has(fatura.status) && omsInvoiceIdValido(fatura.oms_invoice_id)
        && (!enviosOms[0] || ['recusado', 'erro'].includes(enviosOms[0].status) || enviosOms[0].outcome === 'blocked') && (
        <div className="hint-box compact" style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{enviosOms[0] ? 'O último envio ao OMS não foi aceito.' : 'Fatura liberada e ainda não enviada ao OMS/SAP.'} O envio só sai com todos os CT-es com partida no SAP e sem compensação.</span>
          <button className="btn-secondary" disabled={atualizandoOms} onClick={async () => {
            setAtualizandoOms(true);
            try {
              const r = await liberarFaturaNoOms({ fatura, nomeAuditor: sessao?.nome || sessao?.email || 'Auditor' });
              setMensagemLiberacao(`OMS/SAP: ${r.mensagem}`);
              if (r.envio) setEnviosOms((prev) => [r.envio, ...prev.filter((e) => e.id !== r.envio.id)]);
              if (r.resultado === 'bloqueada' && r.explicacoes?.length) setBloqueioOms({ numero: fatura.numero_fatura, explicacoes: r.explicacoes, duplicadas: r.duplicadas || [] });
            } catch (error) { setMensagemLiberacao(`OMS/SAP: ${error.message}`); } finally { setAtualizandoOms(false); }
          }}>{atualizandoOms ? 'Conferindo partidas...' : 'Enviar ao OMS'}</button>
        </div>
      )}
      {omsInvoiceIdValido(fatura.oms_invoice_id) && !ENCERRADOS.has(fatura.status) && (
        <OmsCtesFaltantesPanel key={fatura.oms_invoice_id} invoiceId={fatura.oms_invoice_id} numeroFatura={fatura.numero_fatura} onArquivosEnviados={importarXmlsEnviadosAoOms} />
      )}
      {enviosOms[0] && (() => {
        const envio = enviosOms[0];
        const estado = estadoEnvioOms(envio);
        const precisaAcao = envio.status === 'enviando' || envio.status === 'erro';
        const ok = estado === 'sentToErp' || estado === 'queuedForErp' || estado === 'alreadyReleased';
        return (
          <div className="hint-box compact" style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', borderColor: ok ? '#86efac' : precisaAcao || estado === 'blocked' || estado === 'recusado' ? '#fca5a5' : undefined }}>
            <strong>SAP/OMS: {ROTULO_ENVIO_OMS[estado] || estado}</strong>
            {envio.queued_for_erp_at && <span>na fila desde {new Date(envio.queued_for_erp_at).toLocaleString('pt-BR')}</span>}
            {(envio.blocking_checks || []).length > 0 && <span>Travas: {envio.blocking_checks.map((c) => c.code).join(', ')}</span>}
            {envio.erro?.message && <span>{envio.erro.code ? `${envio.erro.code}: ` : ''}{envio.erro.message}</span>}
            {estado !== 'sentToErp' && estado !== 'recusado' && (
              <button className="btn-secondary" disabled={atualizandoOms} onClick={async () => {
                setAtualizandoOms(true);
                try {
                  const novo = await atualizarEnvioOms(envio, sessao?.nome || sessao?.email || 'Auditor');
                  setEnviosOms((prev) => prev.map((e) => (e.id === novo.id ? novo : e)));
                } catch (error) { setMensagemLiberacao(`OMS: ${error.message}`); } finally { setAtualizandoOms(false); }
              }}>{envio.status === 'enviando' ? 'Reenviar ao OMS' : 'Atualizar status'}</button>
            )}
            {paradaNaFilaSap(envio) && (
              <button className="btn-secondary" disabled={atualizandoOms} onClick={async () => {
                if (!window.confirm(`Fatura ${fatura.numero_fatura} parada na fila do SAP há mais de 2 h (sem o SAP ler).\n\nConfira no SAP que ela não entrou. Enviar um novo pedido de liberação ao OMS?`)) return;
                setAtualizandoOms(true);
                try {
                  const r = await liberarFaturaNoOms({ fatura, nomeAuditor: sessao?.nome || sessao?.email || 'Auditor', forcarReenvio: true });
                  let novo = r.envio;
                  setMensagemLiberacao(`OMS/SAP: ${r.mensagem}`);
                  if (novo) setEnviosOms((prev) => [novo, ...prev.filter((e) => e.id !== novo.id)]);
                  if (r.resultado === 'enviado') {
                    novo = await atualizarEnvioOms(novo, sessao?.nome || sessao?.email || 'Auditor');
                    setEnviosOms((prev) => [novo, ...prev.filter((e) => e.id !== novo.id)]);
                    setMensagemLiberacao(`OMS/SAP: novo pedido enviado. Resposta do OMS: ${novo.outcome || novo.oms_status || 'em processamento'}.`);
                  }
                } catch (error) { setMensagemLiberacao(`OMS/SAP: ${error.message}`); } finally { setAtualizandoOms(false); }
              }}>Forçar reenvio</button>
            )}
          </div>
        );
      })()}
      {protocoloAberto && (
        <ModalEnviarProtocoloFinanceiro
          state={state}
          fatura={fatura}
          detalhes={detalhes}
          tolerancia={toleranciaFatura}
          descontoAutomaticoExato={totalDescontarFatura}
          semDescontoAutomatico={Boolean(decisaoGestaoDesconto)}
          sessao={sessao}
          onClose={() => setProtocoloAberto(false)}
          onState={onState}
        />
      )}
    </div>
  );
}


// Controle da gestao: exclusoes de faturas feitas pela equipe (quem, quando, motivo).
function FaturasExcluidasGestao({ versao = 0 }) {
  const [itens, setItens] = useState([]);
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    let cancelado = false;
    listarFaturasExcluidas(100)
      .then((lista) => { if (!cancelado) { setItens(lista); setErro(''); } })
      .catch((error) => { if (!cancelado) setErro(error.message || 'Nao foi possivel carregar as exclusoes.'); });
    return () => { cancelado = true; };
  }, [versao]);

  const limite7Dias = Date.now() - 7 * 24 * 3600 * 1000;
  const recentes = itens.filter((item) => new Date(item.excluido_em).getTime() >= limite7Dias);
  if (!itens.length && !erro) return null;

  return (
    <div style={{ margin: '8px 0 12px', padding: '12px 14px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#f8fafc' }}>
      <button type="button" onClick={() => setAberto((v) => !v)} style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%' }}>
        <strong>🗑 Faturas excluídas (últimos 7 dias): {recentes.length}</strong>
        <small style={{ marginLeft: 8, color: '#64748b' }}>{aberto ? 'ocultar' : 'ver quem excluiu, quando e o motivo'}</small>
      </button>
      {erro && <div className="mini-feedback info top-space-sm">{erro}</div>}
      {aberto && (
        <div className="sim-analise-tabela-wrap top-space-sm">
          <table className="sim-analise-tabela">
            <thead><tr><th>Quando</th><th>Quem</th><th>Fatura</th><th>Transportadora</th><th>Valor</th><th>Status</th><th>Motivo</th></tr></thead>
            <tbody>
              {itens.map((item) => (
                <tr key={item.id}>
                  <td>{new Date(item.excluido_em).toLocaleString('pt-BR')}</td>
                  <td>{item.excluido_por || '-'}</td>
                  <td><strong>{item.numero_fatura}</strong>{item.serie_fatura ? ` / ${item.serie_fatura}` : ''}</td>
                  <td>{item.transportadora || '-'}</td>
                  <td>{item.valor_fatura != null ? dinheiro(item.valor_fatura) : '-'}</td>
                  <td>{item.status || '-'}</td>
                  <td>{item.motivo || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Faturas({ state, onState, modo = 'faturas', onMudarPagina, onAbrirTransportadoras, filtrosIniciais = null, onTituloAba }) {
  const mostrarAuditoriaAvulsa = modo === 'auditoria-cte';
  const mostrarFaturas = modo === 'faturas';
  const sessao = carregarSessao();
  const arquivoRef = useRef(null);
  // Importacao so do Id do OMS (precisa ficar ANTES do retorno antecipado da fatura aberta: regra dos hooks).
  const arquivoIdsRef = useRef(null);
  const [filtro, setFiltro] = useState(() => filtrosIniciais?.filtro || '');
  const [filtroFaturasLote, setFiltroFaturasLote] = useState('');
  const [numerosCopiados, setNumerosCopiados] = useState('');
  const [mapaVinculosLaudo, setMapaVinculosLaudo] = useState(null);
  const [versaoExclusoes, setVersaoExclusoes] = useState(0);
  const [status, setStatus] = useState(() => filtrosIniciais?.status || '');
  const [filtroPagamento, setFiltroPagamento] = useState(() => filtrosIniciais?.filtroPagamento || '');
  const [canalFiltro, setCanalFiltro] = useState('');
  // Auditor entra ja filtrado nas proprias faturas; gestor/financeiro entram vendo tudo.
  // Vindo do Painel (drill-down), sempre "todas" — senao o filtro de auditor/
  // status clicado la pode nao bater com "minhas faturas" e a lista fica vazia.
  const [visaoFatura, setVisaoFatura] = useState(() => filtrosIniciais?.visao || 'todas');
  const [filtroRapido, setFiltroRapido] = useState(() => filtrosIniciais?.filtroRapido || '');
  const [paginaFaturas, setPaginaFaturas] = useState(1);
  const TAM_PAGINA_FATURAS = 100;
  const [somenteAuditadas, setSomenteAuditadas] = useState('');
  // '' | 'zero' (sem valor a descontar) | 'com_desconto'
  const [filtroDesconto, setFiltroDesconto] = useState('');
  // '' | 'entregue' (todos os CT-es entregues) | 'pendente' (tem CT-e sem entrega)
  const [filtroEntregaFatura, setFiltroEntregaFatura] = useState('');
  // Map(faturaId -> { total, entregues, pendentes, semTracking }), preenchido sob demanda.
  const [entregaFaturas, setEntregaFaturas] = useState(() => new Map());
  const [verificandoEntregas, setVerificandoEntregas] = useState(false);
  const [progressoEntregas, setProgressoEntregas] = useState(null);
  const [erroEntregas, setErroEntregas] = useState('');
  // O resumo calculado vale so para a versao da fatura em que foi feito (updated_at):
  // recalculou/liberou/alterou na fatura -> o valor da lista e recalculado, nunca antigo.
  const entregaDe = (fatura) => {
    const ent = entregaFaturas.get(fatura.id);
    return ent && ent.stamp === (fatura.updated_at || '') ? ent : null;
  };
  const [detectandoCanais, setDetectandoCanais] = useState(false);
  const [atualizandoFaturas, setAtualizandoFaturas] = useState(false);
  const [progressoCanais, setProgressoCanais] = useState(null);
  const [progressoImportacao, setProgressoImportacao] = useState(null);
  const [aberta, setAberta] = useState(null);
  useEffect(() => {
    if (!onTituloAba) return;
    if (aberta) {
      const nf = aberta.numero_fatura ? ` ${aberta.numero_fatura}` : '';
      onTituloAba(`${aberta.transportadora || ''}${nf}`.trim() || null);
    } else if (filtro) {
      onTituloAba(filtro.trim() || null);
    } else {
      onTituloAba(null);
    }
  }, [aberta, filtro, onTituloAba]);
  // Vinda do aviso fixo "abrir fatura N [transportadora]": acha e abre direto, sem
  // precisar clicar na linha. A transportadora e so o desempate quando o numero repete.
  const [numeroFaturaAbrirAuto, setNumeroFaturaAbrirAuto] = useState(() => filtrosIniciais?.abrirNumeroFatura || '');
  const [transportadoraFaturaAbrirAuto, setTransportadoraFaturaAbrirAuto] = useState(() => filtrosIniciais?.abrirTransportadora || '');
  useEffect(() => {
    if (!numeroFaturaAbrirAuto || !state.faturas?.length) return;
    const alvo = String(numeroFaturaAbrirAuto).trim();
    const termoTransportadora = String(transportadoraFaturaAbrirAuto || '').trim().toLowerCase();
    const encontradas = state.faturas.filter((item) => String(item.numero_fatura || '').trim() === alvo);
    const filtradasPorTransportadora = termoTransportadora
      ? encontradas.filter((item) => String(item.transportadora || '').toLowerCase().includes(termoTransportadora))
      : encontradas;
    const alvoFinal = filtradasPorTransportadora.length ? filtradasPorTransportadora : encontradas;
    if (termoTransportadora && encontradas.length && !filtradasPorTransportadora.length) {
      // O pedaco da transportadora nao bateu com nenhuma: nao abre uma fatura de outra transportadora em silencio.
      setFiltro(alvo);
      setMensagemImportacao(`Nenhuma fatura ${alvo} da transportadora "${termoTransportadora}" — mostrando as ${encontradas.length} com esse número.`);
    } else if (alvoFinal.length === 1) {
      setAberta(alvoFinal[0]);
    } else if (alvoFinal.length > 1) {
      // Mais de uma fatura com esse numero (reenviada, transportadoras diferentes
      // etc.) mesmo apos o desempate pela transportadora — nao da pra escolher
      // sozinho: deixa so a lista filtrada, ja com o numero na busca, pra clicar na certa.
      setFiltro(termoTransportadora ? `${alvo} ${termoTransportadora}` : alvo);
      setMensagemImportacao(`${alvoFinal.length} faturas com o número ${alvo}${termoTransportadora ? ` (transportadora "${termoTransportadora}")` : ''} — escolha na lista abaixo.`);
    } else {
      setMensagemImportacao(`Fatura ${alvo} não encontrada.`);
    }
    setNumeroFaturaAbrirAuto('');
    setTransportadoraFaturaAbrirAuto('');
  }, [numeroFaturaAbrirAuto, transportadoraFaturaAbrirAuto, state.faturas]);
  const [importando, setImportando] = useState(false);
  const [mensagemImportacao, setMensagemImportacao] = useState('');
  // E-mail (.eml) do laudo guardado para baixar com um clique: o navegador costuma
  // bloquear o 2o download automatico, entao o botao abaixo garante o arquivo.
  const [emlLaudoPendente, setEmlLaudoPendente] = useState(null);
  const [ultimaCargaFaturas, setUltimaCargaFaturas] = useState(carregarUltimaCargaFaturas);
  const [selecionadasIds, setSelecionadasIds] = useState(() => (Array.isArray(filtrosIniciais?.selecionarIds) ? filtrosIniciais.selecionarIds : []));
  const [statusLote, setStatusLote] = useState('');
  const [auditorLote, setAuditorLote] = useState('');
  const [emailAuditorLote, setEmailAuditorLote] = useState('');
  const [origemFiltroFatura, setOrigemFiltroFatura] = useState('');
  const [auditorFiltro, setAuditorFiltro] = useState(() => filtrosIniciais?.auditorFiltro || '');
  const [transportadoraFiltroFatura, setTransportadoraFiltroFatura] = useState('');
  const [filtrosAvancadosAbertos, setFiltrosAvancadosAbertos] = useState(() => Boolean(filtrosIniciais));
  const [resumoOrigensFaturas, setResumoOrigensFaturas] = useState(new Map());
  const [recalculandoLote, setRecalculandoLote] = useState(false);
  const [modalLiberacaoLote, setModalLiberacaoLote] = useState(null);
  const [progressoLote, setProgressoLote] = useState(null);
  const [competenciaFiltro, setCompetenciaFiltro] = useState('');
  const [periodoInicio, setPeriodoInicio] = useState('');
  const [periodoFim, setPeriodoFim] = useState('');
  const [vencimentoInicio, setVencimentoInicio] = useState(() => filtrosIniciais?.vencimentoInicio || '');
  const [vencimentoFim, setVencimentoFim] = useState(() => filtrosIniciais?.vencimentoFim || '');
  const [buscaCtesAvulsa, setBuscaCtesAvulsa] = useState('');
  // Vindo do botao "CT-e" (consulta rapida): preenche a chave na auditoria rapida.
  useEffect(() => {
    if (!mostrarAuditoriaAvulsa) return undefined;
    const aplicar = (chave) => { if (chave) setBuscaCtesAvulsa(String(chave)); };
    try {
      const pendente = window.localStorage.getItem('central_fretes_recalcular_chave');
      if (pendente) { window.localStorage.removeItem('central_fretes_recalcular_chave'); aplicar(pendente); }
    } catch { /* sem localStorage: so o evento */ }
    const onEvento = (e) => {
      aplicar(e.detail);
      try { window.localStorage.removeItem('central_fretes_recalcular_chave'); } catch { /* ignora */ }
    };
    window.addEventListener('central-fretes:recalcular-chave', onEvento);
    return () => window.removeEventListener('central-fretes:recalcular-chave', onEvento);
  }, [mostrarAuditoriaAvulsa]);
  const [auditandoCtesAvulsos, setAuditandoCtesAvulsos] = useState(false);
  const [progressoCtesAvulsos, setProgressoCtesAvulsos] = useState(null);
  const [resultadoCtesAvulsosBase, setResultadoCtesAvulsos] = useState([]);
  const [saldosAvulsos, setSaldosAvulsos] = useState(new Map());
  const [decisoesAvulsas, setDecisoesAvulsas] = useState(new Map());
  // Saldo autorizado (gestor do transporte) entra so aqui, na exibicao — vale
  // pra Consultar e pra Auditar. Nada disso vai pro banco (ver salvarAuditoriaAvulsa).
  useEffect(() => {
    let ativo = true;
    const chaves = resultadoCtesAvulsosBase.flatMap((row) => [row.chave_cte, row.chave_nfe]).filter(Boolean);
    if (!chaves.length) { setSaldosAvulsos(new Map()); return undefined; }
    carregarSaldosAutorizadosPorChave(chaves).then((mapa) => { if (ativo) setSaldosAvulsos(mapa); });
    carregarDecisoesPorChave(chaves).then((mapa) => { if (ativo) setDecisoesAvulsas(mapa); });
    return () => { ativo = false; };
  }, [resultadoCtesAvulsosBase]);
  const resultadoCtesAvulsos = useMemo(
    () => resultadoCtesAvulsosBase.map((row) => aplicarSaldoNaLinhaAvulsa(row, saldosAvulsos)),
    [resultadoCtesAvulsosBase, saldosAvulsos],
  );
  const [cteAvulsoExpandido, setCteAvulsoExpandido] = useState(null);
  const [resultadoCtesAvulsosSalvos, setResultadoCtesAvulsosSalvos] = useState(false);
  const [toleranciaAuditoria, setToleranciaAuditoria] = useState(carregarToleranciaAuditoria);
  const [toleranciaAberta, setToleranciaAberta] = useState(false);
  const [usarPesoCteAvulso, setUsarPesoCteAvulso] = useState(true);
  const [percentualContingenciaAvulso, setPercentualContingenciaAvulso] = useState(0);
  const [apenasDadosCompletosAvulso, setApenasDadosCompletosAvulso] = useState(true);
  const [filtroAuditoriaAvulsa, setFiltroAuditoriaAvulsa] = useState('todos');
  const [mostrarDiferencaNegativaLaudoTransportador, setMostrarDiferencaNegativaLaudoTransportador] = useState(false);
  const [opcoesLaudoTransportadorLote, setOpcoesLaudoTransportadorLote] = useState(OPCOES_LAUDO_TRANSPORTADOR_PADRAO);
  const [ctesSelecionadosDoccob, setCtesSelecionadosDoccob] = useState([]);
  const [devolutivaJornadaAberta, setDevolutivaJornadaAberta] = useState(false);
  const devolutivaJornadaPainelRef = useRef(null);
  const [devolutivaJornadaForm, setDevolutivaJornadaForm] = useState({ resultado: 'concordou_desconto', observacao: '' });
  const [devolutivaJornadaSalvando, setDevolutivaJornadaSalvando] = useState(false);
  const [jornadaPorChaveAvulsa, setJornadaPorChaveAvulsa] = useState(new Map());
  const [doccobFormAberto, setDoccobFormAberto] = useState(false);
  const [doccobForm, setDoccobForm] = useState(DOCCOB_FORM_PADRAO);
  const [doccobNumerosNf, setDoccobNumerosNf] = useState({});
  const [doccobCnpjEmissorPorItem, setDoccobCnpjEmissorPorItem] = useState({});
  const [doccobImportandoContingencia, setDoccobImportandoContingencia] = useState('');
  const resumoDatas = useMemo(() => {
    const maisRecente = (campo) => state.faturas.reduce((max, item) => {
      const valor = item[campo];
      if (!valor) return max;
      const data = new Date(valor);
      if (Number.isNaN(data.getTime())) return max;
      return !max || data > max ? data : max;
    }, null);
    return {
      ultimaAtualizacao: maisRecente('updated_at'),
      ultimaImportacao: maisRecente('importado_em'),
      ultimaEmissao: maisRecente('data_emissao'),
      ultimoVencimento: maisRecente('data_vencimento'),
    };
  }, [state.faturas]);
  const dataHora = (data) => data ? data.toLocaleString('pt-BR') : '—';
  const alterarToleranciaAuditoria = (campo, valor) => {
    const proxima = {
      ...toleranciaAuditoria,
      [campo]: Math.max(0, Number(valor || 0)),
    };
    setToleranciaAuditoria(proxima);
    localStorage.setItem(AUDITORIA_TOLERANCIA_KEY, JSON.stringify(proxima));
  };
  const numerosFaturasLote = useMemo(() => extrairNumerosFatura(filtroFaturasLote), [filtroFaturasLote]);
  const numerosFaturasLoteSet = useMemo(() => new Set(numerosFaturasLote), [numerosFaturasLote]);
  const dentroVisaoFatura = (fatura) => {
    if (visaoFatura === 'todas') return true;
    const emailAuditor = String(fatura.auditor_email || '').trim().toLowerCase();
    const nomeAuditor = String(fatura.auditor_nome || '').trim().toLowerCase();
    if (visaoFatura === 'sem_auditor') return !emailAuditor && !nomeAuditor;
    const meuEmail = String(sessao?.email || '').trim().toLowerCase();
    const meuNome = String(sessao?.nome || '').trim().toLowerCase();
    return (!!meuEmail && emailAuditor === meuEmail) || (!!meuNome && nomeAuditor === meuNome);
  };
  // Alerta de prazo: (1) nao pagas que vencem nos proximos A_VENCER_ALERTA_DIAS
  // dias (so as sem lancamento/partida) e (2) vencidas nao pagas ate 2 meses atras
  // (inclui as ja lancadas aguardando pagamento).
  const faturaAberta = (fatura) => !ENCERRADOS.has(fatura.status) && !String(fatura.status || '').startsWith('PAGA');
  const ehAVencerNaoPaga = (fatura) => {
    if (!faturaAberta(fatura)) return false;
    const dias = diasAte(fatura.data_vencimento);
    return dias != null && dias >= 0 && dias <= A_VENCER_ALERTA_DIAS && situacaoPagamentoFatura(fatura) === 'NAO_PAGO';
  };
  const ehLancadaAntecipada = (fatura) => {
    if (!faturaAberta(fatura)) return false;
    const dias = diasAte(fatura.data_vencimento);
    return dias != null && dias >= A_VENCER_ALERTA_DIAS && ['LANCADA_FINANCEIRO', 'PARTIDA_LANCADA'].includes(situacaoPagamentoFatura(fatura));
  };
  const ehVencidaNaoPaga = (fatura) => {
    if (!faturaAberta(fatura)) return false;
    const dias = diasAte(fatura.data_vencimento);
    return dias != null && dias < 0 && dias >= -ATRASO_MAX_ALERTA_DIAS;
  };
  const dentroFiltroRapido = (fatura) => {
    if (!filtroRapido) return true;
    if (filtroRapido === 'repetidas') return repetidasPorId.has(fatura.id);
    if (filtroRapido === 'repetidas_sem_acao') return repetidasSemAcaoIds.has(fatura.id);
    if (filtroRapido === 'vencidas') return faixaVencimento(fatura) === 'VENCIDA';
    if (filtroRapido === 'a_vencer') {
      const dias = diasAte(fatura.data_vencimento);
      return dias != null && dias >= 0 && dias <= 7 && !ENCERRADOS.has(fatura.status);
    }
    if (filtroRapido === 'alerta_a_vencer') return ehAVencerNaoPaga(fatura);
    if (filtroRapido === 'alerta_vencidas') return ehVencidaNaoPaga(fatura);
    if (filtroRapido === 'alerta_antecipadas') return ehLancadaAntecipada(fatura);
    if (filtroRapido === 'novas') return fatura.status === 'RECEBIDA';
    if (filtroRapido === 'enviadas') return fatura.status === 'ENVIADA_AO_FINANCEIRO';
    if (filtroRapido === 'lancadas') return ['PARTIDA_LANCADA', 'LANCADA_FINANCEIRO'].includes(situacaoPagamentoFatura(fatura));
    if (filtroRapido === 'pagas') return ['PAGO', 'PAGO_DIVERGENTE'].includes(situacaoPagamentoFatura(fatura));
    if (filtroRapido === 'pagas_divergentes') return situacaoPagamentoFatura(fatura) === 'PAGO_DIVERGENTE';
    return true;
  };
  // Base pros cards do topo: so a visao (minhas/todas/sem auditor), sem os
  // demais filtros - assim os numeros ficam estaveis enquanto o auditor
  // pesquisa/filtra a tabela abaixo.
  const faturasEscopo = useMemo(() => state.faturas.filter(dentroVisaoFatura), [state.faturas, visaoFatura, sessao?.email, sessao?.nome]);
  // Faturas repetidas: mesmo numero + serie da MESMA transportadora (CNPJ; sem
  // CNPJ, pelo nome). Mapa id -> { chave, total } so para as que se repetem.
  const repetidasPorId = useMemo(() => {
    const grupos = new Map();
    state.faturas.forEach((fatura) => {
      const cnpj = String(fatura.cnpj_transportadora || '').replace(/\D/g, '');
      const quem = cnpj.length === 14 ? `C:${cnpj}` : `N:${normalizarNomeTransportadora(fatura.transportadora)}`;
      const chave = `${chaveFatura(fatura.numero_fatura, fatura.serie_fatura)}::${quem}`;
      grupos.set(chave, [...(grupos.get(chave) || []), fatura.id]);
    });
    const mapa = new Map();
    grupos.forEach((ids, chave) => { if (ids.length > 1) ids.forEach((id) => mapa.set(id, { chave, total: ids.length })); });
    return mapa;
  }, [state.faturas]);
  // Copias repetidas em que ninguem fez nada (ainda RECEBIDA, sem CT-e auditado, sem
  // lancamento/partida/pagamento, sem laudo ou ocorrencia). Em cada grupo sempre sobra
  // uma copia: a que tem acao ou, se nenhuma tem, a mais antiga. Assim excluir todas as
  // listadas nunca apaga a fatura inteira.
  const repetidasSemAcaoIds = useMemo(() => {
    const semAcao = (f) => (
      f.status === 'RECEBIDA'
      && !Number(f.ctes_auditados || 0)
      && !f.partida && !f.lancamento_financeiro && !f.data_pagamento && !Number(f.valor_pago || 0)
      && !f.confirmacao_transportador_status
      && !f.ocorrencia_texto
      && !f.auditoria_considerar_menor
    );
    const grupos = new Map();
    state.faturas.forEach((f) => {
      const info = repetidasPorId.get(f.id);
      if (!info) return;
      grupos.set(info.chave, [...(grupos.get(info.chave) || []), f]);
    });
    const ids = new Set();
    grupos.forEach((copias) => {
      const sem = copias.filter(semAcao);
      if (!sem.length) return;
      if (sem.length === copias.length) {
        const maisAntiga = [...copias].sort((a, b) => String(a.created_at || a.id).localeCompare(String(b.created_at || b.id)))[0];
        sem.filter((f) => f.id !== maisAntiga.id).forEach((f) => ids.add(f.id));
      } else {
        sem.forEach((f) => ids.add(f.id));
      }
    });
    return ids;
  }, [state.faturas, repetidasPorId]);
  const resumoCards = useMemo(() => ({
    repetidasSemAcao: faturasEscopo.filter((fatura) => repetidasSemAcaoIds.has(fatura.id)).length,
    repetidas: faturasEscopo.filter((fatura) => repetidasPorId.has(fatura.id)).length,
    vencidas: faturasEscopo.filter((fatura) => faixaVencimento(fatura) === 'VENCIDA').length,
    aVencer: faturasEscopo.filter((fatura) => {
      const dias = diasAte(fatura.data_vencimento);
      return dias != null && dias >= 0 && dias <= 7 && !ENCERRADOS.has(fatura.status);
    }).length,
    novas: faturasEscopo.filter((fatura) => fatura.status === 'RECEBIDA').length,
    enviadas: faturasEscopo.filter((fatura) => fatura.status === 'ENVIADA_AO_FINANCEIRO').length,
    lancadas: faturasEscopo.filter((fatura) => ['PARTIDA_LANCADA', 'LANCADA_FINANCEIRO'].includes(situacaoPagamentoFatura(fatura))).length,
    pagas: faturasEscopo.filter((fatura) => ['PAGO', 'PAGO_DIVERGENTE'].includes(situacaoPagamentoFatura(fatura))).length,
    pagasDivergentes: faturasEscopo.filter((fatura) => situacaoPagamentoFatura(fatura) === 'PAGO_DIVERGENTE').length,
  }), [faturasEscopo, repetidasPorId, repetidasSemAcaoIds]);
  // Alerta fixo com as faturas DO PROPRIO auditor (independe da visao escolhida).
  const alertaPrazo = useMemo(() => {
    const meuEmail = String(sessao?.email || '').trim().toLowerCase();
    const meuNome = String(sessao?.nome || '').trim().toLowerCase();
    const minhas = state.faturas.filter((fatura) => {
      const email = String(fatura.auditor_email || '').trim().toLowerCase();
      const nome = String(fatura.auditor_nome || '').trim().toLowerCase();
      return (!!meuEmail && email === meuEmail) || (!!meuNome && nome === meuNome);
    });
    const soma = (lista) => lista.reduce((acc, item) => acc + Number(item.valor_fatura || 0), 0);
    const aVencer = minhas.filter(ehAVencerNaoPaga);
    const vencidas = minhas.filter(ehVencidaNaoPaga);
    return { aVencer, vencidas, valorAVencer: soma(aVencer), valorVencidas: soma(vencidas) };
  }, [state.faturas, sessao?.email, sessao?.nome]);
  // Resumo do gestor: o mesmo alerta, agrupado por auditor (todas as faturas).
  const ehGestorAlerta = usuarioEhGestorAuditoria(sessao);

  // Predicados nomeados (um por filtro) em vez de um && gigante: assim da pra
  // montar as opcoes de cada select considerando os OUTROS filtros ja
  // aplicados (estilo planilha) - ex.: se ja filtrou por Status, o select de
  // Auditor so mostra auditores que aparecem nas faturas daquele status.
  const predicadosFatura = {
    busca: (fatura) => {
      if (!filtro) return true;
      const texto = `${fatura.numero_fatura} ${fatura.transportadora} ${fatura.auditor_nome}`.toLowerCase();
      // Varias palavras (ex.: "328 dex"): todas precisam aparecer, em qualquer ordem.
      return filtro.toLowerCase().split(/\s+/).filter(Boolean).every((parte) => texto.includes(parte));
    },
    lote: (fatura) => !numerosFaturasLoteSet.size || numerosFaturasLoteSet.has(numeroFaturaComparavel(fatura.numero_fatura)),
    origem: (fatura) => {
      if (!origemFiltroFatura) return true;
      const origemResumo = resumoOrigensFaturas.get(fatura.id);
      const textoOrigens = (origemResumo?.origens || []).map((item) => item.origem).join(' ').toLowerCase();
      return textoOrigens.includes(origemFiltroFatura.toLowerCase());
    },
    status: (fatura) => !status || fatura.status === status,
    canal: (fatura) => !canalFiltro || fatura.canal === canalFiltro,
    auditor: (fatura) => !auditorFiltro || fatura.auditor_nome === auditorFiltro,
    transportadora: (fatura) => !transportadoraFiltroFatura || fatura.transportadora === transportadoraFiltroFatura,
    somenteAuditadas: (fatura) => !somenteAuditadas || (somenteAuditadas === 'completa' ? faturaTotalmenteAuditada(fatura, entregaDe(fatura)) : !faturaTotalmenteAuditada(fatura, entregaDe(fatura))),
    desconto: (fatura) => {
      if (!filtroDesconto) return true;
      const ent = entregaDe(fatura);
      if (!ent) return false; // so valor exato (faturas ja verificadas)
      const semDesconto = descontoConformeEscolha(ent.maior, ent.menor, faturaConsideraMenor(fatura)) <= TOLERANCIA_DESCONTO_PENDENTE;
      return filtroDesconto === 'zero' ? semDesconto : !semDesconto;
    },
    // Só passa quem já teve a entrega verificada (botão "Verificar entregas").
    entrega: (fatura) => {
      if (!filtroEntregaFatura) return true;
      const ent = entregaDe(fatura);
      if (!ent || !ent.total || ent.pendentes == null) return false;
      return filtroEntregaFatura === 'entregue' ? ent.pendentes === 0 : ent.pendentes > 0;
    },
    competencia: (fatura) => !competenciaFiltro || (fatura.data_emissao || '').slice(0, 7) === competenciaFiltro,
    periodoInicio: (fatura) => !periodoInicio || ((fatura.data_emissao || '').slice(0, 10) >= periodoInicio),
    periodoFim: (fatura) => !periodoFim || ((fatura.data_emissao || '').slice(0, 10) <= periodoFim),
    vencimentoInicio: (fatura) => !vencimentoInicio || ((fatura.data_vencimento || '').slice(0, 10) >= vencimentoInicio),
    vencimentoFim: (fatura) => !vencimentoFim || ((fatura.data_vencimento || '').slice(0, 10) <= vencimentoFim),
    pagamento: (fatura) => !filtroPagamento || situacaoPagamentoFatura(fatura) === filtroPagamento,
    visao: dentroVisaoFatura,
    rapido: dentroFiltroRapido,
  };
  const passaFiltros = (fatura, ignorar = []) => {
    const ignorados = new Set(Array.isArray(ignorar) ? ignorar : [ignorar]);
    return Object.entries(predicadosFatura)
      .every(([chave, predicado]) => ignorados.has(chave) || predicado(fatura));
  };

  const lista = state.faturas
    .filter((fatura) => passaFiltros(fatura))
    // Vencimento do menor pro maior - fatura sem vencimento vai pro final.
    .sort((a, b) => {
      // No filtro "Repetidas", as copias da mesma fatura ficam juntas.
      if (filtroRapido === 'repetidas' || filtroRapido === 'repetidas_sem_acao') {
        const porGrupo = String(repetidasPorId.get(a.id)?.chave || '').localeCompare(String(repetidasPorId.get(b.id)?.chave || ''));
        if (porGrupo) return porGrupo;
        return String(a.created_at || '').localeCompare(String(b.created_at || ''));
      }
      if (!a.data_vencimento && !b.data_vencimento) return 0;
      if (!a.data_vencimento) return 1;
      if (!b.data_vencimento) return -1;
      return a.data_vencimento.localeCompare(b.data_vencimento);
    });

  // Faturas alvo da verificação de entrega: as que passam nos demais filtros
  // Ignora os dois filtros que dependem do proprio resumo. Se o filtro de
  // desconto eliminasse as ainda nao calculadas, nao sobraria nenhuma fatura
  // para o botao verificar (nem para o preenchimento automatico) calcular.
  const faturasParaVerificarEntrega = state.faturas.filter((fatura) => passaFiltros(fatura, ['entrega', 'desconto']));
  const faltamVerificarEntrega = faturasParaVerificarEntrega.filter((fatura) => !entregaDe(fatura));
  const verificarEntregas = async () => {
    const alvo = faltamVerificarEntrega;
    if (!alvo.length || verificandoEntregas) return;
    setVerificandoEntregas(true);
    setErroEntregas('');
    try {
      const TAM = 25;
      for (let i = 0; i < alvo.length; i += TAM) {
        setProgressoEntregas({ carregados: i, total: alvo.length });
        const lote = alvo.slice(i, i + TAM);
        const carimbos = new Map(lote.map((item) => [item.id, item.updated_at || '']));
        const parte = await resumirFaturasExato(lote.map((item) => item.id));
        parte.forEach((ent, id) => parte.set(id, { ...ent, stamp: carimbos.get(id) }));
        setEntregaFaturas((atual) => new Map([...atual, ...parte]));
      }
    } catch (error) {
      setErroEntregas(`Erro ao verificar entregas: ${error.message || error}`);
    } finally {
      setVerificandoEntregas(false);
      setProgressoEntregas(null);
    }
  };

  // Atualiza a lista com o que entrou na base: descarta o resumo de entrega ja
  // calculado (o preenchimento automatico refaz a pagina atual) e reaplica a
  // baixa nas faturas com pagamento/partida compensado ja gravado.
  const [atualizandoListaEP, setAtualizandoListaEP] = useState(false);
  const [msgListaEP, setMsgListaEP] = useState('');
  const atualizarEntregasEPartidas = async () => {
    if (atualizandoListaEP) return;
    setAtualizandoListaEP(true);
    setMsgListaEP('');
    setErroEntregas('');
    try {
      const extras = await carregarPlataformaAuditoriaFinanceiro();
      let next = { ...state, ...extras };
      const reaplicado = await reaplicarPagamentosNasFaturas(next, sessao?.nome || sessao?.email || 'Usuario local');
      next = reaplicado.state;
      entregaEmAndamentoRef.current = new Set();
      setEntregaFaturas(new Map());
      onState(next);
      setMsgListaEP(`Entregas recarregadas · ${reaplicado.lidos} pagamento(s) lido(s) · ${reaplicado.pagas} fatura(s) baixada(s) · ${reaplicado.lancadas} lancamento(s) atualizado(s).`);
    } catch (error) {
      setErroEntregas(`Erro ao atualizar entregas e partidas: ${error.message || error}`);
    } finally {
      setAtualizandoListaEP(false);
    }
  };

  const canaisDisponiveis = [...new Set(
    state.faturas.filter((fatura) => passaFiltros(fatura, 'canal')).map((item) => item.canal).filter(Boolean)
  )].sort();
  const transportadorasDisponiveis = [...new Set(
    state.faturas.filter((fatura) => passaFiltros(fatura, 'transportadora')).map((item) => item.transportadora).filter(Boolean)
  )].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const auditoresDisponiveis = [...new Set(
    state.faturas.filter((fatura) => passaFiltros(fatura, 'auditor')).map((item) => item.auditor_nome).filter(Boolean)
  )].sort();
  // Competencia = mes/ano da emissao (nao existe campo proprio na fatura).
  const competenciasDisponiveis = [...new Set(
    state.faturas.filter((fatura) => passaFiltros(fatura, 'competencia')).map((item) => (item.data_emissao || '').slice(0, 7)).filter(Boolean)
  )].sort().reverse();

  // Renderizar milhares de linhas de tabela de uma vez e' o que deixa a tela
  // lenta pra abrir/fechar uma fatura (o React precisa desmontar/remontar
  // tudo isso a cada troca) - pagina no cliente pra manter o DOM leve.
  const totalPaginasFaturas = Math.max(1, Math.ceil(lista.length / TAM_PAGINA_FATURAS));
  const paginaFaturasAtual = Math.min(paginaFaturas, totalPaginasFaturas);
  const listaPaginada = lista.slice(
    (paginaFaturasAtual - 1) * TAM_PAGINA_FATURAS,
    paginaFaturasAtual * TAM_PAGINA_FATURAS,
  );
  const chaveFiltrosFaturas = [
    filtro, status, canalFiltro, auditorFiltro, transportadoraFiltroFatura, filtroPagamento, origemFiltroFatura, somenteAuditadas,
    filtroDesconto, filtroEntregaFatura,
    competenciaFiltro, periodoInicio, periodoFim, vencimentoInicio, vencimentoFim,
    filtroFaturasLote, visaoFatura, filtroRapido,
  ].join('|');
  useEffect(() => {
    setPaginaFaturas(1);
  }, [chaveFiltrosFaturas]);

  // Preenche sozinho a coluna Entrega das faturas da pagina atual (sem precisar
  // abrir cada uma). O botao "Verificar entregas" cobre o resto da lista filtrada.
  const entregaEmAndamentoRef = useRef(new Set());
  const basePaginaResumo = (filtroDesconto || filtroEntregaFatura)
    ? faturasParaVerificarEntrega.slice(
      (paginaFaturasAtual - 1) * TAM_PAGINA_FATURAS,
      paginaFaturasAtual * TAM_PAGINA_FATURAS,
    )
    : listaPaginada;
  const idsPendentesEntrega = basePaginaResumo.filter((item) => !entregaDe(item)).map((item) => item.id).join('|');
  useEffect(() => {
    if (!mostrarFaturas || !idsPendentesEntrega) return undefined;
    const pendentes = idsPendentesEntrega.split('|').filter((id) => !entregaEmAndamentoRef.current.has(id));
    if (!pendentes.length) return undefined;
    const carimbos = new Map(state.faturas.map((item) => [item.id, item.updated_at || '']));
    pendentes.forEach((id) => entregaEmAndamentoRef.current.add(id));
    let ativo = true;
    (async () => {
      const TAM = 20;
      for (let i = 0; i < pendentes.length && ativo; i += TAM) {
        const lote = pendentes.slice(i, i + TAM);
        try {
          const parte = await resumirFaturasExato(lote);
          parte.forEach((ent, id) => parte.set(id, { ...ent, stamp: carimbos.get(id) ?? '' }));
          if (ativo) setEntregaFaturas((atual) => new Map([...atual, ...parte]));
        } catch {
          // Falha aqui so deixa "…" na coluna; o botao Verificar entregas tenta de novo.
        } finally {
          lote.forEach((id) => entregaEmAndamentoRef.current.delete(id));
        }
      }
      pendentes.forEach((id) => entregaEmAndamentoRef.current.delete(id));
    })();
    return () => { ativo = false; };
  }, [mostrarFaturas, idsPendentesEntrega]);

  // Ao fechar uma fatura aberta, descarta o resumo dela: recalculo, saldo autorizado
  // ou tracking feitos la dentro precisam aparecer na lista.
  const abertaAnteriorRef = useRef(null);
  useEffect(() => {
    if (aberta) { abertaAnteriorRef.current = aberta.id; return; }
    const id = abertaAnteriorRef.current;
    abertaAnteriorRef.current = null;
    if (id) setEntregaFaturas((atual) => { const prox = new Map(atual); prox.delete(id); return prox; });
  }, [aberta]);

  const resultadoCtesAvulsosFiltrado = useMemo(() => resultadoCtesAvulsos.filter((row) => {
    const calculado = Number(row.valor_calculado || 0) > 0;
    const ok = calculado && dentroDaToleranciaAuditoria(row.diferenca, toleranciaAuditoria);
    const divergente = calculado && !ok;
    if (filtroAuditoriaAvulsa === 'divergentes') return divergente;
    if (filtroAuditoriaAvulsa === 'ok') return ok;
    if (filtroAuditoriaAvulsa === 'sem_calculo') return !calculado;
    if (filtroAuditoriaAvulsa === 'devolucao') return Boolean(row.detalhes_calculo?.calculo_devolucao_invertida);
    if (filtroAuditoriaAvulsa === 'peso_alt') {
      return Array.isArray(row.detalhes_calculo?.comparativo_pesos)
        && row.detalhes_calculo.comparativo_pesos.some((alt) => pesoAlternativoAuditoriaAvulsa(alt) > 0);
    }
    return true;
  }), [resultadoCtesAvulsos, filtroAuditoriaAvulsa, toleranciaAuditoria]);

  useEffect(() => {
    if (!mostrarFaturas || !listaPaginada.length) {
      setResumoOrigensFaturas(new Map());
      return;
    }
    let ativo = true;
    const ids = listaPaginada.map((item) => item.id);
    buscarResumoOrigensFaturas(ids)
      .then((mapa) => {
        if (ativo) setResumoOrigensFaturas(mapa);
      })
      .catch(() => {
        if (ativo) setResumoOrigensFaturas(new Map());
      });
    return () => {
      ativo = false;
    };
  }, [mostrarFaturas, listaPaginada.map((item) => item.id).join('|')]);

  const resumoAuditoriaAvulsa = useMemo(() => {
    const resumo = resultadoCtesAvulsos.reduce((acc, row) => {
    const calculado = Number(row.valor_calculado || 0) > 0;
    const diferenca = Number(row.diferenca || 0);
    const ok = calculado && dentroDaToleranciaAuditoria(diferenca, toleranciaAuditoria);
    acc.total += 1;
    acc.pago += Number(row.valor_cte || 0);
    acc.amd += Number(row.valor_calculado || 0);
    if (calculado) acc.calculados += 1;
    if (ok) acc.ok += 1;
    if (calculado && !ok) acc.divergentes += 1;
    if (!calculado) acc.semCalculo += 1;
    if (calculado && !ok && diferenca > 0) acc.cobrancaAcima += diferenca;
    if (calculado && !ok && diferenca < 0) acc.cobrancaAbaixo += Math.abs(diferenca);
    return acc;
    }, {
    total: 0,
    calculados: 0,
    ok: 0,
    divergentes: 0,
    semCalculo: 0,
    pago: 0,
    amd: 0,
    cobrancaAcima: 0,
    cobrancaAbaixo: 0,
    totalDescontar: 0,
    });
    return {
      ...resumo,
      totalDescontar: Math.max(resumo.cobrancaAcima - resumo.cobrancaAbaixo, 0),
    };
  }, [resultadoCtesAvulsos, toleranciaAuditoria]);

  const localizarFaturasPorChaves = async (chaves = [], numeros = []) => {
    const alvo = new Set(chaves.map(normalizarChaveCte).filter(Boolean));
    const numerosAlvo = new Set(numeros.map((item) => String(item || '').replace(/\D/g, '')).filter(Boolean));
    if (!alvo.size && !numerosAlvo.size) return [];

    const detalhesAlvo = await buscarDetalhesFaturasPorCtesSupabase({
      chaves: Array.from(alvo),
      numeros: Array.from(numerosAlvo),
    }).catch(() => []);
    const faturaIds = [...new Set((detalhesAlvo || []).map((item) => item.fatura_id).filter(Boolean))];
    if (!faturaIds.length) return [];

    const faturasAfetadas = [];
    for (const faturaId of faturaIds) {
      const fatura = state.faturas.find((item) => item.id === faturaId);
      if (!fatura) continue;
      let detalhes = state.detalhes?.[faturaId] || [];
      if (!detalhes.length) {
        try {
          detalhes = await carregarDetalhesFaturaSupabase(faturaId);
        } catch {
          detalhes = detalhesAlvo.filter((item) => item.fatura_id === faturaId);
        }
      }
      faturasAfetadas.push({ fatura, detalhes });
    }
    return faturasAfetadas;
  };

  const salvarAuditoriaAvulsa = async (registrosParam = resultadoCtesAvulsos) => {
    // Tira o saldo autorizado da exibicao antes de gravar: no banco fica o
    // calculo puro do motor, senao a reauditoria da fatura contaria em dobro.
    const registros = (registrosParam || []).filter((row) => row?.chave_cte || row?.numero_cte).map(removerSaldoDaLinhaAvulsa);
    if (!registros.length) {
      setMensagemImportacao('Nenhum CT-e calculado para salvar.');
      return;
    }
    setAuditandoCtesAvulsos(true);
    setProgressoCtesAvulsos(null);
    try {
      const competenciaRef = registros.find((r) => r.competencia)?.competencia || new Date().toISOString().slice(0, 7);
      await salvarRecorteCarregadoAuditoria({ competencia: competenciaRef, registros, onProgress: setProgressoCtesAvulsos });

      const faturasAfetadas = await localizarFaturasPorChaves(registros.map((row) => row.chave_cte), registros.map((row) => row.numero_cte));
      let atualizado = state;
      for (let i = 0; i < faturasAfetadas.length; i += 1) {
        const { fatura, detalhes } = faturasAfetadas[i];
        setProgressoCtesAvulsos({ etapa: 'atualizando_faturas', carregados: i + 1, total: faturasAfetadas.length });
        const faturaAtual = atualizado.faturas.find((item) => item.id === fatura.id) || fatura;
        atualizado = await reauditarFatura(atualizado, faturaAtual, detalhes, sessao?.nome || sessao?.email || 'Usuario local');
      }
      if (faturasAfetadas.length) onState(atualizado);
      setResultadoCtesAvulsosSalvos(true);
      setMensagemImportacao(`Auditoria salva: ${registros.length} CT-e(s) gravado(s)${faturasAfetadas.length ? ` e ${faturasAfetadas.length} fatura(s) atualizada(s).` : '.'}`);
    } catch (error) {
      setMensagemImportacao(`Erro ao salvar auditoria avulsa: ${error.message}`);
    } finally {
      setAuditandoCtesAvulsos(false);
      setProgressoCtesAvulsos(null);
    }
  };

  const registrarDevolutivaJornadaAvulsa = async () => {
    const config = RESULTADOS_RETORNO_TRANSPORTADORA[devolutivaJornadaForm.resultado];
    const registros = resultadoCtesAvulsosFiltrado.filter((row) => row?.chave_cte);
    if (!config || !registros.length) return;
    setDevolutivaJornadaSalvando(true);
    try {
      const usuario = carregarSessao();
      for (const row of registros) {
        const divergencia = Math.abs(Number(row.diferenca ?? ((Number(row.valor_cte || 0)) - (Number(row.valor_calculado || 0)))));
        await atualizarStatusJornada({
          chaveCte: row.chave_cte,
          statusOperacional: config.statusOperacional,
          statusFinanceiro: config.statusFinanceiro || undefined,
          // Sempre usa a divergência do próprio CT-e — não dá pra digitar um
          // valor único quando a lista tem CT-es com valores diferentes.
          valorAcordado: config.pedeValor ? divergencia : undefined,
          observacao: devolutivaJornadaForm.observacao || `Retorno em lote (auditoria por chave/lista): ${config.label}`,
          usuario,
        });
      }
      const mapaAtualizado = await buscarJornadaPorIdentificadores(registros.flatMap((r) => [r.chave_cte, r.numero_cte]).filter(Boolean));
      setJornadaPorChaveAvulsa(mapaAtualizado);
      setDevolutivaJornadaForm({ resultado: 'concordou_desconto', observacao: '' });
      setDevolutivaJornadaAberta(false);
      setMensagemImportacao(`Jornada atualizada: ${config.label} (${registros.length} CT-e(s)).`);
    } catch (error) {
      setMensagemImportacao(`Erro ao registrar devolutiva: ${error.message}`);
    } finally {
      setDevolutivaJornadaSalvando(false);
    }
  };

  // Recarrega as faturas do banco — necessario pra ver mudancas que
  // aconteceram fora desta sessao (ex.: transportador confirmou pelo laudo,
  // outro auditor mexeu numa fatura) sem precisar dar F5 na pagina inteira.
  const atualizarFaturas = async () => {
    setAtualizandoFaturas(true);
    try {
      const atualizado = await carregarPlataformaAuditoria();
      onState({
        ...atualizado,
        protocolos: state.protocolos?.length ? state.protocolos : atualizado.protocolos,
        solicitacaoHistorico: state.solicitacaoHistorico?.length ? state.solicitacaoHistorico : atualizado.solicitacaoHistorico,
        pagamentos: state.pagamentos?.length ? state.pagamentos : atualizado.pagamentos,
      });
      setMensagemImportacao('Faturas atualizadas.');
    } catch (error) {
      setMensagemImportacao(`Erro ao atualizar faturas: ${error.message}`);
    } finally {
      setAtualizandoFaturas(false);
    }
  };

  const detectarCanais = async () => {
    setDetectandoCanais(true);
    setProgressoCanais(null);
    try {
      const { state: next, atualizadas } = await detectarCanaisFaturas(state, setProgressoCanais);
      onState(next);
      setMensagemImportacao(`Canal detectado para ${atualizadas.toLocaleString('pt-BR')} fatura(s).`);
    } catch (error) {
      setMensagemImportacao(`Erro ao detectar canais: ${error.message}`);
    } finally {
      setDetectandoCanais(false);
      setProgressoCanais(null);
    }
  };

  const numeroSeguro = (valor) => {
    const n = Number(valor);
    return Number.isFinite(n) ? n : 0;
  };

  const primeiroValor = (obj, campos) => {
    for (const campo of campos) {
      if (obj?.[campo] !== undefined && obj?.[campo] !== null && obj?.[campo] !== '') return obj[campo];
    }
    return null;
  };

  const chaveResultadoAuditoria = (row = {}) => (
    String(row.chave_cte || row.chaveCte || row.chave || '').replace(/\D/g, '')
    || String(row.numero_cte || row.numeroCte || row.cte || row.nro_cte || '').replace(/\D/g, '')
  );

  const linhaConsultaCteAvulso = (cte = {}, resultadoSalvo = null) => {
    const valorCte = numeroSeguro(primeiroValor(cte, ['valor_cte', 'valorCte', 'valor_frete', 'frete']));
    const valorVerum = numeroSeguro(primeiroValor(cte, [
      'valor_calculado',
      'valorCalculado',
      'frete_calculado',
      'freteCalculado',
      'valor_tabela',
      'valorTabela',
      'valor_simulado',
      'valorSimulado',
    ]));
    const peso = numeroSeguro(primeiroValor(cte, ['peso', 'peso_final', 'pesoFinal', 'peso_declarado', 'pesoDeclarado']));
    const base = {
      competencia: String(primeiroValor(cte, ['competencia', 'mes_competencia']) || '').slice(0, 7),
      data_emissao: primeiroValor(cte, ['data_emissao', 'emissao', 'dataEmissao']),
      chave_cte: primeiroValor(cte, ['chave_cte', 'chaveCte', 'chave']),
      numero_cte: primeiroValor(cte, ['numero_cte', 'numeroCte', 'cte', 'nro_cte']),
      transportadora: primeiroValor(cte, ['transportadora', 'nome_transportadora', 'transportadora_realizada', 'transportador']),
      cidade_origem: primeiroValor(cte, ['cidade_origem', 'cidadeOrigem', 'origem']),
      uf_origem: String(primeiroValor(cte, ['uf_origem', 'ufOrigem']) || '').toUpperCase(),
      cidade_destino: primeiroValor(cte, ['cidade_destino', 'cidadeDestino', 'destino']),
      uf_destino: String(primeiroValor(cte, ['uf_destino', 'ufDestino']) || '').toUpperCase(),
      canal: primeiroValor(cte, ['canal', 'canal_original']),
      peso,
      peso_declarado: numeroSeguro(primeiroValor(cte, ['peso_declarado', 'pesoDeclarado', 'peso'])),
      peso_cubado: numeroSeguro(primeiroValor(cte, ['peso_cubado', 'pesoCubado'])),
      cubagem: numeroSeguro(primeiroValor(cte, ['cubagem', 'cubagem_total', 'cubagemTotal'])),
      qtd_volumes: numeroSeguro(primeiroValor(cte, ['qtd_volumes', 'qtdVolumes', 'volumes'])),
      valor_nf: numeroSeguro(primeiroValor(cte, ['valor_nf', 'valorNF', 'nf_venda', 'valor_nota'])),
      valor_cte: valorCte,
      valor_calculado_verum: valorVerum,
      diferenca_verum: valorVerum > 0 ? valorCte - valorVerum : 0,
      valor_calculado: valorVerum,
      diferenca: valorVerum > 0 ? valorCte - valorVerum : 0,
      status_calculo: 'CONSULTADO',
      status_auditoria: valorVerum > 0 ? 'VERUM' : 'PENDENTE',
      motivo_sem_calculo: valorVerum > 0
        ? 'CT-e carregado com c�lculo Verum. Clique em Auditar CT-es para calcular AMD.'
        : 'CT-e carregado. Clique em Auditar CT-es para calcular AMD.',
      tracking_status: 'NAO_CONSULTADO',
      detalhes_calculo: null,
    };
    if (!resultadoSalvo) return base;
    const amdSalvo = numeroSeguro(resultadoSalvo.valor_calculado);
    const verumSalvo = numeroSeguro(resultadoSalvo.valor_calculado_verum);
    const verumFinal = verumSalvo > 0 ? verumSalvo : valorVerum;
    return {
      ...base,
      ...resultadoSalvo,
      valor_cte: numeroSeguro(resultadoSalvo.valor_cte) || valorCte,
      valor_calculado_verum: verumFinal,
      diferenca_verum: verumFinal > 0 ? (numeroSeguro(resultadoSalvo.valor_cte) || valorCte) - verumFinal : 0,
      valor_calculado: amdSalvo > 0 ? amdSalvo : verumFinal,
      diferenca: amdSalvo > 0
        ? numeroSeguro(resultadoSalvo.diferenca)
        : (verumFinal > 0 ? (numeroSeguro(resultadoSalvo.valor_cte) || valorCte) - verumFinal : 0),
      status_auditoria: amdSalvo > 0 ? resultadoSalvo.status_auditoria : (verumFinal > 0 ? 'VERUM' : 'PENDENTE'),
      motivo_sem_calculo: amdSalvo > 0
        ? resultadoSalvo.motivo_sem_calculo
        : 'CT-e carregado com c�lculo Verum. Clique em Auditar CT-es para calcular AMD.',
    };
  };

  const consultarCtesAvulsos = async () => {
    const ids = extrairIdentificadoresCte(buscaCtesAvulsa);
    if (!ids.length) {
      setMensagemImportacao('Cole uma chave de CT-e ou uma lista de CT-es para consultar.');
      return;
    }
    // Consulta e so leitura e ja busca em lotes de 200: nao ha teto aqui.
    setAuditandoCtesAvulsos(true);
    setProgressoCtesAvulsos(null);
    setResultadoCtesAvulsos([]);
    setResultadoCtesAvulsosSalvos(false);
    setCteAvulsoExpandido(null);
    try {
      setMensagemImportacao('Consultando CT-es e auditorias salvas...');
      const [base, salvos] = await Promise.all([
        buscarCtesPorIdentificadores(ids, setProgressoCtesAvulsos),
        buscarResultadosAuditoriaPorIdentificadores(ids, setProgressoCtesAvulsos).catch(() => []),
      ]);
      const salvosPorChave = new Map((salvos || []).map((row) => [chaveResultadoAuditoria(row), row]));
      const linhasBase = (base.ctes || []).map((cte) => linhaConsultaCteAvulso(cte, salvosPorChave.get(chaveResultadoAuditoria(cte))));
      const linhas = await enriquecerCtesComFaturas(linhasBase);
      setResultadoCtesAvulsos(linhas);
      setResultadoCtesAvulsosSalvos(linhas.some((row) => Number(row.valor_calculado || 0) > 0 && row.detalhes_calculo));
      setMensagemImportacao(
        `Consulta concluida: ${base.encontrados} CT-e(s) encontrado(s)${base.naoEncontrados ? `, ${base.naoEncontrados} nao encontrado(s)` : ''}. `
        + 'Clique em Auditar CT-es para recalcular AMD quando necessario.',
      );
    } catch (error) {
      setMensagemImportacao(`Erro ao consultar CT-es: ${error.message}`);
    } finally {
      setAuditandoCtesAvulsos(false);
      setProgressoCtesAvulsos(null);
    }
  };

  // Telemetria (modulo Consumo do Sistema): mede rede/CPU/RAM de cada auditoria avulsa.
  const auditarCtesAvulsos = () => medirProcesso('AUDITORIA_CTE_AVULSA', 'Auditar CT-es avulsos', () => auditarCtesAvulsosInterno(), {
    itens: extrairIdentificadoresCte(buscaCtesAvulsa).length,
  });
  const auditarCtesAvulsosInterno = async () => {
    const ids = extrairIdentificadoresCte(buscaCtesAvulsa);
    if (!ids.length) {
      setMensagemImportacao('Cole uma chave de CT-e ou uma lista de CT-es para auditar.');
      return;
    }
    // Listas grandes rodam em blocos de AUDITORIA_MAX_CTES_EXECUCAO, em
    // sequencia e com pausa entre blocos (processarEmBlocosLimitados).
    setAuditandoCtesAvulsos(true);
    setProgressoCtesAvulsos(null);
    setResultadoCtesAvulsos([]);
    setResultadoCtesAvulsosSalvos(false);
    setCteAvulsoExpandido(null);
    setMensagemImportacao('');
    try {
      const valorNfOverridePorChave = {};
      const trackingOverridePorChave = {};
      const reentregaPorChave = {};
      resultadoCtesAvulsos.forEach((row) => {
        const chave = chaveResultadoAuditoria(row);
        if (!chave) return;
        if (Number(row.valor_nf || 0) > 0) valorNfOverridePorChave[chave] = Number(row.valor_nf || 0);
        if (row.tracking_manual_nf) {
          trackingOverridePorChave[chave] = {
            chaveNfe: row.chave_nf_manual || row.chave_nfe_manual || '',
            valorNF: Number(row.valor_nf || 0),
            peso: Number(row.peso || 0),
            pesoDeclarado: Number(row.peso_declarado || row.peso || 0),
            cubagemFinal: Number(row.cubagem || 0),
            qtdVolumes: Number(row.qtd_volumes || 0),
            canal: row.canal || '',
            cidadeOrigem: row.cidade_origem || '',
            ufOrigem: row.uf_origem || '',
            cidadeDestino: row.cidade_destino || '',
            ufDestino: row.uf_destino || '',
            ibgeOrigem: row.ibge_origem || '',
            ibgeDestino: row.ibge_destino || '',
          };
        }
        if (row.reentrega_manual) reentregaPorChave[chave] = true;
      });
      const { registros, encontrados, naoEncontrados } = await processarEmBlocosLimitados(ids, processarCtesPorChave, setProgressoCtesAvulsos, {
        ignorarCubagem: usarPesoCteAvulso,
        percentualContingenciaPeso: percentualContingenciaAvulso,
        apenasDadosCompletos: apenasDadosCompletosAvulso,
        valorNfOverridePorChave,
        trackingOverridePorChave,
        reentregaPorChave,
      });
      const registrosComFaturas = await enriquecerCtesComFaturas(registros);
      setResultadoCtesAvulsos(registrosComFaturas);
      if (registros.length) {
        await salvarAuditoriaAvulsa(registros);
      } else {
        setMensagemImportacao(`Auditoria avulsa concluida: ${encontrados} CT-e(s) encontrado(s)${naoEncontrados ? `, ${naoEncontrados} nao encontrado(s)` : ''}. Nenhum registro foi gravado.`);
      }
    } catch (error) {
      setMensagemImportacao(`Erro na auditoria avulsa: ${error.message}`);
    } finally {
      setAuditandoCtesAvulsos(false);
      setProgressoCtesAvulsos(null);
    }
  };

  const atualizarCteAvulsoManual = (row, patch) => {
    const chave = chaveResultadoAuditoria(row);
    setResultadoCtesAvulsos((atuais) => atuais.map((item) => (
      chaveResultadoAuditoria(item) === chave ? { ...item, ...patch } : item
    )));
    setResultadoCtesAvulsosSalvos(false);
  };

  const buscarNfManualTrackingAvulso = async (row) => {
    const chaveNf = String(row.chave_nf_manual || row.chave_nfe_manual || '').replace(/\D/g, '');
    if (!chaveNf) {
      setMensagemImportacao('Informe a chave da NF para buscar no Tracking.');
      return;
    }
    setAuditandoCtesAvulsos(true);
    try {
      const tracking = await buscarTrackingPorChaveNfeManual(chaveNf);
      if (!tracking) {
        setMensagemImportacao('NF nao encontrada no Tracking. Confira a chave/numero informado.');
        return;
      }
      atualizarCteAvulsoManual(row, {
        chave_nf_manual: chaveNf,
        chave_nfe_manual: chaveNf,
        valor_nf: Number(tracking.valorNF || row.valor_nf || 0),
        peso: Number(tracking.peso || tracking.pesoDeclarado || row.peso || 0),
        peso_declarado: Number(tracking.pesoDeclarado || tracking.peso || row.peso_declarado || 0),
        cubagem: Number(tracking.cubagemFinal || tracking.cubagemTotal || row.cubagem || 0),
        qtd_volumes: Number(tracking.qtdVolumes || row.qtd_volumes || 0),
        canal: row.canal || tracking.canal || tracking.canalOriginal || '',
        cidade_origem: row.cidade_origem || tracking.cidadeOrigem || '',
        uf_origem: row.uf_origem || tracking.ufOrigem || '',
        cidade_destino: row.cidade_destino || tracking.cidadeDestino || '',
        uf_destino: row.uf_destino || tracking.ufDestino || '',
        ibge_origem: row.ibge_origem || tracking.ibgeOrigem || '',
        ibge_destino: row.ibge_destino || tracking.ibgeDestino || '',
        tracking_manual_nf: true,
        motivo_sem_calculo: 'NF complementar vinculada manualmente pelo Tracking. Clique em Auditar CT-es para recalcular.',
      });
      setMensagemImportacao('NF localizada no Tracking e vinculada ao CT-e. Clique em Auditar CT-es para recalcular.');
    } catch (error) {
      setMensagemImportacao(`Erro ao buscar NF no Tracking: ${error.message}`);
    } finally {
      setAuditandoCtesAvulsos(false);
    }
  };

  // Recalcula o status AMD de varias faturas selecionadas de uma vez (uso
  // tipico: selecionar todas as faturas de uma mesma transportadora que
  // acabaram de ser importadas, em vez de abrir uma por uma).
  const recalcularLote = async (opcoes = {}) => {
    const corrigirTracking = opcoes?.corrigirTracking === true;
    const todasSelecionadas = state.faturas.filter((item) => selecionadasIds.includes(item.id));
    if (!todasSelecionadas.length) return;
    const faturasSelecionadas = todasSelecionadas.slice(0, AUDITORIA_MAX_FATURAS_LOTE);
    const restantes = todasSelecionadas.length - faturasSelecionadas.length;
    setRecalculandoLote(true);
    setProgressoLote(null);
    setMensagemImportacao(restantes > 0 ? `Auditando as primeiras ${faturasSelecionadas.length} de ${todasSelecionadas.length} faturas selecionadas. As demais ficam selecionadas para o próximo lote.` : '');
    try {
      const detalhesPorFatura = new Map();
      for (let i = 0; i < faturasSelecionadas.length; i += 1) {
        const fatura = faturasSelecionadas[i];
        setProgressoLote({ etapa: 'buscando_ctes', carregados: i + 1, total: faturasSelecionadas.length });
        let detalhes = await carregarDetalhesFaturaSupabase(fatura.id);
        // Fatura importada por DocCob nao traz a chave: acha pela base (numero + CNPJ).
        if (detalhes.some((item) => !item.chave_cte)) {
          detalhes = (await vincularChavesDetalhesPorNumero(fatura, detalhes)).detalhes;
        }
        if (detalhes.length) detalhesPorFatura.set(fatura.id, detalhes);
      }

      const totalCtesLote = [...detalhesPorFatura.values()].flat().filter((item) => item.chave_cte).length;
      if (!totalCtesLote) {
        setMensagemImportacao('Nenhum CT-e encontrado nas faturas selecionadas.');
        return;
      }

      // Processa em blocos pequenos (calcula -> grava -> atualiza as faturas do bloco),
      // para que um travamento/erro no meio nao perca as faturas ja recalculadas.
      const MAX_FATURAS_BLOCO = AUDITORIA_MAX_FATURAS_BLOCO;
      const MAX_CTES_BLOCO = AUDITORIA_MAX_CTES_EXECUCAO;
      const blocos = [];
      let blocoAtual = [];
      let ctesBlocoAtual = 0;
      for (const [faturaId, detalhesFat] of detalhesPorFatura.entries()) {
        const qtd = detalhesFat.filter((item) => item.chave_cte).length;
        if (blocoAtual.length && (blocoAtual.length >= MAX_FATURAS_BLOCO || ctesBlocoAtual + qtd > MAX_CTES_BLOCO)) {
          blocos.push(blocoAtual);
          blocoAtual = [];
          ctesBlocoAtual = 0;
        }
        blocoAtual.push([faturaId, detalhesFat]);
        ctesBlocoAtual += qtd;
      }
      if (blocoAtual.length) blocos.push(blocoAtual);

      let atualizado = state;
      let amdCalculados = 0;
      let corrigidosTracking = 0;
      let iguaisTracking = 0;
      let semTrackingTotal = 0;
      const idsAtualizados = [];
      const faturasComErro = [];
      let falhasSeguidas = 0;
      const nomeFatura = (id) => {
        const f = state.faturas.find((item) => item.id === id);
        return f?.numero_fatura || f?.numero || id;
      };

      for (let indiceBloco = 0; indiceBloco < blocos.length; indiceBloco += 1) {
        const bloco = blocos[indiceBloco];
        if (indiceBloco > 0) await pausaAuditoria();
        const rotuloBloco = `Bloco ${indiceBloco + 1} de ${blocos.length}`;
        const progressoDoBloco = (p) => setProgressoLote({ ...p, bloco: indiceBloco + 1, totalBlocos: blocos.length });
        setMensagemImportacao(`${rotuloBloco}: calculando ${bloco.length} fatura(s)... ${idsAtualizados.length} ja atualizada(s).`);
        try {
          const chavesBloco = bloco.flatMap(([, detalhesFat]) => detalhesFat).map((item) => item.chave_cte).filter(Boolean);
          if (corrigirTracking && chavesBloco.length) {
            const r = await corrigirBaseCtesPeloTracking(chavesBloco, (p) => progressoDoBloco({ etapa: 'corrigindo_tracking', carregados: p.processados, total: p.total }));
            corrigidosTracking += r.corrigidos.length;
            iguaisTracking += r.iguais;
            semTrackingTotal += r.semTracking;
          }
          if (chavesBloco.length) {
            const { registros } = await processarCtesPorChave(chavesBloco, progressoDoBloco, { ignorarCubagem: true });
            if (registros.length) {
              const competenciaRef = registros.find((r) => r.competencia)?.competencia || new Date().toISOString().slice(0, 7);
              await salvarRecorteCarregadoAuditoria({ competencia: competenciaRef, registros });
              amdCalculados += registros.length;
            }
          }
          for (const [faturaId, detalhesFat] of bloco) {
            const faturaObj = atualizado.faturas.find((item) => item.id === faturaId);
            if (!faturaObj) continue;
            try {
              atualizado = await reauditarFatura(atualizado, faturaObj, detalhesFat, sessao?.nome || sessao?.email || 'Usuario local');
              idsAtualizados.push(faturaId);
            } catch (erroFatura) {
              faturasComErro.push(nomeFatura(faturaId));
            }
          }
          falhasSeguidas = 0;
          // Mostra na tela o que ja foi concluido, sem esperar o lote inteiro.
          onState(atualizado);
        } catch (erroBloco) {
          bloco.forEach(([faturaId]) => faturasComErro.push(nomeFatura(faturaId)));
          falhasSeguidas += 1;
          if (falhasSeguidas >= 3) {
            // Provavel problema geral (rede/servidor): para e preserva o que ja foi salvo.
            blocos.slice(indiceBloco + 1).flat().forEach(([faturaId]) => faturasComErro.push(nomeFatura(faturaId)));
            setMensagemImportacao(`Parei apos 3 blocos seguidos com erro (${erroBloco.message}). As ${idsAtualizados.length} fatura(s) ja recalculadas foram salvas; as demais continuam selecionadas.`);
            break;
          }
        }
      }
      onState(atualizado);
      const resumoTracking = corrigirTracking
        ? ` Base corrigida pelo tracking: ${corrigidosTracking} corrigido(s), ${iguaisTracking} ja iguais, ${semTrackingTotal} sem tracking.`
        : '';
      const sufixoErro = faturasComErro.length
        ? ` ${faturasComErro.length} fatura(s) falharam e continuam selecionadas para tentar de novo: ${faturasComErro.join(', ')}.`
        : '';
      if (falhasSeguidas < 3) {
        const sufixoRestantes = restantes > 0 ? ` ${restantes} fatura(s) ainda selecionadas — clique de novo para continuar.` : '';
        setMensagemImportacao(`Recalculo concluido: ${amdCalculados} CT-e(s) com status AMD calculado em ${idsAtualizados.length} fatura(s).${resumoTracking}${sufixoErro}${sufixoRestantes}`);
      }
      // Quem foi atualizado sai da selecao; as que falharam ficam para nova tentativa.
      setSelecionadasIds((atual) => atual.filter((id) => !idsAtualizados.includes(id)));
    } catch (error) {
      setMensagemImportacao(`Erro ao recalcular em lote: ${error.message}`);
    } finally {
      setRecalculandoLote(false);
      setProgressoLote(null);
    }
  };

  // Apaga faturas selecionadas (ex.: importada em duplicidade). Liberado para
  // todos, mas cada exclusao fica registrada (quem, quando, motivo) e a gestao
  // acompanha na aba Faturas.
  const excluirSelecionadas = async () => {
    const alvo = state.faturas.filter((item) => selecionadasIds.includes(item.id));
    if (!alvo.length) return;
    const lista = alvo.slice(0, 8).map((f) => `${f.numero_fatura || f.numero || f.id} - ${f.transportadora || ''}`).join('\n');
    const resumo = alvo.length > 8 ? `${lista}\n... e mais ${alvo.length - 8}` : lista;
    if (!window.confirm(`Apagar ${alvo.length} fatura(s) definitivamente? Os CT-es/detalhes e o historico dela tambem serao removidos. A gestao sera avisada.\n\n${resumo}`)) return;
    const motivo = (window.prompt('Motivo da exclusao (obrigatorio). Ex.: fatura duplicada', 'Fatura duplicada') || '').trim();
    if (!motivo) {
      setMensagemImportacao('Exclusao cancelada: informe o motivo.');
      return;
    }
    setRecalculandoLote(true);
    try {
      const { state: novo, excluidas, erros } = await excluirFaturasAuditoria(state, alvo.map((f) => f.id), {
        usuarioNome: sessao?.nome || sessao?.email || 'Usuario local',
        usuarioEmail: sessao?.email || '',
        motivo,
      });
      onState(novo);
      setVersaoExclusoes((v) => v + 1);
      setSelecionadasIds((atual) => atual.filter((id) => !excluidas.includes(id)));
      const falhas = erros.length ? ` Nao apagadas: ${erros.map((e) => `${e.numero} (${e.motivo})`).join('; ')}.` : '';
      setMensagemImportacao(`${excluidas.length} fatura(s) apagada(s).${falhas}`);
      if (erros.length) window.alert(`${excluidas.length} fatura(s) apagada(s).${falhas}`);
    } catch (error) {
      setMensagemImportacao(`Erro ao apagar faturas: ${error.message}`);
    } finally {
      setRecalculandoLote(false);
    }
  };

  const aplicarTabelaAlternativaAvulsa = async (row, alternativa) => {
    const chaveAlvo = chaveResultadoAuditoria(row);
    if (!chaveAlvo || !alternativa) return;
    const atualizado = montarResultadoComTabelaAuditoria(row, alternativa);
    setResultadoCtesAvulsos((prev) => prev.map((item) => (chaveResultadoAuditoria(item) === chaveAlvo ? atualizado : item)));
    setResultadoCtesAvulsosSalvos(false);
    setAuditandoCtesAvulsos(true);
    try {
      await salvarAuditoriaAvulsa([atualizado]);
      setResultadoCtesAvulsosSalvos(true);
      setMensagemImportacao(`Tabela "${alternativa.variante || 'Principal'}" aplicada e salva no CT-e ${row.numero_cte || row.chave_cte || ''}.`);
    } catch (error) {
      setMensagemImportacao(`Erro ao aplicar tabela no CT-e: ${error.message}`);
    } finally {
      setAuditandoCtesAvulsos(false);
    }
  };

  const aplicarPesoAlternativoAvulso = async (row, alternativa) => {
    const peso = pesoAlternativoAuditoriaAvulsa(alternativa);
    if (!peso) return;
    const chaveAlvo = chaveResultadoAuditoria(row);
    if (!chaveAlvo) return;
    const valorAlternativo = valorCalculadoAlternativaAuditoriaAvulsa(alternativa);
    if (valorAlternativo > 0) {
      const diferencaAlternativa = Number(row.valor_cte || 0) - valorAlternativo;
      const atualizadoImediato = {
        ...row,
        peso,
        valor_calculado: valorAlternativo,
        diferenca: diferencaAlternativa,
        diferenca_abs: Math.abs(diferencaAlternativa),
        percentual_diferenca: valorAlternativo > 0 ? (diferencaAlternativa / valorAlternativo) * 100 : 0,
        detalhes_calculo: {
          ...(row.detalhes_calculo || {}),
          peso_considerado: peso,
          valor_base: alternativa.valor_base ?? row.detalhes_calculo?.valor_base,
          subtotal: alternativa.subtotal ?? row.detalhes_calculo?.subtotal,
          icms: alternativa.icms ?? row.detalhes_calculo?.icms,
          aliquota_icms: alternativa.aliquota_icms ?? row.detalhes_calculo?.aliquota_icms,
          origem_aliquota_icms: alternativa.origem_aliquota_icms || row.detalhes_calculo?.origem_aliquota_icms,
          taxas: alternativa.taxas || row.detalhes_calculo?.taxas,
          componentes_base: alternativa.componentes_base || row.detalhes_calculo?.componentes_base,
          ajuste_peso_aplicado: alternativa.nome || 'Peso alternativo',
          alternativa_peso_aplicada: {
            ...alternativa,
            peso_considerado: peso,
            valor_calculado: valorAlternativo,
            diferenca: diferencaAlternativa,
          },
        },
      };
      setResultadoCtesAvulsos((prev) => prev.map((item) => (chaveResultadoAuditoria(item) === chaveAlvo ? atualizadoImediato : item)));
      setResultadoCtesAvulsosSalvos(false);
    }
    setAuditandoCtesAvulsos(true);
    setProgressoCtesAvulsos({ etapa: 'recalculando_peso', carregados: 0, total: 1 });
    try {
      const { registros } = await processarCtesPorChave([row.chave_cte || row.numero_cte || chaveAlvo], setProgressoCtesAvulsos, {
        ignorarCubagem: true,
        percentualContingenciaPeso: 0,
        apenasDadosCompletos: apenasDadosCompletosAvulso,
        pesosOverridePorChave: { [chaveAlvo]: peso },
      });
      const recalculado = registros?.[0];
      if (!recalculado) throw new Error('Nao foi possivel recalcular este CT-e com o peso escolhido.');
      const atualizado = {
        ...row,
        ...recalculado,
        peso,
        detalhes_calculo: {
          ...(recalculado.detalhes_calculo || {}),
          comparativo_pesos: row.detalhes_calculo?.comparativo_pesos || recalculado.detalhes_calculo?.comparativo_pesos,
          peso_considerado: peso,
          ajuste_peso_aplicado: alternativa.nome || 'Peso alternativo',
          alternativa_peso_aplicada: {
            ...alternativa,
            peso_considerado: peso,
            valor_calculado: recalculado.valor_calculado,
            diferenca: recalculado.diferenca,
          },
        },
      };
      setResultadoCtesAvulsos((prev) => prev.map((item) => (chaveResultadoAuditoria(item) === chaveAlvo ? atualizado : item)));
      setResultadoCtesAvulsosSalvos(false);
      await salvarAuditoriaAvulsa([atualizado]);
      setResultadoCtesAvulsosSalvos(true);
      setMensagemImportacao(`Peso alternativo aplicado e salvo no CT-e ${row.numero_cte || row.chave_cte || ''}: ${numeroFmt(peso, 1)} kg, calculo ${dinheiro(recalculado.valor_calculado)}.`);
    } catch (error) {
      setMensagemImportacao(`Erro ao aplicar peso alternativo: ${error.message}`);
    } finally {
      setAuditandoCtesAvulsos(false);
      setProgressoCtesAvulsos(null);
    }
  };

  const aplicarPesosOkAuditoriaAvulsa = () => {
    let aplicados = 0;
    const atualizados = resultadoCtesAvulsos.map((row) => {
      const alternativas = (Array.isArray(row.detalhes_calculo?.comparativo_pesos) ? row.detalhes_calculo.comparativo_pesos : [])
        .map((alt) => ({ ...alt, pesoAlternativo: pesoAlternativoAuditoriaAvulsa(alt) }))
        .filter((alt) => {
          const valorCalculado = valorCalculadoAlternativaAuditoriaAvulsa(alt);
          const pesoAlt = Number(alt.pesoAlternativo || 0);
          if (valorCalculado <= 0 || pesoAlt <= 0) return false;
          if (Math.abs(pesoAlt - Number(row.peso || 0)) <= 0.1) return false;
          const diferenca = Number(row.valor_cte || 0) - valorCalculado;
          return dentroDaToleranciaAuditoria(diferenca, toleranciaAuditoria);
        })
        .sort((a, b) => Math.abs(Number(a.diferenca || 0)) - Math.abs(Number(b.diferenca || 0)));
      const escolhida = alternativas[0];
      if (!escolhida) return row;
      aplicados += 1;
      const valorCalculado = valorCalculadoAlternativaAuditoriaAvulsa(escolhida);
      const diferenca = Number(row.valor_cte || 0) - valorCalculado;
      return {
        ...row,
        peso: escolhida.pesoAlternativo,
        valor_calculado: valorCalculado,
        diferenca,
        diferenca_abs: Math.abs(diferenca),
        percentual_diferenca: valorCalculado > 0 ? (diferenca / valorCalculado) * 100 : 0,
        detalhes_calculo: {
          ...(row.detalhes_calculo || {}),
          peso_considerado: escolhida.pesoAlternativo,
          valor_base: escolhida.valor_base ?? row.detalhes_calculo?.valor_base,
          subtotal: escolhida.subtotal ?? row.detalhes_calculo?.subtotal,
          icms: escolhida.icms ?? row.detalhes_calculo?.icms,
          aliquota_icms: escolhida.aliquota_icms ?? row.detalhes_calculo?.aliquota_icms,
          origem_aliquota_icms: escolhida.origem_aliquota_icms || row.detalhes_calculo?.origem_aliquota_icms,
          taxas: escolhida.taxas || row.detalhes_calculo?.taxas,
          componentes_base: escolhida.componentes_base || row.detalhes_calculo?.componentes_base,
          ajuste_peso_aplicado: escolhida.nome || 'Peso alternativo dentro da tolerancia',
          alternativa_peso_aplicada: {
            ...escolhida,
            valor_calculado: valorCalculado,
            diferenca,
          },
        },
      };
    });
    setResultadoCtesAvulsos(atualizados);
    setResultadoCtesAvulsosSalvos(false);
    setMensagemImportacao(aplicados
      ? `${aplicados} CT-e(s) tiveram peso alternativo aplicado porque entraram na tolerancia. Clique em Salvar auditoria para gravar.`
      : 'Nenhum CT-e tinha peso alternativo que entrasse na tolerancia atual.');
  };

  const exportarAuditoriaAvulsaExcel = () => {
    if (!resultadoCtesAvulsos.length) return;
    const linhas = resultadoCtesAvulsos.map((row) => ({
      'CT-e': row.numero_cte || '',
      Chave: row.chave_cte || '',
      Transportadora: row.transportadora || row.transportadora_realizada || '',
      Canal: row.canal || row.canal_original || '',
      Origem: row.cidade_origem || row.origem || '',
      'UF Origem': row.uf_origem || '',
      Destino: row.cidade_destino || row.destino || '',
      'UF Destino': row.uf_destino || '',
      'Peso usado': Number(row.peso || 0),
      'Valor NF': Number(row.valor_nf || 0),
      'Frete pago': Number(row.valor_cte || 0),
      'Calculo AMD': Number(row.valor_calculado || 0),
      Diferenca: Number(row.diferenca || 0),
      Status: row.status_auditoria || row.status_calculo || row.motivo_sem_calculo || '',
      'Dentro tolerancia': Number(row.valor_calculado || 0) > 0 && dentroDaToleranciaAuditoria(row.diferenca, toleranciaAuditoria) ? 'SIM' : 'NAO',
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(linhas), 'CT-es auditados');
    XLSX.writeFile(wb, `auditoria-cte-avulsa-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const alternarCteDoccob = (row, indice) => {
    const id = row.chave_cte || row.numero_cte || indice;
    setCtesSelecionadosDoccob((atuais) => atuais.includes(id) ? atuais.filter((item) => item !== id) : [...atuais, id]);
  };

  const selecionarTodosDoccob = () => {
    const ids = resultadoCtesAvulsosFiltrado.map((row, indice) => row.chave_cte || row.numero_cte || indice);
    const todosSelecionados = ids.length > 0 && ids.every((id) => ctesSelecionadosDoccob.includes(id));
    setCtesSelecionadosDoccob(todosSelecionados ? [] : ids);
  };

  const abrirFormularioDoccob = () => {
    if (!ctesSelecionadosDoccob.length) return;
    const selecionados = resultadoCtesAvulsosFiltrado.filter((row, indice) => ctesSelecionadosDoccob.includes(row.chave_cte || row.numero_cte || indice));
    const primeiro = selecionados[0];
    setDoccobForm((atual) => ({
      ...atual,
      cnpjTransportadora: atual.cnpjTransportadora || primeiro?.cnpj_transportadora || '',
      razaoSocialTransportadora: atual.razaoSocialTransportadora || primeiro?.transportadora || '',
    }));
    setDoccobNumerosNf((atual) => {
      const proximo = { ...atual };
      selecionados.forEach((row) => {
        const key = row.chave_cte || row.numero_cte;
        if (proximo[key] === undefined) proximo[key] = row.numero_nf || '';
      });
      return proximo;
    });
    setDoccobFormAberto(true);
  };

  // Contingencia: quando o CT-e nao tem numero/CNPJ da NF na base nem no
  // tracking (ex.: transportadora de atacado sem tracking vinculado), deixa
  // importar uma planilha avulsa so com Chave/CT-e + Numero NF + CNPJ
  // remetente pra completar o DOCCOB na hora, sem reimportar a base inteira.
  const importarContingenciaDoccobNf = async (arquivo) => {
    if (!arquivo) return;
    setDoccobImportandoContingencia('Lendo planilha...');
    try {
      const buffer = await arquivo.arrayBuffer();
      const wb = XLSX.read(buffer, { type: 'array', raw: false });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const linhas = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
      const norm = (texto) => String(texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const pegar = (linha, chaves) => {
        for (const [k, v] of Object.entries(linha)) {
          if (chaves.includes(norm(k))) return v;
        }
        return '';
      };

      let casados = 0;
      const proximosNf = {};
      const proximosCnpj = {};
      linhas.forEach((linha) => {
        const chaveCte = String(pegar(linha, ['chave cte', 'chave do cte', 'chave ct e']) || '').replace(/\D/g, '');
        const numeroCte = String(pegar(linha, ['numero cte', 'cte', 'ct e', 'n cte']) || '').trim();
        const chave = chaveCte || numeroCte;
        if (!chave) return;
        const numeroNf = String(pegar(linha, ['numero nf', 'nf', 'numero da nf', 'n nf']) || '').trim();
        const cnpjEmissor = String(pegar(linha, ['cnpj remetente', 'documento remetente', 'cnpj emissor', 'documento emissor', 'cnpj do remetente']) || '').replace(/\D/g, '');
        if (numeroNf) proximosNf[chave] = numeroNf;
        if (cnpjEmissor) proximosCnpj[chave] = cnpjEmissor;
        if (numeroNf || cnpjEmissor) casados += 1;
      });

      setDoccobNumerosNf((atual) => ({ ...atual, ...proximosNf }));
      setDoccobCnpjEmissorPorItem((atual) => ({ ...atual, ...proximosCnpj }));
      setDoccobImportandoContingencia(`${casados} linha(s) da planilha aplicada(s) aos CT-es selecionados.`);
    } catch (error) {
      setDoccobImportandoContingencia(`Erro ao ler planilha: ${error.message || error}`);
    }
  };

  const gerarDoccobAuditoriaAvulsa = () => {
    const selecionados = resultadoCtesAvulsosFiltrado.filter((row, indice) => ctesSelecionadosDoccob.includes(row.chave_cte || row.numero_cte || indice));
    if (!selecionados.length) return;
    const fatura = {
      filial: doccobForm.filial,
      numero_fatura: doccobForm.numeroDocumento,
      serie_fatura: doccobForm.serieDocumento,
      data_emissao: doccobForm.dataEmissao,
      data_vencimento: doccobForm.dataVencimento,
      cnpj_transportadora: doccobForm.cnpjTransportadora,
      transportadora: doccobForm.razaoSocialTransportadora,
      valor_icms: 0,
    };
    const detalhes = selecionados.map((row) => ({
      id: row.chave_cte || row.numero_cte,
      chave_cte: row.chave_cte,
      numero_cte: row.numero_cte,
      serie_cte: row.serie_cte || '',
      filial: doccobForm.filial,
      valor_frete: Number(row.valor_cte || 0),
      numero_nf: doccobNumerosNf[row.chave_cte || row.numero_cte] || row.numero_nf || '',
      valor_nf: Number(row.valor_nf || 0),
      peso_nf: Number(row.peso || 0),
      data_emissao: row.data_emissao,
      cnpj_transportadora: doccobForm.cnpjTransportadora,
      cnpj_tomador: row.cnpj_tomador || '',
      tomador_servico: row.tomador_servico || '',
      // CGC emissor da NF: prioriza o que veio da base (documento remetente/
      // chave da NF/tomador), depois a planilha de contingencia importada
      // aqui na tela, e por ultimo o campo unico digitado no formulario.
      cnpj_emissor_nf: row.cnpj_emissor_nf || doccobCnpjEmissorPorItem[row.chave_cte || row.numero_cte] || doccobForm.cnpjEmissorNf,
    }));
    const conteudo = montarArquivoDoccobEdi(fatura, detalhes, [], {
      tipoCobranca: doccobForm.tipoCobranca,
      agenteCobranca: doccobForm.agenteCobranca,
      cnpjEmissorNf: doccobForm.cnpjEmissorNf,
    });
    const nome = montarNomeDoccob(fatura);
    const blob = new Blob([conteudo], { type: 'text/plain;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${nome}.txt`;
    link.click();
    URL.revokeObjectURL(link.href);
    setDoccobFormAberto(false);
  };

  const baixarLaudoAuditoriaAvulsa = async (tipoLaudo = 'interno') => {
    if (!resultadoCtesAvulsos.length) return;
    const laudoTransportador = tipoLaudo === 'transportador';

    // Laudo interno sai num arquivo só (é conferência nossa). O laudo que vai
    // pra transportadora sai UM POR TRANSPORTADORA — juntar tudo faria uma
    // enxergar os CT-es da outra.
    const grupos = new Map();
    if (laudoTransportador) {
      resultadoCtesAvulsos.forEach((row) => {
        const nome = row.transportadora || row.transportadora_realizada || 'SEM_TRANSPORTADORA';
        if (!grupos.has(nome)) grupos.set(nome, []);
        grupos.get(nome).push(row);
      });
    } else {
      grupos.set('__INTERNO__', resultadoCtesAvulsos);
    }

    for (const [nomeGrupo, ctesLaudo] of grupos) {
    const transportadoraGrupo = nomeGrupo === 'SEM_TRANSPORTADORA' || nomeGrupo === '__INTERNO__' ? null : nomeGrupo;

    // Fase 14: só o laudo que vai pra transportadora ganha link de resposta.
    // O laudo interno é conferência nossa e não cria processo nem token.
    let portaisLaudo = [];
    if (laudoTransportador) {
      try {
        const processo = await registrarLaudoGerado({
          transportadora: transportadoraGrupo,
          cnpjTransportadora: ctesLaudo[0]?.cnpj_transportadora || null,
          competencia: ctesLaudo.find((c) => c.competencia)?.competencia || null,
          ctes: ctesLaudo,
          observacao: 'Laudo gerado pela Auditoria por chave/lista.',
          enviarAgora: false,
          usuario: carregarSessao(),
        });
        if (processo?.portal?.url) {
          portaisLaudo = [{ transportadora: transportadoraGrupo || '', url: processo.portal.url }];
        }
      } catch (error) {
        console.error('Não foi possível gerar o link de resposta do laudo:', error);
        setMensagemImportacao(`Laudo gerado sem link de resposta: ${error.message}`);
        portaisLaudo = [];
      }
    }
    const esc = (valor) => String(valor ?? '').replace(/[&<>"']/g, (m) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[m]));
    const total = ctesLaudo.length;
    const calculados = ctesLaudo.filter((row) => Number(row.valor_calculado || 0) > 0).length;
    const ok = ctesLaudo.filter((row) => Number(row.valor_calculado || 0) > 0 && dentroDaToleranciaAuditoria(row.diferenca, toleranciaAuditoria)).length;
    const divergentes = calculados - ok;
    const semCalculo = total - calculados;
    const diferencaCobravel = (row) => {
      if (Number(row.valor_calculado || 0) <= 0) return 0;
      if (dentroDaToleranciaAuditoria(row.diferenca, toleranciaAuditoria)) return 0;
      if (laudoTransportador && !mostrarDiferencaNegativaLaudoTransportador && Number(row.diferenca || 0) < 0) return 0;
      return Number(row.diferenca || 0);
    };
    const excesso = ctesLaudo.reduce((acc, row) => acc + Math.max(diferencaCobravel(row), 0), 0);
    const insuf = ctesLaudo.reduce((acc, row) => acc + Math.abs(Math.min(diferencaCobravel(row), 0)), 0);
    const totalDescontar = Math.max(excesso - insuf, 0);
    const totalPago = ctesLaudo.reduce((acc, row) => acc + Number(row.valor_cte || 0), 0);
    const totalAmd = ctesLaudo.reduce((acc, row) => acc + Number(row.valor_calculado || 0), 0);
    const taxaOk = calculados > 0 ? (ok / calculados) * 100 : 0;
    const porTransp = Array.from(ctesLaudo.reduce((mapa, row) => {
      const nome = row.transportadora || row.transportadora_realizada || 'Nao informado';
      const atual = mapa.get(nome) || { nome, total: 0, calculados: 0, ok: 0, divergencia: 0 };
      atual.total += 1;
      if (Number(row.valor_calculado || 0) > 0) atual.calculados += 1;
      if (Number(row.valor_calculado || 0) > 0 && dentroDaToleranciaAuditoria(row.diferenca, toleranciaAuditoria)) atual.ok += 1;
      atual.divergencia += Math.abs(Number(row.diferenca || 0));
      mapa.set(nome, atual);
      return mapa;
    }, new Map()).values()).sort((a, b) => b.divergencia - a.divergencia);
    const topDivergencias = [...ctesLaudo]
      .filter((row) => Number(row.valor_calculado || 0) > 0)
      .sort((a, b) => Math.abs(Number(b.diferenca || 0)) - Math.abs(Number(a.diferenca || 0)));
    const devolucoes = ctesLaudo.filter((row) => row.detalhes_calculo?.calculo_devolucao_invertida);
    const ajustesPeso = ctesLaudo.filter((row) => row.detalhes_calculo?.ajuste_peso_aplicado);
    const semCalculoRows = ctesLaudo.filter((row) => Number(row.valor_calculado || 0) <= 0);
    const dinheiroLaudo = (valor) => (Number.isFinite(Number(valor)) ? dinheiro(valor) : '-');
    const numeroLaudo = (valor, casas = 2) => (Number.isFinite(Number(valor)) ? numeroFmt(valor, casas) : '-');
    const pesoUsado = (row) => Number(row.detalhes_calculo?.peso_considerado ?? row.peso ?? 0);
    const deveOcultarDiferencaNegativa = (row) => laudoTransportador
      && !mostrarDiferencaNegativaLaudoTransportador
      && Number(row.diferenca || 0) < 0;
    const diferencaExibida = (row) => (deveOcultarDiferencaNegativa(row) ? 0 : Number(row.diferenca || 0));
    const statusExibido = (row) => {
      if (deveOcultarDiferencaNegativa(row)) return 'OK';
      return Number(row.valor_calculado || 0) > 0 && dentroDaToleranciaAuditoria(row.diferenca, toleranciaAuditoria) ? 'OK' : 'Divergente';
    };
    const detailId = (prefixo, row, index) => `${prefixo}-${String(row.numero_cte || row.chave_cte || index).replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const detalheLinha = (label, value, classe = '') => `
      <div class="kv ${classe}">
        <span>${esc(label)}</span>
        <strong>${value}</strong>
      </div>
    `;
    const detalheBox = (titulo, linhas) => `
      <div class="detail-box">
        <h3>${esc(titulo)}</h3>
        ${linhas.join('')}
      </div>
    `;
    const detalhesCalculoHtml = (row, modo = 'interno') => {
      const publico = modo === 'transportador';
      const det = row.detalhes_calculo || {};
      const base = det.componentes_base || {};
      const taxas = det.taxas || {};
      const rota = det.rota_cotacao || det.rota || row.rota || `${row.cidade_origem || row.origem || ''} -> ${row.cidade_destino || row.destino || ''}`;
      const linhaOkTransportador = publico && statusExibido(row) === 'OK';
      const valorPagoPublico = Number(row.valor_cte || 0);
      const valorCalculadoPublico = linhaOkTransportador ? valorPagoPublico : Number(row.valor_calculado || 0);
      const valorBasePublico = linhaOkTransportador ? valorPagoPublico : (det.valor_base ?? base.valor_base);
      const valorTaxaPublica = (value) => (linhaOkTransportador ? null : value);
      const dinheiroPublico = (value) => (linhaOkTransportador ? '-' : dinheiroLaudo(value));
      const percentualPublico = (value) => (linhaOkTransportador ? '-' : (Number.isFinite(Number(value)) ? pctFmt(value) : '-'));
      const taxaLinhas = [
        ['Ad Valorem', valorTaxaPublica(taxas.adValorem ?? taxas.ad_valorem ?? taxas.advalorem)],
        ['GRIS', valorTaxaPublica(taxas.gris)],
        ['Pedagio', valorTaxaPublica(taxas.pedagio)],
        ['TAS', valorTaxaPublica(taxas.tas)],
        ['CTRC', valorTaxaPublica(taxas.ctrc)],
        ['Taxa emergencial', valorTaxaPublica(base.valorEmergencial)],
        ['TDA', valorTaxaPublica(taxas.tda)],
        ['TDE', valorTaxaPublica(taxas.tde)],
        ['TDR', valorTaxaPublica(taxas.tdr)],
        ['TRT', valorTaxaPublica(taxas.trt)],
        ['Suframa', valorTaxaPublica(taxas.suframa)],
        ['Outras', valorTaxaPublica(taxas.outras)],
        ['Taxa extra', valorTaxaPublica(taxas.taxaExtra ?? taxas.taxa_extra)],
        ['Total taxas', valorTaxaPublica(det.total_taxas ?? taxas.total)],
      ].map(([label, value]) => detalheLinha(label, linhaOkTransportador ? '-' : dinheiroLaudo(value)));
      const comparativo = Array.isArray(det.comparativo_pesos) ? det.comparativo_pesos : [];
      const comparativoHtml = comparativo.map((alt) => `
        <tr>
          <td>${esc(alt.nome || alt.tipo || 'Alternativo')}</td>
          <td>${numeroLaudo(alt.peso_usado ?? alt.peso ?? alt.pesoAlternativo, 3)} kg</td>
          <td>${dinheiroLaudo(alt.valor_calculado)}</td>
          <td class="${Number(alt.diferenca || 0) > 0 ? 'bad' : 'warn'}">${dinheiroLaudo(alt.diferenca)}</td>
        </tr>
      `).join('');
      return `
        <div class="detail-panel">
          <div class="detail-head">
            <strong>Detalhe do cálculo do CT-e ${esc(row.numero_cte || '')}</strong>
            <span>${esc(row.chave_cte || '')}</span>
          </div>
          <div class="detail-grid">
            ${detalheBox('Resumo do cálculo', [
              detalheLinha('Motor', esc(det.motor || 'Simulador realizado')),
              detalheLinha('Tipo', esc(det.tipo_calculo || det.tipo || '-')),
              detalheLinha('Tabela usada', esc(det.tabela_usada || row.transportadora || row.transportadora_realizada || '-')),
              detalheLinha('Canal', esc(det.canal || row.canal || row.canal_original || '-')),
              detalheLinha('Origem tabela', esc(det.origem_tabela || '-')),
              detalheLinha('Rota/cotação', esc(rota || '-')),
              detalheLinha('Peso usado', `${numeroLaudo(pesoUsado(row), 3)} kg`),
              detalheLinha('Valor NF', dinheiroLaudo(det.valor_nf ?? row.valor_nf)),
              detalheLinha('Frete pago', dinheiroLaudo(row.valor_cte)),
              detalheLinha('Cálculo AMD/local', dinheiroLaudo(valorCalculadoPublico)),
              linhaOkTransportador ? '' : detalheLinha('Diferença', dinheiroLaudo(diferencaExibida(row)), diferencaExibida(row) > 0 ? 'bad' : 'warn'),
            ])}
            ${detalheBox('Base do frete', [
              detalheLinha('Percentual aplicado', percentualPublico(base.percentual_aplicado ?? det.percentual_aplicado)),
              detalheLinha('Valor percentual', dinheiroPublico(base.valor_percentual ?? det.valor_percentual)),
              detalheLinha('R$/kg aplicado', dinheiroPublico(base.valor_kg ?? base.valor_kg_aplicado ?? det.valor_kg_aplicado)),
              detalheLinha('Valor kg garantia', dinheiroPublico(base.valor_kg_garantia ?? det.valor_kg_garantia)),
              detalheLinha('Frete mínimo rota', dinheiroPublico(base.frete_minimo_rota ?? det.frete_minimo_rota)),
              detalheLinha('Frete mínimo cotação', dinheiroPublico(base.frete_minimo_cotacao ?? det.frete_minimo_cotacao)),
              detalheLinha('Frete mínimo geral', dinheiroPublico(base.frete_minimo_geral ?? det.frete_minimo_geral)),
              detalheLinha('Mínimo aplicável', dinheiroPublico(base.minimo_aplicavel ?? det.minimo_aplicavel)),
              detalheLinha('Componente vencedor', esc(linhaOkTransportador ? '-' : (base.componente_vencedor || det.componente_vencedor || '-'))),
              detalheLinha('Valor base', dinheiroLaudo(valorBasePublico)),
            ])}
            ${detalheBox('ICMS e totalização', [
              detalheLinha('Subtotal antes da emergencial', dinheiroPublico(base.subtotalSemEmergencial)),
              Number(base.taxaEmergencialPct) > 0
                ? detalheLinha('Taxa emergencial', linhaOkTransportador ? '-' : `${percentualPublico(base.taxaEmergencialPct)} = ${dinheiroLaudo(base.valorEmergencial)}`)
                : '',
              detalheLinha('Subtotal sem ICMS', dinheiroPublico(det.subtotal_sem_icms ?? det.subtotal)),
              detalheLinha('Alíquota ICMS', percentualPublico(det.aliquota_icms)),
              detalheLinha('Origem alíquota', esc(linhaOkTransportador ? '-' : (det.origem_aliquota_icms || '-'))),
              detalheLinha('UF origem/destino', esc(`${row.uf_origem || '-'} -> ${row.uf_destino || '-'}`)),
              ...linhasCbsIbs(det.reforma).map(([rotulo, valor]) => detalheLinha(rotulo, valor)),
              detalheLinha('ICMS', dinheiroPublico(det.icms)),
              detalheLinha('Total calculado', dinheiroLaudo(valorCalculadoPublico)),
            ])}
            ${publico ? '' : detalheBox('Pesos disponíveis', [
              detalheLinha('Peso usado no cálculo', `${numeroLaudo(pesoUsado(row), 3)} kg`),
              detalheLinha('Peso declarado CT-e', `${numeroLaudo(det.peso_declarado_cte ?? det.peso_declarado, 3)} kg`),
              detalheLinha('Peso cubado calculado', `${numeroLaudo(det.peso_cubado_calculado ?? det.peso_cubado, 3)} kg`),
              detalheLinha('Cubagem Tracking', `${numeroLaudo(det.cubagem_tracking ?? det.cubagem, 6)} m3`),
              detalheLinha('Fator cubagem', `${numeroLaudo(det.fator_cubagem, 0)} kg/m3`),
              detalheLinha('Ajuste aplicado', esc(det.ajuste_peso_aplicado || '-')),
            ])}
            ${detalheBox('Taxas', taxaLinhas)}
          </div>
          ${!publico && comparativoHtml ? `<h3 class="subhead">Comparativo de pesos</h3><table class="inner"><thead><tr><th>Opção</th><th>Peso</th><th>Cálculo</th><th>Diferença</th></tr></thead><tbody>${comparativoHtml}</tbody></table>` : ''}
        </div>
      `;
    };

    const linhasTransportadora = porTransp.map((item) => `
      <tr>
        <td>${esc(item.nome)}</td>
        <td>${numeroFmt(item.total)}</td>
        <td>${numeroFmt(item.calculados)}</td>
        <td>${numeroFmt(item.ok)}</td>
        <td>${item.calculados ? pctFmt((item.ok / item.calculados) * 100) : '—'}</td>
        <td>${dinheiro(item.divergencia)}</td>
      </tr>
    `).join('');

    const linhasDivergencias = topDivergencias.map((row, index) => {
      const id = detailId('div', row, index);
      return `
      <tr class="clickable" onclick="toggleDetail('${id}')">
        <td>${esc(row.numero_cte || '')}</td>
        <td>${esc(row.transportadora || row.transportadora_realizada || '')}</td>
        <td>${esc(row.cidade_origem || row.origem || '')}/${esc(row.uf_origem || '')} -> ${esc(row.cidade_destino || row.destino || '')}/${esc(row.uf_destino || '')}</td>
        <td>${numeroFmt(pesoUsado(row), 3)} kg</td>
        <td>${dinheiro(row.valor_cte)}</td>
        <td>${dinheiro(row.valor_calculado)}</td>
        <td class="${diferencaExibida(row) > 0 ? 'bad' : 'warn'}">${dinheiro(diferencaExibida(row))}</td>
        <td>${statusExibido(row)}</td>
      </tr>
      <tr id="${id}" class="detail-row"><td colspan="8">${detalhesCalculoHtml(row, laudoTransportador ? 'transportador' : 'interno')}</td></tr>
    `;
    }).join('');

    const linhasSemCalculo = semCalculoRows.map((row, index) => {
      const id = detailId('sem', row, index);
      return `
      <tr class="clickable" onclick="toggleDetail('${id}')">
        <td>${esc(row.numero_cte || '')}</td>
        <td>${esc(row.transportadora || row.transportadora_realizada || '')}</td>
        <td>${esc(row.cidade_origem || row.origem || '')} -> ${esc(row.cidade_destino || row.destino || '')}</td>
        <td>${esc(row.canal || row.canal_original || '')}</td>
        <td>${esc(row.motivo_sem_calculo || row.status_auditoria || row.status_calculo || '')}</td>
      </tr>
      <tr id="${id}" class="detail-row"><td colspan="5">${detalhesCalculoHtml(row, laudoTransportador ? 'transportador' : 'interno')}</td></tr>
    `;
    }).join('');
    const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Laudo de Auditoria CT-e</title>
  <style>
    body { margin: 0; font-family: Arial, sans-serif; color: #06183d; background: #eef3f9; }
    .page { max-width: 1180px; margin: 28px auto; background: #fff; border: 1px solid #d8e2ef; border-radius: 12px; overflow: hidden; }
    header { padding: 28px 32px; background: #06183d; color: #fff; }
    header h1 { margin: 0 0 8px; font-size: 28px; }
    header p { margin: 0; color: #cbd5e1; }
    section { padding: 22px 32px; border-top: 1px solid #e2e8f0; }
    h2 { margin: 0 0 12px; font-size: 18px; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
    .card { border: 1px solid #dbe3ef; border-radius: 10px; padding: 14px; background: #f8fafc; }
    .label { color: #64748b; font-size: 12px; font-weight: 700; }
    .value { margin-top: 6px; font-size: 22px; font-weight: 800; }
    .good { color: #15803d; } .bad { color: #dc2626; } .warn { color: #d97706; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th { text-align: left; background: #f1f5f9; color: #334155; padding: 8px; border-bottom: 1px solid #cbd5e1; }
    td { padding: 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    tr.clickable { cursor: pointer; }
    tr.clickable:hover { background: #eff6ff; }
    .detail-row { display: none; }
    .detail-row.open { display: table-row; }
    .detail-row > td { padding: 0 8px 12px; background: #f8fafc; }
    .detail-panel { border: 1px solid #dbe3ef; border-radius: 10px; padding: 14px; margin-top: 6px; background: #fff; }
    .detail-head { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 12px; color: #334155; }
    .detail-head span { color: #64748b; font-size: 11px; overflow-wrap: anywhere; }
    .detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 10px; }
    .detail-box { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; background: #fbfdff; }
    .detail-box h3, .subhead { margin: 0 0 8px; font-size: 13px; color: #06183d; }
    .kv { display: flex; justify-content: space-between; gap: 12px; padding: 4px 0; border-bottom: 1px solid #edf2f7; }
    .kv span { color: #64748b; }
    .kv strong { text-align: right; overflow-wrap: anywhere; }
    table.inner { margin-top: 6px; }
    .note { padding: 12px 14px; border-radius: 8px; background: #eff6ff; color: #1e3a8a; margin-top: 10px; }
    footer { padding: 18px 32px; color: #64748b; font-size: 12px; }
    .portal-box { display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap;
      margin: 18px 32px 0; padding: 16px 18px; background: #ecfdf5; border: 1px solid #6ee7b7; border-radius: 10px; }
    .portal-box p { margin: 4px 0 0; color: #065f46; font-size: 13px; }
    .portal-links { display: flex; gap: 8px; flex-wrap: wrap; }
    .portal-button { display: inline-block; border-radius: 8px; background: #0f6b3e; color: #fff; font-weight: 700;
      padding: 12px 18px; text-decoration: none; white-space: nowrap; }
    @media print { body { background: #fff; } .page { margin: 0; border: 0; border-radius: 0; } .portal-box { display: none; } }
  </style>
</head>
<body>
  <main class="page">
    <header>
      <h1>${laudoTransportador ? 'Laudo de Divergencias CT-e' : 'Laudo Interno de Auditoria CT-e'}</h1>
      <p>Gerado em ${esc(new Date().toLocaleString('pt-BR'))}${laudoTransportador ? '' : ` · Tolerância aplicada: +R$ ${numeroFmt(toleranciaAuditoria.acima, 2)} / -R$ ${numeroFmt(toleranciaAuditoria.abaixo, 2)}`}</p>
    </header>
${portaisLaudo.length ? `
    <div class="portal-box">
      <div>
        <strong>Responder esta auditoria online</strong>
        <p>Confira CT-e a CT-e e registre sua tratativa direto no sistema — não é preciso login.</p>
      </div>
      <div class="portal-links">${portaisLaudo.map((p) => (
    `<a class="portal-button" href="${esc(p.url)}" target="_blank" rel="noopener">Conferir e responder${portaisLaudo.length > 1 && p.transportadora ? ` — ${esc(p.transportadora)}` : ''}</a>`
  )).join('')}</div>
    </div>` : ''}

    <section>
      <h2>Resumo executivo</h2>
      <div class="cards">
        <div class="card"><div class="label">CT-es auditados</div><div class="value">${numeroFmt(total)}</div></div>
        <div class="card"><div class="label">Calculados AMD</div><div class="value">${numeroFmt(calculados)}</div></div>
        <div class="card"><div class="label">Dentro da tolerância</div><div class="value good">${numeroFmt(ok)} (${pctFmt(taxaOk)})</div></div>
        <div class="card"><div class="label">Divergentes</div><div class="value bad">${numeroFmt(divergentes)}</div></div>
        <div class="card"><div class="label">Sem cálculo</div><div class="value warn">${numeroFmt(semCalculo)}</div></div>
        <div class="card"><div class="label">Frete pago</div><div class="value">${dinheiro(totalPago)}</div></div>
        <div class="card"><div class="label">Cálculo AMD</div><div class="value">${dinheiro(totalAmd)}</div></div>
        <div class="card"><div class="label">Cobrança acima</div><div class="value bad">${dinheiro(excesso)}</div></div>
        <div class="card"><div class="label">Cobrança abaixo</div><div class="value warn">${dinheiro(insuf)}</div></div>
        ${laudoTransportador && mostrarDiferencaNegativaLaudoTransportador
          ? `<div class="card"><div class="label">Total a descontar</div><div class="value bad">${dinheiro(totalDescontar)}</div></div>`
          : ''}
      </div>
      <div class="note">Valores positivos em diferença indicam cobrança acima do cálculo AMD/local. Valores negativos indicam cobrança abaixo do cálculo.</div>
    </section>

    <section>
      <h2>Resumo por transportadora</h2>
      <div class="note">Clique em um CT-e para abrir ou fechar o detalhe do calculo.</div>
    <table><thead><tr><th>Transportadora</th><th>CT-es</th><th>Calculados</th><th>OK</th><th>Assertividade</th><th>Divergência absoluta</th></tr></thead><tbody>${linhasTransportadora}</tbody></table>
    </section>

    <section>
      <h2>Principais divergências</h2>
      <div class="note">Clique em qualquer CT-e para abrir ou fechar os detalhes do c�lculo.</div>
      <div class="note">Clique em um CT-e para abrir ou fechar o detalhe do calculo.</div>
    <table><thead><tr><th>CT-e</th><th>Transportadora</th><th>Rota</th><th>Peso</th><th>Pago</th><th>AMD</th><th>Dif.</th><th>Status</th></tr></thead><tbody>${linhasDivergencias || '<tr><td colspan="8">Sem divergências calculadas.</td></tr>'}</tbody></table>
    </section>

    <section>
      <h2>Pontos de atenção</h2>
      <div class="cards">
        <div class="card"><div class="label">Devoluções invertidas</div><div class="value">${numeroFmt(devolucoes.length)}</div></div>
        <div class="card"><div class="label">Pesos ajustados manualmente</div><div class="value">${numeroFmt(ajustesPeso.length)}</div></div>
        <div class="card"><div class="label">Sem cálculo listados</div><div class="value">${numeroFmt(semCalculoRows.length)}</div></div>
      </div>
      ${semCalculoRows.length ? `<h2 style="margin-top:20px">CT-es sem cálculo</h2><div class="note">Clique na linha para ver os dados dispon�veis do CT-e e o motivo do n�o c�lculo.</div><table><thead><tr><th>CT-e</th><th>Transportadora</th><th>Rota</th><th>Canal</th><th>Motivo</th></tr></thead><tbody>${linhasSemCalculo}</tbody></table>` : ''}
    </section>

    <footer>Laudo gerado pela Central Fretes. Use a exportação Excel para auditoria linha a linha.</footer>
  </main>
  <script>
    function toggleDetail(id) {
      var el = document.getElementById(id);
      if (!el) return;
      el.classList.toggle('open');
    }
  </script>
</body>
</html>`;
    // Sufixo com a transportadora: sem isso os downloads teriam o mesmo nome e
    // um sobrescreveria o outro quando há mais de uma transportadora.
    const sufixoArquivo = transportadoraGrupo
      ? `-${transportadoraGrupo.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 40)}`
      : '';
    const nomeLaudoAvulso = `${laudoTransportador ? 'laudo-transportador-cte' : 'laudo-interno-auditoria-cte'}${sufixoArquivo}-${new Date().toISOString().slice(0, 10)}.html`;
    baixarArquivoAuditoria(html, nomeLaudoAvulso, 'text/html;charset=utf-8');
    if (laudoTransportador) {
      const corpoEmail = montarCorpoEmailLaudo({
        transportadora: transportadoraGrupo,
        faturas: portaisLaudo.map((portal) => ({ url: portal.url })),
        totalCtes: total,
        divergentes,
        // Assinatura do e-mail e sempre "Auditoria de Fretes" (sem o nome de quem gerou o laudo).
      }, dinheiro);
      const eml = montarEml({
        assunto: `Laudo de auditoria de fretes${transportadoraGrupo ? ` - ${transportadoraGrupo}` : ''}`,
        corpoHtml: corpoEmail,
        anexoHtml: html,
        anexoNome: nomeLaudoAvulso,
      });
      const nomeEmlAvulso = `email-laudo${sufixoArquivo}-${new Date().toISOString().slice(0, 10)}.eml`;
      setEmlLaudoPendente({ conteudo: eml, nome: nomeEmlAvulso });
      setTimeout(() => {
        baixarArquivoAuditoria(eml, nomeEmlAvulso, 'message/rfc822');
      }, 600);
    }
    }
  };

  const alternarSelecao = (id) => {
    setSelecionadasIds((atual) => (atual.includes(id) ? atual.filter((item) => item !== id) : [...atual, id]));
  };

  const selecionarFaturasFiltradas = () => {
    setSelecionadasIds([...new Set(lista.map((item) => item.id))]);
  };

  // Exporta, em Excel formatado (tabela com filtro, cabecalho colorido, valores em R$),
  // todas as faturas que passam pelos filtros atuais (nao so a pagina visivel).
  // Copia so os numeros das faturas do filtro atual (uma por linha), para colar em planilha/Diagnostico sem exportar.
  const copiarNumerosFaturas = async () => {
    try {
      await navigator.clipboard.writeText(lista.map((f) => f.numero_fatura || f.numero || '').filter(Boolean).join('\n'));
      setNumerosCopiados(`${lista.length} copiado(s)!`);
    } catch { setNumerosCopiados('Não foi possível copiar'); }
    setTimeout(() => setNumerosCopiados(''), 2500);
  };
  const exportarFaturasFiltradas = async () => {
    if (!lista.length) return;
    const { default: XS } = await import('xlsx-js-style');
    const numero = (v) => Number(v || 0);
    const data = (v) => (v ? new Date(`${String(v).slice(0, 10)}T12:00:00`) : '');
    const ROTULO_PAGAMENTO = { PAGO: 'Pago', PAGO_DIVERGENTE: 'Pago com divergência', LANCADA_FINANCEIRO: 'Lançada financeiro', NAO_PAGO: 'Não pago' };
    const ROTULO_FORNECEDOR = { APROVADO: 'Aprovada', CONTESTADO: 'Contestada', ENVIADO: 'Aguardando' };
    const cabecalho = ['Fatura', 'Transportadora', 'CNPJ', 'Origem', 'Emissão', 'Vencimento', 'Dias p/ vencer', 'Valor fatura', 'CT-es auditados', 'CT-es totais', '100% auditada', 'Cobrança a maior', 'Cobrança a menor', 'A descontar', 'Entrega', 'CT-es a entregar', 'Auditor', 'Status', 'Pagamento', 'Data pagamento', 'Partida', 'Fornecedor', 'Repetida'];
    const colunasMoeda = [7, 11, 12, 13];
    const colunasData = [4, 5, 19];
    const cnpjFormatado = (v) => {
      const d = String(v || '').replace(/\D/g, '');
      return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : String(v || '');
    };
    const linhas = lista.map((fatura) => {
      const ent = entregaDe(fatura);
      const considera = faturaConsideraMenor(fatura);
      const entrega = !ent ? 'Não verificada' : !ent.total ? 'Sem CT-es' : ent.pendentes == null ? 'Sem tracking' : !ent.pendentes ? '100% entregue' : 'A entregar';
      const repetida = repetidasPorId.get(fatura.id);
      return [
        String(fatura.numero_fatura || ''),
        fatura.transportadora || '',
        cnpjFormatado(fatura.cnpj_transportadora),
        resumoOrigensFaturas.get(fatura.id)?.principal || '',
        data(fatura.data_emissao),
        data(fatura.data_vencimento),
        fatura.data_vencimento ? (diasAte(fatura.data_vencimento) ?? '') : '',
        numero(fatura.valor_fatura),
        numero(fatura.ctes_auditados || fatura.ctes_vinculados),
        numero(fatura.ctes_totais),
        faturaTotalmenteAuditada(fatura, ent) ? 'Sim' : 'Não',
        ent ? numero(ent.maior) : '',
        ent ? numero(ent.menor) : '',
        ent ? numero(descontoConformeEscolha(ent.maior, ent.menor, considera)) : '',
        entrega,
        ent && ent.pendentes != null ? numero(ent.pendentes) : '',
        fatura.auditor_nome || 'Sem auditor',
        nomeStatus(fatura.status),
        ROTULO_PAGAMENTO[situacaoPagamentoFatura(fatura)] || '',
        data(fatura.data_pagamento),
        fatura.partida || '',
        ROTULO_FORNECEDOR[fatura.confirmacao_transportador_status] || 'Laudo não enviado',
        repetida ? `Sim (${repetida.total}x)` : '',
      ];
    });
    const ws = XS.utils.aoa_to_sheet([cabecalho, ...linhas], { cellDates: true });
    const CONTAB = '_-"R$"\\ * #,##0.00_-;\\-"R$"\\ * #,##0.00_-;_-"R$"\\ * "-"??_-;_-@_-';
    const fonte = (extra = {}) => ({ name: 'Calibri', sz: 11, color: { rgb: 'FF1F2937' }, ...extra });
    const preenche = (rgb) => ({ patternType: 'solid', fgColor: { rgb }, bgColor: { rgb } });
    const borda = { style: 'thin', color: { rgb: 'FFD1D5DB' } };
    const bordas = { top: borda, bottom: borda, left: borda, right: borda };
    const totalColunas = cabecalho.length;
    for (let col = 0; col < totalColunas; col += 1) {
      const ref = XS.utils.encode_cell({ r: 0, c: col });
      ws[ref].s = { font: fonte({ bold: true, color: { rgb: 'FFFFFFFF' } }), fill: preenche('FF1E3A8A'), alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: bordas };
    }
    linhas.forEach((_, i) => {
      const fundo = preenche(i % 2 === 0 ? 'FFFFFFFF' : 'FFF1F5F9');
      for (let col = 0; col < totalColunas; col += 1) {
        const ref = XS.utils.encode_cell({ r: i + 1, c: col });
        if (!ws[ref]) ws[ref] = { t: 's', v: '' };
        const centraliza = col >= 8 && !colunasMoeda.includes(col);
        ws[ref].s = { font: fonte(), fill: fundo, border: bordas, alignment: { vertical: 'center', horizontal: centraliza ? 'center' : colunasMoeda.includes(col) ? 'right' : 'left' } };
        if (colunasMoeda.includes(col) && ws[ref].t === 'n') ws[ref].z = CONTAB;
        if (colunasData.includes(col) && ws[ref].t === 'd') ws[ref].z = 'dd/mm/yyyy';
      }
    });
    ws['!cols'] = [12, 34, 20, 22, 12, 12, 10, 16, 11, 10, 11, 17, 17, 16, 16, 11, 26, 22, 20, 13, 14, 18, 12].map((wch) => ({ wch }));
    ws['!rows'] = [{ hpt: 32 }];
    const ultimaLinha = linhas.length + 1;
    ws['!autofilter'] = { ref: `A1:${XS.utils.encode_col(totalColunas - 1)}${ultimaLinha}` };
    ws['!views'] = [{ state: 'frozen', ySplit: 1 }];
    ws['!ref'] = `A1:${XS.utils.encode_col(totalColunas - 1)}${ultimaLinha}`;
    const wb = XS.utils.book_new();
    XS.utils.book_append_sheet(wb, ws, 'Faturas');
    XS.writeFile(wb, `faturas-auditoria-${new Date().toISOString().slice(0, 10)}.xlsx`, { cellDates: true });
  };

  const todasFiltradasSelecionadas = lista.length > 0 && lista.every((item) => selecionadasIds.includes(item.id));
  const alternarSelecaoFiltradas = () => {
    if (todasFiltradasSelecionadas) {
      const idsVisiveis = new Set(lista.map((item) => item.id));
      setSelecionadasIds((atual) => atual.filter((id) => !idsVisiveis.has(id)));
    } else {
      setSelecionadasIds((atual) => [...new Set([...atual, ...lista.map((item) => item.id)])]);
    }
  };

  const faturasSelecionadas = state.faturas.filter((item) => selecionadasIds.includes(item.id));

  // Selecionar uma fatura tambem garante o mesmo resumo exato usado pela lista
  // e pela liberacao. Nao reaproveita state.detalhes nem agregados gravados.
  const idsSelecionadasSemResumo = faturasSelecionadas.filter((item) => !entregaDe(item)).map((item) => item.id).join('|');
  useEffect(() => {
    if (!idsSelecionadasSemResumo) return undefined;
    const ids = idsSelecionadasSemResumo.split('|');
    const carimbos = new Map(state.faturas.map((item) => [item.id, item.updated_at || '']));
    let ativo = true;
    resumirFaturasExato(ids)
      .then((parte) => {
        parte.forEach((ent, id) => parte.set(id, { ...ent, stamp: carimbos.get(id) ?? '' }));
        if (ativo) setEntregaFaturas((atual) => new Map([...atual, ...parte]));
      })
      .catch((error) => { if (ativo) setErroEntregas(`Erro ao calcular faturas selecionadas: ${error.message || error}`); });
    return () => { ativo = false; };
  }, [idsSelecionadasSemResumo]);

  // Resumo das selecionadas: somente o snapshot exato usado pela lista.
  // Enquanto alguma fatura ainda carrega, nao mistura o parcial com valores
  // antigos gravados na fatura.
  const resumoSelecaoFaturas = useMemo(() => {
    let totalDescontarSel = 0;
    let ctes = 0, fretePago = 0, calculoAmd = 0, cobrancaAcima = 0, cobrancaAbaixo = 0, semCalculo = 0, tolerancia = 0, divergentes = 0;
    let completos = 0;
    faturasSelecionadas.forEach((fatura) => {
      const resumo = entregaDe(fatura);
      if (!resumo) return;
      completos += 1;
      totalDescontarSel += descontoConformeEscolha(resumo.maior, resumo.menor, faturaConsideraMenor(fatura));
      ctes += Number(resumo.total || 0);
      fretePago += Number(resumo.fretePago || 0);
      calculoAmd += Number(resumo.calculoAmd || 0);
      cobrancaAcima += Number(resumo.maior || 0);
      cobrancaAbaixo += Number(resumo.menor || 0);
      semCalculo += Number(resumo.semCalculo || 0);
      divergentes += Number(resumo.divergentes || 0);
      tolerancia += Math.max(0, Number(resumo.calculados || 0) - Number(resumo.divergentes || 0));
    });
    return {
      faturas: faturasSelecionadas.length,
      carregando: completos !== faturasSelecionadas.length,
      ctes,
      fretePago,
      calculoAmd,
      cobrancaAcima,
      cobrancaAbaixo,
      totalDescontar: totalDescontarSel,
      semCalculo,
      tolerancia,
      divergentes,
    };
  }, [faturasSelecionadas, entregaFaturas]);

  const faturasComCobrancaAMaior = (resumos = modalLiberacaoLote?.resumosExatos) => faturasSelecionadas.filter((item) => {
    const exato = resumos?.get(item.id) || entregaDe(item);
    return exato && descontoConformeEscolha(exato.maior, exato.menor, faturaConsideraMenor(item)) > TOLERANCIA_DESCONTO_PENDENTE;
  });

  const abrirLiberacaoLote = async () => {
    if (!faturasSelecionadas.length) return;
    setRecalculandoLote(true);
    setMensagemImportacao('Conferindo os valores exatos antes da liberacao...');
    try {
      const resumos = await resumirFaturasExato(faturasSelecionadas.map((item) => item.id));
      const carimbos = new Map(faturasSelecionadas.map((item) => [item.id, item.updated_at || '']));
      resumos.forEach((ent, id) => resumos.set(id, { ...ent, stamp: carimbos.get(id) ?? '' }));
      setEntregaFaturas((atual) => new Map([...atual, ...resumos]));
      setMensagemImportacao('');
      setModalLiberacaoLote({ descontar: '', motivo: '', observacao: '', erro: '', resumosExatos: resumos });
    } catch (error) {
      setMensagemImportacao(`Nao foi possivel conferir os valores para liberar: ${error.message || error}`);
    } finally {
      setRecalculandoLote(false);
    }
  };

  const confirmarLiberacaoLote = () => {
    const { descontar, motivo, observacao } = modalLiberacaoLote;
    const exige = faturasComCobrancaAMaior().length > 0;
    if (exige && !descontar) { setModalLiberacaoLote((p) => ({ ...p, erro: 'Responda se o valor sera descontado (Sim ou Nao).' })); return; }
    if (exige && descontar === 'NAO' && String(motivo).trim().length < 10) { setModalLiberacaoLote((p) => ({ ...p, erro: 'Informe o motivo de nao descontar (minimo 10 caracteres).' })); return; }
    const texto = [
      descontar ? `[DESCONTO: ${descontar === 'SIM' ? 'SIM' : 'NAO'}]` : '',
      descontar === 'NAO' ? `Motivo de nao descontar: ${String(motivo).trim()}.` : '',
      String(observacao).trim() ? `Obs.: ${String(observacao).trim()}` : '',
    ].filter(Boolean).join(' ');
    setModalLiberacaoLote(null);
    atualizarFaturasEmMassa('liberar', texto);
  };

  const atualizarFaturasEmMassa = async (tipo, respostaAuditor = '') => {
    if (!faturasSelecionadas.length) return;
    if (tipo === 'liberar') {
      // Mesmas regras do Diagnostico: a logica fica em liberarFaturasEmLote.
      setMensagemImportacao('');
      setRecalculandoLote(true);
      setProgressoLote(null);
      try {
        const r = await liberarFaturasEmLote({ state, faturas: faturasSelecionadas, respostaAuditor, sessao, aoProgredir: setProgressoLote });
        onState(r.next);
        setMensagemImportacao(r.mensagem);
      } catch (error) {
        setMensagemImportacao(`Erro na edicao em massa: ${error.message}`);
      } finally {
        setRecalculandoLote(false);
        setProgressoLote(null);
      }
      return;
    }
    setMensagemImportacao('');
    setRecalculandoLote(true);
    setProgressoLote(null);
    try {
      let next = state;
      for (let i = 0; i < faturasSelecionadas.length; i += 1) {
        const fatura = next.faturas.find((item) => item.id === faturasSelecionadas[i].id) || faturasSelecionadas[i];
        setProgressoLote({ etapa: 'atualizando_faturas_lote', carregados: i + 1, total: faturasSelecionadas.length });
        let payload = { ...fatura };
        let evento = {
          acao: 'EDICAO_EM_MASSA',
          descricao: 'Fatura atualizada em massa.',
          usuario_nome: sessao?.nome || sessao?.email || 'Usuario local',
          usuario_email: sessao?.email || '',
        };
        if (tipo === 'auditor') {
          if (!auditorLote.trim()) throw new Error('Informe o auditor para aplicar em massa.');
          payload = { ...payload, auditor_nome: auditorLote.trim(), auditor_email: emailAuditorLote.trim() };
          evento = { ...evento, acao: 'AUDITOR_ATRIBUIDO_EM_MASSA', descricao: `Auditor atribuido em massa: ${auditorLote.trim()}.` };
        }
        if (tipo === 'status') {
          if (!statusLote) throw new Error('Selecione um status para aplicar em massa.');
          payload = { ...payload, status: statusLote };
          evento = { ...evento, acao: 'STATUS_EM_MASSA', status_anterior: fatura.status, status_novo: statusLote, descricao: `Status aplicado em massa: ${nomeStatus(statusLote)}.` };
        }
        next = await atualizarFaturaAuditoria(next, payload, evento);
      }
      onState(next);
      setMensagemImportacao(
        `${faturasSelecionadas.length} fatura(s) atualizada(s) em massa.`,
      );
    } catch (error) {
      setMensagemImportacao(`Erro na edicao em massa: ${error.message}`);
    } finally {
      setRecalculandoLote(false);
      setProgressoLote(null);
    }
  };

  const baixarLaudoFaturasSelecionadas = async (tipoLaudo = 'transportador', opcoesEnvio = {}) => {
    if (!faturasSelecionadas.length) {
      setMensagemImportacao('Selecione uma ou mais faturas para gerar o laudo consolidado.');
      opcoesEnvio.aoConcluir?.({ ok: false, erro: 'Nenhuma fatura selecionada.' });
      return;
    }
    // Laudo pro transportador tem que ser de um fornecedor por vez — misturar
    // faturas de transportadoras diferentes no mesmo arquivo confunde quem
    // recebe (e o link de confirmacao por fatura nao resolve isso sozinho).
    if (tipoLaudo === 'transportador') {
      // Mesmo fornecedor = mesmo nome apos o vinculo de Ferramentas OU mesma raiz
      // de CNPJ (a razao social varia entre faturas do mesmo fornecedor).
      let vinculosLaudo = mapaVinculosLaudo;
      if (!vinculosLaudo) {
        vinculosLaudo = criarMapaVinculosTransportadoras(await carregarVinculosTransportadoras().catch(() => []));
        setMapaVinculosLaudo(vinculosLaudo);
      }
      const grupoDe = new Map();
      const achar = (chave) => { let atual = chave; while (grupoDe.get(atual) !== atual) atual = grupoDe.get(atual); return atual; };
      const unir = (a, b) => {
        [a, b].forEach((chave) => { if (!grupoDe.has(chave)) grupoDe.set(chave, chave); });
        grupoDe.set(achar(a), achar(b));
      };
      faturasSelecionadas.forEach((item) => {
        const nome = `N:${normalizarNomeTransportadora(aplicarVinculoTransportadora(item.transportadora, vinculosLaudo) || item.transportadora)}`;
        const raiz = obterRaizCnpj(item.cnpj_transportadora);
        unir(nome, raiz && raizCnpjValida(raiz) ? `C:${raiz}` : nome);
      });
      const gruposDistintos = new Set(faturasSelecionadas.map((item) => achar(`N:${normalizarNomeTransportadora(aplicarVinculoTransportadora(item.transportadora, vinculosLaudo) || item.transportadora)}`)));
      if (gruposDistintos.size > 1) {
        const transportadorasDistintas = [...new Set(faturasSelecionadas.map((item) => item.transportadora))];
        setMensagemImportacao(`Selecione faturas de um unico fornecedor por vez para gerar o laudo transportador. Nomes sem vinculo em Ferramentas e com CNPJ diferente: ${transportadorasDistintas.join(', ')}.`);
        return;
      }
    }
    setRecalculandoLote(true);
    setProgressoLote(null);
    try {
      const toleranciaLaudo = carregarToleranciaAuditoria();
      const laudoTransportador = tipoLaudo === 'transportador';
      const opts = { ...opcoesLaudoTransportadorLote, transportador: laudoTransportador };
      const blocos = [];
      const detalhesExatosPorFatura = await carregarDetalhesExatosFaturas(faturasSelecionadas.map((item) => item.id));
      // Trava do envio por e-mail: CT-e sem calculo e fora da base de CT-es (nao localizado) nunca vai em laudo
      // para a transportadora (o laudo sairia com esse CT-e sem auditar, "0 divergencias"). Na duvida (falha
      // ao consultar a base) tambem nao envia. O auditor resolve em "Para revisar" e reavalia.
      if (laudoTransportador && opcoesEnvio.enviarEmail) {
        const semCalculoLote = faturasSelecionadas.flatMap((fat) => (detalhesExatosPorFatura.get(fat.id) || [])
          .filter((d) => !(Number(d.calculado_frete || 0) > 0) && !ehLinhaNfse(d))
          .map((d) => ({ fat, d })));
        if (semCalculoLote.length) {
          let refsBase;
          let erroBase = '';
          try {
            refsBase = await buscarReferenciaCtes(semCalculoLote.flatMap(({ d }) => [d.chave_cte, d.numero_cte]), { lancarErro: true });
          } catch (erroConsulta) {
            erroBase = erroConsulta?.message || String(erroConsulta);
          }
          const foraDaBase = erroBase ? semCalculoLote : semCalculoLote.filter(({ d }) => (
            normalizarChaveCte(d.chave_cte).length !== 44
            || !(refsBase.get(normalizarChaveCte(d.chave_cte)) || refsBase.get(normalizarChaveCte(d.numero_cte)))
          ));
          if (foraDaBase.length) {
            const porFatura = new Map();
            foraDaBase.forEach(({ fat, d }) => porFatura.set(fat.numero_fatura, [...(porFatura.get(fat.numero_fatura) || []), d.numero_cte || String(d.chave_cte || '').slice(25, 34) || '?']));
            const lista = [...porFatura].map(([numero, ctes]) => `fatura ${numero}: ${ctes.slice(0, 5).join(', ')}${ctes.length > 5 ? '...' : ''}`).join(' | ');
            const texto = `Laudo NAO enviado: CT-e sem calculo e nao localizado na base (${lista}). ${erroBase ? `Falha ao consultar a base (${erroBase}). ` : ''}Importe o XML / atualize a base de CT-es e use "Reavaliar agora" no robo: a fatura cai em "Para revisar" (CT-e faltando) em vez de gerar laudo.`;
            setMensagemImportacao(texto);
            opcoesEnvio.aoConcluir?.({ ok: false, erro: texto });
            return;
          }
        }
      }
      // CT-es sem vinculo de NF apontados pelo Robo Auditor: entram no laudo do transportador para serem retirados da fatura.
      const semNfPorFatura = new Map();
      if (laudoTransportador) {
        try {
          const { data: execsSemNf } = await getSupabaseClient().from('auditor_robo_execucoes').select('fatura_id,ctes_sem_nf')
            .in('fatura_id', faturasSelecionadas.map((item) => String(item.id)));
          (execsSemNf || []).forEach((e) => { const l = ctesSemNfDe(e); if (l.length) semNfPorFatura.set(String(e.fatura_id), l); });
        } catch { /* sem a coluna (migration) ou sem o robo: laudo sai sem o aviso */ }
      }
      const semNfDoBloco = (fatura) => semNfPorFatura.get(String(fatura.id)) || [];
      const descontoSemNf = (fatura) => semNfDoBloco(fatura).reduce((a, c) => a + Number(c.valor_frete || 0) - Math.max(Number(c.diferenca_incluida || 0), 0), 0);
      // Link de confirmacao e por fatura (nao um so pro lote inteiro) — cada
      // fatura e um documento distinto que o transportador confirma sozinho.
      let estadoComLinks = state;
      for (let i = 0; i < faturasSelecionadas.length; i += 1) {
        const fatura = faturasSelecionadas[i];
        setProgressoLote({ etapa: 'montando_laudo', carregados: i + 1, total: faturasSelecionadas.length });
        const detalhesUnicos = detalhesExatosPorFatura.get(fatura.id) || [];
        const refs = await buscarReferenciaCtes(detalhesUnicos.flatMap((item) => [item.chave_cte, item.numero_cte]), { comDetalhes: true });
        const detalhesLaudo = detalhesUnicos.map((item) => {
          const base = refs.get(normalizarChaveCte(item.chave_cte)) || refs.get(normalizarChaveCte(item.numero_cte));
          // O item ja foi mesclado com a auditoria e com saldo autorizado. Aqui
          // acrescenta apenas o detalhamento do calculo para nao apagar o saldo.
          return {
            ...item,
            detalhes_calculo: base?.detalhes_calculo || item.detalhes_calculo,
            chave_nfe: item.chave_nfe || base?.chave_nfe,
          };
        });
        let linkConfirmacao = '';
        let faturaAtual = fatura;
        if (laudoTransportador) {
          try {
            const faturaViva = estadoComLinks.faturas.find((item) => item.id === fatura.id) || fatura;
            const resultado = await gerarLinkConfirmacaoFatura(estadoComLinks, faturaViva);
            estadoComLinks = resultado.state;
            linkConfirmacao = resultado.url;
            faturaAtual = estadoComLinks.faturas.find((item) => item.id === fatura.id) || fatura;
          } catch (erroLink) {
            // Nao trava o laudo inteiro por causa de um link — fatura fica sem botao de confirmacao.
          }
          if (!STATUS_NAO_REGREDIR_LAUDO.has(faturaAtual.status)) {
            estadoComLinks = await atualizarFaturaAuditoria(estadoComLinks, {
              ...faturaAtual,
              status: 'AGUARDANDO_TRANSPORTADORA',
            }, {
              acao: 'STATUS_ALTERADO',
              status_anterior: faturaAtual.status,
              status_novo: 'AGUARDANDO_TRANSPORTADORA',
              // Acionado pelo Robo (botao do consolidado / e-mail apos o OK): a acao conta para o Robo Auditor
              // na produtividade, e quem clicou fica registrado na descricao.
              descricao: opcoesEnvio.viaRobo
                ? `[VIA ROBO] Laudo enviado ao transportador (lote) pelo Robo Auditor — aguardando confirmacao. Acionado por ${sessao?.nome || sessao?.email || 'usuario'}.`
                : 'Laudo enviado ao transportador (lote) — aguardando confirmacao.',
              usuario_nome: opcoesEnvio.viaRobo ? 'Robo Auditor' : (sessao?.nome || sessao?.email || 'Usuario local'),
              usuario_email: opcoesEnvio.viaRobo ? '' : (sessao?.email || ''),
            });
            faturaAtual = estadoComLinks.faturas.find((item) => item.id === fatura.id) || faturaAtual;
          }
        }
        if (laudoTransportador) {
          const resumoBlocoLaudo = resumirDetalhesAuditoria(aplicarMascaraLaudoTransportador(detalhesLaudo, opts, carregarToleranciaAuditoria()), carregarToleranciaAuditoria());
          await registrarNumerosLaudoConfirmacao(fatura.id, {
            calculado: resumoBlocoLaudo.calculoAmd,
            desconto: descontoConformeEscolha(resumoBlocoLaudo.cobrancaAcima, resumoBlocoLaudo.cobrancaAbaixo, faturaConsideraMenor(faturaAtual)) + descontoSemNf(fatura),
          });
        }
        blocos.push({ fatura: faturaAtual, detalhes: detalhesLaudo, linkConfirmacao });
      }
      if (laudoTransportador) onState(estadoComLinks);
      const todosDetalhes = blocos.flatMap((bloco) => bloco.detalhes);
      // Mesmo aviso de "CT-e sem entrega comprovada" do laudo de fatura
      // individual — no laudo em lote a decisao (liberar/questionar varias
      // faturas de uma vez) tambem depende de saber quem ainda nao entregou.
      setProgressoLote({ etapa: 'consultando_entregas', carregados: faturasSelecionadas.length, total: faturasSelecionadas.length });
      let entregaCtesLote = null;
      try {
        entregaCtesLote = await buscarStatusEntregaCtes(todosDetalhes);
      } catch (erroEntrega) {
        entregaCtesLote = null;
      }
      const semEntregaGeral = entregaCtesLote
        ? todosDetalhes.filter((item) => entregaCtesLote.get(chaveEntregaRegistro(item))?.status !== STATUS_ENTREGA.ENTREGUE)
        : [];
      const linhasParaResumo = aplicarMascaraLaudoTransportador(todosDetalhes, opts, toleranciaLaudo);
      const resumoGeral = resumirDetalhesAuditoria(linhasParaResumo, toleranciaLaudo);
      const totalDescontarGeral = blocos.reduce((acc, bloco) => {
        const linhasBloco = aplicarMascaraLaudoTransportador(bloco.detalhes, opts, toleranciaLaudo);
        const resumoBloco = resumirDetalhesAuditoria(linhasBloco, toleranciaLaudo);
        return acc + descontoConformeEscolha(
          resumoBloco.cobrancaAcima,
          resumoBloco.cobrancaAbaixo,
          faturaConsideraMenor(bloco.fatura),
        ) + descontoSemNf(bloco.fatura);
      }, 0);
      const semNfGeral = blocos.flatMap((bloco) => semNfDoBloco(bloco.fatura).map((c) => ({ ...c, fatura: bloco.fatura.numero_fatura, url: bloco.linkConfirmacao ? `${bloco.linkConfirmacao}#sem-nf` : '' })));
      const transportadoras = [...new Set(faturasSelecionadas.map((f) => f.transportadora).filter(Boolean))].join(', ');
      const cards = [
        ['Faturas', faturasSelecionadas.length],
        ['CT-es', resumoGeral.total],
        ['Divergentes', resumoGeral.divergentes],
        ['Sem calculo', resumoGeral.semCalculo],
        ['Frete pago', dinheiro(resumoGeral.fretePago)],
        ['Calculo AMD', dinheiro(resumoGeral.calculoAmd)],
        ['Cobranca acima', dinheiro(resumoGeral.cobrancaAcima)],
        ['Cobranca abaixo', dinheiro(resumoGeral.cobrancaAbaixo)],
        ['Total a descontar', dinheiro(totalDescontarGeral)],
        ['Sem entrega', semEntregaGeral.length],
        ...(semNfGeral.length ? [['CT-e sem vinculo NF (retirar)', semNfGeral.length]] : []),
      ];
      if (laudoTransportador) {
        for (const bloco of blocos) {
          if (!bloco.linkConfirmacao) continue;
          const mascarados = aplicarMascaraLaudoTransportador(bloco.detalhes, opts, toleranciaLaudo);
          await salvarDivergenciasFatura(bloco.fatura, ctesCobrancaAcima(mascarados, (dif) => dentroDaToleranciaAuditoria(dif, toleranciaLaudo)));
        }
      }
      const portaisEntregaLote = [];
      if (laudoTransportador && entregaCtesLote) {
        for (const bloco of blocos) {
          const link = urlPortalEntrega(bloco.linkConfirmacao);
          const pend = bloco.detalhes.filter((item) => entregaCtesLote.get(chaveEntregaRegistro(item))?.status !== STATUS_ENTREGA.ENTREGUE);
          if (!link || !pend.length) continue;
          await salvarPendenciasEntrega(bloco.fatura, pend.map((item) => ({ ...item, entrega_status: entregaCtesLote.get(chaveEntregaRegistro(item))?.status })));
          portaisEntregaLote.push({ numero: bloco.fatura.numero_fatura, url: link, total: pend.length });
        }
      }
      const blocoSemNfLote = semNfGeral.length
        ? `<div style="margin:0 0 14px;padding:14px 18px;background:#fef2f2;border:2px solid #dc2626;border-radius:10px;color:#7f1d1d"><strong>⛔ ${semNfGeral.length} CT-e(s) sem vinculo com a nota fiscal — retirar da fatura ou justificar</strong><p style="margin:6px 0 8px;font-size:13px">Estes CT-es nao trazem a chave da NF-e dentro do CT-e. O vinculo do CT-e com a nota fiscal e obrigatorio, por isso nao podemos pagar estes CT-es: retire-os da fatura, emita um CT-e novo com a nota fiscal vinculada e reenvie a fatura corrigida. O valor deles esta incluido no total a descontar.</p><p style="margin:0 0 8px;font-size:13px">Clique em <b>Responder</b> para: <b>autorizar a retirada</b> (a fatura e atualizada na hora, sem o CT-e, e voce informa se vai emitir novo boleto ou se a cobranca e por Pix/deposito) ou, se for <b>CT-e complementar</b>, informar a chave do CT-e original.</p><table style="border-collapse:collapse;font-size:12px;background:#fff"><thead><tr><th style="padding:4px 8px;border:1px solid #fca5a5;text-align:left">Fatura</th><th style="padding:4px 8px;border:1px solid #fca5a5;text-align:left">CT-e</th><th style="padding:4px 8px;border:1px solid #fca5a5;text-align:left">Chave do CT-e</th><th style="padding:4px 8px;border:1px solid #fca5a5;text-align:right">Valor cobrado</th><th style="padding:4px 8px;border:1px solid #fca5a5"></th></tr></thead><tbody>${semNfGeral.map((c) => `<tr><td style="padding:4px 8px;border:1px solid #fca5a5">${escapeHtmlAuditoria(c.fatura || '')}</td><td style="padding:4px 8px;border:1px solid #fca5a5">${escapeHtmlAuditoria(c.numero_cte || '-')}</td><td style="padding:4px 8px;border:1px solid #fca5a5;font-family:monospace">${escapeHtmlAuditoria(c.chave_cte || '')}</td><td style="padding:4px 8px;border:1px solid #fca5a5;text-align:right">${dinheiro(c.valor_frete)}</td><td style="padding:4px 8px;border:1px solid #fca5a5">${c.url ? `<a href="${escapeHtmlAuditoria(c.url)}" target="_blank" rel="noopener" style="background:#b91c1c;color:#fff;font-weight:700;padding:5px 10px;border-radius:6px;text-decoration:none;white-space:nowrap">Responder: retirar ou justificar</a>` : ''}</td></tr>`).join('')}</tbody></table></div>`
        : '';
      const blocoEntregaLote = semEntregaGeral.length
        ? `<div style="margin:0 0 14px;padding:14px 18px;background:#fef2f2;border:1px solid #fca5a5;border-radius:10px;color:#7f1d1d"><details><summary style="cursor:pointer;font-weight:700">⚠ ${semEntregaGeral.length} CT-e(s) sem entrega comprovada no lote — clique para ver os detalhes</summary><p style="margin:6px 0 0;font-size:13px">O pagamento so deve ser liberado com todos os CT-es entregues. CT-es: <b>${semEntregaGeral.map((item) => `${escapeHtmlAuditoria(item.numero_cte || item.chave_cte || '-')}${entregaCtesLote?.get(chaveEntregaRegistro(item))?.status === STATUS_ENTREGA.NAO_ENTREGUE ? ' (não entregue)' : ' (sem rastreamento)'}`).join(' · ')}</b></p></details>${portaisEntregaLote.map((portal) => botaoPortalEntrega(portal.url, `Responder entregas — fatura ${portal.numero} (${portal.total} CT-e)`)).join('')}</div>`
        : (entregaCtesLote ? '' : `<div style="margin:0 0 14px;padding:14px 18px;background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;color:#7c2d12"><strong>⚠ Nao foi possivel consultar o status de entrega dos CT-es deste lote.</strong></div>`);
      // Laudo hierarquico: uma linha por fatura, expande CT-es; cada CT-e
      // expande o detalhe do calculo. Tudo fechado por padrao.
      const linhasFatura = blocos.map((bloco, idxFatura) => {
        const grupoId = `grp-fat-${idxFatura}`;
        const linhasCteMascaradas = bloco.detalhes.map((item) => ({ item, ...prepararLinhaLaudoTransportador(item, opts, toleranciaLaudo) }));
        const cobradoFatura = bloco.detalhes.reduce((acc, item) => acc + Number(item.valor_frete || 0), 0);
        const amdFaturaPublico = linhasCteMascaradas.reduce((acc, l) => acc + l.calculadoPublico, 0);
        const diffFaturaPublico = linhasCteMascaradas.reduce((acc, l) => acc + l.diffPublico, 0);
        const origens = [...new Set(bloco.detalhes.map((item) => item.cidade_origem || item.origem).filter(Boolean))];
        const resumoOrigem = origens.length > 1 ? `${origens[0]} +${origens.length - 1} origem(ns)` : (origens[0] || '-');
        const linhasCteHtml = linhasCteMascaradas.map((linha, idxCte) => {
          const item = linha.item;
          const detalheId = `cte-${idxFatura}-${idxCte}`;
          const origemCte = item.cidade_origem || item.origem;
          const destinoCte = item.cidade_destino || item.destino;
          const rota = origemCte || destinoCte
            ? `${origemCte || '-'}/${item.uf_origem || ''} -> ${destinoCte || '-'}/${item.uf_destino || ''}`
            : '-';
          const pesoCte = Number(item.peso || 0);
          const statusEntregaCte = entregaCtesLote?.get(chaveEntregaRegistro(item))?.status;
          const entregaTexto = !entregaCtesLote ? '...' : (statusEntregaCte ? escapeHtmlAuditoria(ROTULO_ENTREGA[statusEntregaCte] || statusEntregaCte) : 'Sem rastreamento');
          return `
          <tr class="main-row"${linha.semCalculo ? ' style="background:#fff7ed"' : ''} onclick="toggleDetail('${detalheId}')">
            <td>${escapeHtmlAuditoria(item.numero_cte || '-')}</td>
            <td>${escapeHtmlAuditoria(item.chave_cte || '-')}</td>
            <td>${escapeHtmlAuditoria(rota)}</td>
            <td>${escapeHtmlAuditoria(item.canal || '-')}</td>
            <td>${pesoCte > 0 ? `${numeroFmt(pesoCte, 3)} kg` : '-'}</td>
            <td>${dinheiro(item.valor_frete)}</td>
            <td>${Number(item.calculado_frete || 0) ? dinheiro(linha.calculadoPublico) : '-'}</td>
            <td>${dinheiro(linha.diffPublico)}</td>
            <td>${escapeHtmlAuditoria(linha.statusPublico)}</td>
            <td style="${statusEntregaCte === STATUS_ENTREGA.ENTREGUE ? 'color:#166534;font-weight:700' : 'color:#b91c1c;font-weight:700'}">${entregaTexto}</td>
          </tr>
          <tr id="${detalheId}" class="detail-row"><td colspan="10">${detalhesCalculoHtmlFatura(item, { masked: linha.masked, calculadoPublico: linha.calculadoPublico, diffPublico: linha.diffPublico, descontoSemTabela: linha.descontoSemTabela })}</td></tr>`;
        }).join('');
        const confirmadaBloco = bloco.fatura.confirmacao_transportador_status === 'APROVADO';
        const tokenBloco = bloco.linkConfirmacao ? bloco.linkConfirmacao.split('/').pop() : '';
        const confirmacaoCelula = confirmadaBloco
          ? '<span style="color:#166534;font-weight:700">✓ Confirmada</span>'
          : (bloco.linkConfirmacao
            ? `<a href="${escapeHtmlAuditoria(bloco.linkConfirmacao)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" style="background:#0f6b3e;color:#fff;font-weight:700;padding:6px 12px;border-radius:7px;text-decoration:none;white-space:nowrap;font-size:11px">OK, confirmar</a> <a href="${escapeHtmlAuditoria(bloco.linkConfirmacao)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" style="background:#b45309;color:#fff;font-weight:700;padding:6px 12px;border-radius:7px;text-decoration:none;white-space:nowrap;font-size:11px">Contestar</a>`
            : '<span style="color:#94a3b8">—</span>');
        return `
        <tr class="main-row" onclick="toggleDetail('${grupoId}')">
          <td>${escapeHtmlAuditoria(bloco.fatura.numero_fatura || '-')}</td>
          <td>${escapeHtmlAuditoria(bloco.fatura.transportadora || '-')}</td>
          <td>${dinheiro(cobradoFatura)}</td>
          <td>${dinheiro(amdFaturaPublico)}</td>
          <td>${dinheiro(diffFaturaPublico)}</td>
          <td>${numeroFmt(bloco.detalhes.length)}</td>
          <td>${escapeHtmlAuditoria(resumoOrigem)}</td>
          <td onclick="event.stopPropagation()" id="conf-cel-${idxFatura}" data-token="${escapeHtmlAuditoria(tokenBloco)}" data-confirmada="${confirmadaBloco ? '1' : '0'}">${confirmacaoCelula}</td>
        </tr>
        <tr id="${grupoId}" class="detail-row"><td colspan="8">
          <table><thead><tr><th>CT-e</th><th>Chave</th><th>Rota</th><th>Canal</th><th>Peso</th><th>Frete pago</th><th>Calculo AMD</th><th>Diferenca</th><th>Status</th><th>Entrega</th></tr></thead>
          <tbody>${linhasCteHtml || '<tr><td colspan="10">Nenhum CT-e nesta fatura.</td></tr>'}</tbody></table>
        </td></tr>`;
      }).join('');
      const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8" />
        <title>Laudo consolidado de faturas</title>
        <script>document.documentElement.className+=' js';</script>
        <style>
          body{font-family:Arial,sans-serif;color:#061a44;margin:0;background:#f4f7fb}
          .hero{background:#071d49;color:white;padding:26px 34px}.wrap{padding:24px 34px}
          .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:18px 0}
          .card{border:1px solid #d6e0ef;border-radius:12px;background:white;padding:14px}.card span{display:block;color:#64748b;font-size:12px;font-weight:700}.card strong{display:block;font-size:22px;margin-top:6px}
          table{width:100%;border-collapse:collapse;background:white;border:1px solid #d6e0ef;border-radius:12px;overflow:hidden}th,td{border-bottom:1px solid #e5ebf5;padding:9px 10px;text-align:left;font-size:12px}th{background:#eef4ff}.main-row{cursor:pointer}.main-row:hover{background:#f8fbff}.detail-row{background:#fbfdff}.js .detail-row{display:none}.js .detail-row.open{display:table-row}.detail-row>td{padding:14px}.calc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}.calc-box{border:1px solid #dbe3ef;border-radius:10px;background:white;padding:12px}.calc-box h4{margin:0 0 8px}.calc-line{display:flex;justify-content:space-between;gap:12px;border-bottom:1px solid #e5ebf5;padding:4px 0}.calc-line span{color:#64748b}.calc-line strong{text-align:right}.calc-empty{color:#64748b}.note{padding:12px 14px;border-radius:8px;background:#eff6ff;color:#1e3a8a;margin:16px 0;font-size:13px;font-weight:600}
          .aviso-sem-js{padding:14px 16px;border-radius:10px;background:#fff7ed;border:2px solid #f59e0b;color:#7c2d12;margin:16px 0;font-size:14px;line-height:1.5}.js .aviso-sem-js{display:none}
          html:not(.js) .filters,html:not(.js) .report-actions,html:not(.js) .note{display:none}
          .report-actions{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:16px 0}
          .export-button{border:0;border-radius:8px;background:#0f6b3e;color:#fff;font-weight:700;padding:11px 16px;cursor:pointer;white-space:nowrap}
          .filters{display:grid;grid-template-columns:minmax(240px,2fr) minmax(170px,1fr) auto auto;align-items:end;gap:10px;padding:12px;margin:0 0 12px;background:#f8fafc;border:1px solid #d6e0ef;border-radius:9px}
          .filters label{display:flex;flex-direction:column;gap:5px;color:#475569;font-size:11px;font-weight:700}
          .filters input,.filters select{box-sizing:border-box;width:100%;border:1px solid #cbd5e1;border-radius:7px;background:#fff;padding:9px;color:#0f172a}
          .clear-button{border:1px solid #cbd5e1;border-radius:7px;background:#fff;padding:9px 12px;cursor:pointer}
          .filters strong{padding:9px 0;white-space:nowrap}
          .confirmar-todas{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
          .confirmar-todas input{padding:10px 12px;border:1px solid #cbd5e1;border-radius:8px;min-width:260px;font-size:13px}
          .confirm-all-button{border:0;border-radius:8px;background:#0f6b3e;color:#fff;font-weight:700;padding:11px 16px;cursor:pointer;white-space:nowrap}
          .confirm-all-button:disabled{background:#94a3b8;cursor:not-allowed}
          #confirmar-todas-resultado{font-size:12px;color:#334155;font-weight:600}
          @media(max-width:850px){.filters{grid-template-columns:1fr 1fr}.filters label:first-child{grid-column:1/-1}}
          @media print{.filters,.export-button,.confirmar-todas{display:none}}
        </style></head><body>
        <div class="hero"><h1>Laudo consolidado de faturas</h1><p>${escapeHtmlAuditoria(transportadoras || 'Transportadora')} - ${faturasSelecionadas.length} fatura(s) - gerado em ${new Date().toLocaleString('pt-BR')}</p></div>
        <div class="wrap"><div class="cards">${cards.map(([label, value]) => `<div class="card"><span>${escapeHtmlAuditoria(label)}</span><strong>${escapeHtmlAuditoria(value)}</strong></div>`).join('')}</div>
        ${blocoSemNfLote}
        ${blocoEntregaLote}
        <div class="aviso-sem-js"><strong>Voce esta vendo a pre-visualizacao do anexo.</strong> Aqui todos os CT-es e calculos ja aparecem abertos, mas filtros, "Exportar Excel" e "Confirmar todas" so funcionam com o arquivo aberto no navegador: <b>baixe o anexo (.html) e abra no Chrome ou Edge</b>. O Excel com todos os CT-es tambem segue anexado no e-mail (.xls). Para confirmar ou contestar use os botoes "OK, confirmar" / "Contestar" de cada fatura.</div>
        <div class="note">Clique em cima de qualquer fatura para ver os CT-es; clique em cima de um CT-e para abrir os detalhes completos do calculo (taxas, ICMS, base do frete etc.).</div>
        <div class="filters">
          <label>Buscar<input id="filtro-busca" type="search" placeholder="Fatura, transportadora ou origem" oninput="aplicarFiltros()"></label>
          <label>Situacao<select id="filtro-status" onchange="aplicarFiltros()">
            <option value="">Todas</option>
            <option value="DIVERGENTE">Somente divergentes</option>
            <option value="OK">Sem diferenca</option>
          </select></label>
          <button type="button" class="clear-button" onclick="limparFiltros()">Limpar filtros</button>
          <strong id="resultado-filtro"></strong>
        </div>
        <div class="report-actions">
          <button class="export-button" type="button" onclick="exportarExcel()">Exportar Excel</button>
          ${laudoTransportador ? `<div class="confirmar-todas">
            <input type="text" id="confirmar-todas-nome" placeholder="Seu nome — email@transportadora.com.br">
            <button type="button" class="confirm-all-button" onclick="confirmarTodas()">OK, confirmar todas as pendentes</button>
            <span id="confirmar-todas-resultado"></span>
          </div>` : ''}
        </div>
    <table><thead><tr><th>Fatura</th><th>Transportadora</th><th>Valor cobrado</th><th>Calculo AMD</th><th>Diferenca</th><th>CT-es</th><th>Origem</th><th>Confirmacao</th></tr></thead><tbody id="tabela-faturas-body">${linhasFatura || '<tr><td colspan="8">Nenhuma fatura selecionada.</td></tr>'}</tbody></table></div>
        <script>
          function toggleDetail(id){var el=document.getElementById(id);if(!el)return;el.style.display='';el.classList.toggle('open')}
          function normalizarFiltro(v){return String(v||'').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toUpperCase()}
          function aplicarFiltros(){
            var busca=normalizarFiltro(document.getElementById('filtro-busca').value);
            var status=document.getElementById('filtro-status').value;
            var visiveis=0;
            var linhas=document.querySelectorAll('#tabela-faturas-body > tr.main-row');
            linhas.forEach(function(row){
              var cols=row.cells;
              var texto=normalizarFiltro(row.textContent);
              var diferencaTexto=String(cols[4]&&cols[4].textContent||'').trim();
              var temDiferenca=diferencaTexto&&diferencaTexto!=='R$ 0,00'&&diferencaTexto!=='-R$ 0,00';
              var atendeStatus=!status||(status==='DIVERGENTE'?temDiferenca:!temDiferenca);
              var mostrar=(!busca||texto.includes(busca))&&atendeStatus;
              row.style.display=mostrar?'':'none';
              var detalhe=row.nextElementSibling;
              if(!mostrar&&detalhe&&detalhe.classList.contains('detail-row')){detalhe.style.display='none';detalhe.classList.remove('open')}
              if(mostrar)visiveis++;
            });
            document.getElementById('resultado-filtro').textContent=visiveis+' fatura(s) exibida(s)';
          }
          function limparFiltros(){
            document.getElementById('filtro-busca').value='';
            document.getElementById('filtro-status').value='';
            aplicarFiltros();
          }
          ${SCRIPT_EXCEL_LAUDO}
          function exportarExcel(){
            var tabela=document.getElementById('tabela-faturas-body').closest('table');
            var fixas=['Fatura','Transportadora','CT-e','Chave','Rota','Canal','Peso','Frete pago','Calculo AMD','Diferenca','Status','Entrega'];
            var regs=[];
            tabela.querySelectorAll('tbody > .main-row').forEach(function(fat){
              if(fat.style.display==='none')return;
              var grupo=fat.nextElementSibling;
              if(!grupo||!grupo.classList.contains('detail-row'))return;
              grupo.querySelectorAll('tbody .main-row').forEach(function(cte){
                var base=[fat.cells[0].textContent.trim(),fat.cells[1].textContent.trim()];
                for(var j=0;j<cte.cells.length;j++)base.push(cte.cells[j].textContent.trim());
                regs.push({base:base,mapa:mapaDetalheLaudo(cte.nextElementSibling)});
              });
            });
            gerarXlsLaudo(fixas,regs,'laudo-consolidado-faturas-${new Date().toISOString().slice(0, 10)}.xls');
          }
          function confirmarTodas(){
            var nomeInput=document.getElementById('confirmar-todas-nome');
            var resultado=document.getElementById('confirmar-todas-resultado');
            var botao=document.querySelector('.confirm-all-button');
            var nome=(nomeInput&&nomeInput.value||'').trim();
            if(!nome){resultado.textContent='Informe seu nome e e-mail antes de confirmar.';resultado.style.color='#b91c1c';return}
            var celulas=Array.from(document.querySelectorAll('[data-token]')).filter(function(el){return el.getAttribute('data-confirmada')!=='1'&&el.getAttribute('data-token')});
            var tokens=celulas.map(function(el){return el.getAttribute('data-token')});
            if(!tokens.length){resultado.textContent='Nenhuma fatura pendente para confirmar.';resultado.style.color='#334155';return}
            botao.disabled=true;
            resultado.style.color='#334155';
            resultado.textContent='Confirmando '+tokens.length+' fatura(s)...';
            fetch('${escapeHtmlAuditoria(`${urlBaseApp()}/api/portal-fatura-lote`)}', {
              method:'POST',
              headers:{'Content-Type':'application/json'},
              body:JSON.stringify({tokens:tokens,respondido_por:nome}),
            }).then(function(r){return r.json().then(function(data){return {ok:r.ok,data:data}})}).then(function(res){
              if(!res.ok){resultado.style.color='#b91c1c';resultado.textContent='Erro: '+(res.data&&res.data.erro||'nao foi possivel confirmar.');botao.disabled=false;return}
              var confirmados=Array.isArray(res.data.tokens_confirmados)?res.data.tokens_confirmados:tokens;
              celulas.forEach(function(el){
                if(confirmados.indexOf(el.getAttribute('data-token'))<0)return;
                el.setAttribute('data-confirmada','1');
                el.innerHTML='<span style="color:#166534;font-weight:700">✓ Confirmada</span>';
              });
              var bloq=res.data.bloqueadas_sem_nf||[];
              resultado.style.color=bloq.length?'#b45309':'#166534';
              resultado.textContent=res.data.confirmadas+' fatura(s) confirmada(s) com sucesso.'+(bloq.length?' Fatura(s) '+bloq.join(', ')+' nao confirmada(s): responda antes os CT-es sem NF (botao "Responder: retirar ou justificar").':'');
              botao.disabled=false;
            }).catch(function(erro){
              resultado.style.color='#b91c1c';
              resultado.textContent='Erro de conexao: '+erro.message;
              botao.disabled=false;
            });
          }
          aplicarFiltros();
        </script>
        </body></html>`;
      const nomeLaudoConsolidado = `laudo-consolidado-faturas-${new Date().toISOString().slice(0, 10)}.html`;
      // Envio por e-mail (Robo Auditor): nao baixa nada, manda o laudo pelo servidor.
      const enviarEmail = Boolean(opcoesEnvio.enviarEmail) && laudoTransportador;
      if (!enviarEmail) baixarArquivoAuditoria(html, nomeLaudoConsolidado, 'text/html;charset=utf-8');
      // Laudo do transportador: baixa tambem o rascunho de e-mail (.eml, abre
      // no Outlook) ja com resumo, passo a passo e o laudo anexado.
      if (laudoTransportador) {
        const corpoEmail = montarCorpoEmailLaudo({
          transportadora: transportadoras,
          faturas: blocos.map((bloco) => ({ numero: bloco.fatura.numero_fatura, url: bloco.linkConfirmacao })),
          totalCtes: resumoGeral.total,
          divergentes: resumoGeral.divergentes,
          semEntrega: semEntregaGeral.length,
          cobrancaAcima: resumoGeral.cobrancaAcima,
          totalDescontar: totalDescontarGeral,
          // Assinatura do e-mail e sempre "Auditoria de Fretes" (sem o nome de quem gerou o laudo).
          responderTodos: enviarEmail,
          semVinculoNf: semNfGeral,
        }, dinheiro);
        // Excel do laudo vai anexado junto: na pre-visualizacao do Outlook o botao "Exportar Excel" do HTML nao roda.
        let anexosExtrasLaudo = [];
        try {
          const xls = gerarXlsDoLaudoConsolidado(html);
          if (xls) anexosExtrasLaudo = [{ nome: nomeLaudoConsolidado.replace(/\.html$/, '.xls'), conteudo: xls }];
        } catch (erroXls) {
          console.warn('[laudo] Excel do anexo nao gerado:', erroXls?.message || erroXls);
        }
        const numerosFaturas = blocos.map((bloco) => bloco.fatura.numero_fatura).filter(Boolean);
        const assuntoEmail = `Laudo de auditoria de fretes${transportadoras ? ` - ${transportadoras}` : ''} - fatura(s) ${numerosFaturas.slice(0, 5).join(', ')}${numerosFaturas.length > 5 ? '...' : ''}`;
        if (enviarEmail) {
          setProgressoLote({ etapa: 'enviando_email', carregados: faturasSelecionadas.length, total: faturasSelecionadas.length });
          const r = await enviarLaudoPorEmail({
            faturaIds: faturasSelecionadas.map((item) => item.id),
            assunto: assuntoEmail,
            corpoHtml: corpoEmail,
            anexoHtml: html,
            anexoNome: nomeLaudoConsolidado,
            anexosExtras: anexosExtrasLaudo,
            origem: opcoesEnvio.origem || 'manual',
            reenvio: Boolean(opcoesEnvio.reenvio),
          });
          setMensagemImportacao(`Laudo de ${transportadoras || 'transportadora'} enviado por e-mail (${faturasSelecionadas.length} fatura(s)) para ${(r.para || []).join(', ')}${(r.copia || []).length ? ` — auditor em copia: ${r.copia.join(', ')}` : ''}.`);
          opcoesEnvio.aoConcluir?.({ ok: true, faturas: faturasSelecionadas.length, para: r.para, copia: r.copia });
        } else {
          const eml = montarEml({ assunto: assuntoEmail, corpoHtml: corpoEmail, anexoHtml: html, anexoNome: nomeLaudoConsolidado, anexosExtras: anexosExtrasLaudo });
          const nomeEmlConsolidado = `email-laudo-${slugArquivoEmail(transportadoras) || 'transportadora'}-${new Date().toISOString().slice(0, 10)}.eml`;
          setEmlLaudoPendente({ conteudo: eml, nome: nomeEmlConsolidado });
          setTimeout(() => {
            baixarArquivoAuditoria(eml, nomeEmlConsolidado, 'message/rfc822');
          }, 600);
        }
      }
      if (!enviarEmail) {
        setMensagemImportacao(`Laudo consolidado gerado com ${faturasSelecionadas.length} fatura(s).${laudoTransportador ? ' O e-mail pronto (.eml) também foi baixado: abra no Outlook, preencha o destinatário e envie.' : ''}`);
      }
    } catch (error) {
      setMensagemImportacao(`Erro ao gerar laudo consolidado: ${error.message}`);
      opcoesEnvio.aoConcluir?.({ ok: false, erro: error.message });
    } finally {
      setRecalculandoLote(false);
      setProgressoLote(null);
    }
  };

  // Hook fica ANTES do return antecipado do detalhe da fatura: se ficasse
  // depois, abrir uma fatura renderizava menos hooks e a tela ficava em branco.
  useEffect(() => {
    if (devolutivaJornadaAberta) {
      devolutivaJornadaPainelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [devolutivaJornadaAberta]);

  // Vindo do Robo ("Abrir laudo consolidado"): as faturas ja chegam selecionadas e o laudo
  // consolidado do transportador e gerado sozinho, uma unica vez (mesma acao do botao
  // "Laudo transportador lote"). O auditor so envia o e-mail baixado.
  const acaoAutoLoteRef = useRef(filtrosIniciais?.acaoAuto || '');
  useEffect(() => {
    const acao = acaoAutoLoteRef.current;
    if (acao !== 'laudo-transportador-lote' && acao !== 'laudo-transportador-lote-email') return;
    const alvo = Array.isArray(filtrosIniciais?.selecionarIds) ? filtrosIniciais.selecionarIds : [];
    if (!alvo.length || !state.faturas?.length) return;
    if (!alvo.every((id) => selecionadasIds.includes(id))) return;
    acaoAutoLoteRef.current = '';
    if (acao === 'laudo-transportador-lote-email') {
      baixarLaudoFaturasSelecionadas('transportador', {
        viaRobo: true,
        enviarEmail: true, origem: filtrosIniciais?.origemEmail || 'manual', reenvio: Boolean(filtrosIniciais?.reenvioEmail), aoConcluir: filtrosIniciais?.aoConcluirEmail,
      });
    } else {
      baixarLaudoFaturasSelecionadas('transportador', { viaRobo: true });
    }
  }, [state.faturas, selecionadasIds]);

  const faturaAtual = aberta ? state.faturas.find((item) => item.id === aberta.id) : null;

  // Detalhe abre como tela propria no lugar da lista; ao fechar, a lista volta
  // com busca e filtros preservados (o componente continua montado).
  if (faturaAtual) {
    return <FaturaDetalhe state={state} fatura={faturaAtual} onClose={() => setAberta(null)} onState={onState} />;
  }

  // Importacao SO do Id do OMS: atualiza apenas faturas.oms_invoice_id das faturas que ja existem (nao cria, nao regrava valores/CT-es).
  const importarSoIds = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
    setImportando(true);
    setMensagemImportacao('Lendo planilha para importar so o Id do OMS...');
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
      const nomeFaturas = workbook.SheetNames.find((nome) => nome.toLowerCase().includes('fatura')) || workbook.SheetNames[0];
      if (!nomeFaturas) throw new Error('Aba de faturas nao encontrada.');
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[nomeFaturas], { defval: '' });
      const r = await importarIdsOmsDaPlanilha(rows, { aoProgredir: (p) => setMensagemImportacao(`Id do OMS: ${p.etapa === 'buscando' ? 'buscando faturas' : 'gravando'} ${p.feitas}/${p.total}...`) });
      const exemplos = [...r.pendencias, ...r.falhas].slice(0, 5).map((x) => `${x.numero} (${x.motivo})`).join('; ');
      setMensagemImportacao(`Id do OMS: ${resumirImportacaoIds(r)}${exemplos ? ` Exemplos: ${exemplos}` : ''}`);
      // Recarrega as faturas para a lista e o Diagnostico mostrarem o Id novo sem precisar atualizar a pagina.
      if (r.gravadas > 0) {
        try {
          const atualizado = await carregarPlataformaAuditoria();
          onState({
            ...atualizado,
            protocolos: state.protocolos?.length ? state.protocolos : atualizado.protocolos,
            solicitacaoHistorico: state.solicitacaoHistorico?.length ? state.solicitacaoHistorico : atualizado.solicitacaoHistorico,
            pagamentos: state.pagamentos?.length ? state.pagamentos : atualizado.pagamentos,
          });
        } catch { /* o Id ja foi gravado; aparece ao recarregar a pagina */ }
      }
    } catch (error) {
      setMensagemImportacao(`Erro ao importar o Id do OMS: ${error.message}`);
    } finally {
      setImportando(false);
    }
  };

  const importarFaturas = (event) => medirProcesso('IMPORTACAO_FATURAS_VERUM', `Importar faturas ${event?.target?.files?.[0]?.name || ''}`.trim(), () => importarFaturasInterno(event));
  const importarFaturasInterno = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
    setImportando(true);
    setMensagemImportacao('Lendo arquivo Verum...');
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
      const nomeFaturas = workbook.SheetNames.find((nome) => nome.toLowerCase().includes('fatura')) || workbook.SheetNames[0];
      const nomeDetalhes = workbook.SheetNames.find((nome) => nome.toLowerCase().includes('detalhe')) || workbook.SheetNames[1];
      if (!nomeFaturas) throw new Error('Aba de faturas nao encontrada.');
      const rowsFaturas = XLSX.utils.sheet_to_json(workbook.Sheets[nomeFaturas], { defval: '' });
      const rowsDetalhes = nomeDetalhes
        ? XLSX.utils.sheet_to_json(workbook.Sheets[nomeDetalhes], { defval: '' })
        : [];
      const analise = analisarLayoutVerum(rowsFaturas, rowsDetalhes);
      if (!analise.faturasValidas) {
        throw new Error('Nenhuma fatura valida. Verifique Transportadora e Numero Fatura.');
      }
      setMensagemImportacao(
        `Arquivo lido: ${analise.faturasValidas} fatura(s) e ${analise.detalhesReconhecidos} CT-e(s) reconhecido(s). Gravando...`,
      );

      const grupos = agruparDetalhesVerum(rowsDetalhes);

      // Busca direto no banco (não no state.faturas, que só carrega as 1000
      // mais recentes) quem já existe entre os números deste arquivo, pra
      // reimportação atualizar em vez de duplicar.
      setMensagemImportacao('Verificando faturas já existentes no banco...');
      setProgressoImportacao({ etapa: 'verificando_existentes', carregados: 0, total: null });
      const existentesPorChave = await buscarFaturasExistentesPorNumero(
        rowsFaturas.map((row) => parseFaturaVerum(row).numero_fatura),
      );

      // Fatura nova ja nasce com o auditor atual da carteira da transportadora
      // (se ela tiver um definido) — assim "so as novas vao pro novo auditor"
      // acontece sozinho quando a gestora troca a carteira. So se aplica em
      // fatura NOVA (sem existenteId): reimportacao nunca mexe no auditor de
      // uma fatura que ja existia, pra nao atropelar quem ja estava tratando.
      const vinculosImportacao = await carregarVinculosTransportadoras().catch(() => []);
      const mapaVinculosImportacao = criarMapaVinculosTransportadoras(vinculosImportacao);
      const mapaNomeOficialPorCnpj = await carregarMapaNomeOficialPorRaizCnpj().catch(() => new Map());
      const mapaAuditorPorTransportadora = new Map();
      // Casamento por CNPJ (raiz), quando a carteira tem um cadastrado: imune
      // a nome de transportadora errado/divergente na fatura (a fatura 3161355
      // veio como "SANTA MARIA" mas o CNPJ era da TW TRANSPORTES — vinculo de
      // nome so foi cadastrado depois da importacao, entao a fatura nasceu sem
      // auditor). Nome+vinculo continua como fallback pra carteira sem CNPJ.
      const mapaAuditorPorRaizCnpj = new Map();
      (state.carteiras || []).forEach((carteira) => {
        if (!carteira.auditor_nome) return;
        const dadosAuditor = { auditor_nome: carteira.auditor_nome, auditor_email: carteira.auditor_email || '' };
        const raizCarteira = obterRaizCnpj(carteira.cnpj_transportadora);
        if (raizCnpjValida(raizCarteira)) mapaAuditorPorRaizCnpj.set(raizCarteira, dadosAuditor);
        // A carteira pode ter sido cadastrada com um nome-alias da
        // transportadora (antes do vinculo existir, ou digitado diferente).
        // Resolve pelo mesmo mapa de vinculos usado no nome da fatura, senao
        // a chave nunca bate e a fatura nova entra sem auditor.
        const nomeCarteiraResolvido = aplicarVinculoTransportadora(carteira.transportadora, mapaVinculosImportacao);
        mapaAuditorPorTransportadora.set(normalizarNomeTransportadora(nomeCarteiraResolvido), dadosAuditor);
      });

      let faturasSalvas = 0;
      let faturasNovas = 0;
      let faturasAtualizadas = 0;
      let detalhesSalvos = 0;
      let processadas = 0;
      const detalhesPorFaturaImportada = new Map();
      let faturasSemMudanca = 0;
      let faturasPreservadas = 0;
      let ctesCompletados = 0;
      // Fatura que ja existe: carrega o registro completo para so completar o que esta vazio.
      const faturasExistentesCache = new Map();
      const faturaExistente = async (id) => {
        if (faturasExistentesCache.has(id)) return faturasExistentesCache.get(id);
        const { data, error } = await getSupabaseOms().from('faturas').select('*').eq('id', id).maybeSingle();
        if (error) throw new Error(`Leitura da fatura existente: ${error.message}`);
        faturasExistentesCache.set(id, data || {});
        return data || {};
      };

      // Grava varias faturas em paralelo (pool com limite) em vez de uma por
      // vez: cada fatura eh uma ida ao banco (gravar + limpar + gravar CT-es),
      // sequencial era muito lento em arquivos grandes. Duplicatas da MESMA
      // fatura dentro do arquivo sao serializadas por chave pra nao criar
      // duas linhas em paralelo pra ela.
      const emAndamentoPorChave = new Map();
      async function processarFaturaRow(row) {
        const fatura = parseFaturaVerum(row);
        if (!fatura.numero_fatura || !fatura.transportadora) return;
        // Reimportacao atualiza a fatura existente em vez de duplicar:
        // reaproveita o id quando numero+serie+transportadora ja existem.
        const chaveExistente = `${chaveFatura(fatura.numero_fatura, fatura.serie_fatura)}::${String(fatura.transportadora || '').trim().toUpperCase()}`;
        // CNPJ tem prioridade: o nome gravado no banco pode ser o oficial do
        // cadastro (diferente do nome do arquivo) e a chave por nome nao casava,
        // criando uma fatura nova a cada reimportacao.
        const chaveCnpj = chaveFaturaPorCnpj(fatura.numero_fatura, fatura.serie_fatura, fatura.cnpj_transportadora);
        const chaveSerial = chaveCnpj || chaveExistente;
        const anterior = emAndamentoPorChave.get(chaveSerial);
        const execucao = (async () => {
          if (anterior) await anterior.catch(() => {});
          const existenteId = (chaveCnpj && existentesPorChave.get(chaveCnpj)) || existentesPorChave.get(chaveExistente);
          const raizFatura = obterRaizCnpj(fatura.cnpj_transportadora);
          // CNPJ manda sobre o nome: fatura que vem com nome de filial/cidade
          // ("PORTO ALEGRE") grava com o nome oficial do cadastro, senao fica
          // sem auditor e fora dos filtros. A chave de reimportacao segue o nome original.
          const nomeOficialPorCnpj = raizCnpjValida(raizFatura) ? mapaNomeOficialPorCnpj.get(raizFatura) : '';
          const nomeOriginalFatura = fatura.transportadora;
          if (nomeOficialPorCnpj) fatura.transportadora = nomeOficialPorCnpj;
          const nomeResolvido = aplicarVinculoTransportadora(fatura.transportadora, mapaVinculosImportacao);
          const auditorDaCarteira = existenteId ? null : (
            (raizCnpjValida(raizFatura) && mapaAuditorPorRaizCnpj.get(raizFatura))
            || mapaAuditorPorTransportadora.get(normalizarNomeTransportadora(nomeResolvido))
          );
          const db = getSupabaseOms();
          const omsIdLinha = lerOmsInvoiceId(row);
          let resultado;
          let atual = null;
          if (existenteId) {
            // Reimportacao SO COMPLETA: nunca sobrescreve a fatura (nem status, calculo ou auditor) e nunca apaga CT-e.
            // Unica excecao: dados de envio ao ERP (vem do OMS e so complementam).
            atual = await faturaExistente(existenteId);
            const campos = camposDaReimportacao(atual, { ...fatura, ...(omsIdLinha ? { oms_invoice_id: omsIdLinha } : {}) }, ['transportadora', 'status']);
            if (Object.keys(campos).length) {
              const { error: erroCompletar } = await db.from('faturas').update({ ...campos, updated_at: new Date().toISOString() }).eq('id', existenteId);
              if (erroCompletar) throw new Error(`Completar fatura ${fatura.numero_fatura}: ${erroCompletar.message}`);
              faturasAtualizadas += 1;
            } else {
              faturasSemMudanca += 1;
            }
            resultado = { ok: true, id: existenteId };
          } else {
            resultado = await salvarFaturaSupabase({
              ...fatura,
              status: fatura.status || 'RECEBIDA',
              ...(auditorDaCarteira || {}),
              importado_por: sessao?.nome || sessao?.email || '',
              importado_em: new Date().toISOString(),
            });
            if (!resultado?.ok || !resultado.id) return;
            if (omsIdLinha) {
              try { await db?.from('faturas').update({ oms_invoice_id: omsIdLinha }).eq('id', resultado.id); } catch { /* coluna ainda nao criada: importacao segue */ }
            }
            faturasNovas += 1;
            faturasExistentesCache.set(resultado.id, { id: resultado.id, status: 'RECEBIDA', ctes_auditados: 0 });
          }
          faturasSalvas += 1;
          existentesPorChave.set(chaveExistente, resultado.id);
          if (chaveCnpj) existentesPorChave.set(chaveCnpj, resultado.id);
          const detalhes = detalhesDaFatura(grupos, fatura.numero_fatura, fatura.serie_fatura, fatura.cnpj_transportadora, nomeOriginalFatura)
            .map((item) => parseDetalheFaturaVerum(item, resultado.id, fatura));
          if (detalhes.length) {
            if (!existenteId) {
              await salvarDetalhesFaturaSupabase(detalhes);
              detalhesSalvos += detalhes.length;
              detalhesPorFaturaImportada.set(resultado.id, detalhes);
            } else if (faturaJaTratada(atual)) {
              // Fatura ja tratada: os CT-es ficam exatamente como estao.
              faturasPreservadas += 1;
            } else {
              const { data: gravados, error: erroCtes } = await db.from('fatura_detalhes').select('*').eq('fatura_id', existenteId);
              if (erroCtes) throw new Error(`CT-es da fatura ${fatura.numero_fatura}: ${erroCtes.message}`);
              const plano = planejarCtesReimportacao(gravados || [], detalhes);
              if (plano.inserir.length) {
                await salvarDetalhesFaturaSupabase(plano.inserir);
                detalhesSalvos += plano.inserir.length;
              }
              for (const item of plano.completar) {
                // eslint-disable-next-line no-await-in-loop
                const { error: erroItem } = await db.from('fatura_detalhes').update(item.campos).eq('id', item.id);
                if (erroItem) throw new Error(`Completar CT-e da fatura ${fatura.numero_fatura}: ${erroItem.message}`);
              }
              ctesCompletados += plano.completar.length;
            }
          }
        })();
        emAndamentoPorChave.set(chaveSerial, execucao);
        await execucao;
        processadas += 1;
        setProgressoImportacao({ etapa: 'salvando_faturas', carregados: processadas, total: rowsFaturas.length });
        if (processadas % 5 === 0 || processadas === rowsFaturas.length) {
          setMensagemImportacao(
            `Processando ${processadas} de ${rowsFaturas.length} fatura(s)... `
            + `${faturasSalvas} gravada(s), ${detalhesSalvos} CT-e(s) vinculado(s).`,
          );
        }
      }

      const CONCORRENCIA_IMPORTACAO = 8;
      const fila = [...rowsFaturas];
      async function worker() {
        while (fila.length) {
          const row = fila.shift();
          await processarFaturaRow(row);
        }
      }
      await Promise.all(Array.from({ length: CONCORRENCIA_IMPORTACAO }, worker));

      const atualizado = await carregarPlataformaAuditoria();
      // carregarPlataformaAuditoria() nao busca protocolos/solicitacaoHistorico/
      // pagamentos (so a aba Financeiro usa, sob demanda) — preserva o que ja
      // tinha sido carregado antes pra nao "sumir" se o usuario ja tinha aberto
      // essa aba nesta sessao.
      onState({
        ...atualizado,
        protocolos: state.protocolos?.length ? state.protocolos : atualizado.protocolos,
        solicitacaoHistorico: state.solicitacaoHistorico?.length ? state.solicitacaoHistorico : atualizado.solicitacaoHistorico,
        pagamentos: state.pagamentos?.length ? state.pagamentos : atualizado.pagamentos,
      });

      // O calculo de status AMD NAO roda mais aqui: em arquivos grandes deixava
      // a importacao muito longa. Fica pra ser feito depois, fatura por fatura
      // (ou selecao de CT-es) usando o botao "Recalcular CT-es" dentro da fatura.
      const alertaVinculo = analise.detalhesNaoVinculados > 0
        ? ` ATENCAO: ${analise.detalhesNaoVinculados} CT-e(s) da aba Detalhes nao casaram com nenhuma fatura (confira Numero/Serie Fatura nas duas abas).`
        : '';
      const resumoCarga = {
        status: 'CONCLUIDA',
        arquivo: file.name,
        concluidaEm: new Date().toISOString(),
        usuario: sessao?.nome || sessao?.email || '',
        recebidas: rowsFaturas.length,
        novas: faturasNovas,
        atualizadas: faturasAtualizadas,
        semMudanca: faturasSemMudanca,
        preservadas: faturasPreservadas,
        ctesCompletados,
        ignoradas: analise.faturasIgnoradas,
        ctesVinculados: detalhesSalvos,
        ctesNaoVinculados: analise.detalhesNaoVinculados,
        faltamRecalcular: faturasNovas,
      };
      setUltimaCargaFaturas(resumoCarga);
      localStorage.setItem(ULTIMA_CARGA_FATURAS_KEY, JSON.stringify(resumoCarga));
      registrarImportacao({
        tipo: 'faturas-verum', arquivos: [file], linhas: rowsFaturas.length,
        resumo: `${faturasNovas} nova(s), ${faturasAtualizadas} completada(s), ${faturasPreservadas} tratada(s) preservada(s), ${detalhesSalvos} CT-e(s) novo(s)`,
      });
      setMensagemImportacao(
        `Importacao concluida: ${faturasNovas} nova(s); ${faturasAtualizadas} existente(s) completada(s) so nos campos vazios; ${faturasSemMudanca} sem nada a completar; `
        + `${faturasPreservadas} ja tratada(s) preservada(s) (CT-es intactos); ${detalhesSalvos} CT-e(s) novo(s), ${ctesCompletados} CT-e(s) completado(s), `
        + `${analise.faturasIgnoradas} fatura(s) ignorada(s). `
        + `Use "Recalcular CT-es" em cada fatura para calcular o status AMD.${alertaVinculo}`,
      );
    } catch (error) {
      const resumoErro = { status: 'ERRO', arquivo: file.name, concluidaEm: new Date().toISOString(), erro: error.message };
      setUltimaCargaFaturas(resumoErro);
      localStorage.setItem(ULTIMA_CARGA_FATURAS_KEY, JSON.stringify(resumoErro));
      registrarImportacao({ tipo: 'faturas-verum', arquivos: [file], status: 'ERRO', resumo: error.message });
      setMensagemImportacao(`Erro na importacao: ${error.message}`);
    } finally {
      window.dispatchEvent(new Event('envios-erp-atualizados'));
      setImportando(false);
      setProgressoImportacao(null);
    }
  };


  // Janela da Central de importacoes (Dashboard): so o importador da planilha Verum.
  if (modo === 'importacao') {
    return (
      <div className="panel-card" style={{ margin: 0 }}>
        <div className="section-row compact-top">
          <div>
            <div className="panel-title">Importar fatura Verum</div>
            <p>Planilha do Verum com as abas Faturas e Detalhes. Reimportar uma fatura que já existe só completa campos vazios: nunca sobrescreve nem apaga, e fatura já tratada não é alterada. Depois use "Recalcular CT-es" em cada fatura para o status AMD.</p>
          </div>
          <div className="actions-right">
            <button className="btn-primary" disabled={importando} onClick={() => arquivoRef.current?.click()}>
              {importando ? 'Importando...' : 'Escolher arquivo e importar'}
            </button>
            <input ref={arquivoRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={importarFaturas} />
          </div>
        </div>
        <AmdProcessingOverlay ativo={importando} progresso={progressoImportacao} mensagemRodape="Pode levar mais tempo em arquivos com muitas faturas/CT-es e várias transportadoras." />
        {mensagemImportacao && <div className="hint-box compact">{mensagemImportacao}</div>}
      </div>
    );
  }
  return (
    <>
      {mostrarAuditoriaAvulsa && (
      <div className="panel-card audit-quick-card">
        <div className="section-row compact-top audit-quick-header">
          <div>
            <div className="panel-title">Auditoria rapida de CT-e</div>
            <p>Cole uma chave ou lista de CT-es para calcular com a tabela AMD atual e salvar na auditoria.</p>
          </div>
          <div className="actions-right">
            <div className={`audit-tolerance-control ${toleranciaAberta ? 'open' : ''}`} title="Tolerancia padrao da auditoria avulsa">
              <button className="audit-tolerance-toggle" type="button" onClick={() => setToleranciaAberta((atual) => !atual)}>
                Tolerancia +R$ {numeroFmt(toleranciaAuditoria.acima, 2)} / -R$ {numeroFmt(toleranciaAuditoria.abaixo, 2)}
              </button>
              {toleranciaAberta && (
                <>
                  <label>Acima R$<input type="number" min="0" step="0.01" value={toleranciaAuditoria.acima} onChange={(e) => alterarToleranciaAuditoria('acima', e.target.value)} /></label>
                  <label>Abaixo R$<input type="number" min="0" step="0.01" value={toleranciaAuditoria.abaixo} onChange={(e) => alterarToleranciaAuditoria('abaixo', e.target.value)} /></label>
                </>
              )}
            </div>
            <button className="btn-secondary audit-small-button" type="button" onClick={() => { setBuscaCtesAvulsa(''); setResultadoCtesAvulsos([]); setResultadoCtesAvulsosSalvos(false); setCteAvulsoExpandido(null); }} disabled={auditandoCtesAvulsos}>Limpar</button>
            <button className="btn-secondary audit-small-button" type="button" onClick={consultarCtesAvulsos} disabled={auditandoCtesAvulsos || !extrairIdentificadoresCte(buscaCtesAvulsa).length}>
              Consultar CT-es
            </button>
            <button className="btn-primary audit-small-button" type="button" onClick={auditarCtesAvulsos} disabled={auditandoCtesAvulsos || !extrairIdentificadoresCte(buscaCtesAvulsa).length}>
              {auditandoCtesAvulsos ? 'Auditando...' : 'Auditar CT-es'}
            </button>
            <button className="btn-secondary audit-small-button" type="button" onClick={auditarCtesAvulsos} disabled={auditandoCtesAvulsos || !extrairIdentificadoresCte(buscaCtesAvulsa).length} title="Limpa cache das tabelas e recalcula a lista atual">
              Atualizar tabelas e recalcular
            </button>
            <button className="btn-secondary audit-small-button" type="button" onClick={() => salvarAuditoriaAvulsa()} disabled={auditandoCtesAvulsos || !resultadoCtesAvulsos.length}>
              {resultadoCtesAvulsosSalvos ? 'Salvar novamente' : 'Salvar auditoria'}
            </button>
            <button className="btn-secondary audit-small-button" type="button" onClick={exportarAuditoriaAvulsaExcel} disabled={!resultadoCtesAvulsos.length}>Exportar Excel</button>
            <button className="btn-secondary audit-small-button" type="button" onClick={() => baixarLaudoAuditoriaAvulsa('interno')} disabled={!resultadoCtesAvulsos.length}>Laudo interno</button>
            <label className="audit-inline-check" title="Quando desmarcado, diferencas negativas saem como OK e R$ 0,00 no laudo do transportador">
              <input
                type="checkbox"
                checked={mostrarDiferencaNegativaLaudoTransportador}
                onChange={(e) => setMostrarDiferencaNegativaLaudoTransportador(e.target.checked)}
              />
              Mostrar dif. para baixo
            </label>
            <button className="btn-secondary audit-small-button" type="button" onClick={() => baixarLaudoAuditoriaAvulsa('transportador')} disabled={!resultadoCtesAvulsos.length}>Laudo transportador</button>
            <button className="btn-secondary audit-small-button" type="button" onClick={abrirFormularioDoccob} disabled={!ctesSelecionadosDoccob.length} title="Gera o arquivo DOCCOB EDI (layout PROCEDA 3.0A) com os CT-es marcados abaixo">
              Gerar DOCCOB ({ctesSelecionadosDoccob.length})
            </button>
            <button
              className="btn-secondary audit-small-button"
              type="button"
              disabled={!resultadoCtesAvulsosFiltrado.length}
              title="Registra na jornada do CT-e a resposta que a transportadora deu para esta lista (concordou, cancelou, desconto...)"
              onClick={() => setDevolutivaJornadaAberta((v) => !v)}
            >
              🧭 Registrar devolutiva ({resultadoCtesAvulsosFiltrado.length})
            </button>
          </div>
        </div>

        <div className="audit-quick-options" style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', margin: '10px 0 12px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
            <input type="checkbox" checked={apenasDadosCompletosAvulso} onChange={(e) => setApenasDadosCompletosAvulso(e.target.checked)} />
            Considerar apenas CT-es com dados completos
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
            <input type="checkbox" checked={usarPesoCteAvulso} onChange={(e) => setUsarPesoCteAvulso(e.target.checked)} />
            Usar peso do CT-e (ignora cubagem)
          </label>
          {usarPesoCteAvulso ? (
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
              % contingencia peso
              <input type="number" min="0" max="200" step="1" value={percentualContingenciaAvulso} onChange={(e) => setPercentualContingenciaAvulso(Number(e.target.value) || 0)} style={{ width: 72 }} />
            </label>
          ) : null}
        </div>

        <div className="audit-quick-input-row">
          <label className="field audit-quick-field">Chave ou lista de CT-es
            <textarea value={buscaCtesAvulsa} onChange={(e) => setBuscaCtesAvulsa(e.target.value)} rows={4} placeholder="Cole uma chave de 44 digitos ou varios CT-es, um por linha" />
          </label>
          <div className="audit-quick-counter">
            <strong>{extrairIdentificadoresCte(buscaCtesAvulsa).length}</strong>
            <span>identificador(es) reconhecido(s)</span>
          </div>
        </div>

        {devolutivaJornadaAberta ? (
          <div
            id="painel-devolutiva-jornada-avulsa"
            ref={devolutivaJornadaPainelRef}
            style={{ background: '#eef2ff', border: '2px solid #6366f1', borderRadius: 10, padding: 12, marginTop: 10 }}
          >
            <div style={{ fontWeight: 700, color: '#3730a3', marginBottom: 8 }}>
              🧭 Registrar devolutiva da transportadora para os {resultadoCtesAvulsosFiltrado.length} CT-e(s) desta lista
            </div>
            {!resultadoCtesAvulsosFiltrado.length ? (
              <div style={{ fontSize: 12, color: '#64748b' }}>Clique em "Consultar CT-es" ou "Auditar CT-es" primeiro para carregar os CT-es da lista colada acima.</div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Resultado do retorno</div>
                  <select
                    value={devolutivaJornadaForm.resultado}
                    onChange={(e) => setDevolutivaJornadaForm((f) => ({ ...f, resultado: e.target.value }))}
                    style={{ minWidth: 260 }}
                  >
                    {Object.entries(RESULTADOS_RETORNO_TRANSPORTADORA).map(([key, cfg]) => (
                      <option key={key} value={key}>{cfg.label}</option>
                    ))}
                  </select>
                </div>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Observação (opcional)</div>
                  <input
                    type="text"
                    placeholder="Ex: lista recebida por e-mail em 18/08"
                    value={devolutivaJornadaForm.observacao}
                    onChange={(e) => setDevolutivaJornadaForm((f) => ({ ...f, observacao: e.target.value }))}
                    style={{ width: '100%' }}
                  />
                </div>
                <button className="btn-primary audit-small-button" type="button" disabled={devolutivaJornadaSalvando} onClick={registrarDevolutivaJornadaAvulsa}>
                  {devolutivaJornadaSalvando ? 'Salvando...' : `Aplicar a ${resultadoCtesAvulsosFiltrado.length} CT-e(s)`}
                </button>
                <button className="btn-secondary audit-small-button" type="button" onClick={() => setDevolutivaJornadaAberta(false)}>Fechar</button>
              </div>
            )}
            {RESULTADOS_RETORNO_TRANSPORTADORA[devolutivaJornadaForm.resultado]?.pedeValor && resultadoCtesAvulsosFiltrado.length ? (
              <div style={{ fontSize: 11, color: '#854d0e', marginTop: 8 }}>
                💡 O valor acordado de cada CT-e será a própria divergência identificada dele (Pago − Cálculo AMD).
              </div>
            ) : null}
          </div>
        ) : null}

        {jornadaPorChaveAvulsa.size ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
            {resultadoCtesAvulsosFiltrado
              .filter((row) => jornadaPorChaveAvulsa.has(row.chave_cte))
              .map((row) => {
                const jornada = jornadaPorChaveAvulsa.get(row.chave_cte);
                return (
                  <span
                    key={row.chave_cte}
                    title={`CT-e ${row.numero_cte || row.chave_cte}`}
                    style={{
                      padding: '2px 8px', borderRadius: 999, fontWeight: 700, fontSize: 11,
                      background: JORNADA_COR[jornada.status_operacional]?.bg || '#e2e8f0',
                      color: JORNADA_COR[jornada.status_operacional]?.fg || '#334155',
                    }}
                  >
                    {row.numero_cte || row.chave_cte}: {STATUS_OPERACIONAL[jornada.status_operacional] || jornada.status_operacional}
                  </span>
                );
              })}
          </div>
        ) : null}

        <AmdProcessingOverlay ativo={auditandoCtesAvulsos} progresso={progressoCtesAvulsos} mensagemRodape="Calculando CT-es avulsos com a tabela AMD atual." />

        {resultadoCtesAvulsos.length > 0 && (
          <div className="audit-quick-results">
            <div className="audit-quick-results-head">
              <strong>{resultadoCtesAvulsos.length} CT-e(s) processado(s)</strong>
              <span>{resultadoCtesAvulsosSalvos ? 'Auditoria salva e faturas relacionadas atualizadas.' : 'A auditoria sera salva automaticamente apos o calculo.'}</span>
            </div>
            <div className="audit-quick-summary-strip">
              <div className="audit-quick-summary-card">
                <span>CT-es</span>
                <strong>{numeroFmt(resumoAuditoriaAvulsa.total)}</strong>
              </div>
              <div className="audit-quick-summary-card">
                <span>Calculados AMD</span>
                <strong>{numeroFmt(resumoAuditoriaAvulsa.calculados)}</strong>
              </div>
              <div className="audit-quick-summary-card">
                <span>Dentro da tolerancia</span>
                <strong className="success">{numeroFmt(resumoAuditoriaAvulsa.ok)}</strong>
              </div>
              <div className="audit-quick-summary-card">
                <span>Divergentes</span>
                <strong className="danger">{numeroFmt(resumoAuditoriaAvulsa.divergentes)}</strong>
              </div>
              <div className="audit-quick-summary-card">
                <span>Sem calculo</span>
                <strong className="warning">{numeroFmt(resumoAuditoriaAvulsa.semCalculo)}</strong>
              </div>
              <div className="audit-quick-summary-card">
                <span>Frete pago</span>
                <strong>{dinheiro(resumoAuditoriaAvulsa.pago)}</strong>
              </div>
              <div className="audit-quick-summary-card">
                <span>Calculo AMD</span>
                <strong>{dinheiro(resumoAuditoriaAvulsa.amd)}</strong>
              </div>
              <div className="audit-quick-summary-card">
                <span>Cobranca acima</span>
                <strong className="danger">{dinheiro(resumoAuditoriaAvulsa.cobrancaAcima)}</strong>
              </div>
              <div className="audit-quick-summary-card">
                <span>Cobranca abaixo</span>
                <strong className="warning">{dinheiro(resumoAuditoriaAvulsa.cobrancaAbaixo)}</strong>
              </div>
              {mostrarDiferencaNegativaLaudoTransportador && (
                <div className="audit-quick-summary-card">
                  <span>Total a descontar</span>
                  <strong className="warning">{dinheiro(resumoAuditoriaAvulsa.totalDescontar)}</strong>
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '10px 0' }}>
              <label className="field" style={{ minWidth: 260 }}>
                Filtrar resultado
                <select value={filtroAuditoriaAvulsa} onChange={(e) => setFiltroAuditoriaAvulsa(e.target.value)}>
                  <option value="todos">Todos</option>
                  <option value="divergentes">Somente divergentes</option>
                  <option value="ok">Dentro da tolerancia</option>
                  <option value="sem_calculo">Sem calculo</option>
                  <option value="devolucao">Devolucao invertida</option>
                  <option value="peso_alt">Com opcao de peso</option>
                </select>
              </label>
              <button className="btn-secondary audit-small-button" type="button" onClick={aplicarPesosOkAuditoriaAvulsa}>
                Aplicar pesos que entram na tolerancia
              </button>
              <button className="btn-secondary audit-small-button" type="button" onClick={selecionarTodosDoccob} disabled={!resultadoCtesAvulsosFiltrado.length}>
                {resultadoCtesAvulsosFiltrado.length && resultadoCtesAvulsosFiltrado.every((row, indice) => ctesSelecionadosDoccob.includes(row.chave_cte || row.numero_cte || indice)) ? 'Limpar selecao DOCCOB' : 'Selecionar todos p/ DOCCOB'}
              </button>
              <span style={{ color: '#64748b', fontSize: 12, fontWeight: 700 }}>
                Exibindo {resultadoCtesAvulsosFiltrado.length} de {resultadoCtesAvulsos.length}
              </span>
            </div>
            {doccobFormAberto && (
              <div className="sim-card" style={{ margin: '10px 0', padding: 14, border: '1px solid #cbd5e1', borderRadius: 8 }}>
                <div style={{ fontWeight: 700, marginBottom: 8 }}>
                  Gerar DOCCOB EDI (layout PROCEDA 3.0A) com {ctesSelecionadosDoccob.length} CT-e(s) selecionado(s)
                </div>
                <div className="sim-form-grid sim-grid-4">
                  <label>Filial<input value={doccobForm.filial} onChange={(e) => setDoccobForm((atual) => ({ ...atual, filial: e.target.value }))} placeholder="Unidade emissora" /></label>
                  <label>Numero documento cobranca<input value={doccobForm.numeroDocumento} onChange={(e) => setDoccobForm((atual) => ({ ...atual, numeroDocumento: e.target.value }))} /></label>
                  <label>Serie<input value={doccobForm.serieDocumento} onChange={(e) => setDoccobForm((atual) => ({ ...atual, serieDocumento: e.target.value }))} /></label>
                  <label>Tipo cobranca<input value={doccobForm.tipoCobranca} onChange={(e) => setDoccobForm((atual) => ({ ...atual, tipoCobranca: e.target.value }))} /></label>
                  <label>Data emissao<input type="date" value={doccobForm.dataEmissao} onChange={(e) => setDoccobForm((atual) => ({ ...atual, dataEmissao: e.target.value }))} /></label>
                  <label>Data vencimento<input type="date" value={doccobForm.dataVencimento} onChange={(e) => setDoccobForm((atual) => ({ ...atual, dataVencimento: e.target.value }))} /></label>
                  <label>CNPJ transportadora<input value={doccobForm.cnpjTransportadora} onChange={(e) => setDoccobForm((atual) => ({ ...atual, cnpjTransportadora: e.target.value }))} /></label>
                  <label>Razao social transportadora<input value={doccobForm.razaoSocialTransportadora} onChange={(e) => setDoccobForm((atual) => ({ ...atual, razaoSocialTransportadora: e.target.value }))} /></label>
                  <label>Banco/agente cobranca<input value={doccobForm.agenteCobranca} onChange={(e) => setDoccobForm((atual) => ({ ...atual, agenteCobranca: e.target.value }))} /></label>
                  <label>
                    CNPJ emissor da NF (reserva p/ CT-e sem cnpj tomador na base)
                    <input value={doccobForm.cnpjEmissorNf} onChange={(e) => setDoccobForm((atual) => ({ ...atual, cnpjEmissorNf: e.target.value }))} placeholder="Nao usar o CNPJ da transportadora" />
                  </label>
                </div>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                  {(() => {
                    const selecionados = resultadoCtesAvulsosFiltrado.filter((row, indice) => ctesSelecionadosDoccob.includes(row.chave_cte || row.numero_cte || indice));
                    const comCnpj = selecionados.filter((row) => row.cnpj_emissor_nf).length;
                    return `CNPJ emissor da NF: ${comCnpj} de ${selecionados.length} CT-e(s) selecionados ja tem esse CNPJ (extraido da chave da NF ou do CNPJ tomador). Os demais usarao o campo de reserva acima (se preenchido) ou ficarao sem esse dado.`;
                  })()}
                </div>
                <div style={{ marginTop: 12, padding: 10, border: '1px dashed #cbd5e1', borderRadius: 6, background: '#f8fafc' }}>
                  <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 4 }}>
                    Contingencia: importar planilha com Numero NF / CNPJ remetente
                  </div>
                  <div style={{ fontSize: 12, color: '#64748b', marginBottom: 6 }}>
                    Pra CT-es sem tracking vinculado (ex.: atacado). Colunas aceitas: "Chave CTE" ou "CT-e", "Numero NF", "CNPJ remetente" (ou "Documento remetente"). Preenche so os campos abaixo que ainda estiverem vazios.
                  </div>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => importarContingenciaDoccobNf(e.target.files?.[0])}
                  />
                  {doccobImportandoContingencia ? (
                    <div style={{ fontSize: 12, color: '#0f766e', marginTop: 6 }}>{doccobImportandoContingencia}</div>
                  ) : null}
                </div>
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                    Numero da nota fiscal por CT-e (campo obrigatorio no DOCCOB - nossa base nao guarda esse numero, preencha manualmente)
                  </div>
                  <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 6 }}>
                    <table className="sim-analise-tabela" style={{ margin: 0 }}>
                      <thead><tr><th>CT-e</th><th>Valor pago</th><th>Numero da NF</th></tr></thead>
                      <tbody>
                        {resultadoCtesAvulsosFiltrado
                          .filter((row, indice) => ctesSelecionadosDoccob.includes(row.chave_cte || row.numero_cte || indice))
                          .map((row) => {
                            const key = row.chave_cte || row.numero_cte;
                            return (
                              <tr key={key}>
                                <td>{row.numero_cte || '-'}</td>
                                <td>{dinheiro(Number(row.valor_cte || 0))}</td>
                                <td>
                                  <input
                                    style={{ width: 140 }}
                                    value={doccobNumerosNf[key] ?? ''}
                                    onChange={(e) => setDoccobNumerosNf((atual) => ({ ...atual, [key]: e.target.value }))}
                                    placeholder="Numero da NF"
                                  />
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <button className="btn-primary audit-small-button" type="button" onClick={gerarDoccobAuditoriaAvulsa} disabled={!doccobForm.numeroDocumento || !doccobForm.cnpjTransportadora}>
                    Baixar arquivo DOCCOB (.txt)
                  </button>
                  <button className="btn-secondary audit-small-button" type="button" onClick={() => setDoccobFormAberto(false)}>Cancelar</button>
                </div>
              </div>
            )}
            <div className="audit-quick-table-wrap">
              <table className="sim-analise-tabela audit-quick-table">
                <thead><tr><th>DOCCOB</th><th>CT-e</th><th>Chave</th><th>Fatura</th><th>Transportadora</th><th>Canal</th><th>Rota</th><th>Peso NF</th><th>Pago</th><th>C�lculo Verum</th><th>Dif. Verum</th><th>C�lculo AMD</th><th>Dif. AMD</th><th>Saldo autorizado</th><th>Status</th></tr></thead>
                <tbody>
                  {resultadoCtesAvulsosFiltrado.map((row, index) => {
                    const key = row.chave_cte || row.numero_cte || index;
                    const aberto = cteAvulsoExpandido === key;
                    const marcadoDoccob = ctesSelecionadosDoccob.includes(key);
                    const linhaOk = Number(row.valor_calculado || 0) > 0 && dentroDaToleranciaAuditoria(row.diferenca, toleranciaAuditoria);
                    const semValorNf = detalheSemValorNf(row);
                    const pago = Number(row.valor_cte || 0);
                    const verum = Number(row.valor_calculado_verum || 0);
                    const difVerum = row.diferenca_verum !== undefined && row.diferenca_verum !== null
                      ? Number(row.diferenca_verum)
                      : (verum > 0 ? pago - verum : 0);
                    const statusClass = `audit-status audit-status-${linhaOk ? 'ok' : String(row.status_calculo || row.status_auditoria || '').toLowerCase()}`;
                    const comparativoPesos = Array.isArray(row.detalhes_calculo?.comparativo_pesos)
                      ? row.detalhes_calculo.comparativo_pesos
                      : [];
                    const alternativasPeso = comparativoPesos
                      .map((alt) => ({
                        ...alt,
                        pesoAlternativo: pesoAlternativoAuditoriaAvulsa(alt),
                        valorAlternativo: valorCalculadoAlternativaAuditoriaAvulsa(alt),
                      }))
                      .filter((alt) => alt.pesoAlternativo > 0 && Math.abs(alt.pesoAlternativo - Number(row.peso || 0)) > 0.1)
                      .sort((a, b) => Math.abs(Number(a.diferenca || 999999)) - Math.abs(Number(b.diferenca || 999999)))
                      .slice(0, 2);
                    return (
                      <Fragment key={key}>
                        <tr className={`${aberto ? 'selected' : ''} ${linhaOk ? 'audit-row-ok' : ''}`.trim()} style={semValorNf ? { background: '#fff7ed', boxShadow: 'inset 4px 0 #f97316' } : undefined} role="button" tabIndex={0} onClick={() => setCteAvulsoExpandido(aberto ? null : key)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') setCteAvulsoExpandido(aberto ? null : key); }}>
                          <td onClick={(e) => e.stopPropagation()}>
                            <input type="checkbox" checked={marcadoDoccob} onChange={() => alternarCteDoccob(row, index)} />
                          </td>
                          <td><strong>{row.numero_cte || '-'}</strong></td>
                          <td><span className="audit-key-cell">{row.chave_cte || '-'}</span></td>
                          <td>
                            {row.tem_fatura ? (
                              <span className="audit-invoice-badge audit-invoice-badge-linked" title={(row.faturas_vinculadas || []).map((fatura) => `${fatura.numero_fatura || 'Sem numero'}${fatura.status ? ` (${fatura.status})` : ''}`).join(', ')}>
                                Sim · {(row.numeros_fatura || []).join(', ') || 'vinculada'}
                              </span>
                            ) : (
                              <span className="audit-invoice-badge audit-invoice-badge-unlinked">Não</span>
                            )}
                          </td>
                          <td>{row.transportadora || row.transportadora_realizada || '-'}</td>
                          <td>{row.canal || row.canal_original || '-'}</td>
                          <td>{row.origem || row.cidade_origem || '-'} -&gt; {row.destino || row.cidade_destino || '-'}</td>
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <span>{numeroFmt(row.peso ?? row.peso_declarado ?? row.detalhes_calculo?.peso_considerado, 3)} kg</span>
                              {alternativasPeso.map((alt) => (
                                <button
                                  key={`${alt.nome}-${alt.pesoAlternativo}`}
                                  className="btn-secondary audit-small-button"
                                  type="button"
                                  onClick={(event) => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    aplicarPesoAlternativoAvulso(row, alt);
                                  }}
                                  onMouseDown={(event) => {
                                    event.preventDefault();
                                    event.stopPropagation();
                                  }}
                                  style={{ padding: '1px 6px', fontSize: 11 }}
                                  title={`Aplicar ${alt.nome || 'peso alternativo'} nesta linha`}
                                >
                                  usar {numeroFmt(alt.pesoAlternativo, 1)} kg � {dinheiroMaybe(alt.valorAlternativo)}
                                </button>
                              ))}
                            </div>
                          </td>
                          <td>{dinheiroMaybe(row.valor_cte)}</td>
                          <td>{verum > 0 ? dinheiroMaybe(verum) : '-'}</td>
                          <td>{verum > 0 ? dinheiroMaybe(difVerum) : '-'}</td>
                          <td>{dinheiroMaybe(row.valor_calculado)}</td>
                          <td>{dinheiroMaybe(row.diferenca)}</td>
                          <td>
                            <CelulaSaldoTransporte saldo={Number(row.detalhes_calculo?.saldo_transporte_autorizado || 0)} decisoes={decisoesTransporteDoItem(decisoesAvulsas, [row.chave_cte, row.chave_nfe])} formatar={dinheiroMaybe} />
                          </td>
                          <td><span className={statusClass}>{semValorNf ? 'Sem valor NF' : linhaOk ? 'Dentro da tolerancia' : (row.detalhes_calculo?.calculo_devolucao_invertida ? 'Devolucao invertida' : (row.status_auditoria || row.motivo_sem_calculo || '-'))}</span></td>
                        </tr>
                        {aberto && (
                          <tr className="audit-quick-detail-row"><td colSpan="15">
                            <div className="hint-box compact" style={{ marginBottom: 10, borderColor: semValorNf ? '#fdba74' : '#dbe3ef', background: semValorNf ? '#fff7ed' : '#f8fafc' }}>
                              <strong>{semValorNf ? 'CT-e sem valor NF identificado.' : 'Ajustes manuais do CT-e'}</strong>
                              <div className="form-grid three" style={{ marginTop: 8 }}>
                                {semValorNf ? (
                                  <label className="field">Chave NF para buscar no Tracking
                                    <input
                                      defaultValue={row.chave_nf_manual || row.chave_nfe_manual || ''}
                                      placeholder="Cole a chave NF ou numero da nota"
                                      onBlur={(event) => atualizarCteAvulsoManual(row, {
                                        chave_nf_manual: event.target.value.replace(/\D/g, ''),
                                        chave_nfe_manual: event.target.value.replace(/\D/g, ''),
                                      })}
                                    />
                                  </label>
                                ) : null}
                                <label className="field">Reentrega
                                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 36 }}>
                                    <input
                                      type="checkbox"
                                      checked={Boolean(row.reentrega_manual)}
                                      onChange={(event) => atualizarCteAvulsoManual(row, {
                                        reentrega_manual: event.target.checked,
                                        motivo_sem_calculo: event.target.checked ? 'CT-e marcado manualmente como reentrega: calcular 50% da ida.' : row.motivo_sem_calculo,
                                      })}
                                    />
                                    <span>Aplicar 50% do calculo da ida</span>
                                  </span>
                                </label>
                                {semValorNf ? (
                                  <div className="audit-form-actions">
                                    <button className="btn-secondary audit-small-button" type="button" onClick={() => buscarNfManualTrackingAvulso(row)}>
                                      Buscar NF no Tracking
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                              {row.tracking_manual_nf ? (
                                <p className="compact">NF vinculada manualmente pelo Tracking. Valor NF: <strong>{dinheiro(row.valor_nf)}</strong>; peso: <strong>{numeroFmt(row.peso, 3)} kg</strong>.</p>
                              ) : null}
                            </div>
                            <PainelDetalheCalculo
                              resultado={row}
                              onMudarPagina={onMudarPagina}
                              onAbrirTransportadoras={onAbrirTransportadoras}
                              onSelecionarTabela={(alternativa) => aplicarTabelaAlternativaAvulsa(row, alternativa)}
                              selecionandoTabela={auditandoCtesAvulsos}
                            />
                          </td></tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
      )}


      {mostrarFaturas && (
      <>
      <ProdutividadeDiaFaturas compacto />
      <div className="panel-card">
        <div className="section-row compact-top">
          <div>
            <div className="panel-title">Carteira operacional de faturas</div>
            <span>{lista.length} fatura(s)</span>
            <span style={{ marginLeft: 12, color: '#64748b', fontSize: 12 }}>
              Última atualização: {dataHora(resumoDatas.ultimaAtualizacao)} · Última fatura importada: {dataHora(resumoDatas.ultimaImportacao)}
              {' · '}Emissão mais recente: {dataBr(resumoDatas.ultimaEmissao?.toISOString())} · Vencimento mais recente: {dataBr(resumoDatas.ultimoVencimento?.toISOString())}
            </span>
          </div>
          <div className="actions-right">
            <button className="btn-secondary" disabled={atualizandoFaturas} onClick={atualizarFaturas} title="Recarrega as faturas do banco — util pra ver confirmacoes do transportador ou mudancas de outro auditor">
              {atualizandoFaturas ? 'Atualizando...' : '↻ Atualizar'}
            </button>
            <button className="btn-secondary" disabled={detectandoCanais} onClick={detectarCanais} title="Varre os CT-es já auditados e grava o canal predominante de cada fatura">
              {detectandoCanais ? `Detectando canais... ${progressoCanais?.carregados ?? ''}` : 'Detectar canais'}
            </button>
            <button className="btn-secondary" disabled={importando} onClick={() => arquivoIdsRef.current?.click()} title="Atualiza SO o Id do OMS das faturas que ja existem (nao cria fatura nem mexe em valores ou CT-es)">
              Importar só o Id do OMS
            </button>
            <input ref={arquivoIdsRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={importarSoIds} />
            <button className="btn-primary" disabled={importando} onClick={() => arquivoRef.current?.click()}>
              {importando ? 'Importando...' : 'Importar fatura Verum'}
            </button>
            <input ref={arquivoRef} type="file" accept=".xlsx,.xls,.csv" hidden onChange={importarFaturas} />
          </div>
        </div>
        <p className="compact" style={{ marginTop: -4 }}>
          {visaoFatura === 'minhas' ? 'Mostrando suas faturas.' : visaoFatura === 'sem_auditor' ? 'Mostrando faturas sem auditor definido.' : 'Mostrando todas as faturas.'}
          {' '}Clique em um card para filtrar rápido; clique de novo para tirar o filtro.
        </p>
        {ehGestorAlerta && <FaturasExcluidasGestao versao={versaoExclusoes} />}
        {(alertaPrazo.aVencer.length + alertaPrazo.vencidas.length) > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, margin: '8px 0 12px' }}>
            <button type="button" onClick={() => { setVisaoFatura(ehGestorAlerta ? 'todas' : 'minhas'); setFiltroRapido('alerta_a_vencer'); }} style={{ flex: '1 1 260px', cursor: 'pointer', textAlign: 'left', font: 'inherit', padding: '12px 14px', borderRadius: 10, border: '1px solid #e67e22', background: '#fff6ea' }}>
              <strong style={{ color: '#b45309' }}>⏰ A vencer em {A_VENCER_ALERTA_DIAS} dias (não pagas)</strong>
              <div style={{ fontSize: 26, fontWeight: 700, color: '#e67e22' }}>{alertaPrazo.aVencer.length}</div>
              <small>{dinheiro(alertaPrazo.valorAVencer)} · clique para ver as faturas</small>
            </button>
            <button type="button" onClick={() => { setVisaoFatura(ehGestorAlerta ? 'todas' : 'minhas'); setFiltroRapido('alerta_vencidas'); }} style={{ flex: '1 1 260px', cursor: 'pointer', textAlign: 'left', font: 'inherit', padding: '12px 14px', borderRadius: 10, border: '1px solid #cf2f2f', background: '#fdecec' }}>
              <strong style={{ color: '#9b1111' }}>⚠ Vencidas e não pagas (últimos 2 meses)</strong>
              <div style={{ fontSize: 26, fontWeight: 700, color: '#9b1111' }}>{alertaPrazo.vencidas.length}</div>
              <small>{dinheiro(alertaPrazo.valorVencidas)} · clique para ver as faturas</small>
            </button>
          </div>
        )}
        <div className="summary-strip audit-quick-cards">
          {[
            ['repetidas', 'Repetidas (mesma transportadora)', resumoCards.repetidas, resumoCards.repetidas ? '#b45309' : '#047857'],
            ['repetidas_sem_acao', 'Repetidas sem ação (podem excluir)', resumoCards.repetidasSemAcao, resumoCards.repetidasSemAcao ? '#dc2626' : '#047857'],
            ['vencidas', 'Vencidas', resumoCards.vencidas, resumoCards.vencidas ? '#9b1111' : '#047857'],
            ['a_vencer', 'A vencer (7 dias)', resumoCards.aVencer, resumoCards.aVencer ? '#d97706' : '#047857'],
            ['novas', 'Novas (recebidas)', resumoCards.novas, '#0369a1'],
            ['enviadas', 'Enviadas ao financeiro', resumoCards.enviadas, '#7c3aed'],
            ['lancadas', 'Já lançadas (aguardando pagto.)', resumoCards.lancadas, '#b45309'],
            ['pagas', 'Pagas', resumoCards.pagas, '#047857'],
            ['pagas_divergentes', 'Pagas com divergência', resumoCards.pagasDivergentes, resumoCards.pagasDivergentes ? '#d97706' : '#047857'],
          ].map(([chave, label, valor, cor]) => (
            <div
              key={chave}
              onClick={() => setFiltroRapido((atual) => (atual === chave ? '' : chave))}
              style={{ cursor: 'pointer' }}
              title={filtroRapido === chave ? 'Clique para remover o filtro' : 'Clique para filtrar a lista abaixo'}
            >
              <Card
                label={label}
                value={valor}
                color={cor}
                detail={filtroRapido === chave ? 'Filtro ativo' : undefined}
              />
            </div>
          ))}
        </div>
        <div className="form-grid three">
          <label className="field">Busca<input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Fatura, transportadora ou auditor" /></label>
          <label className="field">Status<select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Todos</option>{FATURA_STATUS.map((item) => <option key={item}>{item}</option>)}</select></label>
          <label className="field">Auditor
            <select value={auditorFiltro} onChange={(e) => setAuditorFiltro(e.target.value)}>
              <option value="">Todos</option>
              {auditoresDisponiveis.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        </div>
        {transportadoraFiltroFatura && (
          <ValidacaoAutomaticaDevolutivas
            transportadora={transportadoraFiltroFatura}
            usuarioNome={sessao?.nome || sessao?.email || ''}
            rotulo={`Validar devolutivas automaticamente — ${transportadoraFiltroFatura}`}
          />
        )}
        <div className="form-grid three">
          <label className="field">Transportadora
            <select value={transportadoraFiltroFatura} onChange={(e) => setTransportadoraFiltroFatura(e.target.value)}>
              <option value="">Todas ({transportadorasDisponiveis.length})</option>
              {transportadorasDisponiveis.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          <label className="field">Pagamento
            <select value={filtroPagamento} onChange={(e) => setFiltroPagamento(e.target.value)}>
              <option value="">Todos</option>
              <option value="PAGO">Pago</option>
              <option value="PAGO_DIVERGENTE">Pago com divergencia</option>
              <option value="LANCADA_FINANCEIRO">Lancada no financeiro (aguardando)</option>
              <option value="NAO_PAGO">Nao pago</option>
            </select>
          </label>
          <label className="field">Visao
            <select value={visaoFatura} onChange={(e) => setVisaoFatura(e.target.value)}>
              <option value="minhas">Minhas faturas</option>
              <option value="todas">Todas as faturas</option>
              <option value="sem_auditor">Sem auditor definido</option>
            </select>
          </label>
          <label className="field">
            Competência (emissão)
            <select value={competenciaFiltro} onChange={(e) => setCompetenciaFiltro(e.target.value)}>
              <option value="">Todas</option>
              {competenciasDisponiveis.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        </div>
        <div className="form-grid three">
          <label className="field">Valor a descontar
            <select value={filtroDesconto} onChange={(e) => setFiltroDesconto(e.target.value)}>
              <option value="">Todos</option>
              <option value="zero">Zero (nada a descontar)</option>
              <option value="com_desconto">Com desconto</option>
            </select>
          </label>
          <label className="field">Entrega dos CT-es
            <select value={filtroEntregaFatura} onChange={(e) => setFiltroEntregaFatura(e.target.value)}>
              <option value="">Todas</option>
              <option value="entregue">100% entregues (pode liberar)</option>
              <option value="pendente">Com CT-e a entregar</option>
            </select>
          </label>
          <div className="field">
            <span>&nbsp;</span>
            <button type="button" className="btn-secondary" disabled={verificandoEntregas || !faltamVerificarEntrega.length} onClick={verificarEntregas}
              title="Consulta o tracking dos CT-es das faturas filtradas para preencher a coluna Entrega e habilitar o filtro ao lado">
              {verificandoEntregas
                ? `Verificando entregas... ${progressoEntregas?.carregados ?? 0}/${progressoEntregas?.total ?? faltamVerificarEntrega.length}`
                : faltamVerificarEntrega.length
                  ? `Verificar entregas (${faltamVerificarEntrega.length} fatura(s))`
                  : 'Entregas verificadas nas faturas filtradas'}
            </button>
          </div>
          <div className="field">
            <span>&nbsp;</span>
            <button type="button" className="btn-secondary" disabled={atualizandoListaEP || verificandoEntregas} onClick={atualizarEntregasEPartidas}
              title="Recarrega a entrega (tracking) e os pagamentos/partidas do banco e reaplica a baixa nas faturas">
              {atualizandoListaEP ? 'Atualizando entregas e partidas...' : '↻ Atualizar entregas e partidas'}
            </button>
          </div>
        </div>
        {filtroEntregaFatura && faltamVerificarEntrega.length > 0 && !verificandoEntregas && (
          <div className="hint-box compact">O filtro de entrega só considera faturas já verificadas — clique em "Verificar entregas" para incluir as {faltamVerificarEntrega.length} restantes.</div>
        )}
        {erroEntregas && <div className="hint-box compact error-text">{erroEntregas}</div>}
        {msgListaEP && !erroEntregas && <div className="hint-box compact">{msgListaEP}</div>}
        <button
          type="button"
          className="btn-secondary audit-small-button"
          onClick={() => setFiltrosAvancadosAbertos((v) => !v)}
          style={{ marginBottom: 8, display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <span>{filtrosAvancadosAbertos ? '▲' : '▼'}</span>
          {filtrosAvancadosAbertos ? 'Ocultar filtros avancados' : 'Mais filtros (canal, origem, período, lote)'}
        </button>
        {filtrosAvancadosAbertos && (
          <>
            <div className="form-grid three">
              <label className="field">Canal<select value={canalFiltro} onChange={(e) => setCanalFiltro(e.target.value)}><option value="">Todos</option>{canaisDisponiveis.map((item) => <option key={item}>{item}</option>)}</select></label>
              <label className="field">Origem dos CT-es<input value={origemFiltroFatura} onChange={(e) => setOrigemFiltroFatura(e.target.value)} placeholder="Ex.: Itajaí, Contagem, Jaboatão" /></label>
              <label className="field">Emissão de<input type="date" value={periodoInicio} onChange={(e) => setPeriodoInicio(e.target.value)} /></label>
            </div>
            <div className="form-grid three">
              <label className="field">Emissão até<input type="date" value={periodoFim} onChange={(e) => setPeriodoFim(e.target.value)} /></label>
              <label className="field">Vencimento de<input type="date" value={vencimentoInicio} onChange={(e) => setVencimentoInicio(e.target.value)} /></label>
              <label className="field">Vencimento até<input type="date" value={vencimentoFim} onChange={(e) => setVencimentoFim(e.target.value)} /></label>
            </div>
            <div className="form-grid three">
              <label className="field">Auditoria dos CT-es
                <select value={somenteAuditadas} onChange={(e) => setSomenteAuditadas(e.target.value)}>
                  <option value="">Todas</option>
                  <option value="completa">100% auditadas</option>
                  <option value="falta">Falta auditar</option>
                </select>
              </label>
            </div>
            <div className="form-grid three">
              <label className="field">Faturas em lote
                <textarea
                  value={filtroFaturasLote}
                  onChange={(e) => setFiltroFaturasLote(e.target.value)}
                  placeholder="Cole números de fatura, um por linha ou separados por vírgula"
                  rows={3}
                />
              </label>
            </div>
            {!canaisDisponiveis.length && <p className="compact">Nenhuma fatura tem canal detectado ainda — clique em "Detectar canais" pra habilitar o filtro de canal.</p>}
          </>
        )}
        {numerosFaturasLote.length > 0 && (
          <div className="hint-box compact">
            Filtro por lote: {numerosFaturasLote.length} número(s) informado(s), {lista.length} fatura(s) encontrada(s).
            <button className="btn-secondary audit-small-button" disabled={!lista.length} onClick={selecionarFaturasFiltradas} style={{ marginLeft: 8 }}>
              Selecionar filtradas
            </button>
            <button className="btn-secondary audit-small-button" onClick={() => setFiltroFaturasLote('')} style={{ marginLeft: 8 }}>
              Limpar lote
            </button>
          </div>
        )}
        <AmdProcessingOverlay ativo={importando} progresso={progressoImportacao} mensagemRodape="Pode levar mais tempo em arquivos com muitas faturas/CT-es e várias transportadoras." />
        <AmdProcessingOverlay ativo={recalculandoLote} progresso={progressoLote} mensagemRodape="Pode levar mais tempo com muitas faturas/CT-es selecionados." />
        {ultimaCargaFaturas && (
          <div className="hint-box compact" style={{ marginTop: 10, borderLeft: `4px solid ${ultimaCargaFaturas.status === 'CONCLUIDA' ? '#059669' : '#dc2626'}` }}>
            <strong>Última carga de faturas: {ultimaCargaFaturas.status === 'CONCLUIDA' ? 'concluída' : 'com erro'}</strong>
            {' · '}{ultimaCargaFaturas.arquivo || 'arquivo não identificado'}
            {' · '}{ultimaCargaFaturas.concluidaEm ? new Date(ultimaCargaFaturas.concluidaEm).toLocaleString('pt-BR') : '—'}
            {ultimaCargaFaturas.usuario ? ` · ${ultimaCargaFaturas.usuario}` : ''}
            {ultimaCargaFaturas.status === 'CONCLUIDA' ? (
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 8 }}>
                <span>Recebidas: <strong>{Number(ultimaCargaFaturas.recebidas || 0).toLocaleString('pt-BR')}</strong></span>
                <span>Novas: <strong>{Number(ultimaCargaFaturas.novas || 0).toLocaleString('pt-BR')}</strong></span>
                <span title="Faturas que ja existiam: so os campos vazios foram preenchidos. Nada foi sobrescrito.">Completadas (só vazios): <strong>{Number(ultimaCargaFaturas.atualizadas || 0).toLocaleString('pt-BR')}</strong></span>
                <span title="Faturas ja tratadas: CT-es e valores ficaram exatamente como estavam.">Tratadas preservadas: <strong>{Number(ultimaCargaFaturas.preservadas || 0).toLocaleString('pt-BR')}</strong></span>
                <span>Ignoradas: <strong>{Number(ultimaCargaFaturas.ignoradas || 0).toLocaleString('pt-BR')}</strong></span>
                <span>CT-es vinculados: <strong>{Number(ultimaCargaFaturas.ctesVinculados || 0).toLocaleString('pt-BR')}</strong></span>
                <span style={{ color: ultimaCargaFaturas.ctesNaoVinculados ? '#b45309' : undefined }}>CT-es sem vínculo: <strong>{Number(ultimaCargaFaturas.ctesNaoVinculados || 0).toLocaleString('pt-BR')}</strong></span>
                <span style={{ color: ultimaCargaFaturas.faltamRecalcular ? '#b45309' : undefined }}>Falta recalcular AMD: <strong>{Number(ultimaCargaFaturas.faltamRecalcular || 0).toLocaleString('pt-BR')} fatura(s)</strong></span>
              </div>
            ) : <div style={{ marginTop: 8 }}>{ultimaCargaFaturas.erro}</div>}
          </div>
        )}
        {mensagemImportacao && <div className="hint-box compact">{mensagemImportacao}</div>}
        {emlLaudoPendente && (
          <div className="hint-box compact" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span>E-mail pronto do laudo (abre como rascunho no Outlook). Se não baixou sozinho, clique aqui:</span>
            <button type="button" className="primary-button" onClick={() => baixarArquivoAuditoria(emlLaudoPendente.conteudo, emlLaudoPendente.nome, 'message/rfc822')}>Baixar e-mail (.eml)</button>
            <button type="button" className="secondary-button" onClick={() => setEmlLaudoPendente(null)}>Fechar</button>
          </div>
        )}
        <p className="compact">Layout esperado: abas Faturas e Detalhes, com Transportadora, Numero Fatura, Data Vencimento, Valor Fatura e Chave CTe.</p>
      </div>
      {selecionadasIds.length > 0 && (
        <>
        {resumoSelecaoFaturas.carregando && <div className="hint-box compact">Calculando os valores exatos das faturas selecionadas...</div>}
        <div className="summary-strip auditoria-avulsa-summary">
          <Card label="Faturas selecionadas" value={resumoSelecaoFaturas.faturas} />
          <Card label="CT-es selecionados" value={resumoSelecaoFaturas.ctes} />
          <Card label="Frete cobrado" value={dinheiro(resumoSelecaoFaturas.fretePago)} />
          <Card label="Calculo AMD" value={dinheiro(resumoSelecaoFaturas.calculoAmd)} />
          <Card label="Cobranca a maior" value={dinheiro(resumoSelecaoFaturas.cobrancaAcima)} color="#dc2626" />
          <Card label="Cobranca a menor" value={dinheiro(resumoSelecaoFaturas.cobrancaAbaixo)} color="#d97706" />
          <Card label="Total a descontar" value={dinheiro(resumoSelecaoFaturas.totalDescontar)} color={resumoSelecaoFaturas.totalDescontar ? '#d97706' : '#047857'} />
          <Card label="Sem calculo" value={resumoSelecaoFaturas.semCalculo} color={resumoSelecaoFaturas.semCalculo ? '#d97706' : '#047857'} />
          <Card label="Dentro da tolerancia" value={resumoSelecaoFaturas.tolerancia} />
          <Card label="Divergentes" value={resumoSelecaoFaturas.divergentes} color={resumoSelecaoFaturas.divergentes ? '#dc2626' : '#047857'} />
        </div>
        <OpcoesLaudoTransportador opcoes={opcoesLaudoTransportadorLote} onMudar={setOpcoesLaudoTransportadorLote} />
        <div className="audit-action-bar">
          <span>{selecionadasIds.length} fatura(s) selecionada(s)</span>
          <button className="btn-primary" disabled={recalculandoLote} onClick={() => recalcularLote()}>
            {recalculandoLote ? 'Recalculando...' : `Recalcular CT-es (${selecionadasIds.length} fatura(s))`}
          </button>
          <button className="btn-secondary" disabled={recalculandoLote} onClick={() => recalcularLote({ corrigirTracking: true })} title="Acha as chaves dos CT-es, corrige origem/destino da base pelo tracking e recalcula, para todas as faturas selecionadas.">
            Corrigir base (tracking) ({selecionadasIds.length})
          </button>
          <select value={statusLote} onChange={(e) => setStatusLote(e.target.value)} disabled={recalculandoLote}>
            <option value="">Status em massa</option>
            {FATURA_STATUS.map((item) => <option key={item} value={item}>{nomeStatus(item)}</option>)}
          </select>
          <button className="btn-secondary" disabled={recalculandoLote || !statusLote} onClick={() => atualizarFaturasEmMassa('status')}>Aplicar status</button>
          <input value={auditorLote} onChange={(e) => setAuditorLote(e.target.value)} placeholder="Auditor" disabled={recalculandoLote} style={{ maxWidth: 180 }} />
          <input value={emailAuditorLote} onChange={(e) => setEmailAuditorLote(e.target.value)} placeholder="E-mail auditor" disabled={recalculandoLote} style={{ maxWidth: 210 }} />
          <button className="btn-secondary" disabled={recalculandoLote || !auditorLote.trim()} onClick={() => atualizarFaturasEmMassa('auditor')}>Aplicar auditor</button>
          <button className="btn-primary" disabled={recalculandoLote} onClick={abrirLiberacaoLote}>Liberar selecionadas</button>
          <button className="btn-secondary" style={{ color: '#dc2626', borderColor: '#dc2626' }} disabled={recalculandoLote} onClick={excluirSelecionadas} title="Apaga as faturas selecionadas (ex.: duplicidade). A gestao e avisada.">
            Excluir faturas ({selecionadasIds.length})
          </button>
          {modalLiberacaoLote && (
            <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <div className="hint-box" style={{ background: '#fff', width: 'min(640px, 94vw)', maxHeight: '92vh', overflow: 'auto', padding: 20 }}>
                <h3 style={{ marginTop: 0 }}>Liberar {faturasSelecionadas.length} fatura(s)</h3>
                {faturasComCobrancaAMaior().length > 0
                  ? <p><strong>{faturasComCobrancaAMaior().length}</strong> fatura(s) tem cobranca a maior e vao para a aprovacao da gestao (Carol). Responda abaixo — a resposta vai junto para ela. As demais sao liberadas direto.</p>
                  : <p>Nenhuma fatura com cobranca a maior identificada; serao liberadas para pagamento, sem precisar justificar desconto. (Se alguma tiver diferenca ao recalcular, vai para a gestao com a sua observacao.)</p>}
                {(() => {
                  const semEntrega = faturasSelecionadas
                    .map((item) => ({ item, ent: entregaDe(item) }))
                    .filter(({ ent }) => ent && ent.pendentes > 0);
                  const naoVerificadas = faturasSelecionadas.filter((item) => !entregaDe(item)).length;
                  if (!semEntrega.length && !naoVerificadas) return null;
                  return (
                    <div className="hint-box compact" style={{ borderLeft: `4px solid ${semEntrega.length ? '#dc2626' : '#d97706'}` }}>
                      {semEntrega.length > 0 && <div><strong>{semEntrega.length} fatura(s) com CT-e a entregar:</strong> {semEntrega.slice(0, 8).map(({ item, ent }) => `${item.numero_fatura} (${ent.pendentes})`).join(', ')}{semEntrega.length > 8 ? '...' : ''}</div>}
                      {naoVerificadas > 0 && <div>{naoVerificadas} fatura(s) selecionada(s) sem a entrega verificada — use "Verificar entregas" na tela antes de liberar.</div>}
                    </div>
                  );
                })()}
                {faturasComCobrancaAMaior().length > 0 && (
                <div className="field">
                  <span>Esse valor de diferenca sera descontado?{faturasComCobrancaAMaior().length > 0 ? ' *' : ''}</span>
                  <div style={{ display: 'flex', gap: 16, marginTop: 4 }}>
                    <label><input type="radio" name="descontarLote" checked={modalLiberacaoLote.descontar === 'SIM'} onChange={() => setModalLiberacaoLote((p) => ({ ...p, descontar: 'SIM' }))} /> Sim, sera descontado</label>
                    <label><input type="radio" name="descontarLote" checked={modalLiberacaoLote.descontar === 'NAO'} onChange={() => setModalLiberacaoLote((p) => ({ ...p, descontar: 'NAO' }))} /> Nao</label>
                  </div>
                </div>
                )}
                {modalLiberacaoLote.descontar === 'NAO' && (
                  <label className="field">Qual o motivo de nao descontar? * (minimo 10 caracteres)
                    <textarea rows={3} value={modalLiberacaoLote.motivo} onChange={(e) => setModalLiberacaoLote((p) => ({ ...p, motivo: e.target.value }))} />
                  </label>
                )}
                <label className="field">Justificativa / o que esta acontecendo (opcional)
                  <textarea rows={3} value={modalLiberacaoLote.observacao} onChange={(e) => setModalLiberacaoLote((p) => ({ ...p, observacao: e.target.value }))} />
                </label>
                {modalLiberacaoLote.erro && <div className="hint-box compact error-text">{modalLiberacaoLote.erro}</div>}
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button className="btn-secondary" onClick={() => setModalLiberacaoLote(null)}>Cancelar</button>
                  <button className="btn-primary" onClick={confirmarLiberacaoLote}>Liberar / enviar para a gestao</button>
                </div>
              </div>
            </div>
          )}
          <button className="btn-secondary" disabled={recalculandoLote} onClick={() => baixarLaudoFaturasSelecionadas('interno')}>Laudo consolidado</button>
          <button className="btn-secondary" disabled={recalculandoLote} onClick={() => baixarLaudoFaturasSelecionadas('transportador')}>Laudo transportador lote</button>
          <button className="btn-secondary" disabled={recalculandoLote} onClick={() => setSelecionadasIds([])}>Limpar selecao</button>
        </div>
        </>
      )}
      <div className="section-row compact-top">
        <span className="compact">
          {lista.length ? `Pagina ${paginaFaturasAtual} de ${totalPaginasFaturas} - mostrando ${listaPaginada.length} de ${lista.length} fatura(s)` : 'Nenhuma fatura encontrada com os filtros atuais.'}
        </span>
        <div className="actions-right">
          <button className="btn-secondary audit-small-button" disabled={!lista.length} onClick={exportarFaturasFiltradas}
            title="Exporta para Excel formatado todas as faturas do filtro atual (todas as páginas)">
            Exportar filtradas ({lista.length})
          </button>
          <button className="btn-secondary audit-small-button" disabled={!lista.length} onClick={copiarNumerosFaturas}
            title="Copia os números das faturas do filtro atual (todas as páginas), um por linha">
            {numerosCopiados || `Copiar números (${lista.length})`}
          </button>
        </div>
        {totalPaginasFaturas > 1 && (
          <div className="actions-right">
            <button className="btn-secondary audit-small-button" disabled={paginaFaturasAtual <= 1} onClick={() => setPaginaFaturas((p) => Math.max(1, p - 1))}>Anterior</button>
            <button className="btn-secondary audit-small-button" disabled={paginaFaturasAtual >= totalPaginasFaturas} onClick={() => setPaginaFaturas((p) => Math.min(totalPaginasFaturas, p + 1))}>Proxima</button>
          </div>
        )}
      </div>
      <div className="table-card">
        <div className="sim-analise-tabela-wrap">
          <table className="sim-analise-tabela">
            <thead><tr><th><input type="checkbox" checked={todasFiltradasSelecionadas} disabled={!lista.length} onChange={alternarSelecaoFiltradas} title="Selecionar/desmarcar todas as faturas filtradas (todas as paginas)" /></th><th>Fatura</th><th>Transportadora</th><th>Origem</th><th>Vencimento</th><th>Valor</th><th>CT-es</th><th>Divergencia</th><th title="Cobranca a maior dos CT-es, no mesmo calculo da tela da fatura">A descontar</th><th title="Entrega dos CT-es (tracking). Use Verificar entregas para preencher.">Entrega</th><th>Auditor</th><th>Status</th><th>Pagamento</th><th>Fornecedor</th><th></th></tr></thead>
            <tbody>
              {listaPaginada.map((fatura) => {
                const exataAud = entregaDe(fatura);
                const contagemAud = contagemAuditoria(fatura, exataAud);
                const auditadaCompleta = Boolean(exataAud) && faturaTotalmenteAuditada(fatura, exataAud);
                const faltaCalculo = Boolean(exataAud) && contagemAud.total > 0 && contagemAud.calculados < contagemAud.total;
                const repetida = repetidasPorId.get(fatura.id);
                return (
                  <tr key={fatura.id} onClick={() => setAberta(fatura)} style={{ cursor: 'pointer', ...(auditadaCompleta ? { background: '#f0fdf4', borderLeft: '3px solid #16a34a' } : {}), ...(repetida ? { background: '#fff7ed', borderLeft: '4px solid #ea580c' } : {}) }}>
                    <td onClick={(event) => event.stopPropagation()}><input type="checkbox" checked={selecionadasIds.includes(fatura.id)} onChange={() => alternarSelecao(fatura.id)} /></td>
                    <td><strong>{fatura.numero_fatura}</strong>{repetida && <span title={`Esta fatura aparece ${repetida.total}x para a mesma transportadora (mesmo numero e serie). Use "Excluir faturas" para apagar as copias.`} style={{ display: 'inline-block', marginLeft: 6, padding: '1px 6px', borderRadius: 999, background: '#ea580c', color: '#fff', fontSize: 11, fontWeight: 700 }}>REPETIDA ×{repetida.total}</span>}{semIdOms(fatura) && <span title="Fatura sem o Id do OMS: nao consegue ser enviada ao SAP. Use 'Importar so o Id do OMS' com a planilha da Verum." style={{ display: 'inline-block', marginLeft: 6, padding: '1px 6px', borderRadius: 999, background: '#b91c1c', color: '#fff', fontSize: 11, fontWeight: 700 }}>SEM ID OMS</span>}{fatura.ocorrencia_texto && <span title={`Ocorrencia: ${fatura.ocorrencia_texto}`} style={{ marginLeft: 4 }}>📌</span>}</td>
                    <td>{fatura.transportadora}</td>
                    <td title={resumoOrigensFaturas.get(fatura.id)?.tooltip || 'Origem ainda nao carregada/auditada'}>
                      {resumoOrigensFaturas.get(fatura.id)?.principal || '-'}
                      {resumoOrigensFaturas.get(fatura.id)?.totalOrigens > 1 && (
                        <small className="audit-days">+{resumoOrigensFaturas.get(fatura.id).totalOrigens - 1} origem(ns)</small>
                      )}
                    </td>
                    <td style={{ color: corAlerta(fatura), fontWeight: 700 }}>{dataBr(fatura.data_vencimento)}<small className="audit-days">{diasAte(fatura.data_vencimento)} dia(s)</small></td>
                    <td>{dinheiro(fatura.valor_fatura)}</td>
                    <td>
                      {exataAud ? `${contagemAud.calculados}/${contagemAud.total}` : `${fatura.ctes_auditados || fatura.ctes_vinculados || 0}/${fatura.ctes_totais || 0}`}
                      {auditadaCompleta && <small style={{ display: 'block', color: '#16a34a', fontWeight: 700 }}>100% auditada</small>}
                      {faltaCalculo && <small style={{ display: 'block', color: '#b91c1c', fontWeight: 700 }} title="Há CT-es sem cálculo na tela da fatura (não localizados ou sem tabela). Use Recalcular CT-es para localizar e calcular.">{contagemAud.total - contagemAud.calculados} sem cálculo — recalcular</small>}
                      {!exataAud && Number(fatura.ctes_totais || 0) > 0 && Number(fatura.ctes_auditados || 0) >= Number(fatura.ctes_totais || 0) && <small style={{ display: 'block', color: '#94a3b8' }}>conferindo…</small>}
                    </td>
                    <td>
                      {(() => {
                        // Exato (CT-es + calculo atual): separa cobranca a maior e a menor,
                        // em vez do saldo gravado na fatura, que misturava as duas.
                        const ent = entregaDe(fatura);
                        if (!ent) return <span style={{ color: '#94a3b8' }} title="Calculando...">…</span>;
                        if (!(ent.maior > 0) && !(ent.menor > 0)) return <span style={{ color: '#047857' }}>R$ 0,00</span>;
                        return (
                          <>
                            {ent.maior > 0 && <div style={{ color: '#dc2626', fontWeight: 700 }}>{dinheiro(ent.maior)} <small>a maior</small></div>}
                            {ent.menor > 0 && <div style={{ color: '#d97706', fontWeight: 700 }}>{dinheiro(ent.menor)} <small>a menor</small></div>}
                          </>
                        );
                      })()}
                    </td>
                    <td style={{ fontWeight: 700, color: '#94a3b8' }}>
                      {(() => {
                        const ent = entregaDe(fatura);
                        if (!ent) return <span title="Calculando...">…</span>;
                        const considera = faturaConsideraMenor(fatura);
                        const valor = descontoConformeEscolha(ent.maior, ent.menor, considera);
                        return (
                          <span style={{ color: valor > TOLERANCIA_DESCONTO_PENDENTE ? '#d97706' : '#047857' }}
                            title={`Cobranca a maior ${dinheiro(ent.maior)}; a menor ${dinheiro(ent.menor)} ${considera ? '(considerada — marcado na fatura)' : '(nao considerada)'}`}>
                            {dinheiro(valor)}{considera ? ' ⚖' : ''}
                          </span>
                        );
                      })()}
                    </td>
                    <td>
                      {(() => {
                        const ent = entregaDe(fatura);
                        if (!ent) return <span style={{ color: '#94a3b8' }} title="Ainda nao verificada — clique em Verificar entregas">—</span>;
                        if (!ent.total) return <span style={{ color: '#94a3b8' }} title="Fatura sem CT-es vinculados">sem CT-es</span>;
                        if (ent.pendentes == null) return <span style={{ color: '#94a3b8' }} title="Nao foi possivel consultar o tracking">—</span>;
                        if (!ent.pendentes) return <span style={{ color: '#166534', fontWeight: 700 }} title={`${ent.entregues}/${ent.total} CT-es entregues`}>✓ 100% entregue</span>;
                        return (
                          <span style={{ color: '#b91c1c', fontWeight: 700 }} title={`${ent.entregues}/${ent.total} entregues; ${ent.pendentes} sem entrega comprovada${ent.semTracking ? ` (${ent.semTracking} sem tracking)` : ''}`}>
                            {ent.pendentes} a entregar
                          </span>
                        );
                      })()}
                    </td>
                    <td>{fatura.auditor_nome || <strong className="error-text">SEM AUDITOR DEFINIDO</strong>}</td>
                    <td><Status value={fatura.status} /></td>
                    <td
                      title={fatura.data_pagamento
                        ? `Pago em ${dataBr(fatura.data_pagamento)} - partida ${fatura.partida || '-'} - valor ${dinheiro(fatura.valor_pago)}`
                        : fatura.lancamento_financeiro
                          ? `Ja lancada no financeiro em ${dataBr(fatura.lancamento_financeiro_em)} (lancamento ${fatura.lancamento_financeiro}), aguardando pagamento final`
                          : 'Ainda sem pagamento conciliado'}
                    >
                      <Status value={situacaoPagamentoFatura(fatura)} />
                    </td>
                    <td
                      title={fatura.confirmacao_transportador_status === 'APROVADO'
                        ? `Confirmada${fatura.confirmacao_transportador_em ? ` em ${dataBr(fatura.confirmacao_transportador_em)}` : ''}${fatura.confirmacao_transportador_por ? ` por ${fatura.confirmacao_transportador_por}` : ''}`
                        : fatura.confirmacao_transportador_status === 'CONTESTADO'
                          ? `Contestada pelo fornecedor: ${fatura.confirmacao_transportador_observacao || ''}${fatura.confirmacao_transportador_evidencias ? ` | Evidências: ${fatura.confirmacao_transportador_evidencias}` : ''}`
                        : fatura.confirmacao_transportador_status === 'ENVIADO'
                          ? `Laudo enviado${fatura.confirmacao_transportador_enviado_em ? ` em ${dataBr(fatura.confirmacao_transportador_enviado_em)}` : ''}, aguardando o fornecedor confirmar`
                          : 'Laudo ainda nao enviado ao fornecedor'}
                    >
                      {fatura.confirmacao_transportador_status === 'APROVADO'
                        ? <span style={{ color: '#166534', fontWeight: 700 }}>✓ Aprovada</span>
                        : fatura.confirmacao_transportador_status === 'CONTESTADO'
                          ? <span style={{ color: '#b91c1c', fontWeight: 700 }}>Contestada</span>
                        : fatura.confirmacao_transportador_status === 'ENVIADO'
                          ? <span style={{ color: '#b45309', fontWeight: 700 }}>Aguardando</span>
                          : <span style={{ color: '#94a3b8' }}>—</span>}
                    </td>
                    <td><button className="btn-secondary audit-small-button" onClick={(event) => { event.stopPropagation(); setAberta(fatura); }}>Abrir</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      </>
      )}
    </>
  );
}

function Gestao({ state, onState }) {
  const [visao, setVisao] = useState('transportadora');
  const refListaSemAuditor = useRef(null);
  const [filtroBusca, setFiltroBusca] = useState('');
  const [filtroAuditor, setFiltroAuditor] = useState('');
  const [filtroVencimento, setFiltroVencimento] = useState('');
  const [editandoTransportadora, setEditandoTransportadora] = useState(null);
  const [auditorId, setAuditorId] = useState('');
  const [auditores, setAuditores] = useState([]);
  const [carregandoAuditores, setCarregandoAuditores] = useState(false);
  const [erroAuditores, setErroAuditores] = useState('');
  const [adicionandoParaAuditor, setAdicionandoParaAuditor] = useState(null);
  const [transportadoraParaAdicionar, setTransportadoraParaAdicionar] = useState('');
  const [selecionadas, setSelecionadas] = useState(() => new Set());
  const [auditorIdMassa, setAuditorIdMassa] = useState('');
  const [aplicandoMassa, setAplicandoMassa] = useState(false);
  const [erroAtribuicao, setErroAtribuicao] = useState('');
  const [salvandoAtribuicao, setSalvandoAtribuicao] = useState(false);

  const alternarSelecao = (transportadora) => {
    setSelecionadas((prev) => {
      const next = new Set(prev);
      if (next.has(transportadora)) next.delete(transportadora); else next.add(transportadora);
      return next;
    });
  };
  const [transportadorasCadastro, setTransportadorasCadastro] = useState([]);
  const [carregandoTransportadoras, setCarregandoTransportadoras] = useState(false);
  const [erroTransportadoras, setErroTransportadoras] = useState('');
  const [historicoAberto, setHistoricoAberto] = useState(null);
  const [historicoItens, setHistoricoItens] = useState([]);
  const [carregandoHistorico, setCarregandoHistorico] = useState(false);
  const [erroHistorico, setErroHistorico] = useState('');

  const abrirHistorico = async (transportadora) => {
    setHistoricoAberto(transportadora);
    setCarregandoHistorico(true);
    setErroHistorico('');
    try {
      setHistoricoItens(await listarHistoricoCarteiraAuditoria(transportadora));
    } catch (error) {
      setErroHistorico(error.message || 'Erro ao carregar histórico.');
    } finally {
      setCarregandoHistorico(false);
    }
  };

  useEffect(() => {
    let cancelado = false;
    setCarregandoAuditores(true);
    listarUsuariosSupabase()
      .then((usuarios) => {
        if (cancelado) return;
        // Perfil de auditor + pessoas liberadas nominalmente (ex.: Caroline,
        // que tem outro perfil mas tambem recebe carteira de transportadora).
        // Bianca (Ruzzante) tem perfil de gestora e tambem recebe carteira: liberada pelo nome.
        const EMAILS_EXTRA_AUDITORES = new Set(['caroline.waldhelm@cantu.inc']);
        const NOMES_EXTRA_AUDITORES = [/^bianca\b/];
        const nomeNorm = (u) => String(u.nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
        setAuditores((usuarios || [])
          .filter((u) => u.ativo && (u.perfil === 'AUDITORIA_FRETES'
            || EMAILS_EXTRA_AUDITORES.has(String(u.email || '').trim().toLowerCase())
            || NOMES_EXTRA_AUDITORES.some((re) => re.test(nomeNorm(u)))))
          .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR')));
      })
      .catch((error) => { if (!cancelado) setErroAuditores(error.message || 'Erro ao carregar auditores.'); })
      .finally(() => { if (!cancelado) setCarregandoAuditores(false); });
    return () => { cancelado = true; };
  }, []);

  useEffect(() => {
    let cancelado = false;
    const supabase = getSupabaseClient();
    if (!supabase) return undefined;
    setCarregandoTransportadoras(true);
    supabase.from('transportadoras').select('id, nome, status').order('nome', { ascending: true })
      .then(({ data, error }) => {
        if (cancelado) return;
        if (error) { setErroTransportadoras(error.message || 'Erro ao carregar transportadoras.'); return; }
        setTransportadorasCadastro(data || []);
      })
      .finally(() => { if (!cancelado) setCarregandoTransportadoras(false); });
    return () => { cancelado = true; };
  }, []);

  const [mapaVinculos, setMapaVinculos] = useState(null);
  useEffect(() => {
    let cancelado = false;
    carregarVinculosTransportadoras()
      .then((vinculos) => { if (!cancelado) setMapaVinculos(criarMapaVinculosTransportadoras(vinculos)); })
      .catch(() => { if (!cancelado) setMapaVinculos(new Map()); });
    return () => { cancelado = true; };
  }, []);

  // Carteira = 1 linha por transportadora do cadastro (modulo Transportadoras),
  // nao so as que ja tem carteira criada em auditoria_carteiras. Transportadoras
  // sem fatura/carteira ainda aparecem com faturas/CT-es zerados — normal, so
  // ganham numero quando a base de faturas vincular algo a elas.
  // O nome da fatura vem de importacao/texto livre e pode ser bem diferente do
  // nome oficial (razao social vs nome curto) — por isso primeiro resolvemos
  // pelo mesmo vinculo de nomes ja mantido em Ferramentas (transportadora_vinculos),
  // e só depois normalizamos (maiuscula/acento) pra comparar.
  const resolverNomeTransportadora = (v) => (mapaVinculos ? aplicarVinculoTransportadora(v, mapaVinculos) : v);

  // Agrupar faturas/carteiras 1x (O(faturas)+O(carteiras)) em vez de fazer um
  // .filter/.find na lista inteira de faturas para CADA transportadora
  // (O(transportadoras x faturas) — travava a tela e o filtro com bases grandes).
  const mapaFaturasPorTransportadora = useMemo(() => {
    const mapa = new Map();
    state.faturas.forEach((item) => {
      const chave = normalizarNomeTransportadora(resolverNomeTransportadora(item.transportadora));
      if (!mapa.has(chave)) mapa.set(chave, []);
      mapa.get(chave).push(item);
    });
    return mapa;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.faturas, mapaVinculos]);

  const mapaCarteirasExistentes = useMemo(() => {
    const mapa = new Map();
    state.carteiras.forEach((c) => mapa.set(normalizarNomeTransportadora(c.transportadora), c));
    return mapa;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.carteiras]);

  const carteiras = useMemo(() => {
    const base = transportadorasCadastro.length ? transportadorasCadastro : state.carteiras.map((c) => ({ nome: c.transportadora }));
    return base.map((t) => {
      const nomeNorm = normalizarNomeTransportadora(t.nome);
      const existente = mapaCarteirasExistentes.get(nomeNorm);
      const faturas = mapaFaturasPorTransportadora.get(nomeNorm) || [];
      let ctes = 0; let valor = 0; let vencidas = 0; let vencendo = 0; let aguardando = 0; let pagas = 0; let canceladas = 0;
      faturas.forEach((item) => {
        ctes += Number(item.ctes_totais || 0);
        valor += Number(item.valor_fatura || 0);
        const faixa = faixaVencimento(item);
        if (faixa === 'VENCIDA') vencidas += 1;
        else if (['CRITICO', 'LARANJA', 'AMARELO', 'VENCENDO_7_DIAS'].includes(faixa)) vencendo += 1;
        if (['AGUARDANDO_TRANSPORTADORA', 'AGUARDANDO_NOVA_FATURA'].includes(item.status)) aguardando += 1;
        if (['PAGA', 'PAGA_COM_DIVERGENCIA'].includes(item.status)) pagas += 1;
        if (item.status === 'CANCELADA') canceladas += 1;
      });
      return {
        id: existente?.id || null,
        transportadora: t.nome,
        auditor_nome: existente?.auditor_nome || '',
        auditor_email: existente?.auditor_email || '',
        atribuido_em: existente?.atribuido_em || null,
        atribuido_por: existente?.atribuido_por || '',
        quantidade: faturas.length,
        ctes, valor, vencidas, vencendo, aguardando, pagas, canceladas,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transportadorasCadastro, state.carteiras, mapaFaturasPorTransportadora, mapaCarteirasExistentes]);

  const carteirasFiltradas = useMemo(() => {
    const buscaNorm = normalizarNomeTransportadora(filtroBusca);
    return carteiras.filter((item) => {
      if (buscaNorm && !normalizarNomeTransportadora(item.transportadora).includes(buscaNorm)) return false;
      if (filtroAuditor === 'SEM_AUDITOR' && item.auditor_nome) return false;
      if (filtroAuditor && filtroAuditor !== 'SEM_AUDITOR' && item.auditor_nome !== filtroAuditor) return false;
      if (filtroVencimento) {
        const faturas = mapaFaturasPorTransportadora.get(normalizarNomeTransportadora(item.transportadora)) || [];
        if (!faturas.some((fatura) => faturaNaJanelaVencimento(fatura, filtroVencimento))) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carteiras, filtroBusca, filtroAuditor, filtroVencimento, mapaFaturasPorTransportadora]);

  const porAuditor = useMemo(() => {
    const mapa = new Map();
    carteiras.forEach((item) => {
      if (!item.auditor_nome) return;
      const acumulado = mapa.get(item.auditor_nome) || { faturas: 0, ctes: 0, transportadoras: 0 };
      acumulado.faturas += item.quantidade;
      acumulado.ctes += item.ctes;
      acumulado.transportadoras += 1;
      mapa.set(item.auditor_nome, acumulado);
    });
    return mapa;
  }, [carteiras]);

  // Recebe o estado base explicitamente (em vez de fechar sobre `state`) pra
  // poder ser encadeada em sequencia numa atribuicao em massa — cada chamada
  // usa o resultado da anterior, senao a 2a atribuicao pisaria na 1a porque
  // as duas partiriam do mesmo `state.carteiras` desatualizado.
  //
  // Regra de continuidade (pedido do usuario, 2026-07-22):
  // - Fatura ja encerrada (paga/paga c/ divergencia/cancelada/substituida)
  //   NUNCA muda de auditor — fica pra sempre com quem tratou.
  // - Fatura aberta (vencida ou a vencer) sem auditor definido: sempre vai
  //   pro novo auditor da carteira, normal.
  // - Fatura aberta que ja tem outro auditor: so muda se `transferirAbertas`
  //   for true. Se false, mantem o auditor atual "ate ele resolver" e nao
  //   empurra pendencia pra pessoa nova.
  const aplicarAtribuicaoComEstado = async (estadoBase, carteira, usuario, { transferirAbertas = true, atualizarEncerradasAgora = false } = {}) => {
    const gestorNome = carregarSessao()?.nome || 'Gestao';
    const agora = new Date().toISOString();
    // Guarda o auditor QUE ESTAVA antes de sobrescrever a carteira — as
    // faturas ja pagas/encerradas sem auditor recebem esse nome (o "dono"
    // anterior da carteira), nunca o novo auditor: e' um preenchimento
    // provisorio (base historica real vira depois), nao uma atribuicao real
    // de trabalho pro novo auditor.
    const auditorAntigoNome = carteira.auditor_nome || null;
    const auditorAntigoEmail = carteira.auditor_email || '';
    let next = await salvarCarteiraAuditoria(estadoBase, {
      ...carteira,
      auditor_id: usuario.id,
      auditor_nome: usuario.nome,
      auditor_email: usuario.email,
      atribuido_por: gestorNome,
      atribuido_em: agora,
    });
    const carteiraNorm = normalizarNomeTransportadora(resolverNomeTransportadora(carteira.transportadora));
    const relacionadas = next.faturas.filter((item) => normalizarNomeTransportadora(resolverNomeTransportadora(item.transportadora)) === carteiraNorm);
    for (const fatura of relacionadas) {
      if (ENCERRADOS.has(fatura.status)) {
        // Encerrada com auditor: nunca muda, fica pra sempre com quem tratou
        // (preserva a metrica de delegacao). Encerrada SEM auditor: so entra
        // se a gestora confirmou o ajuste em massa agora, e recebe o auditor
        // ANTERIOR da carteira (ou o novo, se nunca teve um antes) como
        // preenchimento provisorio.
        if (fatura.auditor_nome || !atualizarEncerradasAgora) continue;
        const preenchimento = auditorAntigoNome
          ? { auditor_nome: auditorAntigoNome, auditor_email: auditorAntigoEmail }
          : { auditor_nome: usuario.nome, auditor_email: usuario.email };
        next = await atualizarFaturaAuditoria(next, { ...fatura, ...preenchimento }, {
          acao: 'AUDITOR_ATRIBUIDO', descricao: `Preenchimento provisorio (${preenchimento.auditor_nome}) ao atribuir carteira a ${usuario.nome}.`, usuario_nome: gestorNome,
        });
        continue;
      }
      const jaTemOutroAuditor = Boolean(fatura.auditor_nome) && fatura.auditor_nome !== usuario.nome;
      if (jaTemOutroAuditor && !transferirAbertas) continue;
      next = await atualizarFaturaAuditoria(next, { ...fatura, auditor_nome: usuario.nome, auditor_email: usuario.email }, {
        acao: 'AUDITOR_ATRIBUIDO', descricao: `Carteira atribuida a ${usuario.nome}.`, usuario_nome: gestorNome,
      });
    }
    await registrarHistoricoCarteiraAuditoria({
      transportadora: carteira.transportadora, auditorNome: usuario.nome, auditorEmail: usuario.email, atribuidoPor: gestorNome,
    });
    return next;
  };

  // Faturas ABERTAS (nao encerradas) de uma carteira que ja tem outro auditor
  // dono — sao as que disparam a pergunta de transferencia. Encerradas nunca
  // contam aqui (ja ficam com quem tratou de qualquer forma).
  const contarPendenciasDeOutroAuditor = (carteira, novoAuditorNome) => {
    const carteiraNorm = normalizarNomeTransportadora(resolverNomeTransportadora(carteira.transportadora));
    return state.faturas.filter((item) => (
      normalizarNomeTransportadora(resolverNomeTransportadora(item.transportadora)) === carteiraNorm
      && !ENCERRADOS.has(item.status)
      && item.auditor_nome
      && item.auditor_nome !== novoAuditorNome
    )).length;
  };

  // Faturas ENCERRADAS (pagas/canceladas/etc) sem nenhum auditor — disparam
  // a 2a pergunta ("atualizar as ja pagas agora?"), so quando transferirAbertas
  // for true (fluxo "tudo em aberto"). "So as novas" nunca oferece essa opcao.
  const contarEncerradasSemAuditor = (carteira) => {
    const carteiraNorm = normalizarNomeTransportadora(resolverNomeTransportadora(carteira.transportadora));
    return state.faturas.filter((item) => (
      normalizarNomeTransportadora(resolverNomeTransportadora(item.transportadora)) === carteiraNorm
      && ENCERRADOS.has(item.status)
      && !item.auditor_nome
    )).length;
  };

  const [confirmacaoTransferencia, setConfirmacaoTransferencia] = useState(null);

  // Corrige faturas que ficaram sem auditor por causa do mismatch de nome
  // (carteira cadastrada com alias, fatura importada com o nome oficial —
  // ver aplicarAtribuicaoComEstado acima). So mexe em faturas SEM auditor
  // definido; quem ja tem auditor fica como esta, pra preservar continuidade.
  // Casamento por nome com fallbacks seguros: nome exato; sem sufixo de filial
  // ("RECOLI | SPO", "X - MATRIZ"); e prefixo, so quando aponta pra UMA carteira.
  const auditorPorNomeTransportadora = (nomeFatura, mapaPorCarteira) => {
    const nome = resolverNomeTransportadora(nomeFatura);
    const exato = mapaPorCarteira.get(normalizarNomeTransportadora(nome));
    if (exato) return exato;
    const semSufixo = normalizarNomeTransportadora(String(nome || '').split('|')[0].split(' - ')[0]);
    if (!semSufixo) return null;
    if (mapaPorCarteira.has(semSufixo)) return mapaPorCarteira.get(semSufixo);
    const candidatos = new Set();
    mapaPorCarteira.forEach((dados, chave) => {
      if (semSufixo.length >= 5 && (semSufixo.startsWith(`${chave} `) || chave.startsWith(`${semSufixo} `))) candidatos.add(dados.auditor_nome);
    });
    if (candidatos.size !== 1) return null;
    const unico = [...candidatos][0];
    let achado = null;
    mapaPorCarteira.forEach((dados) => { if (dados.auditor_nome === unico) achado = dados; });
    return achado;
  };
  // Diagnostico: faturas sem auditor agrupadas pelo nome que veio na fatura, pra
  // ver quais nomes nao casam com nenhuma carteira (e por que a sincronizacao nao pega).
  const semAuditorPorNome = useMemo(() => {
    const mapa = new Map();
    state.faturas.forEach((fatura) => {
      if (fatura.auditor_nome) return;
      const nome = fatura.transportadora || '(sem nome)';
      const atual = mapa.get(nome) || { nome, total: 0, abertas: 0, cnpj: '' };
      atual.total += 1;
      if (!ENCERRADOS.has(fatura.status)) atual.abertas += 1;
      if (!atual.cnpj && fatura.cnpj_transportadora) atual.cnpj = fatura.cnpj_transportadora;
      mapa.set(nome, atual);
    });
    return [...mapa.values()].sort((a, b) => b.abertas - a.abertas || b.total - a.total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.faturas]);
  // Correcao manual: escolhe a carteira certa pra um nome de fatura que nao casa.
  // Grava o vinculo (nome na fatura -> carteira) pra as proximas faturas ja casarem
  // e atribui o auditor da carteira as faturas sem auditor com esse nome.
  const [escolhaCarteira, setEscolhaCarteira] = useState({});
  const [atribuindoNome, setAtribuindoNome] = useState('');
  const carteirasComAuditor = useMemo(() => carteiras.filter((item) => item.auditor_nome)
    .sort((a, b) => a.transportadora.localeCompare(b.transportadora, 'pt-BR')), [carteiras]);
  const atribuirNomeACarteira = async (nomeFatura) => {
    const carteira = carteirasComAuditor.find((item) => item.transportadora === escolhaCarteira[nomeFatura]);
    if (!carteira) return;
    setAtribuindoNome(nomeFatura);
    setErroAtribuicao('');
    try {
      const existentes = await carregarVinculosTransportadoras();
      await salvarVinculosTransportadoras([...(existentes || []), { nomeCte: nomeFatura, nomeTabela: carteira.transportadora, origem: 'auditoria-carteira' }]);
      setMapaVinculos(criarMapaVinculosTransportadoras([...(existentes || []), { nomeCte: nomeFatura, nomeTabela: carteira.transportadora }]));
      const ids = state.faturas.filter((f) => !f.auditor_nome && (f.transportadora || '(sem nome)') === nomeFatura).map((f) => f.id);
      const resultado = await atribuirAuditorEmLote(state, ids, {
        auditorNome: carteira.auditor_nome, auditorEmail: carteira.auditor_email || '',
        descricao: `Nome "${nomeFatura}" vinculado a carteira ${carteira.transportadora} (${carteira.auditor_nome}).`,
        usuarioNome: carregarSessao()?.nome || 'Gestao',
      });
      onState(resultado.state);
      setResultadoSincronizacao({ corrigidas: resultado.atualizadas, aindaSemCarteira: resultado.state.faturas.filter((f) => !f.auditor_nome).length });
    } catch (error) {
      setErroAtribuicao(error.message || 'Erro ao vincular a carteira.');
    } finally {
      setAtribuindoNome('');
    }
  };
  const [sincronizandoAuditores, setSincronizandoAuditores] = useState(false);
  const [resultadoSincronizacao, setResultadoSincronizacao] = useState(null);
  const sincronizarFaturasSemAuditor = async () => {
    setSincronizandoAuditores(true);
    setResultadoSincronizacao(null);
    setErroAtribuicao('');
    try {
      const mapaAuditorPorCarteira = new Map();
      const mapaAuditorPorRaizCnpj = new Map();
      carteiras.forEach((carteira) => {
        if (!carteira.auditor_nome) return;
        const dadosAuditor = { auditor_nome: carteira.auditor_nome, auditor_email: carteira.auditor_email || '' };
        const chave = normalizarNomeTransportadora(resolverNomeTransportadora(carteira.transportadora));
        mapaAuditorPorCarteira.set(chave, dadosAuditor);
        const raizCarteira = obterRaizCnpj(carteira.cnpj_transportadora);
        if (raizCnpjValida(raizCarteira)) mapaAuditorPorRaizCnpj.set(raizCarteira, dadosAuditor);
      });
      // Casa primeiro por CNPJ (raiz) — imune a nome de transportadora
      // errado/divergente na fatura — e só cai pro nome+vínculo quando a
      // carteira não tem CNPJ cadastrado ou a fatura não tem CNPJ pra comparar.
      const resolverAuditor = (fatura) => {
        const raizFatura = obterRaizCnpj(fatura.cnpj_transportadora);
        if (raizCnpjValida(raizFatura) && mapaAuditorPorRaizCnpj.has(raizFatura)) return mapaAuditorPorRaizCnpj.get(raizFatura);
        return auditorPorNomeTransportadora(fatura.transportadora, mapaAuditorPorCarteira);
      };
      const pendentes = state.faturas.filter((fatura) => !fatura.auditor_nome && resolverAuditor(fatura));
      let estadoAtual = state;
      let corrigidas = 0;
      const gestorNome = carregarSessao()?.nome || 'Gestao';
      for (const fatura of pendentes) {
        const auditorDaCarteira = resolverAuditor(fatura);
        estadoAtual = await atualizarFaturaAuditoria(estadoAtual, { ...fatura, ...auditorDaCarteira }, {
          acao: 'AUDITOR_ATRIBUIDO', descricao: `Sincronizado com a carteira de ${auditorDaCarteira.auditor_nome} (correcao retroativa).`, usuario_nome: gestorNome,
        });
        corrigidas += 1;
      }
      const totalSemAuditorAntes = state.faturas.filter((f) => !f.auditor_nome).length;
      onState(estadoAtual);
      setResultadoSincronizacao({ corrigidas, aindaSemCarteira: totalSemAuditorAntes - corrigidas });
    } catch (error) {
      setErroAtribuicao(error.message || 'Erro ao sincronizar auditores.');
    } finally {
      setSincronizandoAuditores(false);
    }
  };

  const executarAtribuicaoUnica = async (carteira, usuario, transferirAbertas, atualizarEncerradasAgora = false) => {
    setErroAtribuicao('');
    setSalvandoAtribuicao(true);
    try {
      onState(await aplicarAtribuicaoComEstado(state, carteira, usuario, { transferirAbertas, atualizarEncerradasAgora }));
      setEditandoTransportadora(null);
      setAuditorId('');
      setAdicionandoParaAuditor(null);
      setTransportadoraParaAdicionar('');
      setConfirmacaoTransferencia(null);
      setConfirmacaoEncerradas(null);
    } catch (error) {
      setErroAtribuicao(error.message || 'Erro ao atribuir auditor.');
    } finally {
      setSalvandoAtribuicao(false);
    }
  };

  const executarAtribuicaoMassa = async (listaCarteiras, usuario, transferirAbertas, atualizarEncerradasAgora = false) => {
    setAplicandoMassa(true);
    setSalvandoAtribuicao(true);
    setErroAtribuicao('');
    try {
      let estadoAtual = state;
      for (const carteira of listaCarteiras) {
        estadoAtual = await aplicarAtribuicaoComEstado(estadoAtual, carteira, usuario, { transferirAbertas, atualizarEncerradasAgora });
      }
      onState(estadoAtual);
      setSelecionadas(new Set());
      setAuditorIdMassa('');
      setConfirmacaoTransferencia(null);
      setConfirmacaoEncerradas(null);
    } catch (error) {
      setErroAtribuicao(error.message || 'Erro ao atribuir auditor em massa.');
    } finally {
      setAplicandoMassa(false);
      setSalvandoAtribuicao(false);
    }
  };

  const [confirmacaoEncerradas, setConfirmacaoEncerradas] = useState(null);

  // 2a pergunta, so quando "tudo em aberto" foi escolhido (ou nao havia
  // conflito nenhum, o que já significa "tudo"): se tem fatura ja
  // encerrada/paga sem auditor, pergunta se atualiza agora (preenchimento
  // provisorio com o auditor anterior) ou deixa pra base historica resolver
  // depois. "So as novas" nunca chega a perguntar isso.
  const prosseguirComTransferencia = (tipo, alvo, usuario, transferirAbertas) => {
    const carteirasAlvo = tipo === 'unica' ? [alvo] : alvo;
    const encerradasPendentes = carteirasAlvo.reduce((total, c) => total + contarEncerradasSemAuditor(c), 0);
    if (transferirAbertas && encerradasPendentes > 0) {
      setConfirmacaoTransferencia(null);
      setConfirmacaoEncerradas({ tipo, alvo, usuario, encerradasPendentes });
      return;
    }
    if (tipo === 'unica') executarAtribuicaoUnica(alvo, usuario, transferirAbertas, false);
    else executarAtribuicaoMassa(alvo, usuario, transferirAbertas, false);
  };

  const atribuir = async () => {
    if (!editandoTransportadora || !auditorId) return;
    const usuario = auditores.find((u) => String(u.id) === String(auditorId));
    const carteira = carteiras.find((item) => item.transportadora === editandoTransportadora);
    if (!usuario || !carteira) return;
    const pendencias = contarPendenciasDeOutroAuditor(carteira, usuario.nome);
    if (pendencias > 0) {
      setConfirmacaoTransferencia({ tipo: 'unica', carteira, usuario, pendencias });
      return;
    }
    prosseguirComTransferencia('unica', carteira, usuario, true);
  };

  const adicionarTransportadoraAoAuditor = async (usuario) => {
    const carteira = carteiras.find((item) => item.transportadora === transportadoraParaAdicionar);
    if (!carteira) return;
    const pendencias = contarPendenciasDeOutroAuditor(carteira, usuario.nome);
    if (pendencias > 0) {
      setConfirmacaoTransferencia({ tipo: 'unica', carteira, usuario, pendencias });
      return;
    }
    prosseguirComTransferencia('unica', carteira, usuario, true);
  };

  const atribuirEmMassa = async () => {
    const usuario = auditores.find((u) => String(u.id) === String(auditorIdMassa));
    if (!usuario || !selecionadas.size) return;
    const listaCarteiras = [...selecionadas].map((nome) => carteiras.find((item) => item.transportadora === nome)).filter(Boolean);
    const pendencias = listaCarteiras.reduce((total, c) => total + contarPendenciasDeOutroAuditor(c, usuario.nome), 0);
    if (pendencias > 0) {
      setConfirmacaoTransferencia({ tipo: 'massa', listaCarteiras, usuario, pendencias });
      return;
    }
    prosseguirComTransferencia('massa', listaCarteiras, usuario, true);
  };

  return (
    <>
      <AmdProcessingOverlay ativo={salvandoAtribuicao} progresso={{}} mensagemRodape="Gravando a atribuição de auditor." />
      <div className="summary-strip">
        <Card
          label="Auditores ativos"
          value={new Set(carteiras.filter((item) => item.auditor_nome).map((item) => item.auditor_nome)).size}
          ativo={visao === 'auditor' && !filtroAuditor && !filtroVencimento && !filtroBusca}
          titulo="Ver a carteira por auditor"
          onClick={() => { setVisao('auditor'); setFiltroBusca(''); setFiltroAuditor(''); setFiltroVencimento(''); }}
        />
        <Card
          label="Transportadoras"
          value={carteiras.length}
          ativo={visao === 'transportadora' && !filtroAuditor && !filtroVencimento && !filtroBusca}
          titulo="Mostrar todas as transportadoras (limpa os filtros)"
          onClick={() => { setVisao('transportadora'); setFiltroBusca(''); setFiltroAuditor(''); setFiltroVencimento(''); }}
        />
        <Card
          label="Transportadoras sem auditor"
          value={carteiras.filter((item) => !item.auditor_nome).length}
          color="#9b1111"
          ativo={filtroAuditor === 'SEM_AUDITOR'}
          titulo="Mostrar só as transportadoras sem auditor"
          onClick={() => { setVisao('transportadora'); setFiltroBusca(''); setFiltroAuditor((atual) => (atual === 'SEM_AUDITOR' ? '' : 'SEM_AUDITOR')); }}
        />
        <Card
          label="Faturas vencidas"
          value={carteiras.reduce((total, item) => total + item.vencidas, 0)}
          color="#9b1111"
          ativo={filtroVencimento === 'vencida'}
          titulo="Mostrar só as transportadoras com fatura vencida"
          onClick={() => { setVisao('transportadora'); setFiltroVencimento((atual) => (atual === 'vencida' ? '' : 'vencida')); }}
        />
        <Card
          label="Faturas sem auditor"
          value={semAuditorPorNome.reduce((total, linha) => total + linha.abertas, 0)}
          detail={`em aberto, ${semAuditorPorNome.filter((linha) => linha.abertas > 0).length} nome(s) na fatura · ${semAuditorPorNome.reduce((total, linha) => total + linha.total, 0)} no total`}
          color="#b45309"
          titulo="Ir para a lista de faturas sem auditor (nomes que nao casam com a carteira)"
          onClick={() => refListaSemAuditor.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
        />
      </div>
      <div className="table-card" style={{ marginTop: 12 }}>
        <div className="panel-title audit-table-title">Sincronizar faturas sem auditor</div>
        <p style={{ margin: '0 0 10px' }}>
          Corrige faturas que ficaram sem auditor por causa do nome da transportadora (alias diferente da carteira).
          Só atualiza faturas SEM auditor definido — quem já tem auditor não muda.
        </p>
        <button type="button" onClick={sincronizarFaturasSemAuditor} disabled={sincronizandoAuditores}>
          {sincronizandoAuditores ? 'Sincronizando...' : 'Sincronizar faturas sem auditor'}
        </button>
        {resultadoSincronizacao && (
          <p style={{ marginTop: 8 }}>
            {resultadoSincronizacao.corrigidas} fatura(s) corrigida(s).
            {resultadoSincronizacao.aindaSemCarteira > 0
              ? ` ${resultadoSincronizacao.aindaSemCarteira} continuam sem auditor porque a transportadora ainda não tem carteira atribuída.`
              : ''}
          </p>
        )}
        {erroAtribuicao && <p className="error-text">{erroAtribuicao}</p>}
        {semAuditorPorNome.length > 0 && (
          <div ref={refListaSemAuditor} style={{ marginTop: 12, scrollMarginTop: 80 }}>
            <strong>Faturas sem auditor, por nome da transportadora na fatura</strong>
            <p style={{ margin: '4px 0 8px', color: '#475569' }}>Mostra o nome exatamente como veio na fatura. Nomes com sufixo (ex.: “| SPO”) ou diferentes do cadastro são os que a sincronização não acha. As primeiras 40, das que têm mais faturas em aberto.</p>
            <div className="sim-analise-tabela-wrap">
              <table className="sim-analise-tabela">
                <thead><tr><th>Nome na fatura</th><th>CNPJ (fatura)</th><th>Em aberto</th><th>Total sem auditor</th><th>Carteira encontrada</th><th>Escolher a carteira certa</th></tr></thead>
                <tbody>
                  {semAuditorPorNome.slice(0, 40).map((linha) => {
                    const chaveNome = normalizarNomeTransportadora(resolverNomeTransportadora(linha.nome));
                    const carteiraExata = mapaCarteirasExistentes.get(chaveNome);
                    return (
                      <tr key={linha.nome}>
                        <td>{linha.nome}</td>
                        <td>{linha.cnpj || <span style={{ color: '#9b1111' }}>sem CNPJ</span>}</td>
                        <td style={{ fontWeight: 700 }}>{linha.abertas}</td>
                        <td>{linha.total}</td>
                        <td>{carteiraExata ? (carteiraExata.auditor_nome ? <>{carteiraExata.auditor_nome} <span style={{ color: '#b45309' }}>(clique em Sincronizar)</span></> : <span style={{ color: '#9b1111' }}>carteira existe, sem auditor</span>) : <span style={{ color: '#9b1111' }}>nenhuma carteira com esse nome</span>}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <SelectBuscavel
                              value={escolhaCarteira[linha.nome] || ''}
                              onChange={(valor) => setEscolhaCarteira((atual) => ({ ...atual, [linha.nome]: valor }))}
                              opcoes={carteirasComAuditor.map((c) => ({ value: c.transportadora, label: `${c.transportadora} — ${c.auditor_nome}` }))}
                              placeholder="Digite parte do nome…"
                              style={{ width: 280 }}
                            />
                            <button type="button" disabled={!escolhaCarteira[linha.nome] || Boolean(atribuindoNome)} onClick={() => atribuirNomeACarteira(linha.nome)}>
                              {atribuindoNome === linha.nome ? 'Aplicando...' : 'Vincular'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {semAuditorPorNome.length > 40 && <p style={{ color: '#64748b' }}>+ {semAuditorPorNome.length - 40} nome(s) na fila.</p>}
          </div>
        )}
      </div>
      {porAuditor.size > 0 && (
        <div className="table-card">
          <div className="panel-title audit-table-title">Carga por auditor</div>
          <div className="sim-analise-tabela-wrap">
            <table className="sim-analise-tabela">
              <thead><tr><th>Auditor</th><th>Transportadoras</th><th>Faturas</th><th>CT-es</th></tr></thead>
              <tbody>
                {[...porAuditor.entries()].map(([nome, acumulado]) => (
                  <tr key={nome}>
                    <td><strong>{nome}</strong></td>
                    <td>{acumulado.transportadoras}</td>
                    <td>{acumulado.faturas}</td>
                    <td>{acumulado.ctes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <div className="sim-actions" style={{ marginBottom: 12 }}>
        <button className={visao === 'transportadora' ? 'btn-primary' : 'btn-secondary'} onClick={() => setVisao('transportadora')}>Por transportadora</button>
        <button className={visao === 'auditor' ? 'btn-primary' : 'btn-secondary'} onClick={() => setVisao('auditor')}>Por auditor</button>
      </div>
      <div className="sim-actions" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <input
          type="text"
          placeholder="Buscar transportadora..."
          value={filtroBusca}
          onChange={(e) => setFiltroBusca(e.target.value)}
          style={{ minWidth: 200 }}
        />
        <select value={filtroAuditor} onChange={(e) => setFiltroAuditor(e.target.value)}>
          <option value="">Todos os auditores</option>
          <option value="SEM_AUDITOR">Sem auditor definido</option>
          {auditores.map((u) => <option key={u.id} value={u.nome}>{u.nome}</option>)}
        </select>
        <select value={filtroVencimento} onChange={(e) => setFiltroVencimento(e.target.value)}>
          {OPCOES_FILTRO_VENCIMENTO.map((opcao) => <option key={opcao.value} value={opcao.value}>{opcao.label}</option>)}
        </select>
        {(filtroBusca || filtroAuditor || filtroVencimento) && (
          <button className="btn-secondary audit-small-button" onClick={() => { setFiltroBusca(''); setFiltroAuditor(''); setFiltroVencimento(''); }}>Limpar filtros</button>
        )}
        <small style={{ color: 'var(--muted, #5f7197)' }}>{carteirasFiltradas.length} de {carteiras.length} transportadora(s)</small>
      </div>
      {visao === 'transportadora' ? (
        <div className="table-card">
          <div className="panel-title audit-table-title">Distribuicao de carteiras</div>
          {carregandoTransportadoras && <div style={{ padding: '4px 4px 8px' }}>Carregando transportadoras...</div>}
          {erroTransportadoras && <div className="error-text" style={{ padding: '4px 4px 8px' }}>{erroTransportadoras}</div>}
          {erroAtribuicao && <div className="error-text" style={{ padding: '4px 4px 8px' }}>{erroAtribuicao}</div>}
          {selecionadas.size > 0 && (
            <div className="sim-actions" style={{ margin: '4px 4px 12px', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <strong>{selecionadas.size} selecionada(s)</strong>
              <select value={auditorIdMassa} onChange={(e) => setAuditorIdMassa(e.target.value)} disabled={aplicandoMassa}>
                <option value="">Selecione um auditor</option>
                {auditores.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
              </select>
              <button className="btn-primary audit-small-button" onClick={atribuirEmMassa} disabled={!auditorIdMassa || aplicandoMassa}>
                {aplicandoMassa ? 'Atribuindo...' : 'Atribuir às selecionadas'}
              </button>
              <button className="btn-secondary audit-small-button" onClick={() => setSelecionadas(new Set())} disabled={aplicandoMassa}>Limpar seleção</button>
            </div>
          )}
          <div className="sim-analise-tabela-wrap">
            <table className="sim-analise-tabela">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      checked={carteirasFiltradas.length > 0 && carteirasFiltradas.every((item) => selecionadas.has(item.transportadora))}
                      onChange={(e) => setSelecionadas(e.target.checked ? new Set(carteirasFiltradas.map((item) => item.transportadora)) : new Set())}
                    />
                  </th>
                  <th>Auditor</th><th>Desde</th><th>Transportadora</th><th>Faturas</th><th>CT-es</th><th>Valor em aberto</th><th>Vencidas</th><th>Vencendo</th><th>Aguardando retorno</th><th>Pagas</th><th>Canceladas</th><th></th>
                </tr>
              </thead>
              <tbody>
                {carteirasFiltradas.map((item) => (
                  <Fragment key={item.transportadora}>
                    <tr>
                      <td><input type="checkbox" checked={selecionadas.has(item.transportadora)} onChange={() => alternarSelecao(item.transportadora)} /></td>
                      <td>{item.auditor_nome || <strong className="error-text">SEM AUDITOR DEFINIDO</strong>}</td>
                      <td>{dataBr(item.atribuido_em)}</td>
                      <td><strong>{item.transportadora}</strong></td><td>{item.quantidade}</td><td>{item.ctes}</td><td>{dinheiro(item.valor)}</td>
                      <td>{item.vencidas}</td><td>{item.vencendo}</td><td>{item.aguardando}</td><td>{item.pagas}</td><td>{item.canceladas}</td>
                      <td>
                        <button
                          className="btn-secondary audit-small-button"
                          onClick={() => {
                            if (editandoTransportadora === item.transportadora) { setEditandoTransportadora(null); return; }
                            setEditandoTransportadora(item.transportadora);
                            const atual = auditores.find((u) => u.nome === item.auditor_nome);
                            setAuditorId(atual ? atual.id : '');
                          }}
                        >
                          {item.auditor_nome ? 'Alterar auditor' : 'Atribuir auditor'}
                        </button>
                        <button
                          className="btn-secondary audit-small-button"
                          onClick={() => {
                            if (historicoAberto === item.transportadora) { setHistoricoAberto(null); return; }
                            abrirHistorico(item.transportadora);
                          }}
                        >
                          Histórico
                        </button>
                      </td>
                    </tr>
                    {editandoTransportadora === item.transportadora && (
                      <tr>
                        <td colSpan={13} style={{ background: 'var(--panel-soft, #f8faff)' }}>
                          <div className="sim-actions" style={{ flexWrap: 'wrap', gap: 8, alignItems: 'center', padding: '8px 4px' }}>
                            <strong>Atribuir {item.transportadora}:</strong>
                            <select value={auditorId} onChange={(e) => setAuditorId(e.target.value)} disabled={carregandoAuditores}>
                              <option value="">{carregandoAuditores ? 'Carregando...' : 'Selecione um auditor'}</option>
                              {auditores.map((u) => (
                                <option key={u.id} value={u.id}>{u.nome}{porAuditor.get(u.nome) ? ` — ${porAuditor.get(u.nome).faturas} fatura(s), ${porAuditor.get(u.nome).ctes} CT-e(s)` : ''}</option>
                              ))}
                            </select>
                            <button className="btn-primary audit-small-button" onClick={atribuir} disabled={!auditorId}>Salvar</button>
                            <button className="btn-secondary audit-small-button" onClick={() => setEditandoTransportadora(null)}>Cancelar</button>
                            {erroAuditores && <small className="error-text">{erroAuditores}</small>}
                            {!carregandoAuditores && !auditores.length && !erroAuditores && (
                              <small className="error-text">Nenhum usuário com perfil "Auditoria de Fretes" cadastrado.</small>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                    {historicoAberto === item.transportadora && (
                      <tr>
                        <td colSpan={13} style={{ background: 'var(--panel-soft, #f8faff)' }}>
                          <div style={{ padding: '8px 4px' }}>
                            <strong>Histórico de auditores — {item.transportadora}</strong>
                            {carregandoHistorico && <div>Carregando...</div>}
                            {erroHistorico && <div className="error-text">{erroHistorico}</div>}
                            {!carregandoHistorico && !erroHistorico && (
                              historicoItens.length ? (
                                <table className="sim-analise-tabela" style={{ marginTop: 8 }}>
                                  <thead><tr><th>Auditor</th><th>Atribuído em</th><th>Atribuído por</th></tr></thead>
                                  <tbody>
                                    {historicoItens.map((h) => (
                                      <tr key={h.id}>
                                        <td>{h.auditor_nome || '-'}</td>
                                        <td>{dataBr(h.atribuido_em)}</td>
                                        <td>{h.atribuido_por || '-'}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              ) : <div style={{ padding: '8px 0' }}>Nenhuma troca de auditor registrada ainda para essa transportadora.</div>
                            )}
                            <div className="audit-form-actions" style={{ marginTop: 10 }}>
                              <button className="btn-secondary audit-small-button" onClick={() => setHistoricoAberto(null)}>Fechar</button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="table-card">
          <div className="panel-title audit-table-title">Carteira por auditor</div>
          {!auditores.length && (
            <div style={{ padding: '12px 4px' }}>
              {carregandoAuditores ? 'Carregando auditores...' : (erroAuditores || 'Nenhum usuário com perfil "Auditoria de Fretes" cadastrado.')}
            </div>
          )}
          {(filtroAuditor && filtroAuditor !== 'SEM_AUDITOR' ? auditores.filter((u) => u.nome === filtroAuditor) : auditores).map((u) => {
            const transportadorasDoAuditor = carteirasFiltradas.filter((item) => item.auditor_nome === u.nome);
            const disponiveis = carteiras.filter((item) => item.auditor_nome !== u.nome);
            return (
              <div key={u.id} style={{ borderTop: '1px solid var(--border, #e2e8f0)', padding: '14px 4px' }}>
                <div className="sim-actions" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{u.nome}</strong>
                  <button className="btn-secondary audit-small-button" onClick={() => { setAdicionandoParaAuditor(u.id); setTransportadoraParaAdicionar(''); }}>+ Adicionar transportadora</button>
                </div>
                {transportadorasDoAuditor.length ? (
                  <table className="sim-analise-tabela" style={{ marginTop: 8 }}>
                    <thead><tr><th>Transportadora</th><th>Faturas</th><th>CT-es</th><th>Valor em aberto</th><th>Vencidas</th><th>Pagas</th><th>Canceladas</th></tr></thead>
                    <tbody>
                      {transportadorasDoAuditor.map((item) => (
                        <tr key={item.transportadora}>
                          <td>{item.transportadora}</td><td>{item.quantidade}</td><td>{item.ctes}</td><td>{dinheiro(item.valor)}</td><td>{item.vencidas}</td><td>{item.pagas}</td><td>{item.canceladas}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <div style={{ padding: '8px 0', color: 'var(--muted, #5f7197)' }}>Nenhuma transportadora atribuída ainda.</div>
                )}
                {adicionandoParaAuditor === u.id && (
                  <div className="form-grid three" style={{ marginTop: 10 }}>
                    <label className="field">
                      Transportadora
                      <SelectBuscavel
                        value={transportadoraParaAdicionar}
                        onChange={setTransportadoraParaAdicionar}
                        opcoes={disponiveis.map((item) => ({ value: item.transportadora, label: `${item.transportadora}${item.auditor_nome ? ` (atual: ${item.auditor_nome})` : ''}` }))}
                        placeholder="Digite parte do nome da transportadora…"
                      />
                    </label>
                    <div className="audit-form-actions">
                      <button className="btn-secondary" onClick={() => setAdicionandoParaAuditor(null)}>Cancelar</button>
                      <button className="btn-primary" onClick={() => adicionarTransportadoraAoAuditor(u)} disabled={!transportadoraParaAdicionar}>Adicionar</button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {confirmacaoTransferencia && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 100001, display: 'grid', placeItems: 'center', padding: 20 }}
          onClick={() => !salvandoAtribuicao && setConfirmacaoTransferencia(null)}
        >
          <div className="sim-card" style={{ width: 'min(520px, 100%)' }} onClick={(event) => event.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Faturas pendentes com outro auditor</h3>
            <p style={{ color: '#475569' }}>
              {confirmacaoTransferencia.tipo === 'unica'
                ? `A transportadora ${confirmacaoTransferencia.carteira.transportadora} tem ${confirmacaoTransferencia.pendencias} fatura(s) aberta(s) (vencida ou a vencer) ainda com outro auditor. Faturas já pagas/canceladas nunca mudam de auditor.`
                : `As transportadoras selecionadas têm, no total, ${confirmacaoTransferencia.pendencias} fatura(s) aberta(s) (vencida ou a vencer) ainda com outro auditor. Faturas já pagas/canceladas nunca mudam de auditor.`}
            </p>
            <p style={{ color: '#475569' }}>O que fazer com essas faturas pendentes?</p>
            <div className="audit-form-actions" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
              <button
                className="btn-primary"
                disabled={salvandoAtribuicao}
                onClick={() => prosseguirComTransferencia(
                  confirmacaoTransferencia.tipo,
                  confirmacaoTransferencia.tipo === 'unica' ? confirmacaoTransferencia.carteira : confirmacaoTransferencia.listaCarteiras,
                  confirmacaoTransferencia.usuario,
                  true,
                )}
              >
                Transferir para {confirmacaoTransferencia.usuario.nome}
              </button>
              <button
                className="btn-secondary"
                disabled={salvandoAtribuicao}
                onClick={() => prosseguirComTransferencia(
                  confirmacaoTransferencia.tipo,
                  confirmacaoTransferencia.tipo === 'unica' ? confirmacaoTransferencia.carteira : confirmacaoTransferencia.listaCarteiras,
                  confirmacaoTransferencia.usuario,
                  false,
                )}
              >
                Manter com quem já está tratando (só as novas vão para {confirmacaoTransferencia.usuario.nome})
              </button>
              <button className="btn-secondary" disabled={salvandoAtribuicao} onClick={() => setConfirmacaoTransferencia(null)}>Cancelar</button>
            </div>
          </div>
        </div>
      )}
      {confirmacaoEncerradas && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 100001, display: 'grid', placeItems: 'center', padding: 20 }}
          onClick={() => !salvandoAtribuicao && setConfirmacaoEncerradas(null)}
        >
          <div className="sim-card" style={{ width: 'min(520px, 100%)' }} onClick={(event) => event.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Faturas já pagas sem auditor</h3>
            <p style={{ color: '#475569' }}>
              Existem {confirmacaoEncerradas.encerradasPendentes} fatura(s) já encerrada(s) (paga/cancelada/etc) sem nenhum auditor definido.
              Devo atualizar todas agora? Elas recebem o auditor que estava na carteira antes desta troca (preenchimento provisório —
              a base histórica real ainda vai ser importada depois pra corrigir os nomes definitivos).
            </p>
            <div className="audit-form-actions" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
              <button
                className="btn-primary"
                disabled={salvandoAtribuicao}
                onClick={() => (confirmacaoEncerradas.tipo === 'unica'
                  ? executarAtribuicaoUnica(confirmacaoEncerradas.alvo, confirmacaoEncerradas.usuario, true, true)
                  : executarAtribuicaoMassa(confirmacaoEncerradas.alvo, confirmacaoEncerradas.usuario, true, true))}
              >
                Sim, atualizar as {confirmacaoEncerradas.encerradasPendentes} agora
              </button>
              <button
                className="btn-secondary"
                disabled={salvandoAtribuicao}
                onClick={() => (confirmacaoEncerradas.tipo === 'unica'
                  ? executarAtribuicaoUnica(confirmacaoEncerradas.alvo, confirmacaoEncerradas.usuario, true, false)
                  : executarAtribuicaoMassa(confirmacaoEncerradas.alvo, confirmacaoEncerradas.usuario, true, false))}
              >
                Não, deixar pra base histórica resolver depois
              </button>
              <button className="btn-secondary" disabled={salvandoAtribuicao} onClick={() => setConfirmacaoEncerradas(null)}>Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// CT-es de uma fatura ja cruzados com a base auditada (rota, peso, NF, calculo AMD).
async function carregarCtesFaturaParaAprovacao(fatura) {
  return (await carregarDetalhesExatosFaturas([fatura.id])).get(fatura.id) || [];
}

// Fila de faturas onde a auditoria calculou cobranca a maior (desconto a
// aplicar) e o auditor respondeu se sera descontado — a gestao (eu/Carol)
// decide: aprovar com desconto, aprovar sem desconto (o adicional vira saldo
// autorizado), autorizar e mandar pra Suprimentos ajustar a tabela, ou recusar.

// Botao do laudo que leva a transportadora ao portal de comprovantes de entrega.
const botaoPortalEntrega = (url, rotulo = 'Responder e enviar comprovantes de entrega') => (url
  ? `<p style="margin:10px 0 0"><a href="${escapeHtmlAuditoria(url)}" target="_blank" rel="noopener" style="display:inline-block;padding:10px 16px;background:#b91c1c;color:#fff;border-radius:8px;font-weight:700;text-decoration:none;font-size:13px">${escapeHtmlAuditoria(rotulo)}</a></p>`
  : '');

const ROTULO_RESPOSTA_ENTREGA = { ENTREGUE: 'Entregue (comprovante)', NAO_ENTREGUE: 'Nao entregue / devolucao', EM_ANALISE: 'Em analise' };

// Respostas da transportadora (portal de entrega): o auditor confere os comprovantes e
// aprova (CT-e passa a contar como entregue) ou rejeita (transportadora reenvia).
function RespostasEntregaFatura({ faturaId, usuarioNome, aoValidar }) {
  const [respostas, setRespostas] = useState(null);
  const [erro, setErro] = useState('');
  const [processando, setProcessando] = useState('');
  const carregar = async () => setRespostas(await carregarRespostasEntregaFatura(faturaId));
  useEffect(() => { carregar(); }, [faturaId]);

  const validar = async (resposta, aprovar) => {
    let observacao = '';
    if (!aprovar) {
      observacao = window.prompt('Motivo da rejeicao (a transportadora vera ao reenviar):') || '';
      if (!observacao.trim()) return;
    }
    setProcessando(resposta.id);
    setErro('');
    try {
      await validarRespostaEntrega({ id: resposta.id, aprovar, observacao, usuarioNome });
      await carregar();
      aoValidar?.();
    } catch (error) {
      setErro(error.message || String(error));
    } finally {
      setProcessando('');
    }
  };

  if (!respostas?.length) return null;
  return (
    <div className="hint-box compact" style={{ marginBottom: 10 }}>
      <strong>Respostas da transportadora sobre entregas ({respostas.length})</strong>
      {erro && <div className="error-text">{erro}</div>}
      <div className="sim-analise-tabela-wrap" style={{ maxHeight: 280, overflow: 'auto', marginTop: 6 }}>
        <table className="sim-analise-tabela">
          <thead><tr><th>CT-e</th><th>Resposta</th><th>Justificativa</th><th>Comprovantes</th><th>Enviado por</th><th>Status</th><th /></tr></thead>
          <tbody>
            {respostas.map((r) => (
              <tr key={r.id}>
                <td>{r.numero_cte || String(r.chave).slice(-9)}</td>
                <td>{ROTULO_RESPOSTA_ENTREGA[r.resposta] || r.resposta}</td>
                <td style={{ fontSize: 12, maxWidth: 280 }}>{r.justificativa || '-'}</td>
                <td>{(r.anexos || []).length ? (r.anexos || []).map((a) => <div key={a.path}><a href={urlAnexoEntrega(a.path)} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>📎 {a.nome}</a></div>) : '-'}</td>
                <td style={{ fontSize: 12 }}>{r.respondido_por || '-'}<br />{r.respondido_em ? new Date(r.respondido_em).toLocaleString('pt-BR') : ''}</td>
                <td>{r.status_validacao === 'APROVADO' ? <strong style={{ color: '#14733b' }}>Aprovada</strong> : r.status_validacao === 'REJEITADO' ? <strong style={{ color: '#9b1111' }}>Rejeitada</strong> : 'Aguardando'}{r.observacao_validacao ? <div style={{ fontSize: 11 }}>{r.observacao_validacao}</div> : null}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {r.status_validacao === 'PENDENTE' && (
                    <>
                      <button type="button" className="btn-primary audit-small-button" disabled={processando === r.id} onClick={() => validar(r, true)} title={r.resposta === 'ENTREGUE' ? 'CT-e passa a contar como entregue' : 'Registra a resposta como conferida'}>Aprovar</button>{' '}
                      <button type="button" className="btn-secondary audit-small-button" disabled={processando === r.id} onClick={() => validar(r, false)}>Rejeitar</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// Respostas da transportadora no portal "Confirmar fatura": por CT-e com cobranca acima,
// concordo (com o desconto que ela reconhece) ou nao concordo (com motivo). A auditoria decide CT-e a CT-e:
// aceitar, aceitar com ajuste (meio termo: desconto acordado) ou rejeitar; tambem em lote pelos selecionados.
function RespostasDivergenciaFatura({ faturaId, usuarioNome, aoMudarConfirmacao, destaque = false }) {
  const [linhas, setLinhas] = useState(null);
  const [erro, setErro] = useState('');
  const [processando, setProcessando] = useState('');
  const [selecionados, setSelecionados] = useState(() => new Set());
  const carregar = async () => { setLinhas(await carregarDivergenciasFatura(faturaId)); setSelecionados(new Set()); };
  useEffect(() => { carregar(); }, [faturaId]);
  const pendente = (r) => Boolean(r.resposta) && (r.status_validacao || 'PENDENTE') === 'PENDENTE';
  // Roda a decisao nas linhas, uma a uma. Devolve o ultimo status da confirmacao, ou undefined se falhou.
  const executar = async (chave, lista, fn) => {
    setProcessando(chave);
    setErro('');
    try {
      let novoStatus = null;
      for (const linha of lista) {
        // eslint-disable-next-line no-await-in-loop
        novoStatus = await fn(linha);
      }
      await carregar();
      return novoStatus;
    } catch (error) {
      setErro(error.message || String(error));
      await carregar();
      return undefined;
    } finally {
      setProcessando('');
    }
  };
  const aceitar = async (lista) => {
    const novoStatus = await executar(lista.length === 1 ? lista[0].id : 'lote', lista, (linha) => validarRespostaDivergencia({ linha, aprovar: true, usuarioNome }));
    if (novoStatus !== undefined) aoMudarConfirmacao?.(novoStatus);
  };
  const rejeitar = async (lista) => {
    const observacao = (window.prompt(`Motivo da rejeição de ${lista.length} CT-e(s) (a transportadora verá ao responder de novo):`) || '').trim();
    if (!observacao) return;
    const novoStatus = await executar(lista.length === 1 ? lista[0].id : 'lote', lista, (linha) => validarRespostaDivergencia({ linha, aprovar: false, observacao, usuarioNome }));
    if (novoStatus !== undefined) aoMudarConfirmacao?.('CONTESTADO');
  };
  const aceitarComAjuste = async (linha) => {
    const sugestao = linha.resposta === 'CONCORDO' ? Number(linha.valor_desconto || 0) : Number(linha.diferenca || 0);
    const texto = window.prompt(
      `CT-e ${linha.numero_cte || linha.chave}: cobrança acima de ${dinheiro(linha.diferenca)}.\nO fornecedor ${linha.resposta === 'CONCORDO' ? `reconheceu ${dinheiro(linha.valor_desconto)}` : 'não concordou'}.\n\nDesconto acordado neste CT-e (R$):`,
      sugestao.toFixed(2).replace('.', ','),
    );
    if (texto == null) return;
    const limpo = String(texto).trim();
    const valor = Number(limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo);
    if (!limpo || !Number.isFinite(valor) || valor < 0) { setErro('Valor de desconto inválido.'); return; }
    if (valor > Number(linha.diferenca || 0) + 0.005) { setErro(`O desconto acordado (${dinheiro(valor)}) não pode passar da cobrança acima (${dinheiro(linha.diferenca)}).`); return; }
    const observacao = (window.prompt('Observação do acordo (opcional):') || '').trim();
    const novoStatus = await executar(linha.id, [linha], (l) => validarRespostaDivergencia({ linha: l, aprovar: true, descontoAcordado: valor, observacao, usuarioNome }));
    if (novoStatus !== undefined) aoMudarConfirmacao?.(novoStatus);
  };
  if (!linhas || !linhas.length) return null;
  const respondidas = linhas.filter((r) => r.resposta);
  const pendentes = respondidas.filter(pendente);
  const selecionadasPendentes = pendentes.filter((r) => selecionados.has(r.id));
  const concordou = respondidas.filter((r) => r.resposta === 'CONCORDO').length;
  const totalReconhecido = respondidas.filter((r) => r.resposta === 'CONCORDO').reduce((acc, r) => acc + Number(r.valor_desconto || 0), 0);
  const totalAceito = respondidas.filter((r) => r.status_validacao === 'ACEITO').reduce((acc, r) => acc + descontoValidoDivergencia(r), 0);
  const alternar = (id) => setSelecionados((atual) => { const n = new Set(atual); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const todosMarcados = pendentes.length > 0 && pendentes.every((r) => selecionados.has(r.id));
  const ocupado = Boolean(processando);
  return (
    <div className="hint-box compact" style={{ marginBottom: 10, ...(destaque && pendentes.length ? { borderColor: '#fdba74', background: '#fff7ed' } : {}) }}>
      <strong>Devolutiva do fornecedor por CT-e — {respondidas.length} de {linhas.length} CT-e(s) com cobrança acima respondidos</strong>
      <div style={{ fontSize: 12, marginTop: 4 }}>
        {respondidas.length
          ? (
            <>
              Concordou em {concordou}, não concordou em {respondidas.length - concordou}. Desconto reconhecido pelo fornecedor: <strong>{dinheiro(totalReconhecido)}</strong>. Desconto aceito pela auditoria até agora: <strong>{dinheiro(totalAceito)}</strong>.
              {pendentes.length ? <strong style={{ color: '#c2410c' }}> {pendentes.length} resposta(s) aguardando sua validação.</strong> : null}
            </>
          )
          : 'Laudo com estes CT-es enviado ao fornecedor; nenhuma resposta por CT-e ainda.'}
      </div>
      {pendentes.some((r) => r.resposta === 'NAO_CONCORDO') && (
        <div style={{ marginTop: 8 }}>
          <ValidacaoAutomaticaDevolutivas
            faturaId={faturaId}
            usuarioNome={usuarioNome}
            onConcluido={(retorno) => { carregar(); if (retorno?.faturasAprovadas > 0) aoMudarConfirmacao?.('APROVADO'); }}
          />
        </div>
      )}
      {pendentes.length > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          <button type="button" className="btn-primary audit-small-button" disabled={ocupado || !selecionadasPendentes.length} onClick={() => aceitar(selecionadasPendentes)}>Aceitar selecionadas ({selecionadasPendentes.length})</button>
          <button type="button" className="btn-secondary audit-small-button" disabled={ocupado || !selecionadasPendentes.length} onClick={() => rejeitar(selecionadasPendentes)}>Rejeitar selecionadas ({selecionadasPendentes.length})</button>
          <button type="button" className="btn-secondary audit-small-button" disabled={ocupado} onClick={() => { if (window.confirm(`Aceitar as ${pendentes.length} resposta(s) pendente(s) como o fornecedor respondeu?`)) aceitar(pendentes); }}>Aceitar todas pendentes</button>
        </div>
      )}
      {erro && <div className="error-text">{erro}</div>}
      {respondidas.length > 0 && (
        <div className="sim-analise-tabela-wrap" style={{ maxHeight: 360, overflow: 'auto', marginTop: 6 }}>
          <table className="sim-analise-tabela">
            <thead>
              <tr>
                <th>{pendentes.length > 0 && <input type="checkbox" checked={todosMarcados} onChange={() => setSelecionados(todosMarcados ? new Set() : new Set(pendentes.map((r) => r.id)))} title="Marcar todas as pendentes" />}</th>
                <th>CT-e</th><th>Cobrado</th><th>Calculado</th><th>Cobrança acima</th><th>Resposta</th><th>Desconto do fornecedor</th><th>Motivo / justificativa</th><th>Enviado por</th><th>Auditoria</th><th>Desconto aceito</th><th />
              </tr>
            </thead>
            <tbody>
              {respondidas.map((r) => (
                <tr key={r.id} style={pendente(r) ? { background: '#fffbeb' } : undefined}>
                  <td>{pendente(r) && <input type="checkbox" checked={selecionados.has(r.id)} onChange={() => alternar(r.id)} />}</td>
                  <td>{r.numero_cte || String(r.chave).slice(-9)}</td>
                  <td>{dinheiro(r.valor_cobrado)}</td>
                  <td>{dinheiro(r.valor_calculado)}</td>
                  <td>{dinheiro(r.diferenca)}</td>
                  <td>{r.resposta === 'CONCORDO' ? <strong style={{ color: '#14733b' }}>Concorda</strong> : <strong style={{ color: '#9b1111' }}>Não concorda</strong>}</td>
                  <td>{r.resposta === 'CONCORDO' ? dinheiro(r.valor_desconto) : '-'}</td>
                  <td style={{ fontSize: 12, maxWidth: 280, whiteSpace: 'pre-wrap' }}>{r.justificativa || '-'}</td>
                  <td style={{ fontSize: 12 }}>{r.respondido_por || '-'}<br />{r.respondido_em ? new Date(r.respondido_em).toLocaleString('pt-BR') : ''}</td>
                  <td>
                    {r.status_validacao === 'ACEITO'
                      ? <strong style={{ color: '#14733b' }}>{r.desconto_acordado != null ? 'Aceita c/ ajuste' : 'Aceita'}</strong>
                      : r.status_validacao === 'REJEITADO'
                        ? <strong style={{ color: '#9b1111' }}>Rejeitada</strong>
                        : <span style={{ color: '#c2410c', fontWeight: 600 }}>Aguardando você</span>}
                    {r.validado_por ? <div style={{ fontSize: 11 }}>{r.validado_por}</div> : null}
                    {r.observacao_validacao ? <div style={{ fontSize: 11 }}>{r.observacao_validacao}</div> : null}
                  </td>
                  <td>{r.status_validacao === 'ACEITO' ? dinheiro(descontoValidoDivergencia(r)) : '-'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {pendente(r) && (
                      <>
                        <button type="button" className="btn-primary audit-small-button" disabled={ocupado} onClick={() => aceitar([r])} title="Aceita como o fornecedor respondeu">Aceitar</button>{' '}
                        <button type="button" className="btn-secondary audit-small-button" disabled={ocupado} onClick={() => aceitarComAjuste(r)} title="Meio termo: aceita com outro valor de desconto neste CT-e">Aceitar c/ ajuste</button>{' '}
                        <button type="button" className="btn-secondary audit-small-button" disabled={ocupado} onClick={() => rejeitar([r])} title="Devolve ao fornecedor para responder de novo">Rejeitar</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const DECISOES_GESTAO = {
  APROVACAO_GESTAO_CONFIRMOU_DESCONTO: 'Aprovada COM desconto',
  APROVACAO_GESTAO_SEM_DESCONTO: 'Aprovada SEM desconto',
  APROVACAO_GESTAO_LIBEROU_SEM_DIFERENCA: 'Liberada — sem diferenca',
  APROVACAO_GESTAO_LIBEROU_AUDITORIA_FUTURA: 'Liberada — auditoria futura',
  APROVACAO_GESTAO_AUTORIZOU_E_ENVIOU_SUPRIMENTOS: 'Enviada p/ Suprimentos',
  APROVACAO_GESTAO_RECUSOU: 'Recusada',
};

// Historico das decisoes da gestao (lido do historico de fatura): o que foi
// decidido, quem, quando e quanto. O valor vem da descricao gravada no evento.
function HistoricoAprovacaoGestao({ state }) {
  const [filtroTransportadora, setFiltroTransportadora] = useState('');
  const [filtroDecisao, setFiltroDecisao] = useState('');
  const [filtroQuem, setFiltroQuem] = useState('');
  const [filtroSolicitante, setFiltroSolicitante] = useState('');
  const [de, setDe] = useState('');
  const [ate, setAte] = useState('');
  const [busca, setBusca] = useState('');
  const [doBanco, setDoBanco] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState('');

  useEffect(() => {
    let cancelado = false;
    listarDecisoesGestao(Object.keys(DECISOES_GESTAO))
      .then((linhas) => { if (!cancelado) setDoBanco(linhas); })
      .catch((error) => { if (!cancelado) setErroCarga(error.message || String(error)); })
      .finally(() => { if (!cancelado) setCarregando(false); });
    return () => { cancelado = true; };
  }, []);

  const registros = useMemo(() => {
    const faturas = new Map((state.faturas || []).map((f) => [f.id, f]));
    // Junta o banco com o state (decisoes recem-tomadas nesta sessao), sem duplicar.
    const porId = new Map();
    [...(doBanco || []), ...(state.historico || [])].forEach((h) => { if (h?.id != null && !porId.has(h.id)) porId.set(h.id, h); });
    return [...porId.values()]
      .filter((h) => DECISOES_GESTAO[h.acao])
      .map((h) => {
        const fatura = faturas.get(h.fatura_id) || {};
        const achou = String(h.descricao || '').match(/R\$[\s\u00a0]*([\d.]+,\d{2})/);
        return {
          id: h.id,
          data: h.created_at || '',
          decisao: h.acao,
          quem: h.usuario_nome || '-',
          valor: h.metadata?.desconto_aprovado ?? (achou ? Number(achou[1].replace(/\./g, '').replace(',', '.')) : null),
          descricao: h.descricao || '',
          numero: fatura.numero_fatura || '-',
          transportadora: fatura.transportadora || '-',
          solicitante: fatura.auditor_nome || 'SEM AUDITOR',
        };
      })
      .sort((a, b) => String(b.data).localeCompare(String(a.data)));
  }, [doBanco, state.historico, state.faturas]);

  const unicos = (campo) => [...new Set(registros.map((r) => r[campo]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return registros.filter((r) => (
      (!filtroTransportadora || r.transportadora === filtroTransportadora)
      && (!filtroDecisao || r.decisao === filtroDecisao)
      && (!filtroQuem || r.quem === filtroQuem)
      && (!filtroSolicitante || r.solicitante === filtroSolicitante)
      && (!de || String(r.data).slice(0, 10) >= de)
      && (!ate || String(r.data).slice(0, 10) <= ate)
      && (!termo || [r.numero, r.transportadora, r.descricao].some((v) => String(v).toLowerCase().includes(termo)))
    ));
  }, [registros, filtroTransportadora, filtroDecisao, filtroQuem, filtroSolicitante, de, ate, busca]);

  const somaPor = (chave) => filtrados.filter((r) => r.decisao === chave).reduce((acc, r) => acc + Number(r.valor || 0), 0);
  const temFiltro = filtroTransportadora || filtroDecisao || filtroQuem || filtroSolicitante || de || ate || busca;
  const limpar = () => { setFiltroTransportadora(''); setFiltroDecisao(''); setFiltroQuem(''); setFiltroSolicitante(''); setDe(''); setAte(''); setBusca(''); };
  const seletor = (rotulo, valor, setValor, opcoes, todos) => (
    <label className="field" style={{ minWidth: 200 }}>{rotulo}
      <select value={valor} onChange={(e) => setValor(e.target.value)}>
        <option value="">{todos}</option>
        {opcoes.map(([v, nome]) => <option key={v} value={v}>{nome}</option>)}
      </select>
    </label>
  );

  return (
    <>
      <div className="summary-strip audit-summary-grid">
        <Card label="Decisoes" value={filtrados.length} color="#9153F0" />
        <Card label="Aprovado c/ desconto" value={dinheiro(somaPor('APROVACAO_GESTAO_CONFIRMOU_DESCONTO'))} color="#14733b" />
        <Card label="Aprovado s/ desconto (autorizado)" value={dinheiro(somaPor('APROVACAO_GESTAO_SEM_DESCONTO'))} color="#9b1111" />
        <Card label="Liberado p/ auditoria futura" value={dinheiro(somaPor('APROVACAO_GESTAO_LIBEROU_AUDITORIA_FUTURA'))} color="#7c3aed" />
        <Card label="Enviado p/ Suprimentos" value={dinheiro(somaPor('APROVACAO_GESTAO_AUTORIZOU_E_ENVIOU_SUPRIMENTOS'))} color="#b45309" />
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', margin: '10px 0' }}>
        {seletor('Transportadora', filtroTransportadora, setFiltroTransportadora, unicos('transportadora').map((v) => [v, v]), 'Todas')}
        {seletor('Decisao', filtroDecisao, setFiltroDecisao, Object.entries(DECISOES_GESTAO), 'Todas')}
        {seletor('Decidido por', filtroQuem, setFiltroQuem, unicos('quem').map((v) => [v, v]), 'Todos')}
        {seletor('Solicitante (auditor)', filtroSolicitante, setFiltroSolicitante, unicos('solicitante').map((v) => [v, v]), 'Todos')}
        <label className="field">De<input type="date" value={de} onChange={(e) => setDe(e.target.value)} /></label>
        <label className="field">Ate<input type="date" value={ate} onChange={(e) => setAte(e.target.value)} /></label>
        <label className="field" style={{ minWidth: 200 }}>Buscar<input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Fatura, transportadora ou texto" /></label>
        {temFiltro && <button type="button" className="btn-secondary" onClick={limpar}>Limpar filtros</button>}
      </div>
      <div className="table-card"><div className="sim-analise-tabela-wrap" style={{ maxHeight: '60vh', overflow: 'auto' }}>
        <table className="sim-analise-tabela">
          <thead><tr><th>Data</th><th>Fatura</th><th>Transportadora</th><th>Solicitante</th><th>Decisao</th><th>Valor</th><th>Decidido por</th><th>Justificativa / detalhe</th></tr></thead>
          <tbody>
            {erroCarga && <tr><td colSpan={8} className="error-text">{erroCarga}</td></tr>}
            {!filtrados.length && <tr><td colSpan={8}>{carregando ? 'Carregando decisoes...' : 'Nenhuma decisao encontrada.'}</td></tr>}
            {filtrados.map((r) => (
              <tr key={r.id}>
                <td style={{ whiteSpace: 'nowrap' }}>{r.data ? new Date(r.data).toLocaleString('pt-BR') : '-'}</td>
                <td><strong>{r.numero}</strong></td>
                <td>{r.transportadora}</td>
                <td>{r.solicitante}</td>
                <td>{DECISOES_GESTAO[r.decisao]}</td>
                <td>{r.valor == null ? '-' : dinheiro(r.valor)}</td>
                <td>{r.quem}</td>
                <td style={{ fontSize: 12, maxWidth: 480 }}>{r.descricao}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div></div>
    </>
  );
}

function AprovacaoGestao({ state, onState }) {
  const sessao = carregarSessao();
  const ehGestor = usuarioEhGestorAuditoria(sessao);
  const usuarioNome = sessao?.nome || sessao?.email || 'Gestao';
  const [processando, setProcessando] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const [selecionadas, setSelecionadas] = useState([]);
  const [expandidas, setExpandidas] = useState({});
  const [ctesPorFatura, setCtesPorFatura] = useState({});
  const [decisao, setDecisao] = useState(null);

  const [aba, setAba] = useState('pendentes');
  const [filtroTransportadora, setFiltroTransportadora] = useState('');
  const [filtroSolicitante, setFiltroSolicitante] = useState('');
  const [filtroBusca, setFiltroBusca] = useState('');
  const [filtroOrigem, setFiltroOrigem] = useState('');

  const pendentesTodas = useMemo(() => (
    (state.faturas || [])
      .filter((item) => item.status === 'AGUARDANDO_APROVACAO_GESTAO')
      .sort((a, b) => (a.data_vencimento || '').localeCompare(b.data_vencimento || ''))
  ), [state.faturas]);

  const nomeSolicitante = (item) => item.auditor_nome || 'SEM AUDITOR';
  const opcoesTransportadora = useMemo(() => [...new Set(pendentesTodas.map((item) => item.transportadora).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [pendentesTodas]);
  const opcoesSolicitante = useMemo(() => [...new Set(pendentesTodas.map(nomeSolicitante))].sort((a, b) => a.localeCompare(b)), [pendentesTodas]);

  // O historico carregado na tela tem so os 1000 eventos mais recentes; os envios
  // antigos caem fora e a resposta do auditor sumia. Busca direto os envios das pendentes.
  const [enviosGestao, setEnviosGestao] = useState({});
  const chavePendentes = pendentesTodas.map((item) => item.id).join(',');
  useEffect(() => {
    const ids = chavePendentes ? chavePendentes.split(',') : [];
    if (!ids.length) return undefined;
    let cancelado = false;
    (async () => {
      try {
        const client = getSupabaseClient();
        const mapa = {};
        for (let i = 0; i < ids.length; i += 100) {
          const { data } = await client.from('auditoria_fatura_historico')
            .select('fatura_id, descricao, usuario_nome, created_at')
            .eq('status_novo', 'AGUARDANDO_APROVACAO_GESTAO')
            .in('fatura_id', ids.slice(i, i + 100))
            .order('created_at', { ascending: false });
          (data || []).forEach((h) => { if (!mapa[h.fatura_id]) mapa[h.fatura_id] = h; });
        }
        if (!cancelado) setEnviosGestao(mapa);
      } catch {
        // Sem a consulta direta, cai no historico ja carregado em state.
      }
    })();
    return () => { cancelado = true; };
  }, [chavePendentes]);

  const respostaAuditor = (fatura) => {
    // A coluna observacao_aprovacao nao existe na tabela faturas (o upsert a descarta),
    // entao a resposta do auditor tambem e lida do evento de envio no historico.
    const envio = enviosGestao[fatura.id] || (state.historico || []).find((h) => h.fatura_id === fatura.id && h.status_novo === 'AGUARDANDO_APROVACAO_GESTAO');
    const doHistorico = envio ? String(envio.descricao || '').replace(/^.*?(?:cobranca a maior|valor a descontar) de R\$[\s ]*[\d.]+,\d{2}\.\s*/i, '') : '';
    const texto = fatura.observacao_aprovacao || doHistorico;
    const sim = texto.includes('[DESCONTO: SIM]');
    const nao = texto.includes('[DESCONTO: NAO]');
    const robo = /\[VIA ROBO\]/.test(String(envio?.descricao || '')) || /\[VIA ROBO\]/.test(texto);
    return { sim, nao, robo, texto: texto.replace(/\[DESCONTO: (SIM|NAO)\]\s*/, ''), quem: envio?.usuario_nome || '' };
  };

  // Filtros dinamicos: transportadora, solicitante (auditor) e busca livre por fatura.
  const pendentes = useMemo(() => {
    const busca = filtroBusca.trim().toLowerCase();
    return pendentesTodas.filter((item) => (
      (!filtroTransportadora || item.transportadora === filtroTransportadora)
      && (!filtroSolicitante || nomeSolicitante(item) === filtroSolicitante)
      && (!filtroOrigem || (respostaAuditor(item).robo ? 'ROBO' : 'MANUAL') === filtroOrigem)
      && (!busca || [item.numero_fatura, item.transportadora, item.auditor_nome].some((v) => String(v || '').toLowerCase().includes(busca)))
    ));
    // respostaAuditor depende de enviosGestao e do historico.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendentesTodas, filtroTransportadora, filtroSolicitante, filtroOrigem, filtroBusca, enviosGestao, state.historico]);
  const qtdRobo = pendentesTodas.filter((item) => respostaAuditor(item).robo).length;

  const diferencaAtual = (item) => {
    const ctes = ctesPorFatura[item.id]?.lista;
    if (!ctes) return Number(item.desconto_pendente_valor || item.auditoria_total_descontar || 0);
    const resumo = resumirDetalhesAuditoria(ctes, carregarToleranciaAuditoria());
    return descontoConformeEscolha(resumo.cobrancaAcima, resumo.cobrancaAbaixo, faturaConsideraMenor(item));
  };
  const valorPendente = (item) => {
    const diferenca = diferencaAtual(item);
    const proposto = Number(item.desconto_pendente_valor);
    return proposto > 0 && proposto <= diferenca + 0.01 ? proposto : diferenca;
  };
  const escolhidas = pendentes.filter((item) => selecionadas.includes(item.id));
  const todasMarcadas = pendentes.length > 0 && escolhidas.length === pendentes.length;

  const carregarCtes = async (fatura) => {
    if (ctesPorFatura[fatura.id]?.lista || ctesPorFatura[fatura.id]?.carregando) return ctesPorFatura[fatura.id]?.lista || null;
    setCtesPorFatura((prev) => ({ ...prev, [fatura.id]: { carregando: true } }));
    try {
      const lista = await carregarCtesFaturaParaAprovacao(fatura);
      setCtesPorFatura((prev) => ({ ...prev, [fatura.id]: { lista } }));
      return lista;
    } catch (error) {
      setCtesPorFatura((prev) => ({ ...prev, [fatura.id]: { erro: error.message || String(error) } }));
      return null;
    }
  };

  // Preenche os valores visiveis da fila com o mesmo pipeline exato usado na
  // decisao. O valor salvo fica apenas como placeholder durante a leitura.
  const idsPendentesSemResumo = pendentes.filter((item) => !ctesPorFatura[item.id]?.lista && !ctesPorFatura[item.id]?.carregando && !ctesPorFatura[item.id]?.erro).map((item) => item.id).join('|');
  useEffect(() => {
    if (!idsPendentesSemResumo) return;
    const ids = idsPendentesSemResumo.split('|');
    setCtesPorFatura((prev) => {
      const next = { ...prev };
      ids.forEach((id) => { next[id] = { ...(next[id] || {}), carregando: true }; });
      return next;
    });
    // Sem guarda de "cancelado": marcar como carregando muda a chave do efeito e
    // dispararia o cleanup, descartando o resultado e deixando os CT-es presos em
    // "Carregando". Em lotes pequenos, pra o detalhe aparecer logo e nao esperar a fila toda.
    (async () => {
      for (let i = 0; i < ids.length; i += 8) {
        const lote = ids.slice(i, i + 8);
        try {
          const mapa = await carregarDetalhesExatosFaturas(lote);
          setCtesPorFatura((prev) => {
            const next = { ...prev };
            lote.forEach((id) => { next[id] = { lista: mapa.get(id) || [] }; });
            return next;
          });
        } catch (error) {
          setCtesPorFatura((prev) => {
            const next = { ...prev };
            lote.forEach((id) => { next[id] = { erro: error.message || String(error) }; });
            return next;
          });
        }
      }
    })();
  }, [idsPendentesSemResumo]);

  const alternarExpansao = (fatura) => {
    setExpandidas((prev) => ({ ...prev, [fatura.id]: !prev[fatura.id] }));
    carregarCtes(fatura);
  };

  const alternarSelecao = (id) => setSelecionadas((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const semCalculoAmd = (item) => !(Number(item.calculado_frete || 0) > 0);

  // CT-es com adicional cobrado (calculado pela AMD e cobrado a mais), no formato da fila de autorizacoes.
  const itensComAdicional = (fatura, ctes) => ctes
    .filter((item) => Number(item.calculado_frete || 0) > 0 && Number(item.diferenca || 0) > 0)
    .map((item) => ({
      canal: item.canal || fatura.canal,
      chave_cte: item.chave_cte,
      numero_cte: item.numero_cte,
      chave_nfe: item.chave_nfe,
      numero_pedido: item.numero_pedido,
      transportadora: fatura.transportadora,
      cidade_origem: item.cidade_origem,
      cidade_destino: item.cidade_destino,
      valor_nf: item.valor_nf,
      valor_cte: item.valor_frete,
      valor_calculado: item.calculado_frete,
      // Sem calculo (cotacao): o valor a autorizar e o frete cobrado inteiro.
      valor_divergente: semCalculoAmd(item) ? Math.max(Number(item.valor_frete || 0), 0) : Math.max(Number(item.diferenca || 0), 0),
      fatura_id: fatura.id,
    }));

  const abrirDecisao = (tipo) => {
    if (!escolhidas.length) return;
    escolhidas.forEach((fatura) => { carregarCtes(fatura); });
    const descontos = tipo === 'COM_DESCONTO'
      ? Object.fromEntries(escolhidas.map((fatura) => [fatura.id, Number(valorPendente(fatura) || 0).toFixed(2)]))
      : {};
    const prazoPadrao = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
    const demandaIds = tipo === 'AUDITORIA_FUTURA'
      ? Object.fromEntries(escolhidas.map((fatura) => [fatura.id, crypto.randomUUID()]))
      : {};
    setDecisao({ tipo, justificativa: '', tipoAjuste: TIPOS_AJUSTE_TABELA[0].valor, descontos, prazoAuditoria: prazoPadrao, demandaIds, erro: '' });
  };

  const TITULOS_DECISAO = {
    LIBERAR: 'Aprovar e liberar para pagamento (sem diferenca)',
    COM_DESCONTO: 'Aprovar COM desconto',
    SEM_DESCONTO: 'Aprovar SEM desconto (autorizar o adicional)',
    AUDITORIA_FUTURA: 'Liberar pagamento e auditar depois',
    SUPRIMENTOS: 'Autorizar e enviar para Suprimentos',
    RECUSAR: 'Recusar (devolver para a auditoria)',
  };

  const confirmarDecisao = async () => {
    const { tipo, justificativa, tipoAjuste } = decisao;
    const texto = String(justificativa || '').trim();
    if (tipo === 'COM_DESCONTO') {
      const invalida = escolhidas.find((fatura) => {
        const desconto = Number(decisao.descontos?.[fatura.id]);
        const diferenca = Number(diferencaAtual(fatura) || 0);
        return !Number.isFinite(desconto) || desconto <= 0;
      });
      if (invalida) {
        setDecisao((p) => ({ ...p, erro: `Confira o desconto da fatura ${invalida.numero_fatura}: informe um valor maior que zero.` }));
        return;
      }
      // Desconto maior que a diferenca calculada (transportadora concedeu mais): permitido, com justificativa.
      const acimaFatura = escolhidas.find((fatura) => {
        const limite = Number(fatura.valor_fatura || 0);
        return limite > 0 && Number(decisao.descontos?.[fatura.id]) > limite + 0.01;
      });
      if (acimaFatura) {
        setDecisao((p) => ({ ...p, erro: `O desconto da fatura ${acimaFatura.numero_fatura} nao pode superar o valor da fatura.` }));
        return;
      }
      const maiorQueDiferenca = escolhidas.some((fatura) => Number(decisao.descontos?.[fatura.id]) > Number(diferencaAtual(fatura) || 0) + 0.01);
      if (maiorQueDiferenca && texto.length < 10) {
        setDecisao((p) => ({ ...p, erro: 'Desconto maior que a diferenca calculada: informe a justificativa (minimo 10 caracteres).' }));
        return;
      }
    }
    if (tipo === 'RECUSAR' && texto.length < 5) { setDecisao((p) => ({ ...p, erro: 'Informe o motivo da recusa.' })); return; }
    if (tipo === 'SEM_DESCONTO' && texto.length < 10) { setDecisao((p) => ({ ...p, erro: 'Informe a justificativa de aprovar sem desconto (minimo 10 caracteres).' })); return; }
    if (tipo === 'AUDITORIA_FUTURA' && texto.length < 10) { setDecisao((p) => ({ ...p, erro: 'Explique por que a fatura sera paga antes da auditoria (minimo 10 caracteres).' })); return; }
    if (tipo === 'AUDITORIA_FUTURA' && !decisao.prazoAuditoria) { setDecisao((p) => ({ ...p, erro: 'Informe o prazo para concluir a auditoria futura.' })); return; }
    if (tipo === 'SUPRIMENTOS' && texto.length < 30) { setDecisao((p) => ({ ...p, erro: `Justificativa muito curta (${texto.length}/30 caracteres). Explique o ajuste que Suprimentos precisa fazer.` })); return; }
    setProcessando(true);
    setDecisao((p) => ({ ...p, erro: '' }));
    const resultados = [];
    let proximo = state;
    // Trava de partida: aprovar (qualquer decisao que libera) so com todos os CT-es com partida no SAP.
    let aptidoesGestao = new Map();
    if (tipo !== 'RECUSAR') {
      try { aptidoesGestao = await conferirPartidasParaLiberar(escolhidas); } catch (error) {
        setProcessando(false);
        setDecisao((p) => ({ ...p, erro: `Não foi possível conferir as partidas dos CT-es no SAP (${error.message}). Tente de novo.` }));
        return;
      }
    }
    for (const fatura of escolhidas) {
      try {
        if (tipo !== 'RECUSAR' && !aptidoesGestao.get(fatura.id)?.apta) {
          throw new Error(`não liberada — ${aptidoesGestao.get(fatura.id)?.mensagem || 'CT-es sem partida no SAP'}. Devolva ao auditor ou aguarde as partidas`);
        }
        const nome = fatura.numero_fatura;
        // A fila pode ter sido aberta antes de um recalculo ou autorizacao de
        // saldo. Reconfere os CT-es no momento da decisao para nao aprovar o
        // desconto_pendente_valor antigo exibido na fatura.
        const ctes = ctesPorFatura[fatura.id]?.lista || await carregarCtesFaturaParaAprovacao(fatura);
        const resumoAtual = resumirDetalhesAuditoria(ctes, carregarToleranciaAuditoria());
        const diferencaCalculada = descontoConformeEscolha(
          resumoAtual.cobrancaAcima,
          resumoAtual.cobrancaAbaixo,
          faturaConsideraMenor(fatura),
        );
        const descontoInformado = Number(decisao.descontos?.[fatura.id]);
        if (tipo === 'COM_DESCONTO' && (!Number.isFinite(descontoInformado) || descontoInformado <= 0)) {
          throw new Error('informe um desconto maior que zero.');
        }
        const valor = tipo === 'COM_DESCONTO'
          ? Number(descontoInformado.toFixed(2))
          : Number(diferencaCalculada.toFixed(2));
        const valorReconhecidoDevido = Number(Math.max(diferencaCalculada - valor, 0).toFixed(2));
        let statusNovo = 'LIBERADA_COM_DESCONTO';
        let acao = 'APROVACAO_GESTAO_CONFIRMOU_DESCONTO';
        let descricao = `Gestao aprovou desconto de ${dinheiro(valor)} sobre a diferenca calculada de ${dinheiro(diferencaCalculada)}. ${dinheiro(valorReconhecidoDevido)} reconhecido(s) como valor devido, sem desconto. Fatura liberada para pagamento com desconto.${texto ? ` Obs.: ${texto}` : ''}`;
        let campos = {
          desconto_aplicado_confirmado: true,
          desconto_pendente_valor: 0,
          valor_calculado: Number(resumoAtual.calculoAmd.toFixed(2)),
          diferenca: Number((Number(fatura.valor_fatura || 0) - resumoAtual.calculoAmd).toFixed(2)),
          valor_recuperado: valor,
          auditoria_cobranca_acima: Number(resumoAtual.cobrancaAcima.toFixed(2)),
          auditoria_cobranca_abaixo: Number(resumoAtual.cobrancaAbaixo.toFixed(2)),
          auditoria_total_descontar: valor,
          ctes_totais: resumoAtual.total,
          ctes_auditados: resumoAtual.calculados,
          ctes_divergentes: resumoAtual.divergentes,
          ctes_sem_calculo: resumoAtual.semCalculo,
        };

        if (tipo === 'RECUSAR') {
          statusNovo = 'COM_DIVERGENCIA';
          acao = 'APROVACAO_GESTAO_RECUSOU';
          descricao = `Gestao recusou a liberacao: ${texto}. Fatura devolvida para a auditoria.`;
          campos = { desconto_aplicado_confirmado: false };
        } else if (tipo === 'AUDITORIA_FUTURA') {
          await salvarDemanda({
            id: decisao.demandaIds?.[fatura.id],
            auditor_nome: fatura.auditor_nome || null,
            auditor_email: fatura.auditor_email || null,
            fatura_id: String(fatura.id),
            numero_fatura: fatura.numero_fatura || null,
            transportadora: fatura.transportadora || null,
            titulo: `Auditoria futura da fatura ${fatura.numero_fatura}`,
            observacao: `Pagamento liberado antes da conclusao da auditoria pela gestao (${usuarioNome}). Diferenca identificada: ${dinheiro(diferencaCalculada)}. Motivo: ${texto}`,
            prazo: decisao.prazoAuditoria,
            status: 'ABERTA',
            criado_por: usuarioNome,
          });
          statusNovo = 'PRONTA_PARA_PAGAMENTO';
          acao = 'APROVACAO_GESTAO_LIBEROU_AUDITORIA_FUTURA';
          descricao = `Gestao liberou a fatura para pagamento antes da auditoria final. Auditoria futura registrada para ${dataBr(decisao.prazoAuditoria)}, responsavel ${fatura.auditor_nome || 'a definir'}, diferenca atual ${dinheiro(diferencaCalculada)}. Motivo: ${texto}`;
          campos = {
            desconto_aplicado_confirmado: false,
            desconto_pendente_valor: 0,
            valor_recuperado: 0,
            auditoria_total_descontar: 0,
          };
        } else if (tipo === 'LIBERAR') {
          // Fatura sem cobranca a maior (ex.: enviada pelo robo auditor): so confirma a liberacao.
          // Reconfere agora, com os CT-es atuais, para nao liberar algo que mudou.
          if (auditoriaEstaIncompleta(resumoAtual)) {
            throw new Error(`auditoria incompleta (${resumoAtual.semCalculo} de ${resumoAtual.total} CT-e(s) sem calculo): use outra decisao.`);
          }
          if (diferencaCalculada > 0.01) {
            throw new Error(`ha cobranca a maior de ${dinheiro(diferencaCalculada)}: aprove com ou sem desconto.`);
          }
          statusNovo = 'PRONTA_PARA_PAGAMENTO';
          acao = 'APROVACAO_GESTAO_LIBEROU_SEM_DIFERENCA';
          descricao = `Gestao aprovou e liberou para pagamento: ${resumoAtual.calculados} de ${resumoAtual.total} CT-e(s) calculados, sem cobranca a maior. Justificativa: ${texto || JUSTIFICATIVA_PADRAO_SEM_DIVERGENCIA}.`;
          campos = { ...campos, desconto_aplicado_confirmado: false, desconto_pendente_valor: 0, valor_recuperado: 0, auditoria_total_descontar: 0 };
        } else if (tipo === 'SEM_DESCONTO' || tipo === 'SUPRIMENTOS') {
          const itens = itensComAdicional(fatura, ctes);
          if (!itens.length) throw new Error('nenhum CT-e com adicional calculado pela AMD nesta fatura (sem simulacao ou sem diferenca positiva).');
          const totalAdicional = itens.reduce((acc, item) => acc + item.valor_divergente, 0);
          statusNovo = 'PRONTA_PARA_PAGAMENTO';
          campos = { desconto_aplicado_confirmado: false, desconto_pendente_valor: 0 };
          if (tipo === 'SEM_DESCONTO') {
            await autorizarPelaGestao(itens, { observacao: `Aprovacao de Gestao (${nome}) sem desconto: ${texto}`, usuarioNome });
            acao = 'APROVACAO_GESTAO_SEM_DESCONTO';
            descricao = `Gestao aprovou SEM desconto: ${dinheiro(totalAdicional)} em ${itens.length} CT-e(s) autorizado(s) como saldo. Justificativa: ${texto}`;
          } else {
            const { protocolo } = await enviarParaSuprimentos(itens, { tipoAjuste, justificativa: texto, usuarioNome, usuarioEmail: sessao?.email || '', autorizadoPor: usuarioNome });
            acao = 'APROVACAO_GESTAO_AUTORIZOU_E_ENVIOU_SUPRIMENTOS';
            descricao = `Gestao autorizou ${dinheiro(totalAdicional)} em ${itens.length} CT-e(s) e enviou para Suprimentos ajustar a tabela${protocolo ? ` (chamado AMD ${protocolo})` : ''}. Justificativa: ${texto}`;
          }
        }

        proximo = await atualizarFaturaAuditoria(proximo, { ...fatura, status: statusNovo, ...campos }, {
          acao,
          status_anterior: fatura.status,
          status_novo: statusNovo,
          descricao,
          usuario_nome: usuarioNome,
          usuario_email: sessao?.email || '',
          metadata: tipo === 'COM_DESCONTO' ? {
              diferenca_calculada: Number(diferencaCalculada.toFixed(2)),
              desconto_aprovado: valor,
              valor_reconhecido_devido: valorReconhecidoDevido,
            } : tipo === 'AUDITORIA_FUTURA' ? {
              auditoria_futura: true,
              demanda_id: decisao.demandaIds?.[fatura.id],
              prazo_auditoria: decisao.prazoAuditoria,
              diferenca_calculada: Number(diferencaCalculada.toFixed(2)),
            } : {},
        });
        // Aprovada e liberada no AMD (inclui a decisao da gestao): libera no OMS/SAP. RECUSAR nao entra (status COM_DIVERGENCIA).
        // AUDITORIA_FUTURA: gestao autorizou pagar antes da auditoria estar completa, nao bloqueia por partidas pendentes.
        const rOms = await liberarNoOmsAposAprovacao({ fatura: { ...fatura, ...campos }, statusNovo, nomeAuditor: usuarioNome, semVerificacaoPartidas: tipo === 'AUDITORIA_FUTURA' });
        resultados.push({ ok: true, nome, oms: rOms });
      } catch (error) {
        resultados.push({ ok: false, nome: fatura.numero_fatura, erro: error.message || String(error) });
      }
    }
    if (proximo !== state) onState(proximo);
    const okIds = escolhidas.filter((_, indice) => resultados[indice]?.ok).map((item) => item.id);
    setSelecionadas((prev) => prev.filter((id) => !okIds.includes(id)));
    const falhas = resultados.filter((r) => !r.ok);
    const feitas = resultados.length - falhas.length;
    const omsFeitas = resultados.filter((r) => r.ok && r.oms);
    const omsPendentes = omsFeitas.filter((r) => !['enviado', 'ja_liberada'].includes(r.oms.resultado));
    setMensagem(`${feitas} fatura(s): ${TITULOS_DECISAO[tipo].toLowerCase()}.${omsFeitas.length ? ` OMS/SAP: ${omsFeitas.length - omsPendentes.length} de ${omsFeitas.length} liberada(s) no OMS.${omsPendentes.length ? ` Pendentes: ${omsPendentes.slice(0, 5).map((r) => `${r.nome} (${r.oms.mensagem})`).join('; ')}` : ''}` : ''}${falhas.length ? ` Falhou em ${falhas.map((f) => `${f.nome} (${f.erro})`).join('; ')}` : ''}`);
    setProcessando(false);
    if (falhas.length) setDecisao((p) => ({ ...p, erro: `Falhou em ${falhas.length} fatura(s): ${falhas.map((f) => `${f.nome} (${f.erro})`).join('; ')}` }));
    else setDecisao(null);
  };


  // Varre a fila e devolve para "Para revisar" (card "CT-e faltando" do robo) toda fatura com CT-e
  // nao localizado na base: sem esse CT-e auditado ela nao pode ser aprovada.
  const [varrendo, setVarrendo] = useState('');
  const devolverCteFaltando = async () => {
    if (!pendentesTodas.length) return;
    if (!window.confirm(`Verificar as ${pendentesTodas.length} fatura(s) da fila e devolver para "Para revisar" as que tem CT-e nao localizado na base?`)) return;
    setProcessando(true); setMensagem('');
    const devolvidas = []; const falhas = []; const ids = new Set();
    try {
      const { devolverParaRevisaoSeCteFaltando } = await import('../utils/auditoriaRoboCore');
      const db = getSupabaseClient();
      for (let i = 0; i < pendentesTodas.length; i += 1) {
        const f = pendentesTodas[i];
        setVarrendo(`Verificando ${i + 1} de ${pendentesTodas.length} (fatura ${f.numero_fatura})...`);
        try {
          // eslint-disable-next-line no-await-in-loop
          const r = await devolverParaRevisaoSeCteFaltando(db, f, { usuario: `Robo Auditor (varredura por ${usuarioNome})` });
          if (r.devolvida) { devolvidas.push(`${f.numero_fatura} (${r.faltando} CT-e)`); ids.add(f.id); }
        } catch (e) { falhas.push(`${f.numero_fatura}: ${e.message || e}`); }
      }
    } finally {
      setVarrendo(''); setProcessando(false);
    }
    if (devolvidas.length) {
      onState({ ...state, faturas: (state.faturas || []).map((f) => (ids.has(f.id) ? { ...f, status: 'COM_DIVERGENCIA' } : f)) });
      setSelecionadas((prev) => prev.filter((id) => !ids.has(id)));
    }
    setMensagem(`${devolvidas.length} fatura(s) com CT-e faltando devolvidas para "Para revisar"${devolvidas.length ? `: ${devolvidas.join(', ')}` : ''}.${falhas.length ? ` Falhou em ${falhas.length}: ${falhas.join('; ')}` : ''}`);
  };

  const totalEscolhido = escolhidas.reduce((acc, item) => acc + valorPendente(item), 0);
  const botao = (tipo, rotulo, classe = 'btn-secondary') => (
    <button type="button" className={classe} disabled={!escolhidas.length || processando} onClick={() => abrirDecisao(tipo)}>{rotulo} ({escolhidas.length})</button>
  );

  return (
    <>
      <div className="audit-section-title">Aprovacao da gestao</div>
      <div style={{ display: 'flex', gap: 8, margin: '6px 0 10px' }}>
        <button type="button" className={aba === 'pendentes' ? 'btn-primary' : 'btn-secondary'} onClick={() => setAba('pendentes')}>Pendentes ({pendentesTodas.length})</button>
        <button type="button" className={aba === 'historico' ? 'btn-primary' : 'btn-secondary'} onClick={() => setAba('historico')}>Historico de decisoes</button>
      </div>
      {aba === 'historico' ? <HistoricoAprovacaoGestao state={state} /> : (<>
      <BaixaEntregaAprovacaoGestao ehGestor={ehGestor} usuarioNome={usuarioNome} />
      <p style={{ margin: '0 0 10px', fontSize: 13, color: '#64748b' }}>
        Faturas com cobranca a maior enviadas pela auditoria, ja com a resposta do auditor (sera descontado? por que nao?). Clique na fatura pra ver os CT-es e a analise do frete.
        {ehGestor ? ' Marque uma ou mais faturas e escolha a decisao.' : ' Apenas gestao pode decidir — auditores acompanham aqui, mas as acoes ficam bloqueadas.'}
      </p>
      <div className="summary-strip audit-summary-grid">
        <Card label={pendentes.length === pendentesTodas.length ? 'Aguardando aprovacao' : `Aguardando (filtrado de ${pendentesTodas.length})`} value={pendentes.length} color={pendentes.length ? '#9b1111' : '#14733b'} />
        <Card label="Valor pendente" value={dinheiro(pendentes.reduce((acc, item) => acc + valorPendente(item), 0))} color="#9b1111" />
        <Card label="Selecionadas" value={`${escolhidas.length} · ${dinheiro(totalEscolhido)}`} color="#9153F0" />
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', margin: '10px 0' }}>
        <label className="field" style={{ minWidth: 240 }}>Transportadora
          <select value={filtroTransportadora} onChange={(e) => setFiltroTransportadora(e.target.value)}>
            <option value="">Todas</option>
            {opcoesTransportadora.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
          </select>
        </label>
        <label className="field" style={{ minWidth: 220 }}>Solicitante (auditor)
          <select value={filtroSolicitante} onChange={(e) => setFiltroSolicitante(e.target.value)}>
            <option value="">Todos</option>
            {opcoesSolicitante.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
          </select>
        </label>
        <label className="field" style={{ minWidth: 200 }}>Origem
          <select value={filtroOrigem} onChange={(e) => setFiltroOrigem(e.target.value)}>
            <option value="">Todas</option>
            <option value="ROBO">Somente Robo ({qtdRobo})</option>
            <option value="MANUAL">Somente manual ({pendentesTodas.length - qtdRobo})</option>
          </select>
        </label>
        <label className="field" style={{ minWidth: 220 }}>Buscar
          <input value={filtroBusca} onChange={(e) => setFiltroBusca(e.target.value)} placeholder="Fatura, transportadora ou auditor" />
        </label>
        {(filtroTransportadora || filtroSolicitante || filtroOrigem || filtroBusca) && (
          <button type="button" className="btn-secondary" onClick={() => { setFiltroTransportadora(''); setFiltroSolicitante(''); setFiltroOrigem(''); setFiltroBusca(''); }}>Limpar filtros</button>
        )}
      </div>
      {ehGestor && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '6px 0' }}>
          <button type="button" className="btn-secondary" disabled={processando || !pendentesTodas.length} onClick={devolverCteFaltando}
            title="Fatura com CT-e nao localizado na base nao pode ser aprovada: volta para a auditoria, no card 'CT-e faltando' do robo">
            Verificar fila: devolver as com CT-e faltando
          </button>
          {varrendo && <span style={{ fontSize: 12, color: '#475569' }}>{varrendo}</span>}
        </div>
      )}
      {ehGestor && qtdRobo > 0 && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', margin: '6px 0', padding: '8px 12px', background: '#ecfdf3', border: '1px solid #b7e4c7', borderRadius: 10 }}>
          <strong style={{ color: '#14733b' }}>{qtdRobo} fatura(s) enviadas pelo Robo</strong>
          <button type="button" className="btn-primary" disabled={processando} onClick={() => {
            setFiltroOrigem('ROBO');
            setSelecionadas(pendentesTodas.filter((item) => respostaAuditor(item).robo).map((item) => item.id));
          }}>Filtrar e selecionar so as do Robo ({qtdRobo})</button>
          <span style={{ fontSize: 12, color: '#475569' }}>Depois clique em "Aprovar e liberar (sem diferenca)".</span>
        </div>
      )}
      {ehGestor && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '10px 0' }}>
          {botao('LIBERAR', 'Aprovar e liberar (sem diferenca)', 'btn-primary')}
          {botao('COM_DESCONTO', 'Aprovar com desconto')}
          {botao('SEM_DESCONTO', 'Aprovar sem desconto')}
          {botao('AUDITORIA_FUTURA', 'Liberar agora / auditar depois')}
          {botao('SUPRIMENTOS', 'Autorizar e enviar p/ Suprimentos')}
          {botao('RECUSAR', 'Recusar')}
        </div>
      )}
      {mensagem && <div className="hint-box compact">{mensagem}</div>}
      <div className="table-card"><div className="sim-analise-tabela-wrap">
        <table className="sim-analise-tabela">
          <thead>
            <tr>
              <th style={{ width: 30 }}>{ehGestor && <input type="checkbox" checked={todasMarcadas} onChange={() => setSelecionadas(todasMarcadas ? [] : pendentes.map((item) => item.id))} title="Marcar todas" />}</th>
              <th>Fatura</th><th>Transportadora</th><th>Auditor</th><th>Vencimento</th><th>Valor fatura</th><th>Calculado AMD</th><th>Desconto pendente</th><th>Resposta do auditor</th>
            </tr>
          </thead>
          <tbody>
            {!pendentes.length && <tr><td colSpan={9}>Nenhuma fatura com esses filtros.</td></tr>}
            {pendentes.map((item) => {
              const aberta = Boolean(expandidas[item.id]);
              const dados = ctesPorFatura[item.id];
              const resposta = respostaAuditor(item);
              const comAdicional = dados?.lista ? itensComAdicional(item, dados.lista) : [];
              return [
                <tr key={item.id}>
                  <td>{ehGestor && <input type="checkbox" checked={selecionadas.includes(item.id)} onChange={() => alternarSelecao(item.id)} />}</td>
                  <td>
                    <button type="button" className="btn-secondary" style={{ padding: '2px 8px' }} onClick={() => alternarExpansao(item)} title="Ver CT-es e analise do frete">{aberta ? '▾' : '▸'} {item.numero_fatura}</button>
                  </td>
                  <td>{item.transportadora}</td>
                  <td>{item.auditor_nome || <strong className="error-text">SEM AUDITOR</strong>}</td>
                  <td>{dataBr(item.data_vencimento)}</td>
                  <td>{dinheiro(item.valor_fatura)}</td>
                  <td>{dinheiro(item.valor_calculado)}</td>
                  <td>
                    <strong style={{ color: '#9b1111' }}>{dinheiro(valorPendente(item))}</strong>
                    {Number(item.ctes_sem_calculo || 0) > 0 && (
                      <div style={{ color: '#b45309', fontSize: 11, fontWeight: 700 }}>
                        {item.ctes_sem_calculo} CT-e(s) sem calculo — exige decisao
                      </div>
                    )}
                  </td>
                  <td>
                    {resposta.sim && <strong style={{ color: '#14733b' }}>Vai descontar. </strong>}
                    {resposta.nao && <strong style={{ color: '#9b1111' }}>Nao vai descontar. </strong>}
                    {resposta.robo && <strong style={{ color: '#14733b' }}>Enviada pelo Robo: auditoria completa, sem cobranca a maior, tudo entregue. </strong>}
                    {!resposta.robo && !resposta.sim && !resposta.nao && <strong style={{ color: '#b45309' }}>Auditor nao informou se vai descontar. </strong>}
                    {resposta.texto}
                    {resposta.quem && <div style={{ fontSize: 11, color: '#64748b' }}>Enviado por {resposta.quem}</div>}
                  </td>
                </tr>,
                aberta && (
                  <tr key={`${item.id}-ctes`}>
                    <td colSpan={9} style={{ background: '#f8fafc' }}>
                      {dados?.carregando && <p>Carregando CT-es da fatura...</p>}
                      {dados?.erro && <p className="error-text">Erro ao carregar CT-es: {dados.erro}</p>}
                      {dados?.lista && (
                        <>
                          <strong>Analise do frete — CT-es com adicional ({comAdicional.length})</strong>
                          {comAdicional.length
                            ? <AnaliseFreteTabela itens={comAdicional} />
                            : <p style={{ margin: '4px 0' }}>Nenhum CT-e com adicional calculado pela AMD (diferenca positiva).</p>}
                          <strong>Todos os CT-es da fatura ({dados.lista.length})</strong>
                          <div className="sim-analise-tabela-wrap" style={{ maxHeight: 320, overflow: 'auto' }}>
                            <table className="sim-analise-tabela">
                              <thead><tr><th>CT-e</th><th>Origem &rarr; Destino</th><th>Peso</th><th>Valor NF</th><th>Cobrado</th><th>Calculado AMD</th><th>Diferenca</th><th>Status</th></tr></thead>
                              <tbody>
                                {dados.lista.map((cte) => (
                                  <tr key={cte.id || cte.chave_cte}>
                                    <td style={{ fontSize: 11 }}>{cte.numero_cte || String(cte.chave_cte || '').slice(-9)}</td>
                                    <td>{cte.cidade_origem || '-'} &rarr; {cte.cidade_destino || '-'}</td>
                                    <td>{Number(cte.peso || 0) ? numeroFmt(cte.peso, 2) : '-'}</td>
                                    <td>{Number(cte.valor_nf || 0) ? dinheiro(cte.valor_nf) : '-'}</td>
                                    <td>{dinheiro(cte.valor_frete)}</td>
                                    <td>{Number(cte.calculado_frete || 0) ? dinheiro(cte.calculado_frete) : '-'}</td>
                                    <td style={{ color: Number(cte.diferenca || 0) > 0.01 ? '#9b1111' : undefined }}>{Number(cte.calculado_frete || 0) ? dinheiro(cte.diferenca) : '-'}</td>
                                    <td>{cte.status || '-'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </>
                      )}
                    </td>
                  </tr>
                ),
              ];
            })}
            {!pendentes.length && <tr><td colSpan={9}>Nenhuma fatura aguardando aprovacao da gestao.</td></tr>}
          </tbody>
        </table>
      </div></div>

      {decisao && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="hint-box" style={{ background: '#fff', width: 'min(900px, 96vw)', maxHeight: '92vh', overflow: 'auto', padding: 20 }}>
            <h3 style={{ marginTop: 0 }}>{TITULOS_DECISAO[decisao.tipo]} — {escolhidas.length} fatura(s), {dinheiro(totalEscolhido)}</h3>
            {decisao.tipo === 'COM_DESCONTO' && (
              <>
                <p>Ajuste o desconto real de cada fatura. A diferenca nao descontada sera registrada como valor reconhecido como devido.</p>
                <div className="table-card" style={{ marginBottom: 12 }}><div className="sim-analise-tabela-wrap">
                  <table className="sim-analise-tabela">
                    <thead><tr><th>Fatura</th><th>Diferenca calculada</th><th>Desconto a aprovar</th><th>Valor devido</th></tr></thead>
                    <tbody>
                      {escolhidas.map((fatura) => {
                        const diferenca = Number(diferencaAtual(fatura) || 0);
                        const informado = Number(decisao.descontos?.[fatura.id]);
                        const devido = Number.isFinite(informado) ? Math.max(diferenca - informado, 0) : diferenca;
                        const invalido = !Number.isFinite(informado) || informado <= 0;
                        const acimaDiferenca = Number.isFinite(informado) && informado > diferenca + 0.01;
                        return (
                          <tr key={fatura.id}>
                            <td><strong>{fatura.numero_fatura}</strong><small style={{ display: 'block' }}>{fatura.transportadora}</small></td>
                            <td>{dinheiro(diferenca)}</td>
                            <td>
                              <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={decisao.descontos?.[fatura.id] ?? ''}
                                onChange={(e) => setDecisao((p) => ({ ...p, descontos: { ...(p.descontos || {}), [fatura.id]: e.target.value } }))}
                                style={{ width: 140, borderColor: invalido ? '#dc2626' : undefined }}
                              />
                              {acimaDiferenca && <small style={{ display: 'block', color: '#b45309' }}>Maior que a diferenca: justificativa obrigatoria</small>}
                            </td>
                            <td style={{ color: devido > 0.005 ? '#b45309' : '#14733b', fontWeight: 700 }}>{dinheiro(devido)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div></div>
              </>
            )}
            {decisao.tipo === 'LIBERAR' && <p>Confirma a liberacao para pagamento de faturas <strong>sem cobranca a maior</strong> (ex.: as enviadas pelo robo auditor). Os CT-es sao reconferidos agora; se houver diferenca ou CT-e sem calculo, a fatura nao e liberada por aqui.</p>}
            {decisao.tipo === 'SEM_DESCONTO' && <p>O adicional de cada CT-e cobrado a mais vira <strong>saldo autorizado</strong> (gestao/auditoria) e a fatura e liberada para pagamento sem desconto.</p>}
            {decisao.tipo === 'AUDITORIA_FUTURA' && (
              <div className="hint-box compact" style={{ borderLeft: '4px solid #7c3aed' }}>
                <strong>Pagamento liberado agora, auditoria mantida como pendencia.</strong>
                <p style={{ margin: '4px 0 8px' }}>Sera criada uma demanda aberta no Meu Painel do auditor de cada fatura, ligada ao numero da fatura e ao motivo informado.</p>
                <label className="field">Prazo para concluir a auditoria futura *
                  <input type="date" value={decisao.prazoAuditoria || ''} onChange={(e) => setDecisao((p) => ({ ...p, prazoAuditoria: e.target.value }))} />
                </label>
              </div>
            )}
            {decisao.tipo === 'SUPRIMENTOS' && <p>O adicional ja fica <strong>autorizado</strong> na auditoria, a fatura e liberada e um chamado AMD e aberto para Suprimentos assumir e ajustar a tabela.</p>}
            {decisao.tipo === 'RECUSAR' && <p>As faturas voltam para a auditoria tratar a divergencia.</p>}
            {decisao.tipo === 'SUPRIMENTOS' && (
              <label className="field">Tipo de ajuste
                <select value={decisao.tipoAjuste} onChange={(e) => setDecisao((p) => ({ ...p, tipoAjuste: e.target.value }))}>
                  {TIPOS_AJUSTE_TABELA.map((t) => <option key={t.valor} value={t.valor}>{t.valor}</option>)}
                </select>
              </label>
            )}
            <label className="field">
              {decisao.tipo === 'RECUSAR' ? 'Motivo da recusa *' : decisao.tipo === 'SEM_DESCONTO' ? 'Justificativa * (minimo 10 caracteres)' : decisao.tipo === 'AUDITORIA_FUTURA' ? 'Motivo da liberacao antes da auditoria * (minimo 10 caracteres)' : decisao.tipo === 'SUPRIMENTOS' ? 'Justificativa / o que Suprimentos deve ajustar * (minimo 30 caracteres)' : decisao.tipo === 'LIBERAR' ? `Justificativa (opcional — se vazio, grava "${JUSTIFICATIVA_PADRAO_SEM_DIVERGENCIA}")` : 'Observacao (opcional)'}
              <textarea rows={4} value={decisao.justificativa} placeholder={decisao.tipo === 'LIBERAR' ? `Em branco = "${JUSTIFICATIVA_PADRAO_SEM_DIVERGENCIA}"` : undefined} onChange={(e) => setDecisao((p) => ({ ...p, justificativa: e.target.value }))} />
            </label>
            {decisao.erro && <div className="hint-box compact error-text">{decisao.erro}</div>}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn-secondary" disabled={processando} onClick={() => setDecisao(null)}>Cancelar</button>
              <button className="btn-primary" disabled={processando} onClick={confirmarDecisao}>{processando ? 'Processando...' : 'Confirmar'}</button>
            </div>
          </div>
        </div>
      )}
    </>)}
    </>
  );
}

// Planilha do protocolo (lote) no modelo enviado ao Financeiro: usada tanto pela
// auditoria (ao fechar o lote) quanto pela tela do Financeiro (baixar de novo).
async function exportarPlanilhaLote(lote, itens) {
  const { default: XS } = await import('xlsx-js-style'); // so esta exportacao precisa de estilo (cores/formatos)
  const STATUS = { LANCAMENTO_MANUAL: 'Manual', COBRANCA_PROCESSADA: 'Cobrança Processada', MISTA: 'Mista' };
  const TIPO = { DADOS_BANCARIOS: 'Dados Bancarios', BOLETO: 'Boleto' };
  const dadosBancarios = (item) => {
    const d = item.dados_bancarios;
    if (!d || item.tipo_envio === 'BOLETO') return '';
    if (d.chave_pix) return `PIX: ${d.chave_pix} CNPJ: ${d.cnpj || item.cnpj_transportadora || ''}`.trim();
    return [d.favorecido, d.banco && `Banco ${d.banco}`, d.agencia && `Ag ${d.agencia}`, d.conta && `Conta ${d.conta}`, d.tipo_conta].filter(Boolean).join(' ');
  };
  const numero = (v) => Number(v || 0);
  const linhas = itens.map((item) => {
    const desconto = numero(item.desconto_total);
    return [
      String(item.numero_fatura || ''), item.responsavel_nome || '', TIPO[item.tipo_envio] || item.tipo_envio || '', item.transportadora || '',
      String(item.cnpj_transportadora || '').replace(/\D/g, ''), item.vencimento ? new Date(`${String(item.vencimento).slice(0, 10)}T12:00:00`) : '',
      STATUS[item.status_fatura_protocolo] || '', numero(item.valor_fatura_original || item.valor), desconto, numero(item.valor_real_a_pagar ?? item.valor),
      item.partida || '', desconto > 0 && item.centro_custo_codigo ? `${item.centro_custo_codigo} ${desconto.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '',
      item.observacoes || '', dadosBancarios(item),
    ];
  });
  const soma = (col) => Number(linhas.reduce((acc, linha) => acc + linha[col], 0).toFixed(2));
  const aoa = [['', '', '', '', '', '', '', soma(7), soma(8), soma(9)], ['Fatura', 'Responsável', 'Tipo Envio', 'Transportadora', 'CNPJ', 'Vencimento', 'Status Fatura', 'Valor Fatura', 'Desconto', 'Valor real a pagar', 'Partida', 'CC Desconto', 'Observação', 'Dados Bancários'], ...linhas];
  const ws = XS.utils.aoa_to_sheet(aoa, { cellDates: true });
  // Visual do modelo enviado ao Financeiro: totais em roxo, cabecalho magenta, linhas zebradas em rosa.
  const CONTAB = '_-"R$"\\ * #,##0.00_-;\\-"R$"\\ * #,##0.00_-;_-"R$"\\ * "-"??_-;_-@_-';
  const fonte = (extra = {}) => ({ name: 'Aptos Narrow', sz: 11, color: { rgb: 'FF000000' }, ...extra });
  const preenche = (rgb) => ({ patternType: 'solid', fgColor: { rgb }, bgColor: { rgb } });
  const alinha = { horizontal: 'center', vertical: 'center', wrapText: true };
  const ultima = linhas.length + 2;
  [7, 8, 9].forEach((col) => {
    const ref = XS.utils.encode_cell({ r: 0, c: col });
    const letra = XS.utils.encode_col(col);
    ws[ref] = { t: 'n', v: soma(col), f: `SUM(${letra}3:${letra}${Math.max(ultima, 3)})`, z: CONTAB, s: { font: fonte({ bold: true, color: { rgb: 'FFFFFFFF' } }), fill: preenche('FF7030A0'), alignment: alinha } };
  });
  for (let col = 0; col < 14; col += 1) {
    const ref = XS.utils.encode_cell({ r: 1, c: col });
    ws[ref].s = { font: fonte({ bold: true, color: { rgb: 'FFFFFFFF' } }), fill: preenche('FFA02B93'), alignment: alinha };
  }
  linhas.forEach((_, i) => {
    const fundo = preenche(i % 2 === 0 ? 'FFE49EDD' : 'FFF2CEEF');
    for (let col = 0; col < 14; col += 1) {
      const ref = XS.utils.encode_cell({ r: i + 2, c: col });
      if (!ws[ref]) ws[ref] = { t: 's', v: '' };
      ws[ref].s = { font: fonte(), fill: fundo, alignment: alinha };
      if ([7, 8, 9].includes(col)) ws[ref].z = CONTAB;
      if (col === 5 && ws[ref].t === 'd') ws[ref].z = 'dd/mm/yyyy';
    }
  });
  ws['!cols'] = [10, 16, 20, 38, 18, 13, 22, 17, 14, 19, 17, 30, 40, 60].map((wch) => ({ wch }));
  ws['!autofilter'] = { ref: `A2:N${Math.max(ultima, 2)}` };
  ws['!freeze'] = { xSplit: 0, ySplit: 2 };
  ws['!views'] = [{ state: 'frozen', ySplit: 2 }];
  ws['!ref'] = `A1:N${Math.max(ultima, 2)}`;
  const wb = XS.utils.book_new();
  XS.utils.book_append_sheet(wb, ws, 'envios');
  const [, , mes, dia, seq] = String(lote).match(/^LOTE-(\d{4})-(\d{2})-(\d{2})-(\d+)$/) || [];
  const nome = dia ? `PROTOCOLO ${dia}-${mes}${Number(seq) > 1 ? ` (${Number(seq)})` : ''}.xlsx` : `PROTOCOLO ${lote}.xlsx`;
  XS.writeFile(wb, nome, { cellDates: true });
}

// Tela do time do Financeiro (fora da auditoria, perfil FINANCEIRO): so ve os
// protocolos dos lotes ja fechados, agrupados por lote, baixa a planilha da
// auditoria e da a devolutiva (pago / com problema) fatura a fatura.
function FinanceiroDevolutiva({ state, onState, sessao }) {
  const [processando, setProcessando] = useState('');
  const [erro, setErro] = useState('');
  const [problemaAberto, setProblemaAberto] = useState(null);
  const [problemaTexto, setProblemaTexto] = useState('');
  const [loteAberto, setLoteAberto] = useState('');
  const protocolos = (state.protocolos || []).filter((item) => item.ativo !== false && String(item.lote || '').startsWith('LOTE-'));
  const porLote = new Map();
  protocolos.forEach((item) => { const lista = porLote.get(item.lote) || []; lista.push(item); porLote.set(item.lote, lista); });
  const lotes = [...porLote.keys()].sort().reverse();
  if (loteAberto === '' && lotes.length) setLoteAberto(lotes[0]);

  const marcarPago = async (protocolo) => {
    setProcessando(protocolo.id);
    setErro('');
    try {
      const resultado = await registrarDevolutivaProtocolo(protocolo, { statusPagamento: 'PAGO', usuarioNome: sessao?.nome || sessao?.email || '' });
      onState({ ...state, protocolos: state.protocolos.map((item) => (item.id === protocolo.id ? { ...item, status_pagamento: 'PAGO', pago_em: new Date().toISOString() } : item)), historico: [resultado.historico, ...(state.historico || [])] });
    } catch (error) {
      setErro(error.message || String(error));
    } finally {
      setProcessando('');
    }
  };

  const confirmarProblema = async () => {
    if (!problemaTexto.trim()) return;
    const protocolo = problemaAberto;
    setProcessando(protocolo.id);
    setErro('');
    try {
      const resultado = await registrarDevolutivaProtocolo(protocolo, { statusPagamento: 'PROBLEMA', problemaDescricao: problemaTexto.trim(), usuarioNome: sessao?.nome || sessao?.email || '' });
      onState({ ...state, protocolos: state.protocolos.map((item) => (item.id === protocolo.id ? { ...item, status_pagamento: 'PROBLEMA', problema_descricao: problemaTexto.trim() } : item)), historico: [resultado.historico, ...(state.historico || [])] });
      setProblemaAberto(null);
      setProblemaTexto('');
    } catch (error) {
      setErro(error.message || String(error));
    } finally {
      setProcessando('');
    }
  };

  const baixarPlanilhaDoLote = () => {
    const itens = porLote.get(loteAberto);
    if (itens?.length) exportarPlanilhaLote(loteAberto, itens);
  };

  // Valida o lote inteiro de uma vez (o normal e o lote fechar batendo). So os
  // itens com problema reportado ficam de fora — precisam ser tratados a parte
  // com a auditoria antes de validar.
  const validarLote = async () => {
    const itens = (porLote.get(loteAberto) || []).filter((item) => (item.status_pagamento || 'ABERTO') === 'ABERTO');
    if (!itens.length) return;
    if (!window.confirm(`Validar o lote inteiro (${itens.length} fatura(s))? Os itens ja marcados com problema ficam de fora.`)) return;
    setProcessando('lote');
    setErro('');
    try {
      const usuarioNome = sessao?.nome || sessao?.email || '';
      for (const item of itens) {
        // eslint-disable-next-line no-await-in-loop
        await registrarDevolutivaProtocolo(item, { statusPagamento: 'PAGO', usuarioNome });
      }
      const validados = new Set(itens.map((item) => item.id));
      onState({ ...state, protocolos: state.protocolos.map((item) => (validados.has(item.id) ? { ...item, status_pagamento: 'PAGO', pago_em: new Date().toISOString() } : item)) });
    } catch (error) {
      setErro(error.message || String(error));
    } finally {
      setProcessando('');
    }
  };

  return (
    <div className="panel-card">
      <div className="panel-title">Protocolos — Financeiro</div>
      <p className="compact">Lotes fechados pela auditoria para pagamento. Confira as informacoes (mesmas da planilha), valide o lote inteiro de uma vez e reporte problema so nos casos que tiverem algo errado.</p>
      {erro && <div className="hint-box compact error-text">{erro}</div>}
      {!lotes.length && <div className="hint-box compact">Nenhum lote fechado ainda.</div>}
      {lotes.length > 0 && (
        <div className="tabs-row" style={{ flexWrap: 'wrap' }}>
          {lotes.map((lote) => {
            const itens = porLote.get(lote);
            const pendentes = itens.filter((item) => (item.status_pagamento || 'ABERTO') === 'ABERTO').length;
            return (
              <button key={lote} className={`toggle-btn ${loteAberto === lote ? 'active' : ''}`} onClick={() => setLoteAberto(lote)}>
                {lote.replace('LOTE-', '')} {pendentes ? `(${pendentes} pendente${pendentes > 1 ? 's' : ''})` : '✓'}
              </button>
            );
          })}
        </div>
      )}
      {loteAberto && porLote.get(loteAberto) && (
        <>
          <div className="actions-right" style={{ margin: '10px 0', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn-secondary" onClick={baixarPlanilhaDoLote}>Baixar planilha deste lote</button>
            <button type="button" className="btn-primary" disabled={processando === 'lote' || !porLote.get(loteAberto).some((item) => (item.status_pagamento || 'ABERTO') === 'ABERTO')} onClick={validarLote}>
              {processando === 'lote' ? 'Validando...' : 'Validar lote inteiro'}
            </button>
          </div>
          <div className="table-card">
            <div className="sim-analise-tabela-wrap">
              <table className="sim-analise-tabela">
                <thead><tr><th>Protocolo</th><th>Fatura</th><th>Responsavel</th><th>Tipo Envio</th><th>Transportadora</th><th>CNPJ</th><th>Vencimento</th><th>Status Fatura</th><th>Valor Fatura</th><th>Desconto</th><th>Valor real a pagar</th><th>Partida</th><th>CC Desconto</th><th>Observacao</th><th>Dados Bancarios</th><th>Situacao</th><th /></tr></thead>
                <tbody>
                  {porLote.get(loteAberto).map((item) => {
                    const status = item.status_pagamento || 'ABERTO';
                    const d = item.dados_bancarios;
                    const dadosBancariosTxt = item.tipo_envio === 'BOLETO'
                      ? ''
                      : (d?.chave_pix ? `PIX: ${d.chave_pix} CNPJ: ${d.cnpj || item.cnpj_transportadora || ''}` : [d?.favorecido, d?.banco && `Banco ${d.banco}`, d?.agencia && `Ag ${d.agencia}`, d?.conta && `Conta ${d.conta}`].filter(Boolean).join(' ') || '-');
                    const desconto = Number(item.desconto_total || 0);
                    const ccDesconto = desconto > 0 && item.centro_custo_codigo ? `${item.centro_custo_codigo} ${desconto.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : '-';
                    return (
                      <tr key={item.id}>
                        <td>{item.protocolo}</td>
                        <td>{item.numero_fatura || '-'}</td>
                        <td>{item.responsavel_nome || '-'}</td>
                        <td>{nomeStatus(item.tipo_envio || item.canal)}</td>
                        <td>{item.transportadora || '-'}</td>
                        <td>{item.cnpj_transportadora || '-'}</td>
                        <td>{item.vencimento ? new Date(`${String(item.vencimento).slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR') : '-'}</td>
                        <td>{nomeStatus(item.status_fatura_protocolo || '-')}</td>
                        <td>{dinheiro(item.valor_fatura_original ?? item.valor)}</td>
                        <td>{desconto ? dinheiro(desconto) : '-'}</td>
                        <td>{dinheiro(item.valor_real_a_pagar ?? item.valor)}</td>
                        <td>{item.partida || '-'}</td>
                        <td>{ccDesconto}</td>
                        <td style={{ fontSize: 12, maxWidth: 200 }}>{item.observacoes || '-'}</td>
                        <td style={{ fontSize: 12, maxWidth: 220 }}>{dadosBancariosTxt}</td>
                        <td>
                          {status === 'PAGO' && <strong style={{ color: '#14733b' }}>Validado{item.pago_em ? ` em ${new Date(item.pago_em).toLocaleDateString('pt-BR')}` : ''}</strong>}
                          {status === 'PROBLEMA' && <><strong style={{ color: '#9b1111' }}>Com problema</strong><div style={{ fontSize: 11 }}>{item.problema_descricao}</div></>}
                          {status === 'ABERTO' && <span style={{ color: '#94a3b8' }}>Aguardando validacao</span>}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {status === 'ABERTO' && (
                            <button type="button" className="btn-primary audit-small-button" disabled={processando === item.id || processando === 'lote'} onClick={() => marcarPago(item)}>Validar</button>
                          )}{' '}
                          {status !== 'PROBLEMA' && (
                            <button type="button" className="btn-secondary audit-small-button" disabled={processando === item.id || processando === 'lote'} onClick={() => { setProblemaAberto(item); setProblemaTexto(''); }}>Problema</button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      {problemaAberto && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div className="hint-box" style={{ background: '#fff', width: 'min(560px, 96vw)', maxHeight: '92vh', overflow: 'auto', padding: 20, borderRadius: 10 }}>
            <h3 style={{ marginTop: 0 }}>Reportar problema — {problemaAberto.protocolo}</h3>
            <p className="compact">Fatura {problemaAberto.numero_fatura || '-'} — {problemaAberto.transportadora || '-'} ({dinheiro(problemaAberto.valor_real_a_pagar ?? problemaAberto.valor)}).</p>
            <p className="compact" style={{ color: '#475569' }}>Ao enviar, essa fatura sai da fila de validacao e volta para a auditoria tratar (ex.: dados bancarios errados, duplicidade). Depois que a auditoria corrigir e marcar como tratado, ela volta pra voce validar de novo aqui.</p>
            <label className="field">Descreva o problema *<textarea rows={4} value={problemaTexto} onChange={(e) => setProblemaTexto(e.target.value)} placeholder="Ex.: dados bancarios divergentes do cadastro, fatura duplicada, valor incorreto..." /></label>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>
              <button className="btn-secondary" onClick={() => setProblemaAberto(null)}>Cancelar</button>
              <button className="btn-primary" disabled={!problemaTexto.trim() || processando === problemaAberto.id} onClick={confirmarProblema}>{processando === problemaAberto.id ? 'Enviando...' : 'Enviar para a auditoria'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Financeiro({ state, onState, somenteImportacao = false }) {
  const sessao = carregarSessao();
  if (sessao?.perfil === 'FINANCEIRO') return <FinanceiroDevolutiva state={state} onState={onState} sessao={sessao} />;
  const pagamentoRef = useRef(null);
  const pagamentoPastaRef = useRef(null);
  const [subtab, setSubtab] = useState(somenteImportacao ? 'pagamentos' : 'protocolos');
  const [faturaId, setFaturaId] = useState('');
  const [canal, setCanal] = useState('VERUM_SAP');
  const [tipo, setTipo] = useState(SOLICITACAO_FINANCEIRA_TIPOS[0]);
  const [descricao, setDescricao] = useState('');
  const [buscaFinanceiro, setBuscaFinanceiro] = useState('');
  const [solicitacaoAberta, setSolicitacaoAberta] = useState(null);
  const [respostaFinanceiro, setRespostaFinanceiro] = useState('');
  const [referenciaAnexo, setReferenciaAnexo] = useState('');
  const [erroFinanceiro, setErroFinanceiro] = useState('');
  const [processandoPagamentos, setProcessandoPagamentos] = useState(false);
  const [progressoPagamentos, setProgressoPagamentos] = useState(null);
  const [segundosPagamentos, setSegundosPagamentos] = useState(0);
  // Relogio do processamento: mostra que o sistema segue trabalhando mesmo numa etapa longa.
  useEffect(() => {
    if (!processandoPagamentos) { setSegundosPagamentos(0); return undefined; }
    const inicio = Date.now();
    const timer = setInterval(() => setSegundosPagamentos(Math.floor((Date.now() - inicio) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [processandoPagamentos]);
  const [resumoPagamentosSap, setResumoPagamentosSap] = useState(null);
  const [mensagemPartidas, setMensagemPartidas] = useState('');
  const fatura = state.faturas.find((item) => item.id === faturaId);

  // --- Fechar protocolo do dia (lote) e exportar a planilha do Financeiro ---
  const [selProtocolos, setSelProtocolos] = useState([]);
  const [soComProblema, setSoComProblema] = useState(false);
  const [loteAbertoAuditor, setLoteAbertoAuditor] = useState('');
  const [tratandoProblema, setTratandoProblema] = useState('');
  const [loteExportar, setLoteExportar] = useState('');
  const [fechandoLote, setFechandoLote] = useState(false);
  const ehLoteFechado = (item) => String(item.lote || '').startsWith('LOTE-');
  const protocolosAtivos = (state.protocolos || []).filter((item) => item.ativo !== false);
  const protocolosAbertos = protocolosAtivos.filter((item) => !ehLoteFechado(item));
  // Lotes ja fechados, agrupados — so abre a tabela do lote quando voce clica nele
  // (ou quando ha pendencia: abre sozinho no lote com problema).
  const protocolosFechados = protocolosAtivos.filter(ehLoteFechado);
  const porLoteFechado = new Map();
  protocolosFechados.forEach((item) => { const lista = porLoteFechado.get(item.lote) || []; lista.push(item); porLoteFechado.set(item.lote, lista); });
  const loteComProblema = [...porLoteFechado.keys()].sort().reverse().find((lote) => porLoteFechado.get(lote).some((item) => item.status_pagamento === 'PROBLEMA'));
  if (loteAbertoAuditor === '' && loteComProblema) setLoteAbertoAuditor(loteComProblema);
  const protocolosVisiveis = (loteAbertoAuditor ? porLoteFechado.get(loteAbertoAuditor) || [] : [])
    .filter((item) => !soComProblema || item.status_pagamento === 'PROBLEMA');
  // Financeiro reportou problema (dados bancarios errados, duplicidade etc.): depois
  // de corrigir, o auditor marca como tratado pra o protocolo voltar pra fila do
  // Financeiro (status_pagamento volta a ABERTO, pra ele validar de novo).
  const tratarProblemaProtocolo = async (item) => {
    if (!window.confirm(`Marcar o problema do protocolo ${item.protocolo} como tratado? Ele volta para o Financeiro validar de novo.`)) return;
    setTratandoProblema(item.id);
    try {
      const client = getSupabaseClient();
      const agora = new Date().toISOString();
      const { error } = await client.from('financeiro_protocolos').update({ status_pagamento: 'ABERTO', problema_descricao: null, devolutiva_por: null, devolutiva_em: null }).eq('id', item.id);
      if (error) throw error;
      const historico = {
        id: `hist-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        fatura_id: (item.fatura_ids || [])[0] || item.id,
        created_at: agora,
        acao: 'PROTOCOLO_PROBLEMA_TRATADO',
        descricao: `Auditoria tratou o problema do protocolo ${item.protocolo} (era: ${item.problema_descricao}). Protocolo voltou para o Financeiro validar.`,
        usuario_nome: carregarSessao()?.nome || carregarSessao()?.email || 'Auditoria',
      };
      await client.from('auditoria_fatura_historico').insert(historico);
      onState({ ...state, protocolos: state.protocolos.map((p) => (p.id === item.id ? { ...p, status_pagamento: 'ABERTO', problema_descricao: null } : p)), historico: [historico, ...(state.historico || [])] });
    } catch (error) {
      setErroFinanceiro(error.message || String(error));
    } finally {
      setTratandoProblema('');
    }
  };
  const lotesFechados = [...new Set(protocolosAtivos.filter(ehLoteFechado).map((item) => item.lote))].sort().reverse();
  const totalSelecionado = protocolosAtivos.filter((item) => selProtocolos.includes(item.id)).reduce((acc, item) => acc + Number(item.valor_real_a_pagar ?? item.valor ?? 0), 0);

  const fecharLoteEExportar = async () => {
    const itens = protocolosAtivos.filter((item) => selProtocolos.includes(item.id) && !ehLoteFechado(item));
    if (!itens.length) return;
    if (!window.confirm(`Fechar o protocolo com ${itens.length} fatura(s) (${dinheiro(totalSelecionado)}) e gerar a planilha para o Financeiro?`)) return;
    setFechandoLote(true);
    setErroFinanceiro('');
    try {
      const hoje = new Date();
      const data = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
      const doDia = lotesFechados.filter((item) => item.startsWith(`LOTE-${data}-`)).length;
      const lote = `LOTE-${data}-${String(doDia + 1).padStart(2, '0')}`;
      const next = await fecharLoteProtocolos(state, itens.map((item) => item.id), lote);
      onState(next);
      await exportarPlanilhaLote(lote, itens);
      setSelProtocolos([]);
      setLoteExportar(lote);
    } catch (error) {
      setErroFinanceiro(error.message || String(error));
    } finally {
      setFechandoLote(false);
    }
  };

  const baixarPlanilhaLote = async () => {
    const itens = protocolosAtivos.filter((item) => item.lote === loteExportar);
    if (itens.length) await exportarPlanilhaLote(loteExportar, itens);
  };

  const enviar = async () => {
    if (!fatura) return;
    let next = await criarProtocoloFinanceiro(state, {
      fatura_ids: [fatura.id],
      valor: Number(fatura.valor_fatura || 0),
      canal,
      lote: `${new Date().toLocaleDateString('pt-BR')} 16:00`,
      responsavel_nome: sessao?.nome || sessao?.email || 'Usuario local',
    });
    next = await atualizarFaturaAuditoria(next, { ...fatura, status: 'ENVIADA_AO_FINANCEIRO', canal_envio_financeiro: canal }, {
      acao: 'ENVIADA_AO_FINANCEIRO', status_anterior: fatura.status, status_novo: 'ENVIADA_AO_FINANCEIRO',
      descricao: `Envio realizado pelo canal ${nomeStatus(canal)}.`, usuario_nome: sessao?.nome || 'Usuario local',
    });
    onState(next);
    setFaturaId('');
  };

  const abrirSolicitacao = async () => {
    if (!descricao.trim()) return;
    const prazo = new Date();
    prazo.setDate(prazo.getDate() + 2);
    const next = await criarSolicitacaoFinanceira(state, {
      tipo,
      descricao: descricao.trim(),
      fatura_id: faturaId || null,
      prazo_sla: prazo.toISOString().slice(0, 10),
      responsavel_nome: 'Financeiro',
      aberto_por_nome: sessao?.nome || sessao?.email || 'Usuario local',
    });
    onState(next);
    setDescricao('');
  };

  const atualizarBoleto = async (boleto, status) => {
    const next = await salvarBoletoFinanceiro(state, { ...boleto, status });
    onState(next);
  };

  const atenderSolicitacao = async (status) => {
    if (!solicitacaoAberta || !respostaFinanceiro.trim()) return;
    try {
      const next = await atenderSolicitacaoFinanceira(state, solicitacaoAberta, {
        status,
        comentario: respostaFinanceiro.trim(),
        anexo_nome: referenciaAnexo.trim(),
        responsavel_id: sessao?.id || '',
        responsavel_nome: sessao?.nome || sessao?.email || 'Financeiro',
        usuario_id: sessao?.id || '',
        usuario_nome: sessao?.nome || sessao?.email || 'Financeiro',
      });
      onState(next);
      setSolicitacaoAberta(next.solicitacoes.find((item) => item.id === solicitacaoAberta.id) || null);
      setRespostaFinanceiro('');
      setReferenciaAnexo('');
      setErroFinanceiro('');
    } catch (error) {
      setErroFinanceiro(error.message || String(error));
    }
  };

  const copiarProtocolo = async (protocolo) => {
    try {
      await navigator.clipboard.writeText(protocolo);
    } catch {
      // O protocolo continua visivel para copia manual.
    }
  };

  const solicitacoesFiltradas = state.solicitacoes.filter((item) => {
    const texto = `${item.protocolo} ${item.tipo} ${item.descricao} ${item.status}`.toLowerCase();
    return !buscaFinanceiro || texto.includes(buscaFinanceiro.toLowerCase());
  });

  // Processa um unico arquivo (SAP ou layout simples) contra o estado atual e
  // devolve o proximo estado + resumo parcial, sem mexer em state React -
  // permite encadear varios arquivos de uma pasta em sequencia.
  const processarArquivoPagamentos = async (file, stateAtual, posicao = { indice: 0, total: 1 }) => {
    // Andamento: texto da etapa + percentual geral (arquivos x etapas). Cede a vez ao navegador antes de cada
    // passo pesado para a tela redesenhar; sem isso a leitura do Excel e a conciliacao congelam a aba.
    const avancar = (texto, pct, extra = {}) => {
      setProgressoPagamentos({
        etapa: texto, arquivo: file.name, indice: posicao.indice, totalArquivos: posicao.total,
        percentual: Math.min(99, Math.round(((posicao.indice + Math.min(pct, 100) / 100) / posicao.total) * 100)), ...extra,
      });
      return new Promise((resolve) => { setTimeout(resolve, 0); });
    };
    const sub = (texto, ini, fim) => (p) => { avancar(texto, p?.total ? ini + (p.carregados / p.total) * (fim - ini) : ini, { carregados: p?.carregados, total: p?.total }); };
    await avancar('Lendo o arquivo (pode levar alguns segundos em relatórios grandes)', 2);
    const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: '' });
    const resultadoSap = await importarRelatorioSap({ rows, arquivo: file.name, stateAtual, usuario: sessao?.nome || sessao?.email || '', avancar, sub });
    if (resultadoSap) return resultadoSap;

    const normalizados = rows.map((row) => ({
      numero_fatura: String(row['Numero Fatura'] || row['Fatura'] || row['numero_fatura'] || ''),
      transportadora: String(row['Transportadora'] || row['transportadora'] || ''),
      valor_pago: Number(row['Valor Pago'] || row['Valor'] || row['valor_pago'] || 0),
      data_pagamento: row['Data Pagamento'] || row['data_pagamento'] || new Date().toISOString().slice(0, 10),
      documento_compensacao: String(row['Documento Compensacao'] || row['Documento'] || ''),
      arquivo_origem: file.name,
    }));
    const conciliados = conciliarPagamentos(stateAtual.faturas, normalizados);
    // transportadora orienta a conciliacao, mas nao é coluna de financeiro_pagamentos.
    const registros = conciliados.map(({ transportadora, ...pagamento }) => pagamento);
    let next = await salvarPagamentosFinanceiros(stateAtual, registros);
    for (const pagamento of registros.filter((item) => item.fatura_id)) {
      const fat = next.faturas.find((item) => item.id === pagamento.fatura_id);
      next = await atualizarFaturaAuditoria(next, {
        ...fat,
        status: pagamento.resultado === 'PAGO' ? 'PAGA' : 'PAGA_COM_DIVERGENCIA',
        valor_pago: pagamento.valor_pago,
        data_pagamento: pagamento.data_pagamento,
      }, {
        acao: 'PAGAMENTO_CONCILIADO', status_anterior: fat.status,
        status_novo: pagamento.resultado === 'PAGO' ? 'PAGA' : 'PAGA_COM_DIVERGENCIA',
        descricao: `Pagamento importado: ${pagamento.resultado}.`, usuario_nome: sessao?.nome || 'Usuario local',
      });
    }
    const compensados = registros.filter((item) => item.fatura_id && item.resultado === 'PAGO');
    const divergentes = registros.filter((item) => item.fatura_id && item.resultado === 'DIVERGENTE');
    const ambiguos = registros.filter((item) => item.resultado === 'AMBIGUO').length;
    const naoLocalizados = registros.filter((item) => item.resultado === 'NAO_LOCALIZADO').length;
    return {
      next,
      resumo: { totalLinhas: registros.length, pagas: compensados.length + divergentes.length, partidasLancadas: 0, lancadasFinanceiro: 0, naoLocalizados, ambiguos, cnpjDivergente: 0 },
    };
  };

  const somarResumos = (a, b) => ({
    totalLinhas: (a?.totalLinhas || 0) + b.totalLinhas,
    pagas: (a?.pagas || 0) + b.pagas,
    partidasLancadas: (a?.partidasLancadas || 0) + b.partidasLancadas,
    lancadasFinanceiro: (a?.lancadasFinanceiro || 0) + (b.lancadasFinanceiro || 0),
    naoLocalizados: (a?.naoLocalizados || 0) + b.naoLocalizados,
    ambiguos: (a?.ambiguos || 0) + b.ambiguos,
    cnpjDivergente: (a?.cnpjDivergente || 0) + b.cnpjDivergente,
    paraVincular: (a?.paraVincular || 0) + (b.paraVincular || 0),
    lancamentosCte: (a?.lancamentosCte || 0) + (b.lancamentosCte || 0),
    erroLancamentosCte: a?.erroLancamentosCte || b.erroLancamentosCte || '',
    lancamentosCteOutrosFornecedores: (a?.lancamentosCteOutrosFornecedores || 0) + (b.lancamentosCteOutrosFornecedores || 0),
    formato: [...new Set([a?.formato, b.formato].filter(Boolean).flatMap((f) => f.split(' + ')))].join(' + '),
    contasSemCnpj: [...new Set([...(a?.contasSemCnpj || []), ...(b.contasSemCnpj || [])])],
    linhasSemCnpj: (a?.linhasSemCnpj || 0) + (b.linhasSemCnpj || 0),
  });

  // Recarrega faturas e pagamentos do banco (a tela so carrega uma vez) e reaplica
  // o status "paga" nas faturas cujo pagamento compensado ja esta gravado mas a
  // fatura ficou pra tras (ex.: importacao feita por outra pessoa/sessao).
  const atualizarPartidas = async () => {
    setErroFinanceiro('');
    setResumoPagamentosSap(null);
    setProcessandoPagamentos(true);
    setProgressoPagamentos({ etapa: 'recarregando faturas e pagamentos' });
    try {
      const [base, extras] = await Promise.all([carregarPlataformaAuditoria(), carregarPlataformaAuditoriaFinanceiro()]);
      let next = { ...base, ...extras };
      const reaplicado = await reaplicarPagamentosNasFaturas(
        next, sessao?.nome || sessao?.email || 'Usuario local',
        (progresso) => setProgressoPagamentos({ etapa: 'atualizando_faturas', ...progresso }),
      );
      next = reaplicado.state;
      onState(next);
      setErroFinanceiro('');
      setMensagemPartidas(`Partidas atualizadas: ${reaplicado.lidos} pagamento(s) lido(s) · ${reaplicado.pagas} fatura(s) baixada(s) · ${reaplicado.lancadas} lancamento(s) atualizado(s).`);
    } catch (error) {
      setErroFinanceiro(error.message || String(error));
    } finally {
      setProcessandoPagamentos(false);
      setProgressoPagamentos(null);
    }
  };

  const importarPagamentos = async (event) => {
    const arquivos = Array.from(event.target.files || []).filter((file) => /\.(xlsx|xls|csv)$/i.test(file.name));
    event.target.value = '';
    if (!arquivos.length) return;
    setErroFinanceiro('');
    setResumoPagamentosSap(null);
    setProcessandoPagamentos(true);
    setProgressoPagamentos(null);
    try {
      let estadoAtual = state;
      let resumoTotal = null;
      const falhas = [];
      for (let indice = 0; indice < arquivos.length; indice += 1) {
        const file = arquivos[indice];
        setProgressoPagamentos({ etapa: 'Iniciando', arquivo: file.name, indice, totalArquivos: arquivos.length, percentual: Math.round((indice / arquivos.length) * 100) });
        try {
          const { next, resumo } = await processarArquivoPagamentos(file, estadoAtual, { indice, total: arquivos.length });
          estadoAtual = next;
          resumoTotal = somarResumos(resumoTotal, resumo);
          onState(estadoAtual);
        } catch (error) {
          falhas.push(`${file.name}: ${error.message || error}`);
        }
      }
      setResumoPagamentosSap(resumoTotal ? { ...resumoTotal, arquivos: arquivos.length } : null);
      setErroFinanceiro(falhas.length ? `Falha ao processar ${falhas.length} arquivo(s): ${falhas.join(' | ')}` : '');
      registrarImportacao({
        tipo: 'sap-pagamentos', arquivos, linhas: resumoTotal?.totalLinhas ?? null,
        status: resumoTotal ? 'OK' : 'ERRO',
        resumo: [
          resumoTotal && `${resumoTotal.pagas || 0} paga(s), ${resumoTotal.partidasLancadas || 0} partida(s) de fatura, ${resumoTotal.lancadasFinanceiro || 0} lançada(s) no financeiro, ${resumoTotal.lancamentosCte || 0} partida(s) de CT-e`,
          falhas.length && `Falhas: ${falhas.join(' | ')}`,
        ].filter(Boolean).join(' · '),
      });
    } catch (error) {
      setErroFinanceiro(error.message || String(error));
      registrarImportacao({ tipo: 'sap-pagamentos', arquivos, status: 'ERRO', resumo: error.message || String(error) });
    } finally {
      setProcessandoPagamentos(false);
      setProgressoPagamentos(null);
    }
  };

  return (
    <>
      {!somenteImportacao && <div className="tabs-row">
        {[
          ['protocolos', 'Protocolos'], ['solicitacoes', 'Solicitacoes e SLA'], ['boletos', 'Boletos'], ['pagamentos', 'Pagamentos'], ['dados-bancarios', 'Dados Bancarios'],
        ].map(([id, label]) => <button key={id} className={`toggle-btn ${subtab === id ? 'active' : ''}`} onClick={() => setSubtab(id)}>{label}</button>)}
      </div>}
      {erroFinanceiro && <div className="hint-box compact error-text">{erroFinanceiro}</div>}
      {subtab === 'dados-bancarios' && <DadosBancariosTransportadoras sessao={sessao} />}

      {subtab === 'protocolos' && (
        <>
          <div className="panel-card">
            <div className="panel-title">Enviar para Financeiro</div>
            <div className="form-grid three">
              <label className="field">Fatura<select value={faturaId} onChange={(e) => setFaturaId(e.target.value)}><option value="">Selecione</option>{state.faturas.filter((item) => ['PRONTA_PARA_PAGAMENTO', 'LIBERADA_COM_DESCONTO'].includes(item.status)).map((item) => <option key={item.id} value={item.id}>{item.numero_fatura} - {item.transportadora} - {dinheiro(item.valor_fatura)}</option>)}</select></label>
              <label className="field">Canal<select value={canal} onChange={(e) => setCanal(e.target.value)}><option value="VERUM_SAP">Verum / SAP</option><option value="PROTOCOLO_FINANCEIRO">Protocolo Financeiro</option></select></label>
              <div className="audit-form-actions"><button className="btn-primary" disabled={!faturaId} onClick={enviar}>Gerar protocolo e enviar</button></div>
            </div>
          </div>
          <div className="panel-card">
            <div className="panel-title">Protocolo do dia — fechar e exportar planilha</div>
            <p className="compact">Selecione as faturas que vao no protocolo e feche o lote — a planilha para o Financeiro e gerada na hora.</p>
            <div className="actions-right" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <button type="button" className="btn-secondary" onClick={() => setSelProtocolos(protocolosAbertos.map((item) => item.id))}>Selecionar todos abertos</button>
              <button type="button" className="btn-secondary" onClick={() => setSelProtocolos([])} disabled={!selProtocolos.length}>Limpar</button>
              <button type="button" className="btn-primary" disabled={!selProtocolos.length || fechandoLote} onClick={fecharLoteEExportar}>{fechandoLote ? 'Fechando...' : `Fechar protocolo e exportar (${selProtocolos.length} - ${dinheiro(totalSelecionado)})`}</button>
            </div>
          </div>
          <div className="table-card">
            <div className="sim-analise-tabela-wrap">
              <table className="sim-analise-tabela">
                <thead><tr><th /><th>Protocolo</th><th>Fatura</th><th>Transportadora</th><th>Tipo</th><th>Valor a pagar</th><th>Desconto</th><th>Responsavel</th><th>Status</th></tr></thead>
                <tbody>
                  {protocolosAbertos.map((item) => (
                    <tr key={item.id}>
                      <td><input type="checkbox" checked={selProtocolos.includes(item.id)} onChange={(e) => setSelProtocolos((prev) => (e.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id)))} /></td>
                      <td>{item.protocolo}</td>
                      <td>{item.numero_fatura || '-'}</td>
                      <td>{item.transportadora || '-'}</td>
                      <td>{nomeStatus(item.tipo_envio || item.canal)}</td>
                      <td>{dinheiro(item.valor_real_a_pagar ?? item.valor)}</td>
                      <td>{Number(item.desconto_total || 0) ? dinheiro(item.desconto_total) : '-'}</td>
                      <td>{item.responsavel_nome || '-'}</td>
                      <td><Status value={item.status} /></td>
                    </tr>
                  ))}
                  {!protocolosAbertos.length && <tr><td colSpan={9}>Nenhum protocolo em aberto.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          <div className="panel-card" style={{ marginTop: 16 }}>
            <div className="panel-title">Lotes fechados</div>
            <p className="compact">Cada lote fechado abre com um clique. O Financeiro valida cada fatura ou reporta um problema (coluna "Devolutiva Financeiro") — nesse caso a linha fica em vermelho: trate o que causou o problema e clique em "Marcar tratado" pra ela voltar pra fila deles.</p>
            {!lotesFechados.length && <div className="hint-box compact">Nenhum lote fechado ainda.</div>}
            {lotesFechados.length > 0 && (
              <div className="tabs-row" style={{ flexWrap: 'wrap' }}>
                {lotesFechados.map((lote) => {
                  const itens = porLoteFechado.get(lote) || [];
                  const problemas = itens.filter((item) => item.status_pagamento === 'PROBLEMA').length;
                  return (
                    <button key={lote} className={`toggle-btn ${loteAbertoAuditor === lote ? 'active' : ''}`} onClick={() => setLoteAbertoAuditor((prev) => (prev === lote ? '' : lote))}>
                      {lote.replace('LOTE-', '')} {problemas ? `⚠ ${problemas} com problema` : '✓'}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          {loteAbertoAuditor && porLoteFechado.get(loteAbertoAuditor) && (
            <>
              <div className="actions-right" style={{ margin: '10px 0', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <label className="compact"><input type="checkbox" checked={soComProblema} onChange={(e) => setSoComProblema(e.target.checked)} /> So com problema do Financeiro</label>
                <button type="button" className="btn-secondary" onClick={() => exportarPlanilhaLote(loteAbertoAuditor, porLoteFechado.get(loteAbertoAuditor) || [])}>Baixar planilha deste lote</button>
              </div>
              <div className="table-card">
                <div className="sim-analise-tabela-wrap">
                  <table className="sim-analise-tabela">
                    <thead><tr><th>Protocolo</th><th>Fatura</th><th>Transportadora</th><th>Tipo</th><th>Valor a pagar</th><th>Desconto</th><th>Responsavel</th><th>Status</th><th>Devolutiva Financeiro</th><th /></tr></thead>
                    <tbody>
                      {protocolosVisiveis.map((item) => (
                        <tr key={item.id} style={item.status_pagamento === 'PROBLEMA' ? { background: '#fef2f2' } : undefined}>
                          <td>{item.protocolo}</td>
                          <td>{item.numero_fatura || '-'}</td>
                          <td>{item.transportadora || '-'}</td>
                          <td>{nomeStatus(item.tipo_envio || item.canal)}</td>
                          <td>{dinheiro(item.valor_real_a_pagar ?? item.valor)}</td>
                          <td>{Number(item.desconto_total || 0) ? dinheiro(item.desconto_total) : '-'}</td>
                          <td>{item.responsavel_nome || '-'}</td>
                          <td><Status value={item.status} /></td>
                          <td style={{ fontSize: 12, maxWidth: 220 }}>
                            {item.status_pagamento === 'PAGO' && <strong style={{ color: '#14733b' }}>Validado{item.pago_em ? ` em ${new Date(item.pago_em).toLocaleDateString('pt-BR')}` : ''}</strong>}
                            {item.status_pagamento === 'PROBLEMA' && <><strong style={{ color: '#9b1111' }}>Com problema</strong><div>{item.problema_descricao}</div>{item.devolutiva_por ? <div style={{ color: '#94a3b8' }}>por {item.devolutiva_por}</div> : null}</>}
                            {(!item.status_pagamento || item.status_pagamento === 'ABERTO') && <span style={{ color: '#94a3b8' }}>Aguardando validacao</span>}
                          </td>
                          <td>{item.status_pagamento === 'PROBLEMA' && <button type="button" className="btn-secondary audit-small-button" disabled={tratandoProblema === item.id} onClick={() => tratarProblemaProtocolo(item)}>Marcar tratado</button>}</td>
                        </tr>
                      ))}
                      {!protocolosVisiveis.length && <tr><td colSpan={10}>Nenhum protocolo com problema neste lote.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </>
      )}
      {subtab === 'solicitacoes' && (
        <>
          <div className="panel-card">
            <div className="panel-title">Nova solicitacao financeira</div>
            <div className="form-grid three">
              <label className="field">Tipo<select value={tipo} onChange={(e) => setTipo(e.target.value)}>{SOLICITACAO_FINANCEIRA_TIPOS.map((item) => <option key={item}>{item}</option>)}</select></label>
              <label className="field">Fatura (opcional)<select value={faturaId} onChange={(e) => setFaturaId(e.target.value)}><option value="">Sem vinculo</option>{state.faturas.map((item) => <option key={item.id} value={item.id}>{item.numero_fatura} - {item.transportadora}</option>)}</select></label>
              <label className="field">Descricao<input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Descreva a solicitacao" /></label>
            </div>
            <div className="actions-right"><button className="btn-primary" disabled={!descricao.trim()} onClick={abrirSolicitacao}>Abrir solicitacao</button></div>
          </div>
          <div className="panel-card">
            <div className="section-row compact-top">
              <div>
                <div className="panel-title">Fila de atendimento do Financeiro</div>
                <p>Localize pelo protocolo, assuma, responda e conclua a solicitacao.</p>
              </div>
              <label className="field audit-finance-search">Buscar protocolo
                <input value={buscaFinanceiro} onChange={(e) => setBuscaFinanceiro(e.target.value)} placeholder="FIN-SLA-..." />
              </label>
            </div>
          </div>
          <div className="table-card">
            <div className="sim-analise-tabela-wrap">
              <table className="sim-analise-tabela">
                <thead><tr><th>Protocolo</th><th>Tipo</th><th>Descricao</th><th>Responsavel</th><th>Prazo</th><th>SLA</th><th>Status</th><th></th></tr></thead>
                <tbody>
                  {solicitacoesFiltradas.map((item) => (
                    <tr key={item.id}>
                      <td><button className="btn-link" onClick={() => copiarProtocolo(item.protocolo)} title="Copiar protocolo"><strong>{item.protocolo}</strong></button></td>
                      <td>{nomeStatus(item.tipo)}</td><td>{item.descricao}</td><td>{item.responsavel_nome || '-'}</td>
                      <td>{dataBr(item.prazo_sla)}</td><td><Status value={statusSla(item)} /></td><td><Status value={item.status} /></td>
                      <td><button className="btn-primary audit-small-button" onClick={() => setSolicitacaoAberta(item)}>Atender</button></td>
                    </tr>
                  ))}
                  {!solicitacoesFiltradas.length && <tr><td colSpan="8">Nenhuma solicitacao encontrada.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
          {solicitacaoAberta && (
            <div className="panel-card audit-finance-attendance">
              <div className="section-row compact-top">
                <div>
                  <div className="panel-title">Atendimento {solicitacaoAberta.protocolo}</div>
                  <p>{nomeStatus(solicitacaoAberta.tipo)} | Aberta por {solicitacaoAberta.aberto_por_nome || '-'}</p>
                </div>
                <button className="btn-secondary audit-small-button" onClick={() => setSolicitacaoAberta(null)}>Fechar</button>
              </div>
              <div className="audit-finance-request">{solicitacaoAberta.descricao}</div>
              <div className="form-grid two">
                <label className="field">Resposta / providencia
                  <textarea value={respostaFinanceiro} onChange={(e) => setRespostaFinanceiro(e.target.value)} placeholder="Registre a resposta, comprovante, reversao ou ajuste realizado." />
                </label>
                <label className="field">Referencia do anexo
                  <input value={referenciaAnexo} onChange={(e) => setReferenciaAnexo(e.target.value)} placeholder="Nome do comprovante ou documento" />
                </label>
              </div>
              <div className="actions-right">
                <button className="btn-secondary" disabled={!respostaFinanceiro.trim()} onClick={() => atenderSolicitacao('EM_ATENDIMENTO')}>Salvar atendimento</button>
                <button className="btn-primary" disabled={!respostaFinanceiro.trim()} onClick={() => atenderSolicitacao('CONCLUIDA')}>Concluir solicitacao</button>
              </div>
              <div className="audit-timeline">
                {(state.solicitacaoHistorico || []).filter((item) => item.solicitacao_id === solicitacaoAberta.id).map((item) => (
                  <div key={item.id}><strong>{nomeStatus(item.acao)}</strong><span>{item.comentario || '-'}</span><small>{item.usuario_nome || 'Sistema'} | {new Date(item.created_at).toLocaleString('pt-BR')}</small></div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
      {subtab === 'boletos' && (
        <BoletosPendentesPainel faturas={state.faturas}/>
      )}
      {subtab === 'boletos' && (
        <div className="table-card">
          <div className="sim-analise-tabela-wrap">
            <table className="sim-analise-tabela">
              <thead><tr><th>Fatura</th><th>Transportadora</th><th>Vencimento</th><th>Alerta</th><th>Status boleto</th><th>Atualizar</th></tr></thead>
              <tbody>
                {state.boletos.map((boleto) => {
                  const fat = state.faturas.find((item) => item.id === boleto.fatura_id);
                  return <tr key={boleto.id}><td>{fat?.numero_fatura || '-'}</td><td>{fat?.transportadora || '-'}</td><td>{dataBr(boleto.vencimento)}</td><td><Status value={faixaVencimento({ ...fat, data_vencimento: boleto.vencimento })} /></td><td><Status value={boleto.status} /></td><td><select value={boleto.status} onChange={(e) => atualizarBoleto(boleto, e.target.value)}>{BOLETO_STATUS.map((item) => <option key={item}>{item}</option>)}</select></td></tr>;
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {subtab === 'pagamentos' && (
        <>
          <div className="panel-card">
            <div className="section-row compact-top">
              <div>
                <div className="panel-title">Comprovantes de pagamento</div>
                <p>Layout simples: Numero Fatura, Valor Pago, Data Pagamento, Documento Compensacao.</p>
                <p>Ou exportacao SAP (contas a pagar): reconhece automaticamente as colunas Referência, Nome do fornecedor, Montante (ME), Status comp., Lançto.compensação e Lançamento contábil. Tambem aceita a FBL1N do SAP GUI (Conta, Referência, Nº documento, Doc.compensação...): o CNPJ vem pelo de-para da Conta. Partida de CT-e e fila de vinculo manual so recebem transportadora. So gravamos e atualizamos as faturas que casaram com o relatorio - o restante (outros fornecedores da empresa) e ignorado.</p>
              </div>
              <div className="audit-form-actions">
                <button className="btn-primary" disabled={processandoPagamentos} onClick={() => pagamentoRef.current?.click()}>{processandoPagamentos ? 'Processando...' : 'Importar arquivo(s)'}</button>
                <button className="btn-secondary" disabled={processandoPagamentos} onClick={() => pagamentoPastaRef.current?.click()}>{processandoPagamentos ? 'Processando...' : 'Importar pasta'}</button>
                <button className="btn-secondary" disabled={processandoPagamentos} onClick={atualizarPartidas} title="Recarrega faturas e pagamentos do banco e da baixa nas faturas com pagamento ja compensado">{processandoPagamentos ? 'Processando...' : 'Atualizar partidas'}</button>
              </div>
            </div>
            <input ref={pagamentoRef} type="file" accept=".xlsx,.xls,.csv" multiple hidden onChange={importarPagamentos} />
            <input ref={pagamentoPastaRef} type="file" webkitdirectory="" directory="" multiple hidden onChange={importarPagamentos} />
            {processandoPagamentos && (
              <div className="hint-box compact" role="status" aria-live="polite">
                {progressoPagamentos?.totalArquivos > 0 && (
                  <div style={{ marginBottom: 6 }}>
                    <strong>Arquivo {Math.min(progressoPagamentos.indice + 1, progressoPagamentos.totalArquivos)} de {progressoPagamentos.totalArquivos}</strong>
                    {progressoPagamentos.arquivo ? ` · ${progressoPagamentos.arquivo}` : ''}
                  </div>
                )}
                <div>
                  {progressoPagamentos?.etapa || 'Processando...'}
                  {progressoPagamentos?.total ? ` — ${Number(progressoPagamentos.carregados || 0).toLocaleString('pt-BR')} de ${progressoPagamentos.total.toLocaleString('pt-BR')}` : ''}
                </div>
                {Number.isFinite(progressoPagamentos?.percentual) && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
                    <div style={{ flex: 1, height: 10, background: '#e2e8f0', borderRadius: 6, overflow: 'hidden' }} aria-hidden="true">
                      <div style={{ width: `${progressoPagamentos.percentual}%`, height: '100%', background: '#315ee7', transition: 'width .3s' }} />
                    </div>
                    <strong style={{ minWidth: 40, textAlign: 'right' }}>{progressoPagamentos.percentual}%</strong>
                  </div>
                )}
                <div style={{ marginTop: 4, fontSize: 12, color: '#64748b' }}>
                  Tempo decorrido: {Math.floor(segundosPagamentos / 60)}min {String(segundosPagamentos % 60).padStart(2, '0')}s · não feche esta janela até terminar.
                </div>
              </div>
            )}
            {mensagemPartidas && !processandoPagamentos && <div className="hint-box compact">{mensagemPartidas}</div>}
            {resumoPagamentosSap && (
              <div className="hint-box compact">
                {resumoPagamentosSap.arquivos > 1 ? `${resumoPagamentosSap.arquivos} arquivo(s) processado(s)` : 'Relatorio processado'}: {resumoPagamentosSap.totalLinhas} linha(s) · <strong>{resumoPagamentosSap.pagas}</strong> fatura(s) marcada(s) como paga(s) ·{' '}
                <strong>{resumoPagamentosSap.lancadasFinanceiro || 0}</strong> ja lancada(s) no financeiro (aguardando pagamento final) ·{' '}
                {resumoPagamentosSap.naoLocalizados} sem fatura correspondente
                {resumoPagamentosSap.cnpjDivergente ? ` · ${resumoPagamentosSap.cnpjDivergente} com numero de fatura batendo mas CNPJ da transportadora divergente (nao casado por seguranca)` : ''}
                {resumoPagamentosSap.ambiguos ? ` · ${resumoPagamentosSap.ambiguos} ambiguo(s) (numero de fatura repetido para o mesmo CNPJ)` : ''}.
                {resumoPagamentosSap.paraVincular ? <> <strong>{resumoPagamentosSap.paraVincular}</strong> linha(s) do SAP guardada(s) para vincular a mao no painel abaixo.</> : null}
                {resumoPagamentosSap.lancamentosCte ? <> <strong>{resumoPagamentosSap.lancamentosCte.toLocaleString('pt-BR')}</strong> linha(s) de lancamento de CT-e gravada(s) para a provisao.</> : null}
                {resumoPagamentosSap.lancamentosCteOutrosFornecedores ? <> {resumoPagamentosSap.lancamentosCteOutrosFornecedores.toLocaleString('pt-BR')} linha(s) com cara de CT-e de fornecedores que nao sao transportadora ignorada(s).</> : null}
                {resumoPagamentosSap.formato ? <> Formato: {resumoPagamentosSap.formato}.</> : null}
                {resumoPagamentosSap.linhasSemCnpj ? <> <span className="error-text">{resumoPagamentosSap.linhasSemCnpj} linha(s) da FBL1N sem CNPJ conhecido (conta(s) {resumoPagamentosSap.contasSemCnpj.slice(0, 15).join(', ')}{resumoPagamentosSap.contasSemCnpj.length > 15 ? '...' : ''}): complete o de-para de fornecedores SAP.</span></> : null}
                {resumoPagamentosSap.erroLancamentosCte ? <> <span className="error-text">Lancamentos de CT-e nao gravados: {resumoPagamentosSap.erroLancamentosCte}</span></> : null}
              </div>
            )}
          </div>
          {!somenteImportacao && (<>
          <VincularPagamentosSap state={state} onState={onState} sessao={sessao} />
          <DesfazerVinculosSap state={state} onState={onState} sessao={sessao} />
          <SimpleTable
            headers={['Fatura', 'Transportadora', 'Vencimento', 'Valor pago', 'Data', 'Partida (compensação)', 'Lançamento contábil', 'Resultado', 'Diferenca']}
            rows={state.pagamentos.map((item) => {
              const fat = state.faturas.find((fatura) => fatura.id === item.fatura_id);
              return [
                item.numero_fatura || '-',
                item.transportadora || fat?.transportadora || '-',
                fat?.data_vencimento ? dataBr(fat.data_vencimento) : '-',
                dinheiro(item.valor_pago), dataBr(item.data_pagamento),
                item.partida || item.documento_compensacao || '-',
                item.lancamento_contabil || '-',
                <Status key="r" value={item.resultado} />, dinheiro(item.diferenca),
              ];
            })}
            empty="Nenhum relatorio financeiro importado."
          />
          </>)}
        </>
      )}
    </>
  );
}

function SimpleTable({ headers, rows, empty = 'Nenhum registro encontrado.' }) {
  return (
    <div className="table-card">
      <div className="sim-analise-tabela-wrap">
        <table className="sim-analise-tabela">
          <thead><tr>{headers.map((item) => <th key={item}>{item}</th>)}</tr></thead>
          <tbody>
            {rows.map((row, index) => <tr key={index}>{row.map((item, cell) => <td key={cell}>{item}</td>)}</tr>)}
            {!rows.length && <tr><td colSpan={headers.length}>{empty}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export default function CentralAuditoriaFretesPage({ initialTab = 'dashboard', embedded = false, onMudarPagina, onAbrirTransportadoras, filtroExterno = null, somenteImportacao = '', onTituloAba }) {
  const [tab, setTab] = useState(initialTab);
  const [state, setState] = useState(null);
  const [erro, setErro] = useState('');
  // Vinda do Painel (ou do aviso de prazo do App): clicou num status/auditor/etc
  // e quer ver a lista real de faturas ja filtrada, sem reaplicar filtros.
  const [filtrosIniciaisFaturas, setFiltrosIniciaisFaturas] = useState(filtroExterno);
  useEffect(() => { if (filtroExterno) { setFiltrosIniciaisFaturas(filtroExterno); setTab('faturas'); } }, [filtroExterno]);
  // Envio de laudo por e-mail pelo Robo (apos o OK do auditor): a fila gera e envia o laudo consolidado de
  // uma transportadora por vez (o laudo e montado na tela de Faturas) e volta para a aba Robo no fim.
  const [filaEmailRobo, setFilaEmailRobo] = useState([]);
  const [emailRoboEmCurso, setEmailRoboEmCurso] = useState(false);
  const [resultadosEmailRobo, setResultadosEmailRobo] = useState([]);
  const enviarLaudosPorEmailRobo = (grupos, origem = 'auto', opcoes = {}) => {
    if (!grupos?.length) return;
    setResultadosEmailRobo([]);
    setFilaEmailRobo((prev) => [...prev, ...grupos.map((g) => ({ ...g, origem, reenvio: Boolean(opcoes.reenvio) }))]);
  };
  useEffect(() => {
    if (emailRoboEmCurso || !filaEmailRobo.length) return;
    const [proximo, ...resto] = filaEmailRobo;
    setFilaEmailRobo(resto);
    setEmailRoboEmCurso(true);
    setFiltrosIniciaisFaturas({
      chave: Date.now(), filtro: proximo.transportadora, selecionarIds: proximo.ids, acaoAuto: 'laudo-transportador-lote-email', origemEmail: proximo.origem, reenvioEmail: proximo.reenvio,
      aoConcluirEmail: (r) => {
        setResultadosEmailRobo((atual) => [...atual, { transportadora: proximo.transportadora, ...r }]);
        setEmailRoboEmCurso(false);
      },
    });
    setTab('faturas');
  }, [filaEmailRobo, emailRoboEmCurso]);
  useEffect(() => {
    if (!emailRoboEmCurso && !filaEmailRobo.length && resultadosEmailRobo.length) setTab('robo');
  }, [emailRoboEmCurso, filaEmailRobo, resultadosEmailRobo]);

  // Envio direto (Automacao > Robo Auditor): laudos que o robo ja aprovou sozinho saem por e-mail assim que a
  // Auditoria abre (o laudo e montado na tela). Uma vez por carga da pagina; o servidor trava contra envio duplo.
  const envioDiretoVerificado = useRef(false);
  useEffect(() => {
    if (embedded || somenteImportacao || !state || state.modo !== 'SUPABASE' || envioDiretoVerificado.current) return;
    envioDiretoVerificado.current = true;
    (async () => {
      try {
        const [{ lista }, fila] = await Promise.all([listarRoboTransportadoras(), listarFilaAuditorRobo()]);
        // Envio direto ligado OU laudo de CT-e sem vinculo de NF; precisa ter e-mail cadastrado.
        // CT-e sem NF so sai sozinho se a transportadora estiver em e-mail automatico ou envio direto:
        // em "Auditor envia (manual)" o laudo fica aprovado na fila e o auditor envia.
        const comEmail = new Map((lista || []).filter((c) => c.ativo && String(c.emails_transportadora || '').trim()).map((c) => [normNome(c.transportadora), c]));
        if (!comEmail.size) return;
        const porId = new Map((state.faturas || []).map((f) => [String(f.id), f]));
        const grupos = new Map();
        (fila || []).forEach((e) => {
          if (e.decisao !== 'ENVIAR_LAUDO' || e.acao_executada || ![ROBO_ENVIO_DIRETO_POR, ROBO_SEM_NF_POR].includes(e.aprovado_auditor_por)) return;
          const f = porId.get(String(e.fatura_id));
          const cfg = f && comEmail.get(normNome(f.transportadora));
          if (!cfg || !STATUS_ROBO_AUDITA.includes(f.status)) return;
          if (e.aprovado_auditor_por === ROBO_ENVIO_DIRETO_POR && !cfg.envio_direto) return;
          if (e.aprovado_auditor_por === ROBO_SEM_NF_POR && !cfg.envio_direto && !cfg.email_automatico) return;
          const g = grupos.get(normNome(f.transportadora)) || { transportadora: f.transportadora, ids: [] };
          if (g.ids.length < 300) g.ids.push(String(f.id));
          grupos.set(normNome(f.transportadora), g);
        });
        if (grupos.size) enviarLaudosPorEmailRobo([...grupos.values()], 'auto');
      } catch (ex) { console.warn('[robo] envio direto nao verificado:', ex?.message || ex); }
    })();
  }, [state, embedded]);

  // Fatura aberta por cima da aba atual (Robo / Meu Painel), sem trocar de aba.
  const [faturaOverlayId, setFaturaOverlayId] = useState(null);
  const faturaOverlay = faturaOverlayId && state ? state.faturas.find((f) => String(f.id) === String(faturaOverlayId)) : null;

  // Importador "SAP - pagamentos e partidas" aberto por cima do Diagnostico (o original continua no Financeiro).
  const [importSapAberto, setImportSapAberto] = useState(false);
  const [versaoImportSap, setVersaoImportSap] = useState(0);
  const fecharImportSap = () => { setImportSapAberto(false); setVersaoImportSap((v) => v + 1); };
  useEffect(() => {
    if (!importSapAberto) return undefined;
    const aoTeclar = (ev) => {
      if (ev.key !== 'Escape') return;
      if (ev.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName)) return;
      fecharImportSap();
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [importSapAberto]);

  // Recorte do Diagnostico aberto na lista de Faturas, por cima (ESC ou Fechar volta ao Diagnostico como estava).
  const [recorteFaturas, setRecorteFaturas] = useState(null); // { ids: Set, chave, total }
  const stateRecorte = useMemo(() => (recorteFaturas && state
    ? { ...state, faturas: state.faturas.filter((f) => recorteFaturas.ids.has(f.id)) }
    : null), [recorteFaturas, state]);
  // A lista trabalha so com o recorte: o que ela devolver e mesclado de volta na lista completa (por id),
  // sem perder as faturas que ficaram fora do recorte.
  const onStateRecorte = (arg) => setState((prev) => {
    const base = { ...prev, faturas: prev.faturas.filter((f) => recorteFaturas?.ids.has(f.id)) };
    const next = typeof arg === 'function' ? arg(base) : arg;
    if (!next) return prev;
    const porId = new Map((next.faturas || []).map((f) => [f.id, f]));
    const faturas = prev.faturas.map((f) => porId.get(f.id) || f);
    const conhecidas = new Set(prev.faturas.map((f) => f.id));
    (next.faturas || []).forEach((f) => { if (!conhecidas.has(f.id)) faturas.push(f); });
    return { ...next, faturas };
  });
  useEffect(() => {
    if (!recorteFaturas) return undefined;
    const aoTeclar = (ev) => {
      if (ev.key !== 'Escape' || faturaOverlayId) return;
      const alvo = ev.target;
      // Nao fecha enquanto digita num campo.
      if (alvo && ['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName)) return;
      setRecorteFaturas(null);
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [recorteFaturas, faturaOverlayId]);

  const irParaFaturasComFiltro = (filtros) => {
    setFiltrosIniciaisFaturas({ chave: Date.now(), ...filtros });
    setTab('faturas');
  };

  // Estado dos filtros do Painel mora aqui (nao dentro de PainelAcompanhamento)
  // pra sobreviver a ida-e-volta pra aba Faturas — ver comentario no componente.
  const [painelJanelaDias, setPainelJanelaDias] = useState(10);
  const [painelAuditorFiltro, setPainelAuditorFiltro] = useState('');
  const [painelStatusFiltro, setPainelStatusFiltro] = useState('');
  const [painelPagamentoFiltro, setPainelPagamentoFiltro] = useState('');
  const [painelTransportadoraFiltro, setPainelTransportadoraFiltro] = useState('');
  const [painelDataInicio, setPainelDataInicio] = useState('');
  const [painelDataFim, setPainelDataFim] = useState('');
  const [painelSomenteAbertas, setPainelSomenteAbertas] = useState(true);
  const [painelFornecedorFiltro, setPainelFornecedorFiltro] = useState('');

  useEffect(() => {
    carregarPlataformaAuditoria().then(setState).catch((error) => setErro(error.message));
  }, []);

  // Faturas gravadas com nome de filial/cidade mas CNPJ do cadastro: grava o nome
  // oficial (e o auditor da carteira) e recarrega os dados. Uma vez por sessao.
  useEffect(() => {
    if (!state || state.modo !== 'SUPABASE') return;
    try {
      if (sessionStorage.getItem('cf_corrigiu_nomes_cnpj_v3')) return;
      sessionStorage.setItem('cf_corrigiu_nomes_cnpj_v3', '1');
    } catch { /* sessionStorage indisponivel: roda mesmo assim */ }
    const usuario = carregarSessao();
    corrigirNomesFaturasPorCnpj({ usuarioNome: usuario?.nome || usuario?.email || 'Sistema' })
      .then((r) => {
        console.info('[auditoria] correcao de nomes por CNPJ:', r);
        if (r?.renomeadas > 0) carregarPlataformaAuditoria().then(setState).catch(() => {});
      })
      .catch((e) => console.warn('[auditoria] correcao de nomes por CNPJ falhou:', e?.message || e));
  }, [state?.modo]);

  useEffect(() => setTab(initialTab), [initialTab]);

  // protocolos/solicitacaoHistorico/pagamentos so a aba Financeiro usa — busca
  // sob demanda na primeira vez que ela abre, em vez de atrasar a tela inicial.
  const [financeiroExtrasCarregados, setFinanceiroExtrasCarregados] = useState(false);
  const [financeiroExtrasProntos, setFinanceiroExtrasProntos] = useState(false);
  useEffect(() => {
    if ((tab !== 'financeiro' && somenteImportacao !== 'sap' && !importSapAberto) || financeiroExtrasCarregados || !state || state.modo !== 'SUPABASE') return;
    setFinanceiroExtrasCarregados(true);
    carregarPlataformaAuditoriaFinanceiro()
      .then((extras) => setState((prev) => (prev ? { ...prev, ...extras } : prev)))
      .catch((error) => setErro(error.message))
      .finally(() => setFinanceiroExtrasProntos(true));
  }, [tab, financeiroExtrasCarregados, state, importSapAberto]);

  const restaurar = () => setState({ ...restaurarDemonstracaoAuditoria(), modo: 'DEMONSTRACAO_LOCAL' });

  if (!state) return <div className="panel-card">{erro ? `Erro: ${erro}` : 'Carregando Plataforma de Auditoria de Fretes...'}</div>;

  // Janela da Central de importacoes do Dashboard: so o importador pedido.
  if (somenteImportacao === 'faturas') return <Faturas state={state} onState={setState} modo="importacao" onMudarPagina={onMudarPagina} onAbrirTransportadoras={onAbrirTransportadoras} onTituloAba={onTituloAba} />;
  if (somenteImportacao === 'sap') {
    if (state.modo === 'SUPABASE' && !financeiroExtrasProntos) return <div className="panel-card">Carregando dados da Central Financeira...</div>;
    return <Financeiro state={state} onState={setState} somenteImportacao />;
  }

  // Perfil Financeiro (fora da auditoria): modulo proprio, sem as outras abas
  // (Faturas, Gestao etc.) — so o menu ja restringe a pagina, mas essa tela tinha
  // suas proprias abas internas que davam acesso ao resto da auditoria.
  if (carregarSessao()?.perfil === 'FINANCEIRO') {
    return (
      <div className="page-shell audit-platform-page">
        <div className="page-header">
          <h1>Protocolos — Financeiro</h1>
          <p>Lotes fechados pela auditoria de fretes para pagamento.</p>
        </div>
        <Financeiro state={state} onState={setState} />
      </div>
    );
  }

  if (embedded) {
    return <Faturas state={state} onState={setState} modo={initialTab === 'auditoria-cte' ? 'auditoria-cte' : 'faturas'} onMudarPagina={onMudarPagina} onAbrirTransportadoras={onAbrirTransportadoras} onTituloAba={onTituloAba} />;
  }

  return (
    <div className="page-shell audit-platform-page">
      <div className="page-header">
        <span className="amd-mini-brand">Demanda 4.40 | Unidade de trabalho: FATURA</span>
        <h1>Plataforma de Auditoria de Fretes</h1>
        <p>Auditoria, vencimentos, tratativas, DOCCOB, protocolos, SLA, boletos, pagamentos e gestao de carteiras em um unico fluxo.</p>
        <BaseCtesStatus />
      </div>
      <div className="audit-mode-banner">
        <span>Modo: <strong>{nomeStatus(state.modo)}</strong></span>
        {state.modo === 'DEMONSTRACAO_LOCAL' && <button className="btn-secondary audit-small-button" onClick={restaurar}>Restaurar dados de demonstracao</button>}
      </div>
      <div className="tabs-row audit-main-tabs">
        {TABS.map(([id, label]) => <button key={id} className={`toggle-btn ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {tab === 'meu-painel' && <MeuPainelAuditor state={state} onAbrirFatura={(f) => setFaturaOverlayId(f.id)} onEnviarEmailLaudo={enviarLaudosPorEmailRobo} />}
      {tab === 'robo' && <RoboAuditoriaPainel state={state} onState={setState} onAbrirFatura={(f) => setFaturaOverlayId(f.id)} onAbrirConsolidado={(transportadora, fats) => irParaFaturasComFiltro({ filtro: transportadora, selecionarIds: fats.map((f) => f.id), acaoAuto: 'laudo-transportador-lote' })} onEnviarEmail={enviarLaudosPorEmailRobo} resultadosEmail={resultadosEmailRobo} onLimparResultadosEmail={() => setResultadosEmailRobo([])} />}
      {tab === 'dashboard' && <Dashboard state={state} />}
      {tab === 'diagnostico' && <DiagnosticoFaturasPainel state={state} onState={setState} onAbrirFatura={(f) => setFaturaOverlayId(f.id)} onAbrirFaturas={(ids) => setRecorteFaturas({ ids: new Set(ids), chave: Date.now() })} onImportarSap={() => setImportSapAberto(true)} versaoImportSap={versaoImportSap} liberarEmLote={(faturas, resposta, aoProgredir) => liberarFaturasEmLote({ state, faturas, respostaAuditor: resposta, sessao: carregarSessao(), aoProgredir })} conferirCobranca={conferirCobrancaAMaiorLote} />}
      {tab === 'painel' && (
        <PainelAcompanhamento
          state={state}
          onIrParaFaturas={irParaFaturasComFiltro}
          janelaDias={painelJanelaDias} setJanelaDias={setPainelJanelaDias}
          auditorFiltro={painelAuditorFiltro} setAuditorFiltro={setPainelAuditorFiltro}
          statusFiltro={painelStatusFiltro} setStatusFiltro={setPainelStatusFiltro}
          pagamentoFiltro={painelPagamentoFiltro} setPagamentoFiltro={setPainelPagamentoFiltro}
          transportadoraFiltro={painelTransportadoraFiltro} setTransportadoraFiltro={setPainelTransportadoraFiltro}
          dataInicio={painelDataInicio} setDataInicio={setPainelDataInicio}
          dataFim={painelDataFim} setDataFim={setPainelDataFim}
          somenteAbertas={painelSomenteAbertas} setSomenteAbertas={setPainelSomenteAbertas}
          fornecedorFiltro={painelFornecedorFiltro} setFornecedorFiltro={setPainelFornecedorFiltro}
        />
      )}
      {tab === 'faturas' && <Faturas key={filtrosIniciaisFaturas?.chave || 'faturas'} state={state} onState={setState} modo="faturas" onMudarPagina={onMudarPagina} onAbrirTransportadoras={onAbrirTransportadoras} filtrosIniciais={filtrosIniciaisFaturas} onTituloAba={onTituloAba} />}
      {tab === 'auditoria-cte' && <Faturas state={state} onState={setState} modo="auditoria-cte" onMudarPagina={onMudarPagina} onAbrirTransportadoras={onAbrirTransportadoras} onTituloAba={onTituloAba} />}
      {tab === 'aprovacao' && <AprovacaoGestao state={state} onState={setState} />}
      {tab === 'gestao' && <Gestao state={state} onState={setState} />}
      {tab === 'financeiro' && <Financeiro state={state} onState={setState} />}
      {importSapAberto && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 2950, overflow: 'auto', background: '#eef3f9', padding: 16 }}>
          <div className="panel-card" style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 10 }}>
            <span><strong>Importar SAP — pagamentos e partidas</strong> (o mesmo importador do Financeiro). ESC ou Fechar volta ao Diagnóstico, que reconfere as partidas.</span>
            <button type="button" className="btn-secondary" onClick={fecharImportSap}>Fechar e voltar ao Diagnóstico</button>
          </div>
          {state.modo === 'SUPABASE' && !financeiroExtrasProntos
            ? <div className="panel-card">Carregando dados da Central Financeira...</div>
            : <Financeiro state={state} onState={setState} somenteImportacao />}
        </div>
      )}
      {recorteFaturas && stateRecorte && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 2900, overflow: 'auto', background: '#eef3f9', padding: 16 }}>
          <div className="panel-card" style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 10 }}>
            <span><strong>Faturas do Diagnóstico</strong> — {stateRecorte.faturas.length} fatura(s) do recorte. Tudo o que fizer aqui vale para a fatura; ESC ou Fechar volta ao Diagnóstico.</span>
            <button type="button" className="btn-secondary" onClick={() => setRecorteFaturas(null)}>Fechar e voltar ao Diagnóstico</button>
          </div>
          <Faturas key={recorteFaturas.chave} state={stateRecorte} onState={onStateRecorte} modo="faturas" onMudarPagina={onMudarPagina} onAbrirTransportadoras={onAbrirTransportadoras} filtrosIniciais={{ chave: recorteFaturas.chave, visao: 'todas' }} />
        </div>
      )}
      {faturaOverlay && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 3000, overflow: 'auto', background: '#eef3f9', padding: 16 }}>
          <FaturaDetalhe state={state} fatura={faturaOverlay} onClose={() => setFaturaOverlayId(null)} onState={setState} />
        </div>
      )}
    </div>
  );
}
