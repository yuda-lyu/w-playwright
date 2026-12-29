# 累積經驗

本檔為執行工作時特有之累積經驗,留給後續之嘗試、執行與判斷,由agent自行編列、擴充與維護.過長時抽出舊者為`experience_<年月日>.md`,並於本檔註明何時抽出.

## 一、playwright-core 1.64.1 之實測(2026-11-13,實作輪 I1)

1. **持久啟動之命令列取不到 logger 紀錄**:`launchPersistentContext` 之 `logger` 選項只收到 `api` 類紀錄,收不到 `<launching>`(含完整命令列);CDP `Browser.getBrowserCommandLine` 須命令列有 `--enable-automation`,Playwright 1.64.1 未給而拒絕.可行作法:子行程以環境變數 `DEBUG=pw:browser` 啟動,Playwright 之 debugLogger 把 `<launching> <exe> <args>` 寫到 stderr,於子行程攔截 `process.stderr.write`(`test/tools/pwDriftProbe.mjs`).非持久啟動則用 `launchServer` 之 `server.process().spawnargs`.
2. **`playwright install` 預設會移除未被連結之他版瀏覽器**:CLI 有 `--no-remove`;本套件之安裝一律加,實裝 chromium-1248 後本機 1243、1254 仍在.
3. **`PWDEBUG` 等環境變數之讀法**:Playwright 之 `getFromENV(name)` 依序讀 `name`、`npm_config_<小寫>`、`npm_package_config_<小寫>`;`debugMode` 於模組初始化時快取.`playwright-core/lib/coreBundle`(package exports 有列)之 `utils.debugMode()` 可取 Playwright 實際採用之值,`registry.registryDirectory` 可取其瀏覽器目錄.
4. **`__testHook*` 選項**:伺服端只在 `PWTEST_UNDER_TEST` 時保留,但 `__testHookSeleniumRemoteURL` 會使 `launch` 改走 Selenium 路徑(不經 `ignoreDefaultArgs`),故一律自選項刪除.
5. **`channel` 之實際執行檔**:只有「無頭且未給 channel」用 headless shell;`channel: 'chromium'` 即使無頭也用完整 Chromium(會觸發 LogonUser).`chrome-for-testing` 為完整 Chromium 之別名.`channel: 'chromium-headless-shell'` 亦被 Playwright 接受,本套件依設計之 10 個通道全集不收.
6. **下載之完整性**:只有 Content-Length 之大小比對、解壓與標記檔,無雜湊.
7. **Edge 之 `chrome://version`**:以 `channel: 'msedge'` 啟動時 `page.goto('chrome://version')` 可用,`#variations-cmd-section` 同樣存在.
8. **Chromium 修剪引數之空白集合含 U+0085(NEL),JS 之 `trim` 不含**:`'--\u0085'` 經 Chromium(Windows)修剪成 `'--'`(開關終止符),其後之 `--remote-debugging-pipe` 等皆失效、啟動失敗(headless shell 實測);`'-- '` 亦然但 JS `trim` 會修剪故原規則已擋.故 args 之控制字元檢查須含 C1.
9. **Playwright 用戶端以 `{ ...this._playwright._defaultLaunchOptions, ...options }` 合併**(`coreBundle.js:64822`,Playwright Test 執行器會設此全域預設):本套件未輸出之鍵(如未給之 `channel`、`executablePath`)會被全域預設補上,使實際瀏覽器與本套件判定之種類不同;故輸出恆含此兩鍵(值 `undefined`).
10. **onTrace 等同步回調可在合併後改環境變數**:Playwright 於啟動時才讀 `SELENIUM_REMOTE_URL`、`PLAYWRIGHT_LEGACY_SCREENSHOT`,故檢查須在一切回調之後、呼叫 BrowserType 之前同步再做一次.

## 一之二、升至 playwright-core 1.65.1 之實測(2026-11-21,第 440 項)

1. **release notes 不載啟動開關之變動,以 `api-pwDrift` 與讀 `coreBundle.js` 為準**:1.65.0／1.65.1 之說明未提 `chromiumSwitches`,實際 disable 18 → 16 項、enable 1 → 2 項(逐項見帳本 R-PW-TABLE 之變更紀錄).`AutoDeElevate` 自 disable 清單消失,改以 `--do-not-de-elevate` 開關(`coreBundle.js` 之 `chromiumSwitches` 尾端).
2. **legacy 環境變數之語意隨表結構而變**:1.64.1 之 `PLAYWRIGHT_LEGACY_SCREENSHOT` 真值使唯一之 enable 項消失(整串省略);1.65.1 之 `enabledFeatures()` 為 `[legacy ? '' : 'CDPScreenshotNewSurface', 'SkipListAccountsWithoutGaiaCookies'].filter(Boolean)`,真值只去前者.只更新表而不改合併器時,legacy 下命令列出現兩串 `--enable-features`(Playwright 之餘項串＋呼叫端串),`api-pwDrift` 之隔離行程案實測轉紅(修前紅);修法為表增 `enableLegacyOmit`、`getDefaultEnableFeatures` 依之過濾.**表之鍵不只「清單」,還含「清單項是否隨環境變數省略」**.
3. **單元測試以具體功能名當「Playwright 預設 disable 之例」者,表一動即失效**:`Translate` 於 1.65.1 已不在預設;改用 `MediaRouter` 並於測試內以斷言驗其仍在表內(前提不成立即明確失敗,不靜默空過).
4. **持久啟動之 logger 於 1.65.1 仍只收 `api` 類紀錄**(2026-11-21 以 headless shell 實測),`<launching>` 之取法仍須 `DEBUG=pw:browser` 攔截 stderr.
5. **registry 之 Chrome／Edge 路徑與通道全集於 1.65.1 不變**(`_createChromiumChannel` 之前綴順序、後綴;10 個通道),`_findChrome.mjs` 之路徑表無須改.下載函式 `downloadFile` 仍只比 Content-Length 之大小(chunked 時不比)、無雜湊.
6. **1.64.1 下之守門實證(已被 1.65.1 下之結果取代,僅存史)**:Chrome 157.0.8103.78、Edge 157.0.4341.46、Chromium 156.0.8078.4(revision 1248),生效 disable 皆 19 項(＝18 項預設＋守門),增量皆 0.
7. **新瀏覽器之佔用**(Windows,`%LOCALAPPDATA%\ms-playwright`):`chromium_headless_shell-1255` 約 288 MB、`chromium-1255` 約 453 MB;`--no-remove` 使 1243、1248、1254 仍在,不自動回收舊 revision.
8. **需帶環境變數啟動 node 腳本時**:Git Bash 下 `cmd /c "set X=1&& node …"` 之 `/c` 會被 MSYS 轉成 `C:/` 而開出互動式 cmd 空轉(不會執行目標腳本、離開碼 0);改以一支 `.mjs` 於內部設 `process.env` 後 `await import()` 目標腳本.
9. **`npm i <套件>@<版> --save-exact` 之副作用**:同時把 `package-lock.json` 之 `version` 對齊 `package.json`,並於 `package.json` 末尾補換行;皆非人為改版號.

## 一之三、啟動語系(2026-11-21,第 585 項)

1. **Chromium 159 不再繼承主機系統語系**(應用程式語系預設 en-US;156 繼承):影響 generic 字族之字型與行高,不只 `navigator.language`;Playwright context 之 `locale` 只改 `navigator.language`.`--lang=<語系>` 補回(兩種修訂雙向實測,見第 440 項之調查報告;本輪於 revision 1255 重現:預設 zh-TW／微軟正黑體／14px 拉丁字 31.55×19,`lang:false` 為 en-US／Arial／29.56×16,中文字 Microsoft YaHei).
2. **量測法**:CDP `CSS.getPlatformFontsForNode`(須 `DOM.enable`、`CSS.enable`、`DOM.getDocument`、`DOM.querySelector`)取實際用於節點之字型;`familyName` 為**在地化名稱**(繁中主機回 `微軟正黑體`,不是 `Microsoft JhengHei`),比對須兩者皆收.
3. **Chromium 會正規化語系**:`--lang=ja-JP` 之 `navigator.language` 為 `ja`;故真瀏覽器測試之預期值不寫「等於傳入字串」,改比「與呼叫端自給同一 `--lang` 之結果逐項相同」(`api-lang` 之 `callerHost`),並只在 `zh-TW` 主機硬比字串.
4. **預設行為依主機環境者,既有測試須固定環境**:新增預設後,斷言 `args` 完整內容之三檔(`unit-mergeFeatures`、`unit-opt`、`unit-setBrowserTypeForTest`)共 17 案隨主機語系而紅(補入一個 `--lang`);處置為於 `before` 令系統語系取不到(`test/tools/sysLang.mjs` 之 `muteSysLang`,取代 `Intl.DateTimeFormat`),斷言本身不動.`Intl` 於 Windows 之 Node 取自作業系統,環境變數 `LANG`／`LC_ALL` 不影響,故子行程法無效,只能取代 `Intl.DateTimeFormat`(本套件每次合併時才讀,不快取,故可取代).
5. **`opt.lang` 採單一選項(字串或 `false`)**而非「`lang`＋布林」兩選項:三態(指定／關閉／預設)一個鍵即足,無矛盾組合;無效值依 K3 視為未給(取系統語系)並提示.`args` 與 `opt.lang` 並存時 `args` 為準(原樣保留,呼叫端最明確之低階寫法),`debug` 時提示.
6. **`api-pwDrift` 之真命令列**:Playwright 1.65.1 本身不帶 `--lang`(基準命令列無 lang 開關,已加斷言;升版若自帶即轉紅,合併規則須重議);「呼叫端優先」做成**不補**(全命令列之 lang 開關即呼叫端所給者),不依賴 Chromium 對重複同名開關之取捨(未驗證).
7. **eslint 兩點**:`no-lone-blocks`(區塊內無 `let` 宣告即為多餘)、`no-mixed-operators`(`a && b || c && d` 須加括號).

## 一之四、安裝預算與啟動後鉤子(排程第 636 項,2026-11-26)

1. **安裝之並行只靠 Playwright 之安裝目錄鎖**(本套件無跨行程鎖;讀碼 `lib/coreBundle.js` `registry.install`):`lock(registryDirectory, { retries: { retries: 20, factor: 1.27579 }, lockfilePath: '<瀏覽器目錄>/__dirlock' })`,`retry` 套件預設 `minTimeout` 1000、不隨機 → 退避總和 **469.5 秒**(以其 `retry.timeouts` 計得;最後一次等 102 秒);鎖 `stale` 預設 10 秒(修改時間早於「現在－10 秒」即殘留、可接手).**實測**(2026-11-26,空的 `PLAYWRIGHT_BROWSERS_PATH`＋自放 `__dirlock`):①鎖之修改時間設一小時後(持有中)→ 安裝子行程停在等鎖,逾預算被結束(`E_INSTALL` timed out);②設一小時前(殘留)→ 立即接手(約 1.7 秒進入下載);③持有中之鎖不放、預算給 15 分鐘 → 後到者於 **470.0 秒**後以離開碼 1 結束(`E_INSTALL`,`failed with exit code 1`),與 469.5 秒之計算相符.
2. **等鎖發生於安裝子行程之內**,預算計時涵蓋整個子行程 → 後到者之等候已計入同一預算,並行最壞為 1 倍(與 wsemi 之取得預算「先等他方、他方失敗才自行取得而最壞約 2 倍」不同:那邊等候與自行下載是兩段各自計時;本處是同一個子行程之一段計時).
3. **模擬「他方持有鎖」不必持續 touch**:`fs.utimesSync` 把 `__dirlock` 之修改時間設在未來即永不過期(`isLockStale` 以 `mtime < now - stale` 判);設過去即殘留.
4. **測試不得下載之保險**:`PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST` **優先於** `PLAYWRIGHT_DOWNLOAD_HOST`(`coreBundle.js` 之 `customHostOverride`),且設了即**取代**全部鏡像;故測試須兩者皆設為本機不可連之埠(`http://127.0.0.1:9`),才不受使用者環境之鏡像設定影響;萬一取得鎖亦只會下載失敗(離開碼 1).
5. **Playwright 之啟動逾時預設為 3 分鐘**(`DEFAULT_PLAYWRIGHT_LAUNCH_TIMEOUT = 3 * 60 * 1e3`,不是 30 秒;`utils` 未匯出,只能靜態抽取比對);缺檔與缺系統相依之前置啟動即敗(讀碼:`executablePathOrDie` 與 `reMissing` 之即時失敗;缺檔於本機之真啟動實證為秒內,缺系統相依於 Linux 容器實測為 0.3 秒內,見一之七),逾時不重試,故單次 `autoInstall` 啟動之最壞＝預算＋結束子行程樹等待(10 秒)＋一次啟動逾時(3 分鐘)＋餘裕,即 `LAUNCH_HOOK_TIMEOUT_MS`(1150000).
6. **取值之依據**:15 分鐘＝本機實測目錄大小(Windows:headless shell 約 288 MiB〔約 302 MB〕、完整 Chromium 約 452 MiB〔約 474 MB〕,zip 不大於此)以 0.6 MB/s 下載最大者約 790 秒(13.2 分鐘)＋解壓、校驗與系統相依餘裕約 1.8 分鐘.不實測下載時間(不得下載).**並行時後到者之有效上限為「Playwright 鎖之等候上限約 7.8 分鐘與預算之較小者」**(複審指出:推導之慢線下載 790 秒大於 469.5 秒,故慢線並行時後到者必先失敗;已於 README 與 JSDoc 明示,列為待裁示之可選改進:對 ELOCKED 於預算內自動重試).
7. **假時鐘驗逾時(`node:test` 之 `mock.timers`)**:只模擬 `setTimeout`(`enable({ apis: ['setTimeout'] })`),以 `setImmediate` 讓出事件迴圈(不受影響);等被測物之事件(`install-start`)後再 `tick(預算 - 1)` 斷言仍進行、`tick(1)` 斷言觸發結束子行程樹、再 `tick(30)`(替身 taskkill 之結束)後才 reject.替身子行程移至 `test/tools/fakeSpawn.mjs`(同一 helper 只定義一次),並回各子行程替身(`cps`)供收尾.`afterEach` 須 `mock.timers.reset()`.
8. **真瀏覽器測試之失敗路徑須先登記待關閉**:`assert.rejects(wpw.launchChromium(...))` 若預期 reject 卻 resolve,該 Browser 無人關閉,mocha 不退出(行程懸置);植入變異時即因此卡住 10 分鐘.作法:啟動後立即登記(`launchTracked`),`afterEach` 一律關閉;變異跑器用 `mocha --exit` 並限制單檔逾時.
9. **鉤子套在 `launchWithInstall` 之外**(`withHooks`):使「安裝後再啟動」之失敗嘗試不產生瀏覽器、不呼叫鉤子,自然只對最終成功者套一次;巢狀之 `next(o)` 以 `useOverride=false` 辨識內層而不套(外層對最終回傳者套一次).變異 H17(每次嘗試皆套)由測試抓到.
10. **`withHooks` 須於呼叫當下同步呼叫 `run()`**:登入守門與最後檢查之「檢查至呼叫 BrowserType 之間不再執行任何呼叫端回調」依賴 `launchWithInstall` 之同步進入;`await run()` 為其首個敘述,保留該性質(`unit-env`、`unit-setBrowserTypeForTest` 之回調改環境案全綠為證).

## 一之五、升至 playwright-core 1.65.2(2026-12-11,第 1041 項)

1. **先列兩版之全部差異檔,再比關鍵檔雜湊**:`git diff --no-index --numstat <舊版夾> <新版夾>` 列出差異,`sha256sum` 比 `lib/coreBundle.js`、`browsers.json`、`cli.js`;相同者升版核對清單①～⑤即逐位相同,仍以 `api-pwDrift` 驗真命令列.舊版可取自仍裝舊版之他套件 `node_modules`(唯讀).
2. **修補版仍會改程式**:1.65.2 只換第三方打包件(`lib/utilsBundle.js` 之 cross-spawn);「`coreBundle.js` 相同」須另查該打包件之使用者(Grep `coreBundle.js` 之 `utilsBundle` 取用名),才能說啟動路徑不受影響——啟動瀏覽器走 `childProcess.spawn`,不經 cross-spawn.
3. **版本字串不只在內附表**:`test/unit-pkg.test.mjs` 寫死 `playwright-core` 之版本,只改表仍紅,且訊息不是 `E_PW_VERSION`.
4. **不得下載、不得啟動安裝版瀏覽器時之全套**:`npm test` 含 `api-autoInstall` 之 3 個真下載案與 `api-realChromeGuard` 之真 Chrome 案;直接起 mocha 並以 `--grep <4 案之樣式> --invert` 排除(引數以陣列傳,中文案名不經 shell),另以 `NODE_OPTIONS=--require` 預載守門拒起非 headless shell 之瀏覽器、記錄啟動次數,先以不存在路徑之 `chrome.exe` 自驗擋得到.
5. **同一限制也及於全套以外會起測試之工具(變異重跑)**:本次以 `mutcheck --rerun` 重跑而未再給 `--test-files`,當時之工具回到整套 `npm test`,真下載與真 Chrome 案因此執行,違反當次禁令.工具其後已修(沿用前次之測試檔,舊格式結果則拒跑);派工中重跑仍先確認實際之測試指令(`--dry` 只列變異、不印指令;以 `--test-files` 明給,跑完讀 `result.json` 之 `testCmd`),並對該次執行同樣預載守門(拒整套 `npm test`、`api-` 測試檔與非 headless shell 之瀏覽器).
6. **刪 `version` 之類使入口提早 reject 之變異,等事件之案會懸置**:首跑判 `timeout`;加 `--test-timeout`(本次 20000 毫秒,基準全程約 8 秒)後懸置案以紅案現形而被殺.

## 一之六、升至 playwright-core 1.66.1(2026-12-25,第 1565 項)

1. **差異大時以「段」比對**:`lib/coreBundle.js` 內各原始檔以 `// packages/…` 註解分段;依此切段後逐段比兩版(本次 206 段不同),只讀與啟動、registry、安裝、Firefox 協定有關之段.表之差異為 disable 增 1 項(帳本 R-PW-TABLE).
2. **訊息字串仍在,不代表仍會產生**:核對清單③原只查字串是否存在,1.66.1 三個字串都在,但 Chromium 系之宿主相依檢查自 1.66.0 起已移除;回頭逐版逐架構查,1.63.0～1.65.2(1.60.0～1.62.0 之 x64 亦同)檢查之資料夾名與實際解壓者不同,本即不作用;1.62.0(含)以前之 Linux arm64 有效(已抽 1.60.0、1.61.1、1.62.0).比對訊息詞時須連同「誰會丟出它」一起查;寫版本範圍時,起訖兩端與各架構都要實際抽表,不由中間版本外推(本條初稿即因此有兩處不實;第二稿寫「只有 1.62.0 之 arm64」而未抽更早之版本,亦不實.「只有」須連範圍外之版本一併抽表才能寫).
3. **以安裝後大小當下載大小之上界,只在體積穩定時可用**:完整 Chromium 安裝後由 451.9 增為 687.1 MiB,依舊推導(0.6 MB/s)為 1200 秒而超出 15 分鐘;改取安裝程式印出之下載檔大小(headless shell 138.9 MiB、完整 Chromium 316.7 MiB)後最大者約 553 秒,上限不變.升版時以下載紀錄重核.本次實際下載各一次:22.5 秒、35.0 秒(僅供參考,不作推導依據).
4. **啟動語系**:revision 1260 與 1255 之量測值逐項相同(預設 zh-TW／微軟正黑體／14px 拉丁字 31.55×19;`lang:false` 為 en-US／Arial／29.56×16、中文字 Microsoft YaHei),R-PW-LANG 之預設仍需要.
5. **舊版之守門實證(已被 1.66.1 下之結果取代,僅存史;2026-11-21,Playwright 1.65.1)**:Chrome 157.0.8103.79、Edge 157.0.4341.60、Chromium 159.0.8154.6(revision 1255),Edge 與 Chromium 之生效 disable 為 17 項(＝16 項預設＋守門),增量皆 0.
6. **新版 Playwright 之 Firefox 驅動不保證能驅動舊的 Firefox 改作版**:對 Camoufox 135.0.1-beta.24(協定檢查未知欄位即拒絕)實測——

   | playwright-core | `newContext()` | `newContext({ viewport: null })` | 其後之 `setContent`、`evaluate` |
   |---|---|---|---|
   | 1.64.0 | 失敗:`viewport.isMobile`(讀碼:1.61.1 起送出) | 成功 | 成功 |
   | 1.65.2 | 失敗:`downloadOptions.legacyInterceptor`(讀碼:1.65.0～1.66.0 送出) | 失敗,同左 | 走不到 |
   | 1.66.1 | 失敗:`viewport.isMobile` | 成功 | 失敗:`userGesture`(讀碼:1.66.0 起於 `Runtime.evaluate`、`Runtime.callFunction` 送出) |

   最後一格之錯誤訊息為 `Execution context was destroyed, most likely because of a navigation`,**與導航無關**:Playwright 把 Firefox 協定之一切非 JS 錯誤改寫為這句.要看原文須以 `DEBUG=pw:protocol` 取;判斷是否為競態,以「開頁後先等 1.5 秒再做」對照(本次等與不等皆失敗)即可排除. 本次取得之原文為 `Found property "<root>.userGesture" - true which is not described in this scheme`;於暫存副本去掉該欄位(3 處)後 `evaluate`、`setContent`、`ariaSnapshot` 皆成功,故不相容處只剩這一項.本套件只啟動 Chromium 系,不受影響;以 Camoufox 為執行檔者須自行留在 1.64.0 以前,或等 Camoufox 更新.
7. **全套逾時時,先分辨是新版變慢還是機器變慢**:同日稍後兩次全套各 9 failing(`api-pwDrift` 之子行程逾 540 秒、`api-onBrowserCreated` 逾 120 秒),而同一份程式先前為 281 passing.以新舊兩版在同一時段交錯各啟動關閉 10 次:關閉耗時舊版 3.3～33.6 秒(中位 21.7)、新版 0.6～14.0 秒(中位 11.0),啟動皆約 0.6～1.1 秒,故是機器當時結束行程很慢,不是升版造成;其後兩次全套皆 277 passing.
8. **Chromium 161 對以 `setContent` 開啟、同時有外部樣式表與外部 script 之頁面,樣式表請求兩次**:同一頁各 120 次,驅動與瀏覽器分開換——1.65.2＋revision 1255 為 120 次皆 1 次,1.66.1＋1255 為 120 次皆 1 次,1.66.1＋1260 為 119 次 2 次(餘 1 次於請求送出前即返回);故成因是瀏覽器,不是 Playwright.回應帶 `no-store` 或 `max-age=3600`、樣式表在 head 而 script 在 body 皆同;以 `goto` 開同一頁,或頁面只有樣式表、只有 script 時,皆只請求 1 次.影響:以 `route` 供應本地副本之測試,**不得斷言總請求次數**,改驗「清單內每個網址皆由本地副本供應,且無清單外之請求」.未測:真實網路(有 HTTP 快取)下是否真的多一次下載.

## 一之七、啟動時安裝 Linux 系統相依(2026-12-25,Playwright 1.66.1;Debian 12 x64 容器)

1. **缺動態函式庫時之原文**:錯誤標題為 `Target page, context or browser has been closed`,看不出原因;可判定者是紀錄內兩列——`[pid=N][err] <執行檔>: error while loading shared libraries: libglib-2.0.so.0: cannot open shared object file: No such file or directory` 與 `[pid=N] <process did exit: exitCode=127, signal=null>`.前者於「Browser logs」與「Call log」兩段皆有,**後者只在「Call log」段**.headless shell、完整 Chromium(無頭與有頭)、持久設定檔 × 循序、CPU 壓力、並行共 400 次啟動,兩列皆在,沒有漏列.
2. **終端機下「Call log」段逐列帶色碼**(`ESC[2m` 起、`ESC[22m` 止):以 `^`、`$` 錨定之比對於管線下通過,在終端機下失效.取原文時另以 `FORCE_COLOR=1` 取一次.
3. **同一句開頭有不同原因**:函式庫為空檔、非 ELF 時亦以 `error while loading shared libraries` 開頭、離開碼亦為 127,原因則為 `file too short`、`invalid ELF header`;安裝相依不能解決,故比對到「No such file or directory」為止.函式庫存在而目前使用者無讀取權限時,載入器仍報 `No such file or directory`,與缺檔無從分辨.
4. **非 root 之提升權限不會懸置**:安裝子行程以 detached 起(新工作階段,無控制終端機)且標準輸入為空,無 sudo 時 `su` 於約 3 秒內 `Authentication failure`,有 sudo 而須密碼時約 2 秒內 `a terminal is required to read the password`,皆以離開碼 1 結束;sudo 免密碼者正常完成.
5. **並行安裝相依互相破壞,錯開啟動比同時啟動更糟**:`install-deps` 先 `apt-get update` 再 `apt-get install`,沒有 Playwright 瀏覽器安裝那種會等候之目錄鎖.3 個啟動同時需要時,先到者完成,其餘 2～3 秒內因 `/var/lib/apt/lists/lock` 被占用而失敗;錯開 35～40 秒時,先到者已在下載或解開套件而不占 lists 鎖,後到者之 `update` 成功,映像所設之 `APT::Update::Post-Invoke` 隨即刪除 `/var/cache/apt/archives/*.deb`,先到者因套件檔消失而失敗,後到者亦可能因 dpkg 之鎖失敗,即全部失敗(兩個行程相隔 35 秒實測如此).**只試「同時」會得到「有一個成功」之錯誤結論**,並行之限制須另試錯開.同一執行緒內改為共用一次進行中之安裝後,錯開 0／35 秒與 0／0／40 秒皆只安裝一次且皆成功;共用以模組層變數登記,`worker_threads` 之各執行緒各載入一份模組,故同一行程之兩個執行緒仍各起一次而互相破壞(實測相隔 35 秒,兩者皆失敗).以模組層變數達成之共用或互斥,範圍一律是執行緒,不是行程.沒有該 Post-Invoke 設定之系統未驗.
6. **裝完相依仍可能缺**:套件管理員認為已安裝而檔案不在時,`install-deps` 成功但再啟動仍缺,故只安裝一次,第二次即 `E_LAUNCH`.
7. **容器實證之作法**:映像 `node:<版>-bookworm-slim` 本就不含 Chromium 之相依;`src`、`test`、`node_modules` 唯讀掛入(純 JS,不必在容器內安裝),瀏覽器目錄用磁碟區共用,每格起新容器(安裝會改動系統).Git Bash 會把 `/probe/x.mjs` 之類容器內路徑轉成 Windows 路徑,須以 `MSYS_NO_PATHCONV=1` 執行,或由 node 起 docker.每格安裝相依約 73～95 秒(下載慢時逾 190 秒).
8. **不能以「目前使用者非 root」推論失敗原因是缺權限**:可免密碼使用 sudo 而敗於網路或鎖者,會被誤導去查權限.改看子行程輸出.容器實得之缺權限原文:`su: Authentication failure`、`su: Permission denied`(su 限特定群組)、`Error: spawn su ENOENT`(sudo、su 皆無)、`sudo: a terminal is required to read the password; …` 與 `sudo: a password is required`(須密碼、不在 sudoers、只准他指令免密碼,三者同文)、`Sorry, user … is not allowed to execute …`、`… is not in the sudoers file.`.另有三種是 sudo 已設免密碼而無法執行:`you must have a tty to run sudo`、`must be owned by uid 0 and have the setuid bit set`、`The "no new privileges" flag is set`,說「須可免密碼使用 sudo」反而誤導,故不算.標準輸出與標準錯誤之資料交錯到達,須各自累積再比對.
9. **一般使用者經 sudo 起之 `apt-get` 殺不掉,且會使呼叫端結束不了**:結束行程群組只殺得到同一使用者之行程;`sudo` 與 `apt-get` 仍持有輸出管線,呼叫端之事件迴圈因此等到它裝完(逾時設 9 秒而行程至 97.6 秒才結束).逾時後關閉管線並 `unref`,呼叫端隨即結束.**關閉管線不會弄壞安裝**:逾時落在下載階段與 `dpkg` 解開階段各試一次,`apt-get` 皆續行至完成,`dpkg --audit` 無異常,其後啟動成功.對照:root 安裝者整個群組被 SIGKILL,落在 `dpkg` 階段時留下 `dpkg was interrupted`,須 `dpkg --configure -a` 才能再安裝.要使逾時穩定落在 `dpkg` 階段,先移除映像之 `docker-clean` 設定並 `apt-get install -d` 下載妥套件.
10. **共用一次安裝時,時限不能跟著共用**:各呼叫之 `installTimeout` 不同,若以先到者之時限結束子行程,時限長者會因時限短者而失敗;故時限各自計算,最後一個等候者逾時才結束.
11. **以外部程式之輸出文字作判定者,須固定該子行程之語系**:sudo、su 之訊息隨語系翻譯,zh_TW、de_DE、ja_JP、fr_FR 下以英文原文比對全部認不出.子行程加 `LC_ALL=C` 即為英文,呼叫端另設 `LC_ALL` 或 `LANGUAGE` 者亦然.slim 映像排除語系檔,只設 `LANG` 仍是英文而看不出問題,須先移除 `/etc/dpkg/dpkg.cfg.d` 之排除、產生語系,再重裝含訊息之套件.
12. **同一程式之不同實作、不同版本,訊息不同文**:sudo-rs 不沿用 C 版 sudo 之原文——0.2.5(Debian 13)須密碼時為 `Maximum 3 incorrect authentication attempts`(次數隨 `passwd_tries`),0.2.13(Ubuntu 26.04)與 0.2.16 則為 `A terminal is required to authenticate`;不在 sudoers 或只准他指令者兩版皆為 `I'm sorry <使用者>. I'm afraid I can't do that`.故以原文判定者一律另留「認不出」之說法,指向原始輸出.
13. **經 sudo 安裝逾時後立即再試,兩邊都失敗**:背景之 `apt-get` 仍在跑,實測再試者敗於 `dpkg` 之鎖,背景者亦沒有裝成(應為再試之 `apt-get update` 刪去其套件檔,見第 5 點);背景結束後再試即成功.
14. **漏清之計時器在測試中看不出來**:mocha 加 `--exit` 或 `--parallel` 時照常結束,斷言亦全綠,只有使用端行程要等到時限才結束.以獨立子行程驗:記 `process.getActiveResourcesInfo()` 之 `Timeout` 數,進行中須等於等候者數(前提),結束後須為 0,且行程自然結束.

## 一之八、安裝結果之核對與失敗原因之分辨(2026-12-26,Playwright 1.66.1)

1. **安裝程式以離開碼 0 結束,不代表瀏覽器可用**:Playwright 之 install 只看瀏覽器資料夾內之標記檔 `INSTALLATION_COMPLETE`,有即略過下載而回成功,不查執行檔.驗此情形不必下載:在空的瀏覽器目錄內為 `chromium-headless-shell`、`ffmpeg`、`winldd` 各放一個標記檔,再令下載主機不可連——第一次回 0,刪去標記檔後(或加 `--force`)才進入下載而敗.要驗到裝成,以本機之 http 主機供應壓縮檔(`PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST`),內放任意內容之執行檔即可.
2. **`Failed to download …` 不等於下載失敗**:CLI 對下載、解壓、寫檔任一步之失敗都印這句.實測把暫存資料夾指向不存在之處(未曾連線),輸出仍是 `Failed to download …, caused by` 接 `ENOENT: no such file or directory, mkdtemp …`.真正原因要看其後或標準錯誤之內容;Node 之檔案系統錯誤固定為「代碼: 說明, 系統呼叫」,網路錯誤則無冒號(`connect ECONNREFUSED …`、`getaddrinfo ENOTFOUND …`),可據以分開.
3. **原因印在輸出之尾端**:瀏覽器安裝先印下載進度再印失敗,故只留前段會看不到原因;系統相依之缺權限則相反,於任何安裝輸出之前即失敗.兩者各留尾段與前段.
4. **`node <不存在之檔>` 以離開碼 1 結束**,與安裝失敗分不出,且不觸發 `spawn` 之 error 事件;要分辨須於起子行程之前先查檔.
5. **`/^.+ 某字樣/m` 之 `^` 沒有作用**:`.+` 可吃掉同一列其前之任何文字,與不錨定等價,拿掉 `^` 之變異因此永遠存活.要限定「該列以某一個字開頭」須寫 `^\S+`.
6. **瀏覽器自己之輸出會出現在 Playwright 之錯誤訊息內**(`[pid=N][out] …`、`[pid=N][err] …`),內容可由網頁決定;以錯誤訊息決定是否執行有副作用之動作(安裝系統套件)者,須先依列首分辨該列出自何處.Call log 會把連續重複之列併為 `  2 × <列>`,其後各列為 `    - <列>`,去前綴時要一併處理.
7. **`install --force` 於並行時不安全**:它不看標記檔,等到目錄鎖後一律刪除資料夾重新下載,先到者剛裝好而使用中者亦然,並連帶重載 ffmpeg、winldd.要重裝單一瀏覽器,刪其標記檔再執行一般安裝,後到者見標記檔已寫回即略過.
8. **多行程競爭之測試以事件閘門固定次序**:於觀察回調內同步停住各行程(`Atomics.wait` 加查檔),並由替身主機扣住下載至全部行程皆過了刪除一步,才放行;不靠同時起跑碰運氣.
9. **測試替身只換掉判定之一半會動到真檔**:「執行檔是否存在」與「要刪哪個檔」若可分別注入,只注入前者之測試會刪到本機真瀏覽器之標記檔.兩者改由同一個位置物件推得,注入一次即全部換掉.變異亦然:會刪檔之程式做變異時,把 `PLAYWRIGHT_BROWSERS_PATH` 指向專用空夾.
10. **Windows 上非 detached 之子行程隨 node 父行程結束而結束**:驗「呼叫端結束時子行程仍在執行」之前提,須由呼叫端自己於結束前量,由測試在其結束後量會得到已結束.

## 一之九、替身之內層、-0、他領域物件與下載事件(2026-12-29,Playwright 1.66.1)

1. **「替身層不安裝」只掛在外層不夠**:替身之 `next()`、`next(o)` 會再走一次「缺檔即安裝再啟動」之流程,旗標沒有跟著傳進去,測試就會真的下載.凡「測試接縫不得有某副作用」之規則,須列出由接縫重新進入真實路徑之每一個站點逐一驗.驗法:真 BrowserType 換成只拋缺檔訊息之替身、`spawn` 換成計次之替身,並以無替身者為對照(對照須計次為 1,否則「0 次」無意義).
2. **`n < 0` 擋不住 `-0`**:`-0 < 0` 為假、`-0 === 0` 為真,0 表「不限」者會因此變成不限時.字串已另行處理而數字漏了,是同一規則之兩種輸入形態只測一種.
3. **以 `Object.prototype` 之物件身分判斷一般物件,不認得他領域者**:`node:vm`、部分測試框架所建之物件,其 `Object.prototype` 是另一個物件,整份選項靜默失效.看「原型之原型是否為 null」即可,不需逐領域比對.
4. **Playwright 用戶端之全域預設**:`_defaultLaunchOptions` 合併之後,`ignoreAllDefaultArgs` 由該次之 `ignoreDefaultArgs` 重算,全域所設者不生效.要驗「送往伺服端之參數」,把 `chromium._connection.sendMessageToServer` 換成擷取後拋錯之替身即可,不必起瀏覽器.
5. **Playwright 之 `Downloading …` 列受 `npm_config_loglevel` 影響**:`silent`、`error`、`warn` 時不印;`npm test --silent` 會把該變數帶給子行程,故以輸出計下載次數之測試,直接跑 mocha 為綠而經 `npm test --silent` 為紅.子行程須明給或清除此變數.
6. **逐列掃描內再掃全部列**:瀏覽器大量輸出時(數千列符合載入器樣式)耗時隨列數平方成長.先收集一次再比對;測試以固定之大量列數加寬鬆上限,修前須明顯超過(8000 列:修前 7.7 秒).
7. **守門之前置檢查與替身**:以替身作接線測試時,前置檢查會因本機剛好有錯誤密碼次數而拒絕,測試結果隨環境變動.移到真啟動前判定後,替身不真啟動者不受影響,而真啟動者之保護不變.
8. **盤點指令要以正反樣本各一檔驗過**:只看「命中允許清單內者」證明不了涵蓋;把各種寫法(只為副作用之匯入、括號前空白、跨行、無空白)各寫一列成夾具,逐列核對命中.
9. **啟動結果以 `===` 比對,不以 `deepStrictEqual`**:替身未生效(程式有誤或變異)時回傳的是真的 Browser、BrowserContext,深度比對會把整個連線物件展開,單一行程用到 4.6 GB 才被終止,看不出是哪一案.改為 `===` 後同一變異 1.5 秒即以紅案現形.
10. **子行程輸出之處理函數內拋錯,測試會懸置而非轉紅**:錯誤發生在事件處理函數內,等待中之 Promise 永不完成.變異檢查須另以「第一個失敗即停」重跑,才看得出是哪一案攔下.

## 一之十、查完再刪之競爭、替身之事件先後(2026-12-29,Playwright 1.66.1,Windows 11,Node 26)

1. **「查完再刪」縮不掉競爭,要「先取走再核對」**:查執行檔與刪標記檔雖是連續兩個同步操作,他行程仍可於其間裝好並寫回標記檔.改名是不可分割之操作,取走後該檔只有自己碰得到,再核對身分,不是原來那一份就放回(`COPYFILE_EXCL`,該處已有新檔者不覆寫).兩條執行緒對齊起點之量測:改前三次量測共 12,446 輪誤刪 14 次(6／6,000、4／4,503、4／1,943),改後共 12,755 輪 0 次.
2. **檔案身分該取哪些欄**(實測):改名後修改時間、大小、建立時間、檔案編號不變,狀態變更時間會變;Windows 於同名檔刪除後立即重建者沿用原建立時間,故建立時間分不出新舊.取修改時間(奈秒)加大小.
3. **資料夾也能改名**:標記檔之位置若被同名資料夾占住,改名會成功而刪除與放回都失敗,取走之前須先排除.
4. **`fs.rmSync` 內部會呼叫 `fs.lstatSync`**(Node 26):測試以替身使 `lstatSync` 持續失敗者,`rmSync` 亦隨之失敗;只在指定之那一次失敗.
5. **量測競爭時,模擬之另一方須照真實之步驟**:讓它直接覆寫舊標記檔,量到「寫入被拒」52／3,134 輪;照 Playwright 之次序(先清掉舊檔、寫執行檔、最後寫標記檔)則為 2／3,621 輪.前者是量測方法造成的.
6. **替身之事件先後不等於真子行程**:替身在同一輪內依序發出輸出與結束,回調用完時限後「結束」仍先被處理,故回成功;真子行程之結束於下一輪才到,時限先到期,同一情形 57／57 次皆為逾時.凡要把「先後」寫成對外承諾者,先以真的子行程量一次.延後一輪(`setImmediate`)再判定亦無用,結束事件須再過數輪才到.
7. **去重後才比對之斷言驗不出次數**:`[...new Set(events)]` 只證明發過,漏發重試照樣通過.次數之期望值取自另一條獨立來源(此處為安裝程式原始輸出之列數),並先斷言其大於 1.
8. **同一條檢查有外層與內層兩次進入時,旗標要看「怎麼進來的」,不只看「現在有沒有替身」**:內層呼叫刻意不取替身,以「有沒有替身」判斷就會把它當成一般啟動而多查一次.

## 二、測試與驗證

1. **真瀏覽器之守門驗證**:讀 `chrome://version` 之「指令列變化版本」(`#variations-cmd-section` 內之 base64 JSON,為生效之覆寫);headless shell 無此頁(`net::ERR_INVALID_URL`),只能驗命令列.錯誤次數於啟動時即增加,關閉後以 1 秒間隔讀 8 次作否定斷言之觀察窗.
2. **對照(證明判準會抓到錯)不必啟動真 Chrome**:以 headless shell 之 `launchServer` 讀「不合併」與「只另給守門一串」之命令列,取最後一串為生效集合,判準即為 false.
3. **變異證據**:於 `./tmp` 之副本植入變異(副本內 `test` 以相對路徑引用副本之 `src`,`playwright-core` 由上層 `node_modules` 解析),逐一跑對應之單元測試;外審修正後共 23 個變異皆轉紅.曾有一個變異未轉紅(頭尾 NEL 檢查),追查為與 C1 控制字元規則重複之冗餘碼,刪除冗餘並改以「拿掉 C1」為變異——未轉紅之變異先查是否冗餘,不是先補測試.
4. **外審三家互補**:同一份碼,B 類(terra)30 條偏重測試缺口與時序邊界、A 類(opus)19 條找到唯一以實測證實之守門失效(NEL)、C 類(nemotron)6 條多為文件與測試缺口;收回後以「先查原始碼／實測、再改」逐條核對.
5. **eslint**:本套件設定只掃 `.mjs` 時須 `npx eslint --ext .mjs src test toolg`(未給 `--ext` 回 No files matching).
