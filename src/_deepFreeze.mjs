/**
 * 深凍結一般物件與陣列(含各層), 回傳同一物件(內部)
 */
function deepFreeze(o) {
    for (let k of Object.keys(o)) {
        let v = o[k]
        if (v !== null && typeof v === 'object') {
            deepFreeze(v)
        }
    }
    return Object.freeze(o)
}


export default deepFreeze
