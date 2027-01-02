import React, { useMemo } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { OmapiCard } from './omapi-layout'
import type { ProjectColor, ProjectColors } from './project-color'
import type { OmapiContent } from '#shared/custom/omapi-screen-content'

type CalendarEvent = OmapiContent<'dashboard'>['events'][number]
const SHOWN_PER_DAY = 3

const isoDay = (date: Date): string => date.toISOString().slice(0, 10)

function monthDays(month: string): string[] {
  const first = new Date(`${month}-01T00:00:00Z`)
  const day = new Date(first)
  day.setUTCDate(1 - first.getUTCDay())
  const days: string[] = []
  do {
    for (let i = 0; i < 7; i++) {
      days.push(isoDay(day))
      day.setUTCDate(day.getUTCDate() + 1)
    }
  } while (day.getUTCMonth() === first.getUTCMonth())
  return days
}

function shiftMonth(month: string, by: number): string {
  const date = new Date(`${month}-01T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + by)
  return isoDay(date).slice(0, 7)
}

const dateIn = (day: string, options: Intl.DateTimeFormatOptions): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(document.documentElement.lang || undefined, {
    ...options,
    timeZone: 'UTC'
  })

function EventButton({
  event,
  withProject,
  color,
  onOpen
}: {
  event: CalendarEvent
  withProject: boolean
  color?: ProjectColor
  onOpen?: (event: CalendarEvent) => void
}): React.JSX.Element {
  const text = withProject && event.name ? `${event.name} · ${event.title}` : event.title
  return (
    <OmapiCard
      title={text}
      className={cn(
        'truncate rounded-md px-1.5 py-0.5',
        event.planned ? 'border border-dashed border-border' : (color?.fill ?? 'bg-secondary'),
        color && ['border-l-3 [border-left-style:solid]', color.edge]
      )}
      onClick={onOpen ? () => onOpen(event) : undefined}
    >
      {text}
    </OmapiCard>
  )
}

export function OmapiCalendar({
  month,
  today,
  events,
  withProject,
  colors,
  onMonth,
  onOpen
}: {
  month: string
  today: string
  events: readonly CalendarEvent[]
  withProject: boolean
  colors?: ProjectColors
  onMonth: (month: string) => void
  onOpen?: (event: CalendarEvent) => void
}): React.JSX.Element {
  const t = useTranslate()
  const days = useMemo(() => monthDays(month), [month])
  const byDay = useMemo(() => Map.groupBy(events, (event) => event.date), [events])
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">
          {dateIn(`${month}-01`, { year: 'numeric', month: 'long' })}
        </h2>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('custom.omapi.previousMonth', 'Previous month')}
            onClick={() => onMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="xs" onClick={() => onMonth(today.slice(0, 7))}>
            {t('custom.omapi.today', 'Today')}
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('custom.omapi.nextMonth', 'Next month')}
            onClick={() => onMonth(shiftMonth(month, 1))}
          >
            <ChevronRight />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-7 overflow-hidden rounded-md border border-border text-xs">
        {days.slice(0, 7).map((day) => (
          <div key={day} className="border-b border-border px-2 py-1.5 text-muted-foreground">
            {dateIn(day, { weekday: 'short' })}
          </div>
        ))}
        {days.map((day, index) => {
          const listed = byDay.get(day) ?? []
          return (
            <div
              key={day}
              className={cn(
                'flex min-h-14 min-w-0 flex-col gap-0.5 border-border p-1',
                index % 7 !== 6 && 'border-r',
                index < days.length - 7 && 'border-b'
              )}
            >
              <span
                aria-current={day === today ? 'date' : undefined}
                className={cn(
                  'flex size-5 items-center justify-center rounded-full',
                  !day.startsWith(month) && 'text-muted-foreground/60',
                  day === today && 'bg-primary font-medium text-primary-foreground'
                )}
              >
                {Number(day.slice(8))}
              </span>
              {listed.slice(0, SHOWN_PER_DAY).map((event, at) => (
                <EventButton
                  key={at}
                  event={event}
                  withProject={withProject}
                  color={colors?.get(event.project)}
                  onOpen={onOpen}
                />
              ))}
              {listed.length > SHOWN_PER_DAY ? (
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" size="xs-compact" className="justify-start">
                      {t('custom.omapi.moreEvents', '{{total}} more', {
                        total: listed.length - SHOWN_PER_DAY
                      })}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-72">
                    <div className="scrollbar-sleek flex max-h-72 flex-col gap-1 overflow-y-auto text-xs">
                      <div className="px-1 pb-1 text-xs font-medium">
                        {dateIn(day, { month: 'long', day: 'numeric' })}
                      </div>
                      {listed.map((event, at) => (
                        <EventButton
                          key={at}
                          event={event}
                          withProject={withProject}
                          color={colors?.get(event.project)}
                          onOpen={onOpen}
                        />
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
              ) : null}
            </div>
          )
        })}
      </div>
    </section>
  )
}
