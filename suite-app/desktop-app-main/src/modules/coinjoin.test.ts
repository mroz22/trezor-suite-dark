import { CoinjoinClient, SessionPhase } from '@trezor/coinjoin';
import { type IpcProxyHandlerOptions, createIpcProxyHandler } from '@trezor/ipc-proxy';

import { init } from './coinjoin';
import { type Dependencies, mainThreadEmitter } from './module';
import { createPowerSaveBlocker } from '../libs/createPowerSaveBlocker';
import { Logger } from '../libs/logger';
import { MainWindowProxy } from '../libs/main-window-proxy';

type ClientSettings = ConstructorParameters<typeof CoinjoinClient>[0];
type RegisterAccountParams = Parameters<CoinjoinClient['registerAccount']>[0];

jest.mock('electron', () => ({}));

jest.mock('@sentry/electron/main', () => ({ captureMessage: jest.fn(), withScope: jest.fn() }));

jest.mock('../ipcMain', () => ({ ipcMain: { once: jest.fn() }, looselyTypedIpcMain: {} }));

jest.mock('@trezor/ipc-proxy', () => ({ createIpcProxyHandler: jest.fn(() => () => {}) }));

jest.mock('@trezor/node-utils', () => ({
    ...jest.requireActual('@trezor/node-utils'),
    getFreePort: () => Promise.resolve([37128]),
}));

jest.mock('../libs/thread-proxy', () => ({ ThreadProxy: jest.fn() }));

jest.mock('../libs/processes/CoinjoinProcess', () => ({
    CoinjoinProcess: jest.fn(() => ({
        getPort: () => 37128,
        getUrl: () => 'http://localhost:37128/',
        start: () => Promise.resolve(),
        stop: () => Promise.resolve(),
    })),
}));

const createSettings = (network: ClientSettings['network']): ClientSettings => ({
    network,
    coordinatorName: 'CoinJoinCoordinatorIdentifier',
    coordinatorUrl: 'http://localhost:8081/',
    middlewareUrl: '',
});

const createAccount = (accountKey: string): RegisterAccountParams => ({
    accountKey,
    scriptType: 'Taproot',
    utxos: [],
    changeAddresses: [],
    targetAnonymity: 80,
    rawLiquidityClue: 0,
    maxFeePerKvbyte: 1000,
    maxCoordinatorFeeRate: 0,
    maxRounds: 10,
});

const setup = () => {
    const activeBlockerIds = new Set<number>();
    let nextBlockerId = 0;
    const logger = new Logger('mute');

    const dependencies: Dependencies = {
        mainWindowProxy: new MainWindowProxy(),
        store: {} as Dependencies['store'],
        interceptor: {} as Dependencies['interceptor'],
        cspNonce: '',
        mainThreadEmitter,
        logger,
        powerSaveBlocker: createPowerSaveBlocker({
            logger,
            electronPowerSaveBlocker: {
                start: () => {
                    const id = nextBlockerId++;
                    activeBlockerIds.add(id);

                    return id;
                },
                stop: id => activeBlockerIds.delete(id),
            },
        }),
    };
    const coinjoinModule = init(dependencies);
    if (!coinjoinModule) throw new Error('The module was not initialized');
    coinjoinModule.onLoad({} as Parameters<typeof coinjoinModule.onLoad>[0]);

    const clientProxyOptions = jest
        .mocked(createIpcProxyHandler)
        .mock.calls.find(([, channel]) => channel === 'CoinjoinClient')?.[2] as
        IpcProxyHandlerOptions<CoinjoinClient> | undefined;
    if (!clientProxyOptions) throw new Error('The client proxy was not registered');

    return {
        isBlockingPowerSave: () => activeBlockerIds.size > 0,
        createClient: (network: ClientSettings['network']) =>
            clientProxyOptions.onCreateInstance(createSettings(network)),
        quit: () => coinjoinModule.onQuit?.(),
    };
};

describe('coinjoin module power save blocking', () => {
    beforeEach(() => {
        jest.mocked(createIpcProxyHandler).mockClear();
    });

    it('stops with the last account unregistered by Suite', async () => {
        const { createClient, isBlockingPowerSave } = setup();
        const client = await createClient('test');
        expect(isBlockingPowerSave()).toBe(false);

        await client.onRequest('registerAccount', [createAccount('account-A')]);
        await client.onRequest('registerAccount', [createAccount('account-B')]);
        expect(isBlockingPowerSave()).toBe(true);

        await client.onRequest('unregisterAccount', ['account-A']);
        expect(isBlockingPowerSave()).toBe(true);

        await client.onRequest('unregisterAccount', ['account-B']);
        expect(isBlockingPowerSave()).toBe(false);

        await client.onRequest('registerAccount', [createAccount('account-A')]);
        expect(isBlockingPowerSave()).toBe(true);
    });

    it('continues while a client of another network has an account', async () => {
        const { createClient, isBlockingPowerSave } = setup();
        const btcClient = await createClient('btc');
        const testClient = await createClient('test');
        await btcClient.onRequest('registerAccount', [createAccount('btc-account')]);
        await testClient.onRequest('registerAccount', [createAccount('test-account')]);

        await btcClient.onRequest('unregisterAccount', ['btc-account']);
        expect(isBlockingPowerSave()).toBe(true);

        await testClient.onRequest('disable', []);
        expect(isBlockingPowerSave()).toBe(false);
    });

    it('stops when clients unregister their accounts because the coordinator misbehaved', async () => {
        const registerAccount = jest.spyOn(CoinjoinClient.prototype, 'registerAccount');
        const { createClient, isBlockingPowerSave } = setup();
        const btcProxy = await createClient('btc');
        const testProxy = await createClient('test');
        await btcProxy.onRequest('registerAccount', [createAccount('btc-account')]);
        await testProxy.onRequest('registerAccount', [createAccount('test-account')]);
        const [btcClient, testClient] = registerAccount.mock.contexts;
        registerAccount.mockRestore();

        // As CoinjoinClient does it, without a call from Suite.
        const stopOnMisbehavior = (client: CoinjoinClient | undefined, accountKey: string) => {
            client?.unregisterAccount(accountKey);
            client?.emit('session-phase', {
                phase: SessionPhase.CoordinatorMisbehavior,
                accountKeys: [accountKey],
            });
        };

        stopOnMisbehavior(btcClient, 'btc-account');
        expect(isBlockingPowerSave()).toBe(true);

        stopOnMisbehavior(testClient, 'test-account');
        expect(isBlockingPowerSave()).toBe(false);
    });

    it('does not start when the account fails to register', async () => {
        const { createClient, isBlockingPowerSave } = setup();
        const client = await createClient('test');
        const invalidAccount: RegisterAccountParams = {
            ...createAccount('account-A'),
            changeAddresses: [{ path: '', address: 'invalid' }],
        };

        await expect(client.onRequest('registerAccount', [invalidAccount])).rejects.toThrow();
        expect(isBlockingPowerSave()).toBe(false);
    });

    it('stops when Suite quits', async () => {
        const { createClient, isBlockingPowerSave, quit } = setup();
        const client = await createClient('test');
        await client.onRequest('registerAccount', [createAccount('account-A')]);

        await quit();
        expect(isBlockingPowerSave()).toBe(false);
    });
});
