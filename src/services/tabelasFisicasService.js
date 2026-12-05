import { getSupabaseClient } from '../lib/supabaseClient';

const TABELA = 'transportadoras_tabelas_fisicas';
const BUCKET = 'tabelas-fisicas-transportadoras';
const LIMITE_MB = 20;

function cliente() {
  const supabase = getSupabaseClient();
  if (!supabase) throw new Error('Supabase não configurado.');
  return supabase;
}

const tabelaAusente = (error) =>
  ['42P01', 'PGRST205'].includes(error?.code) || /does not exist|schema cache/i.test(error?.message || '');

export async function listarTabelasFisicas(transportadoraId) {
  const { data, error } = await cliente()
    .from(TABELA)
    .select('*')
    .eq('transportadora_id', String(transportadoraId))
    .order('enviado_em', { ascending: false });
  if (error) {
    if (tabelaAusente(error)) return [];
    throw new Error(`Erro ao listar tabelas: ${error.message}`);
  }
  return data || [];
}

export async function listarTodasTabelasFisicas() {
  const { data, error } = await cliente()
    .from(TABELA)
    .select('*')
    .order('enviado_em', { ascending: false });
  if (error) {
    if (tabelaAusente(error)) return [];
    throw new Error(`Erro ao listar tabelas: ${error.message}`);
  }
  return data || [];
}

export async function enviarTabelaFisica(transportadoraId, transportadoraNome, arquivo, { observacao = '', enviadoPor = '', origem = '', dataDocumento = '' } = {}) {
  if (arquivo.size > LIMITE_MB * 1024 * 1024) {
    throw new Error(`O arquivo "${arquivo.name}" passa de ${LIMITE_MB} MB.`);
  }
  const client = cliente();
  const nomeSeguro = arquivo.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9._-]/g, '_');
  const caminho = `${String(transportadoraId)}/${Date.now()}-${nomeSeguro}`;

  const { error: erroUp } = await client.storage.from(BUCKET).upload(caminho, arquivo, {
    upsert: false,
    contentType: arquivo.type || undefined,
  });
  if (erroUp) throw new Error(`Erro ao enviar "${arquivo.name}": ${erroUp.message}. Verifique se o bucket "${BUCKET}" existe no Supabase Storage.`);

  const registro = {
    transportadora_id: String(transportadoraId),
    transportadora_nome: transportadoraNome,
    nome_arquivo: arquivo.name,
    caminho_storage: caminho,
    tamanho_bytes: arquivo.size,
    tipo_mime: arquivo.type || null,
    observacao: observacao || null,
    enviado_por: enviadoPor || null,
    origem: origem || null,
    data_documento: dataDocumento || null,
  };

  const { data, error } = await client.from(TABELA).insert(registro).select().single();
  if (error) {
    await client.storage.from(BUCKET).remove([caminho]);
    throw new Error(`Erro ao salvar registro: ${error.message}. Aplicar a migration 20261204_004_tabelas_fisicas_transportadoras.sql.`);
  }

  const { data: urlData } = client.storage.from(BUCKET).getPublicUrl(caminho);
  return { ...data, url: urlData?.publicUrl || '' };
}

export async function removerTabelaFisica(id, caminhoStorage) {
  const client = cliente();
  if (caminhoStorage) {
    await client.storage.from(BUCKET).remove([caminhoStorage]);
  }
  const { error } = await client.from(TABELA).delete().eq('id', id);
  if (error) throw new Error(`Erro ao remover: ${error.message}`);
}

export function urlTabelaFisica(caminhoStorage) {
  const { data } = getSupabaseClient().storage.from(BUCKET).getPublicUrl(caminhoStorage);
  return data?.publicUrl || '';
}

export function formatarTamanho(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
