import React, { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { TIPOS_PRECIFICACAO } from '../../utils/reformaTributaria.js';
import { TITULOS_COLUNAS_REFORMA, colunasReforma, reformaDoRegistro } from '../../utils/reformaColunas.js';
import { buscarCbsIbsDestacado } from '../../services/reformaTributariaService.js';
import { memoriaReforma } from './SeloReforma.jsx';

const LIMITE_TELA = 200;

// Colunas e filtros da reforma sobre os CT-es ja auditados. Nao aparece enquanto nenhum CT-e usar a regra.
export default function ReformaAuditoriaPainel({ registros = [] }) {
  const [aberto, setAberto] = useState(false);
  const [soRegra, setSoRegra] = useState(true);
  const [tipo, setTipo] = useState('');
  const [destacados, setDestacados] = useState(() => new Map());

  const comRegra = useMemo(() => registros.filter(reformaDoRegistro), [registros]);
  const filtrados = useMemo(() => (soRegra ? comRegra : registros).filter((r) => !tipo || reformaDoRegistro(r)?.tipo_tabela === tipo), [registros, comRegra, soRegra, tipo]);
  const chaves = useMemo(() => comRegra.map((r) => r.chave_cte).filter(Boolean), [comRegra]);

  useEffect(() => {
    if (!aberto || !chaves.length) return undefined;
    let ativo = true;
    buscarCbsIbsDestacado(chaves).then((mapa) => { if (ativo) setDestacados(mapa); }).catch(() => {});
    return () => { ativo = false; };
  }, [aberto, chaves]);

  if (!comRegra.length) return null;

  const linha = (r) => ({ 'Nº CT-e': r.numero_cte || '', Transportadora: r.transportadora || '', ...colunasReforma(r, destacados.get(r.chave_cte)) });

  const exportar = async () => {
    const mapa = await buscarCbsIbsDestacado(chaves).catch(() => destacados);
    const dados = filtrados.map((r) => ({ 'Nº CT-e': r.numero_cte || '', 'Chave CT-e': r.chave_cte || '', Transportadora: r.transportadora || '', ...colunasReforma(r, mapa.get(r.chave_cte)) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(dados), 'Reforma');
    XLSX.writeFile(wb, 'auditoria-reforma-tributaria.xlsx');
  };

  return (
    <div className="panel-card" style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="btn-secondary" onClick={() => setAberto((v) => !v)}>
          {aberto ? 'Fechar' : 'Ver'} Reforma Tributária ({comRegra.length} CT-es)
        </button>
        {aberto && (
          <>
            <label><input type="checkbox" checked={soRegra} onChange={(e) => setSoRegra(e.target.checked)} /> Regra reforma ativa</label>
            <label>Tipo de tabela{' '}
              <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
                <option value="">Todos</option>
                {Object.entries(TIPOS_PRECIFICACAO).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </label>
            <button type="button" className="btn-secondary" onClick={exportar}>Exportar Excel</button>
          </>
        )}
      </div>
      {aberto && (
        <div style={{ overflow: 'auto', maxHeight: 480, marginTop: 10 }}>
          <table className="sim-analise-tabela">
            <thead><tr><th>Nº CT-e</th><th>Transportadora</th>{TITULOS_COLUNAS_REFORMA.map((t) => <th key={t}>{t}</th>)}</tr></thead>
            <tbody>
              {filtrados.slice(0, LIMITE_TELA).map((r, i) => (
                <tr key={r.chave_cte || i} title={memoriaReforma(reformaDoRegistro(r))}>
                  {Object.entries(linha(r)).map(([k, v]) => <td key={k}>{typeof v === 'number' ? v.toLocaleString('pt-BR', { maximumFractionDigits: k === 'Fator' ? 6 : 2 }) : v}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          {filtrados.length > LIMITE_TELA && <p>Mostrando {LIMITE_TELA} de {filtrados.length}; o Excel traz todos.</p>}
        </div>
      )}
    </div>
  );
}
