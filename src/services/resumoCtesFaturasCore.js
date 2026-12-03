// Nucleo do resumo "CT-es da fatura x partida no SAP" (Diagnostico, tela da fatura, robo e portal de
// antecipacao). Sem dependencia do supabaseClient do navegador: recebe o `client` (anon no app,
// service_role no servidor) e o carregador dos grupos de raiz de CNPJ injetados.
// Imports com extensao: este modulo tambem roda nas funcoes serverless (api/).
import { identificacaoSapDoCte, resumirCtesFatura } from '../utils/diagnosticoFaturas.js';
import { casarLancamentoPeloGrupo, chaveCasamentoCte, situacaoLancamentoCte } from '../utils/lancamentosCteSap.js';
import { ehLinhaNfse } from '../utils/nfseFatura.js';
import { obterRaizCnpj } from '../utils/cnpj.js';

const PAGINA = 1000;
const LOTE_FATURAS = 40;
const LOTE_NUMEROS = 200;
export const COLUNAS_DETALHE = 'id,fatura_id,chave_cte,numero_cte,serie_cte,cnpj_emissor,cnpj_transportadora,valor_frete,excluido_da_versao';
export const COLUNAS_LANCAMENTO = 'id,cnpj_emitente,numero_cte,serie_cte,lancamento_contabil,data_lancamento,montante,documento_compensacao,data_compensacao,empresa,codigo_fornecedor,fornecedor,arquivo_origem';

export async function paginarPorId(montar) {
  const todos = [];
  let ultimo = null;
  for (;;) {
    let q = montar().order('id').limit(PAGINA);
    if (ultimo) q = q.gt('id', ultimo);
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await q;
    if (error) throw error;
    todos.push(...(data || []));
    if ((data || []).length < PAGINA) return todos;
    ultimo = data[data.length - 1].id;
  }
}

// Roda fn em todos os itens, ate "limite" ao mesmo tempo, devolvendo os resultados na ordem. A espera
// destas telas e quase toda de rede: consultas uma apos a outra deixavam os cards lentos.
const LIMITE_PARALELO = 4;
export async function emParalelo(itens, fn, limite = LIMITE_PARALELO) {
  const resultados = new Array(itens.length);
  let proximo = 0;
  const trabalhador = async () => {
    while (proximo < itens.length) {
      const i = proximo;
      proximo += 1;
      // eslint-disable-next-line no-await-in-loop
      resultados[i] = await fn(itens[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, trabalhador));
  return resultados;
}

export async function buscarEmLotes(numeros, montar) {
  const lista = [...numeros];
  const lotes = [];
  for (let i = 0; i < lista.length; i += LOTE_NUMEROS) lotes.push(lista.slice(i, i + LOTE_NUMEROS));
  return (await emParalelo(lotes, (lote) => paginarPorId(() => montar(lote)))).flat();
}

export async function carregarDetalhes(client, faturaIds) {
  const lotes = [];
  for (let i = 0; i < faturaIds.length; i += LOTE_FATURAS) lotes.push(faturaIds.slice(i, i + LOTE_FATURAS));
  const partes = await emParalelo(lotes, (lote) => paginarPorId(() => client.from('fatura_detalhes').select(COLUNAS_DETALHE).in('fatura_id', lote)));
  return partes.flat();
}

// Lancamentos SAP por chave de casamento (cnpj|numero|serie). gruposRaiz: () => Promise<Map(raiz -> raizes do grupo)>,
// so chamado quando algum CT-e nao achou partida no proprio CNPJ.
export async function carregarLancamentos(client, detalhes, gruposRaiz) {
  const ctes = [];
  const numerosPorCnpj = new Map();
  detalhes.forEach((item) => {
    if (item.excluido_da_versao === true || ehLinhaNfse(item)) return;
    const id = identificacaoSapDoCte(item);
    if (!id.cnpj || id.numero === '0') return;
    ctes.push({ ...id, valor: Number(item.valor_frete || 0) });
    if (!numerosPorCnpj.has(id.cnpj)) numerosPorCnpj.set(id.cnpj, new Set());
    numerosPorCnpj.get(id.cnpj).add(id.numero);
  });
  const porChave = new Map();
  const porCnpj = await emParalelo([...numerosPorCnpj], ([cnpj, numeros]) => buscarEmLotes(numeros, (lote) => client.from('ctes_lancamentos_sap').select(COLUNAS_LANCAMENTO).eq('cnpj_emitente', cnpj).in('numero_cte', lote)));
  porCnpj.flat().forEach((l) => {
    const k = chaveCasamentoCte({ cnpj: l.cnpj_emitente, numero: l.numero_cte, serie: l.serie_cte });
    porChave.set(k, [...(porChave.get(k) || []), l]);
  });

  // Sem lancamento no CNPJ do CT-e: procura nas outras empresas/filiais do grupo da transportadora.
  const faltam = ctes.filter((c) => !porChave.has(chaveCasamentoCte(c)));
  if (!faltam.length) return porChave;
  const grupos = (gruposRaiz ? await gruposRaiz() : null) || new Map();
  const numerosPorRaiz = new Map();
  faltam.forEach((c) => {
    const raiz = c.cnpj.slice(0, 8);
    new Set([raiz, ...(grupos.get(raiz) || [])]).forEach((r) => {
      if (!numerosPorRaiz.has(r)) numerosPorRaiz.set(r, new Set());
      numerosPorRaiz.get(r).add(c.numero);
    });
  });
  const porRaizNumero = new Map();
  const entradasRaiz = [...numerosPorRaiz];
  const porRaiz = await emParalelo(entradasRaiz, ([raiz, numeros]) => buscarEmLotes(numeros, (lote) => client.from('ctes_lancamentos_sap').select(COLUNAS_LANCAMENTO).like('cnpj_emitente', `${raiz}%`).in('numero_cte', lote)));
  porRaiz.forEach((linhas, idx) => {
    const raiz = entradasRaiz[idx][0];
    linhas.forEach((l) => {
      const k = `${raiz}|${Number(l.numero_cte)}`;
      porRaizNumero.set(k, [...(porRaizNumero.get(k) || []), l]);
    });
  });
  faltam.forEach((c) => {
    const raiz = c.cnpj.slice(0, 8);
    const candidatas = [...new Set([raiz, ...(grupos.get(raiz) || [])])].flatMap((r) => porRaizNumero.get(`${r}|${Number(c.numero)}`) || []);
    const casadas = casarLancamentoPeloGrupo(c, candidatas);
    if (casadas.length) porChave.set(chaveCasamentoCte(c), casadas);
  });
  return porChave;
}

// Resumo de CT-es x partida no SAP de um lote de faturas: Map(faturaId -> resumo).
// carregarCompras: (client, detalhes) => Promise<Map|null> (Compras do Diagnostico); null/ausente = nao verifica.
export async function carregarResumoCtesFaturasCore({ client, faturaIds = [], gruposRaiz, carregarCompras = null }) {
  if (!client || !faturaIds.length) return new Map();
  const detalhes = await carregarDetalhes(client, faturaIds);
  const [lancamentos, compras] = await Promise.all([
    carregarLancamentos(client, detalhes, gruposRaiz),
    carregarCompras ? carregarCompras(client, detalhes) : Promise.resolve(null),
  ]);
  const porFatura = new Map(faturaIds.map((id) => [String(id), []]));
  detalhes.forEach((d) => porFatura.get(String(d.fatura_id))?.push(d));
  return new Map([...porFatura].map(([id, lista]) => [id, resumirCtesFatura(lista, lancamentos, compras)]));
}

// Situacao da partida de cada linha: Map(detalheId -> { situacao: COM_PARTIDA|SEM_PARTIDA|ESTORNADO|NFSE, ... }).
export function situacoesPartida(detalhes, lancamentos) {
  return new Map(detalhes.map((item) => {
    if (ehLinhaNfse(item)) return [item.id, { situacao: 'NFSE' }];
    const sit = situacaoLancamentoCte(lancamentos.get(chaveCasamentoCte(identificacaoSapDoCte(item))) || []);
    if (sit.lancado) return [item.id, { situacao: 'COM_PARTIDA', lancamento_contabil: sit.lancamento_contabil, data_lancamento: sit.data_lancamento }];
    return [item.id, { situacao: sit.estornado ? 'ESTORNADO' : 'SEM_PARTIDA' }];
  }));
}

export async function carregarPartidasCtesCore({ client, detalhes = [], gruposRaiz }) {
  if (!client || !detalhes.length) return new Map();
  return situacoesPartida(detalhes, await carregarLancamentos(client, detalhes, gruposRaiz));
}

// ---- Grupos de raiz de CNPJ por transportadora (principal, origens e CNPJs adicionais ativos) ----
const raizUtil = (valor) => {
  const raiz = obterRaizCnpj(valor);
  return /^\d{8}$/.test(raiz) && !/^0+$/.test(raiz) ? raiz : '';
};

// Map(transportadoraId -> Set(raizes)) a partir das tres listas do cadastro.
export function raizesPorTransportadora({ transportadoras = [], origens = [], adicionais = [] } = {}) {
  const porId = new Map();
  const adicionar = (id, valor) => {
    const raiz = raizUtil(valor);
    if (!id || !raiz) return;
    const k = String(id);
    if (!porId.has(k)) porId.set(k, new Set());
    porId.get(k).add(raiz);
  };
  transportadoras.forEach((t) => adicionar(t.id, t.cnpj_raiz || t.cnpj));
  origens.forEach((o) => adicionar(o.transportadora_id, o.cnpj_raiz || o.cnpj));
  adicionais.forEach((a) => adicionar(a.transportadora_id, a.cnpj_raiz));
  return porId;
}

// Raiz -> todas as raizes da MESMA transportadora.
export function montarGruposRaiz(listas) {
  const grupos = new Map();
  raizesPorTransportadora(listas).forEach((raizes) => {
    raizes.forEach((raiz) => {
      grupos.set(raiz, Array.from(new Set([...(grupos.get(raiz) || []), ...raizes])));
    });
  });
  return grupos;
}

export async function carregarListasCadastroRaiz(client) {
  const [transportadoras, origens, adicionais] = await Promise.all([
    client.from('transportadoras').select('id,cnpj,cnpj_raiz').limit(20000),
    client.from('origens').select('transportadora_id,cnpj,cnpj_raiz').limit(50000),
    client.from('transportadora_cnpjs').select('transportadora_id,cnpj_raiz').eq('ativo', true).limit(20000),
  ]);
  const erro = transportadoras.error || origens.error || adicionais.error;
  if (erro) throw new Error(erro.message || 'Erro ao carregar raizes das transportadoras.');
  return { transportadoras: transportadoras.data || [], origens: origens.data || [], adicionais: adicionais.data || [] };
}

export async function carregarGruposRaizComClient(client) {
  return montarGruposRaiz(await carregarListasCadastroRaiz(client));
}
