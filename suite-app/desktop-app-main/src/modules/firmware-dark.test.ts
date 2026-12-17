import { createHash } from 'crypto';

import { init } from './firmware-dark';

type IpcHandler = (ipcEvent: never, params: { url: string; sha256: string }) => Promise<unknown>;

const mockIpcHandlers = new Map<string, IpcHandler>();

jest.mock('electron', () => ({
    ipcMain: {
        handle: (channel: string, handler: IpcHandler) => {
            mockIpcHandlers.set(channel, handler);
        },
    },
}));

jest.mock('@trezor/ipc-proxy', () => ({
    validateIpcMessage: jest.fn(),
    isSenderFrameDestroyed: jest.fn(),
}));

const RELEASE_URL =
    'https://github.com/mroz22/trezor-firmware/releases/download/v2.13.3/firmware.bin';

const FIRMWARE = new Uint8Array([1, 2, 3]);
const SHA256 = createHash('sha256').update(FIRMWARE).digest('hex');

const mockFetch = jest.fn();

const download = (url: string, sha256 = SHA256) => {
    const handler = mockIpcHandlers.get('firmware-dark/download');
    if (handler === undefined) {
        throw new Error('firmware-dark/download handler was not registered');
    }

    return handler({} as never, { url, sha256 });
};

describe('firmware-dark', () => {
    beforeAll(() => {
        global.fetch = mockFetch;
        init({ logger: { info: jest.fn(), error: jest.fn() } } as never);
    });

    beforeEach(() => {
        mockFetch.mockReset();
    });

    it('downloads a release asset with the pinned hash', async () => {
        mockFetch.mockResolvedValue(new Response(FIRMWARE));

        const result = await download(RELEASE_URL, SHA256.toUpperCase());

        expect(mockFetch).toHaveBeenCalledWith(RELEASE_URL, expect.anything());
        expect(result).toEqual({ success: true, payload: FIRMWARE });
    });

    it('refuses a release asset with another hash', async () => {
        mockFetch.mockResolvedValue(new Response(new Uint8Array([1, 2, 4])));

        expect(await download(RELEASE_URL)).toEqual({
            success: false,
            error: 'Firmware hash does not match',
        });
    });

    it.each([
        'https://github.com/mroz22/trezor-firmware-dark/releases/download/v1/firmware.bin',
        'https://github.com/mroz22/trezor-firmware/releases/download/../../../other/repo/releases/download/v1/firmware.bin',
        'http://github.com/mroz22/trezor-firmware/releases/download/v1/firmware.bin',
        'https://example.com/mroz22/trezor-firmware/releases/download/v1/firmware.bin',
        'not a url',
    ])('refuses %s', async url => {
        const result = await download(url);

        expect(mockFetch).not.toHaveBeenCalled();
        expect(result).toEqual({ success: false, error: 'Not a Firmware Dark release URL' });
    });

    it('fails on an unsuccessful response', async () => {
        mockFetch.mockResolvedValue(new Response(null, { status: 404 }));

        expect(await download(RELEASE_URL)).toEqual({
            success: false,
            error: 'Download failed with status 404',
        });
    });

    it('refuses a response over the size limit', async () => {
        mockFetch.mockResolvedValue(new Response(new Uint8Array(8 * 1024 * 1024 + 1)));

        expect(await download(RELEASE_URL)).toEqual({
            success: false,
            error: 'Firmware is too large',
        });
    });

    it('refuses a response over the size limit without a Content-Length', async () => {
        const chunk = new Uint8Array(1024 * 1024);
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                Array.from({ length: 9 }).forEach(() => controller.enqueue(chunk));
                controller.close();
            },
        });
        const response = new Response(body);
        expect(response.headers.get('content-length')).toBe(null);
        mockFetch.mockResolvedValue(response);

        expect(await download(RELEASE_URL)).toEqual({
            success: false,
            error: 'Firmware is too large',
        });
    });

    it('reads a release asset sent in chunks', async () => {
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(FIRMWARE.subarray(0, 1));
                controller.enqueue(FIRMWARE.subarray(1));
                controller.close();
            },
        });
        mockFetch.mockResolvedValue(new Response(body));

        expect(await download(RELEASE_URL)).toEqual({ success: true, payload: FIRMWARE });
    });

    it('returns the error of a failed request', async () => {
        mockFetch.mockRejectedValue(new Error('Blocked request'));

        expect(await download(RELEASE_URL)).toEqual({ success: false, error: 'Blocked request' });
    });
});
