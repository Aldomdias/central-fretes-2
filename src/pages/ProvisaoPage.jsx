import { useMemo, useState } from 'react';
import AmdProcessingOverlay from '../components/AmdProcessingOverlay';
import ProvisaoCtesPainel from '../components/ProvisaoCtesPainel';
import { buscarCtesBaseParaAnalise, carregarLancamentosDoMes } from '../services/lancamentosCteSapService';
import { cnpj14 } from '../utils/lancamentosCteSap';

function competenciaAtual() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function fmtMes(c) {
  if (!c) return '';
  const [ano, mes] = c.split('-');
  return `${mes}/${ano}`;
}

function fmtMoeda(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '-';
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function CardComp({ label, valor, sub, destaque, cor }) {
  return (
    <div className="summary-card" style={{ borderLeft: `4px solid ${cor || (destaque ? '#c0392b' : '#9153F0')}` }}>
      <span>{label}</span>
      <strong>{valor}</strong>
      {sub && <small style={{ display: 'block', opacity: 0.7 }}>{sub}</small>}
    </div>
  );
}

// ---------------------------------------------------------------- AnaliseCompetencia

export function AnaliseCompetencia() {
  const [mes, setMes] = useState(competenciaAtual);
  const [carregando, setCarregando] = useState(false);
  const [progressoEtapa, setProgressoEtapa] = useState('');
  const [progressoDetalhe, setProgressoDetalhe] = useState('');
  const [erro, setErro] = useState('');
  const [resultado, setResultado] = useState(null);
  const [aba, setAba] = useState('resumo'); // 'resumo' | 'transportadora'

  const analisar = async () => {
    if (!/^\d{4}-\d{2}$/.test(mes)) return;
    setCarregando(true);
    setErro('');
    setResultado(null);
    setProgressoEtapa('carregando_partidas_sap');
    setProgressoDetalhe('');
    try {
      const partidas = await carregarLancamentosDoMes(mes, (msg) => setProgressoDetalhe(msg));
      if (!partidas.length) {
        setResultado({ partidas: [], ctesPorMes: new Map(), naoLocalizados: [], totais: { qtd: 0, valor: 0 } });
        return;
      }
      const numeroCtes = partidas.map((p) => String(p.numero_cte || '').trim()).filter(Boolean);
      setProgressoEtapa('buscando_ctes_verum');
      setProgressoDetalhe('');
      const ctes = await buscarCtesBaseParaAnalise(numeroCtes, mes, (msg) => setProgressoDetalhe(msg));
      setProgressoEtapa('cruzando_competencia');
      setProgressoDetalhe(`${partidas.length.toLocaleString('pt-BR')} partidas × ${ctes.length.toLocaleString('pt-BR')} CT-es`);

      // Indexa CTEs por cnpj14 + numero_cte para match rápido
      const idxCte = new Map();
      ctes.forEach((c) => {
        const k = `${cnpj14(c.cnpj_transportadora)}|${String(c.numero_cte || '').trim()}`;
        if (!idxCte.has(k)) idxCte.set(k, []);
        idxCte.get(k).push(c);
      });

      const ctesPorMes = new Map(); // competencia -> { qtd, valor, partidas }
      const naoLocalizados = [];

      partidas.forEach((p) => {
        const k = `${cnpj14(p.cnpj_emitente)}|${String(p.numero_cte || '').trim()}`;
        const matches = idxCte.get(k);
        const valor = Number(p.montante || 0);
        if (!matches || !matches.length) {
          naoLocalizados.push({ ...p, valor });
          return;
        }
        // Pega o CTE com data_emissao mais próxima da data_lancamento
        let melhor = matches[0];
        if (matches.length > 1) {
          const ref = String(p.data_lancamento || '');
          melhor = matches.reduce((a, b) =>
            Math.abs(String(a.data_emissao || '').localeCompare(ref)) <= Math.abs(String(b.data_emissao || '').localeCompare(ref)) ? a : b
          );
        }
        const comp = String(melhor.data_emissao || '').slice(0, 7);
        if (!ctesPorMes.has(comp)) ctesPorMes.set(comp, { qtd: 0, valor: 0, transportadoras: new Map() });
        const g = ctesPorMes.get(comp);
        g.qtd += 1;
        g.valor += valor;
        const nome = melhor.transportadora || p.cnpj_emitente || '-';
        const gt = g.transportadoras.get(nome) || { qtd: 0, valor: 0 };
        gt.qtd += 1;
        gt.valor += valor;
        g.transportadoras.set(nome, gt);
      });

      const totalQtd = partidas.length;
      const totalValor = partidas.reduce((a, p) => a + Number(p.montante || 0), 0);
      setResultado({ partidas, ctesPorMes, naoLocalizados, totais: { qtd: totalQtd, valor: totalValor } });
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setCarregando(false);
      setProgressoEtapa('');
      setProgressoDetalhe('');
    }
  };

  const linhasMes = useMemo(() => {
    if (!resultado) return [];
    const arr = [...resultado.ctesPorMes.entries()]
      .map(([comp, g]) => ({ comp, qtd: g.qtd, valor: g.valor }))
      .sort((a, b) => b.comp.localeCompare(a.comp));
    return arr;
  }, [resultado]);

  const linhasTransp = useMemo(() => {
    if (!resultado) return [];
    const mapa = new Map();
    resultado.ctesPorMes.forEach((g, comp) => {
      g.transportadoras.forEach((t, nome) => {
        const eh = comp === mes;
        const ex = mapa.get(nome) || { nome, totalQtd: 0, totalValor: 0, doMes: 0, valorDoMes: 0, outrosMeses: 0, valorOutros: 0 };
        ex.totalQtd += t.qtd;
        ex.totalValor += t.valor;
        if (eh) { ex.doMes += t.qtd; ex.valorDoMes += t.valor; }
        else { ex.outrosMeses += t.qtd; ex.valorOutros += t.valor; }
        mapa.set(nome, ex);
      });
    });
    return [...mapa.values()]
      .filter((t) => t.outrosMeses > 0)
      .sort((a, b) => b.valorOutros - a.valorOutros);
  }, [resultado, mes]);

  const totalDoMes = useMemo(() => linhasMes.find((l) => l.comp === mes) || { qtd: 0, valor: 0 }, [linhasMes, mes]);
  const totalOutros = useMemo(() => linhasMes.filter((l) => l.comp !== mes).reduce((a, l) => ({ qtd: a.qtd + l.qtd, valor: a.valor + l.valor }), { qtd: 0, valor: 0 }), [linhasMes, mes]);

  return (
    <div className="panel-card" style={{ marginTop: '1.5rem' }}>
      <div className="panel-title">Análise de Competência dos Lançamentos</div>
      <p className="compact" style={{ opacity: 0.7 }}>
        Para um mês selecionado, mostra tudo que entrou como partida/lançamento SAP e cruza com a base Verum
        para identificar quanto era realmente daquele mês e quanto era de meses anteriores — útil para justificar
        variações de custo causadas por CT-es lançados fora da competência.
      </p>

      <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap', marginTop: '0.75rem' }}>
        <div>
          <label className="compact">Mês de lançamento (partida SAP)</label>
          <input
            className="field"
            type="month"
            value={mes}
            onChange={(e) => setMes(e.target.value)}
          />
        </div>
        <button className="btn-primary" onClick={analisar} disabled={carregando}>
          {carregando ? 'Analisando...' : 'Analisar'}
        </button>
      </div>

      <AmdProcessingOverlay
        ativo={carregando}
        progresso={{ etapa: progressoEtapa }}
        detalhe={progressoDetalhe}
        mensagemRodape="Cruzando partidas SAP com a base Verum — aguarde."
      />

      {erro && <div className="hint-box compact" style={{ marginTop: '0.5rem', color: '#c0392b' }}>{erro}</div>}

      {resultado && !carregando && (
        <>
          <div className="summary-cards-row" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '1rem' }}>
            <CardComp
              label={`Total lançado em ${fmtMes(mes)}`}
              valor={fmtMoeda(resultado.totais.valor)}
              sub={`${resultado.totais.qtd.toLocaleString('pt-BR')} partidas`}
              cor="#1e3a8a"
            />
            <CardComp
              label={`CT-es do próprio mês (${fmtMes(mes)})`}
              valor={fmtMoeda(totalDoMes.valor)}
              sub={`${totalDoMes.qtd.toLocaleString('pt-BR')} CT-es · ${resultado.totais.valor ? ((totalDoMes.valor / resultado.totais.valor) * 100).toFixed(1) : 0}% do total`}
              cor="#15803d"
            />
            <CardComp
              label="CT-es de outros meses"
              valor={fmtMoeda(totalOutros.valor)}
              sub={`${totalOutros.qtd.toLocaleString('pt-BR')} CT-es · ${resultado.totais.valor ? ((totalOutros.valor / resultado.totais.valor) * 100).toFixed(1) : 0}% do total`}
              destaque
            />
            {resultado.naoLocalizados.length > 0 && (
              <CardComp
                label="Não localizados na base"
                valor={fmtMoeda(resultado.naoLocalizados.reduce((a, p) => a + p.valor, 0))}
                sub={`${resultado.naoLocalizados.length.toLocaleString('pt-BR')} partidas sem CT-e na base Verum`}
                cor="#b45309"
              />
            )}
          </div>

          {resultado.totais.qtd === 0 && (
            <div className="hint-box compact" style={{ marginTop: '0.75rem' }}>
              Nenhuma partida SAP encontrada para {fmtMes(mes)}.
            </div>
          )}

          {resultado.totais.qtd > 0 && (
            <>
              <div className="tabs-row" style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
                <button className={aba === 'resumo' ? 'btn-primary' : 'btn-secondary'} onClick={() => setAba('resumo')}>
                  Por mês de emissão
                </button>
                <button className={aba === 'transportadora' ? 'btn-primary' : 'btn-secondary'} onClick={() => setAba('transportadora')}>
                  Transportadoras com desvio
                </button>
              </div>

              {aba === 'resumo' && (
                <div className="sim-analise-tabela-wrap" style={{ marginTop: '0.75rem' }}>
                  <table className="sim-analise-tabela">
                    <thead>
                      <tr>
                        <th>Mês de emissão do CT-e</th>
                        <th>Qtd CT-es</th>
                        <th>Valor lançado</th>
                        <th>% do total</th>
                        <th>Situação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {linhasMes.map((l) => {
                        const ehDoMes = l.comp === mes;
                        const pct = resultado.totais.valor ? ((l.valor / resultado.totais.valor) * 100).toFixed(1) : '0';
                        return (
                          <tr key={l.comp} style={ehDoMes ? { background: 'rgba(21,128,61,0.08)' } : { background: 'rgba(192,57,43,0.06)' }}>
                            <td><strong>{fmtMes(l.comp)}</strong></td>
                            <td>{l.qtd.toLocaleString('pt-BR')}</td>
                            <td>{fmtMoeda(l.valor)}</td>
                            <td>{pct}%</td>
                            <td style={{ color: ehDoMes ? '#15803d' : '#c0392b', fontWeight: 600 }}>
                              {ehDoMes ? '✓ Do mês' : '⚠ Fora da competência'}
                            </td>
                          </tr>
                        );
                      })}
                      {resultado.naoLocalizados.length > 0 && (
                        <tr style={{ opacity: 0.6 }}>
                          <td>(não localizado na base)</td>
                          <td>{resultado.naoLocalizados.length.toLocaleString('pt-BR')}</td>
                          <td>{fmtMoeda(resultado.naoLocalizados.reduce((a, p) => a + p.valor, 0))}</td>
                          <td>-</td>
                          <td style={{ color: '#b45309' }}>Sem CT-e na base</td>
                        </tr>
                      )}
                      {!linhasMes.length && (
                        <tr><td colSpan="5">Nenhum CT-e localizado na base para o período.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {aba === 'transportadora' && (
                <>
                  <p className="compact" style={{ marginTop: '0.75rem', opacity: 0.7 }}>
                    Somente transportadoras que tiveram CT-es lançados fora da competência {fmtMes(mes)}.
                  </p>
                  <div className="sim-analise-tabela-wrap">
                    <table className="sim-analise-tabela">
                      <thead>
                        <tr>
                          <th>Transportadora</th>
                          <th>CT-es fora do mês</th>
                          <th>Valor fora do mês</th>
                          <th>CT-es do mês</th>
                          <th>Valor do mês</th>
                          <th>Total lançado</th>
                          <th>% fora do mês</th>
                        </tr>
                      </thead>
                      <tbody>
                        {linhasTransp.map((t) => (
                          <tr key={t.nome}>
                            <td>{t.nome}</td>
                            <td style={{ color: '#c0392b', fontWeight: 600 }}>{t.outrosMeses.toLocaleString('pt-BR')}</td>
                            <td style={{ color: '#c0392b', fontWeight: 600 }}>{fmtMoeda(t.valorOutros)}</td>
                            <td>{t.doMes.toLocaleString('pt-BR')}</td>
                            <td>{fmtMoeda(t.valorDoMes)}</td>
                            <td>{fmtMoeda(t.totalValor)}</td>
                            <td>{t.totalValor ? ((t.valorOutros / t.totalValor) * 100).toFixed(1) : 0}%</td>
                          </tr>
                        ))}
                        {!linhasTransp.length && (
                          <tr><td colSpan="7">Todas as partidas são CT-es do próprio mês — sem desvio de competência.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- ProvisaoPage

export default function ProvisaoPage() {
  const [aba, setAba] = useState('provisao'); // 'provisao' | 'analise'

  return (
    <div>
      <div className="section-row compact-top">
        <div>
          <div className="panel-title">Provisão de Fretes</div>
          <p className="compact">Cálculo, acompanhamento e análise de competência da provisão de CT-es.</p>
        </div>
      </div>

      <div className="tabs-row" style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
        <button className={aba === 'provisao' ? 'btn-primary' : 'btn-secondary'} onClick={() => setAba('provisao')}>
          Provisão de CT-es
        </button>
        <button className={aba === 'analise' ? 'btn-primary' : 'btn-secondary'} onClick={() => setAba('analise')}>
          Análise de Competência
        </button>
      </div>

      {aba === 'provisao' && (
        <div style={{ marginTop: '1rem' }}>
          <ProvisaoCtesPainel />
        </div>
      )}

      {aba === 'analise' && (
        <div style={{ marginTop: '1rem' }}>
          <AnaliseCompetencia />
        </div>
      )}
    </div>
  );
}
