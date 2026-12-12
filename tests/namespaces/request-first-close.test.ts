// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from 'vitest';
import { PineTS } from '../../src/PineTS.class';

const start = Date.UTC(2025, 0, 1);
const step = 5 * 60_000;
const bar = (index: number, value: number, closeAdjustment: number) => ({
    openTime: start + index * step, closeTime: start + (index + 1) * step + closeAdjustment,
    open: value, high: value, low: value, close: value, volume: 1,
});

describe('barmerge.gaps_on on the first chart bar', () => {
    it.each([-1, 0])('emits each newly confirmed value once with close adjustment %i', async adjustment => {
        const source = {
            configure() {},
            async getSymbolInfo(id: string) { return { tickerid: id, ticker: id, timezone: 'Etc/UTC' }; },
            async getMarketData(id: string) {
                const rows = id === 'chart' ? [[0, 1], [1, 2], [2, 3]] :
                    id === 'STALE' ? [[-1, 50], [2, 80]] : [[0, 60], [2, 80]];
                return rows.map(([index, value]) => bar(index, value, adjustment));
            },
        };
        const result = await new PineTS(source as any, 'chart', '5', 3).run(`//@version=6
indicator("first close")
plot(request.security("FRESH","5",close,gaps=barmerge.gaps_on),"fresh")
plot(request.security("STALE","5",close,gaps=barmerge.gaps_on),"old")
plot(request.security("STALE","5",close),"carry")`);
        const values = (name: string) => result.plots[name].data.map(p => Number.isFinite(p.value) ? p.value : null);
        expect(values('fresh')).toEqual([60, null, 80]);
        expect(values('old')).toEqual([null, null, 80]);
        expect(values('carry')).toEqual([50, 50, 80]);
    });
});
