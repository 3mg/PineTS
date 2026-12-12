// SPDX-License-Identifier: AGPL-3.0-only
// Stop orders evaluated at creation, as on TradingView. An order is placed when the signal bar
// closes, so its trigger is compared with that close and not with the signal bar's high or low:
//   - a buy stop below the close (or a sell stop above it) is already triggered. A pure stop then
//     fills at the next open, even if that bar gaps back completely to the other side of the trigger;
//   - an already triggered stop+limit becomes a plain limit order, not a market order. It stays
//     pending until the limit can execute;
//   - a buy stop above the close stays pending even though the signal bar's high went past it
//     before the order existed (the mirror case holds for a sell stop and the low);
//   - strategy.order follows the same rules as strategy.entry.

import { describe, it, expect } from 'vitest';
import { PineTS, Indicator } from '../../../src';

type Bar = [number, number, number, number]; // open, high, low, close

const header = `//@version=6
strategy("stop at creation", default_qty_type = strategy.fixed, default_qty_value = 1, margin_long = 0, margin_short = 0)
`;

const sym = { tickerid: 'TEST:X', ticker: 'X', root: 'X', prefix: 'TEST', type: 'stock' as const, currency: 'USD', timezone: 'UTC', mintick: 0.01, pointvalue: 1, mincontract: 1, minmove: 1, pricescale: 100, session: '24x7', description: 'X' };
const info = { ticker: 'X', tickerid: 'TEST:X', timezone: 'Etc/UTC', mintick: 0.01, mincontract: 1, pointvalue: 1, type: 'stock', session: '24x7' } as any;

const toBars = (ohlc: Bar[]) =>
    ohlc.map(([open, high, low, close], i) => ({ openTime: (i + 1) * 60000, closeTime: (i + 2) * 60000 - 1, open, high, low, close, volume: 1 }));

async function run(src: string, ohlc: Bar[]) {
    const bars = toBars(ohlc);
    const provider = { configure() {}, getSymbolInfo: async () => sym, getMarketData: async () => bars };
    const ctx = await new PineTS(provider, 'TEST:X', '1', bars.length, undefined, bars[bars.length - 1].closeTime).run(new Indicator(header + src));
    return ctx.strategy as any;
}

async function matched(src: string) {
    const legs: any[] = [];
    const session = await PineTS.matchedBars(new Indicator(header + src), info, '1', async (leg) => {
        legs.push(leg);
        return leg;
    });
    return { session, legs };
}

const open = (s: any) => s.opentrades.map((t: any) => [t.entry_id, t.entry_price, t.entry_bar_index]);
const closed = (s: any) => s.closedtrades.map((t: any) => [t.entry_id, t.entry_price, t.entry_bar_index, t.exit_price, t.exit_bar_index]);

describe('stop entries already breached when they are created', () => {
    it('a buy stop below the close fills at the next open, even after a gap down through the trigger', async () => {
        // placed at close 100 with stop 95, so it is already triggered; the next bar opens at 90, below 95
        const src = `if bar_index == 0
    strategy.entry("L", strategy.long, stop = 95)`;
        const ohlc: Bar[] = [
            [100, 101, 99, 100],
            [90, 91, 89, 90],
            [90, 91, 89, 90],
        ];
        const s = await run(src, ohlc);
        expect(open(s)).toEqual([['L', 90, 1]]);
        expect(s.position_size).toBe(1);

        const { session, legs } = await matched(src);
        for (const b of toBars(ohlc.slice(0, 1))) await session.append(b);
        expect(legs).toEqual([]);
        expect(session.pending().map((o: any) => o.id)).toEqual(['L']);
        for (const b of toBars(ohlc).slice(1, 2)) await session.append(b);
        expect(legs.map((l) => [l.id, l.price, l.position])).toEqual([['L', 90, 1]]);
        expect(session.pending()).toEqual([]);
    });

    it('a sell stop above the close fills at the next open, even after a gap up through the trigger', async () => {
        // placed at close 100 with stop 105, so it is already triggered; the next bar opens at 110, above 105
        const src = `if bar_index == 0
    strategy.entry("S", strategy.short, stop = 105)`;
        const ohlc: Bar[] = [
            [100, 101, 99, 100],
            [110, 112, 109, 111],
            [111, 112, 110, 111],
        ];
        const s = await run(src, ohlc);
        expect(open(s)).toEqual([['S', 110, 1]]);
        expect(s.position_size).toBe(-1);

        const { session, legs } = await matched(src);
        for (const b of toBars(ohlc).slice(0, 2)) await session.append(b);
        expect(legs.map((l) => [l.id, l.price, l.position])).toEqual([['S', 110, -1]]);
    });

    it('an already triggered buy stop+limit becomes a limit that persists until it can execute', async () => {
        // stop 95 is triggered at close 100, which leaves a buy limit at 97. The next two bars stay above 97,
        // so a market conversion would have filled at the open of bar 1.
        const src = `if bar_index == 0
    strategy.entry("L", strategy.long, stop = 95, limit = 97)
if bar_index == 4
    strategy.close("L")`;
        const ohlc: Bar[] = [
            [100, 101, 99, 100],
            [100, 102, 98, 101],
            [101, 103, 98, 102],
            [99, 100, 96, 97],
            [98, 99, 97, 98],
            [100, 101, 99, 100],
        ];
        const s = await run(src, ohlc);
        expect(closed(s)).toEqual([['L', 97, 3, 100, 5]]);

        const bars = toBars(ohlc);
        const { session, legs } = await matched(src);
        for (const b of bars.slice(0, 3)) await session.append(b);
        expect(legs).toEqual([]);
        expect(session.pending().map((o: any) => [o.id, o.limit])).toEqual([['L', 97]]);
        await session.append(bars[3]);
        expect(legs.map((l) => [l.id, l.price, l.position])).toEqual([['L', 97, 1]]);
        expect(session.pending()).toEqual([]);
    });

    it('an already triggered sell stop+limit becomes a limit that persists until it can execute', async () => {
        // stop 105 is triggered at close 100, which leaves a sell limit at 103; bar 3 reaches 104 but not 105
        const src = `if bar_index == 0
    strategy.entry("S", strategy.short, stop = 105, limit = 103)`;
        const ohlc: Bar[] = [
            [100, 101, 99, 100],
            [100, 102, 98, 99],
            [99, 102, 97, 98],
            [101, 104, 100, 103],
            [102, 103, 101, 102],
        ];
        const s = await run(src, ohlc);
        expect(open(s)).toEqual([['S', 103, 3]]);
        expect(s.position_size).toBe(-1);

        const bars = toBars(ohlc);
        const { session, legs } = await matched(src);
        for (const b of bars.slice(0, 3)) await session.append(b);
        expect(legs).toEqual([]);
        await session.append(bars[3]);
        expect(legs.map((l) => [l.id, l.price, l.position])).toEqual([['S', 103, -1]]);
    });

    it('a triggered stop+limit that gaps through its limit fills at the open', async () => {
        // the triggered buy limit at 97 meets an open of 94
        const s = await run(
            `if bar_index == 0
    strategy.entry("L", strategy.long, stop = 95, limit = 97)`,
            [
                [100, 101, 99, 100],
                [94, 95, 93, 94],
                [94, 95, 93, 94],
            ],
        );
        expect(open(s)).toEqual([['L', 94, 1]]);
    });
});

describe('stop entries not yet breached when they are created', () => {
    it.each([
        {
            direction: 'long',
            stop: 105,
            position: 1,
            // the signal bar's high of 108 already passed 105, but that was before the order existed
            ohlc: [
                [100, 108, 99, 100],
                [100, 104, 99, 101],
                [101, 106, 100, 105],
                [105, 106, 104, 105],
            ] as Bar[],
        },
        {
            direction: 'short',
            stop: 95,
            position: -1,
            // the signal bar's low of 92 already passed 95, but that was before the order existed
            ohlc: [
                [100, 101, 92, 100],
                [100, 101, 96, 99],
                [99, 100, 94, 95],
                [95, 96, 94, 95],
            ] as Bar[],
        },
    ])('a $direction stop stays pending although the signal bar went past it, then fills on its trigger', async ({ direction, stop, position, ohlc }) => {
        const src = `if bar_index == 0
    strategy.entry("E", strategy.${direction}, stop = ${stop})`;
        const s = await run(src, ohlc);
        expect(open(s)).toEqual([['E', stop, 2]]);
        expect(s.position_size).toBe(position);

        const bars = toBars(ohlc);
        const { session, legs } = await matched(src);
        for (const b of bars.slice(0, 2)) await session.append(b);
        expect(legs).toEqual([]);
        expect(session.pending().map((o: any) => [o.id, o.stop])).toEqual([['E', stop]]);
        await session.append(bars[2]);
        expect(legs.map((l) => [l.id, l.price, l.position])).toEqual([['E', stop, position]]);
    });
});

describe('strategy.order stops already breached when they are created', () => {
    it('a buy stop order below the close fills at the next open after a gap down through the trigger', async () => {
        const src = `if bar_index == 0
    strategy.order("O", strategy.long, qty = 1, stop = 95)
if bar_index == 2
    strategy.close_all()`;
        const ohlc: Bar[] = [
            [100, 101, 99, 100],
            [90, 91, 89, 90],
            [92, 93, 91, 92],
            [93, 94, 92, 93],
        ];
        const s = await run(src, ohlc);
        expect(closed(s)).toEqual([['O', 90, 1, 93, 3]]);

        const { session, legs } = await matched(src);
        for (const b of toBars(ohlc).slice(0, 2)) await session.append(b);
        expect(legs.map((l) => [l.id, l.price, l.position])).toEqual([['O', 90, 1]]);
    });

    it('a sell stop order above the close fills at the next open after a gap up through the trigger', async () => {
        const s = await run(
            `if bar_index == 0
    strategy.order("O", strategy.short, qty = 1, stop = 105)`,
            [
                [100, 101, 99, 100],
                [110, 112, 109, 111],
                [111, 112, 110, 111],
            ],
        );
        expect(open(s)).toEqual([['O', 110, 1]]);
        expect(s.position_size).toBe(-1);
    });

    it('an already triggered stop+limit order becomes a limit that persists until it can execute', async () => {
        const src = `if bar_index == 0
    strategy.order("O", strategy.long, qty = 1, stop = 95, limit = 97)`;
        const ohlc: Bar[] = [
            [100, 101, 99, 100],
            [100, 102, 98, 101],
            [101, 103, 98, 102],
            [99, 100, 96, 97],
            [98, 99, 97, 98],
        ];
        const s = await run(src, ohlc);
        expect(open(s)).toEqual([['O', 97, 3]]);

        const bars = toBars(ohlc);
        const { session, legs } = await matched(src);
        for (const b of bars.slice(0, 3)) await session.append(b);
        expect(legs).toEqual([]);
        expect(session.pending().map((o: any) => [o.id, o.limit])).toEqual([['O', 97]]);
        await session.append(bars[3]);
        expect(legs.map((l) => [l.id, l.price, l.position])).toEqual([['O', 97, 1]]);
    });

    it('a buy stop order above the close stays pending although the signal bar high went past it', async () => {
        const s = await run(
            `if bar_index == 0
    strategy.order("O", strategy.long, qty = 1, stop = 105)`,
            [
                [100, 108, 99, 100],
                [100, 104, 99, 101],
                [101, 106, 100, 105],
                [105, 106, 104, 105],
            ],
        );
        expect(open(s)).toEqual([['O', 105, 2]]);
    });
});

// A stop already crossed at submission still participates in the opening
// stop queue. In particular it must not jump ahead of a nearer stop in an OCA group.
it('preserves same-open stop priority instead of promoting a distant stop to a market order', async () => {
    const s = await run(
        `if bar_index == 0
    strategy.entry("near", strategy.long, stop=100, oca_name="pair", oca_type=strategy.oca.cancel)
    strategy.entry("far", strategy.short, stop=110, oca_name="pair", oca_type=strategy.oca.cancel)`,
        [[100, 101, 99, 100], [100, 101, 99, 100]],
    );
    expect(open(s)).toEqual([['near', 100, 1]]);
});
