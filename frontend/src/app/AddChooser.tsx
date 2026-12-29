//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Camera, Minus, Plus } from 'lucide-react'
import { Pill, TextButton } from '../design/buttons'
import { Modal } from '../design/modal'
import { useShell } from './shell-context'

/**
 * The short sheet behind the Add dot: income, an expense, or a receipt.
 */
export function AddChooser() {
  const shell = useShell()
  return (
    <Modal label="What happened?" onClose={shell.closeSheet} placement="sheet" className="w-full rounded-t-[22px] px-6 pt-[26px] pb-[max(8px,env(safe-area-inset-bottom))] md:w-[420px] md:rounded-[22px] md:pb-3">
      <div className="flex flex-col gap-3" data-testid="add-chooser">
        <h2 className="t-title-sm pb-1.5 text-ink">What happened?</h2>
        <Pill size="big" fills icon={<Plus size={18} strokeWidth={3} />} onClick={() => shell.addEntry('income')} data-testid="add-income">
          Add income
        </Pill>
        <Pill size="big" fills icon={<Minus size={18} strokeWidth={3} />} onClick={() => shell.addEntry('expense')} data-testid="add-expense">
          Add expense
        </Pill>
        <Pill size="big" fills variant="main" icon={<Camera size={18} strokeWidth={2.6} />} onClick={shell.snapReceipt} data-testid="snap-receipt">
          Snap a receipt
        </Pill>
        <TextButton onClick={shell.closeSheet} className="self-center" data-testid="close">
          Cancel
        </TextButton>
      </div>
    </Modal>
  )
}
