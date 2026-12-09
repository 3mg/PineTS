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
