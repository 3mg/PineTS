// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 LuxAlgo

import { Order } from '../types';
import { parseArgsForPineParams } from '../../utils';
import { whenBlocks } from '../utils';

/**
 * Cancel all pending orders — entries AND exits, as on TradingView. A strategy that cancels and
 * re-places its stop ladder every bar must not keep a stale trailing leg alive next to the new one.
 * Pine signature: strategy.cancel_all(when) → void (optional condition in v5)
 */
export function cancel_all(context: any) {
    return (...args: any[]) => {
        if (!context.strategy) {
            throw new Error('strategy.cancel_all() called before strategy() declaration');
        }
        const parsed = parseArgsForPineParams<any>(args, [['when']], { when: 'series' });
        if (parsed.when !== undefined && context.pineVersion >= 6) throw new Error('strategy.cancel_all(): when was removed in Pine v6');
        if (whenBlocks(parsed)) return;
        context.strategy.pending_orders = context.strategy.pending_orders.filter(
            (o: Order) => o.status !== 'pending',   // TradingView cancels every pending order, exit legs included
        );
    };
}
