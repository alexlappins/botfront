import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { LOGIN_URL } from "@/lib/api"
import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"

export function LoginPage() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const back = params.get("returnTo") ?? ""
  const href = back.startsWith("/") && !back.startsWith("//") ? `${LOGIN_URL}?returnTo=${encodeURIComponent(back)}` : LOGIN_URL
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-b from-[hsl(263,70%,15%)] to-[hsl(222,47%,11%)]">
      <Card className="w-full max-w-md border-[hsl(var(--border))] bg-[hsl(var(--card)/0.95)]">
        <CardHeader className="text-center space-y-2">
          <img src="/brand/star-up.svg" alt="" className="mx-auto h-16 w-16" />
          <CardTitle className="text-2xl">{t("loginPage.title")}</CardTitle>
          <CardDescription>
            {t("loginPage.sub")}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <Button asChild size="lg" className="w-full bg-[#5865F2] hover:bg-[#4752C4]">
            <a href={href}>{t("loginPage.cta")}</a>
          </Button>
          <p className="text-xs text-center text-[hsl(var(--muted-foreground))]">
            {t("loginPage.note")}
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
