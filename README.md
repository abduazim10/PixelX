# Pixel X — сайт и заявки в Telegram

Сайт — одна страница `index.html` с картинками и видео. Заявки из формы принимает функция `server/lead.js` (через `worker.js`): она проверяет данные и пересылает их в Telegram. Работает на Cloudflare Workers бесплатно.

## 1. Бот в Telegram

1. В Telegram откройте **@BotFather** → `/newbot` → придумайте имя и адрес бота.
2. BotFather пришлёт **токен** вида `123456789:AA...`. Никому его не отправляйте и не вставляйте в сайт.
3. Узнайте **chat id** — куда бот будет присылать заявки:
   - **В личку:** напишите своему боту `/start`. Потом откройте в браузере
     `https://api.telegram.org/bot<ТОКЕН>/getUpdates` и найдите `"chat":{"id":123456789` — это число и есть chat id.
   - **В группу (чтобы видели оба):** добавьте бота в группу, напишите там любое сообщение и откройте ту же ссылку. Id группы начинается с минуса, например `-1001234567890`.

## 2. Cloudflare (Worker)

Проект в Cloudflare — Worker `pixelx`, подключённый к репозиторию `abduazim10/PixelX`. Настройки берутся из `wrangler.jsonc`: сайт — статические файлы, `worker.js` отвечает только на `/api/lead` (заявки) и `/api/admin/*` (админка).

1. **Workers & Pages → pixelx → Settings → Variables and Secrets → Add** (это переменные Worker, не Build variables):
   - `TELEGRAM_BOT_TOKEN` — токен от BotFather, тип **Secret**;
   - `TELEGRAM_CHAT_ID` — chat id из шага 1, тоже **Secret**.
2. **Deployments → Retry build** (или любой пуш в `main`).
3. Откройте адрес Worker (вида `pixelx.<аккаунт>.workers.dev`, виден в **Overview** / **Domains**) и отправьте тестовую заявку.

После этого каждый пуш в `main` обновляет сайт сам.

## 3. Админка для видео: `/admin`

Страница `admin.html`, сервер `server/admin.js`. Видео и обложки сохраняются в папку `media/` этого репозитория, список — в `media/works.js`. Одно сохранение — один коммит в `main`, после него Cloudflare сам обновляет сайт (1–2 минуты).

1. GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**:
   - **Repository access:** Only select repositories → `PixelX`;
   - **Permissions → Repository permissions → Contents:** Read and write.
2. Cloudflare → **Workers & Pages → pixelx → Settings → Variables and Secrets → Add**, обе с типом **Secret**:
   - `GITHUB_TOKEN` — токен из шага 1;
   - `ADMIN_PASSWORD` — пароль для входа, от 12 символов.
3. Откройте `https://pixelx.uz/admin`.

- Видео: MP4 (H.264), до 25 МБ (больше не принимает Cloudflare).
- Репозиторий публичный: загруженные видео может скачать любой, удалённые остаются в истории Git и их можно вернуть.
- Когда срок токена закончится, админка скажет, что GitHub не принял ключ: создайте новый и замените `GITHUB_TOKEN`.
- Перед своими правками в коде делайте `git pull`: админка тоже создаёт коммиты.

## Если заявка не приходит

- На сайте «Не удалось отправить»: проверьте, что обе переменные добавлены в Variables and Secrets и сборка перезапущена.
- В группу не приходит: бот должен быть участником группы, а id — с минусом.
- Логи: проект в Cloudflare → **Observability** (или **Logs**).

## Защита формы

- Токен хранится только в секретах Cloudflare, в коде страницы его нет.
- Сервер сам проверяет услугу, имя (2–60 символов) и телефон (9–15 цифр).
- Скрытое поле-ловушка отсекает простых спам-ботов; заявки с других сайтов отклоняются.
- Если начнётся спам: Cloudflare → домен → **Security → WAF → Rate limiting rules**, правило на путь `/api/lead` (например, 5 запросов в минуту с одного адреса).

## Проверка кода

```
node --test tests/
```

Тесты работают с подменёнными Telegram и GitHub, ничего никуда не отправляют.

## На GitHub Pages

Копия на `abduazim10.github.io/PixelX` остаётся, но там нет сервера: форма покажет «Не удалось отправить», а админка не войдёт. Рабочий адрес — Cloudflare.

