# Cyber Clash: Async Arena (Telegram Mini App)

Асинхронный кибер-автобаттлер для Telegram Mini App:
- **Фронтенд:** Vite + TypeScript + HTML5 Canvas (деплой на **GitHub Pages**).
- **Бэкенд:** **Cloudflare Workers + D1 SQLite** (валидация `initData` Telegram, подбор реальных снимков отрядов, серверная симуляция боя, рейтинг MMR и дуэли по ссылке).
- **Общий движок (`shared/`):** единая детерминированная боевая логика для клиента и сервера.

## Локальный запуск

1. Установить зависимости:
   ```bash
   npm --prefix frontend install
   npm --prefix worker install
   ```
2. Запустить фронтенд (работает сразу — без бэкенда включается локальный оффлайн-режим с ботами):
   ```bash
   npm run dev:frontend
   ```
3. Запустить тесты боевого движка:
   ```bash
   npm test
   ```

## Деплой бэкенда (Cloudflare Workers + D1)

1. Создать базу D1 и вписать `database_id` в `worker/wrangler.toml`:
   ```bash
   cd worker
   npx wrangler d1 create cyber_clash_db
   npm run db:init:remote
   ```
2. Добавить токен Telegram-бота в секреты Worker:
   ```bash
   npx wrangler secret put BOT_TOKEN
   ```
3. Задеплоить Worker:
   ```bash
   npm run deploy
   ```

## Деплой фронтенда (GitHub Pages)

1. В настройках репозитория GitHub: **Settings → Pages → Source: GitHub Actions**.
2. В **Settings → Secrets and variables → Actions → Variables** добавить переменную `VITE_API_URL` со ссылкой на ваш Worker (например, `https://cyber-clash-worker.<account>.workers.dev`).
3. Сделать `git push` в ветку `main` — GitHub Actions автоматически соберёт и опубликует Mini App.
4. Ссылку GitHub Pages указать в `@BotFather` (`/newapp` или кнопка меню бота).
