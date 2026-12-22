import { useEffect, useId, useState, type ReactNode } from "react"
import { AlertCircle, Check, Loader2, Package, Plus, Save, Trash2, X } from "lucide-react"

import { saveTemplateModules, type TemplateModules } from "@/lib/api"
import { cn } from "@/lib/utils"

type Mods = Required<TemplateModules>
type Tk = Mods["tickets"]

const AUTOMOD: { k: string; label: string }[] = [
  { k: "spam", label: "спам" },
  { k: "invites", label: "запрошення" },
  { k: "mentions", label: "масові згадки" },
  { k: "caps", label: "капс" },
  { k: "emoji", label: "флуд емодзі" },
  { k: "newacc", label: "нові акаунти без посилань" },
  { k: "links", label: "усі сторонні посилання" },
  { k: "words", label: "погані слова й скам" },
  { k: "dupes", label: "повтори" },
  { k: "zalgo", label: "zalgo-текст" },
]
const PACKS: { k: string; label: string }[] = [
  { k: "streamer", label: "🎮 Стрімер" },
  { k: "vtuber", label: "🌙 VTuber" },
  { k: "gaming", label: "🏰 Ігрова спільнота" },
  { k: "shop", label: "🛍 Магазин / художник" },
]

function defaults(): Mods {
  return {
    moderation: {
      enabled: false,
      logChannelName: null,
      reportsChannelName: null,
      modRoleNames: [],
      adminRoleNames: [],
      automod: ["spam", "invites", "mentions", "caps", "emoji", "newacc"],
    },
    tickets: {
      enabled: false,
      panelChannelName: null,
      logChannelName: null,
      panelTitle: "🎫 Need help?",
      panelText: "Pick a topic below — a private chat with our team opens only for you.",
      panelColor: "#b4a6ff",
      panelStyle: "buttons",
      mode: "thread",
      staffRoleNames: [],
      categories: [
        { emoji: "❓", name: "Help", description: "", welcome: "", questions: [] },
        { emoji: "🚩", name: "Report a member", description: "", welcome: "", questions: ["Who are you reporting?", "What happened?"] },
      ],
      autoClose: true,
    },
    giveaways: { enabled: false, logChannelName: null, managerRoleNames: [], channelName: null, pingRoleName: null, streamTemplate: true, streamPrize: "Stream giveaway" },
    customCommands: { enabled: false, prefix: "!", packs: ["streamer"], commands: [], autoresponses: [] },
    goal: { enabled: false, type: "members", name: "First 100 members", target: 100, channelName: null, rewardMultiplier: 2, rewardDays: 3 },
  }
}
function merge(m: TemplateModules | null | undefined): Mods {
  const d = defaults()
  return {
    moderation: { ...d.moderation, ...(m?.moderation ?? {}) },
    tickets: { ...d.tickets, ...(m?.tickets ?? {}) },
    giveaways: { ...d.giveaways, ...(m?.giveaways ?? {}) },
    customCommands: { ...d.customCommands, ...(m?.customCommands ?? {}) },
    goal: { ...d.goal, ...(m?.goal ?? {}) },
  }
}
/** Only modules that are on (or were saved before) go to the server. */
function toWire(m: Mods, saved: TemplateModules | null | undefined): TemplateModules | null {
  const out: TemplateModules = {}
  for (const k of Object.keys(m) as (keyof Mods)[]) if (m[k].enabled || saved?.[k]) (out as Record<string, unknown>)[k] = m[k]
  return Object.keys(out).length ? out : null
}
const fieldCls = "w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-violet-400/60"

/**
 * Owner-admin: which bot modules a template sets up on the buyer's server.
 * Channels and roles are typed by NAME (suggestions come from the template's structure),
 * exactly like log channels — the installer finds them on the buyer's server.
 */
export function SectionModules({
  templateId,
  modules,
  channelNames,
  roleNames,
  onSaved,
}: {
  templateId: string
  modules: TemplateModules | null | undefined
  channelNames: string[]
  roleNames: string[]
  onSaved: () => void
}) {
  const [m, setM] = useState<Mods>(() => merge(modules))
  const [base, setBase] = useState<string>(() => JSON.stringify(merge(modules)))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const chList = useId()
  const roleList = useId()

  useEffect(() => {
    const next = merge(modules)
    setM(next)
    setBase(JSON.stringify(next))
  }, [modules])

  const dirty = JSON.stringify(m) !== base
  const set = <K extends keyof Mods>(k: K, p: Partial<Mods[K]>) => setM((x) => ({ ...x, [k]: { ...x[k], ...p } }))

  async function save() {
    setBusy(true)
    setMsg(null)
    try {
      await saveTemplateModules(templateId, toWire(m, modules))
      setBase(JSON.stringify(m))
      setMsg({ ok: true, text: "Модулі збережено." })
      onSaved()
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Помилка" })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-5 rounded-2xl border border-white/10 bg-white/[0.03] p-5">
      <datalist id={chList}>
        {channelNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <datalist id={roleList}>
        {roleNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
          <Package className="h-5 w-5 text-violet-400" />
          Модулі бота в шаблоні
        </h2>
        <p className="mt-1 text-xs text-white/50">
          Що бот налаштує на сервері покупця одразу після встановлення. Канали й ролі — за назвою, як логи. Якщо в покупця модуль уже налаштований, бот його не перезапише (свої
          команди лише додадуться).
        </p>
      </div>

      <Mod title="🛡 Модерація" on={m.moderation.enabled} onToggle={(v) => set("moderation", { enabled: v })}>
        <Grid>
          <Field label="Журнал справ">
            <ChannelInput list={chList} known={channelNames} value={m.moderation.logChannelName} onChange={(v) => set("moderation", { logChannelName: v })} />
          </Field>
          <Field label="Скарги й оскарження">
            <ChannelInput list={chList} known={channelNames} value={m.moderation.reportsChannelName} onChange={(v) => set("moderation", { reportsChannelName: v })} />
          </Field>
          <Field label="Модератори">
            <RoleChips list={roleList} known={roleNames} value={m.moderation.modRoleNames} onChange={(v) => set("moderation", { modRoleNames: v })} />
          </Field>
          <Field label="Адміністратори">
            <RoleChips list={roleList} known={roleNames} value={m.moderation.adminRoleNames} onChange={(v) => set("moderation", { adminRoleNames: v })} />
          </Field>
        </Grid>
        <Field label="Правила автомоду (персонал вони не чіпають)">
          <div className="flex flex-wrap gap-1.5">
            {AUTOMOD.map((a) => {
              const on = m.moderation.automod.includes(a.k)
              return (
                <button
                  key={a.k}
                  type="button"
                  onClick={() => set("moderation", { automod: on ? m.moderation.automod.filter((x) => x !== a.k) : [...m.moderation.automod, a.k] })}
                  className={cn("rounded-full border px-2.5 py-1 text-xs", on ? "border-violet-400 bg-violet-500/25 text-white" : "border-white/10 text-white/55 hover:text-white")}
                >
                  {a.label}
                </button>
              )
            })}
          </div>
        </Field>
      </Mod>

      <Mod title="🎫 Тікети" on={m.tickets.enabled} onToggle={(v) => set("tickets", { enabled: v })}>
        <Grid>
          <Field label="Канал для панелі">
            <ChannelInput list={chList} known={channelNames} value={m.tickets.panelChannelName} onChange={(v) => set("tickets", { panelChannelName: v })} />
          </Field>
          <Field label="Журнал (транскрипти, оцінки)">
            <ChannelInput list={chList} known={channelNames} value={m.tickets.logChannelName} onChange={(v) => set("tickets", { logChannelName: v })} />
          </Field>
          <Field label="Заголовок панелі">
            <input className={fieldCls} maxLength={256} value={m.tickets.panelTitle} onChange={(e) => set("tickets", { panelTitle: e.target.value })} />
          </Field>
          <Field label="Колір">
            <input
              type="color"
              className="h-9 w-14 cursor-pointer rounded border border-white/10 bg-transparent"
              value={m.tickets.panelColor}
              onChange={(e) => set("tickets", { panelColor: e.target.value })}
            />
          </Field>
        </Grid>
        <Field label="Текст панелі">
          <textarea className={cn(fieldCls, "min-h-[56px]")} maxLength={2000} value={m.tickets.panelText} onChange={(e) => set("tickets", { panelText: e.target.value })} />
        </Field>
        <Grid>
          <Field label="Тікет — це">
            <select className={fieldCls} value={m.tickets.mode} onChange={(e) => set("tickets", { mode: e.target.value as Tk["mode"] })}>
              <option value="thread">приватна гілка в каналі панелі</option>
              <option value="channel">окремий приватний канал</option>
            </select>
          </Field>
          <Field label="Вигляд панелі">
            <select className={fieldCls} value={m.tickets.panelStyle} onChange={(e) => set("tickets", { panelStyle: e.target.value as Tk["panelStyle"] })}>
              <option value="buttons">кнопки</option>
              <option value="menu">список</option>
            </select>
          </Field>
        </Grid>
        <Field label="Персонал (бачить тікети)">
          <RoleChips list={roleList} known={roleNames} value={m.tickets.staffRoleNames} onChange={(v) => set("tickets", { staffRoleNames: v })} />
        </Field>
        <Field label="Теми">
          <div className="space-y-2">
            {m.tickets.categories.map((c, i) => (
              <div key={i} className="space-y-1.5 rounded-lg border border-white/10 bg-black/20 p-2.5">
                <div className="flex gap-2">
                  <input
                    className={cn(fieldCls, "w-16 text-center")}
                    value={c.emoji}
                    onChange={(e) => set("tickets", { categories: m.tickets.categories.map((x, j) => (j === i ? { ...x, emoji: e.target.value } : x)) })}
                  />
                  <input
                    className={fieldCls}
                    maxLength={80}
                    placeholder="Назва теми"
                    value={c.name}
                    onChange={(e) => set("tickets", { categories: m.tickets.categories.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                  />
                  <button
                    type="button"
                    aria-label="×"
                    className="rounded p-2 text-white/40 hover:bg-white/10 hover:text-white"
                    onClick={() => set("tickets", { categories: m.tickets.categories.filter((_, j) => j !== i) })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <input
                  className={fieldCls}
                  placeholder="Питання анкети через «;» (до 5, необов'язково)"
                  value={c.questions.join("; ")}
                  onChange={(e) =>
                    set("tickets", {
                      categories: m.tickets.categories.map((x, j) =>
                        j === i
                          ? {
                              ...x,
                              questions: e.target.value
                                .split(";")
                                .map((q) => q.trimStart())
                                .slice(0, 5),
                            }
                          : x,
                      ),
                    })
                  }
                />
              </div>
            ))}
            {m.tickets.categories.length < 25 && (
              <button
                type="button"
                onClick={() => set("tickets", { categories: [...m.tickets.categories, { emoji: "🎫", name: "", description: "", welcome: "", questions: [] }] })}
                className="flex items-center gap-1.5 rounded-lg border border-dashed border-white/15 px-3 py-1.5 text-sm text-white/75 hover:bg-white/5"
              >
                <Plus className="h-4 w-4" /> Тема
              </button>
            )}
          </div>
        </Field>
        <Check2 checked={m.tickets.autoClose} onChange={(v) => set("tickets", { autoClose: v })} label="Автозакриття, якщо учасник мовчить 48 год" />
      </Mod>

      <Mod title="🎉 Розіграші" on={m.giveaways.enabled} onToggle={(v) => set("giveaways", { enabled: v })}>
        <Grid>
          <Field label="Журнал">
            <ChannelInput list={chList} known={channelNames} value={m.giveaways.logChannelName} onChange={(v) => set("giveaways", { logChannelName: v })} />
          </Field>
          <Field label="Хто запускає">
            <RoleChips list={roleList} known={roleNames} value={m.giveaways.managerRoleNames} onChange={(v) => set("giveaways", { managerRoleNames: v })} />
          </Field>
        </Grid>
        <Check2
          checked={m.giveaways.streamTemplate}
          onChange={(v) => set("giveaways", { streamTemplate: v })}
          label="Готовий шаблон «Розіграш на стрімі» (лежить вимкненим, власник вмикає одним кліком)"
        />
        {m.giveaways.streamTemplate && (
          <Grid>
            <Field label="Канал розіграшу">
              <ChannelInput list={chList} known={channelNames} value={m.giveaways.channelName} onChange={(v) => set("giveaways", { channelName: v })} />
            </Field>
            <Field label="Пінг-роль">
              <RoleInput list={roleList} known={roleNames} value={m.giveaways.pingRoleName} onChange={(v) => set("giveaways", { pingRoleName: v })} />
            </Field>
            <Field label="Приз">
              <input className={fieldCls} maxLength={200} value={m.giveaways.streamPrize} onChange={(e) => set("giveaways", { streamPrize: e.target.value })} />
            </Field>
          </Grid>
        )}
      </Mod>

      <Mod title="🧩 Свої команди" on={m.customCommands.enabled} onToggle={(v) => set("customCommands", { enabled: v })}>
        <Field label="Готові набори">
          <div className="flex flex-wrap gap-1.5">
            {PACKS.map((p) => {
              const on = m.customCommands.packs.includes(p.k)
              return (
                <button
                  key={p.k}
                  type="button"
                  onClick={() => set("customCommands", { packs: on ? m.customCommands.packs.filter((x) => x !== p.k) : [...m.customCommands.packs, p.k] })}
                  className={cn("rounded-full border px-2.5 py-1 text-xs", on ? "border-violet-400 bg-violet-500/25 text-white" : "border-white/10 text-white/55 hover:text-white")}
                >
                  {p.label}
                </button>
              )
            })}
          </div>
        </Field>
        <Field label="Тематичні команди шаблону" hint="Змінні: {user} {target} {args} {server} {count} {level} {random:a|b}">
          <div className="space-y-2">
            {m.customCommands.commands.map((c, i) => (
              <div key={i} className="space-y-1.5 rounded-lg border border-white/10 bg-black/20 p-2.5">
                <div className="flex gap-2">
                  <input
                    className={cn(fieldCls, "w-40 font-mono")}
                    placeholder="wish"
                    value={c.name}
                    onChange={(e) =>
                      set("customCommands", {
                        commands: m.customCommands.commands.map((x, j) => (j === i ? { ...x, name: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "") } : x)),
                      })
                    }
                  />
                  <input
                    className={fieldCls}
                    maxLength={100}
                    placeholder="Опис у меню Discord"
                    value={c.description}
                    onChange={(e) => set("customCommands", { commands: m.customCommands.commands.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)) })}
                  />
                  <button
                    type="button"
                    aria-label="×"
                    className="rounded p-2 text-white/40 hover:bg-white/10 hover:text-white"
                    onClick={() => set("customCommands", { commands: m.customCommands.commands.filter((_, j) => j !== i) })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <textarea
                  className={cn(fieldCls, "min-h-[44px]")}
                  maxLength={2000}
                  placeholder="🌠 {user} made a wish… #{count}"
                  value={c.text}
                  onChange={(e) => set("customCommands", { commands: m.customCommands.commands.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })}
                />
              </div>
            ))}
            <button
              type="button"
              onClick={() =>
                set("customCommands", { commands: [...m.customCommands.commands, { name: "", description: "", text: "", title: "", color: "#b4a6ff", cooldownUser: 10 }] })
              }
              className="flex items-center gap-1.5 rounded-lg border border-dashed border-white/15 px-3 py-1.5 text-sm text-white/75 hover:bg-white/5"
            >
              <Plus className="h-4 w-4" /> Команда
            </button>
          </div>
        </Field>
        <Field label="Автовідповіді">
          <div className="space-y-2">
            {m.customCommands.autoresponses.map((a, i) => (
              <div key={i} className="flex flex-wrap gap-2">
                <input
                  className={cn(fieldCls, "w-32")}
                  placeholder="gn"
                  value={a.trigger}
                  onChange={(e) => set("customCommands", { autoresponses: m.customCommands.autoresponses.map((x, j) => (j === i ? { ...x, trigger: e.target.value } : x)) })}
                />
                <select
                  className={cn(fieldCls, "w-40")}
                  value={a.mode}
                  onChange={(e) =>
                    set("customCommands", { autoresponses: m.customCommands.autoresponses.map((x, j) => (j === i ? { ...x, mode: e.target.value as typeof a.mode } : x)) })
                  }
                >
                  <option value="word">окреме слово</option>
                  <option value="contains">містить</option>
                  <option value="exact">точно</option>
                  <option value="starts">починається з</option>
                </select>
                <input
                  className={cn(fieldCls, "min-w-[180px] flex-1")}
                  placeholder="🌙 Sweet dreams, {user}!"
                  value={a.response}
                  onChange={(e) => set("customCommands", { autoresponses: m.customCommands.autoresponses.map((x, j) => (j === i ? { ...x, response: e.target.value } : x)) })}
                />
                <input
                  className={cn(fieldCls, "w-16 text-center")}
                  placeholder="🌙"
                  value={a.react}
                  onChange={(e) => set("customCommands", { autoresponses: m.customCommands.autoresponses.map((x, j) => (j === i ? { ...x, react: e.target.value } : x)) })}
                />
                <button
                  type="button"
                  aria-label="×"
                  className="rounded p-2 text-white/40 hover:bg-white/10 hover:text-white"
                  onClick={() => set("customCommands", { autoresponses: m.customCommands.autoresponses.filter((_, j) => j !== i) })}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => set("customCommands", { autoresponses: [...m.customCommands.autoresponses, { trigger: "", mode: "word", response: "", react: "" }] })}
              className="flex items-center gap-1.5 rounded-lg border border-dashed border-white/15 px-3 py-1.5 text-sm text-white/75 hover:bg-white/5"
            >
              <Plus className="h-4 w-4" /> Автовідповідь
            </button>
          </div>
        </Field>
      </Mod>

      <Mod title="🎯 Перша ціль" on={m.goal.enabled} onToggle={(v) => set("goal", { enabled: v })}>
        <Grid>
          <Field label="Назва">
            <input className={fieldCls} maxLength={40} value={m.goal.name} onChange={(e) => set("goal", { name: e.target.value })} />
          </Field>
          <Field label="Що рахуємо · скільки">
            <div className="flex gap-2">
              <select className={fieldCls} value={m.goal.type} onChange={(e) => set("goal", { type: e.target.value as Mods["goal"]["type"] })}>
                <option value="members">учасники</option>
                <option value="messages">повідомлення</option>
                <option value="voice">години в голосових</option>
                <option value="boosts">бусти</option>
                <option value="xp">досвід</option>
              </select>
              <input
                type="number"
                className={cn(fieldCls, "w-28")}
                min={1}
                value={m.goal.target}
                onChange={(e) => set("goal", { target: Math.max(1, Math.round(Number(e.target.value) || 1)) })}
              />
            </div>
          </Field>
          <Field label="Картка прогресу в каналі">
            <ChannelInput list={chList} known={channelNames} value={m.goal.channelName} onChange={(v) => set("goal", { channelName: v })} />
          </Field>
          <Field label="Нагорода">
            <select
              className={fieldCls}
              value={`${m.goal.rewardMultiplier}:${m.goal.rewardDays}`}
              onChange={(e) => set("goal", { rewardMultiplier: Number(e.target.value.split(":")[0]), rewardDays: Number(e.target.value.split(":")[1]) })}
            >
              <option value="1:0">без бонусу</option>
              <option value="2:1">x2 досвіду · 1 день</option>
              <option value="2:3">x2 досвіду · 3 дні</option>
              <option value="2:7">x2 досвіду · 7 днів</option>
              <option value="3:3">x3 досвіду · 3 дні</option>
            </select>
          </Field>
        </Grid>
      </Mod>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={!dirty || busy}
          className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Зберегти модулі
        </button>
        {dirty && (
          <button type="button" onClick={() => setM(JSON.parse(base) as Mods)} className="rounded-xl border border-white/10 px-4 py-2 text-sm text-white/80 hover:bg-white/5">
            Скасувати зміни
          </button>
        )}
        {msg && (
          <span className={cn("flex items-center gap-1.5 text-sm", msg.ok ? "text-emerald-300" : "text-red-300")}>
            {msg.ok ? <Check className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
            {msg.text}
          </span>
        )}
        {!msg && dirty && <span className="text-sm text-amber-300">Є незбережені зміни</span>}
      </div>
    </section>
  )
}

const missing = (n: string | null, known: string[]) => !!n && known.length > 0 && !known.includes(n)

function ChannelInput({ value, onChange, list, known }: { value: string | null; onChange: (v: string | null) => void; list: string; known: string[] }) {
  return (
    <div>
      <input
        className={cn(fieldCls, missing(value, known) && "border-orange-400/60")}
        list={list}
        value={value ?? ""}
        placeholder="назва каналу"
        onChange={(e) => onChange(e.target.value || null)}
      />
      {missing(value, known) && <span className="mt-0.5 block text-[10px] text-orange-300">Такого каналу немає в структурі шаблону</span>}
    </div>
  )
}

function RoleInput({ value, onChange, list, known }: { value: string | null; onChange: (v: string | null) => void; list: string; known: string[] }) {
  return (
    <div>
      <input
        className={cn(fieldCls, missing(value, known) && "border-orange-400/60")}
        list={list}
        value={value ?? ""}
        placeholder="назва ролі"
        onChange={(e) => onChange(e.target.value || null)}
      />
      {missing(value, known) && <span className="mt-0.5 block text-[10px] text-orange-300">Такої ролі немає в шаблоні</span>}
    </div>
  )
}

function RoleChips({ value, onChange, list, known }: { value: string[]; onChange: (v: string[]) => void; list: string; known: string[] }) {
  const [draft, setDraft] = useState("")
  const add = () => {
    const v = draft.trim()
    if (v && !value.includes(v)) onChange([...value, v])
    setDraft("")
  }
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1.5">
        {value.map((r) => (
          <span
            key={r}
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs",
              missing(r, known) ? "border-orange-400/50 text-orange-200" : "border-white/15 bg-white/5 text-white/85",
            )}
          >
            @{r}
            <button type="button" aria-label="×" onClick={() => onChange(value.filter((x) => x !== r))} className="text-white/50 hover:text-white">
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          className={fieldCls}
          list={list}
          value={draft}
          placeholder="+ роль"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
        />
        <button type="button" aria-label="+" onClick={add} className="rounded-lg border border-white/10 px-3 text-sm text-white/80 hover:bg-white/5">
          <Plus className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}

function Mod({ title, on, onToggle, children }: { title: string; on: boolean; onToggle: (v: boolean) => void; children: ReactNode }) {
  return (
    <div className={cn("space-y-3 rounded-xl border p-4", on ? "border-violet-400/30 bg-violet-500/[0.04]" : "border-white/10 bg-white/[0.02]")}>
      <div className="flex items-center gap-3">
        <h3 className="flex-1 text-sm font-semibold text-white">{title}</h3>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={title}
          onClick={() => onToggle(!on)}
          className={cn("relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors", on ? "bg-amber-300" : "bg-white/15")}
        >
          <span className={cn("absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform", on && "translate-x-4")} />
        </button>
      </div>
      {on ? children : <p className="text-xs text-white/40">Вимкнено — на сервер покупця цей модуль не ставиться.</p>}
    </div>
  )
}

function Grid({ children }: { children: ReactNode }) {
  return <div className="grid gap-3 sm:grid-cols-2">{children}</div>
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="block min-w-0 space-y-1">
      <span className="text-[11px] font-medium text-white/65">{label}</span>
      {children}
      {hint && <span className="block text-[10px] text-white/40">{hint}</span>}
    </div>
  )
}

function Check2({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm text-white/80">
      <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}
