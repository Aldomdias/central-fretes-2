// Painel dos robos da Central de Fretes (HTML local). Sem npm install: so Node.
//   painel.cmd  -> abre o painel no navegador (http://127.0.0.1:8765)
//
// O painel descobre os robos sozinho: cada pasta irma desta (C:\robos_central\robo-escrituracao, \robo-partidas, ...)
// que tiver um robo.json aparece como um cartao. Os botoes rodam o robo (node <script> <args>) e mostram o andamento
// e o resumo das operacoes. Escuta so em 127.0.0.1 e exige um token que so a pagina servida conhece (outro site
// aberto no navegador nao consegue mandar rodar um robo).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PASTA = path.dirname(fileURLToPath(import.meta.url));
const lerJson = (arq, padrao) => { try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return padrao; } };
const CONFIG = lerJson(path.join(PASTA, 'config.json'), {});
const VERSAO = '2026-12-01 c'; // mostrada no topo da pagina: se nao aparecer, o painel aberto e o ANTIGO (feche a janela dele e abra de novo)
const PORTA = Number(CONFIG.porta || 8765);
const RAIZ = path.resolve(PASTA, CONFIG.pastaRobos || '..');
const TOKEN = crypto.randomBytes(16).toString('hex');
const HTML = fs.readFileSync(path.join(PASTA, 'index.html'), 'utf8');

// ---------------------------------------------------------------- robos
function descobrirRobos() {
  const robos = [];
  for (const nome of fs.existsSync(RAIZ) ? fs.readdirSync(RAIZ) : []) {
    const dir = path.join(RAIZ, nome);
    const man = lerJson(path.join(dir, 'robo.json'), null);
    if (man && man.id && man.script) robos.push({ ...man, dir, pastaNome: nome });
  }
  return robos.sort((a, b) => (a.ordem || 99) - (b.ordem || 99) || a.nome.localeCompare(b.nome));
}

function lerHistorico(robo) {
  const arq = path.join(robo.dir, 'estado', 'historico.jsonl');
  if (fs.existsSync(arq)) {
    return fs.readFileSync(arq, 'utf8').split(/\r?\n/).filter(Boolean).map((l) => { try { return { robo: robo.id, ...JSON.parse(l) }; } catch { return null; } }).filter(Boolean);
  }
  // Robo sem historico proprio (ex.: robo de partidas): usa a ultima rodada do estado.json
  const est = lerJson(path.join(robo.dir, 'estado', 'estado.json'), null);
  const u = est?.ultimaRodada;
  return u ? [{ robo: robo.id, quando: u.quando, status: 'OK', resumo: u.resumo, modo: u.modo }] : [];
}

function ultimasLinhasDoLog(robo, n = 60) {
  const dir = path.join(robo.dir, 'logs');
  if (!fs.existsSync(dir)) return [];
  const arqs = fs.readdirSync(dir).filter((f) => f.endsWith('.log')).sort();
  if (!arqs.length) return [];
  return fs.readFileSync(path.join(dir, arqs[arqs.length - 1]), 'utf8').split(/\r?\n/).filter(Boolean).slice(-n);
}

// No Windows o numero do processo (PID) e reaproveitado por outros programas: so vale se for um node.exe.
function nomeDoProcesso(pid) {
  if (process.platform !== 'win32') return 'node';
  try {
    const r = spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
    return (String(r.stdout || '').match(/^"([^"]+)"/m) || [])[1]?.toLowerCase() || '';
  } catch { return ''; }
}
function processoVivo(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); } catch (e) { if (e.code !== 'EPERM') return false; }
  return /^node(\.exe)?$/.test(nomeDoProcesso(pid));
}

const execucoes = new Map(); // id do robo -> { acao, inicio, fim, codigo, linhas, proc }

function statusDo(robo) {
  const ex = execucoes.get(robo.id);
  const trava = path.join(robo.dir, 'estado', 'rodando.lock');
  let lockRecente = false;
  if (fs.existsSync(trava)) {
    const pid = Number(String(fs.readFileSync(trava, 'utf8')).trim());
    lockRecente = processoVivo(pid) && (Date.now() - fs.statSync(trava).mtimeMs) < 240 * 60000;
  }
  const bloqueado = path.join(robo.dir, 'estado', 'login-bloqueado.txt');
  const hist = lerHistorico(robo);
  return {
    id: robo.id,
    nome: robo.nome,
    descricao: robo.descricao || '',
    acoes: (robo.acoes || []).map(({ id, nome, confirmar, simulacao }) => ({ id, nome, confirmar: confirmar || '', simulacao: !!simulacao })),
    instalado: fs.existsSync(path.join(robo.dir, robo.script)) && fs.existsSync(path.join(robo.dir, 'config.json')),
    semConfig: !fs.existsSync(path.join(robo.dir, 'config.json')),
    rodando: !!(ex && !ex.fim) || lockRecente,
    rodandoPeloPainel: !!(ex && !ex.fim),
    loginBloqueado: fs.existsSync(bloqueado) ? fs.readFileSync(bloqueado, 'utf8').trim() : '',
    ultima: hist[hist.length - 1] || null,
    execucao: ex ? { acao: ex.acao, inicio: ex.inicio, fim: ex.fim || null, codigo: ex.codigo ?? null, linhas: ex.linhas.slice(-200) } : null,
    log: ultimasLinhasDoLog(robo),
  };
}

function resumo(dias = 30) {
  const corte = Date.now() - dias * 86400000;
  const robos = descobrirRobos();
  const registros = robos.flatMap((r) => lerHistorico(r).map((h) => ({ ...h, roboNome: r.nome }))).filter((h) => !h.simulacao && new Date(h.quando).getTime() >= corte);
  const porDia = {};
  const totais = {};
  for (const h of registros) {
    const d = String(h.quando).slice(0, 10);
    porDia[d] ||= { dia: d, rodadas: 0, ok: 0, erro: 0, chaves: 0, gravadas: 0 };
    porDia[d].rodadas += 1;
    if (h.status === 'ERRO') porDia[d].erro += 1; else porDia[d].ok += 1;
    porDia[d].chaves += Number(h.chaves || 0);
    porDia[d].gravadas += Number(h.gravadas || 0);
    totais[h.robo] ||= { robo: h.robo, nome: h.roboNome, rodadas: 0, erros: 0, chaves: 0, gravadas: 0 };
    totais[h.robo].rodadas += 1;
    if (h.status === 'ERRO') totais[h.robo].erros += 1;
    totais[h.robo].chaves += Number(h.chaves || 0);
    totais[h.robo].gravadas += Number(h.gravadas || 0);
  }
  return {
    dias,
    porDia: Object.values(porDia).sort((a, b) => a.dia.localeCompare(b.dia)),
    totais: Object.values(totais),
    recentes: registros.sort((a, b) => String(b.quando).localeCompare(String(a.quando))).slice(0, 25),
  };
}

function rodar(roboId, acaoId) {
  const robo = descobrirRobos().find((r) => r.id === roboId);
  if (!robo) throw new Error('robo nao encontrado');
  const acao = (robo.acoes || []).find((a) => a.id === acaoId);
  if (!acao) throw new Error('acao nao encontrada');
  if (execucoes.get(robo.id) && !execucoes.get(robo.id).fim) throw new Error('este robo ja esta rodando');
  const ex = { acao: acao.nome, inicio: new Date().toISOString(), fim: null, codigo: null, linhas: [] };
  const add = (b) => String(b).split(/\r?\n/).filter(Boolean).forEach((l) => { ex.linhas.push(l); if (ex.linhas.length > 1000) ex.linhas.shift(); });
  const proc = spawn(process.execPath, [robo.script, ...(acao.args || [])], { cwd: robo.dir, windowsHide: true, env: { ...process.env, ROBO_PAINEL: '1' } });
  proc.stdout.on('data', add);
  proc.stderr.on('data', add);
  proc.on('error', (e) => { add(`ERRO ao iniciar: ${e.message}`); ex.fim = new Date().toISOString(); ex.codigo = -1; });
  proc.on('close', (c) => { ex.fim = new Date().toISOString(); ex.codigo = c; });
  ex.proc = proc;
  execucoes.set(robo.id, ex);
}

// Encerra um processo (e os filhos, como o cscript do SAP). Nunca o proprio painel.
function matar(pid) {
  if (!pid || pid === process.pid) return;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true });
    else process.kill(pid, 'SIGKILL');
  } catch { /* ja saiu */ }
}

// Destrava um robo que ficou "rodando": encerra o processo (o do painel e o da trava) e apaga a trava e o registro da janela do SAP.
function destravar(roboId) {
  const robo = descobrirRobos().find((r) => r.id === roboId);
  if (!robo) throw new Error('robo nao encontrado');
  const ex = execucoes.get(robo.id);
  const trava = path.join(robo.dir, 'estado', 'rodando.lock');
  const pids = new Set();
  if (ex && !ex.fim && ex.proc) pids.add(ex.proc.pid);
  if (fs.existsSync(trava)) { const pid = Number(String(fs.readFileSync(trava, 'utf8')).trim()); if (processoVivo(pid)) pids.add(pid); } // so mata se ainda for um node.exe
  pids.forEach(matar);
  for (const f of ['rodando.lock', 'sessao-sap.txt']) { try { fs.unlinkSync(path.join(robo.dir, 'estado', f)); } catch { /* nao existia */ } }
  if (ex && !ex.fim) { ex.fim = new Date().toISOString(); ex.codigo = -2; ex.linhas.push('Destravado pelo painel: processo encerrado.'); }
}

// ---------------------------------------------------------------- servidor
const json = (res, codigo, corpo) => { res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(corpo)); };

const servidor = http.createServer((req, res) => {
  const host = String(req.headers.host || '');
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) { res.writeHead(403); res.end(); return; }
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(HTML.replace('__TOKEN__', TOKEN).replace('__CENTRAL__', String(CONFIG.centralUrl || '')).replace('__VERSAO__', VERSAO));
    return;
  }
  if (!url.pathname.startsWith('/api/')) { res.writeHead(404); res.end(); return; }
  if (req.headers['x-token'] !== TOKEN) { json(res, 403, { erro: 'token invalido (recarregue a pagina)' }); return; }
  try {
    if (url.pathname === '/api/robos') return json(res, 200, { robos: descobrirRobos().map(statusDo), raiz: RAIZ });
    if (url.pathname === '/api/resumo') return json(res, 200, resumo(Number(url.searchParams.get('dias')) || 30));
    if (url.pathname === '/api/rodar' && req.method === 'POST') {
      let corpo = '';
      req.on('data', (d) => { corpo += d; if (corpo.length > 10000) req.destroy(); });
      req.on('end', () => {
        try { const { robo, acao } = JSON.parse(corpo || '{}'); rodar(robo, acao); json(res, 200, { ok: true }); } catch (e) { json(res, 400, { erro: e.message }); }
      });
      return;
    }
    if (url.pathname === '/api/destravar' && req.method === 'POST') {
      let corpo = '';
      req.on('data', (d) => { corpo += d; if (corpo.length > 10000) req.destroy(); });
      req.on('end', () => {
        try { destravar(JSON.parse(corpo || '{}').robo); json(res, 200, { ok: true }); } catch (e) { json(res, 400, { erro: e.message }); }
      });
      return;
    }
    json(res, 404, { erro: 'nao encontrado' });
  } catch (e) { json(res, 500, { erro: e.message }); }
});

servidor.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log('');
    console.log(`ATENCAO: ja existe um painel aberto na porta ${PORTA} (pode ser a versao ANTIGA).`);
    console.log('Feche a janela preta dele (ou encerre o node.exe no Gerenciador de Tarefas) e abra o painel.cmd de novo.');
    console.log('A versao deste painel novo e: ' + VERSAO);
    process.exitCode = 1;
    return;
  }
  console.error(e.message); process.exit(1);
});
servidor.listen(PORTA, '127.0.0.1', () => {
  console.log(`Painel dos robos: http://127.0.0.1:${PORTA}  (robos em ${RAIZ})`);
  console.log('Deixe esta janela aberta enquanto usa o painel. Para fechar, feche esta janela.');
  if (process.env.PAINEL_SEM_NAVEGADOR !== '1' && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', `http://127.0.0.1:${PORTA}`], { windowsHide: true, detached: true, stdio: 'ignore' }).unref();
});
