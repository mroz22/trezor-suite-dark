import { type MessageSystemRootState } from '@suite-common/message-system';

// Suite Dark: no Refer-a-Friend, a Trezor shop programme. Upstream shows it to everyone and points
// it at trezor.io, so the fork reports it disabled: no sidebar item and no request to its API.
export const selectIsReferAFriendDisabledByMessageSystem = (_state: MessageSystemRootState) => true;
