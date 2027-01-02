//
// Date: 2027-01-01
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2027 Cloudmanic Labs, LLC. All rights reserved.
//

import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { BusinessLogo } from '../../api/business-profile'
import { renderScreen } from '../../test/render'
import { fail, mockServer } from '../../test/server'
import { LogoBox } from './LogoBox'
import { at } from './testData'

const LOGO: BusinessLogo = { file_id: 88, name: 'hilltop.png', type: 'image/png', size: 48213, url: 'https://cdn.test/88.png?sig=1' }

describe('LogoBox', () => {
  it.each([
    ['regular', 'w-[168px]'],
    ['small', 'w-[132px]'],
  ] as const)('draws the logo on white in the %s size', (size, width) => {
    renderScreen(<LogoBox logo={LOGO} size={size} />)
    const picture = screen.getByRole('img', { name: 'Your logo' })
    expect(picture).toHaveAttribute('src', LOGO.url)
    expect(picture.parentElement).toHaveClass('bg-white', width)
  })

  it('says that there is no logo', () => {
    renderScreen(<LogoBox logo={null} size="small" />)
    expect(screen.getByText('No logo yet')).toHaveClass('border-dashed', 'w-[132px]')
  })

  it('says that the logo cannot be shown when its link fails and no other one comes', async () => {
    mockServer({ [`GET ${at('/business-profile')}`]: fail('Nope.', 500) })
    renderScreen(<LogoBox logo={LOGO} />)
    fireEvent.error(screen.getByRole('img', { name: 'Your logo' }))
    expect(await screen.findByText('We could not show your logo.')).toBeInTheDocument()
  })
})
