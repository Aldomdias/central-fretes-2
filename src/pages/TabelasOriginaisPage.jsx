import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  enviarTabelaFisica,
  formatarTamanho,
  listarTodasTabelasFisicas,
  removerTabelaFisica,
  urlTabelaFisica,
} from '../services/tabelasFisicasService';

function canaisOrigem(origem = {}) {
  const raw = Array.isArray(origem.canal) ? origem.canal.join('+') : String(origem.canal || 'ATACADO');
  if (raw.toUpperCase() === 'AMBOS') return ['ATACADO', 'B2C'];
  return raw.split('+').map((c) => c.trim().toUpperCase()).filter(Boolean);
}

function BarraProgresso({ pct }) {
  const cor = pct === 100 ? '#16a34a' : pct >= 50 ? '#d97706' : '#dc2626';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ flex: 1, height: 6, background: '#e2e8f0', borderRadius: 3, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: cor, borderRadius: 3, transition: 'width .3s' }} />
      </div>
      <span style={{ fontSize: 11, fontWeight: 700, color: cor, minWidth: 32, textAlign: 'right' }}>{pct}%</span>
    </div>
  );
}

function CardResumo({ label, valor, cor }) {
  return (
    <div style={{ padding: '12px 20px', background: '#fff', border: '1px solid var(--border)', borderRadius: 8, minWidth: 120 }}>
      <div style={{ fontSize: 22, fontWeight: 700, color: cor || 'var(--text)' }}>{valor}</div>
      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>{label}</div>
    </div>
  );
}

const CANAIS = ['TODOS', 'B2C', 'ATACADO', 'AMBOS'];

function CoberturaLista({ cobertura, canalFiltro, todasTabelas, origemCanalMap, onRemover }) {
  const [abertos, setAbertos] = useState({});

  const toggle = (id) => setAbertos((prev) => ({ ...prev, [id]: !prev[id] }));

  const arquivosDaTransp = (transpId) =>
    todasTabelas.filter((tab) => tab.transportadora_id === String(transpId));

  const icone = (item) => {
    if (/pdf/i.test(item.tipo_mime || '')) return '📄';
    if (/sheet|excel|xls/i.test(item.tipo_mime || '')) return '📊';
    return '📎';
  };

  if (cobertura.length === 0) {
    return (
      <div style={{ color: 'var(--muted)', fontSize: 13 }}>
        {canalFiltro !== 'TODOS' ? `Nenhuma transportadora com origens ${canalFiltro}.` : 'Nenhuma transportadora com origens cadastradas.'}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {cobertura.map((t) => {
        const aberto = !!abertos[t.id];
        const arquivos = arquivosDaTransp(t.id);
        return (
          <div
            key={t.id}
            style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}
          >
            <div
              style={{ padding: '12px 16px', cursor: 'pointer', userSelect: 'none' }}
              onClick={() => toggle(t.id)}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 6 }}>
                <span style={{ fontSize: 13, color: 'var(--muted)', width: 16 }}>{aberto ? '▾' : '▸'}</span>
                <div style={{ flex: 1 }}>
                  <strong style={{ fontSize: 14 }}>{t.nome}</strong>
                  <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--muted)' }}>
                    {t.comTabela}/{t.totalOrigens} origem(ns) com tabela · {t.arquivos} arquivo(s)
                  </span>
                </div>
              </div>
              <div style={{ paddingLeft: 28 }}>
                <BarraProgresso pct={t.pct} />
                {t.origensSemTabela.length > 0 && (
                  <div style={{ marginTop: 6, fontSize: 11, color: 'var(--muted)' }}>
                    <span style={{ color: '#dc2626', fontWeight: 600 }}>Sem tabela: </span>
                    {t.origensSemTabela.join(', ')}
                  </div>
                )}
              </div>
            </div>

            {aberto && (
              <div style={{ borderTop: '1px solid var(--border)', padding: '10px 16px', background: '#f8fafc' }}>
                {arquivos.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>Nenhum arquivo cadastrado para esta transportadora.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {arquivos.map((item) => {
                      const canais = origemCanalMap[item.transportadora_id]?.[item.origem];
                      return (
                        <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', background: '#fff', border: '1px solid var(--border)', borderRadius: 6 }}>
                          <span style={{ fontSize: 16 }}>{icone(item)}</span>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 12, fontWeight: 600, display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                              {item.origem && (
                                <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: '#e0f2fe', color: '#0369a1' }}>
                                  {item.origem}
                                </span>
                              )}
                              {canais && canais.map((c) => (
                                <span key={c} style={{ fontSize: 10, fontWeight: 700, padding: '1px 5px', borderRadius: 999, background: c === 'B2C' ? '#fce7f3' : '#ecfdf5', color: c === 'B2C' ? '#be185d' : '#065f46' }}>
                                  {c}
                                </span>
                              ))}
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.nome_arquivo}</span>
                            </div>
                            <div style={{ fontSize: 10, color: 'var(--muted)' }}>
                              {item.data_documento ? `Vigência: ${item.data_documento} · ` : ''}
                              {formatarTamanho(item.tamanho_bytes)}
                              {` · ${new Date(item.enviado_em).toLocaleDateString('pt-BR')}`}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ fontSize: 11, padding: '2px 8px', whiteSpace: 'nowrap' }}
                            onClick={() => { const url = urlTabelaFisica(item.caminho_storage); if (url) window.open(url, '_blank'); }}
                          >
                            Abrir
                          </button>
                          <button
                            type="button"
                            className="btn-danger-sm"
                            style={{ fontSize: 11, padding: '2px 8px' }}
                            onClick={() => onRemover(item)}
                          >
                            Remover
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function TabelasOriginaisPage({ transportadoras = [] }) {
  const [todasTabelas, setTodasTabelas] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [busca, setBusca] = useState('');
  const [view, setView] = useState('lista');
  const [canalFiltro, setCanalFiltro] = useState('TODOS');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadTransp, setUploadTransp] = useState('');
  const [uploadOrigem, setUploadOrigem] = useState('');
  const [uploadData, setUploadData] = useState('');
  const inputRef = useRef(null);

  const carregar = async () => {
    setCarregando(true);
    try {
      const lista = await listarTodasTabelasFisicas();
      setTodasTabelas(lista);
    } catch (e) {
      setFeedback(e.message || 'Erro ao carregar.');
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => { carregar(); }, []);

  const transpMap = useMemo(() => {
    const m = {};
    transportadoras.forEach((t) => { m[String(t.id)] = t; });
    return m;
  }, [transportadoras]);

  // Map: transpId -> { cidade -> canais[] }
  const origemCanalMap = useMemo(() => {
    const m = {};
    transportadoras.forEach((t) => {
      const sub = {};
      (t.origens || []).forEach((o) => {
        if (o.cidade) sub[o.cidade] = canaisOrigem(o);
      });
      m[String(t.id)] = sub;
    });
    return m;
  }, [transportadoras]);

  function itemCanais(item) {
    return origemCanalMap[item.transportadora_id]?.[item.origem] || null;
  }

  function itemMatchCanal(item, canal) {
    if (canal === 'TODOS') return true;
    const canais = itemCanais(item);
    if (!canais) return true; // sem dados, não filtra
    return canais.includes(canal);
  }

  const filtradas = useMemo(() => {
    if (!todasTabelas) return [];
    return todasTabelas.filter((t) => {
      if (!itemMatchCanal(t, canalFiltro)) return false;
      if (!busca.trim()) return true;
      const q = busca.toLowerCase();
      return (
        t.transportadora_nome?.toLowerCase().includes(q) ||
        t.origem?.toLowerCase().includes(q) ||
        t.nome_arquivo?.toLowerCase().includes(q)
      );
    });
  }, [todasTabelas, busca, canalFiltro, origemCanalMap]);

  const cobertura = useMemo(() => {
    if (!transportadoras.length || !todasTabelas) return [];
    return transportadoras
      .map((t) => {
        const origens = t.origens || [];
        // filtra origens pelo canal selecionado
        const origensFiltradas = canalFiltro === 'TODOS'
          ? origens
          : origens.filter((o) => canaisOrigem(o).includes(canalFiltro));
        const origensUnicas = [...new Set(origensFiltradas.map((o) => o.cidade).filter(Boolean))];
        if (origensUnicas.length === 0) return null;

        const tabelasTransp = todasTabelas.filter((tab) => tab.transportadora_id === String(t.id));
        const origensComTabela = new Set(
          tabelasTransp
            .filter((tab) => canalFiltro === 'TODOS' || itemMatchCanal(tab, canalFiltro))
            .map((tab) => tab.origem)
            .filter(Boolean),
        );
        const origensSemTabela = origensUnicas.filter((o) => !origensComTabela.has(o));
        const pct = origensUnicas.length ? Math.round((origensComTabela.size / origensUnicas.length) * 100) : 0;
        return {
          id: t.id,
          nome: t.nome,
          totalOrigens: origensUnicas.length,
          comTabela: origensComTabela.size,
          semTabela: origensSemTabela.length,
          origensSemTabela,
          arquivos: tabelasTransp.length,
          pct,
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.pct - b.pct);
  }, [transportadoras, todasTabelas, canalFiltro, origemCanalMap]);

  const resumo = useMemo(() => {
    if (!todasTabelas) return null;
    const base = canalFiltro === 'TODOS' ? todasTabelas : todasTabelas.filter((t) => itemMatchCanal(t, canalFiltro));
    const transpComTabela = new Set(base.map((t) => t.transportadora_id)).size;
    const transpSemTabela = transportadoras.filter((t) => {
      const temOrigemNoCanal = canalFiltro === 'TODOS'
        ? (t.origens || []).length > 0
        : (t.origens || []).some((o) => canaisOrigem(o).includes(canalFiltro));
      if (!temOrigemNoCanal) return false;
      return !base.some((tab) => tab.transportadora_id === String(t.id));
    }).length;
    return { arquivos: base.length, transpComTabela, transpSemTabela };
  }, [todasTabelas, transportadoras, canalFiltro, origemCanalMap]);

  const origensDisponiveis = useMemo(() => {
    if (!uploadTransp) return [];
    const t = transpMap[uploadTransp];
    if (!t) return [];
    return [...new Set((t.origens || []).map((o) => o.cidade).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [uploadTransp, transpMap]);

  const transpOrdenadas = useMemo(
    () => [...transportadoras].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [transportadoras],
  );

  const remover = async (item) => {
    if (!window.confirm(`Remover "${item.nome_arquivo}"? Essa ação não pode ser desfeita.`)) return;
    try {
      await removerTabelaFisica(item.id, item.caminho_storage);
      await carregar();
      setFeedback(`"${item.nome_arquivo}" removido.`);
    } catch (e) {
      setFeedback(e.message || 'Erro ao remover.');
    }
  };

  const enviar = async (event) => {
    const arquivos = Array.from(event.target.files || []);
    if (!arquivos.length) return;
    event.target.value = '';
    if (!uploadTransp) { setFeedback('Selecione a transportadora.'); return; }
    if (!uploadOrigem.trim()) { setFeedback('Informe a origem.'); return; }
    setCarregando(true);
    const t = transpMap[uploadTransp];
    const erros = [];
    for (const arq of arquivos) {
      setFeedback(`Enviando "${arq.name}"...`);
      try {
        // eslint-disable-next-line no-await-in-loop
        await enviarTabelaFisica(uploadTransp, t?.nome || uploadTransp, arq, {
          origem: uploadOrigem,
          dataDocumento: uploadData,
        });
      } catch (e) {
        erros.push(`${arq.name}: ${e.message}`);
      }
    }
    setUploadOrigem('');
    setUploadData('');
    await carregar();
    setFeedback(erros.length ? `Erros: ${erros.join(' | ')}` : `${arquivos.length} arquivo(s) enviado(s) com sucesso.`);
  };

  const icone = (item) => {
    if (/pdf/i.test(item.tipo_mime || '')) return '📄';
    if (/sheet|excel|xls/i.test(item.tipo_mime || '')) return '📊';
    return '📎';
  };

  return (
    <div className="page-shell">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <div>
          <h1 style={{ margin: 0 }}>Tabelas Originais</h1>
          <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }}>
            Arquivos originais (PDF, XLS, XLSX…) recebidos das transportadoras.
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={() => setUploadOpen((v) => !v)}>
          {uploadOpen ? 'Cancelar' : '+ Anexar tabela'}
        </button>
      </div>

      {uploadOpen && (
        <div className="form-card" style={{ marginBottom: 16, padding: 16, background: '#f8fafc' }}>
          <strong style={{ fontSize: 14 }}>Anexar nova tabela</strong>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12, alignItems: 'flex-end' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 12, color: 'var(--muted)' }}>Transportadora *</label>
              <select
                value={uploadTransp}
                onChange={(e) => { setUploadTransp(e.target.value); setUploadOrigem(''); }}
                style={{ fontSize: 13, padding: '5px 8px', border: '1px solid var(--border)', borderRadius: 4, minWidth: 200 }}
              >
                <option value="">Selecione…</option>
                {transpOrdenadas.map((t) => (
                  <option key={t.id} value={String(t.id)}>{t.nome}</option>
                ))}
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 12, color: 'var(--muted)' }}>Origem *</label>
              {origensDisponiveis.length > 0 ? (
                <select
                  value={uploadOrigem}
                  onChange={(e) => setUploadOrigem(e.target.value)}
                  style={{ fontSize: 13, padding: '5px 8px', border: '1px solid var(--border)', borderRadius: 4, minWidth: 160 }}
                >
                  <option value="">Selecione…</option>
                  {origensDisponiveis.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <input
                  type="text"
                  value={uploadOrigem}
                  onChange={(e) => setUploadOrigem(e.target.value)}
                  placeholder="Ex: Itajaí"
                  style={{ fontSize: 13, padding: '5px 8px', border: '1px solid var(--border)', borderRadius: 4, minWidth: 160 }}
                />
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 12, color: 'var(--muted)' }}>Vigência</label>
              <input
                type="date"
                value={uploadData}
                onChange={(e) => setUploadData(e.target.value)}
                style={{ fontSize: 13, padding: '5px 8px', border: '1px solid var(--border)', borderRadius: 4 }}
              />
            </div>
            <input ref={inputRef} type="file" multiple accept=".pdf,.xls,.xlsx,.csv,.doc,.docx" style={{ display: 'none' }} onChange={enviar} />
            <button
              type="button"
              className="btn-secondary"
              disabled={carregando || !uploadTransp || !uploadOrigem.trim()}
              title={!uploadTransp ? 'Selecione a transportadora' : !uploadOrigem.trim() ? 'Informe a origem' : undefined}
              onClick={() => inputRef.current?.click()}
            >
              Escolher arquivo(s)
            </button>
          </div>
        </div>
      )}

      {feedback ? (
        <div style={{ marginBottom: 12, fontSize: 13, color: feedback.startsWith('Erro') ? 'var(--danger)' : 'var(--success)' }}>
          {feedback}
        </div>
      ) : null}

      {/* Filtro de canal */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
        {CANAIS.map((c) => (
          <button
            key={c}
            type="button"
            className={canalFiltro === c ? 'tab-btn active' : 'tab-btn'}
            onClick={() => setCanalFiltro(c)}
          >
            {c === 'TODOS' ? 'Todos os canais' : c}
          </button>
        ))}
      </div>

      {resumo && (
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
          <CardResumo label="Arquivos" valor={resumo.arquivos} />
          <CardResumo label="Transportadoras com tabela" valor={resumo.transpComTabela} cor="#16a34a" />
          <CardResumo label="Transportadoras sem tabela" valor={resumo.transpSemTabela} cor={resumo.transpSemTabela > 0 ? '#dc2626' : '#16a34a'} />
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginBottom: 16, alignItems: 'center' }}>
        <button type="button" className={view === 'lista' ? 'tab-btn active' : 'tab-btn'} onClick={() => setView('lista')}>
          Lista de arquivos
        </button>
        <button type="button" className={view === 'cobertura' ? 'tab-btn active' : 'tab-btn'} onClick={() => setView('cobertura')}>
          Cobertura por transportadora
        </button>
        {view === 'lista' && (
          <input
            type="text"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar transportadora, origem ou arquivo…"
            style={{ marginLeft: 8, flex: 1, maxWidth: 400, fontSize: 13, padding: '5px 10px', border: '1px solid var(--border)', borderRadius: 6 }}
          />
        )}
      </div>

      {carregando && !todasTabelas && (
        <div style={{ color: 'var(--muted)', fontSize: 13 }}>Carregando…</div>
      )}

      {view === 'lista' && todasTabelas !== null && (
        <>
          {filtradas.length === 0 ? (
            <div style={{ color: 'var(--muted)', fontSize: 13 }}>
              {busca || canalFiltro !== 'TODOS' ? 'Nenhum resultado para o filtro.' : 'Nenhuma tabela cadastrada ainda.'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {filtradas.map((item) => {
                const canais = itemCanais(item);
                return (
                  <div
                    key={item.id}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10,
                      padding: '8px 14px', background: '#fff',
                      border: '1px solid var(--border)', borderRadius: 6,
                    }}
                  >
                    <span style={{ fontSize: 20 }}>{icone(item)}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        {item.origem && (
                          <span style={{ fontSize: 11, fontWeight: 700, padding: '1px 7px', borderRadius: 999, background: '#e0f2fe', color: '#0369a1' }}>
                            {item.origem}
                          </span>
                        )}
                        {canais && canais.map((c) => (
                          <span key={c} style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: c === 'B2C' ? '#fce7f3' : '#ecfdf5', color: c === 'B2C' ? '#be185d' : '#065f46' }}>
                            {c}
                          </span>
                        ))}
                        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.nome_arquivo}</span>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
                        <strong>{item.transportadora_nome}</strong>
                        {item.data_documento ? ` · Vigência: ${item.data_documento}` : ''}
                        {` · ${formatarTamanho(item.tamanho_bytes)}`}
                        {` · ${new Date(item.enviado_em).toLocaleDateString('pt-BR')}`}
                        {item.enviado_por ? ` · por ${item.enviado_por}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ fontSize: 11, padding: '3px 10px', whiteSpace: 'nowrap' }}
                      onClick={() => { const url = urlTabelaFisica(item.caminho_storage); if (url) window.open(url, '_blank'); }}
                    >
                      Abrir
                    </button>
                    <button
                      type="button"
                      className="btn-danger-sm"
                      style={{ fontSize: 11, padding: '3px 10px' }}
                      onClick={() => remover(item)}
                    >
                      Remover
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {view === 'cobertura' && todasTabelas !== null && (
        <CoberturaLista
          cobertura={cobertura}
          canalFiltro={canalFiltro}
          todasTabelas={todasTabelas}
          origemCanalMap={origemCanalMap}
          onRemover={remover}
        />
      )}
    </div>
  );
}
