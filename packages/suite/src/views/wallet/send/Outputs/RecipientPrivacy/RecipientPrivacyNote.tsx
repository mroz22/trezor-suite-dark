import { useState } from 'react';

import type {
    RecipientPrivacyAnalysis,
    RecipientPrivacyFeedbackColor,
    RecipientPrivacyRiskLevel,
} from '@trezor/address-privacy';
import { BottomText, Icon, type IconIntent, Row, Spinner, TextButton } from '@trezor/components';
import { InfoIcon, ShieldCheckIcon, WarningCircleIcon, WarningIcon } from '@trezor/icons';

import { RecipientPrivacyModal } from './RecipientPrivacyModal';
import type { RecipientPrivacyState } from './useRecipientPrivacyAnalysis';

const DATA_TEST_ID = '@send/address/recipient-privacy-note';

const COLOR_TO_ICON_INTENT: Record<RecipientPrivacyFeedbackColor, IconIntent> = {
    green: 'brand',
    orange: 'warning',
    red: 'critical',
};

const COLOR_TO_ICON: Record<RecipientPrivacyFeedbackColor, typeof ShieldCheckIcon> = {
    green: ShieldCheckIcon,
    orange: WarningIcon,
    red: WarningCircleIcon,
};

const RISK_SUMMARY_PREFIX: Record<RecipientPrivacyRiskLevel, string> = {
    LOW: 'Good recipient privacy — fresh unused address',
    MEDIUM: 'Moderate privacy risk — sending here may reduce your privacy',
    HIGH: 'High privacy risk — exposed recipient address',
    CRITICAL: 'Critical privacy risk — heavily exposed recipient address',
};

const formatRiskSummary = ({ riskLevel, grade, score }: RecipientPrivacyAnalysis): string =>
    `${RISK_SUMMARY_PREFIX[riskLevel]} (${grade}, ${score}/100).`;

type RecipientPrivacyNoteProps = {
    state: RecipientPrivacyState;
};

export const RecipientPrivacyNote = ({ state }: RecipientPrivacyNoteProps) => {
    const [openedForAddress, setOpenedForAddress] = useState<string | null>(null);

    switch (state.status) {
        case 'idle':
            return null;
        case 'loading':
            return (
                <BottomText iconComponent={<Spinner size={16} />} data-testid={DATA_TEST_ID}>
                    Analyzing recipient address privacy…
                </BottomText>
            );
        case 'offline':
            return (
                <BottomText icon={InfoIcon} data-testid={DATA_TEST_ID}>
                    Recipient privacy check unavailable offline.
                </BottomText>
            );
        case 'error':
            return (
                <BottomText icon={InfoIcon} data-testid={DATA_TEST_ID}>
                    Could not fetch recipient address history for privacy check.
                </BottomText>
            );
        case 'success': {
            const { analysis } = state;
            const icon = COLOR_TO_ICON[analysis.color];
            const iconIntent = COLOR_TO_ICON_INTENT[analysis.color];
            const isModalOpen = openedForAddress === analysis.address;

            return (
                <>
                    <BottomText
                        iconComponent={<Icon as={icon} size={16} intent={iconIntent} />}
                        data-testid={DATA_TEST_ID}
                    >
                        <Row alignItems="center" gap={6} flexWrap="wrap">
                            <span>{formatRiskSummary(analysis)}</span>
                            <TextButton
                                size="small"
                                intent="neutral"
                                isUnderlined
                                data-testid="@send/address/recipient-privacy-details-button"
                                onClick={() => setOpenedForAddress(analysis.address)}
                            >
                                View analysis
                            </TextButton>
                        </Row>
                    </BottomText>
                    {isModalOpen && (
                        <RecipientPrivacyModal
                            analysis={analysis}
                            onClose={() => setOpenedForAddress(null)}
                        />
                    )}
                </>
            );
        }
    }
};
