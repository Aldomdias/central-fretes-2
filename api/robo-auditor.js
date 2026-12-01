/**
 * Robo Auditor (automatico, na nuvem).
 *
 * GET/POST /api/robo-auditor  — chamado pelo cron da Vercel TODA hora cheia (vercel.json). Quem decide se
 * roda naquela hora e a configuracao da tela (tabela auditor_robo_config: horarios, dias, limites).
 * ?agora=1 ignora o horario (teste manual); chamadas encadeadas tambem seguem direto.
 * Pega as transportadoras ativas na lista do robo (tela Automacao > Robo Auditor), acha as
 * faturas novas (entradas desde UM DIA ANTES da inclusao da transportadora na lista, ainda em auditoria,
 * nunca processadas),
 * calcula os CT-es, apura desconto/entrega e REGISTRA a decisao em auditor_robo_execucoes.
 *
 * E-mail ao transportador/financeiro ainda NAO e enviado (modo sombra). A unica acao real:
 * fatura correta (sem desconto, tudo entregue) vai para a APROVACAO DA GESTAO, marcada "via robo".
 * Nao aceita parametros do cliente; tudo vem do banco. Variaveis no Vercel:
 * SUPABASE_URL (ou VITE_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY e, opcional, CRON_SECRET.
 */
import { createClient } from '@supabase/supabase-js';

// Limites de tempo (plano Pro: maxDuration 300 s). Em teste local da para reduzir por variavel de ambiente.
const ORCAMENTO_MS = Number(process.env.ROBO_ORCAMENTO_MS) || 230000; // nao comeca fatura nova depois disso
const LIMITE_MS = Number(process.env.ROBO_LIMITE_MS) || 280000; // abandona a fatura em andamento (o trabalho ja gravado fica)
const BLOCO_CTES = 10; // CT-es por bloco de calculo (cada bloco e gravado)
const LIMITE_BLOCO_MS = Number(process.env.ROBO_LIMITE_BLOCO_MS) || 75000; // bloco que passa disso e abandonado
const MAX_ENCADEAMENTO = 40; // chamadas seguidas (cada uma continua de onde a outra parou)
const MAX_FATURAS = 60;
const MAX_REAVALIAR = 15;
// Mesma regra de src/utils/nfseFatura.js (ehLinhaNfse): sem chave de 44 digitos e serie de NFS-e (SPN, CWN... ou OS).
const ehLinhaNfse = (item = {}) => {
  if (String(item.chave_cte || '').replace(/\D/g, '').length === 44) return false;
  const serie = String(item.serie_cte || '').trim().toUpperCase();
  return /^[A-Z]{2}N$/.test(serie) || serie === 'OS';
};
const MAX_NFSE_LIBERAR = 40;

// Faturas so de NFS-e em auditoria, de QUALQUER transportadora (nao so as ativas no robo): quando as notas lancadas
// (MIRO) somam o valor da fatura, libera para pagamento. O lancamento faz o papel do calculo. Devolve as liberadas.
async function liberarNfseFechadas(core, db, porId, inicio) {
  const { data: linhas, error } = await core.buscarTodasPaginas((de, ate) => db.from('fatura_detalhes')
    .select('fatura_id,serie_cte,chave_cte,faturas!inner(status)')
    .eq('excluido_da_versao', false).in('faturas.status', core.STATUS_ROBO_AUDITA)
    .or('serie_cte.ilike.__n,serie_cte.ilike.os').order('fatura_id').range(de, ate));
  if (error) throw new Error(`NFS-e em auditoria: ${error.message}`);
  const ids = [...new Set((linhas || []).filter(ehLinhaNfse).map((l) => String(l.fatura_id)))].filter((id) => porId.has(id));
  const liberadas = [];
  for (let i = 0; i < ids.length && liberadas.length < MAX_NFSE_LIBERAR; i += 100) {
    if (Date.now() - inicio > ORCAMENTO_MS / 4) break;
    const lote = ids.slice(i, i + 100);
    // eslint-disable-next-line no-await-in-loop
    const { data: dets, error: erroDets } = await db.from('fatura_detalhes').select('fatura_id,serie_cte,chave_cte')
      .eq('excluido_da_versao', false).in('fatura_id', lote).limit(20000);
    if (erroDets) throw new Error(`Documentos das faturas de NFS-e: ${erroDets.message}`);
    const porFatura = new Map();
    (dets || []).forEach((d) => porFatura.set(String(d.fatura_id), [...(porFatura.get(String(d.fatura_id)) || []), d]));
    for (const id of lote) {
      const docs = porFatura.get(id) || [];
      if (!docs.length || !docs.every(ehLinhaNfse)) continue; // fatura mista (CT-e + NFS-e) segue o fluxo normal
      const f = porId.get(id);
      // eslint-disable-next-line no-await-in-loop
      const conf = await core.conferirNfseLancadaRobo(db, f, docs.length);
      if (!conf.fechou) continue;
      // eslint-disable-next-line no-await-in-loop
      const r = await core.liberarFaturaNfseRobo(db, f, conf, { usuario: 'Robo (automatico)', origem: 'automatico - NFS-e lancada' });
      if (r.liberada) liberadas.push({ f, conf });
      if (liberadas.length >= MAX_NFSE_LIBERAR) break;
    }
  }
  return liberadas;
}

const norm = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');

export const config = { maxDuration: 300 };

export default async function handler(req, res) {
  const segredo = process.env.CRON_SECRET;
  if (segredo && req.headers.authorization !== `Bearer ${segredo}`) {
    return res.status(401).json({ error: 'Nao autorizado.' });
  }
  const inicio = Date.now();
  let nucleoComCache = null;
  let rodadaId = null; // linha do historico desta chamada (gravada ao comecar = "em andamento")
  let dbHistorico = null;
  try {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !chave) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY nao configuradas.');
    const db = createClient(url, chave, { auth: { persistSession: false } });

    // Configuracao editavel na tela (Automacao > Robo Auditor). Sem a tabela, vale o padrao.
    let cfgRow = null;
    try { ({ data: cfgRow } = await db.from('auditor_robo_config').select('*').eq('id', 1).maybeSingle()); } catch { cfgRow = null; }
    const cfgRobo = {
      ativo: true, horas: [6, 12, 19], dias_semana: [0, 1, 2, 3, 4, 5, 6], calcular_nuvem: true,
      max_faturas: MAX_FATURAS, bloco_ctes: BLOCO_CTES, limite_bloco_seg: Math.round(LIMITE_BLOCO_MS / 1000),
      ...(cfgRow || {}),
    };
    const encadeada = Number(req.headers['x-robo-encadeamento'] || 0) > 0;
    const cadeiaId = String(req.headers['x-robo-cadeia'] || '') || globalThis.crypto.randomUUID();
    const manual = /[?&]agora=1\b/.test(String(req.url || ''));
    const forcar = encadeada || manual;
    let origemChamada = encadeada ? 'encadeada' : (manual ? 'manual' : 'cron');
    if (!forcar) {
      const brasilia = new Date(Date.now() - 3 * 3600000); // UTC-3
      const hora = brasilia.getUTCHours();
      const dia = brasilia.getUTCDay();
      if (!cfgRobo.ativo) return res.status(200).json({ ok: true, pulou: true, motivo: 'Robo desligado na configuracao.' });
      if (!(cfgRobo.horas || []).includes(hora)) {
        // Fora do horario: so roda se a ultima rodada deixou FATURA NOVA sem analisar — o cron de toda hora
        // continua o trabalho mesmo se o encadeamento falhar. Entre 6h e 22h, nos dias configurados.
        // (Reavaliacoes nao contam: sempre ha faturas em revisao e o robo rodaria o dia todo.)
        let ultima = null;
        try { ({ data: ultima } = await db.from('auditor_robo_rodadas').select('novas_encontradas,analisadas').order('iniciado_em', { ascending: false }).limit(1).maybeSingle()); } catch { ultima = null; }
        const sobrou = Number(ultima?.novas_encontradas || 0) > Number(ultima?.analisadas || 0);
        if (!(sobrou && hora >= 6 && hora <= 22)) return res.status(200).json({ ok: true, pulou: true, motivo: `Fora do horario configurado (agora ${hora}h; horarios: ${(cfgRobo.horas || []).join(', ')}h).` });
        origemChamada = 'continuacao_hora';
      }
      if (!(cfgRobo.dias_semana || []).includes(dia)) return res.status(200).json({ ok: true, pulou: true, motivo: 'Dia da semana nao configurado.' });
    }

    // O nucleo (bundle do app) le a conexao de process.env: define antes de importar.
    process.env.SUPABASE_URL = url;
    process.env.SUPABASE_ANON_KEY = chave;
    const core = await import('./_robo-core.mjs');
    core.iniciarCacheCalculoRobo(540000); // tabelas de frete das transportadoras ficam em memoria durante esta execucao
    nucleoComCache = core;

    const { data: lista, error: erroLista } = await db.from('auditor_robo_transportadoras').select('*').eq('ativo', true);
    if (erroLista) throw new Error(`Lista do robo: ${erroLista.message}`);
    const ativas = new Map((lista || []).map((r) => [norm(r.transportadora), r]));
    if (!ativas.size) return res.status(200).json({ ok: true, analisadas: 0, motivo: 'Nenhuma transportadora ativa na lista.' });

    // Paginado: o Supabase devolve no maximo 1000 linhas por consulta (antes so via as 1000 faturas mais novas e,
    // passando de 1000 analises, esqueceria o que ja analisou).
    const { data: faturas, error: erroFat } = await core.buscarTodasPaginas((de, ate) => db.from('faturas').select('*')
      .in('status', core.STATUS_ROBO_AUDITA).order('created_at', { ascending: false }).order('id').range(de, ate));
    if (erroFat) throw new Error(`Faturas: ${erroFat.message}`);
    const { data: feitas, error: erroFeitas } = await core.buscarTodasPaginas((de, ate) => db.from('auditor_robo_execucoes').select('*')
      .order('fatura_id').range(de, ate));
    if (erroFeitas) throw new Error(`Execucoes: ${erroFeitas.message}`);
    const jaFeitas = new Set((feitas || []).map((e) => String(e.fatura_id)));
    const porId = new Map((faturas || []).map((f) => [String(f.id), f]));

    // Rodizio: fatura que nas ultimas 24h comecou e NAO terminou dentro da chamada vai para o fim da fila (quanto
    // mais tentativas, mais para o fim). Antes a mais antiga era sempre a primeira: se ela nao cabia no tempo, o
    // robo passava o dia inteiro nela com 0 analisadas (FL Brasil 2518411, 23-25/11/2026).
    const tentativas = new Map();
    try {
      const { data: recentes } = await db.from('auditor_robo_rodadas').select('faturas')
        .gte('iniciado_em', new Date(Date.now() - 24 * 3600000).toISOString()).order('iniciado_em', { ascending: false }).limit(200);
      (recentes || []).forEach((r) => (Array.isArray(r.faturas) ? r.faturas : []).forEach((x) => {
        if (x?.tipo === 'nao_concluiu' && x.fatura_id) tentativas.set(String(x.fatura_id), (tentativas.get(String(x.fatura_id)) || 0) + 1);
      }));
    } catch { /* sem historico: ordem por data */ }
    // Antes da fila normal: NFS-e lancada que fecha com a fatura e liberada direto (falha aqui nao para o robo).
    let nfseLiberadas = [];
    let erroNfse = '';
    try { nfseLiberadas = await liberarNfseFechadas(core, db, porId, inicio); } catch (e) { erroNfse = `Liberacao de NFS-e: ${e.message || e}`; }
    const idsNfseLiberadas = new Set(nfseLiberadas.map(({ f }) => String(f.id)));
    const novas = (faturas || [])
      .filter((f) => !idsNfseLiberadas.has(String(f.id)))
      .filter((f) => ativas.has(norm(f.transportadora)))
      .filter((f) => core.dataEntradaFatura(f) >= core.dataInicioRobo(ativas.get(norm(f.transportadora))))
      .filter((f) => !jaFeitas.has(String(f.id)))
      // Mais antigas primeiro (o que ficou para depois e o proximo da fila, nunca esquecido), menos as que
      // emperraram recentemente, que vao para o fim.
      .sort((a, b) => ((tentativas.get(String(a.id)) || 0) - (tentativas.get(String(b.id)) || 0))
        || String(a.created_at || '').localeCompare(String(b.created_at || '')));
    // Casos em revisao (ou laudo ainda sem OK): o robo reavalia a cada ciclo; se ficaram corretos
    // (calculo concluido, entrega comprovada) vao sozinhos para a gestao. Os mais antigos primeiro.
    const reavaliar = (feitas || [])
      .filter((e) => !e.acao_executada && [core.DECISAO.REVISAO_AUDITOR, core.DECISAO.ENVIAR_LAUDO].includes(e.decisao))
      .filter((e) => porId.has(String(e.fatura_id)) && !idsNfseLiberadas.has(String(e.fatura_id)) && ativas.has(norm(porId.get(String(e.fatura_id)).transportadora)))
      // Laudo ja lancado no ERP / pago por fora: nao reavalia (aparece em "Tratadas fora do robo").
      .filter((e) => !core.laudoResolvidoFora(e, porId.get(String(e.fatura_id))))
      .sort((a, b) => String(a.reavaliado_em || a.executado_em).localeCompare(String(b.reavaliado_em || b.executado_em)))
      .slice(0, MAX_REAVALIAR);

    // Historico: registra a chamada JA NO INICIO (finalizado_em vazio = em andamento) para a tela mostrar
    // que o servidor esta trabalhando; no fim a mesma linha e atualizada com o resultado.
    dbHistorico = db;
    try {
      const { data: linhaRodada } = await db.from('auditor_robo_rodadas').insert({
        cadeia_id: cadeiaId, origem: origemChamada, iniciado_em: new Date(inicio).toISOString(), calcular_nuvem: cfgRobo.calcular_nuvem !== false,
        novas_encontradas: novas.length, restantes: novas.length + reavaliar.length, executado_por: 'Robo (nuvem)',
      }).select('id').single();
      rodadaId = linhaRodada?.id || null;
    } catch { rodadaId = null; }

    const emailsAuditores = await core.carregarEmailsAuditores(db);
    let analisadas = 0;
    let reavaliadas = 0;
    let enviadasGestao = 0;
    let estourouTempo = false;
    let progressou = false;
    let emperrada = false; // uma fatura nova nao coube no tempo (a proxima chamada pula para as outras)
    const erros = erroNfse ? [erroNfse] : [];
    const resumoFaturas = nfseLiberadas.map(({ f, conf }) => ({
      numero: f.numero_fatura, transportadora: f.transportadora, tipo: 'nfse_liberada',
      decisao: 'NFSE_LANCADA', enviada: true, valor_descontar: 0, motivo: String(conf.texto || '').slice(0, 220),
    })); // para o historico de execucoes
    let laudos = 0;
    let revisar = 0;
    const fila = [
      ...novas.slice(0, Number(cfgRobo.max_faturas) || MAX_FATURAS).map((f) => ({ f, anterior: null })),
      ...reavaliar.map((e) => ({ f: porId.get(String(e.fatura_id)), anterior: e })),
    ];
    for (const { f, anterior } of fila) {
      if (Date.now() - inicio > ORCAMENTO_MS) break;
      try {
        const restante = LIMITE_MS - (Date.now() - inicio);
        const limite = new Promise((_, rej) => { setTimeout(() => rej(new Error('__tempo__')), restante); });
        const registro = await Promise.race([
          core.analisarFaturaRobo(db, f, {
            cfg: ativas.get(norm(f.transportadora)), emailsAuditores, usuario: 'Robo (automatico)', origem: 'automatico', anterior,
            prazoFinal: inicio + LIMITE_MS - 8000, calcular: cfgRobo.calcular_nuvem !== false,
            bloco: Number(cfgRobo.bloco_ctes) || BLOCO_CTES,
            limiteBlocoMs: (Number(cfgRobo.limite_bloco_seg) || 75) * 1000,
          }),
          limite,
        ]);
        const { error } = await core.upsertExecucoesRobo(db, registro);
        if (error) throw new Error(error.message);
        if (anterior) reavaliadas += 1; else analisadas += 1;
        if (registro.acao_executada) enviadasGestao += 1;
        if (registro.decisao === core.DECISAO.ENVIAR_LAUDO) laudos += 1;
        if (registro.decisao === core.DECISAO.REVISAO_AUDITOR) revisar += 1;
        resumoFaturas.push({
          numero: f.numero_fatura, transportadora: f.transportadora, tipo: anterior ? 'reavaliada' : 'nova',
          decisao: registro.decisao, enviada: Boolean(registro.acao_executada), valor_descontar: registro.valor_descontar || 0,
          motivo: String(registro.motivo || '').slice(0, 220),
        });
      } catch (e) {
        if (e.message === '__tempo__' || e.message === '__parcial__') {
          estourouTempo = true;
          if (e.message === '__parcial__') progressou = true;
          // Registra qual fatura nao coube no tempo: a tela mostra e a proxima chamada a manda para o fim da fila.
          if (!anterior) {
            emperrada = true;
            resumoFaturas.push({
              fatura_id: f.id, numero: f.numero_fatura, transportadora: f.transportadora, tipo: 'nao_concluiu',
              decisao: 'NAO_CONCLUIU', enviada: false, valor_descontar: 0,
              motivo: e.message === '__parcial__' ? 'Calculo parcial (o que ja calculou ficou gravado); continua depois, no fim da fila.' : 'Nao concluiu no tempo da chamada; vai para o fim da fila.',
            });
            erros.push(`${f.numero_fatura} (${f.transportadora}): nao concluiu no tempo; vai para o fim da fila.`);
          }
          break;
        }
        erros.push(`${f.numero_fatura}: ${e.message || e}`);
      }
    }
    const restantes = Math.max(novas.length - analisadas, 0) + Math.max(reavaliar.length - reavaliadas, 0);
    // Plano sem cron frequente: quando sobra trabalho, esta chamada aciona a seguinte (limitada),
    // para o robo terminar tudo sem depender de abrir a tela.
    let encadeou = false;
    const profundidade = Number(req.headers['x-robo-encadeamento'] || 0);
    // So encadeia por FATURA NOVA pendente (reavaliacoes ficam para a proxima rodada agendada, senao a cadeia
    // reavaliaria as mesmas faturas em revisao ate o limite).
    const novasRestantes = Math.max(novas.length - analisadas, 0);
    // Fatura emperrada tambem encadeia (se houver outras na fila): a proxima chamada a manda para o fim e segue
    // com as demais. Limitado por MAX_ENCADEAMENTO.
    const pulaEmperrada = emperrada && novas.length - analisadas > 1;
    if (novasRestantes > 0 && (analisadas > 0 || progressou || pulaEmperrada || profundidade === 0) && profundidade < MAX_ENCADEAMENTO) {
      try {
        // Endereco de producao fixo: o host da chamada do cron pode ser a URL do deploy (protegida), e ai a
        // continuacao era recusada sem aparecer no historico. Recusa rapida (401/403/500) vai para os erros.
        const base = String(process.env.ROBO_URL_BASE || process.env.VITE_APP_URL || 'https://central-fretes-2.vercel.app').replace(/\/$/, '');
        const cab = { 'x-robo-encadeamento': String(profundidade + 1), 'x-robo-cadeia': cadeiaId };
        if (segredo) cab.authorization = `Bearer ${segredo}`;
        const resp = await fetch(`${base}/api/robo-auditor`, { headers: cab, signal: AbortSignal.timeout(4000) }).catch(() => null);
        if (resp && !resp.ok) erros.push(`Continuacao recusada (HTTP ${resp.status} em ${base}).`);
        else encadeou = true;
      } catch { /* o proximo disparo diario continua */ }
    }
    // Historico da execucao (silencioso: sem a tabela, so nao registra)
    try {
      const final = {
        cadeia_id: cadeiaId, origem: origemChamada, iniciado_em: new Date(inicio).toISOString(), finalizado_em: new Date().toISOString(),
        duracao_ms: Date.now() - inicio, calcular_nuvem: cfgRobo.calcular_nuvem !== false,
        novas_encontradas: novas.length, analisadas, reavaliadas, enviadas_gestao: enviadasGestao, laudos, revisar,
        restantes, estourou_tempo: estourouTempo, erros: erros.slice(0, 50), faturas: resumoFaturas, executado_por: 'Robo (nuvem)',
      };
      if (rodadaId) await db.from('auditor_robo_rodadas').update(final).eq('id', rodadaId);
      else await db.from('auditor_robo_rodadas').insert(final);
      rodadaId = null;
    } catch { /* sem historico */ }
    return res.status(200).json({
      ok: true, analisadas, reavaliadas, enviadasGestao, restantes, encadeou, estourouTempo, erros, ms: Date.now() - inicio,
    });
  } catch (e) {
    // Fecha a linha "em andamento" com o erro, para a tela nao ficar mostrando trabalho que parou.
    if (rodadaId && dbHistorico) {
      try {
        await dbHistorico.from('auditor_robo_rodadas').update({ finalizado_em: new Date().toISOString(), duracao_ms: Date.now() - inicio, erros: [String(e.message || e).slice(0, 300)] }).eq('id', rodadaId);
      } catch { /* sem historico */ }
    }
    return res.status(500).json({ error: e.message || String(e) });
  } finally {
    try { nucleoComCache?.encerrarCacheCalculoRobo?.(); } catch { /* sem cache aberto */ }
  }
}
