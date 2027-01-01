import path from 'path'
import { isO1, isS1 } from './_check.mjs'


//_absPath, 啟動入口之路徑於呼叫當下(任何等待之前)轉為絕對路徑(dspec輸入參數之檢測機制V25; 內部): Playwright於數次等待之後才解析路徑, 其間工作目錄改變者會指到他處


//reFullWin, Windows之完整路徑: 磁碟代號加分隔字元, 或兩個分隔字元後接主機名與分享名; '/a'、'C:a'仍依目前磁碟或目前資料夾
let reFullWin = /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/]+[\\/]+[^\\/])/

//PATH_KEYS, Playwright之啟動選項中, 值為路徑字串之鍵(playwright-core 1.66.1; storageState亦可為物件, 物件者不是路徑)
let PATH_KEYS = ['artifactsDir', 'downloadsPath', 'executablePath', 'storageState', 'tracesDir']

//PATH_SUBKEYS, 值為物件(或物件之陣列)而其內有路徑字串之鍵
let PATH_SUBKEYS = new Map([
    ['clientCertificates', ['certPath', 'keyPath', 'pfxPath']],
    ['recordHar', ['path']],
    ['recordVideo', ['dir']],
])


/**
 * 將路徑轉為絕對路徑: 已為完整路徑者原樣回傳(不改分隔字元、不消去'..'), 其餘以path.resolve依目前工作目錄解析(與Playwright之解析相同);
 * 非字串與空字串原樣回傳(''表Playwright之暫存設定檔, path.resolve('')則為工作目錄); 工作目錄取不到者原樣回傳, 由Playwright回報
 */
function toAbsPath(fp) {
    if (!isS1(fp)) {
        return fp
    }
    try {
        let isFull = process.platform === 'win32' ? reFullWin.test(fp) : path.isAbsolute(fp)
        return isFull ? fp : path.resolve(fp)
    }
    catch (err) {
        return fp
    }
}


/**
 * 複製一般物件並將其所列各鍵之值轉為絕對路徑(各鍵只讀一次, 不改原物件); 非一般物件、讀取拋錯者原樣回傳
 */
function absKeys(o, keys) {
    if (!isO1(o)) {
        return o
    }
    try {
        return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, keys.includes(k) ? toAbsPath(v) : v]))
    }
    catch (err) {
        return o
    }
}


/**
 * 將啟動選項內之路徑轉為絕對路徑, 回傳新物件
 *
 * 只處理上列已知之鍵; args內之路徑(如--load-extension)無從辨認, 不處理
 */
function absLaunchPaths(o) {
    return Object.fromEntries(Object.entries(absKeys(o, PATH_KEYS)).map(([k, v]) => {
        let subs = PATH_SUBKEYS.get(k)
        if (subs === undefined) {
            return [k, v]
        }
        return [k, Array.isArray(v) ? v.map((x) => absKeys(x, subs)) : absKeys(v, subs)]
    }))
}


export {
    toAbsPath,
    absLaunchPaths
}
