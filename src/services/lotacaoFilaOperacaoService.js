// Fila unica da Operacao Lotacao dentro de "Autorizacoes Lotacao".
//
// Antes a Operacao respondia em Lotacao Operacao > Aprovacoes, que mistura quatro fontes:
//  - audit_solicitacoes_informacao: questionamento "informar a DIST/viagem do CT-e" (Auditoria Lotacao / Robo);
//  - lotacao_solicitacoes: excedente do saldo da viagem lancado na Auditoria Lotacao (legado);
//  - transporte_autorizacoes (canal LOTACAO): excedente aberto pelo Robo Auditor (fila nova);
//  - audit_pendencias: excedente calculado pela Auditoria antes da unificacao (fonte historica).
// Aqui as quatro aparecem juntas, gravando nos mesmos registros que o motor ja le.
// Nada e copiado — Auditoria Lotacao, Lotacao Operacao e Autorizacoes Lotacao sempre mostram o mesmo estado.
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import { normalizarTexto } from '../utils/lotacaoFluxoCargas';
import {
  PREFIXO_QUESTIONAMENTO_AUDITORIA_LOTACAO,
  STATUS_AGUARDANDO_COMPLEMENTO_OPERACAO,
} from './lotacaoPendenciaFlow';
import {
  atualizarSolicitacaoInfoSupabase,
  atualizarSolicitacaoSupabase,
  atualizarPendenciaAuditoriaSupabase,
  registrarEventoHistoricoSupabase,
} from './lotacaoSupabaseService';

// Mesmos status que a Operacao enxerga como "pendente" na tela antiga.
const STATUS_QUESTIONAMENTO_PENDENTE = ['AGUARDANDO_INFORMACAO', 'AGUARDANDO_RESPOSTA', STATUS_AGUARDANDO_COMPLEMENTO_OPERACAO, 'PENDENTE', 'PENDENTE_OPERACAO', 'AGUARDANDO_OPERACAO', 'ABERTO', 'EM_ANALISE'];
// Questionamento ja respondido/encerrado: uma copia pendente do mesmo CT-e e so duplicata.
const STATUS_QUESTIONAMENTO_RESOLVIDO = ['RESPONDIDO_OPERACAO', 'FINALIZADO', 'TRATADO', 'ENCERRADO'];
const STATUS_EXCEDENTE_PENDENTE = ['EXCEDEU_AGUARDANDO_OPERACAO', 'PENDENTE', 'PENDENTE_OPERACAO', 'AGUARDANDO_OPERACAO', 'AGUARDANDO_INFORMACAO', 'AGUARDANDO_INFORMAÇÃO', 'AGUARDANDO_COMPLEMENTO_OPERACAO', 'EM_ANALISE', 'EM_ANÁLISE', 'EM_TRATATIVA', 'ABERTO', 'DEVOLVIDO_AUDITORIA', 'DEVOLVIDO', 'RETORNADO_AUDITORIA'];

const ORIGEM_TELA = 'AUTORIZACOES_LOTACAO';
const digitos = (v) => String(v || '').replace(/\D/g, '');
const semZeros = (v) => String(v || '').replace(/^0+(?=\d)/, '');

function db() {
  if (!isSupabaseConfigured()) throw new Error('Supabase nao configurado.');
  return getSupabaseClient();
}

function campoDescricao(texto = '', nomes = []) {
  for (const nome of nomes) {
    const escapado = nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = String(texto || '').match(new RegExp(`^\\s*(?:[-–]\\s*)?${escapado}\\s*:\\s*([^\\n\\r]+)`, 'im'));
    if (m?.[1]) return m[1].trim();
  }
  return '';
}

function moeda(texto = '') {
  const limpo = String(texto || '').replace(/[^\d,.-]/g, '');
  if (!limpo) return 0;
  const n = Number(limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo);
  return Number.isFinite(n) ? n : 0;
}

function chaveCteDoQuestionamento(q = {}) {
  const chave = digitos(q.chave_informada) || digitos(campoDescricao(q.descricao_problema, ['Chave CT-e', 'Chave CTe']));
  return chave.length === 44 ? chave : '';
}

function numeroCteDoQuestionamento(q = {}, chave = '') {
  const numero = digitos(q.numero_informado) || digitos(campoDescricao(q.descricao_problema, ['Número CT-e', 'Numero CT-e', 'Número CTe', 'Numero CTe']));
  if (numero) return semZeros(numero);
  return chave ? semZeros(chave.slice(25, 34)) : '';
}

function montarQuestionamento(grupo = []) {
  const q = grupo[0];
  const desc = q.descricao_problema || '';
  const chave = chaveCteDoQuestionamento(q);
  return {
    tipoFila: 'QUESTIONAMENTO',
    id: q.id,
    ids: grupo.map((x) => x.id),
    status: q.status,
    complemento: String(q.status || '').toUpperCase() === STATUS_AGUARDANDO_COMPLEMENTO_OPERACAO,
    chaveCte: chave,
    numeroCte: numeroCteDoQuestionamento(q, chave),
    fatura: q.fatura || '',
    transportadora: q.transportadora || campoDescricao(desc, ['Transportadora CT-e', 'Transportadora']),
    origem: campoDescricao(desc, ['Origem']),
    destino: campoDescricao(desc, ['Destino']),
    emissao: campoDescricao(desc, ['Emissão', 'Emissao']),
    valorCte: moeda(campoDescricao(desc, ['Valor CT-e', 'Valor CTe'])),
    valorNf: moeda(campoDescricao(desc, ['Valor NF'])),
    motivo: campoDescricao(desc, ['Motivo principal']),
    observacaoAuditor: campoDescricao(desc, ['Observação do auditor', 'Observacao do auditor']),
    complementoAuditoria: q.observacao_tratamento || q.resposta || '',
    abertoPor: q.aberto_por_nome || '',
    abertoEm: q.created_at || '',
    descricao: desc,
  };
}

// Questionamentos de lotacao aguardando a Operacao, um por CT-e (copias pendentes do mesmo CT-e viram uma
// linha so e sao respondidas juntas; CT-e que ja tem resposta da Operacao nao volta para a fila).
export async function listarQuestionamentosLotacaoPendentes() {
  const client = db();
  const { data, error } = await client
    .from('audit_solicitacoes_informacao')
    .select('id,status,chave_informada,numero_informado,transportadora,fatura,descricao_problema,observacao_tratamento,resposta,aberto_por_nome,created_at')
    .in('status', STATUS_QUESTIONAMENTO_PENDENTE)
    .order('created_at', { ascending: true });
  if (error) throw new Error(`Questionamentos de lotacao: ${error.message}`);
  const pendentes = (data || []).filter((q) => String(q.descricao_problema || '').startsWith(PREFIXO_QUESTIONAMENTO_AUDITORIA_LOTACAO));

  const chaves = [...new Set(pendentes.map(chaveCteDoQuestionamento).filter(Boolean))];
  const resolvidas = new Set();
  for (let i = 0; i < chaves.length; i += 100) {
    const { data: outros, error: erroOutros } = await client
      .from('audit_solicitacoes_informacao')
      .select('chave_informada')
      .in('chave_informada', chaves.slice(i, i + 100))
      .in('status', STATUS_QUESTIONAMENTO_RESOLVIDO);
    if (erroOutros) throw new Error(`Questionamentos de lotacao: ${erroOutros.message}`);
    (outros || []).forEach((o) => resolvidas.add(digitos(o.chave_informada)));
  }

  const grupos = new Map();
  pendentes.forEach((q) => {
    const chave = chaveCteDoQuestionamento(q);
    if (chave && resolvidas.has(chave)) return;
    const k = chave || `ID|${q.id}`;
    grupos.set(k, [...(grupos.get(k) || []), q]);
  });
  return [...grupos.values()].map(montarQuestionamento);
}

// Viagens do fluxo de cargas que podem ser a do CT-e: pela DIST digitada ou, sem ela, pelo numero do CT-e
// informado no fluxo (coluna CT-e da viagem).
export async function buscarViagensLotacao({ dist = '', numeroCte = '' } = {}) {
  const client = db();
  const colunas = 'id,dist,cte,transportadora,origem,uf_origem,destino,uf_destino,tipo_veiculo,frete_transp,pedagio,status,coleta_planejada';
  let query = client.from('lotacao_cargas').select(colunas).limit(30);
  const termoDist = String(dist || '').trim();
  const numero = semZeros(digitos(numeroCte));
  if (termoDist) query = query.ilike('dist', `%${termoDist}%`);
  else if (numero) query = query.ilike('cte', `%${numero}%`);
  else return [];
  const { data, error } = await query;
  if (error) throw new Error(`Buscar viagem: ${error.message}`);
  return (data || [])
    .filter((c) => !/CANCEL/i.test(String(c.status || '')))
    .filter((c) => termoDist || String(c.cte || '').split(/[^0-9]+/).some((n) => n && semZeros(n) === numero))
    .map((c) => ({ ...c, valorViagem: Number(c.frete_transp || 0) + Number(c.pedagio || 0) }));
}

function usuarioEvento(usuario = {}) {
  return { userId: usuario.id || '', userName: usuario.nome || usuario.email || '', userEmail: usuario.email || '' };
}

// Operacao informa a viagem: grava o vinculo (dist/carga_id) que o motor usa para auditar o CT-e pela DIST.
// Se o CT-e passar do saldo da viagem, o Robo Auditor abre o excedente nesta mesma fila (transporte_autorizacoes).
export async function responderQuestionamentoComViagem(item, viagem, { justificativa, usuario } = {}) {
  const texto = String(justificativa || '').trim();
  if (!texto) throw new Error('Informe a justificativa (obrigatoria).');
  if (!viagem?.id || !viagem?.dist) throw new Error('Escolha a viagem (DIST) do CT-e.');
  const agora = new Date().toISOString();
  const resposta = `DIST/viagem ${viagem.dist} informada pela Operacao em Autorizacoes Lotacao.`;
  for (const id of item.ids || [item.id]) {
    await atualizarSolicitacaoInfoSupabase(id, 'RESPONDIDO_OPERACAO', {
      resposta,
      resposta_operacao: resposta,
      justificativa_operacao: texto,
      observacao_tratamento: texto,
      dist: viagem.dist,
      dist_key: normalizarTexto(viagem.dist),
      carga_id: String(viagem.id),
      respondido_por_id: usuario?.id || '',
      respondido_por_nome: usuario?.nome || usuario?.email || '',
      respondido_por_email: usuario?.email || '',
      respondido_em: agora,
    });
    await registrarEventoHistoricoSupabase({
      solicitacaoInfoId: id, ...usuarioEvento(usuario), acao: 'RESPONDIDO_OPERACAO', statusAnterior: item.status || '',
      statusNovo: 'RESPONDIDO_OPERACAO', comentario: `${resposta}\n\nJustificativa: ${texto}`, origemTela: ORIGEM_TELA,
    }).catch(() => null);
  }
}

// Operacao nao reconhece o CT-e / nao e lotacao: volta para a Auditoria com a justificativa.
export async function devolverQuestionamentoAuditoria(item, { justificativa, usuario } = {}) {
  const texto = String(justificativa || '').trim();
  if (!texto) throw new Error('Informe a justificativa (obrigatoria).');
  const agora = new Date().toISOString();
  for (const id of item.ids || [item.id]) {
    await atualizarSolicitacaoInfoSupabase(id, 'DEVOLVIDO_AUDITORIA', {
      resposta: texto,
      resposta_operacao: texto,
      justificativa_operacao: texto,
      observacao_tratamento: texto,
      respondido_por_id: usuario?.id || '',
      respondido_por_nome: usuario?.nome || usuario?.email || '',
      respondido_por_email: usuario?.email || '',
      respondido_em: agora,
    });
    await registrarEventoHistoricoSupabase({
      solicitacaoInfoId: id, ...usuarioEvento(usuario), acao: 'DEVOLVIDO_AUDITORIA', statusAnterior: item.status || '',
      statusNovo: 'DEVOLVIDO_AUDITORIA', comentario: texto, origemTela: ORIGEM_TELA,
    }).catch(() => null);
  }
}

const estaAberto = (s) => {
  const raw = String(s || '').trim().toUpperCase();
  return STATUS_EXCEDENTE_PENDENTE.includes(raw);
};

// Excedentes legados (Auditoria Lotacao manual -> lotacao_solicitacoes) ainda aguardando a Operacao.
// Carrega tudo e filtra no cliente, igual a tela da Auditoria, para nao perder itens por diferenca de status.
export async function listarExcedentesLegadosPendentes() {
  const { data, error } = await db()
    .from('lotacao_solicitacoes')
    .select('*')
    .order('criado_em', { ascending: true });
  if (error) throw new Error(`Excedentes de lotacao: ${error.message}`);
  return (data || []).filter((s) => s.tipo !== 'CUSTO_ADICIONAL' && estaAberto(s.status)).map((s) => ({
    tipoFila: 'EXCEDENTE_LEGADO',
    id: s.id,
    status: s.status,
    dist: s.dist || '',
    numeroCte: s.cte || '',
    fatura: s.fatura || '',
    transportadora: s.transportadora || '',
    origem: s.origem || '',
    destino: s.destino || '',
    tipoVeiculo: s.tipo_veiculo || '',
    valorViagem: Number(s.valor_autorizado_carga || 0),
    saldoAnterior: Number(s.saldo_anterior || 0),
    valorLancado: Number(s.valor_lancado || 0),
    excedente: Number(s.excedente ?? s.valor_adicional ?? 0),
    observacao: s.observacao || '',
    abertoEm: s.criado_em || '',
  }));
}

// Mesmo status da tela antiga (APROVADO/RECUSADO): o motor soma o adicional aprovado ao saldo da DIST.
export async function decidirExcedenteLegado(item, { aprovar, justificativa, usuario } = {}) {
  const texto = String(justificativa || '').trim();
  if (!texto) throw new Error('Informe a justificativa (obrigatoria).');
  const status = aprovar ? 'APROVADO' : 'RECUSADO';
  const quem = usuario?.nome || usuario?.email || '';
  await atualizarSolicitacaoSupabase(item.id, status, `${texto}${quem ? ` (${quem}, Autorizacoes Lotacao)` : ''}`);
}

// ============================================================
// Excedente de lotacao = autorizacao (transporte_autorizacoes, canal LOTACAO), igual ao B2C/Atacado.
// O excedente lancado a mao na Auditoria Lotacao passa a abrir o mesmo registro que o Robo Auditor abre:
// a Operacao decide na fila unica e o valor autorizado soma ao calculado do CT-e na fatura.
// ============================================================
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const ERRO_EXCEDENTE_RECUSADO = 'EXCEDENTE_RECUSADO';

// Abre a autorizacao do excedente (uma por CT-e). Devolve { criada, reaberta, jaExistia }.
// Ja recusado pela Operacao: so volta para a fila com reabrirRecusada (confirmacao do auditor).
export async function criarAutorizacaoExcedenteLotacao({ chaveCte, viagem = {}, lancamento = {}, usuario = {}, observacao = '', reabrirRecusada = false }) {
  const chave = digitos(chaveCte);
  if (chave.length !== 44) throw new Error('CT-e sem chave de 44 digitos: nao da para abrir a autorizacao.');
  const client = db();
  const { data: existentes, error } = await client.from('transporte_autorizacoes').select('id,status,observacao_gestor,decidido_por')
    .eq('ativo', true).eq('canal', 'LOTACAO').eq('chave_cte', chave)
    .order('enviado_em', { ascending: false }).order('id').limit(1);
  if (error) throw new Error(`Autorizacoes de lotacao: ${error.message}`);
  const existente = (existentes || [])[0];
  if (existente && existente.status !== 'RECUSADA') return { criada: false, jaExistia: existente };
  if (existente && !reabrirRecusada) {
    const recusa = new Error(`A Operacao ja recusou o excedente deste CT-e${existente.decidido_por ? ` (${existente.decidido_por})` : ''}${existente.observacao_gestor ? `: ${existente.observacao_gestor}` : ''}.`);
    recusa.code = ERRO_EXCEDENTE_RECUSADO;
    throw recusa;
  }
  const valorViagem = Number(viagem.valorComparacao ?? viagem.valorViagem ?? lancamento.valorAutorizadoCarga ?? 0) || 0;
  const saldo = Number(lancamento.saldoAnterior || 0);
  const excedente = Number(lancamento.excedente || 0);
  const quem = usuario.nome || usuario.email || 'Auditoria Lotacao';
  const row = {
    canal: 'LOTACAO', origem: 'AUDITORIA', status: 'PENDENTE', chave_cte: chave,
    transportadora: viagem.transportadora || null,
    cidade_origem: viagem.origem || null, cidade_destino: viagem.destino || null,
    valor_cte: Number(lancamento.valorLancado || 0), valor_calculado: saldo, valor_divergente: excedente,
    observacao_auditoria: `[AUDITORIA] Viagem ${viagem.dist || '-'} (${viagem.origem || ''} -> ${viagem.destino || ''}, ${viagem.tipoVeiculo || viagem.tipo_veiculo || ''}): valor da viagem ${brl(valorViagem)}, saldo antes deste CT-e ${brl(saldo)}, CT-e cobrou ${brl(lancamento.valorLancado)}; excedente ${brl(excedente)}.${observacao ? ` Obs.: ${observacao}` : ''}`,
    enviado_por: quem,
  };
  if (existente) {
    const anterior = `Recusado antes por ${existente.decidido_por || 'Operacao'}: ${existente.observacao_gestor || '-'}`;
    // Filtra o status: se alguem mudou a decisao nesse meio tempo, nao sobrescreve.
    const { data: reabertas, error: erroReabrir } = await client.from('transporte_autorizacoes').update({
      ...row,
      observacao_auditoria: `${row.observacao_auditoria}\n${anterior}`,
      enviado_em: new Date().toISOString(),
      valor_autorizado: 0, observacao_gestor: null, decidido_por: null, decidido_em: null,
    }).eq('id', existente.id).eq('status', 'RECUSADA').select('id');
    if (erroReabrir) throw new Error(`Reabrir excedente: ${erroReabrir.message}`);
    if (!(reabertas || []).length) throw new Error('O excedente mudou de situacao agora; atualize a tela e tente de novo.');
    return { criada: false, reaberta: true };
  }
  const { error: erroInsert } = await client.from('transporte_autorizacoes').insert(row);
  if (erroInsert) throw new Error(`Enviar excedente para autorizacao: ${erroInsert.message}`);
  return { criada: true };
}

const STATUS_AUTORIZACAO_PARA_AUDITORIA = { PENDENTE: 'EXCEDEU_AGUARDANDO_OPERACAO', AUTORIZADA: 'APROVADO_OPERACAO', RECUSADA: 'RECUSADO_OPERACAO' };

// Autorizacoes de lotacao no formato das solicitacoes da tela Auditoria Lotacao, para a Bianca acompanhar
// o que esta com a Operacao. Conferencia da auditoria (finalizado_auditoria_em) = finalizado.
export async function listarAutorizacoesLotacaoParaAuditoria() {
  const { data, error } = await db().from('transporte_autorizacoes').select('*')
    .eq('ativo', true).eq('canal', 'LOTACAO').order('enviado_em', { ascending: false }).limit(5000);
  if (error) throw new Error(`Autorizacoes de lotacao: ${error.message}`);
  return (data || []).map((a) => {
    const obs = String(a.observacao_auditoria || '');
    const dist = (obs.match(/Viagem\s+(.+?)\s+\(/) || [])[1] || '';
    const chave = digitos(a.chave_cte);
    const autorizado = a.status === 'AUTORIZADA';
    const status = autorizado && a.finalizado_auditoria_em ? 'FINALIZADO' : (STATUS_AUTORIZACAO_PARA_AUDITORIA[a.status] || a.status);
    return {
      id: `aut-${a.id}`,
      autorizacaoId: a.id,
      fonteFluxo: 'TRANSPORTE_AUTORIZACAO',
      tipo: 'EXCEDENTE_AUTORIZACAO',
      origemSolicitacao: 'AUTORIZACOES_LOTACAO',
      dist,
      distKey: dist ? normalizarTexto(dist) : '',
      cte: chave ? semZeros(chave.slice(25, 34)) : '',
      chaveCte: chave,
      fatura: '',
      transportadora: a.transportadora || '',
      origem: a.cidade_origem || '',
      destino: a.cidade_destino || '',
      valorLancado: Number(a.valor_cte || 0),
      saldoAnterior: Number(a.valor_calculado || 0),
      excedente: Number(a.valor_divergente || 0),
      valorAdicional: autorizado ? Number(a.valor_autorizado || 0) : Number(a.valor_divergente || 0),
      valorAdicionalAprovado: autorizado ? Number(a.valor_autorizado || 0) : 0,
      status,
      observacao: obs,
      resposta: a.observacao_gestor || '',
      resposta_operacao: a.observacao_gestor || '',
      auditedByName: a.enviado_por || '',
      criadoEm: a.enviado_em || a.created_at,
      created_at: a.enviado_em || a.created_at,
      atualizadoEm: a.finalizado_auditoria_em || a.decidido_em || '',
    };
  });
}

// Acao da Auditoria Lotacao sobre uma autorizacao: finalizar = conferido; pedir complemento = volta para a fila.
// Ja autorizada nao volta: perderia o valor liberado e travaria a fatura.
export async function atualizarAutorizacaoLotacaoPelaAuditoria(item, status, texto = '', usuario = {}) {
  const st = String(status || '').toUpperCase();
  const client = db();
  if (['FINALIZADO', 'TRATADO', 'LIBERADO_PAGAMENTO', 'AUDITADO_OK'].includes(st)) {
    const { data: feitas, error } = await client.from('transporte_autorizacoes').update({
      finalizado_auditoria_em: new Date().toISOString(),
      finalizado_auditoria_por: usuario?.nome || usuario?.email || '',
    }).eq('id', item.autorizacaoId).eq('ativo', true).eq('status', 'AUTORIZADA').select('id');
    if (error && /finalizado_auditoria/i.test(error.message || '')) throw new Error('Falta aplicar a migration 20261202_005_autorizacoes_finalizado_auditoria.sql para finalizar.');
    if (error) throw new Error(error.message);
    if (!(feitas || []).length) throw new Error('So da para finalizar excedente autorizado pela Operacao.');
    return;
  }
  if (st === STATUS_AGUARDANDO_COMPLEMENTO_OPERACAO) {
    const quem = usuario?.nome || usuario?.email || 'Auditoria';
    const { data: voltaram, error } = await client.from('transporte_autorizacoes').update({
      status: 'PENDENTE', valor_autorizado: 0, decidido_por: null, decidido_em: null,
      observacao_auditoria: `${item.observacao || ''}\nComplemento pedido por ${quem}: ${texto}`.trim(),
    }).eq('id', item.autorizacaoId).eq('ativo', true).neq('status', 'AUTORIZADA').select('id');
    if (error) throw new Error(error.message);
    if (!(voltaram || []).length) throw new Error('Excedente ja autorizado pela Operacao: nao volta para a fila (o valor liberado seria perdido).');
    return;
  }
  throw new Error('Essa autorizacao e decidida pela Operacao em Autorizacoes Lotacao; aqui so da para finalizar ou pedir complemento.');
}

// ============================================================
// audit_pendencias — excedentes historicos da Auditoria Lotacao
// (criados antes da unificacao via transporte_autorizacoes)
// ============================================================

const STATUS_PENDENCIA_FILA = ['EXCEDEU_AGUARDANDO_OPERACAO', 'PENDENTE', 'PENDENTE_OPERACAO', 'AGUARDANDO_OPERACAO', 'AGUARDANDO_INFORMACAO', 'AGUARDANDO_INFORMAÇÃO', 'AGUARDANDO_COMPLEMENTO_OPERACAO', 'EM_ANALISE', 'EM_ANÁLISE', 'EM_TRATATIVA', 'ABERTO', 'DEVOLVIDO_AUDITORIA', 'DEVOLVIDO', 'RETORNADO_AUDITORIA'];

// Excedentes em audit_pendencias que ainda nao foram para transporte_autorizacoes.
// Exibidos na mesma fila de Autorizacoes Lotacao — ao aprovar, gravam em lotacao_solicitacoes
// (que o backend ja le) E atualizam audit_pendencias, mantendo a Auditoria Lotacao em sincronia.
export async function listarPendenciasExcedenteAuditoria() {
  const { data, error } = await db()
    .from('audit_pendencias')
    .select('id,dist,dist_key,cte,fatura,transportadora,valor_lancado,valor_autorizado,valor_excedente,status,observation,audited_by_name,audited_at,created_at')
    .order('created_at', { ascending: true });
  if (error) throw new Error(`Pendencias de auditoria: ${error.message}`);
  return (data || []).filter((p) => estaAberto(p.status)).map((p) => {
    const chaveCte = digitos(p.cte).length === 44 ? digitos(p.cte) : '';
    const numeroCte = chaveCte ? semZeros(chaveCte.slice(25, 34)) : semZeros(digitos(p.cte));
    return {
      tipoFila: 'PENDENCIA_EXCEDENTE',
      id: p.id,
      status: p.status,
      dist: p.dist || '',
      numeroCte,
      chaveCte,
      fatura: p.fatura || '',
      transportadora: p.transportadora || '',
      valorViagem: Number(p.valor_original ?? p.valor_autorizado ?? 0),
      saldoAnterior: Number(p.valor_autorizado ?? 0),
      valorLancado: Number(p.valor_lancado ?? 0),
      excedente: Number(p.valor_excedente ?? 0),
      observacao: p.observation || '',
      abertoEm: p.created_at || '',
      abertoPor: p.audited_by_name || '',
    };
  });
}

async function inserirSolicitacaoAprovadaDb(item, { texto, quem }) {
  const { error } = await db().from('lotacao_solicitacoes').insert({
    tipo: 'EXCEDENTE_AUDITORIA',
    origem_solicitacao: 'AUTORIZACOES_LOTACAO',
    dist: item.dist || '',
    dist_key: normalizarTexto(item.dist || ''),
    cte: item.numeroCte || '',
    fatura: item.fatura || '',
    transportadora: item.transportadora || '',
    saldo_anterior: Number(item.saldoAnterior || 0),
    valor_lancado: Number(item.valorLancado || 0),
    excedente: Number(item.excedente || 0),
    valor_adicional: Number(item.excedente || 0),
    status: 'APROVADO',
    resposta: `${texto}${quem ? ` (${quem}, Autorizacoes Lotacao)` : ''}`,
    criado_em: new Date().toISOString(),
    atualizado_em: new Date().toISOString(),
  });
  if (error) throw new Error(`Registrar aprovacao na fila: ${error.message}`);
}

// Operacao decide sobre excedente de audit_pendencias.
// Aprovacao: atualiza audit_pendencias para APROVADO_OPERACAO e registra em lotacao_solicitacoes
// (o backend computa esse valor no saldo da DIST, liberando a divergencia na fatura).
export async function decidirPendenciaExcedente(item, { aprovar, valorAprovado, justificativa, usuario } = {}) {
  const texto = String(justificativa || '').trim();
  if (!texto) throw new Error('Informe a justificativa (obrigatoria).');
  const agora = new Date().toISOString();
  const quem = usuario?.nome || usuario?.email || '';
  const sufixo = quem ? ` (${quem}, Autorizacoes Lotacao)` : '';
  if (aprovar) {
    const valor = Number(valorAprovado || item.excedente || 0);
    if (!(valor > 0)) throw new Error('Informe um valor autorizado maior que zero.');
    await atualizarPendenciaAuditoriaSupabase(item.id, 'APROVADO_OPERACAO', {
      valor_adicional_aprovado: valor,
      aprovado_por_name: quem,
      aprovado_em: agora,
      justificativa_operacao: `${texto}${sufixo}`,
    });
    // Registra em lotacao_solicitacoes para o backend incluir no saldo da DIST (mesmo caminho dos itens legados).
    await inserirSolicitacaoAprovadaDb({ ...item, excedente: valor }, { texto, quem }).catch(() => null);
    return;
  }
  await atualizarPendenciaAuditoriaSupabase(item.id, 'RECUSADO_OPERACAO', {
    motivo_recusa: `${texto}${sufixo}`,
    resposta_operacao: `${texto}${sufixo}`,
    justificativa_operacao: `${texto}${sufixo}`,
  });
}
