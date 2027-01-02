import React, { useState } from 'react'
import { ChevronLeft, ChevronRight, ThumbsUp } from 'lucide-react'
import { OMAPI_CONTENT, type OmapiContent } from '#shared/custom/omapi-screen-content'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import { RailPageBody } from '@/components/rail-page/RailPage'
import { Button } from '@/components/ui/button'
import { PageBackButton } from '@/components/ui/page-back-button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  LIST_TABLE_HEADER_CLASS,
  LIST_TABLE_ROW_DIVIDER_CLASS
} from '@/lib/list-interaction/list-table-layout'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { appStoreActions } from '@/store/actions'
import { OmapiEmpty, OmapiReadBody } from '../OmapiReadState'
import { OmapiHeader, OmapiLink, OmapiScroll } from '../omapi-layout'
import { omapiScreenLabel } from '../omapi-screen-presentation'
import { useOmapiContent } from '../use-omapi-content'

type Board = OmapiContent<'board'>
type Post = NonNullable<Board['post']>
type Comment = Post['comments'][number]
type ListedPost = Board['posts'][number]

// The list and a post share one reading column, so opening a post keeps its left edge.
const BOARD_COLUMN_CLASS = 'mx-auto w-full max-w-3xl'
const POST_GRID_CLASS =
  'grid grid-cols-[minmax(0,1fr)_8rem_4.5rem] gap-x-3 gap-y-1 @max-[40rem]/rail-page:grid-cols-[auto_minmax(0,1fr)]'
const PAGER_LENGTH = 5

type BoardWrite = { comment?: number; write: 'like' | { text: string } }

function CommentBox({
  label,
  button,
  onWrite
}: {
  label: string
  button: string
  onWrite: (text: string) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const [text, setText] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const submit = (): void => {
    setState('busy')
    onWrite(text.trim()).then(
      () => {
        setText('')
        setState('idle')
      },
      (error: unknown) => {
        console.warn('[omapi] saving the comment failed', error)
        setState('failed')
      }
    )
  }
  return (
    <div className="flex flex-col items-end gap-2">
      <Textarea
        aria-label={label}
        placeholder={label}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="flex items-center gap-3">
        {state === 'failed' ? (
          <span role="alert" className="text-xs text-destructive">
            {t('custom.omapi.commentFailed', "Couldn't save the comment.")}
          </span>
        ) : null}
        <Button size="sm" disabled={!text.trim() || state === 'busy'} onClick={submit}>
          {button}
        </Button>
      </div>
    </div>
  )
}

function LikeButton({
  likes,
  liked,
  onLike
}: {
  likes: number
  liked: boolean
  onLike: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <Button
      variant={liked ? 'ghost' : 'ghost-muted'}
      size="xs"
      aria-pressed={liked}
      onClick={onLike}
    >
      <ThumbsUp className={cn(liked && 'fill-current')} />
      {t('custom.omapi.like', 'Like')}
      {likes ? ` ${likes}` : ''}
    </Button>
  )
}

function Byline({ author, date }: { author: string; date: string }): React.JSX.Element {
  return (
    <div className="flex items-baseline gap-2 text-xs text-muted-foreground">
      <span className="font-medium text-foreground">{author}</span>
      <time dateTime={date} className="tabular-nums">
        {date}
      </time>
    </div>
  )
}

function CommentThread({
  comment,
  all,
  onWrite
}: {
  comment: Comment
  all: readonly Comment[]
  onWrite: (change: BoardWrite) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const [replying, setReplying] = useState(false)
  const reply = t('custom.omapi.reply', 'Reply')
  return (
    <li
      className={cn(
        'flex flex-col gap-1.5',
        comment.parent === null ? 'border-b border-border/50 py-4' : 'pt-4'
      )}
    >
      <Byline author={comment.author} date={comment.date} />
      <CommentMarkdown content={comment.body} className="text-sm leading-relaxed" />
      <div className="-ml-1.5 flex gap-1">
        <LikeButton
          likes={comment.likes}
          liked={comment.liked}
          onLike={() => void onWrite({ comment: comment.id, write: 'like' })}
        />
        <Button
          variant="ghost-muted"
          size="xs"
          aria-expanded={replying}
          onClick={() => setReplying(!replying)}
        >
          {reply}
        </Button>
      </div>
      {replying ? (
        <CommentBox
          label={reply}
          button={reply}
          onWrite={async (text) => {
            await onWrite({ comment: comment.id, write: { text } })
            setReplying(false)
          }}
        />
      ) : null}
      <CommentList parent={comment.id} all={all} onWrite={onWrite} />
    </li>
  )
}

function CommentList({
  parent,
  all,
  onWrite
}: {
  parent: number | null
  all: readonly Comment[]
  onWrite: (change: BoardWrite) => Promise<void>
}): React.JSX.Element | null {
  const listed = all.filter((comment) => comment.parent === parent)
  return listed.length ? (
    <ul className={cn(parent !== null && 'border-l border-border pl-5')}>
      {listed.map((comment) => (
        <CommentThread key={comment.id} comment={comment} all={all} onWrite={onWrite} />
      ))}
    </ul>
  ) : null
}

export function PostView({
  post,
  onWrite
}: {
  post: Post
  onWrite: (change: BoardWrite) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <OmapiScroll className={BOARD_COLUMN_CLASS}>
      <article className="flex flex-col gap-4">
        <header className="flex flex-col gap-2 border-b border-border pb-3">
          <h2 className="text-xl font-semibold break-keep wrap-anywhere">{post.title}</h2>
          <Byline author={post.author} date={post.date} />
        </header>
        <CommentMarkdown
          variant="document"
          content={post.body}
          className="text-sm leading-relaxed"
        />
        <div className="-ml-1.5">
          <LikeButton
            likes={post.likes}
            liked={post.liked}
            onLike={() => void onWrite({ write: 'like' })}
          />
        </div>
      </article>
      <section className="flex flex-col">
        <h3 className="border-b border-border pb-2 text-sm font-semibold">
          {t('custom.omapi.comments', 'Comments')} {post.comments.length || ''}
        </h3>
        <CommentList parent={null} all={post.comments} onWrite={onWrite} />
        <div className="pt-4">
          <CommentBox
            label={t('custom.omapi.comment', 'Comment')}
            button={t('custom.omapi.addComment', 'Add comment')}
            onWrite={(text) => onWrite({ write: { text } })}
          />
        </div>
      </section>
    </OmapiScroll>
  )
}

function PostRow({
  post,
  thisYear,
  onOpen
}: {
  post: ListedPost
  thisYear: string
  onOpen: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      role="row"
      className={cn(
        LIST_TABLE_ROW_DIVIDER_CLASS,
        POST_GRID_CLASS,
        'relative items-baseline px-(--rail-page-gutter) py-2.5 text-xs text-muted-foreground transition-colors hover:bg-accent dark:hover:bg-accent/50'
      )}
    >
      <div role="cell" className="min-w-0 text-sm @max-[40rem]/rail-page:col-span-2">
        <OmapiLink
          className="break-keep wrap-anywhere after:absolute after:inset-0"
          onClick={onOpen}
        >
          <span>
            {post.title}
            {post.comments ? (
              <span className="ml-1.5 inline-block text-xs font-normal text-muted-foreground tabular-nums">
                <span className="sr-only">{t('custom.omapi.comments', 'Comments')} </span>
                {`[${post.comments}]`}
              </span>
            ) : null}
          </span>
        </OmapiLink>
      </div>
      <div role="cell" className="min-w-0 break-keep wrap-anywhere">
        {post.author}
      </div>
      <div role="cell" className="text-right tabular-nums @max-[40rem]/rail-page:text-left">
        <time dateTime={post.date}>
          {post.date.startsWith(`${thisYear}-`) ? post.date.slice(5) : post.date}
        </time>
      </div>
    </div>
  )
}

function BoardPager({
  page,
  more,
  onPage
}: {
  page: number
  more: boolean
  onPage: (page: number) => void
}): React.JSX.Element {
  const t = useTranslate()
  // The host says only whether another page follows, so the numbers end there.
  const last = more ? page + 1 : page
  const first = Math.max(1, last - PAGER_LENGTH + 1)
  const pages = Array.from({ length: last - first + 1 }, (_, index) => first + index)
  return (
    <nav
      aria-label={omapiScreenLabel(t, 'board')}
      className="flex flex-wrap items-center justify-center gap-1"
    >
      <Button variant="ghost" size="sm" disabled={page === 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft />
        {t('custom.omapi.newer', 'Newer')}
      </Button>
      {(first > 1 ? [1, ...pages.slice(1)] : pages).map((shown, index) => (
        <React.Fragment key={shown}>
          {index === 1 && first > 1 ? (
            <span aria-hidden className="text-sm text-muted-foreground">
              …
            </span>
          ) : null}
          <Button
            variant={shown === page ? 'quiet-fill' : 'ghost-muted'}
            size="icon-sm"
            aria-current={shown === page ? 'page' : undefined}
            onClick={() => onPage(shown)}
          >
            {shown}
          </Button>
        </React.Fragment>
      ))}
      <Button variant="ghost" size="sm" disabled={!more} onClick={() => onPage(page + 1)}>
        {t('custom.omapi.older', 'Older')}
        <ChevronRight />
      </Button>
    </nav>
  )
}

export function PostList({
  posts,
  page,
  more,
  thisYear,
  onOpen,
  onPage
}: {
  posts: readonly ListedPost[]
  page: number
  more: boolean
  /** Four digits; this year's days leave it out. */
  thisYear: string
  onOpen: (id: number) => void
  onPage: (page: number) => void
}): React.JSX.Element {
  const t = useTranslate()
  if (!posts.length) {
    return <OmapiEmpty>{t('custom.omapi.noPosts', 'No posts')}</OmapiEmpty>
  }
  return (
    <OmapiScroll className={cn(BOARD_COLUMN_CLASS, 'gap-4 px-0')}>
      <div role="table" aria-label={omapiScreenLabel(t, 'board')}>
        <div
          role="row"
          className={cn(LIST_TABLE_HEADER_CLASS, POST_GRID_CLASS, '@max-[40rem]/rail-page:hidden')}
        >
          <span role="columnheader">{t('custom.omapi.post', 'Post')}</span>
          <span role="columnheader">{t('custom.omapi.author', 'Author')}</span>
          <span role="columnheader" className="text-right">
            {t('custom.omapi.date', 'Date')}
          </span>
        </div>
        {posts.map((post) => (
          <PostRow key={post.id} post={post} thisYear={thisYear} onOpen={() => onOpen(post.id)} />
        ))}
      </div>
      {page > 1 || more ? <BoardPager page={page} more={more} onPage={onPage} /> : null}
    </OmapiScroll>
  )
}

export function BoardScreen({
  target,
  page = 1,
  item
}: {
  target: RuntimeClientTarget
  page?: number
  item?: string
}): React.JSX.Element {
  const t = useTranslate()
  const read = useOmapiContent(target, OMAPI_CONTENT.board, { screen: 'board', page, item })
  const label = omapiScreenLabel(t, 'board')
  const live = read.content?.live
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <OmapiHeader
        title={
          item && !live ? (
            <span className="flex items-center gap-2.5">
              <PageBackButton
                label={t('custom.omapi.backToBoard', 'Back to the board')}
                onBack={() => appStoreActions.openOmapiPage({ screen: 'board', page })}
              />
              {label}
            </span>
          ) : (
            label
          )
        }
      />
      <RailPageBody>
        <OmapiReadBody read={read}>
          {(board) =>
            board.live ? (
              <div
                role="status"
                className="flex flex-1 items-center justify-center text-sm text-muted-foreground"
              >
                {t('custom.omapi.debating', 'Discussion in progress')}
              </div>
            ) : board.post && String(board.post.id) === item ? (
              <PostView
                key={board.post.id}
                post={board.post}
                onWrite={async (change) => {
                  await callRuntimeRpc(target, 'custom.omapi.board.write', {
                    post: Number(item),
                    ...change
                  })
                  read.reload()
                }}
              />
            ) : item ? null : (
              <PostList
                key={page}
                posts={board.posts}
                page={page}
                more={board.more}
                thisYear={String(new Date().getFullYear())}
                onOpen={(id) =>
                  appStoreActions.openOmapiPage({ screen: 'board', page, item: String(id) })
                }
                onPage={(next) => appStoreActions.openOmapiPage({ screen: 'board', page: next })}
              />
            )
          }
        </OmapiReadBody>
      </RailPageBody>
    </div>
  )
}
