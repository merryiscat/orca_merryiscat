import { createContext } from 'react'
import type { MobileOrchestraChat } from './use-mobile-orchestra-chat'

export const MobileOrchestraChatContext = createContext<MobileOrchestraChat | null>(null)
