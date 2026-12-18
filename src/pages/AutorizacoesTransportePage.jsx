import { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { carregarSessao } from '../utils/authLocal';
import FilaOperacaoLotacao from '../components/FilaOperacaoLotacao';
import {
  analisarFrete,
  buscarCanalPorCte,
  completarVinculosPendentes,
  decidirAutorizacao,
  desativarAutorizacao,
  formatarPct,
  salvarChaveNfe,
  fonteAutorizacao,
  importarAprovacoesPlanilha,
  lancarSaldoAntecipado,
  listarAutorizacoes,
  transferirParaTransporte,
} from '../services/transporteAutorizacoesService';

const dinheiro = (valor) => Number(valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataHora = (valor) => (valor ? new Date(valor).toLocaleString('pt-BR') : '-');
const diasEntreDatas = (inicio, fim) => {
  const a = new Date(inicio).getTime();
  const b = new Date(fim).getTime();
  return Number.isFinite(a) && Number.isFinite(b) && b >= a ? (b - a) / 86400000 : null;
};
const diasTexto = (valor) => (valor == null ? '-' : `${valor.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} dia(s)`);
// Numero e serie da NF extraidos da chave (44 digitos): posicoes 23-25 = serie,
// 26-34 = numero. Vai numa coluna propria, em negrito vermelho, pra leitura rapida.
function NfSerieDestaque({ chave }) {
  const digitos = String(chave || '').replace(/\D/g, '');
  if (digitos.length !== 44) return <>-</>;
  const serie = String(Number(digitos.slice(22, 25)));
  const numero = String(Number(digitos.slice(25, 34)));
  return <strong style={{ color: '#b91c1c', fontSize: 13, whiteSpace: 'nowrap' }}>{numero} / Série {serie}</strong>;
}

const rotulo = (canal) => ({ B2C: 'B2C', SUPRIMENTOS: 'Suprimentos', LOTACAO: 'Lotação' }[canal] || 'Atacado');

// Um modulo por canal (B2C / Atacado / Lotacao): cada gestor so ve a fila do seu.
export default function AutorizacoesTransportePage({ canal = 'B2C' }) {
  const sessao = carregarSessao();
  const usuarioNome = sessao?.nome || sessao?.email || '';
  // So a gestao pode remover uma autorizacao ja liberada — quem aprova (B2C/Atacado)
  // decide uma vez e nao pode mais desfazer depois.
  const ehGestao = sessao?.perfil === 'GESTAO';
  const [aba, setAba] = useState('fila');
  const [itens, setItens] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [edicao, setEdicao] = useState({});
  const [processando, setProcessando] = useState('');
  const [marcados, setMarcados] = useState([]);
  const [justificativaMassa, setJustificativaMassa] = useState('');
  const [canaisReais, setCanaisReais] = useState(new Map());
  const [destinoTransferencia, setDestinoTransferencia] = useState('');
  // Aviso de validacao ao lado do botao da linha (a mensagem geral fica la no topo, fora da vista).
  const [avisoLinha, setAvisoLinha] = useState({ id: '', texto: '' });
  const [filtroFonte, setFiltroFonte] = useState('');
  const [filtroTransp, setFiltroTransp] = useState('');
  const [filtroChamado, setFiltroChamado] = useState('');
  const [filtroBusca, setFiltroBusca] = useState('');
  const [importando, setImportando] = useState('');
  const arquivoRef = useRef(null);
  const [form, setForm] = useState({ chave: '', pedido: '', valor: '', observacao: '' });
  // Lotacao: questionamentos "informar DIST" e excedentes antigos da Auditoria Lotacao entram na mesma fila.
  const [totalFilaOperacao, setTotalFilaOperacao] = useState(0);
  // Forca remonte do FilaOperacaoLotacao quando o botao Atualizar e clicado na pagina externa.
  const [filaLotacaoKey, setFilaLotacaoKey] = useState(0);

  // Recarrega a fila e, de quebra, busca no tracking o pedido (Marketplace) e a
  // chave da NF que faltarem nos itens — quem autoriza precisa ver isso.
  const carregar = async (avisar = false) => {
    setCarregando(true);
    setErro('');
    try {
      let lista = await listarAutorizacoes({ canal });
      const preenchidos = await completarVinculosPendentes(lista.filter((item) => item.status === 'PENDENTE'));
      if (preenchidos) lista = await listarAutorizacoes({ canal });
      // Aprovacao de Gestao fica no estado da gestao: continua valendo na auditoria, mas nao aparece aqui.
      setItens(canal === 'SUPRIMENTOS' ? lista : lista.filter((item) => fonteAutorizacao(item) !== 'GESTAO'));
      setCanaisReais(await buscarCanalPorCte(lista.filter((item) => item.status === 'PENDENTE').map((item) => item.chave_cte)));
      if (avisar) setMensagem(preenchidos ? `${preenchidos} item(ns) atualizado(s) com pedido/chave da NF.` : 'Fila atualizada — nada novo pra completar.');
      if (canal === 'LOTACAO') setFilaLotacaoKey((k) => k + 1);
    } catch (error) {
      setErro(error.message || String(error));
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => { carregar(); }, [canal]);

  const pendentes = useMemo(() => itens.filter((item) => item.status === 'PENDENTE'), [itens]);
  const transportadorasFila = useMemo(
    () => [...new Set(pendentes.map((item) => item.transportadora).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [pendentes],
  );
  // Filtros da fila: transportadora, chamado AMD e busca livre (pedido, chaves, NF, cidades).
  const pendentesFiltrados = useMemo(() => {
    const chamado = filtroChamado.trim().toLowerCase();
    const busca = filtroBusca.trim().toLowerCase();
    return pendentes.filter((item) => {
      if (filtroTransp && item.transportadora !== filtroTransp) return false;
      if (chamado && !String(item.protocolo_amd || '').toLowerCase().includes(chamado)) return false;
      if (busca) {
        const texto = [item.numero_pedido, item.chave_cte, item.chave_nfe, item.cidade_origem, item.cidade_destino, item.transportadora, item.observacao_auditoria]
          .map((v) => String(v || '').toLowerCase()).join(' ');
        if (!texto.includes(busca)) return false;
      }
      return true;
    });
  }, [pendentes, filtroTransp, filtroChamado, filtroBusca]);
  const decididas = useMemo(() => itens.filter((item) => item.status !== 'PENDENTE'), [itens]);
  const totalAutorizado = decididas.filter((item) => item.status === 'AUTORIZADA').reduce((acc, item) => acc + Number(item.valor_autorizado || 0), 0);
  const laudoHistorico = useMemo(() => {
    const comPrazo = decididas.map((item) => ({ item, dias: diasEntreDatas(item.enviado_em, item.decidido_em) })).filter((x) => x.dias != null);
    const aprovadas = comPrazo.filter((x) => x.item.status === 'AUTORIZADA');
    const media = (lista) => (lista.length ? lista.reduce((s, x) => s + x.dias, 0) / lista.length : null);
    const ordenados = aprovadas.map((x) => x.dias).sort((a, b) => a - b);
    const meio = Math.floor(ordenados.length / 2);
    const mediana = ordenados.length ? (ordenados.length % 2 ? ordenados[meio] : (ordenados[meio - 1] + ordenados[meio]) / 2) : null;
    return {
      aprovadas: aprovadas.length,
      recusadas: decididas.filter((item) => item.status === 'RECUSADA').length,
      mediaAprovacao: media(aprovadas), medianaAprovacao: mediana,
      maiorEspera: aprovadas.length ? Math.max(...aprovadas.map((x) => x.dias)) : null,
      mediaDecisao: media(comPrazo), semPrazo: decididas.length - comPrazo.length,
    };
  }, [decididas]);

  const exportarLaudoHistorico = () => {
    const fonteLabel = { IMPORTADO: 'Importado (planilha atacado)', GESTAO: 'Aprovacao de Gestao', LANCADO: 'Lancado pelo gestor', AUDITORIA: 'Fila da auditoria' };
    const detalhe = decididas.map((item) => ({
      Status: item.status, Fonte: fonteLabel[fonteAutorizacao(item)] || fonteAutorizacao(item),
      'Enviado em': dataHora(item.enviado_em), 'Decidido em': dataHora(item.decidido_em),
      'Tempo para decisao (dias)': diasEntreDatas(item.enviado_em, item.decidido_em) == null ? '' : Number(diasEntreDatas(item.enviado_em, item.decidido_em).toFixed(2)),
      Pedido: item.numero_pedido || '', 'Chave CT-e': item.chave_cte || '', 'Chave NF': item.chave_nfe || '',
      Transportadora: item.transportadora || '', 'Valor autorizado': Number(item.valor_autorizado || 0),
      Solicitante: item.enviado_por || '', 'Decidido por': item.decidido_por || '', Justificativa: item.observacao_gestor || '',
    }));
    const resumo = [
      { Indicador: 'Aprovacoes com prazo calculavel', Valor: laudoHistorico.aprovadas },
      { Indicador: 'Tempo medio para aprovar (dias corridos)', Valor: laudoHistorico.mediaAprovacao == null ? '' : Number(laudoHistorico.mediaAprovacao.toFixed(2)) },
      { Indicador: 'Mediana para aprovar (dias corridos)', Valor: laudoHistorico.medianaAprovacao == null ? '' : Number(laudoHistorico.medianaAprovacao.toFixed(2)) },
      { Indicador: 'Maior espera para aprovar (dias corridos)', Valor: laudoHistorico.maiorEspera == null ? '' : Number(laudoHistorico.maiorEspera.toFixed(2)) },
      { Indicador: 'Tempo medio para qualquer decisao (dias corridos)', Valor: laudoHistorico.mediaDecisao == null ? '' : Number(laudoHistorico.mediaDecisao.toFixed(2)) },
      { Indicador: 'Recusadas', Valor: laudoHistorico.recusadas },
      { Indicador: 'Registros sem datas suficientes', Valor: laudoHistorico.semPrazo },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(resumo), 'Resumo do laudo');
    const ws = XLSX.utils.json_to_sheet(detalhe);
    ws['!cols'] = [14, 25, 20, 20, 24, 16, 48, 48, 28, 18, 22, 22, 60].map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, 'Historico completo');
    XLSX.writeFile(wb, `laudo-tempo-aprovacao-${canal.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const campo = (id, chave, padrao) => edicao[id]?.[chave] ?? padrao;
  const editar = (id, chave, valor) => setEdicao((prev) => ({ ...prev, [id]: { ...prev[id], [chave]: valor } }));

  const decidir = async (item, autorizar) => {
    const valorAutorizado = Number(String(campo(item.id, 'valor', item.valor_divergente)).replace(',', '.')) || 0;
    if (autorizar && !(valorAutorizado > 0)) { setMensagem('Informe um valor autorizado maior que zero.'); return; }
    // Sem contexto nao da pra autorizar nem recusar: justificativa obrigatoria.
    if (!String(campo(item.id, 'obs', '')).trim()) { setMensagem('Informe a justificativa (obrigatoria) para autorizar ou recusar.'); return; }
    setProcessando(item.id);
    setMensagem('');
    try {
      await decidirAutorizacao({
        id: item.id, autorizar, valorAutorizado, observacao: campo(item.id, 'obs', ''), usuarioNome, item,
      });
      setMensagem(autorizar
        ? `Autorizado ${dinheiro(valorAutorizado)} — na proxima reauditoria da fatura a divergencia desse CT-e sai.${item.protocolo_amd ? ` Chamado ${item.protocolo_amd} assumido por voce: corrija a tabela na Central de Solicitacoes.` : ''}`
        : 'Solicitacao recusada.');
      await carregar();
    } catch (error) {
      setMensagem(error.message || String(error));
    } finally {
      setProcessando('');
    }
  };

  // Suprimentos -> transporte (B2C/Atacado): vale pra um item (justificativa da linha)
  // ou pra todos os marcados (justificativa em massa).
  const transferir = async (alvo, motivo, destinoEscolhido = destinoTransferencia, idLinha = '') => {
    const avisar = (texto) => {
      setMensagem(texto);
      setAvisoLinha({ id: idLinha, texto });
    };
    setAvisoLinha({ id: '', texto: '' });
    if (!alvo.length) { avisar('Marque ao menos um CT-e.'); return; }
    if (!destinoEscolhido) { avisar('Escolha o destino da transferencia (B2C ou Atacado).'); return; }
    if (!String(motivo).trim()) { avisar('Informe a justificativa (obrigatoria) para transferir.'); return; }
    if (!window.confirm(`Transferir ${alvo.length} CT-e(s) para o transporte ${destinoEscolhido === 'B2C' ? 'B2C' : 'Atacado'}?`)) return;
    setProcessando('transferir');
    setMensagem('');
    try {
      const res = await transferirParaTransporte(alvo, { destino: destinoEscolhido, motivo, usuarioNome });
      setMensagem(`${res.transferidos} CT-e(s) transferido(s) para a fila do transporte ${res.destino === 'B2C' ? 'B2C' : 'Atacado'}.`);
      setMarcados([]);
      setJustificativaMassa('');
      await carregar();
    } catch (error) {
      setMensagem(error.message || String(error));
      setAvisoLinha({ id: idLinha, texto: error.message || String(error) });
    } finally {
      setProcessando('');
    }
  };

  const marcadosVisiveis = pendentesFiltrados.filter((item) => marcados.includes(item.id));
  const todosMarcados = pendentesFiltrados.length > 0 && pendentesFiltrados.every((item) => marcados.includes(item.id));
  const alternarMarcado = (id) => setMarcados((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  // Marca/desmarca so o que esta visivel (respeita os filtros).
  const alternarTodos = () => {
    const ids = pendentesFiltrados.map((item) => item.id);
    setMarcados((prev) => (todosMarcados ? prev.filter((id) => !ids.includes(id)) : [...new Set([...prev, ...ids])]));
  };

  // Decide varios de uma vez com a mesma justificativa. O valor autorizado de
  // cada item continua sendo o do campo da linha (padrao: o adicional).
  const decidirEmMassa = async (autorizar) => {
    const alvo = marcadosVisiveis;
    if (!alvo.length) { setMensagem('Marque ao menos um CT-e.'); return; }
    if (!justificativaMassa.trim()) { setMensagem('Informe a justificativa em massa (obrigatoria).'); return; }
    if (!window.confirm(`${autorizar ? 'Autorizar' : 'Recusar'} ${alvo.length} CT-e(s) com a mesma justificativa?`)) return;
    setProcessando('massa');
    setMensagem('');
    let ok = 0;
    const falhas = [];
    for (const item of alvo) {
      const valorAutorizado = Number(String(campo(item.id, 'valor', item.valor_divergente)).replace(',', '.')) || 0;
      if (autorizar && !(valorAutorizado > 0)) { falhas.push(`${item.chave_cte?.slice(25, 34) || item.id}: valor zerado`); continue; }
      try {
        await decidirAutorizacao({ id: item.id, autorizar, valorAutorizado, observacao: justificativaMassa.trim(), usuarioNome, item });
        ok += 1;
      } catch (error) {
        falhas.push(`${item.chave_cte?.slice(25, 34) || item.id}: ${error.message || error}`);
      }
    }
    setMensagem(`${autorizar ? 'Autorizados' : 'Recusados'} ${ok} de ${alvo.length} CT-e(s).${falhas.length ? ` Falharam: ${falhas.slice(0, 5).join(' | ')}` : ''}`);
    setMarcados([]);
    setJustificativaMassa('');
    setProcessando('');
    await carregar();
  };

  const lancar = async () => {
    setProcessando('lancar');
    setMensagem('');
    try {
      const chave = form.chave.replace(/\D/g, '');
      const resultado = await lancarSaldoAntecipado({
        canal,
        chaveCte: chave.length === 44 && chave.slice(20, 22) === '57' ? chave : '',
        chaveNfe: chave.length === 44 && chave.slice(20, 22) !== '57' ? chave : '',
        numeroPedido: form.pedido,
        valor: Number(String(form.valor).replace(',', '.')),
        observacao: form.observacao,
        usuarioNome,
      });
      setForm({ chave: '', pedido: '', valor: '', observacao: '' });
      setMensagem(resultado.vinculadoCte
        ? `Saldo lancado e vinculado ao CT-e ${resultado.chaveCte}${resultado.pedido ? ` (pedido ${resultado.pedido})` : ''}.`
        : 'Saldo lancado, mas nao achei o CT-e dessa chave na base ainda — vai valer quando a NF for vinculada ao CT-e.');
      await carregar();
    } catch (error) {
      setMensagem(error.message || String(error));
    } finally {
      setProcessando('');
    }
  };

  const importarPlanilha = async (evento) => {
    const arquivo = evento.target.files?.[0];
    evento.target.value = '';
    if (!arquivo) return;
    setErro(''); setMensagem(''); setImportando('Lendo planilha...');
    try {
      const wb = XLSX.read(await arquivo.arrayBuffer(), { type: 'array' });
      const linhas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '', raw: false });
      const r = await importarAprovacoesPlanilha(linhas, { canal, usuarioNome, onProgress: (feito, total) => setImportando('Importando ' + feito + ' de ' + total + '...') });
      const partes = [r.importadas + ' importada(s)'];
      if (r.atualizadas) partes.push(r.atualizadas + ' da fila decidida(s)');
      if (r.jaExistiam) partes.push(r.jaExistiam + ' ja existiam');
      if (r.foraDoCanal) partes.push(r.foraDoCanal + ' de outro canal');
      if (r.pendentes) partes.push(r.pendentes + ' sem decisao');
      if (r.semVinculo.length) partes.push(r.semVinculo.length + ' sem CT-e/NF na base (' + r.semVinculo.slice(0, 5).join('; ') + (r.semVinculo.length > 5 ? '...' : '') + ')');
      if (r.erros.length) partes.push(r.erros.length + ' com erro (' + r.erros.slice(0, 2).join('; ') + ')');
      setMensagem('Importacao: ' + partes.join(', ') + '.');
      await carregar();
    } catch (error) {
      setErro('Falha ao importar: ' + (error.message || error));
    } finally {
      setImportando('');
    }
  };

  const informarChaveNfe = async (item) => {
    const chave = String(campo(item.id, 'chaveNfe', '')).replace(/\D/g, '');
    if (chave.length !== 44) { setMensagem('A chave da NF precisa ter 44 digitos.'); return; }
    setProcessando('nfe-' + item.id);
    try { await salvarChaveNfe(item, chave); setMensagem('Chave da NF salva.'); await carregar(); } catch (error) { setMensagem(error.message || String(error)); } finally { setProcessando(''); }
  };

  const remover = async (item) => {
    if (!ehGestao) return;
    if (!window.confirm('Remover esta autorizacao? O saldo deixa de valer na auditoria.')) return;
    try { await desativarAutorizacao(item.id); await carregar(); } catch (error) { setMensagem(error.message || String(error)); }
  };

  return (
    <div className="page-shell">
      <div className="page-header">
        <h1>Autorizacoes de transporte — {rotulo(canal)}</h1>
        <p>
          {canal === 'LOTACAO'
            ? 'Fila unica da Operacao Lotacao: pedidos da Auditoria para informar a viagem (DIST) do CT-e e excedentes do saldo da viagem (Robo Auditor e Auditoria Lotacao).'
            : 'Fila de CT-es com divergencia enviados pela auditoria e lancamento antecipado de saldo autorizado (chave do CT-e ou da nota).'}
          O valor autorizado soma ao calculado na auditoria e tira a divergencia — o motor de calculo nao muda.
        </p>
      </div>
      <div className="tabs-row">
        {[['fila', `Fila (${canal === 'LOTACAO' ? totalFilaOperacao : pendentes.length})`], ['lancar', 'Lancar saldo autorizado'], ['historico', `Historico (${decididas.length})`]].map(([id, label]) => (
          <button key={id} className={`toggle-btn ${aba === id ? 'active' : ''}`} onClick={() => setAba(id)}>{label}</button>
        ))}
        <input ref={arquivoRef} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={importarPlanilha} />
        <button className="btn-secondary" onClick={() => arquivoRef.current?.click()} disabled={Boolean(importando)} title="Importa a planilha de aprovacoes (custos-aprovado): NF, OP, Custo, Status...">{importando || '⬆ Importar aprovacoes (planilha)'}</button>
        <button className="btn-secondary" onClick={() => carregar(true)} disabled={carregando} title="Recarrega a fila e busca o pedido e a chave da NF que faltarem">{carregando ? 'Atualizando...' : '↻ Atualizar e buscar pedido/NF'}</button>
      </div>
      <div className="summary-strip audit-summary-grid">
        <div className="summary-card audit-kpi" style={{ borderLeft: '4px solid #9b1111' }}><span>Aguardando decisao</span><strong>{canal === 'LOTACAO' ? totalFilaOperacao : pendentes.length}</strong></div>
        <div className="summary-card audit-kpi" style={{ borderLeft: '4px solid #14733b' }}><span>Total autorizado</span><strong>{dinheiro(totalAutorizado)}</strong></div>
      </div>
      {erro && <div className="hint-box compact error-text">{erro}</div>}
      {mensagem && <div className="hint-box compact">{mensagem}</div>}

      {aba === 'fila' && canal === 'LOTACAO' && <FilaOperacaoLotacao key={filaLotacaoKey} usuario={sessao} onTotal={setTotalFilaOperacao} />}

      {aba === 'fila' && canal !== 'LOTACAO' && (
        <div className="table-card">
          {pendentes.length > 0 && (
            <div className="audit-action-bar" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              <select value={filtroTransp} onChange={(e) => setFiltroTransp(e.target.value)} title="Filtrar por transportadora">
                <option value="">Todas as transportadoras</option>
                {transportadorasFila.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
              </select>
              <input style={{ width: 160 }} value={filtroChamado} onChange={(e) => setFiltroChamado(e.target.value)} placeholder="Chamado AMD (ex.: AMD-942114)" />
              <input style={{ flex: '1 1 240px' }} value={filtroBusca} onChange={(e) => setFiltroBusca(e.target.value)} placeholder="Buscar pedido, chave CT-e/NF, cidade..." />
              {(filtroTransp || filtroChamado || filtroBusca) && (
                <button className="btn-secondary" onClick={() => { setFiltroTransp(''); setFiltroChamado(''); setFiltroBusca(''); }}>Limpar filtros</button>
              )}
              <span style={{ fontSize: 12 }}>{pendentesFiltrados.length} de {pendentes.length} na tela</span>
            </div>
          )}
          {pendentes.length > 0 && (
            <div className="audit-action-bar" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span>{marcadosVisiveis.length} de {pendentesFiltrados.length} marcado(s)</span>
              <input style={{ flex: '1 1 320px' }} value={justificativaMassa} onChange={(e) => setJustificativaMassa(e.target.value)} placeholder="Justificativa em massa (obrigatoria) — vale para todos os marcados" />
              <button className="btn-primary" disabled={processando === 'massa' || !marcadosVisiveis.length} onClick={() => decidirEmMassa(true)}>Autorizar marcados</button>
              <button className="btn-secondary" disabled={processando === 'massa' || !marcadosVisiveis.length} onClick={() => decidirEmMassa(false)}>Recusar marcados</button>
              {canal === 'SUPRIMENTOS' && (
                <>
                  <select value={destinoTransferencia} onChange={(e) => setDestinoTransferencia(e.target.value)} title="Destino da transferencia">
                    <option value="">Transferir para...</option>
                    <option value="B2C">Transporte B2C</option>
                    <option value="ATACADO">Transporte Atacado</option>
                  </select>
                  <button className="btn-secondary" disabled={processando === 'transferir' || !marcadosVisiveis.length} onClick={() => transferir(marcadosVisiveis, justificativaMassa)} title="Nao e de Suprimentos: passa os marcados para a fila do transporte">Transferir para transporte</button>
                </>
              )}
            </div>
          )}
          <div className="sim-analise-tabela-wrap">
          <table className="sim-analise-tabela">
            <thead><tr><th><input type="checkbox" checked={todosMarcados} onChange={alternarTodos} title="Marcar todos" /></th><th>Pedido</th><th>Canal</th><th>Solicitante (auditor)</th>{canal === 'SUPRIMENTOS' && <th>Chamado AMD</th>}<th>Chave CT-e</th><th>Chave NF</th><th>NF / Série</th><th>Origem → Destino</th><th>Transportadora</th><th>Valor NF</th><th>Valor CT-e</th><th>Frete atual (AMD)</th><th>% NF atual</th><th>Adicional</th><th>Frete c/ adicional</th><th>% NF c/ adicional</th><th>Obs. auditoria</th><th>Valor autorizado</th><th>Justificativa *</th><th /></tr></thead>
            <tbody>
              {pendentesFiltrados.map((item) => (
                <tr key={item.id}>
                  <td><input type="checkbox" checked={marcados.includes(item.id)} onChange={() => alternarMarcado(item.id)} /></td>
                  <td>{item.numero_pedido || '-'}</td>
                  <td><strong>{canaisReais.get(String(item.chave_cte || '').replace(/\D/g, '')) || (item.canal === 'SUPRIMENTOS' ? '-' : rotulo(item.canal))}</strong></td><td>{item.enviado_por || '-'}{item.enviado_em ? <small style={{ display: 'block' }}>{new Date(item.enviado_em).toLocaleDateString('pt-BR')}</small> : null}</td>
                  {canal === 'SUPRIMENTOS' && <td>{item.protocolo_amd || '-'}<br /><small>{item.tipo_ajuste || ''}</small>{(item.anexos || []).map((a) => <div key={a.path}><a href={a.url} target="_blank" rel="noreferrer" style={{ fontSize: 11 }}>📎 {a.nome}</a></div>)}</td>}
                  <td style={{ fontSize: 11 }}>{item.chave_cte || '-'}</td>
                  <td style={{ fontSize: 11 }}>{item.chave_nfe || (
                    <div style={{ display: 'flex', gap: 4, minWidth: 190 }}>
                      <input style={{ width: 150, fontSize: 11 }} placeholder="Chave NF (44 dig.)" value={campo(item.id, 'chaveNfe', '')} onChange={(e) => editar(item.id, 'chaveNfe', e.target.value.replace(/\D/g, '').slice(0, 44))} />
                      <button className="btn-secondary" disabled={processando === 'nfe-' + item.id} onClick={() => informarChaveNfe(item)}>Salvar</button>
                    </div>
                  )}</td>
                  <td><NfSerieDestaque chave={item.chave_nfe} /></td>
                  <td>{item.cidade_origem || '-'} → {item.cidade_destino || '-'}</td>
                  <td>{item.transportadora || '-'}</td>
                  <td>{Number(item.valor_nf) > 0 ? dinheiro(item.valor_nf) : '-'}</td>
                  <td>{dinheiro(item.valor_cte)}</td>
                  <td>{dinheiro(item.valor_calculado)}</td>
                  <td>{formatarPct(analisarFrete(item).pctAtual)}</td>
                  <td><strong style={{ color: '#9b1111' }}>{dinheiro(item.valor_divergente)}</strong></td>
                  <td>{dinheiro(analisarFrete(item).freteComAdicional)}</td>
                  <td><strong>{formatarPct(analisarFrete(item).pctComAdicional)}</strong></td>
                  <td>{item.observacao_auditoria || '-'}</td>
                  <td><input style={{ width: 90 }} value={campo(item.id, 'valor', String(item.valor_divergente ?? ''))} onChange={(e) => editar(item.id, 'valor', e.target.value)} /></td>
                  <td><input value={campo(item.id, 'obs', '')} onChange={(e) => editar(item.id, 'obs', e.target.value)} placeholder="Justificativa (obrigatoria)" /></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button className="btn-primary" disabled={processando === item.id} onClick={() => decidir(item, true)}>Autorizar</button>{' '}
                    <button className="btn-secondary" disabled={processando === item.id} onClick={() => decidir(item, false)}>Recusar</button>
                    {canal === 'SUPRIMENTOS' && (
                      <>
                        {' '}
                        <select value={campo(item.id, 'destino', destinoTransferencia)} onChange={(e) => editar(item.id, 'destino', e.target.value)} title="Destino da transferencia">
                          <option value="">Destino...</option>
                          <option value="B2C">Transporte B2C</option>
                          <option value="ATACADO">Transporte Atacado</option>
                        </select>
                        {' '}
                        <button className="btn-secondary" disabled={processando === 'transferir'} onClick={() => transferir([item], campo(item.id, 'obs', ''), campo(item.id, 'destino', destinoTransferencia), item.id)} title="Nao e de Suprimentos: escolha o destino e preencha a justificativa da linha">Transferir p/ transporte</button>
                      </>
                    )}
                    {avisoLinha.id === item.id && avisoLinha.texto ? <div style={{ color: '#9b1111', fontSize: 12, marginTop: 4, whiteSpace: 'normal', maxWidth: 260 }}>{avisoLinha.texto}</div> : null}
                  </td>
                </tr>
              ))}
              {!pendentesFiltrados.length && <tr><td colSpan={20}>{carregando ? 'Carregando...' : pendentes.length ? 'Nenhum CT-e com esses filtros.' : 'Nenhum CT-e aguardando decisao.'}</td></tr>}
            </tbody>
          </table>
        </div></div>
      )}

      {aba === 'lancar' && (
        <div className="hint-box">
          <p style={{ marginTop: 0 }}>Informe a chave (CT-e ou nota fiscal, 44 digitos) <strong>ou</strong> o numero do pedido, e o valor que voce autorizou. O sistema ja procura o CT-e na base e vincula. Se a auditoria ainda nao rodou, o CT-e nem precisa vir pra fila.</p>
          <div className="form-grid three">
            <label className="field">Chave do CT-e ou da NF<input value={form.chave} onChange={(e) => setForm((f) => ({ ...f, chave: e.target.value }))} placeholder="44 digitos" /></label>
            <label className="field">Numero do pedido<input value={form.pedido} onChange={(e) => setForm((f) => ({ ...f, pedido: e.target.value }))} placeholder="Ex.: 7031847" /></label>
            <label className="field">Valor autorizado (R$)<input value={form.valor} onChange={(e) => setForm((f) => ({ ...f, valor: e.target.value }))} placeholder="150,00" /></label>
            <label className="field">Observacao<input value={form.observacao} onChange={(e) => setForm((f) => ({ ...f, observacao: e.target.value }))} /></label>
          </div>
          <button className="btn-primary" disabled={processando === 'lancar'} onClick={lancar}>Lancar saldo autorizado</button>
        </div>
      )}

      {aba === 'historico' && (
        <div className="table-card">
          <div className="summary-strip audit-summary-grid" style={{ marginBottom: 8 }}>
            <div className="summary-card audit-kpi" style={{ borderLeft: '4px solid #14733b' }}><span>Tempo medio para aprovar</span><strong>{diasTexto(laudoHistorico.mediaAprovacao)}</strong><small>{laudoHistorico.aprovadas} aprovacao(oes) com datas validas</small></div>
            <div className="summary-card audit-kpi" style={{ borderLeft: '4px solid #2563eb' }}><span>Mediana para aprovar</span><strong>{diasTexto(laudoHistorico.medianaAprovacao)}</strong><small>menos sensivel a casos extremos</small></div>
            <div className="summary-card audit-kpi" style={{ borderLeft: '4px solid #ea580c' }}><span>Maior espera</span><strong>{diasTexto(laudoHistorico.maiorEspera)}</strong><small>entre as aprovacoes</small></div>
            <div className="summary-card audit-kpi" style={{ borderLeft: '4px solid #64748b' }}><span>Tempo medio ate decidir</span><strong>{diasTexto(laudoHistorico.mediaDecisao)}</strong><small>aprovadas e recusadas</small></div>
          </div>
          <div style={{ padding: '8px 0' }}>
            <select value={filtroFonte} onChange={(e) => setFiltroFonte(e.target.value)}>
              <option value="">Todas as fontes</option>
              <option value="IMPORTADO">Importado (planilha atacado)</option>
              <option value="LANCADO">Lancado pelo gestor</option>
              <option value="AUDITORIA">Fila da auditoria</option>
            </select>
            {' '}<button className="btn-secondary" onClick={exportarLaudoHistorico}>↓ Exportar laudo historico</button>
          </div>
          <div className="sim-analise-tabela-wrap">
          <table className="sim-analise-tabela">
            <thead><tr><th>Enviado em</th><th>Decidido em</th><th>Tempo</th><th>Fonte</th><th>Status</th><th>Pedido</th><th>Chave CT-e</th><th>Chave NF</th><th>NF / Série</th><th>Valor autorizado</th><th>Observacao</th><th>Por</th><th /></tr></thead>
            <tbody>
              {decididas.filter((item) => !filtroFonte || fonteAutorizacao(item) === filtroFonte).map((item) => (
                <tr key={item.id}>
                  <td>{dataHora(item.enviado_em)}</td>
                  <td>{dataHora(item.decidido_em)}</td>
                  <td><strong>{diasTexto(diasEntreDatas(item.enviado_em, item.decidido_em))}</strong></td>
                  <td>{{ IMPORTADO: 'Importado (planilha atacado)', GESTAO: 'Aprovacao de Gestao', LANCADO: 'Lancado pelo gestor', AUDITORIA: 'Fila da auditoria' }[fonteAutorizacao(item)]}</td>
                  <td>{item.status}</td>
                  <td>{item.numero_pedido || '-'}</td>
                  <td style={{ fontSize: 11 }}>{item.chave_cte || '-'}</td>
                  <td style={{ fontSize: 11 }}>{item.chave_nfe || '-'}</td>
                  <td><NfSerieDestaque chave={item.chave_nfe} /></td>
                  <td>{dinheiro(item.valor_autorizado)}</td>
                  <td>{item.observacao_gestor || '-'}</td>
                  <td>{item.decidido_por || '-'}</td>
                  <td>{ehGestao && item.status === 'AUTORIZADA' && <button className="btn-secondary" onClick={() => remover(item)}>Remover</button>}</td>
                </tr>
              ))}
              {!decididas.length && <tr><td colSpan={13}>Nada decidido ainda.</td></tr>}
            </tbody>
          </table>
        </div></div>
      )}
    </div>
  );
}
