const { getNotificationTemplateDefinition } = require("./notification-template-definitions");

const MAX_TEMPLATES_PER_REQUEST = 3;
const SUBSCRIPTION_STATUSES = new Set(["accept", "reject", "ban"]);

async function requestNotificationSubscriptions({
  api,
  templateKeys = [],
  templates: cachedTemplates,
  requestSubscribeMessage = requestWxSubscribeMessage,
} = {}) {
  let requested = false;
  let accepted = 0;
  let available = 0;

  try {
    const response = cachedTemplates
      ? { templates: cachedTemplates }
      : await api.listNotificationTemplates();
    const configuredByKey = new Map(
      (response.templates || [])
        .filter((template) => template.templateId)
        .map((template) => [template.templateKey, template]),
    );
    const templates = [...new Set(templateKeys)]
      .map((key) => {
        const definition = getNotificationTemplateDefinition(key);
        const configured = configuredByKey.get(key);
        return definition && configured &&
          configured.sourceAction === definition.sourceAction &&
          configured.recipientRole === definition.recipientRole
          ? { ...definition, templateId: configured.templateId }
          : null;
      })
      .filter(Boolean);
    available = templates.length;

    for (let start = 0; start < templates.length; start += MAX_TEMPLATES_PER_REQUEST) {
      const group = templates.slice(start, start + MAX_TEMPLATES_PER_REQUEST);
      const result = await requestSubscribeMessage(group.map((template) => template.templateId));
      requested = true;

      const results = group
        .map((template) => ({
          templateKey: template.templateKey,
          sourceAction: template.sourceAction,
          status: result[template.templateId],
        }))
        .filter((item) => SUBSCRIPTION_STATUSES.has(item.status));

      accepted += results.filter((item) => item.status === "accept").length;
      if (results.length) {
        await api.recordNotificationSubscriptions({ results });
      }
    }

    return { accepted, available, failed: false, requested };
  } catch (error) {
    return { accepted, available, failed: true, requested };
  }
}

function requestWxSubscribeMessage(tmplIds) {
  if (typeof wx === "undefined" || typeof wx.requestSubscribeMessage !== "function") {
    return Promise.reject(new Error("当前环境不支持订阅消息"));
  }

  return new Promise((resolve, reject) => {
    wx.requestSubscribeMessage({
      tmplIds,
      success: resolve,
      fail: reject,
    });
  });
}

module.exports = {
  MAX_TEMPLATES_PER_REQUEST,
  requestNotificationSubscriptions,
};
