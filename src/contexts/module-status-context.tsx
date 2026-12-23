import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { useLocation } from "react-router-dom"
import {
  getBotPersonalization,
  getGoals,
  getLeveling,
  getLogPresetSettings,
  getTikTok,
  getTwitchSubscriptions,
  getWelcomeConfig,
  getYouTube,
  getKick,
} from "@/lib/api"
import { useCurrentGuildId } from "@/lib/use-current-guild-id"

/**
 * On/off state of the dashboard modules for the active server — feeds the
 * sidebar status dots and the "finish setup" strip on the dashboard.
 *
 * Read-only and best-effort: every module is loaded on its own, a failed or
 * forbidden request simply leaves that module without a status (no dot), and
 * nothing here can break a page. A module is re-read when the user leaves its
 * page, so a change made there shows up without a reload.
 */
export type ModuleKey = "welcome" | "leveling" | "goals" | "twitch" | "tiktok" | "youtube" | "kick" | "server-logs" | "personalization"
export type ModuleStatus = Partial<Record<ModuleKey, boolean>>

const LOADERS: Record<ModuleKey, (guildId: string) => Promise<boolean>> = {
  welcome: async (g) => {
    const c = await getWelcomeConfig(g)
    return Boolean(c.enabled && (c.sendMode === "dm" || c.channelId))
  },
  leveling: async (g) => Boolean((await getLeveling(g)).settings.enabled),
  goals: async (g) => ((await getGoals(g)).goals ?? []).length > 0,
  twitch: async (g) => {
    const s = await getTwitchSubscriptions(g)
    return Boolean(s.moduleEnabled && (s.subscriptions ?? []).length > 0)
  },
  tiktok: async (g) => {
    const s = await getTikTok(g)
    return Boolean(s.settings.enabled && ((s.settings.channelId && s.accounts.length > 0) || s.settings.liveUsername))
  },
  youtube: async (g) => {
    const s = await getYouTube(g)
    return Boolean(s.settings.enabled && s.channels.length > 0 && (s.settings.channelId || s.channels.some((c) => c.discordChannelId)))
  },
  kick: async (g) => {
    const s = await getKick(g)
    return Boolean(s.settings.enabled && s.channels.length > 0 && (s.settings.channelId || s.channels.some((c) => c.discordChannelId)))
  },
  "server-logs": async (g) => {
    const s = await getLogPresetSettings(g)
    if (s.singleChannelMode) return Boolean(s.singleChannelId)
    return Object.values(s.presets ?? {}).some((p) => p?.enabled && p.channelId)
  },
  personalization: async (g) => Boolean((await getBotPersonalization(g)).enabled),
}
const KEYS = Object.keys(LOADERS) as ModuleKey[]

type Ctx = { status: ModuleStatus; loaded: boolean }
type State = Ctx & { guild: string | null }
const EMPTY: Ctx = { status: {}, loaded: false }
const ModuleStatusContext = createContext<Ctx>(EMPTY)

export function ModuleStatusProvider({ children }: { children: ReactNode }) {
  const guildId = useCurrentGuildId() ?? null
  const { pathname } = useLocation()
  // State is tagged with the server it belongs to; anything loaded for another
  // server is ignored, so switching servers never shows stale dots.
  const [state, setState] = useState<State>({ guild: null, ...EMPTY })
  const prevPath = useRef(pathname)

  const loadOne = useCallback(async (g: string, key: ModuleKey, markLoaded = false) => {
    let value: boolean | undefined
    try {
      value = await LOADERS[key](g)
    } catch {
      value = undefined
    }
    setState((s) => {
      const base: State = s.guild === g ? s : { guild: g, status: {}, loaded: false }
      const status = { ...base.status }
      if (value === undefined) delete status[key]
      else status[key] = value
      return { ...base, status, loaded: base.loaded || markLoaded }
    })
  }, [])

  useEffect(() => {
    if (!guildId) return
    let alive = true
    void Promise.allSettled(KEYS.map((k) => loadOne(guildId, k))).then(() => {
      if (alive) setState((s) => (s.guild === guildId ? { ...s, loaded: true } : { guild: guildId, status: {}, loaded: true }))
    })
    return () => {
      alive = false
    }
  }, [guildId, loadOne])

  useEffect(() => {
    const seg = (p: string) => p.replace(/^\//, "").split("/")[0]
    const left = seg(prevPath.current) as ModuleKey
    prevPath.current = pathname
    if (guildId && left !== seg(pathname) && KEYS.includes(left)) void loadOne(guildId, left)
  }, [pathname, guildId, loadOne])

  const value = useMemo<Ctx>(
    () => (state.guild === guildId ? { status: state.status, loaded: state.loaded } : EMPTY),
    [state, guildId],
  )
  return <ModuleStatusContext.Provider value={value}>{children}</ModuleStatusContext.Provider>
}

export function useModuleStatus(): Ctx {
  return useContext(ModuleStatusContext)
}
