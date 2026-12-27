# Server Deployment Todo

For the server-side Codex working on the Baota Linux host. Deploy only after the
release change has passed GitHub checks and has been merged into `main`.

## 1. Verify the release source

- [ ] In the existing server checkout, run `git fetch --prune origin`.
- [ ] Switch to `main` and fast-forward from `origin/main`:

  ```bash
  git switch main
  git pull --ff-only origin main
  git rev-parse --short HEAD
  ```

- [ ] Report the deployed commit SHA. Do not deploy an unmerged local `qa` tree.
- [ ] Record the currently deployed commit before changing it for rollback reference.

## 2. Configure subscription messages

Edit the server's existing `.env.production` in place. Preserve its database
password, `DATABASE_URL`, `TOKEN_SECRET`, WeChat AppSecret, and both openid lists.
Do not print or send those secret values in logs, chat, or a report.

Set these public template IDs and keep trial state while testing the experience
version:

```dotenv
WECHAT_TEMPLATE_OWNER_NEW_ORDER=BfsaK1HpBBX2llEzFWlAN7MXamnQCC92ptv83VApR6s
WECHAT_TEMPLATE_CAT_ORDER_ACCEPTED=1KgiK4ffbjMZxwC7e3Z5u9Xbs0qZGvbpEITf0sPQ3FA
WECHAT_TEMPLATE_CAT_ORDER_COOKING=GhQKtH5j0as1YIF_mnydhV_MK4C7vpX65UJDpAdkG7c
WECHAT_TEMPLATE_CAT_ORDER_COMPLETED=BvVXZHKjHukMpVw7u5m7YvtJWLdV-25jGQJU17A9iSQ
WECHAT_TEMPLATE_CAT_REPLACEMENT_REQUESTED=USrrYbs7j9HdU7GyTNil1mbbQlmdg87DIe5KJnp_ft0
WECHAT_MINIPROGRAM_STATE=trial
```

The message payload fields are:

| Environment variable | WeChat fields |
| --- | --- |
| `WECHAT_TEMPLATE_OWNER_NEW_ORDER` | `thing13`, `time19`, `thing12` |
| `WECHAT_TEMPLATE_CAT_ORDER_ACCEPTED` | `thing1`, `thing2`, `time3` |
| `WECHAT_TEMPLATE_CAT_ORDER_COOKING` | `thing16`, `thing10`, `time12` |
| `WECHAT_TEMPLATE_CAT_ORDER_COMPLETED` | `thing5`, `time2`, `thing4` |
| `WECHAT_TEMPLATE_CAT_REPLACEMENT_REQUESTED` | `phrase9`, `thing12`, `date7` |

## 3. Deploy and verify

- [ ] Check the existing Compose services before deployment:

  ```bash
  docker compose -f docker-compose.prod.yml ps
  ```

- [ ] Rebuild and restart the API. This command applies pending migrations and
  runs the idempotent menu seed before starting the server:

  ```bash
  docker compose -f docker-compose.prod.yml up -d --build
  ```

- [ ] Inspect startup logs and health:

  ```bash
  docker compose -f docker-compose.prod.yml logs --tail=100 api
  curl --fail --show-error https://api.nerdzzh.top/health
  ```

- [ ] Confirm the API is healthy and do not expose environment dumps in logs.
- [ ] Confirm an existing edited or hidden menu item retains its settings after
  the API restarts. Menu seeding now inserts only missing starter dishes and
  preserves existing database rows; it cannot restore edits overwritten by an
  earlier release.
- [ ] Report deployed commit, migration/startup result, health result, and any
  notification send errors without including credentials or openids.

## 4. Rollback

If the new API fails its health check, restore the previously recorded commit in
the server checkout and rebuild the API. Do not delete PostgreSQL volumes or
manually reverse migrations. If a migration itself needs correction, stop and
report the failure so a forward corrective migration can be prepared.

Keep `WECHAT_MINIPROGRAM_STATE=trial` during experience-version testing. Change
it to `formal` only after the Mini Program is formally released and the API is
intended to send links to the formal version.
