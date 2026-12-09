import assert from 'node:assert/strict'
import test from 'node:test'
import { sectionWheelDestination } from '../src/scripts/editorialMotion.js'

const sections = [0, 640, 1130, 2570, 3090]

test('a wheel gesture moves only to the adjacent section from a short section', () => {
  assert.equal(sectionWheelDestination(sections, 0, 720, 1), 640)
  assert.equal(sectionWheelDestination(sections, 640, 720, 1), 1130)
  assert.equal(sectionWheelDestination(sections, 640, 720, -1), 0)
})

test('long sections scroll normally until their end and can be revisited', () => {
  assert.equal(sectionWheelDestination(sections, 1130, 720, 1), null)
  assert.equal(sectionWheelDestination(sections, 1700, 720, -1), null)
  assert.equal(sectionWheelDestination(sections, 1860, 720, 1), 2570)
  assert.equal(sectionWheelDestination(sections, 2570, 720, -1), 1130)
})

test('the first and last stops preserve natural boundary behavior', () => {
  assert.equal(sectionWheelDestination(sections, 0, 720, -1), null)
  assert.equal(sectionWheelDestination(sections, 3090, 720, 1), null)
})