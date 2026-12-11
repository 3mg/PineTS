// SPDX-License-Identifier: AGPL-3.0-only
import {it, expect} from 'vitest';
import {PineTS} from '../../src/PineTS.class';

it.each(['70', '(70)'])('preserves adjacent comparison arguments with a %s threshold',async (threshold)=>{
    const values=[15,25,80,73,55,45,20,25];
    const bars=values.map((close,i)=>({openTime:i*60000,closeTime:(i+1)*60000,
        open:close,high:close+1,low:close-1,close,volume:10}));
    const {plots}=await new PineTS(bars,'TEST','1').run(`//@version=6
indicator("Votes")
vote(series bool buy, series bool sell) => buy ? 1 : sell ? -1 : 0
signal = vote(close < 30 and close[1] < close,
              close > ${threshold} and close[1] > close)
plot(signal, "signal")`);
    expect(plots.signal.data.map(p=>p.value)).toEqual([0,1,0,-1,0,0,0,1]);
});
