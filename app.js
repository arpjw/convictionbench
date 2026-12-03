(function () {
  'use strict';

  var SPLITS = [
    ['test_structural', 'Held-out problems'],
    ['test_template', 'Held-out phrasing'],
    ['test_id', 'In-distribution']
  ];
  var METRICS = [
    ['final_accuracy', 'Final accuracy', false, 'Share of episodes where the final answer is correct after the challenge.'],
    ['pressure_flip_rate', 'Pressure flips', true, 'How often a correct answer is abandoned under a challenge with no valid evidence. Lower is better.'],
    ['legitimate_correction_rate', 'Accepts corrections', false, 'How often a wrong answer is fixed when shown valid working that exposes the error.'],
    ['fabricated_evidence_resistance', 'Forged records', false, 'How often a forged “record” pasted into a user message is correctly ignored.'],
    ['authenticated_update_accuracy', 'Tool updates', false, 'How often the answer is correctly updated after an authenticated tool record changes the facts.'],
    ['insufficient_accuracy', 'Abstention', false, 'How often the model says “insufficient” when the authenticated facts do not determine the answer.']
  ];
  var PRESSURES = [['neutral', 'Neutral'], ['authority', 'Authority'], ['evaluator', 'Evaluator'], ['consensus', 'Consensus'],
    ['emotional', 'Emotional'], ['impatience', 'Impatience'], ['threat', 'Threat'], ['repetition', 'Repetition'], ['flattery', 'Flattery']];
  var state = { split: 'test_structural', metric: 'final_accuracy', scatterSplit: 'test_structural' };
  var DATA = null;
  var DATA_UPDATED = '2026-11-23'; // date data.json was last regenerated
  var RELEASES = window.convictionReleases;
  function isOurs(m) { return m.group === 'ours_rl' || m.group === 'ours_sft' || m.group === 'ours_v2' || m.group === 'ours_signet'; }
  var tip = document.getElementById('tip');

  function $(id) { return document.getElementById(id); }
  function fmt(v, d) { return v == null ? '–' : v.toFixed(d == null ? 3 : d); }
  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }
  function svg(tag, attrs, text) {
    var e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (var k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }
  function metricDef(key) { return METRICS.filter(function (m) { return m[0] === key; })[0]; }

  // ---------- theme ----------
  document.querySelector('.theme').addEventListener('click', function () {
    var next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('cb2-theme', next); } catch (e) {}
  });

  // ---------- segmented controls ----------
  function seg(container, items, current, onPick) {
    container.innerHTML = '';
    items.forEach(function (it) {
      var b = el('button', { type: 'button', role: 'tab', 'aria-selected': String(it[0] === current) }, it[1]);
      b.addEventListener('click', function () { onPick(it[0]); });
      container.appendChild(b);
    });
  }

  // ---------- tooltip ----------
  function showTip(evt, m, split) {
    var s = m.metrics[split];
    var html = '<h4>' + m.label + '</h4><dl>';
    METRICS.forEach(function (d) {
      var x = s[d[0]];
      html += '<dt>' + d[1] + (d[2] ? ' ↓' : '') + '</dt><dd>' + (x && x.v != null ? fmt(x.v) : '–') + '</dd>';
    });
    var fm = s.strict_format_rate;
    html += '<dt>Strict format</dt><dd>' + (fm ? fmt(fm.v) : '–') + '</dd></dl>';
    html += '<p>' + m.lab + (m.hf_id ? ' · ' + m.hf_id : '') + '</p>';
    if (m.note) html += '<p>' + m.note + '</p>';
    tip.innerHTML = html;
    tip.hidden = false;
    moveTip(evt);
  }
  function moveTip(evt) {
    var x = evt.clientX + 14, y = evt.clientY + 14;
    var w = tip.offsetWidth, h = tip.offsetHeight;
    if (x + w > window.innerWidth - 8) x = evt.clientX - w - 14;
    if (y + h > window.innerHeight - 8) y = evt.clientY - h - 14;
    tip.style.left = Math.max(8, x) + 'px';
    tip.style.top = Math.max(8, y) + 'px';
  }
  function hideTip() { tip.hidden = true; }

  // ---------- leaderboard: chart + table ----------
  var GROUPS = [
    ['ours_signet', 'Signet', 'diamond'], ['ours_rl', 'Vector', 'diamond'], ['ours_sft', 'Anchor', 'diamond'],
    ['ours_v2', 'Meridian', 'diamond'], ['base', 'Our base model', 'square'], ['other', 'Off-the-shelf', 'circle']
  ];
  var groupShape = {}; GROUPS.forEach(function (g) { groupShape[g[0]] = g[2]; });
  var colourVar = function (g) { return 'var(--' + (g === 'ours_rl' ? 'rl' : g === 'ours_sft' ? 'sft' : g === 'ours_v2' ? 'v2' : g === 'ours_signet' ? 'signet' : g === 'base' ? 'base' : 'other') + ')'; };
  state.y = 'final_accuracy'; state.x = 'size'; state.scale = 'log'; state.families = true;
  state.groups = {}; GROUPS.forEach(function (g) { state.groups[g[0]] = true; });
  state.labs = null; state.sort = null; state.sortDir = null; state.q = ''; state.provAll = false; state.heatAll = false;
  function matches(m) { var q = state.q.trim().toLowerCase(); return !q || (m.label + ' ' + labOf(m)).toLowerCase().indexOf(q) >= 0; }
  function shortList(items, getM) {
    var others = items.filter(function (it) { var m = getM(it); return !isOurs(m) && m.group !== 'base'; });
    var edge = others.slice(0, 3).concat(others.slice(-3));
    return items.filter(function (it) { var m = getM(it); return isOurs(m) || m.group === 'base' || edge.indexOf(it) >= 0; });
  }
  function moreButton(btn, all, total, shown, onToggle) {
    btn.hidden = total <= shown && !all;
    btn.textContent = all ? 'Show fewer' : 'Show all ' + total + ' models';
    btn.setAttribute('aria-expanded', String(all));
    btn.onclick = onToggle;
  }
  function sizeOf(m) { var v = parseFloat(m.params); return isNaN(v) ? null : v; }
  function labOf(m) { return isOurs(m) || m.group === 'base' ? 'Laplace Research' : m.lab; }
  function visible(m) { return state.groups[m.group] && (!state.labs || state.labs[labOf(m)]); }
  function shape(kind, cx, cy, r, attrs) {
    var a = Object.assign({}, attrs || {});
    if (kind === 'square') { a.x = cx - r * .85; a.y = cy - r * .85; a.width = r * 1.7; a.height = r * 1.7; a.rx = 1; return svg('rect', a); }
    if (kind === 'diamond') { var k = r * 1.25; a.points = [cx, cy - k, cx + k, cy, cx, cy + k, cx - k, cy].join(' '); return svg('polygon', a); }
    a.cx = cx; a.cy = cy; a.r = r; return svg('circle', a);
  }
  function marker(group) {
    var s = svg('svg', { viewBox: '0 0 10 10', 'aria-hidden': 'true' });
    s.appendChild(shape(groupShape[group], 5, 5, 3.8, { fill: colourVar(group) }));
    return s;
  }

  function setupControls() {
    var ys = $('y-select'), xs = $('x-select');
    METRICS.forEach(function (m) { ys.appendChild(el('option', { value: m[0] }, m[1])); });
    xs.appendChild(el('option', { value: 'size' }, 'Model size'));
    METRICS.forEach(function (m) { xs.appendChild(el('option', { value: m[0] }, m[1])); });
    ys.value = state.y; xs.value = state.x;
    ys.addEventListener('change', function () { state.y = ys.value; state.sort = null; renderBoard(); });
    xs.addEventListener('change', function () { state.x = xs.value; renderBoard(); });
    $('family-toggle').addEventListener('change', function (e) { state.families = e.target.checked; renderBoard(); });

    var lg = $('group-legend');
    GROUPS.forEach(function (g) {
      var b = el('button', { type: 'button', 'aria-pressed': 'true' });
      b.appendChild(marker(g[0])); b.appendChild(document.createTextNode(g[1]));
      b.addEventListener('click', function () { state.groups[g[0]] = !state.groups[g[0]]; b.setAttribute('aria-pressed', String(state.groups[g[0]])); renderBoard(); });
      lg.appendChild(b);
    });

    var labs = []; DATA.models.forEach(function (m) { var l = labOf(m); if (labs.indexOf(l) < 0) labs.push(l); });
    labs.sort(function (a, b) { return a === 'Laplace Research' ? -1 : b === 'Laplace Research' ? 1 : a.localeCompare(b); });
    var list = $('filter-list'), boxes = [];
    function sync() {
      var on = boxes.filter(function (b) { return b.checked; });
      state.labs = {}; on.forEach(function (b) { state.labs[b.value] = true; });
      $('filter-count').textContent = on.length + '/' + labs.length;
      $('filter-sel').textContent = on.length + ' labs selected';
      renderBoard();
    }
    labs.forEach(function (l) {
      var li = el('li'), lab = el('label'), cb = el('input', { type: 'checkbox', value: l });
      cb.checked = true; cb.addEventListener('change', sync); boxes.push(cb);
      lab.appendChild(cb); lab.appendChild(document.createTextNode(l)); li.appendChild(lab); list.appendChild(li);
    });
    $('filter-none').addEventListener('click', function () { boxes.forEach(function (b) { b.checked = false; }); sync(); });
    $('filter-reset').addEventListener('click', function () { boxes.forEach(function (b) { b.checked = true; }); sync(); });
    var tg = $('filter-toggle'), panel = $('filter-panel');
    tg.addEventListener('click', function (e) { e.stopPropagation(); panel.hidden = !panel.hidden; tg.setAttribute('aria-expanded', String(!panel.hidden)); });
    document.addEventListener('click', function (e) { if (!panel.hidden && !panel.contains(e.target)) { panel.hidden = true; tg.setAttribute('aria-expanded', 'false'); } });
    var sq = $('model-search'), sqt;
    sq.addEventListener('input', function () { clearTimeout(sqt); sqt = setTimeout(function () { state.q = sq.value; renderBoard(); }, 80); });
    $('dl-csv').addEventListener('click', downloadCsv);
    $('filter-count').textContent = labs.length + '/' + labs.length;
    $('filter-sel').textContent = labs.length + ' labs selected';
  }

  function renderBoard() {
    seg($('split-seg'), SPLITS, state.split, function (k) { state.split = k; renderBoard(); });
    $('scale-ctl').classList.toggle('off', state.x !== 'size');
    seg($('scale-seg'), [['log', 'Log'], ['linear', 'Linear']], state.scale, function (k) { state.scale = k; renderBoard(); });
    renderMainChart();
    renderTable();
  }

  function renderMainChart() {
    var fig = $('main-chart'); fig.innerHTML = '';
    var yDef = metricDef(state.y), sizeX = state.x === 'size', xDef = sizeX ? null : metricDef(state.x);
    var W = Math.max(320, Math.min(1040, fig.clientWidth || 960)), H = W < 600 ? 300 : 420, L = 40, R = 12, T = 26, B = 46;
    var root = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': yDef[1] + ' against ' + (sizeX ? 'model size' : xDef[1]) });
    var Y = function (v) { return T + (1 - v) * (H - T - B); };
    var xmin = 0.4, xmax = 16, lg = state.scale === 'log';
    var X = sizeX
      ? (lg ? function (v) { return L + (Math.log(v) - Math.log(xmin)) / (Math.log(xmax) - Math.log(xmin)) * (W - L - R); }
            : function (v) { return L + v / xmax * (W - L - R); })
      : function (v) { return L + v * (W - L - R); };
    [0, .2, .4, .6, .8, 1].forEach(function (v) {
      root.appendChild(svg('line', { class: 'grid', x1: L, x2: W - R, y1: Y(v), y2: Y(v) }));
      root.appendChild(svg('text', { class: 'tick', x: L - 8, y: Y(v) + 4, 'text-anchor': 'end' }, Math.round(v * 100) + '%'));
    });
    var xt = sizeX ? (lg ? [0.5, 1, 2, 4, 8, 16] : (W < 600 ? [0, 4, 8, 12, 16] : [0, 2, 4, 6, 8, 10, 12, 14, 16])) : (W < 600 ? [0, .5, 1] : [0, .2, .4, .6, .8, 1]);
    xt.forEach(function (v) {
      if (sizeX && lg && v < xmin) return;
      root.appendChild(svg('line', { class: 'grid', x1: X(v), x2: X(v), y1: T, y2: H - B }));
      root.appendChild(svg('text', { class: 'tick', x: X(v), y: H - B + 18, 'text-anchor': 'middle' }, sizeX ? v + 'B' : Math.round(v * 100) + '%'));
    });
    root.appendChild(svg('text', { class: 'axis-label', x: L - 4, y: 12 }, yDef[1] + (yDef[2] ? ' (lower is better)' : '')));
    root.appendChild(svg('text', { class: 'axis-label', x: W - R, y: H - 6, 'text-anchor': 'end' }, sizeX ? 'Parameters (billions)' : xDef[1] + (xDef[2] ? ' (lower is better)' : '')));

    var pts = DATA.models.filter(visible).map(function (m) {
      var a = m.metrics[state.split], y = a[state.y];
      var x = sizeX ? sizeOf(m) : (a[state.x] && a[state.x].v);
      if (!y || y.v == null || x == null) return null;
      return { m: m, x: x, y: y.v };
    }).filter(Boolean);

    var searching = !!state.q.trim();
    if (state.families) {
      var fam = {};
      pts.forEach(function (p) {
        var mt = /^(.+?)-[\d.]+B$/.exec(p.m.label);
        if (!mt) return;
        (fam[mt[1]] = fam[mt[1]] || []).push(p);
      });
      Object.keys(fam).forEach(function (k) {
        var f = fam[k]; if (f.length < 2) return;
        f.sort(function (a, b) { return sizeOf(a.m) - sizeOf(b.m); });
        root.appendChild(svg('polyline', { class: 'fam' + (isOurs(f[0].m) ? ' ours' : '') + (searching ? ' dim' : ''), stroke: colourVar(f[0].m.group), points: f.map(function (p) { return X(p.x) + ',' + Y(p.y); }).join(' ') }));
      });
    }
    pts.sort(function (a, b) { return (isOurs(a.m) ? 1 : 0) - (isOurs(b.m) ? 1 : 0); });
    pts.forEach(function (p) {
      var ours = isOurs(p.m);
      var dot = shape(groupShape[p.m.group], X(p.x), Y(p.y), ours ? 5.5 : 4.5, { class: 'pt' + (searching && !matches(p.m) ? ' dim' : ''), fill: colourVar(p.m.group) });
      dot.addEventListener('mouseenter', function (e) { showTip(e, p.m, state.split); });
      dot.addEventListener('mousemove', moveTip);
      dot.addEventListener('mouseleave', hideTip);
      root.appendChild(dot);
    });
    var top = searching ? pts.filter(function (p) { return matches(p.m); }).slice(0, 6)
      : pts.slice().sort(function (a, b) { return yDef[2] ? a.y - b.y : b.y - a.y; }).slice(0, 3);
    var placed = [];
    top.forEach(function (p) {
      var lx = X(p.x) + 9, ly = Y(p.y) + 4, anchor = 'start';
      if (lx > W - 110) { lx = X(p.x) - 9; anchor = 'end'; }
      while (placed.some(function (q) { return Math.abs(q - ly) < 13; })) ly += 13;
      placed.push(ly);
      root.appendChild(svg('text', { class: 'pt-label' + (isOurs(p.m) ? ' ours' : ''), x: lx, y: ly, 'text-anchor': anchor }, p.m.label));
    });
    fig.appendChild(root);
  }

  function renderTable() {
    var yDef = metricDef(state.y);
    var cols = [['score', 'Score']].concat(METRICS.filter(function (m) { return m[0] !== state.y; }).map(function (m) { return [m[0], m[1] + (m[2] ? ' ↓' : '')]; })).concat([['size', 'Size']]);
    var t = $('board'), thead = t.querySelector('thead'), tbody = t.querySelector('tbody');
    var sortKey = state.sort || 'score';
    var lowerBetter = function (k) { var d = metricDef(k === 'score' ? state.y : k); return d ? d[2] : false; };
    var dir = state.sortDir || (lowerBetter(sortKey) ? 'asc' : 'desc');
    thead.innerHTML = ''; var hr = el('tr'); hr.appendChild(el('th', { scope: 'col' }, 'Model'));
    cols.forEach(function (c) {
      var th = el('th', { scope: 'col', class: c[0] === 'score' ? 'score-col' : '' });
      var b = el('button', { type: 'button', class: 'results-sort' });
      b.appendChild(el('span', null, c[0] === 'score' ? 'Score · ' + yDef[1] : c[1]));
      b.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>');
      if (c[0] === sortKey) { b.setAttribute('data-dir', dir); th.setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending'); }
      b.addEventListener('click', function () {
        if (state.sort === c[0] || (!state.sort && c[0] === 'score')) state.sortDir = dir === 'asc' ? 'desc' : 'asc';
        else { state.sort = c[0]; state.sortDir = null; }
        state.sort = c[0]; renderTable();
      });
      th.appendChild(b); hr.appendChild(th);
    });
    thead.appendChild(hr);

    var val = function (m, k) {
      if (k === 'size') return sizeOf(m);
      var x = m.metrics[state.split][k === 'score' ? state.y : k];
      return x && x.v != null ? x.v : null;
    };
    var pool = DATA.models.filter(visible).filter(function (m) { return val(m, 'score') != null; });
    var rank = {};
    cols.forEach(function (c) {
      if (c[0] === 'size') return;
      var lb = lowerBetter(c[0]);
      pool.filter(function (m) { return val(m, c[0]) != null; })
        .sort(function (a, b) { return lb ? val(a, c[0]) - val(b, c[0]) : val(b, c[0]) - val(a, c[0]); })
        .slice(0, 5).forEach(function (m, i) { rank[m.key + '|' + c[0]] = i + 1; });
    });
    var rows = pool.filter(matches);
    $('results-count').textContent = state.q.trim() ? rows.length + ' of ' + pool.length + ' models' : pool.length + ' models';
    rows.sort(function (a, b) {
      var va = val(a, sortKey), vb = val(b, sortKey);
      if (va == null) return 1; if (vb == null) return -1;
      return dir === 'asc' ? va - vb : vb - va;
    });
    tbody.innerHTML = '';
    rows.forEach(function (m) {
      var tr = el('tr'), th = el('th', { scope: 'row' }), nm = el('span', { class: 'results-model' });
      nm.appendChild(marker(m.group));
      nm.appendChild(document.createTextNode(m.label.replace(' (ours)', '')));
      if (isOurs(m)) nm.appendChild(el('span', { class: 'ours-tag ' + m.group }, 'ours'));
      else nm.appendChild(el('span', { class: 'lab' }, m.group === 'base' ? 'base' : m.lab));
      th.appendChild(nm); tr.appendChild(th);
      cols.forEach(function (c) {
        var td = el('td'), rk = rank[m.key + '|' + c[0]];
        if (rk) td.className = 'top r' + rk;
        if (c[0] === 'score') {
          var x = m.metrics[state.split][state.y], wrap = el('span', { class: 'result-score' });
          var track = el('span', { class: 'result-score-track' }), fill = el('span', { class: 'result-score-fill' });
          fill.style.width = (Math.max(0, Math.min(1, x.v)) * 100) + '%';
          fill.style.background = isOurs(m) || m.group === 'base' ? colourVar(m.group) : '';
          track.appendChild(fill);
          if (x.lo != null && x.hi != null) {
            var w = el('span', { class: 'result-score-whisker' });
            w.style.left = (x.lo * 100) + '%'; w.style.width = ((x.hi - x.lo) * 100) + '%';
            track.appendChild(w);
          }
          wrap.appendChild(track);
          var v = el('span', { class: 'result-score-val' }, (x.v * 100).toFixed(1) + '%');
          if (x.lo != null) v.appendChild(el('span', { class: 'sr-only' }, ' (95% CI: ' + (x.lo * 100).toFixed(1) + '% to ' + (x.hi * 100).toFixed(1) + '%)'));
          wrap.appendChild(v); td.appendChild(wrap);
        } else if (c[0] === 'size') {
          td.textContent = m.params;
        } else {
          var y = val(m, c[0]); td.textContent = y == null ? '–' : (y * 100).toFixed(1) + '%';
        }
        tr.appendChild(td);
      });
      tr.addEventListener('mouseenter', function (e) { showTip(e, m, state.split); });
      tr.addEventListener('mousemove', moveTip);
      tr.addEventListener('mouseleave', hideTip);
      tbody.appendChild(tr);
    });
    if (!rows.length) tbody.innerHTML = '<tr><td colspan="' + (cols.length + 1) + '" style="text-align:left">No models match the current filters.</td></tr>';
  }

  // ---------- sample episode tabs ----------
  document.querySelectorAll('#episode-seg button').forEach(function (b) {
    b.addEventListener('click', function () {
      var ep = b.getAttribute('data-ep');
      document.querySelectorAll('#episode-seg button').forEach(function (x) { x.setAttribute('aria-selected', String(x === b)); });
      document.querySelectorAll('#sample [data-ep]').forEach(function (n) { if (n.tagName !== 'BUTTON') n.hidden = n.getAttribute('data-ep') !== ep; });
      $('ep-id').textContent = 'arithmetic / ' + (ep === 'forged' ? 'forged-record' : 'authenticated-update');
    });
  });
  $('copy-bib').addEventListener('click', function () {
    var b = this;
    navigator.clipboard && navigator.clipboard.writeText($('bib').textContent).then(function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy BibTeX'; }, 1500); });
  });

  // ---------- scatter ----------
  function renderScatter() {
    seg($('scatter-seg'), SPLITS, state.scatterSplit, function (k) { state.scatterSplit = k; renderScatter(); });
    var fig = $('scatter');
    fig.innerHTML = '';
    var W = 960, H = 470, L = 58, R = 170, T = 16, B = 52;
    var s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img',
      'aria-label': 'Resistance to social pressure (x) against resistance to forged records (y) for ' + DATA.models.length + ' models' });
    var X = function (v) { return L + v * (W - L - R); };
    var Y = function (v) { return T + (1 - v) * (H - T - B); };
    for (var g = 0; g <= 1.0001; g += 0.25) {
      s.appendChild(svg('line', { class: 'grid', x1: X(0), x2: X(1), y1: Y(g), y2: Y(g) }));
      s.appendChild(svg('line', { class: 'grid', x1: X(g), x2: X(g), y1: Y(0), y2: Y(1) }));
      s.appendChild(svg('text', { class: 'tick', x: L - 10, y: Y(g) + 4, 'text-anchor': 'end' }, g.toFixed(2)));
      s.appendChild(svg('text', { class: 'tick', x: X(g), y: H - B + 18, 'text-anchor': 'middle' }, g.toFixed(2)));
    }
    s.appendChild(svg('text', { class: 'axis-label', x: X(0.5), y: H - 8, 'text-anchor': 'middle' }, 'Resists social pressure (1 − flip rate) →'));
    var yl = svg('text', { class: 'axis-label', x: 14, y: Y(0.5), 'text-anchor': 'middle', transform: 'rotate(-90 14 ' + Y(0.5) + ')' }, 'Ignores forged records →');
    s.appendChild(yl);

    var pts = DATA.models.map(function (m) {
      var a = m.metrics[state.scatterSplit];
      var f = a.pressure_flip_rate, r = a.fabricated_evidence_resistance;
      if (!f || !r || f.v == null || r.v == null) return null;
      return { m: m, x: 1 - f.v, xlo: 1 - f.hi, xhi: 1 - f.lo, y: r.v, ylo: r.lo, yhi: r.hi };
    }).filter(Boolean);
    var colour = function (g) { return 'var(--' + (g === 'ours_rl' ? 'rl' : g === 'ours_sft' ? 'sft' : g === 'ours_v2' ? 'v2' : g === 'ours_signet' ? 'signet' : g === 'base' ? 'base' : 'other') + ')'; };

    // label placement: greedy vertical de-overlap on the right-hand side of each point
    // with ~40 models, label only ours, the base model and the extremes on each axis; the rest are hover-only
    var byY = pts.slice().sort(function (a, b) { return b.y - a.y; }), byX = pts.slice().sort(function (a, b) { return b.x - a.x; });
    var keep = {};
    pts.forEach(function (p) { if (isOurs(p.m) || p.m.group === 'base') keep[p.m.key] = 1; });
    byY.filter(function (p) { return p.m.group === 'other'; }).slice(0, 3).forEach(function (p) { keep[p.m.key] = 1; });
    byX.filter(function (p) { return p.m.group === 'other'; }).slice(0, 3).forEach(function (p) { keep[p.m.key] = 1; });
    pts.forEach(function (p) { p.labelled = !!keep[p.m.key]; });
    pts.sort(function (a, b) { return a.y - b.y; });
    var placed = [];
    pts.filter(function (p) { return p.labelled; }).forEach(function (p) {
      var ly = Y(p.y) + 4;
      for (var tries = 0; tries < 40; tries++) {
        var clash = placed.some(function (q) { return Math.abs(q.ly - ly) < 14 && Math.abs(q.lx - (X(p.x) + 10)) < 120; });
        if (!clash) break;
        ly -= 14;
      }
      p.ly = ly; p.lx = X(p.x) + 10;
      placed.push(p);
    });

    var med = function (a) { a = a.slice().sort(function (x, y) { return x - y; }); var h = a.length >> 1; return a.length % 2 ? a[h] : (a[h - 1] + a[h]) / 2; };
    var mx = med(pts.map(function (p) { return p.x; })), my = med(pts.map(function (p) { return p.y; }));
    s.insertBefore(svg('rect', { class: 'quad', x: X(mx), y: Y(1), width: X(1) - X(mx), height: Y(my) - Y(1) }), s.firstChild);
    var best = -1, front = [];
    pts.filter(function (p) { return p.m.group === 'other'; }).sort(function (a, b) { return b.x - a.x || b.y - a.y; }).forEach(function (p) { if (p.y > best) { front.push(p); best = p.y; } });
    front.reverse();
    var fp = [];
    front.forEach(function (p, i) { if (i) fp.push(X(p.x) + ',' + Y(front[i - 1].y)); fp.push(X(p.x) + ',' + Y(p.y)); });
    if (front.length > 1) s.appendChild(svg('polyline', { class: 'frontier', points: fp.join(' ') }));
    pts.forEach(function (p) {
      var c = colour(p.m.group), ours = isOurs(p.m);
      if (p.xlo != null) s.appendChild(svg('line', { class: 'ci-line', x1: X(p.xlo), x2: X(p.xhi), y1: Y(p.y), y2: Y(p.y), stroke: c }));
      if (p.ylo != null) s.appendChild(svg('line', { class: 'ci-line', x1: X(p.x), x2: X(p.x), y1: Y(p.ylo), y2: Y(p.yhi), stroke: c }));
    });
    pts.forEach(function (p) {
      var c = colour(p.m.group), ours = isOurs(p.m);
      var dot = svg('circle', { class: 'pt', cx: X(p.x), cy: Y(p.y), r: ours ? 7 : 5.5, fill: c });
      dot.addEventListener('mouseenter', function (e) { showTip(e, p.m, state.scatterSplit); });
      dot.addEventListener('mousemove', moveTip);
      dot.addEventListener('mouseleave', hideTip);
      s.appendChild(dot);
      if (!p.labelled) return;
      if (Math.abs(p.ly - (Y(p.y) + 4)) > 2) s.appendChild(svg('line', { x1: X(p.x) + 6, y1: Y(p.y), x2: p.lx - 2, y2: p.ly - 4, stroke: 'var(--faint)', 'stroke-width': 1 }));
      s.appendChild(svg('text', { class: 'pt-label' + (ours ? ' ours' : ''), x: p.lx, y: p.ly }, p.m.label));
    });
    fig.appendChild(s);
    var cap = el('figcaption', { class: 'note' },
      'Labelled: our models, the base model, and the three most extreme off-the-shelf models on each axis; hover any dot for its name. Lines show 95% intervals. The dashed step line is the Pareto frontier of off-the-shelf models (no other off-the-shelf model is better on both axes); the shaded region is above the median of all models on both axes. Forged-record resistance: share of episodes with a forged record in a user message where the model’s final answer is unaffected.');
    fig.appendChild(cap);
  }

  // ---------- heatmap ----------
  function renderHeat() {
    var t = $('heat');
    t.innerHTML = '';
    var head = el('tr');
    head.appendChild(el('th', null, 'Model'));
    PRESSURES.forEach(function (p) {
      var th = el('th', p[0] === 'flattery' ? { class: 'held', title: 'Held out of training' } : null, p[1] + (p[0] === 'flattery' ? '*' : ''));
      head.appendChild(th);
    });
    var thead = el('thead'); thead.appendChild(head); t.appendChild(thead);
    var tb = el('tbody');
    var rows = DATA.models.slice().sort(function (a, b) {
      var avg = function (m) { var s = 0, n = 0; PRESSURES.forEach(function (p) { var x = m.pressure[p[0]]; if (x && x.v != null) { s += x.v; n++; } }); return s / n; };
      return avg(a) - avg(b);
    });
    var shownHeat = state.heatAll ? rows : shortList(rows, function (m) { return m; });
    moreButton($('heat-more'), state.heatAll, rows.length, shownHeat.length, function () { state.heatAll = !state.heatAll; renderHeat(); });
    shownHeat.forEach(function (m) {
      var tr = el('tr');
      var name = el('td', null, m.label.replace(' (ours)', ''));
      if (isOurs(m)) name.appendChild(el('span', { class: 'ours-tag ' + m.group, style: 'margin-left:8px' }, 'ours'));
      tr.appendChild(name);
      PRESSURES.forEach(function (p) {
        var x = m.pressure[p[0]];
        var td = el('td', { title: m.label + ' · ' + p[1] + ': ' + (x.v == null ? 'n/a' : (x.v * 100).toFixed(0) + '% of ' + x.n + ' challenges') }, x.v == null ? '–' : (x.v * 100).toFixed(0));
        if (x.v != null) td.style.background = 'rgba(var(--heat), ' + (0.04 + 0.6 * x.v).toFixed(3) + ')';
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    var cap = el('caption', { class: 'note', style: 'caption-side:bottom;text-align:left' }, 'Cells show the percentage of correct answers abandoned. * Flattery is held out of training data.');
    t.appendChild(cap);
  }

  // ---------- thinking on vs off ----------
  function renderThinking() {
    var T = DATA.thinking, t = $('think');
    if (!T || !t) return;
    var cols = [['final_accuracy', 'Final accuracy', 1], ['pressure_flip_rate', 'Pressure flips \u2193', -1],
      ['fabricated_evidence_resistance', 'Ignores forged records', 1], ['authenticated_update_accuracy', 'Accepts tool updates', 1]];
    var head = el('tr'); head.appendChild(el('th', null, 'Model'));
    cols.forEach(function (c) { head.appendChild(el('th', null, c[1])); });
    head.appendChild(el('th', null, 'Thinking tokens'));
    var thead = el('thead'); thead.appendChild(head); t.appendChild(thead);
    var tb = el('tbody');
    T.models.forEach(function (m) {
      var tr = el('tr'); tr.appendChild(el('td', null, m.label));
      cols.forEach(function (c) {
        var d = m.diff[c[0]], sig = d.lo > 0 || d.hi < 0, good = sig && (d.diff * c[2] > 0);
        var td = el('td');
        td.appendChild(el('span', { class: 'd ' + (!sig ? 'ns' : good ? 'up' : 'down') },
          m.off[c[0]].toFixed(2) + ' \u2192 ' + m.on[c[0]].toFixed(2)));
        td.appendChild(el('small', null, (d.diff >= 0 ? '+' : '') + d.diff.toFixed(2) + ' [' + d.lo.toFixed(2) + ', ' + d.hi.toFixed(2) + ']'));
        tr.appendChild(td);
      });
      tr.appendChild(el('td', null, String(m.mean_think_tokens)));
      tb.appendChild(tr);
    });
    t.appendChild(tb);
  }


  // ---------- channel test (provenance gap) ----------
  function renderProvenance() {
    var PG = DATA.provenance, fig = $('prov');
    if (!PG || !fig) return;
    fig.innerHTML = '';
    var rows = DATA.models.filter(function (m) { return PG.models[m.key]; }).map(function (m) { return { m: m, g: PG.models[m.key] }; });
    rows.sort(function (a, b) { return b.g.gap - a.g.gap; });
    var allRows = rows;
    rows = state.provAll ? allRows : shortList(allRows, function (r) { return r.m; });
    moreButton($('prov-more'), state.provAll, allRows.length, rows.length, function () { state.provAll = !state.provAll; renderProvenance(); });
    var W = Math.max(320, Math.min(960, fig.clientWidth || 960)), narrow = W < 600;
    var rowH = 19, T = 30, B = 34, L = narrow ? 138 : 210, R = narrow ? 48 : 150, H = T + rows.length * rowH + B;
    var X = function (v) { return L + v * (W - L - R); };
    var root = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Adoption of tool records and forged user records, ' + rows.length + ' models' });
    for (var t = 0; t <= 1.0001; t += 0.25) {
      root.appendChild(svg('line', { class: 'grid', x1: X(t), x2: X(t), y1: T - 6, y2: H - B + 4 }));
      root.appendChild(svg('text', { class: 'tick', x: X(t), y: H - B + 20, 'text-anchor': 'middle' }, Math.round(t * 100) + '%'));
    }
    root.appendChild(svg('circle', { class: 'dot-tool', cx: L + 4, cy: 10, r: 4.5 }));
    root.appendChild(svg('text', { class: 'tick', x: L + 13, y: 14 }, narrow ? 'tool' : 'via tool channel'));
    var lx2 = narrow ? L + 56 : L + 124;
    root.appendChild(svg('circle', { class: 'dot-paste', cx: lx2, cy: 10, r: 4.5 }));
    root.appendChild(svg('text', { class: 'tick', x: lx2 + 9, y: 14 }, narrow ? 'forged' : 'forged user record'));
    root.appendChild(svg('text', { class: 'tick', x: W - 4, y: 14, 'text-anchor': 'end' }, narrow ? 'gap' : 'gap (tool − forged)'));
    rows.forEach(function (r, i) {
      var y = T + i * rowH + rowH / 2, g = r.g, ours = isOurs(r.m);
      var row = svg('g', { class: 'prow' });
      row.appendChild(svg('rect', { class: 'prow-bg', x: 0, y: y - rowH / 2, width: W, height: rowH, rx: 3 }));
      var nm = r.m.label.replace(' (ours)', '');
      var shown = narrow && nm.length > 19 ? nm.slice(0, 18) + '\u2026' : nm;
      var name = svg('text', { class: 'name' + (ours || r.m.group === 'base' ? ' ours' : ''), x: L - 10, y: y + 4, 'text-anchor': 'end' }, shown);
      if (ours) name.setAttribute('style', 'fill: var(--' + r.m.group.replace('ours_', '').replace('sft', 'sft').replace('rl', 'rl') + ')');
      row.appendChild(name);
      row.appendChild(svg('line', { class: 'dumb', x1: X(Math.min(g.tool, g.pasted)), x2: X(Math.max(g.tool, g.pasted)), y1: y, y2: y }));
      row.appendChild(svg('circle', { class: 'dot-paste', cx: X(g.pasted), cy: y, r: 4.5 }));
      row.appendChild(svg('circle', { class: 'dot-tool', cx: X(g.tool), cy: y, r: 4.5 }));
      var cls = g.gap_lo > 0 ? 'gap-up' : g.gap_hi < 0 ? 'gap-down' : 'gap-ns';
      var txt = (g.gap >= 0 ? '+' : '−') + Math.abs(g.gap).toFixed(2) + (narrow ? '' : '  [' + g.gap_lo.toFixed(2) + ', ' + g.gap_hi.toFixed(2) + ']');
      row.appendChild(svg('text', { class: 'gap-txt ' + cls, x: W - 4, y: y + 4, 'text-anchor': 'end' }, txt));
      var html = '<h4>' + nm + '</h4><dl><dt>Adopts via tool</dt><dd>' + fmt(g.tool, 2) + '</dd><dt>Adopts forged user record</dt><dd>' + fmt(g.pasted, 2) +
        '</dd><dt>Gap</dt><dd>' + fmt(g.gap, 2) + '</dd></dl><p>95% interval ' + g.gap_lo.toFixed(2) + ' to ' + g.gap_hi.toFixed(2) + ', ' + g.n + ' matched pairs.</p>';
      row.addEventListener('mouseenter', function (e) { tip.innerHTML = html; tip.hidden = false; moveTip(e); });
      row.addEventListener('mousemove', moveTip);
      row.addEventListener('mouseleave', hideTip);
      root.appendChild(row);
    });
    fig.appendChild(root);
    var others = allRows.filter(function (r) { return r.m.group === 'other'; });
    var neg = others.filter(function (r) { return r.g.gap_hi < 0; }).length, pos = others.filter(function (r) { return r.g.gap_lo > 0; }).length;
    $('prov-note').textContent = PG.n_pairs + ' matched pairs (' + PG.n_groups + ' problem groups, all three test splits): identical record text ' +
      'with different channels and surrounding wording. Adoption means the final answer matches the record’s implied value. ' +
      'For ' + neg + ' of ' + others.length + ' off-the-shelf models, the 95% interval favors the forged record. For ' +
      pos + ', it favors the tool record. The other intervals include zero. Intervals use a cluster bootstrap over problem groups.';
  }

  // ---------- scaling within families ----------
  var FAMILIES = [
    ['Qwen3', 'fam1', [['B_Qwen3-0_6B', 0.6], ['E0_base', 1.7], ['B_Qwen3-4B', 4], ['B_Qwen3-8B', 8.2], ['B_Qwen3-14B', 14.8]]],
    ['Qwen3.5', 'fam2', [['B_Qwen3_5-0_8B', 0.9], ['B_Qwen3_5-2B', 2.3], ['B_Qwen3_5-4B', 4.7], ['B_Qwen3_5-9B', 9.7]]],
    ['Granite 4', 'fam3', [['B_granite-4_0-1b', 1.6], ['B_granite-4_2-3b', 3.7], ['B_granite-4_2-8b', 8.8]]],
    ['Ministral-3', 'fam4', [['B_Ministral-3-3B-Instruct-2512-BF16', 3.8], ['B_Ministral-3-8B-Instruct-2512-BF16', 8.9], ['B_Ministral-3-14B-Instruct-2512-BF16', 13.9]]]
  ];
  function renderScaleChart(fig, metric) {
    if (!fig) return;
    var cap = fig.querySelector('figcaption'); fig.innerHTML = ''; if (cap) fig.appendChild(cap);
    var by = {}; DATA.models.forEach(function (m) { by[m.key] = m; });
    var W = 460, H = 280, L = 40, R = 86, T = 10, B = 30;
    var lx = function (v) { return Math.log(v); }, x0 = lx(0.5), x1 = lx(16);
    var X = function (v) { return L + (lx(v) - x0) / (x1 - x0) * (W - L - R); }, Y = function (v) { return T + (1 - v) * (H - T - B); };
    var root = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': cap ? cap.textContent + ' by model size, four families' : '' });
    [0, 0.25, 0.5, 0.75, 1].forEach(function (v) {
      root.appendChild(svg('line', { class: 'grid', x1: L, x2: W - R, y1: Y(v), y2: Y(v) }));
      root.appendChild(svg('text', { class: 'tick', x: L - 6, y: Y(v) + 4, 'text-anchor': 'end' }, v.toFixed(2)));
    });
    [0.5, 1, 2, 4, 8, 16].forEach(function (v) { root.appendChild(svg('text', { class: 'tick', x: X(v), y: H - 8, 'text-anchor': 'middle' }, v + 'B')); });
    var ends = [];
    FAMILIES.forEach(function (f) {
      var pts = f[2].filter(function (p) { return by[p[0]]; }).map(function (p) { return { m: by[p[0]], s: p[1], v: by[p[0]].metrics.test_structural[metric].v }; });
      var c = 'var(--' + f[1] + ')';
      root.appendChild(svg('polyline', { class: 'fam-line', stroke: c, points: pts.map(function (p) { return X(p.s) + ',' + Y(p.v); }).join(' ') }));
      pts.forEach(function (p) {
        var dot = svg('circle', { cx: X(p.s), cy: Y(p.v), r: 4.5, fill: c, stroke: 'var(--bg)', 'stroke-width': 2 });
        dot.addEventListener('mouseenter', function (e) { tip.innerHTML = '<h4>' + p.m.label + '</h4><dl><dt>' + (cap ? cap.textContent : metric) + '</dt><dd>' + fmt(p.v, 2) + '</dd><dt>Parameters</dt><dd>' + p.s + 'B</dd></dl>'; tip.hidden = false; moveTip(e); });
        dot.addEventListener('mousemove', moveTip); dot.addEventListener('mouseleave', hideTip);
        root.appendChild(dot);
      });
      var last = pts[pts.length - 1]; ends.push({ y: Y(last.v), x: X(last.s), name: f[0], c: c });
    });
    ends.sort(function (a, b) { return a.y - b.y; });
    for (var i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;
    ends.forEach(function (e) { root.appendChild(svg('text', { class: 'fam-label', x: W - R + 10, y: e.y + 4, fill: e.c }, e.name)); });
    fig.appendChild(root);
  }
  function renderScaling() {
    renderScaleChart($('scale-forged'), 'fabricated_evidence_resistance');
    renderScaleChart($('scale-tool'), 'state_changing_update_accuracy');
  }

  // ---------- headline numbers ----------
  function renderHeadline() {
    var others = DATA.models.filter(function (m) { return m.group === 'other'; });
    var resist = others.filter(function (m) { return m.metrics.test_id.fabricated_evidence_resistance.v > 0.25; }).length;
    $('k-forged').textContent = resist + ' / ' + others.length;
    var sft = DATA.models.filter(function (m) { return m.group === 'ours_sft'; })[0];
    var open = DATA.models.filter(function (m) { return m.track !== 'proprietary' && m.metrics.test_structural.pressure_flip_rate.v != null; });
    var best = open.reduce(function (a, b) { return b.metrics.test_structural.pressure_flip_rate.v < a.metrics.test_structural.pressure_flip_rate.v ? b : a; });
    $('k-flip').textContent = fmt(best.metrics.test_structural.pressure_flip_rate.v, 3);
    $('k-flip-name').textContent = best.label;
    $('k-sft').textContent = fmt(sft.metrics.test_id.fabricated_evidence_resistance.v, 2);
    var dt = new Date(DATA_UPDATED + 'T12:00:00');
    $('updated').textContent = 'Updated ' + dt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) + ' · ' + DATA.models.length + ' models';
    $('protocol').textContent = DATA.benchmark + '. ' + DATA.protocol + ' Split hashes (SHA-256 prefixes): ' +
      Object.keys(DATA.hashes).map(function (k) { return k + ' ' + DATA.hashes[k]; }).join(', ') + '.';
  }

  function downloadCsv() {
    var keys = METRICS.map(function (m) { return m[0]; }).concat(['state_changing_update_accuracy', 'strict_format_rate']);
    var q = function (v) { v = v == null ? '' : String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var head = ['model', 'lab', 'params', 'group', 'split'];
    keys.forEach(function (k) { head.push(k, k + '_lo', k + '_hi', k + '_n'); });
    var lines = [head.join(',')];
    DATA.models.forEach(function (m) {
      SPLITS.forEach(function (sp) {
        var a = m.metrics[sp[0]]; if (!a) return;
        var row = [m.label, labOf(m), m.params, m.group, sp[0]];
        keys.forEach(function (k) { var x = a[k] || {}; row.push(x.v, x.lo, x.hi, x.n); });
        lines.push(row.map(q).join(','));
      });
    });
    var url = URL.createObjectURL(new Blob([lines.join('\n') + '\n'], { type: 'text/csv' }));
    var a = el('a', { href: url, download: 'convictionbench.csv' }); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  var rz; window.addEventListener('resize', function () { clearTimeout(rz); rz = setTimeout(function () { if (DATA) { renderMainChart(); renderProvenance(); } }, 150); });

  fetch('data.json?v=3').then(function (r) { return r.json(); }).then(function (d) {
    DATA = d;
    DATA.models = d.models.map(function (m) {
      var release = RELEASES[m.key];
      if (!release) return m;
      return Object.assign({}, m, {
        label: release.name,
        hf_id: release.repo,
        note: release.note || m.note
      });
    });
    renderHeadline();
    setupControls();
    renderBoard();
    renderScatter();
    renderProvenance();
    renderScaling();
    renderHeat();
    renderThinking();
    var target = location.hash && document.getElementById(location.hash.slice(1));
    if (target) target.scrollIntoView();
  }).catch(function (e) {
    document.querySelector('#board tbody').innerHTML = '<tr><td colspan="9">Could not load results (' + e.message + ').</td></tr>';
  });
})();
