import React, { useState } from 'react'
import { ThumbsUp } from 'lucide-react'
import { OMAPI_CONTENT, type OmapiContent } from '../../../../../shared/custom/omapi-screen-content'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import { RailPageBody } from '@/components/rail-page/RailPage'
import { Button } from '@/components/ui/button'
import { PageBackButton } from '@/components/ui/page-back-button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { appStoreActions } from '@/store/actions'
import { OmapiEmpty, OmapiReadBody } from '../OmapiReadState'
import { OmapiHeader, OmapiLink, OmapiScroll, OmapiTable } from '../omapi-layout'
import { omapiScreenLabel } from '../omapi-screen-presentation'
import { useOmapiContent } from '../use-omapi-content'

type Board = OmapiContent<'board'>
type Post = NonNullable<Board['post']>
type Comment = Post['comments'][number]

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
      variant="ghost"
      size="xs"
      aria-pressed={liked}
      className={cn('text-muted-foreground', liked && 'text-foreground')}
      onClick={onLike}
    >
      <ThumbsUp className={cn(liked && 'fill-current')} />
      {t('custom.omapi.like', 'Like')}
      {likes ? ` ${likes}` : ''}
    </Button>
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
    <li className="flex flex-col gap-1.5 pt-4">
      <div className="flex items-baseline gap-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{comment.author}</span>
        {comment.date}
      </div>
      <CommentMarkdown content={comment.body} className="text-sm" />
      <div className="-ml-1.5 flex gap-1">
        <LikeButton
          likes={comment.likes}
          liked={comment.liked}
          onLike={() => void onWrite({ comment: comment.id, write: 'like' })}
        />
        <Button
          variant="ghost"
          size="xs"
          aria-expanded={replying}
          className="text-muted-foreground"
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

function PostView({
  post,
  onWrite
}: {
  post: Post
  onWrite: (change: BoardWrite) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <OmapiScroll className="mx-auto w-full max-w-3xl gap-4">
      <article className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold break-words">{post.title}</h2>
        <div className="flex items-baseline gap-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">{post.author}</span>
          {post.date}
        </div>
        <CommentMarkdown variant="document" content={post.body} className="text-sm" />
        <div className="-ml-1.5 flex items-center gap-3 border-b border-border pb-3">
          <LikeButton
            likes={post.likes}
            liked={post.liked}
            onLike={() => void onWrite({ write: 'like' })}
          />
          <span className="text-xs text-muted-foreground">
            {t('custom.omapi.comments', 'Comments')} {post.comments.length || ''}
          </span>
        </div>
      </article>
      <CommentList parent={null} all={post.comments} onWrite={onWrite} />
      <CommentBox
        label={t('custom.omapi.comment', 'Comment')}
        button={t('custom.omapi.addComment', 'Add comment')}
        onWrite={(text) => onWrite({ write: { text } })}
      />
    </OmapiScroll>
  )
}

function PostList({ board, page }: { board: Board; page: number }): React.JSX.Element {
  const t = useTranslate()
  const openPage = (next: number): void =>
    appStoreActions.openOmapiPage({ screen: 'board', page: next })
  if (!board.posts.length) {
    return <OmapiEmpty>{t('custom.omapi.noPosts', 'No posts')}</OmapiEmpty>
  }
  return (
    <OmapiScroll className="gap-4">
      <OmapiTable
        columns="grid-cols-[minmax(0,1fr)_9rem_4rem_6rem]"
        heads={[
          t('custom.omapi.post', 'Post'),
          t('custom.omapi.author', 'Author'),
          t('custom.omapi.comments', 'Comments'),
          t('custom.omapi.date', 'Date')
        ]}
        rows={board.posts.map((post) => ({
          key: post.id,
          cells: [
            <OmapiLink
              key="post"
              onClick={() =>
                appStoreActions.openOmapiPage({ screen: 'board', page, item: String(post.id) })
              }
            >
              {post.title}
            </OmapiLink>,
            post.author,
            post.comments || '',
            post.date
          ]
        }))}
      />
      {page > 1 || board.more ? (
        <div className="flex justify-center gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={page === 1}
            onClick={() => openPage(page - 1)}
          >
            {t('custom.omapi.newer', 'Newer')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!board.more}
            onClick={() => openPage(page + 1)}
          >
            {t('custom.omapi.older', 'Older')}
          </Button>
        </div>
      ) : null}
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
              <PostList board={board} page={page} />
            )
          }
        </OmapiReadBody>
      </RailPageBody>
    </div>
  )
}
