import { useMemo, useState } from 'react';
import AmdProcessingOverlay from '../components/AmdProcessingOverlay';
import ProvisaoCtesPainel from '../components/ProvisaoCtesPainel';
import { buscarCtesBaseParaAnalise, carregarLancamentosDoMes } from '../services/lancamentosCteSapService';
import { cnpj14 } from '../utils/lancamentosCteSap';
import { exportarExcelMultiAbas } from '../utils/exportarExcelFormatado';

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

// ---------------------------------------------------------------- snapshots locais

const LOCAL_KEY_SNAPS = 'acf_snaps_v1';
function lerSnapshotsLocal() {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY_SNAPS) || '[]'); } catch { return []; }
}
function gravarSnapshotsLocal(arr) {
  try { localStorage.setItem(LOCAL_KEY_SNAPS, JSON.stringify(arr)); } catch { /* silencioso */ }
}

// ---------------------------------------------------------------- AnaliseCompetencia

export function AnaliseCompetencia() {
  const [mes, setMes] = useState(competenciaAtual);
  const [carregando, setCarregando] = useState(false);
  const [progressoEtapa, setProgressoEtapa] = useState('');
  const [progressoDetalhe, setProgressoDetalhe] = useState('');
  const [erro, setErro] = useState('');
  const [resultado, setResultado] = useState(null);
  const [aba, setAba] = useState('resumo'); // 'resumo' | 'canal' | 'transportadora'
  const [liquido, setLiquido] = useState(false);
  const [deducaoPct, setDeducaoPct] = useState(21.5);
  const [snapshots, setSnapshots] = useState(() => lerSnapshotsLocal());
  const [snapshotAtivo, setSnapshotAtivo] = useState(null);
  const [salvandoSnap, setSalvandoSnap] = useState(false);
  const [nomeSnap, setNomeSnap] = useState('');

  const analisar = async () => {
    if (!/^\d{4}-\d{2}$/.test(mes)) return;
    setCarregando(true);
    setErro('');
    setResultado(null);
    setSnapshotAtivo(null);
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

      const idxCte = new Map();
      ctes.forEach((c) => {
        const k = `${cnpj14(c.cnpj_transportadora)}|${String(c.numero_cte || '').trim()}`;
        if (!idxCte.has(k)) idxCte.set(k, []);
        idxCte.get(k).push(c);
      });

      const ctesPorMes = new Map();
      const naoLocalizados = [];

      partidas.forEach((p) => {
        const k = `${cnpj14(p.cnpj_emitente)}|${String(p.numero_cte || '').trim()}`;
        const matches = idxCte.get(k);
        const valor = Number(p.montante || 0);
        if (!matches || !matches.length) {
          naoLocalizados.push({ ...p, valor });
          return;
        }
        let melhor = matches[0];
        if (matches.length > 1) {
          const ref = String(p.data_lancamento || '');
          melhor = matches.reduce((a, b) =>
            Math.abs(String(a.data_emissao || '').localeCompare(ref)) <= Math.abs(String(b.data_emissao || '').localeCompare(ref)) ? a : b
          );
        }
        const comp = String(melhor.data_emissao || '').slice(0, 7);
        if (!ctesPorMes.has(comp)) ctesPorMes.set(comp, { qtd: 0, valor: 0, transportadoras: new Map(), canais: new Map() });
        const g = ctesPorMes.get(comp);
        g.qtd += 1;
        g.valor += valor;
        // transportadora
        const nome = melhor.transportadora || p.cnpj_emitente || '-';
        const gt = g.transportadoras.get(nome) || { qtd: 0, valor: 0 };
        gt.qtd += 1; gt.valor += valor;
        g.transportadoras.set(nome, gt);
        // canal + sub-canal (canal_original)
        const canal = melhor.canal || '(sem canal)';
        const subcanal = melhor.canal_original || canal;
        if (!g.canais.has(canal)) g.canais.set(canal, { qtd: 0, valor: 0, subcanais: new Map() });
        const gc = g.canais.get(canal);
        gc.qtd += 1; gc.valor += valor;
        const gsc = gc.subcanais.get(subcanal) || { qtd: 0, valor: 0 };
        gsc.qtd += 1; gsc.valor += valor;
        gc.subcanais.set(subcanal, gsc);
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
    return [...resultado.ctesPorMes.entries()]
      .map(([comp, g]) => ({ comp, qtd: g.qtd, valor: g.valor }))
      .sort((a, b) => b.comp.localeCompare(a.comp));
  }, [resultado]);

  // Resumo por canal (do mês vs fora)
  const resumoCanal = useMemo(() => {
    if (!resultado) return [];
    const mapa = new Map();
    resultado.ctesPorMes.forEach((g, comp) => {
      const ehDoMes = comp === mes;
      g.canais.forEach((c, canal) => {
        const ex = mapa.get(canal) || { canal, doMesQtd: 0, doMesValor: 0, outrosQtd: 0, outrosValor: 0 };
        if (ehDoMes) { ex.doMesQtd += c.qtd; ex.doMesValor += c.valor; }
        else { ex.outrosQtd += c.qtd; ex.outrosValor += c.valor; }
        mapa.set(canal, ex);
      });
    });
    return [...mapa.values()].sort((a, b) => (b.doMesValor + b.outrosValor) - (a.doMesValor + a.outrosValor));
  }, [resultado, mes]);

  // Por mês → quais canais compõem aquele mês
  const linhasMesCanal = useMemo(() => {
    if (!resultado) return [];
    const arr = [];
    resultado.ctesPorMes.forEach((g, comp) => {
      g.canais.forEach((c, canal) => {
        arr.push({ comp, canal, qtd: c.qtd, valor: c.valor });
      });
    });
    return arr.sort((a, b) => b.comp.localeCompare(a.comp) || a.canal.localeCompare(b.canal));
  }, [resultado]);

  // Detalhe por sub-canal (canal_original) dentro de cada canal
  const resumoSubCanal = useMemo(() => {
    if (!resultado) return [];
    const mapa = new Map();
    resultado.ctesPorMes.forEach((g, comp) => {
      const ehDoMes = comp === mes;
      g.canais.forEach((c, canal) => {
        c.subcanais.forEach((sc, subcanal) => {
          const key = `${canal}|||${subcanal}`;
          const ex = mapa.get(key) || { canal, subcanal, doMesQtd: 0, doMesValor: 0, outrosQtd: 0, outrosValor: 0 };
          if (ehDoMes) { ex.doMesQtd += sc.qtd; ex.doMesValor += sc.valor; }
          else { ex.outrosQtd += sc.qtd; ex.outrosValor += sc.valor; }
          mapa.set(key, ex);
        });
      });
    });
    return [...mapa.values()].sort((a, b) =>
      a.canal.localeCompare(b.canal) ||
      (b.doMesValor + b.outrosValor) - (a.doMesValor + a.outrosValor)
    );
  }, [resultado, mes]);

  const linhasTransp = useMemo(() => {
    if (!resultado) return [];
    const mapa = new Map();
    resultado.ctesPorMes.forEach((g, comp) => {
      g.transportadoras.forEach((t, nome) => {
        const eh = comp === mes;
        const ex = mapa.get(nome) || { nome, totalQtd: 0, totalValor: 0, doMes: 0, valorDoMes: 0, outrosMeses: 0, valorOutros: 0 };
        ex.totalQtd += t.qtd; ex.totalValor += t.valor;
        if (eh) { ex.doMes += t.qtd; ex.valorDoMes += t.valor; }
        else { ex.outrosMeses += t.qtd; ex.valorOutros += t.valor; }
        mapa.set(nome, ex);
      });
    });
    return [...mapa.values()].filter((t) => t.outrosMeses > 0).sort((a, b) => b.valorOutros - a.valorOutros);
  }, [resultado, mes]);

  const linhasTranspTodas = useMemo(() => {
    if (!resultado) return [];
    const mapa = new Map();
    resultado.ctesPorMes.forEach((g, comp) => {
      g.transportadoras.forEach((t, nome) => {
        const eh = comp === mes;
        const ex = mapa.get(nome) || { nome, totalQtd: 0, totalValor: 0, doMes: 0, valorDoMes: 0, outrosMeses: 0, valorOutros: 0 };
        ex.totalQtd += t.qtd; ex.totalValor += t.valor;
        if (eh) { ex.doMes += t.qtd; ex.valorDoMes += t.valor; }
        else { ex.outrosMeses += t.qtd; ex.valorOutros += t.valor; }
        mapa.set(nome, ex);
      });
    });
    return [...mapa.values()].sort((a, b) => b.totalValor - a.totalValor);
  }, [resultado, mes]);

  const totalDoMes = useMemo(() => linhasMes.find((l) => l.comp === mes) || { qtd: 0, valor: 0 }, [linhasMes, mes]);
  const totalOutros = useMemo(() => linhasMes.filter((l) => l.comp !== mes).reduce((a, l) => ({ qtd: a.qtd + l.qtd, valor: a.valor + l.valor }), { qtd: 0, valor: 0 }), [linhasMes, mes]);

  const fatorLiquido = liquido ? (1 - Number(deducaoPct || 0) / 100) : 1;
  const ajv = (v) => Number(v || 0) * fatorLiquido;
  const sufixoLiq = liquido ? ` (líquido −${deducaoPct}%)` : '';

  // ---- snapshots
  const confirmarSalvarSnap = () => {
    if (!resultado) return;
    const novoSnap = {
      id: Date.now().toString(),
      mes,
      nome: nomeSnap.trim() || `Competência ${fmtMes(mes)}`,
      salvoEm: new Date().toISOString(),
      liquido,
      deducaoPct,
      totais: resultado.totais,
      totalDoMes: { qtd: totalDoMes.qtd, valor: totalDoMes.valor },
      totalOutros: { qtd: totalOutros.qtd, valor: totalOutros.valor },
      naoLocalizadosCount: resultado.naoLocalizados.length,
      naoLocalizadosValor: resultado.naoLocalizados.reduce((a, p) => a + Number(p.montante || 0), 0),
      linhasMes: linhasMes.map((l) => ({ ...l })),
      resumoCanal: resumoCanal.map((r) => ({ ...r })),
      linhasMesCanal: linhasMesCanal.map((l) => ({ ...l })),
      resumoSubCanal: resumoSubCanal.map((r) => ({ ...r })),
      linhasTranspTodas: linhasTranspTodas.map((t) => ({ ...t })),
    };
    const novos = [novoSnap, ...snapshots].slice(0, 20);
    gravarSnapshotsLocal(novos);
    setSnapshots(novos);
    setSalvandoSnap(false);
    setNomeSnap('');
  };

  const excluirSnap = (id) => {
    const novos = snapshots.filter((s) => s.id !== id);
    gravarSnapshotsLocal(novos);
    setSnapshots(novos);
    if (snapshotAtivo?.id === id) setSnapshotAtivo(null);
  };

  // ---- fonte de dados: snapshot vs ao vivo
  const src = snapshotAtivo;
  const exibirLiquido = src ? src.liquido : liquido;
  const exibirDeducaoPct = src ? src.deducaoPct : deducaoPct;
  const exibirMes = src ? src.mes : mes;
  const fatorExibir = exibirLiquido ? (1 - Number(exibirDeducaoPct || 0) / 100) : 1;
  const ajve = (v) => Number(v || 0) * fatorExibir;
  const sufixoExibir = exibirLiquido ? ` (líquido −${exibirDeducaoPct}%)` : '';
  const exibirTotais = src ? src.totais : resultado?.totais;
  const exibirTotalDoMes = src ? src.totalDoMes : totalDoMes;
  const exibirTotalOutros = src ? src.totalOutros : totalOutros;
  const exibirNaoLocCount = src ? src.naoLocalizadosCount : (resultado?.naoLocalizados?.length || 0);
  const exibirNaoLocValor = src ? src.naoLocalizadosValor : (resultado?.naoLocalizados?.reduce((a, p) => a + Number(p.montante || 0), 0) || 0);
  const exibirLinhasMes = src ? src.linhasMes : linhasMes;
  const exibirResumoCanal = src ? src.resumoCanal : resumoCanal;
  const exibirLinhasMesCanal = src ? (src.linhasMesCanal || []) : linhasMesCanal;
  const exibirResumoSubCanal = src ? (src.resumoSubCanal || []) : resumoSubCanal;
  const exibirLinhasTransp = src
    ? src.linhasTranspTodas.filter((t) => t.outrosMeses > 0).sort((a, b) => b.valorOutros - a.valorOutros)
    : linhasTransp;
  const exibirLinhasTranspTodas = src ? src.linhasTranspTodas : linhasTranspTodas;

  const temResultado = src || (resultado && !carregando);

  // ---- exportar excel
  const exportarExcel = async () => {
    if (!temResultado) return;
    const pct = (v, t) => (t ? ((v / t) * 100).toFixed(1) : '0');
    const totV = ajve(exibirTotais.valor);
    const linhasMesXls = exibirLinhasMes.map((l) => [
      `${l.comp.slice(5, 7)}/${l.comp.slice(0, 4)}`, l.qtd, ajve(l.valor),
      Number(pct(ajve(l.valor), totV)), l.comp === exibirMes ? 'Do mês' : 'Fora da competência',
    ]);
    if (exibirNaoLocCount) {
      linhasMesXls.push(['(não localizado)', exibirNaoLocCount, ajve(exibirNaoLocValor), Number(pct(ajve(exibirNaoLocValor), totV)), 'Sem CT-e na base']);
    }
    const linhasMesCanalXls = exibirLinhasMesCanal.map((l) => {
      const totalDoComp = exibirLinhasMesCanal.filter((x) => x.comp === l.comp).reduce((a, x) => a + x.valor, 0);
      return [
        `${l.comp.slice(5, 7)}/${l.comp.slice(0, 4)}`, l.canal, l.qtd, ajve(l.valor),
        Number(totalDoComp ? ((l.valor / totalDoComp) * 100).toFixed(1) : 0),
        l.comp === exibirMes ? 'Do mês' : 'Fora da competência',
      ];
    });
    const linhasCanalXls = exibirResumoCanal.map((r) => [
      r.canal,
      r.doMesQtd, ajve(r.doMesValor),
      r.outrosQtd, ajve(r.outrosValor),
      r.doMesQtd + r.outrosQtd, ajve(r.doMesValor + r.outrosValor),
      Number((r.doMesValor + r.outrosValor) ? ((r.outrosValor / (r.doMesValor + r.outrosValor)) * 100).toFixed(1) : 0),
    ]);
    const linhasSubCanalXls = exibirResumoSubCanal.map((r) => [
      r.canal, r.subcanal,
      r.doMesQtd, ajve(r.doMesValor),
      r.outrosQtd, ajve(r.outrosValor),
      r.doMesQtd + r.outrosQtd, ajve(r.doMesValor + r.outrosValor),
      Number((r.doMesValor + r.outrosValor) ? ((r.outrosValor / (r.doMesValor + r.outrosValor)) * 100).toFixed(1) : 0),
    ]);
    const linhasTranspXls = exibirLinhasTranspTodas.map((t) => [
      t.nome, t.totalQtd, ajve(t.totalValor), t.doMes, ajve(t.valorDoMes), t.outrosMeses, ajve(t.valorOutros),
      Number(t.totalValor ? ((t.valorOutros / t.totalValor) * 100).toFixed(1) : 0),
    ]);
    const abas = [
      {
        nome: 'Resumo',
        titulo: `Análise de Competência dos Lançamentos SAP — ${fmtMes(exibirMes)}${sufixoExibir}`,
        informacoes: [
          `Gerado em ${new Date().toLocaleString('pt-BR')}`,
          `Mês analisado (lançamento SAP): ${fmtMes(exibirMes)}`,
          ...(exibirLiquido ? [`Valores líquidos: dedução de ${exibirDeducaoPct}% aplicada`] : []),
        ],
        blocos: [
          {
            titulo: 'Por mês de emissão do CT-e',
            colunas: [
              { titulo: 'Mês de emissão', largura: 18 },
              { titulo: 'Qtd CT-es', tipo: 'inteiro', largura: 12 },
              { titulo: `Valor${sufixoExibir}`, tipo: 'moeda', largura: 20 },
              { titulo: '% do total', tipo: 'percentual', largura: 12 },
              { titulo: 'Situação', largura: 24 },
            ],
            linhas: linhasMesXls,
            totais: ['Total', exibirTotais.qtd, totV, 100, ''],
          },
          {
            titulo: 'Resumo executivo',
            colunas: [
              { titulo: 'Indicador', largura: 36 },
              { titulo: 'Qtd CT-es', tipo: 'inteiro', largura: 12 },
              { titulo: `Valor${sufixoExibir}`, tipo: 'moeda', largura: 20 },
              { titulo: '% do total lançado', tipo: 'percentual', largura: 18 },
            ],
            linhas: [
              [`CT-es do próprio mês (${fmtMes(exibirMes)})`, exibirTotalDoMes.qtd, ajve(exibirTotalDoMes.valor), Number(pct(ajve(exibirTotalDoMes.valor), totV))],
              ['CT-es fora da competência', exibirTotalOutros.qtd, ajve(exibirTotalOutros.valor), Number(pct(ajve(exibirTotalOutros.valor), totV))],
              ['Não localizados na base Verum', exibirNaoLocCount, ajve(exibirNaoLocValor), Number(pct(ajve(exibirNaoLocValor), totV))],
            ],
          },
        ],
      },
      {
        nome: 'Por mês e canal',
        colunas: [
          { titulo: 'Mês de emissão', largura: 18 },
          { titulo: 'Canal', largura: 20 },
          { titulo: 'Qtd CT-es', tipo: 'inteiro', largura: 12 },
          { titulo: `Valor${sufixoExibir}`, tipo: 'moeda', largura: 22 },
          { titulo: '% do mês', tipo: 'percentual', largura: 12 },
          { titulo: 'Situação', largura: 24 },
        ],
        linhas: linhasMesCanalXls,
      },
      {
        nome: 'Por canal',
        colunas: [
          { titulo: 'Canal', largura: 20 },
          { titulo: 'CT-es do mês', tipo: 'inteiro', largura: 14 },
          { titulo: `Valor do mês${sufixoExibir}`, tipo: 'moeda', largura: 22 },
          { titulo: 'CT-es fora do mês', tipo: 'inteiro', largura: 16 },
          { titulo: `Valor fora${sufixoExibir}`, tipo: 'moeda', largura: 22 },
          { titulo: 'CT-es total', tipo: 'inteiro', largura: 12 },
          { titulo: `Valor total${sufixoExibir}`, tipo: 'moeda', largura: 22 },
          { titulo: '% fora do mês', tipo: 'percentual', largura: 14 },
        ],
        linhas: linhasCanalXls,
      },
      {
        nome: 'Por sub-canal',
        colunas: [
          { titulo: 'Canal', largura: 20 },
          { titulo: 'Sub-canal', largura: 32 },
          { titulo: 'CT-es do mês', tipo: 'inteiro', largura: 14 },
          { titulo: `Valor do mês${sufixoExibir}`, tipo: 'moeda', largura: 22 },
          { titulo: 'CT-es fora do mês', tipo: 'inteiro', largura: 16 },
          { titulo: `Valor fora${sufixoExibir}`, tipo: 'moeda', largura: 22 },
          { titulo: 'CT-es total', tipo: 'inteiro', largura: 12 },
          { titulo: `Valor total${sufixoExibir}`, tipo: 'moeda', largura: 22 },
          { titulo: '% fora do mês', tipo: 'percentual', largura: 14 },
        ],
        linhas: linhasSubCanalXls,
      },
      {
        nome: 'Por transportadora',
        colunas: [
          { titulo: 'Transportadora', largura: 44 },
          { titulo: 'CT-es total', tipo: 'inteiro', largura: 12 },
          { titulo: `Valor total${sufixoExibir}`, tipo: 'moeda', largura: 20 },
          { titulo: 'CT-es do mês', tipo: 'inteiro', largura: 12 },
          { titulo: `Valor do mês${sufixoExibir}`, tipo: 'moeda', largura: 20 },
          { titulo: 'CT-es fora do mês', tipo: 'inteiro', largura: 14 },
          { titulo: `Valor fora do mês${sufixoExibir}`, tipo: 'moeda', largura: 22 },
          { titulo: '% fora do mês', tipo: 'percentual', largura: 14 },
        ],
        linhas: linhasTranspXls,
        totais: ['Total', linhasTranspXls.reduce((a, l) => a + l[1], 0), linhasTranspXls.reduce((a, l) => a + l[2], 0), '', '', linhasTranspXls.reduce((a, l) => a + l[5], 0), linhasTranspXls.reduce((a, l) => a + l[6], 0), ''],
      },
    ];
    if (exibirNaoLocCount) {
      abas.push({
        nome: 'Sem CT-e na base',
        colunas: [
          { titulo: 'Nº CT-e', largura: 16 },
          { titulo: 'CNPJ emitente', largura: 18 },
          { titulo: 'Data lançamento', tipo: 'data', largura: 14 },
          { titulo: `Valor${sufixoExibir}`, tipo: 'moeda', largura: 18 },
          { titulo: 'Lançamento contábil', largura: 20 },
        ],
        linhas: src
          ? []
          : (resultado?.naoLocalizados || []).map((p) => [
            String(p.numero_cte || ''), p.cnpj_emitente || '', p.data_lancamento || '', ajve(p.montante), p.lancamento_contabil || '',
          ]),
      });
    }
    try {
      await exportarExcelMultiAbas({ nomeArquivo: `ANALISE_COMPETENCIA_${exibirMes}${exibirLiquido ? '_LIQ' : ''}.xlsx`, abas });
    } catch (e) { /* silencioso */ }
  };

  const baixarLaudo = () => {
    if (!temResultado) return;
    const totV = ajve(exibirTotais.valor);
    const pct = (v, t) => (t ? ((v / t) * 100).toFixed(1) : '0');
    const moeda = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    const linhasMesHtml = exibirLinhasMes.map((l) => {
      const eh = l.comp === exibirMes;
      return `<tr style="background:${eh ? '#f0fdf4' : '#fff7f7'}">
        <td><strong>${fmtMes(l.comp)}</strong></td>
        <td align="right">${l.qtd.toLocaleString('pt-BR')}</td>
        <td align="right">${moeda(ajve(l.valor))}</td>
        <td align="right">${pct(ajve(l.valor), totV)}%</td>
        <td style="color:${eh ? '#15803d' : '#c0392b'};font-weight:600">${eh ? '✓ Do mês' : '⚠ Fora da competência'}</td>
      </tr>`;
    }).join('');
    const linhasCanalHtml = exibirResumoCanal.map((r) => {
      const totalV = r.doMesValor + r.outrosValor;
      return `<tr>
        <td><strong>${r.canal}</strong></td>
        <td align="right">${r.doMesQtd.toLocaleString('pt-BR')}</td>
        <td align="right">${moeda(ajve(r.doMesValor))}</td>
        <td align="right" style="color:${r.outrosQtd > 0 ? '#c0392b' : 'inherit'};font-weight:${r.outrosQtd > 0 ? 600 : 400}">${r.outrosQtd.toLocaleString('pt-BR')}</td>
        <td align="right" style="color:${r.outrosQtd > 0 ? '#c0392b' : 'inherit'};font-weight:${r.outrosQtd > 0 ? 600 : 400}">${moeda(ajve(r.outrosValor))}</td>
        <td align="right">${moeda(ajve(totalV))}</td>
        <td align="right">${totalV ? ((r.outrosValor / totalV) * 100).toFixed(1) : 0}%</td>
      </tr>`;
    }).join('');
    const linhasSubCanalHtml = exibirResumoSubCanal.map((r, i) => {
      const totalV = r.doMesValor + r.outrosValor;
      const anterior = i > 0 ? exibirResumoSubCanal[i - 1].canal : null;
      return `<tr>
        <td style="font-weight:${r.canal !== anterior ? 700 : 400};color:${r.canal !== anterior ? '#1e3a8a' : '#94a3b8'}">${r.canal !== anterior ? r.canal : '↳'}</td>
        <td>${r.subcanal}</td>
        <td align="right">${r.doMesQtd.toLocaleString('pt-BR')}</td>
        <td align="right">${moeda(ajve(r.doMesValor))}</td>
        <td align="right" style="color:${r.outrosQtd > 0 ? '#c0392b' : 'inherit'};font-weight:${r.outrosQtd > 0 ? 600 : 400}">${r.outrosQtd.toLocaleString('pt-BR')}</td>
        <td align="right" style="color:${r.outrosQtd > 0 ? '#c0392b' : 'inherit'};font-weight:${r.outrosQtd > 0 ? 600 : 400}">${moeda(ajve(r.outrosValor))}</td>
        <td align="right">${moeda(ajve(totalV))}</td>
        <td align="right">${totalV ? ((r.outrosValor / totalV) * 100).toFixed(1) : 0}%</td>
      </tr>`;
    }).join('');
    const linhasTranspHtml = exibirLinhasTransp.slice(0, 30).map((t) => `<tr>
      <td>${t.nome}</td>
      <td align="right" style="color:#c0392b;font-weight:600">${t.outrosMeses.toLocaleString('pt-BR')}</td>
      <td align="right" style="color:#c0392b;font-weight:600">${moeda(ajve(t.valorOutros))}</td>
      <td align="right">${t.doMes.toLocaleString('pt-BR')}</td>
      <td align="right">${moeda(ajve(t.valorDoMes))}</td>
      <td align="right">${moeda(ajve(t.totalValor))}</td>
      <td align="right">${t.totalValor ? ((t.valorOutros / t.totalValor) * 100).toFixed(1) : 0}%</td>
    </tr>`).join('');
    const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
<title>Análise de Competência — ${fmtMes(exibirMes)}</title>
<style>
body{font-family:Arial,sans-serif;font-size:13px;color:#0f172a;padding:32px;max-width:960px;margin:auto}
h1{font-size:20px;color:#1e3a8a;margin-bottom:4px}
h2{font-size:15px;color:#1e3a8a;margin:24px 0 8px}
p{color:#64748b;margin:4px 0}
table{border-collapse:collapse;width:100%;margin-bottom:16px}
th{background:#1e3a8a;color:#fff;padding:7px 10px;text-align:left;font-size:12px}
td{padding:6px 10px;border-bottom:1px solid #e2e8f0;font-size:12px}
.cards{display:flex;gap:16px;flex-wrap:wrap;margin:16px 0}
.card{border-left:4px solid #9153F0;padding:12px 16px;border-radius:6px;background:#f8fafc;min-width:180px}
.card b{font-size:17px;display:block}
.card small{color:#64748b;font-size:11px}
.info{font-size:11px;color:#64748b;margin-top:24px;border-top:1px solid #e2e8f0;padding-top:12px}
</style></head><body>
<h1>Análise de Competência dos Lançamentos SAP</h1>
<p>Mês de lançamento (partida SAP): <strong>${fmtMes(exibirMes)}</strong>${exibirLiquido ? ` &nbsp;·&nbsp; Valores líquidos (−${exibirDeducaoPct}%)` : ''}</p>
<p>Gerado em ${new Date().toLocaleString('pt-BR')}</p>
<div class="cards">
  <div class="card" style="border-color:#1e3a8a"><small>Total lançado em ${fmtMes(exibirMes)}</small><b>${moeda(totV)}</b><small>${exibirTotais.qtd.toLocaleString('pt-BR')} partidas</small></div>
  <div class="card" style="border-color:#15803d"><small>CT-es do próprio mês</small><b>${moeda(ajve(exibirTotalDoMes.valor))}</b><small>${exibirTotalDoMes.qtd.toLocaleString('pt-BR')} CT-es · ${pct(ajve(exibirTotalDoMes.valor), totV)}%</small></div>
  <div class="card" style="border-color:#c0392b"><small>CT-es de outros meses</small><b>${moeda(ajve(exibirTotalOutros.valor))}</b><small>${exibirTotalOutros.qtd.toLocaleString('pt-BR')} CT-es · ${pct(ajve(exibirTotalOutros.valor), totV)}%</small></div>
  ${exibirNaoLocCount ? `<div class="card" style="border-color:#b45309"><small>Não localizados na base</small><b>${moeda(ajve(exibirNaoLocValor))}</b><small>${Number(exibirNaoLocCount).toLocaleString('pt-BR')} partidas</small></div>` : ''}
</div>
<h2>Por mês de emissão do CT-e</h2>
<table><thead><tr><th>Mês de emissão</th><th>Qtd CT-es</th><th>Valor${exibirLiquido ? ' líquido' : ''}</th><th>% do total</th><th>Situação</th></tr></thead>
<tbody>${linhasMesHtml}</tbody></table>
${linhasCanalHtml ? `<h2>Por canal</h2>
<table><thead><tr><th>Canal</th><th>CT-es do mês</th><th>Valor do mês</th><th>CT-es fora</th><th>Valor fora</th><th>Total lançado</th><th>% fora</th></tr></thead>
<tbody>${linhasCanalHtml}</tbody></table>` : ''}
${linhasSubCanalHtml ? `<h2>Detalhe por sub-canal</h2>
<table><thead><tr><th>Canal</th><th>Sub-canal</th><th>CT-es do mês</th><th>Valor do mês</th><th>CT-es fora</th><th>Valor fora</th><th>Total lançado</th><th>% fora</th></tr></thead>
<tbody>${linhasSubCanalHtml}</tbody></table>` : ''}
${linhasTranspHtml ? `<h2>Transportadoras com CT-es fora da competência (top 30)</h2>
<table><thead><tr><th>Transportadora</th><th>CT-es fora</th><th>Valor fora</th><th>CT-es do mês</th><th>Valor do mês</th><th>Total lançado</th><th>% fora</th></tr></thead>
<tbody>${linhasTranspHtml}</tbody></table>` : ''}
<div class="info">
  Competência do CT-e = data de emissão na base Verum.<br>
  "Fora da competência" = CT-e emitido em mês diferente do lançamento SAP.<br>
  ${exibirLiquido ? `Valores líquidos: dedução de ${exibirDeducaoPct}% aplicada (ICMS + impostos).<br>` : ''}
  Central de Fretes — AMD LOG
</div>
</body></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `laudo-competencia-${exibirMes}${exibirLiquido ? '-liq' : ''}.html`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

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
          <input className="field" type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
        </div>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
          <input type="checkbox" checked={liquido} onChange={(e) => setLiquido(e.target.checked)} />
          Valor líquido
        </label>
        {liquido && (
          <label className="field" style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, marginBottom: 0 }}>
            Dedução&nbsp;%
            <input type="number" min="0" max="100" step="0.5" value={deducaoPct} style={{ width: 65 }} onChange={(e) => setDeducaoPct(Number(e.target.value) || 0)} />
          </label>
        )}
        <button className="btn-primary" onClick={analisar} disabled={carregando}>
          {carregando ? 'Analisando...' : 'Analisar'}
        </button>
        {temResultado && <button className="btn-secondary" onClick={exportarExcel}>Exportar (Excel)</button>}
        {temResultado && <button className="btn-secondary" onClick={baixarLaudo}>Laudo (HTML)</button>}
        {resultado && !carregando && !snapshotAtivo && !salvandoSnap && (
          <button className="btn-secondary" onClick={() => { setSalvandoSnap(true); setNomeSnap(`Competência ${fmtMes(mes)}`); }}>
            Salvar resultado
          </button>
        )}
      </div>

      {salvandoSnap && (
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.5rem', background: '#f0f9ff', border: '1px solid #bae6fd', padding: '0.5rem 0.75rem', borderRadius: 6 }}>
          <span style={{ fontSize: 13, whiteSpace: 'nowrap' }}>Nome do snapshot:</span>
          <input
            className="field"
            style={{ marginBottom: 0, width: 240, fontSize: 13 }}
            value={nomeSnap}
            onChange={(e) => setNomeSnap(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') confirmarSalvarSnap(); if (e.key === 'Escape') setSalvandoSnap(false); }}
            autoFocus
          />
          <button className="btn-primary" style={{ fontSize: 13, padding: '4px 12px' }} onClick={confirmarSalvarSnap}>Salvar</button>
          <button className="btn-secondary" style={{ fontSize: 13, padding: '4px 12px' }} onClick={() => setSalvandoSnap(false)}>Cancelar</button>
        </div>
      )}

      <AmdProcessingOverlay
        ativo={carregando}
        progresso={{ etapa: progressoEtapa }}
        detalhe={progressoDetalhe}
        mensagemRodape="Cruzando partidas SAP com a base Verum — aguarde."
      />

      {erro && <div className="hint-box compact" style={{ marginTop: '0.5rem', color: '#c0392b' }}>{erro}</div>}

      {/* ---- Snapshots salvos ---- */}
      {snapshots.length > 0 && (
        <div style={{ marginTop: '1rem' }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: '#475569', marginBottom: '0.4rem' }}>Resultados salvos</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {snapshots.map((s) => (
              <div
                key={s.id}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  background: snapshotAtivo?.id === s.id ? '#e0e7ff' : '#f8fafc',
                  border: `1px solid ${snapshotAtivo?.id === s.id ? '#6366f1' : '#e2e8f0'}`,
                  borderRadius: 6, padding: '4px 10px', fontSize: 12,
                }}
              >
                <span style={{ fontWeight: 600 }}>{s.nome}</span>
                <span style={{ opacity: 0.55 }}>{new Date(s.salvoEm).toLocaleDateString('pt-BR')}</span>
                {snapshotAtivo?.id !== s.id ? (
                  <button className="btn-secondary" style={{ fontSize: 11, padding: '2px 8px' }} onClick={() => { setSnapshotAtivo(s); setResultado(null); }}>
                    Visualizar
                  </button>
                ) : (
                  <button className="btn-secondary" style={{ fontSize: 11, padding: '2px 8px' }} onClick={() => setSnapshotAtivo(null)}>
                    Fechar
                  </button>
                )}
                <button
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#c0392b', fontSize: 15, lineHeight: 1, padding: '0 2px' }}
                  onClick={() => excluirSnap(s.id)}
                  title="Excluir"
                >×</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---- Banner snapshot ativo ---- */}
      {snapshotAtivo && (
        <div className="hint-box compact" style={{ marginTop: '0.75rem', background: '#e0e7ff', color: '#3730a3', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>Visualizando resultado salvo: <strong>{snapshotAtivo.nome}</strong> — salvo em {new Date(snapshotAtivo.salvoEm).toLocaleString('pt-BR')}</span>
          <button className="btn-secondary" style={{ fontSize: 12, padding: '2px 10px', marginLeft: 12 }} onClick={() => setSnapshotAtivo(null)}>Fechar</button>
        </div>
      )}

      {temResultado && !carregando && (
        <>
          {exibirLiquido && (
            <div className="hint-box compact" style={{ marginTop: '0.75rem', background: '#fffbeb', color: '#713f12' }}>
              Valores líquidos — dedução de <strong>{exibirDeducaoPct}%</strong> aplicada em todos os valores (tela, Excel e laudo).
            </div>
          )}
          <div className="summary-cards-row" style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', marginTop: '1rem' }}>
            <CardComp
              label={`Total lançado em ${fmtMes(exibirMes)}`}
              valor={fmtMoeda(ajve(exibirTotais.valor))}
              sub={`${exibirTotais.qtd.toLocaleString('pt-BR')} partidas`}
              cor="#1e3a8a"
            />
            <CardComp
              label={`CT-es do próprio mês (${fmtMes(exibirMes)})`}
              valor={fmtMoeda(ajve(exibirTotalDoMes.valor))}
              sub={`${exibirTotalDoMes.qtd.toLocaleString('pt-BR')} CT-es · ${exibirTotais.valor ? ((exibirTotalDoMes.valor / exibirTotais.valor) * 100).toFixed(1) : 0}% do total`}
              cor="#15803d"
            />
            <CardComp
              label="CT-es de outros meses"
              valor={fmtMoeda(ajve(exibirTotalOutros.valor))}
              sub={`${exibirTotalOutros.qtd.toLocaleString('pt-BR')} CT-es · ${exibirTotais.valor ? ((exibirTotalOutros.valor / exibirTotais.valor) * 100).toFixed(1) : 0}% do total`}
              destaque
            />
            {exibirNaoLocCount > 0 && (
              <CardComp
                label="Não localizados na base"
                valor={fmtMoeda(ajve(exibirNaoLocValor))}
                sub={`${Number(exibirNaoLocCount).toLocaleString('pt-BR')} partidas sem CT-e na base Verum`}
                cor="#b45309"
              />
            )}
          </div>

          {exibirTotais.qtd === 0 && (
            <div className="hint-box compact" style={{ marginTop: '0.75rem' }}>
              Nenhuma partida SAP encontrada para {fmtMes(exibirMes)}.
            </div>
          )}

          {exibirTotais.qtd > 0 && (
            <>
              <div className="tabs-row" style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem' }}>
                <button className={aba === 'resumo' ? 'btn-primary' : 'btn-secondary'} onClick={() => setAba('resumo')}>
                  Por mês de emissão
                </button>
                <button className={aba === 'canal' ? 'btn-primary' : 'btn-secondary'} onClick={() => setAba('canal')}>
                  Por canal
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
                      {exibirLinhasMes.map((l) => {
                        const ehDoMes = l.comp === exibirMes;
                        const pct = exibirTotais.valor ? ((l.valor / exibirTotais.valor) * 100).toFixed(1) : '0';
                        return (
                          <tr key={l.comp} style={ehDoMes ? { background: 'rgba(21,128,61,0.08)' } : { background: 'rgba(192,57,43,0.06)' }}>
                            <td><strong>{fmtMes(l.comp)}</strong></td>
                            <td>{l.qtd.toLocaleString('pt-BR')}</td>
                            <td>{fmtMoeda(ajve(l.valor))}</td>
                            <td>{pct}%</td>
                            <td style={{ color: ehDoMes ? '#15803d' : '#c0392b', fontWeight: 600 }}>
                              {ehDoMes ? '✓ Do mês' : '⚠ Fora da competência'}
                            </td>
                          </tr>
                        );
                      })}
                      {exibirNaoLocCount > 0 && (
                        <tr style={{ opacity: 0.6 }}>
                          <td>(não localizado na base)</td>
                          <td>{Number(exibirNaoLocCount).toLocaleString('pt-BR')}</td>
                          <td>{fmtMoeda(ajve(exibirNaoLocValor))}</td>
                          <td>-</td>
                          <td style={{ color: '#b45309' }}>Sem CT-e na base</td>
                        </tr>
                      )}
                      {!exibirLinhasMes.length && (
                        <tr><td colSpan="5">Nenhum CT-e localizado na base para o período.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {aba === 'canal' && (
                <div style={{ marginTop: '0.75rem' }}>
                  <p className="compact" style={{ opacity: 0.7, marginBottom: '0.5rem' }}>
                    Total lançado em {fmtMes(exibirMes)} por canal de venda — separando CT-es da competência do mês e os de meses anteriores.
                  </p>

                  {/* Mês → canais: para cada mês ver quanto é de cada canal */}
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#475569', marginBottom: '0.4rem' }}>Por mês e canal</div>
                  <div className="sim-analise-tabela-wrap">
                    <table className="sim-analise-tabela">
                      <thead>
                        <tr>
                          <th>Mês de emissão</th>
                          <th>Canal</th>
                          <th>Qtd CT-es</th>
                          <th>Valor lançado</th>
                          <th>% do mês</th>
                          <th>Situação</th>
                        </tr>
                      </thead>
                      <tbody>
                        {exibirLinhasMesCanal.map((l, i) => {
                          const ehDoMes = l.comp === exibirMes;
                          const anteriorComp = i > 0 ? exibirLinhasMesCanal[i - 1].comp : null;
                          const totalDoComp = exibirLinhasMesCanal
                            .filter((x) => x.comp === l.comp)
                            .reduce((a, x) => a + x.valor, 0);
                          const pct = totalDoComp ? ((l.valor / totalDoComp) * 100).toFixed(1) : '0';
                          return (
                            <tr key={`${l.comp}|${l.canal}`} style={ehDoMes ? { background: 'rgba(21,128,61,0.06)' } : { background: 'rgba(192,57,43,0.04)' }}>
                              <td style={{ fontWeight: l.comp !== anteriorComp ? 700 : 400, color: l.comp !== anteriorComp ? '#1e3a8a' : '#94a3b8', fontSize: l.comp !== anteriorComp ? undefined : 11 }}>
                                {l.comp !== anteriorComp ? fmtMes(l.comp) : '↳'}
                              </td>
                              <td>{l.canal}</td>
                              <td>{l.qtd.toLocaleString('pt-BR')}</td>
                              <td>{fmtMoeda(ajve(l.valor))}</td>
                              <td>{pct}%</td>
                              <td style={{ color: ehDoMes ? '#15803d' : '#c0392b', fontWeight: 600 }}>
                                {ehDoMes ? '✓ Do mês' : '⚠ Fora da comp.'}
                              </td>
                            </tr>
                          );
                        })}
                        {!exibirLinhasMesCanal.length && (
                          <tr><td colSpan="6">Nenhum dado disponível.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Canal → meses: B2C total, e dentro do B2C quais meses */}
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#475569', marginTop: '1rem', marginBottom: '0.4rem' }}>Por canal e mês</div>
                  <div className="sim-analise-tabela-wrap">
                    <table className="sim-analise-tabela">
                      <thead>
                        <tr>
                          <th>Canal</th>
                          <th>Mês de emissão</th>
                          <th>Qtd CT-es</th>
                          <th>Valor lançado</th>
                          <th>% do canal</th>
                          <th>Situação</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...exibirLinhasMesCanal]
                          .sort((a, b) => a.canal.localeCompare(b.canal) || b.comp.localeCompare(a.comp))
                          .map((l, i, arr) => {
                            const ehDoMes = l.comp === exibirMes;
                            const anteriorCanal = i > 0 ? arr[i - 1].canal : null;
                            const totalDoCanal = arr.filter((x) => x.canal === l.canal).reduce((a, x) => a + x.valor, 0);
                            const pct = totalDoCanal ? ((l.valor / totalDoCanal) * 100).toFixed(1) : '0';
                            return (
                              <tr key={`${l.canal}|${l.comp}`} style={ehDoMes ? { background: 'rgba(21,128,61,0.06)' } : { background: 'rgba(192,57,43,0.04)' }}>
                                <td style={{ fontWeight: l.canal !== anteriorCanal ? 700 : 400, color: l.canal !== anteriorCanal ? '#1e3a8a' : '#94a3b8', fontSize: l.canal !== anteriorCanal ? undefined : 11 }}>
                                  {l.canal !== anteriorCanal ? l.canal : '↳'}
                                </td>
                                <td>{fmtMes(l.comp)}</td>
                                <td>{l.qtd.toLocaleString('pt-BR')}</td>
                                <td>{fmtMoeda(ajve(l.valor))}</td>
                                <td>{pct}%</td>
                                <td style={{ color: ehDoMes ? '#15803d' : '#c0392b', fontWeight: 600 }}>
                                  {ehDoMes ? '✓ Do mês' : '⚠ Fora da comp.'}
                                </td>
                              </tr>
                            );
                          })}
                        {!exibirLinhasMesCanal.length && (
                          <tr><td colSpan="6">Nenhum dado disponível.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Nível 1: canal agrupado (B2C, ATACADO, LOTACAO…) */}
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#475569', marginTop: '1rem', marginBottom: '0.4rem' }}>Resumo por canal</div>
                  <div className="sim-analise-tabela-wrap">
                    <table className="sim-analise-tabela">
                      <thead>
                        <tr>
                          <th>Canal</th>
                          <th>CT-es do mês</th>
                          <th>Valor do mês</th>
                          <th>CT-es fora da comp.</th>
                          <th>Valor fora da comp.</th>
                          <th>Total lançado</th>
                          <th>% fora</th>
                        </tr>
                      </thead>
                      <tbody>
                        {exibirResumoCanal.map((r) => {
                          const totalV = r.doMesValor + r.outrosValor;
                          const pctFora = totalV ? ((r.outrosValor / totalV) * 100).toFixed(1) : '0';
                          return (
                            <tr key={r.canal}>
                              <td><strong>{r.canal}</strong></td>
                              <td>{r.doMesQtd.toLocaleString('pt-BR')}</td>
                              <td>{fmtMoeda(ajve(r.doMesValor))}</td>
                              <td style={{ color: r.outrosQtd > 0 ? '#c0392b' : 'inherit', fontWeight: r.outrosQtd > 0 ? 600 : 400 }}>
                                {r.outrosQtd.toLocaleString('pt-BR')}
                              </td>
                              <td style={{ color: r.outrosQtd > 0 ? '#c0392b' : 'inherit', fontWeight: r.outrosQtd > 0 ? 600 : 400 }}>
                                {fmtMoeda(ajve(r.outrosValor))}
                              </td>
                              <td>{fmtMoeda(ajve(totalV))}</td>
                              <td style={{ color: Number(pctFora) > 10 ? '#c0392b' : '#64748b' }}>{pctFora}%</td>
                            </tr>
                          );
                        })}
                        {!exibirResumoCanal.length && (
                          <tr><td colSpan="7">Nenhum canal identificado nos CT-es.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Nível 2: sub-canal (canal_original: Pneu Store, ML, Magalu…) */}
                  {exibirResumoSubCanal.length > 0 && (
                    <>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#475569', marginTop: '1rem', marginBottom: '0.4rem' }}>
                        Detalhe por sub-canal
                      </div>
                      <div className="sim-analise-tabela-wrap">
                        <table className="sim-analise-tabela">
                          <thead>
                            <tr>
                              <th>Canal</th>
                              <th>Sub-canal</th>
                              <th>CT-es do mês</th>
                              <th>Valor do mês</th>
                              <th>CT-es fora da comp.</th>
                              <th>Valor fora da comp.</th>
                              <th>Total lançado</th>
                              <th>% fora</th>
                            </tr>
                          </thead>
                          <tbody>
                            {exibirResumoSubCanal.map((r, i) => {
                              const totalV = r.doMesValor + r.outrosValor;
                              const pctFora = totalV ? ((r.outrosValor / totalV) * 100).toFixed(1) : '0';
                              const anteriorCanal = i > 0 ? exibirResumoSubCanal[i - 1].canal : null;
                              return (
                                <tr key={`${r.canal}|||${r.subcanal}`} style={{ background: r.outrosQtd > 0 ? 'rgba(192,57,43,0.04)' : 'inherit' }}>
                                  <td style={{ fontWeight: r.canal !== anteriorCanal ? 700 : 400, color: r.canal !== anteriorCanal ? '#1e3a8a' : '#94a3b8', fontSize: r.canal !== anteriorCanal ? undefined : 11 }}>
                                    {r.canal !== anteriorCanal ? r.canal : '↳'}
                                  </td>
                                  <td>{r.subcanal}</td>
                                  <td>{r.doMesQtd.toLocaleString('pt-BR')}</td>
                                  <td>{fmtMoeda(ajve(r.doMesValor))}</td>
                                  <td style={{ color: r.outrosQtd > 0 ? '#c0392b' : 'inherit', fontWeight: r.outrosQtd > 0 ? 600 : 400 }}>
                                    {r.outrosQtd.toLocaleString('pt-BR')}
                                  </td>
                                  <td style={{ color: r.outrosQtd > 0 ? '#c0392b' : 'inherit', fontWeight: r.outrosQtd > 0 ? 600 : 400 }}>
                                    {fmtMoeda(ajve(r.outrosValor))}
                                  </td>
                                  <td>{fmtMoeda(ajve(totalV))}</td>
                                  <td style={{ color: Number(pctFora) > 10 ? '#c0392b' : '#64748b' }}>{pctFora}%</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}

              {aba === 'transportadora' && (
                <>
                  <p className="compact" style={{ marginTop: '0.75rem', opacity: 0.7 }}>
                    Somente transportadoras que tiveram CT-es lançados fora da competência {fmtMes(exibirMes)}.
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
                        {exibirLinhasTransp.map((t) => (
                          <tr key={t.nome}>
                            <td>{t.nome}</td>
                            <td style={{ color: '#c0392b', fontWeight: 600 }}>{t.outrosMeses.toLocaleString('pt-BR')}</td>
                            <td style={{ color: '#c0392b', fontWeight: 600 }}>{fmtMoeda(ajve(t.valorOutros))}</td>
                            <td>{t.doMes.toLocaleString('pt-BR')}</td>
                            <td>{fmtMoeda(ajve(t.valorDoMes))}</td>
                            <td>{fmtMoeda(ajve(t.totalValor))}</td>
                            <td>{t.totalValor ? ((t.valorOutros / t.totalValor) * 100).toFixed(1) : 0}%</td>
                          </tr>
                        ))}
                        {!exibirLinhasTransp.length && (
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
