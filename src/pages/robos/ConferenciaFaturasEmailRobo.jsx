import { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { carregarSessao } from '../../utils/authLocal';
import { STATUS_CONFERENCIA } from '../../utils/conferenciaFaturasEmail';
import {
  carregarTarefaConferencia, listarConferencia, marcarTratada, reabrirLinha, reconferirAgora, salvarTarefaConferencia, ultimasRodadasConferencia,
} from '../../services/conferenciaFaturasEmailService';

const reais = (v) => (v == null ? '-' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const dataBr = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '-');
const dataHora = (v) => (v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-');
const SEM_AUDITOR = 'Sem auditor na carteira';
const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const th = { textAlign: 'left', padding: '6px 8px', borderBottom: '1px solid var(--border)', fontSize: 12, whiteSpace: 'nowrap' };
const td = { padding: '6px 8px', borderBottom: '1px solid var(--border)', fontSize: 12, verticalAlign: 'top' };

function Selo({ status }) {
  const s = STATUS_CONFERENCIA[status] || { label: status, cor: '#718096' };
  return <span style={{ background: s.cor, color: '#fff', borderRadius: 999, padding: '1px 8px', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>{s.label}</span>;
}

// Tarefa fixa (todo dia util as 8h a IA confere) + configuracao das caixas.
function CardTarefa({ tarefa, rodadas, onSalvar }) {
  const [caixas, setCaixas] = useState((tarefa?.config?.caixas || []).join(', '));
  const [salvando, setSalvando] = useState(false);
  if (!tarefa) return null;
  const ultima = rodadas[0];
  const salvar = async (campos) => {
    setSalvando(true);
    try { await onSalvar(campos); } finally { setSalvando(false); }
  };
  return (
    <div className="panel-card" style={{ display: 'grid', gap: 8, fontSize: 13 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="panel-title" style={{ margin: 0 }}>Tarefa fixa da IA: {tarefa.titulo}</div>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input type="checkbox" checked={tarefa.ativo} disabled={salvando} onChange={(e) => salvar({ ativo: e.target.checked })} /> ativa
        </label>
      </div>
      <div>
        Entra sozinha na fila de <b>Perguntas para a IA</b> ({tarefa.atendente === 'CLAUDE' ? 'Claude' : tarefa.atendente}) às <b>{tarefa.hora}h</b> ({(tarefa.dias_semana || []).map((d) => DIAS[d]).join(', ')}).
        Confere os e-mails de {tarefa.config?.defasagem_dias || 2} dias antes (segunda-feira cobre o fim de semana) contra a AMD.
        {tarefa.ultima_geracao_em && <> Última geração: {dataHora(tarefa.ultima_geracao_em)}{tarefa.ultima_pergunta_numero ? ` (pergunta #${tarefa.ultima_pergunta_numero})` : ''}.</>}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span>Caixas de e-mail:</span>
        <input style={{ flex: '1 1 320px' }} value={caixas} onChange={(e) => setCaixas(e.target.value)} />
        <button type="button" className="btn-secondary" disabled={salvando} onClick={() => salvar({ config: { ...(tarefa.config || {}), caixas: caixas.split(/[;,\s]+/).filter(Boolean) } })}>Salvar caixas</button>
      </div>
      {ultima ? (
        <div style={{ color: 'var(--muted)' }}>
          Última conferência: {dataHora(ultima.executado_em)} · janela {dataBr(ultima.janela_inicio)} a {dataBr(ultima.janela_fim)} ·
          {' '}{ultima.total} fatura(s) no e-mail: {ultima.integradas} integradas, <b style={{ color: '#c53030' }}>{ultima.nao_integradas} não integradas</b>, {ultima.divergentes} com valor diferente
          {ultima.pergunta_numero ? ` · resposta na pergunta #${ultima.pergunta_numero}` : ''}
        </div>
      ) : <div style={{ color: 'var(--muted)' }}>Nenhuma conferência gravada ainda.</div>}
    </div>
  );
}

export default function ConferenciaFaturasEmailRobo() {
  const sessao = useMemo(() => carregarSessao(), []);
  const [tarefa, setTarefa] = useState(null);
  const [rodadas, setRodadas] = useState([]);
  const [linhas, setLinhas] = useState([]);
  const [status, setStatus] = useState('PENDENTES');
  const [auditor, setAuditor] = useState('');
  const [busca, setBusca] = useState('');
  const [erro, setErro] = useState('');
  const [msg, setMsg] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [ocupado, setOcupado] = useState('');

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const [t, r, l] = await Promise.all([carregarTarefaConferencia(), ultimasRodadasConferencia(5), listarConferencia({ status })]);
      setTarefa(t); setRodadas(r); setLinhas(l); setErro('');
    } catch (e) {
      setErro(e.message);
    } finally {
      setCarregando(false);
    }
  }, [status]);
  useEffect(() => { carregar(); }, [carregar]);

  // Abre direto nas pendencias do auditor logado, se ele tiver carteira.
  useEffect(() => {
    if (auditor || !sessao?.email || !linhas.length) return;
    if (linhas.some((l) => String(l.auditor_email || '').toLowerCase() === String(sessao.email).toLowerCase())) setAuditor(String(sessao.email).toLowerCase());
  }, [linhas, sessao, auditor]);

  const auditores = useMemo(() => {
    const m = new Map();
    linhas.forEach((l) => {
      const k = String(l.auditor_email || '').toLowerCase() || SEM_AUDITOR;
      const a = m.get(k) || { chave: k, nome: l.auditor_nome || SEM_AUDITOR, qtd: 0, valor: 0 };
      a.qtd += 1; a.valor += Number(l.valor || 0);
      m.set(k, a);
    });
    return [...m.values()].sort((x, y) => y.qtd - x.qtd);
  }, [linhas]);

  const filtradas = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return linhas.filter((l) => (!auditor || (String(l.auditor_email || '').toLowerCase() || SEM_AUDITOR) === auditor)
      && (!b || `${l.transportadora_amd || ''} ${l.transportadora_email || ''} ${l.numero_fatura} ${l.cnpj || ''}`.toLowerCase().includes(b)));
  }, [linhas, auditor, busca]);

  const acao = async (id, fn, texto) => {
    setOcupado(id); setMsg('');
    try { await fn(); setMsg(texto); await carregar(); } catch (e) { setMsg(`Erro: ${e.message}`); } finally { setOcupado(''); }
  };

  const tratar = (l) => {
    const obs = window.prompt(`Fatura ${l.numero_fatura} (${l.transportadora_amd || l.transportadora_email || '-'}): o que foi feito?\nEx.: importada manualmente, duplicada, não é fatura de frete, cobrada da transportadora...`, l.observacao || '');
    if (obs === null) return;
    acao(l.id, () => marcarTratada(l, { usuario: sessao?.nome || sessao?.email, observacao: obs }), 'Marcada como tratada.');
  };

  const exportar = () => {
    const ws = XLSX.utils.json_to_sheet(filtradas.map((l) => ({
      Status: STATUS_CONFERENCIA[l.status]?.label || l.status, Auditor: l.auditor_nome || '', Transportadora: l.transportadora_amd || l.transportadora_email || '',
      CNPJ: l.cnpj || '', Fatura: l.numero_fatura, Valor: l.valor, Vencimento: dataBr(l.vencimento), 'Recebida em': dataBr(l.recebido_em), Caixa: l.caixa || '',
      Tipo: l.tipo || '', Remetente: l.remetente || '', Assunto: l.assunto || '', 'Valor na AMD': l.valor_amd ?? '', Observação: l.observacao || '',
    })));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Faturas e-mail x AMD');
    XLSX.writeFile(wb, `faturas-email-x-amd-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      {erro && <div className="panel-card" style={{ color: '#c53030', fontSize: 13 }}>{erro}</div>}
      <CardTarefa key={tarefa?.updated_at || 'x'} tarefa={tarefa} rodadas={rodadas} onSalvar={async (campos) => { setTarefa(await salvarTarefaConferencia(tarefa.id, campos)); }} />

      <div className="panel-card" style={{ display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="panel-title" style={{ margin: 0 }}>Chegaram no e-mail {status === 'PENDENTES' ? 'e não estão na AMD' : ''}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="PENDENTES">Pendentes (não integradas + valor diferente)</option>
              <option value="NAO_INTEGRADA">Não integradas</option>
              <option value="VALOR_DIVERGENTE">Valor diferente</option>
              <option value="IGNORADA">Tratadas</option>
              <option value="INTEGRADA">Integradas</option>
              <option value="TODAS">Todas</option>
            </select>
            <input placeholder="Transportadora, fatura ou CNPJ" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <button type="button" className="btn-secondary" disabled={!!ocupado} onClick={() => acao('reconf', async () => { const r = await reconferirAgora(); setMsg(`${r.integradas} de ${r.conferidas} pendente(s) já entraram na AMD.`); }, '')}>
              {ocupado === 'reconf' ? 'Conferindo...' : 'Reconferir com a AMD'}
            </button>
            <button type="button" className="btn-secondary" disabled={!filtradas.length} onClick={exportar}>Exportar Excel</button>
          </div>
        </div>
        {msg && <div style={{ fontSize: 13 }}>{msg}</div>}

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className={!auditor ? 'btn-primary' : 'btn-secondary'} onClick={() => setAuditor('')}>Todos ({linhas.length})</button>
          {auditores.map((a) => (
            <button key={a.chave} type="button" className={auditor === a.chave ? 'btn-primary' : 'btn-secondary'} onClick={() => setAuditor(a.chave)} title={reais(a.valor)}>
              {a.nome.split(' ').slice(0, 2).join(' ')} ({a.qtd})
            </button>
          ))}
        </div>

        {carregando && !linhas.length && <div style={{ fontSize: 13 }}>Carregando...</div>}
        {!carregando && !filtradas.length && !erro && <div style={{ fontSize: 13, color: 'var(--muted)' }}>Nada aqui. {status === 'PENDENTES' ? 'Tudo o que chegou no e-mail está na AMD.' : ''}</div>}
        {filtradas.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ borderCollapse: 'collapse', width: '100%' }}>
              <thead>
                <tr>{['Status', 'Recebida', 'Transportadora', 'Fatura', 'Valor', 'Vencimento', 'Caixa / tipo', 'Na AMD', 'Auditor', 'Observação', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {filtradas.map((l) => (
                  <tr key={l.id}>
                    <td style={td}><Selo status={l.status} /></td>
                    <td style={td}>{dataHora(l.recebido_em)}</td>
                    <td style={td}>
                      <div>{l.transportadora_amd || l.transportadora_email || '-'}</div>
                      <div style={{ color: 'var(--muted)' }}>{l.cnpj || ''}{l.transportadora_amd && l.transportadora_email && l.transportadora_amd !== l.transportadora_email ? ` · e-mail: ${l.transportadora_email}` : ''}</div>
                    </td>
                    <td style={td}><b>{l.numero_fatura}</b></td>
                    <td style={td}>{reais(l.valor)}</td>
                    <td style={td}>{dataBr(l.vencimento)}</td>
                    <td style={td}>
                      <div>{l.caixa || '-'} · {l.tipo || '-'}</div>
                      {l.assunto && <div style={{ color: 'var(--muted)', maxWidth: 260 }}>{l.assunto}</div>}
                    </td>
                    <td style={td}>{l.fatura_id ? `${reais(l.valor_amd)} · desde ${dataBr(l.integrada_em)}` : '—'}</td>
                    <td style={td}>{l.auditor_nome || SEM_AUDITOR}</td>
                    <td style={{ ...td, maxWidth: 240 }}>
                      {l.observacao || ''}
                      {l.tratado_por && <div style={{ color: 'var(--muted)' }}>{l.tratado_por} · {dataHora(l.tratado_em)}</div>}
                    </td>
                    <td style={td}>
                      {['NAO_INTEGRADA', 'VALOR_DIVERGENTE'].includes(l.status) && (
                        <button type="button" className="btn-secondary" disabled={ocupado === l.id} onClick={() => tratar(l)}>Tratada</button>
                      )}
                      {l.status === 'IGNORADA' && (
                        <button type="button" className="btn-secondary" disabled={ocupado === l.id} onClick={() => acao(l.id, () => reabrirLinha(l), 'Reaberta.')}>Reabrir</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
