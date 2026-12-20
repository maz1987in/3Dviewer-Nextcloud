<template>
	<select :value="variants.shown ?? ''"
		@change="$emit('choose', $event.target.value === '' ? null : parseInt($event.target.value, 10))">
		<option v-if="variants.own" value="">
			{{ t('threedviewer', 'Original') }}
		</option>
		<option v-for="(name, i) in variants.names" :key="i" :value="i">
			{{ name || t('threedviewer', 'Variant {number}', { number: i + 1 }) }}
		</option>
	</select>
</template>

<script>
/**
 * The looks a model comes in (utils/materialVariants.js), to choose one. Whoever shows it
 * gives it its name and its style.
 */
export default {
	name: 'VariantSelect',

	props: {
		// What `variantsOf` gave: the names, whether the file's own look is a choice, and the one showing
		variants: { type: Object, required: true },
	},

	emits: ['choose'],
}
</script>
