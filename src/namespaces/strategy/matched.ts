// SPDX-License-Identifier: AGPL-3.0-only
/** A virtual host confirms each conditional fill before the script can see the changed position. */
export interface MatchedLeg {
    id: string;
    kind: 'open' | 'close';
    signedQuantity: number;
    price: number;
    position: number;
    phase: 'open' | 'intrabar' | 'close';
}
export interface MatchedHost {
    legs: MatchedLeg[];
    confirm(leg: MatchedLeg): Promise<{ signedQuantity: number; price: number; position: number }>;
}
export async function confirmMatchedLegs(host: MatchedHost) {
    for (const leg of host.legs) {
        const ack = await host.confirm({ ...leg });
        if (!ack || ![ack.price, ack.signedQuantity, ack.position].every(Number.isFinite)
            || ack.price !== leg.price || Math.abs(ack.signedQuantity - leg.signedQuantity) > 1e-10
            || Math.abs(ack.position - leg.position) > 1e-10)
            throw Error('Conditional Pine fill differs from the confirmed virtual broker');
    }
    host.legs.length = 0;
}
