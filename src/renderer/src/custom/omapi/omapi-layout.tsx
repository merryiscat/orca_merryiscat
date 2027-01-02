import React, { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { TruncatedSidebarLabel } from '@/components/ui/truncated-sidebar-label'
import { RailPageHeader } from '@/components/rail-page/RailPageHeader'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  LIST_TABLE_HEADER_CLASS,
  LIST_TABLE_ROW_DIVIDER_CLASS
} from '@/lib/list-interaction/list-table-layout'
import { appStoreActions } from '@/store/actions'

export function OmapiHeader(
  props: Omit<React.ComponentProps<typeof RailPageHeader>, 'close'>
): React.JSX.Element {
  const t = useTranslate()
  const label = t('custom.omapi.close', 'Close')
  return (
    <RailPageHeader
      {...props}
      close={{ label, tooltip: label, onClose: appStoreActions.closeOmapiPage }}
    />
  )
}

export function OmapiScroll({
  children,
  className
}: {
  children: React.ReactNode
  className?: string
}): React.JSX.Element {
  return (
    <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto">
      <div className={cn('flex flex-col gap-8 px-(--rail-page-gutter) py-5', className)}>
        {children}
      </div>
    </div>
  )
}

export function OmapiSection({
  title,
  actions,
  children
}: {
  title: string
  actions?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex min-h-7 items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  )
}

export function OmapiFold({
  title,
  note,
  children
}: {
  title: string
  note?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger variant="row">
        <span className="flex min-w-0 items-center gap-2">
          <Chevron className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate">{title}</span>
          {note ? <span className="text-xs font-normal text-muted-foreground">{note}</span> : null}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="py-2 pl-6">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  )
}

type OmapiTableRow = { key: string | number; cells: readonly React.ReactNode[] }

export function OmapiTable({
  columns,
  heads,
  rows
}: {
  /** The grid's track classes. */
  columns: string
  heads?: readonly string[]
  rows: readonly OmapiTableRow[]
}): React.JSX.Element {
  return (
    <div role="table" className="min-w-0 text-sm">
      {heads ? (
        <div role="row" className={cn(LIST_TABLE_HEADER_CLASS, 'grid gap-3 px-2', columns)}>
          {React.Children.map(heads, (head) => (
            <span role="columnheader">{head}</span>
          ))}
        </div>
      ) : null}
      {rows.map((row) => (
        <div
          role="row"
          key={row.key}
          className={cn(
            LIST_TABLE_ROW_DIVIDER_CLASS,
            'grid min-h-10 items-center gap-3 px-2 py-1.5',
            columns
          )}
        >
          {React.Children.map(row.cells, (cell) => (
            <div role="cell" className="min-w-0 break-words">
              {cell}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

export function OmapiLink({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'variant' | 'size'>): React.JSX.Element {
  return (
    <Button
      variant="link"
      size="inlineInherit"
      className={cn('max-w-full text-left whitespace-normal', className)}
      {...props}
    />
  )
}

/** A card with its own look; a button only when there is something to do. */
export function OmapiCard({
  className,
  title,
  onClick,
  children
}: {
  className: string
  title?: string
  onClick?: () => void
  children: React.ReactNode
}): React.JSX.Element {
  const look = cn('min-w-0 text-left font-normal whitespace-normal', className)
  return onClick ? (
    <Button
      variant="ghost"
      size="inlineInherit"
      title={title}
      className="w-full items-stretch"
      onClick={onClick}
    >
      <span className={cn(look, 'flex-1 hover:bg-accent')}>{children}</span>
    </Button>
  ) : (
    <div title={title} className={look}>
      {children}
    </div>
  )
}

export function ProjectLink({
  path,
  children
}: {
  path: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <OmapiLink onClick={() => appStoreActions.openOmapiPage({ screen: 'room', project: path })}>
      {children}
    </OmapiLink>
  )
}

export function BulletList({ lines }: { lines: readonly string[] }): React.JSX.Element {
  return (
    <ul className="list-disc space-y-1 pl-4 text-sm">
      {React.Children.map(lines, (line) => (
        <li className="break-words">{line}</li>
      ))}
    </ul>
  )
}

export function OmapiSideNav({
  label,
  below,
  wide = false,
  children
}: {
  label: string
  /** For titles longer than a project's name. */
  wide?: boolean
  /** Stays in view under the scrolling list. */
  below?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex shrink-0 flex-col border-r border-border @max-[40rem]/rail-page:hidden',
        wide ? 'w-64' : 'w-52'
      )}
    >
      <nav
        aria-label={label}
        className="scrollbar-sleek flex min-h-0 flex-col gap-0.5 overflow-y-auto p-2"
      >
        {children}
      </nav>
      {below}
    </div>
  )
}

/** A named run of items, ruled off from the one above it. */
export function OmapiNavGroup({
  name,
  children
}: {
  name: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section
      aria-label={name}
      className="flex flex-col gap-0.5 not-first:mt-3 not-first:border-t not-first:border-border not-first:pt-3"
    >
      <h3 className="px-3 pt-1 pb-1.5 text-xs font-semibold">{name}</h3>
      {children}
    </section>
  )
}

export function OmapiNavLabel({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-center justify-between pt-3 pr-2 pb-1 pl-3 text-xs font-semibold">
      {children}
    </div>
  )
}

export function OmapiNavItem({
  current = false,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'variant' | 'size'> & {
  current?: boolean
}): React.JSX.Element {
  return (
    <Button
      variant={current ? 'quiet-fill' : 'ghost-muted'}
      size="sm"
      aria-current={current ? 'page' : undefined}
      data-current={current || undefined}
      className={cn('h-auto min-h-7 w-full justify-start', className)}
      {...props}
    >
      <span
        className={cn(
          'flex w-full min-w-0 items-center gap-2 py-1 text-left whitespace-normal',
          current ? 'font-medium' : 'font-normal'
        )}
      >
        {typeof children === 'string' ? <TruncatedSidebarLabel text={children} /> : children}
      </span>
    </Button>
  )
}
