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

it('reads host funds and the latest update of the requested order at candle evaluation', async () => {
    const script = new Indicator(`//@version=6
strategy("Funds", process_orders_on_close=true)
if strategy.itd_order_status("L") == "None" and strategy.equity == strategy.initial_capital and strategy.itd_cash_balance() == 100
    strategy.entry("L", strategy.long, qty=math.floor(strategy.itd_free_cash() / close))
if strategy.itd_order_status("L") == "Filled" and strategy.itd_order_filled("L") == 4 and strategy.itd_order_remaining("L") == 0
    strategy.close("L")`);
    let filled = false;
    const intents: any[] = [];
    const session = await PineTS.closedBars(script, 'QA', '1', {
        positionSize: () => filled ? 4 : 0, submit: intent => intents.push(intent),
        account: () => ({initialCapital: 100, cash: filled ? 0 : 100, equity: filled ? 104 : 100, freeCash: filled ? 0 : 100}),
        order: id => id === 'L' && filled ? {status:'Filled', filled:4, remaining:0} : undefined
    });
    await session.append(bar(0, 25));
    filled = true;
    await session.append(bar(1, 26));
    expect(intents).toEqual([{kind:'entry',id:'L',direction:'long',quantity:4},{kind:'close',id:'L'}]);
});
it('accepts default next-open timing only when the host can schedule the emitted intention', async () => {
    const script = new Indicator('//@version=5\nstrategy("default timing")\nstrategy.entry("L",strategy.long,comment="long")');
    const intents = [];
    const session = await PineTS.closedBars(script,'QA','1',{
        marketTiming:'next-open',positionSize:()=>0,submit:intent=>intents.push(intent),
    });
    await session.append(bar(0,12));
    expect(intents).toEqual([{kind:'entry',id:'L',direction:'long',quantity:undefined,comment:'long'}]);
    await expect(PineTS.closedBars(script,'QA','1',{positionSize:()=>0,submit:()=>{}})
        .then(s=>s.append(bar(0,12)))).rejects.toThrow(/process_orders_on_close/);
});
