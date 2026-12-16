import type {
    RecipientPrivacyFinding,
    RecipientPrivacyFindingId,
    RecipientPrivacySeverity,
} from '@trezor/address-privacy';
import {
    Badge,
    type BadgeIntent,
    Card,
    Column,
    Icon,
    Paragraph,
    Row,
    Text,
} from '@trezor/components';
import { CheckCircleIcon, InfoIcon, WarningCircleIcon, WarningIcon } from '@trezor/icons';

type FindingParams = NonNullable<RecipientPrivacyFinding['params']>;

type FindingCopy = {
    title: string;
    description: string;
    recommendation: string;
};

const SEVERITY_INTENT: Record<RecipientPrivacySeverity, BadgeIntent> = {
    critical: 'critical',
    high: 'critical',
    medium: 'warning',
    low: 'neutral',
    good: 'brand',
};

const SEVERITY_ICON: Record<RecipientPrivacySeverity, typeof WarningCircleIcon> = {
    critical: WarningCircleIcon,
    high: WarningCircleIcon,
    medium: WarningIcon,
    low: InfoIcon,
    good: CheckCircleIcon,
};

const FINDING_COPY: Record<RecipientPrivacyFindingId, (params: FindingParams) => FindingCopy> = {
    'ofac-match': () => ({
        title: 'OFAC sanctioned address',
        description: 'This address matches an entry on the local U.S. Treasury OFAC SDN list.',
        recommendation:
            'Do not send funds to sanctioned addresses without verifying legal obligations.',
    }),
    'fresh-unused': () => ({
        title: 'Fresh unused address',
        description: 'No prior on-chain transactions or UTXOs were found for this address.',
        recommendation: 'Single-use addresses preserve privacy for both sender and recipient.',
    }),
    'single-prior-receive': ({ txCount = 1 }) => ({
        title: `Already received funds once (${txCount} tx)`,
        description:
            'This address already has an incoming transaction. Sending here will create address reuse and link your payment to its previous activity.',
        recommendation: 'Ask the recipient for a fresh, unused address if possible.',
    }),
    'address-reuse': ({ txCount = 2, receiveCount = 2 }) => ({
        title: `Address reused across ${txCount} transactions`,
        description: `This address has already received funds multiple times (${receiveCount}+ receives). Every payment to it is trivially clustered by chain surveillance.`,
        recommendation:
            'Avoid sending to reused addresses; request a fresh address from the recipient.',
    }),
    'batch-receive': ({ outputCount = 2 }) => ({
        title: `Multiple outputs in one transaction (${outputCount} outputs)`,
        description:
            'This address received multiple outputs inside a single transaction, typically a batched withdrawal. Sending here will reuse an already funded address.',
        recommendation: 'Ask the recipient for a fresh address before sending another payment.',
    }),
    'reuse-uncertain': ({ txCount = 0 }) => ({
        title: `Incomplete receive history (${txCount} transactions)`,
        description:
            'The address has prior transactions, though full receive counts were not present in the fetched page.',
        recommendation: 'Treat active addresses as previously used and request a fresh one.',
    }),
    'dust-detected': ({ dustCount = 1, totalDustSats = 0 }) => ({
        title: `${dustCount} dust UTXO(s) detected (${totalDustSats} sats)`,
        description:
            'Tiny UTXOs below 1,000 sats can be surveillance dusting attacks designed to link inputs when spent together.',
        recommendation:
            'Warn the recipient not to spend dust UTXOs alongside regular funds, or request a fresh address.',
    }),
    'many-utxos': ({ utxoCount = 0 }) => ({
        title: `Large UTXO set (${utxoCount} UTXOs)`,
        description:
            'Holding many UTXOs on one address increases future common-input-ownership clustering when consolidated.',
        recommendation: 'Prefer sending to a fresh single-use address.',
    }),
    'moderate-utxos': ({ utxoCount = 0 }) => ({
        title: `Multiple UTXOs on one address (${utxoCount} UTXOs)`,
        description:
            'Multiple unspent outputs sit on the same address and will likely be linked when spent together.',
        recommendation: 'Use a fresh address to avoid adding another UTXO to this cluster.',
    }),
    'utxo-clean': () => ({
        title: 'Clean UTXO hygiene',
        description: 'No dust outputs or excessive UTXO accumulation detected.',
        recommendation: 'Still prefer fresh addresses for new payments.',
    }),
    'address-type-p2tr': () => ({
        title: 'Taproot address (P2TR)',
        description:
            'Modern Bech32m format where single-sig and complex scripts look identical on-chain when key-path spent.',
        recommendation: 'Strong script-type privacy, especially when paired with a Taproot sender.',
    }),
    'address-type-p2wpkh': () => ({
        title: 'Native SegWit address (P2WPKH)',
        description:
            'Widely used Bech32 format that blends into the largest modern Bitcoin anonymity set.',
        recommendation: 'Good script-type choice for standard transactions.',
    }),
    'address-type-p2wsh': () => ({
        title: 'SegWit script address (P2WSH)',
        description:
            'Identifies a multisig or custom script setup, narrowing the wallet fingerprint compared to P2WPKH or P2TR.',
        recommendation: 'Consider Taproot multisig if script privacy matters for future setups.',
    }),
    'address-type-p2sh': () => ({
        title: 'Wrapped / script address (P2SH)',
        description:
            'Older script/wrapped SegWit format that stands out from modern native SegWit and Taproot traffic.',
        recommendation:
            'Ask whether the recipient supports native SegWit (bc1q) or Taproot (bc1p).',
    }),
    'address-type-p2pkh': () => ({
        title: 'Legacy address (P2PKH)',
        description:
            'Legacy 1… addresses represent a small fraction of modern outputs, creating script-type fingerprinting and higher fees.',
        recommendation: 'Ask the recipient for a native SegWit (bc1q) or Taproot (bc1p) address.',
    }),
    'spending-high-volume': ({ txCount = 0 }) => ({
        title: `High historical volume (${txCount} transactions)`,
        description:
            'Addresses with 100+ transactions typically belong to services, exchanges, or public donation endpoints.',
        recommendation: 'Expect your payment to be associated with a heavily monitored cluster.',
    }),
    'spending-never-spent': () => ({
        title: 'No outgoing spends yet',
        description:
            'Funds on this address have not been spent yet, so its public key and spending script remain unrevealed.',
        recommendation: 'Avoid sending a second payment before or after it is spent.',
    }),
    'spending-many-counterparties': ({ counterpartyCount = 0 }) => ({
        title: `Transacted with ${counterpartyCount}+ distinct counterparties`,
        description:
            'Broad counterparty exposure increases the likelihood that chain analytics has attributed this cluster.',
        recommendation: 'Request a fresh address not tied to previous counterparties.',
    }),
    'recurring-payment': ({ recurringCount = 1, maxFrequency = 2 }) => ({
        title: `Recurring payment pattern (${recurringCount} repeated counterparties, up to ${maxFrequency}×)`,
        description:
            'Repeated transactions between the same counterparties expose an ongoing relationship on-chain.',
        recommendation: 'Use a fresh address for every recurring transfer.',
    }),
    'high-activity': ({ txCount = 0 }) => ({
        title: `High address activity (${txCount} transactions)`,
        description:
            'Elevated transaction counts suggest a merchant, exchange, or shared deposit address where all senders are linkable.',
        recommendation: 'Request a dedicated single-use address if privacy is required.',
    }),
};

const formatImpact = (scoreImpact: number): string => {
    if (scoreImpact > 0) return `+${scoreImpact}`;

    return `${scoreImpact}`;
};

type RecipientPrivacyFindingItemProps = {
    finding: RecipientPrivacyFinding;
};

export const RecipientPrivacyFindingItem = ({ finding }: RecipientPrivacyFindingItemProps) => {
    const copy = FINDING_COPY[finding.id](finding.params ?? {});
    const intent = SEVERITY_INTENT[finding.severity];
    const icon = SEVERITY_ICON[finding.severity];

    return (
        <Card paddingType="small">
            <Column gap={8}>
                <Row justifyContent="space-between" alignItems="center" gap={12}>
                    <Row alignItems="center" gap={8}>
                        <Icon as={icon} size={16} intent={intent} />
                        <Text typographyStyle="body-md-strong">{copy.title}</Text>
                    </Row>
                    {finding.scoreImpact !== 0 && (
                        <Badge size="small" intent={intent}>
                            {formatImpact(finding.scoreImpact)}
                        </Badge>
                    )}
                </Row>
                <Paragraph typographyStyle="body-sm" intent="neutral" priority="secondary">
                    {copy.description}
                </Paragraph>
                <Paragraph typographyStyle="body-sm" intent="neutral" priority="primary">
                    {copy.recommendation}
                </Paragraph>
            </Column>
        </Card>
    );
};
