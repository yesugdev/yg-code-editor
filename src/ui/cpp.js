// Completion data: snippets for contests plus the standard library names that come up most.
const SNIPPETS = {
  fori: ['for (int ${1:i} = 0; $1 < ${2:n}; $1++) {\n\t$0\n}', '0-ээс n хүртэл давталт'],
  forr: ['for (int ${1:i} = ${2:n} - 1; $1 >= 0; $1--) {\n\t$0\n}', 'урвуу давталт'],
  fora: ['for (auto ${1:&x} : ${2:a}) {\n\t$0\n}', 'элемент бүрээр давтах'],
  fastio: ['ios::sync_with_stdio(false);\ncin.tie(nullptr);', 'хурдан оролт гаралт'],
  vin: ['vector<${1:int}> ${2:a}(${3:n});\nfor (auto &x : $2) cin >> x;', 'массив унших'],
  all: ['${1:a}.begin(), ${1:a}.end()', 'begin(), end()'],
  gcdlcm: ['${1:g} = gcd(${2:a}, ${3:b});', 'ХИЕХ'],
  binsearch: ['ll lo = ${1:0}, hi = ${2:1e18};\nwhile (lo < hi) {\n\tll mid = lo + (hi - lo) / 2;\n\tif (${3:ok(mid)}) hi = mid;\n\telse lo = mid + 1;\n}\n$0', 'хоёртын хайлт, анхны тохирох утга'],
  dsu: ['struct DSU {\n\tvector<int> p, sz;\n\tDSU(int n) : p(n), sz(n, 1) { iota(p.begin(), p.end(), 0); }\n\tint find(int x) { return p[x] == x ? x : p[x] = find(p[x]); }\n\tbool unite(int a, int b) {\n\t\ta = find(a), b = find(b);\n\t\tif (a == b) return false;\n\t\tif (sz[a] < sz[b]) swap(a, b);\n\t\tp[b] = a, sz[a] += sz[b];\n\t\treturn true;\n\t}\n};\n$0', 'Disjoint set union'],
  modpow: ['const ll MOD = ${1:1000000007};\nll power(ll b, ll e) {\n\tll r = 1;\n\tb %= MOD;\n\tfor (; e > 0; e >>= 1, b = b * b % MOD)\n\t\tif (e & 1) r = r * b % MOD;\n\treturn r;\n}\n$0', 'модуль зэрэг'],
  sieve: ['vector<int> primes;\nvector<bool> comp(${1:N} + 1);\nfor (int i = 2; i <= $1; i++) {\n\tif (!comp[i]) primes.push_back(i);\n\tfor (int p : primes) {\n\t\tif (1LL * i * p > $1) break;\n\t\tcomp[i * p] = true;\n\t\tif (i % p == 0) break;\n\t}\n}\n$0', 'анхны тооны шигшүүр'],
  dijkstra: ['vector<ll> dist(n, LLONG_MAX);\npriority_queue<pair<ll, int>, vector<pair<ll, int>>, greater<>> pq;\ndist[${1:s}] = 0;\npq.push({0, $1});\nwhile (!pq.empty()) {\n\tauto [d, u] = pq.top();\n\tpq.pop();\n\tif (d != dist[u]) continue;\n\tfor (auto [v, w] : ${2:g}[u])\n\t\tif (d + w < dist[v]) {\n\t\t\tdist[v] = d + w;\n\t\t\tpq.push({dist[v], v});\n\t\t}\n}\n$0', 'Dijkstra'],
  segtree: ['struct SegTree {\n\tint n;\n\tvector<ll> t;\n\tSegTree(int n) : n(n), t(2 * n, ${1:0}) {}\n\tll op(ll a, ll b) { return ${2:a + b}; }\n\tvoid set(int i, ll v) {\n\t\tfor (t[i += n] = v; i > 1; i >>= 1) t[i >> 1] = op(t[i & ~1], t[i | 1]);\n\t}\n\tll query(int l, int r) { // [l, r)\n\t\tll a = $1, b = $1;\n\t\tfor (l += n, r += n; l < r; l >>= 1, r >>= 1) {\n\t\t\tif (l & 1) a = op(a, t[l++]);\n\t\t\tif (r & 1) b = op(t[--r], b);\n\t\t}\n\t\treturn op(a, b);\n\t}\n};\n$0', 'Segment tree'],
  fenwick: ['struct Fenwick {\n\tvector<ll> t;\n\tFenwick(int n) : t(n + 1) {}\n\tvoid add(int i, ll v) { for (i++; i < (int)t.size(); i += i & -i) t[i] += v; }\n\tll sum(int i) { ll s = 0; for (; i > 0; i -= i & -i) s += t[i]; return s; } // [0, i)\n};\n$0', 'Fenwick tree'],
  ordset: ['#include <ext/pb_ds/assoc_container.hpp>\nusing namespace __gnu_pbds;\ntemplate <class T>\nusing ordered_set = tree<T, null_type, less<T>, rb_tree_tag, tree_order_statistics_node_update>;\n$0', 'order_of_key, find_by_order'],
};
const TYPES = 'vector string map set multiset multimap unordered_map unordered_set queue deque priority_queue stack pair tuple array bitset list complex function mt19937 mt19937_64 string_view stringstream ifstream ofstream optional numeric_limits greater less hash int64_t uint64_t size_t';
const FUNCS = 'sort stable_sort reverse unique lower_bound upper_bound equal_range binary_search nth_element partial_sort next_permutation prev_permutation min max minmax clamp min_element max_element accumulate partial_sum inclusive_scan iota fill count count_if find find_if all_of any_of none_of copy rotate shuffle swap merge set_union set_intersection set_difference remove_if transform gcd lcm midpoint abs sqrt sqrtl cbrt pow hypot floor ceil round llround log2 sin cos atan2 acos make_pair make_tuple tie to_string stoi stoll stod getline setprecision setw setfill move popcount countl_zero countr_zero bit_width has_single_bit bit_ceil __builtin_popcountll __builtin_ctzll __builtin_clzll memset assert back_inserter advance next prev distance make_heap push_heap pop_heap isdigit isalpha tolower toupper views::iota ranges::sort ranges::reverse ranges::max';
const VALUES = 'cin cout cerr endl fixed INT_MAX INT_MIN LLONG_MAX LLONG_MIN nullptr true false numbers::pi';
const KEYWORDS = 'auto break case const constexpr continue default do else enum for if inline int long long double char bool void return short signed sizeof static struct switch template typename union unsigned using namespace virtual while class public private operator this new delete lambda friend concept requires static_cast'.replace('lambda ', '');
const MEMBERS = 'push_back emplace_back pop_back size empty clear begin end rbegin rend front back insert emplace erase find count contains resize assign reserve push pop top push_front pop_front emplace_front lower_bound upper_bound substr length append c_str starts_with ends_with rfind find_first_of first second data swap merge extract set reset flip test any none all to_string order_of_key find_by_order str';
const HEADERS = 'bits/stdc++.h iostream vector string algorithm map set queue cmath numeric ext/pb_ds/assoc_container.hpp ext/rope';

export function registerCpp(monaco) {
  const K = monaco.languages.CompletionItemKind;
  const uniq = (s) => [...new Set(s.split(' '))];
  monaco.languages.registerCompletionItemProvider('cpp', {
    triggerCharacters: ['.', '>', '<', '#'],
    provideCompletionItems(model, pos) {
      const w = model.getWordUntilPosition(pos);
      const range = new monaco.Range(pos.lineNumber, w.startColumn, pos.lineNumber, w.endColumn);
      const before = model.getLineContent(pos.lineNumber).slice(0, w.startColumn - 1);
      const plain = (s, kind) => uniq(s).map((label) => ({ label, kind, insertText: label, range }));
      if (/#\s*include\s*<[^>]*$/.test(before)) {
        const col = before.lastIndexOf('<') + 2;
        return { suggestions: plain(HEADERS, K.File).map((i) => ({ ...i, range: new monaco.Range(pos.lineNumber, col, pos.lineNumber, w.endColumn) })) };
      }
      if (/#\s*$/.test(before)) return { suggestions: plain('include define pragma ifdef ifndef endif', K.Keyword) };
      if (/(\.|->)$/.test(before) && !/\d\.$/.test(before)) return { suggestions: plain(MEMBERS, K.Method) };
      if (/[<>]$/.test(before) && !w.word) return { suggestions: [] };
      const std = /std::$/.test(before);
      const names = [...plain(TYPES, K.Class), ...plain(FUNCS, K.Function), ...plain(VALUES, K.Constant)];
      if (std) return { suggestions: names };
      const text = model.getValue();
      const known = new Set([...names.map((n) => n.label), ...uniq(KEYWORDS), ...Object.keys(SNIPPETS), w.word]);
      const words = text.length < 400_000 ? [...new Set(text.match(/[A-Za-z_]\w{2,}/g) || [])].filter((x) => !known.has(x)).slice(0, 1500) : [];
      return {
        suggestions: [
          ...Object.entries(SNIPPETS).map(([label, [body, detail]]) => ({
            label, detail, kind: K.Snippet, insertText: body, range,
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
          })),
          ...words.map((label) => ({ label, kind: K.Variable, insertText: label, range, sortText: `0${label}` })),
          ...names, ...plain(KEYWORDS, K.Keyword),
        ],
      };
    },
  });
}

export function defineThemes(monaco) {
  const make = (base, c) => ({
    base, inherit: true,
    rules: [
      { token: 'comment', foreground: c.comment, fontStyle: 'italic' }, { token: 'keyword', foreground: c.keyword },
      { token: 'keyword.directive', foreground: c.directive }, { token: 'string', foreground: c.string },
      { token: 'string.include', foreground: c.string }, { token: 'number', foreground: c.number },
      { token: 'identifier', foreground: c.text }, { token: 'delimiter', foreground: c.punct },
    ],
    colors: {
      'editor.background': c.bg, 'editor.foreground': `#${c.text}`, 'editorGutter.background': c.bg,
      'editorLineNumber.foreground': c.gutter, 'editorLineNumber.activeForeground': `#${c.text}`,
      'editor.lineHighlightBackground': c.line, 'editor.lineHighlightBorder': '#00000000',
      'editor.selectionBackground': c.sel, 'editorCursor.foreground': c.cursor,
      'editorWidget.background': c.widget, 'editorSuggestWidget.background': c.widget, 'editorSuggestWidget.selectedBackground': c.sel,
      'editorIndentGuide.background1': c.line, 'editorOverviewRuler.border': '#00000000', 'focusBorder': '#00000000',
    },
  });
  monaco.editor.defineTheme('dark', make('vs-dark', {
    bg: '#1c2436', text: 'dfe6f3', comment: '8290ad', keyword: '7cb8ee', directive: 'c9a0ec', string: '9fd4a8', number: 'ecc069', punct: 'a9b6cf',
    gutter: '#64728f', line: '#253049', sel: '#3a5079', cursor: '#ecc069', widget: '#242e44' }));
  monaco.editor.defineTheme('light', make('vs', {
    bg: '#f3f5fa', text: '1d2a42', comment: '64718c', keyword: '1f62a8', directive: '7a3fae', string: '1f7d43', number: '8d5f00', punct: '4c5a76',
    gutter: '#8592ab', line: '#e8edf6', sel: '#bcd2ee', cursor: '#1f62a8', widget: '#e6ebf4' }));
}
