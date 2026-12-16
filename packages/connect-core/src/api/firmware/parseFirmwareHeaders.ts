import type { VersionArray } from '@trezor/utils/src/versionUtils';

// Vendor trust bits that must all be set for the bootloader to install an upgrade without
// a confirmation on the device (VTRUST_NO_WARNING in core/embed/sec/image/inc/sec/image.h).
const VTRUST_NO_WARNING = 0x007f;

/**
 * Parse the vendor string and trust of a vendor header, based on
 * https://github.com/trezor/trezor-firmware/blob/main/python/src/trezorlib/firmware/vendor.py#L112-L127.
 */
const parseVendorHeader = (buff: Buffer, vendorHeaderLength: number) => {
    const sigN = buff.readUInt8(15);
    const trust = buff.readUInt16LE(16);
    const vendorLengthOffset = 32 + sigN * 32;
    const vendorOffset = vendorLengthOffset + 1;

    if (vendorOffset > vendorHeaderLength) {
        return undefined;
    }

    const vendorLength = buff.readUInt8(vendorLengthOffset);

    if (vendorOffset + vendorLength > vendorHeaderLength) {
        return undefined;
    }

    return {
        vendor: buff.subarray(vendorOffset, vendorOffset + vendorLength).toString('utf8'),
        isFullTrust: (trust & VTRUST_NO_WARNING) === VTRUST_NO_WARNING,
    };
};

/**
 * parse firmware headers
 * based on
 * https://github.com/trezor/trezor-firmware/blob/main/python/src/trezorlib/firmware/vendor.py#L99-L119
 * https://github.com/trezor/trezor-firmware/blob/main/python/src/trezorlib/firmware/core.py#L63-L88
 */
export const parseFirmwareHeaders = (buff: Buffer) => {
    const vendorHeader = buff.subarray(0, 4).toString('utf8');
    let trezorImageHeader: string;
    let vendorInfo: ReturnType<typeof parseVendorHeader>;

    let restbuff: Buffer | undefined;
    if (vendorHeader === 'TRZV') {
        const vendorHeaderLength = buff.readUInt32LE(4);
        trezorImageHeader = buff
            .subarray(vendorHeaderLength, vendorHeaderLength + 4)
            .toString('utf8');
        restbuff = buff.subarray(vendorHeaderLength + 4);
        vendorInfo = parseVendorHeader(buff, vendorHeaderLength);
    } else if (vendorHeader === 'TRZR') {
        restbuff = buff.subarray(256 + 4);
        trezorImageHeader = buff.subarray(256, 256 + 4).toString('utf8');
    } else {
        restbuff = buff.subarray(4);
        trezorImageHeader = buff.subarray(0, 4).toString('utf8');
    }

    if (trezorImageHeader !== 'TRZF') {
        throw new Error(`unexpected header ${vendorHeader}`);
    }

    // we don't need this value
    // const trezorImageHeaderLength = restbuff.readUint32LE(0);

    // we don't need this value
    // const expiry = restbuff.readUInt32LE(4);

    // we don't need this value
    // const code_length = restbuff.readUInt32LE(8);

    const version_major = restbuff.readInt8(12);

    const version_minor = restbuff.readInt8(13);

    const version_patch = restbuff.readInt8(14);

    const version: VersionArray = [version_major, version_minor, version_patch];

    return {
        version,
        /** Vendor string of the vendor header; firmware without a vendor header (T1B1) has none. */
        vendor: vendorInfo?.vendor,
        /** Whether the vendor header allows an upgrade without a confirmation on the device. */
        isVendorFullTrust: vendorInfo?.isFullTrust,
    };
};
