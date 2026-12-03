import { useCallback, useEffect, useState } from 'react';
import { getSupabaseClient } from '../lib/supabaseClient';

const supabase = getSupabaseClient();

const br = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '-');
const fmtPct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '-');
const semana = (d) => { const ms = Date.parse(d); const seg = new Date(ms - ((new Date(ms).getUTCDay() || 7) - 1) * 864e5); return seg.toISOString().slice(0, 10); };
const CATEGORIAS = { FATURA: 'Fatura', CTE: 'CT-e', TABELA: 'Tabela', AMD: 'AMD', GERAL: 'Geral', FORMATAR_TABELA: 'Format. tabela', AUDITORIA: 'Auditoria' };
const CAMINHO_LABEL = { 'faturas': 'Faturas por situação', 'vencimento': 'Vencimento', 'lista-faturas': 'Lista de números', 'frete': 'Frete calculado', 'frete-faltam': 'Frete (faltam dados)', 'ajuda': 'Apresentação', 'agente': 'Passou p/ modelo', 'faturas-modelo': 'Faturas (modelo)', 'tabela': 'Tabela convertida', 'cte': 'CT-e analisado', 'fatura': 'Fatura analisada' };

function Badge({ cor, children }) {
  const cores = { verde: '#276749', amarelo: '#744210', vermelho: '#822727', azul: '#1a365d', cinza: '#2d3748' };
  const bg = { verde: '#c6f6d5', amarelo: '#fefcbf', vermelho: '#fed7d7', azul: '#bee3f8', cinza: '#e2e8f0' };
  return <span style={{ background: bg[cor] || bg.cinza, color: cores[cor] || cores.cinza, fontSize: 11, padding: '2px 7px', borderRadius: 10, fontWeight: 600 }}>{children}</span>;
}

function CardMetrica({ titulo, valor, sub, cor = 'azul', hint }) {
  return (
    <div className="panel-card" style={{ padding: '16px 20px', display: 'grid', gap: 4 }} title={hint}>
      <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 500 }}>{titulo}</div>
      <div style={{ fontSize: 28, fontWeight: 700, color: `var(--${cor === 'verde' ? 'success' : cor === 'vermelho' ? 'danger' : 'primary'}, #2b6cb0)` }}>{valor}</div>
      {sub && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{sub}</div>}
    </div>
  );
}

function BarraProgresso({ valor, max, cor = '#3182ce', label }) {
  const pct = max ? Math.min(100, Math.round((100 * valor) / max)) : 0;
  return (
    <div style={{ display: 'grid', gap: 3 }}>
      {label && <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}><span>{label}</span><span style={{ fontWeight: 600 }}>{valor}/{max} ({pct}%)</span></div>}
      <div style={{ background: 'var(--border, #e2e8f0)', borderRadius: 4, height: 8, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, background: cor, height: '100%', borderRadius: 4, transition: 'width .4s' }} />
      </div>
    </div>
  );
}

async function carregarDados() {
  // Paginando para pegar todas as perguntas
  let todas = [];
  let page = 0;
  for (;;) {
    // eslint-disable-next-line no-await-in-loop
    const r = await supabase.from('ia_perguntas').select('numero,atendido_por,atendente,status,util,criado_em,avaliacao,categoria,pergunta').order('criado_em').range(page * 1000, (page + 1) * 1000 - 1);
    todas = todas.concat(r.data || []);
    if (!r.data || r.data.length < 1000) break;
    page += 1;
  }
  return todas;
}

function calcularMetricas(rows) {
  const ada = rows.filter((p) => /ADA/.test(p.atendido_por || ''));
  const outras = rows.filter((p) => !/ADA/.test(p.atendido_por || '') && /IA/.test(p.atendido_por || ''));
  const equipe = rows.filter((p) => !/^IA/.test(p.atendido_por || ''));

  const resolveu = (p) => ['RESPONDIDA', 'ENCERRADA'].includes(p.status) && !p.avaliacao?.precisa_humano;
  const precisouHumano = (p) => Boolean(p.avaliacao?.precisa_humano) || p.status === 'AGUARDANDO_HUMANO';

  // Por semana
  const porSemana = {};
  ada.forEach((p) => {
    const s = semana(p.criado_em);
    if (!porSemana[s]) porSemana[s] = { total: 0, resolveu: 0, sim: 0, humano: 0 };
    porSemana[s].total += 1;
    if (resolveu(p)) porSemana[s].resolveu += 1;
    if (p.util === true) porSemana[s].sim += 1;
    if (precisouHumano(p)) porSemana[s].humano += 1;
  });

  // Por categoria
  const porCategoria = {};
  ada.forEach((p) => {
    const c = p.categoria || 'GERAL';
    if (!porCategoria[c]) porCategoria[c] = { total: 0, resolveu: 0, sim: 0, humano: 0 };
    porCategoria[c].total += 1;
    if (resolveu(p)) porCategoria[c].resolveu += 1;
    if (p.util === true) porCategoria[c].sim += 1;
    if (precisouHumano(p)) porCategoria[c].humano += 1;
  });

  // Por caminho (meta.caminho nos dados gravados via avaliacao.resumo)
  const porCaminho = {};
  ada.forEach((p) => {
    const cam = p.avaliacao?.caminho || (resolveu(p) ? 'agente' : '');
    if (!cam) return;
    porCaminho[cam] = (porCaminho[cam] || 0) + 1;
  });

  // Comparativo com outras IAs
  const comp = [
    { nome: 'ADA (local)', rows: ada },
    { nome: 'OpenAI / Kimi', rows: outras },
    { nome: 'Equipe', rows: equipe },
  ].map(({ nome, rows: r }) => ({
    nome, total: r.length,
    resolveu: r.filter(resolveu).length,
    sim: r.filter((p) => p.util === true).length,
    humano: r.filter(precisouHumano).length,
  }));

  // Oportunidades (categorias onde ADA tem mais humano)
  const oportunidades = Object.entries(porCategoria)
    .map(([cat, s]) => ({ cat, ...s, pctHumano: s.total ? Math.round((100 * s.humano) / s.total) : 0, pctResolveu: s.total ? Math.round((100 * s.resolveu) / s.total) : 0 }))
    .filter((x) => x.total >= 2)
    .sort((a, b) => b.pctHumano - a.pctHumano);

  return { ada, porSemana, porCategoria, porCaminho, comp, oportunidades, total: rows.length };
}

export default function AdaMonitorPage() {
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const rows = await carregarDados();
      setDados(calcularMetricas(rows));
      setErro('');
    } catch (e) { setErro(e.message); } finally { setCarregando(false); }
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  if (carregando) return <div className="page-shell"><div style={{ padding: 24, color: 'var(--muted)' }}>Carregando dados da ADA...</div></div>;
  if (erro) return <div className="page-shell"><div style={{ padding: 24, color: '#c53030' }}>Erro: {erro}</div></div>;
  if (!dados) return null;

  const { ada, porSemana, porCategoria, porCaminho, comp, oportunidades } = dados;
  const total = ada.length;
  const resolveuSozinha = ada.filter((p) => ['RESPONDIDA', 'ENCERRADA'].includes(p.status) && !p.avaliacao?.precisa_humano).length;
  const avaliadas = ada.filter((p) => p.util === true || p.util === false).length;
  const aprovadas = ada.filter((p) => p.util === true).length;

  const semanasOrdenadas = Object.entries(porSemana).sort(([a], [b]) => a.localeCompare(b));
  const maxSemana = Math.max(1, ...semanasOrdenadas.map(([, s]) => s.total));

  return (
    <div className="page-shell">
      <div className="page-top">
        <div className="page-header">
          <h1>Monitor da ADA</h1>
          <p>Evolução e indicadores de qualidade da ADA — onde ela está indo bem e onde precisa melhorar.</p>
        </div>
        <button type="button" className="btn-secondary" onClick={carregar} disabled={carregando}>Atualizar</button>
      </div>

      {/* Métricas principais */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 12, marginBottom: 20 }}>
        <CardMetrica titulo="Total de perguntas" valor={total} sub={`desde ${br(ada[0]?.criado_em)}`} cor="azul" />
        <CardMetrica titulo="Resolveu sozinha" valor={resolveuSozinha} sub={`${fmtPct(resolveuSozinha, total)} do total`} cor={resolveuSozinha / total > 0.3 ? 'verde' : 'amarelo'} hint="Respondida ou encerrada sem precisar de humano" />
        <CardMetrica titulo="Avaliadas 'Sim'" valor={aprovadas} sub={`${fmtPct(aprovadas, avaliadas)} das avaliadas`} cor="verde" hint="Equipe marcou como útil" />
        <CardMetrica titulo="Precisou de humano" valor={ada.filter((p) => Boolean(p.avaliacao?.precisa_humano) || p.status === 'AGUARDANDO_HUMANO').length} sub={fmtPct(ada.filter((p) => Boolean(p.avaliacao?.precisa_humano) || p.status === 'AGUARDANDO_HUMANO').length, total)} cor="vermelho" hint="Ficou aguardando a equipe completar a resposta" />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
        {/* Evolução semanal */}
        <div className="panel-card">
          <div className="panel-title">Evolução semanal</div>
          {semanasOrdenadas.length === 0 && <div style={{ fontSize: 13, color: 'var(--muted)' }}>Sem dados ainda.</div>}
          <div style={{ display: 'grid', gap: 10, marginTop: 8 }}>
            {semanasOrdenadas.map(([sem, s]) => (
              <div key={sem} style={{ display: 'grid', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, fontWeight: 600 }}>
                  <span>Semana de {br(sem)}</span>
                  <span style={{ color: 'var(--muted)' }}>{s.total} perguntas</span>
                </div>
                <BarraProgresso valor={s.resolveu} max={s.total} cor="#3182ce" label="Resolveu sozinha" />
                <BarraProgresso valor={s.sim} max={s.total} cor="#38a169" label="'Sim' da equipe" />
                <BarraProgresso valor={s.humano} max={s.total} cor="#e53e3e" label="Precisou humano" />
              </div>
            ))}
          </div>
        </div>

        {/* Comparativo com outras IAs */}
        <div className="panel-card">
          <div className="panel-title">Comparativo com outras IAs</div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginTop: 8 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                <th style={{ textAlign: 'left', padding: '4px 8px', fontWeight: 600 }}>Atendente</th>
                <th style={{ textAlign: 'right', padding: '4px 8px' }}>Total</th>
                <th style={{ textAlign: 'right', padding: '4px 8px' }}>Resolveu</th>
                <th style={{ textAlign: 'right', padding: '4px 8px' }}>Sim</th>
                <th style={{ textAlign: 'right', padding: '4px 8px' }}>Humano</th>
              </tr>
            </thead>
            <tbody>
              {comp.map((c) => (
                <tr key={c.nome} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '6px 8px', fontWeight: c.nome.startsWith('ADA') ? 700 : 400 }}>{c.nome}</td>
                  <td style={{ textAlign: 'right', padding: '6px 8px' }}>{c.total}</td>
                  <td style={{ textAlign: 'right', padding: '6px 8px' }}><Badge cor={c.total && c.resolveu / c.total > 0.3 ? 'verde' : 'amarelo'}>{fmtPct(c.resolveu, c.total)}</Badge></td>
                  <td style={{ textAlign: 'right', padding: '6px 8px' }}><Badge cor="verde">{fmtPct(c.sim, c.total)}</Badge></td>
                  <td style={{ textAlign: 'right', padding: '6px 8px' }}><Badge cor="vermelho">{fmtPct(c.humano, c.total)}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 8 }}>Resolveu = respondeu sem precisar de humano. Sim = avaliação da equipe.</div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
        {/* Por categoria */}
        <div className="panel-card">
          <div className="panel-title">Por categoria</div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, marginTop: 8 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border)' }}>
                <th style={{ textAlign: 'left', padding: '4px 8px' }}>Categoria</th>
                <th style={{ textAlign: 'right', padding: '4px 8px' }}>Total</th>
                <th style={{ textAlign: 'right', padding: '4px 8px' }}>Resolveu</th>
                <th style={{ textAlign: 'right', padding: '4px 8px' }}>Humano</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(porCategoria).sort(([, a], [, b]) => b.total - a.total).map(([cat, s]) => (
                <tr key={cat} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '6px 8px' }}>{CATEGORIAS[cat] || cat}</td>
                  <td style={{ textAlign: 'right', padding: '6px 8px' }}>{s.total}</td>
                  <td style={{ textAlign: 'right', padding: '6px 8px' }}><Badge cor={s.resolveu > 0 ? 'verde' : 'cinza'}>{fmtPct(s.resolveu, s.total)}</Badge></td>
                  <td style={{ textAlign: 'right', padding: '6px 8px' }}><Badge cor={s.pctHumano > 70 ? 'vermelho' : 'amarelo'}>{fmtPct(s.humano, s.total)}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Como a ADA resolveu */}
        <div className="panel-card">
          <div className="panel-title">Como a ADA resolveu</div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>Caminho tomado pela ADA em cada resposta</div>
          {Object.keys(porCaminho).length === 0 && <div style={{ fontSize: 13, color: 'var(--muted)' }}>Sem dados de caminho ainda.</div>}
          <div style={{ display: 'grid', gap: 6 }}>
            {Object.entries(porCaminho).sort(([, a], [, b]) => b - a).map(([cam, qtd]) => (
              <div key={cam} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
                <span>{CAMINHO_LABEL[cam] || cam}</span>
                <span style={{ fontWeight: 600, minWidth: 32, textAlign: 'right' }}>{qtd}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Oportunidades de melhoria */}
      {oportunidades.length > 0 && (
        <div className="panel-card" style={{ marginBottom: 16 }}>
          <div className="panel-title">🎯 Onde melhorar</div>
          <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>Categorias com maior taxa de precisou-de-humano. São as que mais valem investir em consultas prontas.</div>
          <div style={{ display: 'grid', gap: 10 }}>
            {oportunidades.map((o) => (
              <div key={o.cat} style={{ display: 'grid', gap: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
                  <span style={{ fontWeight: 600 }}>{CATEGORIAS[o.cat] || o.cat}</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Badge cor="verde">{o.pctResolveu}% resolveu</Badge>
                    <Badge cor={o.pctHumano > 70 ? 'vermelho' : 'amarelo'}>{o.pctHumano}% humano</Badge>
                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>{o.total} perguntas</span>
                  </div>
                </div>
                <BarraProgresso valor={o.humano} max={o.total} cor={o.pctHumano > 70 ? '#e53e3e' : '#d69e2e'} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Últimas perguntas */}
      <div className="panel-card">
        <div className="panel-title">Últimas perguntas da ADA</div>
        <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
          {[...ada].reverse().slice(0, 15).map((p) => (
            <div key={p.numero} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
              <span style={{ color: 'var(--muted)', minWidth: 28 }}>#{p.numero}</span>
              <span style={{ color: 'var(--muted)', minWidth: 55 }}>{CATEGORIAS[p.categoria] || p.categoria || '-'}</span>
              {p.util === true ? <Badge cor="verde">Sim</Badge> : p.util === false ? <Badge cor="vermelho">Não</Badge> : <Badge cor="cinza">?</Badge>}
              {(p.avaliacao?.precisa_humano || p.status === 'AGUARDANDO_HUMANO') ? <Badge cor="vermelho">Humano</Badge> : ['RESPONDIDA', 'ENCERRADA'].includes(p.status) ? <Badge cor="verde">OK</Badge> : <Badge cor="amarelo">{p.status}</Badge>}
              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--muted)' }}>{String(p.pergunta || '').slice(0, 90)}</span>
              <span style={{ color: 'var(--muted)', minWidth: 55, textAlign: 'right', fontSize: 11 }}>{br(p.criado_em)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
