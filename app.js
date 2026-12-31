/* ============================================================================
 *  إعدادات التطبيق — عدّل هنا فقط
 * ----------------------------------------------------------------------------
 *  لا يوجد "رابط Endpoint" تلصقه: دوال Telegram Serverless تُستدعى بالاسم عبر
 *  Telegram.WebApp.Serverless.call، وذلك فقط عندما تكون هذه الملفات مرفوعة في
 *  BotFather → Serverless → Mini App Files (العنوان https://app<id>.tgcloud.ai/).
 *  في أي مكان آخر (مثل GitHub Pages) يعمل التطبيق تلقائياً بوضع المحاكاة.
 * ========================================================================== */
const CONFIG = {
  BOT_USERNAME: 'QuranMini_bot',     // يوزر البوت بدون @ (لرابط الدعوة)
  MODE: 'auto',                      // 'auto' أو 'demo' لإجبار المحاكاة
  API: 'https://api.alquran.cloud/v1',
  TEXT_EDITION: 'quran-uthmani',
  AUDIO_EDITION: 'ar.alafasy',
  SYNC_SECONDS: 20,
};

(function () {
  'use strict';

  const tg = window.Telegram && window.Telegram.WebApp;
  const LIVE = CONFIG.MODE === 'auto' && !!(tg && tg.initData && tg.Serverless) &&
    location.hostname.endsWith('.tgcloud.ai');

  const JUZ_PAGES = [1,22,42,62,82,102,121,142,162,182,201,222,242,262,282,302,322,342,362,382,402,422,442,462,482,502,522,542,562,582];

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const ar = (n) => Number(n).toLocaleString('ar-EG', { useGrouping: false });

  // التخزين المحلي قد يكون محجوباً في بعض البيئات
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); }
      catch (e) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* تجاهل */ }
    },
  };

  /* ---------- تيليغرام: ثيم واهتزاز ---------- */
  if (tg) {
    tg.ready();
    tg.expand();
  }
  function haptic(kind) {
    const h = tg && tg.HapticFeedback;
    if (!h) return;
    try {
      if (kind === 'success' || kind === 'error') h.notificationOccurred(kind);
      else h.impactOccurred(kind || 'light');
    } catch (e) { /* إصدار قديم */ }
  }

  let toastTimer;
  function toast(message) {
    $('toast').textContent = message;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
  }

  /* ---------- النوافذ ---------- */
  function openSheet(title, actions) {
    $('sheetTitle').textContent = title;
    const box = $('sheetActions');
    box.replaceChildren();
    actions.forEach(([label, run]) => {
      const b = el('button', 'btn', label);
      b.onclick = () => { $('sheet').hidden = true; haptic(); run(); };
      box.append(b);
    });
    $('sheet').hidden = false;
  }
  document.querySelectorAll('.overlay').forEach((overlay) => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay || e.target.closest('[data-close]')) overlay.hidden = true;
    });
  });

  /* ---------- التبويبات ---------- */
  function showTab(name) {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    $('view-read').hidden = name !== 'read';
    $('view-khatmah').hidden = name !== 'khatmah';
    if (name === 'khatmah' && !room) renderHome();
  }
  document.querySelectorAll('.tab').forEach((t) => {
    t.onclick = () => { haptic(); showTab(t.dataset.tab); };
  });

  /* ======================================================================
   *  المصحف
   * ==================================================================== */
  let currentPage = clampPage(store.get('quran.lastPage', 1));
  let ayahs = [];
  let loadToken = 0;
  const player = new Audio();
  let playing = -1;

  function clampPage(n) { return Math.min(604, Math.max(1, parseInt(n, 10) || 1)); }

  async function api(path) {
    const res = await fetch(CONFIG.API + path);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return (await res.json()).data;
  }

  // نص AlQuran Cloud يضم البسملة إلى الآية الأولى: نفصلها لعرضها في سطر مستقل
  function splitBasmala(a) {
    const text = a.text.replace(/\uFEFF/g, '').trim();
    if (a.numberInSurah === 1 && a.surah.number !== 1 && a.surah.number !== 9) {
      const words = text.split(/\s+/);
      if (words.length > 4 && words[0].startsWith('ب')) {
        return { basmala: words.slice(0, 4).join(' '), text: words.slice(4).join(' ') };
      }
    }
    return { basmala: '', text };
  }

  async function loadPage(n, autoplay) {
    currentPage = clampPage(n);
    const token = ++loadToken;
    stopAudio();
    $('pageInput').value = currentPage;
    $('pageLabel').textContent = 'صفحة ' + ar(currentPage);
    $('prevPage').disabled = currentPage === 1;
    $('nextPage').disabled = currentPage === 604;
    $('page').replaceChildren(el('p', 'muted', 'جارٍ التحميل…'));
    try {
      const data = await api(`/page/${currentPage}/${CONFIG.TEXT_EDITION}`);
      if (token !== loadToken) return;
      ayahs = data.ayahs.map((a) => Object.assign({}, a, splitBasmala(a)));
      renderPage();
      store.set('quran.lastPage', currentPage);
      window.scrollTo(0, 0);
      if (autoplay) playAyah(0);
    } catch (e) {
      if (token !== loadToken) return;
      ayahs = [];
      const retry = el('button', 'btn', 'إعادة المحاولة');
      retry.onclick = () => loadPage(currentPage);
      $('page').replaceChildren(el('p', '', 'تعذّر تحميل الصفحة. تحقق من الاتصال.'), retry);
    }
  }

  function renderPage() {
    const frag = document.createDocumentFragment();
    ayahs.forEach((a, i) => {
      if (a.numberInSurah === 1) frag.append(el('div', 'surah-head', a.surah.name));
      if (a.basmala) frag.append(el('span', 'basmala', a.basmala));
      const span = el('span', 'ayah', a.text + ' ');
      span.dataset.i = i;
      span.append(el('span', 'num', '﴿' + ar(a.numberInSurah) + '﴾'), ' ');
      frag.append(span);
    });
    $('page').replaceChildren(frag);
  }

  $('page').addEventListener('click', (e) => {
    const span = e.target.closest('.ayah');
    if (!span) return;
    const i = Number(span.dataset.i);
    const a = ayahs[i];
    haptic();
    const actions = [
      ['تصميم بطاقة قصة', () => openStory(a)],
      ['استمع من هنا', () => playAyah(i)],
      ['نسخ الآية', () => copyText(`${a.text} [${a.surah.name}: ${a.numberInSurah}]`)],
    ];
    if (!player.paused) actions.push(['إيقاف التلاوة', stopAudio]);
    openSheet(`${a.surah.name} · آية ${ar(a.numberInSurah)}`, actions);
  });

  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast('تم النسخ'); }
    catch (e) { toast('تعذّر النسخ'); }
  }

  /* ---------- التلاوة ---------- */
  const audioCache = {};
  function highlight(i) {
    document.querySelectorAll('.ayah').forEach((s) => s.classList.toggle('active', Number(s.dataset.i) === i));
  }
  function stopAudio() {
    player.pause();
    playing = -1;
    highlight(-1);
  }
  async function playAyah(i) {
    const page = currentPage;
    try {
      if (!audioCache[page]) {
        const data = await api(`/page/${page}/${CONFIG.AUDIO_EDITION}`);
        audioCache[page] = data.ayahs.map((a) => a.audio);
      }
      if (page !== currentPage || !audioCache[page][i]) return;
      playing = i;
      highlight(i);
      player.src = audioCache[page][i];
      await player.play();
    } catch (e) {
      toast('تعذّر تشغيل التلاوة. اضغط على الآية مرة أخرى');
    }
  }
  player.addEventListener('ended', () => {
    if (playing < 0) return;
    if (playing + 1 < ayahs.length) playAyah(playing + 1);
    else if (currentPage < 604) loadPage(currentPage + 1, true);
    else stopAudio();
  });

  /* ---------- حجم الخط ---------- */
  const FONT_STEPS = [0.85, 1, 1.15, 1.3, 1.5, 1.75];
  let fontStep = Number(store.get('quran.fontStep', 1));
  function applyFont() {
    fontStep = Math.min(FONT_STEPS.length - 1, Math.max(0, fontStep || 0));
    document.documentElement.style.setProperty('--fs', FONT_STEPS[fontStep]);
    $('fontDown').disabled = fontStep === 0;
    $('fontUp').disabled = fontStep === FONT_STEPS.length - 1;
  }
  function changeFont(delta) {
    haptic();
    fontStep += delta;
    applyFont();
    store.set('quran.fontStep', fontStep);
  }
  $('fontDown').onclick = () => changeFont(-1);
  $('fontUp').onclick = () => changeFont(1);
  applyFont();

  /* ---------- التنقل ---------- */
  $('prevPage').onclick = () => { haptic(); loadPage(currentPage - 1); };
  $('nextPage').onclick = () => { haptic(); loadPage(currentPage + 1); };
  $('pageInput').onchange = (e) => loadPage(e.target.value);
  JUZ_PAGES.forEach((p, i) => $('juzSelect').append(new Option('الجزء ' + ar(i + 1), p)));
  $('juzSelect').onchange = (e) => { if (e.target.value) loadPage(e.target.value); e.target.value = ''; };
  $('surahSelect').onchange = async (e) => {
    const n = e.target.value;
    e.target.value = '';
    if (!n) return;
    try {
      const data = await api(`/surah/${n}/${CONFIG.TEXT_EDITION}`);
      loadPage(data.ayahs[0].page);
    } catch (err) { toast('تعذّر فتح السورة'); }
  };
  api('/surah').then((list) => {
    list.forEach((s) => $('surahSelect').append(new Option(`${ar(s.number)}. ${s.name}`, s.number)));
  }).catch(() => { /* يبقى التنقل بالصفحات متاحاً */ });

  // سحب أفقي كالمصحف: السحب إلى اليمين = الصفحة التالية
  let touchX = null, touchY = null;
  $('page').addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; touchY = e.touches[0].clientY; }, { passive: true });
  $('page').addEventListener('touchend', (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    const dy = e.changedTouches[0].clientY - touchY;
    touchX = null;
    if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 2) loadPage(currentPage + (dx > 0 ? 1 : -1));
  }, { passive: true });

  /* ======================================================================
   *  الخلفية: حقيقية (Serverless) أو محاكاة
   * ==================================================================== */
  function liveCall(name, input) {
    return new Promise((resolve, reject) => {
      tg.Serverless.call(name, input, (err, result) => (err ? reject(err) : resolve(result)));
    });
  }

  const demo = (function () {
    const key = 'quran.demo';
    const load = () => store.get(key, {});
    let memory = load();
    const save = () => store.set(key, memory);
    const me = (tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.first_name) || 'أنت';

    function seed(id, title) {
      memory[id] = {
        id, title, cheerCount: 3, lastCheerBy: 'سارة (تجريبي)',
        names: [me, 'أحمد (تجريبي)', 'سارة (تجريبي)'],
        juz: [
          { juz: 1, name: 'أحمد (تجريبي)', isMe: false, done: true },
          { juz: 2, name: 'أحمد (تجريبي)', isMe: false, done: false },
          { juz: 30, name: 'سارة (تجريبي)', isMe: false, done: true },
        ],
      };
    }
    function view(k) {
      return {
        id: k.id, title: k.title, cheerCount: k.cheerCount, lastCheerBy: k.lastCheerBy,
        juz: k.juz.map((j) => Object.assign({}, j)),
        members: k.names.map((name, i) => ({
          name, isMe: i === 0,
          claimed: k.juz.filter((j) => j.name === name).length,
          done: k.juz.filter((j) => j.name === name && j.done).length,
        })),
      };
    }
    return async function (name, input) {
      if (name === 'createKhatmah') {
        const id = Math.random().toString(36).slice(2, 12).padEnd(10, '0');
        seed(id, input.title);
        save();
        return view(memory[id]);
      }
      if (!memory[input.id]) seed(input.id, 'حلقة تجريبية');
      const k = memory[input.id];
      if (name === 'updateJuz') {
        const found = k.juz.find((j) => j.juz === input.juz);
        if (input.action === 'claim' && !found) k.juz.push({ juz: input.juz, name: me, isMe: true, done: false });
        if (input.action === 'done' && found) found.done = true;
        if (input.action === 'release') k.juz = k.juz.filter((j) => j.juz !== input.juz);
      }
      if (name === 'sendCheer') { k.cheerCount += 1; k.lastCheerBy = me; }
      save();
      return view(k);
    };
  })();

  const backend = (name, input) => (LIVE ? liveCall(name, input) : demo(name, input));

  /* ======================================================================
   *  الختمة
   * ==================================================================== */
  let room = null;
  let busy = 0;
  const listKey = LIVE ? 'quran.rooms' : 'quran.rooms.demo';

  function remember(k) {
    const list = store.get(listKey, []).filter((r) => r.id !== k.id);
    list.unshift({ id: k.id, title: k.title });
    store.set(listKey, list.slice(0, 20));
  }

  function renderHome() {
    $('khHome').hidden = false;
    $('khRoom').hidden = true;
    const ul = $('khList');
    ul.replaceChildren();
    const list = store.get(listKey, []);
    if (!list.length) ul.append(el('li', 'muted', 'لا توجد حلقات بعد'));
    list.forEach((r) => {
      const li = el('li');
      const b = el('button', '', r.title);
      b.onclick = () => request('getKhatmah', { id: r.id });
      li.append(b);
      ul.append(li);
    });
  }

  // كل طلبات الخلفية تمر من هنا، بالترتيب حتى لا تضيع ضغطة أثناء المزامنة
  let queue = Promise.resolve();
  function request(name, input, quiet) {
    if (quiet && busy) return Promise.resolve(false);
    busy += 1;
    const run = queue.then(() => perform(name, input, quiet)).finally(() => { busy -= 1; });
    queue = run;
    return run;
  }

  async function perform(name, input, quiet) {
    const before = room;
    try {
      const data = await backend(name, input);
      // إن غادر المستخدم الحلقة أثناء المزامنة الصامتة فلا نعيده إليها
      if (quiet && room !== before) return false;
      const cheered = before && before.id === data.id && data.cheerCount > before.cheerCount;
      // نحتفل لحظة اكتمال الأجزاء الثلاثين، أو عند أول فتح لحلقة مكتملة
      const complete = (k) => k.juz.filter((j) => j.done).length === 30;
      const celebrate = complete(data) && !(before && before.id === data.id && complete(before));
      room = data;
      remember(data);
      renderRoom();
      if (cheered || celebrate) sparkle();
      return true;
    } catch (err) {
      if (!quiet) {
        haptic('error');
        toast(err.type === 'ENDPOINT_ERROR' ? err.message : 'تعذّر الاتصال بالخادم');
      }
      return false;
    }
  }

  function renderRoom() {
    $('khHome').hidden = true;
    $('khRoom').hidden = false;
    const done = room.juz.filter((j) => j.done).length;
    $('roomTitle').textContent = room.title;
    $('roomBar').style.width = (done / 30) * 100 + '%';
    $('roomStats').textContent = `تم ${ar(done)} من ${ar(30)} جزءاً · المشاركون: ${ar(room.members.length)}`;
    $('roomCheer').textContent = room.cheerCount
      ? `✨ ${ar(room.cheerCount)} تشجيع · آخرها من ${room.lastCheerBy}` : 'كن أول من يشجّع';

    $('khatmDone').hidden = done < 30;

    const grid = $('juzGrid');
    grid.replaceChildren();
    for (let n = 1; n <= 30; n++) {
      const claim = room.juz.find((j) => j.juz === n);
      const cls = !claim ? '' : claim.done ? ' done' : claim.isMe ? ' mine' : ' taken';
      const b = el('button', 'juz' + cls, ar(n));
      b.append(el('small', '', claim ? (claim.done ? '✓ ' : '') + claim.name : ''));
      b.onclick = () => juzMenu(n, claim);
      grid.append(b);
    }

    const ul = $('memberList');
    ul.replaceChildren();
    room.members.forEach((m) => {
      const li = el('li');
      li.append(el('span', '', m.name + (m.isMe && m.name !== 'أنت' ? ' (أنت)' : '')),
        el('span', 'muted', `${ar(m.done)} / ${ar(m.claimed)} أجزاء`));
      ul.append(li);
    });
  }

  function juzMenu(n, claim) {
    haptic();
    const id = room.id;
    const act = (action) => async () => {
      if (await request('updateJuz', { id, juz: n, action })) haptic('success');
    };
    const actions = [['اقرأ هذا الجزء', () => { showTab('read'); loadPage(JUZ_PAGES[n - 1]); }]];
    if (!claim) actions.unshift(['احجز هذا الجزء', act('claim')]);
    else if (claim.isMe && !claim.done) actions.unshift(['أتممت قراءته', act('done')], ['ألغِ حجزي', act('release')]);
    openSheet('الجزء ' + ar(n), actions);
  }

  function sparkle() {
    haptic('success');
    for (let i = 0; i < 28; i++) {
      const s = el('span', 'spark', i % 2 ? '✦' : '✨');
      s.style.left = Math.random() * 100 + '%';
      s.style.fontSize = 12 + Math.random() * 20 + 'px';
      s.style.animationDelay = Math.random() * 0.5 + 's';
      $('sparks').append(s);
      setTimeout(() => s.remove(), 2500);
    }
  }

  $('khCreate').onclick = async () => {
    const title = $('khTitle').value.trim();
    if (!title) { toast('اكتب اسماً للحلقة'); return; }
    $('khCreate').disabled = true;
    if (await request('createKhatmah', { title })) { $('khTitle').value = ''; haptic('success'); }
    $('khCreate').disabled = false;
  };
  // ختمة جديدة: حلقة جديدة بالاسم نفسه، ثم يُدعى إليها المشاركون
  $('newRound').onclick = async () => {
    if (!room) return;
    haptic();
    const button = $('newRound');
    button.disabled = true;
    const title = (room.title.replace(/ \(جديدة\)$/, '').slice(0, 50)) + ' (جديدة)';
    if (await request('createKhatmah', { title })) {
      window.scrollTo(0, 0);
      toast('أُنشئت الحلقة. اضغط «دعوة» لمشاركة رابطها');
    }
    button.disabled = false;
  };
  $('khBack').onclick = () => { room = null; renderHome(); };
  $('syncBtn').onclick = async () => {
    haptic();
    if (room && await request('getKhatmah', { id: room.id })) toast('تمت المزامنة');
  };
  $('cheerBtn').onclick = () => { if (room) request('sendCheer', { id: room.id }); };

  $('inviteBtn').onclick = () => {
    if (!room) return;
    if (CONFIG.BOT_USERNAME === 'YOUR_BOT_USERNAME') {
      toast('ضع يوزر البوت في CONFIG داخل app.js أولاً');
      return;
    }
    const link = `https://t.me/${CONFIG.BOT_USERNAME}?startapp=k_${room.id}`;
    const share = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent('انضم إلى ختمتنا: ' + room.title)}`;
    openSheet('رابط الدعوة', [
      ['مشاركة في تيليغرام', () => {
        if (tg && tg.initData) tg.openTelegramLink(share);
        else window.open(share, '_blank');
      }],
      ['نسخ الرابط', () => copyText(link)],
    ]);
  };

  // مزامنة تلقائية أثناء عرض الحلقة
  setInterval(() => {
    if (LIVE && room && !document.hidden && !$('view-khatmah').hidden) {
      request('getKhatmah', { id: room.id }, true);
    }
  }, CONFIG.SYNC_SECONDS * 1000);

  /* ======================================================================
   *  بطاقة القصة
   * ==================================================================== */
  let storyAyah = null;
  let cardCache = null; // Promise<canvas>

  function openStory(a) {
    storyAyah = a;
    cardCache = null;
    $('storyText').textContent = `﴿ ${a.text} ﴾`;
    $('storyRef').textContent = `${a.surah.name} · الآية ${ar(a.numberInSurah)}`;
    $('story').hidden = false;
    fitCard();
    const fonts = document.fonts ? document.fonts.ready : Promise.resolve();
    fonts.then(() => { fitCard(); prepareCard(); });
  }

  // تصغير الخط حتى تتسع الآية كلها، ثم تحجيم المعاينة حسب الشاشة
  function fitCard() {
    const text = $('storyText');
    const frame = text.parentElement;
    let size = 34;
    text.style.fontSize = size + 'px';
    while (size > 9 && frame.scrollHeight > frame.clientHeight) {
      size -= 1;
      text.style.fontSize = size + 'px';
    }
    const scale = Math.min(1, (window.innerHeight * 0.58) / 640, (window.innerWidth - 40) / 360);
    $('storyCard').style.transform = `scale(${scale})`;
    $('storyStage').style.width = 360 * scale + 'px';
    $('storyStage').style.height = 640 * scale + 'px';
  }

  // نجهّز الصورة مسبقاً لأن iOS يشترط أن تتم المشاركة فور الضغط
  function prepareCard() {
    if (!window.html2canvas) return;
    cardCache = window.html2canvas($('storyCard'), {
      scale: 3,
      backgroundColor: null,
      useCORS: true,
      onclone: (doc) => { doc.getElementById('storyCard').style.transform = 'none'; },
    });
    cardCache.catch(() => { cardCache = null; });
  }

  async function cardCanvas() {
    if (!cardCache) prepareCard();
    if (!cardCache) throw new Error('html2canvas unavailable');
    return cardCache;
  }
  const toBlob = (canvas) => new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('blob'))), 'image/jpeg', 0.9);
  });

  document.querySelectorAll('.swatch').forEach((s) => {
    s.onclick = () => {
      haptic();
      document.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('active', x === s));
      $('storyCard').className = 'story-card ' + s.dataset.bg;
      cardCache = null;
      prepareCard();
    };
  });

  function showPreview(canvas) {
    $('previewImg').src = canvas.toDataURL('image/jpeg', 0.9);
    $('preview').hidden = false;
  }

  $('shareCard').onclick = async () => {
    try {
      const canvas = await cardCanvas();
      const file = new File([await toBlob(canvas)], 'ayah.jpg', { type: 'image/jpeg' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file] });
        haptic('success');
      } else {
        showPreview(canvas);
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      try { showPreview(await cardCanvas()); }
      catch (err) { toast('تعذّر إنشاء الصورة'); }
    }
  };

  $('saveCard').onclick = async () => {
    try {
      const canvas = await cardCanvas();
      const mobile = /iPad|iPhone|Android/.test(navigator.userAgent) || navigator.maxTouchPoints > 1;
      if (mobile) { showPreview(canvas); return; }
      const link = el('a');
      link.href = canvas.toDataURL('image/jpeg', 0.9);
      link.download = `ayah-${storyAyah.surah.number}-${storyAyah.numberInSurah}.jpg`;
      link.click();
    } catch (e) { toast('تعذّر إنشاء الصورة'); }
  };

  $('sendCardBtn').onclick = async () => {
    if (!LIVE) { toast('الإرسال يعمل داخل البوت فقط. استخدم «حفظ»'); return; }
    const button = $('sendCardBtn');
    button.disabled = true;
    try {
      const full = await cardCanvas();
      const small = el('canvas');
      small.width = 720;
      small.height = 1280;
      small.getContext('2d').drawImage(full, 0, 0, 720, 1280);
      const payload = {
        image: small.toDataURL('image/jpeg', 0.85).split(',')[1],
        caption: `${storyAyah.surah.name} · الآية ${ar(storyAyah.numberInSurah)}`,
      };
      const send = async () => {
        await liveCall('sendCard', payload);
        haptic('success');
        toast('أُرسلت البطاقة إلى محادثتك مع البوت');
      };
      // يطلب إذن مراسلة المستخدم إن لم يكن قد بدأ البوت
      if (tg.requestWriteAccess && !tg.initDataUnsafe.user.allows_write_to_pm) {
        await new Promise((resolve) => tg.requestWriteAccess(resolve));
      }
      await send();
    } catch (err) {
      toast(err.type === 'ENDPOINT_ERROR' ? err.message : 'تعذّر الإرسال');
    } finally {
      button.disabled = false;
    }
  };

  window.addEventListener('resize', () => { if (!$('story').hidden) fitCard(); });

  /* ---------- البدء ---------- */
  $('demoBadge').hidden = LIVE;
  loadPage(currentPage);

  const startParam = (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) ||
    new URLSearchParams(location.search).get('tgWebAppStartParam') || '';
  const invite = /^k_([a-z0-9]{10})$/.exec(startParam);
  if (invite) {
    showTab('khatmah');
    request('joinKhatmah', { id: invite[1] });
  }
})();
