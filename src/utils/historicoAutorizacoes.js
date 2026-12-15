// Filtros e ordenacao da aba "Historico" das autorizacoes de transporte.
// Funcoes puras (sem React) para testar e reaproveitar.

const minusculo = (v) => String(v ?? '').toLowerCase();
const soDigitos = (v) => String(v ?? '').replace(/\D/g, '');

// Numero e serie da NF a partir da chave (44 digitos): serie = pos. 23-25, numero = 26-34.
export function nfSerieDaChave(chave) {
  const d = soDigitos(chave);
  if (d.length !== 44) return null;
  return { numero: String(Number(d.slice(25, 34))), serie: String(Number(d.slice(22, 25))) };
}

// Decisao veio da API do parceiro (gravada como "API - <quem>")?
export const decididoViaApi = (item) => /^API\b/i.test(String(item?.decidido_por || '').trim());

// 'AAAA-MM-DD' no fuso local (o filtro de periodo e por dia do calendario do usuario).
export function diaLocal(valor) {
  if (!valor) return '';
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return '';
  const mm = String(data.getMonth() + 1).padStart(2, '0');
  const dd = String(data.getDate()).padStart(2, '0');
  return `${data.getFullYear()}-${mm}-${dd}`;
}

function textoBusca(item) {
  const nf = nfSerieDaChave(item.chave_nfe);
  return [
    item.numero_pedido, item.chave_cte, item.chave_nfe, nf && `${nf.numero} ${nf.serie} ${nf.numero}/${nf.serie}`,
    item.transportadora, item.cidade_origem, item.cidade_destino,
    item.observacao_gestor, item.observacao_auditoria, item.decidido_por, item.enviado_por,
  ].map(minusculo).join(' ');
}

export const FILTROS_HISTORICO_VAZIOS = {
  busca: '', status: '', fonte: '', origemDecisao: '', transportadora: '', de: '', ate: '', ordem: 'recentes',
};

// itens: autorizacoes ja decididas. Devolve filtradas e ordenadas pela data da decisao.
// fonteDe: funcao que classifica a fonte do item (injetada para nao acoplar ao servico).
export function filtrarHistorico(itens = [], filtros = {}, fonteDe = () => '') {
  const f = { ...FILTROS_HISTORICO_VAZIOS, ...filtros };
  const termos = minusculo(f.busca).split(/\s+/).filter(Boolean);
  const lista = itens.filter((item) => {
    if (f.status && item.status !== f.status) return false;
    if (f.fonte && fonteDe(item) !== f.fonte) return false;
    if (f.origemDecisao === 'API' && !decididoViaApi(item)) return false;
    if (f.origemDecisao === 'MANUAL' && decididoViaApi(item)) return false;
    if (f.transportadora && item.transportadora !== f.transportadora) return false;
    if (f.de || f.ate) {
      const dia = diaLocal(item.decidido_em);
      if (!dia) return false;
      if (f.de && dia < f.de) return false;
      if (f.ate && dia > f.ate) return false;
    }
    if (termos.length) {
      const texto = textoBusca(item);
      if (!termos.every((t) => texto.includes(t))) return false;
    }
    return true;
  });
  const tempo = (item) => new Date(item.decidido_em || item.enviado_em || 0).getTime() || 0;
  return lista.sort((a, b) => (f.ordem === 'antigas' ? tempo(a) - tempo(b) : tempo(b) - tempo(a)));
}

export function resumirHistorico(itens = []) {
  const autorizadas = itens.filter((i) => i.status === 'AUTORIZADA');
  return {
    total: itens.length,
    autorizadas: autorizadas.length,
    recusadas: itens.filter((i) => i.status === 'RECUSADA').length,
    valorAutorizado: autorizadas.reduce((acc, i) => acc + (Number(i.valor_autorizado) || 0), 0),
  };
}
