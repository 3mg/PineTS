// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from 'vitest';
import { PineTS } from 'index';

const start = Date.UTC(2026, 0, 1);
function bar(minute: number, duration: number) {
    const openTime = start + minute * 60000;
    return { openTime, closeTime: openTime + duration * 60000, open: 1, high: 3, low: 1, close: 2, volume: 7 };
}
const chart = [0, 5, 10, 15].map(m => bar(m, 5));
const children = [5, 6, 15].map(m => bar(m, 1));
const provider = {
    getSymbolInfo: async () => ({ tickerid: 'TEST' }),
    configure() {},
    getMarketData: async (_ticker: string, tf: string) => tf === '5' ? chart : children,
};
async function study(body: string) {
    const p = new PineTS(provider as any, 'TEST', '5', undefined, start, start + 20 * 60000);
    return (await p.run('//@version=6\nindicator("Intrabars")\n' + body)).plots;
}
const values = (line: any) => line.data.map((p: any) => p.value);

describe('request.security_lower_tf on a sparse lower-timeframe archive (upstream #337)', () => {
    it.each([
        ['[close, volume]', ''],
        ['f()', 'f() => [close > open ? volume : 0.0, close < open ? volume : 0.0]\n'],
    ])('preserves both arrays for %s across leading and interior gaps', async (expression, define) => {
        const plots = await study(define + `[left, right] = request.security_lower_tf(syminfo.tickerid, "1", ${expression})
plot(array.size(left), "left")
plot(array.size(right), "right")`);
        expect(values(plots.left)).toEqual([0, 2, 0, 1]);
        expect(values(plots.right)).toEqual([0, 2, 0, 1]);
    });

    it('keeps a scalar expression as a single array', async () => {
        const plots = await study(`a = request.security_lower_tf(syminfo.tickerid, "1", volume)
plot(array.size(a), "count")
plot(array.size(a) > 0 ? array.get(a, 0) : 0, "sample")`);
        expect(values(plots.count)).toEqual([0, 2, 0, 1]);
        expect(values(plots.sample)).toEqual([0, 7, 0, 7]);
    });

    it('returns numeric open and close times for each available intrabar', async () => {
        const plots = await study(`[ts, ends] = request.security_lower_tf(syminfo.tickerid, "1", [time, time_close])
plot(array.size(ts) > 0 ? array.get(ts, 0) : 0, "open")
plot(array.size(ends) > 0 ? array.get(ends, 0) : 0, "close")`);
        expect(values(plots.open)).toEqual([0, start + 5*60000, 0, start + 15*60000]);
        expect(values(plots.close)).toEqual([0, start + 6*60000, 0, start + 16*60000]);
    });
});
