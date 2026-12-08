// SPDX-License-Identifier: AGPL-3.0-only
import { Series } from '../../Series';
import { extractCallsiteId, isNamedArgsBag } from '../utils';
import { parseStrategyOptions } from './utils';

export type MarketIntent = ({kind: 'entry'; id: string; direction: 'long' | 'short'; quantity?: number} | {kind: 'close'; id: string}) & {comment?:string};
export interface CloseBroker {
    marketTiming?: 'close' | 'next-open';
    positionSize(): number;
    account?(): {initialCapital: number; equity: number; cash: number; freeCash: number};
    order?(id: string): {status:'Accepted'|'PartiallyFilled'|'Filled'|'Cancelled'|'Rejected'; filled:number; remaining:number} | undefined;
    submit(intent: MarketIntent): void;
}

function orderArgs(args: any[], names: string[], namedOnly: string[] = []): Record<string, any> {
    extractCallsiteId(args);
    const result: Record<string, any> = Object.create(null);
    for (const [index, arg] of args.entries()) {
        const fields = isNamedArgsBag(arg) ? Object.entries(arg) : [[names[index], arg]];
        for (const [key, value] of fields) {
            if ((!names.includes(key) && !(isNamedArgsBag(arg) && namedOnly.includes(key))) || Object.hasOwn(result, key)) throw Error('Unsupported external broker order argument: ' + key);
            result[key] = value instanceof Series ? value.get(0) : value;
        }
    }
    if (typeof result.id !== 'string' || !result.id.length) throw Error('Expected an entry ID');
    return result;
}

/** Market intents only. No simulated position, balances or fills are created. */
export function closeBrokerNamespace(original: any, broker: CloseBroker) {
    function account() {
        if (!broker.account) throw Error('External broker does not provide an account snapshot');
        return broker.account();
    }
    function order(args: any[]) {
        if (!broker.order) throw Error('External broker does not provide order updates');
        return broker.order(orderArgs(args, ['id']).id);
    }
    const methods = Object.assign(Object.create(null), {
        param: original.param, long: original.long, short: original.short,
        any: (...args: any[]) => {
            const options = parseStrategyOptions(args);
            const onClose = broker.marketTiming !== 'next-open';
            if ((options.process_orders_on_close === true) !== onClose)
                throw Error('External broker requires process_orders_on_close=' + onClose);
            for (const key of Object.keys(options)) {
                if (!['title','shorttitle','overlay','process_orders_on_close'].includes(key))
                    throw Error('Unsupported external broker strategy option: ' + key);
            }
        },
        position_size: () => broker.positionSize(),
        equity: () => account().equity,
        initial_capital: () => account().initialCapital,
        itd_cash_balance: () => account().cash,
        itd_free_cash: () => account().freeCash,
        itd_order_status: (...args: any[]) => order(args)?.status ?? 'None',
        itd_order_filled: (...args: any[]) => order(args)?.filled ?? 0,
        itd_order_remaining: (...args: any[]) => order(args)?.remaining ?? 0,
        entry: (...args: any[]) => {
            const {id,direction,qty,comment} = orderArgs(args, ['id','direction','qty'], ['comment']);
            if (!['long','short'].includes(direction) || (qty !== undefined && (!Number.isFinite(qty) || qty <= 0)))
                throw Error('Invalid external broker entry');
            broker.submit({kind:'entry',id,direction,quantity:qty,...(comment !== undefined && {comment})});
        },
        close: (...args: any[]) => {
            const {id,comment} = orderArgs(args, ['id'], ['comment']);
            broker.submit({kind:'close',id,...(comment !== undefined && {comment})});
        }
    });
    return new Proxy(methods, {get(target, key) {
        if (typeof key !== 'string') return undefined;
        if (!Object.hasOwn(target, key)) throw Error('Unsupported external broker strategy.' + String(key));
        return target[key];
    }});
}
