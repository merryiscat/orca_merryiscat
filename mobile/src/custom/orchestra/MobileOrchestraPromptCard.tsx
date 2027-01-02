import type { ComponentProps } from 'react'
import { MobileNativeChatPromptCard } from '../../session/native-chat/input/prompts/MobileNativeChatPromptCard'
import { MobileOrchestraAskCard } from './MobileOrchestraAskCard'

/** The chat's own prompt card, with the orchestra's question above it while no prompt is open. */
export function MobileOrchestraPromptCard({
  promptKey,
  ...card
}: ComponentProps<typeof MobileNativeChatPromptCard> & {
  promptKey?: string | null
}): React.JSX.Element {
  const promptShown =
    !card.collapsedPrompt && (card.ask ?? card.permission ?? card.question) != null
  return (
    <>
      {promptShown ? null : <MobileOrchestraAskCard />}
      <MobileNativeChatPromptCard key={promptKey ?? undefined} {...card} />
    </>
  )
}
