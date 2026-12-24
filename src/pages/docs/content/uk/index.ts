import type { DocsContent } from "../types"
import { start } from "./start"
import { community } from "./community"
import { activity } from "./activity"
import { stream } from "./stream"
import { platforms } from "./platforms"
import { guard } from "./guard"
import { more } from "./more"
import { modules } from "./modules"
import { together } from "./together"

const all = [...start, ...community, ...activity, ...stream, ...platforms, ...guard, ...more, ...modules, ...together]

const content: DocsContent = {
  lang: "uk",
  categories: [
    { id: "start", icon: "new", title: "Початок роботи", desc: "Додай бота і зроби перші налаштування за 10 хвилин", slugs: ["overview", "add-bot", "dashboard", "first-setup", "free-premium"] },
    { id: "community", icon: "chat", title: "Спільнота", desc: "Привітання, ролі, тікети, розіграші, опитування, дні народження", slugs: ["welcome", "role-picker", "messages", "tickets", "giveaways", "polls", "birthdays", "custom-commands", "server-stats"] },
    { id: "activity", icon: "goals-timers", title: "Активність", desc: "Рівні, XP, звання і спільні цілі сервера", slugs: ["leveling", "goals", "weekly-recap"] },
    { id: "stream", icon: "stream-scenes", title: "Стрім", desc: "Twitch, TikTok, YouTube, Kick і Stream Shield", slugs: ["stream-alerts", "twitch-events", "live-role", "stream-schedule", "tiktok", "youtube", "kick", "stream-shield"] },
    { id: "guard", icon: "alerts", title: "Захист", desc: "Модерація, автомод, антирейд, логи", slugs: ["moderation", "security", "server-logs", "alerts"] },
    { id: "bot", icon: "reviews", title: "Бот", desc: "Своє ім'я та аватар бота на сервері", slugs: ["personalization"] },
    { id: "shop", icon: "overlays", title: "Магазин серверів", desc: "Готові сервери і їх встановлення в кілька кліків", slugs: ["buy-server", "install-server", "after-install"] },
    { id: "help", icon: "faq", title: "Довідка", desc: "Команди, права бота, часті проблеми", slugs: ["commands", "bot-permissions", "troubleshooting"] },
  ],
  articles: Object.fromEntries(all.map((a) => [a.slug, a])),
}

export default content
