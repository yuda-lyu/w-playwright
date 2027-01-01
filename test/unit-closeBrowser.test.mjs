import assert from 'assert/strict'
import { EventEmitter } from 'events'
import { mock } from 'node:test'
import wpw from '../src/WPlaywright.mjs'
import { closeBrowserCore } from '../src/closeBrowser.mjs'
import { killTree } from '../src/_install.mjs'
import { until, flush } from './tools/until.mjs'


//unit-closeBrowser: getBrowserPid、closeBrowser(R-PW-CLOSE)之逐格驗證; 瀏覽器與結束行程皆為只記錄之替身, 不起也不結束任何行程
//真瀏覽器之關閉與結束於api-closeBrowser


let PID = 2147483647 //不存在之識別碼(替身之外若誤為真結束, 亦無對象)


//mkBrowser, 假瀏覽器: close為關閉時執行之函數(收瀏覽器本身), info為CDP所回之行程清單(函數者執行之)
let mkBrowser = (close = async () => {}, info = [{ type: 'GPU', id: 3 }, { type: 'browser', id: PID }]) => {
    let b = new EventEmitter()
    b.connected = true
    b.log = []
    b.isConnected = () => b.connected
    b.drop = () => {
        b.connected = false
        b.emit('disconnected')
    }
    b.close = async () => {
        b.log.push('close')
        await close(b)
    }
    b.newBrowserCDPSession = async () => ({
        send: async (m) => {
            b.log.push(m)
            return { processInfo: typeof info === 'function' ? await info() : info }
        },
        detach: async () => {
            b.log.push('detach')
            throw new Error('detach')
        },
    })
    return b
}

//mkKill, 結束行程之替身(Windows之taskkill與其他平台之kill); effect為結束指令執行後對瀏覽器之作用, code為taskkill之離開碼('hang'為不結束、'error'為起不來、'throw'為同步拋錯)
let mkKill = (b, { platform = 'win32', code = 0, effect = () => b.drop() } = {}) => {
    let calls = []
    let spawn = (file, args, opt) => {
        calls.push([file.split(/[\\/]/).pop().replace('.exe', ''), ...args, opt.windowsHide])
        if (code === 'throw') {
            throw new Error('spawn')
        }
        let k = new EventEmitter()
        k.kill = () => calls.push('kill taskkill')
        k.unref = () => calls.push('unref taskkill')
        if (code !== 'hang') {
            setImmediate(() => {
                effect()
                code === 'error' ? k.emit('error', new Error('x')) : k.emit('close', code)
            })
        }
        return k
    }
    let kill = (pid, sig) => {
        calls.push([pid, sig])
        if (code === 'throw' || (code === 'error' && pid < 0)) {
            throw new Error('ESRCH')
        }
        effect()
    }
    return { calls, deps: { spawn, platform, kill } }
}

let TK = ['taskkill', '/pid', String(PID), '/T', '/F', true]

//hang, 永不返回之關閉
let hang = () => new Promise(() => {})

//fast, 時限皆短(逾時之案)
let fast = { timeClose: 20, timeProbe: 20 }

//nListen, 所掛之監聽數(各終止路徑皆須為0)
let nListen = (b) => b.listenerCount('disconnected')


describe('unit-closeBrowser', function() {

    describe('getBrowserPid', function() {

        it('取行程清單中type為browser者之識別碼, 取後中斷CDP連線(其失敗忽略)', async function() {
            let b = mkBrowser()
            assert.deepEqual(await wpw.getBrowserPid(b), PID)
            assert.deepEqual(b.log, ['SystemInfo.getProcessInfo', 'detach'])
        })

        it('取不到、識別碼無效、browser無效者為null, 不拋錯', async function() {
            let rv = Proxy.revocable({}, {})
            rv.revoke()
            for (let info of [[], null, [{ type: 'GPU', id: 3 }], ...['5', 0, -1, 1.5, 2147483648, NaN, null, undefined].map((id) => [{ type: 'browser', id }])]) {
                assert.deepEqual(await wpw.getBrowserPid(mkBrowser(undefined, info)), null, JSON.stringify(info))
            }
            for (let b of [undefined, null, 1, 'x', {}, [], rv.proxy, { newBrowserCDPSession: () => null }]) {
                assert.deepEqual(await wpw.getBrowserPid(b), null)
            }
            assert.deepEqual(await wpw.getBrowserPid(mkBrowser(undefined, [{ type: 'browser', id: 1 }])), 1)
        })

        it('timeProbe: 逾時為null; 預設5000毫秒; 0表不限; 無效值用預設並於debug時提示', async function() {
            mock.timers.enable({ apis: ['setTimeout'] })
            try {
                for (let [opt, ms] of [[undefined, 5000], [{ timeProbe: '30' }, 30], [{ timeProbe: -1 }, 5000]]) {
                    let r = 'pending'
                    wpw.getBrowserPid(mkBrowser(undefined, hang), opt).then((v) => {
                        r = v
                    })
                    await flush()
                    mock.timers.tick(ms - 1)
                    await flush()
                    assert.deepEqual(r, 'pending')
                    mock.timers.tick(1)
                    await flush()
                    assert.deepEqual(r, null)
                }
                let go = null
                let pm = wpw.getBrowserPid(mkBrowser(undefined, () => new Promise((resolve) => {
                    go = () => resolve([{ type: 'browser', id: 7 }])
                })), { timeProbe: 0 })
                await until(() => go !== null)
                mock.timers.tick(2147483647)
                go()
                assert.deepEqual(await pm, 7)
            }
            finally {
                mock.timers.reset()
            }
            let logs = []
            await wpw.getBrowserPid(mkBrowser(), { timeProbe: 'x', debug: true, funLog: (...a) => logs.push(a.slice(0, 2)) })
            assert.deepEqual(logs, [['warn', '[w-playwright getBrowserPid] invalid opt.timeProbe: must be a valid number from 0 to 2147483647, using default 5000']])
        })

    })

    describe('closeBrowser', function() {

        //run, 先取pid再關閉
        let run = async (b, k, opt = {}) => {
            let pid = await wpw.getBrowserPid(b)
            b.log = []
            return closeBrowserCore(b, { pid, ...fast, ...opt }, k.deps)
        }

        //[名稱, 關閉時之行為, 結束行程之替身選項, 預期結果, 預期之結束指令]
        let cases = [
            ['關閉成功', async () => {}, {}, 'closed', []],
            ['拋錯而已斷線', async (b) => {
                b.connected = false
                throw new Error('x')
            }, {}, 'closed', []],
            ['關閉中斷線而close()永不返回', async (b) => {
                setImmediate(b.drop)
                await hang()
            }, { }, 'closed', []],
            ['拋錯而仍連線', async () => {
                throw new Error('x')
            }, {}, 'killed', [TK]],
            ['永不返回', hang, {}, 'killed', [TK]],
            ['永不返回, 結束指令成功而未見斷線', hang, { effect: () => {} }, 'unconfirmed', [TK]],
            ['永不返回, 結束指令以非0離開碼結束', hang, { code: 128, effect: () => {} }, 'failed', [TK]],
            ['永不返回, 結束指令起不來', hang, { code: 'error', effect: () => {} }, 'failed', [TK]],
            ['永不返回, 結束指令同步拋錯', hang, { code: 'throw' }, 'failed', [TK]],
            ['永不返回, 結束指令逾時(終止該指令)', hang, { code: 'hang' }, 'failed', [TK, 'kill taskkill', 'unref taskkill']],
            ['永不返回, 結束指令失敗而已自行斷線', hang, { code: 128 }, 'gone', [TK]],
            ['其他平台: 對行程群組送SIGKILL', hang, { platform: 'linux' }, 'killed', [[-PID, 'SIGKILL']]],
            ['其他平台: 不是群組之首者改對該行程', hang, { platform: 'linux', code: 'error' }, 'killed', [[-PID, 'SIGKILL'], [PID, 'SIGKILL']]],
            ['其他平台: 兩者皆失敗', hang, { platform: 'linux', code: 'throw' }, 'failed', [[-PID, 'SIGKILL'], [PID, 'SIGKILL']]],
        ]

        for (let [name, close, killOpt, exp, expCalls] of cases) {
            it(`${name}: ${exp}; 監聽皆移除`, async function() {
                let b = mkBrowser(close)
                let k = mkKill(b, killOpt)
                assert.deepEqual(await run(b, k), exp)
                assert.deepEqual(k.calls, expCalls)
                assert.deepEqual([nListen(b), b.log], [0, ['close']])
            })
        }

        it('結束指令完成時已斷線而沒有收到事件者: 依連線狀態即為已斷線(killed、gone), 不等到逾時', async function() {
            for (let [code, exp] of [[0, 'killed'], [1, 'gone']]) {
                let b = mkBrowser(hang)
                let k = mkKill(b, {
                    code,
                    effect: () => {
                        b.connected = false
                    },
                })
                assert.deepEqual(await run(b, k), exp)
            }
        })

        it('其他平台: 未注入結束之函數者以process.kill結束(此處換成只記錄之替身)', async function() {
            let b = mkBrowser(hang)
            let pid = await wpw.getBrowserPid(b)
            let save = process.kill
            let got = []
            let r = null
            process.kill = (...a) => {
                got.push(a)
                b.drop()
            }
            try {
                r = await closeBrowserCore(b, { pid, ...fast }, { platform: 'linux' })
            }
            finally {
                process.kill = save
            }
            assert.deepEqual([r, got], ['killed', [[-PID, 'SIGKILL']]])
        })

        it('pid無效(未給、null、各種型別、其他瀏覽器者、未經getBrowserPid取得之相同數字): no-pid, 不結束任何行程', async function() {
            let other = mkBrowser(hang, [{ type: 'browser', id: 77 }])
            let pidOther = await wpw.getBrowserPid(other)
            for (let pid of [undefined, null, 0, -1, 1.5, NaN, String(PID), {}, [PID], true, 78, pidOther]) {
                let b = mkBrowser(hang)
                let k = mkKill(b)
                assert.deepEqual(await run(b, k, { pid }), 'no-pid', String(pid))
                assert.deepEqual([k.calls, nListen(b)], [[], 0])
            }
            let b = mkBrowser(hang)
            let k = mkKill(b)
            assert.deepEqual(await closeBrowserCore(b, { pid: PID, ...fast }, k.deps), 'no-pid')
            assert.deepEqual(k.calls, [])
        })

        it('pid無效而可關閉者照常closed; 無效之pid於debug時提示(不含值), 有效、null與未給者不提示', async function() {
            let logs = []
            let funLog = (...a) => logs.push(a.slice(0, 2))
            //先驗不提示者: 同一行程相同之提示只輸出一次, 置於其後者即使誤為提示亦看不出
            let own = mkBrowser()
            let pidOwn = await wpw.getBrowserPid(own)
            for (let [b, pid] of [[own, pidOwn], [mkBrowser(), null], [mkBrowser(), undefined]]) {
                assert.deepEqual(await wpw.closeBrowser(b, { pid, debug: true, funLog }), 'closed')
            }
            assert.deepEqual(logs, [])
            assert.deepEqual(await wpw.closeBrowser(mkBrowser(), { pid: 123456, debug: true, funLog }), 'closed')
            assert.deepEqual(logs, [['warn', '[w-playwright closeBrowser] invalid opt.pid: must be the result of getBrowserPid for this browser, using default none']])
        })

        it('時限到時剛斷線(未發事件): gone; 判不出是否連線(拋錯、無isConnected): unverified; 皆不結束任何行程', async function() {
            let sets = {
                gone: (b) => {
                    b.connected = false
                },
                unverified: (b) => {
                    b.isConnected = () => {
                        throw new Error('x')
                    }
                },
            }
            for (let [exp, set] of Object.entries(sets)) {
                let b = mkBrowser(async (b) => {
                    set(b)
                    await hang()
                })
                let k = mkKill(b)
                assert.deepEqual(await run(b, k), exp)
                assert.deepEqual([k.calls, nListen(b)], [[], 0])
            }
            let b = mkBrowser(hang)
            delete b.isConnected
            let k = mkKill(b)
            assert.deepEqual(await run(b, k), 'unverified')
            assert.deepEqual(k.calls, [])
        })

        it('browser無效: 皆得結果字串, 不拋錯', async function() {
            let rv = Proxy.revocable({}, {})
            rv.revoke()
            for (let b of [undefined, null, 1, 'x', {}, [], rv.proxy, { close: 1 }]) {
                assert.deepEqual(await wpw.closeBrowser(b, { pid: 5, ...fast }), 'no-pid')
            }
            //只有close者(沒有事件介面): 依close()之結果
            assert.deepEqual(await wpw.closeBrowser({ close: async () => {} }), 'closed')
        })

        it('同時呼叫: close()一次、行程結束一次, 皆得結果; 先到者沒有pid亦不妨礙後到者結束', async function() {
            let b = mkBrowser(hang)
            let k = mkKill(b)
            let pid = await wpw.getBrowserPid(b)
            b.log = []
            let rs = await Promise.all([{ ...fast }, { pid, ...fast }, { pid, ...fast }].map((o) => closeBrowserCore(b, o, k.deps)))
            assert.deepEqual(rs, ['no-pid', 'killed', 'killed'])
            assert.deepEqual([k.calls, b.log, nListen(b)], [[TK], ['close'], 0])
        })

        it('先後呼叫: 結束後未斷線者再呼叫, 不另行結束而得前次之結果; 已斷線者為closed; 關閉失敗者再呼叫時重新關閉', async function() {
            let b = mkBrowser(async (b) => {
                if (b.connected) {
                    throw new Error('x')
                }
            })
            let k = mkKill(b, { effect: () => {} })
            assert.deepEqual([await run(b, k), await run(b, k)], ['unconfirmed', 'unconfirmed'])
            assert.deepEqual(k.calls, [TK])
            b.drop()
            assert.deepEqual(await run(b, k), 'closed')
            assert.deepEqual([k.calls, b.log, nListen(b)], [[TK], ['close'], 0])
        })

        it('timeClose預設10000毫秒, timeProbe預設5000毫秒(結束指令與等待斷線各自), 無效值用預設, 0表不限', async function() {
            mock.timers.enable({ apis: ['setTimeout'] })
            try {
                for (let [opt, msClose, msProbe] of [[{}, 10000, 5000], [{ timeClose: '40', timeProbe: '60' }, 40, 60], [{ timeClose: -1, timeProbe: NaN }, 10000, 5000]]) {
                    //結束指令不返回: 於timeClose後下指令, 再timeProbe後終止指令, 再timeProbe後得failed
                    let b = mkBrowser(hang)
                    let k = mkKill(b, { code: 'hang' })
                    let pid = await wpw.getBrowserPid(b, { timeProbe: 0 })
                    let r = 'pending'
                    closeBrowserCore(b, { pid, ...opt }, k.deps).then((v) => {
                        r = v
                    })
                    let seen = []
                    for (let ms of [msClose, msProbe, msProbe]) {
                        await flush()
                        mock.timers.tick(ms - 1)
                        await flush()
                        seen.push([k.calls.length, r])
                        mock.timers.tick(1)
                        await flush()
                        seen.push([k.calls.length, r])
                    }
                    assert.deepEqual(seen, [[0, 'pending'], [1, 'pending'], [1, 'pending'], [3, 'pending'], [3, 'pending'], [3, 'failed']])
                }
                //0表不限
                let b = mkBrowser(hang)
                let pid = await wpw.getBrowserPid(b, { timeProbe: 0 })
                let k = mkKill(b, { code: 'hang' })
                let r = 'pending'
                closeBrowserCore(b, { pid, timeClose: 0, timeProbe: 0 }, k.deps).then((v) => {
                    r = v
                })
                await flush()
                mock.timers.tick(2147483647)
                await flush()
                assert.deepEqual([r, k.calls], ['pending', []])
                b.drop()
                await flush()
                assert.deepEqual([r, nListen(b)], ['closed', 0])
                //結束指令之等待不限
                let b2 = mkBrowser(hang)
                let k2 = mkKill(b2, { code: 'hang' })
                let pid2 = await wpw.getBrowserPid(b2, { timeProbe: 0 })
                closeBrowserCore(b2, { pid: pid2, timeClose: 1, timeProbe: 0 }, k2.deps).catch(() => {})
                await flush()
                mock.timers.tick(1)
                await flush()
                mock.timers.tick(2147483647)
                await flush()
                assert.deepEqual(k2.calls, [TK])
            }
            finally {
                mock.timers.reset()
            }
        })

        it('時限內完成者不留計時器: 取pid、正常關閉、結束行程後等到斷線, 所起之計時器皆已清除(留著者使呼叫端行程延後結束)', async function() {
            let save = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout }
            let live = new Set()
            let n = 0
            globalThis.setTimeout = (f, ...a) => {
                let t = save.setTimeout(() => {
                    live.delete(t)
                    f()
                }, ...a)
                n++
                live.add(t)
                return t
            }
            globalThis.clearTimeout = (t) => {
                live.delete(t)
                save.clearTimeout(t)
            }
            let rs = []
            let nLive = null
            try {
                rs.push(await closeBrowserCore(mkBrowser(), {}))
                let b = mkBrowser(async () => {
                    throw new Error('x')
                })
                let pid = await wpw.getBrowserPid(b)
                let k = mkKill(b, { effect: () => setImmediate(b.drop) })
                rs.push(await closeBrowserCore(b, { pid }, k.deps))
                nLive = live.size
            }
            finally {
                Object.assign(globalThis, save)
                for (let t of live) {
                    clearTimeout(t)
                }
            }
            //計時器: 關閉2、取pid 1、結束指令1、等待斷線1
            assert.deepEqual([rs, n, nLive], [['closed', 'killed'], 5, 0])
        })

        it('於finally呼叫: 關閉失敗不蓋掉原錯誤', async function() {
            let b = mkBrowser(async () => {
                throw new Error('close')
            })
            let k = mkKill(b)
            let pid = await wpw.getBrowserPid(b)
            await assert.rejects(async () => {
                try {
                    throw new Error('origin')
                }
                finally {
                    await closeBrowserCore(b, { pid, ...fast }, k.deps)
                }
            }, { message: 'origin' })
        })

    })

    describe('killTree(內部): 回傳結束之指令是否成功(布林), 不限時亦必有結果', function() {

        //[名稱, 平台, mkKill之選項, 預期]
        let cases = [
            ['taskkill離開碼0', 'win32', { code: 0 }, true],
            ['taskkill離開碼非0', 'win32', { code: 1 }, false],
            ['taskkill起不來', 'win32', { code: 'error' }, false],
            ['taskkill同步拋錯', 'win32', { code: 'throw' }, false],
            ['其他平台: 群組', 'linux', { code: 0 }, true],
            ['其他平台: 群組失敗而改對該行程', 'linux', { code: 'error' }, true],
            ['其他平台: 兩者皆失敗', 'linux', { code: 'throw' }, false],
        ]
        for (let [name, platform, opt, exp] of cases) {
            it(`${name}: ${exp}`, async function() {
                let { deps } = mkKill(mkBrowser(), { ...opt, platform })
                let cp = { pid: PID, kill: (sig) => deps.kill(PID, sig) }
                assert.deepEqual(await killTree(cp, platform, deps.spawn, deps.kill, 0), exp)
            })
        }

        it('沒有子行程或其識別碼、起子行程之函數未回傳子行程者: false, 不結束任何行程', async function() {
            let n = 0
            let fn = () => {
                n++
            }
            for (let cp of [undefined, null, {}, { pid: 0 }]) {
                assert.deepEqual(await killTree(cp, 'win32', fn, fn, 0), false)
            }
            assert.deepEqual(n, 0)
            assert.deepEqual(await killTree({ pid: PID }, 'win32', () => null, fn, 0), false)
            assert.deepEqual(await killTree({ pid: PID }, 'win32', () => ({}), fn, 0), false)
        })

        it('上限為1毫秒者仍有上限: 到期終止該指令, 得false', async function() {
            let k = mkKill(mkBrowser(), { code: 'hang' })
            assert.deepEqual(await killTree({ pid: PID }, 'win32', k.deps.spawn, k.deps.kill, 1), false)
            assert.deepEqual(k.calls, [TK, 'kill taskkill', 'unref taskkill'])
        })

    })

})
