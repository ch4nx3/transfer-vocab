/* Shared by exam.html and vocab.html (inlined at build time): merges the study records of several devices.
   Everything syncs through one document stored in a secret gist of the user's own GitHub account, or through exported files.
   Merge rules: a question graded on any device is solved everywhere (latest real answer wins, blanks never beat an answer);
   unknown words are a union without duplicates; counters take the max, so merging twice never double-counts. */
const Sync = (() => {
  const FILE = 'pyeonip-sync.json', API = 'https://api.github.com';
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const obj = x => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  const num = x => (Number.isFinite(+x) ? +x : 0);
  const at = (o, k) => (has(o, k) ? o[k] : undefined);
  const keysOf = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => k !== '__proto__');
  const canonJSON = x => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, i) => { o[i] = v[i]; return o; }, {}) : v));

  /* ---------- pure merge ---------- */
  function betterQ(a, b) {
    if (!a || !b) return a || b;
    if (!a.sel !== !b.sel) return a.sel ? a : b;
    if (a.t !== b.t) return a.t > b.t ? a : b;
    return a.ok === false ? a : b;
  }
  const cleanQ = q => { const o = { ok: !!q.ok, t: num(q.t) }; if (q.sel) o.sel = num(q.sel); return o; };
  // permanent "solved at least once" record; qs itself is emptied whenever a question is retried
  function normQ(qs, hist) {
    Object.keys(qs).forEach(k => { const q = qs[k]; if (q && q.ok != null) hist[k] = betterQ(at(hist, k), cleanQ(q)); });
    return hist;
  }
  const doneDays = st => Object.values(obj(st.days)).reduce((n, d) => n + Object.values(obj(d)).filter(x => x && x.done).length, 0);
  // st.pt[word] = {i: in pool?, t: when that changed}; t = 1 marks records from before syncing existed
  function normSt(st, set) {
    st.days = obj(st.days); st.words = obj(st.words); st.pool = Array.isArray(st.pool) ? st.pool : []; st.day = num(st.day) || 1;
    const now = st.pt ? Date.now() : 1, pt = st.pt = obj(st.pt), inPool = new Set(st.pool);
    inPool.forEach(w => { const p = at(pt, w); if (!p || !p.i) pt[w] = { i: 1, t: now }; });
    Object.keys(pt).forEach(w => { if (pt[w].i && !inPool.has(w)) pt[w] = { i: 0, t: now }; });
    const pl = { size: num(set.size) || 40, cur: set.cur === 'exam' ? 'exam' : 'all', easy: !!set.easy, day: st.day }, o = st.pl;
    if (!o || o.size !== pl.size || o.cur !== pl.cur || o.easy !== pl.easy || o.day !== pl.day) st.pl = Object.assign(pl, { t: o ? Date.now() : 1 });
    return st;
  }
  function mergeWord(a, b) {
    if (!a || !b) return a || b;
    const ua = num(a.u), ub = num(b.u), m = Object.assign({}, b, a), n = ub > ua ? b : a, o = n === a ? b : a;
    if (ua === ub) { m.box = Math.min(a.box, b.box); m.due = Math.min(a.due, b.due); } else { m.box = n.box; m.due = n.due; m.u = n.u; }
    m.added = Math.min(a.added, b.added); m.looks = Math.max(a.looks, b.looks); m.lapses = Math.max(a.lapses, b.lapses);
    if (!a.ko && b.ko) { m.ko = b.ko; m.pos = b.pos; m.lv = b.lv; }
    const seen = new Set(); m.ctx = [...n.ctx, ...o.ctx].filter(c => !seen.has(c.s) && seen.add(c.s)).slice(0, 4);
    return m;
  }
  function mergeVoc(a, b, dv, canon) {
    const out = {};
    [a, b].forEach(src => Object.keys(src).forEach(k => {
      const v = src[k]; if (k === '__proto__' || !v || typeof v !== 'object') return;
      const c = (canon && canon(k)) || { lemma: k }, l = c.lemma;
      if (num(v.added) <= num(at(dv, '*')) || num(v.added) <= num(at(dv, l))) return;
      const w = Object.assign({}, v, { lemma: l, ko: String(v.ko || ''), pos: String(v.pos || ''), box: num(v.box), due: num(v.due), added: num(v.added), looks: num(v.looks), lapses: num(v.lapses), lv: num(v.lv), ctx: (Array.isArray(v.ctx) ? v.ctx : []).filter(x => x && typeof x.s === 'string') });
      if (!w.ko && c.g) { w.ko = c.g.ko || ''; w.pos = c.g.pos || ''; w.lv = num(c.g.lv); }
      out[l] = mergeWord(at(out, l), w);
    }));
    return out;
  }
  function mergeSt(a, b) {
    if (!a || !b) return a || b;
    if (num(a.ep) !== num(b.ep)) return num(a.ep) > num(b.ep) ? a : b;   // "reset everything" on one device wins over older records
    const st = Object.assign({}, b, a, { words: {}, days: {}, pt: {}, imp: Object.assign({}, b.imp, a.imp) });
    keysOf(a.pt, b.pt).forEach(w => {
      const x = at(a.pt, w), y = at(b.pt, w);
      st.pt[w] = !x || !y ? x || y : x.t !== y.t ? (x.t > y.t ? x : y) : x.i ? x : y;   // tie: still unknown
    });
    st.pool = [...new Set([...a.pool, ...b.pool])].filter(w => (at(st.pt, w) || {}).i);
    const pool = new Set(st.pool);
    keysOf(a.words, b.words).forEach(w => {
      const x = obj(at(a.words, w)), y = obj(at(b.words, w)), o = Object.assign({}, y, x, { r: Math.max(num(x.r), num(y.r)), x: Math.max(num(x.x), num(y.x)) });
      ['typed', 'last', 'sta'].forEach(k => { const v = Math.max(num(x[k]), num(y[k])); if (v) o[k] = v; });
      const s = num(x.sta) === num(y.sta) ? x.star || y.star : num(x.sta) > num(y.sta) ? x.star : y.star;
      if (s != null) o.star = !!s;
      const m = !pool.has(w) && !!(x.m || y.m); if (m || x.m != null || y.m != null) o.m = m;
      st.words[w] = o;
    });
    keysOf(a.days, b.days).forEach(c => {
      const x = obj(at(a.days, c)), y = obj(at(b.days, c)); st.days[c] = {};
      keysOf(x, y).forEach(d => {
        const p = obj(x[d]), q = obj(y[d]), o = {};
        if (p.done || q.done) o.done = true;
        ['best', 'last', 'n'].forEach(k => { if (p[k] != null || q[k] != null) o[k] = Math.max(num(p[k]), num(q[k])); });
        st.days[c][d] = o;
      });
    });
    const rank = s => [num(s.pl.t), s.pl.t > 1 ? 0 : doneDays(s), s.pl.day * s.pl.size], ra = rank(a), rb = rank(b), i = ra.findIndex((v, j) => v !== rb[j]);
    const pl = i >= 0 ? (ra[i] > rb[i] ? a.pl : b.pl) : canonJSON(a.pl) >= canonJSON(b.pl) ? a.pl : b.pl;
    st.pl = pl; st.day = pl.day;
    return st;
  }
  function merge(a, b, canon) {
    a = obj(a); b = obj(b);
    const rq = Math.max(num(a.rq), num(b.rq)), hist = {}, dv = {}, ah = obj(a.hist), bh = obj(b.hist), ad = obj(a.dv), bd = obj(b.dv);
    keysOf(ah, bh).forEach(k => {
      const ok = h => (h && num(h.t) >= rq + (rq ? 1 : 0) ? cleanQ(h) : undefined);
      const h = betterQ(ok(at(ah, k)), ok(at(bh, k))); if (h) hist[k] = h;
    });
    keysOf(ad, bd).forEach(k => { dv[k] = Math.max(num(at(ad, k)), num(at(bd, k))); });
    const ready = s => (s && typeof s === 'object' ? (s.pt && s.pl && s.words && s.days && s.pool ? s : normSt(Object.assign({}, s), obj(s.pl))) : null);
    return { app: 'pyeonip', v: 1, rq, hist, dv, voc: mergeVoc(obj(a.voc), obj(b.voc), dv, canon), st: mergeSt(ready(a.st), ready(b.st)) };
  }
  // graded answers to show on this device; questions being retried here (redo) stay open until answered again
  function fillQ(qs, hist, redo, rq) {
    const out = {};
    Object.keys(qs).forEach(k => { const q = qs[k]; if (!(q && q.ok != null && rq && num(q.t) <= rq)) out[k] = q; });
    Object.keys(hist).forEach(k => { if (num(at(redo, k)) < hist[k].t || !has(redo, k)) out[k] = Object.assign({}, hist[k]); });
    return out;
  }
  const pure = { merge, normQ, normSt, fillQ, canonJSON };
  if (typeof window === 'undefined') return pure;

  /* ---------- storage ---------- */
  const load = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const store = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  let cfg = obj(load('sshs:cfg', {}));        // {token, gist, last}; stays on this device, never exported
  let app = null, busy = false, again = false, pending = false, reading = false, dirty = false, timer = 0, status = '', bad = false;
  const saveCfg = () => { try { store('sshs:cfg', cfg); } catch (e) {} };
  function read() {
    reading = true; try { app.save(); } finally { reading = false; }
    const meta = obj(load('sshs:meta', {}));
    const st = load('sshv:st', null);
    return { app: 'pyeonip', v: 1, rq: num(meta.rq), dv: obj(meta.dv), hist: normQ(obj(load('ssh2:qs', {})), obj(load('ssh2:hist', {}))), voc: obj(load('ssh2:voc', {})), st: st ? normSt(obj(st), obj(load('sshv:set', {}))) : null };
  }
  function apply(d) {
    store('sshs:meta', { rq: d.rq, dv: d.dv });
    store('ssh2:hist', d.hist); store('ssh2:voc', d.voc);
    store('ssh2:qs', fillQ(obj(load('ssh2:qs', {})), d.hist, obj(load('ssh2:redo', {})), d.rq));
    if (d.st) { store('sshv:st', d.st); store('sshv:set', Object.assign(obj(load('sshv:set', {})), { size: d.st.pl.size, cur: d.st.pl.cur, easy: d.st.pl.easy })); }
    app.reload();
  }
  // deletions are only passed on to other devices once this one is connected; before that, joining is a plain union
  function forget(kind, k) {
    if (!cfg.token) return;
    const meta = obj(load('sshs:meta', {})); meta.dv = obj(meta.dv);
    if (kind === 'q') meta.rq = Date.now(); else meta.dv[k] = Date.now();
    try { store('sshs:meta', meta); } catch (e) {}
  }

  /* ---------- gist transport ---------- */
  async function gh(path, opt) {
    const r = await fetch(API + path, Object.assign({ cache: 'no-store' }, opt, { headers: { Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github+json' } }));
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
    return r.json();
  }
  async function findGist() {
    const hits = [];
    for (let p = 1; p <= 30; p++) { const l = await gh(`/gists?per_page=100&page=${p}`); hits.push(...l.filter(g => g.files && g.files[FILE])); if (l.length < 100) break; }
    hits.sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    return hits[0] && hits[0].id;
  }
  async function pull() {
    if (!cfg.gist) { cfg.gist = await findGist(); saveCfg(); }
    if (!cfg.gist) return null;
    const f = (await gh('/gists/' + cfg.gist)).files[FILE];
    if (!f) return null;
    let text = f.content;
    if (f.truncated) { const r = await fetch(f.raw_url, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); text = await r.text(); }
    const d = JSON.parse(text);                // unreadable remote data stops here instead of being overwritten
    if (!d || d.app !== 'pyeonip') throw new Error('동기화 파일 형식 오류');
    return d;
  }
  async function push(doc) {
    const files = { [FILE]: { content: JSON.stringify(doc) } };
    if (cfg.gist) await gh('/gists/' + cfg.gist, { method: 'PATCH', body: JSON.stringify({ files }) });
    else { cfg.gist = (await gh('/gists', { method: 'POST', body: JSON.stringify({ description: '편입 학습 기록 동기화', public: false, files }) })).id; saveCfg(); }
  }
  async function run() {
    if (!cfg.token || !app) return;
    if (busy) { again = true; return; }
    busy = true; clearTimeout(timer); timer = 0; say('동기화 중…');
    try {
      const remote = await pull();
      if (!cfg.token) return;
      dirty = false;
      const local = read(), m = merge(remote, local, app.canon);   // no await between read and apply
      if (canonJSON(m) !== canonJSON(local)) { if (app.canApply()) { apply(m); pending = false; } else pending = true; } else pending = false;
      if (!remote || canonJSON(m) !== canonJSON(remote)) await push(m);
      cfg.last = Date.now(); saveCfg(); say('');
    } catch (e) {
      dirty = true;
      if (e.status === 404) { cfg.gist = null; saveCfg(); }       // gist deleted: look it up again next time
      say(e.status === 401 ? '토큰이 만료됐거나 잘못됐어요. 다시 연결해 주세요.' : e.status === 403 || e.status === 404 ? '토큰에 gist 권한이 없거나 요청이 제한됐어요.' : e.name === 'QuotaExceededError' ? '브라우저 저장 공간이 부족해요.' : `동기화 실패 (${e.message}) · 다음에 다시 시도해요`, true);
    } finally { busy = false; if (again) { again = false; run(); } }
  }
  function touch() { if (reading || !cfg.token) return; dirty = true; if (!timer) timer = setTimeout(() => { timer = 0; run(); }, 20000); }

  /* ---------- panel ---------- */
  const line = () => status || (cfg.token ? `연결됨${cfg.last ? ' · 마지막 동기화 ' + new Date(cfg.last).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''}` : '연결 안 됨 · 이 기기에만 저장 중');
  function say(s, err) { status = s; bad = !!err; document.querySelectorAll('[data-syline]').forEach(el => { el.textContent = line(); }); }
  const row = () => `<button class="row" data-sy="open"><div class="l"><b>기기 동기화 · 기록 합치기</b><span class="s" data-syline></span></div><div class="arr">›</div></button>`;
  function close() { const el = document.getElementById('sypanel'); if (el) el.remove(); }
  function panel(msg) {
    close();
    const d = read(), n = Object.keys(d.hist).length, el = document.createElement('div');
    el.id = 'sypanel'; el.style.cssText = 'position:fixed;inset:0;z-index:60;background:var(--paper);overflow:auto;padding-top:env(safe-area-inset-top)';
    el.innerHTML = `<div class="top"><div class="wrap"><button class="btn" data-sy="close">닫기</button><div class="ttl">기기 동기화</div><span class="btn"></span></div></div><div class="wrap ko" style="font-size:14px;line-height:1.7;padding-bottom:60px">
      <p><b data-syline></b><br>지금 이 기기: 푼 문제 ${n}개 · 체크한 단어 ${Object.keys(d.voc).length}개 · 누적 오답 ${d.st ? d.st.pool.length : 0}개</p><p id="symsg"></p>
      ${cfg.token ? `<button class="bigbtn main" data-sy="now">지금 동기화</button><button class="bigbtn" data-sy="off">이 기기 연결 해제</button>`
        : `<p>1. <a href="https://github.com/settings/tokens/new?scopes=gist&description=pyeonip-sync" target="_blank" rel="noopener">GitHub 토큰 만들기</a> — <b>gist</b> 권한만 체크된 상태로 생성<br>2. 모든 기기에서 같은 토큰을 붙여넣고 연결</p>
      <input id="sytoken" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="ghp_…" aria-label="GitHub 토큰" style="width:100%;height:46px;font-size:16px;padding:0 10px;border:1px solid var(--ink);background:transparent;color:inherit"><button class="bigbtn main" data-sy="on">연결하고 합치기</button>
      <p class="small muted">토큰은 이 브라우저에만 저장돼요. 기록은 본인 GitHub의 비밀 Gist에 저장되며, 그 Gist 주소를 아는 사람은 볼 수 있어요. 공용 기기에서는 연결하지 마세요.</p>`}
      <hr class="t"><p><b>파일로 합치기</b> (토큰 없이)</p><button class="bigbtn" data-sy="export">이 기기 기록 내보내기</button><button class="bigbtn" data-sy="import">기록 파일 불러와 합치기</button><input id="syfile" type="file" accept=".json,application/json" multiple hidden>
      <p class="small muted">한 기기에서라도 채점한 문제는 푼 문제로, 모르는 단어는 중복 없이 하나로 합쳐져요. 정답·오답이 서로 다르면 가장 최근 답을 따라요.</p></div>`;
    document.body.appendChild(el); say(status, bad); document.getElementById('symsg').textContent = msg || '';
    document.getElementById('syfile').addEventListener('change', async ev => {
      try {
        const docs = await Promise.all([...ev.target.files].map(async f => { const d = JSON.parse(await f.text()); if (!d || d.app !== 'pyeonip') throw 0; return d; }));
        apply(docs.reduce((m, d) => merge(m, d, app.canon), read())); touch(); panel(`파일 ${docs.length}개를 합쳤어요.`);
      } catch (e) { panel('합치지 못했어요. 이 앱에서 내보낸 파일인지 확인해 주세요.'); }
    });
  }
  document.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-sy]'); if (!b) return;
    switch (b.dataset.sy) {
      case 'open': panel(); break;
      case 'close': close(); break;
      case 'now': await run(); if (document.getElementById('sypanel')) panel(); break;
      case 'on': {
        const t = document.getElementById('sytoken').value.trim(); if (!t) return;
        b.disabled = true; cfg = { token: t }; await run();
        if (bad && !cfg.last) { const m = status; cfg = {}; say(''); saveCfg(); panel(m); } else { saveCfg(); panel('합쳤어요. 이제 자동으로 동기화돼요.'); }
        break;
      }
      case 'off': cfg = {}; saveCfg(); say(''); panel('연결을 해제했어요. 이 기기의 기록은 그대로 남아 있어요.'); break;
      case 'export': {
        const a = document.createElement('a'), u = URL.createObjectURL(new Blob([JSON.stringify(read())], { type: 'application/json' }));
        a.href = u; a.download = `pyeonip-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(u), 10000); break;
      }
      case 'import': document.getElementById('syfile').click(); break;
    }
  });
  function init(a) {
    app = a;
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' || dirty) run(); });
    window.addEventListener('online', run);
    window.addEventListener('pageshow', e => { if (e.persisted && app.canApply()) app.reload(); });
    run();
  }
  // called when the home screen is drawn: refresh the status line and apply what arrived while solving
  const home = () => { say(status, bad); if (pending && !busy) { pending = false; run(); } };
  return Object.assign(pure, { init, touch, forget, home, row, panel, on: () => !!cfg.token });
})();
if (typeof module !== 'undefined') module.exports = Sync;
