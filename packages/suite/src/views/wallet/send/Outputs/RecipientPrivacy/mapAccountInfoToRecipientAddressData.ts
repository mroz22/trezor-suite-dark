import type { RecipientAddressData } from '@trezor/address-privacy';
import type { AccountInfo, Utxo } from '@trezor/blockchain-link-types';

const parseSats = (value: string | undefined): number => {
    if (value === undefined) return 0;
    const parsed = Number(value);

    return Number.isFinite(parsed) ? parsed : 0;
};

export const mapAccountInfoToRecipientAddressData = (
    address: string,
    info: AccountInfo & { utxo?: Utxo[] },
): RecipientAddressData => {
    const transactions = (info.history.transactions ?? []).map(tx => ({
        txid: tx.txid,
        inputs: tx.details.vin.map(vin => ({
            addresses: vin.addresses ?? [],
            valueSats: parseSats(vin.value),
            isCoinbase: !!vin.coinbase,
        })),
        outputs: tx.details.vout.map(vout => ({
            addresses: vout.addresses ?? [],
            valueSats: parseSats(vout.value),
            isOpReturn: !vout.isAddress,
        })),
    }));

    const utxos = (info.utxo ?? []).map(utxo => ({
        valueSats: parseSats(utxo.amount),
    }));

    const totalTxs = info.history.total + info.history.unconfirmed;

    return {
        address,
        txCount: info.history.total,
        unconfirmedTxCount: info.history.unconfirmed,
        utxos,
        transactions,
        isHistoryTruncated: totalTxs > transactions.length,
    };
};
