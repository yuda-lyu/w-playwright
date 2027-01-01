import assert from 'assert/strict'
import wpw from '../src/WPlaywright.mjs'


//api-closeBrowser: 以真headless shell驗getBrowserPid、closeBrowser(R-PW-CLOSE): 只關閉、結束本檔所起之瀏覽器
//逐格之行為(各種失敗、時限、無效值)於unit-closeBrowser以替身驗證


//isAlive, 行程是否仍在
let isAlive = (pid) => {
    try {
        process.kill(pid, 0)
        return true
    }
    catch (err) {
        return false
    }
}

//untilGone, 等各行程皆結束(結束指令與斷線之後, 系統回收行程仍需片刻); 不結束者由mocha逾時收掉
let untilGone = async (pids) => {
    while (pids.some(isAlive)) {
        await new Promise((resolve) => setTimeout(resolve, 50))
    }
}


describe('api-closeBrowser', function() {

    //斷言失敗時仍關閉所起之瀏覽器(刪去案內取代之close, 即用回原方法)
    let opened = []
    afterEach(async function() {
        for (let b of opened) {
            delete b.close
            await b.close()
        }
        opened = []
    })

    //launch, 起瀏覽器並取得主行程與其全部子行程之識別碼(自瀏覽器之CDP)
    let launch = async () => {
        let browser = await wpw.launchChromium({ headless: true })
        opened.push(browser)
        let pid = await wpw.getBrowserPid(browser)
        await browser.newPage()
        let cdp = await browser.newBrowserCDPSession()
        let { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
        let pids = processInfo.map((v) => v.id)
        assert.ok(pids.includes(pid) && pids.length > 1 && pids.every(isAlive), String(pids))
        return { browser, pid, pids }
    }

    it('可正常關閉者: closed, 行程皆已結束; 再次呼叫仍為closed', async function() {
        let { browser, pid, pids } = await launch()
        assert.deepEqual(await wpw.closeBrowser(browser, { pid }), 'closed')
        await untilGone(pids)
        assert.deepEqual(await wpw.closeBrowser(browser, { pid }), 'closed')
        assert.deepEqual(await wpw.getBrowserPid(browser), null)
    })

    it('close()永不返回者: 逾timeClose即樹狀結束, 得killed, 行程皆已結束; 沒有pid者不結束', async function() {
        let { browser, pid, pids } = await launch()
        browser.close = () => new Promise(() => {})
        assert.deepEqual(await wpw.closeBrowser(browser, { timeClose: 100 }), 'no-pid')
        assert.deepEqual([browser.isConnected(), isAlive(pid)], [true, true])
        assert.deepEqual(await wpw.closeBrowser(browser, { pid, timeClose: 100, timeProbe: 30000 }), 'killed')
        assert.deepEqual(browser.isConnected(), false)
        await untilGone(pids)
    })

})
