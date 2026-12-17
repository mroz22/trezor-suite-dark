import { type Dispatch, type ReactNode, type SetStateAction, useEffect, useState } from 'react';

import { injectDesktopApi } from '@suite/desktop-app-api';
import { useDevice } from '@suite/device';
import { validateFirmware } from '@suite/firmware-upgrade';
import { Translation } from '@suite/intl';
import { FIRMWARE_DARK_REPOSITORY_URL } from '@suite-common/suite-utils';
import {
    Banner,
    Button,
    Card,
    Checkbox,
    Column,
    Icon,
    type IconComponent,
    List,
    Paragraph,
    Row,
    Text,
} from '@trezor/components';
import { useServices } from '@trezor/dependency-injection';
import { DeviceModelInternal } from '@trezor/device-utils';
import {
    ArrowsClockwiseIcon,
    CheckCircleIcon,
    DownloadSimpleIcon,
    EraserIcon,
    LockKeyOpenIcon,
    SignatureIcon,
    WarningIcon,
} from '@trezor/icons';

import { useFirmwareDarkRelease } from '#src/hooks/firmware/useFirmwareDarkRelease';

// Suite Dark: Firmware Dark is a fork feature that never goes upstream, so its texts are inline English instead of
// translation keys that would never be translated (SUITE_DARK.md, Working here, Translations).
export const FIRMWARE_DARK_ROUTE_VARIANT = 'firmware-dark';

export const FIRMWARE_DARK_INSTALL_LABEL = 'Install Firmware Dark';

type DownloadState =
    { status: 'idle' | 'downloading' | 'verified' } | { status: 'failed'; error: ReactNode };

type Warning = { icon: IconComponent; text: string };

type FirmwareDarkSourceProps = {
    setFirmwareBinary: Dispatch<SetStateAction<ArrayBuffer | undefined>>;
};

export const FirmwareDarkSource = ({ setFirmwareBinary }: FirmwareDarkSourceProps) => {
    const { device } = useDevice();
    const { desktopApi } = useServices(injectDesktopApi);
    const { variant, release } = useFirmwareDarkRelease();
    const [isConfirmed, setIsConfirmed] = useState(false);
    const [download, setDownload] = useState<DownloadState>({ status: 'idle' });

    // The binary lives in FirmwareCustom and outlives this component, which unmounts while the device is
    // disconnected. Drop it, so that a reconnected or another device needs a new confirmation and download.
    useEffect(() => {
        setFirmwareBinary(undefined);
    }, [setFirmwareBinary]);

    const deviceModelInternal = device?.features?.internal_model;

    if (!release) {
        return (
            <Banner
                intent="warning"
                icon={WarningIcon}
                description="This version of Suite Dark has no Firmware Dark build for this Trezor."
            />
        );
    }

    const fail = (error: ReactNode) => setDownload({ status: 'failed', error });

    const downloadFirmware = async () => {
        setDownload({ status: 'downloading' });
        try {
            const result = await desktopApi.downloadFirmwareDark({
                url: release.url,
                sha256: release.sha256,
            });
            if (!result.success) return fail(result.error);

            const firmware = result.payload.slice().buffer;
            const validationError = validateFirmware(firmware, device);
            if (validationError) return fail(<Translation id={validationError} />);

            setFirmwareBinary(firmware);
            setDownload({ status: 'verified' });
        } catch (error) {
            fail(error instanceof Error ? error.message : String(error));
        }
    };

    const restartWarnings: Warning[] =
        deviceModelInternal === DeviceModelInternal.T3W1 && variant === 'retail'
            ? [
                  {
                      icon: ArrowsClockwiseIcon,
                      text: 'Trezor Safe 7 restarts every hour while it runs this build.',
                  },
              ]
            : [];
    const warnings: Warning[] = [
        {
            icon: WarningIcon,
            text: 'Firmware Dark is not made or checked by SatoshiLabs. Your Trezor warns about unofficial firmware every time it starts.',
        },
        {
            icon: EraserIcon,
            text: 'Installing it over Trezor firmware erases the device, and so does going back to Trezor firmware later. Have your wallet backup ready.',
        },
        {
            icon: SignatureIcon,
            text: 'Anyone can sign firmware that your Trezor installs as an update of Firmware Dark without erasing your wallet. Before you confirm an installation on the device, open the info menu of its installation screen, compare the fingerprint shown there with the one below, and protect your funds with a passphrase.',
        },
        {
            icon: LockKeyOpenIcon,
            text: 'Trezor Safe 3, 5 and 7 install it only after their bootloader is unlocked with trezorctl device unlock-bootloader. Unlocking erases the device and cannot be undone, and from then on the device fails the Trezor authenticity check, which Suite Dark skips only while the device runs Firmware Dark.',
        },
        ...restartWarnings,
        {
            icon: DownloadSimpleIcon,
            text: 'Suite Dark downloads it from GitHub, through Tor when Tor is on, and installs it only if it is the build pinned in this version of Suite Dark.',
        },
    ];

    const isDownloading = download.status === 'downloading';
    const isVerified = download.status === 'verified';

    return (
        <Column gap={16} alignItems="stretch">
            <List gap={12} bulletGap={16} typographyStyle="body-sm">
                {warnings.map(({ icon, text }) => (
                    <List.Item key={text} bulletComponent={<Icon as={icon} size={16} />}>
                        <Paragraph intent="neutral">{text}</Paragraph>
                    </List.Item>
                ))}
            </List>
            {device?.features?.bootloader_locked === true && (
                <Banner
                    intent="warning"
                    icon={LockKeyOpenIcon}
                    description="The bootloader of this Trezor is locked, so it will refuse Firmware Dark. Unlock it first."
                />
            )}
            <Card>
                <Column gap={8} alignItems="stretch">
                    <Row justifyContent="space-between" gap={16}>
                        <Text typographyStyle="body-sm" intent="neutral" priority="secondary">
                            <Translation id="TR_FIRMWARE_VERSION" />
                        </Text>
                        <Text typographyStyle="body-sm">{release.version}</Text>
                    </Row>
                    <Row justifyContent="space-between" gap={16}>
                        <Text typographyStyle="body-sm" intent="neutral" priority="secondary">
                            Build
                        </Text>
                        <Text typographyStyle="body-sm">
                            {variant === 'devkit'
                                ? 'For a development bootloader (Devkit is on in Debug settings)'
                                : 'For a retail bootloader'}
                        </Text>
                    </Row>
                    <Text typographyStyle="body-sm" intent="neutral" priority="secondary">
                        Fingerprint
                    </Text>
                    <Text typographyStyle="body-sm" wordBreak="break-all">
                        {release.fingerprint}
                    </Text>
                    <Row gap={6}>
                        <Text typographyStyle="body-sm" intent="neutral" priority="secondary">
                            Source code and builds
                        </Text>
                        <Button
                            size="small"
                            href={FIRMWARE_DARK_REPOSITORY_URL}
                            intent="neutral"
                            priority="secondary"
                        >
                            github.com
                        </Button>
                    </Row>
                </Column>
            </Card>
            <Card>
                <Checkbox
                    isChecked={isConfirmed}
                    isDisabled={isDownloading || isVerified}
                    onChange={() => setIsConfirmed(!isConfirmed)}
                    data-testid="@firmware-dark/confirm-checkbox"
                >
                    I understand the risks and want to install Firmware Dark.
                </Checkbox>
            </Card>
            {isVerified ? (
                <Banner
                    intent="info"
                    icon={CheckCircleIcon}
                    description="Firmware Dark is downloaded and verified. Continue to install it."
                />
            ) : (
                <Button
                    onClick={downloadFirmware}
                    isDisabled={!isConfirmed}
                    isLoading={isDownloading}
                    iconLeft={DownloadSimpleIcon}
                    data-testid="@firmware-dark/download-button"
                >
                    Download and verify
                </Button>
            )}
            {download.status === 'failed' && (
                <Banner
                    intent="critical"
                    icon={WarningIcon}
                    description={<>Download failed: {download.error}</>}
                />
            )}
        </Column>
    );
};
