import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  enviarTabelaFisica,
  formatarTamanho,
  listarTodasTabelasFisicas,
  removerTabelaFisica,
  urlTabelaFisica,
} from '../services/tabelasFisicasService';
import { criarPergunta } from '../services/iaPerguntasService';

function canaisOrigem(origem = {}) {
  const raw = Array.isArray(origem.canal) ? origem.canal.join('+') : String(origem.canal || 'ATACADO');
  if (raw.toUpperCase() === 'AMBOS') return ['ATACADO', 'B2C'];
  return raw.split('+').map((c) => c.trim().toUpperCase()).filter(Boolean);
}

function normalizarOrigem(str) {
  if (!str) return '';
  return str.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function CardResumo({ label, valor, cor }) {
  return (
    <div style={{ padding: '12px 20px', background: '#fff', border: '1px solid var(--border)', borderRadius: 8, minWidth: 120 }}>
      <div style={{ fontSize: 22, fontWeight: 700, color: cor || 'var(--text)' }}>{valor}</div>
      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>{label}</div>
    </div>
  );
}

function PilhaCanal({ canais }) {
  if (!canais || canais.length === 0) return null;
  return canais.map((c) => (
    <span key={c} style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: c === 'B2C' ? '#fce7f3' : '#ecfdf5', color: c === 'B2C' ? '#be185d' : '#065f46' }}>
      {c}
    </span>
  ));
}

function Breadcrumb({ items }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 16, fontSize: 13, flexWrap: 'wrap' }}>
      {items.map((item, i) => (
        <React.Fragment key={i}>
          {i > 0 && <span style={{ color: 'var(--muted)' }}>›</span>}
          {item.onClick ? (
            <button type="button" onClick={item.onClick}
              style={{ background: 'none', border: 'none', padding: 0, color: 'var(--accent)', cursor: 'pointer', fontSize: 13, fontWeight: 500 }}>
              {item.label}
            </button>
          ) : (
            <span style={{ fontWeight: 600 }}>{item.label}</span>
          )}
        </React.Fragment>
      ))}
    </div>
  );
}

function LinhaArquivo({ item, canais, selecionado, onToggle }) {
  const icone = /pdf/i.test(item.tipo_mime || '') ? '📄' : /sheet|excel|xls/i.test(item.tipo_mime || '') ? '📊' : '📎';
  return (
    <div
      onClick={() => onToggle(item.id)}
      style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', background: selecionado ? '#eff6ff' : '#fff', border: `1px solid ${selecionado ? '#93c5fd' : 'var(--border)'}`, borderRadius: 6, cursor: 'pointer', userSelect: 'none' }}
    >
      <input type="checkbox" checked={selecionado} onChange={() => onToggle(item.id)} onClick={(e) => e.stopPropagation()} style={{ width: 15, height: 15, cursor: 'pointer', accentColor: 'var(--accent)' }} />
      <span style={{ fontSize: 18 }}>{icone}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600, display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
          {item.origem && (
            <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: '#e0f2fe', color: '#0369a1' }}>{item.origem}</span>
          )}
          <PilhaCanal canais={canais} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.nome_arquivo}</span>
        </div>
        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
          {item.data_documento ? `Vigência: ${item.data_documento} · ` : ''}
          {formatarTamanho(item.tamanho_bytes)}
          {` · ${new Date(item.enviado_em).toLocaleDateString('pt-BR')}`}
          {item.enviado_por ? ` · por ${item.enviado_por}` : ''}
        </div>
      </div>
      <button type="button" className="btn-secondary" style={{ fontSize: 11, padding: '3px 10px', whiteSpace: 'nowrap' }}
        onClick={(e) => { e.stopPropagation(); const url = urlTabelaFisica(item.caminho_storage); if (url) window.open(url, '_blank'); }}>
        Abrir
      </button>
    </div>
  );
}

function ListaArquivos({ arquivos, origemCanalMap, onRemover, semMensagem, onVerificarComAda }) {
  const [selecionados, setSelecionados] = useState(new Set());

  const toggle = (id) => setSelecionados((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const toggleTodos = () => {
    if (selecionados.size === arquivos.length) setSelecionados(new Set());
    else setSelecionados(new Set(arquivos.map((a) => a.id)));
  };

  const removerSelecionados = async () => {
    const itens = arquivos.filter((a) => selecionados.has(a.id));
    if (!window.confirm(`Remover ${itens.length} arquivo(s)? Essa ação não pode ser desfeita.`)) return;
    for (const item of itens) {
      // eslint-disable-next-line no-await-in-loop
      await onRemover(item, true);
    }
    setSelecionados(new Set());
  };

  if (arquivos.length === 0) return <div style={{ fontSize: 13, color: 'var(--muted)' }}>{semMensagem || 'Nenhum arquivo.'}</div>;

  return (
    <div>
      {/* barra de ação */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--muted)', cursor: 'pointer' }}>
          <input type="checkbox" checked={selecionados.size === arquivos.length && arquivos.length > 0}
            onChange={toggleTodos} style={{ accentColor: 'var(--accent)' }} />
          Selecionar todos
        </label>
        {selecionados.size > 0 && (
          <button type="button" onClick={removerSelecionados}
            style={{ fontSize: 12, padding: '4px 12px', background: '#fee2e2', border: '1px solid #fca5a5', borderRadius: 4, color: '#dc2626', fontWeight: 600, cursor: 'pointer' }}>
            🗑 Remover {selecionados.size} selecionado(s)
          </button>
        )}
        {onVerificarComAda && (
          <button type="button" onClick={() => onVerificarComAda(arquivos)}
            style={{ fontSize: 12, padding: '4px 12px', background: '#eff6ff', border: '1px solid #93c5fd', borderRadius: 4, color: '#1d4ed8', fontWeight: 600, cursor: 'pointer' }}>
            Verificar com Ada
          </button>
        )}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {arquivos.map((item) => (
          <LinhaArquivo key={item.id} item={item}
            canais={origemCanalMap[item.transportadora_id]?.[item.origem]}
            selecionado={selecionados.has(item.id)}
            onToggle={toggle} />
        ))}
      </div>
    </div>
  );
}

function DrilldownTransp({ todasTabelas, origemCanalMap, onRemover, onVerificarComAda }) {
  const [transpSel, setTranspSel] = useState(null);
  const [origemSel, setOrigemSel] = useState(null);

  const transpList = useMemo(() => {
    const map = {};
    todasTabelas.forEach((t) => {
      if (!map[t.transportadora_id]) map[t.transportadora_id] = { id: t.transportadora_id, nome: t.transportadora_nome, origens: new Set(), total: 0 };
      map[t.transportadora_id].total++;
      if (t.origem) map[t.transportadora_id].origens.add(t.origem);
    });
    return Object.values(map).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [todasTabelas]);

  const origensTransp = useMemo(() => {
    if (!transpSel) return [];
    const arqs = todasTabelas.filter((t) => t.transportadora_id === transpSel.id);
    const map = {};
    arqs.forEach((t) => {
      const o = t.origem || '';
      if (!map[o]) map[o] = { origem: o, canais: origemCanalMap[t.transportadora_id]?.[o] || [], total: 0 };
      map[o].total++;
    });
    return Object.values(map).sort((a, b) => (a.origem || '').localeCompare(b.origem || '', 'pt-BR'));
  }, [transpSel, todasTabelas, origemCanalMap]);

  const arquivosFinal = useMemo(() => {
    if (!transpSel || origemSel === null) return [];
    return todasTabelas.filter((t) => t.transportadora_id === transpSel.id && t.origem === origemSel);
  }, [transpSel, origemSel, todasTabelas]);

  if (transpSel && origemSel !== null) {
    return (
      <>
        <Breadcrumb items={[
          { label: 'Transportadoras', onClick: () => { setTranspSel(null); setOrigemSel(null); } },
          { label: transpSel.nome, onClick: () => setOrigemSel(null) },
          { label: origemSel || '(sem origem)' },
        ]} />
        <ListaArquivos arquivos={arquivosFinal} origemCanalMap={origemCanalMap} onRemover={onRemover} semMensagem="Nenhum arquivo nesta origem." onVerificarComAda={onVerificarComAda ? (arqs) => onVerificarComAda(arqs, transpSel, origemSel) : undefined} />
      </>
    );
  }

  if (transpSel) {
    return (
      <>
        <Breadcrumb items={[
          { label: 'Transportadoras', onClick: () => setTranspSel(null) },
          { label: transpSel.nome },
        ]} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {origensTransp.map((o) => (
            <div key={o.origem} onClick={() => setOrigemSel(o.origem)}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', background: '#fff', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer' }}
              onMouseEnter={(e) => e.currentTarget.style.borderColor = 'var(--accent)'}
              onMouseLeave={(e) => e.currentTarget.style.borderColor = 'var(--border)'}
            >
              <span style={{ fontSize: 16 }}>📍</span>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <strong style={{ fontSize: 13 }}>{o.origem || '(sem origem)'}</strong>
                  <PilhaCanal canais={o.canais} />
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>{o.total} arquivo(s)</div>
              </div>
              <span style={{ color: 'var(--muted)', fontSize: 16 }}>›</span>
            </div>
          ))}
        </div>
      </>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {transpList.length === 0 ? <div style={{ fontSize: 13, color: 'var(--muted)' }}>Nenhuma transportadora com tabelas cadastradas.</div> : null}
      {transpList.map((t) => (
        <div key={t.id} onClick={() => setTranspSel(t)}
          style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', background: '#fff', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer' }}
          onMouseEnter={(e) => e.currentTarget.style.borderColor = 'var(--accent)'}
          onMouseLeave={(e) => e.currentTarget.style.borderColor = 'var(--border)'}
        >
          <span style={{ fontSize: 16 }}>🚛</span>
          <div style={{ flex: 1 }}>
            <strong style={{ fontSize: 13 }}>{t.nome}</strong>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>{t.origens.size} origem(ns) · {t.total} arquivo(s)</div>
          </div>
          <span style={{ color: 'var(--muted)', fontSize: 16 }}>›</span>
        </div>
      ))}
    </div>
  );
}

function DrilldownOrigem({ todasTabelas, origemCanalMap, onRemover, onVerificarComAda }) {
  const [origemSel, setOrigemSel] = useState(null);
  const [transpSel, setTranspSel] = useState(null);

  const origemList = useMemo(() => {
    const map = {};
    todasTabelas.forEach((t) => {
      const raw = t.origem || '';
      const key = normalizarOrigem(raw);
      if (!map[key]) map[key] = { origem: raw, key, transps: new Set(), total: 0 };
      map[key].transps.add(t.transportadora_id);
      map[key].total++;
    });
    return Object.values(map).sort((a, b) => (a.origem || '').localeCompare(b.origem || '', 'pt-BR'));
  }, [todasTabelas]);

  const transpsOrigem = useMemo(() => {
    if (origemSel === null) return [];
    const keyBusca = normalizarOrigem(origemSel);
    const arqs = todasTabelas.filter((t) => normalizarOrigem(t.origem) === keyBusca);
    const map = {};
    arqs.forEach((t) => {
      if (!map[t.transportadora_id]) map[t.transportadora_id] = { id: t.transportadora_id, nome: t.transportadora_nome, canais: origemCanalMap[t.transportadora_id]?.[origemSel] || [], total: 0 };
      map[t.transportadora_id].total++;
    });
    return Object.values(map).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [origemSel, todasTabelas, origemCanalMap]);

  const arquivosFinal = useMemo(() => {
    if (origemSel === null || !transpSel) return [];
    const keyBusca = normalizarOrigem(origemSel);
    return todasTabelas.filter((t) => normalizarOrigem(t.origem) === keyBusca && t.transportadora_id === transpSel.id);
  }, [origemSel, transpSel, todasTabelas]);

  if (origemSel !== null && transpSel) {
    return (
      <>
        <Breadcrumb items={[
          { label: 'Origens', onClick: () => { setOrigemSel(null); setTranspSel(null); } },
          { label: origemSel || '(sem origem)', onClick: () => setTranspSel(null) },
          { label: transpSel.nome },
        ]} />
        <ListaArquivos arquivos={arquivosFinal} origemCanalMap={origemCanalMap} onRemover={onRemover} semMensagem="Nenhum arquivo." onVerificarComAda={onVerificarComAda ? (arqs) => onVerificarComAda(arqs, transpSel, origemSel) : undefined} />
      </>
    );
  }

  if (origemSel !== null) {
    return (
      <>
        <Breadcrumb items={[
          { label: 'Origens', onClick: () => setOrigemSel(null) },
          { label: origemSel || '(sem origem)' },
        ]} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {transpsOrigem.map((t) => (
            <div key={t.id} onClick={() => setTranspSel(t)}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', background: '#fff', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer' }}
              onMouseEnter={(e) => e.currentTarget.style.borderColor = 'var(--accent)'}
              onMouseLeave={(e) => e.currentTarget.style.borderColor = 'var(--border)'}
            >
              <span style={{ fontSize: 16 }}>🚛</span>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <strong style={{ fontSize: 13 }}>{t.nome}</strong>
                  <PilhaCanal canais={t.canais} />
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>{t.total} arquivo(s)</div>
              </div>
              <span style={{ color: 'var(--muted)', fontSize: 16 }}>›</span>
            </div>
          ))}
        </div>
      </>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {origemList.length === 0 ? <div style={{ fontSize: 13, color: 'var(--muted)' }}>Nenhum arquivo cadastrado ainda.</div> : null}
      {origemList.map((o) => (
        <div key={o.origem} onClick={() => setOrigemSel(o.origem)}
          style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', background: '#fff', border: '1px solid var(--border)', borderRadius: 6, cursor: 'pointer' }}
          onMouseEnter={(e) => e.currentTarget.style.borderColor = 'var(--accent)'}
          onMouseLeave={(e) => e.currentTarget.style.borderColor = 'var(--border)'}
        >
          <span style={{ fontSize: 16 }}>📍</span>
          <div style={{ flex: 1 }}>
            <strong style={{ fontSize: 13 }}>{o.origem || '(sem origem)'}</strong>
            <div style={{ fontSize: 11, color: 'var(--muted)' }}>{o.transps.size} transportadora(s) · {o.total} arquivo(s)</div>
          </div>
          <span style={{ color: 'var(--muted)', fontSize: 16 }}>›</span>
        </div>
      ))}
    </div>
  );
}

const CANAIS = ['TODOS', 'B2C', 'ATACADO', 'AMBOS'];

export default function TabelasOriginaisPage({ transportadoras = [], sessao }) {
  const [todasTabelas, setTodasTabelas] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [adaLink, setAdaLink] = useState(null);
  const [busca, setBusca] = useState('');
  const [view, setView] = useState('por-transportadora');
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

  const origemCanalMap = useMemo(() => {
    const m = {};
    transportadoras.forEach((t) => {
      const sub = {};
      (t.origens || []).forEach((o) => { if (o.cidade) sub[o.cidade] = canaisOrigem(o); });
      m[String(t.id)] = sub;
    });
    return m;
  }, [transportadoras]);

  function itemMatchCanal(item, canal) {
    if (canal === 'TODOS') return true;
    const canais = origemCanalMap[item.transportadora_id]?.[item.origem];
    if (!canais) return true;
    return canais.includes(canal);
  }

  const tabelasFiltradas = useMemo(() => {
    if (!todasTabelas) return [];
    return todasTabelas.filter((t) => itemMatchCanal(t, canalFiltro));
  }, [todasTabelas, canalFiltro, origemCanalMap]);

  const filtradas = useMemo(() => {
    if (!busca.trim()) return tabelasFiltradas;
    const q = busca.toLowerCase();
    return tabelasFiltradas.filter(
      (t) => t.transportadora_nome?.toLowerCase().includes(q) || t.origem?.toLowerCase().includes(q) || t.nome_arquivo?.toLowerCase().includes(q),
    );
  }, [tabelasFiltradas, busca]);

  const resumo = useMemo(() => {
    if (!todasTabelas) return null;
    const base = tabelasFiltradas;
    const transpComTabela = new Set(base.map((t) => t.transportadora_id)).size;
    const transpSemTabela = transportadoras.filter((t) => {
      const temOrigemNoCanal = canalFiltro === 'TODOS'
        ? (t.origens || []).length > 0
        : (t.origens || []).some((o) => canaisOrigem(o).includes(canalFiltro));
      return temOrigemNoCanal && !base.some((tab) => tab.transportadora_id === String(t.id));
    }).length;
    return { arquivos: base.length, transpComTabela, transpSemTabela };
  }, [todasTabelas, tabelasFiltradas, transportadoras, canalFiltro]);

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

  const remover = async (item, silencioso = false) => {
    if (!silencioso && !window.confirm(`Remover "${item.nome_arquivo}"? Essa ação não pode ser desfeita.`)) return;
    try {
      await removerTabelaFisica(item.id, item.caminho_storage);
      if (!silencioso) await carregar();
      setFeedback(`"${item.nome_arquivo}" removido.`);
    } catch (e) {
      setFeedback(e.message || 'Erro ao remover.');
    }
  };

  const removerEAtualizar = async (item, silencioso = false) => {
    await remover(item, silencioso);
    if (silencioso) await carregar();
  };

  const verificarComAda = async (arquivos, transp, origem) => {
    const xlsx = arquivos.filter((a) => /\.(xlsx?|xlsm|xlsb)$/i.test(a.nome_arquivo || ''));
    const alvo = xlsx.length ? xlsx : arquivos;
    setFeedback('Baixando arquivos para a Ada...');
    setAdaLink(null);
    try {
      const files = [];
      for (const a of alvo) {
        const url = urlTabelaFisica(a.caminho_storage);
        // eslint-disable-next-line no-await-in-loop
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`Não consegui baixar "${a.nome_arquivo}" (HTTP ${resp.status}).`);
        // eslint-disable-next-line no-await-in-loop
        files.push(new File([await resp.blob()], a.nome_arquivo, { type: resp.headers.get('content-type') || '' }));
      }
      const nomeTransp = transp?.nome || alvo[0]?.transportadora_nome || '';
      const pergunta = await criarPergunta({
        sessao,
        categoria: 'FORMATAR_TABELA',
        atendente: 'ADA',
        referencia: [nomeTransp, origem].filter(Boolean).join(' · '),
        pergunta: `Verifica essa tabela e compara com o cadastro do AMD. Transportadora: ${nomeTransp}. Origem: ${origem || 'não informada'}.`,
        arquivos: files,
      });
      setFeedback(`Pedido enviado para a Ada (nº ${pergunta.numero}).`);
      setAdaLink(pergunta.numero);
    } catch (e) {
      setFeedback(`Erro: ${e.message}`);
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
        await enviarTabelaFisica(uploadTransp, t?.nome || uploadTransp, arq, { origem: uploadOrigem, dataDocumento: uploadData });
      } catch (e) {
        erros.push(`${arq.name}: ${e.message}`);
      }
    }
    setUploadOrigem('');
    setUploadData('');
    await carregar();
    setFeedback(erros.length ? `Erros: ${erros.join(' | ')}` : `${arquivos.length} arquivo(s) enviado(s) com sucesso.`);
  };

  return (
    <div className="page-shell">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <div>
          <h1 style={{ margin: 0 }}>Tabelas Originais</h1>
          <p style={{ margin: '4px 0 0', color: 'var(--muted)', fontSize: 13 }}>Arquivos originais (PDF, XLS, XLSX…) recebidos das transportadoras.</p>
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
              <select value={uploadTransp} onChange={(e) => { setUploadTransp(e.target.value); setUploadOrigem(''); }}
                style={{ fontSize: 13, padding: '5px 8px', border: '1px solid var(--border)', borderRadius: 4, minWidth: 200 }}>
                <option value="">Selecione…</option>
                {transpOrdenadas.map((t) => <option key={t.id} value={String(t.id)}>{t.nome}</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 12, color: 'var(--muted)' }}>Origem *</label>
              {origensDisponiveis.length > 0 ? (
                <select value={uploadOrigem} onChange={(e) => setUploadOrigem(e.target.value)}
                  style={{ fontSize: 13, padding: '5px 8px', border: '1px solid var(--border)', borderRadius: 4, minWidth: 160 }}>
                  <option value="">Selecione…</option>
                  {origensDisponiveis.map((o) => <option key={o} value={o}>{o}</option>)}
                </select>
              ) : (
                <input type="text" value={uploadOrigem} onChange={(e) => setUploadOrigem(e.target.value)} placeholder="Ex: Itajaí"
                  style={{ fontSize: 13, padding: '5px 8px', border: '1px solid var(--border)', borderRadius: 4, minWidth: 160 }} />
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <label style={{ fontSize: 12, color: 'var(--muted)' }}>Vigência</label>
              <input type="date" value={uploadData} onChange={(e) => setUploadData(e.target.value)}
                style={{ fontSize: 13, padding: '5px 8px', border: '1px solid var(--border)', borderRadius: 4 }} />
            </div>
            <input ref={inputRef} type="file" multiple accept=".pdf,.xls,.xlsx,.csv,.doc,.docx" style={{ display: 'none' }} onChange={enviar} />
            <button type="button" className="btn-secondary" disabled={carregando || !uploadTransp || !uploadOrigem.trim()}
              title={!uploadTransp ? 'Selecione a transportadora' : !uploadOrigem.trim() ? 'Informe a origem' : undefined}
              onClick={() => inputRef.current?.click()}>
              Escolher arquivo(s)
            </button>
          </div>
        </div>
      )}

      {feedback ? (
        <div style={{ marginBottom: 12, fontSize: 13, color: feedback.startsWith('Erro') ? 'var(--danger)' : 'var(--success)', display: 'flex', gap: 8, alignItems: 'center' }}>
          {feedback}
          {adaLink && <a href={`/perguntas-ia?numero=${adaLink}`} style={{ color: '#1d4ed8', fontWeight: 600 }}>Abrir na Ada →</a>}
        </div>
      ) : null}

      {/* Filtro de canal */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 16, flexWrap: 'wrap' }}>
        {CANAIS.map((c) => (
          <button key={c} type="button" className={canalFiltro === c ? 'tab-btn active' : 'tab-btn'} onClick={() => setCanalFiltro(c)}>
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

      {/* Campo de busca global */}
      <div style={{ marginBottom: 12 }}>
        <input
          type="text"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar transportadora, origem ou arquivo…"
          style={{ width: '100%', maxWidth: 480, fontSize: 13, padding: '6px 12px', border: '1px solid var(--border)', borderRadius: 6 }}
        />
        {busca.trim() && (
          <span style={{ marginLeft: 10, fontSize: 12, color: 'var(--muted)' }}>
            {filtradas.length} resultado(s)
            <button type="button" onClick={() => setBusca('')}
              style={{ marginLeft: 8, background: 'none', border: 'none', color: 'var(--accent)', cursor: 'pointer', fontSize: 12, padding: 0 }}>
              Limpar
            </button>
          </span>
        )}
      </div>

      {/* Abas de visão */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, alignItems: 'center' }}>
        <button type="button" className={view === 'por-transportadora' ? 'tab-btn active' : 'tab-btn'} onClick={() => setView('por-transportadora')}>
          Por transportadora
        </button>
        <button type="button" className={view === 'por-origem' ? 'tab-btn active' : 'tab-btn'} onClick={() => setView('por-origem')}>
          Por origem
        </button>
        <button type="button" className={view === 'lista' ? 'tab-btn active' : 'tab-btn'} onClick={() => setView('lista')}>
          Lista completa
        </button>
      </div>

      {carregando && !todasTabelas && <div style={{ color: 'var(--muted)', fontSize: 13 }}>Carregando…</div>}

      {todasTabelas !== null && view === 'por-transportadora' && (
        <DrilldownTransp key={canalFiltro} todasTabelas={filtradas} origemCanalMap={origemCanalMap} onRemover={removerEAtualizar} onVerificarComAda={verificarComAda} />
      )}

      {todasTabelas !== null && view === 'por-origem' && (
        <DrilldownOrigem key={canalFiltro} todasTabelas={filtradas} origemCanalMap={origemCanalMap} onRemover={removerEAtualizar} onVerificarComAda={verificarComAda} />
      )}

      {todasTabelas !== null && view === 'lista' && (
        filtradas.length === 0 ? (
          <div style={{ color: 'var(--muted)', fontSize: 13 }}>
            {busca || canalFiltro !== 'TODOS' ? 'Nenhum resultado para o filtro.' : 'Nenhuma tabela cadastrada ainda.'}
          </div>
        ) : (
          <ListaArquivos key={canalFiltro + busca} arquivos={filtradas} origemCanalMap={origemCanalMap} onRemover={removerEAtualizar} />
        )
      )}
    </div>
  );
}
