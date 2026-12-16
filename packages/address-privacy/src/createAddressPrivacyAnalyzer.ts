import {
    ON_CHAIN_PRIVACY_CHECKS,
    ON_CHAIN_PRIVACY_CHECK_ORDER,
    buildAddressActivityContext,
    getRecipientAddressType,
} from './checks';
import { isOfacSanctionedAddress } from './ofacAddresses';
import {
    type AddressPrivacyAnalyzer,
    type AddressPrivacyAnalyzerConfig,
    type AddressPrivacyCheckId,
    type AddressPrivacyPreset,
    PRIVACY_ACCOUNT_PRIVACY_CHECKS,
    type RecipientAddressData,
    type RecipientPrivacyAnalysis,
    type RecipientPrivacyFeedbackColor,
    type RecipientPrivacyFinding,
    type RecipientPrivacyGrade,
    type RecipientPrivacyRiskLevel,
    type RecipientPrivacySeverity,
    STANDARD_ACCOUNT_PRIVACY_CHECKS,
} from './types';

const ADDRESS_BASE_SCORE = 93;
const MIN_SCORE = 0;
const MAX_SCORE = 100;

const SEVERITY_ORDER: Record<RecipientPrivacySeverity, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
    good: 4,
};

const PRESET_CHECKS: Record<AddressPrivacyPreset, readonly AddressPrivacyCheckId[]> = {
    privacy: PRIVACY_ACCOUNT_PRIVACY_CHECKS,
    standard: STANDARD_ACCOUNT_PRIVACY_CHECKS,
};

const scoreToGrade = (score: number): RecipientPrivacyGrade => {
    if (score >= 90) return 'A+';
    if (score >= 75) return 'B';
    if (score >= 50) return 'C';
    if (score >= 25) return 'D';

    return 'F';
};

type ResolveRiskLevelParams = {
    grade: RecipientPrivacyGrade;
    findings: RecipientPrivacyFinding[];
};

type ResolveRiskLevelResult = {
    riskLevel: RecipientPrivacyRiskLevel;
    color: RecipientPrivacyFeedbackColor;
};

const resolveRiskLevel = ({ grade, findings }: ResolveRiskLevelParams): ResolveRiskLevelResult => {
    const hasCriticalFinding = findings.some(
        finding => finding.severity === 'critical' && finding.scoreImpact < 0,
    );
    const hasHighFinding = findings.some(
        finding => finding.severity === 'high' && finding.scoreImpact < 0,
    );
    const hasMediumFinding = findings.some(
        finding =>
            (finding.severity === 'medium' && finding.scoreImpact < 0) ||
            finding.id === 'address-type-p2wsh',
    );

    if (grade === 'F' || hasCriticalFinding) {
        return { riskLevel: 'CRITICAL', color: 'red' };
    }

    if (hasHighFinding || grade === 'D') {
        return { riskLevel: 'HIGH', color: 'red' };
    }

    if (hasMediumFinding || grade === 'C') {
        return { riskLevel: 'MEDIUM', color: 'orange' };
    }

    return { riskLevel: 'LOW', color: 'green' };
};

const resolveConfiguredChecks = (
    config: AddressPrivacyAnalyzerConfig,
): readonly AddressPrivacyCheckId[] => {
    if ('checks' in config && config.checks !== undefined) {
        return config.checks;
    }

    return PRESET_CHECKS[config.preset];
};

export const createAddressPrivacyAnalyzer = (
    config: AddressPrivacyAnalyzerConfig = { preset: 'privacy' },
): AddressPrivacyAnalyzer => {
    const enabledChecks: ReadonlySet<AddressPrivacyCheckId> = new Set(
        resolveConfiguredChecks(config),
    );
    const hasCheck = (checkId: AddressPrivacyCheckId): boolean => enabledChecks.has(checkId);

    const analyze = (data: RecipientAddressData): RecipientPrivacyAnalysis => {
        const {
            address,
            utxos,
            transactions,
            isHistoryTruncated = false,
            hasOnChainMetrics = true,
        } = data;
        const addressType = hasCheck('addressType') ? getRecipientAddressType(address) : 'unknown';
        const txCount = Math.max(data.txCount + data.unconfirmedTxCount, transactions.length);

        if (hasCheck('ofac') && isOfacSanctionedAddress(address)) {
            return {
                address,
                addressType,
                score: 0,
                grade: 'F',
                riskLevel: 'CRITICAL',
                color: 'red',
                txCount,
                receiveCount: 0,
                utxoCount: utxos.length,
                isHistoryTruncated,
                hasOnChainMetrics,
                findings: [{ id: 'ofac-match', severity: 'critical', scoreImpact: -100 }],
            };
        }

        const context = buildAddressActivityContext({
            address,
            addressType,
            txCount,
            utxos,
            transactions,
            isHistoryTruncated,
        });

        const findings: RecipientPrivacyFinding[] = [];
        for (const checkId of ON_CHAIN_PRIVACY_CHECK_ORDER) {
            if (enabledChecks.has(checkId)) {
                findings.push(...ON_CHAIN_PRIVACY_CHECKS[checkId](context));
            }
        }

        const totalImpact = findings.reduce((sum, finding) => sum + finding.scoreImpact, 0);
        const score = Math.max(MIN_SCORE, Math.min(MAX_SCORE, ADDRESS_BASE_SCORE + totalImpact));
        const grade = scoreToGrade(score);
        const { riskLevel, color } = resolveRiskLevel({ grade, findings });

        const sortedFindings = findings.toSorted((a, b) => {
            const severityDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
            if (severityDiff !== 0) return severityDiff;

            return Math.abs(b.scoreImpact) - Math.abs(a.scoreImpact);
        });

        return {
            address,
            addressType,
            score,
            grade,
            riskLevel,
            color,
            txCount,
            receiveCount: context.receiveCount,
            utxoCount: utxos.length,
            isHistoryTruncated,
            hasOnChainMetrics,
            findings: sortedFindings,
        };
    };

    return {
        enabledChecks,
        hasCheck,
        analyze,
    };
};

const defaultPrivacyAnalyzer = createAddressPrivacyAnalyzer({ preset: 'privacy' });

export const analyzeRecipientAddress = (data: RecipientAddressData): RecipientPrivacyAnalysis =>
    defaultPrivacyAnalyzer.analyze(data);
