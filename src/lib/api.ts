/** Базовый URL API. По умолчанию "/api" (тот же origin). Для деплоя на другой домен задать VITE_API_URL, например https://api.example.com/api */
export const API_BASE = import.meta.env.VITE_API_URL ?? "/api"

const fetchOptions: RequestInit = {
  credentials: "include",
  headers: { "Content-Type": "application/json" },
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function throwApiError(res: Response, fallback: string): Promise<never> {
  const data = await res.json().catch(() => ({}))
  const message = typeof data.message === "string" ? data.message : fallback
  throw new ApiError(res.status, message)
}

export type User = {
  id: string
  username: string
  role?: "admin" | "customer"
  discriminator?: string
  avatar?: string
}

export type Guild = {
  id: string
  name: string
  icon: string | null
  permissions: string
  owner: boolean
}

export type Channel = {
  id: string
  name: string
  type: number
}

export type Template = {
  id: string
  guildId: string
  name: string
  title: string | null
  description: string | null
  image: string | null
  createdAt: string
  updatedAt: string
}

export async function getMe(): Promise<User | null> {
  const res = await fetch(`${API_BASE}/auth/me`, { ...fetchOptions, method: "GET" })
  if (res.status === 401) return null
  if (!res.ok) throw new Error("Failed to fetch user")
  return res.json()
}

export async function getGuilds(options?: { forceRefresh?: boolean }): Promise<Guild[]> {
  const qs = options?.forceRefresh ? "?refresh=1" : ""
  const res = await fetch(`${API_BASE}/guilds${qs}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to fetch guilds")
  return res.json()
}

export async function getChannels(guildId: string): Promise<Channel[]> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/channels`, { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch channels")
  return res.json()
}

/** Multipart POST, поле `file`. Нужен публичный PUBLIC_BASE_URL на бэке, иначе url может быть localhost — Discord картинку не откроет. */
export async function uploadFile(file: File, purpose?: string): Promise<{ url: string }> {
  const formData = new FormData()
  formData.append("file", file)
  const res = await fetch(`${API_BASE}/uploads${purpose ? `?purpose=${encodeURIComponent(purpose)}` : ""}`, {
    method: "POST",
    body: formData,
    credentials: "include",
  })
  // 413 usually comes from the reverse proxy (nginx client_max_body_size),
  // whose HTML error page would otherwise surface as a cryptic JSON parse
  // failure — translate it into an actionable message.
  if (res.status === 413) {
    throw new ApiError(413, "File is too large for the server (max upload size). Try a smaller image.")
  }
  if (!res.ok) await throwApiError(res, "File upload error")
  const data = (await res.json()) as { url?: string }
  if (typeof data.url !== "string") throw new Error("Upload response missing url field")
  return { url: data.url }
}

export async function previewTemplateMessage(
  guildId: string,
  body: { channelId: string; content?: string; embedJson?: string; componentsJson?: string }
): Promise<void> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/preview-template-message`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to send preview to channel")
}

export async function sendMessage(
  guildId: string,
  body: { channelId: string; title?: string; description?: string; image?: string }
): Promise<void> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/send`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error("Failed to send message")
}

export async function getTemplates(guildId: string): Promise<Template[]> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/templates`, { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch templates")
  return res.json()
}

export async function getTemplate(guildId: string, templateId: string): Promise<Template> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/templates/${templateId}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch template")
  return res.json()
}

export async function createTemplate(
  guildId: string,
  body: { name: string; title?: string | null; description?: string | null; image?: string | null }
): Promise<Template> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/templates`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error("Failed to create template")
  return res.json()
}

export async function updateTemplate(
  guildId: string,
  templateId: string,
  body: Partial<{ name: string; title: string | null; description: string | null; image: string | null }>
): Promise<Template> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/templates/${templateId}`, {
    ...fetchOptions,
    method: "PATCH",
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error("Failed to update template")
  return res.json()
}

export async function deleteTemplate(guildId: string, templateId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/templates/${templateId}`, {
    ...fetchOptions,
    method: "DELETE",
  })
  if (!res.ok) throw new Error("Failed to delete template")
}

export async function sendFromTemplate(
  guildId: string,
  templateId: string,
  channelId: string
): Promise<void> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/templates/${templateId}/send`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ channelId }),
  })
  if (!res.ok) throw new Error("Failed to send from template")
}

// ——— Логи ———
export type LogsType = "joinLeave" | "messages" | "moderation" | "channel" | "banKick"

export type GuildLogs = {
  joinLeave?: string | null
  messages?: string | null
  moderation?: string | null
  channel?: string | null
  banKick?: string | null
}

export async function getLogs(guildId: string): Promise<GuildLogs> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/logs`, { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch logs")
  return res.json()
}

export async function updateLogsChannel(
  guildId: string,
  body: { type: LogsType; channelId: string | null }
): Promise<GuildLogs> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/logs`, {
    ...fetchOptions,
    method: "PATCH",
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error("Failed to update logs")
  return res.json()
}

export type LogEvent = {
  id: string
  guildId: string
  type: LogsType
  kind: string
  payload: Record<string, unknown>
  createdAt: string
}

export async function getLogEvents(
  guildId: string,
  params?: { limit?: number; before?: string }
): Promise<{ events: LogEvent[] }> {
  const sp = new URLSearchParams()
  if (params?.limit != null) sp.set("limit", String(params.limit))
  if (params?.before != null) sp.set("before", params.before)
  const q = sp.toString()
  const url = `${API_BASE}/guilds/${guildId}/logs/events${q ? `?${q}` : ""}`
  const res = await fetch(url, { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch log events")
  return res.json()
}

// ——— Роли по реакции ———
export type GuildRole = { id: string; name: string }

export type ReactionRoleBinding = {
  messageId: string
  channelId?: string
  roles: { emojiKey: string; roleId: string }[]
}

export type ReactionRolesResponse = {
  bindings: ReactionRoleBinding[]
}

export async function getGuildRoles(guildId: string): Promise<GuildRole[]> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/roles`, { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch roles")
  return res.json()
}

export async function getReactionRoles(guildId: string): Promise<ReactionRolesResponse> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/reaction-roles`, { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch reaction roles")
  return res.json()
}

export async function addReactionRoleBinding(
  guildId: string,
  body: { channelId: string; messageId: string; emoji: string; roleId: string }
): Promise<void> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/reaction-roles`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(typeof data.message === "string" ? data.message : "Failed to add binding")
  }
}

export async function removeReactionRole(
  guildId: string,
  body: { messageId: string; emojiKey: string }
): Promise<void> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/reaction-roles/remove`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error("Failed to remove reaction role")
}

// ——— Шаблоны сервера (развёртывание и редактор) ———
export type ServerTemplate = {
  id: string
  name: string
  description: string | null
  /**
   * Ссылка на Discord‑шаблон сервера (если используется развёртывание через нативные шаблоны Discord)
   */
  discordTemplateUrl: string | null
  /** URL иконки сервера (бот установит её при развёртывании) */
  iconUrl: string | null
  /** Включить статистику сервера (4 канала-счётчика) при установке */
  enableServerStats?: boolean
  /** Шаблоны имён для ServerStats — `{count}` заменяется на число */
  statsCategoryName?: string | null
  statsTotalName?: string | null
  statsHumansName?: string | null
  statsBotsName?: string | null
  statsOnlineName?: string | null
  /** Verification: category name to hide from the role */
  verifiedHideCategoryName?: string | null
  /** Verification: role name that won't see the category */
  verifiedHideRoleName?: string | null
  /** Bot modules set up at install (names of channels/roles, like log channels). null = none. */
  modules?: TemplateModules | null
  createdAt: string
}

export type TemplateModules = {
  moderation?: { enabled: boolean; logChannelName: string | null; reportsChannelName: string | null; modRoleNames: string[]; adminRoleNames: string[]; automod: string[] }
  tickets?: {
    enabled: boolean
    panelChannelName: string | null
    logChannelName: string | null
    panelTitle: string
    panelText: string
    panelColor: string
    panelStyle: "buttons" | "menu"
    mode: "thread" | "channel"
    staffRoleNames: string[]
    categories: { emoji: string; name: string; description: string; welcome: string; questions: string[] }[]
    autoClose: boolean
  }
  giveaways?: { enabled: boolean; logChannelName: string | null; managerRoleNames: string[]; channelName: string | null; pingRoleName: string | null; streamTemplate: boolean; streamPrize: string }
  customCommands?: {
    enabled: boolean
    prefix: string
    packs: string[]
    commands: { name: string; description: string; text: string; title: string; color: string; cooldownUser: number }[]
    autoresponses: { trigger: string; mode: "contains" | "word" | "exact" | "starts"; response: string; react: string }[]
  }
  goal?: { enabled: boolean; type: "members" | "boosts" | "messages" | "voice" | "xp"; name: string; target: number; channelName: string | null; rewardMultiplier: number; rewardDays: number }
}

export async function saveTemplateModules(id: string, modules: TemplateModules | null): Promise<ServerTemplate> {
  const res = await fetch(st(id), { ...fetchOptions, method: "PATCH", body: JSON.stringify({ modules }) })
  if (!res.ok) await throwApiError(res, "Failed to save modules")
  return res.json()
}

export type TemplateRole = {
  id: string
  name: string
  color?: number | null
  permissions?: string | null
  position?: number | null
  hoist?: boolean | null
  mentionable?: boolean | null
}

export type TemplateCategory = {
  id: string
  name: string
  position?: number | null
}

export type TemplateChannel = {
  id: string
  name: string
  categoryName?: string | null
  type?: number | null
  topic?: string | null
  position?: number | null
  permissionOverwrites?: Array<{ roleName: string; allow: string; deny: string }> | null
}

export type TemplateMessage = {
  id: string
  channelName: string
  messageOrder?: number | null
  content?: string | null
  embedJson?: string | null
  componentsJson?: string | null
}

export type TemplateReactionRole = {
  id: string
  channelName: string
  messageOrder?: number | null
  emojiKey: string
  roleName: string
}

export type TemplateLogChannel = {
  id: string
  logType: string
  channelName: string
}

export type TemplateEmoji = {
  id: string
  name: string
  imageUrl: string
}

export type TemplateSticker = {
  id: string
  name: string
  tags: string
  imageUrl: string
  description?: string | null
}

export type TemplateCategoryGrant = {
  id: string
  categoryName: string
}

export type TemplateWelcomeVariant = VariantImageFields & {
  id: string
  templateId: string
  role: WelcomeVariantRole
  text: string
  orderIndex: number
  buttonsConfig: WelcomeButton[] | null
}

export type TemplateGoodbyeVariant = VariantImageFields & {
  id: string
  templateId: string
  text: string
  orderIndex: number
}

export type ServerTemplateDetail = ServerTemplate & {
  roles: TemplateRole[]
  categories: TemplateCategory[]
  channels: TemplateChannel[]
  messages: TemplateMessage[]
  reactionRoles: TemplateReactionRole[]
  logChannels: TemplateLogChannel[]
  emojis: TemplateEmoji[]
  stickers: TemplateSticker[]
  categoryGrants?: TemplateCategoryGrant[]
  welcomeVariants?: TemplateWelcomeVariant[]
  goodbyeVariants?: TemplateGoodbyeVariant[]
  // template-level config (mirrors ServerTemplate columns)
  welcomeEnabled?: boolean
  welcomeSendMode?: "channel" | "dm"
  welcomeChannelName?: string | null
  welcomeReturningEnabled?: boolean
  goodbyeEnabled?: boolean
  goodbyeChannelName?: string | null
}

const ST = `${API_BASE}/server-templates`
const st = (id: string) => `${ST}/${id}`

export async function getServerTemplates(): Promise<ServerTemplate[]> {
  const res = await fetch(ST, { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch server templates")
  return res.json()
}

export async function getServerTemplate(id: string): Promise<ServerTemplateDetail> {
  const res = await fetch(st(id), { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch template")
  return res.json()
}

export async function createServerTemplate(body: {
  name: string
  description?: string | null
  discordTemplateUrl?: string | null
  iconUrl?: string | null
}): Promise<ServerTemplate> {
  const res = await fetch(ST, { ...fetchOptions, method: "POST", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to create template")
  return res.json()
}

export async function updateServerTemplate(
  id: string,
  body: {
    name?: string
    description?: string | null
    discordTemplateUrl?: string | null
    iconUrl?: string | null
    enableServerStats?: boolean
    statsCategoryName?: string | null
    statsTotalName?: string | null
    statsHumansName?: string | null
    statsBotsName?: string | null
    statsOnlineName?: string | null
    verifiedHideCategoryName?: string | null
    verifiedHideRoleName?: string | null
    welcomeEnabled?: boolean
    welcomeSendMode?: "channel" | "dm"
    welcomeChannelName?: string | null
    welcomeReturningEnabled?: boolean
    goodbyeEnabled?: boolean
    goodbyeChannelName?: string | null
  }
): Promise<ServerTemplate> {
  const res = await fetch(st(id), { ...fetchOptions, method: "PATCH", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to update template")
  return res.json()
}

export async function deleteServerTemplate(id: string): Promise<void> {
  const res = await fetch(st(id), { ...fetchOptions, method: "DELETE" })
  if (!res.ok) throw new Error("Failed to delete template")
}

// Роли шаблона
export async function getTemplateRoles(templateId: string): Promise<TemplateRole[]> {
  const res = await fetch(`${st(templateId)}/roles`, { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch roles")
  return res.json()
}

export async function createTemplateRole(
  templateId: string,
  body: { name: string; color?: number; permissions?: string; position?: number; hoist?: boolean; mentionable?: boolean }
): Promise<TemplateRole> {
  const res = await fetch(`${st(templateId)}/roles`, { ...fetchOptions, method: "POST", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to create role")
  return res.json()
}

export async function updateTemplateRole(
  templateId: string,
  roleId: string,
  body: Partial<{ name: string; color: number; permissions: string; position: number; hoist: boolean; mentionable: boolean }>
): Promise<TemplateRole> {
  const res = await fetch(`${st(templateId)}/roles/${roleId}`, { ...fetchOptions, method: "PATCH", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to update role")
  return res.json()
}

export async function deleteTemplateRole(templateId: string, roleId: string): Promise<void> {
  const res = await fetch(`${st(templateId)}/roles/${roleId}`, { ...fetchOptions, method: "DELETE" })
  if (!res.ok) throw new Error("Failed to delete role")
}

// Категории
export async function getTemplateCategories(templateId: string): Promise<TemplateCategory[]> {
  const res = await fetch(`${st(templateId)}/categories`, { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch categories")
  return res.json()
}

export async function createTemplateCategory(
  templateId: string,
  body: { name: string; position?: number }
): Promise<TemplateCategory> {
  const res = await fetch(`${st(templateId)}/categories`, { ...fetchOptions, method: "POST", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to create category")
  return res.json()
}

export async function updateTemplateCategory(
  templateId: string,
  categoryId: string,
  body: { name?: string; position?: number }
): Promise<TemplateCategory> {
  const res = await fetch(`${st(templateId)}/categories/${categoryId}`, { ...fetchOptions, method: "PATCH", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to update category")
  return res.json()
}

export async function deleteTemplateCategory(templateId: string, categoryId: string): Promise<void> {
  const res = await fetch(`${st(templateId)}/categories/${categoryId}`, { ...fetchOptions, method: "DELETE" })
  if (!res.ok) throw new Error("Failed to delete category")
}

// Каналы
export async function getTemplateChannels(templateId: string): Promise<TemplateChannel[]> {
  const res = await fetch(`${st(templateId)}/channels`, { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch channels")
  return res.json()
}

export async function createTemplateChannel(
  templateId: string,
  body: {
    name: string
    categoryName?: string
    type?: number
    topic?: string
    position?: number
    permissionOverwrites?: Array<{ roleName: string; allow: string; deny: string }>
  }
): Promise<TemplateChannel> {
  const res = await fetch(`${st(templateId)}/channels`, { ...fetchOptions, method: "POST", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to create channel")
  return res.json()
}

export async function updateTemplateChannel(
  templateId: string,
  channelId: string,
  body: Partial<{ name: string; categoryName: string; type: number; topic: string; position: number; permissionOverwrites: Array<{ roleName: string; allow: string; deny: string }> }>
): Promise<TemplateChannel> {
  const res = await fetch(`${st(templateId)}/channels/${channelId}`, { ...fetchOptions, method: "PATCH", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to update channel")
  return res.json()
}

export async function deleteTemplateChannel(templateId: string, channelId: string): Promise<void> {
  const res = await fetch(`${st(templateId)}/channels/${channelId}`, { ...fetchOptions, method: "DELETE" })
  if (!res.ok) throw new Error("Failed to delete channel")
}

// Сообщения
export async function getTemplateMessages(templateId: string): Promise<TemplateMessage[]> {
  const res = await fetch(`${st(templateId)}/messages`, { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch messages")
  return res.json()
}

export async function createTemplateMessage(
  templateId: string,
  body: { channelName: string; messageOrder?: number; content?: string; embedJson?: string; componentsJson?: string }
): Promise<TemplateMessage> {
  const res = await fetch(`${st(templateId)}/messages`, { ...fetchOptions, method: "POST", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to create message")
  return res.json()
}

export async function updateTemplateMessage(
  templateId: string,
  messageId: string,
  body: Partial<{ channelName: string; messageOrder: number; content: string; embedJson: string; componentsJson: string }>
): Promise<TemplateMessage> {
  const res = await fetch(`${st(templateId)}/messages/${messageId}`, { ...fetchOptions, method: "PATCH", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to update message")
  return res.json()
}

export async function deleteTemplateMessage(templateId: string, messageId: string): Promise<void> {
  const res = await fetch(`${st(templateId)}/messages/${messageId}`, { ...fetchOptions, method: "DELETE" })
  if (!res.ok) throw new Error("Failed to delete message")
}

// Автороли шаблона
export async function getTemplateReactionRoles(templateId: string): Promise<TemplateReactionRole[]> {
  const res = await fetch(`${st(templateId)}/reaction-roles`, { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch reaction roles")
  return res.json()
}

export async function createTemplateReactionRole(
  templateId: string,
  body: { channelName: string; messageOrder?: number; emojiKey: string; roleName: string }
): Promise<TemplateReactionRole> {
  const res = await fetch(`${st(templateId)}/reaction-roles`, { ...fetchOptions, method: "POST", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to create reaction role")
  return res.json()
}

export async function updateTemplateReactionRole(
  templateId: string,
  rrId: string,
  body: Partial<{ channelName: string; messageOrder: number; emojiKey: string; roleName: string }>
): Promise<TemplateReactionRole> {
  const res = await fetch(`${st(templateId)}/reaction-roles/${rrId}`, { ...fetchOptions, method: "PATCH", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to update reaction role")
  return res.json()
}

export async function deleteTemplateReactionRole(templateId: string, rrId: string): Promise<void> {
  const res = await fetch(`${st(templateId)}/reaction-roles/${rrId}`, { ...fetchOptions, method: "DELETE" })
  if (!res.ok) throw new Error("Failed to delete reaction role")
}

// Лог-каналы шаблона
export const LOG_TYPES = ["joinLeave", "messages", "moderation", "channel", "banKick"] as const
export type TemplateLogType = (typeof LOG_TYPES)[number]

export async function getTemplateLogChannels(templateId: string): Promise<TemplateLogChannel[]> {
  const res = await fetch(`${st(templateId)}/log-channels`, { ...fetchOptions, method: "GET" })
  if (!res.ok) throw new Error("Failed to fetch log channels")
  return res.json()
}

export async function createTemplateLogChannel(
  templateId: string,
  body: { logType: TemplateLogType; channelName: string }
): Promise<TemplateLogChannel> {
  const res = await fetch(`${st(templateId)}/log-channels`, { ...fetchOptions, method: "POST", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to create log channel")
  return res.json()
}

export async function updateTemplateLogChannel(
  templateId: string,
  lcId: string,
  body: { logType?: TemplateLogType; channelName?: string }
): Promise<TemplateLogChannel> {
  const res = await fetch(`${st(templateId)}/log-channels/${lcId}`, { ...fetchOptions, method: "PATCH", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to update log channel")
  return res.json()
}

export async function deleteTemplateLogChannel(templateId: string, lcId: string): Promise<void> {
  const res = await fetch(`${st(templateId)}/log-channels/${lcId}`, { ...fetchOptions, method: "DELETE" })
  if (!res.ok) throw new Error("Failed to delete log channel")
}

// ——— Emojis ———
export async function createTemplateEmoji(
  templateId: string,
  body: { name: string; imageUrl: string }
): Promise<TemplateEmoji> {
  const res = await fetch(`${st(templateId)}/emojis`, { ...fetchOptions, method: "POST", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to create emoji")
  return res.json()
}

export async function deleteTemplateEmoji(templateId: string, emojiId: string): Promise<void> {
  const res = await fetch(`${st(templateId)}/emojis/${emojiId}`, { ...fetchOptions, method: "DELETE" })
  if (!res.ok) throw new Error("Failed to delete emoji")
}

// ——— Stickers ———
export async function createTemplateSticker(
  templateId: string,
  body: { name: string; tags: string; imageUrl: string; description?: string | null }
): Promise<TemplateSticker> {
  const res = await fetch(`${st(templateId)}/stickers`, { ...fetchOptions, method: "POST", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to create sticker")
  return res.json()
}

export async function deleteTemplateSticker(templateId: string, stickerId: string): Promise<void> {
  const res = await fetch(`${st(templateId)}/stickers/${stickerId}`, { ...fetchOptions, method: "DELETE" })
  if (!res.ok) throw new Error("Failed to delete sticker")
}

// ——— Category grants (привязка категорий к роли верификации) ———
export async function createTemplateCategoryGrant(
  templateId: string,
  body: { categoryName: string }
): Promise<TemplateCategoryGrant> {
  const res = await fetch(`${st(templateId)}/category-grants`, { ...fetchOptions, method: "POST", body: JSON.stringify(body) })
  if (!res.ok) throw new Error("Failed to add category grant")
  return res.json()
}

export async function deleteTemplateCategoryGrant(templateId: string, grantId: string): Promise<void> {
  const res = await fetch(`${st(templateId)}/category-grants/${grantId}`, { ...fetchOptions, method: "DELETE" })
  if (!res.ok) throw new Error("Failed to delete category grant")
}

export async function installServerTemplate(
  guildId: string,
  templateId: string
): Promise<void> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/install-template`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ templateId }),
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(typeof data.message === "string" ? data.message : "Template install error")
  }
}

export type StoreCategory =
  | "streamer"
  | "vtuber"
  | "gaming"
  | "community"
  | "anime"
  | "crypto"
  | "streaming"
  | "other"

export type StoreSort = "newest" | "popular" | "price_asc" | "price_desc"

export type ProductStatus = "draft" | "published" | "archived"

export type StoreTemplateProduct = {
  id?: string
  templateId: string
  slug?: string
  name: string
  description: string | null
  discordTemplateUrl: string | null
  iconUrl?: string | null
  price: number
  oldPrice?: number | null
  currency: string
  status?: ProductStatus
  isActive?: boolean
  shortDescription?: string | null
  coverImageUrl?: string | null
  /** Wide banner for the install page's server preview; empty = the cover is used. */
  bannerImageUrl?: string | null
  longDescription?: string | null
  category?: StoreCategory | null
  tags?: string[]
  screenshots?: string[]
  featured?: boolean
  featuredOrder?: number
  purchaseCount?: number
  salesCount?: number
  template?: {
    id: string
    name: string
    description: string | null
    discordTemplateUrl: string | null
    iconUrl?: string | null
  } | null
}

/** Category/channel/role tree for the product "What's inside" block. */
export type StoreStructure = {
  categories: { name: string; channels: { name: string; type: number }[] }[]
  uncategorized: { name: string; type: number }[]
  roles: { name: string; color: number }[]
}

export type StoreListResponse = {
  total: number
  items: StoreTemplateProduct[]
}

export type StoreContents = {
  roles: number
  categories: number
  channels: number
  messages: number
  reactionRoles: number
  emojis: number
  stickers: number
  welcomeVariants: number
  goodbyeVariants: number
  serverStatsEnabled: boolean
  levelingEnabled: boolean
  welcomeEnabled: boolean
  goodbyeEnabled: boolean
}

export type StoreFacets = {
  categories: { category: StoreCategory; count: number }[]
  tags: { tag: string; count: number }[]
}

export type StoreFilters = {
  q?: string
  category?: StoreCategory
  tags?: string[]
  sort?: StoreSort
  limit?: number
  offset?: number
}

/** Per-user template access record (purchases history with usage tracking) */
export type MyTemplateAccess = {
  grantedAt: string
  installedAt: string | null
  installedGuildId: string | null
  usageType: "oneShot" | "multi"
  pricePaid: number | null
  currency: string | null
}

export type MyTemplateRow = ServerTemplate & {
  access: MyTemplateAccess | null
}

export type Purchase = {
  id: string
  templateId: string
  templateName?: string
  amount?: number
  currency?: string
  createdAt: string
}

export type InstallCheckResult = {
  warnings?: string[]
  checks?: {
    missingChannels?: string[]
    missingRoles?: string[]
    missingMessages?: string[]
    missingLogChannels?: string[]
  }
}

export type InstallApplyResult = {
  ok?: boolean
  error?: string
  errors?: string[]
  summary?: Record<string, number>
  skipped?: Record<string, string[]>
  warnings?: string[]
}

/**
 * Normalise the backend StoreTemplate shape. The row pulls scalars from
 * `store_templates`, but `name/description/iconUrl` live on the joined
 * `ServerTemplate` (`item.template`). We surface both flat scalars and the
 * nested `template` object so callers can pick whichever is convenient.
 */
function normaliseProduct(item: any): StoreTemplateProduct {
  const nested = item?.template ?? null
  return {
    id: typeof item?.id === "string" ? item.id : undefined,
    templateId:
      typeof item?.templateId === "string" ? item.templateId : (nested?.id ?? ""),
    name:
      typeof item?.name === "string" && item.name
        ? item.name
        : typeof nested?.name === "string"
          ? nested.name
          : "Untitled",
    description:
      typeof nested?.description === "string"
        ? nested.description
        : typeof item?.description === "string"
          ? item.description
          : null,
    discordTemplateUrl:
      typeof nested?.discordTemplateUrl === "string"
        ? nested.discordTemplateUrl
        : typeof item?.discordTemplateUrl === "string"
          ? item.discordTemplateUrl
          : null,
    iconUrl:
      typeof nested?.iconUrl === "string" ? nested.iconUrl :
      typeof item?.iconUrl === "string" ? item.iconUrl : null,
    slug: typeof item?.slug === "string" ? item.slug : undefined,
    price: typeof item?.price === "number" ? item.price : 0,
    oldPrice: typeof item?.oldPrice === "number" ? item.oldPrice : null,
    currency: typeof item?.currency === "string" ? item.currency : "USD",
    status: typeof item?.status === "string" ? (item.status as ProductStatus) : undefined,
    isActive: typeof item?.isActive === "boolean" ? item.isActive : undefined,
    shortDescription: typeof item?.shortDescription === "string" ? item.shortDescription : null,
    coverImageUrl: typeof item?.coverImageUrl === "string" ? item.coverImageUrl : null,
    bannerImageUrl: typeof item?.bannerImageUrl === "string" ? item.bannerImageUrl : null,
    salesCount: typeof item?.salesCount === "number" ? item.salesCount : undefined,
    longDescription: typeof item?.longDescription === "string" ? item.longDescription : null,
    category: item?.category ?? null,
    tags: Array.isArray(item?.tags) ? item.tags : [],
    screenshots: Array.isArray(item?.screenshots) ? item.screenshots : [],
    featured: Boolean(item?.featured),
    featuredOrder: typeof item?.featuredOrder === "number" ? item.featuredOrder : 0,
    purchaseCount: typeof item?.purchaseCount === "number" ? item.purchaseCount : 0,
    template: nested,
  }
}

export async function getStoreTemplates(filters: StoreFilters = {}): Promise<StoreListResponse> {
  const params = new URLSearchParams()
  if (filters.q) params.set("q", filters.q)
  if (filters.category) params.set("category", filters.category)
  if (filters.tags?.length) params.set("tags", filters.tags.join(","))
  if (filters.sort) params.set("sort", filters.sort)
  if (filters.limit !== undefined) params.set("limit", String(filters.limit))
  if (filters.offset !== undefined) params.set("offset", String(filters.offset))
  const qs = params.toString() ? `?${params.toString()}` : ""
  const res = await fetch(`${API_BASE}/store/templates${qs}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to fetch store templates")
  const raw = await res.json()
  const items = Array.isArray(raw?.items) ? raw.items.map(normaliseProduct) : []
  const total = typeof raw?.total === "number" ? raw.total : items.length
  return { total, items }
}

export async function getStoreFeatured(): Promise<StoreTemplateProduct[]> {
  const res = await fetch(`${API_BASE}/store/templates/featured`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to fetch featured products")
  const raw = await res.json()
  return Array.isArray(raw) ? raw.map(normaliseProduct) : []
}

export async function getStoreFacets(): Promise<StoreFacets> {
  const res = await fetch(`${API_BASE}/store/templates/facets`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to fetch facets")
  const raw = await res.json()
  return {
    categories: Array.isArray(raw?.categories) ? raw.categories : [],
    tags: Array.isArray(raw?.tags) ? raw.tags : [],
  }
}

export async function getStoreProduct(slugOrId: string): Promise<{
  product: StoreTemplateProduct
  contents: StoreContents | null
  structure: StoreStructure | null
  related: StoreTemplateProduct[]
}> {
  const res = await fetch(`${API_BASE}/store/templates/${slugOrId}`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Failed to fetch product")
  const raw = await res.json()
  return {
    product: normaliseProduct(raw?.product ?? {}),
    contents: raw?.specs ?? raw?.contents ?? null,
    structure: raw?.structure ?? null,
    related: Array.isArray(raw?.related) ? raw.related.map(normaliseProduct) : [],
  }
}

// ── Admin ──

export async function adminListStoreTemplates(): Promise<StoreTemplateProduct[]> {
  const res = await fetch(`${API_BASE}/admin/store/templates`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load admin store list")
  const raw = await res.json()
  return Array.isArray(raw) ? raw.map(normaliseProduct) : []
}

export async function adminUpsertStoreTemplate(body: {
  templateId: string
  slug?: string | null
  name?: string | null
  price?: number
  oldPrice?: number | null
  currency?: string
  status?: ProductStatus
  shortDescription?: string | null
  coverImageUrl?: string | null
  isActive?: boolean
  longDescription?: string | null
  category?: StoreCategory | null
  tags?: string[]
  screenshots?: string[]
  featured?: boolean
  featuredOrder?: number
}): Promise<StoreTemplateProduct> {
  const res = await fetch(`${API_BASE}/admin/store/templates/upsert`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to save store product")
  return normaliseProduct(await res.json())
}

/** Buy click → Stripe Checkout URL. Caller redirects the browser there. */
export async function createStoreCheckout(
  productKey: string,
  promoCode?: string,
): Promise<{ url: string }> {
  const res = await fetch(`${API_BASE}/store/checkout`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ productId: productKey, promoCode }),
  })
  if (!res.ok) await throwApiError(res, "Checkout failed")
  return res.json()
}

export type ShopPurchase = {
  id: string
  status: "paid" | "refunded"
  amount: number
  currency: string
  createdAt: string
  deployedGuildId: string | null
  deployedGuildName: string | null
  deployedAt: string | null
  product: StoreTemplateProduct
}

export async function getMyPurchases(): Promise<ShopPurchase[]> {
  const res = await fetch(`${API_BASE}/store/my-purchases`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to fetch purchases")
  const raw = await res.json()
  if (!Array.isArray(raw)) return []
  return raw.map((r: any) => ({ ...r, product: normaliseProduct(r?.product ?? {}) }))
}

// ── Install flow (TZ-2) ──

export type PendingInstallInfo = {
  id: string
  purchaseId: string
  status: "waiting_server" | "deploying" | "completed" | "failed"
  progress: string | null
  error: string | null
  guildId: string | null
  guildName: string | null
  productName: string | null
  discordTemplateUrl: string | null
  botInviteUrl: string | null
  createdAt: string
  /** "Remind me in DMs" about the Premium gift. */
  remindDm?: boolean
  /** Days of the Premium gift left on the installed server (null: no gift running). */
  giftDays?: number | null
  /** This purchase comes with the 30-day gift. */
  giftEligible?: boolean
}

export async function startPurchaseInstall(purchaseId: string): Promise<PendingInstallInfo> {
  const res = await fetch(`${API_BASE}/store/installs`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ purchaseId }),
  })
  if (!res.ok) await throwApiError(res, "Failed to start installation")
  return res.json()
}

export async function getPurchaseInstall(id: string): Promise<PendingInstallInfo> {
  const res = await fetch(`${API_BASE}/store/installs/${id}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load installation")
  return res.json()
}

export interface BotPermissionsInfo {
  onServer: boolean
  missing: string[]
  reauthUrl: string
}

/** Bot permissions on a server — drives the "update the bot's permissions" banner. */
export async function getBotPermissions(guildId: string): Promise<BotPermissionsInfo> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/bot-permissions`, fetchOptions)
  if (!res.ok) await throwApiError(res, "Failed to load bot permissions")
  return res.json()
}

/** Error prefix the backend uses when an install stopped because the bot lacks permissions. */
export const MISSING_PERMISSIONS_PREFIX = "missing_permissions:"

/** One-server re-authorize link built from the regular invite link. */
export function reauthLink(inviteUrl: string, guildId: string): string {
  const u = new URL(inviteUrl)
  u.searchParams.set("guild_id", guildId)
  u.searchParams.set("disable_guild_select", "true")
  return u.toString()
}

export async function setInstallRemind(id: string, on: boolean): Promise<PendingInstallInfo> {
  const res = await fetch(`${API_BASE}/store/installs/${id}/remind`, { ...fetchOptions, method: "PUT", body: JSON.stringify({ on }) })
  if (!res.ok) await throwApiError(res, "Failed to save")
  return res.json()
}

export async function triggerPurchaseInstall(id: string): Promise<PendingInstallInfo> {
  const res = await fetch(`${API_BASE}/store/installs/${id}/trigger`, {
    ...fetchOptions,
    method: "POST",
  })
  if (!res.ok) await throwApiError(res, "Failed to trigger installation")
  return res.json()
}

export type AdminStoreOrder = {
  id: string
  buyerId: string
  buyerTag: string | null
  productName: string
  amount: number
  currency: string
  status: "paid" | "refunded"
  provider: string
  deployedGuildId: string | null
  deployedGuildName: string | null
  createdAt: string
}

export async function adminListStoreOrders(): Promise<AdminStoreOrder[]> {
  const res = await fetch(`${API_BASE}/admin/store/orders`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load orders")
  return res.json()
}

export async function adminRefundStoreOrder(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/admin/store/orders/${id}/refund`, {
    ...fetchOptions,
    method: "POST",
  })
  if (!res.ok) await throwApiError(res, "Refund failed")
}

export async function getMyServerTemplates(): Promise<MyTemplateRow[]> {
  const res = await fetch(`${API_BASE}/my/server-templates`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to fetch my templates")
  return res.json()
}

export async function checkInstallServerTemplate(
  guildId: string,
  templateId: string
): Promise<InstallCheckResult> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/install-template/check`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ templateId }),
  })
  if (!res.ok) await throwApiError(res, "Install check failed")
  return res.json()
}

export async function installServerTemplateWithResult(
  guildId: string,
  templateId: string
): Promise<InstallApplyResult> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/install-template`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ templateId }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, typeof data.message === "string" ? data.message : "Install failed")
  return data
}

/**
 * Пытается поднять роль бота на сервере автоматически через OAuth пользователя.
 * Если Discord отклоняет — вернёт { ok: false, needsManual: true }.
 */
export async function liftBotRole(
  guildId: string
): Promise<{ ok: boolean; needsManual?: boolean; message?: string }> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/lift-bot-role`, {
    ...fetchOptions,
    method: "POST",
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok && res.status !== 200) {
    return { ok: false, needsManual: true, message: (data as { message?: string })?.message ?? "Error" }
  }
  return data
}

export async function adminGrantTemplateAccess(body: {
  userId: string
  templateId: string
}): Promise<void> {
  const res = await fetch(`${API_BASE}/admin/template-access`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to grant access")
}

export async function adminRevokeTemplateAccess(userId: string, templateId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/admin/template-access/${userId}/${templateId}`, {
    ...fetchOptions,
    method: "DELETE",
  })
  if (!res.ok) await throwApiError(res, "Failed to revoke access")
}

// ─── Server template welcome/goodbye variants ──────────────────────────────

export type TemplateVariantBody = Partial<VariantImageFields> & {
  text: string
  orderIndex?: number
  role?: WelcomeVariantRole
  buttonsConfig?: WelcomeButton[] | null
}

export async function createTemplateWelcomeVariant(
  templateId: string,
  body: TemplateVariantBody,
): Promise<TemplateWelcomeVariant> {
  const res = await fetch(`${st(templateId)}/welcome-variants`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to create welcome variant")
  return res.json()
}

export async function updateTemplateWelcomeVariant(
  templateId: string,
  vId: string,
  body: Partial<TemplateVariantBody>,
): Promise<TemplateWelcomeVariant> {
  const res = await fetch(`${st(templateId)}/welcome-variants/${vId}`, {
    ...fetchOptions,
    method: "PATCH",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to update welcome variant")
  return res.json()
}

export async function deleteTemplateWelcomeVariant(
  templateId: string,
  vId: string,
): Promise<void> {
  const res = await fetch(`${st(templateId)}/welcome-variants/${vId}`, {
    ...fetchOptions,
    method: "DELETE",
  })
  if (!res.ok) await throwApiError(res, "Failed to delete welcome variant")
}

export async function createTemplateGoodbyeVariant(
  templateId: string,
  body: TemplateVariantBody,
): Promise<TemplateGoodbyeVariant> {
  const res = await fetch(`${st(templateId)}/goodbye-variants`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to create goodbye variant")
  return res.json()
}

export async function updateTemplateGoodbyeVariant(
  templateId: string,
  vId: string,
  body: Partial<TemplateVariantBody>,
): Promise<TemplateGoodbyeVariant> {
  const res = await fetch(`${st(templateId)}/goodbye-variants/${vId}`, {
    ...fetchOptions,
    method: "PATCH",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to update goodbye variant")
  return res.json()
}

export async function deleteTemplateGoodbyeVariant(
  templateId: string,
  vId: string,
): Promise<void> {
  const res = await fetch(`${st(templateId)}/goodbye-variants/${vId}`, {
    ...fetchOptions,
    method: "DELETE",
  })
  if (!res.ok) await throwApiError(res, "Failed to delete goodbye variant")
}

export const LOGIN_URL = `${API_BASE}/auth/discord`
export const LOGOUT_URL = `${API_BASE}/auth/logout`

// ─── Per-guild snapshots (User Admin Panel) ─────────────────────────────────

export type TemplateButton = {
  label: string
  url: string
  emoji?: string | null
  style?: number
}

export type GuildMessage = {
  id: string
  guildId: string
  discordChannelId: string
  discordMessageId: string
  channelName: string
  content: string | null
  embedJson: Record<string, unknown> | null
  componentsJson: unknown[] | null
  /** Flat link-button list for the editor (storage keeps action rows). */
  buttons?: TemplateButton[]
  buttonEqualizeWidth?: boolean
  createdAt: string
  updatedAt: string
}

export type GuildReactionRole = {
  id: string
  guildId: string
  discordChannelId: string
  discordMessageId: string
  emojiKey: string
  discordRoleId: string
  createdAt: string
}

// All guild-data endpoints live under /api/guilds/:id/data/* to avoid collision with
// legacy /api/guilds/:id/reaction-roles which has a different response shape.
const guildData = (guildId: string) => `${API_BASE}/guilds/${guildId}/data`

export async function getGuildMessages(guildId: string): Promise<GuildMessage[]> {
  const res = await fetch(`${guildData(guildId)}/messages`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load guild messages")
  const data = await res.json().catch(() => [])
  return Array.isArray(data) ? data : []
}

export async function createGuildMessage(
  guildId: string,
  body: {
    discordChannelId: string
    content?: string | null
    embedJson?: Record<string, unknown> | string | null
    componentsJson?: unknown[] | string | null
    buttons?: TemplateButton[]
    buttonEqualizeWidth?: boolean
  },
): Promise<GuildMessage> {
  const res = await fetch(`${guildData(guildId)}/messages`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to create message")
  return res.json()
}

export async function updateGuildMessage(
  guildId: string,
  msgId: string,
  body: {
    content?: string | null
    embedJson?: Record<string, unknown> | string | null
    componentsJson?: unknown[] | string | null
    buttons?: TemplateButton[]
    buttonEqualizeWidth?: boolean
  },
): Promise<GuildMessage> {
  const res = await fetch(`${guildData(guildId)}/messages/${msgId}`, {
    ...fetchOptions,
    method: "PATCH",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to update message")
  return res.json()
}

export async function deleteGuildMessage(guildId: string, msgId: string): Promise<void> {
  const res = await fetch(`${guildData(guildId)}/messages/${msgId}`, {
    ...fetchOptions,
    method: "DELETE",
  })
  if (!res.ok) await throwApiError(res, "Failed to delete message")
}

export async function getGuildReactionRoles(guildId: string): Promise<GuildReactionRole[]> {
  const res = await fetch(`${guildData(guildId)}/reaction-roles`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load reaction roles")
  const data = await res.json().catch(() => [])
  return Array.isArray(data) ? data : []
}

export async function addGuildReactionRole(
  guildId: string,
  body: {
    discordChannelId: string
    discordMessageId: string
    emojiKey: string
    discordRoleId: string
  },
): Promise<GuildReactionRole> {
  const res = await fetch(`${guildData(guildId)}/reaction-roles`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to add reaction role")
  return res.json()
}

// ─── Server Logs 2.0: presets + alerts ──────────────────────────────────────

export const LOG_PRESET_KEYS = [
  "ban",
  "joinLeave",
  "messages",
  "moderation",
  "channel",
  "server",
  "voice",
] as const
export type LogPresetKey = (typeof LOG_PRESET_KEYS)[number]

export type LogPresetSettings = {
  singleChannelMode: boolean
  singleChannelId: string | null
  presets: Record<LogPresetKey, { enabled: boolean; channelId: string | null }>
  auditLogAccess?: boolean
}

export async function getLogPresetSettings(guildId: string): Promise<LogPresetSettings> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/log-settings`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load log settings")
  return res.json()
}

export async function updateLogPresetSettings(
  guildId: string,
  body: {
    singleChannelMode?: boolean
    singleChannelId?: string | null
    presets?: Partial<Record<LogPresetKey, { enabled?: boolean; channelId?: string | null }>>
  },
): Promise<LogPresetSettings> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/log-settings`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to save log settings")
  return res.json()
}

export type DetectorKey = "d1" | "d2" | "d3" | "d4" | "d5" | "d6" | "d7" | "d8" | "d9"

export type AlertRecipient = { id: string; tag: string | null; avatarUrl?: string | null }

export type AlertSettingsWire = {
  enabled: boolean
  owner: { id: string; tag: string | null } | null
  recipients: AlertRecipient[]
  detectors: Record<DetectorKey, boolean>
}

export async function getAlertSettings(guildId: string): Promise<AlertSettingsWire> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/alert-settings`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load alert settings")
  return res.json()
}

export async function updateAlertSettings(
  guildId: string,
  body: { enabled?: boolean; recipients?: string[]; detectors?: Partial<Record<DetectorKey, boolean>> },
): Promise<AlertSettingsWire> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/alert-settings`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to save alert settings")
  return res.json()
}

export type GuildMemberHit = { id: string; tag: string; displayName: string; avatarUrl: string | null }

export async function searchGuildMembers(guildId: string, q: string): Promise<GuildMemberHit[]> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/members/search?q=${encodeURIComponent(q)}`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Member search failed")
  return res.json()
}

// ─── Dashboard Overview ─────────────────────────────────────────────────────

export type OverviewServer = {
  id: string
  name: string
  iconUrl: string | null
  ownerTag: string | null
  createdAt: string
  ageYears: number
  ageMonths: number
  boostLevel: number
  partnered: boolean
  verified: boolean
  members: number
  joinedToday: number
  online: number
  voice: number
  messages7d: number
  messagesTrendPercent: number | null
}

export type OverviewMilestone = {
  ranks: number[]
  members: number
  currentRank: number
  previousRank: number
  rankIndex: number
  ranksTotal: number
  progressPercent: number
  submilestones: number[]
  remaining: number
  estDays: number | null
}

export type OverviewSecurity = {
  score: number
  checks: { key: string; ok: boolean; tab: string }[]
}

export type OverviewInvite = {
  code: string
  inviterTag: string | null
  joined: number
  retention: number | null
}

export type OverviewEmoji = {
  key: string
  name: string
  display: string
  isCustom: boolean
  /** Custom emoji stored as <a:name:id> — needs the .gif CDN variant. */
  animated?: boolean
  count: number
}

export type OverviewMember = {
  discordId: string
  tag: string
  avatarUrl: string | null
  xp: number
  level: number
  badge: string
}

export type OverviewEventPerson = {
  id: string | null
  tag: string
  avatarUrl: string | null
}

export type OverviewEvent = {
  id: string
  kind: string
  createdAt: string
  /** Who performed the action (moderator, author, streamer). */
  actor: OverviewEventPerson | null
  /** Who/what it was done to — null for self-caused events. */
  target: OverviewEventPerson | null
  channel: { id: string | null; name: string | null } | null
  reason: string | null
  /** Kind-specific extras: level, inviteCode, game, duration, count… */
  meta: Record<string, unknown>
  payload: Record<string, unknown> | null
}

export type GuildOverview = {
  server: OverviewServer
  milestone: OverviewMilestone
  security: OverviewSecurity
  invites: OverviewInvite[]
  emojis: OverviewEmoji[]
  members: OverviewMember[]
  events: OverviewEvent[]
  premium: boolean
  period: "month" | "all"
  emojiPeriod: "month" | "all"
}

export async function getGuildOverview(
  guildId: string,
  period: "month" | "all",
  emojiPeriod: "month" | "all" = "month",
): Promise<GuildOverview> {
  const res = await fetch(
    `${API_BASE}/guilds/${guildId}/overview?period=${period}&emojiPeriod=${emojiPeriod}`,
    {
      ...fetchOptions,
      method: "GET",
    },
  )
  if (!res.ok) await throwApiError(res, "Failed to load dashboard")
  return res.json()
}

export type GuildInsights = {
  /** Oldest → today, UTC days. `members` is an estimate walked back from today. */
  growth: { day: string; members: number; joins: number; leaves: number; messages: number }[]
  /** 7 rows (Sunday..Saturday) × 24 hours, UTC. */
  hours: number[][]
  records: {
    bestMessageDay: { day: string; count: number } | null
    bestJoinDay: { day: string; count: number } | null
    topMember: { id: string; tag: string; avatarUrl: string | null; xp: number } | null
  }
  generatedAt: string
}

export async function getGuildInsights(guildId: string): Promise<GuildInsights> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/insights`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load insights")
  return res.json()
}

export async function getGuildLive(guildId: string): Promise<{ online: number; voice: number }> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/live`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load live stats")
  return res.json()
}

// ─── Twitch Suite (TZ-A/TZ-B) ───────────────────────────────────────────────

export type TwitchConnectionRow = {
  id: string
  twitchLogin: string
  status: "active" | "revoked" | "expired"
  discordUserId: string
  createdAt: string
}

export async function getTwitchConnections(guildId: string): Promise<TwitchConnectionRow[]> {
  const res = await fetch(`${API_BASE}/twitch/connections?guildId=${guildId}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load Twitch connections")
  return res.json()
}

export function twitchConnectUrl(guildId: string): string {
  return `${API_BASE}/twitch/oauth/connect?guildId=${guildId}`
}

export async function disconnectTwitch(guildId: string, id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/twitch/connections/${id}?guildId=${guildId}`, {
    ...fetchOptions,
    method: "DELETE",
  })
  if (!res.ok) await throwApiError(res, "Disconnect failed")
}

export type LiveRoleConfigRow = {
  id: string
  roleId: string
  enabled: boolean
  filterText: string | null
  blacklist: string[]
  hierarchyWarning?: boolean
}
export type LiveRoleBindingRow = {
  id: string
  configId: string
  discordUserId: string
  twitchLogin: string
  isLive: boolean
  source: string
}

export async function getLiveRoleState(
  guildId: string,
): Promise<{ configs: LiveRoleConfigRow[]; bindings: LiveRoleBindingRow[] }> {
  const res = await fetch(`${API_BASE}/twitch/live-role?guildId=${guildId}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load Live Role")
  return res.json()
}

export async function createLiveRoleConfig(guildId: string, roleId: string): Promise<LiveRoleConfigRow> {
  const res = await fetch(`${API_BASE}/twitch/live-role/configs?guildId=${guildId}`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ roleId }),
  })
  if (!res.ok) await throwApiError(res, "Failed to create Live Role")
  return res.json()
}

export async function updateLiveRoleConfig(
  guildId: string,
  id: string,
  patch: Partial<Pick<LiveRoleConfigRow, "roleId" | "enabled" | "filterText" | "blacklist">>,
): Promise<LiveRoleConfigRow> {
  const res = await fetch(`${API_BASE}/twitch/live-role/configs/${id}?guildId=${guildId}`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(patch),
  })
  if (!res.ok) await throwApiError(res, "Failed to update Live Role")
  return res.json()
}

export async function deleteLiveRoleConfig(guildId: string, id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/twitch/live-role/configs/${id}?guildId=${guildId}`, {
    ...fetchOptions,
    method: "DELETE",
  })
  if (!res.ok) await throwApiError(res, "Failed to delete Live Role")
}

export async function addLiveRoleBinding(
  guildId: string,
  body: { configId: string; discordUserId: string; twitchLogin: string },
): Promise<LiveRoleBindingRow> {
  const res = await fetch(`${API_BASE}/twitch/live-role/bindings?guildId=${guildId}`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to add binding")
  return res.json()
}

export async function removeLiveRoleBinding(guildId: string, id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/twitch/live-role/bindings/${id}?guildId=${guildId}`, {
    ...fetchOptions,
    method: "DELETE",
  })
  if (!res.ok) await throwApiError(res, "Failed to remove binding")
}

export type AlertEventTypeKey = "follow" | "sub" | "resub" | "gift" | "bits" | "raid" | "hype_train"
export const ALERT_EVENT_KEYS: AlertEventTypeKey[] = ["follow", "sub", "resub", "gift", "bits", "raid", "hype_train"]

export type EventAlertRow = {
  eventType: AlertEventTypeKey
  enabled: boolean
  channelId: string | null
  format: "text" | "embed" | "card"
  template: string | null
  /** imageUrl is current; backgroundUrl/textColor/font are legacy canvas fields. */
  cardConfig: {
    imageUrl?: string
    backgroundUrl?: string
    textColor?: string
    font?: string
  } | null
}

export async function getEventAlerts(guildId: string): Promise<EventAlertRow[]> {
  const res = await fetch(`${API_BASE}/twitch/event-alerts?guildId=${guildId}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load event alerts")
  return res.json()
}

export async function updateEventAlert(
  guildId: string,
  type: AlertEventTypeKey,
  patch: Partial<EventAlertRow>,
): Promise<EventAlertRow> {
  const res = await fetch(`${API_BASE}/twitch/event-alerts/${type}?guildId=${guildId}`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(patch),
  })
  if (!res.ok) await throwApiError(res, "Failed to save alert")
  return res.json()
}

export async function testEventAlert(guildId: string, type: AlertEventTypeKey): Promise<void> {
  const res = await fetch(`${API_BASE}/twitch/event-alerts/${type}/test?guildId=${guildId}`, {
    ...fetchOptions,
    method: "POST",
  })
  if (!res.ok) await throwApiError(res, "Test alert failed")
}

export async function copyCardToAll(guildId: string, type: AlertEventTypeKey): Promise<void> {
  const res = await fetch(`${API_BASE}/twitch/event-alerts/${type}/copy-card?guildId=${guildId}`, {
    ...fetchOptions,
    method: "POST",
  })
  if (!res.ok) await throwApiError(res, "Copy failed")
}

export type ScheduleSyncWire = {
  enabled: boolean
  sourceSubs: string[]
  titleTemplate: string | null
  descriptionTemplate: string | null
  coverUrl: string | null
  manageEvents?: boolean
}

export async function getScheduleSync(guildId: string): Promise<ScheduleSyncWire> {
  const res = await fetch(`${API_BASE}/twitch/schedule-sync?guildId=${guildId}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load schedule sync")
  return res.json()
}

export async function updateScheduleSync(guildId: string, patch: Partial<ScheduleSyncWire>): Promise<ScheduleSyncWire> {
  const res = await fetch(`${API_BASE}/twitch/schedule-sync?guildId=${guildId}`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(patch),
  })
  if (!res.ok) await throwApiError(res, "Failed to save schedule sync")
  return res.json()
}

export async function scheduleSyncNow(guildId: string): Promise<{ created: number; updated: number; deleted: number }> {
  const res = await fetch(`${API_BASE}/twitch/schedule-sync/now?guildId=${guildId}`, {
    ...fetchOptions,
    method: "POST",
  })
  if (!res.ok) await throwApiError(res, "Sync failed")
  return res.json()
}

export async function getViewerLink(): Promise<{ linked: boolean; twitchLogin?: string }> {
  const res = await fetch(`${API_BASE}/twitch/viewer-link`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load viewer link")
  return res.json()
}

export function viewerLinkUrl(): string {
  return `${API_BASE}/twitch/oauth/link-viewer`
}

export async function unlinkViewer(): Promise<void> {
  const res = await fetch(`${API_BASE}/twitch/viewer-link`, { ...fetchOptions, method: "DELETE" })
  if (!res.ok) await throwApiError(res, "Unlink failed")
}

export type TopFanRow = {
  discordId: string
  watchMinutes: number
  level: number
  tag: string | null
  avatarUrl: string | null
}

export async function getTopFans(guildId: string): Promise<TopFanRow[]> {
  const res = await fetch(`${API_BASE}/twitch/top-fans?guildId=${guildId}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load top fans")
  return res.json()
}

// ─── Security Suite ─────────────────────────────────────────────────────────

export type SecuritySettingsWire = {
  guildId: string
  preset: "relaxed" | "standard" | "strict" | null
  ageFilterEnabled: boolean
  ageFilterMinDays: number
  ageFilterAction: "alert" | "quarantine" | "kick"
  ageFilterKickMessage: string | null
  panicSlowmodeEnabled: boolean
  panicSlowmodeSeconds: number
  panelChannelId: string | null
  antiRaidAction: "alert" | "quarantine" | "kick" | "ban"
  antiRaidAutoPanic: boolean
  antiNukeAction: "alert" | "strip" | "strip_quarantine"
  quarantineRoleId: string | null
  quarantineChannelId: string | null
  shieldEnabled: boolean
  shieldPostAnnouncements: boolean
  shieldChannelId: string | null
  shieldTriggerSubs: string[]
  shieldSlowmodeEnabled: boolean
  shieldSlowmodeSeconds: number
  shieldSlowmodeChannels: string[]
  shieldAgeFilterEnabled: boolean
  shieldAgeFilterDays: number
  /** Moderation while live: automod violations weigh double. Optional — older backends don't send it. */
  shieldModDoubleWeight?: boolean
  /** Moderation while live: members who joined less than N hours ago can't post links (0 = off). */
  shieldNewcomerLinksHours?: number
  shieldEmbedOn: Record<string, unknown> | null
  shieldEmbedOff: Record<string, unknown> | null
}

export type SecurityOverview = {
  settings: SecuritySettingsWire
  panicActive: boolean
  shieldActive: boolean
  premium: boolean
}

const sec = (guildId: string) => `${API_BASE}/guilds/${guildId}/security`

export async function getSecurityOverview(guildId: string): Promise<SecurityOverview> {
  const res = await fetch(sec(guildId), { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load security settings")
  return res.json()
}

export async function updateSecuritySettings(
  guildId: string,
  patch: Partial<SecuritySettingsWire>,
): Promise<SecuritySettingsWire> {
  const res = await fetch(`${sec(guildId)}/settings`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(patch),
  })
  if (!res.ok) await throwApiError(res, "Failed to save security settings")
  return res.json()
}

export async function applySecurityPreset(
  guildId: string,
  preset: "relaxed" | "standard" | "strict",
): Promise<SecuritySettingsWire> {
  const res = await fetch(`${sec(guildId)}/preset/${preset}`, { ...fetchOptions, method: "POST" })
  if (!res.ok) await throwApiError(res, "Failed to apply preset")
  return res.json()
}

export async function setPanicMode(
  guildId: string,
  on: boolean,
): Promise<{ active: boolean; notes: string[] }> {
  const res = await fetch(`${sec(guildId)}/panic/${on ? "on" : "off"}`, { ...fetchOptions, method: "POST" })
  if (!res.ok) await throwApiError(res, "Failed to toggle Panic Mode")
  return res.json()
}

export async function refreshSecurityPanel(guildId: string): Promise<void> {
  const res = await fetch(`${sec(guildId)}/panel/refresh`, { ...fetchOptions, method: "POST" })
  if (!res.ok) await throwApiError(res, "Failed to refresh panel")
}

export type WhitelistEntry = { id: string; entityType: "user" | "role"; entityId: string; name: string | null }

export async function getSecurityWhitelist(guildId: string): Promise<WhitelistEntry[]> {
  const res = await fetch(`${sec(guildId)}/whitelist`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load whitelist")
  return res.json()
}

export async function addSecurityWhitelist(
  guildId: string,
  entityType: "user" | "role",
  entityId: string,
): Promise<void> {
  const res = await fetch(`${sec(guildId)}/whitelist`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ entityType, entityId }),
  })
  if (!res.ok) await throwApiError(res, "Failed to add whitelist entry")
}

export async function removeSecurityWhitelist(guildId: string, id: string): Promise<void> {
  const res = await fetch(`${sec(guildId)}/whitelist/${id}`, { ...fetchOptions, method: "DELETE" })
  if (!res.ok) await throwApiError(res, "Failed to remove whitelist entry")
}

export type QuarantineRow = {
  id: string
  userId: string
  userTag: string | null
  reason: string | null
  source: string
  createdAt: string
}

export async function setupQuarantine(guildId: string): Promise<{ ok: boolean; warnings: string[] }> {
  const res = await fetch(`${sec(guildId)}/quarantine/setup`, { ...fetchOptions, method: "POST" })
  if (!res.ok) await throwApiError(res, "Quarantine setup failed")
  return res.json()
}

export async function listQuarantine(guildId: string): Promise<QuarantineRow[]> {
  const res = await fetch(`${sec(guildId)}/quarantine`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load quarantine")
  return res.json()
}

export async function resolveQuarantine(
  guildId: string,
  recordId: string,
  action: "approve" | "kick" | "ban",
): Promise<void> {
  const res = await fetch(`${sec(guildId)}/quarantine/${recordId}/${action}`, {
    ...fetchOptions,
    method: "POST",
  })
  if (!res.ok) await throwApiError(res, "Failed to resolve quarantine case")
}

export type NukeIncidentRow = {
  id: string
  userId: string
  userTag: string | null
  roles: string[]
  detector: string
  restored: boolean
  createdAt: string
}

export async function listNukeIncidents(guildId: string): Promise<NukeIncidentRow[]> {
  const res = await fetch(`${sec(guildId)}/nuke-incidents`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load incidents")
  return res.json()
}

export async function restoreNukeIncident(
  guildId: string,
  id: string,
): Promise<{ ok: boolean; note: string }> {
  const res = await fetch(`${sec(guildId)}/nuke-incidents/${id}/restore`, {
    ...fetchOptions,
    method: "POST",
  })
  if (!res.ok) await throwApiError(res, "Restore failed")
  return res.json()
}

export type SnapshotRow = {
  id: string
  type: "auto" | "manual"
  createdAt: string
  counts: { roles: number; categories: number; channels: number }
}

export type SnapshotPreview = {
  snapshot: { id: string; createdAt: string; type: string }
  counts: { roles: number; categories: number; channels: number }
  missingRoles: string[]
  missingCategories: string[]
  missingChannels: string[]
}

export type RestoreProgressWire = {
  status: "idle" | "running" | "completed" | "failed"
  step?: string
  created?: { roles: number; categories: number; channels: number; permissionsFixed: number }
  rebound?: string[]
  error?: string | null
}

export async function listSnapshots(guildId: string): Promise<SnapshotRow[]> {
  const res = await fetch(`${sec(guildId)}/snapshots`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load snapshots")
  return res.json()
}

export async function takeSnapshot(guildId: string): Promise<void> {
  const res = await fetch(`${sec(guildId)}/snapshots`, { ...fetchOptions, method: "POST" })
  if (!res.ok) await throwApiError(res, "Snapshot failed")
}

export async function previewSnapshot(guildId: string, id: string): Promise<SnapshotPreview> {
  const res = await fetch(`${sec(guildId)}/snapshots/${id}/preview`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Preview failed")
  return res.json()
}

export async function restoreSnapshot(guildId: string, id: string): Promise<void> {
  const res = await fetch(`${sec(guildId)}/snapshots/${id}/restore`, { ...fetchOptions, method: "POST" })
  if (!res.ok) await throwApiError(res, "Restore failed")
}

export async function getRestoreProgress(guildId: string): Promise<RestoreProgressWire> {
  const res = await fetch(`${sec(guildId)}/snapshots/restore/progress`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load restore progress")
  return res.json()
}

// ─── Owner admin: manual subscriptions (TZ §15) ─────────────────────────────

export interface AdminSubscriptionRow {
  guildId: string
  guildName: string | null
  botOnGuild: boolean
  active: boolean
  plan: string
  source: "stripe" | "manual"
  until: string | null
  /** When this guild first got premium. */
  since: string
  updatedAt: string
}

export interface AdminGuildHit {
  guildId: string
  name: string
  iconUrl: string | null
  memberCount: number | null
  userRole?: "owner" | "admin"
}

export interface AdminSubscriptionAuditRow {
  id: string
  action: "grant" | "cancel"
  guildId: string
  guildName: string | null
  adminId: string
  adminName: string | null
  durationDays: number | null
  reason: string | null
  source: string | null
  createdAt: string
}

export async function adminListSubscriptions(): Promise<AdminSubscriptionRow[]> {
  const res = await fetch(`${API_BASE}/admin/subscriptions`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load subscriptions")
  return res.json()
}

export async function adminSearchGuilds(q: string): Promise<AdminGuildHit[]> {
  const res = await fetch(`${API_BASE}/admin/subscriptions/search-guild?q=${encodeURIComponent(q)}`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Search failed")
  return res.json()
}

export async function adminSearchUserGuilds(q: string): Promise<AdminGuildHit[]> {
  const res = await fetch(`${API_BASE}/admin/subscriptions/search-user?q=${encodeURIComponent(q)}`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Search failed")
  return res.json()
}

export async function adminGrantSubscription(body: {
  guildId: string
  days: number
  reason?: string
}): Promise<PremiumStatus> {
  const res = await fetch(`${API_BASE}/admin/subscriptions/grant`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to grant subscription")
  return res.json()
}

export async function adminCancelSubscription(body: {
  guildId: string
  reason?: string
}): Promise<PremiumStatus> {
  const res = await fetch(`${API_BASE}/admin/subscriptions/cancel`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to cancel subscription")
  return res.json()
}

export async function adminSubscriptionHistory(): Promise<AdminSubscriptionAuditRow[]> {
  const res = await fetch(`${API_BASE}/admin/subscriptions/history`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load history")
  return res.json()
}

/** Re-post an existing template message to a channel (new Discord message). */
export async function resendGuildMessage(
  guildId: string,
  msgId: string,
  discordChannelId: string,
): Promise<GuildMessage> {
  const res = await fetch(`${guildData(guildId)}/messages/${msgId}/send`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ discordChannelId }),
  })
  if (!res.ok) await throwApiError(res, "Failed to post message")
  return res.json()
}

export async function updateGuildReactionRole(
  guildId: string,
  rrId: string,
  body: { emojiKey?: string; discordRoleId?: string },
): Promise<GuildReactionRole> {
  const res = await fetch(`${guildData(guildId)}/reaction-roles/${rrId}`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to update reaction role")
  return res.json()
}

export async function deleteGuildReactionRole(guildId: string, rrId: string): Promise<void> {
  const res = await fetch(`${guildData(guildId)}/reaction-roles/${rrId}`, {
    ...fetchOptions,
    method: "DELETE",
  })
  if (!res.ok) await throwApiError(res, "Failed to delete reaction role")
}

// ─── Welcome / Goodbye ──────────────────────────────────────────────────────

export type WelcomeButton = {
  label: string
  url: string
  emoji?: string | null
}

export type ImageSendMode = "with_text" | "before_text" | "image_only"
export type WelcomeVariantRole = "new_member" | "returning_member"

export type AvatarConfig = {
  enabled: boolean
  x: number
  y: number
  radius: number
  borderColor: string
  borderWidth: number
}

export type ImageTextBlock = {
  enabled: boolean
  text: string
  x: number
  y: number
  fontSize: number
  color: string
  bold: boolean
  align: "left" | "center" | "right"
  strokeColor?: string | null
  strokeWidth?: number
}

export type UsernameConfig = Omit<ImageTextBlock, "text">

export type VariantImageFields = {
  imageEnabled: boolean
  imageSendMode: ImageSendMode
  /** Plain image/GIF attached to the message as a file (ТЗ №2). */
  attachmentUrl: string | null
  backgroundImageUrl: string | null
  backgroundFill: string | null
  avatarConfig: AvatarConfig | null
  usernameConfig: UsernameConfig | null
  imageTextConfig: ImageTextBlock | null
}

export type WelcomeVariant = VariantImageFields & {
  id: string
  text: string
  orderIndex: number
  role: WelcomeVariantRole
  buttonsConfig: WelcomeButton[] | null
}

export type GoodbyeVariant = VariantImageFields & {
  id: string
  text: string
  orderIndex: number
}

export type WelcomeConfig = {
  id: string
  guildId: string
  enabled: boolean
  sendMode: "channel" | "dm"
  channelId: string | null
  returningMemberEnabled: boolean
  templates: WelcomeVariant[]
  variables?: { key: string; desc: string }[]
}

export type GoodbyeConfig = {
  id: string
  guildId: string
  enabled: boolean
  channelId: string | null
  templates: GoodbyeVariant[]
  variables?: { key: string; desc: string }[]
}

export type WelcomeVariantInput = Partial<VariantImageFields> & {
  id?: string
  text: string
  orderIndex?: number
  role?: WelcomeVariantRole
  buttonsConfig?: WelcomeButton[] | null
}

export type GoodbyeVariantInput = Partial<VariantImageFields> & {
  id?: string
  text: string
  orderIndex?: number
}

export type WelcomeUpdateBody = {
  enabled?: boolean
  sendMode?: "channel" | "dm"
  channelId?: string | null
  returningMemberEnabled?: boolean
  variants?: WelcomeVariantInput[]
}

export type GoodbyeUpdateBody = {
  enabled?: boolean
  channelId?: string | null
  variants?: GoodbyeVariantInput[]
}

export type PreviewImageBody = Partial<VariantImageFields> & {
  sampleText?: string
}

export async function getWelcomeConfig(guildId: string): Promise<WelcomeConfig> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/welcome`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load welcome config")
  return res.json()
}

export async function updateWelcomeConfig(guildId: string, body: WelcomeUpdateBody): Promise<WelcomeConfig> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/welcome`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to save welcome config")
  return res.json()
}

export async function testWelcomeMessage(
  guildId: string,
  body?: { variantId?: string; returning?: boolean },
): Promise<{ ok: boolean; sent: string; withImage: boolean }> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/welcome/test`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body ?? {}),
  })
  if (!res.ok) await throwApiError(res, "Failed to send test welcome")
  return res.json()
}

export async function getGoodbyeConfig(guildId: string): Promise<GoodbyeConfig> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/goodbye`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load goodbye config")
  return res.json()
}

export async function updateGoodbyeConfig(guildId: string, body: GoodbyeUpdateBody): Promise<GoodbyeConfig> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/goodbye`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to save goodbye config")
  return res.json()
}

export async function testGoodbyeMessage(
  guildId: string,
  body?: { variantId?: string },
): Promise<{ ok: boolean; sent: string; withImage: boolean }> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/goodbye/test`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body ?? {}),
  })
  if (!res.ok) await throwApiError(res, "Failed to send test goodbye")
  return res.json()
}

/**
 * Render a welcome/goodbye preview image on the server with the given form state.
 * Returns a Blob the caller can turn into a URL.createObjectURL.
 */
export async function fetchWelcomePreviewImage(
  guildId: string,
  body: PreviewImageBody,
  kind: "welcome" | "goodbye" = "welcome",
): Promise<Blob> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/${kind}/preview-image`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to render preview")
  return res.blob()
}

// ─── Leveling ────────────────────────────────────────────

export type LevelingSettings = {
  serverId: string
  enabled: boolean
  levelupChannelId: string | null  // real channel id, 'dm', or null (disabled)
  levelupMessageTemplate: string
  notifyOnlyNewTier: boolean
  chatXpEnabled: boolean
  chatXpMin: number
  chatXpMax: number
  chatXpCooldown: number
  chatXpMinLength: number
  voiceXpEnabled: boolean
  voiceXpPerMinute: number
  voiceXpMinUsers: number
  voiceXpAfkMinutes: number
  watchXpEnabled?: boolean
  watchXpPerTick?: number
  watchXpDailyCap?: number
  roleRewardsMode: "stack" | "replace"
  rankBgImageUrl: string | null
  /** Optional background for the taller leaderboard card. */
  rankBgTallImageUrl?: string | null
  rankBgColor: string
  rankOverlayOpacity: number
  rankPrimaryTextColor: string
  rankSecondaryTextColor: string
  rankAccentColor: string
  rankProgressColor: string
  rankProgressBgColor: string
  rankCardFont?: string
}

export type LevelingTier = {
  id?: string
  name: string
  emoji: string | null
  iconUrl: string | null
  startLevel: number
  endLevel: number
  color: string
  levelupMessage: string | null
  sortOrder: number
}

export type RoleReward = { id?: string; level: number; roleId: string }
export type NoXpRoleEntry = { id: string; roleId: string }
export type NoXpChannelEntry = { id: string; channelId: string; channelType: "text" | "voice" }
export type IgnoredUserEntry = { id: string; discordId: string }

export type LevelingState = {
  settings: LevelingSettings
  tiers: LevelingTier[]
  rewards: RoleReward[]
  noXpRoles: NoXpRoleEntry[]
  noXpChannels: NoXpChannelEntry[]
  ignoredUsers: IgnoredUserEntry[]
  limits: { roleRewards: number }
  warnings: { roleHierarchy: string[] }
}

export async function getLeveling(guildId: string): Promise<LevelingState> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/leveling`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Failed to load leveling state")
  return res.json()
}

export async function updateLevelingSettings(
  guildId: string,
  body: Partial<LevelingSettings>,
): Promise<LevelingSettings> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/leveling/settings`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to save settings")
  return res.json()
}

export async function replaceLevelingTiers(
  guildId: string,
  tiers: Partial<LevelingTier>[],
): Promise<LevelingTier[]> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/leveling/tiers`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify({ tiers }),
  })
  if (!res.ok) await throwApiError(res, "Failed to save tiers")
  return res.json()
}

export async function resetLevelingTiers(guildId: string): Promise<LevelingTier[]> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/leveling/tiers/reset`, {
    ...fetchOptions,
    method: "PUT",
  })
  if (!res.ok) await throwApiError(res, "Failed to reset tiers")
  return res.json()
}

export async function replaceLevelingRoleRewards(
  guildId: string,
  rewards: RoleReward[],
): Promise<RoleReward[]> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/leveling/role-rewards`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify({ rewards }),
  })
  if (!res.ok) await throwApiError(res, "Failed to save role rewards")
  return res.json()
}

export async function replaceNoXpRoles(
  guildId: string,
  roleIds: string[],
): Promise<NoXpRoleEntry[]> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/leveling/no-xp-roles`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify({ roleIds }),
  })
  if (!res.ok) await throwApiError(res, "Failed to save no-XP roles")
  return res.json()
}

export async function replaceNoXpChannels(
  guildId: string,
  body: { text: string[]; voice: string[] },
): Promise<NoXpChannelEntry[]> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/leveling/no-xp-channels`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to save no-XP channels")
  return res.json()
}

export async function removeIgnoredUser(guildId: string, discordId: string): Promise<void> {
  const res = await fetch(
    `${API_BASE}/guilds/${guildId}/leveling/ignored-users/${discordId}`,
    { ...fetchOptions, method: "DELETE" },
  )
  if (!res.ok) await throwApiError(res, "Failed to remove ignored user")
}

export async function recalcLeveling(guildId: string): Promise<{ updated: number }> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/leveling/recalc`, {
    ...fetchOptions,
    method: "PUT",
  })
  if (!res.ok) await throwApiError(res, "Failed to recalc")
  return res.json()
}

export async function wipeLeveling(guildId: string): Promise<{ ok: boolean; affected: number }> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/leveling/xp-all`, {
    ...fetchOptions,
    method: "DELETE",
  })
  if (!res.ok) await throwApiError(res, "Failed to wipe XP")
  return res.json()
}

/** Returns the canonical CSV download URL. The browser will navigate to it; cookies go along. */
export function levelingCsvExportUrl(guildId: string): string {
  return `${API_BASE}/guilds/${guildId}/leveling/xp-export.csv`
}

// ── Per-command permissions (Misha TZ pt.2 §6) ───────────

export type LevelingCommandKey =
  | "rank"
  | "leaderboard"
  | "xp.give"
  | "xp.remove"
  | "xp.set"
  | "xp.reset"
  | "xp.ignore"
  | "xp.recalc"

export type LevelingPermMode = "everyone" | "admins" | "roles"

export interface LevelingCommandPermission {
  command: LevelingCommandKey
  mode: LevelingPermMode
  allowedRoleIds: string[]
}

export interface LevelingPermissionsResponse {
  /** Canonical command list with the hard-coded server defaults. The dashboard
   *  uses it to render rows even before any override exists in DB. */
  commands: { command: LevelingCommandKey; defaultMode: LevelingPermMode }[]
  /** Effective permissions per command — DB rows merged over defaults. */
  permissions: LevelingCommandPermission[]
}

export async function getLevelingPermissions(
  guildId: string,
): Promise<LevelingPermissionsResponse> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/leveling/permissions`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Failed to load permissions")
  return res.json()
}

export async function setLevelingPermission(
  guildId: string,
  command: LevelingCommandKey,
  body: { mode: LevelingPermMode; allowedRoleIds: string[] },
): Promise<LevelingCommandPermission> {
  const res = await fetch(
    `${API_BASE}/guilds/${guildId}/leveling/permissions/${encodeURIComponent(command)}`,
    {
      ...fetchOptions,
      method: "PUT",
      body: JSON.stringify(body),
    },
  )
  if (!res.ok) await throwApiError(res, "Failed to save permission")
  return res.json()
}

export type XpEventType =
  | "chat"
  | "voice"
  | "admin_give"
  | "admin_remove"
  | "admin_set"
  | "admin_reset"

export type LevelingEvent = {
  id: string
  discordId: string
  eventType: XpEventType
  xpAmount: number
  newTotal: string
  newLevel: number
  createdAt: string
}

export type LevelingEventsResponse = {
  total: number
  limit: number
  offset: number
  events: LevelingEvent[]
}

export async function getLevelingEvents(
  guildId: string,
  opts: { userId?: string; types?: XpEventType[]; limit?: number; offset?: number } = {},
): Promise<LevelingEventsResponse> {
  const params = new URLSearchParams()
  if (opts.userId) params.set("userId", opts.userId)
  if (opts.types?.length) params.set("type", opts.types.join(","))
  if (opts.limit !== undefined) params.set("limit", String(opts.limit))
  if (opts.offset !== undefined) params.set("offset", String(opts.offset))
  const qs = params.toString() ? `?${params.toString()}` : ""
  const res = await fetch(`${API_BASE}/guilds/${guildId}/leveling/events${qs}`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Failed to load audit log")
  return res.json()
}

// ─── Twitch live notifications ──────────────────────────

export type StreamPlatform = "twitch" | "youtube" | "kick" | "tiktok"

export type TwitchEmbedConfig = {
  color?: string
  titleTemplate?: string
  descriptionTemplate?: string
  buttonLabel?: string
  contentTemplate?: string
  showGame?: boolean
  showThumbnail?: boolean
  showStreamerAvatar?: boolean
}

export type TwitchSubscription = {
  id: string
  platform: StreamPlatform
  platformUserId: string
  platformUsername: string
  discordChannelId: string
  enabled: boolean
  isLive: boolean
  currentStreamId: string | null
  currentStreamStartedAt: string | null
  contentTemplate: string | null
  embedConfig: TwitchEmbedConfig
  /** Notification variation (правки §7/§8). */
  format: "text" | "embed" | "image"
  embedJson: Record<string, unknown> | null
  buttons: TemplateButton[]
  imageUrl: string | null
  offlineEnabled: boolean
  offlineTemplate: string | null
  createdAt: string
}

export type TwitchListResponse = {
  configured: boolean
  limit: number
  moduleEnabled: boolean
  subscriptions: TwitchSubscription[]
}

export async function getTwitchSubscriptions(guildId: string): Promise<TwitchListResponse> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/twitch`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Failed to load Twitch subscriptions")
  return res.json()
}

export async function addTwitchSubscription(
  guildId: string,
  body: { username: string; discordChannelId: string },
): Promise<TwitchSubscription> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/twitch`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to add Twitch channel")
  return res.json()
}

export async function removeTwitchSubscription(guildId: string, subId: string): Promise<void> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/twitch/${subId}`, {
    ...fetchOptions,
    method: "DELETE",
  })
  if (!res.ok) await throwApiError(res, "Failed to remove Twitch channel")
}

export async function updateTwitchSubscription(
  guildId: string,
  subId: string,
  body: {
    discordChannelId?: string
    enabled?: boolean
    contentTemplate?: string | null
    embedConfig?: Partial<TwitchEmbedConfig>
    format?: "text" | "embed" | "image"
    embedJson?: Record<string, unknown> | null
    buttons?: TemplateButton[]
    imageUrl?: string | null
    offlineEnabled?: boolean
    offlineTemplate?: string | null
  },
): Promise<TwitchSubscription> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/twitch/${subId}`, {
    ...fetchOptions,
    method: "PATCH",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to update Twitch subscription")
  return res.json()
}

export async function toggleTwitchModule(
  guildId: string,
  enabled: boolean,
): Promise<{ ok: boolean; enabled: boolean }> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/twitch/module/enabled`, {
    ...fetchOptions,
    method: "PATCH",
    body: JSON.stringify({ enabled }),
  })
  if (!res.ok) await throwApiError(res, "Failed to toggle module")
  return res.json()
}

export type RankCardStyleOverride = Partial<{
  rankCardFont: string
  rankBgImageUrl: string | null
  rankBgTallImageUrl: string | null
  rankBgColor: string
  rankOverlayOpacity: number
  rankPrimaryTextColor: string
  rankSecondaryTextColor: string
  rankAccentColor: string
  rankProgressColor: string
  rankProgressBgColor: string
}>

/** Fetch a live PNG preview of the rank card with the given style overrides. */
export async function fetchRankCardPreview(
  guildId: string,
  style: RankCardStyleOverride,
): Promise<Blob> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/leveling/preview-image`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(style),
  })
  if (!res.ok) await throwApiError(res, "Failed to render rank card preview")
  return res.blob()
}

/** Ask the bot to drop the current admin's real rank card into a channel. */
export async function sendTestRankCard(guildId: string, channelId: string): Promise<{ ok: boolean }> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/leveling/test-card`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify({ channelId }),
  })
  if (!res.ok) await throwApiError(res, "Failed to send test rank card")
  return res.json()
}

// ─── Template leveling (owner-admin) ─────────────────────
// Backend mirror of the per-guild leveling endpoints, but keyed on template_id
// and using role/channel NAMES (resolved to IDs at install). Reuses
// LevelingTier / LevelingSettings shapes where possible — only the channel
// representation differs (name+mode vs. id).

export type TemplateLevelingSettings = {
  templateId: string
  enabled: boolean
  levelupChannelName: string | null
  levelupChannelMode: "channel" | "dm" | "disabled"
  levelupMessageTemplate: string
  notifyOnlyNewTier: boolean
  chatXpEnabled: boolean
  chatXpMin: number
  chatXpMax: number
  chatXpCooldown: number
  chatXpMinLength: number
  voiceXpEnabled: boolean
  voiceXpPerMinute: number
  voiceXpMinUsers: number
  voiceXpAfkMinutes: number
  roleRewardsMode: "stack" | "replace"
  rankBgImageUrl: string | null
  /** Optional background for the taller leaderboard card. */
  rankBgTallImageUrl?: string | null
  rankBgColor: string
  rankOverlayOpacity: number
  rankPrimaryTextColor: string
  rankSecondaryTextColor: string
  rankAccentColor: string
  rankProgressColor: string
  rankProgressBgColor: string
}

export type TemplateLevelingTier = {
  id?: string
  name: string
  emoji: string | null
  iconUrl: string | null
  startLevel: number
  endLevel: number
  color: string
  levelupMessage: string | null
  sortOrder: number
}

export type TemplateRoleReward = { id?: string; level: number; roleName: string }
export type TemplateNoXpRole = { id: string; roleName: string }
export type TemplateNoXpChannel = { id: string; channelName: string; channelType: "text" | "voice" }

export type TemplateLevelingState = {
  enabled: boolean
  settings: TemplateLevelingSettings
  tiers: TemplateLevelingTier[]
  rewards: TemplateRoleReward[]
  noXpRoles: TemplateNoXpRole[]
  noXpChannels: TemplateNoXpChannel[]
}

export async function getTemplateLeveling(templateId: string): Promise<TemplateLevelingState> {
  const res = await fetch(`${API_BASE}/server-templates/${templateId}/leveling`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Failed to load template leveling")
  return res.json()
}

export async function toggleTemplateLevelingEnabled(
  templateId: string,
  enabled: boolean,
): Promise<{ enabled: boolean }> {
  const res = await fetch(`${API_BASE}/server-templates/${templateId}/leveling/enabled`, {
    ...fetchOptions,
    method: "PATCH",
    body: JSON.stringify({ enabled }),
  })
  if (!res.ok) await throwApiError(res, "Failed to toggle leveling")
  return res.json()
}

export async function updateTemplateLevelingSettings(
  templateId: string,
  body: Partial<TemplateLevelingSettings>,
): Promise<TemplateLevelingSettings> {
  const res = await fetch(`${API_BASE}/server-templates/${templateId}/leveling/settings`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to save settings")
  return res.json()
}

export async function replaceTemplateLevelingTiers(
  templateId: string,
  tiers: Partial<TemplateLevelingTier>[],
): Promise<TemplateLevelingTier[]> {
  const res = await fetch(`${API_BASE}/server-templates/${templateId}/leveling/tiers`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify({ tiers }),
  })
  if (!res.ok) await throwApiError(res, "Failed to save tiers")
  return res.json()
}

export async function resetTemplateLevelingTiers(templateId: string): Promise<TemplateLevelingTier[]> {
  const res = await fetch(`${API_BASE}/server-templates/${templateId}/leveling/tiers/reset`, {
    ...fetchOptions,
    method: "PUT",
  })
  if (!res.ok) await throwApiError(res, "Failed to reset tiers")
  return res.json()
}

export async function replaceTemplateLevelingRoleRewards(
  templateId: string,
  rewards: TemplateRoleReward[],
): Promise<TemplateRoleReward[]> {
  const res = await fetch(`${API_BASE}/server-templates/${templateId}/leveling/role-rewards`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify({ rewards }),
  })
  if (!res.ok) await throwApiError(res, "Failed to save role rewards")
  return res.json()
}

export async function replaceTemplateNoXpRoles(
  templateId: string,
  roleNames: string[],
): Promise<TemplateNoXpRole[]> {
  const res = await fetch(`${API_BASE}/server-templates/${templateId}/leveling/no-xp-roles`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify({ roleNames }),
  })
  if (!res.ok) await throwApiError(res, "Failed to save no-XP roles")
  return res.json()
}

export async function replaceTemplateNoXpChannels(
  templateId: string,
  body: { text: string[]; voice: string[] },
): Promise<TemplateNoXpChannel[]> {
  const res = await fetch(`${API_BASE}/server-templates/${templateId}/leveling/no-xp-channels`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to save no-XP channels")
  return res.json()
}

export async function wipeTemplateLeveling(templateId: string): Promise<{ ok: boolean }> {
  const res = await fetch(`${API_BASE}/server-templates/${templateId}/leveling`, {
    ...fetchOptions,
    method: "DELETE",
  })
  if (!res.ok) await throwApiError(res, "Failed to wipe template leveling")
  return res.json()
}

// ── Premium subscription (Misha TZ v2.1) ─────────────────
// Status is per-guild; the single source of truth behind the dashboard badge
// and every feature gate. Backed by GET/PUT /api/guilds/:id/premium.

export interface PremiumStatus {
  premium: boolean
  plan: string
  /** ISO end of current period, or null for open-ended/none. */
  until: string | null
  /** On the 30-day gift that comes with a store template. */
  trial?: boolean
  trialDaysLeft?: number | null
  /** The yearly plan can be bought. */
  yearly?: boolean
  /** The renewal charge failed; Premium works until `until` unless the card is updated. */
  paymentFailed?: boolean
}

export async function getPremiumStatus(guildId: string): Promise<PremiumStatus> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/premium`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load premium status")
  return res.json()
}

/** Admin-only manual toggle (testing / comp grants). until=null → open-ended. */
export async function setPremiumStatus(
  guildId: string,
  body: { active: boolean; until?: string | null },
): Promise<PremiumStatus> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/premium`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to set premium status")
  return res.json()
}

// ── Scheduled posts (TZ v2.1 §2, premium) ────────────────

export type ScheduleKind = "once" | "daily" | "weekly" | "monthly"

export interface ScheduledPost {
  id: string
  guildId: string
  channelId: string
  content: string | null
  embedJson: Record<string, unknown> | null
  componentsJson: unknown[] | null
  kind: ScheduleKind
  timeOfDay: string | null
  daysOfWeek: number[] | null
  dayOfMonth: number | null
  nextRunAt: string | null
  lastRunAt: string | null
  status: "active" | "paused" | "done"
  runCount: number
  createdAt: string
}

export interface ScheduledPostInput {
  channelId: string
  content?: string | null
  embedJson?: Record<string, unknown> | null
  componentsJson?: unknown[] | null
  kind: ScheduleKind
  runAt?: string
  timeOfDay?: string
  daysOfWeek?: number[]
  dayOfMonth?: number
  status?: "active" | "paused"
}

export async function listScheduledPosts(guildId: string): Promise<ScheduledPost[]> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/scheduled-posts`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load scheduled posts")
  return res.json()
}

export async function createScheduledPost(guildId: string, body: ScheduledPostInput): Promise<ScheduledPost> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/scheduled-posts`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to create scheduled post")
  return res.json()
}

export async function updateScheduledPost(
  guildId: string,
  id: string,
  body: Partial<ScheduledPostInput>,
): Promise<ScheduledPost> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/scheduled-posts/${id}`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to update scheduled post")
  return res.json()
}

export async function deleteScheduledPost(guildId: string, id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/scheduled-posts/${id}`, {
    ...fetchOptions,
    method: "DELETE",
  })
  if (!res.ok) await throwApiError(res, "Failed to delete scheduled post")
}

// ── Bot Personalization (TZ v2.1 §8, premium) ────────────

export interface BotPersonalizationSettings {
  enabled: boolean
  customName: string | null
  customAvatarUrl: string | null
  missingWebhookPerms: { channelId: string; channelName: string }[]
}

export async function getBotPersonalization(guildId: string): Promise<BotPersonalizationSettings> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/personalization`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load personalization")
  return res.json()
}

export async function saveBotPersonalization(
  guildId: string,
  body: { enabled?: boolean; customName?: string | null; customAvatarUrl?: string | null },
): Promise<BotPersonalizationSettings> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/personalization`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to save personalization")
  return res.json()
}

export async function previewBotPersonalization(
  guildId: string,
  channelId: string,
): Promise<{ ok: boolean; via: "webhook" | "bot" }> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/personalization/preview`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ channelId }),
  })
  if (!res.ok) await throwApiError(res, "Failed to send preview")
  return res.json()
}

// ── Stripe checkout (Premium billing) ────────────────────

/** Returns the Stripe-hosted checkout URL; caller redirects the browser there. */
export async function createPremiumCheckout(guildId: string, plan: "month" | "year" = "month"): Promise<{ url: string }> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/premium/checkout`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ plan }),
  })
  if (!res.ok) await throwApiError(res, "Failed to start checkout")
  return res.json()
}

/** Stripe Customer Portal (cancel / change card) for the guild's subscription. */
export async function createPremiumPortal(guildId: string): Promise<{ url: string }> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/premium/portal`, {
    ...fetchOptions,
    method: "POST",
  })
  if (!res.ok) await throwApiError(res, "Failed to open billing portal")
  return res.json()
}

// ─── Admin: sales (shop orders + premium ledger) ────────────────────────────

export type AdminSaleRow = {
  id: string
  kind: "shop" | "premium"
  at: string
  title: string
  subtitle: string | null
  amount: number
  currency: string
  status: string
  provider: string
}

export type AdminSalesSummary = {
  range: "today" | "week" | "month" | "all"
  shop: {
    count: number
    refunded: number
    revenue: number
    byProduct: { name: string; count: number; revenue: number }[]
  }
  premium: {
    count: number
    newCount: number
    renewalCount: number
    grantedCount: number
    revenue: number
  }
  currency: string
  total: number
  rows: AdminSaleRow[]
}

export async function adminSales(
  range: "today" | "week" | "month" | "all" = "month",
): Promise<AdminSalesSummary> {
  const res = await fetch(`${API_BASE}/admin/sales?range=${range}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load sales")
  return res.json()
}

// ─── Dev panel (ТЗ «Новая админ-панель», этап 1) ────────────────────────────

export type DevRole = "owner" | "admin" | "support" | "marketer"

export type DevMe = {
  discordId: string
  displayName: string | null
  role: DevRole
  totpEnabled: boolean
  totpVerified: boolean
  capabilities: {
    finances: boolean
    premiumGrant: boolean
    dataDelete: boolean
    manageDevUsers: boolean
    userData: boolean
    impersonateWrite: boolean
    impersonateRead: boolean
    write: boolean
  }
}

export type DevUserRow = {
  discordId: string
  displayName: string | null
  role: DevRole
  enabled: boolean
  totpEnabled: boolean
  lastLoginAt: string | null
  createdAt: string
}

export type AdminAuditRow = {
  id: string
  actorId: string
  actorName: string | null
  actorRole: string | null
  action: string
  objectType: string | null
  objectId: string | null
  objectLabel: string | null
  valueBefore: Record<string, unknown> | null
  valueAfter: Record<string, unknown> | null
  ip: string | null
  createdAt: string
}

const DEV_BASE = `${API_BASE}/dev`

/** Throws ApiError with message "2fa_required" / "2fa_setup_required" when locked. */
export async function devMe(): Promise<DevMe> {
  const res = await fetch(`${DEV_BASE}/me`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Dev access denied")
  return res.json()
}

export async function devTotpSetup(): Promise<{ secret: string; otpauth: string; qrDataUrl: string }> {
  const res = await fetch(`${DEV_BASE}/2fa/setup`, { ...fetchOptions, method: "POST" })
  if (!res.ok) await throwApiError(res, "Failed to start 2FA setup")
  return res.json()
}

export async function devTotpVerify(token: string): Promise<{ ok: true }> {
  const res = await fetch(`${DEV_BASE}/2fa/verify`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ token }),
  })
  if (!res.ok) await throwApiError(res, "Invalid code")
  return res.json()
}

export async function devLock(): Promise<{ ok: true }> {
  const res = await fetch(`${DEV_BASE}/lock`, { ...fetchOptions, method: "POST" })
  if (!res.ok) await throwApiError(res, "Failed to lock")
  return res.json()
}

export async function devListUsers(): Promise<DevUserRow[]> {
  const res = await fetch(`${DEV_BASE}/users`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load dev users")
  return res.json()
}

export async function devUpsertUser(body: {
  discordId: string
  role: DevRole
  displayName?: string
  enabled?: boolean
}): Promise<DevUserRow> {
  const res = await fetch(`${DEV_BASE}/users`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to save dev user")
  return res.json()
}

export async function devRemoveUser(discordId: string): Promise<{ ok: true }> {
  const res = await fetch(`${DEV_BASE}/users/${discordId}`, { ...fetchOptions, method: "DELETE" })
  if (!res.ok) await throwApiError(res, "Failed to remove dev user")
  return res.json()
}

export async function devReset2fa(discordId: string): Promise<{ ok: true }> {
  const res = await fetch(`${DEV_BASE}/users/${discordId}/reset-2fa`, {
    ...fetchOptions,
    method: "POST",
  })
  if (!res.ok) await throwApiError(res, "Failed to reset 2FA")
  return res.json()
}

export async function devAuditLog(params: { limit?: number; actorId?: string; action?: string } = {}): Promise<AdminAuditRow[]> {
  const q = new URLSearchParams()
  if (params.limit) q.set("limit", String(params.limit))
  if (params.actorId) q.set("actorId", params.actorId)
  if (params.action) q.set("action", params.action)
  const res = await fetch(`${DEV_BASE}/audit?${q}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load audit log")
  return res.json()
}

export interface SourcesReport {
  days: number
  sources: { source: string; visits: number; clicks: number; installs: number }[]
  pages: { path: string; visits: number }[]
  funnel: { installed: number; left_hour: number; left_day: number; left_any: number }
}

export async function devSources(days: number): Promise<SourcesReport> {
  const res = await fetch(`${DEV_BASE}/sources?days=${days}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load sources")
  return res.json()
}

/** Things the bot could not post because a channel does not let it. */
export interface DeliveryIssue {
  kind: string
  channelName: string
  path: string
}

export async function getGuildNotices(guildId: string): Promise<{ issues: DeliveryIssue[] }> {
  const res = await fetch(`${API_BASE}/guilds/${encodeURIComponent(guildId)}/notices`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load notices")
  return res.json()
}

// ─── Dev panel: dashboard (этап 2) ──────────────────────────────────────────

export type DevKpi = {
  value: number
  previous: number
  delta: number
  deltaPercent: number | null
  sparkline: number[]
}

export type DevBotEvent = {
  id: string
  kind: string
  guildId: string | null
  guildName: string | null
  memberCount: number | null
  userId: string | null
  userTag: string | null
  amount: number | null
  currency: string | null
  source: string | null
  meta: Record<string, unknown>
  createdAt: string
}

export type DevDashboard = {
  period: string
  health: {
    status: "online" | "degraded" | "offline"
    uptimeMs: number
    bootedAt: string
    version: string
    commit: string
    gatewayPing: number
    shards: { id: number; status: number; ping: number; guilds: number }[]
    process: { cpuPercent: number; rssMb: number; heapUsedMb: number; heapTotalMb: number }
    database: {
      ok: boolean
      activeConnections?: number
      size?: string
      poolTotal?: number | null
      poolIdle?: number | null
      error?: string
    }
    redis: { configured: boolean }
    twitch: { configured: boolean; webhookConfigured?: boolean; tracked?: number; live?: number }
  }
  kpis: Record<string, DevKpi>
  growth: {
    day: string
    installs: number
    uninstalls: number
    net: number
    guilds: number
    uniqueUsers: number
    mrrCents: number
    commands: number
  }[]
  topServers: {
    guildId: string
    name: string
    iconUrl: string | null
    members: number
    premium: boolean
    premiumSource: string | null
    installedAt: string | null
    messages7d: number
    lastActiveAt: string | null
    commands: number
  }[]
  errors: { type: string; module: string; count: number; guilds: number; first: string; last: string }[]
}

export async function devDashboard(period: string): Promise<DevDashboard> {
  const res = await fetch(`${API_BASE}/dev/dashboard?period=${period}`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Failed to load dashboard")
  return res.json()
}

export async function devEvents(params: { limit?: number; kinds?: string[]; before?: string } = {}): Promise<DevBotEvent[]> {
  const q = new URLSearchParams()
  if (params.limit) q.set("limit", String(params.limit))
  if (params.kinds?.length) q.set("kinds", params.kinds.join(","))
  if (params.before) q.set("before", params.before)
  const res = await fetch(`${API_BASE}/dev/dashboard/events?${q}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load events")
  return res.json()
}

/** SSE endpoint for the live feed — open with EventSource(withCredentials). */
export const DEV_EVENTS_STREAM_URL = `${API_BASE}/dev/dashboard/stream`

// ─── Dev panel: servers, subscriptions, users (этап 3) ──────────────────────

export type DevServerRow = {
  guildId: string
  name: string
  iconUrl: string | null
  ownerId: string | null
  ownerTag: string | null
  members: number
  installedAt: string | null
  premium: boolean
  premiumSource: string | null
  premiumUntil: string | null
  source: string | null
  lastActiveAt: string | null
  commands: number
  messages7d: number
  errors: number
  status: "active" | "blocked" | "removed"
}

export type DevServerFilters = {
  q?: string
  premium?: "premium" | "free"
  minMembers?: number
  inactiveDays?: number
  hasErrors?: boolean
  source?: string
}

export type DevModuleStatus = {
  key: string
  label: string
  configured: boolean
  enabled: boolean
  rows: number
  error?: string
}

export type DevServerCard = {
  guildId: string
  name: string
  iconUrl: string | null
  present: boolean
  blocked: { reason: string | null; at: string } | null
  owner: { id: string; tag: string; avatarUrl: string | null } | null
  createdAt: string | null
  installedAt: string | null
  members: number | null
  channels: number | null
  roles: number | null
  boostTier: number | null
  subscription: {
    active: boolean
    plan: string
    source: string
    externalId: string | null
    until: string | null
    since: string
  } | null
  payments: {
    id: string
    provider: string
    kind: string
    amount: number
    currency: string
    periodEnd: string | null
    adminName: string | null
    createdAt: string
  }[]
  modules: DevModuleStatus[]
  commands: number
  lastActiveAt: string | null
  events: { id: string; kind: string; amount: number | null; currency: string | null; meta: Record<string, unknown>; createdAt: string }[]
  errors: number
}

export type DevSubscriptionRow = {
  guildId: string
  guildName: string | null
  botPresent: boolean
  plan: string
  source: string
  externalId: string | null
  state: "active" | "expired" | "cancelled"
  until: string | null
  since: string
  updatedAt: string
}

export type DevDrift = {
  kind: string
  severity: "critical" | "warning"
  guildId: string | null
  guildName: string | null
  subscriptionId: string | null
  stripeStatus: string | null
  localActive: boolean | null
  localUntil: string | null
  stripeUntil: string | null
  explanation: string
}

export type DevProblems = {
  stripeConfigured: boolean
  checked: number
  drifts: DevDrift[]
  paymentFailures: {
    guildId: string | null
    guildName: string | null
    amount: number | null
    currency: string | null
    meta: Record<string, unknown>
    createdAt: string
  }[]
}

const DEV_API = `${API_BASE}/dev`

export async function devServers(filters: DevServerFilters = {}): Promise<DevServerRow[]> {
  const q = new URLSearchParams()
  if (filters.q) q.set("q", filters.q)
  if (filters.premium) q.set("premium", filters.premium)
  if (filters.minMembers) q.set("minMembers", String(filters.minMembers))
  if (filters.inactiveDays) q.set("inactiveDays", String(filters.inactiveDays))
  if (filters.hasErrors) q.set("hasErrors", "true")
  if (filters.source) q.set("source", filters.source)
  const res = await fetch(`${DEV_API}/servers?${q}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load servers")
  return res.json()
}

export const DEV_SERVERS_CSV_URL = `${DEV_API}/servers/export.csv`

export async function devServerCard(guildId: string): Promise<DevServerCard> {
  const res = await fetch(`${DEV_API}/servers/${guildId}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load server")
  return res.json()
}

export async function devServerAction(
  guildId: string,
  action: string,
  body: Record<string, unknown> = {},
): Promise<unknown> {
  const res = await fetch(`${DEV_API}/servers/${guildId}/${action}`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Action failed")
  return res.json()
}

export async function devSubscriptions(): Promise<DevSubscriptionRow[]> {
  const res = await fetch(`${DEV_API}/subscriptions`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load subscriptions")
  return res.json()
}

export async function devProblems(): Promise<DevProblems> {
  const res = await fetch(`${DEV_API}/subscriptions/problems`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load problems")
  return res.json()
}

export async function devSubscriptionAction(
  guildId: string,
  action: "resync" | "extend" | "refund",
  body: Record<string, unknown> = {},
): Promise<unknown> {
  const res = await fetch(`${DEV_API}/subscriptions/${guildId}/${action}`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Action failed")
  return res.json()
}

export async function devUserSearch(q: string): Promise<
  { userId: string; tag: string | null; avatarUrl: string | null; ownedGuilds: number }[]
> {
  const res = await fetch(`${DEV_API}/users/search?q=${encodeURIComponent(q)}`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Search failed")
  return res.json()
}

export async function devUserCard(userId: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${DEV_API}/users/${userId}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load user")
  return res.json()
}

// ─── Dev panel: template constructor (этап 4) ───────────────────────────────

export type DevTemplateCard = {
  id: string
  name: string
  description: string | null
  iconUrl: string | null
  coverImageUrl: string | null
  status: string
  price: number | null
  currency: string
  category: string | null
  sales: number
  channels: number
  latestVersion: number
  updatedAt: string | null
}

export type DevValidationIssue = {
  severity: "error" | "warning"
  target: string
  targetId: string | null
  targetName: string | null
  message: string
}

export type DevTemplateVersion = {
  id: string
  templateId: string
  version: number
  note: string | null
  createdBy: string | null
  summary: Record<string, number>
  createdAt: string
}

export async function devTemplates(params: { q?: string; status?: string } = {}): Promise<DevTemplateCard[]> {
  const query = new URLSearchParams()
  if (params.q) query.set("q", params.q)
  if (params.status) query.set("status", params.status)
  const res = await fetch(`${API_BASE}/dev/templates?${query}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load templates")
  return res.json()
}

export async function devTemplateValidate(
  id: string,
): Promise<{ ok: boolean; issues: DevValidationIssue[] }> {
  const res = await fetch(`${API_BASE}/dev/templates/${id}/validate`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Validation failed")
  return res.json()
}

export async function devTemplateDuplicate(id: string, name?: string): Promise<{ id: string }> {
  const res = await fetch(`${API_BASE}/dev/templates/${id}/duplicate`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ name }),
  })
  if (!res.ok) await throwApiError(res, "Duplicate failed")
  return res.json()
}

export async function devTemplateVersions(id: string): Promise<DevTemplateVersion[]> {
  const res = await fetch(`${API_BASE}/dev/templates/${id}/versions`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load versions")
  return res.json()
}

export async function devTemplatePublish(id: string, note?: string): Promise<{ version: number }> {
  const res = await fetch(`${API_BASE}/dev/templates/${id}/versions`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ note }),
  })
  if (!res.ok) await throwApiError(res, "Publish failed")
  return res.json()
}

export async function devTemplateRestore(id: string, versionId: string): Promise<{ restoredTo: number }> {
  const res = await fetch(`${API_BASE}/dev/templates/${id}/versions/${versionId}/restore`, {
    ...fetchOptions,
    method: "POST",
  })
  if (!res.ok) await throwApiError(res, "Restore failed")
  return res.json()
}

export async function devTemplateReorder(
  id: string,
  body: {
    categories?: { id: string; position: number }[]
    channels?: { id: string; position: number; categoryName: string | null }[]
  },
): Promise<{ ok: true }> {
  const res = await fetch(`${API_BASE}/dev/templates/${id}/reorder`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Reorder failed")
  return res.json()
}

/** Create a new template from an exported JSON file. Existing templates are never changed. */
export async function devTemplateImport(data: unknown): Promise<{ id: string; name: string }> {
  const res = await fetch(`${API_BASE}/dev/templates/import`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(data),
  })
  if (!res.ok) await throwApiError(res, "Import failed")
  return res.json()
}

export async function devDeployTargets(): Promise<
  { guildId: string; name: string; iconUrl: string | null; members: number }[]
> {
  const res = await fetch(`${API_BASE}/dev/templates/deploy-targets`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load servers")
  return res.json()
}

export async function devTemplateTestDeploy(id: string, guildId: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE}/dev/templates/${id}/test-deploy`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ guildId }),
  })
  if (!res.ok) await throwApiError(res, "Test deploy failed")
  return res.json()
}

// ─── Dev panel: shop (этап 5) ───────────────────────────────────────────────

export type DevShopProduct = {
  id: string
  templateId: string
  templateName: string | null
  slug: string | null
  name: string
  status: string
  price: number
  oldPrice: number | null
  currency: string
  category: string | null
  tags: string[]
  coverImageUrl: string | null
  views: number
  sales: number
  refunds: number
  revenue: number
  conversion: number | null
  updatedAt: string
}

export type DevShopOrder = {
  id: string
  buyerId: string
  buyerTag: string | null
  productId: string | null
  productName: string
  amount: number
  discountAmount: number
  promoCode: string | null
  currency: string
  status: string
  flagged: boolean
  flagReason: string | null
  provider: string
  delivered: boolean
  deployedGuildId: string | null
  deployedAt: string | null
  createdAt: string
}

export type DevPromoCode = {
  id: string
  code: string
  discountType: "percent" | "amount"
  discountValue: number
  maxUses: number | null
  usedCount: number
  expiresAt: string | null
  productId: string | null
  productName: string | null
  active: boolean
  usable: boolean
  createdAt: string
}

export type DevShopRevenue = {
  days: number
  total: number
  orders: number
  averageOrder: number
  discountGiven: number
  currency: string
  series: { day: string; revenue: number; orders: number }[]
}

export async function devShopProducts(): Promise<DevShopProduct[]> {
  const res = await fetch(`${API_BASE}/dev/shop/products`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load products")
  return res.json()
}

export async function devShopOrders(params: { status?: string; q?: string } = {}): Promise<DevShopOrder[]> {
  const q = new URLSearchParams()
  if (params.status) q.set("status", params.status)
  if (params.q) q.set("q", params.q)
  const res = await fetch(`${API_BASE}/dev/shop/orders?${q}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load orders")
  return res.json()
}

export async function devShopOrderAction(
  id: string,
  action: "redeliver" | "flag" | "refund",
  body: Record<string, unknown> = {},
): Promise<unknown> {
  const res = await fetch(`${API_BASE}/dev/shop/orders/${id}/${action}`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Action failed")
  return res.json()
}

export async function devPromoCodes(): Promise<DevPromoCode[]> {
  const res = await fetch(`${API_BASE}/dev/shop/promo-codes`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load promo codes")
  return res.json()
}

export async function devSavePromoCode(body: {
  id?: string
  code: string
  discountType: "percent" | "amount"
  discountValue: number
  maxUses?: number | null
  expiresAt?: string | null
  productId?: string | null
  active?: boolean
}): Promise<DevPromoCode> {
  const res = await fetch(`${API_BASE}/dev/shop/promo-codes`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify(body),
  })
  if (!res.ok) await throwApiError(res, "Failed to save promo code")
  return res.json()
}

export async function devDeletePromoCode(id: string): Promise<{ ok: true }> {
  const res = await fetch(`${API_BASE}/dev/shop/promo-codes/${id}`, {
    ...fetchOptions,
    method: "DELETE",
  })
  if (!res.ok) await throwApiError(res, "Failed to delete promo code")
  return res.json()
}

export async function devShopRevenue(days = 30): Promise<DevShopRevenue> {
  const res = await fetch(`${API_BASE}/dev/shop/revenue?days=${days}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load revenue")
  return res.json()
}

/** Preview a promo code on the product page before checkout (этап 5). */
export async function checkPromoCode(
  code: string,
  productId: string,
): Promise<{ code: string; discount: number; finalPrice: number; currency: string }> {
  const res = await fetch(`${API_BASE}/store/promo/check`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ code, productId }),
  })
  if (!res.ok) await throwApiError(res, "Invalid promo code")
  return res.json()
}

// ─── Dev panel: logs (этап 6) ───────────────────────────────────────────────

export type DevSystemLog = {
  id: string
  level: string
  module: string | null
  message: string
  stack: string | null
  traceId: string | null
  guildId: string | null
  userId: string | null
  context: Record<string, unknown> | null
  createdAt: string
}

export type DevErrorGroup = {
  id: string
  fingerprint: string
  type: string
  module: string
  message: string
  stack: string | null
  count: number
  guilds: number
  status: "new" | "in_progress" | "resolved" | "ignored"
  firstSeenAt: string
  lastSeenAt: string
  assignedTo: string | null
  note: string | null
}

export type DevStripeLog = {
  id: string
  eventId: string
  eventType: string
  status: string
  error: string | null
  processedAt: string | null
  createdAt: string
}

export type DevDiscordApiRow = {
  route: string
  kind: string
  count: number
  lastAt: string
  maxRetryAfterMs: number | null
}

export type DevRetentionStats = {
  total: number
  size: string
  partitioned: boolean
  ttlDays: Record<string, number>
  byLevel: Record<string, number>
}

const LOGS = `${API_BASE}/dev/logs`

export async function devSystemLogs(params: {
  level?: string
  module?: string
  q?: string
  guildId?: string
  limit?: number
} = {}): Promise<DevSystemLog[]> {
  const query = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => v && query.set(k, String(v)))
  const res = await fetch(`${LOGS}/system?${query}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load logs")
  return res.json()
}

export const DEV_LOGS_STREAM_URL = `${LOGS}/system/stream`

export function devLogsCsvUrl(params: { level?: string; module?: string; q?: string }): string {
  const query = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => v && query.set(k, String(v)))
  return `${LOGS}/system/export.csv?${query}`
}

export async function devErrorGroups(status?: string): Promise<DevErrorGroup[]> {
  const res = await fetch(`${LOGS}/errors${status ? `?status=${status}` : ""}`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Failed to load errors")
  return res.json()
}

export async function devSetErrorStatus(
  id: string,
  status: string,
  note?: string,
): Promise<unknown> {
  const res = await fetch(`${LOGS}/errors/${id}/status`, {
    ...fetchOptions,
    method: "POST",
    body: JSON.stringify({ status, note }),
  })
  if (!res.ok) await throwApiError(res, "Failed to update status")
  return res.json()
}

export async function devStripeLogs(status?: string): Promise<DevStripeLog[]> {
  const res = await fetch(`${LOGS}/integrations/stripe${status ? `?status=${status}` : ""}`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Failed to load Stripe logs")
  return res.json()
}

export async function devReplayStripe(id: string): Promise<{ ok: true }> {
  const res = await fetch(`${LOGS}/integrations/stripe/${id}/replay`, {
    ...fetchOptions,
    method: "POST",
  })
  if (!res.ok) await throwApiError(res, "Replay failed")
  return res.json()
}

export async function devDiscordApiLogs(hours = 24): Promise<DevDiscordApiRow[]> {
  const res = await fetch(`${LOGS}/integrations/discord?hours=${hours}`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Failed to load Discord logs")
  return res.json()
}

export async function devRetentionStats(): Promise<DevRetentionStats> {
  const res = await fetch(`${LOGS}/retention`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load retention stats")
  return res.json()
}

export async function devRunRetention(): Promise<{ deleted: Record<string, number> }> {
  const res = await fetch(`${LOGS}/retention/run`, { ...fetchOptions, method: "POST" })
  if (!res.ok) await throwApiError(res, "Cleanup failed")
  return res.json()
}

// ─── Admin: template access pickers ─────────────────────────────────────────

export type AdminAccessUser = {
  userId: string
  tag: string | null
  avatarUrl: string | null
  /** granted | buyer | server owner | discord — drives ordering and the hint. */
  source: string
}

export type AdminAccessGrant = {
  userId: string
  userTag: string | null
  templateId: string
  templateName: string
  grantedAt: string
  installedGuildId: string | null
}

export async function adminAccessUsers(q = ""): Promise<AdminAccessUser[]> {
  const res = await fetch(`${API_BASE}/admin/template-access/users?q=${encodeURIComponent(q)}`, {
    ...fetchOptions,
    method: "GET",
  })
  if (!res.ok) await throwApiError(res, "Failed to load users")
  return res.json()
}

export async function adminAccessGrants(): Promise<AdminAccessGrant[]> {
  const res = await fetch(`${API_BASE}/admin/template-access`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load grants")
  return res.json()
}

// ─── Twitch health (ТЗ №2) ─────────────────────────────────────────────────

export type TwitchRemoteSub = {
  id: string
  type: string
  status: string
  condition: Record<string, string>
  transport: { method: string; callback?: string }
}

export type TwitchDiagnostics = {
  env: { twitchConfigured: boolean; webhookConfigured: boolean; callbackUrl: string | null }
  guild: { id?: string; name?: string; botPresent?: boolean; error?: string }
  remoteSubsTotal: number
  remoteError: string | null
  subscriptions: {
    id: string
    platformUsername: string
    platformUserId: string
    enabled: boolean
    isLive: boolean
    lastNotifiedAt: string | null
    discordChannelId: string
    discordChannelOk: boolean
    discordChannelIssue: string | null
    dbPlatformSubs: { eventType: string; platformSubscriptionId: string | null }[]
    remoteTwitchSubs: TwitchRemoteSub[]
  }[]
}

export async function getTwitchDiagnostics(guildId: string): Promise<TwitchDiagnostics> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/twitch/diagnostics`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Failed to load diagnostics")
  return res.json()
}

export async function testTwitchNotification(guildId: string, subId: string): Promise<{ ok: true; live: boolean }> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/twitch/${subId}/test`, { ...fetchOptions, method: "POST" })
  if (!res.ok) await throwApiError(res, "Test failed")
  return res.json()
}

export async function resubscribeTwitch(guildId: string, subId: string): Promise<{ ok: true }> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/twitch/${subId}/resubscribe`, { ...fetchOptions, method: "POST" })
  if (!res.ok) await throwApiError(res, "Resubscribe failed")
  return res.json()
}

/** Landing social proof — unauthenticated, cached server-side for 5 minutes. */
export async function getPublicStats(): Promise<{ guilds: number; reach: number; uniqueUsers: number }> {
  const res = await fetch(`${API_BASE}/public/stats`, { method: "GET" })
  if (!res.ok) throw new Error("stats unavailable")
  return res.json()
}

// ─── Server goal + welcome ticket ────────────────────────

export type ServerGoal = {
  enabled: boolean
  type: "members" | "boosts"
  target: number
  title: string | null
  autoStep: number
  jubileeStep: number
  welcomeCardStyle: "auto" | "ticket" | "classic"
  animated: boolean
}

export type ServerGoalResponse = {
  goal: ServerGoal
  current: { members: number; boosts: number; name: string }
}

export type TicketState = "normal" | "last_step" | "gold" | "lucky" | "back" | "bye"

export async function getServerGoal(guildId: string): Promise<ServerGoalResponse> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/goal`, fetchOptions)
  if (!res.ok) await throwApiError(res, "Failed to load server goal")
  return res.json()
}

export async function saveServerGoal(guildId: string, goal: ServerGoal): Promise<ServerGoalResponse> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/goal`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify(goal),
  })
  if (!res.ok) await throwApiError(res, "Failed to save server goal")
  return res.json()
}

/** PNG of the welcome ticket in the given state, drawn from unsaved form values. */
export async function fetchTicketPreview(
  guildId: string,
  goal: ServerGoal,
  state: TicketState,
): Promise<Blob> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/goal/preview`, {
    ...fetchOptions,
    method: "PUT",
    body: JSON.stringify({ ...goal, state }),
  })
  if (!res.ok) await throwApiError(res, "Failed to render ticket preview")
  return res.blob()
}

// ─── Server goals (Premium) ──────────────────────────────

export type GoalType = "members" | "boosts" | "messages" | "voice" | "xp" | "manual" | "tiktok"

export type GoalRow = {
  id: string
  type: GoalType
  name: string
  target: number
  value: number
  pct: number
  countFrom: "now" | "zero"
  deadlineAt: string | null
  rewardMultiplier: number
  rewardDays: number
  rewardText: string
  closerRoleId: string | null
  channelId: string | null
  announceMilestones: boolean
  announceReached: boolean
  boardEnabled: boolean
  onTicket: boolean
  afterReach: "repeat" | "finish"
  manualValue: number
  rewardNote?: string | null
  topRoleId?: string | null
  topCount?: number
  xpGift?: number
  status: "active" | "reached"
  createdAt: string
  reachedAt: string | null
  closedByName: string | null
}

export type GoalForm = {
  type: GoalType
  name: string
  target: number
  countFrom: "now" | "zero"
  deadlineDays: number
  rewardMultiplier: number
  rewardDays: number
  closerRoleId: string | null
  channelId: string | null
  announceMilestones: boolean
  announceReached: boolean
  boardEnabled: boolean
  onTicket: boolean
  afterReach: "repeat" | "finish"
  manualValue: number
  /** Own reward in words, shown on the cards. */
  rewardNote: string | null
  /** Activity goals: role for the top contributors. */
  topRoleId: string | null
  topCount: number
  /** Quiet XP gift to everyone active while the goal ran. */
  xpGift: number
}

export type GoalsResponse = {
  id?: string
  premium: boolean
  limit: number
  current: { members: number; boosts: number; messages: number; voice: number; xp: number; tiktok?: number }
  goals: GoalRow[]
  history: GoalRow[]
  xpBoost: { multiplier: number; until: string } | null
}

async function goalsCall(guildId: string, path: string, method: string, body?: unknown): Promise<Response> {
  return fetch(`${API_BASE}/guilds/${guildId}/goals${path}`, {
    ...fetchOptions,
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

export async function getGoals(guildId: string): Promise<GoalsResponse> {
  const res = await goalsCall(guildId, "", "GET")
  if (!res.ok) await throwApiError(res, "Failed to load goals")
  return res.json()
}

export async function createGoal(guildId: string, form: GoalForm): Promise<GoalsResponse> {
  const res = await goalsCall(guildId, "", "POST", form)
  if (!res.ok) await throwApiError(res, "Failed to create the goal")
  return res.json()
}

export async function updateGoal(guildId: string, id: string, form: Partial<GoalForm>): Promise<GoalsResponse> {
  const res = await goalsCall(guildId, `/${id}`, "PUT", form)
  if (!res.ok) await throwApiError(res, "Failed to save the goal")
  return res.json()
}

export async function deleteGoal(guildId: string, id: string): Promise<GoalsResponse> {
  const res = await goalsCall(guildId, `/${id}`, "DELETE")
  if (!res.ok) await throwApiError(res, "Failed to delete the goal")
  return res.json()
}

export async function sendGoalTest(guildId: string, id: string): Promise<void> {
  const res = await goalsCall(guildId, `/${id}/test`, "POST")
  if (!res.ok) await throwApiError(res, "Failed to send the test card")
}

export async function fetchGoalPreview(guildId: string, form: GoalForm): Promise<Blob> {
  const res = await goalsCall(guildId, "/preview", "PUT", form)
  if (!res.ok) await throwApiError(res, "Failed to render the preview")
  return res.blob()
}

// ─── Custom (made-to-order) servers ──────────────────────

export type CustomOrderStatus =
  | "awaiting_brief"
  | "new"
  | "in_progress"
  | "review"
  | "changes"
  | "ready"
  | "installed"
  | "cancelled"

export type CustomOrderBrief = {
  kind: "new" | "existing"
  serverName: string
  existingGuildId: string | null
  existingGuildName: string | null
  audience: string
  theme: string
  description: string
  features: string[]
  references: string
  graphics: "ours" | "mine" | "mixed"
  files: string[]
  language: string
  contact: string
}

export type CustomOrderView = {
  id: string
  status: CustomOrderStatus
  brief: CustomOrderBrief | null
  amount: number
  currency: string
  revisionsUsed: number
  revisionsLeft: number
  messageToClient: string | null
  clientNote: string | null
  purchaseId: string | null
  guildId: string | null
  premiumGranted: boolean
  premiumDays: number
  contact?: { username: string | null; invite: string }
  createdAt: string
  updatedAt: string
}

export type AdminCustomOrder = CustomOrderView & {
  userId: string
  userName: string | null
  templateId: string | null
  templateName: string | null
  adminNote: string | null
  premiumNote: string | null
  briefAt: string | null
  contactDmOk: boolean | null
}

export type CustomOrderOffer = { amount: number; currency: string; premiumDays: number; revisions: number }

const CO = `${API_BASE}/custom-orders`

async function coJson<T>(res: Response, fallback: string): Promise<T> {
  if (!res.ok) await throwApiError(res, fallback)
  return res.json() as Promise<T>
}

export async function getCustomOrderOffer(): Promise<CustomOrderOffer> {
  return coJson(await fetch(`${CO}/offer`, { ...fetchOptions, method: "GET" }), "Failed to load the offer")
}

export async function startCustomOrderCheckout(): Promise<{ url: string }> {
  return coJson(await fetch(`${CO}/checkout`, { ...fetchOptions, method: "POST" }), "Failed to start checkout")
}

export async function getMyCustomOrders(): Promise<CustomOrderView[]> {
  return coJson(await fetch(CO, { ...fetchOptions, method: "GET" }), "Failed to load orders")
}

export async function getMyCustomOrder(id: string): Promise<CustomOrderView> {
  return coJson(await fetch(`${CO}/${id}`, { ...fetchOptions, method: "GET" }), "Failed to load the order")
}

export async function getCustomOrderServers(): Promise<{ id: string; name: string; iconUrl: string | null }[]> {
  return coJson(await fetch(`${CO}/my-servers`, { ...fetchOptions, method: "GET" }), "Failed to load servers")
}

export async function submitCustomOrderBrief(id: string, brief: Partial<CustomOrderBrief>): Promise<CustomOrderView> {
  return coJson(
    await fetch(`${CO}/${id}/brief`, { ...fetchOptions, method: "PUT", body: JSON.stringify(brief) }),
    "Failed to save the brief",
  )
}

export async function approveCustomOrder(id: string): Promise<CustomOrderView> {
  return coJson(await fetch(`${CO}/${id}/approve`, { ...fetchOptions, method: "POST" }), "Failed to approve")
}

export async function requestCustomOrderChanges(id: string, note: string): Promise<CustomOrderView> {
  return coJson(
    await fetch(`${CO}/${id}/changes`, { ...fetchOptions, method: "POST", body: JSON.stringify({ note }) }),
    "Failed to send the changes",
  )
}

export async function adminCustomOrders(): Promise<AdminCustomOrder[]> {
  return coJson(await fetch(`${API_BASE}/admin/custom-orders`, { ...fetchOptions, method: "GET" }), "Failed to load orders")
}

export async function adminUpdateCustomOrder(
  id: string,
  body: { status?: CustomOrderStatus; adminNote?: string | null; messageToClient?: string | null; templateId?: string | null },
): Promise<AdminCustomOrder> {
  return coJson(
    await fetch(`${API_BASE}/admin/custom-orders/${id}`, { ...fetchOptions, method: "PATCH", body: JSON.stringify(body) }),
    "Failed to save the order",
  )
}

export async function adminDeliverCustomOrder(id: string, guildId: string): Promise<AdminCustomOrder> {
  return coJson(
    await fetch(`${API_BASE}/admin/custom-orders/${id}/deliver`, {
      ...fetchOptions,
      method: "POST",
      body: JSON.stringify({ guildId }),
    }),
    "Failed to close the order",
  )
}

export async function adminCustomOrderReady(id: string): Promise<AdminCustomOrder> {
  return coJson(
    await fetch(`${API_BASE}/admin/custom-orders/${id}/ready`, { ...fetchOptions, method: "POST" }),
    "Failed to mark the order ready",
  )
}

// ─── Moderation ──────────────────────────────────────────

export type ModAction = "warn" | "timeout" | "untimeout" | "kick" | "ban" | "softban" | "unban" | "note"
export type ModSeverity = "light" | "medium" | "heavy"
export type AutomodRuleKey = "words" | "links" | "invites" | "spam" | "dupes" | "mentions" | "caps" | "emoji" | "zalgo" | "newacc"
export type AutomodAction = "delete" | "delete_warn" | "timeout_10m" | "timeout_1h" | "kick"
export type AutomodRule = { on: boolean; action: AutomodAction; severity: ModSeverity; opts: Record<string, unknown> }
export type LadderStep = { points: number; action: "timeout" | "kick" | "ban"; minutes: number }

export type ModSettingsWire = {
  guildId: string
  enabled: boolean
  logChannelId: string | null
  modRoleIds: string[]
  adminRoleIds: string[]
  dmEnabled: boolean
  dmTemplate: string | null
  reasons: string[]
  weightLight: number
  weightMedium: number
  weightHeavy: number
  decayDays: number
  ladder: LadderStep[]
  automod: Partial<Record<AutomodRuleKey, AutomodRule>>
  exemptRoleIds: string[]
  exemptChannelIds: string[]
  reportsEnabled: boolean
  reportsChannelId: string | null
  reportsPingRoleId: string | null
  appealsEnabled: boolean
  appealsChannelId: string | null
  appealDelayHours: number
}

export type ModCaseRow = {
  id: string
  number: number
  userId: string
  userTag: string
  modId: string | null
  modTag: string
  action: ModAction
  reason: string
  minutes: number | null
  points: number
  evidence: string | null
  source: string
  expiresAt: string | null
  resolved: boolean
  createdAt: string
}

export type ModOverview = {
  week: number
  prevWeek: number
  automod: number
  topRule: AutomodRuleKey | null
  team: { mod: string; auto: boolean; n: number }[]
  recent: ModCaseRow[]
  openReports: number
  openAppeals: number
}

export type ModDossier = {
  userId: string
  tag: string | null
  avatar: string | null
  createdAt: string | null
  joinedAt: string | null
  onServer: boolean
  points: number
  risk: "low" | "medium" | "high"
  next: LadderStep | null
  ladder: LadderStep[]
  cases: ModCaseRow[]
}

export type ModReportRow = {
  id: string
  reporterTag: string
  targetId: string
  targetTag: string
  channelId: string
  content: string
  status: "open" | "actioned" | "dismissed"
  handledBy: string | null
  createdAt: string
}

export type ModAppealRow = {
  id: string
  userId: string
  userTag: string
  caseNumber: number | null
  text: string
  status: "open" | "accepted" | "denied"
  handledBy: string | null
  createdAt: string
}

async function modCall<T>(guildId: string, path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/moderation${path}`, {
    ...fetchOptions,
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (!res.ok) await throwApiError(res, "Moderation request failed")
  return res.json()
}

export const getModSettings = (g: string) => modCall<{ settings: ModSettingsWire; presets: Record<"en" | "uk" | "ru", string[]> }>(g, "/settings")
export const saveModSettings = (g: string, patch: Partial<ModSettingsWire>) => modCall<ModSettingsWire>(g, "/settings", "PUT", patch)
export const getModOverview = (g: string) => modCall<ModOverview>(g, "/overview")
export function getModCases(g: string, q: { q?: string; action?: string; source?: string; page?: number }) {
  const p = new URLSearchParams()
  if (q.q) p.set("q", q.q)
  if (q.action) p.set("action", q.action)
  if (q.source) p.set("source", q.source)
  if (q.page) p.set("page", String(q.page))
  return modCall<{ rows: ModCaseRow[]; total: number; page: number; pages: number }>(g, `/cases?${p}`)
}
export const editModCase = (g: string, n: number, reason: string) => modCall<ModCaseRow>(g, `/cases/${n}`, "PATCH", { reason })
export const undoModCase = (g: string, n: number) => modCall<ModCaseRow>(g, `/cases/${n}/undo`, "POST")
export const deleteModCase = (g: string, n: number) => modCall<{ ok: true }>(g, `/cases/${n}`, "DELETE")
export const getModDossier = (g: string, userId: string) => modCall<ModDossier>(g, `/dossier/${userId}`)
export const getModReports = (g: string) => modCall<ModReportRow[]>(g, "/reports")
export const getModAppeals = (g: string) => modCall<ModAppealRow[]>(g, "/appeals")

// ─── Tickets ─────────────────────────────────────────────

export type TicketSettingsWire = {
  guildId: string
  enabled: boolean
  logChannelId: string | null
  panelChannelId: string | null
  panelMessageId: string | null
  panelTitle: string
  panelText: string
  panelColor: string
  panelStyle: "buttons" | "menu"
  maxOpen: number
  cooldownMin: number
  blockedRoleId: string | null
  autoClose: boolean
  warnHours: number
  closeHours: number
  nudge: boolean
  nudgeMin: number
  nudgeRoleId: string | null
  hoursOn: boolean
  hoursFrom: string
  hoursTo: string
  hoursTz: string
  priorityRoleIds: string[]
  snippets: { name: string; text: string }[]
  dmTranscript: boolean
  rating: boolean
  claimLock: boolean
  memberCard: boolean
  deleteAfterHours: number
}

export type TicketCategoryWire = {
  id?: string
  emoji: string
  name: string
  description: string
  staffRoleIds: string[]
  mode: "channel" | "thread"
  parentId: string | null
  threadChannelId: string | null
  naming: string
  welcome: string
  questions: string[]
  isApplication: boolean
  approveRoleId: string | null
}

export type TicketRow = {
  id: string
  number: number
  categoryId: string | null
  categoryName: string
  categoryEmoji: string
  userId: string
  userTag: string
  channelId: string | null
  mode: "channel" | "thread"
  status: "open" | "claimed" | "review" | "closed"
  priority: boolean
  claimedTag: string | null
  answers: { q: string; a: string }[]
  firstResponseAt: string | null
  closedAt: string | null
  closedBy: string | null
  closeReason: string | null
  rating: number | null
  transcriptToken: string | null
  createdAt: string
}

export type TicketOverview = {
  open: TicketRow[]
  waitingLong: number
  firstResponseSec: number | null
  closed7: number
  closedPrev: number
  rating: number | null
  ratings: number
  team: { tag: string; n: number; frtSec: number | null; rating: number | null }[]
}

export type TranscriptMessage = {
  authorName: string
  authorAvatar: string | null
  isBot: boolean
  isStaff: boolean
  content: string
  embeds: { title?: string; description?: string; fields?: { name: string; value: string }[] }[]
  attachments: { name: string; url: string; contentType?: string | null }[]
  createdAt: string
}

export type PublicTranscript = {
  server: { name: string; icon: string | null }
  ticket: {
    number: number
    category: string
    userTag: string
    claimedTag: string | null
    createdAt: string
    closedAt: string | null
    closedBy: string | null
    closeReason: string | null
    rating: number | null
    answers: { q: string; a: string }[]
  }
  messages: TranscriptMessage[]
}

async function tkCall<T>(guildId: string, path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/tickets${path}`, {
    ...fetchOptions,
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (!res.ok) await throwApiError(res, "Tickets request failed")
  return res.json()
}

export const getTicketSettings = (g: string) => tkCall<{ settings: TicketSettingsWire; categories: TicketCategoryWire[]; presets: string[]; premium?: boolean; limits?: { topics: number; questions: number } }>(g, "/settings")
export const saveTicketSettings = (g: string, patch: Partial<TicketSettingsWire>) => tkCall<TicketSettingsWire>(g, "/settings", "PUT", patch)
export const saveTicketCategories = (g: string, categories: TicketCategoryWire[]) => tkCall<TicketCategoryWire[]>(g, "/categories", "PUT", { categories })
export const applyTicketPreset = (g: string, key: string) => tkCall<TicketCategoryWire[]>(g, `/presets/${key}`, "POST")
export const publishTicketPanel = (g: string, channelId: string) => tkCall<TicketSettingsWire>(g, "/panel", "POST", { channelId })
export const getTicketOverview = (g: string) => tkCall<TicketOverview>(g, "/overview")
export function getTicketList(g: string, q: { status?: string; category?: string; q?: string; page?: number }) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== "") p.set(k, String(v))
  return tkCall<{ rows: TicketRow[]; total: number; page: number; pages: number }>(g, `/list?${p}`)
}
export const getTicketTranscript = (g: string, id: string) => tkCall<{ ticket: TicketRow; messages: TranscriptMessage[] }>(g, `/list/${id}/transcript`)

export async function getPublicTranscript(token: string): Promise<PublicTranscript> {
  const res = await fetch(`${API_BASE}/tickets/transcript/${encodeURIComponent(token)}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Transcript not available")
  return res.json()
}

// ─── Giveaways ───────────────────────────────────────────

export type GiveawayReqWire = { roleId: string | null; level: number; msgs7: number; watchMin: number; accountDays: number; joinedBefore: boolean; clean: boolean; linked: boolean }

export type GiveawayDraftWire = {
  prize: string
  description: string
  imageUrl: string | null
  color: string
  winnerCount: number
  durationMin: number
  channelId: string | null
  pingRoleId: string | null
  req: GiveawayReqWire
  bonus: { roleId: string; entries: number }[]
  levelBonus: boolean
  claim: boolean
  claimHours: number
  /** Write-only: the server never sends saved codes back (only how many there are). */
  codes: string[]
  endWithStream: boolean
}

export type GiveawaySettingsWire = {
  guildId: string
  enabled: boolean
  logChannelId: string | null
  managerRoleIds: string[]
  blacklistRoleId: string | null
  dmEnabled: boolean
  dmTemplate: string | null
  winnerCard: boolean
  defaultColor: string
}

export type GiveawayWinnerWire = { userId: string; tag: string; avatar: string | null; claimed: boolean; deadline: string | null; hasCode: boolean; replaced: boolean }

export type GiveawayRow = Omit<GiveawayDraftWire, "codes"> & {
  id: string
  number: number
  status: "scheduled" | "live" | "ended" | "cancelled"
  startMode: "now" | "schedule" | "stream" | "goal"
  startsAt: string | null
  endsAt: string | null
  endedAt: string | null
  hostTag: string
  messageId: string | null
  streamSubId: string | null
  templateId: string | null
  winners: GiveawayWinnerWire[]
  drawProof: { entrants: number; tickets: number; listHash: string; at: string } | null
  codesTotal: number
  codesLeft: number
  entrants?: number
}

export type GiveawayOverview = {
  running: GiveawayRow[]
  recent: GiveawayRow[]
  stats: { live: number; scheduled: number; entrantsNow: number; last30: number; fromStreams: number; winners: number; claimedPct: number | null }
}

export type GiveawayTemplateWire = {
  id: string
  name: string
  draft: GiveawayDraftWire & { codesTotal?: number }
  trigger: "manual" | "weekly" | "stream" | "goal"
  weekday: number
  time: string
  tz: string
  goalName: string | null
  active: boolean
  lastRunAt: string | null
}

async function gwCall<T>(guildId: string, path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/giveaways${path}`, {
    ...fetchOptions,
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (!res.ok) await throwApiError(res, "Giveaways request failed")
  return res.json()
}

export const getGiveawaySettings = (g: string) => gwCall<{ settings: GiveawaySettingsWire; goals: string[] }>(g, "/settings")
export const saveGiveawaySettings = (g: string, patch: Partial<GiveawaySettingsWire>) => gwCall<GiveawaySettingsWire>(g, "/settings", "PUT", patch)
export const getGiveawayOverview = (g: string) => gwCall<GiveawayOverview>(g, "/overview")
export function getGiveawayList(g: string, q: { q?: string; page?: number }) {
  const p = new URLSearchParams()
  if (q.q) p.set("q", q.q)
  if (q.page) p.set("page", String(q.page))
  return gwCall<{ rows: GiveawayRow[]; total: number; page: number; pages: number }>(g, `/list?${p}`)
}
export const createGiveaway = (g: string, draft: GiveawayDraftWire, mode: "now" | "schedule", startsAt?: string) => gwCall<GiveawayRow>(g, "", "POST", { draft, mode, startsAt })
export const editGiveaway = (g: string, id: string, patch: { prize?: string; description?: string; winnerCount?: number; endsAt?: string; startsAt?: string }) => gwCall<GiveawayRow>(g, `/${id}`, "PATCH", patch)
export const endGiveaway = (g: string, id: string) => gwCall<GiveawayRow>(g, `/${id}/end`, "POST")
export const rerollGiveaway = (g: string, id: string, userId?: string) => gwCall<GiveawayRow>(g, `/${id}/reroll`, "POST", { userId })
export const cancelGiveaway = (g: string, id: string) => gwCall<GiveawayRow>(g, `/${id}/cancel`, "POST")
export const getGiveawayEntries = (g: string, id: string) => gwCall<{ total: number; rows: { userId: string; userTag: string; tickets: number; at: string }[] }>(g, `/${id}/entries`)
export const getGiveawayTemplates = (g: string) => gwCall<GiveawayTemplateWire[]>(g, "/templates/all")
export const saveGiveawayTemplate = (g: string, id: string | null, t: Omit<GiveawayTemplateWire, "id" | "lastRunAt">) => gwCall<GiveawayTemplateWire>(g, `/templates/${id ?? "new"}`, "PUT", t)
export const deleteGiveawayTemplate = (g: string, id: string) => gwCall<{ ok: true }>(g, `/templates/${id}`, "DELETE")
export const runGiveawayTemplate = (g: string, id: string) => gwCall<GiveawayRow>(g, `/templates/${id}/run`, "POST")

// ─── Custom commands ─────────────────────────────────────

export type CcResponseWire = { type: "text" | "embed"; text: string; title: string; color: string; imageUrl: string | null }
export type CcCommandWire = {
  id?: string
  name: string
  aliases: string[]
  description: string
  enabled: boolean
  slash: boolean
  prefix: boolean
  responses: CcResponseWire[]
  buttons: { label: string; url: string }[]
  where: "channel" | "reply" | "dm" | "only"
  action: { roleId: string | null; roleMode: "give" | "remove" | "toggle"; deleteTrigger: boolean; react: string }
  cond: { roleIds: string[]; blockRoleIds: string[]; channelIds: string[]; level: number; live: "any" | "live" | "off"; otherText: string }
  cooldownUser: number
  cooldownServer: number
  counter?: number
  uses?: number
  uses30?: number
  lastUsedAt?: string | null
  discordCommandId?: string | null
}
export type CcAutoresponseWire = {
  id?: string
  trigger: string
  mode: "contains" | "word" | "exact" | "starts"
  response: string
  react: string
  channelIds: string[]
  cooldown: number
  ignoreStaff: boolean
  enabled: boolean
  uses?: number
}
export type CcSettingsWire = { guildId: string; enabled: boolean; prefix: string; helpList: boolean; errors: "explain" | "silent"; logChannelId: string | null }
export type CcSync = { ok: boolean; error?: string }
export type CcAll = {
  settings: CcSettingsWire
  commands: CcCommandWire[]
  autoresponses: CcAutoresponseWire[]
  stats: { uses30: number; prev30: number }
  presets: Record<string, string[]>
  reserved: string[]
  lockedRoleIds: string[]
  limits: { commands: number; slash: number; autoresponses: number }
}

async function ccCall<T>(guildId: string, path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/custom-commands${path}`, {
    ...fetchOptions,
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  if (!res.ok) await throwApiError(res, "Custom commands request failed")
  return res.json()
}

export const getCustomCommands = (g: string) => ccCall<CcAll>(g, "")
export const saveCcSettings = (g: string, patch: Partial<CcSettingsWire>) => ccCall<{ settings: CcSettingsWire; sync: CcSync }>(g, "/settings", "PUT", patch)
export const saveCustomCommand = (g: string, id: string | null, c: CcCommandWire) => ccCall<{ command: CcCommandWire; sync: CcSync }>(g, `/commands/${id ?? "new"}`, "PUT", c)
export const deleteCustomCommand = (g: string, id: string) => ccCall<{ ok: true }>(g, `/commands/${id}`, "DELETE")
export const addCcPreset = (g: string, key: string) => ccCall<{ added: string[]; skipped: string[]; sync: CcSync }>(g, `/presets/${key}`, "POST")
export const saveAutoresponse = (g: string, id: string | null, a: CcAutoresponseWire) => ccCall<CcAutoresponseWire>(g, `/autoresponses/${id ?? "new"}`, "PUT", a)
export const deleteAutoresponse = (g: string, id: string) => ccCall<{ ok: true }>(g, `/autoresponses/${id}`, "DELETE")
export const syncCustomCommands = (g: string) => ccCall<CcSync>(g, "/sync", "POST")

// ─── TikTok ──────────────────────────────

export type TikTokSettingsWire = {
  enabled: boolean
  channelId: string | null
  ping: "none" | "here" | "everyone" | "role"
  pingRoleId: string | null
  template: string
  look: "card" | "text"
  pulse: boolean
  milestones: boolean
  recap: boolean
  counterEnabled: boolean
  counterFormat: string
  liveUsername: string
  liveChannelId: string | null
  liveTemplate: string
  liveHours: number
}
export type TikTokAccountRow = {
  id: string
  username: string
  displayName: string
  avatarUrl: string | null
  followers: number
  likes: number
  videoCount: number
  status: "active" | "revoked"
  /** Above the free plan's limit: kept, but does not post until Premium. */
  paused: boolean
  byInvite: boolean
  checkedAt: string | null
}
export type TikTokState = {
  configured: boolean
  premium: boolean
  limit: number
  lastError: string | null
  settings: TikTokSettingsWire
  accounts: TikTokAccountRow[]
  lives: { id: string; username: string; startedAt: string; endsAt: string }[]
  posts: { id: string; title: string; url: string; views: number; publishedAt: string; history: [number, number][] }[]
}
export type TikTokPreviewKind = "video" | "views" | "followers" | "recap" | "live"

async function ttCall<R>(guildId: string, path = "", method = "GET", body?: unknown): Promise<R> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/tiktok${path}`, { ...fetchOptions, method, body: body === undefined ? undefined : JSON.stringify(body) })
  if (!res.ok) await throwApiError(res, "TikTok request failed")
  return res.json()
}
export const getTikTok = (g: string) => ttCall<TikTokState>(g)
export const saveTikTok = (g: string, patch: Partial<TikTokSettingsWire>) => ttCall<TikTokState>(g, "", "PUT", patch)
export const disconnectTikTok = (g: string, id: string) => ttCall<TikTokState>(g, `/accounts/${id}`, "DELETE")
export const inviteTikTok = (g: string) => ttCall<{ url: string; expiresAt: string }>(g, "/invite", "POST")
export const testTikTok = (g: string) => ttCall<{ ok: boolean }>(g, "/test", "POST")
export const startTikTokLive = (g: string, title: string) => ttCall<TikTokState>(g, "/live", "POST", { title })
export const endTikTokLive = (g: string, id: string) => ttCall<TikTokState>(g, `/live/${id}`, "DELETE")
export const tiktokConnectUrl = (g: string) => `${API_BASE}/guilds/${g}/tiktok/connect`
export async function tiktokPreview(g: string, kind: TikTokPreviewKind): Promise<{ blob: Blob; sample: boolean }> {
  const res = await fetch(`${API_BASE}/guilds/${g}/tiktok/preview/${kind}`, { credentials: "include" })
  if (!res.ok) await throwApiError(res, "Preview failed")
  return { blob: await res.blob(), sample: res.headers.get("X-Sample") === "1" }
}
export async function getTikTokInvite(token: string): Promise<{ server: string; icon: string | null }> {
  const res = await fetch(`${API_BASE}/tiktok/invites/${encodeURIComponent(token)}`, { ...fetchOptions, method: "GET" })
  if (!res.ok) await throwApiError(res, "Invite not found")
  return res.json()
}
export const tiktokInviteStartUrl = (token: string) => `${API_BASE}/tiktok/invites/${encodeURIComponent(token)}/start`

// ─── YouTube ──────────────────────────────

export type YouTubeSettingsWire = {
  enabled: boolean
  channelId: string | null
  liveChannelId: string | null
  ping: "none" | "here" | "everyone" | "role"
  pingRoleId: string | null
  videos: boolean
  shorts: boolean
  streams: boolean
  premieres: boolean
  upcoming: boolean
  videoTemplate: string
  liveTemplate: string
  look: "card" | "text"
  pulse: boolean
  milestones: boolean
  events: boolean
  counterEnabled: boolean
  counterFormat: string
}
export type YouTubeChannelRow = {
  id: string
  channelId: string
  title: string
  handle: string
  avatarUrl: string | null
  /** null = the creator hides it */
  subscribers: number | null
  /** Own Discord channel for this creator; null = the common one. */
  discordChannelId: string | null
  paused: boolean
}
export type YouTubeState = {
  configured: boolean
  premium: boolean
  limit: number
  lastError: string | null
  settings: YouTubeSettingsWire
  channels: YouTubeChannelRow[]
  posts: { id: string; title: string; url: string; kind: "video" | "short" | "stream" | "premiere"; state: "upcoming" | "live" | "done"; views: number; viewers: number; startsAt: string | null; publishedAt: string }[]
}
export type YouTubePreviewKind = "video" | "short" | "upcoming" | "live" | "ended" | "views" | "subscribers"

async function ytCall<R>(guildId: string, path = "", method = "GET", body?: unknown): Promise<R> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/youtube${path}`, { ...fetchOptions, method, body: body === undefined ? undefined : JSON.stringify(body) })
  if (!res.ok) await throwApiError(res, "YouTube request failed")
  return res.json()
}
export const getYouTube = (g: string) => ytCall<YouTubeState>(g)
export const saveYouTube = (g: string, patch: Partial<YouTubeSettingsWire>) => ytCall<YouTubeState>(g, "", "PUT", patch)
export const addYouTubeChannel = (g: string, channel: string) => ytCall<YouTubeState>(g, "/channels", "POST", { channel })
export const moveYouTubeChannel = (g: string, id: string, discordChannelId: string | null) => ytCall<YouTubeState>(g, `/channels/${id}`, "PUT", { discordChannelId })
export const removeYouTubeChannel = (g: string, id: string) => ytCall<YouTubeState>(g, `/channels/${id}`, "DELETE")
export const testYouTube = (g: string) => ytCall<{ ok: boolean }>(g, "/test", "POST")
export async function youtubePreview(g: string, kind: YouTubePreviewKind): Promise<{ blob: Blob; sample: boolean }> {
  const res = await fetch(`${API_BASE}/guilds/${g}/youtube/preview/${kind}`, { credentials: "include" })
  if (!res.ok) await throwApiError(res, "Preview failed")
  return { blob: await res.blob(), sample: res.headers.get("X-Sample") === "1" }
}

// ─── Kick ─────────────────────────────────

export type KickSettingsWire = {
  enabled: boolean
  channelId: string | null
  ping: "none" | "here" | "everyone" | "role"
  pingRoleId: string | null
  template: string
  look: "card" | "text"
  pulse: boolean
  story: boolean
  bell: boolean
  counterEnabled: boolean
  counterFormat: string
}
export type KickChannelRow = {
  id: string
  slug: string
  name: string
  avatarUrl: string | null
  subscribers: number | null
  /** Own Discord channel for this streamer; null = the common one. */
  discordChannelId: string | null
  /** Premium: announce only while one of these games is on. */
  games: string[]
  paused: boolean
  live: { title: string; category: string; viewers: number; startedAt: string } | null
}
export type KickState = {
  configured: boolean
  premium: boolean
  limit: number
  lastError: string | null
  settings: KickSettingsWire
  channels: KickChannelRow[]
}
export type KickPreviewKind = "live" | "ended"

async function kickCall<R>(guildId: string, path = "", method = "GET", body?: unknown): Promise<R> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/kick${path}`, { ...fetchOptions, method, body: body === undefined ? undefined : JSON.stringify(body) })
  if (!res.ok) await throwApiError(res, "Kick request failed")
  return res.json()
}
export const getKick = (g: string) => kickCall<KickState>(g)
export const saveKick = (g: string, patch: Partial<KickSettingsWire>) => kickCall<KickState>(g, "", "PUT", patch)
export const addKickChannel = (g: string, channel: string) => kickCall<KickState>(g, "/channels", "POST", { channel })
export const editKickChannel = (g: string, id: string, patch: { discordChannelId?: string | null; games?: string[] }) => kickCall<KickState>(g, `/channels/${id}`, "PUT", patch)
export const removeKickChannel = (g: string, id: string) => kickCall<KickState>(g, `/channels/${id}`, "DELETE")
export const testKick = (g: string) => kickCall<{ ok: boolean }>(g, "/test", "POST")
export async function kickPreview(g: string, kind: KickPreviewKind): Promise<{ blob: Blob; sample: boolean }> {
  const res = await fetch(`${API_BASE}/guilds/${g}/kick/preview/${kind}`, { credentials: "include" })
  if (!res.ok) await throwApiError(res, "Preview failed")
  return { blob: await res.blob(), sample: res.headers.get("X-Sample") === "1" }
}

// ─── Polls ─────────────────────────────────

export type PollDraft = {
  question: string
  options: string[]
  durationMin: number
  channelId: string | null
  pingRoleId: string | null
  anonymous: boolean
  multiple: boolean
  secret: boolean
}
export type PollRow = {
  id: string
  number: number
  question: string
  options: string[]
  channelId: string
  messageId: string | null
  status: "live" | "ended"
  anonymous: boolean
  multiple: boolean
  endsAt: string
  endedAt: string | null
  votes: number[]
  voters: number
}
export type PollSettingsWire = {
  managerRoleIds: string[]
  weights: { roleId: string; weight: number }[]
  streamEnabled: boolean
  streamDraft: PollDraft | null
}
export type PollsState = { premium: boolean; limit: number; settings: PollSettingsWire; polls: PollRow[] }

async function pollCall<R>(guildId: string, path = "", method = "GET", body?: unknown): Promise<R> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/polls${path}`, { ...fetchOptions, method, body: body === undefined ? undefined : JSON.stringify(body) })
  if (!res.ok) await throwApiError(res, "Poll request failed")
  return res.json()
}
export const getPolls = (g: string) => pollCall<PollsState>(g)
export const startPoll = (g: string, d: PollDraft) => pollCall<PollsState>(g, "", "POST", d)
export const endPoll = (g: string, id: string) => pollCall<PollsState>(g, `/${id}/end`, "POST")
export const deletePoll = (g: string, id: string) => pollCall<PollsState>(g, `/${id}`, "DELETE")
export const savePollSettings = (g: string, patch: Partial<PollSettingsWire>) => pollCall<PollsState>(g, "/settings", "PUT", patch)
export async function pollPreview(g: string, d: PollDraft): Promise<Blob> {
  const res = await fetch(`${API_BASE}/guilds/${g}/polls/preview`, { ...fetchOptions, method: "POST", body: JSON.stringify(d) })
  if (!res.ok) await throwApiError(res, "Preview failed")
  return res.blob()
}

// ─── Birthdays ─────────────────────────────────

export type BirthdaySettingsWire = {
  enabled: boolean
  channelId: string | null
  roleId: string | null
  hour: number
  tz: string
  text: string
  xpGift: number
}
export type BirthdaysState = {
  premium: boolean
  channelProblem: "gone" | "write" | "files" | null
  settings: BirthdaySettingsWire
  roles: { id: string; name: string; problem: "managed" | "high" | "power" | null }[]
  count: number
  next: { day: number; month: number; days: number; name: string | null; avatarUrl: string | null }[]
}

async function birthdayCall<R>(guildId: string, path = "", method = "GET", body?: unknown): Promise<R> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/birthdays${path}`, { ...fetchOptions, method, body: body === undefined ? undefined : JSON.stringify(body) })
  if (!res.ok) await throwApiError(res, "Birthday request failed")
  return res.json()
}
export const getBirthdays = (g: string) => birthdayCall<BirthdaysState>(g)
export const saveBirthdays = (g: string, patch: Partial<BirthdaySettingsWire>) => birthdayCall<BirthdaysState>(g, "", "PUT", patch)
export const inviteBirthdays = (g: string) => birthdayCall<{ ok: boolean }>(g, "/invite", "POST")
export async function birthdayPreview(g: string): Promise<Blob> {
  const res = await fetch(`${API_BASE}/guilds/${g}/birthdays/preview`, { credentials: "include" })
  if (!res.ok) await throwApiError(res, "Preview failed")
  return res.blob()
}

// ─── Weekly recap ─────────────────────────────────

export type RecapSettingsWire = { enabled: boolean; channelId: string | null; tz: string; weekday: number; hour: number }
export type RecapState = { premium: boolean; channelProblem: "gone" | "write" | "files" | null; settings: RecapSettingsWire }

async function recapCall<R>(guildId: string, path = "", method = "GET", body?: unknown): Promise<R> {
  const res = await fetch(`${API_BASE}/guilds/${guildId}/recap${path}`, { ...fetchOptions, method, body: body === undefined ? undefined : JSON.stringify(body) })
  if (!res.ok) await throwApiError(res, "Recap request failed")
  return res.json()
}
export const getRecap = (g: string) => recapCall<RecapState>(g)
export const saveRecap = (g: string, patch: Partial<RecapSettingsWire>) => recapCall<RecapState>(g, "", "PUT", patch)
export const sendRecap = (g: string) => recapCall<{ ok: boolean }>(g, "/send", "POST")
export async function recapPreview(g: string): Promise<{ blob: Blob; sample: boolean }> {
  const res = await fetch(`${API_BASE}/guilds/${g}/recap/preview`, { credentials: "include" })
  if (!res.ok) await throwApiError(res, "Preview failed")
  return { blob: await res.blob(), sample: res.headers.get("X-Sample") === "1" }
}
