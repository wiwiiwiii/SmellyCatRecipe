# Backend

## Scope

The backend is a small self-hosted Node.js service for the WeChat mini program. The current pre-deploy backbone includes:

- JSON health endpoint.
- WeChat login through `wx.login()` code exchange and server-issued app tokens.
- Owner/cat role mapping from configured WeChat `openid` values.
- PostgreSQL connection.
- Versioned SQL migrations.
- Menu item repository and owner menu write endpoints.
- Order creation, current/history reads, read markers, owner cooking actions, replacement confirmation, and cancellation.
- WeChat subscription message sending, subscription-result recording, and notification logs.
- Menu seed script based on the current mini program menu data.

## Requirements

- Node.js 22 or compatible modern Node runtime.
- PostgreSQL 14+.
- `DATABASE_URL` pointing at the target database.
- `TOKEN_SECRET` set to a long random value.
- WeChat Mini Program AppID/AppSecret and the bound owner/cat `openid` values.

Example local database:

```bash
createdb smelly_cat_recipe
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/smelly_cat_recipe
export TOKEN_SECRET=local-development-secret-change-before-deploy
```

## Commands

Install dependencies:

```bash
npm install
```

Apply migrations:

```bash
npm run backend:migrate
```

Seed menu items:

```bash
npm run backend:seed
```

The seed inserts only missing starter dishes from `data/menu.js`. Existing
database rows remain unchanged, including names, descriptions, tags, meal/mood
recommendations, cooking times, visibility, and timestamps. Manage the live menu
through the owner's menu maintenance page; rerunning the seed does not reset it.

Start the API:

```bash
npm run backend:dev
```

Start local Postgres and API with Docker:

```bash
docker compose up --build
```

Check the server:

```bash
curl http://localhost:3000/health
```

Expected response:

```json
{
  "service": "smelly-cat-recipe-api",
  "status": "ok"
}
```

## Migration Rules

- Every database structure change gets a new SQL file in `backend/db/migrations`.
- Migration filenames use an increasing numeric prefix, for example `001_initial_schema.sql`.
- The runner records applied migrations in `schema_migrations`.
- Migrations run in a transaction and are skipped if already recorded.
- Do not edit a migration after it has been merged and applied outside your local database. Add a new migration instead.

## Environment

For local development, use `.env.example` as the source for local settings. For
the server, start from `.env.production.example` and keep real credentials in
the ignored `.env.production` file. The tracked examples contain the selected
template IDs and `WECHAT_MINIPROGRAM_STATE=trial` for experience-version tests;
replace the database and openid placeholders with the server's existing values.

在微信公众平台添加这五个订阅消息模板后，将各自的模板 ID 填入对应环境变量。当前已选模板的字段如下，服务端会按模板分别发送对应字段：

| 用途 | 模板标题 | 字段 |
| --- | --- | --- |
| 主人收到新点餐 | 新订单通知 | `thing13` 订单内容、`time19` 下单时间、`thing12` 备注 |
| 咪收到接单 | 接单通知 | `thing1` 订单信息、`thing2` 订单状态、`time3` 接单时间 |
| 咪收到开始做饭 | 订单进度提醒 | `thing16` 产品名称、`thing10` 进度内容、`time12` 处理时间 |
| 咪收到做饭完成 | 订单完成通知 | `thing5` 商品名称、`time2` 完成时间、`thing4` 备注 |
| 咪收到换菜请求 | 订单变更提醒 | `phrase9` 订单状态、`thing12` 变更原因、`date7` 变更时间 |

For local Docker Compose development, copy `docker-compose.override.yml.example` to
`docker-compose.override.yml` and fill the real WeChat secret there. The override
file is ignored by Git and is auto-loaded by Docker Compose:

```yaml
services:
  api:
    environment:
      WECHAT_APP_ID: wx51db6b92804d602e
      WECHAT_APP_SECRET: replace-with-your-wechat-app-secret
      WECHAT_CAT_OPENIDS: replace-with-cat-openid
      WECHAT_MASTER_OPENIDS: replace-with-master-openid
```

To get openids, first get a one-time `wx.login` code from the WeChat account you
want to bind. In WeChat DevTools Console, or a real-device debugging Console, run:

```js
wx.login({
  success(res) {
    console.log("wx.login raw:", JSON.stringify(res));
    const code = res && res.code;
    console.log("wx.login code:", code || "NO_CODE");
    if (code) {
      wx.setClipboardData({ data: code });
      wx.showModal({ title: "wx.login code", content: code, showCancel: false });
    }
  },
  fail(err) {
    console.error("wx.login fail:", JSON.stringify(err));
  },
  complete(res) {
    console.log("wx.login complete:", JSON.stringify(res));
  },
});
```

Then exchange that short-lived code locally. Do not paste the AppSecret into chat
or commit it to Git:

```bash
export WECHAT_APP_ID=wx51db6b92804d602e
printf "WeChat AppSecret: "
read -s WECHAT_APP_SECRET
echo
export WECHAT_APP_SECRET
npm run wechat:openid -- paste-wx-login-code-here
unset WECHAT_APP_SECRET
```

Repeat once with the owner's WeChat account and once with the cat's WeChat
account, then put the two returned openids into `docker-compose.override.yml`.

`WECHAT_ALLOW_UNKNOWN_CAT=false` is the production default for a private app. Any WeChat user whose `openid` is not listed in `WECHAT_CAT_OPENIDS` or `WECHAT_MASTER_OPENIDS` receives `WECHAT_OPENID_NOT_ALLOWED`. `WECHAT_OWNER_OPENIDS` is still accepted as a legacy fallback, but new local and deployment config should use `WECHAT_MASTER_OPENIDS`.

Subscription message sending uses the configured template IDs and the field mapping above. `thing` values are limited to 20 Unicode characters. The replacement status in `phrase9` is the short text `换菜`; the explanation goes in `thing12`. `time` values use `YYYY-MM-DD HH:mm`; `date7` uses `YYYY-MM-DD`. All message times and dates use `Asia/Shanghai`, independently of the server timezone.

Use `WECHAT_MINIPROGRAM_STATE=trial` for experience-version testing and `formal` for release.

## Mini Program Connection

Set `API_BASE_URL` in `services/api-config.js` to the HTTPS API base URL before uploading a backend-connected build:

```js
const API_BASE_URL = "https://api.example.com/v1";
```

Leave it blank for mock-only local UI work.

The Mini Program must add the API host as a WeChat `request` legal domain before real-device testing or release upload.

## Deployment Checklist

For the full production server runbook, see `docs/deployment.md`.

1. Provision PostgreSQL and set all backend environment variables, including WeChat template IDs.
2. Run `npm run backend:migrate` against the production database.
3. Run `npm run backend:seed` once to load the starter menu.
4. Start `node backend/server.js` behind an HTTPS domain.
5. Set `services/api-config.js` to the production `/v1` base URL.
6. Configure the same API host in the WeChat Mini Program request legal domain list.
7. Use WeChat DevTools to compile, preview on both identities, then upload an experience version.
