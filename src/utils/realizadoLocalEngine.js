import { calcularFreteFaixaPeso, calcularFretePercentual } from '../services/freteCalcEngine.js';
import { getDataSimulacao, prepararReforma, transportadorasNaData, valorComparacao } from './reformaTributaria.js';
import { toNumberRealizado, normalizeTextRealizado } from './realizadoCtes.js';
import { encontrarLinhaGradePorPeso, normalizarCanalGrade, normalizarGradeFrete } from './gradeFreteConfig.js';
import { CANAL_A_DEFINIR } from './canalTransportadora.js';
import { resolverAliquotaIcmsUfContexto } from './icmsUfMatrix.js';

const CANAIS_B2C = [
  'B2C', 'VIA VAREJO', 'MERCADO LIVRE', 'MERCADOR LIVRE', 'B2W', 'MAGAZINE LUIZA',
  'CARREFOUR', 'CANTU PNEUS', 'GPA', 'COLOMBO', 'AMAZON', 'INTER', 'ANYMARKET', 'ANY MARKET',
  'BRADESCO SHOP', 'ITAU SHOP', 'ITAÚ SHOP', 'SHOPEE', '99', 'MUSTANG', 'LIVELO', 'COOPERA', 'MARKETPLACE',
  'MARKET PLACE', 'ECOMMERCE', 'E-COMMERCE',
];

const CANAIS_ATACADO = ['ATACADO', 'B2B'];

const UF_POR_CODIGO = {
  '11': 'RO', '12': 'AC', '13': 'AM', '14': 'RR', '15': 'PA', '16': 'AP', '17': 'TO',
  '21': 'MA', '22': 'PI', '23': 'CE', '24': 'RN', '25': 'PB', '26': 'PE', '27': 'AL', '28': 'SE', '29': 'BA',
  '31': 'MG', '32': 'ES', '33': 'RJ', '35': 'SP',
  '41': 'PR', '42': 'SC', '43': 'RS',
  '50': 'MS', '51': 'MT', '52': 'GO', '53': 'DF',
};

function normalize(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
}

function normalizeKey(value) {
  return normalize(value).replace(/[^A-Z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function onlyDigits(value) {
  return String(value || '').replace(/\D/g, '');
}

function toNumber(value) {
  const n = Number(value || 0);
  return Number.isFinite(n) ? n : 0;
}

export function normalizarConfigScoreB2c(config = {}) {
  const pesoPrecoRaw = Number(config.pesoPreco ?? config.preco ?? 80);
  const pesoPrazoRaw = Number(config.pesoPrazo ?? config.prazo ?? 20);
  const pesoPreco = Number.isFinite(pesoPrecoRaw) && pesoPrecoRaw >= 0 ? pesoPrecoRaw : 80;
  const pesoPrazo = Number.isFinite(pesoPrazoRaw) && pesoPrazoRaw >= 0 ? pesoPrazoRaw : 20;
  const total = pesoPreco + pesoPrazo;
  return {
    usarPonderadoB2c: Boolean(config.usarPonderadoB2c || config.ativo || config.usar),
    pesoPreco: total > 0 ? pesoPreco : 80,
    pesoPrazo: total > 0 ? pesoPrazo : 20,
  };
}

export function ordenarCalculadosPorCriterio(calculados = [], canal = '', config = {}) {
  const lista = (calculados || []).filter(Boolean);
  const cfg = normalizarConfigScoreB2c(config);
  const canalNormalizado = categoriaCanalRealizado(canal);
  const ordenarPreco = (a, b) => valorComparacao(a) - valorComparacao(b) || toNumber(a.prazo) - toNumber(b.prazo) || String(a.transportadora || '').localeCompare(String(b.transportadora || ''), 'pt-BR');

  if (!cfg.usarPonderadoB2c || canalNormalizado !== 'B2C') {
    return [...lista].sort(ordenarPreco).map((item) => ({
      ...item,
      criterioSelecao: 'MENOR_PRECO',
      scorePonderado: null,
      pesoPrecoScore: null,
      pesoPrazoScore: null,
    }));
  }

  const menorPreco = Math.min(...lista.map((item) => valorComparacao(item)).filter((n) => n > 0));
  const menorPrazo = Math.min(...lista.map((item) => toNumber(item.prazo)).filter((n) => n > 0));
  if (!Number.isFinite(menorPreco) || !Number.isFinite(menorPrazo) || menorPreco <= 0 || menorPrazo <= 0) {
    return [...lista].sort(ordenarPreco);
  }

  const pesoTotal = cfg.pesoPreco + cfg.pesoPrazo || 100;
  const pesoPrecoNorm = cfg.pesoPreco / pesoTotal;
  const pesoPrazoNorm = cfg.pesoPrazo / pesoTotal;

  return lista
    .map((item) => {
      const precoRelativo = valorComparacao(item) > 0 ? valorComparacao(item) / menorPreco : Infinity;
      const prazoRelativo = toNumber(item.prazo) > 0 ? toNumber(item.prazo) / menorPrazo : Infinity;
      const scorePonderado = (pesoPrecoNorm * precoRelativo) + (pesoPrazoNorm * prazoRelativo);
      return {
        ...item,
        criterioSelecao: 'B2C_PRECO_PRAZO',
        scorePonderado,
        pesoPrecoScore: cfg.pesoPreco,
        pesoPrazoScore: cfg.pesoPrazo,
      };
    })
    .sort((a, b) => a.scorePonderado - b.scorePonderado || ordenarPreco(a, b));
}

function faixaLabel(cotacao = {}, peso = 0) {
  const min = toNumber(cotacao.pesoMin);
  const maxRaw = cotacao.pesoMax ?? cotacao.pesoLimite;
  const max = maxRaw === '' || maxRaw === null || maxRaw === undefined ? 0 : toNumber(maxRaw);
  if (min || max) {
    if (!max || max >= 999999) return `${min.toLocaleString('pt-BR')}+ kg`;
    return `${min.toLocaleString('pt-BR')} a ${max.toLocaleString('pt-BR')} kg`;
  }
  const p = toNumber(peso);
  if (p <= 2) return '0 a 2 kg';
  if (p <= 5) return '2 a 5 kg';
  if (p <= 10) return '5 a 10 kg';
  if (p <= 20) return '10 a 20 kg';
  if (p <= 30) return '20 a 30 kg';
  if (p <= 50) return '30 a 50 kg';
  if (p <= 70) return '50 a 70 kg';
  if (p <= 100) return '70 a 100 kg';
  return '100+ kg';
}

function percentualReducaoNecessaria(valorSimulado, referencia) {
  const simulado = toNumber(valorSimulado);
  const ref = toNumber(referencia);
  if (simulado <= 0 || ref <= 0 || simulado <= ref) return 0;
  return ((simulado - ref) / simulado) * 100;
}

function getReferenciaCompetitiva({ valorRealizado, lider, rankingCalculado }) {
  const realizado = toNumber(valorRealizado);
  const liderTotal = rankingCalculado ? toNumber(lider?.total) : 0;
  if (liderTotal > 0 && realizado > 0) return Math.min(realizado, liderTotal);
  if (liderTotal > 0) return liderTotal;
  return realizado;
}

function sleepFrame() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function categoriaCanalRealizado(value) {
  const canal = normalize(value);
  if (!canal) return '';
  if (canal.includes('A DEFINIR') || canal.includes('SEM TABELA') || canal.includes('SEM VINCULO')) return CANAL_A_DEFINIR;
  if (canal.includes('INTERCOMPANY')) return 'INTERCOMPANY';
  if (canal.includes('REVERSA')) return 'REVERSA';
  if (CANAIS_ATACADO.some((item) => canal === item || canal.includes(item))) return 'ATACADO';
  if (CANAIS_B2C.some((item) => canal === item || canal.includes(item))) return 'B2C';
  return canal;
}

function canaisIndiceRealizado(value) {
  const canal = normalize(value);
  if (!canal) return [];

  const atendeAtacado = canal.includes('AMBOS') || CANAIS_ATACADO.some((item) => canal === item || canal.includes(item));
  const atendeB2c = canal.includes('AMBOS') || CANAIS_B2C.some((item) => canal === item || canal.includes(item));

  if (atendeAtacado && atendeB2c) return ['ATACADO', 'B2C'];
  const categoria = categoriaCanalRealizado(canal);
  return categoria ? [categoria] : [];
}

export function splitCidadeUf(value, ufRaw = '') {
  let cidade = normalizeTextRealizado(value);
  let uf = String(ufRaw || '').trim().toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2);
  const match = cidade.match(/^(.*?)(?:\s*\/\s*|\s*-\s*)([A-Za-z]{2})$/);
  if (match) {
    cidade = normalizeTextRealizado(match[1]);
    if (!uf) uf = match[2].toUpperCase();
  }
  return { cidade, uf };
}

export function montarMapasIbge(municipios = []) {
  const porCidadeUf = new Map();
  const porIbge = new Map();

  (municipios || []).forEach((item) => {
    const ibge = onlyDigits(item.ibge || item.codigo_ibge || item.codigo || '');
    const cidade = normalizeTextRealizado(item.cidade || item.nome || item.municipio || '');
    const uf = String(item.uf || item.estado || '').trim().toUpperCase();
    if (!ibge || !cidade) return;
    porIbge.set(ibge, { ibge, cidade, uf });
    porCidadeUf.set(`${normalizeKey(cidade)}|${uf}`, ibge);
    if (!porCidadeUf.has(`${normalizeKey(cidade)}|`)) porCidadeUf.set(`${normalizeKey(cidade)}|`, ibge);
  });

  return { porCidadeUf, porIbge };
}

function limparNomeCidadeTabela(value) {
  let texto = normalizeTextRealizado(value);
  if (!texto) return '';
  texto = texto.replace(/^\d+\s*[-–—]\s*/g, '');
  texto = texto.replace(/\s*\([^)]*\)\s*/g, ' ');
  texto = texto.replace(/\bROTA\b|\bINTERIOR\b|\bCAPITAL\b|\bREGIAO\b|\bREGIÃO\b/gi, ' ');
  texto = texto.replace(/\s+/g, ' ').trim();
  return texto;
}

function adicionarMunicipioMap(map, item = {}) {
  const ibge = onlyDigits(item.ibge || item.codigo_ibge || item.codigo || item.codigoMunicipio || '');
  const cidade = limparNomeCidadeTabela(item.cidade || item.nome || item.municipio || item.nomeMunicipio || item.nome_rota || '');
  const uf = String(item.uf || item.estado || getUfByIbge(ibge) || '').trim().toUpperCase();
  if (!ibge || ibge.length < 7 || !cidade) return;
  const key = `${ibge}|${normalizeKey(cidade)}|${uf}`;
  if (!map.has(key)) map.set(key, { ibge, cidade, uf });
}

export function enriquecerMunicipiosComTabelas(municipios = [], transportadoras = []) {
  const map = new Map();

  (municipios || []).forEach((item) => adicionarMunicipioMap(map, item));

  (transportadoras || []).forEach((transportadora) => {
    (transportadora?.origens || []).forEach((origem) => {
      const rotas = origem?.rotas || [];
      const primeiraRota = rotas.find((rota) => rota?.ibgeOrigem);
      const ibgeOrigem = onlyDigits(primeiraRota?.ibgeOrigem || origem?.ibgeOrigem || '');
      if (ibgeOrigem && origem?.cidade) {
        adicionarMunicipioMap(map, {
          ibge: ibgeOrigem,
          cidade: origem.cidade,
          uf: getUfByIbge(ibgeOrigem),
        });
      }

      rotas.forEach((rota) => {
        const destinoIbge = onlyDigits(rota?.ibgeDestino || '');
        if (destinoIbge) {
          adicionarMunicipioMap(map, {
            ibge: destinoIbge,
            cidade: rota?.cidadeDestino || rota?.destino || rota?.nomeRota,
            uf: getUfByIbge(destinoIbge),
          });
        }

        const rotaIbgeOrigem = onlyDigits(rota?.ibgeOrigem || '');
        if (rotaIbgeOrigem && origem?.cidade) {
          adicionarMunicipioMap(map, {
            ibge: rotaIbgeOrigem,
            cidade: origem.cidade,
            uf: getUfByIbge(rotaIbgeOrigem),
          });
        }
      });
    });
  });

  return [...map.values()].sort((a, b) => `${a.cidade}/${a.uf}`.localeCompare(`${b.cidade}/${b.uf}`, 'pt-BR'));
}

function gerarVariantesCidade(cidade = '') {
  const base = normalizeKey(cidade);
  const variantes = new Set([base]);
  if (base.startsWith('SAO ')) variantes.add(base.replace(/^SAO /, 'S '));
  if (base.startsWith('S ')) variantes.add(base.replace(/^S /, 'SAO '));
  if (base.startsWith('SANTO ')) variantes.add(base.replace(/^SANTO /, 'STO '));
  if (base.startsWith('SANTA ')) variantes.add(base.replace(/^SANTA /, 'STA '));
  return [...variantes].filter(Boolean);
}

export function resolverIbgeLocal(cidadeRaw, ufRaw, mapasIbge) {
  return resolverMunicipioLocal(cidadeRaw, ufRaw, '', mapasIbge).ibge;
}

function primeiroValor(...values) {
  for (const value of values) {
    if (value !== undefined && value !== null && String(value).trim() !== '') return value;
  }
  return '';
}

function resolverIbgeOrigemDaRota(rota = {}, origem = {}, mapasIbge) {
  const informado = onlyDigits(primeiroValor(
    rota.ibgeOrigem, rota.ibge_origem, rota.codigoIbgeOrigem, rota.codigoMunicipioOrigem,
    origem.ibgeOrigem, origem.codigoIbgeOrigem, origem.codigoMunicipioOrigem
  )).slice(0, 7);
  if (informado) return informado;

  const cidadeOrigem = primeiroValor(origem.cidade, origem.origem, rota.cidadeOrigem, rota.origem);
  const ufOrigem = primeiroValor(origem.uf, origem.ufOrigem, rota.ufOrigem, rota.uf_origem);
  return resolverIbgeLocal(cidadeOrigem, ufOrigem, mapasIbge);
}

function resolverIbgeDestinoDaRota(rota = {}, mapasIbge) {
  const informado = onlyDigits(primeiroValor(
    rota.ibgeDestino, rota.ibge_destino, rota.codigoIbgeDestino, rota.codigoMunicipioDestino,
    rota.codigoMunicipioCompletoDestino, rota.codigo_municipio_completo, rota.codigo_municipio_destino,
    rota.ibge, rota.codigoIbge, rota.codIbge
  )).slice(0, 7);
  if (informado) return informado;

  // Fallback importante para tabelas B2C/CEP: algumas rotas quebradas por faixa de CEP
  // chegam sem IBGE, mas com cidade/UF ou nome da rota. Quando isso acontece, resolvemos
  // pelo cadastro de municípios antes de considerar a rota como fora da malha.
  const cidadeDestino = primeiroValor(
    rota.cidadeDestino, rota.cidade_destino, rota.destino, rota.municipioDestino, rota.municipio_destino,
    rota.nomeMunicipio, rota.nome_municipio, rota.nomeRota, rota.nome_rota, rota.rota
  );
  const ufDestino = primeiroValor(rota.ufDestino, rota.uf_destino, rota.uf, rota.estadoDestino, rota.estado_destino);
  return resolverIbgeLocal(cidadeDestino, ufDestino, mapasIbge);
}

function rotaTemCepSemIbge(rota = {}) {
  const ibge = onlyDigits(primeiroValor(rota.ibgeDestino, rota.ibge_destino, rota.codigoIbgeDestino, rota.codigoMunicipioDestino));
  const cepInicial = onlyDigits(primeiroValor(rota.cepInicial, rota.cep_inicial, rota.cepInicio, rota.cep_inicio));
  const cepFinal = onlyDigits(primeiroValor(rota.cepFinal, rota.cep_final, rota.cepFim, rota.cep_fim));
  return !ibge && Boolean(cepInicial || cepFinal);
}

function municipiosCompatíveis(cidadeA = '', cidadeB = '') {
  const a = normalizeKey(cidadeA);
  const b = normalizeKey(cidadeB);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 5 && b.includes(a)) return true;
  if (b.length >= 5 && a.includes(b)) return true;
  return gerarVariantesCidade(a).some((variante) => variante === b || gerarVariantesCidade(b).includes(variante));
}

function resolverPorCidadeUf(cidadeRaw, ufRaw, mapasIbge) {
  const parsed = splitCidadeUf(cidadeRaw, ufRaw);
  const cidadeKey = normalizeKey(parsed.cidade);
  const uf = parsed.uf || String(ufRaw || '').trim().toUpperCase();
  if (!cidadeKey) return '';

  for (const variante of gerarVariantesCidade(cidadeKey)) {
    const exatoUf = mapasIbge?.porCidadeUf?.get(`${variante}|${uf}`);
    if (exatoUf) return exatoUf;
  }

  for (const variante of gerarVariantesCidade(cidadeKey)) {
    const semUf = mapasIbge?.porCidadeUf?.get(`${variante}|`);
    if (semUf) return semUf;
  }

  return '';
}

function resolverMunicipioLocal(cidadeRaw, ufRaw, ibgeRaw, mapasIbge) {
  const parsed = splitCidadeUf(cidadeRaw, ufRaw);
  const ibgeInformado = onlyDigits(ibgeRaw).slice(0, 7);
  const ibgePorCidade = resolverPorCidadeUf(parsed.cidade, parsed.uf, mapasIbge);
  const municipioInformado = ibgeInformado ? mapasIbge?.porIbge?.get(ibgeInformado) : null;

  // A base realizada às vezes vem com UF trocada ou com a coluna IBGE deslocada.
  // Por isso, quando o nome da cidade não bate com o IBGE informado, a cidade/UF normalizada
  // vira a fonte principal. Isso evita exemplos como ITAJAI/DF recebendo IBGE de FORTALEZA.
  let ibge = '';
  if (ibgePorCidade && ibgeInformado && municipioInformado && !municipiosCompatíveis(parsed.cidade, municipioInformado.cidade)) {
    ibge = ibgePorCidade;
  } else {
    ibge = ibgeInformado || ibgePorCidade;
  }

  const municipioFinal = ibge ? mapasIbge?.porIbge?.get(ibge) : null;
  return {
    ibge,
    cidade: parsed.cidade || municipioFinal?.cidade || '',
    uf: municipioFinal?.uf || parsed.uf || getUfByIbge(ibge),
    corrigidoPorCidade: Boolean(ibgePorCidade && ibgeInformado && ibgePorCidade !== ibgeInformado),
  };
}

function getCompetencia(dataEmissao = '', fallback = '') {
  if (dataEmissao) return String(dataEmissao).slice(0, 7);
  const match = String(fallback || '').match(/(20\d{2})[-_\s]?(\d{1,2})/);
  if (match) return `${match[1]}-${String(match[2]).padStart(2, '0')}`;
  return '';
}

function buildChaveFallback(row = {}) {
  const parts = [
    row.numeroCte,
    row.dataEmissao?.slice?.(0, 10),
    row.transportadora,
    row.cidadeOrigem,
    row.cidadeDestino,
    row.valorCte,
  ].map((item) => normalizeKey(item)).filter(Boolean);
  return `local-${parts.join('-')}`.slice(0, 240);
}

export function prepararRegistrosRealizadoLocal(registros = [], municipios = [], options = {}) {
  const mapasIbge = montarMapasIbge(municipios);
  const pendencias = [];
  const seen = new Set();
  const competenciaSelecionada = String(options.competencia || '').trim();

  const rows = (registros || []).map((row) => {
    const origem = resolverMunicipioLocal(row.cidadeOrigem, row.ufOrigem, row.ibgeOrigem, mapasIbge);
    const destino = resolverMunicipioLocal(row.cidadeDestino, row.ufDestino, row.ibgeDestino, mapasIbge);
    const ibgeOrigem = origem.ibge;
    const ibgeDestino = destino.ibge;
    const pesoDeclarado = toNumberRealizado(row.pesoDeclarado);
    const pesoCubado = toNumberRealizado(row.pesoCubado);
    const metrosCubicos = toNumberRealizado(row.metrosCubicos);
    const peso = Math.max(pesoDeclarado, pesoCubado, 0);
    const cubagem = metrosCubicos || pesoCubado || 0;
    const chaveCte = String(row.chaveCte || '').trim() || buildChaveFallback({ ...row, dataEmissao: row.emissao });
    const canal = categoriaCanalRealizado(row.canal || row.canalVendas || row.canais);
    const dataEmissao = row.emissao || '';
    const competencia = competenciaSelecionada || row.competencia || getCompetencia(dataEmissao, row.arquivoOrigem);
    const chaveRotaIbge = ibgeOrigem && ibgeDestino ? `${ibgeOrigem}-${ibgeDestino}` : '';

    return {
      chaveCte,
      competencia,
      dataEmissao,
      numeroCte: String(row.numeroCte || '').trim(),
      transportadora: normalizeTextRealizado(row.transportadora),
      cnpjTransportadora: String(row.cnpjTransportadora || '').replace(/\D/g, ''),
      documentoDestinatario: String(row.documentoDestinatario || row.raw?.documentoDestinatario || '').replace(/\D/g, ''),
      tomadorServico: normalizeTextRealizado(row.tomadorServico || row.raw?.tomadorServico || ''),
      cidadeOrigem: origem.cidade,
      ufOrigem: origem.uf,
      ibgeOrigem,
      cidadeDestino: destino.cidade,
      ufDestino: destino.uf,
      ibgeDestino,
      chaveRotaIbge,
      peso,
      pesoDeclarado,
      pesoCubado,
      cubagem,
      valorNF: toNumberRealizado(row.valorNF),
      valorCte: toNumberRealizado(row.valorCte),
      qtdVolumes: toNumberRealizado(row.volume),
      canal,
      canalOriginal: row.canal || row.canalVendas || row.canais || '',
      arquivoOrigem: row.arquivoOrigem || '',
      ibgeOk: Boolean(ibgeOrigem && ibgeDestino),
      ibgeCorrigidoOrigem: Boolean(origem.corrigidoPorCidade),
      ibgeCorrigidoDestino: Boolean(destino.corrigidoPorCidade),
      createdAt: new Date().toISOString(),
    };
  }).filter((row) => {
    if (!row.chaveCte || seen.has(row.chaveCte)) return false;
    seen.add(row.chaveCte);
    return row.valorCte > 0 || row.valorNF > 0;
  });

  rows.forEach((row) => {
    if (!row.ibgeOk) {
      pendencias.push({
        chaveCte: row.chaveCte,
        numeroCte: row.numeroCte,
        origem: `${row.cidadeOrigem}/${row.ufOrigem}`,
        destino: `${row.cidadeDestino}/${row.ufDestino}`,
        motivo: !row.ibgeOrigem && !row.ibgeDestino ? 'IBGE origem e destino não encontrados' : !row.ibgeOrigem ? 'IBGE origem não encontrado' : 'IBGE destino não encontrado',
      });
    }
  });

  return { rows, pendencias };
}

export function getUfByIbge(ibge) {
  return UF_POR_CODIGO[onlyDigits(ibge).slice(0, 2)] || '';
}

function toBooleanFlag(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value === 'string') {
    const normalized = value
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    if (['true', '1', 'sim', 's', 'yes', 'y'].includes(normalized)) return true;
    if (['false', '0', 'nao', 'n', 'no'].includes(normalized)) return false;
  }
  return Boolean(value);
}

function origemTemIcmsAtivo(origem = {}) {
  const generalidades = origem.generalidades || {};
  return toBooleanFlag(
    generalidades.incideIcms ??
    generalidades.incide_icms ??
    generalidades.icms ??
    generalidades.aplicaIcms ??
    generalidades.aplica_icms ??
    origem.incideIcms ??
    origem.incide_icms
  );
}

function inferirAliquotaIcmsRealizado(origem = {}, rota = {}, cte = {}) {
  const generalidades = origem.generalidades || {};
  const manual = toNumber(
    generalidades.aliquotaIcms ??
    generalidades.aliquota_icms ??
    generalidades.icmsPercentual ??
    generalidades.icms_percentual
  );

  const ufOrigem = String(
    cte.ufOrigem ||
    rota.ufOrigem ||
    getUfByIbge(rota.ibgeOrigem || cte.ibgeOrigem || origem.rotas?.[0]?.ibgeOrigem)
  ).trim().toUpperCase();

  const ufDestino = String(
    cte.ufDestino ||
    rota.ufDestino ||
    getUfByIbge(rota.ibgeDestino || cte.ibgeDestino)
  ).trim().toUpperCase();

  if (manual > 0) return { aliquota: manual, origem: 'manual', ufOrigem, ufDestino };
  const matriz = resolverAliquotaIcmsUfContexto({
    ufOrigem,
    ufDestino,
    transportadora: cte.transportadora || cte.transportadoraRealizada || cte.nomeTransportadora || '',
    cidadeOrigem: cte.cidadeOrigem || cte.origem || '',
    canal: cte.canal || cte.canalOriginal || '',
  });
  if (matriz) return matriz;
  if (!ufOrigem || !ufDestino) return { aliquota: 12, origem: 'legislacao sem UF completa', ufOrigem, ufDestino };
  if (ufOrigem === ufDestino) return { aliquota: 17, origem: 'legislacao interna', ufOrigem, ufDestino };

  const sulSudesteSemES = new Set(['PR', 'SC', 'RS', 'SP', 'RJ', 'MG']);
  const norteNordesteCentroOesteMaisES = new Set(['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'PA', 'PB', 'PE', 'PI', 'RN', 'RO', 'RR', 'SE', 'TO']);

  if (sulSudesteSemES.has(ufOrigem) && norteNordesteCentroOesteMaisES.has(ufDestino)) {
    return { aliquota: 7, origem: 'legislacao interestadual 7%', ufOrigem, ufDestino };
  }

  return { aliquota: 12, origem: 'legislacao interestadual 12%', ufOrigem, ufDestino };
}

const taxasIndexCache = new WeakMap();
const cotacoesIndexCache = new WeakMap();

function getTaxaDestino(origem, ibgeDestino) {
  if (!origem) return {};
  let index = taxasIndexCache.get(origem);
  if (!index) {
    index = new Map();
    (origem.taxasEspeciais || []).forEach((item) => {
      const key = String(item.ibgeDestino || '').replace(/\D/g, '');
      if (key && !index.has(key)) index.set(key, item);
    });
    taxasIndexCache.set(origem, index);
  }
  return index.get(String(ibgeDestino || '').replace(/\D/g, '')) || {};
}

function normalizarCotacaoParaIndice(cotacao = {}) {
  const pesoMin = toNumber(cotacao.pesoMin);
  const pesoMaxRaw = cotacao.pesoMax ?? cotacao.pesoLimite;
  const pesoMax = pesoMaxRaw === '' || pesoMaxRaw === null || pesoMaxRaw === undefined ? Number.POSITIVE_INFINITY : toNumber(pesoMaxRaw);
  return { ...cotacao, pesoMinIndex: pesoMin, pesoMaxIndex: pesoMax };
}

function getCotacoesPorRota(origem) {
  if (!origem) return new Map();
  let index = cotacoesIndexCache.get(origem);
  if (index) return index;

  index = new Map();
  (origem.cotacoes || []).forEach((cotacao) => {
    const rotaKey = normalizeKey(cotacao.rota || cotacao.nomeRota || cotacao.destino || '');
    const keys = new Set();
    if (rotaKey) keys.add(rotaKey);
    if (!rotaKey || ['GERAL', 'TODOS', 'TODAS', 'TODOS DESTINOS', 'TODAS ROTAS'].includes(rotaKey)) keys.add('__GERAL__');

    keys.forEach((key) => {
      const list = index.get(key) || [];
      list.push(normalizarCotacaoParaIndice(cotacao));
      index.set(key, list);
    });
  });

  index.forEach((list) => list.sort((a, b) => a.pesoMinIndex - b.pesoMinIndex || a.pesoMaxIndex - b.pesoMaxIndex));
  cotacoesIndexCache.set(origem, index);
  return index;
}

function montarChavesCotacaoDaRota(rota = {}) {
  const valores = [
    rota.nomeRota,
    rota.nome_rota,
    rota.rota,
    rota.cidadeDestino,
    rota.cidade_destino,
    rota.destino,
    rota.municipioDestino,
    rota.municipio_destino,
    rota.ibgeDestino,
    rota.ibge_destino,
  ];

  const chaves = [];
  valores.forEach((value) => {
    const key = normalizeKey(value);
    if (key && !chaves.includes(key)) chaves.push(key);
  });
  chaves.push('__GERAL__');
  return chaves;
}

function cotacaoServeParaPeso(cotacao = {}, peso = 0) {
  return peso >= cotacao.pesoMinIndex && peso <= cotacao.pesoMaxIndex;
}

function getCotacao(origem, rota, peso) {
  const index = getCotacoesPorRota(origem);
  const rotaKeys = montarChavesCotacaoDaRota(rota);

  for (const rotaKey of rotaKeys) {
    const candidatos = index.get(rotaKey) || [];
    for (const cotacao of candidatos) {
      if (cotacaoServeParaPeso(cotacao, peso)) return cotacao;
    }
  }

  // Fallback seguro para bases antigas em que a cotação foi gravada com variação no nome da rota.
  // Em tabelas B2C quebradas por CEP, o nome da rota pode vir como "Sao Paulo 01000-000 a 01999-999"
  // e a cotação como "Sao Paulo". Por isso comparamos por inclusão entre as chaves normalizadas.
  for (const rotaKey of rotaKeys.filter((key) => key !== '__GERAL__')) {
    for (const [key, list] of index.entries()) {
      if (!key || key === '__GERAL__') continue;
      if (!(key === rotaKey || key.includes(rotaKey) || rotaKey.includes(key))) continue;
      for (const cotacao of list) {
        if (cotacaoServeParaPeso(cotacao, peso)) return cotacao;
      }
    }
  }

  return null;
}

const CDS_FL_SEM_CUBAGEM = new Set([
  'CONTAGEM',
  'DUQUE DE CAXIAS',
  'ITAJAI',
  'ITUPEVA',
  'JABOATAO DOS GUARARAPES',
  'SERRA',
]);

function normalizarRegraPesoEspecial(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
}

function resolverPesoCubagemRealizado({ cte = {}, origem = {}, transportadora = {}, gradeCanal = [] }) {
  const pesoDeclarado = toNumber(cte.pesoDeclarado);
  // Regra alinhada ao Simulador Realizado: cubagem operacional so entra no
  // calculo quando veio do Tracking. A grade fica como fallback de simulacao.
  const pesoInformado = pesoDeclarado > 0 ? pesoDeclarado : Math.max(toNumber(cte.peso), 0);
  const pesoCubadoOriginal = toNumber(cte.pesoCubado);
  const cubagemInformada = Math.max(
    toNumber(cte.cubagem),
    toNumber(cte.cubagemTotal),
    toNumber(cte.cubagem_total),
    toNumber(cte.metrosCubicos),
    toNumber(cte.metros_cubicos),
    toNumber(cte.m3),
    toNumber(cte.volumeCubico)
  );
  const cubagemVeioDoTracking = Boolean(cte.trackingMatch || cte.trackingOrigemVinculo || cte.origemCubagem === 'tracking');
  const cubagemRealizada = cubagemVeioDoTracking ? cubagemInformada : 0;
  const linhaGrade = encontrarLinhaGradePorPeso(gradeCanal, pesoInformado || pesoDeclarado || toNumber(cte.peso));
  const cubagemGrade = toNumber(linhaGrade?.cubagem);
  const cubagemAplicada = cubagemRealizada > 0 ? cubagemRealizada : cubagemGrade;
  const origemCubagem = cubagemRealizada > 0 ? 'tracking' : cubagemGrade > 0 ? 'grade' : 'sem cubagem';
  const fatorCubagem = toNumber(
    origem.generalidades?.cubagem ??
    origem.generalidades?.fatorCubagem ??
    origem.generalidades?.fator_cubagem
  );
  const nomeTransportadora = normalizarRegraPesoEspecial(transportadora?.nome);
  const cidadeOrigem = normalizarRegraPesoEspecial(origem?.cidade);
  const aplicarRegraFlCd = cte.aplicarRegraFlCdEcommerce === true
    && nomeTransportadora === 'FL BRASIL'
    && CDS_FL_SEM_CUBAGEM.has(cidadeOrigem);
  if (aplicarRegraFlCd) {
    const pesoBaseEspecial = Math.max(pesoInformado, pesoDeclarado);
    const pesoMultiplicado = Number((pesoBaseEspecial * 1.2).toFixed(6));
    return {
      pesoInformado,
      pesoDeclarado,
      pesoCubadoOriginal,
      pesoGrade: toNumber(linhaGrade?.peso),
      valorNFGrade: toNumber(linhaGrade?.valorNF),
      cubagemRealizadaInformada: cubagemRealizada,
      cubagemRealizada,
      cubagemGrade,
      cubagemAplicada: 0,
      origemCubagem: 'regra FL CD sem cubagem',
      fatorCubagem: 0,
      pesoCubadoCalculado: 0,
      pesoConsiderado: pesoMultiplicado,
      regraPesoEspecial: 'FL_CD_PESO_X_1_20',
      multiplicadorPeso: 1.2,
      pesoMultiplicado,
    };
  }
  const pesoCubadoCalculado = cubagemAplicada > 0 && fatorCubagem > 0 ? cubagemAplicada * fatorCubagem : 0;
  const pesoConsiderado = Math.max(pesoInformado, pesoCubadoCalculado, pesoDeclarado);

  return {
    pesoInformado,
    pesoDeclarado,
    pesoCubadoOriginal,
    pesoGrade: toNumber(linhaGrade?.peso),
    valorNFGrade: toNumber(linhaGrade?.valorNF),
    cubagemRealizadaInformada: cubagemRealizada,
    cubagemRealizada,
    cubagemGrade,
    cubagemAplicada,
    origemCubagem,
    fatorCubagem,
    pesoCubadoCalculado,
    pesoConsiderado,
  };
}

// O tipo de calculo deve vir primeiro da COTACAO (faixa de peso x percentual).
// So caímos na generalidade da origem quando a cotacao nao informa. Antes lia
// apenas a generalidade: cotacoes FAIXA_DE_PESO em origens marcadas como
// PERCENTUAL eram calculadas como percentual, ignorando valor fixo e excedente
// (gerava "mais barato" irreal, ex.: R$ 60 num frete que deveria dar ~R$ 1.758).
function resolverTipoCalculoRealizado(cotacao = {}, origem = {}) {
  const tipoCotacao = String(cotacao.tipoCalculo || cotacao.tipo_calculo || '').toUpperCase();
  if (tipoCotacao.includes('FAIXA')) return 'FAIXA_DE_PESO';
  if (tipoCotacao.includes('PERCENT')) return 'PERCENTUAL';

  const tipoOrigem = String(origem.generalidades?.tipoCalculo || origem.generalidades?.tipo_calculo || 'PERCENTUAL').toUpperCase();
  return tipoOrigem.includes('FAIXA') ? 'FAIXA_DE_PESO' : 'PERCENTUAL';
}

export function calcularItemTabela({ transportadora, origem, rota, cte, gradeCanal = [] }) {
  if (typeof window !== 'undefined' && String(cte?.numeroCte || '').includes('1600282')) {
    console.log('[DEBUG TDE] calcularItemTabela ENTROU 1600282', {
      documentoDestinatario: cte.documentoDestinatario,
      transportadoraNome: transportadora?.nome,
      tdeCnpjs: transportadora?.tdeCnpjs,
      tde: transportadora?.tde,
      origemId: origem?.id,
      rotaNome: rota?.nomeRota,
    });
  }
  const pesos = resolverPesoCubagemRealizado({ cte, origem, transportadora, gradeCanal });
  const peso = pesos.pesoConsiderado;
  const valorNF = toNumber(cte.valorNF);
  const cotacao = getCotacao(origem, rota, peso);
  if (!cotacao) {
    if (typeof window !== 'undefined' && String(cte?.numeroCte || '').includes('1600282')) {
      console.log('[DEBUG TDE] calcularItemTabela SEM COTACAO 1600282 - retornou null');
    }
    return null;
  }

  const taxaDestino = getTaxaDestino(origem, rota.ibgeDestino);
  const tipoCalculo = resolverTipoCalculoRealizado(cotacao, origem);
  const icmsInfo = inferirAliquotaIcmsRealizado(origem, rota, cte);
  const generalidadesCalculadas = {
    ...(origem.generalidades || {}),
    incideIcms: origemTemIcmsAtivo(origem),
    aliquotaIcms: icmsInfo.aliquota,
    tde: transportadora?.tde ?? 0,
    tdeCnpjs: Array.isArray(transportadora?.tdeCnpjs) ? transportadora.tdeCnpjs : [],
    reforma: prepararReforma({ transportadora, origem }),
  };
  if (typeof window !== 'undefined' && (cte.numeroCte === '1600282' || cte.chaveCte === '1600282')) {
    console.log('[DEBUG TDE] calcularItemTabela 1600282', {
      documentoDestinatario: cte.documentoDestinatario,
      transportadoraNome: transportadora?.nome,
      tdeCnpjs: transportadora?.tdeCnpjs,
      tde: transportadora?.tde,
    });
  }
  const engineInput = {
    rota,
    cotacao,
    generalidades: generalidadesCalculadas,
    taxaDestino,
    pesoKg: peso,
    valorNf: valorNF,
    documentoDestinatario: cte.documentoDestinatario || '',
  };
  const calculo = tipoCalculo === 'FAIXA_DE_PESO'
    ? calcularFreteFaixaPeso(engineInput)
    : calcularFretePercentual(engineInput);

  return {
    transportadora: transportadora.nome,
    transportadoraId: transportadora.id,
    origem: origem.cidade,
    origemId: origem.id,
    origemValidada: Boolean(origem.validado),
    canal: categoriaCanalRealizado(origem.canal),
    ibgeOrigem: String(rota.ibgeOrigem || ''),
    ibgeDestino: String(rota.ibgeDestino || ''),
    chaveRotaIbge: `${rota.ibgeOrigem}-${rota.ibgeDestino}`,
    rotaNome: rota.nomeRota,
    prazo: toNumber(rota.prazoEntregaDias),
    faixaPeso: faixaLabel(cotacao, peso),
    pesoMinFaixa: toNumber(cotacao.pesoMin),
    pesoMaxFaixa: toNumber(cotacao.pesoMax ?? cotacao.pesoLimite),
    tipoCalculo,
    total: calculo.total,
    reforma: calculo.reforma || null,
    percentualSobreNF: valorNF > 0 ? (calculo.total / valorNF) * 100 : 0,
    detalhes: {
      frete: {
        tipoCalculo: calculo.tipoCalculo,
        pesoInformado: pesos.pesoInformado,
        pesoDeclarado: pesos.pesoDeclarado,
        pesoCubadoOriginal: pesos.pesoCubadoOriginal,
        pesoGrade: pesos.pesoGrade,
        cubagemRealizada: pesos.cubagemRealizada,
        cubagemGrade: pesos.cubagemGrade,
        cubagemAplicada: pesos.cubagemAplicada,
        origemCubagem: pesos.origemCubagem,
        fatorCubagem: pesos.fatorCubagem,
        pesoCubado: pesos.pesoCubadoCalculado,
        pesoCubadoCalculado: pesos.pesoCubadoCalculado,
        pesoConsiderado: pesos.pesoConsiderado,
        regraPesoEspecial: pesos.regraPesoEspecial || null,
        multiplicadorPeso: pesos.multiplicadorPeso || null,
        pesoMultiplicado: pesos.pesoMultiplicado || null,
        valorNFInformado: valorNF,
        valorNFGrade: pesos.valorNFGrade,
        valorBase: calculo.valorBase,
        subtotal: calculo.subtotal,
        icms: calculo.icms,
        total: calculo.total,
        aliquotaIcms: toNumber(icmsInfo.aliquota),
        origemAliquotaIcms: icmsInfo.origem,
        incideIcms: generalidadesCalculadas.incideIcms,
        ufOrigem: icmsInfo.ufOrigem || '',
        ufDestino: icmsInfo.ufDestino || '',
        percentualAplicado: toNumber(cotacao.percentual || cotacao.fretePercentual),
        valorFixoAplicado: toNumber(cotacao.valorFixo || cotacao.taxaAplicada),
        rsKgAplicado: toNumber(cotacao.rsKg || cotacao.excesso || cotacao.excessoPeso),
        freteMinimoCotacao: toNumber(cotacao.freteMinimo ?? cotacao.frete_minimo ?? cotacao.valorMinimoFrete ?? cotacao.minimo),
        freteMinimoGeneralidade: toNumber(origem.generalidades?.freteMinimo ?? origem.generalidades?.frete_minimo ?? origem.generalidades?.minimo),
        minimoRota: toNumber(rota.valorMinimoFrete),
        minimoAplicavel: toNumber(calculo.componentesBase?.minimoAplicavel),
        valorKgGarantia: toNumber(calculo.componentesBase?.valorKg),
        valorPercentualCalculado: toNumber(calculo.componentesBase?.valorPercentual),
        valorPesoMaisPercentual: toNumber(calculo.componentesBase?.valorPesoMaisPercentual),
        composicaoFrete: calculo.componentesBase?.composicaoFrete || 'MAIOR_VALOR',
        componenteBase: calculo.componenteBase || '',
        faixaPeso: faixaLabel(cotacao, peso),
        pesoMin: toNumber(cotacao.pesoMin),
        pesoMax: toNumber(cotacao.pesoMax ?? cotacao.pesoLimite),
        pesoLimite: toNumber(cotacao.pesoMax || cotacao.pesoLimite),
        excessoKg: toNumber(calculo.componentesBase?.excessoPorKg ?? cotacao.excesso),
        pesoLimiteExcedente: toNumber(calculo.pesoLimiteExcedente ?? calculo.componentesBase?.pesoLimiteExcedente),
        pesoExcedente: toNumber(calculo.excedenteKg ?? calculo.componentesBase?.excedenteKg),
        valorExcedente: toNumber(calculo.valorExcedente),
        valorExcedenteUnitario: toNumber(calculo.componentesBase?.excessoPorKg),
        valorFaixa: toNumber(calculo.componentesBase?.valorFaixa),
        valorFaixaComExcedente: toNumber(calculo.componentesBase?.valorFaixaComExcedente),
        valorFixoCalculado: toNumber(calculo.componentesBase?.valorFixo),
      },
      taxas: calculo.taxas,
    },
  };
}

function statusOrigemAtivoRealizado(status) {
  const normalizado = String(status || 'ATIVA').trim().toUpperCase();
  return normalizado === 'ATIVA' || normalizado === 'ATIVO';
}

export function construirIndiceFretesPorRota(transportadorasBase = [], municipios = []) {
  const transportadoras = transportadorasNaData(transportadorasBase, getDataSimulacao());
  const mapasIbge = montarMapasIbge(municipios);
  const index = new Map();
  const stats = { transportadoras: 0, origens: 0, rotas: 0, rotasComIbge: 0, rotasSemIbge: 0, rotasCepSemIbge: 0, chavesRota: 0 };

  (transportadoras || []).forEach((transportadora) => {
    if (!transportadora?.nome) return;
    if (!statusOrigemAtivoRealizado(transportadora.status)) return;
    stats.transportadoras += 1;
    (transportadora.origens || []).forEach((origem) => {
      if (!statusOrigemAtivoRealizado(origem.status)) return;
      stats.origens += 1;
      const canais = canaisIndiceRealizado(origem.canal || '');
      const origemCidade = splitCidadeUf(origem.cidade || '', '').cidade;
      const origemUfPelaRota = getUfByIbge(origem.rotas?.[0]?.ibgeOrigem || '');
      const ibgeOrigemFallback = resolverIbgeLocal(origemCidade, origemUfPelaRota, '', mapasIbge);

      (origem.rotas || []).forEach((rota) => {
        stats.rotas += 1;
        const ibgeOrigem = resolverIbgeOrigemDaRota(rota, origem, mapasIbge) || ibgeOrigemFallback;
        const ibgeDestino = resolverIbgeDestinoDaRota(rota, mapasIbge);
        if (!ibgeOrigem || !ibgeDestino) {
          stats.rotasSemIbge += 1;
          if (rotaTemCepSemIbge(rota)) stats.rotasCepSemIbge += 1;
          return;
        }
        stats.rotasComIbge += 1;
        canais.forEach((canal) => {
          const key = `${canal}|${ibgeOrigem}-${ibgeDestino}`;
          const list = index.get(key) || [];
          list.push({ transportadora, origem, rota: { ...rota, ibgeOrigem, ibgeDestino } });
          index.set(key, list);
        });
      });
    });
  });

  stats.chavesRota = index.size;
  return { index, stats };
}

// Reagrupa o índice canal|origem-destino por canal|destino, juntando todas as origens (CDs)
// que atendem aquele IBGE de destino. Usado para resimular "qual seria o melhor CD +
// transportadora" quando só se conhece o destino do pedido (ex.: Auditoria E-commerce).
export function construirIndicePorDestino(transportadoras = [], municipios = []) {
  const { index, stats } = construirIndiceFretesPorRota(transportadoras, municipios);
  const porDestino = new Map();
  for (const [key, lista] of index.entries()) {
    const separador = key.lastIndexOf('|');
    const canal = key.slice(0, separador);
    const rotaId = key.slice(separador + 1);
    const ibgeDestino = rotaId.split('-')[1];
    const destKey = `${canal}|${ibgeDestino}`;
    const atual = porDestino.get(destKey) || [];
    atual.push(...lista);
    porDestino.set(destKey, atual);
  }
  return { index: porDestino, stats };
}

function transportadoraMatch(nomeTabela, nomeFiltro, options = {}) {
  const tabela = normalizeKey(nomeTabela);
  const filtros = Array.isArray(nomeFiltro) ? nomeFiltro : [nomeFiltro];
  if (!tabela || !filtros.length) return false;

  return filtros.some((item) => {
    const filtro = normalizeKey(item);
    if (!filtro) return false;

    // Respeita os vínculos CT-e → tabela de fretes, mas permite pequenas diferenças
    // de cadastro como LTDA, TRANSPORTES, pontuação ou abreviações.
    if (options.exato) {
      return tabela === filtro || (tabela.length >= 5 && filtro.includes(tabela)) || (filtro.length >= 5 && tabela.includes(filtro));
    }

    return tabela === filtro || tabela.includes(filtro) || filtro.includes(tabela);
  });
}

export function construirEscopoTransportadoraSimulada({ transportadoras = [], nomeTransportadora = '', municipios = [], canalFiltro = '' }) {
  const mapasIbge = montarMapasIbge(municipios);
  const routeKeys = new Set();
  const rotaIbgeKeys = new Set();
  const canais = new Set();
  const origens = new Set();
  const destinos = new Set();
  let transportadoraEncontrada = '';
  let rotasSemIbge = 0;
  let rotasCepSemIbge = 0;
  let totalRotasCadastradas = 0;

  (transportadoras || []).forEach((transportadora) => {
    if (!transportadoraMatch(transportadora?.nome, nomeTransportadora, { exato: true })) return;
    transportadoraEncontrada = transportadora?.nome || transportadoraEncontrada;

    (transportadora.origens || []).forEach((origem) => {
      // Origem "AMBOS" atende ATACADO e B2C — canaisIndiceRealizado expande.
      const canaisOrigem = canaisIndiceRealizado(origem.canal || '');
      const canalFiltroNormalizado = categoriaCanalRealizado(canalFiltro || '');
      if (canalFiltroNormalizado && !canaisOrigem.includes(canalFiltroNormalizado)) return;

      const origemCidade = splitCidadeUf(origem.cidade || '', '').cidade;
      const origemUfPelaRota = getUfByIbge(origem.rotas?.[0]?.ibgeOrigem || '');
      const ibgeOrigemFallback = resolverIbgeLocal(origemCidade, origemUfPelaRota, '', mapasIbge);

      (origem.rotas || []).forEach((rota) => {
        totalRotasCadastradas += 1;
        const ibgeOrigem = resolverIbgeOrigemDaRota(rota, origem, mapasIbge) || ibgeOrigemFallback;
        const ibgeDestino = resolverIbgeDestinoDaRota(rota, mapasIbge);
        if (!ibgeOrigem || !ibgeDestino) {
          rotasSemIbge += 1;
          if (rotaTemCepSemIbge(rota)) rotasCepSemIbge += 1;
          return;
        }
        const chaveRota = `${ibgeOrigem}-${ibgeDestino}`;
        canaisOrigem.forEach((canal) => {
          routeKeys.add(`${canal}|${chaveRota}`);
          canais.add(canal);
        });
        rotaIbgeKeys.add(chaveRota);
        origens.add(`${origem.cidade || ''}`.trim() || ibgeOrigem);
        destinos.add(String(rota.nomeRota || rota.cidadeDestino || ibgeDestino).trim() || ibgeDestino);
      });
    });
  });

  return {
    transportadora: transportadoraEncontrada,
    routeKeys,
    rotaIbgeKeys,
    canais: [...canais].filter(Boolean).sort(),
    origens: [...origens].filter(Boolean).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    destinos: [...destinos].filter(Boolean).sort((a, b) => a.localeCompare(b, 'pt-BR')),
    totalRotas: routeKeys.size,
    totalRotasCadastradas,
    rotasSemIbge,
    rotasCepSemIbge,
  };
}

function montarDetalhe({ cte, escolhido, lider, substituta, ranking, rankingCalculado }) {
  const valorRealizado = toNumber(cte.valorCte);
  const valorSimulado = toNumber(escolhido.total);
  const reforma = escolhido.reforma || null;
  const valorNF = toNumber(cte.valorNF);
  const impacto = valorRealizado - valorSimulado;
  const economizaria = impacto > 0.009;
  const aumento = impacto < -0.009;
  const ganhaRanking = rankingCalculado ? ranking === 1 : true;
  const referenciaCompetitiva = getReferenciaCompetitiva({ valorRealizado, lider, rankingCalculado });
  const desvioCompetitivo = valorSimulado - referenciaCompetitiva;
  const precisaReduzirValor = desvioCompetitivo > 0.009 ? desvioCompetitivo : 0;
  const precisaReduzirPercentual = percentualReducaoNecessaria(valorSimulado, referenciaCompetitiva);

  // Regra de negócio do realizado local:
  // o sistema só aloca a carga para a transportadora simulada quando ela reduz custo.
  // No modo completo, além de reduzir custo, ela também precisa ser o menor preço entre as tabelas.
  const ganharia = Boolean(economizaria && ganhaRanking);
  const savingPotencial = ganharia ? impacto : 0;
  const valorRealizadoAlocado = ganharia ? valorRealizado : 0;
  const valorSimuladoAlocado = ganharia ? valorSimulado : 0;
  const valorNfAlocado = ganharia ? valorNF : 0;

  let motivoAlocacao = 'Sairia pela transportadora: gera saving vs realizado';
  if (!economizaria && aumento) motivoAlocacao = 'Não sairia: valor simulado fica acima do realizado';
  else if (!economizaria) motivoAlocacao = 'Não sairia: valor simulado empata com o realizado';
  else if (rankingCalculado && !ganhaRanking) motivoAlocacao = 'Não sairia: existe concorrente com menor preço na tabela';

  return {
    id: cte.chaveCte,
    chaveCte: cte.chaveCte,
    numeroCte: cte.numeroCte,
    competencia: cte.competencia || getCompetencia(cte.dataEmissao, ''),
    emissao: cte.dataEmissao,
    transportadoraRealizada: cte.transportadora,
    transportadoraSimulada: escolhido.transportadora,
    origem: cte.cidadeOrigem,
    ufOrigem: cte.ufOrigem,
    cidadeDestino: cte.cidadeDestino,
    ufDestino: cte.ufDestino,
    rota: `${cte.cidadeOrigem}/${cte.ufOrigem || ''} → ${cte.cidadeDestino}/${cte.ufDestino || ''}`,
    rotaNome: escolhido.rotaNome || cte.cidadeDestino,
    chaveRotaIbge: cte.chaveRotaIbge,
    canal: cte.canal,
    peso: cte.peso,
    faixaPeso: escolhido.faixaPeso || escolhido.detalhes?.frete?.faixaPeso || faixaLabel({}, cte.peso),
    pesoMinFaixa: escolhido.pesoMinFaixa || escolhido.detalhes?.frete?.pesoMin || 0,
    pesoMaxFaixa: escolhido.pesoMaxFaixa || escolhido.detalhes?.frete?.pesoMax || 0,
    tipoCalculo: escolhido.tipoCalculo || escolhido.detalhes?.frete?.tipoCalculo || '',
    prazo: escolhido.prazo || 0,
    valorNF,
    valorRealizado,
    valorSimulado,
    referenciaCompetitiva,
    desvioCompetitivo,
    precisaReduzirValor,
    precisaReduzirPercentual,
    impacto,
    economiaVsRealizado: economizaria ? impacto : 0,
    aumentoVsRealizado: aumento ? Math.abs(impacto) : 0,
    savingPotencial,
    valorRealizadoAlocado,
    valorSimuladoAlocado,
    valorNfAlocado,
    resultadoImpacto: economizaria ? 'Reduz custo vs realizado' : (aumento ? 'Fica acima do realizado' : 'Empata com realizado'),
    motivoAlocacao,
    economizaria,
    ranking,
    rankingCalculado,
    ganhaRanking,
    ganharia,
    criterioSelecao: escolhido.criterioSelecao || 'MENOR_PRECO',
    scorePonderado: escolhido.scorePonderado ?? null,
    pesoPrecoScore: escolhido.pesoPrecoScore ?? null,
    pesoPrazoScore: escolhido.pesoPrazoScore ?? null,
    liderTransportadora: lider?.transportadora || '',
    transportadoraSubstituta: substituta?.transportadora || '',
    freteSubstituta: rankingCalculado ? (substituta?.total || 0) : 0,
    percentualRealizado: valorNF > 0 ? (valorRealizado / valorNF) * 100 : 0,
    percentualSimulado: valorNF > 0 ? (valorSimulado / valorNF) * 100 : 0,
    reforma,
    origemValidada: Boolean(escolhido.origemValidada),
    detalhes: escolhido.detalhes,
  };
}

function novoGrupoSimulacao(key, extras = {}) {
  return {
    chave: key || 'Não informado',
    ctes: 0,
    ctesGanharia: 0,
    ctesNaoAlocados: 0,
    valorRealizado: 0,
    valorSimulado: 0,
    valorNF: 0,
    valorRealizadoGanhador: 0,
    valorSimuladoGanhador: 0,
    valorNfGanhador: 0,
    savingPotencial: 0,
    aumentoIgnorado: 0,
    precisaReduzirValor: 0,
    referenciaCompetitiva: 0,
    valorSimuladoNaoAlocado: 0,
    valorRealizadoNaoAlocado: 0,
    valorNfNaoAlocado: 0,
    ctesComAjuste: 0,
    ...extras,
  };
}

function acumularGrupo(grupo, detalhe) {
  grupo.ctes += 1;
  grupo.valorRealizado += toNumber(detalhe.valorRealizado);
  grupo.valorSimulado += toNumber(detalhe.valorSimulado);
  grupo.valorNF += toNumber(detalhe.valorNF);

  if (detalhe.ganharia) {
    grupo.ctesGanharia += 1;
    grupo.valorRealizadoGanhador += toNumber(detalhe.valorRealizadoAlocado);
    grupo.valorSimuladoGanhador += toNumber(detalhe.valorSimuladoAlocado);
    grupo.valorNfGanhador += toNumber(detalhe.valorNfAlocado);
    grupo.savingPotencial += toNumber(detalhe.savingPotencial);
  } else {
    grupo.ctesNaoAlocados += 1;
    grupo.aumentoIgnorado += toNumber(detalhe.aumentoVsRealizado);
    grupo.precisaReduzirValor += toNumber(detalhe.precisaReduzirValor);
    grupo.referenciaCompetitiva += toNumber(detalhe.referenciaCompetitiva);
    grupo.valorSimuladoNaoAlocado += toNumber(detalhe.valorSimulado);
    grupo.valorRealizadoNaoAlocado += toNumber(detalhe.valorRealizado);
    grupo.valorNfNaoAlocado += toNumber(detalhe.valorNF);
    if (toNumber(detalhe.precisaReduzirValor) > 0.009) grupo.ctesComAjuste += 1;
  }
}

function statusFornecedorGrupo(grupo) {
  if (!grupo.ctes) return 'Sem volume';
  if (grupo.ctesGanharia && !grupo.ctesComAjuste) return 'Competitivo';
  if (grupo.ctesGanharia && grupo.ctesComAjuste) return 'Parcial: manter ganhas e ajustar perdidas';
  if (!grupo.ctesGanharia && grupo.ctesComAjuste) return 'Precisa reduzir para ganhar volume';
  return 'Sem oportunidade de alocação';
}

function finalizarGrupo(grupo) {
  const reducaoSugeridaPercentual = grupo.valorSimuladoNaoAlocado > 0
    ? (grupo.precisaReduzirValor / grupo.valorSimuladoNaoAlocado) * 100
    : 0;
  const referenciaMediaNaoAlocada = grupo.ctesNaoAlocados > 0 ? grupo.referenciaCompetitiva / grupo.ctesNaoAlocados : 0;
  const simuladoMedioNaoAlocado = grupo.ctesNaoAlocados > 0 ? grupo.valorSimuladoNaoAlocado / grupo.ctesNaoAlocados : 0;
  const reducaoMediaPorCte = grupo.ctesComAjuste > 0 ? grupo.precisaReduzirValor / grupo.ctesComAjuste : 0;
  const ganhoMedioPorCte = grupo.ctesGanharia > 0 ? grupo.savingPotencial / grupo.ctesGanharia : 0;

  return {
    ...grupo,
    percentualAlocacao: grupo.ctes ? (grupo.ctesGanharia / grupo.ctes) * 100 : 0,
    percentualFreteRealizado: grupo.valorNF > 0 ? (grupo.valorRealizado / grupo.valorNF) * 100 : 0,
    percentualFreteSimulado: grupo.valorNF > 0 ? (grupo.valorSimulado / grupo.valorNF) * 100 : 0,
    percentualFreteGanhador: grupo.valorNfGanhador > 0 ? (grupo.valorSimuladoGanhador / grupo.valorNfGanhador) * 100 : 0,
    percentualFreteNaoAlocado: grupo.valorNfNaoAlocado > 0 ? (grupo.valorSimuladoNaoAlocado / grupo.valorNfNaoAlocado) * 100 : 0,
    reducaoSugeridaPercentual,
    referenciaMediaNaoAlocada,
    simuladoMedioNaoAlocado,
    reducaoMediaPorCte,
    ganhoMedioPorCte,
    ticketMedioRealizado: grupo.ctes ? grupo.valorRealizado / grupo.ctes : 0,
    ticketMedioSimulado: grupo.ctes ? grupo.valorSimulado / grupo.ctes : 0,
    potencialCtesAjuste: grupo.ctesComAjuste,
    potencialVolumeNaoAlocado: grupo.ctesNaoAlocados,
    statusFornecedor: statusFornecedorGrupo(grupo),
  };
}

function gerarAnalisesGerenciais(detalhes = []) {
  const porMesMap = new Map();
  const porRotaMap = new Map();
  const porFaixaMap = new Map();
  const porRotaFaixaMap = new Map();

  detalhes.forEach((detalhe) => {
    const mes = detalhe.competencia || String(detalhe.emissao || '').slice(0, 7) || 'Sem mês';
    const rota = detalhe.rota || `${detalhe.origem} → ${detalhe.cidadeDestino}/${detalhe.ufDestino}`;
    const faixa = detalhe.faixaPeso || faixaLabel({}, detalhe.peso);
    const rotaFaixaKey = `${rota} | ${faixa}`;

    if (!porMesMap.has(mes)) porMesMap.set(mes, novoGrupoSimulacao(mes, { mes }));
    if (!porRotaMap.has(rota)) porRotaMap.set(rota, novoGrupoSimulacao(rota, { rota, origem: detalhe.origem, ufOrigem: detalhe.ufOrigem, destino: detalhe.cidadeDestino, ufDestino: detalhe.ufDestino }));
    if (!porFaixaMap.has(faixa)) porFaixaMap.set(faixa, novoGrupoSimulacao(faixa, { faixaPeso: faixa }));
    if (!porRotaFaixaMap.has(rotaFaixaKey)) porRotaFaixaMap.set(rotaFaixaKey, novoGrupoSimulacao(rotaFaixaKey, { rota, faixaPeso: faixa, origem: detalhe.origem, ufOrigem: detalhe.ufOrigem, destino: detalhe.cidadeDestino, ufDestino: detalhe.ufDestino }));

    acumularGrupo(porMesMap.get(mes), detalhe);
    acumularGrupo(porRotaMap.get(rota), detalhe);
    acumularGrupo(porFaixaMap.get(faixa), detalhe);
    acumularGrupo(porRotaFaixaMap.get(rotaFaixaKey), detalhe);
  });

  const porMes = [...porMesMap.values()].map(finalizarGrupo).sort((a, b) => String(a.mes).localeCompare(String(b.mes)));
  const porRota = [...porRotaMap.values()].map(finalizarGrupo).sort((a, b) => b.savingPotencial - a.savingPotencial || b.ctes - a.ctes);
  const porFaixaPeso = [...porFaixaMap.values()].map(finalizarGrupo).sort((a, b) => b.savingPotencial - a.savingPotencial || b.ctes - a.ctes);
  const porRotaFaixa = [...porRotaFaixaMap.values()].map(finalizarGrupo).sort((a, b) => b.savingPotencial - a.savingPotencial || b.precisaReduzirValor - a.precisaReduzirValor);

  const oportunidadesAjuste = porRotaFaixa
    .filter((item) => item.ctesNaoAlocados > 0 && item.precisaReduzirValor > 0)
    .sort((a, b) => b.precisaReduzirValor - a.precisaReduzirValor || b.ctesNaoAlocados - a.ctesNaoAlocados)
    .slice(0, 200);

  const rotasCompetitivas = porRotaFaixa
    .filter((item) => item.ctesGanharia > 0 && item.savingPotencial > 0)
    .sort((a, b) => b.savingPotencial - a.savingPotencial || b.ctesGanharia - a.ctesGanharia)
    .slice(0, 200);

  const ajustePorFaixa = porFaixaPeso
    .filter((item) => item.ctesComAjuste > 0 && item.precisaReduzirValor > 0)
    .sort((a, b) => b.ctesComAjuste - a.ctesComAjuste || b.precisaReduzirValor - a.precisaReduzirValor);

  const visaoFornecedor = porRotaFaixa
    .filter((item) => item.ctesGanharia > 0 || item.ctesComAjuste > 0)
    .sort((a, b) => {
      const oportunidadeA = (a.savingPotencial || 0) + (a.precisaReduzirValor || 0);
      const oportunidadeB = (b.savingPotencial || 0) + (b.precisaReduzirValor || 0);
      return oportunidadeB - oportunidadeA || b.ctes - a.ctes;
    })
    .slice(0, 300);

  const planoAcaoFornecedor = [
    ...rotasCompetitivas.slice(0, 10).map((item) => ({ ...item, tipoAcao: 'Defender volume', acaoRecomendada: 'Manter tabela competitiva e reforçar capacidade nesta rota/faixa.' })),
    ...oportunidadesAjuste.slice(0, 20).map((item) => ({ ...item, tipoAcao: 'Reduzir para capturar volume', acaoRecomendada: `Reduzir em média ${reducaoSugeridaTexto(item.reducaoSugeridaPercentual)} nesta rota/faixa para ficar competitivo.` })),
  ];

  return { porMes, porRota, porFaixaPeso, porRotaFaixa, oportunidadesAjuste, rotasCompetitivas, ajustePorFaixa, visaoFornecedor, planoAcaoFornecedor };
}

function reducaoSugeridaTexto(percentual = 0) {
  const valor = Number(percentual || 0);
  if (!Number.isFinite(valor) || valor <= 0) return '0,00%';
  return `${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

export async function simularRealizadoLocalRapido({
  realizados = [],
  transportadoras = [],
  municipios = [],
  nomeTransportadora,
  modoSimulacao = 'rapido',
  gradeFrete = {},
  criterioB2c = {},
  onProgress,
}) {
  const modo = modoSimulacao === 'completo' ? 'completo' : 'rapido';
  const rankingCalculado = modo === 'completo';
  const gradeNormalizada = normalizarGradeFrete(gradeFrete);
  const { index, stats } = construirIndiceFretesPorRota(transportadoras, municipios);
  const detalhes = [];
  const foraMalha = [];
  const porUfMap = new Map();
  let impactoLiquido = 0;
  let faturamentoGanhador = 0;
  let economiaGanhador = 0;
  let ctesGanharia = 0;
  let ctesEconomizaria = 0;
  let economiaBruta = 0;
  let aumentoBruto = 0;
  let ctesComSimulacao = 0;
  let valorSimuladoTotal = 0;
  let valorNfSimulado = 0;
  let valorRealizadoGanhador = 0;
  let valorNfGanhador = 0;

  for (let i = 0; i < realizados.length; i += 1) {
    const cte = realizados[i];
    const canalCte = categoriaCanalRealizado(cte.canal);
    const gradeCanal = gradeNormalizada[normalizarCanalGrade(canalCte)] || [];
    const key = `${canalCte}|${cte.chaveRotaIbge}`;
    const candidatos = index.get(key) || [];

    if (!cte.chaveRotaIbge || !candidatos.length) {
      foraMalha.push({ ...cte, motivo: cte.chaveRotaIbge ? 'Rota não encontrada nas tabelas cadastradas' : 'CT-e sem chave IBGE origem-destino' });
    } else {
      const candidatosDaSimulada = candidatos.filter((item) => transportadoraMatch(item.transportadora?.nome, nomeTransportadora, { exato: true }));

      if (!candidatosDaSimulada.length) {
        foraMalha.push({ ...cte, motivo: 'Transportadora simulada não possui tabela nessa rota/canal' });
      } else {
        let escolhido = null;
        let lider = null;
        let ranking = null;

        const calculadosSimulada = candidatosDaSimulada
          .map((item) => calcularItemTabela({ ...item, cte, gradeCanal }))
          .filter(Boolean)
        const calculadosSimuladaOrdenados = ordenarCalculadosPorCriterio(calculadosSimulada, canalCte, criterioB2c);

        escolhido = calculadosSimuladaOrdenados[0] || null;

        let substituta = null;

        if (rankingCalculado && escolhido) {
          const calculadosConcorrentes = [];

          for (const candidato of candidatos) {
            if (transportadoraMatch(candidato.transportadora?.nome, nomeTransportadora, { exato: true })) continue;
            const calculado = calcularItemTabela({ ...candidato, cte, gradeCanal });
            if (!calculado) continue;
            calculadosConcorrentes.push(calculado);
          }

          const concorrentesOrdenados = ordenarCalculadosPorCriterio(calculadosConcorrentes, canalCte, criterioB2c);
          substituta = concorrentesOrdenados[0] || null;
          const rankingCompleto = ordenarCalculadosPorCriterio([...calculadosSimuladaOrdenados, ...concorrentesOrdenados], canalCte, criterioB2c);
          lider = rankingCompleto[0] || escolhido;
          const posicao = rankingCompleto.findIndex((item) =>
            item.transportadora === escolhido.transportadora &&
            toNumber(item.total) === toNumber(escolhido.total) &&
            toNumber(item.prazo) === toNumber(escolhido.prazo)
          );
          ranking = posicao >= 0 ? posicao + 1 : null;
        } else {
          lider = null;
          ranking = null;
        }

        if (!escolhido) {
          foraMalha.push({ ...cte, motivo: 'Sem cotação/faixa de peso válida para a transportadora simulada' });
        } else {
          const detalhe = montarDetalhe({ cte, escolhido, lider, substituta, ranking, rankingCalculado });
          const ganharia = detalhe.ganharia;

          ctesComSimulacao += 1;
          valorSimuladoTotal += escolhido.total;
          valorNfSimulado += toNumber(cte.valorNF);
          impactoLiquido += detalhe.impacto;

          if (detalhe.economizaria) {
            ctesEconomizaria += 1;
            economiaBruta += detalhe.economiaVsRealizado;
          } else {
            aumentoBruto += detalhe.aumentoVsRealizado;
          }

          if (ganharia) {
            ctesGanharia += 1;
            faturamentoGanhador += detalhe.valorSimuladoAlocado;
            valorRealizadoGanhador += detalhe.valorRealizadoAlocado;
            valorNfGanhador += detalhe.valorNfAlocado;
            economiaGanhador += detalhe.savingPotencial;
          }

          detalhes.push(detalhe);

          const ufKey = cte.ufDestino || 'SEM UF';
          const uf = porUfMap.get(ufKey) || {
            uf: ufKey,
            ctes: 0,
            ganharia: 0,
            economizaria: 0,
            valorRealizado: 0,
            valorSimulado: 0,
            economia: 0,
            economiaBruta: 0,
            aumentoBruto: 0,
            valorRealizadoGanhador: 0,
            valorSimuladoGanhador: 0,
            valorNfGanhador: 0,
            savingPotencial: 0,
          };
          uf.ctes += 1;
          if (ganharia) {
            uf.ganharia += 1;
            uf.valorRealizadoGanhador += detalhe.valorRealizadoAlocado;
            uf.valorSimuladoGanhador += detalhe.valorSimuladoAlocado;
            uf.valorNfGanhador += detalhe.valorNfAlocado;
            uf.savingPotencial += detalhe.savingPotencial;
          }
          if (detalhe.economizaria) {
            uf.economizaria += 1;
            uf.economiaBruta += detalhe.economiaVsRealizado;
          } else {
            uf.aumentoBruto += detalhe.aumentoVsRealizado;
          }
          uf.valorRealizado += toNumber(cte.valorCte);
          uf.valorSimulado += escolhido.total;
          uf.economia += detalhe.impacto;
          porUfMap.set(ufKey, uf);
        }
      }
    }

    const step = modo === 'rapido' ? 500 : 100;
    if (i % step === 0) {
      onProgress?.({ atual: i + 1, total: realizados.length, etapa: modo === 'rapido' ? 'Calculando impacto rápido' : 'Calculando ranking completo' });
      await sleepFrame();
    }
  }

  onProgress?.({ atual: realizados.length, total: realizados.length, etapa: 'Finalizando simulação local' });

  const porUf = [...porUfMap.values()].map((item) => ({
    ...item,
    aderencia: item.ctes ? (item.ganharia / item.ctes) * 100 : 0,
    percentualEconomizaria: item.ctes ? (item.economizaria / item.ctes) * 100 : 0,
    percentualFreteGanhador: item.valorNfGanhador > 0 ? (item.valorSimuladoGanhador / item.valorNfGanhador) * 100 : 0,
  })).sort((a, b) => b.ctes - a.ctes || a.uf.localeCompare(b.uf));

  const detalhesOrdenados = detalhes.sort((a, b) => {
    if (a.ganharia !== b.ganharia) return a.ganharia ? -1 : 1;
    if (rankingCalculado) return (a.ranking || 9999) - (b.ranking || 9999) || (b.savingPotencial || 0) - (a.savingPotencial || 0) || b.impacto - a.impacto;
    return (b.savingPotencial || 0) - (a.savingPotencial || 0) || b.impacto - a.impacto;
  });

  const analises = gerarAnalisesGerenciais(detalhesOrdenados);

  return {
    resumo: {
      modo,
      rankingCalculado,
      ctesComSimulacao,
      ctesGanharia,
      ctesEconomizaria,
      percentualEconomizaria: ctesComSimulacao ? (ctesEconomizaria / ctesComSimulacao) * 100 : 0,
      economiaBruta,
      aumentoBruto,
      aumentoIgnorado: aumentoBruto,
      aderencia: ctesComSimulacao ? (ctesGanharia / ctesComSimulacao) * 100 : 0,
      faturamentoGanhador,
      valorRealizadoGanhador,
      valorNfGanhador,
      economiaGanhador,
      savingPotencial: economiaGanhador,
      ctesNaoAlocados: Math.max(0, ctesComSimulacao - ctesGanharia),
      impactoLiquido,
      impactoSeCarregasseTudo: impactoLiquido,
      percentualSimulado: valorNfSimulado > 0 ? (valorSimuladoTotal / valorNfSimulado) * 100 : 0,
      percentualFreteGanhador: valorNfGanhador > 0 ? (faturamentoGanhador / valorNfGanhador) * 100 : 0,
      ctesForaMalha: foraMalha.length,
      porUf,
      indexStats: stats,
    },
    detalhes: detalhesOrdenados,
    analises,
    foraMalha,
  };
}
