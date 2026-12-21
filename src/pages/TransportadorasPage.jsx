import ReformaTransportadoraSection, { GeneralidadeCbsIbs } from '../components/reforma/ReformaTransportadoraSection';
import { ehGrupoReforma } from '../utils/reformaTributaria.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { opcoesTaxasVerum, VERUM_VERSAO_SEM_TAXA_PADRAO, excessoVerum, resolverGrupoVerum } from '../utils/verumTaxas';
import { analisarCoberturaOrigem, baixarModelo, buildImportPayload, exportarInconsistenciasExcel, exportarSecao, gerarArquivosVerum, parseFileToRows } from '../utils/importacao';
import AmdProcessingOverlay from '../components/AmdProcessingOverlay';
import ModalChamadoAmdTabela from '../components/ModalChamadoAmdTabela';
import { carregarVinculosTransportadoras, criarMapaVinculosTransportadoras, aplicarVinculoTransportadora, salvarVinculosTransportadoras, removerVinculoTransportadora, buscarNomesCteSimilares } from '../services/vinculosTransportadorasService';
import { normalizarChave } from '../services/vinculosTransportadorasPuro';
import { listarCarteirasAuditoria, salvarCarteiraAuditoria, propagarAuditorParaFaturas, analisarImpactoAuditor } from '../services/auditoriaFretesService';
import { carregarSessao } from '../utils/authLocal';
import { desativarAcessoPortal, gerarAcessoPortal, statusAcessoPortal, URL_ACESSO_PORTAL } from '../services/portalAntecipacaoService';
import { listarHistoricoAlteracoesTransportadoras } from '../services/auditoriaTransportadorasService';
import { cnpjPreenchidoValido, formatarCnpj, normalizarCnpj, obterRaizCnpj } from '../utils/cnpj';
import { atualizarCnpjsOrigensDb, listarLinhasOrigemPaginadoDb } from '../services/freteDatabaseService';
import { normalizarRegrasTde } from '../utils/tde.js';
import { testarTransportadoraRapido } from '../utils/testeRapidoTransportadora.js';
import { importarTabelaLotacao } from '../utils/lotacaoTables.js';
import {
  carregarTabelasLotacaoTransportadoraSupabase,
  listarTabelasLotacaoTransportadorasSupabase,
  lotacaoSupabaseConfigurado,
  marcarTabelaLotacaoValidadaSupabase,
  removerTabelaLotacaoSupabase,
  salvarTabelaLotacaoSupabase,
  vincularTabelaLotacaoTransportadoraSupabase,
} from '../services/lotacaoSupabaseService.js';
import {
  adicionarCnpjTransportadora,
  contarVinculosPorRaiz,
  listarCnpjsAdicionaisTransportadora,
  removerCnpjTransportadora,
} from '../services/transportadoraCnpjsService.js';
import {
  enviarTabelaFisica,
  formatarTamanho,
  listarTabelasFisicas,
  removerTabelaFisica,
  urlTabelaFisica,
} from '../services/tabelasFisicasService.js';

// Carrega vínculos (transportadora_vinculos) e carteiras de auditoria uma vez
// e expõe lookups prontos, pra mostrar/editar isso sem sair da tela de Transportadoras.
function useVinculosEAuditores() {
  const [vinculosRaw, setVinculosRaw] = useState(null);
  const [carteirasRaw, setCarteirasRaw] = useState(null);

  useEffect(() => {
    let ativo = true;
    carregarVinculosTransportadoras()
      .then((lista) => { if (ativo) setVinculosRaw(lista || []); })
      .catch(() => { if (ativo) setVinculosRaw([]); });
    listarCarteirasAuditoria()
      .then((lista) => { if (ativo) setCarteirasRaw(lista || []); })
      .catch(() => { if (ativo) setCarteirasRaw([]); });
    return () => { ativo = false; };
  }, []);

  const vinculosSet = useMemo(() => (
    vinculosRaw ? new Set(vinculosRaw.map((v) => normalizarChave(v.nomeTabela)).filter(Boolean)) : null
  ), [vinculosRaw]);

  const auditoresMap = useMemo(() => {
    if (!carteirasRaw) return null;
    const mapa = new Map();
    carteirasRaw.forEach((c) => {
      const chave = normalizarChave(c.transportadora);
      if (chave && c.auditor_nome) mapa.set(chave, c.auditor_nome);
    });
    return mapa;
  }, [carteirasRaw]);

  const auditorNomes = useMemo(() => (
    [...new Set((carteirasRaw || []).map((c) => c.auditor_nome).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  ), [carteirasRaw]);

  function vinculosDaTransportadora(nome) {
    const chave = normalizarChave(nome);
    return (vinculosRaw || []).filter((v) => normalizarChave(v.nomeTabela) === chave);
  }

  function carteiraDaTransportadora(nome) {
    const chave = normalizarChave(nome);
    return (carteirasRaw || []).find((c) => normalizarChave(c.transportadora) === chave) || null;
  }

  async function recarregarVinculos() {
    const lista = await carregarVinculosTransportadoras();
    setVinculosRaw(lista || []);
    return lista || [];
  }

  async function adicionarVinculo(nomesCte, nomeTabela) {
    const nomeTabelaLimpo = String(nomeTabela || '').trim();
    const lista = Array.isArray(nomesCte) ? nomesCte : [nomesCte];
    const nomesLimpos = [...new Set(lista.map((n) => String(n || '').trim()).filter(Boolean))];
    if (!nomesLimpos.length || !nomeTabelaLimpo) return;
    const novos = nomesLimpos.map((nomeCte) => ({ id: `${Date.now()}-${nomeCte}`, nomeCte, nomeTabela: nomeTabelaLimpo, origem: 'manual' }));
    const proximaLista = [...(vinculosRaw || []), ...novos];
    const resultado = await salvarVinculosTransportadoras(proximaLista);
    setVinculosRaw(resultado.vinculos || proximaLista);
  }

  async function removerVinculo(vinculo) {
    const novaLista = await removerVinculoTransportadora(vinculo.id || vinculo.nomeCte, vinculosRaw || []);
    setVinculosRaw(novaLista);
  }

  // So consulta o impacto (quantas abertas ficariam com outro auditor,
  // quantas encerradas estao sem nenhum) — quem chama decide se precisa
  // perguntar antes de gravar. Nao salva nada ainda.
  async function analisarAntesDeSalvar(nomeTransportadora, auditorNome) {
    const existente = carteiraDaTransportadora(nomeTransportadora);
    const mapaVinculos = criarMapaVinculosTransportadoras(vinculosRaw || []);
    const chaveAlvo = normalizarChave(nomeTransportadora);
    return analisarImpactoAuditor({
      novoAuditorNome: auditorNome,
      cnpjTransportadora: existente?.cnpj_transportadora || null,
      matchesTransportadora: (nomeFatura) => normalizarChave(aplicarVinculoTransportadora(nomeFatura, mapaVinculos)) === chaveAlvo,
    });
  }

  async function salvarAuditor(nomeTransportadora, auditorNome, { transferirAbertas = false, atualizarEncerradasAgora = false } = {}) {
    const existente = carteiraDaTransportadora(nomeTransportadora);
    const auditorAntigoNome = existente?.auditor_nome || null;
    const auditorAntigoEmail = existente?.auditor_email || '';
    const carteira = {
      id: existente?.id,
      transportadora: nomeTransportadora,
      auditor_nome: auditorNome,
      auditor_email: existente?.auditor_email || '',
      cnpj_transportadora: existente?.cnpj_transportadora || null,
    };
    await salvarCarteiraAuditoria({ carteiras: carteirasRaw || [] }, carteira);
    setCarteirasRaw((prev) => {
      const lista = prev || [];
      const idx = lista.findIndex((c) => normalizarChave(c.transportadora) === normalizarChave(nomeTransportadora));
      if (idx === -1) return [...lista, carteira];
      const copia = [...lista];
      copia[idx] = { ...copia[idx], ...carteira };
      return copia;
    });
    // Sem isso, faturas ja existentes dessa transportadora ficavam presas em
    // "SEM AUDITOR DEFINIDO" mesmo depois de atribuir o auditor aqui — só a
    // carteira (auditoria_carteiras) era gravada, as faturas nao. Casa
    // primeiro por CNPJ (mais confiavel), so cai pro nome+vinculo se a
    // carteira nao tiver CNPJ cadastrado.
    const mapaVinculos = criarMapaVinculosTransportadoras(vinculosRaw || []);
    const chaveAlvo = normalizarChave(nomeTransportadora);
    await propagarAuditorParaFaturas({
      auditorNome,
      auditorEmail: carteira.auditor_email,
      atribuidoPor: carregarSessao()?.nome || 'Gestao',
      cnpjTransportadora: carteira.cnpj_transportadora,
      matchesTransportadora: (nomeFatura) => normalizarChave(aplicarVinculoTransportadora(nomeFatura, mapaVinculos)) === chaveAlvo,
      transferirAbertas,
      atualizarEncerradasAgora,
      auditorAntigoNome,
      auditorAntigoEmail,
    });
  }

  // Corrige o atraso: carteiras atribuidas antes de uma fatura existir (ou
  // atribuidas fora desta tela) nunca propagam o auditor pra fatura, que
  // fica presa em "SEM AUDITOR DEFINIDO" mesmo com a carteira certa. Roda a
  // mesma propagacao de salvarAuditor pra todas as carteiras ativas de uma vez.
  async function repropagarTodosAuditores(onProgress) {
    const mapaVinculos = criarMapaVinculosTransportadoras(vinculosRaw || []);
    const carteirasComAuditor = (carteirasRaw || []).filter((c) => c.ativo !== false && c.auditor_nome);
    const usuario = carregarSessao()?.nome || 'Gestao';
    let total = 0;
    for (let i = 0; i < carteirasComAuditor.length; i += 1) {
      const carteira = carteirasComAuditor[i];
      const chaveAlvo = normalizarChave(carteira.transportadora);
      onProgress?.({ carregados: i + 1, total: carteirasComAuditor.length, transportadora: carteira.transportadora });
      // eslint-disable-next-line no-await-in-loop
      const resultado = await propagarAuditorParaFaturas({
        auditorNome: carteira.auditor_nome,
        auditorEmail: carteira.auditor_email || '',
        atribuidoPor: usuario,
        cnpjTransportadora: carteira.cnpj_transportadora,
        matchesTransportadora: (nomeFatura) => normalizarChave(aplicarVinculoTransportadora(nomeFatura, mapaVinculos)) === chaveAlvo,
      });
      total += resultado.atualizadas || 0;
    }
    return { carteiras: carteirasComAuditor.length, faturasAtualizadas: total };
  }

  return {
    carregando: vinculosRaw === null || carteirasRaw === null,
    vinculosSet,
    auditoresMap,
    auditorNomes,
    vinculosDaTransportadora,
    carteiraDaTransportadora,
    salvarAuditor,
    analisarAntesDeSalvar,
    recarregarVinculos,
    adicionarVinculo,
    removerVinculo,
    repropagarTodosAuditores,
  };
}

function nextId(list) {
  return (Math.max(0, ...list.map((item) => Number(item.id) || 0)) + 1);
}

function normalizeText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function cityDisplayScore(value) {
  const text = String(value || '').trim();
  const hasAccent = text.normalize('NFD') !== text;
  const hasLowercase = /[a-zà-ÿ]/.test(text);
  return (hasAccent ? 2 : 0) + (hasLowercase ? 1 : 0);
}

function uniqueCityNames(cities = []) {
  const byNormalizedName = new Map();

  cities.forEach((city) => {
    const displayName = String(city || '').trim();
    const normalizedName = normalizeText(displayName);
    if (!normalizedName) return;

    const current = byNormalizedName.get(normalizedName);
    if (!current || cityDisplayScore(displayName) > cityDisplayScore(current)) {
      byNormalizedName.set(normalizedName, displayName);
    }
  });

  return [...byNormalizedName.values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function uniqueCities(items) {
  return uniqueCityNames(
    items.flatMap((item) => (item.origens || []).map((origem) => origem.cidade))
  );
}

const CANAIS_DISPONIVEIS = ['ATACADO', 'B2C'];

function canaisOrigem(origem = {}) {
  const raw = Array.isArray(origem.canal) ? origem.canal.join('+') : String(origem.canal || 'ATACADO');
  if (raw.toUpperCase() === 'AMBOS') return ['ATACADO', 'B2C'];
  return raw.split('+').map((canal) => canal.trim().toUpperCase()).filter(Boolean);
}

function canalOrigemLabel(origem = {}) {
  return canaisOrigem(origem).join(' + ') || 'ATACADO';
}

function canalOrigemValor(canais = []) {
  const lista = [...new Set((canais || []).map((canal) => String(canal || '').trim().toUpperCase()).filter(Boolean))];
  return lista.length ? lista.join('+') : 'ATACADO';
}

function adicionarCanalDisponivel(canal) {
  if (canal && !CANAIS_DISPONIVEIS.includes(canal)) {
    CANAIS_DISPONIVEIS.push(canal);
  }
}

function uniqueCanals(items) {
  return Array.from(new Set(
    items.flatMap((item) => (item.origens || []).flatMap(canaisOrigem))
  )).sort((a, b) => a.localeCompare(b, 'pt-BR'));
}

function normalizeFiltroStatus(value) {
  return normalizeText(value).replace(/\s+/g, ' ');
}

function calcularResumoCoberturaDetalhada(transportadora) {
  const origens = transportadora?.origens || [];
  let totalRotas = 0;
  let totalCotacoes = 0;
  let faltandoFrete = 0;
  let faltandoRota = 0;
  let origensPendentes = 0;

  origens.forEach((origem) => {
    const rotas = origem.rotas || [];
    const cotacoes = origem.cotacoes || [];
    totalRotas += rotas.length;
    totalCotacoes += cotacoes.length;

    // Cotação não tem campo de IBGE — ela casa com a rota pelo NOME
    // (cotacao.rota === rota.nomeRota), igual o modal "Ver inconsistências"
    // (analisarCoberturaOrigem). Usar IBGE aqui fazia o card sempre marcar
    // quase todas as rotas como "sem frete", mesmo quando estava tudo certo.
    const analise = analisarCoberturaOrigem(origem);
    const semFreteOrigem = analise.rotasSemCotacao.length;
    const semRotaOrigem = analise.cotacoesSemRota.length;

    faltandoFrete += semFreteOrigem;
    faltandoRota += semRotaOrigem;

    if (semFreteOrigem || semRotaOrigem || (!rotas.length && !cotacoes.length)) {
      origensPendentes += 1;
    }
  });

  const inconsistentes = faltandoFrete + faltandoRota;
  const cobertura = inconsistentes ? 'Inconsistente' : origensPendentes ? 'Parcial' : 'Completa';

  return {
    cobertura,
    severidade: cobertura === 'Inconsistente' ? 'error' : cobertura === 'Parcial' ? 'warn' : 'ok',
    inconsistentes,
    pendencias: origensPendentes,
    faltandoFrete,
    faltandoRota,
    totalRotas,
    totalCotacoes,
    resumo: false,
  };
}

function precisaCarregarDetalhes(transportadora) {
  if (!transportadora) return false;
  if (transportadora.detalheCarregado) return false;
  return true;
}

function ActionIcon({ children, onClick, danger = false }) {
  return <button className={danger ? 'icon-btn danger' : 'icon-btn'} onClick={onClick}>{children}</button>;
}

function Modal({ open, title, children, onClose }) {
  if (!open) return null;
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function TransportadoraModal({ open, initialValue, onSave, onClose }) {
  const novoFormulario = (value) => ({
    ...(value || { nome: '', status: 'Ativa', origens: [] }),
    cnpjTexto: formatarCnpj(value?.cnpj),
    nome_grupo: value?.nome_grupo ?? '',
    prazo_pagamento_negociado: value?.prazo_pagamento_negociado ?? '',
    email_contato: value?.email_contato ?? '',
  });
  const [form, setForm] = useState(novoFormulario(initialValue));
  React.useEffect(() => setForm(novoFormulario(initialValue)), [initialValue, open]);

  const salvar = () => {
    const cnpj = normalizarCnpj(form.cnpjTexto);
    const prazo = form.prazo_pagamento_negociado !== '' ? Number(form.prazo_pagamento_negociado) : null;
    onSave({
      ...form,
      cnpj,
      cnpjRaiz: obterRaizCnpj(cnpj),
      nome_grupo: form.nome_grupo.trim() || null,
      prazo_pagamento_negociado: Number.isFinite(prazo) && prazo >= 0 ? prazo : null,
      email_contato: form.email_contato.trim() || null,
    });
  };

  return (
    <Modal open={open} title={initialValue?.id ? 'Editar Transportadora' : 'Nova Transportadora'} onClose={onClose}>
      <div className="form-grid">
        <div className="field"><label>Nome</label><input value={form.nome} onChange={(e) => setForm((f) => ({ ...f, nome: e.target.value }))} /></div>
        <div className="field"><label>CNPJ</label><input value={form.cnpjTexto} onChange={(e) => setForm((f) => ({ ...f, cnpjTexto: e.target.value }))} placeholder="00.000.000/0000-00" /></div>
        <div className="field"><label>Raiz do CNPJ (vínculos)</label><input value={obterRaizCnpj(form.cnpjTexto)} readOnly placeholder="00000000" /></div>
        <div className="field"><label>Status</label><select value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}><option>Ativa</option><option>Inativa</option></select></div>
        <div className="field">
          <label>Nome do Grupo (Relatório de Prazos)</label>
          <input
            value={form.nome_grupo}
            onChange={(e) => setForm((f) => ({ ...f, nome_grupo: e.target.value }))}
            placeholder="Ex: FL BRASIL (agrupa filiais no relatório)"
          />
        </div>
        <div className="field">
          <label>Prazo Negociado (dias)</label>
          <input
            type="number"
            min="0"
            max="365"
            value={form.prazo_pagamento_negociado}
            onChange={(e) => setForm((f) => ({ ...f, prazo_pagamento_negociado: e.target.value }))}
            placeholder="Ex: 28"
          />
        </div>
        <div className="field" style={{ gridColumn: '1 / -1' }}>
          <label>E-mail de contato (laudo de auditoria)</label>
          <input
            type="email"
            value={form.email_contato}
            onChange={(e) => setForm((f) => ({ ...f, email_contato: e.target.value }))}
            placeholder="contato@transportadora.com.br (usado para enviar o laudo direto pelo sistema)"
          />
        </div>
      </div>
      <div className="actions-right gap-row top-space"><button className="btn-secondary" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={salvar}>Salvar</button></div>
    </Modal>
  );
}

function normalizarCabecalhoTde(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function numeroTdePlanilha(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  let texto = String(value ?? '').replace(/R\$/gi, '').replace(/\s/g, '');
  if (texto.includes(',') && texto.includes('.')) texto = texto.replace(/\./g, '').replace(',', '.');
  else if (texto.includes(',')) texto = texto.replace(',', '.');
  const numero = Number(texto);
  return Number.isFinite(numero) ? numero : NaN;
}

function parseTdeFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const workbook = XLSX.read(event.target?.result, { type: 'array' });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const linhas = XLSX.utils.sheet_to_json(sheet, { defval: '', raw: false });
        if (!linhas.length) throw new Error('O arquivo está vazio.');
        const chaves = Object.keys(linhas[0]);
        const localizar = (nomes) => chaves.find((chave) => nomes.includes(normalizarCabecalhoTde(chave)));
        const chaveCnpj = localizar(['cnpj']);
        const chaveNome = localizar(['nomecliente', 'cliente', 'nome']);
        const chaveValor = localizar(['valor', 'valortde', 'tde']);
        const ausentes = [!chaveCnpj && 'CNPJ', !chaveValor && 'Valor'].filter(Boolean);
        if (ausentes.length) throw new Error(`Coluna(s) obrigatória(s) ausente(s): ${ausentes.join(', ')}.`);
        const regras = [];
        const erros = [];
        linhas.forEach((linha, indice) => {
          const cnpj = String(linha[chaveCnpj] ?? '').replace(/\D/g, '');
          const valor = numeroTdePlanilha(linha[chaveValor]);
          if (cnpj.length !== 14) erros.push(`linha ${indice + 2}: CNPJ deve ter 14 dígitos`);
          if (!Number.isFinite(valor) || valor < 0) erros.push(`linha ${indice + 2}: valor inválido`);
          if (cnpj.length === 14 && Number.isFinite(valor) && valor >= 0) {
            regras.push({ cnpj, nomeCliente: chaveNome ? String(linha[chaveNome] ?? '').trim() : '', valor });
          }
        });
        if (erros.length) throw new Error(`Arquivo não importado. Corrija: ${erros.slice(0, 5).join('; ')}${erros.length > 5 ? `; e mais ${erros.length - 5} erro(s)` : ''}.`);
        resolve(normalizarRegrasTde(regras));
      } catch (error) {
        reject(error);
      }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

function baixarModeloCnpjs() {
  const sheet = XLSX.utils.aoa_to_sheet([['CNPJ', 'Nome Cliente', 'Valor'], ['12345678000199', 'Cliente Exemplo', 150.50]]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'CNPJs');
  XLSX.writeFile(workbook, 'modelo-tde-cnpjs.xlsx');
}

function exportarTdesCadastradas(regras, transportadoraNome) {
  const linhas = regras.map((regra) => ({
    CNPJ: regra.cnpj,
    'Nome Cliente': regra.nomeCliente || '',
    Valor: Number(regra.valor) || 0,
  }));
  const sheet = XLSX.utils.json_to_sheet(linhas, { header: ['CNPJ', 'Nome Cliente', 'Valor'] });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'TDEs');
  const nomeSeguro = String(transportadoraNome || 'transportadora').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  XLSX.writeFile(workbook, `tde-${nomeSeguro || 'transportadora'}.xlsx`);
}

function TdeSection({ transportadora, store }) {
  const inputRef = useRef(null);
  const [feedback, setFeedback] = useState('');
  const regras = normalizarRegrasTde(transportadora.tdeCnpjs, transportadora.tde);

  async function importarCnpjs(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const novos = await parseTdeFile(file);
      if (!novos.length) {
        setFeedback('Nenhum CNPJ encontrado no arquivo.');
      } else {
        const combinados = normalizarRegrasTde([...regras, ...novos], transportadora.tde);
        store.atualizarTde(transportadora.id, { tdeCnpjs: combinados });
        setFeedback(`${novos.length} TDE(s) importada(s). Cadastro atual: ${combinados.length}. Clique em "Salvar alterações" para enviar ao Supabase.`);
      }
    } catch (error) {
      setFeedback(error.message || 'Erro ao importar CNPJs.');
    }
    event.target.value = '';
  }

  function limparCnpjs() {
    if (!window.confirm('Excluir todos os CNPJs cadastrados para a TDE desta transportadora?')) return;
    store.atualizarTde(transportadora.id, { tdeCnpjs: [] });
    setFeedback('Lista de CNPJs limpa. Clique em "Salvar alterações" para enviar ao Supabase.');
  }

  return (
    <div className="form-card" style={{ marginTop: 12, padding: 16, background: '#f8fafc', borderRadius: 8 }}>
      <strong style={{ fontSize: '0.9rem' }}>TDE por CNPJ do destinatário</strong>
      <p style={{ fontSize: 12, color: 'var(--muted)', margin: '4px 0 10px' }}>
        Vale para toda a transportadora (todas as origens). Aplicada no Simulador Realizado e na Auditoria CT-e quando o
        documento (CNPJ) do destinatário do CT-e está cadastrado. Cada CNPJ pode ter um valor diferente.
      </p>
      <div style={{ display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap' }}>
        {store.podeEditarTransportadoras ? <button className="btn-secondary" onClick={() => inputRef.current?.click()}>Importar TDEs por CNPJ</button> : null}
        <button className="btn-secondary" onClick={baixarModeloCnpjs}>Baixar modelo</button>
        <button className="btn-secondary" onClick={() => exportarTdesCadastradas(regras, transportadora.nome)} disabled={!regras.length}>Exportar cadastro</button>
        {store.podeEditarTransportadoras ? <button className="btn-danger" onClick={limparCnpjs} disabled={!regras.length}>Excluir TDEs</button> : null}
        <input hidden ref={inputRef} type="file" accept=".xlsx,.xls,.csv" onChange={importarCnpjs} />
        <span style={{ fontSize: 12, color: 'var(--muted)' }}><strong>{regras.length}</strong> CNPJ(s) com TDE</span>
      </div>
      {feedback && <div className="mini-feedback info top-space" style={{ marginTop: 8 }}>{feedback}</div>}
    </div>
  );
}

function CanalInvertidoSection({ transportadora, store }) {
  const [salvando, setSalvando] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const ativo = Boolean(transportadora.aceitaCanalInvertido);

  async function alternar(event) {
    const novo = event.target.checked;
    setSalvando(true);
    setFeedback(null);
    const resposta = await store.salvarAceitaCanalInvertido?.(transportadora.id, novo);
    setSalvando(false);
    if (!resposta?.ok) {
      setFeedback({ tipo: 'error', texto: resposta?.erro?.message || 'Erro ao salvar.' });
      return;
    }
    setFeedback({ tipo: 'info', texto: novo
      ? 'Ligado. Resimule o mês na Auditoria CT-e para os CT-es já processados.'
      : 'Desligado. Resimule o mês na Auditoria CT-e para voltar a apontar a divergência.' });
  }

  return (
    <div className="form-card" style={{ marginTop: 12, padding: 16, background: '#f8fafc', borderRadius: 8 }}>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: store.podeEditarTransportadoras ? 'pointer' : 'default' }}>
        <input type="checkbox" checked={ativo} disabled={!store.podeEditarTransportadoras || salvando} onChange={alternar} />
        <strong style={{ fontSize: '0.9rem' }}>Aceitar canal invertido na auditoria (B2C x ATACADO)</strong>
        {salvando ? <span style={{ fontSize: 12, color: 'var(--muted)' }}>salvando...</span> : null}
      </label>
      <p style={{ fontSize: 12, color: 'var(--muted)', margin: '4px 0 0' }}>
        Para transportadora que atende os dois canais e às vezes recebe o pedido com o canal trocado. Quando o CT-e
        diverge (ou não calcula) pela tabela do canal dele, a Auditoria recalcula pelo <strong>outro canal</strong>; se o
        valor pago fechar dentro da tolerância, o CT-e é aceito por esse cálculo (sem laudo) e fica anotado
        "canal invertido". Se não fechar em nenhum dos dois, segue a divergência normal.
      </p>
      {feedback ? <div className={`mini-feedback ${feedback.tipo} top-space`} style={{ marginTop: 8 }}>{feedback.texto}</div> : null}
    </div>
  );
}

function OperaLotacaoSection({ transportadora, store }) {
  const [salvando, setSalvando] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const ativo = Boolean(transportadora.operaLotacao);

  async function alternar(event) {
    const novo = event.target.checked;
    setSalvando(true);
    setFeedback(null);
    const resposta = await store.salvarOperaLotacao?.(transportadora.id, novo);
    setSalvando(false);
    if (!resposta?.ok) {
      setFeedback({ tipo: 'error', texto: resposta?.erro?.message || 'Erro ao salvar.' });
      return;
    }
    setFeedback({ tipo: 'info', texto: novo
      ? 'Ligado. Resimule o mês na Auditoria CT-e para os CT-es já processados.'
      : 'Desligado. Resimule o mês na Auditoria CT-e.' });
  }

  return (
    <div className="form-card" style={{ marginTop: 12, padding: 16, background: '#f8fafc', borderRadius: 8 }}>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: store.podeEditarTransportadoras ? 'pointer' : 'default' }}>
        <input type="checkbox" checked={ativo} disabled={!store.podeEditarTransportadoras || salvando} onChange={alternar} />
        <strong style={{ fontSize: '0.9rem' }}>Opera lotação (mesmo sem tabela vigente)</strong>
        {salvando ? <span style={{ fontSize: 12, color: 'var(--muted)' }}>salvando...</span> : null}
      </label>
      <p style={{ fontSize: 12, color: 'var(--muted)', margin: '4px 0 0' }}>
        Marque para transportadora de lotação que ainda não tem tabela subida. Na Auditoria CT-e, o CT-e dela busca
        <strong> primeiro a DIST do fluxo</strong> com o mesmo número de CT-e; sem DIST, vai para a tabela de lotação
        (quando houver) e depois para o fracionado. Vale também para CT-e que veio como B2C ou ATACADO. Sem DIST, o
        CT-e B2C segue o cálculo normal.
      </p>
      {feedback ? <div className={`mini-feedback ${feedback.tipo} top-space`} style={{ marginTop: 8 }}>{feedback.texto}</div> : null}
    </div>
  );
}

function AntecipacaoSection({ transportadora, store }) {
  const [salvando, setSalvando] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const ativo = Boolean(transportadora.fazAntecipacao);

  async function alternar(event) {
    const novo = event.target.checked;
    setSalvando(true);
    setFeedback(null);
    const resposta = await store.salvarFazAntecipacao?.(transportadora.id, novo);
    setSalvando(false);
    if (!resposta?.ok) {
      setFeedback({ tipo: 'error', texto: resposta?.erro?.message || 'Erro ao salvar.' });
      return;
    }
    setFeedback({ tipo: 'info', texto: novo ? 'Ligado. O Diagnóstico mostra o card de antecipação ao escolher esta transportadora.' : 'Desligado.' });
  }

  return (
    <div className="form-card" style={{ marginTop: 12, padding: 16, background: '#f8fafc', borderRadius: 8 }}>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: store.podeEditarTransportadoras ? 'pointer' : 'default' }}>
        <input type="checkbox" checked={ativo} disabled={!store.podeEditarTransportadoras || salvando} onChange={alternar} />
        <strong style={{ fontSize: '0.9rem' }}>Transportadora que faz antecipação de faturas</strong>
        {salvando ? <span style={{ fontSize: 12, color: 'var(--muted)' }}>salvando...</span> : null}
      </label>
      <p style={{ fontSize: 12, color: 'var(--muted)', margin: '4px 0 0' }}>
        No Diagnóstico de faturas, ao escolher esta transportadora aparece o card <strong>Aptas à antecipação</strong>:
        faturas não pagas de R$ 100 ou mais, com 7 dias ou mais da emissão e 6 dias ou mais para o vencimento.
      </p>
      {feedback ? <div className={`mini-feedback ${feedback.tipo} top-space`} style={{ marginTop: 8 }}>{feedback.texto}</div> : null}
      {ativo ? <PainelAntecipacaoLink transportadora={transportadora} podeEditar={store.podeEditarTransportadoras} /> : null}
    </div>
  );
}

// Acesso da transportadora ao Painel de antecipação: usuário (CNPJ principal) e senha gerada aqui, mostrada uma vez.
// O portal é renderizado no servidor (api/portal-antecipacao); a transportadora nunca entra no app.
function PainelAntecipacaoLink({ transportadora, podeEditar }) {
  const [acesso, setAcesso] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [msg, setMsg] = useState(null);
  const [credencial, setCredencial] = useState(null);
  const url = URL_ACESSO_PORTAL();

  useEffect(() => {
    let vivo = true;
    setCarregando(true); setCredencial(null);
    statusAcessoPortal(transportadora.id)
      .then((a) => { if (vivo) setAcesso(a); })
      .catch((e) => { if (vivo) setMsg({ tipo: 'error', texto: e.message }); })
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
  }, [transportadora.id]);

  async function gerar() {
    if (acesso?.ativo && !window.confirm('Gerar uma nova senha? A senha atual deixa de funcionar e quem estiver dentro do painel sai.')) return;
    setOcupado(true); setMsg(null);
    try {
      const r = await gerarAcessoPortal(transportadora.id);
      setAcesso(r.acesso);
      setCredencial({ login: r.login, senha: r.senha });
      setMsg({ tipo: 'info', texto: 'Acesso gerado. Copie e envie à transportadora: a senha só aparece agora.' });
    } catch (e) { setMsg({ tipo: 'error', texto: e.message }); } finally { setOcupado(false); }
  }

  async function desativar() {
    if (!window.confirm('Desativar o acesso? A transportadora não consegue mais entrar no painel.')) return;
    setOcupado(true); setMsg(null);
    try { setAcesso(await desativarAcessoPortal(transportadora.id)); setCredencial(null); setMsg({ tipo: 'info', texto: 'Acesso desativado.' }); } catch (e) { setMsg({ tipo: 'error', texto: e.message }); } finally { setOcupado(false); }
  }

  async function copiar() {
    const texto = `Painel de antecipação — ${transportadora.nome}
Endereço: ${url}
Usuário: ${credencial.login}
Senha: ${credencial.senha}`;
    try { await navigator.clipboard.writeText(texto); setMsg({ tipo: 'info', texto: 'Endereço, usuário e senha copiados.' }); } catch { window.prompt('Copie:', texto); }
  }

  const ativo = Boolean(acesso?.ativo);
  return (
    <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid #e2e8f0' }}>
      <strong style={{ fontSize: '0.85rem' }}>Acesso da transportadora ao Painel de antecipação</strong>
      <p style={{ fontSize: 12, color: 'var(--muted)', margin: '4px 0 8px' }}>
        A transportadora entra em <strong>{url}</strong> com usuário (CNPJ principal) e senha. Ela vê só as faturas dela disponíveis para
        antecipação, responde o laudo que for enviado e envia os XMLs/PDFs que faltam lançar.
      </p>
      {carregando ? <span style={{ fontSize: 12 }}>carregando...</span> : (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {podeEditar ? <button type="button" className="btn-primary" disabled={ocupado} onClick={gerar}>{ativo ? 'Gerar nova senha' : 'Gerar acesso (usuário e senha)'}</button> : null}
          {ativo && podeEditar ? <button type="button" className="btn-secondary" disabled={ocupado} onClick={desativar}>Desativar acesso</button> : null}
          {!ativo && !podeEditar ? <span style={{ fontSize: 12 }}>Sem acesso ativo.</span> : null}
        </div>
      )}
      {credencial ? (
        <div style={{ marginTop: 8, padding: 10, background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: 8, fontSize: 13 }}>
          <div>Usuário: <strong style={{ fontFamily: 'monospace' }}>{credencial.login}</strong></div>
          <div>Senha: <strong style={{ fontFamily: 'monospace' }}>{credencial.senha}</strong></div>
          <div style={{ fontSize: 11, color: '#92400e', marginTop: 4 }}>A senha só aparece agora. Se perder, gere uma nova.</div>
          <button type="button" className="btn-secondary" style={{ marginTop: 6 }} onClick={copiar}>Copiar endereço, usuário e senha</button>
        </div>
      ) : null}
      {acesso ? (
        <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 6 }}>
          {ativo ? `Usuário ${acesso.login} · ativo` : `Usuário ${acesso.login} · desativado`}
          {acesso.senha_gerada_em ? ` · senha gerada ${new Date(acesso.senha_gerada_em).toLocaleString('pt-BR')}${acesso.senha_gerada_por ? ` por ${acesso.senha_gerada_por}` : ''}` : ''}
          {` · ${acesso.acessos || 0} entrada(s)`}{acesso.ultimo_login_em ? `, última ${new Date(acesso.ultimo_login_em).toLocaleString('pt-BR')}` : ''}
          {acesso.bloqueado_ate && new Date(acesso.bloqueado_ate) > new Date() ? ' · bloqueado por senha errada (15 min)' : ''}
        </div>
      ) : null}
      {msg ? <div className={`mini-feedback ${msg.tipo} top-space`} style={{ marginTop: 6 }}>{msg.texto}</div> : null}
    </div>
  );
}

function formatCoringasTaxa(taxasExtras = []) {
  if (!Array.isArray(taxasExtras) || !taxasExtras.length) return '-';
  return taxasExtras.map((te) => {
    const partes = [te.nome || 'coringa'];
    if (Number(te.pct) > 0) partes.push(`${Number(te.pct).toLocaleString('pt-BR')}% NF`);
    if (Number(te.min) > 0) partes.push(`min. ${Number(te.min).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`);
    if (Number(te.valor) > 0) partes.push(`fixo ${Number(te.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`);
    if (Number(te.valorPorPeso || te.valor_por_peso) > 0) partes.push(`${Number(te.valorPorPeso || te.valor_por_peso).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}/${Number(te.pesoBase || te.peso_base) || '?'} kg`);
    if (Number(te.valorKg || te.valor_kg) > 0) {
      const franquia = Number(te.franquiaKg || te.franquia_kg) || 0;
      partes.push(`${Number(te.valorKg || te.valor_kg).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}/kg${franquia > 0 ? ` acima de ${franquia.toLocaleString('pt-BR')} kg` : ''}`);
    }
    return partes.join(' · ');
  }).join(' | ');
}

const TAXA_ESP_VAZIA = { ibgeDestino: '', tda: '', trt: '', suframa: '', outras: '', gris: '', grisMinimo: '', adVal: '', adValMinimo: '', taxasExtras: [] };
const CORINGA_VAZIO = { nome: '', pct: '', min: '', valor: '', valorPorPeso: '', pesoBase: '', valorKg: '', franquiaKg: '' };

function TaxasEspeciaisTab({ origem, transportadora, store, grupoTabelaAlternativa = null }) {
  const [configVerumOpen, setConfigVerumOpen] = useState(false);
  const [configVerum, setConfigVerum] = useState({});
  const podeEditar = store.podeEditarTransportadoras;
  const [form, setForm] = React.useState(TAXA_ESP_VAZIA);
  const [editando, setEditando] = React.useState(null);
  const [feedback, setFeedback] = React.useState(null);
  const inputRef = React.useRef(null);
  const rows = (origem.taxasEspeciais || []).filter(
    (item) => (item.grupoTabelaAlternativa || null) === grupoTabelaAlternativa
  );
  const opcoesVerum = opcoesTaxasVerum(rows);

  function abrirConfigVerum() {
    const configSalva = rows.find((row) => row.verumVersaoSemTaxa)?.verumVersaoSemTaxa || {};
    setConfigVerum({ ...VERUM_VERSAO_SEM_TAXA_PADRAO, ...configSalva });
    setConfigVerumOpen(true);
  }

  function salvarConfigVerum() {
    const outrosGrupos = (origem.taxasEspeciais || []).filter(
      (item) => (item.grupoTabelaAlternativa || null) !== grupoTabelaAlternativa
    );
    const rowsAtualizadas = rows.map((row) => ({ ...row, verumVersaoSemTaxa: { ...configVerum } }));
    store.salvarOrigem(transportadora.id, { ...origem, taxasEspeciais: [...outrosGrupos, ...rowsAtualizadas] });
    setConfigVerumOpen(false);
    setFeedback({ type: 'ok', text: 'Configuração do Verum atualizada. Salve a origem para gravar no cadastro.' });
  }

  function upd(field, val) { setForm((p) => ({ ...p, [field]: val })); }
  function updCoringa(idx, field, val) {
    setForm((p) => {
      const arr = (p.taxasExtras || []).slice();
      arr[idx] = { ...arr[idx], [field]: val };
      return { ...p, taxasExtras: arr };
    });
  }
  function addCoringa() { setForm((p) => ({ ...p, taxasExtras: (p.taxasExtras || []).concat([{ ...CORINGA_VAZIO }]) })); }
  function remCoringa(idx) { setForm((p) => ({ ...p, taxasExtras: (p.taxasExtras || []).filter((_, i) => i !== idx) })); }

  function salvar() {
    if (!form.ibgeDestino) return;
    const taxasExtras = (form.taxasExtras || [])
      .map((te) => ({ nome: String(te.nome || '').trim(), valor: Number(te.valor) || 0, pct: Number(te.pct) || 0, min: Number(te.min) || 0, valorPorPeso: Number(te.valorPorPeso) || 0, pesoBase: Number(te.pesoBase) || 0, valorKg: Number(te.valorKg) || 0, franquiaKg: Number(te.franquiaKg) || 0 }))
      .filter((te) => te.pct > 0 || te.valor > 0 || te.valorPorPeso > 0 || te.valorKg > 0);
    const row = { ...form, taxasExtras, id: editando?.id ?? ('te-' + Date.now()), grupoTabelaAlternativa };
    store.salvarLinha(transportadora.id, origem.id, 'taxasEspeciais', row);
    setForm(TAXA_ESP_VAZIA); setEditando(null);
  }

  function editar(row) {
    setEditando(row);
    setForm({ ...row, taxasExtras: (row.taxasExtras || []).map((te) => ({ nome: te.nome || '', valor: te.valor || '', pct: te.pct || '', min: te.min || '', valorPorPeso: te.valorPorPeso || te.valor_por_peso || '', pesoBase: te.pesoBase || te.peso_base || '', valorKg: te.valorKg || te.valor_kg || '', franquiaKg: te.franquiaKg || te.franquia_kg || '' })) });
  }

  async function importarArquivo(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parseFileToRows(file, 'taxas');
      const payload = buildImportPayload(parsed, 'taxas', { transportadora: transportadora.nome, origem: origem.cidade, canal: origem.canal });
      const aplicado = store.importarPayload(payload, 'taxas', grupoTabelaAlternativa, { transportadoraId: transportadora.id, origemId: origem.id });
      if (!aplicado) {
        setFeedback({ type: 'error', text: 'Importação não foi salva: você não tem permissão para editar transportadoras (ou sua sessão expirou). Recarregue a página e tente de novo.' });
      } else {
        setFeedback({ type: payload.erros.length ? 'warn' : 'ok', text: `${payload.inseridos} registro(s) importado(s)${payload.erros.length ? ` · ${payload.erros.length} erro(s)` : ''}` });
      }
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Erro ao importar.' });
    }
    event.target.value = '';
  }

  const exportRows = rows.map((row) => ({ ...row, transportadora: transportadora.nome, origem: origem.cidade, codigoUnidade: origem.canal === 'B2C' ? '0001 - B2C' : '0001 - B2B' }));

  const inp = { type: 'number', step: '0.01', style: { width: '100%' } };

  return (
    <div className="tab-panel">
      <div className="hint-box" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <span>Por IBGE destino, o sistema prioriza <strong>GRIS</strong> e <strong>Ad Valorem</strong> específicos; se estiverem em branco, usa as generalidades da origem.</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {feedback && <span style={{ fontSize: 12, color: feedback.type === 'ok' ? '#166534' : '#b91c1c' }}>{feedback.text}</span>}
          <button className="btn-secondary" onClick={abrirConfigVerum} disabled={!opcoesVerum.length}>Configurar taxas no Verum</button>
          <button className="btn-secondary" onClick={() => exportarSecao('taxas', exportRows, `${origem.cidade}-taxas.xlsx`)} disabled={!rows.length}>Exportar</button>
          <button className="btn-secondary" onClick={() => baixarModelo('taxas')}>Baixar Modelo</button>
          {podeEditar ? <button className="btn-secondary" onClick={() => inputRef.current?.click()}>Importar</button> : null}
          {podeEditar ? <button className="btn-danger" onClick={() => {
            if (!grupoTabelaAlternativa) {
              store.limparSecaoOrigem(transportadora.id, origem.id, 'taxasEspeciais');
              return;
            }
            const outrosGrupos = (origem.taxasEspeciais || []).filter(
              (item) => (item.grupoTabelaAlternativa || null) !== grupoTabelaAlternativa
            );
            store.salvarOrigem(transportadora.id, { ...origem, taxasEspeciais: outrosGrupos });
          }}>Excluir Tudo</button> : null}
          <input hidden ref={inputRef} type="file" accept=".xlsx,.xls,.csv" onChange={importarArquivo} />
        </div>
      </div>
      <Modal open={configVerumOpen} title="Configurar taxas no Verum" onClose={() => setConfigVerumOpen(false)}>
        <p>Cada combinação de taxas e valores gera uma cotação própria. Destinos com a mesma combinação compartilham as faixas de frete.</p>
        <p>Marque as taxas para também gerar versões sem elas. Taxas desmarcadas permanecem nas combinações em que foram cadastradas.</p>
        <table>
          <thead><tr><th>Taxa cadastrada</th><th>Gerar versão sem esta taxa</th></tr></thead>
          <tbody>{opcoesVerum.map((opcao) => <tr key={opcao.id}>
            <td>{opcao.nome}</td>
            <td><input type="checkbox" aria-label={`Gerar versão sem ${opcao.nome}`} checked={configVerum[opcao.id] === true} disabled={!podeEditar} onChange={(e) => setConfigVerum((prev) => ({ ...prev, [opcao.id]: e.target.checked }))} /></td>
          </tr>)}</tbody>
        </table>
        <div className="actions-right gap-row top-space">
          <button className="btn-secondary" onClick={() => setConfigVerumOpen(false)}>Cancelar</button>
          {podeEditar ? <button className="btn-primary" onClick={salvarConfigVerum}>Aplicar configuração</button> : null}
        </div>
      </Modal>
      <div className="table-card" style={{ marginTop: 12 }}>
        <table>
          <thead><tr><th>IBGE</th><th>TDA</th><th>TRT</th><th>SUFRAMA</th><th>Outras</th><th>GRIS%</th><th>GRIS min.</th><th>AdVal%</th><th>AdVal min.</th><th>Coringas</th><th></th></tr></thead>
          <tbody>
            {rows.length ? rows.map((row) => (
              <tr key={row.id}>
                <td>{row.ibgeDestino || '—'}</td><td>{row.tda || '—'}</td><td>{row.trt || '—'}</td>
                <td>{row.suframa || '—'}</td><td>{row.outras || '—'}</td><td>{row.gris || '—'}</td><td>{row.grisMinimo || '—'}</td><td>{row.adVal || '—'}</td><td>{row.adValMinimo || '—'}</td>
                <td>{formatCoringasTaxa(row.taxasExtras)}</td>
                <td className="row-actions">
                  {podeEditar ? <ActionIcon onClick={() => editar(row)}>✎</ActionIcon> : null}
                  {podeEditar ? <ActionIcon danger onClick={() => store.removerLinha(transportadora.id, origem.id, 'taxasEspeciais', row.id)}>🗑</ActionIcon> : null}
                </td>
              </tr>
            )) : <tr><td colSpan={11} className="empty-cell">Nenhuma taxa cadastrada.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="form-card" style={{ marginTop: 16, padding: 16, background: '#f8fafc', borderRadius: 8 }}>
        <strong style={{ fontSize: '0.9rem' }}>{editando ? 'Editando taxa' : 'Nova taxa por destino'}</strong>
        <div className="form-grid three" style={{ marginTop: 10 }}>
          <div className="field"><label>IBGE Destino *</label><input value={form.ibgeDestino} onChange={(e) => upd('ibgeDestino', e.target.value)} placeholder="Ex: 2906907" /></div>
          <div className="field"><label>TDA (R$)</label><input {...inp} value={form.tda} onChange={(e) => upd('tda', e.target.value)} /></div>
          <div className="field"><label>TRT (R$)</label><input {...inp} value={form.trt} onChange={(e) => upd('trt', e.target.value)} /></div>
          <div className="field"><label>SUFRAMA (R$)</label><input {...inp} value={form.suframa} onChange={(e) => upd('suframa', e.target.value)} /></div>
          <div className="field"><label>Outras (R$)</label><input {...inp} value={form.outras} onChange={(e) => upd('outras', e.target.value)} /></div>
          <div className="field"><label>GRIS %</label><input {...inp} step="0.0001" value={form.gris} onChange={(e) => upd('gris', e.target.value)} /></div>
          <div className="field"><label>GRIS Mín (R$)</label><input {...inp} value={form.grisMinimo} onChange={(e) => upd('grisMinimo', e.target.value)} /></div>
          <div className="field"><label>Ad Valorem %</label><input {...inp} step="0.0001" value={form.adVal} onChange={(e) => upd('adVal', e.target.value)} /></div>
          <div className="field"><label>Ad Val Mín (R$)</label><input {...inp} value={form.adValMinimo} onChange={(e) => upd('adValMinimo', e.target.value)} /></div>
        </div>

        <div style={{ marginTop: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <strong style={{ fontSize: '0.85rem' }}>Taxas coringa</strong>
            <small style={{ color: '#94a3b8' }}>% NF com mínimo, R$ fixo, R$ por fração, ou R$/kg com franquia (até a franquia cobra o mínimo; acima, o maior entre mínimo e peso x R$/kg)</small>
            <button type="button" className="btn-secondary" style={{ marginLeft: 'auto', fontSize: '0.78rem', padding: '2px 10px' }} onClick={addCoringa}>+ Adicionar coringa</button>
          </div>
          {(form.taxasExtras || []).map((te, idx) => (
            <div key={idx} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr 1fr 1fr 1fr auto', gap: 8, marginBottom: 6, alignItems: 'end' }}>
              <div className="field" style={{ margin: 0 }}><label>Nome</label><input value={te.nome} onChange={(e) => updCoringa(idx, 'nome', e.target.value)} placeholder="Ex: EMEX" /></div>
              <div className="field" style={{ margin: 0 }}><label>% NF</label><input type="number" step="0.0001" value={te.pct} onChange={(e) => updCoringa(idx, 'pct', e.target.value)} /></div>
              <div className="field" style={{ margin: 0 }}><label>Mín (R$)</label><input type="number" step="0.01" value={te.min} onChange={(e) => updCoringa(idx, 'min', e.target.value)} /></div>
              <div className="field" style={{ margin: 0 }}><label>R$ fixo</label><input type="number" step="0.01" value={te.valor} onChange={(e) => updCoringa(idx, 'valor', e.target.value)} /></div>
              <div className="field" style={{ margin: 0 }}><label>R$ por peso</label><input type="number" step="0.01" value={te.valorPorPeso} onChange={(e) => updCoringa(idx, 'valorPorPeso', e.target.value)} placeholder="Ex: 8,50" /></div>
              <div className="field" style={{ margin: 0 }}><label>Base kg</label><input type="number" step="0.001" value={te.pesoBase} onChange={(e) => updCoringa(idx, 'pesoBase', e.target.value)} placeholder="100" /></div>
              <div className="field" style={{ margin: 0 }}><label>R$/kg</label><input type="number" step="0.0001" value={te.valorKg} onChange={(e) => updCoringa(idx, 'valorKg', e.target.value)} placeholder="Ex: 0,20" /></div>
              <div className="field" style={{ margin: 0 }}><label>Franquia kg</label><input type="number" step="0.001" value={te.franquiaKg} onChange={(e) => updCoringa(idx, 'franquiaKg', e.target.value)} placeholder="100" /></div>
              <button type="button" style={{ background: 'none', border: '1px solid #ef4444', color: '#ef4444', borderRadius: 4, padding: '0 8px', cursor: 'pointer', height: 30, alignSelf: 'end' }} onClick={() => remCoringa(idx)}>✕</button>
            </div>
          ))}
        </div>

        <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
          <button className="btn-primary" onClick={salvar} disabled={!form.ibgeDestino || !podeEditar}>{editando ? 'Atualizar taxa' : 'Adicionar taxa'}</button>
          {!form.ibgeDestino && <small style={{ alignSelf: 'center', color: '#b45309' }}>Informe o IBGE do destino para incluir esta taxa.</small>}
          {editando && <button className="btn-secondary" onClick={() => { setEditando(null); setForm(TAXA_ESP_VAZIA); }}>Cancelar</button>}
        </div>
      </div>
    </div>
  );
}

function OrigemModal({ open, initialValue, onSave, onClose }) {
  const baseGeneralidades = { incideIcms: false, aliquotaIcms: 0, adValorem: 0, adValoremMinimo: 0, pedagio: 0, gris: 0, grisMinimo: 0, tas: 0, ctrc: 0, cubagem: 300, tipoCalculo: 'PERCENTUAL', observacoes: '' };
  const [form, setForm] = useState(initialValue || { cidade: '', codigoCentro: '', cnpj: '', cnpjRaiz: '', canal: 'ATACADO', status: 'Ativa', rotas: [], cotacoes: [], taxasEspeciais: [], generalidades: baseGeneralidades });
  React.useEffect(() => setForm(initialValue || { cidade: '', codigoCentro: '', cnpj: '', cnpjRaiz: '', canal: 'ATACADO', status: 'Ativa', rotas: [], cotacoes: [], taxasEspeciais: [], generalidades: baseGeneralidades }), [initialValue, open]);
  const selecionados = canaisOrigem(form);
  const toggleCanal = (canal) => {
    const next = selecionados.includes(canal)
      ? selecionados.filter((item) => item !== canal)
      : [...selecionados, canal];
    setForm((f) => ({ ...f, canal: canalOrigemValor(next) }));
  };

  return (
    <Modal open={open} title={initialValue?.id ? 'Editar Origem' : 'Nova Origem'} onClose={onClose}>
      <div className="form-grid three">
        <div className="field"><label>Cidade</label><input value={form.cidade} onChange={(e) => setForm((f) => ({ ...f, cidade: e.target.value }))} /></div>
        <div className="field"><label>Centro / CD *</label><input value={form.codigoCentro || ''} placeholder="Ex.: 4201" onChange={(e) => setForm((f) => ({ ...f, codigoCentro: String(e.target.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '') }))} /></div>
        <div className="field"><label>CNPJ da origem *</label><input value={formatarCnpj(form.cnpj)} maxLength={18} placeholder="00.000.000/0000-00" onChange={(e) => { const cnpj = normalizarCnpj(e.target.value); setForm((f) => ({ ...f, cnpj, cnpjRaiz: obterRaizCnpj(cnpj) })); }} /></div>
        <div className="field"><label>Raiz do CNPJ</label><input value={obterRaizCnpj(form.cnpj)} readOnly placeholder="Preenchida automaticamente" /></div>
        <div className="field"><label>Canais</label><div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{CANAIS_DISPONIVEIS.map((canal) => <label key={canal} style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}><input type="checkbox" checked={selecionados.includes(canal)} onChange={() => toggleCanal(canal)} />{canal}</label>)}</div></div>
        <div className="field"><label>Status</label><select value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}><option>Ativa</option><option>Inativa</option></select></div>
      </div>
      {!cnpjPreenchidoValido(form.cnpj) ? <div className="mini-feedback info top-space">Informe o CNPJ completo da filial de origem.</div> : null}
      <div className="actions-right gap-row top-space"><button className="btn-secondary" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={() => onSave({ ...form, codigoCentro: String(form.codigoCentro || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), cnpj: normalizarCnpj(form.cnpj), cnpjRaiz: obterRaizCnpj(form.cnpj), canal: canalOrigemValor(selecionados) })} disabled={!selecionados.length || !String(form.cidade || '').trim() || !String(form.codigoCentro || '').trim() || !cnpjPreenchidoValido(form.cnpj)}>Salvar</button></div>
    </Modal>
  );
}

function LinhaModal({ open, title, fields, initialValue, onSave, onClose }) {
  const [form, setForm] = useState(initialValue || {});
  // Reinicia o formulario so ao abrir / trocar a linha editada. Antes dependia de
  // initialValue (objeto novo a cada render do pai), entao qualquer re-render
  // (sincronizacao, store) apagava o que o usuario estava digitando.
  const initialRef = React.useRef(initialValue);
  initialRef.current = initialValue;
  const idInicial = initialValue?.id ?? null;
  React.useEffect(() => {
    if (open) setForm(initialRef.current || {});
  }, [open, idInicial]);
  return (
    <Modal open={open} title={title} onClose={onClose}>
      <div className="form-grid three">
        {fields.map((field) => (
          <div className={field.full ? 'field full-span' : 'field'} key={field.name}>
            <label>{field.label}</label>
            {field.type === 'select' ? (
              <select value={form[field.name] ?? ''} onChange={(e) => setForm((prev) => ({ ...prev, [field.name]: e.target.value }))}>
                {(field.options || []).map((option) => {
                  const value = typeof option === 'object' ? option.value : option;
                  const label = typeof option === 'object' ? option.label : option;
                  return <option key={value} value={value}>{label}</option>;
                })}
              </select>
            ) : (
              <input value={form[field.name] ?? ''} onChange={(e) => setForm((prev) => ({ ...prev, [field.name]: e.target.value }))} />
            )}
          </div>
        ))}
      </div>
      <div className="actions-right gap-row top-space"><button className="btn-secondary" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={() => onSave(form)}>Salvar</button></div>
    </Modal>
  );
}

const DEFAULT_GENERALIDADES = { incideIcms: false, aliquotaIcms: 0, adValorem: 0, adValoremMinimo: 0, pedagio: 0, gris: 0, grisMinimo: 0, tas: 0, ctrc: 0, cubagem: 300, tipoCalculo: 'PERCENTUAL', observacoes: '', taxaEmergencial: 0 };

function CoberturaBadge({ cobertura, severidade }) {
  const className = severidade === 'error'
    ? 'coverage-badge error'
    : severidade === 'warn'
      ? 'coverage-badge warn'
      : 'coverage-badge ok';
  return <span className={className}>{cobertura}</span>;
}

function PainelValidacaoModal({ open, items, onClose, onOpenTransportadora, vinculosSet, auditoresMap, store }) {
  const [busca, setBusca] = useState('');
  const [somentePendentes, setSomentePendentes] = useState(false);
  const [somenteSemVinculo, setSomenteSemVinculo] = useState(false);
  const [somenteSemAuditor, setSomenteSemAuditor] = useState(false);
  const [filtroCnpj, setFiltroCnpj] = useState('');
  const [importandoCnpj, setImportandoCnpj] = useState(false);
  const [feedbackCnpj, setFeedbackCnpj] = useState('');

  const exportarCadastroCnpj = () => {
    const linhasOrigem = items.flatMap((item) => (item.origens || []).map((origem) => {
      const cnpj = normalizarCnpj(origem.cnpj);
      return {
        'ID Transportadora': item.id,
        Transportadora: item.nome || '',
        'ID Origem': origem.id,
        Origem: origem.cidade || '',
        'Código Centro': origem.codigoCentro || origem.codigo_centro || '',
        Canal: origem.canal || '',
        'CNPJ Origem': cnpj,
        'Raiz CNPJ': obterRaizCnpj(cnpj),
        Situação: cnpj.length === 14 ? 'COM CNPJ' : 'SEM CNPJ',
      };
    }));
    const planilha = XLSX.utils.json_to_sheet(linhasOrigem);
    planilha['!cols'] = [{ wch: 38 }, { wch: 38 }, { wch: 38 }, { wch: 28 }, { wch: 16 }, { wch: 14 }, { wch: 20 }, { wch: 14 }, { wch: 14 }];
    const arquivo = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(arquivo, planilha, 'Origens');
    XLSX.writeFile(arquivo, 'cadastro-cnpj-origens.xlsx');
  };

  const importarCadastroCnpj = async (file) => {
    if (!file) return;
    setImportandoCnpj(true);
    setFeedbackCnpj('');
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: '' });
      const origens = items.flatMap((item) => (item.origens || []).map((origem) => ({ ...origem, transportadoraId: item.id, transportadora: item.nome })));
      const porId = new Map(origens.map((origem) => [String(origem.id), origem]));
      const validas = [];
      let rejeitadas = 0;
      rows.forEach((row) => {
        const id = String(row['ID Origem'] || row.id_origem || row.ID || row.Id || row.id || '').trim();
        const existente = porId.get(id);
        const cnpj = normalizarCnpj(row['CNPJ Origem'] || row.CNPJ || row.cnpj);
        if (!existente || cnpj.length !== 14) { if (cnpj || id) rejeitadas += 1; return; }
        validas.push({ id: existente.id, cnpj });
      });
      const resultado = await atualizarCnpjsOrigensDb(validas);
      await store?.atualizarResumo?.();
      setFeedbackCnpj(`${resultado.atualizadas} origem(ns) atualizada(s)${rejeitadas ? `; ${rejeitadas} linha(s) rejeitada(s)` : ''}.`);
    } catch (error) {
      setFeedbackCnpj(`Erro na importação: ${error.message || error}`);
    } finally {
      setImportandoCnpj(false);
    }
  };

  const totaisCnpj = useMemo(() => {
    const origens = items.flatMap((item) => item.origens || []);
    const comCnpj = origens.filter((origem) => normalizarCnpj(origem.cnpj).length === 14).length;
    return { comCnpj, semCnpj: origens.length - comCnpj };
  }, [items]);

  const linhas = useMemo(() => {
    return items
      .map((item) => {
        const origens = item.origens || [];
        const total = origens.length;
        const validadas = origens.filter((o) => o.validado).length;
        const pendentes = total - validadas;
        const ultimaValidacao = origens
          .filter((o) => o.validado && o.validado_em)
          .sort((a, b) => new Date(b.validado_em) - new Date(a.validado_em))[0] || null;
        const chave = normalizarChave(item.nome);
        const comVinculo = vinculosSet ? vinculosSet.has(chave) : null;
        const auditor = auditoresMap ? (auditoresMap.get(chave) || null) : null;
        const origensComCnpj = origens.filter((origem) => normalizarCnpj(origem.cnpj).length === 14).length;
        return { id: item.id, nome: item.nome, origensComCnpj, origensSemCnpj: total - origensComCnpj, total, validadas, pendentes, ultimaValidacao, comVinculo, auditor };
      })
      .filter((linha) => !busca || normalizeText(linha.nome).includes(normalizeText(busca)))
      .filter((linha) => !somentePendentes || linha.pendentes > 0)
      .filter((linha) => !somenteSemVinculo || linha.comVinculo === false)
      .filter((linha) => !somenteSemAuditor || !linha.auditor)
      .filter((linha) => !filtroCnpj || (filtroCnpj === 'com' ? linha.origensComCnpj > 0 : linha.origensSemCnpj > 0))
      .sort((a, b) => b.pendentes - a.pendentes || a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [items, busca, somentePendentes, somenteSemVinculo, somenteSemAuditor, filtroCnpj, vinculosSet, auditoresMap]);

  const totalOrigens = linhas.reduce((acc, l) => acc + l.total, 0);
  const totalValidadas = linhas.reduce((acc, l) => acc + l.validadas, 0);

  if (!open) return null;
  return (
    <Modal open={open} title="Painel de validação de tabelas" onClose={onClose}>
      <p style={{ marginTop: -8, color: '#64748b' }}>
        {totalValidadas} de {totalOrigens} origem(ns) validada(s) no total ({linhas.filter((l) => l.pendentes === 0 && l.total > 0).length} transportadora(s) 100% validada(s)).
      </p>
      <div className="inline-meta top-space"><span><strong>{totaisCnpj.comCnpj}</strong> origem(ns) com CNPJ</span><span><strong>{totaisCnpj.semCnpj}</strong> origem(ns) sem CNPJ</span></div>
      <div className="inline-meta top-space">
        <span>Mostrando <strong>{linhas.length}</strong> de <strong>{items.length}</strong> transportadora(s)</span>
        {(busca || somentePendentes || somenteSemVinculo || somenteSemAuditor || filtroCnpj) ? (
          <button className="btn-link inline-btn" onClick={() => { setBusca(''); setSomentePendentes(false); setSomenteSemVinculo(false); setSomenteSemAuditor(false); setFiltroCnpj(''); }}>Limpar filtros</button>
        ) : null}
      </div>
      <div className="toolbar-wrap top-space">
        <button className="btn-secondary" onClick={exportarCadastroCnpj}>Exportar cadastro</button>
        <label className="btn-secondary" style={{ cursor: importandoCnpj ? 'wait' : 'pointer' }}>
          {importandoCnpj ? 'Importando...' : 'Importar cadastro'}
          <input type="file" accept=".xlsx,.xls,.csv" hidden disabled={importandoCnpj} onChange={(e) => { importarCadastroCnpj(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {feedbackCnpj ? <span style={{ fontSize: 12, color: feedbackCnpj.startsWith('Erro') ? '#b91c1c' : '#166534', fontWeight: 600 }}>{feedbackCnpj}</span> : null}
      </div>
      <div className="form-grid two top-space">
        <div className="field">
          <label>Buscar transportadora</label>
          <input className="search-input" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Digite o nome..." />
        </div>
        <div className="field">
          <label>Situação do CNPJ</label>
          <select value={filtroCnpj} onChange={(e) => setFiltroCnpj(e.target.value)}>
            <option value="">Todas</option>
            <option value="com">Com CNPJ</option>
            <option value="sem">Sem CNPJ</option>
          </select>
        </div>
        <div className="field" style={{ display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 400 }}>
            <input type="checkbox" checked={somentePendentes} onChange={(e) => setSomentePendentes(e.target.checked)} />
            Só com pendências
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 400 }}>
            <input type="checkbox" checked={somenteSemVinculo} onChange={(e) => setSomenteSemVinculo(e.target.checked)} />
            Só sem vínculo
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 400 }}>
            <input type="checkbox" checked={somenteSemAuditor} onChange={(e) => setSomenteSemAuditor(e.target.checked)} />
            Só sem auditor
          </label>
        </div>
      </div>
      <div className="table-card top-space" style={{ maxHeight: 420, overflowY: 'auto' }}>
        <table>
          <thead><tr><th>Transportadora</th><th>CNPJ das origens</th><th>Validadas</th><th>Pendentes</th><th>Última validação</th><th>Vínculo</th><th>Auditor</th><th>Progresso</th><th></th></tr></thead>
          <tbody>
            {linhas.length ? linhas.map((linha) => (
              <tr key={linha.id}>
                <td>{linha.nome}</td>
                <td style={{ fontSize: 12 }}><strong>{linha.origensComCnpj} / {linha.total}</strong><br />{linha.origensSemCnpj ? <span style={{ color: '#b91c1c', fontWeight: 700 }}>{linha.origensSemCnpj} sem CNPJ</span> : <span style={{ color: '#166534' }}>Completo</span>}</td>
                <td>{linha.validadas} / {linha.total}</td>
                <td>{linha.pendentes ? <span style={{ color: '#b45309', fontWeight: 700 }}>{linha.pendentes}</span> : <span style={{ color: '#166534' }}>0</span>}</td>
                <td style={{ fontSize: 12, color: '#64748b' }}>
                  {linha.ultimaValidacao
                    ? <>{linha.ultimaValidacao.validado_por || 'Não identificado'}<br />{new Date(linha.ultimaValidacao.validado_em).toLocaleDateString('pt-BR')}</>
                    : '—'}
                </td>
                <td>
                  {linha.comVinculo === null ? '—' : linha.comVinculo
                    ? <span style={{ color: '#166534', fontWeight: 700 }}>🔗 Sim</span>
                    : <span style={{ color: '#b91c1c', fontWeight: 700 }}>⚠ Não</span>}
                </td>
                <td style={{ fontSize: 12 }}>{linha.auditor || <span style={{ color: '#94a3b8' }}>Sem auditor</span>}</td>
                <td style={{ minWidth: 120 }}>
                  <div style={{ background: '#f1f5f9', borderRadius: 999, height: 8, overflow: 'hidden' }}>
                    <div style={{
                      width: `${linha.total ? Math.round((linha.validadas / linha.total) * 100) : 0}%`,
                      background: linha.pendentes ? '#f59e0b' : '#16a34a',
                      height: '100%',
                    }} />
                  </div>
                </td>
                <td>
                  <button className="btn-link inline-btn" onClick={() => { onOpenTransportadora(linha.id); onClose(); }}>Abrir</button>
                </td>
              </tr>
            )) : <tr><td colSpan={9} className="empty-cell">Nenhuma transportadora encontrada.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="actions-right gap-row top-space"><button className="btn-secondary" onClick={onClose}>Fechar</button></div>
    </Modal>
  );
}

function mapInconsistenciasRotas(transportadora, origem, analise) {
  return (analise.rotasSemCotacao || []).map((rotaNome) => ({
    Transportadora: transportadora.nome,
    Origem: origem.cidade,
    Canal: origem.canal,
    'Rota sem frete': rotaNome,
  }));
}

function mapInconsistenciasFretes(transportadora, origem, analise) {
  return (analise.cotacoesSemRota || []).map((freteNome) => ({
    Transportadora: transportadora.nome,
    Origem: origem.cidade,
    Canal: origem.canal,
    'Frete sem rota': freteNome,
  }));
}

function InconsistenciasModal({ open, title, transportadora, origem = null, onClose }) {
  if (!open) return null;

  const origens = origem ? [origem] : (transportadora?.origens || []);
  const rotasSemFrete = [];
  const fretesSemRota = [];

  origens.forEach((origemItem) => {
    const analise = analisarCoberturaOrigem(origemItem);
    rotasSemFrete.push(...mapInconsistenciasRotas(transportadora, origemItem, analise));
    fretesSemRota.push(...mapInconsistenciasFretes(transportadora, origemItem, analise));
  });

  const exportar = () => {
    const nomeBase = origem
      ? `${transportadora.nome}-${origem.cidade}-inconsistencias`
      : `${transportadora.nome}-inconsistencias`;
    exportarInconsistenciasExcel({ titulo: nomeBase, rotasSemFrete, fretesSemRota });
  };

  return (
    <Modal open={open} title={title} onClose={onClose}>
      <div className="inconsistencias-modal">
        <div className="inconsistencias-toolbar">
          <div className="inline-meta">
            <strong>{rotasSemFrete.length}</strong><span>rota(s) sem frete</span>
            <strong>{fretesSemRota.length}</strong><span>frete(s) sem rota</span>
          </div>
          <button className="btn-secondary" onClick={exportar}>Exportar Excel</button>
        </div>
        <div className="inconsistencias-grid">
          <div className="table-card">
            <div className="inconsistencia-title">Rotas sem frete</div>
            <table>
              <thead><tr><th>Transportadora</th><th>Origem</th><th>Canal</th><th>Rota</th></tr></thead>
              <tbody>
                {rotasSemFrete.length ? rotasSemFrete.map((item, index) => (
                  <tr key={`rsf-${index}`}><td>{item.Transportadora}</td><td>{item.Origem}</td><td>{item.Canal}</td><td>{item['Rota sem frete']}</td></tr>
                )) : <tr><td colSpan={4}>Nenhuma rota sem frete encontrada.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="table-card">
            <div className="inconsistencia-title">Fretes sem rota</div>
            <table>
              <thead><tr><th>Transportadora</th><th>Origem</th><th>Canal</th><th>Frete</th></tr></thead>
              <tbody>
                {fretesSemRota.length ? fretesSemRota.map((item, index) => (
                  <tr key={`fsr-${index}`}><td>{item.Transportadora}</td><td>{item.Origem}</td><td>{item.Canal}</td><td>{item['Frete sem rota']}</td></tr>
                )) : <tr><td colSpan={4}>Nenhum frete sem rota encontrado.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function buildResumoTransportadora(transportadora) {
  if (transportadora?.detalheCarregado) {
    return calcularResumoCoberturaDetalhada(transportadora);
  }

  if (transportadora?.resumoCobertura) {
    return transportadora.resumoCobertura;
  }

  return {
    cobertura: 'Sem validação',
    severidade: 'warn',
    inconsistentes: 0,
    pendencias: 0,
    faltandoFrete: 0,
    faltandoRota: 0,
    totalRotas: 0,
    totalCotacoes: 0,
    resumo: true,
  };
}

function GeneralidadesTab({ transportadoraId, origem, store, grupoTabelaAlternativa = null }) {
  const generalidadesDoGrupo = grupoTabelaAlternativa
    ? (origem.generalidadesAlternativas || []).find((item) => item.grupoTabelaAlternativa === grupoTabelaAlternativa)
    : origem.generalidades;
  // Sem generalidade própria cadastrada, a tabela alternativa mostra (e ao
  // salvar passa a sobrescrever) uma cópia da principal — deixa claro que,
  // até aqui, ela está herdando os valores de lá.
  const [form, setForm] = useState({ ...DEFAULT_GENERALIDADES, ...(generalidadesDoGrupo || origem.generalidades || {}) });
  const [feedback, setFeedback] = useState('');
  const [salvando, setSalvando] = useState(false);
  React.useEffect(() => {
    setForm({ ...DEFAULT_GENERALIDADES, ...(generalidadesDoGrupo || origem.generalidades || {}) });
  }, [origem, grupoTabelaAlternativa]);
  const update = (field, value) => { setForm((prev) => ({ ...prev, [field]: value })); setFeedback(''); };

  const salvar = async () => {
    setSalvando(true);
    try {
      const resultado = await store.salvarGeneralidades(transportadoraId, origem.id, form, grupoTabelaAlternativa);
      if (resultado?.ok === false) throw resultado.erro || new Error('Erro ao salvar generalidades.');
      setFeedback('ok');
    } catch (e) {
      setFeedback(`erro:${e?.message || 'Erro ao salvar generalidades.'}`);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="tab-panel">
      <div className="tab-panel-header">
        <p>Taxas e generalidades aplicadas a todas as rotas desta origem{grupoTabelaAlternativa ? <> · tabela <strong>{grupoTabelaAlternativa}</strong></> : null}</p>
        {grupoTabelaAlternativa && !generalidadesDoGrupo ? <p className="mini-feedback info">Esta tabela alternativa ainda não tem generalidades próprias — os campos abaixo mostram os valores da tabela principal. Salvar aqui cria uma generalidade específica só para "{grupoTabelaAlternativa}".</p> : null}
      </div>
      <div className="form-grid three generalidades-grid">
        <div className="checkbox-field">
          <label>ICMS</label>
          <div className="checkbox-line"><input type="checkbox" checked={!!form.incideIcms} onChange={(e) => update('incideIcms', e.target.checked)} /> Incide ICMS</div>
        </div>
        {[
          ['aliquotaIcms', 'Alíquota ICMS %'], ['adValorem', 'Ad Valorem (%)'], ['adValoremMinimo', 'Ad Valorem Mínimo (R$)'], ['pedagio', 'Pedágio (R$/100kg)'], ['gris', 'GRIS (%)'], ['grisMinimo', 'GRIS Mínimo (R$)'], ['tas', 'TAS (R$)'], ['ctrc', 'CTRC Emitido (R$)'], ['cubagem', 'Cubagem (kg/m³)'], ['taxaEmergencial', 'Taxa Emergencial (%)'],
        ].map(([key, label]) => <div className="field" key={key}><label>{label}</label><input value={form[key]} onChange={(e) => update(key, e.target.value)} /></div>)}
        <div className="field">
          <label>Tipo de cálculo</label>
          <select value={form.tipoCalculo} onChange={(e) => update('tipoCalculo', e.target.value)}><option value="PERCENTUAL">Percentual</option><option value="FAIXA_DE_PESO">Faixa de Peso</option></select>
          <small>Faixa de Peso soma faixa, excedente e percentual. Percentual usa a regra de maior valor.</small>
        </div>
        <div className="field full-span"><label>Observações</label><input value={form.observacoes} onChange={(e) => update('observacoes', e.target.value)} /></div>
      </div>
      <GeneralidadeCbsIbs />
      <div className="actions-right top-space" style={{ alignItems: 'center', gap: 12 }}>
        {feedback === 'ok' ? <span style={{ color: '#166534', fontWeight: 600, fontSize: 13 }}>✓ Generalidades desta origem salvas diretamente no Supabase.</span> : null}
        {feedback.startsWith('erro:') ? <span style={{ color: '#b91c1c', fontWeight: 600, fontSize: 13 }}>{feedback.slice(5)}</span> : null}
        <button className="btn-primary" onClick={salvar} disabled={salvando || !store.podeEditarTransportadoras} title={!store.podeEditarTransportadoras ? 'Apenas Gestão ou Gestor de Auditoria de Fretes podem alterar transportadoras.' : undefined}>{salvando ? 'Salvando...' : 'Salvar Generalidades'}</button>
      </div>
    </div>
  );
}

const LINHAS_POR_PAGINA = 100;

// Modo rápido: lê rotas/fretes/taxas de UMA origem por página direto do banco,
// com busca no servidor. Não baixa a tabela inteira; é só leitura. Para
// editar/importar/reajustar o usuário carrega tudo (botão "Carregar tudo").
function TabelaPaginadaServidor({ title, secao, origem, grupo, columns, total, onCarregarTudo }) {
  const [busca, setBusca] = useState('');
  const [buscaAplicada, setBuscaAplicada] = useState('');
  const [pagina, setPagina] = useState(1);
  const [estado, setEstado] = useState({ linhas: [], total: 0, carregando: true, erro: '' });
  const execucaoRef = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => { setBuscaAplicada(busca.trim()); setPagina(1); }, 400);
    return () => clearTimeout(timer);
  }, [busca]);

  useEffect(() => { setBusca(''); setBuscaAplicada(''); setPagina(1); }, [origem.id, grupo, secao]);

  useEffect(() => {
    const execucao = execucaoRef.current + 1;
    execucaoRef.current = execucao;
    setEstado((prev) => ({ ...prev, carregando: true, erro: '' }));
    listarLinhasOrigemPaginadoDb({ origemId: origem.id, secao, grupo, busca: buscaAplicada, pagina, tamanho: LINHAS_POR_PAGINA })
      .then((resposta) => {
        if (execucaoRef.current !== execucao) return;
        setEstado({ linhas: resposta.linhas, total: resposta.total, carregando: false, erro: '' });
      })
      .catch((error) => {
        if (execucaoRef.current !== execucao) return;
        setEstado({ linhas: [], total: 0, carregando: false, erro: error?.message || 'Não foi possível ler a tabela.' });
      });
  }, [origem.id, secao, grupo, buscaAplicada, pagina]);

  const totalPaginas = Math.max(1, Math.ceil(estado.total / LINHAS_POR_PAGINA));
  const inicio = (pagina - 1) * LINHAS_POR_PAGINA;

  return (
    <div className="tab-panel">
      <div className="tab-panel-header spaced">
        <p>
          {buscaAplicada
            ? `${estado.total.toLocaleString('pt-BR')} ${title.toLowerCase()}(s) encontrada(s) para "${buscaAplicada}"`
            : `${((estado.carregando && !estado.linhas.length) ? total : estado.total).toLocaleString('pt-BR')} ${title.toLowerCase()}(s) cadastrada(s)`}
        </p>
        <div className="toolbar-wrap compact">
          <button className="btn-secondary" onClick={onCarregarTudo} title="Baixa a tabela inteira para poder editar, importar, exportar e reajustar">Carregar tudo para editar</button>
        </div>
      </div>
      <div className="hint-box">Modo rápido (somente leitura): mostrando {LINHAS_POR_PAGINA} por página direto do banco. Use a busca para achar uma rota específica.</div>
      <input
        type="text"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        placeholder={`Buscar ${title.toLowerCase()} (nome, cidade, IBGE...)`}
        style={{ width: '100%', maxWidth: 420, marginBottom: 10 }}
      />
      {estado.erro ? <div className="mini-feedback error">{estado.erro}</div> : null}
      <div className="table-card" style={{ opacity: estado.carregando ? 0.6 : 1 }}>
        <table>
          <thead><tr>{columns.map((c) => <th key={c.key}>{c.label}</th>)}</tr></thead>
          <tbody>
            {estado.linhas.length ? estado.linhas.map((row) => (
              <tr key={row.id}>
                {columns.map((c) => <td key={c.key}>{c.render ? c.render(row[c.key], row) : (row[c.key] ?? '—')}</td>)}
              </tr>
            )) : <tr><td colSpan={columns.length} className="empty-cell">{estado.carregando ? 'Carregando...' : (buscaAplicada ? 'Nenhum registro encontrado para a busca.' : 'Nenhum registro cadastrado.')}</td></tr>}
          </tbody>
        </table>
      </div>
      {estado.total > LINHAS_POR_PAGINA ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', margin: '10px 0' }}>
          <button className="btn-secondary" disabled={pagina <= 1 || estado.carregando} onClick={() => setPagina(1)}>«</button>
          <button className="btn-secondary" disabled={pagina <= 1 || estado.carregando} onClick={() => setPagina(pagina - 1)}>Anterior</button>
          <span className="status-pill">
            {(inicio + 1).toLocaleString('pt-BR')}–{Math.min(inicio + LINHAS_POR_PAGINA, estado.total).toLocaleString('pt-BR')} de {estado.total.toLocaleString('pt-BR')} · página {pagina} de {totalPaginas}
          </span>
          <button className="btn-secondary" disabled={pagina >= totalPaginas || estado.carregando} onClick={() => setPagina(pagina + 1)}>Próxima</button>
          <button className="btn-secondary" disabled={pagina >= totalPaginas || estado.carregando} onClick={() => setPagina(totalPaginas)}>»</button>
        </div>
      ) : null}
    </div>
  );
}

// Contagem de rotas/fretes de uma origem: usa as linhas em memória quando a
// transportadora foi carregada por completo; senão, a contagem vinda do banco
// no resumo rápido (as linhas só são lidas por página, sob demanda).
function contagemOrigem(origem) {
  const memoria = { rotas: (origem?.rotas || []).length, cotacoes: (origem?.cotacoes || []).length, taxas: (origem?.taxasEspeciais || []).length };
  if (origem?.resumoCarregado && !memoria.rotas && !memoria.cotacoes) {
    return { rotas: origem.totalRotas || 0, cotacoes: origem.totalCotacoes || 0, taxas: origem.totalTaxas || 0 };
  }
  return memoria;
}

// Cobertura simples a partir só das contagens (sem baixar as linhas).
function analiseOrigemPorContagem(origem) {
  const { rotas, cotacoes } = contagemOrigem(origem);
  if (!rotas && !cotacoes) return { cobertura: 'Sem tabela', severidade: 'warn', rotasSemCotacao: [], cotacoesSemRota: [] };
  if (!rotas || !cotacoes) return { cobertura: 'Parcial', severidade: 'warn', rotasSemCotacao: [], cotacoesSemRota: [] };
  return { cobertura: 'Resumo', severidade: 'ok', rotasSemCotacao: [], cotacoesSemRota: [] };
}

function CrudTab({ title, secao, tipoImportacao, origem, transportadora, store, columns, fields, hint, grupoTabelaAlternativa = null }) {
  const podeEditar = store.podeEditarTransportadoras;
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [inconsistenciasOpen, setInconsistenciasOpen] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [feedbackSalvar, setFeedbackSalvar] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [reajustePanelOpen, setReajustePanelOpen] = useState(false);
  const [reajustePercentuais, setReajustePercentuais] = useState({});
  const [aplicandoReajuste, setAplicandoReajuste] = useState(false);
  // `todasAsLinhas` é o array completo (principal + todas as alternativas) da
  // origem — precisa dele intacto pra gerar IDs novos sem colidir com linhas
  // de outro grupo (nextId olha só pro grupo filtrado poderia repetir um id já
  // usado por uma rota/cotação alternativa). `rows` é só o recorte exibido e
  // editado nesta aba: tabela principal (grupo nulo) ou a alternativa escolhida.
  const todasAsLinhas = origem[secao] || [];
  const rows = useMemo(
    () => todasAsLinhas.filter((item) => (item.grupoTabelaAlternativa || null) === (grupoTabelaAlternativa || null)),
    [todasAsLinhas, grupoTabelaAlternativa]
  );
  const inputRef = useRef(null);
  const [filtroTexto, setFiltroTexto] = useState('');
  const composicaoAtualDasLinhas = rows.length && rows.every((item) => (item.composicaoFrete || '') === (rows[0].composicaoFrete || ''))
    ? (rows[0].composicaoFrete || '')
    : '';
  const [composicaoGeral, setComposicaoGeral] = useState(composicaoAtualDasLinhas);

  React.useEffect(() => {
    setComposicaoGeral(composicaoAtualDasLinhas);
  }, [origem.id, composicaoAtualDasLinhas]);

  const salvarComposicaoGeral = () => {
    store.atualizarCampoSecaoOrigem(transportadora.id, origem.id, secao, 'composicaoFrete', composicaoGeral, grupoTabelaAlternativa || null);
    setFeedback({ type: 'ok', text: `Composição aplicada às ${rows.length} cotações desta tabela.` });
  };

  const rowsFiltradas = useMemo(() => {
    const termo = normalizeText(filtroTexto);
    if (!termo) return rows;
    return rows.filter((row) => columns.some((c) => normalizeText(row[c.key]).includes(termo)));
  }, [rows, filtroTexto, columns]);

  // Tabelas grandes (milhares de rotas/fretes): renderiza só uma página por vez.
  // Filtro, exportação e reajuste em massa continuam usando todas as linhas.
  const [paginaLinhas, setPaginaLinhas] = useState(1);
  const totalPaginasLinhas = Math.max(1, Math.ceil(rowsFiltradas.length / LINHAS_POR_PAGINA));
  const paginaLinhasAtual = Math.min(paginaLinhas, totalPaginasLinhas);
  const inicioLinhas = (paginaLinhasAtual - 1) * LINHAS_POR_PAGINA;
  const rowsPagina = useMemo(
    () => rowsFiltradas.slice(inicioLinhas, inicioLinhas + LINHAS_POR_PAGINA),
    [rowsFiltradas, inicioLinhas]
  );
  React.useEffect(() => { setPaginaLinhas(1); }, [origem.id, grupoTabelaAlternativa, filtroTexto, secao]);

  const colunasReajustaveis = columns.filter((c) => c.key !== 'rota');

  const aplicarReajusteEmMassa = () => {
    const ajustes = Object.entries(reajustePercentuais).filter(([, v]) => Number(v));
    if (!ajustes.length) {
      setFeedback({ type: 'warn', text: 'Informe ao menos um percentual para reajustar.' });
      return;
    }
    if (!rows.length) return;

    const resumoAjustes = ajustes.map(([campo, pct]) => {
      const label = colunasReajustaveis.find((c) => c.key === campo)?.label || campo;
      const sinal = Number(pct) > 0 ? '+' : '';
      return `${label}: ${sinal}${pct}%`;
    }).join(', ');
    const ok = window.confirm(`Aplicar reajuste em ${rows.length} registro(s) de ${title.toLowerCase()}?\n\n${resumoAjustes}\n\nEssa ação sobrescreve os valores atuais.`);
    if (!ok) return;

    setAplicandoReajuste(true);
    try {
      store.reajustarSecaoOrigem(transportadora.id, origem.id, secao, Object.fromEntries(ajustes), grupoTabelaAlternativa || null);
      setFeedback({ type: 'ok', text: `Reajuste aplicado em ${rows.length} registro(s).` });
      setReajustePercentuais({});
      setReajustePanelOpen(false);
    } finally {
      setAplicandoReajuste(false);
    }
  };

  const save = (form) => {
    const row = {
      ...editing,
      ...form,
      id: editing?.id ?? nextId(todasAsLinhas),
      // Linha nova entra no grupo que está sendo editado (nulo = tabela
      // principal). Editar uma linha existente preserva o grupo dela.
      grupoTabelaAlternativa: editing ? (editing.grupoTabelaAlternativa || null) : (grupoTabelaAlternativa || null),
    };
    const salvo = store.salvarLinha(transportadora.id, origem.id, secao, row);
    if (salvo === false) {
      setFeedback({ type: 'error', text: 'Não foi salvo: você não tem permissão para editar transportadoras (ou sua sessão expirou). Recarregue a página e tente de novo.' });
      return;
    }
    setModalOpen(false);
    setEditing(null);
  };

  const exportRows = rows.map((row) => ({ ...row, transportadora: transportadora.nome, origem: origem.cidade, codigoUnidade: origem.canal === 'B2C' ? '0001 - B2C' : '0001 - B2B' }));

  const importarArquivo = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parseFileToRows(file, tipoImportacao);
      const payload = buildImportPayload(parsed, tipoImportacao, { transportadora: transportadora.nome, origem: origem.cidade, canal: origem.canal });
      const aplicado = store.importarPayload(payload, tipoImportacao, grupoTabelaAlternativa || null, { transportadoraId: transportadora.id, origemId: origem.id });
      if (!aplicado) {
        setFeedback({ type: 'error', text: 'Importação não foi salva: você não tem permissão para editar transportadoras (ou sua sessão expirou). Recarregue a página e tente de novo.' });
      } else {
        setFeedback({ type: payload.erros.length ? 'warn' : 'ok', text: `${payload.inseridos} registro(s) importado(s)${payload.erros.length ? ` · ${payload.erros.length} erro(s)` : ''}` });
      }
    } catch (error) {
      setFeedback({ type: 'error', text: error.message || 'Erro ao importar arquivo.' });
    }
    event.target.value = '';
  };

  return (
    <div className="tab-panel">
      <div className="tab-panel-header spaced">
        <p>{rows.length} {title.toLowerCase()} cadastrada(s)</p>
        <div className="toolbar-wrap compact">
          <button className="btn-secondary" onClick={() => exportarSecao(tipoImportacao, exportRows, `${origem.cidade}-${tipoImportacao}.xlsx`)}>Exportar</button>
          <button className="btn-secondary" onClick={() => baixarModelo(tipoImportacao)}>Baixar Modelo</button>
          {podeEditar ? <button className="btn-secondary" onClick={() => inputRef.current?.click()}>Importar</button> : null}
          <button className="btn-secondary" onClick={() => setReajustePanelOpen((v) => !v)} disabled={!rows.length || !podeEditar}>
            {reajustePanelOpen ? 'Fechar reajuste' : 'Reajustar em massa'}
          </button>
          {podeEditar ? (
            <button
              className="btn-danger"
              onClick={() => {
                // Fora de um grupo alternativo, comportamento igual a sempre
                // (limpa a seção inteira). Dentro de um grupo alternativo,
                // remove só as linhas daquele grupo — não pode apagar a
                // tabela principal nem as outras alternativas da origem.
                if (!grupoTabelaAlternativa) {
                  store.limparSecaoOrigem(transportadora.id, origem.id, secao);
                } else {
                  rows.forEach((row) => store.removerLinha(transportadora.id, origem.id, secao, row.id));
                }
              }}
            >
              Excluir Tudo
            </button>
          ) : null}
          {podeEditar ? <button className="btn-primary" onClick={() => { setEditing(null); setModalOpen(true); }}>＋ Novo</button> : null}
          <input hidden ref={inputRef} type="file" accept=".xlsx,.xls,.csv" onChange={importarArquivo} />
        </div>
      </div>
      {hint ? <div className="hint-box">{hint}</div> : null}
      {secao === 'cotacoes' ? (
        <div className="hint-box" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontWeight: 700, minWidth: 420 }}>
            Composição geral desta tabela
            <select value={composicaoGeral} onChange={(e) => setComposicaoGeral(e.target.value)}>
              <option value="">Padrão — maior entre peso, percentual e mínimo</option>
              <option value="PESO_MAIS_PERCENTUAL">Excesso/peso + percentual, respeitando o frete mínimo</option>
            </select>
          </label>
          <button className="btn-primary" onClick={salvarComposicaoGeral} disabled={!rows.length || !podeEditar}>Aplicar em todas ({rows.length})</button>
          <span style={{ width: '100%', fontSize: 12, color: '#64748b' }}>A regra geral vale somente para cotações do tipo percentual desta origem; faixas de peso continuam com o cálculo atual. Uma exceção definida dentro de uma linha tem prioridade.</span>
        </div>
      ) : null}
      {feedback ? <div className={`mini-feedback ${feedback.type}`}>{feedback.text}</div> : null}
      <input
        type="text"
        value={filtroTexto}
        onChange={(e) => setFiltroTexto(e.target.value)}
        placeholder={`Filtrar ${title.toLowerCase()} (rota, cidade, IBGE, UF...)`}
        style={{ width: '100%', maxWidth: 420, marginBottom: 10 }}
      />
      {filtroTexto ? <p className="compact">{rowsFiltradas.length} de {rows.length} {title.toLowerCase()} encontrada(s)</p> : null}
      {reajustePanelOpen ? (
        <div className="hint-box" style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-end' }}>
          {colunasReajustaveis.map((c) => (
            <label key={c.key} style={{ display: 'flex', flexDirection: 'column', fontSize: 12, fontWeight: 600, gap: 4 }}>
              {c.label} (%)
              <input
                type="number"
                step="0.1"
                placeholder="0"
                value={reajustePercentuais[c.key] ?? ''}
                onChange={(e) => setReajustePercentuais((prev) => ({ ...prev, [c.key]: e.target.value }))}
                style={{ width: 90 }}
              />
            </label>
          ))}
          <button className="btn-primary" onClick={aplicarReajusteEmMassa} disabled={aplicandoReajuste || !podeEditar}>
            {aplicandoReajuste ? 'Aplicando...' : `Aplicar em ${rows.length} registro(s)`}
          </button>
          <span style={{ fontSize: 12, color: '#64748b', width: '100%' }}>
            Positivo aumenta, negativo reduz (ex.: 5 = +5%, -3 = -3%). Deixe em branco a coluna que não quer mexer.
          </span>
        </div>
      ) : null}
      <div className="table-card">
        <table>
          <thead><tr>{columns.map((c) => <th key={c.key}>{c.label}</th>)}<th></th></tr></thead>
          <tbody>
            {rowsFiltradas.length ? rowsPagina.map((row) => (
              <tr key={row.id}>
                {columns.map((c) => <td key={c.key}>{c.render ? c.render(row[c.key], row) : (row[c.key] ?? '—')}</td>)}
                <td className="row-actions">
                  {podeEditar ? <ActionIcon onClick={() => { setEditing(row); setModalOpen(true); }}>✎</ActionIcon> : null}
                  {podeEditar ? <ActionIcon danger onClick={() => store.removerLinha(transportadora.id, origem.id, secao, row.id)}>🗑</ActionIcon> : null}
                </td>
              </tr>
            )) : <tr><td colSpan={columns.length + 1} className="empty-cell">{filtroTexto ? 'Nenhum registro encontrado para o filtro.' : 'Nenhum registro cadastrado.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {rowsFiltradas.length > LINHAS_POR_PAGINA ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', margin: '10px 0' }}>
          <button className="btn-secondary" disabled={paginaLinhasAtual <= 1} onClick={() => setPaginaLinhas(1)}>«</button>
          <button className="btn-secondary" disabled={paginaLinhasAtual <= 1} onClick={() => setPaginaLinhas(paginaLinhasAtual - 1)}>Anterior</button>
          <span className="status-pill">
            {(inicioLinhas + 1).toLocaleString('pt-BR')}–{Math.min(inicioLinhas + LINHAS_POR_PAGINA, rowsFiltradas.length).toLocaleString('pt-BR')} de {rowsFiltradas.length.toLocaleString('pt-BR')} · página {paginaLinhasAtual} de {totalPaginasLinhas}
          </span>
          <button className="btn-secondary" disabled={paginaLinhasAtual >= totalPaginasLinhas} onClick={() => setPaginaLinhas(paginaLinhasAtual + 1)}>Próxima</button>
          <button className="btn-secondary" disabled={paginaLinhasAtual >= totalPaginasLinhas} onClick={() => setPaginaLinhas(totalPaginasLinhas)}>»</button>
        </div>
      ) : null}
      <LinhaModal open={modalOpen} title={editing ? `Editar ${title}` : `Novo ${title}`} fields={fields} initialValue={editing || fields.reduce((acc, field) => ({ ...acc, [field.name]: field.defaultValue ?? '' }), {})} onSave={save} onClose={() => { setModalOpen(false); setEditing(null); }} />
    </div>
  );
}

function TransportadorasList({ items, onOpen, store }) {
  const [busca, setBusca] = useState('');
  const [cidadeFiltro, setCidadeFiltro] = useState('');
  const [canalFiltro, setCanalFiltro] = useState('');
  const [coberturaFiltro, setCoberturaFiltro] = useState('');
  const [validacaoFiltro, setValidacaoFiltro] = useState('');
  const [tabelaAlternativaFiltro, setTabelaAlternativaFiltro] = useState('');
  const [auditorFiltro, setAuditorFiltro] = useState('');
  const [painelValidacaoOpen, setPainelValidacaoOpen] = useState(false);
  const [historicoOpen, setHistoricoOpen] = useState(false);
  const { vinculosSet, auditoresMap, auditorNomes, repropagarTodosAuditores } = useVinculosEAuditores();
  const [repropagando, setRepropagando] = useState(false);
  const [progressoRepropagacao, setProgressoRepropagacao] = useState(null);
  const [feedbackRepropagacao, setFeedbackRepropagacao] = useState('');

  const repropagarAuditores = async () => {
    setRepropagando(true);
    setFeedbackRepropagacao('');
    setProgressoRepropagacao(null);
    try {
      const resultado = await repropagarTodosAuditores((progresso) => setProgressoRepropagacao(progresso));
      setFeedbackRepropagacao(`${resultado.faturasAtualizadas} fatura(s) receberam auditor a partir de ${resultado.carteiras} carteira(s) ativa(s).`);
    } catch (error) {
      setFeedbackRepropagacao(`Erro: ${error.message || error}`);
    } finally {
      setRepropagando(false);
      setProgressoRepropagacao(null);
    }
  };
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [pagina, setPagina] = useState(1);
  const [autoAtualizando, setAutoAtualizando] = useState(false);
  const [atualizandoResumo, setAtualizandoResumo] = useState(false);
  const refreshInicialRef = useRef(false);
  const autoRefreshRunRef = useRef(0);
  const PAGE_SIZE = 20;
  const cidades = useMemo(() => uniqueCities(items), [items]);
  const canais = useMemo(() => uniqueCanals(items), [items]);

  const filtrados = useMemo(() => {
    const termoBusca = normalizeText(busca);
    const cidadeNormalizada = normalizeText(cidadeFiltro);
    const canalNormalizado = normalizeText(canalFiltro);
    const coberturaNormalizada = normalizeFiltroStatus(coberturaFiltro);

    return items.filter((item) => {
      const resumo = buildResumoTransportadora(item);
      const nomeMatch = !termoBusca || normalizeText(item.nome).includes(termoBusca);
      const cidadeMatch = !cidadeNormalizada || (item.origens || []).some((origem) => normalizeText(origem.cidade) === cidadeNormalizada);
      const canalMatch = !canalNormalizado || (item.origens || []).some((origem) => canaisOrigem(origem).some((canal) => normalizeText(canal) === canalNormalizado));
      const coberturaMatch = !coberturaNormalizada || normalizeFiltroStatus(resumo.cobertura) === coberturaNormalizada;
      const validacaoMatch = !validacaoFiltro || (item.origens || []).some((origem) => (
        validacaoFiltro === 'validadas' ? Boolean(origem.validado) : !origem.validado
      ));
      const temTabelaAlt = transportadoraTemTabelaAlternativa(item);
      const tabelaAlternativaMatch = !tabelaAlternativaFiltro
        || (tabelaAlternativaFiltro === 'com' ? temTabelaAlt : !temTabelaAlt);
      const auditorDoItem = auditoresMap ? (auditoresMap.get(normalizarChave(item.nome)) || '') : '';
      const auditorMatch = !auditorFiltro
        || (auditorFiltro === '__sem__' ? !auditorDoItem : auditorDoItem === auditorFiltro);
      return nomeMatch && cidadeMatch && canalMatch && coberturaMatch && validacaoMatch && tabelaAlternativaMatch && auditorMatch;
    });
  }, [items, busca, cidadeFiltro, canalFiltro, coberturaFiltro, validacaoFiltro, tabelaAlternativaFiltro, auditorFiltro, auditoresMap]);

  // Quantas transportadoras (da lista carregada) cada auditor tem na carteira.
  const contagemPorAuditor = useMemo(() => {
    const mapa = new Map();
    let semAuditor = 0;
    items.forEach((item) => {
      const auditor = auditoresMap ? auditoresMap.get(normalizarChave(item.nome)) : null;
      if (auditor) mapa.set(auditor, (mapa.get(auditor) || 0) + 1);
      else semAuditor += 1;
    });
    return { mapa, semAuditor };
  }, [items, auditoresMap]);

  const totalOrigens = useMemo(() => items.reduce((acc, item) => acc + (item.origens || []).length, 0), [items]);
  const totalOrigensValidadas = useMemo(
    () => items.reduce((acc, item) => acc + (item.origens || []).filter((origem) => origem.validado).length, 0),
    [items]
  );

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / PAGE_SIZE));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const inicioPagina = (paginaAtual - 1) * PAGE_SIZE;
  const visiveis = filtrados.slice(inicioPagina, inicioPagina + PAGE_SIZE);
  const idsVisiveis = visiveis.map((item) => String(item.id)).join('|');

  useEffect(() => {
    setPagina(1);
  }, [busca, cidadeFiltro, canalFiltro, coberturaFiltro, validacaoFiltro, tabelaAlternativaFiltro, auditorFiltro]);

  const atualizarBaseOficial = async () => {
    if (!store?.atualizarResumo || atualizandoResumo) return false;
    setAtualizandoResumo(true);
    const ok = await store.atualizarResumo();
    setAtualizandoResumo(false);
    return ok;
  };

  useEffect(() => {
    if (refreshInicialRef.current) return;
    if (!store?.atualizarResumo || store?.syncStatus?.rascunhoLocal) return;
    refreshInicialRef.current = true;
    atualizarBaseOficial();
  }, [store]);

  useEffect(() => {
    if (!idsVisiveis || !store?.carregarResumoTransportadora || store?.syncStatus?.rascunhoLocal) return undefined;

    const pendentes = visiveis.filter((item) => !item.detalheCarregado && !item.resumoDetalhado);
    if (!pendentes.length) return undefined;

    const runId = autoRefreshRunRef.current + 1;
    autoRefreshRunRef.current = runId;
    let cancelado = false;

    async function atualizarVisiveis() {
      setAutoAtualizando(true);

      // Completa a tela em lotes pequenos para nao disparar 20 consultas
      // pesadas simultaneamente contra o Supabase.
      for (let inicio = 0; inicio < pendentes.length; inicio += 3) {
        if (cancelado || autoRefreshRunRef.current !== runId) break;
        const lote = pendentes.slice(inicio, inicio + 3);
        // eslint-disable-next-line no-await-in-loop
        await Promise.allSettled(lote.map((item) => store.carregarResumoTransportadora(item.id)));
      }

      if (!cancelado && autoRefreshRunRef.current === runId) setAutoAtualizando(false);
    }

    atualizarVisiveis();
    return () => {
      cancelado = true;
    };
  }, [idsVisiveis, store?.syncStatus?.rascunhoLocal]);

  const saveTransportadora = (form) => {
    const { cnpjTexto, ...dados } = form;
    store.salvarTransportadora({ ...editing, ...dados, id: editing?.id ?? nextId(items), origens: editing?.origens ?? [] });
    setModalOpen(false);
    setEditing(null);
  };

  const limparFiltros = () => {
    setBusca('');
    setCidadeFiltro('');
    setCanalFiltro('');
    setCoberturaFiltro('');
    setValidacaoFiltro('');
    setTabelaAlternativaFiltro('');
    setAuditorFiltro('');
  };

  const confirmarRemocaoTransportadora = async (item) => {
    const ok = window.confirm(`Tem certeza que deseja excluir a transportadora ${item?.nome || ''}? Essa ação remove o cadastro da base principal.`);
    if (!ok) return;
    const resultado = await store.removerTransportadora(item.id);
    if (!resultado?.ok) {
      window.alert(resultado?.erro?.message || 'Nao foi possivel excluir a transportadora. O cadastro foi mantido.');
    }
  };

  return (
    <div className="page-shell">
      <div className="page-top between start-mobile">
        <div className="page-header slim"><h1>Transportadoras</h1><p>Gerencie as transportadoras e suas configurações de origem</p></div>
        <div className="toolbar-wrap">
          {autoAtualizando ? <span className="status-pill">Atualizando visíveis...</span> : null}
          {atualizandoResumo || store?.syncStatus?.carregando ? <span className="status-pill">Atualizando base oficial...</span> : null}
          <button className="btn-secondary" onClick={atualizarBaseOficial} disabled={atualizandoResumo || store?.syncStatus?.carregando}>
            {atualizandoResumo || store?.syncStatus?.carregando ? 'Atualizando...' : 'Atualizar base oficial'}
          </button>
          <button className="btn-secondary" onClick={() => {
            visiveis.forEach((item) => store?.carregarTransportadoraCompleta?.(item.id));
          }}>Recarregar visíveis</button>
          <button className="btn-secondary" onClick={() => setPainelValidacaoOpen(true)}>📊 Painel de validação</button>
          <button className="btn-secondary" onClick={() => setHistoricoOpen(true)}>🕘 Histórico de alterações</button>
          <button
            className="btn-secondary"
            disabled={repropagando}
            onClick={repropagarAuditores}
            title="Faturas em aberto sem auditor definido ficam assim quando a carteira foi atribuida depois da fatura existir (ou fora desta tela). Reaplica o auditor de cada carteira ativa nas faturas que ainda estao sem auditor."
          >
            {repropagando
              ? `Repropagando... ${progressoRepropagacao ? `${progressoRepropagacao.carregados}/${progressoRepropagacao.total}` : ''}`
              : '🔁 Repropagar auditores pendentes'}
          </button>
          {store.podeEditarTransportadoras ? <button className="btn-secondary" onClick={() => { setEditing(null); setModalOpen(true); }}>＋ Nova Transportadora</button> : null}
        </div>
      </div>
      {feedbackRepropagacao && <div className="hint-box top-space compact">{feedbackRepropagacao}</div>}

      <div className="table-card filters-card">
        <div className="filters-header">
          <div>
            <strong>Filtros</strong>
            <p>Filtre por transportadora, cidade de origem, canal, status de cobertura e auditor.</p>
          </div>
          <div className="inline-meta">
            <span><strong>{filtrados.length}</strong> transportadora(s)</span>
            <span>Mostrando {visiveis.length ? inicioPagina + 1 : 0}-{Math.min(inicioPagina + PAGE_SIZE, filtrados.length)} de {filtrados.length}</span>
            <span><strong>{totalOrigensValidadas}</strong> de <strong>{totalOrigens}</strong> origem(ns) validada(s)</span>
            {(busca || cidadeFiltro || canalFiltro || coberturaFiltro || validacaoFiltro || tabelaAlternativaFiltro || auditorFiltro) ? <button className="btn-link inline-btn" onClick={limparFiltros}>Limpar filtros</button> : null}
          </div>
        </div>
        <div className="form-grid four filters-grid">
          <div className="field">
            <label>Buscar transportadora</label>
            <input className="search-input search-input-full" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Digite o nome da transportadora..." />
          </div>
          <div className="field">
            <label>Cidade de origem</label>
            <input
              className="search-input search-input-full"
              type="search"
              list="transportadoras-cidades-origem"
              value={cidadeFiltro}
              onChange={(e) => setCidadeFiltro(e.target.value)}
              placeholder="Digite e selecione uma cidade..."
              autoComplete="off"
            />
            <datalist id="transportadoras-cidades-origem">
              {cidades.map((cidade) => <option key={normalizeText(cidade)} value={cidade} />)}
            </datalist>
          </div>
          <div className="field">
            <label>Canal</label>
            <select value={canalFiltro} onChange={(e) => setCanalFiltro(e.target.value)}>
              <option value="">Todos os canais</option>
              {canais.map((canal) => <option key={canal} value={canal}>{canal}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Status da cobertura</label>
            <select value={coberturaFiltro} onChange={(e) => setCoberturaFiltro(e.target.value)}>
              <option value="">Todos</option>
              <option value="Completa">Completa</option>
              <option value="Parcial">Parcial</option>
              <option value="Inconsistente">Inconsistente</option>
              <option value="Sem validação">Sem validação</option>
            </select>
          </div>
          <div className="field">
            <label>Validação de tabela</label>
            <select value={validacaoFiltro} onChange={(e) => setValidacaoFiltro(e.target.value)}>
              <option value="">Todas</option>
              <option value="validadas">Validadas</option>
              <option value="pendentes">Pendentes</option>
            </select>
          </div>
          <div className="field">
            <label>Tabela alternativa</label>
            <select value={tabelaAlternativaFiltro} onChange={(e) => setTabelaAlternativaFiltro(e.target.value)} title="Origens que têm mais de uma tabela cadastrada (principal + alternativa)">
              <option value="">Todas</option>
              <option value="com">Só com tabela alternativa</option>
              <option value="sem">Só sem tabela alternativa</option>
            </select>
          </div>
          <div className="field">
            <label>Auditor</label>
            <select value={auditorFiltro} onChange={(e) => setAuditorFiltro(e.target.value)} disabled={!auditoresMap} title="Mostra só as transportadoras da carteira do auditor escolhido">
              <option value="">{auditoresMap ? 'Todos os auditores' : 'Carregando auditores...'}</option>
              <option value="__sem__">Sem auditor ({contagemPorAuditor.semAuditor})</option>
              {(auditorNomes || []).map((nome) => (
                <option key={nome} value={nome}>{nome} ({contagemPorAuditor.mapa.get(nome) || 0})</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="list-stack">
        {visiveis.length ? visiveis.map((item) => {
          const resumo = buildResumoTransportadora(item);
          const carregandoItem = (store?.syncStatus?.carregandoDetalheIds || [])
            .some((id) => String(id) === String(item.id));
          const cidadesDaTransportadora = uniqueCityNames((item.origens || []).map((origem) => origem.cidade));
          const cardClass = resumo.severidade === 'error'
            ? 'list-card alert-error'
            : resumo.severidade === 'warn'
              ? 'list-card alert-warn'
              : 'list-card';
          return (
            <div key={item.id} className={cardClass} onClick={() => onOpen(item.id)}>
              <div className="list-card-left"><div className="list-icon">🏢</div><div><div className="list-title" style={{display:'flex',alignItems:'center',gap:8,flexWrap:'wrap'}}>{item.nome}{(() => { const cs = [...new Set((item.origens||[]).flatMap(canaisOrigem))]; const temAtacado = cs.includes('ATACADO'); const temB2c = cs.includes('B2C'); return (<>{temAtacado&&<span style={{fontSize:11,fontWeight:700,padding:'2px 8px',borderRadius:999,background:'#dcfce7',color:'#166534'}}>ATACADO</span>}{temB2c&&<span style={{fontSize:11,fontWeight:700,padding:'2px 8px',borderRadius:999,background:'#dbeafe',color:'#1d4ed8'}}>B2C</span>}</>); })()}{transportadoraTemTabelaAlternativa(item) ? <span className="status-pill dark" title="Alguma origem desta transportadora tem tabela alternativa cadastrada" style={{fontSize:11,fontWeight:700,padding:'2px 8px',borderRadius:999,background:'#ede9fe',color:'#6d28d9'}}>🔀 Tabela alternativa</span> : null}</div><div className="list-subtitle">{item.origens.length} origem(ns) cadastrada(s)</div>{cidadesDaTransportadora.length ? <div className="list-meta-text">Cidades: {cidadesDaTransportadora.join(', ')}</div> : null}{carregandoItem ? <div className="list-meta-text" style={{ color: '#1d4ed8', fontWeight: 700 }}>⏳ Atualizando rotas, fretes, taxas e pendências...</div> : item.detalheCarregado && resumo.totalRotas !== undefined ? <div className="list-meta-text">{resumo.totalRotas} rota(s) · {resumo.totalCotacoes || 0} frete(s)</div> : item.resumoDetalhado ? <div className="list-meta-text">{item.origens.reduce((acc, o) => acc + (o.totalRotas || 0), 0).toLocaleString('pt-BR')} rota(s) · {item.origens.reduce((acc, o) => acc + (o.totalCotacoes || 0), 0).toLocaleString('pt-BR')} frete(s)</div> : <div className="list-meta-text" style={{ color: '#64748b' }}>Carregando contagens...</div>}{!carregandoItem && item.detalheCarregado && resumo.severidade !== 'ok' ? <div className="list-warning-text">{resumo.faltandoFrete ? `${resumo.faltandoFrete} rota(s) sem frete` : ''}{resumo.faltandoFrete && resumo.faltandoRota ? ' · ' : ''}{resumo.faltandoRota ? `${resumo.faltandoRota} frete(s) sem rota` : ''}{!resumo.faltandoFrete && !resumo.faltandoRota ? `${resumo.pendencias} origem(ns) com pendência` : ''}</div> : null}</div></div>
              <div className="list-actions" onClick={(e) => e.stopPropagation()}>
                {(() => {
                  const totalOrig = (item.origens || []).length;
                  const validadasOrig = (item.origens || []).filter((o) => o.validado).length;
                  return (
                    <span style={{
                      fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 999,
                      background: totalOrig && validadasOrig === totalOrig ? '#dcfce7' : '#f1f5f9',
                      color: totalOrig && validadasOrig === totalOrig ? '#166534' : '#64748b',
                    }}>
                      {validadasOrig}/{totalOrig} validado(s)
                    </span>
                  );
                })()}
                {vinculosSet ? (
                  vinculosSet.has(normalizarChave(item.nome)) ? (
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 999, background: '#dcfce7', color: '#166534' }}>🔗 Com vínculo</span>
                  ) : (
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 999, background: '#fee2e2', color: '#b91c1c' }}>⚠ Sem vínculo</span>
                  )
                ) : null}
                {auditoresMap ? (
                  <span style={{
                    fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 999,
                    background: auditoresMap.get(normalizarChave(item.nome)) ? '#dbeafe' : '#f1f5f9',
                    color: auditoresMap.get(normalizarChave(item.nome)) ? '#1d4ed8' : '#64748b',
                  }}>
                    👤 {auditoresMap.get(normalizarChave(item.nome)) || 'Sem auditor'}
                  </span>
                ) : null}
                <span className="status-pill dark">{item.status}</span>
                {store.podeEditarTransportadoras ? <ActionIcon onClick={() => { setEditing(item); setModalOpen(true); }}>✎</ActionIcon> : null}
                {store.podeEditarTransportadoras ? <ActionIcon danger onClick={() => confirmarRemocaoTransportadora(item)}>🗑</ActionIcon> : null}
              </div>
            </div>
          );
        }) : (
          <div className="table-card empty-filter-card">
            <strong>Nenhuma transportadora encontrada</strong>
            <p>Tente ajustar os filtros de cidade, status ou o nome pesquisado.</p>
          </div>
        )}
      </div>

      {filtrados.length > PAGE_SIZE ? (
        <div className="toolbar-wrap top-space" style={{ justifyContent: 'center' }}>
          <button className="btn-secondary" disabled={paginaAtual <= 1} onClick={() => setPagina((prev) => Math.max(1, prev - 1))}>Anterior</button>
          <span className="status-pill">Página {paginaAtual} de {totalPaginas}</span>
          <button className="btn-secondary" disabled={paginaAtual >= totalPaginas} onClick={() => setPagina((prev) => Math.min(totalPaginas, prev + 1))}>Próxima</button>
        </div>
      ) : null}
      <TransportadoraModal open={modalOpen} initialValue={editing} onSave={saveTransportadora} onClose={() => { setModalOpen(false); setEditing(null); }} />
      <PainelValidacaoModal open={painelValidacaoOpen} items={items} onClose={() => setPainelValidacaoOpen(false)} onOpenTransportadora={onOpen} vinculosSet={vinculosSet} auditoresMap={auditoresMap} store={store} />
      <HistoricoAlteracoesModal open={historicoOpen} onClose={() => setHistoricoOpen(false)} />
    </div>
  );
}

function HistoricoAlteracoesModal({ open, onClose }) {
  const [registros, setRegistros] = useState([]);
  const [carregando, setCarregando] = useState(false);

  useEffect(() => {
    if (!open) return;
    let ativo = true;
    setCarregando(true);
    listarHistoricoAlteracoesTransportadoras({ limite: 200 }).then((linhas) => {
      if (ativo) {
        setRegistros(linhas);
        setCarregando(false);
      }
    });
    return () => {
      ativo = false;
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 720 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Histórico de alterações</h2>
          <button className="btn-close" onClick={onClose}>×</button>
        </div>
        <p style={{ color: 'var(--text-muted, #64748b)' }}>
          Quem mexeu no cadastro de transportadoras: importações, salvamentos, validações e exclusões.
        </p>
        <div style={{ maxHeight: 480, overflowY: 'auto' }}>
          <table className="tabela-simples" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>Usuário</th>
                <th style={{ textAlign: 'left' }}>Ação</th>
                <th style={{ textAlign: 'left' }}>Transportadora</th>
                <th style={{ textAlign: 'left' }}>Quando</th>
              </tr>
            </thead>
            <tbody>
              {carregando && (
                <tr><td colSpan={4} style={{ padding: '16px 0', color: 'var(--text-muted, #64748b)' }}>Carregando...</td></tr>
              )}
              {!carregando && registros.length === 0 && (
                <tr><td colSpan={4} style={{ padding: '16px 0', color: 'var(--text-muted, #64748b)' }}>Nenhuma alteração registrada ainda.</td></tr>
              )}
              {registros.map((registro) => (
                <tr key={registro.id}>
                  <td>
                    <strong>{registro.usuario_nome}</strong>
                    <div style={{ fontSize: 12, color: 'var(--text-muted, #64748b)' }}>{registro.usuario_email}</div>
                  </td>
                  <td>{registro.detalhe || registro.tipo}</td>
                  <td>{registro.transportadora_nome || '-'}</td>
                  <td>{new Date(registro.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function CnpjsAdicionaisTransportadoraSection({ transportadora, podeEditar }) {
  const [itens, setItens] = useState([]);
  const [contagens, setContagens] = useState({});
  const [cnpj, setCnpj] = useState('');
  const [descricao, setDescricao] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [feedback, setFeedback] = useState('');

  const carregar = async () => {
    if (!transportadora?.id) return;
    setCarregando(true);
    try {
      const lista = await listarCnpjsAdicionaisTransportadora(transportadora.id);
      setItens(lista);
      contarVinculosPorRaiz(lista.map((item) => item.cnpj_raiz)).then(setContagens).catch(() => setContagens({}));
    } catch (error) {
      setFeedback(error.message || 'Não foi possível carregar os CNPJs adicionais.');
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => { carregar(); }, [transportadora?.id]);

  const adicionar = async () => {
    const normalizado = normalizarCnpj(cnpj);
    if (!cnpjPreenchidoValido(normalizado)) return setFeedback('Informe um CNPJ válido.');
    if (normalizado === normalizarCnpj(transportadora.cnpj)) return setFeedback('Este já é o CNPJ principal da transportadora.');
    setCarregando(true);
    setFeedback('');
    try {
      await adicionarCnpjTransportadora(transportadora.id, normalizado, descricao);
      setCnpj('');
      setDescricao('');
      await carregar();
      setFeedback('CNPJ adicional salvo. Novas conciliações do SAP e recálculos da auditoria de CT-es já considerarão este vínculo.');
    } catch (error) {
      setFeedback(error.message || 'Erro ao adicionar CNPJ.');
      setCarregando(false);
    }
  };

  const remover = async (item) => {
    if (!window.confirm(`Remover o CNPJ ${formatarCnpj(item.cnpj)} desta transportadora?`)) return;
    setCarregando(true);
    try {
      await removerCnpjTransportadora(item.id);
      await carregar();
      setFeedback('CNPJ adicional removido.');
    } catch (error) {
      setFeedback(error.message || 'Erro ao remover CNPJ.');
      setCarregando(false);
    }
  };

  return (
    <div className="panel-card top-space">
      <div className="panel-title">CNPJs adicionais para vínculo</div>
      <p className="compact">Cadastre outros CNPJs desta transportadora. O CNPJ adicional vale para pagamentos (SAP) e para CT-es na auditoria. O vínculo é pela raiz do CNPJ (8 primeiros dígitos): filiais da mesma raiz entram automaticamente. Nunca há vínculo por aproximação de nome, e a mesma raiz não pode estar em duas transportadoras.</p>
      <div className="summary-strip top-space-sm" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
        <div><span>CNPJ principal</span><strong>{formatarCnpj(transportadora.cnpj) || '-'}</strong></div>
        <div><span>CNPJs adicionais</span><strong>{itens.length}</strong></div>
      </div>
      {itens.length ? <div className="list-stack top-space-sm">
        {itens.map((item) => <div key={item.id} className="list-card" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
          <div>
            <strong>{formatarCnpj(item.cnpj)}</strong>{item.descricao ? <span className="list-subtitle" style={{ marginLeft: 8 }}>{item.descricao}</span> : null}
            <div className="list-subtitle">Raiz {item.cnpj_raiz} · {contagens[item.cnpj_raiz] ? `${contagens[item.cnpj_raiz].ctes} CT-es · ${contagens[item.cnpj_raiz].pagamentos} pagamentos vinculados` : 'contando vínculos...'}</div>
          </div>
          {podeEditar ? <button type="button" className="btn-link" onClick={() => remover(item)} disabled={carregando}>Remover</button> : null}
        </div>)}
      </div> : <div className="footer-note top-space-sm">Nenhum CNPJ adicional cadastrado.</div>}
      {podeEditar ? <div className="toolbar-wrap top-space-sm">
        <input value={cnpj} onChange={(event) => setCnpj(formatarCnpj(event.target.value))} placeholder="00.000.000/0000-00" maxLength={18} />
        <input value={descricao} onChange={(event) => setDescricao(event.target.value)} placeholder="Descrição opcional, ex.: filial SAP" />
        <button type="button" className="btn-primary" onClick={adicionar} disabled={carregando || !cnpjPreenchidoValido(cnpj)}>{carregando ? 'Salvando...' : 'Adicionar CNPJ'}</button>
      </div> : null}
      {feedback ? <div className="mini-feedback info top-space-sm">{feedback}</div> : null}
    </div>
  );
}

function TabelasFisicasSection({ transportadora, podeEditar, sessaoNome }) {
  const [itens, setItens] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [secaoAberta, setSecaoAberta] = useState(false);
  const [observacao, setObservacao] = useState('');
  const [origemUpload, setOrigemUpload] = useState('');
  const [dataDocumento, setDataDocumento] = useState('');
  const inputRef = useRef(null);
  const origens = (transportadora?.origens || []).map((o) => o.cidade).filter(Boolean);
  const origensUnicas = [...new Set(origens)].sort((a, b) => a.localeCompare(b, 'pt-BR'));

  const carregar = async () => {
    if (!transportadora?.id) return;
    setCarregando(true);
    try {
      const lista = await listarTabelasFisicas(transportadora.id);
      setItens(lista);
    } catch (error) {
      setFeedback(error.message || 'Erro ao carregar tabelas.');
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    setItens(null);
    setFeedback('');
    setObservacao('');
    setOrigemUpload('');
    setDataDocumento('');
    setSecaoAberta(false);
    carregar();
  }, [transportadora?.id]);

  const enviar = async (event) => {
    const arquivos = Array.from(event.target.files || []);
    if (!arquivos.length) return;
    event.target.value = '';
    setCarregando(true);
    const erros = [];
    for (const arquivo of arquivos) {
      setFeedback(`Enviando "${arquivo.name}"...`);
      try {
        // eslint-disable-next-line no-await-in-loop
        await enviarTabelaFisica(transportadora.id, transportadora.nome, arquivo, {
          observacao,
          enviadoPor: sessaoNome || '',
          origem: origemUpload,
          dataDocumento,
        });
      } catch (error) {
        erros.push(`${arquivo.name}: ${error.message}`);
      }
    }
    setObservacao('');
    setOrigemUpload('');
    setDataDocumento('');
    await carregar();
    if (erros.length) {
      setFeedback(`Erro: ${erros.join(' | ')}`);
    } else {
      setFeedback(`${arquivos.length === 1 ? `"${arquivos[0].name}" salvo` : `${arquivos.length} arquivos salvos`} com sucesso.`);
    }
  };

  const remover = async (item) => {
    if (!window.confirm(`Remover "${item.nome_arquivo}"? Essa ação não pode ser desfeita.`)) return;
    setCarregando(true);
    try {
      await removerTabelaFisica(item.id, item.caminho_storage);
      await carregar();
      setFeedback(`"${item.nome_arquivo}" removido.`);
    } catch (error) {
      setFeedback(error.message || 'Erro ao remover arquivo.');
      setCarregando(false);
    }
  };

  const abrir = (item) => {
    const url = urlTabelaFisica(item.caminho_storage);
    if (url) window.open(url, '_blank');
  };

  const total = itens?.length ?? null;

  return (
    <div className="form-card" style={{ marginTop: 12, padding: 16, background: '#f8fafc', borderRadius: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div>
          <strong style={{ fontSize: '0.9rem' }}>Tabelas originais</strong>
          {total !== null && total > 0 ? <span style={{ marginLeft: 8, fontSize: 12, color: 'var(--muted)' }}>{total} arquivo(s)</span> : null}
        </div>
        <button
          type="button"
          className="btn-secondary"
          style={{ fontSize: 12 }}
          onClick={() => setSecaoAberta((v) => !v)}
        >
          {secaoAberta ? 'Recolher' : total ? 'Ver arquivos' : 'Anexar tabela'}
        </button>
      </div>
      {secaoAberta ? (
        <div style={{ marginTop: 12 }}>
          <p style={{ fontSize: 12, color: 'var(--muted)', margin: '0 0 12px' }}>
            Arquivos originais da transportadora (PDF, XLS, XLSX etc.). Use para consultar ou enviar para a IA comparar com o cadastro.
          </p>
          {carregando && !itens ? <div style={{ fontSize: 12, color: 'var(--muted)' }}>Carregando...</div> : null}
          {itens && itens.length === 0 && !carregando ? <div style={{ fontSize: 12, color: 'var(--muted)' }}>Nenhuma tabela original cadastrada ainda.</div> : null}
          {itens && itens.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
              {itens.map((item) => (
                <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: '#fff', border: '1px solid var(--border)', borderRadius: 6 }}>
                  <span style={{ fontSize: 18 }}>{/pdf/i.test(item.tipo_mime || '') ? '📄' : /sheet|excel|xls/i.test(item.tipo_mime || '') ? '📊' : '📎'}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {item.origem ? <span style={{ marginRight: 6, fontSize: 11, fontWeight: 700, padding: '1px 7px', borderRadius: 999, background: '#e0f2fe', color: '#0369a1' }}>{item.origem}</span> : null}
                      {item.nome_arquivo}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {item.data_documento ? `Vigência ${new Date(item.data_documento + 'T12:00:00').toLocaleDateString('pt-BR')} · ` : ''}
                      {`Upload ${item.enviado_em ? new Date(item.enviado_em).toLocaleDateString('pt-BR') : ''}`}
                      {item.enviado_por ? ` por ${item.enviado_por}` : ''}
                      {item.tamanho_bytes ? ` · ${formatarTamanho(item.tamanho_bytes)}` : ''}
                      {item.observacao ? ` · ${item.observacao}` : ''}
                    </div>
                  </div>
                  <button type="button" className="btn-link inline-btn" onClick={() => abrir(item)}>Abrir</button>
                  {podeEditar ? <button type="button" className="btn-link inline-btn" style={{ color: 'var(--danger)' }} onClick={() => remover(item)}>Remover</button> : null}
                </div>
              ))}
            </div>
          ) : null}
          {podeEditar ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {origensUnicas.length > 0 ? (
                  <select
                    value={origemUpload}
                    onChange={(e) => setOrigemUpload(e.target.value)}
                    style={{ fontSize: 13, padding: '5px 10px', border: '1px solid var(--border)', borderRadius: 4, minWidth: 140 }}
                    disabled={carregando}
                  >
                    <option value="">Origem *</option>
                    {origensUnicas.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : (
                  <input
                    type="text"
                    placeholder="Origem *"
                    value={origemUpload}
                    onChange={(e) => setOrigemUpload(e.target.value)}
                    style={{ fontSize: 13, padding: '5px 10px', border: '1px solid var(--border)', borderRadius: 4, minWidth: 140 }}
                    disabled={carregando}
                  />
                )}
                <input
                  type="date"
                  title="Data do documento (vigência ou emissão)"
                  value={dataDocumento}
                  onChange={(e) => setDataDocumento(e.target.value)}
                  style={{ fontSize: 13, padding: '5px 10px', border: '1px solid var(--border)', borderRadius: 4 }}
                  disabled={carregando}
                />
                <input
                  type="text"
                  placeholder="Observação (opcional)"
                  value={observacao}
                  onChange={(e) => setObservacao(e.target.value)}
                  style={{ flex: 1, minWidth: 160, fontSize: 13, padding: '5px 10px', border: '1px solid var(--border)', borderRadius: 4 }}
                  disabled={carregando}
                />
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input ref={inputRef} type="file" hidden multiple accept=".pdf,.xls,.xlsx,.xlsm,.csv,.zip,.rar,.doc,.docx" onChange={enviar} />
                <button
                  type="button"
                  className="btn-primary"
                  style={{ fontSize: 13 }}
                  disabled={carregando || !origemUpload.trim()}
                  title={!origemUpload.trim() ? 'Selecione a origem antes de anexar' : undefined}
                  onClick={() => inputRef.current?.click()}
                >
                  {carregando ? 'Enviando...' : '＋ Anexar arquivo'}
                </button>
              </div>
            </div>
          ) : null}
          {feedback ? <div className={`mini-feedback ${feedback.includes('Erro') || feedback.includes('erro') ? 'error' : 'info'} top-space`} style={{ marginTop: 8 }}>{feedback}</div> : null}
        </div>
      ) : null}
    </div>
  );
}

function LotacaoTransportadoraSection({
  transportadora,
  podeEditar,
  sessaoNome,
  vinculos,
  auditorAtual,
  auditorNomes,
  onSalvarAuditor,
  onRecarregarVinculos,
  onAdicionarVinculo,
  onRemoverVinculo,
}) {
  const [tabela, setTabela] = useState(null);
  const [arquivo, setArquivo] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [feedback, setFeedback] = useState('');
  const [tabelasDisponiveis, setTabelasDisponiveis] = useState([]);
  const [buscaTabela, setBuscaTabela] = useState('');
  const [tabelaParaVincularId, setTabelaParaVincularId] = useState('');
  const [secaoAberta, setSecaoAberta] = useState(false);
  const [validacaoOpen, setValidacaoOpen] = useState(false);
  const [tabelaAberta, setTabelaAberta] = useState(false);
  const [buscaCombinacao, setBuscaCombinacao] = useState('');
  const inputRef = useRef(null);
  const configurado = lotacaoSupabaseConfigurado();
  const origemValidacao = useMemo(() => (tabela ? {
    cidade: 'Lotação',
    canal: 'LOTAÇÃO',
    modalidadeLotacao: true,
    linhas: tabela.linhas || [],
  } : null), [tabela]);

  const carregar = async () => {
    if (!configurado || !transportadora?.nome) {
      setCarregando(false);
      return;
    }
    setCarregando(true);
    try {
      const [resposta, disponiveis] = await Promise.all([
        carregarTabelasLotacaoTransportadoraSupabase(transportadora.nome),
        listarTabelasLotacaoTransportadorasSupabase(),
      ]);
      setTabela(resposta.tabelas?.[0] || null);
      setTabelasDisponiveis(disponiveis || []);
    } catch (error) {
      setFeedback(error.message || 'Não foi possível consultar a tabela de lotação.');
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    setTabela(null);
    setArquivo(null);
    setFeedback('');
    setBuscaTabela('');
    setTabelaParaVincularId('');
    setSecaoAberta(false);
    carregar();
  }, [transportadora?.id, transportadora?.nome, configurado]);

  const importar = async () => {
    if (!arquivo || !configurado) return;
    setCarregando(true);
    setFeedback('Lendo e salvando as combinações de lotação...');
    try {
      const novaTabela = await importarTabelaLotacao(arquivo, {
        tipo: 'TRANSPORTADORA',
        nomePadrao: transportadora.nome,
      });
      await salvarTabelaLotacaoSupabase(novaTabela);
      setArquivo(null);
      if (inputRef.current) inputRef.current.value = '';
      await carregar();
      setFeedback(`Tabela de lotação salva com ${novaTabela.linhas.length.toLocaleString('pt-BR')} combinação(ões). Ela já está disponível em Tabelas Lotação.`);
    } catch (error) {
      setFeedback(error.message || 'Erro ao importar a tabela de lotação.');
      setCarregando(false);
    }
  };

  const remover = async () => {
    if (!tabela || !window.confirm(`Excluir a tabela de lotação de ${transportadora.nome}?`)) return;
    setCarregando(true);
    setFeedback('');
    try {
      await removerTabelaLotacaoSupabase(tabela.id);
      setTabela(null);
      setFeedback('Tabela de lotação removida.');
    } catch (error) {
      setFeedback(error.message || 'Erro ao remover a tabela de lotação.');
    } finally {
      setCarregando(false);
    }
  };

  const opcoesVinculo = tabelasDisponiveis.filter((item) => {
    if (item.id === tabela?.id) return false;
    const busca = buscaTabela.trim().toLocaleLowerCase('pt-BR');
    return !busca || String(item.nome || '').toLocaleLowerCase('pt-BR').includes(busca);
  });

  const vincularExistente = async () => {
    const escolhida = tabelasDisponiveis.find((item) => item.id === tabelaParaVincularId);
    if (!escolhida) return;
    const mensagem = tabela
      ? `Substituir o vínculo atual pela tabela "${escolhida.nome}"? A tabela escolhida passará a usar o nome oficial "${transportadora.nome}".`
      : `Vincular a tabela "${escolhida.nome}" a ${transportadora.nome}? Ela passará a usar o nome oficial da transportadora, sem alterar suas rotas e valores.`;
    if (!window.confirm(mensagem)) return;

    setCarregando(true);
    setFeedback('Vinculando a tabela existente...');
    try {
      await vincularTabelaLotacaoTransportadoraSupabase(escolhida.id, transportadora.nome);
      setTabelaParaVincularId('');
      setBuscaTabela('');
      await carregar();
      setFeedback('Tabela existente vinculada com sucesso. Nenhuma rota precisou ser reimportada.');
    } catch (error) {
      setFeedback(error.message || 'Erro ao vincular a tabela de lotação.');
      setCarregando(false);
    }
  };

  const alterarValidacao = async (validado) => {
    if (!tabela) return;
    setCarregando(true);
    setFeedback('');
    try {
      await marcarTabelaLotacaoValidadaSupabase(tabela.id, validado, sessaoNome);
      await carregar();
      setValidacaoOpen(false);
      setFeedback(validado ? 'Tabela de lotação validada com sucesso.' : 'Validação da tabela de lotação removida.');
    } catch (error) {
      setFeedback(error.message || 'Erro ao alterar a validação da tabela de lotação.');
      setCarregando(false);
    }
  };

  const linhasVisiveis = useMemo(() => {
    const busca = buscaCombinacao.trim().toLocaleLowerCase('pt-BR');
    const linhas = Array.isArray(tabela?.linhas) ? tabela.linhas : [];
    if (!busca) return linhas;
    return linhas.filter((linha) => [
      linha.origem,
      linha.ufOrigem,
      linha.destino,
      linha.ufDestino,
      linha.tipo,
      linha.transportadora,
    ].some((valor) => String(valor || '').toLocaleLowerCase('pt-BR').includes(busca)));
  }, [tabela, buscaCombinacao]);

  return (
    <div className="panel-card top-space">
      <div className="page-top between" style={{ alignItems: 'flex-start', gap: 16 }}>
        <div>
          <div className="panel-title" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            Lotação
            {tabela ? <span className="status-pill" style={{ background: '#fef3c7', color: '#92400e' }}>Tabela ativa</span> : null}
            {tabela ? <button
              type="button"
              className="btn-link inline-btn"
              disabled={!podeEditar || carregando}
              onClick={() => (tabela.validado ? alterarValidacao(false) : setValidacaoOpen(true))}
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: '3px 8px',
                borderRadius: 999,
                background: tabela.validado ? '#dcfce7' : '#f1f5f9',
                color: tabela.validado ? '#166534' : '#64748b',
              }}
            >
              {tabela.validado ? '✓ Validada' : 'Pendente de validação'}
            </button> : null}
          </div>
          {secaoAberta && tabela?.validado && tabela.validadoEm ? <div className="footer-note">Validada por {tabela.validadoPor || 'Não identificado'} em {new Date(tabela.validadoEm).toLocaleDateString('pt-BR')}</div> : null}
          {secaoAberta ? <p className="compact">
            Lotação não exige uma origem fixa. O arquivo pode conter várias combinações de origem, destino e tipo de veículo.
            Ao salvar aqui, a tela Tabelas Lotação passa a usar esta tabela automaticamente.
          </p> : null}
        </div>
        <div className="toolbar-wrap" style={{ justifyContent: 'flex-end' }}>
          {secaoAberta && tabela && podeEditar ? <button type="button" className="btn-link" onClick={remover} disabled={carregando}>Excluir tabela</button> : null}
          <button type="button" className="btn-secondary" onClick={() => setSecaoAberta((aberta) => !aberta)} aria-expanded={secaoAberta}>
            {secaoAberta ? 'Recolher lotação' : tabela ? 'Expandir lotação' : 'Cadastrar lotação'}
          </button>
        </div>
      </div>

      {secaoAberta ? <>
      {carregando && !tabela ? <div className="footer-note">Carregando tabela de lotação...</div> : null}
      {tabela ? (
        <>
          <div className="summary-strip top-space-sm">
            <div><span>Combinações</span><strong>{Number(tabela.totalLinhas || tabela.linhas?.length || 0).toLocaleString('pt-BR')}</strong></div>
            <div><span>Origens</span><strong>{Number(tabela.origens || 0).toLocaleString('pt-BR')}</strong></div>
            <div><span>Destinos</span><strong>{Number(tabela.destinos || 0).toLocaleString('pt-BR')}</strong></div>
            <div><span>Arquivo</span><strong>{tabela.fileName || '-'}</strong></div>
          </div>
          <div className="top-space-sm">
            <button type="button" className="btn-secondary" onClick={() => setTabelaAberta((aberta) => !aberta)}>
              {tabelaAberta ? 'Ocultar combinações' : `Ver tabela de lotação (${Number(tabela.linhas?.length || 0).toLocaleString('pt-BR')})`}
            </button>
          </div>
          {tabelaAberta ? (
            <div className="top-space-sm">
              <input
                className="search-input"
                style={{ maxWidth: 420 }}
                value={buscaCombinacao}
                onChange={(event) => setBuscaCombinacao(event.target.value)}
                placeholder="Buscar origem, destino ou tipo de veículo..."
              />
              <div className="sim-analise-tabela-wrap top-space-sm" style={{ maxHeight: 420, overflow: 'auto' }}>
                <table className="sim-analise-tabela">
                  <thead>
                    <tr>
                      <th>Origem</th>
                      <th>UF</th>
                      <th>Destino</th>
                      <th>UF</th>
                      <th>Tipo de veículo</th>
                      <th>KM</th>
                      <th>Prazo</th>
                      <th>Pedágio</th>
                      <th>Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {linhasVisiveis.map((linha, index) => (
                      <tr key={linha.id || `${linha.chave}-${index}`}>
                        <td><strong>{linha.origem || '-'}</strong></td>
                        <td>{linha.ufOrigem || '-'}</td>
                        <td><strong>{linha.destino || '-'}</strong></td>
                        <td>{linha.ufDestino || '-'}</td>
                        <td>{linha.tipo || '-'}</td>
                        <td>{linha.km ?? '-'}</td>
                        <td>{linha.prazo || '-'}</td>
                        <td>{linha.pedagio !== null && linha.pedagio !== undefined && Number.isFinite(Number(linha.pedagio)) ? Number(linha.pedagio).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '-'}</td>
                        <td><strong>{linha.valor !== null && linha.valor !== undefined && Number.isFinite(Number(linha.valor)) ? Number(linha.valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : '-'}</strong></td>
                      </tr>
                    ))}
                    {!linhasVisiveis.length ? <tr><td colSpan={9}>Nenhuma combinação encontrada.</td></tr> : null}
                  </tbody>
                </table>
              </div>
              <div className="footer-note">{linhasVisiveis.length.toLocaleString('pt-BR')} combinação(ões) exibida(s).</div>
            </div>
          ) : null}
        </>
      ) : !carregando ? <div className="footer-note">Nenhuma tabela de lotação vinculada a esta transportadora.</div> : null}

      {podeEditar ? (
        <div className="top-space-sm">
          {!tabela ? <div className="hint-box">
            <strong>Vincular cadastro existente</strong>
            <div className="top-space-sm">
              <input
                className="search-input"
                style={{ maxWidth: 420, width: '100%' }}
                value={buscaTabela}
                onChange={(event) => setBuscaTabela(event.target.value)}
                placeholder={`Buscar entre ${tabelasDisponiveis.length} tabela(s) de lotação...`}
              />
              <div className="list-stack top-space-sm" style={{ maxHeight: 240, overflowY: 'auto' }}>
                {opcoesVinculo.slice(0, 20).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={tabelaParaVincularId === item.id ? 'list-card selected' : 'list-card'}
                    style={{ width: '100%', textAlign: 'left', cursor: 'pointer', padding: '10px 12px' }}
                    onClick={() => setTabelaParaVincularId(item.id)}
                  >
                    <strong>{item.nome}</strong>
                    <span className="list-subtitle" style={{ marginLeft: 8 }}>
                      {Number(item.totalLinhas || 0).toLocaleString('pt-BR')} combinações
                    </span>
                  </button>
                ))}
                {!opcoesVinculo.length ? <div className="footer-note">Nenhuma tabela encontrada para essa busca.</div> : null}
                {opcoesVinculo.length > 20 ? <div className="footer-note">Digite parte do nome para refinar os {opcoesVinculo.length} resultados.</div> : null}
              </div>
              <div className="toolbar-wrap top-space-sm">
              <button type="button" className="btn-secondary" onClick={vincularExistente} disabled={!tabelaParaVincularId || carregando || !configurado}>
                Vincular a esta transportadora
              </button>
              </div>
            </div>
          </div> : null}
          <div className="toolbar-wrap top-space-sm">
            <input ref={inputRef} type="file" accept=".xlsx,.xls,.xlsm" onChange={(event) => setArquivo(event.target.files?.[0] || null)} />
            <button type="button" className="btn-primary" onClick={importar} disabled={!arquivo || carregando || !configurado}>
              {carregando ? 'Processando...' : tabela ? 'Substituir tabela de lotação' : 'Cadastrar nova tabela de lotação'}
            </button>
          </div>
        </div>
      ) : null}
      {!configurado ? <div className="mini-feedback error top-space-sm">Supabase não está configurado neste ambiente.</div> : null}
      {feedback ? <div className="mini-feedback info top-space-sm">{feedback}</div> : null}
      </> : null}
      <ConfirmarValidacaoModal
        open={validacaoOpen}
        transportadora={transportadora}
        origem={origemValidacao}
        vinculos={vinculos || []}
        auditorAtual={auditorAtual}
        auditorNomes={auditorNomes || []}
        onSalvarAuditor={onSalvarAuditor}
        onRecarregarVinculos={onRecarregarVinculos}
        onAdicionarVinculo={onAdicionarVinculo}
        onRemoverVinculo={onRemoverVinculo}
        onConfirmar={() => alterarValidacao(true)}
        onClose={() => setValidacaoOpen(false)}
      />
    </div>
  );
}

function OrigensList({ transportadora, onBack, onOpenOrigin, store, sessao }) {
  const [busca, setBusca] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [inconsistenciasOpen, setInconsistenciasOpen] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [feedbackSalvar, setFeedbackSalvar] = useState('');
  const [origemConfirmando, setOrigemConfirmando] = useState(null);
  // null = fechado; objeto = modal de chamado AMD aberto (com origem/canal ja preenchidos)
  const [chamadoAmd, setChamadoAmd] = useState(null);
  const [feedbackChamado, setFeedbackChamado] = useState('');
  // null = fechado; objeto = origem escolhida para mover de transportadora
  const [origemTransferindo, setOrigemTransferindo] = useState(null);
  const [unificarOpen, setUnificarOpen] = useState(false);
  const [salvandoOrigemId, setSalvandoOrigemId] = useState(null);
  const [testandoTabela, setTestandoTabela] = useState(false);
  const [resultadoTeste, setResultadoTeste] = useState(null);
  const { vinculosDaTransportadora, carteiraDaTransportadora, auditorNomes, salvarAuditor, analisarAntesDeSalvar, recarregarVinculos, adicionarVinculo, removerVinculo } = useVinculosEAuditores();
  const podeEditar = store.podeEditarTransportadoras;
  const tituloSemPermissao = 'Apenas Gestão ou Gestor de Auditoria de Fretes podem alterar transportadoras.';

  // Ao abrir a transportadora: generalidades + contagens na hora (sem baixar
  // milhares de rotas/fretes). As linhas são lidas por página, sob demanda.
  useEffect(() => {
    if (transportadora?.detalheCarregado || transportadora?.resumoDetalhado) return;
    store.carregarResumoTransportadora?.(transportadora.id);
  }, [transportadora?.id]);

  // Mesma pergunta de 2 etapas que existe no Centro de Gestores, agora tambem
  // aqui: sem isso, atribuir auditor pela tela de Transportadoras nunca
  // perguntava nada, so preenchia faturas vazias silenciosamente.
  const confirmarESalvarAuditor = async (nomeTransportadora, auditorNome) => {
    const impacto = await analisarAntesDeSalvar(nomeTransportadora, auditorNome);
    let transferirAbertas = true;
    if (impacto.abertasComOutroAuditor > 0) {
      transferirAbertas = window.confirm(
        `${impacto.abertasComOutroAuditor} fatura(s) aberta(s) desta transportadora já têm outro auditor.\n\nOK = transferir todas para ${auditorNome}.\nCancelar = manter com quem já está tratando (só as novas vão para ${auditorNome}).`,
      );
    }
    let atualizarEncerradasAgora = false;
    if (transferirAbertas && impacto.encerradasSemAuditor > 0) {
      atualizarEncerradasAgora = window.confirm(
        `${impacto.encerradasSemAuditor} fatura(s) já encerrada(s)/paga(s) estão sem nenhum auditor.\n\nAtualizar todas agora com o auditor anterior da carteira (preenchimento provisório, até a base histórica corrigir os nomes definitivos)?`,
      );
    }
    await salvarAuditor(nomeTransportadora, auditorNome, { transferirAbertas, atualizarEncerradasAgora });
  };
  const origensBase = Array.isArray(transportadora?.origens) ? transportadora.origens : [];
  const origens = origensBase.filter((origem) => String(origem?.cidade || '').toLowerCase().includes(busca.toLowerCase()));
  const paresDuplicados = detectarOrigensDuplicadas(origensBase);
  const papelDuplicada = (origem) => {
    const par = paresDuplicados.find((item) => item.destino.id === origem.id || item.partida.id === origem.id);
    if (!par) return null;
    return par.destino.id === origem.id ? 'anterior' : 'nova';
  };
  const saveOrigem = (form) => {
    const origem = { ...editing, ...form, id: editing?.id ?? nextId(origensBase) };
    store.salvarOrigem(transportadora.id, origem);
    setModalOpen(false);
    setEditing(null);
  };

  const atualizarDadosTransportadora = async () => {
    setFeedbackSalvar('Atualizando dados da transportadora...');
    const ok = await store.carregarTransportadoraCompleta?.(transportadora.id);
    setFeedbackSalvar(ok ? 'Dados atualizados pelo Supabase.' : 'Não foi possível atualizar os dados.');
  };

  const salvarTransportadoraAtual = async () => {
    const ok = window.confirm(`Salvar TODAS as ${origensBase.length} origem(ns) de ${transportadora.nome}?\n\nEssa é uma operação pesada. Se você alterou só uma origem, use o botão "Salvar" dentro dela.`);
    if (!ok) return;
    setSalvando(true);
    setFeedbackSalvar('Salvando alterações no Supabase (transportadora completa)...');
    const resultado = await store.salvarTransportadoraCompleta?.(transportadora.id);
    setSalvando(false);
    setFeedbackSalvar(resultado?.ok ? (resultado.mensagem || 'Transportadora salva no Supabase.') : (resultado?.erro?.message || 'Não foi possível salvar a transportadora.'));
  };

  const salvarOrigemUnica = async (origem) => {
    setSalvandoOrigemId(origem.id);
    setFeedbackSalvar(`Salvando origem ${origem.cidade || ''}/${canalOrigemLabel(origem)}...`);
    const resultado = await store.salvarTransportadoraCompleta?.(transportadora.id, origem.id);
    setSalvandoOrigemId(null);
    setFeedbackSalvar(resultado?.ok ? (resultado.mensagem || `Origem ${origem.cidade || ''} salva no Supabase.`) : (resultado?.erro?.message || `Não foi possível salvar a origem ${origem.cidade || ''}.`));
  };

  const transferirOrigem = async (origem, destinoId) => {
    const destino = (store.transportadoras || []).find((item) => String(item.id) === String(destinoId));
    const ok = window.confirm(`Mover a origem ${origem?.cidade || ''} (${canalOrigemLabel(origem)}) de ${transportadora.nome} para ${destino?.nome || ''}? As rotas, fretes e taxas dessa origem vão junto.`);
    if (!ok) return { ok: false, cancelado: true };
    const resultado = await store.transferirOrigem?.(transportadora.id, origem.id, destinoId);
    if (resultado?.ok) {
      setOrigemTransferindo(null);
      setFeedbackSalvar(`Origem ${origem?.cidade || ''} transferida para ${destino?.nome || ''}.`);
    }
    return resultado || { ok: false, erro: 'Não foi possível transferir a origem.' };
  };

  const confirmarRemocaoOrigem = (origem) => {
    const ok = window.confirm(`Tem certeza que deseja excluir a origem ${origem?.cidade || ''}?`);
    if (!ok) return;
    store.removerOrigem(transportadora.id, origem.id);
  };

  const testarTabela = async () => {
    setTestandoTabela(true);
    setResultadoTeste(null);
    await new Promise((resolve) => setTimeout(resolve, 30));
    try {
      setResultadoTeste(testarTransportadoraRapido(transportadora));
    } catch (error) {
      setResultadoTeste({ status: 'bloqueada', erros: [error?.message || 'Falha inesperada durante o teste.'], alertas: [], totais: {}, simulacoes: {} });
    } finally {
      setTestandoTabela(false);
    }
  };

  return (
    <div className="page-shell">
      <button className="back-link" onClick={onBack}>← Transportadoras</button>
      <div className="page-top between"><div><h1 className="detail-title">{transportadora.nome}</h1><div className="inline-meta"><span className="status-pill dark">{transportadora.status}</span><span>{origensBase.length} origem(ns)</span>{store.syncStatus?.rascunhoLocal ? <span className="status-pill light">Rascunho local</span> : null}{!podeEditar ? <span className="status-pill light" title={tituloSemPermissao}>Somente leitura</span> : null}</div></div><div className="toolbar-wrap"><button className="btn-secondary" onClick={atualizarDadosTransportadora} disabled={store.syncStatus?.carregandoDetalheId === transportadora.id}>Atualizar dados</button><button className="btn-secondary" onClick={testarTabela} disabled={testandoTabela || !transportadora.detalheCarregado} title="Executa uma amostra rápida usando o mesmo motor de cálculo da auditoria">{testandoTabela ? 'Testando...' : '🧪 Testar tabela'}</button>{podeEditar ? <button className="btn-primary" onClick={salvarTransportadoraAtual} disabled={salvando || store.syncStatus?.carregandoDetalheId === transportadora.id}>{salvando ? 'Salvando...' : 'Salvar alterações'}</button> : null}<button className="btn-secondary" disabled={!transportadora.detalheCarregado} title={transportadora.detalheCarregado ? undefined : 'Clique em Carregar tudo primeiro'} onClick={() => setInconsistenciasOpen(true)}>Ver inconsistências</button><button className="btn-secondary" disabled={!transportadora.detalheCarregado} title={transportadora.detalheCarregado ? undefined : 'Clique em Carregar tudo primeiro'} onClick={() => gerarArquivosVerum(transportadora)}>Gerar arquivo Verum</button><button className="btn-secondary" onClick={() => setChamadoAmd({ origem: '', canal: '' })} title="Abrir chamado de ajuste de tabela na Central de Solicitações (AMD)">🎫 Abrir chamado AMD</button>{podeEditar ? <button className="btn-primary" onClick={() => { setEditing(null); setModalOpen(true); }}>＋ Nova Origem</button> : null}</div></div>
      {resultadoTeste ? (
        <div className={`hint-box top-space ${resultadoTeste.status === 'bloqueada' ? 'alert-error' : resultadoTeste.status === 'alerta' ? 'alert-warn' : ''}`}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
            <div>
              <strong>{resultadoTeste.status === 'aprovada' ? '✓ Tabela aprovada no pré-teste' : resultadoTeste.status === 'alerta' ? '⚠ Tabela aprovada com alertas' : '✕ Tabela bloqueada no pré-teste'}</strong><br />
              {(resultadoTeste.totais?.origens || 0).toLocaleString('pt-BR')} origem(ns) · {(resultadoTeste.totais?.rotas || 0).toLocaleString('pt-BR')} rota(s) · {(resultadoTeste.totais?.cotacoes || 0).toLocaleString('pt-BR')} cotação(ões) · {(resultadoTeste.simulacoes?.sucesso || 0)} de {(resultadoTeste.simulacoes?.executadas || 0)} cenário(s) calculado(s) · {resultadoTeste.duracaoMs || 0} ms
            </div>
            <button className="btn-link inline-btn" onClick={() => setResultadoTeste(null)}>Fechar</button>
          </div>
          {[...(resultadoTeste.erros || []), ...(resultadoTeste.alertas || [])].length ? (
            <ul style={{ margin: '10px 0 0', paddingLeft: 20 }}>
              {[...(resultadoTeste.erros || []), ...(resultadoTeste.alertas || [])].slice(0, 12).map((mensagem) => <li key={mensagem}>{mensagem}</li>)}
            </ul>
          ) : null}
          {resultadoTeste.origens?.length ? (
            <div style={{ marginTop: 10, fontSize: 12, color: '#475569' }}>
              Maiores origens: {resultadoTeste.origens.slice(0, 5).map((item) => `${item.origem} (${item.cotacoes.toLocaleString('pt-BR')} cotações)`).join(' · ')}
            </div>
          ) : null}
        </div>
      ) : null}
      {feedbackChamado ? <div className="mini-feedback success top-space">{feedbackChamado}</div> : null}
      {store.syncStatus?.carregandoDetalheId === transportadora.id ? (
        <div className="hint-box top-space">
          <strong>Carregando detalhes da transportadora...</strong><br />
          Buscando rotas, cotações, taxas e generalidades direto do Supabase.
        </div>
      ) : !transportadora.detalheCarregado && !transportadora.resumoDetalhado ? (
        <div className="hint-box top-space">
          <strong>Carregando resumo...</strong><br />
          Buscando generalidades e a contagem de rotas e fretes de cada origem.
        </div>
      ) : !transportadora.detalheCarregado ? (
        <div className="hint-box top-space" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <strong>Modo rápido.</strong> Generalidades e contagens já estão carregadas. As rotas e fretes são lidos por página direto do banco ao abrir a origem.
            Para editar, importar, ver inconsistências, gerar Verum ou testar a tabela, carregue tudo.
          </div>
          <button className="btn-secondary" onClick={atualizarDadosTransportadora}>Carregar tudo</button>
        </div>
      ) : null}
      {feedbackSalvar ? <div className="mini-feedback info top-space">{feedbackSalvar}</div> : null}
      {store.syncStatus?.mensagemLocal ? <div className="mini-feedback info top-space">{store.syncStatus.mensagemLocal}</div> : null}
      {store.syncStatus?.erro ? (
        <div className="mini-feedback error top-space">
          {store.syncStatus.erro}
          <button className="btn-link inline-btn" onClick={() => store.carregarTransportadoraCompleta?.(transportadora.id)}>
            Tentar carregar novamente
          </button>
        </div>
      ) : null}
      <TdeSection transportadora={transportadora} store={store} />
      <CanalInvertidoSection transportadora={transportadora} store={store} />
      <OperaLotacaoSection transportadora={transportadora} store={store} />
      <AntecipacaoSection transportadora={transportadora} store={store} />
      <ReformaTransportadoraSection transportadora={transportadora} podeEditar={podeEditar} usuario={sessao?.email || sessao?.nome || ''} />
      <CnpjsAdicionaisTransportadoraSection transportadora={transportadora} podeEditar={podeEditar} />
      <LotacaoTransportadoraSection
        transportadora={transportadora}
        podeEditar={podeEditar}
        sessaoNome={sessao?.nome}
        vinculos={vinculosDaTransportadora(transportadora.nome)}
        auditorAtual={carteiraDaTransportadora(transportadora.nome)?.auditor_nome || null}
        auditorNomes={auditorNomes}
        onSalvarAuditor={(nome) => confirmarESalvarAuditor(transportadora.nome, nome)}
        onRecarregarVinculos={recarregarVinculos}
        onAdicionarVinculo={(nomeCte) => adicionarVinculo(nomeCte, transportadora.nome)}
        onRemoverVinculo={removerVinculo}
      />
      <TabelasFisicasSection transportadora={transportadora} podeEditar={podeEditar} sessaoNome={sessao?.nome} />
      {paresDuplicados.length ? (
        <div className="hint-box alert-warn top-space" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <strong>⚠ {paresDuplicados.length} origem(ns) duplicada(s)</strong> (mesma cidade e canal, ex.: {paresDuplicados[0].destino.cidade} / {paresDuplicados[0].partida.cidade}).
            Se for um reajuste publicado que não casou com a origem existente, unifique: a nova vira tabela alternativa com vigência.
          </div>
          {podeEditar ? <button className="btn-primary" onClick={() => setUnificarOpen(true)}>Unificar como reajuste</button> : null}
        </div>
      ) : null}
      <input className="search-input" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cidade de origem..." />
      <div className="section-row"><div className="inline-meta"><span className="tag-yellow">ATACADO</span><span>{origensBase.length} origem(ns)</span></div></div>
      <div className="list-stack">
        {origens.map((origem) => {
          const analise = transportadora.detalheCarregado ? analisarCoberturaOrigem(origem) : analiseOrigemPorContagem(origem);
          const contagem = contagemOrigem(origem);
          const cardClass = analise.severidade === 'error'
            ? 'list-card alert-error'
            : analise.severidade === 'warn'
              ? 'list-card alert-warn'
              : 'list-card';
          return (
            <div key={origem.id} className={cardClass} onClick={() => onOpenOrigin(origem.id)}>
              <div className="list-card-left"><div className="list-icon">📍</div><div><div className="list-title" style={{display:'flex',alignItems:'center',gap:8}}>{origem.cidade}<span style={{fontSize:11,fontWeight:700,padding:'2px 8px',borderRadius:999,background: canaisOrigem(origem).includes('B2C') && canaisOrigem(origem).includes('ATACADO')?'#ede9fe':canaisOrigem(origem).includes('B2C')?'#dbeafe':'#dcfce7',color:canaisOrigem(origem).includes('B2C') && canaisOrigem(origem).includes('ATACADO')?'#6d28d9':canaisOrigem(origem).includes('B2C')?'#1d4ed8':'#166534'}}>{canalOrigemLabel(origem)}</span><BadgeTabelaAlternativa origem={origem} />{papelDuplicada(origem) ? <span className="status-pill" style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#fee2e2', color: '#991b1b' }} title="Origem duplicada (mesma cidade e canal)">{papelDuplicada(origem) === 'anterior' ? 'Duplicada · tabela anterior' : 'Duplicada · tabela nova'}</span> : null}</div><div className="list-subtitle">{origem.resumoCarregado || transportadora.detalheCarregado ? `${contagem.rotas.toLocaleString('pt-BR')} rota(s) · ${contagem.cotacoes.toLocaleString('pt-BR')} frete(s)` : 'Carregando contagem...'}</div>{analise.severidade !== 'ok' ? <div className="list-warning-text">{analise.rotasSemCotacao.length ? `${analise.rotasSemCotacao.length} rota(s) sem frete` : ''}{analise.rotasSemCotacao.length && analise.cotacoesSemRota.length ? ' · ' : ''}{analise.cotacoesSemRota.length ? `${analise.cotacoesSemRota.length} frete(s) sem rota` : ''}{!analise.rotasSemCotacao.length && !analise.cotacoesSemRota.length ? analise.cobertura : ''}</div> : null}</div></div>
              <div className="list-actions" onClick={(e) => e.stopPropagation()}>
                <CoberturaBadge cobertura={transportadora.detalheCarregado || origem.resumoCarregado ? analise.cobertura : 'Resumo'} severidade={transportadora.detalheCarregado || origem.resumoCarregado ? analise.severidade : 'ok'} />
                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                  <button
                    type="button"
                    className="btn-link inline-btn"
                    disabled={!podeEditar}
                    title={!podeEditar ? tituloSemPermissao : undefined}
                    onClick={() => (origem.validado
                      ? store.marcarOrigemValidada(transportadora.id, origem.id, false, sessao?.nome)
                      : setOrigemConfirmando(origem))}
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '3px 8px',
                      borderRadius: 999,
                      background: origem.validado ? '#dcfce7' : '#f1f5f9',
                      color: origem.validado ? '#166534' : '#64748b',
                      border: 'none',
                    }}
                  >
                    {origem.validado ? '✓ Validado' : 'Pendente'}
                  </button>
                  {origem.validado && origem.validado_em ? (
                    <span style={{ fontSize: 10, color: '#94a3b8' }}>
                      {origem.validado_por ? `${origem.validado_por} · ` : ''}{new Date(origem.validado_em).toLocaleDateString('pt-BR')}
                    </span>
                  ) : null}
                </span>
                <select
                  value={canalOrigemValor(canaisOrigem(origem))}
                  onChange={(e) => store.atualizarCanalOrigem(transportadora.id, origem.id, e.target.value)}
                  disabled={!transportadora.detalheCarregado || !podeEditar}
                  title={!podeEditar ? tituloSemPermissao : (transportadora.detalheCarregado ? 'Canal desta origem (troca direto, sem abrir)' : 'Abra a transportadora para carregar as rotas antes de trocar o canal')}
                  style={{ fontSize: 12, padding: '3px 6px', borderRadius: 6, border: '1px solid #cbd5e1', cursor: transportadora.detalheCarregado && podeEditar ? 'pointer' : 'not-allowed' }}
                >
                  <option value="ATACADO">ATACADO</option>
                  <option value="B2C">B2C</option>
                  <option value="ATACADO+B2C">ATACADO + B2C</option>
                </select>
                <button className="btn-link inline-btn" onClick={() => setInconsistenciasOpen(origem.id)}>Ver inconsistências</button>
                <button className="btn-link inline-btn" onClick={() => gerarVerumOrigemComResolucao(transportadora, origem)}>Gerar Verum</button>
                <button
                  className="btn-link inline-btn"
                  title="Abrir chamado de ajuste de tabela para esta origem"
                  onClick={() => setChamadoAmd({ origem: origem.cidade || '', canal: canalOrigemValor(canaisOrigem(origem)) })}
                >
                  🎫 Chamado AMD
                </button>
                <span className="status-pill light">{origem.status}</span>
                {podeEditar ? <button
                  className="btn-link inline-btn"
                  title="Mover esta origem (com rotas, fretes e taxas) para outra transportadora"
                  onClick={() => setOrigemTransferindo(origem)}
                >
                  ↗ Mover
                </button> : null}
                {podeEditar ? <ActionIcon onClick={() => { setEditing(origem); setModalOpen(true); }}>✎</ActionIcon> : null}
                {podeEditar ? <ActionIcon danger onClick={() => confirmarRemocaoOrigem(origem)}>🗑</ActionIcon> : null}
                {podeEditar ? <button
                  className="btn-primary inline-btn"
                  title="Salva só as rotas, fretes, taxas e generalidades desta origem"
                  onClick={() => salvarOrigemUnica(origem)}
                  disabled={salvandoOrigemId === origem.id || salvando}
                >
                  {salvandoOrigemId === origem.id ? 'Salvando...' : '💾 Salvar'}
                </button> : null}
              </div>
            </div>
          );
        })}
      </div>
      <div className="footer-note">{origensBase.length} origem(ns) no total</div>
      <ConfirmarValidacaoModal
        open={!!origemConfirmando}
        transportadora={transportadora}
        origem={origemConfirmando}
        vinculos={origemConfirmando ? vinculosDaTransportadora(transportadora.nome) : []}
        auditorAtual={origemConfirmando ? carteiraDaTransportadora(transportadora.nome)?.auditor_nome : null}
        auditorNomes={auditorNomes}
        onSalvarAuditor={(nome) => confirmarESalvarAuditor(transportadora.nome, nome)}
        onRecarregarVinculos={recarregarVinculos}
        onAdicionarVinculo={(nomeCte) => adicionarVinculo(nomeCte, transportadora.nome)}
        onRemoverVinculo={removerVinculo}
        onConfirmar={() => {
          store.marcarOrigemValidada(transportadora.id, origemConfirmando.id, true, sessao?.nome);
          setOrigemConfirmando(null);
        }}
        onClose={() => setOrigemConfirmando(null)}
      />
      <TransferirOrigemModal
        open={!!origemTransferindo}
        origem={origemTransferindo}
        transportadoraAtual={transportadora}
        transportadoras={store.transportadoras || []}
        onConfirmar={(destinoId) => transferirOrigem(origemTransferindo, destinoId)}
        onClose={() => setOrigemTransferindo(null)}
      />
      <UnificarOrigensModal
        open={unificarOpen}
        pares={paresDuplicados}
        transportadora={transportadora}
        store={store}
        onClose={() => setUnificarOpen(false)}
        onConcluido={() => setFeedbackSalvar('Origem unificada como reajuste com vigência.')}
      />
      <OrigemModal open={modalOpen} initialValue={editing} onSave={saveOrigem} onClose={() => { setModalOpen(false); setEditing(null); }} />
      <InconsistenciasModal open={!!inconsistenciasOpen} title={typeof inconsistenciasOpen === 'number' ? 'Inconsistências da origem' : 'Inconsistências da transportadora'} transportadora={transportadora} origem={typeof inconsistenciasOpen === 'number' ? origensBase.find((item) => item.id === inconsistenciasOpen) : null} onClose={() => setInconsistenciasOpen(false)} />
      <ModalChamadoAmdTabela
        open={!!chamadoAmd}
        transportadora={transportadora}
        origens={origensBase}
        origemPadrao={chamadoAmd?.origem || ''}
        canalPadrao={chamadoAmd?.canal || ''}
        sessao={sessao}
        onCriado={(solicitacao) => setFeedbackChamado(`Chamado ${solicitacao?.protocolo || ''} aberto na Central de Solicitações.`)}
        onClose={() => setChamadoAmd(null)}
      />
    </div>
  );
}

// Move uma origem para outra transportadora. Serve pro caso em que a publicacao
// de uma negociacao criou uma transportadora nova ("CARVALIMA B2C") em vez de
// entrar na que ja existia ("CARVALIMA TRANSPORTES").
function TransferirOrigemModal({ open, origem, transportadoraAtual, transportadoras, onConfirmar, onClose }) {
  const [destinoId, setDestinoId] = useState('');
  const [busca, setBusca] = useState('');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (open) { setDestinoId(''); setBusca(''); setErro(''); }
  }, [open, origem?.id]);

  if (!open) return null;

  const opcoes = (transportadoras || [])
    .filter((item) => String(item.id) !== String(transportadoraAtual?.id))
    .filter((item) => String(item.nome || '').toLowerCase().includes(busca.trim().toLowerCase()))
    .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));

  const confirmar = async () => {
    if (!destinoId) { setErro('Escolha a transportadora de destino.'); return; }
    setSalvando(true);
    setErro('');
    const resultado = await onConfirmar(destinoId);
    setSalvando(false);
    if (resultado && !resultado.ok && !resultado.cancelado) setErro(resultado.erro || 'Não foi possível transferir a origem.');
  };

  return (
    <Modal open={open} title="Mover origem para outra transportadora" onClose={onClose}>
      <p style={{ color: 'var(--text-muted, #64748b)', marginTop: 0 }}>
        <strong>{origem?.cidade}</strong> ({canalOrigemLabel(origem)}) · {contagemOrigem(origem).rotas} rota(s) · {contagemOrigem(origem).cotacoes} frete(s)
        <br />Sai de <strong>{transportadoraAtual?.nome}</strong>. As rotas, fretes, taxas e generalidades vão junto.
      </p>
      <input
        className="search-input"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        placeholder="Buscar transportadora de destino..."
      />
      <div className="field top-space">
        <label>Transportadora de destino</label>
        <select value={destinoId} onChange={(e) => { setDestinoId(e.target.value); setErro(''); }}>
          <option value="">Selecione a transportadora de destino</option>
          {opcoes.map((item) => (
            <option key={item.id} value={item.id}>{item.nome} ({(item.origens || []).length} origem(ns))</option>
          ))}
        </select>
      </div>
      {!opcoes.length ? <div className="mini-feedback info top-space">Nenhuma transportadora encontrada para esse filtro.</div> : null}
      {erro ? <div className="mini-feedback error top-space">{erro}</div> : null}
      <div className="actions-right gap-row top-space">
        <button className="btn-secondary" onClick={onClose} disabled={salvando}>Cancelar</button>
        <button className="btn-primary" onClick={confirmar} disabled={salvando || !destinoId}>{salvando ? 'Movendo...' : 'Mover origem'}</button>
      </div>
    </Modal>
  );
}

function ConfirmarValidacaoModal({ open, transportadora, origem, vinculos, auditorAtual, auditorNomes, onSalvarAuditor, onRecarregarVinculos, onAdicionarVinculo, onRemoverVinculo, onConfirmar, onClose }) {
  const [salvandoAuditor, setSalvandoAuditor] = useState(false);
  const [novoAuditor, setNovoAuditor] = useState('');
  const [atualizandoVinculos, setAtualizandoVinculos] = useState(false);
  const [novoNomeCte, setNovoNomeCte] = useState('');
  const [salvandoVinculo, setSalvandoVinculo] = useState(false);
  const [removendoId, setRemovendoId] = useState(null);
  const [sugestoesCte, setSugestoesCte] = useState([]);
  const [selecionados, setSelecionados] = useState([]);
  const [erroVinculo, setErroVinculo] = useState('');
  const [resultadoPreTeste, setResultadoPreTeste] = useState(null);

  useEffect(() => {
    if (!open || !origem) {
      setResultadoPreTeste(null);
      return;
    }
    if (origem.modalidadeLotacao) {
      const totalRotas = Array.isArray(origem.linhas) ? origem.linhas.length : 0;
      setResultadoPreTeste({
        status: totalRotas > 0 ? 'aprovada' : 'bloqueada',
        erros: totalRotas > 0 ? [] : ['A tabela de lotação não possui combinações válidas.'],
        alertas: [],
        totais: { rotas: totalRotas, cotacoes: totalRotas },
        simulacoes: { sucesso: totalRotas > 0 ? 1 : 0, executadas: totalRotas > 0 ? 1 : 0 },
      });
      return;
    }
    const linhasEmMemoria = (origem.rotas || []).length + (origem.cotacoes || []).length;
    if (origem.resumoCarregado && !linhasEmMemoria) {
      const totais = contagemOrigem(origem);
      const erros = [];
      if (!totais.rotas) erros.push(`${origem.cidade || 'Origem'}: nenhuma rota cadastrada.`);
      if (!totais.cotacoes) erros.push(`${origem.cidade || 'Origem'}: nenhuma cotação cadastrada.`);
      setResultadoPreTeste({
        status: erros.length ? 'bloqueada' : 'alerta',
        erros,
        alertas: erros.length ? [] : ['Conferência feita pelo resumo salvo no banco. Para executar cenários de cálculo, carregue todos os detalhes da transportadora.'],
        totais: { origens: 1, rotas: totais.rotas, cotacoes: totais.cotacoes, taxas: totais.taxas },
        simulacoes: { sucesso: 0, executadas: 0, falhas: 0 },
      });
      return;
    }
    setResultadoPreTeste(testarTransportadoraRapido({
      ...transportadora,
      origens: [origem],
    }));
  }, [open, transportadora, origem]);

  if (!open) return null;

  const escolherAuditor = async (nome) => {
    if (!nome) return;
    setSalvandoAuditor(true);
    await onSalvarAuditor(nome);
    setSalvandoAuditor(false);
  };

  const atualizarVinculos = async () => {
    setAtualizandoVinculos(true);
    try {
      await onRecarregarVinculos?.();
    } finally {
      setAtualizandoVinculos(false);
    }
  };

  const buscarSugestoes = async (texto) => {
    setNovoNomeCte(texto);
    if (texto.trim().length < 2) { setSugestoesCte([]); return; }
    const resultado = await buscarNomesCteSimilares(texto);
    setSugestoesCte(resultado);
  };

  const alternarSelecionado = (nome) => {
    setSelecionados((prev) => (prev.includes(nome) ? prev.filter((n) => n !== nome) : [...prev, nome]));
  };

  const vincularCte = async () => {
    // Com sugestões marcadas, o campo de busca é só filtro — usa apenas o que foi selecionado.
    // Sem seleção, o texto digitado vira o vínculo livre (nome que não apareceu na busca).
    const nomes = selecionados.length ? [...new Set(selecionados)] : [novoNomeCte.trim()].filter(Boolean);
    if (!nomes.length) return;
    setSalvandoVinculo(true);
    setErroVinculo('');
    try {
      await onAdicionarVinculo?.(nomes);
      setNovoNomeCte('');
      setSugestoesCte([]);
      setSelecionados([]);
    } catch (err) {
      setErroVinculo(err?.message || 'Erro ao salvar vínculo.');
    } finally {
      setSalvandoVinculo(false);
    }
  };

  const removerVinculo = async (vinculo) => {
    setRemovendoId(vinculo.id || vinculo.nomeCte);
    setErroVinculo('');
    try {
      await onRemoverVinculo?.(vinculo);
    } catch (err) {
      setErroVinculo(err?.message || 'Erro ao remover vínculo.');
    } finally {
      setRemovendoId(null);
    }
  };

  return (
    <Modal open={open} title={`Confirmar validação — ${origem?.cidade || ''}`} onClose={onClose}>
      <div className={`hint-box ${resultadoPreTeste?.status === 'bloqueada' ? 'alert-error' : resultadoPreTeste?.status === 'alerta' ? 'alert-warn' : ''}`}>
        <strong>1. {origem?.modalidadeLotacao ? 'Conferência da tabela de lotação' : 'Pré-teste da tabela'}</strong>
        {!resultadoPreTeste ? <p style={{ margin: '8px 0 0' }}>Preparando amostra...</p> : (
          <>
            <p style={{ margin: '8px 0 0' }}>
              {resultadoPreTeste.status === 'aprovada' ? '✓ Aprovada' : resultadoPreTeste.status === 'alerta' ? '⚠ Aprovada com alertas' : '✕ Bloqueada'} · {origem?.modalidadeLotacao
                ? `${resultadoPreTeste.totais.rotas.toLocaleString('pt-BR')} combinação(ões) válida(s)`
                : `${resultadoPreTeste.simulacoes.sucesso} de ${resultadoPreTeste.simulacoes.executadas} cenário(s) calculado(s) · ${resultadoPreTeste.totais.rotas.toLocaleString('pt-BR')} rota(s) · ${resultadoPreTeste.totais.cotacoes.toLocaleString('pt-BR')} cotação(ões)`}
            </p>
            {[...(resultadoPreTeste.erros || []), ...(resultadoPreTeste.alertas || [])].length ? (
              <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>
                {[...(resultadoPreTeste.erros || []), ...(resultadoPreTeste.alertas || [])].slice(0, 8).map((mensagem) => <li key={mensagem}>{mensagem}</li>)}
              </ul>
            ) : null}
          </>
        )}
      </div>

      <div className="hint-box">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong>Vínculos com CT-e para {transportadora?.nome}</strong>
          <button type="button" className="btn-link inline-btn" disabled={atualizandoVinculos} onClick={atualizarVinculos}>
            {atualizandoVinculos ? 'Atualizando…' : '🔄 Atualizar vínculos'}
          </button>
        </div>
        {vinculos.length ? (
          <ul style={{ margin: '8px 0 0', paddingLeft: 0, listStyle: 'none' }}>
            {vinculos.map((v) => (
              <li key={v.id || v.nomeCte} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '4px 0' }}>
                <span>{v.nomeCte}</span>
                <button
                  type="button"
                  className="btn-link inline-btn"
                  disabled={removendoId === (v.id || v.nomeCte)}
                  onClick={() => removerVinculo(v)}
                  title="Remover vínculo"
                  style={{ color: '#b45309' }}
                >
                  {removendoId === (v.id || v.nomeCte) ? 'Removendo…' : '🗑 Remover'}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p style={{ color: '#b45309', margin: '8px 0 0' }}>⚠ Nenhum vínculo encontrado para esta transportadora.</p>
        )}
        {erroVinculo ? <p style={{ color: '#dc2626', margin: '8px 0 0', fontSize: 13 }}>❌ {erroVinculo}</p> : null}
        <div style={{ marginTop: 8 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              placeholder="Buscar nome como aparece no CT-e..."
              value={novoNomeCte}
              onChange={(e) => buscarSugestoes(e.target.value)}
              disabled={salvandoVinculo}
              style={{ flex: 1, minWidth: 200 }}
            />
            <button
              type="button"
              className="btn-secondary"
              disabled={salvandoVinculo || (!novoNomeCte.trim() && !selecionados.length)}
              onClick={vincularCte}
            >
              {salvandoVinculo ? 'Vinculando…' : `Vincular${selecionados.length ? ` (${selecionados.length})` : ''}`}
            </button>
          </div>
          {sugestoesCte.length ? (
            <div style={{ marginTop: 6, maxHeight: 160, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 6 }}>
              {sugestoesCte.map((nome) => (
                <label key={nome} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 8px', fontSize: 13, cursor: 'pointer', borderBottom: '1px solid #f1f5f9' }}>
                  <input
                    type="checkbox"
                    checked={selecionados.includes(nome)}
                    onChange={() => alternarSelecionado(nome)}
                  />
                  {nome}
                </label>
              ))}
            </div>
          ) : null}
        </div>
        <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 8 }}>Marque quantos vínculos precisar antes de clicar em Vincular. Você também pode conferir/editar na tela Ferramentas.</p>
      </div>

      <div className="hint-box top-space">
        <strong>Auditor responsável</strong>
        {auditorAtual ? (
          <p style={{ margin: '8px 0 0' }}>👤 {auditorAtual}</p>
        ) : (
          <div style={{ marginTop: 8 }}>
            <p style={{ color: '#b45309', margin: '0 0 8px' }}>⚠ Nenhum auditor atribuído a esta transportadora.</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <select disabled={salvandoAuditor} onChange={(e) => escolherAuditor(e.target.value)} defaultValue="">
                <option value="" disabled>Selecionar auditor existente...</option>
                {auditorNomes.map((nome) => <option key={nome} value={nome}>{nome}</option>)}
              </select>
              <input
                placeholder="Ou digite um novo nome..."
                value={novoAuditor}
                onChange={(e) => setNovoAuditor(e.target.value)}
                disabled={salvandoAuditor}
                style={{ flex: 1, minWidth: 160 }}
              />
              <button
                type="button"
                className="btn-secondary"
                disabled={salvandoAuditor || !novoAuditor.trim()}
                onClick={() => escolherAuditor(novoAuditor.trim())}
              >
                Atribuir
              </button>
            </div>
          </div>
        )}
        <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 8 }}>Você também pode gerenciar carteiras na tela de Gestão de Carteiras de Auditoria.</p>
      </div>

      <div className="actions-right gap-row top-space">
        <button className="btn-secondary" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" onClick={onConfirmar} disabled={!resultadoPreTeste || resultadoPreTeste.status === 'bloqueada'} title={resultadoPreTeste?.status === 'bloqueada' ? 'Corrija os bloqueios do pré-teste antes de validar.' : undefined}>Confirmar validação</button>
      </div>
    </Modal>
  );
}

function CanalTab({ transportadoraId, origem, store }) {
  const podeEditar = store.podeEditarTransportadoras;
  const canaisAtivos = canaisOrigem(origem);
  const [selecionados, setSelecionados] = useState(canaisAtivos);
  const [novoCanal, setNovoCanal] = useState('');

  const toggle = (canal) => {
    setSelecionados(prev =>
      prev.includes(canal) ? prev.filter(c => c !== canal) : [...prev, canal]
    );
  };

  const adicionarNovo = () => {
    const c = novoCanal.trim().toUpperCase();
    if (!c) return;
    adicionarCanalDisponivel(c);
    setSelecionados(prev => prev.includes(c) ? prev : [...prev, c]);
    setNovoCanal('');
  };

  const salvar = () => {
    store.salvarOrigem(transportadoraId, { ...origem, canal: canalOrigemValor(selecionados) });
  };

  return (
    <div className="panel-card">
      <div className="tab-panel-header">
        <p>Defina quais canais esta origem atende. Origens com múltiplos canais participam das simulações de todos eles.</p>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {CANAIS_DISPONIVEIS.map(canal => (
          <label key={canal} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', border: '1px solid var(--border-soft)', borderRadius: 10, cursor: 'pointer', background: selecionados.includes(canal) ? '#edf2ff' : '#fff' }}>
            <input
              type="checkbox"
              checked={selecionados.includes(canal)}
              onChange={() => toggle(canal)}
              disabled={!podeEditar}
              style={{ width: 16, height: 16 }}
            />
            <span style={{ fontWeight: 600, fontSize: 14 }}>{canal}</span>
            {selecionados.includes(canal) && <span style={{ marginLeft: 'auto', fontSize: 12, color: '#3b82f6' }}>✓ ativo</span>}
          </label>
        ))}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
          <input
            value={novoCanal}
            onChange={e => setNovoCanal(e.target.value.toUpperCase())}
            placeholder="Novo canal (ex: CROSS)"
            onKeyDown={e => e.key === 'Enter' && adicionarNovo()}
            style={{ flex: 1 }}
          />
          <button className="btn-secondary" onClick={adicionarNovo} disabled={!novoCanal.trim() || !podeEditar}>
            Adicionar canal
          </button>
        </div>
      </div>
      <div className="actions-right top-space">
        <div style={{ fontSize: 12, color: 'var(--muted)', marginRight: 'auto' }}>
          Canal atual: <strong>{canalOrigemValor(selecionados).replace('+', ' + ')}</strong>
        </div>
        <button className="btn-primary" onClick={salvar} disabled={!selecionados.length || !podeEditar} title={!podeEditar ? 'Apenas Gestão ou Gestor de Auditoria de Fretes podem alterar transportadoras.' : undefined}>
          Salvar Canal
        </button>
      </div>
    </div>
  );
}

function TabButton({ active, children, onClick }) {
  return <button className={active ? 'tab-btn active' : 'tab-btn'} onClick={onClick}>{children}</button>;
}

function CadastroOrigemTab({ transportadoraId, origem, store }) {
  const podeEditar = store.podeEditarTransportadoras;
  const [form, setForm] = useState({ cidade: origem.cidade || '', codigoCentro: origem.codigoCentro || origem.codigo_centro || '', cnpj: normalizarCnpj(origem.cnpj), status: origem.status || 'Ativa' });
  const [feedback, setFeedback] = useState('');

  React.useEffect(() => {
    setForm({ cidade: origem.cidade || '', codigoCentro: origem.codigoCentro || origem.codigo_centro || '', cnpj: normalizarCnpj(origem.cnpj), status: origem.status || 'Ativa' });
    setFeedback('');
  }, [origem]);

  const salvar = () => {
    if (!String(form.cidade || '').trim() || !String(form.codigoCentro || '').trim() || !cnpjPreenchidoValido(form.cnpj)) return;
    store.salvarOrigem(transportadoraId, { ...origem, cidade: String(form.cidade).trim(), codigoCentro: String(form.codigoCentro).toUpperCase().replace(/[^A-Z0-9]/g, ''), cnpj: normalizarCnpj(form.cnpj), cnpjRaiz: obterRaizCnpj(form.cnpj), status: form.status });
    setFeedback('Cadastro atualizado. Volte para a transportadora e clique em “Salvar alterações” para gravar no Supabase.');
  };

  return (
    <div className="panel-card">
      <div className="tab-panel-header"><p>Identificação da filial de origem usada nos vínculos por CNPJ.</p></div>
      <div className="form-grid three">
        <div className="field"><label>Cidade *</label><input value={form.cidade} disabled={!podeEditar} onChange={(e) => { setForm((prev) => ({ ...prev, cidade: e.target.value })); setFeedback(''); }} /></div>
        <div className="field"><label>Centro / CD *</label><input value={form.codigoCentro} placeholder="Ex.: 4201" disabled={!podeEditar} onChange={(e) => { setForm((prev) => ({ ...prev, codigoCentro: String(e.target.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '') })); setFeedback(''); }} /></div>
        <div className="field"><label>CNPJ da origem *</label><input value={formatarCnpj(form.cnpj)} maxLength={18} placeholder="00.000.000/0000-00" disabled={!podeEditar} onChange={(e) => { setForm((prev) => ({ ...prev, cnpj: normalizarCnpj(e.target.value) })); setFeedback(''); }} /></div>
        <div className="field"><label>Raiz do CNPJ</label><input value={obterRaizCnpj(form.cnpj)} readOnly placeholder="Preenchida automaticamente" /></div>
        <div className="field"><label>Status</label><select value={form.status} disabled={!podeEditar} onChange={(e) => { setForm((prev) => ({ ...prev, status: e.target.value })); setFeedback(''); }}><option>Ativa</option><option>Inativa</option></select></div>
      </div>
      {!cnpjPreenchidoValido(form.cnpj) ? <div className="mini-feedback info top-space">Informe o CNPJ completo da origem.</div> : null}
      <div className="actions-right top-space" style={{ alignItems: 'center', gap: 12 }}>
        {feedback ? <span style={{ color: '#166534', fontWeight: 600, fontSize: 13 }}>{feedback}</span> : null}
        <button className="btn-primary" onClick={salvar} disabled={!podeEditar || !String(form.cidade || '').trim() || !String(form.codigoCentro || '').trim() || !cnpjPreenchidoValido(form.cnpj)} title={!podeEditar ? 'Apenas Gestão ou Gestor de Auditoria de Fretes podem alterar transportadoras.' : undefined}>Salvar Cadastro</button>
      </div>
      <TabelaHubOrigem transportadoraId={transportadoraId} origem={origem} store={store} podeEditar={podeEditar} />
    </div>
  );
}

// Tabela HUB: a carga sai deste CD (ex.: Itajaí), mas a transportadora emite
// o CT-e em outra cidade (ex.: Itupeva) e cobra por esta tabela. A Auditoria
// calcula esses CT-es por aqui; o % de transferência só entra nas simulações.
function TabelaHubOrigem({ transportadoraId, origem, store, podeEditar }) {
  const inicial = () => ({
    hub: Boolean(origem.hub),
    cidades: (origem.hubCidadesEmissao || []).join(', '),
    vigencia: origem.hubVigenciaInicio || '',
    transferencia: origem.hubCustoTransferenciaPct ? String(origem.hubCustoTransferenciaPct) : '',
  });
  const [hubForm, setHubForm] = useState(inicial);
  const [hubFeedback, setHubFeedback] = useState({ tipo: '', texto: '' });
  const [salvando, setSalvando] = useState(false);
  React.useEffect(() => { setHubForm(inicial()); setHubFeedback({ tipo: '', texto: '' }); }, [origem]); // eslint-disable-line react-hooks/exhaustive-deps

  const salvarHub = async () => {
    // Cidades de emissão são opcionais: sem elas a HUB só leva o custo de
    // transferência pras simulações (CT-e já vem emitido com a cidade do HUB).
    const cidades = hubForm.cidades.split(/[,;\n]+/).map((item) => item.trim()).filter(Boolean);
    setSalvando(true);
    const resultado = await store.salvarHubOrigem(transportadoraId, origem.id, {
      hub: hubForm.hub,
      hubCidadesEmissao: cidades,
      hubVigenciaInicio: hubForm.vigencia,
      hubCustoTransferenciaPct: Number(String(hubForm.transferencia || '0').replace(',', '.')) || 0,
    });
    setSalvando(false);
    setHubFeedback(resultado?.ok
      ? { tipo: 'ok', texto: 'Tabela HUB salva no Supabase.' }
      : { tipo: 'erro', texto: resultado?.erro?.message || 'Erro ao salvar Tabela HUB.' });
  };

  return (
    <div className="top-space" style={{ borderTop: '1px solid #e2e8f0', paddingTop: 12 }}>
      <div className="tab-panel-header">
        <p><strong>Tabela HUB</strong> — a carga sai desta origem, mas a transportadora emite o CT-e em outra cidade e cobra por esta tabela.</p>
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, marginBottom: 8 }}>
        <input type="checkbox" checked={hubForm.hub} disabled={!podeEditar} onChange={(e) => { setHubForm((prev) => ({ ...prev, hub: e.target.checked })); setHubFeedback({ tipo: '', texto: '' }); }} />
        Esta origem é uma Tabela HUB
      </label>
      {hubForm.hub ? (
        <div className="form-grid three">
          <div className="field">
            <label>Cidades de emissão do CT-e (se emitir em outra cidade)</label>
            <input value={hubForm.cidades} placeholder="Ex.: Itupeva (ou IBGE 3524006)" disabled={!podeEditar} onChange={(e) => { setHubForm((prev) => ({ ...prev, cidades: e.target.value })); setHubFeedback({ tipo: '', texto: '' }); }} />
          </div>
          <div className="field">
            <label>Vale para CT-e emitido a partir de</label>
            <input type="date" value={hubForm.vigencia} disabled={!podeEditar} onChange={(e) => { setHubForm((prev) => ({ ...prev, vigencia: e.target.value })); setHubFeedback({ tipo: '', texto: '' }); }} />
          </div>
          <div className="field">
            <label>Custo de transferência (% NF)</label>
            <input value={hubForm.transferencia} placeholder="Ex.: 1" disabled={!podeEditar} onChange={(e) => { setHubForm((prev) => ({ ...prev, transferencia: e.target.value })); setHubFeedback({ tipo: '', texto: '' }); }} />
          </div>
        </div>
      ) : null}
      {hubForm.hub ? (
        <div className="mini-feedback info top-space">
          Auditoria: CT-e emitido nas cidades informadas, no canal desta origem, é calculado por esta tabela (mesmo existindo origem local). Sem cidade informada, a Auditoria segue normal. O custo de transferência não entra na Auditoria, só nas simulações e comparativos.
        </div>
      ) : null}
      <div className="actions-right top-space" style={{ alignItems: 'center', gap: 12 }}>
        {hubFeedback.texto ? <span style={{ color: hubFeedback.tipo === 'erro' ? '#b91c1c' : '#166534', fontWeight: 600, fontSize: 13 }}>{hubFeedback.texto}</span> : null}
        <button className="btn-secondary" onClick={salvarHub} disabled={!podeEditar || salvando}>{salvando ? 'Salvando...' : 'Salvar Tabela HUB'}</button>
      </div>
    </div>
  );
}

// Rótulos de tabela alternativa cadastrados em rotas/cotações desta origem
// (grupoTabelaAlternativa preenchido). Nulo/vazio = tabela principal, não
// entra na lista — a lista é só das alternativas existentes.
function cidadeSemAcento(valor) {
  return String(valor || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
}

// Origens da mesma transportadora com a mesma cidade (sem acento) e canal: típico
// de reajuste publicado que não casou com a origem existente ("Goiania" x
// "Goiânia"). Só pares: com 3+ a unificação é manual. Sugere como destino a
// origem validada (a anterior) ou, na falta, a com mais fretes.
function detectarOrigensDuplicadas(origens = []) {
  const grupos = new Map();
  origens.forEach((origem) => {
    const chave = `${cidadeSemAcento(origem.cidade)}__${canalOrigemLabel(origem)}`;
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave).push(origem);
  });
  const pares = [];
  grupos.forEach((lista) => {
    if (lista.length !== 2) return;
    const [a, b] = lista;
    const pontuacao = (o) => (o.validado ? 1000000 : 0) + (o.cotacoes || []).length;
    const [destino, partida] = pontuacao(a) >= pontuacao(b) ? [a, b] : [b, a];
    pares.push({ destino, partida });
  });
  return pares;
}

function UnificarOrigensModal({ open, pares, transportadora, store, onClose, onConcluido }) {
  const [inicio, setInicio] = useState('');
  const [processando, setProcessando] = useState('');
  const [mensagens, setMensagens] = useState([]);

  useEffect(() => {
    if (open) { setInicio(''); setProcessando(''); setMensagens([]); }
  }, [open]);

  if (!open) return null;

  const unificar = async (par) => {
    if (!inicio) { setMensagens((m) => [...m, 'Informe a data de início da vigência do reajuste.']); return; }
    const ok = window.confirm(
      `Unificar "${par.partida.cidade}" em "${par.destino.cidade}"?\n\n`
      + `• Tabela anterior (fica como principal): ${par.destino.cidade} · ${(par.destino.rotas || []).length} rota(s) · ${(par.destino.cotacoes || []).length} frete(s)\n`
      + `• Tabela nova (vira "Reajuste ${inicio.split('-').reverse().join('/')}"): ${par.partida.cidade} · ${(par.partida.rotas || []).length} rota(s) · ${(par.partida.cotacoes || []).length} frete(s)\n\n`
      + 'A origem duplicada é removida depois de mover os dados.'
    );
    if (!ok) return;
    setProcessando(String(par.partida.id));
    const resultado = await store.converterOrigemEmReajuste(transportadora.id, par.partida.id, par.destino.id, inicio);
    setProcessando('');
    setMensagens((m) => [...m, resultado?.ok
      ? `${par.partida.cidade}: unificada como "${resultado.grupo}"${resultado.origemRemovida ? '' : ' (a origem duplicada não pôde ser removida: apague-a manualmente)'}.`
      : `${par.partida.cidade}: ${resultado?.erro || 'não foi possível unificar.'}`]);
    if (resultado?.ok) onConcluido?.();
  };

  return (
    <Modal open={open} title="Unificar origens duplicadas (reajuste)" onClose={onClose}>
      <p style={{ color: 'var(--text-muted, #64748b)', marginTop: 0 }}>
        Origens com a mesma cidade e canal. A <strong>validada / com mais fretes</strong> é tratada como a tabela anterior (fica como principal) e a outra como a tabela nova do reajuste, que vira tabela alternativa com vigência. Confira os números antes de unificar.
      </p>
      <label style={{ display: 'block', marginBottom: 12 }}>Início da vigência do reajuste
        <input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} />
      </label>
      {pares.map((par) => (
        <div key={par.partida.id} className="hint-box" style={{ marginBottom: 8, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ fontSize: 13 }}>
            <div><strong>Anterior (principal):</strong> {par.destino.cidade} · {(par.destino.rotas || []).length} rota(s) · {(par.destino.cotacoes || []).length} frete(s) · {par.destino.validado ? '✓ validada' : 'pendente'}</div>
            <div><strong>Nova (vira reajuste):</strong> {par.partida.cidade} · {(par.partida.rotas || []).length} rota(s) · {(par.partida.cotacoes || []).length} frete(s) · {par.partida.validado ? '✓ validada' : 'pendente'}</div>
          </div>
          <button className="btn-primary" disabled={Boolean(processando)} onClick={() => unificar(par)}>
            {processando === String(par.partida.id) ? 'Unificando...' : 'Unificar'}
          </button>
        </div>
      ))}
      {!pares.length ? <div className="mini-feedback info">Nenhuma origem duplicada encontrada.</div> : null}
      {mensagens.map((texto, indice) => <div key={indice} className="mini-feedback info top-space">{texto}</div>)}
      <div className="actions-right gap-row top-space">
        <button className="btn-secondary" onClick={onClose} disabled={Boolean(processando)}>Fechar</button>
      </div>
    </Modal>
  );
}

function formatarDataVigencia(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || '');
}

// Resolve qual grupo usar e gera Verum: se tiver vigência ativa usa o mais recente;
// se ambíguo (vários grupos sem vigência) pergunta ao usuário via prompt simples.
function gerarVerumOrigemComResolucao(transportadora, origem) {
  const { grupo, ambiguo, opcoes } = resolverGrupoVerum(origem);
  if (!ambiguo) {
    gerarArquivosVerum(transportadora, origem, grupo);
    return;
  }
  const labels = opcoes.map((g) => g === null ? 'Tabela principal' : g);
  const resposta = window.prompt(
    `Esta origem tem ${opcoes.length} tabelas sem vigência definida. Qual delas usar?\n` +
    labels.map((l, i) => `${i + 1}. ${l}`).join('\n') +
    '\n\nDigite o número:'
  );
  if (!resposta) return;
  const idx = parseInt(resposta, 10) - 1;
  if (isNaN(idx) || idx < 0 || idx >= opcoes.length) return;
  gerarArquivosVerum(transportadora, origem, opcoes[idx]);
}

// Janela de vigência da tabela alternativa em edição. Preenchida = a tabela só
// vale pra CT-es emitidos nessa janela (ex.: reajuste que entra em 01/10; a
// principal segue valendo para os CT-es anteriores). Vazia = alternativa comum.
function VigenciaTabelaAlternativa({ vigencia, onSalvar }) {
  const [inicio, setInicio] = useState(vigencia?.inicio || '');
  const [fim, setFim] = useState(vigencia?.fim || '');
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const alterado = inicio !== (vigencia?.inicio || '') || fim !== (vigencia?.fim || '');

  const salvar = async () => {
    setSalvando(true);
    setMensagem('');
    const resultado = await onSalvar({ inicio, fim });
    setSalvando(false);
    setMensagem(resultado?.ok ? 'Vigência salva.' : (resultado?.erro?.message || 'Não foi possível salvar a vigência.'));
  };

  return (
    <div style={{ width: '100%', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
      <strong style={{ fontSize: 12, color: '#64748b' }}>Vigência (reajuste):</strong>
      <label style={{ fontSize: 12 }}>Início <input type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} /></label>
      <label style={{ fontSize: 12 }}>Fim <input type="date" value={fim} onChange={(e) => setFim(e.target.value)} /></label>
      <button className="btn-secondary" onClick={salvar} disabled={salvando || !alterado}>{salvando ? 'Salvando…' : 'Salvar vigência'}</button>
      {mensagem ? <span style={{ fontSize: 12, color: '#64748b' }}>{mensagem}</span> : null}
      <span style={{ width: '100%', fontSize: 12, color: '#64748b' }}>
        Na Auditoria, CT-e emitido a partir do início usa esta tabela no lugar da principal; antes do início continua pela principal. Deixe em branco para uma alternativa comum (OTR, rodas).
      </span>
    </div>
  );
}

function gruposAlternativosDaOrigem(origem) {
  const grupos = new Set();
  [...(origem?.rotas || []), ...(origem?.cotacoes || [])].forEach((item) => {
    if (item?.grupoTabelaAlternativa && !ehGrupoReforma(item.grupoTabelaAlternativa)) grupos.add(String(item.grupoTabelaAlternativa));
  });
  (origem?.gruposAlternativos || []).filter((grupo) => !ehGrupoReforma(grupo)).forEach((grupo) => grupos.add(String(grupo)));
  (origem?.generalidadesAlternativas || []).forEach((item) => {
    if (item?.grupoTabelaAlternativa && !ehGrupoReforma(item.grupoTabelaAlternativa)) grupos.add(String(item.grupoTabelaAlternativa));
  });
  return Array.from(grupos).sort((a, b) => a.localeCompare(b));
}

// Quantidade de tabelas alternativas desta origem, considerando também
// generalidades e taxas especiais (além de rotas/cotações). Só dá pra contar
// de verdade quando os dados completos da origem já foram carregados —
// quando a tela ainda está em modo resumo, cai pro indicador booleano leve
// vindo do banco (origem.temTabelaAlternativa).
function contarTabelasAlternativasOrigem(origem) {
  const grupos = new Set();
  [...(origem?.rotas || []), ...(origem?.cotacoes || []), ...(origem?.taxasEspeciais || [])].forEach((item) => {
    if (item?.grupoTabelaAlternativa && !ehGrupoReforma(item.grupoTabelaAlternativa)) grupos.add(String(item.grupoTabelaAlternativa));
  });
  (origem?.generalidadesAlternativas || []).forEach((item) => {
    if (item?.grupoTabelaAlternativa && !ehGrupoReforma(item.grupoTabelaAlternativa)) grupos.add(String(item.grupoTabelaAlternativa));
  });
  (origem?.gruposAlternativos || []).filter((grupo) => !ehGrupoReforma(grupo)).forEach((grupo) => grupos.add(String(grupo)));
  return grupos.size;
}

function origemTemTabelaAlternativa(origem) {
  return Boolean(origem?.temTabelaAlternativa) || contarTabelasAlternativasOrigem(origem) > 0;
}

function transportadoraTemTabelaAlternativa(transportadora) {
  return (transportadora?.origens || []).some(origemTemTabelaAlternativa);
}

// Badge compacto pra listas: mostra a contagem quando os dados completos da
// origem estão disponíveis, senão só sinaliza que existe alguma alternativa.
function BadgeTabelaAlternativa({ origem, style }) {
  if (!origemTemTabelaAlternativa(origem)) return null;
  const qtd = contarTabelasAlternativasOrigem(origem);
  // Reajuste com vigência: mostra "desde dd/mm/aaaa" (a vigência mais recente).
  const inicios = Object.entries(origem?.vigenciasAlternativas || {}).filter(([grupo]) => !ehGrupoReforma(grupo)).map(([, v]) => v?.inicio).filter(Boolean).sort();
  if (inicios.length) {
    const maisRecente = inicios[inicios.length - 1];
    return (
      <span
        className="status-pill dark"
        title={`Tabela de reajuste com vigência: CT-e emitido a partir de ${formatarDataVigencia(maisRecente)} usa a tabela alternativa; antes disso, a principal.`}
        style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#fef3c7', color: '#92400e', ...style }}
      >
        🔀 Reajuste desde {formatarDataVigencia(maisRecente)}{qtd > 1 ? ` (+${qtd - 1} alt.)` : ''}
      </span>
    );
  }
  return (
    <span
      className="status-pill dark"
      title="Esta origem tem tabela(s) alternativa(s) cadastrada(s)"
      style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#ede9fe', color: '#6d28d9', ...style }}
    >
      🔀 {qtd > 0 ? `${qtd} tabela(s) alt.` : 'Tabela alternativa'}
    </span>
  );
}

function TabelasOrigemTab({ transportadora, origem, sessao }) {
  const [itens, setItens] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [dataDocumento, setDataDocumento] = useState('');
  const inputRef = useRef(null);
  const cidadeOrigem = origem?.cidade || '';

  const carregar = async () => {
    if (!transportadora?.id) return;
    setCarregando(true);
    try {
      const todos = await listarTabelasFisicas(transportadora.id);
      setItens(todos.filter((t) => !cidadeOrigem || t.origem === cidadeOrigem));
    } catch (error) {
      setFeedback(error.message || 'Erro ao carregar tabelas.');
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    setItens(null);
    setFeedback('');
    setDataDocumento('');
    carregar();
  }, [transportadora?.id, cidadeOrigem]);

  const enviar = async (event) => {
    const arquivos = Array.from(event.target.files || []);
    if (!arquivos.length) return;
    event.target.value = '';
    setCarregando(true);
    const erros = [];
    for (const arquivo of arquivos) {
      setFeedback(`Enviando "${arquivo.name}"...`);
      try {
        // eslint-disable-next-line no-await-in-loop
        await enviarTabelaFisica(transportadora.id, transportadora.nome, arquivo, {
          enviadoPor: sessao?.nome || '',
          origem: cidadeOrigem,
          dataDocumento,
        });
      } catch (error) {
        erros.push(`${arquivo.name}: ${error.message}`);
      }
    }
    setDataDocumento('');
    await carregar();
    if (erros.length) {
      setFeedback(`Erro: ${erros.join(' | ')}`);
    } else {
      setFeedback(`${arquivos.length === 1 ? `"${arquivos[0].name}" salvo` : `${arquivos.length} arquivos salvos`} com sucesso.`);
    }
  };

  const remover = async (item) => {
    if (!window.confirm(`Remover "${item.nome_arquivo}"? Essa ação não pode ser desfeita.`)) return;
    setCarregando(true);
    try {
      await removerTabelaFisica(item.id, item.caminho_storage);
      await carregar();
      setFeedback(`"${item.nome_arquivo}" removido.`);
    } catch (error) {
      setFeedback(error.message || 'Erro ao remover arquivo.');
      setCarregando(false);
    }
  };

  return (
    <div style={{ marginTop: 16 }}>
      <p style={{ fontSize: 12, color: 'var(--muted)', margin: '0 0 12px' }}>
        Tabelas originais desta origem ({cidadeOrigem}). Arquivos PDF, XLS, XLSX etc. para consulta ou envio à IA.
      </p>
      {carregando && !itens ? <div style={{ fontSize: 12, color: 'var(--muted)' }}>Carregando...</div> : null}
      {itens && itens.length === 0 && !carregando ? (
        <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>Nenhuma tabela original para esta origem ainda.</div>
      ) : null}
      {itens && itens.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 16 }}>
          {itens.map((item) => (
            <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: '#fff', border: '1px solid var(--border)', borderRadius: 6 }}>
              <span style={{ fontSize: 18 }}>{/pdf/i.test(item.tipo_mime || '') ? '📄' : /sheet|excel|xls/i.test(item.tipo_mime || '') ? '📊' : '📎'}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {item.nome_arquivo}
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                  {formatarTamanho(item.tamanho_bytes)}{item.data_documento ? ` · Vigência: ${item.data_documento}` : ''}{item.observacao ? ` · ${item.observacao}` : ''}
                  {' · '}{new Date(item.enviado_em).toLocaleDateString('pt-BR')}
                </div>
              </div>
              <button type="button" className="btn-secondary" style={{ fontSize: 11, padding: '3px 8px' }}
                onClick={() => { const url = urlTabelaFisica(item.caminho_storage); if (url) window.open(url, '_blank'); }}>
                Abrir
              </button>
              <button type="button" className="btn-danger-sm" style={{ fontSize: 11, padding: '3px 8px' }} onClick={() => remover(item)}>
                Remover
              </button>
            </div>
          ))}
        </div>
      ) : null}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <label style={{ fontSize: 12, color: 'var(--muted)', whiteSpace: 'nowrap' }}>Vigência:</label>
        <input type="date" value={dataDocumento} onChange={(e) => setDataDocumento(e.target.value)}
          style={{ fontSize: 12, padding: '4px 8px', border: '1px solid var(--border)', borderRadius: 4 }} />
        <input ref={inputRef} type="file" multiple accept=".pdf,.xls,.xlsx,.csv,.doc,.docx" style={{ display: 'none' }} onChange={enviar} />
        <button type="button" className="btn-secondary" disabled={carregando}
          onClick={() => inputRef.current?.click()}>
          {carregando ? 'Enviando...' : '+ Anexar arquivo'}
        </button>
      </div>
      {feedback ? <div style={{ marginTop: 8, fontSize: 12, color: feedback.startsWith('Erro') ? 'var(--danger)' : 'var(--success)' }}>{feedback}</div> : null}
    </div>
  );
}

class OrigemDetailErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, info) {
    console.error('[OrigemDetail] erro de renderização:', error, info?.componentStack || '');
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="page-shell">
          <button className="back-link" onClick={this.props.onBack}>← Voltar</button>
          <div className="mini-feedback error" style={{ marginTop: 24 }}>
            Não foi possível carregar os dados desta origem. Tente recarregar a página.
            {this.state.error?.message ? <><br /><small style={{ opacity: 0.7 }}>{this.state.error.message}</small></> : null}
          </div>
          <div className="toolbar-wrap top-space">
            <button className="btn-secondary" onClick={() => this.setState({ hasError: false, error: null })}>
              Tentar novamente
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function OrigemDetail({ transportadora, origem, onBack, store, sessao }) {
  const [aba, setAba] = useState('cadastro');
  const [inconsistenciasOpen, setInconsistenciasOpen] = useState(false);
  const [chamadoAmdOpen, setChamadoAmdOpen] = useState(false);
  const [feedbackChamado, setFeedbackChamado] = useState('');
  // null = tabela principal; string = rótulo da tabela alternativa em edição.
  // Só é relevante nas abas Rotas/Cotações — reseta ao trocar de origem.
  const [grupoAtivo, setGrupoAtivo] = useState(null);
  const [novoGrupoNome, setNovoGrupoNome] = useState('');
  const gruposComDados = useMemo(() => gruposAlternativosDaOrigem(origem), [origem]);
  // Inclui o grupo em edição mesmo antes de ter rotas/cotações salvas —
  // senão o botão "desaparece" ao trocar de aba até a primeira linha ser gravada.
  const gruposExistentes = useMemo(() => {
    if (grupoAtivo && !gruposComDados.includes(grupoAtivo)) {
      return [...gruposComDados, grupoAtivo].sort((a, b) => a.localeCompare(b));
    }
    return gruposComDados;
  }, [gruposComDados, grupoAtivo]);

  React.useEffect(() => {
    setGrupoAtivo(null);
    setNovoGrupoNome('');
  }, [origem.id]);

  const criarNovoGrupo = () => {
    const rotulo = novoGrupoNome.trim();
    if (!rotulo) return;
    setGrupoAtivo(rotulo);
    setNovoGrupoNome('');
  };
  const rotasColumns = [
    { key: 'nomeRota', label: 'Nome da Rota' }, { key: 'ibgeOrigem', label: 'IBGE Origem' }, { key: 'ibgeDestino', label: 'IBGE Destino' }, { key: 'canal', label: 'Canal' }, { key: 'prazoEntregaDias', label: 'Prazo' }, { key: 'valorMinimoFrete', label: 'Mínimo' },
  ];
  const rotasFields = [
    { name: 'nomeRota', label: 'Nome da Rota' }, { name: 'ibgeOrigem', label: 'IBGE Origem' }, { name: 'ibgeDestino', label: 'IBGE Destino' }, { name: 'canal', label: 'Canal', type: 'select', options: ['ATACADO', 'B2C'] }, { name: 'prazoEntregaDias', label: 'Prazo (dias)' }, { name: 'valorMinimoFrete', label: 'Mínimo (R$)' },
  ];
  const cotacoesColumns = [
    { key: 'rsKg', label: 'R$/kg (garantia)' },
    { key: 'rota', label: 'Rota' }, { key: 'pesoMin', label: 'Peso Mín (kg)' }, { key: 'pesoMax', label: 'Peso Máx (kg)' }, { key: 'valorFixo', label: 'Taxa Aplicada' }, { key: 'excesso', label: 'Excesso / R$/kg', render: (_value, row) => excessoVerum(row) }, { key: 'percentual', label: '% Frete' }, { key: 'freteMinimo', label: 'Frete Mín.' }, { key: 'composicaoFrete', label: 'Composição efetiva', render: (value) => {
      const regra = value || '';
      return regra === 'PESO_MAIS_PERCENTUAL' ? 'Peso + % ou mínimo' : 'Padrão (maior valor)';
    } },
  ];
  const cotacoesFields = [
    { name: 'rsKg', label: 'R$/kg (garantia sobre o peso total)' },
    { name: 'rota', label: 'Rota' }, { name: 'pesoMin', label: 'Peso Mín (kg)' }, { name: 'pesoMax', label: 'Peso Máx (kg)' }, { name: 'valorFixo', label: 'Taxa Aplicada / Faixa' }, { name: 'excesso', label: 'Excesso por kg' }, { name: 'percentual', label: '% Frete' }, { name: 'freteMinimo', label: 'Frete Mínimo' },
    { name: 'composicaoFrete', label: 'Exceção individual de composição', type: 'select', full: true, options: [{ value: '', label: 'Usar regra geral da tabela' }, { value: 'MAIOR_VALOR', label: 'Padrão — maior entre peso, percentual e mínimo' }, { value: 'PESO_MAIS_PERCENTUAL', label: 'Excesso/peso + percentual, respeitando o frete mínimo' }] },
  ];
  const taxasColumns = [
    { key: 'ibgeDestino', label: 'IBGE Destino' }, { key: 'tda', label: 'TDA (R$)' }, { key: 'trt', label: 'TRT (R$)' }, { key: 'suframa', label: 'SUFRAMA (R$)' }, { key: 'outras', label: 'Outras (R$)' }, { key: 'gris', label: 'GRIS (%)' }, { key: 'grisMinimo', label: 'GRIS Mín.' }, { key: 'adVal', label: 'Ad Val (%)' }, { key: 'adValMinimo', label: 'Ad Val Mín.' }, { key: 'taxasExtras', label: 'Coringas', render: function(v) { return Array.isArray(v) && v.length ? v.map(function(te) { return te.nome || 'coringa'; }).join(', ') : '-'; } },
  ];
  const taxasFields = [
    { name: 'ibgeDestino', label: 'IBGE Destino' }, { name: 'tda', label: 'TDA (R$)' }, { name: 'trt', label: 'TRT (R$)' }, { name: 'suframa', label: 'SUFRAMA (R$)' }, { name: 'outras', label: 'Outras (R$)' }, { name: 'gris', label: 'GRIS (%)' }, { name: 'grisMinimo', label: 'GRIS Mínimo (R$)' }, { name: 'adVal', label: 'Ad Valorem (%)' }, { name: 'adValMinimo', label: 'Ad Valorem Mínimo (R$)' },
  ];

  // Origem carregada sozinha (Carregar tudo) já libera a edição, sem baixar a transportadora inteira.
  const origemCarregada = Boolean(transportadora.detalheCarregado || origem.detalheCarregado);
  return (
    <div className="page-shell">
      <button className="back-link" onClick={onBack}>← {transportadora.nome}</button>
      <div className="page-top between align-start"><div><h1 className="detail-title">{origem.cidade} —</h1><div className="detail-subtitle">{transportadora.nome} · <strong>{canalOrigemLabel(origem)}</strong> · {contagemOrigem(origem).rotas.toLocaleString('pt-BR')} rota(s) · {contagemOrigem(origem).cotacoes.toLocaleString('pt-BR')} frete(s){gruposExistentes.length ? <> · <span className="status-pill dark" title="Tabelas alternativas cadastradas nesta origem">{gruposExistentes.length} tabela(s) alternativa(s)</span></> : null}</div></div><div className="toolbar-wrap"><button className="btn-secondary" disabled={!origemCarregada} title={origemCarregada ? undefined : 'Volte e clique em Carregar tudo primeiro'} onClick={() => setInconsistenciasOpen(true)}>Ver inconsistências</button><button className="btn-secondary" disabled={!origemCarregada} title={origemCarregada ? undefined : 'Volte e clique em Carregar tudo primeiro'} onClick={() => gerarVerumOrigemComResolucao(transportadora, origem)}>Gerar arquivo Verum</button><button className="btn-secondary" onClick={() => setChamadoAmdOpen(true)} title="Abrir chamado de ajuste de tabela na Central de Solicitações (AMD)">🎫 Abrir chamado AMD</button><span className="status-pill dark">{origem.status}</span></div></div>
      {feedbackChamado ? <div className="mini-feedback success top-space">{feedbackChamado}</div> : null}
      <div className="tabs-row"><TabButton active={aba === 'cadastro'} onClick={() => setAba('cadastro')}>Cadastro</TabButton><TabButton active={aba === 'canal'} onClick={() => setAba('canal')}>Canal</TabButton><TabButton active={aba === 'generalidades'} onClick={() => setAba('generalidades')}>Generalidades</TabButton><TabButton active={aba === 'rotas'} onClick={() => setAba('rotas')}>Rotas</TabButton><TabButton active={aba === 'cotacoes'} onClick={() => setAba('cotacoes')}>Cotações</TabButton><TabButton active={aba === 'taxas'} onClick={() => setAba('taxas')}>Taxas Especiais</TabButton><TabButton active={aba === 'tabelas'} onClick={() => setAba('tabelas')}>📋 Tabelas Oficiais</TabButton></div>
      {(aba === 'rotas' || aba === 'cotacoes' || aba === 'generalidades' || aba === 'taxas') ? (
        <div className="hint-box" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <strong style={{ fontSize: 12, color: '#64748b' }}>Tabela em edição:</strong>
          <button className={grupoAtivo === null ? 'tab-btn active' : 'tab-btn'} onClick={() => setGrupoAtivo(null)}>Tabela principal</button>
          {gruposExistentes.map((grupo) => (
            <button key={grupo} className={grupoAtivo === grupo ? 'tab-btn active' : 'tab-btn'} onClick={() => setGrupoAtivo(grupo)}>
              {grupo}{origem.vigenciasAlternativas?.[grupo]?.inicio ? ` · desde ${formatarDataVigencia(origem.vigenciasAlternativas[grupo].inicio)}` : ''}
            </button>
          ))}
          <input
            type="text"
            value={novoGrupoNome}
            onChange={(e) => setNovoGrupoNome(e.target.value)}
            placeholder="Rótulo da nova tabela alternativa (ex.: OTR/Fora de estrada)"
            style={{ minWidth: 260 }}
          />
          <button className="btn-secondary" onClick={criarNovoGrupo} disabled={!novoGrupoNome.trim()}>+ Adicionar tabela alternativa</button>
          {grupoAtivo ? (
            <button
              className="btn-danger"
              onClick={() => {
                if (!window.confirm(`Excluir a tabela alternativa "${grupoAtivo}" (todas as rotas e cotações dela)?`)) return;
                store.excluirGrupoTabelaAlternativa(transportadora.id, origem.id, grupoAtivo);
                setGrupoAtivo(null);
              }}
            >
              Excluir esta tabela alternativa
            </button>
          ) : null}
          {grupoAtivo ? (
            <VigenciaTabelaAlternativa
              key={`${origem.id}::${grupoAtivo}`}
              vigencia={origem.vigenciasAlternativas?.[grupoAtivo]}
              onSalvar={(vigencia) => store.salvarVigenciaTabelaAlternativa(transportadora.id, origem.id, grupoAtivo, vigencia)}
            />
          ) : null}
          <span style={{ width: '100%', fontSize: 12, color: '#64748b' }}>
            Rotas, cotações, generalidades e taxas especiais cadastradas aqui valem só pra esta origem e só pra esta tabela ({grupoAtivo || 'principal'}). Generalidades e taxas especiais sem cadastro próprio na tabela alternativa usam as da tabela principal. Sem nenhuma alternativa cadastrada, o comportamento é idêntico ao de sempre.
          </span>
        </div>
      ) : null}
      {aba === 'cadastro' && <CadastroOrigemTab transportadoraId={transportadora.id} origem={origem} store={store} />}
      {aba === 'canal' && <CanalTab transportadoraId={transportadora.id} origem={origem} store={store} />}
      {aba === 'generalidades' && <GeneralidadesTab transportadoraId={transportadora.id} origem={origem} store={store} grupoTabelaAlternativa={grupoAtivo} />}
      {!origemCarregada && origem.resumoCarregado && (aba === 'rotas' || aba === 'cotacoes' || aba === 'taxas') && (
        <TabelaPaginadaServidor
          title={aba === 'rotas' ? 'Rota' : aba === 'cotacoes' ? 'Frete' : 'Taxa especial'}
          secao={aba}
          origem={origem}
          grupo={grupoAtivo}
          columns={aba === 'rotas' ? rotasColumns : aba === 'cotacoes' ? cotacoesColumns : taxasColumns}
          total={aba === 'rotas' ? contagemOrigem(origem).rotas : aba === 'cotacoes' ? contagemOrigem(origem).cotacoes : contagemOrigem(origem).taxas}
          onCarregarTudo={() => store.carregarOrigemCompleta?.(transportadora.id, origem.id)}
        />
      )}
      {aba === 'rotas' && (origemCarregada || !origem.resumoCarregado) && <CrudTab title="Rota" secao="rotas" tipoImportacao="rotas" origem={origem} transportadora={transportadora} store={store} columns={rotasColumns} fields={rotasFields} grupoTabelaAlternativa={grupoAtivo} hint={<>Use <strong>Baixar Modelo</strong> para subir rotas no padrão do seu arquivo real. Também há <strong>Exportar</strong> e <strong>Excluir Tudo</strong>.</>} />}
      {aba === 'cotacoes' && (origemCarregada || !origem.resumoCarregado) && <CrudTab title="Cotação" secao="cotacoes" tipoImportacao="cotacoes" origem={origem} transportadora={transportadora} store={store} columns={cotacoesColumns} fields={cotacoesFields} grupoTabelaAlternativa={grupoAtivo} hint={<>Fretes/cotações aceitam importação no modelo com <strong>Rota do frete</strong>, pesos, excesso, taxa aplicada e percentual.</>} />}
      {aba === 'taxas' && (origemCarregada || !origem.resumoCarregado) && <TaxasEspeciaisTab origem={origem} transportadora={transportadora} store={store} grupoTabelaAlternativa={grupoAtivo} />}
      {aba === 'tabelas' && <TabelasOrigemTab transportadora={transportadora} origem={origem} sessao={sessao} />}
      <InconsistenciasModal open={inconsistenciasOpen} title="Inconsistências da origem" transportadora={transportadora} origem={origem} onClose={() => setInconsistenciasOpen(false)} />
      <ModalChamadoAmdTabela
        open={chamadoAmdOpen}
        transportadora={transportadora}
        origens={[origem]}
        origemPadrao={origem?.cidade || ''}
        canalPadrao={canalOrigemValor(canaisOrigem(origem))}
        sessao={sessao}
        onCriado={(solicitacao) => setFeedbackChamado(`Chamado ${solicitacao?.protocolo || ''} aberto na Central de Solicitações.`)}
        onClose={() => setChamadoAmdOpen(false)}
      />
    </div>
  );
}

export default function TransportadorasPage({ transportadoras, transportadoraSelecionadaId, origemSelecionadaId, onOpenTransportadora, onOpenOrigem, onVoltar, store, sessao }) {
  const transportadora = useMemo(() => transportadoras.find((item) => String(item.id) === String(transportadoraSelecionadaId)), [transportadoras, transportadoraSelecionadaId]);
  const origem = useMemo(() => (transportadora?.origens || []).find((item) => String(item.id) === String(origemSelecionadaId)), [transportadora, origemSelecionadaId]);

  React.useEffect(() => {
    // O carregamento completo agora é manual pelo botão "Atualizar dados".
    // Isso evita que a tela recarregue do Supabase e reverta uma edição em andamento.
  }, [transportadoraSelecionadaId, transportadora, store]);

  return (
    <>
      <AmdProcessingOverlay
        ativo={Boolean(store?.syncStatus?.sincronizando)}
        progresso={null}
        mensagemRodape="Pode levar mais tempo em transportadoras com muitas rotas/cotações."
      />
      {!transportadora
        ? <TransportadorasList items={transportadoras} onOpen={onOpenTransportadora} store={store} />
        : !origem
          ? <OrigensList transportadora={transportadora} onBack={onVoltar} onOpenOrigin={onOpenOrigem} store={store} sessao={sessao} />
          : <OrigemDetailErrorBoundary onBack={onVoltar}><OrigemDetail transportadora={transportadora} origem={origem} onBack={onVoltar} store={store} sessao={sessao} /></OrigemDetailErrorBoundary>}
    </>
  );
}
