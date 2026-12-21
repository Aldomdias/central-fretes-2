import { normalizarDocumentoTde, normalizarRegrasTde } from '../utils/tde.js';
import { calcularFreteReforma } from '../utils/reformaTributaria.js';

function toNumber(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;

  let text = String(value)
    .replace(/R\$/gi, '')
    .replace(/%/g, '')
    .replace(/\s/g, '')
    .trim();

  if (!text) return 0;

  const negative = /^-/.test(text) || /^\(.*\)$/.test(text);
  text = text.replace(/[()]/g, '').replace(/^-/, '');

  const hasComma = text.includes(',');
  const hasDot = text.includes('.');

  if (hasComma && hasDot) {
    text = text.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    text = text.replace(',', '.');
  } else if (hasDot) {
    const parts = text.split('.');
    const looksThousands =
      parts.length > 1 &&
      parts.slice(1).every((part) => part.length === 3) &&
      parts[0].length <= 3;

    if (looksThousands) text = text.replace(/\./g, '');
  }

  const clean = text.replace(/[^0-9.]/g, '');
  if (!clean) return 0;
  const parsed = Number(`${negative ? '-' : ''}${clean}`);
  return Number.isFinite(parsed) ? parsed : 0;
}

// Peso de faixa (pesoMin/pesoMax/excessoKg) segue convenção decimal fixa:
// "50.001" sempre significa 50,001 kg (limite logo acima da faixa anterior),
// nunca "cinquenta mil e um". Usar o toNumber() genérico aqui é perigoso: sua
// heurística de milhar (pensada para R$/NF tipo "1.500") interpretaria
// "50.001" como 50001 e o excedente parava de bater (limite viraria 50.001 kg
// em vez de 50 kg, e um CT-e de poucas centenas de kg nunca ultrapassaria).
function toNumeroPesoFaixa(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;

  let text = String(value).replace(/\s/g, '').trim();
  if (!text) return 0;

  const negative = /^-/.test(text);
  text = text.replace(/^-/, '');

  if (text.includes(',')) {
    text = text.replace(/\./g, '').replace(',', '.');
  }

  const clean = text.replace(/[^0-9.]/g, '');
  if (!clean) return 0;
  const parsed = Number(`${negative ? '-' : ''}${clean}`);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toPercent(value) {
  return toNumber(value) / 100;
}

function calcularPedagioFracao100Kg(pesoKg, valorPorFracao) {
  const peso = toNumber(pesoKg);
  const pedagioUnitario = toNumber(valorPorFracao);

  if (peso <= 0 || pedagioUnitario <= 0) return 0;

  // Regra operacional: pedágio é cobrado por fração iniciada de 100 kg.
  // Exemplos com R$ 7,50 por fração: 1 kg = R$ 7,50; 85 kg = R$ 7,50; 101 kg = R$ 15,00.
  return Math.ceil(peso / 100) * pedagioUnitario;
}

function calcularValorPorPeso(pesoKg, valorPorFracao, pesoBase) {
  const peso = toNumber(pesoKg);
  const valor = toNumber(valorPorFracao);
  const base = toNumber(pesoBase);
  if (peso <= 0 || valor <= 0 || base <= 0) return 0;
  return Math.ceil(peso / base) * valor;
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

function deveAplicarIcms(generalidades = {}) {
  return toBooleanFlag(
    generalidades.incideIcms ??
    generalidades.incide_icms ??
    generalidades.icms ??
    generalidades.aplicaIcms ??
    generalidades.aplica_icms
  );
}

function calcularIcmsPorDentro(subtotal, aliquotaPercentual) {
  const base = toNumber(subtotal);
  const aliquota = toPercent(aliquotaPercentual);
  if (base <= 0 || aliquota <= 0 || aliquota >= 1) return 0;
  return (base / (1 - aliquota)) - base;
}

function calcularTde(generalidades = {}, documentoDestinatario = '') {
  const documento = normalizarDocumentoTde(documentoDestinatario);
  if (!documento) return 0;
  const regra = normalizarRegrasTde(generalidades.tdeCnpjs, generalidades.tde)
    .find((item) => item.cnpj === documento);
  return regra ? toNumber(regra.valor) : 0;
}

export function resolverTaxas({ generalidades = {}, taxaDestino = {}, valorNf = 0, pesoKg = 0, documentoDestinatario = '' }) {
  // Campos de taxaDestino vêm de linhas importadas por IBGE, sempre gravadas com
  // 0 (nunca null/undefined) quando não preenchidas. Por isso 0 aqui significa
  // "não configurado neste destino", não "zerado propositalmente" — cai para a
  // generalidade da tabela. Só um valor > 0 no destino prevalece sobre ela.
  const adValPercentual = toNumber(taxaDestino.adVal) > 0 ? taxaDestino.adVal : (generalidades.adValorem ?? 0);
  const adValMinimo = toNumber(taxaDestino.adValMinimo) > 0 ? taxaDestino.adValMinimo : (generalidades.adValoremMinimo ?? 0);
  const grisPercentual = toNumber(taxaDestino.gris) > 0 ? taxaDestino.gris : (generalidades.gris ?? 0);
  const grisMinimo = toNumber(taxaDestino.grisMinimo) > 0 ? taxaDestino.grisMinimo : (generalidades.grisMinimo ?? 0);

  const adValorem = Math.max(toNumber(valorNf) * toPercent(adValPercentual), toNumber(adValMinimo));
  const gris = Math.max(toNumber(valorNf) * toPercent(grisPercentual), toNumber(grisMinimo));
  const pedagio = calcularPedagioFracao100Kg(pesoKg, generalidades.pedagio);

  const taxasExtras = Array.isArray(taxaDestino.taxasExtras) ? taxaDestino.taxasExtras : [];
  let taxaExtra = 0;
  const taxasExtrasDetalhes = taxasExtras.map((te) => {
    const pct = toNumber(te.pct);
    const valor = toNumber(te.valor);
    const min = toNumber(te.min);
    const valorPorPeso = toNumber(te.valorPorPeso ?? te.valor_por_peso);
    const pesoBase = toNumber(te.pesoBase ?? te.peso_base ?? te.baseKg ?? te.base_kg);
    const valorKg = toNumber(te.valorKg ?? te.valor_kg);
    const franquiaKg = toNumber(te.franquiaKg ?? te.franquia_kg);
    let v = 0;
    let valorPercentual = 0;
    let valorFixo = 0;
    let valorPeso = 0;
    let valorPorKgTaxa = 0;
    if (pct > 0) {
      valorPercentual = Math.max(toNumber(valorNf) * toPercent(pct), min);
      v += valorPercentual;
    }
    // Taxa por kg com franquia (ex.: coleta/entrega Rodocap): até a franquia
    // cobra só o mínimo; acima dela, o maior entre mínimo e peso x R$/kg.
    // Sem franquia: maior entre mínimo e peso x R$/kg desde o 1º kg.
    // O mínimo pertence ao % NF quando ele existe; senão, a esta regra.
    if (valorKg > 0) {
      const minimoKg = pct > 0 ? 0 : min;
      const peso = toNumber(pesoKg);
      valorPorKgTaxa = franquiaKg > 0 && peso <= franquiaKg
        ? minimoKg
        : Math.max(minimoKg, peso * valorKg);
      v += valorPorKgTaxa;
    }
    if (valor > 0) {
      valorFixo = valor;
      v += valorFixo;
    }
    if (valorPorPeso > 0 && pesoBase > 0) {
      valorPeso = calcularValorPorPeso(pesoKg, valorPorPeso, pesoBase);
      v += valorPeso;
    }
    taxaExtra += v;
    return { nome: te.nome || '', valor: v, pct, min, valorFixo, valorPorPeso, pesoBase, valorPeso, valorPercentual, valorKg, franquiaKg, valorPorKgTaxa };
  });

  return {
    adValorem,
    gris,
    pedagio,
    tas: toNumber(generalidades.tas),
    ctrc: toNumber(generalidades.ctrc),
    tda: toNumber(taxaDestino.tda),
    tde: calcularTde(generalidades, documentoDestinatario),
    tdr: 0,
    trt: toNumber(taxaDestino.trt),
    suframa: toNumber(taxaDestino.suframa),
    outras: toNumber(taxaDestino.outras),
    taxaExtra,
    taxasExtrasDetalhes,
  };
}

function resolverMinimoFrete({ rota = {}, cotacao = {}, generalidades = {} }) {
  const minimoRota = toNumber(rota.valorMinimoFrete);
  const minimoCotacao = toNumber(
    cotacao.freteMinimo ??
    cotacao.frete_minimo ??
    cotacao.valorMinimoFrete ??
    cotacao.minimo
  );
  const minimoGeneralidade = toNumber(
    generalidades.freteMinimo ??
    generalidades.frete_minimo ??
    generalidades.minimo
  );

  return {
    minimoRota,
    minimoCotacao,
    minimoGeneralidade,
    minimoAplicavel: Math.max(minimoRota, minimoCotacao, minimoGeneralidade),
  };
}

function escolherComponenteBase(componentes = {}) {
  const pares = Object.entries(componentes)
    .map(([nome, valor]) => [nome, toNumber(valor)])
    .filter(([, valor]) => Number.isFinite(valor));

  return pares.reduce(
    (melhor, [nome, valor]) => (valor > melhor.valor ? { nome, valor } : melhor),
    { nome: '', valor: 0 }
  );
}

function normalizarLimiteExcedentePorPesoMinimo(pesoMin = 0) {
  const minimo = toNumeroPesoFaixa(pesoMin);
  if (minimo <= 0) return 0;

  // Nas tabelas por faixa, a faixa final costuma vir como 300.001 até 999999999.
  // O excedente, operacionalmente, começa acima de 300 kg. Por isso usamos floor
  // quando o início da faixa é decimal.
  return Number.isInteger(minimo) ? minimo : Math.floor(minimo);
}

function resolverRegraExcedente({ cotacao = {}, pesoMin = 0, pesoLimite = 0, faixaAberta = false }) {
  const limiteInformado = toNumeroPesoFaixa(
    cotacao.excessoPeso ??
    cotacao.excesso_kg ??
    cotacao.pesoLimiteExcedente ??
    cotacao.limiteExcedente ??
    0
  );

  const valorInformado = toNumber(
    cotacao.excesso ??
    cotacao.valorExcedente ??
    cotacao.valor_excedente ??
    0
  );

  const limitePadraoFaixaAberta = normalizarLimiteExcedentePorPesoMinimo(pesoMin);

  // Existem dois formatos na base:
  // 1) formato correto: excesso_kg = limite, valor_excedente = R$/kg;
  // 2) formato importado de algumas tabelas: excesso_kg veio como R$/kg e valor_excedente veio zerado.
  //    Ex.: faixa 300.001 até 999999999, excesso_kg = 1,04. Nesse caso o limite correto é 300 kg
  //    e o valor do excedente é 1,04 por kg.
  const excessoKgPareceValorUnitario =
    faixaAberta &&
    valorInformado <= 0 &&
    limiteInformado > 0 &&
    limitePadraoFaixaAberta > 0 &&
    limiteInformado < limitePadraoFaixaAberta;

  if (excessoKgPareceValorUnitario) {
    return {
      pesoLimiteExcedente: limitePadraoFaixaAberta,
      excessoPorKg: limiteInformado,
      origemRegraExcedente: 'excesso_kg_como_valor_unitario',
    };
  }

  if (valorInformado > 0) {
    return {
      pesoLimiteExcedente:
        limiteInformado > 0
          ? limiteInformado
          : faixaAberta && limitePadraoFaixaAberta > 0
            ? limitePadraoFaixaAberta
            // Faixa aberta (0 → ~infinito) com R$/kg e sem limiar de excedente:
            // é o modelo "Maior valor" (R$/kg base), o excedente incide desde o
            // pesoMin (0). Sem isso o limite virava pesoLimite (~99.999.999) e o
            // R$/kg nunca era cobrado.
            : faixaAberta
              ? toNumber(pesoMin)
              : pesoLimite,
      excessoPorKg: valorInformado,
      origemRegraExcedente: 'valor_excedente',
    };
  }

  return {
    pesoLimiteExcedente:
      limiteInformado > 0
        ? limiteInformado
        : faixaAberta && limitePadraoFaixaAberta > 0
          ? limitePadraoFaixaAberta
          : pesoLimite,
    excessoPorKg: 0,
    origemRegraExcedente: 'sem_excedente',
  };
}

// Camada da Reforma Tributaria: unico ponto em que ela entra no calculo (todas as telas passam aqui).
// `subtotal` continua sendo o frete pela tabela; com a regra ativa, `total` vira o bruto com CBS/IBS.
function aplicarReforma(resultado, generalidades) {
  const reforma = generalidades.reforma;
  if (!reforma) return resultado;
  const memoria = calcularFreteReforma({
    freteTabela: resultado.subtotal,
    config: reforma.config,
    contexto: reforma.contexto,
    dataReferencia: reforma.dataReferencia,
    aliquotaIcms: deveAplicarIcms(generalidades) ? generalidades.aliquotaIcms : 0,
  });
  memoria.total_sem_reforma = resultado.total;
  if (!memoria.regra_aplicada) return { ...resultado, reforma: memoria };
  return { ...resultado, icms: memoria.icms, total: memoria.frete_bruto, reforma: memoria };
}

export function calcularFretePercentual({ rota = {}, cotacao = {}, generalidades = {}, taxaDestino = {}, pesoKg = 0, valorNf = 0, documentoDestinatario = '' }) {
  const peso = toNumber(pesoKg);
  const nf = toNumber(valorNf);
  const { minimoRota, minimoCotacao, minimoGeneralidade, minimoAplicavel } = resolverMinimoFrete({ rota, cotacao, generalidades });
  const valorKg = toNumber(cotacao.rsKg || cotacao.excesso || cotacao.excessoPeso) * peso;
  const valorPercentual = nf * toPercent(cotacao.percentual || cotacao.fretePercentual);
  const composicaoFrete = String(
    cotacao.composicaoFrete || cotacao.composicao_frete ||
    generalidades.composicaoFrete || generalidades.composicao_frete || ''
  ).trim().toUpperCase();
  const somaPesoPercentual = composicaoFrete === 'PESO_MAIS_PERCENTUAL';
  const componenteBase = somaPesoPercentual
    ? escolherComponenteBase({ pesoMaisPercentual: valorKg + valorPercentual, freteMinimo: minimoAplicavel })
    : escolherComponenteBase({ kgGarantia: valorKg, fretePercentual: valorPercentual, freteMinimo: minimoAplicavel });
  const valorBase = componenteBase.valor;
  const taxas = resolverTaxas({ generalidades, taxaDestino, valorNf: nf, pesoKg: peso, documentoDestinatario });
  const subtotalSemEmergencial = valorBase + taxas.adValorem + taxas.gris + taxas.pedagio + taxas.tas + taxas.ctrc + taxas.tda + taxas.tde + taxas.trt + taxas.suframa + taxas.outras + taxas.taxaExtra;
  const taxaEmergencialPct = toPercent(generalidades.taxaEmergencial ?? 0);
  const valorEmergencial = subtotalSemEmergencial * taxaEmergencialPct;
  const subtotal = subtotalSemEmergencial + valorEmergencial;
  const icms = deveAplicarIcms(generalidades) ? calcularIcmsPorDentro(subtotal, generalidades.aliquotaIcms) : 0;

  return aplicarReforma({
    tipoCalculo: 'PERCENTUAL',
    valorBase,
    subtotal,
    subtotalSemEmergencial,
    taxaEmergencialPct: taxaEmergencialPct * 100,
    valorEmergencial,
    icms,
    total: subtotal + icms,
    regraCalculo: somaPesoPercentual ? 'PESO_MAIS_PERCENTUAL_OU_MINIMO' : 'MAIOR_VALOR',
    componenteBase: componenteBase.nome,
    componentesBase: {
      valorKg,
      valorPercentual,
      valorPesoMaisPercentual: valorKg + valorPercentual,
      composicaoFrete: somaPesoPercentual ? 'PESO_MAIS_PERCENTUAL' : 'MAIOR_VALOR',
      valorFixo: 0,
      minimoRota,
      minimoCotacao,
      minimoGeneralidade,
      minimoAplicavel,
    },
    taxas,
  }, generalidades);
}

export function calcularFreteFaixaPeso({ rota = {}, cotacao = {}, generalidades = {}, taxaDestino = {}, pesoKg = 0, valorNf = 0, documentoDestinatario = '' }) {
  const peso = toNumber(pesoKg);
  const nf = toNumber(valorNf);

  const pesoLimite = toNumeroPesoFaixa(cotacao.pesoMax || cotacao.pesoLimite);
  const pesoMin = toNumeroPesoFaixa(cotacao.pesoMin || cotacao.pesoInicial || cotacao.peso_inicial);
  const faixaAberta = pesoLimite >= 999998 || pesoLimite === 0;

  const {
    pesoLimiteExcedente,
    excessoPorKg,
    origemRegraExcedente,
  } = resolverRegraExcedente({ cotacao, pesoMin, pesoLimite, faixaAberta });

  const valorFaixa = toNumber(cotacao.valorFixo || cotacao.taxaAplicada);
  const valorPercentual = nf * toPercent(cotacao.percentual || cotacao.fretePercentual);
  // pesoLimiteExcedente pode ser 0 (R$/kg base aplicado desde o peso 0). O
  // Math.max já zera quando o peso não passa do limiar, então não exigimos > 0.
  const excedenteKg = excessoPorKg > 0
    ? Math.max(0, peso - pesoLimiteExcedente)
    : 0;
  const valorExcedente = excedenteKg * excessoPorKg;

  const { minimoRota, minimoCotacao, minimoGeneralidade, minimoAplicavel } = resolverMinimoFrete({ rota, cotacao, generalidades });
  const valorFaixaComExcedente = valorFaixa + valorExcedente + valorPercentual;
  // Regra de cálculo orientada pela TAXA de faixa (valor fixo), conforme a
  // métrica de negócio (igual à Verum):
  // - COM taxa de faixa (valorFaixa > 0) => "Sem regra": SOMA todos os valores,
  //   inclusive o frete mínimo: taxa + percentual + excedente + mínimo.
  // - SEM taxa de faixa (valorFaixa = 0) => "Maior valor": usa o MAIOR entre
  //   taxa, percentual, excedente e o frete mínimo (que age como piso natural).
  const ehSemRegra = valorFaixa > 0;
  const valorBase = ehSemRegra
    ? valorFaixaComExcedente + minimoAplicavel
    : Math.max(valorFaixa, valorPercentual, valorExcedente, minimoAplicavel);

  const taxas = resolverTaxas({ generalidades, taxaDestino, valorNf: nf, pesoKg: peso, documentoDestinatario });
  const subtotalSemEmergencial = valorBase + taxas.adValorem + taxas.gris + taxas.pedagio + taxas.tas + taxas.ctrc + taxas.tda + taxas.tde + taxas.trt + taxas.suframa + taxas.outras + taxas.taxaExtra;
  const taxaEmergencialPct = toPercent(generalidades.taxaEmergencial ?? 0);
  const valorEmergencial = subtotalSemEmergencial * taxaEmergencialPct;
  const subtotal = subtotalSemEmergencial + valorEmergencial;
  const icms = deveAplicarIcms(generalidades) ? calcularIcmsPorDentro(subtotal, generalidades.aliquotaIcms) : 0;

  return aplicarReforma({
    tipoCalculo: 'FAIXA_DE_PESO',
    valorBase,
    subtotal,
    subtotalSemEmergencial,
    taxaEmergencialPct: taxaEmergencialPct * 100,
    valorEmergencial,
    icms,
    total: subtotal + icms,
    valorExcedente,
    pesoLimiteExcedente,
    excedenteKg,
    regraCalculo: ehSemRegra ? 'SEM_REGRA' : 'MAIOR_VALOR',
    componenteBase: ehSemRegra ? 'semRegra' : 'maiorValor',
    componentesBase: {
      valorFaixa,
      valorExcedente,
      valorFaixaComExcedente,
      valorPercentual,
      valorKg: 0,
      minimoRota,
      minimoCotacao,
      minimoGeneralidade,
      minimoAplicavel,
      excessoPorKg,
      pesoLimiteExcedente,
      excedenteKg,
      origemRegraExcedente,
    },
    taxas,
  }, generalidades);
}
