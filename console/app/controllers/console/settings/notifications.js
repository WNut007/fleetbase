import Controller from '@ember/controller';
import { tracked } from '@glimmer/tracking';
import { action } from '@ember/object';
import { inject as service } from '@ember/service';
import createNotificationKey from '@fleetbase/ember-core/utils/create-notification-key';
import { task } from 'ember-concurrency';
import { hiddenExtensionIds } from '../../../utils/hidden-extensions';

export default class ConsoleSettingsNotificationsController extends Controller {
    @service notifications;
    @service fetch;
    @service store;
    @service currentUser;
    @service intl;
    @tracked notificationSettings = {};
    @tracked notificationTransportMethods = ['email', 'sms'];
    @tracked company;

    /** Set by the route: { package: [notification…] } and who can receive them. */
    @tracked groupedNotifications = {};
    @tracked notifiables = [];

    /** True once the stored settings are loaded (the settings form baselines then). */
    @tracked settingsLoaded = false;

    /** What the settings form tracks. */
    get formValues() {
        const options = this.company?.options ?? {};
        return {
            notificationSettings: this.notificationSettings,
            senderEnabled: options.alpha_numeric_sender_id_enabled === true,
            senderId: options.alpha_numeric_sender_id ?? '',
        };
    }

    /**
     * cc-review-1 §9 (notify.png): one section per package, Thai event names where the engine has them
     * (settings.notifications.events.*), hidden modules (§10, e.g. Storefront) left out.
     */
    get groups() {
        const hidden = hiddenExtensionIds();
        return Object.entries(this.groupedNotifications ?? {})
            .filter(([pkg]) => !hidden.some((id) => String(pkg).toLowerCase().includes(id)))
            .map(([pkg, list]) => {
                const pkgKey = `console.settings.notifications.packages.${pkg}`;
                const name = this.intl.exists(pkgKey) ? this.intl.t(pkgKey) : pkg;
                return {
                    key: pkg,
                    title: name,
                    description: this.intl.t('console.settings.notifications.group-desc', { name }),
                    events: (list ?? []).map((notification) => this.eventView(notification)),
                };
            });
    }

    eventView(notification) {
        const cls = String(notification?.definition ?? '')
            .split(/[\\/]/)
            .pop();
        const slug = cls.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
        const base = `settings.notifications.events.${slug}`;
        const known = slug && this.intl.exists(`${base}.name`);
        return {
            notification,
            key: createNotificationKey(notification.definition, notification.name),
            name: known ? this.intl.t(`${base}.name`) : notification.name,
            help: known ? this.intl.t(`${base}.help`) : notification.description,
        };
    }

    @action recipientsOf(key) {
        return this.notificationSettings?.[key]?.notifiables ?? [];
    }

    /** Recipient names: Thai for the order-dependent ("dynamic") recipients when the engine has them. */
    @action recipientLabel(option) {
        const value = String(option?.value ?? '');
        if (!value.startsWith('dynamic:')) return null;
        const key = `settings.notifications.recipients.${value.slice(8)}`;
        return this.intl.exists(key) ? this.intl.t(key) : null;
    }

    @action recipientHint(option) {
        const value = String(option?.value ?? '');
        const type = value.startsWith('dynamic:')
            ? 'dynamic'
            : String(option?.definition ?? '')
                  .split(/[\\/]/)
                  .pop()
                  .toLowerCase();
        const key = `settings.notifications.recipient-types.${type}`;
        return this.intl.exists(key) ? this.intl.t(key) : null;
    }

    /** Layout::Settings::Form: true = saved (the form shows "บันทึกแล้ว"); false keeps the bar. */
    @action async save() {
        try {
            await this.fetch.post('notifications/save-settings', { notificationSettings: this.notificationSettings ?? {} });
            if (this.company) await this.company.save();
            return true;
        } catch (error) {
            this.notifications.serverError(error);
            return false;
        }
    }

    @action reset() {
        this.company?.rollbackAttributes?.();
        return this.getSettings.perform();
    }

    /**
     * Creates an instance of ConsoleSettingsNotificationsController.
     * @memberof ConsoleSettingsNotificationsController
     */
    constructor() {
        super(...arguments);
        this.getSettings.perform();
    }

    /**
     * Toggles the "Alphanumeric Sender ID" feature for the current company.
     *
     * Updates the company's `options` object by setting the
     * `alpha_numeric_sender_id_enabled` flag. This controls whether the
     * organization uses a custom alphanumeric sender ID when sending SMS.
     *
     * @action
     * @param {boolean} enabled - Whether the feature should be enabled or disabled.
     * @returns {void}
     */
    @action toggleAlphaNumericSenderId(enabled) {
        const currentOptions = this.company.options ?? {};
        this.company.set('options', { ...currentOptions, alpha_numeric_sender_id_enabled: enabled });
    }

    /**
     * Sets the Alphanumeric Sender ID string for the current company.
     *
     * Reads the input's value from the event and updates the company's `options`
     * object by setting the `alpha_numeric_sender_id` field. This value represents
     * the sender name that will appear in outbound SMS messages (subject to carrier
     * support and restrictions).
     *
     * @action
     * @param {Event} event - Input event containing the alphanumeric sender ID value.
     * @returns {void}
     */
    @action setAlphaNumericSenderId(event) {
        const value = event.target.value;
        const currentOptions = this.company.options ?? {};
        this.company.set('options', { ...currentOptions, alpha_numeric_sender_id: value });
    }

    /**
     * Selectes notifiables for settings.
     *
     * @param {Object} notification
     * @param {Array} notifiables
     * @memberof ConsoleSettingsNotificationsController
     */
    @action onSelectNotifiable(notification, notifiables) {
        const notificationKey = createNotificationKey(notification.definition, notification.name);
        const _notificationSettings = { ...this.notificationSettings };
        // a new object per change, so the settings form sees the edit
        _notificationSettings[notificationKey] = { ...(_notificationSettings[notificationKey] ?? {}) };

        _notificationSettings[notificationKey].notifiables = notifiables;
        _notificationSettings[notificationKey].definition = notification.definition;
        _notificationSettings[notificationKey].via = notifiables.map((notifiable) => {
            return {
                identifier: notifiable.value,
                methods: this.notificationTransportMethods,
            };
        });

        this.mutateNotificationSettings(_notificationSettings);
    }

    /**
     * Mutates the notification settings property.
     *
     * @param {Object} [_notificationSettings={}]
     * @memberof ConsoleSettingsNotificationsController
     */
    mutateNotificationSettings(_notificationSettings = {}) {
        this.notificationSettings = {
            ...this.notificationSettings,
            ..._notificationSettings,
        };
    }

    /**
     * Save notification settings.
     *
     * @memberof ConsoleSettingsNotificationsController
     */
    @task *saveSettings() {
        const { notificationSettings } = this;

        try {
            yield this.fetch.post('notifications/save-settings', { notificationSettings: notificationSettings ?? {} });
            yield this.saveCompanyOptions.perform();
            this.notifications.success('Notification settings successfully saved.');
        } catch (error) {
            this.notifications.serverError(error);
        }
    }

    /**
     * Get notification settings.
     *
     * @memberof ConsoleSettingsNotificationsController
     */
    @task *getSettings() {
        try {
            const { notificationSettings } = yield this.fetch.get('notifications/get-settings');
            this.notificationSettings = notificationSettings ?? {};
        } catch (error) {
            this.notifications.serverError(error);
        }
        this.settingsLoaded = true;
    }

    /**
     * Saves the updated company options to the backend.
     *
     * This ember-concurrency task attempts to persist the company's modified
     * `options` object by calling `company.save()`. If the request fails, a server
     * error notification is displayed. No action is taken if no company is loaded.
     *
     * @task
     * @generator
     * @yields {Promise} Resolves when the save request completes.
     * @returns {Promise<void>} Task completion state.
     */
    @task *saveCompanyOptions() {
        if (!this.company) return;

        try {
            yield this.company.save();
        } catch (error) {
            this.notifications.serverError(error);
        }
    }
}
