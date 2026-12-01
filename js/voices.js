/* ============================================================
   מגלי עולמות — המלצות מצולמות
   ------------------------------------------------------------
   חמישה מטיילים, בקול שלהם. שתי התנהגויות, ורוחב העמוד מחליט:

   מעל 1000 פיקסל  חמשת הסרטונים נכנסים לרוחב העמוד, ולכן שום דבר
                   לא זז בגלילה. רצועה ממורכזת, הכול בשחור-לבן,
                   והסרטון שמתחת לסמן הוא היחיד שנצבע.
   מתחת ל-1000     הם לא נכנסים, ואז נכנס גל הפרספקטיבה: קו נעוץ
                   שנע עם גלילת העמוד, דחיפה ב-Z וסיבוב Y שנגזרים
                   ממהירות הגלילה, והצבע חוזר לפרוסה שבמרכז — מה
                   שהמעבר של הסמן עושה במחשב, המרכז עושה בטלפון.

   שתיהן פותחות אותו נגן אחד, שכבה קבועה שהכרטיס עף אליה.

   הסרטונים מדוברים בעברית והכתוביות עבריות, ולכן בעמוד האנגלי
   הרצועה לא מוצגת וההמלצות בכתב נשארות לבדן.
   ============================================================ */
(function () {
  'use strict';

  if (typeof VOICE_CLIPS === 'undefined' || !VOICE_CLIPS.length) return;

  var row = document.getElementById('vrow'),
      track = document.getElementById('vtrack');
  if (!row || !track) return;

  var CLIPS = VOICE_CLIPS, N = CLIPS.length;

  /* the version is read off this file's own URL, so one bump in index.html
     moves the clips and the subtitles together with everything else */
  var ASSET_V = (function () {
    var el = document.querySelector('script[src*="js/voices.js"]');
    var m = el && el.getAttribute('src').match(/[?&]v=([^&]+)/);
    return m ? m[1] : '';
  })();
  var DIR = 'video/voices/';
  function ver(u) { return ASSET_V ? u + '?v=' + ASSET_V : u; }

  /* every string below comes from a transcript a human edits by hand, so it
     goes in as text. nothing from these files is ever parsed as markup. */
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  var REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var PHONE  = matchMedia('(max-width: 999px)');
  var clamp  = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  var clock  = function (s) { s = Math.max(0, s | 0); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); };

  /* ----------------------------------------------------------------
     the player — one for both, built here because it is chrome, not copy
     ---------------------------------------------------------------- */
  var stageEl = document.createElement('div');
  stageEl.className = 'vstage';
  stageEl.hidden = true;
  stageEl.setAttribute('role', 'dialog');
  stageEl.setAttribute('aria-modal', 'true');
  stageEl.setAttribute('aria-label', 'סרטון המלצה');
  stageEl.innerHTML =
    '<button class="vstage__scrim" type="button" aria-label="סגירה"></button>' +
    '<div class="vstage__panel">' +
      '<video playsinline preload="auto"></video>' +
      '<div class="vstage__veil"></div>' +
      /* the mark rides in the corner of every clip. same URL the header uses,
         with no ?v= on purpose, so it comes out of the cache already warm. */
      '<div class="vstage__who">' +
        '<img class="vstage__mark" src="img/logo-light.png" alt="" width="700" height="425" decoding="async">' +
        '<span class="vstage__line"><span class="vstage__name"></span><span class="vstage__when"></span></span>' +
      '</div>' +
      '<button class="vbtn vstage__close" type="button" aria-label="סגירה">' +
        '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1l10 10M11 1L1 11" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>' +
      '</button>' +
      '<p class="vstage__cap" aria-live="polite"></p>' +
      '<div class="vstage__bar" role="slider" tabindex="0" aria-label="מיקום בסרטון" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">' +
        '<div class="vstage__fill"><span class="vstage__knob"></span></div>' +
      '</div>' +
      '<div class="vstage__row">' +
        '<button class="vbtn" data-k="play" type="button" aria-label="השהיה"><svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="1.5" width="3" height="9"/><rect x="7" y="1.5" width="3" height="9"/></svg></button>' +
        '<button class="vbtn" data-k="mute" type="button" aria-label="השתקה"><svg viewBox="0 0 14 14" aria-hidden="true"><path d="M1 5h2.6L7 2v10L3.6 9H1z"/><path d="M9.3 4.6a3.4 3.4 0 010 4.8" fill="none" stroke="currentColor" stroke-width="1.2"/></svg></button>' +
        '<span class="vstage__t">0:00 / 0:00</span>' +
        '<span class="vstage__spacer"></span>' +
        /* RTL: going back points right, going on points left */
        '<button class="vbtn" data-k="prev" type="button" aria-label="הקול הקודם"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 1.5L8 6l-4.5 4.5z"/></svg></button>' +
        '<button class="vbtn" data-k="next" type="button" aria-label="הקול הבא"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M8.5 1.5L4 6l4.5 4.5z"/></svg></button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(stageEl);

  var scrim = stageEl.querySelector('.vstage__scrim'),
      panel = stageEl.querySelector('.vstage__panel'),
      vid   = stageEl.querySelector('video'),
      cap   = stageEl.querySelector('.vstage__cap'),
      fill  = stageEl.querySelector('.vstage__fill'),
      bar   = stageEl.querySelector('.vstage__bar'),
      tEl   = stageEl.querySelector('.vstage__t'),
      nEl   = stageEl.querySelector('.vstage__name'),
      wEl   = stageEl.querySelector('.vstage__when'),
      bClose= stageEl.querySelector('.vstage__close'),
      bPlay = stageEl.querySelector('[data-k="play"]'),
      bMute = stageEl.querySelector('[data-k="mute"]'),
      bPrev = stageEl.querySelector('[data-k="prev"]'),
      bNext = stageEl.querySelector('[data-k="next"]');

  var ICON_PLAY  = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M10 6L2.5 10.5v-9z"/></svg>';
  var ICON_PAUSE = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="1.5" width="3" height="9"/><rect x="7" y="1.5" width="3" height="9"/></svg>';

  var cur = -1, flight = null, closing = false, lastFocus = null, trackEl = null;

  /* which element the panel flies out of depends on which one is on screen */
  function origin(i) { return PHONE.matches ? tiles[i].el : cards[i]; }

  function load(i) {
    var v = CLIPS[i];
    cur = i;
    nEl.textContent = v.n;
    wEl.textContent = v.w;
    cap.textContent = '';
    bPrev.disabled = i === 0;
    bNext.disabled = i === N - 1;

    /* a fresh <track> each time: text tracks do not survive a src swap cleanly */
    if (trackEl) trackEl.remove();
    vid.src = ver(DIR + v.id + '.mp4');
    trackEl = document.createElement('track');
    trackEl.kind = 'subtitles';
    trackEl.srclang = 'he';
    trackEl.label = 'עברית';
    trackEl.src = ver(DIR + v.id + '.he.vtt');
    vid.appendChild(trackEl);
    trackEl.track.mode = 'hidden';            /* we draw the cues ourselves */
    trackEl.track.addEventListener('cuechange', paint);

    vid.currentTime = 0;
    vid.muted = false;
    vid.play()['catch'](function () {});
    bPlay.innerHTML = ICON_PAUSE;
    bPlay.setAttribute('aria-label', 'השהיה');
  }

  /* the cue goes in as text, never as markup */
  function paint() {
    var c = this.activeCues;
    cap.textContent = '';
    if (c && c.length) {
      var s = document.createElement('span');
      s.textContent = c[0].text;
      cap.appendChild(s);
    }
  }

  function open(i) {
    if (cur >= 0) return;
    lastFocus = document.activeElement;
    quiet(true);

    /* lock the page first, then measure — otherwise the scrollbar vanishing
       under us shifts the card by its own width between measuring and flying */
    var gap = window.innerWidth - document.documentElement.clientWidth;
    document.body.style.overflow = 'hidden';
    if (gap) document.body.style.paddingInlineEnd = gap + 'px';

    var src = origin(i);
    var first = src.getBoundingClientRect();
    src.setAttribute('data-flying', '');

    stageEl.hidden = false;
    load(i);
    bClose.focus({ preventScroll: true });

    var ms = REDUCE ? 1 : 520;
    scrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, fill: 'both', easing: 'ease' });
    closing = false;
    if (REDUCE) return;

    var last = panel.getBoundingClientRect();
    var s = first.width / last.width;
    flight = panel.animate([
      { transformOrigin: 'top left',
        transform: 'translate(' + (first.left - last.left) + 'px,' + (first.top - last.top) + 'px) scale(' + s + ')',
        opacity: .4 },
      { transformOrigin: 'top left', transform: 'none', opacity: 1 }
    ], { duration: ms, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'both' });
  }

  function close() {
    if (cur < 0 || closing) return;
    closing = true;
    var src = origin(cur);

    function done() {
      stageEl.hidden = true;
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
      cap.textContent = '';
      src.removeAttribute('data-flying');
      document.body.style.overflow = '';
      document.body.style.paddingInlineEnd = '';
      /* clear cur first — quiet() asks "is a voice open?" and would otherwise
         be told yes by the voice that has just finished closing */
      cur = -1; closing = false; flight = null;
      quiet(false);
      if (lastFocus) lastFocus.focus({ preventScroll: true });
    }

    scrim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: REDUCE ? 1 : 360, fill: 'both', easing: 'ease' });
    if (REDUCE) { done(); return; }

    /* still flying out? reverse it — the motion stays continuous instead of
       snapping to the end and starting a second animation from there */
    if (flight && flight.playState === 'running') {
      flight.reverse();
      flight.finished.then(done)['catch'](done);
      return;
    }
    var first = src.getBoundingClientRect(), last = panel.getBoundingClientRect();
    var s = first.width / last.width;
    flight = panel.animate([
      { transformOrigin: 'top left', transform: 'none', opacity: 1 },
      { transformOrigin: 'top left',
        transform: 'translate(' + (first.left - last.left) + 'px,' + (first.top - last.top) + 'px) scale(' + s + ')',
        opacity: .4 }
    ], { duration: 420, easing: 'cubic-bezier(.22,.61,.36,1)', fill: 'both' });
    flight.finished.then(done)['catch'](done);
  }

  function step(d) {
    var i = cur + d;
    if (i < 0 || i >= N) return;
    origin(cur).removeAttribute('data-flying');
    origin(i).setAttribute('data-flying', '');
    if (PHONE.matches) setCentre(i);
    panel.animate([{ opacity: .25 }, { opacity: 1 }], { duration: REDUCE ? 1 : 420, easing: 'ease' });
    load(i);
  }

  bClose.addEventListener('click', close);
  scrim.addEventListener('click', close);
  bPrev.addEventListener('click', function () { step(-1); });
  bNext.addEventListener('click', function () { step(1); });
  bPlay.addEventListener('click', function () { if (vid.paused) vid.play(); else vid.pause(); });
  vid.addEventListener('play',  function () { bPlay.innerHTML = ICON_PAUSE; bPlay.setAttribute('aria-label', 'השהיה'); });
  vid.addEventListener('pause', function () { bPlay.innerHTML = ICON_PLAY;  bPlay.setAttribute('aria-label', 'ניגון'); });
  bMute.addEventListener('click', function () {
    vid.muted = !vid.muted;
    bMute.classList.toggle('is-off', vid.muted);
    bMute.setAttribute('aria-label', vid.muted ? 'הפעלת קול' : 'השתקה');
  });
  vid.addEventListener('timeupdate', function () {
    var d = vid.duration || 0;
    fill.style.width = d ? (vid.currentTime / d * 100) + '%' : 0;
    tEl.textContent = clock(vid.currentTime) + ' / ' + clock(d);
    bar.setAttribute('aria-valuenow', d ? Math.round(vid.currentTime / d * 100) : 0);
  });
  vid.addEventListener('ended', function () { if (cur < N - 1) step(1); else close(); });

  /* scrubbing — track the pointer the whole way, not just on release */
  function seek(e) {
    var r = bar.getBoundingClientRect();
    var f = clamp((e.clientX - r.left) / r.width, 0, 1);
    if (vid.duration) vid.currentTime = f * vid.duration;
  }
  bar.addEventListener('pointerdown', function (e) { bar.setPointerCapture(e.pointerId); seek(e); });
  bar.addEventListener('pointermove', function (e) { if (bar.hasPointerCapture(e.pointerId)) seek(e); });
  bar.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault(); e.stopPropagation();
      vid.currentTime = clamp(vid.currentTime + (e.key === 'ArrowLeft' ? -5 : 5), 0, vid.duration || 0);
    }
  });
  document.addEventListener('keydown', function (e) {
    if (stageEl.hidden) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft')  step(1);        /* RTL: left is forward */
    else if (e.key === 'ArrowRight') step(-1);
    else if (e.key === ' ') { e.preventDefault(); bPlay.click(); }
    else if (e.key === 'Tab') {                       /* keep focus inside */
      var f = stageEl.querySelectorAll('button:not([disabled]),[tabindex="0"]');
      if (!f.length) return;
      var a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
  });

  /* ----------------------------------------------------------------
     the wide row
     ---------------------------------------------------------------- */
  var cards = CLIPS.map(function (v, i) {
    var b = document.createElement('button');
    b.className = 'vcard';
    b.type = 'button';
    b.setAttribute('role', 'listitem');
    b.setAttribute('aria-label', 'נגן את ההמלצה של ' + v.n);
    b.innerHTML =
      '<span class="vcard__media">' +
        '<img src="' + ver(DIR + v.id + '.webp') + '" alt="" loading="lazy" decoding="async">' +
        '<video muted loop playsinline preload="none" aria-hidden="true"></video>' +
      '</span>' +
      '<span class="vcard__shade"></span>' +
      '<span class="vcard__cue"><svg viewBox="0 0 9 11" aria-hidden="true"><path d="M9 5.5L0 11V0z"/></svg></span>' +
      '<span class="vcard__len">' + esc(v.len) + '</span>' +
      '<span class="vcard__body">' +
        '<span class="vcard__q">' + esc(v.q) + '</span>' +
        '<span class="vcard__by"><span class="vcard__name">' + esc(v.n) + '</span>' +
        '<span class="vcard__when">' + esc(v.w) + '</span></span>' +
      '</span>';
    b.addEventListener('click', function () { open(i); });
    row.appendChild(b);
    return b;
  });

  function cardLoop(i, go) {
    var v = cards[i].querySelector('video');
    if (go) {
      if (!v.src) v.src = ver(DIR + CLIPS[i].id + '-loop.mp4');
      var p = v.play();
      if (p) p.then(function () { v.setAttribute('data-on', ''); })['catch'](function () {});
    } else {
      v.pause();
      v.removeAttribute('data-on');
    }
  }

  /* a loop costs battery, so it only runs while it is actually on screen —
     and never at all for someone who asked for less motion */
  var seen = [];
  if (!REDUCE && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        var i = cards.indexOf(e.target);
        seen[i] = e.isIntersecting;
        cardLoop(i, e.isIntersecting && cur < 0 && !PHONE.matches);
      });
    }, { rootMargin: '120px', threshold: 0.25 });
    cards.forEach(function (c) { io.observe(c); });
  }

  /* ----------------------------------------------------------------
     the phone line — the perspective wave
     ---------------------------------------------------------------- */
  var LERP = 0.08, DIM = 0.40;   /* the two numbers the reference runs on */
  var GAP_K = 0.085;             /* gap as a share of tile width */

  var tStage = track.querySelector('.vtrack__stage'),
      tView  = track.querySelector('.vtrack__view'),
      tRail  = track.querySelector('.vtrack__rail'),
      tName  = track.querySelector('.vtrack__name'),
      tWhen  = track.querySelector('.vtrack__when'),
      tRuler = track.querySelector('.vtrack__ruler');

  var tiles = CLIPS.map(function (v, i) {
    var b = document.createElement('button');
    b.className = 'vtile';
    b.type = 'button';
    b.setAttribute('aria-label', 'נגן את ההמלצה של ' + v.n);
    b.innerHTML =
      '<img src="' + ver(DIR + v.id + '.webp') + '" alt="" loading="lazy" decoding="async">' +
      '<video class="vtile__lp" muted loop playsinline preload="none" aria-hidden="true"></video>' +
      '<span class="vtile__shade"></span>' +
      '<span class="vtile__q">' + esc(v.q) + '</span>';
    b.addEventListener('click', function () { open(i); });
    tRail.appendChild(b);
    return { el: b, img: b.querySelector('img'), lp: b.querySelector('.vtile__lp'),
             tf: '', op: -1, k: -1 };
  });
  CLIPS.forEach(function () {
    var i = document.createElement('i');
    i.setAttribute('role', 'button');
    tRuler.appendChild(i);
  });
  var ticks = [].slice.call(tRuler.children);

  var stageW = 0, stageH = 0, tileW = 0, tileH = 0, gap = 0, pad = 0, total = 0, slack = 0, pin = 0;
  var xs = [], dist = 0, targ = 0, lat = 0, latency = 0;
  var centre = -1, raf = 0, last = 0, dtN = 1, alive = false, running = false;

  var io2 = function (t) { return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t; };
  var L   = function (l) { return 1 - Math.pow(1 - l, dtN); };

  function measure() {
    /* the stage hangs under the fixed header, not under the top of the window */
    var hdr = document.querySelector('.hdr');
    pin = hdr ? hdr.offsetHeight : 0;
    document.documentElement.style.setProperty('--vhdr', pin + 'px');

    if (!PHONE.matches) { track.style.height = ''; return; }

    stageW = tView.clientWidth;
    stageH = tStage.clientHeight;
    var band = tView.clientHeight;
    if (!stageW || !band) return;

    /* with only five voices, slivers would hide the faces and leave the line
       shorter than the stage, with nowhere to travel */
    tileH = Math.round(band * 0.74);
    tileW = Math.round(tileH * 9 / 16);
    if (tileW > stageW * 0.8) { tileW = Math.round(stageW * 0.8); tileH = Math.round(tileW * 16 / 9); }
    gap = Math.round(tileW * GAP_K);
    /* half a stage of air at each end, so the first and last voice can reach
       the middle. without it the opening voice is never the centred one. */
    pad = Math.max(0, (stageW - tileW) / 2);
    total = N * tileW + (N - 1) * gap + 2 * pad;

    /* the line is LTR geometry on an RTL page, so voice 1 is laid at the far
       right and the traverse runs right to left, the way the page reads */
    xs = [];
    for (var i = 0; i < N; i++) xs[i] = total - pad - (i * (tileW + gap)) - tileW;

    slack = Math.max(0, total - stageW);
    track.style.height = '';

    tiles.forEach(function (t, i) {
      t.el.style.left = xs[i] + 'px';
      t.el.style.width = tileW + 'px';
      t.el.style.height = tileH + 'px';
      t.el.style.marginTop = (-tileH / 2) + 'px';
    });
    targ = at(centre < 0 ? 0 : centre);
    dist = targ; lat = targ; latency = 0;
    kick();
  }

  /* where the line has to stand for voice i to be the centred one */
  function at(i) {
    if (slack <= 0) return (total - stageW) / 2;
    return clamp(xs[i] + tileW / 2 - stageW / 2, 0, slack);
  }
  function nearest(x) {
    var best = 0, bd = 1e9;
    for (var i = 0; i < N; i++) {
      var d = Math.abs(at(i) - x);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  function frame(now) {
    raf = 0;
    dtN = clamp((now - last) / 16.667, 0.2, 3); last = now;
    var moving = false;

    var d = targ - dist;
    if (REDUCE || Math.abs(d) < 0.5) dist = targ; else { dist += d * L(LERP); moving = true; }

    /* the slow follower. the gap between it and the target IS the scroll
       speed, and that is what the wave is made of. */
    var g = 0, rot = 0;
    if (!REDUCE) {
      lat += (targ - lat) * L(0.08);
      var r = targ - lat;
      latency += (r - latency) * L(0.08);
      if (Math.abs(latency) < 0.05 && Math.abs(r) < 0.05) latency = 0; else moving = true;
      var span = stageW < 820 ? 260 : 500;
      g = Math.min(Math.abs(latency) / span, 1);
      rot = -0.4 * clamp(latency / (span / 1.7), -1.7, 1.7);
    } else { lat = targ; latency = 0; }

    var mid = dist + stageW / 2, best = 0, bd = 1e9;
    for (var i = 0; i < N; i++) {
      var dd = Math.abs(xs[i] + tileW / 2 - mid);
      if (dd < bd) { bd = dd; best = i; }
    }
    if (best !== centre) setCentre(best);

    var H = stageW < 820 ? stageW * 0.8 : 500 * stageW / 1660, half = stageW / 2;
    tRail.style.transform = 'translate3d(' + (-dist).toFixed(2) + 'px,0,0)';

    for (var j = 0; j < N; j++) {
      var t = tiles[j], sx = xs[j] - dist;
      if (sx + tileW < -stageW * 0.4 || sx > stageW * 1.4) {
        if (t.op !== 0) { t.op = 0; t.el.style.opacity = '0'; }
        continue;
      }
      if (!t.lp.src && !REDUCE) t.lp.src = ver(DIR + CLIPS[j].id + '-loop.mp4');

      var z = 0;
      if (g > 0) {
        var k = Math.abs(sx + tileW / 2 - half);
        if (k < H) z = (H - io2(k / H) * H) * g;
      }
      /* colour returns as a tile comes forward or becomes the centre */
      var cc = Math.min(1, Math.min(z * 0.005, 0.7) + (j === centre ? 1 : 0));
      var op = DIM + (1 - DIM) * cc;
      var tf = 'translate3d(0,0,' + z.toFixed(1) + 'px)' +
               (rot ? ' rotateY(' + rot.toFixed(4) + 'rad)' : '');

      if (tf !== t.tf) { t.tf = tf; t.el.style.transform = tf; }
      if (Math.abs(op - t.op) > 0.004) { t.op = op; t.el.style.opacity = op.toFixed(3); }
      var gs = 1 - cc;
      if (Math.abs(gs - t.k) > 0.01) {
        t.k = gs;
        var f = gs < 0.01 ? 'contrast(1.02) brightness(.96)'
                          : 'grayscale(' + gs.toFixed(2) + ') contrast(1.06) brightness(' + (0.96 - 0.24 * gs).toFixed(2) + ')';
        t.img.style.filter = t.lp.style.filter = f;
      }
    }

    if (moving) kick(); else running = false;
  }

  function kick() {
    if (raf || !alive || !PHONE.matches) return;
    if (!running) { running = true; last = performance.now() - 16.667; }
    raf = requestAnimationFrame(frame);
  }

  function setCentre(i) {
    if (centre >= 0 && tiles[centre]) tiles[centre].el.classList.remove('is-centre');
    centre = i;
    tiles[i].el.classList.add('is-centre');
    ticks.forEach(function (x, n) { x.classList.toggle('on', n === i); });
    tName.textContent = CLIPS[i].n;
    tWhen.textContent = CLIPS[i].w;
    lineLoops();
  }

  /* loops only run where they can be seen, and never while a voice is open */
  function lineLoops() {
    tiles.forEach(function (t, i) {
      var want = alive && cur < 0 && PHONE.matches && !REDUCE && Math.abs(i - centre) <= 1;
      if (want) {
        if (t.lp.paused) t.lp.play().then(function () { t.lp.setAttribute('data-on', ''); })['catch'](function () {});
      } else {
        t.lp.pause();
        t.lp.removeAttribute('data-on');
      }
    });
  }

  /* The stage only animates while it is actually on screen — but "on screen"
     is worked out here, from the track's own box, not left to an observer.
     An IntersectionObserver does not reliably deliver a callback after the
     page jumps thousands of pixels at once (an anchor, a restored position),
     and when it stays quiet the loop never starts and the line never moves. */
  /* ----------------------------------------------------------------
     the finger
     Sideways moves the voices. Up and down is the page's, and the
     stylesheet hands it over with touch-action: pan-y - the browser
     takes every vertical gesture before it ever reaches this code,
     and sends us a pointercancel when it does.
     ---------------------------------------------------------------- */
  var drag = null, moved = 0;

  tView.addEventListener('pointerdown', function (e) {
    if (!PHONE.matches || cur >= 0 || e.button) return;
    drag = { id: e.pointerId, x: e.clientX, d0: targ, lt: e.timeStamp, v: 0, held: false };
    moved = 0;
    kick();
  });

  tView.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.x;
    moved = Math.max(moved, Math.abs(dx));
    /* The pointer is only captured once the finger has really set off. Capture
       it on the first touch and the click that follows a plain tap is handed
       to this element instead of the tile under the finger, and the voice
       never opens. */
    if (!drag.held && moved > 8) {
      drag.held = true;
      try { tView.setPointerCapture(drag.id); } catch (err) {}
      tView.classList.add('is-drag');
    }
    var want = drag.d0 - dx;
    /* past either end the line gives rather than stopping dead */
    if (want < 0) want *= 0.35;
    else if (want > slack) want = slack + (want - slack) * 0.35;
    var dt = e.timeStamp - drag.lt;
    if (dt > 0) drag.v = (want - targ) / dt;      /* the line's own px per ms */
    drag.lt = e.timeStamp;
    targ = want;
    kick();
  });

  function release(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    var v = drag.v, drag0 = drag.d0;
    if (drag.held) { try { tView.releasePointerCapture(drag.id); } catch (err) {} }
    tView.classList.remove('is-drag');
    drag = null;
    /* Free momentum is not navigation here: with five voices a quick flick
       crossed four of them and landed on the last, and nobody can aim that.
       So a drag that carried its own weight lands exactly where it was put,
       and only a short, fast flick is read as "one more, please".
       at() falls as the index rises, so a line still gaining ground is on its
       way back towards the first voice. */
    var pitch = tileW + gap;
    var pulled = Math.abs(targ - drag0);
    var base = nearest(clamp(targ, 0, slack));
    var step = (pulled < pitch * 0.5 && Math.abs(v) > 0.35) ? (v > 0 ? -1 : 1) : 0;
    targ = at(Math.max(0, Math.min(N - 1, base + step)));
    kick();
  }
  tView.addEventListener('pointerup', release);
  tView.addEventListener('pointercancel', release);
  tView.addEventListener('lostpointercapture', release);

  /* a drag is not a tap, so the tile under the finger must not open */
  tView.addEventListener('click', function (e) {
    if (moved > 8) { e.preventDefault(); e.stopPropagation(); }
    moved = 0;
  }, true);

  /* the ruler is a control, not only a readout */
  tRuler.addEventListener('click', function (e) {
    var i = ticks.indexOf(e.target);
    if (i < 0) return;
    targ = at(i);
    kick();
  });

  function wake() {
    var r = track.getBoundingClientRect();
    var on = r.bottom > -100 && r.top < window.innerHeight + 100;
    if (on !== alive) { alive = on; lineLoops(); }
    if (alive) kick();
  }

  addEventListener('scroll', wake, { passive: true });
  addEventListener('resize', measure);

  function quiet(stop) {
    if (stop) {
      /* stop them outright — this runs before cur is set, so lineLoops() would
         still believe nothing is open and leave the line running underneath */
      cards.forEach(function (c, i) { cardLoop(i, false); });
      tiles.forEach(function (t) { t.lp.pause(); t.lp.removeAttribute('data-on'); });
    } else {
      if (!REDUCE && !PHONE.matches)
        cards.forEach(function (c, i) { if (seen[i] !== false) cardLoop(i, true); });
      lineLoops();
      kick();
    }
  }

  /* ----------------------------------------------------------------
     language — the clips are spoken in Hebrew and subtitled in Hebrew,
     so the English page keeps the written quotes and nothing else.
     applyLang() in app.js sets html[lang], which is all we need to watch.
     ---------------------------------------------------------------- */
  function langGate() {
    var he = document.documentElement.lang !== 'en';
    row.hidden = !he;
    track.hidden = !he;
    if (!he) {
      if (cur >= 0) close();
      quiet(true);
    } else {
      measure();
      quiet(false);
    }
  }
  new MutationObserver(langGate).observe(document.documentElement, {
    attributes: true, attributeFilter: ['lang']
  });

  PHONE.addEventListener('change', function () { measure(); quiet(false); wake(); });

  langGate();
  measure();
  setCentre(0);
  wake();
})();
