#!/usr/bin/env python3
"""画面の基準検査: 横スクロールの超過と、44px 未満の操作要素を調べる（VocaAir の tests/audit.py を移したもの）。
画面（シート・ダイアログを含む）を足したら、steps にも足す。
使い方: python3 tests/ui_audit.py   （要 playwright + chromium。違反があれば終了コード 1）"""
import functools, http.server, json, os, socketserver, subprocess, sys, tempfile, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8766
fx = os.path.join(tempfile.mkdtemp(), 'sample.json')
subprocess.run(['node', os.path.join(ROOT, 'tests', 'fixture.js'), fx], check=True)
data = json.load(open(fx, encoding='utf-8'))
data['words'] = data['words'][:60]   # 画面検査には少なくてよい

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
socketserver.TCPServer.allow_reuse_address = True
httpd = socketserver.TCPServer(('127.0.0.1', PORT), functools.partial(Quiet, directory=ROOT))
threading.Thread(target=httpd.serve_forever, daemon=True).start()

JS_SMALL = """()=>{const out=[];document.querySelectorAll('button,a[href],input:not([type=file]):not([type=checkbox]),select,textarea,[role=button],[tabindex="0"]').forEach(e=>{
 const r=e.getBoundingClientRect(); const cs=getComputedStyle(e);
 if(r.width===0||r.height===0||cs.visibility==='hidden'||cs.display==='none') return;
 if(e.closest('#dest-credit')) return; // 出典リンクは法的表示のため対象外
 if(r.height<44-0.5||r.width<44-0.5){ if(e.type==='checkbox') return; out.push((e.className||e.tagName)+' '+Math.round(r.width)+'x'+Math.round(r.height)+' '+(e.textContent||'').trim().slice(0,12)); }
 });return out;}"""
bad = 0
with sync_playwright() as p:
    b = p.chromium.launch()
    for W, H in [(360, 740), (390, 844), (768, 1024)]:
        ctx = b.new_context(viewport={'width': W, 'height': H}, service_workers='block'); pg = ctx.new_page()
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:160]))
        pg.route('**/*', lambda r: r.continue_() if r.request.url.startswith(f'http://127.0.0.1:{PORT}') else r.abort())
        pg.goto(f'http://127.0.0.1:{PORT}/index.html')
        pg.evaluate("d=>{localStorage.setItem('cr_decks',JSON.stringify(d.decks));localStorage.setItem('cr_words',JSON.stringify(d.words));}", data)
        pg.reload(); pg.wait_for_timeout(1000)
        did = data['decks'][1]['id']
        steps = [('home', "showScreen('home')"), ('decks', "openDeckSheet()"), ('decks-x', "closeModal('sheet-decks')"),
                 ('board', f"openBoarding({did})"), ('board-x', "closeModal('sheet-board')"),
                 ('words', f"openWords({did})"), ('table-sheet', "openModal('sheet-table')"), ('table-sheet-x', "closeModal('sheet-table')"), ('editor', "openWordModal()"), ('editor-c', "setEditKind('colloc')"), ('editor-x', "closeModal('modal-word')"),
                 ('deck-index', "showScreen('decks')"), ('journal', "showScreen('journal')"), ('settings', "showScreen('settings')"),
                 ('io-modal', "(()=>{document.getElementById('import-summary').innerHTML='<p>x</p>';document.getElementById('import-add-btn').style.display='';document.getElementById('import-replace-btn').style.display='';openModal('modal-import');})()"),
                 ('io-close', "closeModal('modal-import')"), ('new-deck', "openNewDeckModal()"), ('new-deck-x', "closeModal('modal-new-deck')"),
                 ('confirm', "confirm('x?','y',()=>{})"), ('confirm-x', "closeModal('modal-confirm')"),
                 ('quiz', f"startQuizDeck({did})"), ('result', "showResult()")]
        for name, js in steps:
            pg.evaluate(js); pg.wait_for_timeout(450)
            sw = pg.evaluate("()=>document.documentElement.scrollWidth-window.innerWidth")
            small = pg.evaluate(JS_SMALL)
            flag = 'NG ' if (sw > 0 or small) else 'OK '
            bad += 1 if flag == 'NG ' else 0
            print(f'{flag}{W}px {name:9s} 横スクロール超過={sw}px  44px未満の操作要素={small}')
        if errs: bad += 1
        print('   ページエラー', errs); ctx.close()
    b.close()
httpd.shutdown()
print(f'\n違反: {bad} 件'); sys.exit(1 if bad else 0)
