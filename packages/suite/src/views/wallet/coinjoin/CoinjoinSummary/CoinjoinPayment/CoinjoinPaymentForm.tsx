// Suite Dark: pay in coinjoin, see docs/features/pay-in-coinjoin.md. A fork feature, so its texts are
// inline English instead of translation keys that would never be translated.
import { useState } from 'react';

import { useBitcoinAmountUnit } from '@suite/amount';
import {
    type CoinjoinPaymentError,
    createCoinjoinPaymentThunk,
    selectCoinjoinPaymentErrorByAccountKey,
} from '@suite/coinjoin';
import { Translation } from '@suite/intl';
import { selectLanguage } from '@suite/settings';
import { getNetworkDisplaySymbol } from '@suite-common/wallet-config';
import { selectAccountByKey } from '@suite-common/wallet-core';
import { type AccountKey } from '@suite-common/wallet-types';
import { asAmountUnit, unitsToSubunits } from '@suite-common/wallet-utils';
import { COINJOIN_PAYMENT_MIN_AMOUNT } from '@trezor/coinjoin';
import { Banner, Button, Column, Input, Text } from '@trezor/components';
import { useServices } from '@trezor/dependency-injection';
import { type NetworkSymbol } from '@trezor/network-module-types';
import { injectDispatch } from '@trezor/redux-utils';
import { BigNumber, getLocaleSeparators, isArrayMember } from '@trezor/utils';

import { useSelector } from '#src/hooks/suite/useSelector';

// The form shows only while the account has no payment, so it never gets PAYMENT_EXISTS.
type CoinjoinPaymentFormError = Exclude<CoinjoinPaymentError, 'PAYMENT_EXISTS'>;

const ERROR_MESSAGES: Record<CoinjoinPaymentFormError, string> = {
    COINJOIN_RUNNING: 'Stop coinjoin to add a payment.',
    NO_PRIVATE_COINS: 'Not enough private coins for a payment yet. Keep mixing and try again.',
    INVALID_ADDRESS: 'Enter a native SegWit or Taproot address of this network.',
    OWN_ADDRESS: 'This is an address of this account.',
    ADDRESS_IN_USE:
        'Your Privacy accounts already paid or are paying this address. Ask the payee for a new address.',
    INVALID_AMOUNT: 'Enter a valid amount.',
    // English number format in every language, like the rest of the text.
    AMOUNT_TOO_LOW: `The amount must be at least ${COINJOIN_PAYMENT_MIN_AMOUNT.toLocaleString('en-US')} sat.`,
    // No number, so that discreet mode keeps the balance hidden.
    AMOUNT_TOO_HIGH:
        'Your private coins cannot pay this amount with its mining fee and leave 10,000 sat in the account.',
};

// Errors of the whole form, shown before anything is typed.
const FORM_ERRORS: CoinjoinPaymentFormError[] = ['COINJOIN_RUNNING', 'NO_PRIVATE_COINS'];
const ADDRESS_ERRORS: CoinjoinPaymentFormError[] = [
    'INVALID_ADDRESS',
    'OWN_ADDRESS',
    'ADDRESS_IN_USE',
];
const AMOUNT_ERRORS: CoinjoinPaymentFormError[] = [
    'INVALID_AMOUNT',
    'AMOUNT_TOO_LOW',
    'AMOUNT_TOO_HIGH',
];

type GetAmountInSatsParams = {
    amount: string;
    symbol: NetworkSymbol;
    isInSats: boolean;
    locale: string;
};

/**
 * NaN for an amount that is not a number, which the payment refuses like a fraction of a sat.
 * Spaces are dropped, and in sats, which are whole, also the locale's thousands separator. In a
 * locale with a decimal comma, a comma is read as the decimal point when there is no point, so a
 * point in BTC is always the decimal point, also where the locale groups thousands with it.
 */
const getAmountInSats = ({ amount, symbol, isInSats, locale }: GetAmountInSatsParams) => {
    const { decimalSeparator, thousandsSeparator } = getLocaleSeparators(locale);
    const amountWithoutSpaces = amount.replace(/\s/g, '');
    const cleanAmount = isInSats
        ? amountWithoutSpaces.split(thousandsSeparator).join('')
        : amountWithoutSpaces;
    const hasDecimalComma = decimalSeparator === ',' && !cleanAmount.includes('.');
    const value = new BigNumber(hasDecimalComma ? cleanAmount.replace(',', '.') : cleanAmount);
    if (isInSats || value.isNaN()) return value.toNumber();

    return unitsToSubunits({ value: asAmountUnit(value), symbol }).toNumber();
};

type FieldErrorParams = {
    error: CoinjoinPaymentFormError | undefined;
    value: string;
    fieldErrors: CoinjoinPaymentFormError[];
};

// An error of the field, once something is typed in it.
const getFieldError = ({ error, value, fieldErrors }: FieldErrorParams) =>
    error && value.trim() && isArrayMember(error, fieldErrors) ? error : undefined;

type CoinjoinPaymentFormProps = {
    accountKey: AccountKey;
};

export const CoinjoinPaymentForm = ({ accountKey }: CoinjoinPaymentFormProps) => {
    const symbol = useSelector(state => selectAccountByKey(state, accountKey)?.symbol);
    const locale = useSelector(selectLanguage);

    const [address, setAddress] = useState('');
    const [amount, setAmount] = useState('');

    const { shouldSendInSats } = useBitcoinAmountUnit(symbol);
    const { dispatch } = useServices(injectDispatch);

    const amountInSats = symbol
        ? getAmountInSats({ amount, symbol, isInSats: !!shouldSendInSats, locale })
        : NaN;
    const paymentError = useSelector(state =>
        selectCoinjoinPaymentErrorByAccountKey(state, accountKey, {
            address,
            amount: amountInSats,
        }),
    );
    const error = paymentError === 'PAYMENT_EXISTS' ? undefined : paymentError;

    if (!symbol) {
        return null;
    }

    const handleSubmit = () =>
        dispatch(createCoinjoinPaymentThunk({ accountKey, address, amount: amountInSats }));

    const formError = error && isArrayMember(error, FORM_ERRORS) ? error : undefined;
    const addressError = getFieldError({ error, value: address, fieldErrors: ADDRESS_ERRORS });
    const amountError = getFieldError({ error, value: amount, fieldErrors: AMOUNT_ERRORS });
    const isDisabled = !!formError;

    return (
        <Column gap={12} alignItems="stretch">
            {formError ? <Banner intent="info" description={ERROR_MESSAGES[formError]} /> : null}
            <Input
                label={<Translation id="TR_RECIPIENT_ADDRESS" />}
                value={address}
                onChange={event => setAddress(event.target.value)}
                isDisabled={isDisabled}
                hasError={!!addressError}
                bottomText={addressError ? ERROR_MESSAGES[addressError] : undefined}
                data-testid="@coinjoin/payment/address"
            />
            <Input
                label={<Translation id="AMOUNT" />}
                value={amount}
                onChange={event => setAmount(event.target.value)}
                isDisabled={isDisabled}
                hasError={!!amountError}
                rightContent={
                    <Text>{shouldSendInSats ? 'sat' : getNetworkDisplaySymbol(symbol)}</Text>
                }
                bottomText={amountError ? ERROR_MESSAGES[amountError] : undefined}
                data-testid="@coinjoin/payment/amount"
            />
            <Button
                onClick={handleSubmit}
                isDisabled={!!paymentError}
                data-testid="@coinjoin/payment/add"
            >
                Add payment
            </Button>
        </Column>
    );
};
