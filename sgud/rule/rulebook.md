# 規則帳本

本檔為套件設計與開發階段之規則帳本(藍圖),為要求程式碼須長成什麼樣,或由規格產出之測試(項目/說明/流程)有哪些,包含軸、單一擁有者、已知限制、破壞性變更紀錄,以及對應是哪些測試檔案或指令等,由agent自行編列、擴充與維護.當前已做到哪些記於`sgud/state/state.md`.過長時依類型拆為`rulebook_<類型>.md`,本檔只留索引.

- 規格來源:排程第 442 項之設計報告(定稿,2026-11-13;下稱「設計」)與主控裁示(2026-11-13,四項皆甲).本套件 `CLAUDE.md` 定位句:統一以 Playwright 啟動瀏覽器之工具(啟動參數、瀏覽器之取得與檢查).
- 背景:Windows 上 Chromium 153 起每啟動一個新瀏覽器根行程即以無效密碼呼叫一次 `LogonUser`(錯誤密碼次數 +1,本機原則 10 次即鎖定);停用功能 `AutofillAiWalletPrivatePasses` 即不發生;Chromium 對兩個 `--disable-features` 只取最後一個.

## 一、套件內規則

### R-PW-MERGE 合併(設計 §3.1;唯一實作 `src/getChromiumLaunchOptions.mjs` 之 `mergeParsed`)

| 條 | 規則 | 測試 |
|---|---|---|
| 01 | 輸出之命令列恰一個 `--disable-features`,＝〔內附表預設,除非呼叫端 ignore 含預設串〕＋守門功能＋呼叫端項(排序、去重),置於 `args` 最後一個元素;`ignoreDefaultArgs` 加入內附表預設串(精確) | `unit-mergeFeatures`(預設、F18、第4步);`api-pwDrift`(真命令列 16 格矩陣、接線) |
| 02 | 呼叫端之功能開關一切寫法(開關名去前置 `-`、ASCII 轉小寫、取 `=` 前為 `disable-features`／`enable-features`;無值、多個)一律吸收 | `unit-mergeFeatures` F4;變異 M3 |
| 03 | `args` 任一元素非原始字串、≠ 去頭尾空白之形式、非 `-` 開頭、等於 `--`、開關名為 `single-argument`、含控制字元(C0、DEL、**C1**——U+0085 於 Windows 之 Chromium 被當空白修剪,`'--\u0085'` 即成終止符,2026-11-13 headless shell 實證),或功能項不合 `^\*?[A-Za-z0-9_]+([<:][\x21-\x7e]*)?$`,或元素數非 0～10000 之整數 → 整個 `args` 視為 `[]`(守門照加,K3) | `unit-mergeFeatures` F4、F5、F16、F17;`unit-opt` A3;變異 M4、M13 |
| 04 | `ignoreDefaultArgs` 須為元素皆非空字串之陣列(`true` 不收);其中功能開關樣式之項一律剔除(F7);含與預設串完全相同之項表「不要 Playwright 預設清單」(enable 同理) | `unit-mergeFeatures` F6、F7、第4步;`api-pwDrift` 呼叫端案 |
| 05 | enable 於「呼叫端給了 enable 開關(含無值)」「要去掉預設 enable」「呼叫端 disable 與預設 enable 同名」任一成立時處理;剔除功能名(去 `*`、取 `<`／`:` 前)屬守門者與同時出現在呼叫端 disable 者(原則 3);與預設 disable 同名者不改行為、debug 提示 | `unit-mergeFeatures` F8、原則3(3 案)、提示案;變異 M14 |
| 06 | 合併串恰等於預設串者不加 ignore、不另附(F18) | `unit-mergeFeatures` F18(以假想之未來內附表) |
| 07 | 預設 enable 依呼叫時之 `PLAYWRIGHT_LEGACY_SCREENSHOT`:真值時只省略內附表 `enableLegacyOmit` 之項、餘項仍給(1.64.1 預設 enable 僅一項,故當時為「無預設 enable」;1.65.1 起餘項 `SkipListAccountsWithoutGaiaCookies` 仍給,命令列仍恰一串 enable);規則之意圖不變:合併所認定之 Playwright 預設 enable 須與其實際命令列一致 | `unit-mergeFeatures`(未設 1 案、已設 2 案,含鑑別力前提斷言);`unit-setBrowserTypeForTest`(回調改環境後重新合併);`api-pwDrift`(legacy 隔離行程之真命令列:基準之 enable ＝ 表扣除 `enableLegacyOmit`,合併後 enable 恰一串);變異:`getDefaultEnableFeatures` 於 legacy 改回 `[]` 時上列三處轉紅 |
| 08 | `ignoreAllDefaultArgs`、自用鍵(`autoInstall`、`installDeps`、`installTimeout`、`lang`、`debug`、`funLog`、`onTrace`)、`__testHook*` 不轉傳(提示不含鍵名);`channel`、`executablePath` 恆為輸出之自有鍵(未給為 `undefined`,蓋過 Playwright 用戶端之 `_defaultLaunchOptions`);`ignoreAllDefaultArgs` 不須如此帶出:Playwright 用戶端於合併全域預設後,一律以該次之 `ignoreDefaultArgs` 重算此鍵,全域預設所設者不生效(1.66.1 讀碼並實測送往伺服端之參數;自用鍵與 `__testHook*` 於全域預設內者不影響啟動);其餘鍵原樣轉傳(V7、V8) | `unit-mergeFeatures` 第10步、全域預設案、全域預設之 `ignoreAllDefaultArgs` 案(升版改變重算方式時轉紅);`api-pwDrift` 全域預設案;變異 M5、M19 |
| 09 | 同組輸入不同順序之輸出開關字串相同(原則 2);不改寫呼叫端物件(V9);每次回新物件;`getChromiumLaunchOptions` 永不拋錯(內部缺陷時回只含守門之保底輸出) | `unit-mergeFeatures` |

### R-PW-LANG 啟動語系預設(排程第 585 項,2026-11-21;唯一實作 `src/getChromiumLaunchOptions.mjs` 之 `mergeParsed` 第 3b 步、`getSystemLang`、`isLangStr`)

- 背景:Chromium 159(headless shell／chromium revision 1255)不再繼承主機系統語系,應用程式語系預設 en-US(156、revision 1248 繼承;161、revision 1260 同為 en-US);generic 字族(`sans-serif`)隨語系選字(Windows 繁中主機:拉丁字微軟正黑體 → Arial、中文字微軟正黑體 → Microsoft YaHei,14px 行高 19 → 16);Playwright context 之 `locale` 只改 `navigator.language`、不改字型.`--lang` 補回.
- 選項 `opt.lang`:**語系字串或 `false`**(自用鍵,不轉傳).理由:單一選項即涵蓋「指定／關閉／預設」三態,不增「布林＋字串」之冗餘組合(`lang:'x'` 而 `useSystemLang:false` 之矛盾格);種類為 R-PW-OPT 既有種類之併用(S 型之語法檢測＋B1 之 `false`),無效者依 K3 視為未給並於 `debug` 提示(V19 格式).語法 `isLangStr`:`^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$` 且長度 ≤35(單一語系;不含逗號、底線、空白、控制字元;與系統語系共用同一判準).

| 條 | 規則 | 測試 |
|---|---|---|
| 01 | 預設:呼叫端 `args`(有效者)無 lang 開關且 `opt.lang` 非 `false` 時,命令列補**恰一個** `--lang=<語系>`;語系＝`opt.lang`(有效字串)否則主機系統語系 `Intl.DateTimeFormat().resolvedOptions().locale`(每次合併時取得,不快取) | `unit-lang`(預設、各語系值、不快取);`api-lang`(真 headless shell:`navigator.language`、字型、行高);`api-pwDrift`(真命令列:16 格矩陣、接線、`next()`、四種呼叫);變異 L01、L10 |
| 02 | 取不到(Intl 不存在、建構式或 `resolvedOptions` 拋錯、`locale` 非字串或不合語法)→ 不補、不寫死任何語系;輸出與無本功能時完全相同 | `unit-lang`(16 種取不到之形態);變異 L06 |
| 03 | 呼叫端優先:`args` 含開關名為 lang 之任何寫法(`--lang=…`、`-lang=…`、大小寫、無值、空值)者原樣保留於原位、不補(全命令列之 lang 開關即呼叫端所給者;給兩個即兩個);`opt.lang` 為字串而 `args` 已有者 `opt.lang` 不採用並於 `debug` 提示(`opt.lang is ignored because args already contains a --lang switch`);`args` 整鍵無效(R-PW-MERGE 03)時其內之 `--lang` 一併捨棄、改補預設 | `unit-lang`(7 種寫法、兩個 lang、與功能開關並存、衝突提示、整鍵無效);`api-lang`(`callerArgs` 同 `optEn`);變異 L02、L09、L16 |
| 04 | `opt.lang`:有效字串→改補該語系(不讀系統語系);`false`→不補(`args` 已有者仍原樣保留);`null`／`undefined`／無效(`true`、`''`、含空白／底線／逗號／非 ASCII、過長、非字串)→視為未給(取系統語系)並於 `debug` 提示 `invalid opt.lang: must be a locale string such as 'en-US' or false, using default the system language`(不含值);每鍵只讀一次(V11);存取拋錯視為無效 | `unit-lang`(22 種無效值、V11、存取器拋錯、提示全文與一次性);`api-lang`(`off`、`optEn`、`optJa`);變異 L03、L05、L08 |
| 05 | 位置:`args` ＝呼叫端其餘 args(原序)＋`--lang`＋〔`--enable-features`〕＋合併 `--disable-features`(R-PW-MERGE 01:仍恆為最後一個元素);輸出與輸入順序無關(原則 2) | `unit-lang`(位置、順序無關、`assertGuarded`);變異 L04、L15 |
| 06 | 兩入口(`launchChromium`、`launchChromiumPersistent`)與 `getChromiumLaunchOptions` 經同一合併,結果一致;`finalGate` 於 `PLAYWRIGHT_LEGACY_SCREENSHOT` 改變而重新合併時 lang 仍恰一個;`next(o)` 重走完整流程;`fallbackOptions`(內部缺陷之保底)只含守門、不含 lang(R-PW-MERGE 09) | `unit-lang`(8 種輸入 × 系統語系有／無 × 兩入口之替身、finalGate 案、保底案);`api-lang`(`persistentDefault`＝`default`);`api-pwDrift`;變異 L12～L14(逐點植入) |
| 07 | `opt.lang` 不轉傳給 Playwright(`SELF_KEYS`);其餘未宣告之鍵(如 context 之 `locale`)仍原樣轉傳,且不影響本項 | `unit-lang`;`api-lang`(`defaultCtxLocaleEn`:語系變而字型不變);變異 L07 |
| 08 | `getPlaywrightInfo().systemLang`＝本套件預設將補入之主機系統語系(同一取得函數 `getSystemLang`;取不到 `''`;深凍結) | `unit-lang`;變異 L11 |
| 09 | 真瀏覽器之實證(headless shell revision 1255 與 1260〔2026-12-25〕,Windows 繁中主機):預設 `navigator.language` 為主機語系、`sans-serif` 拉丁字與中文字皆微軟正黑體;`lang:false` 為 en-US、Arial／Microsoft YaHei;兩者行高、寬度不同(鑑別力);主機系統語系為 en-US 者「預設 ≠ 關閉」之案略過(略過不算通過) | `api-lang`(子行程 `test/tools/langProbe.mjs`) |

- 站點全集(R-PW-LANG 之「須經同一合併」之處):①`mergeParsed`(唯一實作)——被 `getChromiumLaunchOptions`、`_launchCore.prepare`(兩入口)、`_launchCore.finalGate`(重新合併)三處呼叫;②`getPlaywrightInfo`(呈現);③`fallbackOptions`(刻意不套:保底只含守門).盤點指令(命中須只在 `mergeParsed` 與其輔助):`rg -n "SW_LANG|getSystemLang|isLangStr" src`、`rg -n "mergeParsed\(" src`;防空集合:前者須命中 `src/getChromiumLaunchOptions.mjs`.
- 既有測試之處置:`unit-mergeFeatures`、`unit-opt`、`unit-setBrowserTypeForTest` 之斷言為 `args` 之完整內容與長度,於 `before` 以 `test/tools/sysLang.mjs` 之 `muteSysLang()` 令主機系統語系取不到(斷言本身未改、未放寬),使之不隨主機語系而變;語系預設之斷言集中於 `unit-lang`.新增測試若斷言 `args` 之完整內容,須先固定系統語系(`setSysLang`／`muteSysLang`).
- 變異清單(R-PW-LANG;於 `./tmp` 之副本逐一植入,跑所列測試,須皆轉紅;2026-11-21 共 16 個皆轉紅,數字見該輪報告):L01 預設不補;L02 呼叫端 lang 偵測改為 `startsWith('--lang')`;L03 `lang:false` 不關閉;L04 lang 置於合併 disable 之後;L05 語系字串不檢測(只判非空);L06 取不到時寫死 `en-US`;L07 `lang` 不列自用鍵;L08 忽略 `opt.lang` 之字串;L09 拿掉呼叫端優先;L10 系統語系於模組載入時快取;L11 `getPlaywrightInfo().systemLang` 恆 `''`;L12／L13 持久／非持久入口各自去掉 `--lang`;L14 `finalGate` 重新合併後去掉 `--lang`;L15 lang 置於呼叫端其餘 args 之前;L16 衝突時不提示.
- 未驗(不視為已證):真 Chrome／Edge／完整 Chromium 之語系行為(本項只實測 headless shell revision 1255、1260);有頭;Linux／macOS;非 zh-TW 主機之字型(`api-lang` 之字型案在非 Windows 或非 zh-TW 主機略過).

### R-PW-TABLE 內附表與版本(設計 §3.2)

- `src/pwDefaults.mjs` 對應 `package.json` 之 `playwright-core` 精確版本;實裝版本 ≠ 表即拒絕啟動 `E_PW_VERSION`(F1).表不由腳本產生.
- 升版流程:以 `npm i playwright-core@<版> --save-exact` 改精確版本(不得改宣告後 `npm i`,會繞過冷卻期)→ `api-pwDrift` 轉紅並印出實際清單與靜態抽取 → 人工更新表(同時改 `test/unit-pkg.test.mjs` 寫死之版本字串) → 全套綠(含 `api-realChromeGuard` 實際通過)→ 發布 → 全庫連動.
- 表之鍵:`version`、`disableFeatures`、`enableFeatures`、`enableLegacyEnv`、`enableLegacyOmit`(legacy 環境變數為真時 Playwright 自預設 enable 省略之項)、`guardFeatures`、`channels`.
- 升版核對清單(每次升版逐項,人工讀 `node_modules/playwright-core/lib/coreBundle.js`;Playwright 之 release notes 不載啟動開關之變動,1.65.1 即然):①`chromiumSwitches.ts` 段之 `disabledFeatures`、`enabledFeatures()`(含條件式項目,如 legacy 環境變數省略何項);②registry 之 Chromium 系通道全集與 Windows 前綴/後綴(`_findChrome.mjs` 所仿);③錯誤訊息詞 `Executable doesn't exist at`、`Host system is missing dependencies`、`Missing system dependencies`(`_launchCore.mjs` 之比對),**除字串仍在外,另查 registry 之 chromium 與 headless shell 兩項是否仍會走到產生該訊息之檢查**(1.66.0 起已無 `_validateHostRequirements`;見下列變更紀錄);另查 `launchProcess` 之紀錄格式 `[pid=N][err] …`、`[pid=N][out] …`、`[pid=N] <process did exit: exitCode=…, signal=…>`、命令列 `<launching> …`,以及 Call log 各列之前綴(`- `、重複列之 `N × `、終端機色碼)未變(缺動態函式庫之判定所依,見 R-PW-DEPS),並於 Linux 容器跑 `test/tools/linuxDepsProbe.mjs` 之 `shell true`、`full true` 各一次,另查 `transformCommandsForRoot` 仍為「root 用 sh、有 sudo 用 sudo、否則 su」(缺權限訊息之判定所依,R-PW-DEPS 05);④CLI 選項 `--no-remove`、`--only-shell`、`--no-shell`、`install-deps`,標記檔(`browserDirectoryToMarkerFilePath`、`readDescriptors`、`_downloadExecutable`):檔名 `INSTALLATION_COMPLETE`、位於 `<瀏覽器目錄>/<種類,連字號換底線>-<修訂號>/` 之下、解壓完成後才寫入、有標記即略過下載而不查執行檔、安裝全程持有目錄鎖(R-PW-INSTALL 02、05),下載失敗之原文 `Failed to download `、`Download failed: `(R-PW-INSTALL 02、04),開始下載之列 `Downloading <標題> (playwright <名稱> v<修訂號>) from <網址>`(`install-download` 所依,R-PW-TRACE);⑤用戶端 `launch`、`launchPersistentContext` 對全域預設之合併,仍以該次之 `ignoreDefaultArgs` 重算 `ignoreAllDefaultArgs`(R-PW-MERGE 08);本套件取用之內部介面:`playwright-core/lib/coreBundle` 之 `utils.debugMode`、`registry.registryDirectory`、`registry.registry.findExecutable(…)` 之 `executablePath()`、`name`、`revision`,package `exports` 仍列 `./lib/coreBundle`;⑥`api-pwDrift` 之 legacy 隔離行程案(真命令列)與真 Chrome／Edge／完整 Chromium 之一次性守門實證.
- 表之變更紀錄:1.64.1 → 1.65.1(第 440 項,2026-11-21):disable 18 → 16 項(去 `DialMediaRouteProvider`、`GlobalMediaControls`、`BlockOriginHeaderModificationOnRedirect`、`Translate`、`AutoDeElevate`;增 `HttpsFirstBalancedModeAutoEnable`、`TcpPortRandomizationWin`、`PreconnectToSearch`);enable 1 → 2 項(增 `SkipListAccountsWithoutGaiaCookies`,且 legacy 環境變數自此只省略 `CDPScreenshotNewSurface`、不再整串省略 → 新增 `enableLegacyOmit` 與 R-PW-MERGE 07 之修正);`channels` 10 項不變;registry 之 Chrome/Edge 路徑不變.
- 表之變更紀錄:1.65.1 → 1.65.2(第 1041 項,2026-12-11):只改 `version`;`disableFeatures`(16 項)、`enableFeatures`(2 項)、`enableLegacyEnv`、`enableLegacyOmit`、`guardFeatures`、`channels`(10 項)皆不變.兩版之 `lib/coreBundle.js`、`browsers.json`、`cli.js` 逐位相同(sha256),故升版核對清單①～⑤逐項相同;差異只在第三方打包檔 `lib/utilsBundle.js`(cross-spawn 7.0.6 → 7.1.0,於套件內只供 MCP 之 `StdioClientTransport`,不在啟動瀏覽器之路徑)、traceViewer 介面檔與 `package.json` 之版本號;瀏覽器 revision 1255 不變.
- 表之變更紀錄:1.65.2 → 1.66.1(第 1565 項,2026-12-25):`disableFeatures` 16 → 17 項(增 `SuppressFullscreenFromUnfocusedView`,位於 `PaintHolding` 之後);`enableFeatures`(2 項)、`enableLegacyEnv`、`enableLegacyOmit`、`guardFeatures`、`channels`(10 項)不變,registry 之 Chrome/Edge 路徑不變.瀏覽器 revision 1255 → 1260(Chromium 159.0.8154.6 → 161.0.8219.4).表以外之啟動開關另增 `--optimization-guide-performance-class=8`(非功能開關,不影響合併).
  - 核對清單③之發現:chromium 與 headless shell 之 `_validateHostRequirements` 於 1.66.0 移除,缺系統相依之訊息不再產生;1.63.0～1.65.2(1.60.0～1.62.0 之 x64 亦同),該檢查傳入之資料夾名(`chrome-linux`、`chrome-win`)與實際解壓者(`chrome-linux64`、`chrome-linux-arm64`、`chrome-win64`、`chrome-headless-shell-*`)不同,本即不作用;1.62.0(含)以前之 Linux arm64(實際資料夾即 `chrome-linux`)有效(已抽 1.60.0、1.61.1、1.62.0).故啟動時之 `installDeps: true` 不能依賴該訊息,改由瀏覽器之標準錯誤與離開碼判定(R-PW-DEPS);`ensureChromium({ installDeps: true })` 不經此判斷.
- 測試:`api-pwDrift`(未合併之基準與表逐項相同、靜態抽取一致、legacy 隔離行程之真命令列)、`unit-env`(版本不符)、`unit-pkg`(依賴精確版).變異 M8.

### R-PW-ENV 環境(設計 §2.2 第②步、F14、F15)

- `PWDEBUG` 為 inspector 值(Playwright `debugMode` 語意:非 `''`、`console`、`0`、`false`)時 `E_ENV`;來源三者任一:本模組載入時之快照、呼叫時之值(依 Playwright `getFromENV` 依序讀 `PWDEBUG`、`npm_config_pwdebug`、`npm_package_config_pwdebug`)、Playwright 實際採用之 `debugMode()`.
- `SELENIUM_REMOTE_URL` 有值即 `E_ENV`;兩入口一致(原則 4).
- 最後檢查(`finalGate`):實際呼叫 BrowserType(真或替身)之前、一切回調之後,同步再檢環境(E_ENV),且 `PLAYWRIGHT_LEGACY_SCREENSHOT` 於合併後改變即依現值重新合併.
- 測試:`unit-env`(含隔離行程之載入時設定／載入後設定／playwright-core 先載入／npm_config 變體／對照);`unit-setBrowserTypeForTest`(回調改環境兩案);變異 M6、M7、M15、M15b.

### R-PW-ORDER 兩入口同一順序(原則 4)

①快照 opt → ②環境 → ③版本 → ④登入守門 → ⑤合併 → ⑥BrowserType(或替身)→ ⑦受管缺檔依 `autoInstall` 安裝一次再啟動一次.有替身時略過④(替身不一定真啟動,亦可以 `next(o)` 改啟動他種),改由其 `next()`、`next(o)` 真啟動前之重讀判定,`next(o)` 之內層亦略過④(`prepare` 之 `viaFake`),故各只讀一次,次序為 `launch-options` → 讀取 → 啟動或 `logon-reject`;⑦於替身與其 `next()`、`next(o)` 皆不作用(R-PW-SEAM).`launchChromiumPersistent` 之 `userDataDir` 非字串 → reject `E_ARG`,先於①.實作:`src/_launchCore.mjs` 之 `prepare`.測試:`unit-env`(順序兩案)、`unit-logonGuard`(兩入口).

### R-PW-OPT 輸入檢測(設計 §7;dspec〈輸入參數之檢測機制〉§7 之 w-playwright 例外)

- 不依 wsemi;`src/_check.mjs` 為最小實作,種類語意對齊 wsemi 同名種類(O1、B1、S1、S2、S3、F1、A3、N2 `'timer'`);`opt.lang`(語系字串或 `false`)見 R-PW-LANG 04,語法判準 `isLangStr` 於 `src/getChromiumLaunchOptions.mjs`.opt 每鍵只讀一次(V11);非預期之值視為未給、改用預設(K3);`opt.debug` 時以固定詞彙提示(不含值,K9、V20;同函數同鍵同原因每行程一次;有 `funLog` 交 `funLog('warn', msg)`,否則 `console.warn`).
- O1(一般物件)之判式:原型為 `null`,或原型之原型為 `null`(`isO1`).不以 `Object.prototype` 之物件身分比較:他領域(`node:vm` 等)之 `Object.prototype` 是另一個物件,以身分比較會使整份 `opt` 靜默失效.類別實例、陣列、`Object.create({})` 之原型之原型不為 `null`,照舊不收.與 wsemi 同名種類之差:原型為「無原型之物件」者本套件收(如 `Object.create(Object.create(null))`).
- `opt` 本身不可用(非一般物件、已撤銷之 Proxy)時,各鍵一律取預設;提示與否只看其**自有**之 `debug`、`funLog`(`readOwn`,不讀繼承者,拋錯視為未給).測試 `unit-opt`.
- N2 `'timer'`:0 於各鍵皆表不限,故須明給 0 才得 0;負者(含數字 `-0`、`'-0'`、轉值後為 `-0` 之 `'-1e-999'`)與非零而轉值後為 0 之字串(`'1e-999'`)皆無效,用預設(實作 `parseTimer`;`-0` 與 `'-0'` 較 wsemi 同名種類嚴).站點只有 `optTimer` 之兩處(`installTimeout`、`ensureChromium` 之 `timeout`;盤點 `rg -n "optTimer\(" src`);啟動之 `timeout` 為 Playwright 之選項,原樣轉傳.測試 `unit-opt`、`unit-installBudget` 11;變異 T01(不拒負字串)、T02(不拒轉值後為 0 者)、T03(指數內之數字亦算非零,使 `'0e5'` 誤判為無效).
- 自用鍵:`debug`、`funLog`、`onTrace`、`autoInstall`、`installDeps`、`installTimeout`(排程第 636 項;N2 `timer`,預設 `INSTALL_BUDGET_MS`,0 不限,無效改預設並提示)、`lang`;皆不轉傳(`SELF_KEYS`).
- 測試:`unit-opt`(V24 矩陣、讀次數、撤銷之 Proxy、提示全文);`unit-installBudget`(`installTimeout` 之有效／無效矩陣與提示全文).

### R-PW-ERR 錯誤契約(設計 §2.3;dspec〈診斷輸出與遮罩〉D1 例外、D2、D3)

- Promise 一律 reject 帶 `code` 之 `Error`,訊息固定詞彙(版本號可附),無 `cause`;Playwright 原錯誤只交 `opt.funLog('launch-error', { fn, code }, 原錯誤)`;不自寫遮罩.安裝失敗亦同:`E_INSTALL` 不附子行程輸出之尾段,亦不另立屬性放它(D1 例外之條件為對外錯誤不含任何外部原文;輸出可含自訂下載來源之網址);要看輸出者給 `funLog`(`'install-output'`),只要知道下載了什麼者用 `onTrace` 之 `install-download`.
- code 全集:`E_ARG`、`E_ENV`、`E_PW_VERSION`、`E_LOGON_GUARD`、`E_BROWSER_MISSING`、`E_LAUNCH_TIMEOUT`、`E_LAUNCH`、`E_INSTALL`、`E_LAUNCH_HOOK`(排程第 636 項:`onBrowserCreated` 之鉤子失敗,見 R-PW-HOOK).
- 測試:`unit-setBrowserTypeForTest`、`unit-env`、`unit-ensureChromium`、`unit-onBrowserCreated`.

### R-PW-TRACE 觀察回調(dspec〈計時器〉§2;getTrace 單一擁有者之 w-playwright 例外)

- `onTrace` 同步呼叫、不帶接收者、拋錯與 rejection 忽略、事件凍結且只含原始值;未給不組事件.事件:`launch-options`(帶檢測後之 `autoInstall`、`installDeps`:兩者不轉傳,替身收不到,使用端之接線測試由此核對)、`env-reject`、`version-reject`、`logon-reject`(前置檢查與真啟動前之重讀共用 `guardLogon` 發出)、`install-start`、`install-join`(加入進行中之系統相依安裝,取代 `install-start`;見 R-PW-DEPS 06)、`install-download`(見下)、`install-done`、`install-fail`(`exitCode`:逾時、無法啟動、由訊號結束為 -1,裝完而執行檔不在為 0)、`browser-hook`、`browser-hook-failed`(後兩者見 R-PW-HOOK).`funLog` 同語意(標籤:`warn`、`launch-error`、`hook-error`、`install-output`、`install-error`).
- `install-start` 表開始一次安裝:安裝程式檔不存在或讀不到者不起子行程,仍發此事件而以 `install-fail`(`exitCode: -1`)收尾(2026-12-29 裁定,使事件成對);其餘各起一個安裝子行程.每一個 `install-start`、`install-join` 各配一個 `install-done` 或 `install-fail`;`install-done` 表該次安裝可用(受管瀏覽器者已核對執行檔).例外:`install-fail`(`exitCode: 0`)之後執行檔已由他行程裝好者,不再安裝而成功,其後無事件(R-PW-INSTALL 05).`funLog` 之 `install-error` 帶 `{ kind, exitCode }`:無法啟動為 -1,標記檔取不走、放不回或刪不掉為 0.
- `install-download`(`kind`、`name`、`revision`):安裝子行程之標準輸出每出現一列 `Downloading <標題> (playwright <名稱> v<修訂號>) from <網址>` 發一件(`reDownloadItem`;逐列辨識,一列可分段到達;尚未換行之輸出只留前 `HEAD_MAX` 字元),Playwright 重試時再印而再發.只取名稱與修訂號,**不帶網址**(下載來源可由環境變數自訂).環境變數 `npm_config_loglevel` 為 `silent`、`error`、`warn` 時 Playwright 不印此列,即無此事件,故不得以「無此事件」判定未下載.格式之釘住案直接執行 Playwright 之輸出函數,升版改格式時轉紅.
- 測試:`unit-setBrowserTypeForTest`(`launch-options`)、`unit-ensureChromium`(`install-download`、重讀拒絕之 `logon-reject`)、`unit-logonGuard`、`api-installBudget`(`install-download`:真安裝程式對本機替身主機,被略過者無此事件、三個行程同時遇到者合計一件;下載主機不可連而重試者,件數等於安裝程式原始輸出〔自 `funLog` 計數〕內開始下載之列數,不得去重後才比對).子行程須清除 `npm_config_loglevel`(`test/tools/runChild.mjs` 之 `ENV_DROP`),否則結果隨執行方式而異.以事件同步(安裝逾時等以 reject 事件為同步點,不以固定等待).

### R-PW-INSTALL 受管瀏覽器之取得(設計 §4)

- `ensureChromium` 與 `autoInstall` 共用 `src/_install.mjs`:`process.execPath` 執行本套件所依之 `playwright-core/cli.js install --no-remove --only-shell|--no-shell chromium`(Linux 且 `installDeps` 另 `install-deps chromium`);`windowsHide: true`;子行程 `PLAYWRIGHT_BROWSERS_PATH` 固定為載入時 Playwright 之 `registryDirectory`(F22);逾時以 `taskkill /T /F`(Windows)結束子行程樹.
- `autoInstall`、`installDeps` 預設 false;受管缺檔且未自動安裝 → `E_BROWSER_MISSING`.Linux 缺系統相依之判定與安裝見 R-PW-DEPS.
- 安裝有整體上限(排程第 636 項,見 R-PW-BUDGET):`autoInstall` 以 `opt.installTimeout`(預設 `INSTALL_BUDGET_MS`)、`ensureChromium` 以 `opt.timeout`(預設 `INSTALL_BUDGET_MS`),明確給 0 才不限.
- 測試:`unit-ensureChromium`(注入替身)、`api-autoInstall`(真下載,空 `PLAYWRIGHT_BROWSERS_PATH`)、`unit-installBudget`、`api-installBudget`.變異 M11、M12.

| 條 | 規則(2026-12-26;唯一實作 `src/_install.mjs`) | 測試 |
|---|---|---|
| 01 | 受管瀏覽器之安裝以離開碼 0 結束後,核對該種類之執行檔存在(`isManagedInstalled`;路徑取自 Playwright 之 registry,同啟動時所找者;取不到路徑者不核對).判定在 `runInstall` 之內,`ensureChromium` 與 `autoInstall` 共用;系統相依不核對 | `unit-ensureChromium`(兩種類 × 兩入口;路徑與 Playwright 缺檔訊息所載者相同,隔離行程 `test/tools/managedPathProbe.mjs`);`api-installBudget`(真 CLI,標記檔與執行檔皆在者只執行一次);變異 F01、F04、F05、F07、F09 |
| 02 | 執行檔不在(標記檔 `INSTALLATION_COMPLETE` 在而執行檔被刪、離線複製漏檔;Playwright 有標記即略過下載)→ 刪除該瀏覽器資料夾內之標記檔(見 05),於剩餘預算內再執行一次同樣之安裝(不加 `--force`);仍不在 → `E_INSTALL` 與固定訊息 `browser installation finished but the browser executable is missing (the INSTALLATION_COMPLETE marker exists)`,不裝第三次、不再啟動;第一次即失敗者不再裝;再裝時失敗者回該次之原因.事件:每次安裝各有自己之 `install-start` 與結果 | `unit-ensureChromium`、`unit-installBudget` 14(剩餘預算);`api-installBudget`(真 CLI,launch、persistent、ensure 各一,下載主機不可連);`api-autoInstall`(真下載後刪去執行檔,再裝並啟動成功);變異 F01～F03、F06、F08、N03、N14 |
| 03 | 受管瀏覽器之安裝不共用:同時需要者各起一個子行程,由 Playwright 之安裝目錄鎖協調,先失敗者釋鎖後另一者接著嘗試 | `unit-ensureChromium`(不共用之案);變異 D31 |
| 04 | 失敗訊息分種類(固定詞彙,不回顯輸出):安裝程式檔不存在或讀不到者於起子行程之前即為 `… failed to start`;由訊號結束者為 `… was terminated by signal <訊號名>`(各種類皆然);受管瀏覽器之輸出確為下載失敗者於 `browser installation failed with exit code <n>` 後加 `: download failed (network or download source)`.下載失敗之判定(`reDownload`):`ENOTFOUND`、`EAI_AGAIN`、`ECONNREFUSED`、`ECONNRESET`、`ETIMEDOUT`、`Download failed: `、`Failed to download `;但輸出含 Node 檔案系統錯誤(`reFsErr`,如 `ENOSPC: no space left on device, write`)者不算——CLI 於解壓、寫檔失敗時亦印 `Failed to download `.只看標準輸出與標準錯誤各自之尾段 `TAIL_MAX` 字元(原因印於下載進度之後) | `unit-ensureChromium`(三個種類;下載 9 種、其他原因 5 種 × 有無大量前置輸出);`api-installBudget`(真 CLI 之連線被拒);變異 G01～G05 |
| 05 | 標記檔之刪除(`clearMarker`、`getMarkerPath`):①不用 `--force`——它不看標記檔,多個行程並行時後到者會刪除並重新下載先到者剛裝好(可能使用中)之瀏覽器,並連帶重載 ffmpeg 與 winldd;刪標記檔者由 Playwright 之安裝目錄鎖協調,後到者見標記檔已寫回即略過.②刪掉的必為查執行檔之前即存在之那一份:先記標記檔之身分(`getMarkerId`:修改時間與大小)再查執行檔,不在者以改名取走,再查一次執行檔並核對取走者之身分;執行檔已在或身分不同者放回(`COPYFILE_EXCL`,該處已有新檔者不覆寫),其餘才刪除;執行檔已在者不再安裝而成功.取走之檔放在同一瀏覽器資料夾內(名稱帶行程碼與時刻),本行程於途中被結束而留下者,下一次下載時由 Playwright 清空該資料夾而消失.身分不取狀態變更時間(改名即變,實測)、建立時間(Windows 於同名檔刪除後立即重建者沿用原值,實測)、檔案編號(Windows 實測改名後不變,其他檔案系統未驗;若有會變者,標記檔即永遠刪不掉).③路徑只由該種類之預期執行檔路徑往上推得,瀏覽器資料夾須直接位於瀏覽器目錄之下且名稱為該種類與修訂號,不符者不刪、不再安裝,以 02 之訊息拒絕.④只刪標記檔一檔.⑤標記檔不在者仍再執行一次安裝;取不走、讀不到身分、放不回、刪不掉者原錯誤交 `funLog('install-error')`,不拋錯,亦仍再執行一次(執行檔已在者除外);他行程先完成所致者(`ENOENT`、`EEXIST`)不提示 | `unit-ensureChromium`(路徑不符 12 種;標記檔不在、刪不掉;刪除前執行檔已出現;重查之後他行程才裝好或寫回 4 種 × 兩入口;身分不同者放回;取走、核對、放回、刪除各失敗;取走後資料夾被清空;其他檔案與其他瀏覽器之標記檔不動);`api-installBudget`(真 CLI,本機下載主機替身 `test/tools/zipHost.mjs`:三個行程同時遇到者只下載一次;後到者於先到者裝好後才要刪者不動其資料夾;標記檔刪不掉;只剩取走之檔者下載一次而成功、該檔消失);變異 N01～N33 |

- 變異清單(2026-12-26,於副本逐一植入,須皆轉紅):F01 不再裝;F02 改回以 `--force` 再裝(單元測試與真 CLI 各一);F03 再裝用完整時限;F04 不核對執行檔;F05 系統相依亦核對;F06 再裝後仍不在而回成功;F07 路徑不分種類;F08 漏 `--no-remove`;F09 判定恆為存在;N01 刪除前不重查執行檔(單元測試與真 CLI 各一);N03 不刪標記檔;N04 刪整個瀏覽器資料夾;N05 不驗名稱、N05b 只比名稱開頭;N06 不驗層數;N07 不驗瀏覽器目錄為絕對路徑;N08 路徑不符仍再裝;N09 刪不掉即拒絕;N10 標記檔不在亦提示;N11 刪不掉不提示;N12 標記檔不在即拒絕;N13 執行檔已在仍再裝;N14 第一次即失敗亦刪標記檔;N15 標記檔名不同;N16 位置不分種類;N17 名稱未換底線;N18 先刪再查執行檔;G01 不先查安裝程式檔;G02 不分辨訊號;G03 不分辨下載失敗(另逐一去掉 `reDownload` 之 7 項);G04 寫檔失敗亦稱下載失敗;G05 只看前段.
- 變異清單之增補(2026-12-29,`clearMarker` 改寫後於副本逐一植入,須皆轉紅):N19 查後直接刪除(原缺陷);N20 取走後不再查執行檔;N21 不核對身分;N22 放回而覆寫;N23 不放回;N24 取走後不刪;N25 身分只取大小、N26 只取修改時間;N27 刪除不重試;N28 取走之名稱固定;N29 以資料夾代替之標記亦取走;N30、N31 他行程先完成所致者(`ENOENT`、`EEXIST`)亦提示;N32 檔案操作失敗即拋錯;N33 查執行檔之後才記身分.另重跑 N01、N03、N11、N13(N18 併入 N01).
- 會刪檔之站點全集:`rg -n "unlinkSync|rmSync|rmdirSync|unlink\(|rm\(|renameSync|rename\(" src`(命中須為 `_install.mjs` 之 `clearMarker` 內 2 處:取走、刪除);新增者須依 05② 之次序(先記身分、取走、核對、放回或刪除).
- 已知限制:①執行檔已在即視為完成,不查標記檔:他行程正在解壓而執行檔已寫出、其餘檔案未齊之瞬間亦視為完成(讀碼;未實測).②平台專用修訂版(`browsers.json` 之 `revisionOverrides`)之資料夾名另含平台名,與 05 ③ 所比對者不同而不刪;1.66.1 之 chromium 與 headless shell 無此項.③再裝時下載失敗者,Playwright 會移除該瀏覽器資料夾(其自身行為;已以下載主機不可連實測,只移除該種類之資料夾).④標記檔取走至放回之間(連續同步執行)他行程之安裝程式恰查標記檔者,會重新下載一次;放回之瞬間他行程恰寫標記檔者,Windows 上該寫入可能被拒(`EBUSY`,實測),由 Playwright 自行重試而多下載一次;放不回者(如無寫入權限)下一次安裝重新下載一次.⑤取走之檔被他程式長時間開著而刪不掉者(重試約 0.3 秒後放棄)留在該瀏覽器資料夾內,不影響判定.

### R-PW-DEPS 啟動時安裝 Linux 系統相依(2026-12-25;唯一實作 `src/_launchCore.mjs` 之 `launchWithInstall`、`isMissingDeps`,安裝之共用、環境、訊息與逾時 `src/_install.mjs` 之 `runInstall`、`createJob`、`getInstallEnv`、`getExitMsg`、`abandon`)

| 條 | 規則 | 測試 |
|---|---|---|
| 01 | 給 `installDeps: true` 而缺系統相依者,執行 `install-deps chromium` 一次後再啟動一次;至多一次,之後仍缺即 `E_LAUNCH`;與 `autoInstall` 各自獨立;與瀏覽器之安裝共用預算(R-PW-BUDGET 05) | `unit-ensureChromium`;`linuxDepsProbe`(容器);變異 D01、D09、D10、D19、D39 |
| 02 | 只於 Linux、受管之瀏覽器(`isManaged`)、無替身時成立(替身與其 `next()`、`next(o)` 皆不安裝,R-PW-SEAM) | `unit-ensureChromium`;變異 D07、D08、D11 |
| 03 | 判定須兩者皆成立:瀏覽器之標準錯誤有動態載入器「找不到動態函式庫」之訊息(`error while loading shared libraries: <名>: cannot open shared object file: No such file or directory`),且**同一行程**之離開碼為 127(先收集離開碼為 127 之各行程再逐列比對,耗時隨列數線性;不得逐列再掃全部列);載入器之其他原因(檔案毀損等)、其他離開碼、標準輸出之同字樣皆不算;只認得 glibc 動態載入器之原文(musl 不認得,Playwright 亦不提供 musl 版之 Chromium).Playwright 自身之缺相依訊息(`reDeps`)另認得,供日後版本恢復該檢查,只於 Playwright 自己之診斷列比對(見 04) | `unit-ensureChromium`(正例 9 種 × `autoInstall` 開關;反例 21 種);變異 D02～D04b、D06、D13 |
| 04 | 各列先去掉 Call log 之前綴(終端機色碼、縮排、`- ` 或重複列之 `N × `),再依**列首**之格式分辨來源:`<launching> ` 起者為完整命令列(內有呼叫端之 args),`[pid=N][out] `、`[pid=N][err] ` 起者為瀏覽器自己之輸出(內容可來自網頁),兩者皆不比對 `reDeps`;載入器之訊息與離開碼之列亦須在列首.不以整列含某字樣分辨(瀏覽器目錄之路徑可含 `<launching>`).比對不得以列尾錨定(終端機下 Playwright 對 Call log 逐列加色碼,而離開碼之列只在該段) | 同上(命令列含字樣之反例 3 種、瀏覽器輸出含字樣之反例 5 種、重複列、路徑含標記字樣與帶色碼之正例);變異 D05、D05b、D12、D13b～D13d、D06b、D03c、D44、D44b |
| 05 | 系統相依之安裝以非 0 離開 → `E_INSTALL`,訊息 `system dependencies installation failed with exit code <n>`,其後:子行程輸出確為無法取得 root 權限者(`rePerm`,取自容器內之實際輸出,另依原始碼收入 sudo 1.8 與 BusyBox 之 su 之原文;涵蓋 su、sudo 與 sudo-rs;只認得所列之原文,整列訊息者須在列首)為 `: root or passwordless sudo is required`,其餘一律為 `: see funLog 'install-output' for the cause`.sudo、su 之訊息隨語系翻譯,故安裝系統相依之子行程固定 `LC_ALL=C`(呼叫端已設者亦蓋過;其餘環境變數原樣保留,瀏覽器之安裝不加).不以目前使用者是否為 root 推論;sudo 已可免密碼使用而因其設定無法執行者(須終端機、無 setuid、no-new-privileges)不算.標準輸出與標準錯誤各自累積,只看前 `HEAD_MAX` 字元(缺權限者於任何安裝輸出之前即失敗).安裝子行程無終端機,sudo、su 皆無從詢問密碼,立即失敗而不懸置;不再啟動 | `unit-ensureChromium`(缺權限 15 種、其他原因 12 種、分段交錯、前段以外〔分次與單次到達〕、子行程之環境);變異 D14～D18、D20～D24、D40、D41 |
| 06 | 同一執行緒之同一份套件內共用一次進行中之安裝(`depsJob` 為模組層變數,`worker_threads` 之各執行緒、依賴樹內之各份本套件各有一份;不以 `globalThis` 等跨份共用:各份版本可不同,共用之內部結構即成對外契約;`launchWithInstall` 與 `ensureChromiumCore` 皆經 `runInstall`):後到者不另起子行程、事件為 `install-join`、自加入起亦收到 `install-output`;完成後各自再啟動一次;失敗者各得同一結果(各自之 Error);完成、失敗或開始結束子行程時即解除共用,其後之新呼叫另起新的一次;登記先於呼叫端之回調.受管瀏覽器之安裝不共用(Playwright 之安裝目錄鎖會等候).跨執行緒、跨行程、多份套件之間不協調 | `unit-ensureChromium`(同時、錯開、`ensureChromium`、失敗、無法啟動、回調內再要求);`linuxDepsProbe` 之 `shell true 0,35000`(容器);變異 D25～D31、D38 |
| 07 | 時限自呼叫(加入)時起算,`install-start`、`install-join` 之回調所花時間計入;共用時整體上限各自計算:先逾時者(不論先到或後到)只有自己 reject,安裝續行;最後一個等候者逾時才結束子行程樹 | `unit-ensureChromium`(假時鐘);變異 D32～D34、D33b |
| 08 | 逾時而結束子行程樹之後,關閉其輸出管線並 `unref`(各種類、各平台皆然):經 sudo 以 root 執行之 `apt-get` 無權限結束而仍持有管線,不關閉則呼叫端行程須等它裝完.不以 sudo 終止它,故它可能仍在背景完成.Windows 之 `taskkill` 逾 `KILL_WAIT_MAX` 仍未結束者,亦對其 `unref` | `unit-ensureChromium`(替身;真子行程 `test/tools/runInstallTimeout.mjs`,含 `taskkill` 不結束之情形);變異 D35～D37、D45 |
| 09 | 安裝結束(成功、失敗、無法啟動)即清除每一等候者(含後到者)之逾時計時器,呼叫端行程不必等到時限才結束 | `unit-ensureChromium`(真子行程 `test/tools/runInstallSettled.mjs`:進行中之計時器數等於等候者數,結束後為 0,行程自然結束);變異 D42 |
| 10 | 逾時與無法啟動之訊息依種類分辨:系統相依為 `system dependencies installation timed out`、`system dependencies installation failed to start`,受管瀏覽器為 `browser installation timed out`、`browser installation failed to start`;兩者之 `code` 皆為 `E_INSTALL`、`exitCode` 皆為 -1;其他失敗之訊息見 R-PW-INSTALL 04 | `unit-ensureChromium`(三個種類、共用者、真子行程);變異 D43 |

- 站點全集:系統相依之安裝只在 `launchWithInstall` 與 `ensureChromiumCore` 兩處;盤點指令 `rg -n "'deps'" src`(命中須只在 `_launchCore.mjs` 1 處、`ensureChromium.mjs` 1 處,其餘在 `_install.mjs`).
- 容器實證(不常駐):於不含系統相依之 Debian 系映像(如 `node:<版>-bookworm-slim`)內,以唯讀掛入本套件(純 JS,可直接用),`node test/tools/linuxDepsProbe.mjs <shell|full|headed|persistent> <true|false> [延後毫秒,...]`;每格用新容器(安裝會改動系統),瀏覽器目錄可以共用磁碟區保留.結果記於 `state.md`.
- 變異清單(2026-12-25,於副本逐一植入,須皆轉紅):D01 只比對 Playwright 之訊息(原缺陷);D02 不看離開碼;D02b 離開碼不限 127;D03 不比對行程;D03b 行程碼只比前段;D04 收載入器之任何原因;D04b 收「開不了」之任何原因;D05 不濾命令列;D06 收標準輸出;D07 不看平台;D08 不看是否受管;D09 不看 `installDeps`;D10 可重複安裝(只跑「安裝相依後仍缺動態函式庫」一案;其他案之替身恆回同一錯誤,於此變異下不終止);D11 替身層亦安裝;D12 離開碼之列以列尾錨定;D13 拿掉 Playwright 自身之訊息;D14 相依之訊息仍稱瀏覽器;D15／D16 權限說明恆有／恆無;D17 瀏覽器之安裝亦用相依之訊息;D18 安裝子行程之失敗不用該訊息;D19 `autoInstall` 關時不安裝相依;D20／D20b／D20c 不認 su 之原文(`Authentication failure`／`Permission denied`／無 su 可執行);D21／D21b 不認 sudo 之原文(`a password is required`／`a terminal is required`);D22／D22b 不認 sudoers 之原文(只准他指令／不在名單);D22c 不逐列錨定;D23 sudo 之任何訊息皆算缺權限;D24 不限前段;D24b 兩個輸出合併累積;D24c 只看標準錯誤;D25 不共用;D26 完成後不解除共用;D26b 舊工作結束時誤解除新工作之共用;D27 開始結束子行程時不解除共用;D28／D28b 後到者不收 `install-output`／`install-error`;D29 後到者亦稱 `install-start`;D30 登記後於回調;D31 瀏覽器之安裝亦共用;D32 先逾時者即結束子行程;D33 後到者不計時限;D34 先逾時者不離開;D35 不關閉輸出管線;D36 不 `unref`;D37 逾時後兩者皆不做(原缺陷);D38 `ensureChromium` 不經共用之安裝;D39 安裝成功後不再啟動;D40 安裝系統相依者不設 `LC_ALL`;D40b 瀏覽器之安裝亦設;D40c 呼叫端已設 `LC_ALL` 者不蓋過;D40d 改寫本行程之環境;D40e 起子行程時未交種類(接線);D41／D41b 不認 sudo-rs 之原文(次數已滿／不准);D41c 次數寫死為 3;D41d sudo-rs 之任何訊息皆算;D42 結束後不清除計時器;D42b 只於成功時清除;D42c 只清除先到者;D43 系統相依之逾時仍稱瀏覽器;D43b 瀏覽器之逾時亦稱系統相依.
- 變異清單之增補(2026-12-26,於副本逐一植入,須皆轉紅):D03c 離開碼之列不錨定列首;D05b 以整列含 `<launching>` 排除命令列;D06b 載入器訊息不錨定列首;D13b `reDeps` 比對全部列;D13c／D13d 只排除標準錯誤／標準輸出;D44／D44b 前綴不收色碼／重複列;D22c 分為兩處(`Sorry, user`、`is not in the sudoers file`)各自去掉列首錨定,另 D22c-3 後者改回 `^.+`(與不錨定等價,故用 `^\S+`);D46／D46b／D46c 不認 sudo 1.8 之 `no tty present`／su 之 `must be suid`／`incorrect password`;D24 為拿掉前段之截斷(單次輸出即超過 `HEAD_MAX`);D33b 時限於回調返回後才起算;D45 `taskkill` 不 `unref`.
- 已知限制:①跨執行緒(`worker_threads`)、跨行程、依賴樹內多份本套件之間(README 載明以 `npm ls w-playwright` 確認)不協調,同時或先後需要安裝時互相干擾:後到者之 `apt-get update` 可使先到者之安裝失敗,可能全部失敗;多個執行緒或行程並行前,先執行一次 `ensureChromium({ installDeps: true })` 並等其完成.②一般使用者經 sudo 安裝而逾時者,`apt-get` 可能仍在背景完成,其未結束前再次安裝同受①之干擾,兩者皆可能失敗,須等其結束再試.③root 安裝者逾時時,`dpkg` 可能被中途結束,須先執行 `dpkg --configure -a` 才能再安裝;本套件不代為執行修復指令.④缺權限之判定只認得 `rePerm` 所列之原文,未列者一律指向 `funLog`(各實作、各版之原文不同;sudo-rs 收 0.2.5、0.2.13、0.2.16,sudo 1.8 與 BusyBox 之 su 依原始碼收入而未於容器實測).⑤函式庫存在而目前使用者無讀取權限者,載入器之訊息與「找不到」相同,無從分辨.⑥musl(如 Alpine Linux)之動態載入器訊息不認得.

### R-PW-LOGON 執行期登入守門(主控裁示 4)

- `W_PLAYWRIGHT_LOGON_GUARD` 開啟(未設、''、'0'、'false' 之精確值以外;不去空白)時,種類非 headless shell 之啟動前讀 `BadPasswordAttempts`(`src/readBadPassword.wsf` 經 `cscript //nologo`,WinNT ADSI,`windowsHide`;不用 PowerShell),≥1、已鎖或讀不到 → `E_LOGON_GUARD`.非 Windows 一律讀不到;目前行程之帳號須 `USERDOMAIN`＝`COMPUTERNAME`(本機帳號),否則讀不到.
- 時點:②～④之前置檢查讀一次(有替身時略過,由下者判定:替身不真啟動者不受守門影響);另於每次實際呼叫真 BrowserType 前(含自動安裝後之重試、替身之每次 `next()`、`next(o)`)重讀;同一執行緒之同一份套件內此類啟動以鎖依序進行(讀取至啟動完成;鎖為模組層變數,`worker_threads` 之各執行緒、依賴樹內之各份本套件各有一份).跨執行緒、跨行程、多份套件之間不協調(殘餘,README 載明).
- 站點:`checkLogonGuard` 只由 `guardLogon` 呼叫(拒絕時發 `logon-reject`);盤點 `rg -n "checkLogonGuard\(|guardLogon\(" src`(命中:兩者之定義各 1、`checkLogonGuard` 之呼叫 1、`guardLogon` 之呼叫 2〔`prepare`、`callReal`〕).
- 種類:`executablePath` 等於 Playwright 受管之 headless shell 路徑(registry,正規化比對),或(無 `executablePath`、無 `channel`、無頭)為 headless shell;其餘皆非(檔名相同之他檔亦非).
- 測試:`unit-logonGuard`(含真讀取一案、next 重讀、序列化、本機帳號);`unit-ensureChromium`(安裝後重試重讀);`api-realChromeGuard` 之真啟動子行程開啟此守門.變異 M9、M16、M20、M21、M22.

### R-PW-SEAM 測試接縫(設計 §2.2、F20)

- `setBrowserTypeForTest(fake)`:fake 為一般物件且 `launch` 為函數(`launchPersistentContext` 可省,給了須為函數),否則同步 throw `E_ARG`;方法只讀一次並快照,呼叫時以原 fake 為 `this`;替身以堆疊管理(生效者為最後設定且未還原者,還原不必依序);替身收合併後選項(深複本)與 `next`(見 README);`next` 內之本套件錯誤原樣往外(不重包、不重報 funLog).不對外提供原始 BrowserType.
- **有替身時一律不安裝**:替身本身、`next()`、`next(o)` 三者之 `launchWithInstall` 皆帶 `noInstall: true`,缺檔即 `E_BROWSER_MISSING`、缺系統相依即 `E_LAUNCH`(測試接縫不產生真下載).站點全集:`rg -n "launchWithInstall\(" src`(命中須為定義 1 處與呼叫 6 處;每一入口為 `next()`、替身、無替身或 `next(o)` 之內層各一,最後者為 `noInstall: !useOverride`).
- **替身於呼叫當下取得**:`runLaunch`、`runLaunchPersistent` 之首個敘述,先於 `prepare` 之任何 await 與呼叫端回調(與 R-PW-HOOK 08 之鉤子同);之後之設定與還原不影響該次啟動.
- **替換，非疊放**:只有堆疊頂之替身被呼叫,其下者不被呼叫(替身內之 `next()` 直達真 BrowserType).需要「各處皆生效、可疊放」之啟動後處理者用 `onBrowserCreated`(R-PW-HOOK),兩者正交.
- 測試:`unit-setBrowserTypeForTest`(不安裝:替身本身、`next()`、`next(o)` × 兩入口 × 缺檔、缺系統相依;逐一拿掉 6 處之 `noInstall` 各須轉紅,另以無替身者為對照;呼叫當下取得);`unit-logonGuard`(有替身時之守門時點;無替身、`next()`、`next(o)` 之讀取次數與事件次序並列);`api-pwDrift`(next 真啟動);`unit-onBrowserCreated` R-PW-HOOK 05(正交,含兩層替身只呼叫頂層).單元測試要走到真 BrowserType 而不起瀏覽器者,用 `test/tools/withReal.mjs`;啟動結果一律以 `===` 比對(替身未生效時回傳真的瀏覽器物件,深度比對會耗盡記憶體).變異 M10、M18、M25.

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

### R-PW-BUDGET 安裝預算與建議時限(排程第 636 項,2026-11-26;常數 `src/installBudget.mjs`,實作 `src/_install.mjs` 之 `budgetLeft`、`src/_launchCore.mjs` 之 `launchWithInstall`、`src/ensureChromium.mjs`)

- 背景:原 `ensureChromium` 之 `opt.timeout` 預設 0(不限)、`autoInstall` 之安裝無任何時限,使用端 `before` 遇首次下載時無可依據之時限.

| 條 | 規則 | 測試 |
|---|---|---|
| 01 | `INSTALL_BUDGET_MS`＝15 分鐘:單次安裝之整體上限;`LAUNCH_HOOK_TIMEOUT_MS`＝預算＋`KILL_WAIT_MAX`(10 秒)＋`LAUNCH_TIMEOUT_MS`(180 秒)＋`HOOK_MARGIN_MS`(60 秒)＝1150000;皆為 `src/installBudget.mjs` 之內部常數,主檔屬性只是匯出(改寫屬性不影響實際上限) | `unit-installBudget` 01、13;變異 B04、B08 |
| 02 | 取值與 Playwright 一致(靜態抽取 `coreBundle.js`,升版時轉紅):啟動逾時預設＝`LAUNCH_TIMEOUT_MS`;安裝目錄鎖退避(retries 20、factor 1.27579)之總和約 469.5 秒＜預算(後到者等候上限) | `unit-installBudget` 02 |
| 03 | `autoInstall` 之安裝受 `opt.installTimeout`(自用鍵;N2 `timer`,預設 `INSTALL_BUDGET_MS`,明確給 0 才不限)限制:`launchWithInstall` 以 `budgetLeft(budget, t0, now)` 交 `runInstall`;逾時即結束安裝子行程樹並 reject `E_INSTALL`('browser installation timed out';逾時者為系統相依時之訊息見 R-PW-DEPS 10;reject 於子行程樹結束之後) | `unit-installBudget` 04、06(假時鐘恰於 15 分鐘逾時、差 1 毫秒仍進行)、07(0 不限);`api-installBudget`(真子行程);變異 B01、B06、B09 |
| 04 | `ensureChromium` 之 `opt.timeout` 預設改為 `INSTALL_BUDGET_MS`(破壞性);明確給 0 才不限 | `unit-installBudget` 08;變異 B05 |
| 05 | 同一次呼叫之各安裝子行程(受管瀏覽器、執行檔不在而再裝者、Linux 系統相依)共用一個預算:其後者得剩餘毫秒;耗盡者得 1(逾時,而非 0＝不限);`t0` 自第一次安裝起算、不重置.時限到期與子行程結束以先處理到者為準(2026-12-29 裁定不改程式):先處理到結束者依其結果,即使觀察回調已用完時限;先處理到時限者為逾時——回調同步占住執行緒而子行程於其間裝完者即屬此(真子行程實測) | `unit-installBudget` 03、05、09、14;`unit-ensureChromium`(先結束、未結束、後結束 × 兩入口與系統相依);變異 B02、B03、B10、B11、B12、F03 |
| 06 | **並行**:本套件無自己之跨行程鎖,只有 Playwright 之安裝目錄鎖(`registryDirectory/__dirlock`);後到者之等候發生於安裝子行程內,預算計時涵蓋整個子行程 → 後到者之等候已計入同一預算,最壞 1 倍(不乘 2);**有效上限＝「Playwright 鎖之等候上限約 7.8 分鐘」與預算之較小者**(先到者慢線下載逾 7.8 分鐘時後到者先 `E_INSTALL`,不自動重試).實測:持有中之鎖使安裝子行程停在等鎖、預算逾時被結束(`api-installBudget`);已過期之鎖被立即接手;後到者於 Playwright 之等候上限(實測 470.0 秒)後以離開碼 1 結束 | `api-installBudget`(live 與 stale 對照,launch、persistent、ensure 各一;`before` 靜態抽取守住「不下載」保險之前提);探測紀錄見 `sgud/exp/experience.md` 一之四 |
| 07 | `installTimeout` 為自用鍵:不轉傳給 Playwright;無效值依 K3 視為未給(預設)並以固定詞彙提示(不含值) | `unit-installBudget` 10～12;`unit-mergeFeatures` 第 10 步;變異 B07 |

- 變異清單(2026-11-26,須皆轉紅):B01 安裝不設上限(原缺陷);B02 系統相依安裝拿完整預算;B03 耗盡回 0;B04 預算改 10 分鐘;B05 `ensureChromium` 預設回 0;B06 `installTimeout` 預設 0;B07 `installTimeout` 不列自用鍵;B08 `LAUNCH_HOOK_TIMEOUT_MS` 缺等待項;B09 忽略 `st.installTimeout`;B10 系統相依安裝重新起算;B11 `ensureChromium` 第二個子行程拿完整預算;B12 不限變成 1 毫秒;B14 `budgetLeft` 不夾於預算以內(牆鐘倒退);備援(只跑真子行程測試仍須轉紅):B01b 同 B01、B13 `prepare` 不把 `installTimeout` 放進狀態(接線).
- 安全(測試不得下載):`api-installBudget` 之子行程一律設 `PLAYWRIGHT_DOWNLOAD_HOST` 與 `PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST`(後者優先)為本機不可連埠,且指向空的 `PLAYWRIGHT_BROWSERS_PATH`;萬一取得鎖亦只會下載失敗.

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
