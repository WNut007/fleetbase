import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';
import { action } from '@ember/object';

/**
 * A labelled sign-in field: label above, Phosphor icon inside, optional show / hide button for passwords.
 * The caller renders the <Input> itself (so @value bindings, name and autocomplete stay in the page template,
 * where password managers expect them) and takes `type` and `inputClass` from the yielded hash:
 *
 *   <Auth::Field @label="..." @icon="lock-simple" @inputId="password" @reveal={{true}} as |field|>
 *       <Input id="password" @type={{field.type}} class={{field.inputClass}} autocomplete="current-password" ... />
 *   </Auth::Field>
 */
export default class AuthFieldComponent extends Component {
    @tracked revealed = false;

    get type() {
        if (this.args.reveal) {
            return this.revealed ? 'text' : 'password';
        }

        return this.args.type ?? 'text';
    }

    @action toggleReveal() {
        this.revealed = !this.revealed;
    }
}
