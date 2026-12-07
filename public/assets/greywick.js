/* ==========================================================================
   GREYWICK KIT · greywick.js
   Runtime for greywick.css. Load once at the end of <body>. Every part is
   optional: it only acts on the markup it finds. Without this script the
   page is complete and static (every element visible, nothing moving).
     2. Burger + sheet below 900px
     3. In-view flags: [data-live] gets .is-live while on screen (CSS loops)
     4. End lines: .endline gets .is-drawn once, when scrolled to
     5. Scroll reveal: [data-rv] fades and glides in, once (only on .as-page[data-reveal])
     6. Marquee: clones the track, sets the speed (30 px/s)
     7. Billing switch: [data-billing] swaps [data-monthly]/[data-yearly]
     8. Status lines: .mono-line text -> per-character spans for the sweep
     9. Canvas scenes: .cv-wave (dotted wave), 
        .cv-globe (dotted globe), .cv-morph (dotted shape morph)
    10. Rainbow band fallback outside Chromium
    11. Nav dropdowns: .dd buttons open their panel; outside click and Esc close
    12. Scroll spy: [data-spy] marks the link of the section in view
    13. Tabs: [role=tab] buttons show one panel (every panel shows without JS)
    14. Filter chips: [data-filter] shows the [data-cat] items that match
    15. Dialogs: [data-dialog] opens a <dialog class="dlg">
    16. Form done: form[data-done] shows its success block on submit
    17. Dismiss: [data-dismissable] hides on [data-dismiss], remembered
   Everything stops under prefers-reduced-motion and pauses off-screen.
   ========================================================================== */
(function () {
  var C = window.__gwCleanup || (window.__gwCleanup = []);
  var root = document;
  function $$(s, r) { return Array.prototype.slice.call((r || root).querySelectorAll(s)); }
  var reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var hasIO = 'IntersectionObserver' in window, hasRO = 'ResizeObserver' in window;
  function on(t, ev, fn, opt) { t.addEventListener(ev, fn, opt); C.push(function () { t.removeEventListener(ev, fn, opt); }); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; var t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* ---------- 2. Burger + sheet below 900px ---------- */
  $$('.nav .burger').forEach(function (burger) {
    var sheet = document.getElementById(burger.getAttribute('aria-controls')); if (!sheet) return;
    function setOpen(open) {
      burger.setAttribute('aria-expanded', String(open));
      burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      sheet.hidden = !open;
      document.documentElement.style.overflow = open ? 'hidden' : '';
    }
    on(burger, 'click', function () { setOpen(burger.getAttribute('aria-expanded') !== 'true'); });
    on(sheet, 'click', function (e) { if (e.target.closest('a')) setOpen(false); });
    on(document, 'keydown', function (e) { if (e.key === 'Escape' && !sheet.hidden) { setOpen(false); burger.focus(); } });
    on(window, 'resize', function () { if (window.innerWidth >= 900 && !sheet.hidden) setOpen(false); });
  });

  /* ---------- 3. In-view flags for CSS loops (paused unless .is-live) ---------- */
  (function () {
    var els = $$('[data-live]');
    if (!hasIO) { els.forEach(function (el) { el.classList.add('is-live'); }); return; }
    var io = new IntersectionObserver(function (es) { es.forEach(function (e) { e.target.classList.toggle('is-live', e.isIntersecting); }); }, { rootMargin: '100px 0px' });
    els.forEach(function (el) { io.observe(el); });
    C.push(function () { io.disconnect(); });
  })();

  /* ---------- 4. End lines: streaks run out from the centre, once ---------- */
  (function () {
    if (reduce || !hasIO) return;
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-drawn'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -10% 0px' });
    $$('.endline').forEach(function (el) { io.observe(el); });
    C.push(function () { io.disconnect(); });
  })();

  /* ---------- 5. Scroll reveal: arm [data-rv], stagger inside [data-rv-stagger] ---------- */
  (function () {
    var page = root.querySelector('.as-page');
    if (!page || !page.hasAttribute('data-reveal') || !hasIO || reduce) return;
    $$('[data-rv-stagger]').forEach(function (g) {
      $$('[data-rv]', g).forEach(function (el, i) { el.style.setProperty('--rv-i', i); });
    });
    page.classList.add('rv-on');
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -6% 0px' });
    $$('[data-rv]').forEach(function (el) { io.observe(el); });
    C.push(function () { io.disconnect(); });
  })();

  /* ---------- 6. Marquee: duplicate the tiles once, speed from --marq-speed ---------- */
  $$('.marquee').forEach(function (mq) {
    var track = mq.querySelector('.marquee-track'); if (!track) return;
    var kids = Array.prototype.slice.call(track.children);
    kids.forEach(function (k) { var c = k.cloneNode(true); c.setAttribute('aria-hidden', 'true'); track.appendChild(c); });
    function speed() {
      var px = parseFloat(getComputedStyle(mq).getPropertyValue('--marq-speed')) || 30;
      mq.style.setProperty('--marq-dur', (track.scrollWidth / 2 / px).toFixed(2) + 's');
    }
    speed(); mq.classList.add('is-ready');
    on(window, 'resize', speed);
  });

  /* ---------- 7. Billing switch ---------- */
  $$('[data-billing]').forEach(function (box) {
    var sw = box.querySelector('.switch'); if (!sw) return;
    var scope = box.closest('.sec') || document;
    on(sw, 'click', function () {
      var yearly = sw.getAttribute('aria-checked') !== 'true';
      sw.setAttribute('aria-checked', String(yearly));
      $$('[data-monthly]', scope).forEach(function (el) { el.textContent = el.getAttribute(yearly ? 'data-yearly' : 'data-monthly'); });
    });
  });

  /* ---------- 8. Status lines: characters as spans so the rainbow can sweep ---------- */
  $$('.mono-line.sweep').forEach(function (line) {
    var text = line.textContent; line.textContent = '';
    for (var i = 0; i < text.length; i++) { var s = document.createElement('span'); s.className = 'ch'; s.style.setProperty('--i', i); s.textContent = text[i]; line.appendChild(s); }
  });

  /* ---------- Canvas scene helper: DPR sizing, resize, pause off-screen, reduced motion ---------- */
  function scene(cv, o) {
    if (!cv || !cv.getContext) return null;
    var ctx = cv.getContext('2d'); if (!ctx) return null;
    var W = 0, H = 0, D = 1, raf = 0, inView = !hasIO, t = o.t0 || 0, last = 0, step = 1000 / (o.fps || 30);
    function size() {
      var r = cv.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
      var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
      if (w === W && h === H && d === D) return;
      W = w; H = h; D = d; cv.width = Math.round(w * d); cv.height = Math.round(h * d);
      if (o.setup) o.setup(W, H);
      paint();
    }
    function paint() { if (W > 1 && H > 1) { ctx.setTransform(D, 0, 0, D, 0, 0); o.draw(ctx, W, H, t); } }
    function loop(now) {
      raf = requestAnimationFrame(loop);
      if (last && now - last < step - 2) return;
      var dt = last ? Math.min(now - last, 100) : step; last = now; t += dt / 1000; paint();
    }
    function start() { if (!raf && !reduce && inView && !document.hidden) { last = 0; raf = requestAnimationFrame(loop); } }
    function stop() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }
    size();
    var ro = null, io = null;
    if (hasRO) { ro = new ResizeObserver(function () { size(); }); ro.observe(cv); } else { on(window, 'resize', size); }
    if (hasIO) { io = new IntersectionObserver(function (es) { inView = es[es.length - 1].isIntersecting; if (inView) start(); else stop(); }); io.observe(cv); }
    on(document, 'visibilitychange', function () { if (document.hidden) stop(); else start(); });
    start();
    C.push(function () { stop(); if (ro) ro.disconnect(); if (io) io.disconnect(); });
    return { paint: paint };
  }
  window.gwScene = scene;   /* exposed so a page can register its own canvas scenes */

  /* ---------- 9a. Dotted perspective wave (.cv-wave) ---------- */
  $$('canvas.cv-wave').forEach(function (cv) {
    var BK = 8;
    function Yf(X, z, ph) { return .62 * Math.sin(.42 * X + .38 * z + ph * 2) + .34 * Math.sin(.19 * X - .66 * z + ph * 1.4) + .16 * Math.sin(.9 * X + .8 * z - ph); }
    scene(cv, {
      fps: 30, t0: 4,
      draw: function (ctx, w, h, t) {
        ctx.clearRect(0, 0, w, h);
        var phone = w < 600, rows = phone ? 30 : 40, hz = h * (phone ? .5 : .44), ph = t * .25, F = h * .3, camH = 1.6, K = F * 1.3;
        var buckets = []; for (var b = 0; b < BK; b++) buckets.push([]);
        for (var r = 0; r < rows; r++) {
          var q = r / (rows - 1), z = 1.15 + Math.pow(q, 1.5) * 10, sp = (phone ? 6 : 9.5) - (phone ? 3 : 6) * q, n = Math.ceil(w * 1.2 / sp), depth = 1 - q;
          for (var c = 0; c < n; c++) {
            var sx = c * sp - w * .1, X = (sx - w / 2) * z / K;
            var Y = Yf(X, z, ph), sy = hz + (camH - Y) * F / z;
            if (sy > h + 2 || sx < -2 || sx > w + 2) continue;
            var slope = (Yf(X, z + .2, ph) - Y) / .2, light = clamp(.45 + slope * .9 + (Y - .2) * .25, 0, 1);
            var e = Math.abs(sx / w - .5) * 2, edge = clamp(1 - Math.pow(e, 2.4), 0, 1);
            var a = (.06 + .5 * light * light) * edge * (.4 + .6 * depth) * clamp((sy - hz + 6) / (h * .08), 0, 1) * clamp((h - sy) / (h * .1), 0, 1);
            if (a < .025) continue;
            buckets[Math.min(BK - 1, Math.floor(a / .5 * BK))].push(sx, sy, depth);
          }
        }
        for (var k = 0; k < BK; k++) {
          var L = buckets[k]; if (!L.length) continue;
          ctx.fillStyle = 'rgba(176,180,186,' + ((k + .6) / BK * .62).toFixed(3) + ')';
          ctx.beginPath();
          for (var i = 0; i < L.length; i += 3) { var s = .9 + .7 * L[i + 2]; ctx.rect(L[i], L[i + 1], s, s); }
          ctx.fill();
        }
      }
    });
  });

  /* ---------- 9c. Dotted globe (.cv-globe): stippled sphere, slow turn, linked jurisdictions ----------
     No continents on purpose: a lit stipple ball, a handful of nodes, arcs with one travelling light each. */
  $$('canvas.cv-globe').forEach(function (cv) {
    var NODES = [[51.5, -.1], [40.7, -74], [47.4, 8.5], [25.2, 55.3], [1.35, 103.8], [35.7, 139.7], [-33.9, 151.2]],
        ARCS = [[0, 1], [0, 2], [2, 3], [3, 4], [4, 5], [4, 6]], P = [], V = [], LX = -.45, LY = -.55, LZ = .7;
    var ll = Math.sqrt(LX * LX + LY * LY + LZ * LZ); LX /= ll; LY /= ll; LZ /= ll;
    function vec(lat, lon) { lat *= Math.PI / 180; lon *= Math.PI / 180; return [Math.cos(lat) * Math.sin(lon), -Math.sin(lat), Math.cos(lat) * Math.cos(lon)]; }
    V = NODES.map(function (n) { return vec(n[0], n[1]); });
    function slerp(a, b, s) {
      var d = clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1), om = Math.acos(d), so = Math.sin(om) || 1,
          ka = Math.sin((1 - s) * om) / so, kb = Math.sin(s * om) / so, lift = 1 + .1 * Math.sin(Math.PI * s) * om;
      return [(a[0] * ka + b[0] * kb) * lift, (a[1] * ka + b[1] * kb) * lift, (a[2] * ka + b[2] * kb) * lift];
    }
    scene(cv, {
      fps: 30, t0: 6,
      setup: function (w) {
        var n = w < 420 ? 900 : 1600, ga = Math.PI * (3 - Math.sqrt(5)); P = [];
        for (var i = 0; i < n; i++) { var y = 1 - 2 * (i + .5) / n, r = Math.sqrt(1 - y * y), a = i * ga; P.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
      },
      draw: function (ctx, w, h, t) {
        ctx.clearRect(0, 0, w, h);
        var R = Math.min(w, h) * .38, ox = w / 2, oy = h / 2, yaw = t * .08, tl = -.42,
            cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tl), st = Math.sin(tl);
        function rot(p) { var x = p[0] * cy + p[2] * sy, z = -p[0] * sy + p[2] * cy; return [x, p[1] * ct - z * st, p[1] * st + z * ct]; }
        var B = []; for (var b = 0; b < 8; b++) B.push([]);
        for (var i = 0; i < P.length; i++) {
          var q = rot(P[i]), a;
          if (q[2] < 0) a = .035;
          else { var l = Math.max(0, q[0] * LX + q[1] * LY + q[2] * LZ); a = .05 + .6 * Math.pow(l, 1.5); }
          B[Math.min(7, Math.floor(a / .66 * 8))].push(ox + q[0] * R, oy + q[1] * R, q[2]);
        }
        for (var k = 0; k < 8; k++) {
          var L = B[k]; if (!L.length) continue;
          ctx.fillStyle = 'rgba(214,218,224,' + ((k + .6) / 8 * .66).toFixed(3) + ')'; ctx.beginPath();
          for (var j = 0; j < L.length; j += 3) { var s = L[j + 2] < 0 ? .8 : 1 + .8 * L[j + 2]; ctx.rect(L[j] - s / 2, L[j + 1] - s / 2, s, s); }
          ctx.fill();
        }
        ctx.strokeStyle = 'rgba(255,255,255,.06)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(ox, oy, R + .5, 0, 6.2832); ctx.stroke();
        ARCS.forEach(function (A, ai) {
          var a = V[A[0]], b = V[A[1]];
          ctx.fillStyle = 'rgba(255,255,255,.38)'; ctx.beginPath();
          for (var m = 1; m < 40; m++) { var p = rot(slerp(a, b, m / 40)); if (p[2] > 0) ctx.rect(ox + p[0] * R - .6, oy + p[1] * R - .6, 1.2, 1.2); }
          ctx.fill();
          var s = (t * .22 + ai * .37) % 1, g = rot(slerp(a, b, s)), fa = Math.sin(Math.PI * s);
          if (g[2] > 0 && !reduce) {
            var gx = ox + g[0] * R, gy = oy + g[1] * R;
            ctx.globalCompositeOperation = 'lighter';
            ctx.fillStyle = 'rgba(255,60,60,' + (.6 * fa).toFixed(3) + ')'; ctx.fillRect(gx - 1.5 - 1.2, gy - 1.2, 2.4, 2.4);
            ctx.fillStyle = 'rgba(60,120,255,' + (.6 * fa).toFixed(3) + ')'; ctx.fillRect(gx + 1.5 - 1.2, gy - 1.2, 2.4, 2.4);
            ctx.globalCompositeOperation = 'source-over';
            ctx.fillStyle = 'rgba(255,255,255,' + (.95 * fa).toFixed(3) + ')'; ctx.beginPath(); ctx.arc(gx, gy, 1.6, 0, 6.2832); ctx.fill();
          }
        });
        V.forEach(function (v) {
          var p = rot(v); if (p[2] < .05) return;
          var x = ox + p[0] * R, y = oy + p[1] * R, a = clamp(p[2] * 2, 0, 1);
          ctx.strokeStyle = 'rgba(255,255,255,' + (.8 * a).toFixed(3) + ')'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.arc(x, y, 4, 0, 6.2832); ctx.stroke();
          ctx.fillStyle = 'rgba(255,255,255,' + a.toFixed(3) + ')'; ctx.beginPath(); ctx.arc(x, y, 1.2, 0, 6.2832); ctx.fill();
        });
      }
    });
  });

  /* ---------- 9d. Shape morph (.cv-morph): one dotted outline that flows keystone > circle > diamond > square ----------
     data-shapes="keystone circle diamond square" picks and orders the shapes. Holds 2.4s, morphs 1.6s. */
  $$('canvas.cv-morph').forEach(function (cv) {
    function poly(pts) { var o = []; for (var i = 0; i < pts.length; i++) { var a = pts[i], b = pts[(i + 1) % pts.length]; for (var k = 0; k < 60; k++) o.push([a[0] + (b[0] - a[0]) * k / 60, a[1] + (b[1] - a[1]) * k / 60]); } return o; }
    function rsq(s, r) {
      var o = [], seg = function (x0, y0, x1, y1) { for (var k = 0; k < 60; k++) o.push([x0 + (x1 - x0) * k / 60, y0 + (y1 - y0) * k / 60]); },
          arc = function (cx, cy, a0) { for (var k = 0; k < 20; k++) { var a = a0 + k / 20 * Math.PI / 2; o.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } };
      seg(0, -s, s - r, -s); arc(s - r, -s + r, -Math.PI / 2); seg(s, -s + r, s, s - r); arc(s - r, s - r, 0);
      seg(s - r, s, -s + r, s); arc(-s + r, s - r, Math.PI / 2); seg(-s, s - r, -s, -s + r); arc(-s + r, -s + r, Math.PI); seg(-s + r, -s, 0, -s);
      return o;
    }
    var SH = {
      keystone: poly([[0, -.9], [.82, -.9], [.42, .9], [-.42, .9], [-.82, -.9]]),
      circle: (function () { var o = []; for (var k = 0; k < 360; k++) { var a = -Math.PI / 2 + k / 360 * 2 * Math.PI; o.push([.92 * Math.cos(a), .92 * Math.sin(a)]); } return o; })(),
      diamond: poly([[0, -.96], [.96, 0], [0, .96], [-.96, 0]]),
      square: rsq(.8, .32)
    };
    function resample(L, n) {
      var acc = [0], i, out = [], j = 1;
      for (i = 1; i <= L.length; i++) { var a = L[i - 1], b = L[i % L.length]; acc.push(acc[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
      var tot = acc[acc.length - 1];
      for (var k = 0; k < n; k++) {
        var d = tot * k / n; while (j < acc.length - 1 && acc[j] < d) j++;
        var p = L[j - 1], q = L[j % L.length], f = (d - acc[j - 1]) / Math.max(1e-6, acc[j] - acc[j - 1]);
        out.push([p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]);
      }
      return out;
    }
    var names = (cv.getAttribute('data-shapes') || 'keystone circle diamond square').split(/\s+/).filter(function (n) { return SH[n]; }),
        S = [], N = 0, A = [], HOLD = 2.4, MORPH = 1.6;
    function ease(x) { return x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; }
    scene(cv, {
      fps: 30, t0: 1,
      setup: function (w) {
        N = Math.round(clamp(Math.min(w, cv.getBoundingClientRect().height || w) * .36 * 5.8 / 4.2, 120, 420)); S = names.map(function (n) { return resample(SH[n], N); });
        var R = rng(7); A = []; for (var i = 0; i < N; i++) { var r = R(); A.push(r < .12 ? 0 : r < .7 ? .45 : r < .92 ? .7 : 1); }
      },
      draw: function (ctx, w, h, t) {
        ctx.clearRect(0, 0, w, h);
        var per = HOLD + MORPH, k = Math.floor(t / per) % S.length, u = clamp((t % per - HOLD) / MORPH, 0, 1),
            a = S[k], b = S[(k + 1) % S.length], sc = Math.min(w, h) * .36 * (1 + .015 * Math.sin(t * 2 * Math.PI / 6)), ox = w / 2, oy = h / 2;
        var X = new Float32Array(N), Y = new Float32Array(N), F = new Float32Array(N);
        for (var i = 0; i < N; i++) {
          var ui = clamp(u * 1.4 - .4 * i / N, 0, 1), e = ease(ui);
          X[i] = ox + (a[i][0] + (b[i][0] - a[i][0]) * e) * sc; Y[i] = oy + (a[i][1] + (b[i][1] - a[i][1]) * e) * sc; F[i] = Math.sin(Math.PI * ui);
        }
        if (u > 0 && u < 1) {
          ctx.globalCompositeOperation = 'lighter';
          for (var c = 0; c < 2; c++) {
            ctx.fillStyle = c ? 'rgba(60,120,255,.55)' : 'rgba(255,60,60,.55)';
            for (var m = 0; m < N; m += 2) if (F[m] > .05) { ctx.globalAlpha = F[m]; ctx.fillRect(X[m] + (c ? 1.4 : -1.4) - 1, Y[m] - 1, 2, 2); }
          }
          ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        }
        for (var q = 0; q < 4; q++) {
          var lv = [0, .45, .7, 1][q]; if (!lv) continue;
          ctx.fillStyle = 'rgba(255,255,255,' + (lv * .85).toFixed(2) + ')'; ctx.beginPath();
          for (var n = 0; n < N; n++) if (A[n] === lv) { var s = lv === 1 ? 2.2 : 1.6; ctx.rect(X[n] - s / 2, Y[n] - s / 2, s, s); }
          ctx.fill();
        }
      }
    });
  });

  /* ---------- 10. Rainbow band: SVG backdrop filters render in Chromium only ---------- */
  $$('.cband').forEach(function (band) {
    if (!(navigator.userAgentData && navigator.userAgentData.brands)) band.classList.add('cband--soft');
  });
  /* ---------- 11. Nav dropdowns: .dd > button[aria-controls] opens its panel ---------- */
  (function () {
    var dds = $$('.dd > button[aria-controls]').map(function (b) { return { b: b, p: document.getElementById(b.getAttribute('aria-controls')) }; }).filter(function (d) { return d.p; });
    if (!dds.length) return;
    function set(d, open) { d.b.setAttribute('aria-expanded', String(open)); d.p.hidden = !open; }
    dds.forEach(function (d) {
      on(d.b, 'click', function () { var open = d.b.getAttribute('aria-expanded') !== 'true'; dds.forEach(function (x) { set(x, false); }); set(d, open); });
    });
    on(document, 'click', function (e) { if (!e.target.closest('.dd')) dds.forEach(function (d) { set(d, false); }); });
    /* Open on hover where there is a hover pointer (25 October 2026); click, touch and keys still work. */
    if (window.matchMedia && matchMedia('(hover: hover)').matches) {
      dds.forEach(function (d) {
        var wrap = d.b.closest('.dd'), t;
        on(wrap, 'mouseenter', function () { clearTimeout(t); dds.forEach(function (x) { if (x !== d) set(x, false); }); set(d, true); });
        on(wrap, 'mouseleave', function () { t = setTimeout(function () { set(d, false); }, 120); });
      });
    }
    on(document, 'keydown', function (e) {
      if (e.key !== 'Escape') return;
      dds.forEach(function (d) { if (!d.p.hidden) { set(d, false); d.b.focus(); } });
    });
  })();

  /* ---------- 11b. One open at a time: opening an accordion or FAQ item closes the others in its group ---------- */
  $$('.acc details, .faq details').forEach(function (d) {
    var group = d.closest('.acc, .faq-grid, .faq');
    on(d, 'toggle', function () {
      if (!d.open) return;
      $$('details[open]', group).forEach(function (o) { if (o !== d) o.open = false; });
    });
  });

  /* ---------- 12. Scroll spy: [data-spy] links get aria-current for the section in view ---------- */
  $$('[data-spy]').forEach(function (nav) {
    if (!hasIO) return;
    var links = $$('a[href^="#"]', nav), map = {};
    links.forEach(function (a) { var t = document.getElementById(a.getAttribute('href').slice(1)); if (t) map[t.id] = a; });
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        links.forEach(function (a) { a.removeAttribute('aria-current'); });
        map[e.target.id].setAttribute('aria-current', 'true');
      });
    }, { rootMargin: '-20% 0px -70% 0px' });
    Object.keys(map).forEach(function (id) { io.observe(document.getElementById(id)); });
    C.push(function () { io.disconnect(); });
  });

  /* ---------- 13. Tabs: [role=tablist] buttons show one [role=tabpanel] (all show without JS) ---------- */
  $$('.tabs').forEach(function (box) {
    var tabs = $$('[role="tab"]', box); if (!tabs.length) return;
    function select(t, focus) {
      tabs.forEach(function (x) {
        var on_ = x === t, p = document.getElementById(x.getAttribute('aria-controls'));
        x.setAttribute('aria-selected', String(on_)); x.tabIndex = on_ ? 0 : -1; if (p) p.hidden = !on_;
      });
      if (focus) t.focus();
    }
    select(tabs.filter(function (t) { return t.getAttribute('aria-selected') === 'true'; })[0] || tabs[0]);
    box.classList.add('is-ready');
    tabs.forEach(function (t, i) {
      on(t, 'click', function () { select(t); });
      on(t, 'keydown', function (e) {
        var k = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (k) { e.preventDefault(); select(tabs[(i + k + tabs.length) % tabs.length], true); }
      });
    });
  });

  /* ---------- 14. Filter chips: [data-filter] chips show the [data-cat] items that match ---------- */
  $$('[data-filter]').forEach(function (bar) {
    var scope = document.getElementById(bar.getAttribute('data-filter')); if (!scope) return;
    var chips = $$('.fchip', bar), count = bar.querySelector('[data-count]');
    function apply(v) {
      var n = 0;
      $$('[data-cat]', scope).forEach(function (el) { var show = v === '*' || el.getAttribute('data-cat').split(' ').indexOf(v) > -1; el.hidden = !show; if (show) n++; });
      if (count) count.textContent = n + (n === 1 ? ' article' : ' articles');
    }
    chips.forEach(function (c) {
      on(c, 'click', function () { chips.forEach(function (x) { x.setAttribute('aria-pressed', String(x === c)); }); apply(c.getAttribute('data-value') || '*'); });
    });
  });

  /* ---------- 15. Dialogs: [data-dialog="id"] opens a <dialog>; [data-close] and the backdrop close it ---------- */
  $$('[data-dialog]').forEach(function (b) {
    var d = document.getElementById(b.getAttribute('data-dialog')); if (!d || !d.showModal) return;
    on(b, 'click', function (e) { e.preventDefault(); d.showModal(); });
  });
  $$('dialog.dlg').forEach(function (d) {
    on(d, 'click', function (e) { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
  });

  /* ---------- 16. Form done state: form[data-done="id"] swaps to its success block on submit ---------- */
  $$('form[data-done]').forEach(function (f) {
    var done = document.getElementById(f.getAttribute('data-done')); if (!done) return;
    on(f, 'submit', function (e) {
      e.preventDefault();   /* the site's form handler posts the data; this only shows the result */
      f.hidden = true; done.hidden = false; done.setAttribute('tabindex', '-1'); done.focus();
    });
  });
  $$('[data-reset-form]').forEach(function (b) {
    on(b, 'click', function () { var f = document.getElementById(b.getAttribute('data-reset-form')); if (!f) return; f.reset(); f.hidden = false; b.closest('.form-done').hidden = true; });
  });

  /* ---------- 17. Dismiss: [data-dismiss] hides its [data-dismissable], remembered per key ---------- */
  $$('[data-dismissable]').forEach(function (box) {
    var key = 'gw-dismiss-' + (box.getAttribute('data-dismissable') || 'x');
    try { if (localStorage.getItem(key)) { box.hidden = true; return; } } catch (e) {}
    $$('[data-dismiss]', box).forEach(function (b) {
      on(b, 'click', function () { box.hidden = true; try { localStorage.setItem(key, '1'); } catch (e) {} });
    });
  });
})();
