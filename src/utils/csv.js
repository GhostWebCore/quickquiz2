'use strict';

function parseCsv(input) {
  if (typeof input !== 'string') throw new Error('The uploaded CSV could not be read.');
  const source = input.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  let afterQuote = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"') {
        if (source[index + 1] === '"') { value += '"'; index += 1; }
        else { quoted = false; afterQuote = true; }
      } else value += character;
      continue;
    }
    if (afterQuote && character !== ',' && character !== '\n' && character !== '\r' && character !== ' ' && character !== '\t') {
      throw new Error('Unexpected text after a closing CSV quote.');
    }
    if (character === '"') {
      if (value.length || afterQuote) throw new Error('CSV quotes must begin at the start of a field.');
      quoted = true;
    } else if (character === ',') {
      row.push(value); value = '';
      afterQuote = false;
    } else if (character === '\n' || character === '\r') {
      row.push(value); rows.push(row); row = []; value = '';
      afterQuote = false;
      if (character === '\r' && source[index + 1] === '\n') index += 1;
    } else if (!afterQuote) value += character;
  }
  if (quoted) throw new Error('A quoted CSV field was not closed.');
  if (value.length || row.length) { row.push(value); rows.push(row); }
  return rows;
}

module.exports = { parseCsv };
