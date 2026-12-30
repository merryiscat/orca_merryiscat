import React, { useState } from 'react'
import {
  OMAPI_JOBS,
  OMAPI_WEEKDAYS,
  type OmapiJob,
  type OmapiJobTime
} from '#shared/custom/omapi-schedule'
import { SettingsRow } from '@/components/settings/form-controls/SettingsFormControls'
import { SettingsGroup } from '@/components/settings/section-layout/SettingsGroup'
import { Input } from '@/components/ui/input'
import { OmapiSelect } from '@/custom/omapi/OmapiSelect'
import { getIntlLocale } from '@/i18n/i18n'
import { useTranslate, type Translate } from '@/i18n/use-translate'

type Jobs = Record<OmapiJob, OmapiJobTime>
type Day = OmapiJobTime['day']

const TALK_MINUTES = [10, 30, 60]
const DAYS: readonly Day[] = ['off', 'daily', ...OMAPI_WEEKDAYS]
const A_MONDAY = 5

function jobName(t: Translate, job: OmapiJob): string {
  return {
    weekly: t('custom.omapi.jobWeekly', 'Weekly report'),
    audit: t('custom.omapi.jobAudit', 'Audit'),
    board: t('custom.omapi.jobBoard', 'Board discussion'),
    lab: t('custom.omapi.jobLab', 'Lab research'),
    next: t('custom.omapi.jobNext', 'Start the next task')
  }[job]
}

function dayName(t: Translate, day: Day): string {
  if (day === 'off') {
    return t('custom.omapi.dayOff', 'Off')
  }
  if (day === 'daily') {
    return t('custom.omapi.dayDaily', 'Every day')
  }
  return new Intl.DateTimeFormat(getIntlLocale(), { weekday: 'long' }).format(
    new Date(2026, 0, A_MONDAY + OMAPI_WEEKDAYS.indexOf(day))
  )
}

function JobTimeInput({
  label,
  time,
  onSave
}: {
  label: string
  time: string
  onSave: (time: string) => void
}): React.JSX.Element {
  const [typed, setTyped] = useState(time)
  return (
    <Input
      type="time"
      aria-label={label}
      className="h-7 w-36"
      value={typed}
      onChange={(event) => setTyped(event.target.value)}
      onBlur={() => {
        if (typed === '') {
          setTyped(time)
        } else if (typed !== time) {
          onSave(typed)
        }
      }}
    />
  )
}

export function OmapiScheduleSettings({
  jobs,
  talkMinutes,
  onSave
}: {
  jobs: Jobs
  talkMinutes: number
  onSave: (change: { schedule: Jobs } | { talkMinutes: number }) => void
}): React.JSX.Element {
  const t = useTranslate()
  const change = (job: OmapiJob, part: Partial<OmapiJobTime>): void =>
    onSave({ schedule: { ...jobs, [job]: { ...jobs[job], ...part } } })
  const talkLabel = t('custom.omapi.talkMinutes', 'Discussion length')
  return (
    <SettingsGroup title={t('custom.omapi.schedule', 'Scheduled work')}>
      {OMAPI_JOBS.map((job) => {
        const { day, time } = jobs[job]
        const name = jobName(t, job)
        return (
          <SettingsRow
            key={job}
            label={name}
            control={
              <div className="flex items-center gap-2">
                {day === 'off' ? null : (
                  <JobTimeInput
                    key={time}
                    label={t('custom.omapi.jobTime', '{{name}} time', { name })}
                    time={time}
                    onSave={(next) => change(job, { time: next })}
                  />
                )}
                <OmapiSelect
                  label={t('custom.omapi.jobDay', '{{name}} day', { name })}
                  value={day}
                  options={DAYS.map((value) => ({ value, label: dayName(t, value) }))}
                  onChange={(value) => {
                    const next = DAYS.find((one) => one === value)
                    if (next) {
                      change(job, { day: next })
                    }
                  }}
                />
              </div>
            }
          />
        )
      })}
      <SettingsRow
        label={talkLabel}
        control={
          <OmapiSelect
            label={talkLabel}
            value={String(talkMinutes)}
            options={[...new Set([...TALK_MINUTES, talkMinutes])]
              .toSorted((a, b) => a - b)
              .map((minutes) => ({
                value: String(minutes),
                label: t('custom.omapi.minutes', '{{total}} min', { total: minutes })
              }))}
            onChange={(minutes) => onSave({ talkMinutes: Number(minutes) })}
          />
        }
      />
    </SettingsGroup>
  )
}
