import { useEffect } from 'react'
import { useOrchestraHostIds } from '../mount/custom-host-features'
import { createOrchestraAnnouncer } from './orchestra-attention'
import { followOrchestraChats } from './orchestra-chats-feed'

function FollowedHost({ environmentId }: { environmentId: string }): null {
  useEffect(
    () => followOrchestraChats(environmentId, createOrchestraAnnouncer(environmentId)),
    [environmentId]
  )
  return null
}

/** Always mounted: chats draw what it reads, and questions reach a person who is elsewhere. */
export function OrchestraNotifier(): React.JSX.Element {
  return (
    <>
      {useOrchestraHostIds().map((id) => (
        <FollowedHost key={id} environmentId={id} />
      ))}
    </>
  )
}
