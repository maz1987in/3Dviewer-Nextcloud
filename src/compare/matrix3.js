/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * The small matrices of Compare's Align: 3 x 3, as rows, and the eigenvectors of a symmetric one.
 */

/**
 * @param {number[][]} a - 3 x 3
 * @param {number[][]} b - 3 x 3
 * @return {number[][]} a times b
 */
export const multiply = (a, b) => a.map((row) => [0, 1, 2].map((k) => row[0] * b[0][k] + row[1] * b[1][k] + row[2] * b[2][k]))

/**
 * @param {number[][]} m - 3 x 3
 * @return {number[][]} Its transpose: for a turn, the turn back
 */
export const transpose = (m) => [0, 1, 2].map((r) => [0, 1, 2].map((k) => m[k][r]))

/**
 * @param {number[][]} r - 3 x 3
 * @param {number[]} p - A point
 * @return {number[]} The point, turned
 */
export const apply = (r, p) => [0, 1, 2].map((k) => r[k][0] * p[0] + r[k][1] * p[1] + r[k][2] * p[2])

/**
 * The eigenvalues and eigenvectors of a symmetric matrix (cyclic Jacobi).
 *
 * @param {number[][]} matrix - n × n, symmetric
 * @return {{values: number[], vectors: number[][]}} Values from the largest down; the k-th
 *   vector is column k of `vectors`
 */
export function symmetricEigen(matrix) {
	const n = matrix.length
	const a = matrix.map((row) => row.slice())
	const v = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)))
	for (let sweep = 0; sweep < 64; sweep++) {
		let off = 0
		for (let p = 0; p < n; p++) {
			for (let q = p + 1; q < n; q++) {
				off += a[p][q] * a[p][q]
			}
		}
		if (off < 1e-30) {
			break
		}
		for (let p = 0; p < n; p++) {
			for (let q = p + 1; q < n; q++) {
				if (Math.abs(a[p][q]) < 1e-300) {
					continue
				}
				const theta = (a[q][q] - a[p][p]) / (2 * a[p][q])
				const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
				const c = 1 / Math.sqrt(t * t + 1)
				const s = t * c
				for (let k = 0; k < n; k++) {
					const akp = a[k][p]
					const akq = a[k][q]
					a[k][p] = c * akp - s * akq
					a[k][q] = s * akp + c * akq
				}
				for (let k = 0; k < n; k++) {
					const apk = a[p][k]
					const aqk = a[q][k]
					a[p][k] = c * apk - s * aqk
					a[q][k] = s * apk + c * aqk
				}
				for (let k = 0; k < n; k++) {
					const vkp = v[k][p]
					const vkq = v[k][q]
					v[k][p] = c * vkp - s * vkq
					v[k][q] = s * vkp + c * vkq
				}
			}
		}
	}
	const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => a[j][j] - a[i][i])
	return {
		values: order.map((i) => a[i][i]),
		vectors: v.map((row) => order.map((i) => row[i])),
	}
}
