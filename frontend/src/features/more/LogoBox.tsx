//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { useState } from 'react'
import { useBusinessProfile, type BusinessLogo } from '../../api/business-profile'
import { cx } from '../../lib/cx'

type LogoSize = 'regular' | 'small'

const SIZES: Record<LogoSize, string> = { regular: 'h-[76px] w-[168px] p-2.5', small: 'h-[58px] w-[132px] p-2' }

interface LogoBoxProps {
  logo: BusinessLogo | null
  size?: LogoSize
}

/**
 * The place of the logo, white in light and dark because that is how it prints.
 */
export function LogoBox({ logo, size = 'regular' }: LogoBoxProps) {
  if (!logo) return <EmptyLogoBox size={size}>No logo yet</EmptyLogoBox>
  return <LogoPicture key={logo.file_id} logo={logo} size={size} />
}

/**
 * Returns the classes of the box in one of its sizes.
 */
function boxClass(size: LogoSize): string {
  return cx('flex shrink-0 items-center justify-center border', SIZES[size])
}

/**
 * The place of the logo with words in it.
 */
function EmptyLogoBox({ size, children }: { size: LogoSize; children: string }) {
  return <div className={cx(boxClass(size), 't-label border-dashed border-(--dashed) text-center text-ink2')}>{children}</div>
}

/**
 * The picture of the logo. It keeps its first link while that works, because every load of the profile brings a
 * new one and the picture would blink. A link that ran out is replaced once.
 */
function LogoPicture({ logo, size }: { logo: BusinessLogo; size: LogoSize }) {
  const { refetch } = useBusinessProfile({ enabled: false })
  const [link, setLink] = useState({ url: logo.url, tries: 1 })

  /** Gets a fresh link after the first failure, and gives up after the second. */
  async function renew() {
    const fresh = link.tries === 1 ? (await refetch()).data?.logo?.url : ''
    setLink({ url: fresh ?? '', tries: link.tries + 1 })
  }

  if (!link.url) return <EmptyLogoBox size={size}>We could not show your logo.</EmptyLogoBox>
  return (
    <div className={cx(boxClass(size), 'border-rule bg-white')}>
      <img key={link.tries} src={link.url} alt="Your logo" onError={() => void renew()} className="max-h-full max-w-full object-contain" />
    </div>
  )
}
