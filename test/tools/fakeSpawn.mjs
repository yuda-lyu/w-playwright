import { EventEmitter } from 'events'


//fakeSpawn, 安裝子行程之替身(unit-ensureChromium、unit-installBudget共用): 記錄參數, 依plan先執行act(模擬安裝對檔案之作用; 可不給)並輸出(out標準輸出、err標準錯誤)後結束(code離開碼, 或signal結束它之訊號)、發error、或不結束(hang)
//回{ sp, calls, cps, tks }: calls記錄每次spawn之{ file, args, opt }與taskkill/kill之結果, cps為各子行程替身(hang者可由測試自行emit('close', code)收尾), tks為各taskkill替身(taskkillHang為true時不結束); 替身之released依序記錄被關閉之輸出管線與unref
function fakeSpawn(plans, { taskkillHang = false } = {}) {
    let calls = []
    let cps = []
    let tks = []
    let sp = (file, args, opt) => {
        let cp = new EventEmitter()
        cp.pid = 4321
        cp.released = []
        for (let k of ['stdout', 'stderr']) {
            cp[k] = new EventEmitter()
            cp[k].destroy = () => {
                cp.released.push(k)
            }
        }
        cp.unref = () => {
            cp.released.push('unref')
        }
        cp.kill = (sig) => {
            calls.push({ kill: sig })
        }
        calls.push({ file, args, opt })
        if (file.toLowerCase().endsWith('taskkill.exe') || file === 'taskkill') {
            tks.push(cp)
            if (taskkillHang) {
                return cp
            }
            //taskkill之結束延後(記錄其時點), 以驗證逾時之reject在其結束之後
            setTimeout(() => {
                calls.push({ taskkillClosed: true })
                cp.emit('close', 0)
            }, 30)
            return cp
        }
        cps.push(cp)
        let plan = plans.shift() || { code: 0 }
        setImmediate(() => {
            if (plan.act) {
                plan.act()
            }
            if (plan.out) {
                cp.stdout.emit('data', Buffer.from(plan.out))
            }
            if (plan.err) {
                cp.stderr.emit('data', Buffer.from(plan.err))
            }
            if (plan.error) {
                cp.emit('error', new Error('spawn ENOENT'))
            }
            else if (!plan.hang) {
                //同Node: 由訊號結束者離開碼為null, 其餘訊號為null
                cp.emit('close', plan.signal ? null : plan.code, plan.signal || null)
            }
        })
        return cp
    }
    return { sp, calls, cps, tks }
}


export {
    fakeSpawn
}
