// Worker LOCAL da ADA (atendente ADA do modulo Perguntas para a IA). Guia: docs/ada.md
//
//   node scripts/ada-worker.mjs iniciar   -> sobe o runtime (llama-server em 127.0.0.1) e o worker em segundo plano
//   node scripts/ada-worker.mjs parar     -> encerra os dois
//   node scripts/ada-worker.mjs status
//   node scripts/ada-worker.mjs rodar     -> laco do worker neste terminal (o "iniciar" chama este)
//   node scripts/ada-worker.mjs uma-vez   -> atende a fila uma vez e sai
//   node scripts/ada-worker.mjs testar "pergunta" [--categoria CTE] [--referencia 123] [--perfil GESTAO]
//        -> responde no terminal com dados reais, SEM gravar nada
//
// Sem provedor remoto: runtime fora do ar vira ERRO claro na pergunta.
// Variaveis: ADA_DIR (padrao %USERPROFILE%\amd-ada), ADA_MODELO (arquivo .gguf), ADA_URL, ADA_PORTA, ADA_THREADS,
// ADA_CONTEXTO, ADA_INTERVALO_S, ADA_CONHECIMENTO=todos (ver docs/ada.md), ADA_FORMATAR_TABELA=1 (experimental).
import { createClient } from '@supabase/supabase-js';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { agoraIso, amostraAnexos, anexosDoPedido, avisarAndamento, chamarModelo, conversaDe, finalizar, formatarTabela, subirArquivos } from '../api/_iaAgente.mjs';
import { responderAda, validarUrlLocal } from './ada/nucleo.mjs';
import { respostaTriagem } from './ada/tabelas.mjs';
import { carregarBaseIbge } from './ada/ibge.mjs';
import { montarTabelaAmd } from './ada/tabelasAmd.mjs';
import { cadastrarTabelaDireto, podeCadastrarDireto, pediuCadastroDireto } from './ada/cadastro.mjs';

let ibgeResolve = null;

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = process.env.ADA_DIR || path.join(process.env.USERPROFILE || process.env.HOME || '.', 'amd-ada');
const ARQ_PID = path.join(DIR, 'worker.pid');
const ARQ_PID_RUNTIME = path.join(DIR, 'runtime.pid');
const ARQ_CHAVE = path.join(DIR, 'runtime.key');
const MODELO = process.env.ADA_MODELO || 'Qwen3-1.7B-Q8_0.gguf';
const PORTA = Number(process.env.ADA_PORTA) || 8791;
const INTERVALO_MS = Math.max(5, Number(process.env.ADA_INTERVALO_S) || 15) * 1000;
const PRESA_MIN = 20; // pergunta em analise ha mais que isso: o worker caiu no meio, retoma
const MAX_TENTATIVAS = 3;

export const MSG_RUNTIME_FORA = 'A ADA está fora do ar: o runtime local não respondeu nesta máquina. Nada foi enviado para IA na nuvem. Inicie com scripts\\ada-iniciar.cmd e use "Reenviar para a IA", ou escolha outro atendente.';

function lerEnv(nome) {
  if (process.env[nome]) return process.env[nome];
  for (const arq of ['.env', '.env.local']) {
    const caminho = path.join(RAIZ, arq);
    if (!fs.existsSync(caminho)) continue;
    const linha = fs.readFileSync(caminho, 'utf8').split(/\r?\n/).find((l) => l.trim().startsWith(`${nome}=`));
    if (linha) return linha.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '');
  }
  return '';
}

function conectar() {
  // Mesmo acesso da tela (anon). A service role NAO e usada aqui de proposito: ver Permissoes em docs/ada.md.
  const url = lerEnv('VITE_SUPABASE_URL') || lerEnv('SUPABASE_URL');
  const chave = lerEnv('VITE_SUPABASE_ANON_KEY');
  if (!url || !chave) throw new Error('Sem VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY no .env');
  process.env.ADA_SB_URL = url; process.env.ADA_SB_CHAVE = chave; // motor de frete, com o mesmo acesso
  return createClient(url, chave, { auth: { persistSession: false } });
}

const lerArquivo = (a) => { try { return fs.readFileSync(a, 'utf8').trim(); } catch { return ''; } };

export function configAda() {
  return {
    atendente: 'ADA', nome: 'ADA', apiKey: lerArquivo(ARQ_CHAVE) || 'local',
    baseUrl: validarUrlLocal(process.env.ADA_URL || `http://127.0.0.1:${PORTA}/v1`),
    model: MODELO.replace(/\.gguf$/i, ''), timeoutMs: 10 * 60000, maxPassos: 5, prazoMs: 6 * 60000, concorrenciaLotes: 1, loteLinhas: 8,
    corpoExtra: { temperature: 0.1, chat_template_kwargs: { enable_thinking: false } },
  };
}

// Fallback: OpenAI entra quando a ADA local nao tem evidencia suficiente.
// Configurar OPENAI_API_KEY no .env para habilitar. ADA_OPENAI_MODELO para escolher o modelo (padrao: gpt-4o-mini).
export function configOpenAI() {
  const apiKey = lerEnv('OPENAI_API_KEY');
  if (!apiKey) return null;
  return {
    atendente: 'ADA', nome: 'ADA+OpenAI', apiKey,
    baseUrl: 'https://api.openai.com/v1',
    model: lerEnv('ADA_OPENAI_MODELO') || 'gpt-4o-mini',
    timeoutMs: 60000, maxPassos: 8, prazoMs: 55000, concorrenciaLotes: 1, loteLinhas: 8,
    corpoExtra: { temperature: 0.1 },
  };
}

// Fallback necessario quando o modelo local nao teve evidencia para uma resposta confiavel.
const deveUsarFallback = (r) => r.meta?.caminho === 'agente' && !r.meta?.confiavel;

async function registrarFallback(db, p, resumo, consultas) {
  try {
    await db.from('ada_aprendizados').insert({
      ferramenta: 'leitura',
      pergunta_resumo: String(p.pergunta || '').slice(0, 200),
      resultado_resumo: String(resumo || '').slice(0, 200),
      args_resumo: JSON.stringify((consultas || []).slice(0, 5).map((c) => ({ f: c.ferramenta, t: c.args?.tabela }))),
    });
  } catch { /* nao quebra */ }
}

export async function runtimeNoAr(ia, buscar = fetch) {
  try {
    const r = await buscar(`${ia.baseUrl}/models`, { headers: { Authorization: `Bearer ${ia.apiKey}` }, signal: AbortSignal.timeout(5000) });
    return r.ok;
  } catch { return false; }
}

const falhaDeRuntime = (e) => /fetch failed|ECONNREFUSED|ECONNRESET|socket|terminated|Loading model/i.test(`${e?.message || ''} ${e?.cause?.code || ''}`);

async function solicitanteDe(db, p) {
  const s = { id: p.usuario_id, perfil: '', escopo: process.env.ADA_CONHECIMENTO === 'todos' ? 'todos' : 'proprias' };
  if (!p.usuario_id) return s;
  const { data } = await db.from('usuarios_central').select('id,perfil').eq('id', p.usuario_id).maybeSingle();
  return { ...s, perfil: data?.perfil || '' };
}

async function baseDeConhecimento(db) {
  const { data, error } = await db.from('ia_perguntas').select('id,numero,categoria,referencia,usuario_id,pergunta,resposta,mensagens,avaliacao,consultas,status,util,atendido_por,respondido_em,atualizado_em')
    .not('resposta', 'is', null).order('criado_em', { ascending: false }).limit(1000);
  return error ? [] : data || [];
}

// "Formatar tabela", ou tabela anexada em outro assunto com pedido de conferir, converter ou cadastrar.
export function pedidoDeTabela(p) {
  if (p.categoria === 'FORMATAR_TABELA') return true;
  const doUsuario = conversaDe(p).filter((m) => m.autor === 'usuario');
  const anexou = doUsuario.some((m) => (m.anexos || []).some((a) => /\.(xlsx?|xlsm|xlsb|csv|pdf|png|jpe?g|webp|bmp|tiff?)$/i.test(a.nome || '')));
  return anexou && /\btabela|\bverum\b|\bmodelo amd\b/i.test(doUsuario.map((m) => m.texto).join(' ')) && /\b(format|coloqu|convert|modelo|cadastr|confer|confir|compar|mont|ger|implant|audit|avali|atualiz|verific|analis|espelh)/i.test(doUsuario.map((m) => m.texto).join(' '));
}

// Atende UMA pergunta (ja travada). Separado do laco para teste com banco/runtime simulados.
export async function atenderPergunta(db, p, ia, { responder = responderAda, chamar = chamarModelo, formatar = formatarTabela, anexosDe = anexosDoPedido, montar = montarTabelaAmd, cadastrar = cadastrarTabelaDireto, subir = subirArquivos } = {}) {
  let mensagens = conversaDe(p);
  if (pedidoDeTabela(p)) {
    if (process.env.ADA_FORMATAR_TABELA !== '1') {
      // Triagem em codigo, sem o modelo: reconhece, confere e pede o que falta.
      const texto = mensagens.filter((m) => m.autor === 'usuario').map((m) => m.texto).join('\n');
      const r = respostaTriagem(await anexosDe(db, p), { texto, referencia: p.referencia || '', resolverIbge: ibgeResolve });

      // Formato fora do que o parser local converte: delegar para OpenAI se configurada.
      // F1=Verum, F3=Cantu%, F4=Cantu faixa, F6=so taxas — resto (incluindo '' = nao reconhecido) vai para OpenAI.
      const PARSER_CONVERTE = ['F1', 'F3', 'F4', 'F6'];
      if (r.triagem.abas?.length && !PARSER_CONVERTE.includes(r.triagem.codigo)) {
        const iaOpenAI = configOpenAI();
        if (iaOpenAI) {
          mensagens = await avisarAndamento(db, p, iaOpenAI, `Formato "${r.triagem.formato}" não reconhecido pelo parser local — passando para a IA interpretar e converter.`);
          const rIa = await formatar(db, { ...p, mensagens }, iaOpenAI, Date.now() + 60 * 60000);
          if (!rIa.final) throw new Error(`Formatação IA parou em ${rIa.progresso}.`);
          await finalizar(db, p, iaOpenAI, rIa, mensagens);
          return 'tabela formatada via IA (formato não reconhecido pelo parser local)';
        }
      }

      const tabela = await montar(db, r.triagem);
      if (tabela) {
        r.texto = `${r.texto}\n\n${tabela.texto}`;
        if (pediuCadastroDireto(texto) && !r.triagem.travas.length && !r.triagem.problemas.some((x) => x.grave)) {
          const solicitante = await solicitanteDe(db, p);
          if (!podeCadastrarDireto(solicitante.perfil)) {
            r.texto += `\n\n**Cadastro não executado:** o perfil ${solicitante.perfil || 'não identificado'} não tem permissão para editar tabelas de transportadora.`;
          } else {
            const salvo = await cadastrar(db, p, tabela.conv, tabela.comp);
            r.texto += `\n\n**Cadastro concluído no AMD**\n- ${salvo.rotas} rotas, ${salvo.cotacoes} preços e ${salvo.taxas} taxas conferidos após a gravação.\n- Originais arquivados: ${salvo.arquivo.arquivados}/${salvo.arquivo.total}.\n- Backup recuperável: ${salvo.backup}.`;
            r.avaliacao.precisa_humano = false;
            r.avaliacao.acao_sugerida = 'Nenhuma: cadastro executado e conferido.';
          }
        }
        if (tabela.arquivos.length) {
          r.anexos = await subir(db, p, tabela.arquivos);
          const temSql = tabela.arquivos.some((a) => a.nome.endsWith('.sql'));
          r.avaliacao.acao_sugerida = temSql ? 'Revisar o arquivo *-migration.sql gerado e aplicar no Supabase (SQL Editor). Depois conferir cobertura e cotações.' : 'Conferir o batimento e escolher: enviar para Negociações ou cadastrar na transportadora.';
        }
      }
      await finalizar(db, p, ia, r, mensagens);
      return r.avaliacao.resumo;
    }
    mensagens = await avisarAndamento(db, p, ia, 'Recebi a tabela e comecei a formatar no modelo Verum com o modelo local. Pode demorar.');
    const r = await formatar(db, { ...p, mensagens }, ia, Date.now() + 60 * 60000);
    if (!r.final) throw new Error(`Formatação parou em ${r.progresso}.`);
    await finalizar(db, p, ia, r, mensagens);
    return 'tabela formatada';
  }
  const [solicitante, perguntasBase, anexos] = await Promise.all([solicitanteDe(db, p), baseDeConhecimento(db), amostraAnexos(db, p)]);
  let r;
  try {
    r = await responder({ db, pergunta: p, ia, perguntasBase, solicitante, anexos, chamar });
  } catch (eLocal) {
    // Runtime caiu durante o atendimento: tenta OpenAI antes de desistir.
    const iaOpenAI = falhaDeRuntime(eLocal) ? configOpenAI() : null;
    if (!iaOpenAI) throw eLocal;
    try {
      const rFallback = await responder({ db, pergunta: p, ia: iaOpenAI, perguntasBase, solicitante, anexos, chamar });
      await registrarFallback(db, p, rFallback.avaliacao?.resumo, rFallback.consultas);
      r = { ...rFallback, texto: `${rFallback.texto}\n\n_⚡ OpenAI assumiu (runtime local caiu durante o atendimento)._`, meta: { ...rFallback.meta, fallback: 'openai-runtime' } };
    } catch (eOpenAI) {
      throw new Error(`ADA: ${eLocal.message}; OpenAI: ${eOpenAI.message}`);
    }
  }
  // Fallback: OpenAI complementa quando o modelo local nao teve evidencia suficiente.
  if (deveUsarFallback(r)) {
    const iaOpenAI = configOpenAI();
    if (iaOpenAI) {
      try {
        const rFallback = await responder({ db, pergunta: p, ia: iaOpenAI, perguntasBase, solicitante, anexos, chamar });
        await registrarFallback(db, p, rFallback.avaliacao?.resumo, rFallback.consultas);
        r = { ...rFallback, texto: `${rFallback.texto}\n\n_⚡ OpenAI complementou (modelo local sem evidência suficiente)._`, meta: { ...rFallback.meta, fallback: 'openai' } };
      } catch { /* OpenAI falhou: mantém resposta original da ADA */ }
    }
  }
  if (r.arquivos?.length) r.anexos = await subirArquivos(db, p, r.arquivos);
  await finalizar(db, p, ia, r, mensagens);
  return r.avaliacao?.resumo || 'respondida';
}

export async function rodada(db, ia, { noAr = runtimeNoAr, atender = atenderPergunta, log = console.log } = {}) {
  const presaDesde = new Date(Date.now() - PRESA_MIN * 60000).toISOString();
  const { data: fila, error } = await db.from('ia_perguntas').select('*').eq('atendente', 'ADA')
    .or(`status.eq.PENDENTE,and(status.in.(EM_ANALISE,EM_ANDAMENTO),atendido_por.like.IA*,em_analise_desde.lt.${presaDesde}),and(status.eq.EM_ANALISE,atendido_por.is.null,em_analise_desde.lt.${presaDesde})`)
    .order('criado_em', { ascending: true }).limit(20);
  if (error) throw new Error(`ia_perguntas: ${error.message}`);
  let feitas = 0;
  for (const p of fila || []) {
    // Trava: so segue se ninguem pegou a pergunta no meio tempo.
    // eslint-disable-next-line no-await-in-loop
    const { data: travada } = await db.from('ia_perguntas').update({ status: 'EM_ANALISE', em_analise_desde: agoraIso(), tentativas: Number(p.tentativas || 0) + 1 })
      .eq('id', p.id).eq('status', p.status).eq('atendente', 'ADA').select('id').maybeSingle();
    if (!travada) continue;
    // A triagem de tabela nao usa o modelo: funciona mesmo com o runtime fora.
    const precisaModelo = !pedidoDeTabela(p) || process.env.ADA_FORMATAR_TABELA === '1';
    const falhar = (status, erro) => db.from('ia_perguntas').update({ status, erro: String(erro).slice(0, 500), em_analise_desde: null, atualizado_em: agoraIso() }).eq('id', p.id);
    const inicio = Date.now();
    // eslint-disable-next-line no-await-in-loop
    const iaEfetiva = (precisaModelo && !await noAr(ia)) ? configOpenAI() : ia;
    if (!iaEfetiva) { await falhar('ERRO', MSG_RUNTIME_FORA); log(`#${p.numero}: runtime fora do ar (sem OpenAI configurado)`); continue; }
    if (iaEfetiva !== ia) log(`#${p.numero}: runtime fora — usando OpenAI como substituto`);
    try {
      // eslint-disable-next-line no-await-in-loop
      const resumo = await atender(db, p, iaEfetiva);
      feitas += 1;
      log(`#${p.numero}: ${resumo} (${Math.round((Date.now() - inicio) / 1000)}s)`);
    } catch (e) {
      const semRuntime = falhaDeRuntime(e);
      const definitivo = semRuntime || Number(p.tentativas || 0) + 1 >= MAX_TENTATIVAS;
      // eslint-disable-next-line no-await-in-loop
      await falhar(definitivo ? 'ERRO' : 'PENDENTE', semRuntime ? MSG_RUNTIME_FORA : `ADA: ${e.message || e}`);
      log(`#${p.numero}: erro ${e.message || e}`);
    }
  }
  return { fila: fila?.length || 0, feitas };
}

// --------------------------------------------------------------------------------------------- linha de comando
const vivo = (pid) => { try { process.kill(Number(pid), 0); return Number(pid) > 0; } catch { return false; } };
const pidVivo = (arq) => { const pid = lerArquivo(arq); return pid && vivo(pid) ? Number(pid) : 0; };
const dormir = (ms) => new Promise((r) => { setTimeout(r, ms); });

async function iniciar() {
  fs.mkdirSync(DIR, { recursive: true });
  const servidor = process.env.ADA_RUNTIME || path.join(DIR, 'llama', 'llama-server.exe');
  const modelo = path.join(DIR, 'modelos', MODELO);
  for (const a of [servidor, modelo]) if (!fs.existsSync(a)) throw new Error(`Não encontrei ${a}. Ver instalação em docs/ada.md.`);
  let pidRuntime = pidVivo(ARQ_PID_RUNTIME);
  if (!pidRuntime) {
    const chave = crypto.randomBytes(24).toString('hex');
    fs.writeFileSync(ARQ_CHAVE, chave, { mode: 0o600 });
    const log = fs.openSync(path.join(DIR, 'runtime.log'), 'w');
    // Chave por variavel (nao aparece na lista de processos); --offline impede qualquer download pelo runtime.
    const filho = spawn(servidor, ['-m', modelo, '--host', '127.0.0.1', '--port', String(PORTA), '-c', lerEnv('ADA_CONTEXTO') || '16384', '-np', '1', '-t', lerEnv('ADA_THREADS') || process.env.ADA_THREADS || '8', '-ngl', lerEnv('ADA_GPU_CAMADAS') || process.env.ADA_GPU_CAMADAS || '99', '--jinja', '--offline', '--cache-ram', '0', '--no-ui'],
      { detached: true, stdio: ['ignore', log, log], windowsHide: true, cwd: path.dirname(servidor), env: { ...process.env, LLAMA_API_KEY: chave } });
    filho.unref();
    pidRuntime = filho.pid;
    fs.writeFileSync(ARQ_PID_RUNTIME, String(pidRuntime));
    const ia = configAda();
    const limite = Date.now() + 180000;
    while (Date.now() < limite && vivo(pidRuntime)) {
      if (await runtimeNoAr(ia)) break; // eslint-disable-line no-await-in-loop
      await dormir(1000); // eslint-disable-line no-await-in-loop
    }
    if (!await runtimeNoAr(ia)) throw new Error(`O runtime não subiu. Ver ${path.join(DIR, 'runtime.log')}`);
  }
  if (!pidVivo(ARQ_PID) && process.argv[3] !== '--so-runtime') {
    const log = fs.openSync(path.join(DIR, 'worker.log'), 'a');
    const filho = spawn(process.execPath, [fileURLToPath(import.meta.url), 'rodar'], { detached: true, stdio: ['ignore', log, log], windowsHide: true, cwd: RAIZ });
    filho.unref();
  }
  console.log(`ADA no ar: ${MODELO} em 127.0.0.1:${PORTA}. Log em ${DIR}`);
}

function parar() {
  for (const [nome, arq] of [['worker', ARQ_PID], ['runtime', ARQ_PID_RUNTIME]]) {
    const pid = pidVivo(arq);
    if (pid) process.kill(pid);
    if (fs.existsSync(arq)) fs.unlinkSync(arq);
    console.log(`${nome}: ${pid ? 'encerrado' : 'já estava parado'}`);
  }
}

async function rodar() {
  const outro = pidVivo(ARQ_PID);
  if (outro && outro !== process.pid) throw new Error(`Já existe um worker da ADA (pid ${outro}).`);
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(ARQ_PID, String(process.pid));
  const db = conectar();
  const log = (t) => console.log(`${new Date().toISOString()} ${t}`);
  log('worker iniciado');
  ibgeResolve = await carregarBaseIbge(db).catch(() => null);
  if (ibgeResolve) log('base IBGE carregada');
  for (;;) {
    try { await rodada(db, configAda(), { log }); } catch (e) { log(`erro na rodada: ${e.message}`); } // eslint-disable-line no-await-in-loop
    await dormir(INTERVALO_MS); // eslint-disable-line no-await-in-loop
  }
}

async function testar() {
  const args = process.argv.slice(3);
  const op = (n, padrao) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : padrao; };
  const texto = args[0];
  if (!texto || texto.startsWith('--')) throw new Error('Informe a pergunta entre aspas.');
  const ia = configAda();
  if (!await runtimeNoAr(ia)) throw new Error(MSG_RUNTIME_FORA);
  const db = conectar();
  const pergunta = { id: 'teste', numero: 0, categoria: op('categoria', 'GERAL'), referencia: op('referencia', ''), pergunta: texto, criado_em: agoraIso(), mensagens: [{ autor: 'usuario', nome: 'Teste', texto, em: agoraIso(), anexos: [] }] };
  const inicio = Date.now();
  const r = await responderAda({ db, pergunta, ia, perguntasBase: await baseDeConhecimento(db), solicitante: { perfil: op('perfil', '') }, chamar: chamarModelo });
  console.log(r.texto);
  console.log(`\n--- ${Math.round((Date.now() - inicio) / 1000)}s · ${r.tokens} tokens · ${r.status} · ${JSON.stringify(r.meta)}\n${JSON.stringify(r.avaliacao)}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const comandos = {
    iniciar, parar, rodar, testar,
    status: async () => console.log(`runtime: ${pidVivo(ARQ_PID_RUNTIME) ? (await runtimeNoAr(configAda()) ? 'no ar' : 'processo vivo, sem responder') : 'parado'} · worker: ${pidVivo(ARQ_PID) ? 'rodando' : 'parado'} · modelo: ${MODELO}`),
    'uma-vez': async () => console.log(await rodada(conectar(), configAda())),
  };
  const comando = comandos[process.argv[2]];
  if (!comando) console.log('Uso: iniciar [--so-runtime] | parar | status | rodar | uma-vez | testar "pergunta" [--categoria X] [--referencia Y] [--perfil GESTAO]');
  else {
    try { await comando(); } catch (e) { console.error(`Erro: ${e.message}`); process.exitCode = 1; }
  }
}
