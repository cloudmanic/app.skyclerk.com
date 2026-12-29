//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { ShellContext, useShell, type Shell } from './shell-context'

describe('useShell', () => {
  it('gives a frame that does nothing when a screen is drawn on its own', () => {
    const { result } = renderHook(() => useShell())
    expect(result.current.sheet).toBeNull()
    expect(() => {
      result.current.openAddChooser()
      result.current.addEntry('income')
      result.current.addEntry('expense')
      result.current.editEntry(5)
      result.current.snapReceipt()
      result.current.closeSheet()
    }).not.toThrow()
    expect(result.current.sheet).toBeNull()
  })

  it('gives the frame the app put around the screen', () => {
    const shell: Shell = { sheet: { kind: 'entry-editor', mode: { kind: 'edit', id: 5 } }, openAddChooser: vi.fn(), addEntry: vi.fn(), editEntry: vi.fn(), snapReceipt: vi.fn(), closeSheet: vi.fn() }
    /** Puts the hook inside the frame under test. */
    function wrapper({ children }: { children: ReactNode }) {
      return <ShellContext.Provider value={shell}>{children}</ShellContext.Provider>
    }
    const { result } = renderHook(() => useShell(), { wrapper })
    expect(result.current).toBe(shell)
    result.current.addEntry('expense')
    result.current.editEntry(9)
    expect(shell.addEntry).toHaveBeenCalledWith('expense')
    expect(shell.editEntry).toHaveBeenCalledWith(9)
  })
})
