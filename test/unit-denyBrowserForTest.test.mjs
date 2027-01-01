import assert from 'assert/strict'
import cp from 'child_process'
import { syncBuiltinESMExports } from 'module'
import wpw from '../src/WPlaywright.mjs'
import { getOverride } from '../src/_launchCore.mjs'
import { logonState } from '../src/_logonGuard.mjs'
import { withReal } from './tools/withReal.mjs'


//unit-denyBrowserForTest: 一律拒絕之接縫(R-PW-DENY); 不啟動瀏覽器(真BrowserType以withReal取代, 被呼叫者即為未拒絕)


let launchBy = (entry, opt) => entry === 'launch' ? wpw.launchChromium(opt) : wpw.launchChromiumPersistent('', opt)
let isDenied = (err) => err.code === 'E_BROWSER_DENIED' && err.message === 'browser launch is denied by denyBrowserForTest' && err.cause === undefined

//run, 於真BrowserType為替身下啟動, 回傳'denied'、'real'或替身之回傳值
let run = (entry = 'launch') => withReal(() => 'real', () => launchBy(entry).catch((err) => {
    assert.ok(isDenied(err), String(err && err.stack))
    return 'denied'
}))

//mkFake, 兩入口皆回傳名稱之替身
let mkFake = (name) => ({ launch: async () => name, launchPersistentContext: async () => name })


describe('unit-denyBrowserForTest', function() {

    afterEach(function() {
        //各案皆須還原至無替身、無拒絕層
        assert.ok(getOverride() === null)
    })

    for (let entry of ['launch', 'persistent']) {

        it(`${entry}: 裝上後一律以固定詞彙之E_BROWSER_DENIED拒絕並計次(不帶路徑與選項值); 還原後回原狀, 次數仍可取得`, async function() {
            let logs = []
            let deny = wpw.denyBrowserForTest()
            try {
                assert.deepEqual(deny.denied(), 0)
                assert.deepEqual(await run(entry), 'denied')
                await assert.rejects(launchBy(entry, { executablePath: './SECRET.exe', channel: 'chrome', funLog: (...a) => logs.push(a) }), isDenied)
                assert.deepEqual(deny.denied(), 2)
            }
            finally {
                deny.restore()
            }
            assert.deepEqual(await run(entry), 'real')
            assert.deepEqual([deny.denied(), logs], [2, []])
        })

        it(`${entry}: 被拒者不讀登入守門、不安裝(給autoInstall、installDeps)、不起任何子行程; 對照: 未裝上者讀守門`, async function() {
            let save = { guard: process.env.W_PLAYWRIGHT_LOGON_GUARD, read: logonState.read, spawn: cp.spawn, execFile: cp.execFile }
            let seen = []
            process.env.W_PLAYWRIGHT_LOGON_GUARD = '1'
            logonState.read = async () => {
                seen.push('logon')
                return { ok: false }
            }
            cp.spawn = () => {
                seen.push('spawn')
                throw new Error('spawn')
            }
            cp.execFile = cp.spawn
            syncBuiltinESMExports()
            let opt = { channel: 'chromium', autoInstall: true, installDeps: true }
            let deny = wpw.denyBrowserForTest()
            try {
                await assert.rejects(launchBy(entry, opt), isDenied)
                assert.deepEqual(seen, [])
                deny.restore()
                await assert.rejects(launchBy(entry, opt), (err) => err.code === 'E_LOGON_GUARD')
                assert.deepEqual(seen, ['logon'])
            }
            finally {
                deny.restore()
                logonState.read = save.read
                cp.spawn = save.spawn
                cp.execFile = save.execFile
                syncBuiltinESMExports()
                if (save.guard === undefined) {
                    delete process.env.W_PLAYWRIGHT_LOGON_GUARD
                }
                else {
                    process.env.W_PLAYWRIGHT_LOGON_GUARD = save.guard
                }
            }
        })

        it(`${entry}: 與setBrowserTypeForTest交錯, 先裝拒絕層或先裝替身者皆為: 有替身由替身處理, 替身全部還原後拒絕`, async function() {
            for (let isDenyFirst of [true, false]) {
                let deny = isDenyFirst ? wpw.denyBrowserForTest() : null
                let r1 = wpw.setBrowserTypeForTest(mkFake('one'))
                deny = deny || wpw.denyBrowserForTest()
                let r2 = wpw.setBrowserTypeForTest(mkFake('two'))
                try {
                    assert.deepEqual(await run(entry), 'two')
                    r2()
                    assert.deepEqual(await run(entry), 'one')
                    r1()
                    assert.deepEqual(await run(entry), 'denied')
                    assert.deepEqual(deny.denied(), 1)
                }
                finally {
                    r1()
                    r2()
                    deny.restore()
                }
                assert.deepEqual(await run(entry), 'real')
            }
        })

        it(`${entry}: 先還原拒絕層者, 其後替身仍生效, 替身還原後啟動真BrowserType`, async function() {
            let deny = wpw.denyBrowserForTest()
            let r1 = wpw.setBrowserTypeForTest(mkFake('one'))
            deny.restore()
            assert.deepEqual(await run(entry), 'one')
            r1()
            assert.deepEqual(await run(entry), 'real')
            assert.deepEqual(deny.denied(), 0)
        })

        it(`${entry}: 替身之next()、next(o)不經拒絕層`, async function() {
            let deny = wpw.denyBrowserForTest()
            for (let arg of [[], [{}]]) {
                let f = (next) => next(...arg)
                let r1 = wpw.setBrowserTypeForTest({ launch: (o, next) => f(next), launchPersistentContext: (d, o, next) => f(next) })
                assert.deepEqual(await run(entry), 'real')
                r1()
            }
            assert.deepEqual(deny.denied(), 0)
            deny.restore()
        })

    }

    it('重複呼叫: 各為獨立之一層, 任一層未還原即仍拒絕; 各層計其生效期間之次數; 還原不論順序, 重複還原無作用', async function() {
        for (let order of [[0, 1], [1, 0]]) {
            let ds = [wpw.denyBrowserForTest()]
            await run()
            ds.push(wpw.denyBrowserForTest())
            await run()
            ds[order[0]].restore()
            ds[order[0]].restore()
            assert.deepEqual(await run(), 'denied')
            ds[order[1]].restore()
            assert.deepEqual(await run(), 'real')
            ds[order[0]].restore()
            assert.deepEqual(ds.map((d) => d.denied()), order[0] === 0 ? [2, 2] : [3, 1])
        }
    })

    it('於被呼叫之當下決定: 之後才裝上者不影響該次啟動, 之後還原者該次仍拒絕並計次', async function() {
        await withReal(() => 'real', async () => {
            let pm = wpw.launchChromium()
            let deny = wpw.denyBrowserForTest()
            assert.deepEqual(await pm, 'real')
            pm = wpw.launchChromium()
            deny.restore()
            await assert.rejects(pm, isDenied)
            assert.deepEqual(deny.denied(), 1)
        })
    })

    it('先於本層失敗者(E_ARG、E_ENV)維持原錯誤, 不計次; onBrowserCreated之鉤子不執行', async function() {
        let save = process.env.SELENIUM_REMOTE_URL
        let n = 0
        let deny = wpw.denyBrowserForTest()
        let unhook = wpw.onBrowserCreated(() => {
            n++
        })
        try {
            await assert.rejects(wpw.launchChromiumPersistent(1), (err) => err.code === 'E_ARG')
            process.env.SELENIUM_REMOTE_URL = 'http://127.0.0.1:1'
            await assert.rejects(wpw.launchChromium(), (err) => err.code === 'E_ENV')
            assert.deepEqual(deny.denied(), 0)
        }
        finally {
            if (save === undefined) {
                delete process.env.SELENIUM_REMOTE_URL
            }
            else {
                process.env.SELENIUM_REMOTE_URL = save
            }
        }
        assert.deepEqual(await run(), 'denied')
        assert.deepEqual(n, 0)
        unhook()
        deny.restore()
    })

})
