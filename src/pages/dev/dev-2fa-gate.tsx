import { useEffect, useState } from "react"
import { KeyRound, Loader2, ShieldCheck } from "lucide-react"
import { devTotpSetup, devTotpVerify } from "@/lib/api"

/**
 * TOTP gate. `setup` enrols an authenticator (QR + manual secret), `code` only
 * asks for the six digits. Both call the same verify endpoint — confirming a
 * code is what actually switches 2FA on, so a half-finished enrolment can
 * never leave an account without it.
 */
export function DevTwoFactorGate({
  mode,
  onDone,
}: {
  mode: "setup" | "code"
  onDone: () => void
}) {
  const [setup, setSetup] = useState<{ qrDataUrl: string; secret: string } | null>(null)
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (mode !== "setup") return
    devTotpSetup()
      .then((s) => setSetup({ qrDataUrl: s.qrDataUrl, secret: s.secret }))
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to start setup"))
  }, [mode])

  async function submit() {
    if (token.trim().length < 6) return
    setBusy(true)
    setError(null)
    try {
      await devTotpVerify(token.trim())
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Невірний код")
      setToken("")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-screen place-items-center p-6">
      <div className="dev-card w-full max-w-sm p-6">
        <div className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-[#FFDA78]/15 text-[#FFDA78]">
            {mode === "setup" ? <ShieldCheck className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}
          </span>
          <h1 className="dev-title text-base font-semibold text-white">
            {mode === "setup" ? "Налаштуй двофакторний захист" : "Код двофакторного захисту"}
          </h1>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-white/50">
          {mode === "setup"
            ? "Відскануй QR-код у Google Authenticator, 1Password чи іншому застосунку для кодів і введи шість цифр, які він покаже."
            : "Введи поточний код із застосунку, щоб відкрити панель."}
        </p>

        {mode === "setup" && (
          <div className="mt-4">
            {!setup ? (
              <Loader2 className="h-5 w-5 animate-spin text-white/40" />
            ) : (
              <div className="space-y-2">
                <img
                  src={setup.qrDataUrl}
                  alt="TOTP QR code"
                  className="mx-auto h-40 w-40 rounded-lg bg-white p-2"
                />
                <p className="text-center text-[10px] text-white/35">
                  Не сканується? Введи цей ключ вручну:
                </p>
                <p className="dev-mono break-all rounded-lg bg-black/40 px-3 py-2 text-center text-[11px] text-white/70">
                  {setup.secret}
                </p>
              </div>
            )}
          </div>
        )}

        <input
          value={token}
          onChange={(e) => setToken(e.target.value.replace(/\D/g, "").slice(0, 6))}
          onKeyDown={(e) => e.key === "Enter" && void submit()}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000000"
          autoFocus
          className="dev-mono mt-4 w-full rounded-lg border border-white/10 bg-black/40 px-3 py-2.5 text-center text-lg tracking-[0.4em] text-white outline-none focus:border-[#FFDA78]/60"
        />

        {error && <p className="mt-2 text-center text-xs text-red-300">{error}</p>}

        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy || token.length < 6}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg bg-[#FFDA78] px-4 py-2.5 text-sm font-semibold text-[#241F45] disabled:opacity-40"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {mode === "setup" ? "Увімкнути 2FA" : "Відкрити"}
        </button>
      </div>
    </div>
  )
}
