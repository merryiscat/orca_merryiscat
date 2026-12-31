import React from 'react'
import { TruncatedSidebarLabel } from '@/components/ui/truncated-sidebar-label'
import type { WorktreeCardController } from '@/components/sidebar/workspace-card/controller/use-worktree-card-controller'
import { WorktreeCardProjectNameBadge } from '@/components/sidebar/workspace-card/identity/worktree-card-header-items'
import { useWorktreeCardRolledUpUnread } from '@/components/sidebar/workspace-card/surface/worktree-card-title-status'
import { CARD_IDENTITY_PARTS } from '@/components/sidebar/workspace-card/template/card-identity-parts'
import { cardElement } from '@/components/sidebar/workspace-card/template/card-template-compiler'
import { cn } from '@/lib/class-names'
import type { Repo } from '#shared/repository/repo-types'
import './sleeping-card.css'

type Card = WorktreeCardController

/** The project's name in the title's place and type. */
function ProjectTitle({
  card,
  repo,
  hasHoverDetails,
  tooltipSide
}: {
  card: Card
  repo: Repo
  hasHoverDetails: boolean
  tooltipSide: 'top' | 'right'
}): React.JSX.Element {
  const rolledUpUnread = useWorktreeCardRolledUpUnread()
  const unread = card.showUnreadEmphasis || rolledUpUnread
  const quiet = !card.newCardStyleV2 && !unread && !card.isActiveSurface
  const type = cn(
    'text-[13px] leading-5',
    unread ? 'font-semibold' : 'font-normal',
    quiet ? 'text-foreground/80' : 'text-foreground'
  )
  // With the project mark turned off, the name is the card's only way into the project's popover.
  if (card.settings?.worktreeCardProjectBadge === false) {
    return (
      <WorktreeCardProjectNameBadge
        repo={repo}
        card={card}
        hasHoverDetails={hasHoverDetails}
        className={cn(type, 'h-5')}
      />
    )
  }
  return (
    <TruncatedSidebarLabel
      text={repo.displayName}
      tooltipSide={tooltipSide}
      tooltipSideOffset={tooltipSide === 'top' ? 4 : 8}
      className={type}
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
  /** Orca's title, or the project's name where the card shows one. */
  Title: cardElement<Card>(
    [...CARD_IDENTITY_PARTS.Title.props, 'project', 'hasHoverDetails'],
    (props, children, card) =>
      props.project === true && card.repo ? (
        <ProjectTitle
          card={card}
          repo={card.repo}
          hasHoverDetails={props.hasHoverDetails === true}
          tooltipSide={props.tooltip === 'top' ? 'top' : 'right'}
        />
      ) : (
        CARD_IDENTITY_PARTS.Title.render(props, children, card)
      )
  ),
  WorkspaceName: cardElement<Card>(['hasHoverDetails'], (props, _children, card) =>
    workspaceName(props.hasHoverDetails === true, card)
  )
}
