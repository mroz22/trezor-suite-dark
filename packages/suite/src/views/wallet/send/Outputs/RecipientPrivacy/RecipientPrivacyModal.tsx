import type {
    RecipientAddressType,
    RecipientPrivacyAnalysis,
    RecipientPrivacyFeedbackColor,
    RecipientPrivacyRiskLevel,
} from '@trezor/address-privacy';
import {
    Badge,
    type BadgeIntent,
    Banner,
    type BannerIntent,
    Card,
    Column,
    Divider,
    Modal,
    type ModalProps,
    Paragraph,
    Row,
    Text,
} from '@trezor/components';
import { ShieldCheckIcon, WarningCircleIcon, WarningIcon } from '@trezor/icons';

import { RecipientPrivacyFindingItem } from './RecipientPrivacyFindingItem';

const COLOR_TO_INTENT: Record<
    RecipientPrivacyFeedbackColor,
    Extract<
        BadgeIntent & BannerIntent & NonNullable<ModalProps['intent']>,
        'brand' | 'warning' | 'critical'
    >
> = {
    green: 'brand',
    orange: 'warning',
    red: 'critical',
};

const COLOR_TO_ICON: Record<RecipientPrivacyFeedbackColor, typeof ShieldCheckIcon> = {
    green: ShieldCheckIcon,
    orange: WarningIcon,
    red: WarningCircleIcon,
};

const RISK_LEVEL_LABELS: Record<RecipientPrivacyRiskLevel, string> = {
    LOW: 'Low privacy risk',
    MEDIUM: 'Medium privacy risk',
    HIGH: 'High privacy risk',
    CRITICAL: 'Critical privacy risk',
};

const RISK_LEVEL_IMPACT_NOTES: Record<RecipientPrivacyRiskLevel, string> = {
    LOW: 'This address has no prior on-chain activity. Sending here does not link your transaction to previous recipient history.',
    MEDIUM: 'Moderate exposure detected. Interacting with this address may weaken transaction privacy; consider asking the recipient for a fresh unused address.',
    HIGH: 'Significant on-chain exposure detected. Sending to a poor-privacy address links your outgoing transaction to the recipient’s existing cluster and history.',
    CRITICAL:
        'Severe privacy or compliance exposure detected. Interacting with this address links your transaction to a heavily reused, service, or sanctioned address.',
};

const ADDRESS_TYPE_LABELS: Record<Exclude<RecipientAddressType, 'unknown'>, string> = {
    p2tr: 'Taproot (P2TR)',
    p2wpkh: 'Native SegWit (P2WPKH)',
    p2wsh: 'SegWit Script (P2WSH)',
    p2sh: 'Wrapped / Script (P2SH)',
    p2pkh: 'Legacy (P2PKH)',
};

type FormatReceiveMetricParams = Pick<
    RecipientPrivacyAnalysis,
    'hasOnChainMetrics' | 'isHistoryTruncated' | 'receiveCount'
>;

const formatReceiveMetric = ({
    hasOnChainMetrics,
    isHistoryTruncated,
    receiveCount,
}: FormatReceiveMetricParams): string | number => {
    if (!hasOnChainMetrics) {
        return '—';
    }
    if (isHistoryTruncated) {
        return `${receiveCount}+`;
    }

    return receiveCount;
};

type RecipientPrivacyModalProps = {
    analysis: RecipientPrivacyAnalysis;
    onClose: () => void;
};

export const RecipientPrivacyModal = ({ analysis, onClose }: RecipientPrivacyModalProps) => {
    const intent = COLOR_TO_INTENT[analysis.color];
    const icon = COLOR_TO_ICON[analysis.color];

    return (
        <Modal
            heading="Recipient Address Privacy Analysis"
            intent={intent}
            width={600}
            isBackdropCancelable
            onCancel={onClose}
            data-testid="@send/recipient-privacy-modal"
            bottomContent={<Modal.Button onClick={onClose}>Close</Modal.Button>}
        >
            <Column gap={16}>
                <Banner
                    intent={intent}
                    icon={icon}
                    title={
                        <Row alignItems="center" gap={8} flexWrap="wrap">
                            <span>{RISK_LEVEL_LABELS[analysis.riskLevel]}</span>
                            <Badge size="small" intent={intent}>
                                {`${analysis.grade} (${analysis.score}/100)`}
                            </Badge>
                        </Row>
                    }
                    description={RISK_LEVEL_IMPACT_NOTES[analysis.riskLevel]}
                />

                <Card paddingType="small">
                    <Column gap={8}>
                        <Column gap={4}>
                            <Text typographyStyle="body-xs" intent="neutral" priority="secondary">
                                Recipient address
                            </Text>
                            <Text typographyStyle="body-sm" wordBreak="break-all">
                                {analysis.address}
                            </Text>
                        </Column>
                        <Divider />
                        <Row justifyContent="space-between" gap={16} flexWrap="wrap">
                            {analysis.addressType !== 'unknown' && (
                                <Column gap={2}>
                                    <Text
                                        typographyStyle="body-xs"
                                        intent="neutral"
                                        priority="secondary"
                                    >
                                        Address type
                                    </Text>
                                    <Text typographyStyle="body-sm-strong">
                                        {ADDRESS_TYPE_LABELS[analysis.addressType]}
                                    </Text>
                                </Column>
                            )}
                            <Column gap={2}>
                                <Text
                                    typographyStyle="body-xs"
                                    intent="neutral"
                                    priority="secondary"
                                >
                                    Transactions
                                </Text>
                                <Text typographyStyle="body-sm-strong">
                                    {analysis.hasOnChainMetrics ? analysis.txCount : '—'}
                                </Text>
                            </Column>
                            <Column gap={2}>
                                <Text
                                    typographyStyle="body-xs"
                                    intent="neutral"
                                    priority="secondary"
                                >
                                    Receives
                                </Text>
                                <Text typographyStyle="body-sm-strong">
                                    {formatReceiveMetric(analysis)}
                                </Text>
                            </Column>
                            <Column gap={2}>
                                <Text
                                    typographyStyle="body-xs"
                                    intent="neutral"
                                    priority="secondary"
                                >
                                    Current UTXOs
                                </Text>
                                <Text typographyStyle="body-sm-strong">
                                    {analysis.hasOnChainMetrics ? analysis.utxoCount : '—'}
                                </Text>
                            </Column>
                        </Row>
                        {analysis.isHistoryTruncated && (
                            <Paragraph
                                typographyStyle="body-xs"
                                intent="neutral"
                                priority="secondary"
                            >
                                Transaction-level heuristics reflect the latest 50 transactions
                                returned by the backend.
                            </Paragraph>
                        )}
                    </Column>
                </Card>

                <Column gap={8}>
                    <Text typographyStyle="body-sm-strong">Heuristic findings</Text>
                    {analysis.findings.map(finding => (
                        <RecipientPrivacyFindingItem key={finding.id} finding={finding} />
                    ))}
                </Column>
            </Column>
        </Modal>
    );
};
