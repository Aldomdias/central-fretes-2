// Cron: puxa as NFs entregues da API do Transporte (nfs-entregues) e grava em nfs_entregues_transporte pela chave
// da NF, sem duplicar. Pede desde = 7 dias atras (a entrega pode ser lancada na base com dias de atraso) e percorre
// todas as paginas. ?desde=AAAA-MM-DD (ou ?dias=75) para carga inicial / reprocesso.
// Env: NFS_ENTREGUES_API_KEY (obrigatoria), NFS_ENTREGUES_URL (opcional), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
import { createClient } from '@supabase/supabase-js';

const URL_PADRAO = 'https://ofujblhorxqtbkpwirvm.supabase.co/functions/v1/nfs-entregues';
const LIMITE = 5000;
const DIAS_PADRAO = 7;
const MAX_PAGINAS = 200;

const soDigitos = (v) => String(v || '').replace(/\D/g, '');
const dataOk = (v) => (/^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : null);
const inteiro = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Math.round(Number(v)));
const texto = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim());

function diasAtras(n) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

function mapear(l, meta, agora) {
  const chave = soDigitos(l.chave_nf);
  if (chave.length !== 44) return null;
  return {
    chave_nf: chave,
    pedido: texto(l.pedido),
    nf: texto(l.nf),
    transportadora: texto(l.transportadora),
    cd_origem: texto(l.cd_origem),
    cidade_origem: texto(l.cidade_origem),
    cidade_destino: texto(l.cidade_destino),
    uf_destino: texto(l.uf_destino),
    data_faturamento: dataOk(l.data_faturamento),
    prazo_cliente: dataOk(l.prazo_cliente),
    data_entrega: dataOk(l.data_entrega),
    situacao_prazo: texto(l.situacao_prazo),
    dias_diferenca: inteiro(l.dias_diferenca),
    ultima_ocorrencia: texto(l.ultima_ocorrencia),
    data_ultima_ocorrencia: dataOk(l.data_ultima_ocorrencia),
    base_publicada: dataOk(meta.base_publicada),
    publicada_em: texto(meta.publicada_em),
    sincronizado_em: agora,
  };
}

async function buscarPagina(url, apiKey, desde, pagina) {
  const qs = new URLSearchParams({ desde, pagina: String(pagina), limite: String(LIMITE) });
  const resp = await fetch(`${url}?${qs}`, { headers: { 'x-api-key': apiKey, accept: 'application/json' } });
  const corpo = await resp.text();
  let json;
  try { json = JSON.parse(corpo); } catch { json = null; }
  if (!resp.ok) throw new Error(`API nfs-entregues ${resp.status}: ${json?.erro || json?.error || corpo.slice(0, 200)}`);
  if (!json || !Array.isArray(json.dados)) throw new Error('API nfs-entregues: resposta sem "dados".');
  return json;
}

export default async function handler(req, res) {
  const segredo = process.env.CRON_SECRET;
  if (segredo && req.headers.authorization !== `Bearer ${segredo}`) return res.status(401).json({ error: 'Nao autorizado.' });

  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const apiKey = process.env.NFS_ENTREGUES_API_KEY;
  const apiUrl = process.env.NFS_ENTREGUES_URL || URL_PADRAO;
  if (!url || !chave) return res.status(500).json({ error: 'SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY nao configuradas.' });
  if (!apiKey) return res.status(500).json({ error: 'NFS_ENTREGUES_API_KEY nao configurada.' });

  const db = createClient(url, chave, { auth: { persistSession: false } });
  const dias = Math.min(Math.max(inteiro(req.query?.dias) || DIAS_PADRAO, 1), 120);
  const desde = dataOk(req.query?.desde) || diasAtras(dias);
  const agora = new Date().toISOString();

  const { data: log } = await db.from('nfs_entregues_sync_log').insert({ desde }).select('id').single();
  const fecharLog = (campos) => (log?.id ? db.from('nfs_entregues_sync_log').update({ finalizado_em: new Date().toISOString(), ...campos }).eq('id', log.id) : null);

  let recebidas = 0;
  let gravadas = 0;
  let pagina = 1;
  let meta = {};
  try {
    for (; pagina <= MAX_PAGINAS; pagina += 1) {
      const json = await buscarPagina(apiUrl, apiKey, desde, pagina);
      meta = json;
      recebidas += json.dados.length;
      // Uma linha por chave: se vier repetida na mesma pagina, fica a ultima.
      const porChave = new Map();
      json.dados.forEach((l) => { const r = mapear(l, json, agora); if (r) porChave.set(r.chave_nf, r); });
      const linhas = [...porChave.values()];
      for (let i = 0; i < linhas.length; i += 1000) {
        const { error } = await db.from('nfs_entregues_transporte').upsert(linhas.slice(i, i + 1000), { onConflict: 'chave_nf' });
        if (error) throw new Error(error.message);
      }
      gravadas += linhas.length;
      if (!json.dados.length || pagina >= Number(json.paginas || 0)) break;
    }
    await fecharLog({ recebidas, paginas: pagina, base_publicada: dataOk(meta.base_publicada) });
    return res.status(200).json({ ok: true, desde, paginas: pagina, recebidas, gravadas, base_publicada: meta.base_publicada || null, publicada_em: meta.publicada_em || null });
  } catch (e) {
    await fecharLog({ recebidas, paginas: pagina, erro: String(e.message || e).slice(0, 1000) });
    return res.status(500).json({ error: String(e.message || e), desde, recebidas, gravadas });
  }
}
