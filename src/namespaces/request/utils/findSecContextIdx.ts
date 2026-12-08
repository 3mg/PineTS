// SPDX-License-Identifier: AGPL-3.0-only

export function findSecContextIdx(
    myOpenTime: number,
    myCloseTime: number,
    openTime: number[],
    closeTime: number[],
    lookahead: boolean = false,
    isRealtime: boolean = false
): number {
    // Historical lookahead_off publishes at the higher bar's actual close.
    // Between sessions (or after the final archived close) retain that value.
    const times = lookahead || isRealtime ? openTime : closeTime;
    const cutoff = lookahead || isRealtime ? myOpenTime : myCloseTime;
    let start = 0, end = times.length;
    while (start < end) {
        const middle = start + Math.floor((end - start) / 2);
        if (times[middle] <= cutoff) start = middle + 1;
        else end = middle;
    }
    return start - 1;
}
