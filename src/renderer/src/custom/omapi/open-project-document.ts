import { toast } from 'sonner'
import { detectLanguage } from '../../../../shared/editor-language/editor-language-detect'
import { getRepoExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { translate } from '@/i18n/i18n'
import { openFileInBrowserTab } from '@/lib/browser/documents/file-preview'
import { activateAndRevealWorktree } from '@/lib/workspace/activation/worktree-activation'
import { getRuntimeTargetHostId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store'

/** Pages open in a web tab; what a browser can't show opens in the editor. */
export function openProjectDocument(
  target: RuntimeClientTarget,
  project: string,
  relativePath: string
): void {
  const hostId = getRuntimeTargetHostId(target)
  const { repos, worktreesByRepo, openFile } = useAppStore.getState()
  const worktree = repos
    .filter((repo) => getRepoExecutionHostId(repo) === hostId)
    .flatMap((repo) => worktreesByRepo[repo.id] ?? [])
    .find((entry) => entry.path === project)
  if (!worktree || !activateAndRevealWorktree(worktree.id, { executionHostId: hostId })) {
    toast.error(
      translate('custom.omapi.projectNotInOrca', "This project isn't in Orca's workspace list.")
    )
    return
  }
  const filePath = `${project}/${relativePath}`
  if (/\.html?$/i.test(relativePath)) {
    const plan = openFileInBrowserTab({
      worktreeId: worktree.id,
      filePath,
      fileExecutionHostId: hostId
    })
    if (plan.status === 'unsupported') {
      toast.error(plan.message)
    }
    return
  }
  openFile({
    filePath,
    relativePath,
    worktreeId: worktree.id,
    language: detectLanguage(relativePath),
    mode: 'edit'
  })
}
