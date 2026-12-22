import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LIMITE_LISTA_ALERTAS_PCT,
  adicionarExcluido,
  atualizarStatusAlertaPercentual,
  buscarTransportadorasSugestoes,
  listarTransportadorasNosAlertas,
  carregarConfigsCanais,
  carregarExcluidos,
  carregarResumoAlertas,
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
  const [view, setView] = useState('mapa');   // 'mapa' | 'matriz'
  const [dim, setDim] = useState('origem');   // só no mapa
  const [metrica, setMetrica] = useState('pct');
  const [hover, setHover] = useState(null);

  // ── Mapa bubble ──────────────────────────────────────────────────────────────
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

  const maxValorMapa = useMemo(() => {
    const vals = Object.values(dadosPorUf).map((d) => metrica === 'pct' ? d.avgPct : d.qtd);
    return Math.max(...vals, 1);
  }, [dadosPorUf, metrica]);

  // ── Matriz origem × destino ──────────────────────────────────────────────────
  const { origens, destinos, matrizMap, maxMatriz } = useMemo(() => {
    const m = {};
    const oSet = new Set(); const dSet = new Set();
    for (const a of alertas) {
      const o = a.uf_origem; const d = a.uf_destino;
      if (!o || !d) continue;
      oSet.add(o); dSet.add(d);
      const k = `${o}|${d}`;
      if (!m[k]) m[k] = { qtd: 0, somaPct: 0, maxPct: 0 };
      const p = Number(a.percentual_frete || 0);
      m[k].qtd++; m[k].somaPct += p;
      if (p > m[k].maxPct) m[k].maxPct = p;
    }
    for (const d of Object.values(m)) d.avgPct = d.qtd ? d.somaPct / d.qtd : 0;
    const origens = [...oSet].sort();
    const destinos = [...dSet].sort();
    const vals = Object.values(m).map((d) => metrica === 'pct' ? d.avgPct : d.qtd);
    const maxMatriz = Math.max(...vals, 1);
    return { origens, destinos, matrizMap: m, maxMatriz };
  }, [alertas, metrica]);

  const thM = { padding: '4px 6px', fontSize: 10, fontWeight: 700, background: '#f8fafc', border: '1px solid #e2e8f0', whiteSpace: 'nowrap', position: 'sticky' };

  return (
    <div>
      {/* Controles */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: .5 }}>Mapa de calor</span>
        {[['mapa', 'Mapa'], ['matriz', 'Matriz']].map(([k, l]) => (
          <button key={k} type="button" className={view === k ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setView(k)} style={{ fontSize: 11, padding: '3px 10px' }}>{l}</button>
        ))}
        {view === 'mapa' && <>
          <span style={{ color: '#cbd5e1' }}>|</span>
          {['origem', 'destino'].map((d) => (
            <button key={d} type="button" className={dim === d ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setDim(d)} style={{ fontSize: 11, padding: '3px 10px' }}>
              {d === 'origem' ? 'Origem' : 'Destino'}
            </button>
          ))}
        </>}
        <span style={{ color: '#cbd5e1' }}>|</span>
        {[['pct', '% frete'], ['qtd', 'Qtd']].map(([k, l]) => (
          <button key={k} type="button" className={metrica === k ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setMetrica(k)} style={{ fontSize: 11, padding: '3px 10px' }}>{l}</button>
        ))}
      </div>

      {/* Mapa bubble */}
      {view === 'mapa' && (
        <div style={{ position: 'relative', display: 'inline-block' }}>
          <svg viewBox="0 0 260 275" width={260} height={275} style={{ display: 'block' }}>
            {ESTADOS_BR.map(({ uf, x, y }) => {
              const d = dadosPorUf[uf];
              const val = d ? (metrica === 'pct' ? d.avgPct : d.qtd) : 0;
              const cor = val > 0 ? corCalor(val, maxValorMapa) : '#e2e8f0';
              const r = d ? 10 + (val / maxValorMapa) * 7 : 9;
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
      )}

      {/* Matriz origem × destino */}
      {view === 'matriz' && (
        <div style={{ overflowX: 'auto', overflowY: 'auto', maxHeight: 320, maxWidth: '100%' }}>
          {origens.length === 0
            ? <p style={{ fontSize: 12, color: '#94a3b8' }}>Sem dados suficientes para a matriz.</p>
            : (
              <table style={{ borderCollapse: 'collapse', fontSize: 10 }}>
                <thead>
                  <tr>
                    <th style={{ ...thM, top: 0, left: 0, zIndex: 3, background: '#f1f5f9' }}>Orig ↓ Dest →</th>
                    {destinos.map((d) => (
                      <th key={d} style={{ ...thM, top: 0, zIndex: 2, textAlign: 'center', color: '#1D4ED8' }}>{d}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {origens.map((o) => (
                    <tr key={o}>
                      <td style={{ ...thM, left: 0, zIndex: 1, color: '#7C3AED', fontWeight: 700 }}>{o}</td>
                      {destinos.map((d) => {
                        const cell = matrizMap[`${o}|${d}`];
                        const val = cell ? (metrica === 'pct' ? cell.avgPct : cell.qtd) : 0;
                        const cor = val > 0 ? corCalor(val, maxMatriz) : 'transparent';
                        return (
                          <td key={d}
                            style={{ padding: '3px 5px', textAlign: 'center', background: cor, border: '1px solid #f1f5f9', cursor: cell ? 'default' : 'default', minWidth: 32 }}
                            title={cell ? `${o} → ${d}: ${cell.qtd} CT-e(s) · % médio ${cell.avgPct.toFixed(1)} · pico ${cell.maxPct.toFixed(1)}` : ''}>
                            {cell
                              ? <span style={{ fontWeight: 700, color: val / maxMatriz > 0.5 ? '#fff' : '#1e293b' }}>
                                  {metrica === 'pct' ? cell.avgPct.toFixed(0) + '%' : cell.qtd}
                                </span>
                              : <span style={{ color: '#e2e8f0' }}>·</span>}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
        </div>
      )}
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

// ─── Gerador de laudo HTML interativo ────────────────────────────────────────

function gerarLaudoHtml(alertas, canal, limiar) {
  const hoje = new Date().toLocaleDateString('pt-BR');
  const cabColor = canal === 'B2C' ? '#0F766E' : '#1D4ED8';

  const dados = alertas.map((a) => ({
    id: a.id,
    num: a.numero_cte || '',
    dt: a.data_emissao ? String(a.data_emissao).slice(0, 10) : '',
    tr: a.transportadora || '',
    uo: a.uf_origem || '',
    ud: a.uf_destino || '',
    co: a.cidade_origem || '',
    cd: a.cidade_destino || '',
    nf: Number(a.valor_nf || 0),
    cte: Number(a.valor_cte || 0),
    pct: Number(a.percentual_frete || 0),
    st: a.status || '',
  }));

  // Escapa backtick e < para evitar problemas no template literal e no HTML
  const dadosJson = JSON.stringify(dados).replace(/`/g, '\\u0060').replace(/</g, '\\u003c');
  const estadosJson = JSON.stringify(ESTADOS_BR);

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Laudo Frete % \u2014 ${canal} \u2014 ${hoje}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,Helvetica,sans-serif;background:#f1f5f9;color:#0f172a;font-size:13px}
#app{max-width:1200px;margin:0 auto;padding:16px}
.hdr{background:${cabColor};border-radius:10px;padding:16px 20px;color:#fff;margin-bottom:14px}
.hdr-sub{font-size:10px;text-transform:uppercase;letter-spacing:1px;opacity:.75;margin-bottom:4px}
.hdr-title{font-size:18px;font-weight:800;margin-bottom:10px}
.kpis{display:flex;gap:14px;flex-wrap:wrap}
.kpi{background:rgba(255,255,255,.18);border-radius:7px;padding:8px 14px}
.kpi-val{font-size:22px;font-weight:900}
.kpi-lbl{font-size:10px;opacity:.8}
.filtros{background:#fff;border-radius:8px;padding:12px 16px;margin-bottom:14px;display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;border:1px solid #e2e8f0;box-shadow:0 1px 3px rgba(0,0,0,.04)}
.filtros label{font-size:11px;font-weight:700;color:#374151;display:flex;flex-direction:column;gap:3px}
.filtros input,.filtros select{border:1px solid #cbd5e1;border-radius:5px;padding:5px 8px;font-size:12px;outline:none;color:#0f172a}
.filtros input:focus,.filtros select:focus{border-color:#6366f1}
.btn{padding:6px 14px;border-radius:5px;border:none;cursor:pointer;font-size:12px;font-weight:700}
.btn-pri{background:#6366f1;color:#fff}
.btn-sec{background:#f1f5f9;color:#374151;border:1px solid #cbd5e1}
.grid3{display:grid;grid-template-columns:260px 1fr 1fr;gap:14px;margin-bottom:14px;align-items:start}
.card{background:#fff;border-radius:8px;padding:14px;border:1px solid #e2e8f0;box-shadow:0 1px 3px rgba(0,0,0,.04)}
.card-title{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:#374151;margin-bottom:10px}
table{border-collapse:collapse;width:100%}
th{text-align:left;padding:7px 10px;background:#f8fafc;border-bottom:2px solid #e2e8f0;font-size:11px;white-space:nowrap;cursor:pointer;user-select:none}
th:hover{background:#f1f5f9}
td{padding:6px 10px;border-bottom:1px solid #f1f5f9;font-size:12px;vertical-align:top}
tr:hover td{background:#fafafa}
.mat-wrap{background:#fff;border-radius:8px;padding:14px;border:1px solid #e2e8f0;margin-bottom:14px;overflow-x:auto;box-shadow:0 1px 3px rgba(0,0,0,.04)}
.mat-wrap table{width:auto;min-width:100%}
.mat-wrap th,.mat-wrap td{padding:3px 6px;font-size:9px;border:1px solid #e2e8f0;white-space:nowrap}
.mat-wrap td{cursor:pointer}
.mat-wrap td:hover{opacity:.75}
.pager{display:flex;gap:6px;align-items:center;padding:10px 0;font-size:12px}
.pager button{padding:4px 10px;border-radius:4px;border:1px solid #cbd5e1;background:#fff;cursor:pointer;font-size:12px}
.pager button:hover:not([disabled]){background:#f1f5f9}
.pager button[disabled]{opacity:.4;cursor:default}
.row-cl{cursor:pointer}
.row-cl:hover td{background:#ede9fe!important}
.btn-print{position:fixed;top:14px;right:14px;z-index:999;background:#6366f1;color:#fff;border:none;padding:8px 18px;border-radius:6px;font-size:12px;font-weight:700;cursor:pointer;box-shadow:0 2px 10px rgba(0,0,0,.18)}
.btn-print:hover{background:#4f46e5}
@media print{
  .filtros,.pager,.btn-print{display:none!important}
  body{background:#fff}
  #app{padding:8px}
  .card,.mat-wrap{box-shadow:none}
  .hdr,.kpi{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  #mapa-svg circle,.mat-wrap td{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .grid3{break-inside:avoid}
  .mat-wrap{break-inside:avoid;page-break-before:auto}
  .card{break-inside:avoid}
}
</style>
</head>
<body>
<button class="btn-print" onclick="window.print()">🖨 Salvar PDF</button>
<div id="app">
  <div class="hdr">
    <div class="hdr-sub">Central de Fretes \u2014 Frete % \u2014 Canal ${canal}</div>
    <div class="hdr-title" id="hdr-title">Carregando...</div>
    <div class="kpis" id="kpis"></div>
  </div>
  <div class="filtros">
    <label>Transportadora<input id="f-tr" type="text" placeholder="Buscar..." oninput="aplicar()"></label>
    <label>UF Origem<input id="f-uo" type="text" maxlength="2" placeholder="ex: SP" oninput="aplicar()"></label>
    <label>UF Destino<input id="f-ud" type="text" maxlength="2" placeholder="ex: RJ" oninput="aplicar()"></label>
    <label>% m\u00ednimo<input id="f-pm" type="number" min="0" max="100" step="1" value="${limiar}" oninput="aplicar()"></label>
    <label>Data in\u00edcio<input id="f-di" type="date" oninput="aplicar()"></label>
    <label>Data fim<input id="f-df" type="date" oninput="aplicar()"></label>
    <label>Status<select id="f-st" onchange="aplicar()">
      <option value="">Todos</option><option>novo</option><option>em_analise</option><option>resolvido</option><option>ignorado</option>
    </select></label>
    <div style="display:flex;gap:6px;align-items:flex-end">
      <button class="btn btn-pri" onclick="aplicar()">Filtrar</button>
      <button class="btn btn-sec" onclick="limpar()">Limpar</button>
    </div>
  </div>
  <div class="grid3">
    <div class="card">
      <div class="card-title">Mapa \u00b7 Origem</div>
      <svg id="mapa-svg" viewBox="0 0 260 275" width="232" height="246" xmlns="http://www.w3.org/2000/svg"></svg>
      <div style="font-size:10px;color:#94a3b8;margin-top:6px">Clique em um estado para filtrar</div>
    </div>
    <div class="card">
      <div class="card-title">Top Origens (UF)</div>
      <div id="top-uf"></div>
    </div>
    <div class="card">
      <div class="card-title">Top Transportadoras</div>
      <div id="top-tr"></div>
    </div>
  </div>
  <div class="mat-wrap">
    <div class="card-title" style="margin-bottom:8px">Matriz Origem \u00d7 Destino
      <span style="font-size:10px;color:#64748b;font-weight:400">(clique em uma c\u00e9lula para filtrar)</span>
    </div>
    <div id="mat"></div>
  </div>
  <div class="card" style="margin-bottom:14px">
    <div class="card-title" id="dtl-title">Detalhamento</div>
    <div style="overflow-x:auto"><table><thead id="dtl-head"></thead><tbody id="dtl-body"></tbody></table></div>
    <div class="pager" id="pager"></div>
  </div>
  <p style="font-size:11px;color:#94a3b8;text-align:center;padding:8px 0">
    Central de Fretes \u00b7 laudo gerado em ${hoje} \u00b7 canal ${canal} \u00b7 limiar ${limiar}%
  </p>
</div>
<script>
var DADOS = ${dadosJson};
var EST = ${estadosJson};
var LIMIAR = ${limiar};
var _ftr = {tr:'',uo:'',ud:'',pm:${limiar},di:'',df:'',st:'',mo:'',md:''};
var _ord = {col:'pct',asc:false};
var _pag = {cur:0,tam:25};
var _atual = DADOS.slice();

function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function att(s){return String(s||'').replace(/&/g,'&amp;').replace(/"/g,'&quot;');}
function brl(v){return 'R$\u00a0'+Number(v||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});}
function pfmt(v){return Number(v||0).toFixed(1)+'%';}
function dBr(s){if(!s)return '\u2014';var p=s.split('-');return p.length===3?p[2]+'/'+p[1]+'/'+p[0]:s;}
function corPct(v){v=Number(v||0);return v>=20?'#dc2626':v>=15?'#d97706':'#16a34a';}
function corC(r){var h=Math.round(120*(1-Math.min(1,Math.max(0,r))));return 'hsl('+h+',72%,52%)';}

function aplicar(){
  _ftr.tr=(document.getElementById('f-tr').value||'').toLowerCase().trim();
  _ftr.uo=(document.getElementById('f-uo').value||'').toUpperCase().trim();
  _ftr.ud=(document.getElementById('f-ud').value||'').toUpperCase().trim();
  _ftr.pm=parseFloat(document.getElementById('f-pm').value||'0')||0;
  _ftr.di=document.getElementById('f-di').value||'';
  _ftr.df=document.getElementById('f-df').value||'';
  _ftr.st=document.getElementById('f-st').value||'';
  _pag.cur=0;
  _atual=DADOS.filter(function(a){
    if(_ftr.tr&&a.tr.toLowerCase().indexOf(_ftr.tr)<0)return false;
    if(_ftr.uo&&a.uo!==_ftr.uo)return false;
    if(_ftr.ud&&a.ud!==_ftr.ud)return false;
    if(_ftr.pm>0&&a.pct<_ftr.pm)return false;
    if(_ftr.di&&a.dt<_ftr.di)return false;
    if(_ftr.df&&a.dt>_ftr.df)return false;
    if(_ftr.st&&a.st!==_ftr.st)return false;
    if(_ftr.mo&&a.uo!==_ftr.mo)return false;
    if(_ftr.md&&a.ud!==_ftr.md)return false;
    return true;
  });
  _atual.sort(function(a,b){var v=_ord.asc?1:-1;var av=a[_ord.col],bv=b[_ord.col];return av<bv?-v:av>bv?v:0;});
  render();
}

function limpar(){
  document.getElementById('f-tr').value='';
  document.getElementById('f-uo').value='';
  document.getElementById('f-ud').value='';
  document.getElementById('f-pm').value=LIMIAR;
  document.getElementById('f-di').value='';
  document.getElementById('f-df').value='';
  document.getElementById('f-st').value='';
  _ftr={tr:'',uo:'',ud:'',pm:LIMIAR,di:'',df:'',st:'',mo:'',md:''};
  _pag.cur=0;
  _atual=DADOS.slice();
  _atual.sort(function(a,b){return b.pct-a.pct;});
  render();
}

function sortBy(col){
  if(_ord.col===col)_ord.asc=!_ord.asc;else{_ord.col=col;_ord.asc=false;}
  _atual.sort(function(a,b){var v=_ord.asc?1:-1;var av=a[col],bv=b[col];return av<bv?-v:av>bv?v:0;});
  _pag.cur=0;
  render();
}

function filtrarUF(uf){
  var novo=_ftr.uo===uf?'':uf;
  document.getElementById('f-uo').value=novo;
  _ftr.uo=novo;
  _pag.cur=0;
  aplicar();
}

function filtrarMat(o,d){
  if(_ftr.mo===o&&_ftr.md===d){_ftr.mo='';_ftr.md='';}else{_ftr.mo=o;_ftr.md=d;}
  document.getElementById('f-uo').value=_ftr.mo;
  document.getElementById('f-ud').value=_ftr.md;
  aplicar();
}

function clkTR(el){
  var nome=el.getAttribute('data-tr')||'';
  var novo=_ftr.tr===nome.toLowerCase()?'':nome;
  document.getElementById('f-tr').value=novo;
  aplicar();
}

function render(){renderHdr();renderMapa();renderTopUF();renderTopTR();renderMat();renderDtl();}

function renderHdr(){
  var n=_atual.length,tf=0,tn=0,a15=0,a20=0;
  for(var i=0;i<n;i++){tf+=_atual[i].cte;tn+=_atual[i].nf;if(_atual[i].pct>=15)a15++;if(_atual[i].pct>=20)a20++;}
  var avg=tn>0?tf/tn*100:0;
  document.getElementById('hdr-title').textContent='Frete acima de '+LIMIAR+'% da NF \u2014 '+n+' CT-e(s)';
  document.getElementById('kpis').innerHTML=
    '<div class="kpi"><div class="kpi-val">'+pfmt(avg)+'</div><div class="kpi-lbl">% m\u00e9dio frete/NF</div></div>'+
    '<div class="kpi"><div class="kpi-val">'+a15+'</div><div class="kpi-lbl">acima de 15%</div></div>'+
    '<div class="kpi"><div class="kpi-val">'+a20+'</div><div class="kpi-lbl">acima de 20%</div></div>'+
    '<div class="kpi"><div class="kpi-val">'+brl(tf)+'</div><div class="kpi-lbl">total frete</div></div>';
}

function renderMapa(){
  var ufM={},maxAvg=0,k,a2;
  for(var i=0;i<_atual.length;i++){var uo=_atual[i].uo;if(!uo)continue;if(!ufM[uo])ufM[uo]={q:0,s:0};ufM[uo].q++;ufM[uo].s+=_atual[i].pct;}
  for(k in ufM){a2=ufM[k].s/ufM[k].q;if(a2>maxAvg)maxAvg=a2;}
  var h='';
  for(var j=0;j<EST.length;j++){
    var e=EST[j],d=ufM[e.uf],val=d?d.s/d.q:0,r=d?(10+(val/(maxAvg||1))*7).toFixed(1):'8';
    var cor=d?corC(val/(maxAvg||1)):'#e2e8f0';
    var sk=_ftr.uo===e.uf?' stroke="#6366f1" stroke-width="2.5"':' stroke="#fff" stroke-width="1.2"';
    h+='<circle style="cursor:pointer" cx="'+e.x+'" cy="'+e.y+'" r="'+r+'" fill="'+cor+'"'+sk+' opacity="'+(d?1:0.5)+'" onclick="filtrarUF(\''+e.uf+'\')" />';
    h+='<text x="'+e.x+'" y="'+e.y+'" text-anchor="middle" dominant-baseline="middle" font-size="7" fill="'+(d?'#1e293b':'#94a3b8')+'" font-weight="'+(d?'bold':'normal')+'" font-family="Arial,sans-serif" style="pointer-events:none">'+e.uf+'</text>';
  }
  document.getElementById('mapa-svg').innerHTML=h;
}

function renderTopUF(){
  var ufM={};
  for(var i=0;i<_atual.length;i++){var uo=_atual[i].uo||'N/D';if(!ufM[uo])ufM[uo]={q:0,s:0,mx:0,f:0};ufM[uo].q++;ufM[uo].s+=_atual[i].pct;if(_atual[i].pct>ufM[uo].mx)ufM[uo].mx=_atual[i].pct;ufM[uo].f+=_atual[i].cte;}
  var arr=Object.keys(ufM).map(function(k){return{uf:k,q:ufM[k].q,avg:ufM[k].s/ufM[k].q,mx:ufM[k].mx,f:ufM[k].f};});
  arr.sort(function(a,b){return b.avg-a.avg;});arr=arr.slice(0,8);
  var h='<table><thead><tr><th>UF</th><th style="text-align:center">CT-e</th><th style="text-align:right">M\u00e9d%</th><th style="text-align:right">Pico</th><th style="text-align:right">Frete</th></tr></thead><tbody>';
  for(var i=0;i<arr.length;i++){
    var u=arr[i],bg=_ftr.uo===u.uf?'background:#ede9fe':'';
    h+='<tr class="row-cl" style="'+bg+'" onclick="filtrarUF(\''+esc(u.uf)+'\')">';
    h+='<td><strong>'+esc(u.uf)+'</strong></td><td style="text-align:center">'+u.q+'</td>';
    h+='<td style="text-align:right;font-weight:700;color:'+corPct(u.avg)+'">'+pfmt(u.avg)+'</td>';
    h+='<td style="text-align:right;color:'+corPct(u.mx)+'">'+pfmt(u.mx)+'</td>';
    h+='<td style="text-align:right">'+brl(u.f)+'</td></tr>';
  }
  h+='</tbody></table>';
  document.getElementById('top-uf').innerHTML=h;
}

function renderTopTR(){
  var trM={};
  for(var i=0;i<_atual.length;i++){var tr=_atual[i].tr||'\u2014';if(!trM[tr])trM[tr]={q:0,s:0,mx:0};trM[tr].q++;trM[tr].s+=_atual[i].pct;if(_atual[i].pct>trM[tr].mx)trM[tr].mx=_atual[i].pct;}
  var arr=Object.keys(trM).map(function(k){return{nome:k,q:trM[k].q,avg:trM[k].s/trM[k].q,mx:trM[k].mx};});
  arr.sort(function(a,b){return b.avg-a.avg;});arr=arr.slice(0,8);
  var h='<table><thead><tr><th>Transportadora</th><th style="text-align:center">CT-e</th><th style="text-align:right">M\u00e9d%</th><th style="text-align:right">Pico</th></tr></thead><tbody>';
  for(var i=0;i<arr.length;i++){
    var t=arr[i],bg=_ftr.tr===t.nome.toLowerCase()?'background:#ede9fe':'';
    h+='<tr class="row-cl" data-tr="'+att(t.nome)+'" style="'+bg+'" onclick="clkTR(this)">';
    h+='<td><strong>'+esc(t.nome)+'</strong></td><td style="text-align:center">'+t.q+'</td>';
    h+='<td style="text-align:right;font-weight:700;color:'+corPct(t.avg)+'">'+pfmt(t.avg)+'</td>';
    h+='<td style="text-align:right;color:'+corPct(t.mx)+'">'+pfmt(t.mx)+'</td></tr>';
  }
  h+='</tbody></table>';
  document.getElementById('top-tr').innerHTML=h;
}

function renderMat(){
  var matM={},oSet={},dSet={},k;
  for(var i=0;i<_atual.length;i++){var o=_atual[i].uo,d=_atual[i].ud;if(!o||!d)continue;oSet[o]=1;dSet[d]=1;k=o+'|'+d;if(!matM[k])matM[k]={q:0,s:0};matM[k].q++;matM[k].s+=_atual[i].pct;}
  var origens=Object.keys(oSet).sort(),destinos=Object.keys(dSet).sort();
  if(!origens.length){document.getElementById('mat').innerHTML='<p style="color:#94a3b8;font-size:12px">Sem dados de UF.</p>';return;}
  var maxMat=0;
  for(k in matM){var av=matM[k].s/matM[k].q;if(av>maxMat)maxMat=av;}
  var h='<table><thead><tr><th style="background:#f8fafc">\u2193orig / dest\u2192</th>';
  for(var di=0;di<destinos.length;di++)h+='<th style="color:#1D4ED8;text-align:center">'+esc(destinos[di])+'</th>';
  h+='</tr></thead><tbody>';
  for(var oi=0;oi<origens.length;oi++){
    var o2=origens[oi],rowBg=_ftr.mo===o2?'background:#f0fdf4':'';
    h+='<tr><td style="color:#7C3AED;font-weight:700;padding:3px 6px;'+rowBg+'">'+esc(o2)+'</td>';
    for(var di2=0;di2<destinos.length;di2++){
      var d2=destinos[di2],cell=matM[o2+'|'+d2];
      var val2=cell?cell.s/cell.q:0,r2=maxMat>0?val2/maxMat:0;
      var cor2=cell?corC(r2):'#f8fafc';
      var dark=r2>0.55;
      var cellBdr=(_ftr.mo===o2&&_ftr.md===d2)?'outline:2px solid #6366f1;outline-offset:-2px;':'';
      var tt=cell?att(o2)+'->'+att(d2)+': '+cell.q+' CT-e(s), '+(cell.s/cell.q).toFixed(1)+'% med':'';
      h+='<td title="'+tt+'" style="text-align:center;background:'+cor2+';min-width:30px;'+cellBdr+'" onclick="filtrarMat(\''+esc(o2)+'\',\''+esc(d2)+'\')">';
      h+=cell?'<span style="font-weight:700;color:'+(dark?'#fff':'#1e293b')+'">'+(cell.s/cell.q).toFixed(0)+'%</span>':'<span style="color:#ddd">\u00b7</span>';
      h+='</td>';
    }
    h+='</tr>';
  }
  h+='</tbody></table>';
  document.getElementById('mat').innerHTML=h;
}

function renderDtl(){
  var n=_atual.length,total=Math.ceil(n/_pag.tam)||1,start=_pag.cur*_pag.tam,sl=_atual.slice(start,start+_pag.tam);
  document.getElementById('dtl-title').textContent='Detalhamento \u2014 '+n+' CT-e(s)';
  var cols=[['num','CT-e'],['tr','Transportadora'],['uo','Orig'],['ud','Dest'],['dt','Data'],['nf','Valor NF'],['cte','Frete'],['pct','% Frete']];
  var hh='<tr>';
  for(var c=0;c<cols.length;c++){var suf=_ord.col===cols[c][0]?(_ord.asc?' \u2191':' \u2193'):'';var al=c>=5?'text-align:right':'';hh+='<th style="'+al+'" onclick="sortBy(\''+cols[c][0]+'\')">'+cols[c][1]+suf+'</th>';}
  hh+='</tr>';
  document.getElementById('dtl-head').innerHTML=hh;
  var tb='';
  for(var i=0;i<sl.length;i++){
    var a=sl[i],bg=i%2?'':'background:#fafafa';
    tb+='<tr style="'+bg+'">';
    tb+='<td><strong>'+esc(a.num||'\u2014')+'</strong><br><span style="color:#64748b;font-size:10px">'+dBr(a.dt)+'</span></td>';
    tb+='<td>'+esc(a.tr||'\u2014')+'</td>';
    tb+='<td><span style="color:#7C3AED;font-weight:700">'+esc(a.uo||'\u2014')+'</span> \u2192 '+esc(a.ud||'\u2014')+'<br><span style="font-size:10px;color:#94a3b8">'+esc(a.co||'')+' \u2192 '+esc(a.cd||'')+'</span></td>';
    tb+='<td style="text-align:right">'+brl(a.nf)+'</td>';
    tb+='<td style="text-align:right">'+brl(a.cte)+'</td>';
    tb+='<td style="text-align:right;font-size:14px;font-weight:900;color:'+corPct(a.pct)+'">'+pfmt(a.pct)+'</td></tr>';
  }
  document.getElementById('dtl-body').innerHTML=tb;
  var pg='<span style="color:#64748b">'+(n>0?(start+1)+'-'+Math.min(start+_pag.tam,n)+' de '+n:'0 resultados')+'</span> ';
  pg+='<button onclick="_pag.cur=0;render()"'+((_pag.cur===0)?' disabled':'')+'>\u00ab</button>';
  pg+='<button onclick="_pag.cur--;render()"'+((_pag.cur===0)?' disabled':'')+'>\u2039</button>';
  pg+='<button onclick="_pag.cur++;render()"'+((_pag.cur>=total-1)?' disabled':'')+'>\u203a</button>';
  pg+='<button onclick="_pag.cur='+(total-1)+';render()"'+((_pag.cur>=total-1)?' disabled':'')+'>\u00bb</button>';
  document.getElementById('pager').innerHTML=pg;
}

_atual.sort(function(a,b){return b.pct-a.pct;});
render();
</script>
</body>
</html>`;
}

// ─── Aba de canal ────────────────────────────────────────────────────────────

function AbaCanal({ canal, config, onConfigSalva, onExcluido, usuario, excluidos }) {
  const [limiarEdit, setLimiarEdit] = useState(String(config?.limiar_percentual ?? 10));
  const [minimoEdit, setMinimoEdit] = useState(String(config?.valor_minimo_nf ?? 0));
  const [configEdit, setConfigEdit] = useState(config || { canal, limiar_percentual: 10, ativo: true, enviar_email: true, emails: '' });
  const [alertas, setAlertas] = useState([]);
  const [filtros, setFiltros] = useState({ status: '', bandaMinima: '0', busca: '', email: '', transportadora: '', dataInicio: '', dataFim: '' });
  const [selecionados, setSelecionados] = useState(() => new Set());
  const [carregando, setCarregando] = useState(true);
  const [msg, setMsg] = useState('');
  const [varredura, setVarredura] = useState({ inicio: '', fim: '' });
  const [ocupado, setOcupado] = useState(false);
  const [transpDoCanal, setTranspDoCanal] = useState([]);
  const [msgExcl, setMsgExcl] = useState('');
  const [novoExcl, setNovoExcl] = useState({ transportadora: '', motivo: '' });
  const [resumoBanco, setResumoBanco] = useState(null);

  const excluidos_canal = excluidos.filter((e) => !e.canal || e.canal === canal);

  useEffect(() => {
    listarTransportadorasNosAlertas(canal).then(setTranspDoCanal).catch(() => {});
  }, [canal, excluidos]);

  async function excluirTransp(nome) {
    try {
      await adicionarExcluido({ transportadora: nome, canal, motivo: '' }, usuario);
      setMsgExcl(`"${nome}" excluída dos alertas do ${canal}.`);
      onExcluido?.();
    } catch (e) { setMsgExcl(e.message); }
  }

  async function reincluirTransp(id, nome) {
    try {
      await removerExcluido(id);
      setMsgExcl(`"${nome}" reincluída.`);
      onExcluido?.();
    } catch (e) { setMsgExcl(e.message); }
  }

  useEffect(() => { setConfigEdit(config || { canal, limiar_percentual: 10, ativo: true, enviar_email: true, emails: '' }); setLimiarEdit(String(config?.limiar_percentual ?? 10)); setMinimoEdit(String(config?.valor_minimo_nf ?? 0)); }, [config, canal]);

  const setFiltro = (k, v) => setFiltros((f) => ({ ...f, [k]: v }));

  const carregar = useCallback(async () => {
    setCarregando(true);
    const filtrosQuery = {
      canal,
      status: filtros.status,
      limiarMinimo: Number(filtros.bandaMinima) || 0,
      valorMinimo: Number(config?.valor_minimo_nf) || 0,
      busca: filtros.busca,
      email: filtros.email,
      transportadora: filtros.transportadora,
      dataInicio: filtros.dataInicio,
      dataFim: filtros.dataFim,
    };
    try {
      const [lista, resumo] = await Promise.all([
        listarAlertasPercentuais(filtrosQuery),
        carregarResumoAlertas(filtrosQuery),
      ]);
      setAlertas(lista);
      setResumoBanco(resumo);
      setSelecionados((atual) => new Set(lista.filter((a) => atual.has(a.id)).map((a) => a.id)));
    } catch (e) { setMsg(e.message); } finally { setCarregando(false); }
  }, [canal, filtros, config?.valor_minimo_nf]);

  useEffect(() => { carregar(); }, [carregar]);

  const resumo = useResumo(alertas);
  const alvo = useMemo(() => (selecionados.size ? alertas.filter((a) => selecionados.has(a.id)) : alertas), [alertas, selecionados]);
  const alvoRotulo = selecionados.size ? `${alvo.length} selecionado(s)` : `${alvo.length} do filtro`;
  const todosMarcados = alertas.length > 0 && selecionados.size === alertas.length;

  function alternar(id) { setSelecionados((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; }); }

  async function salvarConfig() {
    setOcupado(true);
    try {
      await salvarConfigCanal({ ...configEdit, canal, limiar_percentual: limiarEdit, valor_minimo_nf: minimoEdit }, usuario);
      setMsg(`Configuração do canal ${canal} salva.`);
      onConfigSalva();
    } catch (e) { setMsg(e.message); } finally { setOcupado(false); }
  }

  async function varrer() {
    setOcupado(true);
    setMsg('Varrendo a base...');
    try {
      const n = await varrerBaseAlertasPercentuais({ canal, limiar_percentual: Number(limiarEdit), valor_minimo_nf: Number(minimoEdit) || 0, dataInicio: varredura.inicio, dataFim: varredura.fim });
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

  function baixarLaudo() {
    if (!alertas.length) return;
    const html = gerarLaudoHtml(alertas, canal, Number(limiarEdit));
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    // Abre em nova aba (blob URL roda scripts sem restrição de Zone.Identifier)
    window.open(url, '_blank');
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
          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            Só considerar NF (venda) ≥ (R$)
            <input type="number" min="0" step="100" value={minimoEdit} onChange={(e) => setMinimoEdit(e.target.value)} style={{ width: 130 }} />
          </label>
          {[0, 3000].map((v) => (
            <button key={v} type="button" className={Number(minimoEdit) === v ? 'btn-primary' : 'btn-secondary'} onClick={() => setMinimoEdit(String(v))}>{v ? moeda(v).replace(',00', '') : 'Sem mínimo'}</button>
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

      {/* Transportadoras — exclusões do canal */}
      <div className="panel-card" style={{ display: 'grid', gap: 10 }}>
        <div className="panel-title">Transportadoras ignoradas nos alertas — {canal}</div>

        {/* Já excluídas */}
        {excluidos_canal.length > 0 && (
          <div>
            <div style={{ fontSize: 11, color: '#475569', marginBottom: 6 }}>Já excluídas deste canal:</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {excluidos_canal.map((e) => (
                <div key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 20, fontSize: 12, background: '#f0fdf4', border: '1px solid #86efac' }}>
                  <span style={{ color: '#6b7280', textDecoration: 'line-through' }}>{e.transportadora}</span>
                  {e.canal ? <span style={{ fontSize: 10, color: '#94a3b8' }}>{e.canal}</span> : <span style={{ fontSize: 10, color: '#94a3b8' }}>todos</span>}
                  <button type="button" className="btn-secondary" style={{ fontSize: 10, padding: '1px 6px' }} onClick={() => reincluirTransp(e.id, e.transportadora)}>✕</button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Transportadoras com alertas — para excluir com 1 clique */}
        {transpDoCanal.filter((t) => !excluidos_canal.some((e) => e.transportadora.toLowerCase() === t.transportadora.toLowerCase())).length > 0 && (
          <div>
            <div style={{ fontSize: 11, color: '#475569', marginBottom: 6 }}>Presentes nos alertas — clique para excluir:</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {transpDoCanal
                .filter((t) => !excluidos_canal.some((e) => e.transportadora.toLowerCase() === t.transportadora.toLowerCase()))
                .map((t) => (
                  <button key={t.transportadora} type="button"
                    onClick={() => excluirTransp(t.transportadora)}
                    style={{
                      fontSize: 11, padding: '4px 10px', borderRadius: 20, cursor: 'pointer',
                      border: `1px solid ${corPct(t.avgPct)}60`, background: bgPct(t.avgPct), color: corPct(t.avgPct),
                    }}
                    title={`${t.qtd} CT-e(s) · % médio ${pctFmt(t.avgPct)}`}>
                    {t.transportadora} <span style={{ fontSize: 10, opacity: .7 }}>{pctFmt(t.avgPct, 0)}</span>
                  </button>
                ))}
            </div>
          </div>
        )}

        {/* Adicionar manualmente */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'end', borderTop: '1px solid #f1f5f9', paddingTop: 8 }}>
          <label style={{ fontSize: 12, flex: 1 }}>Adicionar pelo nome
            <InputTransportadoraAutocomplete
              value={novoExcl.transportadora}
              onChange={(v) => setNovoExcl((n) => ({ ...n, transportadora: v }))}
            />
          </label>
          <label style={{ fontSize: 12 }}>Motivo (opcional)
            <input type="text" value={novoExcl.motivo} onChange={(e) => setNovoExcl((n) => ({ ...n, motivo: e.target.value }))}
              placeholder="ex.: sem NF própria" style={{ display: 'block', width: 180 }} />
          </label>
          <button type="button" className="btn-primary" style={{ alignSelf: 'end' }}
            onClick={async () => { if (!novoExcl.transportadora.trim()) return; await excluirTransp(novoExcl.transportadora); setNovoExcl({ transportadora: '', motivo: '' }); }}>
            Excluir
          </button>
        </div>

        {msgExcl ? <div className="hint-box compact">{msgExcl}</div> : null}
      </div>

      {/* Resumo visual */}
      {!carregando && alertas.length > 0 ? (
        <div className="panel-card" style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ background: '#1D4ED8', borderRadius: 10, padding: '10px 18px', color: '#fff', minWidth: 110 }}>
              <div style={{ fontSize: 26, fontWeight: 900 }}>{(resumoBanco?.qtd ?? resumo.qtd).toLocaleString('pt-BR')}</div>
              <div style={{ fontSize: 11, opacity: .8 }}>CT-e(s) alertados</div>
            </div>
            <div style={{ background: '#fff', border: `2px solid ${corPct(resumo.avgPct)}40`, borderRadius: 10, padding: '10px 18px', minWidth: 110 }}>
              <div style={{ fontSize: 26, fontWeight: 900, color: corPct(resumo.avgPct) }}>{pctFmt(resumo.avgPct)}</div>
              <div style={{ fontSize: 11, color: '#64748b' }}>% médio frete/NF</div>
            </div>
            {(resumoBanco?.bandas ?? resumo.bandas).map((b) => (
              <div key={b.pct} style={{ background: bgPct(b.pct + 1), border: `1px solid ${corPct(b.pct)}30`, borderRadius: 10, padding: '10px 18px', minWidth: 100 }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: corPct(b.pct) }}>{b.qtd.toLocaleString('pt-BR')}</div>
                <div style={{ fontSize: 11, color: '#64748b' }}>≥ {b.pct}%</div>
              </div>
            ))}
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 18px', minWidth: 110 }}>
              <div style={{ fontSize: 18, fontWeight: 700 }}>{(resumoBanco?.novos ?? resumo.novos).toLocaleString('pt-BR')}</div>
              <div style={{ fontSize: 11, color: '#64748b' }}>novo(s) · {(resumoBanco?.enviados ?? resumo.enviados).toLocaleString('pt-BR')} enviado(s)</div>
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
          <button type="button" className="btn-secondary" disabled={!alertas.length} onClick={baixarLaudo}>⬇ Baixar laudo</button>
          <span style={{ fontSize: 12, color: '#475569' }}>
            {(resumoBanco?.qtd ?? resumo.qtd).toLocaleString('pt-BR')} CT-e(s) · {(resumoBanco?.novos ?? resumo.novos).toLocaleString('pt-BR')} novo(s) · {(resumoBanco?.enviados ?? resumo.enviados).toLocaleString('pt-BR')} enviado(s)
            {alertas.length >= LIMITE_LISTA_ALERTAS_PCT ? ` · tabela mostrando os ${LIMITE_LISTA_ALERTAS_PCT.toLocaleString('pt-BR')} maiores` : ''}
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
  const [novoExcl, setNovoExcl] = useState({ transportadora: '', motivo: '' });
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
          onExcluido={recarregar}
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
