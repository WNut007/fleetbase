import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { inject as service } from '@ember/service';
import { action } from '@ember/object';
import { later, cancel } from '@ember/runloop';
import { registerDestructor } from '@ember/destroyable';

/** With one organization the step continues on its own after this long (as the QMS workspace step does). */
export const AUTO_CONTINUE_MS = 1100;

/**
 * Short code for an organization's chip: a leading all-capitals word of 2-4 letters ("DSV Contract Logistics" ->
 * "DSV"), else the initials of the first three words ("Ship Code Training" -> "SCT"), else the first two characters
 * (one-word or Thai names).
 *
 * @param {String} name
 * @return {String}
 */
export function organizationCode(name) {
    const words = String(name ?? '')
        .trim()
        .split(/[\s\-_.,/&()]+/)
        .filter(Boolean);
    if (!words.length) {
        return '?';
    }
    if (/^[A-Z0-9]{2,4}$/.test(words[0])) {
        return words[0];
    }
    const graphemes = (text) => {
        if (typeof Intl !== 'undefined' && Intl.Segmenter) {
            return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment);
        }
        return [...text];
    };
    if (words.length > 1) {
        return words
            .slice(0, 3)
            .map((word) => graphemes(word)[0])
            .join('')
            .toUpperCase();
    }
    return graphemes(words[0]).slice(0, 2).join('').toUpperCase();
}

/**
 * Initials for the user card: first letter of the first two words of the name, else of the email.
 *
 * @param {String} name
 * @param {String} email
 * @return {String}
 */
export function personInitials(name, email) {
    const words = String(name ?? '')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    const source = words.length ? words.slice(0, 2).map((word) => [...word][0]) : [[...String(email ?? '?')][0]];
    return source.join('').toUpperCase();
}

/**
 * Sign-in step 2: choose organization. The organization the user is on now (their last-used one) comes first under
 * "ใช้ล่าสุด", the rest under "องค์กรอื่น · N". With exactly one organization it continues on its own after
 * AUTO_CONTINUE_MS. Picking another organization switches to it (auth/switch-organization, as the header's switcher
 * does) and loads the console from scratch; picking the current one goes straight on. "ไม่ใช่คุณ?" signs out.
 *
 * Core-api keeps no per-organization sign-in time, so rows have no "last used" line.
 *
 * @argument {Object} user  { name, email }
 * @argument {Array} organizations  companies from auth/organizations ({ uuid, name, ... })
 * @argument {String} currentOrganizationId  the user's company_uuid
 */
export default class AuthOrganizationPickerComponent extends Component {
    @service fetch;
    @service session;
    @service router;
    @service notifications;
    @service loginFlow;

    @tracked pickingId = null;

    /** The one-organization auto-continue timer. */
    autoTimer = null;

    constructor() {
        super(...arguments);

        if (this.isSingle) {
            this.autoTimer = later(this, () => this.pick(this.rows[0]), AUTO_CONTINUE_MS);
            registerDestructor(this, () => this.stopAutoContinue());
        }
    }

    get rows() {
        const organizations = (this.args.organizations ?? []).filter((org) => org?.uuid);
        const current = organizations.find((org) => org.uuid === this.args.currentOrganizationId);
        const ordered = current ? [current, ...organizations.filter((org) => org !== current)] : organizations;

        return ordered.map((org, index) => ({
            org,
            uuid: org.uuid,
            name: org.name,
            code: organizationCode(org.name),
            isRecent: index === 0 && Boolean(current),
        }));
    }

    get recent() {
        return this.rows.filter((row) => row.isRecent);
    }

    get others() {
        return this.rows.filter((row) => !row.isRecent);
    }

    get isSingle() {
        return this.rows.length === 1;
    }

    get initials() {
        return personInitials(this.args.user?.name, this.args.user?.email);
    }

    get isBusy() {
        return this.pickingId !== null;
    }

    stopAutoContinue() {
        if (this.autoTimer) {
            cancel(this.autoTimer);
            this.autoTimer = null;
        }
    }

    @action async pick(row) {
        if (!row || this.isBusy || this.isDestroying || this.isDestroyed) {
            return;
        }

        this.stopAutoContinue();

        this.pickingId = row.uuid;
        const next = this.loginFlow.take();

        try {
            if (row.uuid !== this.args.currentOrganizationId) {
                await this.fetch.post('auth/switch-organization', { next: row.uuid });
                this.fetch.flushRequestCache('auth/organizations');
                // Everything loaded so far belongs to the old organization: load the console from scratch.
                return this.loginFlow.go(this.loginFlow.urlFor(next));
            }

            return await this.router.transitionTo(next);
        } catch (error) {
            // A redirect on the way (onboarding, a hook) is not a failure.
            if (error?.name === 'TransitionAborted') {
                return;
            }
            this.loginFlow.next = next === 'console' ? null : next;
            this.pickingId = null;
            this.notifications.serverError(error);
        }
    }

    @action notMe(event) {
        event?.preventDefault?.();
        this.stopAutoContinue();
        this.loginFlow.next = null;

        return this.session.invalidate();
    }
}
