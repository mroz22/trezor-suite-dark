import { useEffect, useState } from 'react';

import { selectHasExperimentalFeature } from '@suite/settings';
import { injectAddressValidator } from '@suite-common/networks';
import type { AccountKey } from '@suite-common/wallet-types';
import {
    type AddressPrivacyAnalyzer,
    type RecipientPrivacyAnalysis,
    isOfacSanctionedAddress,
} from '@trezor/address-privacy';
import { TrezorBlockchain } from '@trezor/blockchain-core';
import { asCoinSymbol } from '@trezor/connect-common';
import { useServices } from '@trezor/dependency-injection';
import type { NetworkSymbol } from '@trezor/network-module-types';
import { getWeakRandomId } from '@trezor/utils';

import { useSelector } from '#src/hooks/suite/useSelector';

import { mapAccountInfoToRecipientAddressData } from './mapAccountInfoToRecipientAddressData';

const ANALYSIS_DEBOUNCE_MS = 400;
const ANALYSIS_PAGE_SIZE = 50;

// Each account gets its own opaque BackendManager identity so recipient lookups never share the
// default socket across accounts and carry no account descriptor or deviceState in backend events.
// In Suite Desktop, each distinct WebSocket automatically receives its own random Tor circuit.
const recipientPrivacyIdentities = new Map<AccountKey, string>();

export const getRecipientPrivacyIdentity = (accountKey: AccountKey): string => {
    const existing = recipientPrivacyIdentities.get(accountKey);
    if (existing) {
        return existing;
    }

    const identity = `recipient-privacy-${getWeakRandomId(16)}`;
    recipientPrivacyIdentities.set(accountKey, identity);

    return identity;
};

export type RecipientPrivacyState =
    | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'offline' }
    | { status: 'error' }
    | { status: 'success'; analysis: RecipientPrivacyAnalysis };

type FetchRecipientPrivacyAnalysisParams = {
    address: string;
    symbol: NetworkSymbol;
    identity: string;
    analyzer: AddressPrivacyAnalyzer;
};

const fetchRecipientPrivacyAnalysis = async ({
    address,
    symbol,
    identity,
    analyzer,
}: FetchRecipientPrivacyAnalysisParams): Promise<RecipientPrivacyState> => {
    try {
        const result = await TrezorBlockchain.getAccountInfo({
            descriptor: address,
            coin: asCoinSymbol(symbol),
            identity,
            details: 'txs',
            pageSize: ANALYSIS_PAGE_SIZE,
        });

        if (!result.success) {
            return { status: 'error' };
        }

        const data = mapAccountInfoToRecipientAddressData(address, result.payload);

        return {
            status: 'success',
            analysis: analyzer.analyze(data),
        };
    } catch {
        return { status: 'error' };
    }
};

type UseRecipientPrivacyAnalysisParams = {
    accountKey: AccountKey;
    recipientAddress: string | undefined;
    symbol: NetworkSymbol;
    analyzer: AddressPrivacyAnalyzer | null;
    isOnline: boolean;
    hasAddressError: boolean;
};

export const useRecipientPrivacyAnalysis = ({
    accountKey,
    recipientAddress,
    symbol,
    analyzer,
    isOnline,
    hasAddressError,
}: UseRecipientPrivacyAnalysisParams): RecipientPrivacyState => {
    const isExperimentalFeatureEnabled = useSelector(
        selectHasExperimentalFeature('recipient-privacy-check'),
    );
    const { addressValidator } = useServices(injectAddressValidator);
    const [state, setState] = useState<RecipientPrivacyState>({ status: 'idle' });

    const isAddressValid =
        !!recipientAddress && addressValidator.isAddressValid(symbol, recipientAddress);

    useEffect(() => {
        if (
            !isExperimentalFeatureEnabled ||
            !analyzer ||
            hasAddressError ||
            !recipientAddress ||
            !isAddressValid
        ) {
            setState({ status: 'idle' });

            return;
        }

        if (analyzer.hasCheck('ofac') && isOfacSanctionedAddress(recipientAddress)) {
            setState({
                status: 'success',
                analysis: analyzer.analyze({
                    address: recipientAddress,
                    txCount: 0,
                    unconfirmedTxCount: 0,
                    utxos: [],
                    transactions: [],
                    hasOnChainMetrics: false,
                }),
            });

            return;
        }

        if (!isOnline) {
            setState({ status: 'offline' });

            return;
        }

        let isCancelled = false;
        const identity = getRecipientPrivacyIdentity(accountKey);
        setState({ status: 'loading' });

        const timerId = setTimeout(() => {
            void fetchRecipientPrivacyAnalysis({
                address: recipientAddress,
                symbol,
                identity,
                analyzer,
            }).then(nextState => {
                if (!isCancelled) {
                    setState(nextState);
                }
            });
        }, ANALYSIS_DEBOUNCE_MS);

        return () => {
            isCancelled = true;
            clearTimeout(timerId);
        };
    }, [
        accountKey,
        analyzer,
        hasAddressError,
        isAddressValid,
        isExperimentalFeatureEnabled,
        isOnline,
        recipientAddress,
        symbol,
    ]);

    return state;
};
