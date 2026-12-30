import { createContext } from 'react'
import type { OrchestraChat } from '../../../../shared/custom/orchestra-chats'

/** What the chat being drawn conducts; null in every other chat. */
export const ConductorChatContext = createContext<OrchestraChat | null>(null)
