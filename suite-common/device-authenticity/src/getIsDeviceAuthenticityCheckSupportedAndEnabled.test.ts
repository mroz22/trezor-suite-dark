import type { DeviceAuthenticityCheckSettings } from '@suite-common/suite-types';
import { mockSuiteDevice } from '@suite-common/suite-types/mocks';
import * as suiteUtils from '@suite-common/suite-utils';
import { DeviceModelInternal } from '@trezor/device-utils';

import { getIsDeviceAuthenticityCheckSupportedAndEnabled } from './getIsDeviceAuthenticityCheckSupportedAndEnabled';

jest.mock('@suite-common/suite-utils', () => ({
    ...jest.requireActual('@suite-common/suite-utils'),
    getIsFirmwareDarkDevice: jest.fn(),
}));

const enabledSettings: DeviceAuthenticityCheckSettings = {
    isDeviceAuthenticityCheckEnabled: true,
    isUnlockedBootloaderAllowed: false,
};

const mockConnectedDevice = (isBootloaderLocked: boolean) =>
    mockSuiteDevice(
        { connected: true, available: true },
        { internal_model: DeviceModelInternal.T3W1, bootloader_locked: isBootloaderLocked },
    );

describe('Firmware Dark and the device authenticity check', () => {
    it('skips the check for Firmware Dark on an unlocked bootloader', () => {
        jest.mocked(suiteUtils.getIsFirmwareDarkDevice).mockReturnValue(true);

        expect(
            getIsDeviceAuthenticityCheckSupportedAndEnabled({
                device: mockConnectedDevice(false),
                ...enabledSettings,
            }),
        ).toBe(false);
    });

    it('keeps the check for Firmware Dark on a locked bootloader', () => {
        jest.mocked(suiteUtils.getIsFirmwareDarkDevice).mockReturnValue(true);

        expect(
            getIsDeviceAuthenticityCheckSupportedAndEnabled({
                device: mockConnectedDevice(true),
                ...enabledSettings,
            }),
        ).toBe(true);
    });

    it('keeps the check for other firmware on an unlocked bootloader', () => {
        jest.mocked(suiteUtils.getIsFirmwareDarkDevice).mockReturnValue(false);

        expect(
            getIsDeviceAuthenticityCheckSupportedAndEnabled({
                device: mockConnectedDevice(false),
                ...enabledSettings,
            }),
        ).toBe(true);
    });
});
