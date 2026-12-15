import ThemeService from '@fleetbase/ember-core/services/theme';
import { tracked } from '@glimmer/tracking';

/**
 * Ship Code themes: Light Paper ("light"), Slate ("slate", default) and Midnight ("midnight"). The name goes on
 * <html data-theme> (tokens in ember-ui styles/layout/themes.css). Fleetbase's own light / dark mode stays on
 * <body data-theme> and the light-theme / dark-theme body class, so every existing body[data-theme='dark'] rule
 * and Tailwind dark: variant keeps working: Midnight runs in dark mode, the other two in light mode.
 *
 * Persistence: per user in the user options store (`ui-theme`; ember-core keeps `theme` = the light / dark
 * mode), plus a plain localStorage key read by the inline script in index.html so the theme is applied before
 * first paint. The old light / dark option is not migrated: everyone starts on Slate.
 *
 * Mirrors ember-core's ThemeService (applyTheme / activeTheme); re-check on ember-core upgrades (docs/perf-plan.md
 * Upgrade checklist).
 */
export const UI_THEMES = ['light', 'slate', 'midnight', 'green'];
export const DEFAULT_UI_THEME = 'slate';
export const UI_THEME_STORAGE_KEY = 'sc:ui-theme';

const MODE = { light: 'light', slate: 'light', midnight: 'dark', green: 'light' };

/** A theme name from anything a caller passes: a UI theme, or Fleetbase's 'dark' / 'light' mode. */
export function resolveUiTheme(theme) {
    if (UI_THEMES.includes(theme)) {
        return theme;
    }

    if (theme === 'dark') {
        return 'midnight';
    }

    return DEFAULT_UI_THEME;
}

/**
 * The saved theme: the user's option first, then the pre-paint localStorage key, else Slate. A module function, not
 * a #private method: the @tracked field initializer that calls it is compiled outside the class body, where private
 * names are a syntax error ("Private field must be declared in an enclosing class").
 */
function storedUiTheme(currentUser) {
    const fromUser = currentUser?.getOption?.('ui-theme');
    if (UI_THEMES.includes(fromUser)) {
        return fromUser;
    }

    try {
        const fromBrowser = window.localStorage.getItem(UI_THEME_STORAGE_KEY);
        if (UI_THEMES.includes(fromBrowser)) {
            return fromBrowser;
        }
    } catch {
        // Storage unavailable (private mode): fall back to the default.
    }

    return DEFAULT_UI_THEME;
}

export default class AppThemeService extends ThemeService {
    supportsUiThemes = true;

    @tracked uiTheme = storedUiTheme(this.currentUser);

    get activeTheme() {
        return MODE[this.uiTheme];
    }

    set activeTheme(mode) {
        document.body.dataset.theme = mode;
        this.currentTheme = mode;
    }

    syncThemeFromCurrentUser() {
        this.uiTheme = storedUiTheme(this.currentUser);
        super.syncThemeFromCurrentUser();
    }

    initialize(options = {}) {
        this.uiTheme = storedUiTheme(this.currentUser);
        super.initialize(options);
    }

    toggleTheme() {
        const next = this.uiTheme === 'midnight' ? DEFAULT_UI_THEME : 'midnight';
        this.setTheme(next);
        return MODE[next];
    }

    /**
     * Accepts a UI theme name or a light / dark mode (callers written for Fleetbase's toggle).
     *
     * ember-core's initialize() and syncThemeFromCurrentUser() re-apply the current MODE without persisting
     * (applyTheme(this.activeTheme, { persist: false })). For Slate that mode is 'light', which is also the Light
     * Paper theme name, so such a re-apply must keep the current theme instead of reading 'light' as Light Paper.
     */
    applyTheme(theme = DEFAULT_UI_THEME, options = {}) {
        const reapply = options.persist === false && theme === MODE[this.uiTheme];
        const uiTheme = reapply ? this.uiTheme : UI_THEMES.includes(theme) ? theme : resolveUiTheme(theme);
        const persist = options.persist !== false;

        this.uiTheme = uiTheme;
        document.documentElement.dataset.theme = uiTheme;
        try {
            window.localStorage.setItem(UI_THEME_STORAGE_KEY, uiTheme);
        } catch {
            // Storage unavailable (private mode): the theme still applies for this visit.
        }

        if (persist) {
            this.currentUser.setOption('ui-theme', uiTheme);
        }

        // ember-core applies the light / dark mode (body attribute + class, the `theme` option, theme.changed).
        super.applyTheme(MODE[uiTheme], options);
    }
}
