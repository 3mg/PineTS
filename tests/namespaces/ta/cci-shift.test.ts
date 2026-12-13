// SPDX-License-Identifier: AGPL-3.0-only
import { expect, it } from 'vitest';
import { PineTS } from '../../../src/PineTS.class';

const script = `//@version=6
indicator("CCI translation invariance")
plot(ta.cci(close, 20), "cci")
plot(ta.cci(close, 6), "short")
`;

async function replay(base: number, jump: number) {
    const bars = Array.from({ length: 42 }, (_, i) => {
        const close = base + (i >= 19 ? jump : 0);
        const openTime = Date.UTC(2025, 0, 1) + 3600000 * i;
        return { openTime, closeTime: openTime + 3599999, open: close, high: close, low: close, close, volume: 1 };
    });
    const { plots } = await new PineTS(bars, 'SYN', '60').run(script);
    return (line: string, idx: number) => plots[line].data[idx].value;
}

it.each([1, -1])('a large constant price shift preserves CCI after a move of %s', async (jump) => {
    const small = await replay(10, jump);
    const shifted = await replay(9910000, jump);
    // One outlier in a constant length-n window: CCI = +/- n / 0.03.
    for (const [plot, n] of [['cci', 20], ['short', 6]] as const) {
        expect(shifted(plot, 19)).toBeCloseTo(jump * n / 0.03, 8);
        for (let i = n - 1; i < 42; ++i) {
            expect(shifted(plot, i)).toBeCloseTo(small(plot, i), 8);
        }
        expect(shifted(plot, 41)).toBe(0);
    }
});
