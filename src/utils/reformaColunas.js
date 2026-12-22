// Colunas da reforma na auditoria (tela e exportacao). Vazias quando a regra nao se aplica ao CT-e.
import { TIPOS_PRECIFICACAO } from './reformaTributaria.js';

export function detalhesDoRegistro(registro) {
  const d = registro?.detalhes_calculo;
  if (!d) return {};
  if (typeof d === 'object') return d;
  try { return JSON.parse(d); } catch { return {}; }
}

export function reformaDoRegistro(registro) {
  const reforma = detalhesDoRegistro(registro).reforma;
  return reforma?.regra_aplicada ? reforma : null;
}

const n2 = (v) => (v === null || v === undefined || v === '' ? '' : Math.round(Number(v) * 100) / 100);
const ORIGENS = { tabela: 'Tabela', transportadora: 'Transportadora', global: 'Global' };

export const TITULOS_COLUNAS_REFORMA = [
  'Tipo tabela', 'Redução aplicada', 'Fator', 'Origem config', 'Tarifa antes da reforma', 'Tarifa depois da reforma',
  'Frete tabela (original)', 'Frete líquido reforma', 'CBS/IBS calculado', 'CBS/IBS destacado no CT-e',
  'ICMS calculado', 'Frete bruto calculado', 'Valor cobrado', 'Divergência reforma (R$)', 'Divergência reforma (%)',
];

export function colunasReforma(registro, destacado) {
  const m = reformaDoRegistro(registro);
  if (!m) return Object.fromEntries(TITULOS_COLUNAS_REFORMA.map((t) => [t, '']));
  const cobrado = Number(registro.valor_cte || 0);
  const diferenca = cobrado - m.frete_bruto;
  return {
    'Tipo tabela': TIPOS_PRECIFICACAO[m.tipo_tabela],
    'Redução aplicada': m.reducao_aplicada ? 'S' : 'N',
    Fator: Math.round(m.fator * 1e6) / 1e6,
    'Origem config': ORIGENS[m.origem_config] || m.origem_config,
    'Tarifa antes da reforma': n2(m.total_sem_reforma),
    'Tarifa depois da reforma': n2(m.frete_bruto),
    'Frete tabela (original)': n2(m.frete_tabela),
    'Frete líquido reforma': n2(m.frete_liquido),
    'CBS/IBS calculado': n2(m.cbs_ibs),
    'CBS/IBS destacado no CT-e': n2(destacado),
    'ICMS calculado': n2(m.icms),
    'Frete bruto calculado': n2(m.frete_bruto),
    'Valor cobrado': n2(cobrado),
    'Divergência reforma (R$)': n2(diferenca),
    'Divergência reforma (%)': m.frete_bruto > 0 ? n2((diferenca / m.frete_bruto) * 100) : '',
  };
}

// CBS e IBS destacados na descricao do calculo. Pares [rotulo, valor]; vazio se a reforma nao foi aplicada.
export function linhasCbsIbs(m) {
  if (!m?.regra_aplicada) return [];
  const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const pct = (v) => `${Number(v || 0).toLocaleString('pt-BR')}%`;
  return [
    [m.reducao_aplicada ? 'Frete sem PIS/Cofins' : 'Frete sem impostos', brl(m.frete_liquido)],
    [`CBS (${pct(m.cbs_pct)})`, brl(m.frete_liquido * (Number(m.cbs_pct || 0) / 100))],
    [`IBS (${pct(m.ibs_pct)})`, brl(m.frete_liquido * (Number(m.ibs_pct || 0) / 100))],
  ];
}
