#!/usr/bin/env python3
"""Plays the real app in a real browser and checks what comes out. Needs: pip install playwright, and Chrome.
   python3 tests/browser.py [path to chrome]"""
import asyncio, os, subprocess, sys, time
from playwright.async_api import async_playwright
CHROME = sys.argv[1] if len(sys.argv) > 1 else '/usr/bin/google-chrome'
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); PORT = 5321; URL = f'http://localhost:{PORT}/'
MIDI = """() => { const inp = { id: 'w', name: 'WIDI Master', state: 'connected', onmidimessage: null }; window.sent = []; const outp = { id: 'o', name: 'WIDI Master', state: 'connected', send: d => window.sent.push([performance.now(), d[0]]) }; window.fakeMidi = d => inp.onmidimessage({ data: Uint8Array.from(d), timeStamp: performance.now() });
  navigator.requestMIDIAccess = async () => ({ inputs: new Map([['w', inp]]), outputs: new Map([['o', outp]]), onstatechange: null }); }"""
BLE = """() => { const mk = () => { const t = new EventTarget(); return t; }; const c = mk(); c.startNotifications = async () => c; c.readValue = async () => 0; window.wrote = []; c.writeValueWithoutResponse = async d => { window.wrote.push(d[2]); }; const dev = { name: 'WIDI Master', gatt: { connect: async () => { window.bleConnects = (window.bleConnects || 0) + 1; return { getPrimaryService: async () => ({ getCharacteristic: async () => c }) }; }, disconnect() {} } };
  Object.defineProperty(c, 'oncharacteristicvaluechanged', { set(f) { this.f = f; } }); window.fakeBle = b => c.f({ target: { value: new DataView(Uint8Array.from(b).buffer) } }); window.dropBle = () => dev.ongattserverdisconnected();
  Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice: async () => dev } }); }"""
ok = 0
def check(v, what):
    global ok
    if not v: raise AssertionError(what)
    ok += 1; print('  ok ', what)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
        async def fresh(w=1180, h=820, init=(MIDI, BLE)):
            c = await b.new_context(viewport={'width': w, 'height': h}, accept_downloads=True); pg = await c.new_page(); pg.errs = []; pg.on('pageerror', lambda e: pg.errs.append(str(e)))
            for s in init: await pg.add_init_script(f'({s})()')
            await pg.goto(URL); await pg.wait_for_selector('.perform'); return c, pg
        async def go(pg): await pg.click('#go'); await pg.wait_for_function("app.started && app.audio.loaded.finger && app.audio.loaded.pick && app.audio.loaded.upright"); await pg.wait_for_selector('#start', state='detached')
        live = lambda pg: pg.evaluate('app.live'); wait = lambda pg, f, t=4000: pg.wait_for_function(f, timeout=t)
        c, pg = await fresh(); await go(pg)
        print('MIDI'); check('WIDI Master' in await pg.inner_text('.top .end'), 'the connected device is named in the top bar')
        await pg.evaluate('fakeMidi([0x90,33,100])'); await wait(pg, "app.live.note===33 && app.live.l>.05"); check(True, 'a key makes sound'); check(await pg.inner_text('.note') == 'A1', 'the note is shown')
        await pg.evaluate('fakeMidi([0x90,28,100])'); await wait(pg, 'app.live.note===28'); await pg.evaluate('fakeMidi([0x90,40,100])'); await pg.wait_for_timeout(150); check((await live(pg))['note'] == 28, 'lowest note wins')
        await pg.evaluate('[28,33,40].forEach(n=>fakeMidi([0x80,n,0]))'); await wait(pg, 'app.live.note===null'); await pg.evaluate('fakeMidi([0x90,84,100])'); await pg.wait_for_timeout(150); check((await live(pg))['note'] is None, 'a key above the range is ignored'); await pg.evaluate('fakeMidi([0x80,84,0])')
        print('Playing'); await pg.evaluate('fakeMidi([0x90,33,100])'); await pg.click('.sec:has-text("Chorus")'); await wait(pg, 'app.live.run && app.live.pat && app.live.sec===1', 6000); check(True, 'a section starts its pattern under a held key')
        await pg.click('.sec:has-text("Bridge")'); await wait(pg, "app.live.next && app.live.next.sec===2"); check('next' in await pg.get_attribute('.sec:has-text("Bridge")', 'class'), 'the next section is marked'); await wait(pg, 'app.live.sec===2', 6000); check(True, 'and arrives on the bar')
        await pg.click('.sec.pt'); await wait(pg, '!app.live.pat', 6000); check((await live(pg))['note'] == 33, 'pattern off: the held key plays on')
        await pg.evaluate("app.edit(p=>{p.fadeOut={v:1,u:'sec',stop:true};p.fadeIn={v:1,u:'sec'}})"); await pg.wait_for_timeout(60); await pg.click('.fade:has-text("Fade out")'); await wait(pg, "app.live.fade==='out'"); await wait(pg, "app.live.fade==='silent' && app.live.l<1e-4", 3000); check(True, 'fade out reaches silence'); await pg.click('.fade:has-text("Silent")'); await wait(pg, "app.live.fade==='full'"); check(True, 'and one tap brings it back')
        await pg.evaluate('fakeMidi([0x80,33,0])'); await pg.click('.it:nth-child(4)'); check(await pg.inner_text('.who b') == 'Mini Round', 'a song in the set opens its patch'); await pg.keyboard.press('ArrowRight'); check(await pg.inner_text('.who b') == 'Juno Chorus', 'a page turner moves on')
        await pg.evaluate('fakeMidi([0xc0,1])'); check(await pg.inner_text('.who b') == 'Upright', 'program change picks a song')
        await pg.click('.click'); await pg.click('.play'); await wait(pg, 'app.live.run && app.live.c>.05'); check(True, 'the click sounds'); await pg.click('.play'); await wait(pg, '!app.live.run')
        await pg.click('.top button[aria-label=Faster]'); check((await pg.inner_text('.bpm b')) == '91', 'tempo up by 1'); check(await pg.evaluate('app.item.bpm') == 91, 'saved with the song')
        print('Editing'); await pg.click('text=Edit >> nth=-1'); await pg.click('.nav >> text=Master and click'); await pg.click('[role=switch]:has-text("Split output")'); check('L bass' in await pg.inner_text('.top .end'), 'split output is shown in the top bar')
        await pg.click('.nav >> text=Sound'); await pg.click('.lc.add'); await pg.click('.pick:has-text("Juno")'); check(await pg.locator('.lc').count() == 3, 'a layer is added'); d = pg.locator('.dial[aria-label=Cutoff]'); await d.scroll_into_view_if_needed(); bx = await d.bounding_box(); v0 = await pg.evaluate('app.patch.layers[1].filt.cut'); await pg.mouse.move(bx['x'] + 30, bx['y'] + 30); await pg.mouse.down(); await pg.mouse.move(bx['x'] + 30, bx['y'] - 20, steps=4); await pg.mouse.up(); check(await pg.evaluate('app.patch.layers[1].filt.cut') > v0 * 1.5, 'dragging a dial up opens the filter')
        await wait(pg, "!document.querySelector('.pa .btn').disabled"); await pg.click('text=Undo changes'); check(await pg.evaluate('app.patch.layers.length') == 1, 'undo changes brings the patch back')
        await pg.click('.nav >> text=Patterns'); await pg.click('.tk >> nth=2'); check(await pg.evaluate('app.patch.sections[app.secEdit].steps[2].s') == 1, 'tapping a step adds a note'); t = await pg.locator('.tk >> nth=2').bounding_box(); await pg.mouse.move(t['x'] + 20, t['y'] + 150); await pg.mouse.down(); await pg.mouse.move(t['x'] + 20, t['y'] + 150 - 63, steps=5); await pg.mouse.up(); check(await pg.evaluate('app.patch.sections[app.secEdit].steps[2].iv') == 7, 'dragging it up 7 steps makes it the 5')
        await pg.click('text=Play it in'); await pg.evaluate('[33,36,45].forEach(n=>fakeMidi([0x90,n,90]))'); await pg.click('.sheet button[aria-label=Rest]'); await pg.click('.sheet button[aria-label=Done]'); check(await pg.evaluate('JSON.stringify(app.patch.sections[app.secEdit].steps.slice(0,4).map(s=>[s.s,s.iv]))+app.patch.sections[app.secEdit].len') == '[[1,0],[1,3],[1,12],[0,0]]4', 'a pattern can be played in from the keyboard')
        await pg.click('.nav >> text=Keys and fades'); await pg.click('text=Set it from the keyboard'); await pg.evaluate('fakeMidi([0x90,30,90]);fakeMidi([0x90,50,90])'); check(await pg.evaluate('[app.patch.lo,app.patch.hi].join()') == '30,50', 'the range is set by pressing two keys')
        await pg.click('.nav >> text=MIDI'); await pg.click('[aria-label="Learn: Fade out"]'); await pg.evaluate('fakeMidi([0xb0,80,127])'); check(await pg.evaluate('app.set.midi.maps.fadeOut.num') == 80, 'learn ties a button to Fade out')
        print('Clock out'); await pg.evaluate('app.setTime({bpm:120});sent.length=0'); await pg.wait_for_timeout(300); check(await pg.evaluate('sent.length') == 0, 'nothing is sent with the switch off'); await pg.click('[role=switch]:has-text("Send clock")'); check('Sending to WIDI Master' in await pg.inner_text('.pane'), 'the page says where it goes'); await pg.wait_for_timeout(2300)
        d = await pg.evaluate('(()=>{const t=sent.filter(x=>x[1]===0xf8).map(x=>x[0]).slice(-80);return [(t[79]-t[0])/79, Math.max(...t.slice(1).map((v,i)=>Math.abs(v-t[i]-20.8333)))]})()'); check(abs(d[0] - 20.833) < .25, f'120 BPM on average ({d[0]:.2f} ms between pulses, worst off by {d[1]:.1f} ms)')
        await pg.click('.play'); await wait(pg, 'sent.some(x=>x[1]===0xfa)'); await pg.click('.play'); await wait(pg, 'sent.some(x=>x[1]===0xfc)'); check(True, 'start and stop are sent'); await pg.click('[role=switch]:has-text("Follow MIDI clock")'); check(await pg.evaluate('app.set.midi.send') is False, 'following turns sending off'); await pg.click('[role=switch]:has-text("Send clock")'); check(await pg.evaluate('app.set.midi.ext') is False, 'and the other way around')
        print('Bluetooth, straight to the WIDI Master'); await pg.click('text=Connect Bluetooth MIDI'); await wait(pg, "app.midi.ble && app.midi.ble.state==='on'"); await pg.evaluate('fakeBle([0x80,0x90,0x90,38,100])'); await wait(pg, 'app.live.note===38'); check(True, 'notes arrive over Bluetooth'); await wait(pg, 'wrote.filter(x=>x===0xf8).length>10'); check(True, 'clock goes out over Bluetooth'); await pg.click('[role=switch]:has-text("Send clock")'); await pg.evaluate('dropBle()'); await wait(pg, 'app.live.note===null'); check(True, 'a dropped link lets go of the note'); await wait(pg, "bleConnects===2 && app.midi.ble.state==='on'"); check(True, 'and it reconnects by itself')
        print('Set list'); await pg.click('.nav >> text=Set list'); g = await pg.locator('.grip >> nth=0').bounding_box(); await pg.mouse.move(g['x'] + 20, g['y'] + 20); await pg.mouse.down(); await pg.mouse.move(g['x'] + 20, g['y'] + 20 + 145, steps=6); await pg.mouse.up(); check(await pg.evaluate('app.itemName(app.list.items[2])') == 'P-Bass Finger', 'a song is dragged to third place'); check(await pg.evaluate('app.itemName(app.item)') == 'Upright', 'the open song stays open')
        await pg.wait_for_timeout(500); await pg.reload(); await pg.wait_for_selector('.perform'); check(await pg.evaluate("app.itemName(app.list.items[2])+app.item.bpm+app.set.split+app.patch.lo") == 'P-Bass Finger120true30', 'everything is still there after a reload'); check(not pg.errs, 'no page errors: ' + str(pg.errs)); await c.close()
        print('Without an audio thread'); c, pg = await fresh(); await pg.evaluate('app.audio.forceFallback=true'); await go(pg); await pg.evaluate('fakeMidi([0x90,33,100])'); await wait(pg, "app.audio.fallback && app.live.l>.05"); check(True, 'the fallback engine plays'); await c.close()
        print('Every page fits'); 
        for w, h in [(1366, 1024), (1180, 820), (820, 1180), (390, 844), (844, 390)]:
            c, pg = await fresh(w, h); await go(pg); bad = []
            for i in ['perform', 'sound', 'fx', 'patterns', 'keys', 'list', 'master', 'midi', 'setup']:
                await pg.evaluate("i=>i==='perform'?app.go('perform'):app.go('edit',i)", i); await pg.wait_for_timeout(80)
                o = await pg.evaluate("()=>[...document.querySelectorAll('#root *')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&(r.right>innerWidth+1||r.left<-1)&&!e.closest('.nav,.stabs')}).slice(0,3).map(e=>String(e.className))"); s = await pg.evaluate("()=>[...document.querySelectorAll('.btn,.seg button,.tog')].filter(e=>{const r=e.getBoundingClientRect();return r.width&&(r.height<35.5||r.width<35.5)}).slice(0,3).map(e=>e.className+e.textContent)")
                if o or s: bad.append((i, o, s))
            check(not bad and not pg.errs, f'{w} x {h}: nothing cut off, nothing too small to touch {bad} {pg.errs}'); await c.close()
        await b.close(); print(f'{ok} checks passed')
srv = subprocess.Popen(['node', 'tools/serve.mjs', str(PORT)], cwd=ROOT, stdout=subprocess.DEVNULL); time.sleep(.7)
try: asyncio.run(main())
finally: srv.kill()
