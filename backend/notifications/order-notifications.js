const {
  MEAL_TIME_LABELS,
  NOTIFICATION_TEMPLATE_KEY,
  ROLE,
} = require("../../services/constants");

const ACTION_NOTIFICATIONS = {
  cat_submit_order: {
    page: "pages/owner/owner",
    recipientRole: ROLE.OWNER,
    templateKey: NOTIFICATION_TEMPLATE_KEY.OWNER_NEW_ORDER,
    title: (order) => `咪点了${MEAL_TIME_LABELS[order.mealTime] || "饭"}`,
  },
  owner_request_replacement: {
    page: "pages/order/order",
    recipientRole: ROLE.CAT,
    templateKey: NOTIFICATION_TEMPLATE_KEY.CAT_REPLACEMENT_REQUESTED,
    title: () => "主人想换一道",
  },
  owner_accept_order: {
    page: "pages/order/order",
    recipientRole: ROLE.CAT,
    templateKey: NOTIFICATION_TEMPLATE_KEY.CAT_ORDER_ACCEPTED,
    title: () => "主人收到啦",
  },
  owner_start_cooking: {
    page: "pages/order/order",
    recipientRole: ROLE.CAT,
    templateKey: NOTIFICATION_TEMPLATE_KEY.CAT_ORDER_COOKING,
    title: () => "主人开火啦",
  },
  owner_complete_order: {
    page: "pages/order/order",
    recipientRole: ROLE.CAT,
    templateKey: NOTIFICATION_TEMPLATE_KEY.CAT_ORDER_COMPLETED,
    title: () => "可以吃啦",
  },
};

async function sendOrderNotification({ notificationService, orderId, pool, sourceAction }) {
  const spec = ACTION_NOTIFICATIONS[sourceAction];
  if (!spec || !notificationService) return { status: "disabled" };

  const order = await loadNotificationOrder(pool, orderId);
  const recipientUserId = spec.recipientRole === ROLE.OWNER ? order.ownerUserId : order.catUserId;
  const recipientOpenid = spec.recipientRole === ROLE.OWNER ? order.ownerOpenid : order.catOpenid;
  const subscription = await claimSubscription(pool, {
    sourceAction,
    templateKey: spec.templateKey,
    userId: recipientUserId,
  });

  if (!subscription || subscription.status !== "accept") {
    await insertNotificationLog(pool, {
      errorCode: "SUBSCRIPTION_NOT_AUTHORIZED",
      errorMessage: "用户未授权对应订阅消息",
      orderId,
      recipientUserId,
      status: "skipped_not_authorized",
      templateKey: spec.templateKey,
    });
    return { status: "skipped_not_authorized" };
  }

  let result;
  try {
    result = await notificationService.send({
      data: buildNotificationData(order, spec),
      page: `${spec.page}?orderId=${encodeURIComponent(orderId)}`,
      templateKey: spec.templateKey,
      touser: recipientOpenid,
    });
  } catch (error) {
    result = {
      errorCode: "WECHAT_SEND_EXCEPTION",
      errorMessage: error.message || "微信订阅消息发送异常",
      status: "failed",
    };
  }

  await insertNotificationLog(pool, {
    errorCode: result.errorCode || null,
    errorMessage: result.errorMessage || null,
    orderId,
    recipientUserId,
    status: result.status === "sent" ? "sent" : "failed",
    templateKey: spec.templateKey,
  });

  if (result.status === "sent") {
    await pool.query(
      `
        delete from notification_subscriptions
        where user_id = $1
          and template_key = $2
          and source_action = $3
          and id = $4
      `,
      [recipientUserId, spec.templateKey, sourceAction, subscription.id],
    );
  } else {
    await pool.query(
      `
        update notification_subscriptions
        set claimed_at = null
        where id = $1
          and claimed_at is not null
      `,
      [subscription.id],
    );
  }

  if (result.status !== "sent") {
    await pool.query(
      `
        update orders
        set notification_summary = $1::jsonb
        where id = $2
      `,
      [
        JSON.stringify({
          hasWarning: true,
          latestWarning: {
            code: result.errorCode || "WECHAT_SEND_FAILED",
            message: result.errorMessage || "微信订阅消息发送失败",
            templateKey: spec.templateKey,
          },
        }),
        orderId,
      ],
    );
  }

  return result;
}

async function loadNotificationOrder(pool, orderId) {
  const response = await pool.query(
    `
      select
        orders.id,
        orders.cat_user_id,
        orders.owner_user_id,
        orders.meal_time,
        orders.note,
        orders.status,
        orders.updated_at,
        (
          select note
          from order_events
          where order_id = orders.id
            and type = 'replacement_requested'
          order by created_at desc, id desc
          limit 1
        ) as replacement_reason,
        cat.openid as cat_openid,
        owner.openid as owner_openid
      from orders
      join users cat on cat.id = orders.cat_user_id
      join users owner on owner.id = orders.owner_user_id
      where orders.id = $1
    `,
    [orderId],
  );
  const row = response.rows[0];
  if (!row) return null;
  const itemResponse = await pool.query(
    "select name from order_items where order_id = $1 order by created_at asc, id asc",
    [orderId],
  );
  return {
    catOpenid: row.cat_openid || "",
    catUserId: row.cat_user_id,
    id: row.id,
    itemNames: itemResponse.rows.map((item) => item.name),
    mealTime: row.meal_time,
    ownerOpenid: row.owner_openid || "",
    ownerUserId: row.owner_user_id,
    note: row.note || "",
    replacementReason: row.replacement_reason || "",
    status: row.status,
    updatedAt: row.updated_at,
  };
}

async function claimSubscription(pool, { sourceAction, templateKey, userId }) {
  const response = await pool.query(
    `
      update notification_subscriptions
      set claimed_at = now()
      where user_id = $1
        and template_key = $2
        and source_action = $3
        and status = 'accept'
        and (claimed_at is null or claimed_at < now() - interval '5 minutes')
      returning id
    `,
    [userId, templateKey, sourceAction],
  );
  return response.rows[0] ? { id: response.rows[0].id, status: "accept" } : null;
}

async function insertNotificationLog(pool, input) {
  await pool.query(
    `
      insert into notification_logs (
        id,
        order_id,
        template_key,
        recipient_user_id,
        status,
        error_code,
        error_message
      )
      values ($1, $2, $3, $4, $5, $6, $7)
    `,
    [
      nextNotificationLogId(),
      input.orderId,
      input.templateKey,
      input.recipientUserId,
      input.status,
      input.errorCode,
      input.errorMessage,
    ],
  );
}

function buildNotificationData(order, spec) {
  const itemSummary = truncateWechatValue(order.itemNames.join("、") || "小愿望");
  const updatedAt = order.updatedAt || new Date();

  switch (spec.templateKey) {
    case "owner_new_order":
      return {
        thing13: { value: itemSummary },
        time19: { value: formatWechatTime(updatedAt) },
        thing12: { value: truncateWechatValue(order.note || spec.title(order)) },
      };
    case "cat_replacement_requested":
      return {
        phrase9: { value: "换菜" },
        thing12: { value: truncateWechatValue(order.replacementReason || "主人想换一道菜") },
        date7: { value: formatWechatDate(updatedAt) },
      };
    case "cat_order_accepted":
      return {
        thing1: { value: itemSummary },
        thing2: { value: "已接单" },
        time3: { value: formatWechatTime(updatedAt) },
      };
    case "cat_order_cooking":
      return {
        thing16: { value: itemSummary },
        thing10: { value: "主人开火啦" },
        time12: { value: formatWechatTime(updatedAt) },
      };
    case "cat_order_completed":
      return {
        thing5: { value: itemSummary },
        time2: { value: formatWechatTime(updatedAt) },
        thing4: { value: "可以吃啦" },
      };
    default:
      return {};
  }
}

function truncateWechatValue(value, maxLength = 20) {
  return Array.from(String(value || "")).slice(0, maxLength).join("");
}

function formatWechatTime(value) {
  const parts = getChinaTimeParts(value);
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function formatWechatDate(value) {
  const parts = getChinaTimeParts(value);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function getChinaTimeParts(value) {
  const date = value instanceof Date ? value : new Date(value);
  const parts = new Intl.DateTimeFormat("en-CA", {
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
    minute: "2-digit",
    month: "2-digit",
    timeZone: "Asia/Shanghai",
    year: "numeric",
  }).formatToParts(date);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

function nextNotificationLogId() {
  return `ntf_${Date.now()}_${Math.random().toString(16).slice(2, 10)}`;
}

module.exports = {
  ACTION_NOTIFICATIONS,
  buildNotificationData,
  sendOrderNotification,
};
