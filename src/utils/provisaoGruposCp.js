// CP Comercial / CPS LOG na provisao. Tomador pelo CNPJ (raiz) alem do nome: ha CT-e da CP com
// tomador "CANTU PNEUS", que passaria pela lista de tomadores do grupo.
//  - CPS:   CPS LOG (transportadora ou tomador)
//  - CP:    CP Comercial como tomador (CT-e) ou emitente da NF (tracking)
//  - CP_TR: CP Comercial como TRANSPORTADORA de outra empresa do grupo (frete cobrado da CPX, ITR...)
import { isCpComercialCte, isCpsLogCte } from '../services/cteBasePolicy.js';

const RAIZ_CP = '08888040';
const digitos = (v) => String(v ?? '').replace(/\D/g, '');

export const GRUPOS_CP = {
  CP: { rotulo: 'CP Comercial', flag: 'Incluir CP Comercial', padrao: false },
  CPS: { rotulo: 'CPS LOG', flag: 'Incluir CPS LOG', padrao: false },
  CP_TR: { rotulo: 'CP Comercial como transportadora', flag: 'Incluir CP Comercial como transportadora', padrao: false },
};
export const FLAGS_CP_PADRAO = Object.fromEntries(Object.entries(GRUPOS_CP).map(([k, g]) => [k, g.padrao]));

const transportadoraCp = (nome) => isCpComercialCte({ tomador_servico: nome });

export function grupoCpDoCte(c = {}) {
  if (isCpsLogCte(c)) return 'CPS';
  const cnpj = digitos(c.cnpj_tomador);
  if (cnpj && cnpj.padStart(14, '0').startsWith(RAIZ_CP)) return 'CP';
  if (isCpComercialCte(c)) return 'CP';
  if (transportadoraCp(c.transportadora)) return 'CP_TR';
  return '';
}

export function grupoCpDaNf(n = {}) {
  if (isCpsLogCte({ transportadora: n.transportadora })) return 'CPS';
  const chave = digitos(n.chave_nfe);
  if (chave.length === 44 && chave.slice(6, 14) === RAIZ_CP) return 'CP';
  if (transportadoraCp(n.transportadora)) return 'CP_TR';
  return '';
}

export function textoGruposCp(flags = FLAGS_CP_PADRAO) {
  return Object.entries(GRUPOS_CP).map(([k, g]) => `${g.rotulo}: ${flags[k] ? 'incluído' : 'fora'}`).join(' · ');
}
