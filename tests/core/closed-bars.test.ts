import {expect,it} from 'vitest';
import {Indicator,PineTS} from '../../src';
const bar = (i:number,close:number) => ({openTime:i*60000,closeTime:(i+1)*60000-1,open:close,high:close,low:close,close,volume:10});
it('evaluates a causal average once per finished candle',async()=>{
    const s=await PineTS.closedBars(new Indicator('//@version=6\nindicator("m")\nplot(ta.sma(close,2),"avg")'),'QA','1');
    for(const [i,c] of [1,3,7].entries()) {
        const plots=await s.append(bar(i,c));
        const v=plots.avg.data.at(-1).value;
        if(i===0)expect(Number.isNaN(v)).toBe(true);else expect(v).toBe([0,2,5][i]);
    }
    await expect(s.append(bar(2,9))).rejects.toThrow('out-of-order');
});
it('uses externally confirmed position on every bar, including a refused entry',async()=>{
    const script=new Indicator('//@version=6\nstrategy("s",process_orders_on_close=true)\nif strategy.position_size == 0\n    strategy.entry("L",strategy.long,qty=2)\nelse\n    strategy.close("L")');
    let size=0;const orders:any[]=[];
    const s=await PineTS.closedBars(script,'QA','1',{positionSize:()=>size,submit:intent=>orders.push(intent)});
    await s.append(bar(0,1)); await s.append(bar(1,4)); size=1; await s.append(bar(2,3));
    expect(orders).toEqual([{kind:'entry',id:'L',direction:'long',quantity:2},{kind:'entry',id:'L',direction:'long',quantity:2},{kind:'close',id:'L'}]);
});
it('refuses next-open or limit executions on a close-market broker', async()=>{
    for(const [declaration,order,error] of [
        ['strategy("s")','strategy.entry("L",strategy.long)','process_orders_on_close'],
        ['strategy("s",process_orders_on_close=true)','strategy.entry("L",strategy.long,limit=2)','order argument'],
    ]){
        const orders:any[]=[];
        const s=await PineTS.closedBars(new Indicator('//@version=5\n'+declaration+'\n'+order),'QA','1',
            {positionSize:()=>0,submit:v=>orders.push(v)});
        await expect(s.append(bar(0,3))).rejects.toThrow(error);
        expect(orders).toEqual([]);
    }
});
