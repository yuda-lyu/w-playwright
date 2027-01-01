import { parseCommon, optTimer, callNoWait } from './_check.mjs'
import { pids, raceLimit } from './_browserProc.mjs'


/**
 * 經瀏覽器自身之CDP連線讀取其主行程識別碼; 讀不到或不是1至2147483647之整數者回null, 連線失敗者拋錯
 */
async function readPid(browser) {
    let cdp = await browser.newBrowserCDPSession()
    try {
        let { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
        let { id } = processInfo.find((v) => v.type === 'browser')
        return Number.isInteger(id) && id > 0 && id <= 2147483647 ? id : null
    }
    finally {
        callNoWait(() => cdp.detach())
    }
}


/**
 * 取得瀏覽器之主行程識別碼(pid), 供closeBrowser於瀏覽器卡住時結束其行程; 不拋錯
 *
 * 須於瀏覽器仍可回應時(啟動後隨即)取得: 卡住後CDP亦不回應. 所得者只用於同一個瀏覽器物件(closeBrowser只認由本函數自該瀏覽器取得者)
 *
 * 只用於本機啟動之Chromium系瀏覽器(launchChromium之結果): 連到他機之瀏覽器者, 所得為他機之識別碼
 *
 * @param {Object} browser 輸入Playwright之Browser(不是BrowserContext), 無效者得null
 * @param {Object} [opt={}] 輸入設定物件(一般物件; 其他型別視為未給)
 * @param {Number|String} [opt.timeProbe=5000] 輸入取得之上限毫秒(有效數字, 0~2147483647, 數字字串轉值後使用; 0表不限, 瀏覽器無回應時即不返回), 無效時用預設5000
 * @param {Boolean} [opt.debug=false] 輸入是否提示非預期之輸入(布林)
 * @param {Function} [opt.funLog] 輸入提示出口函數(label, safe, detail), 未給時提示走console.warn
 * @returns {Promise} 回傳Promise, resolve回傳識別碼(正整數), 取不到、逾時或browser無效者為null; 不reject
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
 *     await wpw.closeBrowser(browser, { pid })
 * }
 *
 */
async function getBrowserPid(browser, opt) {
    let st = parseCommon(opt, 'getBrowserPid')
    let timeProbe = optTimer(st, 'timeProbe', 5000)
    let pid = await raceLimit(readPid(browser).catch(() => null), timeProbe, null)
    if (pid !== null) {
        pids.set(browser, pid)
    }
    return pid
}


export default getBrowserPid
