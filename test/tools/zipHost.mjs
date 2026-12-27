import http from 'http'
import utils from 'playwright-core/lib/utilsBundle'


//zipHost, 供api-installBudget: 本機(127.0.0.1)之下載主機替身, 對任何.zip之請求回同一個壓縮檔並記錄其路徑(不連外網)
//hits為依序收到之請求路徑; gate為回應前等待之函數(回Promise), 用以扣住下載


/**
 * 產生壓縮檔之內容(playwright-core自帶之yazl)
 *
 * @param {Object} files 輸入檔案物件, 鍵為壓縮檔內之相對路徑, 值為內容字串
 * @returns {Promise} 回傳Promise, resolve回傳Buffer
 */
function zip(files) {
    return new Promise((resolve, reject) => {
        let z = new utils.yazl.ZipFile()
        for (let [k, v] of Object.entries(files)) {
            z.addBuffer(Buffer.from(v), k.replace(/\\/g, '/'))
        }
        z.end()
        let bs = []
        z.outputStream.on('data', (d) => bs.push(d))
        z.outputStream.on('end', () => resolve(Buffer.concat(bs)))
        z.outputStream.on('error', reject)
    })
}


/**
 * 起替身主機
 *
 * @param {Object} files 輸入壓縮檔內之檔案物件, 同zip
 * @returns {Promise} 回傳Promise, resolve回傳{ url, hits, setGate, close }
 */
async function zipHost(files) {
    let body = await zip(files)
    let hits = []
    let gate = async () => {}
    let server = http.createServer(async (req, res) => {
        hits.push(req.url)
        await gate()
        res.writeHead(200, { 'Content-Length': body.length })
        res.end(body)
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    return {
        url: `http://127.0.0.1:${server.address().port}`,
        hits,
        setGate: (f) => {
            gate = f
        },
        close: () => new Promise((resolve) => {
            server.closeAllConnections()
            server.close(resolve)
        }),
    }
}


export {
    zipHost
}
