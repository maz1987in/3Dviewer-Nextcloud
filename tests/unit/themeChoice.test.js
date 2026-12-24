/**
 * Which theme the viewer opens in: the one last chosen in its tools panel, in this browser,
 * else the one in the personal settings. The panel is told the same one, not the setting's.
 */
import { THEME_SETTINGS } from '../../src/config/viewer-config.js'
import { savedThemeMode, useTheme } from '../../src/composables/useTheme.js'

const opened = () => {
	const theme = useTheme()
	theme.initTheme()
	return theme.currentTheme.value
}

afterEach(() => {
	THEME_SETTINGS.mode = 'auto'
	localStorage.clear()
	jest.restoreAllMocks()
})

test.each([
	['nothing chosen', null, 'auto', 'auto'],
	['the setting', null, 'dark', 'dark'],
	['the choice made in the viewer', 'light', 'dark', 'light'],
	['a stored value that is no theme', 'sepia', 'dark', 'dark'],
	['a setting that is no theme', null, 'sepia', 'auto'],
])('%s', (_label, chosen, setting, expected) => {
	if (chosen) {
		localStorage.setItem('threedviewer:theme', chosen)
	}
	THEME_SETTINGS.mode = setting
	expect(savedThemeMode()).toBe(expected)
	expect(opened()).toBe(expected)
})

test('storage that is blocked leaves the setting', () => {
	THEME_SETTINGS.mode = 'dark'
	jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
	expect(savedThemeMode()).toBe('dark')
})
