import { fileURLToPath } from 'url'


//runInstallSettled, 供unit-ensureChromium以子行程執行: 安裝結束(成功、失敗、無法啟動)後不留等候者之計時器, 呼叫端行程隨即結束
//用法: node test/tools/runInstallSettled.mjs
//以本檔自身充當安裝程式(argv[2]為'install'、'install-deps'者): 輸出一列後, 以環境變數W_TEST_EXIT_CODE之值離開
//受管瀏覽器者另注入「取不到執行檔路徑」, 不核對執行檔(本檔不真的安裝)
//各情境依序執行, 每一呼叫之時限皆為10分鐘; 系統相依者有三個呼叫(其二同時, 其三於收到第一段安裝輸出時才加入), 受管瀏覽器之安裝不共用, 只有一個
//最後一行輸出'RESULT <json>', 為各情境之{ name, during, after, evs, rs }: during為安裝進行中之計時器數(前提: 確有計時器), after為全部呼叫結束後仍在者; 其後本行程無其他工作, 應自然結束

let TIMEOUT = 600000

let countTimers = () => process.getActiveResourcesInfo().filter((v) => v === 'Timeout').length

async function run(runInstall, name, kind, code, more = {}) {
    let r = { name, during: null, after: null, evs: [], rs: [] }
    let calls = []
    let late = kind === 'deps' && more.execPath === undefined
    let deps = { cliPath: fileURLToPath(import.meta.url), getManaged: () => ({ fp: '' }), env: { ...process.env, W_TEST_EXIT_CODE: String(code) }, ...more }
    let call = () => {
        let st = {
            onTrace: (e) => r.evs.push(e.type),
            funLog: (label) => {
                if (label !== 'install-output' || r.during !== null) {
                    return
                }
                if (late) {
                    late = false
                    call()
                }
                r.during = countTimers()
            },
        }
        calls.push(runInstall(kind, st, TIMEOUT, deps).then(() => 'OK', (err) => err.message))
    }
    call()
    if (kind === 'deps') {
        call()
    }
    if (more.execPath !== undefined) {
        r.during = countTimers()
    }
    await calls[0]
    r.rs = await Promise.all(calls)
    r.after = countTimers()
    return r
}

if (['install', 'install-deps'].includes(process.argv[2])) {
    console.log('installing')
    process.exitCode = Number(process.env.W_TEST_EXIT_CODE)
}
else {
    //充當安裝程式時不需載入, 故於此才載入
    let { runInstall } = await import('../../src/_install.mjs')
    let rs = []
    for (let kind of ['deps', 'headless-shell']) {
        rs.push(await run(runInstall, `${kind}:success`, kind, 0))
        rs.push(await run(runInstall, `${kind}:fail`, kind, 3))
    }
    rs.push(await run(runInstall, 'deps:start-fail', 'deps', 0, { execPath: fileURLToPath(new URL('./not-exist.exe', import.meta.url)) }))
    console.log('RESULT ' + JSON.stringify(rs))
}
