import { chromium } from '../../src/_pw.mjs'


/**
 * 以替身取代真BrowserType(playwright-core之chromium)之兩個啟動方法執行f, 結束後還原: 替身之next()與無替身之啟動皆不起真瀏覽器
 *
 * @param {Function} real 輸入替身, 傳入(入口名'launch'或'persistent', 選項, 持久入口之設定檔資料夾), 回傳瀏覽器或拋錯
 * @param {Function} f 輸入要執行之函數, 其所起之啟動須於其完成前結束
 * @returns {Promise} 回傳Promise, resolve回傳f之結果
 */
async function withReal(real, f) {
    chromium.launch = async (o) => real('launch', o)
    chromium.launchPersistentContext = async (d, o) => real('persistent', o, d)
    try {
        return await f()
    }
    finally {
        //兩者原為原型上之方法, 刪去自有鍵即還原
        delete chromium.launch
        delete chromium.launchPersistentContext
    }
}


export {
    withReal
}
