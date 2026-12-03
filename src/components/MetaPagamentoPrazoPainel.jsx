import { useMemo, useState } from 'react';
import { exportarExcelFormatado } from '../utils/exportarExcelFormatado';
import { BASES_META_PAGAMENTO, calcularMetaPagamento, gerarLaudoMetaPagamentoHtml, pctTxt, planilhaMetaPagamento } from '../utils/metaPagamentoPrazo';

const inteiro = (v) => Number(v || 0).toLocaleString('pt-BR');

// Ate o dia 10 o mais provavel e' fechar o mes anterior.
function mesPadrao() {
  const d = new Date();
  if (d.getDate() <= 10) d.setMonth(d.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function MetaPagamentoPrazoPainel({ faturas, duplicada, nomeAuditor, nomeTransportadora }) {
  const [aberto, setAberto] = useState(false);
  const [mes, setMes] = useState(mesPadrao);
  const [meta, setMeta] = useState(90);
  const [base, setBase] = useState('VENCIMENTO');
  const [aviso, setAviso] = useState('');
  const [exportando, setExportando] = useState(false);
  const metaNumero = Math.min(100, Math.max(0, Number(meta) || 0));
  const m = useMemo(
    () => (aberto && mes ? calcularMetaPagamento(faturas, { mes, base, meta: metaNumero, duplicada, nomeAuditor, nomeTransportadora }) : null),
    [aberto, faturas, mes, base, metaNumero, duplicada, nomeAuditor, nomeTransportadora],
  );

  const baixarLaudo = () => {
    const url = URL.createObjectURL(new Blob([gerarLaudoMetaPagamentoHtml(m)], { type: 'text/html;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `laudo-meta-pagamento-no-prazo-${mes}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    setAviso('Laudo baixado. Abra no navegador; para PDF, use Imprimir > Salvar como PDF.');
  };
  const baixarExcel = async () => {
    setExportando(true);
    try { await exportarExcelFormatado(planilhaMetaPagamento(m)); setAviso('Excel baixado.'); }
    catch (e) { setAviso(`Erro ao exportar: ${e.message || e}`); }
    finally { setExportando(false); }
  };

  return (
    <div className="panel-card" style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
        <div><strong>Laudo da meta: pagamento no prazo</strong> <span className="compact" style={{ color: '#64748b' }}>% das faturas pagas até o vencimento no mês</span></div>
        <button type="button" className="btn-secondary" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}>{aberto ? 'Fechar' : 'Abrir'}</button>
      </div>
      {m && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'end', marginTop: 10 }}>
            <label className="field">Mês<input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} /></label>
            <label className="field">Faturas<select value={base} onChange={(e) => setBase(e.target.value)}>{Object.entries(BASES_META_PAGAMENTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className="field">Meta (%)<input type="number" min="0" max="100" step="0.5" value={meta} onChange={(e) => setMeta(e.target.value)} style={{ width: 90 }} /></label>
            <button type="button" className="btn-primary" disabled={!m.linhas.length} onClick={baixarLaudo}>Gerar laudo (HTML)</button>
            <button type="button" className="btn-secondary" disabled={!m.linhas.length || exportando} onClick={baixarExcel}>{exportando ? 'Exportando...' : `Excel com as faturas (${inteiro(m.linhas.length)})`}</button>
          </div>
          <p style={{ margin: '10px 0 0' }}>
            <strong style={{ fontSize: 20, color: m.atingiu ? '#15803d' : '#b91c1c' }}>{m.pagas.qtd ? pctTxt(m.pctMeta) : '-'}</strong>{' '}
            {m.pagas.qtd > 0 && <strong>{m.atingiu ? 'Meta atingida' : 'Meta não atingida'}</strong>}{m.parcial && ' (parcial, mês não fechou)'}
            {' '}· {inteiro(m.situacoes.NO_PRAZO.qtd)} de {inteiro(m.pagas.qtd)} pagas no prazo · {inteiro(m.situacoes.ATRASADA.qtd)} em atraso · {inteiro(m.situacoes.ABERTA_VENCIDA.qtd)} vencidas em aberto (contando estas: {pctTxt(m.pctComAbertas)})
          </p>
          <p className="compact" style={{ margin: '4px 0 0', color: '#64748b' }}>Pagamento = compensação no SAP. Vencimento em fim de semana ou feriado vale até o próximo dia útil (sem essa regra: {pctTxt(m.pctCorrido)}). Usa todas as faturas, sem os filtros da tela; importe o SAP atualizado antes de gerar.</p>
          {aviso && <p className="compact" role="status" style={{ margin: '4px 0 0' }}>{aviso}</p>}
        </>
      )}
    </div>
  );
}
