import { useContext, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import type { OrchestraAsk } from '../../../../src/shared/custom/orchestra-chats'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { MobileNativeChatPromptCardSlot } from '../../session/native-chat/input/prompts/MobileNativeChatPromptCardSlot'
import { pressedStyle, radii, spacing, type } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { MobileOrchestraChatContext } from './mobile-orchestra-chat-context'
import type { MobileOrchestraChat } from './use-mobile-orchestra-chat'

function AskCard({
  ask,
  answer
}: {
  ask: OrchestraAsk
  answer: MobileOrchestraChat['answer']
}): React.JSX.Element {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const send = async (text: string): Promise<void> => {
    setSending(true)
    setNotice(null)
    try {
      const result = await answer(ask.id, text)
      if (!result.delivered) {
        setNotice(
          [t('custom.orchestra.alreadyAnswered', 'Already answered'), result.answer]
            .filter(Boolean)
            .join(': ')
        )
      }
    } catch {
      setNotice(t('custom.orchestra.answerFailed', "Couldn't send the answer"))
      setSending(false)
    }
  }
  return (
    <View style={styles.card} testID="orchestra-ask">
      <ScrollView style={styles.scroll} contentContainerStyle={styles.words} nestedScrollEnabled>
        <Text style={styles.question}>{ask.question}</Text>
        {ask.why ? <Text style={styles.why}>{ask.why}</Text> : null}
        <View style={styles.answers}>
          {ask.answers.map((text, index) => (
            <Pressable
              key={text}
              accessibilityRole="button"
              accessibilityState={{ disabled: sending }}
              disabled={sending}
              onPress={() => void send(text)}
              style={({ pressed }) => [
                styles.answer,
                index === 0 && styles.recommended,
                (pressed || sending) && pressedStyle
              ]}
            >
              <Text style={[styles.answerText, index === 0 && styles.recommendedText]}>{text}</Text>
            </Pressable>
          ))}
        </View>
        {notice ? (
          <Text accessibilityRole="alert" style={styles.why}>
            {notice}
          </Text>
        ) : null}
      </ScrollView>
    </View>
  )
}

/** The oldest open question of this chat; the next one follows once it is answered. */
export function MobileOrchestraAskCard(): React.JSX.Element | null {
  const chat = useContext(MobileOrchestraChatContext)
  const ask = chat?.asks[0]
  return chat && ask ? (
    <MobileNativeChatPromptCardSlot>
      <AskCard key={ask.id} ask={ask} answer={chat.answer} />
    </MobileNativeChatPromptCardSlot>
  ) : null
}

const stylesSheet = themedStyleSheet((colors) => ({
  card: {
    flexShrink: 1,
    minHeight: 0,
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
    borderRadius: radii.surface,
    borderWidth: 1,
    borderColor: colors.answerCardBorder,
    backgroundColor: colors.answerCardSurface
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  words: { padding: spacing.md, gap: spacing.sm },
  question: { ...type.rowTitle, color: colors.textPrimary },
  why: { ...type.body, color: colors.answerCardTextSecondary },
  answers: { gap: spacing.sm },
  answer: {
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: radii.control,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.answerCardRow
  },
  recommended: { backgroundColor: colors.surfaceBright },
  answerText: { ...type.body, color: colors.textPrimary, textAlign: 'center' },
  recommendedText: { color: colors.bgBase, fontWeight: '600' }
}))
