import { getLiquidityClue } from '@trezor/coinjoin-analysis';
import { selectInputsForRoundWithYields as selectUtxosForRound } from '@trezor/coinjoin-strategy';
import type { Logger } from '@trezor/logger';
import { arrayPartition, arrayToDictionary } from '@trezor/utils';
import { secureRandom } from '@trezor/wabisabi-crypto';

import {
    ROUND_MIN_OUTPUT_AMOUNT_SANITY,
    ROUND_SELECTION_MAX_OUTPUTS,
    ROUND_SELECTION_REGISTRATION_OFFSET,
} from '../../constants';
import { RoundPhase, SessionPhase, WabiSabiProtocolErrorCode } from '../../enums';
import type { AliceGenerator, AliceShape } from '../../types/alice';
import type { CoinjoinRoundParameters } from '../../types/coordinator';
import type { CoinjoinPrisonShape } from '../../types/prison';
import type {
    CoinjoinRoundGenerator,
    CoinjoinRoundOptions,
    CoinjoinRoundShape,
} from '../../types/round';
import { getInputSize, getOutputSize } from '../../utils/coordinatorUtils';
import { getInputRegistrationEnd, isRoundIdMatching } from '../../utils/roundHasher';
import { type Account } from '../Account';
import { type Round } from '../coordinator';
import { yieldToEventLoop } from '../credentials';

export interface SelectRoundProps {
    roundGenerator: CoinjoinRoundGenerator;
    aliceGenerator: AliceGenerator;
    accounts: Account[];
    statusRounds: Round[];
    coinjoinRounds: CoinjoinRoundShape[];
    prison: CoinjoinPrisonShape;
    options: CoinjoinRoundOptions;
}

type ReleaseRefusedBlameRoundParams = Pick<SelectRoundProps, 'prison'> & {
    blameOf: string;
    logger: Logger;
};

// Inputs waiting for a blame round keep all accounts out of regular rounds (see
// selectInputsForRound), release them when their blame round is refused.
const releaseRefusedBlameRound = ({ blameOf, prison, logger }: ReleaseRefusedBlameRoundParams) => {
    if (!prison.getBlameOfInmates().some(inmate => inmate.roundId === blameOf)) return;

    logger.info(`Releasing inputs waiting for a refused blame round of ~~${blameOf}~~`);
    prison.releaseBlameOfInmates(blameOf);
};

type IsRoundFeeAboveAccountLimitParams = {
    round: CoinjoinRoundShape;
    account: Pick<Account, 'accountKey' | 'maxFeePerKvbyte' | 'maxCoordinatorFeeRate'>;
    logger: Logger;
};

// Fee limits of the account apply to regular and blame rounds alike, the skip is logged.
const isRoundFeeAboveAccountLimit = ({
    round,
    account,
    logger,
}: IsRoundFeeAboveAccountLimitParams): boolean => {
    const { MiningFeeRate, CoordinationFeeRate } = round.roundParameters;
    const isFeeAboveLimit =
        MiningFeeRate > account.maxFeePerKvbyte ||
        CoordinationFeeRate.Rate > account.maxCoordinatorFeeRate;

    if (isFeeAboveLimit) {
        logger.info(
            `Skipping round ~~${round.id}~~ for ~~${account.accountKey}~~. Fees too high ${MiningFeeRate} ${CoordinationFeeRate.Rate}`,
        );
    }

    return isFeeAboveLimit;
};

// Round parameters unsuitable for every account, in regular and blame rounds alike.
const getRoundSkipReason = (
    { MinInputCountByRound, AllowedOutputAmounts }: CoinjoinRoundParameters,
    minInputCount: number,
): string | undefined => {
    // MinInputCountByRound is not part of the round id, so it only preselects rounds.
    // verifyRoundInputs checks the actual inputs.
    if (MinInputCountByRound < minInputCount) {
        return `Min input count ${MinInputCountByRound} is below ${minInputCount}`;
    }

    if (AllowedOutputAmounts.Min >= ROUND_MIN_OUTPUT_AMOUNT_SANITY) {
        return `Min output amount ${AllowedOutputAmounts.Min} is not below ${ROUND_MIN_OUTPUT_AMOUNT_SANITY}`;
    }
};

// Ids of skipped rounds which were already logged. Rounds are listed by the status for minutes
// and getRoundCandidates runs on every status update.
const loggedSkippedRounds = new Set<string>();
const LOGGED_SKIPPED_ROUNDS_LIMIT = 100;

const logSkippedRoundOnce = (roundId: string, log: () => void) => {
    if (loggedSkippedRounds.has(roundId)) return;

    if (loggedSkippedRounds.size >= LOGGED_SKIPPED_ROUNDS_LIMIT) {
        loggedSkippedRounds.clear();
    }
    loggedSkippedRounds.add(roundId);
    log();
};

// Basic preselect CoinjoinRound candidates
// reuse existing CoinjoinRounds or create new one
export const getRoundCandidates = ({
    roundGenerator,
    statusRounds,
    coinjoinRounds,
    options,
    prison,
}: Omit<SelectRoundProps, 'aliceGenerator' | 'accounts'>) => {
    const now = Date.now();
    const { logger, minInputCount, coordinatorName } = options;

    return statusRounds
        .filter(round => round.Phase === RoundPhase.InputRegistration)
        .filter(round => {
            // Before anything else uses the id or the parameters of the round. The coordinator
            // could otherwise serve this client other parameters under the id of the round.
            if (isRoundIdMatching(round, coordinatorName)) return true;
            // A joined round is not skipped. Status reports it as changed and
            // CoinjoinRound.onPhaseChange leaves it.
            if (coinjoinRounds.some(({ id }) => id === round.Id)) return false;

            logSkippedRoundOnce(round.Id, () =>
                logger.warn(
                    `Skipping round ~~${round.Id}~~. Its id does not match its parameters and coordinator`,
                ),
            );
            releaseRefusedBlameRound({ blameOf: round.BlameOf, prison, logger });

            return false;
        })
        .filter(round => getInputRegistrationEnd(round) - now > ROUND_SELECTION_REGISTRATION_OFFSET)
        .flatMap(round => {
            const current = coinjoinRounds.find(r => r.id === round.Id);
            if (current) return current;
            // try to create new CoinjoinRound
            try {
                return roundGenerator(round, prison, options);
            } catch {
                // constructor fails on invalid round data (highly unlikely)
                return [];
            }
        })
        .filter(round => {
            const skipReason = getRoundSkipReason(round.roundParameters, minInputCount);
            if (!skipReason) return true;

            logSkippedRoundOnce(round.id, () =>
                logger.info(`Skipping round ~~${round.id}~~. ${skipReason}`),
            );
            releaseRefusedBlameRound({ blameOf: round.blameOf, prison, logger });

            return false;
        });
};

export const getUnregisteredAccounts = ({
    accounts,
    coinjoinRounds,
    options: { logger },
}: Pick<SelectRoundProps, 'accounts' | 'coinjoinRounds' | 'options'>) =>
    accounts.filter(({ accountKey }) => {
        const isAlreadyRegistered = coinjoinRounds.find(
            round =>
                round.phase !== RoundPhase.Ended &&
                round.inputs.find(input => input.accountKey === accountKey),
        );

        if (isAlreadyRegistered) {
            logger.info(`Skipping candidate ~~${accountKey}~~. Already registered to round`);
        }

        return !isAlreadyRegistered;
    });

// Basic preselect Accounts
// exclude Account.utxos which are registered in CoinjoinRounds or detained in CoinjoinPrison
export const getAccountCandidates = ({
    accounts,
    statusRounds,
    coinjoinRounds,
    prison,
    options: { logger, setSessionPhase },
}: Pick<
    SelectRoundProps,
    'accounts' | 'statusRounds' | 'coinjoinRounds' | 'prison' | 'options'
>) => {
    // collect outpoints of all currently registered inputs in CoinjoinRounds + inputs in prison
    const registeredOutpoints = coinjoinRounds
        .flatMap(round => round.inputs.concat(round.failed).map(u => u.outpoint))
        .concat(prison.inmates.map(i => i.id));
    const statusRoundIds = statusRounds.map(({ Id }) => Id);

    const blameOfInputs = prison.getBlameOfInmates();
    const skippedAccounts: Array<{ key: string; reason: SessionPhase }> = [];

    const candidates = accounts.flatMap(account => {
        // skip account registered to critical rounds
        const { accountKey } = account;
        // TODO: double-check account max signed rounds, should be done by suite tho

        // account was detained
        if (prison.isDetained(accountKey)) {
            logger.info(`Account ~~${accountKey}~~ detained`);

            return [];
        }

        const blameOfUtxos = arrayToDictionary(
            account.utxos,
            utxo => {
                const blamedUtxo = blameOfInputs.find(i => i.id === utxo.outpoint);

                return blamedUtxo?.roundId;
            },
            true,
        );

        if (Object.keys(blameOfUtxos).length > 0) {
            logger.info(`Found account candidate for blame round ~~${accountKey}~~`);

            return {
                ...account,
                blameOf: blameOfUtxos,
                utxos: [],
            };
        }

        // Blame candidates are not checked above, a blame round reuses the outputs of its failed
        // round (see outputRegistration) and outputDecomposition limits outputs to the addresses.
        const freeAddressCount = account.changeAddresses.filter(
            addr => !prison.isDetained(addr.address),
        ).length;
        const missingAddressCount = ROUND_SELECTION_MAX_OUTPUTS - freeAddressCount;
        const recyclableOutputs = {
            accountKey,
            addresses: account.changeAddresses.map(({ address }) => address),
            statusRoundIds,
        };
        if (
            missingAddressCount > 0 &&
            prison.getRecyclableOutputCount(recyclableOutputs) < missingAddressCount
        ) {
            logger.info(`Skip candidate ~~${accountKey}~~. Not enough change addresses`);
            skippedAccounts.push({
                key: account.accountKey,
                reason: SessionPhase.SkippingRound,
            });

            return [];
        }

        // filter out InputLongBanned utxos until we know how to deal with them...
        const [_, whitelistedUtxos] = arrayPartition(
            account.utxos,
            utxo =>
                prison.isDetained(utxo.outpoint)?.errorCode ===
                WabiSabiProtocolErrorCode.InputLongBanned,
        );

        // collect known InputBanned
        const bannedUtxos = whitelistedUtxos.filter(
            utxo =>
                prison.isDetained(utxo.outpoint)?.errorCode ===
                WabiSabiProtocolErrorCode.InputBanned,
        );

        if (bannedUtxos.length > 0) {
            let tooManyBannedUtxos = false;
            if (bannedUtxos.length > whitelistedUtxos.length * 0.4) {
                // most of utxos are temporary banned
                tooManyBannedUtxos = true;
            }
            const bannedAmount = bannedUtxos.reduce((sum, utxo) => sum + utxo.amount, 0);
            const totalAmount = whitelistedUtxos.reduce((sum, utxo) => sum + utxo.amount, 0);
            if (bannedAmount > totalAmount * 0.4) {
                // most of amount is temporary banned
                tooManyBannedUtxos = true;
            }

            if (tooManyBannedUtxos) {
                logger.error(`Skip candidate. Too many unavailable utxos`);
                skippedAccounts.push({
                    key: account.accountKey,
                    reason: SessionPhase.BlockedUtxos,
                });

                return [];
            }
        }

        // exclude account utxos which are unavailable
        const utxos = whitelistedUtxos.filter(utxo => !registeredOutpoints.includes(utxo.outpoint));
        if (utxos.length > 0) {
            if (account.skipRounds) {
                const [low, high] = account.skipRounds;
                // skip reached lower limit
                // or skip randomly (20% chance with [4, 5] settings)
                if (
                    account.skipRoundCounter >= low ||
                    (account.skipRoundCounter > 0 && Math.random() > low / high)
                ) {
                    account.skipRoundCounter = 0;
                    logger.info(`Random skip candidate ~~${accountKey}~~`);
                    skippedAccounts.push({
                        key: account.accountKey,
                        reason: SessionPhase.SkippingRound,
                    });

                    return [];
                }
                account.skipRoundCounter++;
            }

            if (utxos.some(({ anonymityLevel }) => anonymityLevel === undefined)) {
                logger.info(
                    `Stopping the session for ~~${account.accountKey}~~. Missing anonymity level info.`,
                );
                skippedAccounts.push({
                    key: account.accountKey,
                    reason: SessionPhase.CriticalError,
                });

                return [];
            }

            if (missingAddressCount > 0) {
                // Unlike WalletWasabi, which registers them again in its next round, reuse outputs
                // of failed rounds only once fresh addresses run out, and only for an account with
                // inputs for a round.
                const recycled = prison.recycleOutputs({
                    ...recyclableOutputs,
                    count: missingAddressCount,
                });
                logger.info(
                    `Recycling ${recycled.addressCount} change addresses of ${recycled.roundCount} failed rounds of ~~${accountKey}~~`,
                );
            }

            logger.info(`Found account candidate ~~${accountKey}~~ with ${utxos.length} inputs`);

            return {
                ...account,
                blameOf: null,
                utxos,
            };
        }

        logger.info(
            `Skipping candidate ~~${accountKey}~~. Utxos ${utxos.length} of ${account.utxos.length}`,
        );
        skippedAccounts.push({
            key: account.accountKey,
            reason: SessionPhase.AccountMissingUtxos,
        });

        return [];
    });

    if (skippedAccounts.length) {
        const eventGroups = skippedAccounts.reduce(
            (groups, { key, reason }) => {
                if (!groups[reason]) {
                    groups[reason] = { phase: reason, accountKeys: [key] };
                } else {
                    groups[reason].accountKeys.push(key);
                }

                return groups;
            },
            {} as Record<SessionPhase, Parameters<typeof setSessionPhase>[0]>,
        );

        Object.values(eventGroups).forEach(group => setSessionPhase(group));
    }

    return candidates;
};

interface SelectInputsForRoundProps extends Pick<SelectRoundProps, 'aliceGenerator' | 'options'> {
    roundCandidates: CoinjoinRoundShape[];
    accountCandidates: ReturnType<typeof getAccountCandidates>;
}

const selectInputsForBlameRound = ({
    aliceGenerator,
    roundCandidates,
    accountCandidates,
    options: { logger },
}: SelectInputsForRoundProps) =>
    roundCandidates.find(round => {
        const inputs: AliceShape[] = [];
        let isRefusedByAccount = false;
        accountCandidates.forEach(account => {
            const utxos = account.blameOf ? account.blameOf[round.blameOf] : null;
            if (utxos && utxos.length > 0) {
                if (isRoundFeeAboveAccountLimit({ round, account, logger })) {
                    isRefusedByAccount = true;

                    return;
                }

                logger.info(
                    `Found blame round for account ~~${account.accountKey}~~ with ${utxos.length} inputs`,
                );
                inputs.push(
                    ...utxos.map(utxo =>
                        aliceGenerator(account.accountKey, account.scriptType, utxo),
                    ),
                );
            }
        });

        if (inputs.length > 0) {
            // Inputs allowed in the blame round, see verifyRoundInputs. CoinjoinPrison keeps them
            // only in memory, so after a restart the round is refused, as WalletWasabi does not
            // continue a blame chain after a restart either. The failed round may leave the status
            // before this one ends, so the round keeps them.
            const blameOfOutpoints = round.prison.getBlameOfOutpoints(round.blameOf);
            if (!blameOfOutpoints) {
                logger.info(
                    `Skipping blame round ~~${round.id}~~. Inputs of the failed round are unknown`,
                );
                releaseRefusedBlameRound({ blameOf: round.blameOf, prison: round.prison, logger });

                return false;
            }

            round.blameOfOutpoints = blameOfOutpoints;
            round.inputs.push(...inputs);
            logger.info(`Created blame round ~~${round.id}~~ with ${round.inputs.length} inputs`);

            return true;
        }

        // Refused by every account with inputs for it. Once some account joins the round,
        // CoinjoinClient releases the inputs of the refusing ones together with the others.
        if (isRefusedByAccount) {
            releaseRefusedBlameRound({ blameOf: round.blameOf, prison: round.prison, logger });
        }

        return false;
    });

type SelectAccountUtxosParams = Pick<SelectRoundProps, 'options'> & {
    round: CoinjoinRoundShape;
    account: ReturnType<typeof getAccountCandidates>[number];
};

// Indices of the account utxos selected for the round, none if the selection fails.
const selectAccountUtxos = async ({
    round,
    account,
    options: { logger, signal },
}: SelectAccountUtxosParams): Promise<number[]> => {
    const { roundParameters } = round;
    const Utxos = account.utxos.map(utxo => ({
        Outpoint: utxo.outpoint,
        Amount: utxo.amount,
        ScriptPubKey: utxo.scriptPubKey,
        AnonymitySet: utxo.anonymityLevel as number,
    }));

    if (isRoundFeeAboveAccountLimit({ round, account, logger })) return [];

    // The combination search takes seconds with many utxos, so it hands the event loop of the
    // main process back between slices of work, and gives up there once the client is disabled.
    const yieldUnlessAborted = () =>
        signal.aborted ? Promise.reject(new Error('Aborted by signal')) : yieldToEventLoop();

    // Derive the liquidityClue and try to select the best utxos combination for the round.
    try {
        const LiquidityClue = getLiquidityClue(
            account.rawLiquidityClue,
            roundParameters.MaxSuggestedAmount,
        );
        const indices = await selectUtxosForRound(
            {
                MiningFeeRate: roundParameters.MiningFeeRate,
                CoordinationFeeRate: roundParameters.CoordinationFeeRate,
                AllowedInputAmounts: roundParameters.AllowedInputAmounts,
                AllowedOutputAmounts: roundParameters.AllowedOutputAmounts,
                AllowedInputTypes: roundParameters.AllowedInputTypes,
                Utxos,
                AnonScoreTarget: account.targetAnonymity,
                LiquidityClue,
                SemiPrivateThreshold: 2,
                ConsolidationMode: false,
            },
            secureRandom,
            yieldUnlessAborted,
        );

        return indices.filter(i => Utxos[i]); // filter valid existing indices
    } catch (error) {
        logger.error(`selectInputsForRound failed ${error.message}`);

        return [];
    }
};

// Use the ported selection algorithm to process preselected CoinjoinRounds and Accounts
export const selectInputsForRound = async ({
    aliceGenerator,
    roundCandidates,
    accountCandidates,
    options,
}: SelectInputsForRoundProps) => {
    // NOTE: regular Round.blameOf field is 64 length string filled with 0
    // blame Round.blameOf is pointing to previously failed round id
    const noBlameOf = '0'.repeat(64);
    const [normalRounds, blameOfRounds] = arrayPartition(
        roundCandidates,
        r => r.blameOf === noBlameOf,
    );
    // Accounts awaiting for blame round are prioritized
    // do not register them anywhere else until blame round is resolved
    const [normalAccounts, blameOfAccounts] = arrayPartition(accountCandidates, r => !r.blameOf);

    if (blameOfAccounts.length > 0) {
        const blameRound = selectInputsForBlameRound({
            aliceGenerator,
            roundCandidates: blameOfRounds,
            accountCandidates: blameOfAccounts,
            options,
        });

        return blameRound;
    }

    const { logger, signal } = options;

    // utxoSelection shape: array_of_rounds[ array_of_accounts[ array_of_useful_account_utxo_indexes[] ] ]
    // example for 2 roundCandidates with 3 accountCandidates: [ [ [], [], [0, 1, 2] ], [ [3], [], [0, 1, 2] ] ]
    // each account/utxo set needs to be calculated separately because of different targetAnonymity
    //
    // One selection searches for seconds on the main process and keeps hundreds of thousands of
    // candidate groups in memory meanwhile. Together they would take the same time, as they share
    // one thread, with all their groups alive at once, so they run one after another.
    const utxoSelection: number[][][] = [];
    for (const round of normalRounds) {
        const roundSelection: number[][] = [];
        for (const account of normalAccounts) {
            // A disabled client joins no round, whatever was selected before.
            if (signal.aborted) return;

            roundSelection.push(await selectAccountUtxos({ round, account, options }));
        }
        utxoSelection.push(roundSelection);
    }

    if (signal.aborted) return;

    // find Round with maximum possible utxos
    const sumUtxosInRounds = utxoSelection.map(acc => acc.reduce((a, b) => a + b.length, 0));
    const maxUtxosInRound = Math.max(...sumUtxosInRounds);
    if (maxUtxosInRound < 1) {
        logger.info('No results from selectInputsForRound');

        return;
    }

    // get index of Round with maximum possible utxos
    const roundIndex = sumUtxosInRounds.findIndex(count => count === maxUtxosInRound);
    // @ts-expect-error: indexing with noUncheckedIndexedAccess
    const selectedRound: (typeof normalRounds)[number] = normalRounds[roundIndex];

    // The selections took seconds each. With too little input registration left, every input
    // would register at once (see inputRegistration), which links them, so leave the round to
    // the next selection.
    const registrationLeft = new Date(selectedRound.inputRegistrationEnd).getTime() - Date.now();
    if (registrationLeft <= ROUND_SELECTION_REGISTRATION_OFFSET) {
        logger.info(`Skipping round ~~${selectedRound.id}~~. Its input registration ends too soon`);

        return;
    }

    // setup new Round
    accountCandidates.forEach((account, accountIndex) => {
        // find utxos assigned to this Round and Account
        // @ts-expect-error: indexing with noUncheckedIndexedAccess
        const roundSelection: (typeof utxoSelection)[number] = utxoSelection[roundIndex];
        // @ts-expect-error: indexing with noUncheckedIndexedAccess
        const utxoIndexes: (typeof roundSelection)[number] = roundSelection[accountIndex];
        const selectedUtxos = utxoIndexes.map(utxoIndex => {
            const { utxos } = account;
            // @ts-expect-error: indexing with noUncheckedIndexedAccess
            const utxo: (typeof utxos)[number] = utxos[utxoIndex];

            return utxo;
        });

        // Temporary workaround for an upstream issue, reproduced by the port:
        // https://github.com/zkSNACKs/WalletWasabi/issues/10759
        const feeRate = selectedRound.roundParameters.MiningFeeRate;
        const inputFee = Math.floor((getInputSize(account.scriptType) * feeRate) / 1000);
        const outputFee = Math.floor((getOutputSize(account.scriptType) * feeRate) / 1000);
        const totalValue = selectedUtxos.reduce((a, b) => a + b.amount, 0);
        const effectiveValue = totalValue - outputFee - selectedUtxos.length * inputFee;
        if (effectiveValue < selectedRound.roundParameters.AllowedOutputAmounts.Min) {
            // skip round if effective value is too low
            // https://github.com/zkSNACKs/WalletWasabi/issues/10759
            logger.error(
                `Skipping the round. Utxo effective value ~~${effectiveValue}~~ is too low`,
            );
        } else if (
            // skip round if selected utxo value is greater than maxSuggestedAmount
            // https://github.com/zkSNACKs/WalletWasabi/blob/23e4ec0971303b4502372332ecaffe4ff5d08917/WalletWasabi/WabiSabi/Client/CoinJoinClient.cs#L156
            selectedUtxos.some(
                utxo => utxo.amount > selectedRound.roundParameters.MaxSuggestedAmount,
            )
        ) {
            logger.info('Skipping the round for more optimal mixing.');
        } else {
            // create new Alice(s) and add it to CoinjoinRound
            selectedRound.inputs.push(
                ...selectedUtxos.map(utxo =>
                    aliceGenerator(account.accountKey, account.scriptType, utxo),
                ),
            );
        }
    });

    return selectedRound.inputs.length > 0 ? selectedRound : undefined;
};

export const selectRound = async ({
    roundGenerator,
    aliceGenerator,
    accounts,
    statusRounds,
    coinjoinRounds,
    prison,
    options,
}: SelectRoundProps): Promise<CoinjoinRoundShape | undefined> => {
    const { logger, setSessionPhase } = options;

    const unregisteredAccounts = getUnregisteredAccounts({ accounts, coinjoinRounds, options });
    const unregisteredAccountKeys = unregisteredAccounts.map(({ accountKey }) => accountKey);

    logger.info('Looking for rounds');
    setSessionPhase({ phase: SessionPhase.RoundSearch, accountKeys: unregisteredAccountKeys });
    const roundCandidates = getRoundCandidates({
        roundGenerator,
        statusRounds,
        coinjoinRounds,
        options,
        prison,
    });
    if (roundCandidates.length < 1) {
        logger.info('No suitable rounds');

        return;
    }

    logger.info('Looking for accounts');
    setSessionPhase({ phase: SessionPhase.CoinSelection, accountKeys: unregisteredAccountKeys });
    const accountCandidates = getAccountCandidates({
        accounts: unregisteredAccounts,
        statusRounds,
        coinjoinRounds,
        prison,
        options,
    });

    if (accountCandidates.length < 1) {
        logger.info('No suitable accounts');

        return;
    }

    logger.info(`Looking for utxos`);
    setSessionPhase({ phase: SessionPhase.RoundPairing, accountKeys: unregisteredAccountKeys });
    const newRound = await selectInputsForRound({
        aliceGenerator,
        roundCandidates,
        accountCandidates,
        options,
    });
    if (!newRound) {
        logger.info('No suitable utxos');
        setSessionPhase({
            phase: SessionPhase.RetryingRoundPairing,
            accountKeys: unregisteredAccountKeys,
        });

        return;
    }

    logger.info(`Created new round ~~${newRound.id}~~ with ${newRound.inputs.length} inputs`);

    return newRound;
};
