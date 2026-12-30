/* سبحة وأذكار — offline-first app */
(function () {
  'use strict';

  var AR = '٠١٢٣٤٥٦٧٨٩';
  function ar(n) { return String(n).replace(/[0-9]/g, function (d) { return AR[+d]; }); }
  function $(s, r) { return (r || document).querySelector(s); }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  /* ---------------- storage ---------------- */
  var KEY = 'sibha.v1';
  var state = { theme: 'auto', fs: 17, counters: {}, lastRead: null };
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || '{}');
    Object.keys(saved).forEach(function (k) { if (saved[k] !== undefined && saved[k] !== null) state[k] = saved[k]; });
  } catch (e) { }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { } }

  /* ---------------- theme ---------------- */
  function applyTheme() {
    var t = state.theme;
    if (t === 'auto') {
      var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    } else {
      document.documentElement.setAttribute('data-theme', t);
    }
    document.documentElement.style.setProperty('--fs', state.fs + 'px');
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', document.documentElement.getAttribute('data-theme') === 'dark' ? '#0d1412' : '#0f5c4e');
  }
  applyTheme();
  if (window.matchMedia) {
    try { window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { if (state.theme === 'auto') applyTheme(); }); } catch (e) { }
  }

  /* ---------------- toast / sheet ---------------- */
  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 1900);
  }
  function buzz(p) { if (navigator.vibrate) { try { navigator.vibrate(p); } catch (e) { } } }

  function openSheet(title, bodyNode) {
    $('#sheetTitle').textContent = title;
    var body = $('#sheetBody'); body.innerHTML = ''; body.appendChild(bodyNode);
    $('#sheet').hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeSheet() { $('#sheet').hidden = true; document.body.style.overflow = ''; }
  $('#sheet').addEventListener('click', function (e) { if (e.target.dataset.close) closeSheet(); });

  /* ---------------- data layer ---------------- */
  var ADHKAR = null, ADHKAR_P = null;
  var DHIKR = {};
  var QIDX = null, QIDX_P = null;
  var CORPUS = null, CORPUS_P = null;
  var SURA = {};

  function fetchJSON(url, onProgress) {
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 30000);
    var opts = ctrl ? { signal: ctrl.signal } : {};
    return fetch(url, opts).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      var total = parseInt(res.headers.get('content-length') || '0', 10);
      if (!res.body || !onProgress || !res.body.getReader) return res.json();
      var reader = res.body.getReader(), chunks = [], got = 0;
      return (function pump() {
        return reader.read().then(function (r) {
          if (r.done) {
            var buf = new Uint8Array(got), pos = 0;
            chunks.forEach(function (c) { buf.set(c, pos); pos += c.length; });
            return JSON.parse(new TextDecoder('utf-8').decode(buf));
          }
          chunks.push(r.value); got += r.value.length;
          if (total) onProgress(Math.min(got / total, 1));
          return pump();
        });
      })();
    }).then(function (d) { clearTimeout(timer); return d; },
      function (e) { clearTimeout(timer); throw e; });
  }

  function loadAdhkar(onProgress) {
    if (ADHKAR) return Promise.resolve(ADHKAR);
    if (!ADHKAR_P) {
      ADHKAR_P = fetchJSON('data/adhkar.json', onProgress).then(function (d) {
        ADHKAR = d;
        d.sections.forEach(function (s) {
          var list = s.items || [];
          if (s.groups) s.groups.forEach(function (g) { list = list.concat(g.items); });
          list.forEach(function (it) { DHIKR[it.id] = { item: it, section: s }; });
        });
        return d;
      }, function (e) { ADHKAR_P = null; throw e; });
    }
    return ADHKAR_P;
  }

  function loadQIndex() {
    if (QIDX) return Promise.resolve(QIDX);
    if (!QIDX_P) {
      QIDX_P = fetchJSON('data/quran-index.json').then(function (d) {
        QIDX = d.surahs; return QIDX;
      }, function (e) { QIDX_P = null; throw e; });
    }
    return QIDX_P;
  }

  function loadSurah(n, onProgress) {
    if (SURA[n]) return Promise.resolve(SURA[n]);
    return fetchJSON('data/surahs/' + n + '.json', onProgress).then(function (d) { SURA[n] = d; return d; });
  }

  function loadCorpus(onProgress) {
    if (CORPUS) return Promise.resolve(CORPUS);
    if (!CORPUS_P) {
      CORPUS_P = fetchJSON('data/quran.json', onProgress).then(function (d) {
        CORPUS = d.surahs.map(function (s) {
          return { n: s.n, name: s.name, ayat: s.ayat.map(function (t, i) { return { a: i + 1, t: t, n: norm(t) }; }) };
        });
        return CORPUS;
      }, function (e) { CORPUS_P = null; throw e; });
    }
    return CORPUS_P;
  }

  /* ---------------- loading / error views ---------------- */
  function loadCard(msg) {
    return '<div class="load-card"><div class="spinner"></div><p>' + esc(msg) + '</p>' +
      '<div class="bar"><i id="loadBar" style="width:8%"></i></div></div>';
  }
  function errCard(msg, retryAttr) {
    return '<div class="load-card"><p class="err">' + esc(msg) + '</p>' +
      (retryAttr ? '<button class="btn primary" ' + retryAttr + '>حاول تاني</button>' : '') + '</div>';
  }
  function setBar(pct) {
    var b = $('#loadBar'); if (b) b.style.width = Math.max(8, Math.round(pct * 100)) + '%';
  }

  /* ---------------- router ---------------- */
  function go(hash) { location.hash = hash; }
  window.addEventListener('hashchange', route);

  function route() {
    var h = location.hash.replace(/^#/, '');
    var parts = h.split('/').filter(Boolean);
    var view = $('#view');
    closeSheet();
    window.onscroll = null;
    $('#backBtn').hidden = parts.length === 0;
    window.scrollTo(0, 0);
    if (parts.length === 0) { $('#title').textContent = 'سبحة وأذكار'; renderHome(view); return; }
    if (parts[0] === 's') { renderSection(view, parts[1]); return; }
    if (parts[0] === 'c') { renderCounter(view, parts[1]); return; }
    if (parts[0] === 'q') { if (parts[1]) renderSurah(view, +parts[1], parts[2] ? +parts[2] : 0); else renderQuranList(view); return; }
    if (parts[0] === 'about') { renderAbout(view); return; }
    go('');
  }
  $('#backBtn').addEventListener('click', function () { if (history.length > 1) history.back(); else go(''); });
  $('#settingsBtn').addEventListener('click', openSettings);

  /* ---------------- home ---------------- */
  function renderHome(view) {
    var tiles = [
      { id: 'tasbih', em: '📿', t: 'تسبيح', s: 'سبحة بعدّاد لكل ذكر' },
      { id: 'morning', em: '🌅', t: 'أذكار الصباح', s: 'بعد الفجر إلى الضحى' },
      { id: 'evening', em: '🌙', t: 'أذكار المساء', s: 'بعد العصر إلى المغرب' },
      { id: 'adhkar', em: '🤍', t: 'أذكار', s: 'أذكار اليوم والليلة' },
      { id: 'dua', em: '🤲', t: 'أدعية', s: 'من القرآن والسنة' }
    ];
    var html = '<div class="hero">' +
      '<p class="bism">بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ</p>' +
      '<h2>سبحة وأذكار</h2>' +
      '<p>عدّاد تسبيح لكل ذكر، وأذكار الصباح والمساء، وأدعية، والقرآن الكريم كامل مكتوب — كل ده شغال من غير إنترنت.</p>' +
      '</div><div class="grid">';
    tiles.forEach(function (t) {
      html += '<a class="tile" href="#/s/' + t.id + '"><span class="em">' + t.em + '</span>' +
        '<span class="t">' + t.t + '</span><span class="s">' + t.s + '</span></a>';
    });
    html += '<a class="tile" href="#/q"><span class="em">📖</span><span class="t">القرآن الكريم</span>' +
      '<span class="s">١١٤ سورة · نص عثماني</span></a>';
    html += '<a class="tile wide" href="#/about"><span class="em">ℹ️</span><span><span class="t">عن التطبيق والمصادر</span>' +
      '<span class="s" style="display:block">مصدر كل نص، وطريقة التثبيت</span></span></a>';
    html += '</div>';
    var lr = state.lastRead;
    if (lr && lr.s) {
      html += '<a class="row" href="#/q/' + lr.s + '/' + (lr.a || 1) + '" style="margin-top:14px">' +
        '<span class="num">' + ar(lr.s) + '</span>' +
        '<span class="body"><span class="t">متابعة القراءة</span>' +
        '<span class="s">' + esc(lr.name || 'سورة') + ' — الآية ' + ar(lr.a || 1) + '</span></span>' +
        '<span class="chev"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span></a>';
    }
    view.innerHTML = html;
  }

  /* ---------------- section ---------------- */
  function renderSection(view, id) {
    var titles = { tasbih: 'تسبيح', morning: 'أذكار الصباح', evening: 'أذكار المساء', adhkar: 'أذكار', dua: 'أدعية' };
    $('#title').textContent = titles[id] || 'أذكار';
    if (!ADHKAR) {
      view.innerHTML = loadCard('جارٍ تحميل الأذكار…');
      loadAdhkar(setBar).then(function () { if (location.hash.indexOf('#/s/' + id) === 0) renderSection(view, id); })
        .catch(function () {
          view.innerHTML = errCard('مش قادر أحمّل الأذكار. اتأكد من النت وحاول تاني.', 'data-retry="section:' + id + '"');
          var b = view.querySelector('[data-retry]');
          if (b) b.addEventListener('click', function () { renderSection(view, id); });
        });
      return;
    }
    var sec = ADHKAR.sections.filter(function (s) { return s.id === id; })[0];
    if (!sec) { go(''); return; }
    var html = '<div class="section-head"><div class="src"><b>المصدر:</b> ' + esc(sec.source) + '</div></div>';
    if (sec.groups) {
      sec.groups.forEach(function (g) {
        html += '<h3 class="group-title">' + esc(g.title) + '</h3><div class="list">';
        g.items.forEach(function (it) { html += dhikrCard(it); });
        html += '</div>';
      });
    } else {
      html += '<div class="list">';
      sec.items.forEach(function (it) { html += dhikrCard(it); });
      html += '</div>';
    }
    view.innerHTML = html;
  }

  function dhikrCard(it) {
    var c = state.counters[it.id];
    var counted = c && c.n ? '<span class="chip">عدّيت ' + c.n + '</span>' : '';
    var ref = it.ref ? '<span class="chip ref">' + esc(it.ref) + '</span>' : '';
    var src = it.src ? '<span class="chip ref">' + esc(it.src) + '</span>' : '';
    var count = it.count && it.count > 1 ? '<span class="chip">' + it.count + ' مرة</span>' : '';
    return '<div class="card">' +
      '<p class="dhikr-text">' + esc(it.text) + '</p>' +
      '<div class="meta">' + count + counted + ref + src + '</div>' +
      '<div class="card-actions">' +
      '<button class="btn primary block" data-counter="' + it.id + '">📿 سبّح</button>' +
      '</div></div>';
  }

  /* ---------------- counter ---------------- */
  var counterState = null;

  function getCounter(id) {
    var it = DHIKR[id] && DHIKR[id].item;
    var c = state.counters[id] || {};
    return { id: id, n: c.n || 0, t: (c.t === undefined ? (it ? it.count : 0) : c.t) };
  }
  function setCounter(c) { state.counters[c.id] = { n: c.n, t: c.t }; save(); }

  function renderCounter(view, id) {
    if (!ADHKAR) {
      $('#title').textContent = 'تسبيح';
      view.innerHTML = loadCard('جارٍ التحميل…');
      loadAdhkar(setBar).then(function () { renderCounter(view, id); }).catch(function () {
        view.innerHTML = errCard('مش قادر أحمّل البيانات. اتأكد من النت وحاول تاني.', 'data-retry="1"');
        var b = view.querySelector('[data-retry]');
        if (b) b.addEventListener('click', function () { renderCounter(view, id); });
      });
      return;
    }
    var entry = DHIKR[id];
    if (!entry) { go(''); return; }
    var it = entry.item;
    $('#title').textContent = entry.section.title;
    counterState = getCounter(id);

    var html = '<div class="counter-wrap">';
    html += '<div class="counter-text"><p>' + esc(it.text) + '</p>' +
      (it.ref ? '<div class="ref">' + esc(it.ref) + '</div>' : '') + '</div>';
    html += '<button class="tap-area" id="tapArea" aria-label="عدّ">' +
      '<svg class="ring" viewBox="0 0 120 120"><circle class="track" cx="60" cy="60" r="54"/>' +
      '<circle class="bar" id="ringBar" cx="60" cy="60" r="54"/></svg>' +
      '<span class="tap-inner"><span class="count" id="countNum">0</span>' +
      '<span class="hint" id="countHint">دوس على الدايرة</span></span></button>';
    html += '<div class="progress-line" id="progLine"></div>';
    html += '<div class="counter-actions">' +
      '<button class="btn" id="resetBtn">↺ تصفير</button>' +
      '<button class="btn primary" id="targetBtn">🔢 العدد</button>' +
      '</div></div>';
    view.innerHTML = html;

    $('#tapArea').addEventListener('click', increment);
    $('#resetBtn').addEventListener('click', function () {
      counterState.n = 0; setCounter(counterState); paintCounter(false); toast('اتصفّرت');
    });
    $('#targetBtn').addEventListener('click', openTargetSheet);
    paintCounter(false);
  }

  function paintCounter(animate) {
    var area = $('#tapArea'); if (!area) return;
    var n = counterState.n, t = counterState.t;
    $('#countNum').textContent = String(n);
    var R = 54, C = 2 * Math.PI * R;
    var bar = $('#ringBar');
    bar.style.strokeDasharray = C;
    var pct = t > 0 ? Math.min(n / t, 1) : (n % 33) / 33;
    bar.style.strokeDashoffset = String(C * (1 - pct));
    var done = t > 0 && n >= t;
    area.classList.toggle('done', done);
    $('#countHint').textContent = done ? 'تم بحمد الله ✓' : (n === 0 ? 'دوس على الدايرة' : (t > 0 ? 'من ' + t : 'بدون حد'));
    $('#progLine').textContent = t > 0 ? 'الهدف: ' + t + ' — المتبقي: ' + Math.max(t - n, 0) : 'بدون عدد محدد';
    if (animate) { area.classList.remove('pulse'); void area.offsetWidth; area.classList.add('pulse'); }
  }

  function increment() {
    var wasDone = counterState.t > 0 && counterState.n >= counterState.t;
    counterState.n++;
    setCounter(counterState);
    paintCounter(true);
    buzz(12);
    var nowDone = counterState.t > 0 && counterState.n >= counterState.t;
    if (nowDone && !wasDone) { buzz([25, 60, 25]); toast('تم بحمد الله'); }
  }

  function openTargetSheet() {
    var box = el('div');
    var opts = [
      { label: 'العدد الأصلي للذكر', v: (DHIKR[counterState.id].item.count || 1) },
      { label: '33', v: 33 }, { label: '34', v: 34 }, { label: '100', v: 100 },
      { label: '1000', v: 1000 }, { label: 'بدون حد', v: 0 }
    ];
    opts.forEach(function (o) {
      var row = el('div', 'opt' + (counterState.t === o.v ? ' sel' : ''),
        '<span>' + o.label + '</span><span class="v">' + (o.v ? o.v : '∞') + '</span>');
      row.addEventListener('click', function () {
        counterState.t = o.v; setCounter(counterState); paintCounter(false); closeSheet();
        toast(o.v ? 'العدد: ' + o.v : 'بدون حد');
      });
      box.appendChild(row);
    });
    var row = el('div', 'custom-row');
    var inp = el('input'); inp.type = 'number'; inp.min = '1'; inp.inputMode = 'numeric'; inp.placeholder = 'عدد مخصص';
    var btn = el('button', 'btn primary', 'تم');
    btn.addEventListener('click', function () {
      var v = parseInt(inp.value, 10);
      if (!v || v < 1) { toast('اكتب عدد صحيح'); return; }
      counterState.t = v; setCounter(counterState); paintCounter(false); closeSheet(); toast('العدد: ' + v);
    });
    row.appendChild(inp); row.appendChild(btn); box.appendChild(row);
    openSheet('العدد', box);
  }

  /* ---------------- quran list ---------------- */
  function renderQuranList(view) {
    $('#title').textContent = 'القرآن الكريم';
    if (!QIDX) {
      view.innerHTML = loadCard('جارٍ تحميل قائمة السور…');
      loadQIndex().then(function () { renderQuranList(view); }).catch(function () {
        view.innerHTML = errCard('مش قادر أحمّل قائمة السور. اتأكد من النت وحاول تاني.', 'data-retry="1"');
        var b = view.querySelector('[data-retry]');
        if (b) b.addEventListener('click', function () { renderQuranList(view); });
      });
      return;
    }
    var html = '<div class="search"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16.5 16.5L21 21" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' +
      '<input id="q" type="search" placeholder="ابحث في آيات القرآن" enterkeyhint="search" autocomplete="off"></div>';
    html += '<div id="qResults"></div><div id="qList" class="list">';
    QIDX.forEach(function (s) {
      html += '<a class="row" href="#/q/' + s.n + '"><span class="num">' + ar(s.n) + '</span>' +
        '<span class="body"><span class="t">سورة ' + esc(s.name) + '</span>' +
        '<span class="s">' + ar(s.c) + ' آية</span></span>' +
        '<span class="chev"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span></a>';
    });
    html += '</div>';
    view.innerHTML = html;
    var input = $('#q');
    var timer = null;
    input.addEventListener('input', function () {
      clearTimeout(timer);
      var v = input.value.trim();
      if (!v) { $('#qResults').innerHTML = ''; $('#qList').classList.remove('hidden'); return; }
      timer = setTimeout(function () { searchQuran(v); }, 220);
    });
  }

  function norm(s) {
    return s.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ة/g, 'ه')
      .replace(/\s+/g, ' ').trim();
  }

  function searchQuran(q) {
    var res = $('#qResults'), list = $('#qList');
    list.classList.add('hidden');
    if (!CORPUS) {
      res.innerHTML = loadCard('جارٍ تحميل فهرس البحث لأول مرة…');
      loadCorpus(setBar).then(function () { searchQuran(q); }).catch(function () {
        res.innerHTML = errCard('البحث محتاج تحميل الفهرس مرة واحدة، والتحميل فشل. حاول تاني.', 'data-retry="1"');
        var b = res.querySelector('[data-retry]');
        if (b) b.addEventListener('click', function () { searchQuran(q); });
      });
      return;
    }
    var nq = norm(q), out = [];
    if (nq.length < 2) { res.innerHTML = '<p class="empty">اكتب كلمتين على الأقل</p>'; return; }
    for (var i = 0; i < CORPUS.length && out.length < 80; i++) {
      var s = CORPUS[i];
      for (var j = 0; j < s.ayat.length && out.length < 80; j++) {
        var idx = s.ayat[j].n.indexOf(nq);
        if (idx >= 0) out.push({ s: s, a: s.ayat[j], idx: idx });
      }
    }
    if (!out.length) { res.innerHTML = '<p class="empty">مفيش آية فيها «' + esc(q) + '»</p>'; return; }
    var html = '<p class="empty" style="padding:6px 0">' + out.length + ' نتيجة</p><div class="list">';
    out.forEach(function (o) {
      var pre = o.a.t.slice(0, Math.max(0, o.idx - 12)), hit = o.a.t.substr(o.idx, nq.length), post = o.a.t.slice(o.idx + nq.length);
      html += '<a class="row" href="#/q/' + o.s.n + '/' + o.a.a + '"><span class="body">' +
        '<span class="t" style="font-family:\'Noto Naskh Arabic\',serif">…' + esc(pre) + '<mark>' + esc(hit) + '</mark>' + esc(post.slice(0, 90)) + '…</span>' +
        '<span class="s">سورة ' + esc(o.s.name) + ' — الآية ' + ar(o.a.a) + '</span></span></a>';
    });
    res.innerHTML = html + '</div>';
  }

  /* ---------------- surah reader ---------------- */
  function renderSurah(view, n, aya) {
    var name = 'سورة';
    if (QIDX && QIDX[n - 1]) name = 'سورة ' + QIDX[n - 1].name;
    $('#title').textContent = name;
    if (!SURA[n]) {
      view.innerHTML = loadCard('جارٍ تحميل ' + name + '…');
      loadSurah(n, setBar).then(function (s) { drawSurah(view, s, aya); })
        .catch(function () {
          view.innerHTML = errCard('مش قادر أحمّل ' + name + '. اتأكد من النت وحاول تاني.', 'data-retry="1"');
          var b = view.querySelector('[data-retry]');
          if (b) b.addEventListener('click', function () { renderSurah(view, n, aya); });
        });
      return;
    }
    drawSurah(view, SURA[n], aya);
  }

  function drawSurah(view, s, aya) {
    $('#title').textContent = 'سورة ' + s.name;
    var html = '<div class="reader-tools">' +
      '<button class="btn" id="fMinus">أ−</button>' +
      '<button class="btn" id="fPlus">أ+</button></div>';
    if (s.n !== 1 && s.n !== 9) html += '<div class="basmala">بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ</div>';
    html += '<div class="card"><p style="margin:0">';
    s.ayat.forEach(function (t, i) {
      html += '<span class="aya" id="a' + (i + 1) + '">' + esc(t) + '</span>' +
        '<span class="aya-num">' + ar(i + 1) + '</span> ';
    });
    html += '</p></div>';
    html += '<div class="card-actions" style="margin-top:14px">' +
      (s.n < 114 ? '<button class="btn block" id="nextS">السورة التالية ←</button>' : '') +
      (s.n > 1 ? '<button class="btn block" id="prevS">→ السورة السابقة</button>' : '') + '</div>';
    view.innerHTML = html;

    $('#fMinus').addEventListener('click', function () { setFont(state.fs - 1); });
    $('#fPlus').addEventListener('click', function () { setFont(state.fs + 1); });
    if ($('#nextS')) $('#nextS').addEventListener('click', function () { go('#/q/' + (s.n + 1)); });
    if ($('#prevS')) $('#prevS').addEventListener('click', function () { go('#/q/' + (s.n - 1)); });

    state.lastRead = { s: s.n, a: aya || 1, name: s.name }; save();
    if (aya) {
      var target = $('#a' + aya);
      if (target) {
        setTimeout(function () {
          target.scrollIntoView({ block: 'center' });
          target.style.background = 'color-mix(in srgb, var(--gold) 28%, transparent)';
          setTimeout(function () { target.style.background = ''; }, 2600);
        }, 60);
      }
    }
    var ticking = false;
    window.onscroll = function () {
      if (ticking) return;
      ticking = true;
      setTimeout(function () {
        ticking = false;
        var ayas = view.querySelectorAll('.aya');
        var best = 1;
        for (var i = 0; i < ayas.length; i++) {
          if (ayas[i].getBoundingClientRect().top < 140) best = i + 1; else break;
        }
        if (!state.lastRead || state.lastRead.s !== s.n || state.lastRead.a !== best) {
          state.lastRead = { s: s.n, a: best, name: s.name }; save();
        }
      }, 400);
    };
  }

  function setFont(px) { state.fs = Math.max(14, Math.min(26, px)); save(); applyTheme(); }

  /* ---------------- about ---------------- */
  var SOURCES = [
    { name: 'القرآن الكريم', detail: 'نص تنزيل العثماني (Uthmani) — مشروع تنزيل، رخصة المشاع الإبداعي ٣.٠ مع نسبة المصدر', url: 'https://tanzil.net', url_label: 'tanzil.net' },
    { name: 'الأذكار والأدعية', detail: 'حصن المسلم من أذكار الكتاب والسنة — سعيد بن علي بن وهف القحطاني' },
    { name: 'الأذكار النووية', detail: 'الأذكار للإمام يحيى بن شرف النووي — مرجع الأذكار والأدعية الواردة هنا' }
  ];

  function renderAbout(view) {
    $('#title').textContent = 'عن التطبيق';
    var html = '<div class="about">' +
      '<p><b>سبحة وأذكار</b> تطبيق مجاني يعمل بدون إنترنت بعد تثبيته على الموبايل: عدّاد تسبيح لكل ذكر، وأذكار الصباح والمساء، وأذكار اليوم والليلة، وأدعية، والقرآن الكريم كاملًا مكتوبًا.</p>' +
      '<p>مفيش إعلانات، ومفيش تسجيل، ومفيش أي بيانات بتخرج من جهازك. العدّادات وإعداداتك محفوظة على جهازك بس.</p>' +
      '<h3>المصادر</h3>';
    SOURCES.forEach(function (s) {
      var link = s.url ? ' <a href="' + s.url + '" target="_blank" rel="noopener">' + esc(s.url_label || s.url) + '</a>' : '';
      html += '<div class="src-card"><b>' + esc(s.name) + '</b><span>' + esc(s.detail) + link + '</span></div>';
    });
    html += '<h3>الاستخدام</h3>' +
      '<p>من أي ذكر اضغط «سبّح» تفتح السبحة. دوس على الدايرة عشان تعد، وزر «تصفير» يرجّع العدّاد من الأول، وزر «العدد» بيخليك تحدد العدد اللي عايز توصله (33، 100، 1000، أو عدد مخصص).</p>' +
      '<p>القرآن بيتحمّل سورة سورة أول مرة تفتحها، وبعد كده بتفضل محفوظة على جهازك وتفتح من غير نت.</p>' +
      '<h3>التثبيت على الأندرويد</h3>' +
      '<p>افتح اللينك من كروم، وبعدين من قائمة النقط الثلاثة اختار «إضافة إلى الشاشة الرئيسية» أو «تثبيت التطبيق». بعد كده يفتح من غير نت.</p>' +
      '<div class="install-banner" id="installBox"><p>تقدر تثبّت التطبيق على الشاشة الرئيسية وتستخدمه من غير إنترنت.</p>' +
      '<button class="btn primary" id="installBtn">تثبيت</button></div>' +
      '</div>';
    view.innerHTML = html;
    var ib = $('#installBtn');
    if (deferredPrompt) {
      ib.addEventListener('click', function () {
        deferredPrompt.prompt();
        deferredPrompt.userChoice.then(function () { deferredPrompt = null; });
      });
    } else {
      ib.textContent = 'من قائمة كروم';
      ib.addEventListener('click', function () { toast('من قائمة كروم: إضافة إلى الشاشة الرئيسية'); });
    }
  }

  /* ---------------- settings ---------------- */
  function openSettings() {
    var box = el('div');
    box.appendChild(el('h3', 'group-title', 'المظهر'));
    var seg = el('div', 'seg');
    [['auto', 'تلقائي'], ['light', 'فاتح'], ['dark', 'غامق']].forEach(function (t) {
      var b = el('button', state.theme === t[0] ? 'on' : '', t[1]);
      b.addEventListener('click', function () {
        state.theme = t[0]; save(); applyTheme();
        Array.prototype.forEach.call(seg.children, function (c) { c.classList.remove('on'); });
        b.classList.add('on');
      });
      seg.appendChild(b);
    });
    box.appendChild(seg);

    box.appendChild(el('h3', 'group-title', 'حجم الخط'));
    var seg2 = el('div', 'seg');
    [['صغير', 15], ['متوسط', 17], ['كبير', 20], ['أكبر', 23]].forEach(function (f) {
      var b = el('button', state.fs === f[1] ? 'on' : '', f[0]);
      b.addEventListener('click', function () {
        setFont(f[1]);
        Array.prototype.forEach.call(seg2.children, function (c) { c.classList.remove('on'); });
        b.classList.add('on');
      });
      seg2.appendChild(b);
    });
    box.appendChild(seg2);

    box.appendChild(el('h3', 'group-title', 'العدّادات'));
    var reset = el('div', 'opt', '<span>تصفير كل العدّادات</span><span class="v">مسح</span>');
    reset.addEventListener('click', function () {
      state.counters = {}; save(); closeSheet(); toast('اتصفّرت كل العدّادات');
    });
    box.appendChild(reset);
    var about = el('div', 'opt', '<span>عن التطبيق والمصادر</span><span class="v">←</span>');
    about.addEventListener('click', function () { closeSheet(); go('#/about'); });
    box.appendChild(about);
    openSheet('الإعدادات', box);
  }

  /* ---------------- delegated clicks ---------------- */
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-counter]') : null;
    if (t) { go('#/c/' + t.getAttribute('data-counter')); }
  });

  /* ---------------- install prompt ---------------- */
  var deferredPrompt = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); deferredPrompt = e;
  });

  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeSheet(); });

  /* ---------------- boot ---------------- */
  // 1) paint the UI immediately (no network needed for the shell/home)
  route();
  // 2) register the service worker right away so the shell is cached even if data fails
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () { });
  }
  // 3) warm the small adhkar file in the background
  loadAdhkar().then(function () {
    if (location.hash.indexOf('#/s/') === 0 || location.hash.indexOf('#/c/') === 0) route();
  }).catch(function () { });
})();
