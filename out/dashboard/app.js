// Token Radar's dashboard, radar-2. It reads window.RADAR - the one script main.ts writes beside
// dashboard/ - and renders the ranked board, the live-token view, search and filters, and a per-protocol
// detail drawer holding the valuation breakdown and the exact farm steps board.json carries. No fetch,
// no network: every byte the page shows is inside data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', tab: 'board', sort: 'implied', dir: -1, selected: null };

  var usdFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usdFmt.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return '×' + Number(n).toFixed(3); }

  // The model in one function: the page recomputes a row from its own breakdown factors, so the page's
  // arithmetic and the number board.json carries are visibly the same arithmetic.
  function impliedOf(row) {
    return Math.max(1, Math.round(row.tvl_usd * row.anchor_multiple * row.momentum_multiplier * row.dormancy_multiplier * row.chains_multiplier));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // --- state in the hash, so a view can be shared by its address
  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('tab') === 'live' || params.get('tab') === 'board') state.tab = params.get('tab');
    if (params.get('sort')) state.sort = params.get('sort');
    if (params.get('dir') === '1') state.dir = 1;
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.tab !== 'board') params.set('tab', state.tab);
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (state.dir === 1) params.set('dir', '1');
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  // --- filtering and sorting
  var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
  var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      return [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function visibleLive() {
    var q = state.q.trim().toLowerCase();
    return DATA.live.filter(function (r) {
      if (!q) return true;
      return [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  function sorted(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  // --- chrome
  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name' }, el('b', { text: 'Token Radar' }), ' implied value board')),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: DATA.source }),
        el('span', { class: 'pill', text: DATA.model_version })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', null,
          'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. ',
          el('b', { text: 'The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor.' }),
          ' Implied value is the market-anchored estimate below, not a promise.'
        )
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Global launch anchor' }), el('b', { class: 'amber', text: fmtMult(DATA.global_anchor) + ' of TVL' }))
      )
    );
  }

  function controls() {
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, slug, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var parts = [
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search)
    ];
    if (state.tab === 'board') {
      var catSelect = el('select', { id: 'category', 'aria-label': 'Filter by category' },
        el('option', { value: 'all', text: 'All categories' }),
        categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
      );
      catSelect.addEventListener('change', function () { state.category = catSelect.value; writeHash(); render(); });
      var chainSelect = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
        el('option', { value: 'all', text: 'All chains' }),
        chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
      );
      chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeHash(); render(); });
      parts.push(el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSelect));
      parts.push(el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSelect));
    }
    var boardTab = el('button', { type: 'button', 'aria-pressed': state.tab === 'board' ? 'true' : 'false', text: 'Pre-token board', onclick: function () { state.tab = 'board'; state.selected = null; writeHash(); render(); } });
    var liveTab = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live tokens', onclick: function () { state.tab = 'live'; state.selected = null; writeHash(); render(); } });
    parts.push(el('div', { class: 'field' }, el('span', { class: 'sub', text: 'View' }), el('div', { class: 'tabs' }, boardTab, liveTab)));
    var reset = el('button', { class: 'ghost', type: 'button', text: 'Reset', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); } });
    parts.push(reset);
    var count = state.tab === 'board'
      ? visibleRows().length + ' of ' + DATA.board_size + ' rows shown'
      : visibleLive().length + ' of ' + DATA.live_size + ' live protocols';
    parts.push(el('span', { class: 'count', text: count }));
    return el('div', { class: 'controls' }, parts);
  }

  function sortHeader(key, label) {
    var active = state.sort === key;
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } writeHash(); render(); } },
        label,
        active ? el('span', { class: 'arrow', 'aria-hidden': 'true', text: state.dir < 0 ? '▾' : '▴' }) : null
      )
    );
  }

  // --- the pre-token board
  function boardTable() {
    var list = sorted(visibleRows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category or chain to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; writeHash(); render(); } })
      ));
    }
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num rank' + (r.rank <= 3 ? ' top' : ''), text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' · ' + ((r.chains || []).length ? r.chains.slice(0, 3).join(', ') : 'chains not listed') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', title: r.anchor_source === 'category' ? 'Median mcap/TVL of ' + r.anchor_count + ' launched protocols in this category' : 'Global median across launched protocols' },
          el('div', { class: 'anchor-cell' },
            el('span', { text: fmtMult(r.anchor_multiple) }),
            el('span', { class: 'tag', text: r.anchor_source === 'category' ? 'category' : 'global' })
          )
        ),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        ))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its valuation breakdown and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            el('th', { scope: 'col', text: 'Anchor' }),
            sortHeader('implied', 'Implied value')
          )),
          tbody
        )
      )
    );
  }

  // --- the live-token view: the market's own figures, and the evidence the anchors are built from
  function liveTable() {
    var list = visibleLive();
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No live token matches that search' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear search', onclick: function () { state.q = ''; writeHash(); render(); } })
      ));
    }
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      tbody.appendChild(el('tr', { class: 'no-select' },
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' · ' + ((r.chains || []).length ? r.chains.slice(0, 3).join(', ') : 'chains not listed') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', title: 'The ratio the pre-token anchor for this category is built from', text: r.mcap_tvl === null ? 'n/a' : fmtMult(r.mcap_tvl) }),
        el('td', { class: 'num ' + growthClass, text: fmtPct(r.change_7d) }),
        el('td', null, el('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Tokens that already trade: their market cap is a fact, not a model. Their market-cap-to-TVL ratios are the evidence every pre-token anchor is built from.' }),
          el('thead', null, el('tr', null,
            el('th', { scope: 'col', text: 'Protocol' }),
            el('th', { scope: 'col', text: 'TVL' }),
            el('th', { scope: 'col', text: 'Market cap' }),
            el('th', { scope: 'col', text: 'Mcap / TVL' }),
            el('th', { scope: 'col', text: '7d' }),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  // --- the model, stated whole
  function modelPanel() {
    var m = DATA.model;
    var factorRows = [
      ['Anchor', 'The median market-cap-to-TVL ratio of the category\u2019s own launched protocols \u2014 the market\u2019s answer to what a token is worth against TVL. A category with fewer than ' + m.anchor_min_live + ' launched protocols falls back to the global median, ' + fmtMult(DATA.global_anchor) + '.'],
      ['Momentum', '1 + clamp(change_7d, ' + m.momentum_floor + ', ' + m.momentum_cap + ') / 100 \u00d7 ' + m.momentum_weight + ': strong seven-day growth lifts the estimate, heavy decline cuts it.'],
      ['Dormancy', m.dormancy_floor + ' + ' + m.dormancy_range + ' \u00d7 bell(ln age) peaking at ' + m.dormancy_peak_days + ' days (\u22481.5 years): a long token-less run reads as "building toward a launch"; very young or very old runs taper back toward the floor.'],
      ['Chains', '1 + ' + m.chain_bonus + ' per chain beyond the first, capped at +' + Math.round(m.chain_bonus * m.chain_bonus_max * 100) + '%: multi-chain protocols read as more mature.']
    ];
    var anchorRows = DATA.anchors.map(function (a) {
      return el('tr', null,
        el('td', { text: a.category }),
        el('td', { class: 'n', text: String(a.count) }),
        el('td', { class: 'mult', text: fmtMult(a.multiple) }),
        el('td', null, el('span', { class: 'basis' + (a.source === 'global' ? ' global' : ''), text: a.source === 'category' ? 'own median' : 'global fallback' }))
      );
    });
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot\u2019s own figures. No protocol name is special-cased, and no list of names is hardcoded. The live-token view carries the launched protocols the anchors come from.' }),
      el('div', { class: 'cols' },
        el('div', null,
          el('div', { class: 'formula', text: 'implied = round( tvl_usd \u00d7 anchor(category) \u00d7 momentum \u00d7 dormancy \u00d7 chains )' }),
          el('ul', { class: 'factors', style: 'margin-top: 16px' },
            factorRows.map(function (f) { return el('li', null, el('b', { text: f[0] }), el('span', { text: f[1] })); })
          )
        ),
        el('div', null,
          el('h3', { text: 'Launch anchors, by category' }),
          el('div', { class: 'anchor-table-wrap' },
            el('table', { class: 'anchor-table' },
              el('thead', null, el('tr', null,
                el('th', { scope: 'col', text: 'Category' }),
                el('th', { scope: 'col', text: 'Launched' }),
                el('th', { scope: 'col', text: 'Anchor' }),
                el('th', { scope: 'col', text: 'Basis' })
              )),
              el('tbody', null, anchorRows)
            )
          )
        )
      )
    );
  }

  // --- the detail drawer
  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); render(); });

  function anchorBasisNote(row) {
    if (row.anchor_source === 'category') return 'median mcap/TVL of ' + row.anchor_count + ' launched ' + (row.category || 'this category') + ' protocols';
    if (row.anchor_count > 0) return 'only ' + row.anchor_count + ' launched protocol' + (row.anchor_count === 1 ? '' : 's') + ' in this category \u2014 global median used';
    return 'no launched ' + (row.category || 'this category') + ' protocol in the snapshot \u2014 global median used';
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' · ' + ((row.chains || []).length ? row.chains.join(', ') : 'chains not listed') + (row.listed_at ? ' · listed ' + row.listed_at : '') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));

    var recomputed = impliedOf(row);
    var matches = recomputed === row.implied_value_usd;
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value breakdown' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', null, 'Anchor  ', el('span', { class: 'note', text: anchorBasisNote(row) })), el('b', { class: 'num', text: fmtMult(row.anchor_multiple) })),
        el('div', null, el('span', null, 'Momentum  ', el('span', { class: 'note', text: '7d growth ' + fmtPct(row.change_7d) + ', clamped to ' + row.growth_pct.toFixed(1) + '%' })), el('b', { class: 'num', text: fmtMult(row.momentum_multiplier) })),
        el('div', null, el('span', null, 'Dormancy  ', el('span', { class: 'note', text: row.age_days === null ? 'age not on record, ' + DATA.model.unknown_age_days + ' days assumed' : fmtAge(row.age_days) + ' without a token, bell peaks at ~' + (DATA.model.dormancy_peak_days / 365).toFixed(1) + 'y' })), el('b', { class: 'num', text: fmtMult(row.dormancy_multiplier) })),
        el('div', null, el('span', null, 'Chains  ', el('span', { class: 'note', text: (row.chains || []).length + ' chain' + ((row.chains || []).length === 1 ? '' : 's') })), el('b', { class: 'num', text: fmtMult(row.chains_multiplier) })),
        el('div', { class: 'total' }, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', style: 'margin-top: 12px', text: 'Model ' + DATA.model_version + ': the page recomputes tvl × anchor × momentum × dormancy × chains as ' + fmtUsd(recomputed) + (matches ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));

    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, row.farm_steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));

    var m = DATA.model;
    var params = [
      ['model', DATA.model_version],
      ['anchor_min_live', String(m.anchor_min_live)],
      ['momentum_weight', String(m.momentum_weight)],
      ['momentum clamp', m.momentum_floor + ' .. ' + m.momentum_cap + '%'],
      ['dormancy floor', String(m.dormancy_floor)],
      ['dormancy range', String(m.dormancy_range)],
      ['dormancy peak', m.dormancy_peak_days + 'd'],
      ['dormancy sigma', String(m.dormancy_sigma)],
      ['chain bonus', '+' + Math.round(m.chain_bonus * 100) + '% / chain'],
      ['chain bonus cap', '+' + Math.round(m.chain_bonus * m.chain_bonus_max * 100) + '%'],
      ['unknown age', m.unknown_age_days + 'd'],
      ['early rows', String(DATA.early_size)]
    ];
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Model parameters' }),
      el('div', { class: 'params' }, params.map(function (p) { return el('div', null, el('span', { text: p[0] }), el('b', { text: p[1] })); }))
    ));

    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'board' ? boardTable() : liveTable());
    if (state.tab === 'board') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
