import { useDevice } from '@suite/device';
import { selectUseDevkit } from '@suite-common/firmware';
import { getFirmwareDarkRelease, getFirmwareDarkVariant } from '@suite-common/suite-utils';

import { useSelector } from '#src/hooks/suite/useSelector';

/**
 * Suite Dark: the Firmware Dark build for the selected device. The Debug setting Devkit chooses the build for a
 * development bootloader.
 */
export const useFirmwareDarkRelease = () => {
    const { device } = useDevice();
    const useDevkit = useSelector(selectUseDevkit);

    const variant = getFirmwareDarkVariant(useDevkit);
    const release = getFirmwareDarkRelease(device?.features?.internal_model, variant);
    // Installing firmware of another vendor erases the device, so going from Trezor firmware to Firmware Dark does.
    const isDeviceWipedByInstall =
        release !== undefined && release.vendor !== device?.features?.fw_vendor;

    return { variant, release, isDeviceWipedByInstall };
};
