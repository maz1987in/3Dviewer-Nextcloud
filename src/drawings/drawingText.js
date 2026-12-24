/*!
 * SPDX-FileCopyrightText: 2026 Nextcloud contributors
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */

/**
 * dxf-viewer's text renderer, for text from right to left too (rightToLeft.js). A TEXT is one
 * line. An MTEXT is broken into its lines here, in the order it is stored, since the words of
 * a line can only be put in the order they are seen once it is known which they are.
 */

import { MTextFormatParser } from 'dxf-viewer/src/MTextFormatParser.js'
import { TextRenderer } from 'dxf-viewer/src/TextRenderer.js'
import { asSeen, directionOf, isRightToLeft, lineAsSeen } from './rightToLeft.js'

const { TEXT, SCOPE, PARAGRAPH, NON_BREAKING_SPACE, COLOR, STACK, TAB } = MTextFormatParser.EntityType

/** What stands for a stack or a tab among a line's characters: neither letter nor number. */
const OBJECT = '\uFFFC'

/** How large the two parts of a stack are drawn, and how wide a tab is, in font sizes. */
const STACK_SIZE = 0.7
const TAB_WIDTH = 4

/**
 * @param {object[]} items - An MTEXT's content, as MTextFormatParser gives it
 * @return {object[]} The same, without its nesting
 */
const flat = (items) => items.flatMap((item) => (item.type === SCOPE ? flat(item.content) : [item]))

/**
 * @typedef {object} Cell
 * @property {string} char - A character, or OBJECT
 * @property {?number} color - Its colour, when it isn't the text's
 * @property {?object} item - The stack or tab OBJECT stands for
 */

/**
 * The scene's text renderer.
 */
export class DrawingTextRenderer extends TextRenderer {

	/**
	 * @param {string} text - A line of text
	 * @param {number} fontSize - Its size
	 * @return {number} Its width
	 */
	GetLineWidth(text, fontSize) {
		return super.GetLineWidth(lineAsSeen(text), fontSize)
	}

	/**
	 * @param {object} params - As TextRenderer.Render takes them
	 * @return {Generator<object>} Its letters
	 */
	Render(params) {
		return super.Render({ ...params, text: lineAsSeen(params.text) })
	}

	/**
	 * @param {object} params - As TextRenderer.RenderMText takes them
	 * @return {Generator<object>} Its letters
	 */
	RenderMText(params) {
		const items = flat(params.formattedText)
		const texts = items.flatMap((item) => [item.content, item.numerator, item.denominator]).filter((text) => typeof text === 'string')
		if (!texts.some(isRightToLeft)) {
			return super.RenderMText(params)
		}
		return super.RenderMText({ ...params, formattedText: this.linesAsSeen(items, params.fontSize || 1, params.width || 0) })
	}

	/**
	 * @param {object[]} items - An MTEXT's content, without nesting
	 * @param {number} fontSize - Its size
	 * @param {number} width - The width it is broken at, 0 for none
	 * @return {object[]} Its content line by line, each as it is seen from left to right
	 */
	linesAsSeen(items, fontSize, width) {
		const out = []
		let color = null
		let drawn = null
		let cells = []
		const finish = () => {
			const base = directionOf(cells.map(({ char }) => char))
			this.brokenAt(width, cells, fontSize).forEach((line, i) => {
				if (i > 0) {
					out.push({ type: PARAGRAPH })
				}
				const seen = asSeen(line.map(({ char }) => char), base).map(({ char, from }) => ({ ...line[from], char }))
				seen.forEach((cell, at) => {
					// A colour is taken up at a space that a line may break at, and by nothing
					// else; any other space is one it may not, the lines being broken already
					const changes = cell.char === ' ' && at + 1 < seen.length && seen[at + 1].color !== drawn
					const next = changes ? seen[at + 1].color : cell.color
					if (next !== drawn && (changes || cell.char !== ' ')) {
						out.push({ type: COLOR, color: next })
						drawn = next
					}
					out.push(cell.item ?? (cell.char === ' ' && !changes ? { type: NON_BREAKING_SPACE } : { type: TEXT, content: cell.char }))
				})
			})
			cells = []
		}
		for (const item of items) {
			if (item.type === TEXT) {
				cells.push(...[...item.content].map((char) => ({ char, color, item: null })))
			} else if (item.type === NON_BREAKING_SPACE) {
				cells.push({ char: '\u00A0', color, item: { type: NON_BREAKING_SPACE } })
			} else if (item.type === STACK) {
				cells.push({ char: OBJECT, color, item: { ...item, numerator: lineAsSeen(item.numerator), denominator: lineAsSeen(item.denominator) } })
			} else if (item.type === TAB) {
				cells.push({ char: OBJECT, color, item })
			} else if (item.type === COLOR) {
				color = item.color
			} else {
				// The end of a paragraph, or how the ones from here on are aligned
				if (item.type === PARAGRAPH) {
					finish()
				}
				out.push(item)
			}
		}
		finish()
		return out
	}

	/**
	 * @param {number} width - The width of a line, 0 for as wide as it gets
	 * @param {Cell[]} cells - A paragraph
	 * @param {number} fontSize - The size of its text
	 * @return {Cell[][]} Its lines, broken at spaces, which are left out where one ends
	 */
	brokenAt(width, cells, fontSize) {
		if (!(width > 0)) {
			return [cells]
		}
		const widthOf = (part) => super.GetLineWidth(asSeen(part.filter(({ item }) => !item || item.type === NON_BREAKING_SPACE).map(({ char }) => char)).map(({ char }) => char).join(''), fontSize)
			+ part.reduce((sum, { item }) => {
				if (item?.type === STACK) {
					return sum + Math.max(super.GetLineWidth(item.numerator, fontSize), super.GetLineWidth(item.denominator, fontSize)) * STACK_SIZE
				}
				return item?.type === TAB ? sum + TAB_WIDTH * fontSize : sum
			}, 0)
		const lines = []
		let start = 0
		// The last space a line that is still narrow enough can end at
		let last = -1
		for (let i = 0; i <= cells.length; i++) {
			if (i < cells.length && cells[i].char !== ' ') {
				continue
			}
			if (last > start && widthOf(cells.slice(start, i)) > width) {
				lines.push(cells.slice(start, last))
				start = last + 1
			}
			last = i
		}
		lines.push(cells.slice(start))
		return lines
	}

}
