import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import { processarCtesPorChave } from './auditoriaCteProcessamentoService';
import { fecharConfirmacaoSeResolvida } from './divergenciaPortalService';
import {
  OBSERVACAO_CTE_COMPLEMENTAR,
  TOLERANCIA_VALIDACAO_AUTOMATICA,
  cteComplementarSemPeso,
  ehColetaReversaCantu,
  tdaDoNomeRota,
} from '../utils/regrasCorrigidasAuditoria';

// Validacao automatica de devolutivas: para cada CT-e em que a transportadora respondeu
// "Nao concordo" e a auditoria ainda nao decidiu, recalcula com as regras corrigidas
// (canal marketplace -> B2C, coleta reversa pela cidade de coleta, TDA no nome da rota,
// ICMS sem 18% no mesmo municipio, CT-e complementar) e, se o valor novo bate com o cobrado
// (tolerancia R$ 0,05), aceita a devolutiva. Nada e gravado sem confirmacao (analisar x gravar).

export const USUARIO_VALIDACAO_AUTOMATICA = 'Validação automática';
const TAMANHO_LOTE_CALCULO = 80;
const TAMANHO_LOTE_CONSULTA = 150;

const num = (valor) => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};
const soDigitos = (valor) => String(valor ?? '').replace(/\D/g, '');
const dinheiro = (valor) => `R$ ${num(valor).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
const centavos = (valor) => Math.round(num(valor) * 100) / 100;
const fatiar = (lista, tamanho) => {
  const blocos = [];
  for (let i = 0; i < lista.length; i += tamanho) blocos.push(lista.slice(i, i + tamanho));
  return blocos;
};

export const faturaJaPaga = (fatura) => String(fatura?.status || '').toUpperCase().startsWith('PAGA');

async function carregarDivergenciasPendentes({ client, faturaId, transportadora }) {
  const linhas = [];
  for (let inicio = 0; ; inicio += 1000) {
    let consulta = client
      .from('fatura_cte_divergencias')
      .select('*')
      .eq('resposta', 'NAO_CONCORDO')
      .or('status_validacao.eq.PENDENTE,status_validacao.is.null')
      .order('id', { ascending: true })
      .range(inicio, inicio + 999);
    if (faturaId) consulta = consulta.eq('fatura_id', faturaId);
    if (transportadora) consulta = consulta.eq('transportadora', transportadora);
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await consulta;
    if (error) throw new Error(`Erro ao ler divergências pendentes: ${error.message}`);
    linhas.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return linhas;
}

async function carregarFaturas(client, ids = []) {
  const mapa = new Map();
  for (const lote of fatiar([...new Set(ids)], TAMANHO_LOTE_CONSULTA)) {
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await client.from('faturas').select('id, numero_fatura, transportadora, status').in('id', lote);
    if (error) throw new Error(`Erro ao ler faturas: ${error.message}`);
    (data || []).forEach((fatura) => mapa.set(fatura.id, fatura));
  }
  return mapa;
}

function indexarRegistros(registros = []) {
  const indice = new Map();
  const guardar = (chave, registro) => {
    if (!chave) return;
    if (!indice.has(chave)) indice.set(chave, []);
    indice.get(chave).push(registro);
  };
  registros.forEach((registro) => {
    guardar(soDigitos(registro.chave_cte), registro);
    guardar(String(registro.numero_cte || ''), registro);
  });
  return indice;
}

function escolherRegistro(indice, linha) {
  const candidatos = indice.get(String(linha.chave)) || [];
  if (candidatos.length <= 1) return candidatos[0] || null;
  // Mesmo numero de CT-e em transportadoras diferentes: fica o de valor mais proximo do cobrado.
  return [...candidatos].sort((a, b) => Math.abs(num(a.valor_cte) - num(linha.valor_cobrado)) - Math.abs(num(b.valor_cte) - num(linha.valor_cobrado)))[0];
}

// Quais regras corrigidas pesaram no recalculo (para a observacao e o laudo).
export function regrasAplicadasNoRecalculo(registro = {}) {
  const det = registro.detalhes_calculo || {};
  const regras = [];
  const marketplace = det.regras_corrigidas?.canal_marketplace;
  if (marketplace) {
    regras.push(`Canal corrigido para B2C (${marketplace.canal_original || 'marketplace'})${marketplace.canal_anterior ? `, estava ${marketplace.canal_anterior}` : ''}`);
  }
  if (det.calculo_devolucao_invertida && ehColetaReversaCantu(registro)) {
    regras.push(`Coleta reversa: rota pela cidade de coleta (${registro.cidade_origem || 'origem'}) e não pelo CD de destino`);
  }
  const tdaRota = tdaDoNomeRota(det.rota_nome);
  if (tdaRota > 0 && num(det.taxas?.tda) > 0) regras.push(`TDA ${dinheiro(det.taxas.tda)} da rota "${det.rota_nome}" aplicada`);
  if (det.origem_aliquota_icms === 'mesmo_municipio_generalidade') {
    regras.push(`ICMS ${num(det.aliquota_icms)}% da generalidade (mesmo município, sem 18%)`);
  }
  return regras;
}

function decidirLinha(linha, registro) {
  const valorCobrado = centavos(linha.valor_cobrado ?? registro?.valor_cte);
  const base = { linha, valorCobrado, valorCalculado: null, diferencaRestante: null, regras: [] };
  if (!registro) {
    return { ...base, decisao: 'SEM_CALCULO', observacao: 'Validação automática: CT-e não encontrado na base para recalcular; análise manual.' };
  }
  if (cteComplementarSemPeso(registro)) {
    return { ...base, decisao: 'COMPLEMENTAR', observacao: OBSERVACAO_CTE_COMPLEMENTAR };
  }
  if (registro.status_calculo !== 'CALCULADO') {
    return {
      ...base,
      decisao: 'SEM_CALCULO',
      observacao: `Validação automática: sem cálculo pela tabela (${registro.motivo_sem_calculo || registro.status_calculo}); análise manual.`,
    };
  }
  const valorCalculado = centavos(registro.valor_calculado);
  const diferenca = centavos(valorCobrado - valorCalculado);
  const regras = regrasAplicadasNoRecalculo(registro);
  const canalTabela = registro.canal || 'canal do CT-e';
  const prefixo = regras.length ? `${regras.join('; ')}; ` : '';
  if (valorCalculado > 0 && Math.abs(diferenca) <= TOLERANCIA_VALIDACAO_AUTOMATICA) {
    return {
      ...base,
      valorCalculado,
      diferencaRestante: diferenca,
      regras,
      decisao: 'ACEITO',
      observacao: `${prefixo}${regras.length ? 'r' : 'R'}ecalculado pela tabela ${canalTabela} (${dinheiro(valorCalculado)}) confere com o cobrado (${dinheiro(valorCobrado)}).`,
    };
  }
  return {
    ...base,
    valorCalculado,
    diferencaRestante: diferenca,
    regras,
    decisao: 'PENDENTE',
    observacao: `Validação automática: ${prefixo}recalculado ${dinheiro(valorCalculado)} pela tabela ${canalTabela}, cobrado ${dinheiro(valorCobrado)}; diferença restante ${dinheiro(diferenca)}. Análise manual.`,
  };
}

export function resumirAnalise(itens = [], pagas = []) {
  const por = (decisao) => itens.filter((item) => item.decisao === decisao);
  const soma = (lista, campo) => centavos(lista.reduce((acc, item) => acc + num(item[campo]), 0));
  const aceitos = por('ACEITO');
  const pendentes = itens.filter((item) => item.decisao !== 'ACEITO');
  return {
    total: itens.length,
    aceitos: aceitos.length,
    pendentes: pendentes.length,
    complementares: por('COMPLEMENTAR').length,
    semCalculo: por('SEM_CALCULO').length,
    comDiferenca: por('PENDENTE').length,
    valorAceito: soma(aceitos, 'valorCobrado'),
    valorPendente: soma(pendentes, 'valorCobrado'),
    diferencaPendente: centavos(por('PENDENTE').reduce((acc, item) => acc + num(item.diferencaRestante), 0)),
    faturas: new Set(itens.map((item) => item.linha.fatura_id)).size,
    pagas: pagas.length,
  };
}

// Passo 1 (nao grava nada): recalcula e devolve o que seria feito.
export async function analisarDevolutivasAutomaticamente({ faturaId = '', transportadora = '', onProgress } = {}) {
  if (!isSupabaseConfigured()) throw new Error('Supabase não configurado.');
  if (!faturaId && !transportadora) throw new Error('Informe a fatura ou a transportadora.');
  const client = getSupabaseClient();
  onProgress?.({ etapa: 'lendo_divergencias' });
  const linhas = await carregarDivergenciasPendentes({ client, faturaId, transportadora });
  const faturas = await carregarFaturas(client, linhas.map((linha) => linha.fatura_id));

  // Faturas PAGAS nao sao tocadas: so listadas para conferencia manual.
  const pagas = [];
  const alvo = [];
  linhas.forEach((linha) => {
    const fatura = faturas.get(linha.fatura_id) || null;
    if (faturaJaPaga(fatura)) pagas.push({ linha, fatura });
    else alvo.push({ linha, fatura });
  });

  const chaves = [...new Set(alvo.map(({ linha }) => String(linha.chave)).filter(Boolean))];
  const registros = [];
  const blocos = fatiar(chaves, TAMANHO_LOTE_CALCULO);
  for (let i = 0; i < blocos.length; i += 1) {
    onProgress?.({ etapa: 'recalculando', feitos: i * TAMANHO_LOTE_CALCULO, total: chaves.length });
    // eslint-disable-next-line no-await-in-loop
    const resultado = await processarCtesPorChave(blocos[i], undefined, { ignorarCubagem: true });
    registros.push(...(resultado?.registros || []));
  }
  onProgress?.({ etapa: 'recalculando', feitos: chaves.length, total: chaves.length });

  const indice = indexarRegistros(registros);
  const itens = alvo.map(({ linha, fatura }) => ({ ...decidirLinha(linha, escolherRegistro(indice, linha)), fatura }));
  return { itens, pagas, resumo: resumirAnalise(itens, pagas) };
}

// Passo 2: grava depois da confirmacao do usuario.
export async function gravarValidacaoAutomatica({ analise, usuarioNome = '', onProgress } = {}) {
  if (!analise?.itens?.length) return { aceitos: 0, observacoes: 0, faturasAprovadas: 0, erros: [] };
  const client = getSupabaseClient();
  const agora = new Date().toISOString();
  const erros = [];
  let aceitos = 0;
  let observacoes = 0;
  const faturasComAceite = new Map();

  for (let i = 0; i < analise.itens.length; i += 1) {
    const item = analise.itens[i];
    if (i % 25 === 0) onProgress?.({ etapa: 'gravando', feitos: i, total: analise.itens.length });
    const aceitar = item.decisao === 'ACEITO';
    const atualizacao = aceitar
      ? { status_validacao: 'ACEITO', validado_por: USUARIO_VALIDACAO_AUTOMATICA, validado_em: agora, observacao_validacao: item.observacao }
      : { observacao_validacao: item.observacao };
    // Protecao contra corrida: so mexe em quem continua pendente.
    // eslint-disable-next-line no-await-in-loop
    const { error } = await client
      .from('fatura_cte_divergencias')
      .update(atualizacao)
      .eq('id', item.linha.id)
      .or('status_validacao.eq.PENDENTE,status_validacao.is.null');
    if (error) {
      erros.push(`CT-e ${item.linha.numero_cte || item.linha.chave}: ${error.message}`);
      continue;
    }
    if (aceitar) {
      aceitos += 1;
      const lista = faturasComAceite.get(item.linha.fatura_id) || [];
      lista.push(item);
      faturasComAceite.set(item.linha.fatura_id, lista);
    } else {
      observacoes += 1;
    }
  }

  let faturasAprovadas = 0;
  for (const [faturaId, lista] of faturasComAceite) {
    // eslint-disable-next-line no-await-in-loop
    await client.from('auditoria_fatura_historico').insert({
      fatura_id: faturaId,
      created_at: agora,
      acao: 'VALIDACAO_AUTOMATICA_DEVOLUTIVAS',
      descricao: `Validação automática aceitou ${lista.length} devolutiva(s) da transportadora após recálculo com as regras corrigidas (total cobrado ${dinheiro(lista.reduce((acc, item) => acc + num(item.valorCobrado), 0))}). Executada por ${usuarioNome || 'usuário não identificado'}.`,
      usuario_nome: usuarioNome || USUARIO_VALIDACAO_AUTOMATICA,
    });
    // Se todas as divergencias da fatura ficaram aceitas, a confirmacao passa a APROVADO (fatura apta a liberar).
    // eslint-disable-next-line no-await-in-loop
    const novoStatus = await fecharConfirmacaoSeResolvida(client, faturaId, USUARIO_VALIDACAO_AUTOMATICA);
    if (novoStatus === 'APROVADO') faturasAprovadas += 1;
  }
  onProgress?.({ etapa: 'gravando', feitos: analise.itens.length, total: analise.itens.length });
  return { aceitos, observacoes, faturasAprovadas, erros };
}
