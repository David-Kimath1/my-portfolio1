const crypto = require("node:crypto");
const { callAppsScript, getAppsScriptUrl } = require("../lib/apps-script");
const getDashboardOrigin = require("../lib/dashboard-origin");

function respond(res, statusCode, payload) {
    res.statusCode = statusCode;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(payload));
}

function parseRequest(body) {
    if (typeof body === "string") {
        try {
            body = JSON.parse(body);
        } catch {
            return null;
        }
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;

    const { password, categories } = body;
    if (
        typeof password !== "string" ||
        password.length > 1024 ||
        !Array.isArray(categories) ||
        categories.length === 0 ||
        categories.some((category) => !["analytics", "messages"].includes(category)) ||
        new Set(categories).size !== categories.length
    ) {
        return null;
    }
    return { password, categories };
}

function matchesPassword(provided, expected) {
    const providedBuffer = Buffer.from(provided);
    const expectedBuffer = Buffer.from(expected);
    return providedBuffer.length === expectedBuffer.length &&
        crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

function isValidClearResult(cleared, categories) {
    if (!cleared || typeof cleared !== "object" || Array.isArray(cleared)) return false;
    const expectedKeys = new Set(categories);
    if (Object.keys(cleared).some((key) => !expectedKeys.has(key))) return false;

    if (expectedKeys.has("analytics")) {
        const analytics = cleared.analytics;
        if (
            !analytics ||
            !Number.isSafeInteger(analytics.Analytics) ||
            analytics.Analytics < 0 ||
            !Number.isSafeInteger(analytics.Daily) ||
            analytics.Daily < 0
        ) {
            return false;
        }
    }
    if (expectedKeys.has("messages") && (!Number.isSafeInteger(cleared.messages) || cleared.messages < 0)) {
        return false;
    }
    return Object.keys(cleared).length === expectedKeys.size;
}

module.exports = async function clearDataHandler(req, res) {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return respond(res, 405, { message: "Method not allowed." });
    }

    const dashboardOrigin = getDashboardOrigin();
    if (!dashboardOrigin || req.headers?.origin !== dashboardOrigin) {
        return respond(res, 403, { message: "Requests must come from the dashboard." });
    }

    const clearPassword = process.env.ANALYTICS_CLEAR_PASSWORD;
    const adminToken = process.env.ANALYTICS_ADMIN_TOKEN;
    if (
        !clearPassword ||
        clearPassword.length < 24 ||
        !adminToken ||
        adminToken.length < 32 ||
        !getAppsScriptUrl()
    ) {
        console.error("Clear-data API is missing valid server configuration.");
        return respond(res, 500, { message: "Clear data is not configured." });
    }

    const request = parseRequest(req.body);
    if (!request) return respond(res, 400, { message: "Choose valid data categories to clear." });

    const passwordMatches = matchesPassword(request.password, clearPassword);
    try {
        const attempt = await callAppsScript("recordDashboardRecoveryAttempt", {
            success: passwordMatches
        });
        if (attempt?.locked !== false) {
            return respond(res, 429, { message: "Too many attempts. Try again in about 15 minutes." });
        }
        if (!passwordMatches) {
            return respond(res, 401, { message: "The clear password is incorrect." });
        }

        const result = await callAppsScript("clearSelectedData", {
            clearAnalytics: request.categories.includes("analytics"),
            clearMessages: request.categories.includes("messages")
        });
        if (!result || result.success !== true || !isValidClearResult(result.cleared, request.categories)) {
            console.error("Apps Script did not confirm the requested data clear.");
            return respond(res, 502, {
                message: "The selected data could not be cleared completely. Refresh and review the dashboard before retrying."
            });
        }

        return respond(res, 200, { success: true, cleared: result.cleared });
    } catch (error) {
        console.error("Dashboard clear request failed:", error?.message || "Unknown error");
        return respond(res, 502, {
            message: "The selected data could not be cleared completely. Refresh and review the dashboard before retrying."
        });
    }
};
