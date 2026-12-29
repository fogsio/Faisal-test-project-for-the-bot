import{a as e,c as t,d as n,f as r,l as i,n as a,o,r as c,s,u}from"./content-sfUbK8mh.js";import{A,F,H as y,I,M,O,P,S,T,b,f,j,k,l,n as w,p,u as E}from"./rules-BO7k77Cm.js";var D=e=>e.replace(/[&<>"]/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`})[e]??e);function h(e,t){let n=[];for(let i of Object.keys(e.weather)){let a=e.weather[i]??1;(t?a>1.05:a<.95)&&n.push(r[i])}return n.join(`، `)}function _(e){return n[e]}function C(t){let n=t.state,r=t.level;return`<div class="sheet-head"><b>البذور</b><span class="hint">الثمن بعد التخفيضات. اضغط «ازرع» فتذهب البذرة إلى أول أرض فارغة، أو المس أرضًا في الجزيرة ثم اختر بذرتها.</span></div>${e.map(e=>{let i=r<e.unlockLevel,a=S(n,e.id),o=!i&&n.coins>=a&&t.hasEmptyPlot,s=h(e,!0),u=h(e,!1);return`<article class="card${i?` locked`:``}" data-testid="seed-card-${e.id}">
      <div class="card-head"><span class="dot" style="background:${e.palette.fruit}"></span><h3>${e.name}</h3><span class="tag">${function(e){let t=[`spring`,`summer`,`autumn`,`winter`],n=t[0];for(let r of t)e.seasons[r]>e.seasons[n]&&(n=r);return`${c[n]} ×${e.seasons[n]}`}(e)}</span></div>
      <p class="desc">${e.quirk}${s?` يحب: ${s}.`:``}${u?` يكره: ${u}.`:``}</p>
      <div class="meta"><span>ينمو: <b>${E(e.growMs)}</b></span><span>الثمن: <b>${l(a)}</b></span><span>البيع: <b>${l(e.sellPrice)}</b> × ${e.yield}</span><span>خبرة: <b>${e.xp}</b></span>${e.maxHarvests>1?`<span>حصادات: <b>${e.maxHarvests}</b></span>`:``}</div>
      ${i?`<div class="lockline">يُفتح في المستوى ${e.unlockLevel}</div>`:`<button class="btn primary" type="button" data-act="plant-first" data-species="${e.id}" data-testid="plant-${e.id}" ${o?``:`disabled`}>${t.hasEmptyPlot?n.coins<a?`ازرع (لا تكفي العملات)`:`ازرع`:`ازرع (لا توجد أرض فارغة)`}</button>`}
    </article>`}).join(``)}`}function x(e){let n=e.state,r=i.map(t=>`<button class="cat${e.upgradeFilter===t.id?` active`:``}" type="button" data-act="filter" data-cat="${t.id}">${t.name}</button>`).join(``),a=s.filter(t=>e.upgradeFilter===`all`||t.category===e.upgradeFilter),o=e=>n.upgrades.includes(e)?1:k(n,e)?0:2,c=[...a].sort((e,t)=>o(e.id)-o(t.id)||e.cost-t.cost).map(e=>{let r=F(n,e.id),i=(e.requires??[]).filter(e=>!F(n,e)),a=!r&&i.length===0&&n.coins>=e.cost;return`<article class="card${r?` owned`:``}" data-testid="upgrade-card-${e.id}">
        <div class="card-head"><h3>${e.name}</h3><span class="tag">${u[e.category]}</span></div>
        <p class="desc">${e.desc}</p>
        ${r?`<div class="lockline ok">عندك ✓</div>`:i.length>0?`<div class="lockline">يتطلب: ${i.map(e=>D(t[e]?.name??e)).join(`، `)}</div>`:`<button class="btn ${a?`gold`:``}" type="button" data-act="buy-upgrade" data-id="${e.id}" data-testid="buy-${e.id}" ${a?``:`disabled`}>${n.coins>=e.cost?`اشترِ`:`تحتاج عملات أكثر`} · ${l(e.cost)}</button>`}
      </article>`}).join(``);return`<div class="sheet-head"><b>الترقيات (${n.upgrades.length} من ${s.length})</b><span class="hint">كل ترقية تغيّر طريقة عمل الحديقة. بعضها يحتاج ترقية قبله.</span></div><div class="cat-row">${r}</div>${c}`}function m(e){let t=e.state,n=O(t),r=b(t),i=r!==null&&t.coins>=r,o=`<article class="card">
    <div class="card-head"><span class="dot" style="background:#b57e50"></span><h3>أرض جديدة</h3><span class="tag">${n} من 18 أرض</span></div>
    <p class="desc">كل أرض جديدة تفتح مكانًا لبذرة إضافية، وثمنها يرتفع في كل مرة.</p>
    ${r===null?`<div class="lockline ok">اكتملت الجزيرة: كل الأرض مفتوحة ✓</div>`:`<button class="btn primary" type="button" data-act="buy-plot" data-testid="buy-plot" ${i?``:`disabled`}>${t.coins>=r?`افتح الأرض رقم ${n+1} · ${l(r)}`:`تحتاج ${l(r)} عملة`}</button>`}
  </article>`,c=`<article class="card"><div class="card-head"><h3>قوة الحديقة الآن</h3></div><div class="bonus-list">${function(e){let t=P(e),n=e=>`${e>=0?`+`:`−`}${Math.abs(Math.round(e*100))}%`,r=[];return r.push(`<div class="brow"><span>سرعة النمو</span><b>${n(t.growthMul-1)}</b></div>`),r.push(`<div class="brow"><span>تبخّر الماء</span><b>${n(t.waterDrainMul-1)}</b></div>`),t.autoWaterRate>0&&r.push(`<div class="brow"><span>ماء تلقائي</span><b>${t.autoWaterRate.toFixed(2)} في الثانية</b></div>`),r.push(`<div class="brow"><span>سقي كل لمسة</span><b>${t.tendWater}+</b></div>`),r.push(`<div class="brow"><span>سعر البيع</span><b>${n(t.sellBonus)}</b></div>`),t.nightSellBonus>0&&r.push(`<div class="brow"><span>البيع ليلًا</span><b>${n(t.nightSellBonus)} إضافية</b></div>`),t.yieldBonus>0&&r.push(`<div class="brow"><span>ثمرة إضافية لكل حصاد</span><b>${t.yieldBonus}+</b></div>`),t.beeYieldChance>0&&r.push(`<div class="brow"><span>فرصة ثمرة النحل</span><b>${Math.round(t.beeYieldChance*100)}%</b></div>`),r.push(`<div class="brow"><span>أقصى نمو أثناء الغياب</span><b>${Math.round(t.offlineCapMs/36e5)} ساعة</b></div>`),r.push(`<div class="brow"><span>حصاد تلقائي</span><b>${t.autoHarvest?`نعم ✓`:`لا`}</b></div>`),r.push(`<div class="brow"><span>بيع تلقائي</span><b>${t.autoSell?`نعم ✓`:`لا`}</b></div>`),r}(t).join(``)}</div></article>`;return`<div class="sheet-head"><b>الأرض والجزيرة</b><span class="hint">${a[y(Date.now())]}</span></div>${o}${c}`}function N(e,t){let n=e.state,r=Object.keys(n.basket).filter(e=>o[e]&&(n.basket[e]??0)>0).sort((e,t)=>o[t].sellPrice-o[e].sellPrice),i=P(n).autoSell?`<p class="hint">التاجر المتجول يبيع كل ما في السلة تلقائيًا بسعر 90% من السعر العادي.</p>`:``;if(r.length===0)return`<div class="sheet-head"><b>السلة</b><span class="hint">المحاصيل المحصودة تنتظر هنا حتى تبيعها.</span></div><div class="empty">السلة فارغة. احصد محصولًا ناضجًا ثم عُد إلى هنا لبيعه.</div>${i}`;let a=r.map(e=>{let r=o[e],i=n.basket[e],a=T(n,e,t);return`<div class="row basket-row" data-testid="basket-${e}">
        <span class="dot" style="background:${r.palette.fruit}"></span>
        <div class="grow"><div class="name">${r.name}</div><div class="sub">${l(i)} × ${l(a)} عملة</div></div>
        <button class="btn" type="button" data-act="sell" data-species="${e}" data-testid="sell-${e}">بِع · ${l(a*i)}</button>
      </div>`}).join(``),c=p(n,t),s=f(n);return`<div class="sheet-head"><b>السلة (${s})</b><span class="hint">سعر البيع يشمل ترقياتك وتعويذة القمر ليلًا.</span></div>
    <article class="card">${a}</article>
    <button class="btn gold wide" type="button" data-act="sell-all" data-testid="sell-all">بيع الكل (${s} قطعة) · ${l(c)} عملة</button>${i}`}function g(e){let t=e.state,n=M(t),r=A.map(e=>{let n=t.achievements[e.id]!==void 0,r=j(t,e),i=Math.round(r/e.goal*100);return`<article class="card achievement${n?` done`:``}" data-testid="ach-${e.id}">
      <div class="card-head"><h3>${e.name}</h3><span class="tag">${n?`مكتمل ✓`:`الجائزة ${l(e.reward)} عملة`}</span></div>
      <p class="desc">${e.desc}</p>
      <div class="progress"><i style="width:${i}%"></i></div>
      <div class="meta"><span>${l(r)} من ${l(e.goal)}</span></div>
    </article>`}).join(``);return`<div class="sheet-head"><b>الإنجازات (${n} من ${A.length})</b><span class="hint">تُفتح تلقائيًا عندما تتحقق، وجائزتها عملات تصل فورًا.</span></div>${r}`}function d(e){let t=e.state,n=Date.now(),r=P(t),i=``;return i=e.textMode===`export`?`<textarea id="save-box" data-testid="save-box" readonly aria-label="نص النسخة المحفوظة">${D(w(t))}</textarea>
      <div class="row wrap"><button class="btn" type="button" data-act="copy-save" data-testid="copy-save">انسخ النص</button><button class="btn" type="button" data-act="backup-close" data-testid="backup-close">إغلاق</button></div>
      <p class="hint">انسخ النص كله واحفظه في مكان آمن. يمكنك لصقه لاحقًا في «استيراد نسخة».</p>`:e.textMode===`import`?`<textarea id="save-box" data-testid="save-box" placeholder="الصق نص النسخة هنا" aria-label="نص النسخة للاستيراد"></textarea>
      <div class="row wrap"><button class="btn primary" type="button" data-act="import-apply" data-testid="import-apply">استيراد النسخة</button><button class="btn" type="button" data-act="backup-close" data-testid="backup-close">إلغاء</button></div>`:`<div class="row wrap"><button class="btn" type="button" data-act="export-show" data-testid="export-show">تصدير النسخة</button><button class="btn" type="button" data-act="import-show" data-testid="import-show">استيراد نسخة</button></div>`,`<div class="sheet-head"><b>الإعدادات</b><span class="hint">لعبتك تُحفظ تلقائيًا في هذا المتصفح.</span></div>
    <article class="card">
      <div class="card-head"><h3>الصوت</h3><span class="tag">${t.muted?`مكتوم`:`مفعّل`}</span></div>
      <p class="desc">موسيقى هادئة وأصوات خفيفة تُصنع داخل المتصفح.</p>
      <button class="btn" type="button" data-act="mute" data-testid="mute-settings">${t.muted?`تشغيل الصوت`:`كتم الصوت`}</button>
    </article>
    <article class="card">
      <div class="card-head"><h3>حديقتي</h3></div>
      <div class="bonus-list">
        <div class="brow"><span>بدأت الحديقة</span><b>${new Date(t.createdAt).toLocaleDateString(`en-GB`)}</b></div>
        <div class="brow"><span>بذور زُرعت</span><b>${l(t.stats.planted)}</b></div>
        <div class="brow"><span>محاصيل حُصدت</span><b>${l(t.stats.harvested)}</b></div>
        <div class="brow"><span>عملات من البيع</span><b>${l(t.stats.earned)}</b></div>
        <div class="brow"><span>قطع أرض</span><b>${O(t)} من 18</b></div>
        <div class="brow"><span>ترقيات</span><b>${t.upgrades.length} من ${s.length}</b></div>
        <div class="brow"><span>إنجازات</span><b>${M(t)} من ${A.length}</b></div>
      </div>
    </article>
    <article class="card">
      <div class="card-head"><h3>النسخة الاحتياطية</h3><span class="tag">نص</span></div>
      <p class="desc">صدّر نسختك كنص، أو الصق نصًا قديمًا لاستعادته. النسخة التالفة لا تُسقط اللعبة.</p>
      ${i}
    </article>
    <article class="card">
      <div class="card-head"><h3>كيف تلعب؟</h3></div>
      <ul class="help">
        <li>المس أرضًا فارغة ثم اختر بذرة لتزرعها. البذور تُشترى بالعملات.</li>
        <li>المس نباتًا ناميًا لتسقيه وتزيد نموه قليلًا. الأرض الجافة تكاد توقف النمو.</li>
        <li>المطر يسقي كل الأرض، والشمس تسرّع النمو، والعاصفة تبطئه.</li>
        <li>عندما ينضج النبات (يظهر نجمة صغيرة) المسه ليُحصد، ثم بِع المحصول من السلة.</li>
        <li>اشترِ الترقيات والأرض من المتجر لتكسب أكثر وتفتح أنواعًا جديدة.</li>
        <li>نباتاتك تنمو حتى وأنت بعيد، حتى ${Math.round(r.offlineCapMs/36e5)} ساعات في المرة الواحدة.</li>
      </ul>
      <p class="hint">${a[y(n)]} · ${_(I(t.seed,n))}</p>
      <p class="hint">لتثبيت اللعبة على هاتفك: من قائمة المتصفح اختر «إضافة إلى الشاشة الرئيسية». بعد أول زيارة تعمل دون إنترنت.</p>
    </article>
    <article class="card danger-card">
      <div class="card-head"><h3>البدء من جديد</h3></div>
      <p class="desc">يمسح هذه الحديقة وكل ما فيها ويعيدك إلى البداية.</p>
      <button class="btn danger" type="button" data-act="reset-ask" data-testid="reset">امسح الحديقة وابدأ من جديد</button>
    </article>`}function v(e,t){switch(e.tab){case`upgrades`:return x(e);case`land`:return m(e);case`basket`:return N(e,t);case`achievements`:return g(e);case`settings`:return d(e);default:return C(e)}}export{_ as n,v as t};