import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  Check,
  Gavel,
  Loader2,
  Plus,
  Search,
  Trash2,
  Undo2,
  Wand2,
  X,
} from "lucide-react";

import {
  ApiError,
  deleteModCase,
  editModCase,
  getChannels,
  getGuildRoles,
  getModAppeals,
  getModCases,
  getModDossier,
  getModOverview,
  getModReports,
  getModSettings,
  saveModSettings,
  undoModCase,
  type AutomodAction,
  type AutomodRule,
  type AutomodRuleKey,
  type Channel,
  type GuildRole,
  type LadderStep,
  type ModAction,
  type ModAppealRow,
  type ModCaseRow,
  type ModDossier,
  type ModOverview,
  type ModReportRow,
  type ModSettingsWire,
  type ModSeverity,
} from "@/lib/api";
import { useCurrentGuildId } from "@/lib/use-current-guild-id";
import { cn } from "@/lib/utils";
import { BOT_AVATAR } from "@/lib/bot-avatar";

type Tab = "overview" | "cases" | "automod" | "ladder" | "reports" | "settings";
type Pv = "log" | "dossier" | "dm" | "report";

const TABS: Tab[] = [
  "overview",
  "cases",
  "automod",
  "ladder",
  "reports",
  "settings",
];
const RULES: [AutomodRuleKey, string][] = [
  ["words", "🤬"],
  ["links", "🔗"],
  ["invites", "📨"],
  ["spam", "⚡"],
  ["dupes", "🔁"],
  ["mentions", "📣"],
  ["caps", "🔠"],
  ["emoji", "😵"],
  ["zalgo", "👾"],
  ["newacc", "🐣"],
];
const AM_ACTIONS: AutomodAction[] = [
  "delete",
  "delete_warn",
  "timeout_10m",
  "timeout_1h",
  "kick",
];
const SEVS: ModSeverity[] = ["light", "medium", "heavy"];
const ACT_COLOR: Record<ModAction, string> = {
  warn: "#ffda78",
  timeout: "#ffb58a",
  untimeout: "#8ddac5",
  kick: "#ff9ac2",
  ban: "#ff6b8b",
  softban: "#ff6b8b",
  unban: "#8ddac5",
  note: "#b4a6ff",
};
const LADDER_MIN = [10, 60, 1440, 10080, 40320];
const BAN_MIN = [60, 1440, 10080, 43200, 0];
const VARS = ["{action}", "{reason}", "{duration}", "{server}", "{case}"];
const DEFAULT_DM =
  "You received a **{action}** on **{server}**.\nReason: {reason}";

const fieldCls =
  "rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60 disabled:opacity-50";
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const isText = (c: Channel) => c.type === 0 || c.type === 5;

function fmtMin(
  m: number | null | undefined,
  t: (k: string, o?: Record<string, unknown>) => string,
): string {
  if (!m) return t("moderation.forever");
  if (m % 10080 === 0) return t("moderation.dur.w", { n: m / 10080 });
  if (m % 1440 === 0) return t("moderation.dur.d", { n: m / 1440 });
  if (m % 60 === 0) return t("moderation.dur.h", { n: m / 60 });
  return t("moderation.dur.m", { n: m });
}

function ago(iso: string, lang: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  if (s < 3600) return rtf.format(-Math.max(1, Math.round(s / 60)), "minute");
  if (s < 86400) return rtf.format(-Math.round(s / 3600), "hour");
  return rtf.format(-Math.round(s / 86400), "day");
}

export function ModerationPage() {
  const guildId = useCurrentGuildId();
  const { t } = useTranslation();
  if (!guildId) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <p className="text-white/60">{t("common.selectServer")}</p>
      </div>
    );
  }
  return <ModEditor key={guildId} guildId={guildId} />;
}

function ModEditor({ guildId }: { guildId: string }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const [form, setForm] = useState<ModSettingsWire | null>(null);
  const [base, setBase] = useState<ModSettingsWire | null>(null);
  const [presets, setPresets] = useState<Record<string, string[]>>({});
  const [channels, setChannels] = useState<Channel[]>([]);
  const [roles, setRoles] = useState<GuildRole[]>([]);
  const [ov, setOv] = useState<ModOverview | null>(null);
  const [reports, setReports] = useState<ModReportRow[]>([]);
  const [appeals, setAppeals] = useState<ModAppealRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [pv, setPv] = useState<Pv>("log");
  const [sel, setSel] = useState<ModCaseRow | null>(null);
  const [dossier, setDossier] = useState<ModDossier | null>(null);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      getModSettings(guildId),
      getModOverview(guildId),
      getChannels(guildId).catch(() => [] as Channel[]),
      getGuildRoles(guildId).catch(() => [] as GuildRole[]),
      getModReports(guildId).catch(() => [] as ModReportRow[]),
      getModAppeals(guildId).catch(() => [] as ModAppealRow[]),
    ])
      .then(([s, o, c, r, rp, ap]) => {
        if (!alive) return;
        setForm(s.settings);
        setBase(s.settings);
        setPresets(s.presets);
        setOv(o);
        setChannels(c.filter(isText));
        setRoles(r.filter((x) => x.id !== guildId));
        setReports(rp);
        setAppeals(ap);
        setSel(o.recent[0] ?? null);
      })
      .catch((e) => {
        if (!alive) return;
        setError(
          e instanceof ApiError && (e.status === 401 || e.status === 403)
            ? t("common.noAccess")
            : e instanceof Error
              ? e.message
              : t("moderation.loadError"),
        );
      });
    return () => {
      alive = false;
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  useEffect(() => {
    if (!sel) return setDossier(null);
    let alive = true;
    getModDossier(guildId, sel.userId)
      .then((d) => alive && setDossier(d))
      .catch(() => alive && setDossier(null));
    return () => {
      alive = false;
    };
  }, [guildId, sel?.userId, sel?.resolved]); // eslint-disable-line react-hooks/exhaustive-deps

  function say(ok: boolean, text: string) {
    setFlash({ ok, text });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setFlash(null), 6000);
  }

  if (error)
    return (
      <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
        {error}
      </div>
    );
  if (!form || !base || !ov) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-white/40" />
      </div>
    );
  }

  const dirty = !same(form, base);
  const set = (p: Partial<ModSettingsWire>) => {
    setFlash((f) => (f && f.ok ? null : f));
    setForm((f) => (f ? { ...f, ...p } : f));
  };
  const setRule = (k: AutomodRuleKey, p: Partial<AutomodRule>) =>
    set({
      automod: {
        ...form.automod,
        [k]: { ...(form.automod[k] as AutomodRule), ...p },
      },
    });

  function problems(): string[] {
    const out: string[] = [];
    if (form!.enabled && !form!.logChannelId) out.push(t("moderation.err.log"));
    if (form!.reportsEnabled && !form!.reportsChannelId)
      out.push(t("moderation.err.reports"));
    if (form!.appealsEnabled && !form!.appealsChannelId)
      out.push(t("moderation.err.appeals"));
    const pts = form!.ladder.map((s) => s.points);
    if (new Set(pts).size !== pts.length)
      out.push(t("moderation.err.ladderDup"));
    return out;
  }

  async function save() {
    if (!form || busy) return;
    const p = problems();
    if (p.length) return say(false, p[0]);
    setBusy(true);
    try {
      const patch: Partial<ModSettingsWire> = {};
      for (const k of Object.keys(form) as (keyof ModSettingsWire)[]) {
        if (!same(form[k], base![k]))
          (patch as Record<string, unknown>)[k] = form[k];
      }
      const saved = await saveModSettings(guildId, patch);
      setForm(saved);
      setBase(saved);
      say(true, t("moderation.saved"));
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  function pick(c: ModCaseRow) {
    setSel(c);
    setPv("log");
  }

  async function onUndo(c: ModCaseRow) {
    try {
      const r = await undoModCase(guildId, c.number);
      setSel({ ...c, ...r });
      say(true, t("moderation.undone", { n: c.number }));
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error");
    }
  }

  const chName = (id: string | null) => channels.find((c) => c.id === id)?.name;
  const roleName = (id: string | null) => roles.find((r) => r.id === id)?.name;
  const openCount =
    reports.filter((r) => r.status === "open").length +
    appeals.filter((a) => a.status === "open").length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-3 text-3xl font-bold">
            <Gavel className="h-7 w-7 text-violet-400" />
            {t("moderation.title")}
          </h1>
          <p className="mt-1 text-sm text-white/50">{t("moderation.sub")}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Seg
            value={form.enabled ? "on" : "off"}
            options={[
              { v: "off", label: t("moderation.off") },
              { v: "on", label: t("moderation.on") },
            ]}
            onChange={(v) => set({ enabled: v === "on" })}
          />
          <span className="max-w-[280px] text-right text-[11px] text-white/40">
            {form.enabled ? t("moderation.onHint") : t("moderation.offHint")}
          </span>
        </div>
      </div>

      <div className="lc-tabs flex flex-wrap" role="tablist">
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => {
              setTab(k);
              if (k === "settings") setPv("dm");
              else if (k === "reports") setPv("report");
              else if (k === "ladder") setPv("dossier");
              else if (pv === "dm" || pv === "report") setPv("log");
            }}
            className={cn(
              "-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors",
              tab === k
                ? "border-amber-300 text-white"
                : "border-transparent text-white/50 hover:text-white/80",
            )}
          >
            {t(`moderation.tab.${k}`)}
            {k === "reports" && openCount > 0 && (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                  tab === k
                    ? "bg-black/20 text-black/75"
                    : "bg-violet-400/20 text-violet-200",
                )}
              >
                {openCount}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
        <div className="min-w-0 space-y-4">
          {tab === "overview" && (
            <OverviewTab ov={ov} sel={sel} onPick={pick} lang={lang} />
          )}
          {tab === "cases" && (
            <CasesTab
              guildId={guildId}
              sel={sel}
              onPick={pick}
              lang={lang}
              onUndo={onUndo}
              say={say}
              onSelect={setSel}
            />
          )}
          {tab === "automod" && (
            <AutomodTab
              form={form}
              set={set}
              setRule={setRule}
              presets={presets}
              channels={channels}
              roles={roles}
            />
          )}
          {tab === "ladder" && <LadderTab form={form} set={set} />}
          {tab === "reports" && (
            <ReportsTab
              form={form}
              set={set}
              channels={channels}
              roles={roles}
              reports={reports}
              appeals={appeals}
              lang={lang}
              onReport={() => setPv("report")}
            />
          )}
          {tab === "settings" && (
            <SettingsTab
              form={form}
              set={set}
              channels={channels}
              roles={roles}
              onDm={() => setPv("dm")}
            />
          )}
        </div>
        <aside className="lc-msg-preview min-w-0 space-y-2">
          <Preview
            pv={pv}
            setPv={setPv}
            form={form}
            sel={sel}
            dossier={dossier}
            logName={chName(form.logChannelId)}
            reportsName={chName(form.reportsChannelId)}
            pingRole={roleName(form.reportsPingRoleId)}
            report={
              reports.find((r) => r.status === "open") ?? reports[0] ?? null
            }
            lang={lang}
          />
        </aside>
      </div>

      {(dirty || flash) && (
        <div className="lc-savewrap sticky bottom-[-24px] z-20 pb-6 pt-3">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-[#15151f] px-4 py-2.5 shadow-2xl">
            <span
              role="status"
              className={cn(
                "flex min-w-0 flex-1 basis-full items-center gap-2 text-sm font-medium sm:basis-0",
                flash
                  ? flash.ok
                    ? "text-emerald-300"
                    : "text-red-300"
                  : "text-amber-300",
              )}
            >
              {flash ? (
                flash.ok ? (
                  <Check className="h-4 w-4 shrink-0" />
                ) : (
                  <X className="h-4 w-4 shrink-0" />
                )
              ) : (
                <span className="h-2 w-2 shrink-0 rounded-full bg-amber-300" />
              )}
              <span className="min-w-0">
                {flash ? flash.text : t("moderation.dirty")}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setForm(base)}
              disabled={!dirty || busy}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40"
            >
              <Undo2 className="h-4 w-4" />
              {t("moderation.undo")}
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={!dirty || busy}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Wand2 className="h-4 w-4" />
              )}
              {t("moderation.save")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── shared bits ───────────────────────────────────────────

function Section({
  title,
  sub,
  children,
  onClick,
}: {
  title: string;
  sub?: string;
  children: ReactNode;
  onClick?: () => void;
}) {
  return (
    <section
      onClick={onClick}
      className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4"
    >
      <h2 className="flex flex-wrap items-baseline gap-x-2 text-base font-semibold text-white">
        {title}
        {sub && (
          <span className="text-xs font-normal text-white/40">{sub}</span>
        )}
      </h2>
      {children}
    </section>
  );
}

function Seg<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { v: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="inline-flex flex-wrap rounded-xl border border-white/10 bg-black/30 p-1">
      {options.map((o) => (
        <button
          key={String(o.v)}
          type="button"
          onClick={() => onChange(o.v)}
          className={cn(
            "whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
            value === o.v
              ? "bg-violet-500/80 text-white"
              : "text-white/60 hover:text-white",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition-colors",
        checked ? "bg-amber-300" : "bg-white/15",
      )}
    >
      <span
        className={cn(
          "absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform",
          checked && "translate-x-4",
        )}
      />
    </button>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-sm text-white/80">
      <Switch checked={checked} onChange={onChange} label={label} />
      <span>{label}</span>
    </label>
  );
}

function Num({
  value,
  onChange,
  min,
  max,
  label,
  w = "w-20",
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  label: string;
  w?: string;
}) {
  return (
    <input
      type="number"
      aria-label={label}
      className={cn(fieldCls, w, "py-1.5")}
      value={value}
      min={min}
      max={max}
      onChange={(e) =>
        onChange(
          Math.min(
            max,
            Math.max(min, Math.round(Number(e.target.value) || min)),
          ),
        )
      }
    />
  );
}

function Pick({
  value,
  onChange,
  options,
  none,
  label,
  w = "w-full sm:w-56",
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  options: { id: string; name: string }[];
  none: string;
  label: string;
  w?: string;
}) {
  return (
    <select
      aria-label={label}
      className={cn(fieldCls, w, "py-1.5")}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || null)}
    >
      <option value="">{none}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

function Chips({
  ids,
  all,
  onChange,
  prefix,
  add,
}: {
  ids: string[];
  all: { id: string; name: string }[];
  onChange: (v: string[]) => void;
  prefix: string;
  add: string;
}) {
  const left = all.filter((x) => !ids.includes(x.id));
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {ids.map((id) => (
        <span
          key={id}
          className="inline-flex max-w-[220px] items-center gap-1 rounded-full border border-white/15 bg-white/5 py-0.5 pl-2.5 pr-1 text-xs text-white/85"
        >
          <span className="truncate">
            {prefix}
            {all.find((x) => x.id === id)?.name ?? id}
          </span>
          <button
            type="button"
            aria-label="×"
            onClick={() => onChange(ids.filter((x) => x !== id))}
            className="rounded-full p-0.5 text-white/50 hover:bg-white/10 hover:text-white"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      {left.length > 0 && (
        <select
          aria-label={add}
          className={cn(fieldCls, "w-40 py-1 text-xs")}
          value=""
          onChange={(e) => e.target.value && onChange([...ids, e.target.value])}
        >
          <option value="">+ {add}</option>
          {left.map((x) => (
            <option key={x.id} value={x.id}>
              {prefix}
              {x.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

function Badge({ a }: { a: ModAction }) {
  const { t } = useTranslation();
  const c = ACT_COLOR[a];
  return (
    <span
      className="inline-flex whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-bold"
      style={{ color: c, background: `${c}22` }}
    >
      {t(`moderation.act.${a}`)}
    </span>
  );
}

function CaseTable({
  rows,
  sel,
  onPick,
  lang,
}: {
  rows: ModCaseRow[];
  sel: ModCaseRow | null;
  onPick: (c: ModCaseRow) => void;
  lang: string;
}) {
  const { t } = useTranslation();
  if (!rows.length)
    return (
      <p className="py-6 text-center text-sm text-white/45">
        {t("moderation.noCases")}
      </p>
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] table-fixed text-left text-sm">
        <colgroup>
          <col className="w-12" />
          <col className="w-[30%]" />
          <col className="w-32" />
          <col />
          <col className="w-32" />
        </colgroup>
        <thead className="text-[11px] uppercase tracking-wider text-white/40">
          <tr>
            <th className="truncate px-2 py-1.5">#</th>
            <th className="truncate px-2 py-1.5">
              {t("moderation.col.member")}
            </th>
            <th className="truncate px-2 py-1.5">
              {t("moderation.col.action")}
            </th>
            <th className="truncate px-2 py-1.5">
              {t("moderation.col.reason")}
            </th>
            <th className="truncate px-2 py-1.5">{t("moderation.col.by")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr
              key={c.id}
              onClick={() => onPick(c)}
              className={cn(
                "cursor-pointer border-t border-white/5 hover:bg-white/[0.04]",
                sel?.id === c.id && "bg-violet-500/10",
                c.resolved && "opacity-50",
              )}
            >
              <td className="whitespace-nowrap px-2 py-2 font-mono text-xs text-white/50">
                #{c.number}
              </td>
              <td className="px-2 py-2">
                <b className="block truncate font-semibold text-white">
                  @{c.userTag}
                </b>
                <span className="block truncate text-[11px] text-white/40">
                  {ago(c.createdAt, lang)}
                </span>
              </td>
              <td className="whitespace-nowrap px-2 py-2">
                <Badge a={c.action} />
                {c.minutes ? (
                  <span className="block text-[11px] text-white/45">
                    {fmtMin(c.minutes, t)}
                  </span>
                ) : null}
              </td>
              <td
                className="truncate whitespace-nowrap px-2 py-2 text-white/70"
                title={c.reason}
              >
                {c.reason}
              </td>
              <td className="truncate whitespace-nowrap px-2 py-2 text-white/70">
                {c.modId ? c.modTag : `🤖 ${c.modTag}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── tabs ──────────────────────────────────────────────────

function OverviewTab({
  ov,
  sel,
  onPick,
  lang,
}: {
  ov: ModOverview;
  sel: ModCaseRow | null;
  onPick: (c: ModCaseRow) => void;
  lang: string;
}) {
  const { t } = useTranslation();
  const diff = ov.week - ov.prevWeek;
  const kpis = [
    {
      n: ov.week,
      l: t("moderation.kpi.week"),
      s: t("moderation.kpi.vsPrev", {
        d: diff >= 0 ? `+${diff}` : String(diff),
      }),
    },
    {
      n: ov.automod,
      l: t("moderation.kpi.automod"),
      s: ov.topRule
        ? t("moderation.kpi.top", {
            rule: t(`moderation.rule.${ov.topRule}.name`),
          })
        : "—",
    },
    {
      n: ov.openReports,
      l: t("moderation.kpi.reports"),
      s: ov.openReports
        ? t("moderation.kpi.waiting")
        : t("moderation.kpi.clear"),
    },
    {
      n: ov.openAppeals,
      l: t("moderation.kpi.appeals"),
      s: ov.openAppeals
        ? t("moderation.kpi.waiting")
        : t("moderation.kpi.clear"),
    },
  ];
  const max = Math.max(1, ...ov.team.map((x) => x.n));
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {kpis.map((k) => (
          <div
            key={k.l}
            className="rounded-2xl border border-white/5 bg-[#11111c] p-4"
          >
            <b className="block text-3xl font-bold tabular-nums text-white">
              {k.n}
            </b>
            <span className="block text-sm text-white/70">{k.l}</span>
            <small className="line-clamp-2 text-xs text-white/40">{k.s}</small>
          </div>
        ))}
      </div>
      <Section title={t("moderation.recent")}>
        <CaseTable rows={ov.recent} sel={sel} onPick={onPick} lang={lang} />
      </Section>
      <Section title={t("moderation.team")} sub={t("moderation.days30")}>
        {ov.team.length === 0 ? (
          <p className="text-sm text-white/45">{t("moderation.noCases")}</p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {ov.team.map((m) => (
              <div
                key={m.mod + m.auto}
                className="rounded-xl border border-white/5 bg-black/20 p-3"
              >
                <div className="flex items-center justify-between gap-2 text-sm">
                  <b className="truncate text-white">
                    {m.auto ? "🤖 " : "🛡 "}
                    {m.mod}
                  </b>
                  <span className="shrink-0 text-white/50">
                    {t("moderation.actions", { count: m.n })}
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-violet-400"
                    style={{ width: `${(m.n / max) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  );
}

function CasesTab({
  guildId,
  sel,
  onPick,
  lang,
  onUndo,
  say,
  onSelect,
}: {
  guildId: string;
  sel: ModCaseRow | null;
  onPick: (c: ModCaseRow) => void;
  lang: string;
  onUndo: (c: ModCaseRow) => Promise<void>;
  say: (ok: boolean, text: string) => void;
  onSelect: (c: ModCaseRow | null) => void;
}) {
  const { t } = useTranslation();
  const [q, setQ] = useState("");
  const [f, setF] = useState<"all" | "warn" | "timeout" | "ban" | "auto">(
    "all",
  );
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{
    rows: ModCaseRow[];
    pages: number;
    total: number;
  } | null>(null);
  const [rev, setRev] = useState(0);

  useEffect(() => {
    let alive = true;
    const h = setTimeout(() => {
      getModCases(guildId, {
        q: q.trim() || undefined,
        action: f !== "all" && f !== "auto" ? f : undefined,
        source: f === "auto" ? "auto" : undefined,
        page,
      })
        .then((d) => alive && setData(d))
        .catch(() => alive && setData({ rows: [], pages: 0, total: 0 }));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(h);
    };
  }, [guildId, q, f, page, rev]);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" />
          <input
            className={cn(fieldCls, "w-full pl-9")}
            placeholder={t("moderation.search")}
            value={q}
            onChange={(e) => (setQ(e.target.value), setPage(0))}
          />
        </div>
        <Seg
          value={f}
          options={(["all", "warn", "timeout", "ban", "auto"] as const).map(
            (v) => ({ v, label: t(`moderation.filter.${v}`) }),
          )}
          onChange={(v) => (setF(v), setPage(0))}
        />
      </div>
      <Section
        title={t("moderation.tab.cases")}
        sub={data ? t("moderation.total", { n: data.total }) : undefined}
      >
        {!data ? (
          <Loader2 className="mx-auto h-5 w-5 animate-spin text-white/40" />
        ) : (
          <CaseTable rows={data.rows} sel={sel} onPick={onPick} lang={lang} />
        )}
        {data && data.pages > 1 && (
          <div className="flex items-center justify-end gap-2 text-sm text-white/60">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
              className="rounded-lg border border-white/10 px-3 py-1 disabled:opacity-30"
            >
              ←
            </button>
            {page + 1} / {data.pages}
            <button
              type="button"
              disabled={page + 1 >= data.pages}
              onClick={() => setPage(page + 1)}
              className="rounded-lg border border-white/10 px-3 py-1 disabled:opacity-30"
            >
              →
            </button>
          </div>
        )}
      </Section>
      {sel && (
        <CaseEditor
          key={sel.id}
          guildId={guildId}
          sel={sel}
          onUndo={onUndo}
          say={say}
          onSelect={onSelect}
          bump={() => setRev((x) => x + 1)}
        />
      )}
    </>
  );
}

function CaseEditor({
  guildId,
  sel,
  onUndo,
  say,
  onSelect,
  bump,
}: {
  guildId: string;
  sel: ModCaseRow;
  onUndo: (c: ModCaseRow) => Promise<void>;
  say: (ok: boolean, text: string) => void;
  onSelect: (c: ModCaseRow | null) => void;
  bump: () => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState(sel.reason);
  const [confirm, setConfirm] = useState(false);
  async function saveReason() {
    if (!reason.trim()) return;
    try {
      const r = await editModCase(guildId, sel.number, reason);
      onSelect({ ...sel, reason: r.reason });
      bump();
      say(true, t("moderation.reasonSaved"));
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error");
    }
  }
  async function remove() {
    try {
      await deleteModCase(guildId, sel.number);
      onSelect(null);
      bump();
      say(true, t("moderation.caseDeleted", { n: sel.number }));
    } catch (e) {
      say(false, e instanceof Error ? e.message : "Error");
    }
  }
  const canUndo =
    sel && !sel.resolved && ["warn", "timeout", "ban"].includes(sel.action);

  return (
    <Section
      title={t("moderation.caseN", { n: sel.number })}
      sub={`@${sel.userTag}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          className={cn(fieldCls, "min-w-[220px] flex-1")}
          value={reason}
          maxLength={400}
          onChange={(e) => setReason(e.target.value)}
          aria-label={t("moderation.col.reason")}
        />
        <button
          type="button"
          disabled={!reason.trim() || reason === sel.reason}
          onClick={() => void saveReason()}
          className="rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
        >
          {t("moderation.saveReason")}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {canUndo && (
          <button
            type="button"
            onClick={() => void onUndo(sel).then(() => bump())}
            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/85 hover:bg-white/10"
          >
            <Undo2 className="h-4 w-4" />
            {t(`moderation.undoAct.${sel.action}`)}
          </button>
        )}
        {!confirm ? (
          <button
            type="button"
            onClick={() => setConfirm(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-red-400/20 px-3 py-2 text-sm text-red-300 hover:bg-red-500/10"
          >
            <Trash2 className="h-4 w-4" />
            {t("moderation.deleteCase")}
          </button>
        ) : (
          <span className="flex flex-wrap items-center gap-2 text-sm text-red-200">
            {t("moderation.deleteConfirm")}
            <button
              type="button"
              onClick={() => void remove()}
              className="rounded-lg bg-red-500/80 px-3 py-1.5 font-semibold text-white"
            >
              {t("moderation.deleteYes")}
            </button>
            <button
              type="button"
              onClick={() => setConfirm(false)}
              className="rounded-lg border border-white/10 px-3 py-1.5 text-white/70"
            >
              {t("moderation.cancel")}
            </button>
          </span>
        )}
      </div>
      <p className="text-xs text-white/40">{t("moderation.caseHint")}</p>
    </Section>
  );
}

function ruleSummary(
  k: AutomodRuleKey,
  r: AutomodRule,
  t: (k: string, o?: Record<string, unknown>) => string,
): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const o = r.opts as Record<string, any>;
  switch (k) {
    case "words":
      return t("moderation.rule.words.sum", {
        n: ((o.words as string[]) ?? []).length,
      });
    case "links":
      return t("moderation.rule.links.sum", {
        list: ((o.allow as string[]) ?? []).slice(0, 3).join(", ") || "—",
      });
    case "spam":
      return t("moderation.rule.spam.sum", { n: o.count, s: o.seconds });
    case "dupes":
      return t("moderation.rule.dupes.sum", { n: o.count, s: o.seconds });
    case "mentions":
      return t("moderation.rule.mentions.sum", { n: o.max });
    case "caps":
      return t("moderation.rule.caps.sum", { p: o.percent, n: o.minLength });
    case "emoji":
      return t("moderation.rule.emoji.sum", { n: o.max });
    case "newacc":
      return t("moderation.rule.newacc.sum", { n: o.days });
    default:
      return t(`moderation.rule.${k}.sum`);
  }
}

function AutomodTab({
  form,
  set,
  setRule,
  presets,
  channels,
  roles,
}: {
  form: ModSettingsWire;
  set: (p: Partial<ModSettingsWire>) => void;
  setRule: (k: AutomodRuleKey, p: Partial<AutomodRule>) => void;
  presets: Record<string, string[]>;
  channels: Channel[];
  roles: GuildRole[];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<AutomodRuleKey | null>(null);
  return (
    <>
      {!form.enabled && (
        <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 px-4 py-2.5 text-sm text-amber-100/90">
          {t("moderation.offBanner")}
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 2xl:grid-cols-2">
        {RULES.map(([k, em]) => {
          const r = form.automod[k];
          if (!r) return null;
          const opts = r.opts as Record<string, unknown>;
          const setOpt = (p: Record<string, unknown>) =>
            setRule(k, { opts: { ...opts, ...p } });
          return (
            <div
              key={k}
              className={cn(
                "space-y-3 rounded-2xl border bg-[#11111c] p-4",
                r.on ? "border-violet-400/25" : "border-white/5",
              )}
            >
              <div className="flex items-start gap-3">
                <span className="text-xl leading-none">{em}</span>
                <div className="min-w-0 flex-1">
                  <b className="block text-sm text-white">
                    {t(`moderation.rule.${k}.name`)}
                  </b>
                  <span className="block text-xs text-white/45">
                    {ruleSummary(k, r, t)}
                  </span>
                </div>
                <Switch
                  checked={r.on}
                  onChange={(on) => setRule(k, { on })}
                  label={t(`moderation.rule.${k}.name`)}
                />
              </div>
              {r.on && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1 text-[11px] text-white/45">
                      <span>{t("moderation.doWhat")}</span>
                      <select
                        className={cn(fieldCls, "w-full py-1.5")}
                        value={r.action}
                        onChange={(e) =>
                          setRule(k, {
                            action: e.target.value as AutomodAction,
                          })
                        }
                      >
                        {AM_ACTIONS.map((a) => (
                          <option key={a} value={a}>
                            {t(`moderation.amAct.${a}`)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1 text-[11px] text-white/45">
                      <span>{t("moderation.weight")}</span>
                      <select
                        className={cn(fieldCls, "w-full py-1.5")}
                        value={r.severity}
                        onChange={(e) =>
                          setRule(k, {
                            severity: e.target.value as ModSeverity,
                          })
                        }
                        disabled={r.action === "delete"}
                      >
                        {SEVS.map((s) => (
                          <option key={s} value={s}>
                            {t(`moderation.sev.${s}`)} ·{" "}
                            {s === "light"
                              ? form.weightLight
                              : s === "medium"
                                ? form.weightMedium
                                : form.weightHeavy}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {k !== "zalgo" && (
                    <button
                      type="button"
                      onClick={() => setOpen(open === k ? null : k)}
                      className="text-xs font-medium text-violet-300 hover:text-violet-200"
                    >
                      {open === k
                        ? t("moderation.hideOpts")
                        : t("moderation.showOpts")}
                    </button>
                  )}
                  {open === k && (
                    <RuleOpts
                      k={k}
                      opts={opts}
                      setOpt={setOpt}
                      presets={presets}
                    />
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
      <Section title={t("moderation.exempt")} sub={t("moderation.exemptSub")}>
        <p className="text-xs text-white/45">{t("moderation.roles")}</p>
        <Chips
          ids={form.exemptRoleIds}
          all={roles}
          onChange={(exemptRoleIds) => set({ exemptRoleIds })}
          prefix="@"
          add={t("moderation.add")}
        />
        <p className="text-xs text-white/45">{t("moderation.channels")}</p>
        <Chips
          ids={form.exemptChannelIds}
          all={channels}
          onChange={(exemptChannelIds) => set({ exemptChannelIds })}
          prefix="#"
          add={t("moderation.add")}
        />
        <p className="text-xs text-white/40">{t("moderation.staffExempt")}</p>
      </Section>
      <p className="rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3 text-xs text-white/55">
        {t("moderation.shieldNote")}
      </p>
    </>
  );
}

function RuleOpts({
  k,
  opts,
  setOpt,
  presets,
}: {
  k: AutomodRuleKey;
  opts: Record<string, unknown>;
  setOpt: (p: Record<string, unknown>) => void;
  presets: Record<string, string[]>;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const n = (key: string, d: number) => Number(opts[key] ?? d);
  const row = (children: ReactNode) => (
    <div className="flex flex-wrap items-center gap-2 text-sm text-white/75">
      {children}
    </div>
  );
  if (k === "words" || k === "links") {
    const key = k === "words" ? "words" : "allow";
    const list = ((opts[key] as string[]) ?? []).slice();
    const addMany = (items: string[]) =>
      setOpt({
        [key]: [
          ...new Set([
            ...list,
            ...items.map((x) => x.trim().toLowerCase()).filter(Boolean),
          ]),
        ],
      });
    return (
      <div className="space-y-2 rounded-xl border border-white/5 bg-black/20 p-3">
        <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
          {list.map((w) => (
            <span
              key={w}
              className="inline-flex items-center gap-1 rounded-full bg-white/5 py-0.5 pl-2 pr-1 text-xs text-white/80"
            >
              {w}
              <button
                type="button"
                aria-label="×"
                onClick={() => setOpt({ [key]: list.filter((x) => x !== w) })}
                className="text-white/40 hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          {!list.length && (
            <span className="text-xs text-white/35">
              {t("moderation.emptyList")}
            </span>
          )}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addMany(draft.split(","));
            setDraft("");
          }}
        >
          <input
            className={cn(fieldCls, "flex-1 py-1.5")}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              k === "words" ? t("moderation.wordsPh") : t("moderation.linksPh")
            }
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-3 text-sm text-white/80 hover:bg-white/5"
          >
            <Plus className="h-3.5 w-3.5" />
            {t("moderation.add")}
          </button>
        </form>
        {k === "words" && (
          <>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/45">
              {t("moderation.presets")}
              {(["en", "uk", "ru"] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => addMany(presets[p] ?? [])}
                  className="rounded-full border border-white/10 px-2 py-0.5 text-white/70 hover:text-white"
                >
                  + {p.toUpperCase()}
                </button>
              ))}
            </div>
            <Toggle
              checked={opts.wildcard !== false}
              onChange={(wildcard) => setOpt({ wildcard })}
              label={t("moderation.wildcard")}
            />
          </>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-white/5 bg-black/20 p-3">
      {k === "invites" && (
        <Toggle
          checked={opts.allowOwn !== false}
          onChange={(allowOwn) => setOpt({ allowOwn })}
          label={t("moderation.allowOwn")}
        />
      )}
      {(k === "spam" || k === "dupes") &&
        row(
          <>
            <Num
              value={n("count", k === "spam" ? 6 : 3)}
              min={2}
              max={30}
              label="count"
              onChange={(count) => setOpt({ count })}
            />
            {t(k === "spam" ? "moderation.msgsIn" : "moderation.sameIn")}
            <Num
              value={n("seconds", k === "spam" ? 5 : 30)}
              min={2}
              max={600}
              label="seconds"
              onChange={(seconds) => setOpt({ seconds })}
            />
            {t("moderation.sec")}
          </>,
        )}
      {k === "mentions" &&
        row(
          <>
            {t("moderation.fromMentions")}{" "}
            <Num
              value={n("max", 6)}
              min={2}
              max={50}
              label="max"
              onChange={(max) => setOpt({ max })}
            />
          </>,
        )}
      {k === "emoji" &&
        row(
          <>
            {t("moderation.moreEmoji")}{" "}
            <Num
              value={n("max", 12)}
              min={2}
              max={100}
              label="max"
              onChange={(max) => setOpt({ max })}
            />
          </>,
        )}
      {k === "caps" &&
        row(
          <>
            <Num
              value={n("percent", 70)}
              min={30}
              max={100}
              label="percent"
              onChange={(percent) => setOpt({ percent })}
            />
            {t("moderation.capsFrom")}
            <Num
              value={n("minLength", 12)}
              min={4}
              max={200}
              label="min"
              onChange={(minLength) => setOpt({ minLength })}
            />
            {t("moderation.chars")}
          </>,
        )}
      {k === "newacc" && (
        <>
          {row(
            <>
              {t("moderation.accYounger")}
              <Num
                value={n("days", 3)}
                min={1}
                max={90}
                label="days"
                onChange={(days) => setOpt({ days })}
              />
              {t("moderation.daysWord")}
            </>,
          )}
          <Toggle
            checked={opts.blockLinks !== false}
            onChange={(blockLinks) => setOpt({ blockLinks })}
            label={t("moderation.onlyLinks")}
          />
        </>
      )}
    </div>
  );
}

function LadderTab({
  form,
  set,
}: {
  form: ModSettingsWire;
  set: (p: Partial<ModSettingsWire>) => void;
}) {
  const { t } = useTranslation();
  const ladder = form.ladder;
  const setStep = (i: number, p: Partial<LadderStep>) =>
    set({ ladder: ladder.map((s, j) => (j === i ? { ...s, ...p } : s)) });
  const sorted = [...ladder].sort((a, b) => a.points - b.points);
  const ex = form.weightMedium * 2;
  const hit = sorted.filter((s) => s.points <= ex).at(-1);
  return (
    <>
      <Section title={t("moderation.points")} sub={t("moderation.pointsSub")}>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {SEVS.map((s) => {
            const key =
              s === "light"
                ? "weightLight"
                : s === "medium"
                  ? "weightMedium"
                  : "weightHeavy";
            return (
              <div
                key={s}
                className="space-y-1.5 rounded-xl border border-white/5 bg-black/20 p-3"
              >
                <b className="block text-sm text-white">
                  {t(`moderation.sev.${s}`)}
                </b>
                <span className="block text-xs text-white/45">
                  {t(`moderation.sevEx.${s}`)}
                </span>
                <div className="flex items-center gap-2 text-xs text-white/50">
                  <Num
                    value={form[key]}
                    min={0}
                    max={50}
                    label={t(`moderation.sev.${s}`)}
                    onChange={(v) =>
                      set({ [key]: v } as Partial<ModSettingsWire>)
                    }
                  />
                  {t("moderation.pts")}
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-white/75">
          {t("moderation.decay1")}
          <Num
            value={form.decayDays}
            min={0}
            max={365}
            label={t("moderation.decay1")}
            onChange={(decayDays) => set({ decayDays })}
          />
          {t("moderation.decay2")}
        </div>
        <p className="text-xs text-white/40">{t("moderation.decayHint")}</p>
      </Section>
      <Section title={t("moderation.ladder")} sub={t("moderation.ladderSub")}>
        <div className="space-y-2">
          {ladder.map((s, i) => (
            <div
              key={i}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-white/5 bg-black/20 p-2.5 text-sm text-white/75"
            >
              <span className="grid h-6 w-6 place-items-center rounded-full bg-violet-500/25 text-xs font-bold text-violet-100">
                {i + 1}
              </span>
              {t("moderation.from")}
              <Num
                value={s.points}
                min={1}
                max={500}
                label={t("moderation.pts")}
                onChange={(points) => setStep(i, { points })}
              />
              {t("moderation.ptsArrow")}
              <select
                className={cn(fieldCls, "w-32 py-1.5")}
                value={s.action}
                onChange={(e) =>
                  setStep(i, {
                    action: e.target.value as LadderStep["action"],
                    minutes:
                      e.target.value === "kick"
                        ? 0
                        : e.target.value === "ban"
                          ? 0
                          : 60,
                  })
                }
              >
                {(["timeout", "kick", "ban"] as const).map((a) => (
                  <option key={a} value={a}>
                    {t(`moderation.act.${a}`)}
                  </option>
                ))}
              </select>
              {s.action !== "kick" && (
                <select
                  className={cn(fieldCls, "w-32 py-1.5")}
                  value={s.minutes}
                  onChange={(e) =>
                    setStep(i, { minutes: Number(e.target.value) })
                  }
                >
                  {(s.action === "ban" ? BAN_MIN : LADDER_MIN).map((m) => (
                    <option key={m} value={m}>
                      {fmtMin(m, t)}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                aria-label={t("moderation.remove")}
                onClick={() =>
                  set({ ladder: ladder.filter((_, j) => j !== i) })
                }
                className="ml-auto rounded-lg p-1.5 text-white/40 hover:bg-white/5 hover:text-red-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
        {ladder.length < 8 && (
          <button
            type="button"
            onClick={() =>
              set({
                ladder: [
                  ...ladder,
                  {
                    points: (sorted.at(-1)?.points ?? 0) + 3,
                    action: "timeout",
                    minutes: 1440,
                  },
                ],
              })
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-white/15 px-3 py-2 text-sm text-white/70 hover:border-white/30"
          >
            <Plus className="h-4 w-4" />
            {t("moderation.addStep")}
          </button>
        )}
        <p className="text-xs text-white/50">
          {t("moderation.ladderExample", {
            n: ex,
            act: hit
              ? `${t(`moderation.act.${hit.action}`)}${hit.action !== "kick" ? " " + fmtMin(hit.minutes, t) : ""}`
              : t("moderation.nothing"),
          })}
        </p>
      </Section>
    </>
  );
}

function ReportsTab({
  form,
  set,
  channels,
  roles,
  reports,
  appeals,
  lang,
  onReport,
}: {
  form: ModSettingsWire;
  set: (p: Partial<ModSettingsWire>) => void;
  channels: Channel[];
  roles: GuildRole[];
  reports: ModReportRow[];
  appeals: ModAppealRow[];
  lang: string;
  onReport: () => void;
}) {
  const { t } = useTranslation();
  const st = (s: string) => (
    <span
      className={cn(
        "rounded-md px-1.5 py-0.5 text-[11px] font-semibold",
        s === "open"
          ? "bg-amber-300/15 text-amber-200"
          : s === "actioned" || s === "accepted"
            ? "bg-emerald-400/15 text-emerald-200"
            : "bg-white/10 text-white/50",
      )}
    >
      {t(`moderation.status.${s}`)}
    </span>
  );
  return (
    <>
      <Section
        title={t("moderation.reportsTitle")}
        sub={t("moderation.reportsSub")}
      >
        <Toggle
          checked={form.reportsEnabled}
          onChange={(reportsEnabled) => set({ reportsEnabled })}
          label={t("moderation.reportsOn")}
        />
        {form.reportsEnabled && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="space-y-1 text-[11px] text-white/45">
              <span>{t("moderation.whereReports")}</span>
              <Pick
                value={form.reportsChannelId}
                onChange={(reportsChannelId) => set({ reportsChannelId })}
                options={channels.map((c) => ({
                  id: c.id,
                  name: `# ${c.name}`,
                }))}
                none={t("moderation.pickChannel")}
                label={t("moderation.whereReports")}
                w="w-full"
              />
            </label>
            <label className="space-y-1 text-[11px] text-white/45">
              <span>{t("moderation.ping")}</span>
              <Pick
                value={form.reportsPingRoleId}
                onChange={(reportsPingRoleId) => set({ reportsPingRoleId })}
                options={roles.map((r) => ({ id: r.id, name: `@${r.name}` }))}
                none={t("moderation.noPing")}
                label={t("moderation.ping")}
                w="w-full"
              />
            </label>
          </div>
        )}
      </Section>
      <Section title={t("moderation.queue")} sub={t("moderation.queueSub")}>
        {reports.length === 0 ? (
          <p className="text-sm text-white/45">{t("moderation.noReports")}</p>
        ) : (
          <div className="space-y-2">
            {reports.slice(0, 20).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={onReport}
                className="block w-full rounded-xl border border-white/5 bg-black/20 p-3 text-left text-sm hover:border-white/15"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-white">@{r.reporterTag}</b>
                  <span className="text-white/55">
                    {t("moderation.reported", { who: r.targetTag })}
                  </span>
                  <span className="text-xs text-white/35">
                    · {ago(r.createdAt, lang)}
                  </span>
                  <span className="ml-auto">{st(r.status)}</span>
                </div>
                <p className="mt-1.5 truncate border-l-2 border-white/15 pl-2 text-white/65">
                  {r.content || "—"}
                </p>
                {r.handledBy && (
                  <p className="mt-1 text-xs text-white/40">{r.handledBy}</p>
                )}
              </button>
            ))}
          </div>
        )}
      </Section>
      <Section
        title={t("moderation.appealsTitle")}
        sub={t("moderation.appealsSub")}
      >
        <Toggle
          checked={form.appealsEnabled}
          onChange={(appealsEnabled) => set({ appealsEnabled })}
          label={t("moderation.appealsOn")}
        />
        {form.appealsEnabled && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="space-y-1 text-[11px] text-white/45">
              <span>{t("moderation.whereAppeals")}</span>
              <Pick
                value={form.appealsChannelId}
                onChange={(appealsChannelId) => set({ appealsChannelId })}
                options={channels.map((c) => ({
                  id: c.id,
                  name: `# ${c.name}`,
                }))}
                none={t("moderation.pickChannel")}
                label={t("moderation.whereAppeals")}
                w="w-full"
              />
            </label>
            <label className="space-y-1 text-[11px] text-white/45">
              <span>{t("moderation.appealAfter")}</span>
              <select
                className={cn(fieldCls, "w-full py-1.5")}
                value={form.appealDelayHours}
                onChange={(e) =>
                  set({ appealDelayHours: Number(e.target.value) })
                }
              >
                {[0, 24, 72, 168].map((h) => (
                  <option key={h} value={h}>
                    {h === 0 ? t("moderation.rightAway") : fmtMin(h * 60, t)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <p className="text-xs text-white/40">{t("moderation.appealsHint")}</p>
        {appeals.length > 0 && (
          <div className="space-y-2">
            {appeals.slice(0, 10).map((a) => (
              <div
                key={a.id}
                className="rounded-xl border border-white/5 bg-black/20 p-3 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <b className="text-white">@{a.userTag}</b>
                  {a.caseNumber && (
                    <span className="font-mono text-xs text-white/45">
                      #{a.caseNumber}
                    </span>
                  )}
                  <span className="text-xs text-white/35">
                    · {ago(a.createdAt, lang)}
                  </span>
                  <span className="ml-auto">{st(a.status)}</span>
                </div>
                <p className="mt-1.5 line-clamp-2 text-white/65">{a.text}</p>
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  );
}

function SettingsTab({
  form,
  set,
  channels,
  roles,
  onDm,
}: {
  form: ModSettingsWire;
  set: (p: Partial<ModSettingsWire>) => void;
  channels: Channel[];
  roles: GuildRole[];
  onDm: () => void;
}) {
  const { t } = useTranslation();
  const ta = useRef<HTMLTextAreaElement | null>(null);
  const [reason, setReason] = useState("");
  const dm = form.dmTemplate ?? DEFAULT_DM;
  function insert(v: string) {
    const el = ta.current;
    const at = el ? el.selectionStart : dm.length;
    set({ dmTemplate: dm.slice(0, at) + v + dm.slice(at) });
  }
  return (
    <>
      <Section title={t("moderation.logTitle")}>
        <Pick
          value={form.logChannelId}
          onChange={(logChannelId) => set({ logChannelId })}
          options={channels.map((c) => ({ id: c.id, name: `# ${c.name}` }))}
          none={t("moderation.pickChannel")}
          label={t("moderation.logTitle")}
        />
        <p className="text-xs text-white/40">{t("moderation.logHint")}</p>
      </Section>
      <Section title={t("moderation.whoTitle")}>
        <p className="text-xs text-white/45">{t("moderation.modsHint")}</p>
        <Chips
          ids={form.modRoleIds}
          all={roles}
          onChange={(modRoleIds) => set({ modRoleIds })}
          prefix="@"
          add={t("moderation.add")}
        />
        <p className="text-xs text-white/45">{t("moderation.adminsHint")}</p>
        <Chips
          ids={form.adminRoleIds}
          all={roles}
          onChange={(adminRoleIds) => set({ adminRoleIds })}
          prefix="@"
          add={t("moderation.add")}
        />
        <p className="text-xs text-white/40">{t("moderation.hierarchy")}</p>
      </Section>
      <Section
        title={t("moderation.dmTitle")}
        sub={t("moderation.dmSub")}
        onClick={onDm}
      >
        <Toggle
          checked={form.dmEnabled}
          onChange={(dmEnabled) => set({ dmEnabled })}
          label={t("moderation.dmOn")}
        />
        {form.dmEnabled && (
          <>
            <textarea
              ref={ta}
              className={cn(fieldCls, "h-20 w-full resize-y")}
              value={dm}
              maxLength={1500}
              onChange={(e) => set({ dmTemplate: e.target.value })}
              aria-label={t("moderation.dmTitle")}
            />
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-white/45">
              {t("moderation.insert")}
              {VARS.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => insert(v)}
                  className="rounded-md bg-violet-500/15 px-1.5 py-0.5 font-mono text-violet-200 hover:bg-violet-500/25"
                >
                  {v}
                </button>
              ))}
            </div>
          </>
        )}
      </Section>
      <Section title={t("moderation.reasons")} sub={t("moderation.reasonsSub")}>
        <div className="flex flex-wrap gap-1.5">
          {form.reasons.map((r) => (
            <span
              key={r}
              className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/5 py-0.5 pl-2.5 pr-1 text-xs text-white/85"
            >
              {r}
              <button
                type="button"
                aria-label="×"
                onClick={() =>
                  set({ reasons: form.reasons.filter((x) => x !== r) })
                }
                className="text-white/40 hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = reason.trim();
            if (v && !form.reasons.includes(v) && form.reasons.length < 25)
              set({ reasons: [...form.reasons, v] });
            setReason("");
          }}
        >
          <input
            className={cn(fieldCls, "flex-1 py-1.5")}
            value={reason}
            maxLength={100}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t("moderation.reasonPh")}
          />
          <button
            type="submit"
            className="rounded-lg border border-white/10 px-3 text-sm text-white/80 hover:bg-white/5"
          >
            {t("moderation.add")}
          </button>
        </form>
      </Section>
      <Section title={t("moderation.commands")}>
        <div className="flex flex-wrap gap-1.5">
          {[
            "/warn",
            "/timeout",
            "/untimeout",
            "/kick",
            "/ban",
            "/unban",
            "/softban",
            "/clear",
            "/slowmode",
            "/lock",
            "/unlock",
            "/case",
            "/cases",
            "/note",
            "/modinfo",
          ].map((c) => (
            <code
              key={c}
              className="rounded-md bg-black/40 px-2 py-0.5 text-xs text-white/80"
            >
              {c}
            </code>
          ))}
        </div>
        <p className="text-xs text-white/40">{t("moderation.commandsHint")}</p>
      </Section>
    </>
  );
}

// ── Discord preview ───────────────────────────────────────

function Preview({
  pv,
  setPv,
  form,
  sel,
  dossier,
  logName,
  reportsName,
  pingRole,
  report,
  lang,
}: {
  pv: Pv;
  setPv: (p: Pv) => void;
  form: ModSettingsWire;
  sel: ModCaseRow | null;
  dossier: ModDossier | null;
  logName?: string;
  reportsName?: string;
  pingRole?: string;
  report: ModReportRow | null;
  lang: string;
}) {
  const { t } = useTranslation();
  const sample: ModCaseRow = useMemo(
    () => ({
      id: "x",
      number: 1,
      userId: "0",
      userTag: "nebula_fox",
      modId: "1",
      modTag: "Sky Warden",
      action: "timeout",
      reason: "Spam",
      minutes: 60,
      points: 2,
      evidence: "buy cheap followers here!!!",
      source: "command",
      expiresAt: null,
      resolved: false,
      createdAt: new Date().toISOString(),
    }),
    [],
  );
  const c = sel ?? sample;
  const where =
    pv === "log"
      ? `# ${logName ?? "mod-log"}`
      : pv === "dossier"
        ? `/modinfo @${dossier?.tag ?? c.userTag}`
        : pv === "dm"
          ? t("moderation.pv.dms")
          : `# ${reportsName ?? "reports"}`;
  const dmText = (form.dmTemplate ?? DEFAULT_DM)
    .replaceAll("{action}", "timeout (1h)")
    .replaceAll("{server}", "Cloud Nine")
    .replaceAll("{reason}", "Spam")
    .replaceAll("{duration}", "1h")
    .replaceAll("{case}", "#1");
  const btn = (s: string) => (
    <span
      key={s}
      className="rounded px-2.5 py-1 text-[13px] font-medium"
      style={{ background: "#4e5058", color: "#fff" }}
    >
      {s}
    </span>
  );
  const ladderTop = Math.max(
    1,
    ...(dossier?.ladder ?? form.ladder).map((s) => s.points),
  );
  const pts = dossier?.points ?? 0;
  return (
    <>
      <p className="text-sm font-semibold text-white">
        {t("moderation.pv.title")}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {(["log", "dossier", "dm", "report"] as Pv[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setPv(k)}
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs font-medium",
              pv === k
                ? "border-violet-400 bg-violet-500/25 text-white"
                : "border-white/10 text-white/60 hover:text-white",
            )}
          >
            {t(`moderation.pv.${k}`)}
          </button>
        ))}
      </div>
      <div
        className="rounded-2xl p-4"
        style={{
          background: "#313338",
          border: "1px solid #1e1f22",
          fontFamily: "'gg sans','Noto Sans',system-ui,'Segoe UI',sans-serif",
        }}
      >
        <div
          className="mb-3 truncate pb-2.5 text-[13px] font-semibold"
          style={{ color: "#949ba4", borderBottom: "1px solid #3f4147" }}
        >
          {where}
        </div>
        <div className="flex gap-3">
          <img
            src={BOT_AVATAR}
            alt="Level UP"
            className="h-10 w-10 shrink-0 rounded-full object-cover"
          />
          <div className="min-w-0 flex-1 space-y-2">
            <div
              className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold"
              style={{ color: "#f2f3f5" }}
            >
              Level UP
              <span
                className="rounded px-1 text-[10px] font-bold"
                style={{ background: "#5865f2", color: "#fff" }}
              >
                APP
              </span>
            </div>
            {pv === "log" && (
              <>
                <div
                  className="rounded-[4px] p-3 text-[13px]"
                  style={{
                    background: "#2b2d31",
                    borderLeft: `4px solid ${ACT_COLOR[c.action]}`,
                    color: "#dbdee1",
                  }}
                >
                  <b className="block text-[12px]" style={{ color: "#f2f3f5" }}>
                    CASE #{c.number} · {t(`moderation.act.${c.action}`)}
                    {c.minutes ? ` · ${fmtMin(c.minutes, t)}` : ""}
                  </b>
                  <p className="mt-1.5">
                    <b>{t("moderation.pv.member")}</b>{" "}
                    <span style={{ color: "#c9cdfb" }}>@{c.userTag}</span>
                  </p>
                  <p>
                    <b>{t("moderation.pv.reason")}</b> {c.reason}
                  </p>
                  {c.evidence && (
                    <p
                      className="mt-1.5 truncate border-l-2 pl-2"
                      style={{ borderColor: "#4e5058" }}
                    >
                      {c.evidence}
                    </p>
                  )}
                  {c.resolved && (
                    <p
                      className="mt-1.5 text-[12px]"
                      style={{ color: "#949ba4" }}
                    >
                      {t("moderation.pv.reverted")}
                    </p>
                  )}
                  <p className="mt-2 text-[11px]" style={{ color: "#949ba4" }}>
                    {c.modId ? `🛡 ${c.modTag}` : `🤖 ${c.modTag}`} · {pts} pts ·{" "}
                    {ago(c.createdAt, lang)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {!c.resolved &&
                    ["warn", "timeout", "ban"].includes(c.action) &&
                    btn("↩️ Undo")}
                  {!c.resolved && c.action === "timeout" && btn("⏱️ +1 day")}
                  {btn("📂 Dossier")}
                </div>
              </>
            )}
            {pv === "dossier" && (
              <div
                className="rounded-[4px] p-3 text-[13px]"
                style={{
                  background: "#2b2d31",
                  borderLeft: `4px solid ${dossier?.risk === "high" ? "#ff6b8b" : dossier?.risk === "medium" ? "#ffb58a" : "#8ddac5"}`,
                  color: "#dbdee1",
                }}
              >
                <b className="block" style={{ color: "#f2f3f5" }}>
                  Dossier · {dossier?.tag ?? c.userTag}
                </b>
                <div className="mt-2 grid grid-cols-3 gap-2 text-[12px]">
                  <div>
                    <span style={{ color: "#949ba4" }}>
                      {t("moderation.pv.risk")}
                    </span>
                    <b className="block">
                      {t(`moderation.risk.${dossier?.risk ?? "low"}`)}
                    </b>
                  </div>
                  <div>
                    <span style={{ color: "#949ba4" }}>
                      {t("moderation.pv.points")}
                    </span>
                    <b className="block">{pts}</b>
                  </div>
                  <div>
                    <span style={{ color: "#949ba4" }}>
                      {t("moderation.pv.next")}
                    </span>
                    <b className="block">
                      {dossier?.next
                        ? t("moderation.pv.inPts", {
                            n: dossier.next.points - pts,
                          })
                        : "—"}
                    </b>
                  </div>
                </div>
                <div
                  className="relative mt-3 h-1.5 rounded-full"
                  style={{ background: "#4e5058" }}
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.min(100, (pts / ladderTop) * 100)}%`,
                      background: "#b4a6ff",
                    }}
                  />
                  {(dossier?.ladder ?? form.ladder).map((s, i) => (
                    <i
                      key={i}
                      className="absolute -top-0.5 h-2.5 w-0.5 rounded"
                      style={{
                        left: `${(s.points / ladderTop) * 100}%`,
                        background: "#f2f3f5",
                      }}
                    />
                  ))}
                </div>
                <div className="mt-3 space-y-1">
                  {(dossier?.cases ?? [c]).slice(0, 6).map((x) => (
                    <p
                      key={x.id}
                      className="flex items-center gap-2 truncate text-[12px]"
                    >
                      <Badge a={x.action} />
                      <span className="truncate">{x.reason}</span>
                      <span
                        className="ml-auto shrink-0"
                        style={{ color: "#949ba4" }}
                      >
                        {ago(x.createdAt, lang)}
                      </span>
                    </p>
                  ))}
                </div>
              </div>
            )}
            {pv === "dm" && (
              <>
                <p
                  className="whitespace-pre-wrap text-[14px]"
                  style={{ color: "#dbdee1" }}
                  dangerouslySetInnerHTML={{ __html: escapeMd(dmText) }}
                />
                {form.appealsEnabled && (
                  <div className="flex flex-wrap gap-1.5">
                    {btn("✋ Appeal")}
                  </div>
                )}
                {!form.dmEnabled && (
                  <p className="text-[12px]" style={{ color: "#f0b232" }}>
                    {t("moderation.pv.dmOff")}
                  </p>
                )}
              </>
            )}
            {pv === "report" && (
              <>
                {pingRole && (
                  <p className="text-[14px]" style={{ color: "#c9cdfb" }}>
                    @{pingRole}
                  </p>
                )}
                <div
                  className="rounded-[4px] p-3 text-[13px]"
                  style={{
                    background: "#2b2d31",
                    borderLeft: "4px solid #ffb58a",
                    color: "#dbdee1",
                  }}
                >
                  <b className="block text-[12px]" style={{ color: "#f2f3f5" }}>
                    🚩 Message report
                  </b>
                  <p className="mt-1.5">
                    <b>Author:</b>{" "}
                    <span style={{ color: "#c9cdfb" }}>
                      @{report?.targetTag ?? "nebula_fox"}
                    </span>
                  </p>
                  <p
                    className="mt-1 truncate border-l-2 pl-2"
                    style={{ borderColor: "#4e5058" }}
                  >
                    {report?.content ??
                      "buy cheap followers here!!! discord.gg/xxxx"}
                  </p>
                  <p className="mt-2 text-[11px]" style={{ color: "#949ba4" }}>
                    Reported by {report?.reporterTag ?? "pixel_moth"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span
                    className="rounded px-2.5 py-1 text-[13px] font-medium"
                    style={{ background: "#da373c", color: "#fff" }}
                  >
                    Delete + warn
                  </span>
                  {btn("Timeout 1h")}
                  {btn("Dismiss")}
                </div>
                {!form.reportsEnabled && (
                  <p className="text-[12px]" style={{ color: "#f0b232" }}>
                    {t("moderation.pv.reportsOff")}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      <p className="text-xs leading-relaxed text-white/45">
        {t(`moderation.pv.hint.${pv}`)}
      </p>
      {!sel && pv === "log" && (
        <p className="text-[11px] text-white/35">{t("moderation.pv.sample")}</p>
      )}
    </>
  );
}

function escapeMd(s: string): string {
  return s
    .replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!,
    )
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
}
