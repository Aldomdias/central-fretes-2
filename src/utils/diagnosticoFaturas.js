// Diagnostico gerencial de uma lista de faturas (aba Diagnostico da Auditoria de Fretes): le a lista
// colada, casa com as faturas da plataforma e classifica cada uma por localizacao, auditoria,
// lancamento, CT-es no SAP, pagamento e vencimento. Tudo aqui e puro; a busca dos CT-es fica no service.
import { diasAte } from './auditoriaFretesDomain.js';
import { obterRaizCnpj, raizCnpjValida } from './cnpj.js';
import { chaveCasamentoCte, cnpj14, serieDaChave, situacaoLancamentoCte } from './lancamentosCteSap.js';
import { ehLinhaNfse } from './nfseFatura.js';
import { parseNumeroPlanilha } from './parseNumeroPlanilha.js';
import { linhaFenixDoCte } from './termoCorrecaoFenix.js';
import { estornadaSemRelancamento, situacaoFinanceiro } from './portalFinanceiroDomain.js';
import { omsInvoiceIdValido } from './omsEnvioPuro.js';

export const TOLERANCIA_VALOR_LISTA = 0.05;

const norm = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toUpperCase();
const digitos = (v) => String(v ?? '').replace(/\D/g, '');

export const numeroComparavel = (numero) => digitos(numero).replace(/^0+(?=\d)/, '');

const RE_DATA = /^(\d{2})[/.-](\d{2})[/.-](\d{2}|\d{4})$/;
const RE_DATA_ISO = /^(\d{4})-(\d{2})-(\d{2})/;
const RE_DINHEIRO = /^(R\$\s*)?-?\d{1,3}([.,]?\d{3})*[.,]\d{2}$/i;

function dataIso(texto) {
  const t = String(texto || '').trim();
  const iso = t.match(RE_DATA_ISO);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const m = t.match(RE_DATA);
  if (!m) return '';
  return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2]}-${m[1]}`;
}

const ehData = (c) => Boolean(dataIso(c));
const ehDinheiro = (c) => RE_DINHEIRO.test(String(c || '').trim());

function colunasDoCabecalho(celulas) {
  const achar = (re) => celulas.findIndex((c) => re.test(norm(c)));
  let numero = achar(/FATURA|TITULO|DUPLICATA/);
  if (numero < 0) numero = achar(/DOCUMENTO|^DOC|NUMERO|^NRO|^N[º°O.]/);
  return { numero, vencimento: achar(/VENC/), valor: achar(/VALOR|SALDO|MONTANTE|TOTAL/) };
}

function itemDaLinhaSemCabecalho(celulas) {
  const numero = celulas.find((c) => digitos(c) && !ehData(c) && !ehDinheiro(c)) || '';
  const datas = celulas.filter(ehData);
  const valores = celulas.filter(ehDinheiro);
  // Duas datas numa linha costumam ser emissao e vencimento, nessa ordem.
  return { numero, vencimento: datas.at(-1) || '', valor: valores.at(-1) || '' };
}

// Le a lista colada. Aceita numeros soltos (um por linha, virgula, ponto e virgula ou espaco) e
// tabela copiada do Excel/e-mail (com ou sem cabecalho). Vencimento e valor sao opcionais.
export function parseListaFaturas(texto = '') {
  const linhas = String(texto || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const brutos = [];
  const tabular = String(texto).includes('\t') || (linhas.length > 1 && linhas.filter((l) => l.includes(';')).length > 1);
  if (tabular) {
    const separador = String(texto).includes('\t') ? '\t' : ';';
    const tabela = linhas.map((l) => l.split(separador).map((c) => c.trim()));
    const cab = colunasDoCabecalho(tabela[0]);
    const temCabecalho = !digitos(tabela[0].join('')) || cab.numero >= 0;
    (temCabecalho ? tabela.slice(1) : tabela).forEach((celulas) => {
      if (temCabecalho && cab.numero >= 0) {
        brutos.push({ numero: celulas[cab.numero], vencimento: celulas[cab.vencimento] || '', valor: celulas[cab.valor] || '' });
      } else brutos.push(itemDaLinhaSemCabecalho(celulas));
    });
  } else {
    linhas.forEach((linha) => {
      const partes = linha.split(/\s+/);
      if (partes.length > 1 && partes.some((p) => ehData(p) || ehDinheiro(p))) brutos.push(itemDaLinhaSemCabecalho(partes));
      else linha.split(/[\s,;]+/).forEach((numero) => brutos.push({ numero, vencimento: '', valor: '' }));
    });
  }
  const porNumero = new Map();
  let repetidosNaLista = 0;
  brutos.forEach((b) => {
    const comparavel = numeroComparavel(b.numero);
    if (!comparavel) return;
    if (porNumero.has(comparavel)) { repetidosNaLista += 1; return; }
    const valor = b.valor ? parseNumeroPlanilha(b.valor, null) : null;
    porNumero.set(comparavel, { numero: String(b.numero).trim(), comparavel, vencimento: dataIso(b.vencimento), valor });
  });
  return { itens: [...porNumero.values()], repetidosNaLista };
}

// Funcao que diz se uma fatura e da transportadora escolhida: pelo nome ou pela raiz do CNPJ (filiais).
export function criarFiltroTransportadora(faturas = [], transportadora = '') {
  if (!transportadora) return () => true;
  const alvo = norm(transportadora);
  const raizes = new Set(faturas.filter((f) => norm(f.transportadora) === alvo)
    .map((f) => obterRaizCnpj(f.cnpj_transportadora)).filter(raizCnpjValida));
  return (f) => norm(f.transportadora) === alvo || raizes.has(obterRaizCnpj(f.cnpj_transportadora));
}

const inativa = (f) => ['CANCELADA', 'SUBSTITUIDA'].includes(f.status);
const linhaDaFatura = (fatura, extra = {}) => ({ id: String(fatura.id), fatura, numero: String(fatura.numero_fatura || ''), repetida: 1, ...extra });

export const nomeAuditor = (f) => String(f?.auditor_nome || '').trim() || 'Sem auditor';

// ---- Auditores: o mesmo auditor gravado com nomes diferentes ("Paulo Ricardo" x "Paulo Ricardo dos Santos") ----
// Junta pelo e-mail e, depois, o nome curto ao completo quando o curto esta contido nele (mesmo primeiro
// nome, ignorando da/de/dos) e so existe uma pessoa possivel. Rotulo: o nome mais completo.
const PARTICULAS = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);
const tokensNome = (nome) => String(nome || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((t) => t && !PARTICULAS.has(t));
export function criarUnificadorAuditores(faturas = []) {
  const grafias = new Map(); // chave -> Map(grafia original -> qtd)
  const emails = new Map(); // chave -> Set(email)
  faturas.forEach((f) => {
    const nome = String(f?.auditor_nome || '').trim();
    const chave = tokensNome(nome).join(' ');
    if (!chave) return;
    if (!grafias.has(chave)) { grafias.set(chave, new Map()); emails.set(chave, new Set()); }
    grafias.get(chave).set(nome, (grafias.get(chave).get(nome) || 0) + 1);
    const email = String(f.auditor_email || '').trim().toLowerCase();
    if (email) emails.get(chave).add(email);
  });
  const pai = new Map([...grafias.keys()].map((c) => [c, c]));
  const raiz = (c) => { while (pai.get(c) !== c) c = pai.get(c); return c; };
  const unir = (a, b) => { const ra = raiz(a); const rb = raiz(b); if (ra !== rb) pai.set(ra, rb); };
  const porEmail = new Map();
  emails.forEach((set, c) => set.forEach((e) => { if (porEmail.has(e)) unir(c, porEmail.get(e)); else porEmail.set(e, c); }));
  // Do mais completo para o mais curto: quando o curto for avaliado, os longos ja estao agrupados.
  const chaves = [...grafias.keys()].sort((a, b) => b.split(' ').length - a.split(' ').length);
  chaves.forEach((curto) => {
    const tc = curto.split(' ');
    const destinos = new Set(chaves.filter((longo) => {
      const tl = longo.split(' ');
      return longo !== curto && tl.length > tc.length && tl[0] === tc[0] && tc.every((t) => tl.includes(t));
    }).map(raiz));
    destinos.delete(raiz(curto));
    if (destinos.size === 1) unir(curto, [...destinos][0]);
  });
  const membros = new Map();
  chaves.forEach((c) => { const r = raiz(c); membros.set(r, [...(membros.get(r) || []), c]); });
  const rotuloDaChave = new Map();
  membros.forEach((cs) => {
    const total = (c) => [...grafias.get(c).values()].reduce((s, n) => s + n, 0);
    const melhor = [...cs].sort((a, b) => b.split(' ').length - a.split(' ').length || b.length - a.length || total(b) - total(a))[0];
    const grafia = [...grafias.get(melhor)].sort((a, b) => b[1] - a[1])[0][0];
    cs.forEach((c) => rotuloDaChave.set(c, grafia));
  });
  const canonico = (nome) => rotuloDaChave.get(tokensNome(nome).join(' ')) || String(nome || '').trim() || 'Sem auditor';
  const porEmailRotulo = new Map([...porEmail].map(([e, c]) => [e, rotuloDaChave.get(c)]));
  return {
    nome: (f) => canonico(f?.auditor_nome),
    canonico,
    // Nome unificado de quem esta logado (pelo e-mail ou pelo nome).
    doUsuario: ({ nome, email } = {}) => porEmailRotulo.get(String(email || '').trim().toLowerCase()) || rotuloDaChave.get(tokensNome(nome).join(' ')) || '',
    opcoes: [...new Set([...rotuloDaChave.values()])].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    grafiasDe: (rotulo) => [...rotuloDaChave].filter(([, r]) => r === rotulo).flatMap(([c]) => [...grafias.get(c).keys()]),
  };
}

// Monta as linhas do diagnostico. Com lista: uma linha por numero colado (mais de uma so se o numero
// existir em faturas ativas diferentes). Sem lista: todas as faturas da transportadora escolhida.
// Auditor: so as faturas dele. Escolhido sozinho (ou "todos", visao do gestor), sem lista e sem transportadora, mostra as que
// ainda esta tratando: nao pagas (protocolo, Fenix, previsao...), mais as canceladas para o card delas.
export function montarLinhasDiagnostico({ itens = [], faturas = [], transportadora = '', auditor = '', todos = false, filtroTransportadora = null, nomeDoAuditor = nomeAuditor }) {
  const daTransportadora = filtroTransportadora || criarFiltroTransportadora(faturas, transportadora);
  const doAuditor = (f) => !auditor || nomeDoAuditor(f) === auditor;
  if (!itens.length) {
    if (transportadora) return faturas.filter((f) => daTransportadora(f) && doAuditor(f)).map((f) => linhaDaFatura(f));
    if (!auditor && !todos) return [];
    // As canceladas e as baixadas entram tambem: ficam fora da lista e so aparecem no card delas.
    return faturas.filter((f) => doAuditor(f) && (inativa(f) || ['ABERTA', 'BAIXADA'].includes(situacaoPagamento(f)))).map((f) => linhaDaFatura(f));
  }
  const indice = new Map();
  faturas.forEach((f) => {
    const n = numeroComparavel(f.numero_fatura);
    if (n) indice.set(n, [...(indice.get(n) || []), f]);
  });
  const linhas = [];
  itens.forEach((item) => {
    // "12345-1" ou "12345/1" colado com a serie junto: tenta tambem so o numero.
    const semSerie = numeroComparavel(item.numero.replace(/[-/]\d{1,3}$/, ''));
    const candidatas = indice.get(item.comparavel) || indice.get(semSerie) || [];
    const daEscolhida = candidatas.filter(daTransportadora);
    // Numero de outro auditor sai da lista; o nao localizado fica (nao da para saber de quem e).
    if (daEscolhida.length && !daEscolhida.some(doAuditor)) return;
    if (!daEscolhida.length) {
      linhas.push({
        id: `lista-${item.comparavel}`, fatura: null, numero: item.numero, valorLista: item.valor, vencimentoLista: item.vencimento, repetida: 0,
        outrasTransportadoras: [...new Set(candidatas.map((f) => f.transportadora).filter(Boolean))],
      });
      return;
    }
    const ativas = daEscolhida.filter((f) => doAuditor(f) && !inativa(f));
    const escolhidas = ativas.length ? ativas : daEscolhida.filter(doAuditor);
    escolhidas.forEach((fatura) => {
      const diferencaLista = item.valor == null ? null : Number((Number(fatura.valor_fatura || 0) - item.valor).toFixed(2));
      linhas.push(linhaDaFatura(fatura, { numero: String(fatura.numero_fatura || item.numero), valorLista: item.valor, vencimentoLista: item.vencimento, repetida: escolhidas.length, diferencaLista }));
    });
  });
  return linhas;
}

// Nome sem sufixo societario nem pontuacao: "Transportadora Fabris Ltda." -> "TRANSPORTADORA FABRIS".
const SUFIXOS_SOCIETARIOS = new Set(['LTDA', 'LTD', 'SA', 'S', 'A', 'ME', 'EPP', 'EIRELI', 'MEI', 'CIA', 'E', 'FILIAL', 'MATRIZ']);
export function nucleoNomeTransportadora(nome) {
  const palavras = norm(nome).replace(/[^A-Z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  while (palavras.length > 1 && SUFIXOS_SOCIETARIOS.has(palavras[palavras.length - 1])) palavras.pop();
  return palavras.join(' ');
}

// ---- Uma transportadora so, mesmo com nomes e CNPJs diferentes nas faturas ----
// cadastroPorRaiz: Map(raiz -> { id, nome }) do cadastro (CNPJ principal, origens e CNPJs adicionais).
// Chave da fatura: transportadora do cadastro dona da raiz; sem cadastro, a propria raiz; sem CNPJ, o nome.
export function criarAgrupadorTransportadoras(faturas = [], cadastroPorRaiz = new Map()) {
  const chaveBruta = (f) => {
    const raiz = obterRaizCnpj(f.cnpj_transportadora);
    if (raizCnpjValida(raiz) && !/^0+$/.test(raiz)) return cadastroPorRaiz.has(raiz) ? `T:${cadastroPorRaiz.get(raiz).id}` : `R:${raiz}`;
    return '';
  };
  // Fatura sem CNPJ vai para o grupo de quem usa o mesmo nome.
  const chavePorNome = new Map();
  faturas.forEach((f) => { const c = chaveBruta(f); const n = norm(f.transportadora); if (c && n && !chavePorNome.has(n)) chavePorNome.set(n, c); });
  const chaveInicial = (f) => chaveBruta(f) || chavePorNome.get(norm(f.transportadora)) || `N:${norm(f.transportadora)}`;
  const nomeCadastro = new Map([...cadastroPorRaiz.values()].map((t) => [`T:${t.id}`, String(t.nome || '').trim()]));
  const contarNomes = (chaveFn) => {
    const mapa = new Map();
    faturas.forEach((f) => {
      const nome = String(f.transportadora || '').trim();
      if (!nome) return;
      const c = chaveFn(f);
      if (!mapa.has(c)) mapa.set(c, new Map());
      mapa.get(c).set(nome, (mapa.get(c).get(nome) || 0) + 1);
    });
    return mapa;
  };
  const rotuloDoGrupo = (c, nomes) => nomeCadastro.get(c) || [...nomes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  // Grupos (CNPJs/cadastros diferentes) com o mesmo nome a menos de LTDA, S/A, ME, EIRELI... viram um so,
  // senao "TRANSPORTADORA FABRIS" e "TRANSPORTADORA FABRIS LTDA" dividem as informacoes.
  const iniciais = contarNomes(chaveInicial);
  const totalDe = (nomes) => [...nomes.values()].reduce((s, n) => s + n, 0);
  const grupoPorNucleo = new Map();
  [...iniciais].sort((a, b) => (b[0].startsWith('T:') - a[0].startsWith('T:')) || totalDe(b[1]) - totalDe(a[1]))
    .forEach(([c, nomes]) => {
      const nucleo = nucleoNomeTransportadora(rotuloDoGrupo(c, nomes));
      if (nucleo && !grupoPorNucleo.has(nucleo)) grupoPorNucleo.set(nucleo, c);
    });
  const chaveFinal = new Map();
  iniciais.forEach((nomes, c) => { chaveFinal.set(c, grupoPorNucleo.get(nucleoNomeTransportadora(rotuloDoGrupo(c, nomes))) || c); });
  const chaveDaFatura = (f) => { const c = chaveInicial(f); return chaveFinal.get(c) || c; };
  const nomesPorChave = contarNomes(chaveDaFatura);
  const rotulos = new Map();
  nomesPorChave.forEach((nomes, c) => { rotulos.set(c, rotuloDoGrupo(c, nomes)); });
  const opcoes = [...rotulos].map(([chave, rotulo]) => ({ chave, rotulo, nomes: [...nomesPorChave.get(chave).keys()] }))
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
  const chavePorRotulo = new Map(opcoes.map((o) => [norm(o.rotulo), o.chave]));
  // Rotulo escolhido (ou nome antigo salvo na sessao) -> filtro das faturas do grupo.
  const filtro = (rotulo) => {
    if (!rotulo) return () => true;
    const chave = chavePorRotulo.get(norm(rotulo)) || opcoes.find((o) => o.nomes.some((n) => norm(n) === norm(rotulo)))?.chave;
    return chave ? (f) => chaveDaFatura(f) === chave : criarFiltroTransportadora(faturas, rotulo);
  };
  return { opcoes, chaveDaFatura, filtro };
}

// ---- Faturas duplicadas: mesma fatura importada mais de uma vez ----
// Mesmo numero, mesmo valor (centavos) e mesma emissao, ativas. Fica uma (a principal); as outras sao
// duplicadas e saem dos totais. Duplicada so quando e da mesma transportadora (mesma chave do agrupador)
// ou quando a principal ja esta paga (a mesma fatura foi paga em outro CNPJ ainda nao cadastrado).
const pesoPrincipal = (f) => [
  String(f.status || '').startsWith('PAGA') ? 1 : 0,
  f.partida || f.lancamento_financeiro ? 1 : 0,
  STATUS_LIBERADAS.has(f.status) ? 1 : 0,
  Number(f.ctes_auditados || 0),
];
function compararPrincipal(a, b) {
  const pa = pesoPrincipal(a);
  const pb = pesoPrincipal(b);
  for (let i = 0; i < pa.length; i += 1) if (pa[i] !== pb[i]) return pb[i] - pa[i];
  return String(a.created_at || '').localeCompare(String(b.created_at || '')) || String(a.id).localeCompare(String(b.id));
}
export function detectarDuplicadas(faturas = [], chaveDaFatura = (f) => obterRaizCnpj(f.cnpj_transportadora) || norm(f.transportadora)) {
  const grupos = new Map();
  faturas.forEach((f) => {
    if (inativa(f)) return;
    const numero = numeroComparavel(f.numero_fatura) || norm(f.numero_fatura);
    const valor = Math.round(Number(f.valor_fatura || 0) * 100);
    if (!numero || !valor) return;
    const k = `${numero}|${valor}|${String(f.data_emissao || '').slice(0, 10)}`;
    grupos.set(k, [...(grupos.get(k) || []), f]);
  });
  const duplicadas = new Map();
  grupos.forEach((lista) => {
    if (lista.length < 2) return;
    const ordenadas = [...lista].sort(compararPrincipal);
    const pendentes = [...ordenadas];
    while (pendentes.length) {
      const principal = pendentes.shift();
      const paga = String(principal.status || '').startsWith('PAGA');
      for (let i = pendentes.length - 1; i >= 0; i -= 1) {
        const f = pendentes[i];
        const mesma = chaveDaFatura(f) === chaveDaFatura(principal);
        if (mesma || (paga && !String(f.status || '').startsWith('PAGA'))) {
          duplicadas.set(f.id, { principal, motivo: mesma ? 'MESMA_TRANSPORTADORA' : 'PAGA_EM_OUTRO_CNPJ' });
          pendentes.splice(i, 1);
        }
      }
    }
  });
  return duplicadas;
}

const STATUS_LIBERADAS = new Set(['PRONTA_PARA_PAGAMENTO', 'LIBERADA_COM_DESCONTO', 'ENVIADA_AO_FINANCEIRO', 'TRATADA']);

// Auditoria "exata": os numeros gravados na fatura (ctes_auditados) podem estar velhos; a tela da fatura conta os CT-es
// de verdade (calculados = com calculo > 0). exato = { total, calculados } de resumirFaturasExato. Lista (Faturas) e
// Diagnostico usam esta sobreposicao para mostrar o MESMO numero da tela da fatura.
export function sobreporAuditoriaExata(f, exato) {
  if (!f || !exato) return f;
  return { ...f, ctes_totais: Number(exato.total || 0), ctes_auditados: Number(exato.calculados || 0), ctes_conferidos: true };
}

export function situacaoAuditoria(f) {
  if (inativa(f)) return 'CANCELADA';
  if (String(f.status || '').startsWith('PAGA') || STATUS_LIBERADAS.has(f.status)) return 'LIBERADA';
  if (f.status === 'AGUARDANDO_APROVACAO_GESTAO') return 'GESTAO';
  // Contestada = o fornecedor ja respondeu ao laudo: segue no ciclo do fornecedor (nao volta a "Auditar").
  if (['AGUARDANDO_TRANSPORTADORA', 'AGUARDANDO_NOVA_FATURA'].includes(f.status) || ['ENVIADO', 'CONTESTADO'].includes(f.confirmacao_transportador_status)) return 'FORNECEDOR';
  const total = Number(f.ctes_totais || 0);
  const auditados = Number(f.ctes_auditados || 0);
  // Marcada como conferida pela contagem exata? Se a fatura diz "completa" mas ainda nao foi conferida, nao afirma.
  if (total > 0 && auditados >= total) return f.ctes_conferidos === false ? 'VERIFICANDO' : 'AUDITADA';
  return auditados > 0 ? 'PARCIAL' : 'NAO_AUDITADA';
}

// Baixa de saneamento: fatura antiga em aberto que nao devemos mais (marcada na tela). Fica so no card "Baixados".
export const faturaBaixada = (f) => Boolean(f?.baixada_saneamento);

export function situacaoPagamento(f) {
  if (inativa(f)) return 'CANCELADA';
  if (faturaBaixada(f)) return 'BAIXADA';
  if (estornadaSemRelancamento(f)) return 'ESTORNADA';
  if (f.status === 'PAGA_COM_DIVERGENCIA') return 'PAGA_DIVERGENTE';
  return String(f.status || '').startsWith('PAGA') ? 'PAGA' : 'ABERTA';
}

// Fila de protocolo por auditor: faturas em aberto (nao pagas, nao estornadas, nao canceladas) ja lancadas ou
// em agrupamento manual. Uma linha por fatura, ordenada por auditor e vencimento; resumo por auditor.
export function montarFilaProtocolo(linhas = []) {
  const vistas = new Set();
  const fila = linhas.filter((l) => {
    const f = l.fatura;
    if (!f || situacaoPagamento(f) !== 'ABERTA' || !(faturaLancada(f) || agrupamentoManual(f))) return false;
    if (vistas.has(f.id)) return false;
    vistas.add(f.id);
    return true;
  }).sort((a, b) => String(a.auditor || '').localeCompare(String(b.auditor || ''), 'pt-BR')
    || String(a.fatura.data_vencimento || '9999').localeCompare(String(b.fatura.data_vencimento || '9999'))
    || String(a.fatura.numero_fatura || '').localeCompare(String(b.fatura.numero_fatura || ''), 'pt-BR', { numeric: true }));
  const porAuditor = new Map();
  fila.forEach((l) => {
    const atual = porAuditor.get(l.auditor) || { auditor: l.auditor, quantidade: 0, valor: 0 };
    atual.quantidade += 1;
    atual.valor = Number((atual.valor + Number(l.fatura.valor_fatura || 0)).toFixed(2));
    porAuditor.set(l.auditor, atual);
  });
  return { fila, resumoPorAuditor: [...porAuditor.values()] };
}

const STATUS_DIVERGENCIA_EM_TRATATIVA = new Set(['COM_DIVERGENCIA', 'AGUARDANDO_TRANSPORTADORA', 'AGUARDANDO_NOVA_FATURA', 'AGUARDANDO_APROVACAO_GESTAO']);
export const ROTULO_RESULTADO_AUDITORIA = {
  NAO_INICIADA: 'Não iniciada', EM_CONFERENCIA: 'Em conferência', SEM_DIVERGENCIA: 'Sem divergência',
  COM_DIVERGENCIA: 'Com divergência', DIVERGENCIA_EM_TRATATIVA: 'Divergência em tratativa', DIVERGENCIA_TRATADA: 'Divergência tratada',
};

// Progresso (CT-es auditados x totais) e resultado da auditoria sao coisas diferentes: uma conferencia concluida
// pode continuar com divergencia em tratativa. Valores: cobrado = valor da fatura; diferenca = o apurado pela
// auditoria (campo diferenca ou total a descontar); apurado = cobrado - diferenca.
export function resultadoAuditoria(f) {
  if (!f) return null;
  const totais = Number(f.ctes_totais || 0);
  const auditados = Number(f.ctes_auditados || 0);
  const pendentes = Math.max(0, totais - auditados);
  const cobrado = Number(f.valor_fatura || 0);
  // Sem conferencia concluida o campo diferenca da fatura nao e' resultado de auditoria (pode vir de importacao):
  // so vale quando todos os CT-es foram auditados.
  const concluida = auditados > 0 && pendentes === 0;
  const diferenca = concluida ? Number(Number(f.diferenca ?? f.auditoria_total_descontar ?? 0).toFixed(2)) : 0;
  const divergentes = Number(f.ctes_divergentes || 0);
  const semTabela = Number(f.ctes_sem_tabela || 0);
  const semCalculo = Number(f.ctes_sem_calculo || 0);
  const temDivergencia = divergentes > 0 || Math.abs(diferenca) > TOLERANCIA_VALOR_LISTA;
  const tratada = ['TRATADA', 'LIBERADA_COM_DESCONTO', 'PAGA_COM_DESCONTO', 'PAGA_COM_DIVERGENCIA'].includes(f.status);
  let resultado;
  if (!auditados) resultado = 'NAO_INICIADA';
  else if (pendentes > 0) resultado = 'EM_CONFERENCIA';
  else if (!temDivergencia) resultado = 'SEM_DIVERGENCIA';
  else if (tratada) resultado = 'DIVERGENCIA_TRATADA';
  else if (STATUS_DIVERGENCIA_EM_TRATATIVA.has(f.status) || f.confirmacao_transportador_status === 'ENVIADO') resultado = 'DIVERGENCIA_EM_TRATATIVA';
  else resultado = 'COM_DIVERGENCIA';
  const motivo = semTabela > 0 ? `${semTabela} CT-e sem tabela` : semCalculo > 0 ? `${semCalculo} CT-e sem cálculo` : divergentes > 0 ? `${divergentes} CT-e divergente(s)` : '';
  return { resultado, rotulo: ROTULO_RESULTADO_AUDITORIA[resultado], totais, auditados, pendentes, cobrado, apurado: Number((cobrado - diferenca).toFixed(2)), diferenca, motivo };
}

// Pagas com desconto: status PAGA_COM_DESCONTO com pagamento confirmado (partida) e valor pago/desconto.
export const pagaComDesconto = (f) => Boolean(f) && f.status === 'PAGA_COM_DESCONTO' && (f.pagamento_confirmado === true || Boolean(f.partida));

// Fatura ainda em aberto para o acompanhamento financeiro: ativa, nao paga e sem estorno sem relancamento.
export const emAbertoFinanceiro = (f) => Boolean(f) && !inativa(f) && situacaoPagamento(f) === 'ABERTA';

export const faturaLancada = (f) => Boolean(f.partida || f.lancamento_financeiro || situacaoPagamento(f).startsWith('PAGA'));

export const enviadaErp = (f) => Boolean(f.data_envio_erp);
// Contingencia: fatura que vai para protocolo por agrupamento manual (fora do AMD).
export const agrupamentoManual = (f) => Boolean(f?.agrupamento_manual);

// Ha transportadora cujo SAP so tem partida por CT-e (Referencia "numero-serie"), sem linha com o numero
// da fatura: com todos os CT-es lancados a fatura nao e erro de envio.
export function situacaoEnvioErp(linha) {
  const f = linha.fatura;
  if (!f) return '';
  if (!enviadaErp(f)) return 'NAO_ENVIADA';
  if (faturaLancada(f)) return 'COM_PARTIDA';
  const ctes = situacaoCtes(linha.ctes);
  if (ctes === 'VERIFICANDO') return 'VERIFICANDO';
  return ctes === 'TODOS' ? 'PARTIDA_NOS_CTES' : 'SEM_PARTIDA';
}

// So o que ainda sera pago tem faixa de vencimento.
export function faixaDiagnostico(f, referencia = new Date()) {
  if (estornadaSemRelancamento(f)) return 'ESTORNADA';
  if (situacaoPagamento(f) !== 'ABERTA') return 'ENCERRADA';
  const dias = diasAte(f.data_vencimento, referencia);
  if (dias == null) return 'SEM_DATA';
  if (dias < 0) return 'VENCIDA';
  if (dias <= 1) return 'HOJE_AMANHA';
  return dias <= 7 ? 'ATE_7' : 'MAIS_7';
}

// Fatura fora da plataforma nao tem registro de pagamento: conta como em aberto.
export const situacaoPagamentoLinha = (l) => (l.fatura ? situacaoPagamento(l.fatura) : 'ABERTA');

// Faixa da linha; a fatura nao localizada usa o vencimento informado na lista colada.
export function faixaDaLinha(l, referencia = new Date()) {
  if (l.fatura) return faixaDiagnostico(l.fatura, referencia);
  return l.vencimentoLista ? faixaDiagnostico({ data_vencimento: l.vencimentoLista }, referencia) : 'NAO_LOCALIZADA';
}

export const FAIXAS_A_VENCER = ['HOJE_AMANHA', 'ATE_7', 'MAIS_7'];

// Previsao vigente do Financeiro. Vale para a fila normal ou para a contingencia manual e nunca
// comprova pagamento: some apenas quando a confirmacao efetiva encerra a fatura.
export const previsaoPagamento = (f) => (f && situacaoPagamento(f) === 'ABERTA' ? String(f.data_previsao_pagamento || '').slice(0, 10) : '');

// SEM_PREVISAO, PREVISTA (hoje ou adiante) ou ATRASADA (a data combinada passou e nao pagou).
export function situacaoPrevisao(f, referencia = new Date()) {
  const data = previsaoPagamento(f);
  if (!data) return 'SEM_PREVISAO';
  const dias = diasAte(data, referencia);
  return dias != null && dias < 0 ? 'ATRASADA' : 'PREVISTA';
}

// Identificacao do CT-e no SAP: emitente e serie saem da chave de acesso (e o CNPJ da filial que emitiu).
// CNPJ com digitos verificadores corretos. Importacoes sem chave gravaram lixo em cnpj_emissor (ex.: 00000000013713):
// nesse caso o CT-e vale pelo CNPJ da transportadora, senao nunca casa com a partida do SAP.
export function cnpjValido(valor) {
  const d = digitos(valor);
  if (d.length !== 14 || /^(\d)+$/.test(d)) return false;
  const dv = (base) => {
    let soma = 0; let peso = base.length - 7;
    for (const n of base) { soma += Number(n) * peso; peso = peso === 2 ? 9 : peso - 1; }
    const r = soma % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(d.slice(0, 12)) === Number(d[12]) && dv(d.slice(0, 13)) === Number(d[13]);
}

export function identificacaoSapDoCte(item = {}) {
  const chave = digitos(item.chave_cte);
  const temChave = chave.length === 44;
  return {
    cnpj: cnpj14(temChave ? chave.slice(6, 20) : (cnpjValido(item.cnpj_emissor) ? item.cnpj_emissor : item.cnpj_transportadora)),
    numero: String(Number(digitos(item.numero_cte) || (temChave ? chave.slice(25, 34) : 0))),
    serie: temChave ? serieDaChave(chave) : String(Number(digitos(item.serie_cte) || 0)),
  };
}

// Resumo dos CT-es de uma fatura contra as linhas SAP (Map chaveCasamento -> linhas).
export function resumirCtesFatura(detalhes = [], lancamentosPorChave = new Map(), comprasPorChave = null) {
  const vistos = new Set();
  // itens: todos os CT-es da fatura (com partida, sem partida, NFS-e) para a planilha completa.
  // fenix: CT-es compensados pela partida Fenix (compensacao nao paga): travam a escrituracao da fatura.
  // compensados: CT-es com partida lancada que ja tem documento de compensacao (Fenix ou qualquer outro): travam o envio ao SAP pelo OMS.
  // compras: CT-es cujo remetente (expedidor) e fornecedor de compras. null = cadastro nao carregado (verificando).
  const resumo = { total: 0, lancados: 0, nfse: 0, itens: [], semPartida: [], valorSemPartida: 0, fenix: [], valorFenix: 0, compensados: [], compras: comprasPorChave ? [] : null, valorCompras: 0 };
  detalhes.forEach((item) => {
    if (item.excluido_da_versao === true) return;
    const unico = digitos(item.chave_cte) || `${digitos(item.numero_cte)}-${item.serie_cte || ''}`;
    if (vistos.has(unico)) return;
    vistos.add(unico);
    const base = { numero_cte: item.numero_cte, serie_cte: item.serie_cte, chave_cte: item.chave_cte, valor_frete: Number(item.valor_frete || 0) };
    const fornecedorCompra = comprasPorChave?.get(digitos(item.chave_cte));
    if (fornecedorCompra) {
      resumo.compras.push({ ...base, cnpj_fornecedor: fornecedorCompra.cnpj, fornecedor: fornecedorCompra.nome, codigo_fornecedor: fornecedorCompra.codigo, fornecedor_ativo: fornecedorCompra.ativo });
      resumo.valorCompras += base.valor_frete;
    }
    if (ehLinhaNfse(item)) { resumo.nfse += 1; resumo.itens.push({ ...base, situacao: 'NFSE' }); return; }
    resumo.total += 1;
    const linhasSap = lancamentosPorChave.get(chaveCasamentoCte(identificacaoSapDoCte(item))) || [];
    const situacao = situacaoLancamentoCte(linhasSap);
    if (situacao.lancado) {
      resumo.lancados += 1;
      const fenix = linhaFenixDoCte(linhasSap);
      const compensada = linhasSap.find((l) => Number(l.montante || 0) < 0 && String(l.documento_compensacao || '').trim());
      if (compensada) resumo.compensados.push({ ...base, partida: compensada.lancamento_contabil, documento_compensacao: compensada.documento_compensacao, data_compensacao: compensada.data_compensacao || null, fenix: Boolean(fenix) });
      resumo.itens.push({ ...base, situacao: 'COM_PARTIDA', lancamento_contabil: situacao.lancamento_contabil, data_lancamento: situacao.data_lancamento, valor_lancado: situacao.valor_lancado, fenix: Boolean(fenix) });
      if (fenix) {
        resumo.fenix.push({
          ...base, partida: fenix.lancamento_contabil, documento_compensacao: fenix.documento_compensacao, data_compensacao: fenix.data_compensacao || null,
          data_lancamento: fenix.data_lancamento || null, montante: Math.abs(Number(fenix.montante || 0)), empresa: fenix.empresa || '', codigo_fornecedor: fenix.codigo_fornecedor || '', fornecedor: fenix.fornecedor || '',
        });
        resumo.valorFenix += Number(item.valor_frete || 0);
      }
      return;
    }
    resumo.itens.push({ ...base, situacao: situacao.estornado ? 'ESTORNADO' : 'SEM_PARTIDA' });
    resumo.semPartida.push({ ...base, estornado: situacao.estornado });
    resumo.valorSemPartida += Number(item.valor_frete || 0);
  });
  resumo.valorSemPartida = Number(resumo.valorSemPartida.toFixed(2));
  resumo.valorFenix = Number(resumo.valorFenix.toFixed(2));
  resumo.valorCompras = Number(resumo.valorCompras.toFixed(2));
  return resumo;
}

// Envio ao SAP pelo OMS (VLOG-3813): so com TODOS os CT-es com partida no SAP e nenhuma partida compensada
// (Fenix ou qualquer compensacao). NFS-e nao tem partida de CT-e (vale a MIRO): nao entra na conta.
export function aptidaoEnvioSap(resumo) {
  if (!resumo) return { apta: false, verificado: false, pendentes: [], mensagem: 'CT-es ainda nao conferidos no SAP.' };
  if (!resumo.total && !resumo.nfse) return { apta: false, verificado: true, pendentes: [], mensagem: 'fatura sem CT-es vinculados.' };
  const pendentes = [
    ...(resumo.semPartida || []).map((c) => ({ ...c, motivo: c.estornado ? 'partida estornada' : 'sem partida' })),
    ...(resumo.compensados || []).map((c) => ({ ...c, motivo: c.fenix ? 'partida compensada pela Fênix' : 'partida compensada' })),
  ];
  if (!pendentes.length) return { apta: true, verificado: true, pendentes, mensagem: '' };
  const grupos = new Map();
  pendentes.forEach((c) => grupos.set(c.motivo, [...(grupos.get(c.motivo) || []), c.numero_cte || c.chave_cte]));
  const texto = [...grupos].map(([motivo, nums]) => `${nums.length} CT-e(s) com ${motivo}: ${nums.slice(0, 15).join(', ')}${nums.length > 15 ? ` +${nums.length - 15}` : ''}`).join('; ');
  return { apta: false, verificado: true, pendentes, mensagem: texto };
}

// Situacao da fatura na integracao com o OMS/SAP, a partir do ultimo envio (l.oms) e do resumo dos CT-es (l.ctes).
export const STATUS_LIBERADAS_OMS = new Set(['PRONTA_PARA_PAGAMENTO', 'LIBERADA_COM_DESCONTO', 'ENVIADA_AO_FINANCEIRO']);
export const ROTULO_OMS = {
  SEM_ID: 'Sem Id do OMS', NAO_LIBERADA: 'Não liberada', VERIFICANDO: 'Conferindo partidas', BLOQUEADA_PARTIDA: 'Bloqueada (partida)',
  LANCADA: 'Já lançada no SAP', APTA: 'Apta, não enviada', AGUARDANDO: 'Aguardando OMS', FILA: 'Na fila do SAP', ENVIADA: 'Enviada ao SAP', ERRO: 'Erro/recusada no OMS', PAGA: 'Paga',
};
export function situacaoOms(l) {
  const f = l?.fatura;
  if (!f || inativa(f)) return '';
  const e = l.oms;
  // Ja lancada (partida/lancamento na fatura): passou da fase de envio ao OMS, nao e apta nem bloqueada.
  if (faturaLancada(f) && !String(f.status || '').startsWith('PAGA') && !e?.sent_to_erp) return 'LANCADA';
  if (e) {
    if (e.sent_to_erp) return 'ENVIADA';
    if (e.outcome === 'queuedForErp' || e.outcome === 'alreadyReleased') return 'FILA';
    if (e.outcome === 'blocked' || ['recusado', 'erro'].includes(e.status) || e.oms_status === 'failed') return 'ERRO';
    if (['enviando', 'enviado'].includes(e.status)) return 'AGUARDANDO';
  }
  if (String(f.status || '').startsWith('PAGA')) return 'PAGA';
  if (!omsInvoiceIdValido(f.oms_invoice_id)) return 'SEM_ID';
  if (!STATUS_LIBERADAS_OMS.has(f.status)) return 'NAO_LIBERADA';
  if (!l.ctes) return 'VERIFICANDO';
  return aptidaoEnvioSap(l.ctes).apta ? 'APTA' : 'BLOQUEADA_PARTIDA';
}

// Data (dia local, AAAA-MM-DD, horario de Brasilia) do ultimo envio ao OMS da fatura.
export function dataLocalIso(valor, timeZone = 'America/Sao_Paulo') {
  if (!valor) return '';
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('sv-SE', { timeZone });
}
export const dataEnvioOms = (l) => dataLocalIso(l?.oms?.created_at);

// Resultado do ultimo envio ao OMS: FOI (OMS liberou: fila do SAP ou ja lida pelo SAP), NAO_FOI (recusado,
// bloqueado por trava do OMS ou falha) ou AGUARDANDO (enviado, sem resposta final ainda). '' = sem envio.
export const ROTULO_RESULTADO_ENVIO_OMS = { FOI: 'Foi para o SAP', AGUARDANDO: 'Aguardando o OMS', NAO_FOI: 'Não foi (erro/recusa)' };
// Com a fatura: se o SAP ja trouxe partida/lancamento (ou ha data de envio ao ERP), ela foi lancada mesmo que o
// ultimo envio tenha ficado com erro/recusa/sem resposta (ex.: lancada por outro caminho): conta como FOI.
export function resultadoEnvioOms(envio, fatura = null) {
  if (!envio) return '';
  if (envio.sent_to_erp || envio.outcome === 'queuedForErp' || envio.outcome === 'alreadyReleased') return 'FOI';
  if (fatura && (faturaLancada(fatura) || enviadaErp(fatura))) return 'FOI';
  if (envio.outcome === 'blocked' || ['recusado', 'erro'].includes(envio.status) || envio.oms_status === 'failed') return 'NAO_FOI';
  return 'AGUARDANDO';
}

// Ja foi para o SAP: na fila ou lida pelo SAP via OMS, ou com data de envio ao ERP (envio manual pelo Verum).
export const jaEnviadaAoSap = (l) => Boolean(l?.fatura) && (['FILA', 'ENVIADA'].includes(situacaoOms(l)) || enviadaErp(l.fatura));

export function situacaoCtes(resumo) {
  if (!resumo) return 'VERIFICANDO';
  if (!resumo.total) return resumo.nfse ? 'SO_NFSE' : 'SEM_CTES';
  if (resumo.lancados === resumo.total) return 'TODOS';
  return resumo.lancados ? 'PARCIAL' : 'NENHUM';
}

export const temFenix = (linha) => Boolean(linha?.ctes?.fenix?.length);

// Pedido de estorno da Fenix ao financeiro, antes do protocolo (marcacao feita na tela):
// A_ENVIAR -> AGUARDANDO (enviada ao financeiro) -> RETORNO (estorno feito: mandar protocolo) -> PROTOCOLO.
// O retorno vale pela marcacao manual ou sozinho, quando o SAP reimportado ja nao mostra a Fenix.
export const statusAjusteFenix = (f) => (['ENVIADO', 'RETORNADO'].includes(f?.fenix_ajuste_status) ? f.fenix_ajuste_status : '');

export function etapaFenix(linha) {
  const f = linha?.fatura;
  if (!f || inativa(f) || situacaoPagamento(f) !== 'ABERTA') return '';
  const status = statusAjusteFenix(f);
  if (!status) return temFenix(linha) ? 'A_ENVIAR' : '';
  if (agrupamentoManual(f)) return 'PROTOCOLO';
  if (status === 'RETORNADO') return 'RETORNO';
  // Sem o resumo dos CT-es ainda nao da para saber se o estorno chegou.
  return linha.ctes && !temFenix(linha) ? 'RETORNO' : 'AGUARDANDO';
}

const ROTULO_PAGAMENTO = { PAGA: 'Paga', PAGA_DIVERGENTE: 'Paga c/ divergência', CANCELADA: 'Cancelada', BAIXADA: 'Baixada (não devemos)' };

// Texto da coluna Pagamento: a fatura em aberto mostra tambem ate onde o lancamento chegou.
export function textoPagamentoLinha(linha) {
  const f = linha.fatura;
  if (!f) return 'Sem registro';
  const situacao = situacaoPagamento(f);
  if (situacao !== 'ABERTA') return ROTULO_PAGAMENTO[situacao];
  if (faturaLancada(f)) return 'Lançada, não paga';
  return situacaoCtes(linha.ctes) === 'TODOS' ? 'Lançada nos CT-es, não paga' : 'Não lançada';
}

// Onde a fatura em aberto esta parada (aguardando o que / quem). l.pend vem de carregarPendenciasExternas:
// autorizacoes de CT-e na fila (Suprimentos/Transporte) e respostas do fornecedor no portal sem validacao.
// Antes da liberacao manda a fila mais especifica; depois da liberacao, lancamento e pagamento.
export const ROTULO_ETAPA_PENDENCIA = {
  AUDITORIA: 'Na auditoria (auditar/tratar)',
  RESPOSTA_FORNECEDOR: 'Fornecedor respondeu: validar',
  FORNECEDOR: 'Aguardando resposta do fornecedor',
  NOVA_FATURA: 'Aguardando nova fatura',
  SUPRIMENTOS: 'Aguardando aprovação de Suprimentos',
  TRANSPORTE: 'Aguardando autorização do Transporte',
  GESTAO: 'Aguardando aprovação da gestão',
  LANCAMENTO: 'Liberada: aguardando lançamento',
  PAGAMENTO: 'Lançada: aguardando pagamento',
};
export const fornecedorRespondeu = (l) => {
  const p = l?.pend || {};
  return Number(p.respostasPendentes || 0) > 0 || Number(p.semNfPendentes || 0) > 0 || l?.fatura?.confirmacao_transportador_status === 'CONTESTADO';
};
// Status mostrado na tabela: fatura "aguardando transportadora" cujo CT-e foi enviado ao Transporte (ex.: dedicados)
// aguarda o Transporte, nao o fornecedor.
export function statusExibicaoFatura(l) {
  const f = l?.fatura;
  if (!f) return '-';
  if (f.status === 'AGUARDANDO_TRANSPORTADORA' && etapaPendencia(l) === 'TRANSPORTE') return 'AGUARDANDO TRANSPORTE';
  return String(f.status || '-').replaceAll('_', ' ');
}
export function etapaPendencia(l) {
  const f = l?.fatura;
  if (!f || inativa(f) || faturaBaixada(f) || situacaoPagamento(f) !== 'ABERTA') return '';
  const auditoriaAtual = situacaoAuditoria(f);
  if (auditoriaAtual === 'LIBERADA') return faturaLancada(f) || agrupamentoManual(f) ? 'PAGAMENTO' : 'LANCAMENTO';
  const p = l.pend || {};
  // Resposta de CT-e ainda sem validacao manda primeiro; a fatura so "contestada" (ja rejeitada e enviada ao Transporte)
  // passa a aguardar o Transporte.
  const respostaSemValidar = Number(p.respostasPendentes || 0) > 0 || Number(p.semNfPendentes || 0) > 0;
  if (respostaSemValidar) return 'RESPOSTA_FORNECEDOR';
  if (Number(p.transporte || 0) > 0) return 'TRANSPORTE';
  if (fornecedorRespondeu(l)) return 'RESPOSTA_FORNECEDOR';
  if (Number(p.suprimentos || 0) > 0) return 'SUPRIMENTOS';
  if (Number(p.transporte || 0) > 0) return 'TRANSPORTE';
  if (auditoriaAtual === 'GESTAO') return 'GESTAO';
  if (f.status === 'AGUARDANDO_NOVA_FATURA') return 'NOVA_FATURA';
  if (auditoriaAtual === 'FORNECEDOR') return 'FORNECEDOR';
  return 'AUDITORIA';
}

// O que falta fazer com a fatura, na ordem do fluxo.
export function proximaAcao(linha) {
  const f = linha.fatura;
  if (!f) return 'Localizar / importar a fatura';
  if (linha.duplicada) {
    const p = linha.duplicada.principal;
    return `Duplicada: vale a ${p.numero_fatura} de ${p.transportadora || '-'} (${String(p.status || '').startsWith('PAGA') ? 'já paga' : 'em aberto'}). Marcar como substituída`;
  }
  const auditoria = situacaoAuditoria(f);
  if (auditoria === 'CANCELADA') return 'Nenhuma (cancelada/substituída)';
  if (faturaBaixada(f)) return 'Nenhuma (baixada no saneamento)';
  if (situacaoPagamento(f) !== 'ABERTA') return 'Nenhuma (paga)';
  const fenix = etapaFenix(linha);
  if (fenix === 'A_ENVIAR') return 'Pedir estorno da compensação Fênix ao financeiro';
  if (fenix === 'AGUARDANDO') return 'Aguardar retorno do financeiro (Fênix)';
  if (fenix === 'RETORNO') return 'Mandar protocolo (Fênix ajustada)';
  if (agrupamentoManual(f) && !faturaLancada(f)) {
    const previsto = previsaoPagamento(f);
    return `Aguardar agrupamento manual do financeiro${previsto ? ` (pagamento previsto ${previsto.split('-').reverse().join('/')})` : ''}`;
  }
  if (situacaoEnvioErp(linha) === 'SEM_PARTIDA') return 'Verificar envio ao ERP (sem partida)';
  if (auditoria === 'NAO_AUDITADA' || auditoria === 'PARCIAL') return 'Auditar';
  if (auditoria === 'AUDITADA') return 'Tratar e liberar';
  const etapa = etapaPendencia(linha);
  const p = linha.pend || {};
  if (etapa === 'RESPOSTA_FORNECEDOR') {
    const partes = [p.respostasPendentes && `${p.respostasPendentes} resposta(s) de CT-e`, p.semNfPendentes && `${p.semNfPendentes} justificativa(s) de CT-e sem NF`].filter(Boolean);
    return `Validar resposta do fornecedor${partes.length ? ` (${partes.join(' + ')})` : ' (fatura contestada)'}`;
  }
  if (etapa === 'SUPRIMENTOS') return `Aguardar Suprimentos (${p.suprimentos} CT-e na fila)`;
  if (etapa === 'TRANSPORTE') return `Aguardar autorização do Transporte (${p.transporte} CT-e na fila)`;
  if (etapa === 'NOVA_FATURA') return 'Aguardar nova fatura do fornecedor';
  if (auditoria === 'FORNECEDOR') return 'Cobrar retorno do fornecedor';
  if (auditoria === 'GESTAO') return 'Aprovar na gestão';
  if (['PARCIAL', 'NENHUM'].includes(situacaoCtes(linha.ctes))) return 'Lançar CT-es sem partida';
  if (!faturaLancada(f)) return 'Lançar a fatura';
  const previsao = previsaoPagamento(f);
  return previsao ? `Aguardar pagamento (previsto ${previsao.split('-').reverse().join('/')})` : 'Aguardar pagamento';
}

// Apta à antecipação: não paga, ativa, valor de R$ 100 ou mais, 7 dias ou mais da emissão e 6 dias ou mais até o
// vencimento (precisa sobrar prazo para antecipar: fatura vencendo em poucos dias não entra).
// Já antecipada: Atribuição do SAP = "Cessão" (mesmo critério do bloco de antecipação dos boletos), não paga.
export const faturaAntecipada = (f) => Boolean(f) && /cess/i.test(String(f.atribuicao_sap || '').normalize('NFD').replace(/[̀-ͯ]/g, '')) && situacaoPagamento(f) === 'ABERTA';

// Marcada na tela como enviada para antecipação; vira "Já antecipada" quando o SAP traz a Cessão.
export const enviadaAntecipacao = (f) => Boolean(f?.antecipacao_enviada) && !faturaAntecipada(f) && situacaoPagamento(f) === 'ABERTA';

// Regra de antecipacao: valor minimo da fatura, minimo de dias desde a emissao e minimo de dias ate o vencimento
// (ate 6 dias antes do vencimento ainda pode antecipar).
export const ANTECIPACAO_VALOR_MINIMO = 100;
export const ANTECIPACAO_DIAS_MIN_EMISSAO = 7;
export const ANTECIPACAO_DIAS_MIN_VENCIMENTO = 6;

// Quem já foi enviada ou antecipada sai de "aptas".
export function aptaAntecipacao(f, referencia = new Date()) {
  if (!f || inativa(f) || situacaoPagamento(f) !== 'ABERTA' || faturaAntecipada(f) || f.antecipacao_enviada) return false;
  if (Number(f.valor_fatura || 0) < ANTECIPACAO_VALOR_MINIMO) return false;
  const desdeEmissao = f.data_emissao ? diasAte(f.data_emissao, referencia) : null;
  const ateVencimento = f.data_vencimento ? diasAte(f.data_vencimento, referencia) : null;
  if (desdeEmissao == null || ateVencimento == null) return false;
  return -desdeEmissao >= ANTECIPACAO_DIAS_MIN_EMISSAO && ateVencimento >= ANTECIPACAO_DIAS_MIN_VENCIMENTO;
}

// Tipo de documento da fatura pelo resumo dos itens: so CT-e, so NFS-e (nota fiscal de servico), mista ou sem itens.
// Antes do resumo carregar devolve VERIFICANDO (nao entra em nenhum card de antecipacao ate saber).
export function tipoDocumentoFatura(resumoCtes) {
  if (!resumoCtes) return 'VERIFICANDO';
  const ctes = Number(resumoCtes.total || 0);
  const nfse = Number(resumoCtes.nfse || 0);
  if (ctes > 0 && nfse === 0) return 'CTE';
  if (nfse > 0 && ctes === 0) return 'NFSE';
  return ctes > 0 ? 'MISTA' : 'SEM_ITENS';
}

const comFatura = (fn) => (l) => Boolean(l.fatura) && fn(l);
const auditoria = (...ids) => comFatura((l) => ids.includes(situacaoAuditoria(l.fatura)));
const pagamento = (id) => (l) => situacaoPagamentoLinha(l) === id;
const faixa = (...ids) => (l) => ids.includes(faixaDaLinha(l));
// Nao pagas vencendo em mais de N dias (meta financeira: acima de 10 dias). Recorte dentro de "Mais de 7 dias".
const venceEmMaisDe = (n) => (l) => {
  if (faixaDaLinha(l) !== 'MAIS_7') return false;
  const dias = diasAte(l.fatura ? l.fatura.data_vencimento : l.vencimentoLista, new Date());
  return dias != null && dias > n;
};
const ctes = (...ids) => comFatura((l) => ids.includes(situacaoCtes(l.ctes)));
const ativa = (l) => !inativa(l.fatura);
// Lancada (partida/lancamento) e em aberto sem encaminhamento ao financeiro: falta boleto na pasta (ou dados
// bancarios). Sai sozinha quando o robo de boletos acha o boleto (marca o encaminhamento) ou quando paga.
export const faltaBoletoNaPasta = (f) => emAbertoFinanceiro(f) && (faturaLancada(f) || agrupamentoManual(f)) && situacaoFinanceiro(f) === 'AGUARDA_ENCAMINHAMENTO';
// Sem boleto vencendo em ate N dias (hoje incluso) ou ja vencida: aviso para por o boleto antes do financeiro cobrar.
export const semBoletoVencendo = (f, dias = 2, referencia = new Date()) => {
  if (!faltaBoletoNaPasta(f) || !f.data_vencimento) return false;
  const d = diasAte(f.data_vencimento, referencia);
  return d != null && d >= 0 && d <= dias;
};
export const semBoletoVencida = (f, referencia = new Date()) => {
  if (!faltaBoletoNaPasta(f) || !f.data_vencimento) return false;
  const d = diasAte(f.data_vencimento, referencia);
  return d != null && d < 0;
};
// Compras (fornecedores): COM = algum CT-e com remetente de fornecedor; SEM = verificada sem; VERIFICANDO = CT-es ou cadastro ainda nao carregados.
export function situacaoCompras(l) {
  if (!l.fatura) return 'SEM_FATURA';
  if (!l.ctes || !Array.isArray(l.ctes.compras)) return 'VERIFICANDO';
  return l.ctes.compras.length ? 'COM' : 'SEM';
}

// Fatura ativa e ainda nao paga/encerrada sem o Id do OMS: nao consegue ser enviada ao SAP pela integracao.
export const faturaSemIdOms = (f) => Boolean(f) && !inativa(f) && !String(f.status || '').startsWith('PAGA') && !omsInvoiceIdValido(f.oms_invoice_id);

// Grupos de cards. Dentro do grupo escolhe-se um card; entre grupos os filtros se somam.
export const GRUPOS_DIAGNOSTICO = [
  { id: 'localizacao', titulo: 'Recebimento', soComLista: true, cards: [
    { id: 'localizadas', rotulo: 'Localizadas', cor: '#315ee7', teste: (l) => Boolean(l.fatura), dica: 'Número colado que existe na plataforma.' },
    { id: 'nao_localizadas', rotulo: 'Não localizadas', cor: '#9b1111', teste: (l) => !l.fatura, dica: 'Número colado que não existe na plataforma para esta transportadora.' },
    { id: 'repetidas', rotulo: 'Número repetido', cor: '#b78700', teste: (l) => l.repetida > 1, dica: 'O número existe em mais de uma fatura ativa.' },
    { id: 'valor_difere', rotulo: 'Valor difere da lista', cor: '#e67e22', teste: (l) => l.diferencaLista != null && Math.abs(l.diferencaLista) > TOLERANCIA_VALOR_LISTA, dica: 'Valor da plataforma diferente do valor colado na lista.' },
  ] },
  // So aparece com uma transportadora que faz antecipacao escolhida (flag no cadastro).
  { id: 'antecipacao', titulo: 'Antecipação', soAntecipa: true, cards: [
    { id: 'aptas_antecipacao', rotulo: 'Aptas à antecipação', cor: '#0f766e', teste: comFatura((l) => aptaAntecipacao(l.fatura) && tipoDocumentoFatura(l.ctes) === 'CTE'), dica: 'Faturas só de CT-e, não pagas, de R$ 100 ou mais, com 7 dias ou mais da emissão e 6 dias ou mais para o vencimento. Quem já foi antecipada (Cessão no SAP) fica só em "Já antecipadas".' },
    { id: 'aptas_antecipacao_nfse', rotulo: 'Aptas — nota fiscal de serviço', cor: '#0e7490', teste: comFatura((l) => aptaAntecipacao(l.fatura) && tipoDocumentoFatura(l.ctes) === 'NFSE'), dica: 'Faturas só de nota fiscal de serviço (NFS-e) que cumpririam as mesmas regras de valor e prazo. Ainda não está definido se NFS-e pode ser antecipada: card só para acompanhamento, separado das aptas de CT-e.' },
    { id: 'aptas_antecipacao_verificando', rotulo: 'Aptas — verificando tipo', cor: '#64748b', teste: comFatura((l) => aptaAntecipacao(l.fatura) && tipoDocumentoFatura(l.ctes) === 'VERIFICANDO'), dica: 'Cumprem valor e prazo, mas os itens da fatura ainda estão sendo conferidos para saber se é só CT-e ou nota fiscal de serviço. Quando a verificação termina passam para um dos dois cards de aptas e este zera.' },
    { id: 'enviadas_antecipacao', rotulo: 'Enviadas p/ antecipação', cor: '#b78700', teste: comFatura((l) => ativa(l) && enviadaAntecipacao(l.fatura)), dica: 'Marcadas por você como enviadas para antecipação, aguardando a Cessão no SAP. Quando a Cessão chegar, vão para "Já antecipadas".' },
    { id: 'ja_antecipadas', rotulo: 'Já antecipadas (cessão)', cor: '#6d28d9', teste: comFatura((l) => ativa(l) && faturaAntecipada(l.fatura)), dica: 'Atribuição "Cessão" no SAP: fatura já antecipada, ainda não paga. Sai daqui sozinha quando o pagamento entrar.' },
  ] },
  // Onde a fatura em aberto esta parada: um card por "aguardando o que", na ordem do fluxo.
  { id: 'etapa', titulo: 'Onde está parada (aguardando o quê)', cards: [
    { id: 'etapa_auditoria', rotulo: ROTULO_ETAPA_PENDENCIA.AUDITORIA, cor: '#9b1111', teste: (l) => etapaPendencia(l) === 'AUDITORIA', dica: 'Ainda com a auditoria: falta auditar, tratar ou liberar. Nada pendente com fornecedor, Suprimentos, Transporte ou gestão.' },
    { id: 'etapa_resposta_fornecedor', rotulo: ROTULO_ETAPA_PENDENCIA.RESPOSTA_FORNECEDOR, cor: '#c2410c', teste: (l) => etapaPendencia(l) === 'RESPOSTA_FORNECEDOR', dica: 'O fornecedor já respondeu o laudo pelo portal (contestou, respondeu CT-e a CT-e ou justificou CT-e sem NF) e a auditoria ainda não validou. Abra a fatura: as respostas aparecem no Resumo.' },
    { id: 'etapa_fornecedor', rotulo: ROTULO_ETAPA_PENDENCIA.FORNECEDOR, cor: '#b78700', teste: (l) => etapaPendencia(l) === 'FORNECEDOR', dica: 'Laudo enviado, o fornecedor ainda não respondeu.' },
    { id: 'etapa_nova_fatura', rotulo: ROTULO_ETAPA_PENDENCIA.NOVA_FATURA, cor: '#a16207', teste: (l) => etapaPendencia(l) === 'NOVA_FATURA', dica: 'Aguardando o fornecedor emitir nova fatura.' },
    { id: 'etapa_suprimentos', rotulo: ROTULO_ETAPA_PENDENCIA.SUPRIMENTOS, cor: '#7c3aed', teste: (l) => etapaPendencia(l) === 'SUPRIMENTOS', dica: 'Com CT-e na fila de Suprimentos (autorização pendente).' },
    { id: 'etapa_transporte', rotulo: ROTULO_ETAPA_PENDENCIA.TRANSPORTE, cor: '#315ee7', teste: (l) => etapaPendencia(l) === 'TRANSPORTE', dica: 'Com CT-e na fila de autorização do Transporte (Atacado/B2C/Lotação).' },
    { id: 'etapa_gestao', rotulo: ROTULO_ETAPA_PENDENCIA.GESTAO, cor: '#9153F0', teste: (l) => etapaPendencia(l) === 'GESTAO', dica: 'Na aprovação da gestão.' },
    { id: 'etapa_lancamento', rotulo: ROTULO_ETAPA_PENDENCIA.LANCAMENTO, cor: '#0f766e', teste: (l) => etapaPendencia(l) === 'LANCAMENTO', dica: 'Passou da auditoria (liberada) e ainda sem partida/lançamento no SAP.' },
    { id: 'etapa_pagamento', rotulo: ROTULO_ETAPA_PENDENCIA.PAGAMENTO, cor: '#14733b', teste: (l) => etapaPendencia(l) === 'PAGAMENTO', dica: 'Lançada (ou no protocolo manual), aguardando o pagamento.' },
  ] },
  { id: 'auditoria', titulo: 'Auditoria', cards: [
    { id: 'nao_auditadas', rotulo: 'Não auditadas', cor: '#9b1111', teste: auditoria('NAO_AUDITADA'), dica: 'Em aberto e nenhum CT-e auditado.' },
    { id: 'parciais', rotulo: 'Parcialmente auditadas', cor: '#e67e22', teste: auditoria('PARCIAL'), dica: 'Em aberto com parte dos CT-es auditados.' },
    { id: 'auditadas', rotulo: 'Auditadas, falta liberar', cor: '#315ee7', teste: auditoria('AUDITADA'), dica: 'Todos os CT-es auditados, ainda sem liberação.' },
    { id: 'fornecedor', rotulo: 'Ciclo com fornecedor', cor: '#b78700', teste: auditoria('FORNECEDOR'), dica: 'Laudo enviado (aguardando ou já respondido/contestado) ou aguardando nova fatura. O detalhe está no grupo "Onde está parada".' },
    { id: 'gestao', rotulo: 'Aguardando gestão', cor: '#9153F0', teste: auditoria('GESTAO'), dica: 'Na aprovacao da gestão.' },
    { id: 'liberadas', rotulo: 'Liberadas', cor: '#04a484', teste: auditoria('LIBERADA'), dica: 'Liberadas, no financeiro ou já pagas.' },
  ] },
  // Na ordem do fluxo: o que falta enviar, o que foi enviado e esta pendente, o que foi e o que voltou com erro.
  { id: 'oms', titulo: 'Integração OMS/SAP (situação atual, qualquer data)', cards: [
    { id: 'oms_aptas', rotulo: 'A enviar: aptas', cor: '#315ee7', teste: (l) => situacaoOms(l) === 'APTA', dica: 'Liberadas, com Id e todas as partidas em ordem, mas ainda sem envio ao OMS: selecione e use "Enviar ao OMS".' },
    { id: 'oms_bloqueadas', rotulo: 'A enviar: bloqueadas por partida', cor: '#c2410c', teste: (l) => situacaoOms(l) === 'BLOQUEADA_PARTIDA', dica: 'Liberadas no AMD, mas com CT-e sem partida no SAP ou com partida compensada (Fênix ou outra): não vão ao OMS até corrigir.' },
    { id: 'sem_id_oms', rotulo: 'A enviar: sem Id do OMS', cor: '#b91c1c', teste: comFatura((l) => faturaSemIdOms(l.fatura)), dica: 'Em aberto e sem o Id do OMS: não consegue ser enviada ao SAP. Importe o Id pela planilha da Verum (botão "Importar só o Id do OMS" na lista de faturas).' },
    { id: 'oms_aguardando', rotulo: 'Enviadas: aguardando o OMS', cor: '#b78700', teste: (l) => situacaoOms(l) === 'AGUARDANDO', dica: 'Enviadas, aguardando o OMS aceitar e processar.' },
    { id: 'oms_fila', rotulo: 'Foram: na fila do SAP', cor: '#0f766e', teste: (l) => situacaoOms(l) === 'FILA', dica: 'O OMS liberou: aguardando o SAP ler a fatura.' },
    { id: 'oms_enviadas', rotulo: 'Foram: SAP já leu', cor: '#14733b', teste: (l) => situacaoOms(l) === 'ENVIADA', dica: 'O SAP já leu a fatura.' },
    { id: 'oms_erro', rotulo: 'Não foram: erro/recusa no OMS', cor: '#9b1111', teste: (l) => situacaoOms(l) === 'ERRO', dica: 'Recusadas pelo OMS, bloqueadas por trava do OMS ou com falha: abra a fatura para ver o motivo.' },
    { id: 'oms_lancadas', rotulo: 'Já lançadas no SAP', cor: '#64748b', teste: (l) => situacaoOms(l) === 'LANCADA', dica: 'Já têm partida/lançamento na fatura: passaram da fase de envio ao OMS e não aparecem como aptas nem bloqueadas.' },
    { id: 'com_id_oms', rotulo: 'Com Id do OMS', cor: '#14733b', teste: comFatura((l) => ativa(l) && omsInvoiceIdValido(l.fatura.oms_invoice_id)), dica: 'Tem o Id do OMS: pode ser enviada ao SAP ao liberar.' },
  ] },
  { id: 'erp', titulo: 'Envio ao ERP', cards: [
    { id: 'enviadas', rotulo: 'Enviadas ao ERP', cor: '#315ee7', teste: comFatura((l) => ativa(l) && enviadaErp(l.fatura)), dica: 'Com data de envio ao ERP.' },
    { id: 'enviadas_sem_partida', rotulo: 'Enviadas sem partida', cor: '#9b1111', teste: comFatura((l) => ativa(l) && situacaoEnvioErp(l) === 'SEM_PARTIDA'), dica: 'Enviadas ao ERP sem partida na fatura e com CT-e sem partida no SAP: possível erro no envio.' },
    { id: 'enviadas_partida_ctes', rotulo: 'Partida só nos CT-es', cor: '#b78700', teste: comFatura((l) => ativa(l) && situacaoEnvioErp(l) === 'PARTIDA_NOS_CTES'), dica: 'Enviadas ao ERP com todos os CT-es lançados no SAP, mas sem partida pelo número da fatura.' },
    { id: 'enviadas_verificando', rotulo: 'Verificando CT-es', cor: '#64748b', teste: comFatura((l) => ativa(l) && situacaoEnvioErp(l) === 'VERIFICANDO'), dica: 'Enviadas ao ERP sem partida na fatura cujos CT-es ainda estão sendo conferidos no SAP. Quando a verificação termina elas passam para "Enviadas sem partida" ou "Partida só nos CT-es" e este card zera.' },
    { id: 'enviadas_com_partida', rotulo: 'Enviadas com partida', cor: '#14733b', teste: comFatura((l) => ativa(l) && situacaoEnvioErp(l) === 'COM_PARTIDA'), dica: 'Enviadas ao ERP com partida na fatura, lançamento ou já pagas.' },
    { id: 'nao_enviadas', rotulo: 'Não enviadas', cor: '#64748b', teste: comFatura((l) => ativa(l) && !enviadaErp(l.fatura)), dica: 'Sem data de envio ao ERP.' },
  ] },
  { id: 'lancamento', titulo: 'Lançamento no SAP', cards: [
    { id: 'nao_lancadas', rotulo: 'Não lançadas', cor: '#9b1111', teste: comFatura((l) => ativa(l) && !estornadaSemRelancamento(l.fatura) && !faturaLancada(l.fatura)), dica: 'Sem partida e sem lançamento financeiro.' },
    { id: 'lancadas', rotulo: 'Já lançadas', cor: '#14733b', teste: comFatura((l) => ativa(l) && !estornadaSemRelancamento(l.fatura) && faturaLancada(l.fatura)), dica: 'Lançamento da própria fatura confirmado no SAP.' },
    { id: 'estornadas_sap', rotulo: 'Estornadas no SAP', cor: '#b91c1c', teste: comFatura((l) => estornadaSemRelancamento(l.fatura)), dica: 'Estorno confirmado, sem relançamento válido. Fica fora de em aberto, vencidas, a vencer e laudo.' },
  ] },
  { id: 'financeiro', titulo: 'Financeiro', cards: [
    // Todos os cards de acompanhamento valem so para fatura ativa e AINDA EM ABERTO (nao paga, nao estornada):
    // situacaoPagamento ja exclui cancelada/estornada/paga, e as pagas antigas nao tem pagamento_confirmado.
    { id: 'aguarda_encaminhamento', rotulo: 'Aguardam encaminhamento (falta boleto)', cor: '#9b1111', teste: comFatura((l) => faltaBoletoNaPasta(l.fatura)), dica: 'Já lançadas em aberto, ainda sem boleto na pasta nem dados bancários. Sai daqui sozinha quando o robô de boletos acha o boleto na pasta ou quando a fatura é paga.' },
    { id: 'sem_boleto_vence_2d', rotulo: 'Sem boleto: vencem em até 2 dias', cor: '#dc2626', teste: comFatura((l) => semBoletoVencendo(l.fatura, 2)), dica: 'Lançadas, sem boleto na pasta, vencendo hoje, amanhã ou depois de amanhã: colocar o boleto na pasta antes do financeiro cobrar.' },
    { id: 'sem_boleto_vencidas', rotulo: 'Sem boleto: já vencidas', cor: '#7f1d1d', teste: comFatura((l) => semBoletoVencida(l.fatura)), dica: 'Lançadas, sem boleto na pasta e com o vencimento já passado.' },
    { id: 'encaminhadas_sem_previsao', rotulo: 'Encaminhadas sem previsão', cor: '#b78700', teste: comFatura((l) => emAbertoFinanceiro(l.fatura) && situacaoFinanceiro(l.fatura) === 'ENCAMINHADA_SEM_PREVISAO'), dica: 'Boleto ou dados bancários encaminhados, sem programação vigente.' },
    { id: 'encaminhadas_com_previsao', rotulo: 'Encaminhadas com previsão', cor: '#315ee7', teste: comFatura((l) => emAbertoFinanceiro(l.fatura) && situacaoFinanceiro(l.fatura) === 'ENCAMINHADA_COM_PREVISAO'), dica: 'Encaminhadas com previsão ainda não confirmada pelo SAP/HANA.' },
    { id: 'programadas_financeiro', rotulo: 'Programadas pelo Financeiro', cor: '#9153F0', teste: comFatura((l) => emAbertoFinanceiro(l.fatura) && situacaoFinanceiro(l.fatura) === 'PROGRAMADA'), dica: 'Programação confirmada pelo SAP/HANA; continua em aberto até o pagamento efetivo.' },
    { id: 'pagas_financeiro', rotulo: 'Pagas', cor: '#14733b', teste: comFatura((l) => ativa(l) && situacaoPagamento(l.fatura).startsWith('PAGA') && (l.fatura.pagamento_confirmado === true || Boolean(l.fatura.partida))), dica: 'Pagamento efetivo confirmado por partida válida (inclui pagas anteriores à confirmação registrada).' },
  ] },
  // Contingencia ate o protocolo funcionar dentro do AMD: marcacao feita na propria tela.
  { id: 'protocolo', titulo: 'Protocolo (contingência)', cards: [
    // Sai do card "a agrupar" sozinha quando a fatura recebe partida (o financeiro ja agrupou).
    { id: 'manual_a_agrupar', rotulo: 'Agrupamento manual a enviar', cor: '#9153F0', teste: comFatura((l) => ativa(l) && agrupamentoManual(l.fatura) && !faturaLancada(l.fatura)), dica: 'Marcadas para protocolo por agrupamento manual (fora do AMD) e ainda sem partida na fatura.' },
    { id: 'manual_agrupadas', rotulo: 'Já agrupadas pelo financeiro', cor: '#14733b', teste: comFatura((l) => agrupamentoManual(l.fatura) && faturaLancada(l.fatura)), dica: 'Marcadas para agrupamento manual que já receberam partida, lançamento ou pagamento.' },
    { id: 'sem_marcacao', rotulo: 'Sem marcação', cor: '#64748b', teste: comFatura((l) => ativa(l) && !agrupamentoManual(l.fatura)), dica: 'Seguem o fluxo normal do AMD.' },
  ] },
  // Operacao de compras: o expedidor/remetente do CT-e e um fornecedor cadastrado (botao "Fornecedores de compras").
  { id: 'compras', titulo: 'Compras (CT-e de fornecedor)', cards: [
    { id: 'com_compras', rotulo: 'Com CT-e de fornecedor', cor: '#7c3aed', teste: comFatura((l) => ativa(l) && situacaoCompras(l) === 'COM'), dica: 'Faturas com pelo menos um CT-e cujo remetente (expedidor) é um fornecedor de compras cadastrado. Mostra quantos CT-es e o valor de frete deles.', detalheCompras: true },
    { id: 'sem_compras', rotulo: 'Sem fornecedor de compras', cor: '#64748b', teste: comFatura((l) => ativa(l) && situacaoCompras(l) === 'SEM'), dica: 'Faturas verificadas sem nenhum CT-e de fornecedor de compras.' },
    { id: 'compras_verificando', rotulo: 'Verificando', cor: '#94a3b8', teste: comFatura((l) => ativa(l) && situacaoCompras(l) === 'VERIFICANDO'), dica: 'CT-es ainda sendo conferidos (ou cadastro de fornecedores indisponível: migration 20261124_002 pendente). Zera quando a verificação termina.' },
  ] },
  { id: 'ctes', titulo: 'CT-es no SAP', cards: [
    { id: 'todos', rotulo: 'Todos os CT-es lançados', cor: '#14733b', teste: ctes('TODOS'), dica: 'Todos os CT-es da fatura tem partida própria no SAP.' },
    { id: 'sem_partida', rotulo: 'Com CT-e sem partida', cor: '#e67e22', teste: ctes('PARCIAL', 'NENHUM'), dica: 'Pelo menos um CT-e da fatura sem partida no SAP.', detalheCtes: true },
    { id: 'nenhum', rotulo: 'Nenhum CT-e lançado', cor: '#9b1111', teste: ctes('NENHUM'), dica: 'Nenhum CT-e da fatura tem partida no SAP.', detalheCtes: true },
    { id: 'sem_ctes', rotulo: 'Sem CT-e / só NFS-e', cor: '#64748b', teste: ctes('SEM_CTES', 'SO_NFSE'), dica: 'Fatura sem CT-e vinculado ou só com NFS-e (não entram no relatório SAP de CT-e).' },
  ] },
  // Partida Fenix (1501163056): compensacao nao paga em CT-e. A fatura nao escritura ate o financeiro estornar.
  { id: 'fenix', titulo: 'Partida Fênix (compensação não paga)', cards: [
    { id: 'com_fenix', rotulo: 'CT-es com a Fênix', cor: '#b91c1c', teste: comFatura((l) => ativa(l) && temFenix(l)), dica: 'Faturas com CT-e compensado pela partida Fênix (1501163056): o financeiro precisa estornar a compensação para a fatura escriturar.', detalheFenix: true },
    { id: 'sem_fenix', rotulo: 'Sem Fênix', cor: '#64748b', teste: comFatura((l) => ativa(l) && Boolean(l.ctes) && !temFenix(l)), dica: 'Faturas verificadas sem CT-e na partida Fênix.' },
  ] },
  // Controle do pedido ao financeiro: a fatura anda de card conforme e marcada na tela.
  { id: 'fenix_ajuste', titulo: 'Ajuste Fênix no financeiro (antes do protocolo)', cards: [
    { id: 'fenix_a_enviar', rotulo: 'Fênix a enviar ao financeiro', cor: '#b91c1c', teste: (l) => etapaFenix(l) === 'A_ENVIAR', dica: 'Com CT-e na Fênix e ainda não marcadas como enviadas ao financeiro. Gere o termo, envie e marque "Enviado para ajustar Fênix".', detalheFenix: true },
    { id: 'fenix_aguardando', rotulo: 'Enviadas, aguardando retorno', cor: '#b78700', teste: (l) => etapaFenix(l) === 'AGUARDANDO', dica: 'Enviadas ao financeiro para estornar a compensação Fênix; aguardando o retorno.', detalheFenix: true },
    { id: 'fenix_retorno', rotulo: 'Retorno recebido: mandar protocolo', cor: '#315ee7', teste: (l) => etapaFenix(l) === 'RETORNO', dica: 'O financeiro já ajustou (marcado como retorno recebido, ou a Fênix sumiu do relatório SAP reimportado). Falta marcar para protocolo.' },
    { id: 'fenix_protocolo', rotulo: 'Já no protocolo', cor: '#14733b', teste: (l) => etapaFenix(l) === 'PROTOCOLO', dica: 'Passaram pelo ajuste Fênix e já foram marcadas para protocolo (agrupamento manual).' },
  ] },
  // Data combinada com o financeiro para as faturas do protocolo, para repassar a transportadora.
  { id: 'previsao', titulo: 'Previsão de pagamento (protocolo)', cards: [
    { id: 'protocolo_sem_previsao', rotulo: 'No protocolo sem previsão', cor: '#9b1111', teste: comFatura((l) => ativa(l) && agrupamentoManual(l.fatura) && situacaoPagamento(l.fatura) === 'ABERTA' && situacaoPrevisao(l.fatura) === 'SEM_PREVISAO'), dica: 'Marcadas para protocolo, não pagas e ainda sem a data alinhada com o financeiro.' },
    { id: 'com_previsao', rotulo: 'Com previsão', cor: '#04a484', teste: comFatura((l) => ativa(l) && situacaoPrevisao(l.fatura) === 'PREVISTA'), dica: 'No protocolo com pagamento previsto para hoje ou adiante: dá para avisar a transportadora.' },
    { id: 'previsao_atrasada', rotulo: 'Previsão passou, não paga', cor: '#e67e22', teste: comFatura((l) => ativa(l) && situacaoPrevisao(l.fatura) === 'ATRASADA'), dica: 'A data prevista já passou e a fatura segue sem pagamento: cobrar o financeiro ou atualizar a data.' },
  ] },
  { id: 'pagamento', titulo: 'Pagamento', cards: [
    { id: 'pagas', rotulo: 'Pagas', cor: '#14733b', teste: pagamento('PAGA'), dica: 'Pagas ou pagas com desconto.' },
    { id: 'pagas_divergentes', rotulo: 'Pagas com divergência', cor: '#b78700', teste: pagamento('PAGA_DIVERGENTE'), dica: 'Valor pago diferente do esperado.' },
    { id: 'pagas_desconto', rotulo: 'Pagas com desconto', cor: '#0f766e', teste: comFatura((l) => ativa(l) && pagaComDesconto(l.fatura)), dica: 'Pagas após liberação com desconto, com pagamento confirmado por partida. Mostra valor pago e desconto no detalhe.' },
    { id: 'abertas', rotulo: 'Não pagas', cor: '#315ee7', teste: pagamento('ABERTA'), dica: 'Ainda sem pagamento. Inclui as não localizadas.' },
    { id: 'baixadas', rotulo: 'Baixados', cor: '#475569', teste: pagamento('BAIXADA'), dica: 'Faturas antigas em aberto que não devemos mais (saneamento). Ficam fora da lista, dos totais, das vencidas e do laudo; selecione e clique em "Voltar para em aberto" se precisar.' },
    { id: 'canceladas', rotulo: 'Canceladas/substituídas', cor: '#64748b', teste: pagamento('CANCELADA'), dica: 'Canceladas ou substituídas.' },
    // Mesma fatura importada mais de uma vez: fora dos totais, so aparecem neste card.
    { id: 'duplicadas', rotulo: 'Duplicadas', cor: '#b45309', teste: (l) => Boolean(l.duplicada), dica: 'Mesma fatura (número, valor e emissão) importada mais de uma vez. Ficam fora dos totais; marque como substituídas.' },
    // Sem card proprio: usado pelo card "Pago" do topo, que soma pagas e pagas com divergencia.
    { id: 'pagas_todas', rotulo: 'Pagas (todas)', cor: '#14733b', oculto: true, teste: comFatura((l) => situacaoPagamento(l.fatura).startsWith('PAGA')), dica: 'Todas as pagas.' },
  ] },
  { id: 'vencimento', titulo: 'Vencimento (não pagas)', cards: [
    { id: 'vencidas', rotulo: 'Vencidas', cor: '#9b1111', teste: faixa('VENCIDA'), dica: 'Não pagas com vencimento passado. Nas não localizadas vale o vencimento da lista.' },
    { id: 'a_vencer', rotulo: 'A vencer', cor: '#e67e22', teste: faixa(...FAIXAS_A_VENCER), dica: 'Não pagas que ainda vão vencer. Nas não localizadas vale o vencimento da lista.' },
    { id: 'hoje_amanha', rotulo: 'Hoje / amanhã', cor: '#cf2f2f', teste: faixa('HOJE_AMANHA'), dica: 'Não pagas vencendo hoje ou amanhã.' },
    { id: 'ate_7', rotulo: '2 a 7 dias', cor: '#e67e22', teste: faixa('ATE_7'), dica: 'Não pagas vencendo em 2 a 7 dias.' },
    { id: 'mais_7', rotulo: 'Mais de 7 dias', cor: '#04a484', teste: faixa('MAIS_7'), dica: 'Não pagas vencendo em mais de 7 dias.' },
    { id: 'mais_10', rotulo: 'Acima de 10 dias (meta)', cor: '#0f766e', teste: venceEmMaisDe(10), dica: 'Não pagas vencendo em mais de 10 dias: acompanhamento da meta financeira. Está contido em "Mais de 7 dias".' },
    { id: 'sem_data', rotulo: 'Sem vencimento', cor: '#64748b', teste: faixa('SEM_DATA'), dica: 'Não pagas sem data de vencimento.' },
  ] },
];

// Aplica os cards escolhidos.
export function filtrarPorCards(linhas = [], escolhidos = {}) {
  const testes = GRUPOS_DIAGNOSTICO
    .filter((g) => escolhidos[g.id])
    .map((g) => g.cards.find((c) => c.id === escolhidos[g.id])?.teste)
    .filter(Boolean);
  return testes.length ? linhas.filter((l) => testes.every((t) => t(l))) : linhas;
}

export const valorDaLinha = (l) => Number(l.fatura ? l.fatura.valor_fatura || 0 : l.valorLista || 0);
