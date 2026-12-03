// Chave de acesso do CT-e para a fila do robo de partidas (sap_reprocessar_chaves).

// Chave de acesso do CT-e (44 digitos) dentro do XML (cteProc: <chCTe>; ou o Id="CTe..." da infCte).
export function chaveDoXml(texto = '') {
  const m = String(texto).match(/<chCTe>\s*(\d{44})\s*<\/chCTe>/) || String(texto).match(/Id="CTe(\d{44})"/);
  return m ? m[1] : '';
}

// Partes da chave: CNPJ do emitente (7-20), serie (23-25), numero (26-34).
export function partesDaChave(chave = '') {
  const d = String(chave).replace(/\D/g, '');
  if (d.length !== 44) return null;
  return { cnpj_emitente: d.slice(6, 20), serie_cte: String(Number(d.slice(22, 25))), numero_cte: String(Number(d.slice(25, 34))) };
}
