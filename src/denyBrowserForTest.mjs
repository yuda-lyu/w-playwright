import { pushDenial, removeDenial } from './_launchCore.mjs'


/**
 * 測試接縫: 一律拒絕啟動瀏覽器, 供不得起真瀏覽器之測試於開頭掛上, 回傳還原函數與已拒絕次數之取得函數
 *
 * 裝上後, 沒有setBrowserTypeForTest之替身時, launchChromium、launchChromiumPersistent皆以固定詞彙之錯誤reject(code為E_BROWSER_DENIED), 不讀登入守門、不安裝(給autoInstall、installDeps亦然)、不啟動
 * - 恆在全部替身之下(不論先後): 有替身者照常由替身處理, 替身全部還原後即由本層拒絕, 而不是啟動真的瀏覽器
 * - 替身之next()、next(o)為明確要求真啟動, 不經本層
 * - 不影響ensureChromium(明確要求安裝)
 * - 環境檢查(E_ENV)、版本檢查(E_PW_VERSION)與userDataDir之檢測(E_ARG)先於本層, 因此失敗者亦未啟動, 但不計入次數
 * - 重複呼叫各為獨立之一層: 任一層未還原即仍拒絕, 各層之次數為該層生效期間之拒絕次數; 還原函數只移除自己這一層(不論還原順序), 重複呼叫無作用, 還原後次數仍可取得
 * - 啟動函數於被呼叫之當下決定是否拒絕, 之後之裝上與還原不影響進行中之啟動
 *
 * 依賴樹有兩份本套件時只作用於呼叫者那一份
 *
 * @returns {Object} 回傳{ restore, denied }, restore為還原函數, denied為函數, 回傳本層已拒絕之次數
 * @example
 *
 * import wpw from 'w-playwright'
 *
 * let deny = wpw.denyBrowserForTest()
 * try {
 *     await wpw.launchChromium().catch((err) => console.log(err.code))
 *     // => E_BROWSER_DENIED
 *     console.log(deny.denied())
 *     // => 1
 * }
 * finally {
 *     deny.restore()
 * }
 *
 */
function denyBrowserForTest() {
    let entry = { n: 0 }
    pushDenial(entry)
    return {
        restore: () => removeDenial(entry),
        denied: () => entry.n,
    }
}


export default denyBrowserForTest
