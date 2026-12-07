// js/ui/links.js のテスト（node）: 地図・辞書のリンクの組み立て
const path = require('path');
const L = require(path.join(__dirname, '..', 'js', 'ui', 'links.js'));
let pass = 0, fail = 0;
const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n + (x !== undefined ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : '')); };

// 地図
const m = L.mapLinks({ city: 'ヴィーク', lat: 63.4189, lon: -19.006 });
ok(m.length === 2 && /google\.com\/maps\/search\/\?api=1&query=63\.41890,-19\.00600$/.test(m[0].href), 'Google マップは、座標で開く', m[0].href);
ok(/^https:\/\/maps\.apple\.com\/\?ll=63\.41890,-19\.00600&q=/.test(m[1].href) && m[1].href.indexOf(encodeURIComponent('ヴィーク')) > 0, 'Apple マップは、座標と地名で開く', m[1].href);
ok(L.mapLinks(null).length === 0 && L.mapLinks({ lat: NaN, lon: 1 }).length === 0, '座標が無ければリンクを作らない');
ok(m.every(x => /^https:\/\//.test(x.href)), 'リンクはすべて https');

// 調べる文字の整え方
ok(L.searchText('take {{care}} of (sb)') === 'take care of', '空欄の印・括弧の補足を除く', L.searchText('take {{care}} of (sb)'));
ok(L.searchText('［be］ fed  up') === 'be fed up', '全角の括弧・余分な空白を整える');

// 英語
const en = L.lookupLinks('take care of');
ok(en.length >= 4 && en.every(x => /^https:\/\//.test(x.href)), '英語は辞書・例文・検索のリンク', en.map(x => x.label));
ok(en[0].href === 'https://ejje.weblio.jp/content/take+care+of', '英語の句は、Weblio に + でつなぐ', en[0].href);
ok(!en.some(x => /forvo/.test(x.href)), '句には Forvo（1語の発音）を出さない');
ok(L.lookupLinks('apple').some(x => /forvo\.com\/search\/apple\//.test(x.href)), '1語には、発音の Forvo を添える');
ok(L.lookupLinks('apple').some(x => /cambridge/.test(x.href)), 'Cambridge を添える');
ok(en.some(x => x.href.indexOf(encodeURIComponent('"take care of"')) > 0), 'Google は、句をそのまま引用符で検索する');
// 日本語
const ja = L.lookupLinks('源頼朝');
ok(ja.some(x => /ja\.wikipedia\.org/.test(x.href)) && ja.some(x => /kobun\.weblio/.test(x.href)), '日本語は百科事典・国語辞典・古語辞典');
ok(ja[0].href.indexOf(encodeURIComponent('源頼朝')) > 0, '日本語の文字は URL エンコードされる');
// 危険な文字がリンクの形を壊さない
const evil = L.lookupLinks('a"><script>alert(1)</script>');
ok(evil.every(x => !/[<>"]/.test(x.href)), '記号は URL エンコードされ、リンクの形を壊さない');
ok(L.lookupLinks('').length === 0 && L.lookupLinks('   ').length === 0, '空の文字ではリンクを作らない');
ok(L.isEnglish('take care') && !L.isEnglish('世話をする') && !L.isEnglish('ABC順'), '英語かどうかの判定');
ok(L.lookupTextOf({ kind: 'word', word: 'apple' }) === 'apple' && L.lookupTextOf(null) === '', '項目から調べる文字を取り出す');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
