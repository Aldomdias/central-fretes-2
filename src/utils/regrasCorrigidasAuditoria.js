// Regras corrigidas da auditoria de CT-e (dez/2026). Funcoes puras, sem acesso a banco:
// o motor (auditoriaCteProcessamentoService / calculoFrete) e a validacao automatica
// de devolutivas usam as MESMAS regras, entao a auditoria normal nao reintroduz o erro.

export const TOLERANCIA_VALIDACAO_AUTOMATICA = 0.05;

// CDs da Cantu: destino de coleta reversa.
export const CDS_CANTU = ['ITUPEVA', 'ITAJAI', 'BARUERI'];

// Sub-canais (canal_original, coluna "Canal de Vendas" do Verum) que sao venda
// e-commerce / marketplace e portanto usam a tabela B2C.
const PADROES_MARKETPLACE = [
  'MERCADO LIVRE', 'MERCADOLIVRE', 'SHOPEE', 'MAGAZINE LUIZA', 'MAGALU', 'CARREFOUR',
  'AMAZON', 'VIA VAREJO', 'CASAS BAHIA', 'PONTO FRIO', 'CANTU PNEUS', 'B2C',
  'MARKETPLACE', 'ECOMMERCE', 'E-COMMERCE', 'E COMMERCE',
];

export function normalizarTextoRegra(valor) {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

const campo = (cte = {}, chaves = []) => {
  for (const chave of chaves) {
    const valor = cte?.[chave];
    if (valor !== undefined && valor !== null && String(valor).trim() !== '') return valor;
  }
  return '';
};

const numero = (valor) => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

const digitos = (valor, tamanho = 7) => String(valor ?? '').replace(/\D/g, '').slice(0, tamanho);

// ---- Regra 1: canal por canal_original (marketplace / e-commerce => B2C) ----
export function canalOriginalEhMarketplace(canalOriginal) {
  const texto = normalizarTextoRegra(canalOriginal);
  if (!texto) return false;
  return PADROES_MARKETPLACE.some((padrao) => {
    const p = normalizarTextoRegra(padrao);
    // "B2C" sozinho tem que ser palavra inteira (nao casar "B2C" dentro de outro codigo).
    return p === 'B2C' ? texto.split(' ').includes('B2C') : texto.includes(p);
  });
}

// Esta regra vem ANTES do canal padrao da transportadora (canal_transportadora_parametrizacoes).
// Nao sobrescreve INTERCOMPANY, REVERSA nem LOTACAO: esses canais tem tabela/fluxo proprios.
export function aplicarCanalMarketplace(cte = {}) {
  if (!cte || cte.__canalMarketplaceAplicado) return cte;
  const canalOriginal = cte.canal_original ?? cte.canalOriginal;
  if (!canalOriginalEhMarketplace(canalOriginal)) return cte;
  const canalAtual = normalizarTextoRegra(cte.canal);
  if (/INTERCOMPANY|REVERSA|LOTACAO/.test(canalAtual)) return cte;
  if (canalAtual === 'B2C') return cte;
  return {
    ...cte,
    canal: 'B2C',
    __canalMarketplaceAplicado: true,
    __canalAntesDaRegraMarketplace: cte.canal || '',
  };
}

export function descreverCanalMarketplace(cte = {}) {
  const origem = cte.__canalAntesDaRegraMarketplace;
  if (!cte.__canalMarketplaceAplicado) return '';
  const sub = String(cte.canal_original ?? cte.canalOriginal ?? '').trim();
  return `Canal corrigido para B2C (${sub || 'marketplace'})${origem ? `; estava ${origem}` : ''}`;
}

// ---- Regra 2: coleta reversa para CD da Cantu ----
// Destino e um CD (Itupeva, Itajai, Barueri) e a origem e outra cidade: a rota e
// a da cidade de coleta (IBGE de origem do CT-e), nao a do CD de destino.
export function ehColetaReversaCantu(cte = {}) {
  const destino = normalizarTextoRegra(campo(cte, ['cidade_destino', 'cidadeDestino', 'destino']));
  const origem = normalizarTextoRegra(campo(cte, ['cidade_origem', 'cidadeOrigem', 'origem']));
  if (!destino || !origem || destino === origem) return false;
  if (!CDS_CANTU.includes(destino)) return false;
  // Origem tambem sendo CD = transferencia entre CDs, nao coleta.
  return !CDS_CANTU.includes(origem);
}

// ---- Regra 3: TDA no nome da rota ("UNICO - TDA 30" => R$ 30,00) ----
export function tdaDoNomeRota(nomeRota) {
  const match = String(nomeRota ?? '').match(/\bTDA\s*[-:]?\s*(\d+(?:[.,]\d+)?)/i);
  if (!match) return 0;
  const valor = Number(match[1].replace(',', '.'));
  return Number.isFinite(valor) && valor > 0 ? valor : 0;
}

// Completa a taxa de destino com a TDA do nome da rota, SO quando a taxa especial
// nao trouxe TDA (taxas_especiais continua mandando quando existe).
export function taxaDestinoComTdaDaRota(taxaDestino = {}, rota = {}) {
  const base = taxaDestino || {};
  if (numero(base.tda) > 0) return base;
  const tda = tdaDoNomeRota(rota?.nomeRota ?? rota?.rota ?? rota?.nome_rota ?? '');
  if (!(tda > 0)) return base;
  return { ...base, tda, tdaOrigem: 'nome_rota' };
}

// ---- Regra 4: mesmo municipio => sem ICMS interno de 18% ----
export function mesmoMunicipioPorIbge(ibgeA, ibgeB) {
  const a = digitos(ibgeA);
  const b = digitos(ibgeB);
  return a.length === 7 && a === b;
}

const CHAVES_ALIQUOTA_GENERALIDADE = [
  'aliquotaIcms', 'aliquota_icms', 'icmsPercentual', 'icms_percentual', 'icms', 'aliquotaIcmsTabela',
];

// Aliquota da generalidade da tabela; 12% quando a tabela nao informa.
export function aliquotaIcmsMesmoMunicipio(generalidades = {}) {
  for (const chave of CHAVES_ALIQUOTA_GENERALIDADE) {
    const valor = numero(generalidades?.[chave]);
    if (valor > 0 && valor < 100) return valor;
  }
  return 12;
}

// Aplica a regra sobre o resultado ja resolvido (matriz/legislacao). Excecao
// cadastrada por transportadora/cidade/canal continua valendo.
export function icmsMesmoMunicipio(icmsInfo = {}, { ibgeOrigem, ibgeDestino, generalidades } = {}) {
  if (!mesmoMunicipioPorIbge(ibgeOrigem, ibgeDestino)) return icmsInfo;
  if (icmsInfo?.origem === 'manual' || icmsInfo?.origem === 'excecao_icms_transportadora') return icmsInfo;
  return {
    ...icmsInfo,
    aliquota: aliquotaIcmsMesmoMunicipio(generalidades),
    origem: 'mesmo_municipio_generalidade',
  };
}

// ---- Regra 5: CT-e complementar (peso zero e valor de NF zero) ----
export function cteComplementarSemPeso(cte = {}) {
  const peso = ['peso_declarado', 'pesoDeclarado', 'peso', 'peso_cubado', 'pesoCubado']
    .reduce((soma, chave) => soma + numero(cte?.[chave]), 0);
  const valorNf = numero(campo(cte, ['valor_nf', 'valorNF', 'nf_venda', 'valor_nota']));
  return peso === 0 && valorNf === 0;
}

export const OBSERVACAO_CTE_COMPLEMENTAR = 'CT-e complementar – depende de aprovação';
