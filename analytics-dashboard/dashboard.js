const connectForm = document.getElementById("connectForm");
const connectPanel = document.getElementById("connectPanel");
const connectButton = document.getElementById("connectButton");
const connectStatus = document.getElementById("connectStatus");
const dashboard = document.getElementById("dashboard");
const dashboardStatus = document.getElementById("dashboardStatus");
const dateRangeSelect = document.getElementById("dateRange");
const signOutButton = document.getElementById("signOutButton");

let credentials = null;
let currentSiteUrl = "";
let currentReport = null;

function localDateString(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function getDateRange(days) {
    const to = new Date();
    const from = new Date(to);
    from.setDate(from.getDate() - days + 1);
    return { from: localDateString(from), to: localDateString(to) };
}

function encodeCredentials(username, password) {
    const bytes = new TextEncoder().encode(`${username}:${password}`);
    let binary = "";
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return `Basic ${btoa(binary)}`;
}

function setStatus(element, message, state = "") {
    element.textContent = message;
    if (state) element.setAttribute("data-state", state);
    else element.removeAttribute("data-state");
}

async function fetchReport(range) {
    const response = await fetch("./api/analytics", {
        method: "POST",
        headers: {
            "Authorization": encodeCredentials(credentials.username, credentials.password),
            "Content-Type": "application/json",
            "Accept": "application/json"
        },
        body: JSON.stringify(range),
        cache: "no-store"
    });

    let result;
    try {
        result = await response.json();
    } catch {
        throw new Error("The analytics service returned an unreadable response.");
    }

    if (response.status === 401) throw new Error("Those dashboard credentials were not accepted.");
    if (!response.ok) throw new Error(result.message || "Analytics could not be loaded.");
    return result;
}

async function connectToDashboard() {
    setStatus(connectStatus, "Checking access…");
    connectButton.disabled = true;

    try {
        const range = getDateRange(Number(dateRangeSelect.value));
        currentReport = await fetchReport(range);
        connectPanel.hidden = true;
        dashboard.hidden = false;
        signOutButton.hidden = false;
        document.getElementById("siteLabel").textContent = currentSiteUrl;
        renderReport(currentReport);
        setStatus(dashboardStatus, `Updated for ${currentReport.from} to ${currentReport.to}.`);
    } catch (error) {
        credentials = null;
        setStatus(connectStatus, error.message, "error");
    } finally {
        connectButton.disabled = false;
    }
}

function renderMetric(label, value, note) {
    const card = document.createElement("article");
    card.className = "metric-card";
    const title = document.createElement("p");
    title.className = "metric-label";
    title.textContent = label;
    const number = document.createElement("p");
    number.className = "metric-value";
    number.textContent = value;
    const detail = document.createElement("p");
    detail.className = "metric-note";
    detail.textContent = note;
    card.append(title, number, detail);
    return card;
}

function renderMetrics(summary) {
    const grid = document.getElementById("metricsGrid");
    grid.replaceChildren(
        renderMetric("Sessions", formatNumber(summary.sessions), "Visits after 30 minutes of inactivity"),
        renderMetric("Unique visitors", formatNumber(summary.uniqueVisitors), "Approximate browser-based count"),
        renderMetric("Page views", formatNumber(summary.pageViews), "Portfolio page loads"),
        renderMetric("CV clicks", formatNumber(summary.cvClicks), `${formatNumber(summary.cvUniqueVisitors)} visitors clicked`),
        renderMetric("Contact submissions", formatNumber(summary.contactSubmissions), `${formatNumber(summary.contactUniqueVisitors)} visitors submitted`),
        renderMetric("Avg. time engaged", formatDuration(summary.averageTimeSpentSeconds), "For visits with a time event")
    );
}

function renderBreakdown(containerId, values, emptyText = "No activity for this range.") {
    const container = document.getElementById(containerId);
    container.replaceChildren();
    const entries = Array.isArray(values) ? values.filter((item) => item.count > 0) : [];
    if (!entries.length) {
        const empty = document.createElement("p");
        empty.className = "empty-breakdown";
        empty.textContent = emptyText;
        container.append(empty);
        return;
    }

    const maximum = Math.max(...entries.map((item) => item.count));
    entries.slice(0, 6).forEach((item) => {
        const row = document.createElement("div");
        row.className = "breakdown-item";
        const top = document.createElement("div");
        top.className = "breakdown-top";
        const label = document.createElement("span");
        label.className = "breakdown-label";
        label.textContent = item.label || "Unknown";
        const count = document.createElement("span");
        count.className = "breakdown-count";
        count.textContent = formatNumber(item.count);
        const track = document.createElement("div");
        track.className = "bar-track";
        const fill = document.createElement("div");
        fill.className = "bar-fill";
        fill.style.width = `${Math.max(4, item.count / maximum * 100)}%`;
        track.append(fill);
        top.append(label, count);
        row.append(top, track);
        container.append(row);
    });
}

function renderReport(report) {
    renderMetrics(report.summary);
    renderTrend(report.dailyVisits);
    renderBreakdown("referrerBreakdown", report.referrers, "No referral sources recorded yet.");
    renderBreakdown("deviceBreakdown", report.devices);
    renderBreakdown("browserBreakdown", report.browsers);
    renderBreakdown("pageBreakdown", report.topPages);
    renderBreakdown("cvBreakdown", report.cvLinks, "CV clicks will appear after the tracking update is live.");
    renderBreakdown("contactBreakdown", [
        { label: "Successful submissions", count: report.summary.contactSubmissions },
        { label: "Visitors who submitted", count: report.summary.contactUniqueVisitors }
    ], "Contact conversions will appear after the tracking update is live.");
    renderBreakdown("outboundBreakdown", report.outboundLinks);
    renderBreakdown("sectionBreakdown", report.sections);
    document.getElementById("reportPeriod").textContent = `Report period: ${report.from} to ${report.to}`;
}

function renderTrend(dailyVisits) {
    const canvas = document.getElementById("trendChart");
    const empty = document.getElementById("chartEmpty");
    const values = Array.isArray(dailyVisits) ? dailyVisits : [];
    const canvasContext = canvas.getContext("2d");
    if (!canvasContext) return;

    const width = Math.max(300, canvas.clientWidth);
    const height = Math.max(180, canvas.clientHeight);
    const ratio = window.devicePixelRatio || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    canvasContext.setTransform(ratio, 0, 0, ratio, 0, 0);
    canvasContext.clearRect(0, 0, width, height);

    if (!values.length) {
        empty.hidden = false;
        return;
    }
    empty.hidden = true;

    const padding = { top: 12, right: 12, bottom: 30, left: 36 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;
    const maxValue = Math.max(1, ...values.flatMap((item) => [item.sessions, item.pageViews]));
    canvasContext.font = "10px system-ui, sans-serif";
    canvasContext.textBaseline = "middle";

    for (let step = 0; step <= 3; step++) {
        const y = padding.top + chartHeight * step / 3;
        const value = Math.round(maxValue * (3 - step) / 3);
        canvasContext.strokeStyle = "rgba(148, 163, 184, 0.15)";
        canvasContext.beginPath();
        canvasContext.moveTo(padding.left, y);
        canvasContext.lineTo(width - padding.right, y);
        canvasContext.stroke();
        canvasContext.fillStyle = "#8192a8";
        canvasContext.textAlign = "right";
        canvasContext.fillText(String(value), padding.left - 7, y);
    }

    const slot = chartWidth / values.length;
    const barWidth = Math.max(2, Math.min(12, slot * 0.28));
    values.forEach((item, index) => {
        const center = padding.left + slot * (index + 0.5);
        const sessionHeight = item.sessions / maxValue * chartHeight;
        const viewHeight = item.pageViews / maxValue * chartHeight;
        canvasContext.fillStyle = "#54dfc2";
        canvasContext.fillRect(center - barWidth - 1, padding.top + chartHeight - sessionHeight, barWidth, sessionHeight);
        canvasContext.fillStyle = "#67b7ff";
        canvasContext.fillRect(center + 1, padding.top + chartHeight - viewHeight, barWidth, viewHeight);

        const showLabel = values.length <= 10 || index === 0 || index === values.length - 1 || index % Math.ceil(values.length / 7) === 0;
        if (showLabel) {
            canvasContext.fillStyle = "#8192a8";
            canvasContext.textAlign = "center";
            canvasContext.fillText(item.date.slice(5), center, height - 12);
        }
    });
}

function formatNumber(value) {
    return new Intl.NumberFormat().format(Number(value) || 0);
}

function formatDuration(seconds) {
    const total = Math.max(0, Number(seconds) || 0);
    if (total < 60) return `${total}s`;
    return `${Math.floor(total / 60)}m ${total % 60}s`;
}

function csvCell(value) {
    return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function downloadCsv() {
    if (!currentReport) return;
    const rows = [
        ["Portfolio analytics report", currentSiteUrl],
        ["From", currentReport.from],
        ["To", currentReport.to],
        [],
        ["Metric", "Value"],
        ["Sessions", currentReport.summary.sessions],
        ["Unique visitors", currentReport.summary.uniqueVisitors],
        ["Page views", currentReport.summary.pageViews],
        ["CV clicks", currentReport.summary.cvClicks],
        ["Unique CV visitors", currentReport.summary.cvUniqueVisitors],
        ["Contact submissions", currentReport.summary.contactSubmissions],
        ["Unique contact visitors", currentReport.summary.contactUniqueVisitors],
        ["Average time engaged (seconds)", currentReport.summary.averageTimeSpentSeconds],
        [],
        ["Date", "Sessions", "Page views", "CV clicks", "Contact submissions"],
        ...currentReport.dailyVisits.map((day) => [day.date, day.sessions, day.pageViews, day.cvClicks, day.contactSubmissions])
    ];

    for (const [label, items] of [
        ["Traffic source", currentReport.referrers],
        ["Device", currentReport.devices],
        ["Browser", currentReport.browsers],
        ["Page", currentReport.topPages],
        ["CV link", currentReport.cvLinks],
        ["External link", currentReport.outboundLinks],
        ["Section", currentReport.sections]
    ]) {
        rows.push([], [label, "Count"], ...items.map((item) => [item.label, item.count]));
    }

    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `portfolio-analytics-${currentReport.from}-to-${currentReport.to}.csv`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

connectForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const formData = new FormData(connectForm);
    let siteUrl;
    try {
        siteUrl = new URL(String(formData.get("portfolioUrl")).trim());
    } catch {
        setStatus(connectStatus, "Enter a valid website URL.", "error");
        return;
    }
    if (siteUrl.protocol !== "https:") {
        setStatus(connectStatus, "Use your live HTTPS portfolio URL.", "error");
        return;
    }

    currentSiteUrl = siteUrl.origin;
    credentials = {
        username: String(formData.get("username")),
        password: String(formData.get("password"))
    };
    connectToDashboard();
});

dateRangeSelect.addEventListener("change", async () => {
    if (!credentials) return;
    dashboardStatus.setAttribute("aria-busy", "true");
    setStatus(dashboardStatus, "Updating report…");
    try {
        currentReport = await fetchReport(getDateRange(Number(dateRangeSelect.value)));
        renderReport(currentReport);
        setStatus(dashboardStatus, `Updated for ${currentReport.from} to ${currentReport.to}.`);
    } catch (error) {
        setStatus(dashboardStatus, error.message, "error");
    } finally {
        dashboardStatus.removeAttribute("aria-busy");
    }
});

document.getElementById("exportCsvButton").addEventListener("click", downloadCsv);
document.getElementById("exportPdfButton").addEventListener("click", () => window.print());
signOutButton.addEventListener("click", () => {
    credentials = null;
    currentReport = null;
    currentSiteUrl = "";
    dashboard.hidden = true;
    connectPanel.hidden = false;
    signOutButton.hidden = true;
    connectForm.reset();
    setStatus(connectStatus, "");
});

window.addEventListener("resize", () => {
    if (currentReport) renderTrend(currentReport.dailyVisits);
});
