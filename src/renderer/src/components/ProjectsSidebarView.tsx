import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ChangeEvent,
  type FormEvent,
  type DragEvent as ReactDragEvent,
  type JSX
} from 'react'
import type {
  ChatRecord,
  PooledAgentIdentitySnapshot,
  ProviderId,
  RunQueueJob,
  WorkspaceRecord
} from '../../../main/store/types'
import {
  addChatToProject,
  addProjectReference,
  createProject,
  deleteProject,
  listProjectReferences,
  listProjects,
  listProjectWorkProfiles,
  moveProject,
  removeChatFromProject,
  removeProjectReference,
  renameProject,
  reorderProject,
  setProjectArchived,
  setProjectHomeChat,
  setProjectIconAndHue,
  subscribeProjects,
  updateProjectReference,
  updateProjectWorkProfile,
  verifyProjectReference,
  whenProjectsStoreReady,
  type Project,
  type ProjectReference,
  type ProjectWorkProfile
} from '../lib/projectsStore'
import { getProviderLabel } from '../lib/providerLabels'
import { normalizeGitHubReferenceInput } from '../../../shared/projects'
import {
  projectReferencePresentation,
  summarizeReferenceAttention
} from '../lib/projectReferencePresentation'
import { SidebarRunningGhost } from './AppChromeSymbols'
import { PooledAgentIcon } from './icons/PooledAgentIcon'
import { ProviderBrandLogoIcon } from './icons/ProviderBrandLogo'
import { IdentityIconPicker } from './IdentityIconPicker'
import { ActiveRunsSection } from './ActiveRunsSection'
import { SidebarOverflowMenu } from './SidebarOverflowMenu'
import {
  createSidebarChatPopoutActions,
  type SidebarChatPopoutHandler
} from '../lib/sidebarChatPopoutAction'
import {
  loadSidebarThreadOrderState,
  orderSidebarThreads,
  parseSidebarThreadDragPayload,
  reorderSidebarThreadOrder,
  saveSidebarThreadOrderState,
  serializeSidebarThreadDragPayload,
  SIDEBAR_THREAD_DRAG_MIME,
  type SidebarThreadDragPayload,
  type SidebarThreadOrderState
} from '../lib/sidebarThreadOrder'

const EXPANDED_PROJECTS_STORAGE_KEY = 'taskwraith-sidebar-expanded-project-ids'
const PROJECT_CHAT_DRAG_MIME = 'application/x-taskwraith-chat-id'

interface ProjectsSidebarViewProps {
  chats: ChatRecord[]
  /** Full chat catalog used only to project active linked runs onto their
   * top-level parent thread. Project membership and listing stay scoped to
   * `chats`. */
  activeRunChats?: readonly ChatRecord[]
  currentChat: ChatRecord | null
  activeChatId?: string | null
  runningChatIds?: string[]
  searchQuery: string
  isSearchActive: boolean
  onSelectChat: (chat: ChatRecord) => void
  onOpenChatPopout?: SidebarChatPopoutHandler
  /** Start a Project Home for an unhomed project: the host creates/focuses a
   * pristine General draft and auto-claims it on its first committed send. */
  onStartProjectHome?: (projectId: string) => void
  /** Passes the selected Project detail target to the host. The Sidebar may
   * retain this view preference, but it is never stored on a chat or Project. */
  onSelectedProjectChange?: (projectId: string | null) => void
  /** Open the References dock panel for this project — the discoverable link
   * from the sidebar's compact library section to the full dock surface. */
  onOpenReferencesLibrary?: (projectId: string) => void
  onAddRunQueueJobToWorkspaceBoard?: (job: RunQueueJob) => void
  /** Registered workspaces, for the profile's preferred-workspace picker. */
  workspaces?: readonly WorkspaceRecord[]
  onSearchResultCountChange?: (count: number) => void
  /** Pre-select a project's detail panel on mount (host deep-link seam; also
   * how static-render tests reach the selected-only detail UI). */
  initialSelectedProjectId?: string | null
  /** Rendered as a collapsible section of the Code sidebar (the retired Work
   * tab's home). The host owns the collapse state and already shows Active
   * Runs, so the embedded view skips its own copy. */
  embedded?: {
    collapsed: boolean
    onToggleCollapsed: () => void
  }
}

interface ProjectNode {
  project: Project
  children: ProjectNode[]
}

interface ProjectDraft {
  parentId: string | null
  name: string
}

export function normalizeProjectCreateName(name: string): string | null {
  const trimmed = name.trim()
  return trimmed.length > 0 ? trimmed : null
}

function sortProjects(left: Project, right: Project): number {
  if (left.order === right.order) return left.name.localeCompare(right.name)
  return left.order - right.order
}

function buildProjectTree(projects: Project[]): ProjectNode[] {
  const nodes = new Map<string, ProjectNode>()
  for (const project of projects) {
    nodes.set(project.id, { project, children: [] })
  }

  const roots: ProjectNode[] = []
  for (const node of nodes.values()) {
    const parent = node.project.parentId ? nodes.get(node.project.parentId) : null
    if (parent) parent.children.push(node)
    else roots.push(node)
  }

  const sortNode = (node: ProjectNode): void => {
    node.children.sort((a, b) => sortProjects(a.project, b.project))
    node.children.forEach(sortNode)
  }
  roots.sort((a, b) => sortProjects(a.project, b.project))
  roots.forEach(sortNode)
  return roots
}

function collectDescendantIds(node: ProjectNode, out = new Set<string>()): Set<string> {
  for (const child of node.children) {
    out.add(child.project.id)
    collectDescendantIds(child, out)
  }
  return out
}

function flattenNodes(nodes: ProjectNode[]): ProjectNode[] {
  const out: ProjectNode[] = []
  const visit = (node: ProjectNode): void => {
    out.push(node)
    node.children.forEach(visit)
  }
  nodes.forEach(visit)
  return out
}

function ProjectChevron({ isExpanded }: { isExpanded: boolean }): JSX.Element {
  return (
    <span
      className={`sf-symbol-icon sidebar-tree-chevron ${isExpanded ? 'is-expanded' : ''}`}
      aria-hidden
    >
      <svg
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M6.2 4.7 10 8.1 6.2 11.5" />
      </svg>
    </span>
  )
}

function chatProviderId(chat: ChatRecord): ProviderId | 'ensemble' {
  return chat.chatKind === 'ensemble' ? 'ensemble' : chat.provider || 'gemini'
}

function providerLabel(chat: ChatRecord): string {
  if (chat.chatKind === 'ensemble') return 'Panel'
  return getProviderLabel(chat.provider || 'gemini')
}

function workspaceLabel(chat: ChatRecord): string {
  if (chat.scope === 'global') return 'General'
  const source = chat.workspacePath || 'Workspace'
  const parts = source.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] || source
}

function chatOptionLabel(chat: ChatRecord): string {
  return `${chat.title} - ${workspaceLabel(chat)} / ${providerLabel(chat)}`
}

function chatMatchesSearch(chat: ChatRecord, query: string): boolean {
  if (!query) return true
  return [chat.title, providerLabel(chat), chat.workspacePath, chat.appChatId]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .includes(query)
}

function projectMatchesSearch(project: Project, memberChats: ChatRecord[], query: string): boolean {
  if (!query) return true
  if (project.name.toLowerCase().includes(query)) return true
  return memberChats.some((chat) => chatMatchesSearch(chat, query))
}

export function projectIdentity(project: Project): PooledAgentIdentitySnapshot {
  return {
    schemaVersion: 1,
    agentId: project.id,
    nickname: project.name,
    iconKind: project.icon.iconKind,
    hue: project.hue,
    accent: project.icon.accent,
    saturation: project.icon.saturation,
    brightness: project.icon.brightness,
    slug: project.icon.slug,
    assetKey: project.icon.assetKey,
    seed: project.icon.seed || project.id,
    hueEnabled: true
  }
}

function HighlightMatch({ text, query }: { text: string; query: string }): JSX.Element | string {
  if (!query) return text
  const lowerText = text.toLowerCase()
  const index = lowerText.indexOf(query)
  if (index < 0) return text
  const end = index + query.length
  return (
    <>
      {text.slice(0, index)}
      <mark className="sidebar-search-highlight">{text.slice(index, end)}</mark>
      {text.slice(end)}
    </>
  )
}

export function ProjectsSidebarView({
  chats,
  activeRunChats,
  currentChat,
  activeChatId,
  runningChatIds = [],
  searchQuery,
  isSearchActive,
  onSelectChat,
  onOpenChatPopout,
  onStartProjectHome,
  onSelectedProjectChange,
  onOpenReferencesLibrary,
  onAddRunQueueJobToWorkspaceBoard,
  workspaces = [],
  onSearchResultCountChange,
  initialSelectedProjectId = null,
  embedded
}: ProjectsSidebarViewProps): JSX.Element {
  const [projects, setProjects] = useState<Project[]>(() => listProjects())
  const [workProfiles, setWorkProfiles] = useState<ProjectWorkProfile[]>(() =>
    listProjectWorkProfiles()
  )
  const [projectReferences, setProjectReferences] = useState<ProjectReference[]>(() =>
    listProjectReferences()
  )
  const [projectsStoreReady, setProjectsStoreReady] = useState(false)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    initialSelectedProjectId
  )
  const [showArchivedProjects, setShowArchivedProjects] = useState(false)
  const [projectDropTargetId, setProjectDropTargetId] = useState<string | null>(null)
  const [sidebarThreadOrderState, setSidebarThreadOrderState] =
    useState<SidebarThreadOrderState>(() => loadSidebarThreadOrderState())
  const draggedThreadPayloadRef = useRef<SidebarThreadDragPayload | null>(null)
  const [draggedThreadPayload, setDraggedThreadPayload] =
    useState<SidebarThreadDragPayload | null>(null)
  const [threadDropTarget, setThreadDropTarget] = useState<SidebarThreadDragPayload | null>(null)
  const [projectDraft, setProjectDraft] = useState<ProjectDraft | null>(null)
  const [expandedProjectIds, setExpandedProjectIds] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(EXPANDED_PROJECTS_STORAGE_KEY)
      if (!raw) return new Set<string>()
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed)) return new Set<string>()
      return new Set(parsed.filter((value): value is string => typeof value === 'string'))
    } catch {
      return new Set<string>()
    }
  })

  useEffect(() => {
    let cancelled = false
    const refresh = (): void => {
      setProjects(listProjects())
      setWorkProfiles(listProjectWorkProfiles())
      setProjectReferences(listProjectReferences())
    }
    refresh()
    const unsubscribe = subscribeProjects(refresh)
    void whenProjectsStoreReady().then(() => {
      if (cancelled) return
      refresh()
      setProjectsStoreReady(true)
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(EXPANDED_PROJECTS_STORAGE_KEY, JSON.stringify([...expandedProjectIds]))
    } catch {
      // Project expansion memory is renderer-local and best-effort.
    }
  }, [expandedProjectIds])

  useEffect(() => {
    saveSidebarThreadOrderState(sidebarThreadOrderState)
  }, [sidebarThreadOrderState])

  useEffect(() => {
    onSelectedProjectChange?.(selectedProjectId)
  }, [onSelectedProjectChange, selectedProjectId])

  useEffect(() => {
    if (!projectsStoreReady) return
    if (
      selectedProjectId &&
      !projects.some(
        (project) => project.id === selectedProjectId && project.archived !== true
      )
    ) {
      setSelectedProjectId(null)
    }
  }, [projects, projectsStoreReady, selectedProjectId])

  const chatById = useMemo(() => {
    const map = new Map<string, ChatRecord>()
    for (const chat of chats) {
      map.set(chat.appChatId, chat)
    }
    return map
  }, [chats])

  const runningChatIdSet = useMemo(() => new Set(runningChatIds), [runningChatIds])
  const selectedChatId = activeChatId ?? currentChat?.appChatId ?? null
  const homeChatIdByProjectId = useMemo(() => {
    const map = new Map<string, string>()
    for (const profile of workProfiles) {
      if (profile.homeChatId) map.set(profile.projectId, profile.homeChatId)
    }
    return map
  }, [workProfiles])
  // Archived projects are shelved out of the tree entirely (the cascade
  // guarantees whole subtrees, so the tree never re-roots) and surface as
  // subtree roots in the collapsed section below it.
  const liveProjects = useMemo(() => projects.filter((project) => !project.archived), [projects])
  const workChatIds = useMemo(
    () => [...new Set(liveProjects.flatMap((project) => project.memberChatIds))],
    [liveProjects]
  )
  const archivedSubtreeRoots = useMemo(() => {
    const byId = new Map(projects.map((project) => [project.id, project]))
    return projects
      .filter(
        (project) =>
          project.archived &&
          (!project.parentId || byId.get(project.parentId)?.archived !== true)
      )
      .sort(sortProjects)
  }, [projects])
  const projectTree = useMemo(() => buildProjectTree(liveProjects), [liveProjects])
  const flatNodes = useMemo(() => flattenNodes(projectTree), [projectTree])
  const selectedProject = selectedProjectId
    ? liveProjects.find((project) => project.id === selectedProjectId) ?? null
    : null

  const descendantIdsByProjectId = useMemo(() => {
    const map = new Map<string, Set<string>>()
    for (const node of flatNodes) {
      map.set(node.project.id, collectDescendantIds(node))
    }
    return map
  }, [flatNodes])

  const eligibleParentProjects = selectedProject
    ? liveProjects
        .filter(
          (project) =>
            project.id !== selectedProject.id &&
            !descendantIdsByProjectId.get(selectedProject.id)?.has(project.id)
        )
        .sort(sortProjects)
    : []

  const runStoreAction = (action: () => Project | void): void => {
    try {
      const result = action()
      setProjects(listProjects())
      if (result && 'id' in result) setSelectedProjectId(result.id)
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'Project update failed.')
    }
  }

  /** Claims are async (main enforces one-home-per-chat authoritatively); the
   * subscribe refresh usually lands first via the adoption notify, and the
   * explicit re-read here covers the in-flight-op window where adoption is
   * deferred. Rejections surface exactly like runStoreAction failures. */
  const updateHomeChat = (projectId: string, chatId: string | null): void => {
    void setProjectHomeChat(projectId, chatId)
      .then(() => {
        setProjects(listProjects())
        setWorkProfiles(listProjectWorkProfiles())
      })
      .catch((error) => {
        window.alert(error instanceof Error ? error.message : 'Project home update failed.')
      })
  }

  /** Async reference-library actions share the alert-on-reject surface; the
   * adoption notify refreshes state, the explicit re-read covers deferrals. */
  const runReferenceAction = (action: () => Promise<void>): void => {
    void action()
      .then(() => setProjectReferences(listProjectReferences()))
      .catch((error) => {
        window.alert(error instanceof Error ? error.message : 'Reference update failed.')
      })
  }

  const addReferenceFromPicker = (projectId: string, mode: 'file' | 'folder'): void => {
    runReferenceAction(async () => {
      // The picker catalogues a locator and grants NOTHING — it is deliberately
      // not the external-path grant picker (reference ≠ access).
      const locator = await window.api?.pickProjectReferencePath?.(mode)
      if (!locator) return
      await addProjectReference({ projectId, kind: mode, locator })
    })
  }

  const addLinkReference = (projectId: string): void => {
    const url = window.prompt('Link URL (https://…)')
    const trimmed = url?.trim()
    if (!trimmed) return
    runReferenceAction(() => addProjectReference({ projectId, kind: 'url', locator: trimmed }))
  }

  const addConnectorReference = (projectId: string): void => {
    const input = window.prompt(
      'GitHub resource (owner/repo, a github.com URL, or github://owner/repo/path@ref)'
    )
    const trimmed = input?.trim()
    if (!trimmed) return
    const locator = normalizeGitHubReferenceInput(trimmed)
    if (!locator) {
      window.alert('Use owner/repo, a github.com URL, or github://owner/repo[/path][@ref].')
      return
    }
    runReferenceAction(() => addProjectReference({ projectId, kind: 'connector', locator }))
  }

  /** Profile edits share the async alert-on-reject surface; the adoption
   * notify refreshes state, the explicit re-read covers deferrals. */
  const runProfileUpdate = (
    projectId: string,
    patch: { brief?: string | null; preferredWorkspaceId?: string | null }
  ): void => {
    void updateProjectWorkProfile(projectId, patch)
      .then(() => setWorkProfiles(listProjectWorkProfiles()))
      .catch((error) => {
        window.alert(error instanceof Error ? error.message : 'Project profile update failed.')
      })
  }

  const startProjectDraft = (parentId: string | null): void => {
    setProjectDraft({ parentId, name: '' })
  }

  const submitProjectDraft = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    if (!projectDraft) return
    const trimmed = normalizeProjectCreateName(projectDraft.name)
    if (!trimmed) return
    const parentId = projectDraft.parentId
    runStoreAction(() => {
      const project = createProject({ name: trimmed, parentId })
      if (parentId) {
        setExpandedProjectIds((current) => new Set(current).add(parentId))
      }
      return project
    })
    setProjectDraft(null)
  }

  const projectDraftParentName = projectDraft?.parentId
    ? projects.find((project) => project.id === projectDraft.parentId)?.name
    : null

  const projectDraftLabel = projectDraft?.parentId
    ? projectDraftParentName
      ? `New child in ${projectDraftParentName}`
      : 'New child project'
    : 'New project'

  const renderProjectDraftForm = (): JSX.Element | null => {
    if (!projectDraft) return null
    const canSubmit = normalizeProjectCreateName(projectDraft.name) !== null
    return (
      <form className="sidebar-project-create-form" onSubmit={submitProjectDraft}>
        <label className="sidebar-project-create-label" htmlFor="sidebar-project-create-name">
          {projectDraftLabel}
        </label>
        <div className="sidebar-project-create-controls">
          <input
            id="sidebar-project-create-name"
            className="sidebar-project-create-input"
            value={projectDraft.name}
            onChange={(event) =>
              setProjectDraft((draft) => (draft ? { ...draft, name: event.target.value } : draft))
            }
            onKeyDown={(event) => {
              if (event.key === 'Escape') setProjectDraft(null)
            }}
            placeholder="Project name"
            autoFocus
          />
          <button type="submit" className="sidebar-project-create-submit" disabled={!canSubmit}>
            Create
          </button>
          <button type="button" className="sidebar-project-create-cancel" onClick={() => setProjectDraft(null)}>
            Cancel
          </button>
        </div>
      </form>
    )
  }

  const promptRename = (project: Project): void => {
    const name = window.prompt('Rename project', project.name)
    const trimmed = name?.trim()
    if (!trimmed || trimmed === project.name) return
    runStoreAction(() => renameProject(project.id, trimmed))
  }

  const confirmDelete = (project: Project): void => {
    const descendantCount = descendantIdsByProjectId.get(project.id)?.size ?? 0
    const label = descendantCount > 0 ? ` and ${descendantCount} child project(s)` : ''
    if (!window.confirm(`Delete "${project.name}"${label}?`)) return
    runStoreAction(() => {
      deleteProject(project.id)
      setSelectedProjectId((current) => (current === project.id ? null : current))
    })
  }

  const addMember = (projectId: string, chatId: string): void => {
    if (!chatId) return
    runStoreAction(() => addChatToProject(projectId, chatId))
  }

  const removeMember = (projectId: string, chatId: string): void => {
    runStoreAction(() => removeChatFromProject(projectId, chatId))
  }

  const activateProject = (projectId: string): void => {
    setSelectedProjectId(projectId)
    onSelectedProjectChange?.(projectId)
  }

  const projectThreadListId = (projectId: string): string => `work:project:${projectId}`

  const orderProjectThreads = (projectId: string, list: readonly ChatRecord[]): ChatRecord[] =>
    orderSidebarThreads(list, projectThreadListId(projectId), sidebarThreadOrderState)

  const applyProjectThreadDrop = (
    projectId: string,
    listIds: readonly string[],
    draggedChatId: string,
    targetChatId: string | null,
    placement: 'before' | 'after'
  ): void => {
    setSidebarThreadOrderState((current) =>
      reorderSidebarThreadOrder(
        current,
        projectThreadListId(projectId),
        listIds,
        draggedChatId,
        targetChatId,
        placement
      )
    )
  }

  const getProjectThreadListDropProps = (projectId: string, list: readonly ChatRecord[]) => {
    const listId = projectThreadListId(projectId)
    const listIds = list.map((chat) => chat.appChatId)
    const findTarget = (event: ReactDragEvent<HTMLElement>): HTMLElement | null => {
      if (!(event.target instanceof HTMLElement)) return null
      const target = event.target.closest<HTMLElement>('[data-sidebar-thread-id]')
      if (!target || target.dataset.sidebarThreadList !== listId) return null
      if (!event.currentTarget.contains(target)) return null
      return target
    }
    return {
      onDragOver: (event: ReactDragEvent<HTMLElement>) => {
        const active = draggedThreadPayloadRef.current
        if (
          !active ||
          active.listId !== listId ||
          !event.dataTransfer.types.includes(SIDEBAR_THREAD_DRAG_MIME)
        ) {
          return
        }
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        const target = findTarget(event)
        if (target) {
          const nextTarget = { listId, chatId: target.dataset.sidebarThreadId || '' }
          setThreadDropTarget((current) =>
            current?.listId === nextTarget.listId && current.chatId === nextTarget.chatId
              ? current
              : nextTarget
          )
        }
      },
      onDragLeave: (event: ReactDragEvent<HTMLElement>) => {
        const relatedTarget = event.relatedTarget
        if (relatedTarget instanceof Node && event.currentTarget.contains(relatedTarget)) return
        setThreadDropTarget(null)
      },
      onDrop: (event: ReactDragEvent<HTMLElement>) => {
        const active = draggedThreadPayloadRef.current
        if (!active || active.listId !== listId) return
        const payload = parseSidebarThreadDragPayload(
          event.dataTransfer.getData(SIDEBAR_THREAD_DRAG_MIME)
        )
        if (!payload || payload.listId !== listId || !listIds.includes(payload.chatId)) return
        event.preventDefault()
        event.stopPropagation()
        const target = findTarget(event)
        const targetChatId = target?.dataset.sidebarThreadId || null
        const rect = target?.getBoundingClientRect()
        const placement = rect && event.clientY > rect.top + rect.height / 2 ? 'after' : 'before'
        applyProjectThreadDrop(projectId, listIds, payload.chatId, targetChatId, placement)
        draggedThreadPayloadRef.current = null
        setDraggedThreadPayload(null)
        setThreadDropTarget(null)
      },
      'data-sidebar-thread-list': listId
    }
  }

  const onProjectDragOver = (
    event: ReactDragEvent<HTMLElement>,
    project: Project
  ): void => {
    if (!event.dataTransfer.types.includes(PROJECT_CHAT_DRAG_MIME)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    if (projectDropTargetId !== project.id) setProjectDropTargetId(project.id)
  }

  const onProjectDrop = (event: ReactDragEvent<HTMLElement>, project: Project): void => {
    const chatId = event.dataTransfer.getData(PROJECT_CHAT_DRAG_MIME)
    if (!chatId) return
    event.preventDefault()
    setProjectDropTargetId(null)
    addMember(project.id, chatId)
  }

  const onProjectDragLeave = (event: ReactDragEvent<HTMLElement>, project: Project): void => {
    const rect = event.currentTarget.getBoundingClientRect()
    const { clientX, clientY } = event
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      setProjectDropTargetId((current) => (current === project.id ? null : current))
    }
  }

  const visibleNodeIds = useMemo(() => {
    if (!isSearchActive) return new Set(projects.map((project) => project.id))
    const visible = new Set<string>()
    const visit = (node: ProjectNode): boolean => {
      const memberChats = node.project.memberChatIds
        .map((id) => chatById.get(id))
        .filter((chat): chat is ChatRecord => Boolean(chat))
      const selfMatches = projectMatchesSearch(node.project, memberChats, searchQuery)
      const childMatches = node.children.map(visit).some(Boolean)
      if (selfMatches || childMatches) visible.add(node.project.id)
      return selfMatches || childMatches
    }
    projectTree.forEach(visit)
    return visible
  }, [chatById, isSearchActive, projectTree, projects, searchQuery])

  const searchResultCount = useMemo(() => {
    if (!isSearchActive) return 0
    const matchedMemberChatIds = new Set<string>()
    let matchedProjects = 0
    for (const project of projects) {
      const memberChats = project.memberChatIds
        .map((id) => chatById.get(id))
        .filter((chat): chat is ChatRecord => Boolean(chat))
      if (projectMatchesSearch(project, memberChats, searchQuery)) {
        matchedProjects += 1
      }
      for (const chat of memberChats) {
        if (chatMatchesSearch(chat, searchQuery)) matchedMemberChatIds.add(chat.appChatId)
      }
    }
    return matchedProjects + matchedMemberChatIds.size
  }, [chatById, isSearchActive, projects, searchQuery])

  useEffect(() => {
    onSearchResultCountChange?.(searchResultCount)
  }, [onSearchResultCountChange, searchResultCount])

  const renderChatRow = (chat: ChatRecord, project: Project): JSX.Element => {
    const provider = chatProviderId(chat)
    const isRunning = runningChatIdSet.has(chat.appChatId)
    const isArchived = chat.archived === true
    const isHome = homeChatIdByProjectId.get(project.id) === chat.appChatId
    const listId = projectThreadListId(project.id)
    return (
      <div
        key={chat.appChatId}
        className={`sidebar-project-member provider-${provider} ${
          selectedChatId === chat.appChatId ? 'active' : ''
        } ${isRunning ? 'running' : ''} ${isArchived ? 'is-archived' : ''} ${
          isHome ? 'is-home' : ''
        }`}
        title={chat.title}
      >
        <button
          type="button"
          className="sidebar-project-member-main"
          aria-busy={isRunning || undefined}
          onClick={() => {
            if (!isArchived) {
              activateProject(project.id)
              onSelectChat(chat)
            }
          }}
          disabled={isArchived}
          draggable={!isArchived}
          data-sidebar-thread-id={chat.appChatId}
          data-sidebar-thread-list={listId}
          data-sidebar-thread-drop-target={
            threadDropTarget?.listId === listId && threadDropTarget.chatId === chat.appChatId
              ? 'true'
              : undefined
          }
          onDragStart={(event) => {
            const payload = { listId, chatId: chat.appChatId }
            draggedThreadPayloadRef.current = payload
            setDraggedThreadPayload(payload)
            event.dataTransfer.effectAllowed = 'copyMove'
            event.dataTransfer.setData(
              SIDEBAR_THREAD_DRAG_MIME,
              serializeSidebarThreadDragPayload(payload)
            )
            event.dataTransfer.setData(PROJECT_CHAT_DRAG_MIME, chat.appChatId)
            event.dataTransfer.setData('text/plain', chat.title)
          }}
          onDragEnd={() => {
            draggedThreadPayloadRef.current = null
            setDraggedThreadPayload(null)
            setThreadDropTarget(null)
          }}
          data-dragging={
            draggedThreadPayload?.listId === listId && draggedThreadPayload.chatId === chat.appChatId
              ? 'true'
              : undefined
          }
          title={isArchived ? `${chat.title} is archived` : chat.title}
        >
          <span className="sidebar-project-member-title-line">
            <span className={`sidebar-provider-label provider-${provider}`}>
              <ProviderBrandLogoIcon provider={provider} />
              <span>{providerLabel(chat)}</span>
            </span>
            <span className="sidebar-project-member-title">
              <HighlightMatch text={chat.title} query={searchQuery} />
            </span>
          </span>
          <span className="sidebar-project-member-meta">
            {workspaceLabel(chat)}
            {isHome && <span className="sidebar-project-home-chip">Home</span>}
            {isArchived && <span className="sidebar-project-archived-chip">Archived</span>}
          </span>
          {isRunning && <SidebarRunningGhost />}
        </button>
        {onOpenChatPopout && (
          <SidebarOverflowMenu
            triggerLabel="Thread actions"
            items={createSidebarChatPopoutActions(chat, onOpenChatPopout)}
          />
        )}
        <button
          type="button"
          className={`sidebar-project-icon-button sidebar-project-home-toggle ${
            isHome ? 'is-home' : ''
          }`}
          onClick={(event) => {
            event.stopPropagation()
            updateHomeChat(project.id, isHome ? null : chat.appChatId)
          }}
          disabled={isArchived && !isHome}
          title={isHome ? 'Clear Project Home' : 'Set as Project Home'}
          aria-label={
            isHome
              ? `Clear ${chat.title} as home of ${project.name}`
              : `Set ${chat.title} as home of ${project.name}`
          }
          aria-pressed={isHome}
        >
          ⌂
        </button>
        <button
          type="button"
          className="sidebar-project-icon-button danger"
          onClick={(event) => {
            event.stopPropagation()
            removeMember(project.id, chat.appChatId)
          }}
          title="Remove from project"
          aria-label={`Remove ${chat.title} from ${project.name}`}
        >
          -
        </button>
      </div>
    )
  }

  const renderNode = (node: ProjectNode, depth = 0): JSX.Element | null => {
    const { project } = node
    if (!visibleNodeIds.has(project.id)) return null
    const expanded = isSearchActive || expandedProjectIds.has(project.id)
    const selected = selectedProjectId === project.id
    const allMemberChats = project.memberChatIds
      .map((id) => chatById.get(id))
      .filter((chat): chat is ChatRecord => Boolean(chat))
    const orderedMemberChats = orderProjectThreads(project.id, allMemberChats)
    const memberChats = orderedMemberChats
      .filter((chat) => !isSearchActive || chatMatchesSearch(chat, searchQuery))
    const availableChats = chats
      .filter((chat) => !chat.archived && !project.memberChatIds.includes(chat.appChatId))
      .slice()
      .sort((a, b) => a.title.localeCompare(b.title))
    const siblings = projects.filter((item) => item.parentId === project.parentId)
    const hasChildren = node.children.length > 0
    const childRows = node.children.map((child) => renderNode(child, depth + 1))
    const homeChatId = homeChatIdByProjectId.get(project.id)
    const homeChat = homeChatId ? chatById.get(homeChatId) : undefined
    const openableHomeChat = homeChat && homeChat.archived !== true ? homeChat : null
    const referencesForProject = selected
      ? projectReferences.filter((reference) => reference.projectId === project.id)
      : []
    const referenceAttentionCount = selected
      ? summarizeReferenceAttention(referencesForProject).actionable.length
      : 0
    const workProfile = selected
      ? workProfiles.find((profile) => profile.projectId === project.id) ?? null
      : null

    return (
      <div
        key={project.id}
        className={`sidebar-project-node ${selected ? 'is-selected' : ''} ${
          projectDropTargetId === project.id ? 'is-drop-target' : ''
        }`}
        style={{ '--project-depth': depth } as CSSProperties}
      >
        <div
          className="sidebar-project-row"
          onDragOver={(event) => onProjectDragOver(event, project)}
          onDragLeave={(event) => onProjectDragLeave(event, project)}
          onDrop={(event) => onProjectDrop(event, project)}
          title={project.name}
        >
          <button
            type="button"
            className="sidebar-project-disclosure"
            disabled={!hasChildren}
            onClick={(event) => {
              event.stopPropagation()
              if (!hasChildren) return
              setExpandedProjectIds((current) => {
                const next = new Set(current)
                if (next.has(project.id)) next.delete(project.id)
                else next.add(project.id)
                return next
              })
            }}
            title={expanded ? 'Collapse project' : 'Expand project'}
            aria-label={expanded ? 'Collapse project' : 'Expand project'}
            aria-expanded={expanded}
          >
            {hasChildren && <ProjectChevron isExpanded={expanded} />}
          </button>
          <button
            type="button"
            className="sidebar-project-main"
            onClick={() =>
              setSelectedProjectId((current) => (current === project.id ? null : project.id))
            }
            aria-expanded={selected}
            title={project.name}
          >
            <PooledAgentIcon
              identity={projectIdentity(project)}
              size={24}
              className="sidebar-project-icon"
            />
            <span className="sidebar-project-copy">
              <span className="sidebar-project-name">
                <HighlightMatch text={project.name} query={searchQuery} />
              </span>
              <span className="sidebar-project-meta">
                {allMemberChats.length} thread{allMemberChats.length === 1 ? '' : 's'}
                {node.children.length > 0
                  ? ` / ${node.children.length} folder${node.children.length === 1 ? '' : 's'}`
                  : ''}
              </span>
            </span>
          </button>
          <span className="sidebar-project-actions">
            {openableHomeChat ? (
              <button
                type="button"
                className="sidebar-project-icon-button sidebar-project-open-home"
                onClick={(event) => {
                  event.stopPropagation()
                  activateProject(project.id)
                  onSelectChat(openableHomeChat)
                }}
                title="Open Project Home"
                aria-label={`Open ${project.name} Project Home`}
              >
                ⌂
              </button>
            ) : onStartProjectHome ? (
              <button
                type="button"
                className="sidebar-project-icon-button sidebar-project-open-home"
                onClick={(event) => {
                  event.stopPropagation()
                  activateProject(project.id)
                  onStartProjectHome(project.id)
                }}
                title="Start Project Home"
                aria-label={`Start ${project.name} Project Home`}
              >
                ⌂
              </button>
            ) : null}
            <button
              type="button"
              className="sidebar-project-icon-button"
              onClick={(event) => {
                event.stopPropagation()
                startProjectDraft(project.id)
              }}
              title="New child project"
              aria-label={`New child project under ${project.name}`}
            >
              +
            </button>
            <button
              type="button"
              className="sidebar-project-icon-button"
              onClick={(event) => {
                event.stopPropagation()
                promptRename(project)
              }}
              title="Rename project"
              aria-label={`Rename ${project.name}`}
            >
              Rename
            </button>
            <button
              type="button"
              className="sidebar-project-icon-button"
              disabled={project.order <= 1}
              onClick={(event) => {
                event.stopPropagation()
                runStoreAction(() => reorderProject(project.id, project.order - 1))
              }}
              title="Move up"
              aria-label={`Move ${project.name} up`}
            >
              Up
            </button>
            <button
              type="button"
              className="sidebar-project-icon-button"
              disabled={project.order >= siblings.length}
              onClick={(event) => {
                event.stopPropagation()
                runStoreAction(() => reorderProject(project.id, project.order + 1))
              }}
              title="Move down"
              aria-label={`Move ${project.name} down`}
            >
              Dn
            </button>
            <button
              type="button"
              className="sidebar-project-icon-button danger"
              onClick={(event) => {
                event.stopPropagation()
                confirmDelete(project)
              }}
              title="Delete project"
              aria-label={`Delete ${project.name}`}
            >
              x
            </button>
            <button
              type="button"
              className="sidebar-project-icon-button"
              onClick={(event) => {
                event.stopPropagation()
                runStoreAction(() => {
                  setProjectArchived(project.id, true)
                })
                setSelectedProjectId((current) => (current === project.id ? null : current))
              }}
              title="Archive project"
              aria-label={`Archive ${project.name}`}
            >
              Archive
            </button>
          </span>
        </div>

        {selected && (
          <div className="sidebar-project-detail">
            <IdentityIconPicker
              value={{
                iconKind: project.icon.iconKind,
                hue: project.hue,
                saturation: project.icon.saturation,
                brightness: project.icon.brightness,
                slug: project.icon.slug,
                seed: project.icon.seed,
                assetKey: project.icon.assetKey,
                accent: project.icon.accent
              }}
              seedBase={project.id}
              onChange={(next) =>
                runStoreAction(() =>
                  setProjectIconAndHue(project.id, {
                    icon: {
                      iconKind: next.iconKind,
                      slug: next.slug,
                      seed: next.seed,
                      assetKey: next.assetKey,
                      accent: next.accent,
                      saturation: next.saturation,
                      brightness: next.brightness
                    },
                    hue: next.hue
                  })
                )
              }
            />
            <label className="sidebar-project-select-row">
              <span>Parent</span>
              <select
                value={project.parentId ?? ''}
                onChange={(event: ChangeEvent<HTMLSelectElement>) =>
                  runStoreAction(() => moveProject(project.id, event.target.value || null))
                }
              >
                <option value="">Root</option>
                {eligibleParentProjects.map((parent) => (
                  <option key={parent.id} value={parent.id}>
                    {parent.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="sidebar-project-select-row">
              <span>Add thread</span>
              <select
                value=""
                onChange={(event: ChangeEvent<HTMLSelectElement>) => {
                  addMember(project.id, event.target.value)
                }}
              >
                <option value="">Choose thread...</option>
                {availableChats.map((chat) => (
                  <option key={chat.appChatId} value={chat.appChatId}>
                    {chatOptionLabel(chat)}
                  </option>
                ))}
              </select>
            </label>
            <label className="sidebar-project-select-row">
              <span>Home workspace</span>
              <select
                value={workProfile?.preferredWorkspaceId ?? ''}
                onChange={(event: ChangeEvent<HTMLSelectElement>) => {
                  runProfileUpdate(project.id, {
                    preferredWorkspaceId: event.target.value || null
                  })
                }}
                aria-label={`Preferred workspace for ${project.name} home drafts`}
              >
                <option value="">General (no workspace)</option>
                {workspaces.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>
                    {workspace.displayName}
                  </option>
                ))}
              </select>
            </label>
            <label className="sidebar-project-brief-row">
              <span>Brief</span>
              {/* Uncontrolled + keyed by project so switching projects resets
                  the draft; the durable write happens on blur, only when the
                  text actually changed. */}
              <textarea
                key={project.id}
                className="sidebar-project-brief-input"
                rows={3}
                defaultValue={workProfile?.brief ?? ''}
                placeholder="What this project is about, for humans first. Never sent to agents automatically."
                aria-label={`Brief for ${project.name}`}
                onBlur={(event) => {
                  const nextBrief = event.target.value.trim()
                  const currentBrief = workProfile?.brief ?? ''
                  if (nextBrief === currentBrief.trim()) return
                  runProfileUpdate(project.id, { brief: nextBrief ? nextBrief : null })
                }}
              />
            </label>
            <div className="sidebar-project-references">
              <div className="sidebar-project-references-header">
                <span className="sidebar-project-references-title">
                  References
                  {referenceAttentionCount > 0 && (
                    <span
                      className="sidebar-project-references-attention"
                      title={`${referenceAttentionCount} reference${
                        referenceAttentionCount === 1 ? '' : 's'
                      } need attention — open the Library to verify`}
                    >
                      {referenceAttentionCount}
                    </span>
                  )}
                </span>
                <span className="sidebar-project-references-actions">
                  {onOpenReferencesLibrary && (
                    <button
                      type="button"
                      className="sidebar-project-icon-button sidebar-project-open-library"
                      onClick={() => onOpenReferencesLibrary(project.id)}
                      title="Open reference library"
                      aria-label={`Open ${project.name} reference library`}
                    >
                      Library
                    </button>
                  )}
                  <button
                    type="button"
                    className="sidebar-project-icon-button"
                    onClick={() => addReferenceFromPicker(project.id, 'file')}
                    title="Add file reference"
                    aria-label={`Add file reference to ${project.name}`}
                  >
                    + File
                  </button>
                  <button
                    type="button"
                    className="sidebar-project-icon-button"
                    onClick={() => addReferenceFromPicker(project.id, 'folder')}
                    title="Add folder reference"
                    aria-label={`Add folder reference to ${project.name}`}
                  >
                    + Folder
                  </button>
                  <button
                    type="button"
                    className="sidebar-project-icon-button"
                    onClick={() => addLinkReference(project.id)}
                    title="Add link reference"
                    aria-label={`Add link reference to ${project.name}`}
                  >
                    + Link
                  </button>
                  <button
                    type="button"
                    className="sidebar-project-icon-button"
                    onClick={() => addConnectorReference(project.id)}
                    title="Add GitHub reference"
                    aria-label={`Add GitHub reference to ${project.name}`}
                  >
                    + GitHub
                  </button>
                </span>
              </div>
              {referencesForProject.length === 0 ? (
                <span className="sidebar-project-references-empty">
                  Catalogue the files, folders, and links that matter to this project.
                  References grant no access.
                </span>
              ) : (
                referencesForProject.map((reference) => {
                  const presentation = projectReferencePresentation(reference)
                  return (
                    <div
                      key={reference.id}
                      className={`sidebar-project-reference-row ${
                        reference.contextPolicy === 'off' ? 'is-off' : ''
                      }`}
                      title={reference.locator}
                    >
                    <span className={`sidebar-project-reference-kind kind-${presentation.kind}`}>
                      {presentation.label}
                    </span>
                    <span className="sidebar-project-reference-title">{reference.title}</span>
                    {reference.lastVerified && (
                      <span
                        className={`sidebar-project-reference-dot ${reference.lastVerified.status}`}
                        title={`${
                          reference.lastVerified.status === 'ok' ? 'Available' : 'Missing'
                        } when last verified${
                          reference.lastVerified.revision
                            ? ` · revision ${reference.lastVerified.revision.slice(0, 12)}`
                            : ''
                        }`}
                      />
                    )}
                    <span className="sidebar-project-reference-actions">
                      {reference.kind !== 'url' && (
                        <button
                          type="button"
                          className="sidebar-project-icon-button"
                          onClick={() =>
                            runReferenceAction(() => verifyProjectReference(reference.id))
                          }
                          title="Verify reference"
                          aria-label={`Verify ${reference.title}`}
                        >
                          ✓
                        </button>
                      )}
                      <button
                        type="button"
                        className="sidebar-project-icon-button"
                        onClick={() =>
                          runReferenceAction(() =>
                            updateProjectReference(reference.id, {
                              contextPolicy:
                                reference.contextPolicy === 'off' ? 'available' : 'off'
                            })
                          )
                        }
                        title={
                          reference.contextPolicy === 'off'
                            ? 'Include in library (Available)'
                            : 'Exclude from library (Off)'
                        }
                        aria-pressed={reference.contextPolicy === 'off'}
                        aria-label={`${
                          reference.contextPolicy === 'off' ? 'Include' : 'Exclude'
                        } ${reference.title}`}
                      >
                        Off
                      </button>
                      <button
                        type="button"
                        className="sidebar-project-icon-button danger"
                        onClick={() =>
                          runReferenceAction(() => removeProjectReference(reference.id))
                        }
                        title="Remove reference"
                        aria-label={`Remove ${reference.title}`}
                      >
                        -
                      </button>
                    </span>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        )}

        {memberChats.length > 0 && (
          <div
            className="sidebar-project-members"
            {...getProjectThreadListDropProps(project.id, orderedMemberChats)}
          >
            {memberChats.map((chat) => renderChatRow(chat, project))}
          </div>
        )}
        {expanded && childRows.some(Boolean) && (
          <div className="sidebar-project-children">{childRows}</div>
        )}
      </div>
    )
  }

  return (
    <section className="sidebar-projects-view" aria-label="Projects">
      {!embedded && (
        <ActiveRunsSection
          chats={activeRunChats || chats}
          currentChat={currentChat}
          runningChatIds={runningChatIds}
          surface="work"
          workChatIds={workChatIds}
          onSelectChat={onSelectChat}
          onOpenChatPopout={onOpenChatPopout}
          onAddRunQueueJobToWorkspaceBoard={onAddRunQueueJobToWorkspaceBoard}
        />
      )}
      <div className="sidebar-section-header sidebar-projects-header">
        <button
          type="button"
          className="sidebar-section-header-toggle"
          disabled={!embedded}
          onClick={embedded?.onToggleCollapsed}
          aria-expanded={embedded ? !embedded.collapsed : undefined}
          title={embedded ? (embedded.collapsed ? 'Expand Projects' : 'Collapse Projects') : undefined}
        >
          <ProjectChevron isExpanded={!embedded?.collapsed} />
          <h4 className="sidebar-section-title">Projects</h4>
          {embedded && liveProjects.length > 0 && (
            <span className="sidebar-section-count">{liveProjects.length}</span>
          )}
        </button>
        <button
          type="button"
          className="sidebar-section-header-action sidebar-project-create"
          onClick={() => startProjectDraft(null)}
          title="New project"
          aria-label="New project"
        >
          +
        </button>
      </div>

      {embedded?.collapsed && !projectDraft ? null : (
        <>
      {renderProjectDraftForm()}

      {liveProjects.length === 0 && archivedSubtreeRoots.length === 0 ? (
        <div className="sidebar-empty-state sidebar-project-empty">
          <strong>No projects yet</strong>
          <span>Create a project to group threads across workspaces, providers, or folders.</span>
          {!projectDraft && (
            <button type="button" className="sidebar-project-create-large" onClick={() => startProjectDraft(null)}>
              New project
            </button>
          )}
        </div>
      ) : isSearchActive && visibleNodeIds.size === 0 ? (
        <div className="sidebar-empty-state">
          <strong>No project matches</strong>
          <span>Try a project name, provider, or thread title.</span>
        </div>
      ) : (
        <div className="sidebar-project-tree">{projectTree.map((node) => renderNode(node))}</div>
      )}

      {archivedSubtreeRoots.length > 0 && !isSearchActive && (
        <div className="sidebar-project-archived-section">
          <button
            type="button"
            className="sidebar-project-archived-toggle"
            onClick={() => setShowArchivedProjects((current) => !current)}
            aria-expanded={showArchivedProjects}
          >
            <ProjectChevron isExpanded={showArchivedProjects} />
            Archived ({archivedSubtreeRoots.length})
          </button>
          {showArchivedProjects && (
            <div className="sidebar-project-archived-list">
              {archivedSubtreeRoots.map((project) => (
                <div key={project.id} className="sidebar-project-archived-row" title={project.name}>
                  <span className="sidebar-project-archived-name">{project.name}</span>
                  <button
                    type="button"
                    className="sidebar-project-icon-button"
                    onClick={() => runStoreAction(() => setProjectArchived(project.id, false))}
                    title="Restore project"
                    aria-label={`Restore ${project.name}`}
                  >
                    Restore
                  </button>
                  <button
                    type="button"
                    className="sidebar-project-icon-button danger"
                    onClick={() => runStoreAction(() => { deleteProject(project.id) })}
                    title="Delete archived project"
                    aria-label={`Delete ${project.name}`}
                  >
                    x
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
        </>
      )}
    </section>
  )
}
