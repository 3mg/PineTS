// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 LuxAlgo

import { Order } from '../types';
import { parseArgsForPineParams } from '../../utils';
import { argValue, whenBlocks } from '../utils';

/**
 * Cancel pending orders by id.
 *
 * Pine v5 accepts an optional condition as the second argument.
 */
const CANCEL_SIGNATURES = [['id', 'when']];
const CANCEL_ARGS_TYPES = { id: 'string', when: 'series' };

export function cancel(context: any) {
    return (...args: any[]) => {
        if (!context.strategy) {
            throw new Error('strategy.cancel() called before strategy() declaration');
        }
        const parsed = parseArgsForPineParams<any>(args, CANCEL_SIGNATURES, CANCEL_ARGS_TYPES);
        if (parsed.when !== undefined && context.pineVersion >= 6) throw new Error('strategy.cancel(): when was removed in Pine v6');
        if (whenBlocks(parsed)) return;
        const targetId = argValue(parsed.id);
        if (targetId === undefined || targetId === null) return;

        context.strategy.pending_orders = context.strategy.pending_orders.filter(
            (o: Order) => !(o.status === 'pending' && o.id === targetId),
        );
    };
}
