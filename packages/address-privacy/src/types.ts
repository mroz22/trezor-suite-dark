export type RecipientAddressType = 'p2tr' | 'p2wpkh' | 'p2wsh' | 'p2sh' | 'p2pkh' | 'unknown';

export type RecipientPrivacySeverity = 'critical' | 'high' | 'medium' | 'low' | 'good';

export type RecipientPrivacyGrade = 'A+' | 'B' | 'C' | 'D' | 'F';

export type RecipientPrivacyRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type RecipientPrivacyFeedbackColor = 'green' | 'orange' | 'red';

export type RecipientPrivacyFindingId =
    | 'ofac-match'
    | 'fresh-unused'
    | 'single-prior-receive'
    | 'address-reuse'
    | 'batch-receive'
    | 'reuse-uncertain'
    | 'dust-detected'
    | 'many-utxos'
    | 'moderate-utxos'
    | 'utxo-clean'
    | 'address-type-p2tr'
    | 'address-type-p2wpkh'
    | 'address-type-p2wsh'
    | 'address-type-p2sh'
    | 'address-type-p2pkh'
    | 'spending-high-volume'
    | 'spending-never-spent'
    | 'spending-many-counterparties'
    | 'recurring-payment'
    | 'high-activity';

export type RecipientPrivacyFinding = {
    id: RecipientPrivacyFindingId;
    severity: RecipientPrivacySeverity;
    scoreImpact: number;
    params?: {
        txCount?: number;
        receiveCount?: number;
        outputCount?: number;
        utxoCount?: number;
        dustCount?: number;
        totalDustSats?: number;
        counterpartyCount?: number;
        recurringCount?: number;
        maxFrequency?: number;
    };
};

export type RecipientAddressTxInput = {
    addresses: string[];
    valueSats: number;
    isCoinbase: boolean;
};

export type RecipientAddressTxOutput = {
    addresses: string[];
    valueSats: number;
    isOpReturn: boolean;
};

export type RecipientAddressTx = {
    txid: string;
    inputs: RecipientAddressTxInput[];
    outputs: RecipientAddressTxOutput[];
};

export type RecipientAddressUtxo = {
    valueSats: number;
};

export type RecipientAddressData = {
    address: string;
    txCount: number;
    unconfirmedTxCount: number;
    utxos: RecipientAddressUtxo[];
    transactions: RecipientAddressTx[];
    isHistoryTruncated?: boolean;
    hasOnChainMetrics?: boolean;
};

export type RecipientPrivacyAnalysis = {
    address: string;
    addressType: RecipientAddressType;
    score: number;
    grade: RecipientPrivacyGrade;
    riskLevel: RecipientPrivacyRiskLevel;
    color: RecipientPrivacyFeedbackColor;
    txCount: number;
    receiveCount: number;
    utxoCount: number;
    isHistoryTruncated: boolean;
    hasOnChainMetrics: boolean;
    findings: RecipientPrivacyFinding[];
};

export const ALL_ADDRESS_PRIVACY_CHECKS = [
    'ofac',
    'addressReuse',
    'addressType',
    'utxoHygiene',
    'spendingPatterns',
    'recurringPayments',
    'activityVolume',
] as const;

export type AddressPrivacyCheckId = (typeof ALL_ADDRESS_PRIVACY_CHECKS)[number];

export const STANDARD_ACCOUNT_PRIVACY_CHECKS = [
    'addressReuse',
] as const satisfies readonly AddressPrivacyCheckId[];

export const PRIVACY_ACCOUNT_PRIVACY_CHECKS = ALL_ADDRESS_PRIVACY_CHECKS;

export type AddressPrivacyPreset = 'privacy' | 'standard';

export type AddressPrivacyAnalyzerConfig =
    | {
          preset: AddressPrivacyPreset;
          checks?: never;
      }
    | {
          checks: readonly AddressPrivacyCheckId[];
          preset?: never;
      };

export type AddressPrivacyAnalyzer = {
    readonly enabledChecks: ReadonlySet<AddressPrivacyCheckId>;
    readonly hasCheck: (checkId: AddressPrivacyCheckId) => boolean;
    readonly analyze: (data: RecipientAddressData) => RecipientPrivacyAnalysis;
};
