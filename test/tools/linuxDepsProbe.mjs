import wpw from '../../src/WPlaywright.mjs'


//linuxDepsProbe, 啟動時installDeps之實證(一次性, 不常駐於全套): 於不含系統相依之Linux容器內啟動一次, 印各事件與結果
//用法: node test/tools/linuxDepsProbe.mjs <shell|full|headed|persistent> <true|false> [延後毫秒,...]
//      第一參數為瀏覽器(headless shell、完整Chromium無頭、完整Chromium有頭、headless shell之持久設定檔), 第二參數為opt.installDeps
//      第三參數預設為'0'(啟動一次); 給多個者於同一行程(同一執行緒)內各延後該毫秒啟動一次(如0,35000), 驗證系統相依之安裝只有一次(只有一個install-start, 其餘為install-join)且皆成功
//      autoInstall恆為true: 瀏覽器目錄(PLAYWRIGHT_BROWSERS_PATH)內未安裝者會下載; installDeps為true者會以apt-get改動該系統, 只在用完即刪之容器內執行
//      Playwright升版時以此核對缺相依之訊息是否仍為_launchCore.mjs之isMissingDeps所認得(見規則帳本R-PW-TABLE升版核對清單)
//每次啟動結束即輸出一行'RESULT <json>'(gap為其延後毫秒)


let OPTS = {
    shell: { headless: true },
    full: { headless: true, channel: 'chromium' },
    headed: { headless: false },
    persistent: { headless: true },
}
let mode = process.argv[2]
let installDeps = process.argv[3] === 'true'
let gaps = (process.argv[4] || '0').split(',').map(Number)

async function main(gap) {
    let r = { ok: false, mode, installDeps, gap, uid: process.getuid ? process.getuid() : null, events: [], launchErrors: [], installOutput: '' }
    await run(r, gap)
    console.log('RESULT ' + JSON.stringify(r))
}

async function run(r, gap) {
    if (process.platform !== 'linux') {
        r.aborted = 'linux only'
        return
    }
    if (!OPTS[mode]) {
        r.error = 'unknown mode'
        return
    }
    let opt = {
        ...OPTS[mode],
        autoInstall: true,
        installDeps,
        onTrace: (e) => {
            r.events.push([e.type, e.kind, e.exitCode].filter((v) => v !== undefined).join(':'))
        },
        funLog: (label, safe, detail) => {
            if (label === 'launch-error') {
                //只留判定所依之列(瀏覽器之標準錯誤與離開碼), 不留命令列
                r.launchErrors.push(String(detail && detail.message).split('\n').filter((v) => /\]\[err\]|did exit/.test(v)))
            }
            if (label === 'install-output') {
                r.installOutput = (r.installOutput + detail).slice(-600)
            }
        },
    }
    await new Promise((resolve) => setTimeout(resolve, gap))
    let t0 = Date.now()
    let target = null
    try {
        target = mode === 'persistent' ? await wpw.launchChromiumPersistent('', opt) : await wpw.launchChromium(opt)
        let page = await target.newPage()
        await page.setContent('<div>ok</div>')
        r.text = await page.innerText('div')
        r.version = mode === 'persistent' ? '' : target.version()
        r.ok = r.text === 'ok'
    }
    catch (err) {
        r.code = err && err.code
        r.message = String(err && err.message).split('\n')[0]
    }
    finally {
        if (target) {
            await target.close()
        }
    }
    r.ms = Date.now() - t0
}

await Promise.all(gaps.map(main))
