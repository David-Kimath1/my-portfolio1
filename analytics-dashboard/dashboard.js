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
        renderMetric("CV clicks", formatNumber(summary.cvClicks), `${formatNumber(summary.cvUniqueVisitors)} ${Number(summary.cvUniqueVisitors) === 1 ? "visitor" : "visitors"} clicked`),
        renderMetric("Contact submissions", formatNumber(summary.contactSubmissions), `${formatNumber(summary.contactUniqueVisitors)} ${Number(summary.contactUniqueVisitors) === 1 ? "visitor" : "visitors"} submitted`),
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

    const padding = { top: 18, right: 18, bottom: 34, left: 42 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;
    const maxValue = Math.max(1, ...values.flatMap((item) => [item.sessions, item.pageViews]));
    canvasContext.font = "10px system-ui, sans-serif";
    canvasContext.textBaseline = "middle";

    for (let step = 0; step <= 4; step++) {
        const y = padding.top + chartHeight * step / 4;
        const value = Math.round(maxValue * (4 - step) / 4);
        canvasContext.strokeStyle = "rgba(72, 179, 231, 0.11)";
        canvasContext.beginPath();
        canvasContext.moveTo(padding.left, y);
        canvasContext.lineTo(width - padding.right, y);
        canvasContext.stroke();
        canvasContext.fillStyle = "#8192a8";
        canvasContext.textAlign = "right";
        canvasContext.fillText(String(value), padding.left - 7, y);
    }

    values.forEach((item, index) => {
        const showLabel = values.length <= 10 || index === 0 || index === values.length - 1
            || index % Math.ceil(values.length / 7) === 0;
        if (!showLabel) return;
        const x = values.length === 1
            ? padding.left + chartWidth / 2
            : padding.left + index * chartWidth / (values.length - 1);
        canvasContext.strokeStyle = "rgba(72, 179, 231, 0.07)";
        canvasContext.beginPath();
        canvasContext.moveTo(x, padding.top);
        canvasContext.lineTo(x, padding.top + chartHeight);
        canvasContext.stroke();
        canvasContext.fillStyle = "#8192a8";
        canvasContext.textAlign = "center";
        canvasContext.fillText(item.date.slice(5).replace("-", "/"), x, height - 12);
    });

    const baseline = padding.top + chartHeight;
    canvasContext.strokeStyle = "rgba(44, 197, 235, 0.48)";
    canvasContext.lineWidth = 1;
    canvasContext.beginPath();
    canvasContext.moveTo(padding.left, padding.top);
    canvasContext.lineTo(padding.left, baseline);
    canvasContext.lineTo(width - padding.right, baseline);
    canvasContext.stroke();

    canvasContext.fillStyle = "#51dcf4";
    canvasContext.beginPath();
    canvasContext.moveTo(padding.left - 4, padding.top + 7);
    canvasContext.lineTo(padding.left, padding.top);
    canvasContext.lineTo(padding.left + 4, padding.top + 7);
    canvasContext.closePath();
    canvasContext.fill();
    canvasContext.beginPath();
    canvasContext.moveTo(width - padding.right - 7, baseline - 4);
    canvasContext.lineTo(width - padding.right, baseline);
    canvasContext.lineTo(width - padding.right - 7, baseline + 4);
    canvasContext.closePath();
    canvasContext.fill();

    const pointsFor = (property) => values.map((item, index) => ({
        x: values.length === 1
            ? padding.left + chartWidth / 2
            : padding.left + index * chartWidth / (values.length - 1),
        y: baseline - (Number(item[property]) || 0) / maxValue * chartHeight,
        value: Number(item[property]) || 0
    }));

    const traceSmoothLine = (points) => {
        canvasContext.beginPath();
        canvasContext.moveTo(points[0].x, points[0].y);
        for (let index = 1; index < points.length; index++) {
            const previous = points[index - 1];
            const current = points[index];
            const midpoint = (previous.x + current.x) / 2;
            canvasContext.bezierCurveTo(midpoint, previous.y, midpoint, current.y, current.x, current.y);
        }
    };

    const pageViewPoints = pointsFor("pageViews");
    const sessionPoints = pointsFor("sessions");
    const areaGradient = canvasContext.createLinearGradient(0, padding.top, 0, baseline);
    areaGradient.addColorStop(0, "rgba(48, 219, 239, 0.2)");
    areaGradient.addColorStop(1, "rgba(48, 219, 239, 0)");
    traceSmoothLine(sessionPoints);
    canvasContext.lineTo(sessionPoints[sessionPoints.length - 1].x, baseline);
    canvasContext.lineTo(sessionPoints[0].x, baseline);
    canvasContext.closePath();
    canvasContext.fillStyle = areaGradient;
    canvasContext.fill();

    const drawSeries = (points, colors, glow, lineWidth, blur) => {
        const gradient = canvasContext.createLinearGradient(padding.left, 0, width - padding.right, 0);
        gradient.addColorStop(0, colors[0]);
        gradient.addColorStop(0.52, colors[1]);
        gradient.addColorStop(1, colors[2]);
        traceSmoothLine(points);
        canvasContext.strokeStyle = gradient;
        canvasContext.lineWidth = lineWidth;
        canvasContext.lineCap = "round";
        canvasContext.lineJoin = "round";
        canvasContext.shadowColor = glow;
        canvasContext.shadowBlur = blur;
        canvasContext.stroke();
        canvasContext.shadowBlur = 0;
    };

    drawSeries(pageViewPoints, ["#2378e7", "#31b9f1", "#367adf"], "rgba(36, 143, 255, 0.58)", 2, 8);
    drawSeries(sessionPoints, ["#33b8ff", "#45f0e2", "#2ed8f4"], "rgba(37, 222, 245, 0.84)", 2.8, 15);

    const peakIndex = sessionPoints.reduce((highest, point, index, list) =>
        point.value > list[highest].value ? index : highest, 0);
    const markerIndexes = new Set([
        Math.round((sessionPoints.length - 1) / 3),
        peakIndex,
        Math.round((sessionPoints.length - 1) * 2 / 3)
    ]);
    markerIndexes.forEach((index) => {
        const point = sessionPoints[index];
        const glow = canvasContext.createRadialGradient(point.x, point.y, 1, point.x, point.y, 11);
        glow.addColorStop(0, "rgba(104, 255, 245, 0.65)");
        glow.addColorStop(1, "rgba(104, 255, 245, 0)");
        canvasContext.fillStyle = glow;
        canvasContext.beginPath();
        canvasContext.arc(point.x, point.y, 11, 0, Math.PI * 2);
        canvasContext.fill();
        canvasContext.fillStyle = "#eaffff";
        canvasContext.beginPath();
        canvasContext.arc(point.x, point.y, 3.2, 0, Math.PI * 2);
        canvasContext.fill();
        canvasContext.strokeStyle = "#40e9f4";
        canvasContext.lineWidth = 1.4;
        canvasContext.stroke();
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
