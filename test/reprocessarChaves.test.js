import test from 'node:test';
import assert from 'node:assert/strict';
import { chaveDoXml, partesDaChave } from '../src/utils/chaveCteXml.js';

const CHAVE = '41261108848231001486570160009921311000000010';

test('chave do XML (cteProc e infCte)', () => {
  assert.equal(chaveDoXml(`<cteProc><protCTe><infProt><chCTe>${CHAVE}</chCTe></infProt></protCTe></cteProc>`), CHAVE);
  assert.equal(chaveDoXml(`<CTe><infCte Id="CTe${CHAVE}" versao="4.00">`), CHAVE);
  assert.equal(chaveDoXml('<procEventoCTe/>'), '');
});

test('partes da chave: CNPJ, serie e numero', () => {
  assert.deepEqual(partesDaChave(CHAVE), { cnpj_emitente: '08848231001486', serie_cte: '16', numero_cte: '992131' });
  assert.equal(partesDaChave('123'), null);
});
