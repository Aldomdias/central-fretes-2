import { useEffect, useMemo, useState } from 'react';
import {
  buscarViagensLotacao,
  decidirExcedenteLegado,
  devolverQuestionamentoAuditoria,
  listarExcedentesLegadosPendentes,
  listarQuestionamentosLotacaoPendentes,
  responderQuestionamentoComViagem,
} from '../services/lotacaoFilaOperacaoService';

const dinheiro = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const data = (v) => (v ? new Date(v).toLocaleDateString('pt-BR') : '-');
const diasDesde = (v) => (v ? Math.max(0, Math.floor((Date.now() - new Date(v).getTime()) / 86400000)) : 0);

// Questionamentos "informar a DIST" e excedentes antigos da Auditoria Lotacao, na mesma fila das
// autorizacoes de lotacao. Grava nos registros originais (ver lotacaoFilaOperacaoService).
export default function FilaOperacaoLotacao({ usuario, onTotal }) {
  const [questionamentos, setQuestionamentos] = useState([]);
  const [excedentes, setExcedentes] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [processando, setProcessando] = useState('');
  const [busca, setBusca] = useState('');
  const [form, setForm] = useState({});
  const [viagens, setViagens] = useState({});

  const campo = (id, k, padrao = '') => form[id]?.[k] ?? padrao;
  const editar = (id, k, v) => setForm((p) => ({ ...p, [id]: { ...p[id], [k]: v } }));

  const carregar = async () => {
    setCarregando(true);
    setErro('');
    try {
      const [qs, ex] = await Promise.all([listarQuestionamentosLotacaoPendentes(), listarExcedentesLegadosPendentes()]);
      setQuestionamentos(qs);
      setExcedentes(ex);
    } catch (error) {
      setErro(error.message || String(error));
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => { carregar(); }, []);
  useEffect(() => { onTotal?.(questionamentos.length + excedentes.length); }, [questionamentos.length, excedentes.length]);

  const filtrar = (lista) => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return lista;
    return lista.filter((i) => [i.chaveCte, i.numeroCte, i.fatura, i.transportadora, i.origem, i.destino, i.dist, i.observacaoAuditor, i.motivo]
      .map((v) => String(v || '').toLowerCase()).join(' ').includes(termo));
  };
  const qsFiltrados = useMemo(() => filtrar(questionamentos), [questionamentos, busca]);
  const exFiltrados = useMemo(() => filtrar(excedentes), [excedentes, busca]);

  const procurarViagens = async (item) => {
    setProcessando(`busca-${item.id}`);
    try {
      const lista = await buscarViagensLotacao({ dist: campo(item.id, 'dist'), numeroCte: item.numeroCte });
      setViagens((p) => ({ ...p, [item.id]: lista }));
      if (lista.length === 1) editar(item.id, 'viagemId', lista[0].id);
    } catch (error) {
      setMensagem(error.message || String(error));
    } finally {
      setProcessando('');
    }
  };

  const executar = async (id, acao, sucesso) => {
    setProcessando(id);
    setMensagem('');
    try {
      await acao();
      setMensagem(sucesso);
      await carregar();
    } catch (error) {
      setMensagem(error.message || String(error));
    } finally {
      setProcessando('');
    }
  };

  const responder = (item) => {
    const viagem = (viagens[item.id] || []).find((v) => v.id === campo(item.id, 'viagemId'));
    if (!viagem) { setMensagem('Busque e escolha a viagem (DIST) do CT-e.'); return; }
    if (!campo(item.id, 'obs').trim()) { setMensagem('Informe a justificativa (obrigatoria).'); return; }
    const passa = item.valorCte > 0 && viagem.valorViagem > 0 && item.valorCte > viagem.valorViagem;
    if (!window.confirm(`Vincular o CT-e ${item.numeroCte || ''} a viagem ${viagem.dist} (${dinheiro(viagem.valorViagem)})?${passa ? `\n\nO CT-e (${dinheiro(item.valorCte)}) passa do valor da viagem: na proxima auditoria o excedente volta para esta fila para autorizar.` : ''}`)) return;
    executar(item.id, () => responderQuestionamentoComViagem(item, viagem, { justificativa: campo(item.id, 'obs'), usuario }),
      `CT-e ${item.numeroCte || ''} vinculado a ${viagem.dist}. A auditoria passa a calcular pela viagem na proxima reauditoria.`);
  };

  const devolver = (item) => {
    if (!campo(item.id, 'obs').trim()) { setMensagem('Informe a justificativa (obrigatoria) para devolver.'); return; }
    if (!window.confirm('Devolver para a Auditoria (CT-e nao e de viagem da operacao / sem DIST)?')) return;
    executar(item.id, () => devolverQuestionamentoAuditoria(item, { justificativa: campo(item.id, 'obs'), usuario }), 'Devolvido para a Auditoria.');
  };

  const decidirExcedente = (item, aprovar) => {
    if (!campo(item.id, 'obs').trim()) { setMensagem('Informe a justificativa (obrigatoria).'); return; }
    executar(item.id, () => decidirExcedenteLegado(item, { aprovar, justificativa: campo(item.id, 'obs'), usuario }),
      aprovar ? `Excedente de ${dinheiro(item.excedente)} aprovado na DIST ${item.dist}.` : 'Excedente recusado.');
  };

  if (!carregando && !erro && !questionamentos.length && !excedentes.length) return null;

  return (
    <div className="table-card" style={{ marginBottom: 16 }}>
      <div className="section-row compact-top" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div>
          <div className="panel-title">Informar viagem (DIST) e excedentes da Auditoria Lotacao</div>
          <p className="compact" style={{ margin: 0 }}>
            Pedidos que antes ficavam em Lotacao Operacao &gt; Aprovacoes. Ao informar a DIST, o CT-e passa a ser auditado pela viagem;
            se passar do saldo, o excedente aparece abaixo, na fila de autorizacao.
          </p>
        </div>
        <input style={{ flex: '1 1 220px' }} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar CT-e, fatura, transportadora, cidade..." />
        <button className="btn-secondary" onClick={carregar} disabled={carregando}>{carregando ? 'Atualizando...' : '↻ Atualizar'}</button>
      </div>
      {erro && <div className="hint-box compact error-text">{erro}</div>}
      {mensagem && <div className="hint-box compact">{mensagem}</div>}

      {qsFiltrados.length > 0 && (
        <div className="sim-analise-tabela-wrap">
          <table className="sim-analise-tabela">
            <thead><tr><th>Aguardando</th><th>Solicitante</th><th>CT-e / Fatura</th><th>Transportadora</th><th>Origem → Destino</th><th>Valor CT-e</th><th>Pedido da auditoria</th><th>Viagem (DIST)</th><th>Justificativa *</th><th /></tr></thead>
            <tbody>
              {qsFiltrados.map((item) => {
                const lista = viagens[item.id];
                return (
                  <tr key={item.id}>
                    <td style={{ whiteSpace: 'nowrap' }}><strong style={{ color: diasDesde(item.abertoEm) > 1 ? '#9b1111' : undefined }}>{diasDesde(item.abertoEm)} dia(s)</strong><small style={{ display: 'block' }}>{data(item.abertoEm)}</small></td>
                    <td>{item.abertoPor || '-'}{item.ids.length > 1 && <small style={{ display: 'block' }}>{item.ids.length} pedidos iguais</small>}</td>
                    <td style={{ fontSize: 11 }}><strong style={{ fontSize: 13 }}>{item.numeroCte || '-'}</strong><div>{item.chaveCte}</div>{item.fatura && <div>Fatura {item.fatura}</div>}</td>
                    <td>{item.transportadora || '-'}</td>
                    <td>{item.origem || '-'} → {item.destino || '-'}<small style={{ display: 'block' }}>Emissao {item.emissao || '-'}</small></td>
                    <td><strong>{dinheiro(item.valorCte)}</strong></td>
                    <td style={{ maxWidth: 260, fontSize: 12 }}>
                      {item.complemento && <strong style={{ color: '#9b1111', display: 'block' }}>Auditoria pediu complemento: {item.complementoAuditoria || '-'}</strong>}
                      {item.observacaoAuditor && <div><strong>{item.observacaoAuditor}</strong></div>}
                      <div className="muted small">{item.motivo}</div>
                    </td>
                    <td style={{ minWidth: 240 }}>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <input style={{ width: 130 }} value={campo(item.id, 'dist')} onChange={(e) => editar(item.id, 'dist', e.target.value)} placeholder="DIST (vazio = pelo CT-e)" />
                        <button className="btn-secondary" disabled={processando === `busca-${item.id}`} onClick={() => procurarViagens(item)}>{processando === `busca-${item.id}` ? '...' : 'Buscar'}</button>
                      </div>
                      {Array.isArray(lista) && (lista.length ? (
                        <select style={{ marginTop: 4, width: '100%' }} value={campo(item.id, 'viagemId')} onChange={(e) => editar(item.id, 'viagemId', e.target.value)}>
                          <option value="">Escolha a viagem...</option>
                          {lista.map((v) => (
                            <option key={v.id} value={v.id}>{v.dist} · {v.transportadora} · {v.origem} → {v.destino} · {v.tipo_veiculo || ''} · {dinheiro(v.valorViagem)}</option>
                          ))}
                        </select>
                      ) : <small style={{ display: 'block', color: '#9b1111' }}>Nenhuma viagem encontrada. Digite a DIST e busque de novo.</small>)}
                    </td>
                    <td><input value={campo(item.id, 'obs')} onChange={(e) => editar(item.id, 'obs', e.target.value)} placeholder="Justificativa (obrigatoria)" /></td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className="btn-primary" disabled={processando === item.id} onClick={() => responder(item)}>Vincular DIST</button>{' '}
                      <button className="btn-secondary" disabled={processando === item.id} onClick={() => devolver(item)}>Devolver</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {exFiltrados.length > 0 && (
        <div className="sim-analise-tabela-wrap" style={{ marginTop: 12 }}>
          <table className="sim-analise-tabela">
            <thead><tr><th>Aberto em</th><th>DIST</th><th>CT-e / Fatura</th><th>Transportadora</th><th>Rota</th><th>Valor viagem</th><th>Saldo antes</th><th>CT-e cobrou</th><th>Excedente</th><th>Obs. auditoria</th><th>Justificativa *</th><th /></tr></thead>
            <tbody>
              {exFiltrados.map((item) => (
                <tr key={item.id}>
                  <td>{data(item.abertoEm)}</td>
                  <td><strong>{item.dist || '-'}</strong></td>
                  <td>{item.numeroCte || '-'}<small style={{ display: 'block' }}>{item.fatura}</small></td>
                  <td>{item.transportadora || '-'}</td>
                  <td>{item.origem || '-'} → {item.destino || '-'}<small style={{ display: 'block' }}>{item.tipoVeiculo}</small></td>
                  <td>{dinheiro(item.valorViagem)}</td>
                  <td>{dinheiro(item.saldoAnterior)}</td>
                  <td>{dinheiro(item.valorLancado)}</td>
                  <td><strong style={{ color: '#9b1111' }}>{dinheiro(item.excedente)}</strong></td>
                  <td style={{ maxWidth: 240, fontSize: 12 }}>{item.observacao || '-'}</td>
                  <td><input value={campo(item.id, 'obs')} onChange={(e) => editar(item.id, 'obs', e.target.value)} placeholder="Justificativa (obrigatoria)" /></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn-primary" disabled={processando === item.id} onClick={() => decidirExcedente(item, true)}>Aprovar</button>{' '}
                    <button className="btn-secondary" disabled={processando === item.id} onClick={() => decidirExcedente(item, false)}>Recusar</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!qsFiltrados.length && !exFiltrados.length && <div className="hint-box compact">{carregando ? 'Carregando...' : 'Nada com esse filtro.'}</div>}
    </div>
  );
}
