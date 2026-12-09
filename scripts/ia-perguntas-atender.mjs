// Atendimento das "Perguntas para a IA" pela IA externa (Claude rodando nesta maquina).
// Guia completo: docs/ia-perguntas-atendimento.md
//
//   node scripts/ia-perguntas-atender.mjs listar [--todas]
//   node scripts/ia-perguntas-atender.mjs pegar <numero> [--aviso "Comecei a formatar, devolvo ainda hoje."]
//        -> marca EM ANDAMENTO, avisa o usuario na conversa (texto padrao se nao passar --aviso),
//           baixa os anexos e a conversa em _saida/ia-perguntas/<numero>/entrada/
//   node scripts/ia-perguntas-atender.mjs andamento <numero> --texto "Rotas prontas, faltam os fretes."
//        [--anexo parcial.xlsx]...  -> posta atualizacao de andamento, com arquivos parciais (segue EM ANDAMENTO)
//   node scripts/ia-perguntas-atender.mjs responder <numero> (--texto "..." | --texto-arquivo resposta.md)
//        [--anexo arquivo.xlsx]... [--status RESPONDIDA|AGUARDANDO_HUMANO] [--tipo DUVIDA|PROBLEMA_DADOS|BUG_SISTEMA|MELHORIA|TAREFA|OUTRO]
//        [--prioridade BAIXA|MEDIA|ALTA] [--acao "acao sugerida para a equipe"] [--resumo "1 linha"]
//        [--consultas-arquivo consultas.json]  -> o que foi consultado; ensina a ADA: [{"ferramenta":"consultar_tabela","args":{...},"linhas":12}]
//   node scripts/ia-perguntas-atender.mjs devolver <numero>      -> volta para PENDENTE (desiste do atendimento)
//
// Conexao: VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY do .env (mesmo acesso da tela).
import { createClient } from '@supabase/supabase-js';
import { conferenciaGravada, ehTarefaConferencia } from '../src/utils/conferenciaFaturasEmail.js';
import fs from 'node:fs';
import path from 'node:path';

const NOME_IA = 'IA (Claude)';
const BUCKET = 'ia-perguntas-anexos';
const PASTA_BASE = path.join('_saida', 'ia-perguntas');

function lerEnv(nome) {
  if (process.env[nome]) return process.env[nome];
  for (const arq of ['.env', '.env.local']) {
    if (!fs.existsSync(arq)) continue;
    const linha = fs.readFileSync(arq, 'utf8').split(/\r?\n/).find((l) => l.trim().startsWith(`${nome}=`));
    if (linha) return linha.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '');
  }
  return '';
}

const url = lerEnv('VITE_SUPABASE_URL') || lerEnv('SUPABASE_URL');
const chave = lerEnv('SUPABASE_SERVICE_ROLE_KEY') || lerEnv('VITE_SUPABASE_ANON_KEY');
if (!url || !chave) { console.error('Sem VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY no .env'); process.exit(1); }
const db = createClient(url, chave, { auth: { persistSession: false } });

const [, , comando, ...resto] = process.argv;
function opcoes(args) {
  const o = { _: [], anexo: [] };
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const proximo = args[i + 1];
      const valor = proximo === undefined || proximo.startsWith('--') ? true : (i += 1, proximo);
      if (k === 'anexo') o.anexo.push(valor); else o[k] = valor;
    } else o._.push(a);
  }
  return o;
}
const op = opcoes(resto);
const agora = () => new Date().toISOString();
const nomeSeguro = (n) => String(n).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_');
const MIME = {
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xls': 'application/vnd.ms-excel',
  '.csv': 'text/csv', '.pdf': 'application/pdf', '.zip': 'application/zip', '.txt': 'text/plain', '.md': 'text/markdown',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

async function buscar(numero) {
  const { data, error } = await db.from('ia_perguntas').select('*').eq('numero', Number(numero)).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error(`Pergunta #${numero} nao encontrada.`);
  return data;
}

const conversaDe = (p) => (Array.isArray(p.mensagens) && p.mensagens.length ? p.mensagens : [{ autor: 'usuario', nome: p.usuario_nome, texto: p.pergunta, em: p.criado_em, anexos: [] }]);

async function listar() {
  // So as do Claude: as de OpenAI/Kimi sao do agente da nuvem (com --todas mostra tudo).
  const montar = (comAtendente) => {
    let q = db.from('ia_perguntas').select(`numero,status,categoria,referencia,usuario_nome,criado_em,atualizado_em,pergunta,qtd_anexos,mensagens${comAtendente ? ',atendente' : ''}`).order('criado_em', { ascending: true }).limit(100);
    if (!op.todas) {
      q = q.in('status', ['PENDENTE', 'EM_ANALISE', 'EM_ANDAMENTO']);
      if (comAtendente) q = q.eq('atendente', 'CLAUDE');
    }
    return q;
  };
  let { data, error } = await montar(true);
  if (error && /atendente/.test(error.message)) ({ data, error } = await montar(false)); // migration 005 ainda nao aplicada
  if (error) throw new Error(error.message);
  if (!data.length) { console.log('Nenhuma pergunta na fila.'); return; }
  for (const p of data) {
    const ultima = conversaDe(p).at(-1);
    const reaberta = p.status === 'PENDENTE' && conversaDe(p).some((m) => m.autor === 'ia' && m.tipo !== 'andamento');
    console.log(`#${p.numero} [${p.status === 'EM_ANDAMENTO' ? 'EM ANDAMENTO (ja comecei)' : (reaberta ? 'REABERTA (novo questionamento)' : p.status)}] ${p.categoria}${p.referencia ? ` · ${p.referencia}` : ''} · ${p.usuario_nome || '-'} · ${p.criado_em.slice(0, 16)} · anexos: ${p.qtd_anexos || 0}${p.atendente && p.atendente !== 'CLAUDE' ? ` · atendente ${p.atendente}` : ''}`);
    console.log(`   ultima msg (${ultima.autor}): ${String(ultima.texto).replace(/\s+/g, ' ').slice(0, 220)}`);
  }
}

const AVISO_PADRAO = {
  FORMATAR_TABELA: 'Recebi a tabela e já comecei a formatar no modelo. Assim que terminar, devolvo os arquivos aqui.',
  ANALISE: 'Recebi o pedido e já comecei a análise. Assim que terminar, devolvo o resultado aqui.',
};

// Mensagem de andamento: o usuario ve que a IA ja comecou (status EM_ANDAMENTO, nao volta para a fila automatica).
// Sobe os arquivos (--anexo) no Storage e devolve [{nome, tamanho, path, url}] para a mensagem.
async function subirAnexos(p, arquivos = []) {
  const anexos = [];
  const pasta = `${agora().slice(0, 10)}/resp-${p.numero}-${Math.random().toString(36).slice(2, 8)}`;
  for (const arquivo of arquivos) {
    if (!fs.existsSync(arquivo)) throw new Error(`Anexo nao encontrado: ${arquivo}`);
    const nome = path.basename(arquivo);
    const caminho = `${pasta}/${nomeSeguro(nome)}`;
    const conteudo = fs.readFileSync(arquivo);
    // eslint-disable-next-line no-await-in-loop
    const { error } = await db.storage.from(BUCKET).upload(caminho, conteudo, { upsert: false, contentType: MIME[path.extname(nome).toLowerCase()] || 'application/octet-stream' });
    if (error) throw new Error(`Upload de ${nome}: ${error.message}`);
    const { data } = db.storage.from(BUCKET).getPublicUrl(caminho);
    anexos.push({ nome, tamanho: conteudo.length, path: caminho, url: data?.publicUrl || '' });
  }
  return anexos;
}

const totalAnexos = (mensagens) => mensagens.reduce((t, m) => t + ((m.anexos || []).length), 0);

async function postarAndamento(p, texto, anexos = []) {
  const mensagens = [...conversaDe(p), { autor: 'ia', tipo: 'andamento', nome: NOME_IA, texto, em: agora(), anexos }];
  const { error } = await db.from('ia_perguntas').update({
    mensagens, qtd_anexos: totalAnexos(mensagens), status: 'EM_ANDAMENTO', em_analise_desde: p.em_analise_desde || agora(), atendido_por: NOME_IA, atualizado_em: agora(),
  }).eq('id', p.id);
  if (error) throw new Error(error.message);
  return mensagens;
}

async function pegar(numero) {
  let p = await buscar(numero);
  const aviso = op.aviso && op.aviso !== true ? String(op.aviso) : '';
  if (aviso || p.status !== 'EM_ANDAMENTO') {
    const texto = aviso || AVISO_PADRAO[p.categoria] || 'Recebi sua solicitação e já comecei a trabalhar nela. Respondo aqui assim que concluir.';
    p = { ...p, mensagens: await postarAndamento(p, texto) };
    console.log('>> Usuario avisado: EM ANDAMENTO.');
  }
  const pasta = path.join(PASTA_BASE, String(p.numero), 'entrada');
  fs.mkdirSync(pasta, { recursive: true });
  const conversa = conversaDe(p);
  const baixados = [];
  for (const [i, m] of conversa.entries()) {
    for (const a of m.anexos || []) {
      // eslint-disable-next-line no-await-in-loop
      const { data, error } = await db.storage.from(BUCKET).download(a.path);
      if (error) { console.warn(`! nao baixou ${a.nome}: ${error.message}`); continue; }
      const destino = path.join(pasta, `msg${i + 1}-${nomeSeguro(a.nome)}`);
      // eslint-disable-next-line no-await-in-loop
      fs.writeFileSync(destino, Buffer.from(await data.arrayBuffer()));
      baixados.push(destino);
    }
  }
  // Metadados úteis para a IA que vai trabalhar nesta pergunta
  const metaNeg = p.origem?.negociacao_id ? {
    negociacao_id: p.origem.negociacao_id,
    transportadora: p.origem.transportadora || null,
    cidade: p.origem.cidade || null,
    uf: p.origem.uf || null,
    canal: p.origem.canal || null,
  } : null;
  fs.writeFileSync(path.join(pasta, 'conversa.json'), JSON.stringify({ ...p, mensagens: conversa, _meta_negociacao: metaNeg }, null, 2));

  console.log(`#${p.numero} ${p.categoria}${p.referencia ? ` · ${p.referencia}` : ''} · de ${p.usuario_nome} (${p.usuario_email || '-'})`);

  if (metaNeg) {
    console.log(`\n╔══ NEGOCIAÇÃO PRÉ-CRIADA ════════════════════════════════════════╗`);
    console.log(`  ID: ${metaNeg.negociacao_id}`);
    if (metaNeg.transportadora) console.log(`  Transportadora: ${metaNeg.transportadora}`);
    if (metaNeg.cidade) console.log(`  Origem: ${metaNeg.cidade}${metaNeg.uf ? `/${metaNeg.uf}` : ''} | Canal: ${metaNeg.canal || '?'}`);
    console.log(`  Importar rotas e fretes diretamente nesta negociação (não criar nova).`);
    console.log(`╚═════════════════════════════════════════════════════════════════╝\n`);
  }

  conversa.forEach((m, i) => console.log(`\n--- msg ${i + 1} · ${m.autor} · ${m.nome || ''} · ${m.em || ''}\n${m.texto}${(m.anexos || []).length ? `\n[anexos: ${m.anexos.map((a) => a.nome).join(', ')}]` : ''}`));
  console.log(`\nPasta de trabalho: ${path.resolve(pasta)}`);
  if (baixados.length) console.log(`Anexos baixados:\n${baixados.map((b) => `  ${path.resolve(b)}`).join('\n')}`);
}

async function responder(numero) {
  const p = await buscar(numero);
  const texto = op['texto-arquivo'] ? fs.readFileSync(op['texto-arquivo'], 'utf8').trim() : String(op.texto || '').trim();
  if (!texto) throw new Error('Informe --texto ou --texto-arquivo.');
  const status = String(op.status || 'RESPONDIDA').toUpperCase();
  if (!['RESPONDIDA', 'AGUARDANDO_HUMANO', 'ENCERRADA'].includes(status)) throw new Error('--status deve ser RESPONDIDA, AGUARDANDO_HUMANO ou ENCERRADA.');
  if (status !== 'AGUARDANDO_HUMANO') {
    const { data: tarefa } = await db.from('ia_perguntas').select('numero,categoria,origem,pergunta').eq('numero', Number(numero)).maybeSingle();
    if (ehTarefaConferencia(tarefa) && !(await conferenciaGravada(db, tarefa))) throw new Error('Grave a lista antes (scripts/conferencia-faturas-email.mjs gravar ...) ou use --status AGUARDANDO_HUMANO.');
  }
  const consultas = op['consultas-arquivo'] ? JSON.parse(fs.readFileSync(op['consultas-arquivo'], 'utf8')) : null;
  if (consultas && (!Array.isArray(consultas) || consultas.some((c) => !c?.ferramenta || typeof c.args !== 'object'))) throw new Error('--consultas-arquivo deve ser uma lista de {ferramenta, args, linhas}.');
  const anexos = await subirAnexos(p, op.anexo);
  const mensagens = [...conversaDe(p), { autor: 'ia', nome: NOME_IA, texto, em: agora(), anexos }];
  const { error } = await db.from('ia_perguntas').update({
    mensagens,
    resposta: texto,
    consultas, // sem isso ficariam as consultas de outra IA que tentou antes
    status,
    avaliacao: {
      tipo: String(op.tipo || (['FORMATAR_TABELA', 'ANALISE'].includes(p.categoria) ? 'TAREFA' : 'DUVIDA')).toUpperCase(),
      prioridade: String(op.prioridade || 'MEDIA').toUpperCase(),
      precisa_humano: status === 'AGUARDANDO_HUMANO',
      acao_sugerida: op.acao && op.acao !== true ? op.acao : '',
      resumo: op.resumo && op.resumo !== true ? op.resumo : '',
    },
    atendido_por: NOME_IA,
    modelo: 'claude',
    qtd_anexos: totalAnexos(mensagens),
    erro: null,
    respondido_em: agora(),
    atualizado_em: agora(),
    em_analise_desde: null,
  }).eq('id', p.id);
  if (error) throw new Error(error.message);
  console.log(`#${p.numero} respondida (${status})${anexos.length ? ` com ${anexos.length} anexo(s)` : ''}.`);

  // Atualiza status da negociação pré-criada (FORMATAR_TABELA com negociação vinculada)
  const negId = p.origem?.negociacao_id;
  if (negId) {
    const statusNeg = op['negociacao-status'] && op['negociacao-status'] !== true
      ? String(op['negociacao-status']).toUpperCase()
      : status === 'RESPONDIDA' ? 'AGUARDANDO_REVISAO' : null;
    if (statusNeg) {
      const { error: eNeg } = await db.from('tabelas_negociacao').update({
        status_gestao: statusNeg,
        atualizado_em: agora(),
      }).eq('id', negId);
      if (eNeg) console.warn(`! nao atualizou negociacao ${negId}: ${eNeg.message}`);
      else console.log(`>> Negociação ${negId} → ${statusNeg}`);
    }
  }
}

async function andamento(numero) {
  const p = await buscar(numero);
  const texto = op['texto-arquivo'] ? fs.readFileSync(op['texto-arquivo'], 'utf8').trim() : String(op.texto || '').trim();
  if (!texto) throw new Error('Informe --texto com a atualizacao.');
  const anexos = await subirAnexos(p, op.anexo);
  await postarAndamento(p, texto, anexos);
  console.log(`#${p.numero}: andamento postado${anexos.length ? ` com ${anexos.length} anexo(s)` : ''}.`);
}

async function devolver(numero) {
  const p = await buscar(numero);
  await db.from('ia_perguntas').update({ status: 'PENDENTE', em_analise_desde: null, atualizado_em: agora() }).eq('id', p.id);
  console.log(`#${p.numero} devolvida para a fila.`);
}

try {
  if (comando === 'listar') await listar();
  else if (comando === 'pegar') await pegar(op._[0]);
  else if (comando === 'responder') await responder(op._[0]);
  else if (comando === 'andamento') await andamento(op._[0]);
  else if (comando === 'devolver') await devolver(op._[0]);
  else console.log('Uso: listar [--todas] | pegar <n> [--aviso "..."] | andamento <n> --texto "..." | responder <n> --texto-arquivo f.md [--anexo f.xlsx]... [--status ...] [--negociacao-status AGUARDANDO_REVISAO|...] | devolver <n>');
} catch (e) {
  console.error(`Erro: ${e.message}`);
  process.exit(1);
}
