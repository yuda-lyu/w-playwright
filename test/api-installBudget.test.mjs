import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { createRequire } from 'module'
import { getManagedPath, registryDirectoryAtLoad } from '../src/_pw.mjs'
import core from 'playwright-core/lib/coreBundle'
import { runChild, cleanEnv } from './tools/runChild.mjs'
import { zipHost } from './tools/zipHost.mjs'


//api-installBudget: autoInstall與ensureChromium之整體上限(R-PW-BUDGET)於真實安裝子行程之驗證——不下載
//做法: 以子行程(test/tools/runInstallBudget.mjs)各自指向一個空的PLAYWRIGHT_BROWSERS_PATH, 並預先在其內放Playwright之安裝目錄鎖(__dirlock)模擬「他方正在安裝」:
//  - 鎖之修改時間設在一小時後(未過期, 於Playwright視為持有中): 真安裝子行程停在等鎖(此即「多行程並行時後到者等先到者」之情形), 於預算逾時被結束 → E_INSTALL('browser installation timed out')
//  - 鎖之修改時間設在一小時前(已過期之殘留): 子行程立即接手, 進入下載; 下載主機設為不可連位址, 故只會下載失敗(離開碼1)而不會真的下載(對照: 證明上一案之逾時確由「等鎖」造成)
//萬一取得鎖亦不會下載: PLAYWRIGHT_DOWNLOAD_HOST與PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST皆指向本機不可連之埠(後者優先於前者, 兩者皆設以免使用者環境之鏡像設定生效)
//標記檔在而執行檔不在(R-PW-INSTALL 02、05): 以本機(127.0.0.1)之下載主機替身(test/tools/zipHost.mjs)供應假的執行檔, 驗真CLI之再裝與多行程之協調; 一樣不連外網、不啟動瀏覽器
//中介資料落test/_tmp/installBudget, 測完刪除


let require = createRequire(import.meta.url)
let fdTmp = path.resolve('./test/_tmp/installBudget')
let DEAD = 'http://127.0.0.1:9'

//DOWNLOAD_FAIL, 下載主機不可連時之錯誤訊息(由真CLI之輸出判定為下載失敗)
let DOWNLOAD_FAIL = 'browser installation failed with exit code 1: download failed (network or download source)'

//getExpected, 本套件所依之playwright-core指定之headless shell目錄名(用以斷言未下載)
function getExpected() {
    let fp = require.resolve('playwright-core/package.json')
    let bs = JSON.parse(fs.readFileSync(path.join(path.dirname(fp), 'browsers.json'), 'utf8'))
    let b = bs.browsers.find((v) => v.name === 'chromium-headless-shell')
    return { dir: `chromium_headless_shell-${b.revision}`, download: `install-download:headless-shell:chromium-headless-shell:${b.revision}` }
}

//splitEvs, 將install-*事件分為安裝之起訖(seq)與下載(downs, R-PW-TRACE之install-download): 下載之次數隨Playwright之重試而定, 不列入起訖之比對
function splitEvs(evs) {
    let isDown = (v) => v.startsWith('install-download')
    return { seq: evs.filter((v) => v.startsWith('install-') && !isDown(v)), downs: evs.filter(isDown) }
}

//mkLock, 建立空的瀏覽器目錄並放入安裝目錄鎖(holder: 'live'為持有中、'stale'為已過期之殘留)
function mkLock(name, holder) {
    let fd = path.join(fdTmp, name)
    fs.rmSync(fd, { recursive: true, force: true })
    fs.mkdirSync(path.join(fd, '__dirlock'), { recursive: true })
    let t = new Date(Date.now() + (holder === 'live' ? 1 : -1) * 3600 * 1000)
    fs.utimesSync(path.join(fd, '__dirlock'), t, t)
    return fd
}

//MISSING, 再裝後執行檔仍不在之錯誤訊息
let MISSING = 'browser installation finished but the browser executable is missing (the INSTALLATION_COMPLETE marker exists)'

//mkMarked, 建立只有標記檔之瀏覽器目錄(Playwright因標記而略過下載); hasExe為true時另放一個空的執行檔. 回{ fd, exe, dir(瀏覽器資料夾), marker }
function mkMarked(name, hasExe) {
    let fd = path.join(fdTmp, name)
    fs.rmSync(fd, { recursive: true, force: true })
    for (let k of ['chromium-headless-shell', 'ffmpeg', 'winldd']) {
        let d = path.join(fd, path.relative(registryDirectoryAtLoad, core.registry.registry.findExecutable(k).directory))
        fs.mkdirSync(d, { recursive: true })
        fs.writeFileSync(path.join(d, 'INSTALLATION_COMPLETE'), '')
    }
    let exe = path.join(fd, path.relative(registryDirectoryAtLoad, getManagedPath('headless-shell')))
    if (hasExe) {
        fs.mkdirSync(path.dirname(exe), { recursive: true })
        fs.writeFileSync(exe, '')
    }
    let dir = path.join(fd, getExpected().dir)
    return { fd, exe, dir, marker: path.join(dir, 'INSTALLATION_COMPLETE') }
}

//waitFor, 等條件成立(真實時間, 至多ms毫秒)
async function waitFor(f, ms, label) {
    let t0 = Date.now()
    while (!f()) {
        if (Date.now() - t0 > ms) {
            throw new Error('等候逾時: ' + label)
        }
        await new Promise((resolve) => setTimeout(resolve, 20))
    }
}

//startMissing, 於同一瀏覽器目錄起數個行程, 各停在「第一次安裝結束而執行檔不在」之回調內; 回{ xs(各行程之結果Promise), has(某行程是否已有第n個事件), go(放行), host }
async function startMissing(name, ids) {
    let m = mkMarked(name, false)
    let fdGate = path.join(fdTmp, name + '-gate')
    fs.mkdirSync(fdGate, { recursive: true })
    let host = await zipHost({ [path.relative(m.dir, m.exe)]: 'fake-exe' })
    let env = cleanEnv({
        PLAYWRIGHT_BROWSERS_PATH: m.fd,
        PLAYWRIGHT_DOWNLOAD_HOST: DEAD,
        PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST: host.url,
        PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT: '100000',
        NO_PROXY: '127.0.0.1',
    })
    let xs = ids.map((id) => runChild('./test/tools/runInstallMissing.mjs', [fdGate, id], env, 150000))
    let files = () => fs.readdirSync(fdGate)
    let has = (id, n) => files().some((v) => v.startsWith(`${id}-${n}-`))
    let go = (id) => fs.writeFileSync(path.join(fdGate, 'go-' + id), '')
    return { ...m, xs, has, go, host }
}

//PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT: 下載每次嘗試之連線逾時(毫秒); 於丟棄回送封包而不回RST之環境, 5次嘗試不致拖過斷言之時限
function run(fd, ms, mode) {
    return runChild('./test/tools/runInstallBudget.mjs', [String(ms), mode], cleanEnv({
        PLAYWRIGHT_BROWSERS_PATH: fd,
        PLAYWRIGHT_DOWNLOAD_HOST: DEAD,
        PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST: DEAD,
        PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT: '2000',
    }), 120000)
}


describe('api-installBudget', function() {

    this.timeout(180000)

    let expected = null
    before(function() {
        //保險之前提(Playwright升版時若寫法改變即在任何子行程之前失敗, 不讓「不得下載」之保險靜默失效):
        //自訂下載主機之環境變數存在、優先序(CHROMIUM專用者先於通用者)、設了即取代全部鏡像、連線逾時之環境變數
        let core = fs.readFileSync(path.join(path.dirname(require.resolve('playwright-core/package.json')), 'lib', 'coreBundle.js'), 'utf8')
        assert.ok(/downloadHostEnv = "PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST"/.test(core), 'Playwright已改變自訂下載主機之環境變數, 須重新設計不下載之保險')
        assert.ok(/customHostOverride = downloadHostEnv && getFromENV\(downloadHostEnv\) \|\| getFromENV\("PLAYWRIGHT_DOWNLOAD_HOST"\)/.test(core), 'Playwright已改變自訂下載主機之優先序, 須重新設計不下載之保險')
        assert.ok(/if \(customHostOverride\)\s*mirrors = \[customHostOverride\];/.test(core), 'Playwright已改變自訂下載主機之取代規則, 須重新設計不下載之保險')
        assert.ok(/getFromENV\("PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT"\)/.test(core), 'Playwright已改變下載連線逾時之環境變數')
        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdTmp, { recursive: true })
        expected = getExpected()
    })

    after(function() {
        fs.rmSync(fdTmp, { recursive: true, force: true })
        let fdParent = path.dirname(fdTmp)
        if (fs.existsSync(fdParent) && fs.readdirSync(fdParent).length === 0) {
            fs.rmdirSync(fdParent)
        }
    })

    //三個入口各自經真安裝子行程(launchChromiumPersistent與launchChromium共用同一預算實作, 仍逐點接線)
    for (let mode of ['launch', 'persistent', 'ensure']) {
        let label = { launch: 'launchChromium({ autoInstall: true, installTimeout })', persistent: 'launchChromiumPersistent(\'\', { autoInstall: true, installTimeout })', ensure: 'ensureChromium({ timeout })' }[mode]

        it(`R-PW-BUDGET 真子行程(${mode}): 他方持有安裝目錄鎖時, ${label}於預算逾時: 結束子行程樹、E_INSTALL('browser installation timed out')、未下載`, async function() {
            let ms = 3000
            let fd = mkLock('live-' + mode, 'live')
            let x = await run(fd, ms, mode)
            assert.ok(x.result, x.out)
            assert.strict.deepStrictEqual(x.result.code, 'E_INSTALL', x.out)
            assert.strict.deepStrictEqual(x.result.message, 'browser installation timed out', x.out)
            assert.strict.deepStrictEqual(splitEvs(x.result.evs), { seq: ['install-start:headless-shell', 'install-fail:headless-shell:-1'], downs: [] })
            //不早於預算, 且於預算加結束子行程樹之等待上限(10秒)與餘裕內結束(未懸置)
            assert.ok(x.result.ms >= ms - 100 && x.result.ms < ms + 30000, String(x.result.ms))
            assert.strict.deepStrictEqual(fs.existsSync(path.join(fd, expected.dir)), false)
            assert.strict.deepStrictEqual(x.timedOut, false)
        })

        it(`R-PW-BUDGET 真子行程(${mode}, 對照): 殘留(已過期)之鎖被立即接手, 不逾時(進入下載, 下載被擋而離開碼1, 訊息載明下載失敗)——證明上一案之逾時確由等鎖造成`, async function() {
            let fd = mkLock('stale-' + mode, 'stale')
            let x = await run(fd, 60000, mode)
            assert.ok(x.result, x.out)
            assert.strict.deepStrictEqual(x.result.code, 'E_INSTALL', x.out)
            assert.strict.deepStrictEqual(x.result.message, DOWNLOAD_FAIL, x.out)
            let { seq, downs } = splitEvs(x.result.evs)
            assert.strict.deepStrictEqual(seq, ['install-start:headless-shell', 'install-fail:headless-shell:1'])
            //R-PW-TRACE: 真CLI每次嘗試下載(含重試)各一件install-download, 載明名稱與修訂號(不含網址); 件數等於CLI輸出內開始下載之列數
            assert.ok(x.result.lines > 1, `須有重試才分辨得出漏發: ${x.out}`)
            assert.strict.deepStrictEqual(downs, Array(x.result.lines).fill(expected.download), x.out)
            assert.ok(x.result.ms < 55000, String(x.result.ms))
            assert.strict.deepStrictEqual(fs.existsSync(path.join(fd, expected.dir)), false)
        })
    }

    for (let mode of ['launch', 'persistent', 'ensure']) {

        it(`R-PW-INSTALL 真子行程(${mode}): 標記檔在而執行檔不在時, 第一次安裝被Playwright略過(離開碼0), 刪去標記檔後再裝(進入下載, 下載被擋而離開碼1)`, async function() {
            let { fd, exe } = mkMarked('marked-' + mode, false)
            let x = await run(fd, 60000, mode)
            assert.ok(x.result, x.out)
            assert.strict.deepStrictEqual([x.result.code, x.result.message], ['E_INSTALL', DOWNLOAD_FAIL], x.out)
            assert.strict.deepStrictEqual(splitEvs(x.result.evs).seq, ['install-start:headless-shell', 'install-fail:headless-shell:0', 'install-start:headless-shell', 'install-fail:headless-shell:1'])
            //下載只發生在第二次安裝之後: 第一次被略過者無install-download
            assert.strict.deepStrictEqual(x.result.evs.indexOf(expected.download) > x.result.evs.lastIndexOf('install-start:headless-shell'), true, x.out)
            assert.ok(x.result.lines > 1, x.out)
            assert.strict.deepStrictEqual(splitEvs(x.result.evs).downs, Array(x.result.lines).fill(expected.download), x.out)
            assert.strict.deepStrictEqual(fs.existsSync(exe), false)
        })

    }

    it('R-PW-INSTALL 真子行程: 標記檔刪不掉時(以同名之資料夾代替, 刪除得EPERM或EISDIR)仍再執行一次安裝, Playwright仍因標記而略過 → E_INSTALL, 標記檔不動', async function() {
        let { fd, exe, marker } = mkMarked('marked-dir', false)
        fs.unlinkSync(marker)
        fs.mkdirSync(marker)
        let x = await run(fd, 60000, 'ensure')
        assert.ok(x.result, x.out)
        assert.strict.deepStrictEqual([x.result.code, x.result.message], ['E_INSTALL', MISSING], x.out)
        assert.strict.deepStrictEqual(splitEvs(x.result.evs), { seq: ['install-start:headless-shell', 'install-fail:headless-shell:0', 'install-start:headless-shell', 'install-fail:headless-shell:0'], downs: [] })
        assert.strict.deepStrictEqual([fs.existsSync(marker), fs.existsSync(exe)], [true, false])
    })

    it('R-PW-INSTALL 真子行程(並行): 三個行程同時遇到執行檔不在(皆於下載完成前已進入再裝) → 只下載一次, 三者皆成功, 且只下載該種類之瀏覽器', async function() {
        let ids = ['a', 'b', 'c']
        let { xs, has, go, host, exe, marker } = await startMissing('missing-meet', ids)
        try {
            //下載扣住至三者皆已起第二次安裝(第3個事件), 故三者之刪除標記檔皆在下載完成之前
            host.setGate(() => waitFor(() => ids.every((id) => has(id, 3)), 90000, '三者皆起第二次安裝'))
            await waitFor(() => ids.every((id) => has(id, 2)), 90000, '三者皆遇到執行檔不在')
            assert.strict.deepStrictEqual(host.hits, [])
            ids.forEach(go)
            let rs = await Promise.all(xs)
            for (let x of rs) {
                assert.ok(x.result, x.out)
                assert.strict.deepStrictEqual(x.result.code, 'OK', x.out)
                assert.strict.deepStrictEqual(splitEvs(x.result.evs).seq, ['install-start:headless-shell', 'install-fail:headless-shell:0', 'install-start:headless-shell', 'install-done:headless-shell'], x.out)
            }
            //實際下載者只有一個行程, 只有它有install-download
            assert.strict.deepStrictEqual(rs.flatMap((x) => splitEvs(x.result.evs).downs), ['install-download:headless-shell'])
            assert.strict.deepStrictEqual(host.hits.map((v) => path.posix.basename(v)), [`${path.basename(path.dirname(exe))}.zip`])
            assert.strict.deepStrictEqual([fs.readFileSync(exe, 'utf8'), fs.existsSync(marker)], ['fake-exe', true])
        }
        finally {
            ids.forEach(go)
            await Promise.all(xs)
            await host.close()
        }
    })

    it('R-PW-INSTALL 真子行程(並行): 後到者於先到者裝好之後才要刪標記檔 → 不刪、不再安裝而成功; 先到者裝好之資料夾不動', async function() {
        let { xs, has, go, host, exe, dir, marker } = await startMissing('missing-late', ['a', 'b'])
        try {
            await waitFor(() => has('a', 2) && has('b', 2), 90000, '兩者皆遇到執行檔不在')
            go('a')
            let a = await xs[0]
            assert.strict.deepStrictEqual(a.result && a.result.code, 'OK', a.out)
            //used, 代表使用中之內容: 資料夾若被重裝, 此檔即消失
            let used = path.join(dir, 'used.txt')
            fs.writeFileSync(used, '')
            go('b')
            let b = await xs[1]
            assert.ok(b.result, b.out)
            assert.strict.deepStrictEqual(b.result, { code: 'OK', evs: ['install-start:headless-shell', 'install-fail:headless-shell:0'] }, b.out)
            assert.strict.deepStrictEqual(host.hits.length, 1)
            assert.strict.deepStrictEqual([fs.existsSync(used), fs.existsSync(exe), fs.existsSync(marker)], [true, true, true])
        }
        finally {
            go('a')
            go('b')
            await Promise.all(xs)
            await host.close()
        }
    })

    it('R-PW-INSTALL 真子行程: 前一行程取走標記檔後即被結束(瀏覽器資料夾內只剩取走之檔) → 下一次安裝下載一次而成功, 取走之檔隨之消失, 其後之安裝不再下載', async function() {
        let m = mkMarked('taken-left', false)
        fs.renameSync(m.marker, `${m.marker}.1234-5678`)
        let host = await zipHost({ [path.relative(m.dir, m.exe)]: 'fake-exe' })
        try {
            let env = cleanEnv({
                PLAYWRIGHT_BROWSERS_PATH: m.fd,
                PLAYWRIGHT_DOWNLOAD_HOST: DEAD,
                PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST: host.url,
                PLAYWRIGHT_DOWNLOAD_CONNECTION_TIMEOUT: '100000',
                NO_PROXY: '127.0.0.1',
            })
            for (let downs of [[expected.download], []]) {
                let x = await runChild('./test/tools/runInstallBudget.mjs', ['60000', 'ensure'], env, 120000)
                assert.ok(x.result, x.out)
                assert.strict.deepStrictEqual([x.result.code, splitEvs(x.result.evs)], ['OK', { seq: ['install-start:headless-shell', 'install-done:headless-shell'], downs }], x.out)
                assert.strict.deepStrictEqual(host.hits.length, 1)
                assert.strict.deepStrictEqual(fs.readdirSync(m.dir).sort(), ['INSTALLATION_COMPLETE', path.relative(m.dir, m.exe).split(path.sep)[0]].sort())
            }
        }
        finally {
            await host.close()
        }
    })

    it('R-PW-INSTALL 真子行程(對照): 標記檔與執行檔皆在時只執行一次而成功, 不再裝', async function() {
        let { fd, exe } = mkMarked('marked-exe', true)
        let x = await run(fd, 60000, 'ensure')
        assert.ok(x.result, x.out)
        assert.strict.deepStrictEqual(x.result.code, 'OK', x.out)
        assert.strict.deepStrictEqual(splitEvs(x.result.evs), { seq: ['install-start:headless-shell', 'install-done:headless-shell'], downs: [] })
        assert.strict.deepStrictEqual(fs.existsSync(exe), true)
    })

})
