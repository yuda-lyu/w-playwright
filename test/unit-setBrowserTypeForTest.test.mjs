import assert from 'assert'
import cp from 'child_process'
import { syncBuiltinESMExports } from 'module'
import wpw from '../src/WPlaywright.mjs'
import { defDisStr, defEnStr, findSwitches } from './tools/cmdline.mjs'
import pwDefaults from '../src/pwDefaults.mjs'
import { pwState } from '../src/_pw.mjs'
import { cloneOpt, getOverride } from '../src/_launchCore.mjs'
import { logonState } from '../src/_logonGuard.mjs'
import { ensureChromiumCore } from '../src/ensureChromium.mjs'
import { fakeSpawn } from './tools/fakeSpawn.mjs'
import { muteSysLang } from './tools/sysLang.mjs'
import { withReal } from './tools/withReal.mjs'


//unit-setBrowserTypeForTest: 測試接縫之介面(F20)與兩入口之接線(替身收到合併後之選項)、錯誤契約(§2.3); 不啟動瀏覽器
//next()之真啟動於api-pwDrift以headless shell驗證
//語系預設(R-PW-LANG)之兩入口一致性在unit-lang; 本檔以muteSysLang令主機系統語系取不到, 使既有斷言(args之完整內容與長度)不隨主機語系而變


let GUARD = pwDefaults.guardFeatures[0]


//launchBy, 依入口名呼叫
let launchBy = (entry, opt) => entry === 'launch' ? wpw.launchChromium(opt) : wpw.launchChromiumPersistent('', opt)

//mkFake, 兩入口共用同一函數(傳入next)之替身
let mkFake = (f) => ({ launch: (o, next) => f(next), launchPersistentContext: (d, o, next) => f(next) })


describe('unit-setBrowserTypeForTest', function() {

    let saveGuard
    let restoreLang
    before(function() {
        restoreLang = muteSysLang()
        saveGuard = process.env.W_PLAYWRIGHT_LOGON_GUARD
        delete process.env.W_PLAYWRIGHT_LOGON_GUARD
    })
    after(function() {
        restoreLang()
        if (saveGuard !== undefined) {
            process.env.W_PLAYWRIGHT_LOGON_GUARD = saveGuard
        }
    })

    it('fake不符即同步throw E_ARG(§2.2工廠類)', function() {
        class C {
            launch() {}
        }
        let bads = [undefined, null, 1, 'x', [], () => {}, {}, { launch: 1 }, { launch: () => {}, launchPersistentContext: 1 }, new C()]
        for (let b of bads) {
            assert.throws(() => wpw.setBrowserTypeForTest(b), (err) => err.code === 'E_ARG' && err.message === 'invalid fake: must be a plain object with a launch function')
        }
        let p = new Proxy({}, {})
        let rv = Proxy.revocable({ launch: () => {} }, {})
        rv.revoke()
        assert.throws(() => wpw.setBrowserTypeForTest(rv.proxy), (err) => err.code === 'E_ARG')
        assert.throws(() => wpw.setBrowserTypeForTest(p), (err) => err.code === 'E_ARG')
    })

    it('F20: 兩入口之替身收到合併後之選項(恰一串disable居末、ignore含預設串、無自用鍵)', async function() {
        let seen = []
        let restore = wpw.setBrowserTypeForTest({
            launch: async (o, next) => {
                seen.push({ o, next })
                return 'b'
            },
            launchPersistentContext: async (dir, o, next) => {
                seen.push({ dir, o, next })
                return 'c'
            },
        })
        try {
            let opt = { args: ['--disable-features=Foo', '--lang=en-US'], autoInstall: false, debug: false, timeout: 99 }
            assert.ok(await wpw.launchChromium(opt) === 'b')
            assert.ok(await wpw.launchChromiumPersistent('', opt) === 'c')
        }
        finally {
            restore()
        }
        assert.strict.deepStrictEqual(seen.length, 2)
        assert.strict.deepStrictEqual(seen[1].dir, '')
        for (let s of seen) {
            let dis = findSwitches(s.o.args, 'disable-features')
            assert.strict.deepStrictEqual(dis.length, 1)
            assert.strict.deepStrictEqual(s.o.args[s.o.args.length - 1], '--disable-features=' + [...pwDefaults.disableFeatures, GUARD, 'Foo'].join(','))
            assert.strict.deepStrictEqual(s.o.ignoreDefaultArgs, [defDisStr()])
            assert.strict.deepStrictEqual(s.o.timeout, 99)
            assert.strict.deepStrictEqual('autoInstall' in s.o, false)
            assert.strict.deepStrictEqual(typeof s.next, 'function')
        }
    })

    it('還原函數恢復呼叫前之狀態(巢狀), 重複呼叫無作用', async function() {
        let r1 = wpw.setBrowserTypeForTest({ launch: async () => 'one' })
        let r2 = wpw.setBrowserTypeForTest({ launch: async () => 'two' })
        assert.ok(await wpw.launchChromium() === 'two')
        r2()
        assert.ok(await wpw.launchChromium() === 'one')
        r2()
        assert.ok(await wpw.launchChromium() === 'one')
        r1()
    })

    it('設定後改寫原fake物件之方法不影響已設定之替身(快照)', async function() {
        let fake = { launch: async () => 'orig' }
        let restore = wpw.setBrowserTypeForTest(fake)
        try {
            fake.launch = async () => 'changed'
            assert.ok(await wpw.launchChromium() === 'orig')
        }
        finally {
            restore()
        }
    })

    it('§2.3: 替身之一般錯誤 → E_LAUNCH(固定詞彙、無cause), 原錯誤只交funLog', async function() {
        let logs = []
        let restore = wpw.setBrowserTypeForTest({
            launch: async () => {
                throw new Error('<launching> C:\\secret\\chrome.exe --proxy-server=http://user:pw@h')
            },
        })
        try {
            await assert.rejects(wpw.launchChromium({ funLog: (label, safe, detail) => logs.push({ label, safe, detail }) }), (err) => {
                assert.strict.deepStrictEqual(err.code, 'E_LAUNCH')
                assert.strict.deepStrictEqual(err.message, 'browser launch failed')
                assert.strict.deepStrictEqual(err.cause, undefined)
                return true
            })
        }
        finally {
            restore()
        }
        assert.strict.deepStrictEqual(logs.length, 1)
        assert.strict.deepStrictEqual(logs[0].label, 'launch-error')
        assert.strict.deepStrictEqual({ ...logs[0].safe }, { fn: 'launchChromium', code: 'E_LAUNCH' })
        assert.ok(String(logs[0].detail.message).includes('<launching>'))
    })

    it('§2.3: 逾時(TimeoutError) → E_LAUNCH_TIMEOUT', async function() {
        let restore = wpw.setBrowserTypeForTest({
            launch: async () => {
                let e = new Error('Timeout 30000ms exceeded.')
                e.name = 'TimeoutError'
                throw e
            },
        })
        try {
            await assert.rejects(wpw.launchChromium(), (err) => err.code === 'E_LAUNCH_TIMEOUT' && err.message === 'browser launch timed out')
        }
        finally {
            restore()
        }
    })

    it('§2.3: 受管瀏覽器缺檔且未autoInstall → E_BROWSER_MISSING(附ensureChromium提示, 不含路徑); 替身本身亦不安裝, 故不提autoInstall', async function() {
        let restore = wpw.setBrowserTypeForTest({
            launch: async () => {
                throw new Error('Executable doesn\'t exist at C:\\Users\\x\\ms-playwright\\chromium_headless_shell-1255\\chrome-headless-shell.exe')
            },
        })
        try {
            await assert.rejects(wpw.launchChromium(), (err) => {
                assert.strict.deepStrictEqual(err.code, 'E_BROWSER_MISSING')
                assert.strict.deepStrictEqual(err.message, 'managed browser (headless-shell) is not installed: call ensureChromium({ kind: \'headless-shell\' }) first')
                return true
            })
            await assert.rejects(wpw.launchChromium({ headless: false }), (err) => err.code === 'E_BROWSER_MISSING' && err.message.includes('(chromium)'))
            //通道chrome(非受管)缺檔 → E_LAUNCH
            await assert.rejects(wpw.launchChromium({ channel: 'chrome' }), (err) => err.code === 'E_LAUNCH')
        }
        finally {
            restore()
        }
    })

    it('E_BROWSER_MISSING之訊息依該路徑可行之作法: 會自動安裝之路徑(無替身)建議ensureChromium或opt.autoInstall; 不自動安裝之路徑(替身本身、next()、next(o))只建議先呼叫ensureChromium, 不論有無給autoInstall', async function() {
        let fail = async () => {
            throw new Error('Executable doesn\'t exist at C:\\x\\chrome.exe')
        }
        let hows = {
            '替身本身': mkFake(fail),
            'next()': mkFake((next) => next()),
            'next(o)': mkFake((next) => next({ headless: false, autoInstall: true })),
            '無替身': null,
        }
        let rs = []
        let exps = []
        for (let how of Object.keys(hows)) {
            for (let entry of ['launch', 'persistent']) {
                //無替身而給autoInstall者會實際安裝(見下一案之對照), 故只驗未給者
                for (let opt of hows[how] ? [{ headless: false }, { headless: false, autoInstall: true }] : [{ headless: false }]) {
                    let restore = hows[how] ? wpw.setBrowserTypeForTest(hows[how]) : () => {}
                    let err = null
                    try {
                        err = await withReal(fail, () => launchBy(entry, opt)).then(() => null, (e) => e)
                    }
                    finally {
                        restore()
                    }
                    let name = `${how} ${entry} ${JSON.stringify(opt)}`
                    rs.push([name, err && err.code, err && err.message])
                    exps.push([name, 'E_BROWSER_MISSING', `managed browser (chromium) is not installed: call ensureChromium({ kind: 'chromium' }) ${hows[how] ? 'first' : 'or set opt.autoInstall to true'}`])
                }
            }
        }
        assert.strict.deepStrictEqual(rs.length, 14)
        assert.strict.deepStrictEqual(rs, exps)
    })

    it('替身未提供launchPersistentContext時launchChromiumPersistent → E_LAUNCH', async function() {
        let restore = wpw.setBrowserTypeForTest({ launch: async () => 'b' })
        try {
            await assert.rejects(wpw.launchChromiumPersistent('', {}), (err) => err.code === 'E_LAUNCH')
        }
        finally {
            restore()
        }
    })

    it('替身層缺檔(Executable doesn\'t exist)即使autoInstall:true亦不安裝 → E_BROWSER_MISSING(測試接縫不產生真下載)', async function() {
        let calls = 0
        let restore = wpw.setBrowserTypeForTest({
            launch: async () => {
                calls++
                throw new Error('Executable doesn\'t exist at C:\\x\\chrome-headless-shell.exe')
            },
        })
        try {
            await assert.rejects(wpw.launchChromium({ autoInstall: true }), (err) => err.code === 'E_BROWSER_MISSING')
        }
        finally {
            restore()
        }
        assert.strict.deepStrictEqual(calls, 1)
    })

    it('兩入口之替身本身、next()、next(o)真啟動時缺檔、缺系統相依皆不安裝(autoInstall、installDeps不論由外層或next(o)給): 安裝子行程0個, 各只嘗試1次; 對照: 無替身者起1個', async function() {
        let missing = 'Executable doesn\'t exist at C:\\x\\chrome-headless-shell.exe'
        let noLib = 'browserType.launch: Target page, context or browser has been closed\nCall log:\n  - [pid=7][err] /x/chrome-headless-shell: error while loading shared libraries: libnss3.so: cannot open shared object file: No such file or directory\n  - [pid=7] <process did exit: exitCode=127, signal=null>'
        let kinds = [
            { opt: { autoInstall: true }, msg: missing, platform: process.platform, code: 'E_BROWSER_MISSING', args: ['install', '--no-remove', '--only-shell', 'chromium'] },
            { opt: { installDeps: true }, msg: noLib, platform: 'linux', code: 'E_LAUNCH', args: ['install-deps', 'chromium'] },
        ]
        //各作法之替身; fail計一次嘗試並拋缺檔或缺系統相依之錯誤(替身本身拋出者不走到真啟動)
        let hows = {
            '替身本身': (opt, fail) => mkFake(fail),
            'next()': () => mkFake((next) => next()),
            'next(o)': (opt) => mkFake((next) => next({ ...opt })),
            '無替身': null,
        }
        let desc = Object.getOwnPropertyDescriptor(process, 'platform')
        let saveSpawn = cp.spawn
        let rs = []
        let exps = []
        try {
            for (let { opt, msg, platform, code, args } of kinds) {
                for (let how of Object.keys(hows)) {
                    for (let entry of ['launch', 'persistent']) {
                        let name = `${Object.keys(opt)[0]} ${how} ${entry}`
                        let { sp, calls } = fakeSpawn([{ code: 1 }])
                        cp.spawn = sp
                        syncBuiltinESMExports()
                        Object.defineProperty(process, 'platform', { ...desc, value: platform })
                        let n = 0
                        let fail = async () => {
                            n++
                            throw new Error(msg)
                        }
                        let restore = hows[how] ? wpw.setBrowserTypeForTest(hows[how](opt, fail)) : () => {}
                        let got = ''
                        try {
                            await withReal(fail, () => launchBy(entry, opt))
                        }
                        catch (err) {
                            got = err.code
                        }
                        finally {
                            restore()
                            Object.defineProperty(process, 'platform', desc)
                        }
                        rs.push([name, got, n, calls.map((c) => c.args.slice(1))])
                        exps.push(hows[how] ? [name, code, 1, []] : [name, 'E_INSTALL', 1, [args]])
                    }
                }
            }
        }
        finally {
            cp.spawn = saveSpawn
            syncBuiltinESMExports()
        }
        assert.strict.deepStrictEqual(rs.length, 16)
        assert.strict.deepStrictEqual(rs, exps)
    })

    it('替身於呼叫當下取得(與鉤子同): 呼叫後還原、更換或新設替身, 皆不影響已開始之啟動', async function() {
        for (let entry of ['launch', 'persistent']) {
            let r = await withReal(async () => 'real', async () => {
                let r1 = wpw.setBrowserTypeForTest(mkFake(async () => 'fake1'))
                let p1 = launchBy(entry)
                r1()
                let p2 = launchBy(entry)
                let r2 = wpw.setBrowserTypeForTest(mkFake(async () => 'fake2'))
                let p3 = launchBy(entry)
                try {
                    return await Promise.all([p1, p2, p3])
                }
                finally {
                    r2()
                }
            })
            assert.strict.deepStrictEqual(r, ['fake1', 'real', 'fake2'], entry)
        }
    })

    it('替身之方法以原fake物件為this呼叫', async function() {
        let fake = {
            calls: [],
            async launch(o) {
                this.calls.push(o.args.length)
                return 'self'
            },
        }
        let restore = wpw.setBrowserTypeForTest(fake)
        try {
            assert.ok(await wpw.launchChromium() === 'self')
        }
        finally {
            restore()
        }
        assert.strict.deepStrictEqual(fake.calls, [1])
    })

    it('還原不依LIFO順序時亦不留過期替身(堆疊: 生效者為最後設定且未還原者)', async function() {
        let r1 = wpw.setBrowserTypeForTest({ launch: async () => 'one' })
        let r2 = wpw.setBrowserTypeForTest({ launch: async () => 'two' })
        r1()
        assert.ok(await wpw.launchChromium() === 'two')
        r2()
        //全部還原後無替身(回到真BrowserType)
        assert.strict.deepStrictEqual(getOverride(), null)
        let r3 = wpw.setBrowserTypeForTest({ launch: async () => 'three' })
        assert.ok(await wpw.launchChromium() === 'three')
        r3()
    })

    it('fake之方法只讀一次(存取器讀次數＝1), 驗證與保存同一份', async function() {
        let n = 0
        let fake = {
            get launch() {
                n++
                return async () => 'once'
            },
        }
        let restore = wpw.setBrowserTypeForTest(fake)
        try {
            assert.ok(await wpw.launchChromium() === 'once')
        }
        finally {
            restore()
        }
        assert.strict.deepStrictEqual(n, 1)
        let m = 0
        let bad = {
            get launch() {
                m++
                if (m > 1) {
                    throw new Error('second read')
                }
                return async () => 'x'
            },
        }
        let r2 = wpw.setBrowserTypeForTest(bad)
        r2()
        assert.strict.deepStrictEqual(m, 1)
    })

    it('next(o)之內層拒絕(E_ENV、E_PW_VERSION)原樣往外, 不被包成E_LAUNCH', async function() {
        let save = process.env.SELENIUM_REMOTE_URL
        let restore = wpw.setBrowserTypeForTest({
            launch: async (o, next) => {
                process.env.SELENIUM_REMOTE_URL = 'http://127.0.0.1:1'
                try {
                    return await next({ headless: true })
                }
                finally {
                    delete process.env.SELENIUM_REMOTE_URL
                }
            },
        })
        let logs = []
        try {
            await assert.rejects(wpw.launchChromium({ funLog: (l) => logs.push(l) }), (err) => err.code === 'E_ENV')
        }
        finally {
            restore()
            if (save !== undefined) {
                process.env.SELENIUM_REMOTE_URL = save
            }
        }
        //外層不再以launch-error重報(已正規化之錯誤原樣往外)
        assert.strict.deepStrictEqual(logs.filter((l) => l === 'launch-error'), [])
        let saveVer = pwState.coreVersion
        let restore2 = wpw.setBrowserTypeForTest({
            launch: async (o, next) => {
                pwState.coreVersion = '9.9.9'
                try {
                    return await next({})
                }
                finally {
                    pwState.coreVersion = saveVer
                }
            },
        })
        try {
            await assert.rejects(wpw.launchChromium(), (err) => err.code === 'E_PW_VERSION')
        }
        finally {
            restore2()
            pwState.coreVersion = saveVer
        }
    })

    it('合併後之回調(onTrace)改了SELENIUM_REMOTE_URL → 最後檢查E_ENV, 替身0次', async function() {
        let calls = 0
        let restore = wpw.setBrowserTypeForTest({
            launch: async () => {
                calls++
                return 'b'
            },
        })
        try {
            await assert.rejects(wpw.launchChromium({
                onTrace: (e) => {
                    if (e.type === 'launch-options') {
                        process.env.SELENIUM_REMOTE_URL = 'http://127.0.0.1:1'
                    }
                }
            }), (err) => err.code === 'E_ENV')
        }
        finally {
            delete process.env.SELENIUM_REMOTE_URL
            restore()
        }
        assert.strict.deepStrictEqual(calls, 0)
    })

    it('合併後之回調改了PLAYWRIGHT_LEGACY_SCREENSHOT → 依現值重新合併後才交給替身', async function() {
        let save = process.env.PLAYWRIGHT_LEGACY_SCREENSHOT
        delete process.env.PLAYWRIGHT_LEGACY_SCREENSHOT
        let seen = null
        let restore = wpw.setBrowserTypeForTest({
            launch: async (o) => {
                seen = o
                return 'b'
            },
        })
        try {
            await wpw.launchChromium({
                args: ['--enable-features=Foo'],
                onTrace: (e) => {
                    if (e.type === 'launch-options') {
                        process.env.PLAYWRIGHT_LEGACY_SCREENSHOT = '1'
                    }
                }
            })
        }
        finally {
            restore()
            if (save === undefined) {
                delete process.env.PLAYWRIGHT_LEGACY_SCREENSHOT
            }
            else {
                process.env.PLAYWRIGHT_LEGACY_SCREENSHOT = save
            }
        }
        //legacy時Playwright之預設enable只省略enableLegacyOmit之項: 合併結果為預設餘項＋呼叫端之Foo(一串), 並ignore預設餘項串(依合併後之現值, 非回調前之值)
        let defEnLegacy = defEnStr({ [pwDefaults.enableLegacyEnv]: '1' })
        assert.strict.deepStrictEqual(findSwitches(seen.args, 'enable-features'), [defEnLegacy + ',Foo'])
        assert.strict.deepStrictEqual(seen.ignoreDefaultArgs, [defDisStr(), defEnLegacy])
    })

    it('cloneOpt: 一般物件與陣列深複製(替身改寫巢狀值不影響next()之選項), 函數以參照保留', function() {
        let f = () => {}
        let src = { args: ['--a'], env: { A: '1', nested: { B: [1, 2] } }, proxy: { server: 'x' }, logger: { log: f } }
        let c = cloneOpt(src)
        c.env.A = '2'
        c.env.nested.B.push(3)
        c.proxy.server = 'y'
        assert.strict.deepStrictEqual(src.env.A, '1')
        assert.strict.deepStrictEqual(src.env.nested.B, [1, 2])
        assert.strict.deepStrictEqual(src.proxy.server, 'x')
        assert.strict.deepStrictEqual(c.logger.log, f)
    })

    it('cloneOpt: 深複製至第20層為止, 更深者以參照保留(循環參照之選項不會無窮複製)', function() {
        //自外而內逐層比對, 回傳第一個與來源為同一物件之層數
        let firstShared = (c, s, key) => {
            for (let i = 0; i < 40; i++) {
                if (c === s) {
                    return i
                }
                c = c[key]
                s = s[key]
            }
            return -1
        }
        let src = {}
        for (let i = 0; i < 30; i++) {
            src = { sub: src }
        }
        let loop = {}
        loop.sub = loop
        assert.strict.deepStrictEqual([firstShared(cloneOpt(src), src, 'sub'), firstShared(cloneOpt(loop), loop, 'sub')], [21, 21])
    })

    it('R-PW-OPT: 自有鍵名為__proto__者照樣為自有鍵(opt本身、env等巢狀物件; 各作法×兩入口收到者皆同), 收到之物件之原型不因輸入而變; 繼承之鍵不進入', async function() {
        //以JSON.parse造自有之__proto__鍵(物件字面值之同名鍵為設定原型)
        let mkOpt = () => {
            let opt = JSON.parse('{"__proto__":{"headless":false,"inh":3},"timeout":5}')
            opt.env = JSON.parse('{"__proto__":"configured","A":"1"}')
            opt.proxy = JSON.parse('{"server":"x","__proto__":{"inh":1},"deep":{"__proto__":{"inh":2}},"list":[{"__proto__":{"inh":4}}]}')
            return opt
        }
        let own = (o) => {
            let d = Object.getOwnPropertyDescriptor(o, '__proto__')
            return d ? [d.value, d.enumerable, d.writable, d.configurable] : null
        }
        let isPlain = (o) => Object.getPrototypeOf(o) === Object.prototype
        let view = (o) => [
            own(o), isPlain(o), o.headless, o.timeout, 'inh' in o,
            own(o.env), isPlain(o.env), Object.keys(o.env),
            own(o.proxy), isPlain(o.proxy), 'inh' in o.proxy,
            own(o.proxy.deep), isPlain(o.proxy.deep), 'inh' in o.proxy.deep,
            own(o.proxy.list[0]), isPlain(o.proxy.list[0]), 'inh' in o.proxy.list[0],
        ]
        let d = (v) => [v, true, true, true]
        let exp = [
            d({ headless: false, inh: 3 }), true, true, 5, false,
            d('configured'), true, ['__proto__', 'A'],
            d({ inh: 1 }), true, false,
            d({ inh: 2 }), true, false,
            d({ inh: 4 }), true, false,
        ]
        assert.strict.deepStrictEqual(view(wpw.getChromiumLaunchOptions(mkOpt())), exp, 'getChromiumLaunchOptions')
        for (let entry of ['launch', 'persistent']) {
            let got = {}
            let real = (name) => async (_, o) => {
                got[name] = o
                return 'b'
            }
            let keep = (name, act) => ({
                launch: (o, next) => {
                    got[name] = o
                    return act(next)
                },
                launchPersistentContext: (dir, o, next) => {
                    got[name] = o
                    return act(next)
                },
            })
            let opt = mkOpt()
            await withReal(real('無替身'), () => launchBy(entry, mkOpt()))
            for (let [name, act] of [['next()', (next) => next()], ['next(o)', (next) => next(mkOpt())]]) {
                let restore = wpw.setBrowserTypeForTest(keep('替身', act))
                try {
                    await withReal(real(name), () => launchBy(entry, opt))
                }
                finally {
                    restore()
                }
            }
            assert.strict.deepStrictEqual(Object.keys(got).sort(), ['next()', 'next(o)', '替身', '無替身'].sort())
            for (let name of Object.keys(got)) {
                assert.strict.deepStrictEqual(view(got[name]), exp, `${entry} ${name}`)
            }
            //__proto__鍵之值亦為深複本
            assert.strict.deepStrictEqual(own(got['替身'].proxy)[0] === own(opt.proxy)[0], false)

            //繼承之可列舉鍵(原型為無原型之物件者仍屬一般物件): 不進入
            let inh = (src, base) => Object.assign(Object.create(Object.assign(Object.create(null), base)), src)
            let restore = wpw.setBrowserTypeForTest(keep('繼承', async () => 'b'))
            try {
                await launchBy(entry, inh({ env: inh({ A: '1' }, { INH: '2' }) }, { headless: false, timeout: 9 }))
            }
            finally {
                restore()
            }
            let o = got['繼承']
            assert.strict.deepStrictEqual([o.headless, 'timeout' in o, isPlain(o), Object.keys(o.env), 'INH' in o.env, isPlain(o.env)], [true, false, true, ['A'], false, true], entry)
        }
    })

    it('R-PW-TRACE 事件之時點: launch-options、logon-reject於啟動函數(與next(o))返回Promise之後才發出, 有無替身皆同; env-reject、version-reject、ensureChromium之install-start於返回之前發出', async function() {
        //probe, 執行f(傳入onTrace)並記各事件發出時f是否已返回
        let probe = async (f) => {
            let when = '返回前'
            let evs = []
            let p = f((e) => evs.push(`${when} ${e.type}`))
            when = '返回後'
            await p.then(() => {}, () => {})
            return evs
        }
        let saveVer = pwState.coreVersion
        let sets = {
            '': () => {},
            'env': () => {
                process.env.SELENIUM_REMOTE_URL = 'http://127.0.0.1:1'
            },
            'version': () => {
                pwState.coreVersion = '9.9.9'
            },
            'logon': () => {
                process.env.W_PLAYWRIGHT_LOGON_GUARD = '1'
                logonState.read = () => ({ ok: true, bad: 1, locked: false })
            },
        }
        let reset = () => {
            delete process.env.SELENIUM_REMOTE_URL
            delete process.env.W_PLAYWRIGHT_LOGON_GUARD
            pwState.coreVersion = saveVer
            logonState.read = null
        }
        let run = async (entry, how, set) => {
            let inner = null
            let acts = {
                '替身': async () => 'b',
                'next(o)': (next) => {
                    sets[set]() //只於內層生效
                    let r
                    inner = probe((onTrace) => {
                        r = next({ channel: 'chrome', onTrace })
                        return r
                    })
                    return r
                },
            }
            let restore = acts[how] ? wpw.setBrowserTypeForTest(mkFake(acts[how])) : () => {}
            try {
                return await withReal(async () => 'b', async () => {
                    if (how !== 'next(o)') {
                        sets[set]()
                    }
                    let outer = await probe((onTrace) => launchBy(entry, { channel: 'chrome', onTrace }))
                    return inner ? await inner : outer
                })
            }
            finally {
                restore()
                reset()
            }
        }
        let save = process.env.SELENIUM_REMOTE_URL
        delete process.env.SELENIUM_REMOTE_URL
        try {
            for (let entry of ['launch', 'persistent']) {
                for (let how of ['無替身', '替身', 'next(o)']) {
                    assert.strict.deepStrictEqual(await run(entry, how, ''), ['返回後 launch-options'], `${entry} ${how}`)
                    assert.strict.deepStrictEqual(await run(entry, how, 'env'), ['返回前 env-reject'], `${entry} ${how}`)
                    assert.strict.deepStrictEqual(await run(entry, how, 'version'), ['返回前 version-reject'], `${entry} ${how}`)
                }
                assert.strict.deepStrictEqual(await run(entry, '無替身', 'logon'), ['返回後 logon-reject'], entry)
                assert.strict.deepStrictEqual(await run(entry, 'next(o)', 'logon'), ['返回後 launch-options', '返回後 logon-reject'], entry)
            }
        }
        finally {
            if (save !== undefined) {
                process.env.SELENIUM_REMOTE_URL = save
            }
        }
        //安裝: 開始之事件於返回前; 結果之事件於返回後, 惟起不了子行程者兩者皆於返回前
        assert.strict.deepStrictEqual(await probe((onTrace) => ensureChromiumCore({ onTrace }, { spawn: fakeSpawn([{ code: 1 }]).sp })), ['返回前 install-start', '返回後 install-fail'])
        let sp = () => {
            throw new Error('spawn')
        }
        assert.strict.deepStrictEqual(await probe((onTrace) => ensureChromiumCore({ onTrace }, { spawn: sp })), ['返回前 install-start', '返回前 install-fail'])
    })

    it('onTrace: launch-options事件(不含值)', async function() {
        let evs = []
        let restore = wpw.setBrowserTypeForTest({ launch: async () => 'b' })
        try {
            await wpw.launchChromium({ args: ['--lang=en-US'], onTrace: (e) => evs.push(e) })
            await wpw.launchChromium({
                channel: 'msedge',
                onTrace: () => {
                    throw new Error('trace error')
                }
            })
            await wpw.launchChromium({
                onTrace: async () => {
                    throw new Error('trace rejection')
                }
            })
        }
        finally {
            restore()
        }
        assert.strict.deepStrictEqual(evs.length, 1)
        assert.strict.deepStrictEqual(Object.isFrozen(evs[0]), true)
        assert.strict.deepStrictEqual({ ...evs[0] }, { type: 'launch-options', fn: 'launchChromium', nArgs: 2, nDisable: pwDefaults.disableFeatures.length + 1, nEnable: -1, tableMatch: true, kind: 'headless-shell', autoInstall: false, installDeps: false })
    })

    it('onTrace: launch-options事件載明檢測後之autoInstall、installDeps(兩者不轉傳給替身, 使用端之接線測試由此核對); 無效值為預設之false', async function() {
        let cases = [
            [{ autoInstall: true }, [true, false]],
            [{ installDeps: true }, [false, true]],
            [{ autoInstall: true, installDeps: true }, [true, true]],
            [{ autoInstall: 'true', installDeps: 1 }, [false, false]],
        ]
        let restore = wpw.setBrowserTypeForTest(mkFake(async () => 'b'))
        try {
            for (let entry of ['launch', 'persistent']) {
                for (let [opt, exp] of cases) {
                    let evs = []
                    await launchBy(entry, { ...opt, onTrace: (e) => evs.push(e) })
                    assert.strict.deepStrictEqual(evs.map((e) => [e.type, e.autoInstall, e.installDeps]), [['launch-options', ...exp]], entry + JSON.stringify(opt))
                }
            }
        }
        finally {
            restore()
        }
    })

})
