const { callAppsScript, getAppsScriptUrl } = require("../lib/apps-script");
const { getAuthConfiguration, getSession, hasExpectedOrigin } = require("../lib/session");

function respond(res, statusCode, payload) {
    res.statusCode = statusCode;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(payload));
}

function parseDateRange(body) {
    if (body === undefined || body === null || body === "") return {};
    let data = body;
    if (typeof body === "string") {
        try {
            data = JSON.parse(body);
        } catch {
            return null;
        }
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;

    const { from, to } = data;
    if (from === undefined && to === undefined) return {};
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    if (typeof from !== "string" || typeof to !== "string" || !datePattern.test(from) || !datePattern.test(to) || from > to) {
        return null;
    }
    const validDate = (value) => {
        const date = new Date(`${value}T00:00:00Z`);
        return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    };
    if (!validDate(from) || !validDate(to)) return null;
    const rangeDays = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000 + 1;
    if (rangeDays > 366) return null;
    return { from, to };
}

module.exports = async function dashboardAnalyticsHandler(req, res) {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return respond(res, 405, { message: "Method not allowed." });
    }

    const config = getAuthConfiguration();
    if (
        !config ||
        !process.env.ANALYTICS_ADMIN_TOKEN ||
        process.env.ANALYTICS_ADMIN_TOKEN.length < 32 ||
        !getAppsScriptUrl()
    ) {
        console.error("Dashboard API is missing valid authentication or Apps Script configuration.");
        return respond(res, 500, { message: "Analytics access is not configured." });
    }
    if (!hasExpectedOrigin(req, config)) {
        return respond(res, 403, { message: "Requests must come from the dashboard." });
    }
    if (!getSession(req, config)) {
        return respond(res, 401, { message: "Authentication required." });
    }

    const dateRange = parseDateRange(req.body);
    if (!dateRange) return respond(res, 400, { message: "Invalid date range." });

    try {
        const analytics = await callAppsScript("getAnalytics", dateRange);
        if (!analytics || typeof analytics !== "object" || !analytics.summary) {
            console.error("Apps Script did not return dashboard analytics.");
            return respond(res, 502, { message: "Analytics could not be loaded." });
        }

        return respond(res, 200, analytics);
    } catch (error) {
        console.error("Dashboard analytics request failed:", error?.message || "Unknown error");
        return respond(res, 502, { message: "Analytics is temporarily unavailable." });
    }
};
