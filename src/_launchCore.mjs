import pwDefaults from './pwDefaults.mjs'
import {
    chromium,
    pwState,
    getEnvLikePw,
    isInspectorValue,
    pwdebugAtLoad,
    getPwDebugMode,
    isTableMatch
} from './_pw.mjs'
import { callTrace, callFunLog, makeErr, isOwnErr, isO1 } from './_check.mjs'
import { parseLaunchOpt, mergeParsed, browserKindOf } from './getChromiumLaunchOptions.mjs'
import { toAbsPath, absLaunchPaths } from './_absPath.mjs'
import { runInstall, budgetLeft } from './_install.mjs'
import { INSTALL_BUDGET_MS } from './installBudget.mjs'
import { checkLogonGuard, isLogonGuardOn } from './_logonGuard.mjs'


//_launchCore, 兩個啟動入口之共同流程(內部; 原則4兩入口同一順序):
//①快照opt(相對路徑於此時轉為絕對) → ②環境檢查(E_ENV) → ③版本檢查(E_PW_VERSION) → ④登入守門(E_LOGON_GUARD) → ⑤合併 → ⑥呼叫BrowserType(或測試替身) → ⑦缺檔時依autoInstall安裝一次再啟動一次(整體有時限) → ⑧對最終回傳之瀏覽器依序套onBrowserCreated之鉤子
//⑥之前另做最後檢查(同步): 環境再檢、預設enable之環境變數變動即重新合併; 真BrowserType之每次呼叫(含安裝後重試、替身之next()、next(o))皆先重讀登入守門
//有替身時略過④(替身不一定真啟動), 由next()、next(o)真啟動前之重讀判定, 各只讀一次; 替身與其next()、next(o)皆不安裝(⑦)


//overrides, setBrowserTypeForTest設定之替身堆疊(生效者為堆疊頂; 空者依denies, 兩者皆空才用playwright-core之chromium)
let overrides = []

//denies, denyBrowserForTest裝上之拒絕層(項為{ n }, n為該層生效期間已拒絕之次數); 恆在全部替身之下, 沒有替身時才生效
let denies = []

//hooks, onBrowserCreated註冊之鉤子(依註冊順序; 項為{ hook })
let hooks = []

//reMissing, 受管瀏覽器缺執行檔(playwright-core之executablePathOrDie)
let reMissing = /Executable doesn't exist at/

//reDeps, Linux缺系統相依: Playwright自身之訊息(1.66.0起對Chromium系不再產生, 留供日後版本恢復該檢查)
let reDeps = /Host system is missing dependencies|Missing system dependencies/

//reLibErr, Linux缺系統相依: 動態載入器(glibc)找不到動態函式庫而寫於標準錯誤之訊息, [pid=N][err]為Playwright紀錄瀏覽器標準錯誤之前綴;
//只收「找不到檔案」: 同以"error while loading shared libraries"開頭而原因為檔案毀損(file too short、invalid ELF header)等者, 安裝相依無法解決, 不收
let reLibErr = /^\[pid=(\d+)\]\[err\] .*: error while loading shared libraries: [^:]+: cannot open shared object file: No such file or directory/

//reExit127, Playwright記錄瀏覽器行程以離開碼127結束之列
let reExit127 = /^\[pid=(\d+)\] <process did exit: exitCode=127, signal=null>/

//reLogPrefix, Playwright於Call log各列之前綴: 終端機色碼(於終端機下逐列加)、縮排、「- 」或重複列之「N × 」
let reLogPrefix = new RegExp(`^(?:${String.fromCharCode(27)}\\[2m)?\\s*(?:- |\\d+ × )?`)

//reNotDiag, 不是Playwright自己之診斷之列: 完整命令列(內有呼叫端之args)、瀏覽器之標準輸出與標準錯誤
let reNotDiag = /^(?:<launching> |\[pid=\d+\]\[(?:out|err)\] )/


/**
 * 取得、加入、移除替身(內部, setBrowserTypeForTest用); 替身項為{ launch, launchPersistentContext, self }, 沒有替身而有拒絕層時為一律拒絕者
 */
function getOverride() {
    return overrides.length > 0 ? overrides[overrides.length - 1] : getDenial()
}
function pushOverride(entry) {
    overrides.push(entry)
}
function removeOverride(entry) {
    let i = overrides.lastIndexOf(entry)
    if (i >= 0) {
        overrides.splice(i, 1)
    }
}


/**
 * 取得(無者為null)、加入、移除拒絕層(內部, denyBrowserForTest用)
 *
 * 取得者為替身項之形式: 走與替身相同之流程, 故不讀登入守門、不安裝; 被呼叫時當下各層之次數皆加1, 並以E_BROWSER_DENIED失敗
 */
function getDenial() {
    let ds = denies
    if (ds.length === 0) {
        return null
    }
    let deny = async () => {
        for (let d of ds) {
            d.n++
        }
        throw makeErr('E_BROWSER_DENIED', 'browser launch is denied by denyBrowserForTest')
    }
    return { launch: deny, launchPersistentContext: deny, self: null }
}
function pushDenial(entry) {
    denies = [...denies, entry]
}
function removeDenial(entry) {
    denies = denies.filter((v) => v !== entry)
}


/**
 * 取得、加入、移除啟動後鉤子(內部, onBrowserCreated用); 鉤子項為{ hook }; getHooks回傳快照(陣列複本; 啟動於呼叫當下取得, 之後之註冊與還原不影響進行中之啟動)
 */
function getHooks() {
    return hooks.slice()
}
function pushHook(entry) {
    hooks.push(entry)
}
function removeHook(entry) {
    let i = hooks.lastIndexOf(entry)
    if (i >= 0) {
        hooks.splice(i, 1)
    }
}


/**
 * 關閉瀏覽器(Browser或BrowserContext), 任何錯誤(含無close、存取拋錯)皆吞掉; 永不reject
 */
async function closeQuietly(target) {
    try {
        if (target && typeof target.close === 'function') {
            await target.close()
        }
    }
    catch (err) {}
}


/**
 * 啟動並對最終回傳之瀏覽器依序套鉤子(onBrowserCreated)
 *
 * 只對run()最終成功回傳者套用一次: 安裝後重啟時失敗之嘗試不產生瀏覽器、不呼叫鉤子; 替身(setBrowserTypeForTest)之回傳亦套(與替換正交);
 * 鉤子依快照之順序串行await; 任一鉤子拋錯或reject即先關閉該瀏覽器(其錯誤吞掉)、後續鉤子不執行, 再以固定詞彙E_LAUNCH_HOOK reject(原錯誤只交funLog('hook-error'));
 * 已執行之鉤子不回滾(鉤子自負冪等); 鉤子之回傳值忽略; 無鉤子時直接回傳run()之結果
 *
 * @param {Function} run 輸入啟動函數(無參數, 回傳Promise, 解析為瀏覽器); 於本函數起始同步呼叫(其內之最後檢查至呼叫BrowserType之同步性不變)
 * @param {Array} hs 輸入鉤子快照(getHooks之結果)
 * @param {Object} st 輸入狀態物件(onTrace、funLog)
 * @param {String} fn 輸入入口函數名
 * @param {String} kind 輸入種類('browser'為Browser、'persistent'為持久之BrowserContext)
 * @returns {Promise} 回傳Promise, resolve回傳run()之結果, reject回傳run()之錯誤或帶code E_LAUNCH_HOOK之Error
 */
async function withHooks(run, hs, st, fn, kind) {
    let target = await run()
    if (hs.length === 0) {
        return target
    }
    let info = Object.freeze({ fn, kind })
    for (let i = 0; i < hs.length; i++) {
        let h = hs[i].hook
        try {
            await h(target, info)
        }
        catch (err) {
            if (st.onTrace) {
                callTrace(st.onTrace, { type: 'browser-hook-failed', fn, index: i, code: 'E_LAUNCH_HOOK' })
            }
            callFunLog(st.funLog, 'hook-error', Object.freeze({ fn, index: i, code: 'E_LAUNCH_HOOK' }), err)
            await closeQuietly(target)
            throw makeErr('E_LAUNCH_HOOK', 'browser launch hook failed')
        }
        if (st.onTrace) {
            callTrace(st.onTrace, { type: 'browser-hook', fn, index: i })
        }
    }
    return target
}


/**
 * 環境檢查: 會使守門失效之環境回其名, 否則回''
 * PWDEBUG(inspector模式另起未合併之Inspector瀏覽器並強制有頭): 本模組載入時之值、呼叫時之值、Playwright實際採用之debugMode任一為inspector即擋
 * SELENIUM_REMOTE_URL(改走不經ignoreDefaultArgs之Selenium路徑): 呼叫時有值即擋
 */
function checkEnv(env = process.env) {
    if (isInspectorValue(pwdebugAtLoad) || isInspectorValue(getEnvLikePw('PWDEBUG', env)) || getPwDebugMode() === 'inspector') {
        return 'PWDEBUG'
    }
    let s = env.SELENIUM_REMOTE_URL
    if (s !== undefined && s !== null && String(s) !== '') {
        return 'SELENIUM_REMOTE_URL'
    }
    return ''
}


/**
 * 是否為Playwright受管之瀏覽器(可自動安裝): 未給executablePath, 且通道未給或為chromium、chrome-for-testing
 */
function isManaged(o) {
    return !o.executablePath && (!o.channel || o.channel === 'chromium' || o.channel === 'chrome-for-testing')
}


/**
 * 受管瀏覽器之安裝種類: 無頭且未給通道為headless shell, 其餘為完整chromium
 */
function managedKind(o) {
    return (o.headless !== false && !o.channel) ? 'headless-shell' : 'chromium'
}


/**
 * 錯誤訊息(取不到回'')
 */
function errMsg(err) {
    try {
        return String(err && err.message)
    }
    catch (e) {
        return ''
    }
}


/**
 * 啟動失敗之原因是否為Linux缺系統相依(由Playwright之錯誤訊息判定; 平台與是否受管由呼叫者判斷)
 *
 * 各列去掉Call log之前綴後, 依列首之格式分辨來源:
 * Playwright自己之診斷(reDeps)只於非命令列、非瀏覽器輸出之列判定(兩者之內容來自呼叫端或網頁、瀏覽器, 可含同字樣);
 * 缺動態函式庫者須兩者皆成立: 標準錯誤有reLibErr之訊息, 且同一行程之離開碼為127(動態載入器失敗時之離開碼, 此時瀏覽器尚未開始執行)
 */
function isMissingDeps(msg) {
    let lines = msg.split('\n').map((v) => v.replace(reLogPrefix, ''))
    //先收集離開碼為127之行程, 再逐列比對: 耗時隨列數線性(瀏覽器之輸出可有大量列)
    let pids = new Set()
    for (let v of lines) {
        let m = v.match(reExit127)
        if (m !== null) {
            pids.add(m[1])
        }
    }
    return lines.some((v) => {
        if (!reNotDiag.test(v)) {
            return reDeps.test(v)
        }
        let m = v.match(reLibErr)
        return m !== null && pids.has(m[1])
    })
}


/**
 * 將Playwright之啟動錯誤轉為本套件之固定詞彙錯誤; 原錯誤只交funLog
 */
function toLaunchErr(err, st) {
    let name = ''
    try {
        name = String(err && err.name)
    }
    catch (e) {}
    let code = name === 'TimeoutError' ? 'E_LAUNCH_TIMEOUT' : 'E_LAUNCH'
    callFunLog(st.funLog, 'launch-error', Object.freeze({ fn: st.fn, code }), err)
    return code === 'E_LAUNCH_TIMEOUT' ? makeErr(code, 'browser launch timed out') : makeErr(code, 'browser launch failed')
}


/**
 * 啟動並於缺檔時依autoInstall安裝一次再啟動一次; Linux缺系統相依且installDeps時安裝相依一次再啟動一次
 *
 * 安裝之整體上限: st.installTimeout毫秒(未給為INSTALL_BUDGET_MS; 0表不限), 受管瀏覽器與系統相依兩次安裝共用(自第一次安裝開始起算),
 * 每次安裝以其剩餘毫秒交runInstall(逾時即結束安裝子行程樹並reject E_INSTALL; 受管瀏覽器裝完而執行檔不在者由runInstall再裝一次, 仍不在即E_INSTALL); 系統相依之安裝共用一次進行中者(見runInstall), 完成後各自再啟動一次; 多行程並行時後到者等Playwright安裝目錄鎖之時間發生於子行程內, 亦在此上限內
 *
 * @param {Object} o 輸入合併後之選項
 * @param {Object} st 輸入狀態物件(autoInstall、installDeps、installTimeout、onTrace、funLog、fn)
 * @param {Function} launch 輸入啟動函數, 傳入o, 回傳Promise
 * @param {Object} [deps] 內部: 測試注入{ runInstall, platform, now }; noInstall為true時不安裝(替身與其next()、next(o)之真啟動: 缺檔一律E_BROWSER_MISSING, 缺系統相依一律E_LAUNCH, 測試接縫不產生真下載)
 * @returns {Promise} 回傳Promise, resolve回傳launch之結果, reject回傳帶code之Error
 */
async function launchWithInstall(o, st, launch, deps = {}) {
    let ri = deps.runInstall || runInstall
    let platform = deps.platform || process.platform
    let noInstall = deps.noInstall === true
    let now = deps.now || Date.now
    let budget = typeof st.installTimeout === 'number' ? st.installTimeout : INSTALL_BUDGET_MS
    let t0 = null
    let installedBrowser = false
    let installedDeps = false
    while (true) {
        try {
            return await launch(o)
        }
        catch (err) {
            //本套件已正規化之錯誤(如next(o)內層之E_ENV、E_LOGON_GUARD)原樣往外, 不再包裝
            if (isOwnErr(err)) {
                throw err
            }
            let msg = errMsg(err)
            if (isManaged(o) && reMissing.test(msg)) {
                if (!st.autoInstall || noInstall) {
                    callFunLog(st.funLog, 'launch-error', Object.freeze({ fn: st.fn, code: 'E_BROWSER_MISSING' }), err)
                    let k = managedKind(o)
                    //noInstall之路徑給autoInstall亦不安裝, 故只建議先安裝
                    throw makeErr('E_BROWSER_MISSING', `managed browser (${k}) is not installed: call ensureChromium({ kind: '${k}' }) ${noInstall ? 'first' : 'or set opt.autoInstall to true'}`)
                }
                if (!installedBrowser) {
                    installedBrowser = true
                    if (t0 === null) {
                        t0 = now()
                    }
                    await ri(managedKind(o), st, budgetLeft(budget, t0, now))
                    continue
                }
            }
            if (!noInstall && isManaged(o) && platform === 'linux' && st.installDeps && !installedDeps && isMissingDeps(msg)) {
                installedDeps = true
                if (t0 === null) {
                    t0 = now()
                }
                await ri('deps', st, budgetLeft(budget, t0, now))
                continue
            }
            throw toLaunchErr(err, st)
        }
    }
}


/**
 * 讀登入守門, 拒絕時發'logon-reject'並拋E_LOGON_GUARD(前置檢查與真啟動前之重讀共用)
 */
async function guardLogon(st, kind) {
    try {
        await checkLogonGuard(kind)
    }
    catch (err) {
        if (st.onTrace) {
            callTrace(st.onTrace, { type: 'logon-reject', fn: st.fn, kind })
        }
        throw err
    }
}


/**
 * 前置檢查(②~④)並合併(⑤), 回傳{ st, merged, info }; 拒絕時拋帶code之Error
 *
 * viaFake為是否經替身(有替身之外層, 或其next(o)之內層): 是則略過④, 因替身不一定真啟動, 亦可以next(o)改啟動他種; 其真啟動前由callReal依實際之種類判定
 *
 * 事件之時點: ②③之拒絕(env-reject、version-reject)於啟動函數返回Promise之前同步發出; 其後恆先讓出一次執行(不論有無替身), 故logon-reject、launch-options皆於返回之後才發出
 */
async function prepare(fn, opt, viaFake) {

    //①快照, 相對路徑以呼叫當下之工作目錄定案(先於任何等待)
    let st = parseLaunchOpt(opt, fn)
    st.executablePath = toAbsPath(st.executablePath)
    st.rest = absLaunchPaths(st.rest)

    //②環境
    let envBad = checkEnv()
    if (envBad) {
        if (st.onTrace) {
            callTrace(st.onTrace, { type: 'env-reject', fn, env: envBad })
        }
        throw makeErr('E_ENV', `unsupported environment: ${envBad}`)
    }

    //③版本
    if (!isTableMatch()) {
        if (st.onTrace) {
            callTrace(st.onTrace, { type: 'version-reject', fn, coreVersion: pwState.coreVersion, tableVersion: pwDefaults.version })
        }
        throw makeErr('E_PW_VERSION', `playwright-core version ${pwState.coreVersion} does not match the bundled defaults table ${pwDefaults.version}`)
    }

    //④登入守門(種類只依解析後之headless、channel、executablePath)
    let kind = browserKindOf({ headless: st.headless, channel: st.channel, executablePath: st.executablePath })
    await (viaFake ? null : guardLogon(st, kind))

    //⑤合併(內部缺陷時以固定詞彙E_LAUNCH失敗, 原錯誤只交funLog)
    let legacyAtMerge = legacyOf()
    let merged = null
    let info = null
    try {
        let r = mergeParsed(st)
        merged = r.out
        info = r.info
    }
    catch (err) {
        throw toLaunchErr(err, st)
    }

    if (st.onTrace) {
        callTrace(st.onTrace, { type: 'launch-options', fn, nArgs: info.nArgs, nDisable: info.nDisable, nEnable: info.nEnable, tableMatch: true, kind: info.kind, autoInstall: st.autoInstall, installDeps: st.installDeps })
    }

    return { st, merged, info, kind, legacyAtMerge }
}


/**
 * 呼叫時之PLAYWRIGHT_LEGACY_SCREENSHOT真假(Playwright於每次啟動時讀取)
 */
function legacyOf(env = process.env) {
    return !!env[pwDefaults.enableLegacyEnv]
}


/**
 * 實際呼叫BrowserType(真或替身)前之最後檢查, 同步執行, 其後至呼叫之間不再執行任何呼叫端回調(onTrace等):
 * 環境再檢一次(合併後之回調或其他程式改了SELENIUM_REMOTE_URL、PWDEBUG即E_ENV); 預設enable之環境變數若於合併後改變, 依現值重新合併
 */
function finalGate(st, o, legacyAtMerge) {
    let envBad = checkEnv()
    if (envBad) {
        throw makeErr('E_ENV', `unsupported environment: ${envBad}`)
    }
    if (legacyOf() !== legacyAtMerge) {
        return mergeParsed(st).out
    }
    return o
}


//logonChain, 登入守門開啟時, 非headless shell之真啟動於同一執行緒之同一份套件內依序進行(模組層變數, worker_threads之各執行緒、依賴樹內之各份套件各有一份; 讀錯誤次數至瀏覽器啟動完成為一段), 使後一個啟動讀到前一個造成之增量
let logonChain = Promise.resolve()

function withLogonLock(kind, fn) {
    if (!isLogonGuardOn() || kind === 'headless-shell') {
        return fn()
    }
    let run = logonChain.then(fn, fn)
    logonChain = run.then(() => {}, () => {})
    return run
}


/**
 * 呼叫真BrowserType: 每次(含自動安裝後之重試、替身之每次next()、next(o))皆先重讀登入守門, 再做最後檢查, 然後立即呼叫
 */
function callReal(st, kind, legacyAtMerge, invoke) {
    return (o) => withLogonLock(kind, async () => {
        await guardLogon(st, kind)
        let o2 = finalGate(st, o, legacyAtMerge)
        return invoke(o2)
    })
}


/**
 * 深複製選項之一般物件與陣列(替身與真BrowserType各拿各的, 替身改寫其收到之物件〔含巢狀〕不影響next()); 函數與其他物件以參照保留
 *
 * 只取自有可列舉之字串鍵; 鍵名為__proto__者照樣為複本之自有鍵(Object.fromEntries直接定義屬性, 不經設定原型之存取器), 複本之原型一律為Object.prototype
 */
function cloneOpt(v, depth = 0) {
    try {
        if (depth > 20) {
            return v
        }
        if (Array.isArray(v)) {
            return v.map((x) => cloneOpt(x, depth + 1))
        }
        if (isO1(v)) {
            return Object.fromEntries(Object.keys(v).map((k) => [k, cloneOpt(v[k], depth + 1)]))
        }
        return v
    }
    catch (err) {
        return v
    }
}


/**
 * launchChromium之本體
 */
async function runLaunch(opt, fn = 'launchChromium', useOverride = true) {
    //fake、hs: 替身與onBrowserCreated之鉤子快照, 於呼叫當下(與opt之快照同時, 先於prepare之任何await與呼叫端回調)取得, 之後之設定與還原不影響進行中之啟動;
    //只有最外層呼叫套用(next(o)之內層呼叫useOverride為false, 其結果屬外層之一部分, 由外層對最終回傳者套一次)
    let fake = useOverride ? getOverride() : null
    let hs = useOverride ? getHooks() : []
    let { st, merged, kind, legacyAtMerge } = await prepare(fn, opt, fake !== null || !useOverride)
    let real = callReal(st, kind, legacyAtMerge, (o) => chromium.launch(o))
    let go = null
    if (fake) {
        //next: 無參數時以已合併之選項(複本)呼叫真BrowserType; 有參數時對其重走完整流程(檢查與合併)後呼叫真BrowserType
        let base = cloneOpt(merged)
        let next = (o2) => {
            if (o2 === undefined) {
                return launchWithInstall(cloneOpt(base), st, real, { noInstall: true })
            }
            return runLaunch(o2, fn, false)
        }
        //替身與其next()、next(o)皆不自動安裝(測試接縫不產生真下載); 替身以原fake為this呼叫
        go = () => launchWithInstall(cloneOpt(merged), st, (o) => fake.launch.call(fake.self, finalGate(st, o, legacyAtMerge), next), { noInstall: true })
    }
    else {
        go = () => launchWithInstall(merged, st, real, { noInstall: !useOverride })
    }
    return withHooks(go, hs, st, fn, 'browser')
}


/**
 * launchChromiumPersistent之本體; userDataDir須已為絕對路徑或''(由launchChromiumPersistent轉換)
 */
async function runLaunchPersistent(userDataDir, opt, fn = 'launchChromiumPersistent', useOverride = true) {
    let fake = useOverride ? getOverride() : null
    let hs = useOverride ? getHooks() : []
    let { st, merged, kind, legacyAtMerge } = await prepare(fn, opt, fake !== null || !useOverride)
    let real = callReal(st, kind, legacyAtMerge, (o) => chromium.launchPersistentContext(userDataDir, o))
    let go = null
    if (fake) {
        let base = cloneOpt(merged)
        let next = (o2) => {
            if (o2 === undefined) {
                return launchWithInstall(cloneOpt(base), st, real, { noInstall: true })
            }
            return runLaunchPersistent(userDataDir, o2, fn, false)
        }
        go = () => launchWithInstall(cloneOpt(merged), st, (o) => {
            if (typeof fake.launchPersistentContext !== 'function') {
                throw new Error('fake BrowserType has no launchPersistentContext')
            }
            return fake.launchPersistentContext.call(fake.self, userDataDir, finalGate(st, o, legacyAtMerge), next)
        }, { noInstall: true })
    }
    else {
        go = () => launchWithInstall(merged, st, real, { noInstall: !useOverride })
    }
    return withHooks(go, hs, st, fn, 'persistent')
}


export {
    getOverride,
    pushOverride,
    removeOverride,
    pushDenial,
    removeDenial,
    getHooks,
    pushHook,
    removeHook,
    closeQuietly,
    withHooks,
    checkEnv,
    isManaged,
    managedKind,
    isMissingDeps,
    toLaunchErr,
    launchWithInstall,
    prepare,
    finalGate,
    cloneOpt,
    withLogonLock,
    callReal,
    runLaunch,
    runLaunchPersistent
}
