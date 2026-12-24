import { onScopeDispose, readonly, ref, watch } from 'vue'

/**
 * How tall an element is drawn, kept as it grows and shrinks: for something placed beside
 * it that CSS alone cannot place, such as a card under a row of buttons that wraps.
 *
 * @param {import('vue').Ref<?HTMLElement>} element - A template ref
 * @return {import('vue').Ref<number>} Its height in CSS pixels, border and all; 0 while it is not there
 */
export function useElementHeight(element) {
	const height = ref(0)
	let observer = null

	const stop = () => {
		observer?.disconnect()
		observer = null
	}

	watch(element, (shown) => {
		stop()
		height.value = shown?.offsetHeight ?? 0
		if (shown && typeof ResizeObserver !== 'undefined') {
			observer = new ResizeObserver(() => { height.value = shown.offsetHeight })
			observer.observe(shown)
		}
	}, { immediate: true, flush: 'post' })
	onScopeDispose(stop)

	return readonly(height)
}
