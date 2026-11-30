// Importacao do relatorio de partidas do SAP (Fiori "Exportacao SAPUI5" ou FBL1N do SAP GUI), usada
// pela tela (Financeiro > Pagamentos / Central de importacoes) e pelo robo de partidas (scripts/robo-partidas).
// Mesmo codigo nos dois: conciliacao das faturas (pagamento, partida, lancada no financeiro, estorno,
// atribuicao), fila de vinculo manual e partidas de CT-e da provisao.
//
// rows: linhas da planilha (sheet_to_json). stateAtual: { faturas, pagamentos }. Devolve null quando o
// arquivo nao e relatorio SAP (a tela segue para o layout simples de comprovantes).
import { conciliarPagamentosSap, pareceRelatorioPagamentosSap } from '../utils/auditoriaFretesDomain';
import { extrairLancamentosCteSap } from '../utils/lancamentosCteSap';
import { contasDoRelatorioFbl1n, converterFbl1nParaSapui5, deParaDoSapui5, pareceRelatorioFbl1n } from '../utils/sapFbl1n';
import { salvarLancamentosCteSap } from './lancamentosCteSapService';
import { carregarDeParaFornecedoresSap, salvarDeParaFornecedoresSap } from './fornecedoresSapService';
import { carregarGruposRaizTransportadora, carregarRaizesAdicionaisPorTransportadora, carregarRaizesTransportadoras } from './transportadoraCnpjsService';
import {
  atualizarStatusFaturasPagasEmLote,
  gravarAtribuicaoSapFaturas,
  marcarFaturasLancadasFinanceiroEmLote,
  marcarSapSemVinculoResolvidas,
  registrarEstornosSapFaturas,
  salvarPagamentosFinanceirosEmLote,
  salvarSapSemVinculo,
} from './auditoriaFretesService';

const semAndamento = () => Promise.resolve();

export function ehRelatorioSap(headers = []) {
  return pareceRelatorioFbl1n(headers) || pareceRelatorioPagamentosSap(headers);
}

export async function importarRelatorioSap({ rows: linhasArquivo = [], arquivo = '', stateAtual = {}, usuario = '', avancar = semAndamento, sub = () => undefined } = {}) {
  let rows = linhasArquivo;
  let headers = rows.length ? Object.keys(rows[0]) : [];
  // FBL1N (SAP GUI, robo): mesmas partidas do relatorio do Fiori, sem CNPJ. Vira o formato do Fiori
  // com o CNPJ achado pela Conta (codigo do fornecedor) e segue o mesmo caminho.
  let fbl1n = null;
  if (pareceRelatorioFbl1n(headers)) {
    await avancar('Relatório FBL1N: buscando o CNPJ de cada fornecedor (Conta)', 4);
    const dePara = await carregarDeParaFornecedoresSap(contasDoRelatorioFbl1n(rows));
    const convertido = converterFbl1nParaSapui5(rows, dePara);
    if (convertido.semDataLancamento) {
      throw new Error(`${arquivo}: a FBL1N veio sem a coluna "Data de lançamento". Inclua a coluna no layout (Ctrl+F8) e exporte de novo — sem ela as partidas de CT-e ficariam sem data na provisão.`);
    }
    rows = convertido.linhas;
    headers = rows.length ? Object.keys(rows[0]) : [];
    fbl1n = {
      contasSemCnpj: [...convertido.contasSemCnpj.keys()],
      linhasSemCnpj: [...convertido.contasSemCnpj.values()].reduce((a, b) => a + b, 0),
    };
  } else if (pareceRelatorioPagamentosSap(headers)) {
    // O relatorio do Fiori traz conta e CNPJ juntos: alimenta o de-para usado na FBL1N.
    try { await salvarDeParaFornecedoresSap(deParaDoSapui5(rows), 'SAPUI5'); } catch (error) { console.warn('[De-para SAP]', error?.message || error); }
  }

  if (pareceRelatorioPagamentosSap(headers)) {
    // Relatorio SAP: cobre a empresa inteira (dezenas de milhares de
    // linhas), so persistimos e mudamos status das faturas que casaram.
    // Chaves: nome da transportadora (cadastro) e raiz do CNPJ (8 digitos) -> raizes do mesmo grupo.
    await avancar(`Carregando o cadastro de transportadoras (${rows.length.toLocaleString('pt-BR')} linhas lidas)`, 8);
    const raizesAdicionais = await carregarRaizesAdicionaisPorTransportadora();
    try {
      (await carregarGruposRaizTransportadora()).forEach((raizes, raiz) => raizesAdicionais.set(raiz, raizes));
    } catch (error) {
      console.warn('[Pagamentos SAP] grupos de raiz nao carregados', error?.message || error);
    }
    // Raizes de transportadora (cadastro + CNPJs adicionais + faturas): o relatorio traz todos os
    // fornecedores da empresa; partida de CT-e e fila de vinculo manual so recebem transportadora.
    let raizesTransportadoras = null;
    try {
      raizesTransportadoras = await carregarRaizesTransportadoras();
      (stateAtual.faturas || []).forEach((f) => {
        const d = String(f.cnpj_transportadora || '').replace(/\D/g, '');
        if (d.length > 8) raizesTransportadoras.add(d.padStart(14, '0').slice(0, 8));
      });
    } catch (error) {
      console.warn('[Pagamentos SAP] raizes das transportadoras nao carregadas; grava sem o filtro', error?.message || error);
      raizesTransportadoras = null;
    }
    const ehTransportadora = (cnpj) => {
      if (!raizesTransportadoras?.size) return true;
      const d = String(cnpj || '').replace(/\D/g, '');
      return d.length > 8 && raizesTransportadoras.has(d.padStart(14, '0').slice(0, 8));
    };
    await avancar(`Conciliando ${rows.length.toLocaleString('pt-BR')} linhas com as faturas`, 15);
    const conciliados = conciliarPagamentosSap(stateAtual.faturas, rows, raizesAdicionais);
    await avancar('Avaliando estornos do SAP', 28);
    const estornosAvaliados = await registrarEstornosSapFaturas(rows, stateAtual.faturas, usuario || 'Importação SAP/HANA');
    const matched = conciliados.filter((item) => item.fatura_id);
    const compensados = matched.filter((item) => item.resultado === 'PAGO' || item.resultado === 'DIVERGENTE');
    const partidas = matched.filter((item) => item.resultado === 'PARTIDA_LANCADA');
    const lancadasFinanceiro = matched.filter((item) => item.resultado === 'LANCADA_FINANCEIRO');
    const cnpjDivergente = conciliados.filter((item) => item.resultado === 'CNPJ_DIVERGENTE').length;
    const ambiguos = conciliados.filter((item) => item.resultado === 'AMBIGUO').length;
    const naoLocalizados = conciliados.length - matched.length - cnpjDivergente - ambiguos;

    // Linhas que nao casaram sozinhas mas o auditor pode vincular a mao:
    // numero de fatura existente (CNPJ divergente / ambiguo) ou valor igual ao de uma fatura em aberto.
    const STATUS_FECHADOS = new Set(['PAGA', 'PAGA_COM_DESCONTO', 'PAGA_COM_DIVERGENCIA', 'CANCELADA', 'SUBSTITUIDA']);
    const valoresEmAberto = new Set((stateAtual.faturas || []).filter((f) => !STATUS_FECHADOS.has(f.status)).map((f) => Math.round(Number(f.valor_fatura || 0) * 100)));
    // Linha de CT-e (referencia "numero-serie") nao e fatura: vai para as partidas de CT-e, nunca para a fila
  // manual (antes, CT-e com valor igual ao de alguma fatura em aberto entrava na fila por coincidencia).
  const ehReferenciaDeCte = (item) => /^0*\d+-0*\d+$/.test(String(item.numero_fatura || '').trim());
  const paraVincular = conciliados.filter((item) => !item.fatura_id && ehTransportadora(item.cnpj) && !(item.resultado === 'NAO_LOCALIZADO' && ehReferenciaDeCte(item)) && (
      item.resultado === 'CNPJ_DIVERGENTE' || item.resultado === 'AMBIGUO'
      || (item.resultado === 'NAO_LOCALIZADO' && valoresEmAberto.has(Math.round(Number(item.valor_pago || 0) * 100)))
    ));
    await avancar(`Guardando ${paraVincular.length.toLocaleString('pt-BR')} linhas para vínculo manual`, 36);
    const guardadas = await salvarSapSemVinculo(paraVincular);
    // Linhas que antes ficaram sem vinculo e agora casaram (ex.: CNPJ adicional cadastrado depois) saem da fila manual.
    await marcarSapSemVinculoResolvidas(matched);
    // Lancamentos de CT-e (MIRO "numero-serie") do mesmo relatorio: base da provisao por competencia.
    const lancamentosCteTodos = extrairLancamentosCteSap(rows, arquivo);
    const lancamentosCte = lancamentosCteTodos.filter((l) => ehTransportadora(l.cnpj_emitente));
    const lancamentosCteOutrosFornecedores = lancamentosCteTodos.length - lancamentosCte.length;
    let resultadoCtes = { enviadas: 0 };
    try {
      resultadoCtes = await salvarLancamentosCteSap(lancamentosCte, sub('Gravando lançamentos de CT-e', 42, 58));
    } catch (error) {
      resultadoCtes = { enviadas: 0, erro: error.message || String(error) };
    }

    const salvos = await salvarPagamentosFinanceirosEmLote(matched, sub('Salvando pagamentos conciliados', 58, 72));
    // Baixa/lancamento a partir do historico consolidado das faturas tocadas
    // (arquivo + banco), pra valer a ultima partida por data e nao so o arquivo.
    const compensadosConsolidados = salvos.filter((item) => item.resultado === 'PAGO' || item.resultado === 'DIVERGENTE');
    const lancadosConsolidados = salvos.filter((item) => item.resultado === 'PARTIDA_LANCADA' || item.resultado === 'LANCADA_FINANCEIRO');
    let next = await atualizarStatusFaturasPagasEmLote(
      { ...stateAtual, pagamentos: [...salvos.slice(0, 500), ...(stateAtual.pagamentos || [])] },
      compensadosConsolidados,
      usuario || 'Usuario local',
      sub('Atualizando o status das faturas pagas', 72, 86),
    );
    // Partida lancada sem compensacao ainda (statusComp=2) tambem precisa
    // aparecer marcada na fatura - senao fica invisivel fora da tabela de
    // pagamentos, mesmo ja tendo um lancamento contabil aberto no financeiro.
    next = await marcarFaturasLancadasFinanceiroEmLote(
      next,
      lancadosConsolidados,
      sub('Marcando as faturas lançadas no financeiro', 86, 94),
    );
    await avancar('Gravando atribuições do SAP (cessão/boleto)', 96);
    // "Atribuição" do SAP na fatura ("Cessão" = antecipacao: sai de boletos e vai para o card de antecipacao).
    const atribuicoes = await gravarAtribuicaoSapFaturas(matched, next.faturas);
    if (atribuicoes.size) {
      next = { ...next, faturas: next.faturas.map((f) => (atribuicoes.has(String(f.id)) ? { ...f, atribuicao_sap: atribuicoes.get(String(f.id)) } : f)) };
    }
    if (estornosAvaliados.size) {
      next = { ...next, faturas: next.faturas.map((f) => {
        const e = estornosAvaliados.get(f.id);
        if (!e || !['ESTORNADA_SEM_RELANÇAMENTO', 'RELANÇADA'].includes(e.status)) return f;
        return { ...f, sap_estorno_status: e.status, sap_lancamento_original: e.lancamento_original?.documento || null, sap_documento_estorno: e.documento_estorno || null, sap_data_estorno: e.data_estorno || null, sap_motivo_estorno: e.motivo || null, sap_relancamento: e.relancamento?.documento || null };
      }) };
    }
    return {
      next,
      resumo: {
        totalLinhas: conciliados.length, pagas: compensados.length, partidasLancadas: partidas.length,
        lancadasFinanceiro: lancadasFinanceiro.length, naoLocalizados, ambiguos, cnpjDivergente, paraVincular: guardadas.salvas || 0,
        lancamentosCte: resultadoCtes.enviadas || 0, erroLancamentosCte: resultadoCtes.erro || '',
        estornosAvaliados: estornosAvaliados.size,
        lancamentosCteOutrosFornecedores,
        formato: fbl1n ? 'FBL1N' : 'SAPUI5',
        contasSemCnpj: fbl1n?.contasSemCnpj || [],
        linhasSemCnpj: fbl1n?.linhasSemCnpj || 0,
      },
    };
  }
  return null;
}
