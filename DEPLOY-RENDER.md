# Yadda ake saka Labour Congress backend a Render (Hausa, mataki-mataki)

Wannan backend yana amfani da **Prisma + Postgres (Prisma Postgres)**. Idan ka bi matakan nan daidai, babu matsala.

## 1. Ɗauki adireshin database daga Prisma Console
1. Shiga **console.prisma.io** → ka bude project ɗinka → **Prisma Postgres** database.
2. Ka nemi **Connection string / Direct connection (TCP)**. Yana farawa da `postgres://` (**BA** `prisma+postgres://` ba).
3. Kwafi shi. Wannan shi ne `DATABASE_URL`. **Kar ka tura shi cikin chat ko wurin jama'a.** Idan ya fita, ka canza (rotate) shi a Console.
4. A wannan app ɗin za ka iya barin `?sslmode=require` a ƙarshensa — app ɗin yana sarrafa shi da kansa.

## 2. Saka code a GitHub
1. Ƙirƙiri sabon repository a GitHub (misali `LABOUR-CONGRESS-BACKEND`).
2. **Add file → Upload files** → ka ja duk abin da ke cikin zip ɗin backend (ba da `node_modules` ba) → **Commit changes**.
3. Ka tabbata ka ga `package.json`, `prisma/`, `src/`, `render.yaml` a farkon repository (ba cikin wani folder ba).

## 3. Ƙirƙiri Web Service a Render
1. **New → Web Service** → ka haɗa repository ɗin.
2. Runtime: **Node**. Build Command: `npm install`. Start Command: `npm start`. Health Check Path: `/health`.
3. A **Environment** ka saka (ka kula da rubutun sunayen — babu kuskure!):

| Suna | Daraja |
|---|---|
| `DATABASE_URL` | adireshin daga Prisma Console |
| `DB_SSL` | `true` |
| `NODE_VERSION` | `22` |
| `NODE_ENV` | `production` |
| `JWT_SECRET` | dogon rubutu na sirri, akalla haruffa 32 (ko Render ya samar da shi) |
| `GM_NAME` | sunan Shugaba |
| `GM_EMAIL` | imel ɗin Shugaba |
| `GM_PASSWORD` | kalmar sirri mai haruffa 10 ko fiye (haruffa da lambobi) |
| `ORG_CODE` | `KLC` (gajeren sunan da zai shiga cikin lambobi) |
| `ORG_NAME` | cikakken sunan kungiya |
| `FRONTEND_URL` | adireshin shafinka a Whogohost, misali `https://www.shafinka.com` (babu `/` a ƙarshe) |

4. Danna **Create Web Service**. A farko app ɗin zai gina tables ɗin database da kansa (`prisma migrate deploy`) — ba sai ka yi komai ba.

## 4. Duba cewa yana aiki
- Buɗe `https://SUNAN-SERVICE.onrender.com/health` → ya kamata ka ga `{"status":"ok","db":"up"}`.
- A **Logs** ka ga: `President account created. Login ID: PRS-0001`.
- Idan ba ka saka `GM_PASSWORD` ba, Logs za su nuna **kalmar sirri ta sau ɗaya** (ONE-TIME PASSWORD). Kwafe ta nan da nan; za a sa ka canza ta idan ka shiga.

## 5. Shiga a karon farko
- Login ID: `PRS-0001` ko imel ɗin da ka saka a `GM_EMAIL`.
- Ka canza kalmar sirri idan an buƙata, sa'an nan:
  1. **Settings** → saka suna, launuka, kason Congress (per-capita %).
  2. **Officers & access** → ƙirƙiri Babban Sakatare, Mai Kudi, da sauransu. Kalmar sirri ta farko tana fitowa **sau ɗaya** kawai.
  3. **Unions** → ƙara kungiyoyi → **Branches** → **Members**.
  4. A shafin mamba: **Create / reset login** don ba shi damar shiga portal.

## 6. Matsaloli da mafita
| Matsala | Mafita |
|---|---|
| `Environment variable not found: DATABASE_URL` | ba ka saka `DATABASE_URL` ba, ko kuskuren rubutu a sunan |
| `P1001 / Can't reach database` | adireshin ba daidai ba ne — ka tabbata TCP ne (`postgres://`), ba `prisma+postgres://` ba |
| `self-signed certificate` | ka saka `DB_SSL=true` (kar ka saka `DB_SSL_STRICT`) |
| Shafi yana cewa "Cannot reach the server" | `FRONTEND_URL` ba daidai ba ne ko `config.js` na frontend bai da adireshin Render |
| Kasa shiga: "Wrong ID or password" | duba `PRS-0001` da kalmar sirri; bayan gwaji 8 ba daidai ba ana jira mintuna 15 |
| Free plan yana barci | buƙatar farko tana ɗaukar ~50 seconds; wannan al'ada ne |

## 7. Tsaro
- Kar ka tura `DATABASE_URL`, `JWT_SECRET`, ko kalmomin sirri cikin chat.
- Canza kalmar sirri ta Shugaba da zarar ka shiga; share `GM_PASSWORD` daga Render bayan ka shiga a karon farko (ba lallai ba ne, amma yana da kyau).
- A **Backup & tools** ka riƙa saukar da ajiya (JSON) akai-akai.
