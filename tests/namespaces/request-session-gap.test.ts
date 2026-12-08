// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from 'vitest';
import { findSecContextIdx } from '../../src/namespaces/request/utils/findSecContextIdx';

describe('LuxAlgo/PineTS#406: higher-timeframe publication across exchange sessions', () => {
    // Two daily sessions; compare before, at and after each actual close.
    const opens = [9.5, 33.5], closes = [16, 40];
    it('carries completed bars across overnight and archive-end gaps with lookahead off', () => {
        expect([11, 15.99, 16, 18, 24, 34, 39.99, 40, 50].map(t =>
            findSecContextIdx(t-1, t, opens, closes))).toEqual([-1,-1,0,0,0,0,0,1,1]);
        expect(findSecContextIdx(18, 19, [], [])).toBe(-1);
    });
    it('publishes by open time with lookahead on or for a developing realtime bar', () => {
        for (const [lookahead, realtime] of [[true,false], [false,true]]) {
            expect([9,9.5,16,22,33.49,33.5,42].map(t =>
                findSecContextIdx(t, t+1, opens, closes, lookahead, realtime))).toEqual([-1,0,0,0,0,1,1]);
        }
    });
});
