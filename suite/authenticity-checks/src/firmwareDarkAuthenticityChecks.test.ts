import { createRouterStateMock } from '@suite/router/mocks';
import { suiteSettingsInitialState } from '@suite/settings';
import { deviceInitialState } from '@suite-common/device';
import { messageSystemInitialState } from '@suite-common/message-system';
import { persistentDeviceDataInitialState } from '@suite-common/persistent-device-data';
import { mockSuiteDevice } from '@suite-common/suite-types/mocks';
import * as deviceUtils from '@suite-common/suite-utils';

import {
    selectFirmwareHashCheckErrorIfEnabled,
    selectFirmwareRevisionCheckErrorIfEnabled,
    selectIsDeviceCompromised,
} from './authenticityChecksSelectors';
import type { AuthenticityChecksRootState } from './types';

jest.mock('@suite-common/suite-utils', () => ({
    ...jest.requireActual('@suite-common/suite-utils'),
    getIsFirmwareDarkDevice: jest.fn(),
}));

const defaultDevice = mockSuiteDevice();
if (!deviceUtils.isDeviceAcquired(defaultDevice)) {
    throw `${mockSuiteDevice.name}() must return an AcquiredDevice here.`;
}

const state: AuthenticityChecksRootState = {
    device: {
        ...deviceInitialState,
        selectedDevice: {
            ...defaultDevice,
            authenticityChecks: {
                ...defaultDevice.authenticityChecks,
                firmwareRevision: { success: false, error: 'firmware-version-unknown' },
                firmwareHash: { success: false, error: 'hash-mismatch' },
            },
        },
    },
    messageSystem: messageSystemInitialState,
    router: createRouterStateMock(),
    suiteSettings: suiteSettingsInitialState,
    persistentDeviceData: persistentDeviceDataInitialState,
};

describe('firmware checks of Firmware Dark', () => {
    it('reports failed checks of a device that does not run Firmware Dark', () => {
        jest.mocked(deviceUtils.getIsFirmwareDarkDevice).mockReturnValue(false);

        expect(selectFirmwareRevisionCheckErrorIfEnabled(state)).toBe('firmware-version-unknown');
        expect(selectFirmwareHashCheckErrorIfEnabled(state)).toBe('hash-mismatch');
        expect(selectIsDeviceCompromised(state)).toBe(true);
    });

    it('ignores failed checks of a device running Firmware Dark', () => {
        jest.mocked(deviceUtils.getIsFirmwareDarkDevice).mockReturnValue(true);

        expect(selectFirmwareRevisionCheckErrorIfEnabled(state)).toBeNull();
        expect(selectFirmwareHashCheckErrorIfEnabled(state)).toBeNull();
        expect(selectIsDeviceCompromised(state)).toBe(false);
    });
});
