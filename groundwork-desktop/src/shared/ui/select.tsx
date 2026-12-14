import type { ReactNode } from 'react'
import { Select as SelectPrimitive } from '@base-ui/react/select'
import { AltArrowDownIcon } from '@solar-icons/react/linear/alt-arrow-down'
import { CheckIcon } from '@solar-icons/react/linear/check'
import { cn } from '@/shared/lib/utils'

export interface SelectOption<Value extends string | number> {
  value: Value
  label: ReactNode
  disabled?: boolean
}

interface SelectProps<Value extends string | number> {
  id?: string
  name?: string
  value: Value
  onValueChange: (value: Value) => void
  options: readonly SelectOption<Value>[]
  disabled?: boolean
  className?: string
  'aria-label'?: string
  'aria-invalid'?: boolean
}

/**
 * Styled single-choice dropdown. Built on the Base UI select so the open list
 * is ours to style (the browser paints a native `<select>` popup), while
 * keyboard navigation, typeahead, focus management and ARIA come from the
 * primitive.
 */
export const Select = <Value extends string | number,>({
  id,
  name,
  value,
  onValueChange,
  options,
  disabled,
  className,
  'aria-label': ariaLabel,
  'aria-invalid': ariaInvalid,
}: SelectProps<Value>) => {
  return (
    <SelectPrimitive.Root
      name={name}
      value={value}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next)
      }}
      items={options}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        id={id}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        data-slot="select-trigger"
        className={cn(
          'group/select flex h-8 w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-lg border border-input-border bg-transparent px-2.5 py-1 text-left text-base text-foreground transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[popup-open]:border-ring md:text-body dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40',
          className,
        )}
      >
        <SelectPrimitive.Value className="truncate" />
        <SelectPrimitive.Icon className="shrink-0 transition-transform duration-150 group-data-[popup-open]/select:rotate-180">
          <AltArrowDownIcon size={14} aria-hidden />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner sideOffset={4} alignItemWithTrigger={false} className="z-50 outline-none">
          <SelectPrimitive.Popup
            data-slot="select-content"
            className="min-w-[var(--anchor-width)] origin-[var(--transform-origin)] rounded-lg border border-border bg-card p-1 text-card-foreground shadow-[var(--overlay-shadow)] outline-none transition-[scale,opacity] duration-100 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0"
          >
            <SelectPrimitive.List className="max-h-[var(--available-height)] overflow-y-auto">
              {options.map((option) => (
                <SelectPrimitive.Item
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled}
                  data-slot="select-item"
                  className="flex h-8 cursor-default items-center gap-2 rounded-md px-2 text-sm outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                >
                  <SelectPrimitive.ItemText className="flex-1 truncate">{option.label}</SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className="flex size-4 shrink-0 items-center justify-center text-primary">
                    <CheckIcon size={14} aria-hidden />
                  </SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.List>
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}
