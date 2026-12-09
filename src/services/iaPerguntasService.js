import { decidirCorrecao, EM_CURSO, licoesAprovadas, novaCorrecao, respondidaPorIa } from '../utils/adaCorrecoes.js';
import { referenciasAda } from '../utils/adaConhecimento.js';
import { conferenciaGravada, ehTarefaConferencia, gravarConferencia, janelaDaPergunta, lerListaFaturas } from '../utils/conferenciaFaturasEmail.js';
import { getSupabaseClient } from '../lib/supabaseClient';
import { criarTabelaNegociacao } from './tabelasNegociacaoService';

export const CATEGORIAS_PERGUNTA = [
  { chave: 'FORMATAR_TABELA', label: 'Formatar tabela (modelo Verum/AMD)', dicaReferencia: 'Transportadora / origem / canal', pedeAnexo: true },
  { chave: 'VALIDAR_TABELA', label: 'Validar tabela (cadastro vs original)', dicaReferencia: 'Transportadora / origem' },
  { chave: 'ANALISE', label: 'Análise / estudo', dicaReferencia: 'Assunto da análise' },
  { chave: 'FATURA', label: 'Fatura', dicaReferencia: 'Número da fatura' },
  { chave: 'AUDITORIA', label: 'Auditoria / Robô', dicaReferencia: 'Número da fatura ou transportadora' },
  { chave: 'CTE', label: 'CT-e', dicaReferencia: 'Chave ou número do CT-e' },
  { chave: 'TABELA', label: 'Tabela de frete', dicaReferencia: 'Transportadora / origem' },
  { chave: 'AMD', label: 'Cálculo AMD', dicaReferencia: 'CT-e, fatura ou transportadora' },
  { chave: 'GERAL', label: 'Outro assunto', dicaReferencia: 'Opcional' },
  // Criada sozinha pelo agendador (tarefas fixas da IA); nao aparece em "Nova pergunta".
  { chave: 'TAREFA_FIXA', label: 'Tarefa fixa', dicaReferencia: '', interna: true },
];

// Quem atende: Claude (padrao, IA do Aldo de hora em hora), o agente da nuvem com OpenAI/Kimi ou a ADA (IA local,
// worker scripts/ada-worker.mjs, sem custo por pergunta; ver docs/ada.md).
export const ATENDENTES_IA = [
  { chave: 'CLAUDE', label: 'Claude', descricao: 'Atende tudo: dúvidas, formatação de tabela (inclusive PDF), análises e relatórios.' },
  { chave: 'OPENAI', label: 'OpenAI', descricao: 'Dúvidas consultando a base e formatação de tabela em planilha no modelo Verum.' },
  { chave: 'KIMI', label: 'Kimi', descricao: 'Dúvidas consultando a base e formatação de tabela em planilha no modelo Verum.' },
  { chave: 'ADA', label: 'ADA (local)', descricao: 'IA local, sem custo: dúvidas de fatura e CT-e, com evidências, e tabelas (confere, pede o que falta, converte para o AMD e bate com o cadastro). Responde quando o worker da ADA está ligado.' },
];
// Analise/estudo pede raciocinio sobre a base: fica com o Claude.
export const atendentesDaCategoria = (categoria) => {
  if (categoria === 'ANALISE') return ATENDENTES_IA.filter((a) => a.chave === 'CLAUDE');
  return ATENDENTES_IA;
};
const atendenteValido = (categoria, chave) => (atendentesDaCategoria(categoria).some((a) => a.chave === chave) ? chave : 'CLAUDE');
export const rotuloAtendente = (chave) => ATENDENTES_IA.find((a) => a.chave === chave)?.label || 'Claude';

export const STATUS_PERGUNTA = {
  PENDENTE: { label: 'Aguardando IA', cor: '#b7791f' },
  EM_ANALISE: { label: 'IA analisando', cor: '#3182ce' },
  EM_ANDAMENTO: { label: 'Em andamento', cor: '#6b46c1' },
  RESPONDIDA: { label: 'Respondida', cor: '#2f855a' },
  AGUARDANDO_HUMANO: { label: 'Precisa da equipe', cor: '#c05621' },
  ERRO: { label: 'Erro', cor: '#c53030' },
  ENCERRADA: { label: 'Encerrada', cor: '#718096' },
};

const MIGRATION = 'Aplicar a migration supabase/migrations/20261201_003_ia_perguntas.sql.';

function cliente() {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase não configurado.');
  return supabase;
}

function erroAmigavel(error) {
  const msg = error?.message || String(error || '');
  if (/atendente|trabalho/.test(msg) && /does not exist|schema cache|not find/i.test(msg)) return new Error('Falta aplicar a migration supabase/migrations/20261201_005_ia_perguntas_atendente.sql.');
  if (/qtd_anexos|atendido_por/.test(msg) && /does not exist|schema cache|not find/i.test(msg)) return new Error('Falta aplicar a migration supabase/migrations/20261201_004_ia_perguntas_anexos.sql.');
  if (/ia_perguntas/.test(msg) && /does not exist|schema cache|not find/i.test(msg)) return new Error(`Tabela de perguntas não existe. ${MIGRATION}`);
  return new Error(msg);
}

const agora = () => new Date().toISOString();

// OpenAI/Kimi atendem na nuvem: aciona o agente na hora (sem esperar o cron). Falha aqui nao atrapalha: o cron pega depois.
function acionarAgenteNuvem(pergunta) {
  if (!pergunta || pergunta.atendente === 'ADA') return; // a ADA atende pelo worker local
  // Claude atende fora do sistema: o servidor manda o e-mail avisando que ha chamado.
  const rota = ['OPENAI', 'KIMI'].includes(pergunta.atendente) ? 'agora=1' : 'avisar=1';
  try { fetch(`/api/ia-perguntas?${rota}`, { keepalive: true }).catch(() => {}); } catch { /* sem rede */ }
}

const BUCKET_ANEXOS = 'ia-perguntas-anexos';
const LIMITE_ANEXO_MB = 30;

export function urlAnexo(anexo) {
  if (anexo?.url) return anexo.url;
  const { data } = cliente().storage.from(BUCKET_ANEXOS).getPublicUrl(anexo?.path || '');
  return data?.publicUrl || '';
}

// Sobe os arquivos no Storage e devolve [{nome, tamanho, path, url}] para gravar na mensagem.
export async function enviarAnexos(arquivos = []) {
  const lista = Array.from(arquivos || []);
  if (!lista.length) return [];
  const client = cliente();
  const pasta = `${new Date().toISOString().slice(0, 10)}/${Math.random().toString(36).slice(2, 10)}`;
  const anexos = [];
  for (const arquivo of lista) {
    if (arquivo.size > LIMITE_ANEXO_MB * 1024 * 1024) throw new Error(`O arquivo "${arquivo.name}" passa de ${LIMITE_ANEXO_MB} MB.`);
    const nomeSeguro = arquivo.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${pasta}/${nomeSeguro}`;
    // eslint-disable-next-line no-await-in-loop
    const { error } = await client.storage.from(BUCKET_ANEXOS).upload(path, arquivo, { upsert: false, contentType: arquivo.type || undefined });
    if (error) throw new Error(`Erro ao anexar "${arquivo.name}": ${error.message}. Aplicar a migration 20261201_004_ia_perguntas_anexos.sql.`);
    const { data } = client.storage.from(BUCKET_ANEXOS).getPublicUrl(path);
    anexos.push({ nome: arquivo.name, tamanho: arquivo.size, path, url: data?.publicUrl || '' });
  }
  return anexos;
}

const contarAnexos = (mensagens = []) => mensagens.reduce((t, m) => t + (Array.isArray(m.anexos) ? m.anexos.length : 0), 0);

export async function listarPerguntas({ sessao, todas = false, limite = 300 } = {}) {
  let q = cliente().from('ia_perguntas').select('*').order('criado_em', { ascending: false }).limit(limite);
  if (!todas) q = q.eq('usuario_id', String(sessao?.id || ''));
  const { data, error } = await q;
  if (error) throw erroAmigavel(error);
  return data || [];
}

// origem (opcional): de onde veio o pedido, para devolver o resultado la (ex.: Portal de tabelas fracionado).
// dadosNegociacao (opcional, só FORMATAR_TABELA): { transportadora, cidade, uf, canal, cnpj } — cria rascunho de negociação e guarda o ID em origem.
// dadosValidacao (opcional, só VALIDAR_TABELA): { transportadoraId, transportadoraNome, origem, fisicas, negociacoes } — monta cabeçalho p/ todas as IAs.
export async function criarPergunta({ sessao, categoria, referencia, pergunta, arquivos = [], atendente = 'CLAUDE', origem = null, dadosNegociacao = null, dadosValidacao = null }) {
  let texto = String(pergunta || '').trim();
  if (categoria !== 'VALIDAR_TABELA' && texto.length < 10) throw new Error('Descreva a pergunta com um pouco mais de detalhe.');

  if (categoria === 'VALIDAR_TABELA' && dadosValidacao?.transportadoraNome && dadosValidacao?.origem) {
    const { transportadoraNome, origem: origemVal, fisicas = [], negociacoes = [] } = dadosValidacao;
    const fis = fisicas[0];
    const fisRef = fis
      ? `Tabela original no sistema: ${fis.nome_arquivo}${fis.data_documento ? ` (vigência ${fis.data_documento})` : ''}${fis.enviado_em ? `, enviada em ${fis.enviado_em.slice(0, 10)}` : ''}\nURL: ${fis.url || ''}`
      : 'Tabela original no sistema: nenhum arquivo físico cadastrado para esta origem.';
    const negRef = negociacoes.length
      ? `Negociações encontradas no sistema:\n${negociacoes.map((n) => `  - ${n.transportadora} · ${n.canal} · ${n.origem} · AMD ${n.numero_amd || '-'} · ${n.status_gestao || '-'} (${String(n.created_at || '').slice(0, 10)})`).join('\n')}`
      : 'Negociações registradas: nenhuma encontrada para esta transportadora/origem.';
    const instrucoes = `\nINSTRUÇÕES:\n1. Use consultar_tabela nas tabelas: origens (filtro transportadora + cidade), depois rotas e cotacoes (filtro origem_id) e generalidades (filtro origem_id) para obter o cadastro vigente.\n2. Compare com a tabela original acima (faixas de peso, valores, taxas, cobertura).\n3. Liste: (a) o que bate, (b) o que diverge, (c) o que falta em um dos lados.\n4. Informe se o cadastro está correto ou precisa ser corrigido.`;
    const cabecalho = `=== VALIDAÇÃO DE TABELA ===\nTransportadora: ${transportadoraNome}\nOrigem: ${origemVal}\n${fisRef}\n${negRef}${instrucoes}\n---\n\n`;
    texto = texto ? cabecalho + texto : cabecalho + 'Validar se o cadastro do sistema bate com a tabela original.';
  }
  const nome = sessao?.nome || sessao?.email || 'Usuário';
  const anexos = await enviarAnexos(arquivos);

  let origemFinal = origem;
  if (categoria === 'FORMATAR_TABELA' && dadosNegociacao?.transportadora && dadosNegociacao?.canal) {
    try {
      const neg = await criarTabelaNegociacao({
        transportadora: dadosNegociacao.transportadora,
        cnpj_transportadora: dadosNegociacao.cnpj || '',
        canal: dadosNegociacao.canal,
        tipo_tabela: 'FRACIONADO',
        tipo_negociacao: 'NOVA_TABELA',
        origem: dadosNegociacao.cidade || '',
        uf_origem: dadosNegociacao.uf || '',
        status: 'EM NEGOCIAÇÃO',
        status_gestao: 'EM_NEGOCIACAO',
        usuario: sessao,
        criado_por_nome: nome,
      });
      origemFinal = { ...(origem || {}), negociacao_id: neg.id, negociacao_tipo: 'FORMATAR_TABELA' };
    } catch {
      // Falha silenciosa: cria a pergunta sem negociação, a equipe cria manualmente depois.
    }
  }

  const { data, error } = await cliente().from('ia_perguntas').insert({
    usuario_id: sessao?.id ? String(sessao.id) : null,
    usuario_nome: nome,
    usuario_email: sessao?.email || '',
    categoria: categoria || 'GERAL',
    atendente: atendenteValido(categoria, atendente),
    referencia: String(referencia || '').trim() || null,
    pergunta: texto,
    mensagens: [{ autor: 'usuario', nome, texto, em: agora(), anexos }],
    qtd_anexos: anexos.length,
    ...(origemFinal ? { origem: origemFinal } : {}),
  }).select('*').single();
  if (error) {
    if (origemFinal && /origem/.test(error.message || '')) throw new Error('Falta aplicar a migration supabase/migrations/20261201_006_ia_perguntas_origem.sql.');
    throw erroAmigavel(error);
  }
  acionarAgenteNuvem(data);
  return data;
}

// Pedidos a IA feitos a partir de um convite do Portal de tabelas fracionado (mais novos primeiro).
export async function listarPerguntasDoConviteFracionado(conviteId) {
  const { data, error } = await cliente().from('ia_perguntas')
    .select('id,numero,status,atendente,atendido_por,criado_em,respondido_em,erro,origem,mensagens')
    .eq('origem->>convite_id', String(conviteId)).order('criado_em', { ascending: false });
  if (error) return [];
  return data || [];
}

// Usuario (ou a equipe) replica, questiona a resposta ou pede mais: reabre (mesmo encerrada) e volta para a fila da IA
// com a conversa inteira.
export async function replicarPergunta({ pergunta, sessao, texto, arquivos = [], atendente = null, correcao = false, soSePendente = false }) {
  const conteudo = String(texto || '').trim();
  if (!conteudo) throw new Error('Escreva a mensagem.');
  const anexos = await enviarAnexos(arquivos);
  // Le a conversa atual: a tela pode estar atrasada e apagaria uma decisao de correcao ou uma resposta recente.
  const atual = await conversaAtual(pergunta.id);
  const nova = { autor: 'usuario', nome: sessao?.nome || sessao?.email || 'Usuário', texto: conteudo, em: agora(), anexos };
  if (correcao && respondidaPorIa(atual)) nova.correcao = novaCorrecao(atual);
  const mensagens = [...(atual.mensagens || []), nova];
  let gravacao = cliente().from('ia_perguntas').update({
    mensagens, qtd_anexos: contarAnexos(mensagens), trabalho: null,
    ...(atendente ? { atendente: atendenteValido(pergunta.categoria, atendente) } : {}),
    status: 'PENDENTE', tentativas: 0, erro: null, atualizado_em: agora(), encerrado_em: null, util: null,
  }).eq('id', pergunta.id);
  // Passar adiante o que a ADA ainda nao pegou: se ela pegou no meio tempo, nao atropela.
  if (soSePendente) gravacao = gravacao.eq('status', 'PENDENTE').eq('atendente', 'ADA');
  const { data, error } = await gravacao.select('*').maybeSingle();
  if (error) throw erroAmigavel(error);
  if (!data) throw new Error(soSePendente ? 'A ADA acabou de pegar esta pergunta. Aguarde a resposta dela.' : 'Pergunta não encontrada.');
  acionarAgenteNuvem(data);
  return data;
}

// Conferencia de faturas: os anexos da resposta sao a lista dos e-mails. Compara com a AMD e grava no painel.
async function gravarListaDaConferencia({ pergunta, arquivos, nome }) {
  const listas = Array.from(arquivos || []).filter((a) => /\.(csv|txt|json|xlsx|xls)$/i.test(a.name));
  if (!listas.length) return null;
  const XLSX = await import('xlsx');
  const linhas = [];
  for (const a of listas) {
    // eslint-disable-next-line no-await-in-loop
    const lidas = lerListaFaturas(XLSX, await a.arrayBuffer(), a.name);
    if (!lidas.length) throw new Error(`"${a.name}" não tem linhas com número de fatura. Confira a coluna numero_fatura.`);
    linhas.push(...lidas);
  }
  const janela = janelaDaPergunta(pergunta.pergunta);
  if (!janela) throw new Error('A pergunta não traz a janela de datas. Importe a lista pelo painel Faturas do e-mail x AMD.');
  const caixas = (String(pergunta.pergunta).match(/CAIXAS: (.+)/)?.[1] || '').split(',').map((c) => c.trim()).filter(Boolean);
  return gravarConferencia(cliente(), linhas, { ...janela, pergunta: pergunta.numero, caixas, executadoPor: nome });
}

const SEM_LISTA = 'Pedido mantido aberto: a lista das faturas não foi anexada e o painel Faturas do e-mail x AMD não foi atualizado.';

// Resposta da equipe (gestao) a uma pergunta que a IA nao resolveu.
export async function responderComoEquipe({ pergunta, sessao, texto, encerrar = true, arquivos = [] }) {
  let conteudo = String(texto || '').trim();
  if (!conteudo) throw new Error('Escreva a resposta.');
  const nome = sessao?.nome || sessao?.email || 'Equipe';
  let cumprida = true;
  if (ehTarefaConferencia(pergunta)) {
    const gravada = await gravarListaDaConferencia({ pergunta, arquivos, nome });
    cumprida = Boolean(gravada) || await conferenciaGravada(cliente(), pergunta);
    if (gravada) conteudo += `\n\n${gravada.texto}`;
    else if (!cumprida) conteudo += `\n\n${SEM_LISTA}`;
  }
  const anexos = await enviarAnexos(arquivos);
  const mensagens = [...(pergunta.mensagens || []), { autor: 'humano', nome, texto: conteudo, em: agora(), anexos }];
  const { data, error } = await cliente().from('ia_perguntas').update({
    mensagens, qtd_anexos: contarAnexos(mensagens), atendido_por: nome, resposta: conteudo, status: !cumprida ? 'AGUARDANDO_HUMANO' : encerrar ? 'ENCERRADA' : 'RESPONDIDA', respondido_em: agora(), atualizado_em: agora(),
    encerrado_em: encerrar && cumprida ? agora() : null,
  }).eq('id', pergunta.id).select('*').single();
  if (error) throw erroAmigavel(error);
  return data;
}

// Equipe (ou quem atende) sinaliza que ja comecou: aviso na conversa + status Em andamento.
export async function marcarEmAndamento({ pergunta, sessao, texto }) {
  const nome = sessao?.nome || sessao?.email || 'Equipe';
  const conteudo = String(texto || '').trim() || 'Já comecei a trabalhar nesta solicitação. Respondo aqui assim que concluir.';
  const mensagens = [...(pergunta.mensagens || []), { autor: 'humano', tipo: 'andamento', nome, texto: conteudo, em: agora(), anexos: [] }];
  const { data, error } = await cliente().from('ia_perguntas').update({
    mensagens, status: 'EM_ANDAMENTO', atendido_por: nome, em_analise_desde: agora(), atualizado_em: agora(),
  }).eq('id', pergunta.id).select('*').single();
  if (error) throw erroAmigavel(error);
  return data;
}

async function conversaAtual(id) {
  const { data, error } = await cliente().from('ia_perguntas').select('id,status,atualizado_em,mensagens,consultas').eq('id', id).single();
  if (error) throw erroAmigavel(error);
  return data;
}

// Gestao aprova ou recusa uma correcao feita na conversa com a ADA. So grava se nada mudou desde a leitura.
export async function decidirCorrecaoAda({ pergunta, indice, em, sessao, estado, alcance }) {
  if (sessao?.perfil !== 'GESTAO') throw new Error('Só a gestão aprova ou recusa correções.');
  const atual = await conversaAtual(pergunta.id);
  if (EM_CURSO.includes(atual.status)) throw new Error('A pergunta está na fila ou em análise. Decida depois da resposta.');
  if (atual.mensagens?.[indice]?.em !== em) throw new Error('A conversa mudou. Atualize a tela e tente de novo.');
  const mensagens = decidirCorrecao(atual.mensagens, indice, { estado, alcance, por: sessao?.nome || sessao?.email || 'Gestão' });
  const { data, error } = await cliente().from('ia_perguntas').update({ mensagens, atualizado_em: agora() })
    .eq('id', pergunta.id).eq('status', atual.status).eq('atualizado_em', atual.atualizado_em).select('*').maybeSingle();
  if (error) throw erroAmigavel(error);
  if (!data) throw new Error('A conversa mudou. Atualize a tela e tente de novo.');
  return data;
}

export async function listarLicoesAda() {
  const { data, error } = await cliente().from('ia_perguntas').select('id,numero,referencia,mensagens')
    .contains('mensagens', JSON.stringify([{ correcao: { estado: 'APROVADA' } }])).order('criado_em', { ascending: false }).limit(500);
  if (error) throw erroAmigavel(error);
  return licoesAprovadas(data || []);
}

// Respostas que a ADA usa como referencia hoje (mesma leitura do worker).
export async function listarReferenciasAda() {
  const { data, error } = await cliente().from('ia_perguntas')
    .select('id,numero,categoria,referencia,pergunta,resposta,avaliacao,mensagens,status,util,atendido_por,respondido_em,atualizado_em')
    .not('resposta', 'is', null).order('criado_em', { ascending: false }).limit(1000);
  if (error) throw erroAmigavel(error);
  return referenciasAda(data || []);
}

// Chat da ADA: leitura leve (sem conversa e sem consultas) para as telas todas.
export async function resumoPerguntasChat({ sessao, limite = 40 }) {
  if (!sessao?.id) return [];
  const { data, error } = await cliente().from('ia_perguntas')
    .select('id,numero,categoria,pergunta,atendente,atendido_por,status,criado_em,atualizado_em,em_analise_desde,respondido_em')
    .eq('usuario_id', String(sessao.id)).order('atualizado_em', { ascending: false }).limit(limite);
  if (error) throw erroAmigavel(error);
  return data || [];
}

export async function filaAda() {
  const { data, error } = await cliente().from('ia_perguntas').select('id,status,criado_em,atualizado_em,em_analise_desde,atendido_por')
    .eq('atendente', 'ADA').in('status', EM_CURSO).order('criado_em', { ascending: true }).limit(50);
  if (error) throw erroAmigavel(error);
  return data || [];
}

export async function buscarPergunta(id) {
  const { data, error } = await cliente().from('ia_perguntas').select('*').eq('id', id).single();
  if (error) throw erroAmigavel(error);
  return data;
}

export async function avaliarResposta({ pergunta, util }) {
  const { data, error } = await cliente().from('ia_perguntas').update({ util, atualizado_em: agora() }).eq('id', pergunta.id).select('*').single();
  if (error) throw erroAmigavel(error);
  return data;
}

export async function encerrarPergunta({ pergunta }) {
  if (ehTarefaConferencia(pergunta) && !(await conferenciaGravada(cliente(), pergunta))) {
    throw new Error('A conferência deste período ainda não foi gravada. Anexe a lista e responda, ou importe pelo painel Faturas do e-mail x AMD.');
  }
  const { data, error } = await cliente().from('ia_perguntas').update({ status: 'ENCERRADA', encerrado_em: agora(), atualizado_em: agora() }).eq('id', pergunta.id).select('*').single();
  if (error) throw erroAmigavel(error);
  return data;
}

export async function reenviarParaIa({ pergunta }) {
  const { data, error } = await cliente().from('ia_perguntas').update({ status: 'PENDENTE', tentativas: 0, erro: null, atualizado_em: agora() }).eq('id', pergunta.id).select('*').single();
  if (error) throw erroAmigavel(error);
  // Reenvio sem mensagem nova tambem avisa (erro aqui = migration 20261202_004 ainda nao aplicada; nao impede o reenvio).
  await cliente().from('ia_perguntas').update({ aviso_claude_msgs: 0 }).eq('id', pergunta.id);
  acionarAgenteNuvem(data);
  return data;
}

// Consumo das IAs no mes (YYYY-MM): tokens gravados por pergunta, agrupados por atendente/modelo e por usuario.
// Os tokens acumulam na pergunta (reaberturas somam); o mes e o da ultima resposta.
export async function consumoIaMes(mes) {
  const [ano, m] = String(mes).split('-').map(Number);
  const inicio = new Date(Date.UTC(ano, m - 1, 1, 3)).toISOString(); // 00h de Brasilia
  const fim = new Date(Date.UTC(ano, m, 1, 3)).toISOString();
  const { data, error } = await cliente().from('ia_perguntas')
    .select('numero,atendente,modelo,tokens,usuario_nome,categoria,respondido_em,atualizado_em')
    .not('respondido_em', 'is', null).gte('respondido_em', inicio).lt('respondido_em', fim).limit(5000);
  if (error) throw erroAmigavel(error);
  const porAtendente = new Map();
  const porUsuario = new Map();
  (data || []).forEach((p) => {
    const atendente = p.atendente || 'CLAUDE';
    const tokens = Number(p.tokens || 0);
    const a = porAtendente.get(atendente) || { atendente, modelos: new Set(), perguntas: 0, tokens: 0 };
    a.perguntas += 1; a.tokens += tokens; if (p.modelo && p.modelo !== 'claude') a.modelos.add(p.modelo);
    porAtendente.set(atendente, a);
    const nome = p.usuario_nome || '-';
    const u = porUsuario.get(nome) || { usuario: nome, perguntas: 0, tokens: 0, porAtendente: {} };
    u.perguntas += 1; u.tokens += tokens; u.porAtendente[atendente] = (u.porAtendente[atendente] || 0) + tokens;
    porUsuario.set(nome, u);
  });
  return {
    perguntas: (data || []).length,
    atendentes: [...porAtendente.values()].map((a) => ({ ...a, modelos: [...a.modelos] })).sort((x, y) => y.tokens - x.tokens),
    usuarios: [...porUsuario.values()].sort((x, y) => y.tokens - x.tokens || y.perguntas - x.perguntas),
  };
}

// Ultima resposta dada por uma IA (Claude pelo script ou o agente automatico).
export async function ultimaRodadaIa() {
  const { data, error } = await cliente().from('ia_perguntas').select('respondido_em,atendido_por')
    .ilike('atendido_por', 'IA%').not('respondido_em', 'is', null).order('respondido_em', { ascending: false }).limit(1).maybeSingle();
  if (error) return null;
  return data;
}

export async function processarAgora() {
  const resp = await fetch('/api/ia-perguntas?agora=1');
  const corpo = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(corpo?.erro || `Falha HTTP ${resp.status}.`);
  return corpo;
}

// VALIDAR_TABELA: transportadoras que têm ao menos uma tabela física cadastrada.
export async function listarTransportadorasComTabelaFisica() {
  const { data, error } = await cliente()
    .from('transportadoras_tabelas_fisicas')
    .select('transportadora_id, transportadora_nome')
    .order('transportadora_nome');
  if (error) return [];
  const seen = new Set();
  return (data || []).filter((r) => {
    if (seen.has(r.transportadora_id)) return false;
    seen.add(r.transportadora_id);
    return true;
  });
}

// Origens com tabela física para uma transportadora.
export async function listarOrigensTabelaFisica(transportadoraId) {
  const { data, error } = await cliente()
    .from('transportadoras_tabelas_fisicas')
    .select('origem')
    .eq('transportadora_id', String(transportadoraId))
    .not('origem', 'is', null)
    .order('origem');
  if (error) return [];
  const seen = new Set();
  return (data || []).map((r) => r.origem).filter((o) => o && !seen.has(o) && seen.add(o));
}

// Dados para a pergunta de validação: tabelas físicas + negociações registradas.
export async function buscarDadosValidacaoTabela(transportadoraId, transportadoraNome, origem) {
  const client = cliente();
  const BUCKET_FISICAS = 'tabelas-fisicas-transportadoras';
  const [{ data: fisicasRaw }, { data: negociacoes }] = await Promise.all([
    client.from('transportadoras_tabelas_fisicas')
      .select('*')
      .eq('transportadora_id', String(transportadoraId))
      .eq('origem', origem)
      .order('enviado_em', { ascending: false })
      .limit(5),
    client.from('tabelas_negociacao')
      .select('id,transportadora,canal,origem,status_gestao,numero_amd,data_inicio_prevista,created_at')
      .ilike('transportadora', `%${transportadoraNome.split(' ')[0]}%`)
      .ilike('origem', `%${origem.split('/')[0]}%`)
      .order('created_at', { ascending: false })
      .limit(5),
  ]);
  const fisicas = (fisicasRaw || []).map((f) => {
    if (f.url) return f;
    const { data } = client.storage.from(BUCKET_FISICAS).getPublicUrl(f.caminho_storage);
    return { ...f, url: data?.publicUrl || '' };
  });
  return { fisicas, negociacoes: negociacoes || [] };
}
