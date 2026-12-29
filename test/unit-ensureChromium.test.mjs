import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { mock } from 'node:test'
import core from 'playwright-core/lib/coreBundle'
import { launchWithInstall, callReal, isMissingDeps } from '../src/_launchCore.mjs'
import { logonState } from '../src/_logonGuard.mjs'
import { ensureChromiumCore } from '../src/ensureChromium.mjs'
import { runInstall, getExitMsg, getMarkerPath, HEAD_MAX, KILL_WAIT_MAX } from '../src/_install.mjs'
import { INSTALL_BUDGET_MS } from '../src/installBudget.mjs'
import { registryDirectoryAtLoad, cliPath } from '../src/_pw.mjs'
import { runChild, cleanEnv } from './tools/runChild.mjs'
import { fakeSpawn } from './tools/fakeSpawn.mjs'
import { flush, until } from './tools/until.mjs'


//unit-ensureChromium: 安裝流程(自 w-package-tools-e2e test/unit-launchChromiumCore.test.mjs 移入並擴充; 設計§8.1)
//launch與安裝子行程皆以注入替身, 不下載、不啟動瀏覽器


//Playwright 1.65.1原文(lib/coreBundle.js): 缺少瀏覽器執行檔、Linux缺少系統相依(兩種訊息)
let errMissing = () => new Error('Executable doesn\'t exist at C:\\ms-playwright\\chromium_headless_shell-1255\\chrome-headless-shell.exe\nLooks like Playwright was just installed or updated.')
let errDeps = () => new Error('Host system is missing dependencies to run browsers.\nPlease install them with the following command:')
let errDeps2 = () => new Error('Missing system dependencies required to run browser chromium. Install them with: sudo npx playwright install-deps chromium')
let errOther = () => new Error('Target page, context or browser has been closed')


//SHELL、FULL, 受管瀏覽器於Linux之執行檔(headless shell、完整Chromium)
let SHELL = '/ms/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell'
let FULL = '/ms/chromium-1260/chrome-linux64/chrome'

//LIB_MISSING, 動態載入器找不到動態函式庫之原文(執行檔名之後)
let LIB_MISSING = ': error while loading shared libraries: libglib-2.0.so.0: cannot open shared object file: No such file or directory'


/**
 * 瀏覽器行程於啟動時離開之錯誤訊息; 列之組成取自不含系統相依之Debian 12容器內之實際啟動(Playwright 1.66.1, 2026-12-25), 只縮短命令列
 *
 * @param {Object} [o={}] exe執行檔, err標準錯誤各列(不含前綴), stream('err'、'out'), pid與exitPid, exit離開碼與訊號, args命令列, api入口名, color是否帶終端機色碼(Playwright於終端機下對Call log逐列加色)
 * @returns {String} 回傳錯誤訊息
 */
function rawExit(o = {}) {
    let { exe = SHELL, err = [exe + LIB_MISSING], stream = 'err', pid = 21, exitPid = pid, exit = 'exitCode=127, signal=null', args = '--headless --remote-debugging-pipe', api = 'launch', color = false } = o
    let esc = String.fromCharCode(27)
    let dim = (v) => color ? `${esc}[2m${v}${esc}[22m` : v
    let head = [`<launching> ${exe} ${args}`, `<launched> pid=${pid}`, ...err.map((v) => `[pid=${pid}][${stream}] ${v}`)]
    let tail = ['<gracefully close start>', '<kill>', '<will force kill>', 'exception while trying to kill process: Error: kill ESRCH'].map((v) => `[pid=${pid}] ${v}`)
    tail.push(`[pid=${exitPid}] <process did exit: ${exit}>`, `[pid=${pid}] starting temporary directories cleanup`)
    return [
        `browserType.${api}: Target page, context or browser has been closed`,
        'Browser logs:',
        '',
        ...head,
        'Call log:',
        ...[...head, ...tail].map((v) => dim(`  - ${v}`)),
        '',
    ].join('\n')
}


//getManaged, 受管瀏覽器位置之替身: 取不到執行檔路徑者不核對, 一律視為存在(使各案不依賴本機已裝之瀏覽器); 執行檔不在之情形另有其案
let getManaged = () => ({ fp: '' })


//mk, launch依序取seq之結果(為Error則拋出), 記錄launch之opt與安裝之種類
function mk(seq, { platform = 'win32', installFail = false } = {}) {
    let calls = { launch: [], install: [] }
    let i = 0
    let launch = async (o) => {
        calls.launch.push(o)
        let r = seq[Math.min(i, seq.length - 1)]
        i++
        if (r instanceof Error) {
            throw r
        }
        return r
    }
    let deps = {
        platform,
        runInstall: async (kind) => {
            calls.install.push(kind)
            if (installFail) {
                let e = new Error('browser installation failed with exit code 1')
                e.code = 'E_INSTALL'
                throw e
            }
            return { kind }
        },
    }
    return { launch, deps, calls }
}

let st0 = (o = {}) => ({ fn: 'launchChromium', autoInstall: true, installDeps: false, funLog: null, onTrace: null, ...o })


describe('unit-ensureChromium', function() {

    describe('launchWithInstall(啟動時之自動安裝)', function() {

        it('瀏覽器已存在時直接啟動, 不安裝', async function() {
            let { launch, deps, calls } = mk(['browser'])
            assert.strict.deepStrictEqual(await launchWithInstall({ headless: true }, st0(), launch, deps), 'browser')
            assert.strict.deepStrictEqual(calls.install, [])
            assert.strict.deepStrictEqual(calls.launch.length, 1)
        })

        it('§4: autoInstall預設關 → 缺檔即E_BROWSER_MISSING, 不安裝', async function() {
            let { launch, deps, calls } = mk([errMissing()])
            await assert.rejects(launchWithInstall({ headless: true }, st0({ autoInstall: false }), launch, deps), (err) => err.code === 'E_BROWSER_MISSING')
            assert.strict.deepStrictEqual(calls.install, [])
        })

        it('缺檔且無頭(未給通道)時只安裝headless shell後再啟動一次', async function() {
            let { launch, deps, calls } = mk([errMissing(), 'browser'])
            assert.strict.deepStrictEqual(await launchWithInstall({ headless: true }, st0(), launch, deps), 'browser')
            assert.strict.deepStrictEqual(calls.install, ['headless-shell'])
            assert.strict.deepStrictEqual(calls.launch.length, 2)
        })

        it('缺檔且為有頭、channel為chromium或chrome-for-testing時安裝完整chromium', async function() {
            for (let o of [{ headless: false }, { headless: true, channel: 'chromium' }, { headless: true, channel: 'chrome-for-testing' }]) {
                let { launch, deps, calls } = mk([errMissing(), 'browser'])
                await launchWithInstall(o, st0(), launch, deps)
                assert.strict.deepStrictEqual(calls.install, ['chromium'], JSON.stringify(o))
            }
        })

        it('系統瀏覽器(channel:chrome)或自訂executablePath缺檔時不安裝 → E_LAUNCH', async function() {
            for (let o of [{ headless: true, channel: 'chrome' }, { headless: true, executablePath: 'C:\\x\\chrome.exe' }]) {
                let { launch, deps, calls } = mk([errMissing()])
                await assert.rejects(launchWithInstall(o, st0(), launch, deps), (err) => err.code === 'E_LAUNCH')
                assert.strict.deepStrictEqual(calls.install, [])
            }
        })

        it('安裝後仍缺檔時不重複安裝 → E_LAUNCH', async function() {
            let { launch, deps, calls } = mk([errMissing(), errMissing()])
            await assert.rejects(launchWithInstall({ headless: true }, st0(), launch, deps), (err) => err.code === 'E_LAUNCH')
            assert.strict.deepStrictEqual(calls.install.length, 1)
            assert.strict.deepStrictEqual(calls.launch.length, 2)
        })

        it('安裝失敗時拋出E_INSTALL, 不再啟動', async function() {
            let { launch, deps, calls } = mk([errMissing(), 'browser'], { installFail: true })
            await assert.rejects(launchWithInstall({ headless: true }, st0(), launch, deps), (err) => err.code === 'E_INSTALL')
            assert.strict.deepStrictEqual(calls.launch.length, 1)
        })

        it('Linux缺系統相依且installDeps時安裝相依一次後再啟動(兩種訊息)', async function() {
            for (let e of [errDeps(), errDeps2()]) {
                let { launch, deps, calls } = mk([e, 'browser'], { platform: 'linux' })
                assert.strict.deepStrictEqual(await launchWithInstall({ headless: true }, st0({ installDeps: true }), launch, deps), 'browser')
                assert.strict.deepStrictEqual(calls.install, ['deps'])
            }
        })

        it('§4: installDeps預設關 → Linux缺系統相依即E_LAUNCH, 不安裝', async function() {
            let { launch, deps, calls } = mk([errDeps()], { platform: 'linux' })
            await assert.rejects(launchWithInstall({ headless: true }, st0(), launch, deps), (err) => err.code === 'E_LAUNCH')
            assert.strict.deepStrictEqual(calls.install, [])
        })

        it('Linux全新環境: 先安裝瀏覽器, 再安裝系統相依, 最後啟動成功', async function() {
            let { launch, deps, calls } = mk([errMissing(), errDeps(), 'browser'], { platform: 'linux' })
            assert.strict.deepStrictEqual(await launchWithInstall({ headless: true }, st0({ installDeps: true }), launch, deps), 'browser')
            assert.strict.deepStrictEqual(calls.install, ['headless-shell', 'deps'])
            assert.strict.deepStrictEqual(calls.launch.length, 3)
        })

        it('非Linux缺系統相依時不安裝相依 → E_LAUNCH', async function() {
            let { launch, deps, calls } = mk([errDeps()], { platform: 'win32' })
            await assert.rejects(launchWithInstall({ headless: true }, st0({ installDeps: true }), launch, deps), (err) => err.code === 'E_LAUNCH')
            assert.strict.deepStrictEqual(calls.install, [])
        })

        it('install-deps後仍缺相依時不重複 → E_LAUNCH', async function() {
            let { launch, deps, calls } = mk([errDeps(), errDeps()], { platform: 'linux' })
            await assert.rejects(launchWithInstall({ headless: true }, st0({ installDeps: true }), launch, deps), (err) => err.code === 'E_LAUNCH')
            assert.strict.deepStrictEqual(calls.install.length, 1)
        })

        it('Linux缺動態函式庫且installDeps時安裝相依一次後再啟動(headless shell、完整Chromium、有頭、持久設定檔、帶終端機色碼)', async function() {
            let cases = [
                [{ headless: true }, {}],
                [{ headless: true }, { color: true }],
                [{ headless: true }, { api: 'launchPersistentContext' }],
                [{ headless: true }, { err: [SHELL + LIB_MISSING.replace('libglib-2.0.so.0', 'libnss3.so')] }],
                [{ headless: true, channel: 'chromium' }, { exe: FULL }],
                [{ headless: true, channel: 'chrome-for-testing' }, { exe: FULL }],
                [{ headless: false }, { exe: FULL }],
                //瀏覽器目錄之路徑含命令列之標記字樣
                [{ headless: true }, { exe: '/ms/<launching>/chrome-headless-shell' }],
                [{ headless: true }, { exe: '/ms/<launching> x/chrome-headless-shell', color: true }],
            ]
            for (let [o, raw] of cases) {
                let msg = rawExit(raw)
                assert.strict.deepStrictEqual(isMissingDeps(msg), true, msg)
                //autoInstall只管瀏覽器, 不影響系統相依之安裝
                for (let autoInstall of [true, false]) {
                    let { launch, deps, calls } = mk([new Error(msg), 'browser'], { platform: 'linux' })
                    assert.strict.deepStrictEqual(await launchWithInstall(o, st0({ installDeps: true, autoInstall }), launch, deps), 'browser', msg)
                    assert.strict.deepStrictEqual(calls.install, ['deps'], msg)
                    assert.strict.deepStrictEqual(calls.launch.length, 2, msg)
                }
            }
        })

        it('Linux全新環境(瀏覽器與系統相依皆無): 先安裝瀏覽器, 再安裝系統相依, 最後啟動成功', async function() {
            let { launch, deps, calls } = mk([errMissing(), new Error(rawExit()), 'browser'], { platform: 'linux' })
            assert.strict.deepStrictEqual(await launchWithInstall({ headless: true }, st0({ installDeps: true }), launch, deps), 'browser')
            assert.strict.deepStrictEqual(calls.install, ['headless-shell', 'deps'])
            assert.strict.deepStrictEqual(calls.launch.length, 3)
        })

        it('缺動態函式庫而不得安裝相依: installDeps關、非Linux、非受管瀏覽器、替身層 → E_LAUNCH, 不安裝, 原錯誤交funLog', async function() {
            let cases = [
                ['installDeps關', { headless: true }, 'linux', false, {}],
                ['Windows', { headless: true }, 'win32', true, {}],
                ['macOS', { headless: true }, 'darwin', true, {}],
                ['系統瀏覽器', { headless: true, channel: 'chrome' }, 'linux', true, {}],
                ['自訂執行檔', { headless: true, executablePath: '/opt/x/chrome' }, 'linux', true, {}],
                ['替身層', { headless: true }, 'linux', true, { noInstall: true }],
            ]
            for (let [name, o, platform, installDeps, more] of cases) {
                let { launch, deps, calls } = mk([new Error(rawExit()), 'browser'], { platform })
                let logs = []
                let st = st0({ installDeps, funLog: (l, s, d) => logs.push({ l, d }) })
                await assert.rejects(launchWithInstall(o, st, launch, { ...deps, ...more }), (err) => err.code === 'E_LAUNCH' && err.message === 'browser launch failed', name)
                assert.strict.deepStrictEqual(calls.install, [], name)
                assert.strict.deepStrictEqual(calls.launch.length, 1, name)
                assert.ok(logs.length === 1 && logs[0].l === 'launch-error' && logs[0].d.message.includes('libglib-2.0.so.0'), name)
            }
        })

        it('安裝相依後仍缺動態函式庫(含改缺另一個)時不重複安裝 → E_LAUNCH', async function() {
            for (let second of [rawExit(), rawExit({ err: [SHELL + LIB_MISSING.replace('libglib-2.0.so.0', 'libnss3.so')] })]) {
                let { launch, deps, calls } = mk([new Error(rawExit()), new Error(second), 'browser'], { platform: 'linux' })
                await assert.rejects(launchWithInstall({ headless: true }, st0({ installDeps: true }), launch, deps), (err) => err.code === 'E_LAUNCH')
                assert.strict.deepStrictEqual(calls.install, ['deps'])
                assert.strict.deepStrictEqual(calls.launch.length, 2)
            }
        })

        it('其他啟動失敗不當成缺系統相依 → E_LAUNCH, 不安裝', async function() {
            let cases = {
                //以下各原文取自同一容器內實際製造之失敗(相依已安裝, 或安裝後改壞一個函式庫)
                '有頭而無X server': { exe: FULL, exit: 'exitCode=1, signal=null', err: ['[1650:1650:1225/075006.744089:ERROR:ui/ozone/platform/x11/ozone_platform_x11.cc:259] Missing X server or $DISPLAY', '[1650:1650:1225/075006.745964:ERROR:ui/aura/env.cc:262] The platform failed to initialize.  Exiting.'] },
                'root而開沙箱': { exit: 'exitCode=1, signal=null', err: ['[1225/080052.269862:ERROR:content/browser/zygote_host/zygote_host_impl_linux.cc:118] Running as root without --no-sandbox is not supported. See https://crbug.com/638180.'] },
                '持久設定檔已被占用': { exe: FULL, api: 'launchPersistentContext', exit: 'exitCode=21, signal=null', err: ['[1909:1909:1225/080053.684909:ERROR:chrome/browser/process_singleton_posix.cc:351] Failed to create /tmp/prof/SingletonLock: File exists (17)'] },
                '函式庫為空檔': { err: [SHELL + ': error while loading shared libraries: /lib/x86_64-linux-gnu/libnspr4.so: file too short'] },
                '函式庫非ELF': { err: [SHELL + ': error while loading shared libraries: /lib/x86_64-linux-gnu/libnspr4.so: invalid ELF header'] },
                //以下兩者為載入器之其他原因, 依其訊息格式構造
                '函式庫無讀取權限': { err: [SHELL + ': error while loading shared libraries: libnspr4.so: cannot open shared object file: Permission denied'] },
                '記憶體不足以載入函式庫': { err: [SHELL + ': error while loading shared libraries: libX11.so.6: failed to map segment from shared object'] },
                //以下為判定條件逐一缺一者: 離開碼、訊號、行程、輸出來源
                '離開碼不是127': { exit: 'exitCode=1, signal=null' },
                '由訊號結束': { exit: 'exitCode=null, signal=SIGTRAP' },
                '離開碼127屬於另一行程': { exitPid: 22 },
                '離開碼127屬於行程碼前段相同之另一行程': { pid: 2, exitPid: 21 },
                '字樣出現於標準輸出': { stream: 'out' },
                '無標準錯誤而離開碼為127': { err: [] },
                //命令列(呼叫端之args)含判定字樣, 而失敗原因為其他
                '命令列含Playwright之缺相依訊息': { exe: FULL, exit: 'exitCode=1, signal=null', err: ['Missing X server or $DISPLAY'], args: '--user-agent=Host system is missing dependencies to run browsers' },
                '命令列含載入器之訊息': { err: [], args: `--user-agent=[pid=21][err] x${LIB_MISSING}` },
                '命令列含Playwright之缺相依訊息(帶終端機色碼)': { exe: FULL, exit: 'exitCode=1, signal=null', err: ['Missing X server or $DISPLAY'], args: '--user-agent=Host system is missing dependencies to run browsers', color: true },
                //瀏覽器自己之輸出含判定字樣: 不是Playwright之診斷、不是該行程之離開碼、不是標準錯誤
                '標準輸出含Playwright之缺相依訊息': { exit: 'exitCode=1, signal=null', stream: 'out', err: ['Missing system dependencies'] },
                '標準錯誤含Playwright之缺相依訊息': { exit: 'exitCode=1, signal=null', err: ['Host system is missing dependencies to run browsers.'] },
                '標準錯誤含Playwright之缺相依訊息(帶終端機色碼)': { exit: 'exitCode=1, signal=null', err: ['Host system is missing dependencies to run browsers.'], color: true },
                '標準錯誤含離開碼127之列': { exit: 'exitCode=1, signal=null', err: [SHELL + LIB_MISSING, '[pid=21] <process did exit: exitCode=127, signal=null>'] },
                '標準輸出含載入器訊息之整列': { stream: 'out', err: ['[pid=21][err] x' + LIB_MISSING] },
            }
            for (let name of Object.keys(cases)) {
                let msg = rawExit(cases[name])
                assert.strict.deepStrictEqual(isMissingDeps(msg), false, name)
                let { launch, deps, calls } = mk([new Error(msg), 'browser'], { platform: 'linux' })
                await assert.rejects(launchWithInstall({ headless: true }, st0({ installDeps: true }), launch, deps), (err) => err.code === 'E_LAUNCH', name)
                assert.strict.deepStrictEqual(calls.install, [], name)
                assert.strict.deepStrictEqual(calls.launch.length, 1, name)
            }
        })

        it('Call log合併重複列(「N × 」與其後各列)時, 瀏覽器之輸出仍認得, 不當成Playwright之診斷', function() {
            let box = '║ Host system is missing dependencies to run browsers. ║'
            assert.strict.deepStrictEqual(isMissingDeps(['Call log:', '  2 × [pid=21][err] ' + box, '    - [pid=21][out] ' + box].join('\n')), false)
            //對照: 同一訊息為Playwright自己之診斷者
            assert.strict.deepStrictEqual(isMissingDeps(['browserType.launch: ', box].join('\n')), true)
        })

        it('多個行程之紀錄交錯時, 以同一行程之離開碼判定, 與兩列之先後及其間之列數無關; 耗時隨列數線性(平方成長者於此列數須7秒以上)', function() {
            let lib = (pid) => `[pid=${pid}][err] ${SHELL}${LIB_MISSING}`
            let exit = (pid, code) => `  - [pid=${pid}] <process did exit: exitCode=${code}, signal=null>`
            let is = (...lines) => isMissingDeps(lines.join('\n'))
            assert.strict.deepStrictEqual(is(lib(1), lib(2), exit(1, 1), exit(2, 127)), true)
            assert.strict.deepStrictEqual(is(exit(3, 127), exit(2, 127), lib(1), lib(2)), true)
            assert.strict.deepStrictEqual(is(lib(1), lib(2), exit(1, 1), exit(2, 0), exit(3, 127), exit(12, 127)), false)
            let many = Array.from({ length: 8000 }, (v, i) => lib(i))
            let t0 = performance.now()
            assert.strict.deepStrictEqual(is(...many), false)
            assert.strict.deepStrictEqual(is(...many, exit(7999, 127)), true)
            let ms = performance.now() - t0
            assert.ok(ms < 2500, `${ms}ms`)
        })

        it('非root而無法提升權限: 啟動以E_INSTALL失敗, 訊息載明須為root或可免密碼使用sudo, 不再啟動', async function() {
            let { launch, calls } = mk([new Error(rawExit()), 'browser'], { platform: 'linux' })
            let { sp, calls: spawns } = fakeSpawn([{ code: 1, out: 'Switching to root user to install dependencies...\n', err: 'Password: su: Authentication failure\n' }])
            let ri = (kind, st, timeout) => runInstall(kind, st, timeout, { spawn: sp, platform: 'linux' })
            let evs = []
            await assert.rejects(launchWithInstall({ headless: true }, st0({ installDeps: true, onTrace: (e) => evs.push({ ...e }) }), launch, { platform: 'linux', runInstall: ri }), (err) => {
                assert.strict.deepStrictEqual(err.code, 'E_INSTALL')
                assert.strict.deepStrictEqual(err.message, 'system dependencies installation failed with exit code 1: root or passwordless sudo is required')
                assert.strict.deepStrictEqual(err.cause, undefined)
                return true
            })
            assert.strict.deepStrictEqual(spawns[0].args.slice(1), ['install-deps', 'chromium'])
            assert.strict.deepStrictEqual(evs, [{ type: 'install-start', kind: 'deps' }, { type: 'install-fail', kind: 'deps', exitCode: 1 }])
            assert.strict.deepStrictEqual(calls.launch.length, 1)
        })

        it('真啟動之每次嘗試(含自動安裝後之重試)皆先重讀登入守門: 安裝期間讀值變1 → 重試被拒E_LOGON_GUARD', async function() {
            let save = process.env.W_PLAYWRIGHT_LOGON_GUARD
            process.env.W_PLAYWRIGHT_LOGON_GUARD = '1'
            let reads = []
            let bad = 0
            logonState.read = async () => {
                reads.push(bad)
                return { ok: true, bad, locked: false }
            }
            let invokes = 0
            let invoke = async () => {
                invokes++
                throw errMissing()
            }
            let evs = []
            let st = st0({ onTrace: (e) => evs.push(e) })
            let real = callReal(st, 'chromium', false, invoke)
            let ri = async () => {
                bad = 1 //安裝期間發生錯誤密碼
                return { kind: 'chromium' }
            }
            try {
                await assert.rejects(launchWithInstall({ headless: false }, st, real, { runInstall: ri, platform: 'win32' }), (err) => err.code === 'E_LOGON_GUARD')
            }
            finally {
                logonState.read = null
                if (save === undefined) {
                    delete process.env.W_PLAYWRIGHT_LOGON_GUARD
                }
                else {
                    process.env.W_PLAYWRIGHT_LOGON_GUARD = save
                }
            }
            assert.strict.deepStrictEqual(reads, [0, 1])
            assert.strict.deepStrictEqual(invokes, 1)
            //此時之拒絕亦發logon-reject(與前置檢查同)
            assert.strict.deepStrictEqual(evs.map((e) => ({ ...e })), [{ type: 'logon-reject', fn: 'launchChromium', kind: 'chromium' }])
        })

        it('其他錯誤 → E_LAUNCH, 不安裝', async function() {
            let { launch, deps, calls } = mk([errOther()], { platform: 'linux' })
            await assert.rejects(launchWithInstall({ headless: true }, st0({ installDeps: true }), launch, deps), (err) => err.code === 'E_LAUNCH')
            assert.strict.deepStrictEqual(calls.install, [])
            assert.strict.deepStrictEqual(calls.launch.length, 1)
        })

    })

    describe('runInstall與ensureChromium(安裝子行程)', function() {

        it('子行程: process.execPath執行playwright-core之cli.js, windowsHide:true, --no-remove, PLAYWRIGHT_BROWSERS_PATH為載入時之瀏覽器目錄', async function() {
            let { sp, calls } = fakeSpawn([{ code: 0 }])
            let save = process.env.PLAYWRIGHT_BROWSERS_PATH
            process.env.PLAYWRIGHT_BROWSERS_PATH = 'C:\\changed-after-load'
            try {
                assert.strict.deepStrictEqual(await ensureChromiumCore({}, { spawn: sp, platform: 'win32', getManaged }), { kind: 'headless-shell' })
            }
            finally {
                if (save === undefined) {
                    delete process.env.PLAYWRIGHT_BROWSERS_PATH
                }
                else {
                    process.env.PLAYWRIGHT_BROWSERS_PATH = save
                }
            }
            assert.strict.deepStrictEqual(calls.length, 1)
            assert.strict.deepStrictEqual(calls[0].file, process.execPath)
            assert.strict.deepStrictEqual(calls[0].args, [cliPath, 'install', '--no-remove', '--only-shell', 'chromium'])
            assert.strict.deepStrictEqual(path.basename(cliPath), 'cli.js')
            assert.strict.deepStrictEqual(calls[0].opt.windowsHide, true)
            //F22: 以本模組載入時之瀏覽器目錄快照傳給子行程, 執行期改動不生效
            assert.ok(registryDirectoryAtLoad.length > 0)
            assert.strict.deepStrictEqual(calls[0].opt.env.PLAYWRIGHT_BROWSERS_PATH, registryDirectoryAtLoad)
        })

        it('安裝系統相依之子行程固定LC_ALL為C(sudo、su之訊息不隨語系翻譯, 缺權限之判定才認得), 其餘環境變數原樣保留; 瀏覽器之安裝不加; 本行程之環境不變', async function() {
            let save = process.env.LC_ALL
            try {
                for (let lcAll of [undefined, 'zh_TW.UTF-8']) {
                    if (lcAll === undefined) {
                        delete process.env.LC_ALL
                    }
                    else {
                        process.env.LC_ALL = lcAll
                    }
                    for (let kind of ['headless-shell', 'chromium']) {
                        let base = { ...process.env }
                        //changed, 與本行程之環境不同之鍵(只比鍵名, 失敗時不印出環境變數之值); PLAYWRIGHT_BROWSERS_PATH另有其案
                        let changed = (env) => Object.keys({ ...base, ...env }).filter((k) => base[k] !== env[k] && k !== 'PLAYWRIGHT_BROWSERS_PATH')
                        let { sp, calls } = fakeSpawn([{ code: 0 }, { code: 0 }])
                        await ensureChromiumCore({ kind, installDeps: true }, { spawn: sp, platform: 'linux', getManaged })
                        assert.strict.deepStrictEqual(calls.map((c) => c.args[1]), ['install', 'install-deps'])
                        assert.strict.deepStrictEqual(changed(calls[0].opt.env), [])
                        assert.strict.deepStrictEqual(changed(calls[1].opt.env), ['LC_ALL'])
                        assert.strict.deepStrictEqual(calls[1].opt.env.LC_ALL, 'C')
                        assert.strict.deepStrictEqual(calls[1].opt.env.PLAYWRIGHT_BROWSERS_PATH, registryDirectoryAtLoad)
                        assert.strict.deepStrictEqual(process.env.LC_ALL, lcAll)
                    }
                }
            }
            finally {
                if (save === undefined) {
                    delete process.env.LC_ALL
                }
                else {
                    process.env.LC_ALL = save
                }
            }
        })

        it('F22(隔離行程): 載入時之PLAYWRIGHT_BROWSERS_PATH決定安裝子行程之目錄', async function() {
            this.timeout(60000)
            let fd = path.resolve('./test/_tmp/ensureChromium-browsersPath')
            let r = await runChild('./test/tools/envProbe.mjs', [`set:PLAYWRIGHT_BROWSERS_PATH=C:\\other`], cleanEnv({ PLAYWRIGHT_BROWSERS_PATH: fd }))
            assert.ok(r.result, r.out)
            assert.strict.deepStrictEqual(r.result.registryDirectoryAtLoad, fd)
            assert.strict.deepStrictEqual(r.result.installEnvBrowsersPath, fd)
        })

        it('F22(隔離行程): PLAYWRIGHT_BROWSERS_PATH為0、相對路徑時, 安裝子行程之目錄等於Playwright實際採用之絕對目錄', async function() {
            this.timeout(60000)
            for (let v of ['0', 'test/_tmp/ensureChromium-rel']) {
                let r = await runChild('./test/tools/envProbe.mjs', ['set:PLAYWRIGHT_BROWSERS_PATH=C:\\other'], cleanEnv({ PLAYWRIGHT_BROWSERS_PATH: v }))
                assert.ok(r.result, r.out)
                assert.ok(path.isAbsolute(r.result.pwRegistryDirectory), v)
                assert.strict.deepStrictEqual(r.result.installEnvBrowsersPath, r.result.pwRegistryDirectory, v)
                if (v === '0') {
                    assert.ok(r.result.pwRegistryDirectory.endsWith('.local-browsers'))
                }
            }
        })

        it('kind:chromium → --no-shell; Linux且installDeps → 另執行install-deps; 非Linux不執行', async function() {
            let a = fakeSpawn([{ code: 0 }, { code: 0 }])
            await ensureChromiumCore({ kind: 'chromium', installDeps: true }, { spawn: a.sp, platform: 'linux', getManaged })
            assert.strict.deepStrictEqual(a.calls.map((c) => c.args.slice(1)), [['install', '--no-remove', '--no-shell', 'chromium'], ['install-deps', 'chromium']])
            assert.ok(a.calls.every((c) => c.opt.windowsHide === true))
            let b = fakeSpawn([{ code: 0 }])
            await ensureChromiumCore({ installDeps: true }, { spawn: b.sp, platform: 'win32', getManaged })
            assert.strict.deepStrictEqual(b.calls.length, 1)
        })

        it('§4: installDeps預設關(Linux亦不執行install-deps)', async function() {
            let a = fakeSpawn([{ code: 0 }])
            await ensureChromiumCore({}, { spawn: a.sp, platform: 'linux', getManaged })
            assert.strict.deepStrictEqual(a.calls.length, 1)
        })

        it('離開碼非0 → E_INSTALL(含離開碼、不附子行程輸出、無cause), 輸出只交funLog', async function() {
            let { sp } = fakeSpawn([{ code: 1, out: 'Failed to install browsers\nError: SECRET-PROXY-URL' }])
            let logs = []
            let evs = []
            await assert.rejects(ensureChromiumCore({ funLog: (l, s, d) => logs.push({ l, s, d }), onTrace: (e) => evs.push(e) }, { spawn: sp, platform: 'win32', getManaged }), (err) => {
                assert.strict.deepStrictEqual(err.code, 'E_INSTALL')
                assert.strict.deepStrictEqual(err.message, 'browser installation failed with exit code 1')
                assert.strict.deepStrictEqual(err.cause, undefined)
                return true
            })
            assert.ok(logs.some((v) => v.l === 'install-output' && String(v.d).includes('SECRET-PROXY-URL')))
            assert.ok(logs.every((v) => Object.isFrozen(v.s)))
            assert.strict.deepStrictEqual(evs.map((e) => e.type), ['install-start', 'install-fail'])
            assert.strict.deepStrictEqual({ ...evs[1] }, { type: 'install-fail', kind: 'headless-shell', exitCode: 1 })
        })

        it('安裝系統相依失敗: 訊息指明為系統相依(不稱瀏覽器); 只於輸出確為無法取得root權限時載明所需權限, 其餘指向funLog之install-output', async function() {
            //以下各原文取自Debian 12容器內之實際失敗(2026-12-25; sudo 1.9.13p3; sudo-rs為Debian 13之0.2.5, 註明新版者為Ubuntu 26.04之0.2.13與Debian sid之0.2.16)
            let perms = {
                '無sudo': 'Password: su: Authentication failure\n',
                '無sudo而su限特定群組': 'Password: su: Permission denied\n',
                '須密碼(含不在sudoers、只准他指令免密碼)': 'sudo: a terminal is required to read the password; either use the -S option to read from standard input or configure an askpass helper\nsudo: a password is required\n',
                '須密碼(只有後一句)': 'sudo: a password is required\n',
                '須密碼(只有前一句)': 'sudo: a terminal is required to read the password; either use the -S option to read from standard input or configure an askpass helper\n',
                '免驗證而不准此指令': 'Sorry, user node is not allowed to execute \'/usr/bin/sh -c apt-get update&& apt-get install -y --no-install-recommends libasound2\' as root on 9a7074a72945.\n',
                '免驗證而不在sudoers': 'node is not in the sudoers file.\n',
                //以下三者為舊版sudo(1.8)與BusyBox之su, 依其原始碼之訊息構造(未於容器實測)
                'sudo 1.8須密碼': 'sudo: no tty present and no askpass program specified\n',
                'BusyBox之su密碼不符': 'Password: su: incorrect password\n',
                'BusyBox之su無setuid': 'su: must be suid to work properly\n',
                'sudo-rs須密碼': 'sudo: Authentication failed, try again.\nsudo: Authentication failed, try again.\nsudo-rs: Maximum 3 incorrect authentication attempts\n',
                'sudo-rs須密碼(只准試1次)': 'sudo-rs: Maximum 1 incorrect authentication attempts\n',
                'sudo-rs不在sudoers、只准他指令免密碼': 'sudo-rs: I\'m sorry node. I\'m afraid I can\'t do that\n',
                'sudo-rs新版須密碼': 'sudo: A terminal is required to authenticate\n',
                'sudo-rs新版不在sudoers、只准他指令免密碼': 'sudo: I\'m sorry node. I\'m afraid I can\'t do that\n',
            }
            let others = {
                '套件庫連不到': 'E: Failed to fetch http://deb.debian.org/debian/pool/main/x/xfonts-utils/xfonts-utils_7.7%2b6_amd64.deb  Unable to connect to deb.debian.org:80:\nE: Unable to fetch some archives, maybe run apt-get update or try with --fix-missing?\n',
                'apt-get清單之鎖': 'E: Could not get lock /var/lib/apt/lists/lock. It is held by process 181 (apt-get)\nE: Unable to lock directory /var/lib/apt/lists/\n',
                'dpkg之鎖': 'E: Could not get lock /var/lib/dpkg/lock-frontend. It is held by process 263 (apt-get)\nE: Unable to acquire the dpkg frontend lock (/var/lib/dpkg/lock-frontend), is another process using it?\n',
                'dpkg失敗': 'E: Sub-process /usr/bin/dpkg returned an error code (1)\n',
                'dpkg先前被中斷': 'E: dpkg was interrupted, you must manually run \'dpkg --configure -a\' to correct the problem. \n',
                //sudo已可免密碼使用, 因其設定無法執行
                'sudo須終端機': 'sudo: sorry, you must have a tty to run sudo\n',
                'sudo無setuid': 'sudo: /usr/bin/sudo must be owned by uid 0 and have the setuid bit set\n',
                'sudo-rs無setuid': 'sudo-rs: sudo must be owned by uid 0 and have the setuid bit set\n',
                'sudo受no-new-privileges所限': 'sudo: The "no new privileges" flag is set, which prevents sudo from running as root.\nsudo: If sudo is running in a container, you may need to adjust the container configuration to disable the flag.\n',
                //權限訊息之字樣出現於行中(他程式之轉述), 不是sudo自己之訊息
                '行中含不准此指令之字樣': 'E: hook: Sorry, user node is not allowed to execute \'/usr/bin/x\' as root on h.\n',
                '行中含不在sudoers之字樣': 'E: hook: node is not in the sudoers file.\n',
                '無輸出': '',
            }
            let head = 'Installing dependencies...\nSwitching to root user to install dependencies...\n'
            let tail = 'Failed to install browser dependencies\nError: Installation process exited with code: 1\n'
            let PERM = ': root or passwordless sudo is required'
            let OTHER = ': see funLog \'install-output\' for the cause'
            let run = async (plan, code = 1) => {
                let { sp } = fakeSpawn([{ code: 0 }, { code, ...plan }])
                let logs = []
                let msg = null
                await assert.rejects(ensureChromiumCore({ installDeps: true, funLog: (l, s, d) => logs.push({ l, s, d }) }, { spawn: sp, platform: 'linux', getManaged }), (err) => {
                    assert.strict.deepStrictEqual(err.code, 'E_INSTALL')
                    assert.strict.deepStrictEqual(err.cause, undefined)
                    msg = err.message
                    return true
                })
                return { msg, logs }
            }
            for (let [list, more] of [[perms, PERM], [others, OTHER]]) {
                for (let name of Object.keys(list)) {
                    let r = await run({ out: head + tail, err: list[name] })
                    assert.strict.deepStrictEqual(r.msg, 'system dependencies installation failed with exit code 1' + more, name)
                    //訊息所指之處確有原因
                    assert.ok(r.logs.filter((v) => v.l === 'install-output' && v.s.kind === 'deps').map((v) => v.d).join('').includes(list[name]), name)
                }
            }
            //其前有警告(非正式支援之發行版; 主機名稱解析不到)者照樣認得, 而警告本身不算
            let warns = 'BEWARE: your OS is not officially supported by Playwright; installing dependencies for debian12-x64 as a fallback.\nsudo: unable to resolve host 9a7074a72945: Name or service not known\n'
            for (let [list, more] of [[perms, PERM], [others, OTHER]]) {
                for (let name of Object.keys(list)) {
                    assert.strict.deepStrictEqual((await run({ out: head + tail, err: warns + list[name] })).msg, 'system dependencies installation failed with exit code 1' + more, name)
                }
            }
            //無sudo亦無su: 由標準輸出得知
            assert.strict.deepStrictEqual((await run({ out: head + 'Failed to install browser dependencies\nError: spawn su ENOENT\n' })).msg, 'system dependencies installation failed with exit code 1' + PERM)
            //離開碼照載
            assert.strict.deepStrictEqual((await run({ err: others['dpkg失敗'] }, 100)).msg, 'system dependencies installation failed with exit code 100' + OTHER)
            //瀏覽器之安裝不經root, 訊息與輸出無關
            for (let kind of ['headless-shell', 'chromium']) {
                assert.strict.deepStrictEqual(getExitMsg(kind, 1, [perms['無sudo']]), 'browser installation failed with exit code 1')
            }
        })

        it('權限之判定: 標準輸出與標準錯誤各自累積(分段到達且交錯仍認得); 只看前段(安裝開始後之同字樣不算)', async function() {
            let run = async (feed) => {
                let { sp, cps } = fakeSpawn([{ hang: true }])
                let pr = runInstall('deps', { onTrace: null, funLog: null }, 0, { spawn: sp, platform: 'linux' }).then(() => 'OK', (err) => err.message)
                feed((k, v) => cps[0][k].emit('data', Buffer.from(v)))
                cps[0].emit('close', 1)
                return await pr
            }
            let msg = await run((emit) => {
                emit('stderr', 'Password: su: Authen')
                emit('stdout', 'Installing dependencies...\n')
                emit('stderr', 'tication failure\n')
            })
            assert.ok(msg.endsWith('root or passwordless sudo is required'), msg)
            msg = await run((emit) => {
                emit('stderr', 'W: '.padEnd(HEAD_MAX, 'x'))
                emit('stderr', '\nsudo: a password is required\n')
            })
            assert.ok(msg.endsWith('see funLog \'install-output\' for the cause'), msg)
            //單次輸出即超過前段之長度, 字樣在截斷點之後
            msg = await run((emit) => {
                emit('stderr', 'W: '.padEnd(HEAD_MAX + 100, 'x') + '\nsudo: a password is required\n')
            })
            assert.ok(msg.endsWith('see funLog \'install-output\' for the cause'), msg)
        })

        it('失敗訊息依種類: 安裝程式檔不存在者為無法啟動(不起子行程); 由訊號結束者載明訊號, 不載離開碼', async function() {
            let run = async (kind, plan, more = {}) => {
                let { sp, calls } = fakeSpawn([plan])
                let evs = []
                let errs = []
                let st = { onTrace: (e) => evs.push({ ...e }), funLog: (l, s, d) => l === 'install-error' && errs.push([{ ...s }, d.code]) }
                let msg = await runInstall(kind, st, 0, { spawn: sp, platform: 'linux', getManaged, ...more }).then(() => 'OK', (err) => {
                    assert.strict.deepStrictEqual([err.code, err.cause], ['E_INSTALL', undefined])
                    return err.message
                })
                return { msg, evs, errs, n: calls.length }
            }
            for (let [kind, head] of [['headless-shell', 'browser installation'], ['chromium', 'browser installation'], ['deps', 'system dependencies installation']]) {
                assert.strict.deepStrictEqual(await run(kind, { code: 1 }, { cliPath: path.resolve('./test/tools/not-exist-cli.js') }), {
                    msg: `${head} failed to start`,
                    evs: [{ type: 'install-start', kind }, { type: 'install-fail', kind, exitCode: -1 }],
                    errs: [[{ kind, exitCode: -1 }, 'ENOENT']],
                    n: 0,
                }, kind)
                for (let signal of ['SIGTERM', 'SIGKILL']) {
                    //其前之輸出不影響(被結束者之原因不由輸出推測)
                    assert.strict.deepStrictEqual(await run(kind, { signal, err: 'Error: read ECONNRESET\nsudo: a password is required\n' }), {
                        msg: `${head} was terminated by signal ${signal}`,
                        evs: [{ type: 'install-start', kind }, { type: 'install-fail', kind, exitCode: -1 }],
                        errs: [],
                        n: 1,
                    }, kind)
                }
            }
        })

        it('受管瀏覽器之安裝失敗: 輸出確為下載失敗者訊息載明(固定詞彙, 不回顯輸出); 寫檔失敗等其他原因不稱下載失敗', async function() {
            let PLAIN = 'browser installation failed with exit code 1'
            let DOWNLOAD = PLAIN + ': download failed (network or download source)'
            let title = 'Chrome Headless Shell 161.0.8219.4 (playwright chromium-headless-shell v1260)'
            //wrap, CLI於下載、解壓、寫檔任一失敗時皆印於標準輸出之尾段(Playwright 1.66.1)
            let wrap = (cause) => `Failed to install browsers\nError: Failed to download ${title}, caused by\nError: ${cause}\n    at ChildProcess.<anonymous> (/x/coreBundle.js:34662:32)\n`
            let code1 = wrap('Download failure, code=1')
            //refused、badTemp, 取自實際失敗(下載主機為本機不可連之埠; 暫存資料夾不存在); 其餘依Playwright 1.66.1之原始碼與Node之錯誤訊息格式構造
            let refused = 'Error: connect ECONNREFUSED 127.0.0.1:9\n    at TCPConnectWrap.afterConnect [as oncomplete] (node:net:2085:16) {\n  errno: -4078,\n  code: \'ECONNREFUSED\',\n  syscall: \'connect\',\n  address: \'127.0.0.1\',\n  port: 9\n}\n'
            let badTemp = wrap('ENOENT: no such file or directory, mkdtemp \'/no-such-temp/playwright-download-XXXXXX\'')
            let downloads = {
                '連線被拒': [code1, refused.repeat(5)],
                '主機名稱解析不到': ['', 'Error: getaddrinfo ENOTFOUND cdn.playwright.dev\n'],
                '主機名稱暫時解析不到': ['', 'Error: getaddrinfo EAI_AGAIN cdn.playwright.dev\n'],
                '連線中斷': ['', 'Error: read ECONNRESET\n'],
                '連線逾時': ['', 'Error: connect ETIMEDOUT 203.0.113.1:443\n'],
                '只有標準錯誤之連線被拒': ['', refused],
                '伺服器回錯誤狀態碼': ['', 'Error: Download failed: server returned code 404 body \'not found\'. URL: http://mirror/x.zip\n'],
                '只有標準輸出之包裝列': [code1, ''],
                '憑證': [code1, 'Error: self-signed certificate in certificate chain\n'],
            }
            let others = {
                '磁碟已滿': [code1, '[Error: ENOSPC: no space left on device, write] {\n  errno: -28,\n  code: \'ENOSPC\',\n  syscall: \'write\'\n}\n'],
                '暫存資料夾不存在': [badTemp, ''],
                '瀏覽器目錄無寫入權限': ['Failed to install browsers\nError: EACCES: permission denied, mkdir \'/ms\'\n', ''],
                '安裝目錄鎖等候逾時': ['Failed to install browsers\nError: Lock file is already being held\n', ''],
                '無輸出': ['', ''],
            }
            let run = async (kind, out, err, code = 1) => {
                let { sp } = fakeSpawn([{ code, out, err }])
                return await ensureChromiumCore({ kind }, { spawn: sp, platform: 'win32', getManaged }).then(() => 'OK', (e) => e.message)
            }
            //progress, 其前之大量輸出(下載進度), 判定只需尾段
            let progress = '|■■■■■■■■                                                        |  10% of 138.9 MiB\n'.repeat(300)
            for (let kind of ['headless-shell', 'chromium']) {
                for (let [list, msg] of [[downloads, DOWNLOAD], [others, PLAIN]]) {
                    for (let name of Object.keys(list)) {
                        let [out, err] = list[name]
                        assert.strict.deepStrictEqual(await run(kind, out, err), msg, name)
                        assert.strict.deepStrictEqual(await run(kind, progress + out, err), msg, name + '(其前有大量輸出)')
                    }
                }
            }
            assert.strict.deepStrictEqual(await run('chromium', code1, refused, 3), 'browser installation failed with exit code 3: download failed (network or download source)')
            //系統相依之安裝不經此判定(網路失敗仍指向funLog)
            assert.strict.deepStrictEqual(getExitMsg('deps', 1, [code1, refused]), 'system dependencies installation failed with exit code 1: see funLog \'install-output\' for the cause')
        })

        let fdMissing = path.resolve('./test/_tmp/ensureChromium-missing')
        after(function() {
            fs.rmSync(fdMissing, { recursive: true, force: true })
        })

        //ls, 資料夾內之全部檔案與資料夾(相對路徑, 已排序)
        let ls = (fd) => fs.readdirSync(fd, { recursive: true }).map(String).sort()

        //mkMissing, 建立瀏覽器目錄: 該種類之資料夾內有標記檔(marker為'dir'者以同名資料夾代替而刪不掉, 為'none'者無)而無執行檔, 另有其他檔案與其他瀏覽器之標記檔. 回{ m(位置), marker(標記檔路徑), install(產生安裝之作用) }
        function mkMissing(kind, markerType = 'file') {
            fs.rmSync(fdMissing, { recursive: true, force: true })
            let name = kind === 'chromium' ? 'chromium-1260' : 'chromium_headless_shell-1260'
            let marker = path.join(fdMissing, name, 'INSTALLATION_COMPLETE')
            let m = { fp: path.join(fdMissing, name, 'bin', 'chrome'), root: fdMissing, name }
            let files = ['INSTALLATION_COMPLETE', ...['chromium-1260', 'chromium_headless_shell-1260', 'chromium-1255', 'ffmpeg-1013'].map((v) => `${v}/INSTALLATION_COMPLETE`), `${name}/bin/INSTALLATION_COMPLETE`, `${name}/bin/other.dll`]
            for (let f of files) {
                fs.mkdirSync(path.dirname(path.join(fdMissing, f)), { recursive: true })
                fs.writeFileSync(path.join(fdMissing, f), '')
            }
            if (markerType !== 'file') {
                fs.unlinkSync(marker)
            }
            if (markerType === 'dir') {
                fs.mkdirSync(marker)
            }
            //同Playwright之install: 標記檔在即略過; 否則寫入執行檔(hasExe為false者模擬漏了執行檔)與標記檔
            let install = (hasExe) => () => {
                if (fs.existsSync(marker)) {
                    return
                }
                if (hasExe) {
                    fs.writeFileSync(m.fp, '')
                }
                fs.writeFileSync(marker, '')
            }
            return { m, marker, install }
        }

        //goMissing, 同一組安裝子行程替身經兩個入口之一執行; m為瀏覽器之位置, hook於每一觀察事件呼叫. 回{ r(結果或「代碼|訊息」), evs, args(各次CLI參數), launches, logs(funLog之install-error), msgs(同前, 原錯誤之訊息) }
        async function goMissing(via, kind, m, plans, hook = () => {}) {
            let { sp, calls } = fakeSpawn(plans)
            let x = { r: null, evs: [], args: null, launches: 0, logs: [], msgs: [] }
            let onTrace = (e) => {
                x.evs.push([e.type, e.kind, e.exitCode].filter((v) => v !== undefined).join(':'))
                hook(x.evs[x.evs.length - 1])
            }
            let funLog = (l, safe, err) => {
                if (l === 'install-error') {
                    x.logs.push({ safe, frozen: Object.isFrozen(safe), code: err.code })
                    x.msgs.push(err.message)
                }
            }
            let deps = {
                spawn: sp,
                platform: 'win32',
                getManaged: (k) => {
                    assert.strict.deepStrictEqual(k, kind)
                    return m
                },
            }
            let launch = async () => {
                x.launches++
                if (x.launches === 1) {
                    throw errMissing()
                }
                return 'browser'
            }
            let pr = via === 'ensure'
                ? ensureChromiumCore({ kind, onTrace, funLog }, deps)
                : launchWithInstall({ headless: kind === 'headless-shell' }, st0({ onTrace, funLog }), launch, { platform: 'win32', runInstall: (k, s, t) => runInstall(k, s, t, deps) })
            x.r = await pr.then((v) => v, (err) => {
                assert.strict.deepStrictEqual(err.cause, undefined)
                return `${err.code}|${err.message}`
            })
            x.args = calls.map((c) => c.args.slice(1))
            return x
        }

        let MISSING = 'E_INSTALL|browser installation finished but the browser executable is missing (the INSTALLATION_COMPLETE marker exists)'

        it('R-PW-INSTALL 02: 安裝以離開碼0結束而該種類之執行檔不在(標記檔在而執行檔被刪、離線複製漏檔; Playwright因標記而略過下載): 刪去標記檔再執行一次同樣之安裝, 不加--force, 其他檔案與其他瀏覽器皆不動; 執行檔已在者只裝一次(ensureChromium與autoInstall同)', async function() {
            for (let kind of ['headless-shell', 'chromium']) {
                let plain = ['install', '--no-remove', kind === 'chromium' ? '--no-shell' : '--only-shell', 'chromium']
                for (let via of ['ensure', 'launch']) {
                    let r = via === 'ensure' ? { kind } : 'browser'
                    let launches = via === 'ensure' ? 0 : 2
                    let { m, install } = mkMissing(kind)
                    let before = ls(fdMissing)
                    let plans = () => [{ code: 0, act: install(true) }, { code: 0, act: install(true) }]
                    assert.strict.deepStrictEqual(await goMissing(via, kind, m, plans()), {
                        r, launches, logs: [], msgs: [], evs: [`install-start:${kind}`, `install-fail:${kind}:0`, `install-start:${kind}`, `install-done:${kind}`], args: [plain, plain],
                    }, via)
                    assert.strict.deepStrictEqual(ls(fdMissing), [...before, path.relative(fdMissing, m.fp)].sort())
                    //執行檔已在
                    assert.strict.deepStrictEqual(await goMissing(via, kind, m, plans()), {
                        r, launches, logs: [], msgs: [], evs: [`install-start:${kind}`, `install-done:${kind}`], args: [plain],
                    }, via)
                }
            }
        })

        it('R-PW-INSTALL 02: 再裝後執行檔仍不在 → E_INSTALL與固定訊息, 不裝第三次、不再啟動; 再裝時失敗者為該次之原因; 第一次即失敗者不再裝, 標記檔不動', async function() {
            let kind = 'headless-shell'
            for (let via of ['ensure', 'launch']) {
                let launches = via === 'ensure' ? 0 : 1
                let { m, install } = mkMissing(kind)
                let a = await goMissing(via, kind, m, [{ code: 0, act: install(false) }, { code: 0, act: install(false) }, { code: 0, act: install(true) }])
                assert.strict.deepStrictEqual([a.r, a.launches, a.args.length], [MISSING, launches, 2], via)
                assert.strict.deepStrictEqual(a.evs, ['install-start:headless-shell', 'install-fail:headless-shell:0', 'install-start:headless-shell', 'install-fail:headless-shell:0'])
                let b = await goMissing(via, kind, mkMissing(kind).m, [{ code: 0 }, { code: 1, err: 'Error: read ECONNRESET\n' }, { code: 0 }])
                assert.strict.deepStrictEqual([b.r, b.launches, b.args.length], ['E_INSTALL|browser installation failed with exit code 1: download failed (network or download source)', launches, 2], via)
                assert.strict.deepStrictEqual(b.evs.slice(1), ['install-fail:headless-shell:0', 'install-start:headless-shell', 'install-fail:headless-shell:1'])
                let y = mkMissing(kind)
                let c = await goMissing(via, kind, y.m, [{ code: 1 }, { code: 0 }])
                assert.strict.deepStrictEqual([c.r, c.launches, c.args.length, fs.existsSync(y.marker)], ['E_INSTALL|browser installation failed with exit code 1', launches, 1, true], via)
            }
        })

        it('R-PW-INSTALL 05: 標記檔原本就不在(如他行程剛刪去而正在下載)者仍再執行一次安裝, 不提示; 標記檔刪不掉者(以同名資料夾代替, 得EPERM或EISDIR)原錯誤交funLog, 仍再執行一次安裝而後E_INSTALL', async function() {
            let kind = 'headless-shell'
            let a = mkMissing(kind, 'none')
            let ra = await goMissing('ensure', kind, a.m, [{ code: 0 }, { code: 0, act: a.install(true) }])
            assert.strict.deepStrictEqual([ra.r, ra.args.length, ra.logs], [{ kind }, 2, []])
            let b = mkMissing(kind, 'dir')
            let before = ls(fdMissing)
            let rb = await goMissing('ensure', kind, b.m, [{ code: 0, act: b.install(true) }, { code: 0, act: b.install(true) }])
            assert.strict.deepStrictEqual([rb.r, rb.args.length], [MISSING, 2])
            assert.strict.deepStrictEqual(rb.logs.map((v) => [v.safe, v.frozen, ['EPERM', 'EISDIR'].includes(v.code)]), [[{ kind, exitCode: 0 }, true, true]])
            assert.strict.deepStrictEqual(rb.msgs, ['the marker is a directory'])
            assert.strict.deepStrictEqual(ls(fdMissing), before)
        })

        it('R-PW-INSTALL 05: 刪除前一刻執行檔已出現(他行程於其間裝好) → 不刪標記檔、不再安裝, 視為完成', async function() {
            for (let via of ['ensure', 'launch']) {
                let kind = 'headless-shell'
                let { m, marker } = mkMissing(kind)
                //第一次安裝之結果事件(刪除之前)時, 他行程裝好
                let nTake = 0
                let renameSync = (rename, ...args) => {
                    nTake++
                    rename(...args)
                }
                let x = await withFs({ renameSync }, () => goMissing(via, kind, m, [{ code: 0 }, { code: 0 }], (ev) => ev.startsWith('install-fail') && fs.writeFileSync(m.fp, '')))
                assert.strict.deepStrictEqual([x.r, x.args.length, x.evs, nTake], [via === 'ensure' ? { kind } : 'browser', 1, ['install-start:headless-shell', 'install-fail:headless-shell:0'], 0], via)
                assert.strict.deepStrictEqual(fs.existsSync(marker), true)
            }
        })

        //withFs, 執行f期間以hooks之函數取代fs之同名函數(傳入原函數與引數), 結束後還原: 用以於兩個檔案操作之間插入他行程之動作, 或使某一操作失敗
        async function withFs(hooks, f) {
            let olds = {}
            for (let k of Object.keys(hooks)) {
                olds[k] = fs[k]
                fs[k] = (...args) => hooks[k](olds[k], ...args)
            }
            try {
                return await f()
            }
            finally {
                Object.assign(fs, olds)
            }
        }

        //fsErr, 檔案操作之錯誤
        let fsErr = (code) => Object.assign(new Error(`${code}: operation failed`), { code })

        //atRecheck, 於刪除標記檔前之重查(對執行檔之第二次查詢; 第一次為安裝結束時之核對)查得不在之後, 執行他行程之動作act
        let atRecheck = (fp, act) => {
            let n = 0
            return {
                statSync: (stat, file, ...args) => {
                    try {
                        return stat(file, ...args)
                    }
                    finally {
                        n += file === fp ? 1 : 0
                        if (file === fp && n === 2) {
                            act()
                        }
                    }
                },
            }
        }

        it('R-PW-INSTALL 05: 重查執行檔之後他行程才裝好者 → 其標記檔不刪、不覆寫, 不再安裝而成功, 不留暫存檔(標記檔原在、原不在、內容同為空; 只補回執行檔; 取走後他行程又寫入)', async function() {
            let kind = 'headless-shell'
            for (let via of ['ensure', 'launch']) {
                //名稱 → [標記檔原狀, 依位置產生檔案操作之取代函數, 結束時標記檔之內容]
                let cases = {
                    '標記檔原在': ['file', ({ m, marker }) => atRecheck(m.fp, () => {
                        fs.writeFileSync(m.fp, 'A')
                        fs.writeFileSync(marker, 'new')
                    }), 'new'],
                    '標記檔原不在': ['none', ({ m, marker }) => atRecheck(m.fp, () => {
                        fs.writeFileSync(m.fp, 'A')
                        fs.writeFileSync(marker, 'new')
                    }), 'new'],
                    '只補回執行檔': ['file', ({ m }) => atRecheck(m.fp, () => fs.writeFileSync(m.fp, 'A')), ''],
                    '取走後他行程又寫入': ['file', ({ m, marker }) => ({
                        renameSync: (rename, ...args) => {
                            rename(...args)
                            fs.writeFileSync(m.fp, 'A')
                            fs.writeFileSync(marker, 'newer')
                        },
                    }), 'newer'],
                }
                for (let name of Object.keys(cases)) {
                    let [type, mkHooks, content] = cases[name]
                    let y = mkMissing(kind, type)
                    let before = new Set([...ls(fdMissing), path.relative(fdMissing, y.m.fp), path.relative(fdMissing, y.marker)])
                    let x = await withFs(mkHooks(y), () => goMissing(via, kind, y.m, [{ code: 0 }, { code: 0, act: y.install(true) }]))
                    assert.strict.deepStrictEqual([x.r, x.args.length, x.logs, x.evs], [via === 'ensure' ? { kind } : 'browser', 1, [], ['install-start:headless-shell', 'install-fail:headless-shell:0']], `${via} ${name}`)
                    assert.strict.deepStrictEqual([fs.readFileSync(y.marker, 'utf8'), fs.readFileSync(y.m.fp, 'utf8')], [content, 'A'], `${via} ${name}`)
                    assert.strict.deepStrictEqual(ls(fdMissing), [...before].sort(), `${via} ${name}`)
                }
            }
        })

        it('R-PW-INSTALL 05: 只刪重查之前即在之那一份標記檔: 其後寫回者(時間或大小不同)即使執行檔仍不在亦放回', async function() {
            let kind = 'headless-shell'
            let t0 = new Date('2026-01-01T00:00:00Z')
            let t1 = new Date('2026-01-01T00:00:01Z')
            for (let [content, t] of [['', t1], ['new', t0]]) {
                let { m, marker, install } = mkMissing(kind)
                fs.utimesSync(marker, t0, t0)
                let before = ls(fdMissing)
                let hooks = atRecheck(m.fp, () => {
                    fs.unlinkSync(marker)
                    fs.writeFileSync(marker, content)
                    fs.utimesSync(marker, t, t)
                })
                let x = await withFs(hooks, () => goMissing('ensure', kind, m, [{ code: 0 }, { code: 0, act: install(true) }]))
                assert.strict.deepStrictEqual([x.r, x.args.length, x.logs, fs.readFileSync(marker, 'utf8')], [MISSING, 2, [], content])
                assert.strict.deepStrictEqual(ls(fdMissing), before)
            }
        })

        it('R-PW-INSTALL 05: 取走、核對、放回、刪除任一步失敗皆不拋錯, 原錯誤交funLog, 不留暫存檔: 取不走或無從核對者標記檔不動', async function() {
            let kind = 'headless-shell'
            let safe = { kind, exitCode: 0 }
            for (let code of ['EPERM', 'EBUSY']) {
                let log = [{ safe, frozen: true, code }]
                let deny = () => {
                    throw fsErr(code)
                }
                //取不走、取走後讀不到身分: 標記檔仍在, 再執行之安裝被略過. 只拒絕對取走之檔之第一次查詢(Node之rmSync內部亦經fs.lstatSync)
                let keeps = [
                    () => ({ renameSync: deny }),
                    ({ marker }) => {
                        let n = 0
                        return {
                            lstatSync: (lstat, fp, ...args) => {
                                n += fp !== marker && String(fp).startsWith(marker) ? 1 : 0
                                return n === 1 ? deny() : lstat(fp, ...args)
                            },
                        }
                    },
                ]
                for (let mkHooks of keeps) {
                    let y = mkMissing(kind)
                    let before = ls(fdMissing)
                    let x = await withFs(mkHooks(y), () => goMissing('ensure', kind, y.m, [{ code: 0 }, { code: 0, act: y.install(true) }]))
                    assert.strict.deepStrictEqual([x.r, x.args.length, x.logs], [MISSING, 2, log])
                    assert.strict.deepStrictEqual(ls(fdMissing), before)
                }
                //放不回(他行程剛裝好): 仍為完成, 只少了標記檔(下一次安裝重新下載一次)
                let y = mkMissing(kind)
                let before = ls(fdMissing)
                let hooks = atRecheck(y.m.fp, () => fs.writeFileSync(y.m.fp, 'A'))
                let x = await withFs({ ...hooks, copyFileSync: deny }, () => goMissing('ensure', kind, y.m, [{ code: 0 }, { code: 0 }]))
                assert.strict.deepStrictEqual([x.r, x.args.length, x.logs], [{ kind }, 1, log])
                assert.strict.deepStrictEqual(ls(fdMissing), [...before, path.relative(fdMissing, y.m.fp)].filter((v) => v !== path.relative(fdMissing, y.marker)).sort())
                //刪不掉取走之檔(已有上限地重試): 再執行之安裝照常
                let z = mkMissing(kind)
                let opts = []
                let w = await withFs({
                    rmSync: (rm, fp, opt) => {
                        opts.push(opt)
                        deny()
                    },
                }, () => goMissing('ensure', kind, z.m, [{ code: 0 }, { code: 0, act: z.install(true) }]))
                assert.strict.deepStrictEqual([w.r, w.args.length, w.logs, opts], [{ kind }, 2, log, [{ force: true, maxRetries: 5, retryDelay: 20 }]])
                //原標記檔已取走, 故再裝者會重新下載(Playwright下載前清空該資料夾, 取走之檔隨之消失; 真CLI之驗證見api-installBudget)
                assert.strict.deepStrictEqual(ls(path.dirname(z.marker)).filter((v) => v.startsWith('INSTALLATION_COMPLETE')).map((v) => v.replace(/-\d+$/, '')), ['INSTALLATION_COMPLETE', `INSTALLATION_COMPLETE.${process.pid}`])
            }
        })

        it('R-PW-INSTALL 05: 取走之暫存檔與標記檔同在瀏覽器資料夾內、每次名稱不同; 其後他行程開始下載而清空資料夾者, 不拋錯、不提示, 仍再執行一次安裝', async function() {
            let kind = 'headless-shell'
            let takens = []
            for (let i = 0; i < 2; i++) {
                let { m, marker } = mkMissing(kind)
                let x = await withFs({
                    renameSync: (rename, from, to) => {
                        rename(from, to)
                        assert.strict.deepStrictEqual(from, marker)
                        takens.push(path.relative(path.dirname(marker), to))
                        fs.rmSync(path.dirname(marker), { recursive: true })
                    },
                }, () => goMissing('ensure', kind, m, [{ code: 0 }, {
                    code: 0,
                    act: () => {
                        fs.mkdirSync(path.dirname(m.fp), { recursive: true })
                        fs.writeFileSync(m.fp, '')
                    },
                }]))
                assert.strict.deepStrictEqual([x.r, x.args.length, x.logs], [{ kind }, 2, []])
            }
            assert.strict.deepStrictEqual(takens.map((v) => v.replace(/-\d+$/, '')), [1, 2].map(() => `INSTALLATION_COMPLETE.${process.pid}`))
            assert.strict.deepStrictEqual(new Set(takens).size, 2)
        })

        it('R-PW-INSTALL 05: 由執行檔路徑推得之瀏覽器資料夾不在瀏覽器目錄之下, 或名稱與種類、修訂號不符 → 任何檔皆不刪, 不再安裝, 以原訊息E_INSTALL', async function() {
            let kind = 'headless-shell'
            let name = 'chromium_headless_shell-1260'
            let p = (...v) => path.join(fdMissing, ...v)
            let bads = {
                他目錄: { root: p('chromium-1260'), fp: p(name, 'bin', 'chrome') },
                瀏覽器目錄之上層: { root: p('sub', 'browsers'), fp: p(name, 'bin', 'chrome') },
                他修訂號: { fp: p('chromium_headless_shell-1255', 'bin', 'chrome') },
                他種類: { fp: p('chromium-1260', 'bin', 'chrome') },
                名稱只為開頭相同: { fp: p(name + '0', 'bin', 'chrome') },
                多一層: { fp: p('sub', name, 'bin', 'chrome') },
                以上層符號離開: { fp: [fdMissing, name, '..', 'chromium-1260', 'bin', 'chrome'].join(path.sep) },
                無瀏覽器資料夾: { fp: p('chrome') },
                執行檔即資料夾名: { fp: p(name, '.') + '-none', name: name + '-none' },
                瀏覽器目錄取不到: { root: '' },
                瀏覽器目錄為相對路徑: { root: path.relative(process.cwd(), fdMissing) },
                名稱取不到: { name: '' },
            }
            for (let [label, bad] of Object.entries(bads)) {
                let { m, install } = mkMissing(kind)
                let before = ls(fdMissing)
                let x = await goMissing('ensure', kind, { ...m, ...bad }, [{ code: 0 }, { code: 0, act: install(true) }])
                assert.strict.deepStrictEqual([x.r, x.args.length, x.logs], [MISSING, 1, []], label)
                assert.strict.deepStrictEqual(ls(fdMissing), before, label)
                assert.strict.deepStrictEqual(getMarkerPath({ ...m, ...bad }), '', label)
            }
            //對照: 相符者
            let { m, marker } = mkMissing(kind)
            assert.strict.deepStrictEqual(getMarkerPath(m), marker)
        })

        it('系統相依之安裝不核對執行檔(不因瀏覽器執行檔不在而再裝)', async function() {
            let { sp, calls } = fakeSpawn([{ code: 0 }])
            let { m } = mkMissing('headless-shell')
            assert.strict.deepStrictEqual(await runInstall('deps', { onTrace: null, funLog: null }, 0, { spawn: sp, platform: 'linux', getManaged: () => m }), { kind: 'deps' })
            assert.strict.deepStrictEqual(calls.length, 1)
        })

        it('判定所用之執行檔路徑等於Playwright於啟動時所找者, 標記檔之路徑為該種類與修訂號之資料夾內者(依種類; 隔離行程, 空的瀏覽器目錄, 不啟動瀏覽器)', async function() {
            this.timeout(60000)
            let fd = path.resolve('./test/_tmp/ensureChromium-managedPath')
            let x = await runChild('./test/tools/managedPathProbe.mjs', [], cleanEnv({ PLAYWRIGHT_BROWSERS_PATH: fd }))
            assert.ok(x.result, x.out)
            let { browsers } = JSON.parse(fs.readFileSync(path.join(path.dirname(cliPath), 'browsers.json'), 'utf8'))
            let rev = (name) => browsers.find((v) => v.name === name).revision
            let dirs = { 'headless-shell': `chromium_headless_shell-${rev('chromium-headless-shell')}`, 'chromium': `chromium-${rev('chromium')}` }
            for (let kind of ['headless-shell', 'chromium']) {
                let { path: fp, launch, installed, marker } = x.result[kind]
                assert.ok(fp.startsWith(fd + path.sep), x.out)
                assert.strict.deepStrictEqual(launch, fp, kind)
                assert.strict.deepStrictEqual(installed, false, kind)
                //標記檔: 瀏覽器資料夾名取自Playwright之browsers.json
                assert.strict.deepStrictEqual(marker, path.join(fd, dirs[kind], 'INSTALLATION_COMPLETE'), kind)
            }
            assert.notStrictEqual(x.result['headless-shell'].path, x.result.chromium.path)
        })

        it('子行程無法啟動(error事件) → E_INSTALL', async function() {
            let { sp } = fakeSpawn([{ error: true }])
            await assert.rejects(ensureChromiumCore({}, { spawn: sp, platform: 'win32', getManaged }), (err) => err.code === 'E_INSTALL' && err.message === 'browser installation failed to start')
        })

        it('onTrace: install-start、install-done(凍結); 回調拋錯與rejection不影響安裝', async function() {
            let evs = []
            let a = fakeSpawn([{ code: 0 }])
            await ensureChromiumCore({ onTrace: (e) => evs.push(e) }, { spawn: a.sp, platform: 'win32', getManaged })
            assert.strict.deepStrictEqual(evs.map((e) => ({ ...e })), [{ type: 'install-start', kind: 'headless-shell' }, { type: 'install-done', kind: 'headless-shell' }])
            assert.ok(evs.every((e) => Object.isFrozen(e)))
            let b = fakeSpawn([{ code: 0 }])
            assert.strict.deepStrictEqual(await ensureChromiumCore({
                onTrace: () => {
                    throw new Error('x')
                }
            }, { spawn: b.sp, platform: 'win32', getManaged }), { kind: 'headless-shell' })
            let c = fakeSpawn([{ code: 0 }])
            assert.strict.deepStrictEqual(await ensureChromiumCore({
                onTrace: async () => {
                    throw new Error('y')
                }
            }, { spawn: c.sp, platform: 'win32', getManaged }), { kind: 'headless-shell' })
        })

        it('onTrace: 每次開始下載一個項目發一件install-download(名稱與修訂號, 不含網址; 重試各一件), 與輸出如何分段到達、有無終端機色碼無關', async function() {
            let esc = String.fromCharCode(27)
            let from = (url) => `${esc}[2m from ${url}${esc}[22m\n`
            let shell = 'Downloading Chrome Headless Shell 161.0.8219.4 (playwright chromium-headless-shell v1260)'
            let ff = 'Downloading FFmpeg (playwright ffmpeg v1011)'
            let out = [
                shell + from('https://user:secret@mirror.example.com/a.zip'),
                '|■■■■■■■■                                                                        |  10% of 100 MiB\n',
                shell + ' from https://mirror.example.com/b.zip\n',
                'Chrome Headless Shell 161.0.8219.4 (playwright chromium-headless-shell v1260) downloaded to C:\\x\\chromium_headless_shell-1260\n',
                //非列首、缺名稱或修訂號者不算
                `note: ${ff}${from('https://x')}`,
                'Downloading something else from https://x\n',
                'Downloading A (playwright a) from https://x\n',
                ff + from('https://x'),
            ].join('')
            let exp = [
                { type: 'install-start', kind: 'headless-shell' },
                { type: 'install-download', kind: 'headless-shell', name: 'chromium-headless-shell', revision: '1260' },
                { type: 'install-download', kind: 'headless-shell', name: 'chromium-headless-shell', revision: '1260' },
                { type: 'install-download', kind: 'headless-shell', name: 'ffmpeg', revision: '1011' },
                { type: 'install-done', kind: 'headless-shell' },
            ]
            for (let size of [1, 7, 90, 4000, out.length]) {
                let evs = []
                let { sp, cps } = fakeSpawn([{ hang: true }])
                let p = ensureChromiumCore({ onTrace: (e) => evs.push(e) }, { spawn: sp, platform: 'win32', getManaged })
                await until(() => cps.length === 1)
                //標準錯誤之同字樣不算
                cps[0].stderr.emit('data', Buffer.from(shell + '\n'))
                for (let i = 0; i < out.length; i += size) {
                    cps[0].stdout.emit('data', out.slice(i, i + size))
                }
                cps[0].emit('close', 0, null)
                await p
                assert.strict.deepStrictEqual(evs.map((e) => ({ ...e })), exp, String(size))
                assert.ok(evs.every((e) => Object.isFrozen(e)))
            }
        })

        it('install-download: 尚未換行之輸出只留前段(長度有上限), 超過者該列不計, 其後之列照常', async function() {
            let evs = []
            let { sp, cps } = fakeSpawn([{ hang: true }])
            let p = ensureChromiumCore({ onTrace: (e) => evs.push(e) }, { spawn: sp, platform: 'win32', getManaged })
            await until(() => cps.length === 1)
            cps[0].stdout.emit('data', `Downloading ${'x'.repeat(HEAD_MAX)} (playwright a v1) from https://x`)
            cps[0].stdout.emit('data', '\nDownloading B (playwright b v2) from https://x\n')
            cps[0].emit('close', 0, null)
            await p
            assert.strict.deepStrictEqual(evs.filter((e) => e.type === 'install-download').map((e) => [e.name, e.revision]), [['b', '2']])
        })

        it('install-download所依之輸出格式與Playwright一致(升版後改變者轉紅): 以其自己之標題函數產生各受管項目之列, 皆得該項目之名稱與修訂號', async function() {
            let src = fs.readFileSync(path.join(path.dirname(cliPath), 'lib', 'coreBundle.js'), 'utf8')
            assert.ok(/`Downloading \$\{title\}` \+ [\w.]+\(` from \$\{\w+\}`\)/.test(src), '抽不到「Downloading <標題> from <網址>」之輸出')
            let reg = core.registry.registry
            let items = reg.executables().filter((e) => ['chromium', 'chromium-headless-shell', 'ffmpeg', 'winldd'].includes(e.name))
            assert.strict.deepStrictEqual(items.length, 4)
            let out = items.map((e) => `Downloading ${reg.calculateDownloadTitle(e)} from https://x\n`).join('')
            let evs = []
            let { sp } = fakeSpawn([{ code: 0, out }])
            await ensureChromiumCore({ onTrace: (e) => evs.push(e) }, { spawn: sp, platform: 'win32', getManaged })
            assert.strict.deepStrictEqual(evs.filter((e) => e.type === 'install-download').map((e) => [e.name, e.revision]), items.map((e) => [e.name, String(e.revision)]))
        })

        it('觀察回調之耗時超過時限者, 以先處理到者為準: 子行程之結束先處理到 → 成功; 未結束、時限先處理到(子行程於其後才結束) → 逾時之E_INSTALL, 不改報成功(兩入口、系統相依皆同)', async function() {
            let cell = new Int32Array(new SharedArrayBuffer(4))
            let out = 'Downloading A (playwright a v1) from https://x\n'
            let ways = {
                ensure: (onTrace, deps) => ensureChromiumCore({ timeout: 10, onTrace }, deps),
                launch: (onTrace, deps) => {
                    let n = 0
                    let launch = async () => {
                        n++
                        if (n === 1) {
                            throw errMissing()
                        }
                        return 'browser'
                    }
                    return launchWithInstall({ headless: true }, st0({ installTimeout: 10, onTrace }), launch, { platform: 'win32', runInstall: (k, s, t) => runInstall(k, s, t, deps) })
                },
                deps: (onTrace, deps) => runInstall('deps', { onTrace, funLog: null }, 10, deps),
            }
            for (let way of Object.keys(ways)) {
                for (let when of ['先結束', '未結束', '後結束']) {
                    let { sp, cps } = fakeSpawn([{ out, code: 0, hang: when !== '先結束' }])
                    let spawn = (file, ...args) => {
                        let cp = sp(file, ...args)
                        if (when === '後結束' && file.toLowerCase().includes('taskkill')) {
                            //時限已處理而正在結束子行程樹時, 子行程之結束才到達
                            cps[0].emit('close', 0, null)
                        }
                        return cp
                    }
                    let evs = []
                    let onTrace = (e) => {
                        evs.push(e.type)
                        if (e.type === 'install-download') {
                            Atomics.wait(cell, 0, 0, 40)
                        }
                    }
                    let r = await ways[way](onTrace, { spawn, platform: 'win32', getManaged }).then(() => 'OK', (err) => `${err.code}|${err.message}`)
                    let head = way === 'deps' ? 'system dependencies installation' : 'browser installation'
                    let exp = when === '先結束' ? ['OK', 'install-done'] : [`E_INSTALL|${head} timed out`, 'install-fail']
                    assert.strict.deepStrictEqual([r, evs], [exp[0], ['install-start', 'install-download', exp[1]]], `${way} ${when}`)
                }
            }
        })

        it('逾時(數字字串轉值後使用, K4): 以taskkill /T /F結束子行程樹(windowsHide)並E_INSTALL', async function() {
            let { sp, calls, cps } = fakeSpawn([{ hang: true }])
            let evs = []
            await assert.rejects(ensureChromiumCore({ timeout: ' 30 ', onTrace: (e) => evs.push(e) }, { spawn: sp, platform: 'win32', getManaged }), (err) => err.code === 'E_INSTALL' && err.message === 'browser installation timed out')
            let tk = calls.find((c) => c.file && (c.file.toLowerCase().endsWith('taskkill.exe') || c.file === 'taskkill'))
            assert.ok(tk, JSON.stringify(calls))
            assert.strict.deepStrictEqual(tk.args, ['/pid', '4321', '/T', '/F'])
            assert.strict.deepStrictEqual(tk.opt.windowsHide, true)
            assert.strict.deepStrictEqual(evs.map((e) => e.type), ['install-start', 'install-fail'])
            //reject於taskkill結束之後(子行程樹已結束才回報)
            assert.ok(calls.some((c) => c.taskkillClosed === true))
            //Windows不以detached起(否則另開主控台)
            assert.strict.deepStrictEqual(calls[0].opt.detached, false)
            //輸出管線已關閉並unref(呼叫端行程可結束)
            assert.strict.deepStrictEqual(cps[0].released, ['stdout', 'stderr', 'unref'])
        })

        it('逾時(非Windows): 子行程以detached起(行程群組之首), 逾時以process.kill(-pid, SIGKILL)結束整個群組; 訊息依種類分辨瀏覽器與系統相依', async function() {
            for (let [kind, msg] of [['deps', 'system dependencies installation timed out'], ['headless-shell', 'browser installation timed out'], ['chromium', 'browser installation timed out']]) {
                let { sp, calls, cps } = fakeSpawn([{ hang: true }])
                let kills = []
                let kill = (pid, sig) => kills.push([pid, sig])
                await assert.rejects(runInstall(kind, { onTrace: null, funLog: null }, 20, { spawn: sp, platform: 'linux', kill }), (err) => {
                    assert.strict.deepStrictEqual([err.code, err.message], ['E_INSTALL', msg], kind)
                    return true
                })
                assert.strict.deepStrictEqual(calls[0].opt.detached, true)
                assert.strict.deepStrictEqual(kills, [[-4321, 'SIGKILL']])
                assert.strict.deepStrictEqual(cps[0].released, ['stdout', 'stderr', 'unref'])
            }
        })

        it('逾時(Windows)而taskkill於等待上限內未結束: 到上限即reject, 並對該taskkill行程unref(不使呼叫端行程等它); 於上限內結束者不需', async function() {
            mock.timers.enable({ apis: ['setTimeout'] })
            try {
                let go = (o) => {
                    let x = { r: null, ...fakeSpawn([{ hang: true }], o) }
                    runInstall('headless-shell', { onTrace: null, funLog: null }, 100, { spawn: x.sp, platform: 'win32', getManaged }).then(() => {
                        x.r = 'OK'
                    }, (err) => {
                        x.r = err.message
                    })
                    return x
                }
                let a = go({ taskkillHang: true })
                mock.timers.tick(100)
                await flush()
                assert.strict.deepStrictEqual(a.tks.length, 1)
                mock.timers.tick(KILL_WAIT_MAX - 1)
                await flush()
                assert.strict.deepStrictEqual([a.r, a.tks[0].released], [null, []])
                mock.timers.tick(1)
                await flush()
                assert.strict.deepStrictEqual(a.r, 'browser installation timed out')
                assert.ok(a.tks[0].released.includes('unref'), JSON.stringify(a.tks[0].released))
                assert.strict.deepStrictEqual(a.cps[0].released, ['stdout', 'stderr', 'unref'])
                let b = go({})
                mock.timers.tick(100)
                await flush()
                mock.timers.tick(KILL_WAIT_MAX)
                await flush()
                assert.strict.deepStrictEqual([b.r, b.tks[0].released], ['browser installation timed out', []])
            }
            finally {
                mock.timers.reset()
            }
        })

        it('逾時(Windows)而taskkill與安裝子行程皆未結束: 呼叫端行程仍可結束(真子行程)', async function() {
            this.timeout(120000)
            let x = await runChild('./test/tools/runInstallTimeout.mjs', ['300', 'taskkill'], cleanEnv(), 60000)
            assert.ok(x.result, x.out)
            for (let pid of [x.result.pid, x.result.tkPid]) {
                try {
                    process.kill(pid, 'SIGKILL')
                }
                catch (err) {} //Windows下已隨呼叫端結束
            }
            assert.strict.deepStrictEqual([x.result.code, x.result.message], ['E_INSTALL', 'system dependencies installation timed out'])
            assert.strict.deepStrictEqual([x.timedOut, x.code], [false, 0], '呼叫端行程須自然結束')
            assert.strict.deepStrictEqual(x.result.alive, [true, true], '前提: reject時兩者仍在執行')
        })

        it('逾時而安裝子行程結束不了(一般使用者經sudo安裝者, 仍在執行且持有輸出管線): 呼叫端行程仍可結束(真子行程)', async function() {
            this.timeout(120000)
            let x = await runChild('./test/tools/runInstallTimeout.mjs', ['300'], cleanEnv(), 60000)
            assert.ok(x.result, x.out)
            let alive = true
            try {
                process.kill(x.result.pid, 0)
            }
            catch (err) {
                alive = false
            }
            if (alive) {
                process.kill(x.result.pid, 'SIGKILL')
            }
            assert.strict.deepStrictEqual([x.result.code, x.result.message], ['E_INSTALL', 'system dependencies installation timed out'])
            assert.strict.deepStrictEqual([x.timedOut, x.code], [false, 0], '呼叫端行程須自然結束')
            assert.strict.deepStrictEqual(alive, true, '前提: 呼叫端結束時安裝子行程仍在執行')
        })

        it('安裝結束(成功、失敗、無法啟動)後不留等候者之計時器, 含同時與其後加入者: 呼叫端行程隨即結束, 不等到時限(真子行程)', async function() {
            this.timeout(180000)
            let x = await runChild('./test/tools/runInstallSettled.mjs', [], cleanEnv(), 120000)
            assert.ok(x.result, x.out)
            let three = (v) => [v, v, v]
            //during為前提(安裝進行中確有計時器, 每一等候者一個), after須為0
            assert.strict.deepStrictEqual(x.result, [
                { name: 'deps:success', during: 3, after: 0, evs: ['install-start', 'install-join', 'install-join', ...three('install-done')], rs: three('OK') },
                { name: 'deps:fail', during: 3, after: 0, evs: ['install-start', 'install-join', 'install-join', ...three('install-fail')], rs: three('system dependencies installation failed with exit code 3: see funLog \'install-output\' for the cause') },
                { name: 'headless-shell:success', during: 1, after: 0, evs: ['install-start', 'install-done'], rs: ['OK'] },
                { name: 'headless-shell:fail', during: 1, after: 0, evs: ['install-start', 'install-fail'], rs: ['browser installation failed with exit code 3'] },
                { name: 'deps:start-fail', during: 2, after: 0, evs: ['install-start', 'install-join', 'install-fail', 'install-fail'], rs: ['system dependencies installation failed to start', 'system dependencies installation failed to start'] },
            ])
            assert.strict.deepStrictEqual([x.timedOut, x.code], [false, 0], '呼叫端行程須自然結束')
        })

        it('逾時(非Windows)且群組結束失敗時退而結束子行程本身', async function() {
            let { sp, calls } = fakeSpawn([{ hang: true }])
            let kill = () => {
                throw new Error('ESRCH')
            }
            await assert.rejects(runInstall('headless-shell', { onTrace: null, funLog: null }, 20, { spawn: sp, platform: 'linux', kill }), (err) => err.code === 'E_INSTALL')
            assert.ok(calls.some((c) => c.kill === 'SIGKILL'))
        })

    })

    describe('系統相依之安裝於同一執行緒內共用一次(R-PW-DEPS 06、07)', function() {

        afterEach(function() {
            mock.timers.reset()
        })

        //go, 一個啟動: 第一次敗於缺動態函式庫, 其後成功; 安裝以sp起子行程. evs為事件(type:kind[:exitCode]), out為funLog收到之安裝輸出, r為結果(未結束為null)
        function go(sp, installTimeout = INSTALL_BUDGET_MS, kill = () => {}) {
            let x = { evs: [], out: '', errs: 0, launches: 0, r: null }
            let st = st0({
                installDeps: true,
                installTimeout,
                onTrace: (e) => {
                    assert.ok(Object.isFrozen(e))
                    x.evs.push([e.type, e.kind, e.exitCode].filter((v) => v !== undefined).join(':'))
                },
                funLog: (l, s, d) => {
                    if (l === 'install-output') {
                        x.out += d
                    }
                    if (l === 'install-error') {
                        x.errs++
                    }
                },
            })
            let launch = async () => {
                x.launches++
                if (x.launches === 1) {
                    throw new Error(rawExit())
                }
                return 'browser'
            }
            let ri = (kind, s, timeout) => runInstall(kind, s, timeout, { spawn: sp, platform: 'linux', kill })
            x.pr = launchWithInstall({ headless: true }, st, launch, { platform: 'linux', now: () => 0, runInstall: ri }).then((v) => {
                x.r = v
            }, (err) => {
                x.r = `${err.code}|${err.message}`
            })
            return x
        }

        it('同時或錯開之啟動共用一次進行中之安裝: 只起一個子行程, 完成後各自再啟動一次而皆成功; ensureChromium亦共用', async function() {
            let { sp, calls, cps } = fakeSpawn([{ hang: true }, { code: 0 }])
            let a = go(sp)
            let b = go(sp)
            await until(() => a.evs.length > 0 && b.evs.length > 0)
            await flush()
            assert.strict.deepStrictEqual([a.evs, b.evs, calls.length], [['install-start:deps'], ['install-join:deps'], 1])
            //安裝進行中(已有輸出)才到之啟動與ensureChromium(後者先裝瀏覽器, 為第二個子行程)
            cps[0].stdout.emit('data', Buffer.from('Get:1 '))
            let c = go(sp)
            let evs = []
            let d = ensureChromiumCore({ installDeps: true, onTrace: (e) => evs.push(e.type + ':' + e.kind) }, { spawn: sp, platform: 'linux', getManaged })
            await until(() => c.evs.length > 0 && evs.length > 2)
            await flush()
            assert.strict.deepStrictEqual([c.evs, evs[2], calls.map((v) => v.args[1])], [['install-join:deps'], 'install-join:deps', ['install-deps', 'install']])
            cps[0].stdout.emit('data', Buffer.from('Setting up'))
            await flush()
            assert.strict.deepStrictEqual([a.r, b.r, c.r], [null, null, null], '安裝未完成前不得再啟動')
            assert.strict.deepStrictEqual([a.launches, b.launches, c.launches], [1, 1, 1])
            cps[0].emit('close', 0)
            await Promise.all([a.pr, b.pr, c.pr])
            assert.strict.deepStrictEqual(await d, { kind: 'headless-shell' })
            assert.strict.deepStrictEqual([a.r, b.r, c.r], ['browser', 'browser', 'browser'])
            assert.strict.deepStrictEqual([a.launches, b.launches, c.launches], [2, 2, 2])
            assert.strict.deepStrictEqual(calls.length, 2)
            assert.strict.deepStrictEqual(a.evs, ['install-start:deps', 'install-done:deps'])
            assert.strict.deepStrictEqual(b.evs, ['install-join:deps', 'install-done:deps'])
            assert.strict.deepStrictEqual(c.evs, ['install-join:deps', 'install-done:deps'])
            assert.strict.deepStrictEqual(evs, ['install-start:headless-shell', 'install-done:headless-shell', 'install-join:deps', 'install-done:deps'])
            //輸出交每一等候者, 後到者自加入起收
            assert.strict.deepStrictEqual([a.out, b.out, c.out], ['Get:1 Setting up', 'Get:1 Setting up', 'Setting up'])
        })

        it('共用之安裝失敗: 各得同一結果而不再啟動; 其後之新呼叫另起新的一次', async function() {
            let { sp, calls, cps } = fakeSpawn([{ hang: true }, { hang: true }, { error: true }, { hang: true }])
            let a = go(sp)
            let b = go(sp)
            await until(() => b.evs.length > 0)
            await flush()
            assert.strict.deepStrictEqual([b.evs, calls.length], [['install-join:deps'], 1])
            cps[0].stderr.emit('data', Buffer.from('E: Sub-process /usr/bin/dpkg returned an error code (1)\n'))
            cps[0].emit('close', 1)
            await Promise.all([a.pr, b.pr])
            let msg = 'E_INSTALL|system dependencies installation failed with exit code 1: see funLog \'install-output\' for the cause'
            assert.strict.deepStrictEqual([a.r, b.r], [msg, msg])
            assert.strict.deepStrictEqual([a.launches, b.launches], [1, 1])
            assert.strict.deepStrictEqual([a.evs[1], b.evs[1]], ['install-fail:deps:1', 'install-fail:deps:1'])
            //失敗後
            let c = go(sp)
            await until(() => c.evs.length > 0)
            assert.strict.deepStrictEqual([c.evs[0], calls.length], ['install-start:deps', 2])
            cps[1].emit('close', 0)
            await c.pr
            assert.strict.deepStrictEqual(c.r, 'browser')
            //成功後; 子行程無法啟動亦各得同一結果
            let d = go(sp)
            let e = go(sp)
            await Promise.all([d.pr, e.pr])
            assert.strict.deepStrictEqual([d.evs[0], e.evs[0], calls.length], ['install-start:deps', 'install-join:deps', 3])
            assert.strict.deepStrictEqual([d.r, e.r], ['E_INSTALL|system dependencies installation failed to start', 'E_INSTALL|system dependencies installation failed to start'])
            assert.strict.deepStrictEqual([d.errs, e.errs], [1, 1])
            let f = go(sp)
            await until(() => f.evs.length > 0)
            assert.strict.deepStrictEqual([f.evs[0], calls.length], ['install-start:deps', 4])
            cps[3].emit('close', 0)
            await f.pr
        })

        it('時限各自計算: 先逾時者(不論先到或後到)只有自己失敗, 安裝續行; 最後一個等候者逾時才結束子行程樹, 其後之新呼叫另起新的一次', async function() {
            let TIMEOUT = 'E_INSTALL|system dependencies installation timed out'
            mock.timers.enable({ apis: ['setTimeout'] })
            for (let [ta, tb] of [[60000, 5000], [5000, 60000], [0, 5000]]) {
                let kills = []
                let kill = (pid, sig) => kills.push([pid, sig])
                let { sp, calls, cps } = fakeSpawn([{ hang: true }])
                let a = go(sp, ta, kill)
                await until(() => a.evs.length > 0)
                let b = go(sp, tb, kill)
                await until(() => b.evs.length > 0)
                assert.strict.deepStrictEqual([b.evs, calls.length], [['install-join:deps'], 1])
                let [first, last] = tb === 5000 ? [b, a] : [a, b]
                mock.timers.tick(4999)
                await flush()
                assert.strict.deepStrictEqual([a.r, b.r], [null, null])
                mock.timers.tick(1)
                await flush()
                assert.strict.deepStrictEqual([first.r, last.r], [TIMEOUT, null])
                assert.strict.deepStrictEqual(first.evs[1], 'install-fail:deps:-1')
                assert.strict.deepStrictEqual([kills, cps[0].released], [[], []], '仍有等候者時不得結束子行程')
                cps[0].emit('close', 0)
                await last.pr
                assert.strict.deepStrictEqual([last.r, calls.length], ['browser', 1])
                //已離開者不因完成而再有事件
                assert.strict.deepStrictEqual(first.evs.length, 2)
            }
            //皆逾時
            let kills = []
            let kill = (pid, sig) => kills.push([pid, sig])
            let { sp, calls, cps } = fakeSpawn([{ hang: true }, { hang: true }])
            let a = go(sp, 5000, kill)
            await until(() => a.evs.length > 0)
            let b = go(sp, 60000, kill)
            await until(() => b.evs.length > 0)
            mock.timers.tick(60000)
            await flush()
            assert.strict.deepStrictEqual([a.r, b.r], [TIMEOUT, TIMEOUT])
            assert.strict.deepStrictEqual(kills, [[-4321, 'SIGKILL']])
            assert.strict.deepStrictEqual(cps[0].released, ['stdout', 'stderr', 'unref'])
            let c = go(sp)
            await until(() => c.evs.length > 0)
            assert.strict.deepStrictEqual([c.evs[0], calls.length], ['install-start:deps', 2])
            //已放棄之子行程其後才結束者, 不影響新的一次
            cps[0].emit('close', 1)
            await flush()
            assert.strict.deepStrictEqual(c.r, null)
            let d = go(sp)
            await until(() => d.evs.length > 0)
            assert.strict.deepStrictEqual([d.evs[0], calls.length], ['install-join:deps', 2])
            cps[1].emit('close', 0)
            await Promise.all([c.pr, d.pr])
            assert.strict.deepStrictEqual([c.r, d.r], ['browser', 'browser'])
        })

        it('時限自呼叫(加入)時起算: install-join、install-start之回調所花時間計入自己之時限, 不影響先到者', async function() {
            mock.timers.enable({ apis: ['setTimeout'] })
            let go2 = (sp, type, cost, timeout) => {
                let x = { r: null }
                x.pr = runInstall('deps', { funLog: null, onTrace: (e) => e.type === type && mock.timers.tick(cost) }, timeout, { spawn: sp, platform: 'linux', kill: () => {} }).then(() => {
                    x.r = 'OK'
                }, (err) => {
                    x.r = err.message
                })
                return x
            }
            let { sp, calls, cps } = fakeSpawn([{ hang: true }, { hang: true }])
            //後到者之回調耗盡其時限: 只有它逾時
            let a = go2(sp, '', 0, 0)
            let b = go2(sp, 'install-join', 100, 100)
            await flush()
            assert.strict.deepStrictEqual([a.r, b.r, calls.length], [null, 'system dependencies installation timed out', 1])
            assert.strict.deepStrictEqual(cps[0].released, [])
            cps[0].emit('close', 0)
            await a.pr
            assert.strict.deepStrictEqual(a.r, 'OK')
            //先到者之回調耗60毫秒: 其後40毫秒即到時限
            let c = go2(sp, 'install-start', 60, 100)
            mock.timers.tick(39)
            await flush()
            assert.strict.deepStrictEqual(c.r, null)
            mock.timers.tick(1)
            await flush()
            assert.strict.deepStrictEqual(c.r, 'system dependencies installation timed out')
        })

        it('於install-start之回調內再要求安裝者亦共用(登記先於回調)', async function() {
            let { sp, calls, cps } = fakeSpawn([{ hang: true }])
            let inner = null
            let st = {
                funLog: null,
                onTrace: () => {
                    if (inner === null) {
                        inner = runInstall('deps', { onTrace: null, funLog: null }, 0, { spawn: sp, platform: 'linux' })
                    }
                },
            }
            let outer = runInstall('deps', st, 0, { spawn: sp, platform: 'linux' })
            assert.strict.deepStrictEqual(calls.length, 1)
            cps[0].emit('close', 0)
            assert.strict.deepStrictEqual(await Promise.all([outer, inner]), [{ kind: 'deps' }, { kind: 'deps' }])
        })

        it('受管瀏覽器之安裝不共用(由Playwright之安裝目錄鎖協調)', async function() {
            let { sp, calls } = fakeSpawn([{ code: 0 }, { code: 0 }])
            await Promise.all([ensureChromiumCore({}, { spawn: sp, platform: 'linux', getManaged }), ensureChromiumCore({}, { spawn: sp, platform: 'linux', getManaged })])
            assert.strict.deepStrictEqual(calls.length, 2)
        })

    })

})
