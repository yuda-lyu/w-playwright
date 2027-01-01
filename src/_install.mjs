import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { cliPath, registryDirectoryAtLoad, getManaged } from './_pw.mjs'
import { isFile } from './_findChrome.mjs'
import { callTrace, callFunLog, makeErr } from './_check.mjs'


//_install, 以本套件所依之playwright-core之CLI安裝受管瀏覽器(內部)
//子行程: process.execPath執行playwright-core/cli.js, windowsHide:true; PLAYWRIGHT_BROWSERS_PATH固定為本模組載入時Playwright之瀏覽器目錄(F22)
//--no-remove: 不移除本機其他Playwright版本所用之瀏覽器(Playwright之install預設會移除未被連結之瀏覽器)


/**
 * 各種類之CLI參數
 */
function getInstallArgs(kind) {
    if (kind === 'headless-shell') {
        return ['install', '--no-remove', '--only-shell', 'chromium']
    }
    if (kind === 'chromium') {
        return ['install', '--no-remove', '--no-shell', 'chromium']
    }
    if (kind === 'deps') {
        return ['install-deps', 'chromium']
    }
    return null
}


//MARKER, Playwright之標記檔名(瀏覽器資料夾內; 解壓完成後才寫入)
let MARKER = 'INSTALLATION_COMPLETE'


/**
 * 受管瀏覽器之執行檔是否存在
 *
 * 瀏覽器資料夾內有標記檔者, Playwright之install即略過下載而以離開碼0結束, 不查執行檔; 故安裝結束後須另行核對.
 * 取不到路徑者(Playwright不提供該平台之版本)無從核對, 視為存在, 由其後之啟動回報
 *
 * @param {Object} managed 輸入受管瀏覽器之位置{ fp, root, name }(見_pw.mjs之getManaged)
 * @returns {Boolean} 回傳是否存在
 */
function isManagedInstalled({ fp }) {
    return fp === '' || isFile(fp)
}


/**
 * 標記檔之路徑: 由執行檔路徑往上推得瀏覽器資料夾, 該夾須直接位於瀏覽器目錄之下且名稱為該種類與修訂號, 不符者回''
 *
 * @param {Object} managed 輸入受管瀏覽器之位置{ fp, root, name }
 * @returns {String} 回傳絕對路徑或''
 */
function getMarkerPath({ fp, root, name }) {
    if (!path.isAbsolute(root)) {
        return ''
    }
    let segs = path.relative(root, fp).split(path.sep)
    return segs.length > 1 && segs[0] === name ? path.join(root, name, MARKER) : ''
}


/**
 * 標記檔之身分(修改時間與大小), 用以分辨是否為同一份; 不存在、讀不到或為資料夾者拋錯
 *
 * 不取狀態變更時間(改名即變)、建立時間(Windows於同名檔刪除後立即重建者沿用原值)、檔案編號(未驗證各種檔案系統於改名後皆不變; 若有會變者, 標記檔即永遠刪不掉)
 */
function getMarkerId(fp) {
    let s = fs.lstatSync(fp, { bigint: true })
    if (s.isDirectory()) {
        //資料夾可改名而刪不掉, 亦無法放回, 故不取走
        throw Object.assign(new Error('the marker is a directory'), { code: 'EISDIR' })
    }
    return `${s.mtimeNs}:${s.size}`
}


/**
 * 安裝以離開碼0結束而執行檔不在時, 刪除標記檔(只刪此一檔), 使再執行一次之安裝重新下載
 *
 * 不用CLI之--force: 它不看標記檔, 多個行程同時遇到此情形時, 後到者會刪除並重新下載先到者剛裝好(可能使用中)之瀏覽器, 並連帶重新下載ffmpeg等; 刪標記檔者則由Playwright之安裝目錄鎖協調, 後到者見標記檔已寫回即略過.
 * 查執行檔與刪除之間, 他行程仍可能裝好並寫回標記檔, 故不直接刪除: 先記標記檔之身分再查執行檔, 不在者以改名取走標記檔, 再查一次執行檔並對取走者核對身分;
 * 執行檔已在或身分不同(查之後才寫回者)者放回(該處已有新檔者不覆寫), 其餘才刪除. 取走之檔仍在瀏覽器資料夾內, 本行程於途中被結束而留下者, 隨下一次下載時Playwright清空該資料夾而消失
 *
 * @param {String} kind 輸入種類
 * @param {Object} managed 輸入受管瀏覽器之位置{ fp, root, name }
 * @param {Function} funLog 輸入診斷出口函數, 標記檔讀不到身分、取不走、放不回或刪不掉時以'install-error'交出原錯誤(exitCode為0); 他行程先完成所致者(ENOENT、EEXIST)不交
 * @returns {String} 回傳'installed'(執行檔已在)、'invalid'(路徑不符, 未刪)、'retry'(標記檔已刪、原本就不在、讀不到身分、取不走、刪不掉、已放回或放不回, 可再執行一次安裝)
 */
function clearMarker(kind, managed, funLog) {
    let marker = getMarkerPath(managed)

    //attempt, 執行檔案操作, 失敗者留下原錯誤而回null, 不拋錯
    let errs = []
    let attempt = (f) => {
        try {
            return f()
        }
        catch (err) {
            errs.push(err)
            return null
        }
    }

    let id = attempt(() => getMarkerId(marker))
    if (isManagedInstalled(managed)) {
        return 'installed'
    }
    if (marker === '') {
        return 'invalid'
    }

    let taken = `${marker}.${process.pid}-${process.hrtime.bigint()}`
    let isTaken = id !== null && attempt(() => fs.renameSync(marker, taken)) !== null
    let installed = isManagedInstalled(managed)
    if (isTaken) {
        if (installed || attempt(() => getMarkerId(taken)) !== id) {
            attempt(() => fs.copyFileSync(taken, marker, fs.constants.COPYFILE_EXCL))
        }
        //重試: 他程式(如防毒軟體)短暫開著者
        attempt(() => fs.rmSync(taken, { force: true, maxRetries: 5, retryDelay: 20 }))
    }

    //已不在(ENOENT)、放回時已有新檔(EEXIST)者為他行程先完成, 不提示
    for (let err of errs) {
        if (err.code !== 'ENOENT' && err.code !== 'EEXIST') {
            callFunLog(funLog, 'install-error', Object.freeze({ kind, exitCode: 0 }), err)
        }
    }
    return installed ? 'installed' : 'retry'
}


/**
 * 子行程之環境: 繼承行程環境, PLAYWRIGHT_BROWSERS_PATH固定為載入時之瀏覽器目錄;
 * 安裝系統相依者另固定LC_ALL為C: sudo、su之訊息隨語系翻譯, 固定為英文才能由輸出判定是否為缺權限(見rePerm)
 */
function getInstallEnv(kind, env = process.env, dir = registryDirectoryAtLoad) {
    let e = { ...env }
    if (dir) {
        e.PLAYWRIGHT_BROWSERS_PATH = dir
    }
    if (kind === 'deps') {
        e.LC_ALL = 'C'
    }
    return e
}


//KILL_WAIT_MAX, 等待結束子行程樹之上限毫秒
let KILL_WAIT_MAX = 10000

//HEAD_MAX, 為判定系統相依安裝失敗之原因而保留之子行程輸出前段字元數(標準輸出與標準錯誤各自; 無法取得root權限者於任何安裝輸出之前即失敗, 故只看前段)
let HEAD_MAX = 4096

//TAIL_MAX, 為判定受管瀏覽器安裝失敗之原因而保留之子行程輸出尾段字元數(標準輸出與標準錯誤各自; 失敗之原因印於下載進度之後, 故只看尾段)
let TAIL_MAX = 4096

//rePerm, 安裝系統相依時無法取得root權限之訊息(Playwright於非root時有sudo用sudo, 否則用su; 以Debian 12容器內之實際輸出為準, 末三項為sudo-rs, 各版訊息不同, 取自Debian 13、Debian sid與Ubuntu 26.04之套件; 子行程之語系固定為C, 見getInstallEnv);
//另依原始碼收入而未於容器實測者: sudo 1.8之no tty present、BusyBox之su之incorrect password與must be suid. 只認得所列之原文;
//sudo已可免密碼使用而因其設定無法執行者(must have a tty、setuid等)不收: 其原因不是缺權限, 由輸出說明;
//以^起之兩項為整列訊息(該列以Sorry或使用者名稱開頭), 行中出現者為他程式之轉述, 不收
let rePerm = /\bsu: (?:Authentication failure|Permission denied|incorrect password|must be suid to work properly)|spawn su ENOENT|sudo: (?:a (?:password|terminal) is required|no tty present and no askpass program specified)|^Sorry, user .+ is not allowed to execute |^\S+ is not in the sudoers file|Maximum \d+ incorrect authentication attempts|A terminal is required to authenticate|I'm afraid I can't do that/m

//reDownload, 受管瀏覽器下載失敗之訊息(Playwright 1.66.1): Node之網路錯誤碼、下載行程之「Download failed: 」、CLI之「Failed to download 」
let reDownload = /\b(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT)\b|Download failed: |Failed to download /

//reFsErr, Node之檔案系統錯誤(「代碼: 說明, 系統呼叫」, 如磁碟已滿、無寫入權限): 解壓、寫檔失敗時CLI亦印「Failed to download 」, 其原因不是下載; 網路錯誤無此格式
let reFsErr = /\bE[A-Z0-9]+: [^\n]+, [a-z]+/

//reDownloadItem, Playwright每次開始下載一個項目(重試亦然)印於標準輸出之列「Downloading <標題> (playwright <名稱> v<修訂號>) from <網址>」; 只取名稱與修訂號, 不取網址(下載來源可由環境變數自訂).
//環境變數npm_config_loglevel為silent、error、warn時Playwright不印此列
let reDownloadItem = /^Downloading .* \(playwright ([a-z0-9-]+) v(\d+)\)/

//MSG_MISSING, 安裝以離開碼0結束而執行檔不在之錯誤訊息
let MSG_MISSING = 'browser installation finished but the browser executable is missing (the INSTALLATION_COMPLETE marker exists)'

//depsJob, 進行中之系統相依安裝(null表無; 模組層變數, worker_threads之各執行緒、依賴樹內之各份套件各有一份); 兩個apt-get會互相破壞(後到者之apt-get update可使先到者之安裝失敗), 故同一執行緒之同一份套件內共用一次
let depsJob = null


/**
 * 整體預算之剩餘毫秒(同一預算分次花用時用: 如先安裝瀏覽器、再安裝系統相依, 兩者共用一個上限)
 *
 * @param {Number} total 輸入整體預算毫秒, 0(或以下)表不限(回0, 即runInstall之不限)
 * @param {Number} t0 輸入預算起算之時刻(毫秒)
 * @param {Function} [now=Date.now] 輸入取現在時刻之函數(內部: 測試注入)
 * @returns {Number} 回傳剩餘毫秒(至少1, 使已耗盡者於下一個計時即逾時, 不變成「不限」; 至多total, 牆鐘倒退時不超過整體預算); 不限時回0
 */
function budgetLeft(total, t0, now = Date.now) {
    if (!(total > 0)) {
        return 0
    }
    return Math.min(total, Math.max(1, total - (now() - t0)))
}


/**
 * 結束子行程樹並等待其完成(Windows以taskkill /T /F並等其結束; 其餘以行程群組SIGKILL, 子行程以detached起而為群組之首); 永不reject
 *
 * @param {Object} cp 輸入子行程, 取其pid與kill
 * @param {String} platform 輸入平台
 * @param {Function} sp 輸入起子行程之函數
 * @param {Function} kill 輸入送訊號之函數(pid, 訊號名)
 * @param {Number} [limit] 輸入等待taskkill之上限毫秒(0表不限), 到期即終止該taskkill: 結束瀏覽器者用, 逾期後其識別碼可能已配給他人; 未給(結束安裝子行程者)則於KILL_WAIT_MAX後不再等它而任其完成
 * @returns {Promise} 回傳Promise, resolve回傳結束之指令是否成功(布林)
 */
function killTree(cp, platform, sp, kill, limit) {
    return new Promise((resolve) => {
        let ended = false
        let t = null
        let end = (ok) => {
            if (ended) {
                return
            }
            ended = true
            clearTimeout(t)
            resolve(ok)
        }
        let k = null
        let ms = limit === undefined ? KILL_WAIT_MAX : limit
        if (ms > 0) {
            t = setTimeout(() => {
                //taskkill自己亦未結束: 不再等它, 使呼叫端行程可以結束
                if (limit !== undefined) {
                    k.kill()
                }
                abandon(k)
                end(false)
            }, ms)
        }
        try {
            if (!cp || !cp.pid) {
                end(false)
                return
            }
            if (platform === 'win32') {
                let tk = process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32', 'taskkill.exe') : 'taskkill'
                k = sp(tk, ['/pid', String(cp.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
                if (k && typeof k.on === 'function') {
                    k.on('error', () => end(false))
                    k.on('close', (code) => end(code === 0))
                }
                else {
                    end(false)
                }
            }
            else {
                try {
                    kill(-cp.pid, 'SIGKILL')
                }
                catch (err) {
                    cp.kill('SIGKILL')
                }
                end(true)
            }
        }
        catch (err) {
            end(false)
        }
    })
}


/**
 * 不再理會子行程: 關閉其輸出管線並unref, 使呼叫端行程可以結束
 *
 * 一般使用者經sudo安裝系統相依者, apt-get以root執行, 目前使用者無權限結束它; 它仍持有輸出管線, 不關閉則呼叫端行程須等它裝完才能結束
 */
function abandon(cp) {
    if (!cp) {
        return
    }
    for (let s of [cp.stdout, cp.stderr]) {
        if (s && typeof s.destroy === 'function') {
            s.destroy()
        }
    }
    if (typeof cp.unref === 'function') {
        cp.unref()
    }
}


/**
 * 安裝子行程未以離開碼0結束之錯誤訊息(固定詞彙加離開碼或訊號, 不回顯輸出)
 *
 * 受管瀏覽器: 輸出確為下載失敗者, 訊息載明; 其餘原因(寫檔失敗、安裝目錄鎖之等候等)不推測;
 * 系統相依: 以apt-get安裝, 須為root或可免密碼使用sudo(安裝子行程無終端機, sudo、su皆無從詢問密碼): 輸出確為無法取得root權限者, 訊息載明此條件;
 * 其餘原因(網路、apt-get或dpkg之鎖等)不推測, 訊息指向funLog之'install-output'
 *
 * @param {String} kind 輸入種類('headless-shell'、'chromium'、'deps')
 * @param {Number} exitCode 輸入離開碼
 * @param {Array} [texts=[]] 輸入子行程輸出之字串陣列(標準輸出、標準錯誤; 系統相依為前段, 受管瀏覽器為尾段)
 * @param {String|null} [signal=null] 輸入結束子行程之訊號名, 非由訊號結束者為null
 * @returns {String} 回傳錯誤訊息
 */
function getExitMsg(kind, exitCode, texts = [], signal = null) {
    let isDeps = kind === 'deps'
    let head = isDeps ? 'system dependencies installation' : 'browser installation'
    if (signal) {
        return `${head} was terminated by signal ${signal}`
    }
    let msg = `${head} failed with exit code ${exitCode}`
    if (isDeps) {
        return `${msg}: ${texts.some((v) => rePerm.test(v)) ? 'root or passwordless sudo is required' : 'see funLog \'install-output\' for the cause'}`
    }
    let isDownload = texts.some((v) => reDownload.test(v)) && !texts.some((v) => reFsErr.test(v))
    return isDownload ? `${msg}: download failed (network or download source)` : msg
}


/**
 * 建立一件安裝工作(一個安裝子行程, 由start起)
 *
 * waiters為等候者, 各為{ st, finish(msg, exitCode) }(msg為null表成功); 子行程之輸出交每一等候者之funLog, 其內每開始下載一個項目另發'install-download'予每一等候者之onTrace, 結束時逐一通知仍在等候者
 *
 * @param {String} kind 輸入種類('headless-shell'、'chromium'、'deps')
 * @param {Object} deps 內部: 測試注入, 同runInstall
 * @returns {Object} 回傳{ waiters, start, stop }; start起子行程, stop結束子行程樹(回傳Promise, 永不reject; 其後不再通知等候者)
 */
function createJob(kind, deps) {
    let sp = deps.spawn || spawn
    let platform = deps.platform || process.platform
    let kill = deps.kill || ((pid, sig) => process.kill(pid, sig))
    let execPath = deps.execPath || process.execPath
    let cli = deps.cliPath || cliPath
    let env = deps.env || getInstallEnv(kind)
    let args = getInstallArgs(kind)
    let getM = deps.getManaged || getManaged

    let cp = null
    let ended = false
    let waiters = new Set()
    let job = { waiters, start: null, stop: null }

    //close, 標為結束並解除共用(先於通知等候者, 其後之新呼叫即另起新工作), 回傳是否為首次
    let close = () => {
        if (ended) {
            return false
        }
        ended = true
        if (depsJob === job) {
            depsJob = null
        }
        return true
    }

    let end = (msg, exitCode) => {
        if (close()) {
            for (let w of [...waiters]) {
                w.finish(msg, exitCode)
            }
        }
    }

    let endByStartFail = (err) => {
        if (ended) {
            return
        }
        for (let w of [...waiters]) {
            callFunLog(w.st.funLog, 'install-error', Object.freeze({ kind, exitCode: -1 }), err)
        }
        end(kind === 'deps' ? 'system dependencies installation failed to start' : 'browser installation failed to start', -1)
    }

    job.start = () => {
        try {
            //先查安裝程式檔: 不存在者由node以離開碼1結束, 與安裝失敗分不出
            fs.accessSync(cli, fs.constants.R_OK)
            //非Windows以detached起, 使其為行程群組之首, 逾時可結束整個群組(install-deps等再起之子行程)
            cp = sp(execPath, [cli, ...args], { windowsHide: true, env, stdio: ['ignore', 'pipe', 'pipe'], detached: platform !== 'win32' })
        }
        catch (err) {
            endByStartFail(err)
            return
        }

        //texts, 標準輸出與標準錯誤之前段(系統相依)或尾段(受管瀏覽器), 各自累積(兩者交錯到達, 合併會切斷訊息)
        let texts = ['', '']
        let cut = (v) => kind === 'deps' ? v.slice(0, HEAD_MAX) : v.slice(-TAIL_MAX)

        //traceDownload, 逐列認出開始下載之項目並發事件; line為標準輸出尚未換行之末列(輸出可於任一處分段到達; 只須看列首, 故只留前段)
        let line = ''
        let traceDownload = (t) => {
            let lines = (line + t).split('\n')
            line = lines.pop().slice(0, HEAD_MAX)
            for (let v of lines) {
                let m = v.match(reDownloadItem)
                if (m === null) {
                    continue
                }
                for (let w of [...waiters]) {
                    if (w.st.onTrace) {
                        callTrace(w.st.onTrace, { type: 'install-download', kind, name: m[1], revision: m[2] })
                    }
                }
            }
        }

        let streams = [cp.stdout, cp.stderr]
        streams.forEach((s, i) => {
            if (!s || typeof s.on !== 'function') {
                return
            }
            s.on('data', (d) => {
                let t = String(d)
                texts[i] = cut(texts[i] + t)
                for (let w of [...waiters]) {
                    callFunLog(w.st.funLog, 'install-output', Object.freeze({ kind }), t)
                }
                if (i === 0) {
                    traceDownload(t)
                }
            })
        })
        cp.on('error', endByStartFail)
        cp.on('close', (code, signal) => {
            if (code !== 0) {
                let c = typeof code === 'number' ? code : -1
                end(getExitMsg(kind, c, texts, signal), c)
            }
            else if (kind !== 'deps' && !isManagedInstalled(getM(kind))) {
                end(MSG_MISSING, 0)
            }
            else {
                end(null, 0)
            }
        })
    }

    job.stop = async () => {
        close()
        await killTree(cp, platform, sp, kill)
        abandon(cp)
    }

    return job
}


/**
 * 執行一個安裝子行程(或加入進行中之系統相依安裝, 見depsJob)並等其結束
 *
 * 時限自呼叫時起算, 含觀察回調所花之時間; 逾時而無其他等候者時, 於結束子行程樹之後才完成;
 * 時限到期與子行程結束以先處理到者為準: 先處理到結束者依其結果(即使回調已用完時限), 先處理到時限者為逾時(回調同步占住執行緒時, 子行程可能已於其間完成)
 *
 * @returns {Promise} 回傳Promise, resolve回傳錯誤訊息(成功為null), 永不reject
 */
function runOnce(kind, st, timeout, deps) {
    let isJoin = kind === 'deps' && depsJob !== null
    let job = isJoin ? depsJob : createJob(kind, deps)
    if (kind === 'deps') {
        depsJob = job
    }

    return new Promise((resolve) => {
        let timer = null
        let w = { st, finish: null }
        w.finish = (msg, exitCode) => {
            if (!job.waiters.delete(w)) {
                return
            }
            if (timer) {
                clearTimeout(timer)
            }
            if (st.onTrace) {
                callTrace(st.onTrace, msg === null ? { type: 'install-done', kind } : { type: 'install-fail', kind, exitCode })
            }
            resolve(msg)
        }
        job.waiters.add(w)

        if (timeout > 0) {
            timer = setTimeout(() => {
                let end = () => w.finish(kind === 'deps' ? 'system dependencies installation timed out' : 'browser installation timed out', -1)
                if (job.waiters.size > 1) {
                    end()
                    return
                }
                job.stop().then(end)
            }, timeout)
        }

        if (st.onTrace) {
            callTrace(st.onTrace, { type: isJoin ? 'install-join' : 'install-start', kind })
        }
        if (!isJoin) {
            job.start()
        }
    })
}


/**
 * 執行一次安裝
 *
 * 受管瀏覽器: 安裝以離開碼0結束而執行檔不在者(瀏覽器資料夾之標記檔在而執行檔被刪、離線複製漏檔, Playwright因標記而略過下載), 刪除標記檔後於剩餘時限內再執行一次同樣之安裝, 仍不在即失敗(見clearMarker);
 * 每一次安裝皆有自己之'install-start'與'install-done'或'install-fail'(執行檔不在者exitCode為0; 安裝程式檔不存在或讀不到者不起子行程, 仍有此兩事件, exitCode為-1); 刪除前執行檔已由他者裝好者即為成功, 不再安裝, 亦無其後之事件;
 * 系統相依(kind為'deps')於同一執行緒之同一份套件內共用一次進行中之安裝: 後到者不另起子行程, 等同一件完成而得同一結果(事件為'install-join'而非'install-start'); 完成後之新呼叫另起新的一次;
 * 時限各自計算: 先逾時者只有自己reject, 最後一個等候者逾時才結束子行程樹. 跨執行緒(worker_threads)、跨行程不協調
 *
 * @param {String} kind 輸入種類('headless-shell'、'chromium'、'deps')
 * @param {Object} st 輸入狀態物件(取onTrace、funLog)
 * @param {Number} timeout 輸入逾時毫秒(自呼叫時起算, 兩次安裝共用), 0表不限
 * @param {Object} [deps] 內部: 測試注入{ spawn, platform, execPath, cliPath, env, kill, now, getManaged }
 * @returns {Promise} 回傳Promise, resolve回傳{ kind }, reject回傳E_INSTALL之Error(逾時而無其他等候者時, 於結束子行程樹之後才reject)
 */
async function runInstall(kind, st, timeout = 0, deps = {}) {
    let now = deps.now || Date.now
    let t0 = now()
    let msg = await runOnce(kind, st, timeout, deps)
    if (msg === MSG_MISSING) {
        let next = clearMarker(kind, (deps.getManaged || getManaged)(kind), st.funLog)
        if (next === 'installed') {
            msg = null
        }
        else if (next === 'retry') {
            msg = await runOnce(kind, st, budgetLeft(timeout, t0, now), deps)
        }
    }
    if (msg !== null) {
        throw makeErr('E_INSTALL', msg)
    }
    return { kind }
}


export {
    KILL_WAIT_MAX,
    HEAD_MAX,
    TAIL_MAX,
    getInstallArgs,
    getInstallEnv,
    isManagedInstalled,
    getMarkerPath,
    budgetLeft,
    getExitMsg,
    killTree,
    runInstall
}
