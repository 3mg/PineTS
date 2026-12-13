// SPDX-License-Identifier: AGPL-3.0-only

import { Series } from '../../../Series';
import { nonNaWindow } from '../utils/nonNaWindow';
import { CarryHistory } from '../utils/history';
import { chargeTaWork } from '../utils/assertTaLength';

export function cci(context: any) {
    return (source: any, _length: any, _callId?: string) => {
        const length = Series.from(_length).get(0);
        const series = Series.from(source);

        if (!context.taState) context.taState = {};
        const stateKey = _callId || `cci_${length}`;
        const bars: CarryHistory = (context.taState[stateKey] ??= new CarryHistory(0, undefined, true, context.executionBudget));

        const currentValue = series.get(0);
        bars.push(context.idx, currentValue, length, series, context.executionBudget);
        const mean = nonNaWindow(context, `${stateKey}_mean`, series, length);

        // Not enough data yet
        if (!mean || bars.h.size < length) {
            return NaN;
        }

        // CCI is translation invariant. Center before averaging so a small
        // residual does not disappear when added to a large price level.
        // Keep the non-na mean and the original bar window distinct.
        const anchor = mean.at(0);
        chargeTaWork(context, length, 'ta.cci');
        let centeredSum = 0;
        for (let i = 0; i < length; i++) {
            centeredSum += mean.at(i) - anchor;
        }
        const centeredMean = centeredSum / length;

        // Calculate Mean Deviation
        const values = bars.h.view(length);
        chargeTaWork(context, length, 'ta.cci');
        let sumAbsoluteDeviations = 0;
        for (let i = 0; i < length; i++) {
            sumAbsoluteDeviations += Math.abs(values[length - 1 - i] - anchor - centeredMean);
        }
        const meanDeviation = sumAbsoluteDeviations / length;

        // Avoid division by zero
        if (meanDeviation === 0) {
            return 0;
        }

        // Calculate CCI
        const cci = (currentValue - anchor - centeredMean) / (0.015 * meanDeviation);

        return context.precision(cci);
    };
}
