//
// Date: 2026-12-29
// Author: Spicer Matthews (spicer@skyclerk.com)
// Copyright: 2026 Cloudmanic Labs, LLC. All rights reserved.
//

import { Lock, Pencil, Trash2 } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { createCategory, deleteCategory, updateCategory, useCategories } from '../../api/categories'
import { useRefresh } from '../../api/core'
import { createLabel, deleteLabel, updateLabel, useLabels } from '../../api/labels'
import { WordTabs } from '../../design/buttons'
import { AddRow, RowGroup } from '../../design/groups'
import { useOverlay } from '../../design/overlays'
import { ListRow } from '../../design/rows'
import { Screen } from '../../design/screen'
import { ErrorState, LoadingState } from '../../design/states'
import { errorMessage, fieldError } from '../../lib/api'
import { cx } from '../../lib/cx'
import { RowAction } from './parts'
import { canDelete, deleteWarning, detail, GROUP_ORDER, groupOf, GROUPS, lockedMessage, sortingItems, type SortingGroup, type SortingItem } from './sorting'

const ICON = { size: 17, strokeWidth: 2.3, 'aria-hidden': true } as const

/**
 * Where each list stands on a wide screen. With two columns the long list of expense categories has a
 * column to itself and the two short lists share the other; a very wide screen gives each its own.
 */
const PLACE: Record<SortingGroup, string> = {
  income: 'md:col-start-1 md:row-start-1',
  expense: 'md:col-start-2 md:row-start-1 md:row-span-2 min-[1440px]:row-span-1',
  labels: 'md:col-start-1 md:row-start-2 min-[1440px]:col-start-3 min-[1440px]:row-start-1',
}

/**
 * Saves a new item of a list on the server.
 */
function create(group: SortingGroup, name: string): Promise<unknown> {
  return group === 'labels' ? createLabel(name) : createCategory({ name, type: group })
}

/**
 * Saves another name for an item on the server.
 */
function rename(item: SortingItem, name: string): Promise<unknown> {
  return item.group === 'labels' ? updateLabel(item.id, name) : updateCategory(item.id, { name, type: item.group })
}

/**
 * Deletes an item on the server.
 */
function destroy(item: SortingItem): Promise<void> {
  return item.group === 'labels' ? deleteLabel(item.id) : deleteCategory(item.id)
}

/**
 * Runs a save from a name dialog and turns the server's refusal into the line the dialog shows.
 */
async function refusal(save: Promise<unknown>): Promise<string | null> {
  try {
    await save
    return null
  } catch (error) {
    return fieldError(error, 'name') ?? errorMessage(error)
  }
}

/**
 * The income categories, the expense categories and the labels of the account. A phone shows one list
 * at a time, picked by the tab in the address; a wide screen shows all three.
 */
export function CategoriesLabelsScreen() {
  const [params, setParams] = useSearchParams()
  const overlay = useOverlay()
  const refresh = useRefresh()
  const categories = useCategories()
  const labels = useLabels()
  const shown = groupOf(params.get('tab'))
  const failed = categories.error ?? labels.error
  const items = categories.data && labels.data ? sortingItems(categories.data, labels.data) : null

  /** Asks for a name and adds it to a list. The dialog stays open with the server's reason when it refuses. */
  async function add(group: SortingGroup) {
    const typed = await overlay.prompt({
      title: GROUPS[group].add,
      confirm: 'Add',
      fields: [{ label: 'Name', placeholder: 'Name', kind: 'name' }],
      check: ([name]) => (name.trim() ? refusal(create(group, name.trim())) : 'Please enter a name.'),
    })
    if (!typed) return
    await refresh()
    overlay.toast(`${typed[0].trim()} has been added.`)
  }

  /** Asks for another name for an item. An unchanged name saves nothing. */
  async function edit(item: SortingItem) {
    const typed = await overlay.prompt({
      title: `Rename ${item.name}`,
      message: item.count > 0 ? 'Every entry that uses it shows the new name.' : undefined,
      confirm: 'Save',
      fields: [{ label: 'Name', value: item.name, kind: 'name' }],
      check: ([name]) => {
        if (!name.trim()) return 'Please enter a name.'
        return name.trim() === item.name ? null : refusal(rename(item, name.trim()))
      },
    })
    if (!typed || typed[0].trim() === item.name) return
    await refresh()
    overlay.toast('Renamed.')
  }

  /** Deletes an item after asking. A category the server still finds in use stays, and the reason is shown. */
  async function remove(item: SortingItem) {
    const sure = await overlay.confirm({ title: `Delete ${item.name}?`, message: deleteWarning(item), confirm: 'Delete', danger: true })
    if (!sure) return
    try {
      await overlay.busy('Deleting…', destroy(item))
    } catch (error) {
      await overlay.message({ title: `${item.name} stays`, message: `${errorMessage(error)} Move its entries to another category first.` })
      return
    }
    await refresh()
    overlay.toast(`${item.name} has been deleted.`)
  }

  /** Says why a category in use has no delete button. */
  function explainLock(item: SortingItem) {
    void overlay.message({ title: `${item.name} is in use`, message: lockedMessage(item) })
  }

  return (
    <Screen title="Categories & labels" width="wide" back="/more">
      {failed ? (
        <ErrorState
          message={errorMessage(failed, 'We could not load your categories and labels. Please try again.')}
          onRetry={() => {
            void categories.refetch()
            void labels.refetch()
          }}
        />
      ) : !items ? (
        <LoadingState text="Loading your categories and labels…" />
      ) : (
        <>
          <WordTabs className="md:hidden" label="Which list" value={shown} onChange={(tab) => setParams(tab === 'income' ? {} : { tab }, { replace: true })} segments={GROUP_ORDER.map((group) => ({ value: group, label: GROUPS[group].tab }))} />
          <div className="grid grid-cols-1 gap-[26px] md:grid-cols-2 md:grid-rows-[auto_1fr] md:gap-x-10 min-[1440px]:grid-cols-3">
            {GROUP_ORDER.map((group) => {
              const list = items.filter((item) => item.group === group)
              return (
                <div key={group} className={cx(PLACE[group], group !== shown && 'hidden md:block')} data-testid={`group-${group}`}>
                  <RowGroup title={GROUPS[group].title} detail={String(list.length)}>
                    {list.map((item) => (
                      <ItemRow key={item.id} item={item} onRename={() => void edit(item)} onDelete={() => void remove(item)} onLocked={() => explainLock(item)} />
                    ))}
                    <AddRow title={GROUPS[group].add} onClick={() => void add(group)} testId={`sorting-add-${group}`} />
                  </RowGroup>
                </div>
              )
            })}
          </div>
        </>
      )}
    </Screen>
  )
}

interface ItemRowProps {
  item: SortingItem
  onRename: () => void
  onDelete: () => void
  onLocked: () => void
}

/**
 * One category or label, with how much it is used, the way to rename it and the way to delete it. A
 * category in use shows a lock in place of the bin, which says why it stays.
 */
function ItemRow({ item, onRename, onDelete, onLocked }: ItemRowProps) {
  return (
    <div data-testid={`${item.group}-${item.id}`}>
      <ListRow
        title={item.name}
        subtitle={detail(item)}
        trailing={
          <span className="flex items-center">
            <RowAction label={`Rename ${item.name}`} icon={<Pencil {...ICON} />} onClick={onRename} />
            {canDelete(item) ? <RowAction label={`Delete ${item.name}`} icon={<Trash2 {...ICON} />} danger onClick={onDelete} /> : <RowAction label={`Why ${item.name} cannot be deleted`} icon={<Lock {...ICON} />} onClick={onLocked} />}
          </span>
        }
      />
    </div>
  )
}
