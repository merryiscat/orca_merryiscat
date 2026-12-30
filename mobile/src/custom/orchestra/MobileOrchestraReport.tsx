import { useContext, type ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import type { OrchestraReport } from '../../../../src/shared/custom/orchestra-chats'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { openExternalLink } from '../../platform/external-links/external-link'
import { pressedStyle, radii, spacing, type } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { MobileOrchestraChatContext } from './mobile-orchestra-chat-context'

/** The language of the block `orchestra done` gives the conductor. */
const ORCHESTRA_REPORT_LANGUAGE = 'orchestra-report'

function Lines({ label, children }: { label: string; children: ReactNode }): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  return (
    <View style={styles.lines}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  )
}

function ReportCard({ report }: { report: OrchestraReport }): React.JSX.Element {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const state = report.left
    ? t('custom.orchestra.report.unfinished', 'Not finished')
    : t('custom.orchestra.report.done', 'Done')
  return (
    <View style={styles.card} testID="orchestra-report">
      <Text selectable style={styles.title}>
        {state} — {report.goal}
      </Text>
      <Text selectable style={styles.text}>
        {report.summary}
      </Text>
      {report.left ? (
        <Lines label={t('custom.orchestra.report.left', 'Left to do')}>
          <Text selectable style={styles.text}>
            {report.left}
          </Text>
        </Lines>
      ) : null}
      {report.pullRequests.length > 0 ? (
        <Lines label={t('custom.orchestra.report.pullRequests', 'Pull requests')}>
          {report.pullRequests.map(({ label, url }) => (
            <Pressable
              key={url}
              accessibilityRole="link"
              onPress={() => void openExternalLink(url)}
              style={({ pressed }) => pressed && pressedStyle}
            >
              <Text style={styles.link}>{label}</Text>
            </Pressable>
          ))}
        </Lines>
      ) : null}
      {report.decided.length > 0 ? (
        <Lines label={t('custom.orchestra.report.decided', 'Decided for you')}>
          {report.decided.map(({ question, answer }) => (
            <Text key={`${question}\n${answer}`} selectable style={styles.text}>
              <Text style={styles.asked}>{question}</Text> {answer}
            </Text>
          ))}
        </Lines>
      ) : null}
    </View>
  )
}

function ReportOrBlock({ code, block }: { code: string; block: ReactNode }): ReactNode {
  const chat = useContext(MobileOrchestraChatContext)
  const report = chat?.reports.find(({ id }) => id === code.trim())
  return report ? <ReportCard report={report} /> : block
}

/** The report the conductor's message names, or the block as written where no record matches. */
export function withMobileOrchestraReport(
  language: string | null | undefined,
  code: string,
  key: number,
  block: ReactNode
): ReactNode {
  return language === ORCHESTRA_REPORT_LANGUAGE ? (
    <ReportOrBlock key={key} code={code} block={block} />
  ) : (
    block
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  card: {
    gap: spacing.md,
    marginVertical: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.surface,
    borderWidth: 1,
    borderColor: colors.answerCardBorder,
    backgroundColor: colors.answerCardSurface
  },
  title: { ...type.rowTitle, color: colors.textPrimary },
  text: { ...type.body, color: colors.textPrimary },
  asked: { color: colors.textSecondary },
  lines: { gap: spacing.xs },
  label: { ...type.meta, color: colors.textSecondary },
  link: { ...type.body, color: colors.textPrimary, textDecorationLine: 'underline' }
}))
