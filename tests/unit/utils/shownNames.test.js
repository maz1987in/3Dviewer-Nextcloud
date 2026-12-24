/**
 * The names kept in config tables (lighting presets, display units) go through the
 * translations when they are shown, and a month is named in the reader's language. The
 * tables themselves are plain data: a Web Worker loads one of them.
 */
import { useLightingPresets } from '../../../src/composables/useLightingPresets.js'
import { useMeasurement } from '../../../src/composables/useMeasurement.js'
import { useModelStats } from '../../../src/composables/useModelStats.js'
import { LIGHTING_PRESETS } from '../../../src/config/lightingPresets.js'
import { VIEWER_CONFIG } from '../../../src/config/viewer-config.js'
import { lightingPresetName, monthTitle, unitName, unitText } from '../../../src/utils/shownNames.js'

jest.mock('@nextcloud/l10n', () => ({
	translate: (app, text) => `«${text}»`,
	getCanonicalLocale: () => global.document.documentElement.dataset.locale ?? 'en',
}))

const TRANSLATED = /^«.+»$/

afterEach(() => { delete document.documentElement.dataset.locale })

it('every lighting preset has a name that is translated', () => {
	const presets = useLightingPresets().getPresets()
	expect(presets.map(({ name }) => name)).toEqual(Object.keys(LIGHTING_PRESETS))
	presets.forEach(({ label }) => expect(label).toMatch(TRANSLATED))
	expect(lightingPresetName('studio')).toBe('«Studio»')
})

it.each([
	['measurements', () => useMeasurement().getAvailableUnits()],
	['statistics', () => useModelStats().getAvailableUnits()],
])('every display unit offered for %s has a name that is translated', (where, offered) => {
	const units = offered()
	expect(units.map(({ value }) => value)).toEqual(Object.keys(VIEWER_CONFIG.measurement.unitScales))
	units.forEach(({ label }) => expect(label).toMatch(TRANSLATED))
	expect(units.find(({ value }) => value === 'units').suffix).toBe('«units»')
	expect(units.find(({ value }) => value === 'millimeters').suffix).toBe('mm')
})

it('says "units" in the reader’s language after a length in the file’s own numbers', () => {
	expect(unitText(VIEWER_CONFIG.measurement.unitScales.units)).toBe('«units»')
	expect(unitText(VIEWER_CONFIG.measurement.unitScales.inches)).toBe('in')
	expect(unitName('inches')).toBe('«Inches»')
	const measurement = useMeasurement()
	measurement.setUnit('units')
	expect(measurement.convertDistance(2).formatted).toBe('2.000 «units»')
})

it.each([
	['de', 'December 2026', 'Dezember 2026'],
	['fr', 'February 2025', 'février 2025'],
	['en-US', 'May 2024', 'May 2024'],
])('names a month in %s', (locale, name, expected) => {
	document.documentElement.dataset.locale = locale
	expect(monthTitle(name)).toBe(expected)
})

it('names a month by the calendar the files are grouped by, whatever the locale’s own', () => {
	document.documentElement.dataset.locale = 'ar-SA-u-nu-latn'
	expect(monthTitle('December 2026')).toContain('2026')
})

it('leaves a name it cannot read as it is', () => {
	expect(monthTitle('Undated')).toBe('Undated')
})
