/**
 * Suite Dark: downloads a Firmware Dark build pinned in this Suite Dark version and returns it only if its
 * hash matches. The request goes through Tor when Tor is on.
 */
import { createHash } from 'crypto';

import { FIRMWARE_DARK_DOWNLOAD_URL_PREFIX } from '@suite-common/suite-utils';

import { ipcMain } from '../ipcMain';
import type { ModuleInit } from './module';

export const SERVICE_NAME = 'firmware-dark';

// Firmware of the Core models is a few MiB.
const MAX_FIRMWARE_SIZE = 8 * 1024 * 1024;
const DOWNLOAD_TIMEOUT = 5 * 60 * 1000;

const getDownloadFailure = (error: string) => ({ success: false as const, error });

const getIsReleaseURL = (url: string) => {
    try {
        // URL resolves `..` segments, which could otherwise leave the repository.
        return new URL(url).href.startsWith(FIRMWARE_DARK_DOWNLOAD_URL_PREFIX);
    } catch {
        return false;
    }
};

/**
 * Reads the body up to MAX_FIRMWARE_SIZE. The size is counted while reading, because Content-Length can be
 * missing or give the compressed size.
 */
const readFirmware = async (body: AsyncIterable<Uint8Array>) => {
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of body) {
        size += chunk.byteLength;
        if (size > MAX_FIRMWARE_SIZE) return undefined;
        chunks.push(chunk);
    }

    const firmware = new Uint8Array(size);
    let offset = 0;
    chunks.forEach(chunk => {
        firmware.set(chunk, offset);
        offset += chunk.byteLength;
    });

    return firmware;
};

export const init: ModuleInit = ({ logger }) => {
    ipcMain.handle('firmware-dark/download', async (_, { url, sha256 }) => {
        if (!getIsReleaseURL(url)) return getDownloadFailure('Not a Firmware Dark release URL');

        logger.info(SERVICE_NAME, `Downloading ${url}`);

        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT) });
            if (!response.ok) {
                return getDownloadFailure(`Download failed with status ${response.status}`);
            }
            if (!response.body) return getDownloadFailure('Download returned no firmware');

            const contentLength = Number(response.headers.get('content-length'));
            if (contentLength > MAX_FIRMWARE_SIZE) {
                return getDownloadFailure('Firmware is too large');
            }

            // Tor on: node-fetch returns a Node.js stream; Tor off: a web stream. Both are async iterable.
            const firmware = await readFirmware(response.body as AsyncIterable<Uint8Array>);
            if (!firmware) return getDownloadFailure('Firmware is too large');

            const hash = createHash('sha256').update(firmware).digest('hex');
            if (hash !== sha256.toLowerCase()) {
                return getDownloadFailure('Firmware hash does not match');
            }

            return { success: true, payload: firmware };
        } catch (error) {
            logger.error(SERVICE_NAME, `Download failed: ${error}`);

            return getDownloadFailure(error instanceof Error ? error.message : String(error));
        }
    });
};
