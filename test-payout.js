/* node test-payout.js —— 结算规则单元测试 */
'use strict';
const assert = require('assert');
const { settle, zero } = require('./payout');
const A = (i, v) => { const a = zero(); a[i] = v; return a; };

// 普通押注：出现 1 / 2 / 3 次一律 stake×2
assert.strictEqual(settle(A(0, 100), zero(), zero(), [0, 1, 2]).win, 200);
assert.strictEqual(settle(A(0, 100), zero(), zero(), [0, 0, 2]).win, 200);
assert.strictEqual(settle(A(0, 100), zero(), zero(), [0, 0, 0]).win, 200);
assert.strictEqual(settle(A(0, 100), zero(), zero(), [1, 2, 3]).win, 0);
// 两连：恰好 2 次 → ×10；1 次、3 次不中
assert.strictEqual(settle(zero(), A(2, 100), zero(), [2, 2, 5]).win, 1000);
assert.strictEqual(settle(zero(), A(2, 100), zero(), [2, 3, 5]).win, 0);
assert.strictEqual(settle(zero(), A(2, 100), zero(), [2, 2, 2]).win, 0);
assert.strictEqual(settle(zero(), A(2, 100), zero(), [1, 2, 2]).pairWin, 1000);
// 三连：3 次 → ×20；2 次不中
assert.strictEqual(settle(zero(), zero(), A(4, 100), [4, 4, 4]).win, 2000);
assert.strictEqual(settle(zero(), zero(), A(4, 100), [4, 4, 1]).win, 0);
assert.strictEqual(settle(zero(), zero(), A(4, 100), [4, 1, 2]).win, 0);
// 组合：同图案三连局，主注 ×2 + 三连 ×20，两连不中
let r = settle(A(1, 100), A(1, 100), A(1, 100), [1, 1, 1]);
assert.deepStrictEqual([r.mainWin, r.pairWin, r.tripleWin, r.win, r.bet], [200, 0, 2000, 2200, 300]);
// 两连局：A,A,B —— A 主注 ×2、A 两连 ×10，B 主注 ×2，B 两连/三连不中
r = settle([100, 100, 0, 0, 0, 0], [100, 100, 0, 0, 0, 0], [100, 100, 0, 0, 0, 0], [0, 0, 1]);
assert.deepStrictEqual([r.mainWin, r.pairWin, r.tripleWin], [200 + 0, 1000, 0].map((v, k) => (k === 0 ? 400 : v)));
assert.deepStrictEqual(r.cnt, [2, 1, 0, 0, 0, 0]);
console.log('payout tests ok');
