// Conferencia diaria "faturas do e-mail x AMD" (tarefa fixa da IA). Guia: docs/ia-perguntas-atendimento.md
//
//   node scripts/conferencia-faturas-email.mjs janela
//        -> mostra a janela de datas a conferir hoje e as caixas de e-mail
//   node scripts/conferencia-faturas-email.mjs gravar <arquivo.csv|xlsx|json> [--pergunta N] [--inicio AAAA-MM-DD --fim AAAA-MM-DD]
//        -> confere cada fatura do arquivo com a AMD, grava no painel, reconfere as pendentes antigas e gera
//           _saida/conferencia-faturas/<data>/ (relatorio.xlsx + resposta.md prontos para responder a pergunta)
//   node scripts/conferencia-faturas-email.mjs reconferir
//        -> so reconfere as pendentes (faturas que podem ter sido importadas depois)
//
// Colunas do arquivo (nomes flexiveis): recebido_em, caixa (FATURAS/EDI), tipo (FATURA/DOCCOB/BOLETO), remetente, assunto,
// transportadora, cnpj, numero_fatura, valor, vencimento, observacao.
import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { chaveConferencia, conferirLinhas, hojeBrasilia, janelaConferencia, normalizarLinhaEmail, reconferirPendentes, STATUS_CONFERENCIA } from '../src/utils/conferenciaFaturasEmail.js';

function lerEnv(nome) {
  if (process.env[nome]) return process.env[nome];
  for (const arq of ['.env', '.env.local']) {
    if (!fs.existsSync(arq)) continue;
    const linha = fs.readFileSync(arq, 'utf8').split(/\r?\n/).find((l) => l.trim().startsWith(`${nome}=`));
    if (linha) return linha.split('=').slice(1).join('=').trim().replace(/^["']|["']$/g, '');
  }
  return '';
}
const db = createClient(lerEnv('VITE_SUPABASE_URL') || lerEnv('SUPABASE_URL'), lerEnv('SUPABASE_SERVICE_ROLE_KEY') || lerEnv('VITE_SUPABASE_ANON_KEY'), { auth: { persistSession: false } });

const [, , comando, ...resto] = process.argv;
const op = { _: [] };
for (let i = 0; i < resto.length; i += 1) {
  if (resto[i].startsWith('--')) { op[resto[i].slice(2)] = resto[i + 1]; i += 1; } else op._.push(resto[i]);
}
const reais = (v) => (v == null ? '-' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const dataBr = (v) => (v ? String(v).slice(0, 10).split('-').reverse().join('/') : '-');
const TAREFA = 'CONFERENCIA_FATURAS_EMAIL';

async function tarefa() {
  const { data } = await db.from('ia_tarefas_fixas').select('*').eq('id', TAREFA).maybeSingle();
  return data || { config: { caixas: ['fatura@corpcantuinc.onmicrosoft.com', 'edi@verumoms.com.br'], defasagem_dias: 2 } };
}

async function janelaHoje() {
  const t = await tarefa();
  const { data: ultima } = await db.from('conferencia_faturas_rodadas').select('janela_fim').order('executado_em', { ascending: false }).limit(1).maybeSingle();
  return { ...janelaConferencia(hojeBrasilia(), ultima?.janela_fim || null, t.config?.defasagem_dias || 2), caixas: t.config?.caixas || [] };
}

function lerArquivo(arquivo) {
  if (!arquivo || !fs.existsSync(arquivo)) throw new Error(`Arquivo nao encontrado: ${arquivo}`);
  if (/\.json$/i.test(arquivo)) {
    const j = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    return Array.isArray(j) ? j : (j.faturas || j.linhas || []);
  }
  const wb = XLSX.read(fs.readFileSync(arquivo), { type: 'buffer', raw: false });
  return wb.SheetNames.flatMap((aba) => XLSX.utils.sheet_to_json(wb.Sheets[aba], { defval: '', raw: false }));
}

async function gravar() {
  const brutas = lerArquivo(op._[0]);
  const linhas = brutas.map(normalizarLinhaEmail).filter((l) => l.numero_fatura);
  if (!linhas.length) throw new Error('Nenhuma linha com numero de fatura no arquivo.');
  // Mesma fatura em varios e-mails (reenvio, fatura + DOCCOB): fica a primeira recepcao, tipos juntos.
  const unicas = new Map();
  for (const l of conferenciaChaves(linhas)) {
    const atual = unicas.get(l.chave);
    if (!atual) { unicas.set(l.chave, l); continue; }
    if (l.recebido_em && (!atual.recebido_em || l.recebido_em < atual.recebido_em)) { atual.recebido_em = l.recebido_em; atual.remetente = l.remetente; atual.assunto = l.assunto; }
    const tipos = new Set(`${atual.tipo},${l.tipo}`.split(',').filter(Boolean));
    atual.tipo = [...tipos].join(',');
    const caixas = new Set(`${atual.caixa || ''},${l.caixa || ''}`.split(',').filter(Boolean));
    atual.caixa = [...caixas].join(',');
    ['valor', 'vencimento', 'cnpj', 'cnpj_raiz', 'transportadora_email'].forEach((k) => { if (atual[k] == null && l[k] != null) atual[k] = l[k]; });
  }
  const conferidas = await conferirLinhas(db, [...unicas.values()]);
  const janela = op.inicio && op.fim ? { inicio: op.inicio, fim: op.fim } : await janelaHoje();

  const { data: rodada, error: eRod } = await db.from('conferencia_faturas_rodadas').insert({
    janela_inicio: janela.inicio, janela_fim: janela.fim, pergunta_numero: op.pergunta ? Number(op.pergunta) : null,
    caixas: (janela.caixas || []).join(', ') || null,
    total: conferidas.length,
    integradas: conferidas.filter((c) => c.status === 'INTEGRADA').length,
    nao_integradas: conferidas.filter((c) => c.status === 'NAO_INTEGRADA').length,
    divergentes: conferidas.filter((c) => c.status === 'VALOR_DIVERGENTE').length,
    executado_por: 'IA (Claude)',
  }).select('id').single();
  if (eRod) throw new Error(`Rodada: ${eRod.message} (aplicar a migration 20261202_003_conferencia_faturas_email.sql)`);

  // Grava sem desfazer o tratamento do auditor (status IGNORADA e observacao ficam).
  const chaves = conferidas.map((c) => c.chave);
  const existentes = new Map();
  for (let i = 0; i < chaves.length; i += 200) {
    // eslint-disable-next-line no-await-in-loop
    const { data } = await db.from('conferencia_faturas_email').select('chave,status,observacao').in('chave', chaves.slice(i, i + 200));
    (data || []).forEach((d) => existentes.set(d.chave, d));
  }
  const registros = conferidas.map((c) => {
    const ant = existentes.get(c.chave);
    const { observacao, ...resto2 } = c;
    return {
      ...resto2,
      rodada_id: rodada.id,
      status: ant?.status === 'IGNORADA' && c.status !== 'INTEGRADA' ? 'IGNORADA' : c.status,
      observacao: observacao || ant?.observacao || null,
    };
  });
  for (let i = 0; i < registros.length; i += 200) {
    // eslint-disable-next-line no-await-in-loop
    const { error } = await db.from('conferencia_faturas_email').upsert(registros.slice(i, i + 200), { onConflict: 'chave' });
    if (error) throw new Error(`Gravacao: ${error.message}`);
  }
  const rec = await reconferirPendentes(db);

  // Relatorio: pendentes atuais (inclui dias anteriores) por auditor.
  const { data: pendentes } = await db.from('conferencia_faturas_email').select('*').in('status', ['NAO_INTEGRADA', 'VALOR_DIVERGENTE']).order('recebido_em');
  const porAuditor = new Map();
  (pendentes || []).forEach((p) => { const k = p.auditor_nome || 'Sem auditor na carteira'; porAuditor.set(k, [...(porAuditor.get(k) || []), p]); });
  const linhaTxt = (p) => `- ${p.transportadora_amd || p.transportadora_email || '-'} · fatura ${p.numero_fatura} · ${reais(p.valor)} · venc. ${dataBr(p.vencimento)} · recebida ${dataBr(p.recebido_em)} (${p.caixa || '-'}${p.tipo ? `, ${p.tipo}` : ''})${p.status === 'VALOR_DIVERGENTE' ? ` · na AMD: ${reais(p.valor_amd)}` : ''}`;
  const resumoNovas = registros.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] || 0) + 1 }), {});
  const texto = [
    `Conferência faturas do e-mail x AMD — janela ${dataBr(janela.inicio)} a ${dataBr(janela.fim)}${janela.caixas?.length ? ` (caixas: ${janela.caixas.join(', ')})` : ''}.`,
    `- Faturas encontradas nos e-mails: ${registros.length} · integradas: ${resumoNovas.INTEGRADA || 0} · NÃO integradas: ${resumoNovas.NAO_INTEGRADA || 0} · valor diferente: ${resumoNovas.VALOR_DIVERGENTE || 0}${resumoNovas.IGNORADA ? ` · já tratadas: ${resumoNovas.IGNORADA}` : ''}.`,
    rec.integradas ? `- ${rec.integradas} pendência(s) de dias anteriores já entraram na AMD.` : '',
    `- Pendentes no total (incluindo dias anteriores): ${(pendentes || []).length}.`,
    '',
    ...[...porAuditor.entries()].flatMap(([aud, lista]) => [`**${aud}** (${lista.length})`, ...lista.map(linhaTxt), '']),
    'Painel com o detalhe e para marcar o que já foi tratado: Automação → Robôs → Faturas do e-mail x AMD.',
  ].filter((x) => x !== '').join('\n');

  const pasta = path.join('_saida', 'conferencia-faturas', hojeBrasilia());
  fs.mkdirSync(pasta, { recursive: true });
  const wb = XLSX.utils.book_new();
  const resumo = [...porAuditor.entries()].map(([aud, lista]) => ({ Auditor: aud, Pendentes: lista.length, 'Valor (R$)': lista.reduce((t, p) => t + Number(p.valor || 0), 0) }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(resumo.length ? resumo : [{ Auditor: '(nenhuma pendência)' }]), 'Resumo por auditor');
  const planilha = (lista) => lista.map((p) => ({
    Status: STATUS_CONFERENCIA[p.status]?.label || p.status, Auditor: p.auditor_nome || '', Transportadora: p.transportadora_amd || p.transportadora_email || '', CNPJ: p.cnpj || '',
    Fatura: p.numero_fatura, Valor: p.valor, Vencimento: dataBr(p.vencimento), 'Recebida em': dataBr(p.recebido_em), Caixa: p.caixa || '', Tipo: p.tipo || '',
    Remetente: p.remetente || '', Assunto: p.assunto || '', 'Valor na AMD': p.valor_amd ?? '', Observacao: p.observacao || '',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(planilha(pendentes || [])), 'Pendentes');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(planilha(registros)), 'Desta rodada');
  const arqXlsx = path.join(pasta, `conferencia-faturas-email-${hojeBrasilia()}.xlsx`);
  XLSX.writeFile(wb, arqXlsx);
  const arqMd = path.join(pasta, 'resposta.md');
  fs.writeFileSync(arqMd, texto);
  await db.from('conferencia_faturas_rodadas').update({ resumo: texto.slice(0, 8000) }).eq('id', rodada.id);

  console.log(texto);
  console.log(`\nRelatorio: ${path.resolve(arqXlsx)}\nResposta:  ${path.resolve(arqMd)}`);
  if (op.pergunta) console.log(`\nPara responder: node scripts/ia-perguntas-atender.mjs responder ${op.pergunta} --texto-arquivo "${arqMd}" --anexo "${arqXlsx}" --tipo TAREFA`);
}

function conferenciaChaves(linhas) {
  return linhas.map((l) => ({ ...l, chave: chaveConferencia(l) }));
}

try {
  if (comando === 'janela') {
    const j = await janelaHoje();
    console.log(`Janela de hoje: e-mails recebidos de ${dataBr(j.inicio)} a ${dataBr(j.fim)} (00:00 a 23:59, horário de Brasília).`);
    console.log(`Caixas: ${(j.caixas || []).join(', ') || '(configurar no painel)'}`);
  } else if (comando === 'gravar') await gravar();
  else if (comando === 'reconferir') console.log(await reconferirPendentes(db));
  else console.log('Uso: janela | gravar <arquivo.csv|xlsx|json> [--pergunta N] | reconferir');
} catch (e) {
  console.error(`Erro: ${e.message}`);
  process.exit(1);
}
