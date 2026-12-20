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

module.exports = getAppsScriptUrl;
