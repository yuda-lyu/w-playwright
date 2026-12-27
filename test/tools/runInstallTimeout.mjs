import { spawn } from 'child_process'
import { fileURLToPath } from 'url'
import { runInstall } from '../../src/_install.mjs'


//runInstallTimeout, 供unit-ensureChromium以子行程執行: 系統相依之安裝逾時而安裝子行程結束不了時, 呼叫端行程仍可結束
//用法: node test/tools/runInstallTimeout.mjs <毫秒> [taskkill]
//預設模擬一般使用者經sudo安裝: 以本檔自身充當不結束之安裝程式(argv[2]為'install-deps'者), 並令「結束行程群組」無作用, 使它於逾時後仍在執行且持有輸出管線
//taskkill: 模擬Windows而taskkill不結束(各平台皆可執行): 以本檔自身另充當taskkill(同樣不結束), 故約於時限加KILL_WAIT_MAX(10秒)後才reject
//最後一行輸出'RESULT <json>': { code, message, pid(安裝子行程), tkPid(充當taskkill者, 無則0), alive(兩者於reject之後是否仍在執行; Windows下兩者隨呼叫端結束而結束, 故由呼叫端自己量) }; 其後本行程無其他工作, 應自然結束
//兩者至多存活120秒, 由測試於驗證後結束

if (process.argv[2] === 'install-deps') {
    setTimeout(() => {}, 120000)
}
else {
    let fpSelf = fileURLToPath(import.meta.url)
    let isTaskkill = process.argv[3] === 'taskkill'
    let r = { code: 'OK', message: '', pid: 0, tkPid: 0, alive: [] }
    let sp = (file, args, opt) => {
        if (r.pid === 0) {
            let cp = spawn(file, args, opt)
            r.pid = cp.pid
            return cp
        }
        //第二個子行程只有taskkill
        let cp = spawn(process.execPath, [fpSelf, 'install-deps'], opt)
        r.tkPid = cp.pid
        return cp
    }
    try {
        await runInstall('deps', { onTrace: null, funLog: null }, Number(process.argv[2]), { spawn: sp, platform: isTaskkill ? 'win32' : 'linux', cliPath: fpSelf, kill: () => {} })
    }
    catch (err) {
        r.code = err.code
        r.message = err.message
    }
    r.alive = [r.pid, r.tkPid].map((pid) => {
        try {
            return pid > 0 && process.kill(pid, 0)
        }
        catch (err) {
            return false
        }
    })
    console.log('RESULT ' + JSON.stringify(r))
}
