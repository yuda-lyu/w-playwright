//_browserProc, 瀏覽器連線與主行程之共用部分(內部; getBrowserPid、closeBrowser用)


//pids, 各瀏覽器物件經其自身之CDP連線取得之主行程識別碼; 強制結束只認此表所記者: 他處得來之數字無從確認屬於該瀏覽器
let pids = new WeakMap()


/**
 * 限時等待: ms毫秒內未完成者得def(0表不限); pm須不reject
 */
function raceLimit(pm, ms, def) {
    return new Promise((resolve) => {
        let t = ms > 0 ? setTimeout(() => resolve(def), ms) : null
        pm.then((v) => {
            clearTimeout(t)
            resolve(v)
        })
    })
}


/**
 * 瀏覽器是否仍與本行程連線: true、false, 判不出(無isConnected、拋錯)回null
 */
function isConnected(browser) {
    try {
        return browser.isConnected() === true
    }
    catch (err) {
        return null
    }
}


/**
 * 掛上斷線(disconnected)之監聽, 回傳{ pm, off }: pm於斷線時resolve為true, off移除監聽(不拋錯); 掛不上者pm不完成
 */
function watchDisconnected(browser) {
    let fn = null
    let pm = new Promise((resolve) => {
        fn = () => resolve(true)
    })
    try {
        browser.on('disconnected', fn)
    }
    catch (err) {}
    let off = () => {
        try {
            browser.off('disconnected', fn)
        }
        catch (err) {}
    }
    return { pm, off }
}


export {
    pids,
    raceLimit,
    isConnected,
    watchDisconnected
}
