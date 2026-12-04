import { useMemo, useState } from 'react';
import AmdProcessingOverlay from '../components/AmdProcessingOverlay';
import MetaPagamentoPrazoPainel from '../components/MetaPagamentoPrazoPainel';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import { detectarDuplicadas } from '../utils/diagnosticoFaturas';
import { exportarExcelFormatado } from '../utils/exportarExcelFormatado';
import {
  BASES_META_ENVIO,
  calcularMetaEnvioFinanceiro,
  gerarLaudoEnvioFinanceiroHtml,
  planilhaEnvioFinanceiro,
  pctTxt,
} from '../utils/metaEnvioFinanceiro';

const COLS_METAS = [
  'id', 'numero_fatura', 'transportadora', 'cnpj_transportadora',
  'auditor_nome', 'auditor_email', 'status',
  'data_emissao', 'data_vencimento', 'data_pagamento',
  'valor_fatura', 'valor_pago', 'partida', 'importado_em', 'created_at',
  'data_envio_erp', 'lancamento_financeiro_em',
].join(',');

async function carregarFaturasParaMetas() {
  if (!isSupabaseConfigured()) return [];
  const client = getSupabaseClient();
  const PAGE = 1000;
  const todo = [];
  for (let from = 0; ; from += PAGE) {
    // eslint-disable-next-line no-await-in-loop
    const { data, error } = await client.from('faturas').select(COLS_METAS).range(from, from + PAGE - 1);
    if (error) throw new Error(error.message || 'Erro ao carregar faturas');
    todo.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return todo;
}

function mesPadrao() {
  const d = new Date();
  if (d.getDate() <= 10) d.setMonth(d.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function inteiro(v) { return Number(v || 0).toLocaleString('pt-BR'); }

function MetaEnvioFinanceiroPainel({ faturas, duplicada }) {
  const [aberto, setAberto] = useState(false);
  const [mes, setMes] = useState(mesPadrao);
  const [meta, setMeta] = useState(69);
  const [antecedencia, setAntecedencia] = useState(10);
  const [limiarPrazo, setLimiarPrazo] = useState(28);
  const [pctPrazoCurto, setPctPrazoCurto] = useState(35);
  const [base, setBase] = useState('LANCAMENTO');
  const [aviso, setAviso] = useState('');
  const [exportando, setExportando] = useState(false);

  const metaNum = Math.min(100, Math.max(0, Number(meta) || 0));
  const antNum = Math.max(0, Math.floor(Number(antecedencia) || 0));
  const limiarNum = Math.max(1, Math.floor(Number(limiarPrazo) || 28));
  const pctNum = Math.min(100, Math.max(1, Math.floor(Number(pctPrazoCurto) || 35)));

  const m = useMemo(
    () => (aberto && mes ? calcularMetaEnvioFinanceiro(faturas, { mes, meta: metaNum, antecedencia: antNum, limiarPrazo: limiarNum, pctPrazoCurto: pctNum, base, duplicada }) : null),
    [aberto, faturas, mes, metaNum, antNum, limiarNum, pctNum, base, duplicada],
  );

  const baixarLaudo = () => {
    if (!m) return;
    const url = URL.createObjectURL(new Blob([gerarLaudoEnvioFinanceiroHtml(m)], { type: 'text/html;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `laudo-envio-financeiro-${mes}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    setAviso('Laudo baixado. Abra no navegador; para PDF use Imprimir > Salvar como PDF.');
  };

  const baixarExcel = async () => {
    if (!m) return;
    setExportando(true);
    try { await exportarExcelFormatado(planilhaEnvioFinanceiro(m)); setAviso('Excel baixado.'); }
    catch (e) { setAviso(`Erro ao exportar: ${e.message || e}`); }
    finally { setExportando(false); }
  };

  return (
    <div className="panel-card" style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <strong>Laudo da meta: envio ao financeiro antes do vencimento</strong>{' '}
          <span className="compact" style={{ color: '#64748b' }}>% das faturas enviadas com antecedência de N dias</span>
        </div>
        <button type="button" className="btn-secondary" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}>
          {aberto ? 'Fechar' : 'Abrir'}
        </button>
      </div>
      {m && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'end', marginTop: 10 }}>
            <label className="field">
              Mês
              <input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
            </label>
            <label className="field">
              Base
              <select value={base} onChange={(e) => setBase(e.target.value)}>
                {Object.entries(BASES_META_ENVIO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="field" title="Antecedência fixa para faturas com prazo ≥ limiar">
              Ant. prazo longo (d)
              <input type="number" min="0" max="60" step="1" value={antecedencia} onChange={(e) => setAntecedencia(e.target.value)} style={{ width: 90 }} />
            </label>
            <label className="field" title="Prazo mínimo para usar antecedência fixa (dias entre emissão e vencimento)">
              Limiar prazo (d)
              <input type="number" min="1" max="90" step="1" value={limiarPrazo} onChange={(e) => setLimiarPrazo(e.target.value)} style={{ width: 90 }} />
            </label>
            <label className="field" title="Para prazo < limiar: antecedência = % do prazo da fatura">
              % ant. prazo curto
              <input type="number" min="1" max="100" step="1" value={pctPrazoCurto} onChange={(e) => setPctPrazoCurto(e.target.value)} style={{ width: 90 }} />
            </label>
            <label className="field">
              Meta (%)
              <input type="number" min="0" max="100" step="0.5" value={meta} onChange={(e) => setMeta(e.target.value)} style={{ width: 90 }} />
            </label>
            <button type="button" className="btn-primary" disabled={!m.total.qtd} onClick={baixarLaudo}>
              Gerar laudo (HTML)
            </button>
            <button type="button" className="btn-secondary" disabled={!m.total.qtd || exportando} onClick={baixarExcel}>
              {exportando ? 'Exportando...' : `Excel (${inteiro(m.total.qtd)})`}
            </button>
          </div>
          <p style={{ margin: '10px 0 0' }}>
            <strong style={{ fontSize: 20, color: m.atingiu ? '#15803d' : '#b91c1c' }}>
              {m.total.qtd ? pctTxt(m.pctMeta) : '-'}
            </strong>
            {' '}
            {m.total.qtd > 0 && <strong>{m.atingiu ? 'Meta atingida' : 'Meta não atingida'}</strong>}
            {m.parcial && ' (parcial, mês não fechou)'}
            {' '}· {inteiro(m.situacoes.NO_PRAZO.qtd)} no prazo · {inteiro(m.situacoes.COM_ATRASO.qtd)} enviadas com atraso · {inteiro(m.situacoes.NAO_ENVIADO.qtd)} não enviadas
          </p>
          <p className="compact" style={{ margin: '4px 0 0', color: '#64748b' }}>
            Data de envio = a menor entre data de envio ao ERP (RP) e data de lançamento de partida SAP.
            Antecedência: prazo ≥ {limiarNum}d → {antNum} dias fixos; prazo &lt; {limiarNum}d → {pctNum}% do prazo da fatura.
          </p>
          {aviso && <p className="compact" role="status" style={{ margin: '4px 0 0' }}>{aviso}</p>}
        </>
      )}
    </div>
  );
}

export default function MetasPage() {
  const [faturas, setFaturas] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [buscou, setBuscou] = useState(false);

  const buscar = async () => {
    setCarregando(true);
    setErro('');
    try {
      const f = await carregarFaturasParaMetas();
      setFaturas(f);
      setBuscou(true);
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setCarregando(false);
    }
  };

  const duplicadas = useMemo(() => detectarDuplicadas(faturas), [faturas]);
  const duplicada = useMemo(() => (f) => duplicadas.has(f.id), [duplicadas]);

  return (
    <div>
      <div className="section-row compact-top">
        <div>
          <div className="panel-title">Metas</div>
          <p className="compact">
            Central de metas operacionais. Carregue as faturas para habilitar os laudos.
          </p>
        </div>
        <button className="btn-primary" onClick={buscar} disabled={carregando}>
          {carregando ? 'Carregando...' : buscou ? 'Recarregar faturas' : 'Carregar faturas'}
        </button>
      </div>

      {erro && (
        <div className="hint-box compact" style={{ color: '#c0392b', marginTop: '0.75rem' }}>
          {erro}
        </div>
      )}

      <AmdProcessingOverlay
        ativo={carregando}
        mensagemRodape="Carregando faturas para os laudos de metas..."
      />

      {buscou && !carregando && (
        <p className="compact" style={{ marginTop: '0.5rem', opacity: 0.7 }}>
          {faturas.length.toLocaleString('pt-BR')} faturas carregadas.
          Abra os painéis abaixo para calcular cada meta.
        </p>
      )}

      {!buscou && !carregando && (
        <div className="hint-box compact" style={{ marginTop: '1rem' }}>
          Clique em <strong>Carregar faturas</strong> para habilitar os painéis de metas abaixo.
        </div>
      )}

      <div style={{ marginTop: '1rem' }}>
        <MetaPagamentoPrazoPainel faturas={faturas} duplicada={duplicada} />
        <MetaEnvioFinanceiroPainel faturas={faturas} duplicada={duplicada} />
      </div>

      <div className="panel-card" style={{ marginTop: 14, opacity: 0.8 }}>
        <strong>Meta de lançamento de CT-e no mês</strong>
        <p className="compact" style={{ margin: '4px 0 0', color: '#64748b' }}>
          Disponível na página <strong>Provisão</strong> (painel CT-es), onde os dados de CT-e já estão carregados.
        </p>
      </div>
    </div>
  );
}
