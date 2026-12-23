/**
 * The Viewer app of Nextcloud 31-35 takes a one-finger drag across a file for a swipe to the
 * next one, unless the file's component says it uses the drag itself (`update:canSwipe`): on
 * a phone, turning a model opened its neighbour instead.
 */

import ViewerWrapper from '../../../src/views/ViewerWrapper.js'

/** The wrapper as the app's Vue 2 runtime holds it, with only what these hooks use */
const instance = (active) => ({
	active,
	$emit: jest.fn(),
	mountVue3App: jest.fn(),
	...Object.fromEntries(Object.entries(ViewerWrapper.methods).filter(([name]) => name !== 'mountVue3App')),
})
const said = (wrapper) => wrapper.$emit.mock.calls.filter(([event]) => event === 'update:canSwipe').map(([, value]) => value)

it('says the file shown takes the drags', () => {
	const wrapper = instance(true)
	ViewerWrapper.mounted.call(wrapper)

	expect(said(wrapper)).toEqual([false])
	expect(ViewerWrapper.emits).toContain('update:canSwipe')
})

it('says so when it becomes the one shown, not before', () => {
	const wrapper = instance(false)
	ViewerWrapper.mounted.call(wrapper)
	expect(said(wrapper)).toEqual([])

	wrapper.active = true
	ViewerWrapper.watch.active.call(wrapper, true)
	expect(said(wrapper)).toEqual([false])

	ViewerWrapper.watch.active.call(wrapper, false)
	expect(said(wrapper)).toEqual([false])
})

it('gives the swipes back as the viewer closes: the app keeps the answer for the photos opened next', () => {
	const shown = instance(true)
	ViewerWrapper.beforeDestroy.call(shown)
	expect(said(shown)).toEqual([true])

	const beside = instance(false)
	ViewerWrapper.beforeDestroy.call(beside)
	expect(said(beside)).toEqual([])
})
