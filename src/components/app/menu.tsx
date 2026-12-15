import type { ReactNode } from 'react'
import { Menu as MenuPrimitive } from '@base-ui/react/menu'
import { cn } from '@/lib/utils'

export const Menu = MenuPrimitive.Root
export const MenuTrigger = MenuPrimitive.Trigger

export function MenuContent({
  children,
  align = 'end',
  side = 'bottom',
  className,
}: {
  children: ReactNode
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'bottom' | 'left' | 'right'
  className?: string
}) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner side={side} align={align} sideOffset={6} className="z-[60] outline-none">
        <MenuPrimitive.Popup
          className={cn(
            'min-w-[15rem] max-w-[calc(100vw-1.5rem)] origin-[var(--transform-origin)] rounded-xl border border-line bg-paper-solid p-1.5 text-sm text-ink shadow-[0_12px_40px_-12px_rgba(15,17,30,0.35)] outline-none',
            'transition-[opacity,transform] duration-150 ease-snappy data-[starting-style]:scale-[0.97] data-[starting-style]:opacity-0 data-[ending-style]:scale-[0.97] data-[ending-style]:opacity-0',
            className,
          )}
        >
          {children}
        </MenuPrimitive.Popup>
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  )
}

export function MenuItem({
  children,
  onClick,
  icon,
  hint,
  description,
  disabled,
  closeOnClick = true,
}: {
  children: ReactNode
  onClick?: () => void
  icon?: ReactNode
  hint?: ReactNode
  description?: ReactNode
  disabled?: boolean
  closeOnClick?: boolean
}) {
  return (
    <MenuPrimitive.Item
      disabled={disabled}
      closeOnClick={closeOnClick}
      onClick={onClick}
      className="flex cursor-default select-none items-center gap-2.5 rounded-lg px-2.5 py-2 outline-none data-[disabled]:opacity-45 data-[highlighted]:bg-paper-solid-inset"
    >
      {icon ? (
        <span className="grid h-5 w-5 shrink-0 place-items-center text-ink-soft [&_svg]:h-4 [&_svg]:w-4">
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{children}</span>
        {description ? (
          <span className="block truncate text-[0.72rem] text-ink-soft">{description}</span>
        ) : null}
      </span>
      {hint ? <span className="shrink-0 text-[0.7rem] text-ink-soft">{hint}</span> : null}
    </MenuPrimitive.Item>
  )
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return (
    <div className="px-2.5 pb-1 pt-2 font-mono text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-ink-soft">
      {children}
    </div>
  )
}

export function MenuSeparator() {
  return <MenuPrimitive.Separator className="mx-1 my-1.5 h-px bg-line" />
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded border border-line bg-paper px-1 font-mono text-[0.62rem] font-semibold text-ink-soft',
        className,
      )}
    >
      {children}
    </kbd>
  )
}
