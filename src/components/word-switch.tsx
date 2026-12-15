import { useTranslation } from "react-i18next"
import { cn } from "@/lib/utils"

/**
 * The big on/off switch of a module: two words, the active one sits on the
 * gold thumb. Behaves exactly like a checkbox switch (role="switch").
 */
export function WordSwitch({
  checked,
  onChange,
  disabled,
  busy,
  title,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  busy?: boolean
  title?: string
}) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled || busy}
      title={title}
      onClick={() => onChange(!checked)}
      className={cn("lc-ws", checked && "on", busy && "busy")}
    >
      <span className="lc-ws-thumb" aria-hidden="true" />
      <span className="lc-ws-word">{t("common.switchOff")}</span>
      <span className="lc-ws-word">{t("common.switchOn")}</span>
    </button>
  )
}
