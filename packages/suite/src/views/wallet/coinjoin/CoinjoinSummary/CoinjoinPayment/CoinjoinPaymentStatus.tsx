// Suite Dark: pay in coinjoin, see docs/features/pay-in-coinjoin.md. A fork feature, so its texts are
// inline English instead of translation keys that would never be translated.
import { FormattedCryptoAmount } from '@suite/amount';
import {
    type CoinjoinPaymentStatus as CoinjoinPaymentStatusType,
    cancelCoinjoinPaymentThunk,
    restoreCoinjoinSessionThunk,
    selectCoinjoinPaymentByAccountKey,
    selectCoinjoinPaymentStatusByAccountKey,
    selectCoinjoinSessionBlockerByAccountKey,
    selectIsAnySessionInCriticalPhase,
} from '@suite/coinjoin';
import { HiddenPlaceholder } from '@suite/discreet-mode';
import { Translation } from '@suite/intl';
import { selectAccountByKey } from '@suite-common/wallet-core';
import { type AccountKey } from '@suite-common/wallet-types';
import { formatNetworkAmount } from '@suite-common/wallet-utils';
import { Button, Column, InfoItem, Paragraph, Row, Text } from '@trezor/components';
import { useServices } from '@trezor/dependency-injection';
import { injectDispatch } from '@trezor/redux-utils';

import { useSelector } from '#src/hooks/suite/useSelector';

const LABEL_WIDTH = 160;

const STATUS_MESSAGES: Record<CoinjoinPaymentStatusType, string> = {
    paid: 'Paid.',
    cancelled:
        'The reserved coin is mixed in the next coinjoin round; start coinjoin if it is not running. Until then an earlier attempt may still confirm and you cannot add a new payment.',
    sending: 'Sent in a coinjoin transaction, waiting for confirmation.',
    blocked:
        'The coordinator refused this payment, most likely because the address was already used. Cancel it and ask the payee for a new address.',
    unavailable:
        'This wallet must be remembered, without auto-eject, on a Trezor that supports coinjoin payments. Until then the payment waits.',
    paused: 'Coinjoin is paused. Resume it to continue; your Trezor shows the payment for approval.',
    'needs-restart': 'Stop coinjoin and start it again to approve this payment on your Trezor.',
    paying: 'Paying in the current coinjoin round. Keep Suite open and your Trezor connected.',
    waiting:
        'Waiting for a coinjoin round. Start coinjoin, or keep it running, with Suite open and your Trezor connected.',
};

const CANCELLABLE_STATUSES: CoinjoinPaymentStatusType[] = [
    'waiting',
    'paying',
    'paused',
    'needs-restart',
    'blocked',
    'unavailable',
];

type CoinjoinPaymentStatusProps = {
    accountKey: AccountKey;
};

export const CoinjoinPaymentStatus = ({ accountKey }: CoinjoinPaymentStatusProps) => {
    const payment = useSelector(state => selectCoinjoinPaymentByAccountKey(state, accountKey));
    const status = useSelector(state => selectCoinjoinPaymentStatusByAccountKey(state, accountKey));
    const symbol = useSelector(state => selectAccountByKey(state, accountKey)?.symbol);
    const isCriticalPhase = useSelector(selectIsAnySessionInCriticalPhase);
    const sessionBlocker = useSelector(state =>
        selectCoinjoinSessionBlockerByAccountKey(state, accountKey),
    );

    const { dispatch } = useServices(injectDispatch);

    if (!payment || !status || !symbol) {
        return null;
    }

    // The only restore that may show the payment on the device.
    const handleResume = () =>
        dispatch(restoreCoinjoinSessionThunk(accountKey, { isUserAction: true }));
    const handleCancel = () => dispatch(cancelCoinjoinPaymentThunk(accountKey));

    const isResumeShown = status === 'paused';
    const isCancelShown = CANCELLABLE_STATUSES.includes(status);
    const isDismissShown = status === 'paid';
    // The note asks to cancel; the cancelled status carries its own warning. While a round carries
    // the payment, Cancel waits for the round to end and the round's own signed attempt would read
    // as an earlier one; the note returns if the round fails.
    const hasEarlierAttempt =
        isCancelShown && status !== 'paying' && payment.attemptTxids.length > 0;

    return (
        <Column gap={12} alignItems="stretch">
            <InfoItem
                direction="row"
                labelWidth={LABEL_WIDTH}
                label={<Translation id="TR_RECIPIENT_ADDRESS" />}
            >
                <Text wordBreak="break-all">
                    <HiddenPlaceholder>{payment.address}</HiddenPlaceholder>
                </Text>
            </InfoItem>
            <InfoItem direction="row" labelWidth={LABEL_WIDTH} label={<Translation id="AMOUNT" />}>
                <FormattedCryptoAmount
                    value={formatNetworkAmount(String(payment.amount), symbol)}
                    networkSymbol={symbol}
                />
            </InfoItem>
            <Paragraph typographyStyle="body-sm" data-testid="@coinjoin/payment/status">
                {STATUS_MESSAGES[status]}
            </Paragraph>
            {hasEarlierAttempt && (
                <Paragraph intent="neutral" priority="secondary" typographyStyle="body-sm">
                    An earlier attempt may still confirm until the reserved coin is spent. If
                    coinjoin stopped because the coordinator misbehaved, cancel the payment.
                </Paragraph>
            )}
            <Row gap={8} justifyContent="flex-end">
                {isResumeShown && (
                    <Button
                        size="small"
                        onClick={handleResume}
                        isDisabled={isCriticalPhase || !!sessionBlocker}
                    >
                        <Translation id="TR_RESUME" />
                    </Button>
                )}
                {isCancelShown && (
                    <Button
                        size="small"
                        intent="neutral"
                        priority="secondary"
                        onClick={handleCancel}
                        isDisabled={isCriticalPhase}
                    >
                        <Translation id="TR_CANCEL" />
                    </Button>
                )}
                {isDismissShown && (
                    <Button
                        size="small"
                        intent="neutral"
                        priority="secondary"
                        onClick={handleCancel}
                        isDisabled={isCriticalPhase}
                    >
                        <Translation id="TR_DISMISS" />
                    </Button>
                )}
            </Row>
        </Column>
    );
};
