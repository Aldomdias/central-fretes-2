// Simulacao de frete da ADA com o MESMO motor da tela (src/utils/calculoFrete.js) e a mesma leitura da base. Somente leitura.
// O motor usa import.meta.env e imports sem extensao, entao e empacotado na hora com o esbuild do projeto: nunca fica velho.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { municipiosDe } from './tabelasAmd.mjs';
import { nomesTransportadoras, transportadorasCitadas } from './consultas.mjs';
import { normalizar } from './conhecimento.mjs';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let motorPronto = null;

// So as funcoes de leitura e calculo entram no pacote.
export async function carregarMotor({ url = '', chave = '' } = {}) {
  if (motorPronto) return motorPronto;
  const { build } = await import('esbuild');
  const r = await build({
    stdin: {
      contents: `export { buscarBaseSimulacaoDb } from './src/services/freteDatabaseService.js';
export { calcularItem } from './src/utils/calculoFrete.js';
export { carregarMatrizIcmsUfCentralizada } from './src/utils/icmsUfMatrix.js';
export { expandirTabelasAlternativasOficiais } from './src/services/auditoriaCteProcessamentoService.js';`,
      resolveDir: RAIZ, loader: 'js',
    },
    bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent', treeShaking: true,
    define: { 'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(url), 'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(chave), 'import.meta.env': '{}' },
    banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  });
  const codigo = r.outputFiles[0].text;
  const arquivo = path.join(os.tmpdir(), `ada-motor-${crypto.createHash('sha1').update(codigo).digest('hex').slice(0, 12)}.mjs`);
  if (!fs.existsSync(arquivo)) fs.writeFileSync(arquivo, codigo);
  motorPronto = await import(pathToFileURL(arquivo).href);
  await motorPronto.carregarMatrizIcmsUfCentralizada().catch(() => {});
  return motorPronto;
}

const numero = (v) => { const s = String(v).replace(/\s/g, ''); return Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s); };
const UFS = new Set('ac al am ap ba ce df es go ma mg ms mt pa pb pe pi pr rj rn ro rr rs sc se sp to'.split(' '));

// Cidade logo depois do marcador (ate 5 palavras), com UF opcional.
function cidadeApos(texto, marcador, municipios) {
  const vistos = [];
  for (const m of texto.matchAll(marcador)) {
    const p = texto.slice(m.index + m[0].length).match(/[a-z']+|[/,-]|\d+/g) || [];
    for (let n = Math.min(6, p.length); n >= 1; n -= 1) {
      const nome = p.slice(0, n).filter((x) => !/^[/,-]$/.test(x)).join(' ');
      const cands = municipios.get(nome.replace(/'/g, ' ').replace(/\s+/g, ' '));
      if (cands) {
        const uf = p.slice(n).find((x) => !/^[/,-]$/.test(x));
        const temUf = UFS.has(uf || '') && p.slice(n).findIndex((x) => x === uf) <= 1;
        vistos.push(temUf ? cands.filter((x) => x.uf.toLowerCase() === uf) : cands);
        break;
      }
    }
  }
  return vistos.find((x) => x.length) || [];
}

const porNome = (lista) => { const m = new Map(); lista.forEach((x) => { const k = normalizar(x.nome).replace(/['-]/g, ' ').replace(/\s+/g, ' ').trim(); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); return m; };

export const pareceFrete = (texto) => {
  const t = normalizar(texto);
  return /\b(calcul\w*|simul\w*|cota(r|cao)?|quanto (custa|fica|sai|e|seria|vai)|melhor frete|menor frete|valor do frete)\b/.test(t)
    && (/\d\s*(kg|quilos?|kilos?)\b/.test(t) || (/\bfrete\b/.test(t) && /\b(para|pra|pro|destino)\b/.test(t)))
    && !/\bct-?es?\b|\bfaturas?\b|\bpor ?que\b/.test(t);
};

export function interpretarFrete(mensagens, { municipios, nomes, referencia = '' }) {
  const mapa = municipios instanceof Map ? municipios : porNome(municipios);
  // A mensagem mais nova vence; as anteriores completam ("NF de 1.500").
  const ler = (bruto) => {
    const t = normalizar(bruto);
    const peso = t.match(/(\d[\d.,]*)\s*(?:kg|quilos?|kilos?)\b/);
    const nf = t.match(/\b(?:nf|nota(?: fiscal)?|mercadoria|valor da nf|valor da nota)(?:\s+(?:de|no valor de|com valor de|igual a|e|eh|=))*\s*[:=]?\s*(?:r\$)?\s*(\d[\d.,]*)(?!\s*kg)/) || t.match(/r\$\s*(\d[\d.,]*)/);
    const cub = t.match(/(\d[\d.,]*)\s*m(?:3|³)/);
    return {
      peso: peso ? numero(peso[1].replace(/[.,]$/, '')) : 0, nf: nf ? numero(nf[1].replace(/[.,]$/, '')) : 0, cubagem: cub ? numero(cub[1]) : 0,
      canal: /\bb2c\b|\becommerce\b/.test(t) ? 'B2C' : /\batacado\b|\bb2b\b/.test(t) ? 'ATACADO' : '',
      destino: cidadeApos(t, /\b(?:para|pra|pro|destino:?|ate)\s+(?:a cidade de\s+)?/g, mapa),
      origem: cidadeApos(t, /\b(?:saindo de|origem:?|de|do cd de|cd)\s+/g, mapa),
      nome: transportadorasCitadas(bruto, nomes),
    };
  };
  const partes = [...mensagens].reverse().map(ler);
  const pega = (k, vazio) => partes.find((p) => !vazio(p[k]))?.[k];
  const zero = (v) => !v; const sem = (v) => !v.length;
  return {
    peso: pega('peso', zero) || 0, nf: pega('nf', zero) || 0, cubagem: pega('cubagem', zero) || 0, canal: pega('canal', zero) || '',
    destino: pega('destino', sem) || [], origem: pega('origem', sem) || [], nome: pega('nome', sem) || transportadorasCitadas(referencia, nomes),
  };
}

const perto = (a, b) => Math.abs(a - b) < 0.005;

// Devolve { texto, completo } ou { faltam }. motor e injetavel para teste.
export async function simularFrete({ db, usar, mensagens, referencia = '', motor = null, reais, municipios = null, nomes = null }) {
  const lista = municipios || await municipiosDe(db);
  const todos = nomes || await nomesTransportadoras(usar);
  const c = interpretarFrete(mensagens, { municipios: lista, nomes: todos, referencia });
  const faltam = [];
  if (!c.destino.length) faltam.push('a cidade de destino com UF (ex.: "para Olinda/PE")');
  else if (c.destino.length > 1) faltam.push(`a UF do destino: ${c.destino[0].nome} existe em ${c.destino.map((x) => x.uf).join(', ')}`);
  if (!c.peso) faltam.push('o peso em kg');
  if (!c.nome.length && !c.origem.length) faltam.push('a transportadora ou a cidade de origem');
  if (c.nome.length > 1) faltam.push(`qual transportadora: ${c.nome.map((x) => x.nome).join(', ')}`);
  if (c.origem.length > 1 && !c.nome.length) faltam.push(`a UF da origem: ${c.origem[0].nome} existe em ${c.origem.map((x) => x.uf).join(', ')}`);
  if (faltam.length) return { completo: false, texto: `Para calcular o frete, me diga:\n${faltam.map((x) => `- ${x}`).join('\n')}\n\nResponda aqui mesmo; eu completo com o que você já informou.` };

  const m = motor || await carregarMotor({ url: process.env.VITE_SUPABASE_URL || process.env.ADA_SB_URL || '', chave: process.env.VITE_SUPABASE_ANON_KEY || process.env.ADA_SB_CHAVE || '' });
  const destino = c.destino[0];
  const nomeT = c.nome[0]?.nome || '';
  let cidades = c.origem.length ? [c.origem[0].nome] : [];
  if (!cidades.length) {
    const { data: t, error } = await db.from('transportadoras').select('id,nome').eq('nome', nomeT).limit(5);
    if (error) throw new Error(error.message);
    const { data: o, error: e2 } = await db.from('origens').select('cidade,canal,status').in('transportadora_id', (t || []).map((x) => x.id)).limit(200);
    if (e2) throw new Error(e2.message);
    cidades = [...new Set((o || []).map((x) => x.cidade))];
  }
  const base = new Map();
  for (const cidade of cidades) {
    // eslint-disable-next-line no-await-in-loop
    const l = await m.buscarBaseSimulacaoDb({ origem: cidade, canal: c.canal, destinoCodigo: destino.ibge, ...(nomeT ? { nomeTransportadora: nomeT, somenteTransportadora: true } : {}) });
    l.forEach((x) => { const b = base.get(x.id); if (b) b.origens.push(...x.origens.filter((o) => !b.origens.some((y) => y.id === o.id))); else base.set(x.id, { ...x, origens: [...x.origens] }); });
  }
  const tabelas = m.expandirTabelasAlternativasOficiais([...base.values()]);
  const cidadePorIbge = new Map(lista.map((x) => [x.ibge, x.nome]));
  const calc = (nf) => tabelas.flatMap((t) => (t.origens || []).flatMap((o) => (o.rotas || []).filter((r) => String(r.ibgeDestino) === destino.ibge).map((rota) => {
    const item = m.calcularItem({ transportadora: t, origem: o, rota, peso: c.peso, valorNF: nf, cubagem: c.cubagem, cidadePorIbge, gradeCanal: [], cubagemSomenteInformada: true, fatorCubagemPadrao: 300 });
    return item ? { ...item, alternativa: Boolean(t.tabelaAlternativaDe) } : null;
  }).filter(Boolean)));
  const com = calc(c.nf);
  const principais = com.filter((x) => !x.alternativa);
  const uso = principais.length ? principais : com;
  const cab = `Entendi: frete ${nomeT ? `da ${nomeT}` : 'de todas as transportadoras'}${c.canal ? `, ${c.canal}` : ', qualquer canal'}${c.origem.length ? `, de ${c.origem[0].nome}/${c.origem[0].uf}` : ''} para ${destino.nome}/${destino.uf}, ${c.peso.toLocaleString('pt-BR')} kg${c.cubagem ? `, ${c.cubagem} m³` : ''}${c.nf ? `, NF ${reais(c.nf)}` : ''}.`;
  if (!uso.length) return { completo: true, vazio: true, resumo: cab, texto: `${cab}\n\nNão encontrei tabela ativa com rota e faixa de preço para esse destino${cidades.length ? ` (origens olhadas: ${cidades.slice(0, 12).join(', ')})` : ''}. Confira o canal, a origem e o cadastro.` };
  // Sem NF: descobre se o valor depende dela.
  const unicos = (l) => [...new Map([...l].sort((a, b) => a.total - b.total).map((x) => [`${x.transportadora}|${x.origem}|${x.canal}|${x.rotaNome}|${Math.round(x.total * 100)}`, x])).values()];
  let depende = false;
  if (!c.nf) {
    const chave = (x) => `${x.transportadora}|${x.origemId}|${x.rotaNome}|${x.tabelaNome}`;
    const alto = calc(100000);
    depende = uso.some((x) => { const y = alto.find((z) => chave(z) === chave(x)); return y && !perto(y.total, x.total); });
  }
  const linha = (x) => {
    const fr = x.detalhes.frete;
    const regra = [fr.percentualAplicado ? `${fr.percentualAplicado.toLocaleString('pt-BR')}% da NF` : '', fr.valorFixoAplicado ? `faixa ${reais(fr.valorFixoAplicado)}` : '', fr.rsKgAplicado ? `${reais(fr.rsKgAplicado)}/kg` : '', fr.minimoAplicavel || fr.freteMinimoCotacao ? `mínimo ${reais(fr.minimoAplicavel || fr.freteMinimoCotacao)}` : '', fr.aliquotaIcms && fr.icms ? `ICMS ${fr.aliquotaIcms}%` : ''].filter(Boolean).join(', ');
    return `- ${nomeT ? '' : `${x.transportadora}, `}origem ${x.origem} (${x.canal}), rota ${x.rotaNome}, prazo ${x.prazo} dia(s): ${depende ? '' : `${reais(x.total)} · `}${regra || 'sem regra de preço'}`;
  };
  const itens = unicos(uso);
  const texto = [cab, '', ...(depende
    ? ['O valor depende da nota fiscal. Informe o valor da NF (ex.: "NF de 1.500") que eu fecho o cálculo. Regra cadastrada:']
    : [`${nomeT ? 'Frete calculado' : `${itens.length} opções, da menor para a maior`} pelo motor do AMD: [E1]`]),
  ...itens.slice(0, 15).map(linha), ...(itens.length > 15 ? [`(15 de ${itens.length})`] : []),
  ...(com.length > principais.length && principais.length ? ['', 'Há também tabela alternativa cadastrada (ex.: transferência), que não entrou.'] : []),
  '', 'Evidências:', `[E1] Tabela ativa no cadastro (rotas, cotações, generalidades e taxas do destino ${destino.ibge}), calculada em ${new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10).split('-').reverse().join('/')} pelo mesmo motor do Simulador. Não considera CEP, TDE do cliente nem autorizações.`].join('\n');
  return { completo: !depende, texto, resumo: cab, itens };
}
