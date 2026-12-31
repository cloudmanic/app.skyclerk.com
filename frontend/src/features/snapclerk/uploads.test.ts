//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { describe, expect, it } from 'vitest'
import { busyWords, isBusy, noUploads, sendLabel, sentWords, tallyUploads, uploadPhase, uploadReducer, type UploadAction, type UploadState } from './uploads'

/** Runs events one after another on a list of named files. */
function run(...actions: Array<UploadAction<string>>): UploadState<string> {
  return actions.reduce((state, action) => uploadReducer(state, action), noUploads<string>())
}

const ADD_TWO: UploadAction<string> = { type: 'add', files: ['a.png', 'b.pdf'] }

describe('uploadReducer', () => {
  it('adds files as ready, each with its own key', () => {
    const state = run(ADD_TWO, { type: 'add', files: ['c.jpg'] })
    expect(state.items.map((item) => [item.key, item.file, item.status])).toEqual([
      [1, 'a.png', 'ready'],
      [2, 'b.pdf', 'ready'],
      [3, 'c.jpg', 'ready'],
    ])
    expect(state.nextKey).toBe(4)
    expect(state.items[0]).toMatchObject({ error: null, fileId: null })
  })

  it('never reuses a key after a file is removed', () => {
    const state = run(ADD_TWO, { type: 'remove', key: 2 }, { type: 'add', files: ['c.jpg'] })
    expect(state.items.map((item) => item.key)).toEqual([1, 3])
  })

  it('removes a waiting, sent or failed file but not one on its way', () => {
    expect(run(ADD_TWO, { type: 'remove', key: 1 }).items.map((item) => item.file)).toEqual(['b.pdf'])
    expect(run(ADD_TWO, { type: 'start', key: 1 }, { type: 'remove', key: 1 }).items).toHaveLength(2)
    expect(run(ADD_TWO, { type: 'start', key: 1 }, { type: 'failed', key: 1, error: 'No' }, { type: 'remove', key: 1 }).items).toHaveLength(1)
  })

  it('walks a file through both calls to done', () => {
    let state = run(ADD_TWO, { type: 'start', key: 1 })
    expect(state.items[0]).toMatchObject({ status: 'uploading', fileId: null })
    state = uploadReducer(state, { type: 'stored', key: 1, fileId: 9001 })
    expect(state.items[0]).toMatchObject({ status: 'filing', fileId: 9001 })
    state = uploadReducer(state, { type: 'done', key: 1 })
    expect(state.items[0]).toMatchObject({ status: 'done', error: null, fileId: 9001 })
    expect(state.items[1].status).toBe('ready')
  })

  it('records why a file failed', () => {
    const state = run(ADD_TWO, { type: 'start', key: 2 }, { type: 'failed', key: 2, error: 'We have a 50MB upload limit.' })
    expect(state.items[1]).toMatchObject({ status: 'failed', error: 'We have a 50MB upload limit.', fileId: null })
  })

  it('uploads again when the first call failed', () => {
    const state = run(ADD_TWO, { type: 'start', key: 1 }, { type: 'failed', key: 1, error: 'No' }, { type: 'start', key: 1 })
    expect(state.items[0]).toMatchObject({ status: 'uploading', error: null })
  })

  it('goes straight to filing when only the second call failed', () => {
    const state = run(ADD_TWO, { type: 'start', key: 1 }, { type: 'stored', key: 1, fileId: 77 }, { type: 'failed', key: 1, error: 'No' }, { type: 'start', key: 1 })
    expect(state.items[0]).toMatchObject({ status: 'filing', error: null, fileId: 77 })
  })

  it('ignores events that arrive too late or for the wrong state', () => {
    const failed = run(ADD_TWO, { type: 'start', key: 1 }, { type: 'failed', key: 1, error: 'No' })
    expect(uploadReducer(failed, { type: 'stored', key: 1, fileId: 5 })).toEqual(failed)
    expect(uploadReducer(failed, { type: 'done', key: 1 })).toEqual(failed)

    const ready = run(ADD_TWO)
    expect(uploadReducer(ready, { type: 'done', key: 1 })).toEqual(ready)
    expect(uploadReducer(ready, { type: 'failed', key: 1, error: 'No' })).toEqual(ready)

    const done = run(ADD_TWO, { type: 'start', key: 1 }, { type: 'stored', key: 1, fileId: 5 }, { type: 'done', key: 1 })
    expect(uploadReducer(done, { type: 'start', key: 1 })).toEqual(done)
    expect(uploadReducer(done, { type: 'failed', key: 1, error: 'No' })).toEqual(done)
  })

  it('ignores a key it does not have', () => {
    const state = run(ADD_TWO)
    expect(uploadReducer(state, { type: 'start', key: 99 })).toEqual(state)
    expect(uploadReducer(state, { type: 'remove', key: 99 })).toEqual(state)
  })
})

describe('tallyUploads and uploadPhase', () => {
  it('starts empty', () => {
    const tally = tallyUploads([])
    expect(tally).toEqual({ total: 0, ready: 0, busy: 0, done: 0, failed: 0 })
    expect(uploadPhase(tally)).toBe('empty')
  })

  it('is choosing while every file waits', () => {
    const tally = tallyUploads(run(ADD_TWO).items)
    expect(tally).toMatchObject({ total: 2, ready: 2 })
    expect(uploadPhase(tally)).toBe('choosing')
  })

  it('is sending while any file is on its way, in either call', () => {
    const uploading = tallyUploads(run(ADD_TWO, { type: 'start', key: 1 }).items)
    expect(uploading).toMatchObject({ busy: 1, ready: 1 })
    expect(uploadPhase(uploading)).toBe('sending')
    const filing = tallyUploads(run(ADD_TWO, { type: 'start', key: 1 }, { type: 'stored', key: 1, fileId: 3 }).items)
    expect(filing.busy).toBe(1)
    expect(uploadPhase(filing)).toBe('sending')
  })

  it('is settled once every started file is answered', () => {
    const state = run(ADD_TWO, { type: 'start', key: 1 }, { type: 'start', key: 2 }, { type: 'stored', key: 1, fileId: 3 }, { type: 'done', key: 1 }, { type: 'failed', key: 2, error: 'No' })
    const tally = tallyUploads(state.items)
    expect(tally).toEqual({ total: 2, ready: 0, busy: 0, done: 1, failed: 1 })
    expect(uploadPhase(tally)).toBe('settled')
  })
})

describe('isBusy', () => {
  it('is true for both calls and false otherwise', () => {
    expect(isBusy('uploading')).toBe(true)
    expect(isBusy('filing')).toBe(true)
    expect(isBusy('ready')).toBe(false)
    expect(isBusy('done')).toBe(false)
    expect(isBusy('failed')).toBe(false)
  })
})

describe('the words', () => {
  it('labels the Send button by how many receipts go', () => {
    expect(sendLabel(0)).toBe('Send')
    expect(sendLabel(1)).toBe('Send')
    expect(sendLabel(3)).toBe('Send 3 receipts')
  })

  it('says how many receipts went through', () => {
    expect(sentWords(1)).toBe('Receipt sent in. We will read it now.')
    expect(sentWords(3)).toBe('3 receipts sent in. We will read them now.')
  })

  it('says what a busy row is doing', () => {
    expect(busyWords('uploading')).toBe('Uploading…')
    expect(busyWords('filing')).toBe('Filing…')
  })
})
