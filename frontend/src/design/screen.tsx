//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import { Link, useNavigate, type To } from 'react-router'
import { config } from '../lib/config'
import { cx } from '../lib/cx'
import { Modal } from './modal'

/** What a screen is shown in, which decides its top line and how it scrolls. */
interface ScreenEnv {
  /** `page` is a normal screen; `sheet` is a screen inside a sheet above the page. */
  kind: 'page' | 'sheet'
  /** The business whose books are open. A first screen names it where there is no sidebar to do so. */
  businessName?: string
  /** True where there is never a sidebar, as on the signed-out screens, so the name shows at every width. */
  namesAlways?: boolean
  /** Closes the sheet the screen is in. */
  close?: () => void
}

const ScreenContext = createContext<ScreenEnv>({ kind: 'page' })

/** Tells the screens below which business is open. The app shell sets it. */
export function ScreenEnvProvider({ businessName, namesAlways, children }: { businessName?: string; namesAlways?: boolean; children: ReactNode }) {
  return <ScreenContext.Provider value={{ kind: 'page', businessName, namesAlways }}>{children}</ScreenContext.Provider>
}

/** Returns the function that closes the sheet a component is in, if it is in one. */
export function useCloseSheet(): (() => void) | undefined {
  return useContext(ScreenContext).close
}

const WIDTHS = { form: 'max-w-[608px]', regular: 'max-w-[808px]', wide: 'max-w-[1200px]' }

/** How wide the page beside a side hero may get. It has the hero's column next to it, so it stops sooner. */
const SIDE_WIDTHS = { form: 'max-w-[560px]', regular: 'max-w-[760px]', wide: 'max-w-none' }

interface ScreenProps {
  /** The plain name of the screen: the browser tab and screen readers use it. */
  title: string
  /** The sentence the eye reads in the hero. The title is used when left out. */
  headline?: ReactNode
  /** The quiet words at the top right, such as a date or a count. */
  trailing?: ReactNode
  /** The hero's colour: slate, or highlighter yellow as on Snap!Clerk. */
  tone?: 'hero' | 'sun'
  /** How wide the page may get: a form, a list, or columns. */
  width?: keyof typeof WIDTHS
  /** `side` stands the hero in a column on the left on anything wider than a phone. */
  placement?: 'top' | 'side'
  /** Where Back goes. Leave it out on a place's first screen, unless a phone opens the place from More. `true` goes one step back in the browser's history. */
  back?: To | true
  backLabel?: string
  /** Shows Back only where there is no sidebar, for a place that a phone opens from More. */
  backOnlyNarrow?: boolean
  /** Hides the headline when the hero brings its own, as the Dashboard does. */
  hidesHeadline?: boolean
  /** What stands in the hero under the headline. */
  hero?: ReactNode
  /** The buttons at the foot of the screen. Keep the main action here. */
  bottom?: ReactNode
  /** Lets the buttons at the foot take the whole width while the page is narrow, for a form that has one column there. */
  bottomFills?: boolean
  children?: ReactNode
}

/**
 * The frame of every screen: a dark hero with a heavy serif headline, the paper page under it, and the main
 * buttons at the foot. Inside a sheet the same frame fills the sheet and gets Cancel or Close at the top.
 */
export function Screen(props: ScreenProps) {
  const env = useContext(ScreenContext)
  const { title } = props
  // The tab's name follows the screen, but a sheet leaves the name of the page under it alone.
  useEffect(() => {
    if (env.kind === 'page') document.title = `${config.titlePrefix}${title}`
  }, [title, env.kind])
  return env.kind === 'sheet' ? <SheetScreen {...props} env={env} /> : <PageScreen {...props} env={env} />
}

/**
 * The line at the top of a hero: Back, Cancel or the business name on the left, the quiet words on the right.
 */
function TopLine({ back, backLabel = 'Back', backOnlyNarrow, trailing, env, hasBottom }: Pick<ScreenProps, 'back' | 'backLabel' | 'backOnlyNarrow' | 'trailing'> & { env: ScreenEnv; hasBottom: boolean }) {
  const navigate = useNavigate()
  const linkClass = 't-body-strong -ml-1 inline-flex min-h-11 min-w-11 items-center gap-1.5 px-1 text-ink hover:opacity-70 active:opacity-55'
  const backClass = cx(linkClass, backOnlyNarrow && 'lg:hidden')
  let lead: ReactNode = null
  if (env.kind === 'sheet') {
    lead = (
      <button type="button" className={linkClass} onClick={env.close} data-testid="close">
        {hasBottom ? 'Cancel' : 'Close'}
      </button>
    )
  } else if (back === true) {
    lead = (
      <button type="button" className={backClass} onClick={() => navigate(-1)} data-testid="back">
        <ChevronLeft size={17} strokeWidth={3} aria-hidden="true" />
        {backLabel}
      </button>
    )
  } else if (back !== undefined) {
    lead = (
      <Link to={back} className={backClass} data-testid="back">
        <ChevronLeft size={17} strokeWidth={3} aria-hidden="true" />
        {backLabel}
      </Link>
    )
  } else if (env.businessName) {
    lead = <span className={cx('t-business truncate text-ink', !env.namesAlways && 'lg:hidden')}>{env.businessName}</span>
  }
  return (
    <div className={cx('flex min-h-11 items-center gap-3', env.kind === 'sheet' && 'pt-2.5')}>
      {lead}
      <span className="flex-1" />
      {trailing && <span className="truncate text-[14px] font-semibold text-ink">{trailing}</span>}
    </div>
  )
}

/**
 * The headline of a hero. It is the page's one h1.
 */
function Headline({ title, headline, small }: { title: string; headline?: ReactNode; small?: boolean }) {
  return (
    <h1 className={cx(small ? 't-title-sm' : 't-title', 'mt-2.5 text-balance text-ink')} data-testid="screen-title" aria-label={title}>
      {headline ?? title}
    </h1>
  )
}

/**
 * A screen on the page: the hero on top, or beside the page when `placement` is `side` and there is room.
 */
function PageScreen({ title, headline, trailing, tone = 'hero', width = 'regular', placement = 'top', back, backLabel, backOnlyNarrow, hidesHeadline, hero, bottom, bottomFills, children, env }: ScreenProps & { env: ScreenEnv }) {
  const surface = tone === 'sun' ? 'surface-sun' : 'surface-hero'
  const top = <TopLine back={back} backLabel={backLabel} backOnlyNarrow={backOnlyNarrow} trailing={trailing} env={env} hasBottom={Boolean(bottom)} />
  const head = hidesHeadline ? <h1 className="sr-only">{title}</h1> : <Headline title={title} headline={headline} />

  if (placement === 'side') {
    return (
      <div className="flex min-h-(--page-h) flex-col md:grid md:grid-cols-[minmax(0,min(446px,46%))_minmax(0,1fr)]">
        <header className={cx(surface, 'px-6 pt-safe pb-[22px] md:sticky md:top-0 md:h-(--page-h) md:overflow-y-auto md:px-10 md:pt-2 md:pb-7 no-scrollbar')}>
          {top}
          {head}
          {hero}
        </header>
        <div className="flex min-w-0 flex-1 flex-col">
          <div className={cx('flex w-full flex-1 flex-col gap-[26px] px-6 pt-[22px] pb-7 md:px-10 md:pt-6', SIDE_WIDTHS[width])}>{children}</div>
          {bottom && <Keys className={cx('w-full px-6 md:px-10', SIDE_WIDTHS[width])}>{bottom}</Keys>}
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-(--page-h) flex-col">
      <header className={cx(surface, 'pt-safe')}>
        <div className={cx('mx-auto w-full px-6 pb-[22px] lg:px-10 lg:pt-2.5', WIDTHS[width])}>
          {top}
          {head}
          {hero}
        </div>
      </header>
      <div className={cx('mx-auto flex w-full flex-1 flex-col gap-[26px] px-6 pt-[22px] pb-7 lg:px-10', WIDTHS[width])}>{children}</div>
      {bottom && (
        <Keys>
          <div className={cx('mx-auto w-full px-6 lg:px-10', WIDTHS[width])}>
            <div className={cx('flex gap-2.5', bottomFills ? 'lg:max-w-[560px]' : 'max-w-[560px]')}>{bottom}</div>
          </div>
        </Keys>
      )}
    </div>
  )
}

/**
 * The buttons at the foot of a page. They stay in view above the bottom bar, and the page fades out under them.
 */
function Keys({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('page-keys no-print sticky bottom-(--bar-h) z-10 bg-linear-to-b from-transparent to-paper to-30% pt-5 pb-3.5', className)}>
      {className ? <div className="flex max-w-[560px] gap-2.5">{children}</div> : children}
    </div>
  )
}

/**
 * A screen inside a sheet: the hero stays at the top, the page scrolls under it, the buttons stay at the foot.
 */
function SheetScreen({ title, headline, trailing, tone = 'hero', back, hidesHeadline, hero, bottom, children, env }: ScreenProps & { env: ScreenEnv }) {
  const surface = tone === 'sun' ? 'surface-sun' : 'surface-hero'
  return (
    <div className="flex max-h-[inherit] min-h-0 flex-1 flex-col">
      <header className={cx(surface, 'shrink-0 px-6 pb-[22px]')}>
        <TopLine back={back} trailing={trailing} env={env} hasBottom={Boolean(bottom)} />
        {hidesHeadline ? <h1 className="sr-only">{title}</h1> : <Headline title={title} headline={headline} small />}
        {hero}
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-[26px] overflow-y-auto overscroll-contain px-6 pt-[18px] pb-6">{children}</div>
      {bottom && <div className="flex shrink-0 gap-2.5 px-6 pt-2.5 pb-[max(14px,env(safe-area-inset-bottom))]">{bottom}</div>}
    </div>
  )
}

interface SheetProps {
  /** What the sheet is, for screen readers. */
  label: string
  onClose: () => void
  /** A `Screen`. */
  children: ReactNode
}

/**
 * A sheet above the page, for a task that starts and ends in one place: adding an entry, filtering, picking.
 * It rises from the foot of a phone's screen and sits in the middle of anything wider.
 */
export function Sheet({ label, onClose, children }: SheetProps) {
  return (
    <Modal
      label={label}
      onClose={onClose}
      placement="sheet"
      className="flex max-h-[94dvh] min-h-[50dvh] w-full flex-col overflow-hidden rounded-t-[22px] md:max-h-[min(880px,92dvh)] md:min-h-0 md:w-[570px] md:rounded-[22px]"
    >
      <ScreenContext.Provider value={{ kind: 'sheet', close: onClose }}>{children}</ScreenContext.Provider>
    </Modal>
  )
}
