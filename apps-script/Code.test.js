const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { test } = require("node:test");

const source = fs.readFileSync(`${__dirname}/Code.gs`, "utf8");

function loadAppsScript(overrides = {}) {
    const sandbox = {
        console,
        PropertiesService: {
            getScriptProperties: () => ({
                getProperty: (name) => name === "ANALYTICS_ADMIN_TOKEN" ? "a".repeat(64) : null
            })
        },
        ContentService: {
            MimeType: { JSON: "application/json", TEXT: "text/plain" },
            createTextOutput: (text) => ({
                text,
                setMimeType(mimeType) {
                    this.mimeType = mimeType;
                    return this;
                }
            })
        },
        ...overrides
    };
    vm.runInNewContext(source, sandbox);
    return sandbox;
}

test("Apps Script GET never returns analytics or contact messages", () => {
    const appsScript = loadAppsScript();

    const response = appsScript.doGet({ parameter: { action: "getAnalytics" } });

    assert.deepEqual(JSON.parse(response.text), { error: "GET requests are not supported." });
});

test("Apps Script rejects protected POST actions without the server token", () => {
    const appsScript = loadAppsScript();

    const response = appsScript.doPost({
        parameter: {},
        postData: {
            type: "application/json",
            contents: JSON.stringify({ action: "getAnalytics" })
        }
    });

    assert.deepEqual(JSON.parse(response.text), { error: "Unauthorized." });
});

test("Apps Script rejects a mismatched server token", () => {
    const appsScript = loadAppsScript();

    const response = appsScript.doPost({
        parameter: {},
        postData: {
            type: "application/json",
            contents: JSON.stringify({ action: "delete", adminToken: "wrong" })
        }
    });

    assert.deepEqual(JSON.parse(response.text), { error: "Unauthorized." });
});

test("analytics report aggregates visits, conversions and breakdowns for the selected dates", () => {
    const analyticsRows = [
        ["Timestamp", "Action", "Visitor ID", "Page", "Device", "Browser", "Referrer", "Screen", "Time", "Section", "URL", "Language", "New Session"],
        ["2026-12-01T10:00:00.000Z", "trackPageView", "vis_1", "/#home", "mobile", "Chrome", "direct", "", "", "", "", "en-US", true],
        ["2026-12-01T11:00:00.000Z", "trackPageView", "vis_2", "/#contact", "desktop", "Edge", "https://example.com", "", "", "", "", "en-KE", true],
        ["2026-12-01T11:05:00.000Z", "trackCvClick", "vis_1", "/", "", "", "", "", "", "", "/assets/cv.pdf", "", false],
        ["2026-12-01T11:10:00.000Z", "trackContactSubmission", "vis_1", "/", "", "", "", "", "", "", "", "", false],
        ["2026-12-01T11:12:00.000Z", "trackTimeSpent", "vis_1", "/", "", "", "", "", 60, "", "", "", false],
        ["2026-12-01T11:15:00.000Z", "trackSectionView", "vis_1", "/", "", "", "", "", "", "contact", "", "", false]
    ];
    const dailyRows = [
        ["Date", "Visitors", "Views"],
        ["Tue Dec 01 2026", 2, 2]
    ];
    const analyticsSheet = { getDataRange: () => ({ getValues: () => analyticsRows }) };
    const dailySheet = { getDataRange: () => ({ getValues: () => dailyRows }) };
    const spreadsheet = {
        getSheetByName: (name) => name === "Daily" ? dailySheet : analyticsSheet
    };
    const appsScript = loadAppsScript({
        PropertiesService: {
            getScriptProperties: () => ({
                getProperty: (name) => name === "ANALYTICS_SHEET_ID" ? "sheet-id" : "a".repeat(64)
            })
        },
        SpreadsheetApp: { openById: () => spreadsheet },
        Session: { getScriptTimeZone: () => "UTC" },
        Utilities: {
            formatDate: (date, _timeZone, _format) => date.toISOString().slice(0, 10)
        }
    });

    const report = JSON.parse(appsScript.getAnalyticsData({ from: "2026-12-01", to: "2026-12-02" }).text);

    assert.equal(report.dailyVisits.length, 2);
    assert.deepEqual(report.dailyVisits[1], {
        date: "2026-12-02",
        sessions: 0,
        pageViews: 0,
        cvClicks: 0,
        contactSubmissions: 0
    });
    assert.deepEqual(report.summary, {
        sessions: 2,
        pageViews: 2,
        uniqueVisitors: 2,
        cvClicks: 1,
        cvUniqueVisitors: 1,
        contactSubmissions: 1,
        contactUniqueVisitors: 1,
        averageTimeSpentSeconds: 60
    });
    assert.equal(report.devices.find((item) => item.label === "mobile").count, 1);
    assert.equal(report.browsers.find((item) => item.label === "Chrome").count, 1);
    assert.equal(report.referrers.find((item) => item.label === "direct").count, 1);
    assert.equal(report.sections.find((item) => item.label === "contact").count, 1);
    assert.equal(report.cvLinks.find((item) => item.label === "/assets/cv.pdf").count, 1);
    assert.equal(appsScript.analyticsDateKey("Tue Dec 01 2026"), "2026-12-01");
});

test("analytics reset clears event rows but preserves headers, contacts, and passkey properties", () => {
    const rowsFor = (rows) => ({
        rows,
        getLastRow() {
            return this.rows.length;
        },
        getLastColumn() {
            return this.rows[0]?.length || 0;
        },
        getRange(startRow, startColumn, rowCount, columnCount) {
            return {
                clearContent: () => {
                    for (let row = startRow - 1; row < startRow - 1 + rowCount; row++) {
                        this.rows[row].splice(startColumn - 1, columnCount, ...Array(columnCount).fill(""));
                    }
                }
            };
        }
    });
    const analytics = rowsFor([
        ["Timestamp", "Action", "Visitor ID"],
        ["2026-12-20", "trackPageView", "visitor_1"],
        ["2026-12-20", "trackPageView", "visitor_2"]
    ]);
    const daily = rowsFor([
        ["Date", "Visitors", "Views"],
        ["Sun Dec 20 2026", 2, 2]
    ]);
    const messages = rowsFor([
        ["Timestamp", "Name", "Email", "Message", "Status"],
        ["2026-12-20", "A visitor", "visitor@example.com", "Keep this", "pending"]
    ]);
    const properties = new Map([
        ["ANALYTICS_ADMIN_TOKEN", "a".repeat(64)],
        ["ANALYTICS_SHEET_ID", "analytics-sheet"],
        ["ANALYTICS_DASHBOARD_PASSKEYS", '[{"id":"keep-this-passkey"}]']
    ]);
    const appsScript = loadAppsScript({
        PropertiesService: {
            getScriptProperties: () => ({
                getProperty: (name) => properties.get(name) || null
            })
        },
        SpreadsheetApp: {
            openById: (id) => {
                assert.equal(id, "analytics-sheet");
                return {
                    getSheetByName: (name) => ({
                        Analytics: analytics,
                        Daily: daily
                    })[name] || null
                };
            }
        },
        LockService: {
            getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
        }
    });

    const result = JSON.parse(JSON.stringify(appsScript.resetAnalyticsData()));

    assert.deepEqual(result, { Analytics: 2, Daily: 1 });
    assert.deepEqual(analytics.rows[0], ["Timestamp", "Action", "Visitor ID"]);
    assert.deepEqual(analytics.rows.slice(1), [["", "", ""], ["", "", ""]]);
    assert.deepEqual(daily.rows, [["Date", "Visitors", "Views"], ["", "", ""]]);
    assert.equal(messages.rows[1][3], "Keep this");
    assert.equal(properties.get("ANALYTICS_DASHBOARD_PASSKEYS"), '[{"id":"keep-this-passkey"}]');
});

test("analytics reset fails safely when the analytics spreadsheet is not configured", () => {
    const appsScript = loadAppsScript({
        PropertiesService: {
            getScriptProperties: () => ({ getProperty: () => null })
        },
        LockService: {
            getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
        }
    });

    assert.throws(() => appsScript.resetAnalyticsData(), /ANALYTICS_SHEET_ID is not configured/);
});

test("selected data clear requires the server token and clears only requested rows", () => {
    const rowsFor = (rows) => ({
        rows,
        getLastRow() {
            return this.rows.length;
        },
        getLastColumn() {
            return this.rows[0]?.length || 0;
        },
        getRange(startRow, startColumn, rowCount, columnCount) {
            return {
                clearContent: () => {
                    for (let row = startRow - 1; row < startRow - 1 + rowCount; row++) {
                        this.rows[row].splice(startColumn - 1, columnCount, ...Array(columnCount).fill(""));
                    }
                }
            };
        }
    });
    const analytics = rowsFor([
        ["Timestamp", "Action"],
        ["2026-12-20", "trackPageView"]
    ]);
    const daily = rowsFor([
        ["Date", "Views"],
        ["Sun Dec 20 2026", 1]
    ]);
    const messages = rowsFor([
        ["Timestamp", "Name", "Email", "Message", "Status"],
        ["2026-12-20", "A visitor", "visitor@example.com", "Private message", "pending"]
    ]);
    const properties = new Map([
        ["ANALYTICS_ADMIN_TOKEN", "a".repeat(64)],
        ["ANALYTICS_SHEET_ID", "analytics-sheet"],
        ["MESSAGES_SHEET_ID", "messages-sheet"],
        ["ANALYTICS_DASHBOARD_PASSKEYS", '[{"id":"keep-this-passkey"}]']
    ]);
    const spreadsheets = {
        "analytics-sheet": {
            getSheetByName: (name) => ({ Analytics: analytics, Daily: daily })[name] || null
        },
        "messages-sheet": {
            getSheetByName: (name) => name === "Messages" ? messages : null
        }
    };
    const appsScript = loadAppsScript({
        PropertiesService: {
            getScriptProperties: () => ({
                getProperty: (name) => properties.get(name) || null
            })
        },
        SpreadsheetApp: {
            openById: (id) => spreadsheets[id]
        },
        LockService: {
            getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
        }
    });
    const post = (data, adminToken) => appsScript.doPost({
        parameter: {},
        postData: {
            type: "application/json",
            contents: JSON.stringify({ action: "clearSelectedData", ...data, adminToken })
        }
    });

    assert.deepEqual(
        JSON.parse(post({ clearAnalytics: true, clearMessages: true }, "").text),
        { error: "Unauthorized." }
    );
    const result = JSON.parse(post({
        clearAnalytics: true,
        clearMessages: true
    }, "a".repeat(64)).text);

    assert.deepEqual(result, {
        success: true,
        cleared: {
            analytics: { Analytics: 1, Daily: 1 },
            messages: 1
        }
    });
    assert.deepEqual(analytics.rows, [["Timestamp", "Action"], ["", ""]]);
    assert.deepEqual(daily.rows, [["Date", "Views"], ["", ""]]);
    assert.deepEqual(messages.rows, [
        ["Timestamp", "Name", "Email", "Message", "Status"],
        ["", "", "", "", ""]
    ]);
    assert.equal(properties.get("ANALYTICS_DASHBOARD_PASSKEYS"), '[{"id":"keep-this-passkey"}]');
});

test("selected data clear preserves unselected spreadsheets", () => {
    const messages = {
        rows: [["Timestamp", "Name"], ["2026-12-20", "A visitor"]],
        getLastRow() { return this.rows.length; },
        getLastColumn() { return this.rows[0].length; },
        getRange(_startRow, _startColumn, _rowCount, _columnCount) {
            return { clearContent: () => { this.rows[1] = ["", ""]; } };
        }
    };
    const analytics = { getSheetByName: () => { throw new Error("Analytics should not be opened."); } };
    const appsScript = loadAppsScript({
        PropertiesService: {
            getScriptProperties: () => ({
                getProperty: (name) => name === "MESSAGES_SHEET_ID" ? "messages-sheet" : "a".repeat(64)
            })
        },
        SpreadsheetApp: {
            openById: (id) => {
                assert.equal(id, "messages-sheet");
                return { getSheetByName: (name) => name === "Messages" ? messages : null };
            }
        },
        LockService: {
            getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
        }
    });

    const result = JSON.parse(appsScript.clearSelectedData({
        clearAnalytics: false,
        clearMessages: true
    }).text);

    assert.deepEqual(result, { success: true, cleared: { messages: 1 } });
    assert.deepEqual(messages.rows, [["Timestamp", "Name"], ["", ""]]);
});

test("selected data clear validates all requested sheets before deleting any rows", () => {
    const analytics = {
        rows: [["Timestamp", "Action"], ["2026-12-20", "trackPageView"]],
        getLastRow() { return this.rows.length; },
        getLastColumn() { return this.rows[0].length; },
        getRange() {
            return { clearContent: () => { this.rows[1] = ["", ""]; } };
        }
    };
    const spreadsheets = {
        "analytics-sheet": { getSheetByName: (name) => name === "Analytics" ? analytics : null },
        "messages-sheet": { getSheetByName: () => null }
    };
    const appsScript = loadAppsScript({
        PropertiesService: {
            getScriptProperties: () => ({
                getProperty: (name) => ({
                    ANALYTICS_SHEET_ID: "analytics-sheet",
                    MESSAGES_SHEET_ID: "messages-sheet"
                })[name] || null
            })
        },
        SpreadsheetApp: { openById: (id) => spreadsheets[id] },
        LockService: {
            getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
        }
    });

    const result = JSON.parse(appsScript.clearSelectedData({
        clearAnalytics: true,
        clearMessages: true
    }).text);

    assert.match(result.error, /could not be cleared completely/);
    assert.deepEqual(analytics.rows, [["Timestamp", "Action"], ["2026-12-20", "trackPageView"]]);
});

test("contact save failures return a safe stage reference without exposing submitted fields", () => {
    const appsScript = loadAppsScript({
        PropertiesService: {
            getScriptProperties: () => ({
                getProperty: (name) => name === "MESSAGES_SHEET_ID" ? "messages-sheet" : null
            })
        },
        SpreadsheetApp: {
            openById: () => ({
                getSheetByName: () => ({ appendRow() { throw new Error("private spreadsheet details"); } })
            })
        },
        Session: { getScriptTimeZone: () => "UTC" },
        Utilities: { formatDate: () => "21 Dec 2026, 18:00 UTC" }
    });

    const response = JSON.parse(appsScript.saveContactMessage({
        name: "Private Name",
        email: "private@example.com",
        message: "Private message"
    }).text);

    assert.equal(response.saved, false);
    assert.equal(response.code, "CONTACT_WRITE_MESSAGE_ROW");
    assert.match(response.message, /CONTACT_WRITE_MESSAGE_ROW/);
    assert.doesNotMatch(JSON.stringify(response), /private|example\.com/i);
});

test("dashboard passkey records and one-time challenges require the admin token", () => {
    const storedProperties = new Map([["ANALYTICS_ADMIN_TOKEN", "a".repeat(64)]]);
    const properties = {
        getProperty: (name) => storedProperties.get(name) || null,
        setProperty: (name, value) => storedProperties.set(name, value),
        deleteProperty: (name) => storedProperties.delete(name),
        getProperties: () => Object.fromEntries(storedProperties)
    };
    const appsScript = loadAppsScript({
        PropertiesService: { getScriptProperties: () => properties },
        LockService: {
            getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
        }
    });
    const post = (action, data = {}, adminToken = "a".repeat(64)) => appsScript.doPost({
        parameter: {},
        postData: {
            type: "application/json",
            contents: JSON.stringify({ action, adminToken, ...data })
        }
    });

    assert.deepEqual(JSON.parse(post("getDashboardPasskeys", {}, "").text), { error: "Unauthorized." });
    const passkey = {
        id: "credential_id_123456789",
        publicKey: "public_key_base64url_123456",
        counter: 0,
        transports: ["internal"],
        label: "Laptop"
    };
    assert.deepEqual(
        JSON.parse(post("saveDashboardPasskey", { passkey: JSON.stringify(passkey) }).text),
        { success: true }
    );
    assert.equal(JSON.parse(post("getDashboardPasskeys").text).passkeys[0].label, "Laptop");

    const challenge = {
        challengeId: "challenge_id_123456789012345",
        challenge: "challenge_value_123456789012345",
        purpose: "authentication"
    };
    assert.deepEqual(JSON.parse(post("createDashboardChallenge", challenge).text), { success: true });
    assert.equal(
        JSON.parse(post("consumeDashboardChallenge", challenge).text).challenge,
        challenge.challenge
    );
    assert.match(
        JSON.parse(post("consumeDashboardChallenge", challenge).text).error,
        /expired/
    );
    assert.deepEqual(
        JSON.parse(post("deleteDashboardPasskey", { id: passkey.id }).text),
        { success: true }
    );
    assert.deepEqual(JSON.parse(post("getDashboardPasskeys").text), { passkeys: [] });
});

test("recovery password attempts are limited and a successful login clears failures", () => {
    const storedProperties = new Map([["ANALYTICS_ADMIN_TOKEN", "a".repeat(64)]]);
    const properties = {
        getProperty: (name) => storedProperties.get(name) || null,
        setProperty: (name, value) => storedProperties.set(name, value),
        deleteProperty: (name) => storedProperties.delete(name),
        getProperties: () => Object.fromEntries(storedProperties)
    };
    const appsScript = loadAppsScript({
        PropertiesService: { getScriptProperties: () => properties },
        LockService: {
            getScriptLock: () => ({ waitLock() {}, releaseLock() {} })
        }
    });
    const post = (success) => appsScript.doPost({
        parameter: {},
        postData: {
            type: "application/json",
            contents: JSON.stringify({ action: "recordDashboardRecoveryAttempt", adminToken: "a".repeat(64), success })
        }
    });

    for (let attempt = 0; attempt < 4; attempt++) {
        assert.equal(JSON.parse(post(false).text).locked, false);
    }
    assert.equal(JSON.parse(post(false).text).locked, true);
    assert.equal(JSON.parse(post(true).text).locked, true);

    storedProperties.delete("ANALYTICS_DASHBOARD_RECOVERY_FAILURES");
    assert.equal(JSON.parse(post(true).text).locked, false);
    assert.equal(storedProperties.has("ANALYTICS_DASHBOARD_RECOVERY_FAILURES"), false);
});
