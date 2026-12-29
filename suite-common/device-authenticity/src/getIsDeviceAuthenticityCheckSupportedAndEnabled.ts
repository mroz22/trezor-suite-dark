import type { DeviceAuthenticityCheckSettings, TrezorDevice } from '@suite-common/suite-types';
import { getIsFirmwareDarkDevice } from '@suite-common/suite-utils';

import { getIsDeviceReadyForAuthenticityCheck } from './getIsDeviceReadyForAuthenticityCheck';

type IsDeviceAuthenticityCheckSupportedAndEnabledParams = DeviceAuthenticityCheckSettings & {
    device: TrezorDevice | undefined;
};
/**
 * Select whether the device supports Device Authenticity Check (DAC), and it is not disabled by either:
 * - DAC generally disabled
 * - Device with unlocked bootloader and setting that tolerates it – DAC always fails if bootloader is unlocked,
 *   so tolerating it means that the check is effectively skipped for the device).
 */
export const getIsDeviceAuthenticityCheckSupportedAndEnabled = ({
    device,
    isDeviceAuthenticityCheckEnabled,
    isUnlockedBootloaderAllowed,
}: IsDeviceAuthenticityCheckSupportedAndEnabledParams): boolean => {
    if (!getIsDeviceReadyForAuthenticityCheck(device)) return false;
    const isAllowedDebugDevice =
        isUnlockedBootloaderAllowed && device.features.bootloader_locked === false;
    // Suite Dark: Firmware Dark runs on Safe 3, 5 and 7 only with an unlocked bootloader, where the check always fails.
    const isFirmwareDarkDevice =
        device.features.bootloader_locked === false && getIsFirmwareDarkDevice(device);

    return isDeviceAuthenticityCheckEnabled && !isAllowedDebugDevice && !isFirmwareDarkDevice;
};
