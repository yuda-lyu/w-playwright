# 規則帳本:啟動流程、輸入檢測、錯誤、觀察回調、替身與鉤子

本檔為 `rulebook.md` 之分冊(2026-12-30 起,只搬移),總說明與索引見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依索引找到所在之檔.

以下各條原在 〈一、套件內規則〉 之下.

### R-PW-ENV 環境(設計 §2.2 第②步、F14、F15)

- `PWDEBUG` 為 inspector 值(Playwright `debugMode` 語意:非 `''`、`console`、`0`、`false`)時 `E_ENV`;來源三者任一:本模組載入時之快照、呼叫時之值(依 Playwright `getFromENV` 依序讀 `PWDEBUG`、`npm_config_pwdebug`、`npm_package_config_pwdebug`)、Playwright 實際採用之 `debugMode()`.
- `SELENIUM_REMOTE_URL` 有值即 `E_ENV`;兩入口一致(原則 4).
- 最後檢查(`finalGate`):實際呼叫 BrowserType(真或替身)之前、一切回調之後,同步再檢環境(E_ENV),且 `PLAYWRIGHT_LEGACY_SCREENSHOT` 於合併後改變即依現值重新合併.
- 測試:`unit-env`(含隔離行程之載入時設定／載入後設定／playwright-core 先載入／npm_config 變體／對照);`unit-setBrowserTypeForTest`(回調改環境兩案);變異 M6、M7、M15、M15b.

### R-PW-ORDER 兩入口同一順序(原則 4)

①快照 opt(相對路徑於此時轉為絕對,R-PW-ABSPATH)→ ②環境 → ③版本 → ④登入守門 → ⑤合併 → ⑥BrowserType(或替身)→ ⑦受管缺檔依 `autoInstall` 安裝一次再啟動一次.有替身時略過④(替身不一定真啟動,亦可以 `next(o)` 改啟動他種),改由其 `next()`、`next(o)` 真啟動前之重讀判定,`next(o)` 之內層亦略過④(`prepare` 之 `viaFake`),故各只讀一次,次序為 `launch-options` → 讀取 → 啟動或 `logon-reject`;略過④者亦於⑤之前讓出一次執行,使 `launch-options` 之時點與無替身者相同(R-PW-TRACE);⑦於替身與其 `next()`、`next(o)` 皆不作用(R-PW-SEAM).`launchChromiumPersistent` 之 `userDataDir` 非字串 → reject `E_ARG`,先於①.實作:`src/_launchCore.mjs` 之 `prepare`.測試:`unit-env`(順序兩案)、`unit-logonGuard`(兩入口).

### R-PW-OPT 輸入檢測(設計 §7;dspec〈輸入參數之檢測機制〉§7 之 w-playwright 例外)

- 不依 wsemi;`src/_check.mjs` 為最小實作,種類語意對齊 wsemi 同名種類(O1、B1、S1、S2、S3、F1、A3、N2 `'timer'`);`opt.lang`(語系字串或 `false`)見 R-PW-LANG 04,語法判準 `isLangStr` 於 `src/getChromiumLaunchOptions.mjs`.opt 每鍵只讀一次(V11);非預期之值視為未給、改用預設(K3);`opt.debug` 時以固定詞彙提示(不含值,K9、V20;同函數同鍵同原因每行程一次;有 `funLog` 交 `funLog('warn', msg)`,否則 `console.warn`).
- O1(一般物件)之判式:原型為 `null`,或原型之原型為 `null`(`isO1`).不以 `Object.prototype` 之物件身分比較:他領域(`node:vm` 等)之 `Object.prototype` 是另一個物件,以身分比較會使整份 `opt` 靜默失效.類別實例、陣列、`Object.create({})` 之原型之原型不為 `null`,照舊不收.與 wsemi 同名種類之差:原型為「無原型之物件」者本套件收(如 `Object.create(Object.create(null))`).
- `opt` 本身不可用(非一般物件、已撤銷之 Proxy)時,各鍵一律取預設;提示與否只看其**自有**之 `debug`、`funLog`(`readOwn`,不讀繼承者,拋錯視為未給).測試 `unit-opt`.
- N2 `'timer'`:0 於各鍵皆表不限,故須明給 0 才得 0;負者(含數字 `-0`、`'-0'`、轉值後為 `-0` 之 `'-1e-999'`)與非零而轉值後為 0 之字串(`'1e-999'`)皆無效,用預設(實作 `parseTimer`;`-0` 與 `'-0'` 較 wsemi 同名種類嚴).站點只有 `optTimer` 之五處(`installTimeout`、`ensureChromium` 之 `timeout`、`getBrowserPid` 之 `timeProbe`、`closeBrowser` 之 `timeClose` 與 `timeProbe`;盤點 `rg -n "optTimer\(" src`,命中須為定義 1 處與呼叫 5 處);啟動之 `timeout` 為 Playwright 之選項,原樣轉傳.測試 `unit-opt`、`unit-installBudget` 11;變異 T01(不拒負字串)、T02(不拒轉值後為 0 者)、T03(指數內之數字亦算非零,使 `'0e5'` 誤判為無效).
- **變動之鍵名不得以賦值寫入有原型之物件**:鍵名為 `__proto__` 時,賦值是設定原型,該鍵遺失且物件之原型被輸入改變.快照(`snapshotOpt` 之 `keys`)與其餘鍵(`st.rest`)用無原型之物件;複本(`cloneOpt`)用 `Object.fromEntries`(直接定義屬性),複本之原型一律為 `Object.prototype`;物件展開(`{ ...v }`)亦為直接定義,不受影響.站點全集:`rg -n "\w\[[a-zA-Z]\w*\] = " src`(命中須為 5 處:`_check.mjs` 之 `keys[k]` 3 處、`getChromiumLaunchOptions.mjs` 之 `st.rest[k]` 1 處,兩者皆為無原型之物件;`_install.mjs` 之 `texts[i]` 1 處,為陣列之索引).展開之站點:`mergeParsed` 之 `{ ...st.rest }`、`getInstallEnv` 之 `{ ...env }`.複製一律只取自有可列舉之字串鍵,繼承之鍵不進入.測試 `unit-setBrowserTypeForTest`(`getChromiumLaunchOptions`、無替身、替身、`next()`、`next(o)` × 兩入口 × `opt` 本身、`env`、巢狀物件、陣列內之物件).
- 自用鍵:`debug`、`funLog`、`onTrace`、`autoInstall`、`installDeps`、`installTimeout`(排程第 636 項;N2 `timer`,預設 `INSTALL_BUDGET_MS`,0 不限,無效改預設並提示)、`lang`;皆不轉傳(`SELF_KEYS`).
- 測試:`unit-opt`(V24 矩陣、讀次數、撤銷之 Proxy、提示全文);`unit-installBudget`(`installTimeout` 之有效／無效矩陣與提示全文).

### R-PW-ERR 錯誤契約(設計 §2.3;dspec〈診斷輸出與遮罩〉D1 例外、D2、D3)

- Promise 一律 reject 帶 `code` 之 `Error`,訊息固定詞彙(版本號可附),無 `cause`;Playwright 原錯誤只交 `opt.funLog('launch-error', { fn, code }, 原錯誤)`;不自寫遮罩.安裝失敗亦同:`E_INSTALL` 不附子行程輸出之尾段,亦不另立屬性放它(D1 例外之條件為對外錯誤不含任何外部原文;輸出可含自訂下載來源之網址);要看輸出者給 `funLog`(`'install-output'`),只要知道下載了什麼者用 `onTrace` 之 `install-download`.
- code 全集:`E_ARG`、`E_ENV`、`E_PW_VERSION`、`E_LOGON_GUARD`、`E_BROWSER_MISSING`、`E_LAUNCH_TIMEOUT`、`E_LAUNCH`、`E_INSTALL`、`E_LAUNCH_HOOK`(排程第 636 項:`onBrowserCreated` 之鉤子失敗,見 R-PW-HOOK)、`E_BROWSER_DENIED`(`denyBrowserForTest`,見 R-PW-DENY).`getBrowserPid`、`closeBrowser` 不 reject,以 `null` 與結果字串表示(R-PW-CLOSE).
- 測試:`unit-setBrowserTypeForTest`、`unit-env`、`unit-ensureChromium`、`unit-onBrowserCreated`、`unit-denyBrowserForTest`.

### R-PW-TRACE 觀察回調(dspec〈計時器〉§2;getTrace 單一擁有者之 w-playwright 例外)

- `onTrace` 同步呼叫、不帶接收者、拋錯與 rejection 忽略(只有 `then` 之物件不啟動,R-PW-NOWAIT)、事件凍結且只含原始值;未給不組事件.事件:`launch-options`(帶檢測後之 `autoInstall`、`installDeps`:兩者不轉傳,替身收不到,使用端之接線測試由此核對)、`env-reject`、`version-reject`、`logon-reject`(前置檢查與真啟動前之重讀共用 `guardLogon` 發出)、`install-start`、`install-join`(加入進行中之系統相依安裝,取代 `install-start`;見 R-PW-DEPS 06)、`install-download`(見下)、`install-done`、`install-fail`(`exitCode`:逾時、無法啟動、由訊號結束為 -1,裝完而執行檔不在為 0)、`browser-hook`、`browser-hook-failed`(後兩者見 R-PW-HOOK).`funLog` 同語意(標籤:`warn`、`launch-error`、`hook-error`、`install-output`、`install-error`).
- `install-start` 表開始一次安裝:安裝程式檔不存在或讀不到者不起子行程,仍發此事件而以 `install-fail`(`exitCode: -1`)收尾(2026-12-29 裁定,使事件成對);其餘各起一個安裝子行程.每一個 `install-start`、`install-join` 各配一個 `install-done` 或 `install-fail`;`install-done` 表該次安裝可用(受管瀏覽器者已核對執行檔).例外:`install-fail`(`exitCode: 0`)之後執行檔已由他行程裝好者,不再安裝而成功,其後無事件(R-PW-INSTALL 05).`funLog` 之 `install-error` 帶 `{ kind, exitCode }`:無法啟動為 -1,標記檔讀不到身分、取不走、放不回或刪不掉為 0(同 R-PW-INSTALL 05 ⑤).
- **時點**(相對於被呼叫之函數返回 Promise;有無替身皆同,`next(o)` 之內層以 `next(o)` 之返回計):

  | 事件 | 時點 | 緣由 |
  |---|---|---|
  | `env-reject`、`version-reject` | 返回之前,同步 | ②③ 於第一個 `await` 之前判定 |
  | `logon-reject` | 返回之後 | 讀取為非同步;前置檢查與真啟動前之重讀皆然 |
  | `launch-options` | 返回之後 | ④ 恆讓出一次執行(`await (viaFake ? null : guardLogon(…))`) |
  | `ensureChromium` 之第一個 `install-start`,與起不了子行程者之 `install-fail` | 返回之前,同步 | 安裝於呼叫當下即開始 |
  | 其餘 `install-*`(含 `autoInstall`、`installDeps` 所觸發者)、`browser-hook`、`browser-hook-failed` | 返回之後 | 皆在前一個非同步步驟之後 |

  使用端可於取得啟動之 Promise 後才備妥收集 `launch-options` 之處,故不得改回同步發出.測試 `unit-setBrowserTypeForTest`(兩入口 × 無替身、替身、`next(o)` × 四種事件;`ensureChromium` 兩種).
- `install-download`(`kind`、`name`、`revision`):安裝子行程之標準輸出每出現一列 `Downloading <標題> (playwright <名稱> v<修訂號>) from <網址>` 發一件(`reDownloadItem`;逐列辨識,一列可分段到達;尚未換行之輸出只留前 `HEAD_MAX` 字元),Playwright 重試時再印而再發.只取名稱與修訂號,**不帶網址**(下載來源可由環境變數自訂).環境變數 `npm_config_loglevel` 為 `silent`、`error`、`warn` 時 Playwright 不印此列,即無此事件,故不得以「無此事件」判定未下載.格式之釘住案直接執行 Playwright 之輸出函數,升版改格式時轉紅.
- 測試:`unit-setBrowserTypeForTest`(`launch-options`)、`unit-ensureChromium`(`install-download`、重讀拒絕之 `logon-reject`)、`unit-logonGuard`、`api-installBudget`(`install-download`:真安裝程式對本機替身主機,被略過者無此事件、三個行程同時遇到者合計一件;下載主機不可連而重試者,件數等於安裝程式原始輸出〔自 `funLog` 計數〕內開始下載之列數,不得去重後才比對).子行程須清除 `npm_config_loglevel`(`test/tools/runChild.mjs` 之 `ENV_DROP`),否則結果隨執行方式而異.以事件同步(安裝逾時等以 reject 事件為同步點,不以固定等待).

### R-PW-LOGON 執行期登入守門(主控裁示 4)

- `W_PLAYWRIGHT_LOGON_GUARD` 開啟(未設、''、'0'、'false' 之精確值以外;不去空白)時,種類非 headless shell 之啟動前讀 `BadPasswordAttempts`(`src/readBadPassword.wsf` 經 `cscript //nologo`,WinNT ADSI,`windowsHide`;不用 PowerShell),≥1、已鎖或讀不到 → `E_LOGON_GUARD`.非 Windows 一律讀不到;目前行程之帳號須 `USERDOMAIN`＝`COMPUTERNAME`(本機帳號),否則讀不到.
- 時點:②～④之前置檢查讀一次(有替身時略過,由下者判定:替身不真啟動者不受守門影響);另於每次實際呼叫真 BrowserType 前(含自動安裝後之重試、替身之每次 `next()`、`next(o)`)重讀;同一執行緒之同一份套件內此類啟動以鎖依序進行(讀取至啟動完成;鎖為模組層變數,`worker_threads` 之各執行緒、依賴樹內之各份本套件各有一份).跨執行緒、跨行程、多份套件之間不協調(殘餘,README 載明).
- 站點:`checkLogonGuard` 只由 `guardLogon` 呼叫(拒絕時發 `logon-reject`);盤點 `rg -n "checkLogonGuard\(|guardLogon\(" src`(命中:兩者之定義各 1、`checkLogonGuard` 之呼叫 1、`guardLogon` 之呼叫 2〔`prepare`、`callReal`〕).
- 種類:`executablePath` 等於 Playwright 受管之 headless shell 路徑(registry,正規化比對),或(無 `executablePath`、無 `channel`、無頭)為 headless shell;其餘皆非(檔名相同之他檔亦非).
- 測試:`unit-logonGuard`(含真讀取一案、next 重讀、序列化、本機帳號);`unit-ensureChromium`(安裝後重試重讀);`api-realChromeGuard` 之真啟動子行程開啟此守門.變異 M9、M16、M20、M21、M22.

### R-PW-SEAM 測試接縫(設計 §2.2、F20)

- `setBrowserTypeForTest(fake)`:fake 為一般物件且 `launch` 為函數(`launchPersistentContext` 可省,給了須為函數),否則同步 throw `E_ARG`;方法只讀一次並快照,呼叫時以原 fake 為 `this`;替身以堆疊管理(生效者為最後設定且未還原者,還原不必依序);替身收合併後選項(深複本)與 `next`(見 README);`next` 內之本套件錯誤原樣往外(不重包、不重報 funLog).不對外提供原始 BrowserType.
- **有替身時一律不安裝**:替身本身、`next()`、`next(o)` 三者之 `launchWithInstall` 皆帶 `noInstall: true`,缺檔即 `E_BROWSER_MISSING`(訊息只建議先呼叫 `ensureChromium(…)`;給 `autoInstall` 於此路徑無用,不得提及)、缺系統相依即 `E_LAUNCH`(測試接縫不產生真下載).站點全集:`rg -n "launchWithInstall\(" src`(命中須為定義 1 處與呼叫 6 處;每一入口為 `next()`、替身、無替身或 `next(o)` 之內層各一,最後者為 `noInstall: !useOverride`).
- **替身於呼叫當下取得**:`runLaunch`、`runLaunchPersistent` 之首個敘述,先於 `prepare` 之任何 await 與呼叫端回調(與 R-PW-HOOK 08 之鉤子同);之後之設定與還原不影響該次啟動.
- **替換，非疊放**:只有堆疊頂之替身被呼叫,其下者不被呼叫(替身內之 `next()` 直達真 BrowserType).需要「各處皆生效、可疊放」之啟動後處理者用 `onBrowserCreated`(R-PW-HOOK),兩者正交.
- 測試:`unit-setBrowserTypeForTest`(不安裝:替身本身、`next()`、`next(o)` × 兩入口 × 缺檔、缺系統相依;逐一拿掉 6 處之 `noInstall` 各須轉紅,另以無替身者為對照;呼叫當下取得);`unit-logonGuard`(有替身時之守門時點;無替身、`next()`、`next(o)` 之讀取次數與事件次序並列);`api-pwDrift`(next 真啟動);`unit-onBrowserCreated` R-PW-HOOK 05(正交,含兩層替身只呼叫頂層).單元測試要走到真 BrowserType 而不起瀏覽器者,用 `test/tools/withReal.mjs`;啟動結果一律以 `===` 比對(替身未生效時回傳真的瀏覽器物件,深度比對會耗盡記憶體).變異 M10、M18、M25.

### R-PW-DENY 一律拒絕啟動(入口 `src/denyBrowserForTest.mjs`;實作 `src/_launchCore.mjs` 之 `getDenial`、`pushDenial`、`removeDenial`)

- 緣由:替身全部還原後即用真的啟動器.案失敗、逾時或提前結束而留下之流程,會於還原後開出真的瀏覽器;使用端原各自以「最底層之替身」擋住,本函數取代之.
- `denyBrowserForTest()` 回 `{ restore, denied }`.拒絕層另存於 `denies`,**恆在全部替身之下**(不論先後):`getOverride()` 為取得替身之唯一處,沒有替身時才回 `getDenial()`.拒絕層為替身項之形式,故走與替身相同之流程:不讀登入守門、不安裝、不啟動;錯誤為 `E_BROWSER_DENIED`、固定詞彙,不帶路徑與選項值.
- 不經本層者:替身之 `next()`、`next(o)`(明確要求真啟動);`ensureChromium`(明確要求安裝).先於本層失敗者(`E_ARG`、`E_ENV`、`E_PW_VERSION`)不計入次數.
- 多層:各層獨立,任一層未還原即仍拒絕;一次拒絕使**呼叫啟動當下**之各層各加 1;`restore()` 只移除自己那一層,重複呼叫無作用,還原後 `denied()` 仍可取得.
- 盤點:`rg -n "getOverride\(" src`(命中須為定義 1 處與呼叫 2 處,即兩個入口各一);`rg -n "getDenial\(" src`(定義 1、呼叫 1).
- 測試:`unit-denyBrowserForTest`(兩入口;無替身、替身在上、還原後;先裝與後裝;`next()`、`next(o)` 不經本層;多層與還原次序;給 `autoInstall`、登入守門開啟時皆不安裝、不讀取).

### R-PW-ABSPATH 相對路徑於呼叫當下定案(跨套件規格〈輸入參數之檢測機制〉V25;唯一實作 `src/_absPath.mjs`)

- 規則:兩個啟動入口收到之路徑,檢測之後、任何等待與回調之前轉為絕對路徑,其後只用該值.Playwright 於數次等待之後才解析路徑,其間 `process.chdir` 者會建到或讀到他處.
- 轉換:已為完整路徑者原樣(不改分隔字元、不消去 `..`);`''` 原樣(表 Playwright 之暫存設定檔,`path.resolve('')` 則為工作目錄);其餘以 `path.resolve`(與 Playwright 之解析相同).本套件不依 wsemi(R-PW-NOWSEMI),故自寫;語意同 wsemi 之 `fsGetAbsPath`,惟不保留尾端分隔字元(同 Playwright).工作目錄取不到者原樣,由 Playwright 回報.
- 站點全集(路徑之對外入口逐一列出):

  | 入口 | 處置 |
  |---|---|
  | `launchChromiumPersistent(userDataDir)` | 已套(`isS2` 檢測之後) |
  | 兩入口之 `opt.executablePath` | 已套(`prepare` 之快照) |
  | 兩入口其餘轉傳鍵:`artifactsDir`、`downloadsPath`、`storageState`(字串者)、`tracesDir`;`recordHar.path`、`recordVideo.dir`、`clientCertificates[].certPath`／`keyPath`／`pfxPath` | 已套(`absLaunchPaths`;鍵之全集取自 playwright-core 1.66.1 之型別宣告,升版時核對) |
  | `args` 內之路徑(`--log-file=…`、`--load-extension=…`) | 刻意不套:無從辨認何者為路徑;README 載明請給絕對路徑 |
  | 替身之 `next(o)` | 已套(`o` 重走 `prepare`,以呼叫 `next(o)` 當下為準) |
  | `findSystemChrome` 之 `executablePath`、`getPlaywrightInfo` | 不適用:同步完成,無等待 |
  | `getChromiumLaunchOptions` | 刻意不套:只供檢視,同步回傳,路徑鍵原樣 |
  | 環境變數 `PLAYWRIGHT_BROWSERS_PATH` | 不適用:Playwright 於模組載入時決定,安裝子行程亦固定用該值(R-PW-INSTALL) |

- 盤點:`rg -n "toAbsPath\(|absLaunchPaths\(" src`(`_absPath.mjs` 以外之命中須為 3 處:`launchChromiumPersistent.mjs` 1、`_launchCore.mjs` 之 `prepare` 2).
- 對外可見之差異:替身收到者為絕對路徑;給相對之 `downloadsPath` 者 `download.path()` 為絕對.錯誤訊息不含路徑,不受影響.
- 測試:`unit-absPath`(轉換矩陣;子行程於呼叫後立即切換工作目錄,兩入口、替身與 `next(o)`;絕對路徑為對照).

### R-PW-NOWAIT 呼叫使用端函數而不等其結果(唯一實作 `src/_check.mjs` 之 `callNoWait`)

- 規則:`onTrace`、`funLog` 等不等結果之呼叫一律經 `callNoWait(fn, ...args)`:同步呼叫、不帶接收者,同步拋錯與 Promise 之 rejection 皆忽略;回傳值只有為 Promise 者才掛上處理.**只有 `then` 之一般物件不呼叫其 `then`**:資料庫之查詢建構器等於 `then` 被呼叫時才執行,掛上即等於替使用端執行一次.判準同 wsemi 之 `ispm`(不依 wsemi,故自寫).
- 鉤子(`onBrowserCreated`)不適用:其結果須等待(R-PW-HOOK 05).
- 已知限制:以 `Symbol.toStringTag` 改名之 Promise 判不出,其 rejection 成為未處理之拒絕(與 wsemi 之共用函數相同).
- 盤點:`rg -n "callNoWait\(" src`(命中須為定義 1 處與呼叫 3 處:`callTrace`、`callFunLog`、`getBrowserPid` 之 `cdp.detach`).
- 測試:`unit-callNoWait`(同步拋錯、非同步失敗、只有 `then` 之物件;呼叫之先後).

### R-PW-CLOSE 取得行程識別碼與限時關閉(入口 `src/getBrowserPid.mjs`、`src/closeBrowser.mjs`;共用 `src/_browserProc.mjs`)

| 條 | 規則 | 測試 |
|---|---|---|
| 01 | `getBrowserPid(browser, { timeProbe })` 經瀏覽器自身之 CDP 連線(`SystemInfo.getProcessInfo`)讀主行程;取不到、逾時、非物件者 `null`,不 reject;取得者記於以瀏覽器物件為鍵之 WeakMap | `unit-closeBrowser`、`api-closeBrowser` |
| 02 | **只結束自己之瀏覽器**:`closeBrowser` 之 `opt.pid` 只認與該瀏覽器物件所記者相同之值,其餘視為未給;且須於結束之前再核對 `isConnected() === true`(行程仍在時,系統不會把其識別碼配給他人).已斷線者 `'gone'`,判不出者 `'unverified'`,皆不結束 | `unit-closeBrowser` |
| 03 | 關閉之等候期間斷線即視為已關閉:Playwright 之 `close()` 於斷線後仍等行程結束與刪除暫存設定檔才返回 | `unit-closeBrowser`、`api-closeBrowser` |
| 04 | 不拋錯,以結果字串表示(`closed`、`killed`、`unconfirmed`、`failed`、`no-pid`、`gone`、`unverified`),故可置於 `finally` 而原錯誤照常拋出 | `unit-closeBrowser` |
| 05 | 時限:`timeClose`(10000)、`timeProbe`(5000)為 N2 `timer`,0 表不限;整體至多約 `timeClose` 加兩倍 `timeProbe`;不留計時器 | `unit-closeBrowser` |
| 06 | 重複或同時呼叫:`close()` 進行中者共用,行程只結束一次 | `unit-closeBrowser` |
| 07 | 結束行程共用 `_install.mjs` 之 `killTree`(R-PW-HIDE;Windows `taskkill /T /F`),不另寫 | `unit-closeBrowser`、`api-closeBrowser`(真 headless shell,主行程懸置) |

- 只用於本機以 `launchChromium` 啟動之 `Browser`;`BrowserContext` 與連到他機者不適用(README 載明).

### R-PW-HOOK 啟動後鉤子(排程第 636 項,2026-11-26;入口 `src/onBrowserCreated.mjs`,唯一實作 `src/_launchCore.mjs` 之 `withHooks`、`getHooks`、`pushHook`、`removeHook`、`closeQuietly`)

- 背景:使用端須對每個啟動出之瀏覽器做同一件事(如掛路由),而 `setBrowserTypeForTest` 為替換非疊放,使用端只能各自在自己之替身內包裝 `launch`;本項提供可疊放之「瀏覽器建立後」鉤子,使用端一行掛上.
- 名稱與簽章依本庫風格定(草案之 `info.options` 不提供:鉤子無需,且合併後選項含執行檔路徑、代理等,要看另用 `getChromiumLaunchOptions`).

| 條 | 規則 | 測試 |
|---|---|---|
| 01 | `onBrowserCreated(hook)`:`hook` 非函數即同步 throw `E_ARG`(`invalid hook: must be a function`,工廠類);回傳還原函數 | `unit-onBrowserCreated` 01;變異 H09 |
| 02 | **套用點單一包裝**:`runLaunch`、`runLaunchPersistent` 各以唯一之 `return withHooks(go, hs, st, fn, kind)` 結束,涵蓋「真 BrowserType／替身」兩條路徑,共 4 條返回路徑皆經它;`target` 為最終回傳給呼叫端者(`Browser`／持久 `BrowserContext`),`info` 為凍結之 `{ fn, kind: 'browser'\|'persistent' }`;鉤子完成前啟動不 resolve | `unit-onBrowserCreated` 02;`api-onBrowserCreated`(真 launchChromium、真 launchChromiumPersistent 各一,路由效果作用於頁面);變異 H08a～H08e |
| 03 | **與 `setBrowserTypeForTest` 正交**:自設替身時鉤子仍生效;兩層替身只呼叫頂層(替換)而鉤子只一次(疊放);替身內 `next()`、`next(o)` 皆只套一次(內層 `runLaunch(o2, fn, false)` 之 `useOverride=false` 時 `hs=[]`) | `unit-onBrowserCreated` 05;`api-onBrowserCreated`(真 `next()`／`next(o)`);變異 H06a、H06b |
| 04 | **只對最終成功者套一次**:`withHooks` 包在 `launchWithInstall` 之外;啟動失敗、安裝失敗不呼叫鉤子;autoInstall 之「安裝後再啟動」失敗之嘗試不產生瀏覽器 | `unit-onBrowserCreated` 06、11;變異 H17 |
| 05 | **疊放且串行**:全部鉤子依註冊順序逐一 `await`(前一個完成後才開始下一個);鉤子回傳值忽略(不取代 `target`) | `unit-onBrowserCreated` 03、06;`api-onBrowserCreated` 疊放案;變異 H03、H04、H11 |
| 06 | **失敗**:鉤子拋錯或 reject(含非 Error 值)→ 先 `closeQuietly(target)`(關閉之錯誤吞掉、target 無 `close` 亦可)、**關閉完成後**才以固定詞彙 `E_LAUNCH_HOOK`('browser launch hook failed',無 cause,不附原錯誤)reject;後續鉤子不執行;已執行者不回滾;原錯誤與序號只交 `funLog('hook-error', { fn, index, code }, 原錯誤)` | `unit-onBrowserCreated` 07、08;`api-onBrowserCreated`(真瀏覽器 `isConnected()` 為 false、持久 context 已觸發 `close`);變異 H01、H02、H10、H12、H15 |
| 07 | **還原**:只移除自己那一份(以項目物件辨識,不論還原順序),重複呼叫無作用;同一函數註冊兩次呼叫兩次、各自還原 | `unit-onBrowserCreated` 04;變異 H07 |
| 08 | **快照**:每次啟動於**呼叫當下**(`runLaunch`／`runLaunchPersistent` 之首個敘述,先於 `prepare` 之任何 await 與呼叫端回調)取 `getHooks()`(陣列複本);啟動進行中(含 `onTrace` 回調內)才註冊／還原者不影響該次 | `unit-onBrowserCreated` 10、10b;變異 H05、H18 |
| 09 | **觀察**:每個鉤子完成後 `onTrace({ type: 'browser-hook', fn, index })`,失敗 `browser-hook-failed({ fn, index, code })`;凍結、未給 `onTrace` 不組事件、回調拋錯與 rejection 忽略 | `unit-onBrowserCreated` 09;變異 H14、H16 |
| 10 | 不為鉤子設時限(鉤子須會完成;失敗時 `closeQuietly` 亦無時限);鉤子內不得再觸發同一鉤子之啟動(清單為全域,會遞迴);`LAUNCH_HOOK_TIMEOUT_MS` 之餘裕涵蓋鉤子之合理耗時 | README、JSDoc(已知限制,無測試) |

- 站點全集與盤點:鉤子之套用只在 `withHooks`;盤點指令 `rg -n "withHooks\(" src`(命中須恰 2 處呼叫＋1 處定義:`runLaunch`、`runLaunchPersistent`)、`rg -n "getHooks\(" src`(須只在這兩處與定義);`launchWithInstall` 內不得出現鉤子(變異 H17).
- 變異清單(2026-11-26,於鏡像根逐一植入,須皆轉紅):H01 失敗不關閉;H02 失敗後後續鉤子仍執行;H03 倒序;H04 不 await;H05 `getHooks` 不回快照;H06a／b 內層 `next(o)` 亦套;H07 還原移除最後一項;H08a～e 各入口×路徑不套;H09 不檢型別;H10 訊息帶原錯誤;H11 回傳值取代 target;H12 關閉之錯誤不吞;H13 info 不凍結且 kind 恆 browser;H14 不發事件;H15 原錯誤不交 funLog;H16 index 錯位;H17 於 `launchWithInstall` 內套(每次嘗試皆套);H18 快照改於 `prepare` 之後取.
