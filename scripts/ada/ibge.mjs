// Base IBGE para a ADA: carrega municipios do Supabase e cria índice para resolução
// cidade+UF → código IBGE sem chamar o modelo. Usado na triagem de tabelas.
import { normalizarCidadeIbge, compactarCidadeIbge, resolverIbgeComRegras } from '../../src/utils/ibgeCidadeMatch.js';

export async function carregarBaseIbge(supabase) {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('ibge_municipios')
      .select('codigo_municipio_completo, nome_municipio_sem_acento, nome_municipio, uf')
      .limit(10000);
    if (error || !data?.length) return null;
    return criarResolverIbge(data);
  } catch {
    return null;
  }
}

export function criarResolverIbge(municipios) {
  const normIdx = new Map();
  const compIdx = new Map();

  for (const row of municipios) {
    const ibge = String(row.codigo_municipio_completo || '').replace(/\D/g, '').slice(0, 7);
    const cidade = String(row.nome_municipio_sem_acento || row.nome_municipio || '').trim();
    const uf = String(row.uf || '').toUpperCase();
    if (!ibge || ibge.length !== 7 || !cidade || uf.length !== 2) continue;

    const kSo = normalizarCidadeIbge(cidade);
    const kCom = normalizarCidadeIbge(`${cidade}/${uf}`);
    if (kSo && !normIdx.has(kSo)) normIdx.set(kSo, ibge);
    if (kCom) normIdx.set(kCom, ibge); // com UF sobrescreve: desambigua homônimos

    const cSo = compactarCidadeIbge(cidade);
    const cCom = compactarCidadeIbge(`${cidade}/${uf}`);
    if (cSo && !compIdx.has(cSo)) compIdx.set(cSo, ibge);
    if (cCom) compIdx.set(cCom, ibge);
  }

  return (cidade, uf) => resolverIbgeComRegras(
    cidade, uf,
    (k) => normIdx.get(k) || '',
    (k) => compIdx.get(k) || '',
  );
}
