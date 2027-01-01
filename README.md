# w-playwright
A tool to launch Chromium-family browsers through Playwright with unified launch arguments, browser installation and checks.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-playwright.svg?style=flat)](https://npmjs.org/package/w-playwright) 
[![license](https://img.shields.io/npm/l/w-playwright.svg?style=flat)](https://npmjs.org/package/w-playwright) 
[![npm download](https://img.shields.io/npm/dt/w-playwright.svg)](https://npmjs.org/package/w-playwright) 
[![npm download](https://img.shields.io/npm/dm/w-playwright.svg)](https://npmjs.org/package/w-playwright) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-playwright.svg)](https://www.jsdelivr.com/package/npm/w-playwright)

## 定位
以Playwright統一啟動、安裝與查找Chromium系瀏覽器之工具

## 何時用 / 不適用
- 適用:Node.js 程式經本套件啟動 Chromium 系瀏覽器(`launchChromium`;持久設定檔用 `launchChromiumPersistent`),不直接依賴 `playwright`
- 適用:安裝 Playwright 受管瀏覽器(`ensureChromium`,支援離線部署),或查找本機已安裝之 Chrome、Edge(`findSystemChrome`)
- 適用:測試中以替身取代真瀏覽器(`setBrowserTypeForTest`)或一律拒絕啟動(`denyBrowserForTest`),或以啟動後鉤子對每個瀏覽器套相同處理(`onBrowserCreated`)
- 適用:限時關閉可能卡住之瀏覽器(`getBrowserPid`、`closeBrowser`)
- 不適用:Firefox 與 WebKit
- 不適用:只想把 HTML 繪成 png,請用 `w-html2png`
- 不適用:以 HTTP API 操控 Chrome 與滑鼠鍵盤,請用 `w-screenctl`
- 不適用:e2e 之像素基準圖工具,請用 `w-package-tools-e2e`

## API 一覽
<!-- wpt:api:start files=WPlaywright.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WPlaywright.launchChromium | [opt], [opt.args], [opt.ignoreDefaultArgs], [opt.headless], [opt.channel], [opt.executablePath], [opt.lang], [opt.autoInstall], [opt.installDeps], [opt.installTimeout], [opt.debug], [opt.funLog], [opt.onTrace] | 以Playwright啟動Chromium系瀏覽器(經本套件之合併參數; 唯一之非持久啟動入口) |
| WPlaywright.launchChromiumPersistent | userDataDir, [opt] | 以Playwright啟動持久設定檔之Chromium系瀏覽器(經本套件之合併參數; 唯一之持久啟動入口), 順序與失敗通道同launchChromium |
| WPlaywright.getChromiumLaunchOptions | [opt], [opt.args], [opt.ignoreDefaultArgs], [opt.headless], [opt.channel], [opt.executablePath], [opt.lang], [opt.debug], [opt.funLog] | 取得合併後之Chromium啟動選項(新物件; 供檢視與診斷); 永不拋錯 |
| WPlaywright.ensureChromium | [opt], [opt.kind], [opt.installDeps], [opt.timeout], [opt.debug], [opt.funLog], [opt.onTrace] | 安裝Playwright受管之瀏覽器(本套件所依之playwright-core指定之版本), 已安裝者Playwright不重複下載 |
| WPlaywright.findSystemChrome | [opt], [opt.channel], [opt.executablePath], [opt.debug], [opt.funLog] | 以檔案存在判定系統Chrome或Edge之執行檔(路徑表同playwright-core); 不啟動瀏覽器; 永不拋錯 |
| WPlaywright.getPlaywrightInfo |  | 取得診斷資訊(深凍結之防禦性複本, 與合併器之內部表不共用); 不啟動瀏覽器; 永不拋錯 |
| WPlaywright.setBrowserTypeForTest | fake | 測試接縫: 以替身取代本套件所呼叫之BrowserType, 回傳還原函數; 不對外提供原始BrowserType |
| WPlaywright.denyBrowserForTest |  | 測試接縫: 一律拒絕啟動瀏覽器, 供不得起真瀏覽器之測試於開頭掛上, 回傳還原函數與已拒絕次數之取得函數 |
| WPlaywright.onBrowserCreated | hook | 註冊「瀏覽器建立後」之鉤子(可疊放), 回傳還原函數; 使用端以一行掛上, 不必各自包裝launch |
| WPlaywright.getBrowserPid | browser, [opt], [opt.timeProbe], [opt.debug], [opt.funLog] | 取得瀏覽器之主行程識別碼(pid), 供closeBrowser於瀏覽器卡住時結束其行程; 不拋錯 |
| WPlaywright.closeBrowser | browser, [opt], [opt.pid], [opt.timeClose], [opt.timeProbe], [opt.debug], [opt.funLog] | 限時關閉瀏覽器, 卡住者結束其行程; 不拋錯, 故可置於finally而不蓋掉原錯誤 |

<!-- wpt:api:end -->

## Core
> 統一以 Playwright 啟動 Chromium 系瀏覽器之工具(啟動參數、瀏覽器之取得與檢查)。使用端一律 `import wpw from 'w-playwright'`,不直接依賴 `playwright`／`playwright-core`,不深層匯入 `src/`。

> **守門參數與原因**:Windows 上 Chromium 153 起,每啟動一個新的瀏覽器根行程,即以無效密碼替目前使用者呼叫一次 `LogonUser`(安全性紀錄 4625、錯誤密碼次數 +1;本機原則 10 分鐘內 10 次即鎖定帳號);停用 Chromium 功能 `AutofillAiWalletPrivatePasses` 即不再發生。Chromium 對兩個 `--disable-features` 只取最後一個,而 Playwright 自帶一串預設,故本套件於每次啟動之命令列**恰給一個** `--disable-features`(Playwright 預設清單＋`AutofillAiWalletPrivatePasses`＋呼叫端自給者,置於呼叫端 args 之末),並以 `ignoreDefaultArgs` 去掉 Playwright 預設之那一串。不提供停用守門之選項。

> 合併規則(`getChromiumLaunchOptions` 為唯一實作,兩個啟動入口共用):
> - 呼叫端之 `--disable-features`／`--enable-features` 之任何寫法(大小寫、單一連字號、無值、多個)一律吸收進同一串;`--enable-features` 中屬守門功能或同時被呼叫端停用之項目剔除(呼叫端停用 Playwright 預設啟用之功能時,預設之啟用亦剔除);啟用之項目與 Playwright 預設停用者同名時 Chromium 以停用為準(`debug` 時提示)。
> - `args` 任一元素非字串、前後有空白、不以 `-` 開頭、等於 `--`、為 `--single-argument`(大小寫與連字號不拘)、含控制字元(C0、DEL、C1;C1 之 U+0085 於 Windows 之 Chromium 會被當空白修剪,`'--\u0085'` 即成開關終止符)、元素數逾 10000,或功能項非 ASCII 語法(`^\*?[A-Za-z0-9_]+([<:]...)?$`)時,**整個 `args` 視為 `[]`**(守門照加;呼叫端其餘參數如 `--proxy-server` 一併捨棄——需保語意者改用 `proxy` 選項)。
> - `ignoreDefaultArgs: true` 不支援(視為 `[]`);`ignoreDefaultArgs` 內之功能開關樣式項目一律剔除;其內含與 Playwright 預設 disable 串完全相同之項,表示不要 Playwright 之預設清單(守門照加)。
> - `ignoreAllDefaultArgs` 與 Playwright 內部之 `__testHook*` 鍵一律刪除;自用鍵(`autoInstall`、`installDeps`、`installTimeout`、`lang`、`debug`、`funLog`、`onTrace`)不轉傳;`channel`、`executablePath` 恆為輸出之鍵(未給時為 `undefined`,使 Playwright 之全域預設啟動選項無法蓋過);其餘鍵原樣轉傳給 Playwright。
> - 實際呼叫 Playwright 之前(合併與一切回調之後)同步再檢一次環境;`PLAYWRIGHT_LEGACY_SCREENSHOT` 於合併後改變者依現值重新合併。

> **相對路徑**:兩個啟動入口於被呼叫之當下,以當時之工作目錄把相對路徑轉為絕對路徑,其後切換工作目錄(`process.chdir`)不影響該次啟動。涵蓋 `userDataDir`,以及選項 `executablePath`、`artifactsDir`、`downloadsPath`、`tracesDir`、`storageState`(給檔案路徑者)、`recordHar.path`、`recordVideo.dir`、`clientCertificates` 各項之 `certPath`、`keyPath`、`pfxPath`;絕對路徑與空字串原樣。替身收到者亦為轉換後之值。`args` 內之路徑(如 `--log-file=…`)不處理,請自行給絕對路徑。`getChromiumLaunchOptions` 只供檢視,不轉換。

> **啟動語系(`--lang`)**:Chromium 159(Playwright 1.65.1 之 revision 1255)起**不再繼承主機之系統語系**,應用程式語系預設為 en-US(Playwright 1.64.1 之 revision 1248,Chromium 156,繼承主機;其間之版本未逐一驗證;Playwright 1.66.1 之 revision 1260,Chromium 161,同為 en-US)。影響不只 `navigator.language`:generic 字族(`sans-serif` 等)依應用程式語系選字——例如 Windows 繁中主機上,`sans-serif` 之拉丁字由微軟正黑體變為 Arial、中文字由微軟正黑體變為 Microsoft YaHei(簡體字形),14px 單行之行高 19 → 16、寬度約 −6%,截圖與版面量測因而與 156 不同(159 與 161 實測相同)。Playwright 之 context 選項 `locale` 只改 `navigator.language`、**不改字型**,無法補救。故本套件於呼叫端**未給** `--lang` 時,命令列補恰一個 `--lang=<主機系統語系>`(取自 Node 之 `Intl.DateTimeFormat().resolvedOptions().locale`,如 `zh-TW`;取不到或不合語法時不補,不寫死任何語系),恢復 156 之行為:
> - 呼叫端 `args` 已含 `--lang`(`--lang=…`、`-lang=…`、大小寫、無值皆算)者原樣保留、不另補。
> - `opt.lang`:語系字串(如 `'en-US'`、`'ja-JP'`;2～3 字母之語言碼加以 `-` 相接之子標籤,至多 35 字元)改補該語系;`false` 關閉本預設(回到 Chromium 159 起之 en-US);無效值視為未給(`debug` 時提示)。`opt.lang` 與 `args` 之 `--lang` 並存時以 `args` 為準(`debug` 時提示)。
> - 補入之位置:呼叫端其餘 `args` 之後、`--enable-features` 與合併 `--disable-features` 之前(後者仍為最後一個元素)。兩個啟動入口與 `getChromiumLaunchOptions` 一致;`getPlaywrightInfo().systemLang` 呈現將補入之值。
> - 結果隨主機之系統語系而變(156 時代即如此);需要跨機器一致者,請明確給 `lang` 或 `args: ['--lang=…']`。Chromium 會將語系正規化(如 `ja-JP` → `navigator.language` 為 `ja`)。

> **開啟外部網頁(WebRTC)**:網頁一建立 `RTCPeerConnection`,Chromium 即在全部網路介面監聽 UDP 5353 與臨時埠(無頭亦然)。Windows 上執行檔沒有防火牆規則者(受管之 `chrome-headless-shell.exe` 通常沒有)可能在桌面跳出授權視窗;已安裝之 Google Chrome 自帶 UDP 5353 之規則。不需要 WebRTC 者,於開頁前以 `await context.addInitScript(() => { delete window.RTCPeerConnection; delete window.webkitRTCPeerConnection })` 移除,主頁與內嵌框架都不再監聽;`--webrtc-ip-handling-policy` 等啟動參數不能避免。本套件不預設移除。

> **版本**:`dependencies` 只有 `playwright-core` 精確 `1.66.1`;本套件內附該版之預設清單(`src/pwDefaults.mjs`),**實裝版本與內附表不同即拒絕啟動**(`E_PW_VERSION`;例如依賴樹以 overrides 換了版本)。升版只改本套件:改精確版本 → 本套件測試 `api-pwDrift` 轉紅並印出新清單 → 更新內附表 → 全套綠(含 `api-realChromeGuard` 實際通過)→ 發布。

## Installation

### Using npm(ES6 module):
```alias
npm i w-playwright
```

1. **安裝即帶入 playwright-core 1.66.1**(經本套件之 `dependencies`,精確版本)。使用端不需、也不應另裝 `playwright` 或 `playwright-core`。
2. **受管瀏覽器之取得**(無頭預設用之 headless shell;有頭或 `channel: 'chromium'` 用之完整 Chromium):由本套件所依之 playwright-core 下載,請用 `await wpw.ensureChromium()`(headless shell)或 `await wpw.ensureChromium({ kind: 'chromium' })`(完整 Chromium);或啟動時給 `autoInstall: true`(缺檔時安裝一次再啟動)。**自動安裝預設關**:未安裝而啟動即 `E_BROWSER_MISSING`。**不要用 `npx playwright install`**(依賴樹中他版被提升時會下載到不同版本之瀏覽器)。
   - 下載由 Playwright 自其 CDN(`cdn.playwright.dev`)取得;其完整性檢查為檔案大小(Content-Length)、解壓與標記檔,**無雜湊校驗**(1.66.1 `lib/coreBundle.js` 讀碼),與自有套件之〈外部執行檔〉規格不同(該規格對 Playwright 自管之瀏覽器加註例外)。
   - 安裝子行程以 `process.execPath` 執行本套件所依之 `playwright-core/cli.js install --no-remove …`,隱藏視窗;`--no-remove` 使本機其他 Playwright 版本之瀏覽器不被移除。
   - **標記檔在而執行檔不在者**(執行檔被刪、離線複製漏檔):Playwright 只看瀏覽器資料夾內之標記檔 `INSTALLATION_COMPLETE`,有即略過下載。本套件於安裝結束後核對該種類之執行檔,不在者刪除該標記檔(只刪此一檔),於剩餘時限內再執行一次安裝(重新下載);仍不在者 reject `E_INSTALL`,不再啟動。多個行程同時遇到此情形時,由 Playwright 之安裝目錄鎖協調而只下載一次,先裝好者不會被刪除重裝:刪除時先以改名取走標記檔再核對,執行檔已由他行程裝好,或該標記檔為他行程剛寫回者,放回原處(該處已有新檔者不覆寫);惟取走至放回之瞬間恰有他行程開始安裝或正寫入標記檔者,該行程可能重新下載一次。標記檔讀不到身分(修改時間與大小)、取不走、放不回或刪不掉者(如無寫入權限)之原錯誤交 `funLog('install-error')`,不另拋錯;本行程於途中被結束者,至多使下一次安裝重新下載一次。`ensureChromium` 與 `autoInstall` 相同。
   - 受管瀏覽器之安裝不共用:同時需要者各起一個安裝子行程,由 Playwright 之安裝目錄鎖協調,後到者等先到者裝完即不再下載;先到者失敗而釋鎖後,後到者接著嘗試。
   - **已安裝時 `ensureChromium` 仍每次起一個安裝子行程**(由 Playwright 判定已裝而不下載),並於瀏覽器目錄之 `.links` 內寫入一個記錄 playwright-core 位置之小檔;啟動時給 `autoInstall: true` 者只在缺檔時才安裝。瀏覽器目錄為唯讀,或不想每次多一個子行程者,改用後者。
   - **安裝有整體上限**(`INSTALL_BUDGET_MS`,15 分鐘):`autoInstall` 與 `ensureChromium` 預設皆受此限,自呼叫時起算(含 `onTrace` 回調所花時間),逾時即結束安裝子行程樹並 reject `E_INSTALL`(見〈安裝預算與建議之 before 時限〉)。時限到期與安裝結束以本套件先處理到者為準:先處理到安裝成功結束者以成功回報,即使回調已用完時限;`onTrace`、`funLog` 之回調同步占住執行緒而超過時限者,安裝於其間完成亦可能以逾時回報,再呼叫一次即因已安裝而不重新下載。回調請儘快返回。
   - **Linux 缺系統相依時**:啟動時給 `installDeps: true`,本套件執行一次 `install-deps chromium` 後再啟動一次;亦可先執行 `ensureChromium({ installDeps: true })`。兩者皆預設關,未給而缺相依時得 `E_LAUNCH`。
     - 權限:以 `apt-get` 安裝,須為 root 或可免密碼使用 sudo(安裝子行程無標準輸入亦無終端機,不能互動:sudo 須密碼時無從輸入,隨即失敗);不符者 reject `E_INSTALL`,訊息載明 `root or passwordless sudo is required`(由子行程輸出判定;此子行程固定 `LC_ALL=C`,故判定與 `install-output` 之文字不隨主機語系而異)。其他原因(網路、`apt-get` 或 `dpkg` 之鎖、sudo 之設定等)與認不出者,訊息為 `see funLog 'install-output' for the cause`,請給 `funLog` 取得子行程輸出。
     - 判定:只用於受管之瀏覽器,且瀏覽器因動態載入器找不到動態函式庫而離開者(標準錯誤為 glibc 動態載入器之原文 `error while loading shared libraries: … No such file or directory`,離開碼 127);無 X server、沙箱、函式庫檔案毀損等其他失敗,以及命令列與瀏覽器自己之輸出含同字樣者,不會觸發安裝。musl 之系統(如 Alpine Linux)動態載入器之訊息不同,不認得;Playwright 本就不提供 musl 版之 Chromium。Playwright 自身之相依檢查於 1.66.0 起對 Chromium 系已移除(1.62.0〔含〕以前之 Linux arm64 有效〔已抽 1.60.0、1.61.1、1.62.0〕;各該版之 x64 與 1.63.0～1.65.2 雖有而檢查之資料夾名與實際不同,不作用),故不依賴之。
     - 同一份套件內並行(同一執行緒):同時或先後需要安裝相依者共用一次進行中之安裝(`ensureChromium({ installDeps: true })` 亦同),完成後各自再啟動一次;失敗者各得同一結果,其後之新呼叫可再試(因逾時而失敗者須先依下列〈逾時〉處理)。整體上限各自計算:先逾時者只有自己失敗,最後一個等候者逾時才結束安裝。
     - 跨執行緒(`worker_threads`)、跨行程,以及依賴樹內有多份本套件時各份之間:本套件不協調,同時或先後需要安裝時互相干擾:後到者之 `apt-get update` 可使先到者之安裝失敗,可能全部失敗。依賴樹內是否只有一份,以 `npm ls w-playwright` 確認(只有一列不帶 `deduped` 者即一份);多份者統一各依賴所用之版本。多個執行緒或行程並行前,先執行一次 `ensureChromium({ installDeps: true })` 並等其完成。
     - 逾時:reject `E_INSTALL`,訊息為 `system dependencies installation timed out`。一般使用者經 sudo 安裝者,`apt-get` 以 root 執行而本套件無權限結束它,逾時後可能仍在背景完成(呼叫端不等候,行程可正常結束);背景之 `apt-get` 未結束前再次安裝會互相干擾,兩者皆可能失敗,請等其結束再試。root 安裝者會被結束,若當時 `dpkg` 正在安裝套件,須先執行 `dpkg --configure -a` 才能再安裝。本套件不代為執行修復指令。
     - 已驗:Debian 12(x64)容器,Playwright 1.66.1 之 headless shell(含持久設定檔)與完整 Chromium(無頭)。未驗:arm64、其他發行版、有頭之實際開窗。
3. **離線**:於可連網之機器以同版 w-playwright 執行 `ensureChromium()`(需要完整 Chromium 時另執行 `ensureChromium({ kind: 'chromium' })`),把 Playwright 之瀏覽器資料夾(Windows 預設 `%LOCALAPPDATA%\ms-playwright` 內之 `chromium_headless_shell-1260`、`chromium-1260` 等)完整複製至目標機(有標記檔而漏了執行檔者,`ensureChromium` 與 `autoInstall` 會改為重新下載,離線時即 `E_INSTALL`,且 Playwright 於下載失敗後會移除該瀏覽器資料夾,須重新複製),並以環境變數 `PLAYWRIGHT_BROWSERS_PATH` 指向該資料夾。**此變數須在載入本套件前設定**(Playwright 於模組載入時決定瀏覽器目錄;執行期改動不生效,本套件之安裝子行程亦沿用載入時之目錄)。
4. **用真 Chrome(`channel: 'chrome'`)或 Edge(`channel: 'msedge'`)者,須自行安裝 Google Chrome／Microsoft Edge**;`wpw.findSystemChrome()`(或 `{ channel: 'msedge' }`)只以檔案存在判定其位置,不啟動、不代表可啟動。
5. **守門參數**:本套件一律加入 `--disable-features=<Playwright 預設>,AutofillAiWalletPrivatePasses,<呼叫端自給>`,原因見〈Core〉。
6. **不支援之環境變數**(會使守門失效,一律拒絕 `E_ENV`):`PWDEBUG` 為 inspector 模式之值(Playwright 會另起未合併參數之 Inspector 瀏覽器並強制有頭;`console`、`0`、`false` 不受限;亦讀 `npm_config_pwdebug`、`npm_package_config_pwdebug`,且 Playwright 於載入時快取,載入時有值、事後刪除仍拒絕)、`SELENIUM_REMOTE_URL`(改走不經 `ignoreDefaultArgs` 之 Selenium 路徑)。

#### Example:
```alias
import wpw from 'w-playwright'

//無頭(headless shell), 未安裝時先安裝一次
let browser = await wpw.launchChromium({ headless: true, autoInstall: true })
let page = await browser.newPage()
await page.setContent('<div>ok</div>')
await browser.close()

//真Chrome(須先安裝Google Chrome)
if (wpw.findSystemChrome()) {
    let b = await wpw.launchChromium({ channel: 'chrome', headless: true, args: ['--lang=en-US'] })
    await b.close()
}

//語系: 預設補主機系統語系之--lang(見〈Core〉啟動語系); 指定語系或關閉
let b1 = await wpw.launchChromium({ lang: 'en-US' }) //固定為en-US(不論主機語系)
await b1.close()
let b2 = await wpw.launchChromium({ lang: false }) //不補--lang(Chromium 159起之預設en-US)
await b2.close()

//持久設定檔('' 表Playwright之暫存設定檔; 相對路徑以呼叫當下之工作目錄為準)
let context = await wpw.launchChromiumPersistent('', { headless: true })
await context.close()

//合併後之選項(可檢視; 不啟動)
console.log(wpw.getChromiumLaunchOptions({ args: ['--disable-features=Translate'] }).args)
```

## 用法
前置條件:本機已有 Playwright 受管之 headless shell(未給 `autoInstall` 時缺檔即拋 `E_BROWSER_MISSING`,不下載;取得方式見〈Installation〉)。

```alias
import wpw from 'w-playwright'

async function test() {
    let browser = await wpw.launchChromium({ headless: true })
    try {
        let page = await browser.newPage()
        await page.setContent('<div>ok</div>')
        console.log(await page.innerText('div'))
        // => ok
    }
    finally {
        await browser.close()
    }
}

test()
    .catch((err) => {
        console.log(err)
    })
```

### 同時截圖之須知

同一個 `context` 之各頁為同一個視窗之分頁。其中一頁截圖期間,他頁關閉或設定視窗大小(`page.setViewportSize`)時,完整版 Chrome／Chromium(138、161 實測)可能回傳以視窗大小重複拼貼之圖而不報錯;headless shell(161)未觀察到。須同時截圖者,每頁各用自己之 `context`(`browser.newPage()` 即是),不要在同一個 `context` 內一邊截圖一邊開關頁面:

```alias
let pages = await Promise.all(urls.map(() => browser.newPage())) //每頁各有自己之context
await Promise.all(pages.map(async (page, i) => {
    await page.goto(urls[i])
    await page.screenshot({ path: `${i}.png`, fullPage: true })
    await page.close()
}))
```

### 限時關閉(瀏覽器卡住時結束其行程)

`browser.close()` 沒有時限:瀏覽器無回應時不會返回,`finally` 內等它即等於整支程式停住。啟動後隨即以 `getBrowserPid` 取得主行程識別碼(卡住之後就取不到了),再於 `finally` 改呼叫 `closeBrowser`:逾時仍未關閉而連線還在者,結束該瀏覽器之整棵行程樹。`closeBrowser` 不拋錯,故 `try` 內之原錯誤照常拋出:

```alias
import wpw from 'w-playwright'

let browser = await wpw.launchChromium({ headless: true })
let pid = await wpw.getBrowserPid(browser) //取不到為null
try {
    let page = await browser.newPage()
    await page.goto('https://example.com')
}
finally {
    let r = await wpw.closeBrowser(browser, { pid, timeClose: 10000 })
    if (r !== 'closed') {
        console.log(`close browser: ${r}`)
    }
}
```

| 結果 | 意義 |
|---|---|
| `'closed'` | 已關閉(`close()` 失敗或未返回,而連線已斷者亦是) |
| `'killed'` | 已結束行程,且已斷線 |
| `'unconfirmed'` | 已結束行程,但限時內未見斷線 |
| `'failed'` | 結束行程之指令失敗或逾時,仍連線 |
| `'no-pid'` | 沒有可用之 `pid`(或 `browser` 不是物件),未結束任何行程 |
| `'gone'` | 結束行程之前(或指令失敗時)已斷線,未結束任何行程 |
| `'unverified'` | 判不出是否仍連線,未結束任何行程 |

- **只結束自己之瀏覽器**:`pid` 只認由 `getBrowserPid` 自**同一個** `browser` 物件取得者,其他數字(即使正確)視為未給;且只在仍連線時才結束行程(行程結束後,其識別碼會由系統配給他人)。
- **時限**:`timeClose`(預設 10000 毫秒)為等待關閉之上限,`timeProbe`(預設 5000 毫秒)為結束行程之指令與其後等待斷線各自之上限;整體至多約 `timeClose` 加兩倍 `timeProbe`。給 `0` 表不限。
- **重複或同時呼叫**:各自得結果字串,行程只結束一次。
- **適用範圍**:`launchChromium` 於本機啟動之 `Browser`。`launchChromiumPersistent` 回傳者為 `BrowserContext`,不適用;連到他機之瀏覽器亦不適用(識別碼屬於他機)。

## API

| 函數 | 回傳 | 失敗通道 |
|---|---|---|
| `launchChromium(opt)` | `Promise<Browser>` | reject 帶 `code` 之 Error |
| `launchChromiumPersistent(userDataDir, opt)` | `Promise<BrowserContext>` | 同上;`userDataDir` 非字串即 `E_ARG`(先於任何副作用) |
| `getChromiumLaunchOptions(opt)` | 合併後之新物件(供檢視與診斷;環境、版本與登入守門只在兩個啟動入口,請勿自行以之呼叫 playwright-core) | 永不拋錯 |
| `ensureChromium(opt)` | `Promise<{ kind }>`(整體預設受 `INSTALL_BUDGET_MS` 限制;`opt.timeout` 可改,明確給 `0` 才不限,值之規則同下列 `installTimeout`) | reject `E_INSTALL` |
| `findSystemChrome(opt)` | 絕對路徑或 `''` | 永不拋錯 |
| `getPlaywrightInfo()` | 深凍結之診斷資訊 `{ coreVersion, tableVersion, tableMatch, guardFeatures, defaultDisableFeatures, defaultEnableFeatures, systemLang, systemChrome: { path, version } }`(`systemLang` 為呼叫端未給 `--lang` 時預設補入之主機系統語系,取不到為 `''`) | 永不拋錯 |
| `setBrowserTypeForTest(fake)` | 還原函數(**替換**,非疊放) | `fake` 不符即同步 throw `E_ARG` |
| `denyBrowserForTest()` | `{ restore, denied }`:還原函數,與取得已拒絕次數之函數(見下) | 永不拋錯 |
| `getBrowserPid(browser, opt)` | `Promise<Number>`:主行程識別碼,取不到為 `null`(見〈限時關閉〉) | 不 reject |
| `closeBrowser(browser, opt)` | `Promise<String>`:結果字串(見〈限時關閉〉) | 不 reject |
| `onBrowserCreated(hook)` | 還原函數(**可疊放**之「瀏覽器建立後」鉤子,見〈啟動後鉤子〉) | `hook` 非函數即同步 throw `E_ARG`;鉤子失敗時啟動 reject `E_LAUNCH_HOOK` |
| `INSTALL_BUDGET_MS` | 常數(毫秒,15 分鐘):單次安裝之整體上限 | — |
| `LAUNCH_HOOK_TIMEOUT_MS` | 常數(毫秒,約 19.2 分鐘):使用端測試之 `before`(內含可能遇首次安裝之啟動)建議時限 | — |

啟動入口之順序(兩者一致):快照 opt(每鍵只讀一次,相對路徑於此時轉為絕對)→ 環境檢查(`E_ENV`)→ 版本檢查(`E_PW_VERSION`)→ 登入守門(`E_LOGON_GUARD`,見下;有 `setBrowserTypeForTest` 之替身時不於此檢查,改於替身之 `next()`、`next(o)` 真啟動前檢查一次)→ 合併 → 呼叫 Playwright(或測試替身)→ 受管瀏覽器缺檔時依 `autoInstall` 安裝一次(裝完而執行檔不在者,刪除標記檔後再裝一次)再啟動一次、Linux 缺系統相依時依 `installDeps` 安裝一次再啟動一次(兩者共用整體上限)→ 對最終回傳之瀏覽器依序套 `onBrowserCreated` 之鉤子(見〈啟動後鉤子〉)。

`opt`(兩個啟動入口):Playwright `chromium.launch`(或 `launchPersistentContext`)之選項,加上自用鍵 `autoInstall`(布林,預設 false)、`installDeps`(布林,預設 false;只於 Linux 作用,見〈Installation〉)、`installTimeout`(`autoInstall` 之整體安裝上限毫秒,0～2147483647,數字字串轉值後使用,預設 `INSTALL_BUDGET_MS`;明確給 `0` 才不限,負者〔含 `-0` 與字串 `'-0'`〕與過小而轉值後為 0 之字串〔如 `'1e-999'`〕皆無效而用預設;受管瀏覽器與 Linux 系統相依之各次安裝共用)、`lang`(語系字串或 `false`,預設未給＝主機系統語系;見〈Core〉啟動語系)、`debug`(布林,預設 false)、`funLog`、`onTrace`。`args`、`ignoreDefaultArgs`、`headless`(預設 true)、`channel`(`chromium`、`chrome-for-testing`、`chrome`、`chrome-beta`、`chrome-dev`、`chrome-canary`、`msedge`、`msedge-beta`、`msedge-dev`、`msedge-canary`)、`executablePath` 由本套件檢測;非預期之值視為未給、改用預設,`debug: true` 時以固定詞彙提示(不含傳入之值;同函數同鍵同原因每行程一次;有 `funLog` 交 `funLog('warn', 訊息)`,否則 `console.warn`)。`opt` 本身須為一般物件(原型為 `null`,或原型之原型為 `null`;他領域〔如 `node:vm`〕建立者亦可);陣列、類別實例等整份視為未給,其自有之 `debug` 為 `true` 時同樣提示。其餘鍵原樣轉傳,由 Playwright 檢查(其拒絕經 `E_LAUNCH`)。

| code | 時機 |
|---|---|
| `E_ARG` | 一般參數無效(`userDataDir` 非字串、`setBrowserTypeForTest` 之 `fake` 不符、`onBrowserCreated` 之 `hook` 非函數) |
| `E_ENV` | `PWDEBUG` 為 inspector 模式、`SELENIUM_REMOTE_URL` 有值 |
| `E_PW_VERSION` | 實裝 playwright-core ≠ 內附表 |
| `E_LOGON_GUARD` | 登入守門開啟且錯誤密碼次數 ≥1、帳號已鎖或讀不到 |
| `E_BROWSER_MISSING` | 受管瀏覽器缺檔且未 `autoInstall`(訊息附 `ensureChromium` 用法);有 `setBrowserTypeForTest` 之替身時不論有無 `autoInstall`(訊息只建議先呼叫 `ensureChromium`) |
| `E_LAUNCH_TIMEOUT`／`E_LAUNCH` | Playwright 啟動逾時／其他失敗(含自動安裝後仍缺檔、系統通道缺檔) |
| `E_INSTALL` | 安裝失敗、無法啟動、逾時,或裝完而執行檔不在(訊息見下表) |
| `E_LAUNCH_HOOK` | `onBrowserCreated` 之鉤子拋錯或 reject(瀏覽器已先關閉;訊息固定為 `browser launch hook failed`,不附原錯誤) |
| `E_BROWSER_DENIED` | 裝有 `denyBrowserForTest` 而沒有替身(訊息固定為 `browser launch is denied by denyBrowserForTest`) |

`E_INSTALL` 之訊息(固定詞彙,不含安裝子行程之輸出;要看輸出請給 `funLog`,標籤 `'install-output'`):

| 情形 | 受管瀏覽器 | Linux 系統相依 |
|---|---|---|
| 無法啟動(含安裝程式檔不存在) | `browser installation failed to start` | `system dependencies installation failed to start` |
| 以非 0 之離開碼結束 | `browser installation failed with exit code <n>`;輸出確為下載失敗者,其後加 `: download failed (network or download source)` | `system dependencies installation failed with exit code <n>`,其後於輸出確為權限問題時為 `: root or passwordless sudo is required`,其餘為 `: see funLog 'install-output' for the cause` |
| 由訊號結束 | `browser installation was terminated by signal <訊號名>` | `system dependencies installation was terminated by signal <訊號名>` |
| 逾整體上限(子行程樹已結束;共用之安裝與經 sudo 安裝者之例外見〈Installation〉) | `browser installation timed out` | `system dependencies installation timed out` |
| 裝完而執行檔不在(再裝後仍不在) | `browser installation finished but the browser executable is missing (the INSTALLATION_COMPLETE marker exists)` | — |

對外錯誤只含固定詞彙(與版本號),不附 Playwright 之原錯誤(其 `<launching>` 紀錄含完整命令列與設定檔路徑);原錯誤只交呼叫端自給之 `opt.funLog('launch-error', { fn, code }, 原錯誤)`。`funLog` 之其他標籤:`'warn'`(提示)、`'hook-error'`(`{ fn, index, code }` 與鉤子之原錯誤)、`'install-output'`(安裝子行程之輸出)、`'install-error'`(`{ kind, exitCode }` 與原錯誤;無法啟動安裝者 `exitCode` 為 `-1`,標記檔讀不到身分、取不走、放不回或刪不掉者為 `0`,後者不因此失敗)。`funLog`、`onTrace` 皆同步呼叫,拋錯與 rejection 一律忽略。

`onTrace` 事件(凍結物件 `{ type, ... }`,不含輸入值):`launch-options`(`fn`、`nArgs`、`nDisable`、`nEnable`、`tableMatch`、`kind`、`autoInstall`、`installDeps`;後兩者為檢測後之值,不轉傳給 Playwright 或替身,使用端之接線測試由此核對)、`env-reject`(`env`)、`version-reject`(`coreVersion`、`tableVersion`)、`logon-reject`(`fn`、`kind`;前置檢查與真啟動前之重讀皆發)、`install-start`／`install-done`(`kind`;前者表示開始一次安裝,安裝程式檔不存在或讀不到者不起子行程,隨即 `install-fail`)、`install-join`(`kind`;加入進行中之系統相依安裝,不另起安裝,取代 `install-start`)、`install-download`(`kind`、`name`、`revision`;受管瀏覽器之安裝每開始下載一個項目一件,Playwright 重試下載時再發一件,已安裝而不下載者無此事件;由 Playwright 之輸出認得,環境變數 `npm_config_loglevel` 為 `silent`、`error`、`warn` 時 Playwright 不印,即無此事件)、`install-fail`(`kind`、`exitCode`;逾時、無法啟動、由訊號結束者為 `-1`;受管瀏覽器裝完而執行檔不在者為 `0`,其後再裝者另有一次 `install-start`,執行檔於其間已由他行程裝好者則無後續事件而成功)、`browser-hook`(`fn`、`index`;每個鉤子完成後)、`browser-hook-failed`(`fn`、`index`、`code`)。

事件發出之時點:`env-reject`、`version-reject` 與 `ensureChromium` 之第一個 `install-start`(起不了安裝子行程者含其 `install-fail`)於函數返回 Promise **之前**同步發出;`launch-options`、`logon-reject` 與其餘事件於返回**之後**才發出,有無 `setBrowserTypeForTest` 之替身皆同,故可於取得 Promise 之後才備妥收集 `launch-options` 之處。

`setBrowserTypeForTest(fake)`:同一行程內以替身取代本套件所呼叫之 BrowserType(使用端之 src 與測試皆經主檔,同時生效),回還原函數;不對外提供原始 BrowserType。替身收到**合併後**之選項:`fake.launch(mergedOpt, next)`、`fake.launchPersistentContext(userDataDir, mergedOpt, next)`(以原 `fake` 為 `this`;方法只讀一次);`next()` 以同一份合併後選項(深複本,替身改寫其收到之物件不影響)呼叫真 Playwright(包裝真啟動以掛頁面鉤子者用之),`next(o)` 對 `o` 重走完整流程(環境、版本、合併、真啟動前之登入守門)後呼叫真 Playwright;`next` 內之本套件錯誤(如 `E_ENV`)原樣往外。替身之拋錯依真啟動之規則轉為固定詞彙錯誤。多次設定時最後設定且未還原者生效,還原不必依序。依賴樹有兩份本套件時只作用於呼叫者那一份,使用端之接線測試須斷言替身確被呼叫。**替身全部還原之後,再啟動者即用真的啟動器**:案失敗、逾時或提前結束而留下之流程,會於還原後開出真的瀏覽器;不得起真瀏覽器之測試,另於開頭裝 `denyBrowserForTest`(見下)。

- **一律拒絕啟動(`denyBrowserForTest()`)**:裝在全部替身之下(不論先後),沒有替身時 `launchChromium`、`launchChromiumPersistent` 皆 reject `E_BROWSER_DENIED`,不讀登入守門、不安裝、不啟動;有替身者照常由替身處理,還原後回到拒絕。替身之 `next()`、`next(o)` 為明確要求真啟動,**不經本層**;`ensureChromium` 亦不受影響。重複呼叫各為獨立之一層,任一層未還原即仍拒絕。於測試之共用處裝上即可,結束時斷言沒有被拒者:

```alias
import assert from 'assert/strict'
import wpw from 'w-playwright'

let deny = wpw.denyBrowserForTest()
//... 各案自設替身(setBrowserTypeForTest)並於案末還原 ...
assert.equal(deny.denied(), 0) //各案之外沒有任何啟動; 不為0表示有流程於替身還原後仍要啟動瀏覽器
deny.restore()
```

- **核對送出之選項**:`assert.deepStrictEqual(收到者, wpw.getChromiumLaunchOptions(應給之選項))`,`收到者` 為替身之 `mergedOpt`;守門參數、補入之語系與合併之順序皆已含在右側,不必各自列出。相對路徑之鍵(見〈Core〉相對路徑)替身收到者為絕對路徑,故 `應給之選項` 內請給絕對路徑。

- **有替身時一律不安裝**:替身本身與其 `next()`、`next(o)` 之真啟動皆然,`autoInstall`、`installDeps` 不生效;缺檔為 `E_BROWSER_MISSING`(訊息為 `managed browser (<種類>) is not installed: call ensureChromium({ kind: '<種類>' }) first`),缺 Linux 系統相依為 `E_LAUNCH`。測試要經 `next()` 真啟動者,先 `await wpw.ensureChromium()`。
- **登入守門只在真啟動前檢查**:有替身時略過前置檢查,於 `next()`、`next(o)` 真啟動前依實際啟動之種類判定一次(先有 `launch-options` 事件,被拒者其後為 `logon-reject`);替身不呼叫 `next` 者不受守門影響(開啟守門之環境內,接線測試不會因錯誤密碼次數而被拒)。
- **替身於呼叫 `launchChromium`／`launchChromiumPersistent` 當下取得**(與 `opt`、`onBrowserCreated` 之鉤子同時),之後才設定或還原者不影響該次啟動。
- **`next(o)` 之 `--disable-features` 項目順序可與替身所收到者不同**:替身收到之合併串再給 `next(o)` 時,其各項視為呼叫端自給而重新合併(排序、去重),集合不變。測試請比對集合,不對整個字串或參數順序作逐字斷言。
- **啟動發生在子行程者**:替身只作用於設定它之行程;以 `node --import <預載模組之 file URL> <程式>` 起子行程,於預載模組內呼叫 `wpw.setBrowserTypeForTest(...)`,即作用於該子行程(預載模組須與該程式解析到同一份本套件)。

由使用端注入瀏覽器之設計(如注入 `launchBrowser`),注入者須注入本套件之 `wpw.launchChromium`,不得注入未經本套件之啟動。

## 啟動後鉤子(`onBrowserCreated`)

使用端常需對**每個**啟動出來之瀏覽器做同一件事(例如掛路由、包裝 `close`),而各處之啟動又可能各自設了 `setBrowserTypeForTest` 之替身。`onBrowserCreated(hook)` 讓使用端於共用處**一行**掛上,不必各自包裝 `launch`:

```alias
import wpw from 'w-playwright'

//於測試之共用處(如 mocha 之 root hooks)一行掛上; routeBrowser 為使用端自備、以 Browser 或持久 BrowserContext 為參數之函數
let restore = wpw.onBrowserCreated((target) => routeBrowser(target))

let browser = await wpw.launchChromium() //回傳前已套鉤子
let context = await wpw.launchChromiumPersistent('', {}) //持久入口亦然
//...
restore() //只移除自己這一份; 重複呼叫無作用
```

- **簽章**:`hook(target, info)`,可為 async。`target` 為最終回傳給呼叫端之物件(`launchChromium` 為 `Browser`、`launchChromiumPersistent` 為持久之 `BrowserContext`);`info` 為凍結物件 `{ fn, kind }`(`fn` 為入口函數名,`kind` 為 `'browser'` 或 `'persistent'`)。鉤子之回傳值忽略(就地對 `target` 動作;不能以回傳值取代 `target`)。
- **疊放(與 `setBrowserTypeForTest` 不同)**:`onBrowserCreated` 為**疊放**——註冊多個,**全部**皆生效,依**註冊順序串行**執行(前一個完成〔含 async〕後才執行下一個);`setBrowserTypeForTest` 為**替換**——多次設定只有最後設定且未還原者(堆疊頂)被呼叫,其下者不被呼叫。兩者**正交**:鉤子套在「最終回傳給呼叫端之瀏覽器」上,不論它來自真 BrowserType 或 `setBrowserTypeForTest` 之替身(含替身內 `next()` 之結果),故使用端自設替身時鉤子仍生效;替身內 `next(o)` 之內層啟動不另外套鉤子(由外層對最終回傳者套一次)。
- **每次啟動各一次**:只對最終成功取得之瀏覽器套用;`autoInstall` 之「安裝後再啟動」時失敗之嘗試不產生瀏覽器,不呼叫鉤子;啟動失敗(任何 `E_*`)時不呼叫鉤子。
- **失敗**:鉤子拋錯或 reject 時,先關閉該瀏覽器(關閉之錯誤吞掉;**關閉完成後**才 reject)、後續鉤子不執行,再以 `E_LAUNCH_HOOK`(固定詞彙,不附原錯誤)reject;原錯誤與鉤子序號只交 `opt.funLog('hook-error', { fn, index, code }, 原錯誤)`。已執行之鉤子不回滾(鉤子自負冪等)。`onTrace` 增 `browser-hook`／`browser-hook-failed`。
- **快照**:每次啟動以「呼叫 `launchChromium`／`launchChromiumPersistent` 當下」已註冊者為準(與 `opt` 之快照同時);啟動進行中(含 `onTrace` 等回調內)才註冊或還原者不影響該次啟動。
- **限制**:鉤子須會完成——本套件不為鉤子設時限,失敗時關閉瀏覽器亦無時限(逾時由呼叫端之測試框架處理);鉤子內**不要再呼叫會觸發同一鉤子之啟動**(`launchChromium`、`launchChromiumPersistent`):鉤子清單為全域,會遞迴;需要輔助瀏覽器者於鉤子內以 `info` 或自設旗標略過。
- `hook` 非函數即同步 throw `E_ARG`(`invalid hook: must be a function`)。

## 安裝預算與建議之 before 時限

`autoInstall` 與 `ensureChromium` 之安裝**有整體上限**,不再不限時:

| 常數(`wpw.*`) | 值 | 意義 |
|---|---|---|
| `INSTALL_BUDGET_MS` | 15 分鐘(900000) | 單次安裝之整體上限:`autoInstall` 預設用之(`opt.installTimeout` 可改)、`ensureChromium` 預設用之(`opt.timeout` 可改);受管瀏覽器(含再裝)與 Linux 系統相依之各安裝子行程**共用**此上限。逾時即結束安裝子行程樹(Windows 以 `taskkill /T /F`)並 reject `E_INSTALL`(受管瀏覽器為 `browser installation timed out`,Linux 系統相依為 `system dependencies installation timed out`) |
| `LAUNCH_HOOK_TIMEOUT_MS` | 約 19.2 分鐘(1150000) | 使用端測試之 `before`(內含啟動,可能遇首次安裝)建議掛之時限(如 mocha 之 `this.timeout(wpw.LAUNCH_HOOK_TIMEOUT_MS)`),不沿用測試框架之全域逾時(如 180 秒)。＝ 預算 ＋ 結束子行程樹之等待上限 10 秒 ＋ 安裝後之啟動逾時(Playwright 預設 3 分鐘)＋ 餘裕 1 分鐘;呼叫端另給 `installTimeout` 或 `timeout` 者,以其差額調整 |

- **取值推導**(依下載檔之大小估算):Playwright 1.66.1(revision 1260,Windows)之下載檔,headless shell 為 138.9 MiB(約 146 MB)、完整 Chromium 為 316.7 MiB(約 332 MB);以 0.6 MB/s(約 5 Mbps,偏慢之辦公室或 VPN 線路)下載最大者約 553 秒(9.2 分鐘),其餘約 5.8 分鐘供解壓、校驗與 Linux 系統相依,取 15 分鐘。安裝後之佔用為 headless shell 約 323.5 MiB、完整 Chromium 約 687.1 MiB(前一版 1.65.2 為 296.1、451.9 MiB);`--no-remove` 使舊版瀏覽器不會自動移除,磁碟空間須自行留意。
- **多行程並行(同時首次啟動)**:本套件**沒有**自己之跨行程鎖,只有 Playwright 之安裝目錄鎖(瀏覽器目錄下之 `__dirlock`)。後到者之等候發生於**安裝子行程之內**,而預算之計時涵蓋整個子行程,故後到者「等先到者安裝」之時間**已計入**同一個預算,最壞仍為 1 倍(不另乘 2)。Playwright 之鎖之等候退避總和約 7.8 分鐘(讀碼:20 次、factor 1.27579 → 469.5 秒;**實測**:持有中之鎖使後到者於 470.0 秒後以離開碼 1 結束,即 `E_INSTALL`);鎖之殘留判定為 10 秒(讀碼;實測只驗已過期 1 小時之鎖被立即接手)。**因此並行時後到者之有效上限為「約 7.8 分鐘與 15 分鐘預算之較小者」**:先到者於 7.8 分鐘後仍在下載(慢線)時,後到者以 `E_INSTALL` 失敗(不自動重試,使用端可重跑)。
- `LAUNCH_HOOK_TIMEOUT_MS` 與 `INSTALL_BUDGET_MS` 之值不可由使用端改寫來調整實際上限(改寫 `wpw` 上之屬性不影響本套件內部採用之值);要調整請給 `installTimeout`／`timeout`。

## 執行期登入守門(預設關)

環境變數 `W_PLAYWRIGHT_LOGON_GUARD` 開啟時(未設、空字串、`0`、`false` 之**精確值**為關,其餘一律為開,含 `' 0 '` 等帶空白者),每次啟動**非 headless shell** 之瀏覽器(真 Chrome、Edge、完整 Chromium、自訂執行檔;`executablePath` 只有等於 Playwright 受管之 headless shell 路徑者才算 headless shell)前,讀目前使用者之錯誤密碼次數(`BadPasswordAttempts`;WinNT ADSI 經 `cscript //nologo src/readBadPassword.wsf`,唯讀、子行程隱藏視窗、不用 PowerShell),**≥1、帳號已鎖或讀不到即拒絕 `E_LOGON_GUARD`**。用途:連動與測試環境中,於啟動「之前」擋下守門因未知原因失效之情形(事後監看只能事後發現,10 次可在數秒內發生)。

- 每次實際呼叫 Playwright 前皆重讀(含自動安裝後之重試、替身之每次 `next()`、`next(o)`);同一份套件內(同一執行緒)此類啟動依序進行(讀取至瀏覽器啟動完成為一段),後一個啟動會讀到前一個造成之增量。**跨執行緒(`worker_threads`)、跨行程,以及依賴樹內有多份本套件時各份之間之並行啟動不協調**(可能同時讀到 0 而各自啟動),須由執行環境排程;依賴樹內是否只有一份,以 `npm ls w-playwright` 確認。
- 代價:開啟期間若使用者剛打錯密碼,10 分鐘內(計數歸零前)真 Chrome 之啟動皆被拒;每次啟動多約 0.1～0.2 秒,且同一份套件內(同一執行緒)之此類啟動不並行。
- 只讀本機帳號(`WinNT://./<使用者>`),且須 `USERDOMAIN` 等於 `COMPUTERNAME`(不分大小寫);網域帳號或無法判定者讀不到即拒絕(避免讀到同名之本機帳號)。
- 非 Windows:無此計數,開啟時一律讀不到而拒絕(只應在 Windows 開啟)。

## 驗證狀態

守門之生效以「經本套件參數啟動一次 → `chrome://version` 之『指令列變化版本』(生效之覆寫)之 disable 集合 ⊇ 內附表預設 ∪ 守門 → 錯誤密碼次數前後增量 0」驗證。已驗之組合(2026-12-25,Playwright 1.66.1,Windows 11,無頭;**未列者不視為已證**):

| 瀏覽器 | 通道 | 版本 | 結果 |
|---|---|---|---|
| Google Chrome | `chrome` | 159.0.8154.113 | 生效之 disable 18 項,與預設∪守門完全相同、命令列恰一串;增量 0 |
| Microsoft Edge | `msedge` | 159.0.4402.78 | 同上(18 項完全相同);增量 0 |
| Chromium(Playwright 1.66.1 之 revision 1260) | `chromium` | 161.0.8219.4 | 同上(18 項完全相同);增量 0 |
| Chrome Headless Shell(revision 1260) | 預設(無頭、未給通道) | 161.0.8219.4 | 本即不觸發;命令列由 `api-pwDrift` 驗證 |

未驗:有頭、`chrome-beta`／`dev`／`canary`、`msedge-beta`／`dev`／`canary`、`chrome-for-testing` 通道名(與 `chromium` 同執行檔)、持久設定檔之 `chrome://flags`(可能把實驗旗標併入同一串)、企業原則、其他作業系統。已驗版本不寫入程式(各機之瀏覽器版本不同、隨自動更新而變):Chrome／Edge 自動更新後,先跑本套件之 `api-realChromeGuard`(實際通過才算,略過不算;其輸出記錄所驗之版本)再跑會連續啟動該瀏覽器之測試。

## Testing

`npm test` 含:單元測試(不啟動瀏覽器)、`api-pwDrift`(以 headless shell 實際啟動,比對 Playwright 預設清單與合併後之命令列;Playwright 升版時轉紅)、`api-lang`(以 headless shell 實際啟動,驗證啟動語系預設:`navigator.language`、`sans-serif` 之實際字型〔CDP `CSS.getPlatformFontsForNode`〕與行高;預設對關閉須有差異,故主機語系為 en-US 者該案略過)、`api-autoInstall`(以空的 `PLAYWRIGHT_BROWSERS_PATH` 實際下載 headless shell)、`api-realChromeGuard`(Windows 有 Chrome 且錯誤次數為 0 時,經本套件參數**實際啟動真 Chrome 一次**並驗證增量 0;否則 skip 並寫明原因)。測試之子行程一律清除 `PWDEBUG`、`SELENIUM_REMOTE_URL` 等環境變數。啟動時安裝 Linux 系統相依之實證不在全套內,於不含系統相依之容器內以 `node test/tools/linuxDepsProbe.mjs <shell|full|headed|persistent> <true|false> [延後毫秒,...]` 執行(第三參數給多個值者於同一執行緒內錯開啟動;會以 `apt-get` 改動該系統)。

啟動真 Chrome 之使用端測試可深層引用 `w-playwright/test/tools/readBadPassword.mjs`(與執行期登入守門同一讀法)作前後比對:

```alias
import readBadPassword from 'w-playwright/test/tools/readBadPassword.mjs'

let r = await readBadPassword() //{ ok, bad, locked }; 非Windows或讀不到時ok為false
```

## Breaking changes

**相對路徑以呼叫當下之工作目錄為準,回調只傳回有 `then` 之物件者不再被啟動**(晚於 1.0.22)

路徑皆給絕對路徑,且 `onTrace`、`funLog` 為一般函數或 async 函數者,結果不變。

| 項目 | 改前 | 改後 | 使用端該怎麼改 |
|---|---|---|---|
| `userDataDir` 與選項內之路徑鍵(見〈Core〉相對路徑)為相對路徑,而啟動進行中切換了工作目錄 | 可能用到切換後之夾:設定檔建在別處,或執行了另一夾內之同名執行檔 | 一律以呼叫當下之工作目錄為準 | 不需改 |
| `setBrowserTypeForTest` 之替身所收之 `userDataDir` 與路徑鍵為相對路徑者 | 原字串 | 絕對路徑 | 對替身收到之相對路徑作相等斷言者,改比對 `path.resolve(…)` |
| 給相對之 `downloadsPath` 時,`download.path()` 所得 | 相對路徑 | 絕對路徑 | 不需改;以字串比對者依此調整 |
| `onTrace`、`funLog` 回傳只有 `then` 之物件(不是 Promise,如資料庫之查詢建構器) | 呼叫其 `then`,查詢因而被執行 | 視為一般回傳值,不呼叫其 `then` | 要執行者於回調內自行 `await` 或呼叫 `then` |

**有替身時之事件時點與缺檔訊息,選項內名為 `__proto__` 之自有鍵**(晚於 1.0.21)

未用 `setBrowserTypeForTest`,且選項內沒有名為 `__proto__` 之自有鍵者,結果與事件不變。

| 項目 | 改前 | 改後 | 使用端該怎麼改 |
|---|---|---|---|
| 有替身時 `launch-options` 事件之時點(含 `next(o)` 之內層) | 啟動函數返回 Promise 之前同步發出 | 返回之後才發出(與無替身者相同);事件之順序與內容不變 | 於呼叫啟動之後、`await` 之前即讀取所收集之事件者,改於 `await` 之後讀取 |
| 替身本身、`next()`、`next(o)` 缺受管瀏覽器時 `E_BROWSER_MISSING` 之訊息 | `… call ensureChromium({ kind: '<種類>' }) or set opt.autoInstall to true` | `… call ensureChromium({ kind: '<種類>' }) first`(此路徑不自動安裝);`code` 不變 | 比對訊息全文者依此調整;建議改比對 `code` |
| `opt` 或其巢狀物件(如 `env`)有名為 `__proto__` 之自有鍵(如 `JSON.parse` 所得) | `opt` 本身者不轉傳;巢狀物件者替身與其 `next()` 收不到 | 同其他鍵,照樣轉傳為自有鍵 | 不需改 |

**替身之 `next(o)` 只讀一次登入守門,安裝時不誤刪他行程剛寫回之標記檔**(晚於 1.0.20)

未用 `setBrowserTypeForTest` 者,單一行程之啟動與安裝之結果、事件不變。

| 項目 | 改前 | 改後 | 使用端該怎麼改 |
|---|---|---|---|
| 登入守門開啟,且替身以 `next(o)` 啟動 headless shell 以外之種類 | 合併之前與真啟動之前各讀一次錯誤密碼次數;被拒者之內層事件只有 `logon-reject` | 只於真啟動前讀一次;內層事件為 `launch-options`,被拒者其後另有 `logon-reject`(與 `next()` 相同) | 對 `next(o)` 所給 `onTrace` 之完整事件序列或讀取次數作斷言者,依此調整 |
| 標記檔在而執行檔不在,於刪除標記檔之際他行程恰好裝好 | 可能刪掉他行程剛寫回之標記檔,並再執行一次安裝 | 標記檔放回,不再安裝而成功 | 不需改 |

**測試替身不再觸發安裝,輸入檢測與觀察事件之調整**(晚於 1.0.19)

未用 `setBrowserTypeForTest` 且 `opt` 皆為有效值者,啟動與安裝之結果不變。

| 項目 | 改前 | 改後 | 使用端該怎麼改 |
|---|---|---|---|
| 替身之 `next()`、`next(o)` 真啟動時缺瀏覽器或缺 Linux 系統相依 | 給 `autoInstall: true` 或 `installDeps: true` 者會實際安裝 | 一律不安裝:缺檔為 `E_BROWSER_MISSING`,缺系統相依為 `E_LAUNCH` | 測試要真啟動者,先 `await wpw.ensureChromium()`(系統相依者加 `installDeps: true`) |
| 登入守門開啟而有替身時 | 前置檢查即可能 `E_LOGON_GUARD`,替身不被呼叫 | 替身照常被呼叫;於其 `next()`、`next(o)` 真啟動前才檢查 | 以替身驗證 `E_LOGON_GUARD` 之測試,改由替身呼叫 `next()`,或不設替身 |
| 呼叫啟動之後才設定或還原替身 | 可影響已呼叫而未完成前置檢查之啟動 | 不影響,以呼叫當下者為準 | 替身於呼叫啟動之前設定 |
| `installTimeout`、`ensureChromium` 之 `timeout` 為數字 `-0` | 不限時 | 無效而用預設 15 分鐘(同字串 `'-0'`) | 要不限時者給 `0` |
| `opt` 為他領域(如 `node:vm`)建立之一般物件 | 整份視為未給 | 照收 | 不需改;原先因此未生效之選項會開始生效 |
| `opt` 為陣列、類別實例等不可用之值,而其自有之 `debug` 為 `true` | 無提示 | 以固定詞彙提示一次 | 不需改 |
| `onTrace` 之 `launch-options` 事件 | 無安裝選項之欄位 | 增 `autoInstall`、`installDeps` 兩個布林欄位 | 對整個事件物件作相等斷言者,補此兩欄 |
| `onTrace` 之事件種類 | 下載中無事件;真啟動前之重讀拒絕時無事件 | 增 `install-download`;重讀拒絕亦發 `logon-reject` | 對完整事件序列作斷言者,補上或濾除;自行解析 `install-output` 以計下載次數者可改用 `install-download` |

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-playwright/global.html).
