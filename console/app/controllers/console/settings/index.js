import Controller from '@ember/controller';
import { tracked } from '@glimmer/tracking';
import { inject as service } from '@ember/service';
import { action } from '@ember/object';
import { debug } from '@ember/debug';
import { task } from 'ember-concurrency';

export default class ConsoleSettingsIndexController extends Controller {
    /**
     * Inject the `currentUser` service
     *
     * @memberof ConsoleSettingsIndexController
     */
    @service currentUser;

    /**
     * Inject the `notifications` service
     *
     * @memberof ConsoleSettingsIndexController
     */
    @service notifications;

    /**
     * Inject the `fetch` service
     *
     * @memberof ConsoleSettingsIndexController
     */
    @service fetch;

    @service intl;

    /**
     * the upload queue.
     *
     * @memberof ConsoleSettingsIndexController
     */
    @tracked uploadQueue = [];

    /**
     * Uploaded files.
     *
     * @memberof ConsoleSettingsIndexController
     */
    @tracked uploadedFiles = [];

    /**
     * Available timezones for selection.
     *
     * @memberof ConsoleAccountIndexController
     */
    @tracked timezones = [];

    constructor() {
        super(...arguments);
        this.loadTimezones.perform();
    }

    /**
     * Save the organization settings.
     *
     * @memberof ConsoleSettingsIndexController
     */
    /** What the form tracks (uploads included: a new logo / backdrop shows the bar until saved). */
    get formValues() {
        const m = this.model ?? {};
        return {
            name: m.name,
            description: m.description,
            phone: m.phone,
            currency: m.currency,
            timezone: m.timezone,
            logo_uuid: m.logo_uuid,
            backdrop_uuid: m.backdrop_uuid,
        };
    }

    /** Layout::Settings::Form: true = saved (the form shows "บันทึกแล้ว"); false keeps the bar. */
    @action async save() {
        if (!this.model.currency) {
            this.model.currency = this.currentUser.getOption('whois')?.currency?.code ?? 'USD';
        }
        try {
            await this.model.save();
            return true;
        } catch (error) {
            debug(`Unable to save organization settings : ${error.message}`);
            this.notifications.serverError(error);
            return false;
        }
    }

    /** ยกเลิก: back to the stored organization (uploads not saved are dropped from the form). */
    @action reset() {
        this.model?.rollbackAttributes?.();
    }

    @task *saveSettings(event) {
        event?.preventDefault();

        // The currency picker shows a default (from the user's location, else USD) while the
        // organization has none stored; save what is shown, or revenue/cost widgets fall back to USD.
        if (!this.model.currency) {
            this.model.currency = this.currentUser.getOption('whois')?.currency?.code ?? 'USD';
        }

        try {
            yield this.model.save();
            this.notifications.success(this.intl.t('common.changes-saved'));
        } catch (error) {
            debug(`Unable to save organization settings : ${error.message}`);
            this.notifications.serverError(error);
        }
    }

    /**
     * Upload file to company.
     *
     * @param {String} type
     * @param {File} file
     * @return {Promise}
     * @memberof ConsoleSettingsIndexController
     */
    @action uploadFile(type, file) {
        return this.fetch.uploadFile.perform(
            file,
            {
                path: `uploads/companies/${this.currentUser.companyId}/${type}`,
                key_uuid: this.currentUser.companyId,
                key_type: `company`,
                type,
            },
            (uploadedFile) => {
                this.model.setProperties({
                    [`${type}_uuid`]: uploadedFile.id,
                    [`${type}_url`]: uploadedFile.url,
                    [type]: uploadedFile,
                });
            }
        );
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
