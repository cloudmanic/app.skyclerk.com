//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { FILE_ACCEPT, fileIdentity, fileSummary, formatBytes, isPdf, sortFiles, type FileFacts } from './receiptFile'

const LIMIT = 50 * 1024 * 1024

/** Describes a file without making one. */
function facts(name: string, type: string, size = 2048, lastModified = 1): FileFacts {
  return { name, type, size, lastModified }
}

describe('FILE_ACCEPT', () => {
  it('offers the four kinds by ending and by type', () => {
    for (const part of ['.jpg', '.jpeg', '.png', '.gif', '.pdf', 'image/jpeg', 'image/png', 'image/gif', 'application/pdf']) {
      expect(FILE_ACCEPT.split(',')).toContain(part)
    }
  })
})

describe('isPdf', () => {
  it('goes by the kind the browser gives', () => {
    expect(isPdf(facts('scan', 'application/pdf'))).toBe(true)
    expect(isPdf(facts('scan.pdf', 'APPLICATION/PDF'))).toBe(true)
    expect(isPdf(facts('trick.pdf', 'image/png'))).toBe(false)
  })

  it('goes by the end of the name when the browser gives no kind', () => {
    expect(isPdf(facts('Receipt.PDF', ''))).toBe(true)
    expect(isPdf(facts('photo.jpeg', ''))).toBe(false)
    expect(isPdf(facts('pdf', ''))).toBe(false)
  })
})

describe('fileIdentity', () => {
  it('is the same for the same file and differs with any part', () => {
    expect(fileIdentity(facts('a.png', 'image/png', 10, 5))).toBe(fileIdentity(facts('a.png', 'image/png', 10, 5)))
    expect(fileIdentity(facts('a.png', 'image/png', 10, 5))).not.toBe(fileIdentity(facts('a.png', 'image/png', 11, 5)))
    expect(fileIdentity(facts('a.png', 'image/png', 10, 5))).not.toBe(fileIdentity(facts('a.png', 'image/png', 10, 6)))
    expect(fileIdentity(facts('a.png', 'image/png', 10, 5))).not.toBe(fileIdentity(facts('b.png', 'image/png', 10, 5)))
  })

  it('does not need the date a file was changed', () => {
    expect(fileIdentity({ name: 'a.png', type: 'image/png', size: 10 })).toBe('a.png|10|0')
  })
})

describe('sortFiles', () => {
  it('takes the four kinds the server reads, in the order they were picked', () => {
    const picked = [facts('a.jpg', 'image/jpeg'), facts('b.png', 'image/png'), facts('c.gif', 'image/gif'), facts('d.pdf', 'application/pdf')]
    expect(sortFiles(picked)).toEqual({ taken: picked, refused: [] })
  })

  it('takes a file the browser could not name the kind of, by the end of its name', () => {
    const picked = [facts('Receipt.PDF', ''), facts('photo.JPEG', '')]
    expect(sortFiles(picked).taken).toEqual(picked)
  })

  it('refuses kinds the server cannot read and says which it can', () => {
    const result = sortFiles([
      facts('notes.txt', 'text/plain'),
      facts('live.heic', 'image/heic'),
      facts('pic.webp', 'image/webp'),
      facts('archive.tar.gz', ''),
      facts('renamed.jpg', 'image/heic'),
    ])
    expect(result.taken).toEqual([])
    expect(result.refused.map((item) => item.name)).toEqual(['notes.txt', 'live.heic', 'pic.webp', 'archive.tar.gz', 'renamed.jpg'])
    for (const item of result.refused) expect(item.reason).toMatch(/JPEG, PNG, GIF and PDF/)
  })

  it('takes a file of exactly 50 MB and refuses one byte more', () => {
    expect(sortFiles([facts('edge.pdf', 'application/pdf', LIMIT)]).taken).toHaveLength(1)
    const over = sortFiles([facts('huge.pdf', 'application/pdf', LIMIT + 1)])
    expect(over.taken).toEqual([])
    expect(over.refused).toHaveLength(1)
    expect(over.refused[0].name).toBe('huge.pdf')
    expect(over.refused[0].reason).toMatch(/50 MB/)
  })

  it('refuses an empty file', () => {
    const result = sortFiles([facts('empty.gif', 'image/gif', 0)])
    expect(result.taken).toEqual([])
    expect(result.refused[0].reason).toMatch(/empty/)
  })

  it('keeps the good files of a mixed pick and gives each bad one its own reason', () => {
    const good = facts('ok.jpg', 'image/jpeg')
    const result = sortFiles([facts('notes.txt', 'text/plain'), good, facts('huge.pdf', 'application/pdf', LIMIT + 1)])
    expect(result.taken).toEqual([good])
    expect(result.refused).toHaveLength(2)
    expect(result.refused[0].reason).not.toBe(result.refused[1].reason)
  })

  it('refuses a file that is already waiting', () => {
    const result = sortFiles([facts('a.png', 'image/png', 10, 5)], [facts('a.png', 'image/png', 10, 5)])
    expect(result.taken).toEqual([])
    expect(result.refused).toEqual([{ name: 'a.png', reason: 'It is already in the list.' }])
  })

  it('takes a file once when it is picked twice in one go', () => {
    const result = sortFiles([facts('a.png', 'image/png', 10, 5), facts('a.png', 'image/png', 10, 5)])
    expect(result.taken).toHaveLength(1)
    expect(result.refused).toEqual([{ name: 'a.png', reason: 'It is already in the list.' }])
  })

  it('takes two different files with the same name', () => {
    expect(sortFiles([facts('image.jpg', 'image/jpeg', 10, 5), facts('image.jpg', 'image/jpeg', 12, 9)]).taken).toHaveLength(2)
  })

  it('gives a file without a name words to go by', () => {
    expect(sortFiles([facts('', 'text/plain')]).refused[0].name).toBe('A file without a name')
  })

  it('takes nothing from nothing', () => {
    expect(sortFiles([])).toEqual({ taken: [], refused: [] })
  })
})

describe('formatBytes', () => {
  it('writes small files in KB', () => {
    expect(formatBytes(0)).toBe('0 KB')
    expect(formatBytes(1024)).toBe('1 KB')
    expect(formatBytes(245_760)).toBe('240 KB')
  })

  it('never calls a file with something in it "0 KB"', () => {
    expect(formatBytes(1)).toBe('1 KB')
    expect(formatBytes(398)).toBe('1 KB')
  })

  it('moves to MB before it would say "1024 KB"', () => {
    expect(formatBytes(1024 * 1024 - 100)).toBe('1.0 MB')
  })

  it('writes big files in MB, with one decimal while it matters', () => {
    expect(formatBytes(1024 * 1024)).toBe('1.0 MB')
    expect(formatBytes(1.8 * 1024 * 1024)).toBe('1.8 MB')
    expect(formatBytes(12.4 * 1024 * 1024)).toBe('12 MB')
    expect(formatBytes(LIMIT)).toBe('50 MB')
  })

  it('reads a broken size as nothing', () => {
    expect(formatBytes(-5)).toBe('0 KB')
    expect(formatBytes(Number.NaN)).toBe('0 KB')
  })
})

describe('fileSummary', () => {
  it('says what the file is and how big', () => {
    expect(fileSummary(facts('a.jpg', 'image/jpeg', 245_760))).toBe('Photo · 240 KB')
    expect(fileSummary(facts('a.pdf', 'application/pdf', 1.8 * 1024 * 1024))).toBe('PDF · 1.8 MB')
  })
})
