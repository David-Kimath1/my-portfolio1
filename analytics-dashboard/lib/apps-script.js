function getAppsScriptUrl() {
    const configuredUrl = process.env.APPS_SCRIPT_URL;
    if (typeof configuredUrl !== "string") return null;

    let url;
    try {
        url = new URL(configuredUrl);
    } catch {
        return null;
    }
    if (
        url.protocol !== "https:" ||
        url.hostname !== "script.google.com" ||
        !/^\/macros\/s\/[^/]+\/exec\/?$/.test(url.pathname)
    ) {
        return null;
    }
    return url;
}

async function callAppsScript(action, values = {}) {
    const url = getAppsScriptUrl();
    const adminToken = process.env.ANALYTICS_ADMIN_TOKEN;
    if (!url || !adminToken || adminToken.length < 32) {
        throw new Error("Apps Script server configuration is invalid.");
    }

    const payload = new URLSearchParams({
        action,
        adminToken,
        ...Object.fromEntries(Object.entries(values).map(([key, value]) => [
            key,
            typeof value === "string" ? value : JSON.stringify(value)
        ]))
    });
    const response = await fetch(url.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: payload.toString(),
        redirect: "follow"
    });
    const responseText = await response.text();
    let result;
    try {
        result = JSON.parse(responseText);
    } catch {
        throw new Error("Apps Script returned an invalid response.");
    }
    if (!response.ok || !result || typeof result !== "object" || result.error) {
        throw new Error(result?.error || "Apps Script did not accept the dashboard request.");
    }
    return result;
}

module.exports = { callAppsScript, getAppsScriptUrl };
