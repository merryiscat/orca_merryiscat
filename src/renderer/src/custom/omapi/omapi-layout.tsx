import React, { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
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
      <CollapsibleTrigger variant="row" className="justify-start gap-2">
        <Chevron className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate">{title}</span>
        {note ? <span className="text-xs font-normal text-muted-foreground">{note}</span> : null}
      </CollapsibleTrigger>
      <CollapsibleContent className="py-2 pl-6">{children}</CollapsibleContent>
    </Collapsible>
  )
}

export type OmapiTableRow = { key: string | number; cells: readonly React.ReactNode[] }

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
          {heads.map((head, index) => (
            <span role="columnheader" key={head || index}>
              {head}
            </span>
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
          {row.cells.map((cell, index) => (
            <div role="cell" key={index} className="min-w-0 break-words">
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
      {lines.map((line, index) => (
        <li key={index} className="break-words">
          {line}
        </li>
      ))}
    </ul>
  )
}

export function OmapiSideNav({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <nav
      aria-label={label}
      className="scrollbar-sleek flex w-52 shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border p-2 @max-[40rem]/rail-page:hidden"
    >
      {children}
    </nav>
  )
}

export function OmapiNavLabel({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-center justify-between px-2 pt-3 pb-1 text-xs font-medium text-muted-foreground">
      {children}
    </div>
  )
}

export function OmapiNavItem({
  current = false,
  onClick,
  children
}: {
  current?: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Button
      variant={current ? 'quiet-fill' : 'ghost'}
      size="sm"
      aria-current={current ? 'page' : undefined}
      className="h-auto min-h-7 w-full justify-start py-1 text-left font-normal whitespace-normal"
      onClick={onClick}
    >
      {children}
    </Button>
  )
}
