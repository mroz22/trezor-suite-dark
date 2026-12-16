import { createAddressPrivacyAnalyzer } from './createAddressPrivacyAnalyzer';
import type { RecipientAddressData, RecipientAddressTx } from './types';

const FRESH_BECH32 = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const FRESH_TAPROOT = 'bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr';
const LEGACY_P2PKH = '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2';
const P2SH_ADDR = '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy';
const P2WSH_ADDR = 'bc1qrp33g0q5c5txsp9arysrx4k6zdkfs4nce4xj0gdcccefvpysxf3qccfmv3';
const OFAC_ADDR = '12QtD5BFwRsdNsAZY76UVE1xyCGNTojH9h';

const makeTx = (
    txid: string,
    inputs: string[],
    outputs: Array<{ addr: string; sats: number }>,
): RecipientAddressTx => ({
    txid,
    inputs: inputs.map(addr => ({ addresses: [addr], valueSats: 100_000, isCoinbase: false })),
    outputs: outputs.map(o => ({ addresses: [o.addr], valueSats: o.sats, isOpReturn: false })),
});

const baseData = (
    address: string,
    overrides: Partial<RecipientAddressData> = {},
): RecipientAddressData => ({
    address,
    txCount: 0,
    unconfirmedTxCount: 0,
    utxos: [],
    transactions: [],
    ...overrides,
});

describe('createAddressPrivacyAnalyzer', () => {
    it('evaluates privacy preset across fresh, prior-use, truncated, reused, dust and OFAC cases', () => {
        const analyzer = createAddressPrivacyAnalyzer({ preset: 'privacy' });

        const fresh = analyzer.analyze(baseData(FRESH_BECH32));
        expect({ color: fresh.color, risk: fresh.riskLevel, grade: fresh.grade }).toEqual({
            color: 'green',
            risk: 'LOW',
            grade: 'A+',
        });

        const singleReceive = analyzer.analyze(
            baseData(FRESH_BECH32, {
                txCount: 1,
                transactions: [
                    makeTx('tx1', [LEGACY_P2PKH], [{ addr: FRESH_BECH32, sats: 50_000 }]),
                ],
            }),
        );
        const batchReceive = analyzer.analyze(
            baseData(FRESH_BECH32, {
                txCount: 1,
                transactions: [
                    makeTx(
                        'tx-batch',
                        [LEGACY_P2PKH],
                        [
                            { addr: FRESH_BECH32, sats: 25_000 },
                            { addr: FRESH_BECH32, sats: 35_000 },
                        ],
                    ),
                ],
            }),
        );
        const truncatedSpends = analyzer.analyze(
            baseData(FRESH_BECH32, {
                txCount: 60,
                isHistoryTruncated: true,
                transactions: [
                    makeTx('tx-s1', [FRESH_BECH32], [{ addr: P2SH_ADDR, sats: 40_000 }]),
                ],
            }),
        );
        expect(singleReceive.color).toBe('orange');
        expect(batchReceive.grade).toBe('B');
        expect(truncatedSpends.grade).not.toBe('A+');
        expect(truncatedSpends.score).toBeLessThan(singleReceive.score);

        const reused = analyzer.analyze(
            baseData(FRESH_BECH32, {
                txCount: 2,
                transactions: [
                    makeTx('tx1', [LEGACY_P2PKH], [{ addr: FRESH_BECH32, sats: 50_000 }]),
                    makeTx('tx2', [P2SH_ADDR], [{ addr: FRESH_BECH32, sats: 60_000 }]),
                ],
            }),
        );
        expect({
            color: reused.color,
            risk: reused.riskLevel,
            top: reused.findings[0]?.id,
        }).toEqual({ color: 'red', risk: 'CRITICAL', top: 'address-reuse' });

        const dusted = analyzer.analyze(
            baseData(FRESH_BECH32, {
                txCount: 1,
                utxos: [{ valueSats: 546 }, { valueSats: 546 }, { valueSats: 546 }],
                transactions: [makeTx('tx1', [LEGACY_P2PKH], [{ addr: FRESH_BECH32, sats: 546 }])],
            }),
        );
        expect(dusted.riskLevel).toBe('HIGH');

        const ofac = analyzer.analyze(baseData(OFAC_ADDR, { hasOnChainMetrics: false }));
        expect({
            score: ofac.score,
            risk: ofac.riskLevel,
            metrics: ofac.hasOnChainMetrics,
        }).toEqual({ score: 0, risk: 'CRITICAL', metrics: false });
    });

    it('counts recurring counterparties once per transaction and ignores CoinJoin rounds', () => {
        const analyzer = createAddressPrivacyAnalyzer({ preset: 'privacy' });

        const consolidatedSingleReceive = analyzer.analyze(
            baseData(FRESH_BECH32, {
                txCount: 2,
                transactions: [
                    makeTx(
                        'tx-fund',
                        [LEGACY_P2PKH, LEGACY_P2PKH, LEGACY_P2PKH],
                        [{ addr: FRESH_BECH32, sats: 150_000 }],
                    ),
                    makeTx('tx-spend', [FRESH_BECH32], [{ addr: P2SH_ADDR, sats: 149_000 }]),
                ],
            }),
        );
        expect(consolidatedSingleReceive.findings.map(f => f.id)).not.toContain(
            'recurring-payment',
        );

        const coinjoinRound = (id: string) =>
            makeTx(
                id,
                [LEGACY_P2PKH, P2SH_ADDR, P2WSH_ADDR],
                [
                    { addr: FRESH_BECH32, sats: 100_000 },
                    { addr: FRESH_TAPROOT, sats: 100_000 },
                    { addr: P2SH_ADDR, sats: 50_000 },
                ],
            );
        const coinjoinOnly = analyzer.analyze(
            baseData(FRESH_BECH32, {
                txCount: 2,
                transactions: [coinjoinRound('cj-1'), coinjoinRound('cj-2')],
            }),
        );
        expect(coinjoinOnly.findings.map(f => f.id)).not.toContain('recurring-payment');

        const realRecurring = analyzer.analyze(
            baseData(FRESH_BECH32, {
                txCount: 2,
                transactions: [
                    makeTx('tx1', [LEGACY_P2PKH], [{ addr: FRESH_BECH32, sats: 50_000 }]),
                    makeTx('tx2', [LEGACY_P2PKH], [{ addr: FRESH_BECH32, sats: 60_000 }]),
                ],
            }),
        );
        expect(realRecurring.findings.map(f => f.id)).toContain('recurring-payment');
    });

    it('restricts executed checks to the configured factory preset or custom check list', () => {
        const standardAnalyzer = createAddressPrivacyAnalyzer({ preset: 'standard' });
        expect(standardAnalyzer.hasCheck('addressReuse')).toBe(true);
        expect(standardAnalyzer.hasCheck('addressType')).toBe(false);
        expect(standardAnalyzer.hasCheck('ofac')).toBe(false);

        // Without 'addressType' or 'ofac', a fresh legacy or OFAC address is judged strictly on reuse.
        const freshLegacy = standardAnalyzer.analyze(baseData(LEGACY_P2PKH));
        expect({ color: freshLegacy.color, findings: freshLegacy.findings.map(f => f.id) }).toEqual(
            { color: 'green', findings: ['fresh-unused'] },
        );
        expect(standardAnalyzer.analyze(baseData(OFAC_ADDR)).color).toBe('green');

        const reusedLegacy = standardAnalyzer.analyze(
            baseData(LEGACY_P2PKH, {
                txCount: 2,
                transactions: [
                    makeTx('tx1', [P2SH_ADDR], [{ addr: LEGACY_P2PKH, sats: 50_000 }]),
                    makeTx('tx2', [FRESH_BECH32], [{ addr: LEGACY_P2PKH, sats: 60_000 }]),
                ],
            }),
        );
        expect(reusedLegacy.color).toBe('red');

        const customAnalyzer = createAddressPrivacyAnalyzer({ checks: ['utxoHygiene'] });
        const customResult = customAnalyzer.analyze(
            baseData(LEGACY_P2PKH, { utxos: [{ valueSats: 546 }] }),
        );
        expect(customResult.findings.map(f => f.id)).toEqual(['dust-detected']);
    });
});
