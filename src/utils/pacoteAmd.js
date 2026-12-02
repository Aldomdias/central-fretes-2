// Pacote "-amd.json" que a ADA anexa: a tabela ja no formato do AMD.
import { converterTransportadoraOficialParaNegociacao } from './tabelasNegociacaoSimuladorAdapter.js';

const PARTES = ['rotas', 'cotacoes', 'taxas'];
export function validarPacoteAmd(p) {
  if (!p || p.versao !== 1 || PARTES.some((k) => !Array.isArray(p[k]))) throw new Error('O arquivo da ADA não está no formato esperado. Peça para ela conferir a tabela de novo.');
  if (!p.transportadora || !p.origem || !['ATACADO', 'B2C', 'AMBOS'].includes(p.canal)) throw new Error('Faltam transportadora, origem ou canal no arquivo da ADA.');
  return p;
}

// So o que veio na tabela; o resto fica como esta em `atual`.
export function generalidadesDoPacote(p, atual = {}) {
  const g = { ...atual };
  (p.informadas || []).forEach((k) => { if (p.generalidades && p.generalidades[k] !== undefined) g[k] = p.generalidades[k]; });
  return g;
}

// Mesmo conversor usado para levar a tabela oficial a negociacao, sem perder CEP, vigencia e composicao.
export function negociacaoDoPacote(p) {
  validarPacoteAmd(p);
  // A negociacao nao guarda a composicao da cotacao: calcularia errado.
  if (p.cotacoes.some((c) => c.composicaoFrete)) throw new Error('Há cotações com composição "peso + percentual", que a negociação não guarda. Use o cadastro da transportadora.');
  if (p.rotas.some((r) => !/^\d{7}$/.test(String(r.ibgeDestino)))) throw new Error('Há rotas sem IBGE de 7 dígitos no arquivo da ADA.');
  const conv = converterTransportadoraOficialParaNegociacao({ origens: [{ cidade: p.origem, canal: p.canal, generalidades: generalidadesDoPacote(p), rotas: p.rotas, cotacoes: p.cotacoes, taxasEspeciais: p.taxas }] }, { canal: p.canal, origem: p.origem });
  let i = 0; let j = 0;
  conv.itens.forEach((item) => {
    item.origem_importacao = 'ADA';
    item.ibge_origem = item.ibge_origem || p.ibgeOrigem || '';
    if (item.tipo_item === 'ROTA') {
      const r = p.rotas[i]; i += 1;
      Object.assign(item.dados_originais, { cotacao: r.cotacao, ibgeOrigem: r.ibgeOrigem || p.ibgeOrigem || '', cepInicial: r.cepInicial, cepFinal: r.cepFinal, metodoEnvio: r.metodoEnvio, prazoEntregaDias: r.prazoEntregaDias, inicioVigencia: r.inicioVigencia, fimVigencia: r.fimVigencia });
    } else {
      const c = p.cotacoes[j]; j += 1;
      Object.assign(item.dados_originais, { rota: c.rota, pesoMin: c.pesoMin, pesoMax: c.pesoMax, excesso: c.excesso, valorFixo: c.valorFixo, percentual: c.percentual, freteMinimo: c.freteMinimo, composicaoFrete: c.composicaoFrete, inicioVigencia: c.inicioVigencia, fimVigencia: c.fimVigencia });
    }
  });
  if (i !== p.rotas.length || j !== p.cotacoes.length) throw new Error('A conversão para a negociação perdeu linhas. Nada foi enviado.');
  return conv;
}
