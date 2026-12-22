import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Camera,
  Check,
  Loader2,
  Lock,
  RotateCcw,
  Search,
  Shield,
  Undo2,
  Unlock,
  Wand2,
  X,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  ApiError,
  addSecurityWhitelist,
  applySecurityPreset,
  getChannels,
  getGuildRoles,
  getRestoreProgress,
  getSecurityOverview,
  getSecurityWhitelist,
  listNukeIncidents,
  listQuarantine,
  listSnapshots,
  previewSnapshot,
  removeSecurityWhitelist,
  resolveQuarantine,
  restoreNukeIncident,
  restoreSnapshot,
  searchGuildMembers,
  setPanicMode,
  setupQuarantine,
  takeSnapshot,
  updateSecuritySettings,
  type Channel,
  type GuildMemberHit,
  type GuildRole,
  type NukeIncidentRow,
  type QuarantineRow,
  type RestoreProgressWire,
  type SecurityOverview,
  type SecuritySettingsWire,
  type SnapshotPreview,
  type SnapshotRow,
  type WhitelistEntry,
} from "@/lib/api";
import { useCurrentGuildId } from "@/lib/use-current-guild-id";
import { usePremium } from "@/contexts/premium-context";
import { PremiumChip, usePremiumModal } from "@/components/premium";
import { cn } from "@/lib/utils";
import { HelpLink } from "@/components/help-link";

/**
 * Security page. Four tabs: overview (presets, Panic Mode options), protection
 * rules (new accounts, raids, nukes, stream shield), quarantine + trusted
 * list, and recovery (server snapshots, roles taken by anti-nuke). The Panic
 * button and a protection status list stay in the right column on every tab.
 * Rule settings go through one Save bar (one PUT with the changed fields);
 * presets, panic, quarantine, trusted list and snapshots act immediately.
 */

type Tab = "overview" | "rules" | "people" | "restore";
const HELP_TAB: Record<Tab, string> = {
  overview: "security#start",
  rules: "security#rules",
  people: "security#quarantine",
  restore: "security#restore",
};
type Preset = "relaxed" | "standard" | "strict";
type AgeAct = SecuritySettingsWire["ageFilterAction"];
type RaidAct = SecuritySettingsWire["antiRaidAction"];
type NukeAct = SecuritySettingsWire["antiNukeAction"];

type Form = {
  ageOn: boolean;
  ageDays: number;
  ageAct: AgeAct;
  ageMsg: string;
  raidAct: RaidAct;
  raidAuto: boolean;
  nukeAct: NukeAct;
  shieldOn: boolean;
  shieldPost: boolean;
  shieldCh: string | null;
  shieldSlowOn: boolean;
  shieldSlowSec: number;
  shieldSlowChs: string[];
  shieldAgeOn: boolean;
  shieldAgeDays: number;
  shieldModX2: boolean;
  shieldNewLinksOn: boolean;
  shieldNewLinksH: number;
  panicSlowOn: boolean;
  panicSlowSec: number;
  panelCh: string | null;
};

const AGE_DAYS = [3, 7, 14, 30];
const PRESETS: Preset[] = ["relaxed", "standard", "strict"];
const PRESET_ICON: Record<Preset, string> = {
  relaxed: "🌿",
  standard: "🛡️",
  strict: "🔒",
};
const fieldCls =
  "rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-sm text-white outline-none focus:border-amber-300/60 disabled:opacity-50";
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const isText = (c: Channel) => c.type === 0 || c.type === 5;

function formOf(s: SecuritySettingsWire): Form {
  return {
    ageOn: s.ageFilterEnabled,
    ageDays: s.ageFilterMinDays,
    ageAct: s.ageFilterAction,
    ageMsg: s.ageFilterKickMessage ?? "",
    raidAct: s.antiRaidAction,
    raidAuto: s.antiRaidAutoPanic,
    nukeAct: s.antiNukeAction,
    shieldOn: s.shieldEnabled,
    shieldPost: s.shieldPostAnnouncements,
    shieldCh: s.shieldChannelId,
    shieldSlowOn: s.shieldSlowmodeEnabled,
    shieldSlowSec: s.shieldSlowmodeSeconds,
    shieldSlowChs: s.shieldSlowmodeChannels ?? [],
    shieldAgeOn: s.shieldAgeFilterEnabled,
    shieldAgeDays: s.shieldAgeFilterDays,
    shieldModX2: !!s.shieldModDoubleWeight,
    shieldNewLinksOn: (s.shieldNewcomerLinksHours ?? 0) > 0,
    shieldNewLinksH:
      (s.shieldNewcomerLinksHours ?? 0) > 0 ? s.shieldNewcomerLinksHours! : 24,
    panicSlowOn: s.panicSlowmodeEnabled,
    panicSlowSec: s.panicSlowmodeSeconds,
    panelCh: s.panelChannelId,
  };
}

/** Only the fields that differ, in the wire format. */
function patchOf(f: Form, b: Form): Partial<SecuritySettingsWire> {
  const p: Partial<SecuritySettingsWire> = {};
  if (f.ageOn !== b.ageOn) p.ageFilterEnabled = f.ageOn;
  if (f.ageDays !== b.ageDays) p.ageFilterMinDays = f.ageDays;
  if (f.ageAct !== b.ageAct) p.ageFilterAction = f.ageAct;
  if (f.ageMsg !== b.ageMsg) p.ageFilterKickMessage = f.ageMsg.trim() || null;
  if (f.raidAct !== b.raidAct) p.antiRaidAction = f.raidAct;
  if (f.raidAuto !== b.raidAuto) p.antiRaidAutoPanic = f.raidAuto;
  if (f.nukeAct !== b.nukeAct) p.antiNukeAction = f.nukeAct;
  if (f.shieldOn !== b.shieldOn) p.shieldEnabled = f.shieldOn;
  if (f.shieldPost !== b.shieldPost) p.shieldPostAnnouncements = f.shieldPost;
  if (f.shieldCh !== b.shieldCh) p.shieldChannelId = f.shieldCh;
  if (f.shieldSlowOn !== b.shieldSlowOn)
    p.shieldSlowmodeEnabled = f.shieldSlowOn;
  if (f.shieldSlowSec !== b.shieldSlowSec)
    p.shieldSlowmodeSeconds = f.shieldSlowSec;
  if (!same(f.shieldSlowChs, b.shieldSlowChs))
    p.shieldSlowmodeChannels = f.shieldSlowChs;
  if (f.shieldAgeOn !== b.shieldAgeOn) p.shieldAgeFilterEnabled = f.shieldAgeOn;
  if (f.shieldAgeDays !== b.shieldAgeDays)
    p.shieldAgeFilterDays = f.shieldAgeDays;
  if (f.shieldModX2 !== b.shieldModX2) p.shieldModDoubleWeight = f.shieldModX2;
  if (
    f.shieldNewLinksOn !== b.shieldNewLinksOn ||
    (f.shieldNewLinksOn && f.shieldNewLinksH !== b.shieldNewLinksH)
  )
    p.shieldNewcomerLinksHours = f.shieldNewLinksOn ? f.shieldNewLinksH : 0;
  if (f.panicSlowOn !== b.panicSlowOn) p.panicSlowmodeEnabled = f.panicSlowOn;
  if (f.panicSlowSec !== b.panicSlowSec)
    p.panicSlowmodeSeconds = f.panicSlowSec;
  if (f.panelCh !== b.panelCh) p.panelChannelId = f.panelCh;
  return p;
}

/** Mirrors SecurityService.applyPreset(): free servers get only the free fields. */
function presetForm(f: Form, p: Preset, premium: boolean): Form {
  const n = { ...f };
  if (p === "relaxed") {
    n.ageOn = false;
    n.panicSlowOn = false;
    if (premium)
      Object.assign(n, { raidAct: "alert", nukeAct: "alert", raidAuto: false });
  } else if (p === "standard") {
    Object.assign(n, {
      ageOn: true,
      ageDays: 7,
      ageAct: "alert",
      panicSlowOn: false,
    });
    if (premium)
      Object.assign(n, {
        raidAct: "quarantine",
        nukeAct: "strip",
        raidAuto: false,
      });
  } else {
    Object.assign(n, {
      ageOn: true,
      ageDays: 14,
      ageAct: premium ? "quarantine" : "alert",
      panicSlowOn: true,
    });
    if (premium)
      Object.assign(n, {
        raidAct: "ban",
        nukeAct: "strip_quarantine",
        raidAuto: true,
      });
  }
  return n;
}

function inRange(v: number, min: number, max: number) {
  return Number.isInteger(v) && v >= min && v <= max;
}

export function SecurityPage() {
  const { t, i18n } = useTranslation();
  const guildId = useCurrentGuildId();
  const { premium: planPremium } = usePremium();
  const openPremium = usePremiumModal();
  const [tab, setTab] = useState<Tab>("overview");
  const [ov, setOv] = useState<SecurityOverview | null>(null);
  const [base, setBase] = useState<Form | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [roles, setRoles] = useState<GuildRole[]>([]);
  const [snaps, setSnaps] = useState<SnapshotRow[] | null>(null);
  const [qRows, setQRows] = useState<QuarantineRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  const premium = ov?.premium ?? planPremium;

  const say = useCallback((ok: boolean, text: string) => {
    setFlash({ ok, text });
    if (ok)
      window.setTimeout(
        () => setFlash((x) => (x?.text === text ? null : x)),
        3500,
      );
  }, []);

  const loadSnaps = useCallback(() => {
    if (!guildId) return;
    listSnapshots(guildId)
      .then(setSnaps)
      .catch(() => setSnaps([]));
  }, [guildId]);
  const loadQuarantine = useCallback(() => {
    if (!guildId) return;
    listQuarantine(guildId)
      .then(setQRows)
      .catch(() => setQRows([]));
  }, [guildId]);

  const load = useCallback(
    async (keepForm = false) => {
      if (!guildId) return;
      try {
        const [o, c, r] = await Promise.all([
          getSecurityOverview(guildId),
          getChannels(guildId).catch(() => [] as Channel[]),
          getGuildRoles(guildId).catch(() => [] as GuildRole[]),
        ]);
        setOv(o);
        setChannels(c);
        setRoles(r);
        const f = formOf(o.settings);
        setBase(f);
        if (!keepForm) setForm(f);
        setError(null);
      } catch (e) {
        if (e instanceof ApiError && (e.status === 401 || e.status === 403))
          setError(t("common.noAccess"));
        else
          setError(e instanceof Error ? e.message : t("security.v2.loadError"));
      } finally {
        setLoading(false);
      }
    },
    [guildId, t],
  );

  useEffect(() => {
    setLoading(true);
    setTab("overview");
    void load();
    loadSnaps();
    loadQuarantine();
  }, [load, loadSnaps, loadQuarantine]);

  if (!guildId) {
    return (
      <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <p className="text-white/60">{t("common.selectServer")}</p>
      </div>
    );
  }

  const f = form;
  const b = base;
  const dirty = Boolean(f && b && !same(f, b));
  const textChannels = channels.filter(isText);
  const set = (p: Partial<Form>) => {
    setForm((x) => (x ? { ...x, ...p } : x));
    setFlash((x) => (x?.ok ? null : x));
  };

  async function save() {
    if (!f || !b || !guildId) return;
    const problems: string[] = [];
    if (f.panicSlowOn && !inRange(f.panicSlowSec, 1, 21600))
      problems.push(t("security.v2.err.panicSlow"));
    if (f.shieldOn && f.shieldSlowOn && !inRange(f.shieldSlowSec, 1, 21600))
      problems.push(t("security.v2.err.shieldSlow"));
    if (f.shieldOn && f.shieldSlowOn && f.shieldSlowChs.length === 0)
      problems.push(t("security.v2.err.shieldChannels"));
    if (f.shieldOn && f.shieldAgeOn && !inRange(f.shieldAgeDays, 1, 90))
      problems.push(t("security.v2.err.shieldAge"));
    if (f.shieldOn && f.shieldNewLinksOn && !inRange(f.shieldNewLinksH, 1, 168))
      problems.push(t("security.v2.err.shieldNewLinks"));
    if (problems.length) {
      say(false, problems.join(" "));
      return;
    }
    setSaving(true);
    setFlash(null);
    try {
      const saved = await updateSecuritySettings(guildId, patchOf(f, b));
      setOv((o) => (o ? { ...o, settings: saved } : o));
      const nf = formOf(saved);
      setBase(nf);
      setForm(nf);
      say(true, t("security.v2.saved"));
    } catch (e) {
      say(
        false,
        t("security.v2.saveFailed", {
          error: e instanceof Error ? e.message : String(e),
        }),
      );
    } finally {
      setSaving(false);
    }
  }

  function undo() {
    setFlash(null);
    if (base) setForm(base);
  }

  const ready = !loading && !error && ov && f && b;
  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleString(i18n.language, {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="flex items-center gap-3 text-3xl font-bold">
          <Shield className="h-7 w-7 text-violet-400" />
          {t("security.title")}
        </h1>
        <p className="mt-1 text-sm text-white/50">{t("security.v2.sub")}</p>
        <HelpLink to="security" />
      </div>

      <div className="lc-tabs" role="tablist">
        {(["overview", "rules", "people", "restore"] as Tab[]).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              "-mb-px flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors",
              tab === k
                ? "border-amber-300 text-white"
                : "border-transparent text-white/50 hover:text-white/80",
            )}
          >
            {t(`security.v2.tabs.${k}`)}
            {k === "people" && qRows && qRows.length > 0 && (
              <span className="rounded-full bg-amber-300/20 px-2 py-0.5 text-[11px] font-semibold text-amber-200">
                {qRows.length}
              </span>
            )}
          </button>
        ))}
        <HelpLink variant="tab" to={HELP_TAB[tab]} className="ml-auto" />
      </div>

      {loading && (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin text-white/40" />
        </div>
      )}
      {error && !loading && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {ready && (
        <div className="lc-msg-grid grid grid-cols-1 items-start gap-5">
          <div className="min-w-0 space-y-4">
            {tab === "overview" && (
              <OverviewTab
                guildId={guildId}
                form={f}
                set={set}
                dirty={dirty}
                premium={premium}
                presetNow={ov.settings.preset as Preset | null}
                channels={textChannels}
                onApplied={(s) => {
                  setOv((o) => (o ? { ...o, settings: s } : o));
                  const nf = formOf(s);
                  setBase(nf);
                  setForm(nf);
                }}
                say={say}
                goTab={setTab}
              />
            )}
            {tab === "rules" && (
              <RulesTab
                form={f}
                set={set}
                premium={premium}
                openPremium={openPremium}
                quarantineReady={Boolean(ov.settings.quarantineRoleId)}
                channels={textChannels}
                goTab={setTab}
              />
            )}
            {tab === "people" && (
              <PeopleTab
                guildId={guildId}
                premium={premium}
                openPremium={openPremium}
                ready={Boolean(ov.settings.quarantineRoleId)}
                rows={qRows}
                reloadRows={loadQuarantine}
                roles={roles}
                onSetup={() => void load(true)}
                say={say}
                fmtDate={fmtDate}
              />
            )}
            {tab === "restore" && (
              <RestoreTab
                guildId={guildId}
                premium={premium}
                openPremium={openPremium}
                snaps={snaps}
                reloadSnaps={loadSnaps}
                say={say}
                fmtDate={fmtDate}
              />
            )}
          </div>
          <aside className="lc-msg-preview min-w-0 space-y-4">
            <PanicCard
              guildId={guildId}
              active={ov.panicActive}
              form={b}
              say={say}
              onChange={(active) =>
                setOv((o) => (o ? { ...o, panicActive: active } : o))
              }
            />
            <StatusCard
              form={b}
              premium={premium}
              quarantineReady={Boolean(ov.settings.quarantineRoleId)}
              snaps={snaps}
              goTab={setTab}
              openPremium={openPremium}
              fmtDate={fmtDate}
            />
            {dirty && (
              <p className="px-1 text-xs text-white/45">
                {t("security.v2.afterSave")}
              </p>
            )}
          </aside>
        </div>
      )}

      {ready && (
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
                  : dirty
                    ? "text-amber-300"
                    : "text-white/50",
              )}
            >
              {flash ? (
                flash.ok ? (
                  <Check className="h-4 w-4 shrink-0" />
                ) : (
                  <X className="h-4 w-4 shrink-0" />
                )
              ) : (
                <span
                  className={cn(
                    "h-2 w-2 shrink-0 rounded-full",
                    dirty ? "bg-amber-300" : "bg-emerald-400",
                  )}
                />
              )}
              <span className="min-w-0">
                {flash
                  ? flash.text
                  : dirty
                    ? t("security.v2.dirty")
                    : t("security.v2.clean")}
              </span>
            </span>
            <button
              type="button"
              onClick={undo}
              disabled={!dirty || saving}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10 disabled:opacity-40"
            >
              <Undo2 className="h-4 w-4" />
              {t("security.v2.undo")}
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={!dirty || saving}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-6 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Wand2 className="h-4 w-4" />
              )}
              {t("security.v2.save")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Shared bits ───────────────────────────────────────────

function Section({
  title,
  sub,
  aside,
  children,
}: {
  title: ReactNode;
  sub?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold text-white">{title}</h2>
        {sub && <span className="text-xs text-white/40">{sub}</span>}
        {aside && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {aside}
          </div>
        )}
      </div>
      {children}
    </section>
  );
}

function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={cn(
        "relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-35",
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

/** Big option tiles: title + one line of what it does. */
function Options<T extends string>({
  value,
  options,
  onPick,
}: {
  value: T;
  options: { v: T; title: string; desc: string; locked?: boolean }[];
  onPick: (v: T) => void;
}) {
  return (
    <div
      className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2"
      role="radiogroup"
    >
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          role="radio"
          aria-checked={value === o.v}
          onClick={() => onPick(o.v)}
          className={cn(
            "flex min-w-0 flex-col gap-0.5 rounded-xl border-2 px-3 py-2 text-left transition-colors",
            value === o.v
              ? "border-amber-300/70 bg-amber-300/[0.07]"
              : "border-white/10 bg-black/20 hover:border-white/25",
            o.locked && "opacity-60",
          )}
        >
          <span className="flex items-center gap-1.5 text-sm font-semibold text-white">
            {o.title}
            {o.locked && <PremiumChip />}
          </span>
          <span className="text-xs leading-snug text-white/50">{o.desc}</span>
        </button>
      ))}
    </div>
  );
}

function NumberBox({
  value,
  onChange,
  min,
  max,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  label: string;
}) {
  return (
    <input
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      aria-label={label}
      value={Number.isFinite(value) ? value : ""}
      onChange={(e) =>
        onChange(
          e.target.value === "" ? NaN : Math.round(Number(e.target.value)),
        )
      }
      className={cn(
        fieldCls,
        "w-20 text-center",
        !inRange(value, min, max) && "border-red-400/60",
      )}
    />
  );
}

function ChannelSelect({
  channels,
  value,
  onChange,
  none,
  className,
}: {
  channels: Channel[];
  value: string | null;
  onChange: (v: string | null) => void;
  none: string;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <select
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || null)}
      className={cn(fieldCls, "w-auto max-w-[260px]", className)}
    >
      <option value="">{none}</option>
      {value && !channels.some((c) => c.id === value) && (
        <option value={value}>{t("security.v2.gone")}</option>
      )}
      {channels.map((c) => (
        <option key={c.id} value={c.id}>
          # {c.name}
        </option>
      ))}
    </select>
  );
}

function Rule({
  icon,
  title,
  toggle,
  trigger,
  children,
  locked,
}: {
  icon: string;
  title: string;
  toggle?: ReactNode;
  trigger?: ReactNode;
  children?: ReactNode;
  locked?: boolean;
}) {
  return (
    <section className="rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <div className="grid grid-cols-[40px_minmax(0,1fr)] gap-3">
        <span
          className="grid h-10 w-10 place-items-center rounded-xl bg-violet-400/10 text-xl"
          aria-hidden="true"
        >
          {icon}
        </span>
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-white">{title}</h2>
            {locked && <PremiumChip />}
            {toggle && <span className="ml-auto">{toggle}</span>}
          </div>
          {trigger && (
            <p className="-mt-1 text-xs leading-relaxed text-white/50">
              {trigger}
            </p>
          )}
          {children}
        </div>
      </div>
    </section>
  );
}

function QuarantineWarn({
  show,
  goTab,
}: {
  show: boolean;
  goTab: (t: Tab) => void;
}) {
  const { t } = useTranslation();
  if (!show) return null;
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs text-amber-200">
      <AlertTriangle className="h-3.5 w-3.5" />
      {t("security.v2.qNotReady")}
      <button
        type="button"
        onClick={() => goTab("people")}
        className="font-semibold text-amber-300 underline underline-offset-2"
      >
        {t("security.v2.qSetupLink")}
      </button>
    </p>
  );
}

// ── Overview ───────────────────────────────────────────────

function OverviewTab({
  guildId,
  form: f,
  set,
  dirty,
  premium,
  presetNow,
  channels,
  onApplied,
  say,
  goTab,
}: {
  guildId: string;
  form: Form;
  set: (p: Partial<Form>) => void;
  dirty: boolean;
  premium: boolean;
  presetNow: Preset | null;
  channels: Channel[];
  onApplied: (s: SecuritySettingsWire) => void;
  say: (ok: boolean, text: string) => void;
  goTab: (t: Tab) => void;
}) {
  const { t } = useTranslation();
  const [pick, setPick] = useState<Preset | null>(null);
  const [busy, setBusy] = useState(false);
  const act = (k: string) => t(`security.v2.act.${k}`);
  const onOff = (v: boolean) =>
    v ? t("security.v2.on") : t("security.v2.off");

  const diff = useMemo(() => {
    if (!pick) return [];
    const n = presetForm(f, pick, premium);
    const out: { label: string; from: string; to: string }[] = [];
    const add = (label: string, from: string, to: string) =>
      from !== to && out.push({ label, from, to });
    add(t("security.v2.d.age"), onOff(f.ageOn), onOff(n.ageOn));
    if (n.ageOn) {
      add(
        t("security.v2.d.ageDays"),
        t("security.v2.days", { count: f.ageDays }),
        t("security.v2.days", { count: n.ageDays }),
      );
      add(t("security.v2.d.ageAct"), act(f.ageAct), act(n.ageAct));
    }
    add(t("security.v2.d.raid"), act(f.raidAct), act(n.raidAct));
    add(t("security.v2.d.raidAuto"), onOff(f.raidAuto), onOff(n.raidAuto));
    add(t("security.v2.d.nuke"), act(f.nukeAct), act(n.nukeAct));
    add(
      t("security.v2.d.panicSlow"),
      onOff(f.panicSlowOn),
      onOff(n.panicSlowOn),
    );
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick, f, premium, t]);

  async function apply(p: Preset) {
    setBusy(true);
    try {
      const s = await applySecurityPreset(guildId, p);
      onApplied(s);
      setPick(null);
      say(
        true,
        t("security.v2.presetApplied", { name: t(`security.preset.${p}`) }),
      );
    } catch (e) {
      say(false, e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Section
        title={t("security.v2.presetsTitle")}
        sub={
          presetNow ? undefined : (
            <span className="text-amber-200/80">
              {t("security.v2.customNow")}
            </span>
          )
        }
      >
        <p className="text-sm text-white/55">{t("security.v2.presetsHint")}</p>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-2.5">
          {PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPick((x) => (x === p ? null : p))}
              aria-pressed={pick === p}
              className={cn(
                "flex flex-col gap-1.5 rounded-xl border-2 p-3 text-left transition-colors",
                pick === p
                  ? "border-amber-300/70 bg-amber-300/[0.07]"
                  : "border-white/10 bg-black/20 hover:border-white/25",
                presetNow === p && pick !== p && "border-emerald-400/40",
              )}
            >
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 font-semibold text-white">
                <span aria-hidden="true">{PRESET_ICON[p]}</span>
                {t(`security.preset.${p}`)}
                {presetNow === p && (
                  <span className="ml-auto rounded-full bg-emerald-400/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                    {t("security.v2.now")}
                  </span>
                )}
              </span>
              <span className="text-xs leading-snug text-white/50">
                {t(`security.v2.presetDesc.${p}`)}
              </span>
            </button>
          ))}
        </div>
        {pick && (
          <div className="space-y-2 rounded-xl border border-dashed border-white/20 bg-black/20 p-3">
            {diff.length === 0 ? (
              <p className="text-sm text-white/70">
                {t("security.v2.presetSame")}
              </p>
            ) : (
              <>
                <p className="text-sm font-semibold text-white">
                  {t("security.v2.presetWill", {
                    name: t(`security.preset.${pick}`),
                  })}
                </p>
                <ul className="space-y-1 text-sm text-white/75">
                  {diff.map((d) => (
                    <li key={d.label}>
                      {d.label}: <s className="text-white/40">{d.from}</s> →{" "}
                      <b className="font-semibold text-amber-200">{d.to}</b>
                    </li>
                  ))}
                </ul>
                {!premium && (
                  <p className="text-xs text-white/45">
                    {t("security.v2.presetFree")}
                  </p>
                )}
                {dirty && (
                  <p className="text-xs text-amber-200">
                    {t("security.v2.presetDirty")}
                  </p>
                )}
              </>
            )}
            <div className="flex flex-wrap gap-2">
              {diff.length > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void apply(pick)}
                  className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
                >
                  {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                  {t("security.v2.presetApply", {
                    name: t(`security.preset.${pick}`),
                  })}
                </button>
              )}
              <button
                type="button"
                onClick={() => setPick(null)}
                className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm text-white/80 hover:bg-white/10"
              >
                {t("security.v2.cancel")}
              </button>
            </div>
          </div>
        )}
      </Section>

      <Section title={t("security.v2.panicOptions")}>
        <div className="flex flex-wrap items-center gap-3 text-sm text-white/75">
          <Switch
            checked={f.panicSlowOn}
            onChange={(panicSlowOn) => set({ panicSlowOn })}
            label={t("security.v2.panicSlow")}
          />
          {t("security.v2.panicSlow")}
          {f.panicSlowOn && (
            <>
              <NumberBox
                value={f.panicSlowSec}
                onChange={(panicSlowSec) => set({ panicSlowSec })}
                min={1}
                max={21600}
                label={t("security.v2.seconds")}
              />
              <span className="text-xs text-white/45">
                {t("security.v2.secBetween")}
              </span>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm text-white/75">
          {t("security.v2.panel")}
          <ChannelSelect
            channels={channels}
            value={f.panelCh}
            onChange={(panelCh) => set({ panelCh })}
            none={t("security.v2.panelNone")}
          />
          <span className="text-xs text-white/45">
            {t("security.v2.panelHint")}
          </span>
        </div>
      </Section>

      <p className="flex flex-wrap items-center gap-1.5 px-1 text-xs text-white/50">
        🔔 {t("security.v2.whereAlerts")}
        <Link
          to="/server-logs"
          className="font-semibold text-amber-300 underline underline-offset-2"
        >
          {t("security.v2.openLogs")}
        </Link>
      </p>
      <button
        type="button"
        onClick={() => goTab("rules")}
        className="px-1 text-left text-xs font-semibold text-amber-300 underline underline-offset-2"
      >
        {t("security.v2.toRules")}
      </button>
    </>
  );
}

// ── Protection rules ───────────────────────────────────────

function RulesTab({
  form: f,
  set,
  premium,
  openPremium,
  quarantineReady,
  channels,
  goTab,
}: {
  form: Form;
  set: (p: Partial<Form>) => void;
  premium: boolean;
  openPremium: () => void;
  quarantineReady: boolean;
  channels: Channel[];
  goTab: (t: Tab) => void;
}) {
  const { t } = useTranslation();
  const gate = (fn: () => void) => (premium ? fn() : openPremium());
  const needsQ = (v: string) =>
    !quarantineReady && (v === "quarantine" || v === "strip_quarantine");
  const days = AGE_DAYS.includes(f.ageDays)
    ? AGE_DAYS
    : [...AGE_DAYS, f.ageDays].sort((a, b) => a - b);

  return (
    <>
      <Rule
        icon="🐣"
        title={t("security.v2.age.title")}
        toggle={
          <Switch
            checked={f.ageOn}
            onChange={(ageOn) => set({ ageOn })}
            label={t("security.v2.age.title")}
          />
        }
        trigger={t("security.v2.age.trigger")}
      >
        {f.ageOn && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm text-white/75">
              {t("security.v2.age.younger")}
              {days.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => set({ ageDays: d })}
                  aria-pressed={f.ageDays === d}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-semibold",
                    f.ageDays === d
                      ? "border-amber-300/70 bg-amber-300/10 text-white"
                      : "border-white/15 text-white/60 hover:text-white",
                  )}
                >
                  {t("security.v2.days", { count: d })}
                </button>
              ))}
            </div>
            <Options<AgeAct>
              value={f.ageAct}
              onPick={(v) =>
                v === "quarantine"
                  ? gate(() => set({ ageAct: v }))
                  : set({ ageAct: v })
              }
              options={(["alert", "quarantine", "kick"] as AgeAct[]).map(
                (v) => ({
                  v,
                  title: t(`security.v2.age.opt.${v}`),
                  desc: t(`security.v2.age.optDesc.${v}`),
                  locked: v === "quarantine" && !premium,
                }),
              )}
            />
            <QuarantineWarn show={needsQ(f.ageAct)} goTab={goTab} />
            {f.ageAct === "kick" && (
              <div className="space-y-1.5 rounded-xl border border-white/5 bg-black/20 p-3">
                <p className="text-sm font-medium text-white">
                  {t("security.v2.age.dm")}
                </p>
                <textarea
                  value={f.ageMsg}
                  rows={3}
                  maxLength={1000}
                  onChange={(e) => set({ ageMsg: e.target.value })}
                  placeholder="This server requires accounts older than {days} days. Please try again later."
                  className={cn(fieldCls, "lc-grow lc-grow-sm w-full resize-y")}
                />
                <p className="text-xs text-white/45">
                  {t("security.v2.age.dmHint")}
                </p>
              </div>
            )}
          </>
        )}
      </Rule>

      <Rule
        icon="🌊"
        title={t("security.v2.raid.title")}
        trigger={t("security.v2.raid.trigger")}
        locked={!premium}
      >
        <p className="text-sm font-medium text-white">
          {t("security.v2.raid.what")}
        </p>
        <Options<RaidAct>
          value={f.raidAct}
          onPick={(v) => gate(() => set({ raidAct: v }))}
          options={(["alert", "quarantine", "kick", "ban"] as RaidAct[]).map(
            (v) => ({
              v,
              title: t(`security.v2.raid.opt.${v}`),
              desc: t(`security.v2.raid.optDesc.${v}`),
            }),
          )}
        />
        <QuarantineWarn show={premium && needsQ(f.raidAct)} goTab={goTab} />
        <div className="flex items-center gap-3 text-sm text-white/75">
          <Switch
            checked={f.raidAuto}
            onChange={(raidAuto) => gate(() => set({ raidAuto }))}
            label={t("security.v2.raid.auto")}
          />
          {t("security.v2.raid.auto")}
        </div>
      </Rule>

      <Rule
        icon="💣"
        title={t("security.v2.nuke.title")}
        trigger={t("security.v2.nuke.trigger")}
        locked={!premium}
      >
        <Options<NukeAct>
          value={f.nukeAct}
          onPick={(v) => gate(() => set({ nukeAct: v }))}
          options={(["alert", "strip", "strip_quarantine"] as NukeAct[]).map(
            (v) => ({
              v,
              title: t(`security.v2.nuke.opt.${v}`),
              desc: t(`security.v2.nuke.optDesc.${v}`),
            }),
          )}
        />
        <QuarantineWarn show={premium && needsQ(f.nukeAct)} goTab={goTab} />
      </Rule>

      <Rule
        icon="📺"
        title={t("security.v2.shield.title")}
        toggle={
          <Switch
            checked={f.shieldOn}
            onChange={(shieldOn) => gate(() => set({ shieldOn }))}
            label={t("security.v2.shield.title")}
          />
        }
        trigger={t("security.v2.shield.trigger")}
        locked={!premium}
      >
        {f.shieldOn && (
          <>
            <div className="flex flex-wrap items-center gap-3 text-sm text-white/75">
              <Switch
                checked={f.shieldPost}
                onChange={(shieldPost) => set({ shieldPost })}
                label={t("security.v2.shield.post")}
              />
              {t("security.v2.shield.post")}
              {f.shieldPost && (
                <ChannelSelect
                  channels={channels}
                  value={f.shieldCh}
                  onChange={(shieldCh) => set({ shieldCh })}
                  none={t("security.v2.shield.postNone")}
                />
              )}
            </div>
            <div className="space-y-3 rounded-xl border border-white/5 bg-black/20 p-3">
              <div className="flex flex-wrap items-center gap-3 text-sm text-white/75">
                <Switch
                  checked={f.shieldSlowOn}
                  onChange={(shieldSlowOn) => set({ shieldSlowOn })}
                  label={t("security.v2.shield.slow")}
                />
                {t("security.v2.shield.slow")}
                {f.shieldSlowOn && (
                  <>
                    <NumberBox
                      value={f.shieldSlowSec}
                      onChange={(shieldSlowSec) => set({ shieldSlowSec })}
                      min={1}
                      max={21600}
                      label={t("security.v2.seconds")}
                    />
                    <span className="text-xs text-white/45">
                      {t("security.v2.shield.slowIn")}
                    </span>
                  </>
                )}
              </div>
              {f.shieldSlowOn && (
                <div className="flex flex-wrap gap-1.5">
                  {channels.map((c) => {
                    const on = f.shieldSlowChs.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() =>
                          set({
                            shieldSlowChs: on
                              ? f.shieldSlowChs.filter((x) => x !== c.id)
                              : [...f.shieldSlowChs, c.id],
                          })
                        }
                        className={cn(
                          "max-w-[220px] truncate rounded-full border px-2.5 py-1 text-xs",
                          on
                            ? "border-amber-300/70 bg-amber-300/10 text-white"
                            : "border-white/15 text-white/60 hover:text-white",
                        )}
                      >
                        # {c.name}
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3 text-sm text-white/75">
                <Switch
                  checked={f.shieldAgeOn}
                  onChange={(shieldAgeOn) => set({ shieldAgeOn })}
                  label={t("security.v2.shield.age")}
                />
                {t("security.v2.shield.age")}
                {f.shieldAgeOn && (
                  <>
                    <NumberBox
                      value={f.shieldAgeDays}
                      onChange={(shieldAgeDays) => set({ shieldAgeDays })}
                      min={1}
                      max={90}
                      label={t("security.v2.shield.age")}
                    />
                    <span className="text-xs text-white/45">
                      {t("security.v2.daysShort")}
                    </span>
                  </>
                )}
              </div>
            </div>
            <div className="space-y-3 rounded-xl border border-white/5 bg-black/20 p-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-white/45">
                {t("security.v2.shield.modTitle")}
              </p>
              <div className="flex flex-wrap items-center gap-3 text-sm text-white/75">
                <Switch
                  checked={f.shieldModX2}
                  onChange={(shieldModX2) => set({ shieldModX2 })}
                  label={t("security.v2.shield.modX2")}
                />
                {t("security.v2.shield.modX2")}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-sm text-white/75">
                <Switch
                  checked={f.shieldNewLinksOn}
                  onChange={(shieldNewLinksOn) => set({ shieldNewLinksOn })}
                  label={t("security.v2.shield.newLinks")}
                />
                {t("security.v2.shield.newLinks")}
                {f.shieldNewLinksOn && (
                  <>
                    <NumberBox
                      value={f.shieldNewLinksH}
                      onChange={(shieldNewLinksH) => set({ shieldNewLinksH })}
                      min={1}
                      max={168}
                      label={t("security.v2.shield.newLinks")}
                    />
                    <span className="text-xs text-white/45">
                      {t("security.v2.shield.hoursShort")}
                    </span>
                  </>
                )}
              </div>
              <p className="text-xs text-white/45">
                {t("security.v2.shield.modHint")}
              </p>
            </div>
          </>
        )}
      </Rule>

      <p className="px-1 text-xs text-white/45">
        {t("security.v2.trustedNote")}
      </p>
    </>
  );
}

// ── Quarantine + trusted ───────────────────────────────────

function PeopleTab({
  guildId,
  premium,
  openPremium,
  ready,
  rows,
  reloadRows,
  roles,
  onSetup,
  say,
  fmtDate,
}: {
  guildId: string;
  premium: boolean;
  openPremium: () => void;
  ready: boolean;
  rows: QuarantineRow[] | null;
  reloadRows: () => void;
  roles: GuildRole[];
  onSetup: () => void;
  say: (ok: boolean, text: string) => void;
  fmtDate: (iso: string) => string;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [wl, setWl] = useState<WhitelistEntry[] | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<GuildMemberHit[]>([]);
  const [roleId, setRoleId] = useState("");

  const loadWl = useCallback(() => {
    getSecurityWhitelist(guildId)
      .then(setWl)
      .catch(() => setWl([]));
  }, [guildId]);
  useEffect(loadWl, [loadWl]);

  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    const timer = window.setTimeout(() => {
      searchGuildMembers(guildId, q)
        .then(setHits)
        .catch(() => setHits([]));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query, guildId]);

  async function run(key: string, fn: () => Promise<unknown>, ok?: string) {
    setBusy(key);
    try {
      await fn();
      if (ok) say(true, ok);
    } catch (e) {
      say(false, e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const srcLabel = (s: string) =>
    ["auto_raid", "auto_nuke", "age_filter", "manual", "alert_button"].includes(
      s,
    )
      ? t(`security.v2.src.${s}`)
      : s;
  const roleName = (id: string) => roles.find((r) => r.id === id)?.name;

  return (
    <>
      <Section
        title={t("security.v2.q.title")}
        sub={t("security.v2.q.sub")}
        aside={!premium ? <PremiumChip /> : undefined}
      >
        {ready ? (
          <p className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-400/[0.06] px-3 py-2 text-sm text-white/80">
            <Check className="h-4 w-4 text-emerald-300" />
            {t("security.v2.q.ready")}
          </p>
        ) : (
          <>
            <p className="text-sm text-white/55">
              {t("security.v2.q.setupHint")}
            </p>
            <button
              type="button"
              disabled={busy === "setup"}
              onClick={() =>
                premium
                  ? void run(
                      "setup",
                      async () => {
                        const r = await setupQuarantine(guildId);
                        setWarnings(r.warnings);
                        onSetup();
                      },
                      t("security.v2.q.done"),
                    )
                  : openPremium()
              }
              className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"
            >
              {busy === "setup" && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("security.v2.q.setup")}
            </button>
          </>
        )}
        {warnings.map((w, i) => (
          <p
            key={i}
            className="flex items-start gap-1.5 text-xs text-amber-200"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {w}
          </p>
        ))}
        {!rows ? (
          <Loader2 className="h-4 w-4 animate-spin text-white/40" />
        ) : rows.length === 0 ? (
          <p className="text-sm text-white/45">{t("security.v2.q.empty")}</p>
        ) : (
          <div className="divide-y divide-white/5 overflow-hidden rounded-xl border border-white/10">
            {rows.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center gap-3 px-3 py-2.5"
              >
                <div className="min-w-[180px] flex-1">
                  <p className="truncate text-sm font-semibold text-white">
                    {r.userTag ?? r.userId}
                  </p>
                  <p className="text-xs text-white/45">
                    {fmtDate(r.createdAt)}
                    {r.source === "manual" && r.reason ? ` · ${r.reason}` : ""}
                  </p>
                </div>
                <span className="rounded-full bg-violet-400/15 px-2 py-0.5 text-[11px] font-semibold text-violet-200">
                  {srcLabel(r.source)}
                </span>
                <div className="flex gap-1.5">
                  {(["approve", "kick", "ban"] as const).map((a) => (
                    <button
                      key={a}
                      type="button"
                      disabled={busy === r.id}
                      onClick={() =>
                        void run(
                          r.id,
                          () =>
                            resolveQuarantine(guildId, r.id, a).then(
                              reloadRows,
                            ),
                          t(`security.v2.q.did.${a}`, {
                            name: r.userTag ?? r.userId,
                          }),
                        )
                      }
                      className={cn(
                        "rounded-lg border px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50",
                        a === "approve" &&
                          "border-emerald-400/40 text-emerald-300 hover:bg-emerald-400/10",
                        a === "kick" &&
                          "border-white/15 text-white/75 hover:bg-white/5",
                        a === "ban" &&
                          "border-red-400/40 text-red-300 hover:bg-red-400/10",
                      )}
                    >
                      {t(`security.v2.q.${a}`)}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section title={t("security.v2.wl.title")} sub={t("security.v2.wl.sub")}>
        <div className="flex flex-wrap gap-2">
          <span className="inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-xs font-semibold text-amber-200">
            👑 {t("security.v2.wl.owner")}
          </span>
          {wl?.map((e) => (
            <span
              key={e.id}
              className="inline-flex max-w-full items-center gap-2 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs text-white/85"
            >
              <span className="truncate">
                {e.entityType === "role"
                  ? `@${e.name ?? roleName(e.entityId) ?? e.entityId}`
                  : `👤 ${e.name ?? e.entityId}`}
              </span>
              <button
                type="button"
                aria-label={t("security.v2.remove")}
                disabled={busy === e.id}
                onClick={() =>
                  void run(e.id, () =>
                    removeSecurityWhitelist(guildId, e.id).then(loadWl),
                  )
                }
                className="text-white/40 hover:text-red-300"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/30" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("security.v2.wl.userPh")}
              className={cn(fieldCls, "w-full pl-9")}
            />
            {hits.length > 0 && query.trim() && (
              <div className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-white/10 bg-[#15151f] py-1 shadow-2xl">
                {hits.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setHits([]);
                      void run("add", () =>
                        addSecurityWhitelist(guildId, "user", h.id).then(
                          loadWl,
                        ),
                      );
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-white/5"
                  >
                    {h.avatarUrl && (
                      <img
                        src={h.avatarUrl}
                        alt=""
                        className="h-5 w-5 rounded-full"
                      />
                    )}
                    <span className="text-white/85">{h.displayName}</span>
                    <span className="text-xs text-white/35">{h.tag}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <select
            value={roleId}
            onChange={(e) => setRoleId(e.target.value)}
            className={cn(fieldCls, "w-full")}
          >
            <option value="">{t("security.v2.wl.rolePh")}</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                @{r.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!roleId || busy === "add"}
            onClick={() =>
              void run("add", async () => {
                await addSecurityWhitelist(guildId, "role", roleId);
                setRoleId("");
                loadWl();
              })
            }
            className="rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-sm text-white/85 hover:bg-white/10 disabled:opacity-50"
          >
            {t("security.v2.wl.addRole")}
          </button>
        </div>
        <p className="text-xs text-white/45">{t("security.v2.wl.note")}</p>
      </Section>
    </>
  );
}

// ── Recovery ───────────────────────────────────────────────

function RestoreTab({
  guildId,
  premium,
  openPremium,
  snaps,
  reloadSnaps,
  say,
  fmtDate,
}: {
  guildId: string;
  premium: boolean;
  openPremium: () => void;
  snaps: SnapshotRow[] | null;
  reloadSnaps: () => void;
  say: (ok: boolean, text: string) => void;
  fmtDate: (iso: string) => string;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<string | null>(null);
  const [pv, setPv] = useState<SnapshotPreview | null>(null);
  const [progress, setProgress] = useState<RestoreProgressWire | null>(null);
  const [incidents, setIncidents] = useState<NukeIncidentRow[] | null>(null);

  const loadInc = useCallback(() => {
    listNukeIncidents(guildId)
      .then(setIncidents)
      .catch(() => setIncidents([]));
  }, [guildId]);
  useEffect(() => {
    loadInc();
    getRestoreProgress(guildId)
      .then(setProgress)
      .catch(() => null);
  }, [guildId, loadInc]);

  useEffect(() => {
    if (progress?.status !== "running") return;
    const timer = window.setInterval(() => {
      getRestoreProgress(guildId)
        .then(setProgress)
        .catch(() => null);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [progress?.status, guildId]);

  async function run(key: string, fn: () => Promise<unknown>, ok?: string) {
    setBusy(key);
    try {
      await fn();
      if (ok) say(true, ok);
    } catch (e) {
      say(false, e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  const counts = (c: { roles: number; categories: number; channels: number }) =>
    t("security.v2.snap.counts", {
      r: c.roles,
      c: c.categories,
      ch: c.channels,
    });

  return (
    <>
      <Section
        title={t("security.v2.snap.title")}
        sub={t("security.v2.snap.sub")}
        aside={
          <button
            type="button"
            disabled={busy === "take"}
            onClick={() =>
              premium
                ? void run(
                    "take",
                    () => takeSnapshot(guildId).then(reloadSnaps),
                    t("security.v2.snap.taken"),
                  )
                : openPremium()
            }
            className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-sm text-white/85 hover:bg-white/10 disabled:opacity-50"
          >
            {busy === "take" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Camera className="h-4 w-4" />
            )}
            {t("security.v2.snap.take")}
            {!premium && <PremiumChip />}
          </button>
        }
      >
        <p className="text-sm text-white/55">
          {premium
            ? t("security.v2.snap.hint")
            : t("security.v2.snap.hintFree")}
        </p>

        {progress && progress.status !== "idle" && (
          <div
            className={cn(
              "rounded-xl border px-3 py-2 text-sm",
              progress.status === "running" &&
                "border-violet-400/40 bg-violet-500/10 text-violet-100",
              progress.status === "completed" &&
                "border-emerald-400/40 bg-emerald-400/10 text-emerald-200",
              progress.status === "failed" &&
                "border-red-400/40 bg-red-500/10 text-red-200",
            )}
          >
            {progress.status === "running" && (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("security.v2.snap.running", { step: progress.step ?? "…" })}
              </span>
            )}
            {progress.status === "completed" &&
              t("security.v2.snap.completed", {
                r: progress.created?.roles ?? 0,
                c: progress.created?.categories ?? 0,
                ch: progress.created?.channels ?? 0,
                p: progress.created?.permissionsFixed ?? 0,
              })}
            {progress.status === "failed" && `⚠️ ${progress.error ?? ""}`}
          </div>
        )}

        {!snaps ? (
          <Loader2 className="h-4 w-4 animate-spin text-white/40" />
        ) : snaps.length === 0 ? (
          <p className="text-sm text-white/45">{t("security.v2.snap.empty")}</p>
        ) : (
          <div className="divide-y divide-white/5 overflow-hidden rounded-xl border border-white/10">
            {snaps.map((s) => (
              <div key={s.id}>
                <div className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                  <span className="rounded-full bg-violet-400/15 px-2 py-0.5 text-[11px] font-semibold text-violet-200">
                    {t(
                      `security.v2.snap.type.${s.type === "auto" ? "auto" : "manual"}`,
                    )}
                  </span>
                  <span className="min-w-[120px] text-sm font-semibold text-white">
                    {fmtDate(s.createdAt)}
                  </span>
                  <span className="min-w-0 flex-1 text-xs text-white/50">
                    {counts(s.counts)}
                  </span>
                  <button
                    type="button"
                    disabled={busy === s.id}
                    onClick={() =>
                      pv?.snapshot.id === s.id
                        ? setPv(null)
                        : void run(s.id, () =>
                            previewSnapshot(guildId, s.id).then(setPv),
                          )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/85 hover:bg-white/5 disabled:opacity-50"
                  >
                    {busy === s.id && (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    )}
                    {t("security.v2.snap.what")}
                  </button>
                </div>
                {pv?.snapshot.id === s.id && (
                  <div className="mx-3 mb-3 space-y-2 rounded-xl border border-amber-300/40 bg-amber-300/[0.05] p-3">
                    {pv.missingRoles.length +
                      pv.missingCategories.length +
                      pv.missingChannels.length ===
                    0 ? (
                      <p className="text-sm text-white/75">
                        {t("security.v2.snap.nothing")}
                      </p>
                    ) : (
                      <>
                        <p className="text-sm font-semibold text-white">
                          {t("security.v2.snap.willCreate")}
                        </p>
                        <ul className="list-disc space-y-1 pl-5 text-sm text-white/75">
                          {pv.missingRoles.length > 0 && (
                            <li>
                              {t("security.v2.snap.roles", {
                                n: pv.missingRoles.length,
                                list: pv.missingRoles
                                  .slice(0, 12)
                                  .map((x) => "@" + x)
                                  .join(", "),
                              })}
                            </li>
                          )}
                          {pv.missingCategories.length > 0 && (
                            <li>
                              {t("security.v2.snap.cats", {
                                n: pv.missingCategories.length,
                                list: pv.missingCategories
                                  .slice(0, 12)
                                  .join(", "),
                              })}
                            </li>
                          )}
                          {pv.missingChannels.length > 0 && (
                            <li>
                              {t("security.v2.snap.chans", {
                                n: pv.missingChannels.length,
                                list: pv.missingChannels
                                  .slice(0, 16)
                                  .map((x) => "#" + x)
                                  .join(", "),
                              })}
                            </li>
                          )}
                          <li>{t("security.v2.snap.perms")}</li>
                        </ul>
                      </>
                    )}
                    <p className="text-xs text-white/50">
                      {t("security.v2.snap.noDelete")}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={
                          busy === "restore" || progress?.status === "running"
                        }
                        onClick={() =>
                          void run("restore", async () => {
                            await restoreSnapshot(guildId, pv.snapshot.id);
                            setPv(null);
                            setProgress({ status: "running", step: "roles" });
                          })
                        }
                        className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        {busy === "restore" ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <RotateCcw className="h-4 w-4" />
                        )}
                        {t("security.v2.snap.restore")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPv(null)}
                        className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm text-white/80 hover:bg-white/10"
                      >
                        {t("security.v2.cancel")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Section>

      <Section
        title={t("security.v2.inc.title")}
        sub={t("security.v2.inc.sub")}
      >
        {!incidents ? (
          <Loader2 className="h-4 w-4 animate-spin text-white/40" />
        ) : incidents.length === 0 ? (
          <p className="text-sm text-white/45">{t("security.v2.inc.empty")}</p>
        ) : (
          <div className="divide-y divide-white/5 overflow-hidden rounded-xl border border-white/10">
            {incidents.map((i) => (
              <div
                key={i.id}
                className="flex flex-wrap items-center gap-3 px-3 py-2.5"
              >
                <div className="min-w-[180px] flex-1">
                  <p className="truncate text-sm font-semibold text-white">
                    {i.userTag ?? i.userId}
                  </p>
                  <p className="text-xs text-white/45">
                    {fmtDate(i.createdAt)} ·{" "}
                    {i.detector === "d2" || i.detector === "d3"
                      ? t(`security.v2.inc.${i.detector}`)
                      : i.detector}
                  </p>
                </div>
                <span className="min-w-0 max-w-full truncate text-xs text-white/60">
                  {t("security.v2.inc.taken", {
                    list: i.roles.map((r) => "@" + r).join(", ") || "—",
                  })}
                </span>
                {i.restored ? (
                  <span className="rounded-full bg-emerald-400/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                    {t("security.v2.inc.restored")}
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busy === i.id}
                    onClick={() =>
                      void run(
                        i.id,
                        () => restoreNukeIncident(guildId, i.id).then(loadInc),
                        t("security.v2.inc.done"),
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/85 hover:bg-white/5 disabled:opacity-50"
                  >
                    {busy === i.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3 w-3" />
                    )}
                    {t("security.v2.inc.restore")}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  );
}

// ── Right column ───────────────────────────────────────────

const PANIC_NOTES: [RegExp, string][] = [
  [/^Invites paused/i, "invitesPaused"],
  [/Could not pause invites/i, "invitesFail"],
  [/^Verification level raised/i, "verifRaised"],
  [/Could not raise verification/i, "verifFail"],
  [/^Slowmode (\d+)s set on (\d+)/i, "slowSet"],
  [/^Invites re-enabled/i, "invitesBack"],
  [/Could not re-enable invites/i, "invitesBackFail"],
  [/^Verification level restored/i, "verifBack"],
  [/Could not restore verification/i, "verifBackFail"],
  [/^Slowmode restored on (\d+)/i, "slowBack"],
];

function PanicCard({
  guildId,
  active,
  form,
  say,
  onChange,
}: {
  guildId: string;
  active: boolean;
  form: Form;
  say: (ok: boolean, text: string) => void;
  onChange: (active: boolean) => void;
}) {
  const { t } = useTranslation();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);

  const noteText = (n: string) => {
    for (const [re, key] of PANIC_NOTES) {
      const m = re.exec(n);
      if (m)
        return t(`security.v2.panic.note.${key}`, { s: m[1], n: m[2] ?? m[1] });
    }
    return n;
  };

  async function toggle(on: boolean) {
    setBusy(true);
    try {
      const r = await setPanicMode(guildId, on);
      onChange(r.active);
      setNotes(r.notes.map(noteText));
      setAsk(false);
      say(
        true,
        r.active
          ? t("security.v2.panic.onDone")
          : t("security.v2.panic.offDone"),
      );
    } catch (e) {
      say(false, e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className={cn(
        "space-y-3 rounded-2xl border p-4",
        active
          ? "border-red-400/70 bg-red-500/[0.16]"
          : "border-red-400/25 bg-red-500/[0.05]",
      )}
    >
      <h2 className="flex items-center gap-2 text-base font-semibold text-white">
        <span aria-hidden="true">{active ? "🚨" : "🧯"}</span>
        {active ? t("security.v2.panic.active") : t("security.v2.panic.title")}
      </h2>
      <ul className="list-disc space-y-0.5 pl-5 text-xs leading-relaxed text-white/70">
        <li>{t("security.v2.panic.p1")}</li>
        <li>{t("security.v2.panic.p2")}</li>
        {form.panicSlowOn && (
          <li>{t("security.v2.panic.p3", { s: form.panicSlowSec })}</li>
        )}
        <li>{t("security.v2.panic.p4")}</li>
      </ul>
      {ask && !active ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-red-200">
          {t("security.v2.panic.ask")}
          <button
            type="button"
            disabled={busy}
            onClick={() => void toggle(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50"
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {t("security.v2.panic.yes")}
          </button>
          <button
            type="button"
            onClick={() => setAsk(false)}
            className="rounded-lg border border-white/15 px-3 py-1.5 text-sm text-white/80"
          >
            {t("security.v2.no")}
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => (active ? void toggle(false) : setAsk(true))}
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold text-white disabled:opacity-60",
            active
              ? "bg-white/10 hover:bg-white/15"
              : "bg-red-600 hover:bg-red-500",
          )}
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : active ? (
            <Unlock className="h-4 w-4" />
          ) : (
            <Lock className="h-4 w-4" />
          )}
          {active ? t("security.v2.panic.off") : t("security.v2.panic.on")}
        </button>
      )}
      {notes.length > 0 && (
        <ul className="space-y-0.5 text-xs text-white/60">
          {notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function StatusCard({
  form: f,
  premium,
  quarantineReady,
  snaps,
  goTab,
  openPremium,
  fmtDate,
}: {
  form: Form;
  premium: boolean;
  quarantineReady: boolean;
  snaps: SnapshotRow[] | null;
  goTab: (t: Tab) => void;
  openPremium: () => void;
  fmtDate: (iso: string) => string;
}) {
  const { t } = useTranslation();
  const act = (k: string) => t(`security.v2.act.${k}`);
  const last = snaps?.[0];
  const rows: {
    ok: boolean;
    name: string;
    note: string;
    tab: Tab;
    prem: boolean;
  }[] = [
    {
      ok: f.ageOn,
      name: t("security.v2.st.age"),
      note: f.ageOn
        ? t("security.v2.st.ageOn", { n: f.ageDays, act: act(f.ageAct) })
        : t("security.v2.st.offNote"),
      tab: "rules",
      prem: false,
    },
    {
      ok: premium && f.raidAct !== "alert",
      name: t("security.v2.st.raid"),
      note:
        f.raidAct === "alert" ? t("security.v2.st.alertOnly") : act(f.raidAct),
      tab: "rules",
      prem: true,
    },
    {
      ok: premium && f.nukeAct !== "alert",
      name: t("security.v2.st.nuke"),
      note:
        f.nukeAct === "alert" ? t("security.v2.st.alertOnly") : act(f.nukeAct),
      tab: "rules",
      prem: true,
    },
    {
      ok: premium && quarantineReady,
      name: t("security.v2.st.q"),
      note: quarantineReady
        ? t("security.v2.st.ready")
        : t("security.v2.st.notSet"),
      tab: "people",
      prem: true,
    },
    {
      ok: premium && f.shieldOn,
      name: t("security.v2.st.shield"),
      note: f.shieldOn
        ? t("security.v2.st.onNote")
        : t("security.v2.st.offNote"),
      tab: "rules",
      prem: true,
    },
    {
      ok: premium && Boolean(last),
      name: t("security.v2.st.snap"),
      note: last
        ? t("security.v2.st.last", { when: fmtDate(last.createdAt) })
        : premium
          ? t("security.v2.st.snapSoon")
          : t("security.v2.st.snapFree"),
      tab: "restore",
      prem: true,
    },
  ];
  const on = rows.filter((r) => r.ok).length;
  return (
    <section className="space-y-3 rounded-2xl border border-white/5 bg-[#11111c] p-4">
      <div className="flex items-center gap-2">
        <h2 className="text-base font-semibold text-white">
          {t("security.v2.st.title")}
        </h2>
        <span
          className={cn(
            "ml-auto text-sm font-bold",
            on >= 5
              ? "text-emerald-300"
              : on >= 3
                ? "text-amber-300"
                : "text-orange-300",
          )}
        >
          {t("security.v2.st.score", { n: on, of: rows.length })}
        </span>
      </div>
      <div className="flex gap-1" aria-hidden="true">
        {rows.map((r, i) => (
          <span
            key={i}
            className={cn(
              "h-2 flex-1 rounded-full",
              r.ok ? "bg-emerald-400" : "bg-white/10",
            )}
          />
        ))}
      </div>
      <ul className="divide-y divide-white/5">
        {rows.map((r) => (
          <li
            key={r.name}
            className="grid grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-2 py-2"
          >
            <span
              className={cn(
                "grid h-5 w-5 place-items-center rounded-full text-[11px] font-bold",
                r.ok
                  ? "bg-emerald-400/20 text-emerald-300"
                  : "bg-orange-400/15 text-orange-300",
              )}
            >
              {r.ok ? "✓" : "!"}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-white">
                {r.name}
              </span>
              <span className="block truncate text-xs text-white/45">
                {r.note}
              </span>
            </span>
            {r.ok ? (
              <span />
            ) : r.prem && !premium ? (
              <button type="button" onClick={openPremium}>
                <PremiumChip />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => goTab(r.tab)}
                className="text-xs font-semibold text-amber-300 underline underline-offset-2"
              >
                {t("security.v2.st.fix")}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
