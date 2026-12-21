function getDashboardOrigin() {
    const origin = process.env.ANALYTICS_DASHBOARD_ORIGIN || process.env.WEBAUTHN_ORIGIN;
    if (!origin) return "";

    try {
        const parsed = new URL(origin);
        return parsed.protocol === "https:" && parsed.origin === origin ? origin : "";
    } catch {
        return "";
    }
}

module.exports = getDashboardOrigin;
