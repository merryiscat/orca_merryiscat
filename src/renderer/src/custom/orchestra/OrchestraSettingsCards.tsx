import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  SettingsRow,
  SettingsSwitchRow
} from '@/components/settings/form-controls/SettingsFormControls'
import { SettingsGroup } from '@/components/settings/section-layout/SettingsGroup'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { SettingsHostScope } from '@/runtime/hosts/selection/settings-host-scope'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { OrchestraSettingsWriteResult } from '../../../../shared/custom/custom-rpc-results'
import {
  ASK_KINDS,
  TASK_TIERS,
  WORKER_MODELS,
  type AskKind,
  type OrchestraSettings,
  type OrchestraSettingsRead,
  type TaskTier,
  type WorkerModel
} from '../../../../shared/custom/orchestra-settings'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useCustomFeature } from '../mount/custom-host-features'

// Product names, the same in every language.
const MODEL_NAMES: Record<WorkerModel, string> = {
  sonnet: 'Sonnet',
  opus: 'Opus',
  fable: 'Fable',
  'gpt-6.3-astra': 'Astra'
}

function askLabel(t: Translate, kind: AskKind): string {
  switch (kind) {
    case 'delete':
      return t('custom.orchestra.ask.delete', 'Deleting')
    case 'deploy':
      return t('custom.orchestra.ask.deploy', 'Deploying')
    case 'payment':
      return t('custom.orchestra.ask.payment', 'Payments')
    case 'secret':
      return t('custom.orchestra.ask.secret', 'Secrets')
  }
}

function tierLabel(t: Translate, tier: TaskTier): string {
  switch (tier) {
    case 'easy':
      return t('custom.orchestra.tier.easy', 'Simple tasks')
    case 'normal':
      return t('custom.orchestra.tier.normal', 'Normal tasks')
    case 'hard':
      return t('custom.orchestra.tier.hard', 'Hard tasks')
  }
}

type Change = {
  ask?: Partial<OrchestraSettings['ask']>
  models?: Partial<OrchestraSettings['models']>
}

function Cards({ target }: { target: RuntimeClientTarget }): React.JSX.Element | null {
  const t = useTranslate()
  const [settings, setSettings] = useState<OrchestraSettingsRead | null>(null)
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    let live = true
    callRuntimeRpc(target, 'custom.settings.read', undefined).then(
      (read) => live && setSettings(read),
      () => live && setFailed(true)
    )
    return () => {
      live = false
    }
  }, [target])
  const save = useCallback(
    async (change: Change): Promise<void> => {
      if (!settings) {
        return
      }
      setSaving(true)
      const failure = t('custom.orchestra.settingsFailed', "Couldn't save the setting")
      const write = (revision: string): Promise<OrchestraSettingsWriteResult> =>
        callRuntimeRpc(target, 'custom.settings.write', { revision, ...change })
      try {
        const first = await write(settings.revision)
        // One switch changes one value, so it is still wanted over newer other values.
        const result = first.saved ? first : await write(first.settings.revision)
        setSettings(result.settings)
        if (!result.saved) {
          toast.error(failure)
        }
      } catch (error) {
        toast.error(failure, { description: error instanceof Error ? error.message : undefined })
      }
      setSaving(false)
    },
    [settings, t, target]
  )
  if (failed) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('custom.orchestra.settingsReadFailed', "Couldn't read the orchestra settings")}
      </p>
    )
  }
  if (!settings) {
    return null
  }
  return (
    <>
      <SettingsGroup title={t('custom.orchestra.askTitle', 'Ask me about')}>
        {ASK_KINDS.map((kind) => (
          <SettingsSwitchRow
            key={kind}
            label={askLabel(t, kind)}
            checked={settings.ask[kind]}
            disabled={saving}
            onChange={(checked) => void save({ ask: { [kind]: checked } })}
          />
        ))}
      </SettingsGroup>
      <SettingsGroup title={t('custom.orchestra.modelsTitle', 'Models')}>
        {TASK_TIERS.map((tier) => (
          <SettingsRow
            key={tier}
            label={tierLabel(t, tier)}
            labelId={`orchestra-model-${tier}`}
            control={
              <Select
                value={settings.models[tier]}
                disabled={saving}
                onValueChange={(value) => {
                  const model = WORKER_MODELS.find((name) => name === value)
                  if (model) {
                    void save({ models: { [tier]: model } })
                  }
                }}
              >
                <SelectTrigger size="sm" aria-labelledby={`orchestra-model-${tier}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {WORKER_MODELS.map((model) => (
                    <SelectItem key={model} value={model}>
                      {MODEL_NAMES[model]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            }
          />
        ))}
      </SettingsGroup>
    </>
  )
}

/** What the orchestra asks a person and which models it uses, kept by the host it runs on. */
export function OrchestraSettingsCards({
  hostScope: { target, available }
}: {
  hostScope: SettingsHostScope
}): React.JSX.Element | null {
  const supported = useCustomFeature(target, 'orchestra')
  const key = target.kind === 'environment' ? target.environmentId : ''
  return available && supported ? <Cards key={key} target={target} /> : null
}
