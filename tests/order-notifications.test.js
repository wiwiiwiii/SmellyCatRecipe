const test = require("node:test");
const assert = require("node:assert/strict");
const { createWechatSubscribeService } = require("../backend/notifications/wechat-subscribe-service");

const {
  ACTION_NOTIFICATIONS,
  buildNotificationData,
  sendOrderNotification,
} = require("../backend/notifications/order-notifications");

test("order notifications use the configured WeChat keyword fields for each template", () => {
  const order = {
    itemNames: ["番茄炒蛋盖饭", "可乐鸡翅"],
    mealTime: "lunch",
    status: "submitted",
    updatedAt: new Date("2026-12-23T04:05:00.000Z"),
  };

  assert.deepEqual(buildNotificationData(order, ACTION_NOTIFICATIONS.cat_submit_order), {
    thing13: { value: "番茄炒蛋盖饭、可乐鸡翅" },
    time19: { value: "2026-12-23 12:05" },
    thing12: { value: "咪点了午饭" },
  });
  assert.deepEqual(buildNotificationData(order, ACTION_NOTIFICATIONS.owner_accept_order), {
    thing1: { value: "番茄炒蛋盖饭、可乐鸡翅" },
    thing2: { value: "已接单" },
    time3: { value: "2026-12-23 12:05" },
  });
  assert.deepEqual(buildNotificationData(order, ACTION_NOTIFICATIONS.owner_start_cooking), {
    thing16: { value: "番茄炒蛋盖饭、可乐鸡翅" },
    thing10: { value: "主人开火啦" },
    time12: { value: "2026-12-23 12:05" },
  });
  assert.deepEqual(buildNotificationData(order, ACTION_NOTIFICATIONS.owner_complete_order), {
    thing5: { value: "番茄炒蛋盖饭、可乐鸡翅" },
    time2: { value: "2026-12-23 12:05" },
    thing4: { value: "可以吃啦" },
  });
  assert.deepEqual(buildNotificationData(order, ACTION_NOTIFICATIONS.owner_request_replacement), {
    phrase9: { value: "换菜" },
    thing12: { value: "主人想换一道菜" },
    date7: { value: "2026-12-23" },
  });
});

test("notification timestamps are formatted in China time regardless of server timezone", () => {
  const data = buildNotificationData({
    itemNames: ["番茄炒蛋盖饭"],
    mealTime: "dinner",
    updatedAt: new Date("2026-12-23T16:05:00.000Z"),
  }, ACTION_NOTIFICATIONS.owner_accept_order);

  assert.deepEqual(data.time3, { value: "2026-12-24 00:05" });
  const replacement = buildNotificationData({
    itemNames: [],
    updatedAt: new Date("2026-12-23T16:05:00.000Z"),
  }, ACTION_NOTIFICATIONS.owner_request_replacement);
  assert.deepEqual(replacement.date7, { value: "2026-12-24" });
});

test("notification text keeps complete Unicode characters within the keyword length limit", () => {
  const expected = "菜".repeat(19) + "\u{1F35C}";
  const note = expected + "结束";
  const data = buildNotificationData({
    itemNames: [note],
    note,
    updatedAt: new Date("2026-12-23T04:05:00.000Z"),
  }, ACTION_NOTIFICATIONS.cat_submit_order);

  assert.equal(data.thing13.value, expected);
  assert.equal(data.thing12.value, expected);
});

test("new order message sends the stored note and real keyword fields to WeChat", async () => {
  const requests = [];
  const pool = createNotificationPool({
    subscriptionStatus: "accept",
    order: { note: "少放辣椒" },
  });
  const notificationService = createWechatSubscribeService({
    env: {
      WECHAT_APP_ID: "test-app-id",
      WECHAT_APP_SECRET: "test-secret",
      WECHAT_TEMPLATE_OWNER_NEW_ORDER: "test-owner-template",
      WECHAT_MINIPROGRAM_STATE: "trial",
    },
    async fetchJson(url, options = {}) {
      if (url.pathname.endsWith("/token")) {
        return { access_token: "test-token", expires_in: 7200 };
      }
      requests.push(JSON.parse(options.body));
      return { errcode: 0 };
    },
  });

  const result = await sendOrderNotification({
    notificationService, orderId: "ord_1", pool, sourceAction: "cat_submit_order",
  });

  assert.equal(result.status, "sent");
  assert.deepEqual(requests, [{
    data: {
      thing13: { value: "番茄炒蛋盖饭" },
      time19: { value: "2026-08-03 20:00" },
      thing12: { value: "少放辣椒" },
    },
    lang: "zh_CN",
    miniprogram_state: "trial",
    page: "pages/owner/owner?orderId=ord_1",
    template_id: "test-owner-template",
    touser: "owner-openid",
  }]);
});

test("replacement notification sends the stored reason to the cat with a short status and date", async () => {
  const sends = [];
  const pool = createNotificationPool({
    subscriptionStatus: "accept",
    order: { replacement_reason: "鸡翅没有了，换成土豆炖鸡" },
  });

  await sendOrderNotification({
    notificationService: { async send(input) { sends.push(input); return { status: "sent" }; } },
    orderId: "ord_1", pool, sourceAction: "owner_request_replacement",
  });

  assert.equal(sends[0].touser, "cat-openid");
  assert.equal(sends[0].templateKey, "cat_replacement_requested");
  assert.equal(sends[0].page, "pages/order/order?orderId=ord_1");
  assert.deepEqual(sends[0].data, {
    phrase9: { value: "换菜" },
    thing12: { value: "鸡翅没有了，换成土豆炖鸡" },
    date7: { value: "2026-08-03" },
  });
});

test("order notification sends subscribed owner message and records sent log", async () => {
  const pool = createNotificationPool({ subscriptionStatus: "accept" });
  const sends = [];

  await sendOrderNotification({
    notificationService: {
      async send(input) {
        sends.push(input);
        return { status: "sent" };
      },
    },
    orderId: "ord_1",
    pool,
    sourceAction: "cat_submit_order",
  });

  assert.equal(sends.length, 1);
  assert.equal(sends[0].templateKey, "owner_new_order");
  assert.equal(sends[0].touser, "owner-openid");
  assert.equal(sends[0].page, "pages/owner/owner?orderId=ord_1");
  assert.deepEqual(sends[0].data.thing13, { value: "番茄炒蛋盖饭" });
  assert.deepEqual(sends[0].data.thing12, { value: "咪点了晚饭" });

  const logCall = pool.calls.find((call) => /insert into notification_logs/i.test(call.sql));
  assert.equal(logCall.params[2], "owner_new_order");
  assert.equal(logCall.params[3], "usr_owner");
  assert.equal(logCall.params[4], "sent");
  const consumeCall = pool.calls.find((call) => /delete from notification_subscriptions/i.test(call.sql));
  assert.ok(consumeCall, "successful send consumes its matching authorization");
  if (consumeCall) {
    assert.deepEqual(consumeCall.params, ["usr_owner", "owner_new_order", "cat_submit_order", "sub_0001"]);
  }
});

test("order notification skips send when subscription was not accepted", async () => {
  const pool = createNotificationPool({ subscriptionStatus: "reject" });
  let sendCount = 0;

  await sendOrderNotification({
    notificationService: {
      async send() {
        sendCount += 1;
        return { status: "sent" };
      },
    },
    orderId: "ord_1",
    pool,
    sourceAction: "cat_submit_order",
  });

  assert.equal(sendCount, 0);
  assert.equal(pool.calls.some((call) => /delete from notification_subscriptions/i.test(call.sql)), false);
  const logCall = pool.calls.find((call) => /insert into notification_logs/i.test(call.sql));
  assert.equal(logCall.params[4], "skipped_not_authorized");
  assert.equal(logCall.params[5], "SUBSCRIPTION_NOT_AUTHORIZED");
});

test("order notification keeps one-time authorization when WeChat send fails", async () => {
  const pool = createNotificationPool({ subscriptionStatus: "accept" });

  const result = await sendOrderNotification({
    notificationService: {
      async send() {
        return { errorCode: "WECHAT_43101", status: "failed" };
      },
    },
    orderId: "ord_1",
    pool,
    sourceAction: "cat_submit_order",
  });

  assert.equal(result.status, "failed");
  assert.equal(pool.calls.some((call) => /delete from notification_subscriptions/i.test(call.sql)), false);
  assert.ok(pool.calls.some((call) => /set claimed_at = null/i.test(call.sql)));
});

test("successful notification consumes only the authorization version it loaded", async () => {
  const pool = createVersionedNotificationPool();
  await sendOrderNotification({
    notificationService: {
      async send() {
        pool.subscription.id = "sub_new";
        return { status: "sent" };
      },
    },
    orderId: "ord_1",
    pool,
    sourceAction: "cat_submit_order",
  });

  assert.deepEqual(pool.subscription, { id: "sub_new", status: "accept" });
  const consumeCall = pool.calls.find((call) => /delete from notification_subscriptions/i.test(call.sql));
  assert.deepEqual(consumeCall.params, ["usr_owner", "owner_new_order", "cat_submit_order", "sub_old"]);
});

test("concurrent notifications cannot claim the same one-time authorization", async () => {
  const pool = createClaimableNotificationPool();
  let sendCount = 0;
  let releaseSend;
  const sendBarrier = new Promise((resolve) => { releaseSend = resolve; });
  const notificationService = {
    async send() {
      sendCount += 1;
      await sendBarrier;
      return { status: "sent" };
    },
  };

  const first = sendOrderNotification({
    notificationService, orderId: "ord_1", pool, sourceAction: "cat_submit_order",
  });
  const second = sendOrderNotification({
    notificationService, orderId: "ord_1", pool, sourceAction: "cat_submit_order",
  });
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  releaseSend();
  const results = await Promise.all([first, second]);

  assert.equal(sendCount, 1);
  assert.equal(results.filter((result) => result.status === "sent").length, 1);
  assert.equal(results.filter((result) => result.status === "skipped_not_authorized").length, 1);
});

function createNotificationPool({ subscriptionStatus, order = {} }) {
  return {
    calls: [],
    async query(sql, params = []) {
      this.calls.push({ params, sql });

      if (/from orders/i.test(sql)) {
        return {
          rows: [
            {
              cat_openid: "cat-openid",
              cat_user_id: "usr_cat",
              id: "ord_1",
              meal_time: "dinner",
              owner_openid: "owner-openid",
              owner_user_id: "usr_owner",
              status: "submitted",
              updated_at: new Date("2026-08-03T12:00:00.000Z"),
              ...order,
            },
          ],
        };
      }

      if (/from order_items/i.test(sql)) {
        return { rows: [{ name: "番茄炒蛋盖饭" }] };
      }

      if (/from notification_subscriptions/i.test(sql)) {
        return { rows: subscriptionStatus ? [{ id: "sub_0001", status: subscriptionStatus }] : [] };
      }

      if (/update notification_subscriptions/i.test(sql) && /returning id/i.test(sql)) {
        return { rows: subscriptionStatus === "accept" ? [{ id: "sub_0001" }] : [] };
      }

      return { rows: [] };
    },
  };
}

function createVersionedNotificationPool() {
  const pool = createNotificationPool({ subscriptionStatus: "accept" });
  pool.subscription = { id: "sub_old", status: "accept" };
  const query = pool.query.bind(pool);
  pool.query = async (sql, params = []) => {
    const response = await query(sql, params);
    if (/update notification_subscriptions/i.test(sql) && /returning id/i.test(sql)) {
      return { rows: [{ ...pool.subscription }] };
    }
    if (/delete from notification_subscriptions/i.test(sql) && params[3] === pool.subscription.id) {
      pool.subscription = null;
    }
    return response;
  };
  return pool;
}

function createClaimableNotificationPool() {
  const pool = createNotificationPool({ subscriptionStatus: "accept" });
  pool.subscription = { id: "sub_once", status: "accept", claimed: false };
  const query = pool.query.bind(pool);
  pool.query = async (sql, params = []) => {
    if (/update notification_subscriptions/i.test(sql) && /returning id/i.test(sql)) {
      pool.calls.push({ params, sql });
      if (!pool.subscription || pool.subscription.claimed || pool.subscription.id !== "sub_once") {
        return { rows: [] };
      }
      pool.subscription.claimed = true;
      return { rows: [{ id: pool.subscription.id }] };
    }
    if (/delete from notification_subscriptions/i.test(sql)) {
      pool.calls.push({ params, sql });
      if (pool.subscription && params[3] === pool.subscription.id) pool.subscription = null;
      return { rows: [] };
    }
    if (/set claimed_at = null/i.test(sql)) {
      pool.calls.push({ params, sql });
      if (pool.subscription && params[0] === pool.subscription.id) pool.subscription.claimed = false;
      return { rows: [] };
    }
    return query(sql, params);
  };
  return pool;
}
