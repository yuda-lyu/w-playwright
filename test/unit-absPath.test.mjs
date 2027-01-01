import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import wpw from '../src/WPlaywright.mjs'
import { toAbsPath, absLaunchPaths } from '../src/_absPath.mjs'
import { muteSysLang } from './tools/sysLang.mjs'
import { withReal } from './tools/withReal.mjs'
import { runChild } from './tools/runChild.mjs'


//unit-absPath: 兩啟動入口之相對路徑以呼叫當下之工作目錄定案(R-PW-ABSPATH): 呼叫後切換工作目錄者仍指向原處; 不啟動瀏覽器
//切換工作目錄之案以子行程執行(test/tools/latePathProbe.mjs)


let fdBase = path.resolve('./test/_tmp/unit-absPath')
let isWin = process.platform === 'win32'


//tree, 資料夾內各檔之相對路徑與內容
let tree = (fd) => fs.readdirSync(fd, { recursive: true, withFileTypes: true })
    .map((d) => {
        let fp = path.join(d.parentPath, d.name)
        return [path.relative(fd, fp).replaceAll('\\', '/'), d.isDirectory() ? 'dir' : fs.readFileSync(fp, 'utf8')]
    })
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))


describe('unit-absPath', function() {

    let n = 0
    before(function() {
        fs.rmSync(fdBase, { recursive: true, force: true })
    })
    after(function() {
        fs.rmSync(fdBase, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    })

    //mk, 造甲乙兩夾(乙夾內有同名之ud)與不能執行之執行檔
    let mk = () => {
        let fd = path.join(fdBase, String(++n))
        let r = { fdA: path.join(fd, 'A'), fdB: path.join(fd, 'B'), fdC: path.join(fd, 'C'), exe: path.join(fd, 'fake-browser.exe') }
        for (let d of [r.fdA, r.fdC, path.join(r.fdB, 'ud')]) {
            fs.mkdirSync(d, { recursive: true })
        }
        fs.writeFileSync(path.join(r.fdB, 'ud/keep.txt'), 'B')
        fs.writeFileSync(r.exe, 'not an executable')
        return r
    }

    let probe = async (o) => {
        let x = await runChild('./test/tools/latePathProbe.mjs', [JSON.stringify(o)], undefined, 120000)
        assert.ok(x.result !== null, x.out)
        return x.result
    }

    for (let isAbs of [false, true]) {

        it(`V25: launchChromiumPersistent之userDataDir為${isAbs ? '絕對' : '相對'}路徑, 呼叫後立即切換工作目錄: 設定檔資料夾建於${isAbs ? '所給之處' : '原工作目錄'}, 切換後之工作目錄內之同名資料夾逐位不變`, async function() {
            let c = mk()
            let before = tree(c.fdB)
            let r = await probe({ ...c, entry: 'persistent', mode: 'run', userDataDir: isAbs ? path.join(c.fdC, 'ud') : './ud', opt: { executablePath: c.exe, timeout: 20000 } })
            assert.deepEqual(r.code, 'E_LAUNCH')
            assert.deepEqual(tree(c.fdB), before)
            assert.deepEqual([fs.existsSync(path.join(c.fdA, 'ud')), fs.existsSync(path.join(c.fdC, 'ud'))], [!isAbs, isAbs])
        })

    }

    for (let entry of ['launch', 'persistent']) {

        it(`V25: ${entry}之選項內各路徑鍵為相對者, 交給Playwright者以呼叫當下之工作目錄為準; 絕對者、空字串、非路徑之值與未列之鍵不變; 所給之選項物件不被改動`, async function() {
            let c = mk()
            let abs = path.join(c.fdC, 'x').replaceAll('\\', '/')
            let opt = {
                executablePath: './br.exe',
                artifactsDir: 'art',
                downloadsPath: '../dl',
                tracesDir: abs,
                storageState: './state.json',
                clientCertificates: [{ origin: 'https://example.com', certPath: './c.pem', keyPath: abs, passphrase: './p' }, { pfxPath: 'p.pfx' }],
                recordHar: { path: './a.har', mode: 'full' },
                recordVideo: { dir: './v', size: { width: 1, height: 2 } },
                baseURL: './not-a-path',
                env: { dir: './not-a-path' },
            }
            let r = await probe({ ...c, entry, mode: 'record', userDataDir: './ud', opt })
            assert.deepEqual(r.opt, opt)
            assert.deepEqual(r.dir, entry === 'launch' ? undefined : path.join(c.fdA, 'ud'))
            let exp = {
                executablePath: path.join(c.fdA, 'br.exe'),
                artifactsDir: path.join(c.fdA, 'art'),
                downloadsPath: path.join(path.dirname(c.fdA), 'dl'),
                tracesDir: abs,
                storageState: path.join(c.fdA, 'state.json'),
                clientCertificates: [{ origin: 'https://example.com', certPath: path.join(c.fdA, 'c.pem'), keyPath: abs, passphrase: './p' }, { pfxPath: path.join(c.fdA, 'p.pfx') }],
                recordHar: { path: path.join(c.fdA, 'a.har'), mode: 'full' },
                recordVideo: { dir: path.join(c.fdA, 'v'), size: { width: 1, height: 2 } },
                baseURL: './not-a-path',
                env: { dir: './not-a-path' },
            }
            assert.deepEqual(Object.fromEntries(Object.keys(exp).map((k) => [k, r.o[k]])), exp)
        })

    }

    it('V25: 替身收到者與真BrowserType相同(絕對); next(o)之路徑以呼叫next(o)當下之工作目錄定案; 空字串之userDataDir仍為空字串', async function() {
        let got = []
        let restore = wpw.setBrowserTypeForTest({
            launch: async (o, next) => {
                got.push(o.executablePath)
                return next({ executablePath: 'b.exe' })
            },
            launchPersistentContext: async (dir, o, next) => {
                got.push(dir)
                return next()
            },
        })
        try {
            await withReal((name, o, dir) => {
                got.push(name === 'launch' ? o.executablePath : dir)
                return 'x'
            }, async () => {
                await wpw.launchChromium({ executablePath: 'a.exe' })
                await wpw.launchChromiumPersistent('ud')
                await wpw.launchChromiumPersistent('')
            })
        }
        finally {
            restore()
        }
        assert.deepEqual(got, [path.resolve('a.exe'), path.resolve('b.exe'), path.resolve('ud'), path.resolve('ud'), '', ''])
    })

    it('getChromiumLaunchOptions之回傳維持所給之原字串', function() {
        let restore = muteSysLang()
        try {
            let o = wpw.getChromiumLaunchOptions({ executablePath: './br.exe', downloadsPath: './dl', recordHar: { path: './a.har' } })
            assert.deepEqual([o.executablePath, o.downloadsPath, o.recordHar.path], ['./br.exe', './dl', './a.har'])
        }
        finally {
            restore()
        }
    })

    it('toAbsPath: 完整路徑與非路徑者原樣, 其餘依工作目錄', function() {
        let same = ['', undefined, null, 1, {}, ...(isWin ? ['C:/a/../b', 'c:\\a\\', '\\\\host\\share\\x', '//host/share', '\\\\?\\C:\\x'] : ['/a/../b', '/a/'])]
        for (let v of same) {
            assert.ok(toAbsPath(v) === v, String(v))
        }
        for (let v of ['a', './a', '../a', ' ', ...(isWin ? ['/a', '\\a', 'C:a', '\\\\host', 'CC:/a', 'x/C:/a'] : ['C:/a', '\\\\host\\share'])]) {
            assert.deepEqual(toAbsPath(v), path.resolve(v), v)
        }
    })

    it('toAbsPath: Windows以外之平台(以process.platform覆寫)以path.isAbsolute判定', function() {
        let save = Object.getOwnPropertyDescriptor(process, 'platform')
        let r = null
        try {
            Object.defineProperty(process, 'platform', { ...save, value: 'linux' })
            r = [toAbsPath('/a/../b'), toAbsPath('a')]
        }
        finally {
            Object.defineProperty(process, 'platform', save)
        }
        assert.deepEqual(r, ['/a/../b', path.resolve('a')])
    })

    it('工作目錄取不到者原樣回傳, 不拋錯', function() {
        let save = process.cwd
        process.cwd = () => {
            throw new Error('ENOENT')
        }
        let r = null
        try {
            r = toAbsPath('./a')
        }
        finally {
            process.cwd = save
        }
        assert.deepEqual(r, './a')
    })

    it('absLaunchPaths: 各鍵只讀一次; 讀取拋錯、不是一般物件者原樣轉傳; 名為__proto__之鍵照樣為自有鍵', function() {
        let n = 0
        let har = {
            get path() {
                return ++n === 1 ? './a.har' : './second.har'
            },
        }
        let bad = {
            get dir() {
                throw new Error('x')
            },
        }
        class K {
            path = './k'
        }
        let k = new K()
        assert.deepEqual(absLaunchPaths({ recordHar: har }), { recordHar: { path: path.resolve('a.har') } })
        assert.deepEqual(n, 1)
        assert.ok(absLaunchPaths({ recordVideo: bad }).recordVideo === bad)
        assert.ok(absLaunchPaths({ recordHar: k }).recordHar === k)
        assert.deepEqual(absLaunchPaths({ clientCertificates: [k, 1, null], recordHar: './a', recordVideo: null }), { clientCertificates: [k, 1, null], recordHar: './a', recordVideo: null })
        let p = absLaunchPaths(JSON.parse('{"__proto__":{"a":1},"tracesDir":"t"}'))
        assert.deepEqual(Object.keys(p), ['__proto__', 'tracesDir'])
        assert.ok(Object.getPrototypeOf(p) === Object.prototype)
    })

})
