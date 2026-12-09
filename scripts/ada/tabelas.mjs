// Triagem de tabela de frete na ADA: reconhece o formato, diz o que leu, confere e pede o que falta.
// Tudo em codigo: nenhum preco passa pelo modelo e nada e gravado no cadastro. A conversao fica em tabelasAmd.mjs. Guia: docs/ada.md
import * as XLSX from 'xlsx';
import { parseNumeroPlanilha } from '../../src/utils/parseNumeroPlanilha.js';
import { obterUfPorCodigoIbge } from '../../src/utils/formatacaoTabela.js';

export const MAX_BYTES = 40 * 1024 * 1024;
const MAX_LINHAS = 60000;
const MAX_COLUNAS = 120;
const EXT_PLANILHA = ['xlsx', 'xls', 'xlsb', 'xlsm', 'csv'];
const UFS = new Set('AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO'.split(' '));

const extensao = (nome = '') => String(nome).split('.').pop().toLowerCase();
export const norm = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9%$]+/g, ' ').trim();
const vazio = (v) => v === null || v === undefined || String(v).trim() === '';
const num = (v) => parseNumeroPlanilha(v, null);
const umOuMais = (n, s, p) => `${Number(n).toLocaleString('pt-BR')} ${n === 1 ? s : p}`;
const listar = (l, max = 6) => `${l.slice(0, max).join(', ')}${l.length > max ? ` e mais ${l.length - max}` : ''}`;

// Peso em texto: virgula sozinha e decimal ("10,001" = 10,001 kg).
export function peso(v) {
  if (typeof v === 'number') return v;
  const t = String(v ?? '').replace(/[^0-9.,]/g, '');
  if (!t) return null;
  return t.includes(',') && !t.includes('.') ? Number(t.replace(',', '.')) : num(t);
}

// "0 a 10 kg", "10,001 a 20Kg", "0-2", "ate 10", "acima de 300", "100+" -> { min, max } (max null = aberta)
export function lerFaixa(v) {
  const t = String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!t || t.length > 60 || /\d{2}\/\d{2}/.test(t)) return null;
  let m = t.match(/^(?:de )?(\d[\d.,]*) ?(?:kgs?)? ?(?:a|ate|-|–|\/) ?(\d[\d.,]*) ?(?:kgs?)?\b/);
  if (m) {
    // "10.001 a 20": ponto de milhar nao cabe, entao e decimal
    const max = peso(m[2]); let min = peso(m[1]);
    if (min >= max && /^\d+\.\d+$/.test(m[1])) min = Number(m[1]);
    return max > min ? { min, max } : null;
  }
  m = t.match(/^(?:acima(?: de)?|maior que|>|excedente(?: acima de)?) ?(\d[\d.,]*)/) || t.match(/^(\d[\d.,]*) ?(?:kg)? ?\+$/);
  if (m) return { min: peso(m[1]), max: null };
  m = t.match(/^ate ?(\d[\d.,]*) ?(?:kgs?)?$/);
  if (m) return { min: 0, max: peso(m[1]) };
  return null;
}

// ---------- Leitura ----------
function matrizDaAba(ws) {
  const ref = ws?.['!fullref'] || ws?.['!ref'];
  if (!ref) return { linhas: [], totalLinhas: 0, cortada: false };
  const r = XLSX.utils.decode_range(ref);
  const totalLinhas = r.e.r - r.s.r + 1;
  // Planilha formatada ate a coluna XFD derruba a leitura: limita a area util.
  const fim = { r: Math.min(r.e.r, r.s.r + MAX_LINHAS - 1), c: Math.min(r.e.c, r.s.c + MAX_COLUNAS - 1) };
  const linhas = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', range: { s: r.s, e: fim }, blankrows: true });
  const pct = [];
  for (let i = r.s.r; i <= fim.r; i += 1) for (let j = r.s.c; j <= fim.c; j += 1) { const c = ws[XLSX.utils.encode_cell({ r: i, c: j })]; if (c?.t === 'n' && /%\s*$/.test(c.w || '')) pct.push([i - r.s.r, j - r.s.c]); }
  return { linhas, totalLinhas, cortada: totalLinhas > MAX_LINHAS, offset: r.s.r, pct };
}

// Cabecalho = linha com mais rotulos que casam com colunas conhecidas (aceita 2 linhas: grupo + campo).
const COLUNAS = {
  transportadora: /^(nome da transportadora|transportadora)$/, unidade: /^codigo da? unidade$/, cotacao: /^cotacao$/, rotaFrete: /^rota do frete$/,
  ibgeOrigem: /^(codigo )?ibge (de )?origem$/, ibgeDestino: /^((cod(igo)?|cd) )?ibge( (de )?destino| municipio)?$|^cod ibge$/, cidade: /^(cidade( de)? destino|municipio|cidade|localidade|nm cidade)$/,
  cidadeOrigem: /^(cidade (de )?origem|origem)$/, uf: /^(uf( de)? destino|uf|estado destino|estado|uf tarifa)$/, cepIni: /^(cep (inicial|de|inicio|ini)|cepi)$/, cepFim: /^(cep (final|ate|fim)|cepf)$/,
  prazo: /^prazo|^prazo de entrega|dias uteis/, prazoDevol: /^prazo (devoluc|retorno|reversa)/, prazoMax: /^prazo (max|maximo|limite|final|maxi)/, regiao: /^(regiao|praca|regiao igual aba tabela|regiao tarifaria|mesoregiao|mesorregiao|ds tarifa)/, faixa: /^(faixa( de)? peso( kg)?|tabela peso|faixa)$/,
  pesoMin: /^peso (minimo|min|inicial|de)$/, pesoMax: /^peso (limite|maximo|max|final|ate)$/, excesso: /^(excesso de peso|excedente)/, taxa: /^taxa aplicada/, percentual: /^frete percentual|^frete %$/,
  minimo: /^frete minimo|^minimo( r\$)?$/, frete: /^frete( kg| r\$| percentual| %|$)/, adValorem: /^ad valorem(?! minimo)/, regra: /^regra de calculo$/, composicao: /^composicao do frete$/,
  iniVig: /^(inicio da vigencia|dt inicio vigencia)$/, fimVig: /^(fim|termino) da vigencia$|^dt final vigencia$/, tda: /^tda/, trt: /^trt/, suframa: /^suframa/, gris: /^gris/, icms: /^incide icms$/, veiculo: /^(tipo de )?veiculo$/, destino: /^destino$/, pedagio: /^pedagio/, cubagem: /^cubagem/,
};
function acharCabecalho(linhas) {
  let melhor = null;
  linhas.slice(0, 60).forEach((linha, i) => {
    const cels = linha.map(norm);
    const cols = {};
    cels.forEach((c, j) => { if (c) Object.entries(COLUNAS).forEach(([k, re]) => { if (re.test(c)) (cols[k] ||= []).push(j); }); });
    const faixas = linha.map((v, j) => ({ j, f: typeof v === 'string' ? lerFaixa(v) : null })).filter((x) => x.f);
    // Pesos como numero no titulo (LATAM: 1, 2, 3 ... 100)
    const nums = linha.map((v, j) => ({ j, n: typeof v === 'number' ? v : (/^\d{1,4}$/.test(String(v).trim()) ? Number(v) : null) })).filter((x) => x.n !== null && x.n <= 5000);
    const crescente = nums.length >= 8 && nums.every((x, k) => !k || x.n > nums[k - 1].n);
    // Linha so de campos de valor (Frete %, Minimo) e o 2o titulo: o cabecalho e o de cima, com a UF.
    const ancora = ['uf', 'rotaFrete', 'ibgeDestino', 'faixa', 'cidade', 'destino', 'transportadora', 'cotacao'].some((k) => cols[k]);
    const pontos = (ancora ? Object.keys(cols).length : 0) + (faixas.length >= 3 ? 3 : 0) + (crescente && cols.uf ? 3 : 0);
    if (pontos >= 2 && (!melhor || pontos > melhor.pontos)) melhor = { i, cols, faixas: faixas.length >= 3 ? faixas : [], pesos: crescente && !faixas.length ? nums : [], pontos };
  });
  return melhor;
}

const PAPEL = {
  VERUM_ROTAS: 'rotas (modelo Verum/MD)', VERUM_FRETES: 'fretes (modelo Verum/MD)', TAXAS_DESTINO: 'taxas por destino', GENERALIDADES: 'generalidades (modelo MD)', FICHA: 'ficha de cadastro e generalidades',
  PERCENTUAL_REGIAO: 'preço percentual por UF e região', FAIXA_REGIAO: 'preço por faixa, UF e região', FAIXA_LINHA: 'preço por faixa, uma linha por faixa', MATRIZ_FAIXAS: 'matriz com faixas de peso nas colunas',
  ATENDIMENTO: 'cidades atendidas (praça e prazo)', LOTACAO: 'lotação', APOIO: 'apoio (ignorada)', VAZIA: 'vazia (ignorada)', DESCONHECIDA: 'não reconhecida',
};
const DE_PRECO = ['VERUM_FRETES', 'PERCENTUAL_REGIAO', 'FAIXA_REGIAO', 'FAIXA_LINHA', 'MATRIZ_FAIXAS'];

function papelDaAba(nome, linhas, cab) {
  if (!linhas.some((l) => l.some((v) => !vazio(v)))) return 'VAZIA';
  const n = norm(nome);
  if (/^(apoio|volumetria|instruc|legenda|listas?$|resumo|nao atende)/.test(n) || linhas.slice(0, 2).some((l) => l.some((v) => norm(v) === 'volumetria geral'))) return 'APOIO';
  const topo = linhas.slice(0, 8).flat().map(norm);
  if (/ficha|^cadastro$/.test(n) || topo.some((v) => /^(ficha cadastral|ficha de cadastro)$/.test(v))) return 'FICHA';
  const c = cab?.cols;
  if (!c) return 'DESCONHECIDA';
  if (c.rotaFrete && (c.pesoMax || c.taxa)) return 'VERUM_FRETES';
  if (c.cotacao && c.ibgeDestino && (c.unidade || c.transportadora)) return 'VERUM_ROTAS';
  if (c.veiculo && c.destino) return 'LOTACAO';
  if (c.transportadora && (c.icms || (c.gris && c.cidadeOrigem)) && !c.ibgeDestino) return 'GENERALIDADES';
  const linhaAbaixo = (linhas[cab.i + 1] || []).map(norm);
  const par = (re) => [...(linhas[cab.i] || []).map(norm), ...linhaAbaixo].filter((v) => re.test(v)).length;
  const temFaixa = c.faixa || linhaAbaixo.some((v) => COLUNAS.faixa.test(v));
  if (temFaixa && c.uf && par(/^frete( |$)/) >= 1) return 'FAIXA_REGIAO';
  if (!temFaixa && c.uf && par(/^(frete|minimo)/) >= 2) return 'PERCENTUAL_REGIAO';
  if (temFaixa && c.taxa) return c.taxa.length > 1 ? 'FAIXA_REGIAO' : 'FAIXA_LINHA';
  if (cab.faixas.length || cab.pesos.length) return 'MATRIZ_FAIXAS';
  if (c.ibgeDestino && (c.regiao || c.prazo || (c.cepIni && c.cidade))) return 'ATENDIMENTO';
  if (c.ibgeDestino && (c.tda || c.trt || c.gris || c.suframa)) return 'TAXAS_DESTINO';
  if (c.cidade && c.uf && (c.prazo || c.regiao)) return 'ATENDIMENTO';
  return 'DESCONHECIDA';
}

export function lerAbas(arquivos) {
  const abas = [];
  const recusados = [];
  for (const a of arquivos) {
    if (!EXT_PLANILHA.includes(extensao(a.nome))) { recusados.push({ nome: a.nome, motivo: 'nao_planilha' }); continue; }
    if (a.bytes.length > MAX_BYTES) { recusados.push({ nome: a.nome, motivo: 'grande' }); continue; }
    try {
      const wb = XLSX.read(a.bytes, { type: 'buffer', sheetRows: MAX_LINHAS, ...(extensao(a.nome) === 'csv' ? { raw: true } : {}) });
      wb.SheetNames.forEach((nome, k) => {
        const m = matrizDaAba(wb.Sheets[nome]);
        const oculta = Boolean(wb.Workbook?.Sheets?.[k]?.Hidden);
        const cab = acharCabecalho(m.linhas);
        const papel = papelDaAba(nome, m.linhas, cab);
        // Celula formatada como % guarda 0,03 e mostra 3%: o AMD usa 3. Nos modelos Verum/MD fica como o importador le.
        if (!['VERUM_ROTAS', 'VERUM_FRETES', 'GENERALIDADES', 'TAXAS_DESTINO'].includes(papel)) m.pct.forEach(([i, j]) => { m.linhas[i][j] = Math.round(m.linhas[i][j] * 1e8) / 1e6; });
        abas.push({ arquivo: a.nome, nome, oculta, ...m, cab, papel });
      });
    } catch (e) { recusados.push({ nome: a.nome, motivo: 'erro', erro: e.message }); }
  }
  return { abas, recusados };
}

// ---------- Extracao ----------
const col = (aba, k) => aba.cab.cols[k]?.[0];
export const celulaDe = (aba, l, k) => celula(l, col(aba, k));
const celula = (l, j) => (j === undefined ? '' : l[j]);
const dados = (aba) => aba.linhas.slice(aba.cab.i + 1).map((l, k) => ({ l, n: aba.cab.i + 2 + k + (aba.offset || 0) })).filter((x) => x.l.some((v) => !vazio(v)));
export const dadosDaAba = (aba) => dados(aba);
const chave = (v) => norm(v);

const pracaDe = (aba, l) => String(celula(l, col(aba, aba.papel === 'VERUM_ROTAS' ? 'cotacao' : (aba.cab.cols.regiao ? 'regiao' : 'cotacao'))) ?? '').trim().replace(/^-+$/, '');
// Pior cenário para prazo: "2 a 4 dias" → 4; número → número (prazo ofertado ao cliente nunca pode ser menor que o real).
const prazoVal = (v) => {
  if (typeof v === 'number') return v;
  const t = String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const faixa = t.match(/(\d+)\s*(?:a|ate|-|\/)\s*(\d+)/);
  if (faixa) return Math.max(Number(faixa[1]), Number(faixa[2]));
  return num(v);
};
function lerDestinos(aba, resolverIbge, _ibgeResolvidos) {
  // Exclui colunas de devolução/retorno; prefere coluna prazoMax quando explicitamente nomeada.
  const jDevol = new Set(aba.cab.cols.prazoDevol || []);
  const prazoMaxSet = new Set(aba.cab.cols.prazoMax || []);
  const entregaCols = (aba.cab.cols.prazo || []).filter((j) => !jDevol.has(j));
  const jPrazo = entregaCols.find((j) => prazoMaxSet.has(j)) ?? entregaCols[0] ?? col(aba, 'prazoDevol');
  return dados(aba).map(({ l, n }) => {
    let ibge = String(celula(l, col(aba, 'ibgeDestino')) ?? '').replace(/\D/g, '');
    const uf = String(celula(l, col(aba, 'uf')) ?? '').trim().toUpperCase();
    const cidade = String(celula(l, col(aba, 'cidade')) ?? '').trim();
    if (!ibge && resolverIbge && cidade && uf) {
      const resolvido = resolverIbge(cidade, uf);
      if (resolvido) { ibge = resolvido; if (_ibgeResolvidos) _ibgeResolvidos.n++; }
    }
    return {
      n, ibge, uf, cidade,
      praca: pracaDe(aba, l), cep: String(celula(l, col(aba, 'cepIni')) ?? '').trim(), cepFim: String(celula(l, col(aba, 'cepFim')) ?? '').trim(), prazo: prazoVal(celula(l, jPrazo)),
    };
  }).filter((d) => /\d{6,7}/.test(d.ibge) || d.cidade.length > 1);
}

// Limite 0 no Verum = faixa aberta.
const faixaVerum = (min, max) => (max === 0 ? (min > 0 ? { min, max: null } : null) : { min, max });
// Precos com a praca a que pertencem. Lista { praca, faixa, valor, n }.
function lerPrecos(aba) {
  const out = [];
  if (aba.papel === 'VERUM_FRETES') {
    for (const { l, n } of dados(aba)) {
      const praca = String(celula(l, col(aba, 'rotaFrete')) ?? '').trim();
      if (!praca) continue;
      const g = (k) => num(celula(l, col(aba, k)));
      out.push({ n, praca, faixa: faixaVerum(peso(celula(l, col(aba, 'pesoMin'))), peso(celula(l, col(aba, 'pesoMax')))), valor: g('taxa'), percentual: g('percentual'), minimo: g('minimo'), excesso: g('excesso') });
    }
    return out;
  }
  if (aba.papel === 'MATRIZ_FAIXAS') {
    const colunas = aba.cab.faixas.length ? aba.cab.faixas : aba.cab.pesos.map((p, k, t) => ({ j: p.j, f: { min: k ? t[k - 1].n : 0, max: p.n } }));
    // "Acima de 200.000Kg" depois de "150,001 a 200Kg" sao 200 kg com 3 casas.
    colunas.forEach(({ f }) => { if (f.max === null && colunas.some((c) => c.f.max !== null && Math.abs(c.f.max * 1000 - f.min) < 1)) f.min /= 1000; });
    for (const { l, n } of dados(aba)) {
      // Abaixo da matriz costuma haver outras tabelas (taxas, clientes): fica so com linha de UF valida.
      if (aba.cab.cols.uf && !UFS.has(String(celula(l, col(aba, 'uf')) ?? '').trim().toUpperCase())) continue;
      const praca = [celula(l, col(aba, 'uf')), celula(l, col(aba, 'regiao') ?? col(aba, 'cidade'))].filter((v) => !vazio(v)).join(' ') || `linha ${n}`;
      colunas.forEach(({ j, f }) => { const v = num(l[j]); if (v !== null) out.push({ n, praca, faixa: f, valor: v }); });
    }
    return out;
  }
  // Grades com regiao nas colunas: regiao na linha do titulo ou acima/abaixo, campos na mesma linha ou na seguinte.
  const base = aba.cab.i;
  const acima = aba.linhas[base - 1] || []; const tit = aba.linhas[base] || []; const abaixo = aba.linhas[base + 1] || [];
  const ehCampo = (v) => /^(frete|taxa aplicada|minimo|ad valorem|ad minimo)/.test(norm(v));
  const campos = tit.filter(ehCampo).length >= abaixo.filter(ehCampo).length ? tit : abaixo;
  const regioes = campos === abaixo ? tit : acima;
  let regiao = '';
  const alvo = [];
  for (let j = 0; j < Math.max(campos.length, regioes.length); j += 1) {
    if (!vazio(regioes[j]) && !/^(uf|estado|cidade|faixa)/.test(norm(regioes[j])) && !ehCampo(regioes[j])) regiao = String(regioes[j]).trim();
    const c = norm(campos[j]);
    if (/^(frete( kg)?( r\$)?$|taxa aplicada|frete (percentual|%)|frete$)/.test(c) && !/realizado|minimo/.test(c)) alvo.push({ j, regiao, tipo: 'valor' });
    else if (/^ad valorem(?! minimo)/.test(c)) alvo.push({ j, regiao, tipo: 'adValorem' });
    else if (/^ad( valorem)? minimo/.test(c)) alvo.push({ j, regiao, tipo: 'adMinimo' });
    else if (/^(minimo|frete minimo)( r\$)?$/.test(c) && !/realizado/.test(c)) alvo.push({ j, regiao, tipo: 'minimo' });
  }
  const jUf = col(aba, 'uf'); const jFaixa = col(aba, 'faixa') ?? abaixo.findIndex((v) => COLUNAS.faixa.test(norm(v)));
  for (const { l, n } of aba.linhas.slice(base + 1).map((l, k) => ({ l, n: base + 2 + k + (aba.offset || 0) }))) {
    const uf = String(celula(l, jUf) ?? '').trim().toUpperCase();
    if (!UFS.has(uf)) continue;
    const faixa = jFaixa >= 0 ? lerFaixa(l[jFaixa]) : null;
    alvo.filter((x) => x.tipo === 'valor').forEach((x) => {
      const valor = num(l[x.j]);
      const irmao = (tipo) => { const i = alvo.find((y) => y.tipo === tipo && y.regiao === x.regiao && y.j > x.j); return i ? num(l[i.j]) : null; };
      const regiaoLinha = x.regiao || String(celula(l, col(aba, 'regiao')) ?? '').trim();
      if (valor || irmao('minimo')) out.push({ n, uf, regiao: regiaoLinha, praca: `${uf} ${regiaoLinha}`.trim(), faixa, valor, percentual: aba.papel === 'PERCENTUAL_REGIAO' ? valor : irmao('adValorem'), minimo: irmao('minimo'), adMinimo: irmao('adMinimo') });
    });
  }
  return out;
}

// Valor ao lado (ou abaixo) de um rotulo, para ficha/proposta em texto livre.
function valorRotulo(abas, re, aceitar = (v) => !vazio(v), embaixo = false) {
  for (const aba of abas) {
    const ls = aba.linhas.slice(0, 400);
    for (let i = 0; i < ls.length; i += 1) {
      const j = ls[i].findIndex((v) => re.test(norm(v)));
      if (j < 0) continue;
      const lado = ls[i].slice(j + 1, j + 6).find((v) => !vazio(v));
      const abaixo = ls[i + 1]?.[j];
      for (const v of embaixo ? [abaixo] : [lado]) if (!vazio(v) && aceitar(v)) return String(v).trim();
    }
  }
  return '';
}

// ---------- O que o usuario disse ----------
const MESES = 'janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');
export function lerData(t) {
  const s = norm(String(t).replace(/(\d)[/.](\d)/g, '$1 $2').replace(/(\d)[/.](\d)/g, '$1 $2'));
  let m = s.match(/\b(\d{4}) (\d{1,2}) (\d{1,2})\b/); if (m) return valida(m[1], m[2], m[3]);
  m = s.match(/\b(\d{1,2}) (\d{1,2}) (\d{4}|\d{2})\b/); if (m) return valida(m[3].length === 2 ? `20${m[3]}` : m[3], m[2], m[1]);
  m = s.match(/\b(\d{1,2}) (?:de )?([a-z]+) (?:de )?(\d{4})\b/); if (m && MESES.includes(m[2])) return valida(m[3], MESES.indexOf(m[2]) + 1, m[1]);
  return '';
}
function valida(a, m, d) { const iso = `${a}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; const x = new Date(`${iso}T00:00:00Z`); return !Number.isNaN(x.getTime()) && x.toISOString().startsWith(iso) ? iso : ''; }
export const dataCelula = (v) => { const n = typeof v === 'number' ? v : (/^\d{5}$/.test(String(v).trim()) ? Number(v) : 0); return n > 40000 && n < 70000 ? new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10) : lerData(v); };

export function lerPedido(texto = '', referencia = '') {
  const bruto = `${referencia}\n${texto}`; const t = norm(bruto);
  const d = {};
  const b2c = /\bb2c\b|e commerce|ecommerce/.test(t); const b2b = /\bb2b\b|\batacado\b/.test(t);
  if (/\bambos\b|dois canais/.test(t) || (b2c && b2b)) d.canal = 'AMBOS'; else if (b2c) d.canal = 'B2C'; else if (b2b) d.canal = 'ATACADO';
  const o = bruto.match(/\borigem\s*(?:é|e|:|=|-|de|em)?\s*([A-ZÀ-Ú][\wÀ-ú' ]{2,40}?)(?=\s*(?:[,.;:()\n/·-]|\be\b|b2c|b2b|atacado|ambos|vig|canal|$))/i);
  if (o && !/^(n[aã]o|qual|da|do)\b/i.test(o[1])) d.origem = o[1].trim();
  const v = bruto.match(/(vig[eê]ncia|a partir|v[aá]lid[ao]|inicia?)[^\n]{0,40}?(\d{1,4}[/.-]\d{1,2}[/.-]\d{2,4}|\d{1,2} de [a-zç]+ de \d{4})/i);
  if (v) d.vigencia = lerData(v[2]);
  // "já é a tabela atual / sem data fim / em uso" → resolve a trava sem data numérica
  if (!d.vigencia && /\b(nao (ha|tem) data|sem data|ja.?(e|eh|esta|é) (a |atual|em uso|vigente)|tabela (atual|em uso|vigente|ja (esta|está)|ja vale)|ja e atual|em uso|e a tabela em uso|nao ha data fim|tabela atual)\b/i.test(t)) {
    d.vigencia = 'em uso';
  }
  if (/icms (ja )?(incluso|incluido|embutido)|com icms incluso|ja (tem|inclui) icms/.test(t) && !/nao (esta )?(incluso|incluido)|icms nao/.test(t)) d.icms = 'incluso';
  else if (/icms (a incluir|por fora|nao incluso|nao incluido|nao esta incluso|a parte)|sem icms|acrescid[oa] (o |de )?icms/.test(t)) d.icms = 'a incluir';
  if (/peso (todo|total)|sobre tudo|aplica[r]? (ao|no|em) peso (todo|total)/.test(t)) d.excedente = 'peso todo'; else if (/so (o )?que passa|sobre o excedente|que passar|somente o excedente|so o excedente|apenas (para |o )?(o )?que passa|so o excesso|apenas o excesso|pega[r]? o valor da (ultima|anterior|mesma) faixa|valor da faixa anterior|somar (o )?valor da faixa|multiplica[r]? pelo (excedente|que passa)|so os? kg (que )?(passou|passaram|excede[u]?|ultrapass)/i.test(t)) d.excedente = 'só o que passa';
  if (/minimo[^.]{0,25}\bpiso\b|\bpiso\b/.test(t)) d.minimo = 'piso'; else if (/minimo[^.]{0,25}soma|soma[^.]{0,25}minimo/.test(t)) d.minimo = 'somado';
  if (/1 (e |igual a )?(o )?interior 1|mesma(s)? praca|confirmo (a|as) praca/.test(t)) d.pracaCurta = 'confirmada';
  if (/\bfracao\b/.test(t)) d.escala = 'fração'; else if (/ja (e|sao|esta em) percentual|percentual mesmo/.test(t)) d.escala = 'percentual';
  if (/nao (sao |e |esta |estao )?(atendid|atende)|ignora[r]?|tira[r]? fora|deixa[r]? fora|descarta[r]?|desconsidera[r]?|desconsiderar|sem atendimento|nao (atend|cobre)|so o que casar|apenas o que casar/.test(t)) d.semPreco = 'não atendidas';
  if (/(advalorem|ad valorem)[^.]{0,40}(uma vez|uma so|mesmo)/.test(t)) d.advDuplo = 'uma vez'; else if (/(advalorem|ad valorem)[^.]{0,40}duas/.test(t)) d.advDuplo = 'duas';
  if (/reajust/.test(t)) d.operacao = 'reajuste'; else if (/corre(c|ç)ao|corrigir|revis[aã]o|revisad[ao]/.test(t)) d.operacao = 'correção'; else if (/tabela nova|nova tabela|\bnova\b|novo cadastro/.test(t)) d.operacao = 'nova';
  if (/\brevisa[r]?\b/.test(t)) d.revisar = true;
  const cub = t.match(/cubagem[^0-9]{0,20}(\d{2,4})\b/); if (cub) d.cubagem = Number(cub[1]);
  const tr = bruto.match(/transportadora\s*[:=-]?\s*([^\n,.;·(]{3,60})/i); if (tr) d.transportadora = tr[1].trim();
  return d;
}

// ---------- Conferencias ----------
export function conferirFaixas(precos) {
  const buracos = []; const sobrepostas = []; const caem = []; const invalidas = [];
  const porPraca = new Map();
  precos.filter((p) => p.faixa && p.faixa.min !== null).forEach((p) => { const k = `${p.aba || ''}§${p.praca}`; if (!porPraca.has(k)) porPraca.set(k, []); porPraca.get(k).push(p); });
  for (const [k, l] of porPraca) {
    const praca = k.split('§')[1];
    const unicas = [...new Map(l.map((p) => [`${p.faixa.min}|${p.faixa.max}`, p])).values()].sort((a, b) => a.faixa.min - b.faixa.min);
    unicas.forEach((p, i) => {
      if (p.faixa.max !== null && p.faixa.max < p.faixa.min) invalidas.push(`${praca} (linha ${p.n})`);
      if (!i) return;
      const a = unicas[i - 1].faixa; const b = p.faixa;
      if (a.max === null) return;
      if (b.min - a.max > 0.0101) buracos.push(`${praca}: ${a.max} a ${b.min} kg`);
      if (a.max - b.min > 0.0001) sobrepostas.push(`${praca}: ${b.min} kg`);
      // Faixa aberta costuma ser R$/kg: nao compara.
      if (b.max !== null && b.max < 99998 && unicas[i - 1].valor > 0 && p.valor > 0 && p.valor < unicas[i - 1].valor * 0.98) caem.push(`${praca}: ${a.min}-${a.max} kg custa ${unicas[i - 1].valor} e ${b.min}-${b.max} kg custa ${p.valor} (linha ${p.n})`);
    });
  }
  return { buracos, sobrepostas, caem, invalidas };
}

export function conferirDestinos(destinos) {
  const r = { ibgeRuim: [], ufErrada: [], semPrazo: 0, semPraca: 0, duasPracas: [] };
  const porIbge = new Map();
  for (const d of destinos) {
    if (d.ibge && d.ibge.length !== 7) r.ibgeRuim.push(`${d.ibge} (linha ${d.n})`);
    const ufIbge = d.ibge.length === 7 ? obterUfPorCodigoIbge(d.ibge) : '';
    if (d.ibge.length === 7 && !ufIbge) r.ibgeRuim.push(`${d.ibge} (linha ${d.n})`);
    if (ufIbge && UFS.has(d.uf) && d.uf !== ufIbge) r.ufErrada.push(`${d.cidade || d.ibge}/${d.uf} com IBGE de ${ufIbge} (linha ${d.n})`);
    const prazo = num(d.prazo);
    if (prazo === null || prazo === 999) r.semPrazo += 1;
    if (!d.praca) r.semPraca += 1;
    if (d.ibge && d.praca) { if (!porIbge.has(d.ibge)) porIbge.set(d.ibge, new Map()); porIbge.get(d.ibge).set(d.cep ? `${d.praca}#${d.cep}` : d.praca, d.cep); }
  }
  for (const [ibge, m] of porIbge) { const semCep = [...m.entries()].filter(([, cep]) => !cep); if (m.size > 1 && semCep.length) r.duasPracas.push(`${ibge}: ${listar([...m.keys()].map((k) => k.split('#')[0]), 3)}`); }
  return r;
}

function formatoGeral(abas) {
  const p = new Set(abas.map((a) => a.papel));
  if (p.has('LOTACAO') && !abas.some((a) => DE_PRECO.includes(a.papel))) return ['F7', 'Lotação'];
  if (p.has('VERUM_ROTAS') || p.has('VERUM_FRETES')) return ['F1', 'Verum/MD (rotas e fretes)'];
  if (p.has('PERCENTUAL_REGIAO')) return ['F3', 'Template Cantu percentual'];
  if (p.has('FAIXA_REGIAO')) return ['F4', 'Template Cantu por faixa de peso'];
  if (p.has('FAIXA_LINHA')) return ['F8', 'Faixas em linha (formato próprio)'];
  if (p.has('MATRIZ_FAIXAS')) return abas.some((a) => a.papel === 'MATRIZ_FAIXAS' && (a.cab.cols.cepIni || a.cab.cols.cidade)) ? ['F9', 'Uma linha por cidade com preço (formato próprio)'] : ['F8', 'Matriz da transportadora (formato próprio)'];
  if (p.has('TAXAS_DESTINO') || p.has('GENERALIDADES')) return ['F6', 'Modelo do MD (só taxas)'];
  if (p.has('ATENDIMENTO')) return ['ATENDIMENTO', 'Só lista de cidades atendidas, sem preço'];
  return ['', 'Formato não reconhecido'];
}
const CONHECIDOS = ['F1', 'F3', 'F4', 'F6'];

// Triagem completa. arquivos: [{ nome, bytes }]
export function triarTabela({ arquivos = [], texto = '', referencia = '', resolverIbge = null }) {
  const { abas, recusados } = lerAbas(arquivos);
  const pedido = lerPedido(texto, referencia);
  // Aba oculta costuma ser sobra de modelo: so vale se nao houver preco visivel.
  const usavel = (a) => !['VAZIA', 'APOIO'].includes(a.papel);
  const lerSePreco = (a) => { if (DE_PRECO.includes(a.papel) && !a.precos) a.precos = lerPrecos(a).map((p) => ({ ...p, aba: `${a.arquivo}#${a.nome}` })); return a.precos || []; };
  const temVisivel = abas.some((a) => usavel(a) && !a.oculta && lerSePreco(a).length);
  const uteis = abas.filter((a) => usavel(a) && !(temVisivel && a.oculta));
  const [codigo, formato] = formatoGeral(uteis);
  const ibgeResolvidos = { n: 0 };
  const destinos = uteis.filter((a) => ['VERUM_ROTAS', 'ATENDIMENTO'].includes(a.papel)).flatMap((a) => lerDestinos(a, resolverIbge, ibgeResolvidos));
  const matrizesComCidade = uteis.filter((a) => a.papel === 'MATRIZ_FAIXAS' && (a.cab.cols.ibgeDestino || a.cab.cols.cidade));
  const precos = uteis.filter((a) => DE_PRECO.includes(a.papel)).flatMap(lerSePreco);
  const todosDestinos = [...destinos, ...matrizesComCidade.flatMap((a) => lerDestinos(a, resolverIbge, ibgeResolvidos))];

  // Dados gerais: o que a pessoa disse vale mais; depois o arquivo. Guarda a fonte.
  const fichas = uteis.filter((a) => a.papel === 'FICHA' || a.papel === 'DESCONHECIDA' || a.papel === 'MATRIZ_FAIXAS');
  // Modelos trazem todas as origens pre-preenchidas: so conta linha com praca ou com preco.
  const linhasValidas = (a) => {
    if (['FAIXA_REGIAO', 'PERCENTUAL_REGIAO', 'FAIXA_LINHA'].includes(a.papel)) { const ok = new Set((a.precos || []).map((p) => p.n)); return dados(a).filter((x) => ok.has(x.n)); }
    if (a.papel === 'ATENDIMENTO') { const comPraca = dados(a).filter((x) => pracaDe(a, x.l)); return comPraca.length ? comPraca : dados(a); }
    return dados(a);
  };
  const daColuna = (papeis, k) => {
    const s = new Set();
    for (const a of uteis.filter((x) => papeis.includes(x.papel) && x.cab?.cols[k])) for (const { l } of linhasValidas(a)) { const v = celula(l, col(a, k)); if (!vazio(v) && s.size < 60) s.add(String(v).trim()); }
    return [...s];
  };
  const dado = {};
  const por = (k, valor, fonte) => { if (!dado[k] && !vazio(valor)) dado[k] = { valor, fonte }; };
  Object.entries(pedido).forEach(([k, v]) => por(k, v, 'pedido'));
  const transps = daColuna(['VERUM_ROTAS', 'VERUM_FRETES', 'GENERALIDADES', 'TAXAS_DESTINO'], 'transportadora');
  if (transps.length) por('transportadora', transps.length === 1 ? transps[0] : `${transps.length} transportadoras: ${listar(transps, 3)}`, 'planilha');
  por('transportadora', valorRotulo(fichas.filter((a) => a.papel === 'FICHA'), /^(transportadora|razao social|nome)$/, (v) => /[a-z]{3}/i.test(v)), 'ficha');
  // Referência no formato auto-preenchido: "Transportadora — Cidade/UF — Canal" (em dash U+2014).
  const refPartes = referencia.trim() ? referencia.split(/\s*—\s*/) : [];
  if (refPartes.length >= 2) por('transportadora', refPartes[0].trim(), 'referência do pedido');
  else if (referencia.trim()) por('transportadora', referencia.split(/[·,/|-]/)[0].trim(), 'referência do pedido');
  const unidades = daColuna(['VERUM_ROTAS', 'VERUM_FRETES'], 'unidade');
  if (unidades.length) { const tem = (re) => unidades.some((u) => re.test(u)); por('canal', tem(/b2c/i) && tem(/b2b|atacado/i) ? 'AMBOS' : tem(/b2c/i) ? 'B2C' : tem(/b2b|atacado/i) ? 'ATACADO' : '', 'código da unidade'); }
  const canalFicha = norm(valorRotulo(fichas.filter((a) => a.papel === 'FICHA'), /^canal$/));
  por('canal', /b2c/.test(canalFicha) ? 'B2C' : /atacado|b2b/.test(canalFicha) ? 'ATACADO' : '', 'ficha');
  const nomes = norm([...arquivos.map((a) => a.nome), ...abas.map((a) => a.nome)].join(' '));
  const nB2c = /\bb2c\b/.test(nomes); const nB2b = /\b(b2b|atacado)\b/.test(nomes);
  if (nB2c !== nB2b) por('canal', nB2c ? 'B2C' : 'ATACADO', 'nome do arquivo/aba');
  const origens = daColuna(['VERUM_ROTAS'], 'ibgeOrigem');
  if (origens.length) por('origem', origens.length === 1 ? `IBGE ${origens[0]}` : `${origens.length} origens (IBGE ${listar(origens, 4)})`, 'planilha');
  const origemFicha = (() => { for (const a of fichas.filter((x) => x.papel === 'FICHA')) { const i = a.linhas.findIndex((l) => l.some((v) => norm(v) === 'origem')); if (i >= 0) { const j = a.linhas[i].findIndex((v) => norm(v) === 'origem'); const v = [a.linhas[i][j + 1], a.linhas[i + 1]?.[j]].find((x) => !vazio(x) && /[a-z]{3}/i.test(x)); if (v) return String(v).trim(); } } return ''; })();
  por('origem', origemFicha, 'ficha');
  const origensCol = daColuna(['GENERALIDADES', 'TAXAS_DESTINO', 'FAIXA_REGIAO', 'PERCENTUAL_REGIAO', 'ATENDIMENTO', 'FAIXA_LINHA'], 'cidadeOrigem');
  if (origensCol.length) por('origem', origensCol.length === 1 ? origensCol[0] : `${origensCol.length} origens: ${listar(origensCol, 4)}`, 'planilha');
  if (refPartes.length >= 3) por('origem', refPartes[1].trim().replace(/\/[A-Z]{2}$/, '').trim(), 'referência do pedido');
  const multiOrigem = /^\d+ origens/.test(dado.origem?.valor || '');
  const vigs = [...new Set(uteis.flatMap((a) => (a.cab?.cols.iniVig ? daColuna([a.papel], 'iniVig') : [])).map(dataCelula).filter(Boolean))];
  if (vigs.length) por('vigencia', vigs.sort().join(', '), 'planilha');
  const txtVig = fichas.flatMap((a) => a.linhas.slice(0, 80).flat()).map(String).find((v) => /vig[eê]ncia/i.test(v) && lerData(v));
  por('vigencia', lerData(txtVig || valorRotulo(fichas, /^vigencia/, (v) => dataCelula(v))), 'arquivo');
  por('vigencia', dataCelula(valorRotulo(fichas, /^dt inicio vigencia$/, (v) => dataCelula(v), true)), 'arquivo');
  por('origem', valorRotulo(fichas, /^(nm filiais|filial origem)$/, (v) => /[a-z]{3}/i.test(v), true), 'arquivo');
  const icmsFicha = norm(valorRotulo(fichas, /^icms( incluso.*)?$/));
  por('icms', /a incluir|^nao/.test(icmsFicha) ? 'a incluir' : /incluso|^sim/.test(icmsFicha) ? 'incluso' : '', 'ficha');
  const txtIcms = fichas.flatMap((a) => a.linhas.slice(0, 80).flat()).map(norm).find((v) => /acrescid\w* o icms|icms nao incluso/.test(v));
  por('icms', txtIcms ? 'a incluir' : '', 'observação do arquivo');
  const icmsCol = daColuna(['GENERALIDADES'], 'icms').map(norm); if (icmsCol.length === 1) por('icms', /sim|true|^1$/.test(icmsCol[0]) ? 'a incluir' : 'não incide', 'planilha');
  por('cubagem', valorRotulo(fichas, /^cubagem/, (v) => num(v) > 0), 'ficha');
  // Cubagem e taxas gerais também podem estar em abas GENERALIDADES (formato MD com colunas).
  por('cubagem', String(Math.abs(num(daColuna(['GENERALIDADES'], 'cubagem')[0]) || 0) || ''), 'planilha');
  const taxa = (re) => valorRotulo(fichas, re, (v) => num(v) !== null);
  const taxaGenCol = { gris: 'gris', pedagio: 'pedagio', adValorem: 'adValorem' };
  const taxasLidas = [['GRIS', /^gris( %)?/, 'gris'], ['Pedágio', /^pedagio/, 'pedagio'], ['TAS', /^tas\b/, null], ['CTRC', /^ctrc/, null], ['Ad valorem', /^ad valorem( %)?$/, 'adValorem']].map(([n, re, colGen]) => {
    const v = taxa(re);
    if (!vazio(v)) return [n, v];
    const vGen = colGen ? daColuna(['GENERALIDADES'], taxaGenCol[colGen])[0] : '';
    return [n, vazio(vGen) ? '' : vGen];
  });
  const temGen = uteis.some((a) => a.papel === 'GENERALIDADES');
  const taxasDestino = uteis.some((a) => a.papel === 'TAXAS_DESTINO' || (a.papel === 'ATENDIMENTO' && ['tda', 'trt', 'suframa'].some((k) => a.cab.cols[k] && dados(a).some(({ l }) => num(celula(l, col(a, k))) > 0))));

  // ---------- Problemas e perguntas ----------
  const problemas = []; const travas = []; const pendencias = [];
  const prob = (grave, t) => problemas.push({ grave, texto: t });
  const trava = (id, t) => travas.push({ id, texto: t });
  recusados.forEach((r) => {
    const erroLeitura = arquivos.find((a) => a.nome === r.nome)?.erroLeitura;
    if (erroLeitura) { trava('arquivo', `Não consegui ler "${r.nome}": ${erroLeitura}`); return; }
    if (r.motivo === 'grande') trava('arquivo', `"${r.nome}" passa de 40 MB. Mande só as abas de preço e de cidades, ou divida o arquivo.`);
    else if (r.motivo === 'erro') trava('arquivo', `Não consegui abrir "${r.nome}". Pode salvar como .xlsx e mandar de novo?`);
    else trava('arquivo', `"${r.nome}" não é um formato aceito. Use Excel/CSV, PDF ou imagem (PNG/JPG/WebP). Relações extensas de cidades devem vir em Excel/CSV.`);
  });
  abas.filter((a) => a.cortada).forEach((a) => prob(false, `Aba "${a.nome}": ${umOuMais(a.totalLinhas, 'linha', 'linhas')}; li as primeiras ${MAX_LINHAS.toLocaleString('pt-BR')} linhas. As contagens abaixo são parciais.`));
  const soTaxas = codigo === 'F6';
  const lotacao = codigo === 'F7';
  const temPreco = precos.some((p) => p.valor > 0 || p.percentual > 0 || p.minimo > 0 || p.excesso > 0);
  const abaPreco = uteis.some((a) => DE_PRECO.includes(a.papel));
  if (arquivos.length && !lotacao) {
    if (!dado.transportadora) trava('transportadora', 'De qual transportadora é a tabela? Se tiver, informe o CNPJ.');
    else if (/^\d+ transportadoras/.test(dado.transportadora.valor)) trava('transportadora', `Achei ${dado.transportadora.valor}. Qual devo tratar, ou são todas?`);
    if (!dado.origem) trava('origem', 'De qual CD (cidade/UF) sai a carga? Não vou supor Itajaí.');
    else if (multiOrigem) trava('origem', `Achei ${dado.origem.valor}. Qual devo tratar, ou são todas?`);
    if (!dado.canal) trava('canal', 'É B2C, Atacado ou serve para os dois (AMBOS)?');
    if (!soTaxas) {
      if (!dado.vigencia) trava('vigencia', 'A partir de que data vale? Há data final?');
      else if (String(dado.vigencia.valor).includes(',')) trava('vigencia', `Achei mais de uma vigência (${dado.vigencia.valor}). Qual vale para esta tabela?`);
      if (!temPreco && !uteis.some((a) => a.papel === 'DESCONHECIDA')) trava('preco', abaPreco ? 'A grade de preços está em branco. Pode mandar a versão preenchida?' : 'Não achei preços. Há outra aba ou arquivo com os fretes?');
      if (!temPreco && uteis.some((a) => a.papel === 'DESCONHECIDA')) trava('formato', `Não reconheci onde estão os preços (${listar(uteis.filter((a) => a.papel === 'DESCONHECIDA').map((a) => `aba "${a.nome}"`), 4)}). Em qual aba e a partir de qual linha eles começam? Se for proposta em blocos de texto, passe para o Claude; se não for tabela de frete, mande o arquivo certo.`);
      if (!todosDestinos.length) trava('destinos', 'Não achei as cidades de cada praça. Preciso da lista com cidade, UF e IBGE (ou faixa de CEP) e a praça de cada uma.');
      if (!dado.operacao) trava('operacao', 'É tabela nova, reajuste ou correção? Se substitui outra, qual?');
    }
  }

  // Praca x preco
  if (temPreco && todosDestinos.length && !matrizesComCidade.length) {
    const exata = codigo === 'F1';
    const chavePreco = (p) => (exata ? chave(p.praca) : chave(`${p.uf || ''} ${p.regiao || p.praca}`));
    const chaveDest = (d) => (exata ? chave(d.praca) : chave(`${d.uf} ${d.praca}`));
    const comPreco = new Map(precos.map((p) => [chavePreco(p), p.praca]));
    const comCidade = new Map(todosDestinos.filter((d) => d.praca).map((d) => [chaveDest(d), exata ? d.praca : `${d.uf} ${d.praca}`]));
    // Cidades com "1, 2, 3, C" e precos com "INTERIOR 1, CAPITAL": so liga se a pessoa confirmar.
    const curtas = exata ? [] : [...new Set(todosDestinos.map((d) => d.praca).filter((v) => /^\d{1,2}$|^c$/i.test(v)))];
    const porExtenso = (v) => (/^c$/i.test(v) ? 'CAPITAL' : `INTERIOR ${v}`);
    if (curtas.length && dado.pracaCurta) {
      comCidade.clear();
      todosDestinos.filter((d) => d.praca).forEach((d) => { const pr = curtas.includes(d.praca) ? porExtenso(d.praca) : d.praca; comCidade.set(chave(`${d.uf} ${pr}`), `${d.uf} ${pr}`); });
    } else if (curtas.length && [...comPreco.keys()].some((k) => /interior|capital/.test(k))) {
      trava('pracaCurta', `Nas cidades a praça está como ${listar(curtas.sort(), 8)}; nos preços, como INTERIOR 1, CAPITAL... Confirma que ${curtas.slice(0, 2).map((c) => `${c} = ${porExtenso(c)}`).join(' e ')}, e assim por diante?`);
      for (const [k, v] of [...comCidade]) if (/ (\d{1,2}|c)$/i.test(v) && !/interior/i.test(v)) comCidade.delete(k);
    }
    const semPreco = [...comCidade].filter(([k]) => !comPreco.has(k)).map(([, v]) => v);
    const semCidade = [...comPreco].filter(([k]) => !comCidade.has(k)).map(([, v]) => v);
    if (!comCidade.size) trava('praca', 'As cidades estão sem a praça/região preenchida, então não consigo ligar cidade a preço. Pode mandar a lista com a região de cada cidade?');
    else if (semPreco.length === comCidade.size && !travas.some((t) => t.id === 'pracaCurta')) trava('praca', `Nenhuma praça das cidades bate com as praças dos preços (cidades: ${listar(semPreco, 3)}; preços: ${listar(semCidade, 3)}). Como ligo uma à outra?`);
    else {
      if (semPreco.length && dado.semPreco) prob(false, `${umOuMais(semPreco.length, 'praça sem preço ficou fora', 'praças sem preço ficaram fora')}, como não atendidas: ${listar(semPreco)}.`);
      else if (semPreco.length) trava('praca', `${umOuMais(semPreco.length, 'praça tem cidade e não tem', 'praças têm cidade e não têm')} preço: ${listar(semPreco)}. Não são atendidas ou falta o preço?`);
      if (semCidade.length && !travas.some((t) => t.id === 'pracaCurta')) prob(false, `${umOuMais(semCidade.length, 'praça tem preço e nenhuma cidade', 'praças têm preço e nenhuma cidade')}: ${listar(semCidade)}.`);
    }
  }
  // Tabelas com prazo de entrega + prazo de devolução por linha: usa o de entrega e avisa (evita 999 na geração).
  const abasComDevol = uteis.filter((a) => ['ATENDIMENTO', 'VERUM_ROTAS'].includes(a.papel) && a.cab?.cols?.prazoDevol?.length && (a.cab?.cols?.prazo?.length || 0) > 1);
  if (abasComDevol.length) {
    prob(false, 'A tabela tem prazo de entrega e prazo de devolução por linha (ex.: 14 e 29 dias). Usando o prazo de entrega; o de devolução foi ignorado na montagem das rotas.');
  }
  // Tabelas com coluna de prazo máximo explícita: avisa que o pior cenário foi usado (padrão para prazo ofertado ao cliente).
  const abasComPrazoMax = uteis.filter((a) => ['ATENDIMENTO', 'VERUM_ROTAS'].includes(a.papel) && a.cab?.cols?.prazoMax?.length);
  if (abasComPrazoMax.length) {
    prob(false, 'A tabela tem coluna de prazo máximo. Usando o prazo máximo como prazo de entrega (pior cenário para o cliente).');
  }
  if (ibgeResolvidos.n) {
    prob(false, `${ibgeResolvidos.n} código(s) IBGE não estavam na planilha e foram resolvidos automaticamente pela base de municípios.`);
  }
  const cd = conferirDestinos(todosDestinos);
  if (cd.ibgeRuim.length) prob(true, `${umOuMais(cd.ibgeRuim.length, 'código IBGE inválido', 'códigos IBGE inválidos')}: ${listar(cd.ibgeRuim, 5)}.`);
  if (cd.ufErrada.length) prob(true, `${umOuMais(cd.ufErrada.length, 'cidade com IBGE de outra UF', 'cidades com IBGE de outra UF')} (homônimo?): ${listar(cd.ufErrada, 4)}.`);
  if (cd.duasPracas.length) trava('duasPracas', `${umOuMais(cd.duasPracas.length, 'cidade está', 'cidades estão')} em duas praças sem faixa de CEP que separe: ${listar(cd.duasPracas, 4)}. Qual vale?`);
  if (cd.semPraca && cd.semPraca < todosDestinos.length && !matrizesComCidade.length) prob(false, `${umOuMais(cd.semPraca, 'cidade sem praça', 'cidades sem praça')} na lista: entendo que não são atendidas.`);
  const cf = conferirFaixas(precos);
  if (cf.invalidas.length) prob(true, `Faixa de peso invertida: ${listar(cf.invalidas, 4)}.`);
  if (cf.sobrepostas.length) prob(true, `${umOuMais(cf.sobrepostas.length, 'faixa sobreposta', 'faixas sobrepostas')}: ${listar(cf.sobrepostas, 4)}.`);
  if (cf.buracos.length) prob(false, `${umOuMais(cf.buracos.length, 'intervalo de peso sem preço', 'intervalos de peso sem preço')}: ${listar(cf.buracos, 4)}.`);
  if (cf.caem.length) prob(true, `${umOuMais(cf.caem.length, 'preço cai', 'preços caem')} quando o peso sobe (milhar lido errado ou erro da transportadora?): ${listar(cf.caem, 3)}.`);

  // Regras de preco que a tabela sozinha nao diz
  const faixas = precos.filter((p) => p.faixa && (codigo !== 'F1' || p.valor > 0));
  const abertas = precos.filter((p) => p.faixa?.max === null && p.valor > 0);
  if (codigo !== 'F1' && abertas.length && !dado.excedente) trava('excedente', `Acima de ${abertas[0].faixa.min} kg, o valor (ex.: ${abertas[0].valor}) vale só para o que passa ou para o peso todo?`);
  if (faixas.some((p) => p.minimo > 0) && faixas.some((p) => p.valor > 0) && codigo !== 'F3' && !dado.minimo) {
    const m = 'Há frete mínimo junto com valor por faixa. No MD ele é SOMADO.';
    if (codigo === 'F1') prob(false, `${m} Confira se o contrato é assim.`); else trava('minimo', `${m} No contrato ele soma ou é piso?`);
  }
  const abasPreco = uteis.filter((a) => a.precos?.length);
  const pracasDe = (a) => new Set(a.precos.map((p) => p.praca));
  if (abasPreco.length > 1 && codigo !== 'F1' && abasPreco.slice(1).some((a) => { const b = pracasDe(abasPreco[0]); return [...pracasDe(a)].some((x) => b.has(x)); })) trava('variasAbas', `Há ${abasPreco.length} abas de preço com as mesmas praças (${listar(abasPreco.map((a) => a.nome), 6)}). São origens diferentes? Qual devo tratar?`);
  const advGen = num(taxasLidas.find(([n]) => n === 'Ad valorem')[1]);
  if (advGen > 0 && dado.advDuplo !== 'duas' && precos.some((p) => p.faixa && p.percentual > 0)) trava('advDuplo', 'Há ad valorem nos preços e também nas generalidades. É o mesmo (cobrado uma vez só) ou são duas cobranças?');
  const pct = precos.filter((p) => p.percentual > 0).map((p) => p.percentual);
  if (codigo === 'F3' && pct.length && pct.every((v) => v < 0.5) && !dado.escala) trava('escala', `Os percentuais estão como ${listar([...new Set(pct)].slice(0, 3).map(String), 3)}. Isso é fração (0,03 = 3%) ou já é percentual (0,03%)?`);

  if (arquivos.length && !lotacao && !soTaxas) {
    if (!dado.icms) pendencias.push('ICMS: os preços já têm ICMS incluso? (sem isso o cálculo sai errado)');
    if (!dado.cubagem) pendencias.push('Cubagem (kg/m³): qual é?');
    if (todosDestinos.length && cd.semPrazo) pendencias.push(cd.semPrazo === todosDestinos.length ? 'Prazo: nenhuma cidade tem prazo. Sem ele fica 999.' : `Prazo: ${umOuMais(cd.semPrazo, 'cidade está', 'cidades estão')} sem prazo (fica 999).`);
    if (!temGen) { const faltam = taxasLidas.filter(([, v]) => vazio(v)).map(([n]) => n).filter((n) => n !== 'Ad valorem'); if (faltam.length) pendencias.push(`Taxas gerais não informadas: ${faltam.join(', ')}. Cobra? Qual valor e mínimo?`); }
    if (!taxasDestino) pendencias.push('TDA, TRT, TDE ou Suframa: cobra em alguma cidade? Mande a lista.');
    if (/reajuste/.test(dado.operacao?.valor || '')) pendencias.push('Reajuste: as taxas (GRIS, pedágio, TDA) também sobem ou só o frete?');
  }

  return montarResultado({ abas, uteis, recusados, codigo, formato, dado, precos, destinos: todosDestinos, taxasLidas, problemas, travas, pendencias, temPreco, arquivos, lotacao });
}

function montarResultado(x) {
  const { abas, uteis, codigo, formato, dado, precos, destinos, taxasLidas, problemas, travas, pendencias, arquivos, lotacao } = x;
  const pracas = new Set(precos.map((p) => p.praca));
  const ibges = new Set(destinos.map((d) => d.ibge).filter(Boolean));
  const cidades = ibges.size || new Set(destinos.map((d) => `${norm(d.cidade)}|${d.uf}`)).size;
  const nomesDado = { transportadora: 'Transportadora', origem: 'Origem', canal: 'Canal', vigencia: 'Vigência', operacao: 'Tipo de pedido', icms: 'ICMS', cubagem: 'Cubagem (kg/m³)', excedente: 'Excedente', minimo: 'Mínimo' };
  const L = [];
  if (dado.revisar?.valor) L.push('_Revisei tudo com o que você me passou até agora._', '');
  if (!arquivos.length) L.push('Não achei tabela anexada. Anexe a planilha (xlsx, xlsb, xls ou csv).');
  else {
    L.push(`**Formato:** ${formato}.`, '', '**O que eu li**');
    uteis.forEach((a) => L.push(`- ${a.arquivo} › aba "${a.nome}"${a.oculta ? ' (oculta)' : ''}: ${PAPEL[a.papel]}${a.precos ? `, ${umOuMais(a.precos.length, 'preço', 'preços')}` : ''}`));
    const ign = abas.length - uteis.length; if (ign) L.push(`- ${umOuMais(ign, 'aba ignorada', 'abas ignoradas')} (vazia, oculta ou de apoio): ${listar(abas.filter((a) => !uteis.includes(a)).map((a) => a.nome), 4)}`);
    if (precos.length || destinos.length) L.push(`- Total: ${umOuMais(precos.length, 'preço', 'preços')}, ${umOuMais(pracas.size, 'praça com preço', 'praças com preço')}, ${umOuMais(cidades, 'cidade', 'cidades')}.`);
    const entendi = Object.entries(nomesDado).filter(([k]) => dado[k]);
    if (entendi.length) { L.push('', '**O que eu entendi (me corrija se estiver errado)**'); entendi.forEach(([k, n]) => L.push(`- ${n}: ${dado[k].valor} (${dado[k].fonte})`)); }
    const tx = taxasLidas.filter(([, v]) => !vazio(v)); if (tx.length) L.push(`- Taxas gerais: ${tx.map(([n, v]) => `${n} ${v}`).join(', ')} (ficha)`);
  }
  if (lotacao) L.push('', 'Esta planilha é de **lotação**. Ela entra pelo módulo de Lotação, e não pelo cadastro de fracionado. Hoje a auditoria de lotação usa a DIST do fluxo.');
  if (problemas.length) { L.push('', '**Para conferir**'); problemas.forEach((p) => L.push(`- ${p.grave ? '⚠️ ' : ''}${p.texto}`)); }
  if (travas.length) { L.push('', `**Preciso disto para seguir (${travas.length})**`); travas.forEach((t, i) => L.push(`${i + 1}. ${t.texto}`)); }
  if (pendencias.length) { L.push('', '**Bom saber também (segue como pendente se não tiver)**'); pendencias.forEach((t) => L.push(`- ${t}`)); }
  const completo = Boolean(arquivos.length) && !travas.length && !lotacao && Boolean(formato) && codigo !== '';
  const graves = problemas.filter((p) => p.grave).length;
  if (completo) L.push('', graves ? 'Tenho o que precisa, mas resolva os pontos com ⚠️ antes de gerar a tabela.' : 'Tenho tudo o que é obrigatório.');
  if (arquivos.length && !lotacao && travas.length) L.push('', 'Responda as perguntas numa mensagem só que eu confiro de novo.');
  if (arquivos.length && !lotacao && !travas.length && !CONHECIDOS.includes(codigo)) L.push('', 'Este formato eu confiro, mas ainda não converto sozinha. Use o botão para outra IA gerar a tabela.');
  return {
    texto: L.join('\n').trim(), completo, codigo, formato, dados: Object.fromEntries(Object.entries(dado).map(([k, v]) => [k, v.valor])), problemas, travas, pendencias,
    abas: abas.map((a) => ({ arquivo: a.arquivo, nome: a.nome, papel: a.papel, precos: a.precos?.length || 0 })), totais: { precos: precos.length, pracas: pracas.size, cidades },
    lido: { uteis, precos, destinos, taxasLidas },
  };
}

// Resposta no formato do worker.
export function respostaTriagem(arquivos, { texto, referencia, resolverIbge = null }) {
  const t = triarTabela({ arquivos, texto, referencia, resolverIbge });
  return {
    texto: t.texto, status: 'AGUARDANDO_HUMANO', tokens: 0, triagem: t, arquivos: [],
    avaliacao: { tipo: 'TAREFA', prioridade: 'MEDIA', precisa_humano: true, resumo: `Triagem de tabela: ${t.formato}; ${t.travas.length} pergunta(s), ${t.problemas.filter((p) => p.grave).length} problema(s)`, acao_sugerida: t.travas.length ? 'Responder as perguntas da triagem.' : 'Passar para o Claude gerar a tabela ou importar no MD.' },
  };
}
