// Conversao da tabela triada para o formato do AMD e comparacao com a tabela cadastrada. Guia: docs/ada.md
// Nenhum preco passa pelo modelo. As linhas saem pelo proprio importador do AMD (buildImportPayload).
// gerarMigrationSQL gera SQL para espelhar a tabela recebida no banco (somente leitura aqui; aplicar via Supabase).
import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import { buildImportPayload } from '../../src/utils/importacao.js';
import { excessoVerum, regraCalculoVerum } from '../../src/utils/verumTaxas.js';
import { montarXlsxVerum } from '../../src/utils/verumXlsx.js';
import { parseNumeroPlanilha } from '../../src/utils/parseNumeroPlanilha.js';
import { dadosDaAba, celulaDe, dataCelula, norm, peso } from './tabelas.mjs';

const ABERTA = 999999999;
const num = (v) => parseNumeroPlanilha(v, null);
const txt = (v) => String(v ?? '').trim();
const cabecalho = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const TEXTO = /ibge|cep|cotacao|rota|nome|unidade|regra|composicao|vigencia|observ|tipo|transportadora|origem|canal|metodo|incide/;
export const CONVERTE = ['F1', 'F3', 'F4', 'F6'];

// Linhas no formato que o importador do AMD espera, com os numeros ja lidos pelo parser central.
function linhasModelo(aba) {
  const titulos = aba.linhas[aba.cab.i].map(cabecalho);
  // VERUM_FRETES e GENERALIDADES: lerAbas pula a conversão % (o importador leria o Excel direto).
  // No caminho ADA os valores já vêm do linhas[]: converte aqui as células formatadas como %.
  const pctCols = ['VERUM_FRETES', 'GENERALIDADES'].includes(aba.papel)
    ? new Set((aba.pct || []).map(([, j]) => j))
    : new Set();
  return dadosDaAba(aba).map(({ l, n }) => {
    const row = { __rowNum: n };
    titulos.forEach((t, j) => {
      if (!t || row[t] !== undefined) return;
      let v = l[j] ?? '';
      if (/vigencia/.test(t)) v = dataCelula(v) || v;
      else if (/^peso/.test(t) && txt(v)) v = peso(v) ?? v;
      else if (!TEXTO.test(t) && typeof v === 'string' && txt(v)) v = num(v) ?? v;
      else if (/ibge|cep/.test(t)) v = txt(v).replace(/\D/g, '');
      if (typeof v === 'number' && pctCols.has(j)) v = Math.round(v * 1e8) / 1e6;
      row[t] = v;
    });
    return row;
  });
}

const ORIGEM_UNICA = (v) => txt(v).replace(/\s*[-/]\s*(?!GP$)[A-Z]{2}$/i, '').trim();
const CANAL_PADRAO = (v) => ({ B2C: 'B2C', AMBOS: 'AMBOS' }[v] || 'ATACADO');

// Gera { transportadora, origem, canal, vigencia, rotas, cotacoes, generalidades, taxas, conferencia } ou { impedimento }.
export function converter(triagem, { nomeOrigem = '', ibgeOrigem = '', fimVigencia = '' } = {}) {
  const { lido, codigo, dados: d } = triagem;
  if (!CONVERTE.includes(codigo)) return { impedimento: 'este formato ainda não converto sozinha' };
  if (!triagem.completo) return { impedimento: 'faltam respostas' };
  const graves = triagem.problemas.filter((p) => p.grave);
  if (graves.length) return { impedimento: `há ${graves.length} ponto(s) com ⚠️ para resolver` };
  const origem = nomeOrigem || ORIGEM_UNICA(d.origem);
  if (!origem || /^\d+ origens|^IBGE /i.test(origem)) return { impedimento: 'não consegui definir a cidade de origem' };
  const canal = CANAL_PADRAO(d.canal);
  const meta = { transportadora: d.transportadora, origem };
  const over = { transportadora: d.transportadora, origem, canal };
  const rodar = (tipo, rows) => {
    const p = buildImportPayload({ rows, meta }, tipo, over);
    return { lista: p.transportadoras[0]?.origem?.[{ rotas: 'rotas', cotacoes: 'cotacoes', taxas: 'taxasEspeciais' }[tipo]] || [], gen: p.transportadoras[0]?.origem?.generalidades || null, erros: p.erros };
  };
  const conf = { lidos: {}, gerados: {}, descartados: [] };
  const descartar = (parte, motivo, qtd, exemplo = '') => { if (qtd) conf.descartados.push({ parte, motivo, qtd, exemplo: txt(exemplo) }); };
  const abas = (papel) => lido.uteis.filter((a) => a.papel === papel);
  const vigencia = codigo === 'F6' ? '' : txt(d.vigencia).split(',')[0];
  let rotasRows = []; let fretesRows = [];

  if (codigo === 'F1') {
    rotasRows = abas('VERUM_ROTAS').flatMap(linhasModelo);
    fretesRows = abas('VERUM_FRETES').flatMap(linhasModelo);
    conf.lidos = { rotas: rotasRows.length, cotacoes: fretesRows.length };
  }
  if (codigo === 'F3' || codigo === 'F4') {
    const curta = (v) => (d.pracaCurta && /^(\d{1,2}|c)$/i.test(v) ? (/^c$/i.test(v) ? 'CAPITAL' : `INTERIOR ${v}`) : v);
    const chavePraca = (uf, r) => norm(`${uf} ${r}`);
    const escala = d.escala === 'fração' ? 100 : 1;
    const arred = (v) => Math.round(v * 1e6) / 1e6;
    const precos = lido.precos.filter((p) => p.valor !== null || p.minimo > 0);
    conf.lidos = { precos: precos.length, cidades: lido.destinos.length };
    const nome = new Map();
    precos.forEach((p) => { const k = chavePraca(p.uf, p.regiao); if (!nome.has(k)) nome.set(k, [origem, p.uf, p.regiao].filter(Boolean).join(' - ').toUpperCase()); });
    const cidades = lido.destinos.filter((x) => x.praca);
    descartar('cidades', 'sem praça na lista (não atendida)', lido.destinos.length - cidades.length);
    const validas = cidades.filter((x) => /^\d{7}$/.test(x.ibge));
    descartar('cidades', 'sem IBGE de 7 dígitos', cidades.length - validas.length, cidades.find((x) => !/^\d{7}$/.test(x.ibge))?.cidade);
    const comPreco = validas.filter((x) => nome.has(chavePraca(x.uf, curta(x.praca))));
    descartar('cidades', 'praça sem preço (informada como não atendida)', validas.length - comPreco.length, validas.find((x) => !nome.has(chavePraca(x.uf, curta(x.praca))))?.praca);
    rotasRows = comPreco.map((x) => ({ __rowNum: x.n, cotacao: nome.get(chavePraca(x.uf, curta(x.praca))), 'codigo ibge origem': ibgeOrigem, 'codigo ibge destino': x.ibge, 'cep inicial': x.cep.replace(/\D/g, ''), 'cep final': x.cepFim.replace(/\D/g, ''), 'metodo de envio': 'Normal', 'prazo de entrega': num(x.prazo) ?? 999, 'inicio da vigencia': vigencia, 'termino da vigencia': fimVigencia }));
    const usadas = new Set(rotasRows.map((r) => r.cotacao));
    const deCidade = precos.filter((p) => usadas.has(nome.get(chavePraca(p.uf, p.regiao))));
    descartar('preços', 'praça sem nenhuma cidade', precos.length - deCidade.length, precos.find((p) => !deCidade.includes(p))?.praca);
    const ultima = new Map();
    const base = (p) => ({ __rowNum: p.n, 'rota do frete': nome.get(chavePraca(p.uf, p.regiao)), 'inicio da vigencia': vigencia, 'fim da vigencia': fimVigencia });
    if (codigo === 'F3') fretesRows = deCidade.map((p) => ({ ...base(p), 'regra de calculo': 'Maior valor', 'peso minimo': 0, 'peso limite': ABERTA, 'excesso de peso': 0, 'taxa aplicada': 0, 'frete percentual': arred((p.percentual || 0) * escala), 'frete minimo': p.minimo || 0 }));
    else {
      const semFaixa = deCidade.filter((p) => !p.faixa);
      descartar('preços', 'faixa de peso não lida', semFaixa.length, semFaixa[0]?.praca);
      const comFaixa = deCidade.filter((p) => p.faixa).sort((a, b) => a.faixa.min - b.faixa.min);
      for (const p of comFaixa) {
        const k = nome.get(chavePraca(p.uf, p.regiao));
        const aberta = p.faixa.max === null || p.faixa.max >= 99998;
        if (aberta && d.excedente === 'peso todo') fretesRows.push({ ...base(p), 'regra de calculo': 'Maior valor', 'peso minimo': p.faixa.min, 'peso limite': ABERTA, 'excesso de peso': p.valor || 0, 'taxa aplicada': 0, 'frete percentual': p.percentual || 0, 'frete minimo': 0, 'composicao do frete': p.percentual > 0 ? 'PESO + PERCENTUAL' : '' });
        else if (aberta) {
          if (!ultima.has(k)) return { impedimento: `a praça ${k} só tem faixa aberta, sem valor fixo antes dela` };
          fretesRows.push({ ...base(p), 'regra de calculo': 'Sem regra', 'peso minimo': p.faixa.min, 'peso limite': ABERTA, 'excesso de peso': p.valor || 0, 'taxa aplicada': ultima.get(k), 'frete percentual': p.percentual || 0, 'frete minimo': 0 });
        } else {
          if (p.valor > 0) ultima.set(k, p.valor);
          fretesRows.push({ ...base(p), 'regra de calculo': 'Sem regra', 'peso minimo': p.faixa.min, 'peso limite': p.faixa.max, 'excesso de peso': 0, 'taxa aplicada': p.valor || 0, 'frete percentual': p.percentual || 0, 'frete minimo': p.minimo || 0 });
        }
      }
      // Faixas do tipo 0-10, 10-20: o AMD usa 10,001.
      const porRota = new Map();
      fretesRows.forEach((r) => { if (!porRota.has(r['rota do frete'])) porRota.set(r['rota do frete'], []); porRota.get(r['rota do frete']).push(r); });
      porRota.forEach((l) => l.forEach((r, i) => { if (i && r['peso minimo'] === l[i - 1]['peso limite']) r['peso minimo'] = Math.round((r['peso minimo'] + 0.001) * 1000) / 1000; }));
      if (d.minimo === 'piso' && fretesRows.some((r) => r['frete minimo'] > 0 && r['taxa aplicada'] > 0)) return { impedimento: 'o mínimo é piso e, em faixa de peso, o AMD soma o mínimo. Precisa de decisão caso a caso' };
      if (lido.precos.some((p) => p.adMinimo > 0)) return { impedimento: 'há ad valorem mínimo por praça, que a cotação do AMD não guarda. Pode ir como taxa por destino, mas preciso que alguém decida' };
    }
  }

  const rotas = rodar('rotas', rotasRows); const cotacoes = rodar('cotacoes', fretesRows);
  // Vigencia informada na conversa vale quando a planilha nao traz.
  [...rotas.lista, ...cotacoes.lista].forEach((x) => { x.inicioVigencia = dataCelula(x.inicioVigencia) || vigencia; x.fimVigencia = dataCelula(x.fimVigencia) || fimVigencia; });
  [...rotas.erros, ...cotacoes.erros].slice(0, 20).forEach((e) => descartar('linhas', e.mensagem, 1, `linha ${e.linha}`));

  // Taxas por destino: modelo do MD ou colunas da lista de cidades
  let taxasRows = abas('TAXAS_DESTINO').flatMap(linhasModelo);
  if (!taxasRows.length) {
    taxasRows = abas('ATENDIMENTO').flatMap((a) => {
      const cs = a.cab.cols;
      if (!['tda', 'trt', 'suframa'].some((k) => cs[k])) return [];
      const outras = a.linhas[a.cab.i].findIndex((v) => /^outras/.test(cabecalho(v)));
      return dadosDaAba(a).map(({ l, n }) => ({ __rowNum: n, 'ibge destino': txt(celulaDe(a, l, 'ibgeDestino')).replace(/\D/g, ''), 'tda r': num(celulaDe(a, l, 'tda')) || 0, 'trt r': num(celulaDe(a, l, 'trt')) || 0, 'suframa r': num(celulaDe(a, l, 'suframa')) || 0, 'outras r': outras >= 0 ? num(l[outras]) || 0 : 0 }))
        .filter((r) => /^\d{7}$/.test(r['ibge destino']) && (r['tda r'] || r['trt r'] || r['suframa r'] || r['outras r']));
    });
  }
  const taxas = rodar('taxas', taxasRows);
  const ibgesVistos = new Map();
  taxas.lista.forEach((t) => { const s = JSON.stringify(t); if (!ibgesVistos.has(t.ibgeDestino)) ibgesVistos.set(t.ibgeDestino, new Set()); ibgesVistos.get(t.ibgeDestino).add(s); });
  const conflito = [...ibgesVistos].filter(([, s]) => s.size > 1).map(([k]) => k);
  if (conflito.length) return { impedimento: `há cidade com duas taxas diferentes (IBGE ${conflito.slice(0, 3).join(', ')})` };
  const taxasUnicas = [...new Map(taxas.lista.map((t) => [t.ibgeDestino, t])).values()];

  // Generalidades: so o que foi informado. Vazio fica null (nao informado), nao zero.
  let generalidades = null; let informadas = [];
  const genRows = abas('GENERALIDADES').flatMap(linhasModelo);
  if (genRows.length > 1 && new Set(genRows.map((r) => JSON.stringify({ ...r, __rowNum: 0 }))).size > 1) return { impedimento: 'a planilha de generalidades tem mais de uma linha. Mande só a desta origem' };
  if (genRows.length) {
    generalidades = rodar('generalidades', genRows).gen;
    informadas = Object.keys(generalidades).filter((k) => k !== 'observacoes');
    // Alíquota fixa de ICMS nunca é usada: o AMD calcula pelo estado a estado quando incideIcms=true.
    informadas = informadas.filter((k) => k !== 'aliquotaIcms');
    delete generalidades.aliquotaIcms;
  } else if (codigo !== 'F6') {
    const lida = Object.fromEntries(lido.taxasLidas.map(([n, v]) => [n, num(v)]));
    generalidades = { tipoCalculo: cotacoes.lista.some((c) => c.valorFixo > 0) ? 'FAIXA_DE_PESO' : 'PERCENTUAL', observacoes: '' };
    const por = (k, v) => { if (v !== null && v !== undefined) { generalidades[k] = v; informadas.push(k); } };
    informadas.push('tipoCalculo');
    por('gris', lida.GRIS); por('pedagio', lida['Pedágio']); por('tas', lida.TAS); por('ctrc', lida.CTRC);
    por('cubagem', d.cubagem ? num(d.cubagem) : null);
    if (d.icms) por('incideIcms', d.icms === 'a incluir');
  }
  // Ad valorem fica nas cotações (por rota); se vier também nas generalidades, zerar para evitar cobrança dupla.
  if (generalidades?.adValorem > 0 && cotacoes.lista.some((c) => (c.adVal ?? 0) > 0)) {
    descartar('generalidades', `ad valorem zerado (${generalidades.adValorem}% nas generalidades, mas já está nas cotações por rota — aplicar duas vezes seria cobrança dupla)`, 1);
    generalidades.adValorem = 0;
    informadas = informadas.filter((k) => k !== 'adValorem');
  }

  const nomesRota = new Set(rotas.lista.map((r) => norm(r.cotacao)));
  const nomesFrete = new Set(cotacoes.lista.map((c) => norm(c.rota)));
  const semFrete = [...new Set(rotas.lista.map((r) => r.cotacao).filter((c) => !nomesFrete.has(norm(c))))];
  const semRota = [...new Set(cotacoes.lista.map((c) => c.rota).filter((c) => !nomesRota.has(norm(c))))];
  if (semFrete.length && codigo !== 'F6') return { impedimento: `há cotação com cidade e sem preço (${semFrete.slice(0, 3).join(', ')})` };
  conf.gerados = { rotas: rotas.lista.length, cotacoes: cotacoes.lista.length, taxas: taxasUnicas.length, generalidades: informadas.length };
  return { transportadora: d.transportadora, origem, ibgeOrigem, canal, vigencia, fimVigencia, operacao: d.operacao || '', rotas: rotas.lista, cotacoes: cotacoes.lista, generalidades, informadas, taxas: taxasUnicas, semRota, conferencia: conf };
}

// ---------- Comparacao com o cadastro (somente leitura) ----------
async function tudo(db, tabela, campos, filtro) {
  const out = []; let ultimo = null;
  for (;;) {
    let q = filtro(db.from(tabela).select(campos)).order('id', { ascending: true }).limit(1000);
    if (ultimo) q = q.gt('id', ultimo);
    const { data, error } = await q; // eslint-disable-line no-await-in-loop
    if (error) throw new Error(`${tabela}: ${error.message}`);
    out.push(...data);
    if (data.length < 1000) return out;
    ultimo = data[data.length - 1].id;
  }
}

const nomeLimpo = (v) => norm(v).replace(/\b(ltda|s a|sa|eireli|me|epp|transportes?|transportadora|logistica|cargas?|encomendas?)\b/g, '').replace(/\s+/g, ' ').trim();
export async function acharOrigem(db, { transportadora, origem, canal }) {
  const ts = await tudo(db, 'transportadoras', 'id,nome', (q) => q);
  let cand = ts.filter((t) => norm(t.nome) === norm(transportadora));
  if (!cand.length) cand = ts.filter((t) => nomeLimpo(t.nome) && nomeLimpo(t.nome) === nomeLimpo(transportadora));
  if (cand.length !== 1) {
    const perto = cand.length ? cand : ts.filter((t) => nomeLimpo(transportadora).length > 2 && nomeLimpo(t.nome).includes(nomeLimpo(transportadora)));
    return { achou: false, podeCriarTransportadora: !perto.length, motivo: perto.length ? `não sei qual é a transportadora no cadastro: ${perto.slice(0, 5).map((t) => t.nome).join('; ')}` : `"${transportadora}" não está no cadastro`, candidatas: perto };
  }
  const origens = await tudo(db, 'origens', 'id,cidade,canal,status', (q) => q.eq('transportadora_id', cand[0].id));
  const ativas = origens.filter((o) => !/^inativ[ao]$/i.test(txt(o.status)));
  let naCidade = ativas.filter((o) => norm(o.cidade) === norm(origem));
  let equivalencia = null;
  if (!naCidade.length) {
    const eqs = await tudo(db, 'origem_equivalencias', 'id,transportadora_norm,origem_tabela,origem_tabela_norm,origem_cte,origem_cte_norm,ibge_tabela,ibge_cte', (q) => q);
    const aliases = eqs.filter((e) => nomeLimpo(e.transportadora_norm) === nomeLimpo(cand[0].nome)
      && [e.origem_tabela_norm, e.origem_cte_norm].includes(norm(origem)));
    const destinos = ativas.filter((o) => aliases.some((e) => [e.origem_tabela_norm, e.origem_cte_norm].includes(norm(o.cidade))));
    if (destinos.length === 1) { naCidade = destinos; [equivalencia] = aliases; }
  }
  // No cadastro o combo aparece como AMBOS, B2C+ATACADO ou ATACADO+B2C.
  const canalDe = (o) => (/\+|AMBOS/.test(o.canal) ? 'AMBOS' : o.canal);
  const cobre = (o) => canalDe(o) === canal || canalDe(o) === 'AMBOS' || canal === 'AMBOS';
  const exatas = naCidade.filter((o) => canalDe(o) === canal);
  const lista = exatas.length ? exatas : naCidade.filter(cobre);
  if (!lista.length) return { achou: false, podeCriarOrigem: !naCidade.length, transportadora: cand[0], motivo: naCidade.length ? `${cand[0].nome} em ${origem} só tem o canal ${naCidade.map((o) => o.canal).join(', ')}` : `${cand[0].nome} não tem a origem ${origem}`, origens: ativas };
  if (lista.length > 1) return { achou: false, transportadora: cand[0], motivo: `${cand[0].nome} tem ${lista.length} cadastros de ${origem} (${lista.map((o) => o.canal).join(', ')})`, origens };
  return { achou: true, transportadora: cand[0], origem: lista[0], equivalencia };
}

const deDb = {
  rota: (r) => ({ cotacao: r.nome_rota || r.extra?.cotacao || '', ibgeDestino: txt(r.ibge_destino), cepInicial: txt(r.cep_inicial), prazoEntregaDias: Number(r.prazo_entrega_dias) || 0, grupo: r.grupo_tabela_alternativa || '' }),
  cotacao: (c) => ({ rota: c.rota, pesoMin: Number(c.peso_min) || 0, pesoMax: Number(c.peso_max) || 0, rsKg: Number(c.rs_kg) || 0, excesso: Number(c.excesso) || 0, percentual: Number(c.percentual) || 0, valorFixo: Number(c.valor_fixo) || 0, freteMinimo: Number(c.extra?.freteMinimo) || 0, tipoCalculo: c.extra?.tipoCalculo || '', composicaoFrete: c.extra?.composicaoFrete || '', grupo: c.grupo_tabela_alternativa || '' }),
};
export async function carregarCadastro(db, origemId) {
  const f = (q) => q.eq('origem_id', origemId);
  const [rotas, cotacoes, taxas] = await Promise.all([
    tudo(db, 'rotas', 'id,nome_rota,ibge_destino,cep_inicial,prazo_entrega_dias,extra,grupo_tabela_alternativa', f),
    tudo(db, 'cotacoes', 'id,rota,peso_min,peso_max,rs_kg,excesso,percentual,valor_fixo,extra,grupo_tabela_alternativa', f),
    tudo(db, 'taxas_especiais', 'id,ibge_destino,tda,tdr,trt,suframa,outras,gris,gris_minimo,ad_val,ad_val_minimo,taxas_extras,grupo_tabela_alternativa', f),
  ]);
  const { data: gens, error } = await f(db.from('generalidades').select('*'));
  if (error) throw new Error(`generalidades: ${error.message}`);
  return { rotas: rotas.map(deDb.rota), cotacoes: cotacoes.map(deDb.cotacao), taxas, generalidades: gens || [] };
}

const teto = (v) => (!v || v >= 99998 ? ABERTA : Math.round(v * 100) / 100);
const perto = (a, b, tol) => Math.abs((Number(a) || 0) - (Number(b) || 0)) <= tol;
const CAMPOS = [['valorFixo', 'taxa aplicada', 0.011], ['percentual', 'frete %', 0.0011], ['freteMinimo', 'mínimo', 0.011], ['kg', 'R$/kg ou excedente', 0.0011]];
const comKg = (c) => ({ ...c, kg: Number(excessoVerum(c)) || 0, teto: teto(c.pesoMax) });

// Diferencas entre duas listas de cotacao da mesma praca (casa pela faixa).
function compararFaixas(nova, cad) {
  const a = new Map(nova.map((c) => [comKg(c).teto, comKg(c)])); const b = new Map(cad.map((c) => [comKg(c).teto, comKg(c)]));
  const difs = [];
  // Mesma faixa repetida com valor diferente: o calculo depende de qual linha o AMD pega.
  for (const [lado, lista] of [['tabela', nova], ['cadastro', cad]]) {
    const v = new Map(); lista.forEach((c) => { const x = comKg(c); if (!v.has(x.teto)) v.set(x.teto, { x, s: new Set() }); v.get(x.teto).s.add(`${x.valorFixo}|${x.percentual}|${x.freteMinimo}|${x.kg}`); });
    for (const { x, s } of v.values()) if (s.size > 1) difs.push({ tipo: `faixa repetida com valores diferentes (${lado})`, faixa: x, campo: '', nova: lado === 'tabela' ? [...s].join(' / ') : '', cadastro: lado === 'cadastro' ? [...s].join(' / ') : '' });
  }
  for (const [t, x] of a) {
    const y = b.get(t);
    if (!y) { difs.push({ tipo: 'faixa só na tabela', faixa: x, campo: '', nova: x.valorFixo || x.percentual || x.kg, cadastro: '' }); continue; }
    for (const [k, nomeCampo, tol] of CAMPOS) if (!perto(x[k], y[k], tol)) difs.push({ tipo: 'preço diferente', faixa: x, campo: nomeCampo, nova: x[k] || 0, cadastro: y[k] || 0 });
    if (Math.abs(x.pesoMin - y.pesoMin) > 0.0101) difs.push({ tipo: 'início da faixa diferente', faixa: x, campo: 'peso mínimo', nova: x.pesoMin, cadastro: y.pesoMin });
    if (regraCalculoVerum(x) === 'Maior valor' && txt(x.composicaoFrete) !== txt(y.composicaoFrete)) difs.push({ tipo: 'composição diferente', faixa: x, campo: 'composição', nova: x.composicaoFrete || 'padrão', cadastro: y.composicaoFrete || 'padrão' });
  }
  for (const [t, y] of b) if (!a.has(t)) difs.push({ tipo: 'faixa só no cadastro', faixa: y, campo: '', nova: '', cadastro: y.valorFixo || y.percentual || y.kg });
  return difs;
}

// Compara por CIDADE (IBGE), porque o nome da cotacao costuma mudar entre a transportadora e o AMD.
export function compararGrupo(conv, cad, grupo = '') {
  const rotasCad = cad.rotas.filter((r) => r.grupo === grupo);
  const cotCad = new Map(); cad.cotacoes.filter((c) => c.grupo === grupo).forEach((c) => { const k = norm(c.rota); if (!cotCad.has(k)) cotCad.set(k, []); cotCad.get(k).push(c); });
  const cotNova = new Map(); conv.cotacoes.forEach((c) => { const k = norm(c.rota); if (!cotNova.has(k)) cotNova.set(k, []); cotNova.get(k).push(c); });
  const agrupar = (l) => { const m = new Map(); l.forEach((r) => { if (!m.has(r.ibgeDestino)) m.set(r.ibgeDestino, []); m.get(r.ibgeDestino).push(r); }); return m; };
  const A = agrupar(conv.rotas); const B = agrupar(rotasCad);
  const r = { grupo, rotasCadastro: rotasCad.length, novas: [], removidas: [], prazo: [], semFreteCadastro: [], ambiguas: [], pares: new Map(), iguais: 0 };
  const distintas = (l) => [...new Map(l.map((x) => [norm(x.cotacao), x])).values()];
  for (const [ibge, la] of A) {
    const lb = B.get(ibge);
    if (!lb) { r.novas.push(ibge); continue; }
    const da = distintas(la); const dbb = distintas(lb);
    let casados;
    if (da.length === 1 && dbb.length === 1) casados = [[da[0], dbb[0]]];
    else {
      // Cidade dividida: casa pelo nome da cotacao e depois pelo CEP inicial.
      casados = la.map((x) => [x, lb.find((y) => norm(y.cotacao) === norm(x.cotacao)) || lb.find((y) => x.cepInicial && Number(y.cepInicial) === Number(x.cepInicial))]);
      if (casados.some(([, y]) => !y)) r.ambiguas.push(ibge);
      casados = [...new Map(casados.filter(([, y]) => y).map(([x, y]) => [`${norm(x.cotacao)}|${norm(y.cotacao)}`, [x, y]])).values()];
    }
    for (const [x, y] of casados) {
      if ((x.prazoEntregaDias || 0) !== (y.prazoEntregaDias || 0)) r.prazo.push({ ibge, nova: x.prazoEntregaDias, cadastro: y.prazoEntregaDias });
      const k = `${norm(x.cotacao)}§${norm(y.cotacao)}`;
      if (!r.pares.has(k)) r.pares.set(k, { nova: x.cotacao, cadastro: y.cotacao, cidades: [] });
      r.pares.get(k).cidades.push(ibge);
    }
  }
  for (const ibge of B.keys()) if (!A.has(ibge)) r.removidas.push(ibge);
  for (const par of r.pares.values()) {
    const fc = cotCad.get(norm(par.cadastro));
    if (!fc) { r.semFreteCadastro.push(par); par.difs = []; continue; }
    // A mesma faixa duas vezes no cadastro esconde divergencia.
    const vistos = new Map(); fc.forEach((c) => { const t = `${c.pesoMin}|${teto(c.pesoMax)}`; vistos.set(t, (vistos.get(t) || 0) + 1); });
    par.repetidas = [...vistos.values()].filter((n) => n > 1).length;
    par.difs = compararFaixas(cotNova.get(norm(par.nova)) || [], fc);
    if (!par.difs.length) r.iguais += par.cidades.length;
  }
  r.pares = [...r.pares.values()];
  r.cidadesDiferentes = r.pares.filter((p) => p.difs.length).reduce((s, p) => s + p.cidades.length, 0);
  r.difsPreco = r.pares.reduce((s, p) => s + p.difs.length, 0);
  return r;
}

const GEN = [['incideIcms', 'incide_icms', 'Incide ICMS'], ['aliquotaIcms', 'aliquota_icms', 'Alíquota ICMS'], ['adValorem', 'ad_valorem', 'Ad valorem %'], ['adValoremMinimo', 'ad_valorem_minimo', 'Ad valorem mínimo'], ['pedagio', 'pedagio', 'Pedágio R$/100 kg'], ['gris', 'gris', 'GRIS %'], ['grisMinimo', 'gris_minimo', 'GRIS mínimo'], ['tas', 'tas', 'TAS'], ['ctrc', 'ctrc', 'CTRC'], ['cubagem', 'cubagem', 'Cubagem'], ['tipoCalculo', 'tipo_calculo', 'Tipo de cálculo']];
const extras = (l) => Object.fromEntries((l || []).map((t) => [norm(t.nome), [t.pct, t.min, t.valor, t.valorPorPeso ?? t.valor_por_peso, t.pesoBase ?? t.peso_base, t.valorKg ?? t.valor_kg, t.franquiaKg ?? t.franquia_kg].map((v) => Number(v) || 0).join('/')]));
function compararTaxas(conv, cad, grupo) {
  const difs = [];
  const gen = cad.generalidades.find((g) => (g.grupo_tabela_alternativa || '') === grupo);
  if (conv.generalidades) {
    for (const [k, kdb, nome] of GEN) {
      if (!conv.informadas.includes(k)) continue;
      const a = conv.generalidades[k]; const b = gen?.[kdb];
      const igual = typeof a === 'boolean' ? a === Boolean(b) : (typeof a === 'string' ? norm(a) === norm(b) : perto(a, b, 0.0011));
      if (!igual) difs.push({ onde: 'Generalidades', ibge: '', campo: nome, nova: a, cadastro: gen ? b : '(sem generalidades)' });
    }
  }
  const mapa = new Map(cad.taxas.filter((t) => (t.grupo_tabela_alternativa || '') === grupo).map((t) => [txt(t.ibge_destino), t]));
  if (conv.taxas.length) {
    const CT = [['tda', 'tda', 'TDA'], ['trt', 'trt', 'TRT'], ['suframa', 'suframa', 'Suframa'], ['outras', 'outras', 'Outras'], ['gris', 'gris', 'GRIS %'], ['grisMinimo', 'gris_minimo', 'GRIS mínimo'], ['adVal', 'ad_val', 'Ad valorem %'], ['adValMinimo', 'ad_val_minimo', 'Ad valorem mínimo']];
    for (const t of conv.taxas) {
      const c = mapa.get(t.ibgeDestino);
      for (const [k, kdb, nome] of CT) if (!perto(t[k], c?.[kdb], 0.011)) difs.push({ onde: 'Taxa por destino', ibge: t.ibgeDestino, campo: nome, nova: t[k] ?? 0, cadastro: c?.[kdb] ?? 0 });
      const a = extras(t.taxasExtras); const b = extras(c?.taxas_extras);
      for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) if ((a[n] || '0/0/0/0/0/0/0') !== (b[n] || '0/0/0/0/0/0/0')) difs.push({ onde: 'Taxa por destino', ibge: t.ibgeDestino, campo: n, nova: a[n] || '', cadastro: b[n] || '' });
      mapa.delete(t.ibgeDestino);
    }
    for (const [ibge, c] of mapa) if (['tda', 'tdr', 'trt', 'suframa', 'outras'].some((k) => Number(c[k]) > 0) || (c.taxas_extras || []).length) difs.push({ onde: 'Taxa por destino', ibge, campo: 'cidade com taxa só no cadastro', nova: '', cadastro: ['tda', 'trt', 'suframa', 'outras'].filter((k) => Number(c[k])).map((k) => `${k.toUpperCase()} ${c[k]}`).join(', ') });
  }
  return difs;
}

export async function compararComCadastro(db, conv) {
  const alvo = await acharOrigem(db, conv);
  if (!alvo.achou) {
    if (alvo.podeCriarTransportadora || alvo.podeCriarOrigem) {
      const transportadora = alvo.transportadora || { id: crypto.randomUUID(), nome: conv.transportadora };
      const origemCadastro = { id: crypto.randomUUID(), cidade: conv.origem, canal: conv.canal, status: 'Ativa' };
      return { ...alvo, achou: true, novaTransportadora: Boolean(alvo.podeCriarTransportadora), novaOrigem: true, transportadora, origem: origemCadastro, origemCadastro, vazia: true, grupo: '', taxas: [] };
    }
    return alvo;
  }
  const cad = await carregarCadastro(db, alvo.origem.id);
  const grupos = [...new Set([...cad.rotas.map((r) => r.grupo), ...cad.cotacoes.map((c) => c.grupo)])];
  if (!grupos.length) return { ...alvo, vazia: true, taxas: compararTaxas(conv, cad, '') };
  // Com reajuste cadastrado como tabela alternativa, mostra a mais parecida e diz qual foi.
  const analises = grupos.map((g) => ({ ...compararGrupo(conv, cad, g), taxas: compararTaxas(conv, cad, g) }));
  const nota = (a) => a.iguais * 1000 - a.cidadesDiferentes - a.novas.length - a.removidas.length;
  analises.sort((a, b) => nota(b) - nota(a));
  const rotuloGrupo = (g) => { const x = cad.generalidades.find((y) => (y.grupo_tabela_alternativa || '') === g); return `${g || 'principal'}${x?.vigencia_inicio ? ` (desde ${x.vigencia_inicio})` : ''}`; };
  return { ...alvo, ...analises[0], origemCadastro: alvo.origem, grupoNome: rotuloGrupo(analises[0].grupo), outrosGrupos: grupos.filter((g) => g !== analises[0].grupo).map(rotuloGrupo) };
}

// ---------- Saida ----------
const br = (v) => (typeof v === 'number' ? v.toLocaleString('pt-BR', { maximumFractionDigits: 4 }) : String(v ?? ''));
const faixaTxt = (c) => (c ? `${br(c.pesoMin)} a ${c.teto >= ABERTA ? 'aberta' : br(c.pesoMax)}` : '');
export function semDivergencia(c) { return Boolean(c.achou && !c.vazia && !c.difsPreco && !c.novas.length && !c.removidas.length && !c.prazo.length && !c.semFreteCadastro.length && !c.ambiguas.length && !c.taxas.length); }

export function textoComparacao(c, conv) {
  const L = ['**Batimento com o cadastro do AMD**'];
  if (!c.achou) return [...L, `Não comparei: ${c.motivo}.`].join('\n');
  L.push(`${c.transportadora.nome} · ${c.origem.cidade} · ${c.origem.canal}${c.vazia ? '' : ` · tabela ${c.grupoNome}`}`);
  if (c.equivalencia) L.push(`- Origem localizada pela equivalência ${c.equivalencia.origem_cte} ↔ ${c.equivalencia.origem_tabela}.`);
  if (c.novaTransportadora) return [...L, 'A transportadora e a origem ainda não existem: a migration preparará ambas com novos UUIDs para revisão.'].join('\n');
  if (c.novaOrigem) return [...L, 'A transportadora existe, mas esta origem não: a migration preparará a nova origem para revisão.'].join('\n');
  if (c.vazia) return [...L, 'A origem existe, mas está sem rotas e sem preços: seria um cadastro novo.'].join('\n');
  if (conv.rotas.length || conv.cotacoes.length) {
    L.push(`- Cidades com preço igual: **${br(c.iguais)}**; com preço diferente: **${br(c.cidadesDiferentes)}**.`);
    if (c.novas.length) L.push(`- Cidades só na tabela recebida: ${br(c.novas.length)}.`);
    if (c.removidas.length) L.push(`- Cidades só no cadastro: ${br(c.removidas.length)}.`);
    if (c.prazo.length) L.push(`- Prazo diferente: ${br(c.prazo.length)} cidades.`);
    if (c.semFreteCadastro.length) L.push(`- ⚠️ Cotações cadastradas **sem preço** (cálculo zerado): ${c.semFreteCadastro.slice(0, 4).map((p) => p.cadastro).join(', ')}${c.semFreteCadastro.length > 4 ? ` e mais ${c.semFreteCadastro.length - 4}` : ''}.`);
    if (c.ambiguas.length) L.push(`- Cidades divididas que não consegui casar: ${br(c.ambiguas.length)}.`);
    const rep = c.pares.filter((p) => p.repetidas).length; if (rep) L.push(`- ⚠️ ${br(rep)} cotações têm a mesma faixa cadastrada mais de uma vez.`);
    const ex = c.pares.flatMap((p) => p.difs.map((d) => ({ p, d }))).slice(0, 3);
    if (ex.length) { L.push('- Exemplos:'); ex.forEach(({ p, d }) => L.push(`  - ${p.cadastro}, ${faixaTxt(d.faixa)} kg, ${d.campo || d.tipo}: tabela ${br(d.nova) || '-'} × cadastro ${br(d.cadastro) || '-'}`)); }
  }
  if (c.taxas.length) {
    const g = c.taxas.filter((x) => x.onde === 'Generalidades');
    if (g.length) L.push(`- Generalidades diferentes: ${g.slice(0, 6).map((x) => `${x.campo} (tabela ${typeof x.nova === 'boolean' ? (x.nova ? 'sim' : 'não') : br(x.nova)} × cadastro ${typeof x.cadastro === 'boolean' ? (x.cadastro ? 'sim' : 'não') : br(x.cadastro)})`).join('; ')}.`);
    const t = c.taxas.length - g.length; if (t) L.push(`- Taxas por destino diferentes: ${br(t)}.`);
  }
  const naoComparados = [];
  if (!conv.taxas.length) naoComparados.push('taxas por destino');
  if (conv.generalidades) { const f = GEN.filter(([k]) => !conv.informadas.includes(k)).map(([, , n]) => n); if (f.length) naoComparados.push(`generalidades não informadas (${f.join(', ')})`); } else naoComparados.push('generalidades');
  if (naoComparados.length) L.push(`- Não comparado, porque não veio na tabela: ${naoComparados.join('; ')}.`);
  if (c.outrosGrupos?.length) L.push(`- Há outra tabela nessa origem: ${c.outrosGrupos.join('; ')}. Mostrei a mais parecida com a recebida.`);
  if (semDivergencia(c)) L.push('', '✅ O que veio na tabela está igual ao cadastro.');
  return L.join('\n');
}

const arq = (v) => norm(v).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export function gerarArquivos(conv, comp, municipios = new Map()) {
  const unidades = conv.canal === 'AMBOS' ? ['0001 - B2B', '0001 - B2C'] : [conv.canal === 'B2C' ? '0001 - B2C' : '0001 - B2B'];
  const base = [conv.transportadora, conv.origem, conv.canal].map(arq).join('-');
  const serial = (iso) => (/^\d{4}-\d\d-\d\d$/.test(iso) ? iso : '');
  const out = [];
  const rotas = unidades.flatMap((u) => conv.rotas.map((r) => ({ 'Nome da transportadora': conv.transportadora, 'Código da unidade': u, Cotação: r.cotacao, 'Código IBGE Origem': r.ibgeOrigem || conv.ibgeOrigem, 'Código IBGE Destino': r.ibgeDestino, 'CEP inicial': r.cepInicial, 'CEP final': r.cepFinal, 'Método de envio': r.metodoEnvio || 'Normal', 'Prazo de entrega': r.prazoEntregaDias, 'Início da vigência': serial(r.inicioVigencia), 'Término da vigência': serial(r.fimVigencia) })));
  const fretes = unidades.flatMap((u) => conv.cotacoes.map((c) => ({ 'Nome da transportadora': conv.transportadora, 'Código da unidade': u, 'Regra de cálculo': regraCalculoVerum(c), 'Rota do frete': c.rota, 'Peso mínimo': c.pesoMin, 'Peso limite': c.pesoMax, 'Excesso de peso': excessoVerum(c), 'Taxa aplicada': c.valorFixo, 'Frete percentual': c.percentual, 'Frete mínimo': c.freteMinimo, 'Composição do frete': c.composicaoFrete === 'PESO_MAIS_PERCENTUAL' ? 'PESO + PERCENTUAL OU MÍNIMO' : 'PADRÃO', 'Início da vigência': serial(c.inicioVigencia), 'Fim da vigência': serial(c.fimVigencia) })));
  if (rotas.length) out.push({ nome: `${base}-rotas-verum.xlsx`, bytes: Buffer.from(montarXlsxVerum('rotas', rotas)) });
  if (fretes.length) out.push({ nome: `${base}-fretes-verum.xlsx`, bytes: Buffer.from(montarXlsxVerum('cotacoes', fretes)) });
  const wb = XLSX.utils.book_new();
  const aba = (nome, rows, vazio = 'Nada a mostrar') => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows.length ? rows : [{ Aviso: vazio }]), nome);
  const cid = (i) => municipios.get(i) || '';
  if (comp?.achou && !comp.vazia) {
    aba('Preços divergentes', comp.pares.flatMap((p) => p.difs.map((d) => ({ Tipo: d.tipo, 'Cotação da tabela': p.nova, 'Cotação no AMD': p.cadastro, Cidades: p.cidades.length, Faixa: faixaTxt(d.faixa), Campo: d.campo, Tabela: d.nova, Cadastro: d.cadastro, Diferença: typeof d.nova === 'number' && typeof d.cadastro === 'number' ? Math.round((d.nova - d.cadastro) * 1e6) / 1e6 : '' }))).slice(0, 100000));
    aba('Cidades e prazos', [...comp.novas.map((i) => ({ Tipo: 'só na tabela', IBGE: i, Cidade: cid(i) })), ...comp.removidas.map((i) => ({ Tipo: 'só no cadastro', IBGE: i, Cidade: cid(i) })), ...comp.ambiguas.map((i) => ({ Tipo: 'cidade dividida, não casada', IBGE: i, Cidade: cid(i) })), ...comp.prazo.map((x) => ({ Tipo: 'prazo diferente', IBGE: x.ibge, Cidade: cid(x.ibge), Tabela: x.nova, Cadastro: x.cadastro }))]);
    aba('Taxas divergentes', comp.taxas.map((x) => ({ Onde: x.onde, IBGE: x.ibge, Cidade: cid(x.ibge), Campo: x.campo, Tabela: x.nova, Cadastro: x.cadastro })));
  }
  aba('Generalidades', conv.generalidades ? GEN.map(([k, , n]) => ({ Campo: n, Valor: conv.informadas.includes(k) ? (typeof conv.generalidades[k] === 'boolean' ? (conv.generalidades[k] ? 'Sim' : 'Não') : conv.generalidades[k]) : 'não informado' })) : []);
  aba('Taxas por destino', conv.taxas.map((t) => ({ IBGE: t.ibgeDestino, Cidade: cid(t.ibgeDestino), TDA: t.tda, TRT: t.trt, Suframa: t.suframa, Outras: t.outras, 'GRIS %': t.gris ?? '', 'Ad valorem %': t.adVal ?? '', Extras: (t.taxasExtras || []).map((x) => x.nome).join(', ') })));
  const k = conv.conferencia;
  aba('Totais', [...Object.entries(k.lidos).map(([n, v]) => ({ Parte: n, Situação: 'lidos', Quantidade: v })), ...Object.entries(k.gerados).map(([n, v]) => ({ Parte: n, Situação: 'gerados', Quantidade: v })), ...k.descartados.map((x) => ({ Parte: x.parte, Situação: `descartados: ${x.motivo}`, Quantidade: x.qtd, Exemplo: x.exemplo })), ...conv.semRota.map((r) => ({ Parte: 'frete sem cidade', Situação: r, Quantidade: 1 }))]);
  out.push({ nome: `${base}-conferencia.xlsx`, bytes: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) });
  // O pacote que a tela usa para enviar a Negociacoes ou ao cadastro.
  const { conferencia, semRota, ...pacote } = conv;
  out.push({ nome: `${base}-amd.json`, bytes: Buffer.from(JSON.stringify({ versao: 1, ...pacote })) });
  const sql = gerarMigrationSQL(conv, comp);
  if (sql) out.push({ nome: `${base}-migration.sql`, bytes: Buffer.from(sql) });
  return out;
}

// ---------- Geracao de migration SQL ----------
const pgStr = (v) => `'${String(v ?? '').replace(/'/g, "''")}'`;
const pgNum = (v) => { const n = Number(v) || 0; return Number.isFinite(n) ? (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000000) / 1000000)) : '0'; };
const pgBool = (v) => (v ? 'true' : 'false');
const dataSer = (v) => (/^\d{4}-\d\d-\d\d$/.test(v || '') ? pgStr(v) : 'null');
const pgJson = (v) => `${pgStr(JSON.stringify(v ?? {}))}::jsonb`;

function extraCotJSON(c) {
  return JSON.stringify({
    faixaPeso: c.rota,
    pesoLimite: Number(c.pesoMax) >= 99998 ? 99999 : (Number(c.pesoMax) || 0),
    excessoPeso: Number(excessoVerum(c)) || 0,
    freteMinimo: Number(c.freteMinimo) || 0,
    tipoCalculo: c.tipoCalculo || 'FAIXA_DE_PESO',
    regraCalculo: regraCalculoVerum(c) === 'Sem regra' ? '' : regraCalculoVerum(c),
    taxaAplicada: Number(c.valorFixo) || 0,
    fretePercentual: Number(c.percentual) || 0,
    origemNegociacao: true,
  });
}

export function impedimentosMigration(conv, comp) {
  const erros = [];
  if (!comp?.achou || !comp.origemCadastro?.id) erros.push('origem de destino não definida');
  if ((comp?.ambiguas || []).length) erros.push(`${comp.ambiguas.length} município(s) com correspondência ambígua`);
  if (!(conv?.rotas || []).length) erros.push('nenhuma rota válida');
  if (!(conv?.cotacoes || []).length) erros.push('nenhuma cotação válida');
  const porIbge = new Map();
  for (const r of conv?.rotas || []) {
    const chave = `${r.ibgeDestino}|${r.cepInicial || ''}|${r.cepFinal || ''}`;
    if (!porIbge.has(chave)) porIbge.set(chave, new Set());
    porIbge.get(chave).add(norm(r.cotacao));
  }
  const conflitos = [...porIbge.values()].filter((nomes) => nomes.size > 1).length;
  if (conflitos) erros.push(`${conflitos} destino(s) apontando para cotações diferentes na mesma faixa de CEP`);
  const nomesRotas = new Set((conv?.rotas || []).map((r) => norm(r.cotacao)));
  const semCidade = [...new Set((conv?.cotacoes || []).filter((c) => !nomesRotas.has(norm(c.rota))).map((c) => c.rota))];
  if (semCidade.length) erros.push(`${semCidade.length} cotação(ões) sem município`);
  return erros;
}

export function gerarMigrationSQL(conv, comp) {
  if (impedimentosMigration(conv, comp).length) return null;
  const origemId = comp.origemCadastro.id;
  const transp = comp.transportadora?.nome || conv.transportadora || '';
  const origem = comp.origemCadastro.cidade || conv.origem || '';
  const dt = new Date().toISOString().slice(0, 10);
  const grupo = comp.grupo || '';
  const grupoSql = pgStr(grupo);
  const escopoGrupo = `coalesce(grupo_tabela_alternativa, '') = ${grupoSql}`;
  const L = [];
  L.push(`-- Migration: espelhar tabela oficial no AMD`);
  L.push(`-- ${transp} · ${origem} · ${conv.canal}`);
  L.push(`-- Gerada pela ADA em ${dt} — revisar antes de aplicar no Supabase`);
  L.push('');
  L.push('begin;');
  L.push('');
  if (comp.novaTransportadora) {
    L.push('-- 0. Criar transportadora e origem inexistentes ─────────────────────');
    L.push(`insert into public.transportadoras (id, nome) values (${pgStr(comp.transportadora.id)}, ${pgStr(conv.transportadora)});`);
  }
  if (comp.novaOrigem) {
    L.push(`${comp.novaTransportadora ? '' : '-- 0. Criar origem inexistente\n'}insert into public.origens (id, transportadora_id, cidade, canal, status)`);
    L.push(`values (${pgStr(origemId)}, ${pgStr(comp.transportadora.id)}, ${pgStr(conv.origem)}, ${pgStr(conv.canal)}, 'Ativa');`);
    L.push('');
  }
  L.push(`-- Escopo protegido: origem ${origemId}; grupo ${grupo || 'principal'}.`);
  L.push('-- Não altera os demais grupos/tabelas alternativas da origem.');
  L.push('');

  if ((conv.rotas || []).length) {
    L.push('-- 1. Espelhar rotas e prazos ────────────────────────────────────────');
    L.push(`delete from public.rotas where origem_id = ${pgStr(origemId)} and ${escopoGrupo};`);
    L.push('');
    L.push('insert into public.rotas');
    L.push('  (origem_id, nome_rota, ibge_origem, ibge_destino, canal, prazo_entrega_dias,');
    L.push('   valor_minimo_frete, codigo_unidade, cep_inicial, cep_final, metodo_envio,');
    L.push('   inicio_vigencia, fim_vigencia, extra, payload, grupo_tabela_alternativa)');
    L.push('values');
    conv.rotas.forEach((r, i) => {
      const vals = [pgStr(origemId), pgStr(r.cotacao), pgStr(r.ibgeOrigem || conv.ibgeOrigem || ''), pgStr(r.ibgeDestino), pgStr(r.canal || conv.canal), pgNum(r.prazoEntregaDias || 999), '0', pgStr(''), pgStr(r.cepInicial || ''), pgStr(r.cepFinal || ''), pgStr(r.metodoEnvio || 'Normal'), dataSer(r.inicioVigencia), dataSer(r.fimVigencia), pgJson({ origemNegociacao: true }), pgJson({}), grupo ? grupoSql : 'null'];
      L.push(`  (${vals.join(', ')})${i === conv.rotas.length - 1 ? ';' : ','}`);
    });
    L.push('');
  }

  const cotacoes = conv.cotacoes || [];
  if (cotacoes.length) {
    L.push('-- 2. Espelhar cotações ──────────────────────────────────────────────');
    L.push(`delete from public.cotacoes where origem_id = ${pgStr(origemId)} and ${escopoGrupo};`);
    L.push('');
    L.push(`insert into public.cotacoes`);
    L.push(`  (id, origem_id, rota, peso_min, peso_max, rs_kg, excesso, percentual, valor_fixo, extra, payload, grupo_tabela_alternativa)`);
    L.push('values');
    cotacoes.forEach((c, i) => {
      const id = crypto.randomUUID();
      const pesoMax = Number(c.pesoMax) >= 99998 ? 99999 : (Number(c.pesoMax) || 0);
      const extra = extraCotJSON(c);
      const isLast = i === cotacoes.length - 1;
      L.push(`  (${pgStr(id)}, ${pgStr(origemId)}, ${pgStr(c.rota)}, ${pgNum(c.pesoMin)}, ${pgNum(pesoMax)}, ${pgNum(c.rsKg || 0)}, ${pgNum(Number(excessoVerum(c)) || 0)}, ${pgNum(c.percentual || 0)}, ${pgNum(c.valorFixo || 0)}, ${pgStr(extra)}::jsonb, '{}'::jsonb, ${grupo ? grupoSql : 'null'})${isLast ? ';' : ','}`);
    });
    L.push('');
  }

  if (conv.generalidades) {
    const g = conv.generalidades;
    const tipos = { incideIcms: pgBool, tipoCalculo: pgStr };
    const informadas = new Set(conv.informadas || []);
    const campos = GEN.filter(([k]) => informadas.has(k)).map(([k, db]) => ({ k, db, sql: (tipos[k] || pgNum)(g[k]) }));
    if (campos.length) {
      L.push('-- 3. Atualizar somente as generalidades informadas ──────────────────');
      L.push('insert into public.generalidades');
      L.push(`  (origem_id, grupo_tabela_alternativa, ${campos.map((x) => x.db).join(', ')})`);
      L.push(`values (${pgStr(origemId)}, ${grupoSql}, ${campos.map((x) => x.sql).join(', ')})`);
      L.push('on conflict (origem_id, grupo_tabela_alternativa) do update set');
      L.push(`  ${campos.map((x) => `${x.db}=excluded.${x.db}`).join(', ')};`);
      L.push('');
    }
  }

  if ((conv.taxas || []).length) {
    L.push('-- 4. Espelhar taxas por destino ─────────────────────────────────────');
    L.push(`delete from public.taxas_especiais where origem_id = ${pgStr(origemId)} and ${escopoGrupo};`);
    L.push('insert into public.taxas_especiais');
    L.push('  (id, origem_id, ibge_destino, tda, tdr, trt, suframa, outras, gris, gris_minimo, ad_val, ad_val_minimo, taxas_extras, extra, grupo_tabela_alternativa)');
    L.push('values');
    conv.taxas.forEach((t, i) => {
      const vals = [pgStr(crypto.randomUUID()), pgStr(origemId), pgStr(t.ibgeDestino), pgNum(t.tda), pgNum(t.tdr), pgNum(t.trt), pgNum(t.suframa), pgNum(t.outras), pgNum(t.gris), pgNum(t.grisMinimo), pgNum(t.adVal), pgNum(t.adValMinimo), pgJson(t.taxasExtras || []), pgJson({}), grupo ? grupoSql : 'null'];
      L.push(`  (${vals.join(', ')})${i === conv.taxas.length - 1 ? ';' : ','}`);
    });
    L.push('');
  }

  const nomes = [...new Set(conv.rotas.map((r) => r.cotacao))];
  L.push('-- 5. Validação obrigatória antes do commit ──────────────────────────');
  L.push('do $$');
  L.push('declare v_rotas bigint; v_cotacoes bigint; v_duplicadas bigint; v_sem_preco bigint;');
  L.push('begin');
  L.push(`  select count(*) into v_rotas from public.rotas where origem_id = ${pgStr(origemId)} and ${escopoGrupo};`);
  L.push(`  if v_rotas <> ${conv.rotas.length} then raise exception 'Validação ADA: esperado ${conv.rotas.length} rotas, encontrado %', v_rotas; end if;`);
  L.push(`  select count(*) into v_cotacoes from public.cotacoes where origem_id = ${pgStr(origemId)} and ${escopoGrupo};`);
  L.push(`  if v_cotacoes <> ${conv.cotacoes.length} then raise exception 'Validação ADA: esperado ${conv.cotacoes.length} cotações, encontrado %', v_cotacoes; end if;`);
  L.push(`  select count(*) into v_duplicadas from (select ibge_destino, coalesce(cep_inicial,''), coalesce(cep_final,'') from public.rotas where origem_id = ${pgStr(origemId)} and ${escopoGrupo} group by 1,2,3 having count(*) > 1) d;`);
  L.push("  if v_duplicadas > 0 then raise exception 'Validação ADA: % destinos duplicados', v_duplicadas; end if;");
  L.push(`  select count(*) into v_sem_preco from (select unnest(array[${nomes.map(pgStr).join(', ')}]) rota) r where not exists (select 1 from public.cotacoes c where c.origem_id = ${pgStr(origemId)} and coalesce(c.grupo_tabela_alternativa, '') = ${grupoSql} and c.rota = r.rota);`);
  L.push("  if v_sem_preco > 0 then raise exception 'Validação ADA: % nomes de rota sem cotação', v_sem_preco; end if;");
  L.push('end $$;');
  L.push('');

  L.push('commit;');
  return L.join('\n');
}

export async function municipiosDe(db) {
  const l = await tudo(db, 'ibge_municipios', 'id,codigo_municipio_completo,sigla_uf,nome_municipio_sem_acento', (q) => q);
  return l.map((m) => ({ ibge: txt(m.codigo_municipio_completo), uf: m.sigla_uf, nome: m.nome_municipio_sem_acento }));
}

// Fecha o ciclo: triagem completa -> conversao -> batimento -> texto + arquivos.
export async function montarTabelaAmd(db, triagem) {
  if (!triagem.completo || !CONVERTE.includes(triagem.codigo)) return null;
  const lista = await municipiosDe(db);
  const mapa = new Map(lista.map((m) => [m.ibge, `${m.nome}/${m.uf}`]));
  const o = txt(triagem.dados.origem); const ibge = (o.match(/^IBGE (\d{7})$/) || [])[1];
  const uf = (o.match(/[-/]\s*((?!GP$)[A-Z]{2})$/i) || [])[1]?.toUpperCase();
  const cidade = ORIGEM_UNICA(o);
  // Origens cadastradas como "Contagem GP" ou "FILIAL MONTES CLAROS": o municipio e o nome sem o complemento.
  const municipio = cidade.replace(/\(.*?\)/g, ' ').replace(/\s+x\s+.*$/i, '').replace(/^filial\s+/i, '').replace(/(\s+-)?\s+(gp|grip|hub)$/i, '').trim();
  const cands = ibge ? lista.filter((m) => m.ibge === ibge) : lista.filter((m) => norm(m.nome) === norm(municipio) && (!uf || m.uf === uf));
  if (cands.length !== 1) return { texto: `**Conversão:** não gerei os arquivos porque a origem "${o}" ${cands.length ? 'existe em mais de um estado; informe a UF' : 'não está na lista de municípios'}.`, arquivos: [] };
  const conv = converter(triagem, { nomeOrigem: ibge ? cands[0].nome : cidade, ibgeOrigem: cands[0].ibge });
  if (conv.impedimento) return { texto: `**Conversão:** não gerei os arquivos porque ${conv.impedimento}.`, arquivos: [] };
  let comp; try { comp = await compararComCadastro(db, conv); } catch (e) { comp = { achou: false, motivo: `erro ao ler o cadastro (${e.message})` }; }
  const g = conv.conferencia.gerados;
  const L = ['**Tabela no formato AMD**', `- ${br(g.rotas)} rotas, ${br(g.cotacoes)} preços, ${br(g.taxas)} taxas por destino e ${br(g.generalidades)} generalidades informadas.`];
  conv.conferencia.descartados.forEach((x) => L.push(`- Fora: ${br(x.qtd)} ${x.parte}, ${x.motivo}${x.exemplo ? ` (ex.: ${x.exemplo})` : ''}.`));
  if (conv.semRota.length) L.push(`- ${br(conv.semRota.length)} cotações têm preço e nenhuma cidade.`);
  L.push('', textoComparacao(comp, conv));
  const bloqueios = impedimentosMigration(conv, comp);
  if (bloqueios.length) L.push('', '**Cadastro bloqueado**', `- ${bloqueios.join('; ')}. Corrija esses pontos antes de cadastrar.`);
  else if (comp?.achou) L.push('', '**Pronta para cadastrar**', '- A Ada poderá arquivar os originais, salvar um backup recuperável, espelhar a tabela no AMD e conferir novamente o que ficou gravado.');
  return { texto: L.join('\n'), arquivos: gerarArquivos(conv, comp, mapa), conv, comp };
}
