import assert from 'assert/strict'
import vm from 'vm'
import wpw from '../src/WPlaywright.mjs'
import { callNoWait, callTrace, callFunLog } from '../src/_check.mjs'
import { flush } from './tools/until.mjs'


//unit-callNoWait: 呼叫使用端函數而不等待其結果(R-PW-NOWAIT; 行為同wsemi pm2resolve): 同步呼叫, 同步拋錯與非同步失敗皆忽略, 只有then之物件不啟動


//collect, 執行f並收集其後未處理之拒絕; 期間移開測試框架自己之監聽(會重發同一事件而重複計入), 結束後還原
let collect = async (f) => {
    let got = []
    let saves = process.listeners('unhandledRejection')
    process.removeAllListeners('unhandledRejection')
    process.on('unhandledRejection', (err) => got.push(err))
    try {
        await f()
        await flush()
        await flush()
    }
    finally {
        process.removeAllListeners('unhandledRejection')
        for (let s of saves) {
            process.on('unhandledRejection', s)
        }
    }
    return got
}

//mkThen, 只有then之物件(如查詢建構器: 被呼叫then才開始執行), 記錄then被讀取之次數
let mkThen = (log) => ({
    get then() {
        log.push('then')
        return () => {}
    },
})


describe('unit-callNoWait', function() {

    //兩個出口: onTrace(事件)與funLog
    let sites = {
        callTrace: (f) => callTrace(f, { type: 'x' }),
        callFunLog: (f) => callFunLog(f, 'label', { a: 1 }, 'detail'),
        callNoWait: (f) => callNoWait(f, 1, 2),
    }

    for (let [name, call] of Object.entries(sites)) {

        it(`${name}: 於呼叫當下同步執行, 引數原樣, 不帶接收者, 回傳undefined`, function() {
            let got = []
            let f = function(...args) {
                got.push([this, args])
                return 'r'
            }
            assert.deepEqual(call(f), undefined)
            assert.deepEqual(got, [[undefined, { callTrace: [{ type: 'x' }], callFunLog: ['label', { a: 1 }, 'detail'], callNoWait: [1, 2] }[name]]])
        })

        it(`${name}: 同步拋錯忽略(含拋出null)`, function() {
            for (let v of [new Error('x'), null, undefined]) {
                call(() => {
                    throw v
                })
            }
        })

        it(`${name}: 非同步失敗不成為未處理之拒絕(async函數、他領域之Promise、帶then之函數); 對照: 直接呼叫者會`, async function() {
            let fs = [
                async () => {
                    throw new Error('async')
                },
                () => vm.runInNewContext('Promise.reject(new Error("realm"))'),
                () => Object.assign(() => {}, { then: (ok, bad) => Promise.reject(new Error('fn')).then(ok, bad) }),
            ]
            for (let f of fs) {
                assert.deepEqual(await collect(() => call(f)), [])
            }
        })

        it(`${name}: 只有then之物件視為一般回傳值, 不讀取其then(不啟動)`, async function() {
            let log = []
            let errs = await collect(() => call(() => mkThen(log)))
            assert.deepEqual([log, errs], [[], []])
        })

        it(`${name}: 回傳值判定時拋錯者(已撤銷之Proxy、標籤為Promise而無可用之then)忽略`, function() {
            let rv = Proxy.revocable({}, {})
            rv.revoke()
            call(() => rv.proxy)
            call(() => ({ [Symbol.toStringTag]: 'Promise' }))
            call(() => Object.assign(() => {}, { subscribe() {}, then: 1 }))
        })

    }

    it('對照: 未掛上處置之失敗會被收集到(收集器有效)', async function() {
        let errs = await collect(() => {
            Promise.reject(new Error('bare'))
        })
        assert.deepEqual(errs.map((err) => err.message), ['bare'])
    })

    it('帶subscribe之函數不視為Promise, 不呼叫其then', function() {
        let n = 0
        callNoWait(() => Object.assign(() => {}, {
            subscribe() {},
            then() {
                n++
            },
        }))
        assert.deepEqual(n, 0)
    })

    it('帶then而不帶subscribe之函數視為Promise: 掛上失敗之處置一次', function() {
        let got = []
        callNoWait(() => Object.assign(() => {}, {
            then(...a) {
                got.push([a.length, a[0], typeof a[1]])
            },
        }))
        assert.deepEqual(got, [[2, null, 'function']])
    })

    it('入口之接線: launchChromium之onTrace、funLog三種回傳值皆不影響啟動結果, 事件次序不變', async function() {
        let restore = wpw.setBrowserTypeForTest({
            launch: async () => {
                throw new Error('x')
            },
        })
        let log = []
        let rets = {
            throw: () => {
                throw new Error('sync')
            },
            reject: async () => {
                throw new Error('async')
            },
            then: () => mkThen(log),
        }
        try {
            for (let [k, ret] of Object.entries(rets)) {
                let evs = []
                let errs = await collect(() => assert.rejects(wpw.launchChromium({
                    onTrace: (e) => {
                        evs.push(e.type)
                        return ret()
                    },
                    funLog: (label) => {
                        evs.push(label)
                        return ret()
                    },
                }), (err) => err.code === 'E_LAUNCH'))
                assert.deepEqual([k, evs, errs], [k, ['launch-options', 'launch-error'], []])
            }
        }
        finally {
            restore()
        }
        assert.deepEqual(log, [])
    })

})
