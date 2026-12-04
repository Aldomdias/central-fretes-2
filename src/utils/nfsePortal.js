// NFS-e enviada pela transportadora no Painel de antecipação (PDF da nota) -> fila do robô "Lançamento NFS-e".
// Mesmas regras do robô: a leitura do PDF (nfsePdf.js) já traz o código de imposto (IN se o líquido é menor que o
// valor, senão IQ) e o CFOP (1933AA mesma UF, 2933AA outra; o robô troca 1<->2 se o SAP recusar). O cálculo da
// linha (empresa, centro, centro de custo) é o montarLancamentoNfse do robô e o item da fila é o itemFilaNfse.
// O escritório de vendas não vem na nota: sugere o do último lançamento do mesmo prestador para o mesmo tomador.
// O PDF não é guardado: depois de lido só ficam os dados (a nota pode ser recuperada pela chave).
import { nfComSufixoF } from './robos/nfsePdf.js';
import { montarLancamentoNfse } from './robos/lancamentoNfse.js';
import { criarIndices, hojeIso, normalizarCnpj } from './robos/lancamentoComum.js';
import { itemFilaNfse } from './robos/filaRobo.js';
import { obterRaizCnpj } from './cnpj.js';

export const ACAO_HISTORICO_NFSE_PORTAL = 'NFSE_PORTAL_ANTECIPACAO';
export const LIMITE_BYTES_PDF = 3 * 1024 * 1024; // corpo da Vercel: 4,5 MB com o Base64
export const TOLERANCIA_VALOR_NFSE = 0.05;

const digitos = (v) => String(v || '').replace(/\D/g, '');
const semZeros = (v) => digitos(v).replace(/^0+/, '');
const numeroDaNota = (dados = {}) => semZeros(dados.numeroNfse || String(dados.nf || '').replace(/-F$/i, ''));

// Linhas de NFS-e da fatura (resumirCtesFatura().itens com situacao NFSE).
export const linhasNfseDoResumo = (resumo) => (resumo?.itens || []).filter((i) => i.situacao === 'NFSE');

/**
 * Confere a nota lida antes de mandar para a fila:
 * prestador do grupo da transportadora do link, tomador = filial nossa (tabela Filiais do robô), número que consta
 * na fatura e valor (bruto ou líquido) igual ao da linha da fatura.
 */
export function validarNotaPortal(dados = {}, { raizes = new Set(), filiais = new Map(), linhasNfse = [] } = {}) {
  const prestador = normalizarCnpj(dados.cnpjTransp);
  if (!raizes.has(obterRaizCnpj(prestador))) {
    return { ok: false, motivo: `O prestador da nota (CNPJ ${prestador || 'não lido'}) não é da sua transportadora.` };
  }
  const tomador = normalizarCnpj(dados.cnpjTomador);
  if (filiais.size && !filiais.has(tomador)) {
    return { ok: false, motivo: `O tomador da nota (CNPJ ${tomador || 'não lido'}) não é uma empresa do grupo cadastrada para lançamento.` };
  }
  const numero = numeroDaNota(dados);
  const candidatas = linhasNfse.filter((l) => semZeros(l.numero_cte) === numero);
  const bate = (pool, v) => pool.filter((l) => Math.abs(Number(l.valor_frete || 0) - Number(v || 0)) <= TOLERANCIA_VALOR_NFSE);
  if (candidatas.length) {
    const porValor = bate(candidatas, dados.valor).concat(bate(candidatas, dados.valorLiquido));
    const linha = porValor[0];
    if (!linha) {
      const fmt = (v) => `R$ ${Number(v || 0).toFixed(2).replace('.', ',')}`;
      return { ok: false, motivo: `O valor da nota (${fmt(dados.valor)}) não bate com o da fatura (${fmt(candidatas[0].valor_frete)}).` };
    }
    return { ok: true, linha };
  }
  // Número não consta na fatura (pode ser erro de importação do DocCob): aceita se o valor casar com exatamente uma linha.
  const porValor = bate(linhasNfse, dados.valor).concat(bate(linhasNfse, dados.valorLiquido));
  const unicas = [...new Map(porValor.map((l) => [l.numero_cte, l])).values()];
  if (unicas.length === 1) return { ok: true, linha: unicas[0] };
  if (unicas.length > 1) return { ok: false, motivo: `A NFS-e ${numero || '(sem número)'} não consta nesta fatura e o valor bate com mais de uma linha — informe ao financeiro.` };
  return { ok: false, motivo: `A NFS-e ${numero || '(sem número)'} não consta nesta fatura e o valor não bate com nenhuma linha.` };
}

/**
 * Escritório de vendas (e centro de custo, no caso N/D) do último lançamento do mesmo prestador para o mesmo tomador.
 * fila: linhas de robos_fila (tipo NFSE) do prestador, mais recentes primeiro (entrada guarda escrV e cnpjTomador).
 * lancamentos: linhas de robos_lancamentos (NFSE) do prestador, mais recentes primeiro (só têm o centro de custo:
 * volta para o escritório pela tabela Escritórios BI, como a grade do robô faz ao digitar o C.Custo).
 */
export function sugerirEscritorio({ cnpjTransp, cnpjTomador, fila = [], lancamentos = [], parametros = {} } = {}) {
  const transp = normalizarCnpj(cnpjTransp);
  const tomador = normalizarCnpj(cnpjTomador);
  if (!transp || !tomador) return null;
  const daFila = fila.find((f) => f.miro && normalizarCnpj(f.entrada?.cnpjTransp || f.cnpj_transp) === transp
    && normalizarCnpj(f.entrada?.cnpjTomador) === tomador && String(f.entrada?.escrV || '').trim());
  if (daFila) {
    const escrV = String(daFila.entrada.escrV).trim().toUpperCase();
    return { escrV, ccDireto: escrV === 'N/D' ? String(daFila.entrada.ccDireto || '').trim().toUpperCase() : '', origem: `NF ${daFila.documento}` };
  }
  const filial = (parametros.filiais || []).find((f) => normalizarCnpj(f.cnpj) === tomador);
  if (!filial) return null;
  const lanc = lancamentos.find((r) => normalizarCnpj(r.cnpj_transp) === transp && r.centro_custo
    && String(r.empresa || '') === String(filial.emp) && String(r.centro || '') === String(filial.centro));
  if (!lanc) return null;
  const cc = String(lanc.centro_custo).trim().toUpperCase();
  const achados = (parametros.escritorios || [])
    .filter((e) => String(e.titulo || '').toUpperCase() === cc)
    .map((e) => ({ emp: String(e.conc).slice(0, 4), escr: String(e.conc).slice(4), nd: String(e.conc).toUpperCase().includes('N/D') }));
  if (achados.some((a) => a.nd)) return { escrV: 'N/D', ccDireto: cc, origem: `NF ${lanc.documento}` };
  const escrs = [...new Set(achados.filter((a) => a.emp === String(filial.emp)).map((a) => a.escr))];
  return escrs.length === 1 ? { escrV: escrs[0], ccDireto: '', origem: `NF ${lanc.documento}` } : null;
}

// Linha da grade do robô (mesmos campos da leitura de PDF em LancamentoNfseRobo), com a fatura e o vencimento dela.
export function montarEntradaPortal(dados = {}, { fatura = {}, sugestao = null, hoje = hojeIso() } = {}) {
  const venc = String(fatura.data_vencimento || '').slice(0, 10);
  return {
    nf: dados.nf || nfComSufixoF(dados.numeroNfse),
    transportadora: dados.transportadora || '',
    cnpjTransp: dados.cnpjTransp,
    dataEmissao: dados.dataEmissao,
    valor: dados.valor,
    valorLiquido: dados.valorLiquido,
    codImp: dados.codImp,
    cfop: dados.cfop,
    cnpjTomador: dados.cnpjTomador,
    escrV: sugestao?.escrV || '',
    ...(sugestao?.ccDireto ? { ccDireto: sugestao.ccDireto } : {}),
    fatura: String(fatura.numero_fatura || '').trim(),
    ...(venc && venc >= hoje ? { vencimento: venc } : {}),
  };
}

// Linha calculada pelo robô + item da fila (robos_fila). linha.erros vazio = pronta para o robô lançar.
export function montarItemFilaPortal(entrada, parametros = {}) {
  const [linha] = montarLancamentoNfse([entrada], criarIndices(parametros));
  return { linha, item: itemFilaNfse(linha, entrada) };
}

// Junta com o que já está na fila (mesma regra de robosFilaService.mesclar): pedido/MIRO que já saiu não se perde.
export function mesclarFila(antigo, novo, por, agora) {
  const miro = novo.miro || antigo?.miro || '';
  return {
    tipo: novo.tipo,
    chave: novo.chave,
    documento: novo.documento,
    transportadora: novo.transportadora || antigo?.transportadora || null,
    cnpj_transp: novo.cnpj_transp || antigo?.cnpj_transp || null,
    valor: Number(novo.valor ?? antigo?.valor) || 0,
    entrada: novo.entrada || antigo?.entrada || {},
    pedido: novo.pedido || antigo?.pedido || null,
    miro: miro || null,
    motivo: miro ? null : (novo.motivo ?? antigo?.motivo ?? null),
    descartado: novo.descartado ?? (miro ? false : antigo?.descartado ?? false),
    atualizado_em: agora,
    atualizado_por: por || antigo?.atualizado_por || null,
  };
}

// Situação de cada NFS-e da fatura para a transportadora: pela fila do robô e pelo histórico de lançamentos.
// fila / lancamentos: linhas do prestador (documento = NF com -F).
export function situacaoNfseLinha(linha, { fila = [], lancamentos = [], raizes = new Set() } = {}) {
  const numero = semZeros(linha.numero_cte);
  const doGrupo = (cnpj) => raizes.has(obterRaizCnpj(cnpj));
  const mesmaNota = (doc) => semZeros(String(doc || '').replace(/-F$/i, '')) === numero;
  const lanc = lancamentos.find((r) => r.miro && mesmaNota(r.documento) && doGrupo(r.cnpj_transp));
  if (lanc) return { status: 'LANCADA', rotulo: `Lançada (MIRO ${lanc.miro})` };
  const f = fila.find((x) => mesmaNota(x.documento) && doGrupo(x.cnpj_transp) && !x.descartado);
  if (!f) return { status: 'FALTA_PDF', rotulo: 'Falta enviar o PDF' };
  if (f.miro) return { status: 'LANCADA', rotulo: `Lançada (MIRO ${f.miro})` };
  if (f.motivo) return { status: 'RECUSADA_SAP', rotulo: `Na fila do robô — SAP recusou: ${f.motivo}` };
  if (f.pedido) return { status: 'PEDIDO', rotulo: `Pedido ${f.pedido} criado, falta a MIRO` };
  if (!String(f.entrada?.escrV || '').trim()) return { status: 'FILA_PENDENTE', rotulo: 'Recebida — nossa equipe completa o escritório de vendas' };
  return { status: 'FILA', rotulo: 'Recebida — na fila de lançamento' };
}
