import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/Button'

/** One row of the confirmation dialog — a single whitelist key. */
export interface PublishFieldView {
  /** Whitelist key; exactly what ends up in the request body. */
  name: string
  label: string
  /** Display value (already trimmed; may be empty for optional fields). */
  value: string
  /**
   * Required fields identify the divination (本卦 / 变卦 / 动爻). They are
   * always sent and cannot be deselected — the Worker rejects a payload
   * without them.
   */
  required?: boolean
}

export interface PublishConfirmProps {
  open: boolean
  fields: PublishFieldView[]
  busy?: boolean
  /** Cancel / Escape / overlay click — must not trigger any request. */
  onCancel: () => void
  /** Receives the whitelist keys the user agreed to publish. */
  onConfirm: (selected: string[]) => void
}

/**
 * Explicit "what will be public?" confirmation before publishing to the
 * community 卦册 (方案 §1.1).
 *
 * Rules this component guarantees:
 *  - every optional field starts **unchecked** — nothing is published
 *    unless the user opts in;
 *  - an unchecked field is never included in the emitted key list, so it
 *    never reaches the request body;
 *  - cancel (button, Escape, overlay) only calls `onCancel` — zero requests.
 */
export function PublishConfirm({
  open,
  fields,
  busy = false,
  onCancel,
  onConfirm,
}: PublishConfirmProps) {
  const [selected, setSelected] = useState<string[]>([])

  // Re-open always starts from "nothing selected".
  useEffect(() => {
    if (open) setSelected([])
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, onCancel])

  if (!open) return null

  const toggle = (name: string) => {
    setSelected((prev) =>
      prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name],
    )
  }

  const handleConfirm = () => {
    if (busy) return
    // Emit in field order so the payload is deterministic.
    onConfirm(
      fields
        .filter((field) => field.required || selected.includes(field.name))
        .map((field) => field.name),
    )
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 p-4"
      onClick={() => {
        if (!busy) onCancel()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="publish-confirm-title"
        className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-md border-2 border-june-bronze bg-rice p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id="publish-confirm-title" className="font-display text-xl text-ink">
          确认发布到社区卦册
        </h2>
        <p className="mt-2 text-sm text-ink-light">
          只有勾选的字段会公开。未勾选的内容不会离开你的浏览器。
        </p>

        <ul className="mt-4 space-y-3">
          {fields.map((field) => {
            const checked = Boolean(field.required) || selected.includes(field.name)
            return (
              <li key={field.name}>
                <label className="flex items-start gap-2 text-ink">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={checked}
                    disabled={Boolean(field.required) || busy}
                    onChange={() => toggle(field.name)}
                  />
                  <span className="min-w-0">
                    <span className="font-display">
                      {field.label}
                      {field.required ? (
                        <span className="ml-2 text-xs text-ink-light">必选</span>
                      ) : null}
                    </span>
                    <span className="block break-words text-sm text-ink-light">
                      {field.value || '（空）'}
                    </span>
                  </span>
                </label>
              </li>
            )
          })}
        </ul>

        <div className="mt-6 flex gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            取消
          </Button>
          <Button variant="primary" onClick={handleConfirm} loading={busy}>
            确认发布
          </Button>
        </div>
      </div>
    </div>
  )
}
