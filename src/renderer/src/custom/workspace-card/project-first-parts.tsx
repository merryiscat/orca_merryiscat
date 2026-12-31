import React from 'react'
import { TruncatedSidebarLabel } from '@/components/ui/truncated-sidebar-label'
import type { WorktreeCardController } from '@/components/sidebar/workspace-card/controller/use-worktree-card-controller'
import { useWorktreeCardRolledUpUnread } from '@/components/sidebar/workspace-card/surface/worktree-card-title-status'
import { CARD_IDENTITY_PARTS } from '@/components/sidebar/workspace-card/template/card-identity-parts'
import { cardElement } from '@/components/sidebar/workspace-card/template/card-template-compiler'
import { cn } from '@/lib/class-names'
import './sleeping-card.css'

type Card = WorktreeCardController

/** The project's name in the title's place and type. Pressing it falls through to the card. */
function ProjectTitle({ card, name }: { card: Card; name: string }): React.JSX.Element {
  const rolledUpUnread = useWorktreeCardRolledUpUnread()
  const unread = card.showUnreadEmphasis || rolledUpUnread
  const quiet = !card.newCardStyleV2 && !unread && !card.isActiveSurface
  return (
    <TruncatedSidebarLabel
      text={name}
      tooltipSide={card.newCardStyleV2 ? 'right' : 'top'}
      tooltipSideOffset={card.newCardStyleV2 ? 8 : 4}
      className={cn(
        'text-[13px] leading-5',
        unread ? 'font-semibold' : 'font-normal',
        quiet ? 'text-foreground/80' : 'text-foreground'
      )}
    />
  )
}

/** The workspace's name, still renamed in place, with the marks that describe the workspace. */
function workspaceName(hasHoverDetails: boolean, card: Card): React.ReactNode {
  const { worktree, isFolder, titleRenaming } = card
  const { Title, RenameError, PrimaryBadge, SparseBadge, DetachedHead } = CARD_IDENTITY_PARTS
  const marks = { hasHoverDetails: hasHoverDetails && !titleRenaming }
  return (
    <span
      className={cn(
        'flex min-w-0 items-center gap-1',
        titleRenaming
          ? 'flex-1'
          : 'max-w-full has-[~[data-worktree-card-branch-slot]]:max-w-[min(100%,55cqi)]'
      )}
    >
      {Title.render(
        {
          meta: true,
          dimWhenRead: !card.newCardStyleV2,
          tooltip: hasHoverDetails ? 'top' : 'right'
        },
        [],
        card
      )}
      {titleRenaming ? null : RenameError.render({}, [], card)}
      {worktree.isMainWorktree && !isFolder ? PrimaryBadge.render(marks, [], card) : null}
      {worktree.isSparse ? SparseBadge.render(marks, [], card) : null}
      {isFolder ? null : DetachedHead.render(marks, [], card)}
    </span>
  )
}

export const PROJECT_FIRST_PARTS = {
  ProjectTitle: cardElement<Card>([], (_props, _children, card) =>
    card.repo ? <ProjectTitle card={card} name={card.repo.displayName} /> : null
  ),
  WorkspaceName: cardElement<Card>(['hasHoverDetails'], (props, _children, card) =>
    workspaceName(props.hasHoverDetails === true, card)
  )
}
