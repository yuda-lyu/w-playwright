import { spawn } from 'child_process'
import { parseCommon, getKey, optTimer, warnInvalid } from './_check.mjs'
import { pids, raceLimit, isConnected, watchDisconnected } from './_browserProc.mjs'
import { killTree } from './_install.mjs'


//closings, 各瀏覽器進行中之close()(Promise, 解析為是否已關閉); 完成後移除. 同時之呼叫共用一次, 不對卡住之瀏覽器重複呼叫close()
let closings = new WeakMap()

//kills, 各瀏覽器之強制結束(Promise, 解析為結果字串); 不移除, 故同一瀏覽器只結束一次
let kills = new WeakMap()


/**
 * 關閉瀏覽器, 回傳Promise, 解析為是否已關閉: close()成功, 或失敗而已斷線; 不reject
 */
function closeOnce(browser) {
    let core = async () => {
        try {
            await browser.close()
            return true
        }
        catch (err) {
            return isConnected(browser) === false
        }
    }
    if (!closings.has(browser)) {
        let pm = core()
        closings.set(browser, pm)
        pm.then(() => closings.delete(browser))
    }
    return closings.get(browser)
}


/**
 * 樹狀結束瀏覽器之主行程並確認斷線, 回傳結果字串: 指令成功者為'killed'(已斷線)或'unconfirmed'(限時內未見斷線); 指令失敗者為'gone'(已自行斷線)或'failed'
 */
async function killBrowser(browser, pid, timeProbe, { spawn: sp = spawn, platform = process.platform, kill = (id, sig) => process.kill(id, sig) }) {
    let w = watchDisconnected(browser)
    let ok = await killTree({ pid, kill: (sig) => kill(pid, sig) }, platform, sp, kill, timeProbe)
    let isOff = isConnected(browser) === false || await raceLimit(w.pm, timeProbe, false)
    w.off()
    if (isOff) {
        return ok ? 'killed' : 'gone'
    }
    return ok ? 'unconfirmed' : 'failed'
}


/**
 * closeBrowser之本體
 *
 * @param {Object} [deps] 內部: 測試注入{ spawn, platform, kill }
 */
async function closeBrowserCore(browser, opt, deps = {}) {
    let st = parseCommon(opt, 'closeBrowser')
    let timeClose = optTimer(st, 'timeClose', 10000)
    let timeProbe = optTimer(st, 'timeProbe', 5000)

    //pid, 只認由getBrowserPid自本瀏覽器取得者; null(getBrowserPid取不到)視為未給, 不提示
    let e = getKey(st, 'pid')
    let isOwn = e.given && e.ok && e.v === pids.get(browser)
    if (e.given && !isOwn) {
        warnInvalid(st, st.fn, 'pid', 'the result of getBrowserPid for this browser', 'none')
    }

    //非物件者沒有可關閉之瀏覽器(如啟動失敗而仍為null), 亦不能作WeakMap之鍵
    if (Object(browser) !== browser) {
        return 'no-pid'
    }

    //關閉, 期間斷線即視為已關閉: Playwright之close()於斷線後仍等行程結束與刪除暫存設定檔才返回, 負載高時可逾10秒
    let w = watchDisconnected(browser)
    let closed = await raceLimit(Promise.race([w.pm, closeOnce(browser)]), timeClose, false)
    w.off()
    if (closed) {
        return 'closed'
    }

    //只於仍連線時才結束行程: 行程仍在時系統不會將其識別碼配給他人, 已斷線或判不出者則可能已配給他人
    if (!isOwn) {
        return 'no-pid'
    }
    let c = isConnected(browser)
    if (c !== true) {
        return c === false ? 'gone' : 'unverified'
    }
    if (!kills.has(browser)) {
        kills.set(browser, killBrowser(browser, e.v, timeProbe, deps))
    }
    return kills.get(browser)
}


/**
 * 限時關閉瀏覽器, 卡住者結束其行程; 不拋錯, 故可置於finally而不蓋掉原錯誤
 *
 * 於opt.timeClose內關閉, 逾時或失敗而仍連線者, 以opt.pid樹狀結束其行程, 再等其斷線. 結果:
 * - 'closed': 已關閉(close()失敗或未返回, 而連線已斷者亦是)
 * - 'killed': 已結束行程, 且已斷線
 * - 'unconfirmed': 已結束行程, 但限時內未見斷線
 * - 'failed': 結束行程之指令失敗或逾時, 仍連線
 * - 'no-pid': 沒有可用之opt.pid, 未結束任何行程
 * - 'gone': 於結束行程之前(或指令失敗時)已斷線, 未結束任何行程
 * - 'unverified': 判不出是否仍連線, 未結束任何行程
 *
 * 只在瀏覽器仍連線, 且opt.pid為getBrowserPid自同一個瀏覽器物件取得者時才結束行程: 行程結束後, 其識別碼會由系統配給他人
 *
 * 對同一瀏覽器重複或同時呼叫時, 各自得結果字串, 行程只結束一次(結束後仍未斷線者, 再次呼叫不另行結束, 得前次之結果)
 *
 * 只用於本機啟動之Chromium系瀏覽器(launchChromium之結果). 耗時至多約opt.timeClose加兩倍opt.timeProbe
 *
 * @param {Object} browser 輸入Playwright之Browser(不是BrowserContext), 無效者得'no-pid'
 * @param {Object} [opt={}] 輸入設定物件(一般物件; 其他型別視為未給)
 * @param {Number} [opt.pid] 輸入主行程識別碼, 為getBrowserPid自同一瀏覽器取得之結果(須於瀏覽器仍可回應時先取得), 其他之值視為未給, 卡住時得'no-pid'
 * @param {Number|String} [opt.timeClose=10000] 輸入關閉之上限毫秒(有效數字, 0~2147483647, 數字字串轉值後使用; 0表不限, 卡住時即不返回), 無效時用預設10000
 * @param {Number|String} [opt.timeProbe=5000] 輸入結束行程之指令與其後等待斷線各自之上限毫秒(同上; 0表不限), 無效時用預設5000
 * @param {Boolean} [opt.debug=false] 輸入是否提示非預期之輸入(布林)
 * @param {Function} [opt.funLog] 輸入提示出口函數(label, safe, detail), 未給時提示走console.warn
 * @returns {Promise} 回傳Promise, resolve回傳結果字串, 不reject
 * @example
 *
 * import wpw from 'w-playwright'
 *
 * let browser = await wpw.launchChromium()
 * let pid = await wpw.getBrowserPid(browser)
 * try {
 *     let page = await browser.newPage()
 *     await page.setContent('<div>ok</div>')
 * }
 * finally {
 *     let r = await wpw.closeBrowser(browser, { pid, timeClose: 10000 })
 *     console.log(r)
 *     // => closed
 * }
 *
 */
async function closeBrowser(browser, opt) {
    return closeBrowserCore(browser, opt)
}


export default closeBrowser
export {
    closeBrowserCore
}
