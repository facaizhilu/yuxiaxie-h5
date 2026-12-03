/* 结算（纯函数，便于单元测试）
 * 普通押注：该图案在 3 颗骰子中出现 ≥1 次 → 返还 本金×2（1:1 含本金），出现 2、3 次不再加倍。
 * 两连：该图案恰好出现 2 次 → 本金×10（含本金）；三连时两连不中。
 * 三连（豹子）：该图案出现 3 次 → 本金×20（含本金）。 */
'use strict';
const PAIR_MUL = 10, TRIPLE_MUL = 20;
const SYM_N = 6;
const zero = () => new Array(SYM_N).fill(0);

function settle(bets, pair, triple, result) {
  bets = bets || zero(); pair = pair || zero(); triple = triple || zero();
  const cnt = zero();
  result.forEach((s) => { cnt[s]++; });
  let mainWin = 0, pairWin = 0, tripleWin = 0, bet = 0;
  for (let i = 0; i < SYM_N; i++) {
    bet += (bets[i] || 0) + (pair[i] || 0) + (triple[i] || 0);
    if (bets[i] && cnt[i] >= 1) mainWin += bets[i] * 2;
    if (pair[i] && cnt[i] === 2) pairWin += pair[i] * PAIR_MUL;
    if (triple[i] && cnt[i] === 3) tripleWin += triple[i] * TRIPLE_MUL;
  }
  return { cnt, bet, mainWin, pairWin, tripleWin, win: mainWin + pairWin + tripleWin };
}

module.exports = { settle, PAIR_MUL, TRIPLE_MUL, zero };
