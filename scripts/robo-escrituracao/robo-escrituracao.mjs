// Robo de escrituracao (ZMMCTE_PED_LOG) -> Central de Fretes. Roda no PC, sem npm install: so precisa do Node e
// desta pasta inteira. Faz o que a macro "Escriturar CT-e" da planilha .xlsm faz, mas fora do Excel e com login
// automatico no SAP.
//
//   node robo-escrituracao.mjs                      -> usa o dados-reprocessar-cte*.xlsx mais novo da pasta de downloads
//   node robo-escrituracao.mjs C:\caminho\dados.xlsx -> usa esse arquivo de dados (o mesmo "Baixar dados para o Excel")
//   --simular        confere tudo no SAP mas NAO reprocessa e NAO grava nada na Central
//   --sem-perguntar  nao pede confirmacao antes de reprocessar (para rodar agendado)
//
// Fluxo (igual ao da macro):
//   1. Le o arquivo de dados baixado da Central: periodo, lote, transportadoras ignoradas e (se vierem) as chaves.
//   2. Sem chaves: exporta o relatorio da ZMMCTE_PED_LOG, tira as ignoradas e as repetidas e fica so com quem
//      continua sem MIRO. Com chaves (fila da provisao): consulta o log e tira quem JA tem MIRO.
//   3. Reprocessa as pendentes em lotes.
//   4. Consulta o log de novo, grava a partida (MIRO) de cada CT-e escriturado na base da Central, o historico
//      (Acompanhamento de lancamentos) e manda os que seguem com erro de saldo para a fila da Correcao de saldo.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PASTA = path.dirname(fileURLToPath(import.meta.url));
const ESTADO_DIR = path.join(PASTA, 'estado');
const LOG_DIR = path.join(PASTA, 'logs');
const TRAB_DIR = path.join(PASTA, 'exportacoes');
[ESTADO_DIR, LOG_DIR, TRAB_DIR].forEach((d) => fs.mkdirSync(d, { recursive: true }));

const args = process.argv.slice(2);
const SIMULAR = args.includes('--simular');
const SEM_PERGUNTAR = args.includes('--sem-perguntar');
const arquivoArg = args.find((a) => !a.startsWith('--'));

// ---------------------------------------------------------------- log
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const arqLog = path.join(LOG_DIR, `${iso(new Date())}.log`);
function log(msg) {
  const l = `[${new Date().toLocaleTimeString('pt-BR')}] ${msg}`;
  console.log(l);
  fs.appendFileSync(arqLog, `${l}\n`);
}

// ---------------------------------------------------------------- config
function lerJson(arq, padrao) {
  try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return padrao; }
}
const CONFIG = lerJson(path.join(PASTA, 'config.json'), null);
if (!CONFIG) {
  console.error('Falta o config.json (copie config.exemplo.json para config.json e confira os dados do SAP).');
  process.exit(1);
}
const ARQ_LOGIN_BLOQUEADO = path.join(ESTADO_DIR, 'login-bloqueado.txt');
const ARQ_SENHA = path.join(ESTADO_DIR, 'senha-sap.dat');
const ARQ_TRAVA = path.join(ESTADO_DIR, 'rodando.lock');
const ARQ_SESSAO = path.join(ESTADO_DIR, 'sessao-sap.txt'); // janela do SAP que o robo abriu (reaproveitada entre as etapas)
const ARQ_CHAVES = path.join(TRAB_DIR, 'chaves.txt');
const ARQ_EXPORT = 'CT-esErro';
const ARQ_SITUACAO = 'SituacaoCTe';

// Trava de uma rodada por vez. Se o processo que a criou ja nao existe (janela fechada no meio da rodada), a trava e velha: ignora.
function nomeDoProcesso(pid) {
  if (process.platform !== 'win32') return 'node';
  try {
    const out = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
    return (out.match(/^"([^"]+)"/m) || [])[1]?.toLowerCase() || '';
  } catch { return ''; }
}
// Vivo = existe E e um node.exe (no Windows o numero do processo e reaproveitado por outros programas).
function processoVivo(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); } catch (e) { if (e.code !== 'EPERM') return false; }
  return /^node(\.exe)?$/.test(nomeDoProcesso(pid));
}
function pegarTrava() {
  if (fs.existsSync(ARQ_TRAVA)) {
    const pid = Number(String(fs.readFileSync(ARQ_TRAVA, 'utf8')).trim());
    const idadeMin = (Date.now() - fs.statSync(ARQ_TRAVA).mtimeMs) / 60000;
    if (processoVivo(pid) && idadeMin < 240) return false;
    log(`trava antiga ignorada (${processoVivo(pid) ? `${Math.round(idadeMin)} min` : 'o processo que a criou ja nao existe'})`);
  }
  fs.writeFileSync(ARQ_TRAVA, String(process.pid));
  return true;
}
const soltarTrava = () => { try { fs.unlinkSync(ARQ_TRAVA); } catch { /* ja saiu */ } };

// ---------------------------------------------------------------- arquivo de dados (o "Baixar dados para o Excel")
const soDigitos = (v) => String(v ?? '').replace(/\D/g, '');
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const normCab = (t) => semAcento(t).toLowerCase().replace(/[^a-z0-9]+/g, '');

function acharArquivoDados() {
  if (arquivoArg) {
    if (!fs.existsSync(arquivoArg)) throw new Error(`arquivo de dados nao encontrado: ${arquivoArg}`);
    return arquivoArg;
  }
  const pasta = CONFIG.pastaDados || path.join(process.env.USERPROFILE || process.env.HOME || '.', 'Downloads');
  if (!fs.existsSync(pasta)) throw new Error(`pasta de dados nao encontrada: ${pasta} (ajuste "pastaDados" no config.json)`);
  const achados = fs.readdirSync(pasta)
    .filter((f) => /^dados-reprocessar-cte.*\.xlsx$/i.test(f))
    .map((f) => ({ f: path.join(pasta, f), t: fs.statSync(path.join(pasta, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  if (!achados.length) throw new Error(`nenhum dados-reprocessar-cte*.xlsx em ${pasta}: na Central, clique em "Baixar dados para o Excel (.xlsx)"`);
  return achados[0].f;
}

const hojeSap = () => { const d = new Date(); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`; };

function lerDados(arq, n) {
  const wb = n.lerPlanilha(fs.readFileSync(arq));
  const matriz = n.utilsPlanilha.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
  const l1 = matriz[0] || [];
  if (String(l1[0]).trim().toLowerCase() !== 'chave' || !/^macro /i.test(String(l1[2]))) {
    throw new Error(`${path.basename(arq)} nao e o arquivo de dados do robo baixado da Central de Fretes`);
  }
  const dataIni = String(l1[3] || '').trim();
  const dataFim = String(l1[4] || '').trim();
  if (!/^\d{2}\.\d{2}\.\d{4}$/.test(dataIni)) throw new Error('o arquivo de dados nao tem a data inicial (baixe os dados de novo)');
  const chaves = matriz.slice(1).map((r) => soDigitos(r[0])).filter((k) => k.length === 44);
  const dedup = String(l1[7] || '').trim().toLowerCase() !== 'nao';
  return {
    dataIni,
    // Data final vazia = hoje (nao depende do site ja trazer preenchida). "semDataFinal": true no config.json mantem "sem data final".
    dataFim: /^\d{2}\.\d{2}\.\d{4}$/.test(dataFim) ? dataFim : (CONFIG.semDataFinal ? '' : hojeSap()),
    dataFimAuto: !/^\d{2}\.\d{2}\.\d{4}$/.test(dataFim) && !CONFIG.semDataFinal,
    lote: Math.max(1, Number(l1[5]) || 200),
    ignorar: String(l1[6] || '').toUpperCase().split(',').map((t) => t.trim()).filter(Boolean),
    dedup,
    chaves: dedup ? [...new Set(chaves)] : chaves,
    url: String(l1[8] || CONFIG.supabaseUrl || '').trim().replace(/\/+$/, ''),
    chaveCentral: String(l1[9] || CONFIG.supabaseAnonKey || '').trim(),
    usuario: String(l1[10] || '').trim(),
  };
}

// ---------------------------------------------------------------- SAP (sap-escrituracao.vbs)
function senhaSap() {
  if (!fs.existsSync(ARQ_SENHA)) return '';
  try {
    const ps = `$s = Get-Content -LiteralPath '${ARQ_SENHA.replace(/'/g, "''")}' | ConvertTo-SecureString; `
      + '[Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))';
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true }).trim();
  } catch (e) {
    log(`nao consegui abrir a senha guardada (${e.message.split('\n')[0]}); rode guardar-senha-sap.cmd neste PC`);
    return '';
  }
}

let senhaCache = null;
// Chama o VBS e repassa para o log, em tempo real, as linhas "LOTE ..." (andamento). Devolve { codigo, mensagem, arquivo, linhas }.
function rodarSap(argumentos, aoLinha = null) {
  if (fs.existsSync(ARQ_LOGIN_BLOQUEADO)) {
    return Promise.reject(new Error(`login do SAP bloqueado desde ${fs.readFileSync(ARQ_LOGIN_BLOQUEADO, 'utf8').trim()} - confira a senha e rode guardar-senha-sap.cmd`));
  }
  const sap = CONFIG.sap || {};
  if (senhaCache === null) senhaCache = senhaSap();
  return new Promise((resolve) => {
    const proc = spawn('cscript.exe', ['//nologo', path.join(PASTA, 'sap-escrituracao.vbs'), ...argumentos], {
      windowsHide: true,
      env: {
        ...process.env,
        SAP_CONEXAO: sap.conexao || '',
        SAP_MANDANTE: String(sap.mandante || ''),
        SAP_USUARIO: sap.usuario || '',
        SAP_IDIOMA: sap.idioma || 'PT',
        SAP_LOGON_EXE: sap.saplogon || '',
        SAP_SENHA: senhaCache,
        SAP_SESSAO_ARQ: ARQ_SESSAO,
        SAP_MANTER: argumentos[0] === 'ENCERRAR' ? '' : '1', // mantem a janela do robo aberta ate a ultima etapa
      },
    });
    const linhas = [];
    let resto = '';
    const tratar = (buf) => {
      resto += buf.toString('latin1');
      const partes = resto.split(/\r?\n/);
      resto = partes.pop();
      partes.filter(Boolean).forEach((l) => { linhas.push(l); if (aoLinha) aoLinha(l); });
    };
    proc.stdout.on('data', tratar);
    proc.stderr.on('data', tratar);
    proc.on('error', (e) => resolve({ codigo: -1, mensagem: e.message, arquivo: null, linhas }));
    proc.on('close', (codigo) => {
      if (resto.trim()) { linhas.push(resto.trim()); if (aoLinha) aoLinha(resto.trim()); }
      const res = linhas.find((l) => l.startsWith('RESULTADO')) || linhas[linhas.length - 1] || '';
      const arquivo = (linhas.find((l) => l.startsWith('ARQUIVO ')) || '').slice(8).trim() || null;
      const mensagem = res.replace(/^RESULTADO \d+ /, '');
      if (argumentos[0] !== 'ENCERRAR') log(`SAP ${argumentos[0]} (codigo ${codigo}): ${mensagem.slice(0, 400)}`);
      if (codigo === 2) {
        fs.writeFileSync(ARQ_LOGIN_BLOQUEADO, `${new Date().toLocaleString('pt-BR')} - ${mensagem}`);
        resolve({ codigo, mensagem: `login do SAP falhou (${mensagem}); o robo nao tenta de novo ate rodar guardar-senha-sap.cmd`, arquivo, linhas, loginFalhou: true });
        return;
      }
      resolve({ codigo: codigo ?? -1, mensagem, arquivo, linhas });
    });
  });
}

async function sapOuErro(argumentos, aoLinha) {
  const r = await rodarSap(argumentos, aoLinha);
  if (r.loginFalhou) throw new Error(r.mensagem);
  return r;
}

// Ultima etapa da rodada: fecha a janela do SAP que o robo abriu (se abriu). Roda sempre, mesmo com erro.
async function encerrarSap() {
  if (!fs.existsSync(ARQ_SESSAO)) return;
  try { await rodarSap(['ENCERRAR']); } catch (e) { log(`aviso ao encerrar a janela do SAP: ${e.message}`); }
}

const sapDe = (d) => d.dataIni;
const sapAte = (d) => d.dataFim || '-';
// Etapas por chave (reprocessar, consultar o log, corrigir) buscam so pela chave, sem filtro de data, com todos os status
// marcados. "usarPeriodoNasChaves": true no config.json volta a filtrar pelo periodo.
const periodoChaves = (d) => (CONFIG.usarPeriodoNasChaves ? [d.dataIni, d.dataFim || '-'] : ['-', '-']);


// ---------------------------------------------------------------- leitura dos arquivos exportados
function lerExport(arq, n) {
  const wb = n.lerPlanilha(fs.readFileSync(arq));
  const matriz = n.utilsPlanilha.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
  let linCab = -1;
  let col = {};
  for (let i = 0; i < Math.min(30, matriz.length) && linCab < 0; i += 1) {
    const c = {};
    matriz[i].forEach((h, j) => {
      const t = normCab(h);
      if (t === 'chavecte') c.chave = j;
      if (t === 'transportadora') c.transp = j;
      if (t === 'textodemensagem' || t === 'textomensagem') c.msg = j;
      if (t === 'documentodamirocte' || t === 'docmirocte') c.miro = j;
      if (t === 'documentodecompras' || t === 'doccompra') c.pedido = j;
      if (t === 'empresa' || t === 'empr') c.empresa = j;
    });
    if (c.chave !== undefined) { linCab = i; col = c; }
  }
  if (linCab < 0) throw new Error(`nao encontrei a coluna "Chave CTe" em ${path.basename(arq)}`);
  const cel = (r, j) => (j === undefined ? '' : String(r[j] ?? '').trim());
  return matriz.slice(linCab + 1).map((r) => ({
    chave: soDigitos(r[col.chave]),
    transp: cel(r, col.transp),
    msg: cel(r, col.msg),
    miro: soDigitos(cel(r, col.miro)),
    pedido: cel(r, col.pedido),
    empresa: cel(r, col.empresa),
  })).filter((l) => l.chave.length === 44);
}

// Equivale a "LerExportacao" da macro: so linhas com mensagem, sem transportadora ignorada e sem CT-e que ja tem MIRO.
function chavesDoRelatorio(linhas, dados) {
  const comMiro = new Set(linhas.filter((l) => Number(l.miro) > 0).map((l) => l.chave));
  const stats = { semMsg: 0, ign: 0, comMiro: 0 };
  const saida = [];
  const vistos = new Set();
  for (const l of linhas) {
    if (!l.msg) { stats.semMsg += 1; continue; }
    const tr = semAcento(l.transp).toUpperCase();
    if (dados.ignorar.some((t) => tr.includes(semAcento(t)))) { stats.ign += 1; continue; }
    if (comMiro.has(l.chave)) { stats.comMiro += 1; continue; }
    if (dados.dedup) { if (vistos.has(l.chave)) continue; vistos.add(l.chave); }
    saida.push(l.chave);
  }
  return { chaves: saida, stats };
}

// ---------------------------------------------------------------- Central (REST)
function criarCentral(dados) {
  const base = dados.url;
  const h = { apikey: dados.chaveCentral, Authorization: `Bearer ${dados.chaveCentral}` };
  async function chamar(metodo, caminho, corpo, prefer) {
    const r = await fetch(`${base}/rest/v1/${caminho}`, {
      method: metodo,
      headers: { ...h, ...(corpo ? { 'Content-Type': 'application/json' } : {}), ...(prefer ? { Prefer: prefer } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const texto = await r.text();
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${texto.slice(0, 300)}`);
    return texto ? JSON.parse(texto) : null;
  }
  return {
    get: (c) => chamar('GET', c),
    post: (c, corpo, prefer) => chamar('POST', c, corpo, prefer),
  };
}

async function valoresDaCentral(central, chaves) {
  const valores = new Map();
  for (let i = 0; i < chaves.length; i += 40) {
    const lista = chaves.slice(i, i + 40).join(',');
    try {
      const rows = await central.get(`realizado_local_ctes?select=chave_cte,valor_cte&chave_cte=in.(${lista})`);
      (rows || []).forEach((r) => { if (Number(r.valor_cte) > 0) valores.set(String(r.chave_cte), Number(r.valor_cte)); });
    } catch (e) {
      log(`aviso: nao consegui ler o valor dos CT-e na Central (${e.message})`);
    }
  }
  return valores;
}

// ---------------------------------------------------------------- etapas
function gravarChaves(chaves) {
  fs.writeFileSync(ARQ_CHAVES, `${chaves.join('\r\n')}\r\n`);
}

// Log do SAP so das chaves: { miros: Map chave -> linha com MIRO, saldo: Map chave -> transportadora }.
async function consultarSituacao(chaves, dados, n) {
  gravarChaves(chaves);
  const r = await sapOuErro(['SITUACAO', ...periodoChaves(dados), ARQ_CHAVES, TRAB_DIR, ARQ_SITUACAO]);
  if (r.codigo === 4) return { miros: new Map(), saldo: new Map(), semLog: true };
  if (r.codigo !== 0) throw new Error(`SAP (codigo ${r.codigo}): ${r.mensagem}`);
  const linhas = lerExport(r.arquivo, n);
  const miros = new Map();
  const saldo = new Map();
  for (const l of linhas) {
    if (/^saldo/i.test(l.msg)) saldo.set(l.chave, l.transp);
    if (l.miro.length >= 6 && Number(l.miro) > 0) miros.set(l.chave, l);
  }
  return { miros, saldo, semLog: false };
}

async function perguntar(texto) {
  if (SEM_PERGUNTAR || !process.stdin.isTTY) return true;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const resp = await new Promise((res) => rl.question(`${texto} [S/n] `, res));
  rl.close();
  return !/^n/i.test(resp.trim());
}

async function gravarPartidas(chaves, situacao, dados, central, n) {
  const por = dados.usuario || process.env.USERNAME || 'robo';
  const hoje = iso(new Date());
  const valores = await valoresDaCentral(central, [...situacao.miros.keys()]);
  const partidas = [];
  const historico = [];
  const csv = [];
  let semMiro = 0;
  let semValor = 0;
  for (const k of chaves) {
    const l = situacao.miros.get(k);
    if (!l) { semMiro += 1; continue; }
    const v = valores.get(k) || 0;
    if (!(v > 0) || k.slice(20, 22) !== '57') {
      semValor += 1;
      log(`partida nao gravada (sem valor do CT-e na base): ${k}`);
      continue;
    }
    const cnpj = k.slice(6, 20);
    const serie = String(Number(k.slice(22, 25)));
    const numero = String(Number(k.slice(25, 34)));
    const p = n.partidaDoRobo({ cnpj, numero, serie, documento: l.miro, valor: v, origem: 'ESCRITURACAO', fornecedor: l.transp, empresa: '', data: hoje, por });
    if (!p) { semValor += 1; continue; }
    partidas.push(p);
    historico.push({ tipo: 'ESCRITURACAO', documento: `${numero}-${serie}`, cnpj_transp: cnpj, transportadora: l.transp, empresa: l.empresa, valor: Number(v.toFixed(2)), pedido: l.pedido, miro: l.miro, lancado_por: por });
    csv.push(`${k};${l.miro};${v.toFixed(2).replace('.', ',')}`);
  }
  let gravadas = 0;
  let falhas = 0;
  let hist = 0;
  let histFalha = 0;
  for (let i = 0; i < partidas.length; i += 200) {
    const lotP = partidas.slice(i, i + 200);
    const lotH = historico.slice(i, i + 200);
    try { await central.post('ctes_lancamentos_sap?on_conflict=chave', lotP, 'resolution=ignore-duplicates,return=minimal'); gravadas += lotP.length; } catch (e) { falhas += lotP.length; log(`ERRO ao gravar partidas na Central: ${e.message}`); }
    try { await central.post('robos_lancamentos?on_conflict=tipo,miro,documento', lotH, 'resolution=ignore-duplicates,return=minimal'); hist += lotH.length; } catch (e) { histFalha += lotH.length; log(`ERRO ao gravar no acompanhamento da Central: ${e.message}`); }
  }
  if (csv.length) fs.appendFileSync(path.join(TRAB_DIR, 'partidas_gravadas.csv'), `${csv.join('\r\n')}\r\n`);

  // Quem segue sem MIRO por erro de saldo vai para a fila da Correcao de saldo
  const itens = chaves.filter((k) => !situacao.miros.has(k) && situacao.saldo.has(k)).map((k) => ({ chave: k, transportadora: situacao.saldo.get(k) }));
  let filaSaldo = 0;
  if (itens.length) {
    const d = new Date();
    const stamp = `${iso(d).replace(/-/g, '')}${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
    try {
      await central.post('robos_parametros?on_conflict=chave', { chave: `saldo_pendentes|${stamp}`, atualizado_por: por, dados: { origem: 'ESCRITURACAO', itens } }, 'resolution=merge-duplicates,return=minimal');
      filaSaldo = itens.length;
    } catch (e) { log(`ERRO ao mandar a fila da Correcao de saldo: ${e.message}`); }
  }
  return { gravadas, falhas, hist, histFalha, semMiro, semValor, filaSaldo };
}

// Historico de rodadas (uma linha JSON por rodada): o painel dos robos le este arquivo para o resumo das operacoes.
function registrarHistorico(reg) {
  try {
    fs.appendFileSync(path.join(ESTADO_DIR, 'historico.jsonl'), `${JSON.stringify({ robo: 'escrituracao', quando: new Date().toISOString(), simulacao: SIMULAR, ...reg })}\n`);
  } catch { /* historico e so informativo */ }
}

// ---------------------------------------------------------------- principal
async function main() {
  const n = await import(pathToFileURL(path.join(PASTA, 'robo-core.mjs')).href);
  const arqDados = acharArquivoDados();
  const idadeH = (Date.now() - fs.statSync(arqDados).mtimeMs) / 3600000;
  log(`dados: ${arqDados} (baixado ha ${idadeH < 1 ? `${Math.round(idadeH * 60)} min` : `${idadeH.toFixed(1)} h`})${SIMULAR ? ' [SIMULACAO]' : ''}`);
  if (idadeH > 24) log('AVISO: arquivo de dados com mais de 24 h; baixe de novo na Central para pegar a fila atual');
  const dados = lerDados(arqDados, n);
  if (!dados.url || !dados.chaveCentral) throw new Error('o arquivo de dados nao traz o endereco da Central (baixe os dados de novo)');
  const central = criarCentral(dados);
  // config.json pode sobrepor o lote do arquivo de dados ("lote") e limitar quantas chaves entram por rodada ("maxPorRodada").
  // Lote padrao 30 (nao usa os 200 da tela da Central, que pesam o SAP); "lote" no config.json muda.
  const lote = Number(CONFIG.lote) > 0 ? Math.floor(Number(CONFIG.lote)) : 30;
  // Padrao 30 por rodada (para nao pesar o SAP); "maxPorRodada": 0 no config.json = sem limite.
  const maxRodada = Number(CONFIG.maxPorRodada) > 0 ? Math.floor(Number(CONFIG.maxPorRodada)) : (CONFIG.maxPorRodada === 0 ? 0 : 30);
  log(`periodo ${dados.dataIni} a ${dados.dataFim || '(sem data final)'}${dados.dataFimAuto ? ' (hoje, automatico)' : ''}, lotes de ${lote}${maxRodada ? `, no maximo ${maxRodada} chave(s) por rodada` : ''}, ignorar: ${dados.ignorar.join(', ') || '-'}`);

  let chaves = dados.chaves;
  if (!chaves.length) {
    log('sem chaves no arquivo: exportando o relatorio da ZMMCTE_PED_LOG');
    const r = await sapOuErro(['EXPORTAR', sapDe(dados), sapAte(dados), TRAB_DIR, ARQ_EXPORT]);
    if (r.codigo === 4) { log(`o relatorio nao trouxe registros no periodo (${r.mensagem})`); registrarHistorico({ status: 'SEM_TRABALHO', chaves: 0, usuario: dados.usuario }); return; }
    if (r.codigo !== 0) throw new Error(`SAP (codigo ${r.codigo}): ${r.mensagem}`);
    const rel = chavesDoRelatorio(lerExport(r.arquivo, n), dados);
    log(`relatorio lido: ${rel.chaves.length} chave(s); ${rel.stats.ign} linha(s) de transportadora ignorada; ${rel.stats.semMsg} sem mensagem; ${rel.stats.comMiro} de CT-e ja com MIRO`);
    chaves = rel.chaves;
    if (!chaves.length) { log('nenhum CT-e com erro no periodo (depois de tirar as ignoradas)'); registrarHistorico({ status: 'SEM_TRABALHO', chaves: 0, usuario: dados.usuario }); return; }
  } else {
    log(`${chaves.length} chave(s) vieram da Central; conferindo no log quais ja tem MIRO`);
    const s = await consultarSituacao(chaves, dados, n);
    if (s.semLog) log(`o SAP nao achou nenhuma das chaves no log do periodo (${dados.dataIni} a ${dados.dataFim || 'sem fim'}); reprocessando todas`);
    else {
      const pendentes = chaves.filter((k) => !s.miros.has(k));
      log(`conferencia no log: ${chaves.length - pendentes.length} chave(s) ja com MIRO (puladas); ${pendentes.length} pendente(s)`);
      chaves = pendentes;
    }
    if (!chaves.length) { log('todas as chaves da lista ja tem MIRO no SAP: nada a reprocessar'); registrarHistorico({ status: 'SEM_TRABALHO', chaves: 0, usuario: dados.usuario }); return; }
  }

  if (maxRodada && chaves.length > maxRodada) {
    log(`${chaves.length} pendente(s); pegando ${maxRodada} nesta rodada (maxPorRodada). O resto fica para a proxima rodada.`);
    chaves = chaves.slice(0, maxRodada);
  }
  if (SIMULAR) { log(`SIMULACAO: reprocessaria ${chaves.length} chave(s) em ${Math.ceil(chaves.length / lote)} lote(s); nada foi enviado ao SAP nem gravado`); return; }
  if (!(await perguntar(`${chaves.length} CT-e para reprocessar no SAP. Continuar?`))) { log('cancelado'); return; }

  gravarChaves(chaves);
  log(`reprocessando ${chaves.length} chave(s) em ${Math.ceil(chaves.length / lote)} lote(s) de ate ${lote}`);
  const rp = await sapOuErro(['REPROCESSAR', ...periodoChaves(dados), ARQ_CHAVES, String(lote)], (l) => { if (l.startsWith('LOTE ')) log(l); });
  if (rp.codigo !== 0) throw new Error(`SAP (codigo ${rp.codigo}): ${rp.mensagem}`);
  log(`reprocessamento: ${rp.mensagem}`);

  log('conferindo o resultado no log e gravando as partidas na Central');
  const s2 = await consultarSituacao(chaves, dados, n);
  if (s2.semLog) { log('o SAP nao achou as chaves no log depois do reprocessamento; nada gravado'); return; }
  const g = await gravarPartidas(chaves, s2, dados, central, n);
  registrarHistorico({ status: g.falhas || g.histFalha ? 'ATENCAO' : 'OK', chaves: chaves.length, gravadas: g.gravadas, falhas: g.falhas, semMiro: g.semMiro, semValor: g.semValor, filaSaldo: g.filaSaldo, usuario: dados.usuario });
  log(`RESUMO: ${chaves.length} chave(s) reprocessada(s); partidas gravadas na Central: ${g.gravadas}${g.falhas ? ` (${g.falhas} com falha)` : ''}; acompanhamento: ${g.hist}${g.histFalha ? ` (${g.histFalha} com falha)` : ''}; sem MIRO no log (nao escriturados): ${g.semMiro}; sem valor na base: ${g.semValor}${g.filaSaldo ? `; ${g.filaSaldo} com erro de saldo foram para a fila da Correcao de saldo` : ''}`);
}

if (!pegarTrava()) {
  log('outra rodada ainda em andamento; esta foi pulada');
} else {
  main()
    .catch((e) => { log(`ERRO: ${e.message}`); registrarHistorico({ status: 'ERRO', erro: e.message.slice(0, 300) }); process.exitCode = 1; })
      .finally(async () => { await encerrarSap(); soltarTrava(); });
}
