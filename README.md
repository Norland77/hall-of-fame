# Зал слави

Особистий зал слави пройдених ігор. Сайт живе на **GitHub Pages**, дані — в **Supabase**, обкладинки підтягуються з **IGDB** через **Cloudflare Worker**. Усе безкоштовно.

```
docs/            сайт для GitHub Pages (index.html, app.js, config.js, vendor/)
supabase/        schema.sql — таблиці, права доступу, сховище обкладинок
worker/          Cloudflare Worker: пошук ігор в IGDB, проксі обкладинок, щоденний «будильник» для Supabase
```

## Скільки це коштує

| Сервіс | Безкоштовний ліміт | Чого вистачає |
|---|---|---|
| GitHub Pages | публічний репозиторій | сайт |
| Supabase Free | 500 МБ база, 1 ГБ файлів, 2 проєкти | десятки тисяч ігор і сотні своїх обкладинок |
| Cloudflare Workers Free | 100 000 запитів на добу, 5 cron-тригерів | з величезним запасом |
| IGDB (через Twitch) | безкоштовно для некомерційного використання | пошук і обкладинки |

Важливе про Supabase Free: проєкт **призупиняється після тижня без активності**. Дані при цьому не зникають, проєкт можна відновити кнопкою. Щоб цього не ставалося, Worker раз на день робить легкий запит до бази (див. `crons` у `worker/wrangler.toml`). Автоматичних резервних копій на безкоштовному тарифі немає, тому на сайті є кнопка **«Завантажити резервну копію (JSON)»** — тисни її час від часу.

---

## 1. Supabase — база даних

1. Зареєструйся на <https://supabase.com> → **New project**. Регіон — Frankfurt (eu-central-1), пароль бази збережи в менеджері паролів.
2. **SQL Editor → New query** → встав увесь вміст `supabase/schema.sql` → **Run**. Мають з'явитися таблиці `games` і `runs` та сховище `covers`.
3. **Authentication → URL Configuration**:
   - **Site URL**: `https://ТВІЙ-ЛОГІН.github.io/НАЗВА-РЕПО/`
   - **Redirect URLs**: додай той самий адрес і `http://localhost:8080/`
4. **Project Settings → Data API** → скопіюй **Project URL**.
   **Project Settings → API Keys** → скопіюй **Publishable key** (або legacy **anon public**).
   ⚠️ Ключ `service_role` / `secret` нікуди не вставляй — він обходить усі права доступу.

## 2. Twitch / IGDB — ключі для обкладинок

1. На акаунті Twitch увімкни двофакторну автентифікацію (без неї консоль розробника не пустить).
2. <https://dev.twitch.tv/console/apps> → **Register Your Application**:
   - Name: будь-яка, наприклад `hall-of-fame-ТВІЙЛОГІН`
   - OAuth Redirect URLs: `http://localhost`
   - Category: Website Integration
   - Client Type: **Confidential**
3. Відкрий застосунок → скопіюй **Client ID** → **New Secret** → скопіюй **Client Secret**.

## 3. Cloudflare Worker

Потрібен Node.js (у тебе вже є).

1. Зареєструйся на <https://dash.cloudflare.com>.
2. Відкрий `worker/wrangler.toml` і впиши:
   - `ALLOWED_ORIGINS` — `https://ТВІЙ-ЛОГІН.github.io,http://localhost:8080`
   - `SUPABASE_URL` — Project URL з кроку 1.4
3. У терміналі:
   ```bash
   cd worker
   npx wrangler login
   npx wrangler secret put TWITCH_CLIENT_ID       # встав Client ID
   npx wrangler secret put TWITCH_CLIENT_SECRET   # встав Client Secret
   npx wrangler secret put SUPABASE_KEY           # встав Publishable / anon ключ
   npx wrangler deploy
   ```
4. Wrangler покаже адресу на кшталт `https://hall-of-fame-api.ТВІЙ-САБДОМЕН.workers.dev`.
   Перевір: відкрий `…workers.dev/search?q=witcher` — має прийти список ігор.

## 4. Налаштування сайту

Відкрий `docs/config.js` і впиши `SUPABASE_URL`, `SUPABASE_KEY` (publishable / anon) та `WORKER_URL`. Ці значення публічні, їх можна комітити: захист забезпечують правила Row Level Security у базі.

## 5. Перший запуск і вхід

1. Локально:
   ```bash
   cd docs
   python -m http.server 8080
   ```
   Відкрий <http://localhost:8080/>.
2. **Увійти** → введи свою пошту → відкрий лист від Supabase і натисни посилання. Повернешся на сайт уже власником: з'являться «Додати гру», редагування й етапи.
3. **Закрий реєстрацію для інших:** Supabase → **Authentication → Sign In / Providers** → вимкни **Allow new users to sign up**. Тепер увійти зможеш лише ти.
4. Необов'язково: Supabase → **Authentication → Users** → скопіюй свій **User ID** у `OWNER_ID` у `config.js`.

## 6. GitHub Pages

```bash
git init
git add .
git commit -m "Зал слави"
git branch -M main
git remote add origin https://github.com/ТВІЙ-ЛОГІН/НАЗВА-РЕПО.git
git push -u origin main
```

На GitHub: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `/docs`** → Save. За хвилину сайт буде на `https://ТВІЙ-ЛОГІН.github.io/НАЗВА-РЕПО/`.

Перевір, що цей адрес є в Supabase (Site URL, Redirect URLs) і в `ALLOWED_ORIGINS` Worker (після зміни — `npx wrangler deploy`).

---

## Як це працює

- **Відвідувачі** бачать зал у режимі читання. Редагувати може лише залогінений власник — це перевіряє сама база (RLS), а не сторінка.
- **Додавання гри:** починаєш вводити назву → сторінка питає Worker → Worker шукає в IGDB → вибираєш гру зі списку → в базу записується id обкладинки й рік виходу.
- **Обкладинки** віддає Worker (`/img/<id>`) з правильними заголовками, тому вони працюють і в 3D-сцені. Свою картинку можна завантажити з картки гри — вона ляже в Supabase Storage.
- **Етапи:** у кожного проходження є дати «Сюжет», «DLC», «100%». Кілька проходжень однієї гри — окремі записи в таблиці `runs`.

## Якщо щось не працює

- *«Не вдалося завантажити дані»* — перевір `config.js`, а також чи не призупинено проєкт у Supabase (Dashboard → Restore).
- *Не приходить лист для входу* — безкоштовний вбудований поштовик Supabase має невеликий ліміт листів на годину; зачекай або перевір «Спам».
- *Пошук ігор порожній* — відкрий `…workers.dev/search?q=witcher`; якщо помилка, перевір секрети Twitch (`npx wrangler secret list`) і логи (`npx wrangler tail`).
- *Обкладинки не вантажаться* — адреса Worker у `config.js` має бути без `/` в кінці.

## Кінозал (фільми й серіали)

На тій самій сторінці є перемикач **Ігри / Кіно** (адреса `…/hall-of-fame/#films` відкриває одразу кінозал).

- **Дані** зберігаються в Cloudflare D1 (база `hall-of-fame`, безкоштовно до 5 ГБ). Таблиця створюється сама при першому запиті до Worker.
- **Змінювати** може лише власник: Worker перевіряє токен входу Supabase і порівнює користувача з `OWNER_ID` у `worker/wrangler.toml`. Читати може будь-хто.
- **Пошук і постери**: IMDb (підказки пошуку), українська назва, режисер, тривалість і жанри: Wikidata, кількість сезонів: TVmaze. Ключі не потрібні.
- **Резервна копія**: кнопка внизу кінозалу (JSON). Також D1 сам зберігає історію змін за 30 днів (Time Travel).
- Після змін у `worker/` достатньо `cd worker && npx wrangler deploy`.

### Колекції кінозалу
Колекції («Військові», «Про гроші й фінанси»…) наповнюються автоматично: правило — список ключових слів, які шукаються в темах і жанрах Wikidata (`/msignals`), жанрах і країні OMDb та, за бажанням, в описі. На картці фільму можна вручну додати чи прибрати його з будь-якої колекції — ручне рішення важливіше за правило (`doc.cols = {add, rm}`). Список колекцій зберігається в D1 (`/meta/collections`), змінює лише власник. Теги — вільні, можна додати свій у формі.

#### Claude, перевірка й умови
- **Claude** (`POST /classify`, лише власник) читає теми, жанри й опис фільму та розкладає його по колекціях: `yes` — додається сам, `maybe` — іде в «Перевірити». Результат зберігається у фільмі (`doc.ai`), для кожної колекції окремо, тож нова чи змінена колекція перерозбирає фільми лише для себе. Модель `claude-opus-5-5`, effort `low`, структурована відповідь (zod). Потрібен секрет `ANTHROPIC_API_KEY` у Worker; без нього працюють ключові слова й умови.
- **Перевірити** — сумнівні пропозиції (Claude «можливо», ключове слово, з яким Claude не згоден, слово лише в описі). «Так» → `cols.add`, «Ні» → `cols.rm`.
- **Умови** — колекції за полями: рік, моя оцінка, IMDb, різниця з IMDb, перегляди, тривалість, тип, статус, режисер, сервіс, мова, тег, жанр, країна. Разом з темою умови її звужують, без теми — самі визначають колекцію.
