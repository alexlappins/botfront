import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { useOutletContext } from "react-router-dom"
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronRight,
  Folder,
  Hash,
  History,
  Loader2,
  Plus,
  Rocket,
  Shield,
  Trash2,
  Volume2,
  X,
} from "lucide-react"
import {
  createTemplateCategory,
  createTemplateChannel,
  createTemplateRole,
  deleteTemplateCategory,
  deleteTemplateChannel,
  deleteTemplateRole,
  devDeployTargets,
  devTemplateReorder,
  devTemplatePublish,
  devTemplateRestore,
  devTemplateTestDeploy,
  devTemplateValidate,
  devTemplateVersions,
  getServerTemplate,
  updateTemplateCategory,
  updateTemplateChannel,
  updateTemplateRole,
  type DevMe,
  type DevTemplateVersion,
  type DevValidationIssue,
  type ServerTemplateDetail,
  type TemplateChannel,
  type TemplateRole,
} from "@/lib/api"
import { cn } from "@/lib/utils"

/** Permissions worth a column in the matrix — the full 50-bit list is noise. */
const PERMISSIONS: { key: string; label: string; bit: bigint }[] = [
  { key: "view", label: "View channel", bit: 1n << 10n },
  { key: "send", label: "Send messages", bit: 1n << 11n },
  { key: "history", label: "Read history", bit: 1n << 16n },
  { key: "react", label: "Add reactions", bit: 1n << 6n },
  { key: "attach", label: "Attach files", bit: 1n << 15n },
  { key: "embed", label: "Embed links", bit: 1n << 14n },
  { key: "manage", label: "Manage messages", bit: 1n << 13n },
  { key: "connect", label: "Connect", bit: 1n << 20n },
  { key: "speak", label: "Speak", bit: 1n << 21n },
  { key: "mentionAll", label: "Mention @everyone", bit: 1n << 17n },
]

type Selection =
  | { kind: "category"; id: string }
  | { kind: "channel"; id: string }
  | { kind: "role"; id: string }
  | null

type SaveState = "saved" | "dirty" | "saving"

export function DevTemplateEditorPage() {
  const { id = "" } = useParams()
  const me = useOutletContext<DevMe>()
  const [template, setTemplate] = useState<ServerTemplateDetail | null>(null)
  const [selection, setSelection] = useState<Selection>(null)
  const [issues, setIssues] = useState<DevValidationIssue[] | null>(null)
  const [versions, setVersions] = useState<DevTemplateVersion[] | null>(null)
  const [panel, setPanel] = useState<"none" | "versions" | "deploy">("none")
  const [saveState, setSaveState] = useState<SaveState>("saved")
  const [error, setError] = useState<string | null>(null)
  const [dragged, setDragged] = useState<{ kind: "channel" | "category"; id: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await getServerTemplate(id)
      setTemplate(data)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load template")
    }
  }, [id])

  useEffect(() => {
    void load()
  }, [load])

  const revalidate = useCallback(async () => {
    try {
      setIssues((await devTemplateValidate(id)).issues)
    } catch {
      /* validation is advisory — never block the editor on it */
    }
  }, [id])

  useEffect(() => {
    if (template) void revalidate()
  }, [template, revalidate])

  /** Every mutation goes through here so the dirty indicator stays honest. */
  const mutate = useCallback(
    async (fn: () => Promise<unknown>) => {
      setSaveState("saving")
      setError(null)
      try {
        await fn()
        await load()
        setSaveState("saved")
      } catch (e) {
        setError(e instanceof Error ? e.message : "Save failed")
        setSaveState("dirty")
      }
    },
    [load],
  )

  const categories = useMemo(
    () => [...(template?.categories ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    [template],
  )
  const channels = useMemo(
    () => [...(template?.channels ?? [])].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    [template],
  )
  const roles = useMemo(
    () => [...(template?.roles ?? [])].sort((a, b) => (b.position ?? 0) - (a.position ?? 0)),
    [template],
  )

  const errorCount = issues?.filter((i) => i.severity === "error").length ?? 0

  async function handleDrop(targetCategoryName: string | null, beforeChannelId?: string) {
    if (!dragged || dragged.kind !== "channel" || !template) return
    const moving = channels.find((c) => c.id === dragged.id)
    if (!moving) return

    // Rebuild positions for the destination category in one request — half a
    // reorder saved is worse than none.
    const rest = channels.filter(
      (c) => c.categoryName === targetCategoryName && c.id !== moving.id,
    )
    const insertAt = beforeChannelId ? rest.findIndex((c) => c.id === beforeChannelId) : rest.length
    const ordered = [...rest]
    ordered.splice(insertAt < 0 ? ordered.length : insertAt, 0, moving)

    setDragged(null)
    await mutate(() =>
      devTemplateReorder(id, {
        channels: ordered.map((c, i) => ({
          id: c.id,
          position: i,
          categoryName: targetCategoryName,
        })),
      }),
    )
  }

  if (error && !template) {
    return <p className="text-sm text-red-300">{error}</p>
  }
  if (!template) {
    return <Loader2 className="h-5 w-5 animate-spin text-white/40" />
  }

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to="/dev/templates"
          className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-white/50 hover:bg-white/5"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0">
          <h1 className="dev-title truncate text-base font-semibold text-white">{template.name}</h1>
          <p className="dev-mono text-[10px] text-white/30">{template.id}</p>
        </div>

        <span
          className={cn(
            "ml-2 rounded-full px-2 py-0.5 text-[10px]",
            saveState === "saved"
              ? "bg-emerald-500/15 text-emerald-300"
              : saveState === "saving"
                ? "bg-white/10 text-white/60"
                : "bg-amber-500/15 text-amber-300",
          )}
        >
          {saveState === "saved" ? "all changes saved" : saveState === "saving" ? "saving…" : "unsaved"}
        </span>

        <div className="ml-auto flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setPanel("versions")
              void devTemplateVersions(id).then(setVersions)
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/70 hover:bg-white/5"
          >
            <History className="h-3 w-3" />
            Versions
          </button>
          {me.capabilities.write && (
            <>
              <button
                type="button"
                onClick={() => setPanel("deploy")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/70 hover:bg-white/5"
              >
                <Rocket className="h-3 w-3" />
                Test deploy
              </button>
              <button
                type="button"
                disabled={errorCount > 0}
                title={errorCount > 0 ? "Fix validation errors first" : "Publish a new version"}
                onClick={() => {
                  const note = prompt("Version note (optional):") ?? ""
                  void mutate(async () => {
                    const res = await devTemplatePublish(id, note)
                    alert(`Published v${res.version}`)
                  })
                }}
                className="rounded-lg bg-[#7c83f7] px-3 py-1.5 text-xs font-semibold text-[#0b0b14] disabled:opacity-40"
              >
                Publish version
              </button>
            </>
          )}
        </div>
      </div>

      {error && <p className="text-sm text-red-300">{error}</p>}

      {/* Validation strip */}
      {issues && issues.length > 0 && (
        <ValidationStrip issues={issues} onJump={(issue) => jumpTo(issue, setSelection)} />
      )}

      {/* Three columns */}
      <div className="grid gap-3 lg:grid-cols-[260px_1fr_300px]">
        <StructureTree
          categories={categories}
          channels={channels}
          roles={roles}
          selection={selection}
          onSelect={setSelection}
          canWrite={me.capabilities.write}
          onDragStart={(kind, dragId) => setDragged({ kind, id: dragId })}
          onDropInCategory={handleDrop}
          onAdd={async (kind) => {
            const name = prompt(`New ${kind} name:`)
            if (!name?.trim()) return
            await mutate(() => {
              if (kind === "category") {
                return createTemplateCategory(id, { name: name.trim(), position: categories.length })
              }
              if (kind === "role") {
                return createTemplateRole(id, { name: name.trim(), position: roles.length })
              }
              return createTemplateChannel(id, { name: name.trim(), position: channels.length })
            })
          }}
        />

        <ElementEditor
          template={template}
          selection={selection}
          roles={roles}
          canWrite={me.capabilities.write}
          onSave={(fn) => void mutate(fn)}
          onDeleted={() => setSelection(null)}
          templateId={id}
        />

        <LivePreview categories={categories} channels={channels} roles={roles} />
      </div>

      {panel === "versions" && (
        <VersionsPanel
          versions={versions}
          canWrite={me.capabilities.write}
          onClose={() => setPanel("none")}
          onRestore={(versionId) =>
            void mutate(async () => {
              await devTemplateRestore(id, versionId)
              setPanel("none")
            })
          }
        />
      )}

      {panel === "deploy" && (
        <TestDeployPanel templateId={id} onClose={() => setPanel("none")} />
      )}
    </div>
  )
}

function jumpTo(issue: DevValidationIssue, setSelection: (s: Selection) => void) {
  if (!issue.targetId) return
  if (issue.target === "category") setSelection({ kind: "category", id: issue.targetId })
  else if (issue.target === "channel") setSelection({ kind: "channel", id: issue.targetId })
  else if (issue.target === "role") setSelection({ kind: "role", id: issue.targetId })
}

// ── Column 1: structure tree ──────────────────────────────

function StructureTree({
  categories,
  channels,
  roles,
  selection,
  onSelect,
  canWrite,
  onAdd,
  onDragStart,
  onDropInCategory,
}: {
  categories: ServerTemplateDetail["categories"]
  channels: TemplateChannel[]
  roles: TemplateRole[]
  selection: Selection
  onSelect: (s: Selection) => void
  canWrite: boolean
  onAdd: (kind: "category" | "channel" | "role") => void
  onDragStart: (kind: "channel" | "category", id: string) => void
  onDropInCategory: (categoryName: string | null, beforeChannelId?: string) => void
}) {
  const uncategorised = channels.filter((c) => !c.categoryName)

  return (
    <div className="dev-card max-h-[70vh] space-y-3 overflow-y-auto p-3">
      <TreeSection
        title="Structure"
        onAdd={canWrite ? () => onAdd("category") : undefined}
        addLabel="category"
      >
        {categories.map((cat) => (
          <div key={cat.id}>
            <button
              type="button"
              onClick={() => onSelect({ kind: "category", id: cat.id })}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => onDropInCategory(cat.name)}
              className={cn(
                "flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[11px] uppercase tracking-wider",
                selection?.kind === "category" && selection.id === cat.id
                  ? "bg-[#7c83f7]/15 text-white"
                  : "text-white/45 hover:bg-white/5",
              )}
            >
              <Folder className="h-3 w-3 shrink-0" />
              <span className="truncate">{cat.name}</span>
            </button>
            <div className="ml-3 border-l border-white/5 pl-1.5">
              {channels
                .filter((c) => c.categoryName === cat.name)
                .map((ch) => (
                  <ChannelNode
                    key={ch.id}
                    channel={ch}
                    selected={selection?.kind === "channel" && selection.id === ch.id}
                    canWrite={canWrite}
                    onSelect={() => onSelect({ kind: "channel", id: ch.id })}
                    onDragStart={() => onDragStart("channel", ch.id)}
                    onDrop={() => onDropInCategory(cat.name, ch.id)}
                  />
                ))}
            </div>
          </div>
        ))}

        {uncategorised.length > 0 && (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => onDropInCategory(null)}
            className="mt-1"
          >
            <p className="px-2 py-1 text-[11px] uppercase tracking-wider text-white/25">
              No category
            </p>
            {uncategorised.map((ch) => (
              <ChannelNode
                key={ch.id}
                channel={ch}
                selected={selection?.kind === "channel" && selection.id === ch.id}
                canWrite={canWrite}
                onSelect={() => onSelect({ kind: "channel", id: ch.id })}
                onDragStart={() => onDragStart("channel", ch.id)}
                onDrop={() => onDropInCategory(null, ch.id)}
              />
            ))}
          </div>
        )}
      </TreeSection>

      <TreeSection
        title="Channels"
        onAdd={canWrite ? () => onAdd("channel") : undefined}
        addLabel="channel"
      />

      <TreeSection title="Roles" onAdd={canWrite ? () => onAdd("role") : undefined} addLabel="role">
        {roles.map((role) => (
          <button
            key={role.id}
            type="button"
            onClick={() => onSelect({ kind: "role", id: role.id })}
            className={cn(
              "flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs",
              selection?.kind === "role" && selection.id === role.id
                ? "bg-[#7c83f7]/15 text-white"
                : "text-white/60 hover:bg-white/5",
            )}
          >
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ background: role.color ? `#${role.color.toString(16).padStart(6, "0")}` : "#99aab5" }}
            />
            <span className="truncate">{role.name}</span>
          </button>
        ))}
      </TreeSection>
    </div>
  )
}

function TreeSection({
  title,
  onAdd,
  addLabel,
  children,
}: {
  title: string
  onAdd?: () => void
  addLabel?: string
  children?: React.ReactNode
}) {
  return (
    <div>
      <div className="mb-1 flex items-center gap-1">
        <p className="text-[10px] uppercase tracking-wider text-white/35">{title}</p>
        {onAdd && (
          <button
            type="button"
            onClick={onAdd}
            title={`Add ${addLabel}`}
            className="ml-auto grid h-5 w-5 place-items-center rounded text-white/35 hover:bg-white/5 hover:text-white"
          >
            <Plus className="h-3 w-3" />
          </button>
        )}
      </div>
      {children}
    </div>
  )
}

function ChannelNode({
  channel,
  selected,
  canWrite,
  onSelect,
  onDragStart,
  onDrop,
}: {
  channel: TemplateChannel
  selected: boolean
  canWrite: boolean
  onSelect: () => void
  onDragStart: () => void
  onDrop: () => void
}) {
  const Icon = channel.type === 2 ? Volume2 : Hash
  return (
    <button
      type="button"
      draggable={canWrite}
      onDragStart={onDragStart}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.stopPropagation()
        onDrop()
      }}
      onClick={onSelect}
      className={cn(
        "flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs",
        selected ? "bg-[#7c83f7]/15 text-white" : "text-white/60 hover:bg-white/5",
        canWrite && "cursor-grab",
      )}
    >
      <Icon className="h-3 w-3 shrink-0 text-white/30" />
      <span className="truncate">{channel.name}</span>
    </button>
  )
}

// ── Column 2: element editor ──────────────────────────────

function ElementEditor({
  template,
  templateId,
  selection,
  roles,
  canWrite,
  onSave,
  onDeleted,
}: {
  template: ServerTemplateDetail
  templateId: string
  selection: Selection
  roles: TemplateRole[]
  canWrite: boolean
  onSave: (fn: () => Promise<unknown>) => void
  onDeleted: () => void
}) {
  if (!selection) {
    return (
      <div className="dev-card grid min-h-[300px] place-items-center p-6 text-center">
        <div>
          <ChevronRight className="mx-auto h-5 w-5 text-white/20" />
          <p className="mt-2 text-xs text-white/35">
            Pick a category, channel or role on the left to edit it.
          </p>
        </div>
      </div>
    )
  }

  if (selection.kind === "category") {
    const category = template.categories.find((c) => c.id === selection.id)
    if (!category) return null
    return (
      <Editor title="Category" onDelete={canWrite ? () => onSave(async () => { await deleteTemplateCategory(templateId, category.id); onDeleted() }) : undefined}>
        <Field label="Name">
          <TextInput
            value={category.name}
            disabled={!canWrite}
            onCommit={(name) => onSave(() => updateTemplateCategory(templateId, category.id, { name }))}
          />
        </Field>
        <Field label="Position">
          <TextInput
            value={String(category.position)}
            disabled={!canWrite}
            onCommit={(v) =>
              onSave(() => updateTemplateCategory(templateId, category.id, { position: Number(v) || 0 }))
            }
          />
        </Field>
      </Editor>
    )
  }

  if (selection.kind === "channel") {
    const channel = template.channels.find((c) => c.id === selection.id)
    if (!channel) return null
    return (
      <Editor
        title="Channel"
        onDelete={canWrite ? () => onSave(async () => { await deleteTemplateChannel(templateId, channel.id); onDeleted() }) : undefined}
      >
        <Field label="Name">
          <TextInput
            value={channel.name}
            disabled={!canWrite}
            onCommit={(name) => onSave(() => updateTemplateChannel(templateId, channel.id, { name }))}
          />
        </Field>
        <Field label="Type">
          <select
            value={channel.type ?? 0}
            disabled={!canWrite}
            onChange={(e) =>
              onSave(() => updateTemplateChannel(templateId, channel.id, { type: Number(e.target.value) }))
            }
            className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none"
          >
            <option value={0}>Text</option>
            <option value={2}>Voice</option>
            <option value={5}>Announcement</option>
            <option value={15}>Forum</option>
          </select>
        </Field>
        <Field label="Category">
          <select
            value={channel.categoryName ?? ""}
            disabled={!canWrite}
            onChange={(e) =>
              onSave(() =>
                updateTemplateChannel(templateId, channel.id, {
                  categoryName: e.target.value,
                }),
              )
            }
            className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none"
          >
            <option value="">— none —</option>
            {template.categories.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Topic">
          <TextInput
            value={channel.topic ?? ""}
            disabled={!canWrite}
            onCommit={(topic) => onSave(() => updateTemplateChannel(templateId, channel.id, { topic }))}
          />
        </Field>

        <PermissionMatrix
          roles={roles}
          channel={channel}
          disabled={!canWrite}
          onChange={(overwrites) =>
            onSave(() =>
              updateTemplateChannel(templateId, channel.id, { permissionOverwrites: overwrites }),
            )
          }
        />
      </Editor>
    )
  }

  const role = template.roles.find((r) => r.id === selection.id)
  if (!role) return null
  return (
    <Editor
      title="Role"
      onDelete={canWrite ? () => onSave(async () => { await deleteTemplateRole(templateId, role.id); onDeleted() }) : undefined}
    >
      <p className="mb-2 rounded-lg border border-white/5 bg-white/[0.02] px-2 py-1.5 text-[10px] text-white/40">
        Roles are matched by NAME until the template is deployed — renaming one here also has to be
        renamed everywhere it is referenced (channel overwrites, reaction roles).
      </p>
      <Field label="Name">
        <TextInput
          value={role.name}
          disabled={!canWrite}
          onCommit={(name) => onSave(() => updateTemplateRole(templateId, role.id, { name }))}
        />
      </Field>
      <Field label="Colour">
        <input
          type="color"
          disabled={!canWrite}
          value={`#${(role.color ?? 0).toString(16).padStart(6, "0")}`}
          onChange={(e) =>
            onSave(() =>
              updateTemplateRole(templateId, role.id, {
                color: parseInt(e.target.value.slice(1), 16),
              }),
            )
          }
          className="h-9 w-16 rounded border border-white/10 bg-transparent"
        />
      </Field>
      <Field label="Position">
        <TextInput
          value={String(role.position)}
          disabled={!canWrite}
          onCommit={(v) =>
            onSave(() => updateTemplateRole(templateId, role.id, { position: Number(v) || 0 }))
          }
        />
      </Field>
      <div className="flex gap-4 py-1">
        <Toggle
          label="Hoist"
          checked={Boolean(role.hoist)}
          disabled={!canWrite}
          onChange={(hoist) => onSave(() => updateTemplateRole(templateId, role.id, { hoist }))}
        />
        <Toggle
          label="Mentionable"
          checked={Boolean(role.mentionable)}
          disabled={!canWrite}
          onChange={(mentionable) =>
            onSave(() => updateTemplateRole(templateId, role.id, { mentionable }))
          }
        />
      </div>
      <Field label="Permissions">
        <RolePermissionGrid
          value={role.permissions ?? "0"}
          disabled={!canWrite}
          onChange={(permissions) =>
            onSave(() => updateTemplateRole(templateId, role.id, { permissions }))
          }
        />
      </Field>
    </Editor>
  )
}

function Editor({
  title,
  children,
  onDelete,
}: {
  title: string
  children: React.ReactNode
  onDelete?: () => void
}) {
  return (
    <div className="dev-card space-y-3 p-4">
      <div className="flex items-center gap-2">
        <h2 className="dev-title text-sm font-semibold text-white">{title}</h2>
        {onDelete && (
          <button
            type="button"
            onClick={() => confirm("Delete this element?") && onDelete()}
            className="ml-auto grid h-7 w-7 place-items-center rounded-lg text-white/35 hover:bg-red-500/10 hover:text-red-400"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      {children}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] text-white/50">{label}</span>
      {children}
    </label>
  )
}

/** Commits on blur/Enter — one PATCH per edit, not one per keystroke. */
function TextInput({
  value,
  onCommit,
  disabled,
}: {
  value: string
  onCommit: (v: string) => void
  disabled?: boolean
}) {
  const [draft, setDraft] = useState(value)
  const initial = useRef(value)
  useEffect(() => {
    setDraft(value)
    initial.current = value
  }, [value])
  return (
    <input
      value={draft}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== initial.current && onCommit(draft)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      className="w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-[#7c83f7]/60 disabled:opacity-50"
    />
  )
}

function Toggle({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-xs text-white/60">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-[#7c83f7]"
      />
      {label}
    </label>
  )
}

/**
 * Role × permission grid with allow / deny / inherit, instead of the raw
 * bitfield the API stores (ТЗ этап 4).
 */
function PermissionMatrix({
  roles,
  channel,
  disabled,
  onChange,
}: {
  roles: TemplateRole[]
  channel: TemplateChannel
  disabled?: boolean
  onChange: (overwrites: { roleName: string; allow: string; deny: string }[]) => void
}) {
  const overwrites = channel.permissionOverwrites ?? []
  const rows = ["@everyone", ...roles.map((r) => r.name)]

  function stateOf(roleName: string, bit: bigint): "allow" | "deny" | "inherit" {
    const ow = overwrites.find((o) => o.roleName === roleName)
    if (!ow) return "inherit"
    if ((BigInt(ow.allow || "0") & bit) !== 0n) return "allow"
    if ((BigInt(ow.deny || "0") & bit) !== 0n) return "deny"
    return "inherit"
  }

  function cycle(roleName: string, bit: bigint) {
    const current = stateOf(roleName, bit)
    const next = current === "inherit" ? "allow" : current === "allow" ? "deny" : "inherit"
    const others = overwrites.filter((o) => o.roleName !== roleName)
    const existing = overwrites.find((o) => o.roleName === roleName)
    let allow = BigInt(existing?.allow || "0")
    let deny = BigInt(existing?.deny || "0")

    allow &= ~bit
    deny &= ~bit
    if (next === "allow") allow |= bit
    if (next === "deny") deny |= bit

    const updated = [...others]
    // Drop the overwrite entirely when nothing is set — an empty overwrite is
    // meaningless to Discord and only clutters the template.
    if (allow !== 0n || deny !== 0n) {
      updated.push({ roleName, allow: allow.toString(), deny: deny.toString() })
    }
    onChange(updated)
  }

  return (
    <div className="space-y-1">
      <p className="text-[11px] text-white/50">Channel permissions</p>
      <div className="overflow-x-auto rounded-lg border border-white/5">
        <table className="w-full min-w-[520px] text-[11px]">
          <thead>
            <tr className="text-white/35">
              <th className="px-2 py-1.5 text-left font-medium">Role</th>
              {PERMISSIONS.map((p) => (
                <th key={p.key} className="px-1 py-1.5 text-center font-medium" title={p.label}>
                  {p.label.split(" ")[0]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((roleName) => (
              <tr key={roleName} className="border-t border-white/5">
                <td className="max-w-[110px] truncate px-2 py-1 text-white/70">{roleName}</td>
                {PERMISSIONS.map((p) => {
                  const state = stateOf(roleName, p.bit)
                  return (
                    <td key={p.key} className="px-1 py-1 text-center">
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => cycle(roleName, p.bit)}
                        title={`${roleName} · ${p.label}: ${state}`}
                        className={cn(
                          "grid h-5 w-5 place-items-center rounded",
                          state === "allow"
                            ? "bg-emerald-500/20 text-emerald-400"
                            : state === "deny"
                              ? "bg-red-500/20 text-red-400"
                              : "bg-white/5 text-white/20",
                        )}
                      >
                        {state === "allow" ? "✓" : state === "deny" ? "✕" : "/"}
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[10px] text-white/30">Click a cell to cycle: inherit → allow → deny.</p>
    </div>
  )
}

/** Same idea for the role's own global permission bitfield. */
function RolePermissionGrid({
  value,
  onChange,
  disabled,
}: {
  value: string
  onChange: (v: string) => void
  disabled?: boolean
}) {
  const bits = BigInt(value || "0")
  return (
    <div className="flex flex-wrap gap-1">
      {PERMISSIONS.map((p) => {
        const on = (bits & p.bit) !== 0n
        return (
          <button
            key={p.key}
            type="button"
            disabled={disabled}
            onClick={() => onChange(((on ? bits & ~p.bit : bits | p.bit)).toString())}
            className={cn(
              "rounded-md border px-2 py-1 text-[10px]",
              on
                ? "border-[#7c83f7] bg-[#7c83f7]/15 text-white"
                : "border-white/10 text-white/40 hover:bg-white/5",
            )}
          >
            {p.label}
          </button>
        )
      })}
    </div>
  )
}

// ── Column 3: live preview ────────────────────────────────

function LivePreview({
  categories,
  channels,
  roles,
}: {
  categories: ServerTemplateDetail["categories"]
  channels: TemplateChannel[]
  roles: TemplateRole[]
}) {
  const uncategorised = channels.filter((c) => !c.categoryName)
  return (
    <div className="dev-card max-h-[70vh] overflow-y-auto p-3">
      <p className="mb-2 text-[10px] uppercase tracking-wider text-white/35">Discord preview</p>
      <div className="rounded-xl bg-[#2b2d31] p-2">
        {categories.map((cat) => (
          <div key={cat.id} className="mb-2">
            <p className="px-1 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#949ba4]">
              {cat.name}
            </p>
            {channels
              .filter((c) => c.categoryName === cat.name)
              .map((ch) => (
                <PreviewChannel key={ch.id} channel={ch} />
              ))}
          </div>
        ))}
        {uncategorised.map((ch) => (
          <PreviewChannel key={ch.id} channel={ch} />
        ))}
      </div>

      <p className="mb-1 mt-3 text-[10px] uppercase tracking-wider text-white/35">Roles</p>
      <div className="rounded-xl bg-[#2b2d31] p-2">
        {roles.map((r) => (
          <p
            key={r.id}
            className="px-1 py-0.5 text-xs"
            style={{ color: r.color ? `#${r.color.toString(16).padStart(6, "0")}` : "#dbdee1" }}
          >
            {r.name}
          </p>
        ))}
      </div>
    </div>
  )
}

function PreviewChannel({ channel }: { channel: TemplateChannel }) {
  const Icon = channel.type === 2 ? Volume2 : Hash
  return (
    <div className="flex items-center gap-1.5 rounded px-1.5 py-1 text-[#949ba4] hover:bg-white/5">
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate text-xs">{channel.name}</span>
    </div>
  )
}

// ── Validation + panels ───────────────────────────────────

function ValidationStrip({
  issues,
  onJump,
}: {
  issues: DevValidationIssue[]
  onJump: (issue: DevValidationIssue) => void
}) {
  const [open, setOpen] = useState(false)
  const errors = issues.filter((i) => i.severity === "error")
  return (
    <div
      className={cn(
        "dev-card p-3",
        errors.length ? "border-red-500/30" : "border-amber-500/25",
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 text-left"
      >
        {errors.length ? (
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" />
        ) : (
          <Shield className="h-4 w-4 shrink-0 text-amber-300" />
        )}
        <span className="text-xs text-white/75">
          {errors.length
            ? `${errors.length} error(s) block publishing`
            : `${issues.length} warning(s)`}
        </span>
        <ChevronRight className={cn("ml-auto h-3.5 w-3.5 text-white/30", open && "rotate-90")} />
      </button>
      {open && (
        <div className="mt-2 space-y-1">
          {issues.map((issue, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onJump(issue)}
              className="flex w-full items-start gap-2 rounded-md px-2 py-1 text-left text-[11px] hover:bg-white/5"
            >
              <span className={issue.severity === "error" ? "text-red-400" : "text-amber-300"}>
                {issue.severity === "error" ? "✕" : "!"}
              </span>
              <span className="text-white/65">{issue.message}</span>
              {issue.targetName && (
                <span className="dev-mono ml-auto shrink-0 text-white/30">{issue.targetName}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function VersionsPanel({
  versions,
  canWrite,
  onClose,
  onRestore,
}: {
  versions: DevTemplateVersion[] | null
  canWrite: boolean
  onClose: () => void
  onRestore: (versionId: string) => void
}) {
  return (
    <Overlay title="Version history" onClose={onClose}>
      {!versions ? (
        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
      ) : versions.length === 0 ? (
        <p className="text-xs text-white/40">
          No versions yet. Publishing one freezes the current state for buyers.
        </p>
      ) : (
        <div className="space-y-1.5">
          {versions.map((v) => (
            <div key={v.id} className="flex items-center gap-3 rounded-lg border border-white/5 px-3 py-2">
              <span className="dev-mono text-sm text-[#7c83f7]">v{v.version}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs text-white/75">{v.note ?? "no note"}</p>
                <p className="dev-mono text-[10px] text-white/30">
                  {new Date(v.createdAt).toLocaleString()}
                  {v.summary?.channels != null ? ` · ${v.summary.channels} channels` : ""}
                </p>
              </div>
              {canWrite && (
                <button
                  type="button"
                  onClick={() =>
                    confirm(`Restore v${v.version}? Current state is snapshotted first.`) &&
                    onRestore(v.id)
                  }
                  className="rounded-md border border-white/10 px-2 py-1 text-[11px] text-white/65 hover:bg-white/5"
                >
                  Restore
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </Overlay>
  )
}

function TestDeployPanel({ templateId, onClose }: { templateId: string; onClose: () => void }) {
  const [targets, setTargets] = useState<
    { guildId: string; name: string; members: number }[] | null
  >(null)
  const [result, setResult] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void devDeployTargets().then(setTargets).catch(() => setTargets([]))
  }, [])

  async function deploy(guildId: string, name: string) {
    if (!confirm(`Deploy this template to "${name}"? It will create channels and roles there.`)) return
    setBusy(true)
    setResult(null)
    try {
      const report = (await devTemplateTestDeploy(templateId, guildId)) as {
        ok: boolean
        summary?: Record<string, number>
      }
      setResult(
        report.ok
          ? `Deployed: ${Object.entries(report.summary ?? {})
              .filter(([, v]) => v > 0)
              .map(([k, v]) => `${k} ${v}`)
              .join(", ")}`
          : "Deploy reported failure — check the response",
      )
    } catch (e) {
      setResult(e instanceof Error ? e.message : "Deploy failed")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Overlay title="Test deploy" onClose={onClose}>
      <p className="mb-2 text-[11px] text-white/45">
        Pick a server to deploy into — smallest first, so a test server is easy to spot.
      </p>
      {result && (
        <p className="mb-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white/75">
          {result}
        </p>
      )}
      {!targets ? (
        <Loader2 className="h-5 w-5 animate-spin text-white/40" />
      ) : (
        <div className="max-h-[50vh] space-y-1 overflow-y-auto">
          {targets.map((t) => (
            <button
              key={t.guildId}
              type="button"
              disabled={busy}
              onClick={() => void deploy(t.guildId, t.name)}
              className="flex w-full items-center gap-2 rounded-lg border border-white/5 px-3 py-2 text-left text-xs hover:bg-white/5 disabled:opacity-50"
            >
              <span className="min-w-0 flex-1 truncate text-white/80">{t.name}</span>
              <span className="dev-mono text-white/35">{t.members}</span>
              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3 text-white/25" />}
            </button>
          ))}
        </div>
      )}
    </Overlay>
  )
}

function Overlay({
  title,
  children,
  onClose,
}: {
  title: string
  children: React.ReactNode
  onClose: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="dev-root dev-card w-full max-w-lg p-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center gap-2">
          <h2 className="dev-title text-sm font-semibold text-white">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto grid h-7 w-7 place-items-center rounded-lg text-white/40 hover:bg-white/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}
