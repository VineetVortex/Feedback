'use strict';
/* ════════════════════════════════════════════════════════════
   FEEDBACKIQ · Application Controller
   Chart.js 4 + datalabels · Professional Build
════════════════════════════════════════════════════════════ */
(function () {
  if (typeof FEEDBACK_DATA === 'undefined') {
    console.error('[FeedbackIQ] data.js missing.');
    return;
  }

  /* ── Unregister datalabels globally — apply per chart ── */
  Chart.unregister(ChartDataLabels);

  /* ─── PALETTE & METADATA ─── */
  const PALETTE = ['#2563eb','#059669','#d97706','#7c3aed','#e11d48','#0284c7','#0f766e','#c2410c','#6d28d9','#be185d'];
  const DEPT_META = {
    'B.Tech CSE' : { c:'#2563eb', full:'Computer Science & Engineering' },
    'B.Tech ECE' : { c:'#7c3aed', full:'Electronics & Communication' },
    'SoEH'       : { c:'#059669', full:'School of Education & Humanities' },
    'SoL'        : { c:'#d97706', full:'School of Law' },
    'SoB'        : { c:'#e11d48', full:'School of Business' },
    'B.Tech ME'  : { c:'#0284c7', full:'Mechanical Engineering' },
    'SoS'        : { c:'#0f766e', full:'School of Sciences' },
    'B.Tech R&AI': { c:'#9333ea', full:'Robotics & Artificial Intelligence' },
  };
  const RATING_COLORS = ['','#e11d48','#ea580c','#d97706','#2563eb','#059669'];
  const deptC = d => (DEPT_META[d] || {}).c || '#64748b';
  const palC  = i => PALETTE[i % PALETTE.length];
  const avgColor = a => a >= 4.5 ? '#059669' : a >= 4.0 ? '#2563eb' : a >= 3.5 ? '#d97706' : '#e11d48';

  /* ─── CHART CONFIG DEFAULTS ─── */
  const GRID = 'rgba(0,0,0,0.055)';
  const TICK = { color:'#9ca3af', font:{ family:'Inter', size:11 } };
  const TIP  = {
    backgroundColor:'#0d1117', titleColor:'#f9fafb', bodyColor:'#94a3b8',
    padding:11, borderRadius:10, boxWidth:10, boxHeight:10,
    titleFont:{ family:'Inter', size:12, weight:'700' },
    bodyFont:{ family:'Inter', size:12 },
  };

  /* ─── STATE ─── */
  const S = {
    all: FEEDBACK_DATA,
    filtered: [...FEEDBACK_DATA],
    page: 1, rpp: 10,
    sortCol: 'timestamp', sortDir: 'desc',
    spSort: 'rating',
    charts: {},
    colViz: [true,true,true,true,true,true,true],
  };

  /* ─── UTILS ─── */
  const $  = id => document.getElementById(id);
  const $$ = s  => document.querySelectorAll(s);
  const deb = (fn,ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(()=>fn(...a),ms); }; };
  const esc = s => s.replace(/[-/\\^$*+?.()|[\]{}]/g,'\\$&');
  const hl  = (t,q) => (!q||!t) ? (t||'') : String(t).replace(new RegExp(`(${esc(q)})`,'gi'),'<mark class="hl">$1</mark>');
  const fmtDate = ts => ts ? ts.split(' ')[0] : '';
  const avgArr  = arr => arr.length ? arr.reduce((a,b)=>a+b,0)/arr.length : 0;

  let _toastT;
  function toast(msg) {
    const el = $('toast');
    el.innerHTML = msg; el.classList.add('on');
    clearTimeout(_toastT);
    _toastT = setTimeout(() => el.classList.remove('on'), 3200);
  }

  function countUp(el, target, isFloat, suf='') {
    const dur = 850, t0 = performance.now();
    (function step(now) {
      const p = Math.min((now-t0)/dur, 1);
      const e = 1-Math.pow(1-p,3);
      el.textContent = isFloat ? (target*e).toFixed(2)+suf : Math.round(target*e).toLocaleString()+suf;
      if (p < 1) requestAnimationFrame(step);
    })(t0);
  }

  /* ─── INIT ─── */
  function init() {
    ['fDept','fSpeaker','fRating','fImpact'].forEach(id => $(id).value = '');
    $('fSearch').value = '';
    $('gSearch').value = '';
    buildDropdowns();
    bindEvents();
    initExtras();
    apply();
    scrollSpy();
  }

  /* ─── DROPDOWNS ─── */
  function buildDropdowns() {
    const ds = new Set(), ss = new Set();
    S.all.forEach(r => { if(r.dept) ds.add(r.dept.trim()); if(r.speaker) ss.add(r.speaker.trim()); });
    [...ds].sort().forEach(d => $('fDept').appendChild(new Option(d,d)));
    [...ss].sort().forEach(s => $('fSpeaker').appendChild(new Option(s,s)));
  }

  /* ─── EVENTS ─── */
  function bindEvents() {
    /* Sidebar */
    $('sbToggle').onclick = () => {
      $('sidebar').classList.toggle('sb-off');
      $('mainWrap').classList.toggle('sb-off');
    };
    $$('.sb-link').forEach(a => a.onclick = () => {
      $$('.sb-link').forEach(x => x.classList.remove('active'));
      a.classList.add('active');
      $('tbCrumbCur').textContent = a.querySelector('.sb-link-txt')?.textContent || '';
    });

    /* Search */
    // Handled interactively by initSmartSearch() called at launch

    /* Filters */
    ['fDept','fSpeaker','fRating','fImpact'].forEach(id => $(id).addEventListener('change', apply));

    /* Clear / Reset */
    $('btnClear').onclick = clearAll;
    $('btnReset').onclick = () => { clearAll(); toast('✓ All filters cleared'); };

    /* Export */
    $('btnExport').onclick = $('btnExportTbl').onclick = exportCSV;

    /* Rows per page */
    $('rpp').onchange = () => { S.rpp = +$('rpp').value; S.page = 1; renderTable(); };

    /* Pagination */
    $('pgF').onclick = () => { S.page=1; renderTable(); };
    $('pgP').onclick = () => { if(S.page>1){S.page--;renderTable();} };
    $('pgN').onclick = () => { const p=Math.ceil(S.filtered.length/S.rpp); if(S.page<p){S.page++;renderTable();} };
    $('pgL').onclick = () => { S.page=Math.ceil(S.filtered.length/S.rpp)||1; renderTable(); };

    /* Table sort */
    $$('.th-sort').forEach(th => th.onclick = () => {
      const col = th.dataset.sort;
      S.sortDir = S.sortCol===col ? (S.sortDir==='asc'?'desc':'asc') : 'asc';
      S.sortCol = col;
      $$('.th-sort .th-sort-ico').forEach(i => i.className='fa-solid fa-sort th-sort-ico');
      const ic = th.querySelector('.th-sort-ico');
      if(ic) ic.className = (S.sortDir==='asc'?'fa-solid fa-sort-up':'fa-solid fa-sort-down')+' th-sort-ico';
      sortData(); renderTable();
    });

    /* Speaker leaderboard sort */
    $$('[data-sp-sort]').forEach(btn => btn.onclick = () => {
      $$('[data-sp-sort]').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
      S.spSort = btn.dataset.spSort;
      renderSpeakers();
    });

    /* Rating chart type toggle */
    $$('#ratingTypeToggle .ctt-btn').forEach(btn => btn.onclick = () => {
      $$('#ratingTypeToggle .ctt-btn').forEach(b=>b.classList.remove('active'));
      btn.classList.add('active');
      buildRating(btn.dataset.ctype);
    });

    /* Column visibility */
    $('btnColToggle').onclick = () => $('colPanel').classList.toggle('hidden');
    $$('[data-ci]').forEach(cb => cb.onchange = () => {
      S.colViz[+cb.dataset.ci] = cb.checked;
      applyColViz();
    });

    /* Keyboard */
    document.addEventListener('keydown', e => {
      if ((e.metaKey||e.ctrlKey)&&e.key==='k') { e.preventDefault(); $('gSearch').focus(); }
      if (e.key==='Escape') closeModal();
    });

    /* Modal */
    $('mClose').onclick = closeModal;
    $('modalBg').onclick = e => { if(e.target===$('modalBg')) closeModal(); };
  }

  /* ─── CLEAR ─── */
  function clearAll() {
    ['fDept','fSpeaker','fRating','fImpact'].forEach(id=>$(id).value='');
    $('fSearch').value=''; $('gSearch').value='';
    apply();
  }

  /* ─── APPLY FILTERS ─── */
  function apply() {
    const q  = $('fSearch').value.toLowerCase().trim();
    const dept    = $('fDept').value;
    const speaker = $('fSpeaker').value;
    const rating  = $('fRating').value ? +$('fRating').value : null;
    const impact  = $('fImpact').value;

    S.filtered = S.all.filter(r => {
      if (dept    && r.dept        !== dept)    return false;
      if (speaker && r.speaker     !== speaker) return false;
      if (rating !== null && r.rating !== rating) return false;
      if (impact  && r.understanding !== impact) return false;
      if (q) {
        const pool = [r.name,r.roll_no,r.speaker,r.dept,r.valuable_aspect,r.improvements,r.future_topics].join(' ').toLowerCase();
        if (!pool.includes(q)) return false;
      }
      return true;
    });

    S.page = 1;
    sortData();
    updateKPIs();
    buildInsights();
    updateFilterUI();
    buildAllCharts();
    renderDeptChart();
    renderSpeakers();
    renderTable();

    /* Smart filter toast — only when a filter is actually active */
    const hasFilter = dept || speaker || rating !== null || impact || $('fSearch').value.trim();
    if (hasFilter && S.filtered.length > 0) {
      const pct = ((S.filtered.length / S.all.length) * 100).toFixed(1);
      const avgRat = (S.filtered.reduce((a,r)=>a+r.rating,0)/S.filtered.length).toFixed(2);
      const what = dept ? dept : speaker ? speaker : 'selection';
      toast(`📊 <strong>${S.filtered.length.toLocaleString()}</strong> matches · ${pct}% of total · avg ${avgRat}★`);
    } else if (hasFilter && S.filtered.length === 0) {
      toast('⚠️ No records match the current filters');
    }
  }

  /* ─── FILTER UI ─── */
  function updateFilterUI() {
    const q  = $('fSearch').value.trim();
    const d  = $('fDept').value;
    const sp = $('fSpeaker').value;
    const r  = $('fRating').value;
    const im = $('fImpact').value;

    const chips = [];
    if (q)  chips.push({ k:'search',  label:`"${q}"` });
    if (d)  chips.push({ k:'dept',    label: d });
    if (sp) chips.push({ k:'speaker', label: sp });
    if (r)  chips.push({ k:'rating',  label:`${r} Stars` });
    if (im) chips.push({ k:'impact',  label: im });

    const cnt = chips.length;
    const ap = $('fActiveCount');
    ap.textContent = `${cnt} active`;
    ap.classList.toggle('hidden', cnt===0);

    // Chips in filter footer
    $('fChips').innerHTML = chips.map(c =>
      `<div class="f-chip" data-chip="${c.k}">${c.label} <i class="fa-solid fa-xmark"></i></div>`
    ).join('');
    $$('#fChips .f-chip').forEach(el => el.onclick = () => removeChip(el.dataset.chip));

    // Chips in topbar area (section head)
    $('topChips').innerHTML = chips.map(c =>
      `<div class="top-chip" data-chip="${c.k}">${c.label} <i class="fa-solid fa-xmark"></i></div>`
    ).join('');
    $$('#topChips .top-chip').forEach(el => el.onclick = () => removeChip(el.dataset.chip));

    // Result text
    const total = S.filtered.length;
    const all   = S.all.length;
    $('fResultText').textContent = total===all
      ? `Showing all ${all.toLocaleString()} responses`
      : `${total.toLocaleString()} of ${all.toLocaleString()} match filters`;
  }

  function removeChip(k) {
    if (k==='search')  { $('fSearch').value=''; $('gSearch').value=''; }
    if (k==='dept')    $('fDept').value='';
    if (k==='speaker') $('fSpeaker').value='';
    if (k==='rating')  $('fRating').value='';
    if (k==='impact')  $('fImpact').value='';
    apply();
  }

  /* ─── KPIs ─── */
  function updateKPIs() {
    const data = S.filtered;
    const n = data.length;

    // Total
    countUp($('kv0'), n, false);
    $('kb0').style.width = (n/S.all.length*100)+'%';

    // Avg rating
    const a = n ? avgArr(data.map(r=>r.rating)) : 0;
    countUp($('kv1'), a, true);
    $('kb1').style.width = (a/5*100)+'%';

    // Stars
    const full = Math.floor(a), half = (a%1)>=0.5;
    $('kStarRow').innerHTML = Array.from({length:5},(_,i)=>{
      if(i<full) return `<i class="fa-solid fa-star" style="color:#d97706;font-size:12px;"></i>`;
      if(i===full&&half) return `<i class="fa-solid fa-star-half-stroke" style="color:#d97706;font-size:12px;opacity:.7;"></i>`;
      return `<i class="fa-regular fa-star" style="color:#e2e8f0;font-size:12px;"></i>`;
    }).join('');

    // Impact
    const yes = data.filter(r=>r.understanding==='Yes, significantly').length;
    const imp = n ? yes/n*100 : 0;
    countUp($('kv2'), imp, true, '%');
    $('kb2').style.width = imp+'%';

    // Speakers
    const spN = new Set(data.map(r=>r.speaker).filter(Boolean)).size;
    countUp($('kv3'), spN, false);

    // Dept mini-strip
    const dm = {};
    data.forEach(r=>{ if(r.dept) dm[r.dept]=(dm[r.dept]||0)+1; });
    $('kb3').innerHTML = Object.entries(dm)
      .sort((a,b)=>b[1]-a[1]).slice(0,6)
      .map(([d,c])=>`<div class="kpi-dept-seg" style="width:${(c/n*100).toFixed(1)}%;background:${deptC(d)};border-radius:99px;" title="${d}: ${c}"></div>`)
      .join('');
  }

  /* ─── AUTO-INSIGHTS ─── */
  function buildInsights() {
    const data = S.filtered;
    const n    = data.length;
    if (!n) { $('insightsRow').innerHTML=''; return; }

    // Top speaker (≥5 reviews)
    const sm = {};
    data.forEach(r=>{
      if(!r.speaker)return;
      if(!sm[r.speaker]) sm[r.speaker]={sum:0,count:0};
      sm[r.speaker].sum+=r.rating; sm[r.speaker].count++;
    });
    const topSp = Object.entries(sm).filter(([,v])=>v.count>=5)
      .map(([name,v])=>({name,avg:v.sum/v.count,count:v.count}))
      .sort((a,b)=>b.avg-a.avg)[0];

    // Top dept
    const dm = {};
    data.forEach(r=>{
      if(!r.dept)return;
      if(!dm[r.dept]) dm[r.dept]={sum:0,count:0};
      dm[r.dept].sum+=r.rating; dm[r.dept].count++;
    });
    const topDept = Object.entries(dm)
      .map(([name,v])=>({name,avg:v.sum/v.count,count:v.count}))
      .sort((a,b)=>b.avg-a.avg)[0];

    // Peak month
    const mm = {};
    data.forEach(r=>{
      const d = new Date(r.timestamp?.replace(/(\d+)\/(\d+)\/(\d+)/,'$3-$1-$2'));
      if(isNaN(d))return;
      const k=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      mm[k]=(mm[k]||0)+1;
    });
    const peak = Object.entries(mm).sort((a,b)=>b[1]-a[1])[0];
    const peakLabel = peak ? (() => {
      const [y,m]=peak[0].split('-');
      return new Date(+y,+m-1).toLocaleString('default',{month:'long',year:'numeric'});
    })() : '—';

    // Low ratings
    const lowN   = data.filter(r=>r.rating<=2).length;
    const lowPct = (lowN/n*100).toFixed(1);
    const isLow  = parseFloat(lowPct) > 5;

    const cards = [
      {
        cls:'ic-gold', icon:'fa-trophy', iconBg:'#fef3c7', iconColor:'#92400e',
        eyebrow:'Top Performer',
        val: topSp ? `${topSp.avg.toFixed(2)} ★` : '—',
        desc: topSp ? `${topSp.name} · ${topSp.count} reviews` : 'Not enough data',
      },
      {
        cls:'ic-blue', icon:'fa-building-columns', iconBg:'#eff6ff', iconColor:'#2563eb',
        eyebrow:'Top Department',
        val: topDept ? `${topDept.avg.toFixed(2)} avg` : '—',
        desc: topDept ? `${topDept.name} · ${topDept.count} responses` : 'No data',
      },
      {
        cls:'ic-violet', icon:'fa-calendar-day', iconBg:'#f5f3ff', iconColor:'#7c3aed',
        eyebrow:'Peak Month',
        val: peakLabel,
        desc: peak ? `${peak[1].toLocaleString()} submissions` : 'No data',
      },
      {
        cls: isLow ? 'ic-rose':'ic-emerald',
        icon: isLow ? 'fa-triangle-exclamation':'fa-circle-check',
        iconBg: isLow ? '#fff1f2':'#ecfdf5',
        iconColor: isLow ? '#e11d48':'#059669',
        eyebrow:'Low Ratings (≤ 2★)',
        val: `${lowPct}%`,
        desc: `${lowN.toLocaleString()} sessions rated poor or fair`,
      },
    ];

    $('insightsRow').innerHTML = cards.map(c => `
      <div class="insight-card anim-card ${c.cls}" style="--delay:.25s">
        <div class="insight-eyebrow">${c.eyebrow}</div>
        <div class="insight-icon-row">
          <div class="insight-ico" style="background:${c.iconBg};color:${c.iconColor};">
            <i class="fa-solid ${c.icon}"></i>
          </div>
          <div class="insight-value">${c.val}</div>
        </div>
        <div class="insight-desc">${c.desc}</div>
      </div>
    `).join('');
  }

  /* ─── SORT ─── */
  function sortData() {
    const dir = S.sortDir==='asc'?1:-1;
    S.filtered.sort((a,b)=>{
      const va = typeof a[S.sortCol]==='number' ? a[S.sortCol] : String(a[S.sortCol]||'').toLowerCase();
      const vb = typeof b[S.sortCol]==='number' ? b[S.sortCol] : String(b[S.sortCol]||'').toLowerCase();
      return va<vb?-dir:va>vb?dir:0;
    });
  }

  /* ─── ALL CHARTS ─── */
  function buildAllCharts() {
    buildRating();
    buildImpact();
    buildTimeline();
    buildBubble();
    buildTopSpBar();
  }

  /* Chart 1: Rating Distribution */
  function buildRating(type='bar') {
    const counts = [0,0,0,0,0];
    S.filtered.forEach(r=>{ if(r.rating>=1&&r.rating<=5) counts[r.rating-1]++; });
    const total = S.filtered.length;

    // Summary row
    $('ratingSummaryRow').innerHTML = counts.map((c,i)=>{
      const r=i+1, pct=total?(c/total*100).toFixed(0):'0';
      return `<div class="r-sum-item">
        <div class="r-sum-dot" style="background:${RATING_COLORS[r]};"></div>
        <span class="r-sum-lbl">${r}★</span>
        <span class="r-sum-val">${c} <span style="color:#9ca3af;font-weight:400;">(${pct}%)</span></span>
      </div>`;
    }).reverse().join('');

    if (S.charts.rating) { S.charts.rating.destroy(); S.charts.rating=null; }
    const ctx = $('cRating').getContext('2d');
    const isPolar = type==='polar';

    S.charts.rating = new Chart(ctx, {
      type: isPolar ? 'polarArea' : 'bar',
      plugins: isPolar ? [] : [ChartDataLabels],
      data: {
        labels:['1★','2★','3★','4★','5★'],
        datasets:[{
          label:'Responses',
          data: counts,
          backgroundColor: isPolar ? RATING_COLORS.slice(1).map(c=>c+'cc') : RATING_COLORS.slice(1),
          borderWidth: 0,
          borderRadius: isPolar ? 0 : 5,
          barPercentage: 0.6,
          maxBarThickness: 36,
        }]
      },
      options:{
        responsive:true, maintainAspectRatio:false,
        animation:{ duration:700, easing:'easeInOutQuart' },
        plugins:{
          legend: isPolar ? { display:true, position:'bottom', labels:{ color:'#9ca3af', font:{size:11}, boxWidth:10, padding:12 } } : { display:false },
          tooltip:{ ...TIP },
          datalabels: isPolar ? { display:false } : {
            anchor:'end', align:'end',
            formatter: v => v>0?v:'',
            font:{ family:'Inter', size:11, weight:'700' },
            color:'#4b5563',
            padding:{ bottom:4 },
          },
        },
        scales: isPolar ? {} : {
          y:{ display:false },
          x:{ grid:{display:false}, ticks:{...TICK, font:{...TICK.font,weight:'600'}} }
        }
      }
    });
  }

  /* Chart 2: Impact Donut */
  function buildImpact() {
    const keys  = ['Yes, significantly','To some extent','Not really'];
    const clrs  = ['#059669','#d97706','#e11d48'];
    const cnts  = keys.map(k=>S.filtered.filter(r=>r.understanding===k).length);
    const total = cnts.reduce((a,b)=>a+b,0);
    const pos   = total ? Math.round((cnts[0]+cnts[1])/total*100) : 0;

    $('donutPct').textContent = pos+'%';

    // Legend
    $('impactLegend').innerHTML = keys.map((k,i)=>{
      const pct = total?(cnts[i]/total*100).toFixed(1):'0.0';
      return `<div class="il-item">
        <div class="il-item-l">
          <div class="il-dot" style="background:${clrs[i]};"></div>
          <span class="il-lbl">${k}</span>
        </div>
        <div class="il-right">
          <span class="il-val">${cnts[i].toLocaleString()}</span>
          <span class="il-pct">${pct}%</span>
        </div>
      </div>`;
    }).join('');

    if (S.charts.impact) { S.charts.impact.data.datasets[0].data=cnts; S.charts.impact.update(); return; }
    const ctx = $('cImpact').getContext('2d');
    S.charts.impact = new Chart(ctx, {
      type:'doughnut',
      data:{ labels:keys, datasets:[{ data:cnts, backgroundColor:clrs, borderWidth:3, borderColor:'#ffffff' }] },
      options:{
        responsive:true, maintainAspectRatio:false, cutout:'74%',
        animation:{ duration:700 },
        plugins:{
          legend:{ display:false },
          tooltip:{ ...TIP, callbacks:{ label:ctx=>` ${ctx.label}: ${ctx.raw}` } },
          datalabels:{ display:false },
        }
      }
    });
  }

  /* Chart 3: Timeline */
  function buildTimeline() {
    const mm={};
    S.filtered.forEach(r=>{
      const d=new Date(r.timestamp?.replace(/(\d+)\/(\d+)\/(\d+)/,'$3-$1-$2'));
      if(isNaN(d))return;
      const k=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      mm[k]=(mm[k]||0)+1;
    });
    const sorted=Object.entries(mm).sort(([a],[b])=>a.localeCompare(b));
    const labels=sorted.map(([k])=>{ const [y,m]=k.split('-'); return new Date(+y,+m-1).toLocaleString('default',{month:'short',year:'2-digit'}); });
    const values=sorted.map(([,v])=>v);

    if(S.charts.tl){ S.charts.tl.data.labels=labels; S.charts.tl.data.datasets[0].data=values; S.charts.tl.update(); return; }
    const ctx=$('cTimeline').getContext('2d');
    const grad=ctx.createLinearGradient(0,0,0,240);
    grad.addColorStop(0,'rgba(124,58,237,.18)'); grad.addColorStop(1,'rgba(124,58,237,0)');

    S.charts.tl=new Chart(ctx,{
      type:'line',
      data:{ labels, datasets:[{ label:'Submissions', data:values, borderColor:'#7c3aed', backgroundColor:grad, fill:true, tension:.42, pointRadius:3, pointHoverRadius:6, pointBackgroundColor:'#7c3aed', pointBorderColor:'#fff', pointBorderWidth:2, borderWidth:2.5 }] },
      options:{
        responsive:true, maintainAspectRatio:false, animation:{ duration:700 },
        plugins:{ legend:{display:false}, tooltip:{...TIP,mode:'index',intersect:false}, datalabels:{display:false} },
        scales:{
          y:{ beginAtZero:true, grid:{color:GRID}, ticks:TICK, border:{display:false} },
          x:{ grid:{display:false}, ticks:{...TICK,maxRotation:45} }
        }
      }
    });
  }

  /* Chart 4: Bubble — Volume vs Quality */
  function buildBubble() {
    const sm={};
    S.filtered.forEach((r,i)=>{
      if(!r.speaker)return;
      if(!sm[r.speaker]) sm[r.speaker]={sum:0,count:0,yes:0,ci:Object.keys(sm).length};
      sm[r.speaker].sum+=r.rating; sm[r.speaker].count++; if(r.understanding==='Yes, significantly') sm[r.speaker].yes++;
    });
    const pts=Object.entries(sm).filter(([,v])=>v.count>=3).map(([name,v])=>({
      x:parseFloat((v.sum/v.count).toFixed(2)),
      y:parseFloat((v.yes/v.count*100).toFixed(1)),
      r:Math.min(Math.max(Math.sqrt(v.count)*2.8,5),26),
      name, count:v.count, color:palC(v.ci),
    }));

    if(S.charts.bubble){ S.charts.bubble.destroy(); S.charts.bubble=null; }
    const ctx=$('cBubble').getContext('2d');
    S.charts.bubble=new Chart(ctx,{
      type:'bubble',
      data:{ datasets:[{
        data:pts.map(p=>({x:p.x,y:p.y,r:p.r})),
        backgroundColor:pts.map(p=>p.color+'aa'),
        borderColor:pts.map(p=>p.color),
        borderWidth:1.5,
      }] },
      options:{
        responsive:true, maintainAspectRatio:false, animation:{duration:600},
        plugins:{
          legend:{display:false},
          tooltip:{ ...TIP, callbacks:{ label:ctx=>{ const p=pts[ctx.dataIndex]; return ` ${p.name}  Rating: ${p.x} · Impact: ${p.y}% · ${p.count} reviews`; } } },
          datalabels:{display:false},
        },
        scales:{
          x:{ title:{display:true,text:'Average Rating',color:'#9ca3af',font:{family:'Inter',size:11}},min:1,max:5,grid:{color:GRID},ticks:TICK,border:{display:false} },
          y:{ title:{display:true,text:'Career Impact %',color:'#9ca3af',font:{family:'Inter',size:11}},min:0,max:100,grid:{color:GRID},ticks:{...TICK,callback:v=>v+'%'},border:{display:false} }
        }
      }
    });
  }

  /* Chart 5: Top Speakers Ranked (Horizontal Bar) */
  function buildTopSpBar() {
    const sm={};
    S.filtered.forEach(r=>{ if(!r.speaker)return; if(!sm[r.speaker]) sm[r.speaker]={sum:0,count:0}; sm[r.speaker].sum+=r.rating; sm[r.speaker].count++; });
    const sorted=Object.entries(sm).filter(([,v])=>v.count>=5)
      .map(([name,v])=>({name,avg:v.sum/v.count,count:v.count}))
      .sort((a,b)=>b.avg-a.avg).slice(0,10);

    const labels=sorted.map(s=>s.name.length>18?s.name.slice(0,17)+'…':s.name);
    const values=sorted.map(s=>parseFloat(s.avg.toFixed(2)));
    const colors=sorted.map(s=>avgColor(s.avg));

    if(S.charts.topSp){ S.charts.topSp.data.labels=labels; S.charts.topSp.data.datasets[0].data=values; S.charts.topSp.data.datasets[0].backgroundColor=colors; S.charts.topSp.update(); return; }
    const ctx=$('cTopSp').getContext('2d');
    S.charts.topSp=new Chart(ctx,{
      type:'bar',
      plugins:[ChartDataLabels],
      data:{
        labels,
        datasets:[{ label:'Avg Rating', data:values, backgroundColor:colors, borderWidth:0, borderRadius:5, barPercentage:0.65, maxBarThickness:18 }]
      },
      options:{
        responsive:true, maintainAspectRatio:false, indexAxis:'y', animation:{duration:700},
        plugins:{
          legend:{display:false},
          tooltip:{...TIP},
          datalabels:{ anchor:'end', align:'end', formatter:v=>v.toFixed(2), font:{family:'Inter',size:11,weight:'700'}, color:'#4b5563' },
        },
        scales:{
          x:{ min:3, max:5.3, grid:{color:GRID}, ticks:TICK, border:{display:false} },
          y:{ grid:{display:false}, ticks:{...TICK,font:{...TICK.font,size:11}}, border:{display:false} }
        }
      }
    });
  }

  /* ─── DEPT CHART (Custom HTML) ─── */
  function renderDeptChart() {
    const data = S.filtered;
    const dm   = {};
    data.forEach(r=>{ if(!r.dept)return; if(!dm[r.dept]) dm[r.dept]={sum:0,count:0}; dm[r.dept].sum+=r.rating; dm[r.dept].count++; });

    const rows = Object.entries(dm)
      .map(([name,v])=>({name, avg:v.sum/v.count, count:v.count}))
      .sort((a,b)=>b.avg-a.avg);

    const globalAvg = data.length ? avgArr(data.map(r=>r.rating)) : 0;
    const benchPct  = (globalAvg/5*100).toFixed(1);

    $('globalAvgTag').textContent = `Global avg: ${globalAvg.toFixed(2)} ★`;

    $('deptRows').innerHTML = rows.map(row=>{
      const color   = deptC(row.name);
      const fullN   = (DEPT_META[row.name]||{}).full || row.name;
      const fillPct = (row.avg/5*100).toFixed(1);
      const rColor  = avgColor(row.avg);
      const stars   = '★'.repeat(Math.round(row.avg))+'☆'.repeat(5-Math.round(row.avg));

      return `
        <div class="dept-row">
          <div class="dr-name-col">
            <div class="dr-name-row">
              <div class="dr-color-pill" style="background:${color};"></div>
              <span class="dr-name">${row.name}</span>
            </div>
            <div class="dr-sub">${fullN}</div>
          </div>

          <div class="dr-bar-col">
            <div class="dr-track-wrap">
              <div class="dr-track">
                <div class="dr-fill" style="width:${fillPct}%;background:${color};"></div>
                <div class="dr-bench" style="left:${benchPct}%;"></div>
              </div>
            </div>
          </div>

          <div class="dr-count-col">
            <span class="dr-count-tag">${row.count.toLocaleString()}</span>
          </div>

          <div class="dr-rating-col">
            <span class="dr-rating-num" style="color:${rColor};">${row.avg.toFixed(2)}</span>
            <div class="dr-rating-stars" style="color:${color};">${stars}</div>
          </div>
        </div>
      `;
    }).join('');
  }

  /* ─── SPEAKER LEADERBOARD ─── */
  function renderSpeakers() {
    const sm={};
    S.filtered.forEach(r=>{
      if(!r.speaker)return;
      if(!sm[r.speaker]) sm[r.speaker]={sum:0,count:0,yes:0,depts:new Set()};
      sm[r.speaker].sum+=r.rating; sm[r.speaker].count++;
      if(r.understanding==='Yes, significantly') sm[r.speaker].yes++;
      if(r.dept) sm[r.speaker].depts.add(r.dept);
    });

    let sps=Object.entries(sm).map(([name,v])=>({
      name, count:v.count,
      avg: v.sum/v.count,
      impactPct: v.yes/v.count*100,
      depts:[...v.depts],
    }));

    if(S.spSort==='rating')  sps.sort((a,b)=>b.avg-a.avg);
    if(S.spSort==='count')   sps.sort((a,b)=>b.count-a.count);
    if(S.spSort==='impact')  sps.sort((a,b)=>b.impactPct-a.impactPct);

    $('speakerGrid').innerHTML = sps.map((sp,i)=>buildSpCard(sp,i)).join('');
    $$('.sp-card[data-sp]').forEach(card=>{
      card.onclick = ()=>{ $('fSpeaker').value=card.dataset.sp; apply(); document.getElementById('sec-overview').scrollIntoView({behavior:'smooth'}); };
    });
  }

  function buildSpCard(sp, rank) {
    const rankClass = rank===0?'spr-gold':rank===1?'spr-silver':rank===2?'spr-bronze':'spr-other';
    const rankLabel = rank===0?'🥇':rank===1?'🥈':rank===2?'🥉':`#${rank+1}`;
    const initials  = sp.name.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
    const avC = PALETTE[sp.name.charCodeAt(0)%PALETTE.length];
    const impC = sp.impactPct>=80?'#059669':sp.impactPct>=60?'#d97706':'#e11d48';
    const avgC = avgColor(sp.avg);

    return `
      <div class="sp-card" data-sp="${sp.name}" title="Click to filter by ${sp.name}">
        <div class="sp-card-header">
          <div class="sp-rank-badge ${rankClass}">${rankLabel}</div>
          <div class="sp-avatar" style="background:${avC};">${initials}</div>
          <div class="sp-info">
            <div class="sp-name" title="${sp.name}">${sp.name}</div>
            <div class="sp-dept">${sp.depts.slice(0,2).join(' · ')}</div>
          </div>
        </div>
        <div class="sp-metrics">
          <div class="sp-metric">
            <span class="sp-metric-val" style="color:${avgC};">${sp.avg.toFixed(2)}</span>
            <div class="sp-metric-lbl">Rating</div>
          </div>
          <div class="sp-metric">
            <span class="sp-metric-val">${sp.count}</span>
            <div class="sp-metric-lbl">Reviews</div>
          </div>
          <div class="sp-metric">
            <span class="sp-metric-val" style="color:${impC};">${sp.impactPct.toFixed(0)}%</span>
            <div class="sp-metric-lbl">Impact</div>
          </div>
        </div>
        <div class="sp-impact-wrap">
          <div class="sp-impact-head">
            <span class="sp-impact-lbl">Career impact score</span>
            <span class="sp-impact-pct" style="color:${impC};">${sp.impactPct.toFixed(0)}%</span>
          </div>
          <div class="sp-impact-track">
            <div class="sp-impact-fill" style="width:${sp.impactPct.toFixed(1)}%;background:${impC};"></div>
          </div>
        </div>
      </div>
    `;
  }

  /* ─── TABLE ─── */
  function renderTable() {
    const data  = S.filtered;
    const total = data.length;
    const pages = Math.max(1, Math.ceil(total/S.rpp));
    if(S.page>pages) S.page=pages;
    const start=(S.page-1)*S.rpp, end=Math.min(start+S.rpp,total);
    const q = $('fSearch').value.trim();

    $('tblLabel').textContent = total===0
      ? 'No matching records'
      : `Showing ${(start+1).toLocaleString()}–${end.toLocaleString()} of ${total.toLocaleString()} records`;

    if(!total){
      $('tblBody').innerHTML=`<tr><td colspan="7" style="text-align:center;padding:48px;color:#9ca3af;">
        <i class="fa-solid fa-inbox" style="font-size:30px;display:block;margin-bottom:8px;opacity:.35;"></i>
        No results. <a href="#" onclick="document.getElementById('btnClear').click();return false;" style="color:var(--blue);">Clear filters</a>
      </td></tr>`;
    } else {
      $('tblBody').innerHTML = data.slice(start,end).map((r,i)=>buildRow(r,start+i,q)).join('');
      $('tblBody').querySelectorAll('tr[data-ri]').forEach(tr=>tr.onclick=()=>openModal(data[+tr.dataset.ri]));
    }

    $('pgF').disabled=S.page===1; $('pgP').disabled=S.page===1;
    $('pgN').disabled=S.page===pages; $('pgL').disabled=S.page===pages;
    $('pgInfo').textContent=`Page ${S.page} of ${pages}`;
    applyColViz();
  }

  function buildRow(r,i,q){
    const rc=`rb${r.rating}`;
    const dc=deptC(r.dept);
    return `<tr data-ri="${i}" title="Click to see full details">
      <td class="tc-date">${hl(fmtDate(r.timestamp),q)}</td>
      <td>
        <div class="tc-name">${hl(r.name||'—',q)}</div>
        <div class="tc-roll">${hl(r.roll_no||'',q)}</div>
      </td>
      <td>
        <span class="dept-pill" style="background:${dc}18;color:${dc};">${hl(r.dept||'—',q)}</span>
      </td>
      <td style="font-weight:600;white-space:nowrap;font-size:13px;">${hl(r.speaker||'—',q)}</td>
      <td class="tc-center">
        <span class="r-badge ${rc}">${r.rating} <i class="fa-solid fa-star" style="font-size:9px;"></i></span>
      </td>
      <td class="tc-text">${hl(r.valuable_aspect||'—',q)}</td>
      <td class="tc-text">
        ${r.improvements?`<div style="margin-bottom:4px;"><span style="font-size:9px;font-weight:800;color:#9ca3af;text-transform:uppercase;letter-spacing:.5px;">SUGG </span>${hl(r.improvements,q)}</div>`:''}
        ${r.future_topics?`<div><span style="font-size:9px;font-weight:800;color:#9ca3af;text-transform:uppercase;letter-spacing:.5px;">TOPICS </span>${hl(r.future_topics,q)}</div>`:''}
        ${!r.improvements&&!r.future_topics?'—':''}
      </td>
    </tr>`;
  }

  /* ─── COL VISIBILITY ─── */
  function applyColViz(){
    const tbl=$('dataTable'); if(!tbl)return;
    S.colViz.forEach((v,i)=>{
      tbl.querySelectorAll(`th:nth-child(${i+1}),td:nth-child(${i+1})`).forEach(c=>c.style.display=v?'':'none');
    });
  }

  /* ─── MODAL ─── */
  function openModal(r){
    if(!r)return;
    $('mName').textContent=r.name||'—';
    $('mSub').textContent=`${r.dept||''} · ${r.speaker||''}`;
    const rC=RATING_COLORS[r.rating];
    $('mBody').innerHTML=`
      <div class="m-grid">
        <div class="m-field"><div class="m-lbl">Department</div><div class="m-val">${r.dept||'—'}</div></div>
        <div class="m-field"><div class="m-lbl">Roll Number</div><div class="m-val">${r.roll_no||'—'}</div></div>
      </div>
      <div class="m-grid">
        <div class="m-field"><div class="m-lbl">Alumni Speaker</div><div class="m-val">${r.speaker||'—'}</div></div>
        <div class="m-field"><div class="m-lbl">Lecture Date</div><div class="m-val">${r.lecture_date||'—'}</div></div>
      </div>
      <div class="m-grid">
        <div class="m-field">
          <div class="m-lbl">Session Rating</div>
          <div class="m-val"><span style="font-size:24px;font-weight:900;color:${rC};letter-spacing:-1px;">${r.rating}/5</span> <span style="color:${rC};font-size:18px;">${'★'.repeat(r.rating)}${'☆'.repeat(5-r.rating)}</span></div>
        </div>
        <div class="m-field"><div class="m-lbl">Career Impact</div><div class="m-val">${r.understanding||'—'}</div></div>
      </div>
      <div class="m-field"><div class="m-lbl">Most Valuable Aspect</div><div class="m-val">${r.valuable_aspect||'—'}</div></div>
      <div class="m-field"><div class="m-lbl">Suggestions for Improvement</div><div class="m-val">${r.improvements||'—'}</div></div>
      <div class="m-field"><div class="m-lbl">Requested Future Topics</div><div class="m-val">${r.future_topics||'—'}</div></div>
    `;
    $('modalBg').classList.remove('hidden');
  }
  function closeModal(){ $('modalBg').classList.add('hidden'); }

  /* ─── CSV EXPORT ─── */
  function exportCSV(){
    if(!S.filtered.length){ toast('⚠ No data to export'); return; }
    const cols=['Timestamp','Name','Department','Roll No','Lecture Date','Speaker','Career Impact','Rating','Valuable Aspects','Suggestions','Future Topics'];
    const wrap=v=>{ const s=String(v??'').replace(/"/g,'""'); return (s.includes(',')||s.includes('\n')||s.includes('"'))?`"${s}"`:s; };
    const rows=[cols.join(','),...S.filtered.map(r=>[r.timestamp,r.name,r.dept,r.roll_no,r.lecture_date,r.speaker,r.understanding,r.rating,r.valuable_aspect,r.improvements,r.future_topics].map(wrap).join(','))];
    const blob=new Blob(['\uFEFF'+rows.join('\n')],{type:'text/csv;charset=utf-8;'});
    const url=URL.createObjectURL(blob);
    const a=Object.assign(document.createElement('a'),{href:url,download:`Alumni_Feedback_${new Date().toISOString().slice(0,10)}.csv`});
    document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
    toast(`✓ Exported ${S.filtered.length.toLocaleString()} records to CSV`);
  }

  /* ─── SCROLL SPY ─── */
  function scrollSpy(){
    const secMap={'sec-overview':'Overview','sec-analytics':'Analytics','sec-speakers':'Speakers','sec-table':'Data'};
    new IntersectionObserver(entries=>{
      entries.forEach(e=>{
        if(!e.isIntersecting)return;
        const id=e.target.id;
        $$('.sb-link').forEach(a=>a.classList.toggle('active',a.dataset.sec===id.replace('sec-','')));
        $('tbCrumbCur').textContent=secMap[id]||'';
      });
    },{threshold:.3}).observe && $$('.pg-sec').forEach(s=>new IntersectionObserver(entries=>{
      entries.forEach(e=>{ if(!e.isIntersecting)return; const id=e.target.id; $$('.sb-link').forEach(a=>a.classList.toggle('active',a.dataset.sec===id.replace('sec-',''))); $('tbCrumbCur').textContent=secMap[id]||''; });
    },{threshold:.3}).observe(s));
  }

  /* ─── EXTRA FEATURES ─── */
  function initExtras() {

    /* ── 1. LIVE CLOCK ── */
    function tickClock() {
      const now = new Date();
      const hh  = String(now.getHours()).padStart(2,'0');
      const mm  = String(now.getMinutes()).padStart(2,'0');
      const ss  = String(now.getSeconds()).padStart(2,'0');
      const el  = $('clockTime');
      if (el) el.textContent = `${hh}:${mm}:${ss}`;
    }
    tickClock();
    setInterval(tickClock, 1000);

    /* ── 2. SCROLL PROGRESS BAR ── */
    const scrollBar = $('scrollBar');
    const pgBody    = document.querySelector('.pg-body');
    function updateScrollBar() {
      if (!pgBody || !scrollBar) return;
      const { scrollTop, scrollHeight, clientHeight } = pgBody;
      const pct = scrollHeight - clientHeight > 0
        ? (scrollTop / (scrollHeight - clientHeight)) * 100
        : 0;
      scrollBar.style.width = pct + '%';
    }
    if (pgBody) pgBody.addEventListener('scroll', updateScrollBar, { passive: true });

    /* ── 3. BACK TO TOP ── */
    const btt = $('backToTop');
    if (pgBody && btt) {
      pgBody.addEventListener('scroll', () => {
        btt.classList.toggle('visible', pgBody.scrollTop > 400);
      }, { passive: true });
      btt.onclick = () => pgBody.scrollTo({ top: 0, behavior: 'smooth' });
    }

    /* ── 4. DARK / LIGHT THEME TOGGLE ── */
    const themeBtn  = $('themeToggle');
    const themeIcon = $('themeIcon');
    const html      = document.documentElement;

    /* Restore saved theme */
    const saved = localStorage.getItem('fiq-theme') || 'dark';
    if (saved === 'light') {
      html.setAttribute('data-theme', 'light');
      if (themeIcon) { themeIcon.className = 'fa-solid fa-sun'; }
    }

    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const isLight = html.getAttribute('data-theme') === 'light';
        if (isLight) {
          html.removeAttribute('data-theme');
          if (themeIcon) {
            themeIcon.style.transform = 'rotate(-30deg) scale(0.7)';
            themeIcon.style.opacity   = '0';
            setTimeout(() => {
              themeIcon.className      = 'fa-solid fa-moon';
              themeIcon.style.transform = '';
              themeIcon.style.opacity   = '1';
            }, 180);
          }
          localStorage.setItem('fiq-theme', 'dark');
          toast('🌙 Dark mode on');
        } else {
          html.setAttribute('data-theme', 'light');
          if (themeIcon) {
            themeIcon.style.transform = 'rotate(30deg) scale(0.7)';
            themeIcon.style.opacity   = '0';
            setTimeout(() => {
              themeIcon.className      = 'fa-solid fa-sun';
              themeIcon.style.transform = '';
              themeIcon.style.opacity   = '1';
            }, 180);
          }
          localStorage.setItem('fiq-theme', 'light');
          toast('☀️ Light mode on');
        }
      });
    }

    /* ── 5. SEARCH GLOW on ⌘K focus ── */
    const gSearch = $('gSearch');
    if (gSearch) {
      gSearch.addEventListener('focus', () => {
        gSearch.closest('.tb-search')?.classList.add('focused');
      });
      gSearch.addEventListener('blur', () => {
        gSearch.closest('.tb-search')?.classList.remove('focused');
      });
    }

    /* ── 6. SECTION BANNERS — Intersection fade-in ── */
    const bannerObserver = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) {
          e.target.style.animationPlayState = 'running';
        }
      });
    }, { threshold: 0.15 });
    document.querySelectorAll('.sec-banner').forEach(b => {
      b.style.animationPlayState = 'paused';
      bannerObserver.observe(b);
    });
  }

  /* ═══════════════════════════════════════════════════════════
     FEATURE 1: KPI TREND INDICATORS
  ═══════════════════════════════════════════════════════════ */
  function updateTrend() {
    const byMonth = {};
    S.all.forEach(r => {
      const d = new Date(r.timestamp?.replace(/(\d+)\/(\d+)\/(\d+)/, '$3-$1-$2'));
      if (isNaN(d)) return;
      const k = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      if (!byMonth[k]) byMonth[k] = [];
      byMonth[k].push(r);
    });
    const months = Object.keys(byMonth).sort();
    if (months.length < 2) { [0,1,2,3].forEach(i => { const el=$(`kpiTrend${i}`); if(el) el.innerHTML=''; }); return; }
    const cur  = byMonth[months[months.length-1]] || [];
    const prev = byMonth[months[months.length-2]] || [];
    if (!cur.length || !prev.length) return;

    const metrics = [
      { cur: cur.length, prev: prev.length, fmt: v => v.toLocaleString(), positive: true },
      { cur: avgArr(cur.map(r=>r.rating)), prev: avgArr(prev.map(r=>r.rating)), fmt: v => v.toFixed(2)+'★', positive: true },
      {
        cur: cur.filter(r=>r.understanding==='Yes, significantly').length/cur.length*100,
        prev: prev.filter(r=>r.understanding==='Yes, significantly').length/prev.length*100,
        fmt: v => v.toFixed(1)+'%', positive: true
      },
      {
        cur: new Set(cur.map(r=>r.speaker).filter(Boolean)).size,
        prev: new Set(prev.map(r=>r.speaker).filter(Boolean)).size,
        fmt: v => v.toLocaleString(), positive: true
      }
    ];

    metrics.forEach((m, i) => {
      const el = $(`kpiTrend${i}`);
      if (!el) return;
      if (!m.prev) { el.innerHTML = ''; return; }
      const pct = ((m.cur - m.prev) / m.prev * 100);
      const up = pct >= 0;
      const cls = up ? 'kpi-trend-up' : 'kpi-trend-down';
      const icon = up ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down';
      el.innerHTML = `<span class="${cls}"><i class="fa-solid ${icon}"></i> ${up?'+':''}${pct.toFixed(1)}% vs prev month</span>`;
    });
  }

  /* ═══════════════════════════════════════════════════════════
     FEATURE 2: SPARKLINE MINI-CHARTS
  ═══════════════════════════════════════════════════════════ */
  const sparkCharts = {};
  function buildSparklines() {
    const byMonth = {};
    S.all.forEach(r => {
      const d = new Date(r.timestamp?.replace(/(\d+)\/(\d+)\/(\d+)/, '$3-$1-$2'));
      if (isNaN(d)) return;
      const k = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      if (!byMonth[k]) byMonth[k] = [];
      byMonth[k].push(r);
    });
    const months = Object.keys(byMonth).sort().slice(-6);
    const monthData = months.map(k => byMonth[k] || []);

    const sparkDefs = [
      { id:'spark0', color:'#2563eb', vals: monthData.map(m => m.length) },
      { id:'spark1', color:'#d97706', vals: monthData.map(m => m.length ? avgArr(m.map(r=>r.rating)) : 0) },
      { id:'spark2', color:'#059669', vals: monthData.map(m => m.length ? m.filter(r=>r.understanding==='Yes, significantly').length/m.length*100 : 0) },
      { id:'spark3', color:'#7c3aed', vals: monthData.map(m => new Set(m.map(r=>r.speaker).filter(Boolean)).size) }
    ];

    sparkDefs.forEach(({id, color, vals}) => {
      const canvas = $(id);
      if (!canvas) return;
      if (sparkCharts[id]) { sparkCharts[id].destroy(); }
      const ctx = canvas.getContext('2d');
      const grad = ctx.createLinearGradient(0,0,0,32);
      grad.addColorStop(0, color+'44');
      grad.addColorStop(1, color+'00');
      sparkCharts[id] = new Chart(ctx, {
        type: 'line',
        data: {
          labels: months,
          datasets: [{ data: vals, borderColor: color, backgroundColor: grad, fill: true, tension: .4, pointRadius: 0, borderWidth: 2 }]
        },
        options: {
          responsive: false, maintainAspectRatio: false,
          animation: { duration: 600 },
          plugins: { legend: { display: false }, tooltip: { enabled: false }, datalabels: { display: false } },
          scales: { x: { display: false }, y: { display: false, beginAtZero: false } }
        }
      });
    });
  }

  /* ═══════════════════════════════════════════════════════════
     FEATURE 3: AI SMART INSIGHTS PANEL
  ═══════════════════════════════════════════════════════════ */
  function buildAIInsights() {
    const panel = $('insightsPanel');
    if (!panel) return;
    const data = S.filtered;
    const n = data.length;
    if (!n) { panel.classList.remove('visible'); return; }

    const deptMap = {};
    data.forEach(r => {
      if (!r.dept) return;
      if (!deptMap[r.dept]) deptMap[r.dept] = { sum:0, count:0 };
      deptMap[r.dept].sum += r.rating; deptMap[r.dept].count++;
    });
    const depts = Object.entries(deptMap).map(([name,v])=>({name,avg:v.sum/v.count,count:v.count})).sort((a,b)=>b.avg-a.avg);
    const topDept = depts[0];
    const botDept = depts[depts.length-1];

    const spMap = {};
    data.forEach(r => {
      if (!r.speaker) return;
      if (!spMap[r.speaker]) spMap[r.speaker]={sum:0,count:0};
      spMap[r.speaker].sum+=r.rating; spMap[r.speaker].count++;
    });
    const topSp = Object.entries(spMap).filter(([,v])=>v.count>=5).map(([name,v])=>({name,avg:v.sum/v.count})).sort((a,b)=>b.avg-a.avg)[0];

    const mm = {};
    data.forEach(r => {
      const d = new Date(r.timestamp?.replace(/(\d+)\/(\d+)\/(\d+)/,'$3-$1-$2'));
      if (isNaN(d)) return;
      const k = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
      mm[k] = (mm[k]||0)+1;
    });
    const peak = Object.entries(mm).sort((a,b)=>b[1]-a[1])[0];
    const peakLabel = peak ? (() => { const [y,m]=peak[0].split('-'); return new Date(+y,+m-1).toLocaleString('default',{month:'long',year:'numeric'}); })() : '—';

    const yesCount = data.filter(r=>r.understanding==='Yes, significantly').length;
    const yPct = (yesCount/n*100).toFixed(1);
    const globalAvg = n ? avgArr(data.map(r=>r.rating)) : 0;

    const lowDepts = depts.filter(d=>d.avg<3.5);

    const insights = [
      { cls:'ai-good', icon:'fa-trophy', text: topDept ? `<strong>${topDept.name}</strong> is the top-performing department with avg <strong>${topDept.avg.toFixed(2)}★</strong> across ${topDept.count} responses.` : 'Not enough data.' },
      topSp ? { cls:'ai-good', icon:'fa-star', text: `<strong>${topSp.name}</strong> is the highest-rated speaker with <strong>${topSp.avg.toFixed(2)}★</strong> average.` } : null,
      { cls:'ai-info', icon:'fa-calendar-day', text: `Peak submission month was <strong>${peakLabel}</strong> with <strong>${peak?peak[1]:0}</strong> responses.` },
      { cls: parseFloat(yPct)>=70?'ai-good':'ai-warn', icon:'fa-circle-check', text: `<strong>${yPct}%</strong> of respondents reported significant career impact from sessions.` },
      lowDepts.length ? { cls:'ai-bad', icon:'fa-triangle-exclamation', text: `⚠️ Low avg rating alert: <strong>${lowDepts.map(d=>d.name).join(', ')}</strong> ${lowDepts.length===1?'has':'have'} avg below 3.5★.` } : null,
      botDept && botDept!==topDept ? { cls:'ai-warn', icon:'fa-arrow-trend-down', text: `<strong>${botDept.name}</strong> has the lowest avg rating at <strong>${botDept.avg.toFixed(2)}★</strong> — consider targeted improvement.` } : null,
    ].filter(Boolean);

    panel.innerHTML = `
      <div class="insights-ai-panel-header">
        <i class="fa-solid fa-wand-magic-sparkles"></i> Smart Insights
        <span style="margin-left:auto;font-size:10px;color:#4b6a9b;font-weight:500;">${n.toLocaleString()} records analysed</span>
      </div>
      <ul class="ai-insight-list">
        ${insights.map(it=>`<li class="ai-insight-item ${it.cls}"><i class="fa-solid ${it.icon}"></i><span>${it.text}</span></li>`).join('')}
      </ul>
    `;
    panel.classList.add('visible');
  }

  /* ═══════════════════════════════════════════════════════════
     FEATURE 4: WORD CLOUD
  ═══════════════════════════════════════════════════════════ */
  const STOP_WORDS = new Set(['the','and','of','to','is','a','in','for','with','that','this','was','it','on','be','as','are','by','an','at','or','from','but','not','we','our','have','has','had','been','were','they','you','your','more','which','their','its','also','than','can','would','could','should','will','into','about','all','very','good','nice','great','i','my','me','was','so','do','did','just','no','na','nil','nan','nothing','none','please','yes','well']);

  function buildWordCloud() {
    const container = $('wordCloud');
    if (!container) return;
    const freq = {};
    S.filtered.forEach(r => {
      const text = (r.valuable_aspect||'') + ' ' + (r.future_topics||'');
      text.toLowerCase().replace(/[^a-z\s]/g,' ').split(/\s+/).forEach(w => {
        w = w.trim();
        if (w.length < 3 || STOP_WORDS.has(w)) return;
        freq[w] = (freq[w]||0) + 1;
      });
    });
    const words = Object.entries(freq).sort((a,b)=>b[1]-a[1]).slice(0,60);
    if (!words.length) { container.innerHTML = '<span style="color:#9ca3af;font-size:13px;">No text data available</span>'; return; }
    const maxF = words[0][1], minF = words[words.length-1][1];
    container.innerHTML = words.map(([w,f], i) => {
      const size = minF===maxF ? 18 : 12 + ((f-minF)/(maxF-minF))*20;
      const color = PALETTE[i % PALETTE.length];
      return `<span style="font-size:${size.toFixed(1)}px;color:${color};font-weight:${size>22?800:size>16?700:500};" title="${f} occurrences">${w}</span>`;
    }).join('');
  }

  /* ═══════════════════════════════════════════════════════════
     FEATURE 5: HEATMAP CALENDAR
  ═══════════════════════════════════════════════════════════ */
  function buildHeatmap() {
    const wrap = $('heatmapWrap');
    if (!wrap) return;

    const DAYS      = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
    const DAY_FULL  = { Mon:'Monday', Tue:'Tuesday', Wed:'Wednesday', Thu:'Thursday', Fri:'Friday', Sat:'Saturday', Sun:'Sunday' };
    const HOURS     = [6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21];
    const fmtHour   = h => h < 12 ? `${h}AM` : h === 12 ? '12PM' : `${h-12}PM`;
    const fmtDate   = d => d.toLocaleDateString('en-IN', { day:'2-digit', month:'short', year:'numeric' });

    /* Build grid: each cell holds count + sorted list of actual dates */
    const grid = {};
    const latestDatePerDay = {};       // most-recent real date per weekday
    DAYS.forEach(d => { grid[d] = {}; HOURS.forEach(h => grid[d][h] = { count:0, dates:[] }); });

    /* Collect min/max dates for range label */
    let minDate = null, maxDate = null;

    S.filtered.forEach(r => {
      const d = new Date(r.timestamp?.replace(/(\d+)\/(\d+)\/(\d+)/,'$3-$1-$2'));
      if (isNaN(d)) return;
      const dow = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()];
      const h   = d.getHours();
      if (!DAYS.includes(dow) || !HOURS.includes(h)) return;

      grid[dow][h].count++;
      const ds = fmtDate(d);
      if (!grid[dow][h].dates.includes(ds)) grid[dow][h].dates.push(ds);

      /* Track most-recent date per weekday */
      if (!latestDatePerDay[dow] || d > latestDatePerDay[dow]) latestDatePerDay[dow] = new Date(d);

      if (!minDate || d < minDate) minDate = new Date(d);
      if (!maxDate || d > maxDate) maxDate = new Date(d);
    });

    /* Update card subtitle with date range */
    const sub = wrap.closest('.chart-card')?.querySelector('.chart-sub');
    if (sub && minDate && maxDate) {
      sub.textContent = `Day × Hour intensity  ·  ${fmtDate(minDate)} – ${fmtDate(maxDate)}`;
    }

    const allVals = DAYS.flatMap(d => HOURS.map(h => grid[d][h].count));
    const maxV    = Math.max(...allVals, 1);

    let html = '<div class="heatmap-grid">';

    /* Top-left corner cell */
    html += '<div></div>';

    /* Hour header labels */
    HOURS.forEach(h => {
      html += `<div class="hm-hour-label">${fmtHour(h)}</div>`;
    });

    /* Day rows */
    DAYS.forEach(day => {
      /* Y-axis label: day name + most-recent actual date for that weekday */
      const latestD  = latestDatePerDay[day];
      const datePart = latestD
        ? latestD.toLocaleDateString('en-IN', { day:'2-digit', month:'short' })
        : '';
      html += `<div class="hm-day-label">
                 <span class="hm-day-name">${day}</span>
                 ${datePart ? `<span class="hm-day-date">${datePart}</span>` : ''}
               </div>`;

      /* Hour cells */
      HOURS.forEach(h => {
        const cell      = grid[day][h];
        const v         = cell.count;
        const intensity = v / maxV;
        const rr        = Math.round(2  + intensity * 10);
        const gg        = Math.round(40 + intensity * 70);
        const bb        = Math.round(120 + intensity * 120);
        const bg        = v === 0 ? 'var(--hm-empty, #e8edf4)' : `rgb(${rr},${gg},${bb})`;

        /* Tooltip: Day · HH:MM · N submissions · actual dates list */
        const dateList = cell.dates.sort().slice(0, 5).join(', ') + (cell.dates.length > 5 ? ` +${cell.dates.length-5} more` : '');
        const tip = v === 0
          ? `${DAY_FULL[day]} · ${fmtHour(h)} — No submissions`
          : `${DAY_FULL[day]} · ${fmtHour(h)}\n${v} submission${v>1?'s':''}\n${dateList}`;

        html += `<div class="hm-cell" style="background:${bg};" title="${tip}"></div>`;
      });
    });

    html += '</div>';
    wrap.innerHTML = html;
  }

  /* ═══════════════════════════════════════════════════════════
     FEATURE 6: SAVED FILTER PRESETS
  ═══════════════════════════════════════════════════════════ */
  function loadPresets() { return JSON.parse(localStorage.getItem('fiq-presets')||'[]'); }
  function savePresets(p) { localStorage.setItem('fiq-presets', JSON.stringify(p)); }

  function getCurrentFilterState() {
    return {
      search: $('fSearch').value,
      dept: $('fDept').value,
      speaker: $('fSpeaker').value,
      rating: $('fRating').value,
      impact: $('fImpact').value
    };
  }

  function applyPreset(preset) {
    $('fSearch').value  = preset.search  || '';
    $('gSearch').value  = preset.search  || '';
    $('fDept').value    = preset.dept    || '';
    $('fSpeaker').value = preset.speaker || '';
    $('fRating').value  = preset.rating  || '';
    $('fImpact').value  = preset.impact  || '';
    apply();
  }

  function renderPresetBar() {
    const bar = $('presetBar');
    if (!bar) return;
    const presets = loadPresets();
    bar.innerHTML = '';
    // Save button
    const saveBtn = document.createElement('button');
    saveBtn.className = 'preset-save-btn';
    saveBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> Save current';
    saveBtn.onclick = () => {
      const name = prompt('Name for this filter preset:');
      if (!name || !name.trim()) return;
      const presets2 = loadPresets();
      presets2.push({ name: name.trim(), ...getCurrentFilterState() });
      savePresets(presets2);
      renderPresetBar();
      toast('💾 Preset saved: ' + name.trim());
    };
    bar.appendChild(saveBtn);
    // Preset chips
    presets.forEach((p, idx) => {
      const chip = document.createElement('div');
      chip.className = 'preset-chip';
      chip.innerHTML = `<i class="fa-solid fa-bookmark"></i>${p.name}<span class="preset-chip-del" data-idx="${idx}"><i class="fa-solid fa-xmark"></i></span>`;
      chip.addEventListener('click', e => {
        if (e.target.closest('.preset-chip-del')) {
          const ps = loadPresets(); ps.splice(idx,1); savePresets(ps); renderPresetBar();
        } else {
          applyPreset(p);
          toast(`🔖 Preset applied: ${p.name}`);
        }
      });
      bar.appendChild(chip);
    });
  }

  /* ═══════════════════════════════════════════════════════════
     FEATURE 8: PIN / BOOKMARK ROWS
  ═══════════════════════════════════════════════════════════ */
  let pinnedRows = new Set(JSON.parse(localStorage.getItem('fiq-pinned')||'[]'));
  let showPinnedOnly = false;

  function savePinned() { localStorage.setItem('fiq-pinned', JSON.stringify([...pinnedRows])); }

  function buildRowWithPin(r, i, q) {
    const rc = `rb${r.rating}`;
    const dc = deptC(r.dept);
    const rowKey = `${r.timestamp}__${r.name}`;
    const isPinned = pinnedRows.has(rowKey);
    const pinnedCls = isPinned ? 'row-pinned' : '';
    const pinCls = isPinned ? 'pinned' : '';
    return `<tr data-ri="${i}" data-rk="${rowKey}" class="${pinnedCls}" title="Click to see full details">
      <td class="tc-center" style="padding:8px;">
        <button class="pin-btn ${pinCls}" data-rk="${rowKey}" title="${isPinned?'Unpin':'Pin'} row" onclick="event.stopPropagation()">
          <i class="fa-${isPinned?'solid':'regular'} fa-thumbtack"></i>
        </button>
      </td>
      <td class="tc-date">${hl(fmtDate(r.timestamp),q)}</td>
      <td>
        <div class="tc-name">${hl(r.name||'—',q)}</div>
        <div class="tc-roll">${hl(r.roll_no||'',q)}</div>
      </td>
      <td>
        <span class="dept-pill" style="background:${dc}18;color:${dc};">${hl(r.dept||'—',q)}</span>
      </td>
      <td style="font-weight:600;white-space:nowrap;font-size:13px;">${hl(r.speaker||'—',q)}</td>
      <td class="tc-center">
        <span class="r-badge ${rc}">${r.rating} <i class="fa-solid fa-star" style="font-size:9px;"></i></span>
      </td>
      <td class="tc-text">${hl(r.valuable_aspect||'—',q)}</td>
      <td class="tc-text">
        ${r.improvements?`<div style="margin-bottom:4px;"><span style="font-size:9px;font-weight:800;color:#9ca3af;text-transform:uppercase;letter-spacing:.5px;">SUGG </span>${hl(r.improvements,q)}</div>`:''}
        ${r.future_topics?`<div><span style="font-size:9px;font-weight:800;color:#9ca3af;text-transform:uppercase;letter-spacing:.5px;">TOPICS </span>${hl(r.future_topics,q)}</div>`:''}
        ${!r.improvements&&!r.future_topics?'—':''}
      </td>
    </tr>`;
  }

  /* ═══════════════════════════════════════════════════════════
     FEATURE 9: DRILL-DOWN KPI CARDS
  ═══════════════════════════════════════════════════════════ */
  function wireKPIDrilldown() {
    $$('.kpi-drillable').forEach(card => {
      card.onclick = () => {
        const kpi = card.dataset.kpi;
        if (kpi==='0') { clearAll(); }
        else if (kpi==='1') { $('fRating').value='4'; apply(); }
        else if (kpi==='2') { $('fImpact').value='Yes, significantly'; apply(); }
        // kpi 3 (speakers) — no direct filter
      };
    });
  }

  /* ═══════════════════════════════════════════════════════════
     FEATURE 13: LAST UPDATED + ALERT THRESHOLD
  ═══════════════════════════════════════════════════════════ */
  function updateDataMeta() {
    const meta = $('dataMeta');
    if (!meta) return;
    const dates = S.all.map(r => new Date(r.timestamp?.replace(/(\d+)\/(\d+)\/(\d+)/,'$3-$1-$2'))).filter(d=>!isNaN(d));
    if (!dates.length) return;
    const latest = new Date(Math.max(...dates));
    meta.innerHTML = `
      <span>📅 Data as of ${latest.toLocaleDateString('default',{month:'short',day:'numeric',year:'numeric'})}</span>
      <span>${S.all.length.toLocaleString()} records</span>
    `;
    // Print date
    const pd = $('printDate');
    if (pd) pd.textContent = `Generated: ${new Date().toLocaleString()}`;
  }

  function checkThreshold() {
    const inp = $('thresholdInput');
    const card = document.querySelector('.kpi-amber');
    if (!inp || !card) return;
    const threshold = parseFloat(inp.value) || 3.5;
    const n = S.filtered.length;
    const avg = n ? avgArr(S.filtered.map(r=>r.rating)) : 0;
    const oldIcon = card.querySelector('.kpi-alert-icon');
    if (oldIcon) oldIcon.remove();
    if (n > 0 && avg < threshold) {
      card.classList.add('alert-active');
      const icon = document.createElement('i');
      icon.className = 'fa-solid fa-triangle-exclamation kpi-alert-icon';
      icon.title = `Avg rating ${avg.toFixed(2)} is below threshold ${threshold}`;
      card.appendChild(icon);
    } else {
      card.classList.remove('alert-active');
    }
  }

  /* ═══════════════════════════════════════════════════════════
     FEATURE 14: SECTION COLLAPSE TOGGLE
  ═══════════════════════════════════════════════════════════ */
  function initSectionCollapse() {
    const sections = {
      'overview':  ['kpi-grid','insightsRow','insightsPanel','filter-cmd'],
      'analytics': ['chart-row-3','dept-card','chart-row-2','wordCloud','heatmapWrap'],
      'speakers':  ['speakerGrid'],
      'table':     ['colPanel','tbl-scroll-wrap','tbl-foot']
    };

    $$('.sec-collapse-btn').forEach(btn => {
      const sec = btn.dataset.sec;
      const collapsed = localStorage.getItem(`fiq-collapse-${sec}`) === 'true';
      if (collapsed) {
        btn.classList.add('collapsed');
        getSecCollapsible(sec).forEach(el => { if(el) el.classList.add('collapsed'); });
      }
      btn.onclick = e => {
        e.stopPropagation();
        const isCollapsed = btn.classList.toggle('collapsed');
        localStorage.setItem(`fiq-collapse-${sec}`, isCollapsed);
        getSecCollapsible(sec).forEach(el => { if(el) el.classList.toggle('collapsed', isCollapsed); });
      };
    });
  }

  function getSecCollapsible(sec) {
    const secEl = document.getElementById(`sec-${sec}`);
    if (!sec || !secEl) return [];
    // return all direct children of the section except the banner
    return [...secEl.children].filter(c => !c.classList.contains('sec-banner'));
  }

  /* ═══════════════════════════════════════════════════════════
     FEATURE 10: KEYBOARD NAVIGATION
  ═══════════════════════════════════════════════════════════ */
  function initKeyboardNav() {
    const secScroll = id => {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    document.addEventListener('keydown', e => {
      // Skip if focus is in an input/select/textarea
      const tag = e.target.tagName;
      const inInput = tag==='INPUT'||tag==='SELECT'||tag==='TEXTAREA';
      if (!inInput) {
        if (e.key==='1') { e.preventDefault(); secScroll('sec-overview'); }
        if (e.key==='2') { e.preventDefault(); secScroll('sec-analytics'); }
        if (e.key==='3') { e.preventDefault(); secScroll('sec-speakers'); }
        if (e.key==='4') { e.preventDefault(); secScroll('sec-table'); }
        if (e.key==='?') { e.preventDefault(); toggleKbHelp(); }
        if (e.key==='Escape') {
          if (!$('kbHelp').classList.contains('hidden')) { toggleKbHelp(false); return; }
          closeModal();
          clearAll();
        }
      }
      if ((e.metaKey||e.ctrlKey) && e.key==='p') {
        e.preventDefault(); window.print();
      }
    });
  }

  function toggleKbHelp(show) {
    const el = $('kbHelp');
    if (!el) return;
    if (typeof show === 'boolean') el.classList.toggle('hidden', !show);
    else el.classList.toggle('hidden');
  }

  /* ═══════════════════════════════════════════════════════════
     FEATURE 11: MOBILE BOTTOM NAV
  ═══════════════════════════════════════════════════════════ */
  function initMobileNav() {
    const pgBody = document.querySelector('.pg-body');
    $$('.mob-nav-btn').forEach(btn => {
      btn.onclick = () => {
        const secId = btn.dataset.sec;
        const el = document.getElementById(secId);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
        $$('.mob-nav-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
      };
    });
    // Sync active on scroll-spy
    if (pgBody) {
      pgBody.addEventListener('scroll', () => {
        const secs = ['sec-overview','sec-analytics','sec-speakers','sec-table'];
        let active = secs[0];
        secs.forEach(id => {
          const el = document.getElementById(id);
          if (!el) return;
          const rect = el.getBoundingClientRect();
          if (rect.top <= 120) active = id;
        });
        $$('.mob-nav-btn').forEach(b => b.classList.toggle('active', b.dataset.sec===active));
      }, { passive: true });
    }
  }

  /* ═══════════════════════════════════════════════════════════
     FEATURE 12: ONBOARDING TOUR
  ═══════════════════════════════════════════════════════════ */
  const TOUR_STEPS = [
    {
      target: 'sidebar',
      title: '🗂 Navigation Sidebar',
      desc: 'Use the sidebar to jump between Overview, Analytics, Speakers, and Data Explorer sections. It collapses to icon-only mode when you click the menu button.',
      pos: 'right'
    },
    {
      target: 'gSearch',
      title: '🔍 Global Search',
      desc: 'Type anything here to instantly search across all fields — student names, roll numbers, speakers, feedback content. Press ⌘K to focus from anywhere.',
      pos: 'bottom'
    },
    {
      target: 'filter-cmd',
      title: '⚙️ Filter Engine',
      desc: 'Filter by department, speaker, rating, or career impact. Save your favorite filter combinations as presets and apply them with one click. Set an alert threshold for average rating.',
      pos: 'top'
    },
    {
      target: 'sec-analytics',
      title: '📊 Analytics Charts',
      desc: 'Explore rating distributions, career impact donuts, timeline trends, speaker quality matrices, word clouds, and submission heatmaps — all update live with filters.',
      pos: 'top'
    },
    {
      target: 'btnExport',
      title: '📥 Export & Print',
      desc: 'Download filtered data as CSV with the Export button, or use the print button (🖨) to generate a clean PDF report. Ctrl+P also works!',
      pos: 'bottom'
    }
  ];
  let tourStep = 0;

  function startTour() {
    tourStep = 0;
    showTourStep();
    $('tourOverlay').classList.remove('hidden');
  }

  function showTourStep() {
    const step = TOUR_STEPS[tourStep];
    if (!step) { endTour(); return; }
    $('tourStepNum').textContent = `Step ${tourStep+1} / ${TOUR_STEPS.length}`;
    $('tourTitle').textContent = step.title;
    $('tourDesc').textContent = step.desc;
    $('tourNext').innerHTML = tourStep < TOUR_STEPS.length-1
      ? 'Next <i class="fa-solid fa-arrow-right"></i>'
      : 'Finish <i class="fa-solid fa-check"></i>';

    const target = $(step.target) || document.querySelector(`.${step.target}`) || document.getElementById(step.target);
    if (target) {
      const rect = target.getBoundingClientRect();
      const hl = $('tourHighlight');
      hl.style.top    = (rect.top - 6) + 'px';
      hl.style.left   = (rect.left - 6) + 'px';
      hl.style.width  = (rect.width + 12) + 'px';
      hl.style.height = (rect.height + 12) + 'px';

      const box = $('tourBox');
      const bh = 200, bw = 320;
      const top  = Math.max(10, Math.min(rect.bottom + 16, window.innerHeight - bh - 10));
      const left = Math.max(10, Math.min(rect.left, window.innerWidth - bw - 10));
      box.style.top  = top + 'px';
      box.style.left = left + 'px';
    }
  }

  function endTour() {
    $('tourOverlay').classList.add('hidden');
    localStorage.setItem('fiq-toured', 'true');
    toast('✓ Tour complete! Press ? to replay anytime.');
  }

  function initTour() {
    $('tourNext').onclick = () => { tourStep++; showTourStep(); };
    $('tourSkip').onclick = () => endTour();
    $('btnTour').onclick = () => startTour();
    if (!localStorage.getItem('fiq-toured')) {
      setTimeout(() => startTour(), 1200);
    }
  }

  /* ═══════════════════════════════════════════════════════════
     PATCH apply() with new feature calls
  ═══════════════════════════════════════════════════════════ */
  /* We'll patch the table rendering to use buildRowWithPin */

  /* Override buildRow to use new pin version */
  function buildRow(r, i, q) { return buildRowWithPin(r, i, q); }

  /* Override renderTable to support showPinnedOnly */
  const _origRenderTable = renderTable;
  function renderTable() {
    const data = showPinnedOnly
      ? S.filtered.filter(r => pinnedRows.has(`${r.timestamp}__${r.name}`))
      : S.filtered;

    const total = data.length;
    const pages = Math.max(1, Math.ceil(total/S.rpp));
    if (S.page > pages) S.page = pages;
    const start = (S.page-1)*S.rpp, end = Math.min(start+S.rpp, total);
    const q = $('fSearch').value.trim();

    $('tblLabel').textContent = total===0
      ? (showPinnedOnly ? 'No pinned records' : 'No matching records')
      : `Showing ${(start+1).toLocaleString()}–${end.toLocaleString()} of ${total.toLocaleString()} records`;

    const tbody = $('tblBody');
    if (!total) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;padding:48px;color:#9ca3af;">
        <i class="fa-solid fa-inbox" style="font-size:30px;display:block;margin-bottom:8px;opacity:.35;"></i>
        ${showPinnedOnly ? 'No pinned rows. Click the pin icon on any row.' : 'No results. <a href="#" onclick="document.getElementById(\'btnClear\').click();return false;" style="color:var(--blue);">Clear filters</a>'}
      </td></tr>`;
    } else {
      tbody.innerHTML = data.slice(start, end).map((r,i) => buildRow(r, start+i, q)).join('');
      // Row click → modal (not pin button)
      tbody.querySelectorAll('tr[data-ri]').forEach(tr => {
        tr.onclick = e => {
          if (e.target.closest('.pin-btn')) return;
          openModal(data[+tr.dataset.ri]);
        };
      });
      // Pin button delegation
      tbody.querySelectorAll('.pin-btn').forEach(btn => {
        btn.onclick = e => {
          e.stopPropagation();
          const rk = btn.dataset.rk;
          if (pinnedRows.has(rk)) { pinnedRows.delete(rk); } else { pinnedRows.add(rk); }
          savePinned();
          renderTable();
          applyColViz();
        };
      });
    }

    $('pgF').disabled = S.page===1; $('pgP').disabled = S.page===1;
    $('pgN').disabled = S.page===pages; $('pgL').disabled = S.page===pages;
    $('pgInfo').textContent = `Page ${S.page} of ${pages}`;
    applyColViz();
  }

  /* Extend applyColViz to handle extra pin column */
  const _origApplyColViz = applyColViz;
  function applyColViz() {
    const tbl = $('dataTable');
    if (!tbl) return;
    // col 0 is pin (always visible), cols 1-7 are data cols mapped to colViz[0-6]
    S.colViz.forEach((v,i) => {
      tbl.querySelectorAll(`th:nth-child(${i+2}),td:nth-child(${i+2})`).forEach(c => c.style.display = v ? '' : 'none');
    });
  }

  /* ═══════════════════════════════════════════════════════════
     INIT ALL NEW FEATURES
  ═══════════════════════════════════════════════════════════ */
  function initFeatures() {
    // F6: Preset bar
    renderPresetBar();

    // F7: Print button
    const btnPrint = $('btnPrint');
    if (btnPrint) btnPrint.onclick = () => window.print();

    // F8: Pin toggle
    const btnShowPinned = $('btnShowPinned');
    if (btnShowPinned) {
      btnShowPinned.onclick = () => {
        showPinnedOnly = !showPinnedOnly;
        btnShowPinned.classList.toggle('btn-show-pinned-active', showPinnedOnly);
        S.page = 1;
        renderTable();
      };
    }

    // F9: KPI drilldown
    wireKPIDrilldown();

    // F10: Keyboard nav
    initKeyboardNav();
    const kbClose = $('kbHelpClose');
    if (kbClose) kbClose.onclick = () => toggleKbHelp(false);

    // F11: Mobile nav
    initMobileNav();

    // F12: Tour
    initTour();

    // F13: Threshold
    const thr = $('thresholdInput');
    if (thr) thr.addEventListener('input', checkThreshold);

    // F14: Section collapse
    initSectionCollapse();

    // F13: Data meta
    updateDataMeta();

    // F2: Sparklines (one-time init)
    buildSparklines();

    // Smart Search Initialization
    initSmartSearch();
  }

  /* ═══════════════════════════════════════════════════════════
     SMART SEARCH LOGIC & INTERACTIVE AUTOCOMPLETE
  ═══════════════════════════════════════════════════════════ */
  const PLACEHOLDERS = [
    'Search student names…',
    'Search roll numbers (e.g. 21BCS)…',
    'Search departments (e.g. CSE)…',
    'Search speakers (e.g. Amit)…',
    'Search topics (e.g. ML, Web)…',
    'Search suggestions or comments…'
  ];

  let phIdx = 0;
  let charIdx = 0;
  let isDeleting = false;
  let currentText = '';
  let placeholderTimeout = null;

  function initPlaceholderCycle() {
    const el = $('gSearch');
    if (!el) return;

    function type() {
      const fullText = PLACEHOLDERS[phIdx];
      if (isDeleting) {
        currentText = fullText.substring(0, charIdx - 1);
        charIdx--;
      } else {
        currentText = fullText.substring(0, charIdx + 1);
        charIdx++;
      }

      el.placeholder = currentText;

      let speed = 60;
      if (isDeleting) speed = 30;

      if (!isDeleting && currentText === fullText) {
        speed = 2200; // wait at end
        isDeleting = true;
      } else if (isDeleting && currentText === '') {
        isDeleting = false;
        phIdx = (phIdx + 1) % PLACEHOLDERS.length;
        speed = 400; // wait before starting next
      }

      placeholderTimeout = setTimeout(type, speed);
    }

    type();
  }

  function getRecentSearches() {
    try {
      return JSON.parse(localStorage.getItem('fiq-recent-searches') || '[]');
    } catch(e) { return []; }
  }

  function saveRecentSearch(q) {
    if (!q || !q.trim()) return;
    q = q.trim();
    let history = getRecentSearches();
    history = history.filter(x => x.toLowerCase() !== q.toLowerCase());
    history.unshift(q);
    history = history.slice(0, 5);
    localStorage.setItem('fiq-recent-searches', JSON.stringify(history));
  }

  function deleteRecentSearch(q) {
    let history = getRecentSearches();
    history = history.filter(x => x.toLowerCase() !== q.toLowerCase());
    localStorage.setItem('fiq-recent-searches', JSON.stringify(history));
  }

  function highlightText(text, q) {
    if (!text || !q) return text || '';
    const escaped = q.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    return text.replace(new RegExp(`(${escaped})`, 'gi'), '<mark>$1</mark>');
  }

  function getSnippet(text, idx, qLen) {
    const start = Math.max(0, idx - 18);
    const end = Math.min(text.length, idx + qLen + 22);
    let snip = text.substring(start, end);
    if (start > 0) snip = '…' + snip;
    if (end < text.length) snip = snip + '…';

    const exactWord = text.substring(idx, idx + qLen);
    const escaped = exactWord.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&');
    return snip.replace(new RegExp(`(${escaped})`, 'gi'), '<mark>$1</mark>');
  }

  let activeIndex = -1;

  function initSmartSearch() {
    const gSearch = $('gSearch');
    const fSearch = $('fSearch');
    const dropdown = $('searchDropdown');
    const clearBtn = $('searchClear');
    const kbd = $('searchKbd');
    const spin = $('searchSpinner');

    if (!gSearch || !dropdown) return;

    // Start placeholder typing animation
    initPlaceholderCycle();

    // Prevent search dropdown mousedown from blurring input
    dropdown.addEventListener('mousedown', e => {
      e.preventDefault();
    });

    // Input handlers
    const handleSearchInput = deb((val) => {
      // Sync the bottom search field
      if (fSearch && fSearch.value !== val) {
        fSearch.value = val;
      }
      
      triggerSpinner();
      
      // Update clean button, kbd layout and search suggestions
      updateSearchState(val);
      renderSearchDropdown(val);
      
      // Apply filters live
      apply();
    }, 180);

    gSearch.addEventListener('input', e => {
      handleSearchInput(e.target.value);
    });

    if (fSearch) {
      fSearch.addEventListener('input', e => {
        gSearch.value = e.target.value;
        handleSearchInput(e.target.value);
      });
    }

    gSearch.addEventListener('focus', () => {
      activeIndex = -1;
      updateSearchState(gSearch.value);
      renderSearchDropdown(gSearch.value);
      gSearch.setAttribute('aria-expanded', 'true');
    });

    gSearch.addEventListener('blur', () => {
      closeDropdown();
    });

    // Clear button action
    if (clearBtn) {
      clearBtn.onclick = () => {
        gSearch.value = '';
        if (fSearch) fSearch.value = '';
        updateSearchState('');
        closeDropdown();
        apply();
        gSearch.focus();
      };
    }

    // Keyboard handlers inside input
    gSearch.addEventListener('keydown', e => {
      const items = dropdown.querySelectorAll('.sd-item');
      if (dropdown.classList.contains('hidden') || items.length === 0) {
        if (e.key === 'Enter') {
          saveRecentSearch(gSearch.value);
          closeDropdown();
        }
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        moveFocus(items, 'down');
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        moveFocus(items, 'up');
      } else if (e.key === 'Enter') {
        e.preventDefault();
        selectActiveItem(items);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeDropdown();
        gSearch.blur();
      }
    });

    let spinnerTimeout = null;
    function triggerSpinner() {
      if (!spin) return;
      spin.className = 'fa-solid fa-circle-notch fa-spin tb-search-ico';
      spin.style.color = 'var(--blue)';
      clearTimeout(spinnerTimeout);
      spinnerTimeout = setTimeout(() => {
        spin.className = 'fa-solid fa-magnifying-glass tb-search-ico';
        spin.style.color = '';
      }, 350);
    }

    function updateSearchState(val) {
      const hasVal = !!val.trim();
      if (clearBtn) clearBtn.classList.toggle('hidden', !hasVal);
      if (kbd) kbd.classList.toggle('hidden', hasVal);
    }

    function moveFocus(items, dir) {
      if (activeIndex >= 0 && activeIndex < items.length) {
        items[activeIndex].classList.remove('sd-focused');
        items[activeIndex].removeAttribute('aria-selected');
      }

      if (dir === 'down') {
        activeIndex = (activeIndex + 1) % items.length;
      } else {
        activeIndex = (activeIndex - 1 + items.length) % items.length;
      }

      const cur = items[activeIndex];
      cur.classList.add('sd-focused');
      cur.setAttribute('aria-selected', 'true');
      cur.scrollIntoView({ block: 'nearest' });

      if (!cur.id) cur.id = `sd-opt-${activeIndex}`;
      gSearch.setAttribute('aria-activedescendant', cur.id);
    }

    function selectActiveItem(items) {
      if (activeIndex >= 0 && activeIndex < items.length) {
        items[activeIndex].click();
      } else {
        saveRecentSearch(gSearch.value);
        closeDropdown();
        apply();
      }
    }

    function closeDropdown() {
      dropdown.classList.add('hidden');
      dropdown.innerHTML = '';
      activeIndex = -1;
      gSearch.setAttribute('aria-expanded', 'false');
      gSearch.removeAttribute('aria-activedescendant');
    }

    function renderSearchDropdown(q = '') {
      q = q.trim().toLowerCase();

      // If active element is not gSearch, don't display
      if (document.activeElement !== gSearch) {
        dropdown.classList.add('hidden');
        return;
      }

      if (!q) {
        const recents = getRecentSearches();
        let html = '';

        if (recents.length > 0) {
          html += `
            <div class="sd-section-header">
              <i class="fa-solid fa-clock-rotate-left"></i> Recent Searches
            </div>
            <div class="sd-recent-row">
              ${recents.map(r => `
                <div class="sd-recent-chip" data-query="${r}">
                  <span>${r}</span>
                  <i class="fa-solid fa-xmark sd-recent-del" data-query="${r}"></i>
                </div>
              `).join('')}
            </div>
          `;
        }

        html += `
          <div class="sd-section-header">
            <i class="fa-solid fa-bolt"></i> Quick Categories
          </div>
          <div class="sd-item" data-action="cat-cse">
            <div class="sd-item-icon blue"><i class="fa-solid fa-building-columns"></i></div>
            <div class="sd-item-body">
              <div class="sd-item-label">Computer Science (CSE)</div>
              <div class="sd-item-meta">Filter feedback for B.Tech CSE department</div>
            </div>
            <div class="sd-item-badge">Dept</div>
          </div>
          <div class="sd-item" data-action="cat-ece">
            <div class="sd-item-icon violet"><i class="fa-solid fa-building-columns"></i></div>
            <div class="sd-item-body">
              <div class="sd-item-label">Electronics & Communication (ECE)</div>
              <div class="sd-item-meta">Filter feedback for B.Tech ECE department</div>
            </div>
            <div class="sd-item-badge">Dept</div>
          </div>
          <div class="sd-item" data-action="cat-high-rating">
            <div class="sd-item-icon emerald"><i class="fa-solid fa-star"></i></div>
            <div class="sd-item-body">
              <div class="sd-item-label">Highly Rated (5★)</div>
              <div class="sd-item-meta">Filter feedback rated exactly 5 Stars</div>
            </div>
            <div class="sd-item-badge">Rating</div>
          </div>
        `;

        dropdown.innerHTML = html;
        dropdown.classList.remove('hidden');
        gSearch.setAttribute('aria-expanded', 'true');
        bindClicks();
        return;
      }

      // Query active: search all data
      const depts = new Set();
      const speakers = new Set();
      const students = [];
      const comments = [];

      S.all.forEach(r => {
        const rDept = r.dept || '';
        const rSp = r.speaker || '';
        const rName = r.name || '';
        const rRoll = r.roll_no || '';
        const rVal = r.valuable_aspect || '';
        const rImp = r.improvements || '';
        const rFut = r.future_topics || '';

        if (rDept.toLowerCase().includes(q)) depts.add(rDept);
        if (rSp.toLowerCase().includes(q)) speakers.add(rSp);

        if (rName.toLowerCase().includes(q) || rRoll.toLowerCase().includes(q)) {
          if (students.length < 50 && !students.some(s => s.roll_no === rRoll)) {
            students.push({ name: rName, roll_no: rRoll, dept: rDept });
          }
        }

        const valIdx = rVal.toLowerCase().indexOf(q);
        const impIdx = rImp.toLowerCase().indexOf(q);
        const futIdx = rFut.toLowerCase().indexOf(q);

        if (valIdx !== -1 || impIdx !== -1 || futIdx !== -1) {
          if (comments.length < 50) {
            let snippet = '';
            let field = '';
            if (valIdx !== -1) {
              snippet = getSnippet(rVal, valIdx, q.length);
              field = 'Valuable Aspect';
            } else if (impIdx !== -1) {
              snippet = getSnippet(rImp, impIdx, q.length);
              field = 'Improvement Suggestion';
            } else {
              snippet = getSnippet(rFut, futIdx, q.length);
              field = 'Future Topics';
            }
            comments.push({ snippet, field, name: rName });
          }
        }
      });

      let html = '';
      let count = 0;

      const mDepts = [...depts].slice(0, 3);
      const mSpeakers = [...speakers].slice(0, 3);
      const mStudents = students.slice(0, 4);
      const mComments = comments.slice(0, 3);

      if (mDepts.length > 0) {
        html += `<div class="sd-section-header"><i class="fa-solid fa-building-columns"></i> Departments</div>`;
        mDepts.forEach(d => {
          count++;
          html += `
            <div class="sd-item" data-action="filter-dept" data-value="${d}">
              <div class="sd-item-icon blue"><i class="fa-solid fa-building-columns"></i></div>
              <div class="sd-item-body">
                <div class="sd-item-label">${highlightText(d, q)}</div>
                <div class="sd-item-meta">${DEPT_META[d]?.full || 'Department'}</div>
              </div>
              <div class="sd-item-badge">Dept</div>
            </div>
          `;
        });
      }

      if (mSpeakers.length > 0) {
        html += `<div class="sd-section-header"><i class="fa-solid fa-user-tie"></i> Guest Speakers</div>`;
        mSpeakers.forEach(s => {
          count++;
          html += `
            <div class="sd-item" data-action="filter-speaker" data-value="${s}">
              <div class="sd-item-icon amber"><i class="fa-solid fa-user-tie"></i></div>
              <div class="sd-item-body">
                <div class="sd-item-label">${highlightText(s, q)}</div>
                <div class="sd-item-meta">Alumni Speaker</div>
              </div>
              <div class="sd-item-badge">Speaker</div>
            </div>
          `;
        });
      }

      if (mStudents.length > 0) {
        html += `<div class="sd-section-header"><i class="fa-solid fa-graduation-cap"></i> Students</div>`;
        mStudents.forEach(s => {
          count++;
          html += `
            <div class="sd-item" data-action="search-term" data-value="${s.name}">
              <div class="sd-item-icon violet"><i class="fa-solid fa-user"></i></div>
              <div class="sd-item-body">
                <div class="sd-item-label">${highlightText(s.name, q)} <span style="font-weight:400;color:var(--t3);font-size:11px;">(${highlightText(s.roll_no, q)})</span></div>
                <div class="sd-item-meta">${s.dept}</div>
              </div>
              <div class="sd-item-badge">Student</div>
            </div>
          `;
        });
      }

      if (mComments.length > 0) {
        html += `<div class="sd-section-header"><i class="fa-solid fa-comment-dots"></i> Feedback Highlight</div>`;
        mComments.forEach(c => {
          count++;
          html += `
            <div class="sd-item" data-action="search-term" data-value="${q}">
              <div class="sd-item-icon emerald"><i class="fa-solid fa-comment-dots"></i></div>
              <div class="sd-item-body">
                <div class="sd-item-label">${c.snippet}</div>
                <div class="sd-item-meta">in ${c.field} by ${c.name || 'Anonymous'}</div>
              </div>
              <div class="sd-item-badge">Comment</div>
            </div>
          `;
        });
      }

      if (count === 0) {
        html = `
          <div class="sd-empty">
            <i class="fa-solid fa-magnifying-glass"></i>
            <div>No suggestions found for "<strong>${q}</strong>"</div>
            <div style="font-size:11.5px;color:var(--t4);margin-top:4px;">Press Enter to search entire database</div>
          </div>
        `;
      } else {
        html += `
          <div class="sd-footer">
            <span>Use <kbd>↓</kbd> <kbd>↑</kbd> to navigate, <kbd>Enter</kbd> to select</span>
            <span>Press <kbd>Enter</kbd> to search all</span>
          </div>
        `;
      }

      dropdown.innerHTML = html;
      dropdown.classList.remove('hidden');
      gSearch.setAttribute('aria-expanded', 'true');
      bindClicks();
    }

    function bindClicks() {
      // Autocomplete list items
      dropdown.querySelectorAll('.sd-item').forEach(item => {
        item.onclick = (e) => {
          e.stopPropagation();
          const action = item.dataset.action;
          const val = item.dataset.value;

          if (action === 'filter-dept') {
            $('fDept').value = val;
            gSearch.value = '';
            if (fSearch) fSearch.value = '';
            saveRecentSearch(val);
          } else if (action === 'filter-speaker') {
            $('fSpeaker').value = val;
            gSearch.value = '';
            if (fSearch) fSearch.value = '';
            saveRecentSearch(val);
          } else if (action === 'search-term') {
            gSearch.value = val;
            if (fSearch) fSearch.value = val;
            saveRecentSearch(val);
          } else if (action === 'cat-cse') {
            $('fDept').value = 'B.Tech CSE';
            gSearch.value = '';
            if (fSearch) fSearch.value = '';
          } else if (action === 'cat-ece') {
            $('fDept').value = 'B.Tech ECE';
            gSearch.value = '';
            if (fSearch) fSearch.value = '';
          } else if (action === 'cat-high-rating') {
            $('fRating').value = '5';
            gSearch.value = '';
            if (fSearch) fSearch.value = '';
          }

          updateSearchState(gSearch.value);
          apply();
          closeDropdown();
        };
      });

      // Recent chips
      dropdown.querySelectorAll('.sd-recent-chip').forEach(chip => {
        chip.onclick = (e) => {
          e.stopPropagation();

          // Delete search history item
          const delBtn = e.target.closest('.sd-recent-del');
          if (delBtn) {
            const q = delBtn.dataset.query;
            deleteRecentSearch(q);
            renderSearchDropdown(gSearch.value);
            return;
          }

          const q = chip.dataset.query;
          gSearch.value = q;
          if (fSearch) fSearch.value = q;
          saveRecentSearch(q);
          updateSearchState(q);
          apply();
          closeDropdown();
        };
      });
    }
  }

  /* Extend apply() to call new feature functions */
  const _origApply = apply;
  function apply() {
    const q  = $('fSearch').value.toLowerCase().trim();
    const dept    = $('fDept').value;
    const speaker = $('fSpeaker').value;
    const rating  = $('fRating').value ? +$('fRating').value : null;
    const impact  = $('fImpact').value;

    S.filtered = S.all.filter(r => {
      if (dept    && r.dept        !== dept)    return false;
      if (speaker && r.speaker     !== speaker) return false;
      if (rating !== null && r.rating !== rating) return false;
      if (impact  && r.understanding !== impact) return false;
      if (q) {
        const pool = [r.name,r.roll_no,r.speaker,r.dept,r.valuable_aspect,r.improvements,r.future_topics].join(' ').toLowerCase();
        if (!pool.includes(q)) return false;
      }
      return true;
    });

    S.page = 1;
    sortData();
    updateKPIs();
    updateTrend();      // F1
    buildInsights();
    buildAIInsights();  // F3
    updateFilterUI();
    buildAllCharts();
    renderDeptChart();
    renderSpeakers();
    renderTable();
    buildWordCloud();   // F4
    buildHeatmap();     // F5
    checkThreshold();   // F13

    // Update topbar search UI and results badge
    const gSearch = $('gSearch');
    const clearBtn = $('searchClear');
    const kbd = $('searchKbd');
    const searchCountEl = $('searchCount');
    
    if (gSearch) {
      const val = gSearch.value;
      const hasVal = !!val.trim();
      if (clearBtn) clearBtn.classList.toggle('hidden', !hasVal);
      if (kbd) kbd.classList.toggle('hidden', hasVal);
      
      if (searchCountEl) {
        if (hasVal) {
          searchCountEl.textContent = `${S.filtered.length} match${S.filtered.length===1?'':'es'}`;
          searchCountEl.classList.remove('hidden');
        } else {
          searchCountEl.classList.add('hidden');
        }
      }
    }

    const hasFilter = dept || speaker || rating !== null || impact || $('fSearch').value.trim();
    if (hasFilter && S.filtered.length > 0) {
      const pct = ((S.filtered.length / S.all.length) * 100).toFixed(1);
      const avgRat = (S.filtered.reduce((a,r)=>a+r.rating,0)/S.filtered.length).toFixed(2);
      toast(`📊 <strong>${S.filtered.length.toLocaleString()}</strong> matches · ${pct}% of total · avg ${avgRat}★`);
    } else if (hasFilter && S.filtered.length === 0) {
      toast('⚠️ No records match the current filters');
    }
  }

  /* ─── LAUNCH ─── */
  init();
  initFeatures();
})();
