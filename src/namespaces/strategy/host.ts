// SPDX-License-Identifier: AGPL-3.0-only
import { Series } from '../../Series';
import { extractCallsiteId, isNamedArgsBag } from '../utils';
import { parseStrategyOptions } from './utils';

export type MarketIntent = {kind: 'entry'; id: string; direction: 'long' | 'short'; quantity?: number} | {kind: 'close'; id: string};
export interface CloseBroker {
    positionSize(): number;
    submit(intent: MarketIntent): void;
}

function orderArgs(args: any[], names: string[]): Record<string, any> {
    extractCallsiteId(args);
    const result: Record<string, any> = Object.create(null);
    for (const [index, arg] of args.entries()) {
        const fields = isNamedArgsBag(arg) ? Object.entries(arg) : [[names[index], arg]];
        for (const [key, value] of fields) {
            if (!names.includes(key) || Object.hasOwn(result, key)) throw Error('Unsupported external broker order argument: ' + key);
            result[key] = value instanceof Series ? value.get(0) : value;
        }
    }
    if (typeof result.id !== 'string' || !result.id.length) throw Error('Expected an entry ID');
    return result;
}

/** Market intents only. No simulated position, balances or fills are created. */
export function closeBrokerNamespace(original: any, broker: CloseBroker) {
    const methods = Object.assign(Object.create(null), {
        param: original.param, long: original.long, short: original.short,
        any: (...args: any[]) => {
            const options = parseStrategyOptions(args);
            if (options.process_orders_on_close !== true) throw Error('External close broker requires process_orders_on_close=true');
            for (const key of Object.keys(options)) {
                if (!['title','shorttitle','overlay','process_orders_on_close'].includes(key))
                    throw Error('Unsupported external broker strategy option: ' + key);
            }
        },
        position_size: () => broker.positionSize(),
        entry: (...args: any[]) => {
            const {id,direction,qty} = orderArgs(args, ['id','direction','qty']);
            if (!['long','short'].includes(direction) || (qty !== undefined && (!Number.isFinite(qty) || qty <= 0)))
                throw Error('Invalid external broker entry');
            broker.submit({kind:'entry',id,direction,quantity:qty});
        },
        close: (...args: any[]) => broker.submit({kind:'close',id:orderArgs(args,['id']).id})
    });
    return new Proxy(methods, {get(target, key) {
        if (typeof key !== 'string') return undefined;
        if (!Object.hasOwn(target, key)) throw Error('Unsupported external broker strategy.' + String(key));
        return target[key];
    }});
}
