import { linhasCbsIbs } from '../../utils/reformaColunas.js';
import React from 'react';
import { getContextoReforma, getDataSimulacao, setDataSimulacao } from '../../utils/reformaTributaria.js';

const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function memoriaReforma(m) {
  if (!m) return '';
  return [
    `Data de referência: ${m.data_referencia}`,
    `Frete pela tabela (sem ICMS): ${brl(m.frete_tabela)}`,
    m.regra_aplicada ? `Fator: ${Number(m.fator).toFixed(6)} (${m.reducao_aplicada ? `PIS/Cofins ${m.pis_cofins_pct}% + desconto ${m.desconto_pct}%` : 'sem redução'}, config: ${m.origem_config})` : 'Regra ainda não vigente na data',
    `Frete líquido: ${brl(m.frete_liquido)}`,
    m.regra_aplicada ? `CBS ${m.cbs_pct}% + IBS ${m.ibs_pct}%: ${brl(m.cbs_ibs)}` : '',
    `ICMS: ${brl(m.icms)}`,
    `Bruto antes da reforma: ${brl(m.total_sem_reforma)}`,
    `Bruto depois: ${brl(m.frete_bruto)}`,
    `Custo líquido Cantu: ${brl(m.custo_liquido_cantu)}`,
  ].filter(Boolean).join('\n');
}

// Mostra o custo liquido ao lado do bruto; o selo aparece quando a regra nova foi usada.
export default function SeloReforma({ reforma, semCusto = false }) {
  if (!reforma) return null;
  return (
    <span title={memoriaReforma(reforma)} style={{ display: 'block', fontSize: '0.72rem', color: '#475569', fontWeight: 500, cursor: 'help', whiteSpace: 'nowrap' }}>
      {!semCusto && <>Custo líq. {brl(reforma.custo_liquido_cantu)} </>}
      {linhasCbsIbs(reforma).slice(1).map(([rotulo, valor]) => <span key={rotulo} style={{ marginRight: 6 }}>{rotulo} {valor}</span>)}
      {reforma.regra_aplicada && (
        <span style={{ background: '#ede9fe', color: '#5b21b6', borderRadius: 4, padding: '0 5px', fontWeight: 700 }}>
          Reforma{reforma.reducao_aplicada ? ` × ${Number(reforma.fator).toFixed(4)}` : ' · sem redução'}
        </span>
      )}
    </span>
  );
}

export function DataReferenciaReforma() {
  const [data, setData] = React.useState(getDataSimulacao);
  if (!getContextoReforma()) return null; // stand-by
  return (
    <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', fontSize: 13, color: '#475569', margin: '6px 0' }} title="Simula o cenário na data escolhida (ex.: pós-reforma antes de 01/01). Refaça a simulação depois de trocar.">
      Data de referência
      <input type="date" value={data} onChange={(e) => { setDataSimulacao(e.target.value); setData(e.target.value || getDataSimulacao()); }} />
    </label>
  );
}
