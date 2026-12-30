import { parseCommon, optS3, optB1, optTimer } from './_check.mjs'
import { runInstall, budgetLeft } from './_install.mjs'
import { INSTALL_BUDGET_MS } from './installBudget.mjs'


//KINDS, 可安裝之受管瀏覽器種類
let KINDS = ['headless-shell', 'chromium']


/**
 * ensureChromium之本體(內部; deps供測試注入{ spawn, platform, execPath, cliPath, env, kill, now, getManaged }; now為取現在時刻之函數, 供驗證各子行程共用預算之剩餘; getManaged為取受管瀏覽器位置之函數, 傳入種類)
 */
async function ensureChromiumCore(opt, deps = {}) {
    let st = parseCommon(opt, 'ensureChromium')
    st.fn = 'ensureChromium'
    let kind = optS3(st, 'kind', KINDS, 'headless-shell')
    let installDeps = optB1(st, 'installDeps', false)
    let timeout = optTimer(st, 'timeout', INSTALL_BUDGET_MS)
    let platform = deps.platform || process.platform
    let now = deps.now || Date.now

    let t0 = now()
    await runInstall(kind, st, timeout, deps)

    if (installDeps && platform === 'linux') {
        await runInstall('deps', st, budgetLeft(timeout, t0, now), deps)
    }

    return { kind }
}


/**
 * 安裝Playwright受管之瀏覽器(本套件所依之playwright-core指定之版本), 已安裝者Playwright不重複下載
 *
 * 以process.execPath執行本套件所依之playwright-core之cli.js(install --no-remove --only-shell|--no-shell chromium), 子行程隱藏視窗;
 * 瀏覽器目錄固定為本模組載入時Playwright所採用者(PLAYWRIGHT_BROWSERS_PATH須於載入前設定, 執行期改動不生效);
 * 不移除本機其他Playwright版本之瀏覽器(--no-remove); 下載由Playwright自CDN取得, 其完整性檢查為檔案大小(Content-Length)、解壓與標記檔, 無雜湊校驗
 *
 * 安裝結束後核對該種類之執行檔: 瀏覽器資料夾之標記檔(INSTALLATION_COMPLETE)在而執行檔不在者(被刪、離線複製漏檔; Playwright因標記而略過下載), 刪除該標記檔後於剩餘時限內再執行一次安裝(重新下載), 仍不在者reject E_INSTALL; 多個行程同時遇到此情形者只下載一次;
 * 受管瀏覽器之安裝不共用: 同時呼叫者各起一個子行程, 由Playwright之安裝目錄鎖協調, 先失敗者釋鎖後另一者接著嘗試
 *
 * 整體有時限: 預設INSTALL_BUDGET_MS(15分鐘; 見主檔之同名常數與其推導), 自呼叫時起算, 受管瀏覽器(含再裝)與Linux系統相依之各子行程共用此上限;
 * 時限到期與安裝結束以先處理到者為準: 先處理到安裝成功結束者以成功回報, 即使回調已用完時限; onTrace、funLog之回調同步占住執行緒而超過時限者, 安裝於其間完成亦可能以逾時回報(再呼叫一次即因已安裝而不重新下載), 故回調應儘快返回;
 * 多個行程同時安裝時, 後到者等候Playwright安裝目錄鎖之時間亦在此上限內(該鎖之等候發生於子行程內)
 *
 * 系統相依之安裝於同一執行緒之同一份套件內共用一次進行中者(含啟動時所觸發者; 時限各自計算); 跨執行緒(worker_threads)、跨行程、依賴樹內之多份本套件間不協調: 後到者之apt-get update可使先到者之安裝失敗, 可能全部失敗, 故多個執行緒或行程並行前先執行一次本函數並等其完成;
 * 一般使用者經sudo安裝者, 逾時後apt-get可能仍在背景完成(無權限結束以root執行者), 其未結束前再次安裝會互相干擾, 兩者皆可能失敗, 請等其結束再試; root安裝者於dpkg階段逾時, 須先執行dpkg --configure -a才能再安裝(本套件不代為執行)
 *
 * @param {Object} [opt={}] 輸入設定物件(一般物件; 其他型別視為未給)
 * @param {String} [opt.kind='headless-shell'] 輸入種類(列舉字串: 'headless-shell'為無頭預設所用、'chromium'為有頭或channel:'chromium'所用之完整Chromium), 無效時用預設
 * @param {Boolean} [opt.installDeps=false] 輸入是否另安裝Linux系統相依(布林; install-deps, 以apt-get安裝, 須為root或可免密碼使用sudo; 失敗之原因由funLog之'install-output'得知; 非Linux不執行), 無效時用預設false
 * @param {Number|String} [opt.timeout=900000] 輸入整體逾時毫秒(有效數字, 0~2147483647, 數字字串轉值後使用; 0表不限, 須明確給0才不限: 負者(含-0與字串'-0')、過小而轉值後為0之字串如'1e-999'皆無效), 逾時即結束安裝子行程樹並reject, 無效時用預設(INSTALL_BUDGET_MS, 15分鐘)
 * @param {Boolean} [opt.debug=false] 輸入是否提示非預期之輸入(布林)
 * @param {Function} [opt.funLog] 輸入診斷出口函數(label, safe, detail): 'warn'、'install-output'(子行程輸出)、'install-error'({ kind, exitCode }與原錯誤: 無法啟動安裝者exitCode為-1; 標記檔讀不到身分、取不走、放不回或刪不掉者為0, 不因此失敗)
 * @param {Function} [opt.onTrace] 輸入觀察回調, 事件{ type }: 'install-start'(開始一次安裝; 安裝程式檔不存在或讀不到者不起子行程, 隨即install-fail)、'install-join'(加入進行中之系統相依安裝, 取代install-start)、'install-download'(開始下載一個項目, 另帶name與revision; 重試各一件; 環境變數npm_config_loglevel為silent、error、warn時無此事件)、'install-done'、'install-fail'(皆帶kind; fail另帶exitCode: 逾時、無法啟動、由訊號結束者為-1, 安裝完成而執行檔不在者為0, 其後再裝者另有一次'install-start', 執行檔於其間已由他行程裝好者則無後續事件而成功)
 * @returns {Promise} 回傳Promise, resolve回傳{ kind }, reject回傳code為E_INSTALL之Error(固定詞彙, 不附子行程輸出; 依種類以'browser installation'或'system dependencies installation'起, 分辨無法啟動、以離開碼失敗〔受管瀏覽器於輸出確為下載失敗時載明〕、由訊號結束、逾時、完成而執行檔不在; 全文見README)
 * @example
 *
 * import wpw from 'w-playwright'
 *
 * await wpw.ensureChromium() //安裝headless shell
 * await wpw.ensureChromium({ kind: 'chromium' }) //安裝完整Chromium(有頭或channel:'chromium')
 *
 */
async function ensureChromium(opt) {
    return ensureChromiumCore(opt)
}


export default ensureChromium
export {
    KINDS,
    ensureChromiumCore
}
