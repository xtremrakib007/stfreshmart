'use strict';
// Reduces JavaScript/TypeScript source to a layout-independent form so the
// source-level regression checks keep working after code is reformatted
// (for example by Prettier). String, template and regex literals are kept
// exactly; comments are removed; whitespace between code tokens is dropped
// except a single space between two word characters (so `await db` stays).
// Formatter-only differences are also undone: trailing commas, semicolons
// before a closing brace, and parentheses around a single arrow-function
// parameter.

const WORD = /[A-Za-z0-9_$]/;
const REGEX_PREV = /[(,=:[!&|?{};+\-*%<>~^]$|(^|[^A-Za-z0-9_$])(return|typeof|case|in|of)$|^$/;

function splitTokens(src) {
  const parts = []; // {code:boolean,text:string}
  let code = '';
  let i = 0;
  const pushCode = () => {
    if (code) parts.push({code: true, text: code});
    code = '';
  };
  const lastCodeChar = () => {
    const collapsed = (
      parts
        .filter((p) => p.code)
        .map((p) => p.text)
        .join('') + code
    ).trimEnd();
    return collapsed;
  };
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      code += ' ';
      continue;
    }
    if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 2;
      code += ' ';
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      pushCode();
      let j = i + 1;
      let depth = 0;
      while (j < src.length) {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (c === '`' && src[j] === '$' && src[j + 1] === '{') {
          depth++;
          j += 2;
          continue;
        }
        if (c === '`' && depth > 0 && src[j] === '}') {
          depth--;
          j++;
          continue;
        }
        if (src[j] === c && depth === 0) break;
        j++;
      }
      parts.push({code: false, text: src.slice(i, j + 1)});
      i = j + 1;
      continue;
    }
    if (c === '/' && REGEX_PREV.test(lastCodeChar())) {
      pushCode();
      let j = i + 1;
      let inClass = false;
      while (j < src.length && src[j] !== '\n') {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src[j] === '[') inClass = true;
        else if (src[j] === ']') inClass = false;
        else if (src[j] === '/' && !inClass) break;
        j++;
      }
      j++;
      while (j < src.length && /[a-z]/.test(src[j])) j++;
      parts.push({code: false, text: src.slice(i, j)});
      i = j;
      continue;
    }
    code += c;
    i++;
  }
  pushCode();
  return parts;
}

function normalizeSource(src) {
  const parts = splitTokens(src);
  let out = '';
  for (const p of parts) {
    if (!p.code) {
      if (WORD.test(out.slice(-1)) && WORD.test(p.text[0])) out += ' ';
      out += p.text;
      continue;
    }
    for (const ch of p.text) {
      if (/\s/.test(ch)) {
        if (!out.endsWith(' ')) out += ' ';
        continue;
      }
      if (out.endsWith(' ')) {
        const before = out.slice(-2, -1);
        out = out.slice(0, -1);
        if (WORD.test(before) && WORD.test(ch)) out += ' ';
      }
      out += ch;
    }
    if (out.endsWith(' ')) out = out.slice(0, -1);
  }
  // Undo formatter-only differences. Applied to code only: literals are
  // swapped out for placeholders first so they stay exact.
  const literals = [];
  let masked = '';
  {
    const again = splitTokens(out);
    for (const p of again) {
      if (p.code) masked += p.text;
      else {
        literals.push(p.text);
        masked += `\u0000${literals.length - 1}\u0000`;
      }
    }
  }
  masked = masked
    .replace(/,(?=[)\]}])/g, '')
    .replace(/;(?=})/g, '')
    .replace(/(?<![A-Za-z0-9_$])async\(([A-Za-z_$][A-Za-z0-9_$]*)\)=>/g, 'async $1=>')
    .replace(/(?<![A-Za-z0-9_$])\(([A-Za-z_$][A-Za-z0-9_$]*)\)=>/g, '$1=>');
  return masked.replace(/\u0000(\d+)\u0000/g, (_, k) => literals[Number(k)]);
}

module.exports = {normalizeSource};
