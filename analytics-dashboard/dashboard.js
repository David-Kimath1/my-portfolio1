const loadingPanel = document.getElementById("loadingPanel");
const loadingAnimation = document.getElementById("loadingAnimation");
const loadingTitle = document.getElementById("loadingTitle");
const loadingMessage = document.getElementById("loadingMessage");
const retryButton = document.getElementById("retryButton");
const dashboard = document.getElementById("dashboard");
const dashboardStatus = document.getElementById("dashboardStatus");
const dateRangeSelect = document.getElementById("dateRange");
const refreshButton = document.getElementById("refreshButton");
const liveToolbar = document.querySelector(".live-toolbar");
const clearDataDialog = document.getElementById("clearDataDialog");
const clearDataForm = document.getElementById("clearDataForm");
const clearDataPassword = document.getElementById("clearDataPassword");
const clearDataStatus = document.getElementById("clearDataStatus");
const submitClearDataButton = document.getElementById("submitClearDataButton");

const PORTFOLIO_URL = "https://my-portfolio1-weld.vercel.app";
const LIVE_REFRESH_INTERVAL = 15_000;
let currentReport = null;
let dashboardActive = false;
let liveRefreshTimer = 0;
let reportRefreshInProgress = false;
let reportRefreshQueued = false;
let lastReportUpdatedAt = null;
let initialLoadInProgress = false;
let clearDataInProgress = false;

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

function setStatus(element, message, state = "") {
    element.textContent = message;
    if (state) element.setAttribute("data-state", state);
    else element.removeAttribute("data-state");
}

async function fetchReport(range) {
    const response = await fetch("./api/analytics", {
        method: "POST",
        headers: {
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

    if (!response.ok) throw new Error(result.message || "Analytics could not be loaded.");
    return result;
}

function showLoadingError(error) {
    dashboardActive = false;
    stopLiveRefresh();
    loadingPanel.hidden = false;
    loadingPanel.setAttribute("data-state", "error");
    loadingPanel.setAttribute("aria-busy", "false");
    loadingAnimation.hidden = true;
    loadingTitle.textContent = "Analytics could not be loaded";
    loadingMessage.textContent = error.message || "The analytics service is temporarily unavailable.";
    retryButton.hidden = false;
}

async function loadDashboard() {
    if (initialLoadInProgress) return;
    initialLoadInProgress = true;
    dashboardActive = false;
    stopLiveRefresh();
    dashboard.hidden = true;
    loadingPanel.hidden = false;
    loadingPanel.removeAttribute("data-state");
    loadingPanel.setAttribute("aria-busy", "true");
    loadingAnimation.hidden = false;
    loadingTitle.textContent = "Loading the latest activity";
    loadingMessage.textContent = "Connecting to your analytics data.";
    retryButton.hidden = true;
    retryButton.disabled = true;

    try {
        currentReport = await fetchReport(getDateRange(Number(dateRangeSelect.value)));
        document.getElementById("siteLabel").textContent = new URL(PORTFOLIO_URL).hostname;
        renderReport(currentReport);
        lastReportUpdatedAt = new Date();
        updateDashboardTimestamp();
        loadingPanel.hidden = true;
        dashboard.hidden = false;
        dashboardActive = true;
        startLiveRefresh();
    } catch (error) {
        showLoadingError(error);
    } finally {
        initialLoadInProgress = false;
        retryButton.disabled = false;
    }
}

function formatUpdatedTime(date) {
    return new Intl.DateTimeFormat(undefined, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit"
    }).format(date);
}

function updateDashboardTimestamp() {
    if (!lastReportUpdatedAt) return;
    setStatus(
        dashboardStatus,
        `Updated at ${formatUpdatedTime(lastReportUpdatedAt)} - refreshes every ${LIVE_REFRESH_INTERVAL / 1000}s`
    );
}

function stopLiveRefresh() {
    window.clearTimeout(liveRefreshTimer);
    liveRefreshTimer = 0;
}

function scheduleLiveRefresh() {
    stopLiveRefresh();
    if (!dashboardActive || document.hidden) return;
    liveRefreshTimer = window.setTimeout(() => {
        liveRefreshTimer = 0;
        void refreshDashboard({ quiet: true });
    }, LIVE_REFRESH_INTERVAL);
}

function startLiveRefresh() {
    stopLiveRefresh();
    scheduleLiveRefresh();
}

async function refreshDashboard({ quiet = false } = {}) {
    if (!dashboardActive) return;
    if (reportRefreshInProgress) {
        reportRefreshQueued = true;
        return;
    }

    reportRefreshInProgress = true;
    refreshButton.classList.add("is-refreshing");
    dashboardStatus.setAttribute("aria-busy", "true");
    liveToolbar.removeAttribute("data-state");
    if (!quiet) setStatus(dashboardStatus, "Refreshing analytics...");

    try {
        currentReport = await fetchReport(getDateRange(Number(dateRangeSelect.value)));
        renderReport(currentReport);
        lastReportUpdatedAt = new Date();
        updateDashboardTimestamp();
    } catch (error) {
        const lastUpdated = lastReportUpdatedAt
            ? ` Last successful update: ${formatUpdatedTime(lastReportUpdatedAt)}.`
            : "";
        setStatus(dashboardStatus, `Refresh failed; showing the previous data.${lastUpdated}`, "error");
        liveToolbar.setAttribute("data-state", "error");
    } finally {
        reportRefreshInProgress = false;
        refreshButton.classList.remove("is-refreshing");
        dashboardStatus.removeAttribute("aria-busy");
        if (dashboardActive) {
            if (reportRefreshQueued) {
                reportRefreshQueued = false;
                void refreshDashboard();
            } else {
                scheduleLiveRefresh();
            }
        }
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
        renderMetric("Avg. time used", formatDuration(summary.averageTimeSpentSeconds), "For visits with a time event")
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
    const theme = getComputedStyle(document.documentElement);
    const chartGrid = theme.getPropertyValue("--chart-grid").trim();
    const chartText = theme.getPropertyValue("--chart-text").trim();
    const accent = theme.getPropertyValue("--accent").trim();
    const mint = theme.getPropertyValue("--mint").trim();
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
        canvasContext.strokeStyle = chartGrid;
        canvasContext.beginPath();
        canvasContext.moveTo(padding.left, y);
        canvasContext.lineTo(width - padding.right, y);
        canvasContext.stroke();
        canvasContext.fillStyle = chartText;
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
        canvasContext.strokeStyle = chartGrid;
        canvasContext.beginPath();
        canvasContext.moveTo(x, padding.top);
        canvasContext.lineTo(x, padding.top + chartHeight);
        canvasContext.stroke();
        canvasContext.fillStyle = chartText;
        canvasContext.textAlign = "center";
        canvasContext.fillText(item.date.slice(5).replace("-", "/"), x, height - 12);
    });

    const baseline = padding.top + chartHeight;
    canvasContext.strokeStyle = accent;
    canvasContext.lineWidth = 1;
    canvasContext.beginPath();
    canvasContext.moveTo(padding.left, padding.top);
    canvasContext.lineTo(padding.left, baseline);
    canvasContext.lineTo(width - padding.right, baseline);
    canvasContext.stroke();

    canvasContext.fillStyle = accent;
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
    areaGradient.addColorStop(0, mint);
    areaGradient.addColorStop(1, "transparent");
    traceSmoothLine(sessionPoints);
    canvasContext.lineTo(sessionPoints[sessionPoints.length - 1].x, baseline);
    canvasContext.lineTo(sessionPoints[0].x, baseline);
    canvasContext.closePath();
    canvasContext.fillStyle = areaGradient;
    canvasContext.globalAlpha = 0.18;
    canvasContext.fill();
    canvasContext.globalAlpha = 1;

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

    drawSeries(pageViewPoints, [accent, accent, accent], accent, 2, 7);
    drawSeries(sessionPoints, [mint, mint, mint], mint, 2.8, 12);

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
        glow.addColorStop(0, mint);
        glow.addColorStop(1, "transparent");
        canvasContext.fillStyle = glow;
        canvasContext.beginPath();
        canvasContext.arc(point.x, point.y, 11, 0, Math.PI * 2);
        canvasContext.fill();
        canvasContext.fillStyle = theme.getPropertyValue("--panel").trim();
        canvasContext.beginPath();
        canvasContext.arc(point.x, point.y, 3.2, 0, Math.PI * 2);
        canvasContext.fill();
        canvasContext.strokeStyle = mint;
        canvasContext.lineWidth = 1.4;
        canvasContext.stroke();
    });

}

function formatNumber(value) {
    return new Intl.NumberFormat().format(Number(value) || 0);
}

function formatDuration(seconds) {
    const total = Math.floor(Math.max(0, Number(seconds) || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const remainder = total % 60;
    return [hours, minutes, remainder]
        .map((part) => String(part).padStart(2, "0"))
        .join(":");
}

function csvCell(value) {
    return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function downloadCsv() {
    if (!currentReport) return;
    const rows = [
        ["Portfolio analytics report", PORTFOLIO_URL],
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

function selectedClearCategories() {
    const categories = [];
    if (document.getElementById("clearAnalyticsCheckbox").checked) categories.push("analytics");
    if (document.getElementById("clearMessagesCheckbox").checked) categories.push("messages");
    return categories;
}

function updateClearDataButtonState() {
    submitClearDataButton.disabled =
        clearDataInProgress ||
        selectedClearCategories().length === 0 ||
        !document.getElementById("clearDataConfirm").checked ||
        clearDataPassword.value.length < 24;
}

function describeClearedData(cleared) {
    const details = [];
    if (cleared.analytics) {
        if (
            !Number.isSafeInteger(cleared.analytics.Analytics) ||
            !Number.isSafeInteger(cleared.analytics.Daily) ||
            cleared.analytics.Analytics < 0 ||
            cleared.analytics.Daily < 0
        ) {
            throw new Error("The clear service returned invalid analytics row counts.");
        }
        details.push(
            `${cleared.analytics.Analytics} analytics rows and ${cleared.analytics.Daily} daily rows`
        );
    }
    if (cleared.messages !== undefined) {
        if (!Number.isSafeInteger(cleared.messages) || cleared.messages < 0) {
            throw new Error("The clear service returned an invalid message row count.");
        }
        details.push(`${cleared.messages} saved messages`);
    }
    if (details.length === 0) throw new Error("The clear request returned no row counts.");
    return details.join("; ");
}

async function submitClearData(event) {
    event.preventDefault();
    const categories = selectedClearCategories();
    if (clearDataInProgress || categories.length === 0) return;

    let password = clearDataPassword.value;
    clearDataPassword.value = "";
    clearDataInProgress = true;
    clearDataStatus.hidden = false;
    clearDataStatus.removeAttribute("data-state");
    clearDataStatus.textContent = "Clearing the selected spreadsheet rows...";
    clearDataDialog.setAttribute("aria-busy", "true");
    updateClearDataButtonState();

    try {
        const response = await fetch("./api/clear-data", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Accept": "application/json"
            },
            body: JSON.stringify({ password, categories }),
            cache: "no-store"
        });
        let result;
        try {
            result = await response.json();
        } catch {
            throw new Error("The clear service returned an unreadable response.");
        }
        if (!response.ok) throw new Error(result.message || "The selected data could not be cleared.");
        if (result.success !== true || !result.cleared || typeof result.cleared !== "object") {
            throw new Error("The clear service did not confirm the requested deletion.");
        }

        const clearedSummary = describeClearedData(result.cleared);
        clearDataDialog.close();
        await refreshDashboard({ quiet: true });
        if (liveToolbar.dataset.state !== "error") {
            setStatus(dashboardStatus, `Cleared ${clearedSummary}.`);
        }
    } catch (error) {
        clearDataStatus.textContent = error.message || "The selected data could not be cleared.";
        clearDataStatus.setAttribute("data-state", "error");
    } finally {
        password = "";
        clearDataPassword.value = "";
        clearDataInProgress = false;
        clearDataDialog.removeAttribute("aria-busy");
        updateClearDataButtonState();
    }
}

dateRangeSelect.addEventListener("change", () => void refreshDashboard());
refreshButton.addEventListener("click", () => void refreshDashboard());
retryButton.addEventListener("click", () => void loadDashboard());
document.getElementById("openClearDataButton").addEventListener("click", () => {
    clearDataDialog.showModal();
    document.getElementById("clearAnalyticsCheckbox").focus();
});
document.getElementById("closeClearDataButton").addEventListener("click", () => {
    if (!clearDataInProgress) clearDataDialog.close();
});
document.getElementById("cancelClearDataButton").addEventListener("click", () => {
    if (!clearDataInProgress) clearDataDialog.close();
});
clearDataDialog.addEventListener("cancel", (event) => {
    if (clearDataInProgress) event.preventDefault();
});
clearDataDialog.addEventListener("close", () => {
    clearDataForm.reset();
    clearDataPassword.value = "";
    clearDataStatus.hidden = true;
    clearDataStatus.removeAttribute("data-state");
    clearDataStatus.textContent = "";
    updateClearDataButtonState();
});
clearDataForm.addEventListener("input", updateClearDataButtonState);
clearDataForm.addEventListener("change", updateClearDataButtonState);
clearDataForm.addEventListener("submit", (event) => void submitClearData(event));

document.getElementById("exportCsvButton").addEventListener("click", downloadCsv);
document.getElementById("exportPdfButton").addEventListener("click", () => window.print());

document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
        stopLiveRefresh();
    } else if (dashboardActive) {
        void refreshDashboard({ quiet: true });
    }
});

window.addEventListener("resize", () => {
    if (currentReport) renderTrend(currentReport.dailyVisits);
});

void loadDashboard();

if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("./sw.js")
        .catch((error) => console.error("Unable to register the analytics dashboard service worker:", error));
}
