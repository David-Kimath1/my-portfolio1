const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
            return Object.fromEntries(new URLSearchParams(body));
        }
    }

    return body;
}

function getValidatedMessage(body) {
    const data = parseRequestBody(body);
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;

    const { name, email, message } = data;
    if (typeof name !== "string" || typeof email !== "string" || typeof message !== "string") return null;

    const normalized = {
        name: name.trim(),
        email: email.trim(),
        message: message.trim()
    };

    if (
        !normalized.name ||
        normalized.name.length > 100 ||
        !normalized.email ||
        normalized.email.length > 254 ||
        !EMAIL_PATTERN.test(normalized.email) ||
        !normalized.message ||
        normalized.message.length > 5000
    ) {
        return null;
    }

    return normalized;
}

function getAppsScriptUrl(value) {
    if (!value) return null;

    try {
        const url = new URL(value);
        if (
            url.protocol !== "https:" ||
            url.hostname !== "script.google.com" ||
            !/^\/macros\/s\/[^/]+\/exec\/?$/.test(url.pathname)
        ) {
            return null;
        }
        return url.toString();
    } catch {
        return null;
    }
}

module.exports = async function contactHandler(req, res) {
    if (req.method !== "POST") {
        res.setHeader("Allow", "POST");
        return respond(res, 405, { success: false, message: "Method not allowed." });
    }

    const appsScriptUrl = getAppsScriptUrl(process.env.APPS_SCRIPT_URL);
    if (!appsScriptUrl) {
        console.error("Contact endpoint is missing a valid APPS_SCRIPT_URL configuration.");
        return respond(res, 500, { success: false, message: "The contact service is not configured." });
    }

    const message = getValidatedMessage(req.body);
    if (!message) {
        return respond(res, 400, { success: false, message: "Please provide valid contact details." });
    }

    const payload = new URLSearchParams({
        action: "saveMessage",
        status: "pending",
        name: message.name,
        email: message.email,
        message: message.message
    });

    try {
        const upstreamResponse = await fetch(appsScriptUrl, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
            body: payload.toString(),
            redirect: "follow"
        });

        const responseText = await upstreamResponse.text();
        let result;
        try {
            result = JSON.parse(responseText);
        } catch {
            console.error("Apps Script returned a non-JSON contact response.");
            return respond(res, 502, { success: false, message: "The contact service returned an invalid response." });
        }

        if (!upstreamResponse.ok || result?.saved !== true) {
            console.error("Apps Script did not save the contact message.");
            return respond(res, 502, { success: false, saved: false, message: "Your message could not be saved." });
        }

        return respond(res, 200, {
            success: true,
            saved: true,
            notificationAccepted: result.notificationAccepted === true || result.emailSent === true,
            confirmationAccepted: typeof result.confirmationAccepted === "boolean"
                ? result.confirmationAccepted
                : null
        });
    } catch (error) {
        console.error("Contact request to Apps Script failed:", error?.message || "Unknown error");
        return respond(res, 502, { success: false, message: "The contact service is temporarily unavailable." });
    }
};
