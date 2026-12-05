import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LIMITE_LISTA_ALERTAS_PCT,
  atualizarStatusAlertaPercentual,
  carregarConfigAlertaPercentual,
  enviarEmailAlertasPercentuais,
  lerUltimoEnvioAutoPercentual,
  limparEnvioAlertasPercentuais,
  listarAlertasPercentuais,
  salvarConfigAlertaPercentual,
  varrerBaseAlertasPercentuais,
  registrarUltimoEnvioAutoPercentual,
} from '../services/cteAlertasPercentualService';
import { TOMADORES_CTE_PADRAO } from '../services/cteBasePolicy';

const moeda = (n) => (n == null || n === '' ? '—' : Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const pctFmt = (n, dec = 1) => (n == null || n === '' ? '—' : `${Number(n).toLocaleString('pt-BR', { maximumFractionDigits: dec, minimumFractionDigits: dec })}%`);
const dataBr = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '—');
const dataHoraBr = (v) => (v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');

const th = { textAlign: 'left', padding: '6px 8px', fontSize: 12, color: '#475569', borderBottom: '1px solid #e2e8f0', whiteSpace: 'nowrap' };
const td = { padding: '5px 8px', fontSize: 12, borderBottom: '1px solid #f1f5f9', verticalAlign: 'top' };
const LIMIARES_RAPIDOS = [5, 10, 15, 20];
const BANDAS_EXIBICAO = [10, 15, 20, 25];
const ROTULO_STATUS = { novo: 'Novo', ok: 'Verificado (ok)', anomalia: 'Anomalia' };
const COR_STATUS = { novo: '#b45309', ok: '#15803d', anomalia: '#b91c1c' };
const CHAVE_FILTROS = 'central-fretes:alertas-frete-pct:filtros';
const FILTROS_PADRAO = { status: '', bandaMinima: '0', busca: '', email: '', canal: '', transportadora: '', dataInicio: '', dataFim: '', criadoDesde: '', tomadores: [...TOMADORES_CTE_PADRAO] };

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

function carregarFiltrosSalvos() {
  try { return { ...FILTROS_PADRAO, ...(JSON.parse(localStorage.getItem(CHAVE_FILTROS) || '{}')) }; }
  catch { return { ...FILTROS_PADRAO }; }
}

function CardCanal({ canal, dados }) {
  const avg = dados.qtd ? dados.somaPct / dados.qtd : 0;
  const pctGlobal = dados.somaNf > 0 ? (dados.somaFrete / dados.somaNf) * 100 : 0;
  return (
    <div style={{ flex: '1 1 170px', maxWidth: 220, background: '#fff', border: `2px solid ${corPct(avg)}30`, borderRadius: 10, padding: '12px 14px' }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: '#7C3AED', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 }}>{canal}</div>
      <div style={{ fontSize: 24, fontWeight: 900, color: corPct(avg) }}>{pctFmt(avg)}</div>
      <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>média frete/NF</div>
      <div style={{ fontSize: 11, color: '#64748b', marginTop: 1 }}>pico: <strong style={{ color: corPct(dados.maxPct) }}>{pctFmt(dados.maxPct)}</strong></div>
      <div style={{ fontSize: 11, color: '#64748b', marginTop: 4, borderTop: '1px solid #f1f5f9', paddingTop: 4 }}>
        <strong>{dados.qtd}</strong> CT-e · NF real: {pctFmt(pctGlobal)}
      </div>
      {dados.topTransp ? <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 3 }}>{dados.topTransp}</div> : null}
    </div>
  );
}

function TabelaUf({ alertas }) {
  const ufMap = useMemo(() => {
    const m = {};
    for (const a of alertas) {
      const uf = a.uf_origem || 'N/D';
      if (!m[uf]) m[uf] = { qtd: 0, soma: 0, max: 0, frete: 0 };
      const p = Number(a.percentual_frete || 0);
      m[uf].qtd++;
      m[uf].soma += p;
      if (p > m[uf].max) m[uf].max = p;
      m[uf].frete += Number(a.valor_cte || 0);
    }
    return Object.entries(m)
      .sort((a, b) => (b[1].soma / b[1].qtd) - (a[1].soma / a[1].qtd))
      .slice(0, 10)
      .map(([uf, d]) => ({ uf, qtd: d.qtd, avg: d.qtd ? d.soma / d.qtd : 0, max: d.max, frete: d.frete }));
  }, [alertas]);
  if (!ufMap.length) return null;
  return (
    <table style={{ borderCollapse: 'collapse', width: '100%' }}>
      <thead>
        <tr>
          {['UF orig.', 'CT-e', '% médio', 'Pico', 'Total frete'].map((h) => <th key={h} style={th}>{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {ufMap.map((u) => (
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
  );
}

function TabelaTransportadora({ alertas }) {
  const transpMap = useMemo(() => {
    const m = {};
    for (const a of alertas) {
      const tr = a.transportadora || '—';
      if (!m[tr]) m[tr] = { qtd: 0, soma: 0, max: 0, canais: new Set() };
      const p = Number(a.percentual_frete || 0);
      m[tr].qtd++;
      m[tr].soma += p;
      if (p > m[tr].max) m[tr].max = p;
      if (a.canal) m[tr].canais.add(a.canal);
    }
    return Object.entries(m)
      .sort((a, b) => (b[1].soma / b[1].qtd) - (a[1].soma / a[1].qtd))
      .slice(0, 10)
      .map(([nome, d]) => ({ nome, qtd: d.qtd, avg: d.qtd ? d.soma / d.qtd : 0, max: d.max, canais: [...d.canais].join(', ') }));
  }, [alertas]);
  if (!transpMap.length) return null;
  return (
    <table style={{ borderCollapse: 'collapse', width: '100%' }}>
      <thead>
        <tr>
          {['Transportadora', 'CT-e', '% médio', 'Pico', 'Canal(is)'].map((h) => <th key={h} style={th}>{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {transpMap.map((t) => (
          <tr key={t.nome} style={{ background: bgPct(t.avg) }}>
            <td style={td}><strong>{t.nome}</strong></td>
            <td style={{ ...td, textAlign: 'center' }}>{t.qtd}</td>
            <td style={{ ...td, textAlign: 'right', fontWeight: 700, color: corPct(t.avg) }}>{pctFmt(t.avg)}</td>
            <td style={{ ...td, textAlign: 'right', color: corPct(t.max) }}>{pctFmt(t.max)}</td>
            <td style={{ ...td, fontSize: 11, color: '#64748b' }}>{t.canais}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function AlertasFretePctPage({ sessao }) {
  const usuario = sessao?.nome || sessao?.email || '';
  const [config, setConfig] = useState({ limiar_percentual: 10, ativo: true, enviar_email: true, emails: '' });
  const [limiarEdit, setLimiarEdit] = useState('10');
  const [alertas, setAlertas] = useState([]);
  const [filtros, setFiltros] = useState(carregarFiltrosSalvos);
  const [selecionados, setSelecionados] = useState(() => new Set());
  const [carregando, setCarregando] = useState(true);
  const [msg, setMsg] = useState('');
  const [varredura, setVarredura] = useState({ inicio: '', fim: '' });
  const [ocupado, setOcupado] = useState(false);
  const ultimoEnvio = useMemo(() => lerUltimoEnvioAutoPercentual(), []);

  const setFiltro = (campo, valor) => setFiltros((f) => ({ ...f, [campo]: valor }));

  useEffect(() => {
    try { localStorage.setItem(CHAVE_FILTROS, JSON.stringify(filtros)); } catch { /* sem armazenamento */ }
  }, [filtros]);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const lista = await listarAlertasPercentuais({
        status: filtros.status,
        limiarMinimo: Number(filtros.bandaMinima) || 0,
        busca: filtros.busca,
        email: filtros.email,
        canal: filtros.canal,
        tomadores: filtros.tomadores,
        transportadora: filtros.transportadora,
        dataInicio: filtros.dataInicio,
        dataFim: filtros.dataFim,
        criadoDesde: filtros.criadoDesde,
      });
      setAlertas(lista);
      setSelecionados((atual) => new Set(lista.filter((a) => atual.has(a.id)).map((a) => a.id)));
    } catch (e) {
      setMsg(e.message);
    } finally {
      setCarregando(false);
    }
  }, [filtros]);

  useEffect(() => { carregarConfigAlertaPercentual().then((c) => { setConfig(c); setLimiarEdit(String(c.limiar_percentual)); }); }, []);
  useEffect(() => { carregar(); }, [carregar]);

  // Resumo e cards por canal
  const { resumo, porCanal } = useMemo(() => {
    const totalFrete = alertas.reduce((s, a) => s + Number(a.valor_cte || 0), 0);
    const totalNf = alertas.reduce((s, a) => s + Number(a.valor_nf || 0), 0);
    const avgPct = totalNf > 0 ? (totalFrete / totalNf) * 100 : 0;
    const bandas = BANDAS_EXIBICAO.map((b) => ({ pct: b, qtd: alertas.filter((a) => Number(a.percentual_frete) >= b).length }));
    const canalMap = {};
    for (const a of alertas) {
      const c = a.canal || 'A DEFINIR';
      if (!canalMap[c]) canalMap[c] = { qtd: 0, somaPct: 0, maxPct: 0, somaFrete: 0, somaNf: 0, transpCount: {} };
      const p = Number(a.percentual_frete || 0);
      canalMap[c].qtd++;
      canalMap[c].somaPct += p;
      if (p > canalMap[c].maxPct) canalMap[c].maxPct = p;
      canalMap[c].somaFrete += Number(a.valor_cte || 0);
      canalMap[c].somaNf += Number(a.valor_nf || 0);
      const tr = a.transportadora || '—';
      canalMap[c].transpCount[tr] = (canalMap[c].transpCount[tr] || 0) + 1;
    }
    const porCanal = Object.entries(canalMap)
      .sort((a, b) => b[1].qtd - a[1].qtd)
      .map(([canal, d]) => ({
        canal, ...d,
        topTransp: Object.entries(d.transpCount).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n]) => n).join(', '),
      }));
    return { resumo: { qtd: alertas.length, totalFrete, avgPct, bandas, novos: alertas.filter((a) => a.status === 'novo').length, enviados: alertas.filter((a) => a.email_enviado_em).length }, porCanal };
  }, [alertas]);

  const alvo = useMemo(() => (selecionados.size ? alertas.filter((a) => selecionados.has(a.id)) : alertas), [alertas, selecionados]);
  const alvoRotulo = selecionados.size ? `${alvo.length} selecionado(s)` : `${alvo.length} do filtro`;
  const todosMarcados = alertas.length > 0 && selecionados.size === alertas.length;

  function alternar(id) {
    setSelecionados((atual) => { const n = new Set(atual); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  async function salvarConfig(parcial = {}) {
    setOcupado(true);
    try {
      const nova = { ...config, ...parcial, limiar_percentual: parcial.limiar_percentual ?? limiarEdit };
      await salvarConfigAlertaPercentual(nova, usuario);
      const salva = { ...nova, limiar_percentual: Number(nova.limiar_percentual) };
      setConfig(salva);
      setLimiarEdit(String(salva.limiar_percentual));
      setMsg(`Configuração salva. Próximas importações alertam frete a partir de ${salva.limiar_percentual}% da NF.`);
    } catch (e) { setMsg(e.message); } finally { setOcupado(false); }
  }

  async function varrer() {
    setOcupado(true);
    setMsg('Varrendo a base por % de frete...');
    try {
      const n = await varrerBaseAlertasPercentuais({ limiar_percentual: Number(limiarEdit), dataInicio: varredura.inicio, dataFim: varredura.fim });
      setMsg(`Varredura concluída: ${n.toLocaleString('pt-BR')} CT-e(s) com frete ≥ ${limiarEdit}% da NF (novos registrados; existentes mantidos).`);
      await carregar();
    } catch (e) { setMsg(e.message); } finally { setOcupado(false); }
  }

  async function enviarAlvo() {
    if (!alvo.length) { setMsg('Nenhum CT-e para enviar com o filtro atual.'); return; }
    if (!config.emails.trim()) { setMsg('Cadastre os e-mails de destino e salve antes de enviar.'); return; }
    const jaEnviados = alvo.filter((a) => a.email_enviado_em).length;
    const aviso = `Enviar e-mail com ${alvo.length} CT-e(s) (${selecionados.size ? 'selecionados' : 'todos do filtro'}) para:\n${config.emails}${jaEnviados ? `\n\n${jaEnviados} já foram enviados antes e serão enviados novamente.` : ''}`;
    if (!window.confirm(aviso)) return;
    setOcupado(true);
    const r = await enviarEmailAlertasPercentuais(alvo.map((a) => a.id));
    registrarUltimoEnvioAutoPercentual({ qtd: alvo.length, ok: Boolean(r.ok), enviados: r.enviados || 0, aviso: r.aviso || '', erro: r.erro || '' });
    setMsg(r.ok ? (r.enviados ? `E-mail enviado com ${r.enviados} CT-e(s).` : (r.aviso || 'Nada para enviar.')) : (r.erro || 'Falha no envio.'));
    setOcupado(false);
    carregar();
  }

  async function limparEnvio() {
    const comEnvio = alvo.filter((a) => a.email_enviado_em);
    if (!comEnvio.length) { setMsg('Nenhum CT-e com envio registrado neste filtro/seleção.'); return; }
    if (!window.confirm(`Limpar a marca de "enviado" de ${comEnvio.length} CT-e(s)?`)) return;
    setOcupado(true);
    try {
      await limparEnvioAlertasPercentuais(comEnvio.map((a) => a.id));
      setMsg(`Envio limpo em ${comEnvio.length} CT-e(s).`);
      await carregar();
    } catch (e) { setMsg(e.message); } finally { setOcupado(false); }
  }

  async function marcar(alerta, novoStatus) {
    let observacao = alerta.observacao || '';
    if (novoStatus === 'anomalia') {
      const texto = window.prompt('Descreva a anomalia (opcional):', observacao);
      if (texto === null) return;
      observacao = texto;
    }
    try {
      await atualizarStatusAlertaPercentual(alerta.id, { status: novoStatus, observacao }, usuario);
      setAlertas((lista) => lista.map((a) => (a.id === alerta.id ? { ...a, status: novoStatus, observacao, analisado_por: usuario } : a)));
    } catch (e) { setMsg(e.message); }
  }

  return (
    <div className="page-stack">
      <div className="page-header">
        <div>
          <h1>Frete fracionado — controle de %</h1>
          <p>A cada importação, identifica CT-e onde o frete supera o limiar configurado em % do valor da NF — separado por canal, com análise por região e transportadora, e e-mail automático.</p>
        </div>
      </div>

      {ultimoEnvio && !ultimoEnvio.ok ? (
        <div className="hint-box compact" style={{ borderColor: '#b91c1c' }}>
          O e-mail automático da última importação ({dataHoraBr(ultimoEnvio.em)}, {ultimoEnvio.qtd} CT-e) <strong>não foi enviado</strong>: {ultimoEnvio.erro || 'erro desconhecido'}.
        </div>
      ) : null}

      <div className="panel-card" style={{ display: 'grid', gap: 12 }}>
        <div className="panel-title">Configuração</div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
          <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
            Alertar quando frete ≥ (% da NF)
            <input type="number" min="0.1" step="1" value={limiarEdit} onChange={(e) => setLimiarEdit(e.target.value)} style={{ width: 100 }} />
          </label>
          {LIMIARES_RAPIDOS.map((v) => (
            <button key={v} type="button" className={Number(limiarEdit) === v ? 'btn-primary' : 'btn-secondary'} onClick={() => setLimiarEdit(String(v))}>{v}%</button>
          ))}
          <button type="button" className="btn-primary" disabled={ocupado} onClick={() => salvarConfig()}>Salvar limiar</button>
          <span style={{ fontSize: 12, color: '#475569' }}>Em uso agora: <strong>{config.limiar_percentual}%</strong></span>
        </div>
        <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          E-mails que recebem o alerta (separe por vírgula ou ponto e vírgula)
          <input type="text" value={config.emails} onChange={(e) => setConfig({ ...config, emails: e.target.value })} placeholder="fulano@empresa.com.br; ciclano@empresa.com.br" />
        </label>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
          <label><input type="checkbox" checked={config.ativo} onChange={(e) => setConfig({ ...config, ativo: e.target.checked })} /> Detectar na importação</label>
          <label><input type="checkbox" checked={config.enviar_email} onChange={(e) => setConfig({ ...config, enviar_email: e.target.checked })} /> Enviar e-mail automático na importação</label>
          <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => salvarConfig({ limiar_percentual: config.limiar_percentual })}>Salvar e-mails e opções</button>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', borderTop: '1px solid #e2e8f0', paddingTop: 10 }}>
          <span style={{ fontSize: 12, color: '#475569' }}>Buscar no que já está na base (usa o limiar acima):</span>
          <label style={{ fontSize: 12 }}>Emissão de <input type="date" value={varredura.inicio} onChange={(e) => setVarredura({ ...varredura, inicio: e.target.value })} /></label>
          <label style={{ fontSize: 12 }}>até <input type="date" value={varredura.fim} onChange={(e) => setVarredura({ ...varredura, fim: e.target.value })} /></label>
          <button type="button" className="btn-secondary" disabled={ocupado} onClick={varrer}>Varrer base</button>
        </div>
        {msg ? <div className="hint-box compact">{msg}</div> : null}
      </div>

      {/* Resumo geral */}
      {!carregando && alertas.length > 0 ? (
        <div className="panel-card" style={{ display: 'grid', gap: 16 }}>
          <div className="panel-title">Resumo dos alertas visíveis</div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ background: '#7C3AED', borderRadius: 10, padding: '12px 20px', color: '#fff', minWidth: 130 }}>
              <div style={{ fontSize: 28, fontWeight: 900 }}>{resumo.qtd}</div>
              <div style={{ fontSize: 11, opacity: .8 }}>CT-e(s) com frete alto</div>
            </div>
            <div style={{ background: '#fff', border: `2px solid ${corPct(resumo.avgPct)}40`, borderRadius: 10, padding: '12px 20px', minWidth: 130 }}>
              <div style={{ fontSize: 28, fontWeight: 900, color: corPct(resumo.avgPct) }}>{pctFmt(resumo.avgPct)}</div>
              <div style={{ fontSize: 11, color: '#64748b' }}>% médio frete/NF</div>
            </div>
            {resumo.bandas.map((b) => (
              <div key={b.pct} style={{ background: bgPct(b.pct + 1), border: `1px solid ${corPct(b.pct)}30`, borderRadius: 10, padding: '12px 20px', minWidth: 110 }}>
                <div style={{ fontSize: 24, fontWeight: 800, color: corPct(b.pct) }}>{b.qtd}</div>
                <div style={{ fontSize: 11, color: '#64748b' }}>acima de {b.pct}%</div>
              </div>
            ))}
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: '12px 20px', minWidth: 130 }}>
              <div style={{ fontSize: 20, fontWeight: 700, color: '#0f172a' }}>{resumo.novos}</div>
              <div style={{ fontSize: 11, color: '#64748b' }}>novo(s) · {resumo.enviados} enviado(s)</div>
            </div>
          </div>

          {/* Cards por canal */}
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 10 }}>Por canal</div>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              {porCanal.map((c) => <CardCanal key={c.canal} canal={c.canal} dados={c} />)}
            </div>
          </div>

          {/* Região e transportadora */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 8 }}>Top origens por % médio</div>
              <TabelaUf alertas={alertas} />
            </div>
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: .5, marginBottom: 8 }}>Top transportadoras por % médio</div>
              <TabelaTransportadora alertas={alertas} />
            </div>
          </div>
        </div>
      ) : null}

      {/* Lista detalhada */}
      <div className="panel-card">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10, fontSize: 12 }}>
          <span style={{ color: '#475569' }}>Tomador:</span>
          {TOMADORES_CTE_PADRAO.map((t) => {
            const ativo = filtros.tomadores.includes(t);
            return (
              <button key={t} type="button" className={ativo ? 'btn-primary' : 'btn-secondary'}
                onClick={() => setFiltro('tomadores', ativo ? filtros.tomadores.filter((x) => x !== t) : [...filtros.tomadores, t])}>
                {t}
              </button>
            );
          })}
          <button type="button" className="btn-secondary" onClick={() => setFiltro('tomadores', [])}>Todos os tomadores</button>
        </div>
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
          <label style={{ fontSize: 12 }}>Canal
            <select value={filtros.canal} onChange={(e) => setFiltro('canal', e.target.value)} style={{ display: 'block' }}>
              <option value="">Todos</option>
              {['ATACADO', 'B2C', 'INTERCOMPANY', 'A DEFINIR'].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label style={{ fontSize: 12 }}>% mínimo
            <select value={filtros.bandaMinima} onChange={(e) => setFiltro('bandaMinima', e.target.value)} style={{ display: 'block' }}>
              <option value="0">Todos os alertas</option>
              {BANDAS_EXIBICAO.map((b) => <option key={b} value={b}>≥ {b}%</option>)}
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
          <label style={{ fontSize: 12 }} title="Alertas criados (na importação) a partir desta data">Alerta criado desde
            <input type="date" value={filtros.criadoDesde} onChange={(e) => setFiltro('criadoDesde', e.target.value)} style={{ display: 'block' }} />
          </label>
          <label style={{ fontSize: 12 }}>Busca
            <input type="text" value={filtros.busca} onChange={(e) => setFiltro('busca', e.target.value)} placeholder="CT-e, cidade" style={{ display: 'block' }} />
          </label>
          <button type="button" className="btn-secondary" onClick={() => setFiltros({ ...FILTROS_PADRAO })}>Limpar filtros</button>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <button type="button" className="btn-primary" disabled={ocupado || !alvo.length} onClick={enviarAlvo}>Enviar e-mail ({alvoRotulo})</button>
          <button type="button" className="btn-secondary" disabled={ocupado || !alvo.length} onClick={limparEnvio}>Limpar envio ({alvoRotulo})</button>
          <span style={{ fontSize: 12, color: '#475569' }}>
            {resumo.qtd} CT-e(s) · {resumo.novos} novo(s) · {resumo.enviados} já enviado(s)
            {resumo.qtd >= LIMITE_LISTA_ALERTAS_PCT ? ` · mostrando os ${LIMITE_LISTA_ALERTAS_PCT.toLocaleString('pt-BR')} maiores: afine o filtro` : ''}
          </span>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead>
              <tr>
                <th style={th}>
                  <input type="checkbox" checked={todosMarcados} onChange={() => setSelecionados(todosMarcados ? new Set() : new Set(alertas.map((a) => a.id)))} title="Marcar todos do filtro" />
                </th>
                {['CT-e', 'Emissão', 'Transportadora', 'Canal', 'Rota', 'Valor NF', 'Frete cobrado', '% Frete', 'E-mail', 'Status', 'Ação'].map((h) => <th key={h} style={th}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {carregando ? <tr><td style={td} colSpan={12}>Carregando...</td></tr> : null}
              {!carregando && !alertas.length ? <tr><td style={td} colSpan={12}>Nenhum alerta encontrado. Eles aparecem após a próxima importação ou ao usar "Varrer base".</td></tr> : null}
              {alertas.map((a) => {
                const p = Number(a.percentual_frete);
                return (
                  <tr key={a.id} style={{ background: selecionados.has(a.id) ? '#eff6ff' : bgPct(p) }}>
                    <td style={td}><input type="checkbox" checked={selecionados.has(a.id)} onChange={() => alternar(a.id)} /></td>
                    <td style={td}><strong>{a.numero_cte || '—'}</strong>{a.observacao ? <div style={{ color: '#64748b', fontSize: 11 }}>{a.observacao}</div> : null}</td>
                    <td style={td}>{dataBr(a.data_emissao)}</td>
                    <td style={td}>{a.transportadora || '—'}</td>
                    <td style={td}>{a.canal || '—'}</td>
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
