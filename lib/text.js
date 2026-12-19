// Text helpers: word diff, static corruption, detail survival.

function norm(w) {
  return w.toLowerCase().replace(/[^\p{L}\p{N}:']/gu, '');
}

// Word-level diff between two strings using LCS on normalised words.
// Returns [{t:'same'|'add'|'del', w:'word'}] in reading order.
function wordDiff(a, b) {
  const A = (a || '').split(/\s+/).filter(Boolean);
  const B = (b || '').split(/\s+/).filter(Boolean);
  const n = A.length, m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = norm(A[i]) === norm(B[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (norm(A[i]) === norm(B[j])) { out.push({ t: 'same', w: B[j] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push({ t: 'del', w: A[i] }); i++; }
    else { out.push({ t: 'add', w: B[j] }); j++; }
  }
  while (i < n) out.push({ t: 'del', w: A[i++] });
  while (j < m) out.push({ t: 'add', w: B[j++] });
  return out;
}

// Replace half the words (rounded down, at least 1) with [static].
function staticify(text) {
  const words = (text || '').split(/\s+/).filter(Boolean);
  if (!words.length) return '[static]';
  const idx = words.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const k = Math.floor(Math.random() * (i + 1));
    [idx[i], idx[k]] = [idx[k], idx[i]];
  }
  const count = Math.max(1, Math.floor(words.length / 2));
  for (let c = 0; c < count; c++) words[idx[c]] = '[static]';
  return words.join(' ');
}

// A detail is an array of accepted spellings; it survives if any appears in the text.
// Possessives and apostrophes are ignored, so "Emma's" still counts for "Emma".
function flat(t) {
  return ' ' + (t || '').toLowerCase().replace(/[’']s\b/g, '').replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}: ]+/gu, ' ').replace(/\s+/g, ' ').trim() + ' ';
}
function detailSurvival(details, text) {
  const hay = flat(text);
  let survived = 0;
  const each = (details || []).map(alts => {
    const ok = alts.some(a => hay.includes(flat(a)));
    if (ok) survived++;
    return { label: alts[0], survived: ok };
  });
  return { survived, total: each.length, each };
}

// Matches at the start of a word, so "burn" catches "burnt" but "red" doesn't catch "entered".
// An entry ending in a space must match the whole word ("am " won't catch "amazing").
function containsAny(text, words) {
  return (words || []).some(w => {
    const whole = w.endsWith(' ');
    const esc = w.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('\\b' + esc + (whole ? '\\b' : ''), 'i').test(text || '');
  });
}

module.exports = { wordDiff, staticify, detailSurvival, containsAny };
