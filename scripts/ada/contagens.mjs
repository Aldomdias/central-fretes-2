// Perguntas comuns de contagem de faturas, respondidas em codigo (sem modelo): entrada, vencimento, lancadas ou nao, em
// aberto, por transportadora. Palavra que sobra so e aceita se for nome de transportadora da lista; senao segue para o modelo.
import { faturaLancada, situacaoPagamento } from '../../src/utils/diagnosticoFaturas.js';
import { normalizar } from './conhecimento.mjs';

const VOCABULARIO = ['quantas', 'quantos', 'faturas', 'fatura', 'entraram', 'chegaram', 'importadas', 'vencem', 'vencendo', 'vencimento', 'vencidas', 'venceram', 'hoje', 'amanha', 'ontem', 'lancadas', 'lancada', 'abertas', 'aberto', 'pagas', 'ainda', 'sistema', 'proximos'];
const MUDAS = new Set('a as o os e de da do das dos em no na nos nas que com por para ja ainda esta estao foram foi sao ha tem temos existem me diga qual quais total numero sistema amd log sap ta tao vao ter pela pelo mostra mostre lista liste traga cada uma delas deles separado separadas agrupado agrupadas resumo valor valores seus tambem favor quero saber ver e'.split(' '));

function distancia(a, b) {
  let anterior = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i += 1) {
    const linha = [i];
    for (let j = 1; j <= b.length; j += 1) linha[j] = Math.min(anterior[j] + 1, linha[j - 1] + 1, anterior[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    anterior = linha;
  }
  return anterior[b.length];
}
// "lalncadas" -> "lancadas": corrige digitacao so em palavra longa e sem empate.
function corrigir(palavra) {
  if (palavra.length < 7 || VOCABULARIO.includes(palavra)) return palavra;
  const perto = VOCABULARIO.filter((v) => v.length >= 6 && v[0] === palavra[0] && distancia(palavra, v) <= 2);
  const menor = Math.min(...perto.map((v) => distancia(palavra, v)));
  const melhores = perto.filter((v) => distancia(palavra, v) === menor);
  return melhores.length === 1 ? melhores[0] : palavra;
}

const somarDia = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

const PLANILHA = /\b(planilha|excel|xlsx)\b/;
const gruposDe = (t) => [/\btransportador/.test(t) ? 'transportadora' : '', /\bauditor(a|as|es)?\b/.test(t) ? 'auditor_nome' : ''].filter(Boolean);

export function interpretarContagem(texto, agora = Date.now()) {
  const hoje = new Date(agora - 3 * 36e5).toISOString().slice(0, 10);
  let resto = ` ${(normalizar(texto).match(/[a-z0-9]+/g) || []).map(corrigir).join(' ')} `;
  const tirar = (re) => { const m = resto.match(re); if (m) resto = resto.replace(re, ' '); return m; };
  const pede = tirar(/ quant[ao]s /) || tirar(/ quais /) || / (?:mostr[ae]|list[ae]|traga) /.test(resto);
  if (!pede || !tirar(/ faturas /)) return null;
  const agrupar = gruposDe(resto);
  const planilha = PLANILHA.test(resto);
  while (tirar(/ (?:quant[ao]s|quais|faturas|transportador(?:a|as|es)?|auditor(?:a|as|es)?|planilha|excel|xlsx) /));
  const naoLancada = tirar(/ (?:nao|nem|sem) (?:(?:estao|esta|foram|foi|tem|ser|ha) )?(?:lancad[ao]s?|lancamento) /);
  const naoPaga = tirar(/ (?:nao|nem) (?:(?:estao|esta|foram|foi) )?pagas? /) || tirar(/ (?:em )?abert[ao]s? /);
  const lancada = !naoLancada && tirar(/ lancadas? /);
  const vencidas = tirar(/ (?:vencidas|venceram) /);
  const vence = vencidas || tirar(/ (?:vencem|vencendo|vencer|vencimento) /);
  const entrada = tirar(/ (?:entraram|entrou|chegaram|importadas) /);
  if (Boolean(vence) === Boolean(entrada)) return null;
  const prox = tirar(/ proximos (\d{1,2}) dias /);
  const dias = ['ontem', 'hoje', 'amanha'].filter((d) => tirar(new RegExp(` ${d} `)));
  const desloc = { ontem: -1, hoje: 0, amanha: 1 };
  let de; let ate;
  if (prox && !dias.length) { de = hoje; ate = somarDia(hoje, Number(prox[1])); } else if (dias.length) {
    // "ontem e amanha" teria um buraco no meio
    const n = dias.map((d) => desloc[d]);
    if (Math.max(...n) - Math.min(...n) + 1 !== n.length) return null;
    de = somarDia(hoje, Math.min(...n)); ate = somarDia(hoje, Math.max(...n));
  } else if (vencidas) { de = ''; ate = somarDia(hoje, -1); } else return null;
  if (entrada && (prox || dias.includes('amanha') || naoLancada || lancada || naoPaga)) return null;
  const nomes = resto.split(' ').filter((w) => w && !MUDAS.has(w));
  if (nomes.length > 3 || nomes.some((w) => /\d|^(nao|nem|sem|menos|exceto|fora|maior|menor|acima|abaixo)$/.test(w)) || (entrada && nomes.length)) return null;
  return { agrupar, planilha, nomes, campo: vence ? 'vencimento' : 'entrada', de, ate, lancamento: naoLancada ? 'nao' : lancada ? 'sim' : '', soAbertas: Boolean(naoPaga || naoLancada || vencidas) };
}

const CONTINUACAO = new Set([...MUDAS, ...'mostrar listar quais quantas quantos faturas fatura transportadora transportadoras transportador detalhe detalhar detalhado total totais soma quem isso essas esses auditor auditora auditores planilha excel xlsx ok legal respondeu bom mas seria mais melhor assertivo se trouxesse trouxer trazer uma um tipo trabalharmos trabalhar nela nele nelas completa completo poderia pode gere gerar faca fazer exporta exportar baixar preciso'.split(' ')]);
const REPETIR = new Set([...MUDAS, ...'reenviar renviar reenvia tenta tente tentar refaca refazer responde responda novo nova novamente ia outra vez agora isso'.split(' ')]);

// Vale a ultima mensagem; se ela so continua ("quais transportadoras e valores", "manda em planilha") ou pede de novo,
// usa a contagem anterior. Na continuacao, toleradas ate 2 palavras desconhecidas, sem numero nem negacao.
export function interpretarConversa(mensagens, agora = Date.now()) {
  let agrupar = [];
  let planilha = false;
  for (let i = mensagens.length - 1; i >= 0; i -= 1) {
    const c = interpretarContagem(mensagens[i], agora);
    if (c) return { ...c, agrupar: [...new Set([...c.agrupar, ...agrupar])], planilha: c.planilha || planilha };
    const texto = normalizar(mensagens[i]);
    const palavras = texto.match(/[a-z0-9]+/g) || [];
    const fora = palavras.filter((w) => !CONTINUACAO.has(w));
    const sinal = gruposDe(texto).length > 0 || PLANILHA.test(texto);
    const continua = sinal && fora.length <= (palavras.length > 5 ? 2 : 0) && !fora.some((w) => /\d|^(nao|nem|sem|por que|porque|qual|erro|errado|atras|diverg|venc|lanc|pag|aberto)/.test(w)) && !/\bpor ?que\b/.test(texto);
    const repete = palavras.some((w) => /^(re?envi|tent|refa|nov|respond)/.test(w)) && palavras.every((w) => REPETIR.has(w));
    if (!continua && !repete) return null;
    if (continua) { agrupar = [...new Set([...agrupar, ...gruposDe(texto)])]; planilha = planilha || PLANILHA.test(texto); }
  }
  return null;
}

const COLUNAS = 'id,numero_fatura,transportadora,status,valor_fatura,auditor_nome,data_vencimento,partida,lancamento_financeiro,agrupamento_manual,baixada_saneamento,sap_estorno_status,sap_lancamento_original,sap_documento_estorno,sap_relancamento';
const PAGINA = 50;
const MAX_PAGINAS = 40;
const br = (d) => d.split('-').reverse().join('/');

// Le as faturas do vencimento em paginas (a ferramenta devolve ate 50) e conta com as regras do Diagnostico.
export async function contarVencimento(usar, c) {
  const filtros = [...(c.de ? [{ coluna: 'data_vencimento', operador: 'gte', valor: c.de }] : []), { coluna: 'data_vencimento', operador: 'lte', valor: c.ate }];
  const todas = [];
  let ultimo = null;
  for (let i = 0; ; i += 1) {
    if (i >= MAX_PAGINAS) return { erro: `são mais de ${PAGINA * MAX_PAGINAS} faturas nesse período; use um período menor` };
    // eslint-disable-next-line no-await-in-loop
    const r = await usar('consultar_tabela', { tabela: 'faturas', colunas: COLUNAS, filtros: [...filtros, ...(ultimo ? [{ coluna: 'id', operador: 'gt', valor: ultimo }] : [])], ordenar_por: 'id', limite: PAGINA });
    if (r?.erro || !Array.isArray(r?.dados)) return { erro: r?.erro || 'consulta sem dados' };
    todas.push(...r.dados);
    if (r.dados.length < PAGINA) break;
    ultimo = r.dados.at(-1).id;
  }
  const ativas = todas.filter((f) => !['CANCELADA', 'BAIXADA', 'ESTORNADA'].includes(situacaoPagamento(f)));
  const base = c.soAbertas ? ativas.filter((f) => situacaoPagamento(f) === 'ABERTA') : ativas;
  const doNome = c.nomes?.length ? base.filter((f) => { const t = normalizar(f.transportadora).split(/[^a-z0-9]+/); return c.nomes.every((n) => t.includes(n)); }) : base;
  if (c.nomes?.length && !doNome.length) return { semNome: true };
  const lista = doNome.filter((f) => (c.lancamento === 'nao' ? !faturaLancada(f) : c.lancamento === 'sim' ? faturaLancada(f) : true));
  return { lista, transportadoras: c.nomes?.length ? [...new Set(doNome.map((f) => f.transportadora))] : [], lidas: todas.length, fora: todas.length - ativas.length, periodo: c.de ? (c.de === c.ate ? `em ${br(c.de)}` : `de ${br(c.de)} a ${br(c.ate)}`) : `até ${br(c.ate)}` };
}

export function agruparFaturas(lista, campo) {
  const g = new Map();
  lista.forEach((f) => { const k = String(f[campo] || '').trim() || '(sem auditor)'; const a = g.get(k) || { nome: k, qtd: 0, valor: 0 }; a.qtd += 1; a.valor = Math.round((a.valor + Number(f.valor_fatura || 0)) * 100) / 100; g.set(k, a); });
  return [...g.values()].sort((a, b) => b.valor - a.valor);
}

// Mesma contagem como ferramenta, para qualquer IA (nao depende do limite de 50 linhas da consulta).
export async function faturasPorVencimento(usar, { de = '', ate, situacao = 'TODAS', transportadora = '' } = {}) {
  const data = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  if (!data(ate) || (de && !data(de))) return { erro: 'Informe ate (e de, se houver) em AAAA-MM-DD.' };
  const lancamento = { NAO_LANCADAS: 'nao', LANCADAS: 'sim' }[situacao] || '';
  const r = await contarVencimento(usar, { de, ate, lancamento, soAbertas: ['NAO_LANCADAS', 'ABERTAS'].includes(situacao), nomes: normalizar(transportadora).match(/[a-z0-9]+/g) || [] });
  if (r.erro || r.semNome) return { erro: r.erro || 'Nenhuma fatura dessa transportadora no periodo.', linhas: 0 };
  return {
    linhas: r.lista.length, total: r.lista.length, valor_total: Math.round(r.lista.reduce((t, f) => t + Number(f.valor_fatura || 0), 0) * 100) / 100,
    por_transportadora: agruparFaturas(r.lista, 'transportadora').slice(0, 60), por_auditor: agruparFaturas(r.lista, 'auditor_nome').slice(0, 40),
    maiores: [...r.lista].sort((a, b) => Number(b.valor_fatura) - Number(a.valor_fatura)).slice(0, 30).map((f) => ({ numero_fatura: f.numero_fatura, transportadora: f.transportadora, auditor: f.auditor_nome, vencimento: String(f.data_vencimento).slice(0, 10), valor: f.valor_fatura, status: f.status })),
  };
}

// A situacao sai da pergunta, nao da escolha do modelo (no teste ele trocou "em aberto" por "nao lancadas").
export function situacaoPedida(pergunta) {
  const t = normalizar(pergunta);
  if (/\b(nao|nem|sem)\b[a-z ]{0,20}\blanc(ad[ao]s?|amento)\b/.test(t)) return 'NAO_LANCADAS';
  if (/\blancad[ao]s?\b/.test(t)) return 'LANCADAS';
  return /\babert[ao]s?\b|\bnao\b[a-z ]{0,15}\bpag[ao]s?\b|\bvencid[ao]s?\b/.test(t) ? 'ABERTAS' : 'TODAS';
}

// Consulta do modelo que nao filtrou o que a pergunta pede (ex.: perguntou vencimento e filtrou created_at).
export function filtroQueFaltou(pergunta, consultas) {
  const t = normalizar(pergunta);
  if (consultas.some((c) => c.nome === 'faturas_por_vencimento' && /"total":/.test(c.saida || '') && (!/\blancad/.test(t) || /LANCADAS/.test(c.args?.situacao || '')))) return '';
  const usou = (re) => consultas.some((c) => (c.args?.filtros || []).some((f) => re.test(String(f?.coluna || ''))));
  if (/\bvenc(e|em|idas?|imento|endo|er|eram)\b/.test(t) && !usou(/vencimento/)) return 'vencimento';
  if (/\blancad[ao]s?\b|\blancamento\b/.test(t) && !usou(/lanc|partida/)) return 'lançamento';
  if (/\bpag[ao]s?\b|\bem aberto\b/.test(t) && !usou(/pag|status/)) return 'pagamento';
  return '';
}
