// search.js: company lookup for BreachBook.
//
// Runs entirely in the browser against small static files the build writes to
// /search-index/. Only the first letter of a word decides which file is
// fetched; the words themselves are never sent anywhere or put in the address.
//
// The build requires this same file to split names into words
// (site/search-index.js), so the index and the lookup cannot disagree.
(function () {
  'use strict';

  // Words so common in these records that they would put half the index in one
  // file. They still count when matching, and as the first word of a name.
  var COMMON = {
    and: 1, the: 1, of: 1, for: 1, at: 1, in: 1, a: 1, an: 1, dba: 1, inc: 1, llc: 1, llp: 1, pllc: 1, ltd: 1, corp: 1,
    corporation: 1, company: 1, co: 1, pc: 1, pa: 1, md: 1, dds: 1, group: 1, health: 1, healthcare: 1, care: 1,
    medical: 1, center: 1, centers: 1, hospital: 1, hospitals: 1, clinic: 1, services: 1, service: 1, system: 1,
    systems: 1, associates: 1, plan: 1
  };
  var MAX_SHOWN = 20;

  function words(text) {
    return String(text || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/['\u2019.]/g, '')
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  }

  function shardKey(word) {
    return /^[a-z]/.test(word) ? word.charAt(0) : '0';
  }

  // Every file a record is listed in: one per distinct first letter among its
  // uncommon words, plus the first letter of its name.
  function shardKeys(text) {
    var seen = {};
    words(text).forEach(function (w, i) {
      if (i === 0 || !COMMON[w]) seen[shardKey(w)] = true;
    });
    return Object.keys(seen);
  }

  // The file to read for a query: that of its longest uncommon word.
  function queryShard(tokens) {
    var best = null;
    tokens.forEach(function (w) {
      if (!COMMON[w] && (!best || w.length > best.length)) best = w;
    });
    return shardKey(best || tokens[0]);
  }

  // Edit distance, abandoned once it passes the limit.
  function closeTo(a, b, limit) {
    if (Math.abs(a.length - b.length) > limit) return false;
    var prev = [];
    for (var j = 0; j <= b.length; j++) prev[j] = j;
    for (var i = 1; i <= a.length; i++) {
      var row = [i];
      var low = i;
      for (var k = 1; k <= b.length; k++) {
        row[k] = Math.min(prev[k] + 1, row[k - 1] + 1, prev[k - 1] + (a.charAt(i - 1) === b.charAt(k - 1) ? 0 : 1));
        if (row[k] < low) low = row[k];
      }
      if (low > limit) return false;
      prev = row;
    }
    return prev[b.length] <= limit;
  }

  function matches(tokens, nameWords, fuzzy) {
    return tokens.every(function (t) {
      return nameWords.some(function (w) {
        return w.indexOf(t) === 0 || (fuzzy && t.length > 3 && closeTo(t, w, t.length > 5 ? 2 : 1));
      });
    });
  }

  // rows: [name, slug, date, people, state, other names]
  function find(rows, query) {
    var tokens = words(query);
    if (!tokens.length) return { exact: true, rows: [] };
    var joined = tokens.join(' ');
    function run(fuzzy) {
      return rows
        .map(function (r) { return { r: r, w: words(r[0] + ' ' + (r[5] || '')) }; })
        .filter(function (x) { return matches(tokens, x.w, fuzzy); })
        .map(function (x) {
          var name = words(x.r[0]).join(' ');
          return { r: x.r, rank: name === joined ? 0 : name.indexOf(joined) === 0 ? 1 : 2 };
        })
        .sort(function (a, b) {
          return a.rank - b.rank || (b.r[3] || 0) - (a.r[3] || 0) || (b.r[2] || '').localeCompare(a.r[2] || '');
        })
        .map(function (x) { return x.r; });
    }
    var exact = run(false);
    return exact.length ? { exact: true, rows: exact } : { exact: false, rows: run(true) };
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { words: words, shardKey: shardKey, shardKeys: shardKeys, queryShard: queryShard, find: find };
    return;
  }

  var form = document.getElementById('breach-search');
  if (!form) return;
  var input = document.getElementById('breach-search-name');
  var status = document.getElementById('breach-search-status');
  var list = document.getElementById('breach-search-results');
  var files = {};
  var turn = 0;
  var timer = null;

  function load(key) {
    if (!files[key]) {
      files[key] = fetch('/search-index/' + key + '.json').then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      });
      files[key].catch(function () { delete files[key]; });
    }
    return files[key];
  }

  function longDate(iso) {
    var d = new Date(iso + 'T00:00:00Z');
    return isNaN(d) ? '' : d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  }

  function detail(row) {
    return [
      longDate(row[2]),
      row[3] == null ? 'number of people not disclosed' : Number(row[3]).toLocaleString('en-US') + ' people',
      row[4]
    ].filter(Boolean).join(' \u00b7 ');
  }

  function show(result, query) {
    list.textContent = '';
    result.rows.slice(0, MAX_SHOWN).forEach(function (row) {
      var item = document.createElement('li');
      var link = document.createElement('a');
      var name = document.createElement('span');
      var more = document.createElement('span');
      link.href = '/breach/' + row[1] + '/';
      name.className = 'result-name';
      name.textContent = row[0];
      more.className = 'result-detail';
      more.textContent = detail(row);
      link.appendChild(name);
      link.appendChild(more);
      item.appendChild(link);
      list.appendChild(item);
    });
    var n = result.rows.length;
    if (!n) {
      status.textContent = 'No report found for \u201c' + query + '\u201d. Try one distinctive word from the name on the letter. ' +
        'Many breaches are reported by a vendor under a different name, and this record does not cover every state.';
    } else if (!result.exact) {
      status.textContent = 'No exact match for \u201c' + query + '\u201d. Closest names:';
    } else if (n > MAX_SHOWN) {
      status.textContent = n.toLocaleString('en-US') + ' reports match. Showing the first ' + MAX_SHOWN + '; add another word to narrow it.';
    } else {
      status.textContent = n + (n === 1 ? ' report matches.' : ' reports match.');
    }
  }

  function lookup() {
    var query = input.value.trim();
    var tokens = words(query);
    var mine = ++turn;
    if (tokens.join('').length < 2) {
      list.textContent = '';
      status.textContent = '';
      return Promise.resolve({ exact: true, rows: [] });
    }
    return load(queryShard(tokens)).then(
      function (rows) {
        var result = find(rows, query);
        if (mine === turn) show(result, query);
        return result;
      },
      function () {
        if (mine === turn) {
          list.textContent = '';
          status.textContent = 'The lookup could not load. Check your connection and try again, or browse by year.';
        }
        return { exact: true, rows: [], failed: true };
      }
    );
  }

  input.addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(lookup, 150);
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    clearTimeout(timer);
    var done = lookup();
    if (event.agentInvoked && typeof event.respondWith === 'function') {
      event.respondWith(done.then(function (result) {
        return {
          query: input.value.trim(),
          exact_match: result.exact,
          total: result.rows.length,
          results: result.rows.slice(0, MAX_SHOWN).map(function (row) {
            return { organization: row[0], url: location.origin + '/breach/' + row[1] + '/', reported: row[2], people_affected: row[3] };
          })
        };
      }));
    }
  });

  // A name typed before this file loaded, or restored by the Back button.
  if (input.value) lookup();
})();
