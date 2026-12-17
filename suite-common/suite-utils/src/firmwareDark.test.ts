import { mockSuiteDevice } from '@suite-common/suite-types/mocks';
import { DeviceModelInternal } from '@trezor/device-utils';

import {
    FIRMWARE_DARK_DOWNLOAD_URL_PREFIX,
    FIRMWARE_DARK_RELEASES,
    type FirmwareDarkRelease,
    getFirmwareDarkRelease,
    getIsFirmwareDarkDevice,
} from './firmwareDark';

const VENDOR = 'UNSAFE, DO NOT USE!';
const OLD_REVISION = '0123456789abcdef0123456789abcdef01234567';
const NEW_REVISION = '89abcdef0123456789abcdef0123456789abcdef';

const getRelease = (release: Partial<FirmwareDarkRelease>): FirmwareDarkRelease => ({
    deviceModelInternal: DeviceModelInternal.T3W1,
    variant: 'retail',
    version: '2.13.3',
    revision: OLD_REVISION,
    vendor: VENDOR,
    url: 'https://github.com/mroz22/trezor-firmware/releases/download/x/firmware.bin',
    sha256: '00',
    fingerprint: '00',
    ...release,
});

const oldRelease = getRelease({});
const newRelease = getRelease({ version: '2.13.4', revision: NEW_REVISION });
const devkitRelease = getRelease({ variant: 'devkit', vendor: 'DEV ONLY, DO NOT USE!' });
const releases = [oldRelease, devkitRelease, newRelease];

const oldReleaseFeatures = {
    internal_model: DeviceModelInternal.T3W1,
    major_version: 2,
    minor_version: 13,
    patch_version: 3,
    revision: OLD_REVISION.toUpperCase(),
    fw_vendor: VENDOR,
};

describe(getFirmwareDarkRelease.name, () => {
    it('returns the newest build of the model and variant', () => {
        expect(getFirmwareDarkRelease(DeviceModelInternal.T3W1, 'retail', releases)).toBe(
            newRelease,
        );
        expect(getFirmwareDarkRelease(DeviceModelInternal.T3W1, 'devkit', releases)).toBe(
            devkitRelease,
        );
    });

    it('returns nothing for a model without a build', () => {
        expect(getFirmwareDarkRelease(DeviceModelInternal.T3T1, 'retail', releases)).toBe(
            undefined,
        );
        expect(getFirmwareDarkRelease(undefined, 'retail', releases)).toBe(undefined);
    });
});

describe(getIsFirmwareDarkDevice.name, () => {
    it('recognises a device running an older published build', () => {
        const device = mockSuiteDevice({}, oldReleaseFeatures);

        expect(getIsFirmwareDarkDevice(device, releases)).toBe(true);
    });

    it.each([
        ['version', { patch_version: 2 }],
        ['revision', { revision: 'ff'.repeat(20) }],
        ['vendor', { fw_vendor: 'SatoshiLabs' }],
        ['model', { internal_model: DeviceModelInternal.T3T1 }],
    ])('rejects a device with another %s', (_, features) => {
        const device = mockSuiteDevice({}, { ...oldReleaseFeatures, ...features });

        expect(getIsFirmwareDarkDevice(device, releases)).toBe(false);
    });

    it('rejects a device in bootloader mode', () => {
        const device = mockSuiteDevice({ mode: 'bootloader' }, oldReleaseFeatures);

        expect(getIsFirmwareDarkDevice(device, releases)).toBe(false);
    });

    it('rejects an unacquired device', () => {
        const device = mockSuiteDevice({ type: 'unacquired' });

        expect(getIsFirmwareDarkDevice(device, releases)).toBe(false);
    });
});

describe('FIRMWARE_DARK_RELEASES', () => {
    it('lists only builds that the main process can download and verify', () => {
        FIRMWARE_DARK_RELEASES.forEach(release => {
            expect(release.url.startsWith(FIRMWARE_DARK_DOWNLOAD_URL_PREFIX)).toBe(true);
            expect(release.sha256).toMatch(/^[0-9a-f]{64}$/i);
            expect(release.revision).toMatch(/^[0-9a-f]{40}$/i);
        });
    });
});
