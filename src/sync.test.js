const assert = require('assert'), S = require('./sync.js'), same = (a, b, m) => assert.strictEqual(S.canonJSON(a), S.canonJSON(b), m);
const W = (l, o) => Object.assign({ lemma: l, ko: 'k', pos: 'n', lv: 2, box: 0, due: 5, added: 10, looks: 1, lapses: 0, ctx: [{ s: l + '.', eid: 'x', no: 1 }] }, o);
const st = (o, set = {}) => S.normSt(Object.assign({ days: {}, pool: [], words: {}, day: 1 }, o), set);
const A = { hist: { 'e:1': { sel: 1, ok: true, t: 5 }, 'e:2': { ok: false, t: 99 }, 'e:4': { sel: 2, ok: false, t: 9 } }, voc: { abate: W('abate', { box: 4 }), Abated: W('Abated') }, st: st({ pool: ['x', 'y'], words: { z: { r: 1, x: 0, m: true } }, days: { 'all:40': { 1: { done: true, best: .5, n: 1 } } } }) };
const B = { hist: { 'e:2': { sel: 3, ok: true, t: 4 }, 'e:3': { sel: 1, ok: false, t: 3 }, 'e:4': { sel: 1, ok: true, t: 12 } }, voc: { abate: W('abate', { box: 1, ctx: [{ s: 'other' }] }), zeal: W('zeal') }, st: st({ pool: ['y', 'z'], words: { z: { r: 0, x: 2 } }, days: { 'all:40': { 1: { best: .9, n: 1 }, 2: { done: true } } } }) };
const canon = l => ({ lemma: l.toLowerCase().replace(/d$/, '') });
const m = S.merge(A, B, canon);
assert.deepStrictEqual(Object.keys(m.hist).sort(), ['e:1', 'e:2', 'e:3', 'e:4']);   // solved anywhere = solved
assert(m.hist['e:2'].sel === 3 && m.hist['e:4'].ok);                                // blank loses; latest answer wins
assert.deepStrictEqual(Object.keys(m.voc).sort(), ['abate', 'zeal']);               // duplicates collapse
assert(m.voc.abate.box === 0 && m.voc.abate.ctx.length === 3);
assert.deepStrictEqual([...m.st.pool].sort(), ['x', 'y', 'z']);                     // unknown anywhere = unknown
assert(m.st.words.z.m === false && m.st.words.z.x === 2);
assert(m.st.days['all:40'][1].done && m.st.days['all:40'][1].best === .9 && m.st.days['all:40'][2].done);
same(S.merge(m, A, canon), m, 'idempotent A'); same(S.merge(m, B, canon), m, 'idempotent B'); same(S.merge(m, m, canon), m, 'idempotent');
// mastering a word later removes it everywhere
const c = JSON.parse(JSON.stringify(m)); c.st.pool = c.st.pool.filter(w => w !== 'z'); c.st.words.z.m = true; S.normSt(c.st, {});
const n = S.merge(m, c, canon); assert(!n.st.pool.includes('z') && n.st.words.z.m); same(S.merge(n, B, canon), n);
// deletions and resets
const del = S.merge(m, { dv: { zeal: 50 } }, canon); assert(!del.voc.zeal && del.voc.abate);
assert.strictEqual(Object.keys(S.merge(m, { dv: { '*': 50 } }).voc).length, 0);
assert.strictEqual(Object.keys(S.merge(m, { rq: 1000 }).hist).length, 0);
assert.deepStrictEqual(S.merge(m, { st: st({ ep: 7 }) }).st.pool, []);
// retry on this device stays open until answered again; older remote answers don't reveal it
assert(!S.fillQ({}, m.hist, { 'e:1': 6 }, 0)['e:1'] && S.fillQ({}, m.hist, {}, 0)['e:1'].ok);
// a device that never opened the vocab app, and an empty remote
same(S.merge(null, A, canon).st, A.st); same(S.merge(m, { hist: {}, voc: {}, st: null }, canon), m);
console.log('sync merge: all ok');
