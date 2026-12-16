import Controller, { inject as controller } from '@ember/controller';
import { tracked } from '@glimmer/tracking';
import { action } from '@ember/object';
import { alias } from '@ember/object/computed';
import { debug } from '@ember/debug';
import { inject as service } from '@ember/service';
import { task } from 'ember-concurrency';
import config from 'ember-get-config';
import { initials } from '@fleetbase/ember-ui/utils/driver-chat';

const TABS = ['roles', 'security'];
// The API's stand-in picture for a user without a photo
const NO_PHOTO = /\/no-avatar\.png(\?|$)/;

export default class ConsoleAccountIndexController extends Controller {
    /** The security page's controller: its forms are also the security tab here. */
    @controller('console.account.auth') security;

    queryParams = ['tab'];
    @tracked tab = 'roles';

    /**
     * Inject the `currentUser` service.
     *
     * @memberof ConsoleAccountIndexController
     */
    @service currentUser;

    /**
     * Inject the `fetch` service.
     *
     * @memberof ConsoleAccountIndexController
     */
    @service fetch;

    /**
     * Inject the `notifications` service.
     *
     * @memberof ConsoleAccountIndexController
     */
    @service notifications;

    @service modalsManager;
    @service intl;

    /**
     * Alias to the currentUser service user record.
     *
     * @memberof ConsoleAccountIndexController
     */
    @alias('currentUser.user') user;

    /**
     * Available timezones for selection.
     *
     * @memberof ConsoleAccountIndexController
     */
    @tracked timezones = [];

    /** What the settings form tracks (the photo saves on upload, so it is not here). */
    get formValues() {
        const u = this.user ?? {};
        return { name: u.name, phone: u.phone, date_of_birth: u.date_of_birth, timezone: u.timezone };
    }

    get activeTab() {
        return TABS.includes(this.tab) ? this.tab : 'roles';
    }

    get hasPhoto() {
        const url = this.user?.avatar_url;
        return Boolean(url) && url !== config.defaultValues?.userImage && !NO_PHOTO.test(url);
    }

    get initials() {
        return initials(this.user?.name);
    }

    /** The short name of the user's 2FA method, or null when they have none (or the system has 2FA off). */
    get twoFaMethod() {
        const { isSystemTwoFaEnabled, twoFaSettings } = this.security;
        if (!isSystemTwoFaEnabled || !twoFaSettings?.enabled || !twoFaSettings.method) {
            return null;
        }

        const key = `console.account.profile.two-fa-methods.${twoFaSettings.method}`;
        return this.intl.exists(key) ? this.intl.t(key) : twoFaSettings.method;
    }

    @action showTab(tab) {
        this.tab = tab;
    }

    /** Back to the initials, after a confirmation. Saved on its own, like the upload. */
    @action deletePhoto() {
        this.modalsManager.confirm({
            title: this.intl.t('console.account.profile.delete-photo'),
            body: this.intl.t('console.account.profile.delete-photo-body'),
            acceptButtonText: this.intl.t('console.account.profile.delete-photo-confirm'),
            acceptButtonScheme: 'danger',
            confirm: async (modal) => {
                modal.startLoading();
                const { avatar_uuid, avatar_url } = this.user;

                try {
                    this.user.setProperties({ avatar_uuid: null, avatar_url: null });
                    await this.user.save();
                    this.notifications.success(this.intl.t('console.account.profile.photo-deleted'));
                    modal.done();
                } catch (error) {
                    this.user.setProperties({ avatar_uuid, avatar_url });
                    this.notifications.serverError(error);
                    modal.stopLoading();
                }
            },
        });
    }

    @action setDateOfBirth(value) {
        this.user.date_of_birth = value || null;
    }

    /** Layout::Settings::Form: true = saved (the form shows "บันทึกแล้ว"); false keeps the bar. */
    @action async save() {
        try {
            const user = await this.user.save();
            this.currentUser.set('user', user);
            return true;
        } catch (error) {
            this.notifications.serverError(error);
            return false;
        }
    }

    @action reset() {
        this.user?.rollbackAttributes?.();
    }

    constructor() {
        super(...arguments);
        this.loadTimezones.perform();
    }

    /**
     * Handle upload of new photo
     *
     * @param {UploadFile} file
     * @memberof ConsoleAccountIndexController
     */
    @action uploadNewPhoto(file) {
        return this.fetch.uploadFile.perform(
            file,
            {
                path: `uploads/${this.user.company_uuid}/users/${this.user.slug}`,
                subject_uuid: this.user.id,
                subject_type: 'user',
                type: 'user_avatar',
                resize: 'md',
            },
            (uploadedFile) => {
                this.user.setProperties({
                    avatar_uuid: uploadedFile.id,
                    avatar_url: uploadedFile.url,
                });

                return this.user.save();
            }
        );
    }

    /**
     * Starts the task to change password
     *
     * @param {Event} event
     * @memberof ConsoleAccountIndexController
     */
    @task *saveProfile(event) {
        // If from event fired
        if (event instanceof Event) {
            event.preventDefault();
        }

        try {
            const user = yield this.user.save();
            this.notifications.success('Profile changes saved.');
            this.currentUser.set('user', user);
        } catch (error) {
            this.notifications.serverError(error);
        }
    }

    /**
     * Load all available timezones from lookup.
     *
     * @memberof ConsoleAccountIndexController
     */
    @task *loadTimezones() {
        try {
            this.timezones = yield this.fetch.get('lookup/timezones');
        } catch (error) {
            debug(`Unable to load timezones : ${error.message}`);
        }
    }
}
