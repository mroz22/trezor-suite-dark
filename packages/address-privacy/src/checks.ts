import { normalizeBitcoinAddress } from './ofacAddresses';
import type {
    AddressPrivacyCheckId,
    RecipientAddressData,
    RecipientAddressTx,
    RecipientAddressType,
    RecipientPrivacyFinding,
    RecipientPrivacySeverity,
} from './types';

const DUST_THRESHOLD_SATS = 1000;

const addressesMatch = (a: string, b: string): boolean =>
    normalizeBitcoinAddress(a) === normalizeBitcoinAddress(b);

export const getRecipientAddressType = (address: string): RecipientAddressType => {
    const lower = address.toLowerCase();

    if (lower.startsWith('bc1p') || lower.startsWith('tb1p') || lower.startsWith('bcrt1p')) {
        return 'p2tr';
    }
    if (lower.startsWith('bc1q') || lower.startsWith('tb1q') || lower.startsWith('bcrt1q')) {
        // P2WPKH addresses are ~42 chars (44 on regtest), P2WSH are ~62 chars (64 on regtest).
        return lower.length > 50 ? 'p2wsh' : 'p2wpkh';
    }
    if (address.startsWith('3') || address.startsWith('2')) {
        return 'p2sh';
    }
    if (address.startsWith('1') || address.startsWith('m') || address.startsWith('n')) {
        return 'p2pkh';
    }

    return 'unknown';
};

// Lightweight CoinJoin heuristic so counterparty and recurring-payment checks do not penalize CoinJoin txs.
const isLikelyCoinJoinTx = (tx: RecipientAddressTx): boolean => {
    const spendableOutputs = tx.outputs.filter(
        output => !output.isOpReturn && output.valueSats > 0,
    );
    if (tx.inputs.length < 3 || spendableOutputs.length < 3) {
        return false;
    }

    const valueCounts = new Map<number, number>();
    for (const output of spendableOutputs) {
        valueCounts.set(output.valueSats, (valueCounts.get(output.valueSats) ?? 0) + 1);
    }

    return [...valueCounts.values()].some(count => count >= 2);
};

export type AddressActivityContext = {
    address: string;
    addressType: RecipientAddressType;
    txCount: number;
    utxos: RecipientAddressData['utxos'];
    transactions: RecipientAddressTx[];
    isHistoryTruncated: boolean;
    receiveTxCount: number;
    spendTxCount: number;
    fundedOutputCount: number;
    receiveCount: number;
};

type BuildAddressActivityContextParams = {
    address: string;
    addressType: RecipientAddressType;
    txCount: number;
    utxos: RecipientAddressData['utxos'];
    transactions: RecipientAddressTx[];
    isHistoryTruncated: boolean;
};

export const buildAddressActivityContext = ({
    address,
    addressType,
    txCount,
    utxos,
    transactions,
    isHistoryTruncated,
}: BuildAddressActivityContextParams): AddressActivityContext => {
    let receiveTxCount = 0;
    let spendTxCount = 0;
    let fundedOutputCount = 0;

    for (const tx of transactions) {
        const receivedInTx = tx.outputs.filter(output =>
            output.addresses.some(addr => addressesMatch(addr, address)),
        );
        if (receivedInTx.length > 0) {
            receiveTxCount += 1;
            fundedOutputCount += receivedInTx.length;
        }

        const spentInTx = tx.inputs.some(input =>
            input.addresses.some(addr => addressesMatch(addr, address)),
        );
        if (spentInTx) {
            spendTxCount += 1;
        }
    }

    let receiveCount = receiveTxCount;
    if (txCount === 0 && utxos.length === 0) {
        receiveCount = 0;
    } else if (receiveTxCount <= 1) {
        if (isHistoryTruncated || (receiveTxCount === 0 && txCount > 2)) {
            receiveCount = receiveTxCount;
        } else if (txCount <= 1 && fundedOutputCount > 1) {
            receiveCount = 1;
        } else {
            receiveCount = Math.max(receiveTxCount, 1);
        }
    }

    return {
        address,
        addressType,
        txCount,
        utxos,
        transactions,
        isHistoryTruncated,
        receiveTxCount,
        spendTxCount,
        fundedOutputCount,
        receiveCount,
    };
};

const checkAddressType = (ctx: AddressActivityContext): RecipientPrivacyFinding[] => {
    switch (ctx.addressType) {
        case 'p2tr':
            return [{ id: 'address-type-p2tr', severity: 'good', scoreImpact: 0 }];
        case 'p2wpkh':
            return [{ id: 'address-type-p2wpkh', severity: 'good', scoreImpact: 0 }];
        case 'p2wsh':
            return [{ id: 'address-type-p2wsh', severity: 'low', scoreImpact: -2 }];
        case 'p2sh':
            return [{ id: 'address-type-p2sh', severity: 'medium', scoreImpact: -3 }];
        case 'p2pkh':
            return [{ id: 'address-type-p2pkh', severity: 'medium', scoreImpact: -5 }];
        case 'unknown':
            return [];
    }
};

const checkAddressReuse = (ctx: AddressActivityContext): RecipientPrivacyFinding[] => {
    const { txCount, utxos, receiveTxCount, fundedOutputCount, isHistoryTruncated } = ctx;

    if (txCount === 0 && utxos.length === 0) {
        return [{ id: 'fresh-unused', severity: 'good', scoreImpact: 0 }];
    }

    if (receiveTxCount <= 1) {
        if (isHistoryTruncated || (receiveTxCount === 0 && txCount > 2)) {
            return [
                {
                    id: 'reuse-uncertain',
                    severity: 'medium',
                    scoreImpact: isHistoryTruncated || txCount >= 20 ? -25 : -15,
                    params: { txCount },
                },
            ];
        }

        if (txCount <= 1 && fundedOutputCount > 1) {
            return [
                {
                    id: 'batch-receive',
                    severity: 'medium',
                    scoreImpact: -15,
                    params: { outputCount: fundedOutputCount },
                },
            ];
        }

        return [
            {
                id: 'single-prior-receive',
                severity: 'medium',
                scoreImpact: -15,
                params: { txCount, receiveCount: Math.max(receiveTxCount, 1) },
            },
        ];
    }

    const effectiveTxCount = Math.max(txCount, receiveTxCount);
    let scoreImpact = -70;
    if (effectiveTxCount >= 1000) {
        scoreImpact = -93;
    } else if (effectiveTxCount >= 100) {
        scoreImpact = -92;
    } else if (effectiveTxCount >= 50) {
        scoreImpact = -90;
    } else if (effectiveTxCount >= 10) {
        scoreImpact = -88;
    } else if (effectiveTxCount >= 5) {
        scoreImpact = -84;
    } else if (effectiveTxCount >= 3) {
        scoreImpact = -78;
    }

    return [
        {
            id: 'address-reuse',
            severity: 'critical',
            scoreImpact,
            params: { txCount: effectiveTxCount, receiveCount: receiveTxCount },
        },
    ];
};

const checkUtxoHygiene = (ctx: AddressActivityContext): RecipientPrivacyFinding[] => {
    const { utxos } = ctx;
    if (utxos.length === 0) {
        return [];
    }

    const findings: RecipientPrivacyFinding[] = [];
    const dustUtxos = utxos.filter(utxo => utxo.valueSats < DUST_THRESHOLD_SATS);

    if (dustUtxos.length > 0) {
        const totalDustSats = dustUtxos.reduce((sum, utxo) => sum + utxo.valueSats, 0);
        findings.push({
            id: 'dust-detected',
            severity: dustUtxos.length >= 3 ? 'high' : 'medium',
            scoreImpact: dustUtxos.length >= 3 ? -8 : -5,
            params: { dustCount: dustUtxos.length, totalDustSats },
        });
    }

    if (utxos.length >= 20) {
        findings.push({
            id: 'many-utxos',
            severity: 'medium',
            scoreImpact: -3,
            params: { utxoCount: utxos.length },
        });
    } else if (utxos.length >= 5) {
        findings.push({
            id: 'moderate-utxos',
            severity: 'low',
            scoreImpact: -2,
            params: { utxoCount: utxos.length },
        });
    }

    if (findings.length === 0) {
        findings.push({ id: 'utxo-clean', severity: 'good', scoreImpact: 2 });
    }

    return findings;
};

const checkSpendingPatterns = (ctx: AddressActivityContext): RecipientPrivacyFinding[] => {
    const { address, addressType, txCount, receiveCount, spendTxCount, transactions } = ctx;
    const findings: RecipientPrivacyFinding[] = [];

    if (txCount >= 100) {
        findings.push({
            id: 'spending-high-volume',
            severity: 'medium',
            scoreImpact: -3,
            params: { txCount },
        });
    }

    if (spendTxCount === 0 && receiveCount > 0) {
        findings.push({ id: 'spending-never-spent', severity: 'good', scoreImpact: 2 });
    }

    if (transactions.length > 0 && spendTxCount > 0) {
        const counterparties = new Set<string>();

        for (const tx of transactions) {
            const isSender = tx.inputs.some(input =>
                input.addresses.some(addr => addressesMatch(addr, address)),
            );
            if (!isSender || isLikelyCoinJoinTx(tx)) {
                continue;
            }

            const outputAddrs = tx.outputs.flatMap(output =>
                output.isOpReturn
                    ? []
                    : output.addresses.filter(addr => !addressesMatch(addr, address)),
            );

            const [addr0, addr1] = outputAddrs;
            if (outputAddrs.length === 2 && addr0 && addr1) {
                const type0 = getRecipientAddressType(addr0);
                const type1 = getRecipientAddressType(addr1);
                if (type0 === addressType && type1 !== addressType) {
                    counterparties.add(normalizeBitcoinAddress(addr1));
                } else if (type1 === addressType && type0 !== addressType) {
                    counterparties.add(normalizeBitcoinAddress(addr0));
                } else {
                    counterparties.add(normalizeBitcoinAddress(addr0));
                    counterparties.add(normalizeBitcoinAddress(addr1));
                }
            } else {
                for (const addr of outputAddrs) {
                    counterparties.add(normalizeBitcoinAddress(addr));
                }
            }
        }

        if (counterparties.size >= 20) {
            findings.push({
                id: 'spending-many-counterparties',
                severity: 'medium',
                scoreImpact: -2,
                params: { counterpartyCount: counterparties.size },
            });
        }
    }

    return findings;
};

const checkRecurringPayments = (ctx: AddressActivityContext): RecipientPrivacyFinding[] => {
    const { address, transactions } = ctx;
    if (transactions.length < 2) {
        return [];
    }

    const senderCounts = new Map<string, number>();
    const receiverCounts = new Map<string, number>();

    for (const tx of transactions) {
        if (isLikelyCoinJoinTx(tx)) {
            continue;
        }

        const isReceiver = tx.outputs.some(output =>
            output.addresses.some(addr => addressesMatch(addr, address)),
        );
        if (isReceiver) {
            const txSenders = new Set<string>();
            for (const input of tx.inputs) {
                if (input.isCoinbase) continue;
                for (const addr of input.addresses) {
                    if (!addressesMatch(addr, address)) {
                        txSenders.add(normalizeBitcoinAddress(addr));
                    }
                }
            }
            for (const key of txSenders) {
                senderCounts.set(key, (senderCounts.get(key) ?? 0) + 1);
            }
        }

        const isSender = tx.inputs.some(
            input =>
                !input.isCoinbase && input.addresses.some(addr => addressesMatch(addr, address)),
        );
        if (isSender) {
            const txReceivers = new Set<string>();
            for (const output of tx.outputs) {
                if (output.isOpReturn) continue;
                for (const addr of output.addresses) {
                    if (!addressesMatch(addr, address)) {
                        txReceivers.add(normalizeBitcoinAddress(addr));
                    }
                }
            }
            for (const key of txReceivers) {
                receiverCounts.set(key, (receiverCounts.get(key) ?? 0) + 1);
            }
        }
    }

    const recurringReceive = [...senderCounts.values()].filter(count => count >= 2);
    const recurringSend = [...receiverCounts.values()].filter(count => count >= 2);
    const recurringCount = recurringReceive.length + recurringSend.length;

    if (recurringCount === 0) {
        return [];
    }

    const maxFrequency = Math.max(...recurringReceive, ...recurringSend);
    let severity: RecipientPrivacySeverity = 'medium';
    let scoreImpact = -5;
    if (maxFrequency >= 10) {
        severity = 'critical';
        scoreImpact = -10;
    } else if (maxFrequency >= 4) {
        severity = 'high';
        scoreImpact = -7;
    }

    return [
        {
            id: 'recurring-payment',
            severity,
            scoreImpact,
            params: { recurringCount, maxFrequency },
        },
    ];
};

const checkActivityVolume = (ctx: AddressActivityContext): RecipientPrivacyFinding[] => {
    const { txCount, receiveCount } = ctx;

    if (txCount >= 1000) {
        return [
            {
                id: 'high-activity',
                severity: 'critical',
                scoreImpact: -8,
                params: { txCount, receiveCount },
            },
        ];
    }
    if (txCount >= 100) {
        return [
            {
                id: 'high-activity',
                severity: 'high',
                scoreImpact: -5,
                params: { txCount, receiveCount },
            },
        ];
    }
    if (txCount >= 20) {
        return [
            {
                id: 'high-activity',
                severity: 'medium',
                scoreImpact: -3,
                params: { txCount, receiveCount },
            },
        ];
    }

    return [];
};

export type OnChainPrivacyCheckId = Exclude<AddressPrivacyCheckId, 'ofac'>;

export const ON_CHAIN_PRIVACY_CHECK_ORDER: readonly OnChainPrivacyCheckId[] = [
    'addressReuse',
    'addressType',
    'utxoHygiene',
    'spendingPatterns',
    'recurringPayments',
    'activityVolume',
];

export const ON_CHAIN_PRIVACY_CHECKS: Record<
    OnChainPrivacyCheckId,
    (ctx: AddressActivityContext) => RecipientPrivacyFinding[]
> = {
    addressReuse: checkAddressReuse,
    addressType: checkAddressType,
    utxoHygiene: checkUtxoHygiene,
    spendingPatterns: checkSpendingPatterns,
    recurringPayments: checkRecurringPayments,
    activityVolume: checkActivityVolume,
};
