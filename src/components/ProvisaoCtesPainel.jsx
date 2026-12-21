import { aliquotaNaData, getContextoReforma, paraDataIso } from '../utils/reformaTributaria.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import { exportarExcelMultiAbas } from '../utils/exportarExcelFormatado';
import {
  buscarCanalOriginalNaBase, buscarCtesNaBase, carregarCtesPeriodo, carregarCtesCompetencia, carregarLancamentosPorCnpj, carregarSnapshotProvisao,
  carregarTrackingCompetencia, excluirSnapshotProvisao, listarSnapshotsProvisao, salvarSnapshotProvisao,
} from '../services/lancamentosCteSapService';
import { carregarParametrosRemotos, salvarPendentesEscrituracao } from '../services/robosParametrosService';
import { carregarParametros, criarIndices } from '../utils/robos/lancamentoComum';
import { carregarSessao } from '../utils/authLocal';
import { montarEml } from '../utils/emailLaudoTransportador';
import { analisarEntradaCtes, calcularMetaLancamento, recalcularMetaSalva, reconstruirItensMeta, gerarLaudoMetaHtml, ultimoDiaCompetencia } from '../utils/metaLancamentoCte';
import { assuntoEmailProvisao, corpoEmailProvisao, gerarLaudoProvisaoHtml, nomeLaudoProvisao } from '../utils/laudoProvisaoHtml';
import { avaliarCteParaBase } from '../services/cteBasePolicy';
import { FLAGS_CP_PADRAO, grupoCpDaNf, grupoCpDoCte, GRUPOS_CP, textoGruposCp } from '../utils/provisaoGruposCp';
import { classificarProvisao, cnpj14, resumirProvisao, serieDaChave, SITUACOES_PROVISAO } from '../utils/lancamentosCteSap';
import { resolverAliquotaIcmsUfContexto } from '../utils/icmsUfMatrix';
import {
  agruparNfsTracking, carregarCentrosCusto, carregarCentrosCanal, construirCanalPorCte, criarResolvedorEmpresa, SITUACOES_PENDENTES, classificarNfsTracking, CORES_TRACKING, guardarCentrosCusto, resolverLabelCanal, resumirPorEmpresa,
  resumirTracking, SITUACOES_TRACKING,
} from '../utils/provisaoTracking';

// Canais canonicos B2C/ATACADO que nao devem ser usados como sub-canal.
const CANAIS_CANONICOS_B2C = new Set(['B2C', 'ATACADO', 'B2B', 'A DEFINIR', '']);

// Enriquece CT-es com canal efetivo:
// ATACADO -> B2B; B2C -> sub-canal de canal_original (da base) ou tracking NF, ou 'B2C'.
function enriquecerCanalCtes(ctes, canalPorCte) {
  return ctes.map((c) => {
    const original = c.canal || '';
    const ehB2cB2b = original === 'B2C' || original === 'ATACADO';
    const chave = String(c.chave_cte || '').replace(/\D/g, '');
    let canal;
    if (original === 'ATACADO') canal = 'B2B';
    else if (original === 'B2C') {
      const subCanalBase = !CANAIS_CANONICOS_B2C.has(String(c.canal_original || '').trim().toUpperCase()) ? (c.canal_original || '').trim() : null;
      const subCanalTracking = canalPorCte.size > 0 ? canalPorCte.get(chave) : null;
      canal = subCanalBase || subCanalTracking || 'B2C';
    } else canal = original;
    return { ...c, canal, grupo_provisao: ehB2cB2b ? 'b2c_b2b' : 'intercompany' };
  });
}

// Numero do CT-e com a serie (da chave de acesso), ex.: 18484198-30.
const numeroSerie = (c) => { const serie = serieDaChave(c.chave_cte); return serie ? `${c.numero_cte}-${serie}` : String(c.numero_cte || ''); };

const dinheiro = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBr = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '-');
const dataHoraBr = (v) => (v ? new Date(v).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '-');
const num = (v) => Number(v || 0).toLocaleString('pt-BR');
const r2 = (v) => Number(Number(v || 0).toFixed(2));
const competenciaBr = (c) => (c ? `${c.slice(5, 7)}/${c.slice(0, 4)}` : '');
const PAGINA = 200;

const CORES = { NO_MES: '#15803d', APOS_MES: '#c2410c', FATURA_APOS: '#c2410c', NAO_LANCADO: '#b91c1c' };
const SITUACOES_SALVAS = new Set(['APOS_MES', 'NAO_LANCADO', 'PROVISAO']);

// Campos do CT-e guardados no snapshot (so os que entram na provisao).
const CAMPOS_CTE = ['chave_cte', 'numero_cte', 'transportadora', 'cnpj_transportadora', 'cnpj_tomador', 'tomador_servico', 'empresa', 'data_emissao', 'valor_cte', 'canal', 'canal_original',
  'cidade_origem', 'uf_origem', 'cidade_destino', 'uf_destino', 'situacao', 'provisao', 'estornado', 'created_at', 'data_lancamento', 'lancamento_contabil', 'numero_fatura'];
const CAMPOS_NF = ['chave_nfe', 'nota_fiscal', 'data', 'transportadora', 'canal', 'pedido', 'origem', 'destino', 'valor_nf', 'chaves_cte', 'cte_numero',
  'situacao', 'pct_frete', 'frete_estimado', 'origem_estimativa', 'frete_tracking', 'empresa'];
const pegar = (obj, campos) => Object.fromEntries(campos.map((k) => [k, obj[k] ?? null]));

function subtrairMeses(competencia, n) {
  const [ano, mes] = competencia.split('-').map(Number);
  let m = mes - n;
  const a = ano + Math.floor((m - 1) / 12);
  m = ((m - 1) % 12 + 12) % 12 + 1;
  return `${a}-${String(m).padStart(2, '0')}`;
}

function competenciaAnterior() {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const cartao = (ativo, cor) => ({
  minWidth: 170, padding: '10px 14px', borderRadius: 10, textAlign: 'left', cursor: 'pointer',
  border: `1px solid ${ativo ? cor : '#e2e8f0'}`, background: ativo ? cor : '#fff', color: ativo ? '#fff' : '#0f172a',
});

const COLS_CTE = [
  { titulo: 'Empresa', largura: 10, tipo: 'centro' }, { titulo: 'CC', largura: 13, tipo: 'centro' },
  { titulo: 'Número CT-e', largura: 14 }, { titulo: 'Transportadora', largura: 38 }, { titulo: 'CNPJ transportadora', largura: 18 },
  { titulo: 'Tomador', largura: 30 }, { titulo: 'Emissão', largura: 11, tipo: 'data' }, { titulo: 'Valor CT-e', largura: 15, tipo: 'moeda' },
  { titulo: 'Canal', largura: 11, tipo: 'centro' }, { titulo: 'Origem', largura: 24 }, { titulo: 'Destino', largura: 24 },
  { titulo: 'Situação', largura: 22 }, { titulo: 'Data lançamento', largura: 13, tipo: 'data' }, { titulo: 'Lançamento contábil', largura: 16 },
  { titulo: 'Estorno sem relançar', largura: 11, tipo: 'centro' }, { titulo: 'Chave CT-e', largura: 48 },
];
function linhasCte(lista, centros) {
  return lista.map((c) => [
    c.empresa || '', centros[c.empresa] || '', numeroSerie(c), c.transportadora || '', c.cnpj_transportadora || '', c.tomador_servico || '',
    c.data_emissao || '', Number(c.valor_cte || 0), c.canal || '',
    `${c.cidade_origem || ''}${c.uf_origem ? `/${c.uf_origem}` : ''}`, `${c.cidade_destino || ''}${c.uf_destino ? `/${c.uf_destino}` : ''}`,
    SITUACOES_PROVISAO[c.situacao] || 'Lançado após o mês', c.data_lancamento || '', c.lancamento_contabil || '', c.estornado ? 'Sim' : '', c.chave_cte || '',
  ]);
}

const COLS_NF = [
  { titulo: 'Empresa', largura: 10, tipo: 'centro' }, { titulo: 'CC', largura: 13, tipo: 'centro' },
  { titulo: 'Nota fiscal', largura: 12, tipo: 'centro' }, { titulo: 'Data NF', largura: 11, tipo: 'data' }, { titulo: 'Transportadora', largura: 34 },
  { titulo: 'Canal', largura: 11, tipo: 'centro' }, { titulo: 'Pedido', largura: 14 }, { titulo: 'Origem', largura: 22 }, { titulo: 'Destino', largura: 22 },
  { titulo: 'Valor NF', largura: 15, tipo: 'moeda' }, { titulo: 'Situação', largura: 20 }, { titulo: '% frete usado', largura: 11, tipo: 'percentual' },
  { titulo: 'Frete estimado', largura: 15, tipo: 'moeda' }, { titulo: 'Base da estimativa', largura: 24 }, { titulo: 'Nº CT-e no tracking', largura: 14 }, { titulo: 'Chave CT-e no tracking', largura: 48 },
  { titulo: 'Chave NF', largura: 48 },
];
function linhasNf(lista, centros) {
  return lista.map((n) => [
    n.empresa || '', centros[n.empresa] || '', n.nota_fiscal || '', n.data || '', n.transportadora || '', n.canal || '', n.pedido || '',
    n.origem || '', n.destino || '', r2(n.valor_nf), SITUACOES_TRACKING[n.situacao] || '', Number(((n.pct_frete || 0) * 100).toFixed(2)),
    r2(n.frete_estimado), n.origem_estimativa || '', n.cte_numero || '', (n.chaves_cte || []).join(' / '), n.chave_nfe || '',
  ]);
}
const somaCol = (linhas, i) => linhas.reduce((a, l) => a + Number(l[i] || 0), 0);
const pctDe = (q, t) => (t ? (q / t) * 100 : 0);
// Linha de total alinhada as colunas: { indiceColuna: valor }, rotulo na 1a.
// Lista de transportadoras que nao entram na provisao (ex.: CT-e de compra). Casa por palavra inteira,
// sem acento/caixa: "CLI" tira "CLI TRANSPORTES" mas nao "CLINICA".
const CHAVE_EXCLUSOES = 'provisao_transportadoras_excluidas';
const normalizarNome = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const carregarExclusoes = () => { try { const l = JSON.parse(window.localStorage.getItem(CHAVE_EXCLUSOES) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } };
const termoExcluido = (nome, termos) => {
  const n = ` ${normalizarNome(nome)} `;
  return termos.find((t) => { const x = normalizarNome(t); return x && n.includes(` ${x} `); }) || '';
};

const linhaTotal = (colunas, valores) => colunas.map((_, i) => (i === 0 ? 'Total' : valores[i] ?? ''));

export default function ProvisaoCtesPainel() {
  const [aberto, setAberto] = useState(true);
  const [competencia, setCompetencia] = useState(competenciaAnterior());
  const [itensTodos, setItens] = useState(null); // com CP / CPS LOG; `itens` respeita as flags
  const [nfsTodas, setNfs] = useState(null);
  const [flagsCp, setFlagsCp] = useState(FLAGS_CP_PADRAO); // liga/desliga sem recalcular
  const [trackingCanceladas, setTrackingCanceladas] = useState(0);
  const [foraPolitica, setForaTomador] = useState(null); // CT-es com tomador fora do grupo (nao entram)
  const [snapshot, setSnapshot] = useState(null); // cabecalho do snapshot aberto (null = calculo ao vivo)
  const [calculadaPara, setCalculadaPara] = useState('');
  const [progresso, setProgresso] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [filtro, setFiltro] = useState('PROVISAO');
  const [filtroNf, setFiltroNf] = useState('PENDENTE');
  const [transportadora, setTransportadora] = useState('');
  const [filtroCanal, setFiltroCanal] = useState('');
  const [visiveis, setVisiveis] = useState(PAGINA);
  const [visiveisNf, setVisiveisNf] = useState(PAGINA);
  const [incluirTracking, setIncluirTracking] = useState(true); // considerar tracking (liga/desliga sem recalcular)
  const baseCalculo = useRef(null); // CT-es do ultimo calculo, para buscar o tracking depois sem recalcular
  const [historico, setHistorico] = useState([]);
  const [avisoHistorico, setAvisoHistorico] = useState('');
  const [centros, setCentros] = useState(carregarCentrosCusto);
  const [editarCc, setEditarCc] = useState(false);
  const [canalOverrides, setCanalOverrides] = useState(() => { try { return JSON.parse(window.localStorage.getItem('provisao_canal_overrides') || '{}'); } catch { return {}; } });
  const guardarCanalOverrides = (o) => { try { window.localStorage.setItem('provisao_canal_overrides', JSON.stringify(o)); } catch {} };
  const [semImpostos, setSemImpostos] = useState(false);
  const [modoImpostos, setModoImpostos] = useState('matriz'); // 'matriz' | 'fixo'
  const [pisPct, setPisPct] = useState(1.65);
  const [cofinsPct, setCofinsPct] = useState(7.6);
  const [deducaoFixaPct, setDeducaoFixaPct] = useState(21.5);
  const [metaPct, setMetaPct] = useState(95);
  const [corteMeta, setCorteMeta] = useState('');
  const [janelaEntrada, setJanelaEntrada] = useState(3);
  const [soMesAtual, setSoMesAtual] = useState(false);
  const [mesesAtras, setMesesAtras] = useState(6);
  const [ctesAntInfo, setCtesAntInfo] = useState(null); // { qtd, valor } dos meses anteriores incluídos

  // Provisao salva e' um retrato: as flags de CP / CPS LOG so valem no calculo ao vivo.
  const [exclusoes, setExclusoes] = useState(carregarExclusoes);
  const [novaExclusao, setNovaExclusao] = useState('');
  const [mostrarExclusoes, setMostrarExclusoes] = useState(false);
  const salvarExclusoes = (lista) => { setExclusoes(lista); try { window.localStorage.setItem(CHAVE_EXCLUSOES, JSON.stringify(lista)); } catch {} setTransportadora(''); setVisiveis(PAGINA); setVisiveisNf(PAGINA); };
  const adicionarExclusao = () => {
    const t = novaExclusao.trim();
    if (!t || exclusoes.some((x) => normalizarNome(x) === normalizarNome(t))) { setNovaExclusao(''); return; }
    salvarExclusoes([...exclusoes, t]); setNovaExclusao('');
  };
  const exclusoesAtivas = snapshot ? [] : exclusoes;
  const itens = useMemo(() => (snapshot || !itensTodos ? itensTodos : itensTodos.filter((c) => (!c.grupo_cp || flagsCp[c.grupo_cp]) && !termoExcluido(c.transportadora, exclusoesAtivas))), [itensTodos, snapshot, flagsCp, exclusoes]);
  // Sem impostos: deduz ICMS + PIS + COFINS (modo matriz) ou percentual fixo de cada CT-e.
  const itensAjustados = useMemo(() => {
    if (!itens || !semImpostos) return itens;
    if (modoImpostos === 'fixo') {
      const fator = 1 - Number(deducaoFixaPct || 0) / 100;
      if (fator >= 1) return itens;
      return itens.map((c) => ({ ...c, valor_cte: Number(c.valor_cte || 0) * fator }));
    }
    const pis = Number(pisPct || 0) / 100;
    const cofins = Number(cofinsPct || 0) / 100;
    return itens.map((c) => {
      const aliq = (resolverAliquotaIcmsUfContexto({ ufOrigem: c.uf_origem, ufDestino: c.uf_destino }) || 0) / 100;
      const reforma = getContextoReforma();
      const emissao = paraDataIso(c.data_emissao);
      const fator = reforma?.ativo && emissao >= reforma.dataInicio
        ? (1 - aliq) / (1 + aliquotaNaData(reforma, emissao).total / 100)
        : (1 - aliq) * (1 - pis) * (1 - cofins);
      if (fator >= 1) return c;
      return { ...c, valor_cte: Number(c.valor_cte || 0) * fator };
    });
  }, [itens, semImpostos, modoImpostos, pisPct, cofinsPct, deducaoFixaPct]);
  const nfs = useMemo(() => (snapshot || !nfsTodas ? nfsTodas : nfsTodas.filter((n) => (!n.grupo_cp || flagsCp[n.grupo_cp]) && !termoExcluido(n.transportadora, exclusoesAtivas))), [nfsTodas, snapshot, flagsCp, exclusoes]);
  // Quanto cada grupo pesa na provisao e no "a provisionar" do tracking.
  const resumoCp = useMemo(() => {
    if (snapshot || !itensTodos) return null;
    const m = Object.fromEntries(Object.keys(GRUPOS_CP).map((k) => [k, { emitidos: 0, valorEmitido: 0, qtd: 0, valor: 0, qtdNf: 0, estimado: 0 }]));
    itensTodos.forEach((c) => {
      const g = m[c.grupo_cp];
      if (!g) return;
      const v = Number(c.valor_cte || 0);
      g.emitidos += 1; g.valorEmitido += v;
      if (c.provisao) { g.qtd += 1; g.valor += v; }
    });
    (nfsTodas || []).forEach((n) => {
      const g = m[n.grupo_cp];
      if (g && SITUACOES_PENDENTES.has(n.situacao)) { g.qtdNf += 1; g.estimado += Number(n.frete_estimado || 0); }
    });
    return m;
  }, [itensTodos, nfsTodas, snapshot]);
  const foraTomador = useMemo(() => {
    if (!foraPolitica || !resumoCp) return foraPolitica;
    const extras = Object.entries(GRUPOS_CP).filter(([k]) => !flagsCp[k] && resumoCp[k].emitidos)
      .map(([k, g]) => ({ nome: `${g.rotulo} (excluído)`, qtd: resumoCp[k].emitidos, valor: resumoCp[k].valorEmitido }));
    if (exclusoesAtivas.length && itensTodos) {
      const porTermo = {};
      itensTodos.forEach((c) => {
        if (c.grupo_cp && !flagsCp[c.grupo_cp]) return; // ja contado no grupo CP
        const t = termoExcluido(c.transportadora, exclusoesAtivas);
        if (!t) return;
        const o = porTermo[t] || (porTermo[t] = { nome: `${t} (lista de exclusão)`, qtd: 0, valor: 0 });
        o.qtd += 1; o.valor += Number(c.valor_cte || 0);
      });
      extras.push(...Object.values(porTermo));
    }
    return {
      qtd: foraPolitica.qtd + extras.reduce((a, x) => a + x.qtd, 0),
      valor: foraPolitica.valor + extras.reduce((a, x) => a + x.valor, 0),
      porTomador: [...foraPolitica.porTomador, ...extras].sort((a, b) => b.valor - a.valor),
    };
  }, [foraPolitica, resumoCp, flagsCp, exclusoes, itensTodos]);

  const atualizarHistorico = async () => {
    try {
      const { lista, aviso: a } = await listarSnapshotsProvisao();
      setHistorico(lista);
      setAvisoHistorico(a || '');
    } catch (e) {
      setAvisoHistorico(e.message || String(e));
    }
  };
  useEffect(() => { atualizarHistorico(); }, []);

  const filiaisPorCnpj = async () => {
    const remoto = await carregarParametrosRemotos();
    const parametros = remoto.ok && !remoto.vazio ? remoto : carregarParametros();
    return criarIndices(parametros).filiais;
  };

  // Classifica as NFs do tracking contra os CT-es do calculo.
  const processarTracking = async (linhas, ctes, filiais, competenciaCalc) => {
    const { nfs: agrupadas, canceladas } = agruparNfsTracking(linhas.filter((l) => !/EBAZAR/i.test(String(l.transportadora || ''))));
    const valorPorChave = new Map(ctes.map((c) => [String(c.chave_cte || '').replace(/\D/g, ''), Number(c.valor_cte || 0)]));
    // Tracking sem chave do CT-e: procura o CT-e do mes pela chave da NF (base de CT-es).
    const ctePorNfe = new Map();
    ctes.forEach((c) => { const nfe = String(c.chave_nfe || '').replace(/\D/g, ''); if (nfe.length === 44 && !ctePorNfe.has(nfe)) ctePorNfe.set(nfe, String(c.chave_cte || '').replace(/\D/g, '')); });
    agrupadas.forEach((n) => { if (!n.chaves_cte.size && n.chave_nfe && ctePorNfe.has(n.chave_nfe)) { n.chaves_cte.add(ctePorNfe.get(n.chave_nfe)); n.casado_pela_nf = true; } });
    const foraDoMes = agrupadas.flatMap((n) => [...n.chaves_cte]).filter((c) => !valorPorChave.has(c));
    const extra = await buscarCtesNaBase(foraDoMes, setProgresso);
    extra.forEach((v, k) => valorPorChave.set(k, v));
    setNfs(classificarNfsTracking(agrupadas, valorPorChave, filiais, competenciaCalc).map((n) => ({ ...n, grupo_cp: grupoCpDaNf(n) })));
    setTrackingCanceladas(canceladas);
  };

  // Liga o tracking depois do calculo: busca so o tracking (nao refaz a provisao).
  const buscarTrackingDepois = async () => {
    const base = baseCalculo.current;
    if (!base || snapshot || nfs) return;
    setErro('');
    try {
      const linhas = await carregarTrackingCompetencia(base.competencia, setProgresso);
      await processarTracking(linhas, base.ctes, base.filiais, base.competencia);
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setProgresso('');
    }
  };

  const alternarTracking = (ligado) => {
    setIncluirTracking(ligado);
    if (ligado && itens && !nfs && !snapshot && baseCalculo.current?.competencia === calculadaPara) buscarTrackingDepois();
  };

  const calcular = async () => {
    if (!/^\d{4}-\d{2}$/.test(competencia)) return;
    setErro(''); setAviso('');
    setItens(null); setNfs(null); setSnapshot(null); setForaTomador(null); baseCalculo.current = null; setCtesAntInfo(null);
    try {
      const filiais = await filiaisPorCnpj();
      const todosCtes = await carregarCtesCompetencia(competencia, setProgresso);
      // So CT-es com tomador do grupo (CPX, ITR, GP Pneus, GRIP, Cantu) — mesma regra da base de CT-es.
      // CP Comercial e CPS LOG sao carregados marcados (grupo_cp) e ficam fora por padrao, via flag na tela.
      const opcoesTomador = { ocultarEbazar: true, incluirCpsLog: true, incluirCpComercial: true };
      const ctes = [];
      const fora = { qtd: 0, valor: 0, porTomador: new Map() };
      todosCtes.forEach((c) => {
        const grupo = grupoCpDoCte(c);
        const avaliacao = avaliarCteParaBase(c, opcoesTomador);
        const tomadorCp = (grupo === 'CP' || grupo === 'CPS') && avaliacao.codigo !== 'ebazar';
        if (avaliacao.aceito || tomadorCp) { ctes.push({ ...c, grupo_cp: grupo }); return; }
        fora.qtd += 1; fora.valor += Number(c.valor_cte || 0);
        const nome = avaliacao.codigo === 'ebazar' ? 'EBAZAR (excluído)'
          : String(c.tomador_servico || '').trim() || '(tomador vazio)';
        const t = fora.porTomador.get(nome) || { nome, qtd: 0, valor: 0 };
        t.qtd += 1; t.valor += Number(c.valor_cte || 0);
        fora.porTomador.set(nome, t);
      });

      // CT-es de meses anteriores sem lançamento (provisão acumulada).
      let ctesAnteriores = [];
      const competenciaLancamentos = (!soMesAtual && mesesAtras > 0) ? subtrairMeses(competencia, mesesAtras) : competencia;
      if (!soMesAtual && mesesAtras > 0) {
        const inicioAnt = `${competenciaLancamentos}-01`;
        const fimAnt = `${competencia}-01`;
        setProgresso(`Carregando CT-es dos ${mesesAtras} meses anteriores...`);
        const todosCtesPeriodo = await carregarCtesPeriodo(inicioAnt, fimAnt, setProgresso);
        todosCtesPeriodo.forEach((c) => {
          const grupo = grupoCpDoCte(c);
          const avaliacao = avaliarCteParaBase(c, opcoesTomador);
          const tomadorCp = (grupo === 'CP' || grupo === 'CPS') && avaliacao.codigo !== 'ebazar';
          if (avaliacao.aceito || tomadorCp) ctesAnteriores.push({ ...c, grupo_cp: grupo });
        });
      }

      // Lança lancamentos SAP desde o mes mais antigo coberto (para classificar CT-es de meses anteriores).
      const todosOsCnpjs = [...new Set([...ctes, ...ctesAnteriores].map((c) => c.cnpj_transportadora))];
      const lancamentos = await carregarLancamentosPorCnpj(todosOsCnpjs, competenciaLancamentos, setProgresso);
      // Empresa: 1) CNPJ do tomador (exato ou raiz) nas Filiais; 2) empresa do lancamento SAP; 3) nome do
      // tomador (CPX, ITR, GP Pneus...); 4) emitente da NF do CT-e (base ou tracking).
      const resolver = criarResolvedorEmpresa(filiais);
      let nfDoCte = new Map();
      let linhas = [];
      { // busca sempre o tracking; a flag "Considerar tracking" so mostra/esconde no resultado
        linhas = await carregarTrackingCompetencia(competencia, setProgresso);
        linhas.forEach((l) => { const k = String(l.chave_cte || '').replace(/\D/g, ''); if (k.length === 44 && l.chave_nfe && !nfDoCte.has(k)) nfDoCte.set(k, l.chave_nfe); });
      }
      const classificados = classificarProvisao(ctes, lancamentos, competencia).map((c) => ({
        ...c,
        empresa: resolver.porCnpj(c.cnpj_tomador) || c.empresa_sap || resolver.porNome(c.tomador_servico)
          || resolver.porChaveNfe(c.chave_nfe) || resolver.porChaveNfe(nfDoCte.get(String(c.chave_cte || '').replace(/\D/g, ''))) || '',
      }));
      nfDoCte = null;

      // Classifica CT-es de meses anteriores por competência de emissão; inclui só NAO_LANCADO.
      let qtdAnt = 0; let valorAnt = 0;
      if (ctesAnteriores.length) {
        const porComp = new Map();
        ctesAnteriores.forEach((c) => {
          const comp = String(c.data_emissao || '').slice(0, 7);
          if (!porComp.has(comp)) porComp.set(comp, []);
          porComp.get(comp).push(c);
        });
        for (const [comp, lista] of porComp) {
          classificarProvisao(lista, lancamentos, comp).forEach((c) => {
            if (c.situacao !== 'NAO_LANCADO') return;
            const emp = resolver.porCnpj(c.cnpj_tomador) || c.empresa_sap || resolver.porNome(c.tomador_servico) || '';
            classificados.push({ ...c, empresa: emp });
            qtdAnt += 1; valorAnt += Number(c.valor_cte || 0);
          });
        }
        if (qtdAnt > 0) setCtesAntInfo({ qtd: qtdAnt, valor: valorAnt });
      }

      baseCalculo.current = { ctes, filiais, competencia };
      await processarTracking(linhas, ctes, filiais, competencia);
      setItens(classificados);
      setForaTomador({ qtd: fora.qtd, valor: fora.valor, porTomador: [...fora.porTomador.values()].sort((a, b) => b.valor - a.valor) });
      setCalculadaPara(competencia);
      // Fila do robo de Escrituracao: os CT-es nao lancados no SAP desta competencia (substitui a lista anterior).
      const pendentes = [];
      const vistos = new Set();
      classificados.forEach((c) => {
        if (c.grupo_cp) return; // CP (tomador ou transportadora) e CPS LOG nunca vao para a fila do robo
        const chave = String(c.chave_cte || '').replace(/\D/g, '');
        if (c.situacao !== 'NAO_LANCADO' || chave.length !== 44 || vistos.has(chave)) return;
        vistos.add(chave);
        pendentes.push({ chave, transportadora: c.transportadora || '', numero: numeroSerie(c), valor: r2(Number(c.valor_cte || 0)), emissao: c.data_emissao || '' });
      });
      const sessaoFila = carregarSessao?.() || {};
      const fila = await salvarPendentesEscrituracao(competencia, pendentes, sessaoFila.usuario?.email || sessaoFila.email || sessaoFila.nome || '');
      setAviso(fila.ok
        ? (pendentes.length
          ? `${num(pendentes.length)} CT-e(s) não lançado(s) de ${competenciaBr(competencia)} enviados para a fila do robô de Escrituração (Automação → Escrituração).`
          : `Nenhum CT-e não lançado em ${competenciaBr(competencia)}: fila do robô de Escrituração limpa para esta competência.`)
        : `Provisão calculada, mas não consegui gravar a fila do robô de Escrituração: ${fila.motivo}`);
      setCorteMeta('');
      setTransportadora(''); setFiltroCanal('');
      setVisiveis(PAGINA); setVisiveisNf(PAGINA);
      atualizarHistorico();
    } catch (error) {
      setErro(error.message || String(error));
    } finally {
      setProgresso('');
    }
  };

  const abrirSnapshot = async (id) => {
    setErro(''); setAviso('');
    try {
      setProgresso('Abrindo provisão salva...');
      const { cabecalho, itens: linhas } = await carregarSnapshotProvisao(id, setProgresso);
      setSnapshot(cabecalho);
      baseCalculo.current = null;
      setForaTomador(cabecalho.resumo?.foraTomador || null);
      setItens(linhas.filter((l) => l.tipo === 'CTE').map((l, i) => ({ id: `s${i}`, ...l.dados })));
      const linhasNf = linhas.filter((l) => l.tipo !== 'CTE').map((l) => l.dados);
      setNfs(cabecalho.tracking_resumo ? linhasNf : null);
      setTrackingCanceladas(cabecalho.tracking_resumo?.canceladas || 0);
      const metaSalva = cabecalho.resumo?.meta;
      setMetaPct(metaSalva?.meta ?? 95);
      setCorteMeta(metaSalva?.corte || '');
      setJanelaEntrada(metaSalva?.entrada?.janela ?? 3);
      setCompetencia(cabecalho.competencia);
      setCalculadaPara(cabecalho.competencia);
      setFiltro('PROVISAO'); setFiltroNf('PENDENTE');
      setTransportadora(''); setFiltroCanal('');
      setVisiveis(PAGINA); setVisiveisNf(PAGINA);
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setProgresso('');
    }
  };

  // Texto das flags para os relatorios (provisao salva antes das flags: nao informa).
  const textoCp = () => {
    const f = snapshot ? snapshot.resumo?.flagsCp : flagsCp;
    return f ? textoGruposCp(f) : '';
  };

  const excluirSnapshot = async (s) => {
    if (!window.confirm(`Excluir a provisão salva de ${competenciaBr(s.competencia)} (${dataHoraBr(s.criado_em)})?`)) return;
    try {
      await excluirSnapshotProvisao(s.id);
      if (snapshot?.id === s.id) { setSnapshot(null); setItens(null); setNfs(null); }
      atualizarHistorico();
    } catch (e) {
      setErro(e.message || String(e));
    }
  };

  const centrosAtivos = useMemo(() => (snapshot?.centros_custo ? { ...centros, ...snapshot.centros_custo } : centros), [centros, snapshot]);
  const centrosCanal = useMemo(() => carregarCentrosCanal(), [calculadaPara]);

  const resumo = useMemo(() => {
    if (!itensAjustados) return null;
    if (!semImpostos && snapshot?.resumo?.total) return snapshot.resumo;
    if (semImpostos && snapshot?.resumo?.total) {
      // Snapshot guarda so os CT-es da provisao: recomputa valores ajustados, mas preserva
      // as contagens gerais (emitidos, lancado no mes) que vieram do calculo original.
      const r = resumirProvisao(itensAjustados);
      return {
        ...snapshot.resumo,
        total: {
          ...snapshot.resumo.total,
          provisao: r.total.provisao,
          APOS_MES: r.total.APOS_MES,
          NAO_LANCADO: r.total.NAO_LANCADO,
        },
        porTransportadora: r.porTransportadora,
      };
    }
    return resumirProvisao(itensAjustados);
  }, [itensAjustados, snapshot, semImpostos]);

  // Fator de deducao para NFs (mesmo modo do CT-e, sem ICMS por UF pois NFs nao tem UF confiavel).
  const fatorNfsAjuste = useMemo(() => {
    if (!semImpostos) return 1;
    if (modoImpostos === 'fixo') return 1 - Number(deducaoFixaPct || 0) / 100;
    const pis = Number(pisPct || 0) / 100;
    const cofins = Number(cofinsPct || 0) / 100;
    return (1 - pis) * (1 - cofins);
  }, [semImpostos, modoImpostos, deducaoFixaPct, pisPct, cofinsPct]);

  // NFs com frete_estimado ajustado pelo mesmo fator de sem impostos.
  const nfsAjustadas = useMemo(() => {
    if (!nfs || fatorNfsAjuste >= 1) return nfs;
    return nfs.map((n) => ({ ...n, frete_estimado: Number(n.frete_estimado || 0) * fatorNfsAjuste }));
  }, [nfs, fatorNfsAjuste]);

  // Tracking carregado (vai no snapshot mesmo desligado) x tracking considerado (tela, laudo, e-mail, Excel).
  const resumoTrackingCarregado = useMemo(() => {
    if (!nfsAjustadas) return null;
    if (snapshot?.tracking_resumo && fatorNfsAjuste >= 1) return snapshot.tracking_resumo;
    if (snapshot?.tracking_resumo) {
      // Snapshot: ajusta os estimados no resumo salvo pelo mesmo fator.
      const f = fatorNfsAjuste;
      const aj = (o) => (o ? { ...o, estimado: (o.estimado || 0) * f } : o);
      const tr = snapshot.tracking_resumo;
      return {
        ...tr,
        total: { ...tr.total, pendente: aj(tr.total.pendente), SEM_CTE: aj(tr.total.SEM_CTE), CTE_FORA_BASE: aj(tr.total.CTE_FORA_BASE), NFSE: aj(tr.total.NFSE) },
        porTransportadora: (tr.porTransportadora || []).map((t) => ({ ...t, pendente: aj(t.pendente) })),
      };
    }
    return resumirTracking(nfsAjustadas, trackingCanceladas);
  }, [nfsAjustadas, snapshot, trackingCanceladas, fatorNfsAjuste]);
  const nfsPendentesCarregadas = useMemo(() => (nfsAjustadas || []).filter((n) => SITUACOES_PENDENTES.has(n.situacao)), [nfsAjustadas]);
  const nfsNfseCarregadas = useMemo(() => (nfsAjustadas || []).filter((n) => n.situacao === 'NFSE'), [nfsAjustadas]);
  const resumoTracking = incluirTracking ? resumoTrackingCarregado : null;
  const nfsPendentes = incluirTracking ? nfsPendentesCarregadas : [];
  const nfsNfse = incluirTracking ? nfsNfseCarregadas : [];

  const canalPorCte = useMemo(() => (nfs ? construirCanalPorCte(nfs) : new Map()), [nfs]); // usa nfs raw (nao ajustado) pois so precisa do canal

  const porEmpresa = useMemo(() => {
    if (!itensAjustados) return [];
    const enriched = enriquecerCanalCtes(itensAjustados.filter((c) => c.provisao), canalPorCte);
    return resumirPorEmpresa(enriched, nfsPendentes, centrosAtivos, centrosCanal);
  }, [itensAjustados, nfsPendentes, centrosAtivos, canalPorCte, centrosCanal]);

  const porEmpresaInterco = useMemo(() => porEmpresa.filter((e) => e.grupo === 'intercompany'), [porEmpresa]);
  const porEmpresaB2c = useMemo(() => porEmpresa.filter((e) => e.grupo === 'b2c_b2b'), [porEmpresa]);
  // Canal com override do usuario (para display e export)
  const canalComOverride = (e) => { const ov = canalOverrides[`${e.empresa}|${e.canal}`]; return ov !== undefined ? ov : e.canal; };
  // Agrega B2C/B2B somente por canal; preserva CC e label de exibicao.
  const porCanalB2c = useMemo(() => {
    const mapa = new Map();
    for (const e of porEmpresaB2c) {
      const canal = canalComOverride(e);
      if (!mapa.has(canal)) mapa.set(canal, { canal, label: resolverLabelCanal(canal), cc: e.cc || '', qtd: 0, valor: 0, qtd_nf: 0, estimado_nf: 0 });
      const r = mapa.get(canal);
      r.qtd += e.qtd; r.valor += e.valor; r.qtd_nf += e.qtd_nf; r.estimado_nf += e.estimado_nf;
      if (!r.cc && e.cc) r.cc = e.cc;
    }
    return [...mapa.values()].sort((a, b) => b.valor - a.valor);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [porEmpresaB2c, canalOverrides]);

  // Meta de lancamento: no calculo usa todos os CT-es; na provisao salva parte da meta guardada e refaz a
  // conta na tela quando mudam meta/corte/janela (o que esta salvo no historico nao e' alterado).
  const itensMetaSalva = useMemo(() => (snapshot ? reconstruirItensMeta(snapshot.resumo?.meta, itens || []) : null), [snapshot, itens]);
  const metaSalvaTravada = Boolean(snapshot) && !itensMetaSalva;
  const corteEfetivo = corteMeta || (calculadaPara ? ultimoDiaCompetencia(calculadaPara) : '');
  const metaLancamento = useMemo(() => {
    if (!itens || !calculadaPara) return null;
    if (snapshot) {
      return recalcularMetaSalva(snapshot.resumo?.meta || null, itensMetaSalva, {
        corte: corteEfetivo, janela: janelaEntrada, meta: Number(metaPct) || 95,
      });
    }
    const m = calcularMetaLancamento(itens, calculadaPara, corteEfetivo, Number(metaPct) || 95);
    // Analise de entrada (picos + janela util): complementar, nao muda o resultado da meta.
    m.entrada = analisarEntradaCtes(itens, calculadaPara, corteEfetivo, janelaEntrada, Number(metaPct) || 95);
    return m;
  }, [itens, itensMetaSalva, calculadaPara, snapshot, corteEfetivo, metaPct, janelaEntrada]);

  // Ultimo snapshot da mesma competencia, para comparar com o recalculo.
  const ultimoSalvo = useMemo(() => (!snapshot && calculadaPara ? historico.find((h) => h.competencia === calculadaPara) : null), [historico, snapshot, calculadaPara]);

  const itensEnriquecidos = useMemo(() => (itensAjustados ? enriquecerCanalCtes(itensAjustados, canalPorCte) : null), [itensAjustados, canalPorCte]);

  const porCanal = useMemo(() => {
    if (!itensEnriquecidos) return [];
    const mapa = new Map();
    for (const c of itensEnriquecidos) {
      if (c.grupo_provisao !== 'b2c_b2b') continue;
      const canal = c.canal || 'B2C';
      if (!mapa.has(canal)) mapa.set(canal, { canal, geral: { qtd: 0, valor: 0 }, provisao: { qtd: 0, valor: 0 }, NAO_LANCADO: { qtd: 0, valor: 0 }, APOS_MES: { qtd: 0, valor: 0 } });
      const g = mapa.get(canal);
      const v = Number(c.valor_cte || 0);
      g.geral.qtd += 1; g.geral.valor += v;
      if (c.provisao) { g.provisao.qtd += 1; g.provisao.valor += v; }
      if (c.situacao === 'NAO_LANCADO') { g.NAO_LANCADO.qtd += 1; g.NAO_LANCADO.valor += v; }
      if (c.situacao === 'APOS_MES') { g.APOS_MES.qtd += 1; g.APOS_MES.valor += v; }
    }
    return [...mapa.values()].sort((a, b) => b.provisao.valor - a.provisao.valor);
  }, [itensEnriquecidos]);

  const lista = useMemo(() => {
    if (!itensEnriquecidos) return [];
    return itensEnriquecidos
      .filter((c) => (filtro === 'PROVISAO' ? c.provisao : filtro === 'TODOS' ? true : c.situacao === filtro))
      .filter((c) => !transportadora || (c.transportadora || '(sem nome)') === transportadora)
      .filter((c) => !filtroCanal || c.canal === filtroCanal)
      .sort((a, b) => String(a.data_emissao).localeCompare(String(b.data_emissao)));
  }, [itensEnriquecidos, filtro, transportadora, filtroCanal]);

  const listaNf = useMemo(() => {
    if (!nfs) return [];
    return nfs
      .filter((n) => (filtroNf === 'PENDENTE' ? SITUACOES_PENDENTES.has(n.situacao) : filtroNf === 'TODAS' ? true : n.situacao === filtroNf))
      .sort((a, b) => b.frete_estimado - a.frete_estimado);
  }, [nfs, filtroNf]);

  const salvar = async () => {
    if (!itens || !resumo || snapshot) return;
    const descricao = window.prompt(`Salvar a provisão de ${competenciaBr(calculadaPara)} no histórico. Descrição (opcional):`, 'Fechamento');
    if (descricao === null) return;
    setErro(''); setAviso('');
    try {
      const provisao = itens.filter((c) => c.provisao);
      const linhas = [
        ...provisao.map((c) => ({ tipo: 'CTE', dados: pegar(c, CAMPOS_CTE) })),
        ...nfsPendentesCarregadas.map((n) => ({ tipo: n.situacao === 'SEM_CTE' ? 'NF_SEM_CTE' : 'CTE_FORA_BASE', dados: pegar(n, CAMPOS_NF) })),
        ...nfsNfseCarregadas.map((n) => ({ tipo: 'NFSE', dados: pegar(n, CAMPOS_NF) })),
      ];
      const sessao = carregarSessao?.() || {};
      await salvarSnapshotProvisao({
        competencia: calculadaPara,
        descricao: descricao.trim() || null,
        resumo: { total: resumo.total, porTransportadora: resumo.porTransportadora, foraTomador, meta: metaLancamento, flagsCp },
        tracking_resumo: resumoTrackingCarregado || null,
        centros_custo: centros,
        qtd_provisao: resumo.total.provisao.qtd,
        valor_provisao: r2(resumo.total.provisao.valor),
        qtd_nf_sem_cte: resumoTrackingCarregado?.total.pendente.qtd || 0,
        valor_estimado_nf_sem_cte: r2(resumoTrackingCarregado?.total.pendente.estimado || 0),
        criado_por: sessao.usuario?.email || sessao.email || sessao.nome || null,
      }, linhas, setProgresso);
      setAviso(`Provisão de ${competenciaBr(calculadaPara)} salva no histórico (${num(linhas.length)} linhas).`);
      atualizarHistorico();
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setProgresso('');
    }
  };

  // Salva nova provisão a partir de um snapshot já aberto (reclassifica canais sem recarregar a base de CT-es).
  // Carrega tracking do mês do snapshot para derivar o sub-canal pelo mesmo pipeline do cálculo normal.
  const salvarReclassificada = async () => {
    if (!itens || !snapshot) return;
    const origem = `${competenciaBr(snapshot.competencia)} — ${snapshot.descricao || dataHoraBr(snapshot.criado_em)}`;
    const descricao = window.prompt(`Salvar nova provisão reclassificada a partir de "${origem}". Descrição:`, `Reclassificada — ${snapshot.descricao || competenciaBr(snapshot.competencia)}`);
    if (descricao === null) return;
    setErro(''); setAviso('');
    try {
      const provisao = itens.filter((c) => c.provisao);
      // Carrega tracking do mês para derivar sub-canal (mesmo pipeline do cálculo normal).
      setProgresso('Carregando tracking do mês para reclassificar canais...');
      const linhasTracking = await carregarTrackingCompetencia(snapshot.competencia, setProgresso);
      const { nfs: nfsTracking } = agruparNfsTracking(linhasTracking);
      const canalMapTracking = construirCanalPorCte(nfsTracking);
      // Busca canal_original da base como complemento (pode ter sub-canal gravado diretamente).
      const chaves = provisao.map((c) => c.chave_cte).filter(Boolean);
      const canalMapBase = chaves.length > 0 ? await buscarCanalOriginalNaBase(chaves, setProgresso) : new Map();
      // Aplica: canal_original da base tem prioridade; fallback = canal do tracking.
      const CANONICOS = new Set(['B2C', 'ATACADO', 'B2B', 'A DEFINIR', '']);
      const provisaoEnriquecida = provisao.map((c) => {
        const chave = String(c.chave_cte || '').replace(/\D/g, '');
        const fromBase = canalMapBase.get(chave) || '';
        const fromTracking = canalMapTracking.get(chave) || '';
        const subCanal = (!CANONICOS.has(fromBase.trim().toUpperCase()) ? fromBase : null)
          || (!CANONICOS.has(fromTracking.trim().toUpperCase()) ? fromTracking : null)
          || '';
        return subCanal ? { ...c, canal_original: subCanal } : c;
      });
      const linhas = [
        ...provisaoEnriquecida.map((c) => ({ tipo: 'CTE', dados: pegar(c, CAMPOS_CTE) })),
        ...nfsPendentesCarregadas.map((n) => ({ tipo: n.situacao === 'SEM_CTE' ? 'NF_SEM_CTE' : 'CTE_FORA_BASE', dados: pegar(n, CAMPOS_NF) })),
        ...nfsNfseCarregadas.map((n) => ({ tipo: 'NFSE', dados: pegar(n, CAMPOS_NF) })),
      ];
      const resumoSalvar = snapshot.resumo || {};
      const sessao = carregarSessao?.() || {};
      await salvarSnapshotProvisao({
        competencia: snapshot.competencia,
        descricao: descricao.trim() || null,
        resumo: { ...resumoSalvar, porTransportadora: resumirProvisao(provisaoEnriquecida).porTransportadora },
        tracking_resumo: resumoTrackingCarregado || snapshot.tracking_resumo || null,
        centros_custo: snapshot.centros_custo || centros,
        qtd_provisao: resumoSalvar.total?.provisao?.qtd ?? provisaoEnriquecida.length,
        valor_provisao: r2(resumoSalvar.total?.provisao?.valor ?? provisaoEnriquecida.reduce((s, c) => s + Number(c.valor_cte || 0), 0)),
        qtd_nf_sem_cte: resumoTrackingCarregado?.total.pendente.qtd || snapshot.qtd_nf_sem_cte || 0,
        valor_estimado_nf_sem_cte: r2(resumoTrackingCarregado?.total.pendente.estimado || snapshot.valor_estimado_nf_sem_cte || 0),
        criado_por: sessao.usuario?.email || sessao.email || sessao.nome || null,
      }, linhas, setProgresso);
      setAviso(`Nova provisão reclassificada de ${competenciaBr(snapshot.competencia)} salva no histórico (${num(linhas.length)} linhas).`);
      atualizarHistorico();
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setProgresso('');
    }
  };

  // Abas do Excel da provisao. comTodos = inclui a aba com todos os CT-es (fica de fora no anexo do e-mail).
  const montarAbasProvisao = (comTodos = true) => {
    const t = resumo.total;
    const comTracking = Boolean(resumoTracking);
    const blocos = [{
      titulo: 'Situação dos CT-es emitidos na competência',
      colunas: [{ titulo: 'Situação', largura: 46 }, { titulo: 'CT-es', largura: 14, tipo: 'inteiro' }, { titulo: '% dos CT-es', largura: 14, tipo: 'percentual' }, { titulo: 'Valor', largura: 20, tipo: 'moeda' }],
      linhas: [
        ['Emitidos na competência', t.geral.qtd, 100, t.geral.valor],
        ...Object.entries(SITUACOES_PROVISAO).map(([k, rot]) => [rot, t[k].qtd, pctDe(t[k].qtd, t.geral.qtd), t[k].valor]),
      ],
      totais: ['PROVISÃO (após o mês + não lançado)', t.provisao.qtd, pctDe(t.provisao.qtd, t.geral.qtd), t.provisao.valor],
    }];
    const colsInterco = [{ titulo: 'Empresa', tipo: 'centro' }, { titulo: 'CC', tipo: 'centro' }, { titulo: 'CT-es', tipo: 'inteiro' }, { titulo: 'Valor CTE', tipo: 'moeda' }];
    const intercoLinhas = porEmpresaInterco.map((e) => [e.empresa, e.cc || 'sem CC', e.qtd, e.valor]);
    blocos.push({
      titulo: 'Provisão Intercompany / Lotação — por empresa / CC',
      colunas: colsInterco, linhas: intercoLinhas,
      totais: ['Total Geral', '', somaCol(intercoLinhas, 2), somaCol(intercoLinhas, 3)],
    });
    const colsB2c = [{ titulo: 'Canal', tipo: 'centro' }, { titulo: 'CT-es', tipo: 'inteiro' }, { titulo: 'Valor CTE', tipo: 'moeda' },
      ...(comTracking ? [{ titulo: 'NFs sem CT-e', tipo: 'inteiro' }, { titulo: 'Frete estimado NFs', largura: 20, tipo: 'moeda' }, { titulo: 'Total a provisionar', largura: 20, tipo: 'moeda' }] : [])];
    const empLinhas = porCanalB2c.map((e) => [e.canal, e.qtd, e.valor, ...(comTracking ? [e.qtd_nf, e.estimado_nf, e.valor + e.estimado_nf] : [])]);
    blocos.push({
      titulo: 'Provisão B2C / B2B — por canal',
      colunas: colsB2c, linhas: empLinhas,
      totais: ['Total Geral', somaCol(empLinhas, 1), somaCol(empLinhas, 2), ...(comTracking ? [somaCol(empLinhas, 3), somaCol(empLinhas, 4), somaCol(empLinhas, 5)] : [])],
    });
    if (comTracking) {
      const tt = resumoTracking.total;
      blocos.push({
        titulo: 'Tracking do mês x CT-e',
        colunas: [{ titulo: 'Indicador' }, { titulo: 'NFs', tipo: 'inteiro' }, { titulo: '% das NFs', tipo: 'percentual' }, { titulo: 'Valor NF', tipo: 'moeda' }, { titulo: 'Frete estimado', tipo: 'moeda' }],
        linhas: [
          ['NFs no tracking (sem canceladas)', tt.geral.qtd, 100, tt.geral.valor_nf, ''],
          ...Object.entries(SITUACOES_TRACKING).map(([k, rot]) => [rot, tt[k].qtd, pctDe(tt[k].qtd, tt.geral.qtd), tt[k].valor_nf, k === 'COM_CTE' ? '' : tt[k].estimado]),
        ],
        totais: ['A provisionar (sem CT-e + fora da base)', tt.pendente.qtd, pctDe(tt.pendente.qtd, tt.geral.qtd), tt.pendente.valor_nf, tt.pendente.estimado],
      });
    }
    if (foraTomador?.qtd) {
      blocos.push({
        titulo: 'CT-es fora da provisão (EBAZAR / tomador fora do grupo)',
        colunas: [{ titulo: 'Tomador' }, { titulo: 'CT-es', tipo: 'inteiro' }, { titulo: 'Valor', tipo: 'moeda' }],
        linhas: foraTomador.porTomador.map((x) => [x.nome, x.qtd, x.valor]),
        totais: ['Total', foraTomador.qtd, foraTomador.valor],
      });
    }
    const transpLinhas = resumo.porTransportadora.map((x) => [x.nome, x.geral.qtd, x.geral.valor, x.NO_MES.qtd, x.APOS_MES.qtd, x.NAO_LANCADO.qtd, x.provisao.qtd, x.provisao.valor]);
    const colsTransp = [{ titulo: 'Transportadora', largura: 44 }, { titulo: 'Emitidos', tipo: 'inteiro', largura: 11 }, { titulo: 'Valor emitido', tipo: 'moeda', largura: 18 },
      { titulo: 'Lançado no mês', tipo: 'inteiro', largura: 12 }, { titulo: 'Após o mês', tipo: 'inteiro', largura: 11 },
      { titulo: 'Não lançado', tipo: 'inteiro', largura: 11 }, { titulo: 'CT-es provisão', tipo: 'inteiro', largura: 12 }, { titulo: 'Valor provisão', tipo: 'moeda', largura: 18 }];
    const provisao = (itensAjustados || itens || []).filter((c) => c.provisao);
    const linhasNfPend = linhasNf(nfsPendentes, centrosAtivos);
    const abas = [
      {
        nome: 'Resumo',
        titulo: `Provisão de CT-es — competência ${competenciaBr(calculadaPara)}`,
        informacoes: [
          `Gerado em ${new Date().toLocaleString('pt-BR')}${snapshot ? ` · provisão salva em ${dataHoraBr(snapshot.criado_em)}${snapshot.descricao ? ` (${snapshot.descricao})` : ''}` : ' · cálculo com os dados de hoje'}`,
          'Competência = data de emissão do CT-e. Provisão = CT-es lançados no SAP depois do mês + não lançados.',
          'Só CT-es com tomador do grupo (CPX, ITR, GP Pneus, GRIP, Cantu); EBAZAR fora (provisão e tracking).',
          ...(textoCp() ? [textoCp()] : []),
        ],
        blocos,
      },
      { nome: 'Por transportadora', colunas: colsTransp, linhas: transpLinhas, totais: linhaTotal(colsTransp, Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((i) => [i, somaCol(transpLinhas, i)]))) },
      (() => {
        const colsEmp = [
          { titulo: 'Empresa', tipo: 'centro', largura: 10 },
          { titulo: 'Canal', largura: 22 },
          { titulo: 'Centro de custo', largura: 18 },
          { titulo: 'CT-es provisão', tipo: 'inteiro', largura: 14 },
          { titulo: 'Valor CT-e', tipo: 'moeda', largura: 18 },
          ...(comTracking ? [{ titulo: 'NFs sem CT-e', tipo: 'inteiro', largura: 14 }, { titulo: 'Frete estimado NFs', tipo: 'moeda', largura: 20 }, { titulo: 'Total a provisionar', tipo: 'moeda', largura: 20 }] : []),
        ];
        const linhasEmp = porEmpresaB2c.map((e) => [
          e.empresa || '(sem empresa)',
          resolverLabelCanal(canalComOverride(e)),
          e.cc || '',
          e.qtd, e.valor,
          ...(comTracking ? [e.qtd_nf, e.estimado_nf, e.valor + e.estimado_nf] : []),
        ]);
        return { nome: 'B2C por empresa', colunas: colsEmp, linhas: linhasEmp, totais: linhaTotal(colsEmp, { 3: somaCol(linhasEmp, 3), 4: somaCol(linhasEmp, 4), ...(comTracking ? { 5: somaCol(linhasEmp, 5), 6: somaCol(linhasEmp, 6), 7: somaCol(linhasEmp, 7) } : {}) }) };
      })(),
      { nome: 'CT-es da provisão', colunas: COLS_CTE, linhas: linhasCte(provisao, centrosAtivos), totais: linhaTotal(COLS_CTE, { 2: `${num(provisao.length)} CT-es`, 7: t.provisao.valor }) },
    ];
    if (nfsPendentes.length) {
      abas.push({ nome: 'Tracking NF sem CT-e', colunas: COLS_NF, linhas: linhasNfPend, totais: linhaTotal(COLS_NF, { 2: `${num(nfsPendentes.length)} NFs`, 9: somaCol(linhasNfPend, 9), 12: somaCol(linhasNfPend, 12) }) });
    }
    if (comTodos && nfsNfse.length) abas.push({ nome: 'Tracking frete NFS-e', colunas: COLS_NF, linhas: linhasNf(nfsNfse, centrosAtivos) });
    if (comTodos && !snapshot) abas.push({ nome: 'Todos os CT-es', colunas: COLS_CTE, linhas: linhasCte(itens, centrosAtivos), simples: true });
    return abas;
  };

  const nomeExcelProvisao = () => `PROVISAO_CTES_${calculadaPara}${snapshot ? `_SALVA_${String(snapshot.criado_em).slice(0, 10)}` : ''}.xlsx`;

  const exportar = async () => {
    if (!itens || !resumo) return;
    setProgresso('Gerando Excel...');
    try {
      await exportarExcelMultiAbas({ nomeArquivo: nomeExcelProvisao(), abas: montarAbasProvisao(true) });
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setProgresso('');
    }
  };

  // Exporta exatamente o recorte da tabela (filtro de situacao, transportadora, canal), com chave e CNPJ.
  const exportarLista = async () => {
    if (!lista.length) return;
    setProgresso('Gerando Excel da lista...');
    try {
      const filtros = [SITUACOES_PROVISAO[filtro] || filtro, transportadora, filtroCanal].filter(Boolean).join(' · ');
      await exportarExcelMultiAbas({
        nomeArquivo: `PROVISAO_CTES_LISTA_${calculadaPara}_${String(transportadora || filtro || 'todos').replace(/[^A-Za-z0-9]+/g, '_').slice(0, 40)}.xlsx`,
        abas: [{
          nome: 'CT-es da lista',
          titulo: `CT-es da provisão — competência ${competenciaBr(calculadaPara)}`,
          informacoes: [`Recorte da tela: ${filtros || 'todos'}`, `Gerado em ${new Date().toLocaleString('pt-BR')}`],
          colunas: COLS_CTE,
          linhas: linhasCte(lista, centrosAtivos),
          totais: linhaTotal(COLS_CTE, { 2: `${num(lista.length)} CT-es`, 7: valorLista }),
        }],
      });
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setProgresso('');
    }
  };

  const dadosLaudo = () => ({
    competencia: calculadaPara,
    geradoEm: new Date().toLocaleString('pt-BR'),
    origem: snapshot ? `provisão salva em ${dataHoraBr(snapshot.criado_em)}${snapshot.descricao ? ` (${snapshot.descricao})` : ''}` : 'cálculo com os dados de hoje',
    total: resumo.total,
    porEmpresaInterco,
    porEmpresaB2c: porCanalB2c,
    porTransportadora: resumo.porTransportadora,
    tracking: resumoTracking,
    foraTomador,
    gruposCp: textoCp(),
    semImpostos,
    modoImpostos: semImpostos ? modoImpostos : undefined,
    pisPct: semImpostos && modoImpostos === 'matriz' ? pisPct : undefined,
    cofinsPct: semImpostos && modoImpostos === 'matriz' ? cofinsPct : undefined,
    deducaoFixaPct: semImpostos && modoImpostos === 'fixo' ? deducaoFixaPct : undefined,
  });

  const baixar = (conteudo, nome, tipo) => {
    const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
    const a = document.createElement('a');
    a.href = url; a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const importarCanaisRef = useRef(null);

  const exportarCanaisOverrides = async () => {
    const linhas = porEmpresaB2c.map((e) => [e.empresa, e.canal, canalComOverride(e)]);
    await exportarExcelMultiAbas({
      nomeArquivo: `canais-provisao-${calculadaPara || 'edicao'}.xlsx`,
      abas: [{ titulo: 'Canais', colunas: [{ titulo: 'Empresa', tipo: 'texto' }, { titulo: 'Canal original', tipo: 'texto' }, { titulo: 'Canal (usar)', tipo: 'texto' }], linhas }],
    });
  };

  const importarCanaisOverrides = async (file) => {
    if (!file) return;
    try {
      const { default: XS } = await import('xlsx-js-style');
      const buf = await file.arrayBuffer();
      const wb = XS.read(buf, { type: 'array' });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XS.utils.sheet_to_json(ws, { header: 1, defval: '' });
      const novo = { ...canalOverrides };
      for (let i = 1; i < rows.length; i++) {
        const [empresa, canalOriginal, canalUsar] = rows[i];
        if (empresa && canalOriginal !== undefined && canalUsar !== undefined) {
          novo[`${String(empresa).trim()}|${String(canalOriginal).trim()}`] = String(canalUsar).trim();
        }
      }
      setCanalOverrides(novo);
      guardarCanalOverrides(novo);
    } catch (e) {
      setErro(`Erro ao importar canais: ${e.message}`);
    }
  };

  const baixarLaudoHtml = () => {
    if (!resumo) return;
    baixar(gerarLaudoProvisaoHtml(dadosLaudo()), nomeLaudoProvisao(calculadaPara), 'text/html;charset=utf-8');
  };

  // Rascunho do Outlook (.eml): resumo no corpo; anexos = laudo HTML + Excel com os detalhes
  // (sem a aba "Todos os CT-es", que deixaria o e-mail pesado). So preencher os destinatarios.
  const baixarEmail = async () => {
    if (!resumo || !itens) return;
    setErro('');
    setProgresso('Montando e-mail com o laudo e o Excel...');
    try {
      const d = dadosLaudo();
      const excel = await exportarExcelMultiAbas({ abas: montarAbasProvisao(false), retornarBytes: true });
      const eml = montarEml({
        assunto: assuntoEmailProvisao(calculadaPara), corpoHtml: corpoEmailProvisao(d),
        anexoHtml: gerarLaudoProvisaoHtml(d), anexoNome: nomeLaudoProvisao(calculadaPara),
        anexosExtras: [{ nome: nomeExcelProvisao(), conteudo: excel }],
      });
      baixar(eml, `email-provisao-fretes-${calculadaPara}.eml`, 'message/rfc822');
      setAviso('E-mail baixado com o laudo (HTML) e o Excel anexos: abra o .eml no Outlook, coloque os destinatários e envie.');
    } catch (e) {
      setErro(e.message || String(e));
    } finally {
      setProgresso('');
    }
  };

  const baixarLaudoMeta = () => {
    if (!metaLancamento) return;
    const origem = snapshot ? `provisão salva em ${dataHoraBr(snapshot.criado_em)}` : 'cálculo com os dados de hoje';
    baixar(gerarLaudoMetaHtml(metaLancamento, { origem }), `laudo-meta-lancamento-cte-${calculadaPara}.html`, 'text/html;charset=utf-8');
  };

  const exportarLaudoTracking = async () => {
    if (!resumoTracking) return;
    const tt = resumoTracking.total;
    const transp = resumoTracking.porTransportadora.map((x) => [x.nome, x.geral.qtd, x.COM_CTE.qtd, x.SEM_CTE.qtd, x.CTE_FORA_BASE.qtd, pctDe(x.pendente.qtd, x.geral.qtd), x.pendente.valor_nf, Number(((x.pct_frete || 0) * 100).toFixed(2)), x.pendente.estimado]);
    const emp = porEmpresa.filter((e) => e.qtd_nf).map((e) => [e.empresa, canalComOverride(e), e.cc || 'sem CC', e.qtd_nf, e.estimado_nf]);
    const blocos = [{
      titulo: 'Indicadores',
      colunas: [{ titulo: 'Indicador', largura: 52 }, { titulo: 'NFs', tipo: 'inteiro', largura: 12 }, { titulo: '% das NFs', tipo: 'percentual', largura: 12 }, { titulo: 'Valor NF', tipo: 'moeda', largura: 20 }, { titulo: 'Frete estimado', tipo: 'moeda', largura: 18 }],
      linhas: [
        ['NFs no tracking (sem canceladas/devolvidas)', tt.geral.qtd, 100, tt.geral.valor_nf, ''],
        ['Com CT-e na base', tt.COM_CTE.qtd, pctDe(tt.COM_CTE.qtd, tt.geral.qtd), tt.COM_CTE.valor_nf, ''],
        ['Sem CT-e vinculado no tracking', tt.SEM_CTE.qtd, pctDe(tt.SEM_CTE.qtd, tt.geral.qtd), tt.SEM_CTE.valor_nf, tt.SEM_CTE.estimado],
        ['CT-e no tracking, mas fora da base (não veio da Sefaz)', tt.CTE_FORA_BASE.qtd, pctDe(tt.CTE_FORA_BASE.qtd, tt.geral.qtd), tt.CTE_FORA_BASE.valor_nf, tt.CTE_FORA_BASE.estimado],
        ['Frete por NFS-e (informativo, fora do total)', tt.NFSE?.qtd || 0, pctDe(tt.NFSE?.qtd || 0, tt.geral.qtd), tt.NFSE?.valor_nf || 0, tt.NFSE?.estimado || 0],
        ['Ainda não expedida (pedido criado/pago/NF emitida/em separação/separado; fora do total)', tt.NAO_EXPEDIDA?.qtd || 0, pctDe(tt.NAO_EXPEDIDA?.qtd || 0, tt.geral.qtd), tt.NAO_EXPEDIDA?.valor_nf || 0, ''],
        ['Cliente retira (Tipo NF = Retira; sem frete, fora do total)', tt.RETIRA?.qtd || 0, pctDe(tt.RETIRA?.qtd || 0, tt.geral.qtd), tt.RETIRA?.valor_nf || 0, ''],
        ['CT-e emitido após o mês (é da competência seguinte; informativo, fora do total)', tt.CTE_MES_SEGUINTE?.qtd || 0, pctDe(tt.CTE_MES_SEGUINTE?.qtd || 0, tt.geral.qtd), tt.CTE_MES_SEGUINTE?.valor_nf || 0, ''],
        ['Transportadora não cadastrada no SAP, sem documento (informativo, fora do total)', tt.SEM_TRANSPORTADORA?.qtd || 0, pctDe(tt.SEM_TRANSPORTADORA?.qtd || 0, tt.geral.qtd), tt.SEM_TRANSPORTADORA?.valor_nf || 0, ''],
      ],
      totais: ['TOTAL A VERIFICAR / PROVISIONAR', tt.pendente.qtd, pctDe(tt.pendente.qtd, tt.geral.qtd), tt.pendente.valor_nf, tt.pendente.estimado],
    }];
    if (emp.length) {
      blocos.push({ titulo: 'Por empresa / canal / centro de custo', colunas: [{ titulo: 'Empresa', tipo: 'centro' }, { titulo: 'Canal', tipo: 'centro' }, { titulo: 'CC', tipo: 'centro' }, { titulo: 'NFs sem CT-e', tipo: 'inteiro' }, { titulo: 'Frete estimado', tipo: 'moeda' }], linhas: emp, totais: ['Total Geral', '', '', somaCol(emp, 3), somaCol(emp, 4)] });
    }
    blocos.push({
      titulo: 'Top 15 transportadoras com NFs pendentes',
      colunas: [{ titulo: 'Transportadora' }, { titulo: 'NFs', tipo: 'inteiro' }, { titulo: 'Pendentes', tipo: 'inteiro' }, { titulo: '% pendente', tipo: 'percentual' }, { titulo: 'Frete estimado', tipo: 'moeda' }],
      linhas: transp.filter((x) => x[3] + x[4] > 0).slice(0, 15).map((x) => [x[0], x[1], x[3] + x[4], x[5], x[8]]),
    });
    const sem = nfsPendentes.filter((n) => n.situacao === 'SEM_CTE');
    const fora = nfsPendentes.filter((n) => n.situacao === 'CTE_FORA_BASE');
    const colsTransp = [{ titulo: 'Transportadora (tracking)', largura: 40 }, { titulo: 'NFs', tipo: 'inteiro', largura: 10 }, { titulo: 'Com CT-e', tipo: 'inteiro', largura: 10 }, { titulo: 'Sem CT-e', tipo: 'inteiro', largura: 10 },
      { titulo: 'Fora da base', tipo: 'inteiro', largura: 10 }, { titulo: '% pendente', tipo: 'percentual', largura: 11 }, { titulo: 'Valor NF pendente', tipo: 'moeda', largura: 18 },
      { titulo: '% frete usado', tipo: 'percentual', largura: 11 }, { titulo: 'Frete estimado', tipo: 'moeda', largura: 18 }];
    const abas = [
      {
        nome: 'Laudo',
        titulo: `Laudo — Tracking x CT-e · competência ${competenciaBr(calculadaPara)}`,
        informacoes: [
          `Gerado em ${new Date().toLocaleString('pt-BR')}${snapshot ? ` · a partir da provisão salva em ${dataHoraBr(snapshot.criado_em)}` : ''}`,
          ...(textoCp() ? [textoCp()] : []),
          `NFs canceladas/devolvidas desconsideradas: ${num(resumoTracking.canceladas || 0)}`,
          'NF = linha do tracking com data na competência, agrupada pela chave da NF.',
          '"Fora da base" = o tracking tem a chave do CT-e, mas o documento não está na base de CT-es (pode não ter vindo da Sefaz).',
          'Frete estimado = valor da NF x % frete real da transportadora no mês (CT-es da base / valor das NFs, cada CT-e uma vez); sem histórico, frete do tracking (até 30% da NF) ou % geral.',
          'CT-e do tracking emitido depois do mês é da competência seguinte: fica fora do total.',
          'NF com "Tipo NF" = Retira (cliente retira) não tem frete: fica fora do total.',
          'NF sem CT-e ainda não expedida (Status Pedido PEC, PGC, NFE, ESP ou SEP) não teve frete no mês: fica fora do total.',
          'NFS-e = tracking marca "Nota fiscal de servico": frete cobrado por nota de serviço, fica fora do total a provisionar.',
          '"Transportadora nao cadastrada no SAP" sem documento de frete fica fora do total (informativo).',
        ],
        blocos,
      },
      { nome: 'Por transportadora', colunas: colsTransp, linhas: transp, totais: linhaTotal(colsTransp, { 1: somaCol(transp, 1), 2: somaCol(transp, 2), 3: somaCol(transp, 3), 4: somaCol(transp, 4), 5: pctDe(tt.pendente.qtd, tt.geral.qtd), 6: somaCol(transp, 6), 8: somaCol(transp, 8) }) },
      { nome: 'NFs sem CT-e', colunas: COLS_NF, linhas: linhasNf(sem, centrosAtivos), totais: linhaTotal(COLS_NF, { 2: `${num(sem.length)} NFs`, 9: tt.SEM_CTE.valor_nf, 12: tt.SEM_CTE.estimado }) },
      { nome: 'CT-e fora da base', colunas: COLS_NF, linhas: linhasNf(fora, centrosAtivos), totais: linhaTotal(COLS_NF, { 2: `${num(fora.length)} NFs`, 9: tt.CTE_FORA_BASE.valor_nf, 12: tt.CTE_FORA_BASE.estimado }) },
      { nome: 'Frete por NFS-e', colunas: COLS_NF, linhas: linhasNf(nfsNfse, centrosAtivos), totais: linhaTotal(COLS_NF, { 2: `${num(nfsNfse.length)} NFs`, 9: tt.NFSE?.valor_nf || 0, 12: tt.NFSE?.estimado || 0 }) },
    ];
    try {
      await exportarExcelMultiAbas({ nomeArquivo: `LAUDO_TRACKING_NF_SEM_CTE_${calculadaPara}.xlsx`, abas });
    } catch (e) {
      setErro(e.message || String(e));
    }
  };

  const valorLista = lista.reduce((acc, c) => acc + Number(c.valor_cte || 0), 0);
  const cards = resumo ? [
    { id: 'TODOS', rotulo: 'Emitidos na competência', cor: '#1e3a8a', dado: resumo.total.geral },
    ...Object.entries(SITUACOES_PROVISAO).map(([id, rotulo]) => ({ id, rotulo, cor: CORES[id], dado: resumo.total[id] })),
    { id: 'PROVISAO', rotulo: 'Provisão (após o mês + não lançado)', cor: '#7c3aed', dado: resumo.total.provisao },
  ] : [];
  const cardsNf = resumoTracking ? [
    { id: 'TODAS', rotulo: 'NFs no tracking do mês', cor: '#1e3a8a', dado: resumoTracking.total.geral },
    ...Object.entries(SITUACOES_TRACKING).map(([id, rotulo]) => ({ id, rotulo, cor: CORES_TRACKING[id], dado: resumoTracking.total[id] || { qtd: 0, valor_nf: 0, estimado: 0 } })),
    { id: 'PENDENTE', rotulo: 'A provisionar (sem CT-e + fora da base)', cor: '#7c3aed', dado: resumoTracking.total.pendente },
  ] : [];
  const empresasConhecidas = [...new Set([...Object.keys(centros), ...porEmpresa.map((e) => e.empresa).filter((e) => e !== '(sem empresa)')])].sort();

  return (
    <div className="table-card" style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="panel-title audit-table-title" style={{ margin: 0 }}>Provisão de CT-es por competência</div>
        <button type="button" className="btn-secondary" onClick={() => setAberto((v) => !v)}>{aberto ? 'Recolher' : 'Abrir'}</button>
      </div>
      {aberto && (
        <>
          <p style={{ margin: '6px 0 10px', fontSize: 13, color: '#64748b' }}>
            Cruza os CT-es emitidos no mês (base de CT-es) com os lançamentos de CT-e do relatório SAP importado acima
            (CNPJ do emitente + número + série). Lançado = CT-e com partida própria no SAP; sem partida, é não lançado.
            Para ver o que foi lançado depois da virada, importe também o relatório SAP do mês seguinte. Só entram CT-es com tomador do grupo (CPX, ITR, GP Pneus, GRIP, Cantu); EBAZAR fica fora (CT-es e tracking). Empresa pelo CNPJ do tomador (Filiais dos Robôs) ou pela empresa do lançamento SAP.
          </p>
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 10 }}>
            <label className="field" style={{ width: 180 }}>Competência (emissão)
              <input type="month" value={competencia} onChange={(e) => setCompetencia(e.target.value)} />
            </label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
              <input type="checkbox" checked={soMesAtual} disabled={Boolean(progresso)} onChange={(e) => setSoMesAtual(e.target.checked)} />
              Só mês atual
            </label>
            {!soMesAtual && (
              <label className="field" style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, marginBottom: 0 }}>
                Meses anteriores
                <input type="number" min="1" max="24" value={mesesAtras} style={{ width: 55 }} disabled={Boolean(progresso)} onChange={(e) => setMesesAtras(Math.max(1, Math.min(24, parseInt(e.target.value) || 6)))} />
              </label>
            )}
            <button type="button" className="btn-primary" disabled={Boolean(progresso)} onClick={calcular}>{progresso ? 'Processando...' : (itens ? 'Gerar novamente' : 'Calcular provisão')}</button>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
              <input type="checkbox" checked={incluirTracking} disabled={Boolean(progresso)} onChange={(e) => alternarTracking(e.target.checked)} /> Considerar tracking no resultado (NFs sem CT-e)
            </label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
              <input type="checkbox" checked={semImpostos} onChange={(e) => setSemImpostos(e.target.checked)} /> Sem impostos
            </label>
            {semImpostos && (
              <select value={modoImpostos} style={{ fontSize: 13, padding: '2px 6px' }} onChange={(e) => setModoImpostos(e.target.value)}>
                <option value="matriz">Matriz ICMS + PIS/COFINS</option>
                <option value="fixo">Dedução fixa %</option>
              </select>
            )}
            {semImpostos && modoImpostos === 'matriz' && (
              <>
                <label className="field" style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, marginBottom: 0 }}>
                  PIS&nbsp;%
                  <input type="number" min="0" max="100" step="0.01" value={pisPct} style={{ width: 70 }} onChange={(e) => setPisPct(e.target.value)} />
                </label>
                <label className="field" style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, marginBottom: 0 }}>
                  COFINS&nbsp;%
                  <input type="number" min="0" max="100" step="0.01" value={cofinsPct} style={{ width: 70 }} onChange={(e) => setCofinsPct(e.target.value)} />
                </label>
              </>
            )}
            {semImpostos && modoImpostos === 'fixo' && (
              <label className="field" style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, marginBottom: 0 }}>
                Dedução&nbsp;%
                <input type="number" min="0" max="100" step="0.1" value={deducaoFixaPct} style={{ width: 70 }} onChange={(e) => setDeducaoFixaPct(e.target.value)} />
              </label>
            )}
            {itens && !snapshot && <button type="button" className="btn-secondary" disabled={Boolean(progresso)} onClick={salvar}>Salvar provisão (histórico)</button>}
            {itens && snapshot && <button type="button" className="btn-secondary" disabled={Boolean(progresso)} onClick={salvarReclassificada}>Salvar reclassificada (nova)</button>}
            {itens && <button type="button" className="btn-secondary" onClick={exportar}>Exportar (Excel)</button>}
            {resumoTracking && <button type="button" className="btn-secondary" onClick={exportarLaudoTracking}>Laudo tracking (Excel)</button>}
            {resumo && <button type="button" className="btn-secondary" onClick={baixarLaudoHtml}>Laudo (HTML)</button>}
            {resumo && <button type="button" className="btn-primary" onClick={baixarEmail}>E-mail pronto (.eml)</button>}
            <button type="button" className="btn-secondary" onClick={() => setEditarCc((v) => !v)}>Centros de custo</button>
          </div>

          {!snapshot && (
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', fontSize: 13, marginBottom: 10 }}>
              {Object.entries(GRUPOS_CP).map(([k, g]) => {
                const d = resumoCp?.[k];
                return (
                  <label key={k} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input
                      type="checkbox" checked={Boolean(flagsCp[k])} disabled={Boolean(progresso)}
                      onChange={(e) => { const v = e.target.checked; setFlagsCp((f) => ({ ...f, [k]: v })); setTransportadora(''); setFiltroCanal(''); setVisiveis(PAGINA); setVisiveisNf(PAGINA); }}
                    />
                    <span>
                      {g.flag}
                      {d && <span style={{ color: '#64748b' }}>{' '}({num(d.qtd)} CT-es na provisão · {dinheiro(d.valor)}{nfsTodas && incluirTracking ? ` + ${num(d.qtdNf)} NFs · ${dinheiro(d.estimado)}` : ''})</span>}
                    </span>
                  </label>
                );
              })}
              <button type="button" className="btn-secondary" onClick={() => setMostrarExclusoes((v) => !v)}>
                Transportadoras fora do relatório{exclusoes.length ? ` (${exclusoes.length})` : ''}
              </button>
            </div>
          )}

          {!snapshot && mostrarExclusoes && (
            <div className="hint-box compact" style={{ marginBottom: 10 }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>Transportadoras que não entram na provisão (ex.: CT-e de compra)</div>
              <div style={{ fontSize: 12, color: '#64748b', marginBottom: 8 }}>
                Digite o nome (ou parte dele, palavra inteira): "CLI" tira tudo que tem CLI no nome. Vale para CT-es e NFs do tracking; fica salvo neste navegador. Provisões já salvas no histórico não mudam.
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 8 }}>
                <input
                  value={novaExclusao} placeholder="Ex.: CLI"
                  onChange={(e) => setNovaExclusao(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') adicionarExclusao(); }}
                  style={{ width: 240 }}
                />
                <button type="button" className="btn-primary" onClick={adicionarExclusao}>Adicionar</button>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {!exclusoes.length && <span style={{ color: '#64748b', fontSize: 13 }}>Nenhuma transportadora excluída.</span>}
                {exclusoes.map((t) => (
                  <span key={t} style={{ background: '#fee2e2', borderRadius: 12, padding: '2px 10px', fontSize: 13 }}>
                    {t}{' '}
                    <button type="button" title="Remover" onClick={() => salvarExclusoes(exclusoes.filter((x) => x !== t))} style={{ border: 0, background: 'transparent', cursor: 'pointer', fontWeight: 700 }}>×</button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {editarCc && (
            <div className="hint-box compact" style={{ marginBottom: 10 }}>
              <div style={{ fontWeight: 700, marginBottom: 6 }}>Centro de custo por empresa (usado na provisão e nos relatórios)</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {empresasConhecidas.map((emp) => (
                  <label key={emp} className="field" style={{ width: 160 }}>{emp}
                    <input value={centros[emp] || ''} onChange={(e) => { const novo = { ...centros, [emp]: e.target.value.trim() }; setCentros(novo); guardarCentrosCusto(novo); }} />
                  </label>
                ))}
                <button type="button" className="btn-secondary" onClick={() => {
                  const emp = (window.prompt('Código da empresa (ex.: 1420):') || '').trim();
                  if (emp) { const novo = { ...centros, [emp]: centros[emp] || '' }; setCentros(novo); guardarCentrosCusto(novo); }
                }}>+ Empresa</button>
              </div>
            </div>
          )}

          {itens && (
            <details style={{ marginBottom: 10 }}>
              <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13 }}>Meta de lançamento (laudo separado)</summary>
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap', marginTop: 8 }}>
                <label className="field" style={{ width: 110 }}>Meta (%)
                  <input type="number" min="0" max="100" step="0.5" value={metaPct} disabled={metaSalvaTravada} onChange={(e) => setMetaPct(e.target.value)} />
                </label>
                <label className="field" style={{ width: 170 }}>Corte (CT-es na base até)
                  <input type="date" value={corteEfetivo} disabled={metaSalvaTravada} onChange={(e) => setCorteMeta(e.target.value)} />
                </label>
                <button type="button" className="btn-secondary" disabled={!metaLancamento} onClick={baixarLaudoMeta}>Laudo meta (HTML)</button>
                {metaLancamento && (
                  <span style={{ fontSize: 13 }}>
                    Disponíveis até {dataBr(metaLancamento.corte)}: <strong style={{ color: metaLancamento.atingiu ? '#15803d' : '#b91c1c' }}>{metaLancamento.pctMeta.toFixed(1)}%</strong> lançados no mês
                    {' '}· bruto {metaLancamento.pctBruto.toFixed(1)}% · {num(metaLancamento.chegaramDepois.qtd)} CT-es chegaram depois do corte
                  </span>
                )}
                {snapshot && metaLancamento && (
                  <span style={{ fontSize: 12, color: '#64748b' }}>
                    {metaSalvaTravada
                      ? 'Esta provisão salva não tem o detalhe por dia: use “Gerar novamente” para mudar meta, corte e janela.'
                      : 'Provisão salva: mudar aqui só refaz a conta na tela e no laudo; o salvo no histórico não muda.'}
                  </span>
                )}
                {snapshot && !metaLancamento && <span style={{ fontSize: 12, color: '#64748b' }}>Provisão salva antes da meta existir: use “Gerar novamente” para calcular.</span>}
              </div>
              {metaLancamento && (
                <EntradaCtesPainel entrada={metaLancamento.entrada} janela={janelaEntrada} setJanela={setJanelaEntrada} bloqueado={metaSalvaTravada} />
              )}
            </details>
          )}

          {(historico.length > 0 || avisoHistorico) && (
            <details style={{ marginBottom: 10 }} open={!itens}>
              <summary style={{ cursor: 'pointer', fontWeight: 700, fontSize: 13 }}>Histórico de provisões salvas ({num(historico.length)})</summary>
              {avisoHistorico && <div className="hint-box compact error-text">{avisoHistorico}</div>}
              {historico.length > 0 && (
                <div className="sim-analise-tabela-wrap" style={{ maxHeight: 240, overflow: 'auto', marginTop: 6 }}>
                  <table className="sim-analise-tabela">
                    <thead><tr><th>Competência</th><th>Salva em</th><th>Descrição</th><th>CT-es provisão</th><th>Valor provisão</th><th>NFs sem CT-e</th><th>Frete estimado NFs</th><th>Por</th><th /></tr></thead>
                    <tbody>
                      {historico.map((h) => (
                        <tr key={h.id} style={snapshot?.id === h.id ? { background: '#eff6ff' } : undefined}>
                          <td><strong>{competenciaBr(h.competencia)}</strong></td>
                          <td>{dataHoraBr(h.criado_em)}</td>
                          <td>{h.descricao || '-'}</td>
                          <td>{num(h.qtd_provisao)}</td>
                          <td><strong>{dinheiro(h.valor_provisao)}</strong></td>
                          <td>{num(h.qtd_nf_sem_cte)}</td>
                          <td>{dinheiro(h.valor_estimado_nf_sem_cte)}</td>
                          <td style={{ fontSize: 12 }}>{h.criado_por || '-'}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <button type="button" className="btn-secondary" style={{ padding: '2px 8px' }} disabled={Boolean(progresso)} onClick={() => abrirSnapshot(h.id)}>Abrir salva</button>{' '}
                            <button type="button" className="btn-secondary" style={{ padding: '2px 8px' }} onClick={() => excluirSnapshot(h)}>Excluir</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </details>
          )}

          {progresso && <div className="hint-box compact">{progresso}</div>}
          {erro && <div className="hint-box compact error-text">{erro}</div>}
          {aviso && <div className="hint-box compact">{aviso}</div>}
          {ctesAntInfo && !snapshot && (
            <div className="hint-box compact" style={{ background: '#fef9c3', color: '#713f12' }}>
              Inclui <strong>{num(ctesAntInfo.qtd)} CT-e(s) de meses anteriores</strong> sem lançamento SAP ({dinheiro(ctesAntInfo.valor)}) — arraste o filtro de data na tabela para identificá-los.
            </div>
          )}
          {snapshot && (
            <div className="hint-box compact" style={{ background: '#eff6ff' }}>
              Mostrando a provisão <strong>salva</strong> de {competenciaBr(snapshot.competencia)} em {dataHoraBr(snapshot.criado_em)}{snapshot.descricao ? ` (${snapshot.descricao})` : ''}.
              Só os CT-es que entraram na provisão ficaram guardados. Use “Gerar novamente” para recalcular com os dados de hoje.
            </div>
          )}
          {ultimoSalvo && resumo && (
            <div className="hint-box compact">
              Última provisão salva de {competenciaBr(ultimoSalvo.competencia)} ({dataHoraBr(ultimoSalvo.criado_em)}): {num(ultimoSalvo.qtd_provisao)} CT-es · {dinheiro(ultimoSalvo.valor_provisao)}.
              Recalculado agora: {num(resumo.total.provisao.qtd)} · {dinheiro(resumo.total.provisao.valor)}
              {' '}(<strong style={{ color: resumo.total.provisao.valor - ultimoSalvo.valor_provisao > 0 ? '#b91c1c' : '#15803d' }}>
                {resumo.total.provisao.qtd - ultimoSalvo.qtd_provisao >= 0 ? '+' : ''}{num(resumo.total.provisao.qtd - ultimoSalvo.qtd_provisao)} CT-es · {dinheiro(resumo.total.provisao.valor - ultimoSalvo.valor_provisao)}
              </strong>).
            </div>
          )}

          {resumo && foraTomador?.qtd > 0 && (
            <details className="hint-box compact" style={{ marginBottom: 8 }}>
              <summary style={{ cursor: 'pointer' }}>
                {num(foraTomador.qtd)} CT-e(s) · {dinheiro(foraTomador.valor)} ficaram fora da provisão: EBAZAR, CP Comercial, CPS LOG, tomador fora do grupo (só CPX, ITR, GP Pneus, GRIP e Cantu) ou vazio.
              </summary>
              <div style={{ marginTop: 6, fontSize: 12 }}>
                {foraTomador.porTomador.slice(0, 30).map((t) => <div key={t.nome}>{t.nome}: {num(t.qtd)} · {dinheiro(t.valor)}</div>)}
              </div>
            </details>
          )}
          {resumo && (
            <>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
                {cards.map((c) => (
                  <button key={c.id} type="button" style={cartao(filtro === c.id, c.cor)} onClick={() => { setFiltro(c.id); setVisiveis(PAGINA); }}>
                    <div style={{ fontSize: 12, opacity: 0.85 }}>{c.rotulo}</div>
                    <div style={{ fontSize: 22, fontWeight: 800, color: filtro === c.id ? '#fff' : c.cor }}>{num(c.dado.qtd)}</div>
                    <div style={{ fontSize: 12 }}>{dinheiro(c.dado.valor)}{resumo.total.geral.qtd ? ` · ${((c.dado.qtd / resumo.total.geral.qtd) * 100).toFixed(1)}%` : ''}</div>
                  </button>
                ))}
              </div>

              {porEmpresaInterco.length > 0 && (
                <>
                  <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Intercompany / Lotação</div>
                  <div className="sim-analise-tabela-wrap" style={{ maxHeight: 200, overflow: 'auto', marginBottom: 12 }}>
                    <table className="sim-analise-tabela">
                      <thead><tr><th>Empresa</th><th>CC</th><th>CT-es provisão</th><th>Valor CTE</th></tr></thead>
                      <tbody>
                        {porEmpresaInterco.map((e) => (
                          <tr key={`${e.empresa}|${e.canal}`}>
                            <td><strong>{e.empresa}</strong></td>
                            <td style={{ color: e.cc ? undefined : '#b91c1c' }}>{e.cc || 'sem CC'}</td>
                            <td>{num(e.qtd)}</td>
                            <td><strong>{dinheiro(e.valor)}</strong></td>
                          </tr>
                        ))}
                        <tr style={{ background: '#f1f5f9', fontWeight: 700 }}>
                          <td>Total</td><td />
                          <td>{num(porEmpresaInterco.reduce((a, e) => a + e.qtd, 0))}</td>
                          <td>{dinheiro(porEmpresaInterco.reduce((a, e) => a + e.valor, 0))}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </>
              )}
              {semImpostos && (
                <div className="hint-box compact" style={{ marginBottom: 8, background: '#fef9c3', border: '1px solid #fde047', color: '#713f12' }}>
                  {modoImpostos === 'fixo'
                    ? `Valores com dedução fixa de ${deducaoFixaPct}% sobre cada CT-e.`
                    : `Valores sem impostos: ICMS pela matriz UF origem × UF destino + PIS ${pisPct}% + COFINS ${cofinsPct}%. CT-es sem par na matriz ICMS usam apenas PIS e COFINS.`}
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4, flexWrap: 'wrap' }}>
                <div style={{ fontWeight: 700, fontSize: 13 }}>B2C / B2B — por canal</div>
                <button type="button" className="btn-secondary" style={{ padding: '2px 8px', fontSize: 12 }} onClick={exportarCanaisOverrides}>Exportar canais</button>
                <button type="button" className="btn-secondary" style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => importarCanaisRef.current?.click()}>Importar canais</button>
                <input ref={importarCanaisRef} type="file" accept=".xlsx" style={{ display: 'none' }} onChange={(ev) => { importarCanaisOverrides(ev.target.files?.[0]); ev.target.value = ''; }} />
              </div>
              <div className="sim-analise-tabela-wrap" style={{ marginBottom: 12 }}>
                <table className="sim-analise-tabela">
                  <thead><tr><th>Canal</th>{porCanalB2c.some((e) => e.cc) && <th>Centro de custo</th>}<th>CT-es provisão</th><th>Valor CTE</th>{resumoTracking && <><th>NFs sem CT-e</th><th>Frete estimado NFs</th></>}</tr></thead>
                  <tbody>
                    {porCanalB2c.map((e) => (
                      <tr key={e.canal}>
                        <td><strong>{e.label || e.canal}</strong></td>
                        {porCanalB2c.some((x) => x.cc) && <td style={{ color: e.cc ? undefined : '#b91c1c', fontSize: 12 }}>{e.cc || 'sem CC'}</td>}
                        <td>{num(e.qtd)}</td>
                        <td><strong>{dinheiro(e.valor)}</strong></td>
                        {resumoTracking && <><td>{num(e.qtd_nf)}</td><td>{dinheiro(e.estimado_nf)}</td></>}
                      </tr>
                    ))}
                    <tr style={{ background: '#f1f5f9', fontWeight: 700 }}>
                      <td>Total</td>
                      <td>{num(porCanalB2c.reduce((a, e) => a + e.qtd, 0))}</td>
                      <td>{dinheiro(porCanalB2c.reduce((a, e) => a + e.valor, 0))}</td>
                      {resumoTracking && <><td>{num(porCanalB2c.reduce((a, e) => a + e.qtd_nf, 0))}</td><td>{dinheiro(porCanalB2c.reduce((a, e) => a + e.estimado_nf, 0))}</td></>}
                    </tr>
                  </tbody>
                </table>
              </div>

              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Por transportadora (clique para filtrar os CT-es)</div>
              <div className="sim-analise-tabela-wrap" style={{ maxHeight: 300, overflow: 'auto', marginBottom: 12 }}>
                <table className="sim-analise-tabela">
                  <thead>
                    <tr><th>Transportadora</th><th>Emitidos</th><th>Lançado no mês</th><th>Após o mês</th><th>Não lançado</th><th>Provisão (valor)</th></tr>
                  </thead>
                  <tbody>
                    {resumo.porTransportadora.map((t) => (
                      <tr key={t.nome} style={transportadora === t.nome ? { background: '#eff6ff' } : undefined}>
                        <td><button type="button" className="btn-secondary" style={{ padding: '2px 8px' }} onClick={() => { setTransportadora(transportadora === t.nome ? '' : t.nome); setVisiveis(PAGINA); }}>{t.nome}</button></td>
                        <td>{num(t.geral.qtd)}</td>
                        <td>{num(t.NO_MES.qtd)}</td>
                        <td>{num(t.APOS_MES?.qtd)}</td>
                        <td style={{ color: t.NAO_LANCADO.qtd ? '#b91c1c' : undefined, fontWeight: t.NAO_LANCADO.qtd ? 700 : 400 }}>{num(t.NAO_LANCADO.qtd)}</td>
                        <td><strong>{dinheiro(t.provisao.valor)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {porCanal.length > 1 && (
                <>
                  <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>Por sub-canal B2C (clique para filtrar os CT-es)</div>
                  <div className="sim-analise-tabela-wrap" style={{ maxHeight: 220, overflow: 'auto', marginBottom: 12 }}>
                    <table className="sim-analise-tabela">
                      <thead>
                        <tr><th>Sub-canal</th><th>Emitidos</th><th>Após o mês</th><th>Não lançado</th><th>Provisão (qtd)</th><th>Provisão (valor)</th></tr>
                      </thead>
                      <tbody>
                        {porCanal.map((g) => (
                          <tr key={g.canal} style={filtroCanal === g.canal ? { background: '#fefce8' } : undefined}>
                            <td><button type="button" className="btn-secondary" style={{ padding: '2px 8px' }} onClick={() => { setFiltroCanal(filtroCanal === g.canal ? '' : g.canal); setVisiveis(PAGINA); }}>{g.canal}</button></td>
                            <td>{num(g.geral.qtd)}</td>
                            <td style={{ color: g.APOS_MES.qtd ? '#c2410c' : undefined }}>{num(g.APOS_MES.qtd)}</td>
                            <td style={{ color: g.NAO_LANCADO.qtd ? '#b91c1c' : undefined, fontWeight: g.NAO_LANCADO.qtd ? 700 : 400 }}>{num(g.NAO_LANCADO.qtd)}</td>
                            <td>{num(g.provisao.qtd)}</td>
                            <td><strong>{dinheiro(g.provisao.valor)}</strong></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                <span>{num(lista.length)} CT-e(s) · {dinheiro(valorLista)}{transportadora ? ` · ${transportadora}` : ''}{filtroCanal ? ` · ${filtroCanal}` : ''}</span>
                <button type="button" className="btn-secondary" style={{ padding: '2px 10px' }} disabled={!lista.length || Boolean(progresso)} onClick={exportarLista}>Baixar esta lista (Excel)</button>
              </div>
              <div className="sim-analise-tabela-wrap" style={{ maxHeight: 420, overflow: 'auto' }}>
                <table className="sim-analise-tabela">
                  <thead><tr><th>CT-e</th><th>Transportadora</th><th>Empresa</th><th>Emissão</th><th>Valor CT-e</th><th>Situação</th><th>Data lançamento</th><th>Lançamento contábil</th></tr></thead>
                  <tbody>
                    {!lista.length && <tr><td colSpan={8}>{snapshot && !SITUACOES_SALVAS.has(filtro) ? 'A provisão salva guarda só os CT-es que entraram na provisão. Gere novamente para ver este recorte.' : 'Nenhum CT-e nesse recorte.'}</td></tr>}
                    {lista.slice(0, visiveis).map((c) => (
                      <tr key={c.id || c.chave_cte}>
                        <td style={{ fontSize: 12 }}>{numeroSerie(c)}</td>
                        <td>{c.transportadora}</td>
                        <td style={{ fontSize: 12 }}>{c.empresa || '-'}</td>
                        <td>{dataBr(c.data_emissao)}</td>
                        <td>{dinheiro(c.valor_cte)}</td>
                        <td style={{ color: CORES[c.situacao], fontWeight: 700 }}>{SITUACOES_PROVISAO[c.situacao] || 'Lançado após o mês'}{c.estornado ? ' (estornado)' : ''}</td>
                        <td>{dataBr(c.data_lancamento)}</td>
                        <td style={{ fontSize: 12 }}>{c.lancamento_contabil || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {lista.length > visiveis && (
                <button type="button" className="btn-secondary" style={{ marginTop: 8 }} onClick={() => setVisiveis((v) => v + PAGINA)}>Mostrar mais</button>
              )}
            </>
          )}

          {resumoTracking && (
            <>
              <div style={{ fontWeight: 700, fontSize: 14, margin: '18px 0 6px' }}>Tracking do mês x CT-e — NFs sem CT-e vinculado</div>
              <p style={{ margin: '0 0 8px', fontSize: 12, color: '#64748b' }}>
                NFs do tracking com data em {competenciaBr(calculadaPara)} (sem canceladas/devolvidas: {num(resumoTracking.canceladas)}). “Fora da base” = o tracking tem a chave do CT-e,
                mas o documento não está na base (pode não ter vindo da Sefaz). Frete estimado pelo % frete real da transportadora (CT-es da base / valor das NFs); sem histórico, frete do tracking ou % geral. CT-e emitido no mês seguinte fica fora. NFS-e = frete por nota de serviço, fora do total.
              </p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
                {cardsNf.map((c) => (
                  <button key={c.id} type="button" style={cartao(filtroNf === c.id, c.cor)} onClick={() => { setFiltroNf(c.id); setVisiveisNf(PAGINA); }}>
                    <div style={{ fontSize: 12, opacity: 0.85 }}>{c.rotulo}</div>
                    <div style={{ fontSize: 22, fontWeight: 800, color: filtroNf === c.id ? '#fff' : c.cor }}>{num(c.dado.qtd)}</div>
                    <div style={{ fontSize: 12 }}>
                      NF {dinheiro(c.dado.valor_nf)}{resumoTracking.total.geral.qtd ? ` · ${((c.dado.qtd / resumoTracking.total.geral.qtd) * 100).toFixed(1)}%` : ''}
                      {c.dado.estimado ? <div>frete est. {dinheiro(c.dado.estimado)}</div> : null}
                    </div>
                  </button>
                ))}
              </div>
              <div className="sim-analise-tabela-wrap" style={{ maxHeight: 260, overflow: 'auto', marginBottom: 12 }}>
                <table className="sim-analise-tabela">
                  <thead><tr><th>Transportadora (tracking)</th><th>NFs</th><th>Com CT-e</th><th>Sem CT-e</th><th>Fora da base</th><th>% pendente</th><th>% frete</th><th>Frete estimado</th></tr></thead>
                  <tbody>
                    {resumoTracking.porTransportadora.slice(0, 300).map((t) => (
                      <tr key={t.nome}>
                        <td>{t.nome}</td>
                        <td>{num(t.geral.qtd)}</td>
                        <td>{num(t.COM_CTE.qtd)}</td>
                        <td style={{ color: t.SEM_CTE.qtd ? '#b91c1c' : undefined, fontWeight: t.SEM_CTE.qtd ? 700 : 400 }}>{num(t.SEM_CTE.qtd)}</td>
                        <td style={{ color: t.CTE_FORA_BASE.qtd ? '#c2410c' : undefined }}>{num(t.CTE_FORA_BASE.qtd)}</td>
                        <td>{t.geral.qtd ? `${((t.pendente.qtd / t.geral.qtd) * 100).toFixed(1)}%` : '-'}</td>
                        <td>{((t.pct_frete || 0) * 100).toFixed(2)}%</td>
                        <td><strong>{dinheiro(t.pendente.estimado)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>{num(listaNf.length)} NF(s)</div>
              <div className="sim-analise-tabela-wrap" style={{ maxHeight: 420, overflow: 'auto' }}>
                <table className="sim-analise-tabela">
                  <thead><tr><th>NF</th><th>Data</th><th>Transportadora</th><th>Empresa</th><th>Destino</th><th>Valor NF</th><th>Situação</th><th>CT-e no tracking</th><th>Frete estimado</th></tr></thead>
                  <tbody>
                    {!listaNf.length && <tr><td colSpan={9}>{snapshot && filtroNf !== 'PENDENTE' && filtroNf !== 'SEM_CTE' && filtroNf !== 'CTE_FORA_BASE' ? 'A provisão salva guarda só as NFs sem CT-e. Gere novamente para ver este recorte.' : 'Nenhuma NF nesse recorte.'}</td></tr>}
                    {listaNf.slice(0, visiveisNf).map((n) => (
                      <tr key={n.chave_nfe || `${n.nota_fiscal}|${n.transportadora}`}>
                        <td style={{ fontSize: 12 }} title={n.chave_nfe}>{n.nota_fiscal || n.chave_nfe}</td>
                        <td>{dataBr(n.data)}</td>
                        <td>{n.transportadora}</td>
                        <td style={{ fontSize: 12 }}>{n.empresa || '-'}</td>
                        <td style={{ fontSize: 12 }}>{n.destino}</td>
                        <td>{dinheiro(n.valor_nf)}</td>
                        <td style={{ color: CORES_TRACKING[n.situacao], fontWeight: 700 }}>{SITUACOES_TRACKING[n.situacao]}</td>
                        <td style={{ fontSize: 11 }}>{(n.chaves_cte || []).join(' / ') || n.cte_numero || '-'}</td>
                        <td>{n.frete_estimado ? dinheiro(n.frete_estimado) : '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {listaNf.length > visiveisNf && (
                <button type="button" className="btn-secondary" style={{ marginTop: 8 }} onClick={() => setVisiveisNf((v) => v + PAGINA)}>Mostrar mais</button>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

// Entrada dos CT-es na base por dia: picos e janela util antes do corte (nao altera a meta).
const COR_FAIXA = { NO_PRAZO: '#1e3a8a', TARDIA: '#d97706', APOS: '#c2410c' };
const NOME_FAIXA = { NO_PRAZO: 'Entrou no prazo', TARDIA: 'Entrada tardia', APOS: 'Após o corte' };
function EntradaCtesPainel({ entrada: e, janela, setJanela, bloqueado }) {
  const [verTabela, setVerTabela] = useState(false);
  if (!e) {
    return <div style={{ fontSize: 12, color: '#64748b', marginTop: 8 }}>Provisão salva antes da análise de entrada existir: use “Gerar novamente” para ver os picos de entrada.</div>;
  }
  const max = Math.max(1, ...e.dias.map((d) => d.qtd));
  const f = e.faixas;
  const cardF = (k, extra) => (
    <div style={{ minWidth: 170, padding: '8px 12px', border: '1px solid #e2e8f0', borderLeft: `4px solid ${COR_FAIXA[k]}`, borderRadius: 8, background: '#fff' }}>
      <div style={{ fontSize: 12, color: '#64748b' }}>{NOME_FAIXA[k]}{extra}</div>
      <div style={{ fontSize: 18, fontWeight: 800 }}>{num(f[k].qtd)}</div>
      <div style={{ fontSize: 12, color: '#475569' }}>{dinheiro(f[k].valor)} · {num(f[k].lancadosNoMes)} lançados no mês</div>
    </div>
  );
  return (
    <div style={{ marginTop: 12, borderTop: '1px dashed #cbd5e1', paddingTop: 10 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 13 }}>Entrada dos CT-es na base</strong>
        <label className="field" style={{ width: 190 }}>Janela útil p/ lançar (dias)
          <input type="number" min="0" max="15" step="1" value={janela} disabled={bloqueado} onChange={(ev) => setJanela(ev.target.value)} />
        </label>
        <span style={{ fontSize: 12, color: '#64748b' }}>
          No prazo = entrou até {dataBr(e.limitePrazo)} · tardia = entrou nos últimos {e.janela} dia(s) até {dataBr(e.corte)}. Não muda a meta oficial.
        </span>
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 8 }}>
        {cardF('NO_PRAZO', ` (até ${dataBr(e.limitePrazo)})`)}
        {cardF('TARDIA', ` (últimos ${e.janela} dia(s))`)}
        {cardF('APOS', '')}
        <div style={{ minWidth: 190, padding: '8px 12px', border: `1px solid ${e.atingiuComJanela ? '#15803d' : '#b91c1c'}`, borderRadius: 8, background: e.atingiuComJanela ? '#f0fdf4' : '#fef2f2' }}>
          <div style={{ fontSize: 12, color: '#64748b' }}>Resultado com janela (só quem teve tempo útil)</div>
          <div style={{ fontSize: 18, fontWeight: 800, color: e.atingiuComJanela ? '#15803d' : '#b91c1c' }}>{e.pctComJanela.toFixed(1)}%</div>
          <div style={{ fontSize: 12, color: '#475569' }}>{num(e.lancadosComJanela)} de {num(e.baseComJanela)} lançados no mês</div>
        </div>
      </div>
      {e.dias.length > 0 && (
        <>
          <div style={{ display: 'flex', gap: 14, fontSize: 12, color: '#475569', margin: '10px 0 4px', flexWrap: 'wrap' }}>
            {Object.keys(COR_FAIXA).map((k) => (
              <span key={k}><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: COR_FAIXA[k], marginRight: 4 }} />{NOME_FAIXA[k]}</span>
            ))}
            <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: '#15803d', marginRight: 4 }} />Parte já lançada no mês</span>
            <span>▲ pico (≥ 2× a mediana de {num(Math.round(e.mediana))}/dia)</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <div style={{ display: 'inline-flex', alignItems: 'flex-end', gap: 2, height: 150, padding: '14px 0 0', borderBottom: '1px solid #cbd5e1' }}>
              {e.dias.map((d) => {
                const h = Math.max(2, (d.qtd / max) * 120);
                const hl = d.qtd ? (d.lancadosNoMes / d.qtd) * h : 0;
                const dica = `${dataBr(d.dia)} · ${NOME_FAIXA[d.faixa]}\n${num(d.qtd)} CT-es (${dinheiro(d.valor)})\n${num(d.lancadosNoMes)} lançados no mês\n${num(d.emitidos7dAntes)} emitidos > 7 dias antes${d.atrasoMedio != null ? `\natraso médio emissão→entrada: ${d.atrasoMedio.toFixed(1)} dias` : ''}`;
                return (
                  <div key={d.dia} title={dica} style={{ width: 22, display: 'flex', flexDirection: 'column', alignItems: 'center', cursor: 'default' }}>
                    {d.pico && <span style={{ fontSize: 10, color: '#0f172a', lineHeight: 1 }}>▲</span>}
                    <div style={{ width: 16, height: h, borderRadius: '4px 4px 0 0', background: COR_FAIXA[d.faixa], display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', overflow: 'hidden' }}>
                      <div style={{ height: hl, background: '#15803d', borderTop: hl && hl < h ? '2px solid #fff' : 'none' }} />
                    </div>
                  </div>
                );
              })}
            </div>
            <div style={{ display: 'flex', gap: 2 }}>
              {e.dias.map((d) => <div key={d.dia} style={{ width: 22, flex: '0 0 22px', fontSize: 9, color: '#64748b', textAlign: 'center' }}>{d.dia.slice(8, 10)}/{d.dia.slice(5, 7)}</div>)}
            </div>
          </div>
          {e.picos.length > 0 && (
            <div style={{ fontSize: 12, marginTop: 6 }}>
              <strong>Picos:</strong>{' '}
              {e.picos.slice(0, 6).map((d) => `${dataBr(d.dia)} (${num(d.qtd)} CT-es${d.emitidos7dAntes ? `, ${num(d.emitidos7dAntes)} emitidos >7 dias antes` : ''})`).join(' · ')}
            </div>
          )}
          <button type="button" className="btn-secondary" style={{ marginTop: 6 }} onClick={() => setVerTabela(!verTabela)}>{verTabela ? 'Ocultar tabela' : 'Ver tabela por dia'}</button>
          {verTabela && (
            <table style={{ marginTop: 6, fontSize: 12 }}>
              <thead><tr><th>Entrada</th><th>Faixa</th><th>CT-es</th><th>Valor</th><th>Lançados no mês</th><th>Emitidos &gt;7d antes</th><th>Atraso médio (dias)</th></tr></thead>
              <tbody>
                {e.dias.map((d) => (
                  <tr key={d.dia} style={d.pico ? { background: '#fef3c7', fontWeight: 600 } : undefined}>
                    <td>{dataBr(d.dia)}{d.pico ? ' ▲' : ''}</td><td>{NOME_FAIXA[d.faixa]}</td><td>{num(d.qtd)}</td><td>{dinheiro(d.valor)}</td>
                    <td>{num(d.lancadosNoMes)}</td><td>{num(d.emitidos7dAntes)}</td><td>{d.atrasoMedio == null ? '-' : d.atrasoMedio.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}
