import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier
} from '@dnd-kit/core'
import { arrayMove } from '@dnd-kit/sortable'
import { toast } from 'sonner'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'

const MOUSE_SENSOR_OPTIONS = { activationConstraint: { distance: 4 } }
// A held finger moves a row, so a swipe still scrolls the list.
const TOUCH_SENSOR_OPTIONS = { activationConstraint: { delay: 200, tolerance: 6 } }

export function useProjectDragSensors(): ReturnType<typeof useSensors> {
  return useSensors(
    useSensor(MouseSensor, MOUSE_SENSOR_OPTIONS),
    useSensor(TouchSensor, TOUCH_SENSOR_OPTIONS)
  )
}

/** A row pulled past the ends would stretch the list and scroll it without end. */
export const PROJECT_DRAG_MODIFIERS: Modifier[] = [
  ({ draggingNodeRect, containerNodeRect, transform }) => ({
    ...transform,
    x: 0,
    y:
      draggingNodeRect && containerNodeRect
        ? Math.max(
            containerNodeRect.top - draggingNodeRect.top,
            Math.min(transform.y, containerNodeRect.bottom - draggingNodeRect.bottom)
          )
        : transform.y
  })
]

type Move = {
  target: RuntimeClientTarget
  paths: readonly string[]
  /** The list read before the save; any later one already has the new order. */
  savedOver?: unknown
}

function inOrder<T extends { path: string }>(listed: readonly T[], paths: readonly string[]): T[] {
  const places = new Map(paths.map((path, at) => [path, at]))
  const placeOf = ({ path }: T): number => places.get(path) ?? places.size
  return listed.toSorted((a, b) => placeOf(a) - placeOf(b))
}

/** Shows a move at once, until the server's own list has it or refuses it. */
export function useProjectOrder<T extends { path: string }>(
  target: RuntimeClientTarget,
  listed: readonly T[] | undefined,
  reload: () => void
): {
  projects: readonly T[]
  paths: string[]
  moveBy: (path: string, step: number) => void
  onDragStart: () => void
  onDragEnd: (event: DragEndEvent) => void
} {
  const [move, setMove] = useState<Move | null>(null)
  const dragTarget = useRef<RuntimeClientTarget | null>(null)
  const lastMove = useRef<Move | null>(null)
  const lastListed = useRef(listed)
  useLayoutEffect(() => {
    lastListed.current = listed
  }, [listed])
  const shown =
    move?.target === target && (!move.savedOver || move.savedOver === listed) ? move.paths : null
  const projects = useMemo(
    () => (listed && shown ? inOrder(listed, shown) : (listed ?? [])),
    [listed, shown]
  )
  const paths = useMemo(() => projects.map((project) => project.path), [projects])

  const moveTo = useCallback(
    (from: number, to: number): void => {
      if (from < 0 || to < 0 || from === to || to >= paths.length) {
        return
      }
      const order = arrayMove(paths, from, to)
      const next: Move = { target, paths: order }
      lastMove.current = next
      setMove(next)
      // A later move carries the whole order, so only the last one's answer counts.
      callRuntimeRpc(target, 'custom.omapi.settings.save', { order }).then(
        () => {
          if (lastMove.current === next) {
            setMove({ ...next, savedOver: lastListed.current })
            reload()
          }
        },
        (error: unknown) => {
          console.warn('[omapi] saving the project order failed', error)
          if (lastMove.current === next) {
            setMove(null)
            reload()
            toast.error(
              translate(
                'auto.components.sidebar.projectOrderSaveFailed',
                'Could not save the complete project order'
              )
            )
          }
        }
      )
    },
    [paths, target, reload]
  )
  return {
    projects,
    paths,
    moveBy: (path, step) => moveTo(paths.indexOf(path), paths.indexOf(path) + step),
    onDragStart: () => {
      dragTarget.current = target
    },
    onDragEnd: ({ active, over }) => {
      // A row picked up on one host must not reorder the host switched to mid-drag.
      if (over && dragTarget.current === target) {
        moveTo(paths.indexOf(String(active.id)), paths.indexOf(String(over.id)))
      }
    }
  }
}
