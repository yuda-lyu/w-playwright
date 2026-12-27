import { chromium, getManaged } from '../../src/_pw.mjs'
import { isManagedInstalled, getMarkerPath } from '../../src/_install.mjs'


//managedPathProbe, 供unit-ensureChromium以子行程執行(PLAYWRIGHT_BROWSERS_PATH須於載入前設為不存在或空的資料夾, 故啟動必敗於缺執行檔, 不啟動任何瀏覽器)
//用法: node test/tools/managedPathProbe.mjs ; 最後一行輸出'RESULT <json>': 依種類{ path(本套件之判定所用), launch(Playwright於啟動時所找者, 取自其缺檔訊息), installed(判定之結果), marker(標記檔之路徑) }

let r = {}
for (let [kind, o] of [['headless-shell', { headless: true }], ['chromium', { headless: true, channel: 'chromium' }]]) {
    let launch = await chromium.launch(o).then(async (b) => {
        await b.close()
        return ''
    }, (err) => {
        let m = String(err.message).match(/Executable doesn't exist at (.+)/)
        return m ? m[1].trim() : ''
    })
    let managed = getManaged(kind)
    r[kind] = { path: managed.fp, launch, installed: isManagedInstalled(managed), marker: getMarkerPath(managed) }
}
console.log('RESULT ' + JSON.stringify(r))
