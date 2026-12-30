# 累積經驗:安裝、啟動後鉤子與替身

本檔為 `experience.md` 之分冊(2026-12-30 起,只搬移),總說明與索引見該檔.內文之「本檔」「上節」「下表」等為拆分前之說法,所引之條號與節依索引找到所在之檔.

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

## 一之十一、鍵名 `__proto__`、事件之時點(2026-12-31,Node 26)

1. **`JSON.parse('{"__proto__":…}')` 得到的是自有鍵**,以 `o[k] = v` 寫入 `{}` 則變成改 `o` 之原型,鍵消失而無訊息;複製、篩選外來物件之鍵一律用 `Object.fromEntries` 或寫入 `Object.create(null)`.物件展開與 `Object.fromEntries` 直接定義屬性,不受影響.
2. **事件在啟動函數返回之前或之後發出,取決於之前有沒有 `await`**:略過某一步而連同其 `await` 一起略過時,其後之事件就提早到返回之前;略過者改以 `await null` 保留讓出一次執行,兩條路徑之時點才一致.測試以「呼叫後立即設旗標,事件內讀旗標」驗.
