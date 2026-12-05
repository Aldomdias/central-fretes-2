import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LIMITE_LISTA_ALERTAS_PCT,
  adicionarExcluido,
  atualizarStatusAlertaPercentual,
  buscarTransportadorasSugestoes,
  listarTransportadorasNosAlertas,
  carregarConfigsCanais,
  carregarExcluidos,
  enviarEmailAlertasPercentuais,
  lerUltimoEnvioAutoPercentual,
  limparEnvioAlertasPercentuais,
  listarAlertasPercentuais,
  removerExcluido,
  salvarConfigCanal,
  varrerBaseAlertasPercentuais,
  registrarUltimoEnvioAutoPercentual,
  excluirConfigCanal,
} from '../services/cteAlertasPercentualService';
import { TOMADORES_CTE_PADRAO } from '../services/cteBasePolicy';

const moeda = (n) => (n == null || n === '' ? '—' : Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const pctFmt = (n, dec = 1) => (n == null || n === '' ? '—' : `${Number(n).toLocaleString('pt-BR', { maximumFractionDigits: dec, minimumFractionDigits: dec })}%`);
const dataBr = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '—');
const dataHoraBr = (v) => (v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

const th = { textAlign: 'left', padding: '6px 8px', fontSize: 12, color: '#475569', borderBottom: '1px solid #e2e8f0', whiteSpace: 'nowrap' };
const td = { padding: '5px 8px', fontSize: 12, borderBottom: '1px solid #f1f5f9', verticalAlign: 'top' };
const LIMIARES_RAPIDOS = [5, 10, 15, 20];
const BANDAS = [10, 15, 20, 25];
const ROTULO_STATUS = { novo: 'Novo', ok: 'Verificado (ok)', anomalia: 'Anomalia' };
const COR_STATUS = { novo: '#b45309', ok: '#15803d', anomalia: '#b91c1c' };
const CANAIS_NOVOS = ['ATACADO', 'B2C', 'INTERCOMPANY'];
const CHAVE_ABA = 'central-fretes:alertas-frete-pct:aba';

const ESTADOS_BR = [
  { uf: 'RR', x: 68,  y: 18  }, { uf: 'AP', x: 118, y: 22  }, { uf: 'AM', x: 62,  y: 65  },
  { uf: 'PA', x: 120, y: 60  }, { uf: 'RO', x: 68,  y: 110 }, { uf: 'AC', x: 32,  y: 108 },
  { uf: 'TO', x: 158, y: 98  }, { uf: 'MA', x: 170, y: 58  }, { uf: 'PI', x: 185, y: 75  },
  { uf: 'CE', x: 205, y: 58  }, { uf: 'RN', x: 222, y: 68  }, { uf: 'PB', x: 218, y: 78  },
  { uf: 'PE', x: 208, y: 88  }, { uf: 'AL', x: 220, y: 98  }, { uf: 'SE', x: 213, y: 108 },
  { uf: 'BA', x: 192, y: 128 }, { uf: 'MT', x: 100, y: 118 }, { uf: 'GO', x: 138, y: 142 },
  { uf: 'DF', x: 152, y: 132 }, { uf: 'MS', x: 115, y: 165 }, { uf: 'MG', x: 168, y: 155 },
  { uf: 'ES', x: 200, y: 155 }, { uf: 'RJ', x: 185, y: 170 }, { uf: 'SP', x: 150, y: 172 },
  { uf: 'PR', x: 138, y: 198 }, { uf: 'SC', x: 142, y: 220 }, { uf: 'RS', x: 128, y: 248 },
];

function corCalor(val, max) {
  if (!val || !max) return '#e2e8f0';
  const r = Math.min(val / max, 1);
  if (r < 0.4) { const h = 120 - r * 60 / 0.4; return `hsl(${h},75%,52%)`; }
  if (r < 0.7) { const h = 60 - (r - 0.4) * 60 / 0.3; return `hsl(${h},85%,50%)`; }
  return `hsl(0,${70 + r * 20}%,${52 - r * 15}%)`;
}

function MapaCalorBrasil({ alertas }) {
  const [dim, setDim] = useState('origem');
  const [metrica, setMetrica] = useState('pct');
  const [hover, setHover] = useState(null);

  const dadosPorUf = useMemo(() => {
    const map = {};
    for (const a of alertas) {
      const uf = dim === 'origem' ? a.uf_origem : a.uf_destino;
      if (!uf) continue;
      if (!map[uf]) map[uf] = { qtd: 0, somaPct: 0, maxPct: 0, somaCte: 0 };
      const p = Number(a.percentual_frete || 0);
      map[uf].qtd++;
      map[uf].somaPct += p;
      if (p > map[uf].maxPct) map[uf].maxPct = p;
      map[uf].somaCte += Number(a.valor_cte || 0);
    }
    for (const d of Object.values(map)) d.avgPct = d.qtd ? d.somaPct / d.qtd : 0;
    return map;
  }, [alertas, dim]);

  const maxValor = useMemo(() => {
    const vals = Object.values(dadosPorUf).map((d) => metrica === 'pct' ? d.avgPct : d.qtd);
    return Math.max(...vals, 1);
  }, [dadosPorUf, metrica]);

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: .5 }}>Mapa de calor</span>
        {['origem', 'destino'].map((d) => (
          <button key={d} type="button" className={dim === d ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setDim(d)} style={{ fontSize: 11, padding: '3px 10px' }}>
            {d === 'origem' ? 'Origem' : 'Destino'}
          </button>
        ))}
        <span style={{ color: '#cbd5e1' }}>|</span>
        {[['pct', '% frete'], ['qtd', 'Quantidade']].map(([k, l]) => (
          <button key={k} type="button" className={metrica === k ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setMetrica(k)} style={{ fontSize: 11, padding: '3px 10px' }}>
            {l}
          </button>
        ))}
      </div>
      <div style={{ position: 'relative', display: 'inline-block' }}>
        <svg viewBox="0 0 260 275" width={260} height={275} style={{ display: 'block' }}>
          {ESTADOS_BR.map(({ uf, x, y }) => {
            const d = dadosPorUf[uf];
            const val = d ? (metrica === 'pct' ? d.avgPct : d.qtd) : 0;
            const cor = val > 0 ? corCalor(val, maxValor) : '#e2e8f0';
            const r = d ? 10 + (val / maxValor) * 7 : 9;
            return (
              <g key={uf}
                onMouseEnter={(e) => setHover({ uf, dados: d, ex: e.clientX, ey: e.clientY })}
                onMouseMove={(e) => setHover((h) => h ? { ...h, ex: e.clientX, ey: e.clientY } : h)}
                onMouseLeave={() => setHover(null)}
                style={{ cursor: d ? 'crosshair' : 'default' }}>
                <circle cx={x} cy={y} r={r} fill={cor} stroke="#fff" strokeWidth={1.5} opacity={d ? 1 : 0.55} />
                <text x={x} y={y + 1} textAnchor="middle" dominantBaseline="middle"
                  style={{ fontSize: 7, fill: d ? '#1e293b' : '#94a3b8', fontWeight: d ? 700 : 400, pointerEvents: 'none', userSelect: 'none' }}>
                  {uf}
                </text>
              </g>
            );
          })}
        </svg>
        {hover?.dados ? (
          <div style={{
            position: 'fixed', top: hover.ey + 14, left: hover.ex + 14, zIndex: 1000,
            background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8,
            padding: '8px 12px', boxShadow: '0 4px 20px rgba(0,0,0,.13)',
            fontSize: 12, minWidth: 155, pointerEvents: 'none',
          }}>
            <strong style={{ fontSize: 14 }}>{hover.uf} — {dim === 'origem' ? 'origem' : 'destino'}</strong>
            <div style={{ marginTop: 5, display: 'grid', gap: 3 }}>
              <div>CT-es: <strong>{hover.dados.qtd}</strong></div>
              <div>% médio: <strong style={{ color: corPct(hover.dados.avgPct) }}>{pctFmt(hover.dados.avgPct)}</strong></div>
              <div>Pico: <strong style={{ color: corPct(hover.dados.maxPct) }}>{pctFmt(hover.dados.maxPct)}</strong></div>
              <div>Frete total: <strong>{moeda(hover.dados.somaCte)}</strong></div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function corPct(p) {
  if (p >= 25) return '#7F1D1D';
  if (p >= 20) return '#B91C1C';
  if (p >= 15) return '#D97706';
  if (p >= 10) return '#059669';
  return '#475569';
}
function bgPct(p) {
  if (p >= 25) return '#FEF2F2';
  if (p >= 20) return '#FFF1F2';
  if (p >= 15) return '#FFFBEB';
  if (p >= 10) return '#F0FDF4';
  return '#F8FAFC';
}

// ─── Resumo e tabelas analíticas ─────────────────────────────────────────────

function useResumo(alertas) {
  return useMemo(() => {
    const totalFrete = alertas.reduce((s, a) => s + Number(a.valor_cte || 0), 0);
    const totalNf = alertas.reduce((s, a) => s + Number(a.valor_nf || 0), 0);
    const avgPct = totalNf > 0 ? (totalFrete / totalNf) * 100 : 0;
    const bandas = BANDAS.map((b) => ({ pct: b, qtd: alertas.filter((a) => Number(a.percentual_frete) >= b).length }));
    const novos = alertas.filter((a) => a.status === 'novo').length;
    const enviados = alertas.filter((a) => a.email_enviado_em).length;

    const ufMap = {};
    const transpMap = {};
    for (const a of alertas) {
      const p = Number(a.percentual_frete || 0);
      const uf = a.uf_origem || 'N/D';
      if (!ufMap[uf]) ufMap[uf] = { qtd: 0, soma: 0, max: 0, frete: 0 };
      ufMap[uf].qtd++; ufMap[uf].soma += p; if (p > ufMap[uf].max) ufMap[uf].max = p; ufMap[uf].frete += Number(a.valor_cte || 0);
      const tr = a.transportadora || '—';
      if (!transpMap[tr]) transpMap[tr] = { qtd: 0, soma: 0, max: 0 };
      transpMap[tr].qtd++; transpMap[tr].soma += p; if (p > transpMap[tr].max) transpMap[tr].max = p;
    }
    const topUf = Object.entries(ufMap).sort((a, b) => (b[1].soma / b[1].qtd) - (a[1].soma / a[1].qtd)).slice(0, 8)
      .map(([uf, d]) => ({ uf, qtd: d.qtd, avg: d.qtd ? d.soma / d.qtd : 0, max: d.max, frete: d.frete }));
    const topTransp = Object.entries(transpMap).sort((a, b) => (b[1].soma / b[1].qtd) - (a[1].soma / a[1].qtd)).slice(0, 8)
      .map(([nome, d]) => ({ nome, qtd: d.qtd, avg: d.qtd ? d.soma / d.qtd : 0, max: d.max }));

    return { totalFrete, avgPct, bandas, novos, enviados, qtd: alertas.length, topUf, topTransp };
  }, [alertas]);
}

// ─── Aba de canal ────────────────────────────────────────────────────────────

function AbaCanal({ canal, config, onConfigSalva, usuario, excluidos }) {
  const [limiarEdit, setLimiarEdit] = useState(String(config?.limiar_percentual ?? 10));
  const [configEdit, setConfigEdit] = useState(config || { canal, limiar_percentual: 10, ativo: true, enviar_email: true, emails: '' });
  const [alertas, setAlertas] = useState([]);
  const [filtros, setFiltros] = useState({ status: '', bandaMinima: '0', busca: '', email: '', transportadora: '', dataInicio: '', dataFim: '' });
  const [selecionados, setSelecionados] = useState(() => new Set());
  const [carregando, setCarregando] = useState(true);
  const [msg, setMsg] = useState('');
  const [varredura, setVarredura] = useState({ inicio: '', fim: '' });
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => { setConfigEdit(config || { canal, limiar_percentual: 10, ativo: true, enviar_email: true, emails: '' }); setLimiarEdit(String(config?.limiar_percentual ?? 10)); }, [config, canal]);

  const setFiltro = (k, v) => setFiltros((f) => ({ ...f, [k]: v }));

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const lista = await listarAlertasPercentuais({
        canal,
        status: filtros.status,
        limiarMinimo: Number(filtros.bandaMinima) || 0,
        busca: filtros.busca,
        email: filtros.email,
        transportadora: filtros.transportadora,
        dataInicio: filtros.dataInicio,
        dataFim: filtros.dataFim,
      });
      setAlertas(lista);
      setSelecionados((atual) => new Set(lista.filter((a) => atual.has(a.id)).map((a) => a.id)));
    } catch (e) { setMsg(e.message); } finally { setCarregando(false); }
  }, [canal, filtros]);

  useEffect(() => { carregar(); }, [carregar]);

  const resumo = useResumo(alertas);
  const alvo = useMemo(() => (selecionados.size ? alertas.filter((a) => selecionados.has(a.id)) : alertas), [alertas, selecionados]);
  const alvoRotulo = selecionados.size ? `${alvo.length} selecionado(s)` : `${alvo.length} do filtro`;
  const todosMarcados = alertas.length > 0 && selecionados.size === alertas.length;

  function alternar(id) { setSelecionados((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }); }

  async function salvarConfig() {
    setOcupado(true);
    try {
      await salvarConfigCanal({ ...configEdit, canal, limiar_percentual: limiarEdit }, usuario);
      setMsg(`Configuração do canal ${canal} salva.`);
      onConfigSalva();
    } catch (e) { setMsg(e.message); } finally { setOcupado(false); }
  }

  async function varrer() {
    setOcupado(true);
    setMsg('Varrendo a base...');
    try {
      const n = await varrerBaseAlertasPercentuais({ canal, limiar_percentual: Number(limiarEdit), dataInicio: varredura.inicio, dataFim: varredura.fim });
      setMsg(`Varredura concluída: ${n.toLocaleString('pt-BR')} CT-e(s) com frete ≥ ${limiarEdit}% da NF registrados.`);
      await carregar();
    } catch (e) { setMsg(e.message); } finally { setOcupado(false); }
  }

  async function enviarAlvo() {
    if (!alvo.length) { setMsg('Nenhum CT-e para enviar com o filtro atual.'); return; }
    if (!configEdit.emails?.trim()) { setMsg('Cadastre os e-mails de destino e salve antes de enviar.'); return; }
    const jaEnviados = alvo.filter((a) => a.email_enviado_em).length;
    if (!window.confirm(`Enviar e-mail com ${alvo.length} CT-e(s) para:\n${configEdit.emails}${jaEnviados ? `\n\n${jaEnviados} já foram enviados antes.` : ''}`)) return;
    setOcupado(true);
    const r = await enviarEmailAlertasPercentuais({ canal, ids: alvo.map((a) => a.id) });
    registrarUltimoEnvioAutoPercentual({ canal, qtd: alvo.length, ok: Boolean(r.ok), enviados: r.enviados || 0, aviso: r.aviso || '', erro: r.erro || '' });
    setMsg(r.ok ? (r.enviados ? `E-mail enviado com ${r.enviados} CT-e(s).` : (r.aviso || 'Nada para enviar.')) : (r.erro || 'Falha no envio.'));
    setOcupado(false);
    carregar();
  }

  async function limparEnvio() {
    const comEnvio = alvo.filter((a) => a.email_enviado_em);
    if (!comEnvio.length) { setMsg('Nenhum com envio registrado neste filtro.'); return; }
    if (!window.confirm(`Limpar a marca de "enviado" de ${comEnvio.length} CT-e(s)?`)) return;
    setOcupado(true);
    try { await limparEnvioAlertasPercentuais(comEnvio.map((a) => a.id)); setMsg(`Envio limpo.`); await carregar(); }
    catch (e) { setMsg(e.message); } finally { setOcupado(false); }
  }

  async function marcar(alerta, novoStatus) {
    let observacao = alerta.observacao || '';
    if (novoStatus === 'anomalia') { const t = window.prompt('Descreva a anomalia:', observacao); if (t === null) return; observacao = t; }
    try {
      await atualizarStatusAlertaPercentual(alerta.id, { status: novoStatus, observacao }, usuario);
      setAlertas((lista) => lista.map((a) => (a.id === alerta.id ? { ...a, status: novoStatus, observacao, analisado_por: usuario } : a)));
    } catch (e) { setMsg(e.message); }
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* Config do canal */}
      <div className="panel-card" style={{ display: 'grid', gap: 12 }}>
        <div className="panel-title">Configuração — {canal}</div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            Alertar quando frete ≥ (% da NF)
            <input type="number" min="0.1" step="1" value={limiarEdit} onChange={(e) => setLimiarEdit(e.target.value)} style={{ width: 90 }} />
          </label>
          {LIMIARES_RAPIDOS.map((v) => (
            <button key={v} type="button" className={Number(limiarEdit) === v ? 'btn-primary' : 'btn-secondary'} onClick={() => setLimiarEdit(String(v))}>{v}%</button>
          ))}
        </div>
        <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          E-mails que recebem o alerta do {canal} (separe por vírgula ou ponto e vírgula)
          <input type="text" value={configEdit.emails} onChange={(e) => setConfigEdit({ ...configEdit, emails: e.target.value })} placeholder="fulano@empresa.com.br; ciclano@empresa.com.br" />
        </label>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
          <label><input type="checkbox" checked={configEdit.ativo} onChange={(e) => setConfigEdit({ ...configEdit, ativo: e.target.checked })} /> Detectar na importação</label>
          <label><input type="checkbox" checked={configEdit.enviar_email} onChange={(e) => setConfigEdit({ ...configEdit, enviar_email: e.target.checked })} /> Enviar e-mail automático</label>
          <button type="button" className="btn-primary" disabled={ocupado} onClick={salvarConfig}>Salvar configuração do {canal}</button>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', borderTop: '1px solid #e2e8f0', paddingTop: 10 }}>
          <span style={{ fontSize: 12, color: '#475569' }}>Buscar no que já está na base:</span>
          <label style={{ fontSize: 12 }}>Emissão de <input type="date" value={varredura.inicio} onChange={(e) => setVarredura({ ...varredura, inicio: e.target.value })} /></label>
          <label style={{ fontSize: 12 }}>até <input type="date" value={varredura.fim} onChange={(e) => setVarredura({ ...varredura, fim: e.target.value })} /></label>
          <button type="button" className="btn-secondary" disabled={ocupado} onClick={varrer}>Varrer base ({canal})</button>
        </div>
        {msg ? <div className="hint-box compact">{msg}</div> : null}
      </div>

      {/* Resumo visual */}
      {!carregando && alertas.length > 0 ? (
        <div className="panel-card" style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ background: '#1D4ED8', borderRadius: 10, padding: '10px 18px', color: '#fff', minWidth: 110 }}>
              <div style={{ fontSize: 26, fontWeight: 900 }}>{resumo.qtd}</div>
              <div style={{ fontSize: 11, opacity: .8 }}>CT-e(s) alertados</div>
            </div>
            <div style={{ background: '#fff', border: `2px solid ${corPct(resumo.avgPct)}40`, borderRadius: 10, padding: '10px 18px', minWidth: 110 }}>
              <div style={{ fontSize: 26, fontWeight: 900, color: corPct(resumo.avgPct) }}>{pctFmt(resumo.avgPct)}</div>
              <div style={{ fontSize: 11, color: '#64748b' }}>% médio frete/NF</div>
            </div>
            {resumo.bandas.map((b) => (
              <div key={b.pct} style={{ background: bgPct(b.pct + 1), border: `1px solid ${corPct(b.pct)}30`, borderRadius: 10, padding: '10px 18px', minWidth: 100 }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: corPct(b.pct) }}>{b.qtd}</div>
                <div style={{ fontSize: 11, color: '#64748b' }}>≥ {b.pct}%</div>
              </div>
            ))}
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 18px', minWidth: 110 }}>
              <div style={{ fontSize: 18, fontWeight: 700 }}>{resumo.novos}</div>
              <div style={{ fontSize: 11, color: '#64748b' }}>novo(s) · {resumo.enviados} enviado(s)</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr 1fr', gap: 16, alignItems: 'start' }}>
            <MapaCalorBrasil alertas={alertas} />
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 7 }}>Top origens por % médio</div>
              <table style={{ borderCollapse: 'collapse', width: '100%' }}>
                <thead><tr>{['UF', 'CT-e', '% médio', 'Pico', 'Frete'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
                <tbody>
                  {resumo.topUf.map((u) => (
                    <tr key={u.uf} style={{ background: bgPct(u.avg) }}>
                      <td style={td}><strong>{u.uf}</strong></td>
                      <td style={{ ...td, textAlign: 'center' }}>{u.qtd}</td>
                      <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: corPct(u.avg) }}>{pctFmt(u.avg)}</td>
                      <td style={{ ...td, textAlign: 'right', color: corPct(u.max) }}>{pctFmt(u.max)}</td>
                      <td style={{ ...td, textAlign: 'right' }}>{moeda(u.frete)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 7 }}>Top transportadoras por % médio</div>
              <table style={{ borderCollapse: 'collapse', width: '100%' }}>
                <thead><tr>{['Transportadora', 'CT-e', '% médio', 'Pico'].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
                <tbody>
                  {resumo.topTransp.map((t) => (
                    <tr key={t.nome} style={{ background: bgPct(t.avg) }}>
                      <td style={td}><strong>{t.nome}</strong></td>
                      <td style={{ ...td, textAlign: 'center' }}>{t.qtd}</td>
                      <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: corPct(t.avg) }}>{pctFmt(t.avg)}</td>
                      <td style={{ ...td, textAlign: 'right', color: corPct(t.max) }}>{pctFmt(t.max)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {/* Lista detalhada */}
      <div className="panel-card">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', marginBottom: 10 }}>
          <label style={{ fontSize: 12 }}>Status
            <select value={filtros.status} onChange={(e) => setFiltro('status', e.target.value)} style={{ display: 'block' }}>
              <option value="">Todos</option>
              <option value="novo">Novos</option>
              <option value="anomalia">Anomalia</option>
              <option value="ok">Verificados (ok)</option>
            </select>
          </label>
          <label style={{ fontSize: 12 }}>E-mail
            <select value={filtros.email} onChange={(e) => setFiltro('email', e.target.value)} style={{ display: 'block' }}>
              <option value="">Todos</option>
              <option value="pendente">Não enviados</option>
              <option value="enviado">Já enviados</option>
            </select>
          </label>
          <label style={{ fontSize: 12 }}>% mínimo
            <select value={filtros.bandaMinima} onChange={(e) => setFiltro('bandaMinima', e.target.value)} style={{ display: 'block' }}>
              <option value="0">Todos</option>
              {BANDAS.map((b) => <option key={b} value={b}>≥ {b}%</option>)}
            </select>
          </label>
          <label style={{ fontSize: 12 }}>Transportadora
            <input type="text" value={filtros.transportadora} onChange={(e) => setFiltro('transportadora', e.target.value)} placeholder="nome" style={{ display: 'block' }} />
          </label>
          <label style={{ fontSize: 12 }}>Emissão de
            <input type="date" value={filtros.dataInicio} onChange={(e) => setFiltro('dataInicio', e.target.value)} style={{ display: 'block' }} />
          </label>
          <label style={{ fontSize: 12 }}>até
            <input type="date" value={filtros.dataFim} onChange={(e) => setFiltro('dataFim', e.target.value)} style={{ display: 'block' }} />
          </label>
          <label style={{ fontSize: 12 }}>Busca
            <input type="text" value={filtros.busca} onChange={(e) => setFiltro('busca', e.target.value)} placeholder="CT-e, cidade" style={{ display: 'block' }} />
          </label>
          <button type="button" className="btn-secondary" onClick={() => setFiltros({ status: '', bandaMinima: '0', busca: '', email: '', transportadora: '', dataInicio: '', dataFim: '' })}>Limpar</button>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <button type="button" className="btn-primary" disabled={ocupado || !alvo.length} onClick={enviarAlvo}>Enviar e-mail ({alvoRotulo})</button>
          <button type="button" className="btn-secondary" disabled={ocupado || !alvo.length} onClick={limparEnvio}>Limpar envio ({alvoRotulo})</button>
          <span style={{ fontSize: 12, color: '#475569' }}>
            {resumo.qtd} CT-e(s) · {resumo.novos} novo(s) · {resumo.enviados} enviado(s)
            {resumo.qtd >= LIMITE_LISTA_ALERTAS_PCT ? ` · mostrando os ${LIMITE_LISTA_ALERTAS_PCT.toLocaleString('pt-BR')} maiores` : ''}
          </span>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead>
              <tr>
                <th style={th}><input type="checkbox" checked={todosMarcados} onChange={() => setSelecionados(todosMarcados ? new Set() : new Set(alertas.map((a) => a.id)))} /></th>
                {['CT-e', 'Emissão', 'Transportadora', 'Rota', 'Valor NF', 'Frete cobrado', '% Frete', 'E-mail', 'Status', 'Ação'].map((h) => <th key={h} style={th}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {carregando ? <tr><td style={td} colSpan={11}>Carregando...</td></tr> : null}
              {!carregando && !alertas.length ? <tr><td style={td} colSpan={11}>Nenhum alerta encontrado. Use "Varrer base" para buscar nos CT-e existentes.</td></tr> : null}
              {alertas.map((a) => {
                const p = Number(a.percentual_frete);
                return (
                  <tr key={a.id} style={{ background: selecionados.has(a.id) ? '#eff6ff' : bgPct(p) }}>
                    <td style={td}><input type="checkbox" checked={selecionados.has(a.id)} onChange={() => alternar(a.id)} /></td>
                    <td style={td}><strong>{a.numero_cte || '—'}</strong>{a.observacao ? <div style={{ color: '#64748b', fontSize: 11 }}>{a.observacao}</div> : null}</td>
                    <td style={td}>{dataBr(a.data_emissao)}</td>
                    <td style={td}>{a.transportadora || '—'}</td>
                    <td style={td}>{[a.cidade_origem, a.uf_origem].filter(Boolean).join('/')} → {[a.cidade_destino, a.uf_destino].filter(Boolean).join('/')}</td>
                    <td style={{ ...td, textAlign: 'right' }}>{moeda(a.valor_nf)}</td>
                    <td style={{ ...td, textAlign: 'right' }}>{moeda(a.valor_cte)}</td>
                    <td style={{ ...td, textAlign: 'right', fontWeight: 700, fontSize: 14, color: corPct(p) }}>{pctFmt(p)}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap', color: a.email_enviado_em ? '#15803d' : '#64748b' }}>
                      {a.email_enviado_em ? <>✔ Enviado<div style={{ fontSize: 11 }}>{dataHoraBr(a.email_enviado_em)}</div></> : 'Não enviado'}
                    </td>
                    <td style={{ ...td, color: COR_STATUS[a.status], fontWeight: 600 }}>{ROTULO_STATUS[a.status] || a.status}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      <button type="button" className="btn-secondary" onClick={() => marcar(a, 'ok')}>Ok</button>{' '}
                      <button type="button" className="btn-secondary" onClick={() => marcar(a, 'anomalia')}>Anomalia</button>
                      {a.status !== 'novo' ? <>{' '}<button type="button" className="btn-secondary" onClick={() => marcar(a, 'novo')}>Reabrir</button></> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── Aba Configuração & Exclusões ────────────────────────────────────────────

function InputTransportadoraAutocomplete({ value, onChange }) {
  const [sugestoes, setSugestoes] = useState([]);
  const [aberto, setAberto] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const timer = useCallback((fn, ms) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); }, []);

  useEffect(() => {
    if (!value || value.length < 2) { setSugestoes([]); setAberto(false); return; }
    setBuscando(true);
    const cancel = timer(async () => {
      const r = await buscarTransportadorasSugestoes(value);
      setSugestoes(r);
      setAberto(r.length > 0);
      setBuscando(false);
    }, 350);
    return cancel;
  }, [value, timer]);

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => { if (sugestoes.length) setAberto(true); }}
        onBlur={() => setTimeout(() => setAberto(false), 180)}
        placeholder="Digite parte do nome..."
        style={{ display: 'block', width: '100%', boxSizing: 'border-box' }}
        autoComplete="off"
      />
      {buscando && <span style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 11, color: '#94a3b8' }}>buscando…</span>}
      {aberto && sugestoes.length > 0 && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 999,
          background: '#fff', border: '1px solid #cbd5e1', borderRadius: 6,
          boxShadow: '0 4px 16px rgba(0,0,0,.12)', maxHeight: 220, overflowY: 'auto',
        }}>
          {sugestoes.map((s) => (
            <div
              key={s}
              onMouseDown={() => { onChange(s); setAberto(false); setSugestoes([]); }}
              style={{ padding: '7px 10px', fontSize: 12, cursor: 'pointer', borderBottom: '1px solid #f1f5f9' }}
              onMouseEnter={(e) => (e.currentTarget.style.background = '#f0f9ff')}
              onMouseLeave={(e) => (e.currentTarget.style.background = '')}
            >
              {s}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AbaConfigGlobal({ configs, excluidos, onRecarregar, usuario }) {
  const [novoExcl, setNovoExcl] = useState({ transportadora: '', canal: '', motivo: '' });
  const [novoCanal, setNovoCanal] = useState('');
  const [msg, setMsg] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [transpAlertas, setTranspAlertas] = useState([]);

  useEffect(() => {
    listarTransportadorasNosAlertas().then(setTranspAlertas).catch(() => {});
  }, [excluidos]);

  async function adicionarExcluidoLocal() {
    if (!novoExcl.transportadora.trim()) { setMsg('Informe o nome da transportadora.'); return; }
    setOcupado(true);
    try {
      await adicionarExcluido(novoExcl, usuario);
      setNovoExcl({ transportadora: '', canal: '', motivo: '' });
      setMsg('Transportadora excluída registrada.');
      onRecarregar();
    } catch (e) { setMsg(e.message); } finally { setOcupado(false); }
  }

  async function removerExcluidoLocal(id) {
    if (!window.confirm('Remover esta exclusão?')) return;
    try { await removerExcluido(id); onRecarregar(); } catch (e) { setMsg(e.message); }
  }

  async function adicionarCanalLocal() {
    const c = novoCanal.trim().toUpperCase();
    if (!c) { setMsg('Informe o nome do canal.'); return; }
    setOcupado(true);
    try {
      await salvarConfigCanal({ canal: c, limiar_percentual: 10, ativo: true, enviar_email: true, emails: '' }, usuario);
      setNovoCanal('');
      setMsg(`Canal ${c} adicionado.`);
      onRecarregar();
    } catch (e) { setMsg(e.message); } finally { setOcupado(false); }
  }

  async function removerCanalLocal(canal) {
    if (!window.confirm(`Remover o canal "${canal}" da monitoração? Os alertas já registrados não são apagados.`)) return;
    try { await excluirConfigCanal(canal); onRecarregar(); } catch (e) { setMsg(e.message); }
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="panel-card" style={{ display: 'grid', gap: 12 }}>
        <div className="panel-title">Canais monitorados</div>
        <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>Apenas canais com linha ativa geram alertas na importação. "A DEFINIR" e outros canais sem linha são ignorados automaticamente.</p>
        <table style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead><tr>{['Canal', 'Limiar', 'Ativo', 'E-mail automático', 'Destinatários', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {configs.map((c) => (
              <tr key={c.canal}>
                <td style={td}><strong>{c.canal}</strong></td>
                <td style={td}>{c.limiar_percentual}%</td>
                <td style={td}>{c.ativo ? '✔ Ativo' : '—'}</td>
                <td style={td}>{c.enviar_email ? '✔ Sim' : '—'}</td>
                <td style={{ ...td, fontSize: 11, color: '#64748b' }}>{c.emails || '—'}</td>
                <td style={td}><button type="button" className="btn-secondary" onClick={() => removerCanalLocal(c.canal)}>Remover</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}>
          <label style={{ fontSize: 12 }}>Adicionar canal
            <select value={novoCanal} onChange={(e) => setNovoCanal(e.target.value)} style={{ display: 'block' }}>
              <option value="">Selecione...</option>
              {CANAIS_NOVOS.filter((c) => !configs.find((cf) => cf.canal === c)).map((c) => <option key={c} value={c}>{c}</option>)}
              <option value="CUSTOM">Outro (digitar)</option>
            </select>
          </label>
          {novoCanal === 'CUSTOM' ? (
            <input type="text" placeholder="Nome do canal" onChange={(e) => setNovoCanal(e.target.value)} style={{ fontSize: 12 }} />
          ) : null}
          <button type="button" className="btn-secondary" disabled={ocupado || !novoCanal || novoCanal === 'CUSTOM'} onClick={adicionarCanalLocal}>Adicionar canal</button>
        </div>
      </div>

      <div className="panel-card" style={{ display: 'grid', gap: 12 }}>
        <div className="panel-title">Transportadoras excluídas dos alertas de %</div>
        <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>Transportadoras nesta lista são ignoradas na detecção, mesmo que o frete esteja acima do limiar. Canal em branco = excluída de todos os canais.</p>
        {excluidos.length > 0 ? (
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead><tr>{['Transportadora', 'Canal', 'Motivo', 'Excluída por', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {excluidos.map((e) => (
                <tr key={e.id}>
                  <td style={td}><strong>{e.transportadora}</strong></td>
                  <td style={td}>{e.canal || <span style={{ color: '#94a3b8' }}>Todos os canais</span>}</td>
                  <td style={{ ...td, color: '#64748b' }}>{e.motivo || '—'}</td>
                  <td style={{ ...td, fontSize: 11, color: '#64748b' }}>{e.criado_por || '—'}</td>
                  <td style={td}><button type="button" className="btn-secondary" onClick={() => removerExcluidoLocal(e.id)}>Remover</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p style={{ margin: 0, fontSize: 12, color: '#94a3b8' }}>Nenhuma exclusão cadastrada.</p>}

        {transpAlertas.length > 0 ? (
          <div>
            <div style={{ fontSize: 11, color: '#475569', marginBottom: 6 }}>
              Transportadoras presentes nos alertas — clique para selecionar:
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 160, overflowY: 'auto', padding: '2px 0' }}>
              {transpAlertas.map((t) => {
                const jaExcluida = excluidos.some((e) => e.transportadora.toLowerCase() === t.transportadora.toLowerCase());
                return (
                  <button
                    key={t.transportadora}
                    type="button"
                    onClick={() => setNovoExcl((n) => ({ ...n, transportadora: t.transportadora }))}
                    style={{
                      fontSize: 11, padding: '4px 10px', borderRadius: 20, cursor: 'pointer', border: '1px solid',
                      borderColor: jaExcluida ? '#86efac' : corPct(t.avgPct) + '80',
                      background: jaExcluida ? '#f0fdf4' : bgPct(t.avgPct),
                      color: jaExcluida ? '#15803d' : corPct(t.avgPct),
                      opacity: jaExcluida ? 0.6 : 1,
                      textDecoration: jaExcluida ? 'line-through' : 'none',
                    }}
                    title={`${t.qtd} CT-e(s) · % médio ${pctFmt(t.avgPct)}${jaExcluida ? ' · já excluída' : ''}`}
                  >
                    {t.transportadora}
                    <span style={{ marginLeft: 4, fontSize: 10, opacity: .7 }}>{pctFmt(t.avgPct, 0)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 2fr auto', gap: 8, alignItems: 'end' }}>
          <label style={{ fontSize: 12 }}>Transportadora
            <InputTransportadoraAutocomplete value={novoExcl.transportadora} onChange={(v) => setNovoExcl({ ...novoExcl, transportadora: v })} />
          </label>
          <label style={{ fontSize: 12 }}>Canal (opcional)
            <select value={novoExcl.canal} onChange={(e) => setNovoExcl({ ...novoExcl, canal: e.target.value })} style={{ display: 'block', width: '100%' }}>
              <option value="">Todos</option>
              {configs.map((c) => <option key={c.canal} value={c.canal}>{c.canal}</option>)}
            </select>
          </label>
          <label style={{ fontSize: 12 }}>Motivo (opcional)
            <input type="text" value={novoExcl.motivo} onChange={(e) => setNovoExcl({ ...novoExcl, motivo: e.target.value })} placeholder="ex.: fracionado sem NF própria" style={{ display: 'block', width: '100%' }} />
          </label>
          <button type="button" className="btn-primary" disabled={ocupado} onClick={adicionarExcluidoLocal} style={{ alignSelf: 'end' }}>Excluir transportadora</button>
        </div>
        {msg ? <div className="hint-box compact">{msg}</div> : null}
      </div>
    </div>
  );
}

// ─── Página principal ─────────────────────────────────────────────────────────

export default function AlertasFretePctPage({ sessao }) {
  const usuario = sessao?.nome || sessao?.email || '';
  const [configs, setConfigs] = useState([]);
  const [excluidos, setExcluidos] = useState([]);
  const [abaAtiva, setAbaAtiva] = useState(() => {
    try { return localStorage.getItem(CHAVE_ABA) || null; } catch { return null; }
  });
  const ultimoEnvio = useMemo(() => lerUltimoEnvioAutoPercentual(), []);

  const recarregar = useCallback(async () => {
    const [cfgs, excls] = await Promise.all([carregarConfigsCanais(), carregarExcluidos()]);
    setConfigs(cfgs);
    setExcluidos(excls);
    setAbaAtiva((atual) => {
      const valida = cfgs.find((c) => c.canal === atual) ? atual : (cfgs[0]?.canal || 'config');
      try { localStorage.setItem(CHAVE_ABA, valida); } catch { /* ok */ }
      return valida;
    });
  }, []);

  useEffect(() => { recarregar(); }, [recarregar]);

  const mudarAba = (aba) => { setAbaAtiva(aba); try { localStorage.setItem(CHAVE_ABA, aba); } catch { /* ok */ } };

  const abaConfig = configs.find((c) => c.canal === abaAtiva);

  const abas = [
    ...configs.map((c) => ({ chave: c.canal, label: c.canal })),
    { chave: 'config', label: '⚙ Canais e Exclusões' },
  ];

  return (
    <div className="page-stack">
      <div className="page-header">
        <div>
          <h1>Frete fracionado — % da NF</h1>
          <p>Detecta CT-e onde o frete supera o limiar configurado em % do valor da NF. Cada canal tem seu próprio limiar e lista de e-mails separados.</p>
        </div>
      </div>

      {ultimoEnvio && !ultimoEnvio.ok ? (
        <div className="hint-box compact" style={{ borderColor: '#b91c1c' }}>
          O e-mail automático da última importação ({dataHoraBr(ultimoEnvio.em)}, canal {ultimoEnvio.canal || '?'}) <strong>não foi enviado</strong>: {ultimoEnvio.erro || 'erro desconhecido'}.
        </div>
      ) : null}

      {/* Abas */}
      <div style={{ display: 'flex', gap: 4, borderBottom: '2px solid #e2e8f0', flexWrap: 'wrap' }}>
        {abas.map((aba) => (
          <button
            key={aba.chave}
            type="button"
            onClick={() => mudarAba(aba.chave)}
            style={{
              padding: '8px 18px', fontSize: 13, fontWeight: 600, border: 'none', cursor: 'pointer', borderRadius: '6px 6px 0 0',
              background: abaAtiva === aba.chave ? '#1D4ED8' : 'transparent',
              color: abaAtiva === aba.chave ? '#fff' : '#475569',
              borderBottom: abaAtiva === aba.chave ? '2px solid #1D4ED8' : 'none',
              marginBottom: -2,
            }}
          >{aba.label}</button>
        ))}
      </div>

      {abaAtiva === 'config' ? (
        <AbaConfigGlobal configs={configs} excluidos={excluidos} onRecarregar={recarregar} usuario={usuario} />
      ) : abaConfig ? (
        <AbaCanal
          key={abaAtiva}
          canal={abaAtiva}
          config={abaConfig}
          onConfigSalva={recarregar}
          usuario={usuario}
          excluidos={excluidos}
        />
      ) : (
        <div className="panel-card">
          <p style={{ margin: 0, color: '#64748b' }}>Nenhum canal monitorado ainda. Vá em "⚙ Canais e Exclusões" para adicionar.</p>
        </div>
      )}
    </div>
  );
}
