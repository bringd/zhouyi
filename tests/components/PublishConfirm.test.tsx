import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { PublishConfirm, type PublishFieldView } from '@/components/sections/PublishConfirm'

const FIELDS: PublishFieldView[] = [
  { name: 'mainHexagramId', label: '本卦', value: '乾为天', required: true },
  { name: 'changedHexagramId', label: '变卦', value: '坤为地', required: true },
  { name: 'movingLine', label: '动爻', value: '第 3 爻', required: true },
  { name: 'question', label: '所问之事', value: '问前程' },
  { name: 'summary', label: 'AI 解读摘要', value: '摘要正文' },
  { name: 'note', label: '备注', value: '' },
]

function setup(props: Partial<React.ComponentProps<typeof PublishConfirm>> = {}) {
  const onCancel = vi.fn()
  const onConfirm = vi.fn()
  const view = render(
    <PublishConfirm
      open
      fields={FIELDS}
      onCancel={onCancel}
      onConfirm={onConfirm}
      {...props}
    />,
  )
  return { onCancel, onConfirm, view }
}

const checkbox = (label: RegExp) =>
  screen.getByRole('checkbox', { name: label }) as HTMLInputElement
const button = (name: string) =>
  screen.getByRole('button', { name }) as HTMLButtonElement

describe('PublishConfirm', () => {
  it('renders nothing while closed', () => {
    const { onCancel, onConfirm } = setup({ open: false })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onCancel).not.toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('starts with every optional field unchecked and required ones locked on', () => {
    setup()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(checkbox(/所问之事/).checked).toBe(false)
    expect(checkbox(/AI 解读摘要/).checked).toBe(false)
    expect(checkbox(/备注/).checked).toBe(false)
    for (const label of [/本卦/, /变卦/, /动爻/]) {
      expect(checkbox(label).checked).toBe(true)
      expect(checkbox(label).disabled).toBe(true)
    }
  })

  it('cancels without confirming', () => {
    const { onCancel, onConfirm } = setup()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('cancels on Escape', () => {
    const { onCancel, onConfirm } = setup()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('cancels on overlay click but not on panel click', () => {
    const { onCancel } = setup()
    fireEvent.click(screen.getByRole('dialog'))
    expect(onCancel).not.toHaveBeenCalled()
    const overlay = screen.getByRole('dialog').parentElement as HTMLElement
    fireEvent.click(overlay)
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('emits only the required keys when nothing is ticked', () => {
    const { onConfirm } = setup()
    fireEvent.click(screen.getByRole('button', { name: '确认发布' }))
    expect(onConfirm).toHaveBeenCalledWith(['mainHexagramId', 'changedHexagramId', 'movingLine'])
  })

  it('emits required plus ticked keys in field order, never the unticked ones', () => {
    const { onConfirm } = setup()
    fireEvent.click(checkbox(/AI 解读摘要/))
    fireEvent.click(checkbox(/所问之事/))
    fireEvent.click(screen.getByRole('button', { name: '确认发布' }))
    expect(onConfirm).toHaveBeenCalledWith([
      'mainHexagramId',
      'changedHexagramId',
      'movingLine',
      'question',
      'summary',
    ])
  })

  it('un-ticking a field removes it again', () => {
    const { onConfirm } = setup()
    fireEvent.click(checkbox(/所问之事/))
    fireEvent.click(checkbox(/所问之事/))
    fireEvent.click(screen.getByRole('button', { name: '确认发布' }))
    expect(onConfirm).toHaveBeenCalledWith(['mainHexagramId', 'changedHexagramId', 'movingLine'])
  })

  it('resets the selection when the dialog is re-opened', () => {
    const { onConfirm, view } = setup()
    fireEvent.click(checkbox(/所问之事/))
    view.rerender(
      <PublishConfirm open={false} fields={FIELDS} onCancel={vi.fn()} onConfirm={vi.fn()} />,
    )
    view.rerender(
      <PublishConfirm open fields={FIELDS} onCancel={vi.fn()} onConfirm={onConfirm} />,
    )
    expect(checkbox(/所问之事/).checked).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '确认发布' }))
    expect(onConfirm).toHaveBeenCalledWith(['mainHexagramId', 'changedHexagramId', 'movingLine'])
  })

  it('does nothing while busy', () => {
    const { onCancel, onConfirm } = setup({ busy: true })
    expect(checkbox(/所问之事/).disabled).toBe(true)
    expect(button('确认发布').disabled).toBe(true)
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(screen.getByRole('dialog').parentElement as HTMLElement)
    expect(onCancel).not.toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
  })
})
