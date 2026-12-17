/**
 * 全局加载态管理（性能专项 2026-09-17）
 *
 * 为什么需要它：加载遮罩有两个来源，必须共用一个计数器才不会互相打架。
 *   1. 请求层（utils/api.js）默认给每个请求弹全屏遮罩；
 *   2. 页面层（utils/toast.js 的 Toast.loading）手动弹遮罩。
 *
 * 历史事故链（务必理解再改）：
 *   · wx.showLoading / wx.hideLoading 与 wx.showToast / wx.hideToast 是两套 API；
 *   · Toast.loading 内部是 wx.showLoading，而 Toast.clear 早期实现是 wx.hideToast，
 *     二者不配对 —— hideToast 关不掉 loading 遮罩；
 *   · 2026-09-14 把页面请求改成 { loading: false } 之后，请求层不再调用 wx.hideLoading，
 *     页面那个 Toast.loading 遮罩彻底失去唯一的关闭者，表现为「加载中…一直转圈不消失」。
 *
 * 现在的约定：所有显示/隐藏加载态的入口都必须走本模块的 begin / end，
 * 计数归零才真正 hideLoading，避免并发请求互相 hide，也避免任何一方漏关。
 */

let _count = 0;
let _shown = false;
let _title = '加载中...';

/**
 * 开始一次加载。计数从 0 -> 1 时才真正显示遮罩（标题取第一个请求的）。
 * @param {string} [title] 遮罩文字
 */
const begin = (title) => {
  _count += 1;
  if (_count === 1) {
    _shown = true;
    _title = title || '加载中...';
    wx.showLoading({ title: _title, mask: true });
  }
};

/**
 * 结束一次加载。计数归零才真正关闭遮罩。
 * 用 Math.max 兜底：多调一次 end 不会把计数带成负数（否则后续请求将再也不显示遮罩）。
 */
const end = () => {
  _count = Math.max(0, _count - 1);
  if (_count === 0 && _shown) {
    _shown = false;
    wx.hideLoading();
  }
};

/**
 * 强制清空加载态。用于异常兜底：页面 onUnload / 退出登录等确定不再需要遮罩的场景，
 * 防止任何漏配对的 begin 把界面永久锁死。
 */
const reset = () => {
  _count = 0;
  if (_shown) {
    _shown = false;
    wx.hideLoading();
  }
};

/** 当前是否正在显示加载态（调试与单测用） */
const isShowing = () => _shown;

/** 当前计数（调试与单测用） */
const count = () => _count;

module.exports = {
  begin,
  end,
  reset,
  isShowing,
  count
};
