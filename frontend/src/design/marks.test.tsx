//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { formatMoney, MINUS, MoneyFormatContext } from '../lib/money'
import { Avatar, avatarColorIndex, Figure, flowClass, flowOf, initialsOf, LabelChip, MoneyText, PenWord, Tag } from './marks'

/** Draws something inside an account that shows its money in euros the German way. */
function renderInEuros(ui: ReactNode) {
  return render(<MoneyFormatContext.Provider value={{ currency: 'EUR', locale: 'de-DE' }}>{ui}</MoneyFormatContext.Provider>)
}

/** Returns the text a figure draws, read left to right, with hard spaces made plain. */
function drawnText(figure: HTMLElement): string {
  return (figure.textContent ?? '').replaceAll('\u00a0', ' ')
}

describe('PenWord, LabelChip and Tag', () => {
  it('shows a status written in pen', () => {
    render(<PenWord tone="green">Processed</PenWord>)
    expect(screen.getByText('Processed')).toBeInTheDocument()
  })

  it('writes each tone in its own ink', () => {
    const inks = (['red', 'green', 'blue', 'quiet'] as const).map((tone) => {
      const { container } = render(<PenWord tone={tone}>Pending</PenWord>)
      return (container.firstElementChild as HTMLElement).className
    })
    expect(new Set(inks).size).toBe(4)
    expect(inks[3]).toContain('text-ink2')
  })

  it('lands instead of leaning when its status just changed', () => {
    const still = render(<PenWord tone="blue">Pending</PenWord>).container.firstElementChild as HTMLElement
    const landing = render(
      <PenWord tone="blue" lands>
        Pending
      </PenWord>,
    ).container.firstElementChild as HTMLElement
    expect(landing.className).not.toBe(still.className)
  })

  it('shows the name of a label', () => {
    render(<LabelChip>Workshop</LabelChip>)
    expect(screen.getByText('Workshop')).toBeInTheDocument()
  })

  it('shows a short status on the highlighter', () => {
    render(<Tag>3 new</Tag>)
    expect(screen.getByText('3 new').style.getPropertyValue('--slant')).toBe('var(--sun)')
  })
})

describe('initialsOf', () => {
  it.each([
    ['Hilltop Bakery', 'HB'],
    ['jane baker', 'JB'],
    ['Acme', 'A'],
    ['Acme Tool & Die Company', 'AT'],
    ['  spaced   out  ', 'SO'],
    ["O'Brien", 'OB'],
    ['3M Company', '3C'],
    ['Élodie Ångström', 'ÉÅ'],
    ['李 小龙', '李小'],
    ['jane@example.com', 'JE'],
    ['', ''],
    ['— !', ''],
  ])('reads %j as %j', (name, initials) => {
    expect(initialsOf(name)).toBe(initials)
  })
})

describe('avatarColorIndex', () => {
  it('picks the same colour for the same name, whatever its case', () => {
    expect(avatarColorIndex('Hilltop Bakery')).toBe(avatarColorIndex('Hilltop Bakery'))
    expect(avatarColorIndex('Hilltop Bakery')).toBe(avatarColorIndex('HILLTOP bakery'))
  })

  it('always picks one of the eight colours', () => {
    for (const name of ['', 'a', 'Acme', 'Zed & Sons', '李小龙', '😀 Smiles Inc', 'x'.repeat(5000)]) {
      const index = avatarColorIndex(name)
      expect(Number.isInteger(index)).toBe(true)
      expect(index).toBeGreaterThanOrEqual(0)
      expect(index).toBeLessThan(8)
    }
  })

  it('spreads different names over several colours', () => {
    const names = ['Acme', 'Bakery', 'City Power', 'Dana Lee', 'Evergreen', 'Flour Co', 'Gusto', 'Hilltop', 'Ink Shop', 'Jane Baker', 'Kiln', 'Lumber Yard']
    expect(new Set(names.map(avatarColorIndex)).size).toBeGreaterThan(3)
  })
})

describe('Avatar', () => {
  it('shows the initials when there is no picture', () => {
    const { container } = render(<Avatar name="Hilltop Bakery" />)
    expect(container).toHaveTextContent('HB')
    expect(container.querySelector('img')).toBeNull()
  })

  it('is decoration, because the name is always written beside it', () => {
    const { container } = render(<Avatar name="Hilltop Bakery" url="https://files.example.test/a.png" />)
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true')
    expect(container.querySelector('img')).toHaveAttribute('alt', '')
  })

  it('lays the picture over the initials when there is one', () => {
    const { container } = render(<Avatar name="Hilltop Bakery" url="https://files.example.test/a.png" />)
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://files.example.test/a.png')
    expect(container).toHaveTextContent('HB')
  })

  it('goes back to the initials when the picture does not load', () => {
    const { container } = render(<Avatar name="Hilltop Bakery" url="https://files.example.test/gone.png" />)
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    expect(container).toHaveTextContent('HB')
  })

  it('tries again when it is given another picture after one failed', () => {
    const { container, rerender } = render(<Avatar name="Hilltop Bakery" url="https://files.example.test/gone.png" />)
    fireEvent.error(container.querySelector('img')!)
    rerender(<Avatar name="Hilltop Bakery" url="https://files.example.test/fresh.png" />)
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://files.example.test/fresh.png')
  })

  it.each([null, undefined, ''])('shows no picture for the address %j', (url) => {
    const { container } = render(<Avatar name="Acme" url={url} />)
    expect(container.querySelector('img')).toBeNull()
  })

  it('comes in three sizes', () => {
    const sides = (['small', 'row', 'large'] as const).map((size) => {
      const { container } = render(<Avatar name="Acme" size={size} />)
      return Number.parseInt((container.firstElementChild as HTMLElement).style.width, 10)
    })
    expect(sides[0]).toBeLessThan(sides[1])
    expect(sides[1]).toBeLessThan(sides[2])
  })

  it('keeps the colour of a name between visits', () => {
    const first = render(<Avatar name="Hilltop Bakery" />).container.firstElementChild as HTMLElement
    const second = render(<Avatar name="Hilltop Bakery" size="large" />).container.firstElementChild as HTMLElement
    expect(first.style.backgroundColor).not.toBe('')
    expect(second.style.backgroundColor).toBe(first.style.backgroundColor)
  })
})

describe('flowOf and flowClass', () => {
  it('reads the way money went from its sign', () => {
    expect(flowOf(12)).toBe('in')
    expect(flowOf(-12)).toBe('out')
    expect(flowOf(0)).toBeUndefined()
    expect(flowOf(Number.NaN)).toBeUndefined()
  })

  it('colours money in green and money out red, and leaves the rest alone', () => {
    expect(flowClass('in')).toBe('text-in')
    expect(flowClass('out')).toBe('text-out')
    expect(flowClass(undefined)).toBeUndefined()
  })
})

describe('MoneyText', () => {
  it('writes income with a plus and an expense with a true minus', () => {
    const { rerender } = render(<MoneyText amount={1234.5} />)
    expect(screen.getByText('+$1,234.50')).toBeInTheDocument()
    rerender(<MoneyText amount={-45} />)
    expect(screen.getByText(`${MINUS}$45.00`)).toBeInTheDocument()
    rerender(<MoneyText amount={0} />)
    expect(screen.getByText('$0.00')).toBeInTheDocument()
  })

  it('colours a ledger amount by its sign', () => {
    const { rerender } = render(<MoneyText amount={10} />)
    expect(screen.getByText('+$10.00')).toHaveClass('text-in')
    rerender(<MoneyText amount={-10} />)
    expect(screen.getByText(`${MINUS}$10.00`)).toHaveClass('text-out')
    rerender(<MoneyText amount={0} />)
    expect(screen.getByText('$0.00')).not.toHaveClass('text-in')
    expect(screen.getByText('$0.00')).not.toHaveClass('text-out')
  })

  it('takes a colour it is told, whatever the sign', () => {
    const { rerender } = render(<MoneyText amount={10} tone="out" sign="none" />)
    expect(screen.getByText('$10.00')).toHaveClass('text-out')
    rerender(<MoneyText amount={-10} tone="in" sign="none" />)
    expect(screen.getByText('$10.00')).toHaveClass('text-in')
  })

  it('takes the colour of the text around it when asked', () => {
    render(<MoneyText amount={-10} tone="inherit" sign="negative" />)
    const text = screen.getByText(`${MINUS}$10.00`)
    expect(text).not.toHaveClass('text-out')
    expect(text).not.toHaveClass('text-in')
  })

  it('leaves the cents out when asked', () => {
    render(<MoneyText amount={2176.12} cents={false} sign="negative" />)
    expect(screen.getByText('$2,176')).toBeInTheDocument()
  })

  it('follows the currency and number format of the open account', () => {
    const { container } = renderInEuros(<MoneyText amount={-1234.56} />)
    expect(container.textContent).toBe(formatMoney(-1234.56, { format: { currency: 'EUR', locale: 'de-DE' }, sign: 'both' }))
    expect(container).toHaveTextContent('1.234,56')
    expect(container).toHaveTextContent('€')
  })
})

describe('Figure', () => {
  it('reads as the whole amount to a screen reader, and draws every character of it', () => {
    render(<Figure text="$2,176.12" />)
    const figure = screen.getByRole('img', { name: '$2,176.12' })
    expect(drawnText(figure)).toBe('$2,176.12')
  })

  it('raises the cents beside the whole units', () => {
    render(<Figure text="$2,176.12" />)
    const figure = screen.getByRole('img')
    const raised = [...figure.querySelectorAll('span')].find((part) => part.style.fontSize.endsWith('em'))
    expect(raised).toHaveTextContent('.12')
    expect(raised).not.toHaveTextContent('2,176')
  })

  it('does not raise anything when the amount has no cents', () => {
    render(<Figure text="$2,176" />)
    const figure = screen.getByRole('img', { name: '$2,176' })
    expect(drawnText(figure)).toBe('$2,176')
    expect([...figure.querySelectorAll('span')].some((part) => part.style.fontSize.endsWith('em'))).toBe(false)
  })

  it('keeps a symbol that follows the digits at full size after the cents', () => {
    const text = formatMoney(2176.12, { format: { currency: 'EUR', locale: 'de-DE' } })
    render(<Figure text={text} />)
    const figure = screen.getByRole('img', { name: text })
    expect(drawnText(figure)).toBe(text.replaceAll('\u00a0', ' '))
    const raised = [...figure.querySelectorAll('span')].find((part) => part.style.fontSize.endsWith('em'))
    expect(raised).toHaveTextContent(',12')
    expect(raised).not.toHaveTextContent('€')
  })

  it('raises the cents of a currency that is written with a dot after the amount', () => {
    render(<Figure text="1.234,56 kr." />)
    const figure = screen.getByRole('img', { name: '1.234,56 kr.' })
    expect(drawnText(figure)).toBe('1.234,56 kr.')
    const raised = [...figure.querySelectorAll('span')].find((part) => part.style.fontSize.endsWith('em'))
    expect(raised).toHaveTextContent(',56')
  })

  it('keeps the sign of a loss', () => {
    const text = `${MINUS}$50.00`
    render(<Figure text={text} />)
    expect(drawnText(screen.getByRole('img', { name: text }))).toBe(text)
  })

  it('gives every digit a cell of the same width, so a changing figure does not jump', () => {
    render(<Figure text="$1,111.99" />)
    const cells = [...screen.getByRole('img').querySelectorAll('span')].filter((cell) => cell.children.length === 0 && /^\d$/.test(cell.textContent ?? ''))
    expect(cells).toHaveLength(6)
    expect(new Set(cells.map((cell) => cell.className)).size).toBe(1)
    expect(cells[0].className).not.toBe('')
  })

  it('stands on the highlighter unless told not to', () => {
    const { rerender } = render(<Figure text="$5.00" />)
    /** Says whether the figure has a highlighter swipe behind it. */
    const hasSwipe = () => [...screen.getByRole('img').children].some((child) => (child as HTMLElement).style.clipPath !== '')
    expect(hasSwipe()).toBe(true)
    rerender(<Figure text="$5.00" marked={false} />)
    expect(hasSwipe()).toBe(false)
  })

  it('takes the colour of money in or out when it is not on the highlighter', () => {
    const { rerender } = render(<Figure text="$5.00" marked={false} flow="in" />)
    expect(screen.getByRole('img')).toHaveClass('text-in')
    rerender(<Figure text="$5.00" marked={false} flow="out" />)
    expect(screen.getByRole('img')).toHaveClass('text-out')
    rerender(<Figure text="$5.00" marked={false} />)
    expect(screen.getByRole('img')).not.toHaveClass('text-in')
    expect(screen.getByRole('img').style.color).toBe('')
  })

  it('uses darker inks on the highlighter, where the usual green and red are hard to read', () => {
    const { rerender } = render(<Figure text="$5.00" />)
    const plain = screen.getByRole('img').style.color
    rerender(<Figure text="$5.00" flow="in" />)
    const gain = screen.getByRole('img').style.color
    rerender(<Figure text="$5.00" flow="out" />)
    const loss = screen.getByRole('img').style.color
    expect(new Set([plain, gain, loss]).size).toBe(3)
    expect(screen.getByRole('img')).not.toHaveClass('text-out')
  })

  it('takes its size as pixels or as any CSS length', () => {
    const { rerender } = render(<Figure text="$5.00" />)
    expect(screen.getByRole('img').style.fontSize).toBe('82px')
    rerender(<Figure text="$5.00" size={40} />)
    expect(screen.getByRole('img').style.fontSize).toBe('40px')
    rerender(<Figure text="$5.00" size="clamp(40px, 12vw, 82px)" />)
    expect(screen.getByRole('img').style.fontSize).toBe('clamp(40px, 12vw, 82px)')
  })
})
