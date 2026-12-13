import { z } from 'zod'

export const customCategories = ['quiz', 'party', 'utility', 'other'] as const
export type CustomCategory = (typeof customCategories)[number]

export const customCategoryNames: Record<CustomCategory, string> = {
  quiz: '互动测试',
  party: '聚会桌游',
  utility: '实用工具',
  other: '其他互动',
}

export const customSchema = z.object({
  category: z.enum(customCategories).default('other'),
  html: z.string().max(4_500_000).default(''),
})

export type CustomConfig = z.infer<typeof customSchema>

export const defaultCustomHtml = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>自定义互动产品 · 怪有用桌游社</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
      background: #fffaf3;
      color: #261e18;
      display: flex;
      justify-content: center;
      padding: 16px;
    }
    .wrap {
      width: 100%;
      max-width: 440px;
      background: #ffffff;
      border: 1px solid #eadfd2;
      border-radius: 18px;
      padding: 22px 18px;
      box-shadow: 0 10px 28px rgba(38, 30, 24, .06);
    }
    [data-gyy-page] { display: none; }
    [data-gyy-page].active { display: block; }
    h1 { margin: 0 0 8px; font-size: 24px; line-height: 1.3; }
    p { margin: 0 0 14px; color: #675d53; line-height: 1.6; font-size: 14px; }
    .badge {
      display: inline-block; padding: 3px 10px; border-radius: 999px;
      background: #fff1e6; color: #d95d24; font-size: 12px; font-weight: 600; margin-bottom: 10px;
    }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; width: 100%;
      min-height: 44px; padding: 10px 16px; border-radius: 12px; border: 1px solid #e2d5c6;
      background: #fff; color: #261e18; font-weight: 600; font-size: 15px; cursor: pointer; margin-top: 8px;
    }
    .btn.primary { background: #e86225; border-color: #e86225; color: #fff; }
    .card {
      padding: 14px; border-radius: 12px; background: #faf6f0; border: 1px solid #efe4d7; margin: 12px 0;
    }
    footer { margin-top: 18px; padding-top: 12px; border-top: 1px dashed #e7dccf; font-size: 12px; color: #8c8074; }
  </style>
</head>
<body>
  <main class="wrap">
    <section data-gyy-page="start" class="active">
      <span class="badge">怪有用桌游社 · 自定义 HTML 示例</span>
      <h1 id="p-title">我的自定义互动作品</h1>
      <p id="p-sub">粘贴或上传你写好的单文件 HTML，即可复用工厂预览、QA、营销截图、统计公告与轻联机能力。</p>
      <button class="btn primary" id="btn-start" type="button">立即开始体验</button>
      <button class="btn" id="btn-rules" type="button">查看玩法说明</button>
    </section>

    <section data-gyy-page="rules">
      <span class="badge">使用说明</span>
      <h1>规则与说明</h1>
      <p>本示例演示了 data-gyy-page 页面标记、window.GYY 截图接口与 window.MPF 运行时调用。</p>
      <button class="btn primary" id="btn-rules-start" type="button">知道了，开始</button>
      <button class="btn" id="btn-rules-back" type="button">返回首页</button>
    </section>

    <section data-gyy-page="play">
      <span class="badge">互动进行中</span>
      <h1>选一个你今天的心情</h1>
      <div class="card">
        <button class="btn" data-pick="活力满格" type="button">☀️ 活力满格，想拉朋友组局</button>
        <button class="btn" data-pick="松弛疗愈" type="button">🍵 松弛疗愈，慢悠悠喝杯茶</button>
      </div>
    </section>

    <section data-gyy-page="result">
      <span class="badge">专属结果</span>
      <h1 id="r-title">活力满格</h1>
      <div class="card"><p id="r-desc" style="margin:0">今天适合开启一局轻松有趣的桌面互动，和朋友一起制造笑声！</p></div>
      <div id="mpf-announcement"></div>
      <button class="btn primary" id="btn-restart" type="button">再玩一次</button>
    </section>

    <footer>
      <div>怪有用桌游社 · 离线单文件运行</div>
      <div>本内容仅供娱乐体验参考。</div>
    </footer>
  </main>

  <script>
    (function () {
      var pages = Array.prototype.slice.call(document.querySelectorAll('[data-gyy-page]'));
      var pid = (window.MPF && window.MPF.config && window.MPF.config.live && window.MPF.config.live.productId) || 'demo';
      var storageKey = 'gyy_' + pid + '_last_pick';

      function show(name) {
        pages.forEach(function (el) {
          el.classList.toggle('active', el.getAttribute('data-gyy-page') === name);
        });
      }
      function applyResult(pick) {
        document.getElementById('r-title').textContent = pick || '活力满格';
        document.getElementById('r-desc').textContent = pick === '松弛疗愈'
          ? '适合放慢节奏，泡一壶热茶，享受安静治愈的片刻。'
          : '今天适合开启一局轻松有趣的桌面互动，和朋友一起制造笑声！';
        try { localStorage.setItem(storageKey, pick || '活力满格'); } catch (e) {}
      }

      if (window.MPF && window.MPF.config && window.MPF.config.info) {
        var info = window.MPF.config.info;
        if (info.name) document.getElementById('p-title').textContent = info.name;
        if (info.subtitle) document.getElementById('p-sub').textContent = info.subtitle;
      }
      if (window.MPF && typeof window.MPF.mountAnnouncement === 'function') {
        var box = document.getElementById('mpf-announcement');
        if (box) window.MPF.mountAnnouncement(box);
      }

      document.getElementById('btn-start').addEventListener('click', function () {
        if (window.MPF) window.MPF.track('start');
        show('play');
      });
      document.getElementById('btn-rules').addEventListener('click', function () { show('rules'); });
      document.getElementById('btn-rules-start').addEventListener('click', function () { show('play'); });
      document.getElementById('btn-rules-back').addEventListener('click', function () { show('start'); });
      document.getElementById('btn-restart').addEventListener('click', function () { show('start'); });
      document.querySelectorAll('[data-pick]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var pick = btn.getAttribute('data-pick') || '活力满格';
          applyResult(pick);
          if (window.MPF) window.MPF.track('complete', { resultId: pick });
          show('result');
        });
      });

      window.GYY = {
        goto: function (page) { show(page || 'start'); },
        demo: function () { applyResult('活力满格'); show('result'); }
      };
    })();
  </script>
</body>
</html>
`

export function newCustom(): CustomConfig {
  return {
    category: 'other',
    html: defaultCustomHtml,
  }
}
