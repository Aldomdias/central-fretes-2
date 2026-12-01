import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { devolverParaFila, listarFilaReprocessar } from '../../services/reprocessarChavesService';
import { carregarCadastroPorRaiz } from '../../services/transportadoraCnpjsService';

// Fila de XML do robo de partidas: CT-e cujo XML foi enviado a Verum pela fatura (painel "CT-es sem chave no
// OMS"). O robo do PC reprocessa as chaves na ZMMCTE_PED_LOG (lotes de 10, ate 100 por rodada) e marca
// ESCRITURADO quando a partida (MIRO) aparece; sem partida em 24h, SEM_PARTIDA.

const PERIODOS = [
  { chave: 'hoje', rotulo: 'Hoje', dias: 0 },
  { chave: '7', rotulo: '7 dias', dias: 7 },
  { chave: '30', rotulo: '30 dias', dias: 30 },
  { chave: 'tudo', rotulo: 'Tudo', dias: null },
];
const ROTULO = { PENDENTE: 'Na fila', ESCRITURADO: 'Escriturado', SEM_PARTIDA: 'Sem partida' };
const COR = { PENDENTE: '#b45309', ESCRITURADO: '#15803d', SEM_PARTIDA: '#b91c1c' };

function desdeDoPeriodo(chave) {
  const p = PERIODOS.find((x) => x.chave === chave);
  if (!p || p.dias === null) return null;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - p.dias);
  return d.toISOString();
}

const dataHora = (v) => (v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-');
const raiz = (cnpj) => String(cnpj || '').replace(/\D/g, '').padStart(14, '0').slice(0, 8);

function duracao(ms) {
  if (!(ms > 0)) return '-';
  const min = Math.round(ms / 60000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return `${h}h${String(min % 60).padStart(2, '0')}`;
}

function contar(linhas) {
  const c = { total: linhas.length, ESCRITURADO: 0, PENDENTE: 0, SEM_PARTIDA: 0 };
  linhas.forEach((l) => { c[l.status] = (c[l.status] || 0) + 1; });
  return c;
}

export default function FilaXmlRobo() {
  const [periodo, setPeriodo] = useState('hoje');
  const [linhas, setLinhas] = useState([]);
  const [nomes, setNomes] = useState(new Map());
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [aberta, setAberta] = useState('');
  const [msg, setMsg] = useState('');

  const carregar = useCallback(async () => {
    setCarregando(true); setErro('');
    try {
      setLinhas(await listarFilaReprocessar({ desde: desdeDoPeriodo(periodo) }));
    } catch (e) { setErro(e.message); } finally { setCarregando(false); }
  }, [periodo]);

  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => {
    carregarCadastroPorRaiz().then((m) => setNomes(new Map([...m].map(([r, v]) => [r, v.nome])))).catch(() => {});
  }, []);

  const resumo = useMemo(() => {
    const c = contar(linhas);
    const ultimaTentativa = linhas.map((l) => l.ultima_tentativa).filter(Boolean).sort().pop() || null;
    const tempos = linhas.filter((l) => l.status === 'ESCRITURADO' && l.atualizado_em && l.criado_em)
      .map((l) => new Date(l.atualizado_em) - new Date(l.criado_em)).filter((t) => t > 0).sort((a, b) => a - b);
    const mediana = tempos.length ? tempos[Math.floor(tempos.length / 2)] : null;
    return { ...c, ultimaTentativa, mediana };
  }, [linhas]);

  // Uma linha por envio: fatura + quem enviou (a mesma fatura enviada de novo fica junta).
  const porFatura = useMemo(() => {
    const grupos = new Map();
    linhas.forEach((l) => {
      const k = `${l.numero_fatura || '-'}|${raiz(l.cnpj_emitente)}`;
      if (!grupos.has(k)) grupos.set(k, { chave: k, fatura: l.numero_fatura || '-', raiz: raiz(l.cnpj_emitente), cnpj: l.cnpj_emitente, por: new Set(), primeiro: l.criado_em, ultimaTentativa: null, linhas: [] });
      const g = grupos.get(k);
      g.linhas.push(l);
      if (l.criado_por) g.por.add(l.criado_por);
      if (l.criado_em < g.primeiro) g.primeiro = l.criado_em;
      if (l.ultima_tentativa && (!g.ultimaTentativa || l.ultima_tentativa > g.ultimaTentativa)) g.ultimaTentativa = l.ultima_tentativa;
    });
    return [...grupos.values()].map((g) => ({ ...g, ...contar(g.linhas) }))
      // pendencias primeiro, depois as mais recentes
      .sort((a, b) => ((b.PENDENTE + b.SEM_PARTIDA > 0) - (a.PENDENTE + a.SEM_PARTIDA > 0)) || String(b.primeiro).localeCompare(String(a.primeiro)));
  }, [linhas]);

  const problemas = useMemo(() => linhas.filter((l) => l.status !== 'ESCRITURADO')
    .sort((a, b) => (a.status === 'SEM_PARTIDA' ? -1 : 1) - (b.status === 'SEM_PARTIDA' ? -1 : 1)), [linhas]);

  const tentarDeNovo = async (chaves) => {
    if (!chaves.length) return;
    if (!window.confirm(`Devolver ${chaves.length} CT-e(s) para a fila do robô? Ele tenta de novo na próxima rodada (até ~5 min), por mais 24h.`)) return;
    try {
      const n = await devolverParaFila(chaves);
      setMsg(`${n} CT-e(s) devolvido(s) para a fila.`);
      carregar();
    } catch (e) { setMsg(e.message); }
  };

  const nomeTransportadora = (r) => nomes.get(r) || '';
  const pct = resumo.total ? Math.round((resumo.ESCRITURADO / resumo.total) * 100) : 0;

  return (
    <div className="page-stack">
      <div className="panel-card">
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <strong>Período (data de envio do XML):</strong>
          {PERIODOS.map((p) => (
            <button key={p.chave} type="button" className={p.chave === periodo ? 'btn-primary' : 'btn-secondary'} onClick={() => setPeriodo(p.chave)}>{p.rotulo}</button>
          ))}
          <button type="button" className="btn-secondary" onClick={carregar} disabled={carregando}>{carregando ? 'Atualizando...' : 'Atualizar'}</button>
          <span style={{ color: '#475569', fontSize: 13 }}>
            Última tentativa do robô: <strong>{dataHora(resumo.ultimaTentativa)}</strong>
          </span>
        </div>
        {erro && <p className="error-text">{erro}</p>}
        {msg && <p>{msg}</p>}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginTop: 12 }}>
          {[
            { rotulo: 'Enviados para a fila', valor: resumo.total, cor: '#0f172a' },
            { rotulo: `Escriturados (${pct}%)`, valor: resumo.ESCRITURADO, cor: COR.ESCRITURADO },
            { rotulo: 'Na fila (pendentes)', valor: resumo.PENDENTE, cor: COR.PENDENTE },
            { rotulo: 'Sem partida (24h)', valor: resumo.SEM_PARTIDA, cor: COR.SEM_PARTIDA },
            { rotulo: 'Tempo típico até escriturar', valor: duracao(resumo.mediana), cor: '#0f172a' },
          ].map((k) => (
            <div key={k.rotulo} className="panel-card" style={{ padding: 12, margin: 0 }}>
              <div style={{ fontSize: 12, color: '#475569' }}>{k.rotulo}</div>
              <div style={{ fontSize: 24, fontWeight: 700, color: k.cor }}>{typeof k.valor === 'number' ? k.valor.toLocaleString('pt-BR') : k.valor}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="panel-card">
        <div className="panel-title">Por fatura</div>
        {!porFatura.length ? <p>{carregando ? 'Carregando...' : 'Nenhum XML enviado para a fila no período.'}</p> : (
          <table className="data-table" style={{ width: '100%', fontSize: 13 }}>
            <thead>
              <tr><th>Enviado em</th><th>Fatura</th><th>Transportadora</th><th>Enviado por</th><th>CT-es</th><th>Escriturados</th><th>Na fila</th><th>Sem partida</th><th>Última tentativa</th><th /></tr>
            </thead>
            <tbody>
              {porFatura.map((g) => (
                <Fragment key={g.chave}>
                  <tr>
                    <td>{dataHora(g.primeiro)}</td>
                    <td><strong>{g.fatura}</strong></td>
                    <td title={g.cnpj}>{nomeTransportadora(g.raiz) || g.cnpj}</td>
                    <td>{[...g.por].join(', ') || '-'}</td>
                    <td>{g.total}</td>
                    <td style={{ color: COR.ESCRITURADO }}>{g.ESCRITURADO}</td>
                    <td style={{ color: g.PENDENTE ? COR.PENDENTE : undefined }}>{g.PENDENTE}</td>
                    <td style={{ color: g.SEM_PARTIDA ? COR.SEM_PARTIDA : undefined }}>{g.SEM_PARTIDA}</td>
                    <td>{dataHora(g.ultimaTentativa)}</td>
                    <td><button type="button" className="btn-secondary" onClick={() => setAberta(aberta === g.chave ? '' : g.chave)}>{aberta === g.chave ? 'Fechar' : 'Ver CT-es'}</button></td>
                  </tr>
                  {aberta === g.chave && (
                    <tr>
                      <td colSpan={10}>
                        <table className="data-table" style={{ width: '100%', fontSize: 12 }}>
                          <thead><tr><th>CT-e</th><th>Situação</th><th>MIRO</th><th>Lançamento</th><th>Tentativas</th><th>Motivo</th></tr></thead>
                          <tbody>
                            {g.linhas.map((l) => (
                              <tr key={l.chave_cte} title={l.chave_cte}>
                                <td>{l.numero_cte}-{l.serie_cte}</td>
                                <td style={{ color: COR[l.status] }}>{ROTULO[l.status] || l.status}</td>
                                <td>{l.miro || '-'}</td>
                                <td>{l.data_lancamento ? l.data_lancamento.split('-').reverse().join('/') : '-'}</td>
                                <td>{l.tentativas}</td>
                                <td>{l.motivo || ''}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="panel-card">
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="panel-title" style={{ margin: 0 }}>Pendências ({problemas.length})</div>
          {problemas.some((l) => l.status === 'SEM_PARTIDA') && (
            <button type="button" className="btn-primary" onClick={() => tentarDeNovo(problemas.filter((l) => l.status === 'SEM_PARTIDA').map((l) => l.chave_cte))}>
              Tentar de novo os “sem partida”
            </button>
          )}
        </div>
        <p style={{ fontSize: 12, color: '#475569' }}>
          “Nenhum registro encontrado” = o XML ainda não chegou ao log da ZMMCTE_PED_LOG (a Verum ainda não passou para o SAP); o robô continua tentando por 24h.
        </p>
        {!problemas.length ? <p>Nenhuma pendência no período.</p> : (
          <table className="data-table" style={{ width: '100%', fontSize: 12 }}>
            <thead><tr><th>CT-e</th><th>Fatura</th><th>Transportadora</th><th>Situação</th><th>Tentativas</th><th>Última tentativa</th><th>Motivo</th><th /></tr></thead>
            <tbody>
              {problemas.slice(0, 500).map((l) => (
                <tr key={l.chave_cte} title={l.chave_cte}>
                  <td>{l.numero_cte}-{l.serie_cte}</td>
                  <td>{l.numero_fatura || '-'}</td>
                  <td>{nomeTransportadora(raiz(l.cnpj_emitente)) || l.cnpj_emitente}</td>
                  <td style={{ color: COR[l.status] }}>{ROTULO[l.status] || l.status}</td>
                  <td>{l.tentativas}</td>
                  <td>{dataHora(l.ultima_tentativa)}</td>
                  <td>{l.motivo || ''}</td>
                  <td>{l.status === 'SEM_PARTIDA' && <button type="button" className="btn-secondary" onClick={() => tentarDeNovo([l.chave_cte])}>Tentar de novo</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
