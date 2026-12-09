import { expect, it } from 'vitest';
import { Indicator, PineTS } from '../../../src';
const source = `//@version=5
strategy("conditional")
if bar_index == 0
    strategy.entry("L", strategy.long, stop=105)
if strategy.position_size > 0
    strategy.order("X", strategy.short, qty=1, limit=110)`;
const info = {ticker:'X',tickerid:'TEST:X',timezone:'Etc/UTC',mintick:1,mincontract:1,pointvalue:1,type:'stock',session:'24x7'} as any;
const bar = (i:number, o:number,h:number,l:number,c:number) => ({openTime:i*60000,closeTime:i*60000+59999,open:o,high:h,low:l,close:c,volume:1});
it('exposes resting stops, requires confirmation before the following decision, and executes gaps',async()=>{
    const legs:any[]=[];
    const run=await PineTS.matchedBars(new Indicator(source),info,'1',async leg=>{legs.push(leg);return leg;});
    await run.append(bar(1,100,101,99,100));
    expect(run.pending().map(o=>[o.id,o.stop])).toEqual([['L',105]]);
    await run.append(bar(2,104,107,103,105));
    expect(run.pending().map(o=>[o.id,o.limit])).toEqual([['X',110]]);
    await run.append(bar(3,112,114,111,113));
    expect(legs.map(l=>[l.id,l.price,l.position])).toEqual([['L',105,1],['X',112,0]]);
});
it('invalidates the session after a mismatched price acknowledgement',async()=>{
    const run=await PineTS.matchedBars(new Indicator(source),info,'1',async leg=>({...leg,price:leg.price+1}));
    await run.append(bar(1,100,101,99,100));
    await expect(run.append(bar(2,104,107,103,105))).rejects.toThrow(/confirmed virtual broker/);
    await expect(run.append(bar(3,112,114,111,113))).rejects.toThrow(/failed/);
});

it.each([
    { direction: 'short', stop: 67694.71, prices: [67694.72,67859.56,67441.18,67840], expected:67441.18 },
    { direction: 'long', stop: 77329.76, prices: [77324.27,77526.95,77162.04,77526.95], expected:77526.95 },
])('fills an intrabar risk close at the next OHLC price for $direction',async({direction,stop,prices,expected})=>{
    const program = new Indicator(`//@version=5
strategy("risk stop")
strategy.risk.max_intraday_filled_orders(1)
if bar_index == 0
    strategy.entry("entry", strategy.${direction}, qty=0.1, stop=${stop})`);
    const fills:any[]=[];
    const session=await PineTS.matchedBars(program,{...info,mintick:0.01,mincontract:0.000001},'60',async leg=>{fills.push(leg);return leg;});
    const before=prices[0];
    await session.append(bar(1,before,before,before,before));
    await session.append(bar(2,prices[0],prices[1],prices[2],prices[3]));
    expect(fills.map(f=>[f.kind,f.price])).toEqual([['open',stop],['close',expected]]);
    expect(session.position()).toBe(0);
});

it('funds the resting percent reversal and partially liquidates both sides on the original BTCUSDC ticks', async () => {
    const program = new Indicator(`//@version=5
strategy("margin", default_qty_type=strategy.percent_of_equity, default_qty_value=100, margin_long=100, margin_short=100)
upper = ta.highest(high, 5)
if not na(close[5])
    strategy.entry("buy", strategy.long, stop=upper+syminfo.mintick)
strategy.entry("sell", strategy.short, stop=ta.lowest(low,5)-syminfo.mintick)`);
    program.prop.initial_capital = 100000;
    const rows = [
        [87536.02,87728.76,87516,87694.02], [87694.02,87931,87694.01,87835.04],
        [87835.04,87977.89,87773.41,87796.98], [87796.99,87897,87710.29,87731],
        [87730.99,87734,87420.01,87466.99], [87466.99,87635.43,87466.98,87587.13],
        [87587.13,87587.14,87512,87536.03], [87536.03,87564.5,87481.68,87511.01],
        [87511.01,87685.37,87502.11,87657.28], [87657.28,87846.15,87634,87765.77],
    ];
    const executions: [string, number, number][] = [];
    const session = await PineTS.matchedBars(program, {...info, mintick:0.01, mincontract:0.000001}, '60', async leg => {
        executions.push([leg.id, Math.round(leg.signedQuantity * 1e6), leg.price]);
        return leg;
    });
    for (const [i, [o,h,l,c]] of rows.entries()) await session.append(bar(i*60,o,h,l,c));
    expect(executions).toEqual([
        ['sell', -1140328, 87694.02], ['Close position order', 24580, 87931],
        ['buy', 1115748, 87734.01], ['buy', 1140209, 87734.01], ['Close position order', -3892, 87846.15],
    ]);
});
