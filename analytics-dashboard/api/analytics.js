const crypto = require("node:crypto");

function respond(res, statusCode, payload) {
    res.statusCode = statusCode;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(payload));
}

function timingSafeEqual(left, right) {
    const leftBuffer = Buffer.from(left);
    const rightBuffer = Buffer.from(right);
    return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function hasValidCredentials(req, expectedUser, expectedPassword) {
    const header = req.headers?.authorization;
    if (typeof header !== "string") return false;
    const match = /^Basic\s+([A-Za-z0-9+/]+={0,2})$/i.exec(header);
    if (!match) return false;

    let decoded;
    try {
        decoded = Buffer.from(match[1], "base64").toString("utf8");
    } catch {
        return false;
    }

    const separator = decoded.indexOf(":");
    if (separator < 0) return false;
    const userMatches = timingSafeEqual(decoded.slice(0, separator), expectedUser);
    const passwordMatches = timingSafeEqual(decoded.slice(separator + 1), expectedPassword);
    return userMatches && passwordMatches;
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

    const username = process.env.ANALYTICS_DASHBOARD_USER;
    const password = process.env.ANALYTICS_DASHBOARD_PASSWORD;
    if (!username || username.includes(":") || !password || password.length < 16) {
        console.error("Dashboard API is missing valid authentication configuration.");
        return respond(res, 500, { message: "Analytics access is not configured." });
    }
    if (!hasValidCredentials(req, username, password)) {
        res.setHeader("WWW-Authenticate", 'Basic realm="Portfolio Analytics", charset="UTF-8"');
        return respond(res, 401, { message: "Authentication required." });
    }

    const appsScriptUrl = process.env.APPS_SCRIPT_URL;
    const adminToken = process.env.ANALYTICS_ADMIN_TOKEN;
    if (!appsScriptUrl || !adminToken || adminToken.length < 32) {
        console.error("Dashboard API is missing server-side Apps Script configuration.");
        return respond(res, 500, { message: "Analytics access is not configured." });
    }

    let parsedUrl;
    try {
        parsedUrl = new URL(appsScriptUrl);
    } catch {
        parsedUrl = null;
    }
    if (
        !parsedUrl ||
        parsedUrl.protocol !== "https:" ||
        parsedUrl.hostname !== "script.google.com" ||
        !/^\/macros\/s\/[^/]+\/exec\/?$/.test(parsedUrl.pathname)
    ) {
        console.error("Dashboard API has an invalid APPS_SCRIPT_URL configuration.");
        return respond(res, 500, { message: "Analytics access is not configured." });
    }

    const dateRange = parseDateRange(req.body);
    if (!dateRange) return respond(res, 400, { message: "Invalid date range." });

    const payload = new URLSearchParams({
        action: "getAnalytics",
        adminToken,
        ...dateRange
    });
    try {
        const upstreamResponse = await fetch(parsedUrl.toString(), {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
            body: payload.toString(),
            redirect: "follow"
        });
        const responseText = await upstreamResponse.text();
        let analytics;
        try {
            analytics = JSON.parse(responseText);
        } catch {
            console.error("Apps Script returned a non-JSON analytics response.");
            return respond(res, 502, { message: "Analytics returned an invalid response." });
        }

        if (!upstreamResponse.ok || !analytics || typeof analytics !== "object" || analytics.error) {
            console.error("Apps Script did not return dashboard analytics.");
            return respond(res, 502, { message: "Analytics could not be loaded." });
        }

        return respond(res, 200, analytics);
    } catch (error) {
        console.error("Dashboard analytics request failed:", error?.message || "Unknown error");
        return respond(res, 502, { message: "Analytics is temporarily unavailable." });
    }
};
