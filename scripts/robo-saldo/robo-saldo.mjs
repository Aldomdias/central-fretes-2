// Robo de Correcao de saldo -> Central de Fretes. Roda no PC, sem npm install: so precisa do Node e desta pasta.
// Faz o que a macro "Corrigir saldo" da planilha .xlsm faz, mas fora do Excel e com login automatico no SAP.
//
//   node robo-saldo.mjs                      -> usa o dados-correcao-saldo*.xlsx mais novo da pasta de downloads
//   node robo-saldo.mjs C:\caminho\dados.xlsx -> usa esse arquivo de dados (o mesmo "Baixar dados para o Excel")
//   --simular        exporta, le e calcula (grava resultado_correcao_saldo.csv) mas NAO altera pedido nem grava na Central
//   --sem-perguntar  nao pede confirmacao antes de corrigir os pedidos
//
// Fluxo (igual ao da macro):
//   1. ZMMCTE_PED_LOG no periodo -> CT-e com erro "saldo*" (so as chaves do arquivo de dados, se vierem).
//   2. ME2L (layout DEFAULT) dos pedidos -> preco liquido de cada um.
//   3. valor liquido correto = ARRED(valor do CT-e x preco liquido / valor bruto do pedido; 2).
//   4. Para cada CT-e: abre o pedido (ME22N) pelo log, troca o valor liquido do servico, salva e reprocessa a linha.
//   5. Consulta o log das chaves corrigidas e grava na Central a partida (MIRO) de quem escriturou + o acompanhamento.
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
const ARQ_PEDIDOS = path.join(TRAB_DIR, 'pedidos.txt');
const ARQ_ITENS = path.join(TRAB_DIR, 'itens.txt');
const ARQ_RESULTADO = path.join(TRAB_DIR, 'resultado_correcao_saldo.csv');
const NOME_ERROS = 'CT-esErro';
const NOME_PEDIDOS = 'PedidosCTe';
const NOME_SITUACAO = 'SituacaoCTe';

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

function registrarHistorico(reg) {
  try {
    fs.appendFileSync(path.join(ESTADO_DIR, 'historico.jsonl'), `${JSON.stringify({ robo: 'saldo', quando: new Date().toISOString(), simulacao: SIMULAR, ...reg })}\n`);
  } catch { /* historico e so informativo */ }
}

// ---------------------------------------------------------------- utilitarios
const soDigitos = (v) => String(v ?? '').replace(/\D/g, '');
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const normCab = (t) => semAcento(t).toLowerCase().replace(/[^a-z0-9_]+/g, '');
const semZeros = (v) => { const d = soDigitos(v); return d ? String(Number(d)) : ''; };

// Numero de uma celula exportada (numero ou texto 1.234,56 / 1234,56-).
function numero(v) {
  if (typeof v === 'number') return v;
  let t = String(v ?? '').replace(/\s/g, '');
  if (t.endsWith('-')) t = `-${t.slice(0, -1)}`;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? n : 0;
}

// Arredondamento a 2 casas como o Round do VBA (metade vai para o par).
function arredondar2(x) {
  const m = x * 100;
  const f = Math.floor(m);
  if (Math.abs(m - f - 0.5) < 1e-9) return (f % 2 === 0 ? f : f + 1) / 100;
  return Math.round(m) / 100;
}

// ---------------------------------------------------------------- arquivo de dados
function acharArquivoDados() {
  if (arquivoArg) {
    if (!fs.existsSync(arquivoArg)) throw new Error(`arquivo de dados nao encontrado: ${arquivoArg}`);
    return arquivoArg;
  }
  const pasta = CONFIG.pastaDados || path.join(process.env.USERPROFILE || process.env.HOME || '.', 'Downloads');
  if (!fs.existsSync(pasta)) throw new Error(`pasta de dados nao encontrada: ${pasta} (ajuste "pastaDados" no config.json)`);
  const achados = fs.readdirSync(pasta)
    .filter((f) => /^dados-correcao-saldo.*\.xlsx$/i.test(f))
    .map((f) => ({ f: path.join(pasta, f), t: fs.statSync(path.join(pasta, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  if (!achados.length) throw new Error(`nenhum dados-correcao-saldo*.xlsx em ${pasta}: na Central, tela Correcao de saldo, clique em "Baixar dados para o Excel (.xlsx)"`);
  return achados[0].f;
}

const hojeSap = () => { const d = new Date(); return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`; };

function lerDados(arq, n) {
  const wb = n.lerPlanilha(fs.readFileSync(arq));
  const matriz = n.utilsPlanilha.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
  const l1 = matriz[0] || [];
  if (String(l1[0]).trim().toLowerCase() !== 'chave' || !/^macro /i.test(String(l1[2])) || String(l1[10]).trim().toLowerCase() !== 'saldo') {
    throw new Error(`${path.basename(arq)} nao e o arquivo de dados da Correcao de saldo baixado da Central de Fretes`);
  }
  const dataIni = String(l1[3] || '').trim();
  const dataFim = String(l1[4] || '').trim();
  if (!/^\d{2}\.\d{2}\.\d{4}$/.test(dataIni)) throw new Error('o arquivo de dados nao tem a data inicial (baixe os dados de novo)');
  return {
    dataIni,
    // Data final vazia = hoje (nao depende do site ja trazer preenchida). "semDataFinal": true no config.json mantem "sem data final".
    dataFim: /^\d{2}\.\d{2}\.\d{4}$/.test(dataFim) ? dataFim : (CONFIG.semDataFinal ? '' : hojeSap()),
    dataFimAuto: !/^\d{2}\.\d{2}\.\d{4}$/.test(dataFim) && !CONFIG.semDataFinal,
    ignorar: String(l1[5] || '').toUpperCase().split(',').map((t) => t.trim()).filter(Boolean),
    url: String(l1[6] || CONFIG.supabaseUrl || '').trim().replace(/\/+$/, ''),
    chaveCentral: String(l1[7] || CONFIG.supabaseAnonKey || '').trim(),
    usuario: String(l1[8] || '').trim(),
    soChaves: new Set(matriz.slice(1).map((r) => soDigitos(r[0])).filter((k) => k.length === 44)),
  };
}

// ---------------------------------------------------------------- SAP (sap-saldo.vbs)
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
// Chama o VBS e repassa para o log, em tempo real, as linhas "CTE ..." (andamento). Devolve { codigo, mensagem, arquivo, linhas }.
function rodarSap(argumentos, aoLinha = null) {
  if (fs.existsSync(ARQ_LOGIN_BLOQUEADO)) {
    return Promise.reject(new Error(`login do SAP bloqueado desde ${fs.readFileSync(ARQ_LOGIN_BLOQUEADO, 'utf8').trim()} - confira a senha e rode guardar-senha-sap.cmd`));
  }
  const sap = CONFIG.sap || {};
  if (senhaCache === null) senhaCache = senhaSap();
  return new Promise((resolve) => {
    const proc = spawn('cscript.exe', ['//nologo', path.join(PASTA, 'sap-saldo.vbs'), ...argumentos], {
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
        SAP_VARIANTE: String(CONFIG.variante || ''), // variante da ZMMCTE_PED_LOG com os flags (recomendado)
        SAP_STATUS: String(CONFIG.status || 'todos'), // caixas de status: todos (padrao) | nenhum | planilha
        SAP_MANTER: argumentos[0] === 'ENCERRAR' ? '' : '1', // mantem a janela do robo aberta ate a ultima etapa
      },
    });
    const linhas = [];
    let resto = '';
    const tratar = (buf) => {
      resto += buf.toString('latin1');
      const partes = resto.split(/\r?\n/);
      resto = partes.pop();
      partes.filter(Boolean).forEach((l) => { linhas.push(l); if (l.startsWith('STATUS ')) log(l); if (aoLinha) aoLinha(l); });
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

// Ultima etapa da rodada: fecha a janela do SAP que o robo abriu (se abriu). Roda sempre, mesmo com erro.
async function encerrarSap() {
  if (!fs.existsSync(ARQ_SESSAO)) return;
  try { await rodarSap(['ENCERRAR']); } catch (e) { log(`aviso ao encerrar a janela do SAP: ${e.message}`); }
}

async function sapOuErro(argumentos, aoLinha) {
  const r = await rodarSap(argumentos, aoLinha);
  if (r.loginFalhou) throw new Error(r.mensagem);
  return r;
}

const sapAte = (d) => d.dataFim || '-';
// Etapas por chave (reprocessar, consultar o log, corrigir) buscam so pela chave, sem filtro de data, com todos os status
// marcados. "usarPeriodoNasChaves": true no config.json volta a filtrar pelo periodo.
const periodoChaves = (d) => (CONFIG.usarPeriodoNasChaves ? [d.dataIni, d.dataFim || '-'] : ['-', '-']);


// ---------------------------------------------------------------- leitura dos arquivos exportados
// Devolve { cab: {nome normalizado -> coluna...}, linhas: [{ txt: [...], raw: [...] }] } a partir da linha do cabecalho.
function lerExport(arq, n, marcadores) {
  const wb = n.lerPlanilha(fs.readFileSync(arq));
  const ws = wb.Sheets[wb.SheetNames[0]];
  const txt = n.utilsPlanilha.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
  const raw = n.utilsPlanilha.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  let linCab = -1;
  for (let i = 0; i < Math.min(30, txt.length) && linCab < 0; i += 1) {
    if (txt[i].some((h) => marcadores.includes(normCab(h)))) linCab = i;
  }
  if (linCab < 0) return null;
  return { cab: txt[linCab].map(normCab), linhas: txt.slice(linCab + 1).map((t, i) => ({ txt: t, raw: raw[linCab + 1 + i] || [] })) };
}

// Equivale a LerErros da macro: CT-e com mensagem "saldo*", uma linha por chave, sem ignoradas.
function itensDeSaldo(ex, dados) {
  const c = ex.cab;
  const col = (...nomes) => c.findIndex((h) => nomes.includes(h));
  const cChave = col('chavecte');
  const cPed = col('documentodecompras', 'doccompra', 'doccompras');
  const cTr = col('transportadora');
  const cMsg = col('textodemensagem', 'textomensagem');
  const vars = c.map((h, j) => (h.startsWith('var') && h.includes('mens') ? j : -1)).filter((j) => j >= 0).slice(0, 4);
  if (cPed < 0 || vars.length < 3) throw new Error('o relatorio exportado nao tem a coluna do pedido (Documento de compras) ou as 3 colunas "Variavel mensagens"');
  const itens = [];
  const vistos = new Set();
  let outras = 0;
  for (const l of ex.linhas) {
    let k = soDigitos(l.txt[cChave]);
    if (k.length !== 44) k = soDigitos(l.raw[cChave]);
    if (k.length !== 44) continue;
    if (cMsg >= 0 && !/^saldo/i.test(String(l.txt[cMsg] || '').trim())) { outras += 1; continue; }
    if (vistos.has(k)) continue;
    if (dados.soChaves.size && !dados.soChaves.has(k)) continue;
    const tr = cTr >= 0 ? String(l.txt[cTr] || '').trim() : '';
    if (dados.ignorar.some((t) => semAcento(tr).toUpperCase().includes(semAcento(t)))) continue;
    vistos.add(k);
    itens.push({
      chave: k,
      pedido: semZeros(l.txt[cPed]),
      men1: numero(l.raw[vars[1]]),
      men2: numero(l.raw[vars[2]]),
      transp: tr.replace(/;/g, ','),
      valor: 0,
    });
  }
  return { itens, outras, temMsg: cMsg >= 0 };
}

// ---------------------------------------------------------------- Central (REST)
function criarCentral(dados) {
  const h = { apikey: dados.chaveCentral, Authorization: `Bearer ${dados.chaveCentral}` };
  async function chamar(metodo, caminho, corpo, prefer) {
    const r = await fetch(`${dados.url}/rest/v1/${caminho}`, {
      method: metodo,
      headers: { ...h, ...(corpo ? { 'Content-Type': 'application/json' } : {}), ...(prefer ? { Prefer: prefer } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const texto = await r.text();
    if (!r.ok) throw new Error(`HTTP ${r.status}: ${texto.slice(0, 300)}`);
    return texto ? JSON.parse(texto) : null;
  }
  return { get: (c) => chamar('GET', c), post: (c, corpo, prefer) => chamar('POST', c, corpo, prefer) };
}

async function valoresDaCentral(central, chaves) {
  const valores = new Map();
  for (let i = 0; i < chaves.length; i += 40) {
    try {
      const rows = await central.get(`realizado_local_ctes?select=chave_cte,valor_cte&chave_cte=in.(${chaves.slice(i, i + 40).join(',')})`);
      (rows || []).forEach((r) => { if (Number(r.valor_cte) > 0) valores.set(String(r.chave_cte), Number(r.valor_cte)); });
    } catch (e) { log(`aviso: nao consegui ler o valor dos CT-e na Central (${e.message})`); }
  }
  return valores;
}

// ---------------------------------------------------------------- etapas
async function perguntar(texto) {
  if (SEM_PERGUNTAR || !process.stdin.isTTY) return true;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const resp = await new Promise((res) => rl.question(`${texto} [S/n] `, res));
  rl.close();
  return !/^n/i.test(resp.trim());
}

// ME2L: preco liquido de cada pedido -> valor liquido correto de cada CT-e.
async function calcularValores(itens, dados, n) {
  const pedidos = [...new Set(itens.map((i) => i.pedido).filter(Boolean))];
  if (!pedidos.length) throw new Error('os CT-e com erro de saldo nao tem pedido no relatorio');
  fs.writeFileSync(ARQ_PEDIDOS, `${pedidos.join('\r\n')}\r\n`);
  const r = await sapOuErro(['PEDIDOS', ARQ_PEDIDOS, TRAB_DIR, NOME_PEDIDOS]);
  if (r.codigo !== 0) throw new Error(`ME2L (codigo ${r.codigo}): ${r.mensagem}`);
  const ex = lerExport(r.arquivo, n, ['documentodecompras', 'doccompra']);
  if (!ex) throw new Error('a exportacao da ME2L nao tem a coluna do pedido');
  const cPed = ex.cab.findIndex((h) => ['documentodecompras', 'doccompra', 'doccompras'].includes(h));
  const cPreco = ex.cab.findIndex((h) => h.startsWith('precol'));
  if (cPreco < 0) throw new Error('a exportacao da ME2L nao tem a coluna Preco liquido (layout DEFAULT?)');
  const precos = new Map();
  for (const l of ex.linhas) {
    const p = semZeros(l.txt[cPed]);
    if (p && p !== '0' && !precos.has(p)) precos.set(p, numero(l.raw[cPreco]));
  }
  for (const i of itens) {
    if (precos.has(i.pedido) && i.men1 !== 0) i.valor = arredondar2(i.men2 * (precos.get(i.pedido) / i.men1));
  }
  log(`ME2L lida: ${precos.size} pedido(s) com preco liquido`);
}

const csvLinha = (i, sit) => `${i.chave};${i.pedido};${i.transp};${i.men2};${i.men1};${i.valor > 0 ? String(i.valor).replace('.', ',') : ''};${sit}`;

async function gravarPartidas(corrigidas, dados, central, n) {
  const por = dados.usuario || process.env.USERNAME || 'robo';
  const hoje = iso(new Date());
  const chaves = corrigidas.map((i) => i.chave);
  gravarArquivo(ARQ_CHAVES, chaves);
  const r = await sapOuErro(['SITUACAO', ...periodoChaves(dados), ARQ_CHAVES, TRAB_DIR, NOME_SITUACAO]);
  if (r.codigo === 4) { log('o SAP nao achou as chaves no log depois da correcao; nada gravado'); return { gravadas: 0, falhas: 0, hist: 0, histFalha: 0, semMiro: corrigidas.length, semValor: 0 }; }
  if (r.codigo !== 0) throw new Error(`SAP (codigo ${r.codigo}): ${r.mensagem}`);
  const ex = lerExport(r.arquivo, n, ['chavecte']);
  if (!ex) throw new Error('a consulta do log nao tem a coluna Chave CTe');
  const col = (...nomes) => ex.cab.findIndex((h) => nomes.includes(h));
  const cChave = col('chavecte');
  const cMiro = col('documentodamirocte', 'docmirocte');
  const cTr = col('transportadora');
  const cPed = col('documentodecompras', 'doccompra');
  const cEmp = col('empresa', 'empr');
  if (cMiro < 0) throw new Error('a consulta do log nao tem a coluna Documento da Miro CTe');
  const miros = new Map();
  for (const l of ex.linhas) {
    const k = soDigitos(l.txt[cChave]);
    const doc = soDigitos(l.txt[cMiro]);
    if (k.length === 44 && doc.length >= 6 && Number(doc) > 0) {
      miros.set(k, { miro: doc, transp: cTr >= 0 ? String(l.txt[cTr]).trim() : '', pedido: cPed >= 0 ? String(l.txt[cPed]).trim() : '', empresa: cEmp >= 0 ? String(l.txt[cEmp]).trim() : '' });
    }
  }
  const valores = await valoresDaCentral(central, [...miros.keys()]);
  const partidas = [];
  const historico = [];
  const csv = [];
  let semMiro = 0;
  let semValor = 0;
  for (const i of corrigidas) {
    const l = miros.get(i.chave);
    if (!l) { semMiro += 1; continue; }
    const v = valores.get(i.chave) || (i.men2 > 0 ? i.men2 : 0); // reserva: valor do CT-e da mensagem do log
    const k = i.chave;
    if (!(v > 0) || k.slice(20, 22) !== '57') { semValor += 1; log(`partida nao gravada (sem valor do CT-e): ${k}`); continue; }
    const cnpj = k.slice(6, 20);
    const serie = String(Number(k.slice(22, 25)));
    const numeroCte = String(Number(k.slice(25, 34)));
    const p = n.partidaDoRobo({ cnpj, numero: numeroCte, serie, documento: l.miro, valor: v, origem: 'CORRECAO_SALDO', fornecedor: l.transp, empresa: '', data: hoje, por });
    if (!p) { semValor += 1; continue; }
    partidas.push(p);
    historico.push({ tipo: 'SALDO', documento: `${numeroCte}-${serie}`, cnpj_transp: cnpj, transportadora: l.transp, empresa: l.empresa, valor: Number(v.toFixed(2)), pedido: l.pedido, miro: l.miro, lancado_por: por });
    csv.push(`${k};${l.miro};${v.toFixed(2).replace('.', ',')}`);
  }
  let gravadas = 0; let falhas = 0; let hist = 0; let histFalha = 0;
  for (let j = 0; j < partidas.length; j += 200) {
    const lotP = partidas.slice(j, j + 200);
    const lotH = historico.slice(j, j + 200);
    try { await central.post('ctes_lancamentos_sap?on_conflict=chave', lotP, 'resolution=ignore-duplicates,return=minimal'); gravadas += lotP.length; } catch (e) { falhas += lotP.length; log(`ERRO ao gravar partidas na Central: ${e.message}`); }
    try { await central.post('robos_lancamentos?on_conflict=tipo,miro,documento', lotH, 'resolution=ignore-duplicates,return=minimal'); hist += lotH.length; } catch (e) { histFalha += lotH.length; log(`ERRO ao gravar no acompanhamento da Central: ${e.message}`); }
  }
  if (csv.length) fs.appendFileSync(path.join(TRAB_DIR, 'partidas_gravadas.csv'), `${csv.join('\r\n')}\r\n`);
  return { gravadas, falhas, hist, histFalha, semMiro, semValor };
}

function gravarArquivo(arq, linhas) {
  fs.writeFileSync(arq, `${linhas.join('\r\n')}\r\n`);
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
  log(`periodo ${dados.dataIni} a ${dados.dataFim || '(sem data final)'}${dados.dataFimAuto ? ' (hoje, automatico)' : ''}, ignorar: ${dados.ignorar.join(', ') || '-'}${dados.soChaves.size ? `, so ${dados.soChaves.size} chave(s) do arquivo` : ''}`);
  fs.writeFileSync(ARQ_RESULTADO, 'chave;pedido;transportadora;valor_cte;valor_pedido_bruto;valor_liquido_correto;situacao\r\n');

  // 1. relatorio de erros
  log('exportando o relatorio de erros da ZMMCTE_PED_LOG');
  const r1 = await sapOuErro(['EXPORTAR', dados.dataIni, sapAte(dados), TRAB_DIR, NOME_ERROS]);
  if (r1.codigo === 4) { log(`o relatorio nao trouxe registros no periodo (${r1.mensagem})`); registrarHistorico({ status: 'SEM_TRABALHO', chaves: 0, usuario: dados.usuario }); return; }
  if (r1.codigo !== 0) throw new Error(`SAP (codigo ${r1.codigo}): ${r1.mensagem}`);
  const exErros = lerExport(r1.arquivo, n, ['chavecte']);
  if (!exErros) throw new Error('nao encontrei a coluna "Chave CTe" no relatorio exportado');
  const { itens, outras, temMsg } = itensDeSaldo(exErros, dados);
  if (!temMsg) log('aviso: relatorio sem a coluna Texto de mensagem; nao deu para filtrar so a mensagem de saldo');
  log(`relatorio de erros lido: ${itens.length} CT-e com erro de saldo; ${outras} linha(s) com outra mensagem`);
  if (!itens.length) { log('nenhum CT-e com erro de saldo (depois de tirar as ignoradas)'); registrarHistorico({ status: 'SEM_TRABALHO', chaves: 0, usuario: dados.usuario }); return; }

  // 2-3. precos da ME2L e valor liquido correto
  await calcularValores(itens, dados, n);
  const semCalculo = itens.filter((i) => i.valor <= 0);
  semCalculo.forEach((i) => fs.appendFileSync(ARQ_RESULTADO, `${csvLinha(i, 'sem calculo (pedido sem preco liquido no ME2L)')}\r\n`));
  let aCorrigir = itens.filter((i) => i.valor > 0);
  // config.json pode limitar quantos CT-e entram por rodada ("maxPorRodada"): cada um abre e salva um pedido na ME22N.
  // Padrao 30 por rodada (para nao pesar o SAP); "maxPorRodada": 0 no config.json = sem limite.
  const maxRodada = Number(CONFIG.maxPorRodada) > 0 ? Math.floor(Number(CONFIG.maxPorRodada)) : (CONFIG.maxPorRodada === 0 ? 0 : 30);
  log(`${itens.length} CT-e com erro de saldo; ${aCorrigir.length} com o valor liquido calculado${semCalculo.length ? `; ${semCalculo.length} sem preco no pedido ficam de fora` : ''}`);
  if (maxRodada && aCorrigir.length > maxRodada) {
    log(`${aCorrigir.length} CT-e para corrigir; pegando ${maxRodada} nesta rodada (maxPorRodada). O resto fica para a proxima rodada.`);
    aCorrigir = aCorrigir.slice(0, maxRodada);
  }
  if (!aCorrigir.length) { log('nenhum CT-e com valor calculado: nada a corrigir'); registrarHistorico({ status: 'SEM_TRABALHO', chaves: 0, semCalculo: semCalculo.length, usuario: dados.usuario }); return; }

  if (SIMULAR) {
    aCorrigir.forEach((i) => fs.appendFileSync(ARQ_RESULTADO, `${csvLinha(i, 'simulacao (nao corrigido)')}\r\n`));
    log(`SIMULACAO: corrigiria ${aCorrigir.length} pedido(s); conferencia em ${ARQ_RESULTADO}; nada foi alterado no SAP nem gravado`);
    return;
  }
  if (!(await perguntar(`${aCorrigir.length} CT-e: corrigir o pedido e reprocessar agora no SAP?`))) { log('cancelado'); return; }

  // 4. corrige cada pedido
  gravarArquivo(ARQ_ITENS, aCorrigir.map((i) => `${i.chave};${i.pedido};${i.valor.toFixed(2).replace('.', ',')}`));
  log(`corrigindo ${aCorrigir.length} pedido(s) na ME22N`);
  const porChave = new Map(aCorrigir.map((i) => [i.chave, i]));
  const corrigidas = [];
  const falhadas = [];
  const rc = await sapOuErro(['CORRIGIR', ...periodoChaves(dados), ARQ_ITENS], (l) => {
    const m = l.match(/^CTE (\d{44}) (OK|FALHOU)\s*(.*)$/);
    if (!m) return;
    const i = porChave.get(m[1]);
    if (!i) return;
    if (m[2] === 'OK') {
      corrigidas.push(i);
      fs.appendFileSync(ARQ_RESULTADO, `${csvLinha(i, 'corrigido e reprocessado')}\r\n`);
      log(`corrigido ${corrigidas.length + falhadas.length}/${aCorrigir.length}: ${i.chave} pedido ${i.pedido} liquido ${String(i.valor).replace('.', ',')}${m[3] ? ` (${m[3]})` : ''}`);
    } else {
      falhadas.push(i);
      fs.appendFileSync(ARQ_RESULTADO, `${csvLinha(i, `FALHOU: ${m[3]}`)}\r\n`);
      log(`FALHOU ${corrigidas.length + falhadas.length}/${aCorrigir.length}: ${i.chave} (${m[3]})`);
    }
  });
  if (rc.codigo !== 0 && !corrigidas.length) throw new Error(`SAP (codigo ${rc.codigo}): ${rc.mensagem}`);
  log(`correcao: ${corrigidas.length} corrigido(s), ${falhadas.length} com falha`);

  // 5. partidas na Central
  let g = { gravadas: 0, falhas: 0, hist: 0, histFalha: 0, semMiro: 0, semValor: 0 };
  if (corrigidas.length) {
    log('conferindo o resultado no log e gravando as partidas na Central');
    g = await gravarPartidas(corrigidas, dados, central, n);
  }
  registrarHistorico({ status: falhadas.length || g.falhas || g.histFalha ? 'ATENCAO' : 'OK', chaves: corrigidas.length, corrigidas: corrigidas.length, falhasCorrecao: falhadas.length, semCalculo: semCalculo.length, gravadas: g.gravadas, falhas: g.falhas, semMiro: g.semMiro, semValor: g.semValor, usuario: dados.usuario });
  log(`RESUMO: ${corrigidas.length} CT-e corrigido(s) e reprocessado(s), ${falhadas.length} com falha, ${semCalculo.length} sem calculo; partidas gravadas na Central: ${g.gravadas}${g.falhas ? ` (${g.falhas} com falha)` : ''}; acompanhamento: ${g.hist}${g.histFalha ? ` (${g.histFalha} com falha)` : ''}; corrigidos sem MIRO no log (nao escriturados): ${g.semMiro}; sem valor: ${g.semValor}. Resultado em ${ARQ_RESULTADO}`);
}

if (!pegarTrava()) {
  log('outra rodada ainda em andamento; esta foi pulada');
} else {
  main()
    .catch((e) => { log(`ERRO: ${e.message}`); registrarHistorico({ status: 'ERRO', erro: e.message.slice(0, 300) }); process.exitCode = 1; })
    .finally(async () => { await encerrarSap(); soltarTrava(); });
}
