import { useState } from 'react';

import { useFirmwareDesktopUpdate } from '@suite/firmware-upgrade';
import { Translation } from '@suite/intl';
import { selectForegroundAppParams } from '@suite/router';

import {
    FIRMWARE_DARK_INSTALL_LABEL,
    FIRMWARE_DARK_ROUTE_VARIANT,
    FirmwareDarkSource,
} from '#src/components/firmware/FirmwareDarkSource';
import { FirmwareLowBatteryModal } from '#src/components/firmware/FirmwareLowBatteryModal';
import { SelectCustomFirmware } from '#src/components/firmware/SelectCustomFirmware';
import { useFirmwareDarkRelease } from '#src/hooks/firmware/useFirmwareDarkRelease';
import { useSelector } from '#src/hooks/suite/useSelector';

import { FirmwareModal } from './FirmwareModal';

export const FirmwareCustom = () => {
    const [firmwareBinary, setFirmwareBinary] = useState<ArrayBuffer>();
    const { firmwareUpdate, showLowBatteryModal, toggleLowBatteryModal } =
        useFirmwareDesktopUpdate();
    // Suite Dark: Install Firmware Dark in Settings opens this modal with its own variant.
    const params = useSelector(selectForegroundAppParams);
    const isFirmwareDark =
        !!params && 'variant' in params && params.variant === FIRMWARE_DARK_ROUTE_VARIANT;
    const { isDeviceWipedByInstall } = useFirmwareDarkRelease();

    const installCustomFirmware = () => {
        if (firmwareBinary) {
            firmwareUpdate({ binary: firmwareBinary });
        }
    };

    if (showLowBatteryModal) {
        return <FirmwareLowBatteryModal onClose={toggleLowBatteryModal} />;
    }

    return (
        <FirmwareModal
            isCustomFirmwareUploaded={!!firmwareBinary}
            isDeviceWipedByCustomFirmware={isFirmwareDark && isDeviceWipedByInstall}
            heading={
                isFirmwareDark ? (
                    FIRMWARE_DARK_INSTALL_LABEL
                ) : (
                    <Translation id="TR_DEVICE_SETTINGS_CUSTOM_FIRMWARE_TITLE" />
                )
            }
            install={installCustomFirmware}
        >
            {isFirmwareDark ? (
                <FirmwareDarkSource setFirmwareBinary={setFirmwareBinary} />
            ) : (
                <SelectCustomFirmware setFirmwareBinary={setFirmwareBinary} />
            )}
        </FirmwareModal>
    );
};
