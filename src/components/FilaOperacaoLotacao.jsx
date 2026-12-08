import { useEffect, useMemo, useState } from 'react';
import {
  buscarViagensLotacao,
  decidirExcedenteLegado,
  decidirPendenciaExcedente,
  devolverQuestionamentoAuditoria,
  listarExcedentesLegadosPendentes,
  listarPendenciasExcedenteAuditoria,
  listarQuestionamentosLotacaoPendentes,
  responderQuestionamentoComViagem,
} from '../services/lotacaoFilaOperacaoService';
import { decidirAutorizacao, fonteAutorizacao, listarAutorizacoes } from '../services/transporteAutorizacoesService';
import { isStatusAguardandoOperacao } from '../services/lotacaoPendenciaFlow';
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';

const dinheiro = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const data = (v) => (v ? new Date(v).toLocaleDateString('pt-BR') : '-');
const soDigitos = (v) => String(v || '').replace(/\D/g, '');
function nfNumero(chave) {
  const d = soDigitos(chave);
  return d.length === 44 ? String(Number(d.slice(25, 34))) : '';
}
const diasDesde = (v) => (v ? Math.max(0, Math.floor((Date.now() - new Date(v).getTime()) / 86400000)) : 0);
const numeroDaChave = (chave) => {
  const d = String(chave || '').replace(/\D/g, '');
  return d.length === 44 ? String(Number(d.slice(25, 34))) : '';
};

const TIPOS = {
  DIST: { rotulo: 'Informar DIST', cor: '#1d4ed8' },
  EXCEDENTE: { rotulo: 'Excedente', cor: '#9b1111' },
};

// Autorizacao (transporte_autorizacoes, canal LOTACAO) -> linha da fila.
function linhaAutorizacao(a) {
  const obs = String(a.observacao_auditoria || '');
  const dist = (obs.match(/Viagem\s+(.+?)\s+\(/) || [])[1] || '';
  const valorViagem = Number((obs.match(/valor da viagem R\$\s*([\d.,]+)/) || [])[1]?.replace(/\./g, '').replace(',', '.') || 0);
  return {
    chaveLinha: `aut-${a.id}`, tipo: 'EXCEDENTE', fonte: 'AUTORIZACAO', bruto: a,
    abertoEm: a.enviado_em, abertoPor: a.enviado_por || '',
    numeroCte: numeroDaChave(a.chave_cte), chaveCte: a.chave_cte || '', fatura: '',
    transportadora: a.transportadora || '', origem: a.cidade_origem || '', destino: a.cidade_destino || '',
    dist, valorCte: Number(a.valor_cte || 0), valorViagem, saldo: Number(a.valor_calculado || 0),
    excedente: Number(a.valor_divergente || 0), pedido: obs.replace(/^\[(ROBO|AUDITORIA)\]\s*/, ''),
  };
}

function linhaLegado(e) {
  return {
    chaveLinha: `leg-${e.id}`, tipo: 'EXCEDENTE', fonte: 'LEGADO', bruto: e,
    abertoEm: e.abertoEm, abertoPor: 'Auditoria Lotacao',
    numeroCte: e.numeroCte, chaveCte: '', fatura: e.fatura, transportadora: e.transportadora,
    origem: e.origem, destino: e.destino, dist: e.dist, valorCte: e.valorLancado, valorViagem: e.valorViagem,
    saldo: e.saldoAnterior, excedente: e.excedente, pedido: e.observacao,
  };
}

function linhaPendencia(p) {
  return {
    chaveLinha: `pend-${p.id}`, tipo: 'EXCEDENTE', fonte: 'PENDENCIA_AUDITORIA', bruto: p,
    abertoEm: p.abertoEm, abertoPor: p.abertoPor || 'Auditoria Lotacao',
    numeroCte: p.numeroCte, chaveCte: p.chaveCte, fatura: p.fatura, transportadora: p.transportadora,
    origem: '', destino: '', dist: p.dist, valorCte: p.valorLancado, valorViagem: p.valorViagem,
    saldo: p.saldoAnterior, excedente: p.excedente, pedido: p.observacao || '',
  };
}

function linhaQuestionamento(q) {
  return {
    chaveLinha: `q-${q.id}`, tipo: 'DIST', fonte: 'QUESTIONAMENTO', bruto: q,
    abertoEm: q.abertoEm, abertoPor: q.abertoPor, numeroCte: q.numeroCte, chaveCte: q.chaveCte, fatura: q.fatura,
    transportadora: q.transportadora, origem: q.origem, destino: q.destino, dist: '', valorCte: q.valorCte,
    valorViagem: 0, saldo: 0, excedente: 0,
    pedido: [q.complemento ? `Auditoria pediu complemento: ${q.complementoAuditoria || '-'}` : '', q.observacaoAuditor, q.motivo].filter(Boolean).join(' · '),
    copias: q.ids.length,
  };
}

// Fila unica da Operacao Lotacao (mesmo modelo do B2C/Atacado): pedidos de DIST da Auditoria Lotacao,
// excedentes (Robo Auditor e Auditoria Lotacao) e excedentes antigos, numa tabela so.
export default function FilaOperacaoLotacao({ usuario, onTotal }) {
  const usuarioNome = usuario?.nome || usuario?.email || '';
  const [linhas, setLinhas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [processando, setProcessando] = useState('');
  const [busca, setBusca] = useState('');
  const [filtroTipo, setFiltroTipo] = useState('');
  const [filtroTransp, setFiltroTransp] = useState('');
  const [form, setForm] = useState({});
  const [viagens, setViagens] = useState({});
  const [marcados, setMarcados] = useState([]);
  const [justificativaMassa, setJustificativaMassa] = useState('');
  const [dadosCte, setDadosCte] = useState(new Map());

  const campo = (id, k, padrao = '') => form[id]?.[k] ?? padrao;
  const editar = (id, k, v) => setForm((p) => ({ ...p, [id]: { ...p[id], [k]: v } }));

  const carregar = async () => {
    setCarregando(true);
    setErro('');
    try {
      const [qs, ex, auts, pends] = await Promise.all([
        listarQuestionamentosLotacaoPendentes(),
        listarExcedentesLegadosPendentes(),
        listarAutorizacoes({ canal: 'LOTACAO' }),
        listarPendenciasExcedenteAuditoria(),
      ]);
      const autsAbertos = auts.filter((a) => fonteAutorizacao(a) !== 'GESTAO' && isStatusAguardandoOperacao(a.status));
      console.log('[AutorizacoesLotacao] qs:', qs.length, 'auts total:', auts.length, 'auts abertos:', autsAbertos.length, 'ex:', ex.length, 'pends:', pends.length);
      console.log('[AutorizacoesLotacao] auts status distintos:', [...new Set(auts.map((a) => a.status))]);
      console.log('[AutorizacoesLotacao] ex statuses:', ex.map((e) => e.status));
      console.log('[AutorizacoesLotacao] pends statuses:', pends.map((p) => p.status));
      const lista = [
        ...qs.map(linhaQuestionamento),
        ...autsAbertos.map(linhaAutorizacao),
        ...ex.map(linhaLegado),
        ...pends.map(linhaPendencia),
      ].sort((a, b) => new Date(a.abertoEm || 0) - new Date(b.abertoEm || 0));
      setLinhas(lista);
      setMarcados((prev) => prev.filter((k) => lista.some((l) => l.chaveLinha === k)));
      // Busca data de emissão e chave NF da base para exibir na fila.
      if (isSupabaseConfigured()) {
        const chaves = [...new Set(lista.map((l) => l.chaveCte).filter(Boolean))];
        if (chaves.length) {
          const client = getSupabaseClient();
          const mapa = new Map();
          try {
            for (let i = 0; i < chaves.length; i += 100) {
              const { data: rows } = await client.from('realizado_local_ctes').select('chave_cte,data_emissao,chave_nfe').in('chave_cte', chaves.slice(i, i + 100));
              (rows || []).forEach((row) => mapa.set(row.chave_cte, { dataEmissao: row.data_emissao, chaveNfe: row.chave_nfe }));
            }
          } catch (e) {
            console.warn('[FilaOperacaoLotacao] dados adicionais CT-e indisponiveis.', e?.message || e);
          }
          setDadosCte(mapa);
        }
      }
    } catch (error) {
      setErro(error.message || String(error));
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => { carregar(); }, []);
  useEffect(() => { onTotal?.(linhas.length); }, [linhas.length]);

  const transportadoras = useMemo(() => [...new Set(linhas.map((l) => l.transportadora).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [linhas]);
  const filtradas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return linhas.filter((l) => {
      if (filtroTipo && l.tipo !== filtroTipo) return false;
      if (filtroTransp && l.transportadora !== filtroTransp) return false;
      if (!termo) return true;
      return [l.chaveCte, l.numeroCte, l.fatura, l.transportadora, l.origem, l.destino, l.dist, l.pedido, l.abertoPor]
        .map((v) => String(v || '').toLowerCase()).join(' ').includes(termo);
    });
  }, [linhas, busca, filtroTipo, filtroTransp]);
  const contagem = useMemo(() => ({
    dist: linhas.filter((l) => l.tipo === 'DIST').length,
    excedente: linhas.filter((l) => l.tipo === 'EXCEDENTE').length,
    valor: linhas.filter((l) => l.tipo === 'EXCEDENTE').reduce((s, l) => s + l.excedente, 0),
  }), [linhas]);

  // Em massa so excedentes (pedido de DIST precisa escolher a viagem de cada CT-e).
  const marcaveis = filtradas.filter((l) => l.tipo === 'EXCEDENTE');
  const marcadosVisiveis = marcaveis.filter((l) => marcados.includes(l.chaveLinha));
  const todosMarcados = marcaveis.length > 0 && marcadosVisiveis.length === marcaveis.length;
  const alternar = (k) => setMarcados((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  const alternarTodos = () => {
    const ks = marcaveis.map((l) => l.chaveLinha);
    setMarcados((p) => (todosMarcados ? p.filter((k) => !ks.includes(k)) : [...new Set([...p, ...ks])]));
  };

  const procurarViagens = async (linha) => {
    setProcessando(`busca-${linha.chaveLinha}`);
    try {
      const lista = await buscarViagensLotacao({ dist: campo(linha.chaveLinha, 'dist'), numeroCte: linha.numeroCte });
      setViagens((p) => ({ ...p, [linha.chaveLinha]: lista }));
      if (lista.length === 1) editar(linha.chaveLinha, 'viagemId', lista[0].id);
    } catch (error) {
      setMensagem(error.message || String(error));
    } finally {
      setProcessando('');
    }
  };

  const decidirExcedente = async (linha, autorizar, justificativa) => {
    if (linha.fonte === 'AUTORIZACAO') {
      const valor = Number(String(campo(linha.chaveLinha, 'valor', String(linha.excedente))).replace(',', '.')) || 0;
      if (autorizar && !(valor > 0)) throw new Error('Informe um valor autorizado maior que zero.');
      await decidirAutorizacao({ id: linha.bruto.id, autorizar, valorAutorizado: valor, observacao: justificativa, usuarioNome, item: linha.bruto });
      return;
    }
    if (linha.fonte === 'PENDENCIA_AUDITORIA') {
      const valor = Number(String(campo(linha.chaveLinha, 'valor', String(linha.excedente))).replace(',', '.')) || 0;
      await decidirPendenciaExcedente(linha.bruto, { aprovar: autorizar, valorAprovado: valor, justificativa, usuario });
      return;
    }
    await decidirExcedenteLegado(linha.bruto, { aprovar: autorizar, justificativa, usuario });
  };

  const executar = async (k, acao, sucesso) => {
    setProcessando(k);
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

  const acaoLinha = (linha, acao) => {
    const k = linha.chaveLinha;
    const justificativa = campo(k, 'obs').trim();
    if (!justificativa) { setMensagem('Informe a justificativa (obrigatoria).'); return; }
    if (acao === 'vincular') {
      const viagem = (viagens[k] || []).find((v) => v.id === campo(k, 'viagemId'));
      if (!viagem) { setMensagem('Busque e escolha a viagem (DIST) do CT-e.'); return; }
      const passa = linha.valorCte > 0 && viagem.valorViagem > 0 && linha.valorCte > viagem.valorViagem;
      if (!window.confirm(`Vincular o CT-e ${linha.numeroCte || ''} a viagem ${viagem.dist} (${dinheiro(viagem.valorViagem)})?${passa ? `\n\nO CT-e (${dinheiro(linha.valorCte)}) passa do valor da viagem: na proxima auditoria o excedente volta para esta fila.` : ''}`)) return;
      executar(k, () => responderQuestionamentoComViagem(linha.bruto, viagem, { justificativa, usuario }),
        `CT-e ${linha.numeroCte || ''} vinculado a ${viagem.dist}. A auditoria passa a calcular pela viagem na proxima reauditoria.`);
      return;
    }
    if (acao === 'devolver') {
      if (!window.confirm('Devolver para a Auditoria (CT-e nao e de viagem da operacao / sem DIST)?')) return;
      executar(k, () => devolverQuestionamentoAuditoria(linha.bruto, { justificativa, usuario }), 'Devolvido para a Auditoria.');
      return;
    }
    const autorizar = acao === 'autorizar';
    executar(k, () => decidirExcedente(linha, autorizar, justificativa),
      autorizar ? `Excedente do CT-e ${linha.numeroCte || ''} autorizado — sai da divergencia na proxima reauditoria da fatura.` : 'Excedente recusado.');
  };

  const decidirEmMassa = async (autorizar) => {
    if (!marcadosVisiveis.length) { setMensagem('Marque ao menos um excedente.'); return; }
    if (!justificativaMassa.trim()) { setMensagem('Informe a justificativa em massa (obrigatoria).'); return; }
    if (!window.confirm(`${autorizar ? 'Autorizar' : 'Recusar'} ${marcadosVisiveis.length} excedente(s) com a mesma justificativa?`)) return;
    setProcessando('massa');
    setMensagem('');
    let ok = 0;
    const falhas = [];
    for (const linha of marcadosVisiveis) {
      try { await decidirExcedente(linha, autorizar, justificativaMassa.trim()); ok += 1; } catch (error) { falhas.push(`${linha.numeroCte || linha.chaveLinha}: ${error.message || error}`); }
    }
    setMensagem(`${autorizar ? 'Autorizados' : 'Recusados'} ${ok} de ${marcadosVisiveis.length}.${falhas.length ? ` Falharam: ${falhas.slice(0, 5).join(' | ')}` : ''}`);
    setMarcados([]);
    setJustificativaMassa('');
    setProcessando('');
    await carregar();
  };

  return (
    <div className="table-card">
      <div className="summary-strip audit-summary-grid" style={{ marginBottom: 8 }}>
        <div className="summary-card audit-kpi" style={{ borderLeft: `4px solid ${TIPOS.DIST.cor}` }}><span>Informar DIST</span><strong>{contagem.dist}</strong><small>Auditoria pede a viagem do CT-e</small></div>
        <div className="summary-card audit-kpi" style={{ borderLeft: `4px solid ${TIPOS.EXCEDENTE.cor}` }}><span>Excedentes</span><strong>{contagem.excedente}</strong><small>{dinheiro(contagem.valor)} acima do saldo da viagem</small></div>
      </div>
      <div className="audit-action-bar" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <select value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)}>
          <option value="">Todos os tipos</option>
          <option value="DIST">Informar DIST</option>
          <option value="EXCEDENTE">Excedente</option>
        </select>
        <select value={filtroTransp} onChange={(e) => setFiltroTransp(e.target.value)}>
          <option value="">Todas as transportadoras</option>
          {transportadoras.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <input style={{ flex: '1 1 240px' }} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar CT-e, DIST, fatura, cidade, solicitante..." />
        <button className="btn-secondary" onClick={carregar} disabled={carregando}>{carregando ? 'Atualizando...' : '↻ Atualizar'}</button>
        <span style={{ fontSize: 12 }}>{filtradas.length} de {linhas.length} na tela</span>
      </div>
      {marcaveis.length > 0 && (
        <div className="audit-action-bar" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span>{marcadosVisiveis.length} excedente(s) marcado(s)</span>
          <input style={{ flex: '1 1 320px' }} value={justificativaMassa} onChange={(e) => setJustificativaMassa(e.target.value)} placeholder="Justificativa em massa (obrigatoria) — vale para os excedentes marcados" />
          <button className="btn-primary" disabled={processando === 'massa' || !marcadosVisiveis.length} onClick={() => decidirEmMassa(true)}>Autorizar marcados</button>
          <button className="btn-secondary" disabled={processando === 'massa' || !marcadosVisiveis.length} onClick={() => decidirEmMassa(false)}>Recusar marcados</button>
        </div>
      )}
      {erro && <div className="hint-box compact error-text">{erro}</div>}
      {mensagem && <div className="hint-box compact">{mensagem}</div>}

      <div className="sim-analise-tabela-wrap">
        <table className="sim-analise-tabela">
          <thead>
            <tr>
              <th><input type="checkbox" checked={todosMarcados} onChange={alternarTodos} title="Marcar todos os excedentes visiveis" /></th>
              <th>Tipo</th><th>Aguardando</th><th>Solicitante</th><th>CT-e / Fatura</th><th>Emissão</th><th>NF</th><th>Transportadora</th><th>Origem → Destino</th>
              <th>Valor CT-e</th><th>Viagem (DIST)</th><th>Valor viagem / saldo</th><th>Excedente</th><th>Pedido da auditoria</th>
              <th>Decisao</th><th>Justificativa *</th><th />
            </tr>
          </thead>
          <tbody>
            {filtradas.map((l) => {
              const k = l.chaveLinha;
              const lista = viagens[k];
              const ocupado = processando === k;
              return (
                <tr key={k}>
                  <td>{l.tipo === 'EXCEDENTE' && <input type="checkbox" checked={marcados.includes(k)} onChange={() => alternar(k)} />}</td>
                  <td><strong style={{ color: TIPOS[l.tipo].cor, whiteSpace: 'nowrap' }}>{TIPOS[l.tipo].rotulo}</strong>{l.fonte === 'LEGADO' && <small style={{ display: 'block' }}>lancamento antigo</small>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}><strong style={{ color: diasDesde(l.abertoEm) > 1 ? '#9b1111' : undefined }}>{diasDesde(l.abertoEm)} dia(s)</strong><small style={{ display: 'block' }}>{data(l.abertoEm)}</small></td>
                  <td>{l.abertoPor || '-'}{l.copias > 1 && <small style={{ display: 'block' }}>{l.copias} pedidos iguais</small>}</td>
                  <td style={{ fontSize: 11 }}><strong style={{ fontSize: 13 }}>{l.numeroCte || '-'}</strong>{l.chaveCte && <div>{l.chaveCte}</div>}{l.fatura && <div>Fatura {l.fatura}</div>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{data(dadosCte.get(l.chaveCte)?.dataEmissao)}</td>
                  <td style={{ fontSize: 11 }}>{(() => { const chNf = dadosCte.get(l.chaveCte)?.chaveNfe || (l.fonte === 'AUTORIZACAO' ? l.bruto?.chave_nfe : ''); const num = nfNumero(chNf); return chNf ? <><strong style={{ color: '#b91c1c', fontSize: 13 }}>{num || '-'}</strong><div>{chNf}</div></> : '-'; })()}</td>
                  <td>{l.transportadora || '-'}</td>
                  <td>{l.origem || '-'} → {l.destino || '-'}</td>
                  <td>{dinheiro(l.valorCte)}</td>
                  <td style={{ minWidth: l.tipo === 'DIST' ? 240 : undefined }}>
                    {l.tipo === 'EXCEDENTE' ? <strong>{l.dist || '-'}</strong> : (
                      <>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <input style={{ width: 130 }} value={campo(k, 'dist')} onChange={(e) => editar(k, 'dist', e.target.value)} placeholder="DIST (vazio = pelo CT-e)" />
                          <button className="btn-secondary" disabled={processando === `busca-${k}`} onClick={() => procurarViagens(l)}>{processando === `busca-${k}` ? '...' : 'Buscar'}</button>
                        </div>
                        {Array.isArray(lista) && (lista.length ? (
                          <select style={{ marginTop: 4, width: '100%' }} value={campo(k, 'viagemId')} onChange={(e) => editar(k, 'viagemId', e.target.value)}>
                            <option value="">Escolha a viagem...</option>
                            {lista.map((v) => <option key={v.id} value={v.id}>{v.dist} · {v.transportadora} · {v.origem} → {v.destino} · {v.tipo_veiculo || ''} · {dinheiro(v.valorViagem)}</option>)}
                          </select>
                        ) : <small style={{ display: 'block', color: '#9b1111' }}>Nenhuma viagem encontrada. Digite a DIST e busque de novo.</small>)}
                      </>
                    )}
                  </td>
                  <td>{l.tipo === 'EXCEDENTE' ? <>{l.valorViagem > 0 ? dinheiro(l.valorViagem) : '-'}<small style={{ display: 'block' }}>saldo {dinheiro(l.saldo)}</small></> : '-'}</td>
                  <td>{l.tipo === 'EXCEDENTE' ? <strong style={{ color: '#9b1111' }}>{dinheiro(l.excedente)}</strong> : '-'}</td>
                  <td style={{ maxWidth: 280, fontSize: 12 }}>{l.pedido || '-'}</td>
                  <td>
                    {(l.fonte === 'AUTORIZACAO' || l.fonte === 'PENDENCIA_AUDITORIA') && <input style={{ width: 90 }} title="Valor autorizado" value={campo(k, 'valor', String(l.excedente))} onChange={(e) => editar(k, 'valor', e.target.value)} />}
                    {l.fonte === 'LEGADO' && <small>aprova o excedente inteiro</small>}
                    {l.tipo === 'DIST' && <small>escolha a viagem</small>}
                  </td>
                  <td><input value={campo(k, 'obs')} onChange={(e) => editar(k, 'obs', e.target.value)} placeholder="Justificativa (obrigatoria)" /></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {l.tipo === 'DIST' ? (
                      <>
                        <button className="btn-primary" disabled={ocupado} onClick={() => acaoLinha(l, 'vincular')}>Vincular DIST</button>{' '}
                        <button className="btn-secondary" disabled={ocupado} onClick={() => acaoLinha(l, 'devolver')}>Devolver</button>
                      </>
                    ) : (
                      <>
                        <button className="btn-primary" disabled={ocupado} onClick={() => acaoLinha(l, 'autorizar')}>Autorizar</button>{' '}
                        <button className="btn-secondary" disabled={ocupado} onClick={() => acaoLinha(l, 'recusar')}>Recusar</button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
            {!filtradas.length && <tr><td colSpan={17}>{carregando ? 'Carregando...' : linhas.length ? 'Nada com esses filtros.' : 'Nada aguardando a Operacao.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
