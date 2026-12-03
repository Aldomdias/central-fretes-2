// Robo de partidas SAP -> Central de Fretes. Roda no PC (Agendador do Windows, a cada 10 min), sem npm install:
// so precisa do Node instalado e desta pasta inteira (copie para C:\robo_partidas).
//
//   node robo-partidas.mjs            -> modo automatico (decide o que rodar pela hora; ver abaixo)
//   node robo-partidas.mjs todas      -> forca uma rodada (aberto | comp | todas), fora do horario inclusive
//   node robo-partidas.mjs arquivo C:\caminho\export.xlsx  -> so envia uma planilha FBL1N ja exportada
//   acrescente --simular para ler/comparar sem gravar nada na Central
//
// Regra do modo automatico (dentro da janela de dias/horas do config.json):
//   1a rodada do dia   -> Partidas em aberto (aberto na data de hoje)
//   horarios do config -> Partidas compensadas (data de compensacao do ultimo dia util ate hoje)
//   toda rodada        -> Todas as partidas (data de lancamento do ultimo dia util ate hoje)
// So vai para a Central o que mudou desde a ultima rodada (grupos conta+referencia), pela MESMA importacao da
// tela (de-para conta -> CNPJ, so transportadora, conciliacao das faturas, partidas de CT-e).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PASTA = path.dirname(fileURLToPath(import.meta.url));
const ESTADO_DIR = path.join(PASTA, 'estado');
const LOG_DIR = path.join(PASTA, 'logs');
const EXPORT_DIR = path.join(PASTA, 'exportacoes');
[ESTADO_DIR, LOG_DIR, EXPORT_DIR].forEach((d) => fs.mkdirSync(d, { recursive: true }));

const args = process.argv.slice(2);
const SIMULAR = args.includes('--simular');
const comando = (args.find((a) => !a.startsWith('--')) || 'auto').toLowerCase();
const USUARIO = 'Robô SAP (PC)';

// ---------------------------------------------------------------- log
const hoje = () => new Date();
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const br = (d) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
const arqLog = path.join(LOG_DIR, `${iso(hoje())}.log`);
function log(msg) {
  const l = `[${new Date().toLocaleTimeString('pt-BR')}] ${msg}`;
  console.log(l);
  fs.appendFileSync(arqLog, `${l}\n`);
}

// ---------------------------------------------------------------- config e estado
function lerJson(arq, padrao) {
  try { return JSON.parse(fs.readFileSync(arq, 'utf8')); } catch { return padrao; }
}
const gravarJson = (arq, v) => fs.writeFileSync(arq, JSON.stringify(v, null, 1));
const CONFIG = lerJson(path.join(PASTA, 'config.json'), null);
if (!CONFIG) {
  console.error('Falta o config.json (copie config.exemplo.json para config.json e preencha a URL e a chave da Central).');
  process.exit(1);
}
if (!/^https:\/\//.test(CONFIG.supabaseUrl || '') || !CONFIG.supabaseAnonKey || /COLE AQUI/.test(CONFIG.supabaseAnonKey)) {
  console.error('config.json sem a URL/chave da Central (supabaseUrl / supabaseAnonKey).');
  process.exit(1);
}
const ARQ_ESTADO = path.join(ESTADO_DIR, 'estado.json');
const ARQ_ENVIADOS = path.join(ESTADO_DIR, 'enviados.json');
const ARQ_LOGIN_BLOQUEADO = path.join(ESTADO_DIR, 'login-bloqueado.txt');
const ARQ_SENHA = path.join(ESTADO_DIR, 'senha-sap.dat');
const ARQ_TRAVA = path.join(ESTADO_DIR, 'rodando.lock');
const ARQ_ULTIMO_LOGIN = path.join(ESTADO_DIR, 'ultimo-login.txt');
const podeLogar = () => {
  try { return Date.now() - new Date(fs.readFileSync(ARQ_ULTIMO_LOGIN, 'utf8').trim()).getTime() > 60 * 60 * 1000; } catch { return true; }
};

// ---------------------------------------------------------------- trava (uma rodada por vez)
function pegarTrava() {
  if (fs.existsSync(ARQ_TRAVA)) {
    const idadeMin = (Date.now() - fs.statSync(ARQ_TRAVA).mtimeMs) / 60000;
    if (idadeMin < 60) return false;
    log(`trava antiga (${Math.round(idadeMin)} min) ignorada`);
  }
  fs.writeFileSync(ARQ_TRAVA, String(process.pid));
  return true;
}
const soltarTrava = () => { try { fs.unlinkSync(ARQ_TRAVA); } catch { /* ja saiu */ } };

// ---------------------------------------------------------------- agenda
const hm = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
const minutosAgora = () => { const d = hoje(); return d.getHours() * 60 + d.getMinutes(); };

function dentroDaJanela() {
  const j = CONFIG.janela || {};
  const dias = j.dias || [1, 2, 3, 4, 5];
  if (!dias.includes(hoje().getDay())) return false;
  const agora = minutosAgora();
  return agora >= hm(j.inicio || '07:00') && agora <= hm(j.fim || '20:00');
}

// Ultimo dia util antes de hoje (segunda -> sexta): a janela de "ontem ate hoje" nao deixa buraco no fim de semana.
function diaUtilAnterior() {
  const d = hoje();
  d.setDate(d.getDate() - 1);
  while ([0, 6].includes(d.getDay())) d.setDate(d.getDate() - 1);
  return d;
}

function tarefasDoAutomatico(estado) {
  const dia = iso(hoje());
  const tarefas = [];
  if (estado.aberto !== dia) tarefas.push('ABERTO');
  const feitas = estado.comp?.[dia] || [];
  const devidas = (CONFIG.compensadasHorarios || ['07:00', '13:00']).filter((h) => minutosAgora() >= hm(h) && !feitas.includes(h));
  if (devidas.length) tarefas.push('COMP');
  tarefas.push('TODAS');
  return { tarefas, compDevidas: devidas };
}

// ---------------------------------------------------------------- SAP
function senhaSap() {
  if (!fs.existsSync(ARQ_SENHA)) return '';
  try {
    // Arquivo criptografado pelo Windows (DPAPI): so o mesmo usuario, neste PC, consegue abrir.
    const ps = `$s = Get-Content -LiteralPath '${ARQ_SENHA.replace(/'/g, "''")}' | ConvertTo-SecureString; `
      + '[Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))';
    return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true }).trim();
  } catch (e) {
    log(`nao consegui abrir a senha guardada (${e.message.split('\n')[0]}); rode guardar-senha-sap.cmd neste PC`);
    return '';
  }
}

function exportarDoSap(modo) {
  const variante = CONFIG.variantes?.[modo] || { ABERTO: 'CENTRAL_ABERTO', COMP: 'CENTRAL_COMP', TODAS: 'CENTRAL_TODAS' }[modo];
  const de = br(diaUtilAnterior());
  const ate = br(hoje());
  const arquivo = path.join(EXPORT_DIR, `${modo.toLowerCase()}.xlsx`);
  log(`${modo}: FBL1N variante ${variante}, ${modo === 'ABERTO' ? `aberto em ${ate}` : `${de} a ${ate}`}`);
  const r = rodarSap([variante, modo, de, ate, arquivo]);
  // O VBS pode ter exportado com outro nome (planilha anterior presa no Excel): ele avisa na linha ARQUIVO.
  return { ...r, arquivo: r.arquivo || arquivo };
}

// Chama o sap-fbl1n.vbs (login, janela, FBL1N ou ZMMCTE_PED_LOG). Devolve { codigo, mensagem }.
function rodarSap(argumentos) {
  const sap = CONFIG.sap || {};
  const r = spawnSync('cscript.exe', ['//nologo', path.join(PASTA, 'sap-fbl1n.vbs'), ...argumentos], {
    encoding: 'latin1',
    windowsHide: true,
    timeout: 20 * 60 * 1000,
    env: {
      ...process.env,
      SAP_CONEXAO: sap.conexao || '',
      SAP_MANDANTE: String(sap.mandante || ''),
      SAP_USUARIO: sap.usuario || '',
      SAP_IDIOMA: sap.idioma || 'PT',
      SAP_LOGON_EXE: sap.saplogon || '',
      SAP_SENHA: senhaSap(),
      // Trava contra logins em serie: se o robo logou ha menos de 1 hora, nao loga de novo.
      SAP_PODE_LOGAR: podeLogar() ? '1' : '0',
    },
  });
  const saida = `${r.stdout || ''}${r.stderr || ''}`.trim();
  const linha = saida.split(/\r?\n/).find((l) => l.startsWith('RESULTADO')) || saida.split(/\r?\n/).pop() || '';
  const codigo = r.status ?? -1;
  if (r.error) return { codigo: -1, mensagem: r.error.message };
  if (/fez o login/.test(linha)) fs.writeFileSync(ARQ_ULTIMO_LOGIN, new Date().toISOString());
  const arquivoExportado = (saida.split(/\r?\n/).find((l) => l.startsWith('ARQUIVO ')) || '').slice(8).trim();
  return { codigo, mensagem: linha.replace(/^RESULTADO \d+ /, ''), arquivo: arquivoExportado || null };
}

// ---------------------------------------------------------------- fila de chaves (XML enviado a Verum pela fatura)
// Antes da FBL1N: reprocessa na ZMMCTE_PED_LOG so as chaves PENDENTES. Depois da rodada "Todas": confere se a
// partida saiu (ctes_lancamentos_sap) e marca ESCRITURADO. Sem partida depois de HORAS_FILA, marca SEM_PARTIDA.
const TABELA_FILA = 'sap_reprocessar_chaves';
const HORAS_FILA = Number(CONFIG.filaXml?.horasMaximo || 24);
const tabelaAusente = (m = '') => /does not exist|could not find the table|schema cache|42P01|PGRST205/i.test(String(m));

async function pendentesDaFila() {
  const n = await carregarNucleo();
  const { data, error } = await n.getSupabaseClient().from(TABELA_FILA)
    .select('chave_cte,cnpj_emitente,numero_cte,serie_cte,tentativas,criado_em,atualizado_em').eq('status', 'PENDENTE')
    .order('tentativas', { ascending: true }).order('criado_em', { ascending: true }).limit(1000);
  if (error) { if (!tabelaAusente(error.message)) log(`fila de chaves: ${error.message}`); return []; }
  return data || [];
}

async function atualizarFila(chave, campos) {
  const n = await carregarNucleo();
  const { error } = await n.getSupabaseClient().from(TABELA_FILA).update({ ...campos, atualizado_em: new Date().toISOString() }).eq('chave_cte', chave);
  if (error) log(`fila de chaves (${chave}): ${error.message}`);
}

async function reprocessarFila() {
  if (SIMULAR) return;
  const validas = (await pendentesDaFila()).filter((p) => /^\d{44}$/.test(p.chave_cte) && !/^0+$/.test(p.chave_cte));
  if (!validas.length) return;
  // O SAP so aguenta reprocessar poucas chaves por vez: lotes de 10, ate 100 por rodada (o resto vai na seguinte).
  const LOTE = Number(CONFIG.filaXml?.lote || 10);
  const MAX = Number(CONFIG.filaXml?.maxPorRodada || 100);
  const pendentes = validas.slice(0, MAX);
  if (validas.length > MAX) log(`FILA XML: ${validas.length} pendente(s); nesta rodada vao ${MAX}, o resto nas proximas`);
  const de = new Date(); de.setDate(de.getDate() - Number(CONFIG.filaXml?.diasLog || 60));
  const arq = path.join(ESTADO_DIR, 'chaves-reprocessar.txt');
  log(`FILA XML: reprocessando ${pendentes.length} chave(s) na ZMMCTE_PED_LOG em lote(s) de ${LOTE}`);
  for (let i = 0; i < pendentes.length; i += LOTE) {
    const lote = pendentes.slice(i, i + LOTE);
    fs.writeFileSync(arq, `${lote.map((p) => p.chave_cte).join('\r\n')}\r\n`);
    const r = rodarSap([arq, 'REPROCESSAR', br(de), br(hoje()), arq]);
    log(`FILA XML: lote ${i / LOTE + 1} (${lote.length}): SAP (codigo ${r.codigo}) ${r.mensagem}`);
    if (r.codigo === 2) {
      fs.writeFileSync(ARQ_LOGIN_BLOQUEADO, `${new Date().toLocaleString('pt-BR')} - ${r.mensagem}`);
      throw new Error(`login do SAP falhou (${r.mensagem}); o robo nao tenta de novo ate rodar guardar-senha-sap.cmd`);
    }
    const agora = new Date().toISOString();
    const motivo = r.codigo === 0 ? null : r.mensagem.slice(0, 300);
    for (const p of lote) await atualizarFila(p.chave_cte, { tentativas: (p.tentativas || 0) + 1, ultima_tentativa: agora, motivo });
    // SAP fora / tela diferente: os proximos lotes falhariam igual
    if (r.codigo !== 0 && r.codigo !== 4) break;
  }
}

async function conferirFila() {
  if (SIMULAR) return;
  // So as ja tentadas (ou com mais de 1 hora na fila): com fila grande, nao consulta tudo a cada rodada.
  const pendentes = (await pendentesDaFila()).filter((p) => (p.tentativas || 0) > 0 || Date.now() - new Date(p.criado_em).getTime() > 3600000);
  if (!pendentes.length) return;
  const n = await carregarNucleo();
  const db = n.getSupabaseClient();
  let ok = 0;
  for (const p of pendentes) {
    const { data } = await db.from('ctes_lancamentos_sap').select('lancamento_contabil,data_lancamento,montante')
      .eq('cnpj_emitente', p.cnpj_emitente).eq('numero_cte', p.numero_cte).eq('serie_cte', p.serie_cte)
      .lt('montante', 0).order('data_lancamento', { ascending: false }).limit(1);
    const partida = data?.[0];
    if (partida) {
      ok += 1;
      await atualizarFila(p.chave_cte, { status: 'ESCRITURADO', miro: partida.lancamento_contabil, data_lancamento: partida.data_lancamento, motivo: null });
    } else if ((Date.now() - new Date(p.criado_em).getTime()) / 3600000 > HORAS_FILA) {
      await atualizarFila(p.chave_cte, { status: 'SEM_PARTIDA', motivo: `sem partida no SAP depois de ${HORAS_FILA}h de tentativas` });
    }
  }
  log(`FILA XML: ${ok} de ${pendentes.length} chave(s) com partida gravada`);
}

// O Excel que o SAP abre depois de exportar e fechado pelo sap-fbl1n.vbs (so a planilha do robo).

// ---------------------------------------------------------------- comparacao com a ultima rodada
const textoCelula = (v) => (v === null || v === undefined ? '' : String(v).trim());
function grupos(rows) {
  const porGrupo = new Map();
  for (const r of rows) {
    const doc = textoCelula(r['Nº documento']);
    if (!doc) continue; // linha de total
    const chave = [textoCelula(r.Conta).replace(/^0+/, ''), textoCelula(r['Referência']).toUpperCase(), textoCelula(r.Empresa)].join('|');
    if (!porGrupo.has(chave)) porGrupo.set(chave, []);
    porGrupo.get(chave).push(r);
  }
  const resultado = new Map();
  porGrupo.forEach((linhas, chave) => {
    const conteudo = linhas.map((l) => JSON.stringify(Object.keys(l).sort().map((k) => [k, textoCelula(l[k])]))).sort().join('\n');
    resultado.set(chave, { linhas, hash: crypto.createHash('sha1').update(conteudo).digest('hex').slice(0, 16) });
  });
  return resultado;
}

// ---------------------------------------------------------------- envio
let nucleo = null;
async function carregarNucleo() {
  if (nucleo) return nucleo;
  process.env.SUPABASE_URL = CONFIG.supabaseUrl;
  process.env.SUPABASE_ANON_KEY = CONFIG.supabaseAnonKey;
  nucleo = await import(pathToFileURL(path.join(PASTA, 'robo-core.mjs')).href);
  return nucleo;
}

async function registrarRodada({ status, resumo, linhas, arquivos }) {
  if (SIMULAR) return;
  try {
    const n = await carregarNucleo();
    const { error } = await n.getSupabaseClient().from('importacoes_registro').insert({
      tipo: 'sap-pagamentos', status, arquivos, qtd_arquivos: 1, linhas, resumo: String(resumo).slice(0, 1000), usuario: USUARIO, criado_em: new Date().toISOString(),
    });
    if (error) log(`registro da rodada nao gravado: ${error.message}`);
  } catch (e) {
    log(`registro da rodada nao gravado: ${e.message}`);
  }
}

async function processarPlanilha(arquivo, rotulo) {
  const n = await carregarNucleo();
  const wb = n.lerPlanilha(fs.readFileSync(arquivo));
  const rows = n.utilsPlanilha.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
  if (!rows.length) return { lidas: 0, enviadas: 0, resumo: 'planilha vazia' };
  if (!n.pareceRelatorioFbl1n(Object.keys(rows[0]))) throw new Error(`${path.basename(arquivo)} nao e a FBL1N com o layout /CENTRAL`);

  const enviados = lerJson(ARQ_ENVIADOS, {});
  const atuais = grupos(rows);
  const mudaram = [...atuais].filter(([chave, g]) => enviados[chave] !== g.hash);
  const lidas = [...atuais.values()].reduce((s, g) => s + g.linhas.length, 0);
  if (!mudaram.length) return { lidas, enviadas: 0, resumo: `${rotulo}: ${lidas} linha(s), nada mudou` };

  const paraEnviar = mudaram.flatMap(([, g]) => g.linhas);
  log(`${rotulo}: ${lidas} linha(s) lidas, ${mudaram.length} grupo(s) novos/alterados (${paraEnviar.length} linha(s))`);
  if (SIMULAR) return { lidas, enviadas: paraEnviar.length, resumo: `${rotulo}: simulado, ${paraEnviar.length} linha(s) seriam enviadas` };

  // Faturas so sao carregadas quando ha linha que nao e de CT-e (documento 51...): a maioria das rodadas so tem CT-e.
  const temLinhaDeFatura = paraEnviar.some((r) => !textoCelula(r['Nº documento']).startsWith('51'));
  let stateAtual = { faturas: [], pagamentos: [] };
  if (temLinhaDeFatura) {
    log('carregando as faturas da Central para conciliar');
    stateAtual = await n.carregarPlataformaAuditoria();
  }
  const resultado = await n.importarRelatorioSap({ rows: paraEnviar, arquivo: `FBL1N robo ${rotulo} ${path.basename(arquivo)}`, stateAtual, usuario: USUARIO });
  if (!resultado) throw new Error('a importacao nao reconheceu o relatorio');
  const r = resultado.resumo;
  if (r.erroLancamentosCte) throw new Error(`partidas de CT-e nao gravadas: ${r.erroLancamentosCte}`);

  // So marca como enviado depois de gravar: se falhar, a proxima rodada manda de novo.
  mudaram.forEach(([chave, g]) => { enviados[chave] = g.hash; });
  gravarJson(ARQ_ENVIADOS, enviados);

  const partes = [
    `${rotulo}: ${lidas} linha(s), ${paraEnviar.length} nova(s)/alterada(s)`,
    `${r.lancamentosCte || 0} partida(s) de CT-e`,
    `${r.pagas || 0} fatura(s) paga(s)`,
    `${r.partidasLancadas || 0} partida(s) de fatura`,
    `${r.lancadasFinanceiro || 0} lancada(s) no financeiro`,
  ];
  if (r.paraVincular) partes.push(`${r.paraVincular} para vinculo manual`);
  if (r.lancamentosCteOutrosFornecedores) partes.push(`${r.lancamentosCteOutrosFornecedores} de outros fornecedores ignorada(s)`);
  if (r.linhasSemCnpj) partes.push(`ATENCAO: ${r.linhasSemCnpj} linha(s) sem CNPJ (contas ${r.contasSemCnpj.slice(0, 10).join(', ')})`);
  return { lidas, enviadas: paraEnviar.length, resumo: partes.join(' · ') };
}

// ---------------------------------------------------------------- rodada
async function rodarTarefa(modo) {
  if (fs.existsSync(ARQ_LOGIN_BLOQUEADO)) {
    throw new Error(`login do SAP bloqueado desde ${fs.readFileSync(ARQ_LOGIN_BLOQUEADO, 'utf8').trim()} — confira a senha e rode guardar-senha-sap.cmd`);
  }
  const sap = exportarDoSap(modo);
  if (sap.codigo === 4) return { lidas: 0, enviadas: 0, resumo: `${modo}: nenhuma partida no periodo` };
  if (sap.codigo === 2) {
    fs.writeFileSync(ARQ_LOGIN_BLOQUEADO, `${new Date().toLocaleString('pt-BR')} - ${sap.mensagem}`);
    throw new Error(`login do SAP falhou (${sap.mensagem}); o robo nao tenta de novo ate rodar guardar-senha-sap.cmd`);
  }
  if (sap.codigo !== 0) throw new Error(`SAP (codigo ${sap.codigo}): ${sap.mensagem}`);
  log(`${modo}: SAP ${sap.mensagem}`);
  const resultado = await processarPlanilha(sap.arquivo, modo);
  // Exportacoes com nome reserva (todas_2.xlsx, ou todas_085612.xlsx das versoes antigas): apaga as que ja estao livres.
  for (const f of fs.readdirSync(EXPORT_DIR)) {
    if (new RegExp(`^${modo.toLowerCase()}_(\\d{6}|2)\\.xlsx$`, 'i').test(f) && path.join(EXPORT_DIR, f) !== sap.arquivo) {
      try { fs.unlinkSync(path.join(EXPORT_DIR, f)); } catch { /* ainda aberta */ }
    }
  }
  return resultado;
}

async function main() {
  if (comando === 'arquivo') {
    const arq = args.filter((a) => !a.startsWith('--'))[1];
    if (!arq || !fs.existsSync(arq)) throw new Error('informe a planilha: node robo-partidas.mjs arquivo C:\\caminho\\export.xlsx');
    const r = await processarPlanilha(arq, 'MANUAL');
    log(r.resumo);
    await registrarRodada({ status: 'OK', resumo: r.resumo, linhas: r.lidas, arquivos: path.basename(arq) });
    return;
  }

  const estado = lerJson(ARQ_ESTADO, {});
  let tarefas;
  let compDevidas = [];
  if (comando === 'auto') {
    // Batida a cada chamada do Agendador (sobrescreve, nao enche o log): mostra que o agendamento esta vivo.
    const fora = !dentroDaJanela();
    fs.writeFileSync(path.join(ESTADO_DIR, 'ultima-chamada.txt'),
      `${new Date().toLocaleString('pt-BR')} - ${fora ? `fora da janela do config.json (dias ${JSON.stringify(CONFIG.janela?.dias || [1, 2, 3, 4, 5])}, ${CONFIG.janela?.inicio || '07:00'}-${CONFIG.janela?.fim || '20:00'}); nada a fazer` : 'dentro da janela; rodando'}\r\n`);
    if (fora) return;
    ({ tarefas, compDevidas } = tarefasDoAutomatico(estado));
  } else if (['aberto', 'comp', 'todas'].includes(comando)) {
    tarefas = [comando.toUpperCase()];
  } else if (comando === 'fila') {
    // So a fila de chaves: reprocessa, roda a "Todas" (traz a partida) e confere.
    tarefas = ['TODAS'];
  } else {
    throw new Error(`comando desconhecido: ${comando} (use auto, aberto, comp, todas, fila ou arquivo)`);
  }

  // Fila de chaves (XML enviado a Verum pela fatura): reprocessa antes da FBL1N. No automatico e no "fila".
  const comFila = comando === 'auto' || comando === 'fila';
  if (comFila && !fs.existsSync(ARQ_LOGIN_BLOQUEADO)) {
    try { await reprocessarFila(); } catch (e) { log(`ERRO FILA XML: ${e.message}`); }
  }

  for (const modo of tarefas) {
    const inicio = Date.now();
    try {
      const r = await rodarTarefa(modo);
      const seg = Math.round((Date.now() - inicio) / 1000);
      log(`${r.resumo} (${seg}s)`);
      await registrarRodada({ status: 'OK', resumo: r.resumo, linhas: r.lidas, arquivos: `FBL1N ${modo}` });
      const dia = iso(hoje());
      if (modo === 'ABERTO') estado.aberto = dia;
      // So o automatico marca o horario como feito (rodada forcada a mao nao conta).
      if (modo === 'COMP' && compDevidas.length) {
        estado.comp = { [dia]: [...new Set([...(estado.comp?.[dia] || []), ...compDevidas])] };
      }
      estado.ultimaRodada = { modo, quando: new Date().toISOString(), resumo: r.resumo };
      if (comFila && modo === 'TODAS') { try { await conferirFila(); } catch (e) { log(`ERRO FILA XML (conferencia): ${e.message}`); } }
      if (!SIMULAR) gravarJson(ARQ_ESTADO, estado);
    } catch (e) {
      log(`ERRO ${modo}: ${e.message}`);
      await registrarRodada({ status: 'ERRO', resumo: `${modo}: ${e.message}`, linhas: null, arquivos: `FBL1N ${modo}` });
      // Login ou SAP fora: as proximas tarefas desta rodada falhariam igual.
      if (/login|SAP Logon|Scripting|codigo 5/i.test(e.message)) break;
    }
  }
}

if (!pegarTrava()) {
  log('outra rodada ainda em andamento; esta foi pulada');
} else {
  main()
    .catch((e) => { log(`ERRO: ${e.message}`); process.exitCode = 1; })
    .finally(soltarTrava);
}
