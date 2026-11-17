import { notificationsActions } from '@suite-common/toast-notifications';
import { createMockDispatch } from '@trezor/redux-utils/mocks';

import { type Feedback } from './feedback';
import { sendFeedbackThunk } from './sendFeedbackAction';

const feedback: Feedback = {
    type: 'SUGGESTION',
    payload: {
        category: 'feature',
        feature: 'staking',
        description: 'Feedback',
        rating: '4',
        platform: 'desktop',
        os: 'macos',
        user_agent: '',
        suite_version: '26.12.0',
        suite_revision: '',
        window_dimensions: '1280x800',
        firmware_version: '',
        firmware_revision: '',
        firmware_type: '',
    },
};

describe(sendFeedbackThunk.typePrefix, () => {
    afterEach(() => jest.restoreAllMocks());

    // Suite Dark: feedback forms are removed, the thunk sends nothing to data.trezor.io.
    it('rejects without a request', async () => {
        const fetch = jest.spyOn(globalThis, 'fetch');
        const { actions, dispatch } = createMockDispatch({ getState: () => ({}), extra: {} });

        const result = await dispatch(sendFeedbackThunk(feedback));

        expect(sendFeedbackThunk.rejected.match(result)).toBe(true);
        expect(fetch).not.toHaveBeenCalled();
        expect(actions).toContainEqual(
            expect.objectContaining({
                type: notificationsActions.addToast.type,
                payload: expect.objectContaining({ type: 'user-feedback-send-error' }),
            }),
        );
    });
});
