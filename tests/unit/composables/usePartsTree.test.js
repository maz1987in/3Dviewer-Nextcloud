/**
 * The Parts panel's state: the rows it lists as they are opened, what choosing, hiding,
 * isolating and Show all do, that a click on the viewport chooses the part under it (and
 * not after a drag, a click on nothing, or on a part that is hidden), and that an IFC
 * element's properties are asked for when it is chosen and not before.
 */
import * as THREE from 'three'
import { nextTick } from 'vue'
import { usePartsTree } from '../../../src/composables/usePartsTree.js'
import { openIfcProperties } from '../../../src/loaders/ifcProperties.js'
import { partPropertiesOf } from '../../../src/utils/partProperties.js'
import { setFileProperties } from '../../../src/utils/fileProperties.js'
import { searchable } from '../../../src/utils/partSearch.js'
import { SEARCH_LIMIT } from '../../../src/utils/partsTree.js'

jest.mock('../../../src/utils/logger.js', () => ({
	logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}))

jest.mock('../../../src/loaders/ifcProperties.js', () => ({ openIfcProperties: jest.fn() }))

jest.mock('../../../src/utils/partProperties.js', () => {
	const actual = jest.requireActual('../../../src/utils/partProperties.js')
	return { ...actual, partPropertiesOf: jest.fn(actual.partPropertiesOf) }
})

const box = (name, x) => {
	const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial())
	mesh.name = name
	mesh.position.x = x
	return mesh
}

/** Scene > [ Assembly > [Left, Right], Pin ], with the parts in a row along X */
function scene() {
	const left = box('Left', -2)
	const right = box('Right', 2)
	const pin = box('Pin', 0)
	pin.position.y = 4
	const assembly = new THREE.Group()
	assembly.name = 'Assembly'
	assembly.add(left, right)
	const root = new THREE.Group()
	root.add(assembly, pin)
	const world = new THREE.Scene()
	world.add(root)
	world.updateMatrixWorld(true)
	return { world, root, assembly, left, right, pin }
}

const camera = () => {
	const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 100)
	cam.position.set(0, 0, 12)
	cam.lookAt(0, 0, 0)
	cam.updateMatrixWorld(true)
	return cam
}

// A click at a point of the canvas, which is 100 px square
const clickAt = (x, y) => ({
	target: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) },
	clientX: x,
	clientY: y,
})

/** The canvas point a world point lands on */
const screenOf = (cam, point) => {
	const ndc = point.clone().project(cam)
	return [((ndc.x + 1) / 2) * 100, ((1 - ndc.y) / 2) * 100]
}

const labels = (parts) => parts.rows.map((row) => row.label)

describe('the rows', () => {
	it('lists the first level, collapsed, and opens a row on request', () => {
		const { world, root } = scene()
		const parts = usePartsTree()
		parts.init(root, world)

		expect(labels(parts)).toEqual(['Assembly', 'Pin'])
		expect(parts.rows[0]).toMatchObject({ expandable: true, expanded: false, level: 1, posInSet: 1, setSize: 2, parts: 2 })

		parts.toggleExpanded(parts.rows[0].id)
		expect(labels(parts)).toEqual(['Assembly', 'Left', 'Right', 'Pin'])
		expect(parts.rows[1]).toMatchObject({ level: 2, posInSet: 1, setSize: 2, expandable: false })

		parts.toggleExpanded(parts.rows[0].id, false)
		expect(labels(parts)).toEqual(['Assembly', 'Pin'])
	})

	it('starts below a wrapper with one thing in it, so the list is not one line to open', () => {
		const { world } = scene()
		const solo = new THREE.Group()
		const inner = new THREE.Group()
		inner.name = 'Only'
		inner.add(box('A', 0), box('B', 2))
		solo.add(inner)
		const parts = usePartsTree()
		parts.init(solo, world)
		expect(labels(parts)).toEqual(['A', 'B'])
	})

	it('lists matches as a flat list while a filter is typed, with where each is', () => {
		const { world, root } = scene()
		const parts = usePartsTree()
		parts.init(root, world)

		parts.setFilter('ri')
		expect(labels(parts)).toEqual(['Right'])
		expect(parts.rows[0]).toMatchObject({ level: 1, path: 'Assembly', posInSet: 1, setSize: 1 })
		expect(parts.summary).toMatchObject({ searching: true, matches: 1, truncated: false })

		parts.setFilter('')
		expect(labels(parts)).toEqual(['Assembly', 'Pin'])
		expect(parts.summary.searching).toBe(false)
	})

	it('waits for a pause in typing once a search has been slow', () => {
		jest.useFakeTimers({ doNotFake: ['performance'] })
		// Each look at the clock is `step` milliseconds after the last
		let now = 0
		let step = 1
		const clock = jest.spyOn(performance, 'now').mockImplementation(() => (now += step))
		try {
			const { world, root } = scene()
			const parts = usePartsTree()
			parts.init(root, world)

			// Quick searches follow each key
			parts.setFilter('ri')
			expect(labels(parts)).toEqual(['Right'])
			step = 40
			parts.setFilter('i')
			expect(labels(parts)).toEqual(['Right', 'Pin'])

			// That one was slow: the next waits until the typing stops, showing the last meanwhile
			parts.setFilter('p')
			expect(parts.filter).toBe('p')
			expect(labels(parts)).toEqual(['Right', 'Pin'])
			jest.advanceTimersByTime(100)
			parts.setFilter('pi')
			jest.advanceTimersByTime(149)
			expect(labels(parts)).toEqual(['Right', 'Pin'])
			jest.advanceTimersByTime(1)
			expect(labels(parts)).toEqual(['Pin'])

			// A quick search, such as one that stops at the limit, does not end the waiting
			step = 1
			parts.setFilter('ri')
			jest.advanceTimersByTime(150)
			expect(labels(parts)).toEqual(['Right'])
			parts.setFilter('e')
			expect(labels(parts)).toEqual(['Right'])
			jest.advanceTimersByTime(150)
			expect(labels(parts)).toEqual(['Assembly', 'Left'])

			// Emptying the filter is never kept waiting
			parts.setFilter('')
			expect(labels(parts)).toEqual(['Assembly', 'Pin'])
			// Nor is a new model's first search
			const next = scene()
			parts.init(next.root, next.world)
			parts.setFilter('le')
			expect(labels(parts)).toEqual(['Left'])
		} finally {
			clock.mockRestore()
			jest.useRealTimers()
		}
	})

	it('is empty before a model, and after it is cleared', () => {
		const { world, root } = scene()
		const parts = usePartsTree()
		expect(parts.rows).toEqual([])
		parts.init(root, world)
		parts.clear()
		expect(parts.rows).toEqual([])
		expect(parts.summary.loaded).toBe(false)
	})

	it('puts back what was hidden when the model goes', () => {
		const { world, root, pin } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		parts.toggleHidden(parts.rows[1].id)
		expect(pin.visible).toBe(false)
		parts.clear()
		expect(pin.visible).toBe(true)
	})
})

describe('hiding, isolating and Show all', () => {
	it('marks a hidden row, and says how many are hidden', () => {
		const { world, root, pin } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		const pinRow = parts.rows[1]

		parts.toggleHidden(pinRow.id)
		expect(pin.visible).toBe(false)
		expect(parts.rows[1]).toMatchObject({ hidden: true, covered: false })
		expect(parts.summary.hidden).toBe(1)

		parts.toggleHidden(pinRow.id)
		expect(pin.visible).toBe(true)
		expect(parts.summary.hidden).toBe(0)
	})

	it('marks what is inside a hidden row as covered', () => {
		const { world, root, assembly } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		parts.toggleExpanded(parts.rows[0].id, true)

		parts.toggleHidden(parts.rows[0].id)
		expect(assembly.visible).toBe(false)
		expect(parts.rows[1]).toMatchObject({ label: 'Left', covered: true })
	})

	it('isolates the chosen part, and a second press shows what was showing before', () => {
		const { world, root, assembly, pin, left, right } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		parts.toggleExpanded(parts.rows[0].id, true)
		const leftId = parts.rows[1].id

		parts.isolate(leftId)
		expect(left.visible).toBe(true)
		expect(assembly.visible).toBe(true)
		expect(right.visible).toBe(false)
		expect(pin.visible).toBe(false)
		expect(parts.rows[1].isolated).toBe(true)
		expect(parts.summary.isolated).toBe(true)

		parts.isolate(leftId)
		expect(right.visible).toBe(true)
		expect(pin.visible).toBe(true)
		expect(parts.summary.isolated).toBe(false)
	})

	it('Show all restores every part and ends an isolation', () => {
		const { world, root, pin, right } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		parts.toggleExpanded(parts.rows[0].id, true)
		parts.toggleHidden(parts.rows[2].id)
		parts.isolate(parts.rows[1].id)

		parts.showAll()

		expect(pin.visible).toBe(true)
		expect(right.visible).toBe(true)
		expect(parts.summary).toMatchObject({ hidden: 0, isolated: false })
	})

	it('shows every part while an export runs', () => {
		const { world, root, pin } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		parts.toggleHidden(parts.rows[1].id)

		const token = parts.suspend()
		expect(pin.visible).toBe(true)
		parts.resume(token)
		expect(pin.visible).toBe(false)
	})
})

describe('choosing a part', () => {
	it('tints the chosen part and nothing else, and clears the tint when none is chosen', () => {
		const { world, root, left } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		parts.toggleExpanded(parts.rows[0].id, true)
		const materialBefore = left.material

		parts.select(parts.rows[1].id)
		const overlays = world.children.filter((child) => child.name === 'parts-highlight')
		expect(overlays).toHaveLength(1)
		expect(overlays[0].children).toHaveLength(1)
		expect(left.material).toBe(materialBefore)
		expect(parts.rows[1].selected).toBe(true)
		expect(parts.selection).toMatchObject({ label: 'Left', kind: 'part', path: 'Assembly' })

		parts.select(null)
		expect(world.children.filter((child) => child.name === 'parts-highlight')).toHaveLength(0)
		expect(parts.selection).toBeNull()
	})

	it('tints every mesh of a group', () => {
		const { world, root } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		parts.select(parts.rows[0].id)
		const group = world.children.find((child) => child.name === 'parts-highlight')
		expect(group.children).toHaveLength(2)
		expect(parts.selection).toMatchObject({ kind: 'group', parts: 2 })
	})

	it('hides the tint of a part that is hidden', () => {
		const { world, root } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		parts.select(parts.rows[1].id)
		const [overlay] = world.children.find((child) => child.name === 'parts-highlight').children
		expect(overlay.visible).toBe(true)
		parts.toggleHidden(parts.rows[1].id)
		expect(overlay.visible).toBe(false)
		parts.toggleHidden(parts.rows[1].id)
		expect(overlay.visible).toBe(true)
	})

	it('clears the choice, and the tint, when the list goes off screen', () => {
		const { world, root } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		parts.setActive(true)
		parts.select(parts.rows[1].id)
		parts.setActive(false)
		expect(parts.selectedId).toBeNull()
		expect(world.children.some((child) => child.name === 'parts-highlight')).toBe(false)
	})

	it('zooms to the box around the chosen part, and not to a hidden part', () => {
		const { world, root } = scene()
		const zoomTo = jest.fn()
		const parts = usePartsTree({ zoomTo })
		parts.init(root, world)

		parts.zoomToPart(parts.rows[1].id)
		expect(zoomTo).toHaveBeenCalledTimes(1)
		const target = zoomTo.mock.calls[0][0]
		expect(target.min.y).toBeCloseTo(3.5)
		expect(target.max.y).toBeCloseTo(4.5)

		parts.toggleHidden(parts.rows[1].id)
		parts.zoomToPart(parts.rows[1].id)
		expect(zoomTo).toHaveBeenCalledTimes(1)
	})
})

describe('choosing several parts', () => {
	const opened = () => {
		const { world, root, ...nodes } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		parts.toggleExpanded(parts.rows[0].id, true)
		const id = (label) => parts.rows.find((row) => row.label === label).id
		const tinted = () => world.children.find((child) => child.name === 'parts-highlight')?.children.length ?? 0
		return { world, root, parts, id, tinted, ...nodes }
	}

	it('adds a part with a toggle and takes it out again, tinting every one chosen', () => {
		const { parts, id, tinted } = opened()

		parts.select(id('Left'))
		parts.select(id('Pin'), 'toggle')

		expect(parts.selectedIds).toEqual([id('Left'), id('Pin')])
		expect(parts.selectedId).toBe(id('Pin'))
		expect(parts.rows.filter((row) => row.selected).map((row) => row.label)).toEqual(['Left', 'Pin'])
		expect(parts.selection).toBeNull()
		expect(parts.chosen).toMatchObject({ count: 2, ids: [id('Left'), id('Pin')], names: ['Left', 'Pin'], more: 0 })
		expect(tinted()).toBe(2)

		parts.select(id('Pin'), 'toggle')
		expect(parts.selectedIds).toEqual([id('Left')])
		// The list stays where the row was taken out, not back at another one chosen
		expect(parts.selectedId).toBeNull()
		expect(parts.selection).toMatchObject({ label: 'Left' })
		expect(tinted()).toBe(1)
		// A Shift choice still runs from the last one chosen
		parts.select(id('Right'), 'range')
		expect(parts.selectedIds).toEqual([id('Left'), id('Right')])
		parts.select(id('Right'))
		parts.select(id('Left'), 'toggle')
		parts.select(id('Right'), 'toggle')
		expect(parts.selectedIds).toEqual([id('Left')])
		parts.select(id('Pin'), 'toggle')
		parts.select(id('Left'), 'toggle')
		// Taking out another row than the last one chosen leaves the list on that one
		expect(parts.selectedId).toBe(id('Pin'))
		parts.select(id('Pin'), 'toggle')
		parts.select(id('Left'))

		// A plain choice is one part again
		parts.select(id('Pin'), 'toggle')
		parts.select(id('Right'))
		expect(parts.selectedIds).toEqual([id('Right')])
	})

	it('chooses every row from the last one chosen, in the list as it is shown', () => {
		const { parts, id } = opened()

		parts.select(id('Left'))
		parts.select(id('Pin'), 'range')
		expect(parts.selectedIds).toEqual([id('Left'), id('Right'), id('Pin')])
		// The anchor stays where the range began
		parts.select(id('Assembly'), 'range')
		expect(parts.selectedIds).toEqual([id('Assembly'), id('Left')])

		// With a filter typed, over its matches
		const right = id('Right')
		const pin = id('Pin')
		parts.setFilter('i')
		expect(labels(parts)).toEqual(['Right', 'Pin'])
		parts.select(pin)
		parts.select(right, 'range')
		expect(parts.selectedIds).toEqual([right, pin])
	})

	it('names the first ten chosen, and says how many more there are', () => {
		const root = new THREE.Group()
		for (let i = 1; i <= 12; i++) {
			root.add(box(`Part ${i}`, i))
		}
		const world = new THREE.Scene()
		world.add(root)
		const parts = usePartsTree()
		parts.init(root, world)

		parts.select(parts.rows[0].id)
		parts.select(parts.rows[11].id, 'range')
		expect(parts.chosen.count).toBe(12)
		expect(parts.chosen.names).toHaveLength(10)
		expect(parts.chosen.names[0]).toBe('Part 1')
		expect(parts.chosen.more).toBe(2)
	})

	it('hides every chosen part, and shows them when all are hidden, a row inside another included', () => {
		const { parts, id, assembly, left, right } = opened()

		parts.select(id('Left'))
		parts.select(id('Right'), 'toggle')
		parts.toggleHidden(parts.chosen.ids)
		expect([left.visible, right.visible]).toEqual([false, false])
		expect(parts.chosen.hidden).toBe(true)
		parts.toggleHidden(parts.chosen.ids)
		expect([left.visible, right.visible]).toEqual([true, true])
		expect(parts.chosen.hidden).toBe(false)

		parts.select(id('Assembly'))
		parts.select(id('Left'), 'toggle')
		parts.toggleHidden(parts.chosen.ids)
		expect(assembly.visible).toBe(false)
		expect(parts.chosen).toMatchObject({ hidden: true, covered: false })
		parts.toggleHidden(parts.chosen.ids)
		expect([assembly.visible, left.visible]).toEqual([true, true])
		expect(parts.summary.hidden).toBe(0)
	})

	it('isolates the chosen parts together, and a second press ends it', () => {
		const { parts, id, assembly, left, right, pin } = opened()

		parts.select(id('Left'))
		parts.select(id('Pin'), 'toggle')
		parts.isolate(parts.chosen.ids)

		expect([left.visible, pin.visible, assembly.visible, right.visible]).toEqual([true, true, true, false])
		expect(parts.rows.filter((row) => row.isolated).map((row) => row.label)).toEqual(['Left', 'Pin'])
		expect(parts.chosen.isolated).toBe(true)
		expect(parts.summary.isolated).toBe(true)

		// Another part chosen: what is isolated is no longer what is chosen
		parts.select(id('Right'), 'toggle')
		expect(parts.chosen.isolated).toBe(false)
		parts.select(id('Right'), 'toggle')

		parts.isolate(parts.chosen.ids)
		expect(right.visible).toBe(true)
		expect(parts.summary.isolated).toBe(false)
		expect(parts.chosen.isolated).toBe(false)
	})

	it('zooms to the box around every chosen part', () => {
		const { world, root } = scene()
		const zoomTo = jest.fn()
		const parts = usePartsTree({ zoomTo })
		parts.init(root, world)
		parts.toggleExpanded(parts.rows[0].id, true)

		parts.zoomToPart([parts.rows[1].id, parts.rows[3].id])
		const target = zoomTo.mock.calls[0][0]
		expect(target.min.x).toBeCloseTo(-2.5)
		expect(target.max.y).toBeCloseTo(4.5)
	})

	it('adds the part under a Ctrl-, Cmd- or Shift-click on the model, and keeps the choice over nothing', () => {
		const { parts, id } = opened()
		const cam = camera()
		const at = (x, extra) => ({ ...clickAt(...screenOf(cam, new THREE.Vector3(x, 0, 0))), ...extra })

		parts.handleClick(at(-2), cam)
		parts.handleClick(at(2, { ctrlKey: true }), cam)
		expect(parts.selectedIds).toEqual([id('Left'), id('Right')])
		parts.handleClick(at(2, { metaKey: true }), cam)
		expect(parts.selectedIds).toEqual([id('Left')])
		parts.handleClick(at(2, { shiftKey: true }), cam)
		expect(parts.selectedIds).toEqual([id('Left'), id('Right')])

		parts.handleClick({ ...clickAt(2, 2), ctrlKey: true }, cam)
		expect(parts.selectedIds).toEqual([id('Left'), id('Right')])
		parts.handleClick(clickAt(2, 2), cam)
		expect(parts.selectedIds).toEqual([])
	})

	it('adds a tapped part while the panel is choosing several by touch, and keeps the choice over nothing', () => {
		const { parts, id } = opened()
		const cam = camera()
		const at = (x) => clickAt(...screenOf(cam, new THREE.Vector3(x, 0, 0)))

		parts.handleClick(at(-2), cam)
		parts.setAdding(true)
		parts.handleClick(at(2), cam)
		expect(parts.selectedIds).toEqual([id('Left'), id('Right')])
		parts.handleClick(clickAt(2, 2), cam)
		expect(parts.selectedIds).toEqual([id('Left'), id('Right')])
		parts.handleClick(at(2), cam)
		expect(parts.selectedIds).toEqual([id('Left')])

		parts.setAdding(false)
		parts.handleClick(at(2), cam)
		expect(parts.selectedIds).toEqual([id('Right')])
	})

	it('forgets the choice when the list goes off screen, and with the model', () => {
		const { parts, id, world, root } = opened()
		parts.setActive(true)
		parts.select(id('Left'))
		parts.select(id('Pin'), 'toggle')
		parts.setActive(false)
		expect(parts.selectedIds).toEqual([])
		expect(parts.chosen.count).toBe(0)

		parts.select(id('Left'))
		parts.select(id('Pin'), 'toggle')
		parts.init(root, world)
		expect(parts.selectedIds).toEqual([])
	})
})

describe('a click on the viewport', () => {
	it('chooses the part under it, opening the rows above it', () => {
		const { world, root, right } = scene()
		const cam = camera()
		const parts = usePartsTree()
		parts.init(root, world)

		const [x, y] = screenOf(cam, new THREE.Vector3(2, 0, 0))
		expect(parts.handleClick(clickAt(x, y), cam)).toBe(true)

		expect(parts.selectedId).toBe(right.uuid)
		expect(labels(parts)).toEqual(['Assembly', 'Left', 'Right', 'Pin'])
		expect(parts.rows[2].selected).toBe(true)
	})

	it('clears the choice when it lands on nothing', () => {
		const { world, root } = scene()
		const cam = camera()
		const parts = usePartsTree()
		parts.init(root, world)
		parts.select(parts.rows[1].id)

		parts.handleClick(clickAt(2, 2), cam)
		expect(parts.selectedId).toBeNull()
	})

	it('is not a choice when the pointer moved between going down and coming up', () => {
		const { world, root } = scene()
		const cam = camera()
		const parts = usePartsTree()
		parts.init(root, world)
		const [x, y] = screenOf(cam, new THREE.Vector3(2, 0, 0))

		parts.notePointerDown({ clientX: x + 30, clientY: y })
		expect(parts.handleClick(clickAt(x, y), cam)).toBe(false)
		expect(parts.selectedId).toBeNull()

		parts.notePointerDown({ clientX: x + 1, clientY: y })
		expect(parts.handleClick(clickAt(x, y), cam)).toBe(true)
		expect(parts.selectedId).not.toBeNull()
	})

	it('passes through a hidden part to the one behind it, and picks nothing in a hidden group', () => {
		const { world, root, left } = scene()
		const cam = camera()
		const behind = box('Behind', -2)
		behind.position.z = -3
		root.add(behind)
		world.updateMatrixWorld(true)
		const parts = usePartsTree()
		parts.init(root, world)
		const [x, y] = screenOf(cam, new THREE.Vector3(-2, 0, 0))

		parts.handleClick(clickAt(x, y), cam)
		expect(parts.selectedId).toBe(left.uuid)

		left.visible = false
		parts.handleClick(clickAt(x, y), cam)
		expect(parts.selectedId).toBe(behind.uuid)

		behind.visible = false
		parts.handleClick(clickAt(x, y), cam)
		expect(parts.selectedId).toBeNull()
	})

	it('does not pick the tint it draws itself', () => {
		const { world, root, left } = scene()
		const cam = camera()
		const parts = usePartsTree()
		parts.init(root, world)
		parts.toggleExpanded(parts.rows[0].id, true)
		parts.select(left.uuid)
		const [x, y] = screenOf(cam, new THREE.Vector3(-2, 0, 0))
		parts.handleClick(clickAt(x, y), cam)
		expect(parts.selectedId).toBe(left.uuid)
	})
})

describe('IFC properties', () => {
	const ifcScene = () => {
		const wall = box('North wall', 0)
		wall.userData.ifc = { expressID: 26, name: 'North wall', typeLabel: 'Wall', storey: 'Level 1', globalId: 'abc' }
		const slab = box('Slab 1', 3)
		slab.userData.ifc = { expressID: 27, name: 'Slab 1', typeLabel: 'Slab' }
		const root = new THREE.Group()
		root.add(wall, slab)
		const world = new THREE.Scene()
		world.add(root)
		world.updateMatrixWorld(true)
		return { world, root }
	}

	it('asks for an element\'s properties when it is chosen, not before', async () => {
		const readIfcProperties = jest.fn().mockResolvedValue({ sets: [{ name: 'Pset_WallCommon', fromType: false, properties: [{ name: 'FireRating', value: '2HR' }] }] })
		const { world, root } = ifcScene()
		const parts = usePartsTree({ readIfcProperties })
		parts.init(root, world)
		expect(readIfcProperties).not.toHaveBeenCalled()

		parts.select(parts.rows[0].id)
		expect(parts.selection.ifc).toMatchObject({ type: 'Wall', storey: 'Level 1', globalId: 'abc', state: 'loading', sets: [] })
		await nextTick()
		await Promise.resolve()
		await nextTick()

		expect(readIfcProperties).toHaveBeenCalledWith(26)
		expect(parts.selection.ifc.state).toBe('ready')
		expect(parts.selection.ifc.sets[0].properties).toEqual([{ name: 'FireRating', value: '2HR' }])
	})

	it('says so when an element has none, and when they could not be read', async () => {
		const readIfcProperties = jest.fn()
			.mockResolvedValueOnce({ sets: [] })
			.mockRejectedValueOnce(new Error('no wasm'))
		const { world, root } = ifcScene()
		const parts = usePartsTree({ readIfcProperties })
		parts.init(root, world)

		parts.select(parts.rows[0].id)
		await new Promise((resolve) => setTimeout(resolve))
		expect(parts.selection.ifc.state).toBe('none')

		parts.select(parts.rows[1].id)
		await new Promise((resolve) => setTimeout(resolve))
		expect(parts.selection.ifc.state).toBe('error')
	})

	it('does not show an earlier element\'s properties on the one chosen since', async () => {
		let release
		const readIfcProperties = jest.fn()
			.mockReturnValueOnce(new Promise((resolve) => { release = resolve }))
			.mockResolvedValueOnce({ sets: [] })
		const { world, root } = ifcScene()
		const parts = usePartsTree({ readIfcProperties })
		parts.init(root, world)

		parts.select(parts.rows[0].id)
		parts.select(parts.rows[1].id)
		release({ sets: [{ name: 'First', fromType: false, properties: [{ name: 'a', value: 'b' }] }] })
		await new Promise((resolve) => setTimeout(resolve))

		expect(parts.selection.label).toBe('Slab 1')
		expect(parts.selection.ifc.sets).toEqual([])
	})

	it('reads the properties of one element only, and of the one left when the others are taken out', async () => {
		const readIfcProperties = jest.fn().mockResolvedValue({ sets: [] })
		const { world, root } = ifcScene()
		const parts = usePartsTree({ readIfcProperties })
		parts.init(root, world)
		const settle = async () => { await nextTick(); await Promise.resolve(); await nextTick() }

		parts.select(parts.rows[0].id)
		parts.select(parts.rows[1].id, 'toggle')
		await settle()
		expect(readIfcProperties.mock.calls).toEqual([[26]])
		expect(parts.selection).toBeNull()

		parts.select(parts.rows[0].id, 'toggle')
		await settle()
		expect(readIfcProperties.mock.calls).toEqual([[26], [27]])
		expect(parts.selection.ifc.type).toBe('Slab')
	})

	it('has no properties to show for a part that is not an IFC element', () => {
		const { world, root } = scene()
		const parts = usePartsTree({ readIfcProperties: jest.fn() })
		parts.init(root, world)
		parts.select(parts.rows[1].id)
		expect(parts.selection.ifc).toBeNull()
	})
})

describe('what the file says about a part', () => {
	it('shows a glTF part\'s custom properties, and nothing for a part its file says nothing about', () => {
		const { world, root, pin } = scene()
		setFileProperties(pin, { kind: 'gltf', node: { partNumber: 'P-7' }, mesh: null })
		const parts = usePartsTree()
		parts.init(root, world)

		parts.select(parts.rows[1].id)
		expect(parts.selection.file).toEqual({ facts: [], sets: [{ name: 'Custom properties', properties: [{ name: 'partNumber', value: 'P-7' }] }] })
		expect(parts.selection.ifc).toBeNull()

		parts.select(parts.rows[0].id)
		expect(parts.selection.file).toBeNull()
	})

	it('describes a chosen part once, however often the list changes while it is chosen', () => {
		const { world, root, pin } = scene()
		setFileProperties(pin, { kind: 'gltf', node: { partNumber: 'P-7' }, mesh: null })
		const parts = usePartsTree()
		parts.init(root, world)
		partPropertiesOf.mockClear()

		parts.select(parts.rows[1].id)
		expect(parts.selection.file.sets).toHaveLength(1)
		parts.toggleHidden(parts.rows[0].id)
		expect(parts.selection.file.sets).toHaveLength(1)
		parts.toggleHidden(parts.rows[0].id)
		expect(parts.selection.file.sets).toHaveLength(1)

		expect(partPropertiesOf).toHaveBeenCalledTimes(1)
	})

	it('leaves an IFC element to its own properties', () => {
		const wall = box('North wall', 0)
		wall.userData.ifc = { expressID: 26, name: 'North wall', typeLabel: 'Wall' }
		const root = new THREE.Group()
		root.add(wall, box('Other', 3))
		const world = new THREE.Scene()
		world.add(root)
		const parts = usePartsTree({ readIfcProperties: jest.fn().mockResolvedValue({ sets: [] }) })
		parts.init(root, world)

		parts.select(parts.rows[0].id)

		expect(parts.selection.file).toBeNull()
		expect(parts.selection.ifc).toMatchObject({ type: 'Wall' })
	})
})

describe('searching what the file says about a part', () => {
	const settle = () => new Promise((resolve) => setTimeout(resolve))

	const ifcScene = () => {
		const wall = box('North wall', 0)
		wall.userData.ifc = { expressID: 26, name: 'North wall', typeLabel: 'Wall', globalId: '2O2Fr$t4X7Zf8NOew3FLOH' }
		const slab = box('Slab 1', 3)
		slab.userData.ifc = { expressID: 27, name: 'Slab 1', typeLabel: 'Slab' }
		const root = new THREE.Group()
		root.add(wall, slab)
		const world = new THREE.Scene()
		world.add(root)
		return { world, root }
	}
	const fireRated = () => new Map([[27, [[searchable('FireRating', '2HR')]]]])

	it('finds a glTF part by a custom property, after the parts whose name matches, and says which property', () => {
		const { world, root, pin } = scene()
		setFileProperties(pin, { kind: 'gltf', node: { partNumber: 'Left-7' }, mesh: null })
		const parts = usePartsTree()
		parts.init(root, world)

		parts.setFilter('left')
		expect(parts.rows.map((row) => [row.label, row.matched])).toEqual([
			['Left', null],
			['Pin', { name: 'partNumber', value: 'Left-7' }],
		])
		expect(parts.summary.matches).toBe(2)
	})

	it('describes a part once, however often it is searched and chosen', () => {
		const { world, root, pin } = scene()
		setFileProperties(pin, { kind: 'gltf', node: { partNumber: 'P-7' }, mesh: null })
		const parts = usePartsTree()
		parts.init(root, world)
		partPropertiesOf.mockClear()

		parts.setFilter('p-')
		parts.setFilter('p-7')
		parts.select(parts.rows[0].id)
		expect(parts.selection.label).toBe('Pin')
		expect(partPropertiesOf.mock.calls.filter(([record]) => record.label === 'Pin')).toHaveLength(1)
	})

	it('reads an IFC model\'s properties once, on the first search, and lists the match when they are read', async () => {
		let release
		const indexIfcProperties = jest.fn(() => new Promise((resolve) => { release = resolve }))
		const { world, root } = ifcScene()
		const parts = usePartsTree({ readIfcProperties: jest.fn(), indexIfcProperties })
		parts.init(root, world)
		parts.setFilter('')
		expect(indexIfcProperties).not.toHaveBeenCalled()

		parts.setFilter('2hr')
		expect(indexIfcProperties).toHaveBeenCalledTimes(1)
		expect([...indexIfcProperties.mock.calls[0][0]].sort()).toEqual([26, 27])
		expect(parts.summary.propertySearch).toBe('reading')
		expect(parts.rows).toEqual([])

		release(fireRated())
		await settle()
		expect(parts.summary.propertySearch).toBe('ready')
		expect(parts.rows.map((row) => [row.label, row.matched])).toEqual([['Slab 1', { name: 'FireRating', value: '2HR' }]])

		parts.setFilter('')
		parts.setFilter('2h')
		expect(indexIfcProperties).toHaveBeenCalledTimes(1)
	})

	it('finds an IFC element by its Global ID without reading the file', () => {
		const indexIfcProperties = jest.fn(() => new Promise(() => {}))
		const { world, root } = ifcScene()
		const parts = usePartsTree({ readIfcProperties: jest.fn(), indexIfcProperties })
		parts.init(root, world)

		parts.setFilter('2o2fr$t4')
		expect(parts.rows.map((row) => [row.label, row.matched])).toEqual([['North wall', { name: 'Global ID', value: '2O2Fr$t4X7Zf8NOew3FLOH' }]])
	})

	it('still matches names when the properties could not be read, and says so', async () => {
		const indexIfcProperties = jest.fn().mockRejectedValue(new Error('no wasm'))
		const { world, root } = ifcScene()
		const parts = usePartsTree({ readIfcProperties: jest.fn(), indexIfcProperties })
		parts.init(root, world)

		parts.setFilter('slab')
		await settle()
		expect(parts.summary.propertySearch).toBe('failed')
		expect(parts.rows.map((row) => row.label)).toEqual(['Slab 1'])
	})

	it('drops what was read for a model replaced meanwhile', async () => {
		let release
		const indexIfcProperties = jest.fn()
			.mockImplementationOnce(() => new Promise((resolve) => { release = resolve }))
			.mockImplementationOnce(() => new Promise(() => {}))
		const first = ifcScene()
		const parts = usePartsTree({ readIfcProperties: jest.fn(), indexIfcProperties })
		parts.init(first.root, first.world)
		parts.setFilter('2hr')

		const second = ifcScene()
		parts.init(second.root, second.world)
		release(fireRated())
		await settle()
		expect(parts.summary.propertySearch).toBe('idle')

		parts.setFilter('2hr')
		expect(indexIfcProperties).toHaveBeenCalledTimes(2)
		expect(parts.summary.propertySearch).toBe('reading')
		expect(parts.rows).toEqual([])
	})

	it('lists an element drawn with several meshes once, not once for each mesh', async () => {
		// As applyIfcStructure groups an element's meshes: each mesh keeps its own express ID
		const window = new THREE.Group()
		window.name = 'Window'
		window.userData.ifc = { expressID: 27, name: 'Window', typeLabel: 'Window' }
		for (const name of ['Window (1/2)', 'Window (2/2)']) {
			const mesh = box(name, 0)
			mesh.userData.ifc = { expressID: 27 }
			window.add(mesh)
		}
		const root = new THREE.Group()
		root.add(window, box('Other', 3))
		const world = new THREE.Scene()
		world.add(root)
		const parts = usePartsTree({ readIfcProperties: jest.fn(), indexIfcProperties: jest.fn().mockResolvedValue(fireRated()) })
		parts.init(root, world)

		parts.setFilter('2hr')
		await settle()
		expect(parts.rows.map((row) => row.label)).toEqual(['Window'])
	})

	it('reads nothing for a model with no IFC elements', () => {
		const indexIfcProperties = jest.fn()
		const { world, root } = scene()
		const parts = usePartsTree({ indexIfcProperties })
		parts.init(root, world)
		parts.setFilter('pin')
		expect(indexIfcProperties).not.toHaveBeenCalled()
		expect(parts.summary.propertySearch).toBe('idle')
	})
})

describe('element types of a model that is not an IFC', () => {
	it('lists none', () => {
		const { world, root } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		expect(parts.types).toEqual([])
		expect(parts.typesKind).toBeNull()
		parts.setTypeHidden('Wall', true)
		expect(parts.summary.hidden).toBe(0)
	})
})

describe('a Rhino model\'s layers', () => {
	const rhinoScene = () => {
		const object = (name, layerIndex, x, visible = true) => {
			const m = box(name, x)
			m.userData = { objectType: 'Mesh', attributes: { layerIndex } }
			m.visible = visible
			return m
		}
		const file = new THREE.Object3D()
		file.userData = {
			objectType: 'File3dm',
			layers: [
				{ name: 'Walls', fullPath: 'Walls', visible: true },
				{ name: 'Construction', fullPath: 'Construction', visible: false },
			],
		}
		file.add(object('North wall', 0, -2), object('South wall', 0, 2), object('Guide', 1, 0, false))
		const root = new THREE.Group()
		root.add(file)
		const world = new THREE.Scene()
		world.add(root)
		world.updateMatrixWorld(true)
		return { world, root }
	}

	it('lists the layers with a switch each, a layer the file hides off', () => {
		const { world, root } = rhinoScene()
		const parts = usePartsTree()
		parts.init(root, world)

		expect(parts.typesKind).toBe('layers')
		expect(parts.types).toEqual([
			{ label: 'Construction', count: 1, shown: 0 },
			{ label: 'Walls', count: 2, shown: 2 },
		])

		parts.setTypeHidden('Walls', true)
		expect(parts.types[1].shown).toBe(0)
		expect(parts.summary.hidden).toBe(2)
		parts.setTypeHidden('Construction', false)
		expect(parts.types[0].shown).toBe(1)

		// Show all: as the file had it
		parts.showAll()
		expect(parts.types.map((type) => type.shown)).toEqual([0, 2])
	})
})

describe('an IFC model drawn from geometry alone', () => {
	const drawn = () => {
		const root = new THREE.Group()
		for (const [expressID, x] of [[26, 0], [30, 2], [50, 4]]) {
			const mesh = box(`IFC_${expressID}_1`, x)
			mesh.userData.ifc = { expressID, geometryExpressID: 1 }
			root.add(mesh)
		}
		const world = new THREE.Scene()
		world.add(root)
		world.updateMatrixWorld(true)
		return { world, root }
	}
	const reader = () => ({
		describe: jest.fn(() => ({
			elements: new Map([
				[26, { expressID: 26, typeLabel: 'Wall', name: 'North wall', globalId: '' }],
				[30, { expressID: 30, typeLabel: 'Wall', name: 'South wall', globalId: '' }],
				[50, { expressID: 50, typeLabel: 'Slab', name: 'Slab 1', globalId: '' }],
			]),
			containerOf: new Map([[26, 17], [30, 17]]),
			containers: new Map([[17, { expressID: 17, typeLabel: 'Building Storey', name: 'Level 1' }]]),
		})),
		read: jest.fn().mockResolvedValue({ sets: [] }),
		dispose: jest.fn(),
	})

	it('opens the file, and names and groups the elements, only when the list is made', async () => {
		const file = {}
		const r = reader()
		openIfcProperties.mockResolvedValue(r)
		const { world, root } = drawn()
		const parts = usePartsTree({ sourceFile: () => file })
		expect(openIfcProperties).not.toHaveBeenCalled()

		parts.init(root, world)
		expect(parts.summary.preparing).toBe(true)
		expect(parts.rows).toEqual([])
		await new Promise((resolve) => setTimeout(resolve))

		expect(openIfcProperties).toHaveBeenCalledWith(file)
		expect(r.describe).toHaveBeenCalledWith(new Set([26, 30, 50]))
		expect(parts.summary.preparing).toBe(false)
		expect(labels(parts)).toEqual(['Slab 1', 'Level 1'])
		// The same file reads the properties of the element chosen: it is not opened again
		parts.toggleExpanded(parts.rows[1].id, true)
		parts.select(parts.rows[2].id)
		await new Promise((resolve) => setTimeout(resolve))
		expect(r.read).toHaveBeenCalledWith(26)
		expect(openIfcProperties).toHaveBeenCalledTimes(1)

		parts.clear()
		await new Promise((resolve) => setTimeout(resolve))
		expect(r.dispose).toHaveBeenCalled()
	})

	it('lists the element types, and hides and shows a type\'s elements together', async () => {
		openIfcProperties.mockResolvedValue(reader())
		const { world, root } = drawn()
		const parts = usePartsTree({ sourceFile: () => ({}) })
		parts.init(root, world)
		await new Promise((resolve) => setTimeout(resolve))

		expect(parts.typesKind).toBe('ifc')
		expect(parts.types).toEqual([
			{ label: 'Slab', count: 1, shown: 1 },
			{ label: 'Wall', count: 2, shown: 2 },
		])

		parts.setTypeHidden('Wall', true)
		expect(parts.types[1]).toEqual({ label: 'Wall', count: 2, shown: 0 })
		expect(parts.summary.hidden).toBe(2)
		expect(root.getObjectByName('North wall').visible).toBe(false)
		// Its rows say so, as for a part hidden with Hide
		parts.toggleExpanded(parts.rows[1].id, true)
		expect(parts.rows.filter((row) => row.hidden).map((row) => row.label)).toEqual(['North wall', 'South wall'])

		// One wall shown again with its row: the type is partly shown
		parts.toggleHidden(parts.rows.find((row) => row.label === 'North wall').id)
		expect(parts.types[1].shown).toBe(1)

		parts.showAll()
		expect(parts.types[1].shown).toBe(2)
		parts.setTypeHidden('Wall', true)
		parts.setTypeHidden('Wall', false)
		expect(parts.types[1].shown).toBe(2)
		expect(parts.summary.hidden).toBe(0)
	})

	it('tints the chosen element again when its type is hidden and shown', async () => {
		openIfcProperties.mockResolvedValue(reader())
		const { world, root } = drawn()
		const parts = usePartsTree({ sourceFile: () => ({}) })
		parts.init(root, world)
		await new Promise((resolve) => setTimeout(resolve))
		parts.toggleExpanded(parts.rows[1].id, true)
		parts.select(parts.rows.find((row) => row.label === 'North wall').id)
		// The tint of a hidden part is kept and not drawn, as for a part hidden with Hide
		const tinted = () => world.children.filter((child) => child.name === 'parts-highlight').reduce((n, g) => n + g.children.filter((overlay) => overlay.visible).length, 0)
		expect(tinted()).toBe(1)

		parts.setTypeHidden('Wall', true)
		expect(tinted()).toBe(0)
		parts.setTypeHidden('Wall', false)
		expect(tinted()).toBe(1)
	})

	it('shows the elements by their express IDs when the file cannot be read', async () => {
		openIfcProperties.mockRejectedValue(new Error('no wasm'))
		const { world, root } = drawn()
		const parts = usePartsTree({ sourceFile: () => ({}) })
		parts.init(root, world)
		await new Promise((resolve) => setTimeout(resolve))
		expect(parts.summary.preparing).toBe(false)
		expect(labels(parts)).toEqual(['IFC_26_1', 'IFC_30_1', 'IFC_50_1'])
	})

	it('shows nothing for a model replaced while it was being named', async () => {
		openIfcProperties.mockResolvedValue(reader())
		const { world, root } = drawn()
		const parts = usePartsTree({ sourceFile: () => ({}) })
		parts.init(root, world)
		const next = scene()
		parts.init(next.root, next.world)
		await new Promise((resolve) => setTimeout(resolve))
		expect(labels(parts)).toEqual(['Assembly', 'Pin'])
	})

	it('keeps the next model\'s file when the last model\'s fails to open after it', async () => {
		let fail
		const second = reader()
		openIfcProperties.mockReset()
		openIfcProperties
			.mockImplementationOnce(() => new Promise((resolve, reject) => { fail = reject }))
			.mockResolvedValueOnce(second)
		const parts = usePartsTree({ sourceFile: () => ({}) })
		const first = drawn()
		parts.init(first.root, first.world)
		const next = drawn()
		parts.init(next.root, next.world)
		await new Promise((resolve) => setTimeout(resolve))
		fail(new Error('no wasm'))
		await new Promise((resolve) => setTimeout(resolve))

		// The next model's file is still the one read, and is opened once
		parts.toggleExpanded(parts.rows[1].id, true)
		parts.select(parts.rows[2].id)
		await new Promise((resolve) => setTimeout(resolve))
		expect(second.read).toHaveBeenCalledWith(26)
		expect(openIfcProperties).toHaveBeenCalledTimes(2)
		parts.clear()
		await new Promise((resolve) => setTimeout(resolve))
		expect(second.dispose).toHaveBeenCalled()
	})
})

describe('the parts a view link shows', () => {
	it('says nothing until a part is hidden, then which parts are drawn, in the file\'s order', () => {
		const { world, root } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		expect(parts.captureParts()).toBeNull()

		parts.isolate(parts.rows.find((row) => row.label === 'Pin').id)
		// Left, Right, Pin
		expect(parts.captureParts()).toEqual({ count: 3, runs: [0, 2, 1] })
	})

	it('shows what a link shows, with the row isolated as the sender had it', async () => {
		const sent = scene()
		const sender = usePartsTree()
		sender.init(sent.root, sent.world)
		sender.isolate(sender.rows.find((row) => row.label === 'Pin').id)

		const { world, root, left, pin } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		await expect(parts.applyParts(sender.captureParts())).resolves.toBe(true)

		expect(parts.rows.find((row) => row.label === 'Pin').isolated).toBe(true)
		expect(parts.summary.isolated).toBe(true)
		expect(pin.visible).toBe(true)
		expect(left.parent.visible).toBe(false)
	})

	it('leaves a model with other parts than the link\'s as it is', async () => {
		const { world, root } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		await expect(parts.applyParts({ count: 4, runs: [1, 3] })).resolves.toBeNull()
		expect(parts.summary.hidden).toBe(0)
	})

	it('numbers an IFC model\'s elements as the file has them, before grouping them by storey', async () => {
		const ifcModel = () => {
			const root = new THREE.Group()
			for (const [expressID, x] of [[26, 0], [30, 2], [50, 4]]) {
				const mesh = box(`IFC_${expressID}_1`, x)
				mesh.userData.ifc = { expressID, geometryExpressID: 1 }
				root.add(mesh)
			}
			const world = new THREE.Scene()
			world.add(root)
			world.updateMatrixWorld(true)
			return { world, root }
		}
		openIfcProperties.mockImplementation(async () => ({
			describe: () => ({
				elements: new Map([
					[26, { expressID: 26, typeLabel: 'Wall', name: 'North wall', globalId: '' }],
					[30, { expressID: 30, typeLabel: 'Wall', name: 'South wall', globalId: '' }],
					[50, { expressID: 50, typeLabel: 'Slab', name: 'Slab 1', globalId: '' }],
				]),
				containerOf: new Map([[26, 17], [30, 17]]),
				containers: new Map([[17, { expressID: 17, typeLabel: 'Building Storey', name: 'Level 1' }]]),
			}),
			read: jest.fn(),
			dispose: jest.fn(),
		}))
		const sent = ifcModel()
		const sender = usePartsTree({ sourceFile: () => ({}) })
		sender.init(sent.root, sent.world)
		await new Promise((resolve) => setTimeout(resolve))
		// Grouped: the slab, then Level 1 with the walls
		expect(labels(sender)).toEqual(['Slab 1', 'Level 1'])
		sender.isolate(sender.rows[0].id)
		// The slab is the third element in the file
		expect(sender.captureParts()).toEqual({ count: 3, runs: [0, 2, 1] })

		const { world, root } = ifcModel()
		const parts = usePartsTree({ sourceFile: () => ({}) })
		parts.init(root, world)
		// Asked before the elements are named: it waits for the list
		const applied = parts.applyParts(sender.captureParts())
		expect(parts.summary.preparing).toBe(true)
		await expect(applied).resolves.toBe(true)
		expect(parts.rows[0]).toMatchObject({ label: 'Slab 1', isolated: true })
	})

	it('applies nothing to a model replaced before it was ready', async () => {
		openIfcProperties.mockResolvedValue({ describe: () => ({ elements: new Map(), containerOf: new Map(), containers: new Map() }), dispose: jest.fn() })
		const first = scene()
		first.root.children[1].userData.ifc = { expressID: 9, geometryExpressID: 1 }
		const parts = usePartsTree({ sourceFile: () => ({}) })
		parts.init(first.root, first.world)
		const applied = parts.applyParts({ count: 3, runs: [0, 2, 1] })
		const next = scene()
		parts.init(next.root, next.world)
		await expect(applied).resolves.toBeNull()
		expect(parts.summary.hidden).toBe(0)
	})
})

describe('choosing every row listed', () => {
	const opened = () => {
		const { world, root } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		const id = (label) => parts.rows.find((row) => row.label === label)?.id
		const tinted = () => world.children.find((child) => child.name === 'parts-highlight')?.children.length ?? 0
		return { parts, id, tinted }
	}

	it('chooses every row in the list as it is shown, and none inside a closed row', () => {
		const { parts, id, tinted } = opened()
		expect(labels(parts)).toEqual(['Assembly', 'Pin'])

		parts.selectAll()
		expect(parts.selectedIds).toEqual([id('Assembly'), id('Pin')])
		expect(parts.chosen).toMatchObject({ count: 2, names: ['Assembly', 'Pin'] })
		// No row is the one last chosen, so the list stays where it is
		expect(parts.selectedId).toBeNull()
		expect(tinted()).toBe(3)

		parts.toggleExpanded(id('Assembly'), true)
		parts.selectAll()
		expect(parts.selectedIds).toEqual([id('Assembly'), id('Left'), id('Right'), id('Pin')])
		// Each mesh tinted once, though Left is chosen and inside Assembly, which is chosen too
		expect(tinted()).toBe(3)
	})

	/** The scene with a group of more bolts than the filter lists, and a pin found by its part number */
	const manyBolts = () => {
		const { world, root, pin } = scene()
		const bolts = new THREE.Group()
		bolts.name = 'Fixings'
		for (let i = 0; i < SEARCH_LIMIT + 50; i++) bolts.add(box(`Bolt ${i}`, 0))
		root.add(bolts)
		setFileProperties(pin, { kind: 'gltf', node: { partNumber: 'BOLT-PIN' }, mesh: null })
		world.updateMatrixWorld(true)
		const parts = usePartsTree()
		parts.init(root, world)
		return { parts, bolts, pin }
	}

	it('chooses every match of a filter, the ones past those listed too', () => {
		const { parts, bolts, pin } = manyBolts()

		parts.setFilter('bolt')
		expect(parts.rows).toHaveLength(SEARCH_LIMIT)
		expect(parts.summary).toMatchObject({ matches: SEARCH_LIMIT, truncated: true })

		parts.selectAll()
		// Every bolt, and the pin its part number finds, after them
		expect(parts.chosen.count).toBe(SEARCH_LIMIT + 51)
		expect(parts.selectedIds[0]).toBe(parts.rows[0].id)
		const last = bolts.children[bolts.children.length - 1]
		expect(parts.chosenNodes()).toContain(last)
		expect(parts.chosenNodes()[parts.chosen.count - 1]).toBe(pin)

		// Isolate shows them all, the last bolt with the first
		parts.isolate(parts.chosen.ids)
		expect(last.visible && bolts.children[0].visible).toBe(true)
	})

	it('stops looking once a filter has more matches than it lists, until they are all chosen', () => {
		const { parts } = manyBolts()
		partPropertiesOf.mockClear()

		// Typing stays quick: no part's properties are looked through
		parts.setFilter('bolt')
		expect(parts.rows).toHaveLength(SEARCH_LIMIT)
		expect(partPropertiesOf).not.toHaveBeenCalled()

		parts.selectAll()
		expect(partPropertiesOf).toHaveBeenCalled()
	})

	it('runs Shift from a listed row after one is taken out of every match', () => {
		const { parts } = manyBolts()
		parts.setFilter('bolt')
		parts.selectAll()

		parts.select(parts.rows[0].id, 'toggle')
		parts.select(parts.rows[10].id, 'range')

		// From the last row chosen that is listed, not from one past the list
		expect(parts.selectedIds).toEqual(parts.rows.slice(10).map((row) => row.id))
	})

	it('taking a row out takes out the rows chosen above it, so Isolate and Hide leave it out', () => {
		const { parts, id } = opened()
		parts.toggleExpanded(id('Assembly'), true)
		parts.selectAll()

		parts.select(id('Left'), 'toggle')

		expect(parts.selectedIds).toEqual([id('Right'), id('Pin')])
		parts.isolate(parts.chosen.ids)
		const shown = parts.rows.filter((row) => !row.hidden && !row.covered).map((row) => row.label)
		expect(shown).not.toContain('Left')
		expect(shown).toEqual(expect.arrayContaining(['Right', 'Pin']))
	})

	it('with a filter typed, chooses its matches', () => {
		const { parts } = opened()
		parts.setFilter('i')
		expect(labels(parts)).toEqual(['Right', 'Pin'])

		parts.selectAll()

		expect(parts.rows.filter((row) => row.selected).map((row) => row.label)).toEqual(['Right', 'Pin'])
		expect(parts.chosen.count).toBe(2)
	})

	it('with nothing listed, changes nothing', () => {
		const { parts, id } = opened()
		const pin = id('Pin')
		parts.select(pin)
		parts.setFilter('nothing has this name')
		expect(parts.rows).toHaveLength(0)

		parts.selectAll()

		expect(parts.selectedIds).toEqual([pin])
	})

	it('a Shift choice afterwards runs from the first row listed', () => {
		const { parts, id } = opened()
		parts.toggleExpanded(id('Assembly'), true)
		parts.selectAll()

		parts.select(id('Left'), 'range')

		expect(parts.selectedIds).toEqual([id('Assembly'), id('Left')])
	})
})

describe('the parts chosen, for an export of only them', () => {
	it('gives each chosen row\'s outermost node, in the order chosen, and none with nothing chosen', () => {
		const { world, root } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		const row = (label) => parts.rows.find((each) => each.label === label)
		expect(parts.chosenNodes()).toEqual([])

		parts.selectAll()
		const names = parts.chosenNodes().map((node) => node.name)
		expect(names).toEqual(['Assembly', 'Pin'])
		expect(parts.chosenNodes()[1]).toBe(root.getObjectByProperty('uuid', row('Pin').id))
	})
})

describe('the parts chosen, each for a file of its own', () => {
	it('gives each chosen row\'s outermost node and label, and none inside another chosen row', () => {
		const { world, root } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		const id = (label) => parts.rows.find((each) => each.label === label).id
		expect(parts.chosenParts()).toEqual([])

		parts.toggleExpanded(id('Assembly'), true)
		parts.select(id('Pin'))
		parts.select(id('Left'), 'toggle')
		expect(parts.chosenParts().map(({ node, label }) => [node.name, label])).toEqual([['Pin', 'Pin'], ['Left', 'Left']])

		// Left is inside Assembly: written with it, not on its own
		parts.select(id('Assembly'), 'toggle')
		expect(parts.chosenParts().map(({ label }) => label)).toEqual(['Pin', 'Assembly'])
	})
})

describe('the parts chosen, in a view link', () => {
	it('names the rows chosen, in order, and nothing with none chosen', () => {
		const { world, root } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		const id = (label) => parts.rows.find((each) => each.label === label).id
		expect(parts.captureChosen()).toBeNull()

		parts.toggleExpanded(id('Assembly'), true)
		parts.select(id('Pin'))
		parts.select(id('Right'), 'toggle')
		// Left 0, Right 1, Pin 2
		expect(parts.captureChosen()).toEqual({ count: 3, rows: [[0, 2, 1], [0, 1, 1]] })
	})

	it('chooses what a link chose, opened up to, the last one as the one shown', async () => {
		const sent = scene()
		const sender = usePartsTree()
		sender.init(sent.root, sent.world)
		const sentId = (label) => sender.rows.find((each) => each.label === label).id
		sender.toggleExpanded(sentId('Assembly'), true)
		sender.select(sentId('Pin'))
		sender.select(sentId('Right'), 'toggle')

		const { world, root } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		await expect(parts.applyChosen(sender.captureChosen())).resolves.toBe(true)

		const chosen = parts.selectedIds.map((each) => parts.rows.find((row) => row.id === each)?.label)
		expect(chosen).toEqual(['Pin', 'Right'])
		expect(parts.rows.find((row) => row.id === parts.selectedId).label).toBe('Right')
	})

	it('chooses nothing in a model with other parts, or one replaced before it was listed', async () => {
		const { world, root } = scene()
		const parts = usePartsTree()
		parts.init(root, world)
		await expect(parts.applyChosen({ count: 4, rows: [[0, 2, 1]] })).resolves.toBeNull()
		expect(parts.selectedIds).toEqual([])

		const asked = parts.applyChosen({ count: 3, rows: [[0, 2, 1]] })
		const other = scene()
		parts.init(other.root, other.world)
		await expect(asked).resolves.toBeNull()
		expect(parts.selectedIds).toEqual([])
	})
})

test('a link\'s rows are opened up to from the rows found, without finding them again', async () => {
	const { world, root } = scene()
	const sender = usePartsTree()
	sender.init(root, world)
	const sentId = (label) => sender.rows.find((each) => each.label === label).id
	sender.toggleExpanded(sentId('Assembly'), true)
	sender.select(sentId('Right'))
	const chosen = sender.captureChosen()

	const other = scene()
	const parts = usePartsTree()
	parts.init(other.root, other.world)
	await expect(parts.applyChosen(chosen)).resolves.toBe(true)

	expect(parts.rows.map((row) => row.label)).toEqual(['Assembly', 'Left', 'Right', 'Pin'])
	expect(parts.rows.find((row) => row.id === parts.selectedId).label).toBe('Right')
})
