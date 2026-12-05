/**
 * Alerta de frete fracionado por % do valor da NF — por canal.
 *
 * POST /api/alerta-cte-percentual
 * body: {}                   → envia todos os pendentes, respeitando config de cada canal
 * body: { canal }            → envia só os pendentes do canal informado
 * body: { canal, ids }       → envia exatamente esses IDs (reenvio manual)
 * body: { dryRun: true }     → monta tudo mas não envia nem marca como enviado
 *
 * Cada canal usa sua própria configuração (limiar, emails, ativo/enviar_email).
 * Canais sem config ativa são ignorados. Um e-mail por canal.
 */
import { createClient } from '@supabase/supabase-js';
import XLSX from 'xlsx-js-style';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const LINHAS_CORPO = 15;

function getClient() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Variáveis SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY não configuradas.');
  return createClient(url, key, { auth: { persistSession: false } });
}

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const brl = (v) => (v == null || v === '' ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const pct = (v) => (v == null || v === '' ? '—' : `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
const dataBr = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '—');

function serialData(v) {
  const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000 + 25569 : null;
}

const FMT = { moeda: '"R$" #,##0.00;[Red]-"R$" #,##0.00', pct: '#,##0.00"%"', num: '#,##0.##', data: 'dd/mm/yyyy' };

const COR_PCT = (p) => {
  if (p >= 25) return '#7F1D1D';
  if (p >= 20) return '#B91C1C';
  if (p >= 15) return '#D97706';
  if (p >= 10) return '#059669';
  return '#475569';
};

function montarPlanilha(alertas, canal) {
  const colunas = [
    { t: 'CT-e', tipo: 'texto', get: (a) => a.numero_cte },
    { t: 'Emissão', tipo: 'data', get: (a) => a.data_emissao },
    { t: 'Transportadora', tipo: 'texto', get: (a) => a.transportadora },
    { t: 'Canal', tipo: 'texto', get: (a) => a.canal },
    { t: 'Valor NF', tipo: 'moeda', get: (a) => a.valor_nf },
    { t: 'Frete cobrado', tipo: 'moeda', get: (a) => a.valor_cte },
    { t: '% Frete/NF', tipo: 'pct', get: (a) => a.percentual_frete },
    { t: 'Limiar (%)', tipo: 'pct', get: (a) => a.limiar_aplicado },
    { t: 'Peso (kg)', tipo: 'num', get: (a) => a.peso },
    { t: 'Origem', tipo: 'texto', get: (a) => [a.cidade_origem, a.uf_origem].filter(Boolean).join('/') },
    { t: 'Destino', tipo: 'texto', get: (a) => [a.cidade_destino, a.uf_destino].filter(Boolean).join('/') },
    { t: 'Status', tipo: 'texto', get: (a) => a.status },
  ];
  const borda = { style: 'thin', color: { rgb: 'D9E1F2' } };
  const bordas = { top: borda, bottom: borda, left: borda, right: borda };
  const cabFill = { fgColor: { rgb: canal === 'B2C' ? '0F766E' : '1D4ED8' } };
  const ws = {};
  colunas.forEach((c, ci) => {
    ws[XLSX.utils.encode_cell({ r: 0, c: ci })] = {
      t: 's', v: c.t,
      s: { font: { bold: true, color: { rgb: 'FFFFFF' }, name: 'Calibri', sz: 11 }, fill: cabFill, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: bordas },
    };
  });
  const largura = colunas.map((c) => c.t.length + 4);
  alertas.forEach((a, ri) => {
    const fundo = ri % 2 ? { fgColor: { rgb: 'F8FAFC' } } : { fgColor: { rgb: 'FFFFFF' } };
    colunas.forEach((c, ci) => {
      let v = c.get(a);
      const estilo = { fill: fundo, border: bordas, font: { name: 'Calibri', sz: 10 }, alignment: { vertical: 'top' } };
      let cel;
      if (v == null || v === '') {
        cel = { t: 's', v: '', s: estilo };
      } else if (c.tipo === 'data') {
        const serial = serialData(v);
        cel = serial == null ? { t: 's', v: String(v), s: estilo } : { t: 'n', v: serial, z: FMT.data, s: { ...estilo, alignment: { horizontal: 'center' } } };
      } else if (['moeda', 'pct', 'num'].includes(c.tipo) && Number.isFinite(Number(v))) {
        const destaque = c.t === '% Frete/NF' && Number(a.percentual_frete) >= 20
          ? { ...estilo, font: { ...estilo.font, bold: true, color: { rgb: 'B91C1C' } } }
          : (c.t === 'Frete cobrado' ? { ...estilo, font: { ...estilo.font, bold: true } } : estilo);
        cel = { t: 'n', v: Number(v), z: FMT[c.tipo], s: destaque };
      } else {
        cel = { t: 's', v: String(v), s: estilo };
      }
      ws[XLSX.utils.encode_cell({ r: ri + 1, c: ci })] = cel;
      largura[ci] = Math.max(largura[ci], Math.min(40, String(cel.v).length + 3));
    });
  });
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: alertas.length, c: colunas.length - 1 } });
  ws['!cols'] = largura.map((wch) => ({ wch }));
  ws['!rows'] = [{ hpt: 30 }];
  ws['!autofilter'] = { ref: ws['!ref'] };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `Frete % — ${canal || 'Todos'}`);
  return congelarTitulo(Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))).toString('base64');
}

function congelarTitulo(buffer) {
  try {
    const arquivos = unzipSync(new Uint8Array(buffer));
    const nome = 'xl/worksheets/sheet1.xml';
    const xml = strFromU8(arquivos[nome]).replace(
      /<sheetView workbookViewId="0"\/>/,
      '<sheetView workbookViewId="0"><pane xSplit="3" ySplit="1" topLeftCell="D2" activePane="bottomRight" state="frozen"/></sheetView>',
    );
    arquivos[nome] = strToU8(xml);
    return Buffer.from(zipSync(arquivos));
  } catch { return buffer; }
}

function agruparPorUf(alertas) {
  const m = {};
  for (const a of alertas) {
    const uf = a.uf_origem || 'N/D';
    if (!m[uf]) m[uf] = { qtd: 0, soma: 0, max: 0, frete: 0 };
    const p = Number(a.percentual_frete || 0);
    m[uf].qtd++; m[uf].soma += p; if (p > m[uf].max) m[uf].max = p; m[uf].frete += Number(a.valor_cte || 0);
  }
  return Object.entries(m).sort((a, b) => (b[1].soma / b[1].qtd) - (a[1].soma / a[1].qtd)).slice(0, 8)
    .map(([uf, d]) => ({ uf, qtd: d.qtd, avg: d.qtd ? d.soma / d.qtd : 0, max: d.max, frete: d.frete }));
}

function agruparPorTransp(alertas) {
  const m = {};
  for (const a of alertas) {
    const tr = a.transportadora || '—';
    if (!m[tr]) m[tr] = { qtd: 0, soma: 0, max: 0 };
    const p = Number(a.percentual_frete || 0);
    m[tr].qtd++; m[tr].soma += p; if (p > m[tr].max) m[tr].max = p;
  }
  return Object.entries(m).sort((a, b) => (b[1].soma / b[1].qtd) - (a[1].soma / a[1].qtd)).slice(0, 8)
    .map(([nome, d]) => ({ nome, qtd: d.qtd, avg: d.qtd ? d.soma / d.qtd : 0, max: d.max }));
}

const ESTADOS_BR_API = [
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

function corCalorEmail(val, max) {
  if (!val || !max) return '#e2e8f0';
  const r = Math.min(val / max, 1);
  if (r < 0.4) { const h = Math.round(120 - r * 150); return `hsl(${h},75%,52%)`; }
  if (r < 0.7) { const h = Math.round(60 - (r - 0.4) * 200); return `hsl(${Math.max(0, h)},85%,50%)`; }
  return `hsl(0,${Math.round(70 + r * 20)}%,${Math.round(52 - r * 15)}%)`;
}

function montarMatrizHtml(alertas) {
  const m = {}; const oSet = new Set(); const dSet = new Set();
  for (const a of alertas) {
    const o = a.uf_origem; const d = a.uf_destino;
    if (!o || !d) continue;
    oSet.add(o); dSet.add(d);
    const k = `${o}|${d}`;
    if (!m[k]) m[k] = { qtd: 0, soma: 0, max: 0 };
    const p = Number(a.percentual_frete || 0);
    m[k].qtd++; m[k].soma += p; if (p > m[k].max) m[k].max = p;
  }
  for (const v of Object.values(m)) v.avg = v.qtd ? v.soma / v.qtd : 0;
  const origens = [...oSet].sort(); const destinos = [...dSet].sort();
  if (!origens.length) return '';
  const maxMat = Math.max(...Object.values(m).map((v) => v.avg), 1);
  const th = 'padding:3px 5px;font-size:9px;font-weight:700;background:#f8fafc;border:1px solid #e2e8f0;white-space:nowrap;text-align:center';
  return `<div style="overflow-x:auto;margin-top:10px">
<table style="border-collapse:collapse;font-size:9px">
<thead><tr>
  <th style="${th};background:#f1f5f9">↓orig dest→</th>
  ${destinos.map((d) => `<th style="${th};color:#1D4ED8">${esc(d)}</th>`).join('')}
</tr></thead>
<tbody>${origens.map((o) => `<tr>
  <td style="${th};color:#7C3AED">${esc(o)}</td>
  ${destinos.map((d) => {
    const cell = m[`${o}|${d}`];
    const val = cell ? cell.avg : 0;
    const r = val > 0 ? Math.min(val / maxMat, 1) : 0;
    let cor = 'transparent';
    if (val > 0) {
      if (r < 0.4) cor = corCalorEmail(val, maxMat);
      else cor = corCalorEmail(val, maxMat);
    }
    const dark = r > 0.5;
    return `<td style="padding:2px 4px;text-align:center;background:${val > 0 ? corCalorEmail(val, maxMat) : 'transparent'};border:1px solid #f1f5f9;min-width:28px"
      title="${cell ? `${esc(o)}→${esc(d)}: ${cell.qtd} CT-e(s) · ${cell.avg.toFixed(1)}%` : ''}"
    >${cell ? `<span style="font-weight:700;color:${dark ? '#fff' : '#1e293b'}">${cell.avg.toFixed(0)}%</span>` : '<span style="color:#ddd">·</span>'}</td>`;
  }).join('')}
</tr>`).join('')}
</tbody></table></div>`;
}

function montarMapaSvgEmail(porUf) {
  const maxAvg = Math.max(...porUf.map((u) => u.avg), 1);
  const ufMap = Object.fromEntries(porUf.map((u) => [u.uf, u]));
  const circulos = ESTADOS_BR_API.map(({ uf, x, y }) => {
    const d = ufMap[uf];
    const val = d ? d.avg : 0;
    const cor = val > 0 ? corCalorEmail(val, maxAvg) : '#e2e8f0';
    const r = d ? 10 + (val / maxAvg) * 7 : 9;
    const textCol = d ? '#1e293b' : '#94a3b8';
    const fw = d ? 'bold' : 'normal';
    const title = d ? `title="${esc(uf)}: ${d.avg.toFixed(1)}% médio · ${d.qtd} CT-e(s)"` : '';
    return `<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" fill="${cor}" stroke="#fff" stroke-width="1.5" opacity="${d ? 1 : 0.5}" ${title}/>` +
      `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" font-size="7" fill="${textCol}" font-weight="${fw}" font-family="Arial,sans-serif">${esc(uf)}</text>`;
  }).join('');
  return `<svg viewBox="0 0 260 275" width="260" height="275" xmlns="http://www.w3.org/2000/svg" style="display:block">${circulos}</svg>`;
}

function montarHtml(alertas, canal, limiar, link) {
  const totalFrete = alertas.reduce((s, a) => s + Number(a.valor_cte || 0), 0);
  const totalNf = alertas.reduce((s, a) => s + Number(a.valor_nf || 0), 0);
  const avgPct = totalNf > 0 ? (totalFrete / totalNf) * 100 : 0;
  const acima15 = alertas.filter((a) => Number(a.percentual_frete) >= 15).length;
  const acima20 = alertas.filter((a) => Number(a.percentual_frete) >= 20).length;
  const porUf = agruparPorUf(alertas);
  const porTransp = agruparPorTransp(alertas);
  const exibidos = [...alertas].sort((a, b) => Number(b.percentual_frete) - Number(a.percentual_frete)).slice(0, LINHAS_CORPO);
  const cabColor = canal === 'B2C' ? '0F766E' : '1D4ED8';

  const thS = `text-align:left;padding:7px 10px;background:#f1f5f9;border-bottom:2px solid #cbd5e1;font-size:12px;white-space:nowrap`;
  const tdS = `padding:6px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;vertical-align:top`;
  const trZ = (i) => i % 2 ? 'background:#fafafa' : 'background:#fff';

  const linhasUf = porUf.map((u, i) => `<tr style="${trZ(i)}">
<td style="${tdS}"><strong>${esc(u.uf)}</strong></td>
<td style="${tdS};text-align:center">${u.qtd}</td>
<td style="${tdS};text-align:right;font-weight:700;color:${COR_PCT(u.avg)}">${pct(u.avg.toFixed(1))}</td>
<td style="${tdS};text-align:right;color:${COR_PCT(u.max)}">${pct(u.max.toFixed(1))}</td>
<td style="${tdS};text-align:right">${brl(u.frete)}</td></tr>`).join('');

  const linhasTransp = porTransp.map((t, i) => `<tr style="${trZ(i)}">
<td style="${tdS}"><strong>${esc(t.nome)}</strong></td>
<td style="${tdS};text-align:center">${t.qtd}</td>
<td style="${tdS};text-align:right;font-weight:700;color:${COR_PCT(t.avg)}">${pct(t.avg.toFixed(1))}</td>
<td style="${tdS};text-align:right;color:${COR_PCT(t.max)}">${pct(t.max.toFixed(1))}</td></tr>`).join('');

  const linhasCte = exibidos.map((a, i) => {
    const p = Number(a.percentual_frete);
    return `<tr style="${trZ(i)}">
<td style="${tdS}"><strong>${esc(a.numero_cte || '—')}</strong><br><span style="color:#64748b;font-size:10px">${dataBr(a.data_emissao)}</span></td>
<td style="${tdS}">${esc(a.transportadora || '—')}</td>
<td style="${tdS}"><span style="color:#64748b">${esc(a.uf_origem || '—')}</span> → ${esc(a.uf_destino || '—')}<br><span style="font-size:10px;color:#94a3b8">${esc(a.cidade_origem || '')} → ${esc(a.cidade_destino || '')}</span></td>
<td style="${tdS};text-align:right">${brl(a.valor_nf)}</td>
<td style="${tdS};text-align:right">${brl(a.valor_cte)}</td>
<td style="${tdS};text-align:right;font-size:14px;font-weight:900;color:${COR_PCT(p)}">${pct(p.toFixed(1))}</td></tr>`;
  }).join('');

  return `<div style="font-family:Arial,sans-serif;color:#0f172a;max-width:900px">
<div style="background:#${cabColor};border-radius:10px;padding:18px 22px;color:#fff;margin-bottom:18px">
  <div style="font-size:11px;text-transform:uppercase;letter-spacing:1px;opacity:.75;margin-bottom:3px">Controle de Frete Fracionado — ${esc(canal)}</div>
  <div style="font-size:20px;font-weight:800;margin-bottom:12px">Frete acima de ${pct(limiar)} da NF · ${alertas.length} CT-e(s)</div>
  <div style="display:flex;gap:20px;flex-wrap:wrap">
    <div><div style="font-size:26px;font-weight:900">${pct(avgPct.toFixed(1))}</div><div style="font-size:11px;opacity:.8">% médio frete/NF</div></div>
    <div><div style="font-size:26px;font-weight:900">${acima15}</div><div style="font-size:11px;opacity:.8">acima de 15%</div></div>
    <div><div style="font-size:26px;font-weight:900">${acima20}</div><div style="font-size:11px;opacity:.8">acima de 20%</div></div>
    <div><div style="font-size:26px;font-weight:900">${brl(totalFrete)}</div><div style="font-size:11px;opacity:.8">total frete alertado</div></div>
  </div>
</div>

<div style="display:grid;grid-template-columns:auto 1fr 1fr;gap:16px;margin-bottom:18px;align-items:start">
  <div>
    <div style="font-size:12px;font-weight:700;color:#374151;text-transform:uppercase;letter-spacing:.5px;margin-bottom:7px">Mapa · origem (% médio)</div>
    ${montarMapaSvgEmail(porUf)}
    <div style="font-size:11px;font-weight:700;color:#374151;text-transform:uppercase;letter-spacing:.5px;margin-top:12px;margin-bottom:4px">Matriz origem × destino</div>
    ${montarMatrizHtml(alertas)}
  </div>
  <div>
    <div style="font-size:12px;font-weight:700;color:#374151;text-transform:uppercase;letter-spacing:.5px;margin-bottom:7px">Top origens (UF)</div>
    <table style="border-collapse:collapse;width:100%">
      <thead><tr>
        <th style="${thS}">UF</th><th style="${thS};text-align:center">CT-e</th>
        <th style="${thS};text-align:right">% médio</th><th style="${thS};text-align:right">Pico</th>
        <th style="${thS};text-align:right">Total frete</th>
      </tr></thead><tbody>${linhasUf}</tbody>
    </table>
  </div>
  <div>
    <div style="font-size:12px;font-weight:700;color:#374151;text-transform:uppercase;letter-spacing:.5px;margin-bottom:7px">Top transportadoras</div>
    <table style="border-collapse:collapse;width:100%">
      <thead><tr>
        <th style="${thS}">Transportadora</th><th style="${thS};text-align:center">CT-e</th>
        <th style="${thS};text-align:right">% médio</th><th style="${thS};text-align:right">Pico</th>
      </tr></thead><tbody>${linhasTransp}</tbody>
    </table>
  </div>
</div>

<div style="font-size:12px;font-weight:700;color:#374151;text-transform:uppercase;letter-spacing:.5px;margin-bottom:7px">
  Maiores % individuais (${exibidos.length} de ${alertas.length} — base completa no Excel em anexo)
</div>
<table style="border-collapse:collapse;width:100%">
  <thead><tr>
    <th style="${thS}">CT-e</th><th style="${thS}">Transportadora</th><th style="${thS}">Rota</th>
    <th style="${thS};text-align:right">Valor NF</th><th style="${thS};text-align:right">Frete</th>
    <th style="${thS};text-align:right">% Frete</th>
  </tr></thead><tbody>${linhasCte}</tbody>
</table>

${link ? `<p style="margin-top:14px;font-size:12px">Acesse a tela <a href="${esc(link)}">Frete fracionado</a> para marcar como verificado ou anomalia.</p>` : ''}
<p style="font-size:11px;color:#94a3b8;margin-top:10px;border-top:1px solid #f1f5f9;padding-top:7px">Central de Fretes — alerta automático de frete fracionado (canal ${esc(canal)}).</p>
</div>`;
}

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, erro: 'Método não permitido.' });
  }
  try {
    const supabase = getClient();

    // Carrega todas as configs de canais ativos
    const { data: todosConfigs } = await supabase.from('cte_alerta_percentual_config').select('*');
    const configs = (todosConfigs || []).map((c) => ({ ...c, limiar_percentual: Number(c.limiar_percentual) }));

    const { canal: canalFiltro, ids: idsBody, dryRun } = req.body || {};
    const canaisAlvo = canalFiltro
      ? configs.filter((c) => c.canal === canalFiltro && c.ativo && c.enviar_email)
      : configs.filter((c) => c.ativo && c.enviar_email);

    if (!canaisAlvo.length) return res.status(200).json({ ok: true, enviados: 0, aviso: 'Nenhum canal ativo com e-mail configurado.' });

    const appUrl = process.env.APP_URL || (req.headers.host ? `https://${req.headers.host}` : '');
    const hoje = new Date().toISOString().slice(0, 10);
    const centralUrl = process.env.CENTRAL_SOLICITACOES_SUPABASE_URL || process.env.VITE_CENTRAL_SOLICITACOES_SUPABASE_URL || 'https://zejguyckbnmyxkuagsyj.supabase.co';
    const centralKey = process.env.CENTRAL_SOLICITACOES_SUPABASE_KEY || process.env.VITE_CENTRAL_SOLICITACOES_SUPABASE_KEY || 'sb_publishable_J0i_Olz3JBp_86-Xcd4MPQ_uH5vnHUS';

    let totalEnviados = 0;
    const erros = [];

    for (const cfg of canaisAlvo) {
      const destinatarios = String(cfg.emails || '').split(/[;,\s]+/).map((e) => e.trim()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
      if (!destinatarios.length) continue;

      // Busca alertas: se vieram IDs manuais filtra por eles; senão, só os não enviados do canal
      let alertas = [];
      if (Array.isArray(idsBody) && idsBody.length) {
        const ids = [...new Set(idsBody.map(Number).filter(Number.isInteger))].slice(0, 2000);
        for (let i = 0; i < ids.length; i += 200) {
          const { data } = await supabase.from('cte_alertas_percentual').select('*').in('id', ids.slice(i, i + 200)).eq('canal', cfg.canal);
          alertas.push(...(data || []));
        }
      } else {
        const { data } = await supabase.from('cte_alertas_percentual').select('*')
          .eq('canal', cfg.canal).is('email_enviado_em', null)
          .order('percentual_frete', { ascending: false }).limit(2000);
        alertas = data || [];
      }
      if (!alertas.length) continue;

      alertas.sort((a, b) => Number(b.percentual_frete) - Number(a.percentual_frete));
      const limiar = Number(cfg.limiar_percentual || 10);
      const html = montarHtml(alertas, cfg.canal, limiar, appUrl);
      const planilhaBase64 = montarPlanilha(alertas, cfg.canal);
      const assunto = `${cfg.canal} — frete acima de ${limiar}% da NF: ${alertas.length} CT-e(s)`;

      if (dryRun) {
        erros.push(`${cfg.canal}: ${alertas.length} CT-e(s), ${destinatarios.length} destinatário(s), ${Math.round(html.length / 1024)}kb HTML`);
        continue;
      }

      let enviouOk = false;
      if (process.env.RESEND_API_KEY || process.env.ALERTA_EMAIL_TOKEN) {
        const dados = {
          to: destinatarios, subject: assunto, html,
          attachments: [{ filename: `frete-pct-${cfg.canal.toLowerCase()}-${hoje}.xlsx`, content: planilhaBase64 }],
        };
        const r = process.env.RESEND_API_KEY
          ? await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ from: process.env.ALERTA_EMAIL_FROM || 'Central de Fretes <onboarding@resend.dev>', ...dados }),
          })
          : await fetch(`${centralUrl}/functions/v1/alerta-cte-email`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${centralKey}`, apikey: centralKey, 'x-alerta-token': process.env.ALERTA_EMAIL_TOKEN, 'Content-Type': 'application/json' },
            body: JSON.stringify(dados),
          });
        if (r.ok) { enviouOk = true; }
        else { erros.push(`${cfg.canal}: provedor recusou (${r.status})`); continue; }
      } else {
        const mensagem = `${alertas.length} CT-e(s) com frete acima de ${limiar}% da NF (canal ${cfg.canal}). Veja o e-mail com análise por região e transportadora.`;
        let falhou = false;
        for (const to of destinatarios) {
          const r = await fetch(`${centralUrl}/functions/v1/resend-email`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${centralKey}`, apikey: centralKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({ to, nome: 'Frete Fracionado', protocolo: `FRETE-PCT-${cfg.canal}-${hoje}`, status: assunto, mensagem, link: appUrl }),
          });
          if (!r.ok) { erros.push(`${cfg.canal}: resend-email recusou (${r.status})`); falhou = true; break; }
        }
        if (falhou) continue;
        enviouOk = true;
      }

      if (enviouOk) {
        const ids = alertas.map((a) => a.id);
        for (let i = 0; i < ids.length; i += 200) {
          await supabase.from('cte_alertas_percentual').update({ email_enviado_em: new Date().toISOString() }).in('id', ids.slice(i, i + 200));
        }
        totalEnviados += alertas.length;
      }
    }

    if (dryRun) return res.status(200).json({ ok: true, dryRun: true, canais: erros });
    return res.status(200).json({ ok: true, enviados: totalEnviados, erros: erros.length ? erros : undefined });
  } catch (error) {
    return res.status(500).json({ ok: false, erro: error?.message || 'Erro ao enviar alerta.' });
  }
}
