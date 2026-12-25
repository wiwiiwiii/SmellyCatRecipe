const test = require("node:test");
const assert = require("node:assert/strict");

const { createPostgresApiClient } = require("../backend/api/postgres-api-client");

test("postgres api stores each accepted template with its own source action", async () => {
  const calls = [];
  const api = createPostgresApiClient({
    pool: {
      async query(sql, params) {
        calls.push({ params, sql });
        return { rows: [] };
      },
    },
  });

  await api.recordNotificationSubscriptions({
    results: [
      { templateKey: "cat_order_accepted", sourceAction: "owner_accept_order", status: "accept" },
      { templateKey: "cat_order_cooking", sourceAction: "owner_start_cooking", status: "reject" },
    ],
  }, { id: "usr_cat", role: "cat" });

  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /id\s*=\s*excluded\.id/);
  assert.match(calls[0].sql, /claimed_at\s*=\s*null/);
  assert.deepEqual(calls.map(({ params }) => params.slice(1)), [
    ["usr_cat", "cat_order_accepted", "owner_accept_order", "accept"],
    ["usr_cat", "cat_order_cooking", "owner_start_cooking", "reject"],
  ]);
});

test("postgres api rejects a subscription registered for the wrong user role", async () => {
  const api = createPostgresApiClient({
    pool: { async query() { return { rows: [] }; } },
  });

  await assert.rejects(
    api.recordNotificationSubscriptions({
      results: [{ templateKey: "owner_new_order", sourceAction: "cat_submit_order", status: "accept" }],
    }, { id: "usr_cat", role: "cat" }),
    { code: "INVALID_NOTIFICATION_SUBSCRIPTION", statusCode: 400 },
  );
});

test("postgres api validates the whole subscription batch before writing any results", async () => {
  const calls = [];
  const api = createPostgresApiClient({
    pool: {
      async query(sql, params) {
        calls.push({ params, sql });
        return { rows: [] };
      },
    },
  });

  await assert.rejects(
    api.recordNotificationSubscriptions({
      results: [
        { templateKey: "cat_order_accepted", sourceAction: "owner_accept_order", status: "accept" },
        { templateKey: "cat_order_cooking", sourceAction: "owner_accept_order", status: "accept" },
      ],
    }, { id: "usr_cat", role: "cat" }),
    { code: "INVALID_NOTIFICATION_SUBSCRIPTION", statusCode: 400 },
  );

  assert.equal(calls.length, 0);
});

test("postgres api rejects malformed subscription results as client errors", async () => {
  const api = createPostgresApiClient({
    pool: { async query() { throw new Error("should not write"); } },
  });

  await assert.rejects(
    api.recordNotificationSubscriptions({ results: [null] }, { id: "usr_cat", role: "cat" }),
    { code: "INVALID_NOTIFICATION_SUBSCRIPTION", statusCode: 400 },
  );
});
