import fs from 'fs'
import path from 'path'
import wpw from '../../src/WPlaywright.mjs'


//runInstallMissing, 供api-installBudget以子行程執行(PLAYWRIGHT_BROWSERS_PATH須在載入前設定, 其內只有標記檔而無執行檔): 多個行程同時遇到此狀態時之協調
//用法: node test/tools/runInstallMissing.mjs <閘門資料夾> <代號>
//於onTrace之各事件寫入「<代號>-<序號>-<事件>」檔; 第一次安裝結束而執行檔不在('install-fail')時, 於回調內停住本行程(同步等候), 至閘門資料夾出現「go-<代號>」(至多60秒)
//最後一行輸出'RESULT <json>': { code, message, evs }

let [fdGate, id] = process.argv.slice(2)
let evs = []
let r = { evs }
let cell = new Int32Array(new SharedArrayBuffer(4))

let onTrace = (e) => {
    let v = [e.type, e.kind, e.exitCode].filter((v) => v !== undefined).join(':')
    evs.push(v)
    fs.writeFileSync(path.join(fdGate, `${id}-${evs.length}-${e.type}`), '')
    if (v === 'install-fail:headless-shell:0' && evs.length === 2) {
        let t0 = Date.now()
        while (!fs.existsSync(path.join(fdGate, `go-${id}`)) && Date.now() - t0 < 60000) {
            Atomics.wait(cell, 0, 0, 20)
        }
    }
}

try {
    await wpw.ensureChromium({ timeout: 100000, onTrace })
    r.code = 'OK'
}
catch (err) {
    r.code = err.code || 'NOCODE'
    r.message = err.message
}
console.log('RESULT ' + JSON.stringify(r))
