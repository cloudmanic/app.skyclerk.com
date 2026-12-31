//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { loadStripe, type Stripe, type StripeCardCvcElement, type StripeCardExpiryElement, type StripeCardNumberElement, type StripeElementStyle } from '@stripe/stripe-js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { config } from '../../lib/config'

/** Shown when Stripe's script did not arrive, as behind some blockers and firewalls. */
export const STRIPE_PROBLEM = 'The card form could not load. Check your connection, turn off any blocker for this page, and try again.'

/** Shown when the form is sent before the card fields are there. */
export const NOT_READY_PROBLEM = 'The card form is still loading. Please try again in a moment.'

/** Shown when Stripe refuses a card without saying why. */
export const CARD_PROBLEM = `Very sorry, there was an error with your credit card. Please contact ${config.supportEmail}`

/** The three boxes a card is typed into. */
export type CardFieldName = 'number' | 'expiry' | 'cvc'

/** The boxes from first to last. */
export const CARD_FIELDS: CardFieldName[] = ['number', 'expiry', 'cvc']

/** What comes of asking Stripe to take a card: a one-time token for the server, or why not. */
export type TokenResult = { token: string; error?: undefined } | { token?: undefined; error: string }

/** The card form as a screen sees it. */
export interface CardFields {
  status: 'loading' | 'ready' | 'failed'
  /** Why the form could not load, when it did not. */
  problem: string | null
  /** What Stripe says is wrong with each box as it is typed in. */
  problems: Partial<Record<CardFieldName, string>>
  /** Give each to the `ref` of the empty element its box is drawn in. */
  mount: Record<CardFieldName, (element: HTMLDivElement | null) => void>
  /** Hands the typed card to Stripe. The card never passes through this app or its server. */
  createToken: () => Promise<TokenResult>
  /** Loads the form again after a failure. */
  retry: () => void
}

type CardElement = StripeCardNumberElement | StripeCardExpiryElement | StripeCardCvcElement

const SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "Helvetica Neue", Arial, sans-serif'

/**
 * Reads the colour a token class gives on the surface an element stands on. Stripe draws its boxes in
 * frames of its own, which cannot see the page's colours, so they are read here and handed over.
 */
function tokenColor(host: HTMLElement, className: string): string | undefined {
  const probe = document.createElement('span')
  probe.className = className
  probe.hidden = true
  host.appendChild(probe)
  const color = window.getComputedStyle(probe).color
  probe.remove()
  return color || undefined
}

/**
 * Builds the look of the card boxes from the page's own colours, so they fit in light and in dark.
 */
export function cardStyle(host: HTMLElement): StripeElementStyle {
  const ink = tokenColor(host, 'text-ink')
  const quiet = tokenColor(host, 'text-ink2')
  const wrong = tokenColor(host, 'text-out')
  return {
    base: { color: ink, iconColor: ink, fontFamily: SANS, fontSize: '17px', fontWeight: '600', fontSmoothing: 'antialiased', '::placeholder': { color: quiet } },
    invalid: { color: wrong, iconColor: wrong },
  }
}

/**
 * Loads Stripe and draws its three card boxes into the elements it is given. Stripe's own boxes are used
 * so that card numbers go straight to Stripe and never touch the page.
 */
export function useCardFields(): CardFields {
  const slots = useRef<Record<CardFieldName, HTMLDivElement | null>>({ number: null, expiry: null, cvc: null })
  // The boxes can only be drawn once all three elements are on the page.
  const [slotsReady, setSlotsReady] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<CardFields['status']>('loading')
  const [problems, setProblems] = useState<CardFields['problems']>({})
  const live = useRef<{ stripe: Stripe; number: StripeCardNumberElement } | null>(null)

  const mount = useMemo(() => {
    /** Makes the function that takes one box's element. */
    const take = (name: CardFieldName) => (element: HTMLDivElement | null) => {
      slots.current[name] = element
      setSlotsReady(CARD_FIELDS.every((field) => slots.current[field]))
    }
    return { number: take('number'), expiry: take('expiry'), cvc: take('cvc') }
  }, [])

  useEffect(() => {
    const { number, expiry, cvc } = slots.current
    if (!slotsReady || !number || !expiry || !cvc) return
    let stopped = false
    let made: CardElement[] = []
    const scheme = window.matchMedia('(prefers-color-scheme: dark)')

    /** Gives the boxes the page's colours again after the device switched between light and dark. */
    function restyle() {
      if (!number) return
      const style = cardStyle(number)
      made.forEach((element) => (element as StripeCardNumberElement).update({ style }))
    }

    /** Loads Stripe, then draws the boxes and listens to what is typed. */
    async function start(slotFor: Record<CardFieldName, HTMLDivElement>) {
      let stripe: Stripe | null = null
      try {
        stripe = await loadStripe(config.stripeKey)
      } catch {
        stripe = null
      }
      if (stopped) return
      if (!stripe) {
        setStatus('failed')
        return
      }
      const elements = stripe.elements()
      const style = cardStyle(slotFor.number)
      const boxes = {
        number: elements.create('cardNumber', { style, showIcon: true }),
        expiry: elements.create('cardExpiry', { style }),
        cvc: elements.create('cardCvc', { style, placeholder: '123' }),
      }
      for (const name of CARD_FIELDS) {
        /** Keeps what Stripe says about one box, and clears it once the box is right. */
        const note = (event: { error?: { message?: string } }) => setProblems((was) => ({ ...was, [name]: event.error?.message }))
        if (name === 'number') boxes.number.on('change', note)
        else if (name === 'expiry') boxes.expiry.on('change', note)
        else boxes.cvc.on('change', note)
        boxes[name].mount(slotFor[name])
      }
      made = [boxes.number, boxes.expiry, boxes.cvc]
      live.current = { stripe, number: boxes.number }
      scheme.addEventListener('change', restyle)
      setStatus('ready')
    }

    void start({ number, expiry, cvc })
    return () => {
      stopped = true
      scheme.removeEventListener('change', restyle)
      made.forEach((element) => element.destroy())
      live.current = null
    }
  }, [slotsReady, attempt])

  const createToken = useCallback(async (): Promise<TokenResult> => {
    const now = live.current
    if (!now) return { error: NOT_READY_PROBLEM }
    try {
      // Stripe checks all three boxes through the number box, because they were made together.
      const result = await now.stripe.createToken(now.number)
      if (result.error) return { error: result.error.message || CARD_PROBLEM }
      return { token: result.token.id }
    } catch {
      return { error: CARD_PROBLEM }
    }
  }, [])

  /** Starts over: loads Stripe again and draws fresh boxes. */
  function retry() {
    setStatus('loading')
    setProblems({})
    setAttempt((count) => count + 1)
  }

  return { status, problem: status === 'failed' ? STRIPE_PROBLEM : null, problems, mount, createToken, retry }
}
