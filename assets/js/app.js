/* ============================================================
   Dashboard de Entregas — lógica principal
   Lê a planilha do Google Sheets ao vivo (gviz/CSV),
   calcula os indicadores e renderiza os gráficos.
   ============================================================ */
(function () {
  "use strict";

  const CFG = window.DASHBOARD_CONFIG;
  const charts = {};      // instâncias Chart.js
  let RAW = [];           // registros já normalizados
  let refreshTimer = null;

  // ---------- util ----------
  const $ = (id) => document.getElementById(id);
  const norm = (s) =>
    (s == null ? "" : String(s))
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .trim().toLowerCase();

  function css(varName) {
    return getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  }

  function gvizUrl() {
    const base = `https://docs.google.com/spreadsheets/d/${CFG.sheetId}/gviz/tq`;
    const params = `tqx=out:csv&sheet=${encodeURIComponent(CFG.sheetName)}&_=${nowStamp()}`;
    return `${base}?${params}`;
  }
  // cache-buster sem Date.now direto (funciona igual)
  function nowStamp() { return String(new Date().getTime()); }

  // ---------- CSV parser (RFC-4180 simplificado) ----------
  function parseCSV(text) {
    const rows = [];
    let row = [], field = "", inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += c;
      } else {
        if (c === '"') inQuotes = true;
        else if (c === ",") { row.push(field); field = ""; }
        else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
        else if (c === "\r") { /* ignora */ }
        else field += c;
      }
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  // ---------- mapeia colunas por nome (tolerante a acentos/caixa) ----------
  function buildColumnIndex(header) {
    const idx = {};
    const normalizedHeader = header.map(norm);
    for (const key in CFG.columns) {
      const want = norm(CFG.columns[key]);
      let pos = normalizedHeader.indexOf(want);
      if (pos === -1) pos = normalizedHeader.findIndex((h) => h && h.includes(want));
      idx[key] = pos;
    }
    return idx;
  }

  // ---------- transforma linhas em registros úteis ----------
  function toRecords(rows) {
    if (!rows.length) return [];
    const header = rows[0];
    const idx = buildColumnIndex(header);
    const get = (r, key) => (idx[key] >= 0 ? (r[idx[key]] || "").trim() : "");

    const out = [];
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || !r.length) continue;
      const statusRaw = norm(get(r, "statusTrp"));
      // considera apenas registros classificados como On Time / Late Time
      let status = "";
      if (statusRaw === "on time") status = "onTime";
      else if (statusRaw === "late time") status = "late";
      else continue;

      const nf = get(r, "nf");
      if (!nf) continue;

      const daysNum = parseInt(String(get(r, "days")).replace(/[^\d-]/g, ""), 10);
      out.push({
        nf,
        status,
        carrier: cleanCarrier(get(r, "carrier")),
        pos: get(r, "pos") || "—",
        region: cleanRegion(get(r, "region")),
        week: get(r, "week"),
        days: Number.isFinite(daysNum) ? daysNum : null,
        statusCarrier: get(r, "statusCarrier") || "—",
      });
    }
    return out;
  }

  function cleanCarrier(v) {
    if (!v) return "—";
    // remove sufixos de timestamp que aparecem em algumas linhas
    let c = v.split(" - ")[0].trim();
    if (/fitlog/i.test(c)) return "FITLOG";
    if (/jamef/i.test(c)) return "JAMEF";
    if (/mira/i.test(c)) return "Mira Transportes";
    return c;
  }
  function cleanRegion(v) {
    const valid = ["Norte", "Nordeste", "Centro-Oeste", "Sudeste", "Sul"];
    const n = norm(v);
    const hit = valid.find((x) => norm(x) === n);
    return hit || "Outros";
  }

  // ---------- filtros ----------
  function currentFilters() {
    return {
      carrier: $("filterCarrier").value,
      region: $("filterRegion").value,
      pos: $("filterPos").value,
      week: $("filterWeek").value,
    };
  }
  function applyFilters(records) {
    const f = currentFilters();
    return records.filter((r) =>
      (!f.carrier || r.carrier === f.carrier) &&
      (!f.region || r.region === f.region) &&
      (!f.pos || r.pos === f.pos) &&
      (!f.week || r.week === f.week)
    );
  }

  function fillSelect(sel, values, keepFirst) {
    const cur = sel.value;
    while (sel.options.length > (keepFirst ? 1 : 0)) sel.remove(sel.options.length - 1);
    values.forEach((v) => {
      const o = document.createElement("option");
      o.value = v; o.textContent = v; sel.appendChild(o);
    });
    if (values.includes(cur)) sel.value = cur;
  }

  function populateFilters(records) {
    const uniq = (arr) => [...new Set(arr.filter(Boolean))];
    fillSelect($("filterCarrier"), uniq(records.map((r) => r.carrier)).sort(), true);
    fillSelect($("filterRegion"),
      ["Norte", "Nordeste", "Centro-Oeste", "Sudeste", "Sul", "Outros"]
        .filter((r) => records.some((x) => x.region === r)), true);
    fillSelect($("filterPos"), uniq(records.map((r) => r.pos)).sort(), true);
    fillSelect($("filterWeek"),
      uniq(records.map((r) => r.week)).sort((a, b) => (+a || 0) - (+b || 0)), true);
  }

  // ---------- KPIs ----------
  function renderKPIs(recs) {
    const total = recs.length;
    const onTime = recs.filter((r) => r.status === "onTime").length;
    const late = recs.filter((r) => r.status === "late").length;
    const pct = (n) => (total ? Math.round((n / total) * 100) : 0);

    const lateDays = recs.filter((r) => r.status === "late" && r.days != null && r.days < 0)
      .map((r) => Math.abs(r.days));
    const avgDelay = lateDays.length
      ? (lateDays.reduce((a, b) => a + b, 0) / lateDays.length) : 0;

    $("kpiTotal").textContent = total.toLocaleString("pt-BR");
    $("kpiOnTime").textContent = pct(onTime) + "%";
    $("kpiOnTimeHint").textContent = `${onTime.toLocaleString("pt-BR")} pedidos`;
    $("kpiLate").textContent = pct(late) + "%";
    $("kpiLateHint").textContent = `${late.toLocaleString("pt-BR")} pedidos`;
    $("kpiAvgDelay").textContent = avgDelay ? avgDelay.toFixed(1) : "—";
  }

  // ---------- Chart.js helpers ----------
  function baseOptions(extra) {
    const ink = css("--text-secondary");
    const gridC = css("--grid");
    return Object.assign({
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: {
          display: true,
          labels: { color: ink, boxWidth: 12, boxHeight: 12, usePointStyle: true, padding: 14,
            font: { size: 12 } },
        },
        tooltip: {
          backgroundColor: css("--surface-1"),
          titleColor: css("--text-primary"),
          bodyColor: css("--text-primary"),
          borderColor: css("--border"), borderWidth: 1, padding: 10,
          cornerRadius: 8, usePointStyle: true,
        },
      },
      scales: {
        x: { ticks: { color: ink, font: { size: 11 } }, grid: { color: gridC, drawTicks: false } },
        y: { beginAtZero: true, ticks: { color: ink, font: { size: 11 } },
             grid: { color: gridC, drawTicks: false } },
      },
    }, extra || {});
  }

  // Cria o gráfico na primeira vez; nas seguintes atualiza NO LUGAR
  // (recriar sobre o mesmo <canvas> causa distorção de tamanho).
  function upsertChart(key, canvasId, type, data, options) {
    const ch = charts[key];
    if (!ch) {
      charts[key] = new Chart($(canvasId), { type, data, options });
      return;
    }
    ch.config.type = type;
    ch.data.labels = data.labels;
    data.datasets.forEach((ds, i) => {
      if (ch.data.datasets[i]) Object.assign(ch.data.datasets[i], ds);
      else ch.data.datasets[i] = ds;
    });
    ch.data.datasets.length = data.datasets.length;
    ch.options = options;
    ch.update();
  }

  function renderCharts(recs) {
    const good = css("--good"), bad = css("--bad"), surface = css("--surface-1");

    // --- Status geral (doughnut) ---
    const onTime = recs.filter((r) => r.status === "onTime").length;
    const late = recs.filter((r) => r.status === "late").length;
    upsertChart("status", "chartStatus", "doughnut",
      { labels: ["No prazo", "Em atraso"],
        datasets: [{ data: [onTime, late], backgroundColor: [good, bad], borderColor: surface, borderWidth: 2 }] },
      baseOptions({
        cutout: "62%", scales: {},
        plugins: {
          legend: { position: "bottom", labels: { color: css("--text-secondary"), usePointStyle: true, padding: 14 } },
          tooltip: baseOptions().plugins.tooltip,
        },
      }));

    // --- Por semana (barras empilhadas: no prazo + atraso) ---
    const weeks = [...new Set(recs.map((r) => r.week).filter(Boolean))]
      .sort((a, b) => (+a || 0) - (+b || 0));
    const onByWeek = weeks.map((w) => recs.filter((r) => r.week === w && r.status === "onTime").length);
    const lateByWeek = weeks.map((w) => recs.filter((r) => r.week === w && r.status === "late").length);
    upsertChart("week", "chartWeek", "bar",
      { labels: weeks.map((w) => "S" + w),
        datasets: [
          { label: "No prazo", data: onByWeek, backgroundColor: good, borderRadius: 4,
            borderColor: surface, borderWidth: { top: 2 }, stack: "s" },
          { label: "Em atraso", data: lateByWeek, backgroundColor: bad, borderRadius: 4,
            borderColor: surface, borderWidth: { top: 2 }, stack: "s" },
        ] },
      baseOptions({
        scales: {
          x: { stacked: true, ticks: { color: css("--text-secondary"), font: { size: 11 } }, grid: { display: false } },
          y: { stacked: true, beginAtZero: true, ticks: { color: css("--text-secondary"), font: { size: 11 } },
               grid: { color: css("--grid"), drawTicks: false } },
        },
      }));

    // --- Por transportadora (barras horizontais empilhadas) ---
    const carriers = [...new Set(recs.map((r) => r.carrier))]
      .map((c) => ({ c, total: recs.filter((r) => r.carrier === c).length }))
      .sort((a, b) => b.total - a.total).slice(0, 8).map((x) => x.c);
    const onByCar = carriers.map((c) => recs.filter((r) => r.carrier === c && r.status === "onTime").length);
    const lateByCar = carriers.map((c) => recs.filter((r) => r.carrier === c && r.status === "late").length);
    upsertChart("carrier", "chartCarrier", "bar",
      { labels: carriers,
        datasets: [
          { label: "No prazo", data: onByCar, backgroundColor: good, borderRadius: 4, stack: "s" },
          { label: "Em atraso", data: lateByCar, backgroundColor: bad, borderRadius: 4, stack: "s" },
        ] },
      baseOptions({
        indexAxis: "y",
        scales: {
          x: { stacked: true, beginAtZero: true, ticks: { color: css("--text-secondary"), font: { size: 11 } },
               grid: { color: css("--grid"), drawTicks: false } },
          y: { stacked: true, ticks: { color: css("--text-secondary"), font: { size: 11 } }, grid: { display: false } },
        },
      }));

    // --- Por região (barra simples, série única) ---
    const regionsOrder = ["Norte", "Nordeste", "Centro-Oeste", "Sudeste", "Sul", "Outros"];
    const regions = regionsOrder.filter((r) => recs.some((x) => x.region === r));
    const regionCounts = regions.map((r) => recs.filter((x) => x.region === r).length);
    upsertChart("region", "chartRegion", "bar",
      { labels: regions,
        datasets: [{ label: "Pedidos", data: regionCounts, backgroundColor: css("--s1"), borderRadius: 4 }] },
      baseOptions({ plugins: { legend: { display: false }, tooltip: baseOptions().plugins.tooltip } }));

    // --- Por marketplace (barra simples, série única) ---
    const posAgg = [...new Set(recs.map((r) => r.pos))]
      .map((p) => ({ p, n: recs.filter((r) => r.pos === p).length }))
      .sort((a, b) => b.n - a.n).slice(0, 8);
    upsertChart("pos", "chartPos", "bar",
      { labels: posAgg.map((x) => x.p),
        datasets: [{ label: "Pedidos", data: posAgg.map((x) => x.n), backgroundColor: css("--s2"), borderRadius: 4 }] },
      baseOptions({
        indexAxis: "y",
        plugins: { legend: { display: false }, tooltip: baseOptions().plugins.tooltip },
        scales: {
          x: { beginAtZero: true, ticks: { color: css("--text-secondary"), font: { size: 11 } },
               grid: { color: css("--grid"), drawTicks: false } },
          y: { ticks: { color: css("--text-secondary"), font: { size: 11 } }, grid: { display: false } },
        },
      }));
  }

  // ---------- Tabela de maiores atrasos ----------
  function renderTable(recs) {
    const tbody = $("lateTable").querySelector("tbody");
    tbody.innerHTML = "";
    const worst = recs
      .filter((r) => r.status === "late" && r.days != null)
      .sort((a, b) => a.days - b.days) // mais negativo primeiro
      .slice(0, 12);
    if (!worst.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--text-muted)">Nenhum pedido atrasado nos filtros atuais 🎉</td></tr>`;
      return;
    }
    for (const r of worst) {
      const tr = document.createElement("tr");
      tr.innerHTML =
        `<td>${esc(r.nf)}</td>` +
        `<td>${esc(r.carrier)}</td>` +
        `<td>${esc(r.pos)}</td>` +
        `<td>${esc(r.region)}</td>` +
        `<td class="num"><span class="badge badge--late">${Math.abs(r.days)}</span></td>` +
        `<td>${esc(r.statusCarrier)}</td>`;
      tbody.appendChild(tr);
    }
  }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  // ---------- render completo ----------
  function renderAll() {
    const recs = applyFilters(RAW);
    renderKPIs(recs);
    renderTable(recs);
    // Gráficos são renderizados à parte: uma falha aqui NÃO deve
    // ser confundida com falha de carregamento dos dados.
    if (typeof Chart === "undefined") {
      showBanner("info",
        "Os indicadores e a tabela foram carregados, mas a biblioteca de gráficos " +
        "(<code>assets/vendor/chart.umd.min.js</code>) não foi encontrada, então os gráficos não aparecem.");
    } else {
      try {
        renderCharts(recs);
      } catch (e) {
        showBanner("info",
          "Os dados foram carregados, mas houve um problema ao desenhar os gráficos. " +
          "<small>" + esc(String(e && e.message)) + "</small>");
      }
    }
    $("footerInfo").textContent =
      `${recs.length.toLocaleString("pt-BR")} de ${RAW.length.toLocaleString("pt-BR")} registros exibidos · dados do Google Sheets.`;
  }

  // ---------- carregar dados ----------
  async function loadData() {
    setLoading(true);
    hideBanner();
    try {
      const res = await fetch(gvizUrl(), { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (/<html/i.test(text)) throw new Error("ACCESS");
      const rows = parseCSV(text);
      RAW = toRecords(rows);
      if (!RAW.length) throw new Error("EMPTY");
      populateFilters(RAW);
      renderAll();
      setStatus(true);
    } catch (err) {
      handleError(err);
    } finally {
      setLoading(false);
    }
  }

  function handleError(err) {
    setStatus(false);
    const msg = String(err && err.message);
    if (msg === "EMPTY") {
      showBanner("info",
        `A planilha foi lida, mas nenhum registro classificado como <code>On Time</code>/<code>Late Time</code> foi encontrado na aba <code>${CFG.sheetName}</code>. Verifique o nome da aba e das colunas em <code>assets/js/config.js</code>.`);
    } else {
      showBanner("error",
        `<strong>Não foi possível carregar os dados da planilha.</strong><br>` +
        `Para o dashboard ler automaticamente, a planilha precisa estar acessível: no Google Sheets, ` +
        `abra <em>Compartilhar → Acesso geral</em> e escolha <strong>“Qualquer pessoa com o link — Leitor”</strong> ` +
        `(ou <em>Arquivo → Compartilhar → Publicar na Web</em>).<br>` +
        `<small>Detalhe técnico: ${esc(msg)}. Fonte: aba <code>${CFG.sheetName}</code> da planilha configurada.</small>`);
    }
  }

  // ---------- UI helpers ----------
  function setLoading(on) {
    const b = $("refreshBtn");
    b.classList.toggle("is-loading", on);
    b.disabled = on;
    if (on) setStatusText("Carregando…", "");
  }
  function setStatus(ok) {
    const t = new Date();
    const hh = String(t.getHours()).padStart(2, "0");
    const mm = String(t.getMinutes()).padStart(2, "0");
    setStatusText(ok ? `Atualizado ${hh}:${mm}` : "Falha ao atualizar", ok ? "ok" : "err");
  }
  function setStatusText(text, kind) {
    const el = $("updateStatus");
    el.textContent = text;
    el.className = "status-pill" + (kind ? " status-pill--" + kind : "");
  }
  function showBanner(kind, html) {
    const el = $("banner");
    el.className = "banner banner--" + kind;
    el.innerHTML = html; el.hidden = false;
  }
  function hideBanner() { $("banner").hidden = true; }

  // ---------- tema ----------
  function initTheme() {
    const saved = localStorage.getItem("dash-theme");
    const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = saved || (prefersDark ? "dark" : "light");
    document.documentElement.setAttribute("data-theme", theme);
  }
  function toggleTheme() {
    const cur = document.documentElement.getAttribute("data-theme");
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("dash-theme", next);
    if (RAW.length) renderAll(); // recolore os gráficos
  }

  // ---------- auto-refresh ----------
  function setupAutoRefresh() {
    if (refreshTimer) clearInterval(refreshTimer);
    const min = Number(CFG.autoRefreshMinutes) || 0;
    if (min > 0) refreshTimer = setInterval(loadData, min * 60 * 1000);
  }

  // ---------- eventos ----------
  function bind() {
    $("refreshBtn").addEventListener("click", loadData);
    $("themeBtn").addEventListener("click", toggleTheme);
    $("clearFilters").addEventListener("click", () => {
      ["filterCarrier", "filterRegion", "filterPos", "filterWeek"].forEach((id) => ($(id).value = ""));
      renderAll();
    });
    ["filterCarrier", "filterRegion", "filterPos", "filterWeek"].forEach((id) =>
      $(id).addEventListener("change", renderAll));
  }

  // ---------- init ----------
  initTheme();
  bind();
  setupAutoRefresh();
  loadData();
})();
