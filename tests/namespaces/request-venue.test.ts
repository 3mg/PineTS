// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from 'vitest';
import { isChartTicker } from '../../src/tickerModifier';
import { PineTS } from '../../src/PineTS.class';

const start = Date.UTC(2025, 0, 2);
const minute = 60000;
const prices: Record<string, number> = { 'A:XYZ': 10, 'B:XYZ': 100, 'B:ALT': 200, XYZ: 10 };

function market() {
    const requests: string[] = [];
    const source = {
        configure() {},
        async getSymbolInfo(id: string) {
            return { tickerid: id, ticker: id.split(':').pop(), timezone: 'Etc/UTC', session: '24x7' };
        },
        async getMarketData(id: string, frame: string) {
            requests.push(id);
            const base = prices[id];
            if (!base) throw Error('Unknown venue: ' + id);
            const minutes = Number(frame);
            return Array.from({ length: 15 / minutes }, (_, i) => {
                const openTime = start + i * minutes * minute;
                const close = base + i;
                return { openTime, closeTime: openTime + minutes * minute - 1, open: close, high: close, low: close, close, volume: 1 };
            });
        },
    };
    return { requests, source };
}

describe('exchange-qualified secondary series (LuxAlgo/PineTS#511)', () => {
    it('compares the complete metadata ticker on bare charts and preserves the chart type', () => {
        expect(isChartTicker('NYSE:XYZ', 'XYZ', 'NYSE:XYZ')).toBe(true);
        expect(isChartTicker('NASDAQ:XYZ', 'XYZ', 'NYSE:XYZ')).toBe(false);
        expect(isChartTicker('NYSE:XYZ;heikinashi', 'XYZ', 'NYSE:XYZ')).toBe(false);
        expect(isChartTicker('NYSE:XYZ', 'XYZ;heikinashi', 'NYSE:XYZ')).toBe(false);
        expect(isChartTicker('XYZ;standard', 'NYSE:XYZ')).toBe(true);
    });

    it('preserves qualified, chart and bare symbols at equal resolution', async () => {
        const { source, requests } = market();
        const result = await new PineTS(source as any, 'A:XYZ', '5', 3).run(`//@version=6
indicator("qualified")
plot(request.security("B:XYZ","5",close),"other")
plot(request.security("B:ALT","5",close),"alt")
plot(request.security("XYZ","5",close),"bare")
plot(request.security("A:XYZ","5",close),"chart")`);
        const values = (name: string) => result.plots[name].data.map(p => p.value);
        expect(values('other')).toEqual([100, 101, 102]);
        expect(values('alt')).toEqual([200, 201, 202]);
        expect(values('chart')).toEqual([10, 11, 12]);
        expect(values('bare')).toEqual(values('chart'));
        expect(requests).toContain('B:XYZ');
        expect(requests).toContain('B:ALT');
    });

    it.each(['5', '1'])('returns foreign intrabars at resolution %s', async frame => {
        const { source } = market();
        const result = await new PineTS(source as any, 'A:XYZ', '5', 3).run(`//@version=6
indicator("foreign intrabars")
bars = request.security_lower_tf("B:XYZ", "${frame}", close)
plot(array.last(bars), "last")`);
        expect(result.plots.last.data.map(p => p.value)).toEqual(frame === '5' ? [100, 101, 102] : [104, 109, 114]);
    });

    it('returns na for an unavailable venue when requested', async () => {
        const { source, requests } = market();
        const result = await new PineTS(source as any, 'A:XYZ', '5', 3).run(`//@version=6
indicator("absent venue")
plot(request.security("MISSING:XYZ","5",close,ignore_invalid_symbol=true),"absent")`);
        expect(requests).toContain('MISSING:XYZ');
        expect(result.plots.absent.data.every(p => Number.isNaN(p.value) || p.value === null)).toBe(true);
        expect(result.plots.absent.data).toHaveLength(3);
    });
});
