/* ============================================================
   מגלי עולמות — מנוע האתר
   ============================================================ */
(function () {
  'use strict';

  var WA_NUMBER = '972544772010';           // רועי

  /* Web3Forms. This key is MEANT to be public - Web3Forms is a client-side
     service and the key identifies the form, it is not a password. It is
     visible to anyone who views source, by design. */
  var W3F_KEY = 'c931d947-8031-41be-a8ef-7d0ebafbad81';

  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var isMobile = function () { return window.matchMedia('(max-width: 768px)').matches; };

  /* ------------------------------------------------------------
     0b. MEASUREMENT
     A tool-agnostic shim. It counts nothing on its own and sends
     nothing anywhere - it simply hands an event to whichever
     analytics tool happens to be loaded, and stays silent when
     none is. Wiring the events now means the day a tool is added
     is a one-line change, not an archaeology exercise.

     Nothing here identifies a person: no name, no email, no phone.
     Only that something happened.
     ------------------------------------------------------------ */
  function track(name, detail) {
    try {
      if (typeof goatcounter !== 'undefined' && goatcounter.count) {
        goatcounter.count({ path: name, title: name, event: true });
      }
      if (typeof plausible === 'function') { plausible(name, detail ? { props: detail } : undefined); }
      if (typeof umami !== 'undefined' && umami.track) { umami.track(name, detail); }
      if (typeof gtag === 'function') { gtag('event', name, detail || {}); }
    } catch (e) { /* measurement must never break the page */ }
  }

  /* ------------------------------------------------------------
     1. CINEMATIC STAGE
     Each [data-bg] section owns a background frame. Scroll position
     decides which frame is showing and hands over to the next one
     late, on an eased curve, so two frames are never both at half
     strength for long.
     ------------------------------------------------------------ */
  var stage = document.getElementById('stage');
  var sections = [].slice.call(document.querySelectorAll('[data-bg]'));
  var frames = [];      // one per unique image, in scroll order
  var order = [];       // section index -> frame index

  (function buildStage() {
    var seen = {};
    sections.forEach(function (sec) {
      var key = sec.getAttribute('data-bg');
      if (!(key in seen)) {
        seen[key] = frames.length;
        var layer = document.createElement('div');
        layer.className = 'stage__layer';
        var img = document.createElement('img');
        img.alt = '';
        img.decoding = 'async';
        img.dataset.base = key;
        layer.appendChild(img);
        stage.appendChild(layer);
        frames.push({ el: layer, img: img, loaded: false, key: key });
      }
      order.push(seen[key]);
    });
  })();

  /* Backgrounds and frame sequences are fetched by script, so they never
     carried the ?v= that index.html puts on css and js - which meant a
     rebuilt background stayed stale in the browser forever. That is what
     kept the picture jumping: the cached still was 2400x1340 (1.7910) while
     the new frames were 1.7778, and object-fit: cover crops those two
     differently. The version is read off this file's own URL so one bump in
     index.html moves everything together. */
  var ASSET_V = (function () {
    var el = document.querySelector('script[src*="js/app.js"]');
    var m = el && el.getAttribute('src').match(/[?&]v=([^&]+)/);
    return m ? m[1] : '';
  })();
  function ver(url) { return ASSET_V ? url + '?v=' + ASSET_V : url; }

  function srcFor(key) {
    return ver('img/' + key + (isMobile() ? '-m' : '-w') + '.webp');
  }

  function load(i) {
    var f = frames[i];
    if (!f || f.loaded) return;
    f.loaded = true;
    f.img.src = srcFor(f.key);
  }

  // first frame eagerly, its neighbour right after, the rest as we approach
  load(0);
  frames[0].img.fetchPriority = 'high';
  window.addEventListener('load', function () { load(1); });

  var current = -1, ticking = false;

  /* which frames currently carry a non-zero opacity, so paint() can clear
     exactly those and nothing else */
  var live = [];

  /* The slow zoom. Once paint() stopped writing to all 24 layers it became
     affordable on a phone too, so it runs everywhere — just gentler on mobile,
     where a smaller travel keeps the compositor comfortable. */
  var kenBurns = !reduced;
  function kbRange() { return isMobile() ? 0.030 : 0.055; }

  /* ------------------------------------------------------------
     1c. SCRUBBED TRANSITIONS
     Where a rendered transition exists for a pair of backgrounds, the
     handover stops being a crossfade and becomes a camera move the finger
     drives: a canvas draws one frame of the sequence per scroll position.
     Everything here is additive — no sequence, no network, or reduced
     motion, and the original crossfade runs untouched.
     ------------------------------------------------------------ */
  var TRANS_FADE = 0.42;          // video panels hand over across a longer run
  var trans = [];                 // section index -> transition, sparse
  var scrub = document.createElement('canvas');
  scrub.className = 'stage__scrub';
  scrub.setAttribute('aria-hidden', 'true');
  stage.appendChild(scrub);
  var sctx = scrub.getContext('2d', { alpha: false });
  var scrubOp = 0;
  /* There is ONE canvas, so there is one record of what is currently drawn on
     it. Keeping this per-transition was a real bug: crossing into a panel
     whose own 'last drawn' index happened to match skipped the redraw, and the
     canvas went on showing the PREVIOUS panel's frame. */
  var painted = { id: null, idx: -1 };

  function sizeScrub() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.round(stage.clientWidth * dpr);
    var h = Math.round(stage.clientHeight * dpr);
    if (scrub.width !== w || scrub.height !== h) {
      scrub.width = w; scrub.height = h;
      painted.id = null; painted.idx = -1;   // resizing a canvas wipes it
    }
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* The scale a panel opens at. Footage that dollies carries its own move and
     opens at 1; everything else opens at the top of the Ken Burns travel.
     A, B and the canvas all read this, because when they disagreed the
     background jumped 4.7% the moment the canvas took over. */
  function openScale(sectionIndex) {
    if (!kenBurns) return 1;
    var t = trans[sectionIndex];
    return (t && t.camera === 'dolly') ? 1 : 1 + kbRange();
  }

  /* Frame 0 is, by construction, the same picture as the panel's own still -
     the extractor builds them from one source and refuses to ship them if
     they differ. So it is never downloaded: the canvas draws the still's own
     <img>, which is already in memory. That saves ~200KB a panel and makes
     the handover exact rather than merely verified. */
  function prime(tr, still) {
    tr.head = still;
    if (tr.primed) return;
    tr.primed = true;
    var pre = isMobile() ? 'm' : 'd', left = tr.n - 1;
    tr.imgs = [null];
    for (var i = 1; i < tr.n; i++) {
      var im = new Image();
      im.decoding = 'async';
      /* the last frame to arrive has to ask for a repaint: a visitor sitting
         still at the top of the page gets no scroll event to trigger one */
      var done = function () { if (--left === 0) { tr.ready = true; onScroll(); } };
      im.onload = done;
      im.onerror = done;
      im.src = ver('frames/' + tr.id + '/' + pre + pad2(i) + '.webp');
      tr.imgs.push(im);
    }
  }

  function drawFrame(tr, i) {
    var im = (i === 0) ? tr.head : tr.imgs[i];
    if (!im || !im.complete || !im.naturalWidth) return false;
    var cw = scrub.width, ch = scrub.height;
    var k = Math.max(cw / im.naturalWidth, ch / im.naturalHeight);
    var dw = im.naturalWidth * k, dh = im.naturalHeight * k;
    sctx.drawImage(im, (cw - dw) / 2, (ch - dh) / 2, dw, dh);
    return true;
  }

  if (!reduced && window.fetch) {
    fetch(ver('frames/manifest.json')).then(function (r) {
      return r.ok ? r.json() : null;
    }).then(function (man) {
      if (!man) return;
      for (var i = 0; i < sections.length - 1; i++) {
        var a = sections[i].getAttribute('data-bg');
        var b = sections[i + 1].getAttribute('data-bg');
        for (var id in man) {
          if (man[id].from === a && man[id].to === b) {
            trans[i] = { id: id, n: man[id].frames, imgs: [],
                         kind: man[id].kind || 'transition',
                         camera: man[id].camera || 'locked',
                         primed: false, ready: false };
          }
        }
      }
      sizeScrub();
      /* boot already painted once, before this landed. Repaint so a visitor
         who has not scrolled yet still gets the sequence primed in time. */
      onScroll();
    })['catch'](function () { /* the crossfade is already the fallback */ });
  }

  /* ------------------------------------------------------------
     1b. JOURNEY RAIL
     ------------------------------------------------------------ */
  var rail = document.getElementById('rail');
  var stops = [].slice.call(document.querySelectorAll('[data-stop]')).map(function (el) {
    return { el: el, name: el.getAttribute('data-stop') };
  });
  var railItems = [], railAt = -1;

  stops.forEach(function (s, i) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'rail__item';
    b.setAttribute('aria-label', 'לקפוץ אל ' + s.name);
    b.innerHTML = '<span class="rail__label">' + s.name + '</span><span class="rail__dot"></span>';
    b.addEventListener('click', function () {
      window.scrollTo({ top: s.el.offsetTop + 4, behavior: reduced ? 'auto' : 'smooth' });
    });
    rail.appendChild(b);
    railItems.push(b);
  });

  function paint() {
    ticking = false;
    var vh = window.innerHeight;
    var mid = window.scrollY + vh * 0.5;

    var active = 0, prog = 0, aTop = 0, aH = 1;
    for (var i = 0; i < sections.length; i++) {
      var s = sections[i], top = s.offsetTop, h = s.offsetHeight;
      if (mid >= top && mid < top + h) { active = i; prog = (mid - top) / h; aTop = top; aH = h; break; }
      if (mid >= top + h) { active = i; prog = 1; aTop = top; aH = h; }
    }

    // preload the next two frames before they are needed
    load(order[active]); load(order[active + 1]); load(order[active + 2]);

    var FADE = 0.24;
    var t = (prog - (1 - FADE)) / FADE;
    var blend = t > 0 ? t * t * (3 - 2 * t) : 0;   // smoothstep
    var aFrame = order[active];
    var bFrame = order[active + 1];

    /* Only the one or two frames in play get written to. Touching all 24 every
       animation frame was enough style work to make a phone stutter. */
    var showA = 1 - (bFrame !== undefined && bFrame !== aFrame ? blend : 0);
    var showB = (bFrame !== undefined && bFrame !== aFrame && blend > 0) ? blend : 0;

    /* Clear everything that will not be written to below. Testing only against
       bFrame was the bug: a frame queued as "next" but not actually shown this
       pass was skipped by the clear AND never re-tracked, so it stayed lit. */
    /* A rendered transition owns this handover: the canvas shows the camera
       move and both still layers go dark beneath it. */
    var tr = trans[active], useScrub = false, life = false, tf = 0;
    if (tr) {
      /* 'life' spends the whole panel on the footage and simply crossfades out
         at the end, so the same seconds of camera travel are spread over the
         entire scroll instead of being crammed into the handover. */
      life = (tr.kind === 'life');
      if (life) {
        /* progress is measured at the viewport centre, so the first panel can
           never report less than half and the last never more — without this
           remap a whole half of the sequence is simply unreachable. */
        var docH = document.documentElement.scrollHeight;
        var r0 = Math.max(0, (vh * 0.5 - aTop) / aH);
        var r1 = Math.min(1, (docH - vh * 0.5 - aTop) / aH);
        tf = (prog - r0) / Math.max(0.15, r1 - r0);
      } else {
        tf = (prog - (1 - TRANS_FADE)) / TRANS_FADE;
      }
      /* sized here rather than at setup: the stage can still be measuring
         itself when the manifest lands, and the guard makes this ~free */
      if (tf > -0.35) { sizeScrub(); prime(tr, frames[aFrame].img); }
      if (tf >= 0 && tr.ready) {
        var tc = tf > 1 ? 1 : tf;
        var want = Math.round(tc * (tr.n - 1));
        if ((painted.id !== tr.id || painted.idx !== want) && drawFrame(tr, want)) {
          painted.id = tr.id; painted.idx = want;
        }
        /* only trust the canvas while it actually holds THIS panel's frame */
        useScrub = (painted.id === tr.id);
      }
    }
    /* a sequence one panel ahead needs its head start too */
    /* Lead time for the next panel, but not so early that a visitor who
       lands and never scrolls pays for it: at rest on the hero prog is 0.5. */
    var nx = trans[active + 1];
    if (nx && prog > 0.58 && frames[order[active + 1]]) {
      sizeScrub();
      prime(nx, frames[order[active + 1]].img);
    }

    /* in life mode the canvas simply IS layer A, so layer B still fades in
       over it exactly as it always did */
    var keepA = useScrub ? -1 : aFrame;
    var keepB = ((life || !useScrub) && showB > 0) ? bFrame : -1;
    for (var n = 0; n < live.length; n++) {
      var liveIdx = live[n];
      if (liveIdx !== keepA && liveIdx !== keepB) {
        var f0 = frames[liveIdx];
        f0.el.style.opacity = 0;
        f0.el.style.willChange = 'auto';
      }
    }
    live.length = 0;

    /* Cheap safety net: on a section change, reconcile every frame once. A fast
       flick can outrun the tracker, and this costs nothing between changes. */
    if (active !== current) {
      for (var q = 0; q < frames.length; q++) {
        if (q !== keepA && q !== keepB && frames[q].el.style.opacity !== '0'
            && frames[q].el.style.opacity !== '') {
          frames[q].el.style.opacity = 0;
          frames[q].el.style.willChange = 'auto';
        }
      }
    }

    var wantOp = useScrub ? (life ? showA : 1) : 0;
    if (useScrub && life && tf > 1) wantOp = showA;   // stay put past the end
    if (wantOp !== scrubOp) { scrub.style.opacity = wantOp; scrubOp = wantOp; }

    if (useScrub && life) {
      /* The canvas has to carry EXACTLY the zoom the still layer would have at
         this scroll position. Leaving it at scale 1 while the still sat at
         1.027 made the picture jump the instant the canvas took over. The
         footage is locked off, so this gentle zoom is the only camera move in
         the panel — the same one every other panel has. */
      /* footage that already dollies carries its own move - stacking the
         page's zoom on top of it is the doubling-up that read as coarse */
      var o = openScale(active);
      if (o === 1) { scrub.style.transform = ''; }
      else {
        scrub.style.transform =
          'scale(' + (o - prog * kbRange()).toFixed(4) + ')';
      }
    } else if (useScrub && kenBurns) {
      /* Pick the zoom up exactly where layer A left it and hand it to layer B
         exactly where B expects it, so neither seam pops. */
      var kb = kbRange();
      var z0 = 1 + kb - (1 - TRANS_FADE) * kb;
      var z1 = 1 + kb * 1.4 - kb * 0.5;
      var tz = tf > 1 ? 1 : tf;
      scrub.style.transform = 'scale(' + (z0 + (z1 - z0) * tz).toFixed(4) + ')';
    }

    if (useScrub && !life) {          // the canvas owns the whole handover
      if (active !== current) current = active;
      paintChrome(vh, mid);
      return;
    }

    var fa = useScrub ? null : frames[aFrame];
    if (fa) {
      fa.el.style.opacity = showA;
      fa.el.style.willChange = 'opacity, transform';
      /* the still must sit at whatever scale the canvas will take over at,
         or the picture jumps the instant the visitor scrolls */
      var aOpen = openScale(active);
      if (aOpen === 1) { fa.el.style.transform = ''; }
      else { fa.el.style.transform = 'scale(' + (aOpen - prog * kbRange()).toFixed(4) + ')'; }
      live.push(aFrame);
    }
    if (showB > 0) {
      var fb = frames[bFrame];
      fb.el.style.opacity = showB;
      fb.el.style.willChange = 'opacity, transform';
      /* B must arrive at exactly the scale its own panel will open at. It used
         to land on 1.0496 regardless, so a panel whose footage dollies - and
         therefore opens at 1 - jumped 4.7% the instant it became active. */
      var bOpen = openScale(active + 1);
      if (!kenBurns) { fb.el.style.transform = ''; }
      else if (bOpen === 1) { fb.el.style.transform = ''; }
      else {
        var bFrom = 1 + kbRange() * 1.4;
        fb.el.style.transform =
          'scale(' + (bFrom + (bOpen - bFrom) * showB).toFixed(4) + ')';
      }
      live.push(bFrame);
    }

    if (active !== current) current = active;
    paintChrome(vh, mid);
  }

  /* rail + header + floating whatsapp — runs whichever way the stage painted */
  function paintChrome(vh, mid) {
    if (stops.length) {
      var first = stops[0].el.offsetTop - vh * 0.5;
      var last = stops[stops.length - 1].el.offsetTop + stops[stops.length - 1].el.offsetHeight;
      var inJourney = window.scrollY > first && window.scrollY < last;
      rail.classList.toggle('show', inJourney);
      if (inJourney) {
        var at = 0;
        for (var k = 0; k < stops.length; k++) {
          if (mid >= stops[k].el.offsetTop) at = k;
        }
        if (at !== railAt) {
          railAt = at;
          railItems.forEach(function (b, i) { b.classList.toggle('active', i === at); });
        }
      }
    }

    // header + floating whatsapp
    hdr.classList.toggle('solid', window.scrollY > vh * 0.55);
    waFloat.classList.toggle('on', window.scrollY > vh * 0.9);
  }

  function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(paint); } }

  /* swap between -w and -m sources when the breakpoint is crossed */
  var wasMobile = isMobile();
  window.addEventListener('resize', function () {
    if (isMobile() !== wasMobile) {
      wasMobile = isMobile();
      kenBurns = !reduced;
      frames.forEach(function (f) {
        if (f.loaded) f.img.src = srcFor(f.key);
        f.el.style.transform = '';
      });
      /* the sequences are cut per device class, so they are fetched again */
      trans.forEach(function (t) {
        if (t) { t.primed = false; t.ready = false; t.imgs = []; }
      });
      painted.id = null; painted.idx = -1;
    }
    sizeScrub();
    onScroll();
  });

  /* ------------------------------------------------------------
     2. HEADER
     ------------------------------------------------------------ */
  var hdr = document.getElementById('hdr');
  var nav = document.getElementById('nav');
  var burger = document.getElementById('burger');

  var hdrSocial = document.querySelector('.hdr__social');

  /* On a phone the closed menu is only opacity:0 and pointer-events:none.
     Both of those are invisible to a screen reader, which happily reads out a
     full navigation that is not on the screen - and tab still lands in it. So
     the closed menu is made `inert`, which removes it from the accessibility
     tree AND from the tab order, and that is undone at desktop width where the
     same element is the real, permanently visible nav. */
  /* Do NOT re-declare the breakpoint here. A copy of `max-width:768px` in JS
     is a second source of truth that silently drifts from the CSS, and relying
     on the matchMedia `change` event alone failed outright in testing: the nav
     stayed inert at 1440px, which would have made the site's main navigation
     unreachable by keyboard - an accessibility fix that breaks accessibility.
     The burger's own computed display IS the answer to "is this a toggle menu
     right now", it comes from the same CSS, and it cannot drift. */
  function menuIsToggle() {
    return getComputedStyle(burger).display !== 'none';
  }

  function syncNavHidden() {
    var hide = menuIsToggle() && !nav.classList.contains('on');
    if (hide) { nav.setAttribute('inert', ''); nav.setAttribute('aria-hidden', 'true'); }
    else      { nav.removeAttribute('inert'); nav.removeAttribute('aria-hidden'); }
  }

  function closeMenu() {
    nav.classList.remove('on');
    burger.classList.remove('on');
    if (hdrSocial) hdrSocial.classList.remove('on');
    burger.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
    syncNavHidden();
    /* send focus back where it came from, or it is left on a node that has
       just been made inert and the user is stranded at the top of the page */
    try { burger.focus({ preventScroll: true }); } catch (err) { burger.focus(); }
  }

  burger.addEventListener('click', function () {
    var open = nav.classList.toggle('on');
    burger.classList.toggle('on', open);
    if (hdrSocial) hdrSocial.classList.toggle('on', open);
    burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.body.style.overflow = open ? 'hidden' : '';
    syncNavHidden();
    if (open) {
      var first = nav.querySelector('a[href]');
      if (first) { try { first.focus({ preventScroll: true }); } catch (err) { first.focus(); } }
    }
  });

  syncNavHidden();
  var navSyncTimer;
  window.addEventListener('resize', function () {
    clearTimeout(navSyncTimer);
    navSyncTimer = setTimeout(syncNavHidden, 120);
  });
  nav.addEventListener('click', function (e) {
    if (e.target.tagName === 'A' && nav.classList.contains('on')) closeMenu();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && nav.classList.contains('on')) closeMenu();
  });

  /* ------------------------------------------------------------
     3. REVEAL ON SCROLL
     ------------------------------------------------------------ */
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (en.isIntersecting) { en.target.classList.add('on'); io.unobserve(en.target); }
    });
  }, { threshold: 0.15, rootMargin: '0px 0px -8% 0px' });

  function observeReveals() {
    document.querySelectorAll('.rv:not(.on)').forEach(function (el) { io.observe(el); });
  }

  /* ------------------------------------------------------------
     4. ITINERARY ACCORDION
     ------------------------------------------------------------ */
  function buildDays() {
    var host = document.getElementById('days');
    if (!host) return;
    var src = (current_lang === 'en' && typeof ITINERARY_EN !== 'undefined') ? ITINERARY_EN : ITINERARY;
    if (typeof src === 'undefined') return;
    host.innerHTML = '';

    src.forEach(function (day, i) {
      var wrap = document.createElement('div');
      wrap.className = 'day';

      var btn = document.createElement('button');
      btn.className = 'day__btn';
      btn.type = 'button';
      btn.setAttribute('aria-expanded', 'false');
      btn.id = 'dayBtn' + i;
      btn.setAttribute('aria-controls', 'dayBody' + i);
      btn.innerHTML =
        '<span class="day__no">' + day.d + '</span>' +
        '<span class="day__ttl">' + day.t + '</span>' +
        '<span class="day__x" aria-hidden="true"></span>';

      var body = document.createElement('div');
      body.className = 'day__body';
      body.id = 'dayBody' + i;
      body.setAttribute('role', 'region');
      body.setAttribute('aria-labelledby', 'dayBtn' + i);
      body.innerHTML = '<p>' + day.b +
        (day.stay ? '<span class="stay">' + day.stay + '</span>' : '') + '</p>';

      btn.addEventListener('click', function () {
        var open = wrap.classList.toggle('open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        body.style.maxHeight = open ? body.scrollHeight + 'px' : 0;
      });

      wrap.appendChild(btn); wrap.appendChild(body); host.appendChild(wrap);
    });
  }

  // keep open panels correct after a resize reflows the text
  window.addEventListener('resize', function () {
    document.querySelectorAll('.day.open .day__body').forEach(function (b) {
      b.style.maxHeight = b.scrollHeight + 'px';
    });
  });


  /* ------------------------------------------------------------
     4b. THE ROUTE MAP
     Every word on this map comes from ITINERARY. It holds place
     names and coordinates and nothing else - the moment it carries
     its own prose it starts drifting from what the itinerary says,
     and a map that contradicts the itinerary is worse than none.
     ------------------------------------------------------------ */
  var MAP_STOPS = [
    {he:'קטמנדו',    en:'Kathmandu',   lon:85.324, lat:27.717, days:[1,6,11,12,13], dx:-96, dy:-34},
    {he:'מנזר קופאן', en:'Kopan',       lon:85.362, lat:27.744, days:[2],       dx: 82, dy:-70},
    {he:'פאטן',      en:'Patan',       lon:85.324, lat:27.667, days:[3],       dx:-88, dy: 44},
    {he:'נמובודהה',  en:'Namobuddha',  lon:85.584, lat:27.571, days:[4,5,6],   dx: 26, dy: 54},
    {he:'הטריסולי',  en:'The Trisuli', lon:84.850, lat:27.850, days:[7],       dx:  0, dy: 46},
    {he:'בנדיפור',   en:'Bandipur',    lon:84.417, lat:27.933, days:[7],       dx:  0, dy:-38},
    {he:'פוקרה',     en:'Pokhara',     lon:83.986, lat:28.209, days:[8,9,11],  dx:  6, dy: 50},
    {he:'דאמפוס',    en:'Dhampus',     lon:83.850, lat:28.310, days:[10],      dx: 88, dy:-28},
    {he:'אסטם',      en:'Astam',       lon:83.870, lat:28.262, days:[10,11],   dx:-74, dy: 40},
    /* day 13 comes after the flight back, so Bhaktapur is not on the road west:
       it is drawn as a stop but kept out of the route line */
    {he:'בקטפור',    en:'Bhaktapur',   lon:85.428, lat:27.672, days:[12],      dx: 82, dy:  8, offRoute:true}
  ];
  var MAP_PEAKS = [
    {he:'אנפורנה', en:'Annapurna', lon:83.820, lat:28.596},
    {he:'מאצ׳אפוצ׳רה', en:'Machhapuchhre', lon:83.949, lat:28.495},
    {he:'לנגטנג', en:'Langtang', lon:85.517, lat:28.256}
  ];

  /* ------------------------------------------------------------
     THE CAMERA

     The map is Nepal itself, traced out of the printed map the client sent.
     The journey is a knot in the middle of it — under a fifth of the
     country's width — so no single frame can both say where this is and let
     the stops be read. The frame moves instead: it opens on the whole
     country and comes in to the corridor, and a button opens the country
     again at any time.

     Every layer of detail is a function of how CLOSE the frame is, never of
     whether it happens to be moving. Detail gathers on the way in, lets go
     on the way out, and any frozen frame is already correct on its own —
     there is no state left over to undo.
     ------------------------------------------------------------ */
  var NM = window.NEPAL_MAP;
  var MAPBOX = {w:1200, h:600, pad:{t:132, r:90, b:78, l:90}};
  var MAP_P = {};                    /* a stop's place in the map's own space */
  var WHOLE = null, CORR = null;

  function mapFrames() {
    if (WHOLE || !NM) return;
    NM.stops.forEach(function (s) { MAP_P[s.en] = s.p; });
    var ox = 1e9, oy = 1e9, oX = -1e9, oY = -1e9;
    NM.outline.forEach(function (p) {
      if (p[0] < ox) ox = p[0]; if (p[0] > oX) oX = p[0];
      if (p[1] < oy) oy = p[1]; if (p[1] > oY) oY = p[1];
    });
    var pad = 26, k = Math.min((MAPBOX.w - 2*pad) / (oX-ox), (MAPBOX.h - 2*pad) / (oY-oy));
    WHOLE = {k:k, tx:(MAPBOX.w - (oX-ox)*k)/2 - ox*k, ty:(MAPBOX.h - (oY-oy)*k)/2 - oy*k};

    var sx = 1e9, sy = 1e9, sX = -1e9, sY = -1e9;
    MAP_STOPS.forEach(function (s) {
      var p = MAP_P[s.en]; if (!p) return;
      if (p[0] < sx) sx = p[0]; if (p[0] > sX) sX = p[0];
      if (p[1] < sy) sy = p[1]; if (p[1] > sY) sY = p[1];
    });
    var ck = Math.min((MAPBOX.w - MAPBOX.pad.l - MAPBOX.pad.r) / (sX-sx),
                      (MAPBOX.h - MAPBOX.pad.t - MAPBOX.pad.b) / (sY-sy));
    CORR = {k:ck, tx:(MAPBOX.w - (sX-sx)*ck)/2 - sx*ck,
                  ty:(MAPBOX.h - (sY-sy)*ck)/2 - sy*ck};
  }

  function mapAt(p, V) { return [p[0]*V.k + V.tx, p[1]*V.k + V.ty]; }
  function mapZoom(V) { return (V.k - WHOLE.k) / (CORR.k - WHOLE.k); }
  /* smoothstep: a window with no corner at either end */
  function mapRamp(v, a, b) {
    var t = (v - a) / (b - a);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return t * t * (3 - 2 * t);
  }
  /* A plain ease-out spends its speed in the first third and an ease-in-out
     leaves at zero, so for half a second nothing appears to happen. These
     leave at about a fifth of average speed: moving straight away, and still
     settling rather than stopping. */
  function mapBez(x1, y1, x2, y2) {
    function cx(t, a, b) { return 3*a*t*(1-t)*(1-t) + 3*b*t*t*(1-t) + t*t*t; }
    return function (x) {
      var lo = 0, hi = 1, t = x, i, v;
      for (i = 0; i < 24; i++) {
        v = cx(t, x1, x2);
        if (Math.abs(v - x) < 1e-5) break;
        if (v < x) { lo = t; } else { hi = t; }
        t = (lo + hi) / 2;
      }
      return cx(t, y1, y2);
    };
  }
  var EASE_IN  = mapBez(.24, .05, .18, 1);   /* the entrance */
  var EASE_BTN = mapBez(.42, 0,   .25, 1);   /* the button, soft at both ends */
  var EASE_DRAW = mapBez(.33, .02, .2, 1);   /* the line drawing itself */

  function dayRange(idx, src, he) {
    var ns = idx.map(function (k) { return parseInt(src[k].d.replace(/[^0-9]/g, ''), 10); })
                .sort(function (a, b) { return a - b; });
    var runs = [], i = 0;
    while (i < ns.length) {
      var a = ns[i], b = a;
      while (i + 1 < ns.length && ns[i+1] === b + 1) { b = ns[++i]; }
      runs.push(a === b ? String(a) : a + '–' + b);
      i++;
    }
    var txt = runs.join(', ');
    if (ns.length === 1) return (he ? 'יום ' : 'Day ') + txt;
    return (he ? 'ימים ' : 'Days ') + txt;
  }

  var mapDrawn = false, mapSel = -1;
  var mapView = null, mapGoal = null;
  var mapDraw = 1;                   /* how much of the line is drawn, 0..1 */
  var mapStopF = null;               /* each stop's place along it, 0..1 */
  var mapParts = null;               /* the nodes, made once and then moved */
  var mapLoop = null, mapCam = null, mapPen = null, mapGen = 0;

  function prefersReducedMotion() {
    return window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  /* A phone shows the corridor on a canvas wider than the screen, which it
     scrolls sideways — that is what keeps the names readable. A country-wide
     frame on that canvas would put most of Nepal off-screen, so the entrance
     is a desktop move; the button still opens the country there. */
  function mapNarrow() { return window.matchMedia('(max-width:860px)').matches; }

  /* ---------------- build, once ---------------- */
  function buildMap() {
    var svg = document.getElementById('jmap');
    if (!svg || !NM) return;
    var src = (current_lang === 'en' && typeof ITINERARY_EN !== 'undefined') ? ITINERARY_EN : ITINERARY;
    if (typeof src === 'undefined') return;
    var he = (current_lang !== 'en');
    var NS = 'http://www.w3.org/2000/svg';
    function E(t, a) { var e = document.createElementNS(NS, t); for (var k in a) e.setAttribute(k, a[k]); return e; }
    mapFrames();
    if (!mapView) mapView = mapNarrow() ? CORR : WHOLE;
    mapGoal = (mapView === WHOLE) ? WHOLE : CORR;

    /* the country: built once, and from then on only moved */
    var terrain = document.getElementById('jterrain');
    if (!terrain.querySelector('.jland')) {
      terrain.innerHTML = '';
      var g = E('g', {});
      g.appendChild(E('path', {'class':'jland',
        d:'M' + NM.outline.map(function (p) { return p[0]+','+p[1]; }).join('L') + 'Z'}));
      /* the reserves, as land texture. The old map invented ridges because it
         had no real geography to draw; with a real outline on the page,
         invented terrain would be a step backwards, so this comes from the
         same scan. */
      NM.parks.forEach(function (pk) {
        g.appendChild(E('path', {'class':'jpark',
          d:'M' + pk.map(function (p) { return p[0]+','+p[1]; }).join('L') + 'Z'}));
      });
      NM.rivers.forEach(function (r) {
        g.appendChild(E('path', {'class':'jriver',
          d:'M' + r.map(function (p) { return p[0]+','+p[1]; }).join('L')}));
      });
      terrain.appendChild(g);
      terrain.__g = g;
      terrain.__peaks = E('g', {});
      terrain.appendChild(terrain.__peaks);
    }

    /* the stops: their nodes are made once too, so a camera move never has to
       rebuild them — it would cost the listeners, the selection and the frame
       rate all at once */
    var gs = document.getElementById('jstops');
    gs.innerHTML = '';
    var nodes = MAP_STOPS.map(function (s, i) {
      var g = E('g', {'class':'jstop', tabindex:'0', role:'button'});
      g.setAttribute('aria-label', (he ? s.he : s.en));
      var lead = E('path', {'class':'jleader', d:''});
      var halo = E('circle', {r:15, 'class':'jstop__halo'});
      var dot  = E('circle', {r:5.2, 'class':'jstop__dot'});
      var lbl  = E('text', {'class':'jstop__lbl', 'text-anchor':'middle'});
      lbl.textContent = he ? s.he : s.en;
      /* the day numbers are read off ITINERARY, never typed here.
         Contiguous runs collapse; gaps do NOT. Kathmandu is days 2, 7 and
         12-14, and writing that as "1-14" would claim the whole trip happens
         there. Pokhara has the same trap. */
      var day = E('text', {'class':'jstop__day', 'text-anchor':'middle'});
      day.textContent = dayRange(s.days, src, he);
      g.appendChild(lead); g.appendChild(halo); g.appendChild(dot);
      g.appendChild(lbl); g.appendChild(day);
      gs.appendChild(g);
      g.addEventListener('click', function () { mapSelect(i, src, he); });
      g.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); mapSelect(i, src, he); }
      });
      g.addEventListener('pointerenter', function () { g.classList.add('on'); });
      g.addEventListener('pointerleave', function () { g.classList.remove('on'); });
      g.__lead = lead; g.__halo = halo; g.__dot = dot; g.__lbl = lbl; g.__day = day;
      return g;
    });
    svg.__nodes = nodes;
    mapParts = {
      svg: svg, terrain: terrain, nodes: nodes,
      route: document.getElementById('jroute'),
      ghost: document.getElementById('jghost'),
      flight: document.getElementById('jflight'),
      flbl: document.getElementById('jflightlbl'),
      he: he, src: src
    };
    mapParts.flbl.textContent = (he ? 'טיסה חזרה · ' : 'Flight back · ') + src[11].d;

    /* How far along the line each stop sits. A uniform scale keeps those
       fractions exactly, so they are measured once and hold at every zoom. */
    if (!mapStopF) {
      mapPaint(CORR);
      var len = mapParts.route.getTotalLength();
      mapStopF = MAP_STOPS.map(function (s, i) {
        if (s.offRoute) return 1;        /* after the whole road and the flight */
        var c = mapAt(MAP_P[s.en], CORR), best = 0, bd = 1e9;
        for (var L = 0; L <= len; L += len / 400) {
          var pt = mapParts.route.getPointAtLength(L);
          var dd = (pt.x-c[0])*(pt.x-c[0]) + (pt.y-c[1])*(pt.y-c[1]);
          if (dd < bd) { bd = dd; best = L; }
        }
        return len ? best / len : 0;
      });
    }
    mapPaint(mapView);
    mapSel = -1;
    mapHint(he);
    if (mapDrawn) { mapDraw = 1; mapPaint(mapView); nodes.forEach(function (n) { n.classList.add('passed'); }); }
    mapSetBtn();
  }

  /* ---------------- paint, every frame ---------------- */
  function mapPaint(V) {
    if (!mapParts || !V) return;
    mapView = V;
    var z = mapZoom(V), P = mapParts;

    P.terrain.__g.setAttribute('transform',
      'translate(' + V.tx.toFixed(2) + ',' + V.ty.toFixed(2) + ') scale(' + V.k.toFixed(4) + ')');

    /* peaks: a triangle is a mark, not terrain, so it is not scaled. In the
       corridor every one of them is above the frame — the Annapurna range is
       north of all ten stops — so the mark slides into a band at the top,
       which says "that way, and close" without claiming to be a position. */
    var pk = P.terrain.__peaks;
    pk.innerHTML = '';
    var band = mapRamp(z, 0.18, 0.62), placed = [];
    NM.peaks.forEach(function (p) {
      var c = mapAt(p.p, V);
      /* leaving the frame is a fade, not a cut. The window is deliberately
         narrow: Annapurna rests 49px from the left edge, and a generous one
         left the trip's headline peak permanently at 42%. Measured. */
      var edge = Math.min(c[0] - 8, MAPBOX.w - 8 - c[0]);
      var vis = mapRamp(edge, 0, 30);
      if (vis <= 0.01) return;
      var bandY = Math.max(58, Math.min(c[1], 112));
      var y = c[1] + (bandY - c[1]) * band;
      if (y < 18 || y > MAPBOX.h - 18) return;
      var NS2 = 'http://www.w3.org/2000/svg';
      var m = document.createElementNS(NS2, 'path');
      m.setAttribute('class', 'jpeakmark');
      m.setAttribute('opacity', vis.toFixed(3));
      m.setAttribute('d', 'M' + (c[0]-9) + ',' + (y+13) + 'L' + c[0] + ',' + y + 'L' + (c[0]+9) + ',' + (y+13));
      pk.appendChild(m);
      if (placed.some(function (q) { return Math.abs(q[0]-c[0]) < 62 && Math.abs(q[1]-y) < 15; })) return;
      placed.push([c[0], y]);
      var t = document.createElementNS(NS2, 'text');
      t.setAttribute('class', 'jpeak'); t.setAttribute('x', c[0]); t.setAttribute('y', y - 8);
      t.setAttribute('text-anchor', 'middle'); t.setAttribute('opacity', vis.toFixed(3));
      t.textContent = mapParts.he ? p.he : p.en;
      pk.appendChild(t);
    });

    /* the road */
    var pts = MAP_STOPS.filter(function (s) { return !s.offRoute; })
                       .map(function (s) { return mapAt(MAP_P[s.en], V); });
    var d = 'M' + pts[0][0].toFixed(1) + ',' + pts[0][1].toFixed(1);
    for (var i = 0; i < pts.length - 1; i++) {
      var p0 = pts[i-1] || pts[i], p1 = pts[i], p2 = pts[i+1], p3 = pts[i+2] || p2;
      d += 'C' + (p1[0] + (p2[0]-p0[0])/6).toFixed(1) + ',' + (p1[1] + (p2[1]-p0[1])/6).toFixed(1) +
           ' ' + (p2[0] - (p3[0]-p1[0])/6).toFixed(1) + ',' + (p2[1] - (p3[1]-p1[1])/6).toFixed(1) +
           ' ' + p2[0].toFixed(1) + ',' + p2[1].toFixed(1);
    }
    P.route.setAttribute('d', d);
    P.ghost.setAttribute('d', d);

    /* the dash has to be re-derived every frame: the path's length changes
       with the zoom, so an offset in pixels means something different each
       time. The fraction is what is real. */
    var len = P.route.getTotalLength();
    P.svg.__len = len;
    P.route.style.transition = 'none';
    P.route.style.strokeDasharray = len + ' ' + len;
    P.route.style.strokeDashoffset = (len * (1 - mapDraw));

    /* the flight home on day 12 — dashed, because it is not a road */
    var pkP = mapAt(MAP_P['Pokhara'], V), kt = mapAt(MAP_P['Kathmandu'], V);
    var arc = Math.min(118, Math.max(34, Math.abs(kt[0]-pkP[0]) * 0.33));
    P.flight.setAttribute('d', 'M' + pkP[0] + ',' + (pkP[1]-12) +
      'Q' + ((pkP[0]+kt[0])/2) + ',' + (Math.min(pkP[1],kt[1]) - arc) +
      ' ' + kt[0] + ',' + (kt[1]-12));
    var flOp = mapRamp(z, 0.34, 0.70);
    P.flbl.setAttribute('x', (pkP[0]+kt[0]) / 2);
    P.flbl.setAttribute('y', Math.min(pkP[1], kt[1]) - arc * 0.56);
    P.flbl.setAttribute('opacity', flOp.toFixed(3));

    /* Three things that would otherwise switch at one threshold, spread along
       the approach so the map fills in instead of snapping full:
         place — the name slides from under its dot out to its proper side
         names — the eight that cannot fit at country scale arrive
         days  — and a beat later, the day ranges under them
       Kathmandu and Pokhara are named the whole way: they are the two anchors
       that make the country legible, and they never had to arrive. */
    var place = mapRamp(z, 0.30, 0.78);
    var names = mapRamp(z, 0.42, 0.80);
    var days  = mapRamp(z, 0.58, 0.94);
    MAP_STOPS.forEach(function (s, i) {
      var g = P.nodes[i], c = mapAt(MAP_P[s.en], V);
      var anchor = (s.en === 'Kathmandu' || s.en === 'Pokhara');
      var cdx = s.dx < -18 ? -10 : s.dx > 18 ? 10 : 0;
      var lx = c[0] + cdx + (s.dx - cdx) * place;
      var ly = c[1] + 26  + (s.dy - 26)  * place;
      var up = s.dy < 0;
      g.__halo.setAttribute('cx', c[0]); g.__halo.setAttribute('cy', c[1]);
      g.__dot.setAttribute('cx', c[0]);  g.__dot.setAttribute('cy', c[1]);
      g.__dot.setAttribute('r', (3.6 + 1.6 * place).toFixed(2));
      g.__lbl.setAttribute('x', lx); g.__lbl.setAttribute('y', ly);
      g.__lbl.setAttribute('opacity', (anchor ? 1 : names).toFixed(3));
      g.__day.setAttribute('x', lx); g.__day.setAttribute('y', ly + (up ? -20 : 20));
      g.__day.setAttribute('opacity', days.toFixed(3));
      /* a leader only earns its place once the name has actually moved away */
      if (place > 0.25 && (Math.abs(s.dx) > 18 || Math.abs(s.dy) > 36)) {
        var ex = lx - (s.dx < 0 ? -1 : 1) * Math.min(Math.abs(s.dx * place) * 0.42, 26);
        g.__lead.setAttribute('d', 'M' + c[0].toFixed(1) + ',' + c[1].toFixed(1) +
          'L' + ex.toFixed(1) + ',' + (ly + (up ? 7 : -15)).toFixed(1));
        g.__lead.setAttribute('opacity', mapRamp(place, 0.25, 0.6).toFixed(3));
      } else {
        g.__lead.setAttribute('d', '');
      }
      /* the very first paint is the one that MEASURES where the stops fall
         along the line, so the measurement does not exist yet */
      g.classList.toggle('passed', !!mapStopF && mapDrawn && mapDraw >= mapStopF[i] - 0.001);
    });

    mapFitCanvas(z);
  }

  /* ---------------- one loop drives both the camera and the line ---------- */
  function mapKick() { if (!mapLoop) mapLoop = requestAnimationFrame(mapTick); }
  function mapTick(now) {
    mapLoop = null;
    var busy = false, V = mapView;
    if (mapCam) {
      var t = Math.min(1, (now - mapCam.t0) / mapCam.ms), e = mapCam.ease(t);
      V = {k: mapCam.a.k + (mapCam.b.k - mapCam.a.k) * e,
           tx: mapCam.a.tx + (mapCam.b.tx - mapCam.a.tx) * e,
           ty: mapCam.a.ty + (mapCam.b.ty - mapCam.a.ty) * e};
      if (t < 1) { busy = true; } else { V = mapCam.b; var dn = mapCam.done; mapCam = null; if (dn) dn(); }
    }
    if (mapPen) {
      var tp = Math.min(1, (now - mapPen.t0) / mapPen.ms);
      mapDraw = mapPen.a + (mapPen.b - mapPen.a) * mapPen.ease(tp);
      if (tp < 1) { busy = true; } else { mapDraw = mapPen.b; mapPen = null; }
    }
    mapPaint(V);
    if (busy) mapKick();
    else if (mapParts) { mapParts.terrain.__g.style.willChange = ''; }
  }

  function mapMove(to, ms, ease, done) {
    if (!WHOLE) return;
    mapGen++;
    mapCam = null;
    mapGoal = to;
    if (prefersReducedMotion()) { mapPaint(to); mapSetBtn(); if (done) done(); return; }
    /* two frames of notice: Chrome will not hand a layer to the compositor in
       the same tick it is asked to, and without it the move crawls */
    mapParts.terrain.__g.style.willChange = 'transform';
    var my = mapGen;
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      if (my !== mapGen) return;
      mapCam = {a: {k:mapView.k, tx:mapView.tx, ty:mapView.ty}, b: to,
                t0: performance.now(), ms: ms, ease: ease, done: done};
      mapKick();
    }); });
    mapSetBtn();
  }

  function mapHint(he) {
    document.getElementById('jread').innerHTML = '<p class="jread__hint">' +
      (he ? 'בחרו תחנה על המפה' : 'Choose a stop on the map') + '</p>';
  }

  function mapDrawTo(frac, dur) {
    if (dur === 0 || prefersReducedMotion()) {
      mapPen = null; mapDraw = frac; mapPaint(mapView); return;
    }
    if (dur === undefined) dur = 340 + Math.abs(frac - mapDraw) * 1500;
    mapPen = {a: mapDraw, b: frac, t0: performance.now(), ms: dur, ease: EASE_DRAW};
    mapKick();
  }

  function mapSelect(i, src, he) {
    var svg = document.getElementById('jmap'), nodes = svg.__nodes;
    if (i === mapSel) {                       /* a way back, or the map sticks on a fragment */
      mapSel = -1;
      nodes.forEach(function (n) { n.classList.remove('sel'); n.classList.add('passed'); });
      mapDrawTo(1); mapHint(he); return;
    }
    mapSel = i;
    nodes.forEach(function (n, j) {
      n.classList.toggle('sel', j === i);
      n.classList.toggle('passed', j <= i);
    });
    mapDrawTo(mapStopF[i]);
    mapShow(i, 0, src, he);
  }

  function mapShow(i, pick, src, he) {
    var s = MAP_STOPS[i], read = document.getElementById('jread');
    var day = src[s.days[pick]];
    var tabs = '';
    if (s.days.length > 1) {
      /* Kathmandu covers six days. Six bodies at once would make the page jump
         by a screenful; day tabs keep the panel a calm, fixed height. */
      tabs = '<div class="jread__tabs" role="tablist">' + s.days.map(function (k, n) {
        return '<button class="jread__tab' + (n === pick ? ' on' : '') + '" type="button" role="tab" ' +
               'aria-selected="' + (n === pick) + '" data-pick="' + n + '">' +
               src[k].d.replace(/[^0-9]/g, '') + '</button>';
      }).join('') + '</div>';
    }
    read.innerHTML =
      '<div class="jread__in">' +
        '<div class="jread__top">' +
          '<p class="jread__place">' + (he ? s.he : s.en) + '</p>' + tabs +
        '</div>' +
        '<div class="jread__body" id="jbody">' +
          '<p class="jread__d">' + day.d + '</p>' +
          '<h3 class="jread__t">' + day.t + '</h3>' +
          '<p class="jread__b">' + day.b + '</p>' +
          (day.stay ? '<p class="jread__stay">' + day.stay + '</p>' : '') +
        '</div>' +
        '<p class="jread__back">' + (he
          ? 'לחיצה נוספת על התחנה מחזירה את כל המסלול.'
          : 'Tapping the stop again restores the whole line.') + '</p>' +
      '</div>';

    /* stagger the lines in, so the text arrives instead of appearing */
    var body = document.getElementById('jbody');
    [].slice.call(body.children).forEach(function (el, n) {
      el.style.animationDelay = (60 + n * 70) + 'ms';
    });

    read.querySelectorAll('.jread__tab').forEach(function (b) {
      b.addEventListener('click', function () {
        mapShow(i, parseInt(b.getAttribute('data-pick'), 10), src, he);
      });
    });
  }
  /* ------------------------------------------------------------
     The entrance — one gesture, not two.
     The frame comes in from the whole country while the line draws itself
     along the road, and both are finished before the frame settles, so
     nothing arrives after the map has already stopped.
     ------------------------------------------------------------ */
  var MAP_ENTER = 5200, MAP_BTN = 2300;

  /* A phone shows the corridor on a canvas wider than the screen and scrolls
     it sideways — that is what keeps ten names readable at 375px. The whole
     country does not want that room, it wants to be seen at once, so on a
     phone the canvas shrinks to the screen as the frame opens and grows back
     as it closes. */
  function mapFitCanvas(z) {
    var svg = document.getElementById('jmap');
    if (!svg) return;
    if (!mapNarrow()) { svg.style.width = ''; return; }
    var fit = Math.max(260, (document.documentElement.clientWidth || 360) - 2);
    svg.style.width = Math.round(fit + (820 - fit) * z) + 'px';
  }
  function mapCentreScroll() {
    var host = document.querySelector('.mapscroll');
    if (!host) return;
    var over = host.scrollWidth - host.clientWidth;
    if (over <= 2) return;
    /* RTL makes scrollLeft's sign and origin browser-dependent, so it is set
       from one end and then the other, keeping whichever actually moved */
    host.scrollLeft = over / 2;
    if (Math.abs(host.scrollLeft) < 1) host.scrollLeft = -over / 2;
  }

  function mapArm() {
    var svg = document.getElementById('jmap');
    if (!svg || !mapParts || !WHOLE) return;

    function begin() {
      if (mapDrawn) return;
      mapDrawn = true;
      var nodes = svg.__nodes;
      if (prefersReducedMotion()) {
        mapDraw = 1; mapGoal = CORR; mapPaint(CORR); mapFitCanvas(1);
        nodes.forEach(function (n) { n.classList.add('passed'); });
        mapSetBtn(); return;
      }
      mapDraw = 0;
      nodes.forEach(function (n) { n.classList.remove('passed'); });
      mapGoal = CORR;
      if (mapNarrow()) {
        /* no camera on a phone: the country-wide frame would be mostly off
           the side of a canvas built for the corridor. The line still draws
           itself exactly as it did, and the button still opens the country. */
        mapPaint(CORR); mapFitCanvas(1); mapCentreScroll();
        mapDrawTo(1, 2600);
      } else {
        mapPaint(WHOLE);
        mapMove(CORR, MAP_ENTER, EASE_IN);
        /* the line sets off a beat after the frame and lands before it, so
           the two read as one move rather than as a queue */
        setTimeout(function () { if (mapDrawn) mapDrawTo(1, 3400); }, 700);
      }
      mapSetBtn();
    }

    /* Not an IntersectionObserver. One was tried on the voices strip and did
       not reliably deliver, and a fresh observer put on this very element did
       not fire within 700ms while two thirds of it was on screen — measured.
       A box does not need anyone's permission to be measured. */
    function watch() {
      if (mapDrawn) return;
      var r = svg.getBoundingClientRect(), vh = window.innerHeight || 0;
      var shown = Math.min(r.bottom, vh) - Math.max(r.top, 0);
      if (r.height > 0 && shown / Math.min(r.height, vh) > 0.3) {
        begin();
        window.removeEventListener('scroll', watch);
        window.removeEventListener('resize', watch);
      }
    }
    window.addEventListener('scroll', watch, {passive:true});
    window.addEventListener('resize', watch);
    watch();
  }

  /* The button names where it is going, and it names it from the GOAL, not
     from the live frame. Reading the frame meant that halfway through the
     entrance the same press meant "out" on one frame and "in" on the next —
     a control whose meaning depends on an animation frame is not a control. */
  function mapSetBtn() {
    var b = document.getElementById('jwide'), t = document.getElementById('jwidetxt');
    if (!b || !t || !WHOLE) return;
    var wide = (mapGoal === WHOLE), he = (current_lang !== 'en');
    b.classList.toggle('is-wide', wide);
    t.textContent = wide ? (he ? 'אל המסלול' : 'Back to the route')
                         : (he ? 'נפאל כולה' : 'All of Nepal');
  }

  function mapWideToggle() {
    if (!WHOLE || !mapParts) return;
    var to = (mapGoal === WHOLE) ? CORR : WHOLE;
    mapMove(to, MAP_BTN, EASE_BTN, function () {
      mapSetBtn();
      if (mapNarrow()) mapCentreScroll();
    });
    mapSetBtn();                /* the label turns with the press, not after */
  }


  /* ------------------------------------------------------------
     5b. FAQ
     The client's own answers. Built like the itinerary accordion so
     the two behave identically - one open/close idiom on the page,
     not two.
     ------------------------------------------------------------ */
  function buildFaq() {
    var host = document.getElementById('faqs');
    if (!host) return;
    var src = (current_lang === 'en' && typeof FAQ_EN !== 'undefined') ? FAQ_EN : FAQ;
    if (typeof src === 'undefined') return;
    host.innerHTML = '';

    src.forEach(function (item, i) {
      var wrap = document.createElement('div');
      wrap.className = 'faq';

      var btn = document.createElement('button');
      btn.className = 'faq__q';
      btn.type = 'button';
      btn.id = 'faqQ' + i;
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-controls', 'faqA' + i);
      btn.innerHTML = '<span class="faq__txt">' + item.q + '</span>' +
                      '<span class="faq__x" aria-hidden="true"></span>';

      var body = document.createElement('div');
      body.className = 'faq__a';
      body.id = 'faqA' + i;
      body.setAttribute('role', 'region');
      body.setAttribute('aria-labelledby', 'faqQ' + i);
      body.innerHTML = '<p>' + item.a + '</p>';

      btn.addEventListener('click', function () {
        var open = wrap.classList.toggle('open');
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        body.style.maxHeight = open ? body.scrollHeight + 'px' : 0;
      });

      wrap.appendChild(btn); wrap.appendChild(body); host.appendChild(wrap);
    });

    /* Google shows these questions in the results page itself when the markup
       is there. Generated from the same array the accordion renders, so the
       two can never disagree - a rich result that quotes an answer the page
       does not contain is worse than no rich result. */
    var ld = document.getElementById('faqLd');
    if (!ld) {
      ld = document.createElement('script');
      ld.type = 'application/ld+json';
      ld.id = 'faqLd';
      document.head.appendChild(ld);
    }
    ld.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      'inLanguage': current_lang === 'en' ? 'en' : 'he',
      'mainEntity': src.map(function (item) {
        return { '@type': 'Question', 'name': item.q,
                 'acceptedAnswer': { '@type': 'Answer', 'text': item.a } };
      })
    });
  }

  /* ------------------------------------------------------------
     5. TESTIMONIALS
     ------------------------------------------------------------ */
  function buildVoices() {
    var host = document.getElementById('quotes');
    if (!host) return;
    var src = (current_lang === 'en' && typeof VOICES_EN !== 'undefined') ? VOICES_EN : VOICES;
    if (typeof src === 'undefined') return;
    host.innerHTML = '';
    src.forEach(function (v) {
      var q = document.createElement('figure');
      q.className = 'quote';
      q.innerHTML =
        '<blockquote class="quote__txt">' + v.q + '</blockquote>' +
        '<figcaption class="quote__by">' +
          '<span class="quote__name">' + v.n + '</span>' +
          '<span class="quote__meta">' + v.m + '</span>' +
        '</figcaption>';
      host.appendChild(q);
    });
  }

  /* stop names on the journey rail follow the language too */
  var STOPS_EN = { 'קטמנדו':'Kathmandu', 'קופאן':'Kopan', 'טימי':'Thimi', 'פאטן':'Patan',
    'נמובודהה':'Namobuddha', 'הטריסולי':'Trisuli', 'בנדיפור':'Bandipur',
    'פוקרה':'Pokhara', 'פאגודת השלום':'Peace Pagoda', 'סאמאר':'Samar', 'אסטם':'Astam',
    'בקטפור':'Bhaktapur', 'חזרה':'Return' };
  function buildRailLabels() {
    railItems.forEach(function (b, i) {
      var he = stops[i].name;
      var label = (current_lang === 'en') ? (STOPS_EN[he] || he) : he;
      var span = b.querySelector('.rail__label');
      if (span) span.textContent = label;
      b.setAttribute('aria-label', (current_lang === 'en' ? 'Jump to ' : 'לקפוץ אל ') + label);
    });
  }

  /* ------------------------------------------------------------
     6. WHATSAPP — prefilled, and aware of what the visitor picked
     ------------------------------------------------------------ */
  function waHref() {
    var dep = document.getElementById('dep');
    var chosen = dep && dep.value ? dep.value : 'מרץ–אפריל 2027';
    var base = (typeof t === 'function' && t('wa.msg')) || 'היי רועי, הגעתי דרך האתר של מגלי עולמות ואשמח לשמוע עוד על הטיול לנפאל';
    var msg = base + ' (' + chosen + ').';
    return 'https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(msg);
  }
  var waFloat = document.getElementById('waFloat');
  var waLink = document.getElementById('waLink');
  function refreshWa() {
    var h = waHref();
    if (waFloat) waFloat.href = h;
    if (waLink) waLink.href = h;
  }
  refreshWa();
  var depSel = document.getElementById('dep');
  if (depSel) depSel.addEventListener('change', refreshWa);

  /* ------------------------------------------------------------
     7. FORM
     No backend is wired yet. Rather than silently losing an enquiry,
     the form hands the visitor straight to WhatsApp with everything
     they typed already written out.
     ------------------------------------------------------------ */
  var form = document.getElementById('form');
  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var note = document.getElementById('fnote');
      var need = ['fn', 'ln', 'em', 'ph'];
      for (var i = 0; i < need.length; i++) {
        var el = document.getElementById(need[i]);
        if (!el.value.trim()) { el.focus(); note.textContent = t('form.missing'); return; }
      }
      var em = document.getElementById('em');
      if (!/^\S+@\S+\.\S+$/.test(em.value)) { em.focus(); note.textContent = t('form.badEmail'); return; }
      if (!document.getElementById('ok').checked) { note.textContent = t('form.consent'); return; }

      var v = function (id) { var e2 = document.getElementById(id); return e2 ? e2.value : ''; };
      var lines = [
        'היי רועי, הגעתי דרך האתר של מגלי עולמות.',
        '',
        'שם: ' + v('fn') + ' ' + v('ln'),
        'אימייל: ' + v('em'),
        'טלפון: ' + v('ph'),
        'יציאה: ' + v('dep'),
        'מספר מטיילים: ' + v('ppl'),
        'סוג חדר: ' + v('room')
      ];
      if (v('msg').trim()) { lines.push('', v('msg').trim()); }

      note.textContent = t('form.sending');

      /* The e-mail is a SILENT RECORD, not the visitor's channel. WhatsApp is
         what they see. This matters because until now a lead existed only for
         as long as wa.me managed to open: if the visitor had no WhatsApp, or a
         popup blocker stopped the tab, the enquiry vanished and nobody knew it
         had ever been made.

         Deliberately NOT awaited. window.open has to run in the same tick as
         the submit event or the browser treats it as an unrequested popup and
         blocks it - awaiting the POST first would break the visible channel to
         protect the invisible one. Any failure here is swallowed: the visitor
         has already been handed WhatsApp and must never see an error about a
         backup they were never told about. */
      if (W3F_KEY) {
        try {
          fetch('https://api.web3forms.com/submit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({
              access_key: W3F_KEY,
              botcheck: !!(document.getElementById('botcheck') || {}).checked,
              subject: 'פנייה חדשה מהאתר — ' + v('fn') + ' ' + v('ln'),
              from_name: 'מגלי עולמות · האתר',
              'שם': v('fn') + ' ' + v('ln'),
              email: v('em'),
              'טלפון': v('ph'),
              'יציאה': v('dep'),
              'מספר מטיילים': v('ppl'),
              'סוג חדר': v('room'),
              'הודעה': v('msg').trim() || '—',
              'שפת הגלישה': current_lang === 'en' ? 'English' : 'עברית'
            })
          })['catch'](function () { /* silent by design */ });
        } catch (err) { /* silent by design */ }
      }

      window.open('https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(lines.join('\n')), '_blank', 'noopener');

      /* Say something, always. Until now the only acknowledgement was WhatsApp
         opening - so a blocked popup, or a desktop with no WhatsApp, left the
         visitor staring at the same form with no idea whether anything had
         happened. Their details are already on their way by email either way. */
      showSent(v('fn'));
      track('enquiry_sent', { departure: v('dep') || '' });
    });
  }

  function showSent(name) {
    var form = document.getElementById('form');
    if (!form) return;
    var he = (current_lang !== 'en');
    /* the visitor typed this, so it goes in as text. only they could ever see
       the result - nothing here is stored or shown to anyone else - but an
       unescaped value in innerHTML is a habit worth not having. */
    name = String(name || '').replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
    var box = document.createElement('div');
    box.className = 'sent';
    box.setAttribute('role', 'status');
    box.setAttribute('tabindex', '-1');
    box.innerHTML =
      '<p class="sent__h">' +
        (he ? 'קיבלנו' + (name ? ', ' + name : '') + '.'
            : 'Got it' + (name ? ', ' + name : '') + '.') +
      '</p><p class="sent__b">' +
        (he ? 'הפרטים שלכם הגיעו אלינו, ואנחנו חוזרים אליכם בהקדם. אם נפתח חלון וואטסאפ — אפשר פשוט לשלוח את ההודעה ונדבר מיד.'
            : 'Your details have reached us and we will get back to you shortly. If a WhatsApp window opened, just send the message and we can talk right away.') +
      '</p><button class="sent__again" type="button">' +
        (he ? 'לשלוח פנייה נוספת' : 'Send another enquiry') +
      '</button>';
    form.style.display = 'none';
    form.parentNode.insertBefore(box, form.nextSibling);
    box.focus({ preventScroll: true });
    box.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    box.querySelector('.sent__again').addEventListener('click', function () {
      box.remove();
      form.style.display = '';
      form.reset();
      var first = form.querySelector('input, select, textarea');
      if (first) first.focus();
    });
  }

  /* ------------------------------------------------------------
     8. LANGUAGE
     Swaps every tagged string, flips the document direction, and
     rebuilds the two generated lists. The choice is remembered.
     ------------------------------------------------------------ */
  var lang = document.getElementById('lang');
  var current_lang = 'he';

  function t(key) {
    var dict = (typeof I18N !== 'undefined' && I18N[current_lang]) || {};
    return dict[key];
  }

  function applyLang(code) {
    if (typeof I18N === 'undefined' || !I18N[code]) return;
    current_lang = code;

    var html = document.documentElement;
    html.lang = code;
    html.dir = (code === 'he') ? 'rtl' : 'ltr';

    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var v = t(el.getAttribute('data-i18n'));
      if (v !== undefined) el.textContent = v;
    });
    document.querySelectorAll('[data-i18n-html]').forEach(function (el) {
      var v = t(el.getAttribute('data-i18n-html'));
      if (v !== undefined) el.innerHTML = v;
    });
    document.querySelectorAll('[data-i18n-ph]').forEach(function (el) {
      var v = t(el.getAttribute('data-i18n-ph'));
      if (v !== undefined) el.placeholder = v;
    });

    // the departure meta rows repeat one string - but only the rows that carry it:
    // the 2027 card's row says "dates to be announced" and must keep its own key
    document.querySelectorAll('.dep__meta[data-i18n="dates.meta"]').forEach(function (el) {
      var v = t('dates.meta'); if (v) el.textContent = v;
    });

    // rebuild the generated lists in the new language
    buildDays();
    buildVoices();
    buildFaq();
    buildRailLabels();
    buildMap();

    if (lang) {
      lang.textContent = t('nav.langLabel') || (code === 'he' ? 'EN' : 'עב');
      lang.setAttribute('aria-label', code === 'he' ? 'Switch to English' : 'החלף לעברית');
    }
    document.getElementById('burger').setAttribute('aria-label', t('nav.menu') || 'תפריט');

    refreshWa();
    try { localStorage.setItem('mo_lang', code); } catch (e) {}
  }

  if (lang) {
    lang.addEventListener('click', function () {
      applyLang(current_lang === 'he' ? 'en' : 'he');
    });
  }

  /* ------------------------------------------------------------
     9. THE ABOUT-US PORTRAITS
     A cursor opens the medallion on its own, in CSS. A touch screen has no
     cursor, so there a tap opens it and a second tap puts it away. The phone
     number inside the card still dials - a tap on the link is not a toggle.
     ------------------------------------------------------------ */
  if (!window.matchMedia('(hover: hover)').matches) {
    document.querySelectorAll('.who').forEach(function (card) {
      card.addEventListener('click', function (e) {
        if (e.target.closest('a')) return;
        card.classList.toggle('is-open');
      });
    });
  }

  /* Reported live, 2.12: the ring opened on a visitor's phone with no face in
     it. The server is innocent - both files come back 200, byte for byte, as
     image/webp. These two were the only pictures on the site carrying
     loading="lazy", the only ones sitting in a box of height 0 with
     overflow:hidden, and the only ones with no version on their URL. A browser
     that defers a zero-area image, drops the fetch and then remembers the
     failure has no reason ever to ask again. The first two are gone from the
     markup; this is the third lock - the browser never retries a failed image
     on its own, so one retry here is the difference between a missing face and
     a permanently empty ring. */
  document.querySelectorAll('.who__med img').forEach(function (img) {
    var tried = false;
    function fail() {
      if (!tried) {
        tried = true;
        img.src = img.src.split('#')[0] + (img.src.indexOf('?') < 0 ? '?' : '&') + 'r=1';
        return;
      }
      /* the second attempt failed as well, so the picture is not coming. An
         empty ring with a broken-image glyph inside it reads as a fault the
         visitor is looking at; no medallion at all reads as a card that never
         had one. Showing nothing is the better of the two. */
      if (img.parentNode) img.parentNode.style.display = 'none';
    }
    img.addEventListener('error', fail);
    /* it may already have failed before this file ran */
    if (img.complete && img.naturalWidth === 0) fail();
  });

  /* ------------------------------------------------------------
     10. MENU TO SECTION

     A tap in the menu used to hand the browser an anchor and let it
     scroll there. On this page that meant up to thirty-five thousand
     pixels of smooth scrolling, with the cinematic stage redrawing
     twenty-seven layers the whole way - and on Chrome for Android a
     programmatic smooth scroll is cancelled the moment a finger
     touches the screen, so the tap did nothing at all.

     Now nothing scrolls. A frame crosses the screen in the direction
     the menu is travelling, the position jumps while it covers, and
     the frame leaves. Shahar 1.12: the same move his Baobab site makes
     between pages - fourteen pixels of gap, power4, a shade over a
     second. On to a later section the frame rises, as scrolling down
     does; back to an earlier one it falls.

     From the moment you arrive, scrolling behaves exactly as before.
     ------------------------------------------------------------ */
  (function menuJump() {
    var links = [].slice.call(document.querySelectorAll('.hdr a[href^="#"]'));
    if (!links.length) return;

    /* the order in the menu is the order of travel */
    var ORDER = [];
    links.forEach(function (a) {
      var id = a.getAttribute('href').slice(1);
      if (id && ORDER.indexOf(id) < 0 && document.getElementById(id)) ORDER.push(id);
    });
    if (!ORDER.length) return;

    var cover = document.createElement('div');
    cover.className = 'navjump';
    cover.setAttribute('aria-hidden', 'true');
    cover.innerHTML = '<div class="navjump__f"><span class="navjump__mark">מגלי עולמות</span></div>';
    document.body.appendChild(cover);
    var frame = cover.firstElementChild;

    var IN_MS = 440, OUT_MS = 700, GAP = 14;
    var EASE_IN = 'cubic-bezier(.7,0,.84,0)', EASE_OUT = 'cubic-bezier(.16,1,.3,1)';
    var busy = false;

    function headTop() {
      var h = document.querySelector('.hdr');
      return h ? h.offsetHeight : 0;
    }
    function topOf(id) {
      var el = document.getElementById(id);
      if (!el) return null;
      return Math.max(0, Math.round(el.getBoundingClientRect().top + window.pageYOffset - headTop()));
    }
    function here() {
      var y = window.pageYOffset + headTop() + 4, best = 0;
      ORDER.forEach(function (id, i) { var t = topOf(id); if (t !== null && t <= y) best = i; });
      return best;
    }

    /* the page's own smooth scrolling is what broke on the phone, so the jump
       asks for none of it and puts the setting back when it is done */
    function land(y) {
      /* scrollTo(x, y) obeys the stylesheet, and this stylesheet says smooth -
         which is the very thing that breaks on the phone. Traced: a jump to
         the top was easing down thirty-three thousand pixels over a second and
         a half, behind the cover, where it looked like it had worked. The
         object form with an explicit behaviour is the one that really jumps;
         the inline property is kept as a second lock for anything older. */
      var html = document.documentElement, keep = html.style.scrollBehavior;
      html.style.scrollBehavior = 'auto';
      try { window.scrollTo({ top: y, left: 0, behavior: 'instant' }); }
      catch (e) { window.scrollTo(0, y); }
      html.style.scrollBehavior = keep;
    }

    /* two frames: one to paint, one to promote */
    function raf2() {
      return new Promise(function (res) {
        requestAnimationFrame(function () { requestAnimationFrame(res); });
      });
    }

    function leg(a, b, ms, ease) {
      return frame.animate(
        [{ transform: 'translateY(' + a + 'px)' }, { transform: 'translateY(' + b + 'px)' }],
        { duration: ms, easing: ease, fill: 'both' });
    }

    function go(id) {
      var y = topOf(id);
      if (y === null || busy) return;

      /* the menu must be out of the way before anything moves */
      if (typeof closeMenu === 'function' && nav && nav.classList.contains('on')) closeMenu();
      document.body.style.overflow = '';

      /* already here, or a step away: just be there. a frame crossing the
         screen for two hundred pixels is theatre, not navigation. */
      if (reduced || Math.abs(y - window.pageYOffset) < window.innerHeight * 0.5) {
        land(y);
        history.replaceState(null, '', '#' + id);
        return;
      }

      var dir = ORDER.indexOf(id) < here() ? -1 : 1;
      var span = window.innerHeight + GAP;
      busy = true;

      /* the frame is put on screen, parked off it, a frame before it is asked
         to move. Chrome will not hand a layer to the compositor in the same
         tick it becomes visible, and a frame left on the main thread crawls
         at the fifteen frames a second this page runs at right after a jump
         of twenty-five thousand pixels. */
      frame.style.transform = 'translateY(' + (dir * span) + 'px)';
      cover.classList.add('on');

      raf2().then(function () {
        return leg(dir * span, 0, IN_MS, EASE_IN).finished;
      }).then(function () {
        land(y);
        /* one frame for the stage to paint where we landed, so the cover does
           not pull away from a backdrop that is still the one we left */
        return new Promise(function (go2) { requestAnimationFrame(function () { go2(); }); });
      }).then(function () {
        return leg(0, -dir * span, OUT_MS, EASE_OUT).finished;
      }).then(done, done);

      function done() {
        cover.classList.remove('on');
        frame.getAnimations().forEach(function (x) { x.cancel(); });
        frame.style.transform = '';
        busy = false;
        try { history.replaceState(null, '', '#' + id); } catch (e) {}
      }
    }

    /* delegated, so a tap that lands on anything inside the link still counts */
    document.querySelector('.hdr').addEventListener('click', function (e) {
      var a = e.target.closest ? e.target.closest('a[href^="#"]') : null;
      if (!a || !this.contains(a)) return;
      var id = a.getAttribute('href').slice(1);
      if (!id || !document.getElementById(id)) return;
      e.preventDefault();
      go(id);
    });
  })();

  /* ------------------------------------------------------------
     11. BOOT
     ------------------------------------------------------------ */
  document.getElementById('yr').textContent = new Date().getFullYear();

  var saved = null;
  try { saved = localStorage.getItem('mo_lang'); } catch (e) {}
  applyLang(saved === 'en' ? 'en' : 'he');


  /* the three moments worth counting, beyond a page view: someone asked to be
     contacted, someone took the brochure away to read or forward, and someone
     opened a conversation. Everything else is noise. */
  document.querySelectorAll('a[href*="pdf/"]').forEach(function (a) {
    a.addEventListener('click', function () { track('brochure_downloaded'); });
  });
  document.querySelectorAll('a[href*="wa.me"], #waLink').forEach(function (a) {
    a.addEventListener('click', function () { track('whatsapp_opened'); });
  });

  mapArm();          /* the frame comes in, and the route draws itself, on first reveal */
  (function () {
    var b = document.getElementById('jwide');
    if (b) b.addEventListener('click', mapWideToggle);
    /* the canvas width on a phone is a function of the zoom AND of the screen,
       so a turn of the phone has to be repainted or the canvas keeps a width
       that belonged to the other orientation */
    var t = null;
    window.addEventListener('resize', function () {
      clearTimeout(t);
      t = setTimeout(function () { if (mapView) mapPaint(mapView); }, 120);
    });
  })();
  observeReveals();
  window.addEventListener('scroll', onScroll, { passive: true });
  paint();
})();
