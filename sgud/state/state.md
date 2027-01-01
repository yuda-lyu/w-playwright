# 狀態

本檔記載當前已開發功能之最新狀態(只記現況、不寫過程;過程見 `sgud/exp/experience.md`).藍圖見 `sgud/rule/rulebook.md`.

- 最近一輪(2027-01-01,晚於 1.0.22):
  - 相對路徑於呼叫當下定案(R-PW-ABSPATH);`onTrace`、`funLog` 回傳只有 `then` 之物件者不啟動(R-PW-NOWAIT).
  - 新增 `denyBrowserForTest`(R-PW-DENY)、`getBrowserPid`、`closeBrowser`(R-PW-CLOSE);使用端之接線測試可用一行斷言(R-PW-WIRING).
  - 驗證:`npm test` 全套 422 passing、0 failing(2027-01-01,含 `api-autoInstall` 真下載案與 `api-realChromeGuard` 真 Chrome 案,無頭);改動行之機械變異 363 項:殺死 329,補案、改寫或加長時限重跑後轉為殺死 28,等價 6.
  - **未驗**:`closeBrowser` 之有頭、真 Chrome 與非 Windows.
- 更早各輪(含 fh1951)之更新、驗證與全套紀錄見 `state_rounds_20261229.md`(最近一次含真下載與真 Chrome 案之全套:2026-12-31,341 passing、0 failing).版本以 `package.json` 為準;發布與 `dist` 由發布流程產製.
- 依賴:`playwright-core` 精確 `1.66.1`(內建 Chromium 161.0.8219.4、revision 1260;Windows 佔用:headless shell 約 323.5 MiB、完整 Chromium 約 687.1 MiB,1.65.2 時為 296.1、451.9 MiB);dev `w-package-tools`.不依 wsemi.

## 功能與帳本條目

| 功能 | 帳本 | 狀態 | 測試 |
|---|---|---|---|
| 合併(恰一串 `--disable-features`＋守門;legacy 環境變數下之預設 enable 依 `enableLegacyOmit`) | R-PW-MERGE 01～09 | 完成 | `unit-mergeFeatures`、`api-pwDrift`、`api-realChromeGuard` |
| 啟動語系預設(未給 `--lang` 時補主機系統語系;`opt.lang` 指定或 `false` 關閉;呼叫端 `args` 優先;`getPlaywrightInfo().systemLang`) | R-PW-LANG 01～09 | 完成(headless shell revision 1255、1260 實測;真 Chrome／Edge／完整 Chromium、有頭、非 Windows 未驗) | `unit-lang`、`api-lang`、`api-pwDrift` |
| 內附表與版本比對 | R-PW-TABLE | 完成(1.66.1;表之變更見帳本) | `api-pwDrift`、`unit-env`、`unit-pkg` |
| 環境拒絕(PWDEBUG、SELENIUM_REMOTE_URL) | R-PW-ENV | 完成 | `unit-env` |
| 兩入口同一順序(有替身時登入守門移至真啟動前,`next()`、`next(o)` 各只讀一次) | R-PW-ORDER | 完成 | `unit-env`、`unit-logonGuard` |
| 輸入檢測 | R-PW-OPT | 完成 | `unit-opt` |
| 錯誤契約 | R-PW-ERR | 完成 | `unit-setBrowserTypeForTest`、`unit-ensureChromium`、`unit-env` |
| onTrace／funLog(`launch-options` 帶 `autoInstall`、`installDeps`;`install-download` 載明所下載之名稱與修訂號) | R-PW-TRACE | 完成(`install-download` 以真安裝程式對本機替身主機驗過) | 各 unit、`api-installBudget` |
| 受管瀏覽器之取得(裝完核對執行檔,不在者刪除標記檔後再裝一次,刪除時先取走再核對;失敗訊息分種類;同時需要者不共用,由 Playwright 之安裝目錄鎖協調) | R-PW-INSTALL 01～05 | 完成(再裝以真下載驗至啟動成功;多行程之協調以真 CLI 與本機下載主機替身驗;變異 F01～F09、G01～G05、N01～N33 皆轉紅) | `unit-ensureChromium`、`unit-installBudget`、`api-installBudget`、`api-autoInstall` |
| 啟動時安裝 Linux 系統相依(`installDeps: true`;缺動態函式庫者安裝一次再啟動一次;同一執行緒之同一份套件內共用一次進行中之安裝;無權限者 `E_INSTALL` 並載明〔與主機語系無關〕,其他原因指向 `funLog`;逾時之訊息為 `system dependencies installation timed out`,逾時後呼叫端行程可結束;安裝結束後不留計時器) | R-PW-DEPS 01～10 | 完成(Debian 12 x64 容器實證,見下表;變異 D01～D43 皆轉紅,2026-12-26 改寫判定與安裝流程後重跑落在改寫處者與增補者,皆轉紅;該次改動後未再跑容器) | `unit-ensureChromium`、`test/tools/linuxDepsProbe.mjs`(一次性) |
| 執行期登入守門 | R-PW-LOGON | 完成 | `unit-logonGuard`、`api-realChromeGuard`(子行程開啟) |
| 測試接縫(替換,非疊放;替身與其 `next()`、`next(o)` 皆不安裝;呼叫當下取得) | R-PW-SEAM | 完成 | `unit-setBrowserTypeForTest`、`api-pwDrift` |
| 啟動後鉤子 `onBrowserCreated`(可疊放;兩入口×真／替身 4 條路徑單一包裝 `withHooks`;與 `setBrowserTypeForTest` 正交;失敗先關閉再 `E_LAUNCH_HOOK`;`onTrace` 增 `browser-hook`／`browser-hook-failed`) | R-PW-HOOK 01～10 | 完成(真 headless shell 驗證;變異 H01～H18 皆轉紅;**使用端尚未改用**,由主控另派) | `unit-onBrowserCreated`、`api-onBrowserCreated` |
| 一律拒絕啟動 `denyBrowserForTest`(恆在全部替身之下;`next()`、`ensureChromium` 不經本層) | R-PW-DENY | 完成(**使用端尚未改用**) | `unit-denyBrowserForTest` |
| 相對路徑於呼叫當下定案(`userDataDir` 與選項內之路徑鍵;`args` 內者刻意不處理) | R-PW-ABSPATH | 完成 | `unit-absPath` |
| 不等結果之回調(只有 `then` 之物件不啟動) | R-PW-NOWAIT | 完成 | `unit-callNoWait` |
| 取得行程識別碼與限時關閉 `getBrowserPid`、`closeBrowser` | R-PW-CLOSE 01～07 | 完成(真 headless shell 懸置主行程驗過;有頭、真 Chrome、非 Windows 未驗;**使用端尚未改用**) | `unit-closeBrowser`、`api-closeBrowser` |
| 安裝預算(`INSTALL_BUDGET_MS`＝15 分鐘為 `autoInstall`／`ensureChromium` 之實際預設上限;`opt.installTimeout`;各安裝子行程共用;並行之等候計入;`LAUNCH_HOOK_TIMEOUT_MS`＝1150000) | R-PW-BUDGET 01～07 | 完成(假時鐘驗恰於預算逾時;真安裝子行程以「持有中之鎖」驗上限、不下載;變異 B01～B14 與備援 B01b、B13 皆轉紅) | `unit-installBudget`、`api-installBudget` |
| 子行程隱藏視窗 | R-PW-HIDE | 完成(3 處) | `unit-pkg` |
| 不依 wsemi | R-PW-NOWSEMI | 完成 | `unit-pkg` |
| 真瀏覽器守門驗證 | R-PW-REAL | 完成(見下表) | `api-realChromeGuard`(常駐)、`test/tools/guardProbe.mjs`(一次性) |
| 全庫:只經 w-playwright | R-PW-ONLY | **未做**(遷移輪 M1～M6) | 盤點指令見帳本 |
| 全庫:使用端接線測試 | R-PW-WIRING | 部分完成(2027-01-01 盤點:18 個使用端已有,9 個沒有;斷言之一行寫法見帳本與 README) | 各使用端之接線測試 |

## 守門之實證(Windows 11;皆無頭;經本套件合併參數;錯誤密碼次數前後讀取;下表為 Playwright 1.66.1 下之結果;舊版之結果見經驗檔)

| 日期 | 瀏覽器 | 通道 | 版本 | 生效之 disable | 增量 |
|---|---|---|---|---|---|
| 2026-12-25 | Google Chrome | `chrome` | 159.0.8154.113 | 18 項＝預設∪守門;命令列恰一串(`api-realChromeGuard` 常駐,另以 `guardProbe` 一次) | 0 |
| 2026-12-25 | Microsoft Edge | `msedge` | 159.0.4402.78 | 18 項＝預設∪守門;命令列恰一串 | 0 |
| 2026-12-25 | Chromium(revision 1260) | `chromium` | 161.0.8219.4 | 18 項＝預設∪守門;命令列恰一串 | 0 |

未驗(不視為已證):有頭;`chrome-beta`／`dev`／`canary`、`msedge-beta`／`dev`／`canary`;持久設定檔之 `chrome://flags`;企業原則;非 Windows.Chrome／Edge 自動更新後須先跑 `api-realChromeGuard`(實際通過)再跑會連續啟動之測試.

## 啟動時安裝 Linux 系統相依之實證(2026-12-25;Playwright 1.66.1、Chromium 161.0.8219.4;`node:24-bookworm-slim`〔Debian 12,x64〕,每格新容器)

| 使用者 | 瀏覽器 | `installDeps` | 結果 |
|---|---|---|---|
| root | headless shell(瀏覽器已備)、完整 Chromium 無頭、持久設定檔 | true | 安裝相依一次後啟動成功,頁面可用 |
| root | headless shell,瀏覽器亦未安裝(`autoInstall: true`) | true | 先裝瀏覽器、再裝相依,啟動成功 |
| root | 完整 Chromium 有頭(容器無 X server) | true | 安裝相依一次,再啟動因無 X server 而 `E_LAUNCH`,不重複安裝 |
| root | headless shell、完整 Chromium、持久設定檔 | false | `E_LAUNCH`,不安裝 |
| root,同一執行緒內相隔 35 秒啟動兩次 | headless shell | true | 只安裝一次,兩者皆成功 |
| 一般使用者,sudo 免密碼 | headless shell | true | 安裝相依一次後啟動成功;同一執行緒內 0／0／40 秒啟動三次者只安裝一次且皆成功 |
| root,同一行程之**兩個執行緒**(`worker_threads`)相隔 35 秒 | headless shell | true | 各起一次安裝,皆 `E_INSTALL` |
| 一般使用者,sudo 免密碼,**兩個行程**相隔 35 秒 | headless shell | true | 皆 `E_INSTALL`(先到者之套件檔被移除,後到者敗於 dpkg 之鎖),訊息指向 `funLog` |
| 一般使用者,sudo 免密碼,`installTimeout` 於下載階段或 `dpkg` 階段逾時 | headless shell | true | `E_INSTALL`(逾時),呼叫端行程隨即結束;`apt-get` 於背景裝完,`dpkg` 狀態完好,其後啟動成功 |
| 一般使用者,sudo 免密碼,逾時後 1 秒即再啟動(背景之 `apt-get` 未結束) | headless shell | true | 再啟動者 `E_INSTALL`(`dpkg` 之鎖被占用),背景之安裝亦未完成;兩者皆結束後再啟動,安裝成功 |
| root,`installTimeout` 於 `dpkg` 階段逾時 | headless shell | true | `E_INSTALL`(逾時),無殘留行程;其後之安裝敗於 `dpkg was interrupted`,須先 `dpkg --configure -a` |

安裝失敗之訊息(同一映像,只執行系統相依之安裝):缺權限者附 `root or passwordless sudo is required`,約 1～3 秒,不懸置——無 sudo、su 限特定群組、sudo 與 su 皆無、su 無 setuid、sudo 須密碼、不在 sudoers、只准他指令(兩種)、免驗證而不在 sudoers;其餘附 `see funLog 'install-output' for the cause`——sudo 須終端機、sudo 無 setuid、no-new-privileges、套件庫連不到、鎖被占用.主機語系為 zh_TW、de_DE、ja_JP、fr_FR,或呼叫端另設 `LC_ALL`、`LANGUAGE` 者(各以無 sudo、sudo 須密碼兩種情形,共 12 格)皆認得缺權限.sudo-rs 0.2.5(Debian 13 之套件):須密碼、不在 sudoers、只准他指令皆認得,無 setuid 者不算;sudo-rs 0.2.13(Ubuntu 26.04 LTS 之套件,該版預設之 sudo)與 0.2.16(Debian sid 之套件):不在 sudoers、只准他指令認得,須密碼者(其文為 `A terminal is required to authenticate`)已增列而認得(以該原文驗,未於真正之 Ubuntu 系統上跑).sudo 1.8 之 `no tty present and no askpass program specified`、BusyBox 之 `su: incorrect password` 與 `su: must be suid to work properly` 依其原始碼收入,未於容器實測.未列之原文一律指向 `funLog`.

另驗(root,相依已裝):無 X server、root 開沙箱、啟動逾時、設定檔被占用、函式庫為空檔、函式庫非 ELF、命令列含判定字樣,皆不觸發安裝.musl(如 Alpine Linux)之動態載入器訊息不認得(Playwright 不提供 musl 版之 Chromium).未驗:arm64、其他 glibc 發行版、有頭之實際開窗.

## 外審後之修正(2026-11-13,A／B／C 各 1)

已收入:args 之 C1 控制字元(含 NEL)無效、陣列長度上限、enable 與預設 enable 之衝突、channel／executablePath 恆為輸出鍵、受管 shell 以路徑比對、最後檢查(環境、legacy 重新合併)、每次真啟動前重讀登入守門與行程內序列化、本機帳號判定、開關精確值、本套件錯誤不重包、替身層不安裝／堆疊／this／深複本、安裝逾時之行程樹結束與等待、測試工具之環境變數大小寫與逾時樹狀結束.逐條核對見實作輪報告.

## 已知缺口與待辦

- 遷移輪(各使用端改依本套件、移除 w-package-tools-e2e 之 `launchChromium`)未做,依設計 §5、§6 由主控派 M1～M6.
- 有頭之守門效果未實測(主機不得開可見視窗);首次證據由使用端遷移後之首次全套於守門下取得.
- 下次 Playwright 升版依 R-PW-TABLE 之流程與〈升版核對清單〉(release notes 不載啟動開關之變動;1.65.1 之 legacy 語意變動即由 `api-pwDrift` 之隔離行程案抓到).
- 啟動時安裝 Linux 系統相依:跨執行緒(`worker_threads`)、跨行程、依賴樹內多份本套件之間不協調,同時或先後需要安裝時互相干擾:後到者之 `apt-get update` 可使先到者之安裝失敗,可能全部失敗;多個執行緒或行程並行前,先執行一次 `ensureChromium({ installDeps: true })` 並等其完成(README 已載明).一般使用者經 sudo 安裝而逾時者,`apt-get` 可能仍在背景完成,其未結束前再次安裝會互相干擾,須等其結束再試;root 安裝者於 `dpkg` 階段逾時,須先 `dpkg --configure -a` 才能再安裝(本套件不代為執行).Playwright 自身之相依檢查於 1.66.0 起移除,1.63.0～1.65.2(1.60.0～1.62.0 之 x64 亦同)亦不作用,1.62.0(含)以前之 Linux arm64 有效(已抽 1.60.0、1.61.1、1.62.0;見帳本 R-PW-TABLE 變更紀錄),故判定不依賴之.arm64 與其他發行版未驗.
- 啟動語系:結果隨主機系統語系而變(同 Chromium 156 時代);需跨機器一致者由呼叫端明確給 `lang`／`args`.`api-lang` 之字型案僅在 Windows 且主機語系為 zh-TW 時執行(其餘略過並寫明),「預設 ≠ 關閉」之案於主機語系為 en-US 時略過.真 Chrome／Edge／完整 Chromium 之語系行為未實測.
- 殘餘(不在保證內):登入守門跨執行緒、跨行程、依賴樹內多份本套件之間之並行啟動不協調;持久設定檔之 `chrome://flags`;企業原則;已驗瀏覽器版本不程式化(以 `api-realChromeGuard` 之輸出為紀錄).
- 安裝上限(15 分鐘,第 636 項起)之取值依下載檔之大小估算(推導見 README);並行之後到者之有效上限為「Playwright 安裝目錄鎖之等候上限約 7.8 分鐘(實測 470 秒)與預算之較小者」:先到者慢線下載逾此時後到者以 `E_INSTALL` 失敗,不自動重試(使用端可重跑;於預算內自動重試者 2026-12-29 裁定不做:失敗訊息已指明原因,重跑即可).
- 觀察回調同步占住執行緒而超過時限者,安裝已於其間完成仍以逾時之 `E_INSTALL` 回報(真子行程實測;再呼叫一次即因已安裝而不重新下載).2026-12-29 裁定維持現況、不改程式:只在回調占住執行緒直到時限(預設 15 分鐘)用完時發生,再呼叫即成功.
- `E_INSTALL` 不附子行程輸出之尾段(R-PW-ERR;2026-12-29 裁定維持不附,安裝過程之輸出已直接顯示於主控台者不重複收錄).
- 使用端改用鉤子(以 `wpw.onBrowserCreated(...)` 取代各自包 `launch`)、使用端 `before` 掛 `LAUNCH_HOOK_TIMEOUT_MS`:由主控於本項發布後另派.
