# Локальный запуск на Windows

Установите Node.js 24+. Откройте папку репозитория в PowerShell. Для демо ключи не нужны.

1. Запустите локальный HTTP-сервис. Оставьте окно открытым.

   ```powershell
   npm start
   ```

2. Во втором окне PowerShell из той же папки импортируйте workflow и запустите n8n.

   ```powershell
   $env:N8N_USER_FOLDER = (Join-Path (Get-Location) '.n8n')
   $env:N8N_LISTEN_ADDRESS = '127.0.0.1'
   $env:N8N_HOST = '127.0.0.1'
   npx --yes n8n@2.50.8 import:workflow --input=workflows/lead-intake.json
   npx --yes n8n@2.50.8 publish:workflow --id=LeadIntakeDemo01
   npx --yes n8n@2.50.8 start
   ```

3. В третьем окне отправьте пробную заявку и запустите 50 проверок.

   ```powershell
   $body = @{ id = 'demo-01'; text = 'Подберите тариф и укажите стоимость' } | ConvertTo-Json
   Invoke-RestMethod 'http://127.0.0.1:5678/webhook/lead-intake' -Method Post -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($body))
   npm run benchmark
   ```

Команда `npm test` проверяет классификатор и обработку ответа модели. `npm run benchmark -- --service` прогоняет ту же выборку напрямую через HTTP-сервис, без запущенного n8n. Файлы заявок сохраняются в `data/`. Проект рассчитан на локальное демо. Для внешнего вебхука понадобится аутентификация входящих запросов.

## LLM

Скопируйте `.env.example` в `.env`, задайте `LLM_API_KEY`, `LLM_MODEL` и при необходимости `LLM_CHAT_URL`. Перезапустите `npm start`. Эндпоинт модели должен принимать Chat Completions и поддерживать формат JSON-объекта. В режиме LLM текст заявки отправляется настроенному провайдеру. Для испытаний используйте синтетические данные.

## CRM-адаптер

При заданном `CRM_BASE_URL` сервис вызывает `PUT /leads/{id}` с JSON `id`, `text`, `category`. `CRM_TOKEN` отправляется как Bearer-токен, если он задан. Эндпоинт должен поддерживать обновление по ID и возвращать HTTP 2xx при успешной записи. Для CRM с другим контрактом нужен адаптер. Очередь оператора остаётся локальной.
