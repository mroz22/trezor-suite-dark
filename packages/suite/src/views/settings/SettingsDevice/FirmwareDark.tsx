import { injectDesktopApi } from '@suite/desktop-app-api';
import { useDevice } from '@suite/device';
import { Translation } from '@suite/intl';
import { Anchor, SettingsAnchor, gotoThunk } from '@suite/router';
import { useServices } from '@trezor/dependency-injection';
import { SectionItem } from '@trezor/product-components';
import { injectDispatch } from '@trezor/redux-utils';

import {
    FIRMWARE_DARK_INSTALL_LABEL,
    FIRMWARE_DARK_ROUTE_VARIANT,
} from '#src/components/firmware/FirmwareDarkSource';
import { useFirmwareDarkRelease } from '#src/hooks/firmware/useFirmwareDarkRelease';

export const FirmwareDark = () => {
    const { desktopApi, dispatch } = useServices(injectDesktopApi, injectDispatch);
    const { isLocked } = useDevice();
    const { release } = useFirmwareDarkRelease();

    if (!desktopApi.available || !release) return null;

    const isDeviceLocked = isLocked();

    const openModal = () =>
        dispatch(
            gotoThunk({
                routeName: 'firmware-custom',
                params: { cancelable: true, variant: FIRMWARE_DARK_ROUTE_VARIANT },
            }),
        );

    return (
        <Anchor anchorId={SettingsAnchor.FirmwareDark}>
            {({ anchorId, anchorRef, shouldHighlight }) => (
                <SectionItem
                    data-testid={anchorId}
                    ref={anchorRef}
                    shouldHighlight={shouldHighlight}
                    title="Firmware Dark"
                    description="Unofficial Trezor firmware built for Suite Dark. Installing it over Trezor firmware erases the device."
                    actions={
                        <SectionItem.Button
                            onClick={openModal}
                            intent="critical"
                            isDisabled={isDeviceLocked}
                            data-testid="@settings/device/firmware-dark-button"
                            tooltip={{
                                isActive: isDeviceLocked,
                                content: (
                                    <Translation id="TR_SETTINGS_DEVICE_BANNER_TITLE_REMEMBERED" />
                                ),
                            }}
                        >
                            {FIRMWARE_DARK_INSTALL_LABEL}
                        </SectionItem.Button>
                    }
                />
            )}
        </Anchor>
    );
};
