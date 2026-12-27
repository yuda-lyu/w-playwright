# 狀態

本檔記載當前已開發功能之最新狀態(只記現況、不寫過程;過程見 `sgud/exp/experience.md`).藍圖見 `sgud/rule/rulebook.md`.

- 最近更新:2026-12-26(受管瀏覽器裝完後核對執行檔,不在者刪除其標記檔後於剩餘時限內再裝一次,仍不在即 `E_INSTALL`,多個行程同時遇到者只下載一次;安裝之失敗訊息分辨無法啟動、下載失敗、由訊號結束;安裝之時限自呼叫時起算;`taskkill` 逾等待上限者不再等候;時間之數字字串只有明給 0 才不限;缺系統相依之判定依列首分辨命令列、瀏覽器輸出與 Playwright 之診斷;缺權限之原文增列 sudo 1.8 與 BusyBox 之 su:R-PW-INSTALL 01～05、R-PW-DEPS、R-PW-BUDGET 05、R-PW-OPT).前一項為 2026-12-25(Linux 啟動時給 `installDeps: true` 而缺系統相依者,真的安裝一次再啟動一次,同一執行緒內共用一次進行中之安裝,安裝之子行程固定 `LC_ALL=C` 並依其輸出分辨缺權限與其他原因,逾時之訊息分辨瀏覽器與系統相依,逾時後不再等候結束不了之子行程,R-PW-DEPS;R-PW-ONLY 允許清單增列 wsemi 之測試工具;同日稍早為排程第 1565 項:`playwright-core` 升至 1.66.1;內附表 disable 增 1 項,瀏覽器 revision 1260),再前為 2026-12-11(第 1041 項:升至 1.65.2),再前為 2026-11-26(排程第 636 項:新增可疊放之啟動後鉤子 `onBrowserCreated`〔R-PW-HOOK〕、安裝整體上限與常數 `INSTALL_BUDGET_MS`／`LAUNCH_HOOK_TIMEOUT_MS`〔R-PW-BUDGET〕;前一項為第 585 項:啟動預設帶 `--lang=<主機系統語系>`,R-PW-LANG;再前為第 440 項:`playwright-core` 升至 1.65.1).版本以 `package.json` 為準;發布與 `dist` 由發布流程產製.本輪未改 `package.json` 版本(發布由主控);使用端取得本項須待發布與升版.
- 最近一次驗證(2026-12-26,以最後內容逐檔單跑,皆 0 failing、0 pending):`unit-ensureChromium` 54、`unit-installBudget` 14(此二檔另以空的 `PLAYWRIGHT_BROWSERS_PATH` 各跑一次,結果相同)、`unit-opt` 22、`unit-pkg` 6、`unit-env` 14、`unit-setBrowserTypeForTest` 17、`unit-logonGuard` 10、`unit-onBrowserCreated` 13、`unit-findSystemChrome` 7、`api-installBudget` 13、`api-onBrowserCreated` 5、`api-autoInstall`(真下載)5 passing;eslint 0 錯誤,private-guard CLEAN.**未跑**:全套、`api-pwDrift`、`api-lang`、`api-realChromeGuard`、`unit-mergeFeatures`、`unit-lang`、Linux 容器;`dist` 未重建.
- 最近一次全套(2026-12-26,1.66.1):本庫根 `npm test` 319 passing、0 failing、0 pending(含 `api-autoInstall` 之真下載案、`api-realChromeGuard` 之真 Chrome 案與 `api-pwDrift`).前一次(2026-12-25)為 281 passing;排除該 4 案之全套:`npm pack` 解開之目錄 277 passing,本庫根另跑 4 次,2 次 277 passing,2 次各 9 failing〔皆為等候逾時:當時本機關閉瀏覽器每次需數秒至三十餘秒,新舊版皆然,見經驗檔一之六之 7〕;三通道守門實證與啟動語系見下;eslint 0 問題,private-guard CLEAN.改表前 `api-pwDrift` 與 `unit-pkg` 如流程所定轉紅(11 failing).其後之 R-PW-DEPS 一輪(同日):單元測試 `unit-ensureChromium` 41、`unit-installBudget` 13、`unit-pkg` 6、`unit-env` 14、`unit-setBrowserTypeForTest` 17、`unit-logonGuard` 10、`unit-onBrowserCreated` 13、`unit-opt` 22 passing,`api-installBudget` 6、`api-onBrowserCreated` 5 passing,皆 0 failing、0 pending(`unit-ensureChromium`、`unit-installBudget`、`unit-pkg`、`unit-env`、`api-installBudget` 為最後內容所跑;其餘五檔為加入 `LC_ALL` 與逾時訊息之分辨之前所跑);`api-pwDrift`(為加入 R-PW-DEPS 06～10 之前所跑)於本機滿載時 1 passing、8 failing(探測子行程逾其 540 秒時限而被結束,無結果可比),同一內容之副本只放寬時限再跑為 9 passing(5 分鐘);Linux 容器實證見下;該輪未重跑全套,`api-autoInstall`、`api-lang`、`api-realChromeGuard` 亦未跑.
- 依賴:`playwright-core` 精確 `1.66.1`(內建 Chromium 161.0.8219.4、revision 1260;Windows 佔用:headless shell 約 323.5 MiB、完整 Chromium 約 687.1 MiB,1.65.2 時為 296.1、451.9 MiB);dev `w-package-tools`.不依 wsemi.

## 功能與帳本條目

| 功能 | 帳本 | 狀態 | 測試 |
|---|---|---|---|
| 合併(恰一串 `--disable-features`＋守門;legacy 環境變數下之預設 enable 依 `enableLegacyOmit`) | R-PW-MERGE 01～09 | 完成 | `unit-mergeFeatures`、`api-pwDrift`、`api-realChromeGuard` |
| 啟動語系預設(未給 `--lang` 時補主機系統語系;`opt.lang` 指定或 `false` 關閉;呼叫端 `args` 優先;`getPlaywrightInfo().systemLang`) | R-PW-LANG 01～09 | 完成(headless shell revision 1255、1260 實測;真 Chrome／Edge／完整 Chromium、有頭、非 Windows 未驗) | `unit-lang`、`api-lang`、`api-pwDrift` |
| 內附表與版本比對 | R-PW-TABLE | 完成(1.66.1;表之變更見帳本) | `api-pwDrift`、`unit-env`、`unit-pkg` |
| 環境拒絕(PWDEBUG、SELENIUM_REMOTE_URL) | R-PW-ENV | 完成 | `unit-env` |
| 兩入口同一順序 | R-PW-ORDER | 完成 | `unit-env`、`unit-logonGuard` |
| 輸入檢測 | R-PW-OPT | 完成 | `unit-opt` |
| 錯誤契約 | R-PW-ERR | 完成 | `unit-setBrowserTypeForTest`、`unit-ensureChromium`、`unit-env` |
| onTrace／funLog | R-PW-TRACE | 完成 | 各 unit |
| 受管瀏覽器之取得(裝完核對執行檔,不在者刪除標記檔後再裝一次;失敗訊息分種類;同時需要者不共用,由 Playwright 之安裝目錄鎖協調) | R-PW-INSTALL 01～05 | 完成(再裝以真下載驗至啟動成功;多行程之協調以真 CLI 與本機下載主機替身驗;變異 F01～F09、G01～G05、N01～N18 皆轉紅) | `unit-ensureChromium`、`unit-installBudget`、`api-installBudget`、`api-autoInstall` |
| 啟動時安裝 Linux 系統相依(`installDeps: true`;缺動態函式庫者安裝一次再啟動一次;同一執行緒內共用一次進行中之安裝;無權限者 `E_INSTALL` 並載明〔與主機語系無關〕,其他原因指向 `funLog`;逾時之訊息為 `system dependencies installation timed out`,逾時後呼叫端行程可結束;安裝結束後不留計時器) | R-PW-DEPS 01～10 | 完成(Debian 12 x64 容器實證,見下表;變異 D01～D43 皆轉紅,2026-12-26 改寫判定與安裝流程後重跑落在改寫處者與增補者,皆轉紅;該次改動後未再跑容器) | `unit-ensureChromium`、`test/tools/linuxDepsProbe.mjs`(一次性) |
| 執行期登入守門 | R-PW-LOGON | 完成 | `unit-logonGuard`、`api-realChromeGuard`(子行程開啟) |
| 測試接縫(替換,非疊放) | R-PW-SEAM | 完成 | `unit-setBrowserTypeForTest`、`api-pwDrift` |
| 啟動後鉤子 `onBrowserCreated`(可疊放;兩入口×真／替身 4 條路徑單一包裝 `withHooks`;與 `setBrowserTypeForTest` 正交;失敗先關閉再 `E_LAUNCH_HOOK`;`onTrace` 增 `browser-hook`／`browser-hook-failed`) | R-PW-HOOK 01～10 | 完成(真 headless shell 驗證;變異 H01～H18 皆轉紅;**使用端尚未改用**,由主控另派) | `unit-onBrowserCreated`、`api-onBrowserCreated` |
| 安裝預算(`INSTALL_BUDGET_MS`＝15 分鐘為 `autoInstall`／`ensureChromium` 之實際預設上限;`opt.installTimeout`;各安裝子行程共用;並行之等候計入;`LAUNCH_HOOK_TIMEOUT_MS`＝1150000) | R-PW-BUDGET 01～07 | 完成(假時鐘驗恰於預算逾時;真安裝子行程以「持有中之鎖」驗上限、不下載;變異 B01～B14 與備援 B01b、B13 皆轉紅) | `unit-installBudget`、`api-installBudget` |
| 子行程隱藏視窗 | R-PW-HIDE | 完成(3 處) | `unit-pkg` |
| 不依 wsemi | R-PW-NOWSEMI | 完成 | `unit-pkg` |
| 真瀏覽器守門驗證 | R-PW-REAL | 完成(見下表) | `api-realChromeGuard`(常駐)、`test/tools/guardProbe.mjs`(一次性) |
| 全庫:只經 w-playwright | R-PW-ONLY | **未做**(遷移輪 M1～M6) | 盤點指令見帳本 |
| 全庫:使用端接線測試 | R-PW-WIRING | **未做**(遷移輪) | — |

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
- 啟動時安裝 Linux 系統相依:跨執行緒(`worker_threads`)、跨行程不協調,同時或先後需要安裝時互相干擾:後到者之 `apt-get update` 可使先到者之安裝失敗,可能全部失敗;多個執行緒或行程並行前,先執行一次 `ensureChromium({ installDeps: true })` 並等其完成(README 已載明).一般使用者經 sudo 安裝而逾時者,`apt-get` 可能仍在背景完成,其未結束前再次安裝會互相干擾,須等其結束再試;root 安裝者於 `dpkg` 階段逾時,須先 `dpkg --configure -a` 才能再安裝(本套件不代為執行).Playwright 自身之相依檢查於 1.66.0 起移除,1.63.0～1.65.2(1.60.0～1.62.0 之 x64 亦同)亦不作用,1.62.0(含)以前之 Linux arm64 有效(已抽 1.60.0、1.61.1、1.62.0;見帳本 R-PW-TABLE 變更紀錄),故判定不依賴之.arm64 與其他發行版未驗.
- 啟動語系:結果隨主機系統語系而變(同 Chromium 156 時代);需跨機器一致者由呼叫端明確給 `lang`／`args`.`api-lang` 之字型案僅在 Windows 且主機語系為 zh-TW 時執行(其餘略過並寫明),「預設 ≠ 關閉」之案於主機語系為 en-US 時略過.真 Chrome／Edge／完整 Chromium 之語系行為未實測.
- 殘餘(不在保證內):登入守門跨行程之並行啟動不協調;持久設定檔之 `chrome://flags`;企業原則;已驗瀏覽器版本不程式化(以 `api-realChromeGuard` 之輸出為紀錄).
- 安裝上限(15 分鐘,第 636 項起)之取值依下載檔之大小估算(推導見 README);並行之後到者之有效上限為「Playwright 安裝目錄鎖之等候上限約 7.8 分鐘(實測 470 秒)與預算之較小者」:先到者慢線下載逾此時後到者以 `E_INSTALL` 失敗,不自動重試(使用端可重跑;對 ELOCKED 於預算內自動重試為可選改進,待裁示).
- 使用端改用鉤子(以 `wpw.onBrowserCreated(...)` 取代各自包 `launch`)、使用端 `before` 掛 `LAUNCH_HOOK_TIMEOUT_MS`:由主控於本項發布後另派.
