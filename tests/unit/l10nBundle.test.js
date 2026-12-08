/**
 * The browser loads an app's translations from l10n/<lang>.js, which registers them with
 * OC.L10N.register; PHP reads l10n/<lang>.json. Transifex writes only the .json files, so
 * scripts/l10n-bundle.mjs builds the .js from them, and both keep only the entries Nextcloud
 * can use: a plural needs every form its language has, and an empty translation throws in PHP.
 */

import { existsSync, readFileSync, readdirSync } from 'fs'
import path from 'path'
import { register, setLanguage, translate, translatePlural, unregister } from '@nextcloud/l10n'
import { pluralCount, renderBundle, usableTranslations } from '../../scripts/l10n-bundle.mjs'

const ROOT = path.resolve(__dirname, '..', '..')
const L10N = path.join(ROOT, 'l10n')
const AR_PLURALS = 'nplurals=6; plural=n==0?0:n==1?1:n==2?2:n%100>=3 && n%100<=10?3:n%100>=11 && n%100<=99?4:5;'
const NOTES = '_%n note_::_%n notes_'

describe('a language\'s plural form', () => {
	it.each([
		[AR_PLURALS, 6],
		['nplurals=2; plural=(n != 1);', 2],
		['nplurals=1; plural=0;', 1],
	])('counts its forms: %s', (form, count) => {
		expect(pluralCount(form)).toBe(count)
	})

	// A file Transifex writes may carry no plural form: guessing two would let a two-form
	// plural through for Russian or Arabic, and the browser throws for n = 5
	it.each([[undefined], [''], ['plural=(n != 1);']])('counts no forms when the file does not say: %s', (form) => {
		expect(pluralCount(form)).toBe(0)
	})
})

describe('the translations Nextcloud can use', () => {
	const forms = ['٠', '١', '٢', '٣', '٤', '٥'].map(d => `${d} ملاحظة`)

	it('keep a plural that has every form of its language', () => {
		expect(usableTranslations({ [NOTES]: forms }, 6)).toEqual({ [NOTES]: forms })
	})

	it('drop a plural with fewer forms than its language has, so it shows in English', () => {
		expect(usableTranslations({ [NOTES]: forms.slice(0, 2) }, 6)).toEqual({})
	})

	it('drop a plural with an empty form', () => {
		expect(usableTranslations({ [NOTES]: ['', ...forms.slice(1)] }, 6)).toEqual({})
	})

	it('keep no plural when the language\'s count of forms is unknown', () => {
		expect(usableTranslations({ [NOTES]: ['%n заметка', '%n заметки'], Open: 'Открыть' }, 0)).toEqual({ Open: 'Открыть' })
	})

	// Nextcloud's PHP shows "Can not use pipe character in translations" in place of such a text
	it.each([['Ja | Nein'], [['%n Notiz', '%n Notizen | mehr']]])('drop a translation with a pipe character: %j', (value) => {
		const key = Array.isArray(value) ? NOTES : 'Yes or no'
		expect(usableTranslations({ [key]: value }, 2)).toEqual({})
	})

	it('drop an empty translation and keep the rest', () => {
		expect(usableTranslations({ Close: '', Open: 'Öffnen' }, 2)).toEqual({ Open: 'Öffnen' })
	})
})

describe('a browser bundle', () => {
	const load = (source) => {
		// What Nextcloud does with l10n/<lang>.js: run it with OC.L10N.register in scope
		// eslint-disable-next-line no-new-func
		new Function('OC', source)({ L10N: { register } })
	}

	afterEach(() => {
		unregister('threedviewer')
		setLanguage('en')
	})

	it('registers its strings and plurals for the app, picking the form by the page\'s language', () => {
		setLanguage('ar')
		const forms = ['صفر', 'واحدة', 'اثنتان', 'قليلة %n', 'كثيرة %n', 'مئة %n']
		load(renderBundle('threedviewer', { Open: 'فتح', [NOTES]: forms }, AR_PLURALS))

		expect(translate('threedviewer', 'Open')).toBe('فتح')
		expect(translatePlural('threedviewer', '%n note', '%n notes', 3)).toBe('قليلة 3')
		expect(translatePlural('threedviewer', '%n note', '%n notes', 11)).toBe('كثيرة 11')
	})

	it('carries a translation with quotes, a backslash and a line break unchanged', () => {
		setLanguage('de')
		const text = 'Er sagte "Hallo"\\ und \'tschüss\'\nZeile'
		load(renderBundle('threedviewer', { Greeting: text }, 'nplurals=2; plural=(n != 1);'))

		expect(translate('threedviewer', 'Greeting', undefined, undefined, { escape: false })).toBe(text)
	})
})

describe('the translations in the repository', () => {
	const locales = readdirSync(L10N).filter(f => f.endsWith('.json') && f !== 'en.json')

	it('include languages to check', () => {
		expect(locales.length).toBeGreaterThan(0)
	})

	it.each(locales)('%s has a browser bundle built from it, holding only what Nextcloud can use', (file) => {
		const { translations, pluralForm } = JSON.parse(readFileSync(path.join(L10N, file), 'utf-8'))
		const usable = usableTranslations(translations, pluralCount(pluralForm))
		const bundle = path.join(L10N, file.replace(/\.json$/, '.js'))

		expect(translations).toEqual(usable)
		expect(existsSync(bundle)).toBe(true)
		expect(readFileSync(bundle, 'utf-8')).toBe(renderBundle('threedviewer', usable, pluralForm))
	})
})
