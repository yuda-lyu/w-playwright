import { runLaunch } from './_launchCore.mjs'


/**
 * 以Playwright啟動Chromium系瀏覽器(經本套件之合併參數; 唯一之非持久啟動入口)
 *
 * 順序: 快照opt → 環境檢查(PWDEBUG為inspector模式、SELENIUM_REMOTE_URL有值即E_ENV) → playwright-core實裝版本≠內附表即E_PW_VERSION →
 * 登入守門(環境變數W_PLAYWRIGHT_LOGON_GUARD開啟且種類非headless shell時; 有setBrowserTypeForTest之替身時不於此檢查, 改於其next()、next(o)真啟動前檢查一次) → 合併(getChromiumLaunchOptions之同一實作) → chromium.launch(或setBrowserTypeForTest之替身) →
 * 受管瀏覽器缺檔時: autoInstall為true則安裝一次再啟動一次(安裝同ensureChromium: 標記檔在而執行檔不在者, 刪除標記檔後再裝一次; 有整體上限opt.installTimeout, 預設INSTALL_BUDGET_MS=15分鐘), 否則E_BROWSER_MISSING →
 * 最終成功取得之瀏覽器依序套onBrowserCreated註冊之鉤子(每次啟動各一次; 與setBrowserTypeForTest之替換正交)
 *
 * 失敗一律reject固定詞彙之Error並帶code(E_ENV、E_PW_VERSION、E_LOGON_GUARD、E_BROWSER_MISSING、E_LAUNCH_TIMEOUT、E_LAUNCH、E_INSTALL、E_LAUNCH_HOOK);
 * Playwright之原錯誤(含完整命令列)不附於對外錯誤, 只交opt.funLog('launch-error', { fn, code }, 原錯誤)
 *
 * @param {Object} [opt={}] 輸入設定物件(一般物件; 其他型別視為未給), 為chromium.launch之選項加上本套件自用鍵; 未宣告之鍵原樣轉傳由Playwright檢查(其拒絕經E_LAUNCH)
 * @param {Array} [opt.args=[]] 輸入瀏覽器參數陣列(選項陣列, 元素為以-開頭之開關字串; 規則見getChromiumLaunchOptions), 無效時視為[]
 * @param {Array} [opt.ignoreDefaultArgs=[]] 輸入要去掉之Playwright預設參數陣列(選項陣列, 元素為非空字串; true不收), 無效時視為[]
 * @param {Boolean} [opt.headless=true] 輸入是否無頭(布林), 無效時用預設true; 無頭且未給通道與執行檔時使用headless shell
 * @param {String} [opt.channel] 輸入通道(列舉字串: 'chromium'、'chrome-for-testing'、'chrome'、'chrome-beta'、'chrome-dev'、'chrome-canary'、'msedge'、'msedge-beta'、'msedge-dev'、'msedge-canary'), 無效時視為未給
 * @param {String} [opt.executablePath] 輸入執行檔路徑(非空字串), 無效時視為未給
 * @param {String|Boolean} [opt.lang] 輸入啟動語系(語系字串如'en-US'、'zh-TW'; 或false表不補--lang), 未給或無效時用主機系統語系(Chromium 159起不再繼承主機語系, 本套件補--lang以恢復; 取不到則不補); args已含--lang者以args為準; 規則見getChromiumLaunchOptions
 * @param {Boolean} [opt.autoInstall=false] 輸入受管瀏覽器缺檔時是否自動安裝一次(布林), 無效時用預設false
 * @param {Boolean} [opt.installDeps=false] 輸入Linux缺系統相依時是否安裝相依一次再啟動一次(布林; 只用於受管之瀏覽器, 且離開原因為找不到動態函式庫者; 以apt-get安裝, 須為root或可免密碼使用sudo, 否則reject E_INSTALL; 同一執行緒之同一份套件內共用一次進行中之安裝, 跨執行緒〔worker_threads〕、跨行程、依賴樹內之多份本套件間不協調, 並行前先執行一次ensureChromium({ installDeps: true })並等其完成; 與autoInstall各自獨立), 無效時用預設false
 * @param {Number|String} [opt.installTimeout=900000] 輸入autoInstall之整體安裝上限毫秒(有效數字, 0~2147483647, 數字字串轉值後使用; 0表不限, 須明確給0才不限, 負者(含-0)與過小而轉值後為0之字串皆無效; 受管瀏覽器與系統相依之各次安裝共用), 逾時即結束安裝子行程樹並reject E_INSTALL(時限到期與安裝結束以先處理到者為準, 見ensureChromium; 一般使用者經sudo安裝系統相依者, apt-get可能仍在背景完成, 請等其結束再試), 無效時用預設(INSTALL_BUDGET_MS, 15分鐘); 多行程並行時後到者等Playwright安裝目錄鎖之時間亦在此上限內
 * @param {Boolean} [opt.debug=false] 輸入是否提示非預期之輸入(布林)
 * @param {Function} [opt.funLog] 輸入診斷出口函數(label, safe, detail): 'warn'(提示)、'launch-error'(原錯誤)、'hook-error'(onBrowserCreated之鉤子之原錯誤)、'install-output'、'install-error'
 * @param {Function} [opt.onTrace] 輸入觀察回調(同步呼叫, 拋錯與rejection皆忽略), 事件{ type }: 'launch-options'、'env-reject'、'version-reject'、'logon-reject'、'install-start'、'install-join'(加入進行中之系統相依安裝)、'install-download'(開始下載一個項目)、'install-done'、'install-fail'、'browser-hook'、'browser-hook-failed'
 * @returns {Promise} 回傳Promise, resolve回傳Playwright之Browser, reject回傳帶code之Error
 * @example
 *
 * import wpw from 'w-playwright'
 *
 * let browser = await wpw.launchChromium({ headless: true })
 * let page = await browser.newPage()
 * await page.setContent('<div>ok</div>')
 * await browser.close()
 *
 */
async function launchChromium(opt) {
    return runLaunch(opt, 'launchChromium')
}


export default launchChromium
