const { ROLE } = require("../../services/constants");
const { loginAsRole } = require("../../services/auth-session");
const { getDevApiClient } = require("../../services/dev-api-client");
const { requestNotificationSubscriptions } = require("../../services/notification-subscriptions");
const {
  buildCatOrderView,
  buildEmptyCatOrderView,
  loadLatestCatOrder,
  sendCatOrderDraft,
} = require("../../services/cat-order-view-model");

const api = getDevApiClient();

Page({
  data: {
    hasOrder: false,
    hasNotificationWarning: false,
    hasPendingReplacement: false,
    hasUnreadUpdate: false,
    hasWishItems: false,
    canCancel: false,
    canConfirmReplacement: false,
    canSend: false,
    cancelLabel: "",
    isDraft: false,
    mealTimeText: "",
    message: "",
    moodText: "",
    order: null,
    notificationTemplates: [],
    pendingReplacementRequest: null,
    statusDetail: "",
    statusLabel: "",
    statusCopy: "",
    statusTitle: "",
    unreadLabel: "",
  },

  async onShow() {
    try {
      await loginAsRole({ api, role: ROLE.CAT });
      let notificationTemplates = [];
      try {
        const response = await api.listNotificationTemplates();
        notificationTemplates = response.templates || [];
      } catch (error) {
        notificationTemplates = [];
      }
      const { order } = await loadLatestCatOrder({ api, storage: wx });
      if (!order) {
        this.setData({ ...buildEmptyCatOrderView(), notificationTemplates });
        return;
      }

      const view = buildCatOrderView(order);
      this.setData({
        hasOrder: true,
        notificationTemplates,
        ...view,
      });
      await this.markCatUpdateRead(order, view);
    } catch (error) {
      wx.showToast({
        title: error.message,
        icon: "none",
      });
      this.setData(buildEmptyCatOrderView());
    }
  },

  async sendOrderToOwner() {
    try {
      const response = await sendCatOrderDraft({
        api,
        storage: wx,
        requestNotifications: () => requestNotificationSubscriptions({
          api,
          templateKeys: ["cat_order_accepted", "cat_order_cooking", "cat_order_completed"],
          templates: this.data.notificationTemplates,
        }),
      });
      const view = buildCatOrderView(response.order);
      this.setData({
        hasOrder: true,
        ...view,
      });
      wx.showToast({
        title: "已发给主人",
        icon: "success",
      });
    } catch (error) {
      wx.showToast({
        title: error.message,
        icon: "none",
      });
    }
  },

  async enableReplacementNotifications() {
    const result = await requestNotificationSubscriptions({
      api,
      templateKeys: ["cat_replacement_requested"],
      templates: this.data.notificationTemplates,
    });

    if (result.failed) {
      wx.showToast({ title: "提醒没开成，可以再试一次", icon: "none" });
    } else if (result.accepted) {
      wx.showToast({ title: "换菜提醒开好啦", icon: "success" });
    } else if (!result.available) {
      wx.showToast({ title: "提醒模板还没配置好", icon: "none" });
    } else {
      wx.showToast({ title: "咪暂时不想收提醒", icon: "none" });
    }
  },

  async confirmReplacement() {
    await this.decideReplacement({
      accept: true,
      note: "可以，咪想吃这个",
    });
  },

  async rejectReplacement() {
    await this.decideReplacement({
      accept: false,
      note: "咪还是想重新点一下",
    });
  },

  async decideReplacement({ accept, note }) {
    if (!this.data.order || !this.data.pendingReplacementRequest) {
      wx.showToast({
        title: "没有要确认的替换",
        icon: "none",
      });
      return;
    }

    try {
      await loginAsRole({ api, role: ROLE.CAT });
      const orderId = this.data.order.id;
      const requestId = this.data.pendingReplacementRequest.id;
      const response = accept
        ? await api.confirmReplacement(orderId, requestId, { note })
        : await api.rejectReplacement(orderId, requestId, { nextAction: "cancel", note });
      const view = buildCatOrderView(response.order);

      wx.setStorageSync("latestOrder", response.order);
      this.setData({
        hasOrder: true,
        ...view,
      });
      wx.showToast({
        title: accept ? "咪同意啦" : "咪重新点",
        icon: "success",
      });
    } catch (error) {
      wx.showToast({
        title: error.message,
        icon: "none",
      });
    }
  },

  async cancelOrder() {
    if (!this.data.order || !this.data.canCancel) {
      wx.showToast({
        title: "这单不能取消了",
        icon: "none",
      });
      return;
    }

    try {
      await loginAsRole({ api, role: ROLE.CAT });
      const response = await api.cancelOrder(this.data.order.id, {
        note: "咪不吃了",
      });
      const view = buildCatOrderView(response.order);

      wx.setStorageSync("latestOrder", response.order);
      this.setData({
        hasOrder: true,
        ...view,
      });
      wx.showToast({
        title: "这单先不吃啦",
        icon: "success",
      });
    } catch (error) {
      wx.showToast({
        title: error.message,
        icon: "none",
      });
    }
  },

  async markCatUpdateRead(order, view) {
    if (!order || order.isDraft || !view.hasUnreadUpdate || typeof api.markOrderRead !== "function") {
      return;
    }

    try {
      await api.markOrderRead(order.id, "cat");
    } catch (error) {
      wx.showToast({
        title: error.message,
        icon: "none",
      });
    }
  },

  copyOrder() {
    if (!this.data.message) {
      wx.showToast({
        title: "还没有点餐单",
        icon: "none",
      });
      return;
    }

    wx.setClipboardData({
      data: this.data.message,
      success() {
        wx.showToast({
          title: "已复制",
          icon: "success",
        });
      },
    });
  },

  backToMenu() {
    wx.navigateBack({
      delta: 1,
    });
  },
});
