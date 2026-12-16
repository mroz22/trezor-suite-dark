import type { AccountType, NetworkType } from '@suite-common/wallet-config';
import {
    type AddressPrivacyAnalyzer,
    type AddressPrivacyPreset,
    createAddressPrivacyAnalyzer,
} from '@trezor/address-privacy';

const ANALYZERS_BY_PRESET: Record<AddressPrivacyPreset, AddressPrivacyAnalyzer> = {
    privacy: createAddressPrivacyAnalyzer({ preset: 'privacy' }),
    standard: createAddressPrivacyAnalyzer({ preset: 'standard' }),
};

const BITCOIN_PRESET_BY_ACCOUNT_TYPE: Partial<Record<AccountType, AddressPrivacyPreset>> = {
    coinjoin: 'privacy',
};

type ResolveAccountPrivacyAnalyzerParams = {
    networkType: NetworkType;
    accountType: AccountType;
};

export const resolveAccountPrivacyAnalyzer = ({
    networkType,
    accountType,
}: ResolveAccountPrivacyAnalyzerParams): AddressPrivacyAnalyzer | null => {
    if (networkType !== 'bitcoin') {
        return null;
    }

    const preset = BITCOIN_PRESET_BY_ACCOUNT_TYPE[accountType] ?? 'standard';

    return ANALYZERS_BY_PRESET[preset];
};
