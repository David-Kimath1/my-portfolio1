const getAppsScriptUrl = require("./lib/apps-script-url");

const DEVICE_TYPES = new Set(["mobile", "tablet", "desktop"]);
const BROWSERS = new Set(["Edge", "Opera", "Firefox", "Chrome", "Safari", "Other"]);
const ACTIONS = new Set([
    "trackPageView",
    "trackUniqueVisitor",
    "trackTimeSpent",
    "trackOutbound",
    "trackSectionView",
    "trackCvClick",
    "trackContactSubmission"
]);

function respond(res, statusCode, payload) {
    res.statusCode = statusCode;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(payload));
}

function parseRequestBody(body) {
    if (typeof body === "string") {
        try {
            return JSON.parse(body);
        } catch {
            return null;
        }
    }
    return body;
}

function validPage(value) {
    return typeof value === "string"
        && value.startsWith("/")
        && !value.startsWith("//")
        && !/[\u0000-\u001f]/.test(value)
        && value.length <= 512;
}

function validVisitorId(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(value);
}

function validOrigin(value) {
    if (value === "direct") return true;
    if (typeof value !== "string") return false;
    try {
        const url = new URL(value);
        return (url.protocol === "https:" || url.protocol === "http:") && url.origin === value;
    } catch {
        return false;
    }
}

function getValidatedEvent(body) {
    const data = parseRequestBody(body);
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    if (!ACTIONS.has(data.action) || !validVisitorId(data.visitorId)) return null;

    const page = data.page || data.landingPage;
    if (!validPage(page)) return null;

    const event = {
        action: data.action,
        visitorId: data.visitorId,
        page
    };

    if (data.deviceType !== undefined) {
        if (!DEVICE_TYPES.has(data.deviceType)) return null;
        event.deviceType = data.deviceType;
    }
    if (data.browser !== undefined) {
        if (!BROWSERS.has(data.browser)) return null;
        event.browser = data.browser;
    }
    if (data.language !== undefined) {
        if (typeof data.language !== "string" || !/^[A-Za-z0-9-]{1,35}$/.test(data.language)) return null;
        event.language = data.language;
    }

    switch (data.action) {
        case "trackPageView":
            if (data.referrer !== undefined && !validOrigin(data.referrer)) return null;
            if (data.isNewSession !== undefined && typeof data.isNewSession !== "boolean") return null;
            if (data.referrer !== undefined) event.referrer = data.referrer;
            if (data.isNewSession !== undefined) event.isNewSession = data.isNewSession;
            break;
        case "trackTimeSpent":
            if (!Number.isInteger(data.timeSpentSeconds) || data.timeSpentSeconds < 3 || data.timeSpentSeconds > 86400) {
                return null;
            }
            event.timeSpentSeconds = data.timeSpentSeconds;
            break;
        case "trackOutbound":
        case "trackCvClick": {
            if (typeof data.url !== "string" || data.url.length > 2048) return null;
            try {
                const url = new URL(data.url);
                if (url.protocol !== "https:" && url.protocol !== "http:") return null;
                event.url = `${url.origin}${url.pathname}`;
            } catch {
                return null;
            }
            break;
        }
        case "trackSectionView":
            if (typeof data.section !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(data.section)) return null;
            event.section = data.section;
            break;
    }

    return event;
}

module.exports = async function analyticsHandler(req, res) {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return respond(res, 405, { accepted: false, message: "Method not allowed." });
    }

    const appsScriptUrl = getAppsScriptUrl(process.env.APPS_SCRIPT_URL);
    const adminToken = process.env.ANALYTICS_ADMIN_TOKEN;
    if (!appsScriptUrl || !adminToken || adminToken.length < 32) {
        console.error("Analytics endpoint is missing valid server configuration.");
        return respond(res, 500, { accepted: false, message: "Analytics is not configured." });
    }

    const event = getValidatedEvent(req.body);
    if (!event) {
        return respond(res, 400, { accepted: false, message: "Invalid analytics event." });
    }

    const payload = new URLSearchParams({
        ...Object.fromEntries(Object.entries(event).map(([key, value]) => [key, String(value)])),
        adminToken
    });

    try {
        const upstreamResponse = await fetch(appsScriptUrl, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
            body: payload.toString(),
            redirect: "follow"
        });
        const responseText = await upstreamResponse.text();

        if (!upstreamResponse.ok || responseText.trim() !== "Success") {
            console.error("Apps Script did not accept the analytics event.");
            return respond(res, 502, { accepted: false, message: "Analytics could not be recorded." });
        }

        return respond(res, 202, { accepted: true });
    } catch (error) {
        console.error("Analytics request to Apps Script failed:", error?.message || "Unknown error");
        return respond(res, 502, { accepted: false, message: "Analytics is temporarily unavailable." });
    }
};
