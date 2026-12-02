// Perguntas comuns de contagem de faturas, respondidas em codigo (sem modelo): entrada, vencimento, lancadas ou nao, em
// aberto. So responde quando entende TODAS as palavras; sobrando alguma (ex.: nome de transportadora), devolve null.
import { faturaLancada, situacaoPagamento } from '../../src/utils/diagnosticoFaturas.js';
import { normalizar } from './conhecimento.mjs';

const VOCABULARIO = ['quantas', 'quantos', 'faturas', 'fatura', 'entraram', 'chegaram', 'importadas', 'vencem', 'vencendo', 'vencimento', 'vencidas', 'venceram', 'hoje', 'amanha', 'ontem', 'lancadas', 'lancada', 'abertas', 'aberto', 'pagas', 'ainda', 'sistema', 'proximos'];
const MUDAS = new Set('a as o os e de da do das dos em no na nos nas que com por para ja ainda esta estao foram foi sao ha tem temos existem me diga qual quais total numero sistema amd log sap ta tao vao ter'.split(' '));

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

export function interpretarContagem(texto, agora = Date.now()) {
  const hoje = new Date(agora - 3 * 36e5).toISOString().slice(0, 10);
  let resto = ` ${(normalizar(texto).match(/[a-z0-9]+/g) || []).map(corrigir).join(' ')} `;
  const tirar = (re) => { const m = resto.match(re); if (m) resto = resto.replace(re, ' '); return m; };
  if (!tirar(/ quant[ao]s /) || !tirar(/ faturas? /)) return null;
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
  if (resto.split(' ').filter(Boolean).some((w) => !MUDAS.has(w))) return null;
  return { campo: vence ? 'vencimento' : 'entrada', de, ate, lancamento: naoLancada ? 'nao' : lancada ? 'sim' : '', soAbertas: Boolean(naoPaga || naoLancada || vencidas) };
}

const COLUNAS = 'id,numero_fatura,transportadora,status,valor_fatura,data_vencimento,partida,lancamento_financeiro,agrupamento_manual,baixada_saneamento,sap_estorno_status,sap_lancamento_original,sap_documento_estorno,sap_relancamento';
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
  const lista = base.filter((f) => (c.lancamento === 'nao' ? !faturaLancada(f) : c.lancamento === 'sim' ? faturaLancada(f) : true));
  return { lista, lidas: todas.length, fora: todas.length - ativas.length, periodo: c.de ? (c.de === c.ate ? `em ${br(c.de)}` : `de ${br(c.de)} a ${br(c.ate)}`) : `até ${br(c.ate)}` };
}

// Consulta do modelo que nao filtrou o que a pergunta pede (ex.: perguntou vencimento e filtrou created_at).
export function filtroQueFaltou(pergunta, consultas) {
  const t = normalizar(pergunta);
  const usou = (re) => consultas.some((c) => (c.args?.filtros || []).some((f) => re.test(String(f?.coluna || ''))));
  if (/\bvenc(e|em|idas?|imento|endo|er|eram)\b/.test(t) && !usou(/vencimento/)) return 'vencimento';
  if (/\blancad[ao]s?\b|\blancamento\b/.test(t) && !usou(/lanc|partida/)) return 'lançamento';
  if (/\bpag[ao]s?\b|\bem aberto\b/.test(t) && !usou(/pag|status/)) return 'pagamento';
  return '';
}
