# 規則帳本

本檔為套件設計與開發階段之規則帳本(藍圖),為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.當前已做到哪些記於`sgud/state/state.md`.過長時依類型拆為`rulebook_<類型>.md`,本檔只留索引.

- 規格來源:排程第 442 項之設計報告(定稿,2026-11-13;下稱「設計」)與主控裁示(2026-11-13,四項皆甲).本套件 `CLAUDE.md` 定位句:統一以 Playwright 啟動瀏覽器之工具(啟動參數、瀏覽器之取得與檢查).
- 背景:Windows 上 Chromium 153 起每啟動一個新瀏覽器根行程即以無效密碼呼叫一次 `LogonUser`(錯誤密碼次數 +1,本機原則 10 次即鎖定);停用功能 `AutofillAiWalletPrivatePasses` 即不發生;Chromium 對兩個 `--disable-features` 只取最後一個.

## 分冊索引

2026-12-30 起依類型分冊(只搬移,條號、節號、標題與內容不變).他處所引之「rulebook.md 之某條」依下表找到所在之檔.新增時編號續用、寫入所屬分冊,並更新本表.

| 檔 | 內容 | 條號或節 |
|---|---|---|
| `rulebook.md`(本檔) | 總說明、子行程隱藏視窗、不依 wsemi、真瀏覽器之守門驗證、全庫盤點規則(使用端)、測試檔對照、破壞性變更紀錄 | R-PW-HIDE、R-PW-NOWSEMI、R-PW-REAL、R-PW-ONLY、R-PW-WIRING、〈三、測試檔對照〉、〈四、破壞性變更紀錄〉 |
| `rulebook_args.md` | `--disable-features` 等功能開關之合併、啟動語系預設(`opt.lang`)、內附表與 playwright-core 版本比對 | R-PW-MERGE、R-PW-LANG、R-PW-TABLE |
| `rulebook_runtime.md` | 環境拒絕、兩入口同一順序、輸入檢測、錯誤契約、`onTrace`／`funLog`、執行期登入守門、測試接縫(替身、一律拒絕)、相對路徑之定案、不等結果之回調、限時關閉、啟動後鉤子 `onBrowserCreated` | R-PW-ENV、R-PW-ORDER、R-PW-OPT、R-PW-ERR、R-PW-TRACE、R-PW-LOGON、R-PW-SEAM、R-PW-DENY、R-PW-ABSPATH、R-PW-NOWAIT、R-PW-CLOSE、R-PW-HOOK |
| `rulebook_install.md` | 受管瀏覽器之取得(`autoInstall`)、啟動時安裝 Linux 系統相依(`installDeps`)、安裝預算與建議時限 | R-PW-INSTALL、R-PW-DEPS、R-PW-BUDGET |

## 一、套件內規則

本節之 R-PW-MERGE、R-PW-LANG、R-PW-TABLE、R-PW-ENV、R-PW-ORDER、R-PW-OPT、R-PW-ERR、R-PW-TRACE、R-PW-INSTALL、R-PW-DEPS、R-PW-LOGON、R-PW-SEAM、R-PW-DENY、R-PW-ABSPATH、R-PW-NOWAIT、R-PW-CLOSE、R-PW-HOOK、R-PW-BUDGET 已分冊,所在之檔見〈分冊索引〉.

### R-PW-HIDE 子行程隱藏視窗(全域 §8.3)

- `src/` 內 `child_process` 全家(含本地別名 `sp`、`ef`)之每一處呼叫皆 `windowsHide: true`.盤點:`unit-pkg` 之最後一案(括號平衡取整個呼叫、防空集合 ≥3 處).

### R-PW-NOWSEMI 不依 wsemi(主控裁示 1;設計約束 1)

- `src`、`test`、`toolg` 不引用 `wsemi`、`playwright`(只用 `playwright-core`);`dependencies` 只有 `playwright-core` 精確版,dev 只有 `w-package-tools`.盤點:`unit-pkg`.

### R-PW-REAL 真瀏覽器之守門驗證(設計 §3.4、§8.3)

- `api-realChromeGuard` 常駐於全套:win32、有 Chrome、錯誤次數可讀且為 0 時,經本套件參數實際啟動真 Chrome 一次(無頭),`chrome://version` 之 `#variations-cmd-section`(base64 JSON)之 disable 集合 ⊇ 內附表 ∪ 守門、命令列恰一串、觀察窗內錯誤次數皆 0;不符條件即 skip(**略過不算通過**).同檔之對照(只起 headless shell)證明判準對未合併之命令列為 false.
- 完整 Chromium 與 Edge:一次性 `node test/tools/guardProbe.mjs real <chromium|msedge>`(不常駐);驗證紀錄於 `state.md`.
- 啟動語系之真瀏覽器驗證:`api-lang`(常駐;只起 headless shell,不觸發登入錯誤次數)見 R-PW-LANG 09.

## 二、全庫盤點規則(遷移後;各使用端之遷移輪逐包套用)

### R-PW-ONLY Chromium 系之啟動一律經 w-playwright(設計 §8.4、F9)

- 規則:全庫各自有套件(排除 `node_modules`、`dist`)之 `.mjs`／`.js`(含 `spec/`)不得以靜態或動態匯入、`require` 引用 `playwright`／`playwright-core`;只許本套件之 `src/`、`test/`(漂移與守門測試須直接用 playwright-core)、w-package-tools 之 `test/`(設計 §6.3 不納入)與 wsemi 之測試工具 `test/tools/`(wsemi 與本套件同一層級,依賴本套件即須升層,故其測試直接用 playwright-core).各使用端 `package.json` 不得宣告 `playwright`／`playwright-core`(w-package-tools、wsemi 之 `devDependencies` 除外).JSDoc 範例一併改寫,不另設註解例外.
- 盤點指令(於自有套件之根目錄集合執行;命中數須為 0,允許清單除外):

```
rg -nU --glob '*.{mjs,js}' --glob '!**/node_modules/**' --glob '!**/dist/**' --glob '!**/docs/**' "(\bfrom|\bimport|\bimport\s*\(|\brequire\s*\()\s*(/\*[^*]*\*/\s*)?['\"\`]playwright(-core)?['\"\`/]" <自有套件根>
rg -n --glob '**/package.json' --glob '!**/node_modules/**' "\"playwright(-core)?\"\s*:" <自有套件根>
```

- 允許清單:`w-playwright/src/**`、`w-playwright/test/**`、`w-package-tools/test/**`(其 `package.json` 之 dev `playwright` 亦允許)、`wsemi/test/tools/**`(其 `package.json` 之 dev `playwright-core` 亦允許;2026-12-25 增列.現只有 `browserKit.mjs` 一檔,只啟動受管之 headless shell,不觸發登入錯誤次數,故不經本套件之守門參數亦可;wsemi 之其他測試檔經該工具取得瀏覽器,不得自行引用).
- 涵蓋之寫法:`from`(含 `export … from`、無空白、換行)、只為副作用之 `import 'playwright'`、`import(…)` 與 `require(…)`(括號前後可有空白、換行或註解).不涵蓋:`require.resolve(…)`(只取路徑)、以變數或字串相接組成之套件名.
- 不必處理之命中:`docs/`(由 JSDoc 產生)已排除,改 JSDoc 即可;測試內供掃描器自測之樣本字串、註解內之同形文字會命中,逐一看該列,不計為站點.
- 防空集合:盤點前先以本套件 `src/_pw.mjs`(`from` 兩列)與 `test/tools/envProbeLate.mjs`(只為副作用之匯入一列)確認指令有效,兩檔皆須命中.
- 盤點結果(2026-12-29,10885 檔):允許清單以外 3 處,皆在使用端 `spec/` 之重現程式,`package.json` 之宣告只在允許清單內.
- 判準:命中於允許清單外者為「未套」;遷移前之現況見設計 §5.1(13＋1＋7 包).

### R-PW-WIRING 使用端之接線測試(設計 §8.4、F21;role-coder-for-test §1 第 6 條)

- 規則:每個使用端至少一個接線測試,以 `wpw.setBrowserTypeForTest` 斷言其**每個**啟動點送出之選項含守門(`args` 最後一個元素為合併之 `--disable-features` 且含 `AutofillAiWalletPrivatePasses`;恰一串),並**斷言替身之呼叫次數 >0**(依賴樹有兩份 w-playwright 時替身只作用於測試所引用之一份,未斷言即可能空過);多個啟動點者先收斂為單一內部啟動點(如 w-flowchart 之 10 站點);注入式設計之自有注入者亦同(注入 `wpw.launchChromium`).至少一案不用替身(真啟動 headless shell)或以 `next()` 走真路徑.
- **斷言之寫法**:一行 `assert.deepStrictEqual(收到者, wpw.getChromiumLaunchOptions(應給之選項))` 即可涵蓋守門、語系與合併之順序,不必各自拆解 `args`(以 10 種寫錯之選項驗過,皆轉紅).相對路徑之路徑鍵收到者為絕對路徑(R-PW-ABSPATH),`應給之選項` 內須給絕對路徑.本套件不另提供斷言函數.
- 現況(2027-01-01 盤點):依本套件之使用端 27 個,18 個已有接線測試,9 個沒有.
- 替身會呼叫 `next()` 者,**先檢查收到之 `channel`、`executablePath`、`headless`,不合預期即拋錯而不呼叫 `next()`**:啟動點之選項寫錯(或變異植入)時,`next()` 會真的啟動安裝版之 Chrome 或開出視窗,事後斷言已來不及.`autoInstall`、`installDeps` 不轉傳給替身,由 `onTrace` 之 `launch-options` 核對.
- `next(o)` 會重新合併,`--disable-features` 之項目順序可與替身所收者不同(集合不變):斷言比對集合,不對整串或參數順序作逐字比對.啟動點在子行程內者,以 `node --import <預載模組>` 於該子行程內設替身.
- 盤點:各使用端之啟動點全集以 `rg -n "wpw\.(launchChromium|launchChromiumPersistent)\(" <該套件>/src` 列出,與其接線測試之斷言逐點對照;另逐點植入變異(改為不經 wpw 之寫法)確認有測試轉紅.

## 三、測試檔對照(改動範圍 → 測試檔)

本套件無 e2e(瀏覽器 UI)測試;測試全為 `unit-`(不啟動瀏覽器)與 `api-`(真啟動 headless shell、真下載、真 Chrome).

| 改動範圍 | 測試檔 |
|---|---|
| 合併(`getChromiumLaunchOptions.mjs`)、內附表 | `unit-mergeFeatures`、`unit-opt`、`unit-lang`、`api-pwDrift`、`api-lang`、`api-realChromeGuard` |
| 啟動語系(`getSystemLang`、`opt.lang`、`getPlaywrightInfo().systemLang`) | `unit-lang`、`api-lang`、`api-pwDrift`;既有三檔(`unit-mergeFeatures`、`unit-opt`、`unit-setBrowserTypeForTest`)以 `muteSysLang` 固定環境,須一併跑 |
| 啟動流程(`_launchCore.mjs`)、環境、版本 | `unit-env`、`unit-setBrowserTypeForTest`、`unit-logonGuard`、`api-pwDrift`、`unit-onBrowserCreated`、`unit-installBudget`、`unit-ensureChromium` |
| 啟動後鉤子(`onBrowserCreated.mjs`、`_launchCore.mjs` 之 `withHooks`) | `unit-onBrowserCreated`、`api-onBrowserCreated`(真 headless shell)、`unit-setBrowserTypeForTest`、`unit-pkg` |
| 輸入檢測(`_check.mjs`) | `unit-opt` 及全部 unit |
| 安裝(`_install.mjs`、`ensureChromium.mjs`) | `unit-ensureChromium`、`api-autoInstall`、`unit-installBudget`、`api-installBudget` |
| 啟動時安裝 Linux 系統相依(`_launchCore.mjs` 之 `isMissingDeps`、`_install.mjs` 之 `runInstall`、`createJob`、`getExitMsg`、`abandon`) | `unit-ensureChromium`、`unit-installBudget`、`api-installBudget`;`test/tools/linuxDepsProbe.mjs`(一次性,Linux 容器) |
| 安裝預算與建議時限(`installBudget.mjs`、`opt.installTimeout`、`getChromiumLaunchOptions.mjs` 之 `SELF_KEYS`) | `unit-installBudget`、`api-installBudget`、`unit-mergeFeatures`、`unit-ensureChromium`、`unit-pkg` |
| 登入守門(`_logonGuard.mjs`、`readBadPassword.wsf`) | `unit-logonGuard`、`api-realChromeGuard` |
| 系統 Chrome(`_findChrome.mjs`、`findSystemChrome.mjs`、`getPlaywrightInfo.mjs`) | `unit-findSystemChrome`、`unit-mergeFeatures` F19 |
| 路徑之定案(`_absPath.mjs`、`launchChromiumPersistent.mjs`、`_launchCore.mjs` 之 `prepare`) | `unit-absPath`、`unit-setBrowserTypeForTest` |
| 一律拒絕啟動(`denyBrowserForTest.mjs`、`_launchCore.mjs` 之 `getOverride`、`getDenial`) | `unit-denyBrowserForTest`、`unit-setBrowserTypeForTest` |
| 不等結果之回調(`_check.mjs` 之 `callNoWait`) | `unit-callNoWait`、`unit-opt`、`unit-setBrowserTypeForTest` |
| 限時關閉(`getBrowserPid.mjs`、`closeBrowser.mjs`、`_browserProc.mjs`、`_install.mjs` 之 `killTree`) | `unit-closeBrowser`、`api-closeBrowser`(真 headless shell)、`unit-installBudget` |
| 依賴、匯出、子行程隱藏 | `unit-pkg` |
| Playwright 升版 | 全套(`api-pwDrift` 先紅) |

全套:`npm test`(`mocha --parallel "test/*.test.mjs" --timeout 180000`);`api-realChromeGuard` 會啟動真 Chrome 一次,跑前錯誤次數須為 0.

## 四、破壞性變更紀錄

- 1.0.0(新建):取代 w-package-tools-e2e 之 `launchChromium`／`launchChromiumCore`(由遷移輪移除;原則 14 不留相容層).
- 排程第 636 項(2026-11-26,未發布;版本由主控):①`ensureChromium` 之 `opt.timeout` 預設由 0(不限)改為 `INSTALL_BUDGET_MS`(15 分鐘),明確給 0 才不限;②`autoInstall` 之安裝由無時限改為受 `opt.installTimeout`(預設 15 分鐘)限制,逾時 `E_INSTALL`;③新增 `opt.installTimeout`(自用鍵,不轉傳;原先若有人給此鍵會被當未宣告之鍵原樣轉傳給 Playwright);④新增 `E_LAUNCH_HOOK`、`onBrowserCreated`、常數 `INSTALL_BUDGET_MS`、`LAUNCH_HOOK_TIMEOUT_MS`;主檔 default 匯出由 7 個函數增為 8 個函數＋2 個常數(`unit-pkg` 已改).自有套件不做向後相容.
- 2026-12-25(未發布;版本由主控):①Linux 上給 `installDeps: true` 而受管瀏覽器缺動態函式庫者,由直接 `E_LAUNCH` 改為真的以 `apt-get` 安裝系統相依一次再啟動一次(原即為此選項之說明,而實際不會觸發);無權限或安裝失敗時改得 `E_INSTALL`;不要安裝者給 `installDeps: false`(本套件之預設).②系統相依安裝失敗之訊息由 `browser installation failed with exit code <n>` 改為 `system dependencies installation failed with exit code <n>: <說明>`,說明於輸出確為缺權限時為 `root or passwordless sudo is required`,其餘為 `see funLog 'install-output' for the cause`(`ensureChromium({ installDeps: true })` 亦同);`code` 不變.③同一執行緒內之系統相依安裝改為共用一次進行中者(原各起一次而互相破壞),後到者之 `onTrace` 事件為新增之 `install-join` 而非 `install-start`.④安裝逾時後不再等候結束不了之子行程(原呼叫端行程須等它結束).⑤系統相依安裝逾時之訊息由 `browser installation timed out` 改為 `system dependencies installation timed out`(受管瀏覽器者不變;`code` 不變).⑥安裝系統相依之子行程固定 `LC_ALL=C`,其 `install-output` 不再隨主機語系翻譯.
- 2026-12-26(未發布;與上列同一版):①受管瀏覽器裝完(離開碼 0)而執行檔不在者,由 `ensureChromium` 回成功、`autoInstall` 再啟動後 `E_LAUNCH`,改為刪除標記檔後再裝一次,仍不在即 `E_INSTALL`;`onTrace` 於此時依序為 `install-start`、`install-fail`(`exitCode: 0`)、`install-start`、結果.②`E_INSTALL` 之訊息:受管瀏覽器於下載失敗時加後綴 `: download failed (network or download source)`;由訊號結束者由 `… failed with exit code -1` 改為 `… was terminated by signal <訊號名>`;安裝程式檔不存在者由 `… failed with exit code 1` 改為 `… failed to start`,`install-fail` 之 `exitCode` 由 1 改為 -1.`code` 皆不變.③`opt.timeout`、`opt.installTimeout` 之負字串(含 `'-0'`)與非零而轉值後為 0 之字串,由不限改為無效而用預設.④安裝之時限自呼叫(加入)時起算,`install-start`、`install-join` 之回調所花時間計入.⑤`installDeps: true` 之判定:瀏覽器自己之輸出含 Playwright 缺相依之字樣者不再觸發安裝;瀏覽器目錄之路徑含 `<launching>` 者改為認得.
- 2026-12-29(晚於 1.0.19;改前、改後與使用端之改法見 README〈Breaking changes〉):①有替身時 `next()`、`next(o)` 之真啟動不再安裝(原只有替身本身不安裝).②有替身時登入守門改於真啟動前才檢查.③替身於呼叫當下取得.④`installTimeout`、`ensureChromium` 之 `timeout` 為數字 `-0` 者無效而用預設.⑤他領域之一般物件照收為 `opt`;不可用之 `opt` 於其自有之 `debug` 為 `true` 時有提示.⑥`onTrace`:`launch-options` 增 `autoInstall`、`installDeps`,增 `install-download`,真啟動前之重讀拒絕亦發 `logon-reject`.
- 2026-12-29(晚於 1.0.20;見 README〈Breaking changes〉):①登入守門開啟時,替身之 `next(o)` 由讀兩次改為只於真啟動前讀一次,內層事件由 `logon-reject` 改為 `launch-options` → `logon-reject`(與 `next()` 相同).②刪除標記檔之際他行程恰好裝好者,標記檔放回且不再安裝(原可能刪掉該標記檔並多起一次安裝).
- 2026-12-31(晚於 1.0.21;見 README〈Breaking changes〉):①有替身時 `launch-options` 改於啟動函數返回之後才發出(與無替身者一致;順序與內容不變).②不自動安裝之路徑(替身本身、`next()`、`next(o)`)之 `E_BROWSER_MISSING` 訊息不再提 `opt.autoInstall`;`code` 不變.③選項內名為 `__proto__` 之自有鍵照樣轉傳為自有鍵(原遺失).
- 2027-01-01(晚於 1.0.22;見 README〈Breaking changes〉):①`userDataDir` 與選項內之路徑鍵以呼叫當下之工作目錄轉為絕對路徑;替身收到者亦為絕對.②`onTrace`、`funLog` 回傳只有 `then` 之物件者不再呼叫其 `then`.③新增 `denyBrowserForTest`、`getBrowserPid`、`closeBrowser` 與錯誤碼 `E_BROWSER_DENIED`;主檔匯出由 8 個函數＋2 個常數增為 11 個函數＋2 個常數(`unit-pkg` 已改).
