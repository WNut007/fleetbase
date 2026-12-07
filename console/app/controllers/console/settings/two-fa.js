import Controller from '@ember/controller';
import { tracked } from '@glimmer/tracking';
import { action } from '@ember/object';
import { inject as service } from '@ember/service';
import { task } from 'ember-concurrency';
import getTwoFaMethods from '@fleetbase/console/utils/get-two-fa-methods';

export default class ConsoleSettingsTwoFaController extends Controller {
    /**
     * Service for handling data fetching.
     *
     * @type {fetch}
     */
    @service fetch;

    /**
     * Service for displaying notifications.
     *
     * @type {notifications}
     */
    @service notifications;

    /**
     * System-wide two-factor authentication configuration.
     *
     * @type {Object}
     */
    @tracked twoFaConfig = {};

    /**
     * User-specific two-factor authentication settings.
     *
     * @type {Object}
     */
    @tracked twoFaSettings = {};

    /**
     * Flag indicating whether system-wide two-factor authentication is enabled.
     *
     * @type {boolean}
     */
    @tracked isSystemTwoFaEnabled = false;

    /**
     * Flag indicating whether system-wide two-factor authentication is enabled.
     *
     * @type {boolean}
     */
    @tracked isUserTwoFaEnabled = false;

    /**
     * Flag indicating whether 2FA enforcement is required.
     *
     * @type {boolean}
     */
    @tracked isTwoFaEnforced = false;

    /**
     * Available two-factor authentication methods.
     *
     * @type {Array}
     */
    @tracked methods = getTwoFaMethods();

    /** True once the organization's settings are loaded (the settings form baselines then). */
    @tracked settingsLoaded = false;

    /** The system-wide switch is off: the page says this setting has no effect yet. */
    get systemTwoFaOff() {
        return this.twoFaConfig?.enabled === false;
    }

    /**
     * Load the 2FA settings this page shows. Called by the route on entry.
     *
     * Not done in the constructor: the router looks a route's controller up to read its
     * query params before the parent route's authentication check has run. After a
     * sign-out reloads the page on this URL, that lookup alone would fire these requests
     * with no session, and each 401 would surface as an "Unauthenticated." error.
     *
     * @method load
     */
    @action load() {
        this.loadSystemTwoFaConfig.perform();
        // cc-review-1 §9: only the organization's settings feed the form. The user's own settings used to load in
        // parallel and overwrite twoFaSettings when they answered last (load race).
        return this.loadCompanyTwoFaSettings.perform();
    }

    /**
     * Handles the event when two-factor authentication is toggled.
     *
     * @method onTwoFaToggled
     * @param {boolean} enabled - Whether two-factor authentication is enabled or not.
     */
    @action onTwoFaToggled(enabled) {
        this.twoFaSettings = {
            ...this.twoFaSettings,
            enabled,
            // enforcing needs 2FA on
            enforced: enabled ? this.twoFaSettings.enforced === true : false,
        };
    }

    /**
     * Handles the event when a two-factor authentication method is selected.
     *
     * @method onTwoFaMethodSelected
     * @param {string} method - The selected two-factor authentication method.
     */
    @action onTwoFaMethodSelected(method) {
        this.twoFaSettings = {
            ...this.twoFaSettings,
            method,
        };
    }

    /**
     * Handles the event when two-factor authentication is toggled.
     *
     * @method onTwoFaToggled
     * @param {boolean} enabled - Whether two-factor authentication is enforced or not.
     */
    @action onTwoFaEnforceToggled(enforced) {
        this.twoFaSettings = {
            ...this.twoFaSettings,
            enforced,
        };
    }

    /**
     * Initiates the task to save user-specific two-factor authentication settings asynchronously.
     *
     * @method saveTwoFactor
     */
    @action saveTwoFactor() {
        this.saveTwoFactorSettingsForCompany.perform(this.twoFaSettings);
    }

    /**
     * Initiates the task to load user-specific two-factor authentication settings asynchronously.
     *
     * @method loadUserTwoFaSettings
     */
    @task *loadCompanyTwoFaSettings() {
        let twoFaSettings = null;
        try {
            twoFaSettings = yield this.fetch.get('companies/two-fa');
            if (twoFaSettings) {
                this.twoFaSettings = { ...twoFaSettings, enabled: twoFaSettings.enabled === true, enforced: twoFaSettings.enforced === true };
                this.isTwoFaEnforced = this.twoFaSettings.enforced;
            }
        } catch (error) {
            this.notifications.serverError(error);
        }
        this.settingsLoaded = true;
        return twoFaSettings;
    }

    /** Layout::Settings::Form: true = saved (the form shows "บันทึกแล้ว"); false keeps the bar. */
    @action async save() {
        try {
            await this.fetch.post('companies/two-fa', { twoFaSettings: this.twoFaSettings });
            return true;
        } catch (error) {
            this.notifications.serverError(error);
            return false;
        }
    }

    /**
     * Initiates the task to load system-wide two-factor authentication configuration asynchronously.
     *
     * @method loadSystemTwoFaConfig
     */
    @task *loadSystemTwoFaConfig() {
        const twoFaConfig = yield this.fetch.get('two-fa/config');

        if (twoFaConfig) {
            this.isSystemTwoFaEnabled = twoFaConfig.enabled;
            this.twoFaConfig = twoFaConfig;
        }
        return twoFaConfig;
    }

    /**
     * Initiates the task to load user-specific two-factor authentication settings asynchronously.
     *
     * @method loadUserTwoFaSettings
     */
    @task *loadUserTwoFaSettings() {
        const twoFaSettings = yield this.fetch.get('users/two-fa');
        if (twoFaSettings) {
            this.isUserTwoFaEnabled = twoFaSettings.enabled;
            this.twoFaSettings = twoFaSettings;
        }
        return twoFaSettings;
    }

    /**
     * Initiates the task to save user-specific two-factor authentication settings for the company asynchronously.
     *
     * @method saveTwoFactorSettingsForCompany
     * @param {Object} twoFaSettings - User-specific two-factor authentication settings.
     */
    @task *saveTwoFactorSettingsForCompany(twoFaSettings = {}) {
        yield this.fetch
            .post('companies/two-fa', { twoFaSettings })
            .then(() => {
                this.notifications.success('2FA Settings saved for organization successfully.');
            })
            .catch((error) => {
                this.notifications.serverError(error);
            });
    }
}
