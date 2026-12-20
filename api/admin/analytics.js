const crypto = require("node:crypto");
const getAppsScriptUrl = require("../lib/apps-script-url");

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

module.exports = async function analyticsAdminHandler(req, res) {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return respond(res, 405, { message: "Method not allowed." });
    }

    const expectedUser = process.env.ANALYTICS_DASHBOARD_USER;
    const expectedPassword = process.env.ANALYTICS_DASHBOARD_PASSWORD;
    if (!expectedUser || expectedUser.includes(":") || !expectedPassword || expectedPassword.length < 16) {
        console.error("Analytics admin endpoint is missing valid dashboard credentials.");
        return respond(res, 500, { message: "Analytics access is not configured." });
    }

    if (!hasValidCredentials(req, expectedUser, expectedPassword)) {
        res.setHeader("WWW-Authenticate", 'Basic realm="Portfolio Analytics", charset="UTF-8"');
        return respond(res, 401, { message: "Authentication required." });
    }

    const appsScriptUrl = getAppsScriptUrl(process.env.APPS_SCRIPT_URL);
    const adminToken = process.env.ANALYTICS_ADMIN_TOKEN;
    if (!appsScriptUrl || !adminToken || adminToken.length < 32) {
        console.error("Analytics admin endpoint is missing valid server configuration.");
        return respond(res, 500, { message: "Analytics access is not configured." });
    }

    const payload = new URLSearchParams({ action: "getAnalytics", adminToken });
    try {
        const upstreamResponse = await fetch(appsScriptUrl, {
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
            console.error("Apps Script did not return analytics data.");
            return respond(res, 502, { message: "Analytics could not be loaded." });
        }

        return respond(res, 200, analytics);
    } catch (error) {
        console.error("Private analytics request to Apps Script failed:", error?.message || "Unknown error");
        return respond(res, 502, { message: "Analytics is temporarily unavailable." });
    }
};
