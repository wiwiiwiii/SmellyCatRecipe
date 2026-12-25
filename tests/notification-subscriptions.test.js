const test = require("node:test");
const assert = require("node:assert/strict");

const { requestNotificationSubscriptions } = require("../services/notification-subscriptions");

test("subscription requests split configured templates into groups of at most three and record each action", async () => {
  const calls = [];
  const templates = [
    { templateKey: "owner_new_order", templateId: "owner-id", recipientRole: "owner", sourceAction: "cat_submit_order" },
    { templateKey: "cat_order_accepted", templateId: "accepted-id", recipientRole: "cat", sourceAction: "owner_accept_order" },
    { templateKey: "cat_order_cooking", templateId: "cooking-id", recipientRole: "cat", sourceAction: "owner_start_cooking" },
    { templateKey: "cat_order_completed", templateId: "completed-id", recipientRole: "cat", sourceAction: "owner_complete_order" },
    { templateKey: "cat_replacement_requested", templateId: "", recipientRole: "cat", sourceAction: "owner_request_replacement" },
  ];
  const api = {
    async listNotificationTemplates() {
      return { templates };
    },
    async recordNotificationSubscriptions(input) {
      calls.push({ type: "record", input });
    },
  };
  const requestedIds = [];

  const result = await requestNotificationSubscriptions({
    api,
    templateKeys: [
      "owner_new_order",
      "cat_order_accepted",
      "cat_order_cooking",
      "cat_order_completed",
      "cat_replacement_requested",
    ],
    async requestSubscribeMessage(tmplIds) {
      requestedIds.push(tmplIds);
      return Object.fromEntries(tmplIds.map((id) => [id, id === "cooking-id" ? "reject" : "accept"]));
    },
  });

  assert.deepEqual(requestedIds, [
    ["owner-id", "accepted-id", "cooking-id"],
    ["completed-id"],
  ]);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].input.results, [
    { templateKey: "owner_new_order", sourceAction: "cat_submit_order", status: "accept" },
    { templateKey: "cat_order_accepted", sourceAction: "owner_accept_order", status: "accept" },
    { templateKey: "cat_order_cooking", sourceAction: "owner_start_cooking", status: "reject" },
  ]);
  assert.deepEqual(calls[1].input.results, [
    { templateKey: "cat_order_completed", sourceAction: "owner_complete_order", status: "accept" },
  ]);
  assert.equal(result.accepted, 3);
});

test("subscription request failure is reported without throwing", async () => {
  const result = await requestNotificationSubscriptions({
    api: {
      async listNotificationTemplates() {
        throw new Error("backend unavailable");
      },
    },
    templateKeys: ["owner_new_order"],
  });

  assert.equal(result.requested, false);
  assert.equal(result.failed, true);
});

test("unconfigured templates do not invoke the WeChat authorization prompt", async () => {
  let requestCount = 0;
  const result = await requestNotificationSubscriptions({
    api: {
      async listNotificationTemplates() {
        return {
          templates: [{
            templateKey: "owner_new_order",
            templateId: "",
            recipientRole: "owner",
            sourceAction: "cat_submit_order",
          }],
        };
      },
    },
    templateKeys: ["owner_new_order"],
    async requestSubscribeMessage() {
      requestCount += 1;
      return {};
    },
  });

  assert.equal(result.available, 0);
  assert.equal(result.requested, false);
  assert.equal(requestCount, 0);
});

test("configured authorization prompt is invoked synchronously from the click handler", async () => {
  const events = [];
  const pending = requestNotificationSubscriptions({
    api: {
      async recordNotificationSubscriptions() {},
    },
    templateKeys: ["owner_new_order"],
    templates: [{
      templateKey: "owner_new_order",
      templateId: "owner-id",
      recipientRole: "owner",
      sourceAction: "cat_submit_order",
    }],
    requestSubscribeMessage() {
      events.push("prompt");
      return Promise.resolve({ "owner-id": "accept" });
    },
  });

  assert.deepEqual(events, ["prompt"]);
  await pending;
});
