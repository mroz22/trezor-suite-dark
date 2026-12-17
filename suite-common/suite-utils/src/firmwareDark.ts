// Suite Dark: Firmware Dark, the fork's unofficial firmware, see SUITE_DARK.md (Decisions, Firmware Dark).
import { type Device } from '@trezor/connect';
import { DeviceModelInternal } from '@trezor/device-utils';

import { isDeviceKnown } from './device';

export const FIRMWARE_DARK_REPOSITORY_URL = 'https://github.com/mroz22/trezor-firmware';

// Suite Dark downloads Firmware Dark only from releases of this repository.
export const FIRMWARE_DARK_DOWNLOAD_URL_PREFIX = `${FIRMWARE_DARK_REPOSITORY_URL}/releases/download/`;

/**
 * `retail` runs on a SatoshiLabs bootloader, which Safe 3, 5 and 7 must first unlock with
 * `trezorctl device unlock-bootloader`. `devkit` runs on a development bootloader, such as on a not-for-sale unit.
 */
export type FirmwareDarkVariant = 'retail' | 'devkit';

export type FirmwareDarkRelease = {
    deviceModelInternal: DeviceModelInternal;
    variant: FirmwareDarkVariant;
    version: string;
    /** Git commit of Firmware Dark, as the device reports it in `Features.revision`. */
    revision: string;
    /** Vendor text of the vendor header the build is signed with, `Features.fw_vendor`. */
    vendor: string;
    url: string;
    sha256: string;
    /** Firmware fingerprint, which the device shows in the info menu of its installation screen. */
    fingerprint: string;
};

/**
 * Every published Firmware Dark build, oldest first, with the values of its release's SHA256SUMS and FINGERPRINTS.
 * Suite Dark installs the newest build for a model and variant and recognises all of them, so a device keeps
 * working after a newer build is added. Never remove a build.
 */
export const FIRMWARE_DARK_RELEASES: FirmwareDarkRelease[] = [
    {
        deviceModelInternal: DeviceModelInternal.T3W1,
        variant: 'retail',
        version: '2.13.3',
        revision: '38c73ba449b0292dd06638d3ba4005aed3f869b1',
        vendor: 'UNSAFE, DO NOT USE!',
        url: 'https://github.com/mroz22/trezor-firmware/releases/download/firmware-dark-v2.13.3-38c73ba4/firmware-dark-T3W1-retail-2.13.3-38c73ba4.bin',
        sha256: 'cd98a364cb212b63daede8c6d2c0b70c8925d7e37c202565938ecd153022c0f6',
        fingerprint: '5a556ea7066e0e9b0219f6656c25c493c2a1b4f1151a02ca312a4ea08fc8d002',
    },
    {
        deviceModelInternal: DeviceModelInternal.T3W1,
        variant: 'devkit',
        version: '2.13.3',
        revision: '38c73ba449b0292dd06638d3ba4005aed3f869b1',
        vendor: 'DEV ONLY, DO NOT USE!',
        url: 'https://github.com/mroz22/trezor-firmware/releases/download/firmware-dark-v2.13.3-38c73ba4/firmware-dark-T3W1-devkit-2.13.3-38c73ba4.bin',
        sha256: 'f8e7a2f879e5860a9106eecc8cf7cfd4567f03cdb2dddce0d9df4575ec6cc539',
        fingerprint: '8713cfff304317fd400644dd4b49b909c07838b097456c58c71001cf26bd3d43',
    },
];

export const getFirmwareDarkVariant = (useDevkit: boolean): FirmwareDarkVariant =>
    useDevkit ? 'devkit' : 'retail';

export const getFirmwareDarkRelease = (
    deviceModelInternal: DeviceModelInternal | undefined,
    variant: FirmwareDarkVariant,
    releases: FirmwareDarkRelease[] = FIRMWARE_DARK_RELEASES,
): FirmwareDarkRelease | undefined =>
    releases.findLast(
        release =>
            release.deviceModelInternal === deviceModelInternal && release.variant === variant,
    );

/**
 * Whether the device runs a published Firmware Dark build. The match uses only what the device reports about
 * itself, so firmware that reports the same values passes too.
 */
export const getIsFirmwareDarkDevice = (
    device: Device | undefined,
    releases: FirmwareDarkRelease[] = FIRMWARE_DARK_RELEASES,
): boolean => {
    if (!isDeviceKnown(device) || device.features.bootloader_mode) return false;

    const { features } = device;
    const version = `${features.major_version}.${features.minor_version}.${features.patch_version}`;
    const revision = features.revision?.toLowerCase();

    return releases.some(
        release =>
            release.deviceModelInternal === features.internal_model &&
            release.version === version &&
            release.revision.toLowerCase() === revision &&
            release.vendor === features.fw_vendor,
    );
};
