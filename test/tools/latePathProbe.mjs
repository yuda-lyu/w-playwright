import wpw from '../../src/WPlaywright.mjs'
import { withReal } from './withReal.mjs'


//latePathProbe, 於甲夾呼叫啟動入口後立即切換工作目錄到乙夾, 回報結果(unit-absPath用; 子行程, 因工作目錄為整個行程共用); 不啟動瀏覽器
//用法: node test/tools/latePathProbe.mjs '<json>'; json為{ fdA, fdB, entry, userDataDir, opt, mode }
//  mode為'record': 以替身取代真BrowserType, 回報其收到之資料夾與選項; 'run': 走真Playwright(opt.executablePath須為不能執行之檔)
//最後一行輸出'RESULT <json>': { code, dir, o, opt }; opt為呼叫後之原選項(核對未被改動)


let { fdA, fdB, entry, userDataDir, opt, mode } = JSON.parse(process.argv[2])

let got = {}
let call = () => entry === 'launch' ? wpw.launchChromium(opt) : wpw.launchChromiumPersistent(userDataDir, opt)

let core = async () => {
    process.chdir(fdA)
    let pm = call()
    process.chdir(fdB)
    try {
        await pm
        return ''
    }
    catch (err) {
        return err.code
    }
}

let code = ''
if (mode === 'run') {
    code = await core()
}
else {
    code = await withReal((name, o, dir) => {
        got = { dir, o }
        return 'x'
    }, core)
}

console.log('RESULT ' + JSON.stringify({ code, dir: got.dir, o: got.o, opt }))
