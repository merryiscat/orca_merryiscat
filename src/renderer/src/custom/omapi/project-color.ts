export type ProjectColor = { dot: string; edge: string; fill: string }

/** Whole class names, so Tailwind finds them. */
const COLORS: readonly ProjectColor[] = [
  {
    dot: 'bg-context-usage-1',
    edge: 'border-l-context-usage-1',
    fill: 'bg-context-usage-1/15'
  },
  {
    dot: 'bg-context-usage-2',
    edge: 'border-l-context-usage-2',
    fill: 'bg-context-usage-2/15'
  },
  {
    dot: 'bg-context-usage-3',
    edge: 'border-l-context-usage-3',
    fill: 'bg-context-usage-3/15'
  },
  {
    dot: 'bg-context-usage-4',
    edge: 'border-l-context-usage-4',
    fill: 'bg-context-usage-4/15'
  },
  {
    dot: 'bg-context-usage-5',
    edge: 'border-l-context-usage-5',
    fill: 'bg-context-usage-5/15'
  },
  {
    dot: 'bg-context-usage-6',
    edge: 'border-l-context-usage-6',
    fill: 'bg-context-usage-6/15'
  },
  {
    dot: 'bg-context-usage-7',
    edge: 'border-l-context-usage-7',
    fill: 'bg-context-usage-7/15'
  },
  {
    dot: 'bg-context-usage-8',
    edge: 'border-l-context-usage-8',
    fill: 'bg-context-usage-8/15'
  },
  {
    dot: 'bg-(--git-graph-lane-3)',
    edge: 'border-l-(--git-graph-lane-3)',
    fill: 'bg-(--git-graph-lane-3)/15'
  },
  {
    dot: 'bg-(--git-graph-lane-5)',
    edge: 'border-l-(--git-graph-lane-5)',
    fill: 'bg-(--git-graph-lane-5)/15'
  },
  {
    dot: 'bg-(--chat-mention-foreground)',
    edge: 'border-l-(--chat-mention-foreground)',
    fill: 'bg-(--chat-mention-foreground)/15'
  },
  {
    dot: 'bg-(--git-decoration-ignored)',
    edge: 'border-l-(--git-decoration-ignored)',
    fill: 'bg-(--git-decoration-ignored)/15'
  },
  {
    dot: 'bg-(--markdown-search-match)',
    edge: 'border-l-(--markdown-search-match)',
    fill: 'bg-(--markdown-search-match)/15'
  }
]

export type ProjectColors = ReadonlyMap<string, ProjectColor>

function startAt(path: string): number {
  let hash = 0x811c9dc5
  for (let at = 0; at < path.length; at++) {
    hash = Math.imul(hash ^ path.charCodeAt(at), 0x01000193)
  }
  return ((hash ^ (hash >>> 16)) >>> 0) % COLORS.length
}

/** For servers that number no colors: no color repeats until all are used. */
function colorsByPath(projects: readonly { path: string }[]): ProjectColors {
  const colors = new Map<string, ProjectColor>()
  const used = new Set<number>()
  for (const path of projects.map((project) => project.path).sort()) {
    if (used.size === COLORS.length) {
      used.clear()
    }
    let at = startAt(path)
    while (used.has(at)) {
      at = (at + 1) % COLORS.length
    }
    used.add(at)
    colors.set(path, COLORS[at])
  }
  return colors
}

/** Give it every managed project, so each screen agrees. Uncolored ones are left out. */
export function projectColors(
  projects: readonly { path: string; color: number; colored: boolean }[]
): ProjectColors {
  return projects.some((project) => project.color < 0)
    ? colorsByPath(projects)
    : new Map(
        projects
          .filter((project) => project.colored)
          .map(({ path, color }) => [path, COLORS[color % COLORS.length]])
      )
}
