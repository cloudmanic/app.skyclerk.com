//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { createPictureCache, LINK_KEEP_MS } from './pictureCache'

/** Makes a cache with a clock the test can move. */
function cacheAt(start = 1_000_000) {
  const clock = { time: start }
  return { clock, cache: createPictureCache(() => clock.time) }
}

describe('createPictureCache', () => {
  it('gives the first link it sees for a file', () => {
    const { cache } = cacheAt()
    expect(cache.urlFor(9, 'https://cdn.test/a?sig=1')).toBe('https://cdn.test/a?sig=1')
  })

  it('keeps that link when the list reloads with a new one', () => {
    const { cache, clock } = cacheAt()
    cache.urlFor(9, 'https://cdn.test/a?sig=1')
    clock.time += 30_000
    expect(cache.urlFor(9, 'https://cdn.test/a?sig=2')).toBe('https://cdn.test/a?sig=1')
  })

  it('takes the new link once the old one is about to stop working', () => {
    const { cache, clock } = cacheAt()
    cache.urlFor(9, 'https://cdn.test/a?sig=1')
    clock.time += LINK_KEEP_MS - 1
    expect(cache.urlFor(9, 'https://cdn.test/a?sig=2')).toBe('https://cdn.test/a?sig=1')
    clock.time += 1
    expect(cache.urlFor(9, 'https://cdn.test/a?sig=3')).toBe('https://cdn.test/a?sig=3')
    // The new link starts its own time.
    clock.time += LINK_KEEP_MS - 1
    expect(cache.urlFor(9, 'https://cdn.test/a?sig=4')).toBe('https://cdn.test/a?sig=3')
  })

  it('keeps each file apart', () => {
    const { cache } = cacheAt()
    cache.urlFor(1, 'one')
    cache.urlFor(2, 'two')
    expect(cache.urlFor(1, 'other')).toBe('one')
    expect(cache.urlFor(2, 'other')).toBe('two')
  })

  it('takes the new link after the old one was dropped', () => {
    const { cache } = cacheAt()
    cache.urlFor(9, 'broken')
    cache.drop(9)
    expect(cache.urlFor(9, 'fresh')).toBe('fresh')
  })

  it('does nothing when asked to drop a file it never saw', () => {
    const { cache } = cacheAt()
    expect(() => cache.drop(404)).not.toThrow()
  })
})
