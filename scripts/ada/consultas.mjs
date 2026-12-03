// Consultas prontas da ADA: faturas por situacao, periodo e transportadora, e a apresentacao. Sem modelo e somente leitura.
// O codigo entende o pedido, consulta e escreve o numero; a resposta sempre diz o que foi entendido.
import { faturaLancada, situacaoPagamento } from '../../src/utils/diagnosticoFaturas.js';
import { agruparFaturas } from './contagens.mjs';
import { normalizar } from './conhecimento.mjs';

const MAX_PAGINAS = 100;
const PAGINA = 50;
const DIA = 864e5;
const br = (d) => String(d).slice(0, 10).split('-').reverse().join('/');
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const palavras = (t) => normalizar(t).match(/[a-z0-9]+/g) || [];
const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

// Periodo citado, em dias de Brasilia. null = nao citou.
export function periodoDe(texto, agora = Date.now()) {
  const t = normalizar(texto);
  const hoje = iso(agora - 3 * 36e5);
  const ms = Date.parse(`${hoje}T12:00:00Z`);
  const mais = (n) => iso(ms + n * DIA);
  const ano = Number(hoje.slice(0, 4));
  const valido = (a, m, d) => { const v = `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && iso(Date.parse(`${v}T12:00:00Z`)) === v ? v : null; };
  const datas = [...t.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g)].map((m) => valido(m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : ano, m[2], m[1]));
  if (datas.some((d) => !d)) return null;
  if (datas.length === 2) return { de: datas[0] < datas[1] ? datas[0] : datas[1], ate: datas[0] < datas[1] ? datas[1] : datas[0] };
  if (datas.length === 1) return /\b(a partir|desde)\b/.test(t) ? { de: datas[0], ate: hoje } : /\bate\b/.test(t) ? { de: '', ate: datas[0] } : { de: datas[0], ate: datas[0] };
  if (datas.length) return null;
  let m = t.match(/\bultim[oa]s (\d{1,3}) dias\b/);
  if (m) return { de: mais(-(Number(m[1]) - 1)), ate: hoje };
  m = t.match(/\bproxim[oa]s (\d{1,3}) dias\b/);
  if (m) return { de: hoje, ate: mais(Number(m[1])) };
  const ds = new Date(ms).getUTCDay() || 7;
  if (/\bsemana passada\b|\bultima semana\b/.test(t)) return { de: mais(-ds - 6), ate: mais(-ds) };
  if (/\b(esta|essa|nesta|nessa|na|da) semana\b/.test(t)) return { de: mais(1 - ds), ate: mais(7 - ds) };
  const mes = (a, i) => ({ de: iso(Date.UTC(a, i, 1, 12)), ate: iso(Date.UTC(a, i + 1, 0, 12)) });
  const im = Number(hoje.slice(5, 7)) - 1;
  if (/\bmes passado\b|\bultimo mes\b/.test(t)) return mes(ano, im - 1);
  if (/\b(este|esse|neste|nesse|no) mes\b/.test(t)) return mes(ano, im);
  const nome = MESES.findIndex((x) => new RegExp(`\\b(em|de|no mes de) ${x}\\b`).test(t));
  if (nome >= 0) return mes(nome > im ? ano - 1 : ano, nome);
  const n = [['anteontem', -2], ['ontem', -1], ['hoje', 0], ['amanha', 1]].filter(([w]) => new RegExp(`\\b${w}\\b`).test(t)).map(([, v]) => v);
  if (!n.length) return null;
  return { de: mais(Math.min(...n)), ate: mais(Math.max(...n)) };
}

const GENERICAS = new Set('transportes transporte transportadora transportadoras transp logistica log ltda eireli cargas carga express expresso rapido brasil nacional empresa servicos comercio sul norte nordeste sudeste oeste central rodoviario rodoviaria encomendas fretes frete entregas grupo filial matriz sistema sistemas geral total via nova novo dia mais entre hoje agora tudo todos todas conta nota notas cte ctes fatura faturas pagamento status valor novembro dezembro outubro setembro sao santa santo rio minas gerais paulo cidade capital interior nosso nossa amd'.split(' '));

// Nomes do cadastro citados no texto: casa pela palavra distintiva. "FL Brasil" casa por "fl".
export function transportadorasCitadas(texto, nomes = []) {
  const doTexto = new Set(palavras(texto));
  const achados = [];
  nomes.forEach((nome) => {
    const p = palavras(nome).filter((w) => w.length >= 2);
    const fortes = p.filter((w) => !GENERICAS.has(w) && !/^\d+$/.test(w) && !/^(da|de|do|das|dos|me|sa|epp|em|por|para|na|no|as|os|com|um|e|a)$/.test(w));
    const marca = fortes[0];
    if (!marca || !doTexto.has(marca)) return;
    // Marca de 2 letras ou palavra comum exige mais uma palavra do nome, ou vir logo depois de "da/transportadora".
    const explicita = new RegExp(`\\b(transportadora|da|do) ${marca}\\b`).test(normalizar(texto));
    if (marca.length < 3 && !explicita && !p.some((w) => w !== marca && w.length > 2 && doTexto.has(w))) return;
    achados.push({ nome, marca, pontos: p.filter((w) => doTexto.has(w)).length });
  });
  if (!achados.length) return [];
  const melhor = Math.max(...achados.map((a) => a.pontos));
  return [...new Map(achados.filter((a) => a.pontos === melhor).map((a) => [a.marca, a])).values()];
}

// Tudo que restringe de um jeito que estas consultas nao aplicam: segue para o modelo em vez de ignorar o pedido.
const NAO_ATENDO = /\bpor ?que\b|\bporque\b|\bmotivo|\bmaior(es)?\b|\bmenor(es)?\b|\bacima\b|\babaixo\b|\bexceto\b|\bmenos\b|\bsem (?!lanc|auditor)|\bcom erro\b|\bmedia\b|\bpercentual\b|\b%|\bcompar|\bcalcul|\bfrete m|\bct-?es?\b|\bboleto|\bentreg|\bdesconto|\bcomo (eu|faco|fazer|funciona)|\btabela/;

export function interpretarFaturas(texto, { agora = Date.now(), nomes = [] } = {}) {
  const t = normalizar(texto);
  if (NAO_ATENDO.test(t)) return null;
  const fala = /\bfaturas?\b/.test(t);
  const pendente = /\bpendentes?\b|\bpendencias?\b|\bem aberto\b|\babertas?\b|\b(nao|nem) (foram |foi |estao |esta )?pag[ao]s?\b|\ba pagar\b|\bdevemos\b|\bdevendo\b/.test(t);
  const naoLancada = /\b(nao|nem|sem)\b[a-z ]{0,20}\blanc(ad[ao]s?|amento)\b/.test(t);
  const lancada = !naoLancada && /\blancad[ao]s?\b/.test(t);
  const paga = !pendente && /\bpag[ao]s?\b|\bpagamos\b/.test(t);
  const auditada = /\bauditad[ao]s?\b|\bauditamos\b|\btiveram auditoria\b|\bauditorias? (feitas?|concluidas?|de hoje|de ontem|hoje|ontem)\b/.test(t);
  const naoAuditada = /\b(nao|nem|sem|falta(m)?)\b[a-z ]{0,18}\baudit/.test(t);
  const vencida = /\bvencid[ao]s?\b|\batrasad[ao]s?\b|\bem atraso\b/.test(t);
  const vence = !vencida && /\bvenc(e|em|er|endo|imento|eram)\b/.test(t);
  const entrada = /\b(entraram|entrou|chegaram|chegou|importad[ao]s?|recebemos|recebid[ao]s?)\b/.test(t);
  const divergente = /\bdivergen/.test(t);
  if (naoAuditada) return null;
  if (!fala && !(pendente && /\bpag|\bfinanc|\btransportadora|\bdeve/.test(t)) && !auditada) return null;
  const transportadoras = transportadorasCitadas(texto, nomes);
  const solta = (t.match(/\btransportadora ([a-z0-9]{2,})\b/) || [])[1];
  const nome = transportadoras.map((x) => x.marca);
  if (!nome.length && solta && !GENERICAS.has(solta) && !/^(que|com|tem|temos|e|de|da|do|em|foi|foram|esta|estao|vence|vencem|hoje|ontem|por|para|tiver|possui)$/.test(solta)) nome.push(solta);
  const p = periodoDe(texto, agora);
  const eventos = [auditada, paga, entrada].filter(Boolean).length;
  if (eventos > 1 || (eventos && (pendente || vencida || vence || naoLancada || lancada || divergente)) || (entrada && p && p.ate > iso(agora - 3 * 36e5) && !/semana|mes/.test(t))) return null;
  const hoje = iso(agora - 3 * 36e5);
  const c = { nome, agrupar: [/\bpor transportador|\btransportadoras\b|\bquais transportadora/.test(t) ? 'transportadora' : '', /\bpor auditor|\bauditor(a|es)?\b/.test(t) ? 'auditor_nome' : ''].filter(Boolean), planilha: /\b(planilha|excel|xlsx)\b/.test(t) };
  if (auditada) return p ? { ...c, tipo: 'AUDITADAS', ...p } : null;
  if (paga) return p ? { ...c, tipo: 'PAGAS', ...p } : null;
  if (entrada) return p ? { ...c, tipo: 'ENTRADA', ...p } : null;
  if (vencida) return { ...c, tipo: 'ABERTAS', campo: 'vencimento', de: p?.de || '', ate: p && p.ate < hoje ? p.ate : iso(Date.parse(`${hoje}T12:00:00Z`) - DIA), lancamento: naoLancada ? 'nao' : lancada ? 'sim' : '', divergente };
  if (pendente || naoLancada || lancada || divergente || vence) {
    if (p && !vence) return null; // "em aberto hoje" nao diz qual data
    if (vence && !p) return null;
    // Lancadas ou com vencimento, sem transportadora nem situacao, seria a base inteira.
    if (lancada && !pendente && !vence && !nome.length) return null;
    return { ...c, tipo: pendente || naoLancada || divergente ? 'ABERTAS' : 'TODAS', campo: vence ? 'vencimento' : '', de: p?.de || '', ate: p?.ate || '', lancamento: naoLancada ? 'nao' : lancada ? 'sim' : '', divergente };
  }
  if (nome.length && /\b(quantas|quais|lista|liste|mostra|mostre|resumo|situacao|status|temos)\b/.test(t) && !p) return { ...c, tipo: 'ABERTAS', campo: '', de: '', ate: '', lancamento: '' };
  return null;
}

// Vale a ultima mensagem; "por transportadora" ou "em planilha" continua a anterior.
export function interpretarConversaFaturas(mensagens, opcoes = {}) {
  let agrupar = [];
  let planilha = false;
  for (let i = mensagens.length - 1; i >= 0; i -= 1) {
    const c = interpretarFaturas(mensagens[i], opcoes);
    if (c) return { ...c, agrupar: [...new Set([...c.agrupar, ...agrupar])], planilha: c.planilha || planilha };
    const t = normalizar(mensagens[i]);
    const g = [/\btransportador/.test(t) ? 'transportadora' : '', /\bauditor(a|es)?\b/.test(t) ? 'auditor_nome' : ''].filter(Boolean);
    const x = /\b(planilha|excel|xlsx)\b/.test(t);
    if (!(g.length || x) || palavras(t).length > 10 || NAO_ATENDO.test(t) || /\d/.test(t) || (opcoes.nomes && transportadorasCitadas(t, opcoes.nomes).length)) return null;
    agrupar = [...agrupar, ...g]; planilha = planilha || x;
  }
  return null;
}

const COLUNAS = 'id,numero_fatura,transportadora,status,valor_fatura,auditor_nome,data_vencimento,data_pagamento,created_at,partida,lancamento_financeiro,agrupamento_manual,baixada_saneamento,sap_estorno_status,sap_lancamento_original,sap_documento_estorno,sap_relancamento';
const f = (coluna, operador, valor) => ({ coluna, operador, valor });

async function ler(usar, tabela, colunas, filtros) {
  const todas = [];
  let ultimo = null;
  try {
    for (let i = 0; i < MAX_PAGINAS; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const r = await usar('consultar_tabela', { tabela, colunas, filtros: [...filtros, ...(ultimo ? [f('id', 'gt', ultimo)] : [])], ordenar_por: 'id', limite: PAGINA });
      if (r?.erro || !Array.isArray(r?.dados)) return { erro: r?.erro || 'consulta sem dados' };
      todas.push(...r.dados);
      if (r.dados.length < PAGINA) return { dados: todas };
      ultimo = r.dados.at(-1).id;
    }
  } catch (e) { return { erro: `erro ao consultar ${tabela}: ${e.message}` }; }
  return { erro: `são mais de ${MAX_PAGINAS * PAGINA} registros; peça um período menor ou uma transportadora` };
}

const instante = (dia, n = 0) => new Date(Date.parse(`${dia}T03:00:00.000Z`) + n * DIA).toISOString();

export async function nomesTransportadoras(usar) {
  try {
  const r = await ler(usar, 'transportadoras', 'id,nome', []);
  return (r.dados || []).map((x) => x.nome).filter(Boolean);
  } catch (e) { return []; }
}

export async function consultarFaturas(usar, c) {
  const intervalo = (coluna, comHora) => [...(c.de ? [f(coluna, 'gte', comHora ? instante(c.de) : c.de)] : []), ...(c.ate ? [comHora ? f(coluna, 'lt', instante(c.ate, 1)) : f(coluna, 'lte', c.ate)] : [])];
  const porNome = c.nome.map((n) => f('transportadora', 'ilike', `%${n}%`));
  const periodo = c.ate ? (c.de === c.ate ? `em ${br(c.de)}` : c.de ? `de ${br(c.de)} a ${br(c.ate)}` : `até ${br(c.ate)}`) : '';
  const daMarca = (x) => { const p = palavras(x.transportadora); return c.nome.every((n) => p.includes(n)); };
  let dados; let evidencia; let resultados = null;
  if (c.tipo === 'AUDITADAS') {
    const h = await ler(usar, 'auditoria_fatura_historico', 'id,fatura_id,acao,status_novo,usuario_nome,created_at', [f('acao', 'eq', 'REAUDITORIA_CONCLUIDA'), ...intervalo('created_at', true)]);
    if (h.erro) return h;
    const ultimos = new Map();
    h.dados.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))).forEach((x) => ultimos.set(x.fatura_id, x));
    const ids = [...ultimos.keys()];
    dados = [];
    for (let i = 0; i < ids.length; i += PAGINA) {
      // eslint-disable-next-line no-await-in-loop
      const r = await usar('consultar_tabela', { tabela: 'faturas', colunas: COLUNAS, filtros: [f('id', 'in', ids.slice(i, i + PAGINA))], limite: PAGINA });
      if (r?.erro) return { erro: r.erro };
      dados.push(...(r.dados || []));
    }
    dados = dados.filter(daMarca).map((x) => ({ ...x, resultado: ultimos.get(x.id)?.status_novo || '-', auditor_nome: ultimos.get(x.id)?.usuario_nome || x.auditor_nome }));
    resultados = agruparFaturas(dados, 'resultado');
    evidencia = `auditoria_fatura_historico, ação REAUDITORIA_CONCLUIDA ${periodo} (horário de Brasília): ${h.dados.length} conclusões em ${ids.length} faturas. Uma fatura auditada mais de uma vez conta uma vez. Análise do robô sem reauditoria concluída não entra.`;
  } else {
    const abertas = c.tipo === 'ABERTAS' ? [f('status', 'neq', 'PAGA'), f('status', 'neq', 'PAGA_COM_DIVERGENCIA'), f('status', 'neq', 'CANCELADA')] : [];
    const campo = { PAGAS: ['data_pagamento', false], ENTRADA: ['created_at', true] }[c.tipo] || (c.campo === 'vencimento' ? ['data_vencimento', false] : null);
    const filtros = [...porNome, ...abertas, ...(campo ? intervalo(...campo) : []), ...(c.divergente ? [f('status', 'eq', 'COM_DIVERGENCIA')] : [])];
    if (!filtros.length) return { erro: 'faltou período ou transportadora' };
    const r = await ler(usar, 'faturas', COLUNAS, filtros);
    if (r.erro) return r;
    const base = r.dados.filter(daMarca);
    dados = base.filter((x) => { const s = situacaoPagamento(x); return c.tipo === 'ABERTAS' ? s === 'ABERTA' : c.tipo === 'PAGAS' ? s.startsWith('PAGA') : c.tipo === 'ENTRADA' ? true : !['CANCELADA', 'BAIXADA', 'ESTORNADA'].includes(s); })
      .filter((x) => (c.lancamento === 'nao' ? !faturaLancada(x) : c.lancamento === 'sim' ? faturaLancada(x) : true));
    evidencia = `faturas${campo ? `, ${campo[0]} ${periodo}` : ''}${c.tipo === 'ABERTAS' ? ', em aberto' : ''}: ${base.length} lidas, ${base.length - dados.length} fora (pagas, canceladas, substituídas, baixadas, estornadas ou fora da situação pedida).`;
  }
  return { dados, resultados, evidencia, periodo, transportadoras: [...new Set(dados.map((x) => x.transportadora))] };
}

const TITULO = { AUDITADAS: 'auditadas', PAGAS: 'pagas', ENTRADA: 'que entraram no AMD', ABERTAS: 'em aberto', TODAS: '' };
export function textoFaturas(c, r, reais) {
  const tit = [TITULO[c.tipo], c.divergente ? 'com divergência' : '', { nao: 'não lançadas', sim: 'lançadas' }[c.lancamento] || ''].filter(Boolean).join(' e ');
  const nomePedido = c.nome.length ? ` de ${c.nome.join(' / ').toUpperCase()}` : '';
  const entendi = `Entendi: faturas ${tit}${nomePedido}${r.periodo ? ` ${c.campo === 'vencimento' ? 'com vencimento ' : ''}${r.periodo}` : ''}`.replace(/\s+/g, ' ');
  if (r.erro) return { titulo: entendi, texto: `${entendi}.\n\nNão consegui consultar: ${r.erro}.` };
  const soma = r.dados.reduce((t, x) => t + Number(x.valor_fatura || 0), 0);
  const lista = [...r.dados].sort((a, b) => Number(b.valor_fatura || 0) - Number(a.valor_fatura || 0));
  const agrupar = c.agrupar.length ? c.agrupar : (!c.nome.length && lista.length > 15 ? ['transportadora'] : []);
  const grupo = (titulo, g) => ['', titulo, ...g.slice(0, 20).map((x) => `- ${x.nome}: ${x.qtd} fatura${x.qtd > 1 ? 's' : ''}, ${reais(x.valor)}`), ...(g.length > 20 ? [`(as 20 maiores de ${g.length})`] : [])];
  const repetidas = lista.length - new Set(lista.map((x) => `${x.transportadora}|${x.numero_fatura}|${x.valor_fatura}`)).size;
  const texto = [
    `${entendi}.`, '',
    lista.length ? `${lista.length} fatura${lista.length > 1 ? 's' : ''}, somando ${reais(soma)}. [E1]` : `Nenhuma fatura encontrada. [E1]${c.nome.length ? ' Confira se o nome da transportadora é esse.' : ''}`,
    ...(c.nome.length && r.transportadoras.length > 1 ? ['', `O nome casou com mais de uma transportadora: ${r.transportadoras.join(', ')}. Se quiser só uma, diga qual.`] : []),
    ...(r.resultados?.length ? grupo('Por resultado da auditoria:', r.resultados) : []),
    ...agrupar.flatMap((a) => (lista.length ? grupo(a === 'transportadora' ? 'Por transportadora:' : 'Por auditor:', agruparFaturas(lista, a)) : [])),
    ...(!agrupar.length && lista.length ? ['', ...lista.slice(0, 30).map((x) => `- ${x.numero_fatura}, ${x.transportadora}, vence ${x.data_vencimento ? br(x.data_vencimento) : '-'}${c.tipo === 'PAGAS' ? `, paga ${br(x.data_pagamento)}` : ''}, ${reais(x.valor_fatura)}, ${x.status}`), ...(lista.length > 30 ? [`(as 30 maiores de ${lista.length})`] : [])] : []),
    ...(c.planilha && lista.length ? ['', 'Segue a planilha com as faturas e os resumos.'] : []),
    ...(repetidas ? ['', `Atenção: ${repetidas} linha(s) repetem transportadora, número e valor. Podem ser duplicadas.`] : []),
    '', 'Evidências:', `[E1] ${r.evidencia}`,
    ...(c.lancamento ? ['Lançada = tem partida ou lançamento na fatura, ou já foi paga.'] : []),
  ].join('\n');
  return { titulo: entendi, texto };
}

// Apresentacao e cumprimento.
export const AJUDA = `Posso responder, com os dados do AMD:
- Fatura: "status da fatura 193917", "por que a fatura 123456 divergiu".
- Lista de faturas: mande vários números que eu trago status, vencimento e se está lançada. Ex.: "1123 / 1668 / 2300 — estão lançadas?".
- CT-e: "conferir o cálculo do CT-e 7118" ou a chave.
- Faturas por situação: "quantas faturas foram pagas hoje", "auditadas ontem", "vencem amanhã e não estão lançadas", "o que temos pendente com a Delps". Peça "por transportadora", "por auditor" ou "em planilha".
- Frete: "calcula CSRG atacado pra Olinda/PE, 30 kg, NF de 1.500" ou "melhor frete de Itajaí para Curitiba/PR, B2C, 10 kg, NF 500".
- Tabela: anexe a planilha que eu confiro, peço o que falta, converto para o AMD e comparo com o cadastro.

Não leio PDF, não altero nada e não faço estudos. Para isso, passe para o Claude, a OpenAI ou a Kimi.`;
export function pedeAjuda(texto) {
  const t = normalizar(texto).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  return /^(oi|ola|bom dia|boa tarde|boa noite|ajuda|help|menu)( ada)?( tudo bem)?$/.test(t)
    || /\b(o que|oque|q|em que|no que|como)( e que)? (voce|vc|ada|a ada)( pode| consegue| sabe| faz| conhece| responde| ajuda)/.test(t)
    || /\bquem (e|eh) (voce|vc|a ada)\b|\bo que (voce|vc) (pode|consegue)\b/.test(t);
}

// ---- CONSULTA POR LISTA DE NUMEROS DE FATURA ----
// Detecta quando o usuario manda uma lista de numeros sem texto de pedido.
export function extrairNumerosFatura(texto) {
  const nums = [...texto.matchAll(/\b(\d{4,10})\b/g)].map((m) => m[1]).filter((n) => Number(n) > 100 && Number(n) < 100000000);
  if (!nums.length) return [];
  // Deve ter pelo menos 2 numeros ou o texto ser basicamente so numeros.
  const semNum = texto.replace(/\d+/g, '').replace(/[^a-z]/gi, ' ').trim();
  if (nums.length === 1 && semNum.split(/\s+/).filter(Boolean).length > 4) return [];
  return [...new Set(nums)];
}

export function pedindoListaFaturas(texto) {
  const t = normalizar(texto);
  const nums = extrairNumerosFatura(texto);
  if (!nums.length) return false;
  // Pedido explicito de status/lancamento/vencimento para uma lista.
  return /\b(lancad|vencimento|status|situacao|pag[ao]|verific|informe|esta(o)? (lancad|na central|no amd)|chegou|existe)/i.test(t)
    || nums.length >= 2; // lista de 2+ numeros sem contexto = pede o status
}

export async function consultarListaFaturas(usar, numeros) {
  if (!numeros.length) return { erro: 'nenhum número informado' };
  // Busca em lotes de 50 para nao estourar o filtro in.
  const lote = numeros.slice(0, 50);
  const r = await usar('consultar_tabela', { tabela: 'faturas', colunas: 'id,numero_fatura,transportadora,status,valor_fatura,data_vencimento,data_pagamento,partida,lancamento_financeiro', filtros: [{ coluna: 'numero_fatura', operador: 'in', valor: lote }], ordenar_por: 'numero_fatura', limite: 50 });
  if (r?.erro || !Array.isArray(r?.dados)) return { erro: r?.erro || 'consulta sem dados' };
  return { dados: r.dados, nao_encontrados: lote.filter((n) => !r.dados.some((d) => String(d.numero_fatura) === String(n))) };
}

export function textoListaFaturas(numeros, resultado, reais) {
  const { dados = [], nao_encontrados = [], erro } = resultado;
  if (erro) return `Não consegui consultar as faturas: ${erro}.`;
  const linhas = [`Entendi: busca das faturas ${numeros.join(', ')}.`, ''];
  if (!dados.length) return `${linhas[0]}\n\nNenhuma encontrada no AMD (números: ${numeros.join(', ')}).`;
  const col = (s) => ({ RECEBIDA: 'Recebida', AGUARDANDO_APROVACAO_GESTAO: 'Aguard. aprovação', COM_DIVERGENCIA: 'Com divergência', REAUDITADA_CENTRAL: 'Reauditada', PAGA: 'Paga', PAGA_COM_DIVERGENCIA: 'Paga c/ diverg.' }[s] || s);
  for (const d of dados) {
    const lanc = d.partida || d.lancamento_financeiro ? 'lançada' : 'não lançada';
    const venc = d.data_vencimento ? `vence ${br(d.data_vencimento)}` : 'sem vencimento';
    const pag = d.data_pagamento ? `, paga ${br(d.data_pagamento)}` : '';
    linhas.push(`- ${d.numero_fatura} · ${d.transportadora} · ${col(d.status)} · ${reais(d.valor_fatura)} · ${venc} · ${lanc}${pag}`);
  }
  if (nao_encontrados.length) linhas.push('', `Não encontradas no AMD: ${nao_encontrados.join(', ')}.`);
  return linhas.join('\n');
}

// ---- CONSULTA DE FATURAMENTO POR TRANSPORTADORA ----
// "quanto a WM faturou em novembro" / "faturamento da WM em novembro"
export function pedindoFaturamento(texto) {
  const t = normalizar(texto);
  return /\bfaturamento\b|\bfaturou\b|\bquanto(s)? (foram|esta|pagamos|devemos)\b/.test(t) && !/\bfatura\b/.test(t.replace(/\bfaturamento\b/, '').replace(/\bfaturou\b/, ''));
}

export async function consultarFaturamento(usar, nomes, periodo) {
  if (!periodo) return { erro: 'informe o período (ex.: novembro, últimos 30 dias)' };
  const filtros = [{ coluna: 'created_at', operador: 'gte', valor: `${periodo.de}T03:00:00.000Z` }, { coluna: 'created_at', operador: 'lt', valor: `${periodo.ate}T27:00:00.000Z` }];
  if (nomes.length) filtros.push({ coluna: 'transportadora', operador: 'ilike', valor: `%${nomes[0].marca}%` });
  const r = await usar('consultar_tabela', { tabela: 'faturas', colunas: 'transportadora,valor_fatura', filtros, contar: true, limite: 50 });
  if (r?.erro) return { erro: r.erro };
  return { dados: r.dados || [], total_contado: r.total };
}

