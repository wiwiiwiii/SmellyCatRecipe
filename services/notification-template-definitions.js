const { ROLE } = require("./constants");

const NOTIFICATION_TEMPLATE_DEFINITIONS = [
  {
    templateKey: "owner_new_order",
    envName: "WECHAT_TEMPLATE_OWNER_NEW_ORDER",
    recipientRole: ROLE.OWNER,
    sourceAction: "cat_submit_order",
  },
  {
    templateKey: "cat_replacement_requested",
    envName: "WECHAT_TEMPLATE_CAT_REPLACEMENT_REQUESTED",
    recipientRole: ROLE.CAT,
    sourceAction: "owner_request_replacement",
  },
  {
    templateKey: "cat_order_accepted",
    envName: "WECHAT_TEMPLATE_CAT_ORDER_ACCEPTED",
    recipientRole: ROLE.CAT,
    sourceAction: "owner_accept_order",
  },
  {
    templateKey: "cat_order_cooking",
    envName: "WECHAT_TEMPLATE_CAT_ORDER_COOKING",
    recipientRole: ROLE.CAT,
    sourceAction: "owner_start_cooking",
  },
  {
    templateKey: "cat_order_completed",
    envName: "WECHAT_TEMPLATE_CAT_ORDER_COMPLETED",
    recipientRole: ROLE.CAT,
    sourceAction: "owner_complete_order",
  },
];

function getNotificationTemplateDefinition(templateKey) {
  return NOTIFICATION_TEMPLATE_DEFINITIONS.find((item) => item.templateKey === templateKey) || null;
}

module.exports = {
  NOTIFICATION_TEMPLATE_DEFINITIONS,
  getNotificationTemplateDefinition,
};
