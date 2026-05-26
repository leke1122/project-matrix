import type { ScreenshotShot } from "./screenshot-guide.js";

/** 飞书对账类插件的默认配图清单（业务视角，非路由/API） */
export function buildReconciliationPluginScreenshotShots(
  demoUrl: string
): ScreenshotShot[] {
  const base = demoUrl.includes("localhost") ? demoUrl : demoUrl;
  return [
    {
      id: "cover",
      title: "封面 / 首图",
      where: "飞书多维表 · 打开侧栏对账插件后的首屏",
      whatToShow:
        "大字结果句（如「销售收款对账 2 小时搞定」）+ 插件界面缩略图（客户名/金额打码）",
      why: "信息流靠结果承诺拉点击，避免纯技术界面",
      suggestedFilename: "01-cover.png",
    },
    {
      id: "mode",
      title: "双模式选择",
      where: `${base} · 插件内「销售–收款 / 采购–付款」切换`,
      whatToShow: "模式切换控件 + 简短标注两种场景适用谁（业务/财务）",
      why: "一眼看懂产品边界，区别于普通表格教程",
      suggestedFilename: "02-mode.png",
    },
    {
      id: "mapping",
      title: "字段映射",
      where: "对账向导 · 字段映射步骤",
      whatToShow: "销售表/收款表（或采购/付款）字段对应关系，打码真实客户字段名",
      why: "多维表用户最关心「能不能对上我的表头」",
      suggestedFilename: "03-mapping.png",
    },
    {
      id: "range",
      title: "日期区间与执行",
      where: "选择对账区间并生成结果的界面",
      whatToShow: "日期选择 +「生成对账」按钮 + 加载/成功状态（可拼图）",
      why: "证明可按期间批量核销，不是单次演示",
      suggestedFilename: "04-daterange.png",
    },
    {
      id: "result",
      title: "对账结果",
      where: "对账结果列表/汇总区",
      whatToShow: "匹配/未匹配条数或差额汇总（数字打码），突出「一眼看到漏单」",
      why: "交付价值的核心证据",
      suggestedFilename: "05-result.png",
    },
    {
      id: "export",
      title: "导出 Excel/CSV",
      where: "导出按钮或下载成功提示",
      whatToShow: "导出格式选项 + 文件名示例（打码）",
      why: "财务同事要拿去复核，导出是转化关键点",
      suggestedFilename: "06-export.png",
    },
    {
      id: "cta",
      title: "结尾 CTA 屏",
      where: "结果页或飞书多维表封面拼图",
      whatToShow: "「评论/私信 对账」+ 免费次数/试用说明（勿写 API）",
      why: "引流咨询与试用",
      suggestedFilename: "99-cta.png",
    },
  ];
}

export function projectLooksLikeReconciliationPlugin(input: {
  projectName: string;
  projectRoot: string;
  oneLinePitch?: string;
}): boolean {
  const blob = `${input.projectName} ${input.projectRoot} ${input.oneLinePitch ?? ""}`.toLowerCase();
  return /dwdz|对账|reconciliation|飞书.*插件|多维表.*对账/.test(blob);
}
