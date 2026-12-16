import '@suite-common/test-utils/globalOverrides';

import { act } from '@testing-library/react';

import { type SuiteSettingsRootState, suiteSettingsInitialState } from '@suite/settings';
import { mockAddressValidator } from '@suite-common/address/mocks';
import { type AddressValidatorDep } from '@suite-common/networks';
import { mockNetworksState } from '@suite-common/networks/mocks';
import { createTestCompositionRoot } from '@suite-common/test-utils';
import type { AccountType, NetworkType } from '@suite-common/wallet-config';
import { mockAccountKey } from '@suite-common/wallet-types/mocks';
import { TrezorBlockchain } from '@trezor/blockchain-core';
import { asNetworkSymbol } from '@trezor/network-module-types';
import { type WithServices } from '@trezor/redux-utils';

import { renderHookWithProviders } from '#src/support/test-utils/hooksHelper';

import { resolveAccountPrivacyAnalyzer } from './resolveAccountPrivacyAnalyzer';
import { useRecipientPrivacyAnalysis } from './useRecipientPrivacyAnalysis';

const btcSymbol = asNetworkSymbol('btc');
const PRIVACY_ACCOUNT_KEY = mockAccountKey({ symbol: btcSymbol, descriptor: 'descPrivacy' });
const STANDARD_ACCOUNT_KEY = mockAccountKey({ symbol: btcSymbol, descriptor: 'descStandard' });
const LEGACY_P2PKH = '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2';
const OFAC_ADDR = '12QtD5BFwRsdNsAZY76UVE1xyCGNTojH9h';

type RenderAnalysisHookParams = {
    accountKey?: typeof PRIVACY_ACCOUNT_KEY;
    isExperimentalEnabled: boolean;
    accountType?: AccountType;
    networkType?: NetworkType;
    recipientAddress?: string | undefined;
};

const renderAnalysisHook = ({
    accountKey = PRIVACY_ACCOUNT_KEY,
    isExperimentalEnabled,
    accountType = 'coinjoin',
    networkType = 'bitcoin',
    recipientAddress = LEGACY_P2PKH,
}: RenderAnalysisHookParams) => {
    const preloadedState: SuiteSettingsRootState & {
        networks: ReturnType<typeof mockNetworksState>;
    } = {
        suiteSettings: {
            ...suiteSettingsInitialState,
            experimental: isExperimentalEnabled ? ['recipient-privacy-check'] : undefined,
        },
        networks: mockNetworksState([btcSymbol]),
    };

    const { services } = createTestCompositionRoot<
        WithServices<{ networks: AddressValidatorDep }>,
        typeof preloadedState
    >({
        preloadedState,
        reducer: (state = preloadedState) => state,
        services: () => ({
            networks: { addressValidator: mockAddressValidator({ isAddressValid: () => true }) },
        }),
    });

    const analyzer = resolveAccountPrivacyAnalyzer({ networkType, accountType });

    return renderHookWithProviders(services, () =>
        useRecipientPrivacyAnalysis({
            accountKey,
            recipientAddress,
            symbol: btcSymbol,
            analyzer,
            isOnline: true,
            hasAddressError: false,
        }),
    );
};

describe('useRecipientPrivacyAnalysis', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => {
        jest.useRealTimers();
        jest.restoreAllMocks();
    });

    it('makes no backend request when experimental feature is off, analyzer is null, or OFAC matches locally', async () => {
        const spy = jest.spyOn(TrezorBlockchain, 'getAccountInfo');

        const { result: disabled } = await renderAnalysisHook({ isExperimentalEnabled: false });
        const { result: nonUtxo } = await renderAnalysisHook({
            isExperimentalEnabled: true,
            networkType: 'ethereum',
            accountType: 'normal',
        });
        const { result: ofac } = await renderAnalysisHook({
            isExperimentalEnabled: true,
            accountType: 'coinjoin',
            recipientAddress: OFAC_ADDR,
        });

        act(() => {
            jest.advanceTimersByTime(500);
        });

        expect(disabled.current.status).toBe('idle');
        expect(nonUtxo.current.status).toBe('idle');
        expect(ofac.current).toMatchObject({
            status: 'success',
            analysis: { riskLevel: 'CRITICAL', color: 'red', hasOnChainMetrics: false },
        });
        expect(spy).not.toHaveBeenCalled();
    });

    it('runs resolved account analyzer over isolated opaque per-account identities', async () => {
        const spy = jest.spyOn(TrezorBlockchain, 'getAccountInfo').mockResolvedValue({
            success: true,
            payload: {
                descriptor: LEGACY_P2PKH,
                balance: '0',
                availableBalance: '0',
                empty: true,
                history: { total: 0, unconfirmed: 0, transactions: [] },
                utxo: [],
            },
        });

        const { result: privacyResult } = await renderAnalysisHook({
            accountKey: PRIVACY_ACCOUNT_KEY,
            isExperimentalEnabled: true,
            accountType: 'coinjoin',
        });
        await act(async () => {
            jest.advanceTimersByTime(400);
            await Promise.resolve();
        });

        const { result: standardResult } = await renderAnalysisHook({
            accountKey: STANDARD_ACCOUNT_KEY,
            isExperimentalEnabled: true,
            accountType: 'normal',
        });
        await act(async () => {
            jest.advanceTimersByTime(400);
            await Promise.resolve();
        });

        const firstIdentity = spy.mock.calls[0]?.[0]?.identity;
        const secondIdentity = spy.mock.calls[1]?.[0]?.identity;
        expect(firstIdentity).toMatch(/^recipient-privacy-[a-zA-Z0-9]+$/);
        expect(firstIdentity).not.toBe(secondIdentity);
        expect(firstIdentity).not.toContain('descPrivacy');
        expect(secondIdentity).not.toContain('descStandard');

        expect(privacyResult.current).toMatchObject({
            status: 'success',
            analysis: { color: 'orange', addressType: 'p2pkh', hasOnChainMetrics: true },
        });
        expect(standardResult.current).toMatchObject({
            status: 'success',
            analysis: { color: 'green', addressType: 'unknown', hasOnChainMetrics: true },
        });
    });
});
