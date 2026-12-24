/**
 * The print-check worker's handler for the mesh jobs, run on the page: its messages in,
 * its answers out. The real worker is bundled by Vite and cannot be started under Jest, so
 * `self` is a stand-in that collects what it posts.
 */
const posted = []

beforeAll(async () => {
	self.postMessage = (message, transfer) => posted.push({ message, transfer })
	await import('../../../src/printCheck/printCheck.worker.js')
})

beforeEach(() => { posted.length = 0 })

/** A cube missing its top face, as a part. */
function openCube() {
	const positions = Float32Array.from([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1])
	const index = Uint32Array.from([0, 3, 2, 0, 2, 1, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7])
	return { positions, index, surface: true }
}

const send = (data) => self.onmessage({ data })

test('analyze answers with what is wrong with each part it is sent', () => {
	const part = openCube()
	send({ id: 2, type: 'analyze', parts: [{ positions: part.positions, index: part.index }], scales: [1] })
	const answer = posted.find(({ message }) => message.id === 2).message
	expect(answer.type).toBe('result')
	expect(answer.result).toHaveLength(1)
	expect(answer.result[0]).toMatchObject({ openEdges: 4, closed: false, fixable: true, holes: { count: 1, fillable: 1 } })
})

test('repair answers with each part repaired, its closed check run, and the buffers transferred', () => {
	const part = openCube()
	send({ id: 3, type: 'repair', parts: [{ positions: part.positions, index: part.index }], millimetresPerUnit: 1 })
	const progress = posted.filter(({ message }) => message.id === 3 && message.type === 'progress')
	expect(progress.length).toBeGreaterThan(0)
	expect(progress.at(-1).message).toMatchObject({ done: 1000, total: 1000 })
	const { message, transfer } = posted.find(({ message: m }) => m.id === 3 && m.type === 'result')
	expect(message.result).toHaveLength(1)
	const [repaired] = message.result
	expect(repaired.summary).toMatchObject({ filledHoles: 1, addedFaces: 2 })
	expect(repaired.after.closed).toBe(true)
	expect(repaired.closedReport).toMatchObject({ closed: true, boundaryEdges: 0 })
	expect(transfer).toEqual([repaired.positions.buffer, repaired.index.buffer])
})

test('a job that fails answers with its message', () => {
	send({ id: 4, type: 'repair', parts: [null], millimetresPerUnit: 1 })
	expect(posted.find(({ message }) => message.id === 4).message.type).toBe('error')
	send({ id: 5, type: 'nonsense' })
	expect(posted.find(({ message }) => message.id === 5).message).toMatchObject({ type: 'error', message: 'Unknown print-check job: nonsense' })
})

test('changes answers with a signed distance per vertex of the open version, how it was cut and what is gone, and transfers them', () => {
	// The open version is the earlier one moved 1 up: its bottom sits 1 inside, its top 1 outside
	const earlier = openCube()
	const current = { positions: earlier.positions.map((value, i) => (i % 3 === 2 ? value + 1 : value)), index: earlier.index }
	send({ id: 6, type: 'changes', parts: [current, { positions: earlier.positions, index: earlier.index }], split: 1, tolerance: 0.01 })
	const progress = posted.filter(({ message }) => message.id === 6 && message.type === 'progress')
	expect(progress.at(-1).message.done).toBe(progress.at(-1).message.total)
	const { message, transfer } = posted.find(({ message: m }) => m.id === 6 && m.type === 'result')
	const { distance: [distance], cut: [cut], gone } = message.result
	expect(distance).toHaveLength(8 + cut.parents.length / 2)
	expect(message.result.largestAdded).toBeGreaterThan(0)
	expect(transfer).toEqual([distance, cut.parents, cut.index, cut.starts, gone.positions, gone.index, gone.change].map((values) => values.buffer))

	send({ id: 16, type: 'changes', parts: [current, { positions: earlier.positions, index: earlier.index }], split: 1, tolerance: 5 })
	expect(posted.find(({ message: m }) => m.id === 16 && m.type === 'result').message.result.gone).toBeNull()
})

test('surfaceChanges moves the scan by its matrix, measures it against the mesh, and transfers the points coloured', () => {
	const part = openCube()
	// Points at x = 1.5 and 0.5 before the move, 0.5 further along x after it: 1 outside the
	// cube's x = 1 face, and on its x = 1 face
	const points = Float32Array.from([1.5, 0.5, 0.5, 0.5, 0.5, 0.5])
	const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.5, 0, 0, 1]
	send({ id: 7, type: 'surfaceChanges', parts: [{ positions: points }, { positions: part.positions, index: part.index }], matrix, millimetresPerUnit: 1, sign: 1 })
	const { message, transfer } = posted.find(({ message: m }) => m.id === 7 && m.type === 'result')
	expect([...message.result.added.positions]).toEqual([2, 0.5, 0.5])
	expect(message.result.added.change[0]).toBeCloseTo(1, 5)
	expect(message.result.removed.change).toHaveLength(0)
	expect(transfer).toEqual([message.result.added.positions.buffer, message.result.added.change.buffer, message.result.removed.positions.buffer, message.result.removed.change.buffer, message.result.far.positions.buffer])
	expect(posted.some(({ message: m }) => m.id === 7 && m.type === 'progress')).toBe(true)

	send({ id: 8, type: 'surfaceChanges', parts: [{ positions: Float32Array.from([1.5, 0.5, 0.5]) }, { positions: part.positions, index: part.index }], matrix: null, millimetresPerUnit: 1, sign: -1 })
	const turned = posted.find(({ message: m }) => m.id === 8 && m.type === 'result').message.result
	expect(turned.removed.change[0]).toBeCloseTo(-0.5, 5)

	// A size given: the point 1 off the face is under 2 mm, so nothing is coloured
	send({ id: 9, type: 'surfaceChanges', parts: [{ positions: Float32Array.from([1.5, 0.5, 0.5]) }, { positions: part.positions, index: part.index }], matrix, millimetresPerUnit: 1, sign: 1, toleranceMm: 2 })
	const sized = posted.find(({ message: m }) => m.id === 9 && m.type === 'result').message.result
	expect(sized.tolerance).toBe(2)
	expect(sized.added.change).toHaveLength(0)

	// A far size given: the point 1 off the face is further than 0.5 mm, so it is left out
	send({ id: 11, type: 'surfaceChanges', parts: [{ positions: Float32Array.from([1.5, 0.5, 0.5]) }, { positions: part.positions, index: part.index }], matrix, millimetresPerUnit: 1, sign: 1, toleranceMm: 0.1, farMm: 0.5 })
	const far = posted.find(({ message: m }) => m.id === 11 && m.type === 'result').message.result
	expect(far.leftOut).toBe(1)
	// Where it is, moved, to be drawn grey
	expect([...far.far.positions]).toEqual([2, 0.5, 0.5])
	expect(far.added.change).toHaveLength(0)
})

test('cloudChanges takes the size chosen as its tolerance', () => {
	send({ id: 10, type: 'cloudChanges', parts: [{ positions: Float32Array.from([0, 0, 0, 3, 0, 0]) }, { positions: Float32Array.from([0, 0, 0]) }], matrices: [null, null], millimetresPerUnit: 1, toleranceMm: 5 })
	const { result } = posted.find(({ message: m }) => m.id === 10 && m.type === 'result').message
	expect(result.tolerance).toBe(5)
	expect(result.added.change).toHaveLength(0)
})

test('bestSide answers with the side of the session\'s model to lay it on', () => {
	// A cube lying on a face: already on its best side
	const cube = openCube()
	const closedIndex = Uint32Array.from([...cube.index, 4, 5, 6, 4, 6, 7])
	send({ id: 8, type: 'load', parts: [{ positions: cube.positions, index: closedIndex, surface: true }] })
	const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
	send({ id: 9, type: 'bestSide', matrices: [identity], axes: { up: [0, 0, 1], width: [1, 0, 0], depth: [0, 1, 0] }, thresholdDeg: 45, bedEpsilon: 0.001 })

	const answer = posted.find(({ message }) => message.id === 9).message
	expect(answer.type).toBe('result')
	expect(answer.result).toMatchObject({ better: false, down: [-0, -0, -1] })
	expect(answer.result.totalArea).toBeCloseTo(6, 9)
})
