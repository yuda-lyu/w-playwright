//until, 以事件迴圈輪流讓出等候條件(不計時; 供配合node:test之mock.timers與替身之測試)


/**
 * 讓出一次事件迴圈(setImmediate不受mock.timers影響)
 */
function flush() {
    return new Promise((resolve) => setImmediate(resolve))
}


/**
 * 等到條件成立(條件由被測物之事件決定; 不成立即永遠等, 由mocha逾時收掉)
 */
async function until(fn) {
    while (!fn()) {
        await flush()
    }
}


export {
    flush,
    until
}
