// Fila unica da Operacao Lotacao dentro de "Autorizacoes Lotacao".
//
// Antes a Operacao respondia em Lotacao Operacao > Aprovacoes, que mistura tres fontes:
//  - audit_solicitacoes_informacao: questionamento "informar a DIST/viagem do CT-e" (Auditoria Lotacao / Robo);
//  - lotacao_solicitacoes: excedente do saldo da viagem lancado na Auditoria Lotacao (legado);
//  - transporte_autorizacoes (canal LOTACAO): excedente aberto pelo Robo Auditor (fila nova).
// Aqui as duas primeiras aparecem junto da terceira, gravando NOS MESMOS registros e com os mesmos status
// que o motor de auditoria ja le (vinculo CT-e -> DIST e adicional aprovado da viagem). Nada e copiado,
// entao Auditoria Lotacao, Lotacao Operacao e Autorizacoes Lotacao sempre mostram o mesmo estado.
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabaseClient';
import { normalizarTexto } from '../utils/lotacaoFluxoCargas';
import {
  PREFIXO_QUESTIONAMENTO_AUDITORIA_LOTACAO,
  STATUS_AGUARDANDO_COMPLEMENTO_OPERACAO,
} from './lotacaoPendenciaFlow';
import {
  atualizarSolicitacaoInfoSupabase,
  atualizarSolicitacaoSupabase,
  registrarEventoHistoricoSupabase,
} from './lotacaoSupabaseService';

// Mesmos status que a Operacao enxerga como "pendente" na tela antiga.
const STATUS_QUESTIONAMENTO_PENDENTE = ['AGUARDANDO_INFORMACAO', 'AGUARDANDO_RESPOSTA', STATUS_AGUARDANDO_COMPLEMENTO_OPERACAO, 'PENDENTE', 'PENDENTE_OPERACAO', 'AGUARDANDO_OPERACAO', 'ABERTO', 'EM_ANALISE'];
// Questionamento ja respondido/encerrado: uma copia pendente do mesmo CT-e e so duplicata.
const STATUS_QUESTIONAMENTO_RESOLVIDO = ['RESPONDIDO_OPERACAO', 'FINALIZADO', 'TRATADO', 'ENCERRADO'];
const STATUS_EXCEDENTE_PENDENTE = ['EXCEDEU_AGUARDANDO_OPERACAO', 'PENDENTE', 'PENDENTE_OPERACAO', 'AGUARDANDO_OPERACAO'];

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

// Excedentes legados (Auditoria Lotacao manual -> lotacao_solicitacoes) ainda aguardando a Operacao.
export async function listarExcedentesLegadosPendentes() {
  const { data, error } = await db()
    .from('lotacao_solicitacoes')
    .select('*')
    .in('status', STATUS_EXCEDENTE_PENDENTE)
    .order('criado_em', { ascending: true });
  if (error) throw new Error(`Excedentes de lotacao: ${error.message}`);
  return (data || []).filter((s) => s.tipo !== 'CUSTO_ADICIONAL').map((s) => ({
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
